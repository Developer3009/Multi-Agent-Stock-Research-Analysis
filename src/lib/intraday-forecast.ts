import type {
  IntradayHorizonPrediction,
  IntradaySessionPrediction,
  OHLCVBar,
  SignalBias,
} from "@/types/stock";

export interface ExchangeSessionStatus {
  isOpen: boolean;
  label: string;
  exchange: string;
  localTimeStr: string;
}

function getZonedClockParts(
  now: Date,
  timeZone: string
): { weekday: string; hour: number; minute: number; label: string } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = fmt.formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  const weekday = get("weekday");
  const hour = Number(get("hour")) % 24;
  const minute = Number(get("minute"));
  const second = get("second");
  return {
    weekday,
    hour,
    minute,
    label: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${second}`,
  };
}

/**
 * Returns exchange market-hours status for NSE/BSE (IST) or NYSE/NASDAQ (ET).
 */
export function getExchangeSessionStatus(
  symbol: string,
  now = new Date()
): ExchangeSessionStatus {
  const upper = symbol.toUpperCase();
  const isIndia = upper.endsWith(".NS") || upper.endsWith(".BO");
  const tz = isIndia ? "Asia/Kolkata" : "America/New_York";
  const tzTag = isIndia ? "IST" : "ET";
  const exchange = upper.endsWith(".BO")
    ? "BSE"
    : isIndia
      ? "NSE"
      : "NYSE/NASDAQ";

  const clock = getZonedClockParts(now, tz);
  const mins = clock.hour * 60 + clock.minute;
  const isWeekday = clock.weekday !== "Sat" && clock.weekday !== "Sun";

  if (!isWeekday) {
    return {
      isOpen: false,
      label: `Weekend · ${exchange} Closed`,
      exchange,
      localTimeStr: `${clock.label} ${tzTag}`,
    };
  }

  if (isIndia) {
    if (mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30) {
      return {
        isOpen: true,
        label: `LIVE NSE/BSE Session`,
        exchange,
        localTimeStr: `${clock.label} IST`,
      };
    }
    if (mins >= 9 * 60 && mins < 9 * 60 + 15) {
      return {
        isOpen: false,
        label: `Pre-Open Session`,
        exchange,
        localTimeStr: `${clock.label} IST`,
      };
    }
    return {
      isOpen: false,
      label: `After Hours · ${exchange}`,
      exchange,
      localTimeStr: `${clock.label} IST`,
    };
  }

  if (mins >= 9 * 60 + 30 && mins <= 16 * 60) {
    return {
      isOpen: true,
      label: `LIVE US Session`,
      exchange,
      localTimeStr: `${clock.label} ET`,
    };
  }
  if (mins >= 4 * 60 && mins < 9 * 60 + 30) {
    return {
      isOpen: false,
      label: `Pre-Market · US`,
      exchange,
      localTimeStr: `${clock.label} ET`,
    };
  }
  return {
    isOpen: false,
    label: `After Hours · US`,
    exchange,
    localTimeStr: `${clock.label} ET`,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/**
 * Computes Session VWAP reset per trading date prefix (`YYYY-MM-DD`).
 */
export function computeSessionVwap(bars: OHLCVBar[]): {
  series: (number | null)[];
  vwap: number;
  vwapUpper1: number;
  vwapLower1: number;
  vwapZScore: number;
} {
  if (bars.length === 0) {
    return {
      series: [],
      vwap: 0,
      vwapUpper1: 0,
      vwapLower1: 0,
      vwapZScore: 0,
    };
  }

  const series: (number | null)[] = new Array(bars.length).fill(null);
  let activeDay = "";
  let cumPv = 0;
  let cumVol = 0;
  let devSqSum = 0;
  let sessionCount = 0;
  let lastVwap = bars[bars.length - 1].close;

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const day = b.time.slice(0, 10);
    if (day !== activeDay) {
      activeDay = day;
      cumPv = 0;
      cumVol = 0;
      devSqSum = 0;
      sessionCount = 0;
    }

    const typical = (b.high + b.low + b.close) / 3;
    const vol = b.volume > 0 ? b.volume : 1;
    cumPv += typical * vol;
    cumVol += vol;
    const currentVwap = cumVol > 0 ? cumPv / cumVol : b.close;
    lastVwap = currentVwap;
    series[i] = round2(currentVwap);

    devSqSum += (typical - currentVwap) ** 2;
    sessionCount += 1;
  }

  const latestClose = bars[bars.length - 1].close;
  const std =
    sessionCount >= 2 ? Math.sqrt(devSqSum / sessionCount) : latestClose * 0.004;
  const effectiveStd = Math.max(std, latestClose * 0.0015);

  return {
    series,
    vwap: round2(lastVwap),
    vwapUpper1: round2(lastVwap + effectiveStd),
    vwapLower1: round2(Math.max(0.01, lastVwap - effectiveStd)),
    vwapZScore: round2((latestClose - lastVwap) / effectiveStd),
  };
}

/**
 * Estimates bar duration in minutes from consecutive timestamps (`YYYY-MM-DD HH:mm`).
 */
export function inferBarIntervalMinutes(bars: OHLCVBar[]): number {
  if (bars.length < 2) return 5;
  const deltas: number[] = [];
  for (let i = Math.max(1, bars.length - 10); i < bars.length; i++) {
    const prev = bars[i - 1].time;
    const curr = bars[i].time;
    if (prev.length > 10 && curr.length > 10 && prev.slice(0, 10) === curr.slice(0, 10)) {
      const t1 = Date.parse(prev.replace(" ", "T") + "Z");
      const t2 = Date.parse(curr.replace(" ", "T") + "Z");
      if (Number.isFinite(t1) && Number.isFinite(t2) && t2 > t1) {
        deltas.push(Math.round((t2 - t1) / 60000));
      }
    }
  }
  if (deltas.length === 0) {
    return bars[bars.length - 1].time.length > 10 ? 5 : 390;
  }
  deltas.sort((a, b) => a - b);
  return Math.max(1, Math.min(60, deltas[Math.floor(deltas.length / 2)]));
}

/**
 * Computes Opening Range High/Low over the first ~15 minutes of the latest session.
 */
export function computeOpeningRange(
  bars: OHLCVBar[],
  barMinutes: number
): {
  orbHigh: number | null;
  orbLow: number | null;
  orbState: IntradaySessionPrediction["orbState"];
} {
  if (bars.length < 3 || bars[bars.length - 1].time.length <= 10) {
    return { orbHigh: null, orbLow: null, orbState: "Unavailable" };
  }
  const latestDay = bars[bars.length - 1].time.slice(0, 10);
  const sessionBars = bars.filter((b) => b.time.slice(0, 10) === latestDay);
  if (sessionBars.length < 3) {
    return { orbHigh: null, orbLow: null, orbState: "Unavailable" };
  }

  const orbBarsCount = Math.max(2, Math.min(sessionBars.length, Math.round(15 / Math.max(1, barMinutes))));
  const orbSlice = sessionBars.slice(0, orbBarsCount);
  const orbHigh = round2(Math.max(...orbSlice.map((b) => b.high)));
  const orbLow = round2(Math.min(...orbSlice.map((b) => b.low)));
  const lastPrice = sessionBars[sessionBars.length - 1].close;

  let orbState: IntradaySessionPrediction["orbState"] = "Inside ORB";
  if (lastPrice > orbHigh) orbState = "Above ORB High";
  else if (lastPrice < orbLow) orbState = "Below ORB Low";

  return { orbHigh, orbLow, orbState };
}

function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = A.length;
  const M = A.map((row, r) => [...row, b[r]]);
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const cand = Math.abs(M[row][col]);
      if (cand > maxAbs) {
        maxAbs = cand;
        pivotRow = row;
      }
    }
    if (maxAbs < 1e-12) return null;
    if (pivotRow !== col) {
      [M[col], M[pivotRow]] = [M[pivotRow], M[col]];
    }
    const pivot = M[col][col];
    for (let row = col + 1; row < n; row++) {
      const f = M[row][col] / pivot;
      for (let j = col; j <= n; j++) {
        M[row][j] -= f * M[col][j];
      }
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i][n];
    for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j];
    x[i] = s / M[i][i];
  }
  return x;
}

function fitIntradayHorizon(params: {
  bars: OHLCVBar[];
  vwapSeries: (number | null)[];
  horizonMinutes: number;
  barMinutes: number;
  currentPrice: number;
}): IntradayHorizonPrediction {
  const { bars, vwapSeries, horizonMinutes, barMinutes, currentPrice } = params;
  const horizonBars = Math.max(1, Math.round(horizonMinutes / Math.max(1, barMinutes)));
  const label = `${horizonMinutes}m`;

  if (bars.length < horizonBars + 18 || barMinutes > 60) {
    return {
      horizonMinutes,
      label,
      bearPrice: currentPrice,
      basePrice: currentPrice,
      bullPrice: currentPrice,
      bearReturnPct: 0,
      baseReturnPct: 0,
      bullReturnPct: 0,
      probabilityUpPct: 50,
      sampleCount: 0,
      confidence: "insufficient",
    };
  }

  const featureAt = (idx: number): number[] | null => {
    if (idx < 12) return null;
    const c = bars[idx].close;
    const c3 = bars[idx - 3].close;
    const c10 = bars[idx - 10].close;
    if (c <= 0 || c3 <= 0 || c10 <= 0) return null;
    const vw = vwapSeries[idx] ?? c;
    const vwapDev = vw > 0 ? c / vw - 1 : 0;
    const mom3 = Math.log(c / c3);
    const mom10 = Math.log(c / c10);
    const avgVol =
      bars.slice(idx - 10, idx).reduce((s, b) => s + Math.max(1, b.volume), 0) / 10;
    const volRatio = clamp(Math.log(Math.max(1, bars[idx].volume) / Math.max(1, avgVol)), -2, 2);
    return [1, mom3, mom10, vwapDev, volRatio];
  };

  const X: number[][] = [];
  const y: number[] = [];
  const barRets: number[] = [];

  for (let i = 12; i < bars.length - horizonBars; i++) {
    const f = featureAt(i);
    if (!f) continue;
    const futureClose = bars[i + horizonBars].close;
    const nowClose = bars[i].close;
    if (futureClose <= 0 || nowClose <= 0) continue;
    X.push(f);
    y.push(clamp(Math.log(futureClose / nowClose), -0.08, 0.08));
  }

  for (let i = Math.max(1, bars.length - 30); i < bars.length; i++) {
    if (bars[i].close > 0 && bars[i - 1].close > 0) {
      barRets.push(Math.log(bars[i].close / bars[i - 1].close));
    }
  }

  if (X.length < 10) {
    return {
      horizonMinutes,
      label,
      bearPrice: currentPrice,
      basePrice: currentPrice,
      bullPrice: currentPrice,
      bearReturnPct: 0,
      baseReturnPct: 0,
      bullReturnPct: 0,
      probabilityUpPct: 50,
      sampleCount: X.length,
      confidence: "insufficient",
    };
  }

  const p = X[0].length;
  const XtX = Array.from({ length: p }, () => new Array(p).fill(0));
  const Xty = new Array(p).fill(0);
  const lambda = 5.0;

  for (let r = 0; r < X.length; r++) {
    for (let j = 0; j < p; j++) {
      Xty[j] += X[r][j] * y[r];
      for (let k = 0; k < p; k++) {
        XtX[j][k] += X[r][j] * X[r][k];
      }
    }
  }
  for (let j = 1; j < p; j++) XtX[j][j] += lambda;

  const weights = solveLinearSystem(XtX, Xty);
  const liveFeatures = featureAt(bars.length - 1);
  let predLogRet = 0;
  if (weights && liveFeatures) {
    for (let j = 0; j < p; j++) predLogRet += weights[j] * liveFeatures[j];
  }
  predLogRet = clamp(predLogRet, -0.04, 0.04);

  const meanBar = barRets.length > 0 ? barRets.reduce((a, b) => a + b, 0) / barRets.length : 0;
  const varBar =
    barRets.length >= 4
      ? barRets.reduce((s, r) => s + (r - meanBar) ** 2, 0) / (barRets.length - 1)
      : 0.000012;
  const barSigma = Math.max(0.0008, Math.sqrt(varBar));
  const horizonSigma = Math.max(0.002, barSigma * Math.sqrt(horizonBars));

  const bearLogRet = predLogRet - 1.15 * horizonSigma;
  const bullLogRet = predLogRet + 1.15 * horizonSigma;

  const basePrice = round2(currentPrice * Math.exp(predLogRet));
  const bearPrice = round2(currentPrice * Math.exp(bearLogRet));
  const bullPrice = round2(currentPrice * Math.exp(bullLogRet));
  const probUp = Math.round(
    clamp(100 / (1 + Math.exp(-(predLogRet / horizonSigma) * 1.4)), 18, 82)
  );

  const confidence: IntradayHorizonPrediction["confidence"] =
    X.length >= 45 ? "high" : X.length >= 25 ? "medium" : "low";

  return {
    horizonMinutes,
    label,
    bearPrice,
    basePrice,
    bullPrice,
    bearReturnPct: round2((bearPrice / currentPrice - 1) * 100),
    baseReturnPct: round2((basePrice / currentPrice - 1) * 100),
    bullReturnPct: round2((bullPrice / currentPrice - 1) * 100),
    probabilityUpPct: probUp,
    sampleCount: X.length,
    confidence,
  };
}

/**
 * Updates or appends the live active candle in memory for real-time tick charting.
 */
export function applyLiveTickToBars(
  bars: OHLCVBar[],
  tickPrice: number,
  tickVolume?: number,
  tickTimestampIso?: string
): OHLCVBar[] {
  if (!Number.isFinite(tickPrice) || tickPrice <= 0 || bars.length === 0) {
    return bars;
  }
  const nextPrice = round2(tickPrice);
  const nextBars = bars.map((b) => ({ ...b }));
  const last = nextBars[nextBars.length - 1];
  const tickMinutePrefix = tickTimestampIso
    ? tickTimestampIso.slice(0, 16).replace("T", " ")
    : last.time;

  if (last.time.length <= 10 || last.time.slice(0, 16) === tickMinutePrefix) {
    last.close = nextPrice;
    last.high = Math.max(last.high, nextPrice);
    last.low = Math.min(last.low, nextPrice);
    if (typeof tickVolume === "number" && tickVolume > 0) {
      last.volume = Math.max(last.volume, Math.round(tickVolume));
    }
    return nextBars;
  }

  nextBars.push({
    time: tickMinutePrefix,
    open: last.close,
    high: Math.max(last.close, nextPrice),
    low: Math.min(last.close, nextPrice),
    close: nextPrice,
    volume:
      typeof tickVolume === "number" && tickVolume > 0
        ? Math.round(tickVolume)
        : Math.max(100, Math.round(last.volume * 0.2)),
  });
  return nextBars.slice(-180);
}

/**
 * Computes real-time intraday VWAP, ORB, Volume Surge, and 15m/60m forecasts.
 */
export function computeIntradayPrediction(
  bars: OHLCVBar[],
  quotePrice?: number
): {
  vwapSeries: (number | null)[];
  prediction: IntradaySessionPrediction;
} {
  const safePrice =
    quotePrice && quotePrice > 0
      ? round2(quotePrice)
      : bars[bars.length - 1]?.close ?? 0;
  const barMinutes = inferBarIntervalMinutes(bars);
  const vwapCalc = computeSessionVwap(bars);
  const orb = computeOpeningRange(bars, barMinutes);

  const avgBarVol =
    bars.length > 1
      ? bars
          .slice(Math.max(0, bars.length - 21), bars.length - 1)
          .reduce((s, b) => s + Math.max(1, b.volume), 0) /
        Math.max(1, Math.min(20, bars.length - 1))
      : 1;
  const latestVol = bars[bars.length - 1]?.volume ?? 0;
  const volumeSurgeRatio = round2(Math.max(0.1, latestVol / Math.max(1, avgBarVol)));

  const h15 = fitIntradayHorizon({
    bars,
    vwapSeries: vwapCalc.series,
    horizonMinutes: 15,
    barMinutes,
    currentPrice: safePrice,
  });
  const h60 = fitIntradayHorizon({
    bars,
    vwapSeries: vwapCalc.series,
    horizonMinutes: 60,
    barMinutes,
    currentPrice: safePrice,
  });

  const vwapDistPct =
    vwapCalc.vwap > 0 ? round2((safePrice / vwapCalc.vwap - 1) * 100) : 0;

  let biasScore = 0;
  if (safePrice > vwapCalc.vwap) biasScore += 1;
  else if (safePrice < vwapCalc.vwap) biasScore -= 1;
  if (orb.orbState === "Above ORB High") biasScore += 2;
  else if (orb.orbState === "Below ORB Low") biasScore -= 2;
  if (h15.confidence !== "insufficient") {
    biasScore += h15.baseReturnPct >= 0.12 ? 1 : h15.baseReturnPct <= -0.12 ? -1 : 0;
  }

  let intradayBias: SignalBias = "Neutral";
  if (biasScore >= 3) intradayBias = "Strong Bullish";
  else if (biasScore >= 1) intradayBias = "Bullish";
  else if (biasScore <= -3) intradayBias = "Strong Bearish";
  else if (biasScore <= -1) intradayBias = "Bearish";

  let regime: IntradaySessionPrediction["regime"] = "Consolidation";
  if (
    volumeSurgeRatio >= 1.5 &&
    (orb.orbState === "Above ORB High" || orb.orbState === "Below ORB Low")
  ) {
    regime = "High-Vol Breakout";
  } else if (Math.abs(vwapCalc.vwapZScore) >= 1.4) {
    regime = "VWAP Mean-Reversion";
  } else if (Math.abs(biasScore) >= 2) {
    regime = "Trend Expansion";
  }

  return {
    vwapSeries: vwapCalc.series,
    prediction: {
      modelName: "Online Intraday Ridge + Session VWAP / ORB Estimator",
      generatedAt: new Date().toISOString(),
      currentPrice: safePrice,
      vwap: vwapCalc.vwap,
      vwapUpper1: vwapCalc.vwapUpper1,
      vwapLower1: vwapCalc.vwapLower1,
      vwapDistancePct: vwapDistPct,
      vwapZScore: vwapCalc.vwapZScore,
      orbHigh: orb.orbHigh,
      orbLow: orb.orbLow,
      orbState: orb.orbState,
      volumeSurgeRatio,
      intradayBias,
      regime,
      horizons: [h15, h60],
      disclaimer:
        "Live intraday statistical projection using rolling micro-momentum, Session VWAP Z-score, and 15m Opening Range. Probabilistic signal only — not financial advice.",
    },
  };
}
