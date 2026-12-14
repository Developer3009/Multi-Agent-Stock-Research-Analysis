"use client";

import React, { useState } from "react";
import {
  Activity,
  AlertTriangle,
  Brain,
  Briefcase,
  CheckCircle2,
  ExternalLink,
  Newspaper,
  PieChart,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { PortfolioMetrics } from "@/lib/portfolio";
import {
  formatCompactNumber,
  formatCurrency,
  formatSignedCurrency,
  formatSignedPct,
} from "@/lib/format";
import type {
  PortfolioHolding,
  SignalBias,
  StockDetailPayload,
  StockMindAnalysis,
} from "@/types/stock";

export type DeckTab = "overview" | "technicals" | "ai" | "portfolio";

interface AnalysisDeckProps {
  data: StockDetailPayload;
  analysis: StockMindAnalysis;
  aiLoading: boolean;
  onRefreshAi: () => void;
  portfolioHoldings: PortfolioHolding[];
  portfolioMetrics: PortfolioMetrics;
  onAddHolding: (holding: PortfolioHolding) => void;
  onRemoveHolding: (symbol: string) => void;
  onSelectSymbol: (symbol: string) => void;
  activeTab: DeckTab;
  onTabChange: (tab: DeckTab) => void;
}

function biasBadgeClass(bias: SignalBias | "bullish" | "neutral" | "bearish"): string {
  const normalized = bias.toLowerCase();
  if (normalized.includes("bullish")) {
    return "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30";
  }
  if (normalized.includes("bearish")) {
    return "bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30";
  }
  return "bg-slate-700/50 text-slate-300 ring-1 ring-slate-600/50";
}

export function AnalysisDeck({
  data,
  analysis,
  aiLoading,
  onRefreshAi,
  portfolioHoldings,
  portfolioMetrics,
  onAddHolding,
  onRemoveHolding,
  onSelectSymbol,
  activeTab,
  onTabChange,
}: AnalysisDeckProps) {
  const { quote, fundamentals, technicalSummary, sentimentSummary, fundamentalScorecard, news } =
    data;

  const [sharesInput, setSharesInput] = useState("10");
  const [avgCostInput, setAvgCostInput] = useState(quote.price.toFixed(2));
  const [formError, setFormError] = useState<string | null>(null);

  const rangeSpan = Math.max(0.01, quote.high52W - quote.low52W);
  const rangePct = Math.max(
    0,
    Math.min(100, ((quote.price - quote.low52W) / rangeSpan) * 100)
  );

  const handleAddPosition = (e: React.FormEvent) => {
    e.preventDefault();
    const shares = Number(sharesInput);
    const avgCost = Number(avgCostInput);
    if (!Number.isFinite(shares) || shares <= 0) {
      setFormError("Enter a positive share count.");
      return;
    }
    if (!Number.isFinite(avgCost) || avgCost <= 0) {
      setFormError("Enter a positive average cost basis.");
      return;
    }
    setFormError(null);
    onAddHolding({
      symbol: quote.symbol,
      name: quote.name,
      sector: quote.sector,
      shares,
      avgCost,
      addedAt: new Date().toISOString(),
    });
  };

  const tabs: { id: DeckTab; label: string; icon: React.ReactNode }[] = [
    {
      id: "overview",
      label: "Fundamentals",
      icon: <PieChart className="h-4 w-4" />,
    },
    {
      id: "technicals",
      label: "Technicals",
      icon: <Activity className="h-4 w-4" />,
    },
    {
      id: "ai",
      label: "Lucid Trade AI",
      icon: <Brain className="h-4 w-4" />,
    },
    {
      id: "portfolio",
      label: `Tracker (${portfolioHoldings.length})`,
      icon: <Briefcase className="h-4 w-4" />,
    },
  ];

  return (
    <div className="rounded-xl border border-slate-800/90 bg-[#0d1320] shadow-lg">
      {/* Tab Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 px-4 pt-3">
        <div className="flex flex-wrap gap-1">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`inline-flex items-center gap-2 border-b-2 px-3 pb-3 pt-1 text-sm font-medium transition ${active
                  ? "border-sky-400 text-sky-300"
                  : "border-transparent text-slate-400 hover:text-slate-200"
                  }`}
              >
                {tab.icon}
                {tab.label}
              </button>
            );
          })}
        </div>
        <span className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-400 ring-1 ring-slate-800">
          <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
          Research Only · No Real-Money Trading
        </span>
      </div>

      {/* Tab Content */}
      <div className="p-4">
        {activeTab === "overview" && (
          <div className="grid gap-4 lg:grid-cols-3">
            {/* Key Valuation & Market Stats */}
            <div className="space-y-4 lg:col-span-2">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {[
                  { label: "Market Cap", value: formatCompactNumber(quote.marketCap) },
                  {
                    label: "P/E (TTM)",
                    value: fundamentals.peRatio ? `${fundamentals.peRatio.toFixed(1)}x` : "—",
                  },
                  {
                    label: "Forward P/E",
                    value: fundamentals.forwardPe
                      ? `${fundamentals.forwardPe.toFixed(1)}x`
                      : "—",
                  },
                  {
                    label: "EPS (TTM)",
                    value: fundamentals.eps ? `$${fundamentals.eps.toFixed(2)}` : "—",
                  },
                  {
                    label: "Revenue Growth",
                    value:
                      fundamentals.revenueGrowthPct !== null
                        ? formatSignedPct(fundamentals.revenueGrowthPct)
                        : "—",
                  },
                  {
                    label: "Profit Margin",
                    value:
                      fundamentals.profitMarginPct !== null
                        ? `${fundamentals.profitMarginPct.toFixed(1)}%`
                        : "—",
                  },
                  {
                    label: "Debt / Equity",
                    value:
                      fundamentals.debtToEquity !== null
                        ? fundamentals.debtToEquity.toFixed(2)
                        : "—",
                  },
                  {
                    label: "Dividend Yield",
                    value:
                      fundamentals.dividendYieldPct !== null
                        ? `${fundamentals.dividendYieldPct.toFixed(2)}%`
                        : "—",
                  },
                  {
                    label: "Analyst Target",
                    value: fundamentals.analystTargetPrice
                      ? formatCurrency(fundamentals.analystTargetPrice)
                      : "—",
                  },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-lg border border-slate-800/80 bg-slate-900/50 p-3"
                  >
                    <div className="text-xs text-slate-400">{stat.label}</div>
                    <div className="font-mono-num mt-1 text-base font-semibold text-slate-100">
                      {stat.value}
                    </div>
                  </div>
                ))}
              </div>

              {/* 52-Week Range Indicator */}
              <div className="rounded-lg border border-slate-800/80 bg-slate-900/50 p-3.5">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-300">52-Week Price Range</span>
                  <span className="font-mono-num text-slate-400">
                    {Math.round(rangePct)}th percentile
                  </span>
                </div>
                <div className="relative h-2 w-full rounded-full bg-slate-800">
                  <div
                    className="h-2 rounded-full bg-gradient-to-r from-rose-500 via-amber-400 to-emerald-400"
                    style={{ width: `${rangePct}%` }}
                  />
                  <div
                    className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-slate-950 bg-sky-400 shadow"
                    style={{ left: `${rangePct}%` }}
                  />
                </div>
                <div className="font-mono-num mt-2 flex justify-between text-xs text-slate-400">
                  <span>Low: {formatCurrency(quote.low52W)}</span>
                  <span>Current: {formatCurrency(quote.price)}</span>
                  <span>High: {formatCurrency(quote.high52W)}</span>
                </div>
              </div>

              {/* Company Profile */}
              <div className="rounded-lg border border-slate-800/80 bg-slate-900/40 p-3.5">
                <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
                  <span>{quote.sector} · {quote.industry}</span>
                  <span>Beta: {fundamentals.beta?.toFixed(2) ?? "—"}</span>
                </div>
                <p className="text-sm leading-relaxed text-slate-300">
                  {fundamentals.description}
                </p>
              </div>
            </div>

            {/* Fundamental Scorecard */}
            <div className="rounded-lg border border-slate-800/80 bg-slate-900/60 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-medium uppercase tracking-wider text-slate-400">
                    Fundamental Health
                  </div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="font-mono-num text-3xl font-bold text-slate-100">
                      {fundamentalScorecard.score}
                    </span>
                    <span className="text-xs text-slate-400">/ 100</span>
                  </div>
                </div>
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-sky-500/15 text-xl font-bold text-sky-300 ring-1 ring-sky-500/30">
                  {fundamentalScorecard.grade}
                </div>
              </div>

              <div className="mt-3 inline-block rounded-md bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-300">
                Valuation: {fundamentalScorecard.valuationLabel}
              </div>

              <div className="mt-4 space-y-2.5">
                <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                  Strengths
                </div>
                {fundamentalScorecard.highlights.map((h, i) => (
                  <div key={i} className="flex items-start gap-2 text-xs text-slate-300">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>{h}</span>
                  </div>
                ))}
              </div>

              <div className="mt-4 space-y-2.5">
                <div className="text-xs font-semibold uppercase tracking-wider text-rose-400">
                  Watchouts
                </div>
                {fundamentalScorecard.risks.map((r, i) => (
                  <div key={i} className="flex items-start gap-2 text-xs text-slate-300">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                    <span>{r}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === "technicals" && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3.5">
                <div className="text-xs text-slate-400">Composite Signal</div>
                <div className="mt-1.5 flex items-center justify-between">
                  <span
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold ${biasBadgeClass(
                      technicalSummary.overallBias
                    )}`}
                  >
                    {technicalSummary.overallBias}
                  </span>
                  <span className="font-mono-num text-lg font-bold text-slate-100">
                    {technicalSummary.score > 0 ? "+" : ""}
                    {technicalSummary.score}
                  </span>
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3.5">
                <div className="text-xs text-slate-400">RSI (14)</div>
                <div className="font-mono-num mt-1.5 text-xl font-bold text-slate-100">
                  {technicalSummary.latestRsi !== null
                    ? technicalSummary.latestRsi.toFixed(1)
                    : "—"}
                </div>
                <div className="text-[11px] text-slate-400">
                  {technicalSummary.latestRsi !== null
                    ? technicalSummary.latestRsi >= 70
                      ? "Overbought (>70)"
                      : technicalSummary.latestRsi <= 30
                        ? "Oversold (<30)"
                        : "Neutral Momentum Band"
                    : "Insufficient bars"}
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3.5">
                <div className="text-xs text-slate-400">20-Bar Support / Resistance</div>
                <div className="font-mono-num mt-1.5 text-sm font-semibold text-slate-200">
                  <span className="text-emerald-400">
                    {formatCurrency(technicalSummary.supportLevel)}
                  </span>{" "}
                  /{" "}
                  <span className="text-rose-400">
                    {formatCurrency(technicalSummary.resistanceLevel)}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">Recent swing envelope</div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3.5">
                <div className="text-xs text-slate-400">ATR (14) Volatility</div>
                <div className="font-mono-num mt-1.5 text-xl font-bold text-slate-100">
                  {technicalSummary.volatilityPct !== null
                    ? `${technicalSummary.volatilityPct.toFixed(2)}%`
                    : "—"}
                </div>
                <div className="font-mono-num text-[11px] text-slate-400">
                  ATR:{" "}
                  {technicalSummary.latestAtr !== null
                    ? formatCurrency(technicalSummary.latestAtr)
                    : "—"}
                </div>
              </div>
            </div>

            {/* Breakdown Table */}
            <div className="overflow-hidden rounded-lg border border-slate-800 bg-slate-900/40">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 bg-slate-900/80 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Indicator</th>
                    <th className="px-4 py-2.5">Reading</th>
                    <th className="px-4 py-2.5">Signal</th>
                    <th className="px-4 py-2.5">Interpretation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {technicalSummary.signals.map((sig) => (
                    <tr key={sig.name} className="hover:bg-slate-800/30">
                      <td className="px-4 py-2.5 font-medium text-slate-200">
                        {sig.name}
                      </td>
                      <td className="font-mono-num px-4 py-2.5 text-xs text-slate-300">
                        {sig.value}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-xs font-medium capitalize ${biasBadgeClass(
                            sig.bias
                          )}`}
                        >
                          {sig.bias}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-400">
                        {sig.detail}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === "ai" && (
          <div className="grid gap-4 lg:grid-cols-3">
            {/* Stock Mind AI Synthesis */}
            <div className="space-y-4 lg:col-span-2">
              <div className="rounded-xl border border-sky-500/30 bg-gradient-to-br from-slate-900 via-slate-900 to-sky-950/30 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-300">
                      <Sparkles className="h-3.5 w-3.5" />
                      Lucid Trade AI Intelligence ({analysis.engine})
                    </div>
                    <h3 className="mt-1.5 text-base font-semibold text-slate-100">
                      {analysis.headline}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="rounded-lg bg-slate-950/70 px-3 py-1.5 text-center ring-1 ring-slate-800">
                      <div className="text-[10px] uppercase text-slate-400">
                        Composite
                      </div>
                      <div className="font-mono-num text-lg font-bold text-sky-300">
                        {analysis.compositeScore}/100
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onRefreshAi}
                      disabled={aiLoading}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/15 px-3 py-2 text-xs font-medium text-sky-300 ring-1 ring-sky-500/30 transition hover:bg-sky-500/25 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${aiLoading ? "animate-spin" : ""}`}
                      />
                      {aiLoading ? "Synthesizing..." : "Re-Analyze"}
                    </button>
                  </div>
                </div>

                <p className="mt-3 text-sm leading-relaxed text-slate-300">
                  {analysis.summary}
                </p>

                <div className="mt-3 rounded-lg bg-slate-950/50 px-3 py-2 text-xs text-slate-300 ring-1 ring-slate-800/80">
                  <strong className="text-sky-300">Alignment: </strong>
                  {analysis.technicalAlignment}
                </div>
              </div>

              {/* Bull vs Bear Case */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-emerald-500/20 bg-emerald-950/10 p-3.5">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-emerald-400">
                    Bullish Thesis Drivers
                  </div>
                  <ul className="space-y-2 text-xs text-slate-300">
                    {analysis.bullCase.map((item, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-lg border border-rose-500/20 bg-rose-950/10 p-3.5">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-rose-400">
                    Bearish Risks & Headwinds
                  </div>
                  <ul className="space-y-2 text-xs text-slate-300">
                    {analysis.bearCase.map((item, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-3 text-xs text-slate-400">
                <strong className="text-slate-300">Key Catalysts: </strong>
                {analysis.catalysts.join(" · ")}
              </div>

              <div className="text-[11px] text-slate-500">{analysis.disclaimer}</div>
            </div>

            {/* Sentiment & Headlines */}
            <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/60 p-4">
              <div className="flex items-center justify-between">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300">
                  <Newspaper className="h-3.5 w-3.5 text-sky-400" />
                  News Sentiment
                </div>
                <span
                  className={`rounded px-2 py-0.5 text-xs font-medium ${biasBadgeClass(
                    sentimentSummary.label.toLowerCase() as
                    | "bullish"
                    | "neutral"
                    | "bearish"
                  )}`}
                >
                  {sentimentSummary.label} ({sentimentSummary.score > 0 ? "+" : ""}
                  {sentimentSummary.score})
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded bg-emerald-500/10 py-1.5 text-emerald-300">
                  +{sentimentSummary.positiveCount} Pos
                </div>
                <div className="rounded bg-slate-800 py-1.5 text-slate-300">
                  {sentimentSummary.neutralCount} Neu
                </div>
                <div className="rounded bg-rose-500/10 py-1.5 text-rose-300">
                  -{sentimentSummary.negativeCount} Neg
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                {news.map((item) => (
                  <a
                    key={item.id}
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block rounded-lg border border-slate-800/80 bg-slate-950/50 p-2.5 transition hover:border-slate-700"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-medium leading-snug text-slate-200">
                        {item.title}
                      </span>
                      <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-slate-500" />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                      <span>{item.publisher}</span>
                      <span
                        className={
                          item.sentiment === "positive"
                            ? "text-emerald-400"
                            : item.sentiment === "negative"
                              ? "text-rose-400"
                              : "text-slate-400"
                        }
                      >
                        {item.sentiment}
                      </span>
                    </div>
                  </a>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === "portfolio" && (
          <div className="space-y-4">
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3.5 py-2.5 text-xs text-amber-200/90">
              <strong>Research Portfolio Tracker Only:</strong> Track hypothetical or
              existing holdings locally in your browser to monitor allocation and
              unrealized P&amp;L. Lucid Trade AI does not execute trades or connect to
              real-money brokerages.
            </div>

            {/* Summary KPIs */}
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3.5">
                <div className="text-xs text-slate-400">Tracked Value</div>
                <div className="font-mono-num mt-1 text-xl font-bold text-slate-100">
                  {formatCurrency(portfolioMetrics.totalValue)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3.5">
                <div className="text-xs text-slate-400">Cost Basis</div>
                <div className="font-mono-num mt-1 text-xl font-bold text-slate-200">
                  {formatCurrency(portfolioMetrics.totalCost)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3.5">
                <div className="text-xs text-slate-400">Unrealized P&amp;L</div>
                <div
                  className={`font-mono-num mt-1 text-xl font-bold ${portfolioMetrics.totalPnl >= 0
                    ? "text-emerald-400"
                    : "text-rose-400"
                    }`}
                >
                  {formatSignedCurrency(portfolioMetrics.totalPnl)} (
                  {formatSignedPct(portfolioMetrics.totalPnlPct)})
                </div>
              </div>
            </div>

            {portfolioMetrics.concentrationWarning && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                {portfolioMetrics.concentrationWarning}
              </div>
            )}

            {/* Add Position Form */}
            <form
              onSubmit={handleAddPosition}
              className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-800 bg-slate-900/40 p-3.5"
            >
              <div>
                <label className="block text-[11px] font-medium text-slate-400">
                  Selected Ticker
                </label>
                <div className="font-mono-num mt-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm font-semibold text-sky-300">
                  {quote.symbol}
                </div>
              </div>
              <div>
                <label
                  htmlFor="shares-input"
                  className="block text-[11px] font-medium text-slate-400"
                >
                  Shares
                </label>
                <input
                  id="shares-input"
                  type="number"
                  step="any"
                  min="0.0001"
                  value={sharesInput}
                  onChange={(e) => setSharesInput(e.target.value)}
                  className="font-mono-num mt-1 w-28 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <label
                  htmlFor="avg-cost-input"
                  className="block text-[11px] font-medium text-slate-400"
                >
                  Avg Cost ($)
                </label>
                <input
                  id="avg-cost-input"
                  type="number"
                  step="any"
                  min="0.01"
                  value={avgCostInput}
                  onChange={(e) => setAvgCostInput(e.target.value)}
                  className="font-mono-num mt-1 w-32 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 outline-none focus:border-sky-500"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-md bg-sky-500 px-3.5 py-1.5 text-sm font-medium text-slate-950 transition hover:bg-sky-400"
              >
                <Plus className="h-4 w-4" />
                Track Position
              </button>
              {formError && (
                <span className="text-xs text-rose-400">{formError}</span>
              )}
            </form>

            {/* Holdings Table + Sector Breakdown */}
            <div className="grid gap-4 lg:grid-cols-3">
              <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/40 lg:col-span-2">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-800 bg-slate-900/80 text-xs uppercase text-slate-400">
                    <tr>
                      <th className="px-3 py-2.5">Symbol</th>
                      <th className="px-3 py-2.5">Shares</th>
                      <th className="px-3 py-2.5">Avg Cost</th>
                      <th className="px-3 py-2.5">Price</th>
                      <th className="px-3 py-2.5">Value</th>
                      <th className="px-3 py-2.5">P&amp;L</th>
                      <th className="px-3 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {portfolioMetrics.holdings.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-4 py-6 text-center text-xs text-slate-400"
                        >
                          No tracked holdings yet. Add {quote.symbol} above to
                          begin tracking allocation &amp; analytics.
                        </td>
                      </tr>
                    ) : (
                      portfolioMetrics.holdings.map((h) => (
                        <tr key={h.symbol} className="hover:bg-slate-800/30">
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              onClick={() => onSelectSymbol(h.symbol)}
                              className="font-semibold text-sky-300 hover:underline"
                            >
                              {h.symbol}
                            </button>
                            <div className="text-[11px] text-slate-500">
                              {h.weightPct.toFixed(1)}% weight
                            </div>
                          </td>
                          <td className="font-mono-num px-3 py-2.5 text-slate-200">
                            {h.shares}
                          </td>
                          <td className="font-mono-num px-3 py-2.5 text-slate-300">
                            {formatCurrency(h.avgCost)}
                          </td>
                          <td className="font-mono-num px-3 py-2.5 text-slate-200">
                            {formatCurrency(h.currentPrice)}
                          </td>
                          <td className="font-mono-num px-3 py-2.5 font-medium text-slate-100">
                            {formatCurrency(h.marketValue)}
                          </td>
                          <td
                            className={`font-mono-num px-3 py-2.5 text-xs font-medium ${h.unrealizedPnl >= 0
                              ? "text-emerald-400"
                              : "text-rose-400"
                              }`}
                          >
                            {formatSignedCurrency(h.unrealizedPnl)}
                            <div>{formatSignedPct(h.unrealizedPnlPct)}</div>
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => onRemoveHolding(h.symbol)}
                              className="rounded p-1 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-400"
                              title={`Remove ${h.symbol}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-3.5">
                <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Sector Allocation
                </div>
                {portfolioMetrics.sectorAllocation.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Add positions to inspect sector weights.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {portfolioMetrics.sectorAllocation.map((sec) => (
                      <div key={sec.sector}>
                        <div className="flex justify-between text-xs">
                          <span className="text-slate-300">{sec.sector}</span>
                          <span className="font-mono-num text-slate-400">
                            {sec.weightPct.toFixed(1)}%
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full rounded-full bg-slate-800">
                          <div
                            className="h-1.5 rounded-full bg-sky-400"
                            style={{ width: `${Math.min(100, sec.weightPct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
