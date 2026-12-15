import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { GET as getLiveStream } from "@/app/api/v1/stocks/[symbol]/stream/route";
import { createSessionCookieValue, hashPassword } from "@/lib/auth";
import { createEmailUser, getDb, resetDbForTests } from "@/lib/db";
import {
  applyLiveTickToBars,
  computeIntradayPrediction,
  computeOpeningRange,
  computeSessionVwap,
} from "@/lib/intraday-forecast";
import { resetMemoryRateLimiterForTests } from "@/lib/rate-limit";
import { getLiveTickSnapshot, publishLiveTickSnapshot } from "@/lib/redis";
import type { OHLCVBar } from "@/types/stock";

function makeIntradayBars(count = 75, basePrice = 2600): OHLCVBar[] {
  const bars: OHLCVBar[] = [];
  let price = basePrice;
  const startMs = Date.parse("2026-12-15T09:15:00Z");

  for (let i = 0; i < count; i++) {
    const dt = new Date(startMs + i * 60_000).toISOString().slice(0, 16).replace("T", " ");
    const drift = i >= 15 ? 1.4 : ((i % 3) - 1) * 0.4;
    const open = price;
    const close = Math.round((open + drift) * 100) / 100;
    const high = Math.round((Math.max(open, close) + 1.2) * 100) / 100;
    const low = Math.round((Math.min(open, close) - 1.0) * 100) / 100;
    bars.push({
      time: dt,
      open,
      high,
      low,
      close,
      volume: i === count - 1 ? 45000 : 12000 + (i % 5) * 1500,
    });
    price = close;
  }
  return bars;
}

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "stockmind-live-"));
const testDbPath = path.join(tempDir, "stockmind.live.test.db");

beforeEach(() => {
  resetDbForTests();
  resetMemoryRateLimiterForTests();
  if (fs.existsSync(testDbPath)) fs.rmSync(testDbPath, { force: true });
  process.env.STOCKMIND_DB_PATH = testDbPath;
  process.env.AUTH_SECRET = "test-auth-secret-32-bytes-minimum";
  getDb();
});

afterAll(() => {
  resetDbForTests();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("Intraday VWAP/ORB forecast & live stream", () => {
  it("computes Session VWAP, ORB breakout, and valid 15m/60m forecasts", () => {
    const bars = makeIntradayBars(120, 2600);
    const vwap = computeSessionVwap(bars);
    expect(vwap.series).toHaveLength(120);
    expect(vwap.vwap).toBeGreaterThan(2600);
    expect(vwap.vwapUpper1).toBeGreaterThan(vwap.vwap);
    expect(vwap.vwapLower1).toBeLessThan(vwap.vwap);

    const orb = computeOpeningRange(bars, 1);
    expect(orb.orbHigh).not.toBeNull();
    expect(orb.orbLow).not.toBeNull();
    expect(orb.orbState).toBe("Above ORB High");

    const { vwapSeries, prediction } = computeIntradayPrediction(bars);
    expect(vwapSeries).toHaveLength(120);
    expect(prediction.horizons).toHaveLength(2);
    for (const h of prediction.horizons) {
      expect(h.confidence).not.toBe("insufficient");
      expect(h.bearPrice).toBeLessThanOrEqual(h.basePrice);
      expect(h.basePrice).toBeLessThanOrEqual(h.bullPrice);
      expect(h.probabilityUpPct).toBeGreaterThanOrEqual(18);
      expect(h.probabilityUpPct).toBeLessThanOrEqual(82);
    }
    expect(prediction.volumeSurgeRatio).toBeGreaterThan(2);
  });

  it("updates active candle on same-minute tick and starts new candle on next minute", () => {
    const bars = makeIntradayBars(10, 100);
    const lastTimeIso = `${bars[bars.length - 1].time.replace(" ", "T")}:15.000Z`;
    const sameMin = applyLiveTickToBars(bars, 112.5, 50000, lastTimeIso);
    expect(sameMin).toHaveLength(10);
    expect(sameMin[sameMin.length - 1].close).toBe(112.5);
    expect(sameMin[sameMin.length - 1].high).toBe(112.5);

    const nextMinIso = "2026-12-15T10:30:05.000Z";
    const rolled = applyLiveTickToBars(sameMin, 113.2, 2200, nextMinIso);
    expect(rolled).toHaveLength(11);
    expect(rolled[rolled.length - 1].time).toBe("2026-12-15 10:30");
    expect(rolled[rolled.length - 1].open).toBe(112.5);
    expect(rolled[rolled.length - 1].close).toBe(113.2);
  });

  it("gates /api/v1/stocks/[symbol]/stream and prefers Redis WebSocket ticks when present", async () => {
    const anon = await getLiveStream(
      new NextRequest("http://localhost:3000/api/v1/stocks/TCS.NS/stream?oneshot=1"),
      { params: Promise.resolve({ symbol: "TCS.NS" }) }
    );
    expect(anon.status).toBe(401);

    const user = await createEmailUser({
      email: "livetrader@example.com",
      name: "Live Trader",
      passwordHash: hashPassword("TraderPass123!"),
    });
    const session = await createSessionCookieValue(user.id);

    await publishLiveTickSnapshot({
      symbol: "TCS.NS",
      price: 3890.5,
      previousClose: 3860,
      change: 30.5,
      changePercent: 0.79,
      volume: 850000,
      timestamp: new Date().toISOString(),
      feedSource: "redis-ws",
      marketOpen: true,
      marketSessionLabel: "LIVE NSE/BSE Session",
    });

    const stored = await getLiveTickSnapshot("TCS.NS");
    expect(stored?.price).toBe(3890.5);

    const okRes = await getLiveStream(
      new NextRequest(
        "http://localhost:3000/api/v1/stocks/TCS.NS/stream?oneshot=1&mode=auto",
        { headers: { Authorization: `Bearer ${session.cookieValue}` } }
      ),
      { params: Promise.resolve({ symbol: "TCS.NS" }) }
    );
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as {
      tick: { symbol: string; price: number; feedSource: string };
      intradayPrediction: { vwap: number; horizons: Array<{ horizonMinutes: number }> };
      bars: OHLCVBar[];
    };
    expect(body.tick.symbol).toBe("TCS.NS");
    expect(body.tick.price).toBe(3890.5);
    expect(body.tick.feedSource).toBe("redis-ws");
    expect(body.intradayPrediction.vwap).toBeGreaterThan(0);
    expect(body.intradayPrediction.horizons.map((h) => h.horizonMinutes)).toEqual([
      15, 60,
    ]);
  });
});
