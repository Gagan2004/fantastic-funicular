import { useEffect, useState } from "react";
import { AlertTriangle, Check, CheckCircle2, Cpu, Loader2, ShieldCheck, X } from "lucide-react";
import type { AIConfig, AIProviderType, AIStatusResponse } from "../types";
import { testAIProvider } from "../api";

interface Props {
  open: boolean;
  config: AIConfig;
  onChange: (next: AIConfig) => void;
  onClose: () => void;
}

const PROVIDERS: {
  id: AIProviderType;
  title: string;
  subtitle: string;
  badge: string;
}[] = [
  {
    id: "grounded_oss",
    title: "Grounded OSS (Default)",
    subtitle:
      "Quantized ONNX MiniLM embeddings + zero-hallucination fact synthesizer. No API keys, fast cold starts.",
    badge: "Free · 0 Keys",
  },
  {
    id: "gemini",
    title: "Gemini API (BYO Key)",
    subtitle:
      "Extracts nuanced CV facts/links and drafts natural cold emails using your session key with 429 rate-limit backoff.",
    badge: "Cloud BYO Key",
  },
  {
    id: "ollama",
    title: "Ollama (Local LLM)",
    subtitle:
      "Connects to local Ollama REST API (llama3.2, qwen2.5, mistral) with timeout & bad-JSON protection.",
    badge: "Local Open-Source",
  },
  {
    id: "hf_local",
    title: "Local HuggingFace CPU",
    subtitle:
      "Runs small open-weight transformers locally on CPU (lazy-loaded). Best for local development.",
    badge: "Open Weights",
  },
];

export function AISettingsModal({ open, config, onChange, onClose }: Props) {
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<AIStatusResponse | null>(null);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleTest() {
    setTesting(true);
    try {
      const res = await testAIProvider(config);
      setStatus(res);
    } catch (err) {
      setStatus({
        provider: config.provider,
        ok: false,
        latency_ms: 0,
        error_kind: "no_response",
        message: err instanceof Error ? err.message : "Connection test failed",
        available_models: [],
        details: {},
      });
    } finally {
      setTesting(false);
    }
  }

  const inputCls =
    "mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm text-zinc-900 focus:border-emerald-500 focus:outline-none dark:border-zinc-700 dark:bg-[#09090B] dark:text-zinc-100";

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#111113]"
      >
        <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <Cpu className="h-5 w-5 text-emerald-500" />
            <div>
              <h2 className="text-base font-semibold text-zinc-950 dark:text-white">
                AI Engine & Fallback Settings
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Switch seamlessly across Grounded OSS, Gemini API, Ollama, or Local HF.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 px-6 py-5">
          {/* Quick Guide for New Visitors */}
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 text-xs dark:border-zinc-800 dark:bg-[#09090B]">
            <div className="font-semibold text-zinc-950 dark:text-white">How AI Engine & Fallback works</div>
            <div className="mt-2 grid grid-cols-1 gap-2 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400 sm:grid-cols-3">
              <div>
                <strong className="text-zinc-900 dark:text-zinc-200">1. Semantic Ranking:</strong> Always runs locally
                on quantized ONNX MiniLM embeddings (0 keys required).
              </div>
              <div>
                <strong className="text-zinc-900 dark:text-zinc-200">2. CV & Draft Writer:</strong> Grounded OSS uses
                zero-hallucination rules; Gemini/Ollama write freer prose from those same verified facts.
              </div>
              <div>
                <strong className="text-zinc-900 dark:text-zinc-200">3. Auto Fallback:</strong> If a cloud/local LLM
                times out, hits HTTP 429, or returns bad JSON, Proffer falls back to Grounded OSS with a clear notice.
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {PROVIDERS.map((p) => {
              const active = config.provider === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onChange({ ...config, provider: p.id });
                    setStatus(null);
                  }}
                  className={`rounded-lg border p-3.5 text-left transition ${
                    active
                      ? "border-emerald-500/50 bg-emerald-500/[0.06]"
                      : "border-zinc-200 bg-white hover:border-zinc-300 dark:border-zinc-800 dark:bg-[#09090B] dark:hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-zinc-950 dark:text-white">
                      {active && <Check className="h-3.5 w-3.5 text-emerald-500" />}
                      {p.title}
                    </span>
                    <span className="rounded bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                      {p.badge}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">{p.subtitle}</p>
                </button>
              );
            })}
          </div>

          {config.provider === "ollama" && (
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-[#09090B] sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Ollama Base URL
                </label>
                <input
                  value={config.ollama_url}
                  onChange={(e) => onChange({ ...config, ollama_url: e.target.value })}
                  className={inputCls}
                  placeholder="http://localhost:11434"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">Model Tag</label>
                <input
                  value={config.ollama_model}
                  onChange={(e) => onChange({ ...config, ollama_model: e.target.value })}
                  className={inputCls}
                  placeholder="llama3.2:3b"
                />
              </div>
            </div>
          )}

          {config.provider === "gemini" && (
            <div className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-[#09090B]">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Gemini API Key (Session memory only)
                  </label>
                  <input
                    type="password"
                    value={config.gemini_api_key}
                    onChange={(e) => onChange({ ...config, gemini_api_key: e.target.value })}
                    className={inputCls}
                    placeholder="AIza... (or use GEMINI_API_KEY env)"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">Gemini Model</label>
                  <select
                    value={config.gemini_model}
                    onChange={(e) => onChange({ ...config, gemini_model: e.target.value })}
                    className={inputCls}
                  >
                    <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                    <option value="gemini-2.5-flash-lite">gemini-2.5-flash-lite</option>
                    <option value="gemini-2.0-flash">gemini-2.0-flash</option>
                  </select>
                </div>
              </div>
              <p className="flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                Held only in React memory during this browser session; never written to disk or committed to git.
              </p>
            </div>
          )}

          {config.provider === "hf_local" && (
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-[#09090B]">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                HuggingFace Model ID
              </label>
              <input
                value={config.hf_model}
                onChange={(e) => onChange({ ...config, hf_model: e.target.value })}
                className={inputCls}
              />
            </div>
          )}

          <label className="flex items-start gap-2.5 rounded-lg border border-zinc-200 px-3.5 py-2.5 text-xs text-zinc-700 dark:border-zinc-800 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={config.fallback_to_grounded}
              onChange={(e) => onChange({ ...config, fallback_to_grounded: e.target.checked })}
              className="mt-0.5 rounded border-zinc-300 accent-emerald-500"
            />
            <span>
              <strong className="text-zinc-950 dark:text-white">Automatic resilience fallback:</strong> If
              Ollama/Gemini hits no response, timeout, HTTP 429 rate limit, or malformed JSON, automatically fall back to{" "}
              <strong className="text-zinc-950 dark:text-white">Grounded OSS</strong> and show a clear notice.
            </span>
          </label>

          {status && (
            <div
              className={`rounded-lg border px-4 py-3 text-xs ${
                status.ok
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-950 dark:text-emerald-200"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-950 dark:text-amber-200"
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span className="flex items-center gap-1.5">
                  {status.ok ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-amber-500" />
                  )}
                  {status.ok ? "Connected" : `Issue (${status.error_kind || "error"})`}
                </span>
                <span className="font-mono-code text-[11px]">{status.latency_ms} ms</span>
              </div>
              <p className="mt-1">{status.message}</p>
              {status.available_models.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {status.available_models.slice(0, 8).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        if (config.provider === "ollama") onChange({ ...config, ollama_model: m });
                        if (config.provider === "gemini") onChange({ ...config, gemini_model: m });
                      }}
                      className="rounded border border-zinc-300 bg-white px-2 py-0.5 font-mono-code text-[11px] text-zinc-700 hover:border-emerald-500 dark:border-zinc-700 dark:bg-[#09090B] dark:text-zinc-200"
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-zinc-200 px-6 py-4 dark:border-zinc-800">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-[#141417] dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Test Provider Connection
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
          >
            Save & Close
          </button>
        </div>
      </div>
    </div>
  );
}
