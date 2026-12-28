import { normalizeCurrencyCode } from "@/lib/format";
import type { StockDetailPayload, StockFundamentals } from "@/types/stock";

export interface DcfInputs {
  symbol: string;
  currency: string;
  currentPrice: number;
  baseFreeCashFlow: number; // In absolute currency units (e.g., USD or INR)
  sharesOutstanding: number; // Absolute share count
  totalDebt?: number;
  cashAndEquivalents?: number;
  dataSourceNote?: string;
}

export interface DcfAssumptions {
  currency: string;
  forecastYears: number; // 3..10
  revenueOrFcfGrowthPct: number; // Annual % during forecast period, e.g. 10 = 10%
  fadeToTerminal?: boolean; // Linearly fade annual growth toward terminalGrowthPct
  waccPct: number; // e.g. 9.5 = 9.5%
  terminalGrowthPct: number; // Must be strictly < waccPct
}

export interface DcfYearProjection {
  year: number;
  growthPct: number;
  projectedFcf: number;
  discountFactor: number;
  presentValueFcf: number;
}

export interface DcfValuationResult {
  symbol: string;
  currency: string;
  currentPrice: number;
  inputs: DcfInputs;
  assumptions: DcfAssumptions;
  projections: DcfYearProjection[];
  sumPvForecastFcf: number;
  terminalValue: number;
  pvTerminalValue: number;
  enterpriseValue: number;
  netDebt: number;
  equityValue: number;
  impliedPricePerShare: number;
  impliedUpsidePct: number;
  terminalShareOfEvPct: number;
  warnings: string[];
  disclaimer: string;
}

export interface DcfSensitivityGrid {
  waccValuesPct: number[];
  terminalGrowthValuesPct: number[];
  cells: Array<
    Array<{
      waccPct: number;
      terminalGrowthPct: number;
      impliedPrice: number | null;
      upsidePct: number | null;
    }>
  >;
}

const DCF_DISCLAIMER =
  "Educational DCF sensitivity model only — NOT investment advice or a target price. Small changes in WACC or terminal growth materially swing outputs.";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function deriveDcfInputsFromPayload(
  payload: StockDetailPayload
): DcfInputs | null {
  const price = payload.quote.price;
  const marketCap = payload.quote.marketCap;
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(marketCap) || marketCap <= 0) {
    return null;
  }

  const sharesOutstanding = marketCap / price;
  const fcfB = payload.fundamentals.freeCashFlowB;
  const currency = normalizeCurrencyCode(payload.quote.currency);
  const currencyScale = 1_000_000_000; // freeCashFlowB is stored in billions of quote currency

  let baseFreeCashFlow: number;
  let note: string;
  if (typeof fcfB === "number" && Number.isFinite(fcfB) && fcfB > 0) {
    baseFreeCashFlow = fcfB * currencyScale;
    note = "Derived from reported Free Cash Flow (B) and Market Cap / Price share estimate.";
  } else {
    // Conservative educational fallback: estimate FCF yield at 3.5% of Market Cap when FCF is missing
    const marginFactor =
      typeof payload.fundamentals.profitMarginPct === "number" &&
      payload.fundamentals.profitMarginPct > 0
        ? Math.min(0.08, Math.max(0.015, payload.fundamentals.profitMarginPct / 500))
        : 0.035;
    baseFreeCashFlow = marketCap * marginFactor;
    note = `Estimated FCF fallback (${(marginFactor * 100).toFixed(1)}% of market cap) because reported FCF was unavailable.`;
  }

  const debtToEquity =
    typeof payload.fundamentals.debtToEquity === "number" &&
    Number.isFinite(payload.fundamentals.debtToEquity) &&
    payload.fundamentals.debtToEquity >= 0
      ? payload.fundamentals.debtToEquity
      : 0.35;
  // Approximate net debt conservatively as fraction of book-to-market debt ratio proxy
  const totalDebt = marketCap * Math.min(0.8, debtToEquity * 0.25);

  return {
    symbol: payload.quote.symbol,
    currency,
    currentPrice: price,
    baseFreeCashFlow,
    sharesOutstanding,
    totalDebt,
    cashAndEquivalents: 0,
    dataSourceNote: note,
  };
}

export function deriveDefaultDcfAssumptions(
  payload: StockDetailPayload
): DcfAssumptions {
  const currency = normalizeCurrencyCode(payload.quote.currency);
  const revGrowth = payload.fundamentals.revenueGrowthPct ?? 8;
  const clampedGrowth = Math.max(-5, Math.min(25, revGrowth * 0.75));
  const beta =
    typeof payload.fundamentals.beta === "number" && Number.isFinite(payload.fundamentals.beta)
      ? Math.max(0.6, Math.min(2.0, payload.fundamentals.beta))
      : 1.05;

  // Higher baseline discount rate for INR (higher risk-free rate) vs USD
  const riskFree = currency === "INR" ? 6.8 : 4.2;
  const waccPct = round2(Math.max(6.5, Math.min(18, riskFree + beta * 4.5)));
  const terminalGrowthPct = currency === "INR" ? 4.0 : 2.5;

  return {
    currency,
    forecastYears: 5,
    revenueOrFcfGrowthPct: round2(clampedGrowth),
    fadeToTerminal: true,
    waccPct,
    terminalGrowthPct: Math.min(terminalGrowthPct, waccPct - 1.5),
  };
}

export function computeDcfValuation(
  inputs: DcfInputs,
  assumptions: DcfAssumptions
): DcfValuationResult {
  const inputCurr = normalizeCurrencyCode(inputs.currency);
  const assumptionCurr = normalizeCurrencyCode(assumptions.currency);
  if (inputCurr !== assumptionCurr) {
    throw new Error(
      `Currency mismatch: inputs are ${inputCurr} while assumptions are ${assumptionCurr}.`
    );
  }
  if (!Number.isFinite(inputs.baseFreeCashFlow) || inputs.baseFreeCashFlow <= 0) {
    throw new Error("Base Free Cash Flow must be a positive finite number.");
  }
  if (!Number.isFinite(inputs.sharesOutstanding) || inputs.sharesOutstanding <= 0) {
    throw new Error("Shares outstanding must be a positive finite number.");
  }
  if (!Number.isFinite(inputs.currentPrice) || inputs.currentPrice <= 0) {
    throw new Error("Current price must be a positive finite number.");
  }
  if (
    !Number.isInteger(assumptions.forecastYears) ||
    assumptions.forecastYears < 1 ||
    assumptions.forecastYears > 15
  ) {
    throw new Error("Forecast years must be an integer between 1 and 15.");
  }
  if (!Number.isFinite(assumptions.waccPct) || assumptions.waccPct <= 0 || assumptions.waccPct > 40) {
    throw new Error("WACC must be between 0% and 40%.");
  }
  if (
    !Number.isFinite(assumptions.terminalGrowthPct) ||
    assumptions.terminalGrowthPct < -5 ||
    assumptions.terminalGrowthPct > 15
  ) {
    throw new Error("Terminal growth rate must be between -5% and 15%.");
  }
  if (assumptions.terminalGrowthPct >= assumptions.waccPct) {
    throw new Error(
      `Invalid DCF parameters: terminal growth (${assumptions.terminalGrowthPct}%) must be strictly less than WACC (${assumptions.waccPct}%).`
    );
  }
  if (
    !Number.isFinite(assumptions.revenueOrFcfGrowthPct) ||
    assumptions.revenueOrFcfGrowthPct < -50 ||
    assumptions.revenueOrFcfGrowthPct > 60
  ) {
    throw new Error("Forecast FCF growth rate must be between -50% and 60%.");
  }

  const wacc = assumptions.waccPct / 100;
  const gTerminal = assumptions.terminalGrowthPct / 100;
  const gStart = assumptions.revenueOrFcfGrowthPct / 100;
  const n = assumptions.forecastYears;

  const projections: DcfYearProjection[] = [];
  let runningFcf = inputs.baseFreeCashFlow;
  let sumPvForecastFcf = 0;

  for (let year = 1; year <= n; year += 1) {
    const t = n > 1 ? (year - 1) / (n - 1) : 0;
    const growth = assumptions.fadeToTerminal
      ? gStart + (gTerminal - gStart) * t * 0.5
      : gStart;
    runningFcf *= 1 + growth;
    const discountFactor = 1 / Math.pow(1 + wacc, year);
    const presentValueFcf = runningFcf * discountFactor;
    sumPvForecastFcf += presentValueFcf;

    projections.push({
      year,
      growthPct: round2(growth * 100),
      projectedFcf: round2(runningFcf),
      discountFactor: Number(discountFactor.toFixed(6)),
      presentValueFcf: round2(presentValueFcf),
    });
  }

  const terminalValue = (runningFcf * (1 + gTerminal)) / (wacc - gTerminal);
  const pvTerminalValue = terminalValue / Math.pow(1 + wacc, n);
  const enterpriseValue = sumPvForecastFcf + pvTerminalValue;
  const netDebt = (inputs.totalDebt ?? 0) - (inputs.cashAndEquivalents ?? 0);
  const equityValue = Math.max(0, enterpriseValue - netDebt);
  const impliedPricePerShare = equityValue / inputs.sharesOutstanding;
  const impliedUpsidePct = ((impliedPricePerShare - inputs.currentPrice) / inputs.currentPrice) * 100;
  const terminalShareOfEvPct =
    enterpriseValue > 0 ? (pvTerminalValue / enterpriseValue) * 100 : 0;

  const warnings: string[] = [];
  if (terminalShareOfEvPct > 80) {
    warnings.push(
      `Terminal value represents ${terminalShareOfEvPct.toFixed(1)}% of enterprise value — output is highly sensitive to long-run assumptions.`
    );
  }
  if (assumptions.waccPct - assumptions.terminalGrowthPct < 2) {
    warnings.push(
      "Narrow spread between WACC and terminal growth (< 2.0%) amplifies valuation volatility."
    );
  }
  if (inputs.dataSourceNote?.includes("Estimated FCF fallback")) {
    warnings.push(inputs.dataSourceNote);
  }

  return {
    symbol: inputs.symbol,
    currency: inputCurr,
    currentPrice: round2(inputs.currentPrice),
    inputs,
    assumptions,
    projections,
    sumPvForecastFcf: round2(sumPvForecastFcf),
    terminalValue: round2(terminalValue),
    pvTerminalValue: round2(pvTerminalValue),
    enterpriseValue: round2(enterpriseValue),
    netDebt: round2(netDebt),
    equityValue: round2(equityValue),
    impliedPricePerShare: round2(impliedPricePerShare),
    impliedUpsidePct: round2(impliedUpsidePct),
    terminalShareOfEvPct: round2(terminalShareOfEvPct),
    warnings,
    disclaimer: DCF_DISCLAIMER,
  };
}

export function computeDcfSensitivity(
  inputs: DcfInputs,
  baseAssumptions: DcfAssumptions,
  waccDeltasPct: number[] = [-1.5, -0.75, 0, 0.75, 1.5],
  growthDeltasPct: number[] = [-1.0, -0.5, 0, 0.5, 1.0]
): DcfSensitivityGrid {
  const waccValuesPct = waccDeltasPct.map((d) => round2(baseAssumptions.waccPct + d));
  const terminalGrowthValuesPct = growthDeltasPct.map((d) =>
    round2(baseAssumptions.terminalGrowthPct + d)
  );

  const cells = waccValuesPct.map((waccPct) =>
    terminalGrowthValuesPct.map((terminalGrowthPct) => {
      if (waccPct <= 0 || terminalGrowthPct >= waccPct) {
        return { waccPct, terminalGrowthPct, impliedPrice: null, upsidePct: null };
      }
      try {
        const res = computeDcfValuation(inputs, {
          ...baseAssumptions,
          waccPct,
          terminalGrowthPct,
        });
        return {
          waccPct,
          terminalGrowthPct,
          impliedPrice: res.impliedPricePerShare,
          upsidePct: res.impliedUpsidePct,
        };
      } catch {
        return { waccPct, terminalGrowthPct, impliedPrice: null, upsidePct: null };
      }
    })
  );

  return { waccValuesPct, terminalGrowthValuesPct, cells };
}

export interface PeerMultipleSnapshot {
  symbol: string;
  currency: string;
  sector?: string;
  fiscalPeriod?: string;
  peRatio: number | null;
  pbRatio: number | null;
  psRatio?: number | null;
  evEbitda?: number | null;
  profitMarginPct: number | null;
  roePct: number | null;
  revenueGrowthPct: number | null;
}

export interface MultipleDistributionStats {
  metric: string;
  count: number;
  excludedOutliers: string[];
  min: number | null;
  q1: number | null;
  median: number | null;
  q3: number | null;
  max: number | null;
  iqr: number | null;
  meanExcludingOutliers: number | null;
}

export interface ComparablesAnalysisResult {
  targetSymbol: string;
  currency: string;
  includedPeers: string[];
  excludedPeers: Array<{ symbol: string; reason: string }>;
  distributions: MultipleDistributionStats[];
  impliedValuationRange?: {
    low: number | null;
    median: number | null;
    high: number | null;
    methodsUsed: string[];
  };
  disclaimer: string;
}

function quantileSorted(sorted: number[], p: number): number {
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function computeDistribution(
  metric: string,
  entries: Array<{ symbol: string; value: number }>
): MultipleDistributionStats {
  if (entries.length === 0) {
    return {
      metric,
      count: 0,
      excludedOutliers: [],
      min: null,
      q1: null,
      median: null,
      q3: null,
      max: null,
      iqr: null,
      meanExcludingOutliers: null,
    };
  }

  const sortedVals = entries.map((e) => e.value).sort((a, b) => a - b);
  const q1 = quantileSorted(sortedVals, 0.25);
  const median = quantileSorted(sortedVals, 0.5);
  const q3 = quantileSorted(sortedVals, 0.75);
  const iqr = q3 - q1;
  const lowerFence = q1 - 1.5 * iqr;
  const upperFence = q3 + 1.5 * iqr;

  const excludedOutliers: string[] = [];
  const inliers: number[] = [];
  for (const entry of entries) {
    if (entries.length >= 4 && (entry.value < lowerFence || entry.value > upperFence)) {
      excludedOutliers.push(entry.symbol);
    } else {
      inliers.push(entry.value);
    }
  }
  const cleanVals = inliers.length > 0 ? inliers : sortedVals;
  const meanExcludingOutliers =
    cleanVals.reduce((acc, v) => acc + v, 0) / cleanVals.length;

  return {
    metric,
    count: entries.length,
    excludedOutliers,
    min: round2(sortedVals[0]),
    q1: round2(q1),
    median: round2(median),
    q3: round2(q3),
    max: round2(sortedVals[sortedVals.length - 1]),
    iqr: round2(iqr),
    meanExcludingOutliers: round2(meanExcludingOutliers),
  };
}

/**
 * Comparable-company multiples engine with strict currency filtering
 * and IQR outlier detection (inspired by m-sai-kumar's comparables.py).
 */
export function computeComparablesAnalysis(
  targetSymbol: string,
  targetCurrency: string,
  peers: PeerMultipleSnapshot[]
): ComparablesAnalysisResult {
  const normCurr = normalizeCurrencyCode(targetCurrency);
  const included: PeerMultipleSnapshot[] = [];
  const excludedPeers: Array<{ symbol: string; reason: string }> = [];

  for (const peer of peers.slice(0, 10)) {
    const peerCurr = normalizeCurrencyCode(peer.currency);
    if (peerCurr !== normCurr) {
      excludedPeers.push({
        symbol: peer.symbol,
        reason: `Currency mismatch (${peerCurr} vs ${normCurr})`,
      });
      continue;
    }
    included.push(peer);
  }

  const pick = (key: keyof Omit<PeerMultipleSnapshot, "symbol" | "currency">, positiveOnly = false) =>
    included
      .map((p) => ({ symbol: p.symbol, value: p[key] }))
      .filter(
        (e): e is { symbol: string; value: number } =>
          typeof e.value === "number" &&
          Number.isFinite(e.value) &&
          (!positiveOnly || e.value > 0)
      );

  return {
    targetSymbol,
    currency: normCurr,
    includedPeers: included.map((p) => p.symbol),
    excludedPeers,
    distributions: [
      computeDistribution("P/E Ratio", pick("peRatio", true)),
      computeDistribution("P/B Ratio", pick("pbRatio", true)),
      computeDistribution("P/S Ratio", pick("psRatio", true)),
      computeDistribution("EV/EBITDA", pick("evEbitda", true)),
      computeDistribution("Profit Margin (%)", pick("profitMarginPct")),
      computeDistribution("ROE (%)", pick("roePct")),
      computeDistribution("Revenue Growth (%)", pick("revenueGrowthPct")),
    ],
    disclaimer:
      "Peer multiples exclude mismatched currencies and use IQR fences (when >= 4 peers) to reduce distortion from extreme outliers. Educational research only.",
  };
}

export interface MultiMethodValuationSummary {
  symbol: string;
  currency: string;
  currentPrice: number;
  methods: Array<{
    method: "DCF" | "Peer Comps" | "Historical Multiples";
    low: number | null;
    base: number | null;
    high: number | null;
    keyAssumptions: string;
    limitations: string;
  }>;
  disclaimer: string;
}

/**
 * Independent 3-method valuation view (DCF, Peer Comps, Historical Multiples).
 * Never collapses all three into one "definitive fair value".
 */
export function computeMultiMethodValuation(params: {
  payload: StockDetailPayload;
  dcf: DcfValuationResult | null;
  compsMedianPe?: number | null;
}): MultiMethodValuationSummary {
  const { payload, dcf, compsMedianPe } = params;
  const price = payload.quote.price;
  const eps =
    typeof payload.fundamentals.eps === "number" && payload.fundamentals.eps > 0
      ? payload.fundamentals.eps
      : payload.fundamentals.peRatio && payload.fundamentals.peRatio > 0
        ? price / payload.fundamentals.peRatio
        : null;

  const dcfLow = dcf ? round2(dcf.impliedPricePerShare * 0.82) : null;
  const dcfBase = dcf ? round2(dcf.impliedPricePerShare) : null;
  const dcfHigh = dcf ? round2(dcf.impliedPricePerShare * 1.18) : null;

  const peerPe = compsMedianPe ?? (payload.fundamentals.forwardPe ?? payload.fundamentals.peRatio);
  const compLow = eps && peerPe ? round2(eps * peerPe * 0.85) : null;
  const compBase = eps && peerPe ? round2(eps * peerPe) : null;
  const compHigh = eps && peerPe ? round2(eps * peerPe * 1.15) : null;

  const curPe = payload.fundamentals.peRatio;
  const histPeAnchor =
    curPe && payload.fundamentals.forwardPe
      ? (curPe + payload.fundamentals.forwardPe) / 2
      : curPe;
  const histLow = eps && histPeAnchor ? round2(eps * histPeAnchor * 0.88) : null;
  const histBase = eps && histPeAnchor ? round2(eps * histPeAnchor) : null;
  const histHigh = eps && histPeAnchor ? round2(eps * histPeAnchor * 1.12) : null;

  return {
    symbol: payload.quote.symbol,
    currency: normalizeCurrencyCode(payload.quote.currency),
    currentPrice: round2(price),
    methods: [
      {
        method: "DCF",
        low: dcfLow,
        base: dcfBase,
        high: dcfHigh,
        keyAssumptions: dcf
          ? `WACC ${dcf.assumptions.waccPct}%, g ${dcf.assumptions.terminalGrowthPct}%, 5Y FCF growth ${dcf.assumptions.revenueOrFcfGrowthPct}%`
          : "Insufficient cash-flow inputs",
        limitations: "Highly sensitive to discount-rate and terminal-growth assumptions.",
      },
      {
        method: "Peer Comps",
        low: compLow,
        base: compBase,
        high: compHigh,
        keyAssumptions: peerPe
          ? `Implied using ${peerPe.toFixed(1)}x peer/forward P/E × EPS ${eps?.toFixed(2) ?? "N/A"}`
          : "Insufficient positive EPS/peer multiples",
        limitations: "Relative valuation can be distorted if the entire sector is richly or cheaply priced.",
      },
      {
        method: "Historical Multiples",
        low: histLow,
        base: histBase,
        high: histHigh,
        keyAssumptions: histPeAnchor
          ? `TTM/Forward P/E band around ${histPeAnchor.toFixed(1)}x`
          : "Historical P/E unavailable",
        limitations: "Past multiples reflect prior interest-rate and growth regimes that may not repeat.",
      },
    ],
    disclaimer:
      "Each valuation method is shown independently for comparison — no single figure represents a guaranteed fair value or target price.",
  };
}

export interface FinancialHealthDimension {
  key: "profitability" | "liquidity" | "leverage" | "efficiency" | "stability";
  label: string;
  weightPct: number;
  score: number; // 0..100
  detail: string;
}

export interface FinancialHealthResult {
  overallScore: number; // 0..100
  tier: "Strong" | "Healthy" | "Moderate" | "Weak";
  dimensions: FinancialHealthDimension[];
}

function clamp100(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

/**
 * 5-dimension weighted financial health scorecard:
 * Profitability 30%, Liquidity 20%, Leverage 20%, Efficiency 15%, Stability 15%.
 */
export function computeFinancialHealth(
  fundamentals: StockFundamentals,
  annualizedVolatilityPct: number | null = null,
  maxDrawdownPct: number | null = null
): FinancialHealthResult {
  // Profitability (30%)
  const margin = fundamentals.profitMarginPct ?? 8;
  const opMargin = fundamentals.operatingMarginPct ?? margin * 1.25;
  const profitabilityScore = clamp100(30 + margin * 2.1 + opMargin * 0.9);

  // Liquidity / Cash Generation Proxy (20%)
  const fcf = fundamentals.freeCashFlowB;
  const liquidityScore = clamp100(
    typeof fcf === "number" && Number.isFinite(fcf)
      ? fcf > 20
        ? 90
        : fcf > 5
          ? 78
          : fcf > 0
            ? 66
            : 30
      : margin > 12
        ? 68
        : 52
  );

  // Leverage / Solvency (20%)
  const de = fundamentals.debtToEquity;
  const leverageScore = clamp100(
    typeof de === "number" && Number.isFinite(de)
      ? de <= 0.3
        ? 94
        : de <= 0.8
          ? 80
          : de <= 1.5
            ? 62
            : de <= 2.5
              ? 42
              : 24
      : 60
  );

  // Operational Efficiency (15%) — ROE + Revenue Growth
  const roe = fundamentals.roePct ?? 12;
  const revG = fundamentals.revenueGrowthPct ?? 6;
  const efficiencyScore = clamp100(32 + roe * 1.9 + revG * 1.2);

  // Financial Stability (15%) — inverse of volatility & drawdown
  const vol = annualizedVolatilityPct ?? fundamentals.annualizedVolatilityPct ?? 26;
  const mdd = Math.abs(maxDrawdownPct ?? fundamentals.maxDrawdown1YPct ?? 18);
  const stabilityScore = clamp100(105 - vol * 1.25 - mdd * 0.65);

  const dimensions: FinancialHealthDimension[] = [
    {
      key: "profitability",
      label: "Profitability",
      weightPct: 30,
      score: profitabilityScore,
      detail: `Net margin ${margin.toFixed(1)}% · Operating margin ${opMargin.toFixed(1)}%`,
    },
    {
      key: "liquidity",
      label: "Cash Generation",
      weightPct: 20,
      score: liquidityScore,
      detail:
        typeof fcf === "number" && Number.isFinite(fcf)
          ? `Reported FCF ${fcf.toFixed(2)}B`
          : "Proxy from net margin profile (FCF unreported)",
    },
    {
      key: "leverage",
      label: "Leverage & Solvency",
      weightPct: 20,
      score: leverageScore,
      detail:
        typeof de === "number" && Number.isFinite(de)
          ? `Debt-to-Equity ${de.toFixed(2)}x`
          : "Neutral baseline (D/E unreported)",
    },
    {
      key: "efficiency",
      label: "Efficiency & Growth",
      weightPct: 15,
      score: efficiencyScore,
      detail: `ROE ${roe.toFixed(1)}% · Rev growth ${revG.toFixed(1)}%`,
    },
    {
      key: "stability",
      label: "Return Stability",
      weightPct: 15,
      score: stabilityScore,
      detail: `Vol ${vol.toFixed(1)}% · Max drawdown -${mdd.toFixed(1)}%`,
    },
  ];

  const overallScore = clamp100(
    dimensions.reduce((sum, d) => sum + (d.score * d.weightPct) / 100, 0)
  );
  const tier: FinancialHealthResult["tier"] =
    overallScore >= 80
      ? "Strong"
      : overallScore >= 65
        ? "Healthy"
        : overallScore >= 48
          ? "Moderate"
          : "Weak";

  return { overallScore, tier, dimensions };
}

/**
 * Exact date-elapsed CAGR helper (returns null if invalid or non-positive start/end).
 */
export function computeCagr(
  startValue: number,
  endValue: number,
  yearsElapsed: number
): number | null {
  if (
    !Number.isFinite(startValue) ||
    !Number.isFinite(endValue) ||
    !Number.isFinite(yearsElapsed) ||
    startValue <= 0 ||
    endValue <= 0 ||
    yearsElapsed <= 0
  ) {
    return null;
  }
  return round2((Math.pow(endValue / startValue, 1 / yearsElapsed) - 1) * 100);
}
