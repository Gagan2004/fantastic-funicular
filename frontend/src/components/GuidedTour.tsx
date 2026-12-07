import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Compass, ExternalLink, X } from "lucide-react";

export interface TourStop {
  id: string;
  selector: string;
  title: string;
  description: string;
  howItWorks: string;
  actionLabel?: string;
  onAction?: () => void;
  ensureVisible?: () => void;
}

interface Props {
  open: boolean;
  stops: TourStop[];
  onClose: () => void;
}

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function GuidedTour({ open, stops, onClose }: Props) {
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<RectBox | null>(null);

  const current = stops[stepIdx] || stops[0];

  const measure = useCallback(() => {
    if (!open || !current) return;
    const el = document.querySelector(current.selector);
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    const pad = 6;
    setRect({
      top: Math.max(4, r.top - pad),
      left: Math.max(4, r.left - pad),
      width: r.width + pad * 2,
      height: r.height + pad * 2,
    });
  }, [open, current]);

  useEffect(() => {
    if (!open) {
      setStepIdx(0);
      return;
    }
    current?.ensureVisible?.();
    const t = window.setTimeout(() => {
      const el = current ? document.querySelector(current.selector) : null;
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      window.setTimeout(measure, 80);
    }, 50);

    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, stepIdx, current, measure]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowRight") {
        if (stepIdx < stops.length - 1) setStepIdx((i) => i + 1);
        else onClose();
      } else if (e.key === "ArrowLeft") {
        if (stepIdx > 0) setStepIdx((i) => i - 1);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, stepIdx, stops.length, onClose]);

  if (!open || !current) return null;

  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const popWidth = Math.min(360, vw - 24);

  let popTop = Math.max(24, vh / 2 - 120);
  let popLeft = Math.max(12, vw / 2 - popWidth / 2);

  if (rect) {
    const spaceBelow = vh - (rect.top + rect.height);
    const preferBelow = spaceBelow >= 240 || rect.top < 240;
    popTop = preferBelow
      ? Math.min(vh - 240, rect.top + rect.height + 12)
      : Math.max(12, rect.top - 240);
    popLeft = Math.min(Math.max(12, rect.left + rect.width / 2 - popWidth / 2), vw - popWidth - 12);
  }

  return (
    <div className="fixed inset-0 z-40 pointer-events-auto">
      {/* Click-catcher backdrop */}
      <div
        onClick={onClose}
        className={`fixed inset-0 ${rect ? "bg-transparent" : "bg-zinc-950/60 backdrop-blur-xs"}`}
      />

      {/* Spotlight Ring with giant outer shadow */}
      {rect && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-xl border-2 border-emerald-500 transition-all duration-200"
          style={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            boxShadow: "0 0 0 9999px rgba(9, 9, 11, 0.64)",
          }}
        />
      )}

      {/* Guided Popover Card */}
      <div
        role="dialog"
        aria-label={current.title}
        onClick={(e) => e.stopPropagation()}
        style={{ top: popTop, left: popLeft, width: popWidth }}
        className="animate-fade-up fixed z-50 rounded-xl border border-zinc-200 bg-white p-4 shadow-2xl dark:border-zinc-700 dark:bg-[#111113]"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            <Compass className="h-3.5 w-3.5" />
            Quick Tour · {stepIdx + 1} / {stops.length}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Skip tour"
            className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <h3 className="mt-1.5 text-sm font-semibold text-zinc-950 dark:text-white">{current.title}</h3>
        <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">{current.description}</p>

        <div className="mt-2.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px] leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-300">
          <strong className="text-zinc-950 dark:text-white">How it works:</strong> {current.howItWorks}
        </div>

        {current.actionLabel && current.onAction && (
          <button
            type="button"
            onClick={current.onAction}
            className="mt-2.5 inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-500/20 dark:text-emerald-300"
          >
            {current.actionLabel}
            <ExternalLink className="h-3 w-3" />
          </button>
        )}

        <div className="mt-4 flex items-center justify-between border-t border-zinc-100 pt-3 dark:border-zinc-800">
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] font-medium text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
          >
            Skip tour
          </button>

          <div className="flex items-center gap-1.5">
            {stepIdx > 0 && (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <ArrowLeft className="h-3 w-3" />
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (stepIdx < stops.length - 1) setStepIdx((i) => i + 1);
                else onClose();
              }}
              className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-3 py-1 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
            >
              {stepIdx < stops.length - 1 ? (
                <>
                  Next
                  <ArrowRight className="h-3 w-3" />
                </>
              ) : (
                "Got it"
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
