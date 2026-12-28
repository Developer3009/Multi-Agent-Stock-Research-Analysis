import { NextRequest, NextResponse } from "next/server";
import { createApiErrorResponse } from "@/lib/api-error";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  getUserProviderMode,
  getUserResearchJobWithReport,
  listUserPredictions,
  listUserScenarios,
  saveScenarioSimulation,
  updatePredictionEvaluation,
} from "@/lib/db";
import {
  detectAnomalies,
  diffResearchReports,
  evaluatePredictionOutcome,
  runScenarioSimulation,
  summarizePredictionEvaluations,
} from "@/lib/intelligence";
import { getStockAnalysisPayload } from "@/lib/market-data/provider";
import { verifySameOrigin } from "@/lib/security";
import { normalizeTickerSymbol, parseJsonBody } from "@/lib/validate";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    });
  }

  const start = performance.now();
  const compareParam = request.nextUrl.searchParams.get("compare")?.trim();
  if (compareParam) {
    const [olderId, newerId] = compareParam.split(",").map((s) => s.trim());
    if (!olderId || !newerId) {
      return createApiErrorResponse({
        status: 400,
        code: "invalid_request",
        message: "Provide two report job IDs as ?compare=olderJobId,newerJobId.",
      });
    }
    const [older, newer] = await Promise.all([
      getUserResearchJobWithReport(user.id, olderId),
      getUserResearchJobWithReport(user.id, newerId),
    ]);
    if (!older?.report || !newer?.report) {
      return createApiErrorResponse({
        status: 404,
        code: "not_found",
        message: "One or both reports were not found.",
      });
    }
    return NextResponse.json({
      diff: diffResearchReports(older.report, newer.report),
    });
  }

  const symbolParam = normalizeTickerSymbol(
    request.nextUrl.searchParams.get("symbol")
  );
  const mode = await getUserProviderMode(user.id);

  const [predictions, scenarios, anomalies] = await Promise.all([
    listUserPredictions(user.id, 100),
    listUserScenarios(user.id, 20),
    symbolParam
      ? getStockAnalysisPayload(symbolParam, "1Y", mode)
          .then((p) => detectAnomalies(p.bars, p.news))
          .catch(() => [])
      : Promise.resolve([]),
  ]);

  const evaluationSummary = summarizePredictionEvaluations(predictions);
  const durMs = Math.round(performance.now() - start);
  const res = NextResponse.json({
    predictions,
    evaluationSummary,
    scenarios: scenarios.map((s) => ({
      id: s.id,
      symbol: s.symbol,
      inputs: JSON.parse(s.inputs_json),
      result: JSON.parse(s.result_json),
      createdAt: s.created_at,
    })),
    anomalies,
  });
  res.headers.set("Server-Timing", `intelligence;dur=${durMs}`);
  res.headers.set("X-Response-Time-Ms", String(durMs));
  return res;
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
    action?: "simulate_scenario" | "evaluate_predictions";
    symbol?: string;
    revenueDeltaPct?: number;
    operatingCostDeltaPct?: number;
    interestRateDeltaBps?: number;
    debtDeltaPct?: number;
    marketDrawdownPct?: number;
  }>(request);
  if (!parsed.ok) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: parsed.error,
    });
  }

  const mode = await getUserProviderMode(user.id);

  if (parsed.data.action === "evaluate_predictions") {
    const rows = await listUserPredictions(user.id, 100);
    const pending = rows.filter((r) => r.evaluated_at === null);
    let updatedCount = 0;

    // Group by symbol to minimize upstream fetches
    const uniqueSymbols = Array.from(new Set(pending.map((r) => r.symbol))).slice(0, 15);
    const priceMap = new Map<string, number>();
    await Promise.all(
      uniqueSymbols.map(async (sym) => {
        const p = await getStockAnalysisPayload(sym, "3M", mode).catch(() => null);
        if (p) priceMap.set(sym, p.quote.price);
      })
    );

    for (const row of pending) {
      const actualPrice = priceMap.get(row.symbol);
      if (actualPrice === undefined) continue;
      const { actualReturnPct, directionalHit } = evaluatePredictionOutcome(
        row.signal_bias,
        row.baseline_price,
        actualPrice
      );
      const ok = await updatePredictionEvaluation({
        id: row.id,
        userId: user.id,
        actualPrice,
        actualReturnPct,
        directionalHit,
      });
      if (ok) updatedCount += 1;
    }

    const refreshed = await listUserPredictions(user.id, 100);
    return NextResponse.json({
      updatedCount,
      predictions: refreshed,
      evaluationSummary: summarizePredictionEvaluations(refreshed),
    });
  }

  // Default action: run isolated what-if scenario stress test
  const symbol = normalizeTickerSymbol(parsed.data.symbol);
  if (!symbol) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: "Valid ticker symbol is required.",
    });
  }

  const payload = await getStockAnalysisPayload(symbol, "1Y", mode);
  const clampNum = (v: unknown, min: number, max: number, def: number) =>
    typeof v === "number" && Number.isFinite(v)
      ? Math.max(min, Math.min(max, v))
      : def;

  const scenarioInput = {
    symbol: payload.quote.symbol,
    currentPrice: payload.quote.price,
    peRatio: payload.fundamentals.peRatio,
    profitMarginPct: payload.fundamentals.profitMarginPct,
    debtToEquity: payload.fundamentals.debtToEquity,
    beta: payload.fundamentals.beta,
    revenueDeltaPct: clampNum(parsed.data.revenueDeltaPct, -50, 50, -10),
    operatingCostDeltaPct: clampNum(parsed.data.operatingCostDeltaPct, -30, 50, 5),
    interestRateDeltaBps: clampNum(parsed.data.interestRateDeltaBps, -300, 500, 100),
    debtDeltaPct: clampNum(parsed.data.debtDeltaPct, -50, 100, 10),
    marketDrawdownPct: clampNum(parsed.data.marketDrawdownPct, -50, 30, -15),
  };

  const result = runScenarioSimulation(scenarioInput);
  const id = await saveScenarioSimulation({
    userId: user.id,
    symbol: payload.quote.symbol,
    inputs: scenarioInput as unknown as Record<string, unknown>,
    result: result as unknown as Record<string, unknown>,
  });

  return NextResponse.json({ id, scenario: result }, { status: 201 });
}
