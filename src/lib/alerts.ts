import { detectAnomalies } from "@/lib/intelligence";
import type { StockDetailPayload } from "@/types/stock";

export type AlertRuleType =
  | "rsi_below"
  | "rsi_above"
  | "price_below"
  | "price_above"
  | "volatility_above"
  | "anomaly_zscore"
  | "stale_report";

export interface AlertRuleInput {
  id: string;
  symbol: string;
  ruleType: AlertRuleType;
  threshold: number;
  enabled: boolean;
}

export interface TriggeredAlertCandidate {
  ruleId: string;
  symbol: string;
  severity: "info" | "warning" | "high";
  title: string;
  detail: string;
}

/**
 * Evaluates user-defined thesis-drift & market alert rules against a fresh
 * stock snapshot without making side effects.
 */
export function evaluateAlertRule(
  rule: AlertRuleInput,
  payload: StockDetailPayload
): TriggeredAlertCandidate | null {
  if (!rule.enabled) return null;
  const sym = payload.quote.symbol;
  const price = payload.quote.price;
  const rsi = payload.technicalSummary.latestRsi;
  const vol = payload.riskMetrics?.annualizedVolatilityPct;

  switch (rule.ruleType) {
    case "rsi_below":
      if (rsi !== null && rsi < rule.threshold) {
        return {
          ruleId: rule.id,
          symbol: sym,
          severity: "warning",
          title: `${sym} RSI dropped below ${rule.threshold}`,
          detail: `Current Wilder RSI-14 is ${rsi.toFixed(1)} (threshold < ${rule.threshold}).`,
        };
      }
      return null;
    case "rsi_above":
      if (rsi !== null && rsi > rule.threshold) {
        return {
          ruleId: rule.id,
          symbol: sym,
          severity: "warning",
          title: `${sym} RSI rose above ${rule.threshold}`,
          detail: `Current Wilder RSI-14 is ${rsi.toFixed(1)} (threshold > ${rule.threshold}).`,
        };
      }
      return null;
    case "price_below":
      if (price < rule.threshold) {
        return {
          ruleId: rule.id,
          symbol: sym,
          severity: "high",
          title: `${sym} crossed below ${rule.threshold}`,
          detail: `Latest price ${price.toFixed(2)} is below alert level ${rule.threshold}.`,
        };
      }
      return null;
    case "price_above":
      if (price > rule.threshold) {
        return {
          ruleId: rule.id,
          symbol: sym,
          severity: "info",
          title: `${sym} crossed above ${rule.threshold}`,
          detail: `Latest price ${price.toFixed(2)} is above alert level ${rule.threshold}.`,
        };
      }
      return null;
    case "volatility_above":
      if (typeof vol === "number" && vol > rule.threshold) {
        return {
          ruleId: rule.id,
          symbol: sym,
          severity: "warning",
          title: `${sym} volatility exceeded ${rule.threshold}%`,
          detail: `Annualized volatility is ${vol.toFixed(1)}% (threshold > ${rule.threshold}%).`,
        };
      }
      return null;
    case "anomaly_zscore": {
      const hits = detectAnomalies(payload.bars, payload.news, {
        zThreshold: rule.threshold,
        maxEvents: 3,
      });
      if (hits.length > 0) {
        return {
          ruleId: rule.id,
          symbol: sym,
          severity: "high",
          title: `${sym} Z-score anomaly (|Z| ≥ ${rule.threshold})`,
          detail: hits[0].summary,
        };
      }
      return null;
    }
    case "stale_report": {
      const ageDays =
        (Date.now() - Date.parse(payload.analysis.generatedAt)) /
        (1000 * 60 * 60 * 24);
      if (Number.isFinite(ageDays) && ageDays >= rule.threshold) {
        return {
          ruleId: rule.id,
          symbol: sym,
          severity: "info",
          title: `${sym} report is ${Math.floor(ageDays)}d old`,
          detail: `Exceeded staleness threshold of ${rule.threshold} days — consider refreshing research.`,
        };
      }
      return null;
    }
  }
}
