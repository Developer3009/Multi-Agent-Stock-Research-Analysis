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

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const rl = await checkRateLimit({
    key: `stocks:compare:${user.id}:${getClientIp(request)}`,
    limit: 30,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return createRateLimitErrorResponse(rl);
  }

  const rawTf = request.nextUrl.searchParams.get("timeframe");
  const normalizedTf = (rawTf ?? "1Y").trim().toUpperCase();
  if (rawTf !== null && !VALID_TIMEFRAMES.has(normalizedTf as Timeframe)) {
    return NextResponse.json(
      { error: "Invalid timeframe. Expected one of: 1D, 1W, 1M, 3M, 1Y, ALL." },
      { status: 400 }
    );
  }
  const timeframe: Timeframe = VALID_TIMEFRAMES.has(normalizedTf as Timeframe)
    ? (normalizedTf as Timeframe)
    : "1Y";

  const symbolsParam =
    request.nextUrl.searchParams.get("symbols") ?? "MSFT,AAPL,GOOGL";
  const modeParam = request.nextUrl.searchParams.get("mode");
  const mode: ProviderMode = modeParam === "simulated" ? "simulated" : "auto";

  const symbols = Array.from(
    new Set(
      symbolsParam
        .split(",")
        .map((s) => s.trim().toUpperCase().replace(/[^A-Z0-9.&-]/g, ""))
        .filter(Boolean)
    )
  ).slice(0, 5);

  const payloads = await Promise.all(
    symbols.map((sym) => getStockAnalysisPayload(sym, timeframe, mode))
  );

  return applyRateLimitHeaders(NextResponse.json({ peers: payloads }), rl);
}
