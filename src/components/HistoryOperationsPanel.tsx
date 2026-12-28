"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Archive,
  Bell,
  Check,
  GitCompare,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useStockMind } from "@/context/StockMindContext";
import type { AlertRuleType } from "@/lib/alerts";
import type { ReportDeltaComparison } from "@/lib/intelligence";
import type { ResearchJobRecord } from "@/types/stock";

interface QueuedJobItem {
  jobId: string;
  symbol: string;
  timeframe: string;
  question: string | null;
  status: string;
  snapshotId: string | null;
  completedStages: string[];
  attempts: number;
  maxAttempts: number;
  recoveryAttempts: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

interface AlertRuleRow {
  id: string;
  symbol: string;
  rule_type: AlertRuleType;
  threshold: number;
  enabled: number;
  created_at: string;
}

interface AlertEventRow {
  id: string;
  rule_id: string | null;
  symbol: string;
  severity: string;
  title: string;
  detail: string;
  created_at: string;
  read_at: string | null;
}

const RULE_LABELS: Record<AlertRuleType, string> = {
  rsi_below: "RSI below",
  rsi_above: "RSI above",
  price_below: "Price below",
  price_above: "Price above",
  volatility_above: "Volatility above (%)",
  anomaly_zscore: "Z-score anomaly (|Z| ≥)",
  stale_report: "Stale report (days ≥)",
};

function jobStatusBadge(status: string): string {
  switch (status) {
    case "COMPLETED":
      return "bg-[#064E3B] text-[#34D399]";
    case "PARTIAL":
    case "RETRYING":
    case "QUEUED":
      return "bg-[#451A03] text-[#FDE68A]";
    case "RUNNING":
      return "bg-[#083344] text-[#22D3EE]";
    case "FAILED":
      return "bg-[#450A0A] text-[#FCA5A5]";
    default:
      return "bg-[#1F2937] text-[#94A3B8]";
  }
}

export function HistoryOperationsPanel({
  history,
}: {
  history: ResearchJobRecord[];
}) {
  const { user, selectedTicker, providerMode, refreshWorkspace } = useStockMind();

  // Job queue state
  const [jobs, setJobs] = useState<QueuedJobItem[]>([]);
  const [queueTicker, setQueueTicker] = useState(selectedTicker || "MSFT");
  const [queueBusy, setQueueBusy] = useState(false);
  const [queueNotice, setQueueNotice] = useState<string | null>(null);
  const [queueError, setQueueError] = useState<string | null>(null);
  const prevActiveIdsRef = useRef<Set<string>>(new Set());

  // Alerts state
  const [rules, setRules] = useState<AlertRuleRow[]>([]);
  const [events, setEvents] = useState<AlertEventRow[]>([]);
  const [alertSymbol, setAlertSymbol] = useState(selectedTicker || "MSFT");
  const [alertType, setAlertType] = useState<AlertRuleType>("rsi_below");
  const [alertThreshold, setAlertThreshold] = useState("35");
  const [alertBusy, setAlertBusy] = useState(false);
  const [alertNotice, setAlertNotice] = useState<string | null>(null);
  const [alertError, setAlertError] = useState<string | null>(null);

  // Evolution diff state
  const [olderJobId, setOlderJobId] = useState(history[1]?.id ?? "");
  const [newerJobId, setNewerJobId] = useState(history[0]?.id ?? "");
  const [diffResult, setDiffResult] = useState<ReportDeltaComparison | null>(null);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [diffBusy, setDiffBusy] = useState(false);

  // Keep ticker inputs synced when global selectedTicker changes
  useEffect(() => {
    if (selectedTicker) {
      setQueueTicker(selectedTicker);
      setAlertSymbol(selectedTicker);
    }
  }, [selectedTicker]);

  // Keep Evolution Diff selectors synced when history finishes loading asynchronously
  useEffect(() => {
    if (history.length >= 2) {
      setNewerJobId((prev) =>
        prev && history.some((r) => r.id === prev) ? prev : history[0].id
      );
      setOlderJobId((prev) =>
        prev && history.some((r) => r.id === prev) ? prev : history[1].id
      );
    }
  }, [history]);

  const loadJobs = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch("/api/v1/jobs", { cache: "no-store" });
      if (!res.ok) {
        setQueueError(`Could not load job queue (HTTP ${res.status}).`);
        return;
      }
      const json = (await res.json()) as { jobs?: QueuedJobItem[] };
      const nextJobs = json.jobs ?? [];

      // If any previously active job settled into COMPLETED or PARTIAL, refresh workspace history
      const prevActive = prevActiveIdsRef.current;
      const settled = nextJobs.some(
        (j) =>
          prevActive.has(j.jobId) &&
          (j.status === "COMPLETED" || j.status === "PARTIAL")
      );
      prevActiveIdsRef.current = new Set(
        nextJobs
          .filter(
            (j) =>
              j.status === "QUEUED" ||
              j.status === "RUNNING" ||
              j.status === "RETRYING"
          )
          .map((j) => j.jobId)
      );

      setJobs(nextJobs);
      if (settled) {
        void refreshWorkspace();
      }
    } catch {
      setQueueError("Network error while loading job queue.");
    }
  }, [user, refreshWorkspace]);

  const loadAlerts = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch("/api/v1/alerts", { cache: "no-store" });
      if (!res.ok) {
        setAlertError(`Could not load alerts (HTTP ${res.status}).`);
        return;
      }
      const json = (await res.json()) as {
        rules?: AlertRuleRow[];
        events?: AlertEventRow[];
      };
      setRules(json.rules ?? []);
      setEvents(json.events ?? []);
    } catch {
      setAlertError("Network error while loading alerts.");
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      loadJobs();
      loadAlerts();
    }
  }, [user, loadJobs, loadAlerts]);

  // Auto-poll while any queued job is actively executing
  const hasActiveJobs = jobs.some(
    (j) =>
      j.status === "QUEUED" || j.status === "RUNNING" || j.status === "RETRYING"
  );
  useEffect(() => {
    if (!user || !hasActiveJobs) return;
    const timer = setInterval(() => {
      void loadJobs();
    }, 2500);
    return () => clearInterval(timer);
  }, [user, hasActiveJobs, loadJobs]);

  if (!user) {
    return (
      <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-wrap items-center justify-between gap-4">
        <p className="text-[14px] text-[#CBD5E1]">
          Sign in to use the persistent background job queue, automated alerts centre, and report-vs-report evolution diffs.
        </p>
        <Link
          href="/login"
          className="px-4 py-2 rounded-full bg-[#B45309] text-white text-[13px] font-bold hover:bg-[#92400E]"
        >
          Sign in
        </Link>
      </section>
    );
  }

  const handleEnqueueJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!queueTicker.trim()) return;
    setQueueBusy(true);
    setQueueNotice(null);
    setQueueError(null);
    try {
      const res = await fetch("/api/v1/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticker: queueTicker.trim().toUpperCase(),
          timeframe: "1Y",
          includeFilings: true,
          mode: providerMode,
        }),
      });
      const json = (await res.json()) as {
        jobId?: string;
        deduplicated?: boolean;
        error?: { message?: string };
      };
      if (!res.ok) {
        setQueueError(json.error?.message ?? "Failed to queue job.");
        return;
      }
      setQueueNotice(
        json.deduplicated
          ? `Deduplicated existing job ${json.jobId?.slice(0, 8)} (idempotency guard).`
          : `Queued background job ${json.jobId?.slice(0, 8)} — auto-refreshing until complete.`
      );
      if (json.jobId) prevActiveIdsRef.current.add(json.jobId);
      await loadJobs();
    } catch {
      setQueueError("Network error while submitting background job.");
    } finally {
      setQueueBusy(false);
    }
  };

  const handleJobAction = async (jobId: string, action: "retry" | "archive") => {
    setQueueError(null);
    setQueueNotice(null);
    try {
      const res = await fetch(`/api/v1/jobs/${encodeURIComponent(jobId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json()) as {
        status?: string;
        error?: { message?: string };
      };
      if (!res.ok) {
        setQueueError(json.error?.message ?? `Job ${action} failed.`);
        return;
      }
      if (action === "retry") {
        prevActiveIdsRef.current.add(jobId);
        setQueueNotice(`Recovery triggered for ${jobId.slice(0, 8)} — polling status.`);
      } else {
        setQueueNotice(`Archived job ${jobId.slice(0, 8)}.`);
      }
      await loadJobs();
    } catch {
      setQueueError(`Network error during job ${action}.`);
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const threshold = Number(alertThreshold);
    if (!alertSymbol.trim() || !Number.isFinite(threshold)) return;
    setAlertBusy(true);
    setAlertNotice(null);
    setAlertError(null);
    try {
      const res = await fetch("/api/v1/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          symbol: alertSymbol.trim().toUpperCase(),
          ruleType: alertType,
          threshold,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setAlertError(json.error?.message ?? "Could not save alert rule.");
        return;
      }
      setAlertNotice("Alert rule saved.");
      await loadAlerts();
    } catch {
      setAlertError("Network error while saving alert rule.");
    } finally {
      setAlertBusy(false);
    }
  };

  const handleEvaluateAlerts = async () => {
    setAlertBusy(true);
    setAlertNotice(null);
    setAlertError(null);
    try {
      const res = await fetch("/api/v1/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "evaluate" }),
      });
      const json = (await res.json()) as {
        evaluated?: number;
        triggered?: number;
        error?: { message?: string };
      };
      if (!res.ok) {
        setAlertError(json.error?.message ?? "Could not evaluate alert rules.");
        return;
      }
      setAlertNotice(
        `Evaluated ${json.evaluated ?? 0} rule(s) · ${json.triggered ?? 0} new alert(s).`
      );
      await loadAlerts();
    } catch {
      setAlertError("Network error while evaluating alerts.");
    } finally {
      setAlertBusy(false);
    }
  };

  const handleDeleteRule = async (id: string) => {
    setAlertError(null);
    const res = await fetch(`/api/v1/alerts?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      setAlertError("Could not delete alert rule.");
      return;
    }
    await loadAlerts();
  };

  const handleMarkRead = async (eventId: string) => {
    const res = await fetch("/api/v1/alerts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mark_read", eventId }),
    });
    if (res.ok) {
      await loadAlerts();
    }
  };

  const handleCompareDiff = async () => {
    if (!olderJobId || !newerJobId || olderJobId === newerJobId) {
      setDiffError("Choose two distinct saved reports to compare.");
      return;
    }
    setDiffBusy(true);
    setDiffError(null);
    setDiffResult(null);
    try {
      const res = await fetch(
        `/api/v1/intelligence?compare=${encodeURIComponent(olderJobId)},${encodeURIComponent(newerJobId)}`,
        { cache: "no-store" }
      );
      const json = (await res.json()) as {
        diff?: ReportDeltaComparison;
        error?: { message?: string };
      };
      if (!res.ok || !json.diff) {
        setDiffError(json.error?.message ?? "Could not compare selected reports.");
        return;
      }
      setDiffResult(json.diff);
    } catch {
      setDiffError("Network error while diffing reports.");
    } finally {
      setDiffBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-7">
      {/* Persistent Research Job Queue */}
      <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-title text-[20px] font-bold text-[#F1F5F9] inline-flex items-center gap-2">
              <Layers className="w-4.5 h-4.5 text-[#22D3EE]" />
              <span>Persistent Research Job Queue</span>
              {hasActiveJobs && (
                <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-[#083344] text-[#22D3EE]">
                  POLLING
                </span>
              )}
            </h2>
            <p className="font-body text-[13px] text-[#94A3B8] mt-0.5">
              Idempotent background orchestration synced with Dashboard runs, immutable snapshots, stage checkpoints, and recovery.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <form onSubmit={handleEnqueueJob} className="flex items-center gap-2">
              <input
                type="text"
                value={queueTicker}
                onChange={(e) => setQueueTicker(e.target.value)}
                placeholder="Ticker…"
                className="w-28 px-3 py-1.5 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[12px] text-[#F1F5F9]"
              />
              <button
                type="submit"
                disabled={queueBusy}
                className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#B45309] text-white text-[12.5px] font-bold hover:bg-[#92400E] disabled:opacity-60"
              >
                <Play className="w-3.5 h-3.5" /> Queue Run
              </button>
            </form>
            <button
              type="button"
              onClick={loadJobs}
              aria-label="Refresh job queue"
              className="cursor-pointer p-2 rounded-full bg-[#171F2B] border border-[#273244] text-[#94A3B8] hover:text-[#F1F5F9]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${hasActiveJobs ? "animate-spin text-[#22D3EE]" : ""}`} />
            </button>
          </div>
        </div>

        {queueNotice && (
          <p className="font-mono text-[12px] text-[#34D399]">{queueNotice}</p>
        )}
        {queueError && (
          <p role="alert" className="font-mono text-[12px] text-[#F87171]">
            {queueError}
          </p>
        )}

        {jobs.length === 0 ? (
          <p className="text-[13px] text-[#94A3B8]">
            No queued background runs yet. Run research from Dashboard or submit a ticker above to test idempotency, shared snapshots, and stage-level recovery.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#273244]">
            <table className="w-full text-left font-mono text-[11.5px] border-collapse">
              <thead className="bg-[#171F2B] text-[#94A3B8]">
                <tr>
                  <th className="py-2.5 px-3">Job / Ticker</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Snapshot</th>
                  <th className="py-2.5 px-3">Attempts</th>
                  <th className="py-2.5 px-3">Stages</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#273244]/50">
                {jobs.map((j) => (
                  <tr key={j.jobId} className="text-[#CBD5E1]">
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-[#F1F5F9]">{j.symbol}</div>
                      <div className="text-[10.5px] text-[#94A3B8]">{j.jobId.slice(0, 12)}</div>
                      {j.lastError && (
                        <div className="text-[10px] text-[#FCA5A5] max-w-[200px] truncate" title={j.lastError}>
                          {j.lastError}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${jobStatusBadge(
                          j.status
                        )}`}
                      >
                        {j.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[#94A3B8]">
                      {j.snapshotId ? j.snapshotId.slice(0, 10) : "—"}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums">
                      {j.attempts}/{j.maxAttempts} (rec {j.recoveryAttempts})
                    </td>
                    <td className="py-2.5 px-3">{j.completedStages.length} done</td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {(j.status === "COMPLETED" || j.status === "PARTIAL") && (
                        <Link
                          href={`/report?ticker=${encodeURIComponent(j.symbol)}&jobId=${encodeURIComponent(j.jobId)}`}
                          className="mr-2.5 text-[#F59E0B] hover:underline font-bold"
                        >
                          Open
                        </Link>
                      )}
                      {j.status !== "ARCHIVED" && j.status !== "COMPLETED" && (
                        <button
                          type="button"
                          disabled={j.status === "RUNNING"}
                          onClick={() => handleJobAction(j.jobId, "retry")}
                          className="cursor-pointer mr-2.5 text-[#22D3EE] hover:underline font-bold disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Retry
                        </button>
                      )}
                      {j.status !== "ARCHIVED" && (
                        <button
                          type="button"
                          onClick={() => handleJobAction(j.jobId, "archive")}
                          className="cursor-pointer inline-flex items-center gap-1 text-[#94A3B8] hover:text-[#F1F5F9]"
                        >
                          <Archive className="w-3 h-3" /> Archive
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Continuous Alerts Centre */}
      <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-title text-[20px] font-bold text-[#F1F5F9] inline-flex items-center gap-2">
              <Bell className="w-4.5 h-4.5 text-[#F59E0B]" />
              <span>Continuous Alerts Centre</span>
            </h2>
            <p className="font-body text-[13px] text-[#94A3B8] mt-0.5">
              Watchlist rules for RSI extremes, price levels, volatility spikes, Z-score anomalies, and stale reports.
            </p>
          </div>
          <button
            type="button"
            disabled={alertBusy || rules.length === 0}
            onClick={handleEvaluateAlerts}
            className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#171F2B] border border-[#273244] text-[12.5px] font-bold text-[#F1F5F9] hover:bg-[#1F2937] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${alertBusy ? "animate-spin" : ""}`} />
            Evaluate Rules
          </button>
        </div>

        <form onSubmit={handleCreateRule} className="flex flex-wrap items-end gap-2.5">
          <label className="flex flex-col gap-1">
            <span className="font-label text-[11px] font-bold text-[#94A3B8]">Ticker</span>
            <input
              type="text"
              value={alertSymbol}
              onChange={(e) => setAlertSymbol(e.target.value)}
              required
              className="w-28 px-3 py-1.5 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[12.5px] text-[#F1F5F9]"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-[11px] font-bold text-[#94A3B8]">Condition</span>
            <select
              value={alertType}
              onChange={(e) => setAlertType(e.target.value as AlertRuleType)}
              className="px-3 py-1.5 rounded-lg bg-[#0B0F14] border border-[#273244] text-[12.5px] text-[#F1F5F9]"
            >
              {(Object.keys(RULE_LABELS) as AlertRuleType[]).map((k) => (
                <option key={k} value={k}>
                  {RULE_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-[11px] font-bold text-[#94A3B8]">Threshold</span>
            <input
              type="number"
              step="any"
              value={alertThreshold}
              onChange={(e) => setAlertThreshold(e.target.value)}
              required
              className="w-24 px-3 py-1.5 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[12.5px] text-[#F1F5F9]"
            />
          </label>
          <button
            type="submit"
            disabled={alertBusy}
            className="cursor-pointer inline-flex items-center gap-1 px-4 py-1.5 rounded-full bg-[#B45309] text-white text-[12.5px] font-bold hover:bg-[#92400E] disabled:opacity-60"
          >
            <Plus className="w-3.5 h-3.5" /> Add Rule
          </button>
        </form>

        {alertNotice && (
          <p className="font-mono text-[12px] text-[#34D399]">{alertNotice}</p>
        )}
        {alertError && (
          <p role="alert" className="font-mono text-[12px] text-[#F87171]">
            {alertError}
          </p>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="flex flex-col gap-2">
            <span className="font-label text-[11.5px] font-bold text-[#94A3B8] uppercase">
              Active Rules ({rules.length})
            </span>
            {rules.length === 0 ? (
              <p className="text-[12.5px] text-[#94A3B8]">No alert rules configured.</p>
            ) : (
              rules.map((r) => (
                <div
                  key={r.id}
                  className="px-3.5 py-2.5 rounded-xl bg-[#171F2B] border border-[#273244]/70 flex items-center justify-between gap-2 text-[12.5px]"
                >
                  <span className="font-mono text-[#F1F5F9]">
                    <Link
                      href={`/report?ticker=${encodeURIComponent(r.symbol)}`}
                      className="font-bold hover:text-[#F59E0B] hover:underline"
                    >
                      {r.symbol}
                    </Link>{" "}
                    · {RULE_LABELS[r.rule_type] ?? r.rule_type}{" "}
                    <span className="text-[#22D3EE]">{r.threshold}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteRule(r.id)}
                    aria-label={`Delete alert rule for ${r.symbol}`}
                    className="cursor-pointer p-1 text-[#94A3B8] hover:text-[#F87171]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="flex flex-col gap-2">
            <span className="font-label text-[11.5px] font-bold text-[#94A3B8] uppercase">
              Triggered Events ({events.length})
            </span>
            {events.length === 0 ? (
              <p className="text-[12.5px] text-[#94A3B8]">No triggered alerts yet.</p>
            ) : (
              events.slice(0, 8).map((ev) => (
                <div
                  key={ev.id}
                  className={`px-3.5 py-2.5 rounded-xl border flex items-start justify-between gap-2 text-[12px] ${
                    ev.read_at
                      ? "bg-[#0B0F14] border-[#273244]/50 text-[#94A3B8]"
                      : "bg-[#171F2B] border-[#F59E0B]/40 text-[#CBD5E1]"
                  }`}
                >
                  <div>
                    <div className="font-bold text-[#F1F5F9]">{ev.title}</div>
                    <div>{ev.detail}</div>
                  </div>
                  {!ev.read_at && (
                    <button
                      type="button"
                      onClick={() => handleMarkRead(ev.id)}
                      title="Mark read"
                      className="cursor-pointer p-1 rounded bg-[#064E3B] text-[#34D399] shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Research Evolution Diff */}
      <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
        <div>
          <h2 className="font-title text-[20px] font-bold text-[#F1F5F9] inline-flex items-center gap-2">
            <GitCompare className="w-4.5 h-4.5 text-[#34D399]" />
            <span>Research Evolution Diff</span>
          </h2>
          <p className="font-body text-[13px] text-[#94A3B8] mt-0.5">
            Compare two saved research reports to inspect price, score, stance, warning, and headline changes without recomputation.
          </p>
        </div>

        {history.length < 2 ? (
          <p className="text-[13px] text-[#94A3B8]">
            Save at least two research reports in History to compare changes over time.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 flex-1 min-w-[200px]">
                <span className="font-label text-[11px] font-bold text-[#94A3B8]">Older Report</span>
                <select
                  value={olderJobId}
                  onChange={(e) => setOlderJobId(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[12px] text-[#F1F5F9]"
                >
                  {history.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.symbol} · {r.dataAsOf} ({r.id.slice(0, 6)})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 flex-1 min-w-[200px]">
                <span className="font-label text-[11px] font-bold text-[#94A3B8]">Newer Report</span>
                <select
                  value={newerJobId}
                  onChange={(e) => setNewerJobId(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[12px] text-[#F1F5F9]"
                >
                  {history.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.symbol} · {r.dataAsOf} ({r.id.slice(0, 6)})
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                disabled={diffBusy}
                onClick={handleCompareDiff}
                className="cursor-pointer px-4 py-2 rounded-full bg-[#B45309] text-white text-[13px] font-bold hover:bg-[#92400E] disabled:opacity-60"
              >
                {diffBusy ? "Comparing…" : "Compare Diff"}
              </button>
            </div>

            {diffError && (
              <p role="alert" className="text-[12.5px] text-[#F87171]">{diffError}</p>
            )}

            {diffResult && (
              <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-3">
                <p className="text-[13.5px] text-[#F1F5F9] font-medium">{diffResult.summary}</p>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 font-mono text-[12px]">
                  <div className="p-2.5 rounded-lg bg-[#0B0F14]">
                    <div className="text-[10px] text-[#94A3B8]">Price Δ</div>
                    <div className={diffResult.priceDeltaPct >= 0 ? "text-[#34D399]" : "text-[#F87171]"}>
                      {diffResult.priceDeltaPct >= 0 ? "+" : ""}{diffResult.priceDeltaPct}%
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#0B0F14]">
                    <div className="text-[10px] text-[#94A3B8]">Composite Δ</div>
                    <div className="text-[#22D3EE]">
                      {diffResult.compositeScoreDelta >= 0 ? "+" : ""}{diffResult.compositeScoreDelta}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#0B0F14]">
                    <div className="text-[10px] text-[#94A3B8]">Fund / Tech Δ</div>
                    <div className="text-[#F1F5F9]">
                      {diffResult.fundamentalScoreDelta >= 0 ? "+" : ""}{diffResult.fundamentalScoreDelta} /{" "}
                      {diffResult.technicalScoreDelta >= 0 ? "+" : ""}{diffResult.technicalScoreDelta}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#0B0F14]">
                    <div className="text-[10px] text-[#94A3B8]">New Headlines</div>
                    <div className="text-[#F59E0B]">{diffResult.addedHeadlines.length}</div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
