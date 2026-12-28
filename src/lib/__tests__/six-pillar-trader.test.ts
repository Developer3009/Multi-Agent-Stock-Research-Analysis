import { describe, expect, it } from "vitest";
import { buildQuantAnalysis, scoreFundamentals, summarizeSentiment } from "@/lib/analysis";
import { getLiteracyTopicById, LITERACY_TOPICS } from "@/lib/education";
import {
  computeADX,
  computeIndicators,
  computeOBV,
  computeRiskMetrics,
  computeStochastic,
  computeVolumeProfile,
  summarizeTechnicals,
} from "@/lib/indicators";
import { classifyMacroRegime } from "@/lib/market-data/macro";
import {
  buildSimulatedNews,
  buildSimulatedQuote,
  generateSimulatedBars,
  getSeedProfile,
} from "@/lib/market-data/mock-data";
import {
  buildThreeScenarioPlaybook,
  computeAdvancedIndicators,
  computePersonaConsensus,
  computeReverseDcf,
} from "@/lib/trader-playbook";
import type { OHLCVBar, StockDetailPayload } from "@/types/stock";

function makePayload(symbol = "RELIANCE.NS"): StockDetailPayload {
  const seed = getSeedProfile(symbol);
  const bars = generateSimulatedBars(seed.symbol, "1Y");
  const indicators = computeIndicators(bars);
  const technicalSummary = summarizeTechnicals(bars, indicators);
  const riskMetrics = computeRiskMetrics(bars, "1Y");
  const quote = buildSimulatedQuote(seed, bars);
  const news = buildSimulatedNews(seed);
  const sentimentSummary = summarizeSentiment(news);
  const fundamentalScorecard = scoreFundamentals(quote, seed.fundamentals);
  const analysis = buildQuantAnalysis({
    quote,
    fundamentals: seed.fundamentals,
    technicalSummary,
    sentimentSummary,
    fundamentalScorecard,
  });
  return {
    quote,
    fundamentals: seed.fundamentals,
    bars,
    news,
    indicators,
    technicalSummary,
    riskMetrics,
    sentimentSummary,
    fundamentalScorecard,
    analysis,
    source: "simulated",
    sourceNote: "test",
  };
}

describe("6-Pillar Trader Toolkit (Stochastic, ADX, OBV, Volume Profile, Macro, Reverse-DCF, Playbook)", () => {
  it("computes exact Stochastic, OBV, ADX, and Volume Profile POC", () => {
    const bars: OHLCVBar[] = Array.from({ length: 40 }, (_, i) => ({
      time: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
      open: 100 + i,
      high: 102 + i,
      low: 99 + i,
      close: 101 + i,
      volume: 1000 + (i === 20 ? 50000 : 0),
    }));

    const stoch = computeStochastic(bars, 14, 3);
    expect(stoch.k[stoch.k.length - 1]).toBeGreaterThan(85); // steady uptrend closes near high
    expect(stoch.d[stoch.d.length - 1]).not.toBeNull();

    const obv = computeOBV(bars);
    expect(obv[obv.length - 1]).toBeGreaterThan(50000);

    const adx = computeADX(bars, 14);
    expect(adx.adx[adx.adx.length - 1] ?? 0).toBeGreaterThan(25); // strong trend

    const vp = computeVolumeProfile(bars, 10);
    expect(vp.pocPrice).not.toBeNull();
    expect(vp.pocPrice!).toBeGreaterThanOrEqual(118);
    expect(vp.pocPrice!).toBeLessThanOrEqual(126);
  });

  it("classifies macro regimes accurately", () => {
    const riskOn = classifyMacroRegime([
      { id: "sp500", symbol: "^GSPC", label: "S&P 500", region: "US", price: 6000, changePct: 0.7, unit: "", source: "simulated" },
      { id: "nifty50", symbol: "^NSEI", label: "NIFTY 50", region: "INDIA", price: 24500, changePct: 0.6, unit: "", source: "simulated" },
      { id: "indiavix", symbol: "^INDIAVIX", label: "INDIA VIX", region: "INDIA", price: 13.5, changePct: -1, unit: "", source: "simulated" },
    ]);
    expect(riskOn.regime).toBe("Risk-On");

    const riskOff = classifyMacroRegime([
      { id: "sp500", symbol: "^GSPC", label: "S&P 500", region: "US", price: 5700, changePct: -1.8, unit: "", source: "simulated" },
      { id: "nifty50", symbol: "^NSEI", label: "NIFTY 50", region: "INDIA", price: 23500, changePct: -1.4, unit: "", source: "simulated" },
      { id: "indiavix", symbol: "^INDIAVIX", label: "INDIA VIX", region: "INDIA", price: 22.4, changePct: 12, unit: "", source: "simulated" },
    ]);
    expect(riskOff.regime).toBe("Risk-Off");
  });

  it("re-weights consensus by trader persona, solves Reverse-DCF, and generates 3-scenario playbook", () => {
    const p = makePayload("RELIANCE.NS");
    const intra = computePersonaConsensus(p, "intraday");
    const lt = computePersonaConsensus(p, "long_term");
    expect(intra.weights.technical).toBeGreaterThan(lt.weights.technical);
    expect(lt.weights.fundamental).toBeGreaterThan(intra.weights.fundamental);

    const revDcf = computeReverseDcf(p);
    expect(revDcf).not.toBeNull();
    expect(revDcf!.implied5yGrowthPct).not.toBeNull();

    const adv = computeAdvancedIndicators(p);
    const playbook = buildThreeScenarioPlaybook(p, adv);
    expect(playbook.bullish.triggers.length).toBe(3);
    expect(playbook.sideways.triggers.length).toBe(3);
    expect(playbook.bearish.triggers.length).toBe(3);
  });

  it("exposes all inline literacy tooltip topics used across the 4-tab report UI", () => {
    expect(LITERACY_TOPICS.length).toBeGreaterThanOrEqual(25);
    const requiredIds = [
      "composite_score",
      "pe_ratio",
      "rsi",
      "max_drawdown",
      "dcf",
      "wacc",
      "terminal_growth",
      "free_cash_flow",
      "reverse_dcf",
      "adx",
      "stochastic",
      "obv",
      "poc",
      "z_score",
      "beta",
    ];
    for (const id of requiredIds) {
      const topic = getLiteracyTopicById(id);
      expect(topic).not.toBeNull();
      expect(topic!.shortDefinition.length).toBeGreaterThan(15);
    }
  });
});
