import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { runMultiAgentResearch } from "@/lib/agents/orchestrator";
import {
  createSessionCookieValue,
  deleteSessionByCookieValue,
  getUserFromCookieValue,
  hashPassword,
  isAdminUser,
  resolveSessionTtlDays,
} from "@/lib/auth";
import {
  createEmailUser,
  createSessionRecord,
  findSessionById,
  findUserByEmail,
  getDb,
  listUserAuditLogs,
  recordAuditLog,
  resetDbForTests,
  revokeExpiredSessionIfUnchanged,
  rotateSessionToken,
  upsertOAuthUser,
} from "@/lib/db";
import { getJwtAuthSecret } from "@/lib/jwt";
import { getStockAnalysisPayload } from "@/lib/market-data/provider";
import {
  checkRateLimit,
  getClientIp,
  resetMemoryRateLimiterForTests,
} from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/security";
import { normalizeTickerSymbol, validateEmailAddress } from "@/lib/validate";

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "stockmind-sec-"));
const testDbPath = path.join(tempDir, "stockmind.sec.test.db");

beforeEach(() => {
  resetDbForTests();
  resetMemoryRateLimiterForTests();
  if (fs.existsSync(testDbPath)) {
    fs.rmSync(testDbPath, { force: true });
  }
  process.env.STOCKMIND_DB_PATH = testDbPath;
  process.env.AUTH_SECRET = "test-auth-secret-32-bytes-minimum";
  process.env.LLM_ENABLED = "false";
  process.env.HERMES_CLI_ENABLED = "false";
  delete process.env.SESSION_TTL_DAYS;
  delete process.env.TRUST_PROXY_HEADERS;
  getDb();
});

afterAll(() => {
  resetDbForTests();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("Security, rate limiter, audit logs, RBAC, and SSE progress callbacks", () => {
  it("enforces window limits in checkRateLimit and tracks remaining quota", async () => {
    const r1 = await checkRateLimit({ key: "test-login", limit: 2, windowSeconds: 60 });
    const r2 = await checkRateLimit({ key: "test-login", limit: 2, windowSeconds: 60 });
    const r3 = await checkRateLimit({ key: "test-login", limit: 2, windowSeconds: 60 });

    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(1);
    expect(r2.allowed).toBe(true);
    expect(r2.remaining).toBe(0);
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it("enforces same-origin CSRF checks while permitting Bearer clients", async () => {
    const sameOriginReq = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { Origin: "http://localhost:3000" },
    });
    expect(verifySameOrigin(sameOriginReq)).toBeNull();

    const evilReq = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { Origin: "https://evil.example" },
    });
    const rejected = verifySameOrigin(evilReq);
    expect(rejected?.status).toBe(403);

    const missingOriginReq = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
    });
    expect(verifySameOrigin(missingOriginReq)?.status).toBe(403);

    const bearerCrossOrigin = new NextRequest("http://localhost:3000/api/v1/research", {
      method: "POST",
      headers: {
        Origin: "https://external-client.example",
        Authorization: "Bearer header.payload.sig",
      },
    });
    expect(verifySameOrigin(bearerCrossOrigin)).toBeNull();
  });

  it("enforces verified RBAC roles, blocks unverified admin signup promotion, and persists audit logs", async () => {
    process.env.APP_ADMIN_EMAIL = "admin@example.com";

    // Unverified password signup MUST stay standard 'user' even for admin email
    const unverifiedEmailUser = await createEmailUser({
      email: "admin@example.com",
      name: "Unverified Candidate",
      passwordHash: hashPassword("AdminPass123!"),
    });
    expect(isAdminUser(unverifiedEmailUser)).toBe(false);

    // Demo login NEVER grants admin
    const demoUser = await upsertOAuthUser({
      email: "demo-123456@demo.lucidtrade.local",
      name: "Demo Researcher",
      provider: "demo",
    });
    expect(isAdminUser(demoUser)).toBe(false);

    // Unverified Google profile stays 'user'
    const unverifiedOAuth = await upsertOAuthUser({
      email: "admin@example.com",
      name: "OAuth Candidate",
      provider: "google",
      verifiedEmail: false,
    });
    expect(isAdminUser(unverifiedOAuth)).toBe(false);

    // Verified Google OAuth grants 'admin' for APP_ADMIN_EMAIL, clears password_hash, and revokes prior sessions
    const preOAuthSession = await createSessionCookieValue(unverifiedEmailUser.id);
    expect((await getUserFromCookieValue(preOAuthSession.cookieValue))?.id).toBe(
      unverifiedEmailUser.id
    );

    const verifiedAdmin = await upsertOAuthUser({
      email: "admin@example.com",
      name: "Verified Admin",
      provider: "google",
      verifiedEmail: true,
    });
    expect(isAdminUser(verifiedAdmin)).toBe(true);
    expect(verifiedAdmin.password_hash).toBeNull();
    expect(await getUserFromCookieValue(preOAuthSession.cookieValue)).toBeNull();

    const regularUser = await createEmailUser({
      email: "reader@example.com",
      name: "Reader User",
      passwordHash: hashPassword("ReaderPass123!"),
    });
    expect(regularUser.role).toBe("user");

    await recordAuditLog({
      userId: verifiedAdmin.id,
      action: "ADMIN_LOGIN",
      status: "SUCCESS",
      ipAddress: "10.0.0.1",
      requestId: "req-admin",
      details: { method: "google" },
    });

    await recordAuditLog({
      userId: regularUser.id,
      action: "AUTH_LOGIN",
      status: "SUCCESS",
      ipAddress: "127.0.0.1",
      requestId: "req-123",
      details: { method: "email" },
    });

    const logs = await listUserAuditLogs(regularUser.id, 10);
    expect(logs).toHaveLength(1);
    expect(logs[0].user_id).toBe(regularUser.id);
    expect(logs[0].action).toBe("AUTH_LOGIN");
    expect(logs[0].request_id).toBe("req-123");
  });

  it("keeps pre-upgrade password accounts as non-admin on SQLite migration", async () => {
    resetDbForTests();
    fs.rmSync(testDbPath, { force: true });
    process.env.APP_ADMIN_EMAIL = "legacy.admin@example.com";

    // Create a legacy pre-role users table
    const legacy = new DatabaseSync(testDbPath);
    legacy.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        password_hash TEXT,
        provider TEXT NOT NULL DEFAULT 'email',
        avatar_url TEXT,
        custom_name_set INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        last_login_at TEXT NOT NULL
      );
      INSERT INTO users (id, email, name, password_hash, provider, created_at, last_login_at)
      VALUES ('legacy-1', 'legacy.admin@example.com', 'Legacy User', 'salt:hash', 'email', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
    `);
    legacy.close();

    getDb();
    const migrated = await findUserByEmail("legacy.admin@example.com");
    expect(isAdminUser(migrated)).toBe(false);
  });

  it("enforces conditional JTI rotation, conditional expiry cleanup, and legacy cookie logout", async () => {
    const user = await createEmailUser({
      email: "rotate@example.com",
      name: "Rotate Tester",
      passwordHash: hashPassword("RotatePass123!"),
    });
    const issued = await createSessionCookieValue(user.id);

    // Wrong expectedJti must reject
    expect(
      await rotateSessionToken({
        sessionId: issued.sessionId,
        expectedJti: "wrong-jti",
        jti: "new-jti",
        tokenHash: "new-hash",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      })
    ).toBe(false);

    // Matching expectedJti succeeds once, second attempt with old JTI fails
    expect(
      await rotateSessionToken({
        sessionId: issued.sessionId,
        expectedJti: issued.claims.jti,
        jti: "jti-2",
        tokenHash: "hash-2",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      })
    ).toBe(true);
    expect(
      await rotateSessionToken({
        sessionId: issued.sessionId,
        expectedJti: issued.claims.jti,
        jti: "jti-3",
        tokenHash: "hash-3",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      })
    ).toBe(false);

    // Conditional expiry cleanup skips if expiresAt changed concurrently
    const pastIso = new Date(Date.now() - 5000).toISOString();
    await createSessionRecord({
      id: "exp-sid-1",
      userId: user.id,
      tokenHash: "exp-hash-1",
      jti: "exp-jti-1",
      expiresAt: pastIso,
      createdAt: pastIso,
    });
    expect(
      await revokeExpiredSessionIfUnchanged({
        userId: user.id,
        sessionId: "exp-sid-1",
        expectedJti: "other-jti",
        expectedExpiresAt: pastIso,
      })
    ).toBe(false);
    expect(
      await revokeExpiredSessionIfUnchanged({
        userId: user.id,
        sessionId: "exp-sid-1",
        expectedJti: "exp-jti-1",
        expectedExpiresAt: pastIso,
      })
    ).toBe(true);

    // Legacy opaque cookie is rejected for auth, but revoked cleanly on logout
    const rawLegacy = "legacyrawtokenhex0123456789";
    const legacyHash = crypto.createHash("sha256").update(rawLegacy).digest("hex");
    const legacySig = crypto
      .createHmac("sha256", "test-auth-secret-32-bytes-minimum")
      .update(rawLegacy)
      .digest("hex");
    const legacyCookie = `${rawLegacy}.${legacySig}`;
    await createSessionRecord({
      id: "legacy-sid-1",
      userId: user.id,
      tokenHash: legacyHash,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      createdAt: new Date().toISOString(),
    });
    expect(await getUserFromCookieValue(legacyCookie)).toBeNull();
    await deleteSessionByCookieValue(legacyCookie);
    expect((await findSessionById("legacy-sid-1"))?.revoked_at).not.toBeNull();
  });

  it("validates SESSION_TTL_DAYS, production AUTH_SECRET requirement, and untrusted X-Forwarded-For", () => {
    expect(resolveSessionTtlDays()).toBe(7);
    process.env.SESSION_TTL_DAYS = "14";
    expect(resolveSessionTtlDays()).toBe(14);
    for (const bad of ["0", "-3", "NaN", "999", "1.5"]) {
      process.env.SESSION_TTL_DAYS = bad;
      expect(() => resolveSessionTtlDays()).toThrow();
    }
    delete process.env.SESSION_TTL_DAYS;

    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.AUTH_SECRET;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      process.env.AUTH_SECRET = "   ";
      expect(() => getJwtAuthSecret()).toThrow(/AUTH_SECRET/);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
      process.env.AUTH_SECRET = prevSecret;
    }

    const spoofedReq = new NextRequest("http://localhost:3000/api/auth/login", {
      headers: { "x-forwarded-for": "203.0.113.9" },
    });
    expect(getClientIp(spoofedReq)).toBe("direct-client");

    process.env.TRUST_PROXY_HEADERS = "true";
    expect(getClientIp(spoofedReq)).toBe("203.0.113.9");
  });

  it("validates ticker symbols and email addresses cleanly", () => {
    expect(normalizeTickerSymbol(" msft ")).toBe("MSFT");
    expect(normalizeTickerSymbol("TCS.NS")).toBe("TCS.NS");
    expect(normalizeTickerSymbol("M&M.NS")).toBe("M&M.NS");
    expect(normalizeTickerSymbol("bad ticker!")).toBeNull();
    expect(validateEmailAddress(" User@Example.COM ")).toBe("user@example.com");
    expect(validateEmailAddress("invalid-email")).toBeNull();
  });

  it("emits live agent progress events before orchestration completes", async () => {
    const payload = await getStockAnalysisPayload("AAPL", "3M", "simulated");
    const events: Array<{ agent: string; status: string }> = [];

    let releaseTech!: () => void;
    const techGate = new Promise<void>((resolve) => {
      releaseTech = resolve;
    });
    let notifyTechStarted!: () => void;
    const techStarted = new Promise<void>((resolve) => {
      notifyTechStarted = resolve;
    });

    process.env.LLM_ENABLED = "true";
    process.env.LLM_API_KEY = "test-nim-key";
    process.env.HERMES_CLI_ENABLED = "false";

    const okJsonResponse = (obj: Record<string, unknown>) =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(obj) } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );

    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const bodyStr = typeof init?.body === "string" ? init.body : "";
      if (bodyStr.includes("Summarize descriptive historical technical indicators")) {
        notifyTechStarted();
        await techGate;
        return okJsonResponse({
          summary: "Held technical summary.",
          highlights: ["RSI balanced"],
          evidence_ids: [],
          confidence: "medium",
          warnings: [],
        });
      }
      return okJsonResponse({
        summary: "Specialist output.",
        highlights: ["Checked"],
        evidence_ids: [],
        confidence: "medium",
        warnings: [],
      });
    });

    try {
      const runPromise = runMultiAgentResearch({
        jobId: "job-sse-1",
        payload,
        includeFilings: true,
        onProgress: (ev) => events.push({ agent: ev.agent, status: ev.status }),
      });

      await techStarted;
      expect(
        events.some((e) => e.agent === "SUPERVISOR" && e.status === "START")
      ).toBe(true);
      expect(events.some((e) => e.agent === "CITATION_GATE")).toBe(false);

      releaseTech();
      await runPromise;

      expect(events.some((e) => e.agent === "TECHNICAL_AGENT")).toBe(true);
      expect(
        events.some((e) => e.agent === "CITATION_GATE" && e.status === "GATE")
      ).toBe(true);
    } finally {
      vi.restoreAllMocks();
      delete process.env.LLM_API_KEY;
      process.env.LLM_ENABLED = "false";
    }
  });
});
