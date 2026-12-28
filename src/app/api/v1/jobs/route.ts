import { NextRequest, NextResponse } from "next/server";
import { createApiErrorResponse } from "@/lib/api-error";
import { getAuthenticatedUser } from "@/lib/auth";
import { getUserProviderMode, listUserQueuedJobs } from "@/lib/db";
import { submitQueuedResearchJob } from "@/lib/job-queue";
import { verifySameOrigin } from "@/lib/security";
import { normalizeTickerSymbol, parseJsonBody } from "@/lib/validate";
import type { ProviderMode, Timeframe } from "@/types/stock";

const VALID_TF = new Set<Timeframe>(["3M", "1Y", "ALL"]);

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    });
  }
  const jobs = await listUserQueuedJobs(user.id, 40);
  return NextResponse.json({
    jobs: jobs.map((j) => ({
      jobId: j.job_id,
      symbol: j.symbol,
      timeframe: j.timeframe,
      question: j.question,
      status: j.status,
      snapshotId: j.snapshot_id,
      completedStages: JSON.parse(j.completed_stages_json || "[]"),
      attempts: j.attempts,
      maxAttempts: j.max_attempts,
      recoveryAttempts: j.recovery_attempts,
      lastError: j.last_error,
      createdAt: j.created_at,
      updatedAt: j.updated_at,
      completedAt: j.completed_at,
    })),
  });
}

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    });
  }

  const parsed = await parseJsonBody<{
    ticker?: string;
    symbol?: string;
    timeframe?: Timeframe;
    question?: string;
    includeFilings?: boolean;
    mode?: ProviderMode;
    idempotencyKey?: string;
  }>(request);
  if (!parsed.ok) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: parsed.error,
    });
  }

  const symbol = normalizeTickerSymbol(parsed.data.ticker ?? parsed.data.symbol);
  if (!symbol) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: "Valid ticker symbol is required.",
    });
  }

  const timeframe: Timeframe =
    parsed.data.timeframe && VALID_TF.has(parsed.data.timeframe)
      ? parsed.data.timeframe
      : "1Y";
  const mode: ProviderMode =
    parsed.data.mode === "simulated" || parsed.data.mode === "auto"
      ? parsed.data.mode
      : await getUserProviderMode(user.id);

  const idemKey =
    request.headers.get("idempotency-key")?.trim() ||
    parsed.data.idempotencyKey?.trim() ||
    null;

  const { job, deduplicated } = await submitQueuedResearchJob({
    userId: user.id,
    symbol,
    timeframe,
    question: parsed.data.question ?? null,
    includeFilings: parsed.data.includeFilings !== false,
    mode,
    idempotencyKey: idemKey,
  });

  return NextResponse.json(
    {
      jobId: job.job_id,
      status: job.status,
      deduplicated,
      symbol: job.symbol,
      timeframe: job.timeframe,
    },
    { status: 202 }
  );
}
