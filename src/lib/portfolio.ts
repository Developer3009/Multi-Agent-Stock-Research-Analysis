import type { PortfolioHolding } from "@/types/stock";

export interface EnrichedHolding extends PortfolioHolding {
  currentPrice: number;
  marketValue: number;
  costBasis: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
  weightPct: number;
}

export interface PortfolioMetrics {
  totalValue: number;
  totalCost: number;
  totalPnl: number;
  totalPnlPct: number;
  holdings: EnrichedHolding[];
  sectorAllocation: { sector: string; value: number; weightPct: number }[];
  concentrationWarning: string | null;
}

export function computePortfolioMetrics(
  holdings: PortfolioHolding[],
  priceBySymbol: Record<string, number>
): PortfolioMetrics {
  if (holdings.length === 0) {
    return {
      totalValue: 0,
      totalCost: 0,
      totalPnl: 0,
      totalPnlPct: 0,
      holdings: [],
      sectorAllocation: [],
      concentrationWarning: null,
    };
  }

  let totalValue = 0;
  let totalCost = 0;

  const rawRows = holdings.map((h) => {
    const currentPrice = priceBySymbol[h.symbol] ?? h.avgCost;
    const marketValue = h.shares * currentPrice;
    const costBasis = h.shares * h.avgCost;
    const unrealizedPnl = marketValue - costBasis;
    const unrealizedPnlPct =
      costBasis > 0 ? (unrealizedPnl / costBasis) * 100 : 0;
    totalValue += marketValue;
    totalCost += costBasis;

    return {
      ...h,
      currentPrice,
      marketValue,
      costBasis,
      unrealizedPnl,
      unrealizedPnlPct,
      weightPct: 0,
    };
  });

  const enriched: EnrichedHolding[] = rawRows.map((row) => ({
    ...row,
    weightPct: totalValue > 0 ? (row.marketValue / totalValue) * 100 : 0,
  }));

  const sectorMap = new Map<string, number>();
  for (const row of enriched) {
    const sector = row.sector || "Other";
    sectorMap.set(sector, (sectorMap.get(sector) ?? 0) + row.marketValue);
  }

  const sectorAllocation = Array.from(sectorMap.entries())
    .map(([sector, value]) => ({
      sector,
      value,
      weightPct: totalValue > 0 ? (value / totalValue) * 100 : 0,
    }))
    .sort((a, b) => b.value - a.value);

  const topHolding = [...enriched].sort((a, b) => b.weightPct - a.weightPct)[0];
  const concentrationWarning =
    topHolding && enriched.length > 1 && topHolding.weightPct >= 45
      ? `${topHolding.symbol} represents ${topHolding.weightPct.toFixed(1)}% of tracked value — elevated single-stock concentration.`
      : null;

  const totalPnl = totalValue - totalCost;
  const totalPnlPct = totalCost > 0 ? (totalPnl / totalCost) * 100 : 0;

  return {
    totalValue,
    totalCost,
    totalPnl,
    totalPnlPct,
    holdings: enriched.sort((a, b) => b.marketValue - a.marketValue),
    sectorAllocation,
    concentrationWarning,
  };
}

export interface PortfolioRiskAnalytics {
  annualizedVolatilityPct: number | null;
  maxDrawdownPct: number | null;
  historicalVar95Pct: number | null;
  cvar95Pct: number | null;
  symbols: string[];
  correlationMatrix: number[][]; // NxN pairwise Pearson correlations (-1..+1)
  stressTests: Array<{
    name: string;
    shockDescription: string;
    estimatedPortfolioImpactPct: number;
    estimatedValueAfter: number;
  }>;
  disclaimer: string;
}

function pearsonCorrelation(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 5) return 0;
  const xa = a.slice(-n);
  const xb = b.slice(-n);
  const meanA = xa.reduce((s, v) => s + v, 0) / n;
  const meanB = xb.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = xa[i] - meanA;
    const db = xb[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const den = Math.sqrt(denA * denB);
  if (den <= 1e-10) return 0;
  return Number(Math.max(-1, Math.min(1, num / den)).toFixed(2));
}

/**
 * Institutional portfolio risk, pairwise correlation matrix, Historical VaR/CVaR,
 * Max Drawdown, and multi-scenario shock stress testing.
 */
export function computePortfolioRiskAnalytics(params: {
  holdings: Array<{ symbol: string; weightPct: number; beta?: number | null; marketValue: number }>;
  dailyReturnsBySymbol: Record<string, number[]>;
  totalValue: number;
}): PortfolioRiskAnalytics {
  const active = params.holdings.filter((h) => h.weightPct > 0);
  const symbols = active.map((h) => h.symbol);

  const correlationMatrix = symbols.map((symA) =>
    symbols.map((symB) => {
      if (symA === symB) return 1;
      return pearsonCorrelation(
        params.dailyReturnsBySymbol[symA] ?? [],
        params.dailyReturnsBySymbol[symB] ?? []
      );
    })
  );

  // Align common tail length across holdings that have return series
  const lengths = symbols
    .map((s) => (params.dailyReturnsBySymbol[s] ?? []).length)
    .filter((l) => l >= 10);
  const minLen = lengths.length > 0 ? Math.min(...lengths) : 0;

  let annualizedVolatilityPct: number | null = null;
  let maxDrawdownPct: number | null = null;
  let historicalVar95Pct: number | null = null;
  let cvar95Pct: number | null = null;

  if (minLen >= 10) {
    const portReturns: number[] = [];
    for (let i = 0; i < minLen; i++) {
      let rSum = 0;
      let wSum = 0;
      for (const h of active) {
        const series = params.dailyReturnsBySymbol[h.symbol];
        if (!series || series.length < minLen) continue;
        const val = series[series.length - minLen + i];
        rSum += val * (h.weightPct / 100);
        wSum += h.weightPct / 100;
      }
      portReturns.push(wSum > 0 ? rSum / wSum : 0);
    }

    const avg = portReturns.reduce((s, v) => s + v, 0) / portReturns.length;
    const variance =
      portReturns.reduce((s, v) => s + Math.pow(v - avg, 2), 0) /
      Math.max(1, portReturns.length - 1);
    annualizedVolatilityPct = Number((Math.sqrt(variance) * Math.sqrt(252) * 100).toFixed(2));

    let equity = 1;
    let peak = 1;
    let mdd = 0;
    for (const r of portReturns) {
      equity *= 1 + r;
      if (equity > peak) peak = equity;
      const dd = (equity - peak) / peak;
      if (dd < mdd) mdd = dd;
    }
    maxDrawdownPct = Number((mdd * 100).toFixed(2));

    const sorted = [...portReturns].sort((a, b) => a - b);
    const varIdx = Math.max(0, Math.floor(sorted.length * 0.05));
    const varVal = sorted[varIdx];
    const tail = sorted.slice(0, varIdx + 1);
    const cvarVal = tail.reduce((s, v) => s + v, 0) / Math.max(1, tail.length);
    historicalVar95Pct = Number((Math.abs(Math.min(0, varVal)) * 100).toFixed(2));
    cvar95Pct = Number((Math.abs(Math.min(0, cvarVal)) * 100).toFixed(2));
  }

  const weightedBeta =
    active.reduce((sum, h) => sum + (h.beta ?? 1.0) * (h.weightPct / 100), 0) || 1.0;

  const makeStress = (name: string, desc: string, marketShockPct: number, ratePenaltyPct = 0) => {
    const impact = Number(
      Math.max(-65, Math.min(40, marketShockPct * weightedBeta + ratePenaltyPct)).toFixed(2)
    );
    return {
      name,
      shockDescription: desc,
      estimatedPortfolioImpactPct: impact,
      estimatedValueAfter: Number(Math.max(0, params.totalValue * (1 + impact / 100)).toFixed(2)),
    };
  };

  return {
    annualizedVolatilityPct,
    maxDrawdownPct,
    historicalVar95Pct,
    cvar95Pct,
    symbols,
    correlationMatrix,
    stressTests: [
      makeStress("Broad Market −10%", "Equities decline 10% scaled by weighted portfolio beta", -10, 0),
      makeStress("Rate Hike +100 bps", "Benchmark yields jump 100 bps pressuring multiples", -3.5, -2.5),
      makeStress("Severe Drawdown −20%", "Macro risk-off recessionary shock across holdings", -20, -2),
      makeStress("Currency / Oil Shock", "USD/INR +5% & crude oil +20% cost pressure", -5, -1.5),
    ],
    disclaimer:
      "Illustrative historical correlation, VaR/CVaR, and shock estimates only — NOT predictive guarantees or investment advice.",
  };
}
