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
