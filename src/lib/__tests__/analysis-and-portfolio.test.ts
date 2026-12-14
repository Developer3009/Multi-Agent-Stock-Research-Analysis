import { describe, expect, it } from "vitest";
import {
  analyzeHeadlineSentiment,
  buildQuantAnalysis,
  scoreFundamentals,
  summarizeSentiment,
} from "@/lib/analysis";
import { getStockAnalysisPayload, searchStocks } from "@/lib/market-data/provider";
import { computePortfolioMetrics } from "@/lib/portfolio";
import type { PortfolioHolding } from "@/types/stock";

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
});
