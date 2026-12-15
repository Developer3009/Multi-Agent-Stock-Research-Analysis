#!/usr/bin/env node
/**
 * Optional always-on sub-second WebSocket market worker for Lucid Trade AI.
 * Streams live trade ticks from Finnhub WebSocket into Upstash/local Redis
 * under `stockmind:live:tick:<SYMBOL>` so Next.js `/api/v1/stocks/[symbol]/stream`
 * pushes sub-second live updates + online VWAP/ORB predictions to the terminal.
 *
 * Env:
 *   REDIS_URL       Redis / Upstash connection string (required)
 *   FINNHUB_API_KEY Finnhub WebSocket API key (required for Finnhub WS feed)
 *   LIVE_SYMBOLS    Comma-separated tickers (default: "AAPL,MSFT,NVDA")
 */
import Redis from "ioredis";

const REDIS_URL = process.env.REDIS_URL?.trim();
const FINNHUB_API_KEY = process.env.FINNHUB_API_KEY?.trim();
const SYMBOLS = (process.env.LIVE_SYMBOLS || "AAPL,MSFT,NVDA")
  .split(",")
  .map((s) => s.trim().toUpperCase())
  .filter(Boolean);

if (!REDIS_URL) {
  console.error("[live-worker] REDIS_URL is required.");
  process.exit(1);
}
if (!FINNHUB_API_KEY) {
  console.error("[live-worker] FINNHUB_API_KEY is required for WebSocket ticks.");
  process.exit(1);
}

const redis = new Redis(REDIS_URL, {
  maxRetriesPerRequest: 2,
  connectTimeout: 5000,
});

const prevCloseMap = new Map();
let stopping = false;
let ws = null;

function buildTickPayload(symbol, price, volume, tsMs) {
  const prevClose = prevCloseMap.get(symbol) ?? price;
  const change = Math.round((price - prevClose) * 100) / 100;
  const changePercent =
    prevClose > 0 ? Math.round((change / prevClose) * 10000) / 100 : 0;

  return {
    symbol,
    price: Math.round(price * 100) / 100,
    previousClose: Math.round(prevClose * 100) / 100,
    change,
    changePercent,
    volume: Math.round(volume || 0),
    timestamp: new Date(tsMs || Date.now()).toISOString(),
    feedSource: "redis-ws",
    marketOpen: true,
    marketSessionLabel: "LIVE WebSocket Feed",
  };
}

function connectSocket() {
  if (stopping) return;
  const url = `wss://ws.finnhub.io?token=${encodeURIComponent(FINNHUB_API_KEY)}`;
  ws = new WebSocket(url);

  ws.addEventListener("open", () => {
    console.log(`[live-worker] Connected; subscribing to ${SYMBOLS.join(", ")}`);
    for (const sym of SYMBOLS) {
      ws.send(JSON.stringify({ type: "subscribe", symbol: sym }));
    }
  });

  ws.addEventListener("message", async (evt) => {
    try {
      const msg = JSON.parse(String(evt.data));
      if (msg.type !== "trade" || !Array.isArray(msg.data)) return;

      const latestBySymbol = new Map();
      for (const trade of msg.data) {
        if (!trade.s || !Number.isFinite(trade.p)) continue;
        const sym = String(trade.s).toUpperCase();
        if (!prevCloseMap.has(sym)) prevCloseMap.set(sym, trade.p);
        latestBySymbol.set(sym, trade);
      }

      for (const [sym, trade] of latestBySymbol.entries()) {
        const tick = buildTickPayload(sym, trade.p, trade.v ?? 0, trade.t);
        await redis.set(
          `stockmind:live:tick:${sym}`,
          JSON.stringify(tick),
          "EX",
          15
        );
      }
    } catch {
      // ignore malformed frames
    }
  });

  ws.addEventListener("close", () => {
    if (!stopping) {
      console.warn("[live-worker] WebSocket closed; reconnecting in 3s...");
      setTimeout(connectSocket, 3000);
    }
  });

  ws.addEventListener("error", (err) => {
    console.error("[live-worker] WebSocket error:", err?.message || "unknown");
  });
}

async function shutdown() {
  stopping = true;
  try {
    ws?.close();
  } catch {
    // ignore
  }
  await redis.quit().catch(() => {});
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

connectSocket();
