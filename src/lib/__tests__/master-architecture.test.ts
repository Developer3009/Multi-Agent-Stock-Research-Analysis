import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { routeModelForTask } from "@/lib/agents/model-router";
import { evaluateAlertRule } from "@/lib/alerts";
import { buildQuantAnalysis, scoreFundamentals, summarizeSentiment } from "@/lib/analysis";
import { runBacktest } from "@/lib/backtest";
import {
  createAlertRule,
  createEmailUser,
  createPortfolio,
  createQueuedJob,
  deleteAlertRule,
  getAdminOverviewStats,
  getQueuedJobByIdempotencyKey,
  getQueuedJobForUser,
  getResearchSnapshotById,
  initializeDatabase,
  listAppliedMigrations,
  listEvidenceClaimsForJob,
  listPortfolioHoldings,
  listUserAlertRules,
  listUserBacktestRuns,
  reapplyMigration,
  resetDbForTests,
  rollbackMigration,
  saveBacktestRun,
  saveEvidenceClaims,
  saveResearchSnapshot,
  updateQueuedJobState,
  upsertPortfolioHolding,
} from "@/lib/db";
import { auditClaimGrounding, buildEvidenceClaims } from "@/lib/evidence-explorer";
import { buildFinancialStatementsReport } from "@/lib/financial-statements";
import { computeIndicators, computeRiskMetrics, summarizeTechnicals } from "@/lib/indicators";
import { computeInvestmentExplorer } from "@/lib/investment-explorer";
import { executeQueuedResearchJob, submitQueuedResearchJob } from "@/lib/job-queue";
import {
  classifyFreshness,
  detectCrossProviderConflicts,
  getProviderHealthSnapshot,
  recordProviderOutcome,
} from "@/lib/market-data/contracts";
import {
  buildSimulatedNews,
  buildSimulatedQuote,
  generateSimulatedBars,
  getSeedProfile,
} from "@/lib/market-data/mock-data";
import { computePortfolioRiskAnalytics } from "@/lib/portfolio";
import {
  computeComparablesAnalysis,
  computeMultiMethodValuation,
} from "@/lib/valuation";
import type { StockDetailPayload } from "@/types/stock";

function makeFixture(symbol = "MSFT"): StockDetailPayload {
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
    sourceDocuments: [
      {
        id: "src-price-1",
        provider: "Simulated",
        sourceType: "SIMULATED",
        title: `${symbol} Price Series`,
        sourceUrl: "https://example.com/price",
        publishedAt: quote.updatedAt,
        retrievedAt: quote.updatedAt,
        contentHash: "abc123",
        excerpt: "Test fixture",
      },
    ],
    source: "simulated",
    sourceNote: "Offline test fixture",
  };
}

describe("Master Architecture Upgrade — Migrations, Queue, Isolation & Analytics", () => {
  let tmpDir = "";
  const origDbPath = process.env.STOCKMIND_DB_PATH;
  const origDbUrl = process.env.DATABASE_URL;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "lucid-master-"));
    process.env.STOCKMIND_DB_PATH = path.join(tmpDir, "test.db");
    delete process.env.DATABASE_URL;
    resetDbForTests();
    await initializeDatabase();
  });

  afterEach(() => {
    resetDbForTests();
    if (origDbPath === undefined) delete process.env.STOCKMIND_DB_PATH;
    else process.env.STOCKMIND_DB_PATH = origDbPath;
    if (origDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = origDbUrl;
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("applies, rolls back, and reapplies reversible migrations 005–008 cleanly", async () => {
    const before = await listAppliedMigrations();
    const versions = before.map((m) => m.version);
    expect(versions).toContain("005_job_queue_and_snapshots");
    expect(versions).toContain("006_evidence_claims_and_alerts");
    expect(versions).toContain("007_portfolios_and_backtests");
    expect(versions).toContain("008_filings_and_events");

    const rolled = await rollbackMigration("008_filings_and_events");
    expect(rolled).toBe(true);
    expect((await listAppliedMigrations()).map((m) => m.version)).not.toContain(
      "008_filings_and_events"
    );

    const reapplied = await reapplyMigration("008_filings_and_events");
    expect(reapplied).toBe(true);
    expect((await listAppliedMigrations()).map((m) => m.version)).toContain(
      "008_filings_and_events"
    );

    const stats = await getAdminOverviewStats();
    expect(stats.counts).toHaveProperty("research_job_queue");
    expect(stats.counts).toHaveProperty("evidence_claims");
    expect(stats.counts).toHaveProperty("portfolios");
  });

  it("persists immutable research snapshots with SHA-256 hash and enforces idempotent queue + recovery", async () => {
    const userA = await createEmailUser({
      email: "alice@example.com",
      name: "Alice",
      passwordHash: "hash_a",
    });
    const userB = await createEmailUser({
      email: "bob@example.com",
      name: "Bob",
      passwordHash: "hash_b",
    });

    const fixture = makeFixture("MSFT");
    const snap = await saveResearchSnapshot({
      symbol: "MSFT",
      timeframe: "1Y",
      payload: fixture,
    });
    expect(snap.snapshotHash).toMatch(/^[a-f0-9]{64}$/);
    const loadedSnap = await getResearchSnapshotById(snap.id);
    expect(loadedSnap?.snapshot_hash).toBe(snap.snapshotHash);

    const first = await createQueuedJob({
      jobId: "job_test_idem_1",
      userId: userA.id,
      symbol: "MSFT",
      timeframe: "1Y",
      includeFilings: true,
      mode: "simulated",
      idempotencyKey: "idem-msft-1",
    });
    const dup = await getQueuedJobByIdempotencyKey(userA.id, "idem-msft-1");
    expect(dup?.job_id).toBe(first.job_id);

    // Tenant isolation: Bob cannot read or mutate Alice's queued job
    expect(await getQueuedJobForUser(userB.id, first.job_id)).toBeNull();
    const bobMut = await updateQueuedJobState({
      jobId: first.job_id,
      userId: userB.id,
      status: "ARCHIVED",
    });
    expect(bobMut).toBe(false);

    // Execute & recover through job queue runner (simulated mode, offline)
    const executed = await executeQueuedResearchJob({
      userId: userA.id,
      jobId: first.job_id,
      isRecovery: true,
    });
    expect(["COMPLETED", "PARTIAL"]).toContain(executed?.status);
    expect(executed?.recovery_attempts).toBe(1);
    expect(executed?.snapshot_id).toBeTruthy();

    // Evidence claims persisted & isolated per user
    const claims = await listEvidenceClaimsForJob(userA.id, first.job_id);
    expect(claims.length).toBeGreaterThanOrEqual(4);
    expect(await listEvidenceClaimsForJob(userB.id, first.job_id)).toHaveLength(0);

    // Deduplication via submitQueuedResearchJob
    const sub1 = await submitQueuedResearchJob({
      userId: userA.id,
      symbol: "AAPL",
      timeframe: "1Y",
      mode: "simulated",
      idempotencyKey: "aapl-same-key",
    });
    const sub2 = await submitQueuedResearchJob({
      userId: userA.id,
      symbol: "AAPL",
      timeframe: "1Y",
      mode: "simulated",
      idempotencyKey: "aapl-same-key",
    });
    expect(sub2.deduplicated).toBe(true);
    expect(sub2.job.job_id).toBe(sub1.job.job_id);
  });

  it("isolates portfolios, backtest runs, alerts, and evidence claims per user", async () => {
    const userA = await createEmailUser({
      email: "owner@example.com",
      name: "Owner",
      passwordHash: "hash_o",
    });
    const userB = await createEmailUser({
      email: "other@example.com",
      name: "Other",
      passwordHash: "hash_x",
    });

    const pfId = await createPortfolio({ userId: userA.id, name: "Tech Core" });
    await upsertPortfolioHolding({
      portfolioId: pfId,
      userId: userA.id,
      symbol: "MSFT",
      name: "Microsoft",
      sector: "Technology",
      currency: "USD",
      shares: 10,
      avgCost: 400,
    });
    expect(await listPortfolioHoldings(userA.id, pfId)).toHaveLength(1);
    expect(await listPortfolioHoldings(userB.id, pfId)).toHaveLength(0);

    await expect(
      upsertPortfolioHolding({
        portfolioId: pfId,
        userId: userB.id,
        symbol: "AAPL",
        name: "Apple",
        sector: "Technology",
        currency: "USD",
        shares: 5,
        avgCost: 200,
      })
    ).rejects.toThrow();

    const ruleId = await createAlertRule({
      userId: userA.id,
      symbol: "MSFT",
      ruleType: "rsi_below",
      threshold: 35,
    });
    expect(await listUserAlertRules(userA.id)).toHaveLength(1);
    expect(await deleteAlertRule(userB.id, ruleId)).toBe(false);
    expect(await deleteAlertRule(userA.id, ruleId)).toBe(true);

    await saveBacktestRun({
      userId: userA.id,
      symbol: "MSFT",
      strategy: "sma_crossover",
      params: { timeframe: "1Y" },
      metrics: { totalReturnPct: 12.5 },
    });
    expect(await listUserBacktestRuns(userA.id)).toHaveLength(1);
    expect(await listUserBacktestRuns(userB.id)).toHaveLength(0);

    const claims = buildEvidenceClaims("manual_job_1", makeFixture("MSFT"));
    await saveEvidenceClaims(userA.id, claims);
    expect(await listEvidenceClaimsForJob(userA.id, "manual_job_1")).toHaveLength(
      claims.length
    );
    expect(await listEvidenceClaimsForJob(userB.id, "manual_job_1")).toHaveLength(0);
  });

  it("enforces zero look-ahead bias and transaction costs in strategy backtester", () => {
    const fixture = makeFixture("NVDA");
    const base = runBacktest(fixture.bars, {
      symbol: "NVDA",
      strategy: "sma_crossover",
      initialCapital: 100_000,
      commissionBps: 0,
      slippageBps: 0,
    });
    const withCosts = runBacktest(fixture.bars, {
      symbol: "NVDA",
      strategy: "sma_crossover",
      initialCapital: 100_000,
      commissionBps: 25,
      slippageBps: 15,
    });
    expect(base.lookAheadSafe).toBe(true);
    if (base.tradeCount > 0) {
      expect(withCosts.finalEquity).toBeLessThan(base.finalEquity);
    }

    // Mutate final bar dramatically; prior equity points must remain bit-identical
    const spiked = fixture.bars.map((b, i) =>
      i === fixture.bars.length - 1
        ? { ...b, open: b.open * 4, high: b.high * 4, close: b.close * 4 }
        : b
    );
    const btSpiked = runBacktest(spiked, {
      symbol: "NVDA",
      strategy: "sma_crossover",
      initialCapital: 100_000,
      commissionBps: 10,
      slippageBps: 5,
    });
    const btOrig = runBacktest(fixture.bars, {
      symbol: "NVDA",
      strategy: "sma_crossover",
      initialCapital: 100_000,
      commissionBps: 10,
      slippageBps: 5,
    });
    expect(btSpiked.equityCurve[btOrig.equityCurve.length - 5]?.equity).toBe(
      btOrig.equityCurve[btOrig.equityCurve.length - 5]?.equity
    );
  });

  it("computes portfolio correlation matrix, VaR/CVaR, stress tests, and SIP compounding", () => {
    const rA = Array.from({ length: 80 }, (_, i) => Math.sin(i * 0.35) * 0.02);
    const rB = Array.from({ length: 80 }, (_, i) => -Math.sin(i * 0.35) * 0.015);
    const risk = computePortfolioRiskAnalytics({
      holdings: [
        { symbol: "A", weightPct: 50, beta: 1.2, marketValue: 50_000 },
        { symbol: "B", weightPct: 50, beta: 0.8, marketValue: 50_000 },
      ],
      dailyReturnsBySymbol: { A: rA, B: rB },
      totalValue: 100_000,
    });
    expect(risk.correlationMatrix[0][0]).toBe(1);
    expect(risk.correlationMatrix[0][1]).toBeLessThan(-0.9);
    expect(risk.cvar95Pct!).toBeGreaterThanOrEqual(risk.historicalVar95Pct!);
    expect(risk.stressTests).toHaveLength(4);

    const sip = computeInvestmentExplorer({
      mode: "sip",
      initialAmount: 100_000,
      monthlyContribution: 10_000,
      annualStepUpPct: 10,
      years: 10,
      expectedAnnualReturnPct: 12,
      inflationPct: 6,
    });
    expect(sip.bullFinalValue).toBeGreaterThan(sip.baseFinalValue);
    expect(sip.baseFinalValue).toBeGreaterThan(sip.bearFinalValue);
    expect(sip.realBaseFinalValue).toBeLessThan(sip.baseFinalValue);
    expect(sip.yearlySchedule).toHaveLength(10);
  });

  it("validates P/S, EV/EBITDA, multi-method valuation, statements, grounding, alerts & contracts", () => {
    const fixture = makeFixture("MSFT");
    const comps = computeComparablesAnalysis("MSFT", "USD", [
      { symbol: "P1", currency: "USD", peRatio: 20, pbRatio: 6, psRatio: 7, evEbitda: 15, profitMarginPct: 24, roePct: 25, revenueGrowthPct: 12 },
      { symbol: "P2", currency: "USD", peRatio: 24, pbRatio: 7, psRatio: 8, evEbitda: 18, profitMarginPct: 26, roePct: 28, revenueGrowthPct: 14 },
      { symbol: "P3", currency: "USD", peRatio: 28, pbRatio: 8, psRatio: 9, evEbitda: 20, profitMarginPct: 28, roePct: 30, revenueGrowthPct: 16 },
    ]);
    expect(comps.distributions.map((d) => d.metric)).toContain("P/S Ratio");
    expect(comps.distributions.map((d) => d.metric)).toContain("EV/EBITDA");

    const multi = computeMultiMethodValuation({ payload: fixture, dcf: null });
    expect(multi.methods).toHaveLength(3);

    const fsReport = buildFinancialStatementsReport(fixture);
    expect(fsReport.annual).toHaveLength(5);
    expect(fsReport.quarterly).toHaveLength(4);
    expect(fsReport.revenueCagrPct).not.toBeNull();

    const sourceMap = new Map((fixture.sourceDocuments ?? []).map((d) => [d.id, d]));
    const badClaim = auditClaimGrounding({
      statement: "Revenue grew 92.4% per secret memo",
      supportingSourceIds: ["fake_id"],
      sourceMap,
      allowedNumbers: [10],
    });
    expect(badClaim.status).toBe("unverified");

    const hit = evaluateAlertRule(
      { id: "r1", symbol: "MSFT", ruleType: "price_above", threshold: 1, enabled: true },
      fixture
    );
    expect(hit).not.toBeNull();

    recordProviderOutcome({ provider: "yahoo", ok: true, latencyMs: 120 });
    const snap = getProviderHealthSnapshot().find((p) => p.provider === "yahoo");
    expect(snap?.successCount).toBeGreaterThanOrEqual(1);

    const conflicts = detectCrossProviderConflicts({
      symbol: "MSFT",
      primaryProvider: "yahoo",
      primaryPrice: 400,
      secondaryProvider: "finnhub",
      secondaryPrice: 425,
    });
    expect(conflicts[0]?.severity).toBe("critical");
    expect(classifyFreshness(new Date().toISOString(), false)).toBe("fresh");
    expect(routeModelForTask("financial_ratios").preferredEngine).toBe("deterministic-ts");
  });
});
