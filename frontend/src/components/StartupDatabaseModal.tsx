import { useEffect, useState } from "react";
import { CheckCircle2, Database, ExternalLink, Loader2, X } from "lucide-react";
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

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[1px]">
      <div className="flex max-h-[88vh] w-full max-w-5xl flex-col rounded-2xl border border-neutral-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-neutral-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Database className="h-5 w-5 text-indigo-600" />
            <div>
              <h2 className="text-base font-semibold text-neutral-900">
                India Startup Pool & Email Economics
              </h2>
              <p className="text-xs text-neutral-500">
                Self-sourced dataset of startups in India enriched politely + live DNS MX/SPF/DMARC & SMTP verification.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loading || !stats ? (
          <div className="flex items-center justify-center gap-2 py-20 text-sm text-neutral-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading database telemetry...
          </div>
        ) : (
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-xl border border-neutral-200 p-3">
                <div className="text-[11px] text-neutral-500">Startups</div>
                <div className="font-mono-code mt-0.5 text-xl font-semibold">{stats.total_startups}</div>
              </div>
              <div className="rounded-xl border border-neutral-200 p-3">
                <div className="text-[11px] text-neutral-500">Founders</div>
                <div className="font-mono-code mt-0.5 text-xl font-semibold">{stats.total_founders}</div>
              </div>
              <div className="rounded-xl border border-neutral-200 p-3">
                <div className="text-[11px] text-neutral-500">Live MX Verified</div>
                <div className="font-mono-code mt-0.5 text-xl font-semibold text-emerald-700">
                  {stats.mx_verified_startups}/{stats.total_startups}
                </div>
              </div>
              <div className="rounded-xl border border-neutral-200 p-3">
                <div className="text-[11px] text-neutral-500">Cost / 1k (Local OSS)</div>
                <div className="font-mono-code mt-0.5 text-xl font-semibold text-indigo-700">
                  ${stats.cost_per_1000_founders.open_source_diy_usd.toFixed(2)}
                </div>
              </div>
              <div className="rounded-xl border border-neutral-200 p-3">
                <div className="text-[11px] text-neutral-500">Cost / 1k (Scale VPS)</div>
                <div className="font-mono-code mt-0.5 text-xl font-semibold">
                  ${stats.cost_per_1000_founders.hybrid_diy_plus_vps_smtp_usd.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 text-xs text-neutral-700">
              <strong className="text-indigo-950">Email Finding & Cost Economics per 1,000 Founders:</strong>{" "}
              {stats.cost_per_1000_founders.notes} (vs. ~${stats.cost_per_1000_founders.commercial_saas_benchmark_usd}
              /1,000 on commercial SaaS enrichment tools).
            </div>

            <div className="overflow-hidden rounded-xl border border-neutral-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-200 bg-neutral-50 text-[11px] font-semibold uppercase text-neutral-500">
                    <th className="px-3.5 py-2.5">Startup</th>
                    <th className="px-3.5 py-2.5">Hub & Stage</th>
                    <th className="px-3.5 py-2.5">Sector</th>
                    <th className="px-3.5 py-2.5">Mail Provider (MX)</th>
                    <th className="px-3.5 py-2.5">SMTP Probe</th>
                    <th className="px-3.5 py-2.5">Founders</th>
                    <th className="px-3.5 py-2.5">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {startups.map((s) => (
                    <tr key={s.id} className="hover:bg-neutral-50">
                      <td className="px-3.5 py-2.5">
                        <div className="font-semibold text-neutral-900">{s.name}</div>
                        <div className="font-mono-code text-[11px] text-neutral-400">{s.domain}</div>
                      </td>
                      <td className="px-3.5 py-2.5 text-neutral-700">
                        {s.hq_city} · {s.stage}
                      </td>
                      <td className="px-3.5 py-2.5 text-neutral-600">{s.sector}</td>
                      <td className="px-3.5 py-2.5">
                        {s.verification.has_mx ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" />
                            {s.verification.mail_provider}
                          </span>
                        ) : (
                          <span className="text-neutral-400">No MX</span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono-code text-[11px] text-neutral-600">
                        {s.verification.smtp_probe_status}
                      </td>
                      <td className="px-3.5 py-2.5 text-neutral-700">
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
                              className="inline-flex items-center gap-0.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 hover:underline"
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
