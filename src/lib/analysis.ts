import { formatCurrency, formatMarketCap } from "@/lib/format";
import type {
  FundamentalScorecard,
  NewsItem,
  SentimentSummary,
  StockFundamentals,
  StockMindAnalysis,
  StockQuote,
  TechnicalSummary,
} from "@/types/stock";
import { scoreToBias } from "./indicators";

const POSITIVE_WORDS = [
  "beat",
  "beats",
  "surge",
  "surges",
  "growth",
  "record",
  "upgrade",
  "upgraded",
  "outperform",
  "strong",
  "profit",
  "expansion",
  "ai",
  "partnership",
  "buyback",
  "rally",
  "bullish",
  "accelerates",
  "launch",
  "breakthrough",
];

const NEGATIVE_WORDS = [
  "miss",
  "misses",
  "drop",
  "drops",
  "fall",
  "falls",
  "downgrade",
  "downgraded",
  "lawsuit",
  "probe",
  "investigation",
  "decline",
  "weak",
  "cut",
  "cuts",
  "layoffs",
  "warning",
  "risk",
  "bearish",
  "delay",
  "antitrust",
  "slump",
];

export function analyzeHeadlineSentiment(title: string): {
  sentiment: "positive" | "neutral" | "negative";
  sentimentScore: number;
} {
  const tokens = title.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/);
  let pos = 0;
  let neg = 0;
  for (const token of tokens) {
    if (POSITIVE_WORDS.includes(token)) pos += 1;
    if (NEGATIVE_WORDS.includes(token)) neg += 1;
  }

  const raw = pos - neg;
  if (raw > 0) {
    return {
      sentiment: "positive",
      sentimentScore: Math.min(1, 0.35 + raw * 0.25),
    };
  }
  if (raw < 0) {
    return {
      sentiment: "negative",
      sentimentScore: Math.max(-1, -0.35 + raw * 0.25),
    };
  }
  return { sentiment: "neutral", sentimentScore: 0 };
}

export function summarizeSentiment(news: NewsItem[]): SentimentSummary {
  if (news.length === 0) {
    return {
      label: "Neutral",
      score: 0,
      positiveCount: 0,
      neutralCount: 0,
      negativeCount: 0,
    };
  }

  let positiveCount = 0;
  let neutralCount = 0;
  let negativeCount = 0;
  let sum = 0;

  for (const item of news) {
    sum += item.sentimentScore;
    if (item.sentiment === "positive") positiveCount++;
    else if (item.sentiment === "negative") negativeCount++;
    else neutralCount++;
  }

  const avgScore = Math.round((sum / news.length) * 100);
  const label =
    avgScore >= 15 ? "Bullish" : avgScore <= -15 ? "Bearish" : "Neutral";

  return {
    label,
    score: Math.max(-100, Math.min(100, avgScore)),
    positiveCount,
    neutralCount,
    negativeCount,
  };
}

export function scoreFundamentals(
  quote: StockQuote,
  fundamentals: StockFundamentals
): FundamentalScorecard {
  let score = 55;
  const highlights: string[] = [];
  const risks: string[] = [];

  if (fundamentals.revenueGrowthPct !== null) {
    if (fundamentals.revenueGrowthPct >= 15) {
      score += 14;
      highlights.push(
        `Strong top-line momentum (+${fundamentals.revenueGrowthPct.toFixed(1)}% YoY revenue growth).`
      );
    } else if (fundamentals.revenueGrowthPct >= 5) {
      score += 6;
      highlights.push(
        `Steady revenue expansion (+${fundamentals.revenueGrowthPct.toFixed(1)}% YoY).`
      );
    } else if (fundamentals.revenueGrowthPct < 0) {
      score -= 10;
      risks.push(
        `Contracting revenue (${fundamentals.revenueGrowthPct.toFixed(1)}% YoY).`
      );
    }
  }

  if (fundamentals.profitMarginPct !== null) {
    if (fundamentals.profitMarginPct >= 20) {
      score += 12;
      highlights.push(
        `High net profitability (${fundamentals.profitMarginPct.toFixed(1)}% profit margin).`
      );
    } else if (fundamentals.profitMarginPct >= 10) {
      score += 5;
    } else if (fundamentals.profitMarginPct < 5) {
      score -= 8;
      risks.push(
        `Thin net margins (${fundamentals.profitMarginPct.toFixed(1)}%) leave less cushion.`
      );
    }
  }

  let valuationLabel: FundamentalScorecard["valuationLabel"] = "N/A";
  const pe = fundamentals.forwardPe ?? fundamentals.peRatio;
  if (pe !== null && pe > 0) {
    if (pe < 18) {
      valuationLabel = "Undervalued";
      score += 10;
      highlights.push(`Reasonable earnings multiple (${pe.toFixed(1)}x).`);
    } else if (pe <= 32) {
      valuationLabel = "Fair Value";
      score += 3;
    } else {
      valuationLabel = "Rich Valuation";
      score -= 6;
      risks.push(
        `Elevated earnings multiple (${pe.toFixed(1)}x) embeds high growth expectations.`
      );
    }
  }

  if (fundamentals.pbRatio !== null && fundamentals.pbRatio !== undefined && fundamentals.pbRatio > 0) {
    if (fundamentals.pbRatio < 2.5) {
      score += 4;
      highlights.push(
        `Modest Price-to-Book ratio (${fundamentals.pbRatio.toFixed(2)}x book value).`
      );
    } else if (fundamentals.pbRatio > 15) {
      risks.push(
        `Elevated Price-to-Book multiple (${fundamentals.pbRatio.toFixed(2)}x) reflects high intangible expectations.`
      );
    }
  }

  if (fundamentals.debtToEquity !== null) {
    if (fundamentals.debtToEquity < 0.6) {
      score += 6;
      highlights.push(
        `Conservative balance sheet (Debt/Equity ${fundamentals.debtToEquity.toFixed(2)}).`
      );
    } else if (fundamentals.debtToEquity > 1.8) {
      score -= 8;
      risks.push(
        `Higher financial leverage (Debt/Equity ${fundamentals.debtToEquity.toFixed(2)}).`
      );
    }
  }

  if (fundamentals.analystTargetPrice && quote.price > 0) {
    const impliedUpside =
      ((fundamentals.analystTargetPrice - quote.price) / quote.price) * 100;
    if (impliedUpside >= 12) {
      score += 5;
      highlights.push(
        `Consensus target (${formatCurrency(fundamentals.analystTargetPrice, quote.currency)}) implies +${impliedUpside.toFixed(1)}% upside.`
      );
    } else if (impliedUpside <= -8) {
      score -= 5;
      risks.push(
        `Trading above consensus target (${formatCurrency(fundamentals.analystTargetPrice, quote.currency)}).`
      );
    }
  }

  if (highlights.length === 0) {
    highlights.push(
      `Market capitalization of ${formatMarketCap(quote.marketCap, quote.currency)} provides institutional liquidity.`
    );
  }
  if (risks.length === 0) {
    risks.push(
      "Macro interest-rate shifts and sector multiple compression remain key external risks."
    );
  }

  const clamped = Math.max(15, Math.min(98, Math.round(score)));
  const grade: FundamentalScorecard["grade"] =
    clamped >= 80 ? "A" : clamped >= 65 ? "B" : clamped >= 50 ? "C" : "D";

  return {
    score: clamped,
    grade,
    valuationLabel,
    highlights,
    risks,
  };
}

export function buildQuantAnalysis(params: {
  quote: StockQuote;
  fundamentals: StockFundamentals;
  technicalSummary: TechnicalSummary;
  sentimentSummary: SentimentSummary;
  fundamentalScorecard: FundamentalScorecard;
}): StockMindAnalysis {
  const {
    quote,
    fundamentals,
    technicalSummary,
    sentimentSummary,
    fundamentalScorecard,
  } = params;

  const tech0100 = (technicalSummary.score + 100) / 2;
  const sent0100 = (sentimentSummary.score + 100) / 2;
  const compositeScore = Math.round(
    fundamentalScorecard.score * 0.45 + tech0100 * 0.35 + sent0100 * 0.2
  );

  const stance = scoreToBias(Math.round((compositeScore - 50) * 2));

  const rangeSpan = quote.high52W - quote.low52W;
  const rangePos =
    rangeSpan > 0 ? Math.round(((quote.price - quote.low52W) / rangeSpan) * 100) : 50;

  const headline = `${quote.symbol} shows ${stance.toLowerCase()} alignment (${compositeScore}/100) — ${technicalSummary.overallBias.toLowerCase()} technicals paired with Grade ${fundamentalScorecard.grade} fundamentals.`;

  const summary = `${quote.name} (${quote.symbol}) trades at ${formatCurrency(quote.price, quote.currency)} (${quote.changePercent >= 0 ? "+" : ""}${quote.changePercent.toFixed(2)}% today), positioned at the ${rangePos}th percentile of its 52-week range (${formatCurrency(quote.low52W, quote.currency)} – ${formatCurrency(quote.high52W, quote.currency)}). Technical momentum registers ${technicalSummary.overallBias} (score ${technicalSummary.score > 0 ? "+" : ""}${technicalSummary.score}), while news flow leans ${sentimentSummary.label.toLowerCase()}.`;

  const bullCase = [
    ...fundamentalScorecard.highlights.slice(0, 2),
    technicalSummary.score >= 15
      ? `Positive chart momentum with nearby support around ${formatCurrency(technicalSummary.supportLevel, quote.currency)}.`
      : `Potential mean-reversion setup if buyers defend the ${formatCurrency(technicalSummary.supportLevel, quote.currency)} support zone.`,
  ];

  const bearCase = [
    ...fundamentalScorecard.risks.slice(0, 2),
    `Near-term overhead resistance sits near ${formatCurrency(technicalSummary.resistanceLevel, quote.currency)}${technicalSummary.volatilityPct ? ` with ${technicalSummary.volatilityPct.toFixed(1)}% daily ATR volatility` : ""}.`,
  ];

  const catalysts = [
    fundamentals.analystTargetPrice
      ? `Street target benchmark: ${formatCurrency(fundamentals.analystTargetPrice, quote.currency)}`
      : `52-week breakout watch above ${formatCurrency(quote.high52W, quote.currency)}`,
    `Key technical inflection: Support ${formatCurrency(technicalSummary.supportLevel, quote.currency)} / Resistance ${formatCurrency(technicalSummary.resistanceLevel, quote.currency)}`,
    `News sentiment balance: ${sentimentSummary.positiveCount} positive, ${sentimentSummary.neutralCount} neutral, ${sentimentSummary.negativeCount} negative`,
  ];

  const technicalAlignment =
    technicalSummary.score >= 15 && fundamentalScorecard.score >= 65
      ? "Aligned Bullish — Fundamentals and price trend confirm each other."
      : technicalSummary.score <= -15 && fundamentalScorecard.score >= 65
        ? "Divergent — Solid fundamentals amid short-term technical weakness."
        : technicalSummary.score >= 15 && fundamentalScorecard.score < 60
          ? "Momentum-Led — Price action outpaces underlying valuation metrics."
          : "Balanced / Consolidation — Awaiting a clearer catalyst or breakout.";

  return {
    symbol: quote.symbol,
    generatedAt: new Date().toISOString(),
    engine: "stock-mind-quant",
    compositeScore,
    stance,
    headline,
    summary,
    bullCase,
    bearCase,
    catalysts,
    technicalAlignment,
    disclaimer:
      "Lucid Trade AI provides informational research and quantitative analytics only. No real-money trading is supported, and nothing here constitutes financial advice.",
  };
}
