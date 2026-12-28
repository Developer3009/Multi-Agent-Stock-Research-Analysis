"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, Cpu, Database, RefreshCw, Server } from "lucide-react";

interface DataQualityPayload {
  updatedAt: string;
  database: { kind: string; ok: boolean };
  redis: string;
  snapshotCount: number;
  migrationsApplied: number;
  migrations?: Array<{ version: string; description: string }>;
  providers: Array<{
    provider: string;
    status: "Healthy" | "Degraded" | "Down";
    avgLatencyMs: number;
    successCount: number;
    errorCount: number;
    circuitBreakerOpen: boolean;
  }>;
  modelRouting: Array<{
    task: string;
    preferredEngine: string;
    modelHint: string;
    costTier: string;
    maxRetries: number;
    rationale: string;
  }>;
}

export function DataQualityCentre({ refreshKey }: { refreshKey?: string }) {
  const [dq, setDq] = useState<DataQualityPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDataQuality = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/data-quality", { cache: "no-store" });
      if (!res.ok) {
        setError(`Unable to load Data Quality Centre (HTTP ${res.status}).`);
        return;
      }
      setDq((await res.json()) as DataQualityPayload);
    } catch {
      setError("Network error while loading Data Quality Centre.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDataQuality();
  }, [loadDataQuality, refreshKey]);

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-title text-[20px] font-bold text-[#F1F5F9] inline-flex items-center gap-2">
            <Server className="w-4.5 h-4.5 text-[#22D3EE]" />
            <span>Data Quality Centre &amp; Model Router</span>
          </h2>
          <p className="font-body text-[13px] text-[#94A3B8] mt-0.5">
            Provider health, circuit breakers, immutable research snapshots, schema migrations, and task-aware LLM routing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
          {dq && (
            <>
              <span
                className={`px-2.5 py-1 rounded-full border inline-flex items-center gap-1.5 ${
                  dq.database.ok
                    ? "bg-[#171F2B] border-[#273244] text-[#CBD5E1]"
                    : "bg-[#450A0A] border-[#F87171]/30 text-[#FCA5A5]"
                }`}
              >
                <Database className="w-3.5 h-3.5 text-[#34D399]" />
                {dq.database.kind} ({dq.database.ok ? "ok" : "err"}) · Redis: {dq.redis} · {dq.migrationsApplied} migrations · {dq.snapshotCount} snapshots
              </span>
            </>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={loadDataQuality}
            aria-label="Refresh data quality status"
            className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#171F2B] border border-[#273244] text-[#F1F5F9] hover:bg-[#1F2937] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-[#450A0A] border border-[#F87171]/30 text-[12.5px] text-[#FCA5A5] flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!dq && loading && (
        <p className="text-[13px] text-[#94A3B8]">Checking provider health, database, and Redis…</p>
      )}

      {dq && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {dq.providers.map((p) => (
              <div
                key={p.provider}
                className="p-3 rounded-xl bg-[#171F2B] border border-[#273244]/70 flex flex-col gap-1"
              >
                <span className="font-mono text-[11px] font-bold text-[#F1F5F9] truncate">
                  {p.provider}
                </span>
                <span
                  className={`font-mono text-[10.5px] font-bold ${
                    p.circuitBreakerOpen
                      ? "text-[#F87171]"
                      : p.status === "Healthy"
                        ? "text-[#34D399]"
                        : p.status === "Degraded"
                          ? "text-[#F59E0B]"
                          : "text-[#F87171]"
                  }`}
                >
                  {p.circuitBreakerOpen ? "Circuit Open" : p.status}
                </span>
                <span className="font-mono text-[10px] text-[#94A3B8]">
                  {p.avgLatencyMs > 0 ? `${p.avgLatencyMs}ms` : "Ready"} · {p.successCount} ok / {p.errorCount} err
                </span>
              </div>
            ))}
          </div>

          {Array.isArray(dq.migrations) && dq.migrations.length > 0 && (
            <div className="flex flex-wrap gap-1.5 items-center">
              <span className="font-mono text-[10.5px] uppercase text-[#94A3B8] mr-1">
                Migrations:
              </span>
              {dq.migrations.map((m) => (
                <span
                  key={m.version}
                  title={m.description}
                  className="font-mono text-[10.5px] px-2 py-0.5 rounded bg-[#0B0F14] border border-[#273244] text-[#34D399]"
                >
                  {m.version}
                </span>
              ))}
            </div>
          )}

          <div className="flex flex-col gap-2">
            <div className="inline-flex items-center gap-1.5 font-label text-[12px] font-bold text-[#94A3B8]">
              <Cpu className="w-3.5 h-3.5 text-[#F59E0B]" />
              <span>Task-Aware Model Routing Policy</span>
            </div>
            <div className="overflow-x-auto rounded-xl border border-[#273244]/70">
              <table className="w-full text-left font-mono text-[11px] border-collapse">
                <thead className="bg-[#171F2B] text-[#94A3B8]">
                  <tr>
                    <th className="py-2 px-3">Task Class</th>
                    <th className="py-2 px-3">Engine</th>
                    <th className="py-2 px-3">Model / Module</th>
                    <th className="py-2 px-3">Cost</th>
                    <th className="py-2 px-3">Retries</th>
                  </tr>
                </thead>
                <tbody>
                  {dq.modelRouting.map((r) => (
                    <tr key={r.task} className="border-t border-[#273244]/50 text-[#CBD5E1]">
                      <td className="py-2 px-3 font-bold text-[#F1F5F9]">{r.task}</td>
                      <td className="py-2 px-3 text-[#22D3EE]">{r.preferredEngine}</td>
                      <td className="py-2 px-3">{r.modelHint}</td>
                      <td className="py-2 px-3 capitalize">{r.costTier}</td>
                      <td className="py-2 px-3">{r.maxRetries}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <span className="font-mono text-[10.5px] text-[#94A3B8]">
            Updated {dq.updatedAt.slice(0, 19).replace("T", " ")} UTC
          </span>
        </>
      )}
    </section>
  );
}
