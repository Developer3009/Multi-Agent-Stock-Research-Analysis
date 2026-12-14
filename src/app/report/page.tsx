"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Bookmark,
  BookmarkCheck,
  Copy,
  Download,
  GitCompare,
  Printer,
  RefreshCw,
} from "lucide-react";
import { WorkspaceShell } from "@/components/AppShell";
import {
  AboutAndPeersCard,
  EventsAndSourcesCard,
  FactorScorecardCard,
  FundamentalsGridCard,
  InteractivePriceChart,
  MlForecastCard,
  PerformanceRangeCard,
  QuantConsensusCard,
} from "@/components/GrowwStockPanels";
import { useStockMind } from "@/context/StockMindContext";
import { formatCurrency } from "@/lib/format";
import { buildReportMarkdown } from "@/lib/markdown-report";
import type { StageRunRecord, StockDetailPayload, Timeframe } from "@/types/stock";

function ReportContent() {
  const searchParams = useSearchParams();
  const {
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

  const [data, setData] = useState<StockDetailPayload | null>(null);
  const [stageRuns, setStageRuns] = useState<StageRunRecord[]>([]);
  const [timeframe, setTimeframe] = useState<Timeframe>("1Y");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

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
    // Intentionally load on ticker/jobId change; timeframe switches go through handleTimeframeChange
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticker, jobId, providerMode]);

  const handleTimeframeChange = (tf: Timeframe) => {
    setTimeframe(tf);
    if (data) {
      loadReport(data.quote.symbol, true, tf);
    }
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

  const getMarkdownText = (payload: StockDetailPayload): string =>
    payload.markdown ?? buildReportMarkdown(payload);

  const handleCopyMarkdown = async () => {
    if (!data) return;
    const md = getMarkdownText(data);

    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore clipboard permission fallback
    }
  };

  const handleDownloadMarkdown = () => {
    if (!data) return;
    const md = getMarkdownText(data);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${data.quote.symbol.toLowerCase()}-research-report.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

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
        <div className="p-8 rounded-2xl bg-[#121821] border border-[#273244] text-[#94A3B8]">
          Loading multi-agent research dossier for {ticker}…
        </div>
      ) : data ? (
        <>
          {/* Report Header & Action Bar */}
          <div className="flex flex-wrap items-start justify-between gap-6 pb-6 border-b border-[#273244]">
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[14px] font-medium px-2.5 py-0.5 rounded bg-[#1F2937] text-[#F1F5F9]">
                  {data.quote.symbol}
                </span>
                <span className="font-mono text-[12px] text-[#22D3EE]">
                  {data.quote.exchange} · CIK{" "}
                  {data.fundamentals.cik ?? "EDGAR-MAPPED"}
                </span>
                <span className="font-mono text-[12px] px-2.5 py-0.5 rounded-full bg-[#171F2B] border border-[#273244] text-[#94A3B8]">
                  Price {formatCurrency(data.quote.price)} ({data.source})
                </span>
              </div>
              <h1 className="font-headline text-[28px] md:text-[34px] leading-[42px] text-[#F1F5F9]">
                {data.quote.name} — Multi-Agent Research Report
              </h1>
              <p className="font-body text-[14px] text-[#94A3B8]">
                Generated {data.analysis.generatedAt.slice(0, 16).replace("T", " ")}{" "}
                UTC · {data.sourceNote}
              </p>
            </div>

            <div className="no-print flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toggleSave}
                className={`cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full border font-body text-[14px] font-bold transition-colors ${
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
                <span>{saved ? "Saved to watchlist" : "Save ticker"}</span>
              </button>

              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#121821] text-[#F1F5F9] border border-[#273244] font-body text-[14px] font-bold hover:bg-[#1F2937]"
              >
                <Copy className="w-4 h-4" />
                <span>{copied ? "Copied Markdown" : "Copy Markdown"}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadMarkdown}
                className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#121821] text-[#F1F5F9] border border-[#273244] font-body text-[14px] font-bold hover:bg-[#1F2937]"
              >
                <Download className="w-4 h-4" />
                <span>Download .md</span>
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#121821] text-[#F1F5F9] border border-[#273244] font-body text-[14px] font-bold hover:bg-[#1F2937]"
              >
                <Printer className="w-4 h-4" />
                <span>Print / PDF</span>
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => loadReport(data.quote.symbol, true)}
                className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#121821] text-[#F1F5F9] border border-[#273244] font-body text-[14px] font-bold hover:bg-[#1F2937] disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
                <span>Refresh data</span>
              </button>

              <Link
                href={`/compare?ticker=${encodeURIComponent(data.quote.symbol)}`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#171F2B] text-[#F59E0B] border border-[#273244] font-body text-[14px] font-bold hover:bg-[#1F2937]"
              >
                <GitCompare className="w-4 h-4" />
                <span>Compare peers</span>
              </Link>
            </div>
          </div>

          {/* Groww-Style Interactive Chart & Performance Sliders */}
          <InteractivePriceChart
            data={data}
            timeframe={timeframe}
            onTimeframeChange={handleTimeframeChange}
            loading={loading}
          />

          <PerformanceRangeCard data={data} />

          {/* Executive Overview & Data Quality */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <article className="lg:col-span-8 p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
                  Executive Overview
                </h2>
                <span className="font-mono text-[12px] px-2.5 py-0.5 rounded bg-[#1F2937] text-[#22D3EE]">
                  {data.analysis.engine.toUpperCase()} · {data.analysis.compositeScore}/100
                </span>
              </div>
              <p className="font-body text-[16px] leading-6 text-[#94A3B8] text-pretty">
                {data.analysis.summary}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                <div className="p-3.5 rounded-lg bg-[#171F2B] border border-[#273244]">
                  <div className="font-label text-[12px] font-bold text-[#34D399] mb-1">
                    Bull Drivers
                  </div>
                  <p className="font-body text-[13px] text-[#94A3B8]">
                    {data.analysis.bullCase[0]}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-[#171F2B] border border-[#273244]">
                  <div className="font-label text-[12px] font-bold text-[#F87171] mb-1">
                    Bear Watchouts
                  </div>
                  <p className="font-body text-[13px] text-[#94A3B8]">
                    {data.analysis.bearCase[0]}
                  </p>
                </div>
              </div>
            </article>

            <article className="lg:col-span-4 p-6 rounded-2xl bg-[#171F2B] border border-[#273244] flex flex-col gap-3">
              <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
                Data Quality &amp; Coverage
              </h2>
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-body text-[14px] text-[#94A3B8]">
                    Price Bars (EOD)
                  </span>
                  <span className="font-mono text-[12px] text-[#34D399]">
                    {data.dataQuality?.validBars ?? data.bars.length} VALID
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-body text-[14px] text-[#94A3B8]">
                    Data As Of
                  </span>
                  <span className="font-mono text-[12px] text-[#F1F5F9]">
                    {data.dataQuality?.dataAsOf ?? data.quote.updatedAt.slice(0, 10)}
                    {data.dataQuality?.staleData ? " (CACHED)" : ""}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-body text-[14px] text-[#94A3B8]">
                    SEC XBRL Facts
                  </span>
                  <span
                    className={`font-mono text-[12px] ${
                      data.dataQuality?.secFactsAvailable
                        ? "text-[#34D399]"
                        : "text-[#F59E0B]"
                    }`}
                  >
                    {data.dataQuality?.secFactsAvailable
                      ? `LIVE CIK ${data.fundamentals.cik ?? ""}`
                      : data.fundamentals.historicalPeriod ?? "FALLBACK"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-body text-[14px] text-[#94A3B8]">
                    Fundamental Grade
                  </span>
                  <span className="font-mono text-[12px] text-[#22D3EE]">
                    GRADE {data.fundamentalScorecard.grade} (
                    {data.fundamentalScorecard.score}/100)
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-body text-[14px] text-[#94A3B8]">
                    Source Citations
                  </span>
                  <span className="font-mono text-[12px] text-[#22D3EE]">
                    {data.sourceDocuments?.length ?? data.news.length} VERIFIED
                  </span>
                </div>
                {data.dataQuality?.warnings?.length ? (
                  <p className="font-body text-[12px] text-[#F59E0B] pt-1 border-t border-[#273244]">
                    {data.dataQuality.warnings[0]}
                  </p>
                ) : null}
              </div>
            </article>
          </section>

          {/* Groww + Angel One Fundamentals, Multi-Factor Scorecard, Signal Consensus & ML Scenarios */}
          <FundamentalsGridCard data={data} />

          <FactorScorecardCard data={data} />

          <QuantConsensusCard data={data} />

          <MlForecastCard data={data} />

          {/* Risk & Agent Disagreements + Verified Sources */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <article className="lg:col-span-6 p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
                  Risk &amp; Agent Disagreements
                </h2>
                <span className="font-mono text-[12px] text-[#F59E0B]">
                  SUPERVISOR AUDIT
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-lg bg-[#171F2B] border border-[#273244] flex flex-col gap-1">
                  <span className="font-label text-[12px] font-bold text-[#94A3B8]">
                    Annualized Volatility
                  </span>
                  <span className="font-mono text-[14px] font-medium text-[#F1F5F9] tabular-nums">
                    {data.riskMetrics?.annualizedVolatilityPct !== null &&
                    data.riskMetrics?.annualizedVolatilityPct !== undefined
                      ? `${data.riskMetrics.annualizedVolatilityPct.toFixed(1)}%`
                      : data.fundamentals.annualizedVolatilityPct !== null &&
                          data.fundamentals.annualizedVolatilityPct !== undefined
                        ? `${data.fundamentals.annualizedVolatilityPct.toFixed(1)}%`
                        : "N/A"}
                  </span>
                </div>
                <div className="p-3.5 rounded-lg bg-[#171F2B] border border-[#273244] flex flex-col gap-1">
                  <span className="font-label text-[12px] font-bold text-[#94A3B8]">
                    Max Drawdown ({data.riskMetrics?.windowLabel ?? "Period"})
                  </span>
                  <span className="font-mono text-[14px] font-medium text-[#F87171] tabular-nums">
                    {data.riskMetrics?.maxDrawdownPct !== null &&
                    data.riskMetrics?.maxDrawdownPct !== undefined
                      ? `${data.riskMetrics.maxDrawdownPct.toFixed(1)}%`
                      : data.fundamentals.maxDrawdown1YPct !== null &&
                          data.fundamentals.maxDrawdown1YPct !== undefined
                        ? `${data.fundamentals.maxDrawdown1YPct.toFixed(1)}%`
                        : "N/A"}
                  </span>
                </div>
              </div>
              <div className="p-4 rounded-xl bg-[#2A1E12] border border-[#273244] flex flex-col gap-1">
                <span className="font-label text-[12px] font-bold text-[#F1F5F9]">
                  Supervisor Alignment Note
                </span>
                <p className="font-body text-[14px] text-[#94A3B8] text-pretty">
                  {data.analysis.technicalAlignment}
                </p>
              </div>
            </article>

            <EventsAndSourcesCard data={data} />
          </section>

          <AboutAndPeersCard data={data} />

          {stageRuns.length > 0 && (
            <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
                  Multi-Agent Execution Trace
                </h2>
                <span className="font-mono text-[12px] text-[#22D3EE]">
                  {stageRuns.length} PERSISTED AGENT RUNS
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {stageRuns.map((st) => (
                  <div
                    key={st.id}
                    className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[12px] font-bold text-[#F1F5F9]">
                        {st.agentName}
                      </span>
                      <span
                        className={`font-mono text-[11px] ${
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
                    <p className="font-body text-[13px] text-[#94A3B8] line-clamp-3">
                      {typeof st.outputJson?.summary === "string"
                        ? st.outputJson.summary
                        : typeof st.outputJson?.headline === "string"
                          ? st.outputJson.headline
                          : "Completed structured analysis."}
                    </p>
                    <span className="font-mono text-[11px] text-[#22D3EE]">
                      {st.evidenceIds.length} evidence ID(s) · engine:{" "}
                      {String(st.outputJson?.engine ?? data.analysis.engine)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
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
