import { NextRequest, NextResponse } from "next/server";
import { createApiErrorResponse } from "@/lib/api-error";
import { getAuthenticatedUser } from "@/lib/auth";
import { getAdminOverviewStats, listRecentTelemetryRuns } from "@/lib/db";
import { runEvaluationHarness } from "@/lib/eval";
import { pingRedis } from "@/lib/redis";
import { summarizeTelemetryRuns } from "@/lib/telemetry";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    });
  }
  if (user.role !== "admin") {
    return createApiErrorResponse({
      status: 403,
      code: "forbidden",
      message: "Administrator role required.",
    });
  }

  const start = performance.now();
  const includeEval = request.nextUrl.searchParams.get("eval") === "1";

  const [stats, recentRuns, redisStatus, evaluation] = await Promise.all([
    getAdminOverviewStats(),
    listRecentTelemetryRuns(50),
    pingRedis(),
    includeEval ? runEvaluationHarness() : Promise.resolve(null),
  ]);

  const telemetrySummary = summarizeTelemetryRuns(recentRuns);
  const durMs = Math.round(performance.now() - start);
  const res = NextResponse.json({
    ...stats,
    redisStatus,
    telemetrySummary,
    recentRuns: recentRuns.slice(0, 15),
    evaluation,
  });
  res.headers.set("Server-Timing", `admin;dur=${durMs}`);
  res.headers.set("X-Response-Time-Ms", String(durMs));
  return res;
}
