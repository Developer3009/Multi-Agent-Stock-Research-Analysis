import type { DataSourceKind, OHLCVBar, StockQuote } from "@/types/stock";

export interface ProviderMetadata {
  provider: DataSourceKind | "sec_edgar" | "google_news_rss";
  currency: string;
  exchange: string;
  retrievedAt: string;
  dataAsOf: string;
  reportingPeriod?: string;
  adjustedStatus: "adjusted" | "unadjusted" | "unknown";
  freshness: "fresh" | "delayed" | "stale" | "simulated";
  validationStatus: "passed" | "warnings" | "failed";
  fallbackUsed: boolean;
  fallbackReason?: string | null;
}

export interface ProviderHealthEntry {
  provider: string;
  status: "Healthy" | "Degraded" | "Down";
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
  avgLatencyMs: number;
  successCount: number;
  errorCount: number;
}

/**
 * Standardized contract implemented by market-data adapters so Yahoo Finance,
 * Alpha Vantage, Finnhub, SEC EDGAR, and licensed commercial feeds share one
 * strict envelope with explicit provenance and zero silent fallback.
 */
export interface MarketDataEnvelope<T> {
  data: T;
  metadata: ProviderMetadata;
  warnings: string[];
}

export interface MarketDataProviderContract {
  id: DataSourceKind;
  supportsLiveQuotes: boolean;
  fetchQuoteAndBars(
    symbol: string,
    rangeDays: number
  ): Promise<MarketDataEnvelope<{ quote: StockQuote; bars: OHLCVBar[] }> | null>;
}

const providerStatsMap = new Map<
  string,
  {
    successCount: number;
    errorCount: number;
    totalLatencyMs: number;
    lastSuccessAt: string | null;
    lastErrorAt: string | null;
    lastError: string | null;
  }
>();

export function recordProviderOutcome(params: {
  provider: string;
  ok: boolean;
  latencyMs: number;
  error?: string | null;
}): void {
  const existing = providerStatsMap.get(params.provider) ?? {
    successCount: 0,
    errorCount: 0,
    totalLatencyMs: 0,
    lastSuccessAt: null,
    lastErrorAt: null,
    lastError: null,
  };
  const now = new Date().toISOString();
  if (params.ok) {
    existing.successCount += 1;
    existing.totalLatencyMs += Math.max(0, params.latencyMs);
    existing.lastSuccessAt = now;
  } else {
    existing.errorCount += 1;
    existing.lastErrorAt = now;
    existing.lastError = params.error?.slice(0, 180) ?? "Request failed";
  }
  providerStatsMap.set(params.provider, existing);
}

export function getProviderHealthSnapshot(): ProviderHealthEntry[] {
  const defaults = ["yahoo", "sec_edgar", "google_news_rss", "alphavantage", "finnhub", "simulated"];
  const keys = Array.from(new Set([...defaults, ...providerStatsMap.keys()]));
  return keys.map((provider) => {
    const s = providerStatsMap.get(provider);
    if (!s) {
      return {
        provider,
        status: provider === "simulated" ? "Healthy" : "Healthy",
        lastSuccessAt: null,
        lastErrorAt: null,
        lastError: null,
        avgLatencyMs: 0,
        successCount: 0,
        errorCount: 0,
      };
    }
    const total = s.successCount + s.errorCount;
    const errorRate = total > 0 ? s.errorCount / total : 0;
    const status: ProviderHealthEntry["status"] =
      s.errorCount > 0 && s.successCount === 0
        ? "Down"
        : errorRate >= 0.35
          ? "Degraded"
          : "Healthy";
    return {
      provider,
      status,
      lastSuccessAt: s.lastSuccessAt,
      lastErrorAt: s.lastErrorAt,
      lastError: s.lastError,
      avgLatencyMs:
        s.successCount > 0 ? Math.round(s.totalLatencyMs / s.successCount) : 0,
      successCount: s.successCount,
      errorCount: s.errorCount,
    };
  });
}

export interface CrossProviderConflict {
  symbol: string;
  metric: string;
  primaryProvider: string;
  primaryValue: number;
  secondaryProvider: string;
  secondaryValue: number;
  deltaPct: number;
  severity: "warning" | "critical";
}

/**
 * Flags material discrepancies (> thresholdPct, default 2%) between two providers
 * reporting the same numeric figure (e.g., Yahoo vs. Finnhub close price).
 */
export function detectCrossProviderConflicts(params: {
  symbol: string;
  primaryProvider: string;
  primaryPrice: number;
  secondaryProvider: string;
  secondaryPrice: number;
  thresholdPct?: number;
}): CrossProviderConflict[] {
  const threshold = params.thresholdPct ?? 2.0;
  if (
    !Number.isFinite(params.primaryPrice) ||
    !Number.isFinite(params.secondaryPrice) ||
    params.primaryPrice <= 0 ||
    params.secondaryPrice <= 0
  ) {
    return [];
  }
  const deltaPct = Number(
    (
      (Math.abs(params.primaryPrice - params.secondaryPrice) /
        params.primaryPrice) *
      100
    ).toFixed(2)
  );
  if (deltaPct < threshold) return [];
  return [
    {
      symbol: params.symbol,
      metric: "last_price",
      primaryProvider: params.primaryProvider,
      primaryValue: Number(params.primaryPrice.toFixed(2)),
      secondaryProvider: params.secondaryProvider,
      secondaryValue: Number(params.secondaryPrice.toFixed(2)),
      deltaPct,
      severity: deltaPct >= 5 ? "critical" : "warning",
    },
  ];
}

export function classifyFreshness(dataAsOfIso: string, isSimulated: boolean): ProviderMetadata["freshness"] {
  if (isSimulated) return "simulated";
  const ts = Date.parse(dataAsOfIso);
  if (!Number.isFinite(ts)) return "delayed";
  const ageHours = (Date.now() - ts) / (1000 * 60 * 60);
  if (ageHours <= 24) return "fresh";
  if (ageHours <= 96) return "delayed";
  return "stale";
}
