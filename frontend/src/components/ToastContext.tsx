import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

type ToastKind = "success" | "info" | "error";

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

interface ToastContextValue {
  showToast: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => undefined,
});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, kind: ToastKind = "success") => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev.slice(-3), { id, kind, message }]);
      window.setTimeout(() => {
        dismiss(id);
      }, 3400);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-5 right-5 z-50 flex w-full max-w-xs flex-col gap-2"
      >
        {toasts.map((t) => {
          const styles =
            t.kind === "success"
              ? "border-emerald-500/30 bg-white text-zinc-900 dark:border-emerald-500/30 dark:bg-[#111113] dark:text-zinc-100"
              : t.kind === "error"
              ? "border-red-500/35 bg-white text-red-900 dark:border-red-500/35 dark:bg-[#181113] dark:text-red-100"
              : "border-zinc-300 bg-white text-zinc-900 dark:border-zinc-700 dark:bg-[#111113] dark:text-zinc-100";

          return (
            <div
              key={t.id}
              className={`animate-fade-up pointer-events-auto flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium shadow-lg ${styles}`}
            >
              {t.kind === "success" && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />}
              {t.kind === "error" && <AlertTriangle className="h-4 w-4 shrink-0 text-red-500" />}
              {t.kind === "info" && <Info className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" />}
              <span className="flex-1 leading-snug">{t.message}</span>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
