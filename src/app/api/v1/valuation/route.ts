import { NextRequest, NextResponse } from "next/server";
import { createApiErrorResponse } from "@/lib/api-error";
import { getAuthenticatedUser } from "@/lib/auth";
import { getUserProviderMode } from "@/lib/db";
import { getStockAnalysisPayload } from "@/lib/market-data/provider";
import {
  computeComparablesAnalysis,
  computeDcfSensitivity,
  computeDcfValuation,
  computeFinancialHealth,
  deriveDcfInputsFromPayload,
  deriveDefaultDcfAssumptions,
} from "@/lib/valuation";
import { normalizeTickerSymbol, parseJsonBody } from "@/lib/validate";
import { verifySameOrigin } from "@/lib/security";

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
    peers?: string[];
    forecastYears?: number;
    revenueOrFcfGrowthPct?: number;
    waccPct?: number;
    terminalGrowthPct?: number;
    fadeToTerminal?: boolean;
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

  const mode = await getUserProviderMode(user.id);
  const start = performance.now();

  try {
    const payload = await getStockAnalysisPayload(symbol, "1Y", mode);
    const inputs = deriveDcfInputsFromPayload(payload);
    if (!inputs) {
      return createApiErrorResponse({
        status: 422,
        code: "invalid_request",
        message: `Insufficient market cap / price inputs to build DCF for ${symbol}.`,
      });
    }

    const defaults = deriveDefaultDcfAssumptions(payload);
    const assumptions = {
      ...defaults,
      forecastYears:
        typeof parsed.data.forecastYears === "number"
          ? Math.round(parsed.data.forecastYears)
          : defaults.forecastYears,
      revenueOrFcfGrowthPct:
        typeof parsed.data.revenueOrFcfGrowthPct === "number"
          ? parsed.data.revenueOrFcfGrowthPct
          : defaults.revenueOrFcfGrowthPct,
      waccPct:
        typeof parsed.data.waccPct === "number"
          ? parsed.data.waccPct
          : defaults.waccPct,
      terminalGrowthPct:
        typeof parsed.data.terminalGrowthPct === "number"
          ? parsed.data.terminalGrowthPct
          : defaults.terminalGrowthPct,
      fadeToTerminal:
        typeof parsed.data.fadeToTerminal === "boolean"
          ? parsed.data.fadeToTerminal
          : defaults.fadeToTerminal,
    };

    const dcf = computeDcfValuation(inputs, assumptions);
    const sensitivity = computeDcfSensitivity(inputs, assumptions);
    const financialHealth = computeFinancialHealth(
      payload.fundamentals,
      payload.riskMetrics?.annualizedVolatilityPct ?? null,
      payload.riskMetrics?.maxDrawdownPct ?? null
    );

    const peerSymbols = Array.isArray(parsed.data.peers)
      ? Array.from(
          new Set(
            parsed.data.peers
              .map((p) => normalizeTickerSymbol(p))
              .filter((p): p is string => Boolean(p) && p !== symbol)
          )
        ).slice(0, 6)
      : [];

    let comparables = null;
    if (peerSymbols.length > 0) {
      const peerPayloads = await Promise.all(
        peerSymbols.map((sym) =>
          getStockAnalysisPayload(sym, "1Y", mode).catch(() => null)
        )
      );
      const snapshots = peerPayloads
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
        .map((p) => ({
          symbol: p.quote.symbol,
          currency: p.quote.currency,
          peRatio: p.fundamentals.peRatio,
          pbRatio: p.fundamentals.pbRatio ?? null,
          profitMarginPct: p.fundamentals.profitMarginPct,
          roePct: p.fundamentals.roePct ?? null,
          revenueGrowthPct: p.fundamentals.revenueGrowthPct,
        }));
      comparables = computeComparablesAnalysis(symbol, payload.quote.currency, snapshots);
    }

    const durMs = Math.round(performance.now() - start);
    const res = NextResponse.json({
      symbol,
      currency: payload.quote.currency,
      dcf,
      sensitivity,
      financialHealth,
      comparables,
    });
    res.headers.set("Server-Timing", `valuation;dur=${durMs}`);
    res.headers.set("X-Response-Time-Ms", String(durMs));
    return res;
  } catch (err) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: err instanceof Error ? err.message : "DCF calculation failed.",
    });
  }
}
