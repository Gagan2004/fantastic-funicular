import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Database, ExternalLink, Loader2, Search, X } from "lucide-react";
import type { Startup, StatsResponse } from "../types";
import { getStartups, getStats } from "../api";

interface Props {
  open: boolean;
  onClose: () => void;
}

export function StartupDatabaseModal({ open, onClose }: Props) {
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [startups, setStartups] = useState<(Startup & { founders: Record<string, unknown>[] })[]>([]);
  const [search, setSearch] = useState("");
  const [city, setCity] = useState("all");
  const [sector, setSector] = useState("all");

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    Promise.all([getStats(), getStartups()])
      .then(([st, list]) => {
        setStats(st);
        setStartups(list.startups);
      })
      .finally(() => setLoading(false));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const cities = useMemo(() => Array.from(new Set(startups.map((s) => s.hq_city))).sort(), [startups]);
  const sectors = useMemo(() => Array.from(new Set(startups.map((s) => s.sector))).sort(), [startups]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return startups.filter((s) => {
      if (city !== "all" && s.hq_city !== city) return false;
      if (sector !== "all" && s.sector !== sector) return false;
      if (!q) return true;
      const founderNames = s.founders.map((f) => String(f.name)).join(" ").toLowerCase();
      return (
        s.name.toLowerCase().includes(q) ||
        s.domain.toLowerCase().includes(q) ||
        founderNames.includes(q)
      );
    });
  }, [startups, search, city, sector]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-5xl flex-col rounded-xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#111113]"
      >
        <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <Database className="h-5 w-5 text-emerald-500" />
            <div>
              <h2 className="text-base font-semibold text-zinc-950 dark:text-white">
                India Startup Pool & Email Economics
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Harvested Indian startup directory enriched politely + live DNS MX/SPF/DMARC verification.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loading || !stats ? (
          <div className="flex items-center justify-center gap-2 py-20 text-sm text-zinc-500 dark:text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
            Loading database telemetry...
          </div>
        ) : (
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800 dark:bg-[#09090B]">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Startups</div>
                <div className="font-mono-code mt-0.5 text-xl font-semibold text-zinc-950 dark:text-white">
                  {stats.total_startups}
                </div>
              </div>
              <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800 dark:bg-[#09090B]">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Founders</div>
                <div className="font-mono-code mt-0.5 text-xl font-semibold text-zinc-950 dark:text-white">
                  {stats.total_founders}
                </div>
              </div>
              <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800 dark:bg-[#09090B]">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Live MX Verified</div>
                <div className="font-mono-code mt-0.5 text-xl font-semibold text-emerald-600 dark:text-emerald-400">
                  {stats.mx_verified_startups}/{stats.total_startups}
                </div>
              </div>
              <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800 dark:bg-[#09090B]">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Cost / 1k (OSS)</div>
                <div className="font-mono-code mt-0.5 text-xl font-semibold text-zinc-950 dark:text-white">
                  ${stats.cost_per_1000_founders.open_source_diy_usd.toFixed(2)}
                </div>
              </div>
              <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800 dark:bg-[#09090B]">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Cost / 1k (Scale VPS)</div>
                <div className="font-mono-code mt-0.5 text-xl font-semibold text-zinc-950 dark:text-white">
                  ${stats.cost_per_1000_founders.hybrid_diy_plus_vps_smtp_usd.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 text-xs text-zinc-700 dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-300">
              <strong className="text-zinc-950 dark:text-white">
                Email Finding & Cost Economics per 1,000 Founders:
              </strong>{" "}
              {stats.cost_per_1000_founders.notes} (vs. ~${stats.cost_per_1000_founders.commercial_saas_benchmark_usd}
              /1,000 on commercial SaaS enrichment tools).
            </div>

            {/* Filter Strip */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <div className="relative sm:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search startup, domain, or founder..."
                  className="w-full rounded-lg border border-zinc-200 bg-white py-1.5 pl-8 pr-3 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-none dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-100"
                />
              </div>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-700 dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-200"
              >
                <option value="all">All Hubs ({cities.length})</option>
                {cities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-700 dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-200"
              >
                <option value="all">All Sectors ({sectors.length})</option>
                {sectors.map((sec) => (
                  <option key={sec} value={sec}>
                    {sec}
                  </option>
                ))}
              </select>
            </div>

            <div className="overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold uppercase text-zinc-500 dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-400">
                    <th className="px-3.5 py-2.5">Startup ({filtered.length})</th>
                    <th className="px-3.5 py-2.5">Hub & Stage</th>
                    <th className="px-3.5 py-2.5">Sector</th>
                    <th className="px-3.5 py-2.5">Mail Provider (MX)</th>
                    <th className="px-3.5 py-2.5">SMTP Probe</th>
                    <th className="px-3.5 py-2.5">Founders</th>
                    <th className="px-3.5 py-2.5">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                  {filtered.map((s) => (
                    <tr key={s.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                      <td className="px-3.5 py-2.5">
                        <div className="font-semibold text-zinc-950 dark:text-white">{s.name}</div>
                        <div className="font-mono-code text-[11px] text-zinc-400 dark:text-zinc-500">
                          {s.domain}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 text-zinc-700 dark:text-zinc-300">
                        {s.hq_city} · {s.stage}
                      </td>
                      <td className="px-3.5 py-2.5 text-zinc-600 dark:text-zinc-400">{s.sector}</td>
                      <td className="px-3.5 py-2.5">
                        {s.verification.has_mx ? (
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="h-3 w-3" />
                            {s.verification.mail_provider}
                          </span>
                        ) : (
                          <span className="text-zinc-400 dark:text-zinc-500">No MX</span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono-code text-[11px] text-zinc-600 dark:text-zinc-400">
                        {s.verification.smtp_probe_status}
                      </td>
                      <td className="px-3.5 py-2.5 text-zinc-700 dark:text-zinc-300">
                        {s.founders.map((fr) => String(fr.name)).join(", ")}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {(s.source_urls || []).slice(0, 2).map((su) => (
                            <a
                              key={su}
                              href={su}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 hover:underline dark:border-zinc-800 dark:bg-zinc-900 dark:text-emerald-400"
                            >
                              {su.includes("ycombinator.com")
                                ? "YC"
                                : su.includes("peakxv.com")
                                ? "PeakXV"
                                : su.includes("blume.vc")
                                ? "Blume"
                                : su.includes("github.com")
                                ? "GH"
                                : "Web"}
                              <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
