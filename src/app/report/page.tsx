"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  Bookmark,
  BookmarkCheck,
  Calculator,
  ChevronDown,
  Copy,
  Download,
  FileJson,
  FileText,
  GitCompare,
  LayoutDashboard,
  Newspaper,
  PanelRightClose,
  PanelRightOpen,
  Printer,
  RefreshCw,
  Search,
} from "lucide-react";
import { WorkspaceShell } from "@/components/AppShell";
import { EvidenceExplorer } from "@/components/EvidenceExplorer";
import { FinancialStatementsSection } from "@/components/FinancialStatementsSection";
import {
  AboutAndPeersCard,
  type DockTab,
  EventsAndSourcesCard,
  FactorScorecardCard,
  FundamentalsGridCard,
  InteractivePriceChart,
  MlForecastCard,
  PerformanceRangeCard,
  QuantConsensusCard,
  TerminalQuickInspectorCard,
  TraderPredictionToolkitCard,
} from "@/components/GrowwStockPanels";
import {
  AnomaliesSection,
  DcfLabSection,
  FinancialHealthSection,
  ScenarioStressSection,
} from "@/components/IntelligenceValuationPanel";
import { LiteracyTooltip } from "@/components/LiteracyTooltip";
import {
  AdvancedIndicatorsSection,
  MacroContextStrip,
  ReverseDcfCard,
  ThreeScenarioPlaybookSection,
  TraderPersonaCard,
} from "@/components/SixPillarTraderPanel";
import { useStockMind } from "@/context/StockMindContext";
import { formatCurrency, formatMarketCap } from "@/lib/format";
import { buildReportMarkdown } from "@/lib/markdown-report";
import type {
  LiveMarketStreamEvent,
  SearchResultItem,
  StageRunRecord,
  StockDetailPayload,
  Timeframe,
} from "@/types/stock";

type ReportTab = "overview" | "valuation" | "signals" | "sources";

const REPORT_TABS: Array<{
  key: ReportTab;
  label: string;
  shortcut: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: "overview", label: "Overview", shortcut: "1", icon: LayoutDashboard },
  { key: "valuation", label: "Valuation", shortcut: "2", icon: Calculator },
  { key: "signals", label: "Signals & Risk", shortcut: "3", icon: Activity },
  { key: "sources", label: "News & Sources", shortcut: "4", icon: Newspaper },
];

const QUICK_PRESETS = [
  { group: "India (NSE/BSE)", items: ["RELIANCE.NS", "TCS.NS", "HDFCBANK.NS", "INFY.NS", "ICICIBANK.NS", "SBIN.NS", "TMPV.NS"] },
  { group: "US Markets", items: ["AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META"] },
];

function isValidReportTab(raw: string | null): raw is ReportTab {
  return (
    raw === "overview" ||
    raw === "valuation" ||
    raw === "signals" ||
    raw === "sources"
  );
}

function buildDefaultTradePlan(payload: StockDetailPayload): {
  symbol: string;
  entry: number;
  stopLoss: number;
  target: number;
} {
  const h30 = payload.mlForecast?.horizons.find((h) => h.horizonDays === 30);
  const h30Base =
    h30 && h30.confidence !== "insufficient"
      ? h30.basePrice
      : payload.technicalSummary.resistanceLevel;
  return {
    symbol: payload.quote.symbol,
    entry: Number(payload.quote.price.toFixed(2)),
    stopLoss: Number(
      Math.max(0.01, payload.technicalSummary.supportLevel).toFixed(2)
    ),
    target: Number(h30Base.toFixed(2)),
  };
}

function ReportContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    watchlist,
    isWatchlisted,
    addToWatchlist,
    removeFromWatchlist,
    providerMode,
    selectedTicker,
    setSelectedTicker,
  } = useStockMind();

  const ticker =
    searchParams.get("ticker")?.trim().toUpperCase() || selectedTicker || "MSFT";
  const jobId = searchParams.get("jobId")?.trim() || null;
  const tabParam = searchParams.get("tab");

  const [activeTab, setActiveTab] = useState<ReportTab>(
    isValidReportTab(tabParam) ? tabParam : "overview"
  );

  // Sync tab when URL changes externally
  useEffect(() => {
    if (isValidReportTab(tabParam)) {
      setActiveTab(tabParam);
    }
  }, [tabParam]);

  const switchTab = useCallback(
    (next: ReportTab) => {
      setActiveTab(next);
      const params = new URLSearchParams(searchParams.toString());
      params.set("ticker", ticker);
      if (jobId) params.set("jobId", jobId);
      params.set("tab", next);
      router.replace(`/report?${params.toString()}`, { scroll: false });
    },
    [jobId, router, searchParams, ticker]
  );

  // Keyboard shortcuts 1–4 switch tabs when not typing inside an input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      ) {
        return;
      }
      const match = REPORT_TABS.find((t) => t.shortcut === e.key);
      if (match) {
        switchTab(match.key);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [switchTab]);

  // Quick search & Export dropdown state
  const [quickQuery, setQuickQuery] = useState("");
  const [quickSearch, setQuickSearch] = useState<{
    key: string;
    results: SearchResultItem[];
  }>({ key: "", results: [] });
  const [quickOpen, setQuickOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const quickRef = useRef<HTMLDivElement | null>(null);
  const exportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (quickRef.current && !quickRef.current.contains(e.target as Node)) {
        setQuickOpen(false);
      }
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setQuickOpen(false);
        setExportOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onEsc);
    };
  }, []);

  const [dockVisible, setDockVisible] = useState(true);
  const [dockTab, setDockTab] = useState<DockTab>("signals");
  const [liveEnabled, setLiveEnabled] = useState(false);
  const [liveStatus, setLiveStatus] = useState<
    "off" | "connecting" | "streaming" | "reconnecting"
  >("off");
  const [liveEvent, setLiveEvent] = useState<LiveMarketStreamEvent | null>(null);
  const [tradePlan, setTradePlan] = useState<
    | { symbol: string; entry: number; stopLoss: number; target: number }
    | undefined
  >(undefined);

  const [data, setData] = useState<StockDetailPayload | null>(null);
  const [stageRuns, setStageRuns] = useState<StageRunRecord[]>([]);
  const [timeframe, setTimeframe] = useState<Timeframe>("1Y");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const currentQuickKey = `${providerMode}:${quickQuery.trim()}`;
  const quickResults =
    quickSearch.key === currentQuickKey ? quickSearch.results : [];

  useEffect(() => {
    const q = quickQuery.trim();
    const requestKey = `${providerMode}:${q}`;
    setQuickSearch({ key: "", results: [] });
    if (!q) return;

    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(() => {
      fetch(`/api/v1/search?q=${encodeURIComponent(q)}&mode=${providerMode}`, {
        signal: controller.signal,
      })
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((json: { results?: SearchResultItem[] }) => {
          if (!active) return;
          setQuickSearch({ key: requestKey, results: json.results ?? [] });
        })
        .catch(() => {
          if (!active) return;
          setQuickSearch({ key: requestKey, results: [] });
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [quickQuery, providerMode]);

  const loadReport = useCallback(
    async (sym: string, forceRefresh = false, nextTf?: Timeframe) => {
      const targetTf = nextTf ?? timeframe;
      setLoading(true);
      setErrorMsg(null);
      try {
        if (jobId && !forceRefresh && !nextTf) {
          const savedRes = await fetch(
            `/api/v1/reports/${encodeURIComponent(jobId)}`
          );
          if (savedRes.ok) {
            const savedJson = (await savedRes.json()) as {
              job?: { timeframe?: Timeframe };
              report?: StockDetailPayload | null;
              stageRuns?: StageRunRecord[];
            };
            if (savedJson.report) {
              setData(savedJson.report);
              setTradePlan(buildDefaultTradePlan(savedJson.report));
              setStageRuns(savedJson.stageRuns ?? []);
              if (savedJson.job?.timeframe) {
                setTimeframe(savedJson.job.timeframe);
              }
              setSelectedTicker(savedJson.report.quote.symbol);
              return;
            }
          }
        }

        const res = await fetch(
          `/api/stocks/${encodeURIComponent(sym)}?timeframe=${targetTf}&mode=${providerMode}`
        );
        if (!res.ok) {
          throw new Error(`Could not load report for ${sym} (HTTP ${res.status}).`);
        }
        const payload = (await res.json()) as StockDetailPayload;
        setData(payload);
        setTradePlan(buildDefaultTradePlan(payload));
        if (forceRefresh || nextTf) {
          setStageRuns([]);
        }
        setSelectedTicker(payload.quote.symbol);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to load research report."
        );
      } finally {
        setLoading(false);
      }
    },
    [jobId, providerMode, setSelectedTicker, timeframe]
  );

  useEffect(() => {
    loadReport(ticker);
    // Intentionally load on ticker/jobId/provider change; timeframe changes use handleTimeframeChange
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticker, jobId, providerMode]);

  const handleTimeframeChange = (tf: Timeframe) => {
    setTimeframe(tf);
    if (data) {
      loadReport(data.quote.symbol, true, tf);
    }
  };

  const activeLiveSymbol = data?.quote.symbol ?? null;

  useEffect(() => {
    if (!liveEnabled || !activeLiveSymbol) {
      setLiveStatus("off");
      return;
    }

    setLiveStatus("connecting");
    const streamUrl = `/api/v1/stocks/${encodeURIComponent(
      activeLiveSymbol
    )}/stream?mode=${providerMode}`;
    const es = new EventSource(streamUrl);

    es.addEventListener("tick", (evt) => {
      try {
        const parsed = JSON.parse(
          (evt as MessageEvent).data
        ) as LiveMarketStreamEvent;
        setLiveEvent(parsed);
        setLiveStatus("streaming");
      } catch {
        // ignore malformed frame
      }
    });

    es.onerror = () => {
      setLiveStatus((prev) => (prev === "off" ? "off" : "reconnecting"));
    };

    return () => {
      es.close();
    };
  }, [activeLiveSymbol, liveEnabled, providerMode]);

  const handleToggleLive = () => {
    setLiveEnabled((prev) => {
      const next = !prev;
      if (next && timeframe !== "1D") {
        handleTimeframeChange("1D");
      }
      if (!next) {
        setLiveStatus("off");
        setLiveEvent(null);
      }
      return next;
    });
  };

  const saved = data ? isWatchlisted(data.quote.symbol) : false;
  const toggleSave = () => {
    if (!data) return;
    if (saved) {
      removeFromWatchlist(data.quote.symbol);
    } else {
      addToWatchlist({
        symbol: data.quote.symbol,
        name: data.quote.name,
        exchange: data.quote.exchange,
      });
    }
  };

  const navigateToTicker = (sym: string) => {
    setQuickOpen(false);
    setQuickQuery("");
    const params = new URLSearchParams();
    params.set("ticker", sym);
    if (activeTab !== "overview") params.set("tab", activeTab);
    router.push(`/report?${params.toString()}`);
  };

  const getMarkdownText = (payload: StockDetailPayload): string =>
    payload.markdown ?? buildReportMarkdown(payload);

  const handleCopyMarkdown = async () => {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(getMarkdownText(data));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard permission fallback
    }
    setExportOpen(false);
  };

  const handleDownloadMarkdown = () => {
    if (!data) return;
    const blob = new Blob([getMarkdownText(data)], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${data.quote.symbol.toLowerCase()}-research-report.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setExportOpen(false);
  };

  const displayPrice = liveEvent?.tick.price ?? data?.quote.price ?? 0;
  const displayChange = liveEvent?.tick.change ?? data?.quote.change ?? 0;
  const displayChangePct =
    liveEvent?.tick.changePercent ?? data?.quote.changePercent ?? 0;
  const positiveDay = displayChangePct >= 0;

  return (
    <WorkspaceShell>
      {errorMsg && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-[#450A0A] border border-[#F87171]/30 text-[#FCA5A5] flex items-center justify-between gap-4"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => loadReport(ticker)}
            className="cursor-pointer px-4 py-1.5 rounded-full bg-[#121821] text-[#FCA5A5] font-bold text-[13px]"
          >
            Retry
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="p-8 rounded-2xl bg-[#121821] border border-[#273244] text-[#94A3B8] flex items-center gap-3">
          <RefreshCw className="w-4 h-4 animate-spin text-[#22D3EE]" />
          <span>Loading multi-agent research dossier for {ticker}…</span>
        </div>
      ) : data ? (
        <div className="flex flex-col gap-7 max-w-[1440px] mx-auto w-full">
          {/* Calm Simulated Notice Banner */}
          {(data.source === "simulated" || data.dataQuality?.staleData) && (
            <div
              role="status"
              className="px-4 py-3 rounded-xl bg-[#451A03]/70 border border-[#F59E0B]/40 text-[#FDE68A] flex flex-wrap items-center justify-between gap-2 font-body text-[12.5px]"
            >
              <span>
                <strong className="font-bold text-[#FBBF24]">
                  Simulated / fallback dataset:
                </strong>{" "}
                Live exchange feeds were unavailable or Simulated mode is active. Verify quotes independently.
              </span>
              <span className="font-mono text-[10.5px] font-bold uppercase tracking-[0.4px] text-[#FBBF24]">
                Educational Only
              </span>
            </div>
          )}

          {/* Editorial Hero Quote Header */}
          <header className="flex flex-wrap items-end justify-between gap-6 pb-5 border-b border-[#273244]">
            <div className="flex flex-col gap-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[12px] font-bold px-2.5 py-0.5 rounded-md bg-[#1F2937] text-[#F1F5F9]">
                  {data.quote.symbol}
                </span>
                <span className="font-mono text-[11.5px] text-[#94A3B8]">
                  {data.quote.exchange} ·{" "}
                  {data.quote.currency === "INR" ? "INR (₹)" : data.quote.currency} ·{" "}
                  {data.source.toUpperCase()}
                </span>
                {liveStatus === "streaming" && (
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-[#064E3B] text-[#34D399]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#34D399] animate-pulse" />
                    LIVE
                  </span>
                )}
              </div>

              <h1 className="font-headline text-[28px] sm:text-[34px] leading-[1.15] text-[#F1F5F9] tracking-[-0.01em]">
                {data.quote.name}
              </h1>

              <div className="flex flex-wrap items-baseline gap-3 pt-0.5">
                <span className="font-mono text-[28px] sm:text-[32px] font-bold text-[#F1F5F9] tabular-nums leading-none">
                  {formatCurrency(displayPrice, data.quote.currency)}
                </span>
                <span
                  className={`font-mono text-[14px] font-bold tabular-nums ${
                    positiveDay ? "text-[#34D399]" : "text-[#F87171]"
                  }`}
                >
                  {positiveDay ? "+" : ""}
                  {displayChange.toFixed(2)} ({positiveDay ? "+" : ""}
                  {displayChangePct.toFixed(2)}%)
                </span>
                <span className="font-body text-[12.5px] text-[#94A3B8]">
                  MCap {formatMarketCap(data.quote.marketCap, data.quote.currency)} · Updated{" "}
                  {data.analysis.generatedAt.slice(0, 16).replace("T", " ")} UTC
                </span>
              </div>
            </div>

            {/* Clean Consolidated Action Cluster */}
            <div className="no-print flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toggleSave}
                className={`cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full border font-body text-[13.5px] font-bold transition-colors ${
                  saved
                    ? "bg-[#B45309] text-white border-[#D97706]"
                    : "bg-[#121821] text-[#F1F5F9] border-[#273244] hover:bg-[#1F2937]"
                }`}
              >
                {saved ? (
                  <BookmarkCheck className="w-4 h-4" />
                ) : (
                  <Bookmark className="w-4 h-4" />
                )}
                <span>{saved ? "Saved" : "Save"}</span>
              </button>

              <Link
                href={`/compare?ticker=${encodeURIComponent(data.quote.symbol)}`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#121821] text-[#F1F5F9] border border-[#273244] font-body text-[13.5px] font-bold hover:bg-[#1F2937] transition-colors"
              >
                <GitCompare className="w-4 h-4 text-[#F59E0B]" />
                <span>Compare</span>
              </Link>

              <Link
                href={`/lab?ticker=${encodeURIComponent(data.quote.symbol)}&tab=backtest`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#121821] text-[#F1F5F9] border border-[#273244] font-body text-[13.5px] font-bold hover:bg-[#1F2937] transition-colors"
              >
                <Activity className="w-4 h-4 text-[#22D3EE]" />
                <span>Backtest</span>
              </Link>

              {/* Consolidated Export Menu */}
              <div ref={exportRef} className="relative">
                <button
                  type="button"
                  onClick={() => setExportOpen((v) => !v)}
                  aria-expanded={exportOpen}
                  className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#121821] text-[#F1F5F9] border border-[#273244] font-body text-[13.5px] font-bold hover:bg-[#1F2937] transition-colors"
                >
                  <Download className="w-4 h-4 text-[#22D3EE]" />
                  <span>{copied ? "Copied!" : "Export"}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-[#94A3B8]" />
                </button>

                {exportOpen && (
                  <div className="absolute right-0 top-full mt-2 z-50 w-52 rounded-xl bg-[#121821] border border-[#273244] shadow-2xl p-1.5 flex flex-col gap-0.5 lucid-fade-in">
                    {jobId && (
                      <a
                        href={`/api/v1/reports/${encodeURIComponent(jobId)}?format=pdf`}
                        onClick={() => setExportOpen(false)}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-bold text-[#F59E0B] hover:bg-[#171F2B]"
                      >
                        <FileText className="w-4 h-4" />
                        <span>Download PDF Report</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={handleDownloadMarkdown}
                      className="cursor-pointer flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] text-[#F1F5F9] hover:bg-[#171F2B] text-left"
                    >
                      <Download className="w-4 h-4 text-[#22D3EE]" />
                      <span>Download Markdown</span>
                    </button>
                    {jobId && (
                      <a
                        href={`/api/v1/reports/${encodeURIComponent(jobId)}?format=json`}
                        onClick={() => setExportOpen(false)}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] text-[#F1F5F9] hover:bg-[#171F2B]"
                      >
                        <FileJson className="w-4 h-4 text-[#34D399]" />
                        <span>Download JSON</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={handleCopyMarkdown}
                      className="cursor-pointer flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] text-[#F1F5F9] hover:bg-[#171F2B] text-left"
                    >
                      <Copy className="w-4 h-4 text-[#94A3B8]" />
                      <span>Copy Markdown</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setExportOpen(false);
                        window.print();
                      }}
                      className="cursor-pointer flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] text-[#F1F5F9] hover:bg-[#171F2B] text-left"
                    >
                      <Printer className="w-4 h-4 text-[#94A3B8]" />
                      <span>Print / Save as PDF</span>
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() => loadReport(data.quote.symbol, true)}
                aria-label="Refresh market data"
                title="Refresh market data"
                className="cursor-pointer inline-flex items-center justify-center p-2 rounded-full bg-[#121821] text-[#F1F5F9] border border-[#273244] hover:bg-[#1F2937] disabled:opacity-60 transition-colors"
              >
                <RefreshCw
                  className={`w-4 h-4 ${loading ? "animate-spin" : ""}`}
                />
              </button>
            </div>
          </header>

          {/* Calm 4-KPI Executive Strip (One primary number per card) */}
          <section
            aria-label="Key research snapshot"
            className="grid grid-cols-2 lg:grid-cols-4 gap-3.5"
          >
            <div className="p-4 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="font-label text-[11px] font-bold uppercase tracking-[0.5px] text-[#94A3B8]">
                  Composite Score
                </span>
                <LiteracyTooltip topicId="composite_score" align="left" />
              </div>
              <div className="font-mono text-[26px] font-bold text-[#F1F5F9] tabular-nums leading-tight">
                {data.analysis.compositeScore}
                <span className="text-[13px] text-[#94A3B8] font-normal">
                  /100
                </span>
              </div>
              <span className="font-mono text-[11.5px] font-bold text-[#22D3EE]">
                {data.analysis.stance}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="font-label text-[11px] font-bold uppercase tracking-[0.5px] text-[#94A3B8]">
                  Fundamental Grade
                </span>
                <LiteracyTooltip topicId="pe_ratio" />
              </div>
              <div className="font-mono text-[26px] font-bold text-[#34D399] tabular-nums leading-tight">
                Grade {data.fundamentalScorecard.grade}
              </div>
              <span className="font-mono text-[11.5px] text-[#94A3B8]">
                P/E {data.fundamentals.peRatio ?? "N/A"}x · ROE{" "}
                {data.fundamentals.roePct?.toFixed(1) ?? "N/A"}%
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="font-label text-[11px] font-bold uppercase tracking-[0.5px] text-[#94A3B8]">
                  Technical Posture
                </span>
                <LiteracyTooltip topicId="rsi" />
              </div>
              <div className="font-mono text-[22px] font-bold text-[#F1F5F9] leading-tight mt-0.5 truncate">
                {data.technicalSummary.overallBias}
              </div>
              <span className="font-mono text-[11.5px] text-[#94A3B8]">
                RSI-14 {data.technicalSummary.latestRsi?.toFixed(1) ?? "N/A"} · Score{" "}
                {data.technicalSummary.score}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="font-label text-[11px] font-bold uppercase tracking-[0.5px] text-[#94A3B8]">
                  Annualized Risk
                </span>
                <LiteracyTooltip topicId="max_drawdown" align="right" />
              </div>
              <div className="font-mono text-[26px] font-bold text-[#F59E0B] tabular-nums leading-tight">
                {data.riskMetrics?.annualizedVolatilityPct !== null &&
                data.riskMetrics?.annualizedVolatilityPct !== undefined
                  ? `${data.riskMetrics.annualizedVolatilityPct.toFixed(1)}%`
                  : "N/A"}
              </div>
              <span className="font-mono text-[11.5px] text-[#F87171]">
                Max DD{" "}
                {data.riskMetrics?.maxDrawdownPct !== null &&
                data.riskMetrics?.maxDrawdownPct !== undefined
                  ? `${data.riskMetrics.maxDrawdownPct.toFixed(1)}%`
                  : "N/A"}
              </span>
            </div>
          </section>

          {/* Single-Row Sticky Tab & Search Bar */}
          <div className="no-print sticky top-[68px] z-20 -mx-4 sm:-mx-8 lg:-mx-10 px-4 sm:px-8 lg:px-10 bg-[#0B0F14]/85 backdrop-blur-md border-b border-[#273244]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Primary 4 Underline Tabs */}
              <div
                role="tablist"
                aria-label="Report sections"
                className="flex items-center gap-1 overflow-x-auto no-scrollbar"
              >
                {REPORT_TABS.map((t) => {
                  const Icon = t.icon;
                  const active = activeTab === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => switchTab(t.key)}
                      className={`cursor-pointer shrink-0 inline-flex items-center gap-2 px-3.5 py-3 font-body text-[13.5px] font-bold border-b-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] ${
                        active
                          ? "border-[#D97706] text-[#F1F5F9]"
                          : "border-transparent text-[#94A3B8] hover:text-[#F1F5F9]"
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 ${
                          active ? "text-[#F59E0B]" : "text-[#94A3B8]"
                        }`}
                      />
                      <span>{t.label}</span>
                      <span className="hidden lg:inline font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#171F2B] text-[#94A3B8]">
                        {t.shortcut}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Compact Quick Search + Dock Control */}
              <div className="flex items-center gap-2 py-2 shrink-0">
                <div ref={quickRef} className="relative">
                  <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={quickQuery}
                    onFocus={() => setQuickOpen(true)}
                    onChange={(e) => {
                      setQuickQuery(e.target.value);
                      setQuickOpen(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && quickQuery.trim()) {
                        const targetSym =
                          quickResults[0]?.symbol ??
                          quickQuery.trim().toUpperCase();
                        navigateToTicker(targetSym);
                      }
                    }}
                    placeholder="Switch ticker…"
                    aria-label="Quick switch ticker"
                    className="w-40 sm:w-52 pl-8 pr-3 py-1.5 rounded-full bg-[#121821] border border-[#273244] font-mono text-[12px] text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#D97706]"
                  />

                  {quickOpen && (
                    <div className="absolute right-0 top-full mt-2 z-50 w-72 max-h-80 overflow-y-auto rounded-xl border border-[#273244] bg-[#121821] p-2 shadow-2xl lucid-fade-in">
                      {quickQuery.trim() && quickResults.length > 0 ? (
                        quickResults.map((item) => (
                          <button
                            key={item.symbol}
                            type="button"
                            onClick={() => navigateToTicker(item.symbol)}
                            className="w-full cursor-pointer flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-[#171F2B]"
                          >
                            <div className="min-w-0">
                              <div className="font-mono text-[12px] font-bold text-[#F59E0B]">
                                {item.symbol}
                              </div>
                              <div className="font-body text-[11px] text-[#94A3B8] truncate">
                                {item.name}
                              </div>
                            </div>
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#171F2B] text-[#22D3EE] shrink-0">
                              {item.exchange}
                            </span>
                          </button>
                        ))
                      ) : (
                        <div className="flex flex-col gap-2.5 p-1">
                          {watchlist.length > 0 && (
                            <div className="flex flex-col gap-1">
                              <span className="font-mono text-[10px] font-bold text-[#94A3B8] uppercase">
                                Watchlist
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {watchlist.slice(0, 6).map((w) => (
                                  <button
                                    key={w.symbol}
                                    type="button"
                                    onClick={() => navigateToTicker(w.symbol)}
                                    className="cursor-pointer font-mono text-[11px] font-bold px-2 py-1 rounded-md bg-[#171F2B] text-[#F1F5F9] hover:text-[#F59E0B]"
                                  >
                                    {w.symbol}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                          {QUICK_PRESETS.map((g) => (
                            <div key={g.group} className="flex flex-col gap-1">
                              <span className="font-mono text-[10px] font-bold text-[#94A3B8] uppercase">
                                {g.group}
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {g.items.map((sym) => (
                                  <button
                                    key={sym}
                                    type="button"
                                    onClick={() => navigateToTicker(sym)}
                                    className={`cursor-pointer font-mono text-[11px] font-bold px-2 py-1 rounded-md border transition-colors ${
                                      sym === data.quote.symbol
                                        ? "bg-[#B45309] border-[#D97706] text-white"
                                        : "bg-[#171F2B] border-[#273244] text-[#94A3B8] hover:text-[#F1F5F9]"
                                    }`}
                                  >
                                    {sym}
                                  </button>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {activeTab === "overview" && (
                  <button
                    type="button"
                    onClick={() => setDockVisible((v) => !v)}
                    title={dockVisible ? "Hide side inspector" : "Show side inspector"}
                    className={`cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-mono text-[11px] font-bold transition-colors ${
                      dockVisible
                        ? "bg-[#171F2B] border-[#22D3EE]/50 text-[#22D3EE]"
                        : "bg-[#121821] border-[#273244] text-[#94A3B8] hover:text-[#F1F5F9]"
                    }`}
                  >
                    {dockVisible ? (
                      <PanelRightClose className="w-3.5 h-3.5" />
                    ) : (
                      <PanelRightOpen className="w-3.5 h-3.5" />
                    )}
                    <span className="hidden sm:inline">Dock</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* ==============================================================
              TAB 1: OVERVIEW (Calm focus: Chart + Thesis + Macro + Scenarios)
              ============================================================== */}
          {activeTab === "overview" && (
            <div role="tabpanel" className="flex flex-col gap-7 lucid-fade-in">
              <div
                className={`grid grid-cols-1 gap-7 items-start ${
                  dockVisible
                    ? "lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_365px]"
                    : ""
                }`}
              >
                <div className="flex flex-col gap-7 min-w-0">
                  <InteractivePriceChart
                    data={data}
                    timeframe={timeframe}
                    onTimeframeChange={handleTimeframeChange}
                    loading={loading}
                    liveEnabled={liveEnabled}
                    onToggleLive={handleToggleLive}
                    liveEvent={liveEvent}
                    liveStatus={liveStatus}
                  />
                  <PerformanceRangeCard data={data} />
                </div>

                {dockVisible && (
                  <TerminalQuickInspectorCard
                    data={data}
                    saved={saved}
                    onToggleSave={toggleSave}
                    activeTab={dockTab}
                    onTabChange={setDockTab}
                    tradePlan={tradePlan}
                    onTradePlanChange={setTradePlan}
                    liveEvent={liveEvent}
                  />
                )}
              </div>

              <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
                    Executive Research Thesis
                  </h2>
                  <span className="font-mono text-[11px] font-bold px-2.5 py-1 rounded-full bg-[#171F2B] border border-[#273244] text-[#22D3EE]">
                    {data.analysis.engine.toUpperCase()}
                  </span>
                </div>
                <p className="font-body text-[15.5px] leading-[27px] text-[#CBD5E1] max-w-[78ch]">
                  {data.analysis.summary}
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                  <div className="p-4 rounded-xl bg-[#064E3B]/25 border border-[#34D399]/30">
                    <div className="font-label text-[12px] font-bold text-[#34D399] mb-1.5">
                      Key Bull Driver
                    </div>
                    <p className="font-body text-[13.5px] leading-5 text-[#CBD5E1]">
                      {data.analysis.bullCase[0]}
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-[#450A0A]/30 border border-[#F87171]/30">
                    <div className="font-label text-[12px] font-bold text-[#F87171] mb-1.5">
                      Key Bear Watchout
                    </div>
                    <p className="font-body text-[13.5px] leading-5 text-[#CBD5E1]">
                      {data.analysis.bearCase[0]}
                    </p>
                  </div>
                </div>
              </section>

              <MacroContextStrip />

              <ThreeScenarioPlaybookSection data={data} />
            </div>
          )}

          {/* ==============================================================
              TAB 2: VALUATION (Intrinsic value, peers, health, fundamentals)
              ============================================================== */}
          {activeTab === "valuation" && (
            <div role="tabpanel" className="flex flex-col gap-6 lucid-fade-in">
              <FinancialStatementsSection data={data} />
              <ReverseDcfCard data={data} />
              <DcfLabSection data={data} />
              <FinancialHealthSection data={data} />
              <FundamentalsGridCard data={data} />
              <FactorScorecardCard data={data} />
              <AboutAndPeersCard data={data} />
            </div>
          )}

          {/* ==============================================================
              TAB 3: SIGNALS & RISK (Indicators, ML, Anomalies, Stress Test)
              ============================================================== */}
          {activeTab === "signals" && (
            <div role="tabpanel" className="flex flex-col gap-6 lucid-fade-in">
              <TraderPersonaCard data={data} />
              <AdvancedIndicatorsSection data={data} />
              <QuantConsensusCard data={data} />
              <MlForecastCard data={data} />
              <TraderPredictionToolkitCard
                data={data}
                onApplyTradeLevel={(kind, price) => {
                  setDockVisible(true);
                  setDockTab("calculator");
                  setTradePlan((prev) => {
                    const basePlan =
                      prev && prev.symbol === data.quote.symbol
                        ? prev
                        : buildDefaultTradePlan(data);
                    return {
                      symbol: data.quote.symbol,
                      entry: basePlan.entry,
                      stopLoss: kind === "sl" ? price : basePlan.stopLoss,
                      target: kind === "target" ? price : basePlan.target,
                    };
                  });
                  switchTab("overview");
                }}
              />

              <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-title text-[19px] font-bold text-[#F1F5F9]">
                    Risk &amp; Cross-Agent Disagreements
                  </h2>
                  <span className="font-mono text-[11px] font-bold text-[#F59E0B]">
                    {data.coordination
                      ? `CONSENSUS: ${data.coordination.consensusLevel.toUpperCase()}`
                      : "SUPERVISOR AUDIT"}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60">
                    <span className="font-label text-[11.5px] font-bold text-[#94A3B8]">
                      Annualized Volatility
                    </span>
                    <div className="font-mono text-[22px] font-bold text-[#F1F5F9] tabular-nums mt-0.5">
                      {data.riskMetrics?.annualizedVolatilityPct !== null &&
                      data.riskMetrics?.annualizedVolatilityPct !== undefined
                        ? `${data.riskMetrics.annualizedVolatilityPct.toFixed(1)}%`
                        : "N/A"}
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60">
                    <span className="font-label text-[11.5px] font-bold text-[#94A3B8]">
                      Max Drawdown ({data.riskMetrics?.windowLabel ?? "Period"})
                    </span>
                    <div className="font-mono text-[22px] font-bold text-[#F87171] tabular-nums mt-0.5">
                      {data.riskMetrics?.maxDrawdownPct !== null &&
                      data.riskMetrics?.maxDrawdownPct !== undefined
                        ? `${data.riskMetrics.maxDrawdownPct.toFixed(1)}%`
                        : "N/A"}
                    </div>
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-[#2A1E12] border border-[#273244]/60">
                  <p className="font-body text-[13.5px] text-[#CBD5E1]">
                    {data.analysis.technicalAlignment}
                  </p>
                </div>
              </section>

              <AnomaliesSection data={data} />
              <ScenarioStressSection data={data} />
            </div>
          )}

          {/* ==============================================================
              TAB 4: NEWS & SOURCES (Data quality, citations, agent trace)
              ============================================================== */}
          {activeTab === "sources" && (
            <div role="tabpanel" className="flex flex-col gap-6 lucid-fade-in">
              <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
                <h2 className="font-title text-[19px] font-bold text-[#F1F5F9]">
                  Data Quality &amp; Coverage Audit
                </h2>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60">
                    <div className="text-[11px] font-bold uppercase text-[#94A3B8]">
                      Valid OHLCV Bars
                    </div>
                    <div className="font-mono text-[22px] font-bold text-[#34D399] tabular-nums mt-1">
                      {data.dataQuality?.validBars ?? data.bars.length}
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60">
                    <div className="text-[11px] font-bold uppercase text-[#94A3B8]">
                      Data As Of
                    </div>
                    <div className="font-mono text-[16px] font-bold text-[#F1F5F9] mt-2">
                      {data.dataQuality?.dataAsOf ??
                        data.quote.updatedAt.slice(0, 10)}
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60">
                    <div className="text-[11px] font-bold uppercase text-[#94A3B8]">
                      {data.quote.currency === "INR" ? "Exchange" : "SEC XBRL"}
                    </div>
                    <div className="font-mono text-[16px] font-bold text-[#22D3EE] mt-2 truncate">
                      {data.quote.currency === "INR"
                        ? `${data.quote.exchange} · INR`
                        : data.dataQuality?.secFactsAvailable
                          ? `CIK ${data.fundamentals.cik ?? ""}`
                          : "FALLBACK"}
                    </div>
                  </div>
                  <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60">
                    <div className="text-[11px] font-bold uppercase text-[#94A3B8]">
                      Source Citations
                    </div>
                    <div className="font-mono text-[22px] font-bold text-[#F59E0B] tabular-nums mt-1">
                      {data.sourceDocuments?.length ?? data.news.length}
                    </div>
                  </div>
                </div>
                {data.dataQuality?.warnings?.length ? (
                  <p className="font-body text-[12.5px] text-[#F59E0B] pt-2 border-t border-[#273244]">
                    {data.dataQuality.warnings.join(" · ")}
                  </p>
                ) : null}
              </section>

              <EventsAndSourcesCard data={data} />

              <EvidenceExplorer jobId={jobId} data={data} />

              {stageRuns.length > 0 && (
                <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-title text-[19px] font-bold text-[#F1F5F9]">
                      Multi-Agent Execution Trace
                    </h2>
                    <span className="font-mono text-[11.5px] text-[#22D3EE]">
                      {stageRuns.length} PERSISTED RUNS
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {stageRuns.map((st) => (
                      <div
                        key={st.id}
                        className="p-4 rounded-xl bg-[#171F2B] border border-[#273244]/60 flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[12px] font-bold text-[#F1F5F9]">
                            {st.agentName}
                          </span>
                          <span
                            className={`font-mono text-[10.5px] font-bold ${
                              st.status === "COMPLETED"
                                ? "text-[#34D399]"
                                : st.status === "PARTIAL"
                                  ? "text-[#F59E0B]"
                                  : "text-[#94A3B8]"
                            }`}
                          >
                            {st.status}
                          </span>
                        </div>
                        <p className="font-body text-[12.5px] text-[#94A3B8] line-clamp-3">
                          {typeof st.outputJson?.summary === "string"
                            ? st.outputJson.summary
                            : typeof st.outputJson?.headline === "string"
                              ? st.outputJson.headline
                              : "Completed structured analysis."}
                        </p>
                        <span className="font-mono text-[11px] text-[#22D3EE]">
                          {st.evidenceIds.length} citation(s) ·{" "}
                          {String(st.outputJson?.engine ?? data.analysis.engine)}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      ) : null}
    </WorkspaceShell>
  );
}

export default function ResearchReportPage() {
  return (
    <Suspense
      fallback={
        <WorkspaceShell>
          <div className="p-8 rounded-2xl bg-[#121821] border border-[#273244] text-[#94A3B8]">
            Loading Research Report…
          </div>
        </WorkspaceShell>
      }
    >
      <ReportContent />
    </Suspense>
  );
}
