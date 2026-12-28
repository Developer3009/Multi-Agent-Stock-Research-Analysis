import { formatCurrency } from "@/lib/format";
import type {
  IndicatorSeries,
  IndicatorSignalBreakdown,
  OHLCVBar,
  RiskMetrics,
  SignalBias,
  TechnicalSummary,
} from "@/types/stock";

export interface BarValidationResult {
  bars: OHLCVBar[];
  duplicateDatesRemoved: number;
  invalidBarsDropped: number;
}

/**
 * Validates, chronologically sorts, and deduplicates OHLCV bars.
 * Drops non-finite or non-positive closes cleanly instead of propagating NaNs.
 */
export function validateAndNormalizeBars(
  rawBars: OHLCVBar[]
): BarValidationResult {
  let invalidBarsDropped = 0;
  const byDate = new Map<string, OHLCVBar>();
  let duplicateDatesRemoved = 0;

  for (const bar of rawBars) {
    if (
      !bar.time ||
      !Number.isFinite(bar.close) ||
      bar.close <= 0 ||
      !Number.isFinite(bar.open) ||
      !Number.isFinite(bar.high) ||
      !Number.isFinite(bar.low)
    ) {
      invalidBarsDropped += 1;
      continue;
    }
    const key = bar.time.trim();
    if (byDate.has(key)) {
      duplicateDatesRemoved += 1;
    }
    byDate.set(key, {
      ...bar,
      time: key,
      volume: Number.isFinite(bar.volume) && bar.volume >= 0 ? bar.volume : 0,
    });
  }

  const bars = Array.from(byDate.values()).sort((a, b) =>
    a.time.localeCompare(b.time)
  );
  return { bars, duplicateDatesRemoved, invalidBarsDropped };
}

/**
 * Computes annualized historical volatility from daily log returns
 * and exact peak-to-trough maximum drawdown percentage.
 */
export function computeRiskMetrics(
  bars: OHLCVBar[],
  windowLabel = "Period"
): RiskMetrics {
  const tradingDays = bars.length;
  if (tradingDays < 2) {
    return {
      annualizedVolatilityPct: null,
      maxDrawdownPct: null,
      tradingDays,
      windowLabel,
    };
  }

  let peak = bars[0].close;
  let maxDrawdown = 0;
  const logReturns: number[] = [];

  for (let i = 0; i < bars.length; i++) {
    const close = bars[i].close;
    if (close > peak) peak = close;
    if (peak > 0) {
      const dd = ((close - peak) / peak) * 100;
      if (dd < maxDrawdown) maxDrawdown = dd;
    }
    if (i > 0 && bars[i - 1].close > 0 && close > 0) {
      logReturns.push(Math.log(close / bars[i - 1].close));
    }
  }

  let annualizedVolatilityPct: number | null = null;
  if (logReturns.length >= 5) {
    const mean =
      logReturns.reduce((acc, r) => acc + r, 0) / logReturns.length;
    const variance =
      logReturns.reduce((acc, r) => acc + (r - mean) ** 2, 0) /
      Math.max(1, logReturns.length - 1);
    const dailyVol = Math.sqrt(variance);
    annualizedVolatilityPct = Math.round(dailyVol * Math.sqrt(252) * 1000) / 10;
  }

  return {
    annualizedVolatilityPct,
    maxDrawdownPct: Math.round(maxDrawdown * 10) / 10,
    tradingDays,
    windowLabel,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * Simple Moving Average over `period` bars.
 * Returns null for indices before `period - 1`.
 */
export function computeSMA(values: number[], period: number): (number | null)[] {
  if (period <= 0) {
    throw new Error("SMA period must be positive");
  }
  const result: (number | null)[] = new Array(values.length).fill(null);
  if (values.length < period) {
    return result;
  }

  let rollingSum = 0;
  for (let i = 0; i < values.length; i++) {
    rollingSum += values[i];
    if (i >= period) {
      rollingSum -= values[i - period];
    }
    if (i >= period - 1) {
      result[i] = round4(rollingSum / period);
    }
  }
  return result;
}

/**
 * Exponential Moving Average seeded by the initial SMA of `period` values.
 * Returns null for indices before `period - 1`.
 */
export function computeEMA(values: number[], period: number): (number | null)[] {
  if (period <= 0) {
    throw new Error("EMA period must be positive");
  }
  const result: (number | null)[] = new Array(values.length).fill(null);
  if (values.length < period) {
    return result;
  }

  let seedSum = 0;
  for (let i = 0; i < period; i++) {
    seedSum += values[i];
  }
  let ema = seedSum / period;
  result[period - 1] = round4(ema);

  const multiplier = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    ema = (values[i] - ema) * multiplier + ema;
    result[i] = round4(ema);
  }
  return result;
}

/**
 * Wilder-smoothed Relative Strength Index (RSI).
 * Returns values in [0, 100], or null for indices < `period`.
 */
export function computeRSI(values: number[], period = 14): (number | null)[] {
  if (period <= 0) {
    throw new Error("RSI period must be positive");
  }
  const result: (number | null)[] = new Array(values.length).fill(null);
  if (values.length <= period) {
    return result;
  }

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const delta = values[i] - values[i - 1];
    if (delta >= 0) {
      gainSum += delta;
    } else {
      lossSum += -delta;
    }
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  const toRsi = (gain: number, loss: number): number => {
    if (loss === 0 && gain === 0) return 50;
    if (loss === 0) return 100;
    const rs = gain / loss;
    return round2(100 - 100 / (1 + rs));
  };

  result[period] = toRsi(avgGain, avgLoss);

  for (let i = period + 1; i < values.length; i++) {
    const delta = values[i] - values[i - 1];
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    result[i] = toRsi(avgGain, avgLoss);
  }

  return result;
}

/**
 * Moving Average Convergence Divergence (12, 26, 9 by default).
 */
export function computeMACD(
  values: number[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9
): {
  macd: (number | null)[];
  signal: (number | null)[];
  histogram: (number | null)[];
} {
  const fast = computeEMA(values, fastPeriod);
  const slow = computeEMA(values, slowPeriod);
  const macd: (number | null)[] = values.map((_, idx) => {
    const f = fast[idx];
    const s = slow[idx];
    return f !== null && s !== null ? round4(f - s) : null;
  });

  const validMacd: number[] = [];
  const validIndices: number[] = [];
  macd.forEach((val, idx) => {
    if (val !== null) {
      validMacd.push(val);
      validIndices.push(idx);
    }
  });

  const signalValues = computeEMA(validMacd, signalPeriod);
  const signal: (number | null)[] = new Array(values.length).fill(null);
  const histogram: (number | null)[] = new Array(values.length).fill(null);

  validIndices.forEach((origIdx, pos) => {
    const sig = signalValues[pos];
    if (sig !== null && macd[origIdx] !== null) {
      signal[origIdx] = round4(sig);
      histogram[origIdx] = round4((macd[origIdx] as number) - sig);
    }
  });

  return { macd, signal, histogram };
}

/**
 * Bollinger Bands (SMA +/- stdDevMultiplier * population std dev).
 */
export function computeBollingerBands(
  values: number[],
  period = 20,
  stdDevMultiplier = 2
): {
  upper: (number | null)[];
  middle: (number | null)[];
  lower: (number | null)[];
} {
  const middle = computeSMA(values, period);
  const upper: (number | null)[] = new Array(values.length).fill(null);
  const lower: (number | null)[] = new Array(values.length).fill(null);

  for (let i = period - 1; i < values.length; i++) {
    const mean = middle[i];
    if (mean === null) continue;
    let sqDiffSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = values[j] - mean;
      sqDiffSum += diff * diff;
    }
    const stdDev = Math.sqrt(sqDiffSum / period);
    upper[i] = round4(mean + stdDevMultiplier * stdDev);
    lower[i] = round4(mean - stdDevMultiplier * stdDev);
  }

  return { upper, middle, lower };
}

/**
 * Average True Range (ATR) using Wilder smoothing.
 */
export function computeATR(bars: OHLCVBar[], period = 14): (number | null)[] {
  const result: (number | null)[] = new Array(bars.length).fill(null);
  if (bars.length <= period) {
    return result;
  }

  const trueRanges: number[] = [bars[0].high - bars[0].low];
  for (let i = 1; i < bars.length; i++) {
    const prevClose = bars[i - 1].close;
    const tr = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - prevClose),
      Math.abs(bars[i].low - prevClose)
    );
    trueRanges.push(tr);
  }

  let atrSum = 0;
  for (let i = 1; i <= period; i++) {
    atrSum += trueRanges[i];
  }
  let atr = atrSum / period;
  result[period] = round4(atr);

  for (let i = period + 1; i < bars.length; i++) {
    atr = (atr * (period - 1) + trueRanges[i]) / period;
    result[i] = round4(atr);
  }
  return result;
}

export interface StochasticResult {
  k: (number | null)[];
  d: (number | null)[];
}

/**
 * Stochastic Oscillator (%K, %D): momentum position relative to recent high-low range.
 */
export function computeStochastic(
  bars: OHLCVBar[],
  kPeriod = 14,
  dPeriod = 3
): StochasticResult {
  const k: (number | null)[] = new Array(bars.length).fill(null);
  for (let i = kPeriod - 1; i < bars.length; i++) {
    let highest = -Infinity;
    let lowest = Infinity;
    for (let j = i - kPeriod + 1; j <= i; j++) {
      if (bars[j].high > highest) highest = bars[j].high;
      if (bars[j].low < lowest) lowest = bars[j].low;
    }
    const span = highest - lowest;
    k[i] = span > 0 ? round4(((bars[i].close - lowest) / span) * 100) : 50;
  }

  const d: (number | null)[] = new Array(bars.length).fill(null);
  for (let i = kPeriod - 1 + dPeriod - 1; i < bars.length; i++) {
    let sum = 0;
    let valid = true;
    for (let j = i - dPeriod + 1; j <= i; j++) {
      if (k[j] === null) {
        valid = false;
        break;
      }
      sum += k[j]!;
    }
    if (valid) d[i] = round4(sum / dPeriod);
  }

  return { k, d };
}

/**
 * On-Balance Volume (OBV): cumulative volume flow confirming price moves.
 */
export function computeOBV(bars: OHLCVBar[]): number[] {
  if (bars.length === 0) return [];
  const obv: number[] = [0];
  for (let i = 1; i < bars.length; i++) {
    const prev = bars[i - 1].close;
    const curr = bars[i].close;
    const vol = Math.max(0, bars[i].volume || 0);
    if (curr > prev) obv.push(obv[i - 1] + vol);
    else if (curr < prev) obv.push(obv[i - 1] - vol);
    else obv.push(obv[i - 1]);
  }
  return obv;
}

export interface AdxResult {
  adx: (number | null)[];
  plusDi: (number | null)[];
  minusDi: (number | null)[];
}

/**
 * Wilder's ADX-14 (Average Directional Index) measuring trend strength
 * (>25 trending, <20 sideways/range-bound) alongside +DI and -DI.
 */
export function computeADX(bars: OHLCVBar[], period = 14): AdxResult {
  const n = bars.length;
  const adx: (number | null)[] = new Array(n).fill(null);
  const plusDi: (number | null)[] = new Array(n).fill(null);
  const minusDi: (number | null)[] = new Array(n).fill(null);
  if (n <= period * 2) return { adx, plusDi, minusDi };

  const tr: number[] = new Array(n).fill(0);
  const plusDm: number[] = new Array(n).fill(0);
  const minusDm: number[] = new Array(n).fill(0);

  for (let i = 1; i < n; i++) {
    const upMove = bars[i].high - bars[i - 1].high;
    const downMove = bars[i - 1].low - bars[i].low;
    plusDm[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDm[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    const hl = bars[i].high - bars[i].low;
    const hc = Math.abs(bars[i].high - bars[i - 1].close);
    const lc = Math.abs(bars[i].low - bars[i - 1].close);
    tr[i] = Math.max(hl, hc, lc);
  }

  let smoothTr = 0;
  let smoothPlusDm = 0;
  let smoothMinusDm = 0;
  for (let i = 1; i <= period; i++) {
    smoothTr += tr[i];
    smoothPlusDm += plusDm[i];
    smoothMinusDm += minusDm[i];
  }

  const dxValues: number[] = [];
  for (let i = period; i < n; i++) {
    if (i > period) {
      smoothTr = smoothTr - smoothTr / period + tr[i];
      smoothPlusDm = smoothPlusDm - smoothPlusDm / period + plusDm[i];
      smoothMinusDm = smoothMinusDm - smoothMinusDm / period + minusDm[i];
    }
    const pdi = smoothTr > 0 ? (100 * smoothPlusDm) / smoothTr : 0;
    const mdi = smoothTr > 0 ? (100 * smoothMinusDm) / smoothTr : 0;
    plusDi[i] = round4(pdi);
    minusDi[i] = round4(mdi);
    const denom = pdi + mdi;
    const dx = denom > 0 ? (100 * Math.abs(pdi - mdi)) / denom : 0;
    dxValues.push(dx);

    if (dxValues.length === period) {
      const initAdx = dxValues.reduce((a, b) => a + b, 0) / period;
      adx[i] = round4(initAdx);
    } else if (dxValues.length > period) {
      const prevAdx = adx[i - 1] ?? dx;
      adx[i] = round4((prevAdx * (period - 1) + dx) / period);
    }
  }

  return { adx, plusDi, minusDi };
}

export interface VolumeProfileBin {
  priceLow: number;
  priceHigh: number;
  priceMid: number;
  volume: number;
  sharePct: number;
  isPoc: boolean;
}

export interface VolumeProfileResult {
  pocPrice: number | null;
  valueAreaLow: number | null;
  valueAreaHigh: number | null;
  totalVolume: number;
  bins: VolumeProfileBin[];
}

/**
 * Volume Profile (Volume-by-Price) highlighting Point of Control (POC)
 * and approximate 70% Value Area where institutional activity concentrated.
 */
export function computeVolumeProfile(
  bars: OHLCVBar[],
  numBins = 12
): VolumeProfileResult {
  if (bars.length === 0 || numBins < 3) {
    return {
      pocPrice: null,
      valueAreaLow: null,
      valueAreaHigh: null,
      totalVolume: 0,
      bins: [],
    };
  }

  const windowBars = bars.slice(-120);
  let minP = Infinity;
  let maxP = -Infinity;
  let totalVolume = 0;

  for (const b of windowBars) {
    if (b.low < minP) minP = b.low;
    if (b.high > maxP) maxP = b.high;
    totalVolume += Math.max(0, b.volume || 0);
  }

  if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP || totalVolume <= 0) {
    return {
      pocPrice: null,
      valueAreaLow: null,
      valueAreaHigh: null,
      totalVolume: 0,
      bins: [],
    };
  }

  const step = (maxP - minP) / numBins;
  const volBuckets = new Array<number>(numBins).fill(0);

  for (const b of windowBars) {
    const typical = (b.high + b.low + b.close) / 3;
    const idx = Math.min(numBins - 1, Math.max(0, Math.floor((typical - minP) / step)));
    volBuckets[idx] += Math.max(0, b.volume || 0);
  }

  let pocIdx = 0;
  let pocVol = -1;
  for (let i = 0; i < numBins; i++) {
    if (volBuckets[i] > pocVol) {
      pocVol = volBuckets[i];
      pocIdx = i;
    }
  }

  // Approximate 70% Value Area expanding outward from POC
  let covered = volBuckets[pocIdx];
  let lo = pocIdx;
  let hi = pocIdx;
  const target = totalVolume * 0.7;
  while (covered < target && (lo > 0 || hi < numBins - 1)) {
    const leftVol = lo > 0 ? volBuckets[lo - 1] : -1;
    const rightVol = hi < numBins - 1 ? volBuckets[hi + 1] : -1;
    if (rightVol >= leftVol && hi < numBins - 1) {
      hi += 1;
      covered += volBuckets[hi];
    } else if (lo > 0) {
      lo -= 1;
      covered += volBuckets[lo];
    } else {
      break;
    }
  }

  const bins: VolumeProfileBin[] = volBuckets.map((vol, i) => {
    const priceLow = round4(minP + i * step);
    const priceHigh = round4(minP + (i + 1) * step);
    return {
      priceLow,
      priceHigh,
      priceMid: round4((priceLow + priceHigh) / 2),
      volume: Math.round(vol),
      sharePct: Number(((vol / totalVolume) * 100).toFixed(1)),
      isPoc: i === pocIdx,
    };
  });

  return {
    pocPrice: bins[pocIdx].priceMid,
    valueAreaLow: bins[lo].priceLow,
    valueAreaHigh: bins[hi].priceHigh,
    totalVolume: Math.round(totalVolume),
    bins,
  };
}

export function computeIndicators(bars: OHLCVBar[]): IndicatorSeries {
  const closes = bars.map((b) => b.close);
  const { macd, signal, histogram } = computeMACD(closes, 12, 26, 9);
  const bollinger = computeBollingerBands(closes, 20, 2);

  return {
    sma20: computeSMA(closes, 20),
    sma50: computeSMA(closes, 50),
    sma200: computeSMA(closes, 200),
    ema12: computeEMA(closes, 12),
    ema26: computeEMA(closes, 26),
    rsi14: computeRSI(closes, 14),
    macd,
    macdSignal: signal,
    macdHistogram: histogram,
    bollingerUpper: bollinger.upper,
    bollingerMiddle: bollinger.middle,
    bollingerLower: bollinger.lower,
    atr14: computeATR(bars, 14),
  };
}

function lastValid(series: (number | null)[]): number | null {
  for (let i = series.length - 1; i >= 0; i--) {
    if (series[i] !== null && Number.isFinite(series[i])) {
      return series[i];
    }
  }
  return null;
}

export function scoreToBias(score: number): SignalBias {
  if (score >= 45) return "Strong Bullish";
  if (score >= 15) return "Bullish";
  if (score <= -45) return "Strong Bearish";
  if (score <= -15) return "Bearish";
  return "Neutral";
}

export function summarizeTechnicals(
  bars: OHLCVBar[],
  indicators: IndicatorSeries,
  currency = "USD"
): TechnicalSummary {
  const latestClose = bars.length > 0 ? bars[bars.length - 1].close : 0;
  const latestRsi = lastValid(indicators.rsi14);
  const latestMacd = lastValid(indicators.macd);
  const latestMacdSignal = lastValid(indicators.macdSignal);
  const latestHist = lastValid(indicators.macdHistogram);
  const latestSma20 = lastValid(indicators.sma20);
  const latestSma50 = lastValid(indicators.sma50);
  const latestSma200 = lastValid(indicators.sma200);
  const latestUpper = lastValid(indicators.bollingerUpper);
  const latestLower = lastValid(indicators.bollingerLower);
  const latestAtr = lastValid(indicators.atr14);

  const recentWindow = bars.slice(-20);
  const supportLevel =
    recentWindow.length > 0
      ? round2(Math.min(...recentWindow.map((b) => b.low)))
      : 0;
  const resistanceLevel =
    recentWindow.length > 0
      ? round2(Math.max(...recentWindow.map((b) => b.high)))
      : 0;

  const volatilityPct =
    latestAtr !== null && latestClose > 0
      ? round2((latestAtr / latestClose) * 100)
      : null;

  const signals: IndicatorSignalBreakdown[] = [];
  let weightedSum = 0;
  let totalWeight = 0;

  // 1. Short/Medium Trend (Price vs SMA 20 & SMA 50)
  if (latestSma20 !== null) {
    const weight = 25;
    totalWeight += weight;
    const above20 = latestClose > latestSma20;
    const above50 = latestSma50 !== null ? latestClose > latestSma50 : above20;
    if (above20 && above50) {
      weightedSum += weight;
      signals.push({
        name: "Trend (SMA 20 / 50)",
        value: `${formatCurrency(latestSma20, currency)} / ${latestSma50 ? formatCurrency(latestSma50, currency) : "N/A"}`,
        bias: "bullish",
        detail: "Price trading above short- and medium-term moving averages.",
        weight,
      });
    } else if (!above20 && !above50) {
      weightedSum -= weight;
      signals.push({
        name: "Trend (SMA 20 / 50)",
        value: `${formatCurrency(latestSma20, currency)} / ${latestSma50 ? formatCurrency(latestSma50, currency) : "N/A"}`,
        bias: "bearish",
        detail: "Price trading below key 20- and 50-period moving averages.",
        weight,
      });
    } else {
      signals.push({
        name: "Trend (SMA 20 / 50)",
        value: `${formatCurrency(latestSma20, currency)} / ${latestSma50 ? formatCurrency(latestSma50, currency) : "N/A"}`,
        bias: "neutral",
        detail: "Price is consolidating between the 20- and 50-period averages.",
        weight,
      });
    }
  }

  // 2. Long-Term Regime (SMA 50 vs SMA 200 or Price vs SMA 200)
  if (latestSma200 !== null) {
    const weight = 20;
    totalWeight += weight;
    const goldenCross =
      latestSma50 !== null ? latestSma50 > latestSma200 : latestClose > latestSma200;
    if (latestClose > latestSma200 && goldenCross) {
      weightedSum += weight;
      signals.push({
        name: "Long-Term Regime (SMA 200)",
        value: formatCurrency(latestSma200, currency),
        bias: "bullish",
        detail: "Primary uptrend intact with price & 50-SMA above 200-SMA.",
        weight,
      });
    } else if (latestClose < latestSma200 && !goldenCross) {
      weightedSum -= weight;
      signals.push({
        name: "Long-Term Regime (SMA 200)",
        value: formatCurrency(latestSma200, currency),
        bias: "bearish",
        detail: "Price remains below the 200-period secular trend baseline.",
        weight,
      });
    } else {
      signals.push({
        name: "Long-Term Regime (SMA 200)",
        value: formatCurrency(latestSma200, currency),
        bias: "neutral",
        detail: "Mixed long-term structure near the 200-period baseline.",
        weight,
      });
    }
  }

  // 3. RSI (14)
  if (latestRsi !== null) {
    const weight = 25;
    totalWeight += weight;
    if (latestRsi <= 32) {
      weightedSum += weight;
      signals.push({
        name: "RSI (14)",
        value: latestRsi.toFixed(1),
        bias: "bullish",
        detail: "Oversold zone (<32); mean-reversion bounce risk elevated.",
        weight,
      });
    } else if (latestRsi >= 78) {
      weightedSum -= weight * 0.25;
      signals.push({
        name: "RSI (14)",
        value: latestRsi.toFixed(1),
        bias: "bearish",
        detail: "Stretched overbought territory (>78); short-term consolidation risk.",
        weight,
      });
    } else if (latestRsi >= 52) {
      weightedSum += weight * (latestRsi > 70 ? 0.4 : 0.7);
      signals.push({
        name: "RSI (14)",
        value: latestRsi.toFixed(1),
        bias: "bullish",
        detail:
          latestRsi > 70
            ? "Strong bullish momentum (above 70); watch for cooling."
            : "Constructive bullish momentum without extreme overbought reading.",
        weight,
      });
    } else if (latestRsi <= 45) {
      weightedSum -= weight * 0.6;
      signals.push({
        name: "RSI (14)",
        value: latestRsi.toFixed(1),
        bias: "bearish",
        detail: "Momentum tilted bearish beneath the 50 midline.",
        weight,
      });
    } else {
      signals.push({
        name: "RSI (14)",
        value: latestRsi.toFixed(1),
        bias: "neutral",
        detail: "Balanced momentum near the 50 neutral threshold.",
        weight,
      });
    }
  }

  // 4. MACD (12, 26, 9)
  if (latestMacd !== null && latestMacdSignal !== null && latestHist !== null) {
    const weight = 20;
    totalWeight += weight;
    if (latestMacd > latestMacdSignal && latestHist > 0) {
      weightedSum += weight;
      signals.push({
        name: "MACD (12, 26, 9)",
        value: `${latestMacd.toFixed(2)} vs ${latestMacdSignal.toFixed(2)}`,
        bias: "bullish",
        detail: "MACD line above signal line with positive histogram momentum.",
        weight,
      });
    } else if (latestMacd < latestMacdSignal && latestHist < 0) {
      weightedSum -= weight;
      signals.push({
        name: "MACD (12, 26, 9)",
        value: `${latestMacd.toFixed(2)} vs ${latestMacdSignal.toFixed(2)}`,
        bias: "bearish",
        detail: "MACD line below signal line; negative momentum impulse.",
        weight,
      });
    } else {
      signals.push({
        name: "MACD (12, 26, 9)",
        value: `${latestMacd.toFixed(2)} vs ${latestMacdSignal.toFixed(2)}`,
        bias: "neutral",
        detail: "MACD lines converging near a potential crossover.",
        weight,
      });
    }
  }

  // 5. Bollinger Bands (20, 2)
  if (latestUpper !== null && latestLower !== null && latestUpper > latestLower) {
    const weight = 10;
    totalWeight += weight;
    const pctB = (latestClose - latestLower) / (latestUpper - latestLower);
    if (pctB <= 0.15) {
      weightedSum += weight * 0.8;
      signals.push({
        name: "Bollinger Bands (20, 2)",
        value: `${Math.round(pctB * 100)}% B`,
        bias: "bullish",
        detail: "Price hugging lower band; stretched to the downside.",
        weight,
      });
    } else if (pctB >= 0.92) {
      weightedSum -= weight * 0.2;
      signals.push({
        name: "Bollinger Bands (20, 2)",
        value: `${Math.round(pctB * 100)}% B`,
        bias: "neutral",
        detail: "Price riding upper band; strong trend with mild extension.",
        weight,
      });
    } else {
      signals.push({
        name: "Bollinger Bands (20, 2)",
        value: `${Math.round(pctB * 100)}% B`,
        bias: "neutral",
        detail: "Trading comfortably within the 2-sigma volatility envelope.",
        weight,
      });
    }
  }

  const normalizedScore =
    totalWeight > 0 ? Math.round((weightedSum / totalWeight) * 100) : 0;

  return {
    overallBias: scoreToBias(normalizedScore),
    score: Math.max(-100, Math.min(100, normalizedScore)),
    latestRsi,
    latestMacd,
    latestMacdSignal,
    latestSma20,
    latestSma50,
    latestSma200,
    latestAtr,
    volatilityPct,
    supportLevel,
    resistanceLevel,
    signals,
  };
}
