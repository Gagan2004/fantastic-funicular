import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  HelpCircle,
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
import { useToast } from "./ToastContext";
import { StepTip } from "./StepTip";

interface Props {
  profileId: number;
  candidateEmail: string;
  cvFilename?: string;
  drafts: EmailDraft[];
  aiConfig: AIConfig;
  notices: string[];
  onDraftsChanged: (next: EmailDraft[]) => void;
  onSentSuccess: () => void;
  onBackToPeople: () => void;
  onGoToTracker: () => void;
}

const DELIVERY_PREFS_KEY = "proffer_delivery_prefs_v1";

interface SavedDeliveryPrefs {
  deliveryMode: DeliveryModeType;
  testRecipient: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
}

function loadDeliveryPrefs(fallbackEmail: string): SavedDeliveryPrefs {
  const defaults: SavedDeliveryPrefs = {
    deliveryMode: "local_outbox",
    testRecipient: fallbackEmail || "",
    smtpHost: "smtp.gmail.com",
    smtpPort: 587,
    smtpUser: fallbackEmail || "",
  };
  try {
    const raw = localStorage.getItem(DELIVERY_PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<SavedDeliveryPrefs>;
    return {
      deliveryMode: parsed.deliveryMode || defaults.deliveryMode,
      testRecipient: parsed.testRecipient || defaults.testRecipient,
      smtpHost: parsed.smtpHost || defaults.smtpHost,
      smtpPort: typeof parsed.smtpPort === "number" ? parsed.smtpPort : defaults.smtpPort,
      smtpUser: parsed.smtpUser || defaults.smtpUser,
    };
  } catch {
    return defaults;
  }
}

export function ReviewSendStep({
  profileId,
  candidateEmail,
  cvFilename,
  drafts,
  aiConfig,
  notices,
  onDraftsChanged,
  onSentSuccess,
  onBackToPeople,
  onGoToTracker,
}: Props) {
  const { showToast } = useToast();
  const initialPrefs = loadDeliveryPrefs(candidateEmail);

  const [idx, setIdx] = useState(0);
  const [viewMode, setViewMode] = useState<"edit" | "preview">("edit");
  const [tone, setTone] = useState<ToneType>("concise_direct");
  const [attachCv, setAttachCv] = useState(true);
  const [deliveryMode, setDeliveryMode] = useState<DeliveryModeType>(initialPrefs.deliveryMode);
  const [testRecipient, setTestRecipient] = useState(initialPrefs.testRecipient);
  const [smtpHost, setSmtpHost] = useState(initialPrefs.smtpHost);
  const [smtpPort, setSmtpPort] = useState(initialPrefs.smtpPort);
  const [smtpUser, setSmtpUser] = useState(initialPrefs.smtpUser);
  const [smtpPass, setSmtpPass] = useState("");
  const [showSmtpHelp, setShowSmtpHelp] = useState(false);

  const [regenerating, setRegenerating] = useState(false);
  const [sending, setSending] = useState(false);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);
  const [copiedDraft, setCopiedDraft] = useState(false);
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

  useEffect(() => {
    try {
      const safePrefs: SavedDeliveryPrefs = {
        deliveryMode,
        testRecipient,
        smtpHost,
        smtpPort,
        smtpUser,
      };
      localStorage.setItem(DELIVERY_PREFS_KEY, JSON.stringify(safePrefs));
    } catch {
      // ignore storage errors
    }
  }, [deliveryMode, testRecipient, smtpHost, smtpPort, smtpUser]);

  if (drafts.length === 0) {
    return (
      <div className="mx-auto max-w-3xl rounded-xl border border-zinc-200 bg-white p-10 text-center dark:border-zinc-800 dark:bg-[#111113]">
        <h2 className="font-serif-display text-2xl text-zinc-950 dark:text-white">No drafts queued yet</h2>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
          Select one or more Indian startup founders from Step 2 to generate personalized drafts.
        </p>
        <button
          type="button"
          onClick={onBackToPeople}
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-white dark:bg-zinc-100 dark:text-zinc-950"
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
  const pendingDrafts = drafts.filter((d) => !sentResultByFounder[d.founder.id]);

  function updateCurrentField(field: "subject" | "body", val: string) {
    const next = drafts.map((d, i) => (i === idx ? { ...d, [field]: val } : d));
    onDraftsChanged(next);
  }

  async function handleCopyDraft() {
    try {
      await navigator.clipboard.writeText(`Subject: ${current.subject}\n\n${current.body}`);
      setCopiedDraft(true);
      showToast("Subject & body copied to clipboard", "success");
      window.setTimeout(() => setCopiedDraft(false), 1800);
    } catch {
      showToast("Clipboard unavailable", "error");
    }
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
      setLocalNotices(res.notices.length > 0 ? res.notices : []);
      showToast(`Regenerated draft (${nextTone.replace("_", " ")})`, "info");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not regenerate email.";
      setError(msg);
      showToast(msg, "error");
    } finally {
      setRegenerating(false);
    }
  }

  async function sendOneDraft(target: EmailDraft) {
    return sendTestEmail({
      profile_id: profileId,
      founder_id: target.founder.id,
      subject: target.subject,
      body: target.body,
      attach_cv: attachCv,
      delivery_mode: deliveryMode,
      test_recipient_email: testRecipient || candidateEmail || "self@proffer-test.local",
      smtp_host: deliveryMode === "custom_smtp" ? smtpHost : undefined,
      smtp_port: deliveryMode === "custom_smtp" ? smtpPort : 587,
      smtp_username: deliveryMode === "custom_smtp" ? smtpUser : undefined,
      smtp_password: deliveryMode === "custom_smtp" ? smtpPass : undefined,
    });
  }

  async function handleSendTest() {
    setError(null);
    setSending(true);
    try {
      const res = await sendOneDraft(current);
      setSentResultByFounder((prev) => ({ ...prev, [f.id]: res.delivery }));
      onSentSuccess();
      showToast(`Test send logged for ${f.name}`, "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Test send failed.";
      setError(msg);
      showToast(msg, "error");
    } finally {
      setSending(false);
    }
  }

  async function handleSendAllPending() {
    if (pendingDrafts.length === 0 || sending) return;
    setError(null);
    setSending(true);
    const updatedResults: Record<string, Record<string, unknown>> = { ...sentResultByFounder };
    try {
      for (let i = 0; i < pendingDrafts.length; i += 1) {
        const d = pendingDrafts[i];
        setBatchProgress(`Sending ${i + 1}/${pendingDrafts.length}...`);
        const res = await sendOneDraft(d);
        updatedResults[d.founder.id] = res.delivery;
        setSentResultByFounder({ ...updatedResults });
      }
      onSentSuccess();
      showToast(`Sent all ${pendingDrafts.length} queued test emails`, "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Batch send encountered an error.";
      setError(msg);
      showToast(msg, "error");
    } finally {
      setBatchProgress(null);
      setSending(false);
    }
  }

  const inputCls =
    "rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-100 dark:placeholder:text-zinc-500";

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Step 3 of 4 · Review & Safe Test-Send
          </span>
          <h1 className="font-serif-display mt-1 text-3xl text-zinc-950 dark:text-white">
            Review personal drafts before sending
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onBackToPeople}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-[#111113] dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to People
          </button>
          <button
            type="button"
            onClick={onGoToTracker}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            Open Tracker →
          </button>
        </div>
      </div>

      {/* Safe Mode Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-4 py-2.5 text-xs text-emerald-950 dark:text-emerald-200">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />
          <span>
            <strong>Safe Mode enabled:</strong> Real founder emails (
            <span className="font-mono-code">{f.primary_email}</span>) are never emailed. Test sends go only to your
            local outbox, Ethereal sandbox, or your own test email.
          </span>
        </div>
        <span className="rounded border border-emerald-500/30 bg-white px-2 py-0.5 font-mono-code text-[11px] font-medium text-emerald-700 dark:bg-zinc-900 dark:text-emerald-300">
          AI: {current.provider_used}
        </span>
      </div>

      {localNotices.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
          <div>
            {localNotices.map((n, i) => (
              <div key={i}>{n}</div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/5 px-4 py-3 text-xs text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      <StepTip
        storageKey="proffer_tip_review_v1"
        title="How Review & Safe Send works"
        text="Switch queued founders in the left rail, toggle Edit vs. Preview or change tone, verify the grounded facts in the right pane, then test-send safely to Local Outbox (.eml), Ethereal, or your own email."
      />

      {/* 3-Pane Studio */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Recipient Queue Rail */}
        <div className="space-y-2 rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-[#111113] lg:col-span-3">
          <div className="flex items-center justify-between border-b border-zinc-100 pb-2.5 dark:border-zinc-800">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Queue ({drafts.length})
            </span>
            <span className="font-mono-code text-[11px] text-emerald-600 dark:text-emerald-400">
              {drafts.length - pendingDrafts.length}/{drafts.length} sent
            </span>
          </div>

          <div className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5 lg:max-h-[540px]">
            {drafts.map((d, i) => {
              const active = i === idx;
              const isSent = Boolean(sentResultByFounder[d.founder.id]);
              return (
                <button
                  key={d.founder.id}
                  type="button"
                  onClick={() => setIdx(i)}
                  className={`w-full rounded-lg border p-2.5 text-left transition ${
                    active
                      ? "border-emerald-500/50 bg-emerald-500/[0.07]"
                      : "border-zinc-200 bg-zinc-50/50 hover:border-zinc-300 dark:border-zinc-800 dark:bg-[#09090B] dark:hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-zinc-900 dark:text-white">
                      {d.founder.name}
                    </span>
                    {isSent ? (
                      <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                        <Check className="h-2.5 w-2.5" />
                        Sent
                      </span>
                    ) : (
                      <span className="shrink-0 font-mono-code text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
                        {d.match.score}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                    {d.founder.startup.name} · {d.match.primary_connection}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Center: Composer & Preview */}
        <div className="relative space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113] lg:col-span-5">
          {regenerating && (
            <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-white/80 backdrop-blur-xs dark:bg-[#09090B]/80">
              <div className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 py-2 text-xs font-semibold text-zinc-900 shadow-lg dark:border-zinc-700 dark:bg-[#141417] dark:text-zinc-100">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
                Regenerating personalized draft...
              </div>
            </div>
          )}

          {/* Composer Top Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3 dark:border-zinc-800">
            <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100 p-0.5 text-[11px] dark:border-zinc-800 dark:bg-[#09090B]">
              <button
                type="button"
                onClick={() => setViewMode("edit")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  viewMode === "edit"
                    ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white"
                    : "text-zinc-600 dark:text-zinc-400"
                }`}
              >
                <Edit3 className="h-3 w-3" />
                Edit
              </button>
              <button
                type="button"
                onClick={() => setViewMode("preview")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  viewMode === "preview"
                    ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white"
                    : "text-zinc-600 dark:text-zinc-400"
                }`}
              >
                <Eye className="h-3 w-3" />
                Preview
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {(["concise_direct", "warm_alumni", "builder_pitch"] as ToneType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  disabled={regenerating}
                  onClick={() => void handleRegenerate(t)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                    tone === t
                      ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                  }`}
                >
                  {t === "concise_direct" ? "Concise" : t === "warm_alumni" ? "Alumni" : "Builder"}
                </button>
              ))}
              <button
                type="button"
                disabled={regenerating}
                onClick={() => void handleRegenerate(tone)}
                title="Regenerate draft"
                className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
              >
                <RefreshCw className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => void handleCopyDraft()}
                title="Copy subject & body"
                className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
              >
                {copiedDraft ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                Copy
              </button>
            </div>
          </div>

          {viewMode === "edit" ? (
            <>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Subject
                </label>
                <input
                  value={current.subject}
                  onChange={(e) => updateCurrentField("subject", e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-sm font-medium text-zinc-900 focus:border-emerald-500 focus:outline-none dark:border-zinc-800 dark:bg-[#09090B] dark:text-white"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Message Body
                  </label>
                  <span className="font-mono-code text-[11px] text-zinc-400 dark:text-zinc-500">
                    {current.body.trim().split(/\s+/).filter(Boolean).length} words
                  </span>
                </div>
                <textarea
                  rows={10}
                  value={current.body}
                  onChange={(e) => updateCurrentField("body", e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-zinc-800 focus:border-emerald-500 focus:outline-none dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-100"
                />
              </div>
            </>
          ) : (
            <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-[#09090B]">
              <div className="space-y-1 border-b border-zinc-200 pb-3 text-xs dark:border-zinc-800">
                <div>
                  <span className="text-zinc-400">To (Safe Mode):</span>{" "}
                  <span className="font-mono-code text-zinc-800 dark:text-zinc-200">
                    {deliveryMode === "custom_smtp"
                      ? testRecipient || candidateEmail || "self"
                      : `${deliveryMode} (intended: ${f.primary_email})`}
                  </span>
                </div>
                <div className="font-semibold text-zinc-950 dark:text-white">{current.subject}</div>
              </div>
              <pre className="mt-3 max-h-64 overflow-y-auto whitespace-pre-wrap font-sans text-sm leading-relaxed text-zinc-800 dark:text-zinc-200">
                {current.body}
              </pre>
              {attachCv && (
                <div className="mt-3 inline-flex items-center gap-1.5 rounded border border-zinc-200 bg-white px-2.5 py-1 text-[11px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                  <Paperclip className="h-3 w-3 text-emerald-500" />
                  {cvFilename || "candidate_cv.pdf"}
                </div>
              )}
            </div>
          )}

          {/* Delivery Controls */}
          <div className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-[#09090B]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={attachCv}
                  onChange={(e) => setAttachCv(e.target.checked)}
                  className="rounded border-zinc-300 accent-emerald-500"
                />
                <Paperclip className="h-3.5 w-3.5 text-zinc-400" />
                Attach CV
              </label>

              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    ["local_outbox", "Local Outbox"],
                    ["ethereal", "Ethereal Inbox"],
                    ["custom_smtp", "Send to Self"],
                  ] as [DeliveryModeType, string][]
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setDeliveryMode(mode)}
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                      deliveryMode === mode
                        ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950"
                        : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-[#141417] dark:text-zinc-300"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {deliveryMode === "custom_smtp" && (
              <div className="space-y-2.5 pt-1">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    value={testRecipient}
                    onChange={(e) => setTestRecipient(e.target.value)}
                    placeholder="Your own email (recipient)"
                    className={inputCls}
                  />
                  <input
                    value={smtpHost}
                    onChange={(e) => setSmtpHost(e.target.value)}
                    placeholder="SMTP host (smtp.gmail.com)"
                    className={inputCls}
                  />
                  <input
                    value={smtpUser}
                    onChange={(e) => setSmtpUser(e.target.value)}
                    placeholder="SMTP username"
                    className={inputCls}
                  />
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={smtpPass}
                      onChange={(e) => setSmtpPass(e.target.value)}
                      placeholder="16-char App Password"
                      className={`w-full ${inputCls}`}
                    />
                    <input
                      type="number"
                      value={smtpPort}
                      onChange={(e) => setSmtpPort(Number(e.target.value))}
                      className={`w-20 ${inputCls}`}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSmtpHelp((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  <HelpCircle className="h-3 w-3" />
                  {showSmtpHelp ? "Hide Gmail App Password tip" : "Using Gmail? Requires a 16-char App Password"}
                </button>
                {showSmtpHelp && (
                  <p className="rounded-md border border-zinc-200 bg-white px-3 py-2 text-[11px] text-zinc-700 dark:border-zinc-800 dark:bg-[#141417] dark:text-zinc-300">
                    Google blocks regular Gmail passwords over SMTP. Enable 2-Step Verification on your Google Account,
                    then generate a 16-character App Password under <strong>Security → App passwords</strong>. Kept in
                    browser memory only for this request and never saved.
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {deliveryMode === "local_outbox"
                  ? "Archives RFC-2822 .eml + logs in Tracker."
                  : deliveryMode === "ethereal"
                  ? "Sends over TLS SMTP to disposable Ethereal webmail."
                  : "Sends real email only to your own test address."}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {deliveryMode !== "custom_smtp" && pendingDrafts.length > 1 && (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => void handleSendAllPending()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-[#141417] dark:text-zinc-200"
                  >
                    {batchProgress || `Send All (${pendingDrafts.length})`}
                  </button>
                )}
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => void handleSendTest()}
                  className="inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
                >
                  {sending && !batchProgress ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  Execute Safe Test-Send
                </button>
              </div>
            </div>

            {sentDelivery && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-950 dark:text-emerald-200">
                <div className="flex items-center justify-between font-semibold">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Logged to Outreach Tracker
                  </span>
                  <button type="button" onClick={onGoToTracker} className="underline">
                    Open Tracker →
                  </button>
                </div>
                <p className="mt-1">{String(sentDelivery.note || "")}</p>
                {typeof sentDelivery.webmail_url === "string" && (
                  <a
                    href={sentDelivery.webmail_url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1.5 inline-flex items-center gap-1 font-medium underline"
                  >
                    View Rendered Email in Ethereal Webmail <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Sticky Founder Context & Provenance */}
        <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113] lg:col-span-4 lg:sticky lg:top-20 lg:self-start">
          <div className="flex items-start gap-3 border-b border-zinc-100 pb-4 dark:border-zinc-800">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-100 text-xs font-bold text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
              {f.name
                .split(" ")
                .map((p) => p[0])
                .slice(0, 2)
                .join("")}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <h3 className="truncate text-base font-semibold text-zinc-950 dark:text-white">{f.name}</h3>
                {s.website && (
                  <a
                    href={s.website}
                    target="_blank"
                    rel="noreferrer"
                    className="text-emerald-600 hover:text-emerald-500 dark:text-emerald-400"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-300">
                {f.role} at <strong className="text-zinc-950 dark:text-white">{s.name}</strong>
              </p>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                {s.hq_city} · {s.stage} · {s.sector}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <span className="rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
              {current.match.primary_connection}
            </span>
            <span className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono-code text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              Match {current.match.score}/100
            </span>
          </div>

          <p className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">{s.one_liner}</p>

          {/* Verified Fact Provenance */}
          <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-[#09090B]">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              <Sparkles className="h-3 w-3 text-emerald-500" /> Grounding Provenance
            </div>
            <div className="mt-2 space-y-1.5">
              {current.provenance.map((p, i) => (
                <div key={i} className="text-xs text-zinc-700 dark:text-zinc-300">
                  <span className="font-medium text-zinc-950 dark:text-white">{p.claim}:</span>{" "}
                  <span>{p.user_fact}</span> <span className="text-zinc-400">↔</span>{" "}
                  <span className="text-emerald-600 dark:text-emerald-400">{p.founder_fact}</span>
                </div>
              ))}
            </div>
          </div>

          {f.past_companies.length > 0 && (
            <div>
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                Experience
              </h4>
              <div className="mt-1.5 space-y-1.5 border-l border-zinc-200 pl-3 dark:border-zinc-800">
                {f.past_companies.slice(0, 3).map((pc, i) => (
                  <div key={i} className="text-xs text-zinc-700 dark:text-zinc-300">
                    <span className="font-medium text-zinc-950 dark:text-white">{pc.company}</span>{" "}
                    <span className="text-zinc-500 dark:text-zinc-400">· {pc.role}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {f.education.length > 0 && (
            <div>
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                Education
              </h4>
              <div className="mt-1 space-y-1">
                {f.education.map((ed, i) => (
                  <div key={i} className="text-xs text-zinc-700 dark:text-zinc-300">
                    <strong className="text-zinc-950 dark:text-white">{ed.school}</strong> — {ed.degree}, {ed.field}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="border-t border-zinc-100 pt-3 text-xs text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
            <span className="font-mono-code text-[11px] text-zinc-800 dark:text-zinc-200">{f.primary_email}</span>
            {" · "}
            <strong>{s.verification.mail_provider}</strong> · SPF {s.verification.has_spf ? "✓" : "—"} · DMARC{" "}
            {s.verification.has_dmarc ? "✓" : "—"}
          </div>
        </div>
      </div>
    </div>
  );
}
