"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  Briefcase,
  Calculator,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { WorkspaceShell } from "@/components/AppShell";
import { useStockMind } from "@/context/StockMindContext";
import type { BacktestResult, BacktestStrategyKey } from "@/lib/backtest";
import { formatCurrency } from "@/lib/format";
import { computeInvestmentExplorer } from "@/lib/investment-explorer";
import type { PortfolioMetrics, PortfolioRiskAnalytics } from "@/lib/portfolio";

type LabTab = "backtest" | "portfolio" | "investment";

interface SavedBacktestRow {
  id: string;
  symbol: string;
  strategy: string;
  params: Record<string, unknown>;
  metrics: {
    totalReturnPct?: number;
    alphaPct?: number;
    sharpeRatio?: number;
    maxDrawdownPct?: number;
  };
  createdAt: string;
}

interface PortfolioSummary {
  id: string;
  name: string;
  base_currency: string;
  created_at: string;
}

const STRATEGIES: Array<{ key: BacktestStrategyKey; label: string; desc: string }> = [
  { key: "sma_crossover", label: "SMA 20 / 50 Crossover", desc: "Long when fast SMA exceeds slow SMA" },
  { key: "rsi_mean_reversion", label: "RSI Mean-Reversion (30/70)", desc: "Buy oversold dips, exit overbought highs" },
  { key: "macd_crossover", label: "MACD Signal Crossover", desc: "Follow positive MACD-to-signal momentum shifts" },
  { key: "vwap_reversion", label: "Rolling VWAP Distance", desc: "Mean-revert around 20-bar volume-weighted price" },
  { key: "breakout_20", label: "20-Bar High/Low Breakout", desc: "Enter strength above prior 20-session high" },
  { key: "combined_trend_momentum", label: "Combined Trend + RSI Filter", desc: "SMA trend confirmation paired with RSI guard" },
];

function EquityCurveSvg({
  result,
  currency,
}: {
  result: BacktestResult;
  currency: string;
}) {
  const pts = result.equityCurve;
  if (pts.length < 2) return null;
  const w = 780;
  const h = 230;
  const padL = 56;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const allVals = pts.flatMap((p) => [p.equity, p.benchmarkEquity]);
  const minV = Math.min(...allVals) * 0.985;
  const maxV = Math.max(...allVals) * 1.015;
  const span = Math.max(1, maxV - minV);

  const xOf = (i: number) => padL + (i / (pts.length - 1)) * innerW;
  const yOf = (v: number) => padT + innerH - ((v - minV) / span) * innerH;

  const stratPath = pts
    .map((p, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(p.equity).toFixed(1)}`)
    .join(" ");
  const benchPath = pts
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(p.benchmarkEquity).toFixed(1)}`
    )
    .join(" ");

  const firstOosIdx = pts.findIndex((p) => p.inOutOfSample);
  const oosX = firstOosIdx >= 0 ? xOf(firstOosIdx) : null;

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full min-w-[520px] h-auto"
        role="img"
        aria-label={`Equity curve comparing ${result.strategyLabel} vs Buy and Hold`}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const val = minV + span * t;
          const y = yOf(val);
          return (
            <g key={t}>
              <line
                x1={padL}
                x2={w - padR}
                y1={y}
                y2={y}
                stroke="#273244"
                strokeWidth="1"
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                fill="#94A3B8"
                fontSize="10"
                fontFamily="monospace"
              >
                {formatCurrency(val, currency).replace(/\.00$/, "")}
              </text>
            </g>
          );
        })}

        {oosX !== null && (
          <g>
            <rect
              x={oosX}
              y={padT}
              width={w - padR - oosX}
              height={innerH}
              fill="#F59E0B"
              fillOpacity="0.08"
            />
            <line
              x1={oosX}
              x2={oosX}
              y1={padT}
              y2={padT + innerH}
              stroke="#F59E0B"
              strokeWidth="1"
              strokeDasharray="4 3"
            />
            <text
              x={oosX + 6}
              y={padT + 12}
              fill="#F59E0B"
              fontSize="10"
              fontFamily="monospace"
            >
              Out-of-Sample
            </text>
          </g>
        )}

        <path
          d={benchPath}
          fill="none"
          stroke="#94A3B8"
          strokeWidth="1.6"
          strokeDasharray="4 3"
        />
        <path d={stratPath} fill="none" stroke="#22D3EE" strokeWidth="2.2" />

        <text
          x={padL}
          y={h - 6}
          fill="#94A3B8"
          fontSize="10"
          fontFamily="monospace"
        >
          {pts[0].time}
        </text>
        <text
          x={w - padR}
          y={h - 6}
          textAnchor="end"
          fill="#94A3B8"
          fontSize="10"
          fontFamily="monospace"
        >
          {pts[pts.length - 1].time}
        </text>
      </svg>
      <div className="flex items-center gap-4 text-[11px] font-mono text-[#94A3B8] mt-1 px-2">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-0.5 bg-[#22D3EE] inline-block" /> Strategy Equity
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-0.5 bg-[#94A3B8] inline-block border-t border-dashed border-[#94A3B8]" /> Buy &amp; Hold Benchmark
        </span>
      </div>
    </div>
  );
}

function corrCellBg(v: number): string {
  if (v >= 0.75) return "bg-[#064E3B]/70 text-[#34D399]";
  if (v >= 0.35) return "bg-[#064E3B]/35 text-[#CBD5E1]";
  if (v <= -0.35) return "bg-[#450A0A]/55 text-[#FCA5A5]";
  return "bg-[#171F2B] text-[#94A3B8]";
}

function InvestmentGrowthSvg({
  rows,
  currency,
}: {
  rows: Array<{ year: number; invested: number; bearValue: number; baseValue: number; bullValue: number; realBaseValue: number }>;
  currency: string;
}) {
  if (rows.length < 1) return null;
  const w = 780;
  const h = 210;
  const padL = 64;
  const padR = 18;
  const padT = 16;
  const padB = 28;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const maxV = Math.max(...rows.map((r) => Math.max(r.bullValue, r.invested)), 1) * 1.06;
  const xOf = (i: number) =>
    rows.length === 1 ? padL + innerW / 2 : padL + (i / (rows.length - 1)) * innerW;
  const yOf = (v: number) => padT + innerH - (v / maxV) * innerH;
  const line = (sel: (r: (typeof rows)[number]) => number) =>
    rows.map((r, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(sel(r)).toFixed(1)}`).join(" ");

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full min-w-[500px] h-auto" role="img" aria-label="Compounding scenario projection chart">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const val = maxV * t;
          const y = yOf(val);
          return (
            <g key={t}>
              <line x1={padL} x2={w - padR} y1={y} y2={y} stroke="#273244" strokeWidth="1" />
              <text x={padL - 8} y={y + 4} textAnchor="end" fill="#94A3B8" fontSize="9.5" fontFamily="monospace">
                {formatCurrency(Math.round(val), currency).replace(/\.00$/, "")}
              </text>
            </g>
          );
        })}
        <path d={line((r) => r.invested)} fill="none" stroke="#94A3B8" strokeWidth="1.5" strokeDasharray="4 3" />
        <path d={line((r) => r.bearValue)} fill="none" stroke="#F87171" strokeWidth="1.6" />
        <path d={line((r) => r.realBaseValue)} fill="none" stroke="#F59E0B" strokeWidth="1.6" strokeDasharray="2 2" />
        <path d={line((r) => r.baseValue)} fill="none" stroke="#22D3EE" strokeWidth="2.2" />
        <path d={line((r) => r.bullValue)} fill="none" stroke="#34D399" strokeWidth="1.8" />
        <text x={padL} y={h - 6} fill="#94A3B8" fontSize="10" fontFamily="monospace">Yr {rows[0].year}</text>
        <text x={w - padR} y={h - 6} textAnchor="end" fill="#94A3B8" fontSize="10" fontFamily="monospace">Yr {rows[rows.length - 1].year}</text>
      </svg>
      <div className="flex flex-wrap items-center gap-4 text-[10.5px] font-mono text-[#94A3B8] mt-1 px-2">
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-0.5 bg-[#34D399] inline-block" /> Bull</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-0.5 bg-[#22D3EE] inline-block" /> Base</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-0.5 bg-[#F59E0B] inline-block" /> Real (Inflation-Adj)</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-0.5 bg-[#F87171] inline-block" /> Bear</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-0.5 bg-[#94A3B8] inline-block" /> Invested</span>
      </div>
    </div>
  );
}

function isValidLabTab(raw: string | null): raw is LabTab {
  return raw === "backtest" || raw === "portfolio" || raw === "investment";
}

function SimulateLabContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, selectedTicker, setSelectedTicker } = useStockMind();
  const tabParam = searchParams.get("tab");
  const tickerParam = searchParams.get("ticker")?.trim().toUpperCase() || null;
  const [tab, setTab] = useState<LabTab>(isValidLabTab(tabParam) ? tabParam : "backtest");

  useEffect(() => {
    if (isValidLabTab(tabParam)) setTab(tabParam);
  }, [tabParam]);

  const switchTab = useCallback(
    (next: LabTab) => {
      setTab(next);
      const params = new URLSearchParams(searchParams.toString());
      params.set("tab", next);
      router.replace(`/lab?${params.toString()}`, { scroll: false });
    },
    [router, searchParams]
  );

  // Backtest state
  const [btSymbol, setBtSymbol] = useState(tickerParam || selectedTicker || "MSFT");
  const [btStrategy, setBtStrategy] = useState<BacktestStrategyKey>("sma_crossover");
  const [btTimeframe, setBtTimeframe] = useState<"1Y" | "ALL">("1Y");
  const [btCapital, setBtCapital] = useState(100000);
  const [btCommission, setBtCommission] = useState(10);
  const [btSlippage, setBtSlippage] = useState(5);
  const [btRunning, setBtRunning] = useState(false);
  const [btError, setBtError] = useState<string | null>(null);
  const [btCurrency, setBtCurrency] = useState("USD");
  const [btResult, setBtResult] = useState<BacktestResult | null>(null);
  const [btHistory, setBtHistory] = useState<SavedBacktestRow[]>([]);

  // Portfolio state
  const [portfolios, setPortfolios] = useState<PortfolioSummary[]>([]);
  const [activePortfolioId, setActivePortfolioId] = useState<string>("");
  const [pfMetrics, setPfMetrics] = useState<PortfolioMetrics | null>(null);
  const [pfRisk, setPfRisk] = useState<PortfolioRiskAnalytics | null>(null);
  const [pfLoading, setPfLoading] = useState(false);
  const [pfError, setPfError] = useState<string | null>(null);
  const [newPfName, setNewPfName] = useState("");
  const [newPfCurrency, setNewPfCurrency] = useState<"USD" | "INR">("USD");
  const [holdSymbol, setHoldSymbol] = useState(tickerParam || selectedTicker || "MSFT");
  const [holdShares, setHoldShares] = useState("10");
  const [holdCost, setHoldCost] = useState("");
  const [mixedCurrencyWarning, setMixedCurrencyWarning] = useState<string | null>(null);

  useEffect(() => {
    const syncSym = tickerParam || selectedTicker;
    if (syncSym) {
      setBtSymbol(syncSym);
      setHoldSymbol(syncSym);
    }
  }, [tickerParam, selectedTicker]);

  // Investment Explorer state (runs locally for all users)
  const [invMode, setInvMode] = useState<"sip" | "lump_sum">("sip");
  const [invCurrency, setInvCurrency] = useState<"USD" | "INR">("INR");
  const [invInitial, setInvInitial] = useState(50000);
  const [invMonthly, setInvMonthly] = useState(10000);
  const [invStepUp, setInvStepUp] = useState(10);
  const [invYears, setInvYears] = useState(10);
  const [invReturn, setInvReturn] = useState(12);
  const [invInflation, setInvInflation] = useState(6);

  const invResult = useMemo(
    () =>
      computeInvestmentExplorer({
        mode: invMode,
        initialAmount: invInitial,
        monthlyContribution: invMonthly,
        annualStepUpPct: invStepUp,
        years: invYears,
        expectedAnnualReturnPct: invReturn,
        inflationPct: invInflation,
      }),
    [invMode, invInitial, invMonthly, invStepUp, invYears, invReturn, invInflation]
  );

  const loadBacktestHistory = useCallback(async () => {
    if (!user) return;
    const res = await fetch("/api/v1/backtest", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as { runs?: SavedBacktestRow[] };
      setBtHistory(json.runs ?? []);
    }
  }, [user]);

  const loadPortfolio = useCallback(
    async (pid?: string) => {
      if (!user) return;
      setPfLoading(true);
      setPfError(null);
      try {
        const qs = pid ? `?id=${encodeURIComponent(pid)}` : "";
        const res = await fetch(`/api/v1/portfolios${qs}`, { cache: "no-store" });
        const json = (await res.json()) as {
          portfolios?: PortfolioSummary[];
          activePortfolio?: PortfolioSummary;
          metrics?: PortfolioMetrics;
          risk?: PortfolioRiskAnalytics;
          error?: { message?: string };
        };
        if (!res.ok) {
          setPfError(json.error?.message ?? "Could not load portfolio.");
          return;
        }
        setPortfolios(json.portfolios ?? []);
        if (json.activePortfolio) setActivePortfolioId(json.activePortfolio.id);
        setPfMetrics(json.metrics ?? null);
        setPfRisk(json.risk ?? null);
        const holdings = json.metrics?.holdings ?? [];
        const baseIsInr = json.activePortfolio?.base_currency === "INR";
        const hasMismatch = holdings.some(
          (h) => (h.symbol.endsWith(".NS") || h.symbol.endsWith(".BO")) !== baseIsInr
        );
        setMixedCurrencyWarning(
          hasMismatch
            ? "This portfolio mixes USD and INR tickers — totals are unadjusted by FX rate. Keep USD and INR holdings in separate portfolios for exact comparisons."
            : null
        );
      } catch {
        setPfError("Network error while loading portfolio.");
      } finally {
        setPfLoading(false);
      }
    },
    [user]
  );

  useEffect(() => {
    if (user) {
      loadBacktestHistory();
      loadPortfolio();
    }
  }, [user, loadBacktestHistory, loadPortfolio]);

  const handleRunBacktest = async (e: React.FormEvent) => {
    e.preventDefault();
    setBtRunning(true);
    setBtError(null);
    try {
      const res = await fetch("/api/v1/backtest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: btSymbol.trim().toUpperCase(),
          strategy: btStrategy,
          timeframe: btTimeframe,
          initialCapital: btCapital,
          commissionBps: btCommission,
          slippageBps: btSlippage,
        }),
      });
      const json = (await res.json()) as {
        currency?: string;
        result?: BacktestResult;
        error?: { message?: string };
      };
      if (!res.ok || !json.result) {
        setBtError(json.error?.message ?? "Backtest execution failed.");
        return;
      }
      setBtCurrency(json.currency ?? "USD");
      setBtResult(json.result);
      setSelectedTicker(json.result.symbol);
      loadBacktestHistory();
    } catch {
      setBtError("Network error while running backtest.");
    } finally {
      setBtRunning(false);
    }
  };

  const handleCreatePortfolio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPfName.trim().length < 2) return;
    setPfError(null);
    const res = await fetch("/api/v1/portfolios", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_portfolio",
        name: newPfName.trim(),
        baseCurrency: newPfCurrency,
      }),
    });
    const json = (await res.json()) as { id?: string; error?: { message?: string } };
    if (!res.ok || !json.id) {
      setPfError(json.error?.message ?? "Could not create portfolio.");
      return;
    }
    setNewPfName("");
    loadPortfolio(json.id);
  };

  const handleAddHolding = async (e: React.FormEvent) => {
    e.preventDefault();
    const shares = Number(holdShares);
    if (!holdSymbol.trim() || !Number.isFinite(shares) || shares <= 0) return;
    setPfError(null);
    const res = await fetch("/api/v1/portfolios", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "add_holding",
        portfolioId: activePortfolioId,
        symbol: holdSymbol.trim().toUpperCase(),
        shares,
        avgCost: holdCost.trim() ? Number(holdCost) : undefined,
      }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setPfError(json.error?.message ?? "Could not save holding.");
      return;
    }
    setHoldCost("");
    loadPortfolio(activePortfolioId);
  };

  const handleDeleteHolding = async (symbol: string) => {
    if (!activePortfolioId) return;
    setPfError(null);
    const res = await fetch(
      `/api/v1/portfolios?portfolioId=${encodeURIComponent(activePortfolioId)}&symbol=${encodeURIComponent(symbol)}`,
      { method: "DELETE" }
    );
    if (!res.ok) {
      setPfError(`Could not remove ${symbol} from portfolio.`);
      return;
    }
    loadPortfolio(activePortfolioId);
  };

  const activePortfolio = portfolios.find((p) => p.id === activePortfolioId);
  const pfCurr = activePortfolio?.base_currency || "USD";

  return (
    <WorkspaceShell maxWidthClass="max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-headline text-[28px] md:text-[34px] leading-[42px] text-[#F1F5F9]">
            Simulate Lab
          </h1>
          <p className="font-body text-[15.5px] leading-6 text-[#94A3B8]">
            Zero look-ahead strategy backtests, multi-portfolio risk analytics, and hypothetical SIP compounding scenarios.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Lab modules"
          className="inline-flex p-1 rounded-full bg-[#121821] border border-[#273244] gap-1"
        >
          {(
            [
              { key: "backtest", label: "Strategy Backtest", icon: Activity },
              { key: "portfolio", label: "Portfolio Lab", icon: Briefcase },
              { key: "investment", label: "Investment Explorer", icon: Calculator },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchTab(item.key)}
                className={`cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full font-body text-[13px] font-bold transition-colors ${
                  active
                    ? "bg-[#B45309] text-white"
                    : "text-[#94A3B8] hover:text-[#F1F5F9]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Non-advisory disclaimer strip */}
      <div className="px-4 py-2.5 rounded-xl bg-[#171F2B] border border-[#273244] text-[12.5px] text-[#94A3B8] flex items-center gap-2">
        <ShieldAlert className="w-4 h-4 text-[#F59E0B] shrink-0" />
        <span>
          Historical simulations, correlation matrices, VaR/CVaR shocks, and compounding curves are educational research tools — not live execution or investment advice.
        </span>
      </div>

      {/* ==============================================================
          TAB 1: STRATEGY BACKTEST
          ============================================================== */}
      {tab === "backtest" && (
        <div role="tabpanel" className="flex flex-col gap-6 lucid-fade-in">
          {!user ? (
            <div className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-wrap items-center justify-between gap-4">
              <p className="text-[14px] text-[#CBD5E1]">
                Sign in to run persistent historical strategy backtests and store equity-curve results in your workspace.
              </p>
              <Link
                href="/login"
                className="px-5 py-2.5 rounded-full bg-[#B45309] text-white text-[13.5px] font-bold hover:bg-[#92400E]"
              >
                Sign in to run backtests
              </Link>
            </div>
          ) : (
            <>
              <form
                onSubmit={handleRunBacktest}
                className="p-6 rounded-2xl bg-[#121821] border border-[#273244] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 items-end"
              >
                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-[11.5px] font-bold text-[#94A3B8]">
                    Ticker Symbol
                  </span>
                  <input
                    type="text"
                    value={btSymbol}
                    onChange={(e) => setBtSymbol(e.target.value)}
                    placeholder="MSFT or RELIANCE.NS"
                    required
                    className="px-3.5 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[13px] text-[#F1F5F9] focus:outline-none focus:border-[#D97706]"
                  />
                </label>

                <label className="flex flex-col gap-1.5 lg:col-span-2">
                  <span className="font-label text-[11.5px] font-bold text-[#94A3B8]">
                    Strategy Rule
                  </span>
                  <select
                    value={btStrategy}
                    onChange={(e) => setBtStrategy(e.target.value as BacktestStrategyKey)}
                    className="px-3.5 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-body text-[13px] text-[#F1F5F9] focus:outline-none focus:border-[#D97706]"
                  >
                    {STRATEGIES.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label} — {s.desc}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-[11.5px] font-bold text-[#94A3B8]">
                    Window / Capital
                  </span>
                  <div className="flex gap-1.5">
                    <select
                      value={btTimeframe}
                      onChange={(e) => setBtTimeframe(e.target.value as "1Y" | "ALL")}
                      className="px-2 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[12px] text-[#F1F5F9]"
                    >
                      <option value="1Y">1Y</option>
                      <option value="ALL">ALL</option>
                    </select>
                    <input
                      type="number"
                      min={1000}
                      value={btCapital}
                      onChange={(e) => setBtCapital(Number(e.target.value) || 100000)}
                      aria-label="Initial capital"
                      className="w-full px-2.5 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[12px] text-[#F1F5F9]"
                    />
                  </div>
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-[11.5px] font-bold text-[#94A3B8]">
                    Fee / Slip (bps)
                  </span>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min={0}
                      max={200}
                      value={btCommission}
                      onChange={(e) => setBtCommission(Number(e.target.value) || 0)}
                      aria-label="Commission bps"
                      className="w-1/2 px-2.5 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[12px] text-[#F1F5F9]"
                    />
                    <input
                      type="number"
                      min={0}
                      max={200}
                      value={btSlippage}
                      onChange={(e) => setBtSlippage(Number(e.target.value) || 0)}
                      aria-label="Slippage bps"
                      className="w-1/2 px-2.5 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[12px] text-[#F1F5F9]"
                    />
                  </div>
                </label>

                <button
                  type="submit"
                  disabled={btRunning}
                  className="cursor-pointer inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#B45309] text-white font-body text-[13.5px] font-bold hover:bg-[#92400E] disabled:opacity-60"
                >
                  {btRunning ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Play className="w-4 h-4" />
                  )}
                  <span>{btRunning ? "Simulating…" : "Run Backtest"}</span>
                </button>
              </form>

              {btError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-[#450A0A] border border-[#F87171]/30 text-[13px] text-[#FCA5A5]"
                >
                  {btError}
                </div>
              )}

              {btResult && (
                <div className="flex flex-col gap-5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                    {[
                      {
                        label: "Total Return",
                        val: `${btResult.totalReturnPct >= 0 ? "+" : ""}${btResult.totalReturnPct}%`,
                        color: btResult.totalReturnPct >= 0 ? "text-[#34D399]" : "text-[#F87171]",
                      },
                      {
                        label: "Alpha vs B&H",
                        val: `${btResult.alphaPct >= 0 ? "+" : ""}${btResult.alphaPct}%`,
                        color: btResult.alphaPct >= 0 ? "text-[#22D3EE]" : "text-[#F59E0B]",
                      },
                      { label: "CAGR", val: `${btResult.cagrPct}%`, color: "text-[#F1F5F9]" },
                      { label: "Max Drawdown", val: `${btResult.maxDrawdownPct}%`, color: "text-[#F87171]" },
                      {
                        label: "Sharpe / Sortino",
                        val: `${btResult.sharpeRatio} / ${btResult.sortinoRatio}`,
                        color: "text-[#22D3EE]",
                      },
                      {
                        label: "Win Rate / PF",
                        val: `${btResult.winRatePct}% / ${btResult.profitFactor ?? "∞"}`,
                        color: "text-[#F59E0B]",
                      },
                    ].map((k) => (
                      <div
                        key={k.label}
                        className="p-4 rounded-xl bg-[#121821] border border-[#273244] flex flex-col gap-1"
                      >
                        <span className="font-label text-[11px] font-bold text-[#94A3B8]">
                          {k.label}
                        </span>
                        <span className={`font-mono text-[18px] font-bold tabular-nums ${k.color}`}>
                          {k.val}
                        </span>
                      </div>
                    ))}
                  </div>

                  <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="font-title text-[18px] font-bold text-[#F1F5F9]">
                          {btResult.symbol} · {btResult.strategyLabel}
                        </h2>
                        <p className="font-mono text-[11.5px] text-[#94A3B8]">
                          In-Sample: {btResult.inSampleReturnPct}% · Out-of-Sample: {btResult.outOfSampleReturnPct}% · Next-Bar Open Execution (Zero Look-Ahead)
                        </p>
                      </div>
                      <span className="font-mono text-[11px] px-2.5 py-1 rounded-full bg-[#064E3B]/50 text-[#34D399]">
                        {btResult.tradeCount} trades · avg {btResult.avgHoldingBars} bars
                      </span>
                    </div>
                    <EquityCurveSvg result={btResult} currency={btCurrency} />
                  </section>

                  {btResult.trades.length > 0 && (
                    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-3">
                      <h3 className="font-title text-[16px] font-bold text-[#F1F5F9]">
                        Recent Executed Trades ({btResult.trades.length})
                      </h3>
                      <div className="overflow-x-auto rounded-xl border border-[#273244]">
                        <table className="w-full text-left font-mono text-[12px] border-collapse">
                          <thead className="bg-[#171F2B] text-[#94A3B8]">
                            <tr>
                              <th className="py-2.5 px-3">Entry</th>
                              <th className="py-2.5 px-3">Exit</th>
                              <th className="py-2.5 px-3 text-right">Entry Px</th>
                              <th className="py-2.5 px-3 text-right">Exit Px</th>
                              <th className="py-2.5 px-3 text-right">Hold</th>
                              <th className="py-2.5 px-3 text-right">Return</th>
                              <th className="py-2.5 px-3 text-right">Net PnL</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#273244]/50">
                            {btResult.trades.slice(-15).reverse().map((tr, i) => (
                              <tr key={`${tr.entryDate}-${i}`} className="text-[#CBD5E1]">
                                <td className="py-2 px-3">{tr.entryDate}</td>
                                <td className="py-2 px-3">{tr.exitDate}</td>
                                <td className="py-2 px-3 text-right tabular-nums">
                                  {formatCurrency(tr.entryPrice, btCurrency)}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums">
                                  {formatCurrency(tr.exitPrice, btCurrency)}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums">
                                  {tr.holdingBars}d
                                </td>
                                <td
                                  className={`py-2 px-3 text-right tabular-nums ${
                                    tr.returnPct >= 0 ? "text-[#34D399]" : "text-[#F87171]"
                                  }`}
                                >
                                  {tr.returnPct >= 0 ? "+" : ""}
                                  {tr.returnPct}%
                                </td>
                                <td
                                  className={`py-2 px-3 text-right tabular-nums ${
                                    tr.netPnl >= 0 ? "text-[#34D399]" : "text-[#F87171]"
                                  }`}
                                >
                                  {formatCurrency(tr.netPnl, btCurrency)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}
                </div>
              )}

              {btHistory.length > 0 && (
                <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-3">
                  <h3 className="font-title text-[16px] font-bold text-[#F1F5F9]">
                    Saved Backtest Runs ({btHistory.length})
                  </h3>
                  <div className="overflow-x-auto rounded-xl border border-[#273244]">
                    <table className="w-full text-left font-mono text-[11.5px] border-collapse">
                      <thead className="bg-[#171F2B] text-[#94A3B8]">
                        <tr>
                          <th className="py-2 px-3">Ticker</th>
                          <th className="py-2 px-3">Strategy</th>
                          <th className="py-2 px-3 text-right">Return</th>
                          <th className="py-2 px-3 text-right">Alpha</th>
                          <th className="py-2 px-3 text-right">Sharpe</th>
                          <th className="py-2 px-3 text-right">MDD</th>
                          <th className="py-2 px-3">Run At</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#273244]/50">
                        {btHistory.map((row) => {
                          const m = row.metrics ?? {};
                          const runAt =
                            typeof row.createdAt === "string"
                              ? row.createdAt.slice(0, 16).replace("T", " ")
                              : "—";
                          return (
                            <tr key={row.id} className="text-[#CBD5E1]">
                              <td className="py-2 px-3 font-bold text-[#F1F5F9]">
                                <Link
                                  href={`/report?ticker=${encodeURIComponent(row.symbol)}`}
                                  className="hover:text-[#F59E0B] hover:underline"
                                >
                                  {row.symbol}
                                </Link>
                              </td>
                              <td className="py-2 px-3">{row.strategy}</td>
                              <td className="py-2 px-3 text-right">
                                {m.totalReturnPct !== undefined ? `${m.totalReturnPct}%` : "—"}
                              </td>
                              <td className="py-2 px-3 text-right">
                                {m.alphaPct !== undefined ? `${m.alphaPct}%` : "—"}
                              </td>
                              <td className="py-2 px-3 text-right">{m.sharpeRatio ?? "—"}</td>
                              <td className="py-2 px-3 text-right text-[#F87171]">
                                {m.maxDrawdownPct !== undefined ? `${m.maxDrawdownPct}%` : "—"}
                              </td>
                              <td className="py-2 px-3 text-[#94A3B8]">{runAt}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {/* ==============================================================
          TAB 2: PORTFOLIO LAB
          ============================================================== */}
      {tab === "portfolio" && (
        <div role="tabpanel" className="flex flex-col gap-6 lucid-fade-in">
          {!user ? (
            <div className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-wrap items-center justify-between gap-4">
              <p className="text-[14px] text-[#CBD5E1]">
                Sign in to create virtual portfolios, inspect pairwise correlations, and run Historical VaR / CVaR stress tests.
              </p>
              <Link
                href="/login"
                className="px-5 py-2.5 rounded-full bg-[#B45309] text-white text-[13.5px] font-bold hover:bg-[#92400E]"
              >
                Sign in for Portfolio Lab
              </Link>
            </div>
          ) : (
            <>
              <div className="p-5 rounded-2xl bg-[#121821] border border-[#273244] flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-2">
                  {portfolios.map((pf) => (
                    <button
                      key={pf.id}
                      type="button"
                      onClick={() => loadPortfolio(pf.id)}
                      className={`cursor-pointer px-4 py-1.5 rounded-full font-body text-[13px] font-bold border transition-colors ${
                        pf.id === activePortfolioId
                          ? "bg-[#B45309] text-white border-[#D97706]"
                          : "bg-[#171F2B] text-[#94A3B8] border-[#273244] hover:text-[#F1F5F9]"
                      }`}
                    >
                      {pf.name}
                    </button>
                  ))}
                </div>

                <form onSubmit={handleCreatePortfolio} className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={newPfName}
                    onChange={(e) => setNewPfName(e.target.value)}
                    placeholder="New portfolio name…"
                    className="px-3 py-1.5 rounded-lg bg-[#0B0F14] border border-[#273244] text-[13px] text-[#F1F5F9]"
                  />
                  <select
                    aria-label="Portfolio currency"
                    value={newPfCurrency}
                    onChange={(e) => setNewPfCurrency(e.target.value as "USD" | "INR")}
                    className="px-2 py-1.5 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[12px] text-[#F1F5F9]"
                  >
                    <option value="USD">USD $</option>
                    <option value="INR">INR ₹</option>
                  </select>
                  <button
                    type="submit"
                    className="cursor-pointer inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[#171F2B] border border-[#273244] text-[12.5px] font-bold text-[#F1F5F9] hover:bg-[#1F2937]"
                  >
                    <Plus className="w-3.5 h-3.5" /> Create
                  </button>
                </form>
              </div>

              {mixedCurrencyWarning && (
                <div
                  role="status"
                  className="p-3.5 rounded-xl bg-[#451A03]/70 border border-[#F59E0B]/40 text-[12.5px] text-[#FDE68A]"
                >
                  {mixedCurrencyWarning}
                </div>
              )}

              {pfError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-[#450A0A] border border-[#F87171]/30 text-[13px] text-[#FCA5A5]"
                >
                  {pfError}
                </div>
              )}

              <form
                onSubmit={handleAddHolding}
                className="p-5 rounded-2xl bg-[#121821] border border-[#273244] flex flex-wrap items-end gap-3"
              >
                <label className="flex flex-col gap-1">
                  <span className="font-label text-[11px] font-bold text-[#94A3B8]">
                    Add / Update Ticker
                  </span>
                  <input
                    type="text"
                    value={holdSymbol}
                    onChange={(e) => setHoldSymbol(e.target.value)}
                    placeholder="AAPL or TCS.NS"
                    required
                    className="w-36 px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[13px] text-[#F1F5F9]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-[11px] font-bold text-[#94A3B8]">
                    Shares
                  </span>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={holdShares}
                    onChange={(e) => setHoldShares(e.target.value)}
                    required
                    className="w-28 px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[13px] text-[#F1F5F9]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-[11px] font-bold text-[#94A3B8]">
                    Avg Cost (optional)
                  </span>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={holdCost}
                    onChange={(e) => setHoldCost(e.target.value)}
                    placeholder="Latest price"
                    className="w-32 px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[13px] text-[#F1F5F9]"
                  />
                </label>
                <button
                  type="submit"
                  className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#B45309] text-white text-[13px] font-bold hover:bg-[#92400E]"
                >
                  <Plus className="w-3.5 h-3.5" /> Save Holding
                </button>
                {pfLoading && (
                  <RefreshCw className="w-4 h-4 animate-spin text-[#22D3EE] ml-2 mb-2" />
                )}
              </form>

              {pfMetrics && pfRisk && (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                    <div className="p-4 rounded-xl bg-[#121821] border border-[#273244]">
                      <div className="text-[11px] font-bold text-[#94A3B8]">Total Value</div>
                      <div className="font-mono text-[20px] font-bold text-[#F1F5F9] tabular-nums mt-1">
                        {formatCurrency(pfMetrics.totalValue, pfCurr)}
                      </div>
                    </div>
                    <div className="p-4 rounded-xl bg-[#121821] border border-[#273244]">
                      <div className="text-[11px] font-bold text-[#94A3B8]">Unrealized P&amp;L</div>
                      <div
                        className={`font-mono text-[20px] font-bold tabular-nums mt-1 ${
                          pfMetrics.totalPnlPct >= 0 ? "text-[#34D399]" : "text-[#F87171]"
                        }`}
                      >
                        {pfMetrics.totalPnlPct >= 0 ? "+" : ""}
                        {pfMetrics.totalPnlPct.toFixed(2)}%
                      </div>
                    </div>
                    <div className="p-4 rounded-xl bg-[#121821] border border-[#273244]">
                      <div className="text-[11px] font-bold text-[#94A3B8]">Annualized Vol</div>
                      <div className="font-mono text-[20px] font-bold text-[#F59E0B] tabular-nums mt-1">
                        {pfRisk.annualizedVolatilityPct ?? "—"}%
                      </div>
                    </div>
                    <div className="p-4 rounded-xl bg-[#121821] border border-[#273244]">
                      <div className="text-[11px] font-bold text-[#94A3B8]">Max Drawdown</div>
                      <div className="font-mono text-[20px] font-bold text-[#F87171] tabular-nums mt-1">
                        {pfRisk.maxDrawdownPct ?? "—"}%
                      </div>
                    </div>
                    <div className="p-4 rounded-xl bg-[#121821] border border-[#273244]">
                      <div className="text-[11px] font-bold text-[#94A3B8]">95% VaR / CVaR</div>
                      <div className="font-mono text-[18px] font-bold text-[#22D3EE] tabular-nums mt-1">
                        {pfRisk.historicalVar95Pct ?? "—"}% / {pfRisk.cvar95Pct ?? "—"}%
                      </div>
                    </div>
                  </div>

                  {pfMetrics.holdings.length === 0 ? (
                    <div className="p-6 rounded-2xl bg-[#121821] border border-[#273244] text-[14px] text-[#94A3B8]">
                      Add at least two virtual holdings above (e.g., MSFT, AAPL, JPM) to compute live pairwise correlations and shock stress tests.
                    </div>
                  ) : (
                    <>
                      <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-3">
                        <h3 className="font-title text-[17px] font-bold text-[#F1F5F9]">
                          Virtual Holdings ({pfMetrics.holdings.length})
                          {pfMetrics.concentrationWarning ? (
                            <span className="ml-2 font-mono text-[11.5px] font-normal text-[#F59E0B]">
                              · {pfMetrics.concentrationWarning}
                            </span>
                          ) : null}
                        </h3>
                        <div className="overflow-x-auto rounded-xl border border-[#273244]">
                          <table className="w-full text-left font-mono text-[12px] border-collapse">
                            <thead className="bg-[#171F2B] text-[#94A3B8]">
                              <tr>
                                <th className="py-2.5 px-3">Ticker</th>
                                <th className="py-2.5 px-3">Sector</th>
                                <th className="py-2.5 px-3 text-right">Shares</th>
                                <th className="py-2.5 px-3 text-right">Live Px</th>
                                <th className="py-2.5 px-3 text-right">Weight</th>
                                <th className="py-2.5 px-3 text-right">Value</th>
                                <th className="py-2.5 px-3 text-right">P&amp;L</th>
                                <th className="py-2.5 px-3 text-right">Remove</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#273244]/50">
                              {pfMetrics.holdings.map((h) => (
                                <tr key={h.symbol} className="text-[#CBD5E1]">
                                  <td className="py-2 px-3 font-bold text-[#F1F5F9]">
                                    <Link
                                      href={`/report?ticker=${encodeURIComponent(h.symbol)}`}
                                      className="hover:text-[#F59E0B] hover:underline"
                                    >
                                      {h.symbol}
                                    </Link>
                                  </td>
                                  <td className="py-2 px-3 text-[#94A3B8]">{h.sector}</td>
                                  <td className="py-2 px-3 text-right tabular-nums">{h.shares}</td>
                                  <td className="py-2 px-3 text-right tabular-nums">
                                    {formatCurrency(h.currentPrice, pfCurr)}
                                  </td>
                                  <td className="py-2 px-3 text-right tabular-nums">
                                    {h.weightPct.toFixed(1)}%
                                  </td>
                                  <td className="py-2 px-3 text-right tabular-nums">
                                    {formatCurrency(h.marketValue, pfCurr)}
                                  </td>
                                  <td
                                    className={`py-2 px-3 text-right tabular-nums ${
                                      h.unrealizedPnlPct >= 0 ? "text-[#34D399]" : "text-[#F87171]"
                                    }`}
                                  >
                                    {h.unrealizedPnlPct >= 0 ? "+" : ""}
                                    {h.unrealizedPnlPct.toFixed(2)}%
                                  </td>
                                  <td className="py-2 px-3 text-right">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteHolding(h.symbol)}
                                      aria-label={`Remove ${h.symbol}`}
                                      className="cursor-pointer p-1 text-[#94A3B8] hover:text-[#F87171]"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </section>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-3">
                          <h3 className="font-title text-[16px] font-bold text-[#F1F5F9]">
                            Sector Allocation
                          </h3>
                          <div className="flex flex-col gap-2.5">
                            {pfMetrics.sectorAllocation.map((s) => (
                              <div key={s.sector} className="flex flex-col gap-1">
                                <div className="flex justify-between font-mono text-[12px]">
                                  <span className="text-[#CBD5E1]">{s.sector}</span>
                                  <span className="text-[#22D3EE]">{s.weightPct.toFixed(1)}%</span>
                                </div>
                                <div className="h-2 rounded-full bg-[#171F2B] overflow-hidden">
                                  <div
                                    className="h-full bg-[#22D3EE] rounded-full"
                                    style={{ width: `${Math.min(100, s.weightPct)}%` }}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        </section>

                        <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-3">
                          <h3 className="font-title text-[16px] font-bold text-[#F1F5F9]">
                            Shock Stress Tests
                          </h3>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {pfRisk.stressTests.map((st) => (
                              <div
                                key={st.name}
                                className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244]/70 flex flex-col gap-1"
                              >
                                <span className="font-label text-[12px] font-bold text-[#F1F5F9]">
                                  {st.name}
                                </span>
                                <span className="font-mono text-[18px] font-bold text-[#F87171] tabular-nums">
                                  {st.estimatedPortfolioImpactPct}%
                                </span>
                                <span className="font-mono text-[11px] text-[#CBD5E1]">
                                  Est. {formatCurrency(st.estimatedValueAfter, pfCurr)}
                                </span>
                                <span className="text-[11px] text-[#94A3B8]">
                                  {st.shockDescription}
                                </span>
                              </div>
                            ))}
                          </div>
                        </section>
                      </div>

                      {pfRisk.symbols.length >= 2 && (
                        <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-3">
                          <h3 className="font-title text-[16px] font-bold text-[#F1F5F9]">
                            Pairwise Daily Return Correlation Matrix
                          </h3>
                          <div className="overflow-x-auto">
                            <table className="w-full text-center font-mono text-[12px] border-separate border-spacing-1">
                              <thead>
                                <tr>
                                  <th className="py-1.5 px-2 text-left text-[#94A3B8]">Ticker</th>
                                  {pfRisk.symbols.map((sym) => (
                                    <th key={sym} className="py-1.5 px-2 text-[#94A3B8]">
                                      {sym}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {pfRisk.symbols.map((rowSym, rIdx) => (
                                  <tr key={rowSym}>
                                    <td className="py-2 px-2 text-left font-bold text-[#F1F5F9]">
                                      {rowSym}
                                    </td>
                                    {pfRisk.correlationMatrix[rIdx].map((val, cIdx) => (
                                      <td
                                        key={`${rowSym}-${cIdx}`}
                                        className={`py-2 px-2 rounded-lg tabular-nums ${corrCellBg(val)}`}
                                      >
                                        {val.toFixed(2)}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </section>
                      )}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* ==============================================================
          TAB 3: INVESTMENT EXPLORER (No login required)
          ============================================================== */}
      {tab === "investment" && (
        <div role="tabpanel" className="flex flex-col gap-6 lucid-fade-in">
          <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-[11.5px] font-bold text-[#94A3B8]">
                Mode &amp; Currency
              </span>
              <div className="flex gap-2">
                <select
                  value={invMode}
                  onChange={(e) => setInvMode(e.target.value as "sip" | "lump_sum")}
                  className="flex-1 px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] text-[13px] text-[#F1F5F9]"
                >
                  <option value="sip">SIP / Step-Up</option>
                  <option value="lump_sum">Lump Sum</option>
                </select>
                <select
                  value={invCurrency}
                  onChange={(e) => setInvCurrency(e.target.value as "USD" | "INR")}
                  className="w-24 px-2 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[12px] text-[#F1F5F9]"
                >
                  <option value="INR">INR ₹</option>
                  <option value="USD">USD $</option>
                </select>
              </div>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-[11.5px] font-bold text-[#94A3B8]">
                Initial Principal
              </span>
              <input
                type="number"
                min={0}
                value={invInitial}
                onChange={(e) => setInvInitial(Number(e.target.value) || 0)}
                className="px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[13px] text-[#F1F5F9]"
              />
            </label>

            {invMode === "sip" && (
              <>
                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-[11.5px] font-bold text-[#94A3B8]">
                    Monthly SIP
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={invMonthly}
                    onChange={(e) => setInvMonthly(Number(e.target.value) || 0)}
                    className="px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[13px] text-[#F1F5F9]"
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-[11.5px] font-bold text-[#94A3B8]">
                    Annual Step-Up (%)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={invStepUp}
                    onChange={(e) => setInvStepUp(Number(e.target.value) || 0)}
                    className="px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[13px] text-[#F1F5F9]"
                  />
                </label>
              </>
            )}

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-[11.5px] font-bold text-[#94A3B8]">
                Horizon (Years)
              </span>
              <input
                type="number"
                min={1}
                max={40}
                value={invYears}
                onChange={(e) => setInvYears(Number(e.target.value) || 1)}
                className="px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[13px] text-[#F1F5F9]"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-[11.5px] font-bold text-[#94A3B8]">
                Expected Return (%/yr)
              </span>
              <input
                type="number"
                min={-10}
                max={35}
                step="0.5"
                value={invReturn}
                onChange={(e) => setInvReturn(Number(e.target.value) || 0)}
                className="px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[13px] text-[#F1F5F9]"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-[11.5px] font-bold text-[#94A3B8]">
                Inflation Rate (%/yr)
              </span>
              <input
                type="number"
                min={0}
                max={20}
                step="0.5"
                value={invInflation}
                onChange={(e) => setInvInflation(Number(e.target.value) || 0)}
                className="px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] font-mono text-[13px] text-[#F1F5F9]"
              />
            </label>
          </section>

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="p-4 rounded-xl bg-[#121821] border border-[#273244]">
              <div className="text-[11px] font-bold text-[#94A3B8]">Total Invested</div>
              <div className="font-mono text-[18px] font-bold text-[#F1F5F9] tabular-nums mt-1">
                {formatCurrency(invResult.totalInvested, invCurrency)}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#121821] border border-[#273244]">
              <div className="text-[11px] font-bold text-[#94A3B8]">Bear (−3%/yr)</div>
              <div className="font-mono text-[18px] font-bold text-[#F87171] tabular-nums mt-1">
                {formatCurrency(invResult.bearFinalValue, invCurrency)}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#121821] border border-[#273244]">
              <div className="text-[11px] font-bold text-[#94A3B8]">Base Projection</div>
              <div className="font-mono text-[18px] font-bold text-[#22D3EE] tabular-nums mt-1">
                {formatCurrency(invResult.baseFinalValue, invCurrency)}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#121821] border border-[#273244]">
              <div className="text-[11px] font-bold text-[#94A3B8]">Bull (+3%/yr)</div>
              <div className="font-mono text-[18px] font-bold text-[#34D399] tabular-nums mt-1">
                {formatCurrency(invResult.bullFinalValue, invCurrency)}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#121821] border border-[#273244]">
              <div className="text-[11px] font-bold text-[#94A3B8]">Real Base (Inflation-Adj)</div>
              <div className="font-mono text-[18px] font-bold text-[#F59E0B] tabular-nums mt-1">
                {formatCurrency(invResult.realBaseFinalValue, invCurrency)}
              </div>
            </div>
          </div>

          <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-3">
            <h3 className="font-title text-[16px] font-bold text-[#F1F5F9]">
              Yearly Scenario Schedule
            </h3>
            <InvestmentGrowthSvg
              rows={invResult.yearlySchedule}
              currency={invCurrency}
            />
            <div className="overflow-x-auto rounded-xl border border-[#273244]">
              <table className="w-full text-left font-mono text-[12px] border-collapse">
                <thead className="bg-[#171F2B] text-[#94A3B8]">
                  <tr>
                    <th className="py-2.5 px-3">Year</th>
                    <th className="py-2.5 px-3 text-right">Invested</th>
                    <th className="py-2.5 px-3 text-right">Bear</th>
                    <th className="py-2.5 px-3 text-right">Base</th>
                    <th className="py-2.5 px-3 text-right">Bull</th>
                    <th className="py-2.5 px-3 text-right">Real Base</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#273244]/50">
                  {invResult.yearlySchedule.map((row) => (
                    <tr key={row.year} className="text-[#CBD5E1]">
                      <td className="py-2 px-3 font-bold text-[#F1F5F9]">Yr {row.year}</td>
                      <td className="py-2 px-3 text-right tabular-nums">
                        {formatCurrency(row.invested, invCurrency)}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums text-[#F87171]">
                        {formatCurrency(row.bearValue, invCurrency)}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums text-[#22D3EE]">
                        {formatCurrency(row.baseValue, invCurrency)}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums text-[#34D399]">
                        {formatCurrency(row.bullValue, invCurrency)}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums text-[#F59E0B]">
                        {formatCurrency(row.realBaseValue, invCurrency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[12px] text-[#94A3B8]">{invResult.disclaimer}</p>
          </section>
        </div>
      )}
    </WorkspaceShell>
  );
}

export default function SimulateLabPage() {
  return (
    <Suspense
      fallback={
        <WorkspaceShell maxWidthClass="max-w-[1440px] mx-auto">
          <div className="p-8 rounded-2xl bg-[#121821] border border-[#273244] text-[#94A3B8]">
            Loading Simulate Lab…
          </div>
        </WorkspaceShell>
      }
    >
      <SimulateLabContent />
    </Suspense>
  );
}
