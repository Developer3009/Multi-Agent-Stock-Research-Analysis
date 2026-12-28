import { NextRequest, NextResponse } from "next/server";
import { createApiErrorResponse } from "@/lib/api-error";
import { getAuthenticatedUser } from "@/lib/auth";
import { runBacktest, type BacktestStrategyKey } from "@/lib/backtest";
import {
  getUserProviderMode,
  listUserBacktestRuns,
  saveBacktestRun,
} from "@/lib/db";
import { getStockAnalysisPayload } from "@/lib/market-data/provider";
import { verifySameOrigin } from "@/lib/security";
import { normalizeTickerSymbol, parseJsonBody } from "@/lib/validate";
import type { Timeframe } from "@/types/stock";

const VALID_STRATEGIES = new Set<BacktestStrategyKey>([
  "sma_crossover",
  "rsi_mean_reversion",
  "macd_crossover",
  "vwap_reversion",
  "breakout_20",
  "combined_trend_momentum",
]);

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    });
  }
  const runs = await listUserBacktestRuns(user.id, 25);
  return NextResponse.json({ runs });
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
    symbol?: string;
    strategy?: BacktestStrategyKey;
    timeframe?: Timeframe;
    initialCapital?: number;
    commissionBps?: number;
    slippageBps?: number;
  }>(request);
  if (!parsed.ok) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: parsed.error,
    });
  }

  const symbol = normalizeTickerSymbol(parsed.data.symbol);
  if (!symbol) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: "Valid ticker symbol is required.",
    });
  }

  const strategy: BacktestStrategyKey =
    parsed.data.strategy && VALID_STRATEGIES.has(parsed.data.strategy)
      ? parsed.data.strategy
      : "sma_crossover";
  const timeframe: Timeframe =
    parsed.data.timeframe === "ALL" || parsed.data.timeframe === "1Y"
      ? parsed.data.timeframe
      : "1Y";

  const mode = await getUserProviderMode(user.id);
  const payload = await getStockAnalysisPayload(symbol, timeframe, mode);

  try {
    const result = runBacktest(payload.bars, {
      symbol: payload.quote.symbol,
      strategy,
      initialCapital:
        typeof parsed.data.initialCapital === "number" && Number.isFinite(parsed.data.initialCapital)
          ? parsed.data.initialCapital
          : 100_000,
      commissionBps:
        typeof parsed.data.commissionBps === "number" && Number.isFinite(parsed.data.commissionBps)
          ? parsed.data.commissionBps
          : 10,
      slippageBps:
        typeof parsed.data.slippageBps === "number" && Number.isFinite(parsed.data.slippageBps)
          ? parsed.data.slippageBps
          : 5,
    });

    const id = await saveBacktestRun({
      userId: user.id,
      symbol: payload.quote.symbol,
      strategy,
      params: {
        timeframe,
        initialCapital: result.initialCapital,
        commissionBps: result.commissionBps,
        slippageBps: result.slippageBps,
      },
      metrics: {
        totalReturnPct: result.totalReturnPct,
        benchmarkReturnPct: result.benchmarkReturnPct,
        alphaPct: result.alphaPct,
        maxDrawdownPct: result.maxDrawdownPct,
        sharpeRatio: result.sharpeRatio,
        winRatePct: result.winRatePct,
        tradeCount: result.tradeCount,
      },
    });

    return NextResponse.json({ id, currency: payload.quote.currency, result });
  } catch (err) {
    return createApiErrorResponse({
      status: 422,
      code: "invalid_request",
      message: err instanceof Error ? err.message : "Backtest failed.",
    });
  }
}
