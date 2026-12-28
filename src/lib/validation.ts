import type { NewsItem, OHLCVBar } from "@/types/stock";

export interface OhlcvValidationReport {
  validBars: OHLCVBar[];
  inputCount: number;
  validCount: number;
  rejectedCount: number;
  duplicateDatesRemoved: number;
  inconsistentOhlcCount: number;
  negativeVolumeCount: number;
  missingFields: string[];
  status: "ok" | "degraded" | "failed";
  issues: string[];
}

/**
 * Validates OHLCV bars for finite numbers, positive prices, non-negative volume,
 * duplicate dates, and basic OHLC structural integrity.
 */
export function validateOhlcvRows(rawBars: OHLCVBar[]): OhlcvValidationReport {
  const inputCount = rawBars.length;
  const seenDates = new Set<string>();
  const validBars: OHLCVBar[] = [];
  let duplicateDatesRemoved = 0;
  let rejectedCount = 0;
  let inconsistentOhlcCount = 0;
  let negativeVolumeCount = 0;
  const missingFieldsSet = new Set<string>();
  const issues: string[] = [];

  for (const bar of rawBars) {
    if (!bar || typeof bar.time !== "string" || bar.time.trim().length === 0) {
      missingFieldsSet.add("time");
      rejectedCount += 1;
      continue;
    }

    const dayKey = bar.time.slice(0, 19);
    if (seenDates.has(dayKey)) {
      duplicateDatesRemoved += 1;
      continue;
    }

    const nums = [bar.open, bar.high, bar.low, bar.close];
    if (nums.some((n) => typeof n !== "number" || !Number.isFinite(n) || n <= 0)) {
      missingFieldsSet.add("ohlc_price");
      rejectedCount += 1;
      continue;
    }

    let volume = bar.volume;
    if (typeof volume !== "number" || !Number.isFinite(volume) || volume < 0) {
      negativeVolumeCount += 1;
      volume = 0;
    }

    const open = bar.open;
    let high = bar.high;
    let low = bar.low;
    const close = bar.close;

    if (high < Math.max(open, close) || low > Math.min(open, close) || high < low) {
      inconsistentOhlcCount += 1;
      high = Math.max(open, high, low, close);
      low = Math.min(open, high, low, close);
    }

    seenDates.add(dayKey);
    validBars.push({
      time: bar.time.trim(),
      open,
      high,
      low,
      close,
      volume,
    });
  }

  validBars.sort((a, b) => a.time.localeCompare(b.time));

  if (duplicateDatesRemoved > 0) {
    issues.push(`Removed ${duplicateDatesRemoved} duplicate timestamp(s).`);
  }
  if (rejectedCount > 0) {
    issues.push(`Dropped ${rejectedCount} invalid or non-finite bar(s).`);
  }
  if (inconsistentOhlcCount > 0) {
    issues.push(`Normalized ${inconsistentOhlcCount} OHLC high/low consistency mismatch(es).`);
  }
  if (negativeVolumeCount > 0) {
    issues.push(`Clamped ${negativeVolumeCount} negative/invalid volume value(s) to 0.`);
  }

  const status: OhlcvValidationReport["status"] =
    validBars.length === 0
      ? "failed"
      : rejectedCount > 0 || inconsistentOhlcCount > 0 || duplicateDatesRemoved > 0
        ? "degraded"
        : "ok";

  return {
    validBars,
    inputCount,
    validCount: validBars.length,
    rejectedCount,
    duplicateDatesRemoved,
    inconsistentOhlcCount,
    negativeVolumeCount,
    missingFields: Array.from(missingFieldsSet),
    status,
    issues,
  };
}

/**
 * Ensures a JSON-serializable object contains no NaN or Infinity values,
 * preventing corrupted numbers from entering reports or database records.
 */
export function assertFiniteJson<T>(value: T, label = "payload"): T {
  const check = (node: unknown, path: string): void => {
    if (typeof node === "number") {
      if (!Number.isFinite(node)) {
        throw new Error(`Non-finite numeric value detected at ${path} (${String(node)}).`);
      }
      return;
    }
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        check(node[i], `${path}[${i}]`);
      }
      return;
    }
    if (node && typeof node === "object") {
      for (const [key, val] of Object.entries(node as Record<string, unknown>)) {
        check(val, `${path}.${key}`);
      }
    }
  };
  check(value, label);
  return value;
}

export type NewsEventTag = NonNullable<NewsItem["eventTag"]>;

const EVENT_PATTERNS: Array<[NewsEventTag, RegExp]> = [
  ["earnings", /\b(earnings|quarter|q[1-4]|eps|revenue|results|profit|ebitda|margin|fy\d{2,4})\b/i],
  ["acquisition", /\b(acquir\w*|merger|buyout|takeover|stake|deal|joint venture|demerger|spin-?off)\b/i],
  ["regulatory", /\b(sec|sebi|rbi|fed|fda|doj|ftc|antitrust|probe|lawsuit|fine|penalty|compliance|regulat\w*|ban)\b/i],
  ["dividend", /\b(dividend|buyback|repurchase|split|bonus share|payout)\b/i],
  ["guidance", /\b(guidance|outlook|forecast|raises?|lowers?|downgrad\w*|upgrad\w*|target)\b/i],
  ["macro", /\b(inflation|rate cut|rate hike|tariff|gdp|recession|currency|rupee|dollar|crude|oil)\b/i],
];

export function tagNewsEvent(title: string): NewsEventTag {
  for (const [tag, pattern] of EVENT_PATTERNS) {
    if (pattern.test(title)) {
      return tag;
    }
  }
  return "general";
}

export interface NewsDateFilterOptions {
  /** Inclusive ISO date or timestamp (e.g. "2026-11-01"). */
  startDate?: string | null;
  /** Inclusive calendar date; normalized internally to exclusive next-day midnight UTC so same-day articles are kept. */
  endDate?: string | null;
}

/**
 * Filters news items within a [startDate, endDate] calendar window (UTC).
 * Inspired by boundary-tested exclusive next-day end-date normalization.
 */
export function filterNewsByDateWindow(
  items: NewsItem[],
  options: NewsDateFilterOptions
): NewsItem[] {
  const startRaw = options.startDate?.trim();
  const endRaw = options.endDate?.trim();

  let startMs: number | null = null;
  let endExclusiveMs: number | null = null;

  if (startRaw) {
    const parsed = Date.parse(startRaw.length === 10 ? `${startRaw}T00:00:00.000Z` : startRaw);
    if (Number.isFinite(parsed)) {
      startMs = parsed;
    }
  }

  if (endRaw) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(endRaw)) {
      const parsed = Date.parse(`${endRaw}T00:00:00.000Z`);
      if (Number.isFinite(parsed)) {
        // Exclusive end = start of next day UTC so all articles on endDate are preserved
        endExclusiveMs = parsed + 24 * 60 * 60 * 1000;
      }
    } else {
      const parsed = Date.parse(endRaw);
      if (Number.isFinite(parsed)) {
        endExclusiveMs = parsed + 1;
      }
    }
  }

  return items.filter((item) => {
    const ts = Date.parse(item.publishedAt);
    if (!Number.isFinite(ts)) {
      return startMs === null && endExclusiveMs === null;
    }
    if (startMs !== null && ts < startMs) return false;
    if (endExclusiveMs !== null && ts >= endExclusiveMs) return false;
    return true;
  });
}

/**
 * Redacts API keys, bearer tokens, and secret-like strings before writing logs.
 */
export function scrubSensitiveText(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
    .replace(/(api[_-]?key|token|secret|password)=([^\s&"']+)/gi, "$1=[REDACTED]")
    .replace(/\b(sk|nvapi|gsk|AIza)[A-Za-z0-9\-_]{12,}\b/g, "[REDACTED_KEY]");
}
