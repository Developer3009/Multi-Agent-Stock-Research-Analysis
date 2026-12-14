import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { getStockAnalysisPayload } from "@/lib/market-data/provider";
import {
  applyRateLimitHeaders,
  checkRateLimit,
  createRateLimitErrorResponse,
  getClientIp,
} from "@/lib/rate-limit";
import type { ProviderMode, Timeframe } from "@/types/stock";

const VALID_TIMEFRAMES = new Set<Timeframe>(["1D", "1W", "1M", "3M", "1Y", "ALL"]);

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ symbol: string }> }
) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const rl = await checkRateLimit({
    key: `stocks:detail:${user.id}:${getClientIp(request)}`,
    limit: 60,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return createRateLimitErrorResponse(rl);
  }

  const { symbol } = await context.params;
  const tfParam = (request.nextUrl.searchParams.get("timeframe") ?? "3M").toUpperCase();
  const timeframe: Timeframe = VALID_TIMEFRAMES.has(tfParam as Timeframe)
    ? (tfParam as Timeframe)
    : "3M";
  const modeParam = request.nextUrl.searchParams.get("mode");
  const mode: ProviderMode = modeParam === "simulated" ? "simulated" : "auto";

  const payload = await getStockAnalysisPayload(symbol, timeframe, mode);
  return applyRateLimitHeaders(NextResponse.json(payload), rl);
}
