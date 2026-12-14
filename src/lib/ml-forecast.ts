import type {
  HorizonScenario,
  IndicatorSeries,
  MlFeatureDriver,
  MlForecastSummary,
  OHLCVBar,
} from "@/types/stock";

const FEATURE_NAMES = [
  "5D Momentum",
  "20D Momentum",
  "Close vs SMA-20",
  "Close vs SMA-50",
  "RSI-14 Balance",
  "MACD Impulse",
  "20D Volatility",
] as const;

const RIDGE_LAMBDA = 4.0;
const HORIZONS = [7, 30] as const;

interface TrainingRow {
  idx: number;
  features: number[];
  targetLogRet: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function safeDiv(num: number, den: number, fallback = 0): number {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) {
    return fallback;
  }
  return num / den;
}

/**
 * Extracts strictly causal features at bar index `i` (uses only indices <= `i`).
 */
export function buildFeatureRowAtIndex(
  bars: OHLCVBar[],
  indicators: IndicatorSeries,
  i: number
): number[] | null {
  if (i < 21 || i >= bars.length) return null;
  const close = bars[i].close;
  if (!Number.isFinite(close) || close <= 0) return null;

  const close5 = bars[i - 5].close;
  const close20 = bars[i - 20].close;
  const ret5 = close5 > 0 ? Math.log(close / close5) : 0;
  const ret20 = close20 > 0 ? Math.log(close / close20) : 0;

  const sma20 = indicators.sma20[i];
  const sma50 = indicators.sma50[i];
  const distSma20 = sma20 && sma20 > 0 ? close / sma20 - 1 : 0;
  const distSma50 = sma50 && sma50 > 0 ? close / sma50 - 1 : distSma20;

  const rsi = indicators.rsi14[i];
  const rsiNorm = rsi !== null && Number.isFinite(rsi) ? (rsi - 50) / 50 : 0;

  const macdHist = indicators.macdHistogram[i];
  const macdNorm =
    macdHist !== null && Number.isFinite(macdHist)
      ? clamp(macdHist / close, -0.05, 0.05)
      : 0;

  // 20-day realized daily log-return volatility
  const logRets: number[] = [];
  for (let k = i - 19; k <= i; k++) {
    if (bars[k - 1].close > 0 && bars[k].close > 0) {
      logRets.push(Math.log(bars[k].close / bars[k - 1].close));
    }
  }
  let vol20 = 0.015;
  if (logRets.length >= 5) {
    const mean = logRets.reduce((a, b) => a + b, 0) / logRets.length;
    const variance =
      logRets.reduce((a, b) => a + (b - mean) ** 2, 0) /
      Math.max(1, logRets.length - 1);
    vol20 = Math.sqrt(variance);
  }

  return [ret5, ret20, distSma20, distSma50, rsiNorm, macdNorm, vol20];
}

/**
 * Solves `A * x = b` via Gaussian elimination with partial pivoting.
 */
function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = A.length;
  const M = A.map((row, r) => [...row, b[r]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const candidate = Math.abs(M[row][col]);
      if (candidate > maxAbs) {
        maxAbs = candidate;
        pivotRow = row;
      }
    }
    if (maxAbs < 1e-12) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let row = col + 1; row < n; row++) {
      const factor = M[row][col] / pivot;
      for (let j = col; j <= n; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = M[row][n];
    for (let col = row + 1; col < n; col++) {
      sum -= M[row][col] * x[col];
    }
    x[row] = sum / M[row][row];
  }
  return x;
}

interface FittedRidgeModel {
  weights: number[]; // [intercept, ...standardized feature weights]
  means: number[];
  stds: number[];
}

function fitRidgeRegression(
  rows: TrainingRow[],
  lambda = RIDGE_LAMBDA
): FittedRidgeModel | null {
  if (rows.length < 10) return null;
  const numFeatures = rows[0].features.length;
  const means = new Array<number>(numFeatures).fill(0);
  const stds = new Array<number>(numFeatures).fill(1);

  for (let j = 0; j < numFeatures; j++) {
    const sum = rows.reduce((acc, r) => acc + r.features[j], 0);
    means[j] = sum / rows.length;
    const varSum = rows.reduce(
      (acc, r) => acc + (r.features[j] - means[j]) ** 2,
      0
    );
    const std = Math.sqrt(varSum / Math.max(1, rows.length - 1));
    stds[j] = std > 1e-6 ? std : 1;
  }

  const dim = numFeatures + 1; // index 0 = unpenalized intercept
  const XtX = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));
  const Xty = new Array<number>(dim).fill(0);

  for (const row of rows) {
    const x = [1, ...row.features.map((v, j) => (v - means[j]) / stds[j])];
    for (let a = 0; a < dim; a++) {
      Xty[a] += x[a] * row.targetLogRet;
      for (let b = 0; b < dim; b++) {
        XtX[a][b] += x[a] * x[b];
      }
    }
  }

  // L2 regularization on feature weights (leave intercept index 0 unpenalized)
  for (let j = 1; j < dim; j++) {
    XtX[j][j] += lambda;
  }

  const weights = solveLinearSystem(XtX, Xty);
  if (!weights) return null;
  return { weights, means, stds };
}

function predictRidge(model: FittedRidgeModel, features: number[]): number {
  let y = model.weights[0];
  for (let j = 0; j < features.length; j++) {
    const z = (features[j] - model.means[j]) / model.stds[j];
    y += model.weights[j + 1] * z;
  }
  return clamp(y, -0.45, 0.45);
}

/**
 * Exponentially weighted daily log-return volatility (RiskMetrics lambda = 0.94).
 */
function computeEwmaDailyVolatility(bars: OHLCVBar[]): number {
  if (bars.length < 10) return 0.018;
  const decay = 0.94;
  let ewmaVar = 0.018 ** 2;
  for (let i = 1; i < bars.length; i++) {
    if (bars[i - 1].close > 0 && bars[i].close > 0) {
      const r = Math.log(bars[i].close / bars[i - 1].close);
      ewmaVar = decay * ewmaVar + (1 - decay) * r * r;
    }
  }
  return clamp(Math.sqrt(ewmaVar), 0.005, 0.08);
}

function evaluateHorizon(params: {
  bars: OHLCVBar[];
  indicators: IndicatorSeries;
  horizonDays: number;
  ewmaDailyVol: number;
}): { scenario: HorizonScenario; model: FittedRidgeModel | null } {
  const { bars, indicators, horizonDays, ewmaDailyVol } = params;
  const currentPrice = bars[bars.length - 1]?.close ?? 0;

  if (bars.length < Math.max(60, horizonDays + 30) || currentPrice <= 0) {
    return {
      scenario: {
        horizonDays,
        currentPrice: round2(currentPrice),
        bearPrice: round2(currentPrice),
        basePrice: round2(currentPrice),
        bullPrice: round2(currentPrice),
        bearReturnPct: 0,
        baseReturnPct: 0,
        bullReturnPct: 0,
        directionalHitRatePct: null,
        maePct: null,
        rmsePct: null,
        sampleCount: 0,
        confidence: "insufficient",
      },
      model: null,
    };
  }

  const labeled: TrainingRow[] = [];
  for (let i = 21; i < bars.length - horizonDays; i++) {
    const features = buildFeatureRowAtIndex(bars, indicators, i);
    const futureClose = bars[i + horizonDays].close;
    const baseClose = bars[i].close;
    if (!features || baseClose <= 0 || futureClose <= 0) continue;
    labeled.push({
      idx: i,
      features,
      targetLogRet: Math.log(futureClose / baseClose),
    });
  }

  if (labeled.length < 20) {
    return {
      scenario: {
        horizonDays,
        currentPrice: round2(currentPrice),
        bearPrice: round2(currentPrice),
        basePrice: round2(currentPrice),
        bullPrice: round2(currentPrice),
        bearReturnPct: 0,
        baseReturnPct: 0,
        bullReturnPct: 0,
        directionalHitRatePct: null,
        maePct: null,
        rmsePct: null,
        sampleCount: labeled.length,
        confidence: "insufficient",
      },
      model: null,
    };
  }

  // Expanding walk-forward out-of-sample evaluation (no future leakage)
  const minTrain = Math.max(15, Math.floor(labeled.length * 0.55));
  const step = Math.max(1, Math.floor((labeled.length - minTrain) / 25));
  const absErrors: number[] = [];
  const sqErrors: number[] = [];
  const residuals: number[] = [];
  let hits = 0;
  let evalCount = 0;

  for (let k = minTrain; k < labeled.length; k += step) {
    const trainSlice = labeled.slice(0, k);
    const model = fitRidgeRegression(trainSlice);
    if (!model) continue;

    const testRow = labeled[k];
    const predLog = predictRidge(model, testRow.features);
    const actualPct = (Math.exp(testRow.targetLogRet) - 1) * 100;
    const predPct = (Math.exp(predLog) - 1) * 100;
    const errPct = predPct - actualPct;

    absErrors.push(Math.abs(errPct));
    sqErrors.push(errPct * errPct);
    residuals.push(testRow.targetLogRet - predLog);
    if (
      (predLog >= 0 && testRow.targetLogRet >= 0) ||
      (predLog < 0 && testRow.targetLogRet < 0)
    ) {
      hits += 1;
    }
    evalCount += 1;
  }

  const finalModel = fitRidgeRegression(labeled);
  const latestFeatures = buildFeatureRowAtIndex(
    bars,
    indicators,
    bars.length - 1
  );

  if (!finalModel || !latestFeatures) {
    return {
      scenario: {
        horizonDays,
        currentPrice: round2(currentPrice),
        bearPrice: round2(currentPrice),
        basePrice: round2(currentPrice),
        bullPrice: round2(currentPrice),
        bearReturnPct: 0,
        baseReturnPct: 0,
        bullReturnPct: 0,
        directionalHitRatePct: null,
        maePct: null,
        rmsePct: null,
        sampleCount: labeled.length,
        confidence: "insufficient",
      },
      model: null,
    };
  }

  const predLogRet = predictRidge(finalModel, latestFeatures);
  const volHorizon = ewmaDailyVol * Math.sqrt(horizonDays);

  // Blend EWMA horizon std with empirical out-of-sample residual spread (~1.28 sigma ~ 10th/90th pct)
  let residualStd = volHorizon;
  if (residuals.length >= 6) {
    const rMean = residuals.reduce((a, b) => a + b, 0) / residuals.length;
    const rVar =
      residuals.reduce((a, b) => a + (b - rMean) ** 2, 0) /
      Math.max(1, residuals.length - 1);
    residualStd = Math.max(volHorizon * 0.75, Math.sqrt(rVar));
  }
  const bandSpread = 1.2816 * ((volHorizon + residualStd) / 2);

  const bearLog = clamp(predLogRet - bandSpread, -0.5, 0.5);
  const baseLog = clamp(predLogRet, -0.45, 0.45);
  const bullLog = clamp(predLogRet + bandSpread, -0.4, 0.65);

  const bearPrice = round2(currentPrice * Math.exp(bearLog));
  const basePrice = round2(currentPrice * Math.exp(baseLog));
  const bullPrice = round2(currentPrice * Math.exp(bullLog));

  const bearReturnPct = round2((safeDiv(bearPrice, currentPrice, 1) - 1) * 100);
  const baseReturnPct = round2((safeDiv(basePrice, currentPrice, 1) - 1) * 100);
  const bullReturnPct = round2((safeDiv(bullPrice, currentPrice, 1) - 1) * 100);

  const hitRate =
    evalCount > 0 ? round2((hits / evalCount) * 100) : null;
  const maePct =
    absErrors.length > 0
      ? round2(absErrors.reduce((a, b) => a + b, 0) / absErrors.length)
      : null;
  const rmsePct =
    sqErrors.length > 0
      ? round2(Math.sqrt(sqErrors.reduce((a, b) => a + b, 0) / sqErrors.length))
      : null;

  const confidence: HorizonScenario["confidence"] =
    evalCount >= 12 && (hitRate ?? 0) >= 55
      ? "high"
      : evalCount >= 8 && (hitRate ?? 0) >= 48
        ? "medium"
        : "low";

  return {
    scenario: {
      horizonDays,
      currentPrice: round2(currentPrice),
      bearPrice,
      basePrice,
      bullPrice,
      bearReturnPct,
      baseReturnPct,
      bullReturnPct,
      directionalHitRatePct: hitRate,
      maePct,
      rmsePct,
      sampleCount: labeled.length,
      confidence,
    },
    model: finalModel,
  };
}

export function computeMlForecast(
  bars: OHLCVBar[],
  indicators: IndicatorSeries
): MlForecastSummary {
  const ewmaDailyVol = computeEwmaDailyVolatility(bars);
  const results = HORIZONS.map((horizonDays) =>
    evaluateHorizon({ bars, indicators, horizonDays, ewmaDailyVol })
  );

  const scenarios = results.map((r) => r.scenario);
  const referenceModel =
    results.find((r) => r.model !== null)?.model ?? null;

  const topDrivers: MlFeatureDriver[] = referenceModel
    ? FEATURE_NAMES.map((name, idx) => {
        const w = referenceModel.weights[idx + 1] ?? 0;
        return {
          feature: name,
          weight: Math.round(w * 1000) / 1000,
          direction: w >= 0 ? ("positive" as const) : ("negative" as const),
        };
      })
        .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))
        .slice(0, 4)
    : [];

  return {
    modelName: "Walk-Forward Ridge Regression + EWMA Volatility Cone",
    trainedSamples: Math.max(...scenarios.map((s) => s.sampleCount), 0),
    horizons: scenarios,
    topDrivers,
    disclaimer:
      "Statistical historical projection using regularized Ridge Regression and EWMA volatility bands. Out-of-sample walk-forward metrics reflect past data only — not guaranteed future prices or investment advice.",
  };
}
