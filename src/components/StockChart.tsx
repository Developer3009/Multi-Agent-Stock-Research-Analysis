"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  BarChart2,
  CandlestickChart,
  TrendingUp,
} from "lucide-react";
import type { IndicatorSeries, OHLCVBar, Timeframe } from "@/types/stock";
import { formatCompactNumber, formatCurrency } from "@/lib/format";

interface StockChartProps {
  symbol: string;
  bars: OHLCVBar[];
  indicators: IndicatorSeries;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  loading?: boolean;
}

const TIMEFRAMES: Timeframe[] = ["1D", "1W", "1M", "3M", "1Y", "ALL"];

type ChartMode = "candle" | "area";

export function StockChart({
  symbol,
  bars,
  indicators,
  timeframe,
  onTimeframeChange,
  loading = false,
}: StockChartProps) {
  const [chartMode, setChartMode] = useState<ChartMode>("candle");
  const [showSma20, setShowSma20] = useState(true);
  const [showSma50, setShowSma50] = useState(true);
  const [showSma200, setShowSma200] = useState(false);
  const [showEma, setShowEma] = useState(false);
  const [showBollinger, setShowBollinger] = useState(false);
  const [showRsi, setShowRsi] = useState(true);
  const [showMacd, setShowMacd] = useState(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 960;
  const priceHeight = 310;
  const padLeft = 14;
  const padRight = 68;
  const padTop = 16;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = priceHeight - padTop - padBottom;

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < bars.length
      ? hoverIdx
      : bars.length - 1;

  const activeBar = bars[activeIdx];

  const priceBounds = useMemo(() => {
    if (bars.length === 0) return { min: 0, max: 100 };
    let min = Infinity;
    let max = -Infinity;

    bars.forEach((b, i) => {
      if (b.low < min) min = b.low;
      if (b.high > max) max = b.high;
      if (showSma20 && indicators.sma20[i] !== null) {
        min = Math.min(min, indicators.sma20[i]!);
        max = Math.max(max, indicators.sma20[i]!);
      }
      if (showSma50 && indicators.sma50[i] !== null) {
        min = Math.min(min, indicators.sma50[i]!);
        max = Math.max(max, indicators.sma50[i]!);
      }
      if (showSma200 && indicators.sma200[i] !== null) {
        min = Math.min(min, indicators.sma200[i]!);
        max = Math.max(max, indicators.sma200[i]!);
      }
      if (showBollinger) {
        if (indicators.bollingerUpper[i] !== null) {
          max = Math.max(max, indicators.bollingerUpper[i]!);
        }
        if (indicators.bollingerLower[i] !== null) {
          min = Math.min(min, indicators.bollingerLower[i]!);
        }
      }
    });

    const span = Math.max(0.01, max - min);
    return {
      min: min - span * 0.08,
      max: max + span * 0.08,
    };
  }, [bars, indicators, showSma20, showSma50, showSma200, showBollinger]);

  const maxVolume = useMemo(
    () => Math.max(1, ...bars.map((b) => b.volume)),
    [bars]
  );

  const xFor = (i: number) => {
    if (bars.length <= 1) return padLeft + plotW / 2;
    return padLeft + (i / (bars.length - 1)) * plotW;
  };

  const yForPrice = (val: number) => {
    const ratio =
      (val - priceBounds.min) / Math.max(0.0001, priceBounds.max - priceBounds.min);
    return padTop + plotH - ratio * plotH;
  };

  const buildLinePath = (series: (number | null)[], yMapper: (v: number) => number) => {
    let d = "";
    let penDown = false;
    series.forEach((val, idx) => {
      if (val === null || !Number.isFinite(val)) {
        penDown = false;
        return;
      }
      const x = xFor(idx).toFixed(1);
      const y = yMapper(val).toFixed(1);
      d += penDown ? ` L ${x} ${y}` : ` M ${x} ${y}`;
      penDown = true;
    });
    return d;
  };

  const areaPath = useMemo(() => {
    if (bars.length === 0) return "";
    const line = bars
      .map((b, i) => `${i === 0 ? "M" : "L"} ${xFor(i).toFixed(1)} ${yForPrice(b.close).toFixed(1)}`)
      .join(" ");
    const lastX = xFor(bars.length - 1).toFixed(1);
    const firstX = xFor(0).toFixed(1);
    const bottomY = (padTop + plotH).toFixed(1);
    return `${line} L ${lastX} ${bottomY} L ${firstX} ${bottomY} Z`;
  }, [bars, priceBounds]); // eslint-disable-line react-hooks/exhaustive-deps

  const priceLinePath = useMemo(() => {
    return bars
      .map((b, i) => `${i === 0 ? "M" : "L"} ${xFor(i).toFixed(1)} ${yForPrice(b.close).toFixed(1)}`)
      .join(" ");
  }, [bars, priceBounds]); // eslint-disable-line react-hooks/exhaustive-deps

  const candleWidth = Math.max(
    2,
    Math.min(10, (plotW / Math.max(1, bars.length)) * 0.64)
  );

  const yTicks = useMemo(() => {
    const ticks: number[] = [];
    const steps = 4;
    for (let i = 0; i <= steps; i++) {
      ticks.push(
        priceBounds.min + ((priceBounds.max - priceBounds.min) * i) / steps
      );
    }
    return ticks;
  }, [priceBounds]);

  // MACD bounds
  const macdBounds = useMemo(() => {
    let maxAbs = 0.5;
    indicators.macd.forEach((v) => {
      if (v !== null) maxAbs = Math.max(maxAbs, Math.abs(v));
    });
    indicators.macdSignal.forEach((v) => {
      if (v !== null) maxAbs = Math.max(maxAbs, Math.abs(v));
    });
    indicators.macdHistogram.forEach((v) => {
      if (v !== null) maxAbs = Math.max(maxAbs, Math.abs(v));
    });
    return maxAbs * 1.15;
  }, [indicators]);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (bars.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const clamped = Math.max(padLeft, Math.min(padLeft + plotW, relX));
    const idx = Math.round(((clamped - padLeft) / plotW) * (bars.length - 1));
    setHoverIdx(Math.max(0, Math.min(bars.length - 1, idx)));
  };

  const isPositiveTrend =
    bars.length >= 2 && bars[bars.length - 1].close >= bars[0].open;

  return (
    <div className="rounded-xl border border-slate-800/90 bg-[#0d1320] p-4 shadow-lg">
      {/* Chart Toolbar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => onTimeframeChange(tf)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${timeframe === tf
                ? "bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40"
                : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                }`}
            >
              {tf}
            </button>
          ))}
          <div className="mx-1.5 h-4 w-px bg-slate-800" />
          <button
            type="button"
            onClick={() => setChartMode("candle")}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${chartMode === "candle"
              ? "bg-slate-800 text-slate-100"
              : "text-slate-400 hover:text-slate-200"
              }`}
            title="Candlestick view"
          >
            <CandlestickChart className="h-3.5 w-3.5" />
            Candles
          </button>
          <button
            type="button"
            onClick={() => setChartMode("area")}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${chartMode === "area"
              ? "bg-slate-800 text-slate-100"
              : "text-slate-400 hover:text-slate-200"
              }`}
            title="Area line view"
          >
            <TrendingUp className="h-3.5 w-3.5" />
            Area
          </button>
        </div>

        {/* Indicator Toggles */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setShowSma20((v) => !v)}
            className={`rounded px-2 py-0.5 font-medium transition ${showSma20
              ? "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30"
              : "bg-slate-900 text-slate-500 hover:text-slate-300"
              }`}
          >
            SMA 20
          </button>
          <button
            type="button"
            onClick={() => setShowSma50((v) => !v)}
            className={`rounded px-2 py-0.5 font-medium transition ${showSma50
              ? "bg-violet-500/15 text-violet-300 ring-1 ring-violet-500/30"
              : "bg-slate-900 text-slate-500 hover:text-slate-300"
              }`}
          >
            SMA 50
          </button>
          <button
            type="button"
            onClick={() => setShowSma200((v) => !v)}
            className={`rounded px-2 py-0.5 font-medium transition ${showSma200
              ? "bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/30"
              : "bg-slate-900 text-slate-500 hover:text-slate-300"
              }`}
          >
            SMA 200
          </button>
          <button
            type="button"
            onClick={() => setShowEma((v) => !v)}
            className={`rounded px-2 py-0.5 font-medium transition ${showEma
              ? "bg-pink-500/15 text-pink-300 ring-1 ring-pink-500/30"
              : "bg-slate-900 text-slate-500 hover:text-slate-300"
              }`}
          >
            EMA 12/26
          </button>
          <button
            type="button"
            onClick={() => setShowBollinger((v) => !v)}
            className={`rounded px-2 py-0.5 font-medium transition ${showBollinger
              ? "bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/30"
              : "bg-slate-900 text-slate-500 hover:text-slate-300"
              }`}
          >
            BB (20,2)
          </button>
          <div className="mx-1 h-3.5 w-px bg-slate-800" />
          <button
            type="button"
            onClick={() => setShowRsi((v) => !v)}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition ${showRsi
              ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"
              : "bg-slate-900 text-slate-500 hover:text-slate-300"
              }`}
          >
            <Activity className="h-3 w-3" />
            RSI
          </button>
          <button
            type="button"
            onClick={() => setShowMacd((v) => !v)}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition ${showMacd
              ? "bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-500/30"
              : "bg-slate-900 text-slate-500 hover:text-slate-300"
              }`}
          >
            <BarChart2 className="h-3 w-3" />
            MACD
          </button>
        </div>
      </div>

      {/* Live Crosshair OHLCV Strip */}
      {activeBar && (
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-slate-900/70 px-3 py-1.5 text-xs">
          <span className="font-semibold text-slate-300">{symbol}</span>
          <span className="font-mono-num text-slate-400">{activeBar.time}</span>
          <span className="font-mono-num text-slate-400">
            O <strong className="text-slate-200">{formatCurrency(activeBar.open)}</strong>
          </span>
          <span className="font-mono-num text-slate-400">
            H <strong className="text-emerald-400">{formatCurrency(activeBar.high)}</strong>
          </span>
          <span className="font-mono-num text-slate-400">
            L <strong className="text-rose-400">{formatCurrency(activeBar.low)}</strong>
          </span>
          <span className="font-mono-num text-slate-400">
            C <strong className="text-slate-100">{formatCurrency(activeBar.close)}</strong>
          </span>
          <span className="font-mono-num text-slate-400">
            Vol <strong className="text-slate-200">{formatCompactNumber(activeBar.volume)}</strong>
          </span>
          {indicators.rsi14[activeIdx] !== null && (
            <span className="font-mono-num text-emerald-300">
              RSI {indicators.rsi14[activeIdx]!.toFixed(1)}
            </span>
          )}
          {indicators.macd[activeIdx] !== null && (
            <span className="font-mono-num text-indigo-300">
              MACD {indicators.macd[activeIdx]!.toFixed(2)}
            </span>
          )}
        </div>
      )}

      {/* Main Price & Volume SVG */}
      <div className={`relative transition-opacity ${loading ? "opacity-50" : "opacity-100"}`}>
        <svg
          viewBox={`0 0 ${width} ${priceHeight}`}
          className="h-auto w-full select-none overflow-visible"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="stockMindAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0%"
                stopColor={isPositiveTrend ? "#10b981" : "#f43f5e"}
                stopOpacity="0.32"
              />
              <stop
                offset="100%"
                stopColor={isPositiveTrend ? "#10b981" : "#f43f5e"}
                stopOpacity="0.01"
              />
            </linearGradient>
          </defs>

          {/* Horizontal Grid + Y Axis Labels */}
          {yTicks.map((tick, idx) => {
            const y = yForPrice(tick);
            return (
              <g key={idx}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={padLeft + plotW}
                  y2={y}
                  stroke="#1e293b"
                  strokeDasharray="3 4"
                  strokeWidth="1"
                />
                <text
                  x={padLeft + plotW + 8}
                  y={y + 3}
                  fill="#64748b"
                  fontSize="10"
                  className="font-mono-num"
                >
                  ${tick.toFixed(2)}
                </text>
              </g>
            );
          })}

          {/* Volume Histogram (bottom 18% of plot) */}
          {bars.map((b, i) => {
            const volH = (b.volume / maxVolume) * (plotH * 0.18);
            const x = xFor(i) - candleWidth / 2;
            const y = padTop + plotH - volH;
            const up = b.close >= b.open;
            return (
              <rect
                key={`vol-${i}`}
                x={x}
                y={y}
                width={candleWidth}
                height={Math.max(1, volH)}
                fill={up ? "rgba(16,185,129,0.22)" : "rgba(244,63,94,0.22)"}
                rx={1}
              />
            );
          })}

          {/* Bollinger Bands */}
          {showBollinger && (
            <>
              <path
                d={buildLinePath(indicators.bollingerUpper, yForPrice)}
                fill="none"
                stroke="#38bdf8"
                strokeOpacity="0.45"
                strokeWidth="1.2"
                strokeDasharray="4 3"
              />
              <path
                d={buildLinePath(indicators.bollingerLower, yForPrice)}
                fill="none"
                stroke="#38bdf8"
                strokeOpacity="0.45"
                strokeWidth="1.2"
                strokeDasharray="4 3"
              />
            </>
          )}

          {/* Price Candles or Area */}
          {chartMode === "area" ? (
            <>
              <path d={areaPath} fill="url(#stockMindAreaGrad)" />
              <path
                d={priceLinePath}
                fill="none"
                stroke={isPositiveTrend ? "#10b981" : "#f43f5e"}
                strokeWidth="2"
              />
            </>
          ) : (
            bars.map((b, i) => {
              const x = xFor(i);
              const openY = yForPrice(b.open);
              const closeY = yForPrice(b.close);
              const highY = yForPrice(b.high);
              const lowY = yForPrice(b.low);
              const up = b.close >= b.open;
              const color = up ? "#10b981" : "#f43f5e";
              const bodyTop = Math.min(openY, closeY);
              const bodyHeight = Math.max(1.5, Math.abs(closeY - openY));

              return (
                <g key={`c-${i}`}>
                  <line
                    x1={x}
                    y1={highY}
                    x2={x}
                    y2={lowY}
                    stroke={color}
                    strokeWidth="1.15"
                  />
                  <rect
                    x={x - candleWidth / 2}
                    y={bodyTop}
                    width={candleWidth}
                    height={bodyHeight}
                    fill={color}
                    rx={1}
                  />
                </g>
              );
            })
          )}

          {/* Moving Average Overlays */}
          {showSma20 && (
            <path
              d={buildLinePath(indicators.sma20, yForPrice)}
              fill="none"
              stroke="#fbbf24"
              strokeWidth="1.5"
            />
          )}
          {showSma50 && (
            <path
              d={buildLinePath(indicators.sma50, yForPrice)}
              fill="none"
              stroke="#a78bfa"
              strokeWidth="1.5"
            />
          )}
          {showSma200 && (
            <path
              d={buildLinePath(indicators.sma200, yForPrice)}
              fill="none"
              stroke="#22d3ee"
              strokeWidth="1.5"
            />
          )}
          {showEma && (
            <>
              <path
                d={buildLinePath(indicators.ema12, yForPrice)}
                fill="none"
                stroke="#f472b6"
                strokeWidth="1.25"
              />
              <path
                d={buildLinePath(indicators.ema26, yForPrice)}
                fill="none"
                stroke="#fb7185"
                strokeWidth="1.25"
                strokeDasharray="3 2"
              />
            </>
          )}

          {/* Crosshair */}
          {hoverIdx !== null && activeBar && (
            <g>
              <line
                x1={xFor(activeIdx)}
                y1={padTop}
                x2={xFor(activeIdx)}
                y2={padTop + plotH}
                stroke="#475569"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <line
                x1={padLeft}
                y1={yForPrice(activeBar.close)}
                x2={padLeft + plotW}
                y2={yForPrice(activeBar.close)}
                stroke="#475569"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <circle
                cx={xFor(activeIdx)}
                cy={yForPrice(activeBar.close)}
                r={4}
                fill="#38bdf8"
                stroke="#080c14"
                strokeWidth={1.5}
              />
            </g>
          )}

          {/* Sparse X-axis dates */}
          {bars.length > 4 &&
            [0, 0.25, 0.5, 0.75, 1].map((pct, idx) => {
              const i = Math.min(
                bars.length - 1,
                Math.round(pct * (bars.length - 1))
              );
              const label = bars[i].time.slice(0, 10);
              return (
                <text
                  key={`x-${idx}`}
                  x={xFor(i)}
                  y={priceHeight - 6}
                  textAnchor={idx === 0 ? "start" : idx === 4 ? "end" : "middle"}
                  fill="#64748b"
                  fontSize="10"
                  className="font-mono-num"
                >
                  {label}
                </text>
              );
            })}
        </svg>

        {/* RSI Oscillator Sub-Chart */}
        {showRsi && (
          <div className="mt-2 border-t border-slate-800/80 pt-2">
            <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
              <span>RSI (14) — Overbought 70 / Oversold 30</span>
              <span className="font-mono-num text-emerald-300">
                {indicators.rsi14[activeIdx] !== null
                  ? indicators.rsi14[activeIdx]!.toFixed(2)
                  : "—"}
              </span>
            </div>
            <svg viewBox={`0 0 ${width} 72`} className="h-auto w-full select-none">
              {/* 70 / 30 reference lines */}
              {[30, 50, 70].map((lvl) => {
                const y = 8 + ((100 - lvl) / 100) * 56;
                return (
                  <g key={lvl}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={padLeft + plotW}
                      y2={y}
                      stroke={lvl === 50 ? "#1e293b" : "#334155"}
                      strokeDasharray="3 3"
                      strokeWidth="1"
                    />
                    <text
                      x={padLeft + plotW + 8}
                      y={y + 3}
                      fill="#64748b"
                      fontSize="9"
                      className="font-mono-num"
                    >
                      {lvl}
                    </text>
                  </g>
                );
              })}
              <path
                d={buildLinePath(
                  indicators.rsi14,
                  (v) => 8 + ((100 - v) / 100) * 56
                )}
                fill="none"
                stroke="#34d399"
                strokeWidth="1.5"
              />
            </svg>
          </div>
        )}

        {/* MACD Sub-Chart */}
        {showMacd && (
          <div className="mt-2 border-t border-slate-800/80 pt-2">
            <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
              <span>MACD (12, 26, 9)</span>
              <span className="font-mono-num text-indigo-300">
                {indicators.macd[activeIdx] !== null
                  ? `MACD ${indicators.macd[activeIdx]!.toFixed(2)} / Sig ${indicators.macdSignal[activeIdx]?.toFixed(2) ?? "—"
                  }`
                  : "—"}
              </span>
            </div>
            <svg viewBox={`0 0 ${width} 80`} className="h-auto w-full select-none">
              <line
                x1={padLeft}
                y1={40}
                x2={padLeft + plotW}
                y2={40}
                stroke="#334155"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              {indicators.macdHistogram.map((h, i) => {
                if (h === null) return null;
                const barH = (Math.abs(h) / macdBounds) * 32;
                const y = h >= 0 ? 40 - barH : 40;
                return (
                  <rect
                    key={`mh-${i}`}
                    x={xFor(i) - candleWidth / 2}
                    y={y}
                    width={candleWidth}
                    height={Math.max(1, barH)}
                    fill={h >= 0 ? "rgba(16,185,129,0.55)" : "rgba(244,63,94,0.55)"}
                  />
                );
              })}
              <path
                d={buildLinePath(
                  indicators.macd,
                  (v) => 40 - (v / macdBounds) * 32
                )}
                fill="none"
                stroke="#38bdf8"
                strokeWidth="1.4"
              />
              <path
                d={buildLinePath(
                  indicators.macdSignal,
                  (v) => 40 - (v / macdBounds) * 32
                )}
                fill="none"
                stroke="#f59e0b"
                strokeWidth="1.3"
              />
            </svg>
          </div>
        )}
      </div>
    </div>
  );
}
