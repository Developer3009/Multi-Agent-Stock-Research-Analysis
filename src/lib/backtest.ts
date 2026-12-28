import { computeEMA, computeMACD, computeRSI, computeSMA } from "@/lib/indicators";
import type { OHLCVBar } from "@/types/stock";

export type BacktestStrategyKey =
  | "sma_crossover"
  | "rsi_mean_reversion"
  | "macd_crossover"
  | "vwap_reversion"
  | "breakout_20"
  | "combined_trend_momentum";

export interface BacktestParams {
  symbol: string;
  strategy: BacktestStrategyKey;
  initialCapital: number;
  commissionBps: number; // e.g. 10 bps = 0.10% per side
  slippageBps: number; // e.g. 5 bps = 0.05% per side
  outOfSampleRatio?: number; // e.g. 0.30 = final 30% reserved as OOS
}

export interface BacktestTrade {
  entryDate: string;
  exitDate: string;
  entryPrice: number;
  exitPrice: number;
  shares: number;
  netPnl: number;
  returnPct: number;
  holdingBars: number;
}

export interface EquityPoint {
  time: string;
  equity: number;
  benchmarkEquity: number;
  inOutOfSample: boolean;
}

export interface BacktestResult {
  symbol: string;
  strategy: BacktestStrategyKey;
  strategyLabel: string;
  initialCapital: number;
  finalEquity: number;
  totalReturnPct: number;
  benchmarkReturnPct: number;
  alphaPct: number;
  cagrPct: number;
  maxDrawdownPct: number;
  sharpeRatio: number;
  sortinoRatio: number;
  winRatePct: number;
  profitFactor: number | null;
  tradeCount: number;
  avgHoldingBars: number;
  inSampleReturnPct: number;
  outOfSampleReturnPct: number;
  commissionBps: number;
  slippageBps: number;
  lookAheadSafe: true;
  equityCurve: EquityPoint[];
  trades: BacktestTrade[];
  disclaimer: string;
}

const STRATEGY_LABELS: Record<BacktestStrategyKey, string> = {
  sma_crossover: "SMA 20 / 50 Crossover",
  rsi_mean_reversion: "RSI Mean-Reversion (30 / 70)",
  macd_crossover: "MACD Signal Crossover",
  vwap_reversion: "Rolling VWAP Distance",
  breakout_20: "20-Bar High/Low Breakout",
  combined_trend_momentum: "Combined Trend + RSI Filter",
};

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

function computeRollingVwap(bars: OHLCVBar[], window = 20): (number | null)[] {
  const out: (number | null)[] = new Array(bars.length).fill(null);
  for (let i = window - 1; i < bars.length; i++) {
    let pv = 0;
    let vol = 0;
    for (let j = i - window + 1; j <= i; j++) {
      const typical = (bars[j].high + bars[j].low + bars[j].close) / 3;
      const v = Math.max(1, bars[j].volume || 1);
      pv += typical * v;
      vol += v;
    }
    out[i] = vol > 0 ? pv / vol : null;
  }
  return out;
}

/**
 * Generates boolean long/flat target signals evaluated STRICTLY using data
 * available up to bar `i` (no look-ahead). Execution occurs on bar `i + 1` open!
 */
function buildSignalSeries(
  bars: OHLCVBar[],
  strategy: BacktestStrategyKey
): { enter: boolean[]; exit: boolean[] } {
  const closes = bars.map((b) => b.close);
  const n = bars.length;
  const enter = new Array<boolean>(n).fill(false);
  const exit = new Array<boolean>(n).fill(false);

  const sma20 = computeSMA(closes, 20);
  const sma50 = computeSMA(closes, 50);
  const ema12 = computeEMA(closes, 12);
  const rsi14 = computeRSI(closes, 14);
  const macdObj = computeMACD(closes, 12, 26, 9);
  const rvwap = computeRollingVwap(bars, 20);

  for (let i = 1; i < n; i++) {
    switch (strategy) {
      case "sma_crossover": {
        if (sma20[i] !== null && sma50[i] !== null && sma20[i - 1] !== null && sma50[i - 1] !== null) {
          if (sma20[i - 1]! <= sma50[i - 1]! && sma20[i]! > sma50[i]!) enter[i] = true;
          if (sma20[i - 1]! >= sma50[i - 1]! && sma20[i]! < sma50[i]!) exit[i] = true;
        }
        break;
      }
      case "rsi_mean_reversion": {
        if (rsi14[i] !== null && rsi14[i - 1] !== null) {
          if (rsi14[i - 1]! < 32 && rsi14[i]! >= 32) enter[i] = true;
          if (rsi14[i]! >= 68) exit[i] = true;
        }
        break;
      }
      case "macd_crossover": {
        const m = macdObj.macd[i];
        const s = macdObj.signal[i];
        const pm = macdObj.macd[i - 1];
        const ps = macdObj.signal[i - 1];
        if (m !== null && s !== null && pm !== null && ps !== null) {
          if (pm <= ps && m > s) enter[i] = true;
          if (pm >= ps && m < s) exit[i] = true;
        }
        break;
      }
      case "vwap_reversion": {
        if (rvwap[i] !== null && rvwap[i - 1] !== null) {
          if (bars[i - 1].close <= rvwap[i - 1]! && bars[i].close > rvwap[i]!) enter[i] = true;
          if (bars[i - 1].close >= rvwap[i - 1]! && bars[i].close < rvwap[i]!) exit[i] = true;
        }
        break;
      }
      case "breakout_20": {
        if (i >= 20) {
          let prevHigh = -Infinity;
          let prevLow = Infinity;
          for (let j = i - 20; j < i; j++) {
            if (bars[j].high > prevHigh) prevHigh = bars[j].high;
            if (bars[j].low < prevLow) prevLow = bars[j].low;
          }
          if (bars[i].close > prevHigh) enter[i] = true;
          if (bars[i].close < prevLow) exit[i] = true;
        }
        break;
      }
      case "combined_trend_momentum": {
        if (sma50[i] !== null && ema12[i] !== null && rsi14[i] !== null) {
          if (bars[i].close > sma50[i]! && ema12[i]! > sma50[i]! && rsi14[i]! >= 45 && rsi14[i]! <= 68) {
            enter[i] = true;
          }
          if (bars[i].close < sma50[i]! || rsi14[i]! >= 76) {
            exit[i] = true;
          }
        }
        break;
      }
    }
  }
  return { enter, exit };
}

/**
 * Zero look-ahead historical strategy simulator with realistic commission + slippage
 * and explicit in-sample / out-of-sample return decomposition.
 */
export function runBacktest(
  rawBars: OHLCVBar[],
  params: BacktestParams
): BacktestResult {
  const bars = [...rawBars].sort((a, b) => a.time.localeCompare(b.time));
  if (bars.length < 30) {
    throw new Error("At least 30 historical bars are required to run a backtest.");
  }

  const initialCapital = Math.max(100, params.initialCapital);
  const costRate = (Math.max(0, params.commissionBps) + Math.max(0, params.slippageBps)) / 10_000;
  const oosRatio = Math.max(0.1, Math.min(0.5, params.outOfSampleRatio ?? 0.3));
  const oosStartIdx = Math.floor(bars.length * (1 - oosRatio));

  const { enter, exit } = buildSignalSeries(bars, params.strategy);

  let cash = initialCapital;
  let shares = 0;
  let entryPrice = 0;
  let entryDate = "";
  let entryBarIdx = 0;
  let entryCostPaid = 0;

  const benchShares = initialCapital / bars[0].close;
  const equityCurve: EquityPoint[] = [];
  const trades: BacktestTrade[] = [];

  for (let i = 0; i < bars.length; i++) {
    // Execute signal from PREVIOUS completed bar (i - 1) strictly at bar i open -> ZERO LOOK-AHEAD
    if (i >= 1) {
      const fillBase = bars[i].open > 0 ? bars[i].open : bars[i].close;
      if (shares === 0 && enter[i - 1]) {
        const buyPrice = fillBase * (1 + Math.max(0, params.slippageBps) / 10_000);
        const feeFactor = 1 + Math.max(0, params.commissionBps) / 10_000;
        const maxShares = cash / (buyPrice * feeFactor);
        if (maxShares > 0) {
          shares = maxShares;
          entryCostPaid = cash - shares * buyPrice;
          cash = 0;
          entryPrice = buyPrice;
          entryDate = bars[i].time.slice(0, 10);
          entryBarIdx = i;
        }
      } else if (shares > 0 && exit[i - 1]) {
        const sellPrice = fillBase * (1 - Math.max(0, params.slippageBps) / 10_000);
        const gross = shares * sellPrice;
        const exitFee = gross * (Math.max(0, params.commissionBps) / 10_000);
        const proceeds = gross - exitFee;
        const invested = shares * entryPrice + entryCostPaid;
        const netPnl = proceeds - invested;
        trades.push({
          entryDate,
          exitDate: bars[i].time.slice(0, 10),
          entryPrice: r2(entryPrice),
          exitPrice: r2(sellPrice),
          shares: Number(shares.toFixed(4)),
          netPnl: r2(netPnl),
          returnPct: invested > 0 ? r2((netPnl / invested) * 100) : 0,
          holdingBars: i - entryBarIdx,
        });
        cash = proceeds;
        shares = 0;
        entryPrice = 0;
        entryCostPaid = 0;
      }
    }

    const equity = cash + shares * bars[i].close;
    const benchmarkEquity = benchShares * bars[i].close;
    equityCurve.push({
      time: bars[i].time.slice(0, 10),
      equity: r2(equity),
      benchmarkEquity: r2(benchmarkEquity),
      inOutOfSample: i >= oosStartIdx,
    });
  }

  // Close open position at final close for clean accounting
  const finalBar = bars[bars.length - 1];
  if (shares > 0) {
    const gross = shares * finalBar.close;
    const fee = gross * costRate;
    const proceeds = gross - fee;
    const invested = shares * entryPrice + entryCostPaid;
    const netPnl = proceeds - invested;
    trades.push({
      entryDate,
      exitDate: finalBar.time.slice(0, 10),
      entryPrice: r2(entryPrice),
      exitPrice: r2(finalBar.close),
      shares: Number(shares.toFixed(4)),
      netPnl: r2(netPnl),
      returnPct: invested > 0 ? r2((netPnl / invested) * 100) : 0,
      holdingBars: bars.length - 1 - entryBarIdx,
    });
    cash = proceeds;
    shares = 0;
    equityCurve[equityCurve.length - 1].equity = r2(cash);
  }

  const finalEquity = r2(cash);
  const totalReturnPct = r2(((finalEquity - initialCapital) / initialCapital) * 100);
  const benchFinal = equityCurve[equityCurve.length - 1].benchmarkEquity;
  const benchmarkReturnPct = r2(((benchFinal - initialCapital) / initialCapital) * 100);

  const years = Math.max(0.1, bars.length / 252);
  const cagrPct = r2((Math.pow(Math.max(0.01, finalEquity / initialCapital), 1 / years) - 1) * 100);

  // Max drawdown, Sharpe, Sortino
  let peak = initialCapital;
  let maxDdPct = 0;
  const dailyRets: number[] = [];
  for (let i = 0; i < equityCurve.length; i++) {
    const eq = equityCurve[i].equity;
    if (eq > peak) peak = eq;
    const dd = peak > 0 ? ((eq - peak) / peak) * 100 : 0;
    if (dd < maxDdPct) maxDdPct = dd;
    if (i > 0 && equityCurve[i - 1].equity > 0) {
      dailyRets.push((eq - equityCurve[i - 1].equity) / equityCurve[i - 1].equity);
    }
  }

  const avgRet = dailyRets.length > 0 ? dailyRets.reduce((a, b) => a + b, 0) / dailyRets.length : 0;
  const variance =
    dailyRets.length > 1
      ? dailyRets.reduce((a, r) => a + Math.pow(r - avgRet, 2), 0) / (dailyRets.length - 1)
      : 0;
  const std = Math.sqrt(variance);
  const downsideRets = dailyRets.filter((r) => r < 0);
  const downVar =
    downsideRets.length > 1
      ? downsideRets.reduce((a, r) => a + Math.pow(r, 2), 0) / downsideRets.length
      : 0;
  const downStd = Math.sqrt(downVar);

  const sharpeRatio = std > 1e-8 ? r2((avgRet / std) * Math.sqrt(252)) : 0;
  const sortinoRatio = downStd > 1e-8 ? r2((avgRet / downStd) * Math.sqrt(252)) : 0;

  const wins = trades.filter((t) => t.netPnl > 0);
  const losses = trades.filter((t) => t.netPnl <= 0);
  const winRatePct = trades.length > 0 ? r2((wins.length / trades.length) * 100) : 0;
  const grossProfit = wins.reduce((s, t) => s + t.netPnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.netPnl, 0));
  const profitFactor =
    grossLoss > 0 ? r2(grossProfit / grossLoss) : grossProfit > 0 ? 99 : null;
  const avgHoldingBars =
    trades.length > 0
      ? r2(trades.reduce((s, t) => s + t.holdingBars, 0) / trades.length)
      : 0;

  const splitEq = equityCurve[oosStartIdx]?.equity ?? initialCapital;
  const inSampleReturnPct = r2(((splitEq - initialCapital) / initialCapital) * 100);
  const outOfSampleReturnPct =
    splitEq > 0 ? r2(((finalEquity - splitEq) / splitEq) * 100) : 0;

  return {
    symbol: params.symbol.toUpperCase(),
    strategy: params.strategy,
    strategyLabel: STRATEGY_LABELS[params.strategy],
    initialCapital,
    finalEquity,
    totalReturnPct,
    benchmarkReturnPct,
    alphaPct: r2(totalReturnPct - benchmarkReturnPct),
    cagrPct,
    maxDrawdownPct: r2(maxDdPct),
    sharpeRatio,
    sortinoRatio,
    winRatePct,
    profitFactor,
    tradeCount: trades.length,
    avgHoldingBars,
    inSampleReturnPct,
    outOfSampleReturnPct,
    commissionBps: params.commissionBps,
    slippageBps: params.slippageBps,
    lookAheadSafe: true,
    equityCurve,
    trades: trades.slice(-25),
    disclaimer:
      "Historical simulation / paper-trading research ONLY. Past backtested performance (even out-of-sample with costs) does NOT guarantee future returns.",
  };
}
