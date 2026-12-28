import type { NewsItem, OHLCVBar, StockDetailPayload } from "@/types/stock";

export interface AnomalyEvent {
  date: string;
  metric: "daily_return" | "volume_surge" | "volatility_20d";
  observedValue: number;
  baselineMean: number;
  baselineStd: number;
  zScore: number;
  severity: "high" | "moderate";
  summary: string;
  nearbyHeadlines: string[];
  caveat: string;
}

function mean(vals: number[]): number {
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

function stdev(vals: number[], avg: number): number {
  if (vals.length < 2) return 0;
  const variance = vals.reduce((acc, v) => acc + Math.pow(v - avg, 2), 0) / (vals.length - 1);
  return Math.sqrt(variance);
}

/**
 * Rolling 60-session Z-score anomaly detector (|Z| >= threshold, default 2.5)
 * across daily returns, volume surges, and 20-day rolling volatility.
 * Inspired by Gayatri-Bhise's intelligence.py.
 */
export function detectAnomalies(
  bars: OHLCVBar[],
  news: NewsItem[] = [],
  options: { lookbackSessions?: number; zThreshold?: number; maxEvents?: number } = {}
): AnomalyEvent[] {
  const lookback = options.lookbackSessions ?? 60;
  const threshold = options.zThreshold ?? 2.5;
  const maxEvents = options.maxEvents ?? 10;

  if (bars.length < 25) return [];

  const sorted = [...bars].sort((a, b) => a.time.localeCompare(b.time));
  const dailyReturns: number[] = [];
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1].close;
    const curr = sorted[i].close;
    dailyReturns.push(prev > 0 ? ((curr - prev) / prev) * 100 : 0);
  }

  const events: AnomalyEvent[] = [];
  const startIdx = Math.max(15, sorted.length - 90);

  const linkHeadlines = (dateStr: string): string[] => {
    const targetMs = Date.parse(dateStr.slice(0, 10) + "T00:00:00.000Z");
    if (!Number.isFinite(targetMs)) return [];
    const windowMs = 4 * 24 * 60 * 60 * 1000;
    return news
      .filter((n) => {
        const ms = Date.parse(n.publishedAt);
        return Number.isFinite(ms) && Math.abs(ms - targetMs) <= windowMs;
      })
      .slice(0, 2)
      .map((n) => n.title);
  };

  for (let i = startIdx; i < sorted.length; i += 1) {
    const retIdx = i - 1;
    const windowStart = Math.max(0, retIdx - lookback);
    const baselineRets = dailyReturns.slice(windowStart, retIdx);
    const baselineVols = sorted.slice(Math.max(0, i - lookback), i).map((b) => b.volume);

    if (baselineRets.length >= 15) {
      const avgRet = mean(baselineRets);
      const sdRet = stdev(baselineRets, avgRet);
      const obsRet = dailyReturns[retIdx];
      if (sdRet > 1e-6) {
        const z = (obsRet - avgRet) / sdRet;
        if (Math.abs(z) >= threshold) {
          events.push({
            date: sorted[i].time.slice(0, 10),
            metric: "daily_return",
            observedValue: Number(obsRet.toFixed(2)),
            baselineMean: Number(avgRet.toFixed(2)),
            baselineStd: Number(sdRet.toFixed(2)),
            zScore: Number(z.toFixed(2)),
            severity: Math.abs(z) >= 3.2 ? "high" : "moderate",
            summary: `${obsRet >= 0 ? "+" : ""}${obsRet.toFixed(2)}% move vs ${avgRet.toFixed(2)}% rolling baseline (Z = ${z.toFixed(2)}).`,
            nearbyHeadlines: linkHeadlines(sorted[i].time),
            caveat: "Temporal headline proximity does not establish causation.",
          });
        }
      }
    }

    const obsVol = sorted[i].volume;
    if (obsVol > 0 && baselineVols.length >= 15) {
      const positiveVols = baselineVols.filter((v) => v > 0);
      if (positiveVols.length >= 15) {
        const avgVol = mean(positiveVols);
        const sdVol = stdev(positiveVols, avgVol);
        if (sdVol > 1e-6) {
          const z = (obsVol - avgVol) / sdVol;
          if (z >= threshold) {
            events.push({
              date: sorted[i].time.slice(0, 10),
              metric: "volume_surge",
              observedValue: Math.round(obsVol),
              baselineMean: Math.round(avgVol),
              baselineStd: Math.round(sdVol),
              zScore: Number(z.toFixed(2)),
              severity: z >= 3.5 ? "high" : "moderate",
              summary: `Volume surged to ${(obsVol / avgVol).toFixed(2)}× rolling average (Z = ${z.toFixed(2)}).`,
              nearbyHeadlines: linkHeadlines(sorted[i].time),
              caveat: "Temporal headline proximity does not establish causation.",
            });
          }
        }
      }
    }
  }

  // Rolling 20-day volatility anomaly check on latest session
  if (dailyReturns.length >= 40) {
    const rollingVols: number[] = [];
    for (let i = 20; i <= dailyReturns.length; i += 1) {
      const seg = dailyReturns.slice(i - 20, i);
      const m = mean(seg);
      rollingVols.push(stdev(seg, m) * Math.sqrt(252));
    }
    if (rollingVols.length >= 21) {
      const obsVol = rollingVols[rollingVols.length - 1];
      const base = rollingVols.slice(Math.max(0, rollingVols.length - lookback - 1), rollingVols.length - 1);
      const m = mean(base);
      const sd = stdev(base, m);
      if (sd > 1e-6) {
        const z = (obsVol - m) / sd;
        if (Math.abs(z) >= threshold) {
          const date = sorted[sorted.length - 1].time.slice(0, 10);
          events.push({
            date,
            metric: "volatility_20d",
            observedValue: Number(obsVol.toFixed(2)),
            baselineMean: Number(m.toFixed(2)),
            baselineStd: Number(sd.toFixed(2)),
            zScore: Number(z.toFixed(2)),
            severity: Math.abs(z) >= 3.2 ? "high" : "moderate",
            summary: `20-day annualized volatility shifted to ${obsVol.toFixed(1)}% vs ${m.toFixed(1)}% baseline (Z = ${z.toFixed(2)}).`,
            nearbyHeadlines: linkHeadlines(date),
            caveat: "Volatility regime shifts reflect dispersion, not directional bias.",
          });
        }
      }
    }
  }

  return events
    .sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore) || b.date.localeCompare(a.date))
    .slice(0, maxEvents);
}

export interface ScenarioInput {
  symbol: string;
  currentPrice: number;
  peRatio: number | null;
  profitMarginPct: number | null;
  debtToEquity: number | null;
  beta: number | null;
  revenueDeltaPct: number; // e.g. -10 means -10% revenue shock
  operatingCostDeltaPct: number; // e.g. +5 means +5% cost pressure
  interestRateDeltaBps: number; // e.g. +100 means +1.0% rate hike
  debtDeltaPct: number; // e.g. +20 means +20% debt
  marketDrawdownPct: number; // e.g. -15 means -15% broad index drop
}

export interface ScenarioSimulationResult {
  symbol: string;
  baselinePrice: number;
  stressedMarginPct: number | null;
  earningsImpactPct: number;
  rateAndLeverageDragPct: number;
  marketBetaShockPct: number;
  combinedIllustrativeImpactPct: number;
  illustrativeStressedPrice: number;
  riskTag: "Severe Stress" | "Elevated Risk" | "Moderate" | "Resilient";
  notes: string[];
  disclaimer: string;
}

/**
 * Deterministic educational what-if stress test simulator.
 * Runs pure arithmetic in isolation from standard research reports.
 */
export function runScenarioSimulation(input: ScenarioInput): ScenarioSimulationResult {
  const beta = typeof input.beta === "number" && Number.isFinite(input.beta) ? Math.max(0.3, Math.min(2.5, input.beta)) : 1.0;
  const de = typeof input.debtToEquity === "number" && Number.isFinite(input.debtToEquity) ? Math.max(0, input.debtToEquity) : 0.4;
  const baseMargin = typeof input.profitMarginPct === "number" && Number.isFinite(input.profitMarginPct) ? input.profitMarginPct : 12;

  const costDragPts = input.operatingCostDeltaPct * 0.45;
  const stressedMarginPct = Number((baseMargin - costDragPts + input.revenueDeltaPct * 0.15).toFixed(2));
  const earningsImpactPct = Number(
    (input.revenueDeltaPct * 1.15 - input.operatingCostDeltaPct * 0.65).toFixed(2)
  );

  // Leverage-weighted rate sensitivity
  const effectiveDebtWeight = Math.min(2.5, de * (1 + input.debtDeltaPct / 100));
  const rateAndLeverageDragPct = Number(
    (-(input.interestRateDeltaBps / 100) * (1.2 + effectiveDebtWeight * 1.4)).toFixed(2)
  );

  const marketBetaShockPct = Number((input.marketDrawdownPct * beta * 0.65).toFixed(2));

  // Blend fundamental earnings/rate shock with beta drawdown without double counting extremes
  const rawCombined = earningsImpactPct * 0.5 + rateAndLeverageDragPct + marketBetaShockPct * 0.65;
  const combinedIllustrativeImpactPct = Number(Math.max(-75, Math.min(75, rawCombined)).toFixed(2));
  const illustrativeStressedPrice = Number(
    Math.max(0.01, input.currentPrice * (1 + combinedIllustrativeImpactPct / 100)).toFixed(2)
  );

  const riskTag: ScenarioSimulationResult["riskTag"] =
    combinedIllustrativeImpactPct <= -25
      ? "Severe Stress"
      : combinedIllustrativeImpactPct <= -12
        ? "Elevated Risk"
        : combinedIllustrativeImpactPct <= -4
          ? "Moderate"
          : "Resilient";

  const notes = [
    `Earnings sensitivity (${earningsImpactPct >= 0 ? "+" : ""}${earningsImpactPct.toFixed(1)}%) combines ${input.revenueDeltaPct}% revenue delta and ${input.operatingCostDeltaPct}% cost shift.`,
    `Interest-rate & leverage drag (${rateAndLeverageDragPct.toFixed(1)}%) scales ${input.interestRateDeltaBps} bps rate move across D/E ${de.toFixed(2)}x (${input.debtDeltaPct >= 0 ? "+" : ""}${input.debtDeltaPct}% debt shift).`,
    `Market beta shock (${marketBetaShockPct.toFixed(1)}%) applies beta ${beta.toFixed(2)} to ${input.marketDrawdownPct}% index move.`,
  ];

  return {
    symbol: input.symbol,
    baselinePrice: Number(input.currentPrice.toFixed(2)),
    stressedMarginPct,
    earningsImpactPct,
    rateAndLeverageDragPct,
    marketBetaShockPct,
    combinedIllustrativeImpactPct,
    illustrativeStressedPrice,
    riskTag,
    notes,
    disclaimer:
      "Illustrative stress arithmetic only — NOT a price forecast or financial advice. Real equity moves depend on valuation multiples, liquidity, and macro conditions.",
  };
}

export interface PredictionEvaluationSummary {
  totalEvaluated: number;
  hits: number;
  misses: number;
  neutralSkipped: number;
  hitRatePct: number | null;
  avgReturnPct: number | null;
  byBias: Array<{
    bias: string;
    total: number;
    hits: number;
    hitRatePct: number | null;
    avgReturnPct: number | null;
  }>;
}

export interface StoredPredictionRow {
  id: string;
  symbol: string;
  baseline_price: number;
  signal_bias: string;
  composite_score: number;
  horizon_days: number;
  created_at: string;
  evaluated_at: string | null;
  actual_price: number | null;
  actual_return_pct: number | null;
  directional_hit: number | null;
}

export function evaluatePredictionOutcome(
  signalBias: string,
  baselinePrice: number,
  actualPrice: number
): { actualReturnPct: number; directionalHit: boolean | null } {
  const actualReturnPct =
    baselinePrice > 0 ? Number((((actualPrice - baselinePrice) / baselinePrice) * 100).toFixed(2)) : 0;
  const lower = signalBias.toLowerCase();
  if (lower.includes("bullish")) {
    return { actualReturnPct, directionalHit: actualReturnPct > 0 };
  }
  if (lower.includes("bearish")) {
    return { actualReturnPct, directionalHit: actualReturnPct < 0 };
  }
  return { actualReturnPct, directionalHit: null };
}

export function summarizePredictionEvaluations(
  rows: StoredPredictionRow[]
): PredictionEvaluationSummary {
  const evaluated = rows.filter((r) => r.evaluated_at !== null && r.actual_return_pct !== null);
  let hits = 0;
  let misses = 0;
  let neutralSkipped = 0;
  let returnSum = 0;

  const bucket = new Map<string, { total: number; hits: number; returns: number[] }>();
  for (const row of evaluated) {
    const ret = Number(row.actual_return_pct ?? 0);
    returnSum += ret;
    const key = row.signal_bias || "Neutral";
    const entry = bucket.get(key) ?? { total: 0, hits: 0, returns: [] };
    entry.returns.push(ret);
    if (row.directional_hit === 1) {
      hits += 1;
      entry.total += 1;
      entry.hits += 1;
    } else if (row.directional_hit === 0) {
      misses += 1;
      entry.total += 1;
    } else {
      neutralSkipped += 1;
    }
    bucket.set(key, entry);
  }

  const directionalTotal = hits + misses;
  return {
    totalEvaluated: evaluated.length,
    hits,
    misses,
    neutralSkipped,
    hitRatePct: directionalTotal > 0 ? Number(((hits / directionalTotal) * 100).toFixed(1)) : null,
    avgReturnPct: evaluated.length > 0 ? Number((returnSum / evaluated.length).toFixed(2)) : null,
    byBias: Array.from(bucket.entries()).map(([bias, b]) => ({
      bias,
      total: b.total,
      hits: b.hits,
      hitRatePct: b.total > 0 ? Number(((b.hits / b.total) * 100).toFixed(1)) : null,
      avgReturnPct:
        b.returns.length > 0
          ? Number((b.returns.reduce((a, v) => a + v, 0) / b.returns.length).toFixed(2))
          : null,
    })),
  };
}

export interface ReportDeltaComparison {
  symbol: string;
  olderGeneratedAt: string;
  newerGeneratedAt: string;
  priceDelta: number;
  priceDeltaPct: number;
  compositeScoreDelta: number;
  fundamentalScoreDelta: number;
  technicalScoreDelta: number;
  sentimentScoreDelta: number;
  stanceChanged: boolean;
  olderStance: string;
  newerStance: string;
  newWarnings: string[];
  resolvedWarnings: string[];
  addedHeadlines: string[];
  removedHeadlines: string[];
  summary: string;
}

/**
 * Diffs two historical persisted reports for the same ticker without recomputation
 * (inspired by Miruthika's report_comparison.py).
 */
export function diffResearchReports(
  older: StockDetailPayload,
  newer: StockDetailPayload
): ReportDeltaComparison {
  const priceDelta = Number((newer.quote.price - older.quote.price).toFixed(2));
  const priceDeltaPct =
    older.quote.price > 0
      ? Number(((priceDelta / older.quote.price) * 100).toFixed(2))
      : 0;
  const compositeScoreDelta = newer.analysis.compositeScore - older.analysis.compositeScore;
  const fundamentalScoreDelta =
    newer.fundamentalScorecard.score - older.fundamentalScorecard.score;
  const technicalScoreDelta = newer.technicalSummary.score - older.technicalSummary.score;
  const sentimentScoreDelta = newer.sentimentSummary.score - older.sentimentSummary.score;

  const olderWarnSet = new Set(older.dataQuality?.warnings ?? []);
  const newerWarnSet = new Set(newer.dataQuality?.warnings ?? []);
  const newWarnings = Array.from(newerWarnSet).filter((w) => !olderWarnSet.has(w));
  const resolvedWarnings = Array.from(olderWarnSet).filter((w) => !newerWarnSet.has(w));

  const olderNews = new Set(older.news.map((n) => n.title));
  const newerNews = new Set(newer.news.map((n) => n.title));
  const addedHeadlines = Array.from(newerNews).filter((t) => !olderNews.has(t));
  const removedHeadlines = Array.from(olderNews).filter((t) => !newerNews.has(t));

  const stanceChanged = older.analysis.stance !== newer.analysis.stance;
  const summary = `${newer.quote.symbol} moved ${priceDeltaPct >= 0 ? "+" : ""}${priceDeltaPct}% (${priceDelta >= 0 ? "+" : ""}${priceDelta}); composite score ${compositeScoreDelta >= 0 ? "+" : ""}${compositeScoreDelta} (${older.analysis.stance} → ${newer.analysis.stance}); ${addedHeadlines.length} new headline(s).`;

  return {
    symbol: newer.quote.symbol,
    olderGeneratedAt: older.analysis.generatedAt,
    newerGeneratedAt: newer.analysis.generatedAt,
    priceDelta,
    priceDeltaPct,
    compositeScoreDelta,
    fundamentalScoreDelta,
    technicalScoreDelta,
    sentimentScoreDelta,
    stanceChanged,
    olderStance: older.analysis.stance,
    newerStance: newer.analysis.stance,
    newWarnings,
    resolvedWarnings,
    addedHeadlines,
    removedHeadlines,
    summary,
  };
}
