import { formatCurrency } from "@/lib/format";
import { computeADX, computeOBV, computeStochastic, computeVolumeProfile } from "@/lib/indicators";
import { computeDcfValuation, deriveDcfInputsFromPayload, deriveDefaultDcfAssumptions } from "@/lib/valuation";
import type { StockDetailPayload } from "@/types/stock";

export type TraderPersona = "intraday" | "swing" | "positional" | "long_term";

export interface PersonaWeights {
  persona: TraderPersona;
  label: string;
  holdingPeriod: string;
  weights: {
    technical: number;
    fundamental: number;
    sentiment: number;
    risk: number;
    ml: number;
  };
  weightedScore: number; // 0..100
  posture: string;
  focusNote: string;
}

const PERSONA_CONFIG: Record<
  TraderPersona,
  {
    label: string;
    holdingPeriod: string;
    weights: PersonaWeights["weights"];
    focusNote: string;
  }
> = {
  intraday: {
    label: "Intraday",
    holdingPeriod: "Minutes to hours",
    weights: { technical: 40, fundamental: 5, sentiment: 20, risk: 20, ml: 15 },
    focusNote: "Emphasizes VWAP, 15m ORB, volume surge, RSI/Stochastic momentum, and breaking news.",
  },
  swing: {
    label: "Swing",
    holdingPeriod: "Days to weeks",
    weights: { technical: 35, fundamental: 15, sentiment: 15, risk: 15, ml: 20 },
    focusNote: "Balances trend structure (ADX/MACD/S&R), volume profile POC, ML cones, and catalysts.",
  },
  positional: {
    label: "Positional",
    holdingPeriod: "Weeks to months",
    weights: { technical: 20, fundamental: 35, sentiment: 15, risk: 15, ml: 15 },
    focusNote: "Combines multi-month trend confirmation with margins, earnings growth, and risk regimes.",
  },
  long_term: {
    label: "Long-Term",
    holdingPeriod: "Months to years",
    weights: { technical: 5, fundamental: 55, sentiment: 10, risk: 20, ml: 10 },
    focusNote: "Prioritizes durable ROE, margins, balance-sheet leverage, cash generation, and DCF valuation.",
  },
};

export function computePersonaConsensus(
  payload: StockDetailPayload,
  persona: TraderPersona
): PersonaWeights {
  const cfg = PERSONA_CONFIG[persona];
  const tech0100 = Math.max(0, Math.min(100, (payload.technicalSummary.score + 100) / 2));
  const fund0100 = Math.max(0, Math.min(100, payload.fundamentalScorecard.score));
  const sent0100 = Math.max(0, Math.min(100, (payload.sentimentSummary.score + 100) / 2));
  const vol = payload.riskMetrics?.annualizedVolatilityPct ?? 25;
  const risk0100 = Math.max(10, Math.min(95, 100 - Math.max(0, vol - 12) * 1.6));
  const h30 = payload.mlForecast?.horizons.find((h) => h.horizonDays === 30);
  const ml0100 =
    h30 && h30.confidence !== "insufficient"
      ? Math.max(15, Math.min(90, 50 + h30.baseReturnPct * 4))
      : 50;

  const w = cfg.weights;
  const weightedScore = Math.round(
    (tech0100 * w.technical +
      fund0100 * w.fundamental +
      sent0100 * w.sentiment +
      risk0100 * w.risk +
      ml0100 * w.ml) /
      100
  );

  const posture =
    weightedScore >= 68
      ? "Constructive Setup"
      : weightedScore >= 52
        ? "Moderately Supportive"
        : weightedScore >= 42
          ? "Mixed / Wait"
          : "Cautious / Defensive";

  return {
    persona,
    label: cfg.label,
    holdingPeriod: cfg.holdingPeriod,
    weights: cfg.weights,
    weightedScore,
    posture,
    focusNote: cfg.focusNote,
  };
}

export interface ThreeScenarioPlaybook {
  regimeLabel: string;
  bullish: { title: string; triggers: string[] };
  sideways: { title: string; triggers: string[] };
  bearish: { title: string; triggers: string[] };
  disclaimer: string;
}

export interface AdvancedMicroIndicators {
  stochasticK: number | null;
  stochasticD: number | null;
  stochasticSignal: "Overbought" | "Oversold" | "Neutral";
  adx14: number | null;
  plusDi: number | null;
  minusDi: number | null;
  trendRegime: "Strong Trend" | "Developing Trend" | "Sideways / Choppy";
  obvDirection: "Accumulation" | "Distribution" | "Flat";
  obvChange20dPct: number | null;
  volumeProfile: ReturnType<typeof computeVolumeProfile>;
}

export function computeAdvancedIndicators(payload: StockDetailPayload): AdvancedMicroIndicators {
  const stoch = computeStochastic(payload.bars, 14, 3);
  const adx = computeADX(payload.bars, 14);
  const obv = computeOBV(payload.bars);
  const volumeProfile = computeVolumeProfile(payload.bars, 10);

  const last = <T>(arr: (T | null)[]): T | null => {
    for (let i = arr.length - 1; i >= 0; i--) {
      if (arr[i] !== null) return arr[i] as T;
    }
    return null;
  };

  const k = last(stoch.k);
  const d = last(stoch.d);
  const stochasticSignal: AdvancedMicroIndicators["stochasticSignal"] =
    k !== null && k >= 80 ? "Overbought" : k !== null && k <= 20 ? "Oversold" : "Neutral";

  const adxVal = last(adx.adx);
  const plusDi = last(adx.plusDi);
  const minusDi = last(adx.minusDi);
  const trendRegime: AdvancedMicroIndicators["trendRegime"] =
    adxVal !== null && adxVal >= 25
      ? "Strong Trend"
      : adxVal !== null && adxVal >= 18
        ? "Developing Trend"
        : "Sideways / Choppy";

  let obvDirection: AdvancedMicroIndicators["obvDirection"] = "Flat";
  let obvChange20dPct: number | null = null;
  if (obv.length >= 21) {
    const recent = obv[obv.length - 1];
    const prior = obv[obv.length - 21];
    const delta = recent - prior;
    obvDirection = delta > 0 ? "Accumulation" : delta < 0 ? "Distribution" : "Flat";
    const denom = Math.abs(prior) > 0 ? Math.abs(prior) : Math.max(1, Math.abs(recent));
    obvChange20dPct = Number(((delta / denom) * 100).toFixed(1));
  }

  return {
    stochasticK: k !== null ? Number(k.toFixed(1)) : null,
    stochasticD: d !== null ? Number(d.toFixed(1)) : null,
    stochasticSignal,
    adx14: adxVal !== null ? Number(adxVal.toFixed(1)) : null,
    plusDi: plusDi !== null ? Number(plusDi.toFixed(1)) : null,
    minusDi: minusDi !== null ? Number(minusDi.toFixed(1)) : null,
    trendRegime,
    obvDirection,
    obvChange20dPct,
    volumeProfile,
  };
}

export function buildThreeScenarioPlaybook(
  payload: StockDetailPayload,
  adv: AdvancedMicroIndicators
): ThreeScenarioPlaybook {
  const curr = payload.quote.currency || "USD";
  const sup = formatCurrency(payload.technicalSummary.supportLevel, curr);
  const res = formatCurrency(payload.technicalSummary.resistanceLevel, curr);
  const poc =
    adv.volumeProfile.pocPrice !== null
      ? formatCurrency(adv.volumeProfile.pocPrice, curr)
      : sup;

  return {
    regimeLabel: `${adv.trendRegime}${adv.adx14 !== null ? ` (ADX ${adv.adx14})` : ""} · ${adv.obvDirection}`,
    bullish: {
      title: "Bullish Confirmation Scenario",
      triggers: [
        `Sustained close above resistance (${res}) backed by above-average volume.`,
        `OBV maintains upward flow (${adv.obvDirection}) with ADX rising above 22.`,
        `Fundamentals/earnings continue meeting or exceeding margin (${payload.fundamentals.profitMarginPct?.toFixed(1) ?? "N/A"}%) expectations.`,
      ],
    },
    sideways: {
      title: "Sideways / Range-Bound Scenario",
      triggers: [
        `Price oscillates between support (${sup}) and resistance (${res}), gravitating around Volume Profile POC (${poc}).`,
        `ADX stays below 20 indicating muted directional conviction.`,
        `News sentiment remains balanced (${payload.sentimentSummary.label}) with no major earnings or macro surprise.`,
      ],
    },
    bearish: {
      title: "Bearish Invalidation Scenario",
      triggers: [
        `High-volume breakdown below support (${sup}) with -DI exceeding +DI.`,
        `OBV turns lower (distribution) alongside deteriorating headline sentiment.`,
        `Macro risk-off shift or rising yields compress valuation multiples (${payload.fundamentals.peRatio ?? "N/A"}x P/E).`,
      ],
    },
    disclaimer:
      "Scenario planning framework for educational research only — NOT a trading signal or buy/sell recommendation.",
  };
}

export interface ReverseDcfResult {
  symbol: string;
  currency: string;
  currentPrice: number;
  waccPct: number;
  terminalGrowthPct: number;
  implied5yGrowthPct: number | null;
  historicalGrowthPct: number | null;
  optimismGapPts: number | null;
  interpretation: string;
}

/**
 * Reverse-DCF Solver: binary-searches the 5-year FCF growth rate required
 * for the DCF intrinsic value to equal today's live market price.
 */
export function computeReverseDcf(payload: StockDetailPayload): ReverseDcfResult | null {
  const inputs = deriveDcfInputsFromPayload(payload);
  if (!inputs) return null;
  const defaults = deriveDefaultDcfAssumptions(payload);

  const evalGrowth = (gPct: number): number =>
    computeDcfValuation(inputs, {
      currency: inputs.currency,
      forecastYears: 5,
      revenueOrFcfGrowthPct: gPct,
      fadeToTerminal: true,
      waccPct: defaults.waccPct,
      terminalGrowthPct: defaults.terminalGrowthPct,
    }).impliedPricePerShare;

  let lo = -25;
  let hi = 55;
  const loVal = evalGrowth(lo);
  const hiVal = evalGrowth(hi);

  let implied: number | null = null;
  if (inputs.currentPrice <= loVal) {
    implied = lo;
  } else if (inputs.currentPrice >= hiVal) {
    implied = hi;
  } else {
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const val = evalGrowth(mid);
      if (Math.abs(val - inputs.currentPrice) / inputs.currentPrice < 0.001) {
        implied = mid;
        break;
      }
      if (val < inputs.currentPrice) lo = mid;
      else hi = mid;
    }
    if (implied === null) implied = (lo + hi) / 2;
  }

  const impliedRounded = implied !== null ? Number(implied.toFixed(1)) : null;
  const hist =
    typeof payload.fundamentals.revenueGrowthPct === "number" &&
    Number.isFinite(payload.fundamentals.revenueGrowthPct)
      ? Number(payload.fundamentals.revenueGrowthPct.toFixed(1))
      : null;
  const gap =
    impliedRounded !== null && hist !== null
      ? Number((impliedRounded - hist).toFixed(1))
      : null;

  let interpretation = "Insufficient historical growth data for comparison.";
  if (impliedRounded !== null && hist !== null && gap !== null) {
    if (gap >= 5) {
      interpretation = `Market prices in ${impliedRounded}% annual growth vs ${hist}% recent growth (+${gap} pts optimism priced in).`;
    } else if (gap <= -5) {
      interpretation = `Market prices in only ${impliedRounded}% annual growth vs ${hist}% recent growth (${gap} pts skepticism / margin of safety).`;
    } else {
      interpretation = `Market-implied growth (${impliedRounded}%) tracks recent revenue growth (${hist}%) fairly closely.`;
    }
  }

  return {
    symbol: inputs.symbol,
    currency: inputs.currency,
    currentPrice: inputs.currentPrice,
    waccPct: defaults.waccPct,
    terminalGrowthPct: defaults.terminalGrowthPct,
    implied5yGrowthPct: impliedRounded,
    historicalGrowthPct: hist,
    optimismGapPts: gap,
    interpretation,
  };
}
