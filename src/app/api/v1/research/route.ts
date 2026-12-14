import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { runMultiAgentResearch } from "@/lib/agents/orchestrator";
import { createApiErrorResponse } from "@/lib/api-error";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  countTodayUserResearchJobs,
  getResearchJobByIdempotencyKey,
  getUserProviderMode,
  insertUserResearchJob,
} from "@/lib/db";
import { getStockAnalysisPayload } from "@/lib/market-data/provider";
import { acquireIdempotencyLock } from "@/lib/redis";
import type {
  ProviderMode,
  ResearchJobRecord,
  Timeframe,
} from "@/types/stock";

const VALID_TIMEFRAMES = new Set<Timeframe>(["3M", "1Y", "ALL"]);
const DAILY_QUOTA_LIMIT = Number(
  process.env.MAX_REPORTS_PER_USER_PER_DAY || "3"
);

export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Please sign in to run and save stock research.",
    });
  }

  let body: {
    ticker?: string;
    periodDays?: number;
    period_days?: number;
    timeframe?: Timeframe;
    includeFilings?: boolean;
    include_news?: boolean;
    mode?: ProviderMode | "live" | "demo";
    idempotencyKey?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: "Invalid JSON payload.",
    });
  }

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
      return NextResponse.json({
        job: existing.job,
        report: existing.report,
        markdown: existing.markdown,
        sourceDocuments: existing.sourceDocuments,
        stageRuns: existing.stageRuns,
        dailyQuotaUsed: await countTodayUserResearchJobs(user.id),
        dailyQuotaLimit: DAILY_QUOTA_LIMIT,
        idempotentReplay: true,
      });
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

  const rawTicker = body.ticker?.trim().toUpperCase() || "";
  if (!/^[A-Z0-9.-]{1,10}$/.test(rawTicker)) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: "Ticker must be 1–10 alphanumeric characters (e.g. MSFT).",
    });
  }

  const usedToday = await countTodayUserResearchJobs(user.id);
  if (usedToday >= DAILY_QUOTA_LIMIT) {
    return createApiErrorResponse({
      status: 429,
      code: "daily_quota_exceeded",
      message: `Daily research quota (${DAILY_QUOTA_LIMIT} runs/day) reached. Clear cache in Settings or reopen saved reports from History.`,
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
  const rawReport = await getStockAnalysisPayload(rawTicker, timeframe, mode);
  const orchestrated = await runMultiAgentResearch({
    jobId,
    payload: rawReport,
    includeFilings,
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

  return NextResponse.json(
    {
      job,
      report,
      markdown: report.markdown ?? null,
      sourceDocuments: sourceDocs,
      stageRuns,
      dailyQuotaUsed: usedToday + 1,
      dailyQuotaLimit: DAILY_QUOTA_LIMIT,
      idempotentReplay: false,
    },
    { status: 201 }
  );
}
