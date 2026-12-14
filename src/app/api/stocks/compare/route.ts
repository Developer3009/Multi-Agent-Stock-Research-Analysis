import { NextRequest, NextResponse } from "next/server";
import { getStockAnalysisPayload } from "@/lib/market-data/provider";
import type { ProviderMode, Timeframe } from "@/types/stock";

export async function GET(request: NextRequest) {
  const symbolsParam =
    request.nextUrl.searchParams.get("symbols") ?? "MSFT,AAPL,GOOGL";
  const timeframe = (
    request.nextUrl.searchParams.get("timeframe") ?? "1Y"
  ).toUpperCase() as Timeframe;
  const modeParam = request.nextUrl.searchParams.get("mode");
  const mode: ProviderMode = modeParam === "simulated" ? "simulated" : "auto";

  const symbols = Array.from(
    new Set(
      symbolsParam
        .split(",")
        .map((s) => s.trim().toUpperCase().replace(/[^A-Z0-9.-]/g, ""))
        .filter(Boolean)
    )
  ).slice(0, 5);

  const payloads = await Promise.all(
    symbols.map((sym) => getStockAnalysisPayload(sym, timeframe, mode))
  );

  return NextResponse.json({ peers: payloads });
}
