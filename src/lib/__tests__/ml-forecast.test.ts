import { describe, expect, it } from "vitest";
import { computeIndicators } from "@/lib/indicators";
import { buildFeatureRowAtIndex, computeMlForecast } from "@/lib/ml-forecast";
import type { OHLCVBar } from "@/types/stock";

function makeSyntheticBars(count: number, startPrice = 100): OHLCVBar[] {
  const bars: OHLCVBar[] = [];
  let price = startPrice;
  const startMs = Date.UTC(2025, 0, 2);

  for (let i = 0; i < count; i++) {
    const drift = 0.0012;
    const wave = Math.sin(i * 0.35) * 0.011;
    const nextClose = Math.max(10, price * Math.exp(drift + wave));
    const high = Math.max(price, nextClose) * 1.008;
    const low = Math.min(price, nextClose) * 0.992;
    bars.push({
      time: new Date(startMs + i * 86400000).toISOString().slice(0, 10),
      open: Math.round(price * 100) / 100,
      high: Math.round(high * 100) / 100,
      low: Math.round(low * 100) / 100,
      close: Math.round(nextClose * 100) / 100,
      volume: 1_000_000 + i * 2500,
    });
    price = nextClose;
  }
  return bars;
}

describe("Walk-Forward Ridge Regression ML Forecast", () => {
  it("returns insufficient confidence cleanly when history has too few bars", () => {
    const shortBars = makeSyntheticBars(35);
    const indicators = computeIndicators(shortBars);
    const ml = computeMlForecast(shortBars, indicators);

    expect(ml.trainedSamples).toBe(0);
    expect(ml.horizons).toHaveLength(2);
    expect(ml.horizons[0].confidence).toBe("insufficient");
    expect(ml.horizons[1].confidence).toBe("insufficient");
    expect(ml.horizons[0].maePct).toBeNull();
  });

  it("computes calibrated 7D and 30D Bear/Base/Bull bands and walk-forward error metrics", () => {
    const bars = makeSyntheticBars(220);
    const indicators = computeIndicators(bars);
    const ml = computeMlForecast(bars, indicators);

    expect(ml.trainedSamples).toBeGreaterThan(100);
    expect(ml.topDrivers.length).toBeGreaterThan(0);

    for (const h of ml.horizons) {
      expect(["high", "medium", "low"]).toContain(h.confidence);
      expect(h.bearPrice).toBeLessThanOrEqual(h.basePrice);
      expect(h.basePrice).toBeLessThanOrEqual(h.bullPrice);
      expect(h.directionalHitRatePct).not.toBeNull();
      expect(h.maePct).not.toBeNull();
      expect(h.rmsePct).not.toBeNull();
      expect(h.rmsePct!).toBeGreaterThanOrEqual(0);
    }
  });

  it("builds strictly causal features without future data leakage", () => {
    const barsA = makeSyntheticBars(100);
    const barsB = makeSyntheticBars(100);
    // Extreme shock at bar 95 must NOT alter causal features at bar 60
    barsB[95] = { ...barsB[95], close: barsB[95].close * 5 };

    const indA = computeIndicators(barsA);
    const indB = computeIndicators(barsB);

    expect(buildFeatureRowAtIndex(barsA, indA, 60)).toEqual(
      buildFeatureRowAtIndex(barsB, indB, 60)
    );
  });
});
