import { NextRequest, NextResponse } from "next/server";
import { getStockAnalysisPayload } from "@/lib/market-data/provider";
import type { ProviderMode, Timeframe } from "@/types/stock";

const VALID_TIMEFRAMES = new Set<Timeframe>(["1D", "1W", "1M", "3M", "1Y", "ALL"]);

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ symbol: string }> }
) {
  const { symbol } = await context.params;
  const tfParam = (request.nextUrl.searchParams.get("timeframe") ?? "3M").toUpperCase();
  const timeframe: Timeframe = VALID_TIMEFRAMES.has(tfParam as Timeframe)
    ? (tfParam as Timeframe)
    : "3M";
  const modeParam = request.nextUrl.searchParams.get("mode");
  const mode: ProviderMode = modeParam === "simulated" ? "simulated" : "auto";

  const payload = await getStockAnalysisPayload(symbol, timeframe, mode);
  return NextResponse.json(payload);
}
