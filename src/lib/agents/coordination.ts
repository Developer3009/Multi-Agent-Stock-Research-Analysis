import type { StockDetailPayload } from "@/types/stock";

export type SpecialistAgentKey =
  | "fundamental_agent"
  | "technical_agent"
  | "news_sentiment_agent"
  | "risk_agent"
  | "ml_forecast_agent";

export interface ResearchAgentPlan {
  selectedAgents: SpecialistAgentKey[];
  skippedAgents: SpecialistAgentKey[];
  scopeNote: string;
  question: string | null;
}

const ALL_AGENTS: SpecialistAgentKey[] = [
  "fundamental_agent",
  "technical_agent",
  "news_sentiment_agent",
  "risk_agent",
  "ml_forecast_agent",
];

const TOPIC_PATTERNS: Record<SpecialistAgentKey, RegExp> = {
  fundamental_agent:
    /\b(fundamental|valuation|p\/e|pe|p\/b|pb|eps|revenue|margin|profit|roe|debt|cash flow|fcf|dcf|balance sheet|earnings|dividend|cheap|expensive|overvalued|undervalued)\b/i,
  technical_agent:
    /\b(technical|chart|rsi|macd|sma|ema|moving average|bollinger|support|resistance|breakout|trend|momentum|vwap|orb|pivot|fib|candle|pattern)\b/i,
  news_sentiment_agent:
    /\b(news|headline|sentiment|filing|sec|announcement|catalyst|earnings call|lawsuit|regulatory|acquisition|merger|rumor|media)\b/i,
  risk_agent:
    /\b(risk|volatility|drawdown|var|beta|downside|crash|safe|danger|leverage|stress|conflict|disagree)\b/i,
  ml_forecast_agent:
    /\b(forecast|predict|ml|machine learning|ridge|scenario|cone|7d|30d|projection|outlook|range|bull case|bear case)\b/i,
};

/**
 * Question-driven selective routing inspired by Shoaib-Siddiq's plan_research().
 * Empty/broad questions run all 5 specialists; focused questions run only relevant ones
 * (always keeping risk_agent when >= 2 specialists are active or when explicitly asked).
 */
export function planResearchAgents(question?: string | null): ResearchAgentPlan {
  const clean = question?.trim() || "";
  if (!clean || clean.length < 4) {
    return {
      selectedAgents: [...ALL_AGENTS],
      skippedAgents: [],
      scopeNote: "Full 5-agent coverage executed (no focused question filter).",
      question: null,
    };
  }

  const isBroad = /\b(full|complete|comprehensive|everything|all|overview|deep dive|report)\b/i.test(clean);
  if (isBroad) {
    return {
      selectedAgents: [...ALL_AGENTS],
      skippedAgents: [],
      scopeNote: `Full 5-agent coverage executed for question: "${clean.slice(0, 120)}".`,
      question: clean.slice(0, 300),
    };
  }

  const matched = ALL_AGENTS.filter((agent) => TOPIC_PATTERNS[agent].test(clean));
  if (matched.length === 0) {
    return {
      selectedAgents: [...ALL_AGENTS],
      skippedAgents: [],
      scopeNote: `Question did not narrow to a single domain; running all 5 specialists.`,
      question: clean.slice(0, 300),
    };
  }

  const selectedSet = new Set<SpecialistAgentKey>(matched);
  // Keep risk_agent when combining multiple domains so conflicts remain audited
  if (selectedSet.size >= 2) {
    selectedSet.add("risk_agent");
  }

  const selectedAgents = ALL_AGENTS.filter((a) => selectedSet.has(a));
  const skippedAgents = ALL_AGENTS.filter((a) => !selectedSet.has(a));

  return {
    selectedAgents,
    skippedAgents,
    scopeNote: `Focused plan for "${clean.slice(0, 100)}": ran ${selectedAgents.length}/5 specialists${
      skippedAgents.length > 0 ? ` (skipped ${skippedAgents.join(", ")})` : ""
    }.`,
    question: clean.slice(0, 300),
  };
}

export type FailureCategory =
  | "TIMEOUT"
  | "TRANSIENT"
  | "INVALID_SCHEMA"
  | "INVALID_DATA"
  | "PERMANENT"
  | "UNKNOWN";

export function classifyAgentFailure(error: unknown): {
  category: FailureCategory;
  retryable: boolean;
  reason: string;
} {
  const msg = error instanceof Error ? error.message : String(error ?? "Unknown error");
  const lower = msg.toLowerCase();

  if (lower.includes("timeout") || lower.includes("aborted") || lower.includes("timed out")) {
    return { category: "TIMEOUT", retryable: true, reason: msg.slice(0, 180) };
  }
  if (
    lower.includes("429") ||
    lower.includes("rate limit") ||
    lower.includes("502") ||
    lower.includes("503") ||
    lower.includes("504") ||
    lower.includes("500") ||
    lower.includes("network") ||
    lower.includes("econnreset")
  ) {
    return { category: "TRANSIENT", retryable: true, reason: msg.slice(0, 180) };
  }
  if (lower.includes("json") || lower.includes("schema") || lower.includes("non-finite")) {
    return { category: "INVALID_SCHEMA", retryable: true, reason: msg.slice(0, 180) };
  }
  if (lower.includes("401") || lower.includes("403") || lower.includes("invalid api key") || lower.includes("not configured")) {
    return { category: "PERMANENT", retryable: false, reason: msg.slice(0, 180) };
  }
  if (lower.includes("invalid") || lower.includes("missing required") || lower.includes("currency mismatch")) {
    return { category: "INVALID_DATA", retryable: false, reason: msg.slice(0, 180) };
  }
  return { category: "UNKNOWN", retryable: false, reason: msg.slice(0, 180) };
}

export interface CoordinationAnalysis {
  agreements: string[];
  disagreements: string[];
  compatibleSignals: string[];
  unresolvedSignals: string[];
  consensusLevel: "high" | "mixed" | "divergent";
}

function signOfBias(label: string): -1 | 0 | 1 {
  const lower = label.toLowerCase();
  if (lower.includes("bullish") || lower.includes("positive") || lower.includes("undervalued")) {
    return 1;
  }
  if (lower.includes("bearish") || lower.includes("negative") || lower.includes("rich")) {
    return -1;
  }
  return 0;
}

/**
 * Deterministic cross-agent claim & conflict analyzer
 * (inspired by m-sai-kumar's coordination.py & Atharva/Gayatri conflict checks).
 */
export function analyzeCrossAgentCoordination(
  payload: StockDetailPayload,
  options: { includeFilings?: boolean; skippedAgents?: SpecialistAgentKey[] } = {}
): CoordinationAnalysis {
  const agreements: string[] = [];
  const disagreements: string[] = [];
  const compatibleSignals: string[] = [];
  const unresolvedSignals: string[] = [];

  const fundScore = payload.fundamentalScorecard.score;
  const fundSign: -1 | 0 | 1 = fundScore >= 68 ? 1 : fundScore <= 42 ? -1 : 0;
  const techSign = signOfBias(payload.technicalSummary.overallBias);
  const sentSign = signOfBias(payload.sentimentSummary.label);

  // 1. Fundamental vs Technical
  if (fundSign !== 0 && techSign !== 0) {
    if (fundSign === techSign) {
      agreements.push(
        `Fundamental quality (Grade ${payload.fundamentalScorecard.grade}, ${fundScore}/100) aligns with ${payload.technicalSummary.overallBias} technical posture.`
      );
    } else {
      disagreements.push(
        `Divergence: Fundamentals lean ${fundSign > 0 ? "constructive" : "weak"} (Grade ${payload.fundamentalScorecard.grade}, ${fundScore}/100) while technicals read ${payload.technicalSummary.overallBias} (${payload.technicalSummary.score}).`
      );
    }
  } else {
    compatibleSignals.push(
      `Fundamental score (${fundScore}/100) and technical bias (${payload.technicalSummary.overallBias}) show no sharp contradiction.`
    );
  }

  // 2. Technical momentum internal divergence (RSI vs MACD)
  const rsi = payload.technicalSummary.latestRsi;
  const macd = payload.technicalSummary.latestMacd;
  const macdSig = payload.technicalSummary.latestMacdSignal;
  if (typeof rsi === "number" && typeof macd === "number" && typeof macdSig === "number") {
    const macdDiff = macd - macdSig;
    if (rsi >= 70 && macdDiff < 0) {
      disagreements.push(
        `Internal momentum conflict: RSI-14 is overbought (${rsi.toFixed(1)}) while MACD histogram is negative (${macdDiff.toFixed(2)}).`
      );
    } else if (rsi <= 30 && macdDiff > 0) {
      disagreements.push(
        `Internal momentum conflict: RSI-14 is oversold (${rsi.toFixed(1)}) while MACD histogram turned positive (+${macdDiff.toFixed(2)}).`
      );
    }
  }

  // 3. Technical vs News Sentiment
  if (options.includeFilings !== false && payload.news.length > 0) {
    if (techSign !== 0 && sentSign !== 0) {
      if (techSign === sentSign) {
        agreements.push(
          `Headline sentiment (${payload.sentimentSummary.label}, ${payload.sentimentSummary.score}) confirms ${payload.technicalSummary.overallBias} price trend.`
        );
      } else {
        disagreements.push(
          `Sentiment-price divergence: Technicals are ${payload.technicalSummary.overallBias} while news flow leans ${payload.sentimentSummary.label} (${payload.sentimentSummary.score}).`
        );
      }
    } else {
      compatibleSignals.push(
        `News sentiment (${payload.sentimentSummary.label}) is balanced relative to price action.`
      );
    }
  } else {
    unresolvedSignals.push(
      options.includeFilings === false
        ? "News & filing sentiment was skipped by request."
        : "News sentiment is unresolved because no verified headlines were available."
    );
  }

  // 4. Risk vs Directional Strength
  const vol = payload.riskMetrics?.annualizedVolatilityPct;
  const mdd = payload.riskMetrics?.maxDrawdownPct;
  if (techSign > 0 && typeof vol === "number" && vol >= 40) {
    disagreements.push(
      `Elevated risk caution: Price trend is ${payload.technicalSummary.overallBias}, yet annualized volatility is high (${vol.toFixed(1)}%).`
    );
  }
  if (fundSign > 0 && typeof mdd === "number" && Math.abs(mdd) >= 30) {
    compatibleSignals.push(
      `Fundamental quality remains ${payload.fundamentalScorecard.grade}, though historical max drawdown (${mdd.toFixed(1)}%) signals meaningful cyclical swings.`
    );
  }

  // 5. ML Forecast alignment vs Technical bias
  const h30 = payload.mlForecast?.horizons.find((h) => h.horizonDays === 30);
  if (h30 && h30.confidence !== "insufficient") {
    const mlSign: -1 | 0 | 1 = h30.baseReturnPct >= 1.5 ? 1 : h30.baseReturnPct <= -1.5 ? -1 : 0;
    if (mlSign !== 0 && techSign !== 0) {
      if (mlSign === techSign) {
        agreements.push(
          `30D ML base scenario (${h30.baseReturnPct >= 0 ? "+" : ""}${h30.baseReturnPct}%) aligns directionally with ${payload.technicalSummary.overallBias} technical posture.`
        );
      } else {
        disagreements.push(
          `Model vs trend conflict: 30D ML base scenario (${h30.baseReturnPct >= 0 ? "+" : ""}${h30.baseReturnPct}%) opposes ${payload.technicalSummary.overallBias} technical bias.`
        );
      }
    }
  } else {
    unresolvedSignals.push("30D ML forecast cone has insufficient training history.");
  }

  // 6. Data quality / skipped agents
  if (payload.source === "simulated" || payload.dataQuality?.staleData) {
    unresolvedSignals.push(
      "Live market feed unavailable or simulated mode selected — verify prices independently."
    );
  }
  if (options.skippedAgents && options.skippedAgents.length > 0) {
    unresolvedSignals.push(
      `Skipped specialist(s) under focused question routing: ${options.skippedAgents.join(", ")}.`
    );
  }

  const consensusLevel: CoordinationAnalysis["consensusLevel"] =
    disagreements.length >= 2
      ? "divergent"
      : disagreements.length === 1 || unresolvedSignals.length >= 2
        ? "mixed"
        : "high";

  return {
    agreements,
    disagreements,
    compatibleSignals,
    unresolvedSignals,
    consensusLevel,
  };
}
