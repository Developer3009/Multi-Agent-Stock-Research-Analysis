import Redis from "ioredis";
import type { LiveTickSnapshot } from "@/types/stock";

const globalForRedis = globalThis as unknown as {
  __stockMindRedis?: Redis;
  __stockMindRedisUrl?: string;
  __liveTickMemoryFallback?: Map<string, { tick: LiveTickSnapshot; expiresAt: number }>;
};

function resolveRedisUrl(): string | null {
  // Isolate unit tests that explicitly opt into a local SQLite test file
  if (process.env.STOCKMIND_DB_PATH?.trim() && !process.env.STOCKMIND_USE_REDIS_IN_TEST) {
    return null;
  }
  return process.env.REDIS_URL?.trim() || null;
}

export function getRedisClient(): Redis | null {
  const url = resolveRedisUrl();
  if (!url) return null;

  if (globalForRedis.__stockMindRedis && globalForRedis.__stockMindRedisUrl === url) {
    return globalForRedis.__stockMindRedis;
  }

  const client = new Redis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    commandTimeout: 1500,
    enableOfflineQueue: false,
  });

  client.on("error", () => {
    // Graceful degradation: Redis errors never crash API handlers
  });

  globalForRedis.__stockMindRedis = client;
  globalForRedis.__stockMindRedisUrl = url;
  return client;
}

export async function resetRedisForTests(): Promise<void> {
  if (globalForRedis.__stockMindRedis) {
    try {
      await globalForRedis.__stockMindRedis.quit();
    } catch {
      globalForRedis.__stockMindRedis.disconnect();
    }
  }
  globalForRedis.__stockMindRedis = undefined;
  globalForRedis.__stockMindRedisUrl = undefined;
}

export async function pingRedis(): Promise<"connected" | "disabled" | "unavailable"> {
  const client = getRedisClient();
  if (!client) return "disabled";
  try {
    if (client.status === "wait") {
      await client.connect();
    }
    const pong = await client.ping();
    return pong === "PONG" ? "connected" : "unavailable";
  } catch {
    return "unavailable";
  }
}

async function ensureConnected(client: Redis): Promise<boolean> {
  try {
    if (client.status === "wait") {
      await client.connect();
    }
    return client.status === "ready";
  } catch {
    return false;
  }
}

export async function getRedisJson<T>(key: string): Promise<T | null> {
  const client = getRedisClient();
  if (!client || !(await ensureConnected(client))) return null;
  try {
    const raw = await client.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function setRedisJson(
  key: string,
  value: unknown,
  ttlSeconds: number
): Promise<boolean> {
  const client = getRedisClient();
  if (!client || !(await ensureConnected(client))) return false;
  try {
    const serialized = JSON.stringify(value);
    if (ttlSeconds > 0) {
      await client.set(key, serialized, "EX", Math.max(1, Math.round(ttlSeconds)));
    } else {
      await client.set(key, serialized);
    }
    return true;
  } catch {
    return false;
  }
}

export async function deleteRedisByPrefix(prefix: string): Promise<number> {
  const client = getRedisClient();
  if (!client || !(await ensureConnected(client))) return 0;
  let removed = 0;
  try {
    let cursor = "0";
    do {
      const [nextCursor, keys] = await client.scan(
        cursor,
        "MATCH",
        `${prefix}*`,
        "COUNT",
        100
      );
      cursor = nextCursor;
      if (keys.length > 0) {
        removed += await client.del(...keys);
      }
    } while (cursor !== "0");
    return removed;
  } catch {
    return removed;
  }
}

export async function getRedisDailyQuota(provider: string): Promise<number | null> {
  const client = getRedisClient();
  if (!client || !(await ensureConnected(client))) return null;
  const day = new Date().toISOString().slice(0, 10);
  try {
    const val = await client.get(`stockmind:quota:${provider}:${day}`);
    return val ? Number(val) || 0 : 0;
  } catch {
    return null;
  }
}

export async function incrementRedisDailyQuota(
  provider: string
): Promise<number | null> {
  const client = getRedisClient();
  if (!client || !(await ensureConnected(client))) return null;
  const day = new Date().toISOString().slice(0, 10);
  const key = `stockmind:quota:${provider}:${day}`;
  try {
    const count = await client.incr(key);
    if (count === 1) {
      await client.expire(key, 60 * 60 * 36);
    }
    return count;
  } catch {
    return null;
  }
}

/**
 * Prevents concurrent duplicate runs for the same user + idempotency key.
 * Returns true if lock was acquired (first caller), false if already locked.
 */
export async function acquireIdempotencyLock(
  userId: string,
  idempotencyKey: string,
  ttlSeconds = 60
): Promise<boolean> {
  const client = getRedisClient();
  if (!client || !(await ensureConnected(client))) return true;
  try {
    const res = await client.set(
      `stockmind:idem:${userId}:${idempotencyKey}`,
      "1",
      "EX",
      ttlSeconds,
      "NX"
    );
    return res === "OK";
  } catch {
    return true;
  }
}

export interface RedisSessionSnapshot {
  sid: string;
  userId: string;
  jti: string;
  expiresAt: string;
}

export async function cacheActiveSession(
  snapshot: RedisSessionSnapshot,
  ttlSeconds: number
): Promise<void> {
  await setRedisJson(
    `stockmind:session:${snapshot.sid}`,
    snapshot,
    Math.max(60, Math.round(ttlSeconds))
  );
}

export async function getCachedActiveSession(
  sid: string
): Promise<RedisSessionSnapshot | null> {
  return getRedisJson<RedisSessionSnapshot>(`stockmind:session:${sid}`);
}

export async function markSessionRevokedInRedis(
  sid: string,
  ttlSeconds = 7 * 24 * 60 * 60
): Promise<void> {
  const client = getRedisClient();
  if (!client || !(await ensureConnected(client))) return;
  try {
    await client.del(`stockmind:session:${sid}`);
    await client.set(
      `stockmind:revoked:sid:${sid}`,
      "1",
      "EX",
      Math.max(60, Math.round(ttlSeconds))
    );
  } catch {
    // ignore redis write errors; Postgres remains authoritative
  }
}

export async function isSessionRevokedInRedis(sid: string): Promise<boolean> {
  const client = getRedisClient();
  if (!client || !(await ensureConnected(client))) return false;
  try {
    const val = await client.get(`stockmind:revoked:sid:${sid}`);
    return val === "1";
  } catch {
    return false;
  }
}

function getTickFallbackMap() {
  if (!globalForRedis.__liveTickMemoryFallback) {
    globalForRedis.__liveTickMemoryFallback = new Map();
  }
  return globalForRedis.__liveTickMemoryFallback;
}

export async function publishLiveTickSnapshot(
  tick: LiveTickSnapshot,
  ttlSeconds = 15
): Promise<void> {
  const upper = tick.symbol.trim().toUpperCase();
  const safeTtl = Math.max(5, Math.min(120, Math.round(ttlSeconds)));
  getTickFallbackMap().set(upper, {
    tick,
    expiresAt: Date.now() + safeTtl * 1000,
  });
  await setRedisJson(`stockmind:live:tick:${upper}`, tick, safeTtl);
}

export async function getLiveTickSnapshot(
  symbol: string
): Promise<LiveTickSnapshot | null> {
  const upper = symbol.trim().toUpperCase();
  const fromRedis = await getRedisJson<LiveTickSnapshot>(
    `stockmind:live:tick:${upper}`
  );
  if (fromRedis) return fromRedis;

  const mem = getTickFallbackMap().get(upper);
  if (mem && mem.expiresAt > Date.now()) {
    return mem.tick;
  }
  if (mem) {
    getTickFallbackMap().delete(upper);
  }
  return null;
}
