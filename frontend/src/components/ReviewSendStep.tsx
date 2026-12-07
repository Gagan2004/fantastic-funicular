import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Paperclip,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type {
  AIConfig,
  DeliveryModeType,
  EmailDraft,
  ToneType,
} from "../types";
import { generateEmails, sendTestEmail } from "../api";

interface Props {
  profileId: number;
  candidateEmail: string;
  drafts: EmailDraft[];
  aiConfig: AIConfig;
  notices: string[];
  onDraftsChanged: (next: EmailDraft[]) => void;
  onSentSuccess: () => void;
  onBackToPeople: () => void;
  onGoToTracker: () => void;
}

export function ReviewSendStep({
  profileId,
  candidateEmail,
  drafts,
  aiConfig,
  notices,
  onDraftsChanged,
  onSentSuccess,
  onBackToPeople,
  onGoToTracker,
}: Props) {
  const [idx, setIdx] = useState(0);
  const [tone, setTone] = useState<ToneType>("concise_direct");
  const [attachCv, setAttachCv] = useState(true);
  const [deliveryMode, setDeliveryMode] = useState<DeliveryModeType>("local_outbox");
  const [testRecipient, setTestRecipient] = useState(candidateEmail || "");
  const [smtpHost, setSmtpHost] = useState("smtp.gmail.com");
  const [smtpPort, setSmtpPort] = useState(587);
  const [smtpUser, setSmtpUser] = useState(candidateEmail || "");
  const [smtpPass, setSmtpPass] = useState("");
  const [regenerating, setRegenerating] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentResultByFounder, setSentResultByFounder] = useState<Record<string, Record<string, unknown>>>({});
  const [error, setError] = useState<string | null>(null);
  const [localNotices, setLocalNotices] = useState<string[]>(notices);

  useEffect(() => {
    setLocalNotices(notices);
  }, [notices]);

  useEffect(() => {
    if (idx >= drafts.length && drafts.length > 0) {
      setIdx(0);
    }
  }, [drafts.length, idx]);

  if (drafts.length === 0) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl border border-neutral-200 bg-white p-10 text-center">
        <h2 className="font-serif-display text-2xl text-neutral-900">No drafts queued yet</h2>
        <p className="mt-2 text-sm text-neutral-600">
          Select one or more Indian startup founders from Step 2 to generate personalized drafts.
        </p>
        <button
          type="button"
          onClick={onBackToPeople}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-neutral-900 px-4 py-2 text-xs font-semibold text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to People
        </button>
      </div>
    );
  }

  const current = drafts[idx] || drafts[0];
  const f = current.founder;
  const s = f.startup;
  const sentDelivery = sentResultByFounder[f.id];

  function updateCurrentField(field: "subject" | "body", val: string) {
    const next = drafts.map((d, i) => (i === idx ? { ...d, [field]: val } : d));
    onDraftsChanged(next);
  }

  async function handleRegenerate(nextTone: ToneType) {
    setTone(nextTone);
    setRegenerating(true);
    setError(null);
    try {
      const res = await generateEmails({
        profile_id: profileId,
        founder_ids: [f.id],
        tone: nextTone,
        ai_config: aiConfig,
      });
      if (res.drafts[0]) {
        const next = drafts.map((d, i) => (i === idx ? res.drafts[0] : d));
        onDraftsChanged(next);
      }
      if (res.notices.length > 0) {
        setLocalNotices(res.notices);
      } else {
        setLocalNotices([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not regenerate email.");
    } finally {
      setRegenerating(false);
    }
  }

  async function handleSendTest() {
    setError(null);
    setSending(true);
    try {
      const res = await sendTestEmail({
        profile_id: profileId,
        founder_id: f.id,
        subject: current.subject,
        body: current.body,
        attach_cv: attachCv,
        delivery_mode: deliveryMode,
        test_recipient_email: testRecipient || candidateEmail || "self@proffer-test.local",
        smtp_host: deliveryMode === "custom_smtp" ? smtpHost : undefined,
        smtp_port: deliveryMode === "custom_smtp" ? smtpPort : 587,
        smtp_username: deliveryMode === "custom_smtp" ? smtpUser : undefined,
        smtp_password: deliveryMode === "custom_smtp" ? smtpPass : undefined,
      });
      setSentResultByFounder({ ...sentResultByFounder, [f.id]: res.delivery });
      onSentSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Test send failed.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-neutral-600">
            Step 3 of 4 · Review & Safe Test-Send
          </span>
          <h1 className="font-serif-display mt-1.5 text-3xl text-neutral-900">
            Review personal drafts before sending
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBackToPeople}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to People
          </button>
          <div className="inline-flex items-center rounded-xl border border-neutral-200 bg-white px-2 py-1 text-xs">
            <button
              type="button"
              disabled={idx === 0}
              onClick={() => setIdx(Math.max(0, idx - 1))}
              className="rounded-lg p-1 text-neutral-600 hover:bg-neutral-100 disabled:opacity-30"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <span className="px-2.5 font-mono-code font-medium text-neutral-700">
              {idx + 1} / {drafts.length}
            </span>
            <button
              type="button"
              disabled={idx >= drafts.length - 1}
              onClick={() => setIdx(Math.min(drafts.length - 1, idx + 1))}
              className="rounded-lg p-1 text-neutral-600 hover:bg-neutral-100 disabled:opacity-30"
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Safe Mode Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs text-emerald-900">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700" />
          <span>
            <strong>Assignment Safe Mode enabled:</strong> Real founder emails (
            <span className="font-mono-code">{f.primary_email}</span>) are never emailed. Test sends route only to your
            local outbox, Ethereal sandbox, or your own test email address.
          </span>
        </div>
        <span className="rounded-full bg-white px-2.5 py-0.5 font-mono-code text-[11px] font-medium text-emerald-800 ring-1 ring-emerald-200">
          AI: {current.provider_used}
        </span>
      </div>

      {localNotices.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            {localNotices.map((n, i) => (
              <div key={i}>{n}</div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">{error}</div>
      )}

      {/* Split Pane: Composer (Left) + Founder Context (Right) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-3">
            <div>
              <div className="text-sm font-semibold text-neutral-900">
                To: {f.name} <span className="font-normal text-neutral-500">({f.role} at {s.name})</span>
              </div>
              <div className="font-mono-code text-xs text-neutral-500">
                Target pattern: {f.primary_email} · {f.email_verification_status}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {(["concise_direct", "warm_alumni", "builder_pitch"] as ToneType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  disabled={regenerating}
                  onClick={() => void handleRegenerate(t)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                    tone === t
                      ? "border-indigo-600 bg-indigo-50 text-indigo-800"
                      : "border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50"
                  }`}
                >
                  {t === "concise_direct" ? "Concise" : t === "warm_alumni" ? "Warm Alumni" : "Builder"}
                </button>
              ))}
              <button
                type="button"
                disabled={regenerating}
                onClick={() => void handleRegenerate(tone)}
                className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-2.5 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-50"
              >
                {regenerating ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                Regenerate
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Subject</label>
            <input
              value={current.subject}
              onChange={(e) => updateCurrentField("subject", e.target.value)}
              className="mt-1 w-full rounded-xl border border-neutral-300 px-3.5 py-2 text-sm font-medium text-neutral-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Body</label>
              <span className="font-mono-code text-[11px] text-neutral-400">
                {current.body.trim().split(/\s+/).filter(Boolean).length} words
              </span>
            </div>
            <textarea
              rows={10}
              value={current.body}
              onChange={(e) => updateCurrentField("body", e.target.value)}
              className="mt-1 w-full rounded-xl border border-neutral-300 px-3.5 py-2.5 text-sm leading-relaxed text-neutral-800 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {/* Fact Provenance */}
          <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
              <Sparkles className="h-3 w-3 text-indigo-500" /> Verified Facts Grounding This Draft
            </div>
            <div className="mt-2 space-y-1.5">
              {current.provenance.map((p, i) => (
                <div key={i} className="text-xs text-neutral-700">
                  <span className="font-medium text-neutral-900">{p.claim}:</span>{" "}
                  <span className="text-neutral-600">{p.user_fact}</span>{" "}
                  <span className="text-neutral-400">↔</span>{" "}
                  <span className="text-indigo-700">{p.founder_fact}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Delivery Controls */}
          <div className="space-y-3 rounded-xl border border-neutral-200 bg-neutral-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-700">
                <input
                  type="checkbox"
                  checked={attachCv}
                  onChange={(e) => setAttachCv(e.target.checked)}
                  className="rounded border-neutral-300 text-indigo-600"
                />
                <Paperclip className="h-3.5 w-3.5 text-neutral-500" />
                Attach CV PDF
              </label>

              <div className="flex items-center gap-1.5">
                {(
                  [
                    ["local_outbox", "Local Outbox (.eml)"],
                    ["ethereal", "Ethereal Webmail"],
                    ["custom_smtp", "Test Send to Yourself"],
                  ] as [DeliveryModeType, string][]
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setDeliveryMode(mode)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                      deliveryMode === mode
                        ? "border-neutral-900 bg-neutral-900 text-white"
                        : "border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {deliveryMode === "custom_smtp" && (
              <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
                <input
                  value={testRecipient}
                  onChange={(e) => setTestRecipient(e.target.value)}
                  placeholder="Your own email (recipient)"
                  className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs"
                />
                <input
                  value={smtpHost}
                  onChange={(e) => setSmtpHost(e.target.value)}
                  placeholder="SMTP host (e.g. smtp.gmail.com)"
                  className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs"
                />
                <input
                  value={smtpUser}
                  onChange={(e) => setSmtpUser(e.target.value)}
                  placeholder="SMTP username"
                  className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs"
                />
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={smtpPass}
                    onChange={(e) => setSmtpPass(e.target.value)}
                    placeholder="App password (not saved)"
                    className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    value={smtpPort}
                    onChange={(e) => setSmtpPort(Number(e.target.value))}
                    className="w-20 rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-xs"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-neutral-500">
                {deliveryMode === "local_outbox"
                  ? "Archives RFC-2822 .eml locally + logs in Outreach Tracker."
                  : deliveryMode === "ethereal"
                  ? "Sends over live TLS SMTP to a disposable Ethereal inbox."
                  : "Sends real email only to your own address above."}
              </span>
              <button
                type="button"
                disabled={sending}
                onClick={() => void handleSendTest()}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
              >
                {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                Execute Safe Test-Send
              </button>
            </div>

            {sentDelivery && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <div className="flex items-center justify-between font-semibold">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Logged to Outreach Tracker
                  </span>
                  <button type="button" onClick={onGoToTracker} className="text-indigo-700 underline">
                    Open Tracker →
                  </button>
                </div>
                <p className="mt-1">{String(sentDelivery.note || "")}</p>
                {typeof sentDelivery.webmail_url === "string" && (
                  <a
                    href={sentDelivery.webmail_url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1.5 inline-flex items-center gap-1 font-medium text-indigo-700 underline"
                  >
                    View Rendered Email in Ethereal Webmail <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Pane: Persistent Founder Context (Mapped style) */}
        <div className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5 lg:col-span-5">
          <div className="flex items-start gap-3 border-b border-neutral-100 pb-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-800">
              {f.name
                .split(" ")
                .map((p) => p[0])
                .slice(0, 2)
                .join("")}
            </div>
            <div>
              <h3 className="text-base font-semibold text-neutral-900">{f.name}</h3>
              <p className="text-xs text-neutral-600">
                {f.role} at <strong>{s.name}</strong>
              </p>
              <p className="mt-0.5 text-xs text-neutral-500">
                {s.hq_city} · {s.stage} · {s.sector}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-800">
              {current.match.primary_connection}
            </span>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono-code text-xs font-semibold text-emerald-800">
              Match {current.match.score}/100
            </span>
          </div>

          <p className="text-xs leading-relaxed text-neutral-700">{s.one_liner}</p>

          <div>
            <h4 className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Experience</h4>
            <div className="mt-2 space-y-2.5 border-l border-neutral-200 pl-3">
              <div>
                <div className="text-xs font-semibold text-neutral-900">{f.role}</div>
                <div className="text-[11px] text-neutral-500">{s.name} · Present</div>
              </div>
              {f.past_companies.map((pc, i) => (
                <div key={i}>
                  <div className="text-xs font-medium text-neutral-900">{pc.role}</div>
                  <div className="text-[11px] text-neutral-500">
                    {pc.company} {pc.period ? `· ${pc.period}` : ""}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h4 className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Education</h4>
            <div className="mt-1.5 space-y-1.5">
              {f.education.map((ed, i) => (
                <div key={i} className="text-xs text-neutral-700">
                  <strong>{ed.school}</strong> — {ed.degree}, {ed.field}
                </div>
              ))}
            </div>
          </div>

          <div>
            <h4 className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Mail Verification</h4>
            <p className="mt-1 text-xs text-neutral-600">
              Provider: <strong>{s.verification.mail_provider}</strong> · SPF:{" "}
              {s.verification.has_spf ? "✓" : "—"} · DMARC: {s.verification.has_dmarc ? "✓" : "—"}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
