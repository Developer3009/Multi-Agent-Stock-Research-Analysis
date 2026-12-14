import { NextRequest, NextResponse } from "next/server";
import { createApiErrorResponse } from "@/lib/api-error";
import { getRedisClient } from "@/lib/redis";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtEpochSec: number;
  retryAfterSeconds: number;
}

const memoryBuckets = new Map<string, { count: number; expiresAtMs: number }>();
const CLEANUP_INTERVAL_MS = 60_000;
const HARD_MAX_MEMORY_BUCKETS = 10_000;
let lastMemoryCleanupAtMs = 0;

export function resetMemoryRateLimiterForTests(): void {
  memoryBuckets.clear();
  lastMemoryCleanupAtMs = 0;
}

export function getClientIp(request: NextRequest): string {
  const trustProxyHeaders =
    process.env.TRUST_PROXY_HEADERS?.trim().toLowerCase() === "true";

  if (trustProxyHeaders) {
    if (process.env.VERCEL === "1") {
      const vercelIp = request.headers
        .get("x-vercel-forwarded-for")
        ?.split(",")[0]
        ?.trim();
      if (vercelIp) return vercelIp.slice(0, 64);
    }

    const fwd = request.headers.get("x-forwarded-for");
    if (fwd) {
      const parts = fwd
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const rawHops = Number(process.env.TRUSTED_PROXY_HOPS || "1");
      const hops =
        Number.isInteger(rawHops) && rawHops >= 1 ? rawHops : 1;
      const idx = Math.max(0, parts.length - hops);
      if (parts[idx]) return parts[idx].slice(0, 64);
    }
  }

  return "direct-client";
}

/**
 * Enforces a fixed-window rate limit backed by Redis (with automatic in-memory fallback).
 */
export async function checkRateLimit(params: {
  key: string;
  limit: number;
  windowSeconds: number;
}): Promise<RateLimitResult> {
  const nowMs = Date.now();
  const windowMs = Math.max(1, params.windowSeconds) * 1000;
  const bucketId = Math.floor(nowMs / windowMs);
  const resetAtEpochSec = Math.ceil(((bucketId + 1) * windowMs) / 1000);
  const retryAfterSeconds = Math.max(
    1,
    resetAtEpochSec - Math.floor(nowMs / 1000)
  );
  const fullKey = `stockmind:rl:${params.key}:${bucketId}`;

  const client = getRedisClient();
  if (client) {
    try {
      if (client.status === "wait") {
        await client.connect();
      }
      if (client.status === "ready") {
        const count = await client.incr(fullKey);
        if (count === 1) {
          await client.expire(fullKey, Math.max(1, params.windowSeconds + 2));
        }
        return {
          allowed: count <= params.limit,
          limit: params.limit,
          remaining: Math.max(0, params.limit - count),
          resetAtEpochSec,
          retryAfterSeconds,
        };
      }
    } catch {
      // fall through to process memory bucket
    }
  }

  // Sweep expired buckets on a bounded interval and cap total entries in O(1)
  if (
    memoryBuckets.size > 2000 &&
    nowMs - lastMemoryCleanupAtMs >= CLEANUP_INTERVAL_MS
  ) {
    lastMemoryCleanupAtMs = nowMs;
    for (const [k, entry] of memoryBuckets.entries()) {
      if (entry.expiresAtMs <= nowMs) memoryBuckets.delete(k);
    }
  }

  const existing = memoryBuckets.get(fullKey);
  if (existing && existing.expiresAtMs <= nowMs) {
    memoryBuckets.delete(fullKey);
  }
  const activeExisting =
    existing && existing.expiresAtMs > nowMs ? existing : undefined;

  if (!activeExisting && memoryBuckets.size >= HARD_MAX_MEMORY_BUCKETS) {
    const oldestKey = memoryBuckets.keys().next().value;
    if (oldestKey) memoryBuckets.delete(oldestKey);
  }

  const count = activeExisting ? activeExisting.count + 1 : 1;
  memoryBuckets.set(fullKey, {
    count,
    expiresAtMs: (bucketId + 1) * windowMs,
  });

  return {
    allowed: count <= params.limit,
    limit: params.limit,
    remaining: Math.max(0, params.limit - count),
    resetAtEpochSec,
    retryAfterSeconds,
  };
}

export function applyRateLimitHeaders(
  response: NextResponse,
  result: RateLimitResult
): NextResponse {
  response.headers.set("X-RateLimit-Limit", String(result.limit));
  response.headers.set("X-RateLimit-Remaining", String(result.remaining));
  response.headers.set("X-RateLimit-Reset", String(result.resetAtEpochSec));
  if (!result.allowed) {
    response.headers.set("Retry-After", String(result.retryAfterSeconds));
  }
  return response;
}

export function createRateLimitErrorResponse(
  result: RateLimitResult,
  message = "Too many requests. Please wait before trying again."
): NextResponse {
  const res = createApiErrorResponse({
    status: 429,
    code: "rate_limited",
    message,
    retryable: true,
  });
  return applyRateLimitHeaders(res, result);
}
