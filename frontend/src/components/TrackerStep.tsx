import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Download, ExternalLink, Eye, RefreshCw, Search, X } from "lucide-react";
import type { OutreachItem, OutreachStatusType } from "../types";
import { updateOutreach, apiUrl } from "../api";
import { useToast } from "./ToastContext";
import { StepTip } from "./StepTip";

interface Props {
  items: OutreachItem[];
  onRefresh: () => void;
}

const STATUS_OPTIONS: { value: OutreachStatusType; label: string; cls: string }[] = [
  {
    value: "drafted",
    label: "Drafted",
    cls: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  },
  {
    value: "sent_test",
    label: "Sent (Test)",
    cls: "bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100",
  },
  {
    value: "followup_due",
    label: "Follow-up Due",
    cls: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
  },
  {
    value: "replied",
    label: "Replied",
    cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  },
  {
    value: "meeting_booked",
    label: "Coffee Chat Booked",
    cls: "bg-emerald-500/20 text-emerald-800 dark:text-emerald-300",
  },
  {
    value: "archived",
    label: "Archived",
    cls: "bg-zinc-100 text-zinc-500 dark:bg-zinc-900 dark:text-zinc-500",
  },
];

export function TrackerStep({ items, onRefresh }: Props) {
  const { showToast } = useToast();
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [inspectItem, setInspectItem] = useState<OutreachItem | null>(null);
  const [notesDraft, setNotesDraft] = useState<Record<number, string>>({});
  const [savedNoteId, setSavedNoteId] = useState<number | null>(null);

  useEffect(() => {
    if (!inspectItem) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setInspectItem(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inspectItem]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (filterStatus === "replied_group") {
        if (it.status !== "replied" && it.status !== "meeting_booked") return false;
      } else if (filterStatus !== "all" && it.status !== filterStatus) {
        return false;
      }
      if (!q) return true;
      return (
        it.founder_name.toLowerCase().includes(q) ||
        it.startup_name.toLowerCase().includes(q) ||
        it.subject.toLowerCase().includes(q) ||
        it.notes.toLowerCase().includes(q)
      );
    });
  }, [items, filterStatus, search]);

  const counts = {
    total: items.length,
    sent: items.filter((i) => i.status === "sent_test").length,
    followup: items.filter((i) => i.status === "followup_due").length,
    replied: items.filter((i) => i.status === "replied" || i.status === "meeting_booked").length,
  };

  async function handleStatusChange(id: number, founderName: string, status: OutreachStatusType) {
    await updateOutreach(id, { status });
    onRefresh();
    showToast(`Updated status for ${founderName}`, "success");
  }

  async function handleNotesSave(id: number, founderName: string) {
    await updateOutreach(id, { notes: notesDraft[id] ?? "" });
    setSavedNoteId(id);
    onRefresh();
    showToast(`Saved note for ${founderName}`, "success");
    window.setTimeout(() => setSavedNoteId((curr) => (curr === id ? null : curr)), 1800);
  }

  async function copyInspectBody(item: OutreachItem) {
    try {
      await navigator.clipboard.writeText(`Subject: ${item.subject}\n\n${item.body}`);
      showToast("Copied email to clipboard", "success");
    } catch {
      showToast("Clipboard unavailable", "error");
    }
  }

  const kpis = [
    { label: "Total Contacted", val: counts.total, filter: "all" },
    { label: "Sent (Test Mode)", val: counts.sent, filter: "sent_test" },
    { label: "Follow-up Due", val: counts.followup, filter: "followup_due" },
    { label: "Replies / Calls", val: counts.replied, filter: "replied_group" },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Step 4 of 4 · Track Outreach
          </span>
          <h1 className="font-serif-display mt-1 text-3xl text-zinc-950 dark:text-white sm:text-4xl">
            Outreach Pipeline
          </h1>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Track safe test-mode sends, update follow-ups, save notes, and download RFC-2822 .eml records.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-[#111113] dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      <StepTip
        storageKey="proffer_tip_tracker_v1"
        title="How the Pipeline Tracker works"
        text="Click any KPI card above to filter by stage, update status dropdowns, type notes (saves on Enter or blur), view full email bodies, or download archived RFC-2822 .eml files."
      />

      {/* Interactive KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {kpis.map((k) => {
          const active = filterStatus === k.filter;
          return (
            <button
              key={k.label}
              type="button"
              onClick={() => setFilterStatus(k.filter)}
              className={`rounded-xl border px-4 py-3.5 text-left transition ${
                active
                  ? "border-emerald-500/50 bg-emerald-500/[0.06]"
                  : "border-zinc-200 bg-white hover:border-zinc-300 dark:border-zinc-800 dark:bg-[#111113] dark:hover:border-zinc-700"
              }`}
            >
              <div className="text-xs text-zinc-500 dark:text-zinc-400">{k.label}</div>
              <div className="font-mono-code mt-1 text-2xl font-semibold text-zinc-950 dark:text-white">
                {k.val}
              </div>
            </button>
          );
        })}
      </div>

      {/* Filter Pills + Search */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setFilterStatus("all")}
            className={`rounded-md border px-3 py-1 text-xs font-medium transition ${
              filterStatus === "all"
                ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950"
                : "border-zinc-200 bg-white text-zinc-600 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-300"
            }`}
          >
            All ({items.length})
          </button>
          {STATUS_OPTIONS.map((st) => (
            <button
              key={st.value}
              type="button"
              onClick={() => setFilterStatus(st.value)}
              className={`rounded-md border px-3 py-1 text-xs font-medium transition ${
                filterStatus === st.value
                  ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950"
                  : "border-zinc-200 bg-white text-zinc-600 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-300"
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-400 dark:text-zinc-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search founder, startup, notes..."
            className="w-full rounded-lg border border-zinc-200 bg-white py-1.5 pl-8 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-100 dark:placeholder:text-zinc-500"
          />
        </div>
      </div>

      {/* Outreach Table */}
      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#111113]">
        {filtered.length === 0 ? (
          <div className="py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
            No outreach entries match this filter. Send a test email in Step 3 to populate your tracker.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-400">
                  <th className="px-4 py-3">Founder & Startup</th>
                  <th className="px-4 py-3">Subject</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Notes / Next Step</th>
                  <th className="px-4 py-3 text-right">Artifacts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                {filtered.map((it) => {
                  const emlName = it.delivery_info?.eml_filename;
                  const webmail = it.delivery_info?.webmail_url;
                  const noteVal = notesDraft[it.id] !== undefined ? notesDraft[it.id] : it.notes;
                  const statusStyle = STATUS_OPTIONS.find((s) => s.value === it.status)?.cls || "";
                  return (
                    <tr key={it.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-zinc-950 dark:text-white">{it.founder_name}</div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400">
                          {it.startup_name} · {it.hq_city}
                        </div>
                      </td>
                      <td className="max-w-xs px-4 py-3.5">
                        <div className="truncate font-medium text-zinc-800 dark:text-zinc-200">{it.subject}</div>
                        <div className="text-[11px] text-zinc-400 dark:text-zinc-500">
                          {it.sent_at ? `Sent ${it.sent_at.slice(0, 16).replace("T", " ")} UTC` : "Draft"}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono-code text-xs text-zinc-600 dark:text-zinc-400">
                        {it.delivery_mode}
                      </td>
                      <td className="px-4 py-3.5">
                        <select
                          value={it.status}
                          onChange={(e) =>
                            void handleStatusChange(it.id, it.founder_name, e.target.value as OutreachStatusType)
                          }
                          className={`rounded-md border border-zinc-200 px-2.5 py-1 text-xs font-medium dark:border-zinc-700 ${statusStyle}`}
                        >
                          {STATUS_OPTIONS.map((opt) => (
                            <option
                              key={opt.value}
                              value={opt.value}
                              className="bg-white text-zinc-900 dark:bg-[#111113] dark:text-white"
                            >
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-1.5">
                          <input
                            value={noteVal}
                            onChange={(e) => setNotesDraft({ ...notesDraft, [it.id]: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                (e.currentTarget as HTMLInputElement).blur();
                              }
                            }}
                            onBlur={() => {
                              if (notesDraft[it.id] !== undefined && notesDraft[it.id] !== it.notes) {
                                void handleNotesSave(it.id, it.founder_name);
                              }
                            }}
                            placeholder="Log reply or follow-up..."
                            className="w-44 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-100"
                          />
                          {savedNoteId === it.id && (
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-500">
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setInspectItem(it)}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-xs text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-800"
                          >
                            <Eye className="h-3 w-3" />
                            View
                          </button>
                          {typeof emlName === "string" && (
                            <a
                              href={apiUrl(`/api/outreach/${it.id}/eml`)}
                              className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-xs text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-800"
                            >
                              <Download className="h-3 w-3" />
                              .eml
                            </a>
                          )}
                          {typeof webmail === "string" && (
                            <a
                              href={webmail}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-xs text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                            >
                              <ExternalLink className="h-3 w-3" />
                              Inbox
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Sent Message Viewer Modal */}
      {inspectItem && (
        <div
          onClick={() => setInspectItem(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl rounded-xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-[#111113]"
          >
            <div className="flex items-start justify-between border-b border-zinc-100 pb-3 dark:border-zinc-800">
              <div>
                <h3 className="text-base font-semibold text-zinc-950 dark:text-white">{inspectItem.subject}</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Intended Founder: {inspectItem.founder_name} ({inspectItem.primary_email}) ·{" "}
                  {inspectItem.startup_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectItem(null)}
                className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <pre className="mt-4 max-h-80 overflow-y-auto whitespace-pre-wrap rounded-lg border border-zinc-200 bg-zinc-50 p-4 font-sans text-sm leading-relaxed text-zinc-800 dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-200">
              {inspectItem.body}
            </pre>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <span>
                Mode: <strong className="text-zinc-800 dark:text-zinc-200">{inspectItem.delivery_mode}</strong> ·{" "}
                {inspectItem.attach_cv ? "CV attached" : "No attachment"}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void copyInspectBody(inspectItem)}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Copy className="h-3 w-3" />
                  Copy Email
                </button>
                {typeof inspectItem.delivery_info?.eml_filename === "string" && (
                  <a
                    href={apiUrl(`/api/outreach/${inspectItem.id}/eml`)}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <Download className="h-3 w-3" />
                    Download .eml
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
