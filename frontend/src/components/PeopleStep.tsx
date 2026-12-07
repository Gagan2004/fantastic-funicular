import { useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MailCheck,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import type { MatchItem, OutreachItem } from "../types";
import { StepTip } from "./StepTip";

interface Props {
  matches: MatchItem[];
  semanticEngine: string;
  loading: boolean;
  selectedIds: string[];
  contactedMap?: Record<string, OutreachItem>;
  generatingDrafts?: boolean;
  generatingFounderId?: string | null;
  onToggleSelect: (founderId: string) => void;
  onSelectTopN: (n: number) => void;
  onClearSelected: () => void;
  onOpenProfile: (match: MatchItem) => void;
  onGenerateDrafts: (founderIds: string[]) => void;
}

function scorePillClass(score: number): string {
  if (score >= 75) {
    return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";
  }
  if (score >= 55) {
    return "border-zinc-300 bg-zinc-100 text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200";
  }
  return "border-zinc-200 bg-white text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400";
}

function statusPillLabel(status: string): { label: string; cls: string } {
  switch (status) {
    case "replied":
    case "meeting_booked":
      return {
        label: status === "meeting_booked" ? "Booked" : "Replied",
        cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
      };
    case "sent_test":
      return { label: "Sent", cls: "bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200" };
    case "followup_due":
      return { label: "Follow-up", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300" };
    default:
      return { label: "Drafted", cls: "bg-zinc-100 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400" };
  }
}

export function PeopleStep({
  matches,
  semanticEngine,
  loading,
  selectedIds,
  contactedMap = {},
  generatingDrafts = false,
  generatingFounderId = null,
  onToggleSelect,
  onSelectTopN,
  onClearSelected,
  onOpenProfile,
  onGenerateDrafts,
}: Props) {
  const [search, setSearch] = useState("");
  const [city, setCity] = useState("all");
  const [sector, setSector] = useState("all");
  const [stage, setStage] = useState("all");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [warmOnly, setWarmOnly] = useState(false);
  const [uncontactedOnly, setUncontactedOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(25);

  const cities = useMemo(
    () => Array.from(new Set(matches.map((m) => m.founder.startup.hq_city))).sort(),
    [matches]
  );
  const sectors = useMemo(
    () => Array.from(new Set(matches.map((m) => m.founder.startup.sector))).sort(),
    [matches]
  );
  const stages = useMemo(
    () => Array.from(new Set(matches.map((m) => m.founder.startup.stage))).sort(),
    [matches]
  );

  const hasActiveFilters =
    search.trim() !== "" ||
    city !== "all" ||
    sector !== "all" ||
    stage !== "all" ||
    verifiedOnly ||
    warmOnly ||
    uncontactedOnly;

  function resetFilters() {
    setSearch("");
    setCity("all");
    setSector("all");
    setStage("all");
    setVerifiedOnly(false);
    setWarmOnly(false);
    setUncontactedOnly(false);
  }

  useEffect(() => {
    setVisibleCount(25);
  }, [search, city, sector, stage, verifiedOnly, warmOnly, uncontactedOnly]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return matches.filter((m) => {
      const f = m.founder;
      const s = f.startup;
      if (city !== "all" && s.hq_city !== city) return false;
      if (sector !== "all" && s.sector !== sector) return false;
      if (stage !== "all" && s.stage !== stage) return false;
      if (
        verifiedOnly &&
        !["mx_spf_verified", "smtp_verified", "public_verified"].includes(f.email_verification_status)
      ) {
        return false;
      }
      if (
        warmOnly &&
        m.score_breakdown.alma_mater <= 0 &&
        m.score_breakdown.past_company <= 0 &&
        m.score_breakdown.interests <= 0
      ) {
        return false;
      }
      if (uncontactedOnly && Boolean(contactedMap[f.id])) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.one_liner.toLowerCase().includes(q) ||
        m.primary_connection.toLowerCase().includes(q) ||
        m.reason_summary.toLowerCase().includes(q)
      );
    });
  }, [matches, search, city, sector, stage, verifiedOnly, warmOnly, uncontactedOnly, contactedMap]);

  const displayed = visible.slice(0, visibleCount);

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-24">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Step 2 of 4 · Founder Discovery
          </span>
          <div className="mt-1 flex flex-wrap items-baseline gap-3">
            <h1 className="font-serif-display text-3xl tracking-tight text-zinc-950 dark:text-white sm:text-4xl">
              Ranked Founders
            </h1>
            <span className="font-mono-code text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {visible.length} of {matches.length} matches
            </span>
          </div>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Click any founder to inspect score breakdown & DNS verification, or select multiple to batch-draft. Engine:{" "}
            <span className="font-mono-code text-zinc-700 dark:text-zinc-300">{semanticEngine}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onSelectTopN(5)}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-[#111113] dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            Select Top 5
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0 || generatingDrafts}
            onClick={() => onGenerateDrafts(selectedIds)}
            className="inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
          >
            {generatingDrafts && !generatingFounderId ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            Draft Emails ({selectedIds.length})
          </button>
        </div>
      </div>

      <StepTip
        storageKey="proffer_tip_people_v1"
        title="How ranking works"
        text="Each founder score combines semantic ONNX similarity with exact shared signals (alma mater, past employer, skills, city & stage). Click any row to inspect score bars & live DNS MX checks, or check multiple founders to batch-draft."
      />

      {/* Filters & Quick Pills */}
      <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-[#111113]">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400 dark:text-zinc-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search founder, startup, alumni..."
              className="w-full rounded-lg border border-zinc-200 bg-zinc-50 py-1.5 pl-9 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-100 dark:placeholder:text-zinc-500"
            />
          </div>
          <select
            value={sector}
            onChange={(e) => setSector(e.target.value)}
            className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-700 dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-200"
          >
            <option value="all">All Sectors</option>
            {sectors.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-700 dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-200"
          >
            <option value="all">All Indian Hubs</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={stage}
            onChange={(e) => setStage(e.target.value)}
            className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-700 dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-200"
          >
            <option value="all">All Stages</option>
            {stages.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setVerifiedOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                verifiedOnly
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
              }`}
            >
              <MailCheck className="h-3 w-3" />
              Verified Email Only
            </button>
            <button
              type="button"
              onClick={() => setWarmOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                warmOnly
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
              }`}
            >
              <Users className="h-3 w-3" />
              Warm Network
            </button>
            <button
              type="button"
              onClick={() => setUncontactedOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                uncontactedOnly
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
              }`}
            >
              <CheckCircle2 className="h-3 w-3" />
              Uncontacted Only
            </button>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 hover:underline dark:text-emerald-400"
            >
              <RotateCcw className="h-3 w-3" />
              Reset filters
            </button>
          )}
        </div>
      </div>

      {/* Ranked Table */}
      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#111113]">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-20 text-sm text-zinc-500 dark:text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
            Ranking Indian startup founders...
          </div>
        ) : visible.length === 0 ? (
          <div className="space-y-3 py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
            <p>No founders match your current filters.</p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Clear all filters
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-400">
                    <th className="w-10 px-4 py-3"></th>
                    <th className="w-12 px-3 py-3">Rank</th>
                    <th className="px-4 py-3">Founder</th>
                    <th className="px-4 py-3">Startup</th>
                    <th className="px-4 py-3">City</th>
                    <th className="px-4 py-3">Why Matched</th>
                    <th className="px-4 py-3 text-right">Score</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                  {displayed.map((m) => {
                    const f = m.founder;
                    const s = f.startup;
                    const checked = selectedIds.includes(f.id);
                    const tracked = contactedMap[f.id];
                    const verifiedEmail = ["mx_spf_verified", "smtp_verified", "public_verified"].includes(
                      f.email_verification_status
                    );
                    const rowLoading = generatingDrafts && generatingFounderId === f.id;

                    return (
                      <tr
                        key={f.id}
                        onClick={() => onOpenProfile(m)}
                        className={`cursor-pointer transition ${
                          checked
                            ? "bg-emerald-500/[0.06] hover:bg-emerald-500/[0.09]"
                            : "hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
                        }`}
                      >
                        <td
                          className="px-4 py-3.5"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleSelect(f.id);
                          }}
                        >
                          <button
                            type="button"
                            aria-label={`Select ${f.name}`}
                            className={`flex h-4 w-4 items-center justify-center rounded border transition ${
                              checked
                                ? "border-emerald-500 bg-emerald-500 text-zinc-950"
                                : "border-zinc-300 bg-white dark:border-zinc-700 dark:bg-transparent"
                            }`}
                          >
                            {checked && <Check className="h-3 w-3 stroke-[2.5]" />}
                          </button>
                        </td>
                        <td className="px-3 py-3.5 font-mono-code text-xs text-zinc-500 dark:text-zinc-500">
                          #{m.rank}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-3">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-zinc-200 bg-zinc-100 text-xs font-semibold text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
                              {f.name
                                .split(" ")
                                .map((p) => p[0])
                                .slice(0, 2)
                                .join("")}
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-zinc-950 dark:text-white">{f.name}</span>
                                {tracked && (
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                      statusPillLabel(tracked.status).cls
                                    }`}
                                  >
                                    {statusPillLabel(tracked.status).label}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                                <span>{f.role}</span>
                                {verifiedEmail && (
                                  <span
                                    title="Domain MX + SPF verified"
                                    className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400"
                                  >
                                    · MX✓
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-zinc-900 dark:text-zinc-100">{s.name}</span>
                            {s.website && (
                              <a
                                href={s.website}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title={`Open ${s.website}`}
                                className="text-zinc-400 hover:text-emerald-500 dark:text-zinc-500"
                              >
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400">
                            {s.stage} · {s.sector}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-zinc-600 dark:text-zinc-400">{s.hq_city}</td>
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
                              <Sparkles className="h-3 w-3 text-emerald-500" />
                              {m.primary_connection}
                            </span>
                            {m.shared_facts.length > 1 && (
                              <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                                +{m.shared_facts.length - 1}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 max-w-xs truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                            {m.reason_summary}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono-code text-xs font-semibold ${scorePillClass(
                              m.score
                            )}`}
                          >
                            {m.score}
                          </span>
                        </td>
                        <td
                          className="px-4 py-3.5 text-right"
                          onClick={(e) => {
                            e.stopPropagation();
                            onGenerateDrafts([f.id]);
                          }}
                        >
                          <button
                            type="button"
                            disabled={generatingDrafts}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-400 hover:text-zinc-950 disabled:opacity-50 dark:border-zinc-800 dark:bg-[#141417] dark:text-zinc-200 dark:hover:border-emerald-500/50 dark:hover:text-white"
                          >
                            {rowLoading ? (
                              <Loader2 className="h-3 w-3 animate-spin text-emerald-500" />
                            ) : (
                              <UserCheck className="h-3 w-3" />
                            )}
                            Draft
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {visibleCount < visible.length && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 bg-zinc-50 px-5 py-3 text-xs dark:border-zinc-800 dark:bg-[#09090B]">
                <span className="text-zinc-500 dark:text-zinc-400">
                  Showing <strong className="text-zinc-900 dark:text-white">{displayed.length}</strong> of{" "}
                  <strong className="text-zinc-900 dark:text-white">{visible.length}</strong> matches
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + 25)}
                    className="rounded-md border border-zinc-200 bg-white px-3 py-1.5 font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-[#141417] dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    Show 25 more
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibleCount(visible.length)}
                    className="rounded-md px-3 py-1.5 font-medium text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400"
                  >
                    Show all ({visible.length})
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Floating Bulk Selection Dock */}
      {selectedIds.length > 0 && (
        <div className="animate-fade-up fixed inset-x-4 bottom-5 z-30 mx-auto max-w-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-xs text-white shadow-2xl dark:border-zinc-700 dark:bg-[#18181B]">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-emerald-500 px-2 font-mono-code text-[11px] font-bold text-zinc-950">
                {selectedIds.length}
              </span>
              <span className="font-medium text-zinc-100">
                {selectedIds.length === 1 ? "founder selected" : "founders selected"}
              </span>
              <button
                type="button"
                onClick={onClearSelected}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-3 w-3" />
                Clear
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectTopN(5)}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800"
              >
                Top 5
              </button>
              <button
                type="button"
                disabled={generatingDrafts}
                onClick={() => onGenerateDrafts(selectedIds)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-4 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-white disabled:opacity-50"
              >
                {generatingDrafts ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                Draft Personalized Emails
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
