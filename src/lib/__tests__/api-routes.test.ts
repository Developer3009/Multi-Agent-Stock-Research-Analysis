import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { GET as getConfigStatus } from "@/app/api/config/status/route";
import { POST as postDemoAuth } from "@/app/api/auth/demo/route";
import { POST as postLogin } from "@/app/api/auth/login/route";
import { GET as getMe } from "@/app/api/auth/me/route";
import { GET as getCompareStocks } from "@/app/api/stocks/compare/route";
import { POST as postClearCache } from "@/app/api/v1/cache/clear/route";
import { createSessionCookieValue, hashPassword } from "@/lib/auth";
import {
  createEmailUser,
  getDb,
  resetDbForTests,
  upsertOAuthUser,
} from "@/lib/db";
import { resetMemoryRateLimiterForTests } from "@/lib/rate-limit";

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "stockmind-routes-"));
const testDbPath = path.join(tempDir, "stockmind.routes.test.db");

beforeEach(() => {
  resetDbForTests();
  resetMemoryRateLimiterForTests();
  if (fs.existsSync(testDbPath)) {
    fs.rmSync(testDbPath, { force: true });
  }
  process.env.STOCKMIND_DB_PATH = testDbPath;
  process.env.AUTH_SECRET = "test-auth-secret-32-bytes-minimum";
  process.env.APP_ADMIN_EMAIL = "admin@example.com";
  process.env.LLM_ENABLED = "false";
  process.env.HERMES_CLI_ENABLED = "false";
  getDb();
});

afterAll(() => {
  resetDbForTests();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("API route security, RBAC, isolation, and validation", () => {
  it("gates /api/config/status behind authentication and redacts sensitive fields for non-admins", async () => {
    const anonRes = await getConfigStatus(
      new NextRequest("http://localhost:3000/api/config/status")
    );
    expect(anonRes.status).toBe(401);

    const user = await createEmailUser({
      email: "reader@example.com",
      name: "Reader",
      passwordHash: hashPassword("ReaderPass123!"),
    });
    const userSession = await createSessionCookieValue(user.id);
    const userReq = new NextRequest("http://localhost:3000/api/config/status", {
      headers: { Authorization: `Bearer ${userSession.cookieValue}` },
    });
    const userRes = await getConfigStatus(userReq);
    expect(userRes.status).toBe(200);
    const userJson = (await userRes.json()) as Record<string, unknown>;
    expect(userJson.secUserAgentEmail).toBeUndefined();
    expect(userJson.alphaVantageConfigured).toBeUndefined();
    expect(userJson.llmModel).toBeUndefined();
    expect(typeof userJson.llmConfigured).toBe("boolean");

    const admin = await upsertOAuthUser({
      email: "admin@example.com",
      name: "Admin",
      provider: "google",
      verifiedEmail: true,
    });
    const adminSession = await createSessionCookieValue(admin.id);
    const adminReq = new NextRequest("http://localhost:3000/api/config/status", {
      headers: { Authorization: `Bearer ${adminSession.cookieValue}` },
    });
    const adminRes = await getConfigStatus(adminReq);
    expect(adminRes.status).toBe(200);
    const adminJson = (await adminRes.json()) as Record<string, unknown>;
    expect(adminJson.secUserAgentEmail).toBe("admin@example.com");
    expect(adminJson.alphaVantageConfigured).toBe(false);
  });

  it("requires auth, rate-limits, and validates timeframe on /api/stocks/compare", async () => {
    const anonRes = await getCompareStocks(
      new NextRequest("http://localhost:3000/api/stocks/compare?symbols=MSFT,AAPL")
    );
    expect(anonRes.status).toBe(401);

    const user = await createEmailUser({
      email: "compare@example.com",
      name: "Compare User",
      passwordHash: hashPassword("ComparePass123!"),
    });
    const session = await createSessionCookieValue(user.id);

    const badTfRes = await getCompareStocks(
      new NextRequest(
        "http://localhost:3000/api/stocks/compare?symbols=MSFT,AAPL&timeframe=INVALID&mode=simulated",
        { headers: { Authorization: `Bearer ${session.cookieValue}` } }
      )
    );
    expect(badTfRes.status).toBe(400);

    const okRes = await getCompareStocks(
      new NextRequest(
        "http://localhost:3000/api/stocks/compare?symbols=TCS.NS,RELIANCE.NS&timeframe=3M&mode=simulated",
        { headers: { Authorization: `Bearer ${session.cookieValue}` } }
      )
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("X-RateLimit-Limit")).toBe("30");
    const okJson = (await okRes.json()) as {
      peers: Array<{ quote: { symbol: string } }>;
    };
    expect(okJson.peers.map((p) => p.quote.symbol)).toEqual([
      "TCS.NS",
      "RELIANCE.NS",
    ]);
  });

  it("restricts /api/v1/cache/clear to admins and rejects missing Origin/Referer CSRF", async () => {
    const missingOriginRes = await postLogin(
      new NextRequest("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "a@b.com", password: "password123" }),
      })
    );
    expect(missingOriginRes.status).toBe(403);

    const user = await createEmailUser({
      email: "nonadmin@example.com",
      name: "Standard User",
      passwordHash: hashPassword("UserPass123!"),
    });
    const userSession = await createSessionCookieValue(user.id);

    const forbiddenRes = await postClearCache(
      new NextRequest("http://localhost:3000/api/v1/cache/clear", {
        method: "POST",
        headers: {
          Origin: "http://localhost:3000",
          Authorization: `Bearer ${userSession.cookieValue}`,
        },
      })
    );
    expect(forbiddenRes.status).toBe(403);

    const admin = await upsertOAuthUser({
      email: "admin@example.com",
      name: "Admin",
      provider: "google",
      verifiedEmail: true,
    });
    const adminSession = await createSessionCookieValue(admin.id);

    const okRes = await postClearCache(
      new NextRequest("http://localhost:3000/api/v1/cache/clear", {
        method: "POST",
        headers: {
          Origin: "http://localhost:3000",
          Authorization: `Bearer ${adminSession.cookieValue}`,
        },
      })
    );
    expect(okRes.status).toBe(200);
  });

  it("issues isolated temporary accounts on /api/auth/demo and omits adminEmail on /api/auth/me", async () => {
    const req1 = new NextRequest("http://localhost:3000/api/auth/demo", {
      method: "POST",
      headers: { Origin: "http://localhost:3000" },
    });
    const req2 = new NextRequest("http://localhost:3000/api/auth/demo", {
      method: "POST",
      headers: { Origin: "http://localhost:3000" },
    });

    const res1 = await postDemoAuth(req1);
    const res2 = await postDemoAuth(req2);
    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);

    const j1 = (await res1.json()) as { user: { email: string; role: string } };
    const j2 = (await res2.json()) as { user: { email: string; role: string } };
    expect(j1.user.role).toBe("user");
    expect(j2.user.role).toBe("user");
    expect(j1.user.email).not.toBe(j2.user.email);
    expect(j1.user.email).toMatch(/^demo-[a-f0-9]+@demo\.lucidtrade\.local$/);

    const meRes = await getMe(new NextRequest("http://localhost:3000/api/auth/me"));
    expect(meRes.status).toBe(200);
    const meJson = (await meRes.json()) as Record<string, unknown>;
    expect(meJson.adminEmail).toBeUndefined();
  });
});
