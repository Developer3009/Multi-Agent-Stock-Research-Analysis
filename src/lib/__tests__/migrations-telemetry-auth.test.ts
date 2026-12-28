import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  generateResetToken,
  hashPassword,
  verifyPassword,
  verifyPasswordConstantTime,
} from "@/lib/auth";
import {
  clearAssistantMessages,
  consumePasswordResetToken,
  createPasswordResetToken,
  createSessionRecord,
  createEmailUser,
  findSessionById,
  findUserByEmail,
  getAdminOverviewStats,
  initializeDatabase,
  listAppliedMigrations,
  listAssistantMessages,
  listRecentTelemetryRuns,
  listUserPredictions,
  listUserScenarios,
  recordPredictionSnapshot,
  recordTelemetryRun,
  resetDbForTests,
  saveAssistantMessage,
  saveScenarioSimulation,
  updatePredictionEvaluation,
} from "@/lib/db";
import { estimateLlmCostUsd, summarizeTelemetryRuns } from "@/lib/telemetry";

describe("Migrations, Telemetry, Intelligence Persistence & Password Reset", () => {
  let tmpDir = "";
  const origDbPath = process.env.STOCKMIND_DB_PATH;
  const origDbUrl = process.env.DATABASE_URL;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "lucid-adv-"));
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
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("applies versioned migrations idempotently and reports admin overview stats", async () => {
    const migrations = await listAppliedMigrations();
    expect(migrations.map((m) => m.version)).toEqual([
      "001_baseline_core",
      "002_intelligence_and_accountability",
      "003_copilot_and_telemetry",
      "004_password_reset_tokens",
      "005_job_queue_and_snapshots",
      "006_evidence_claims_and_alerts",
      "007_portfolios_and_backtests",
      "008_filings_and_events",
    ]);

    const overview = await getAdminOverviewStats();
    expect(overview.databaseKind).toBe("sqlite");
    expect(overview.migrations).toHaveLength(8);
    expect(overview.counts.research_jobs).toBe(0);
    expect(overview.counts.research_job_queue).toBe(0);
  });

  it("persists predictions, scenarios, copilot messages, and telemetry percentiles", async () => {
    const user = await createEmailUser({
      email: "tester@example.com",
      name: "Test User",
      passwordHash: hashPassword("StrongPass123!"),
    });

    const predId = await recordPredictionSnapshot({
      userId: user.id,
      jobId: null,
      symbol: "MSFT",
      baselinePrice: 400,
      signalBias: "Bullish",
      compositeScore: 76,
    });
    expect(await updatePredictionEvaluation({ id: predId, userId: user.id, actualPrice: 420, actualReturnPct: 5, directionalHit: true })).toBe(true);
    const preds = await listUserPredictions(user.id);
    expect(preds[0].directional_hit).toBe(1);

    await saveScenarioSimulation({
      userId: user.id,
      symbol: "MSFT",
      inputs: { revenueDeltaPct: -10 },
      result: { combinedIllustrativeImpactPct: -8.2 },
    });
    expect(await listUserScenarios(user.id)).toHaveLength(1);

    await saveAssistantMessage({
      userId: user.id,
      symbol: "MSFT",
      role: "user",
      content: "Summarize risks",
    });
    expect(await listAssistantMessages(user.id, "MSFT")).toHaveLength(1);
    expect(await clearAssistantMessages(user.id, "MSFT")).toBe(1);

    await recordTelemetryRun({
      jobId: null,
      symbol: "MSFT",
      engine: "gemini",
      model: "gemini-2.5-flash-lite",
      wallTimeMs: 420,
      inputTokens: 1000,
      outputTokens: 500,
      estimatedCostUsd: estimateLlmCostUsd("gemini", 1000, 500),
      cacheHit: false,
      retriesUsed: 1,
      llmCalls: 2,
      fallbackCalls: 0,
      status: "COMPLETED",
    });
    const runs = await listRecentTelemetryRuns(10);
    const summary = summarizeTelemetryRuns(runs);
    expect(summary.totalRuns).toBe(1);
    expect(summary.p50WallTimeMs).toBe(420);
    expect(summary.totalEstimatedCostUsd).toBeGreaterThan(0);
  });

  it("enforces single-use password reset tokens, revokes all sessions, and uses constant-time checks", async () => {
    const user = await createEmailUser({
      email: "reset@example.com",
      name: "Reset User",
      passwordHash: hashPassword("OldPassword123!"),
    });

    await createSessionRecord({
      id: "sess-1",
      userId: user.id,
      tokenHash: "hash-1",
      expiresAt: new Date(Date.now() + 86400_000).toISOString(),
      createdAt: new Date().toISOString(),
    });

    // Unknown user hash still runs constant-time dummy scrypt
    expect(verifyPasswordConstantTime("anything", null)).toBe(false);

    const { tokenHash } = generateResetToken();
    await createPasswordResetToken({ userId: user.id, tokenHash, ttlMinutes: 30 });

    const first = await consumePasswordResetToken({
      tokenHash,
      newPasswordHash: hashPassword("NewStrongPass999!"),
    });
    expect(first.ok).toBe(true);

    // Replay rejected
    const replay = await consumePasswordResetToken({
      tokenHash,
      newPasswordHash: hashPassword("AnotherPass888!"),
    });
    expect(replay.ok).toBe(false);

    // Updated password works & prior session revoked
    const refreshed = await findUserByEmail("reset@example.com");
    expect(verifyPassword("NewStrongPass999!", refreshed!.password_hash!)).toBe(true);
    expect(verifyPassword("OldPassword123!", refreshed!.password_hash!)).toBe(false);

    const oldSession = await findSessionById("sess-1");
    expect(oldSession?.revoked_at).not.toBeNull();
  });
});
