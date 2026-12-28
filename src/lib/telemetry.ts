export interface TelemetryRunEntry {
  id: string;
  jobId: string | null;
  symbol: string;
  engine: string;
  model: string;
  wallTimeMs: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  cacheHit: boolean;
  retriesUsed: number;
  llmCalls: number;
  fallbackCalls: number;
  status: string;
  createdAt: string;
}

const COST_RATES_PER_1M: Record<string, { input: number; output: number }> = {
  gemini: { input: 0.075, output: 0.3 },
  groq: { input: 0.1, output: 0.3 },
  "nvidia-nim": { input: 0.15, output: 0.45 },
  "hermes-agent": { input: 0, output: 0 },
  "stock-mind-quant": { input: 0, output: 0 },
  "deterministic-fast-path": { input: 0, output: 0 },
};

export function estimateLlmCostUsd(
  engine: string,
  inputTokens: number,
  outputTokens: number
): number {
  const key = Object.keys(COST_RATES_PER_1M).find((k) =>
    engine.toLowerCase().includes(k)
  );
  const rate = key ? COST_RATES_PER_1M[key] : { input: 0, output: 0 };
  const cost =
    (Math.max(0, inputTokens) / 1_000_000) * rate.input +
    (Math.max(0, outputTokens) / 1_000_000) * rate.output;
  return Number(cost.toFixed(6));
}

export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return Number(sorted[idx].toFixed(1));
}

export interface TelemetrySummaryStats {
  totalRuns: number;
  avgWallTimeMs: number | null;
  p50WallTimeMs: number | null;
  p95WallTimeMs: number | null;
  cacheHitRatePct: number | null;
  llmUsageRatePct: number | null;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalEstimatedCostUsd: number;
  totalRetries: number;
}

export function summarizeTelemetryRuns(
  runs: TelemetryRunEntry[]
): TelemetrySummaryStats {
  if (runs.length === 0) {
    return {
      totalRuns: 0,
      avgWallTimeMs: null,
      p50WallTimeMs: null,
      p95WallTimeMs: null,
      cacheHitRatePct: null,
      llmUsageRatePct: null,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalEstimatedCostUsd: 0,
      totalRetries: 0,
    };
  }

  const durations = runs.map((r) => r.wallTimeMs);
  const avg = durations.reduce((a, b) => a + b, 0) / durations.length;
  const cacheHits = runs.filter((r) => r.cacheHit).length;
  const llmRuns = runs.filter((r) => r.llmCalls > 0).length;
  const totalInputTokens = runs.reduce((a, r) => a + r.inputTokens, 0);
  const totalOutputTokens = runs.reduce((a, r) => a + r.outputTokens, 0);
  const totalEstimatedCostUsd = Number(
    runs.reduce((a, r) => a + r.estimatedCostUsd, 0).toFixed(6)
  );
  const totalRetries = runs.reduce((a, r) => a + r.retriesUsed, 0);

  return {
    totalRuns: runs.length,
    avgWallTimeMs: Number(avg.toFixed(1)),
    p50WallTimeMs: percentile(durations, 50),
    p95WallTimeMs: percentile(durations, 95),
    cacheHitRatePct: Number(((cacheHits / runs.length) * 100).toFixed(1)),
    llmUsageRatePct: Number(((llmRuns / runs.length) * 100).toFixed(1)),
    totalInputTokens,
    totalOutputTokens,
    totalEstimatedCostUsd,
    totalRetries,
  };
}
