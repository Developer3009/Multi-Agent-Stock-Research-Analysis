"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ExternalLink,
  GitCompare,
  Info,
} from "lucide-react";
import {
  formatCompactNumber,
  formatCurrency,
  formatSignedCurrency,
  formatSignedPct,
} from "@/lib/format";
import type {
  StockDetailPayload,
  Timeframe,
} from "@/types/stock";

const TIMEFRAMES: Timeframe[] = ["1D", "1W", "1M", "3M", "1Y", "ALL"];

const PEER_UNIVERSES: Record<string, string[]> = {
  MSFT: ["AAPL", "GOOGL", "AMZN", "NVDA", "META"],
  AAPL: ["MSFT", "GOOGL", "AMZN", "COST", "NVDA"],
  NVDA: ["AMD", "MSFT", "AVGO", "AAPL", "GOOGL"],
  GOOGL: ["MSFT", "META", "AMZN", "AAPL", "NVDA"],
  AMZN: ["MSFT", "COST", "WMT", "GOOGL", "AAPL"],
  COST: ["WMT", "TGT", "AMZN", "AAPL", "HD"],
};

function clampPct(value: number, min: number, max: number): number {
  if (!Number.isFinite(value) || max <= min) return 50;
  return Math.max(2, Math.min(98, ((value - min) / (max - min)) * 100));
}

export function InteractivePriceChart({
  data,
  timeframe,
  onTimeframeChange,
  loading,
}: {
  data: StockDetailPayload;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  loading: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [showSma50, setShowSma50] = useState(true);

  const bars = data.bars;
  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < bars.length
      ? hoverIdx
      : bars.length - 1;

  const activeBar = bars[activeIdx];
  const firstBar = bars[0];
  const displayPrice = activeBar?.close ?? data.quote.price;
  const periodChange =
    firstBar && firstBar.close > 0 ? displayPrice - firstBar.close : data.quote.change;
  const periodPct =
    firstBar && firstBar.close > 0
      ? (periodChange / firstBar.close) * 100
      : data.quote.changePercent;
  const positive = periodChange >= 0;
  const strokeColor = positive ? "#34D399" : "#F87171";

  const chart = useMemo(() => {
    if (bars.length < 2) {
      return {
        linePath: "",
        areaPath: "",
        smaPath: "",
        points: [] as Array<{ x: number; y: number }>,
      };
    }

    const w = 720;
    const h = 230;
    const padX = 8;
    const padTop = 16;
    const padBottom = 18;
    const plotW = w - padX * 2;
    const plotH = h - padTop - padBottom;

    const smaSlice = data.indicators.sma50.slice(-bars.length);
    const values: number[] = [];
    bars.forEach((b, i) => {
      values.push(b.close);
      if (showSma50 && smaSlice[i] !== null && smaSlice[i] !== undefined) {
        values.push(smaSlice[i]!);
      }
    });
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = Math.max(0.01, max - min);

    const xAt = (i: number) => padX + (i / (bars.length - 1)) * plotW;
    const yAt = (v: number) => padTop + plotH - ((v - min) / span) * plotH;

    const points = bars.map((b, i) => ({ x: xAt(i), y: yAt(b.close) }));
    const linePath = points
      .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(" ");
    const areaPath = `${linePath} L${points[points.length - 1].x.toFixed(1)} ${(h - padBottom).toFixed(1)} L${points[0].x.toFixed(1)} ${(h - padBottom).toFixed(1)} Z`;

    let smaPath = "";
    let pen = false;
    smaSlice.forEach((v, i) => {
      if (v === null || v === undefined) {
        pen = false;
        return;
      }
      smaPath += `${pen ? " L" : "M"}${xAt(i).toFixed(1)} ${yAt(v).toFixed(1)}`;
      pen = true;
    });

    return { linePath, areaPath, smaPath, points };
  }, [bars, data.indicators.sma50, showSma50]);

  const activePoint = chart.points[activeIdx];

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-5">
      {/* Live / Hovered Price Strip */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-baseline gap-3 flex-wrap">
            <span className="font-headline text-[34px] leading-10 text-[#F1F5F9] tabular-nums">
              {formatCurrency(displayPrice, data.quote.currency)}
            </span>
            <span
              className={`font-mono text-[14px] font-bold px-2.5 py-0.5 rounded-full tabular-nums ${
                positive
                  ? "bg-[#064E3B] text-[#34D399]"
                  : "bg-[#450A0A] text-[#F87171]"
              }`}
            >
              {formatSignedCurrency(periodChange)} ({formatSignedPct(periodPct)})
            </span>
            <span className="font-mono text-[12px] text-[#94A3B8]">
              {activeBar ? `${activeBar.time} · ${timeframe}` : timeframe}
            </span>
          </div>
          <span className="font-body text-[13px] text-[#94A3B8]">
            Hover over the chart to inspect historical close values ({data.source.toUpperCase()} EOD data)
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowSma50((v) => !v)}
          className={`cursor-pointer px-3 py-1.5 rounded-full border font-mono text-[12px] transition-colors ${
            showSma50
              ? "bg-[#1F2937] border-[#22D3EE] text-[#22D3EE]"
              : "bg-[#121821] border-[#273244] text-[#94A3B8]"
          }`}
        >
          {showSma50 ? "SMA-50: ON" : "SMA-50: OFF"}
        </button>
      </div>

      {/* Interactive Chart SVG */}
      <div className="relative rounded-xl bg-[#0B0F14] border border-[#273244] p-3">
        <svg
          viewBox="0 0 720 230"
          className="w-full h-56 select-none touch-none"
          role="img"
          aria-label={`${data.quote.symbol} interactive price history chart`}
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            if (bars.length < 2) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            const idx = Math.round(relX * (bars.length - 1));
            setHoverIdx(idx);
          }}
        >
          <defs>
            <linearGradient id="stockmindAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.18" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          <line x1="8" y1="76" x2="712" y2="76" stroke="#273244" strokeDasharray="3 3" strokeWidth="0.7" />
          <line x1="8" y1="145" x2="712" y2="145" stroke="#273244" strokeDasharray="3 3" strokeWidth="0.7" />

          {chart.areaPath && (
            <path d={chart.areaPath} fill="url(#stockmindAreaGrad)" />
          )}
          {showSma50 && chart.smaPath && (
            <path
              d={chart.smaPath}
              fill="none"
              stroke="#22D3EE"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
          )}
          {chart.linePath && (
            <path
              d={chart.linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {activePoint && hoverIdx !== null && (
            <>
              <line
                x1={activePoint.x}
                y1="12"
                x2={activePoint.x}
                y2="212"
                stroke="#64748B"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r="5"
                fill={strokeColor}
                stroke="#121821"
                strokeWidth="2"
              />
            </>
          )}
        </svg>
      </div>

      {/* Groww-style Timeframe Selector Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Chart timeframe"
          className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-full bg-[#171F2B] border border-[#273244]"
        >
          {TIMEFRAMES.map((tf) => {
            const active = timeframe === tf;
            return (
              <button
                key={tf}
                type="button"
                disabled={loading}
                onClick={() => onTimeframeChange(tf)}
                className={`cursor-pointer px-3.5 py-1 rounded-full font-mono text-[12px] font-bold transition-colors ${
                  active
                    ? "bg-[#B45309] text-white"
                    : "text-[#94A3B8] hover:bg-[#1F2937] hover:text-[#F1F5F9]"
                } disabled:opacity-60`}
              >
                {tf}
              </button>
            );
          })}
        </div>

        <span className="font-mono text-[12px] text-[#94A3B8]">
          {bars.length} sessions · RSI-14:{" "}
          {data.technicalSummary.latestRsi?.toFixed(1) ?? "—"} · MACD:{" "}
          {data.technicalSummary.latestMacd !== null
            ? data.technicalSummary.latestMacd.toFixed(2)
            : "—"}
        </span>
      </div>
    </section>
  );
}

export function PerformanceRangeCard({ data }: { data: StockDetailPayload }) {
  const { quote } = data;
  const dayPos = clampPct(quote.price, quote.dayLow, quote.dayHigh);
  const week52Pos = clampPct(quote.price, quote.low52W, quote.high52W);

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
          Performance &amp; Price Range
        </h2>
        <span className="font-mono text-[12px] text-[#22D3EE]">
          PROVIDER FACT
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Today's Low / High */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between font-body text-[13px] text-[#94A3B8]">
            <span>Today&apos;s Low</span>
            <span>Today&apos;s High</span>
          </div>
          <div className="relative h-2 rounded-full bg-[#1F2937] border border-[#273244]">
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-[#10B981] border-2 border-[#121821] shadow"
              style={{ left: `${dayPos}%` }}
              title={`Current: ${formatCurrency(quote.price)}`}
            />
          </div>
          <div className="flex items-center justify-between font-mono text-[14px] font-medium text-[#F1F5F9] tabular-nums">
            <span>{formatCurrency(quote.dayLow)}</span>
            <span>{formatCurrency(quote.dayHigh)}</span>
          </div>
        </div>

        {/* 52-Week Low / High */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between font-body text-[13px] text-[#94A3B8]">
            <span>52W Low</span>
            <span>52W High</span>
          </div>
          <div className="relative h-2 rounded-full bg-[#1F2937] border border-[#273244]">
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-[#B45309] border-2 border-[#121821] shadow"
              style={{ left: `${week52Pos}%` }}
              title={`Current: ${formatCurrency(quote.price)}`}
            />
          </div>
          <div className="flex items-center justify-between font-mono text-[14px] font-medium text-[#F1F5F9] tabular-nums">
            <span>{formatCurrency(quote.low52W)}</span>
            <span>{formatCurrency(quote.high52W)}</span>
          </div>
        </div>
      </div>

      {/* 4-column Key Day Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#273244]">
        <div className="p-3 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-0.5">
          <span className="font-label text-[12px] text-[#94A3B8]">Open</span>
          <span className="font-mono text-[14px] font-medium text-[#F1F5F9] tabular-nums">
            {formatCurrency(quote.open)}
          </span>
        </div>
        <div className="p-3 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-0.5">
          <span className="font-label text-[12px] text-[#94A3B8]">
            Prev. Close
          </span>
          <span className="font-mono text-[14px] font-medium text-[#F1F5F9] tabular-nums">
            {formatCurrency(quote.previousClose)}
          </span>
        </div>
        <div className="p-3 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-0.5">
          <span className="font-label text-[12px] text-[#94A3B8]">Volume</span>
          <span className="font-mono text-[14px] font-medium text-[#F1F5F9] tabular-nums">
            {formatCompactNumber(quote.volume)}
          </span>
        </div>
        <div className="p-3 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-0.5">
          <span className="font-label text-[12px] text-[#94A3B8]">
            Avg. Volume
          </span>
          <span className="font-mono text-[14px] font-medium text-[#F1F5F9] tabular-nums">
            {formatCompactNumber(quote.avgVolume)}
          </span>
        </div>
      </div>
    </section>
  );
}

export function FundamentalsGridCard({ data }: { data: StockDetailPayload }) {
  const { quote, fundamentals } = data;
  const rows: Array<{ label: string; value: string; tone?: "pos" | "neg" }> = [
    { label: "Market Cap", value: `$${formatCompactNumber(quote.marketCap)}` },
    {
      label: "P/E Ratio (TTM)",
      value: fundamentals.peRatio !== null ? `${fundamentals.peRatio.toFixed(1)}x` : "N/A",
    },
    {
      label: "Forward P/E",
      value: fundamentals.forwardPe !== null ? `${fundamentals.forwardPe.toFixed(1)}x` : "N/A",
    },
    {
      label: "EPS (TTM)",
      value: fundamentals.eps !== null ? `$${fundamentals.eps.toFixed(2)}` : "N/A",
    },
    {
      label: "ROE",
      value:
        fundamentals.roePct !== null && fundamentals.roePct !== undefined
          ? `${fundamentals.roePct.toFixed(1)}%`
          : "N/A",
      tone:
        fundamentals.roePct !== null &&
        fundamentals.roePct !== undefined &&
        fundamentals.roePct >= 15
          ? "pos"
          : undefined,
    },
    {
      label: "Debt to Equity",
      value:
        fundamentals.debtToEquity !== null
          ? `${fundamentals.debtToEquity.toFixed(2)}x`
          : "N/A",
    },
    {
      label: "Profit Margin",
      value:
        fundamentals.profitMarginPct !== null
          ? `${fundamentals.profitMarginPct.toFixed(1)}%`
          : "N/A",
      tone:
        fundamentals.profitMarginPct !== null && fundamentals.profitMarginPct >= 15
          ? "pos"
          : undefined,
    },
    {
      label: "Revenue Growth (YoY)",
      value:
        fundamentals.revenueGrowthPct !== null
          ? `${fundamentals.revenueGrowthPct >= 0 ? "+" : ""}${fundamentals.revenueGrowthPct.toFixed(1)}%`
          : "N/A",
      tone:
        fundamentals.revenueGrowthPct !== null
          ? fundamentals.revenueGrowthPct >= 0
            ? "pos"
            : "neg"
          : undefined,
    },
    {
      label: "Dividend Yield",
      value:
        fundamentals.dividendYieldPct !== null
          ? `${fundamentals.dividendYieldPct.toFixed(2)}%`
          : "N/A",
    },
    {
      label: "Operating / Free CF",
      value:
        fundamentals.freeCashFlowB !== null
          ? `$${fundamentals.freeCashFlowB.toFixed(1)}B`
          : "N/A",
    },
    {
      label: "Beta (Volatility)",
      value: fundamentals.beta !== null ? fundamentals.beta.toFixed(2) : "N/A",
    },
    {
      label: "SEC CIK",
      value: fundamentals.cik ?? "EDGAR-MAPPED",
    },
  ];

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
          Fundamentals
        </h2>
        <span className="font-mono text-[12px] px-2.5 py-0.5 rounded bg-[#1F2937] text-[#F1F5F9]">
          SEC EDGAR XBRL · {data.fundamentalScorecard.valuationLabel.toUpperCase()}
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {rows.map((row) => (
          <div
            key={row.label}
            className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1"
          >
            <span className="font-label text-[12px] font-bold text-[#94A3B8]">
              {row.label}
            </span>
            <span
              className={`font-mono text-[14px] font-medium tabular-nums ${
                row.tone === "pos"
                  ? "text-[#34D399]"
                  : row.tone === "neg"
                    ? "text-[#F87171]"
                    : "text-[#F1F5F9]"
              }`}
            >
              {row.value}
            </span>
          </div>
        ))}
      </div>

      <p className="font-body text-[14px] text-[#94A3B8] text-pretty">
        {fundamentals.balanceSheetNote ?? fundamentals.description}
      </p>
    </section>
  );
}

export function QuantConsensusCard({ data }: { data: StockDetailPayload }) {
  const signals = data.technicalSummary.signals;
  const total = Math.max(1, signals.length);
  const bullCount = signals.filter((s) => s.bias === "bullish").length;
  const neutCount = signals.filter((s) => s.bias === "neutral").length;
  const bearCount = signals.filter((s) => s.bias === "bearish").length;

  const bullPct = Math.round((bullCount / total) * 100);
  const neutPct = Math.round((neutCount / total) * 100);
  const bearPct = Math.max(0, 100 - bullPct - neutPct);

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
          Quant Signal Distribution &amp; Technicals
        </h2>
        <span className="font-mono text-[12px] text-[#F59E0B]">
          {bullCount} BULLISH · {neutCount} NEUTRAL · {bearCount} BEARISH · DESCRIPTIVE ONLY
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
        <div className="md:col-span-4 p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1">
          <span className="font-label text-[12px] text-[#94A3B8]">
            Composite Research Score
          </span>
          <div className="flex items-baseline gap-2">
            <span className="font-headline text-[30px] text-[#F1F5F9] tabular-nums">
              {data.analysis.compositeScore}
            </span>
            <span className="font-mono text-[13px] text-[#94A3B8]">/ 100</span>
          </div>
          <span className="font-mono text-[12px] text-[#22D3EE]">
            Grade {data.fundamentalScorecard.grade} · {data.technicalSummary.overallBias}
          </span>
        </div>

        <div className="md:col-span-8 flex flex-col gap-3">
          <div className="flex h-3 rounded-full overflow-hidden bg-[#1F2937] border border-[#273244]">
            {bullPct > 0 && (
              <div
                className="bg-[#10B981]"
                style={{ width: `${bullPct}%` }}
                title={`Bullish signals: ${bullPct}%`}
              />
            )}
            {neutPct > 0 && (
              <div
                className="bg-[#64748B]"
                style={{ width: `${neutPct}%` }}
                title={`Neutral signals: ${neutPct}%`}
              />
            )}
            {bearPct > 0 && (
              <div
                className="bg-[#EF4444]"
                style={{ width: `${bearPct}%` }}
                title={`Bearish signals: ${bearPct}%`}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 font-mono text-[12px]">
            <span className="text-[#34D399]">
              Bullish Signals: {bullPct}% ({bullCount}/{total})
            </span>
            <span className="text-[#94A3B8]">
              Neutral: {neutPct}% ({neutCount}/{total})
            </span>
            <span className="text-[#F87171]">
              Bearish Signals: {bearPct}% ({bearCount}/{total})
            </span>
          </div>

          <p className="inline-flex items-start gap-1.5 font-body text-[12px] text-[#94A3B8]">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#22D3EE]" />
            <span>
              Reflects historical technical indicators and headline polarity only —
              never a buy/sell recommendation.
            </span>
          </p>
        </div>
      </div>

      {/* Individual Technical Signal Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[#273244]">
        {signals.map((sig) => (
          <div
            key={sig.name}
            className="p-3.5 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-title text-[14px] font-bold text-[#F1F5F9]">
                {sig.name}
              </span>
              <span
                className={`font-mono text-[11px] px-2 py-0.5 rounded-full uppercase ${
                  sig.bias === "bullish"
                    ? "bg-[#064E3B] text-[#34D399]"
                    : sig.bias === "bearish"
                      ? "bg-[#450A0A] text-[#F87171]"
                      : "bg-[#121821] text-[#94A3B8] border border-[#273244]"
                }`}
              >
                {sig.bias} · {sig.value}
              </span>
            </div>
            <p className="font-body text-[13px] text-[#94A3B8]">{sig.detail}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function EventsAndSourcesCard({ data }: { data: StockDetailPayload }) {
  const [filter, setFilter] = useState<"all" | "sec" | "news">("all");
  const docs = data.sourceDocuments ?? [];

  const filteredDocs = docs.filter((doc) => {
    if (filter === "sec") {
      return doc.sourceType === "SEC_FILING" || doc.sourceType === "SEC_XBRL";
    }
    if (filter === "news") {
      return doc.sourceType === "OFFICIAL_NEWS" || doc.sourceType === "SIMULATED";
    }
    return true;
  });

  return (
    <article className="lg:col-span-6 p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
          Events, Filings &amp; Verified Sources
        </h2>
        <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#171F2B] border border-[#273244]">
          {(
            [
              ["all", "All"],
              ["sec", "SEC Filings"],
              ["news", "News & PR"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`cursor-pointer px-2.5 py-0.5 rounded-full font-mono text-[11px] font-bold ${
                filter === id
                  ? "bg-[#B45309] text-white"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2.5 max-h-80 overflow-y-auto pr-1">
        {filteredDocs.length > 0 ? (
          filteredDocs.slice(0, 10).map((doc, idx) => (
            <a
              key={doc.id}
              href={doc.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="p-3.5 rounded-lg bg-[#171F2B] border border-[#273244] hover:border-[#475569] flex items-center justify-between gap-3"
            >
              <div className="flex flex-col min-w-0">
                <span className="font-title text-[14px] font-bold text-[#F1F5F9] truncate">
                  [SRC-{String(idx + 1).padStart(2, "0")}] {doc.title}
                </span>
                <span className="font-mono text-[12px] text-[#94A3B8] truncate">
                  {doc.provider} ·{" "}
                  {(doc.publishedAt ?? doc.retrievedAt).slice(0, 10)}
                </span>
              </div>
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#22D3EE] shrink-0">
                {doc.sourceType.replace("_", " ")}
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </span>
            </a>
          ))
        ) : (
          <p className="font-body text-[14px] text-[#94A3B8]">
            No verified source items match the selected filter.
          </p>
        )}
      </div>
    </article>
  );
}

export function AboutAndPeersCard({ data }: { data: StockDetailPayload }) {
  const peers =
    PEER_UNIVERSES[data.quote.symbol] ??
    ["MSFT", "AAPL", "NVDA", "GOOGL", "AMZN"].filter(
      (sym) => sym !== data.quote.symbol
    );

  return (
    <section className="p-6 rounded-2xl bg-[#171F2B] border border-[#273244] flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
            About {data.quote.name} &amp; Similar Peers
          </h2>
          <span className="font-mono text-[12px] text-[#94A3B8]">
            {data.quote.sector} · {data.quote.industry} · {data.quote.exchange}
          </span>
        </div>

        <Link
          href={`/compare?ticker=${encodeURIComponent(data.quote.symbol)}`}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#121821] text-[#F59E0B] border border-[#273244] font-body text-[13px] font-bold hover:bg-[#1F2937]"
        >
          <GitCompare className="w-4 h-4" />
          <span>Compare in detail</span>
        </Link>
      </div>

      <p className="font-body text-[14px] leading-6 text-[#94A3B8] text-pretty">
        {data.fundamentals.description}
      </p>

      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#273244]">
        <span className="font-label text-[12px] font-bold text-[#94A3B8] mr-1">
          Inspect peer dossier:
        </span>
        {peers.map((peer) => (
          <Link
            key={peer}
            href={`/report?ticker=${encodeURIComponent(peer)}`}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#121821] border border-[#273244] font-mono text-[12px] font-bold text-[#F1F5F9] hover:border-[#D97706] hover:text-[#F59E0B]"
          >
            <span>{peer}</span>
            <ArrowRight className="w-3 h-3" aria-hidden="true" />
          </Link>
        ))}
      </div>
    </section>
  );
}

export function MlForecastCard({ data }: { data: StockDetailPayload }) {
  const ml = data.mlForecast;
  if (!ml) return null;

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
            Statistical ML Scenarios (7D &amp; 30D Volatility Cone)
          </h2>
          <span className="font-mono text-[12px] text-[#94A3B8]">
            {ml.modelName} · {ml.trainedSamples} walk-forward training windows
          </span>
        </div>
        <span className="font-mono text-[12px] px-2.5 py-0.5 rounded bg-[#2A1E12] text-[#F59E0B]">
          SCENARIO MODEL · NOT ADVICE
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {ml.horizons.map((h) => {
          const basePos = clampPct(h.basePrice, h.bearPrice, h.bullPrice);
          return (
            <div
              key={h.horizonDays}
              className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-title text-[16px] font-bold text-[#F1F5F9]">
                  {h.horizonDays}-Day Statistical Range
                </span>
                <span
                  className={`font-mono text-[11px] px-2 py-0.5 rounded-full uppercase ${
                    h.confidence === "high"
                      ? "bg-[#064E3B] text-[#34D399]"
                      : h.confidence === "medium"
                        ? "bg-[#1F2937] text-[#22D3EE]"
                        : "bg-[#121821] text-[#F59E0B] border border-[#273244]"
                  }`}
                >
                  {h.confidence} confidence
                </span>
              </div>

              {h.confidence === "insufficient" ? (
                <p className="font-body text-[13px] text-[#94A3B8]">
                  Insufficient EOD bars on the current timeframe to evaluate an
                  expanding {h.horizonDays}-day walk-forward ML window. Switch to
                  3M or 1Y above for full statistical bands.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-2.5 rounded-lg bg-[#121821] border border-[#273244]">
                      <div className="font-label text-[11px] text-[#94A3B8]">
                        Bear (10th)
                      </div>
                      <div className="font-mono text-[13px] font-bold text-[#F87171] tabular-nums">
                        {formatCurrency(h.bearPrice)}
                      </div>
                      <div className="font-mono text-[11px] text-[#F87171] tabular-nums">
                        {formatSignedPct(h.bearReturnPct)}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#121821] border border-[#D97706]/50">
                      <div className="font-label text-[11px] text-[#94A3B8]">
                        Base (Median)
                      </div>
                      <div className="font-mono text-[13px] font-bold text-[#F1F5F9] tabular-nums">
                        {formatCurrency(h.basePrice)}
                      </div>
                      <div
                        className={`font-mono text-[11px] tabular-nums ${
                          h.baseReturnPct >= 0
                            ? "text-[#34D399]"
                            : "text-[#F87171]"
                        }`}
                      >
                        {formatSignedPct(h.baseReturnPct)}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#121821] border border-[#273244]">
                      <div className="font-label text-[11px] text-[#94A3B8]">
                        Bull (90th)
                      </div>
                      <div className="font-mono text-[13px] font-bold text-[#34D399] tabular-nums">
                        {formatCurrency(h.bullPrice)}
                      </div>
                      <div className="font-mono text-[11px] text-[#34D399] tabular-nums">
                        {formatSignedPct(h.bullReturnPct)}
                      </div>
                    </div>
                  </div>

                  <div className="relative h-2 rounded-full bg-[#121821] border border-[#273244]">
                    <div
                      className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-[#B45309]"
                      style={{ left: `${basePos}%` }}
                      title={`Base projection: ${formatCurrency(h.basePrice)}`}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#94A3B8]">
                    <span>
                      Hit-Rate:{" "}
                      {h.directionalHitRatePct !== null
                        ? `${h.directionalHitRatePct.toFixed(1)}%`
                        : "N/A"}
                    </span>
                    <span>
                      MAE: {h.maePct !== null ? `${h.maePct.toFixed(1)}%` : "N/A"}
                    </span>
                    <span>
                      RMSE:{" "}
                      {h.rmsePct !== null ? `${h.rmsePct.toFixed(1)}%` : "N/A"}
                    </span>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      {ml.topDrivers.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#273244]">
          <span className="font-label text-[12px] font-bold text-[#94A3B8]">
            Top Ridge Feature Weights:
          </span>
          {ml.topDrivers.map((d) => (
            <span
              key={d.feature}
              className={`font-mono text-[11px] px-2.5 py-0.5 rounded-full border ${
                d.direction === "positive"
                  ? "bg-[#064E3B] text-[#34D399] border-[#34D399]/20"
                  : "bg-[#450A0A] text-[#F87171] border-[#F87171]/20"
              }`}
            >
              {d.feature} ({d.weight >= 0 ? "+" : ""}
              {d.weight.toFixed(3)})
            </span>
          ))}
        </div>
      )}

      <p className="inline-flex items-start gap-1.5 font-body text-[12px] text-[#94A3B8]">
        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#22D3EE]" />
        <span>{ml.disclaimer}</span>
      </p>
    </section>
  );
}

export function FactorScorecardCard({ data }: { data: StockDetailPayload }) {
  const { fundamentals, fundamentalScorecard, technicalSummary, riskMetrics } = data;

  let qualityScore = 50;
  if (fundamentals.profitMarginPct !== null) {
    qualityScore += fundamentals.profitMarginPct >= 20 ? 18 : fundamentals.profitMarginPct >= 10 ? 10 : -8;
  }
  if (fundamentals.roePct !== null && fundamentals.roePct !== undefined) {
    qualityScore += fundamentals.roePct >= 20 ? 16 : fundamentals.roePct >= 10 ? 8 : -6;
  }
  if (fundamentals.debtToEquity !== null) {
    qualityScore += fundamentals.debtToEquity < 0.6 ? 10 : fundamentals.debtToEquity > 1.8 ? -12 : 2;
  }
  qualityScore = Math.max(15, Math.min(96, Math.round(qualityScore)));

  const valuationScore =
    fundamentalScorecard.valuationLabel === "Undervalued"
      ? 84
      : fundamentalScorecard.valuationLabel === "Fair Value"
        ? 64
        : fundamentalScorecard.valuationLabel === "Rich Valuation"
          ? 38
          : 50;

  const momentumScore = Math.max(
    10,
    Math.min(95, Math.round((technicalSummary.score + 100) / 2))
  );

  const vol = riskMetrics?.annualizedVolatilityPct ?? fundamentals.annualizedVolatilityPct ?? null;
  const stabilityScore =
    vol !== null ? Math.max(15, Math.min(95, Math.round(105 - vol * 1.5))) : 55;

  const factors: Array<{
    name: string;
    score: number;
    caption: string;
  }> = [
    {
      name: "Quality",
      score: qualityScore,
      caption: `Margin ${fundamentals.profitMarginPct?.toFixed(1) ?? "N/A"}% · D/E ${fundamentals.debtToEquity?.toFixed(2) ?? "N/A"}x`,
    },
    {
      name: "Valuation",
      score: valuationScore,
      caption: `${fundamentalScorecard.valuationLabel} · P/E ${fundamentals.peRatio?.toFixed(1) ?? "N/A"}x`,
    },
    {
      name: "Momentum",
      score: momentumScore,
      caption: `${technicalSummary.overallBias} (${technicalSummary.score > 0 ? "+" : ""}${technicalSummary.score})`,
    },
    {
      name: "Stability",
      score: stabilityScore,
      caption: vol !== null ? `Ann. Vol ${vol.toFixed(1)}%` : "Volatility pending",
    },
  ];

  return (
    <section className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
            Multi-Factor Scorecard &amp; SWOT Profile
          </h2>
          <span className="font-body text-[13px] text-[#94A3B8]">
            Rule-based Quality, Valuation, Momentum &amp; Stability factor breakdown
          </span>
        </div>
        <span className="font-mono text-[12px] px-2.5 py-0.5 rounded bg-[#1F2937] text-[#22D3EE]">
          GRADE {fundamentalScorecard.grade} ({fundamentalScorecard.score}/100)
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {factors.map((f) => {
          const barColor =
            f.score >= 70
              ? "bg-[#10B981]"
              : f.score >= 50
                ? "bg-[#B45309]"
                : "bg-[#EF4444]";
          return (
            <div
              key={f.name}
              className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-title text-[15px] font-bold text-[#F1F5F9]">
                  {f.name}
                </span>
                <span className="font-mono text-[13px] font-bold text-[#F1F5F9] tabular-nums">
                  {f.score}/100
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#121821] border border-[#273244] overflow-hidden">
                <div className={`h-full ${barColor}`} style={{ width: `${f.score}%` }} />
              </div>
              <span className="font-mono text-[11px] text-[#94A3B8]">
                {f.caption}
              </span>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#273244]">
        <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-2">
          <span className="font-label text-[12px] font-bold text-[#34D399]">
            Fundamental Strengths
          </span>
          <ul className="list-disc pl-4 flex flex-col gap-1 font-body text-[13px] text-[#94A3B8]">
            {fundamentalScorecard.highlights.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        </div>
        <div className="p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-2">
          <span className="font-label text-[12px] font-bold text-[#F87171]">
            Key Risks &amp; Watchouts
          </span>
          <ul className="list-disc pl-4 flex flex-col gap-1 font-body text-[13px] text-[#94A3B8]">
            {fundamentalScorecard.risks.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
