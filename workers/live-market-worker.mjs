#!/usr/bin/env node
/**
 * Always-on sub-second WebSocket market worker for Lucid Trade AI.
 * Supports both US/global equities via Finnhub WebSocket and Indian NSE/BSE
 * equities via Angel One SmartAPI Binary WebSocket v2.
 *
 * Publishes normalized `LiveTickSnapshot` JSON into Upstash / local Redis under
 * `stockmind:live:tick:<SYMBOL>` so Next.js `/api/v1/stocks/[symbol]/stream`
 * serves sub-second live ticks + online VWAP/ORB predictions to browsers.
 *
 * Environment Variables:
 *   REDIS_URL             Required Redis / Upstash URL
 *   BROKER_PROVIDER       "angelone" | "finnhub" (auto-detected if omitted)
 *   FINNHUB_API_KEY       Finnhub token (for US/global WebSocket feed)
 *   LIVE_SYMBOLS          Comma-separated symbols (default: "AAPL,MSFT,NVDA" or NSE presets)
 *   ANGELONE_API_KEY      SmartAPI X-API-Key
 *   ANGELONE_CLIENT_CODE  SmartAPI client code
 *   ANGELONE_JWT_TOKEN    SmartAPI session Authorization JWT token
 *   ANGELONE_FEED_TOKEN   SmartAPI feed token
 *   ANGELONE_TOKEN_MAP    Optional JSON map e.g. '{"TCS.NS":"11536","RELIANCE.NS":"2885"}'
 */
import Redis from "ioredis";

const REDIS_URL = process.env.REDIS_URL?.trim();
if (!REDIS_URL) {
  console.error("[live-worker] REDIS_URL is required.");
  process.exit(1);
}

const FINNHUB_API_KEY = process.env.FINNHUB_API_KEY?.trim() || "";
const ANGELONE_API_KEY = process.env.ANGELONE_API_KEY?.trim() || "";
const ANGELONE_CLIENT_CODE = process.env.ANGELONE_CLIENT_CODE?.trim() || "";
const ANGELONE_JWT_TOKEN = process.env.ANGELONE_JWT_TOKEN?.trim() || "";
const ANGELONE_FEED_TOKEN = process.env.ANGELONE_FEED_TOKEN?.trim() || "";

const hasAngelOne = Boolean(
  ANGELONE_API_KEY &&
    ANGELONE_CLIENT_CODE &&
    ANGELONE_JWT_TOKEN &&
    ANGELONE_FEED_TOKEN
);

const BROKER_PROVIDER = (
  process.env.BROKER_PROVIDER?.trim().toLowerCase() ||
  (hasAngelOne ? "angelone" : "finnhub")
);

if (BROKER_PROVIDER === "finnhub" && !FINNHUB_API_KEY) {
  console.error(
    "[live-worker] FINNHUB_API_KEY is required when BROKER_PROVIDER=finnhub."
  );
  process.exit(1);
}
if (BROKER_PROVIDER === "angelone" && !hasAngelOne) {
  console.error(
    "[live-worker] ANGELONE_API_KEY, ANGELONE_CLIENT_CODE, ANGELONE_JWT_TOKEN, and ANGELONE_FEED_TOKEN are required when BROKER_PROVIDER=angelone."
  );
  process.exit(1);
}

const DEFAULT_NSE_TOKEN_MAP = {
  "RELIANCE.NS": "2885",
  "TCS.NS": "11536",
  "HDFCBANK.NS": "1333",
  "INFY.NS": "1594",
  "ICICIBANK.NS": "4963",
  "SBIN.NS": "3045",
  "TMPV.NS": "3456",
};

function loadAngelTokenMap() {
  const custom = process.env.ANGELONE_TOKEN_MAP?.trim();
  if (!custom) return DEFAULT_NSE_TOKEN_MAP;
  try {
    return { ...DEFAULT_NSE_TOKEN_MAP, ...JSON.parse(custom) };
  } catch {
    return DEFAULT_NSE_TOKEN_MAP;
  }
}

const redis = new Redis(REDIS_URL, {
  maxRetriesPerRequest: 2,
  connectTimeout: 5000,
});

const prevCloseMap = new Map();
let stopping = false;
let ws = null;
let heartbeatTimer = null;

function buildTickPayload({
  symbol,
  price,
  previousClose,
  volume,
  tsMs,
  sessionLabel,
}) {
  const prev = previousClose && previousClose > 0
    ? previousClose
    : prevCloseMap.get(symbol) ?? price;
  if (!prevCloseMap.has(symbol)) prevCloseMap.set(symbol, prev);
  const change = Math.round((price - prev) * 100) / 100;
  const changePercent =
    prev > 0 ? Math.round((change / prev) * 10000) / 100 : 0;

  return {
    symbol,
    price: Math.round(price * 100) / 100,
    previousClose: Math.round(prev * 100) / 100,
    change,
    changePercent,
    volume: Math.round(volume || 0),
    timestamp: new Date(tsMs || Date.now()).toISOString(),
    feedSource: "redis-ws",
    marketOpen: true,
    marketSessionLabel: sessionLabel,
  };
}

async function publishTick(tick) {
  await redis.set(
    `stockmind:live:tick:${tick.symbol}`,
    JSON.stringify(tick),
    "EX",
    15
  );
}

function connectFinnhub() {
  const symbols = (process.env.LIVE_SYMBOLS || "AAPL,MSFT,NVDA")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);

  const url = `wss://ws.finnhub.io?token=${encodeURIComponent(FINNHUB_API_KEY)}`;
  ws = new WebSocket(url);

  ws.addEventListener("open", () => {
    console.log(`[live-worker:finnhub] Subscribing to ${symbols.join(", ")}`);
    for (const sym of symbols) {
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
        latestBySymbol.set(String(trade.s).toUpperCase(), trade);
      }

      for (const [sym, trade] of latestBySymbol.entries()) {
        await publishTick(
          buildTickPayload({
            symbol: sym,
            price: trade.p,
            volume: trade.v ?? 0,
            tsMs: trade.t,
            sessionLabel: "LIVE Finnhub WS",
          })
        );
      }
    } catch {
      // ignore malformed frames
    }
  });

  ws.addEventListener("close", () => {
    if (!stopping) {
      console.warn("[live-worker:finnhub] Reconnecting in 3s...");
      setTimeout(connectFinnhub, 3000);
    }
  });

  ws.addEventListener("error", (err) => {
    console.error("[live-worker:finnhub] Error:", err?.message || "unknown");
  });
}

/**
 * Decodes Angel One SmartAPI Binary WebSocket v2 LTP / Quote packets (little-endian).
 * Reference packet layout: mode(1B), exchangeType(1B), token(25B), seq(8B), ts(8B), ltp(8B/100).
 */
function parseSmartApiBinaryTick(buf, tokenToSymbol) {
  if (!Buffer.isBuffer(buf) || buf.length < 51) return null;
  const mode = buf.readUInt8(0);
  const rawToken = buf
    .subarray(2, 27)
    .toString("utf8")
    .replace(/\0/g, "")
    .trim();
  const symbol = tokenToSymbol.get(rawToken);
  if (!symbol) return null;

  const tsMs = Number(buf.readBigInt64LE(35));
  const ltpPaise = Number(buf.readBigInt64LE(43));
  const price = ltpPaise / 100;
  if (!Number.isFinite(price) || price <= 0) return null;

  let volume = 0;
  let previousClose = undefined;
  if (mode >= 2 && buf.length >= 123) {
    volume = Number(buf.readBigInt64LE(67));
    const closePaise = Number(buf.readBigInt64LE(115));
    if (closePaise > 0) previousClose = closePaise / 100;
  }

  return buildTickPayload({
    symbol,
    price,
    previousClose,
    volume,
    tsMs: tsMs > 1e12 ? tsMs : Date.now(),
    sessionLabel: "LIVE Angel One NSE WS",
  });
}

function connectAngelOne() {
  const tokenMap = loadAngelTokenMap();
  const tokenToSymbol = new Map();
  const tokens = [];
  for (const [sym, tok] of Object.entries(tokenMap)) {
    tokenToSymbol.set(String(tok), sym.toUpperCase());
    tokens.push(String(tok));
  }

  ws = new WebSocket("wss://smartapisocket.angelone.in/smart-stream", {
    headers: {
      Authorization: ANGELONE_JWT_TOKEN.startsWith("Bearer ")
        ? ANGELONE_JWT_TOKEN
        : `Bearer ${ANGELONE_JWT_TOKEN}`,
      "x-api-key": ANGELONE_API_KEY,
      "x-client-code": ANGELONE_CLIENT_CODE,
      "x-feed-token": ANGELONE_FEED_TOKEN,
    },
  });

  ws.addEventListener("open", () => {
    console.log(
      `[live-worker:angelone] Subscribing NSE tokens (${tokens.length} symbols)`
    );
    ws.send(
      JSON.stringify({
        correlationID: "lucid_trade_ai_nse",
        action: 1,
        params: {
          mode: 2,
          tokenList: [{ exchangeType: 1, tokens }],
        },
      })
    );
    heartbeatTimer = setInterval(() => {
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send("ping");
      }
    }, 25_000);
  });

  ws.addEventListener("message", async (evt) => {
    try {
      if (typeof evt.data === "string") return;
      const buf = Buffer.isBuffer(evt.data)
        ? evt.data
        : Buffer.from(await evt.data.arrayBuffer());
      const tick = parseSmartApiBinaryTick(buf, tokenToSymbol);
      if (tick) await publishTick(tick);
    } catch {
      // ignore binary parse errors on heartbeats
    }
  });

  ws.addEventListener("close", () => {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (!stopping) {
      console.warn("[live-worker:angelone] Reconnecting in 3s...");
      setTimeout(connectAngelOne, 3000);
    }
  });

  ws.addEventListener("error", (err) => {
    console.error("[live-worker:angelone] Error:", err?.message || "unknown");
  });
}

async function shutdown() {
  stopping = true;
  if (heartbeatTimer) clearInterval(heartbeatTimer);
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

if (BROKER_PROVIDER === "angelone") {
  connectAngelOne();
} else {
  connectFinnhub();
}
