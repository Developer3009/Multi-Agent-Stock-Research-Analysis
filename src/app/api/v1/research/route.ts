import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  runMultiAgentResearch,
  type AgentProgressEvent,
} from "@/lib/agents/orchestrator";
import { createApiErrorResponse } from "@/lib/api-error";
import { getAuthenticatedUser, recordSecurityAudit } from "@/lib/auth";
import {
  countTodayUserResearchJobs,
  createQueuedJob,
  getResearchJobByIdempotencyKey,
  getUserProviderMode,
  insertUserResearchJob,
  recordPredictionSnapshot,
  recordTelemetryRun,
  saveEvidenceClaims,
  saveResearchSnapshot,
  updateQueuedJobState,
} from "@/lib/db";
import { buildEvidenceClaims } from "@/lib/evidence-explorer";
import { getStockAnalysisPayload } from "@/lib/market-data/provider";
import {
  applyRateLimitHeaders,
  checkRateLimit,
  createRateLimitErrorResponse,
  getClientIp,
} from "@/lib/rate-limit";
import { acquireIdempotencyLock } from "@/lib/redis";
import { verifySameOrigin } from "@/lib/security";
import { estimateLlmCostUsd } from "@/lib/telemetry";
import {
  normalizeTickerSymbol,
  parseJsonBody,
  resolveUserDailyQuotaLimit,
} from "@/lib/validate";
import type {
  ProviderMode,
  ResearchJobRecord,
  Timeframe,
} from "@/types/stock";

const VALID_TIMEFRAMES = new Set<Timeframe>(["3M", "1Y", "ALL"]);

function formatSseFrame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Please sign in to run and save stock research.",
    });
  }

  const rl = await checkRateLimit({
    key: `research:burst:${user.id}:${getClientIp(request)}`,
    limit: 12,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return createRateLimitErrorResponse(
      rl,
      "Too many concurrent research requests. Please wait a minute."
    );
  }

  const dailyQuotaLimit = resolveUserDailyQuotaLimit(user.role);

  const parsedBody = await parseJsonBody<{
    ticker?: string;
    periodDays?: number;
    period_days?: number;
    timeframe?: Timeframe;
    includeFilings?: boolean;
    include_news?: boolean;
    mode?: ProviderMode | "live" | "demo";
    idempotencyKey?: string;
    question?: string;
  }>(request);
  if (!parsedBody.ok) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: parsedBody.error,
    });
  }
  const body = parsedBody.data;

  const wantsStream =
    request.nextUrl.searchParams.get("stream") === "1" ||
    request.headers.get("accept")?.includes("text/event-stream");

  const headerIdemKey = request.headers.get("idempotency-key")?.trim();
  const idempotencyKey =
    headerIdemKey || body.idempotencyKey?.trim() || null;

  if (idempotencyKey) {
    if (idempotencyKey.length > 128) {
      return createApiErrorResponse({
        status: 400,
        code: "invalid_request",
        message: "Idempotency key must be 128 characters or fewer.",
      });
    }
    const existing = await getResearchJobByIdempotencyKey(
      user.id,
      idempotencyKey
    );
    if (existing && existing.report) {
      const replayPayload = {
        job: existing.job,
        report: existing.report,
        markdown: existing.markdown,
        sourceDocuments: existing.sourceDocuments,
        stageRuns: existing.stageRuns,
        dailyQuotaUsed: await countTodayUserResearchJobs(user.id),
        dailyQuotaLimit,
        idempotentReplay: true,
      };
      if (wantsStream) {
        return new NextResponse(formatSseFrame("complete", replayPayload), {
          headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
          },
        });
      }
      return applyRateLimitHeaders(NextResponse.json(replayPayload), rl);
    }
    const locked = await acquireIdempotencyLock(user.id, idempotencyKey, 60);
    if (!locked) {
      return createApiErrorResponse({
        status: 409,
        code: "conflict",
        message: "A research request with this idempotency key is already running.",
      });
    }
  }

  const rawTicker = normalizeTickerSymbol(body.ticker);
  if (!rawTicker) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: "Ticker must be 1–10 alphanumeric characters (e.g. MSFT).",
    });
  }

  const usedToday = await countTodayUserResearchJobs(user.id);
  if (user.role !== "admin" && usedToday >= dailyQuotaLimit) {
    return createApiErrorResponse({
      status: 429,
      code: "daily_quota_exceeded",
      message: `Daily research quota (${dailyQuotaLimit} runs/day) reached. Reopen saved reports from History or try again tomorrow.`,
    });
  }

  const requestedDays =
    typeof body.period_days === "number"
      ? body.period_days
      : body.periodDays;

  if (
    requestedDays !== undefined &&
    (!Number.isFinite(requestedDays) || requestedDays < 90 || requestedDays > 1825)
  ) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: "period_days must be between 90 and 1825.",
    });
  }

  const timeframe: Timeframe =
    body.timeframe && VALID_TIMEFRAMES.has(body.timeframe)
      ? body.timeframe
      : requestedDays && requestedDays <= 120
        ? "3M"
        : requestedDays && requestedDays >= 1000
          ? "ALL"
          : "1Y";

  const periodDays =
    typeof requestedDays === "number"
      ? Math.round(requestedDays)
      : timeframe === "3M"
        ? 90
        : timeframe === "ALL"
          ? 1825
          : 365;

  const includeFilings =
    body.includeFilings !== false && body.include_news !== false;

  const mode: ProviderMode =
    body.mode === "simulated" || body.mode === "demo"
      ? "simulated"
      : body.mode === "auto" || body.mode === "live"
        ? "auto"
        : await getUserProviderMode(user.id);

  const startMs = performance.now();
  const jobId = `job_${crypto.randomBytes(4).toString("hex")}`;

  const finalizeAndPersist = async (
    onProgress?: (ev: AgentProgressEvent) => void
  ) => {
    const rawReport = await getStockAnalysisPayload(rawTicker, timeframe, mode);
    onProgress?.({
      stage: "supervisor",
      agent: "MARKET_DATA",
      status: "DONE",
      detail: `${rawReport.bars.length} ${rawReport.source} bars (${
        rawReport.fundamentals.cik
          ? `CIK ${rawReport.fundamentals.cik}`
          : "EDGAR-ready"
      })`,
      timestamp: new Date().toISOString(),
    });

    const orchestrated = await runMultiAgentResearch({
      jobId,
      payload: rawReport,
      includeFilings,
      question: typeof body.question === "string" ? body.question : null,
      onProgress,
    });
    const report = orchestrated.payload;
    const stageRuns = orchestrated.stageRuns;

    const completedAt = new Date().toISOString();
    const elapsed = Math.max(
      0.4,
      Number(((performance.now() - startMs) / 1000).toFixed(1))
    );

    const sourceDocs = report.sourceDocuments ?? [];
    const hasWarnings = orchestrated.warnings.length > 0;
    const status: ResearchJobRecord["status"] =
      !includeFilings || hasWarnings || report.source === "simulated"
        ? "PARTIAL"
        : "COMPLETED";

    const job: ResearchJobRecord = {
      id: jobId,
      symbol: report.quote.symbol,
      companyName: report.quote.name,
      periodDays,
      timeframe,
      status,
      citationsCount: sourceDocs.length || 1 + report.news.length,
      wallTimeSec: elapsed,
      dataAsOf: `${report.dataQuality?.dataAsOf ?? new Date().toISOString().slice(0, 10)} EOD`,
      source: report.source,
      includeFilings,
      createdAt: completedAt,
    };

    await insertUserResearchJob({
      userId: user.id,
      job,
      report,
      markdown: report.markdown ?? null,
      sourceDocuments: sourceDocs,
      stageRuns,
      idempotencyKey,
    });

    // Record accountability snapshot, shared data snapshot, claim audit, queue mirror & telemetry
    const claims = buildEvidenceClaims(jobId, report);
    await Promise.all([
      saveResearchSnapshot({
        symbol: report.quote.symbol,
        timeframe,
        payload: report,
        fallbackUsed: report.source === "simulated",
        fallbackReason: report.source === "simulated" ? report.sourceNote : null,
      })
        .then(async (snap) => {
          await createQueuedJob({
            jobId,
            userId: user.id,
            symbol: report.quote.symbol,
            timeframe,
            question: body.question?.trim() || null,
            includeFilings,
            mode,
            idempotencyKey,
            maxAttempts: 3,
          }).catch(() => undefined);
          await updateQueuedJobState({
            jobId,
            userId: user.id,
            status,
            snapshotId: snap.id,
            completedStages: [
              "snapshot_captured",
              ...stageRuns.map((st) => st.agentName.toLowerCase()),
              "persisted",
            ],
            attempts: 1,
            completedAt,
          }).catch(() => undefined);
        })
        .catch(() => undefined),
      saveEvidenceClaims(user.id, claims).catch(() => undefined),
      recordPredictionSnapshot({
        userId: user.id,
        jobId,
        symbol: report.quote.symbol,
        baselinePrice: report.quote.price,
        signalBias: report.analysis.stance,
        compositeScore: report.analysis.compositeScore,
        horizonDays: 20,
      }).catch(() => undefined),
      recordTelemetryRun({
        jobId,
        symbol: report.quote.symbol,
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
        cacheHit: orchestrated.telemetry.cacheHit,
        retriesUsed: orchestrated.telemetry.retriesUsed,
        llmCalls: orchestrated.telemetry.llmCalls,
        fallbackCalls: orchestrated.telemetry.fallbackCalls,
        status,
      }).catch(() => undefined),
    ]);

    await recordSecurityAudit({
      request,
      userId: user.id,
      action: "RESEARCH_EXECUTED",
      status: "SUCCESS",
      details: {
        jobId,
        symbol: report.quote.symbol,
        engine: report.analysis.engine,
        streamed: Boolean(wantsStream),
      },
    });

    return {
      job,
      report,
      markdown: report.markdown ?? null,
      sourceDocuments: sourceDocs,
      stageRuns,
      dailyQuotaUsed: usedToday + 1,
      dailyQuotaLimit,
      idempotentReplay: false,
    };
  };

  if (wantsStream) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          controller.enqueue(encoder.encode(formatSseFrame(event, data)));
        };
        try {
          send("progress", {
            stage: "supervisor",
            agent: "MARKET_DATA",
            status: "START",
            detail: `Fetching ${rawTicker} bars & SEC EDGAR filings`,
            timestamp: new Date().toISOString(),
          });
          const result = await finalizeAndPersist((ev) => {
            send("progress", ev);
          });
          send("complete", result);
        } catch (err) {
          send("error", {
            error: {
              code: "research_failed",
              message:
                err instanceof Error ? err.message : "Research pipeline failed.",
            },
          });
        } finally {
          controller.close();
        }
      },
    });

    const sseRes = new NextResponse(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
    return applyRateLimitHeaders(sseRes, rl);
  }

  const responsePayload = await finalizeAndPersist();
  const totalMs = Math.round(performance.now() - startMs);
  const res = NextResponse.json(responsePayload, { status: 201 });
  res.headers.set("Server-Timing", `research;dur=${totalMs}`);
  res.headers.set("X-Response-Time-Ms", String(totalMs));
  return applyRateLimitHeaders(res, rl);
}
