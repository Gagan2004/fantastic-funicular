import { useMemo, useState } from "react";
import { Check, Loader2, Search, Send, Sparkles, UserCheck } from "lucide-react";
import type { MatchItem } from "../types";

interface Props {
  matches: MatchItem[];
  semanticEngine: string;
  loading: boolean;
  selectedIds: string[];
  onToggleSelect: (founderId: string) => void;
  onSelectTopN: (n: number) => void;
  onOpenProfile: (match: MatchItem) => void;
  onGenerateDrafts: (founderIds: string[]) => void;
}

export function PeopleStep({
  matches,
  semanticEngine,
  loading,
  selectedIds,
  onToggleSelect,
  onSelectTopN,
  onOpenProfile,
  onGenerateDrafts,
}: Props) {
  const [search, setSearch] = useState("");
  const [city, setCity] = useState("all");
  const [sector, setSector] = useState("all");
  const [stage, setStage] = useState("all");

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

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return matches.filter((m) => {
      if (city !== "all" && m.founder.startup.hq_city !== city) return false;
      if (sector !== "all" && m.founder.startup.sector !== sector) return false;
      if (stage !== "all" && m.founder.startup.stage !== stage) return false;
      if (!q) return true;
      return (
        m.founder.name.toLowerCase().includes(q) ||
        m.founder.startup.name.toLowerCase().includes(q) ||
        m.founder.startup.one_liner.toLowerCase().includes(q) ||
        m.primary_connection.toLowerCase().includes(q) ||
        m.reason_summary.toLowerCase().includes(q)
      );
    });
  }, [matches, search, city, sector, stage]);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-neutral-600">
            Step 2 of 4 · Find the right founders
          </span>
          <div className="mt-2 flex items-baseline gap-3">
            <h1 className="font-serif-display text-3xl tracking-tight text-neutral-900 sm:text-4xl">
              People
            </h1>
            <span className="font-mono-code text-sm font-medium text-neutral-500">
              {visible.length} of {matches.length} ranked for you
            </span>
          </div>
          <p className="mt-1 text-xs text-neutral-500">
            Ranked via hybrid shared-fact scoring + semantic model (<span className="font-mono-code">{semanticEngine}</span>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onSelectTopN(5)}
            className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
          >
            Select Top 5
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={() => onGenerateDrafts(selectedIds)}
            className="inline-flex items-center gap-2 rounded-xl bg-neutral-900 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-neutral-800 disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
            Draft Emails ({selectedIds.length})
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-neutral-200 bg-white p-3.5 sm:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-neutral-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search founder, startup, connection..."
            className="w-full rounded-lg border border-neutral-200 py-1.5 pl-9 pr-3 text-xs focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <select
          value={sector}
          onChange={(e) => setSector(e.target.value)}
          className="rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs text-neutral-700"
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
          className="rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs text-neutral-700"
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
          className="rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs text-neutral-700"
        >
          <option value="all">All Stages</option>
          {stages.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </div>

      {/* Ranked Table */}
      <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-xs">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-neutral-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Ranking Indian startup founders...
          </div>
        ) : visible.length === 0 ? (
          <div className="py-16 text-center text-sm text-neutral-500">
            No founders match your filters. Try clearing search or selecting All Sectors.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50/80 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                  <th className="w-10 px-4 py-3"></th>
                  <th className="w-14 px-3 py-3">Rank</th>
                  <th className="px-4 py-3">Person</th>
                  <th className="px-4 py-3">Startup</th>
                  <th className="px-4 py-3">City</th>
                  <th className="px-4 py-3">Connection</th>
                  <th className="px-4 py-3 text-right">Match</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {visible.map((m) => {
                  const f = m.founder;
                  const s = f.startup;
                  const checked = selectedIds.includes(f.id);
                  return (
                    <tr
                      key={f.id}
                      onClick={() => onOpenProfile(m)}
                      className={`cursor-pointer transition hover:bg-neutral-50/90 ${
                        checked ? "bg-indigo-50/40" : ""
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
                          className={`flex h-4 w-4 items-center justify-center rounded border transition ${
                            checked
                              ? "border-indigo-600 bg-indigo-600 text-white"
                              : "border-neutral-300 bg-white"
                          }`}
                        >
                          {checked && <Check className="h-3 w-3" />}
                        </button>
                      </td>
                      <td className="px-3 py-3.5 font-mono-code text-xs text-neutral-500">{m.rank}</td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-xs font-semibold text-neutral-700">
                            {f.name
                              .split(" ")
                              .map((p) => p[0])
                              .slice(0, 2)
                              .join("")}
                          </div>
                          <div>
                            <div className="font-semibold text-neutral-900">{f.name}</div>
                            <div className="text-xs text-neutral-500">{f.role}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-neutral-900">{s.name}</div>
                        <div className="text-xs text-neutral-500">
                          {s.stage} · {s.sector}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-neutral-600">{s.hq_city}</td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-800">
                            <Sparkles className="h-3 w-3 text-indigo-500" />
                            {m.primary_connection}
                          </span>
                          {m.shared_facts.length > 1 && (
                            <span className="text-[11px] text-neutral-400">+{m.shared_facts.length - 1}</span>
                          )}
                        </div>
                        <p className="mt-1 max-w-xs truncate text-[11px] text-neutral-500">{m.reason_summary}</p>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono-code text-xs font-semibold text-emerald-800">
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
                          className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 hover:border-indigo-400 hover:text-indigo-700"
                        >
                          <UserCheck className="h-3 w-3" />
                          Draft
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
