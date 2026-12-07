import { useEffect, useState } from "react";
import { subscribeLoading } from "../api";

interface LoaderDialogue {
  emoji: string;
  text: string;
}

const LOADER_DIALOGUES: LoaderDialogue[] = [
  {
    emoji: "🛌",
    text: "Free-tier servers need their beauty sleep. Give us a moment to wake it up!",
  },
  {
    emoji: "🧙",
    text: "A wizard is fetching your data from a free-tier tower. It's a long climb. Please wait.",
  },
  {
    emoji: "🐌",
    text: "Powered by free tier and good vibes. Mostly vibes. Please wait a moment.",
  },
  {
    emoji: "⏳",
    text: "Free tier doing its thing, one sec!",
  },
  {
    emoji: "🔥",
    text: "Warming up the free-tier engines...",
  },
  {
    emoji: "🐢",
    text: "Slow and steady (it's free tier). Hang on!",
  },
  {
    emoji: "🙏",
    text: "Heads up: we're on free tier, so things can be a bit slow. Thanks for sticking with us!",
  },
  {
    emoji: "💛",
    text: "Everything's free-tier here, so we may need a moment. Thanks for your patience!",
  },
];

export function ScreenLoader() {
  const [visible, setVisible] = useState(false);
  const [msgIdx, setMsgIdx] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    let showTimer: number | undefined;
    const unsubscribe = subscribeLoading((count) => {
      if (count > 0) {
        if (showTimer === undefined) {
          showTimer = window.setTimeout(() => {
            setMsgIdx(Math.floor(Math.random() * LOADER_DIALOGUES.length));
            setElapsedSec(0);
            setVisible(true);
          }, 280);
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

  useEffect(() => {
    if (!visible) return;
    const rotateId = window.setInterval(() => {
      setMsgIdx((prev) => (prev + 1) % LOADER_DIALOGUES.length);
    }, 3200);
    const secId = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => {
      window.clearInterval(rotateId);
      window.clearInterval(secId);
    };
  }, [visible]);

  if (!visible) return null;

  const current = LOADER_DIALOGUES[msgIdx] || LOADER_DIALOGUES[0];

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-zinc-950/65 p-4 backdrop-blur-xs"
    >
      <div className="animate-fade-up w-full max-w-md overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#111113]">
        {/* Top status strip */}
        <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-2.5 dark:border-zinc-800/80">
          <div className="flex items-center gap-2 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            <span>Connecting to backend</span>
          </div>
          <span className="font-mono-code text-[11px] text-zinc-400 dark:text-zinc-500">
            {elapsedSec}s
          </span>
        </div>

        {/* Main Dialogue Body */}
        <div className="px-5 py-5">
          <div key={msgIdx} className="animate-fade-up flex items-center gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-2xl dark:border-zinc-800 dark:bg-[#09090B]">
              <span aria-hidden="true">{current.emoji}</span>
            </div>
            <p className="text-sm font-medium leading-relaxed text-zinc-900 dark:text-zinc-100">
              <span className="sr-only">{current.emoji} </span>
              {current.text}
            </p>
          </div>

          {/* Subtle progress dots */}
          <div className="mt-4 flex items-center justify-between">
            <div className="flex items-center gap-1">
              {LOADER_DIALOGUES.map((d, i) => (
                <span
                  key={d.text}
                  className={`h-1 rounded-full transition-all duration-300 ${
                    i === msgIdx
                      ? "w-4 bg-emerald-500"
                      : "w-1 bg-zinc-200 dark:bg-zinc-800"
                  }`}
                />
              ))}
            </div>
            <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
              Free Tier
            </span>
          </div>
        </div>

        {/* Bottom indeterminate shimmer track */}
        <div className="h-0.5 w-full overflow-hidden bg-zinc-100 dark:bg-zinc-800">
          <div className="animate-shimmer h-full w-1/3 bg-emerald-500" />
        </div>
      </div>
    </div>
  );
}
