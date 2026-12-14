import { describe, expect, it } from "vitest";
import {
  computeATR,
  computeBollingerBands,
  computeEMA,
  computeIndicators,
  computeMACD,
  computeRSI,
  computeSMA,
  summarizeTechnicals,
} from "@/lib/indicators";
import type { OHLCVBar } from "@/types/stock";

function makeTrendBars(start: number, step: number, count: number): OHLCVBar[] {
  return Array.from({ length: count }, (_, i) => {
    const close = start + i * step + (i % 2 === 0 ? 0.3 : -0.1);
    const open = close - step * 0.6;
    return {
      time: `2026-01-${String((i % 28) + 1).padStart(2, "0")}`,
      open: Math.round(open * 100) / 100,
      high: Math.round((Math.max(open, close) + 1.2) * 100) / 100,
      low: Math.round((Math.min(open, close) - 1.0) * 100) / 100,
      close: Math.round(close * 100) / 100,
      volume: 1_000_000 + i * 10_000,
    };
  });
}

describe("technical indicators", () => {
  it("computes SMA accurately with null padding", () => {
    const sma = computeSMA([10, 20, 30, 40, 50], 3);
    expect(sma).toEqual([null, null, 20, 30, 40]);
  });

  it("computes EMA seeded from initial SMA", () => {
    const ema = computeEMA([10, 20, 30, 40], 3);
    expect(ema[0]).toBeNull();
    expect(ema[1]).toBeNull();
    expect(ema[2]).toBe(20);
    // multiplier = 2/(3+1) = 0.5 -> (40 - 20)*0.5 + 20 = 30
    expect(ema[3]).toBe(30);
  });

  it("computes RSI within [0, 100] and reflects strong uptrends", () => {
    const uptrend = Array.from({ length: 30 }, (_, i) => 100 + i * 2);
    const rsi = computeRSI(uptrend, 14);
    expect(rsi[13]).toBeNull();
    expect(rsi[14]).toBe(100);
    expect(rsi[29]).toBe(100);

    const flat = Array.from({ length: 20 }, () => 50);
    const flatRsi = computeRSI(flat, 14);
    expect(flatRsi[14]).toBe(50);
  });

  it("computes MACD line, signal, and histogram when series is long enough", () => {
    const values = Array.from({ length: 50 }, (_, i) => 100 + Math.sin(i / 4) * 5 + i * 0.5);
    const { macd, signal, histogram } = computeMACD(values, 12, 26, 9);
    expect(macd[24]).toBeNull();
    expect(macd[25]).not.toBeNull();
    expect(signal[33]).not.toBeNull();
    expect(histogram[33]).toBeCloseTo(
      (macd[33] as number) - (signal[33] as number),
      3
    );
  });

  it("computes Bollinger Bands around SMA", () => {
    const values = Array.from({ length: 25 }, (_, i) => 100 + (i % 3));
    const bb = computeBollingerBands(values, 20, 2);
    expect(bb.middle[18]).toBeNull();
    expect(bb.middle[19]).not.toBeNull();
    expect(bb.upper[24]!).toBeGreaterThan(bb.middle[24]!);
    expect(bb.lower[24]!).toBeLessThan(bb.middle[24]!);
  });

  it("computes ATR and summarizes bullish vs bearish regimes", () => {
    const bullBars = makeTrendBars(100, 1.5, 220);
    const atr = computeATR(bullBars, 14);
    expect(atr[14]).toBeGreaterThan(0);

    const bullInd = computeIndicators(bullBars);
    const bullSummary = summarizeTechnicals(bullBars, bullInd);
    expect(bullSummary.score).toBeGreaterThan(0);
    expect(["Bullish", "Strong Bullish"]).toContain(bullSummary.overallBias);
    expect(bullSummary.resistanceLevel).toBeGreaterThanOrEqual(bullSummary.supportLevel);

    const bearBars = makeTrendBars(400, -1.2, 220);
    const bearInd = computeIndicators(bearBars);
    const bearSummary = summarizeTechnicals(bearBars, bearInd);
    expect(bearSummary.score).toBeLessThan(0);
    expect(["Bearish", "Strong Bearish"]).toContain(bearSummary.overallBias);
  });
});
