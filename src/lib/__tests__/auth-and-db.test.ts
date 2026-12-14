import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  createSessionCookieValue,
  deleteSessionByCookieValue,
  getUserFromCookieValue,
  hashPassword,
  revokeAllUserSessionsAndBlacklist,
  revokeOtherUserSessionsAndBlacklist,
  revokeSessionAndBlacklist,
  verifyPassword,
  verifySessionContextFromToken,
} from "@/lib/auth";
import { verifySessionJwt } from "@/lib/jwt";
import {
  addUserWatchlistItem,
  clearMarketCache,
  countTodayUserResearchJobs,
  createEmailUser,
  deleteUserResearchJob,
  findUserByEmail,
  getCachedMarketPayload,
  getDb,
  getUserProviderMode,
  getUserResearchJobWithReport,
  insertUserResearchJob,
  listActiveUserSessions,
  listUserResearchJobs,
  listUserWatchlist,
  removeUserWatchlistItem,
  resetDbForTests,
  setCachedMarketPayload,
  setUserProviderMode,
  updateUserName,
  upsertOAuthUser,
} from "@/lib/db";
import type { ResearchJobRecord, StockDetailPayload } from "@/types/stock";

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "stockmind-test-"));
const testDbPath = path.join(tempDir, "stockmind.test.db");

beforeEach(() => {
  resetDbForTests();
  if (fs.existsSync(testDbPath)) {
    fs.rmSync(testDbPath, { force: true });
  }
  process.env.STOCKMIND_DB_PATH = testDbPath;
  process.env.AUTH_SECRET = "test-auth-secret-32-bytes-minimum";
  getDb();
});

afterAll(() => {
  resetDbForTests();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("Auth helpers and SQLite persistence", () => {
  it("hashes and verifies passwords with scrypt timing-safe check", () => {
    const hash = hashPassword("StockMind#2026");
    expect(hash).toContain(":");
    expect(verifyPassword("StockMind#2026", hash)).toBe(true);
    expect(verifyPassword("wrong-password", hash)).toBe(false);
    expect(verifyPassword("StockMind#2026", "malformed")).toBe(false);
  });

  it("creates email and OAuth users, seeds starter workspace, and updates on repeat OAuth", async () => {
    const emailUser = await createEmailUser({
      email: "  Researcher@Example.COM ",
      name: "Ada Researcher",
      passwordHash: hashPassword("Secret123!"),
    });
    expect(emailUser.email).toBe("researcher@example.com");
    expect(emailUser.provider).toBe("email");
    expect((await findUserByEmail("RESEARCHER@EXAMPLE.COM"))?.id).toBe(emailUser.id);
    expect((await listUserWatchlist(emailUser.id)).length).toBeGreaterThanOrEqual(4);
    expect(await getUserProviderMode(emailUser.id)).toBe("auto");

    const oauthFirst = await upsertOAuthUser({
      email: "divyeshlaptopa15@gmail.com",
      name: "Divyesh",
      provider: "google",
      avatarUrl: "https://example.com/avatar1.png",
    });
    expect(oauthFirst.provider).toBe("google");

    const oauthRepeat = await upsertOAuthUser({
      email: "DIVYESHLAPTOPA15@GMAIL.COM",
      name: "Divyesh Updated",
      provider: "google",
      avatarUrl: null,
    });
    expect(oauthRepeat.id).toBe(oauthFirst.id);
    expect(oauthRepeat.name).toBe("Divyesh Updated");
    expect(oauthRepeat.custom_name_set).toBe(0);
    expect(oauthRepeat.avatar_url).toBe("https://example.com/avatar1.png");

    const renamed = await updateUserName(oauthRepeat.id, "Divyesh Custom");
    expect(renamed?.name).toBe("Divyesh Custom");
    expect(renamed?.custom_name_set).toBe(1);

    const oauthAfterCustom = await upsertOAuthUser({
      email: "divyeshlaptopa15@gmail.com",
      name: "Google Default Name",
      provider: "google",
      avatarUrl: null,
    });
    expect(oauthAfterCustom.name).toBe("Divyesh Custom");
    expect(oauthAfterCustom.custom_name_set).toBe(1);
  });

  it("issues signed session cookies, rejects tampered tokens, and deletes sessions on logout", async () => {
    const user = await upsertOAuthUser({
      email: "session.user@example.com",
      name: "Session User",
      provider: "demo",
    });

    const { cookieValue } = await createSessionCookieValue(user.id);
    expect(cookieValue.split(".")).toHaveLength(3);
    const claims = await verifySessionJwt(
      cookieValue,
      "test-auth-secret-32-bytes-minimum"
    );
    expect(claims?.sub).toBe(user.id);
    expect(claims?.iss).toBe("lucid-trade-ai");
    expect((await getUserFromCookieValue(cookieValue))?.id).toBe(user.id);

    const tampered = `${cookieValue.slice(0, -4)}ffff`;
    expect(await getUserFromCookieValue(tampered)).toBeNull();
    expect(await getUserFromCookieValue(undefined)).toBeNull();

    await deleteSessionByCookieValue(cookieValue);
    expect(await getUserFromCookieValue(cookieValue)).toBeNull();
  });

  it("supports active session listing, individual revocation, and sign-out-everywhere", async () => {
    const user = await upsertOAuthUser({
      email: "multidevice@example.com",
      name: "Multi Device",
      provider: "email",
    });

    const s1 = await createSessionCookieValue(user.id, {
      userAgent: "Chrome Linux",
      ipAddress: "127.0.0.1",
    });
    const s2 = await createSessionCookieValue(user.id, {
      userAgent: "Firefox Mac",
      ipAddress: "10.0.0.2",
    });
    const s3 = await createSessionCookieValue(user.id, {
      userAgent: "Safari iOS",
      ipAddress: "10.0.0.3",
    });

    expect((await verifySessionContextFromToken(s1.cookieValue))?.session.id).toBe(
      s1.sessionId
    );
    expect((await verifySessionContextFromToken(s2.cookieValue))?.session.id).toBe(
      s2.sessionId
    );

    const revokedOne = await revokeSessionAndBlacklist(user.id, s2.sessionId);
    expect(revokedOne).toBe(true);
    expect(await getUserFromCookieValue(s2.cookieValue)).toBeNull();
    expect((await getUserFromCookieValue(s1.cookieValue))?.id).toBe(user.id);
    const activeAfterSingleRevoke = await listActiveUserSessions(user.id);
    expect(new Set(activeAfterSingleRevoke.map((r) => r.id))).toEqual(
      new Set([s1.sessionId, s3.sessionId])
    );

    const revokedOthers = await revokeOtherUserSessionsAndBlacklist(
      user.id,
      s1.sessionId
    );
    expect(revokedOthers).toContain(s3.sessionId);
    expect(await getUserFromCookieValue(s3.cookieValue)).toBeNull();
    expect((await getUserFromCookieValue(s1.cookieValue))?.id).toBe(user.id);

    const revokedAll = await revokeAllUserSessionsAndBlacklist(user.id);
    expect(revokedAll).toContain(s1.sessionId);
    expect(await getUserFromCookieValue(s1.cookieValue)).toBeNull();
  });

  it("isolates watchlist items and settings per user", async () => {
    const userA = await createEmailUser({
      email: "usera@example.com",
      name: "User A",
      passwordHash: hashPassword("pass-a-123"),
    });
    const userB = await createEmailUser({
      email: "userb@example.com",
      name: "User B",
      passwordHash: hashPassword("pass-b-123"),
    });

    await addUserWatchlistItem({
      userId: userA.id,
      symbol: "pltr",
      companyName: "Palantir Technologies",
      exchange: "NYSE",
    });

    expect((await listUserWatchlist(userA.id)).some((row) => row.symbol === "PLTR")).toBe(
      true
    );
    expect((await listUserWatchlist(userB.id)).some((row) => row.symbol === "PLTR")).toBe(
      false
    );

    expect(await removeUserWatchlistItem(userB.id, "PLTR")).toBe(false);
    expect(await removeUserWatchlistItem(userA.id, "PLTR")).toBe(true);

    await setUserProviderMode(userA.id, "simulated");
    expect(await getUserProviderMode(userA.id)).toBe("simulated");
    expect(await getUserProviderMode(userB.id)).toBe("auto");
  });

  it("isolates research jobs and persisted reports per user", async () => {
    const userA = await createEmailUser({
      email: "joba@example.com",
      name: "Job User A",
      passwordHash: hashPassword("pass-job-a"),
    });
    const userB = await createEmailUser({
      email: "jobb@example.com",
      name: "Job User B",
      passwordHash: hashPassword("pass-job-b"),
    });

    const job: ResearchJobRecord = {
      id: "job-test-1",
      symbol: "NVDA",
      companyName: "NVIDIA Corp.",
      periodDays: 90,
      timeframe: "3M",
      status: "COMPLETED",
      citationsCount: 4,
      wallTimeSec: 1.2,
      dataAsOf: new Date().toISOString(),
      source: "simulated",
      includeFilings: true,
      createdAt: new Date().toISOString(),
    };
    const reportPayload = {
      quote: { symbol: "NVDA", name: "NVIDIA Corp." },
      timeframe: "3M",
      source: "simulated",
    } as unknown as StockDetailPayload;

    await insertUserResearchJob({ userId: userA.id, job, report: reportPayload });

    expect(await listUserResearchJobs(userA.id)).toHaveLength(1);
    expect(await listUserResearchJobs(userB.id)).toHaveLength(0);
    expect(await countTodayUserResearchJobs(userA.id)).toBe(1);
    expect(await countTodayUserResearchJobs(userB.id)).toBe(0);

    const loadedA = await getUserResearchJobWithReport(userA.id, job.id);
    expect(loadedA?.job.symbol).toBe("NVDA");
    expect(loadedA?.report?.quote.symbol).toBe("NVDA");
    expect(await getUserResearchJobWithReport(userB.id, job.id)).toBeNull();

    expect(await deleteUserResearchJob(userB.id, job.id)).toBe(false);
    expect(await deleteUserResearchJob(userA.id, job.id)).toBe(true);
    expect(await listUserResearchJobs(userA.id)).toHaveLength(0);
  });

  it("caches market payloads with TTL and clears them cleanly", async () => {
    const payload = {
      quote: { symbol: "AAPL", name: "Apple Inc." },
      timeframe: "3M",
      source: "simulated",
    } as unknown as StockDetailPayload;

    await setCachedMarketPayload({
      cacheKey: "AAPL:3M:auto",
      symbol: "AAPL",
      timeframe: "3M",
      source: "simulated",
      payload,
      ttlMinutes: 15,
    });

    const hit = await getCachedMarketPayload("AAPL:3M:auto");
    expect(hit?.quote.symbol).toBe("AAPL");

    await setCachedMarketPayload({
      cacheKey: "AAPL:1M:auto",
      symbol: "AAPL",
      timeframe: "1M",
      source: "simulated",
      payload,
      ttlMinutes: -1,
    });
    expect(await getCachedMarketPayload("AAPL:1M:auto")).toBeNull();

    expect(await clearMarketCache()).toBe(1);
    expect(await getCachedMarketPayload("AAPL:3M:auto")).toBeNull();
  });
});
