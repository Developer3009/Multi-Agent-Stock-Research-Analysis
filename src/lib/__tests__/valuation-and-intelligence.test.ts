import { describe, expect, it } from "vitest";
import {
  detectAnomalies,
  diffResearchReports,
  evaluatePredictionOutcome,
  runScenarioSimulation,
  summarizePredictionEvaluations,
} from "@/lib/intelligence";
import {
  computeCagr,
  computeComparablesAnalysis,
  computeDcfSensitivity,
  computeDcfValuation,
  computeFinancialHealth,
} from "@/lib/valuation";
import {
  assertFiniteJson,
  filterNewsByDateWindow,
  scrubSensitiveText,
  tagNewsEvent,
  validateOhlcvRows,
} from "@/lib/validation";
import {
  buildSimulatedNews,
  buildSimulatedQuote,
  generateSimulatedBars,
  getSeedProfile,
} from "@/lib/market-data/mock-data";
import { computeIndicators, computeRiskMetrics, summarizeTechnicals } from "@/lib/indicators";
import { buildQuantAnalysis, scoreFundamentals, summarizeSentiment } from "@/lib/analysis";
import type { OHLCVBar, StockDetailPayload } from "@/types/stock";

function makeSamplePayload(symbol = "MSFT"): StockDetailPayload {
  const seed = getSeedProfile(symbol);
  const bars = generateSimulatedBars(seed.symbol, "1Y");
  const indicators = computeIndicators(bars);
  const technicalSummary = summarizeTechnicals(bars, indicators);
  const riskMetrics = computeRiskMetrics(bars, "1Y");
  const quote = buildSimulatedQuote(seed, bars);
  const news = buildSimulatedNews(seed);
  const sentimentSummary = summarizeSentiment(news);
  const fundamentalScorecard = scoreFundamentals(quote, seed.fundamentals);
  const analysis = buildQuantAnalysis({
    quote,
    fundamentals: seed.fundamentals,
    technicalSummary,
    sentimentSummary,
    fundamentalScorecard,
  });
  return {
    quote,
    fundamentals: seed.fundamentals,
    bars,
    news,
    indicators,
    technicalSummary,
    riskMetrics,
    sentimentSummary,
    fundamentalScorecard,
    analysis,
    source: "simulated",
    sourceNote: "test",
  };
}

describe("Valuation Suite (DCF, Sensitivity, Comparables, Health, CAGR)", () => {
  it("computes flat perpetuity DCF accurately and enforces guards", () => {
    const res = computeDcfValuation(
      {
        symbol: "ACME",
        currency: "USD",
        currentPrice: 100,
        baseFreeCashFlow: 1000,
        sharesOutstanding: 100,
        totalDebt: 0,
        cashAndEquivalents: 0,
      },
      {
        currency: "USD",
        forecastYears: 5,
        revenueOrFcfGrowthPct: 0,
        waccPct: 10,
        terminalGrowthPct: 0,
      }
    );
    expect(res.enterpriseValue).toBeCloseTo(10000, 1);
    expect(res.impliedPricePerShare).toBeCloseTo(100, 1);

    // Terminal growth >= WACC rejected
    expect(() =>
      computeDcfValuation(
        { symbol: "ACME", currency: "USD", currentPrice: 100, baseFreeCashFlow: 1000, sharesOutstanding: 100 },
        { currency: "USD", forecastYears: 5, revenueOrFcfGrowthPct: 5, waccPct: 6, terminalGrowthPct: 6 }
      )
    ).toThrow(/strictly less than WACC/i);

    // Currency mismatch rejected
    expect(() =>
      computeDcfValuation(
        { symbol: "ACME", currency: "INR", currentPrice: 100, baseFreeCashFlow: 1000, sharesOutstanding: 100 },
        { currency: "USD", forecastYears: 5, revenueOrFcfGrowthPct: 5, waccPct: 10, terminalGrowthPct: 3 }
      )
    ).toThrow(/Currency mismatch/i);
  });

  it("produces sensitivity matrix masking invalid WACC <= g cells", () => {
    const grid = computeDcfSensitivity(
      { symbol: "ACME", currency: "USD", currentPrice: 50, baseFreeCashFlow: 500, sharesOutstanding: 100 },
      { currency: "USD", forecastYears: 5, revenueOrFcfGrowthPct: 5, waccPct: 8, terminalGrowthPct: 7.5 },
      [-1, 0, 1],
      [0, 1]
    );
    expect(grid.cells[0][0].impliedPrice).toBeNull();
    expect(grid.cells[2][0].impliedPrice).not.toBeNull();
  });

  it("filters mismatched currencies and IQR outliers in peer comparables", () => {
    const comps = computeComparablesAnalysis("MSFT", "USD", [
      { symbol: "AAPL", currency: "USD", peRatio: 28, pbRatio: 30, profitMarginPct: 25, roePct: 40, revenueGrowthPct: 8 },
      { symbol: "GOOGL", currency: "USD", peRatio: 24, pbRatio: 7, profitMarginPct: 26, roePct: 28, revenueGrowthPct: 12 },
      { symbol: "ORCL", currency: "USD", peRatio: 26, pbRatio: 15, profitMarginPct: 22, roePct: 30, revenueGrowthPct: 9 },
      { symbol: "EXTREME", currency: "USD", peRatio: 400, pbRatio: 12, profitMarginPct: 20, roePct: 10, revenueGrowthPct: 5 },
      { symbol: "TCS.NS", currency: "INR", peRatio: 30, pbRatio: 12, profitMarginPct: 19, roePct: 45, revenueGrowthPct: 7 },
    ]);
    expect(comps.excludedPeers).toHaveLength(1);
    expect(comps.excludedPeers[0].symbol).toBe("TCS.NS");
    const pe = comps.distributions.find((d) => d.metric === "P/E Ratio")!;
    expect(pe.excludedOutliers).toContain("EXTREME");
    expect(pe.meanExcludingOutliers).toBeCloseTo(26, 1);
  });

  it("scores 5D financial health and computes CAGR safely", () => {
    const payload = makeSamplePayload("MSFT");
    const health = computeFinancialHealth(payload.fundamentals, 20, -15);
    expect(health.dimensions).toHaveLength(5);
    expect(health.overallScore).toBeGreaterThan(0);
    expect(health.overallScore).toBeLessThanOrEqual(100);
    expect(computeCagr(100, 121, 2)).toBeCloseTo(10, 2);
    expect(computeCagr(0, 121, 2)).toBeNull();
  });
});

describe("Intelligence Layer (Anomalies, Scenario, Accountability, Diff)", () => {
  it("detects injected return spike and volume surge anomalies via Z-score", () => {
    const bars: OHLCVBar[] = [];
    let price = 100;
    for (let i = 0; i < 80; i += 1) {
      const date = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
      const isSpike = i === 75;
      const move = isSpike ? 0.18 : i % 2 === 0 ? 0.004 : -0.003;
      price = price * (1 + move);
      bars.push({
        time: date,
        open: price * 0.998,
        high: price * 1.005,
        low: price * 0.995,
        close: price,
        volume: isSpike ? 10_000_000 : 1_000_000 + (i % 5) * 10_000,
      });
    }
    const anomalies = detectAnomalies(bars, []);
    expect(anomalies.some((a) => a.metric === "daily_return")).toBe(true);
    expect(anomalies.some((a) => a.metric === "volume_surge")).toBe(true);
  });

  it("simulates isolated stress scenarios and summarizes prediction hit rates", () => {
    const stress = runScenarioSimulation({
      symbol: "MSFT",
      currentPrice: 400,
      peRatio: 30,
      profitMarginPct: 35,
      debtToEquity: 0.4,
      beta: 1.1,
      revenueDeltaPct: -15,
      operatingCostDeltaPct: 8,
      interestRateDeltaBps: 150,
      debtDeltaPct: 20,
      marketDrawdownPct: -20,
    });
    expect(stress.combinedIllustrativeImpactPct).toBeLessThan(0);
    expect(stress.illustrativeStressedPrice).toBeLessThan(400);

    const bullHit = evaluatePredictionOutcome("Bullish", 100, 110);
    const bearMiss = evaluatePredictionOutcome("Bearish", 100, 105);
    const neutral = evaluatePredictionOutcome("Neutral", 100, 102);
    expect(bullHit.directionalHit).toBe(true);
    expect(bearMiss.directionalHit).toBe(false);
    expect(neutral.directionalHit).toBeNull();

    const summary = summarizePredictionEvaluations([
      {
        id: "p1",
        symbol: "MSFT",
        baseline_price: 100,
        signal_bias: "Bullish",
        composite_score: 72,
        horizon_days: 20,
        created_at: "2026-01-01",
        evaluated_at: "2026-01-25",
        actual_price: 110,
        actual_return_pct: 10,
        directional_hit: 1,
      },
      {
        id: "p2",
        symbol: "AAPL",
        baseline_price: 100,
        signal_bias: "Bearish",
        composite_score: 30,
        horizon_days: 20,
        created_at: "2026-01-01",
        evaluated_at: "2026-01-25",
        actual_price: 105,
        actual_return_pct: 5,
        directional_hit: 0,
      },
    ]);
    expect(summary.hitRatePct).toBe(50);
    expect(summary.avgReturnPct).toBe(7.5);
  });

  it("diffs two historical reports for the same ticker", () => {
    const older = makeSamplePayload("MSFT");
    const newer: StockDetailPayload = {
      ...older,
      quote: { ...older.quote, price: older.quote.price + 12.5 },
      analysis: {
        ...older.analysis,
        compositeScore: older.analysis.compositeScore + 5,
        stance: "Strong Bullish",
      },
      dataQuality: {
        validBars: 200,
        duplicateDatesRemoved: 0,
        invalidBarsDropped: 0,
        staleData: false,
        dataAsOf: "2026-12-28",
        secFactsAvailable: true,
        warnings: ["New warning"],
      },
    };
    const diff = diffResearchReports(older, newer);
    expect(diff.priceDelta).toBeCloseTo(12.5, 2);
    expect(diff.compositeScoreDelta).toBe(5);
    expect(diff.newWarnings).toContain("New warning");
  });
});

describe("Validation, News Filtering, Event Tagging & Secret Scrubbing", () => {
  it("validates OHLCV rows, filters dates inclusively, tags events, and scrubs keys", () => {
    const val = validateOhlcvRows([
      { time: "2026-10-01", open: 100, high: 95, low: 105, close: 102, volume: -5 },
      { time: "2026-10-01", open: 100, high: 105, low: 95, close: 102, volume: 10 },
      { time: "2026-10-02", open: Number.POSITIVE_INFINITY, high: 105, low: 95, close: 102, volume: 10 },
    ]);
    expect(val.validCount).toBe(1);
    expect(val.duplicateDatesRemoved).toBe(1);
    expect(val.rejectedCount).toBe(1);
    expect(val.inconsistentOhlcCount).toBe(1);
    expect(val.negativeVolumeCount).toBe(1);
    expect(val.validBars[0].volume).toBe(0);

    const news = [
      { id: "1", title: "Q3 earnings beat estimates", publisher: "R", publishedAt: "2026-10-15T23:55:00Z", url: "https://e", sentiment: "positive" as const, sentimentScore: 0.7 },
      { id: "2", title: "Board approves demerger", publisher: "R", publishedAt: "2026-10-16T00:01:00Z", url: "https://e", sentiment: "neutral" as const, sentimentScore: 0 },
    ];
    expect(filterNewsByDateWindow(news, { startDate: "2026-10-15", endDate: "2026-10-15" })).toHaveLength(1);
    expect(tagNewsEvent(news[0].title)).toBe("earnings");
    expect(tagNewsEvent(news[1].title)).toBe("acquisition");
    expect(tagNewsEvent("SEC opens probe into disclosures")).toBe("regulatory");

    expect(() => assertFiniteJson({ bad: Number.NaN })).toThrow();
    expect(scrubSensitiveText("Authorization: Bearer abcDEF123456")).not.toContain("abcDEF123456");
    expect(scrubSensitiveText("key=nvapi-1234567890abcdef")).not.toContain("nvapi-1234567890abcdef");
  });
});
