import { describe, expect, it } from "vitest";
import {
  analyzeHeadlineSentiment,
  buildQuantAnalysis,
  scoreFundamentals,
  summarizeSentiment,
} from "@/lib/analysis";
import {
  computeBarVolumeRatio,
  detectTraderPatterns,
} from "@/components/GrowwStockPanels";
import {
  formatCurrency,
  formatMarketCap,
  formatSignedCurrency,
  normalizeCurrencyCode,
} from "@/lib/format";
import { getStockAnalysisPayload, searchStocks } from "@/lib/market-data/provider";
import { computePortfolioMetrics } from "@/lib/portfolio";
import type { PortfolioHolding, StockDetailPayload } from "@/types/stock";

describe("analysis, sentiment, market-data fallback & portfolio", () => {
  it("scores positive, negative, and neutral headlines", () => {
    expect(
      analyzeHeadlineSentiment("NVDA beats earnings with record AI growth").sentiment
    ).toBe("positive");
    expect(
      analyzeHeadlineSentiment("Company faces antitrust probe and profit drop").sentiment
    ).toBe("negative");
    expect(
      analyzeHeadlineSentiment("Company schedules quarterly conference call").sentiment
    ).toBe("neutral");
  });

  it("summarizes sentiment across news items", () => {
    const summary = summarizeSentiment([
      {
        id: "1",
        title: "Record surge",
        publisher: "Wire",
        publishedAt: "2026-12-10",
        url: "https://example.com",
        sentiment: "positive",
        sentimentScore: 0.75,
      },
      {
        id: "2",
        title: "Routine filing",
        publisher: "Wire",
        publishedAt: "2026-12-10",
        url: "https://example.com",
        sentiment: "neutral",
        sentimentScore: 0,
      },
    ]);
    expect(summary.label).toBe("Bullish");
    expect(summary.positiveCount).toBe(1);
    expect(summary.neutralCount).toBe(1);
    expect(summary.negativeCount).toBe(0);
  });

  it("builds a deterministic simulated stock payload and Stock Mind analysis", async () => {
    const payload = await getStockAnalysisPayload("MSFT", "3M", "simulated");
    expect(payload.quote.symbol).toBe("MSFT");
    expect(payload.source).toBe("simulated");
    expect(payload.bars.length).toBeGreaterThan(50);
    expect(payload.analysis.compositeScore).toBeGreaterThanOrEqual(0);
    expect(payload.analysis.compositeScore).toBeLessThanOrEqual(100);
    expect(payload.analysis.disclaimer.toLowerCase()).toContain("no real-money trading");

    const scorecard = scoreFundamentals(payload.quote, payload.fundamentals);
    expect(["A", "B", "C", "D"]).toContain(scorecard.grade);

    const recomputed = buildQuantAnalysis({
      quote: payload.quote,
      fundamentals: payload.fundamentals,
      technicalSummary: payload.technicalSummary,
      sentimentSummary: payload.sentimentSummary,
      fundamentalScorecard: scorecard,
    });
    expect(recomputed.symbol).toBe("MSFT");
    expect(recomputed.bullCase.length).toBeGreaterThan(0);
    expect(recomputed.bearCase.length).toBeGreaterThan(0);
  });

  it("supports searching curated stocks and arbitrary custom symbols in simulated mode", async () => {
    const nvda = await searchStocks("nvda", "simulated");
    expect(nvda.results.some((r) => r.symbol === "NVDA")).toBe(true);

    const custom = await searchStocks("PLTR", "simulated");
    expect(custom.results[0]?.symbol).toBe("PLTR");
  });

  it("computes portfolio metrics, sector weights, and concentration warnings", () => {
    const holdings: PortfolioHolding[] = [
      {
        symbol: "NVDA",
        name: "NVIDIA",
        sector: "Technology",
        shares: 10,
        avgCost: 100,
        addedAt: "2026-01-01",
      },
      {
        symbol: "JPM",
        name: "JPMorgan",
        sector: "Financial Services",
        shares: 2,
        avgCost: 200,
        addedAt: "2026-01-01",
      },
    ];

    const metrics = computePortfolioMetrics(holdings, {
      NVDA: 150,
      JPM: 220,
    });

    // NVDA value = 1500, JPM value = 440 -> total = 1940, cost = 1400
    expect(metrics.totalValue).toBeCloseTo(1940, 2);
    expect(metrics.totalCost).toBeCloseTo(1400, 2);
    expect(metrics.totalPnl).toBeCloseTo(540, 2);
    expect(metrics.sectorAllocation.length).toBe(2);
    expect(metrics.concentrationWarning).toContain("NVDA");
  });

  it("provides archival CIK and historical dossier metadata for curated Stitch tickers", async () => {
    const cost = await getStockAnalysisPayload("COST", "1Y", "simulated");
    expect(cost.quote.symbol).toBe("COST");
    expect(cost.quote.name).toContain("Costco");
    expect(cost.fundamentals.cik).toBe("0000909832");
    expect(cost.fundamentals.historicalPeriod).toBe("FY2016–FY2025");
    expect(cost.fundamentals.historicalSummary).toBeTruthy();

    const msft = await getStockAnalysisPayload("MSFT", "1Y", "simulated");
    expect(msft.fundamentals.cik).toBe("0000789019");
  });

  it("supports NSE/BSE INR tickers including TMPV.NS, TATAMOTORS.NS alias, and M&M.NS ampersand", async () => {
    const tcs = await getStockAnalysisPayload("TCS.NS", "3M", "simulated");
    expect(tcs.quote.symbol).toBe("TCS.NS");
    expect(tcs.quote.exchange).toBe("NSE");
    expect(tcs.quote.currency).toBe("INR");
    expect(tcs.analysis.summary).toContain("₹");

    const tmpvSearch = await searchStocks("tmpv", "simulated");
    expect(tmpvSearch.results.some((r) => r.symbol === "TMPV.NS")).toBe(true);

    const tmpvPayload = await getStockAnalysisPayload("TMPV.NS", "3M", "simulated");
    expect(tmpvPayload.quote.name).toContain("Passenger Vehicles");

    const legacyAlias = await getStockAnalysisPayload("TATAMOTORS.NS", "3M", "simulated");
    expect(legacyAlias.quote.symbol).toBe("TATAMOTORS.NS");
    expect(legacyAlias.quote.currency).toBe("INR");

    const mmSearch = await searchStocks("M&M.NS", "simulated");
    expect(mmSearch.results[0]?.symbol).toBe("M&M.NS");
    expect(mmSearch.results[0]?.exchange).toBe("NSE");

    const mmPayload = await getStockAnalysisPayload("M&M.NS", "3M", "simulated");
    expect(mmPayload.quote.symbol).toBe("M&M.NS");
    expect(mmPayload.quote.currency).toBe("INR");
  });

  it("formats non-USD currencies distinctly and normalizes malformed currency values safely", () => {
    expect(formatMarketCap(12.3e9, "CAD")).toContain("CA$");
    expect(formatMarketCap(12.3e9, "CAD")).toContain("12.30B");
    expect(formatSignedCurrency(15.5, "CAD")).toBe("+CA$15.50");
    expect(formatMarketCap(17.39e12, "INR")).toBe("₹17.39 L Cr");
    expect(normalizeCurrencyCode("   ", "RELIANCE.NS")).toBe("INR");
    expect(normalizeCurrencyCode("INVALID", "AAPL")).toBe("USD");
    expect(() => formatCurrency(100, "BAD_CURRENCY")).not.toThrow();
  });

  it("requires non-zero raw range for reversal patterns, scans EMA cross backward, and compares bar volumes on same interval", async () => {
    const basePayload = await getStockAnalysisPayload("RELIANCE.NS", "3M", "simulated");
    const flatCandle = {
      time: "2026-12-14",
      open: 1200,
      high: 1200,
      low: 1200,
      close: 1200,
      volume: 1000,
    };
    const mutated: StockDetailPayload = {
      ...basePayload,
      quote: {
        ...basePayload.quote,
        volume: 99_999_999,
        avgVolume: 100,
      },
      bars: [
        { ...flatCandle, time: "2026-12-10", volume: 1000 },
        { ...flatCandle, time: "2026-12-11", volume: 1000 },
        { ...flatCandle, time: "2026-12-12", volume: 1000 },
        { ...flatCandle, time: "2026-12-13", volume: 1000 },
        flatCandle,
      ],
      indicators: {
        ...basePayload.indicators,
        ema12: [10, 12, 9, 8, 7],
        ema26: [11, 11, 10, 8, 9],
      },
    };

    const patterns = detectTraderPatterns(mutated);
    expect(patterns.some((p) => p.id === "hammer-wick" || p.id === "shooting-star" || p.id === "doji")).toBe(false);
    expect(patterns.some((p) => p.id === "ema-bear-cross")).toBe(true);
    expect(patterns.some((p) => p.id === "ema-bull-cross")).toBe(false);
    expect(patterns.some((p) => p.id === "volume-surge")).toBe(false);
    expect(computeBarVolumeRatio(mutated.bars)).toBeCloseTo(1, 2);
  });

  it("derives and scores Price-to-Book (P/B) ratio and includes it in markdown reports", async () => {
    const tcs = await getStockAnalysisPayload("TCS.NS", "1Y", "simulated");
    expect(tcs.fundamentals.pbRatio).not.toBeNull();
    expect(tcs.fundamentals.pbRatio!).toBeGreaterThan(0);
    expect(tcs.markdown).toContain("Price / Book (P/B):");

    const bank = await getStockAnalysisPayload("HDFCBANK.NS", "1Y", "simulated");
    const modScore = scoreFundamentals(bank.quote, {
      ...bank.fundamentals,
      pbRatio: 2.1,
    });
    expect(
      modScore.highlights.some((h) => h.includes("Price-to-Book ratio (2.10x"))
    ).toBe(true);
  });
});
