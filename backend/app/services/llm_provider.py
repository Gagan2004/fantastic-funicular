"""Unified multi-provider AI router supporting:
- grounded_oss (default, zero API keys, zero network dependency)
- ollama (local Ollama REST API)
- gemini (runtime BYO Gemini API key; never stored in repo)
- hf_local (optional local HuggingFace transformers model)

Implements explicit timeout / no-response handling, malformed/bad-response parsing &
schema validation, rate-limit (429/503) cooldown + bounded exponential backoff with jitter,
and deterministic fallback to grounded_oss so user workflows never stall.
"""

from __future__ import annotations

import json
import random
import re
import time
from dataclasses import dataclass, field
from typing import Any, TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from app.config import get_gemini_api_key
from app.models import AIConfig, AIStatusResponse

T = TypeVar("T", bound=BaseModel)


class ProviderError(Exception):
    def __init__(self, error_kind: str, message: str, retry_after: float | None = None):
        super().__init__(message)
        self.error_kind = error_kind  # no_response | rate_limited | bad_response | auth_error | unavailable
        self.message = message
        self.retry_after = retry_after


@dataclass
class GenerationOutcome:
    provider_used: str
    requested_provider: str
    used_fallback: bool
    latency_ms: int
    notice: str | None = None
    error_kind: str | None = None
    raw_text: str = ""
    parsed: Any = None


class RateLimitTracker:
    """In-memory per-provider cooldown + local request spacing guard."""

    def __init__(self) -> None:
        self._cooldown_until: dict[str, float] = {}
        self._last_call: dict[str, float] = {}

    def check_cooldown(self, key: str) -> float:
        now = time.monotonic()
        until = self._cooldown_until.get(key, 0.0)
        if now < until:
            return round(until - now, 1)
        return 0.0

    def mark_rate_limited(self, key: str, seconds: float) -> None:
        capped = max(5.0, min(seconds, 120.0))
        self._cooldown_until[key] = time.monotonic() + capped

    def space_request(self, key: str, min_interval_sec: float = 0.25) -> None:
        now = time.monotonic()
        last = self._last_call.get(key, 0.0)
        delta = now - last
        if delta < min_interval_sec:
            time.sleep(min_interval_sec - delta)
        self._last_call[key] = time.monotonic()


RATE_LIMITER = RateLimitTracker()


def extract_json_object(text: str) -> dict[str, Any]:
    """Robustly parse JSON from an LLM response, stripping markdown code fences or prose."""
    if not text or not text.strip():
        raise ProviderError("bad_response", "Model returned an empty response.")

    cleaned = text.strip()
    fence_match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", cleaned, re.DOTALL | re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1)
    elif not cleaned.startswith("{"):
        brace_start = cleaned.find("{")
        brace_end = cleaned.rfind("}")
        if brace_start != -1 and brace_end > brace_start:
            cleaned = cleaned[brace_start : brace_end + 1]

    try:
        obj = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        raise ProviderError("bad_response", f"Model returned malformed JSON: {exc.msg}") from exc

    if not isinstance(obj, dict):
        raise ProviderError("bad_response", "Model JSON output must be a JSON object.")
    return obj


def _parse_retry_after(headers: httpx.Headers, default: float = 15.0) -> float:
    raw = headers.get("retry-after")
    if not raw:
        return default
    try:
        return max(1.0, min(float(raw), 120.0))
    except ValueError:
        return default


def call_ollama_json(
    prompt: str,
    system_prompt: str,
    schema_cls: type[T],
    config: AIConfig,
    max_retries: int = 1,
) -> tuple[T, str]:
    base = config.ollama_url.rstrip("/")
    cooldown = RATE_LIMITER.check_cooldown(f"ollama:{base}")
    if cooldown > 0:
        raise ProviderError("rate_limited", f"Ollama cooldown active ({cooldown}s remaining).", cooldown)

    url = f"{base}/api/chat"
    payload = {
        "model": config.ollama_model,
        "format": "json",
        "stream": False,
        "options": {"temperature": 0.25},
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": prompt},
        ],
    }

    last_err: ProviderError | None = None
    for attempt in range(max_retries + 1):
        RATE_LIMITER.space_request(f"ollama:{base}", 0.1)
        try:
            with httpx.Client(timeout=httpx.Timeout(connect=4.0, read=25.0, write=5.0, pool=5.0)) as client:
                resp = client.post(url, json=payload)
        except httpx.ConnectError as exc:
            raise ProviderError(
                "no_response",
                f"Could not connect to Ollama at {base}. Is `ollama serve` running?",
            ) from exc
        except httpx.TimeoutException as exc:
            last_err = ProviderError("no_response", f"Ollama timed out after 25s ({type(exc).__name__}).")
            continue
        except httpx.HTTPError as exc:
            raise ProviderError("no_response", f"Ollama network error: {exc}") from exc

        if resp.status_code == 429 or resp.status_code == 503:
            wait = _parse_retry_after(resp.headers, default=2.0 * (attempt + 1))
            if attempt < max_retries and wait <= 4.0:
                time.sleep(wait + random.uniform(0.1, 0.4))
                continue
            RATE_LIMITER.mark_rate_limited(f"ollama:{base}", wait)
            raise ProviderError("rate_limited", f"Ollama returned HTTP {resp.status_code}.", wait)

        if resp.status_code == 404:
            raise ProviderError(
                "unavailable",
                f"Ollama model '{config.ollama_model}' not found at {base}. Run `ollama pull {config.ollama_model}`.",
            )

        if resp.status_code >= 400:
            raise ProviderError("bad_response", f"Ollama error HTTP {resp.status_code}: {resp.text[:180]}")

        try:
            body = resp.json()
            raw_content = body.get("message", {}).get("content", "")
            parsed_dict = extract_json_object(raw_content)
            validated = schema_cls.model_validate(parsed_dict)
            return validated, raw_content
        except (ValueError, ValidationError) as exc:
            last_err = ProviderError("bad_response", f"Ollama invalid structured output: {exc}")
            if attempt < max_retries:
                continue
            raise last_err from exc
        except ProviderError as exc:
            last_err = exc
            if attempt < max_retries:
                continue
            raise

    assert last_err is not None
    raise last_err


def call_gemini_json(
    prompt: str,
    system_prompt: str,
    schema_cls: type[T],
    config: AIConfig,
    max_retries: int = 2,
) -> tuple[T, str]:
    api_key = (config.gemini_api_key or "").strip() or get_gemini_api_key()
    if not api_key:
        raise ProviderError("auth_error", "No Gemini API key provided in UI settings or GEMINI_API_KEY env.")

    model = (config.gemini_model or "gemini-2.5-flash").strip()
    cooldown_key = f"gemini:{model}"
    cooldown = RATE_LIMITER.check_cooldown(cooldown_key)
    if cooldown > 0:
        raise ProviderError(
            "rate_limited",
            f"Gemini rate-limit cooldown active ({cooldown}s remaining); using fallback.",
            cooldown,
        )

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    payload = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.25,
            "responseMimeType": "application/json",
            "maxOutputTokens": 650,
        },
    }

    last_err: ProviderError | None = None
    for attempt in range(max_retries + 1):
        RATE_LIMITER.space_request(cooldown_key, 0.35)
        try:
            with httpx.Client(timeout=httpx.Timeout(connect=5.0, read=22.0, write=5.0, pool=5.0)) as client:
                resp = client.post(url, params={"key": api_key}, json=payload)
        except httpx.TimeoutException as exc:
            last_err = ProviderError("no_response", f"Gemini API timed out ({type(exc).__name__}).")
            if attempt < max_retries:
                time.sleep(0.8 * (attempt + 1))
                continue
            raise last_err from exc
        except httpx.HTTPError as exc:
            raise ProviderError("no_response", f"Gemini network error: {exc}") from exc

        if resp.status_code in (401, 403):
            raise ProviderError("auth_error", "Gemini API key was rejected (HTTP 401/403).")

        if resp.status_code in (429, 503):
            retry_after = _parse_retry_after(resp.headers, default=2.0 ** (attempt + 1))
            if attempt < max_retries and retry_after <= 4.0:
                time.sleep(retry_after + random.uniform(0.15, 0.5))
                continue
            RATE_LIMITER.mark_rate_limited(cooldown_key, max(retry_after, 15.0))
            raise ProviderError(
                "rate_limited",
                f"Gemini rate-limited (HTTP {resp.status_code}). Cooldown set; falling back cleanly.",
                retry_after,
            )

        if resp.status_code >= 400:
            raise ProviderError("bad_response", f"Gemini HTTP {resp.status_code}: {resp.text[:200]}")

        try:
            data = resp.json()
        except ValueError as exc:
            raise ProviderError("bad_response", "Gemini returned non-JSON HTTP response.") from exc

        prompt_feedback = data.get("promptFeedback") or {}
        if prompt_feedback.get("blockReason"):
            raise ProviderError("bad_response", f"Gemini blocked output: {prompt_feedback['blockReason']}")

        candidates = data.get("candidates") or []
        if not candidates:
            last_err = ProviderError("bad_response", "Gemini returned zero candidates.")
            if attempt < max_retries:
                continue
            raise last_err

        parts = candidates[0].get("content", {}).get("parts") or []
        raw_text = "".join(str(p.get("text", "")) for p in parts).strip()
        if not raw_text:
            last_err = ProviderError("bad_response", "Gemini returned empty candidate text.")
            if attempt < max_retries:
                continue
            raise last_err

        try:
            parsed_dict = extract_json_object(raw_text)
            validated = schema_cls.model_validate(parsed_dict)
            return validated, raw_text
        except (ValidationError, ProviderError) as exc:
            last_err = ProviderError("bad_response", f"Gemini schema validation failed: {exc}")
            if attempt < max_retries:
                continue
            raise last_err from exc

    assert last_err is not None
    raise last_err


_HF_CACHE: dict[str, Any] = {}


def call_hf_local_json(
    prompt: str,
    system_prompt: str,
    schema_cls: type[T],
    config: AIConfig,
) -> tuple[T, str]:
    """Optional local HuggingFace transformers CPU inference.
    Guards against broken torchvision installs in global Python environments.
    """
    import sys

    # Prevent transformers modeling_utils from crashing on mismatched torchvision binary
    if "torchvision" not in sys.modules:
        sys.modules["torchvision"] = None  # type: ignore[assignment]

    try:
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer
    except Exception as exc:
        raise ProviderError(
            "unavailable",
            f"Local HuggingFace transformers unavailable in this Python environment: {exc}",
        ) from exc

    model_id = config.hf_model
    try:
        if model_id not in _HF_CACHE:
            tok = AutoTokenizer.from_pretrained(model_id)
            mdl = AutoModelForCausalLM.from_pretrained(model_id, torch_dtype=torch.float32)
            mdl.eval()
            _HF_CACHE[model_id] = (tok, mdl)
        tok, mdl = _HF_CACHE[model_id]
        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": prompt},
        ]
        if hasattr(tok, "apply_chat_template"):
            rendered = tok.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
        else:
            rendered = f"{system_prompt}\n\n{prompt}\n"
        inputs = tok(rendered, return_tensors="pt", truncation=True, max_length=1024)
        with torch.no_grad():
            out_ids = mdl.generate(
                **inputs,
                max_new_tokens=280,
                do_sample=False,
                pad_token_id=tok.eos_token_id,
            )
        gen_tokens = out_ids[0][inputs["input_ids"].shape[1] :]
        raw_text = tok.decode(gen_tokens, skip_special_tokens=True).strip()
        parsed_dict = extract_json_object(raw_text)
        validated = schema_cls.model_validate(parsed_dict)
        return validated, raw_text
    except ProviderError:
        raise
    except Exception as exc:
        raise ProviderError("bad_response", f"Local HF inference failed: {exc}") from exc


def test_ai_provider(config: AIConfig) -> AIStatusResponse:
    t0 = time.perf_counter()
    if config.provider == "grounded_oss":
        return AIStatusResponse(
            provider="grounded_oss",
            ok=True,
            latency_ms=int((time.perf_counter() - t0) * 1000),
            message="Grounded OSS ready (ONNX all-MiniLM-L6-v2 + Rule/Fact-Grounded Synthesizer, 0 API keys).",
            available_models=["all-MiniLM-L6-v2 (ONNX)", "TF-IDF Fallback"],
        )

    if config.provider == "ollama":
        base = config.ollama_url.rstrip("/")
        try:
            with httpx.Client(timeout=httpx.Timeout(connect=3.0, read=6.0, write=3.0, pool=3.0)) as client:
                r = client.get(f"{base}/api/tags")
            ms = int((time.perf_counter() - t0) * 1000)
            if r.status_code != 200:
                return AIStatusResponse(
                    provider="ollama",
                    ok=False,
                    latency_ms=ms,
                    error_kind="bad_response",
                    message=f"Ollama responded HTTP {r.status_code} at {base}.",
                )
            models = [m.get("name", "") for m in r.json().get("models", []) if m.get("name")]
            has_selected = any(config.ollama_model in m for m in models)
            msg = (
                f"Ollama connected ({len(models)} models found)."
                if has_selected
                else f"Ollama reachable, but '{config.ollama_model}' not pulled yet."
            )
            return AIStatusResponse(
                provider="ollama",
                ok=True,
                latency_ms=ms,
                message=msg,
                available_models=models,
            )
        except httpx.TimeoutException:
            return AIStatusResponse(
                provider="ollama",
                ok=False,
                latency_ms=int((time.perf_counter() - t0) * 1000),
                error_kind="no_response",
                message=f"Ollama connection timed out at {base}.",
            )
        except httpx.HTTPError:
            return AIStatusResponse(
                provider="ollama",
                ok=False,
                latency_ms=int((time.perf_counter() - t0) * 1000),
                error_kind="no_response",
                message=f"Ollama is not reachable at {base}. Start Ollama or switch to Grounded OSS.",
            )

    if config.provider == "gemini":
        if not ((config.gemini_api_key or "").strip() or get_gemini_api_key()):
            return AIStatusResponse(
                provider="gemini",
                ok=False,
                latency_ms=0,
                error_kind="auth_error",
                message="Enter a Gemini API key in UI settings or set GEMINI_API_KEY in local .env / environment.",
            )

        class PingSchema(BaseModel):
            ok: bool

        try:
            _, _ = call_gemini_json(
                'Return strictly {"ok": true}',
                "Return valid JSON only.",
                PingSchema,
                config,
                max_retries=0,
            )
            return AIStatusResponse(
                provider="gemini",
                ok=True,
                latency_ms=int((time.perf_counter() - t0) * 1000),
                message=f"Gemini ({config.gemini_model}) responded cleanly.",
                available_models=["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"],
            )
        except ProviderError as exc:
            return AIStatusResponse(
                provider="gemini",
                ok=False,
                latency_ms=int((time.perf_counter() - t0) * 1000),
                error_kind=exc.error_kind,
                message=exc.message,
            )

    # hf_local
    return AIStatusResponse(
        provider="hf_local",
        ok=True,
        latency_ms=int((time.perf_counter() - t0) * 1000),
        message=f"Local HuggingFace mode configured for '{config.hf_model}' (lazy-loaded on first generation).",
        available_models=["Qwen/Qwen2.5-0.5B-Instruct", "HuggingFaceTB/SmolLM2-360M-Instruct"],
    )
