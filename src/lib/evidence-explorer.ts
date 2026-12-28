import { formatCurrency } from "@/lib/format";
import type { SourceDocumentRecord, StockDetailPayload } from "@/types/stock";

export interface EvidenceClaim {
  id: string;
  jobId: string;
  symbol: string;
  agentName: string;
  statement: string;
  metricKey: string | null;
  supportingValue: string | null;
  calculationFormula: string | null;
  reportingPeriod: string | null;
  verificationStatus:
    | "verified_source"
    | "calculated"
    | "interpretation"
    | "unverified";
  supportingSourceIds: string[];
  contradictingSourceIds: string[];
  semanticAuditScore: number; // 0..1
  auditNote: string;
  sources: Array<{
    id: string;
    title: string;
    provider: string;
    url: string;
    publishedAt: string | null;
    retrievedAt: string;
  }>;
}

/**
 * Checks whether a free-text claim contains numeric literals or source citations
 * that are actually grounded in the provided verified evidence records.
 * Detects fabricated numbers or dangling references (semantic citation audit).
 */
export function auditClaimGrounding(params: {
  statement: string;
  supportingSourceIds: string[];
  sourceMap: Map<string, SourceDocumentRecord>;
  allowedNumbers: number[];
}): { score: number; status: EvidenceClaim["verificationStatus"]; note: string } {
  const { statement, supportingSourceIds, sourceMap, allowedNumbers } = params;

  const validSources = supportingSourceIds.filter((id) => sourceMap.has(id));
  const danglingCount = supportingSourceIds.length - validSources.length;

  // Extract explicit percentage/numeric tokens from statement (ignoring years 1990-2035 & small integers <= 5)
  const rawNums = Array.from(statement.matchAll(/-?\d+(?:\.\d+)?/g))
    .map((m) => Number(m[0]))
    .filter((n) => Number.isFinite(n) && Math.abs(n) > 5 && !(n >= 1990 && n <= 2035));

  let matchedNums = 0;
  for (const n of rawNums) {
    const found = allowedNumbers.some(
      (ref) =>
        Number.isFinite(ref) &&
        (Math.abs(n - ref) <= Math.max(0.15, Math.abs(ref) * 0.02))
    );
    if (found) matchedNums += 1;
  }

  const numScore = rawNums.length === 0 ? 1 : matchedNums / rawNums.length;
  const srcScore =
    supportingSourceIds.length === 0
      ? 0.5
      : validSources.length / supportingSourceIds.length;
  const combined = Number((numScore * 0.6 + srcScore * 0.4).toFixed(2));

  if (danglingCount > 0) {
    return {
      score: Math.min(combined, 0.5),
      status: "unverified",
      note: `Stripped ${danglingCount} dangling source ID(s); review manually.`,
    };
  }
  if (rawNums.length > 0 && matchedNums === 0) {
    return {
      score: combined,
      status: "interpretation",
      note: "Statement includes numbers not directly matched to snapshot primitives.",
    };
  }
  if (validSources.length > 0 && combined >= 0.8) {
    return {
      score: combined,
      status: "verified_source",
      note: `Grounded across ${validSources.length} verified source(s) (${matchedNums}/${rawNums.length || 1} figures matched).`,
    };
  }
  return {
    score: combined,
    status: "calculated",
    note: "Derived deterministically from validated OHLCV / fundamental snapshot.",
  };
}

/**
 * Generates stable claim-level Evidence Explorer records (CLM-*) from a
 * completed research payload, tying every major statement to its exact figure,
 * formula, source URL, timestamps, and any contradicting signals.
 */
export function buildEvidenceClaims(
  jobId: string,
  payload: StockDetailPayload
): EvidenceClaim[] {
  const docs = payload.sourceDocuments ?? [];
  const sourceMap = new Map(docs.map((d) => [d.id, d]));
  const curr = payload.quote.currency || "USD";
  const sym = payload.quote.symbol;
  const period = payload.dataQuality?.dataAsOf ?? payload.quote.updatedAt.slice(0, 10);

  const secIds = docs
    .filter((d) => d.sourceType === "SEC_FILING" || d.sourceType === "SEC_XBRL")
    .map((d) => d.id);
  const priceIds = docs
    .filter((d) => d.sourceType === "PRICE_API" || d.sourceType === "SIMULATED")
    .map((d) => d.id);
  const newsIds = docs
    .filter((d) => d.sourceType === "OFFICIAL_NEWS" || d.sourceType === "SIMULATED")
    .map((d) => d.id);

  const allowedNumbers: number[] = [
    payload.quote.price,
    payload.quote.marketCap,
    payload.fundamentals.peRatio ?? NaN,
    payload.fundamentals.forwardPe ?? NaN,
    payload.fundamentals.pbRatio ?? NaN,
    payload.fundamentals.profitMarginPct ?? NaN,
    payload.fundamentals.revenueGrowthPct ?? NaN,
    payload.fundamentals.roePct ?? NaN,
    payload.fundamentals.debtToEquity ?? NaN,
    payload.fundamentalScorecard.score,
    payload.technicalSummary.score,
    payload.technicalSummary.latestRsi ?? NaN,
    payload.technicalSummary.supportLevel,
    payload.technicalSummary.resistanceLevel,
    payload.riskMetrics?.annualizedVolatilityPct ?? NaN,
    payload.riskMetrics?.maxDrawdownPct ?? NaN,
    payload.sentimentSummary.score,
    payload.analysis.compositeScore,
  ].filter((x) => Number.isFinite(x));

  const mapSources = (ids: string[]) =>
    ids
      .map((id) => sourceMap.get(id))
      .filter((d): d is SourceDocumentRecord => Boolean(d))
      .map((d) => ({
        id: d.id,
        title: d.title,
        provider: d.provider,
        url: d.sourceUrl,
        publishedAt: d.publishedAt,
        retrievedAt: d.retrievedAt,
      }));

  const makeClaim = (params: {
    id: string;
    agentName: string;
    statement: string;
    metricKey: string;
    supportingValue: string;
    calculationFormula: string;
    supportingSourceIds: string[];
    contradictingSourceIds?: string[];
  }): EvidenceClaim => {
    const audit = auditClaimGrounding({
      statement: params.statement,
      supportingSourceIds: params.supportingSourceIds,
      sourceMap,
      allowedNumbers,
    });
    return {
      id: params.id,
      jobId,
      symbol: sym,
      agentName: params.agentName,
      statement: params.statement,
      metricKey: params.metricKey,
      supportingValue: params.supportingValue,
      calculationFormula: params.calculationFormula,
      reportingPeriod: period,
      verificationStatus:
        payload.source === "simulated" && audit.status === "verified_source"
          ? "calculated"
          : audit.status,
      supportingSourceIds: params.supportingSourceIds.filter((id) => sourceMap.has(id)),
      contradictingSourceIds: (params.contradictingSourceIds ?? []).filter((id) =>
        sourceMap.has(id)
      ),
      semanticAuditScore: audit.score,
      auditNote:
        payload.source === "simulated"
          ? "Simulated fallback snapshot — confirm figures on live exchange feed."
          : audit.note,
      sources: mapSources(params.supportingSourceIds),
    };
  };

  const hasFundTechConflict =
    (payload.coordination?.disagreements.length ?? 0) > 0;

  return [
    makeClaim({
      id: "CLM-FUND-01",
      agentName: "fundamental_agent",
      statement: `${sym} scores Grade ${payload.fundamentalScorecard.grade} (${payload.fundamentalScorecard.score}/100) with profit margin ${payload.fundamentals.profitMarginPct?.toFixed(1) ?? "N/A"}% and P/E ${payload.fundamentals.peRatio ?? "N/A"}x.`,
      metricKey: "fundamental_scorecard",
      supportingValue: `${payload.fundamentalScorecard.score}/100 (P/E ${payload.fundamentals.peRatio ?? "N/A"}x)`,
      calculationFormula: "scoreFundamentals(quote, fundamentals) — valuation, growth, margin, ROE, leverage",
      supportingSourceIds: secIds.length > 0 ? secIds : priceIds,
      contradictingSourceIds: hasFundTechConflict ? priceIds : [],
    }),
    makeClaim({
      id: "CLM-TECH-01",
      agentName: "technical_agent",
      statement: `Historical price posture reads ${payload.technicalSummary.overallBias} (score ${payload.technicalSummary.score}) at ${formatCurrency(payload.quote.price, curr)}, RSI-14 ${payload.technicalSummary.latestRsi?.toFixed(1) ?? "N/A"}.`,
      metricKey: "technical_summary",
      supportingValue: `${payload.technicalSummary.overallBias} (RSI ${payload.technicalSummary.latestRsi?.toFixed(1) ?? "N/A"})`,
      calculationFormula: "Wilder RSI-14 + MACD(12,26,9) + SMA(20/50/200) composite bias",
      supportingSourceIds: priceIds,
      contradictingSourceIds: hasFundTechConflict ? secIds : [],
    }),
    makeClaim({
      id: "CLM-RISK-01",
      agentName: "risk_agent",
      statement: `Annualized volatility stands at ${payload.riskMetrics?.annualizedVolatilityPct?.toFixed(1) ?? "N/A"}% with max drawdown ${payload.riskMetrics?.maxDrawdownPct?.toFixed(1) ?? "N/A"}% over ${payload.riskMetrics?.windowLabel ?? "period"}.`,
      metricKey: "risk_metrics",
      supportingValue: `Vol ${payload.riskMetrics?.annualizedVolatilityPct?.toFixed(1) ?? "N/A"}% / MDD ${payload.riskMetrics?.maxDrawdownPct?.toFixed(1) ?? "N/A"}%`,
      calculationFormula: "stdev(daily_returns) * sqrt(252) and peak-to-trough max drawdown",
      supportingSourceIds: priceIds,
    }),
    makeClaim({
      id: "CLM-NEWS-01",
      agentName: "news_sentiment_agent",
      statement: `Headline flow leans ${payload.sentimentSummary.label} (score ${payload.sentimentSummary.score}) across ${payload.news.length} tracked article(s).`,
      metricKey: "news_sentiment",
      supportingValue: `${payload.sentimentSummary.label} (${payload.sentimentSummary.score})`,
      calculationFormula: "Polarity balance across deduplicated verified announcements",
      supportingSourceIds: newsIds.length > 0 ? newsIds : priceIds,
    }),
    makeClaim({
      id: "CLM-SYNTH-01",
      agentName: "supervisor_composer",
      statement: `${sym} overall composite score is ${payload.analysis.compositeScore}/100 (${payload.analysis.stance}); support ${formatCurrency(payload.technicalSummary.supportLevel, curr)}, resistance ${formatCurrency(payload.technicalSummary.resistanceLevel, curr)}.`,
      metricKey: "composite_score",
      supportingValue: `${payload.analysis.compositeScore}/100 (${payload.analysis.stance})`,
      calculationFormula: "Blended fundamental + technical + sentiment synthesis with citation gating",
      supportingSourceIds: docs.slice(0, 4).map((d) => d.id),
    }),
  ];
}
