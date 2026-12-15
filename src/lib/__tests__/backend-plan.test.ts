import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@/lib/auth";
import {
  createEmailUser,
  deleteUserResearchJob,
  getCachedMarketPayload,
  getDb,
  getProviderQuotaCount,
  getResearchJobByIdempotencyKey,
  getUserResearchJobWithReport,
  incrementProviderQuota,
  insertUserResearchJob,
  listUserResearchJobs,
  resetDbForTests,
  setCachedMarketPayload,
} from "@/lib/db";
import {
  computeRiskMetrics,
  validateAndNormalizeBars,
} from "@/lib/indicators";
import { buildReportMarkdown } from "@/lib/markdown-report";
import { isAllowedSourceUrl, padCik } from "@/lib/market-data/sec-edgar";
import type {
  OHLCVBar,
  ResearchJobRecord,
  SourceDocumentRecord,
  StageRunRecord,
  StockDetailPayload,
} from "@/types/stock";

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "stockmind-plan-"));
const testDbPath = path.join(tempDir, "stockmind.plan.test.db");

beforeEach(() => {
  resetDbForTests();
  if (fs.existsSync(testDbPath)) {
    fs.rmSync(testDbPath, { force: true });
  }
  process.env.STOCKMIND_DB_PATH = testDbPath;
  getDb();
});

afterAll(() => {
  resetDbForTests();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("Plan backend modules: validation, risk metrics, SEC allowlist, DB & markdown", () => {
  it("normalizes, deduplicates, and filters invalid OHLCV bars", () => {
    const raw: OHLCVBar[] = [
      { time: "2026-01-03", open: 102, high: 104, low: 101, close: 103, volume: 1000 },
      { time: "2026-01-01", open: 100, high: 102, low: 99, close: 101, volume: 900 },
      { time: "2026-01-02", open: 101, high: 103, low: 100, close: 0, volume: 800 },
      { time: "2026-01-01", open: 100, high: 102, low: 99, close: 101.5, volume: 950 },
      { time: "2026-01-04", open: 103, high: 105, low: 102, close: Number.NaN, volume: 700 },
    ];

    const res = validateAndNormalizeBars(raw);
    expect(res.invalidBarsDropped).toBe(2);
    expect(res.duplicateDatesRemoved).toBe(1);
    expect(res.bars.map((b) => b.time)).toEqual(["2026-01-01", "2026-01-03"]);
    expect(res.bars[0].close).toBe(101.5);
  });

  it("computes peak-to-trough max drawdown and annualized log-return volatility", () => {
    const closes = [100, 110, 120, 90, 96, 108, 102];
    const bars: OHLCVBar[] = closes.map((c, idx) => ({
      time: `2026-02-0${idx + 1}`,
      open: c,
      high: c,
      low: c,
      close: c,
      volume: 1000,
    }));

    const risk = computeRiskMetrics(bars, "1Y");
    // Peak 120 -> Trough 90 = -25.0%
    expect(risk.maxDrawdownPct).toBe(-25);
    expect(risk.annualizedVolatilityPct).not.toBeNull();
    expect(risk.annualizedVolatilityPct!).toBeGreaterThan(0);

    const shortRisk = computeRiskMetrics(bars.slice(0, 1), "1D");
    expect(shortRisk.maxDrawdownPct).toBeNull();
    expect(shortRisk.annualizedVolatilityPct).toBeNull();
  });

  it("enforces HTTPS source domain allowlist and zero-pads SEC CIKs", () => {
    expect(padCik(789019)).toBe("0000789019");
    expect(isAllowedSourceUrl("https://data.sec.gov/submissions/CIK0000789019.json")).toBe(true);
    expect(isAllowedSourceUrl("https://www.sec.gov/Archives/edgar/data/789019/doc.htm")).toBe(true);
    expect(isAllowedSourceUrl("http://data.sec.gov/submissions/CIK0000789019.json")).toBe(false);
    expect(isAllowedSourceUrl("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isAllowedSourceUrl("https://untrusted-host.example/feed")).toBe(false);
  });

  it("persists research_reports, source_documents, agent_runs, idempotency_key, and deletes cleanly without purging market_cache", async () => {
    const user = await createEmailUser({
      email: "plan@example.com",
      name: "Plan Tester",
      passwordHash: hashPassword("Secret123!"),
    });

    const cachedPayload = {
      quote: {
        symbol: "MSFT",
        name: "Microsoft Corp.",
        exchange: "NASDAQ",
        currency: "USD",
        sector: "Technology",
        industry: "Software",
        price: 420,
        previousClose: 418,
        change: 2,
        changePercent: 0.48,
        open: 419,
        dayHigh: 422,
        dayLow: 417,
        volume: 1000000,
        avgVolume: 1000000,
        marketCap: 3.1e12,
        high52W: 450,
        low52W: 350,
        updatedAt: new Date().toISOString(),
      },
      fundamentals: {
        cik: "0000789019",
        peRatio: 32,
        forwardPe: 29,
        eps: 12.1,
        revenueGrowthPct: 14.2,
        profitMarginPct: 35.1,
        debtToEquity: 0.35,
        dividendYieldPct: 0.7,
        beta: 0.9,
        freeCashFlowB: 65,
        analystTargetPrice: 480,
        description: "Cloud and enterprise software.",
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
        overallBias: "Bullish",
        score: 35,
        latestRsi: 58,
        latestMacd: 1.4,
        latestMacdSignal: 1.1,
        latestSma20: 416,
        latestSma50: 408,
        latestSma200: 392,
        latestAtr: 6.2,
        volatilityPct: 1.5,
        supportLevel: 402,
        resistanceLevel: 432,
        signals: [],
      },
      riskMetrics: {
        annualizedVolatilityPct: 22.4,
        maxDrawdownPct: -11.3,
        tradingDays: 252,
        windowLabel: "1Y",
      },
      dataQuality: {
        validBars: 252,
        duplicateDatesRemoved: 0,
        invalidBarsDropped: 0,
        staleData: false,
        dataAsOf: "2026-12-12",
        secFactsAvailable: true,
        warnings: [],
      },
      sentimentSummary: {
        label: "Bullish",
        score: 40,
        positiveCount: 2,
        neutralCount: 1,
        negativeCount: 0,
      },
      fundamentalScorecard: {
        score: 84,
        grade: "A",
        valuationLabel: "Fair Value",
        highlights: ["Strong cloud growth"],
        risks: ["High AI capex"],
      },
      analysis: {
        symbol: "MSFT",
        generatedAt: "2026-12-12T20:00:00.000Z",
        engine: "stock-mind-quant",
        compositeScore: 76,
        stance: "Bullish",
        headline: "Constructive alignment",
        summary: "Summary text.",
        bullCase: ["Cloud demand"],
        bearCase: ["Capex intensity"],
        catalysts: ["Azure growth"],
        technicalAlignment: "Aligned Bullish",
        disclaimer: "Educational research only.",
      },
      source: "yahoo",
      sourceNote: "Live bars + SEC EDGAR.",
    } as StockDetailPayload;

    const docs: SourceDocumentRecord[] = [
      {
        id: "src-1",
        provider: "SEC EDGAR",
        sourceType: "SEC_FILING",
        title: "10-K Annual Report",
        sourceUrl: "https://www.sec.gov/Archives/edgar/data/789019/doc.htm",
        publishedAt: "2026-07-30T00:00:00.000Z",
        retrievedAt: "2026-12-12T20:00:00.000Z",
        contentHash: "abc123",
        excerpt: "Form 10-K",
      },
    ];
    cachedPayload.sourceDocuments = docs;
    const markdown = buildReportMarkdown(cachedPayload);
    expect(markdown).toContain("## 5. Risk & Agent Alignment");
    expect(markdown).toContain("22.4%");
    expect(markdown).toContain("-11.3%");
    expect(markdown).toContain("[SRC-01]");

    await setCachedMarketPayload({
      cacheKey: "auto:MSFT:1Y:2026-12-12",
      symbol: "MSFT",
      timeframe: "1Y",
      source: "yahoo",
      payload: cachedPayload,
    });

    const job: ResearchJobRecord = {
      id: "job_plan_1",
      symbol: "MSFT",
      companyName: "Microsoft Corp.",
      periodDays: 365,
      timeframe: "1Y",
      status: "COMPLETED",
      citationsCount: 1,
      wallTimeSec: 0.9,
      dataAsOf: "2026-12-12 EOD",
      source: "yahoo",
      includeFilings: true,
      createdAt: "2026-12-12T20:00:00.000Z",
    };

    const stageRuns: StageRunRecord[] = [
      {
        id: "stage-1",
        agentName: "sec_edgar_collector",
        status: "COMPLETED",
        inputSummary: { symbol: "MSFT" },
        outputJson: { cik: "0000789019" },
        evidenceIds: ["src-1"],
        warnings: [],
        startedAt: "2026-12-12T20:00:00.000Z",
        completedAt: "2026-12-12T20:00:01.000Z",
      },
    ];

    await insertUserResearchJob({
      userId: user.id,
      job,
      report: cachedPayload,
      markdown,
      sourceDocuments: docs,
      stageRuns,
      idempotencyKey: "idem-key-1",
    });

    // Second job for the same ticker reusing the same source doc IDs must not collide on source_documents PK
    await insertUserResearchJob({
      userId: user.id,
      job: { ...job, id: "job_plan_2" },
      report: cachedPayload,
      markdown,
      sourceDocuments: docs,
      stageRuns: stageRuns.map((s) => ({ ...s, id: "stage-2" })),
      idempotencyKey: "idem-key-2",
    });
    const secondRun = await getUserResearchJobWithReport(user.id, "job_plan_2");
    expect(secondRun?.sourceDocuments[0]?.id).toBe("src-1");
    expect(await deleteUserResearchJob(user.id, "job_plan_2")).toBe(true);

    const replay = await getResearchJobByIdempotencyKey(user.id, "idem-key-1");
    expect(replay?.job.id).toBe("job_plan_1");
    expect(replay?.markdown).toContain("Microsoft Corp.");
    expect(replay?.sourceDocuments).toHaveLength(1);
    expect(replay?.stageRuns).toHaveLength(1);

    expect(await listUserResearchJobs(user.id, 10, { ticker: "MSFT" })).toHaveLength(1);
    expect(await listUserResearchJobs(user.id, 10, { ticker: "AAPL" })).toHaveLength(0);

    expect(await deleteUserResearchJob(user.id, "job_plan_1")).toBe(true);
    expect(await getUserResearchJobWithReport(user.id, "job_plan_1")).toBeNull();
    // Deleting user report preserves shared market cache
    expect((await getCachedMarketPayload("auto:MSFT:1Y:2026-12-12"))?.quote.symbol).toBe("MSFT");
  });

  it("tracks global daily provider quota calls", async () => {
    expect(await getProviderQuotaCount("alphavantage")).toBe(0);
    expect(await incrementProviderQuota("alphavantage")).toBe(1);
    expect(await incrementProviderQuota("alphavantage")).toBe(2);
  });
});
