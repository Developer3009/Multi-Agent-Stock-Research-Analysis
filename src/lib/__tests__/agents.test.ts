import { afterEach, describe, expect, it } from "vitest";
import { extractJsonObject } from "@/lib/agents/llm-adapter";
import {
  runMultiAgentResearch,
  validateEvidenceIds,
} from "@/lib/agents/orchestrator";
import type { StockDetailPayload } from "@/types/stock";

const origHermes = process.env.HERMES_CLI_ENABLED;
const origLlm = process.env.LLM_ENABLED;

afterEach(() => {
  process.env.HERMES_CLI_ENABLED = origHermes;
  process.env.LLM_ENABLED = origLlm;
});

describe("Multi-agent LLM adapter and supervisor citation gate", () => {
  it("extracts valid JSON from plain, markdown-fenced, or prefixed responses", () => {
    expect(extractJsonObject<{ ok: boolean }>('{"ok":true}')).toEqual({
      ok: true,
    });
    expect(
      extractJsonObject<{ headline: string }>(
        '```json\n{"headline":"Test"}\n```'
      )
    ).toEqual({ headline: "Test" });
    expect(
      extractJsonObject<{ score: number }>('Here is the JSON:\n{"score":72}\nThanks!')
    ).toEqual({ score: 72 });
    expect(extractJsonObject("not json at all")).toBeNull();
  });

  it("strips unverified or fabricated evidence IDs in the citation gate", () => {
    const allowed = new Set(["src-1", "src-2"]);
    const res = validateEvidenceIds(
      ["src-1", "fake-hallucinated-99", "src-1", "src-2", "evil-url"],
      allowed
    );
    expect(res.validIds).toEqual(["src-1", "src-2"]);
    expect(res.strippedCount).toBe(2);
  });

  it("orchestrates all 5 agent runs cleanly in deterministic fallback mode", async () => {
    process.env.HERMES_CLI_ENABLED = "false";
    process.env.LLM_ENABLED = "false";

    const samplePayload = {
      quote: {
        symbol: "AAPL",
        name: "Apple Inc.",
        exchange: "NASDAQ",
        currency: "USD",
        sector: "Technology",
        industry: "Consumer Hardware",
        price: 215,
        previousClose: 214,
        change: 1,
        changePercent: 0.47,
        open: 214,
        dayHigh: 216,
        dayLow: 213,
        volume: 1000000,
        avgVolume: 1000000,
        marketCap: 3.3e12,
        high52W: 235,
        low52W: 170,
        updatedAt: "2026-12-12T00:00:00.000Z",
      },
      fundamentals: {
        cik: "0000320193",
        peRatio: 31,
        forwardPe: 28,
        eps: 6.7,
        revenueGrowthPct: 6.1,
        profitMarginPct: 26.4,
        debtToEquity: 1.4,
        dividendYieldPct: 0.5,
        beta: 1.1,
        freeCashFlowB: 102,
        analystTargetPrice: 230,
        description: "Consumer electronics & services.",
      },
      bars: [],
      news: [],
      indicators: {
        sma20: [],
        sma50: [],
        sma200: [],
        ema12: [],
        ema26: [],
        rsi14: [],
        macd: [],
        macdSignal: [],
        macdHistogram: [],
        bollingerUpper: [],
        bollingerMiddle: [],
        bollingerLower: [],
        atr14: [],
      },
      technicalSummary: {
        overallBias: "Neutral",
        score: 8,
        latestRsi: 52,
        latestMacd: 0.4,
        latestMacdSignal: 0.3,
        latestSma20: 212,
        latestSma50: 209,
        latestSma200: 198,
        latestAtr: 3.1,
        volatilityPct: 1.3,
        supportLevel: 206,
        resistanceLevel: 222,
        signals: [],
      },
      riskMetrics: {
        annualizedVolatilityPct: 19.5,
        maxDrawdownPct: -12.1,
        tradingDays: 252,
        windowLabel: "1Y",
      },
      dataQuality: {
        validBars: 252,
        duplicateDatesRemoved: 0,
        invalidBarsDropped: 0,
        staleData: false,
        dataAsOf: "2026-12-11",
        secFactsAvailable: true,
        warnings: [],
      },
      sourceDocuments: [
        {
          id: "price-yahoo-aapl",
          provider: "Yahoo Finance",
          sourceType: "PRICE_API",
          title: "AAPL EOD Bars",
          sourceUrl: "https://finance.yahoo.com/quote/AAPL",
          publishedAt: "2026-12-11T00:00:00.000Z",
          retrievedAt: "2026-12-12T00:00:00.000Z",
          contentHash: "hash1",
          excerpt: "252 bars",
        },
        {
          id: "sec-xbrl-0000320193",
          provider: "SEC EDGAR XBRL",
          sourceType: "SEC_XBRL",
          title: "SEC XBRL Apple",
          sourceUrl: "https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json",
          publishedAt: "2026-12-12T00:00:00.000Z",
          retrievedAt: "2026-12-12T00:00:00.000Z",
          contentHash: "hash2",
          excerpt: "GAAP facts",
        },
      ],
      sentimentSummary: {
        label: "Neutral",
        score: 0,
        positiveCount: 0,
        neutralCount: 0,
        negativeCount: 0,
      },
      fundamentalScorecard: {
        score: 76,
        grade: "B",
        valuationLabel: "Fair Value",
        highlights: ["High services margin"],
        risks: ["Supply chain sensitivity"],
      },
      analysis: {
        symbol: "AAPL",
        generatedAt: "2026-12-12T00:00:00.000Z",
        engine: "stock-mind-quant",
        compositeScore: 68,
        stance: "Neutral",
        headline: "Balanced posture",
        summary: "Summary.",
        bullCase: ["Services margin"],
        bearCase: ["Hardware cycle"],
        catalysts: ["Product refresh"],
        technicalAlignment: "Balanced",
        disclaimer: "Educational research only.",
      },
      source: "yahoo",
      sourceNote: "Live feed + SEC",
    } as StockDetailPayload;

    const result = await runMultiAgentResearch({
      jobId: "job_test_orch",
      payload: samplePayload,
      includeFilings: false,
    });

    expect(result.engineUsed).toBe("stock-mind-quant");
    expect(result.stageRuns).toHaveLength(6);
    expect(result.stageRuns.map((s) => s.agentName)).toEqual([
      "fundamental_agent",
      "technical_agent",
      "news_sentiment_agent",
      "risk_agent",
      "ml_forecast_agent",
      "supervisor_composer",
    ]);
    expect(result.stageRuns[2].status).toBe("SKIPPED");
    expect(result.payload.markdown).toContain("Apple Inc.");
  });
});
