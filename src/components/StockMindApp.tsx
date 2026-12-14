"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  ChevronDown,
  Database,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { AnalysisDeck, type DeckTab } from "@/components/AnalysisDeck";
import { BrandLogo } from "@/components/BrandLogo";
import { StockChart } from "@/components/StockChart";
import {
  formatCompactNumber,
  formatCurrency,
  formatSignedCurrency,
  formatSignedPct,
} from "@/lib/format";
import { computePortfolioMetrics } from "@/lib/portfolio";
import type {
  PortfolioHolding,
  ProviderMode,
  ProviderStatus,
  SearchResultItem,
  StockDetailPayload,
  StockMindAnalysis,
  Timeframe,
} from "@/types/stock";

interface StockMindAppProps {
  initialData: StockDetailPayload;
  initialProviderStatus: ProviderStatus;
}

const DEFAULT_WATCHLIST = ["NVDA", "AAPL", "MSFT", "GOOGL", "AMZN", "TSLA", "SPY"];
const WATCHLIST_KEY = "stock_mind_watchlist_v1";
const PORTFOLIO_KEY = "stock_mind_portfolio_v1";

const DEFAULT_HOLDINGS: PortfolioHolding[] = [
  {
    symbol: "NVDA",
    name: "NVIDIA Corporation",
    sector: "Technology",
    shares: 15,
    avgCost: 118.5,
    addedAt: "2026-06-01T00:00:00.000Z",
  },
  {
    symbol: "AAPL",
    name: "Apple Inc.",
    sector: "Technology",
    shares: 10,
    avgCost: 212.0,
    addedAt: "2026-07-15T00:00:00.000Z",
  },
  {
    symbol: "SPY",
    name: "SPDR S&P 500 ETF Trust",
    sector: "Index ETF",
    shares: 5,
    avgCost: 562.0,
    addedAt: "2026-08-10T00:00:00.000Z",
  },
];

export function StockMindApp({
  initialData,
  initialProviderStatus,
}: StockMindAppProps) {
  const [data, setData] = useState<StockDetailPayload>(initialData);
  const [analysis, setAnalysis] = useState<StockMindAnalysis>(initialData.analysis);
  const [timeframe, setTimeframe] = useState<Timeframe>("3M");
  const [providerMode, setProviderMode] = useState<ProviderMode>("auto");
  const [providerStatus] = useState<ProviderStatus>(initialProviderStatus);
  const [loading, setLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DeckTab>("overview");
  const [showProvidersPanel, setShowProvidersPanel] = useState(false);

  // Search state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  // Watchlist & Portfolio state
  const [watchlist, setWatchlist] = useState<string[]>(DEFAULT_WATCHLIST);
  const [holdings, setHoldings] = useState<PortfolioHolding[]>(DEFAULT_HOLDINGS);
  const [priceBook, setPriceBook] = useState<Record<string, number>>({
    [initialData.quote.symbol]: initialData.quote.price,
  });
  const [changeBook, setChangeBook] = useState<Record<string, number>>({
    [initialData.quote.symbol]: initialData.quote.changePercent,
  });

  // Hydrate watchlist & holdings from localStorage
  useEffect(() => {
    try {
      const savedWatchlist = localStorage.getItem(WATCHLIST_KEY);
      if (savedWatchlist) {
        const parsed = JSON.parse(savedWatchlist) as string[];
        if (Array.isArray(parsed) && parsed.length > 0) setWatchlist(parsed);
      }
      const savedHoldings = localStorage.getItem(PORTFOLIO_KEY);
      if (savedHoldings) {
        const parsed = JSON.parse(savedHoldings) as PortfolioHolding[];
        if (Array.isArray(parsed)) setHoldings(parsed);
      }
    } catch {
      // ignore localStorage errors
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(WATCHLIST_KEY, JSON.stringify(watchlist));
    } catch {
      // ignore
    }
  }, [watchlist]);

  useEffect(() => {
    try {
      localStorage.setItem(PORTFOLIO_KEY, JSON.stringify(holdings));
    } catch {
      // ignore
    }
  }, [holdings]);

  // Keyboard shortcut `/` to focus search and outside-click dismissal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "Escape") {
        setSearchOpen(false);
        setShowProvidersPanel(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, []);

  useEffect(() => {
    if (!statusNotice) return;
    const timer = setTimeout(() => setStatusNotice(null), 2600);
    return () => clearTimeout(timer);
  }, [statusNotice]);

  const fetchStock = useCallback(
    async (symbol: string, tf: Timeframe, mode: ProviderMode) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch(
          `/api/stocks/${encodeURIComponent(symbol)}?timeframe=${tf}&mode=${mode}`
        );
        if (!res.ok) {
          throw new Error(`Could not load ${symbol} (HTTP ${res.status}).`);
        }
        const payload = (await res.json()) as StockDetailPayload;
        setData(payload);
        setAnalysis(payload.analysis);
        setPriceBook((prev) => ({
          ...prev,
          [payload.quote.symbol]: payload.quote.price,
        }));
        setChangeBook((prev) => ({
          ...prev,
          [payload.quote.symbol]: payload.quote.changePercent,
        }));
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : `Unable to load ${symbol}. Switch to Simulated mode or retry.`;
        setErrorMsg(msg);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Background refresh watchlist prices once on mount
  useEffect(() => {
    let cancelled = false;
    const loadWatchlistQuotes = async () => {
      const symbols = Array.from(
        new Set([...watchlist, ...holdings.map((h) => h.symbol)])
      ).filter((s) => s !== initialData.quote.symbol);

      await Promise.all(
        symbols.slice(0, 10).map(async (sym) => {
          try {
            const res = await fetch(
              `/api/stocks/${encodeURIComponent(sym)}?timeframe=1M&mode=${providerMode}`
            );
            if (!res.ok || cancelled) return;
            const payload = (await res.json()) as StockDetailPayload;
            if (cancelled) return;
            setPriceBook((prev) => ({
              ...prev,
              [payload.quote.symbol]: payload.quote.price,
            }));
            setChangeBook((prev) => ({
              ...prev,
              [payload.quote.symbol]: payload.quote.changePercent,
            }));
          } catch {
            // ignore background quote error
          }
        })
      );
    };
    loadWatchlistQuotes();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/stocks/search?q=${encodeURIComponent(searchQuery)}&mode=${providerMode}`
        );
        if (!res.ok) return;
        const json = (await res.json()) as { results: SearchResultItem[] };
        setSearchResults(json.results ?? []);
      } catch {
        // ignore
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery, providerMode]);

  const handleSelectSymbol = (symbol: string) => {
    setSearchOpen(false);
    setSearchQuery("");
    fetchStock(symbol, timeframe, providerMode);
  };

  const handleTimeframeChange = (tf: Timeframe) => {
    setTimeframe(tf);
    fetchStock(data.quote.symbol, tf, providerMode);
  };

  const handleModeToggle = () => {
    const nextMode: ProviderMode =
      providerMode === "auto" ? "simulated" : "auto";
    setProviderMode(nextMode);
    fetchStock(data.quote.symbol, timeframe, nextMode);
  };

  const handleRefreshAi = async () => {
    setAiLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/ai/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quote: data.quote,
          fundamentals: data.fundamentals,
          technicalSummary: data.technicalSummary,
          sentimentSummary: data.sentimentSummary,
          fundamentalScorecard: data.fundamentalScorecard,
        }),
      });
      if (!res.ok) {
        throw new Error(`AI synthesis request failed (HTTP ${res.status}).`);
      }
      const updated = (await res.json()) as StockMindAnalysis;
      setAnalysis(updated);
      setStatusNotice(`Updated Lucid Trade AI synthesis for ${data.quote.symbol}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Unable to refresh AI synthesis right now."
      );
    } finally {
      setAiLoading(false);
    }
  };

  const isWatchlisted = watchlist.includes(data.quote.symbol);
  const toggleWatchlist = () => {
    const removing = watchlist.includes(data.quote.symbol);
    setWatchlist((prev) =>
      removing
        ? prev.filter((s) => s !== data.quote.symbol)
        : [data.quote.symbol, ...prev]
    );
    setStatusNotice(
      removing
        ? `Removed ${data.quote.symbol} from watchlist.`
        : `Added ${data.quote.symbol} to watchlist.`
    );
  };

  const handleAddHolding = (holding: PortfolioHolding) => {
    setHoldings((prev) => {
      const existing = prev.find((h) => h.symbol === holding.symbol);
      if (existing) {
        const totalShares = existing.shares + holding.shares;
        const weightedCost =
          (existing.shares * existing.avgCost + holding.shares * holding.avgCost) /
          totalShares;
        return prev.map((h) =>
          h.symbol === holding.symbol
            ? {
              ...h,
              shares: Math.round(totalShares * 10000) / 10000,
              avgCost: Math.round(weightedCost * 100) / 100,
            }
            : h
        );
      }
      return [...prev, holding];
    });
    setStatusNotice(`Tracked ${holding.shares} shares of ${holding.symbol}.`);
  };

  const handleRemoveHolding = (symbol: string) => {
    setHoldings((prev) => prev.filter((h) => h.symbol !== symbol));
    setStatusNotice(`Removed ${symbol} from tracked positions.`);
  };

  const portfolioMetrics = useMemo(
    () => computePortfolioMetrics(holdings, priceBook),
    [holdings, priceBook]
  );

  const isPositive = data.quote.change >= 0;

  const sourceBadgeLabel =
    data.source === "yahoo"
      ? "Yahoo Finance Live"
      : data.source === "alphavantage"
        ? "Alpha Vantage"
        : data.source === "finnhub"
          ? "Finnhub Live"
          : "Simulated Fallback";

  return (
    <div className="min-h-screen bg-[#080c14] text-slate-200">
      {/* Top Navigation & Search Header */}
        <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#080c14]/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-3 px-4 py-3">
            {/* Brand */}
            <div className="flex items-center gap-3">
                <BrandLogo
                  size="md"
                  subtitle="Equity research, technicals, and sentiment"
                />
                <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300 ring-1 ring-emerald-500/30">
                  Analytics Only
                </span>
              </div>

              {/* Command Search */}
                  <div ref={searchContainerRef} className="relative w-full max-w-md">
                    <div className="flex items-center rounded-lg border border-slate-800 bg-[#0f1624] px-3 py-1.5 focus-within:border-sky-500/70 focus-within:ring-1 focus-within:ring-sky-500/40">
                      <Search className="h-4 w-4 text-slate-400" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        role="combobox"
                        aria-expanded={searchOpen}
                        aria-controls="ticker-search-listbox"
                        aria-label="Search stock ticker or company"
                        value={searchQuery}
                        onFocus={() => setSearchOpen(true)}
                        onChange={(e) => {
                          setSearchQuery(e.target.value);
                          setSearchOpen(true);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && searchQuery.trim()) {
                            const top = searchResults[0]?.symbol ?? searchQuery.trim();
                            handleSelectSymbol(top);
                          }
                        }}
                        placeholder="Search ticker or company (e.g. NVDA, AAPL, JPM)..."
                        className="w-full bg-transparent px-2.5 text-sm text-slate-100 placeholder-slate-500 outline-none"
                      />
                      <kbd className="hidden rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400 sm:inline">
                        /
                      </kbd>
                    </div>

                                {searchOpen && (
                                  <div
                                    id="ticker-search-listbox"
                                    role="listbox"
                                    className="absolute left-0 right-0 top-full z-40 mt-1.5 max-h-80 overflow-y-auto rounded-xl border border-slate-800 bg-[#0f1624] p-1.5 shadow-xl"
                                  >
                                    {searchResults.length > 0 ? (
                                      searchResults.map((item) => (
                    <button
                      key={item.symbol}
                      type="button"
                      role="option"
                      aria-selected={item.symbol === data.quote.symbol}
                      onClick={() => handleSelectSymbol(item.symbol)}
                      className="flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-left transition hover:bg-slate-800/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono-num text-sm font-bold text-sky-300">
                            {item.symbol}
                          </span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                            {item.type}
                          </span>
                        </div>
                        <div className="text-xs text-slate-400">{item.name}</div>
                      </div>
                                <div className="text-right text-[11px] text-slate-400">
                                  <div>{item.exchange}</div>
                                  <div>{item.sector}</div>
                                </div>
                              </button>
                              ))
                              ) : (
                              <div className="px-3 py-2.5 text-xs text-slate-400">
                                No curated matches. Press{" "}
                                <span className="font-semibold text-sky-300">Enter</span> to
                                inspect{" "}
                                <span className="font-mono-num font-semibold text-slate-200">
                                  {searchQuery.trim().toUpperCase() || "a ticker"}
                                </span>
                                .
                              </div>
                )}
                            </div>
            )}
                          </div>

          {/* Data Source Controls */ }
                          < div className = "flex items-center gap-2" >
            <button
              type="button"
              disabled={loading}
              onClick={handleModeToggle}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0f1624] px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-700 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-60"
              title="Toggle between Auto (Live + Fallback) and Simulated Offline mode"
            >
              <Database className="h-3.5 w-3.5 text-sky-400" />
              <span>{providerMode === "auto" ? "Auto: Live+Fallback" : "Simulated Only"}</span>
            </button>

            <button
              type="button"
              aria-expanded={showProvidersPanel}
              aria-controls="providers-drawer"
              onClick={() => setShowProvidersPanel((v) => !v)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ring-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                data.source === "simulated"
                  ? "bg-amber-500/10 text-amber-300 ring-amber-500/30 hover:bg-amber-500/15"
                  : "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30 hover:bg-emerald-500/15"
              }`}
              title={data.sourceNote}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  data.source === "simulated" ? "bg-amber-400" : "bg-emerald-400"
                }`}
              />
              {sourceBadgeLabel}
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-150 ${
                  showProvidersPanel ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>
        </div>

                  {/* Inline Collapsible Providers Status Panel */}
                  {showProvidersPanel && (
                    <div
                      id="providers-drawer"
                      className="border-t border-slate-800/90 bg-[#0b101b]"
                    >
                      <div className="mx-auto max-w-[1480px] px-4 py-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                            <Server className="h-4 w-4 text-sky-400" />
                            Market Data &amp; AI Providers (Server-Side)
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowProvidersPanel(false)}
                            aria-label="Close providers panel"
                            className="cursor-pointer rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                          {[
                            {
                              name: "Yahoo Finance",
                              ready: providerStatus.yahooFinance,
                              env: "Built-in feed",
                            },
                            {
                              name: "Alpha Vantage",
                              ready: providerStatus.alphaVantageConfigured,
                              env: "ALPHA_VANTAGE_API_KEY",
                            },
                            {
                              name: "Finnhub Quotes",
                              ready: providerStatus.finnhubConfigured,
                              env: "FINNHUB_API_KEY",
                            },
                            {
                              name: "Gemini AI Brief",
                              ready: providerStatus.geminiConfigured,
                              env: "GEMINI_API_KEY",
                            },
                            {
                              name: "OpenAI Brief",
                              ready: providerStatus.openaiConfigured,
                              env: "OPENAI_API_KEY",
                            },
                          ].map((p) => (
                            <div
                              key={p.name}
                              className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0f1624] px-3 py-2 text-xs"
                            >
                              <div className="min-w-0 pr-2">
                                <div className="truncate font-medium text-slate-200">
                                  {p.name}
                                </div>
                                <div className="font-mono-num truncate text-[10px] text-slate-400">
                                  {p.env}
                                </div>
                              </div>
                              <span
                                className={`inline-flex shrink-0 items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium ${p.ready
                                    ? "bg-emerald-500/15 text-emerald-300"
                                    : "bg-slate-800 text-slate-400"
                                  }`}
                              >
                                {p.ready ? (
                                  <>
                                    <CheckCircle2 className="h-3 w-3" /> Active
                                  </>
                                ) : (
                                  "Optional"
                                )}
                              </span>
                            </div>
                          ))}
                        </div>

                        <div className="mt-2.5 flex items-center gap-2 text-[11px] text-slate-400">
                          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                          Keys stay server-side in <code className="text-sky-300">.env.local</code>.
                          Lucid Trade AI executes zero real-money trades.
                        </div>
                      </div>
                    </div>
                  )}
                </header>

                {/* Main Workspace */}
                <div className="mx-auto grid max-w-[1480px] gap-4 px-4 py-4 lg:grid-cols-[260px_1fr]">
                  {/* Left Watchlist & Tracker Rail (Secondary Neutral Surface) */}
                  <aside className="space-y-4">
                      <div className="rounded-xl border border-slate-800/90 bg-[#0b101b] p-3.5">
                        <div className="mb-3 flex items-center justify-between">
                          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                            Watchlist
                          </h2>
                            <span className="font-mono-num text-[11px] text-slate-400">
                              {watchlist.length} tickers
                            </span>
                        </div>

                        <div className="space-y-1.5">
                          {watchlist.map((sym) => {
                            const active = sym === data.quote.symbol;
                            const px = priceBook[sym];
                            const chg = changeBook[sym];
                            return (
                              <button
                                key={sym}
                                type="button"
                                disabled={loading}
                                onClick={() => handleSelectSymbol(sym)}
                                className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-60 ${
                                      active
                                        ? "bg-sky-500/15 ring-1 ring-sky-500/40"
                                        : "hover:bg-slate-800/60"
                                    }`}
                  >
                    <div>
                      <div className="font-mono-num text-sm font-semibold text-slate-100">
                        {sym}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {active ? data.technicalSummary.overallBias : "Select to inspect"}
                      </div>
                    </div>
                    <div className="font-mono-num text-right">
                      <div className="text-xs font-medium text-slate-200">
                        {px !== undefined ? formatCurrency(px) : "—"}
                      </div>
                      {chg !== undefined && (
                        <div
                          className={`text-[11px] ${
                            chg >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {formatSignedPct(chg)}
                        </div>
                      )}
                      </div>
                    </button>
                    );
              })}
                </div>
              </div>

              {/* Quick Portfolio Snapshot Card */}
                <div className="rounded-xl border border-slate-800/90 bg-[#0b101b] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Research Portfolio
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab("portfolio")}
                      className="cursor-pointer rounded text-[11px] font-medium text-sky-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                    >
                      Manage
                    </button>
                  </div>
                  <div className="font-mono-num mt-2 text-xl font-bold text-slate-100">
                    {formatCurrency(portfolioMetrics.totalValue)}
                  </div>
                  <div
                    className={`font-mono-num mt-0.5 text-xs font-medium ${portfolioMetrics.totalPnl >= 0
                        ? "text-emerald-400"
                        : "text-rose-400"
                      }`}
                  >
                    {formatSignedCurrency(portfolioMetrics.totalPnl)} (
                    {formatSignedPct(portfolioMetrics.totalPnlPct)})
                  </div>
                    <p className="mt-2 text-[11px] text-slate-400">
                      Local simulation ledger only.
                    </p>
                </div>
              </aside>

              {/* Main Analysis Column */}
              <main className="min-w-0 space-y-4">
                {/* Recoverable Error Banner */}
                {errorMsg && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-950/30 px-4 py-2.5 text-xs text-rose-200"
                  >
                    <div className="flex items-center gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                      <span>{errorMsg}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          fetchStock(data.quote.symbol, timeframe, providerMode)
                        }
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-rose-500/20 px-2.5 py-1 font-medium text-rose-200 ring-1 ring-rose-500/40 hover:bg-rose-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Retry
                      </button>
                      <button
                        type="button"
                        onClick={() => setErrorMsg(null)}
                        aria-label="Dismiss error"
                        className="cursor-pointer rounded p-1 text-rose-300 hover:bg-rose-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Action Confirmation Toast */}
                {statusNotice && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="flex items-center justify-between rounded-xl border border-sky-500/30 bg-sky-950/30 px-4 py-2 text-xs text-sky-200"
                  >
                    <span className="flex items-center gap-2">
                      <CheckCircle2 className="h-3.5 w-3.5 text-sky-400" />
                      {statusNotice}
                    </span>
                    <button
                      type="button"
                      onClick={() => setStatusNotice(null)}
                      aria-label="Dismiss status notice"
                      className="cursor-pointer rounded p-0.5 text-sky-300 hover:bg-sky-500/20"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {/* Quote Hero Banner */}
                  <section className="rounded-xl border border-slate-800/90 bg-[#0f1624] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h1 className="text-2xl font-bold tracking-tight text-white">
                            {data.quote.symbol}
                          </h1>
                          <span className="text-base font-medium text-slate-300">
                            {data.quote.name}
                          </span>
                            <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                              {data.quote.exchange}
                            </span>
                        </div>

                        <div className="mt-2 flex flex-wrap items-baseline gap-3">
                          <span className="font-mono-num text-3xl font-bold text-white">
                            {formatCurrency(data.quote.price)}
                          </span>
                          <span
                            className={`font-mono-num inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-sm font-semibold ${isPositive
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-rose-500/15 text-rose-300"
                              }`}
                          >
                            {isPositive ? (
                              <TrendingUp className="h-4 w-4" />
                            ) : (
                              <TrendingDown className="h-4 w-4" />
                            )}
                            {formatSignedCurrency(data.quote.change)} (
                            {formatSignedPct(data.quote.changePercent)})
                          </span>
                          <span className="text-xs text-slate-400">{data.sourceNote}</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-right">
                          <div className="text-[10px] uppercase tracking-wider text-slate-400">
                            Lucid Trade Score
                          </div>
                          <div className="font-mono-num text-sm font-bold text-sky-300">
                            {analysis.compositeScore}/100 ({analysis.stance})
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={toggleWatchlist}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium ring-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                                isWatchlisted
                                  ? "bg-sky-500/20 text-sky-300 ring-sky-500/40"
                                  : "bg-slate-900 text-slate-300 ring-slate-700 hover:bg-slate-800"
                              }`}
                >
                  {isWatchlisted ? (
                    <>
                      <BookmarkCheck className="h-4 w-4" />
                      Watchlisted
                    </>
                  ) : (
                    <>
                      <Bookmark className="h-4 w-4" />
                      Add to watchlist
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Intraday Bar Strip */}
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-800/80 pt-3 text-xs sm:grid-cols-5">
              <div>
                <span className="text-slate-400">Open</span>
                <div className="font-mono-num font-medium text-slate-200">
                  {formatCurrency(data.quote.open)}
                </div>
              </div>
              <div>
                <span className="text-slate-400">Day Range</span>
                <div className="font-mono-num font-medium text-slate-200">
                  {formatCurrency(data.quote.dayLow)} –{" "}
                  {formatCurrency(data.quote.dayHigh)}
                </div>
              </div>
              <div>
                <span className="text-slate-400">Prev Close</span>
                <div className="font-mono-num font-medium text-slate-200">
                  {formatCurrency(data.quote.previousClose)}
                </div>
              </div>
              <div>
                <span className="text-slate-400">Volume</span>
                <div className="font-mono-num font-medium text-slate-200">
                  {formatCompactNumber(data.quote.volume)}
                </div>
              </div>
              <div>
                <span className="text-slate-400">Technical Signal</span>
                <div className="flex items-center gap-1.5 font-medium text-sky-300">
                  <Activity className="h-3.5 w-3.5" />
                  {data.technicalSummary.overallBias}
                </div>
              </div>
            </div>
          </section>

          {/* Interactive Technical Chart */}
          <StockChart
            symbol={data.quote.symbol}
            bars={data.bars}
            indicators={data.indicators}
            timeframe={timeframe}
            onTimeframeChange={handleTimeframeChange}
            loading={loading}
          />

          {/* Tabbed Analysis & Portfolio Deck */}
          <AnalysisDeck
            data={data}
            analysis={analysis}
            aiLoading={aiLoading}
            onRefreshAi={handleRefreshAi}
            portfolioHoldings={holdings}
            portfolioMetrics={portfolioMetrics}
            onAddHolding={handleAddHolding}
            onRemoveHolding={handleRemoveHolding}
            onSelectSymbol={handleSelectSymbol}
            activeTab={activeTab}
            onTabChange={setActiveTab}
          />
        </main>
      </div>
          </div>
          );
}
