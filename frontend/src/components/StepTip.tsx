import { useState } from "react";
import { Info, X } from "lucide-react";

interface Props {
  storageKey: string;
  title: string;
  text: string;
}

export function StepTip({ storageKey, title, text }: Props) {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(storageKey) === "1";
    } catch {
      return false;
    }
  });

  if (dismissed) return null;

  function dismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(storageKey, "1");
    } catch {
      // ignore storage errors
    }
  }

  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-zinc-200 bg-white px-3.5 py-2.5 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-300">
      <div className="flex items-start gap-2">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
        <span>
          <strong className="font-semibold text-zinc-950 dark:text-white">{title}:</strong> {text}
        </span>
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss tip"
        className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-white"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
