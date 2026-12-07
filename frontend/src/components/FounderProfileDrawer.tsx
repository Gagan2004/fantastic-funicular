import { useEffect, useState } from "react";
import {
  Briefcase,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  GraduationCap,
  Loader2,
  Mail,
  MapPin,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import type { MatchItem } from "../types";
import { verifyFounderLive } from "../api";
import { useToast } from "./ToastContext";

interface Props {
  match: MatchItem | null;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  generating?: boolean;
  onClose: () => void;
  onDraftEmail: (founderId: string) => void;
  onFounderUpdated: () => void;
}

function statusBadge(status: string): { label: string; cls: string } {
  switch (status) {
    case "public_verified":
    case "smtp_verified":
    case "mx_spf_verified":
      return {
        label: status === "mx_spf_verified" ? "MX + SPF Verified" : "SMTP / Public Verified",
        cls: "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      };
    case "catch_all_mx_verified":
      return {
        label: "Catch-All MX Verified",
        cls: "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      };
    case "mx_verified":
      return {
        label: "MX Verified",
        cls: "border-zinc-300 bg-zinc-100 text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200",
      };
    default:
      return {
        label: "Unverified Domain",
        cls: "border-zinc-200 bg-zinc-100 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400",
      };
  }
}

export function FounderProfileDrawer({
  match,
  hasPrev = false,
  hasNext = false,
  onPrev,
  onNext,
  generating = false,
  onClose,
  onDraftEmail,
  onFounderUpdated,
}: Props) {
  const { showToast } = useToast();
  const [verifying, setVerifying] = useState(false);
  const [liveCheckResult, setLiveCheckResult] = useState<Record<string, unknown> | null>(null);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);

  useEffect(() => {
    setLiveCheckResult(null);
  }, [match?.founder.id]);

  useEffect(() => {
    if (!match) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [match, onClose]);

  if (!match) return null;

  const f = match.founder;
  const s = f.startup;
  const v = s.verification;
  const badge = statusBadge(f.email_verification_status);
  const sb = match.score_breakdown;

  async function handleLiveVerify() {
    setVerifying(true);
    try {
      const res = await verifyFounderLive(f.id, true);
      setLiveCheckResult(res);
      onFounderUpdated();
      showToast(`Live DNS/MX check complete for ${s.domain}`, "success");
    } catch {
      showToast("Live MX check failed", "error");
    } finally {
      setVerifying(false);
    }
  }

  async function copyEmail(email: string) {
    try {
      await navigator.clipboard.writeText(email);
      setCopiedEmail(email);
      showToast(`Copied ${email}`, "success");
      window.setTimeout(() => setCopiedEmail(null), 1800);
    } catch {
      showToast("Clipboard unavailable", "error");
    }
  }

  const breakdownRows = [
    { label: "Semantic Similarity", value: sb.semantic, max: 40 },
    { label: "Alma Mater / Network", value: sb.alma_mater, max: 25 },
    { label: "Skills & Thesis", value: sb.skills, max: 20 },
    { label: "Past Company", value: sb.past_company, max: 20 },
    { label: "City & Stage", value: sb.location_stage, max: 12 },
    { label: "Shared Interests", value: sb.interests, max: 10 },
  ];

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-40 flex justify-end bg-zinc-950/60 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-xl flex-col border-l border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#0D0D0F]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200 px-6 py-5 dark:border-zinc-800">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-100 text-sm font-semibold text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
              {f.name
                .split(" ")
                .map((p) => p[0])
                .slice(0, 2)
                .join("")}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-zinc-950 dark:text-white">{f.name}</h2>
                <span className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono-code text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  {match.score}/100
                </span>
              </div>
              <p className="text-sm text-zinc-600 dark:text-zinc-300">
                {f.role} at <span className="font-semibold text-zinc-950 dark:text-white">{s.name}</span>
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" />
                  {f.city}
                </span>
                <span>·</span>
                <span>{s.stage}</span>
                <span>·</span>
                <span>{s.sector}</span>
                <a
                  href={s.website}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  Website <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={!hasPrev}
              onClick={onPrev}
              title="Previous founder"
              className="rounded-md border border-zinc-200 p-1.5 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!hasNext}
              onClick={onNext}
              title="Next founder"
              className="rounded-md border border-zinc-200 p-1.5 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close (Esc)"
              className="ml-1 rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Why Matched + Score Breakdown */}
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-[#141417]">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-300">
              <Sparkles className="h-3.5 w-3.5 text-emerald-500" /> Why {f.name.split(" ")[0]} ranked #{match.rank}
            </div>
            <p className="mt-1.5 text-sm text-zinc-800 dark:text-zinc-200">{match.reason_summary}</p>
            {match.shared_facts.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {match.shared_facts.map((sf, idx) => (
                  <span
                    key={`${sf.category}-${idx}`}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    <span className="text-[10px] text-zinc-400">{sf.category}:</span> {sf.label}
                  </span>
                ))}
              </div>
            )}

            {/* Score Breakdown Bars */}
            <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              {breakdownRows.map((row) => {
                const pct = Math.max(0, Math.min(100, Math.round((row.value / row.max) * 100)));
                return (
                  <div key={row.label}>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500 dark:text-zinc-400">{row.label}</span>
                      <span className="font-mono-code font-medium text-zinc-900 dark:text-zinc-200">
                        +{row.value.toFixed(1)}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                      <div
                        className={`h-full rounded-full ${row.value > 0 ? "bg-emerald-500" : "bg-zinc-400"}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Startup Snapshot */}
          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-[#141417]">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Startup Thesis
            </div>
            <p className="mt-1 text-sm text-zinc-800 dark:text-zinc-200">{s.one_liner}</p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {s.thesis_tags.map((t) => (
                <span
                  key={t}
                  className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[11px] font-medium text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                >
                  {t}
                </span>
              ))}
            </div>
            {s.hiring_focus.length > 0 && (
              <p className="mt-2.5 text-xs text-zinc-600 dark:text-zinc-400">
                <strong className="text-zinc-900 dark:text-zinc-200">Typical roles:</strong>{" "}
                {s.hiring_focus.join(" · ")}
              </p>
            )}
            {s.source_urls && s.source_urls.length > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-2 text-[11px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                <span>Harvested from:</span>
                {s.source_urls.map((su) => (
                  <a
                    key={su}
                    href={su}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 text-emerald-600 hover:underline dark:text-emerald-400"
                  >
                    {su.includes("ycombinator.com")
                      ? "YC Directory"
                      : su.includes("peakxv.com")
                      ? "Peak XV"
                      : su.includes("blume.vc")
                      ? "Blume"
                      : su.includes("github.com")
                      ? "GitHub"
                      : "Website"}
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* Email Verification Card */}
          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-[#141417]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                <Mail className="h-3.5 w-3.5" /> Founder Email & Verification
              </div>
              <span className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                {badge.label} ({Math.round(f.email_confidence * 100)}%)
              </span>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 dark:border-zinc-800 dark:bg-[#09090B]">
              <div className="flex items-center gap-2">
                <span className="font-mono-code text-sm font-semibold text-zinc-900 dark:text-white">
                  {f.primary_email}
                </span>
                <button
                  type="button"
                  onClick={() => void copyEmail(f.primary_email)}
                  className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-2 py-0.5 text-[11px] font-medium text-zinc-600 hover:text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:text-white"
                >
                  {copiedEmail === f.primary_email ? (
                    <Check className="h-3 w-3 text-emerald-500" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  Copy
                </button>
              </div>
              <button
                type="button"
                onClick={handleLiveVerify}
                disabled={verifying}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                {verifying ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                Live MX Check
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-zinc-600 dark:text-zinc-400">
              <div>
                <span>Mail provider:</span>{" "}
                <strong className="text-zinc-900 dark:text-zinc-200">{v.mail_provider}</strong>
              </div>
              <div>
                <span>SMTP probe:</span>{" "}
                <span className="font-mono-code text-zinc-800 dark:text-zinc-200">{v.smtp_probe_status}</span>
              </div>
              <div>
                <span>SPF / DMARC:</span>{" "}
                <strong className="text-zinc-900 dark:text-zinc-200">
                  {v.has_spf ? "SPF ✓" : "SPF —"} / {v.has_dmarc ? "DMARC ✓" : "DMARC —"}
                </strong>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <span>Alternates:</span>
                {f.candidate_emails.slice(1, 3).map((c) => (
                  <button
                    key={c.email}
                    type="button"
                    onClick={() => void copyEmail(c.email)}
                    title={`Click to copy ${c.email}`}
                    className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono-code text-[10px] text-zinc-700 hover:text-zinc-950 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:text-white"
                  >
                    {c.email}
                  </button>
                ))}
              </div>
            </div>

            {liveCheckResult && (
              <div className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                Live check updated: {String(liveCheckResult.primary_email)} (
                {String(liveCheckResult.email_verification_status)})
              </div>
            )}
          </div>

          {/* Experience Timeline */}
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              <Briefcase className="h-3.5 w-3.5" /> Experience
            </div>
            <div className="mt-2.5 space-y-3 border-l border-zinc-200 pl-4 dark:border-zinc-800">
              <div>
                <div className="text-sm font-semibold text-zinc-950 dark:text-white">{f.role}</div>
                <div className="text-xs text-zinc-600 dark:text-zinc-400">
                  {s.name} · Present · {s.hq_city}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">{f.bio}</p>
              </div>
              {f.past_companies.map((pc, idx) => (
                <div key={`${pc.company}-${idx}`}>
                  <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{pc.role}</div>
                  <div className="text-xs text-zinc-600 dark:text-zinc-400">
                    {pc.company} {pc.period ? `· ${pc.period}` : ""}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Education */}
          {f.education.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                <GraduationCap className="h-3.5 w-3.5" /> Education
              </div>
              <div className="mt-2 space-y-2">
                {f.education.map((ed, idx) => (
                  <div
                    key={`${ed.school}-${idx}`}
                    className="rounded-lg border border-zinc-200 px-3 py-2 dark:border-zinc-800 dark:bg-[#141417]"
                  >
                    <div className="text-sm font-medium text-zinc-950 dark:text-white">{ed.school}</div>
                    <div className="text-xs text-zinc-600 dark:text-zinc-400">
                      {ed.degree} · {ed.field} {ed.grad_year ? `(${ed.grad_year})` : ""}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Interests */}
          {f.interests.length > 0 && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Interests
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {f.interests.map((it) => (
                  <span
                    key={it}
                    className="rounded-md border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-xs text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                  >
                    {it}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer CTA */}
        <div className="flex items-center justify-between border-t border-zinc-200 bg-zinc-50 px-6 py-4 dark:border-zinc-800 dark:bg-[#09090B]">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            Safe test mode active
          </span>
          <button
            type="button"
            disabled={generating}
            onClick={() => onDraftEmail(f.id)}
            className="inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
          >
            {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            Draft Personalized Email
          </button>
        </div>
      </div>
    </div>
  );
}
