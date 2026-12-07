import { useState } from "react";
import { Download, ExternalLink, Eye, RefreshCw, X } from "lucide-react";
import type { OutreachItem, OutreachStatusType } from "../types";
import { updateOutreach, apiUrl } from "../api";

interface Props {
  items: OutreachItem[];
  onRefresh: () => void;
}

const STATUS_OPTIONS: { value: OutreachStatusType; label: string; cls: string }[] = [
  { value: "drafted", label: "Drafted", cls: "bg-neutral-100 text-neutral-700" },
  { value: "sent_test", label: "Sent (Test)", cls: "bg-sky-50 text-sky-800" },
  { value: "followup_due", label: "Follow-up Due", cls: "bg-amber-50 text-amber-800" },
  { value: "replied", label: "Replied", cls: "bg-emerald-50 text-emerald-800" },
  { value: "meeting_booked", label: "Coffee Chat Booked", cls: "bg-indigo-50 text-indigo-800" },
  { value: "archived", label: "Archived", cls: "bg-neutral-100 text-neutral-500" },
];

export function TrackerStep({ items, onRefresh }: Props) {
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [inspectItem, setInspectItem] = useState<OutreachItem | null>(null);
  const [notesDraft, setNotesDraft] = useState<Record<number, string>>({});

  const filtered = items.filter((it) => filterStatus === "all" || it.status === filterStatus);

  const counts = {
    total: items.length,
    sent: items.filter((i) => i.status === "sent_test").length,
    followup: items.filter((i) => i.status === "followup_due").length,
    replied: items.filter((i) => i.status === "replied" || i.status === "meeting_booked").length,
  };

  async function handleStatusChange(id: number, status: OutreachStatusType) {
    await updateOutreach(id, { status });
    onRefresh();
  }

  async function handleNotesSave(id: number) {
    await updateOutreach(id, { notes: notesDraft[id] ?? "" });
    onRefresh();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-neutral-600">
            Step 4 of 4 · Track outreach
          </span>
          <h1 className="font-serif-display mt-1.5 text-3xl text-neutral-900">Outreach Pipeline</h1>
          <p className="mt-1 text-xs text-neutral-500">
            Track who you contacted (in safe test mode), follow-up status, replies, and archived .eml records.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Total Contacted", val: counts.total },
          { label: "Sent (Test Mode)", val: counts.sent },
          { label: "Follow-up Due", val: counts.followup },
          { label: "Replies / Calls", val: counts.replied },
        ].map((k) => (
          <div key={k.label} className="rounded-2xl border border-neutral-200 bg-white px-4 py-3.5">
            <div className="text-xs text-neutral-500">{k.label}</div>
            <div className="font-mono-code mt-1 text-2xl font-semibold text-neutral-900">{k.val}</div>
          </div>
        ))}
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setFilterStatus("all")}
          className={`rounded-full border px-3 py-1 text-xs font-medium ${
            filterStatus === "all"
              ? "border-neutral-900 bg-neutral-900 text-white"
              : "border-neutral-200 bg-white text-neutral-600"
          }`}
        >
          All ({items.length})
        </button>
        {STATUS_OPTIONS.map((st) => (
          <button
            key={st.value}
            type="button"
            onClick={() => setFilterStatus(st.value)}
            className={`rounded-full border px-3 py-1 text-xs font-medium ${
              filterStatus === st.value
                ? "border-neutral-900 bg-neutral-900 text-white"
                : "border-neutral-200 bg-white text-neutral-600"
            }`}
          >
            {st.label}
          </button>
        ))}
      </div>

      {/* Outreach Table */}
      <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
        {filtered.length === 0 ? (
          <div className="py-16 text-center text-sm text-neutral-500">
            No outreach entries in this filter yet. Send a test email in Step 3 to populate your tracker.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                  <th className="px-4 py-3">Founder & Startup</th>
                  <th className="px-4 py-3">Subject</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Notes / Next Step</th>
                  <th className="px-4 py-3 text-right">Artifacts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {filtered.map((it) => {
                  const emlName = it.delivery_info?.eml_filename;
                  const webmail = it.delivery_info?.webmail_url;
                  const noteVal = notesDraft[it.id] !== undefined ? notesDraft[it.id] : it.notes;
                  return (
                    <tr key={it.id} className="hover:bg-neutral-50/80">
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-neutral-900">{it.founder_name}</div>
                        <div className="text-xs text-neutral-500">
                          {it.startup_name} · {it.hq_city}
                        </div>
                      </td>
                      <td className="max-w-xs px-4 py-3.5">
                        <div className="truncate font-medium text-neutral-800">{it.subject}</div>
                        <div className="text-[11px] text-neutral-400">
                          {it.sent_at ? `Sent ${it.sent_at.slice(0, 16).replace("T", " ")} UTC` : "Draft"}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono-code text-xs text-neutral-600">{it.delivery_mode}</td>
                      <td className="px-4 py-3.5">
                        <select
                          value={it.status}
                          onChange={(e) => void handleStatusChange(it.id, e.target.value as OutreachStatusType)}
                          className="rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-800"
                        >
                          {STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex gap-1.5">
                          <input
                            value={noteVal}
                            onChange={(e) => setNotesDraft({ ...notesDraft, [it.id]: e.target.value })}
                            onBlur={() => {
                              if (notesDraft[it.id] !== undefined && notesDraft[it.id] !== it.notes) {
                                void handleNotesSave(it.id);
                              }
                            }}
                            placeholder="Log reply or follow-up date..."
                            className="w-44 rounded-lg border border-neutral-200 px-2.5 py-1 text-xs"
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setInspectItem(it)}
                            className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-2 py-1 text-xs text-neutral-700 hover:bg-neutral-50"
                          >
                            <Eye className="h-3 w-3" />
                            View
                          </button>
                          {typeof emlName === "string" && (
                            <a
                              href={apiUrl(`/api/outreach/${it.id}/eml`)}
                              className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-2 py-1 text-xs text-neutral-700 hover:bg-neutral-50"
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
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-xs text-indigo-700 hover:bg-indigo-100"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-neutral-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between border-b border-neutral-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-neutral-900">{inspectItem.subject}</h3>
                <p className="text-xs text-neutral-500">
                  Intended Founder: {inspectItem.founder_name} ({inspectItem.primary_email}) · {inspectItem.startup_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectItem(null)}
                className="rounded-lg p-1 text-neutral-400 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <pre className="mt-4 max-h-80 overflow-y-auto whitespace-pre-wrap rounded-xl bg-neutral-50 p-4 font-sans text-sm leading-relaxed text-neutral-800">
              {inspectItem.body}
            </pre>
            <div className="mt-4 flex items-center justify-between text-xs text-neutral-500">
              <span>Mode: {inspectItem.delivery_mode}</span>
              <span>Attachment: {inspectItem.attach_cv ? "CV attached" : "None"}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
