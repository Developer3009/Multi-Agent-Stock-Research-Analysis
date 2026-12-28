"use client";

import React, { useEffect, useState } from "react";
import { Activity, CheckCircle2, Database, Play } from "lucide-react";

interface AdminOverviewData {
  databaseKind: string;
  redisStatus: string;
  counts: Record<string, number>;
  migrations: Array<{ version: string; description: string; applied_at: string }>;
  telemetrySummary: {
    totalRuns: number;
    avgWallTimeMs: number | null;
    p50WallTimeMs: number | null;
    p95WallTimeMs: number | null;
    cacheHitRatePct: number | null;
    llmUsageRatePct: number | null;
    totalInputTokens: number;
    totalOutputTokens: number;
    totalEstimatedCostUsd: number;
  };
  evaluation?: {
    totalChecks: number;
    passed: number;
    failed: number;
    passRatePct: number;
    totalDurationMs: number;
  } | null;
}

export function AdminGovernancePanel() {
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [evalLoading, setEvalLoading] = useState(false);

  const loadOverview = async (runEval = false) => {
    if (runEval) setEvalLoading(true);
    else setLoading(true);
    try {
      const res = await fetch(
        `/api/v1/admin/overview${runEval ? "?eval=1" : ""}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        setData((await res.json()) as AdminOverviewData);
      }
    } finally {
      setLoading(false);
      setEvalLoading(false);
    }
  };

  useEffect(() => {
    loadOverview(false);
  }, []);

  if (!data && !loading) return null;

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Database className="w-5 h-5 text-[#F59E0B]" />
          <div>
            <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
              Admin Governance &amp; Observability
            </h2>
            <p className="font-body text-[13px] text-[#94A3B8]">
              Schema migrations, DB health, telemetry latency percentiles, LLM cost, and offline eval harness.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={evalLoading}
          onClick={() => loadOverview(true)}
          className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#B45309] text-white text-[13px] font-bold hover:bg-[#92400E] disabled:opacity-60"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{evalLoading ? "Running eval…" : "Run Eval Harness"}</span>
        </button>
      </div>

      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244]">
              <div className="text-[11px] text-[#94A3B8]">Research Jobs</div>
              <div className="font-mono text-[18px] font-bold text-[#F1F5F9]">
                {data.counts.research_jobs ?? 0}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244]">
              <div className="text-[11px] text-[#94A3B8]">p50 / p95 Latency</div>
              <div className="font-mono text-[16px] font-bold text-[#22D3EE]">
                {data.telemetrySummary.p50WallTimeMs ?? "—"} / {data.telemetrySummary.p95WallTimeMs ?? "—"} ms
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244]">
              <div className="text-[11px] text-[#94A3B8]">Est. Token Cost</div>
              <div className="font-mono text-[18px] font-bold text-[#34D399]">
                ${data.telemetrySummary.totalEstimatedCostUsd.toFixed(5)}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244]">
              <div className="text-[11px] text-[#94A3B8]">Migrations Applied</div>
              <div className="font-mono text-[18px] font-bold text-[#F59E0B]">
                {data.migrations.length}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {[
              { label: "Queued Jobs", key: "research_job_queue" },
              { label: "Snapshots", key: "research_snapshots" },
              { label: "Evidence Claims", key: "evidence_claims" },
              { label: "Backtests / Portfolios", pair: ["backtest_runs", "portfolios"] as const },
              { label: "Alert Rules / Events", pair: ["alert_rules", "alert_events"] as const },
            ].map((item) => (
              <div
                key={item.label}
                className="px-3 py-2.5 rounded-xl bg-[#171F2B]/70 border border-[#273244]/70"
              >
                <div className="text-[10.5px] text-[#94A3B8]">{item.label}</div>
                <div className="font-mono text-[14px] font-bold text-[#CBD5E1] tabular-nums">
                  {"pair" in item && item.pair
                    ? `${data.counts[item.pair[0]] ?? 0} / ${data.counts[item.pair[1]] ?? 0}`
                    : data.counts[item.key] ?? 0}
                </div>
              </div>
            ))}
          </div>

          {data.evaluation && (
            <div className="p-4 rounded-xl bg-[#064E3B]/40 border border-[#34D399]/40 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[#34D399] font-bold text-[13px]">
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  Eval Harness: {data.evaluation.passed}/{data.evaluation.totalChecks} checks passed ({data.evaluation.passRatePct}%)
                </span>
              </div>
              <span className="font-mono text-[11px] text-[#94A3B8]">
                {data.evaluation.totalDurationMs} ms offline
              </span>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <span className="font-label text-[11px] font-bold text-[#94A3B8] uppercase inline-flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5" /> Schema Migrations ({data.databaseKind})
            </span>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
              {data.migrations.map((m) => (
                <div
                  key={m.version}
                  className="px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[11px] text-[#CBD5E1]"
                >
                  <span className="text-[#34D399]">{m.version}</span> — {m.description}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
