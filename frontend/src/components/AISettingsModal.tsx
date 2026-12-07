import { useState } from "react";
import { AlertTriangle, CheckCircle2, Cpu, Loader2, ShieldCheck, X } from "lucide-react";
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
    subtitle: "ONNX all-MiniLM-L6-v2 embeddings + zero-hallucination fact synthesizer. No API keys, works offline.",
    badge: "Free · 0 Keys",
  },
  {
    id: "ollama",
    title: "Ollama (Local LLM)",
    subtitle: "Connects to local Ollama REST API (llama3.2, qwen2.5, mistral) with timeout & bad-JSON protection.",
    badge: "Local Open-Source",
  },
  {
    id: "gemini",
    title: "Gemini API (Runtime Key)",
    subtitle: "Uses your own Gemini API key in browser session memory only (never saved to repository) with 429 rate-limit backoff.",
    badge: "Cloud BYO Key",
  },
  {
    id: "hf_local",
    title: "Local HuggingFace CPU",
    subtitle: "Runs small open-weight transformers locally on CPU (lazy-loaded). Best when Ollama isn't installed.",
    badge: "Open Weights",
  },
];

export function AISettingsModal({ open, config, onChange, onClose }: Props) {
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<AIStatusResponse | null>(null);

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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-2xl rounded-2xl border border-neutral-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-neutral-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Cpu className="h-5 w-5 text-indigo-600" />
            <div>
              <h2 className="text-base font-semibold text-neutral-900">AI Engine & Fallback Settings</h2>
              <p className="text-xs text-neutral-500">
                Switch seamlessly across Grounded OSS, Ollama, Gemini API, or Local HF with resilient error handling.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 px-6 py-5">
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
                  className={`rounded-xl border p-3.5 text-left transition ${
                    active
                      ? "border-indigo-600 bg-indigo-50/60 ring-1 ring-indigo-600"
                      : "border-neutral-200 bg-white hover:border-neutral-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-neutral-900">{p.title}</span>
                    <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-700">
                      {p.badge}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">{p.subtitle}</p>
                </button>
              );
            })}
          </div>

          {config.provider === "ollama" && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-neutral-700">Ollama Base URL</label>
                <input
                  value={config.ollama_url}
                  onChange={(e) => onChange({ ...config, ollama_url: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm"
                  placeholder="http://localhost:11434"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700">Model Tag</label>
                <input
                  value={config.ollama_model}
                  onChange={(e) => onChange({ ...config, ollama_model: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm"
                  placeholder="llama3.2:3b"
                />
              </div>
            </div>
          )}

          {config.provider === "gemini" && (
            <div className="space-y-3 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-neutral-700">
                    Gemini API Key (Session memory only)
                  </label>
                  <input
                    type="password"
                    value={config.gemini_api_key}
                    onChange={(e) => onChange({ ...config, gemini_api_key: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm"
                    placeholder="AIza... (or leave blank to use GEMINI_API_KEY env)"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700">Gemini Model</label>
                  <select
                    value={config.gemini_model}
                    onChange={(e) => onChange({ ...config, gemini_model: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm"
                  >
                    <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                    <option value="gemini-2.5-flash-lite">gemini-2.5-flash-lite</option>
                    <option value="gemini-2.0-flash">gemini-2.0-flash</option>
                  </select>
                </div>
              </div>
              <p className="flex items-center gap-1.5 text-[11px] text-neutral-600">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                Held only in React memory during this session; never written to disk or committed to git.
              </p>
            </div>
          )}

          {config.provider === "hf_local" && (
            <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4">
              <label className="block text-xs font-medium text-neutral-700">HuggingFace Model ID</label>
              <input
                value={config.hf_model}
                onChange={(e) => onChange({ ...config, hf_model: e.target.value })}
                className="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm"
              />
            </div>
          )}

          <label className="flex items-start gap-2.5 rounded-xl border border-neutral-200 px-3.5 py-2.5 text-xs text-neutral-700">
            <input
              type="checkbox"
              checked={config.fallback_to_grounded}
              onChange={(e) => onChange({ ...config, fallback_to_grounded: e.target.checked })}
              className="mt-0.5 rounded border-neutral-300 text-indigo-600"
            />
            <span>
              <strong>Automatic resilience fallback:</strong> If Ollama/Gemini hits no response, timeout, HTTP 429 rate
              limit, or malformed JSON, automatically fall back to <strong>Grounded OSS</strong> and show a clear notice.
            </span>
          </label>

          {status && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs ${
                status.ok
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : "border-amber-200 bg-amber-50 text-amber-900"
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span className="flex items-center gap-1.5">
                  {status.ok ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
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
                      className="rounded-md border border-neutral-300 bg-white px-2 py-0.5 font-mono-code text-[11px] text-neutral-700 hover:border-indigo-500"
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-neutral-200 px-6 py-4">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing}
            className="inline-flex items-center gap-2 rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-xs font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-50"
          >
            {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Test Provider Connection
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-neutral-900 px-4 py-2 text-xs font-medium text-white hover:bg-neutral-800"
          >
            Save & Close
          </button>
        </div>
      </div>
    </div>
  );
}
