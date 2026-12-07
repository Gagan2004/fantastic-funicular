import { useEffect, useState } from "react";
import { subscribeLoading } from "../api";

export function ScreenLoader() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let showTimer: number | undefined;
    const unsubscribe = subscribeLoading((count) => {
      if (count > 0) {
        if (showTimer === undefined) {
          showTimer = window.setTimeout(() => {
            setVisible(true);
          }, 350);
        }
      } else {
        if (showTimer !== undefined) {
          window.clearTimeout(showTimer);
          showTimer = undefined;
        }
        setVisible(false);
      }
    });

    return () => {
      unsubscribe();
      if (showTimer !== undefined) window.clearTimeout(showTimer);
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-xs"
    >
      <div className="animate-fade-up w-full max-w-md rounded-xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-[#111113]">
        <div className="flex items-start gap-3.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
          </div>
          <div className="space-y-1.5">
            <p className="text-sm font-medium leading-relaxed text-zinc-900 dark:text-zinc-100">
              🐢 Our servers are on a free-tier diet, so they move at their own pace. Thanks for your patience, good
              things come to those who wait!
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
