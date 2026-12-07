import { useState } from "react";
import {
  Briefcase,
  CheckCircle2,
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

interface Props {
  match: MatchItem | null;
  onClose: () => void;
  onDraftEmail: (founderId: string) => void;
  onFounderUpdated: () => void;
}

function statusBadge(status: string): { label: string; cls: string } {
  switch (status) {
    case "public_verified":
    case "smtp_verified":
      return { label: "SMTP / Public Verified", cls: "border-emerald-200 bg-emerald-50 text-emerald-800" };
    case "mx_spf_verified":
      return { label: "MX + SPF Verified", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" };
    case "catch_all_mx_verified":
      return { label: "Catch-All MX Verified", cls: "border-amber-200 bg-amber-50 text-amber-800" };
    case "mx_verified":
      return { label: "MX Verified", cls: "border-sky-200 bg-sky-50 text-sky-800" };
    default:
      return { label: "Unverified Domain", cls: "border-neutral-200 bg-neutral-100 text-neutral-600" };
  }
}

export function FounderProfileDrawer({ match, onClose, onDraftEmail, onFounderUpdated }: Props) {
  const [verifying, setVerifying] = useState(false);
  const [liveCheckResult, setLiveCheckResult] = useState<Record<string, unknown> | null>(null);

  if (!match) return null;

  const f = match.founder;
  const s = f.startup;
  const v = s.verification;
  const badge = statusBadge(f.email_verification_status);

  async function handleLiveVerify() {
    setVerifying(true);
    try {
      const res = await verifyFounderLive(f.id, true);
      setLiveCheckResult(res);
      onFounderUpdated();
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-neutral-200 px-6 py-5">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-sm font-bold text-indigo-800">
              {f.name
                .split(" ")
                .map((p) => p[0])
                .slice(0, 2)
                .join("")}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold text-neutral-900">{f.name}</h2>
                <span className="rounded-full bg-neutral-900 px-2 py-0.5 font-mono-code text-[11px] font-semibold text-white">
                  {match.score}/100
                </span>
              </div>
              <p className="text-sm text-neutral-600">
                {f.role} at <span className="font-semibold text-neutral-900">{s.name}</span>
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-neutral-500">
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
                  className="inline-flex items-center gap-1 text-indigo-600 hover:underline"
                >
                  Website <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Why Matched */}
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-indigo-800">
              <Sparkles className="h-3.5 w-3.5" /> Why {f.name.split(" ")[0]} ranked #{match.rank}
            </div>
            <p className="mt-1.5 text-sm text-neutral-800">{match.reason_summary}</p>
            {match.shared_facts.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {match.shared_facts.map((sf, idx) => (
                  <span
                    key={`${sf.category}-${idx}`}
                    className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-white px-2.5 py-0.5 text-xs font-medium text-indigo-900"
                  >
                    <span className="text-[10px] text-indigo-500">{sf.category}:</span> {sf.label}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Startup Snapshot */}
          <div className="rounded-xl border border-neutral-200 bg-neutral-50/60 p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Startup Thesis</div>
            <p className="mt-1 text-sm text-neutral-800">{s.one_liner}</p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {s.thesis_tags.map((t) => (
                <span key={t} className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-neutral-700 ring-1 ring-neutral-200">
                  {t}
                </span>
              ))}
            </div>
            {s.hiring_focus.length > 0 && (
              <p className="mt-2.5 text-xs text-neutral-600">
                <strong>Typical roles:</strong> {s.hiring_focus.join(" · ")}
              </p>
            )}
            {s.source_urls && s.source_urls.length > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-neutral-200/70 pt-2 text-[11px] text-neutral-500">
                <span>Harvested from:</span>
                {s.source_urls.map((su) => (
                  <a
                    key={su}
                    href={su}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 text-indigo-600 hover:underline"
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
          <div className="rounded-xl border border-neutral-200 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                <Mail className="h-3.5 w-3.5" /> Founder Email & Verification
              </div>
              <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                {badge.label} ({Math.round(f.email_confidence * 100)}%)
              </span>
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg bg-neutral-50 px-3 py-2">
              <span className="font-mono-code text-sm font-semibold text-neutral-900">{f.primary_email}</span>
              <button
                type="button"
                onClick={handleLiveVerify}
                disabled={verifying}
                className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
              >
                {verifying ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                Live MX / SMTP Check
              </button>
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs text-neutral-600">
              <div>
                <span className="text-neutral-400">Mail provider:</span>{" "}
                <strong className="text-neutral-800">{v.mail_provider}</strong>
              </div>
              <div>
                <span className="text-neutral-400">SMTP probe:</span>{" "}
                <span className="font-mono-code text-neutral-800">{v.smtp_probe_status}</span>
              </div>
              <div>
                <span className="text-neutral-400">SPF / DMARC:</span>{" "}
                <strong className="text-neutral-800">
                  {v.has_spf ? "SPF ✓" : "SPF —"} / {v.has_dmarc ? "DMARC ✓" : "DMARC —"}
                </strong>
              </div>
              <div>
                <span className="text-neutral-400">Pattern candidates:</span>{" "}
                <span className="font-mono-code text-[11px]">
                  {f.candidate_emails.slice(0, 2).map((c) => c.email).join(", ")}
                </span>
              </div>
            </div>

            {liveCheckResult && (
              <div className="mt-2.5 flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                Live check updated: {String(liveCheckResult.primary_email)} ({String(liveCheckResult.email_verification_status)})
              </div>
            )}
          </div>

          {/* Experience Timeline */}
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
              <Briefcase className="h-3.5 w-3.5" /> Experience
            </div>
            <div className="mt-2.5 space-y-3 border-l border-neutral-200 pl-4">
              <div>
                <div className="text-sm font-semibold text-neutral-900">{f.role}</div>
                <div className="text-xs text-neutral-600">{s.name} · Present · {s.hq_city}</div>
                <p className="mt-1 text-xs leading-relaxed text-neutral-600">{f.bio}</p>
              </div>
              {f.past_companies.map((pc, idx) => (
                <div key={`${pc.company}-${idx}`}>
                  <div className="text-sm font-medium text-neutral-900">{pc.role}</div>
                  <div className="text-xs text-neutral-600">
                    {pc.company} {pc.period ? `· ${pc.period}` : ""}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Education */}
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
              <GraduationCap className="h-3.5 w-3.5" /> Education
            </div>
            <div className="mt-2 space-y-2">
              {f.education.map((ed, idx) => (
                <div key={`${ed.school}-${idx}`} className="rounded-lg border border-neutral-200 px-3 py-2">
                  <div className="text-sm font-medium text-neutral-900">{ed.school}</div>
                  <div className="text-xs text-neutral-600">
                    {ed.degree} · {ed.field} {ed.grad_year ? `(${ed.grad_year})` : ""}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Interests */}
          {f.interests.length > 0 && (
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Interests</div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {f.interests.map((it) => (
                  <span key={it} className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs text-neutral-700">
                    {it}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer CTA */}
        <div className="flex items-center justify-between border-t border-neutral-200 bg-neutral-50 px-6 py-4">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-neutral-500">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            Safe test mode active
          </span>
          <button
            type="button"
            onClick={() => {
              onDraftEmail(f.id);
              onClose();
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-neutral-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-neutral-800"
          >
            <Send className="h-3.5 w-3.5" />
            Draft Personalized Email
          </button>
        </div>
      </div>
    </div>
  );
}
