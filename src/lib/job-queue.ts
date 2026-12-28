import crypto from "node:crypto";
import { runMultiAgentResearch } from "@/lib/agents/orchestrator";
import {
  createQueuedJob,
  getQueuedJobByIdempotencyKey,
  getQueuedJobForUser,
  getResearchSnapshotById,
  insertUserResearchJob,
  recordPredictionSnapshot,
  recordTelemetryRun,
  saveEvidenceClaims,
  saveResearchSnapshot,
  updateQueuedJobState,
  type DbJobQueueRow,
} from "@/lib/db";
import { buildEvidenceClaims } from "@/lib/evidence-explorer";
import { getStockAnalysisPayload } from "@/lib/market-data/provider";
import { estimateLlmCostUsd } from "@/lib/telemetry";
import type { ProviderMode, ResearchJobRecord, StockDetailPayload, Timeframe } from "@/types/stock";

/**
 * Persistent Research Job Queue with shared immutable snapshot capture,
 * idempotency deduplication, and checkpoint recovery from interrupted runs.
 * Full lifecycle: QUEUED -> RUNNING -> RETRYING -> COMPLETED | PARTIAL | FAILED | ARCHIVED.
 */
export async function submitQueuedResearchJob(params: {
  userId: string;
  symbol: string;
  timeframe: Timeframe;
  question?: string | null;
  includeFilings?: boolean;
  mode?: ProviderMode;
  idempotencyKey?: string | null;
}): Promise<{ job: DbJobQueueRow; deduplicated: boolean }> {
  const idem = params.idempotencyKey?.trim() || null;
  if (idem) {
    const existing = await getQueuedJobByIdempotencyKey(params.userId, idem);
    if (existing) {
      return { job: existing, deduplicated: true };
    }
  }

  const jobId = `job_${crypto.randomBytes(4).toString("hex")}`;
  const job = await createQueuedJob({
    jobId,
    userId: params.userId,
    symbol: params.symbol,
    timeframe: params.timeframe,
    question: params.question ?? null,
    includeFilings: params.includeFilings !== false,
    mode: params.mode ?? "auto",
    idempotencyKey: idem,
    maxAttempts: 3,
  });

  // Fire-and-forget async background execution so browser disconnects do NOT kill the job
  void executeQueuedResearchJob({ userId: params.userId, jobId }).catch(() => undefined);

  return { job, deduplicated: false };
}

const activeJobExecutions = new Map<string, Promise<DbJobQueueRow | null>>();

export async function executeQueuedResearchJob(params: {
  userId: string;
  jobId: string;
  isRecovery?: boolean;
}): Promise<DbJobQueueRow | null> {
  const flightKey = `${params.userId}:${params.jobId}`;
  const existingFlight = activeJobExecutions.get(flightKey);
  if (existingFlight) {
    return existingFlight;
  }

  const run = executeQueuedResearchJobInternal(params);
  activeJobExecutions.set(flightKey, run);
  try {
    return await run;
  } finally {
    activeJobExecutions.delete(flightKey);
  }
}

async function executeQueuedResearchJobInternal(params: {
  userId: string;
  jobId: string;
  isRecovery?: boolean;
}): Promise<DbJobQueueRow | null> {
  const job = await getQueuedJobForUser(params.userId, params.jobId);
  if (!job) return null;
  if (job.status === "COMPLETED" || job.status === "ARCHIVED") {
    return job;
  }

  const startMs = performance.now();
  const nextAttempts = job.attempts + 1;
  const nextRecovery = params.isRecovery ? job.recovery_attempts + 1 : job.recovery_attempts;
  const completedStages = safeParseStringArray(job.completed_stages_json);

  await updateQueuedJobState({
    jobId: job.job_id,
    userId: job.user_id,
    status: params.isRecovery ? "RETRYING" : "RUNNING",
    attempts: nextAttempts,
    recoveryAttempts: nextRecovery,
    lastError: null,
  });

  try {
    // 1. Capture or reuse immutable shared snapshot so every agent sees identical input data
    let snapshotId = job.snapshot_id;
    let payload: StockDetailPayload | null = null;
    if (snapshotId) {
      const existingSnap = await getResearchSnapshotById(snapshotId);
      if (existingSnap) {
        payload = JSON.parse(existingSnap.payload_json) as StockDetailPayload;
      }
    }

    if (!payload) {
      payload = await getStockAnalysisPayload(
        job.symbol,
        job.timeframe as Timeframe,
        job.mode === "simulated" ? "simulated" : "auto"
      );
      const snap = await saveResearchSnapshot({
        symbol: job.symbol,
        timeframe: job.timeframe,
        payload,
        fallbackUsed: payload.source === "simulated",
        fallbackReason: payload.source === "simulated" ? payload.sourceNote : null,
      });
      snapshotId = snap.id;
      if (!completedStages.includes("snapshot_captured")) {
        completedStages.push("snapshot_captured");
      }
      await updateQueuedJobState({
        jobId: job.job_id,
        userId: job.user_id,
        status: "RUNNING",
        snapshotId,
        completedStages,
      });
    }

    // 2. Execute coordinated 5-agent pipeline against shared snapshot
    const orchestrated = await runMultiAgentResearch({
      jobId: job.job_id,
      payload,
      includeFilings: job.include_filings === 1,
      question: job.question,
      onProgress: (ev) => {
        if (ev.status === "DONE" || ev.status === "FALLBACK") {
          const key = ev.agent.toLowerCase();
          if (!completedStages.includes(key)) {
            completedStages.push(key);
          }
        }
      },
    });

    const elapsedSec = Math.max(0.2, Number(((performance.now() - startMs) / 1000).toFixed(1)));
    const finalStatus: ResearchJobRecord["status"] =
      orchestrated.warnings.length > 0 || orchestrated.payload.source === "simulated"
        ? "PARTIAL"
        : "COMPLETED";

    const reportRecord: ResearchJobRecord = {
      id: job.job_id,
      symbol: orchestrated.payload.quote.symbol,
      companyName: orchestrated.payload.quote.name,
      periodDays: job.timeframe === "3M" ? 90 : job.timeframe === "ALL" ? 1825 : 365,
      timeframe: job.timeframe as Timeframe,
      status: finalStatus,
      citationsCount: orchestrated.payload.sourceDocuments?.length ?? 0,
      wallTimeSec: elapsedSec,
      dataAsOf: orchestrated.payload.dataQuality?.dataAsOf ?? new Date().toISOString().slice(0, 10),
      source: orchestrated.payload.source,
      includeFilings: job.include_filings === 1,
      createdAt: new Date().toISOString(),
    };

    // 3. Persist report, claim-level evidence explorer, prediction snapshot & telemetry
    await insertUserResearchJob({
      userId: job.user_id,
      job: reportRecord,
      report: orchestrated.payload,
      markdown: orchestrated.payload.markdown ?? null,
      sourceDocuments: orchestrated.payload.sourceDocuments ?? [],
      stageRuns: orchestrated.stageRuns,
      idempotencyKey: job.idempotency_key,
    });

    const claims = buildEvidenceClaims(job.job_id, orchestrated.payload);
    await Promise.all([
      saveEvidenceClaims(job.user_id, claims).catch(() => undefined),
      recordPredictionSnapshot({
        userId: job.user_id,
        jobId: job.job_id,
        symbol: orchestrated.payload.quote.symbol,
        baselinePrice: orchestrated.payload.quote.price,
        signalBias: orchestrated.payload.analysis.stance,
        compositeScore: orchestrated.payload.analysis.compositeScore,
        horizonDays: 20,
      }).catch(() => undefined),
      recordTelemetryRun({
        jobId: job.job_id,
        symbol: orchestrated.payload.quote.symbol,
        engine: orchestrated.engineUsed,
        model: orchestrated.telemetry.modelUsed,
        wallTimeMs: Math.round(performance.now() - startMs),
        inputTokens: orchestrated.telemetry.inputTokens,
        outputTokens: orchestrated.telemetry.outputTokens,
        estimatedCostUsd: estimateLlmCostUsd(
          orchestrated.engineUsed,
          orchestrated.telemetry.inputTokens,
          orchestrated.telemetry.outputTokens
        ),
        cacheHit: false,
        retriesUsed: orchestrated.telemetry.retriesUsed,
        llmCalls: orchestrated.telemetry.llmCalls,
        fallbackCalls: orchestrated.telemetry.fallbackCalls,
        status: finalStatus,
      }).catch(() => undefined),
    ]);

    if (!completedStages.includes("persisted")) completedStages.push("persisted");

    await updateQueuedJobState({
      jobId: job.job_id,
      userId: job.user_id,
      status: finalStatus,
      snapshotId,
      completedStages,
      completedAt: new Date().toISOString(),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Job execution failed";
    await updateQueuedJobState({
      jobId: job.job_id,
      userId: job.user_id,
      status: nextAttempts >= job.max_attempts ? "FAILED" : "RETRYING",
      completedStages,
      lastError: msg.slice(0, 300),
    });
  }

  return getQueuedJobForUser(params.userId, params.jobId);
}

function safeParseStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
