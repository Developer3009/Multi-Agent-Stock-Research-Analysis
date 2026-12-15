"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Calculator,
  Crosshair,
  ExternalLink,
  GitCompare,
  Info,
  Minus,
  Radio,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import { computeIndicators } from "@/lib/indicators";
import { computeSessionVwap } from "@/lib/intraday-forecast";
import {
  formatCompactNumber,
  formatCurrency,
  formatMarketCap,
  formatSignedCurrency,
  formatSignedPct,
  getCurrencySymbol,
} from "@/lib/format";
import type {
  LiveMarketStreamEvent,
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
  "RELIANCE.NS": ["TCS.NS", "HDFCBANK.NS", "ICICIBANK.NS", "INFY.NS", "SBIN.NS"],
  "TCS.NS": ["INFY.NS", "RELIANCE.NS", "HDFCBANK.NS", "ICICIBANK.NS", "TCS.BO"],
  "HDFCBANK.NS": ["ICICIBANK.NS", "SBIN.NS", "RELIANCE.NS", "TCS.NS", "INFY.NS"],
  "INFY.NS": ["TCS.NS", "RELIANCE.NS", "HDFCBANK.NS", "ICICIBANK.NS", "SBIN.NS"],
  "ICICIBANK.NS": ["HDFCBANK.NS", "SBIN.NS", "RELIANCE.NS", "TCS.NS", "INFY.NS"],
  "SBIN.NS": ["HDFCBANK.NS", "ICICIBANK.NS", "RELIANCE.NS", "TMPV.NS", "INFY.NS"],
  "TMPV.NS": ["RELIANCE.NS", "SBIN.NS", "ICICIBANK.NS", "TCS.NS", "HDFCBANK.NS"],
  "RELIANCE.BO": ["TCS.BO", "RELIANCE.NS", "HDFCBANK.NS", "ICICIBANK.NS", "SBIN.NS"],
  "TCS.BO": ["RELIANCE.BO", "TCS.NS", "INFY.NS", "HDFCBANK.NS", "ICICIBANK.NS"],
};

export function computeBarVolumeRatio(
  bars: StockDetailPayload["bars"]
): number | null {
  if (bars.length < 2) return null;
  const latest = bars[bars.length - 1];
  if (!Number.isFinite(latest.volume) || latest.volume <= 0) return null;
  const prior = bars
    .slice(Math.max(0, bars.length - 21), -1)
    .filter((b) => Number.isFinite(b.volume) && b.volume > 0);
  if (prior.length === 0) return null;
  const avgPrior = prior.reduce((acc, b) => acc + b.volume, 0) / prior.length;
  return avgPrior > 0 ? latest.volume / avgPrior : null;
}

function clientToSvgCoords(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
  viewBoxW: number,
  viewBoxH: number
): { x: number; y: number } {
  const ctm = svg.getScreenCTM();
  if (ctm) {
    const inv = ctm.inverse();
    if (typeof DOMPoint !== "undefined") {
      const pt = new DOMPoint(clientX, clientY).matrixTransform(inv);
      return { x: pt.x, y: pt.y };
    }
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const mapped = pt.matrixTransform(inv);
    return { x: mapped.x, y: mapped.y };
  }
  const rect = svg.getBoundingClientRect();
  return {
    x: ((clientX - rect.left) / Math.max(1, rect.width)) * viewBoxW,
    y: ((clientY - rect.top) / Math.max(1, rect.height)) * viewBoxH,
  };
}

function clampPct(value: number, min: number, max: number): number {
  if (!Number.isFinite(value) || max <= min) return 50;
  return Math.max(2, Math.min(98, ((value - min) / (max - min)) * 100));
}

export interface PivotLevels {
  pp: number;
  r1: number;
  r2: number;
  r3: number;
  s1: number;
  s2: number;
  s3: number;
  fibR1: number;
  fibS1: number;
}

export function computeClassicPivots(bars: StockDetailPayload["bars"]): PivotLevels | null {
  if (bars.length === 0) return null;
  const ref = bars.length >= 2 ? bars[bars.length - 2] : bars[bars.length - 1];
  const h = ref.high;
  const l = ref.low;
  const c = ref.close;
  const pp = (h + l + c) / 3;
  const range = Math.max(0.01, h - l);
  return {
    pp,
    r1: 2 * pp - l,
    s1: 2 * pp - h,
    r2: pp + range,
    s2: pp - range,
    r3: h + 2 * (pp - l),
    s3: l - 2 * (h - pp),
    fibR1: pp + 0.382 * range,
    fibS1: pp - 0.382 * range,
  };
}

interface HeikinBar {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

function computeHeikinAshi(bars: StockDetailPayload["bars"]): HeikinBar[] {
  const out: HeikinBar[] = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const haClose = (b.open + b.high + b.low + b.close) / 4;
    const prev = out[i - 1];
    const haOpen = prev ? (prev.open + prev.close) / 2 : (b.open + b.close) / 2;
    out.push({
      time: b.time,
      open: haOpen,
      close: haClose,
      high: Math.max(b.high, haOpen, haClose),
      low: Math.min(b.low, haOpen, haClose),
      volume: b.volume,
    });
  }
  return out;
}

export interface DetectedPattern {
  id: string;
  title: string;
  bias: "bullish" | "bearish" | "neutral";
  date: string;
  signalStrength: string;
  explanation: string;
}

export function detectTraderPatterns(data: StockDetailPayload): DetectedPattern[] {
  const bars = data.bars;
  const patterns: DetectedPattern[] = [];
  if (bars.length < 3) return patterns;

  const latest = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  const body = Math.abs(latest.close - latest.open);
  const prevBody = Math.abs(prev.close - prev.open);
  const rawRange = latest.high - latest.low;
  const upperWick = latest.high - Math.max(latest.open, latest.close);
  const lowerWick = Math.min(latest.open, latest.close) - latest.low;

  // Candlestick patterns on latest bar
  if (
    prev.close < prev.open &&
    latest.close > latest.open &&
    latest.open <= prev.close * 1.002 &&
    latest.close >= prev.open * 0.998 &&
    body > prevBody * 0.8
  ) {
    patterns.push({
      id: "bullish-engulfing",
      title: "Bullish Engulfing Candle",
      bias: "bullish",
      date: latest.time,
      signalStrength: "HIGH CONVICTION REVERSAL",
      explanation:
        "Latest green candle completely engulfed the prior red body, signaling buyers overwhelmed selling pressure near support.",
    });
  } else if (
    prev.close > prev.open &&
    latest.close < latest.open &&
    latest.open >= prev.close * 0.998 &&
    latest.close <= prev.open * 1.002 &&
    body > prevBody * 0.8
  ) {
    patterns.push({
      id: "bearish-engulfing",
      title: "Bearish Engulfing Candle",
      bias: "bearish",
      date: latest.time,
      signalStrength: "HIGH CONVICTION REVERSAL",
      explanation:
        "Latest red candle engulfed the prior bullish body, indicating overhead supply rejected the rally.",
    });
  }

  if (
    rawRange > 0 &&
    lowerWick > 0 &&
    lowerWick >= body * 2 &&
    upperWick <= rawRange * 0.25
  ) {
    patterns.push({
      id: "hammer-wick",
      title: "Hammer / Lower-Wick Absorption",
      bias: "bullish",
      date: latest.time,
      signalStrength: "SUPPORT DEFENDED",
      explanation:
        "Long lower shadow shows intraday dips were aggressively bought before the close.",
    });
  } else if (
    rawRange > 0 &&
    upperWick > 0 &&
    upperWick >= body * 2 &&
    lowerWick <= rawRange * 0.25
  ) {
    patterns.push({
      id: "shooting-star",
      title: "Shooting Star / Upper Rejection",
      bias: "bearish",
      date: latest.time,
      signalStrength: "RESISTANCE REJECTION",
      explanation:
        "Long upper shadow shows intraday breakout attempts faded into the close.",
    });
  } else if (rawRange > 0 && body <= rawRange * 0.14) {
    patterns.push({
      id: "doji",
      title: "Doji Indecision Equilibrium",
      bias: "neutral",
      date: latest.time,
      signalStrength: "BREAKOUT WATCH",
      explanation:
        "Open and close settled nearly flat — watch the next bar's high/low breach for directional expansion.",
    });
  }

  // EMA-12 / EMA-26 most recent crossover (scan backward from latest bar)
  const ema12 = data.indicators.ema12;
  const ema26 = data.indicators.ema26;
  const n = Math.min(ema12.length, ema26.length);
  for (let i = n - 1; i >= Math.max(1, n - 5); i--) {
    const p12 = ema12[i - 1];
    const p26 = ema26[i - 1];
    const c12 = ema12[i];
    const c26 = ema26[i];
    if (p12 != null && p26 != null && c12 != null && c26 != null) {
      if (p12 <= p26 && c12 > c26) {
        patterns.push({
          id: "ema-bull-cross",
          title: "EMA 12/26 Bullish Crossover",
          bias: "bullish",
          date: bars[bars.length - (n - i)]?.time ?? latest.time,
          signalStrength: "MOMENTUM SHIFT",
          explanation:
            "Fast 12-period EMA crossed above the 26-period EMA, signaling accelerating upside momentum.",
        });
        break;
      }
      if (p12 >= p26 && c12 < c26) {
        patterns.push({
          id: "ema-bear-cross",
          title: "EMA 12/26 Bearish Crossover",
          bias: "bearish",
          date: bars[bars.length - (n - i)]?.time ?? latest.time,
          signalStrength: "MOMENTUM WEAKENING",
          explanation:
            "Fast 12-period EMA crossed below the 26-period EMA, highlighting short-term downward pressure.",
        });
        break;
      }
    }
  }

  // Bollinger Squeeze / Breakout
  const bUp = data.indicators.bollingerUpper[data.indicators.bollingerUpper.length - 1];
  const bLow = data.indicators.bollingerLower[data.indicators.bollingerLower.length - 1];
  const bMid = data.indicators.bollingerMiddle[data.indicators.bollingerMiddle.length - 1];
  if (bUp != null && bLow != null && bMid != null && bMid > 0) {
    const widthPct = ((bUp - bLow) / bMid) * 100;
    if (widthPct < 4.5) {
      patterns.push({
        id: "bb-squeeze",
        title: `Bollinger Volatility Squeeze (${widthPct.toFixed(1)}% width)`,
        bias: "neutral",
        date: latest.time,
        signalStrength: "EXPANSION PENDING",
        explanation:
          "Bollinger bands compressed tightly below 4.5% bandwidth, a classic precursor to a sharp directional move.",
      });
    } else if (latest.close > bUp) {
      patterns.push({
        id: "bb-upper-breakout",
        title: "Upper Bollinger Band Breakout",
        bias: "bullish",
        date: latest.time,
        signalStrength: "TREND EXPANSION",
        explanation:
          "Price closed above the +2σ Upper Bollinger Band with strong trend velocity (watch for brief pullbacks to mid-band).",
      });
    } else if (latest.close < bLow) {
      patterns.push({
        id: "bb-lower-stretch",
        title: "Lower Bollinger Oversold Stretch",
        bias: "bearish",
        date: latest.time,
        signalStrength: "EXTENDED DOWNSIDE",
        explanation:
          "Price pierced the -2σ Lower Bollinger Band; downside momentum is heavy though mean-reversion bounces often trigger nearby.",
      });
    }
  }

  // Volume Surge Confirmation (latest bar vs prior comparable bars in the same interval)
  const barVolRatio = computeBarVolumeRatio(bars);
  if (barVolRatio !== null && barVolRatio >= 1.35) {
    patterns.push({
      id: "volume-surge",
      title: `Institutional Volume Surge (${barVolRatio.toFixed(2)}x Avg)`,
      bias: latest.close >= latest.open ? "bullish" : "bearish",
      date: latest.time,
      signalStrength: "VOLUME CONFIRMED",
      explanation: `Latest bar volume runs ${barVolRatio.toFixed(2)}x the prior comparable bar average, validating high trader participation on this move.`,
    });
  }

  if (patterns.length === 0) {
    patterns.push({
      id: "range-consolidation",
      title: "Measured Range Consolidation",
      bias: "neutral",
      date: latest.time,
      signalStrength: "COILED STRUCTURE",
      explanation:
        "No extreme reversal bar fired on the final session; price is respecting existing Pivot and Support/Resistance bounds.",
    });
  }

  return patterns;
}

export function InteractivePriceChart({
  data,
  timeframe,
  onTimeframeChange,
  loading,
  liveEnabled = false,
  onToggleLive,
  liveEvent,
  liveStatus = "off",
}: {
  data: StockDetailPayload;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  loading: boolean;
  liveEnabled?: boolean;
  onToggleLive?: () => void;
  liveEvent?: LiveMarketStreamEvent | null;
  liveStatus?: "off" | "connecting" | "streaming" | "reconnecting";
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [chartMode, setChartMode] = useState<"candles" | "heikin" | "line">("candles");
  const [drawTool, setDrawTool] = useState<"crosshair" | "trendline" | "priceline">("crosshair");
  const [showSma20, setShowSma20] = useState(true);
  const [showSma50, setShowSma50] = useState(true);
  const [showSma200, setShowSma200] = useState(false);
  const [showEmaCross, setShowEmaCross] = useState(false);
  const [showBollinger, setShowBollinger] = useState(false);
  const [showFib, setShowFib] = useState(false);
  const [showPivots, setShowPivots] = useState(false);
  const [showVwap, setShowVwap] = useState(true);
  const [showMlCone, setShowMlCone] = useState(true);
  const [showRsiPane, setShowRsiPane] = useState(false);
  const [showMacdPane, setShowMacdPane] = useState(false);

  const [pendingPoint, setPendingPoint] = useState<{ idx: number; price: number } | null>(null);
  const [trendlines, setTrendlines] = useState<
    Array<{ id: string; i1: number; p1: number; i2: number; p2: number }>
  >([]);
  const [priceLines, setPriceLines] = useState<Array<{ id: string; price: number }>>([]);
  const [lastDatasetKey, setLastDatasetKey] = useState<string>(
    `${data.quote.symbol}:${timeframe}`
  );
  const [lastSymbol, setLastSymbol] = useState<string>(data.quote.symbol);

  const currentDatasetKey = `${data.quote.symbol}:${timeframe}`;
  if (lastDatasetKey !== currentDatasetKey) {
    setLastDatasetKey(currentDatasetKey);
    setPendingPoint(null);
    setTrendlines([]);
    setHoverIdx(null);
  }
  if (lastSymbol !== data.quote.symbol) {
    setLastSymbol(data.quote.symbol);
    setPriceLines([]);
  }

  const matchingLive =
    liveEnabled && liveEvent && liveEvent.tick.symbol === data.quote.symbol
      ? liveEvent
      : null;
  const useLive1mBars = Boolean(
    matchingLive && timeframe === "1D" && matchingLive.bars.length >= 2
  );

  const rawBars = useMemo(() => {
    if (useLive1mBars && matchingLive) {
      return matchingLive.bars;
    }
    if (matchingLive && data.bars.length > 0) {
      const next = [...data.bars];
      const last = next[next.length - 1];
      const lp = matchingLive.tick.price;
      next[next.length - 1] = {
        ...last,
        close: lp,
        high: Math.max(last.high, lp),
        low: Math.min(last.low, lp),
      };
      return next;
    }
    return data.bars;
  }, [data.bars, matchingLive, useLive1mBars]);

  const activeIndicators = useMemo(
    () => (useLive1mBars ? computeIndicators(rawBars) : data.indicators),
    [data.indicators, rawBars, useLive1mBars]
  );

  const activeVwapSeries = useMemo(() => {
    if (useLive1mBars && matchingLive) {
      return matchingLive.vwapSeries;
    }
    if (timeframe === "1D" || timeframe === "1W") {
      return computeSessionVwap(rawBars).series;
    }
    return [] as (number | null)[];
  }, [matchingLive, rawBars, timeframe, useLive1mBars]);

  const displayBars = useMemo(
    () => (chartMode === "heikin" ? computeHeikinAshi(rawBars) : rawBars),
    [chartMode, rawBars]
  );

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < displayBars.length
      ? hoverIdx
      : displayBars.length - 1;

  const activeBar = rawBars[activeIdx];
  const prevActiveBar = activeIdx > 0 ? rawBars[activeIdx - 1] : null;
  const firstBar = rawBars[0];
  const displayPrice =
    hoverIdx === null && matchingLive
      ? matchingLive.tick.price
      : activeBar?.close ?? data.quote.price;
  const periodChange =
    hoverIdx === null && matchingLive && timeframe === "1D"
      ? matchingLive.tick.change
      : firstBar && firstBar.close > 0
        ? displayPrice - firstBar.close
        : data.quote.change;
  const periodPct =
    hoverIdx === null && matchingLive && timeframe === "1D"
      ? matchingLive.tick.changePercent
      : firstBar && firstBar.close > 0
        ? (periodChange / firstBar.close) * 100
        : data.quote.changePercent;
  const barChgPct =
    activeBar && prevActiveBar && prevActiveBar.close > 0
      ? ((activeBar.close - prevActiveBar.close) / prevActiveBar.close) * 100
      : null;
  const positive = periodChange >= 0;
  const strokeColor = positive ? "#34D399" : "#F87171";

  const pivots = useMemo(() => computeClassicPivots(rawBars), [rawBars]);
  const h30 =
    data.mlForecast?.horizons.find((h) => h.horizonDays === 30) ??
    data.mlForecast?.horizons[0];

  const rsiSlice = useMemo(
    () => activeIndicators.rsi14.slice(-rawBars.length),
    [activeIndicators.rsi14, rawBars.length]
  );
  const macdSlice = useMemo(
    () => activeIndicators.macd.slice(-rawBars.length),
    [activeIndicators.macd, rawBars.length]
  );
  const macdSigSlice = useMemo(
    () => activeIndicators.macdSignal.slice(-rawBars.length),
    [activeIndicators.macdSignal, rawBars.length]
  );
  const macdHistSlice = useMemo(
    () => activeIndicators.macdHistogram.slice(-rawBars.length),
    [activeIndicators.macdHistogram, rawBars.length]
  );
  const atrSlice = useMemo(
    () => activeIndicators.atr14.slice(-rawBars.length),
    [activeIndicators.atr14, rawBars.length]
  );

  const chart = useMemo(() => {
    const plotW = showMlCone && h30 && h30.confidence !== "insufficient" ? 560 : 648;
    const mlEndX = 648;
    const padX = 10;
    const padTop = 14;
    const priceBottom = 186;
    const volTop = 194;
    const volBottom = 228;
    const rsiTop = 240;
    const rsiBottom = 286;
    const macdTop = showRsiPane ? 298 : 240;
    const macdBottom = showRsiPane ? 344 : 286;
    const totalHeight = showMacdPane
      ? macdBottom + 10
      : showRsiPane
        ? rsiBottom + 10
        : volBottom + 10;

    if (displayBars.length < 2) {
      return {
        plotW,
        mlEndX,
        padX,
        padTop,
        priceBottom,
        volBottom,
        rsiTop,
        rsiBottom,
        macdTop,
        macdBottom,
        totalHeight,
        linePath: "",
        areaPath: "",
        sma20Path: "",
        sma50Path: "",
        sma200Path: "",
        ema12Path: "",
        ema26Path: "",
        bbUpperPath: "",
        bbLowerPath: "",
        bbBandPath: "",
        vwapPath: "",
        rsiPath: "",
        macdPath: "",
        macdSigPath: "",
        macdHistBars: [] as Array<{ x: number; y: number; h: number; w: number; up: boolean }>,
        macdZeroY: macdTop + 23,
        fibLevels: [] as Array<{ label: string; price: number; y: number; isGolden: boolean }>,
        points: [] as Array<{ x: number; y: number }>,
        candles: [] as Array<{
          x: number;
          wickTop: number;
          wickBot: number;
          bodyTop: number;
          bodyH: number;
          width: number;
          up: boolean;
        }>,
        volumes: [] as Array<{ x: number; y: number; h: number; width: number; up: boolean }>,
        minPrice: 0,
        maxPrice: 0,
        midPrice: 0,
        span: 1,
        xAt: (i: number) => padX + i,
        yAt: () => padTop,
        mlCone: null as null | {
          polyPoints: string;
          lastX: number;
          lastY: number;
          bearY: number;
          baseY: number;
          bullY: number;
          bearPrice: number;
          basePrice: number;
          bullPrice: number;
        },
      };
    }

    const n = displayBars.length;
    const sma20Slice = activeIndicators.sma20.slice(-n);
    const sma50Slice = activeIndicators.sma50.slice(-n);
    const sma200Slice = activeIndicators.sma200.slice(-n);
    const ema12Slice = activeIndicators.ema12.slice(-n);
    const ema26Slice = activeIndicators.ema26.slice(-n);
    const bbUpSlice = activeIndicators.bollingerUpper.slice(-n);
    const bbLowSlice = activeIndicators.bollingerLower.slice(-n);
    const vwapSlice = activeVwapSeries.slice(-n);

    const values: number[] = [];
    let swingHigh = -Infinity;
    let swingLow = Infinity;
    displayBars.forEach((b, i) => {
      swingHigh = Math.max(swingHigh, rawBars[i].high);
      swingLow = Math.min(swingLow, rawBars[i].low);
      if (chartMode === "line") {
        values.push(b.close);
        if (showFib) {
          values.push(rawBars[i].high, rawBars[i].low);
        }
      } else {
        values.push(b.high, b.low);
      }
      if (showSma20 && sma20Slice[i] != null) values.push(sma20Slice[i]!);
      if (showSma50 && sma50Slice[i] != null) values.push(sma50Slice[i]!);
      if (showSma200 && sma200Slice[i] != null) values.push(sma200Slice[i]!);
      if (showEmaCross) {
        if (ema12Slice[i] != null) values.push(ema12Slice[i]!);
        if (ema26Slice[i] != null) values.push(ema26Slice[i]!);
      }
      if (showBollinger) {
        if (bbUpSlice[i] != null) values.push(bbUpSlice[i]!);
        if (bbLowSlice[i] != null) values.push(bbLowSlice[i]!);
      }
      if (showVwap && vwapSlice[i] != null) {
        values.push(vwapSlice[i]!);
      }
    });
    if (showMlCone && h30 && h30.confidence !== "insufficient") {
      values.push(h30.bearPrice, h30.bullPrice);
    }
    if (showPivots && pivots) {
      values.push(pivots.r1, pivots.s1);
    }
    priceLines.forEach((pl) => values.push(pl.price));

    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = Math.max(0.01, max - min);
    const plotH = priceBottom - padTop;

    const xAt = (i: number) => padX + (i / (n - 1)) * plotW;
    const yAt = (v: number) => padTop + plotH - ((v - min) / span) * plotH;

    const points = displayBars.map((b, i) => ({ x: xAt(i), y: yAt(b.close) }));
    const linePath = points
      .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(" ");
    const areaPath = `${linePath} L${points[points.length - 1].x.toFixed(1)} ${priceBottom.toFixed(1)} L${points[0].x.toFixed(1)} ${priceBottom.toFixed(1)} Z`;

    const buildPath = (slice: (number | null)[], yMapper: (v: number) => number) => {
      let path = "";
      let pen = false;
      slice.forEach((v, i) => {
        if (v == null || !Number.isFinite(v)) {
          pen = false;
          return;
        }
        path += `${pen ? " L" : "M"}${xAt(i).toFixed(1)} ${yMapper(v).toFixed(1)}`;
        pen = true;
      });
      return path;
    };

    // Bollinger fill polygon
    let bbBandPath = "";
    if (showBollinger) {
      const upperPts: string[] = [];
      const lowerPts: string[] = [];
      for (let i = 0; i < n; i++) {
        if (bbUpSlice[i] != null && bbLowSlice[i] != null) {
          upperPts.push(`${xAt(i).toFixed(1)},${yAt(bbUpSlice[i]!).toFixed(1)}`);
          lowerPts.unshift(`${xAt(i).toFixed(1)},${yAt(bbLowSlice[i]!).toFixed(1)}`);
        }
      }
      if (upperPts.length >= 2) {
        bbBandPath = `M${upperPts.join(" L")} L${lowerPts.join(" L")} Z`;
      }
    }

    const barWidth = Math.max(1.5, Math.min(7.5, (plotW / n) * 0.66));
    const maxVol = Math.max(1, ...rawBars.map((b) => b.volume || 0));

    const candles = displayBars.map((b, i) => {
      const x = xAt(i);
      const yOpen = yAt(b.open);
      const yClose = yAt(b.close);
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
      return {
        x,
        wickTop: yAt(b.high),
        wickBot: yAt(b.low),
        bodyTop,
        bodyH,
        width: barWidth,
        up: b.close >= b.open,
      };
    });

    const volH = volBottom - volTop;
    const volumes = rawBars.map((b, i) => {
      const hVal = Math.max(1, ((b.volume || 0) / maxVol) * volH);
      return {
        x: xAt(i) - barWidth / 2,
        y: volBottom - hVal,
        h: hVal,
        width: barWidth,
        up: b.close >= b.open,
      };
    });

    // Auto-Fibonacci retracement over visible swing range
    const fibRatios = [
      { ratio: 0, label: "0% High", isGolden: false },
      { ratio: 0.236, label: "23.6%", isGolden: false },
      { ratio: 0.382, label: "38.2%", isGolden: true },
      { ratio: 0.5, label: "50.0%", isGolden: true },
      { ratio: 0.618, label: "61.8% Golden", isGolden: true },
      { ratio: 1, label: "100% Low", isGolden: false },
    ];
    const fibLevels =
      showFib && swingHigh > swingLow
        ? fibRatios.map((r) => {
            const p = swingHigh - (swingHigh - swingLow) * r.ratio;
            return {
              label: r.label,
              price: p,
              y: yAt(p),
              isGolden: r.isGolden,
            };
          })
        : [];

    // RSI path
    const yRsi = (v: number) => rsiTop + (rsiBottom - rsiTop) * (1 - v / 100);
    const rsiPath = showRsiPane ? buildPath(rsiSlice, yRsi) : "";

    // MACD path & histogram
    let macdPath = "";
    let macdSigPath = "";
    const macdHistBars: Array<{ x: number; y: number; h: number; w: number; up: boolean }> = [];
    let macdZeroY = macdTop + (macdBottom - macdTop) / 2;
    if (showMacdPane) {
      const mVals: number[] = [0];
      macdSlice.forEach((v) => v != null && mVals.push(v));
      macdSigSlice.forEach((v) => v != null && mVals.push(v));
      macdHistSlice.forEach((v) => v != null && mVals.push(v));
      const mMin = Math.min(...mVals);
      const mMax = Math.max(...mVals);
      const mSpan = Math.max(0.01, mMax - mMin);
      const yMacd = (v: number) =>
        macdTop + (macdBottom - macdTop) - ((v - mMin) / mSpan) * (macdBottom - macdTop);
      macdZeroY = yMacd(0);
      macdPath = buildPath(macdSlice, yMacd);
      macdSigPath = buildPath(macdSigSlice, yMacd);
      macdHistSlice.forEach((v, i) => {
        if (v == null) return;
        const yV = yMacd(v);
        macdHistBars.push({
          x: xAt(i) - barWidth / 2,
          y: Math.min(macdZeroY, yV),
          h: Math.max(1, Math.abs(yV - macdZeroY)),
          w: barWidth,
          up: v >= 0,
        });
      });
    }

    // ML 30D Forecast Cone on right edge of chart
    let mlCone = null;
    if (showMlCone && h30 && h30.confidence !== "insufficient") {
      const lastX = xAt(n - 1);
      const lastY = yAt(rawBars[n - 1].close);
      const bullY = yAt(h30.bullPrice);
      const baseY = yAt(h30.basePrice);
      const bearY = yAt(h30.bearPrice);
      mlCone = {
        polyPoints: `${lastX.toFixed(1)},${lastY.toFixed(1)} ${mlEndX},${bullY.toFixed(1)} ${mlEndX},${bearY.toFixed(1)}`,
        lastX,
        lastY,
        bearY,
        baseY,
        bullY,
        bearPrice: h30.bearPrice,
        basePrice: h30.basePrice,
        bullPrice: h30.bullPrice,
      };
    }

    return {
      plotW,
      mlEndX,
      padX,
      padTop,
      priceBottom,
      volBottom,
      rsiTop,
      rsiBottom,
      macdTop,
      macdBottom,
      totalHeight,
      linePath,
      areaPath,
      sma20Path: buildPath(sma20Slice, yAt),
      sma50Path: buildPath(sma50Slice, yAt),
      sma200Path: buildPath(sma200Slice, yAt),
      ema12Path: buildPath(ema12Slice, yAt),
      ema26Path: buildPath(ema26Slice, yAt),
      bbUpperPath: buildPath(bbUpSlice, yAt),
      bbLowerPath: buildPath(bbLowSlice, yAt),
      bbBandPath,
      vwapPath:
        showVwap && vwapSlice.length > 0 ? buildPath(vwapSlice, yAt) : "",
      rsiPath,
      macdPath,
      macdSigPath,
      macdHistBars,
      macdZeroY,
      fibLevels,
      points,
      candles,
      volumes,
      minPrice: min,
      maxPrice: max,
      midPrice: (min + max) / 2,
      span,
      xAt,
      yAt,
      mlCone,
    };
  }, [
    chartMode,
    activeIndicators.bollingerLower,
    activeIndicators.bollingerUpper,
    activeIndicators.ema12,
    activeIndicators.ema26,
    activeIndicators.sma20,
    activeIndicators.sma200,
    activeIndicators.sma50,
    activeVwapSeries,
    displayBars,
    h30,
    macdHistSlice,
    macdSigSlice,
    macdSlice,
    pivots,
    priceLines,
    rawBars,
    rsiSlice,
    showBollinger,
    showEmaCross,
    showFib,
    showMacdPane,
    showMlCone,
    showPivots,
    showRsiPane,
    showSma20,
    showSma200,
    showSma50,
    showVwap,
  ]);

  const activePoint = chart.points[activeIdx];
  const hoveredRsi = rsiSlice[activeIdx];
  const hoveredMacd = macdSlice[activeIdx];
  const hoveredAtr = atrSlice[activeIdx];

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (drawTool === "crosshair" || displayBars.length < 2) return;
    const { x: svgX, y: svgY } = clientToSvgCoords(
      e.currentTarget,
      e.clientX,
      e.clientY,
      720,
      chart.totalHeight
    );
    if (
      svgX < chart.padX ||
      svgX > chart.padX + chart.plotW ||
      svgY < chart.padTop ||
      svgY > chart.priceBottom
    ) {
      return;
    }

    const plotH = chart.priceBottom - chart.padTop;
    const clampedRatio = Math.max(0, Math.min(1, (svgY - chart.padTop) / plotH));
    const clickedPrice =
      chart.maxPrice - clampedRatio * chart.span;
    const clampedIdx = Math.max(
      0,
      Math.min(
        displayBars.length - 1,
        Math.round(((svgX - chart.padX) / chart.plotW) * (displayBars.length - 1))
      )
    );

    if (drawTool === "priceline") {
      setPriceLines((prev) => [
        ...prev.slice(-4),
        { id: `pl-${Date.now()}`, price: clickedPrice },
      ]);
    } else if (drawTool === "trendline") {
      if (!pendingPoint) {
        setPendingPoint({ idx: clampedIdx, price: clickedPrice });
      } else {
        setTrendlines((prev) => [
          ...prev.slice(-4),
          {
            id: `tl-${Date.now()}`,
            i1: pendingPoint.idx,
            p1: pendingPoint.price,
            i2: clampedIdx,
            p2: clickedPrice,
          },
        ]);
        setPendingPoint(null);
      }
    }
  };

  return (
    <section className="p-5 sm:p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4">
      {/* Live / Hovered Price Strip */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-baseline gap-3 flex-wrap">
            <span className="font-headline text-[32px] sm:text-[34px] leading-10 text-[#F1F5F9] tabular-nums">
              {formatCurrency(displayPrice, data.quote.currency)}
            </span>
            <span
              className={`font-mono text-[13px] font-bold px-2.5 py-0.5 rounded-full tabular-nums ${
                positive
                  ? "bg-[#064E3B] text-[#34D399]"
                  : "bg-[#450A0A] text-[#F87171]"
              }`}
            >
              {formatSignedCurrency(periodChange, data.quote.currency)} ({formatSignedPct(periodPct)})
            </span>
            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#171F2B] border border-[#273244] text-[#22D3EE]">
              {data.quote.exchange} · {data.quote.currency}
            </span>
            {onToggleLive && (
              <button
                type="button"
                onClick={onToggleLive}
                className={`cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border font-mono text-[11px] font-bold transition-colors ${
                  liveEnabled
                    ? "bg-[#064E3B] border-[#34D399]/60 text-[#34D399]"
                    : "bg-[#171F2B] border-[#273244] text-[#94A3B8] hover:text-[#F1F5F9]"
                }`}
                title="Stream live intraday updates & online VWAP/ORB forecast"
              >
                <Radio
                  className={`w-3 h-3 ${liveEnabled ? "animate-pulse text-[#34D399]" : ""}`}
                />
                <span>
                  {liveEnabled
                    ? liveStatus === "connecting"
                      ? "CONNECTING"
                      : liveStatus === "reconnecting"
                        ? "RECONNECTING"
                        : "LIVE SESSION"
                    : "LIVE OFF"}
                </span>
              </button>
            )}
            <span className="font-mono text-[12px] text-[#94A3B8]">
              {activeBar ? `${activeBar.time} · ${timeframe}` : timeframe}
            </span>
          </div>
          <span className="font-body text-[12px] text-[#94A3B8]">
            {matchingLive ? (
              <>
                <span className="text-[#34D399] font-mono">
                  {matchingLive.tick.feedSource.toUpperCase()}
                </span>{" "}
                · {matchingLive.tick.marketSessionLabel} ({matchingLive.exchangeTimeLabel}) ·{" "}
                {matchingLive.tick.latencyMs != null
                  ? `${matchingLive.tick.latencyMs}ms · `
                  : ""}
              </>
            ) : (
              <>
                Groww · Angel One · Upstox Terminal · {rawBars.length} validated bars ({data.source.toUpperCase()}) ·{" "}
              </>
            )}
            As of{" "}
            {matchingLive
              ? matchingLive.tick.timestamp.slice(11, 19) + " UTC"
              : data.dataQuality?.dataAsOf ?? rawBars[rawBars.length - 1]?.time ?? "Latest"}
          </span>
        </div>

        {/* Chart Mode + Drawing Tools */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Chart candle mode"
            className="inline-flex items-center p-0.5 rounded-full bg-[#171F2B] border border-[#273244]"
          >
            {(
              [
                ["candles", "Candles"],
                ["heikin", "Heikin-Ashi"],
                ["line", "Line"],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setChartMode(mode)}
                className={`cursor-pointer px-2.5 py-1 rounded-full font-mono text-[11px] font-bold transition-colors ${
                  chartMode === mode
                    ? "bg-[#B45309] text-white"
                    : "text-[#94A3B8] hover:text-[#F1F5F9]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div
            role="group"
            aria-label="Interactive drawing tools"
            className="inline-flex items-center gap-1 p-0.5 rounded-full bg-[#171F2B] border border-[#273244]"
          >
            <button
              type="button"
              title="Crosshair OHLCV Inspector"
              onClick={() => {
                setDrawTool("crosshair");
                setPendingPoint(null);
              }}
              className={`cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-mono text-[11px] transition-colors ${
                drawTool === "crosshair"
                  ? "bg-[#22D3EE]/15 text-[#22D3EE]"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Inspect</span>
            </button>
            <button
              type="button"
              title="Draw 2-Point Trendline on chart"
              onClick={() => {
                setDrawTool("trendline");
                setPendingPoint(null);
              }}
              className={`cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-mono text-[11px] transition-colors ${
                drawTool === "trendline"
                  ? "bg-[#F59E0B]/20 text-[#F59E0B]"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Trendline</span>
            </button>
            <button
              type="button"
              title="Drop horizontal Target / Stop-Loss level on chart"
              onClick={() => {
                setDrawTool("priceline");
                setPendingPoint(null);
              }}
              className={`cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-mono text-[11px] transition-colors ${
                drawTool === "priceline"
                  ? "bg-[#34D399]/20 text-[#34D399]"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              <Minus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Price Line</span>
            </button>
            {(trendlines.length > 0 || priceLines.length > 0 || pendingPoint) && (
              <button
                type="button"
                title="Clear custom chart drawings"
                onClick={() => {
                  setTrendlines([]);
                  setPriceLines([]);
                  setPendingPoint(null);
                }}
                className="cursor-pointer inline-flex items-center gap-1 px-2 py-1 rounded-full font-mono text-[11px] text-[#F87171] hover:bg-[#450A0A]"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Clear ({trendlines.length + priceLines.length})</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Indicator & Predictive Overlay Selector Strip */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#64748B] mr-1">
          Overlays:
        </span>
        {(
          [
            ["SMA-20", showSma20, () => setShowSma20((v) => !v), "#F59E0B"],
            ["SMA-50", showSma50, () => setShowSma50((v) => !v), "#22D3EE"],
            ["SMA-200", showSma200, () => setShowSma200((v) => !v), "#A78BFA"],
            ["EMA 12/26", showEmaCross, () => setShowEmaCross((v) => !v), "#34D399"],
            ["Bollinger", showBollinger, () => setShowBollinger((v) => !v), "#38BDF8"],
            ["Auto-Fib", showFib, () => setShowFib((v) => !v), "#FBBF24"],
            ["VWAP", showVwap, () => setShowVwap((v) => !v), "#A855F7"],
            ["Pivots (PP/R1/S1)", showPivots, () => setShowPivots((v) => !v), "#FB7185"],
            ["ML 30D Cone", showMlCone, () => setShowMlCone((v) => !v), "#F59E0B"],
          ] as const
        ).map(([label, active, onClick, accent]) => (
          <button
            key={label}
            type="button"
            onClick={onClick}
            className={`cursor-pointer px-2.5 py-1 rounded-full border font-mono text-[11px] transition-colors ${
              active
                ? "bg-[#1F2937] text-[#F1F5F9]"
                : "bg-[#121821] border-[#273244] text-[#94A3B8] hover:text-[#F1F5F9]"
            }`}
            style={active ? { borderColor: accent, color: accent } : undefined}
          >
            {label}
          </button>
        ))}

        <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#64748B] ml-1 sm:ml-2 mr-1">
          Panes:
        </span>
        <button
          type="button"
          onClick={() => setShowRsiPane((v) => !v)}
          className={`cursor-pointer px-2.5 py-1 rounded-full border font-mono text-[11px] transition-colors ${
            showRsiPane
              ? "bg-[#1F2937] border-[#22D3EE] text-[#22D3EE]"
              : "bg-[#121821] border-[#273244] text-[#94A3B8] hover:text-[#F1F5F9]"
          }`}
        >
          RSI (14)
        </button>
        <button
          type="button"
          onClick={() => setShowMacdPane((v) => !v)}
          className={`cursor-pointer px-2.5 py-1 rounded-full border font-mono text-[11px] transition-colors ${
            showMacdPane
              ? "bg-[#1F2937] border-[#A78BFA] text-[#A78BFA]"
              : "bg-[#121821] border-[#273244] text-[#94A3B8] hover:text-[#F1F5F9]"
          }`}
        >
          MACD
        </button>
      </div>

      {drawTool !== "crosshair" && (
        <div className="px-3 py-1.5 rounded-lg bg-[#171F2B] border border-[#D97706]/50 font-mono text-[11px] text-[#F59E0B] flex items-center justify-between gap-2">
          <span>
            {drawTool === "trendline"
              ? pendingPoint
                ? "Trendline mode: Click second point on the chart to complete trend ray."
                : "Trendline mode: Click start point on the price chart."
              : "Price Line mode: Click any vertical level on the chart to pin a Target / Stop-Loss line."}
          </span>
          <button
            type="button"
            onClick={() => {
              setDrawTool("crosshair");
              setPendingPoint(null);
            }}
            className="cursor-pointer underline text-[#F1F5F9]"
          >
            Done
          </button>
        </div>
      )}

      {/* Interactive Chart SVG + Live OHLCV + Indicator Header */}
      <div className="relative rounded-xl bg-[#0B0F14] border border-[#273244] p-3 flex flex-col gap-2">
        {activeBar && (
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 px-1 font-mono text-[11px] tabular-nums">
            <span className="text-[#94A3B8]">
              O <span className="text-[#F1F5F9]">{activeBar.open.toFixed(2)}</span>
            </span>
            <span className="text-[#94A3B8]">
              H <span className="text-[#34D399]">{activeBar.high.toFixed(2)}</span>
            </span>
            <span className="text-[#94A3B8]">
              L <span className="text-[#F87171]">{activeBar.low.toFixed(2)}</span>
            </span>
            <span className="text-[#94A3B8]">
              C <span className="text-[#F1F5F9] font-bold">{activeBar.close.toFixed(2)}</span>
            </span>
            {barChgPct != null && (
              <span className={barChgPct >= 0 ? "text-[#34D399]" : "text-[#F87171]"}>
                {formatSignedPct(barChgPct)}
              </span>
            )}
            <span className="text-[#94A3B8]">
              Vol <span className="text-[#22D3EE]">{formatCompactNumber(activeBar.volume)}</span>
            </span>
            {hoveredRsi != null && (
              <span className="text-[#94A3B8]">
                RSI <span className="text-[#22D3EE]">{hoveredRsi.toFixed(1)}</span>
              </span>
            )}
            {hoveredMacd != null && (
              <span className="text-[#94A3B8]">
                MACD <span className="text-[#A78BFA]">{hoveredMacd.toFixed(2)}</span>
              </span>
            )}
            {hoveredAtr != null && (
              <span className="text-[#94A3B8]">
                ATR <span className="text-[#F59E0B]">{hoveredAtr.toFixed(2)}</span>
              </span>
            )}
          </div>
        )}

        <svg
          viewBox={`0 0 720 ${chart.totalHeight}`}
          className={`w-full select-none touch-none ${
            drawTool !== "crosshair" ? "cursor-crosshair" : ""
          }`}
          style={{
            height: showRsiPane && showMacdPane
              ? "22rem"
              : showRsiPane || showMacdPane
                ? "18.5rem"
                : "15.5rem",
          }}
          role="img"
          aria-label={`${data.quote.symbol} interactive predictive chart`}
          onClick={handleSvgClick}
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            if (displayBars.length < 2) return;
            const { x: svgX } = clientToSvgCoords(
              e.currentTarget,
              e.clientX,
              e.clientY,
              720,
              chart.totalHeight
            );
            const relX = Math.max(0, Math.min(1, (svgX - chart.padX) / chart.plotW));
            const idx = Math.round(relX * (displayBars.length - 1));
            setHoverIdx(idx);
          }}
        >
          <defs>
            <linearGradient id="stockmindAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.18" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          <line x1="10" y1="14" x2="648" y2="14" stroke="#273244" strokeDasharray="3 3" strokeWidth="0.7" />
          <line x1="10" y1="100" x2="648" y2="100" stroke="#273244" strokeDasharray="3 3" strokeWidth="0.7" />
          <line x1="10" y1="186" x2="648" y2="186" stroke="#273244" strokeWidth="0.8" />

          {/* Right Price Scale */}
          {chart.maxPrice > 0 && (
            <>
              <text x="654" y="18" fill="#94A3B8" fontSize="10" fontFamily="monospace">
                {chart.maxPrice.toFixed(2)}
              </text>
              <text x="654" y="103" fill="#94A3B8" fontSize="10" fontFamily="monospace">
                {chart.midPrice.toFixed(2)}
              </text>
              <text x="654" y="186" fill="#94A3B8" fontSize="10" fontFamily="monospace">
                {chart.minPrice.toFixed(2)}
              </text>
            </>
          )}

          {/* Bollinger Envelope */}
          {showBollinger && chart.bbBandPath && (
            <>
              <path d={chart.bbBandPath} fill="#38BDF8" opacity="0.08" />
              {chart.bbUpperPath && (
                <path d={chart.bbUpperPath} fill="none" stroke="#38BDF8" strokeWidth="1" strokeDasharray="2 2" opacity="0.7" />
              )}
              {chart.bbLowerPath && (
                <path d={chart.bbLowerPath} fill="none" stroke="#38BDF8" strokeWidth="1" strokeDasharray="2 2" opacity="0.7" />
              )}
            </>
          )}

          {/* Auto-Fibonacci Retracement Levels */}
          {showFib &&
            chart.fibLevels.map((lvl) => (
              <g key={lvl.label}>
                <line
                  x1="10"
                  y1={lvl.y}
                  x2="648"
                  y2={lvl.y}
                  stroke={lvl.isGolden ? "#FBBF24" : "#64748B"}
                  strokeWidth="0.9"
                  strokeDasharray="4 3"
                  opacity={lvl.isGolden ? "0.7" : "0.45"}
                />
                <text
                  x="14"
                  y={Math.max(22, lvl.y - 3)}
                  fill={lvl.isGolden ? "#FBBF24" : "#94A3B8"}
                  fontSize="9"
                  fontFamily="monospace"
                >
                  Fib {lvl.label} · {lvl.price.toFixed(2)}
                </text>
              </g>
            ))}

          {/* Classic Pivot / R1 / S1 Horizontal Levels */}
          {showPivots && pivots && (
            <>
              <line x1="10" y1={chart.yAt(pivots.r1)} x2="648" y2={chart.yAt(pivots.r1)} stroke="#F87171" strokeWidth="1" strokeDasharray="5 3" opacity="0.75" />
              <text x="585" y={Math.max(22, chart.yAt(pivots.r1) - 3)} fill="#F87171" fontSize="9" fontFamily="monospace">
                R1 {pivots.r1.toFixed(1)}
              </text>
              <line x1="10" y1={chart.yAt(pivots.pp)} x2="648" y2={chart.yAt(pivots.pp)} stroke="#22D3EE" strokeWidth="1" strokeDasharray="3 3" opacity="0.75" />
              <text x="585" y={Math.max(22, chart.yAt(pivots.pp) - 3)} fill="#22D3EE" fontSize="9" fontFamily="monospace">
                PP {pivots.pp.toFixed(1)}
              </text>
              <line x1="10" y1={chart.yAt(pivots.s1)} x2="648" y2={chart.yAt(pivots.s1)} stroke="#34D399" strokeWidth="1" strokeDasharray="5 3" opacity="0.75" />
              <text x="585" y={Math.max(22, chart.yAt(pivots.s1) - 3)} fill="#34D399" fontSize="9" fontFamily="monospace">
                S1 {pivots.s1.toFixed(1)}
              </text>
            </>
          )}

          {/* ML 30D Statistical Predictive Cone */}
          {chart.mlCone && (
            <g>
              <polygon
                points={chart.mlCone.polyPoints}
                fill="#F59E0B"
                opacity="0.14"
              />
              <line
                x1={chart.mlCone.lastX}
                y1={chart.mlCone.lastY}
                x2={chart.mlEndX}
                y2={chart.mlCone.bullY}
                stroke="#34D399"
                strokeWidth="1"
                strokeDasharray="3 2"
              />
              <line
                x1={chart.mlCone.lastX}
                y1={chart.mlCone.lastY}
                x2={chart.mlEndX}
                y2={chart.mlCone.baseY}
                stroke="#F59E0B"
                strokeWidth="1.4"
                strokeDasharray="4 2"
              />
              <line
                x1={chart.mlCone.lastX}
                y1={chart.mlCone.lastY}
                x2={chart.mlEndX}
                y2={chart.mlCone.bearY}
                stroke="#F87171"
                strokeWidth="1"
                strokeDasharray="3 2"
              />
              <circle cx={chart.mlEndX} cy={chart.mlCone.baseY} r="3" fill="#F59E0B" />
              <text x="654" y={Math.max(26, Math.min(182, chart.mlCone.baseY + 3))} fill="#F59E0B" fontSize="9.5" fontFamily="monospace" fontWeight="bold">
                30D:{chart.mlCone.basePrice.toFixed(0)}
              </text>
            </g>
          )}

          {/* Volume Histogram */}
          {chart.volumes.map((v, i) => (
            <rect
              key={`v-${i}`}
              x={v.x}
              y={v.y}
              width={v.width}
              height={v.h}
              fill={v.up ? "#34D399" : "#F87171"}
              opacity="0.32"
              rx="0.5"
            />
          ))}

          {/* Price Series (Candles / Heikin-Ashi / Line) */}
          {chartMode === "line" ? (
            <>
              {chart.areaPath && (
                <path d={chart.areaPath} fill="url(#stockmindAreaGrad)" />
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
            </>
          ) : (
            chart.candles.map((c, i) => {
              const color = c.up ? "#34D399" : "#F87171";
              return (
                <g key={`c-${i}`}>
                  <line
                    x1={c.x}
                    y1={c.wickTop}
                    x2={c.x}
                    y2={c.wickBot}
                    stroke={color}
                    strokeWidth="1.2"
                  />
                  <rect
                    x={c.x - c.width / 2}
                    y={c.bodyTop}
                    width={c.width}
                    height={c.bodyH}
                    fill={color}
                    rx="0.8"
                  />
                </g>
              );
            })
          )}

          {/* Moving Average Overlays */}
          {showSma20 && chart.sma20Path && (
            <path d={chart.sma20Path} fill="none" stroke="#F59E0B" strokeWidth="1.3" strokeDasharray="3 2" />
          )}
          {showSma50 && chart.sma50Path && (
            <path d={chart.sma50Path} fill="none" stroke="#22D3EE" strokeWidth="1.5" strokeDasharray="4 3" />
          )}
          {showSma200 && chart.sma200Path && (
            <path d={chart.sma200Path} fill="none" stroke="#A78BFA" strokeWidth="1.6" />
          )}
          {showEmaCross && chart.ema12Path && (
            <path d={chart.ema12Path} fill="none" stroke="#34D399" strokeWidth="1.2" />
          )}
          {showEmaCross && chart.ema26Path && (
            <path d={chart.ema26Path} fill="none" stroke="#FB7185" strokeWidth="1.2" />
          )}
          {showVwap && chart.vwapPath && (
            <path
              d={chart.vwapPath}
              fill="none"
              stroke="#A855F7"
              strokeWidth="1.6"
              strokeDasharray="5 2"
            />
          )}

          {/* User Drawn Horizontal Price Lines */}
          {priceLines.map((pl) => {
            const y = chart.yAt(pl.price);
            return (
              <g key={pl.id}>
                <line x1="10" y1={y} x2="648" y2={y} stroke="#34D399" strokeWidth="1.3" strokeDasharray="4 2" />
                <text x="654" y={Math.max(26, Math.min(182, y + 3))} fill="#34D399" fontSize="9.5" fontFamily="monospace">
                  {pl.price.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* User Drawn Trendlines */}
          {trendlines.map((tl) => {
            const x1 = chart.xAt(tl.i1);
            const y1 = chart.yAt(tl.p1);
            const x2 = chart.xAt(tl.i2);
            const y2 = chart.yAt(tl.p2);
            const deltaPct = tl.p1 > 0 ? ((tl.p2 - tl.p1) / tl.p1) * 100 : 0;
            return (
              <g key={tl.id}>
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#F59E0B" strokeWidth="1.8" />
                <circle cx={x1} cy={y1} r="3" fill="#F59E0B" />
                <circle cx={x2} cy={y2} r="3" fill="#F59E0B" />
                <text
                  x={(x1 + x2) / 2}
                  y={Math.max(20, (y1 + y2) / 2 - 6)}
                  fill="#F59E0B"
                  fontSize="9.5"
                  fontFamily="monospace"
                >
                  {formatSignedPct(deltaPct)}
                </text>
              </g>
            );
          })}
          {pendingPoint && (
            <circle
              cx={chart.xAt(pendingPoint.idx)}
              cy={chart.yAt(pendingPoint.price)}
              r="4"
              fill="#F59E0B"
            />
          )}

          {/* Synchronized RSI-14 Sub-Panel */}
          {showRsiPane && (
            <g>
              <line x1="10" y1={chart.rsiTop} x2="648" y2={chart.rsiTop} stroke="#273244" strokeWidth="0.8" />
              <line
                x1="10"
                y1={chart.rsiTop + (chart.rsiBottom - chart.rsiTop) * 0.3}
                x2="648"
                y2={chart.rsiTop + (chart.rsiBottom - chart.rsiTop) * 0.3}
                stroke="#F87171"
                strokeDasharray="2 2"
                strokeWidth="0.7"
                opacity="0.55"
              />
              <line
                x1="10"
                y1={chart.rsiTop + (chart.rsiBottom - chart.rsiTop) * 0.7}
                x2="648"
                y2={chart.rsiTop + (chart.rsiBottom - chart.rsiTop) * 0.7}
                stroke="#34D399"
                strokeDasharray="2 2"
                strokeWidth="0.7"
                opacity="0.55"
              />
              {chart.rsiPath && (
                <path d={chart.rsiPath} fill="none" stroke="#22D3EE" strokeWidth="1.5" />
              )}
              <text x="654" y={chart.rsiTop + 10} fill="#94A3B8" fontSize="9" fontFamily="monospace">
                RSI 70
              </text>
              <text x="654" y={chart.rsiBottom} fill="#94A3B8" fontSize="9" fontFamily="monospace">
                RSI 30
              </text>
            </g>
          )}

          {/* Synchronized MACD Sub-Panel */}
          {showMacdPane && (
            <g>
              <line x1="10" y1={chart.macdTop} x2="648" y2={chart.macdTop} stroke="#273244" strokeWidth="0.8" />
              <line x1="10" y1={chart.macdZeroY} x2="648" y2={chart.macdZeroY} stroke="#475569" strokeWidth="0.7" />
              {chart.macdHistBars.map((hb, idx) => (
                <rect
                  key={`mh-${idx}`}
                  x={hb.x}
                  y={hb.y}
                  width={hb.w}
                  height={hb.h}
                  fill={hb.up ? "#34D399" : "#F87171"}
                  opacity="0.55"
                />
              ))}
              {chart.macdPath && (
                <path d={chart.macdPath} fill="none" stroke="#22D3EE" strokeWidth="1.3" />
              )}
              {chart.macdSigPath && (
                <path d={chart.macdSigPath} fill="none" stroke="#F59E0B" strokeWidth="1.2" />
              )}
              <text x="654" y={chart.macdTop + 12} fill="#A78BFA" fontSize="9" fontFamily="monospace">
                MACD
              </text>
            </g>
          )}

          {/* Synchronized Crosshair across Main + Volume + RSI + MACD */}
          {activePoint && hoverIdx !== null && (
            <>
              <line
                x1={activePoint.x}
                y1="12"
                x2={activePoint.x}
                y2={chart.totalHeight - 6}
                stroke="#64748B"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r="4.5"
                fill={strokeColor}
                stroke="#121821"
                strokeWidth="2"
              />
            </>
          )}
        </svg>
      </div>

      {/* Groww / Upstox Timeframe Selector + Quick Diagnostics Strip */}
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
          {rawBars.length} bars · RSI-14:{" "}
          {data.technicalSummary.latestRsi?.toFixed(1) ?? "—"} · MACD:{" "}
          {data.technicalSummary.latestMacd !== null
            ? data.technicalSummary.latestMacd.toFixed(2)
            : "—"}{" "}
          · ATR:{" "}
          {hoveredAtr !== null && hoveredAtr !== undefined
            ? formatCurrency(hoveredAtr, data.quote.currency)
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
              title={`Current: ${formatCurrency(quote.price, quote.currency)}`}
            />
          </div>
          <div className="flex items-center justify-between font-mono text-[14px] font-medium text-[#F1F5F9] tabular-nums">
            <span>{formatCurrency(quote.dayLow, quote.currency)}</span>
            <span>{formatCurrency(quote.dayHigh, quote.currency)}</span>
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
              title={`Current: ${formatCurrency(quote.price, quote.currency)}`}
            />
          </div>
          <div className="flex items-center justify-between font-mono text-[14px] font-medium text-[#F1F5F9] tabular-nums">
            <span>{formatCurrency(quote.low52W, quote.currency)}</span>
            <span>{formatCurrency(quote.high52W, quote.currency)}</span>
          </div>
        </div>
      </div>

      {/* 4-column Key Day Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#273244]">
        <div className="p-3 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-0.5">
          <span className="font-label text-[12px] text-[#94A3B8]">Open</span>
          <span className="font-mono text-[14px] font-medium text-[#F1F5F9] tabular-nums">
            {formatCurrency(quote.open, quote.currency)}
          </span>
        </div>
        <div className="p-3 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-0.5">
          <span className="font-label text-[12px] text-[#94A3B8]">
            Prev. Close
          </span>
          <span className="font-mono text-[14px] font-medium text-[#F1F5F9] tabular-nums">
            {formatCurrency(quote.previousClose, quote.currency)}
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
    { label: "Market Cap", value: formatMarketCap(quote.marketCap, quote.currency) },
    {
      label: "P/E Ratio (TTM)",
      value: fundamentals.peRatio !== null ? `${fundamentals.peRatio.toFixed(1)}x` : "N/A",
    },
    {
      label: "Forward P/E",
      value: fundamentals.forwardPe !== null ? `${fundamentals.forwardPe.toFixed(1)}x` : "N/A",
    },
    {
      label: "P/B Ratio",
      value:
        fundamentals.pbRatio !== null && fundamentals.pbRatio !== undefined
          ? `${fundamentals.pbRatio.toFixed(2)}x`
          : "N/A",
    },
    {
      label: "EPS (TTM)",
      value: fundamentals.eps !== null ? formatCurrency(fundamentals.eps, quote.currency) : "N/A",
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
          ? quote.currency.toUpperCase() === "INR"
            ? `₹${Math.round(fundamentals.freeCashFlowB * 100).toLocaleString("en-IN")} Cr`
            : `${getCurrencySymbol(quote.currency)}${fundamentals.freeCashFlowB.toFixed(1)}B`
          : "N/A",
    },
    {
      label: "Beta (Volatility)",
      value: fundamentals.beta !== null ? fundamentals.beta.toFixed(2) : "N/A",
    },
    {
      label: quote.currency === "INR" ? "Exchange Listing" : "SEC CIK",
      value:
        quote.currency === "INR"
          ? `${quote.exchange} (INR)`
          : fundamentals.cik ?? "EDGAR-MAPPED",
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
  const signalCount = signals.length;
  const total = Math.max(1, signalCount);
  const bullCount = signals.filter((s) => s.bias === "bullish").length;
  const neutCount = signals.filter((s) => s.bias === "neutral").length;
  const bearCount = signals.filter((s) => s.bias === "bearish").length;

  const bullPct = signalCount > 0 ? Math.round((bullCount / total) * 100) : 0;
  const neutPct = signalCount > 0 ? Math.round((neutCount / total) * 100) : 0;
  const bearPct = signalCount > 0 ? Math.max(0, 100 - bullPct - neutPct) : 0;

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
                        {formatCurrency(h.bearPrice, data.quote.currency)}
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
                        {formatCurrency(h.basePrice, data.quote.currency)}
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
                        {formatCurrency(h.bullPrice, data.quote.currency)}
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
                      title={`Base projection: ${formatCurrency(h.basePrice, data.quote.currency)}`}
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

export type DockTab = "signals" | "forecast" | "calculator" | "fundamentals";

export function TraderPredictionToolkitCard({
  data,
  onApplyTradeLevel,
}: {
  data: StockDetailPayload;
  onApplyTradeLevel?: (kind: "sl" | "target", price: number) => void;
}) {
  const [selectedPatternId, setSelectedPatternId] = useState<string | null>(null);
  const [selectedSignalName, setSelectedSignalName] = useState<string | null>(null);

  const pivots = useMemo(() => computeClassicPivots(data.bars), [data.bars]);
  const patterns = useMemo(() => detectTraderPatterns(data), [data]);

  const { quote, technicalSummary } = data;
  const volRatio = computeBarVolumeRatio(data.bars);

  const bullVotes = technicalSummary.signals.filter((s) => s.bias === "bullish").length;
  const neutVotes = technicalSummary.signals.filter((s) => s.bias === "neutral").length;
  const bearVotes = technicalSummary.signals.filter((s) => s.bias === "bearish").length;
  const meterPos = clampPct(technicalSummary.score, -100, 100);

  return (
    <section
      id="trader-toolkit"
      className="p-6 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-[#F59E0B]" aria-hidden="true" />
          <h2 className="font-title text-[20px] font-bold text-[#F1F5F9]">
            Trader Prediction Toolkit (Pivot Levels · Pattern Scanner · Gauge)
          </h2>
        </div>
        <span className="font-mono text-[11px] px-2.5 py-0.5 rounded bg-[#171F2B] border border-[#273244] text-[#22D3EE]">
          CLICK ANY LEVEL TO LOAD R:R PLANNER
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 1. Multi-Indicator Consensus Meter */}
        <div className="lg:col-span-4 p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="font-label text-[12px] font-bold text-[#94A3B8]">
              TECHNICAL METER
            </span>
            <span className="font-mono text-[12px] font-bold text-[#F59E0B]">
              {technicalSummary.overallBias.toUpperCase()}
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="relative h-2.5 rounded-full bg-gradient-to-r from-[#EF4444] via-[#64748B] to-[#10B981]">
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-[#F1F5F9] border-2 border-[#0B0F14] shadow"
                style={{ left: `${meterPos}%` }}
                title={`Score: ${technicalSummary.score}`}
              />
            </div>
            <div className="flex justify-between font-mono text-[10px] text-[#94A3B8]">
              <span>STRONG SELL</span>
              <span>NEUTRAL</span>
              <span>STRONG BUY</span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center font-mono text-[11px]">
            <div className="p-2 rounded bg-[#0B0F14] border border-[#273244]">
              <div className="text-[#F87171]">SELL</div>
              <div className="font-bold text-[#F1F5F9]">{bearVotes}</div>
            </div>
            <div className="p-2 rounded bg-[#0B0F14] border border-[#273244]">
              <div className="text-[#94A3B8]">NEUT</div>
              <div className="font-bold text-[#F1F5F9]">{neutVotes}</div>
            </div>
            <div className="p-2 rounded bg-[#0B0F14] border border-[#273244]">
              <div className="text-[#34D399]">BUY</div>
              <div className="font-bold text-[#F1F5F9]">{bullVotes}</div>
            </div>
          </div>

          <div className="flex flex-col gap-1 pt-1 border-t border-[#273244]">
            {technicalSummary.signals.map((sig) => {
              const expanded = selectedSignalName === sig.name;
              return (
                <button
                  key={sig.name}
                  type="button"
                  onClick={() =>
                    setSelectedSignalName(expanded ? null : sig.name)
                  }
                  className="cursor-pointer w-full text-left p-2 rounded-lg hover:bg-[#121821] transition-colors flex flex-col gap-1"
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="text-[#CBD5E1] truncate">{sig.name}</span>
                    <span
                      className={
                        sig.bias === "bullish"
                          ? "text-[#34D399]"
                          : sig.bias === "bearish"
                            ? "text-[#F87171]"
                            : "text-[#94A3B8]"
                      }
                    >
                      {sig.value}
                    </span>
                  </div>
                  {expanded && (
                    <span className="font-body text-[11px] text-[#94A3B8]">
                      {sig.detail}
                    </span>
                  )}
                </button>
              );
            })}
            <div className="flex items-center justify-between px-2 pt-1 font-mono text-[11px] text-[#94A3B8]">
              <span>Bar Volume Ratio</span>
              <span
                className={
                  volRatio !== null && volRatio >= 1.2
                    ? "text-[#34D399]"
                    : "text-[#CBD5E1]"
                }
              >
                {volRatio !== null ? `${volRatio.toFixed(2)}x Avg` : "N/A"}
              </span>
            </div>
          </div>
        </div>

        {/* 2. Live Candlestick & Breakout Pattern Scanner */}
        <div className="lg:col-span-4 p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="font-label text-[12px] font-bold text-[#94A3B8]">
              PATTERN SCANNER ({patterns.length})
            </span>
            <Activity className="w-4 h-4 text-[#22D3EE]" aria-hidden="true" />
          </div>

          <div className="flex flex-col gap-2">
            {patterns.map((p) => {
              const isOpen = selectedPatternId === p.id || patterns.length <= 2;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    setSelectedPatternId(selectedPatternId === p.id ? null : p.id)
                  }
                  className="cursor-pointer text-left p-3 rounded-xl bg-[#121821] border border-[#273244] hover:border-[#475569] transition-colors flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-title text-[13px] font-bold text-[#F1F5F9]">
                      {p.title}
                    </span>
                    <span
                      className={`font-mono text-[10px] px-2 py-0.5 rounded-full uppercase ${
                        p.bias === "bullish"
                          ? "bg-[#064E3B] text-[#34D399]"
                          : p.bias === "bearish"
                            ? "bg-[#450A0A] text-[#F87171]"
                            : "bg-[#1F2937] text-[#94A3B8]"
                      }`}
                    >
                      {p.bias}
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-mono text-[10px] text-[#94A3B8]">
                    <span>{p.signalStrength}</span>
                    <span>{p.date}</span>
                  </div>
                  {isOpen && (
                    <p className="font-body text-[12px] text-[#94A3B8] pt-1 border-t border-[#273244]/70">
                      {p.explanation}
                    </p>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Classic & Fibonacci Pivot Matrix (Interactive SL / Target setters) */}
        <div className="lg:col-span-4 p-4 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="font-label text-[12px] font-bold text-[#94A3B8]">
              PIVOT MATRIX (CLASSIC · CLICK TO APPLY)
            </span>
            <Target className="w-4 h-4 text-[#34D399]" aria-hidden="true" />
          </div>

          {pivots ? (
            <div className="flex flex-col gap-1.5 font-mono text-[12px]">
              {(
                [
                  ["R3 Break", pivots.r3, "target", "#F87171"],
                  ["R2 Zone", pivots.r2, "target", "#F87171"],
                  ["R1 Resist", pivots.r1, "target", "#F87171"],
                  ["Pivot (PP)", pivots.pp, "target", "#22D3EE"],
                  ["S1 Support", pivots.s1, "sl", "#34D399"],
                  ["S2 Zone", pivots.s2, "sl", "#34D399"],
                  ["S3 Deep", pivots.s3, "sl", "#34D399"],
                ] as const
              ).map(([label, val, actionKind, color]) => (
                <div
                  key={label}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#121821] border border-[#273244]"
                >
                  <span className="text-[#94A3B8]">{label}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-bold tabular-nums" style={{ color }}>
                      {formatCurrency(val, quote.currency)}
                    </span>
                    {onApplyTradeLevel && (
                      <button
                        type="button"
                        onClick={() => onApplyTradeLevel(actionKind, Number(val.toFixed(2)))}
                        className="cursor-pointer px-2 py-0.5 rounded bg-[#1F2937] hover:bg-[#B45309] text-[10px] text-[#F1F5F9] transition-colors"
                      >
                        {actionKind === "sl" ? "Set SL" : "Set Target"}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-[#94A3B8]">
              Not enough sessions to derive Floor Pivot Levels.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

export interface ControlledTradePlan {
  symbol: string;
  entry: number;
  stopLoss: number;
  target: number;
}

export function TerminalQuickInspectorCard({
  data,
  saved,
  onToggleSave,
  activeTab,
  onTabChange,
  tradePlan,
  onTradePlanChange,
  liveEvent,
}: {
  data: StockDetailPayload;
  saved: boolean;
  onToggleSave: () => void;
  activeTab?: DockTab;
  onTabChange?: (tab: DockTab) => void;
  tradePlan?: ControlledTradePlan;
  onTradePlanChange?: (next: ControlledTradePlan) => void;
  liveEvent?: LiveMarketStreamEvent | null;
}) {
  const [internalTab, setInternalTab] = useState<DockTab>("signals");
  const tab = activeTab ?? internalTab;
  const setTab = (next: DockTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  const { quote, fundamentals, technicalSummary, analysis, mlForecast, dataQuality } = data;
  const h30 = mlForecast?.horizons.find((h) => h.horizonDays === 30) ?? mlForecast?.horizons[0];
  const h7 = mlForecast?.horizons.find((h) => h.horizonDays === 7);
  const pivotPoint = (quote.dayHigh + quote.dayLow + quote.previousClose) / 3;
  const latestAtr =
    data.indicators.atr14.slice().reverse().find((v) => v != null) ??
    quote.price * 0.02;

  const isInr = quote.currency.toUpperCase() === "INR";
  const currencySymbol = getCurrencySymbol(quote.currency);
  const defaultTargetForQuote = Number(
    (h30 && h30.confidence !== "insufficient"
      ? h30.basePrice
      : technicalSummary.resistanceLevel
    ).toFixed(2)
  );
  const defaultEntryForQuote = Number(quote.price.toFixed(2));
  const defaultSlForQuote = Number(
    Math.max(0.01, technicalSummary.supportLevel).toFixed(2)
  );

  const [capital, setCapital] = useState<number>(isInr ? 100000 : 10000);
  const [riskPct, setRiskPct] = useState<number>(2);
  const [localEntry, setLocalEntry] = useState<number>(defaultEntryForQuote);
  const [localSl, setLocalSl] = useState<number>(defaultSlForQuote);
  const [localTarget, setLocalTarget] = useState<number>(defaultTargetForQuote);

  // Sync defaults cleanly when ticker changes
  const [lastSymbol, setLastSymbol] = useState(quote.symbol);
  if (lastSymbol !== quote.symbol) {
    setLastSymbol(quote.symbol);
    setCapital(isInr ? 100000 : 10000);
    setLocalEntry(defaultEntryForQuote);
    setLocalSl(defaultSlForQuote);
    setLocalTarget(defaultTargetForQuote);
  }

  // Only consume controlled tradePlan when its symbol matches the currently displayed stock
  const matchingPlan =
    tradePlan && tradePlan.symbol === quote.symbol ? tradePlan : undefined;
  const effectiveEntry = matchingPlan ? matchingPlan.entry : localEntry;
  const effectiveSl = matchingPlan ? matchingPlan.stopLoss : localSl;
  const effectiveTarget = matchingPlan ? matchingPlan.target : localTarget;

  const setEntry = (val: number) => {
    setLocalEntry(val);
    onTradePlanChange?.({
      symbol: quote.symbol,
      entry: val,
      stopLoss: effectiveSl,
      target: effectiveTarget,
    });
  };
  const setSl = (val: number) => {
    setLocalSl(val);
    onTradePlanChange?.({
      symbol: quote.symbol,
      entry: effectiveEntry,
      stopLoss: val,
      target: effectiveTarget,
    });
  };
  const setTarget = (val: number) => {
    setLocalTarget(val);
    onTradePlanChange?.({
      symbol: quote.symbol,
      entry: effectiveEntry,
      stopLoss: effectiveSl,
      target: val,
    });
  };

  let tradePlanError: string | null = null;
  if (!Number.isFinite(capital) || capital <= 0) {
    tradePlanError = "Correction needed in Capital: must be greater than 0.";
  } else if (!Number.isFinite(riskPct) || riskPct <= 0) {
    tradePlanError = "Correction needed in Max Risk %: must be greater than 0.";
  } else if (!Number.isFinite(effectiveEntry) || effectiveEntry <= 0) {
    tradePlanError = "Correction needed in Entry: price must be greater than 0.";
  } else if (!Number.isFinite(effectiveSl) || effectiveSl <= 0) {
    tradePlanError = "Correction needed in Stop-Loss: price must be greater than 0.";
  } else if (!Number.isFinite(effectiveTarget) || effectiveTarget <= 0) {
    tradePlanError = "Correction needed in Target: price must be greater than 0.";
  } else if (effectiveSl >= effectiveEntry) {
    tradePlanError =
      "Correction needed in Stop-Loss: long stop-loss must be below Entry.";
  } else if (effectiveTarget <= effectiveEntry) {
    tradePlanError =
      "Correction needed in Target: long target must be above Entry.";
  }

  const riskPerShare = tradePlanError === null ? effectiveEntry - effectiveSl : 0;
  const rewardPerShare =
    tradePlanError === null ? effectiveTarget - effectiveEntry : 0;
  const rrRatio =
    tradePlanError === null && riskPerShare > 0
      ? rewardPerShare / riskPerShare
      : 0;
  const maxRiskBudget = (capital * riskPct) / 100;
  const rawQty =
    tradePlanError === null && riskPerShare > 0
      ? Math.floor(maxRiskBudget / riskPerShare)
      : 0;
  const maxAffordableQty =
    tradePlanError === null && effectiveEntry > 0
      ? Math.floor(capital / effectiveEntry)
      : 0;
  const suggestedQty = Math.max(0, Math.min(rawQty, maxAffordableQty));
  const projectedGain = suggestedQty * rewardPerShare;
  const projectedLoss = suggestedQty * riskPerShare;
  const volRatio = computeBarVolumeRatio(data.bars);

  return (
    <aside className="p-5 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-4 lg:sticky lg:top-[128px] lg:max-h-[calc(100vh-144px)] lg:overflow-y-auto">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#273244]">
        <div>
          <div className="font-mono text-[13px] font-bold text-[#F1F5F9]">
            {quote.symbol} · TERMINAL
          </div>
          <div className="font-body text-[11px] text-[#94A3B8]">
            {quote.exchange} · {quote.currency} · Research Only
          </div>
        </div>
        <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#171F2B] border border-[#273244] text-[#22D3EE]">
          {analysis.stance.toUpperCase()}
        </span>
      </div>

      {/* Groww / Angel One / Upstox 4-Tab Terminal Inspector */}
      <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#0B0F14] border border-[#273244]">
        {(
          [
            ["signals", "Levels"],
            ["forecast", "Predict"],
            ["calculator", "R:R Calc"],
            ["fundamentals", "Trust"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`cursor-pointer py-2 px-1 rounded-lg font-body text-[11px] font-bold transition-colors ${
              tab === id
                ? "bg-[#B45309] text-white"
                : "text-[#94A3B8] hover:text-[#F1F5F9]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "signals" ? (
        <div className="flex flex-col gap-2 text-[12.5px]">
          <div className="flex items-center justify-between py-1.5 border-b border-[#273244]/70">
            <span className="text-[#94A3B8]">Technical Bias</span>
            <span className="font-mono font-bold text-[#F1F5F9]">
              {technicalSummary.overallBias} ({technicalSummary.score})
            </span>
          </div>
          <div className="flex items-center justify-between py-1.5 border-b border-[#273244]/70">
            <span className="text-[#94A3B8]">RSI (14) · Bar Vol Ratio</span>
            <span className="font-mono text-[#22D3EE]">
              {technicalSummary.latestRsi != null
                ? technicalSummary.latestRsi.toFixed(1)
                : "N/A"}{" "}
              · {volRatio !== null ? `${volRatio.toFixed(2)}x` : "N/A"}
            </span>
          </div>
          <div className="flex items-center justify-between py-1.5 border-b border-[#273244]/70">
            <span className="text-[#94A3B8]">MACD / Signal</span>
            <span className="font-mono text-[#F1F5F9]">
              {technicalSummary.latestMacd != null
                ? `${technicalSummary.latestMacd.toFixed(2)} / ${
                    technicalSummary.latestMacdSignal?.toFixed(2) ?? "—"
                  }`
                : "N/A"}
            </span>
          </div>
          <div className="flex items-center justify-between py-1.5 border-b border-[#273244]/70">
            <span className="text-[#94A3B8]">Pivot Point · ATR-14</span>
            <span className="font-mono text-[#F1F5F9]">
              {formatCurrency(pivotPoint, quote.currency)} · {formatCurrency(latestAtr, quote.currency)}
            </span>
          </div>
          <div className="flex items-center justify-between py-1.5 border-b border-[#273244]/70">
            <span className="text-[#94A3B8]">SMA-50</span>
            <span className="font-mono text-[#F1F5F9]">
              {technicalSummary.latestSma50 != null
                ? formatCurrency(technicalSummary.latestSma50, quote.currency)
                : "N/A"}
            </span>
          </div>
          <div className="flex items-center justify-between py-1.5 border-b border-[#273244]/70">
            <span className="text-[#94A3B8]">Support (Floor)</span>
            <button
              type="button"
              onClick={() => {
                setSl(Number(technicalSummary.supportLevel.toFixed(2)));
                setTab("calculator");
              }}
              className="cursor-pointer font-mono font-bold text-[#34D399] hover:underline"
              title="Use Support as Stop-Loss in R:R Calc"
            >
              {formatCurrency(technicalSummary.supportLevel, quote.currency)}
            </button>
          </div>
          <div className="flex items-center justify-between py-1.5">
            <span className="text-[#94A3B8]">Resistance (Ceiling)</span>
            <button
              type="button"
              onClick={() => {
                setTarget(Number(technicalSummary.resistanceLevel.toFixed(2)));
                setTab("calculator");
              }}
              className="cursor-pointer font-mono font-bold text-[#F87171] hover:underline"
              title="Use Resistance as Target in R:R Calc"
            >
              {formatCurrency(technicalSummary.resistanceLevel, quote.currency)}
            </button>
          </div>
        </div>
      ) : tab === "forecast" ? (
        <div className="flex flex-col gap-3 text-[12.5px]">
          {liveEvent && liveEvent.tick.symbol === quote.symbol && (() => {
            const intra = liveEvent.intradayPrediction;
            const h15 = intra.horizons.find((h) => h.horizonMinutes === 15);
            const h60 = intra.horizons.find((h) => h.horizonMinutes === 60);
            return (
              <div className="p-3 rounded-xl bg-[#0B0F14] border border-[#34D399]/40 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10.5px] font-bold uppercase text-[#34D399]">
                    LIVE INTRADAY ({intra.regime})
                  </span>
                  <span className="font-mono text-[10.5px] px-1.5 py-0.5 rounded bg-[#171F2B] text-[#22D3EE]">
                    {intra.intradayBias}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono">
                  <div className="p-1.5 rounded bg-[#121821]">
                    <div className="text-[9.5px] text-[#94A3B8]">VWAP</div>
                    <div className="text-[#A855F7] font-bold">
                      {formatCurrency(intra.vwap, quote.currency)}
                    </div>
                    <div className="text-[9.5px] text-[#94A3B8]">
                      {formatSignedPct(intra.vwapDistancePct)}
                    </div>
                  </div>
                  <div className="p-1.5 rounded bg-[#121821]">
                    <div className="text-[9.5px] text-[#94A3B8]">15M ORB</div>
                    <div className="text-[#F1F5F9] font-bold truncate">
                      {intra.orbHigh != null ? formatCurrency(intra.orbHigh, quote.currency) : "N/A"}
                    </div>
                    <div className="text-[9.5px] text-[#22D3EE] truncate">
                      {intra.orbState}
                    </div>
                  </div>
                  <div className="p-1.5 rounded bg-[#121821]">
                    <div className="text-[9.5px] text-[#94A3B8]">VOL SURGE</div>
                    <div className="text-[#F59E0B] font-bold">
                      {intra.volumeSurgeRatio.toFixed(2)}x
                    </div>
                    <div className="text-[9.5px] text-[#94A3B8]">
                      Z {intra.vwapZScore.toFixed(2)}
                    </div>
                  </div>
                </div>
                {(h15 || h60) && (
                  <div className="flex flex-col gap-1.5 pt-1 border-t border-[#273244]/70 font-mono text-[11px]">
                    {h15 && h15.confidence !== "insufficient" && (
                      <div className="flex items-center justify-between">
                        <span className="text-[#94A3B8]">15m Target ({h15.probabilityUpPct}% Up)</span>
                        <span className="text-[#F1F5F9] font-bold">
                          {formatCurrency(h15.basePrice, quote.currency)} ({formatSignedPct(h15.baseReturnPct)})
                        </span>
                      </div>
                    )}
                    {h60 && h60.confidence !== "insufficient" && (
                      <div className="flex items-center justify-between">
                        <span className="text-[#94A3B8]">60m Range ({h60.probabilityUpPct}% Up)</span>
                        <span className="text-[#F59E0B] font-bold">
                          {formatCurrency(h60.bearPrice, quote.currency)} – {formatCurrency(h60.bullPrice, quote.currency)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
          {h30 && h30.confidence !== "insufficient" ? (
            <>
              <div className="p-3 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="font-label text-[11px] font-bold text-[#94A3B8]">
                    30-DAY STATISTICAL RANGE
                  </span>
                  <span className="font-mono text-[11px] text-[#22D3EE]">
                    {h30.confidence.toUpperCase()} CONF
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center font-mono">
                  <div className="p-2 rounded bg-[#0B0F14]">
                    <div className="text-[10px] text-[#F87171]">BEAR</div>
                    <div className="text-[11.5px] font-bold text-[#F1F5F9]">
                      {formatCurrency(h30.bearPrice, quote.currency)}
                    </div>
                  </div>
                  <div className="p-2 rounded bg-[#0B0F14] border border-[#D97706]/40">
                    <div className="text-[10px] text-[#F59E0B]">BASE</div>
                    <div className="text-[11.5px] font-bold text-[#F1F5F9]">
                      {formatCurrency(h30.basePrice, quote.currency)}
                    </div>
                  </div>
                  <div className="p-2 rounded bg-[#0B0F14]">
                    <div className="text-[10px] text-[#34D399]">BULL</div>
                    <div className="text-[11.5px] font-bold text-[#F1F5F9]">
                      {formatCurrency(h30.bullPrice, quote.currency)}
                    </div>
                  </div>
                </div>
              </div>
              {h7 && h7.confidence !== "insufficient" && (
                <div className="flex items-center justify-between py-1 border-b border-[#273244]/70">
                  <span className="text-[#94A3B8]">7-Day Base Target</span>
                  <span className="font-mono font-bold text-[#F1F5F9]">
                    {formatCurrency(h7.basePrice, quote.currency)} ({formatSignedPct(h7.baseReturnPct)})
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between py-1 border-b border-[#273244]/70">
                <span className="text-[#94A3B8]">Backtest Hit Rate</span>
                <span className="font-mono text-[#34D399]">
                  {h30.directionalHitRatePct != null
                    ? `${h30.directionalHitRatePct.toFixed(1)}%`
                    : "N/A"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const baseEntry =
                    Number.isFinite(effectiveEntry) && effectiveEntry > 0
                      ? effectiveEntry
                      : quote.price;
                  const nextTarget = Number(h30.basePrice.toFixed(2));
                  const nextSl = Number(
                    Math.max(0.01, baseEntry - 1.5 * latestAtr).toFixed(2)
                  );
                  const nextPlan: ControlledTradePlan = {
                    symbol: quote.symbol,
                    entry: baseEntry,
                    stopLoss: nextSl,
                    target: nextTarget,
                  };
                  setLocalTarget(nextTarget);
                  setLocalSl(nextSl);
                  onTradePlanChange?.(nextPlan);
                  setTab("calculator");
                }}
                className="cursor-pointer inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#171F2B] border border-[#273244] hover:border-[#D97706] font-mono text-[11px] font-bold text-[#F59E0B]"
              >
                <Calculator className="w-3.5 h-3.5" />
                Load ML Target + 1.5xATR SL to R:R Calc
              </button>
            </>
          ) : (
            <p className="text-[#94A3B8]">
              {h30?.confidence === "insufficient"
                ? "Insufficient EOD bars on the current timeframe to evaluate expanding walk-forward ML bands. Switch to 3M or 1Y above."
                : "ML forecast unavailable for this window."}
            </p>
          )}
        </div>
      ) : tab === "calculator" ? (
        <div className="flex flex-col gap-2.5 text-[12px]">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] text-[#22D3EE] uppercase">
              Risk-Reward Planner
            </span>
            <span className="font-mono text-[10px] text-[#94A3B8]">
              Educational Sim Only
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {(isInr
              ? [
                  [50000, "₹50K"],
                  [100000, "₹1L"],
                  [500000, "₹5L"],
                ]
              : [
                  [5000, `${currencySymbol}5K`],
                  [10000, `${currencySymbol}10K`],
                  [50000, `${currencySymbol}50K`],
                ]
            ).map(([amt, label]) => (
              <button
                key={String(amt)}
                type="button"
                onClick={() => setCapital(Number(amt))}
                className={`cursor-pointer py-1 rounded border font-mono text-[11px] ${
                  capital === amt
                    ? "bg-[#1F2937] border-[#D97706] text-[#F59E0B]"
                    : "bg-[#0B0F14] border-[#273244] text-[#94A3B8]"
                }`}
              >
                {String(label)}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="font-mono text-[10px] text-[#94A3B8]">Capital ({quote.currency})</span>
              <input
                type="number"
                value={Number.isFinite(capital) ? capital : ""}
                min={1}
                onChange={(e) => {
                  const parsed = e.target.value === "" ? NaN : Number(e.target.value);
                  setCapital(parsed);
                }}
                className="w-full px-2.5 py-1.5 rounded bg-[#0B0F14] border border-[#273244] font-mono text-[12px] text-[#F1F5F9]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-mono text-[10px] text-[#94A3B8]">Max Risk %</span>
              <input
                type="number"
                value={Number.isFinite(riskPct) ? riskPct : ""}
                step="0.5"
                min="0.1"
                max="10"
                onChange={(e) => {
                  const parsed = e.target.value === "" ? NaN : Number(e.target.value);
                  setRiskPct(Number.isFinite(parsed) ? Math.min(10, parsed) : NaN);
                }}
                className="w-full px-2.5 py-1.5 rounded bg-[#0B0F14] border border-[#273244] font-mono text-[12px] text-[#F1F5F9]"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <label className="flex flex-col gap-1">
              <span className="font-mono text-[10px] text-[#94A3B8]">Entry</span>
              <input
                type="number"
                value={Number.isFinite(effectiveEntry) ? effectiveEntry : ""}
                step="0.5"
                onChange={(e) => {
                  const parsed = e.target.value === "" ? NaN : Number(e.target.value);
                  setEntry(parsed);
                }}
                className="w-full px-2 py-1 rounded bg-[#0B0F14] border border-[#273244] font-mono text-[11.5px] text-[#F1F5F9]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-mono text-[10px] text-[#F87171]">Stop-Loss</span>
              <input
                type="number"
                value={Number.isFinite(effectiveSl) ? effectiveSl : ""}
                step="0.5"
                onChange={(e) => {
                  const parsed = e.target.value === "" ? NaN : Number(e.target.value);
                  setSl(parsed);
                }}
                className="w-full px-2 py-1 rounded bg-[#0B0F14] border border-[#273244] font-mono text-[11.5px] text-[#F87171]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-mono text-[10px] text-[#34D399]">Target</span>
              <input
                type="number"
                value={Number.isFinite(effectiveTarget) ? effectiveTarget : ""}
                step="0.5"
                onChange={(e) => {
                  const parsed = e.target.value === "" ? NaN : Number(e.target.value);
                  setTarget(parsed);
                }}
                className="w-full px-2 py-1 rounded bg-[#0B0F14] border border-[#273244] font-mono text-[11.5px] text-[#34D399]"
              />
            </label>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const baseEntry =
                  Number.isFinite(effectiveEntry) && effectiveEntry > 0
                    ? effectiveEntry
                    : quote.price;
                setSl(Number(Math.max(0.01, baseEntry - 1.5 * latestAtr).toFixed(2)));
              }}
              className="cursor-pointer flex-1 py-1 rounded bg-[#171F2B] border border-[#273244] hover:border-[#F87171] font-mono text-[10px] text-[#CBD5E1]"
            >
              SL: 1.5×ATR
            </button>
            <button
              type="button"
              onClick={() =>
                setTarget(
                  Number(
                    (h30 && h30.confidence !== "insufficient"
                      ? h30.basePrice
                      : technicalSummary.resistanceLevel
                    ).toFixed(2)
                  )
                )
              }
              className="cursor-pointer flex-1 py-1 rounded bg-[#171F2B] border border-[#273244] hover:border-[#34D399] font-mono text-[10px] text-[#CBD5E1]"
            >
              Target: ML Base
            </button>
          </div>

          {tradePlanError ? (
            <div
              role="alert"
              className="p-2.5 rounded-xl bg-[#450A0A] border border-[#F87171]/40 font-mono text-[11px] text-[#FCA5A5]"
            >
              {tradePlanError}
            </div>
          ) : (
            <div className="p-2.5 rounded-xl bg-[#0B0F14] border border-[#273244] flex flex-col gap-1.5 font-mono text-[11.5px]">
              <div className="flex items-center justify-between">
                <span className="text-[#94A3B8]">Risk : Reward Ratio</span>
                <span
                  className={`font-bold ${
                    rrRatio >= 2 ? "text-[#34D399]" : rrRatio >= 1 ? "text-[#F59E0B]" : "text-[#F87171]"
                  }`}
                >
                  1 : {rrRatio.toFixed(2)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#94A3B8]">Est. Qty (Max Risk {riskPct}%)</span>
                <span className="font-bold text-[#F1F5F9]">{suggestedQty} shares</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#94A3B8]">Max Loss / Est. Reward</span>
                <span>
                  <span className="text-[#F87171]">-{formatCurrency(projectedLoss, quote.currency)}</span>{" "}
                  /{" "}
                  <span className="text-[#34D399]">+{formatCurrency(projectedGain, quote.currency)}</span>
                </span>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2.5 text-[12.5px]">
          <div className="flex items-center justify-between py-1.5 border-b border-[#273244]/70">
            <span className="text-[#94A3B8]">Market Cap</span>
            <span className="font-mono font-bold text-[#F1F5F9]">
              {formatMarketCap(quote.marketCap, quote.currency)}
            </span>
          </div>
          <div className="flex items-center justify-between py-1.5 border-b border-[#273244]/70">
            <span className="text-[#94A3B8]">P/E · Fwd P/E</span>
            <span className="font-mono text-[#F1F5F9]">
              {fundamentals.peRatio !== null ? `${fundamentals.peRatio.toFixed(1)}x` : "N/A"} ·{" "}
              {fundamentals.forwardPe !== null ? `${fundamentals.forwardPe.toFixed(1)}x` : "N/A"}
            </span>
          </div>
          <div className="flex items-center justify-between py-1.5 border-b border-[#273244]/70">
            <span className="text-[#94A3B8]">ROE · Debt/Eq</span>
            <span className="font-mono text-[#F1F5F9]">
              {fundamentals.roePct != null ? `${fundamentals.roePct.toFixed(1)}%` : "N/A"} ·{" "}
              {fundamentals.debtToEquity != null ? `${fundamentals.debtToEquity.toFixed(2)}x` : "N/A"}
            </span>
          </div>
          <div className="flex items-center justify-between py-1.5 border-b border-[#273244]/70">
            <span className="text-[#94A3B8]">EPS · Div Yield</span>
            <span className="font-mono text-[#F1F5F9]">
              {fundamentals.eps != null ? formatCurrency(fundamentals.eps, quote.currency) : "N/A"} ·{" "}
              {fundamentals.dividendYieldPct != null ? `${fundamentals.dividendYieldPct.toFixed(2)}%` : "N/A"}
            </span>
          </div>
          <div className="p-2.5 rounded-xl bg-[#171F2B] border border-[#273244] flex flex-col gap-1">
            <div className="flex items-center justify-between font-mono text-[11px]">
              <span className="inline-flex items-center gap-1 text-[#94A3B8]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#34D399]" /> PROVENANCE
              </span>
              <span className={dataQuality?.staleData ? "text-[#F59E0B]" : "text-[#34D399]"}>
                {data.source.toUpperCase()} {dataQuality?.staleData ? "(SIM)" : "(LIVE)"}
              </span>
            </div>
            <div className="font-mono text-[11px] text-[#CBD5E1]">
              {dataQuality?.validBars ?? data.bars.length} OHLCV bars · As of{" "}
              {dataQuality?.dataAsOf ?? data.bars[data.bars.length - 1]?.time ?? "Latest"}
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2 pt-2 border-t border-[#273244]">
        <Link
          href={`/dashboard?ticker=${encodeURIComponent(quote.symbol)}`}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-[#B45309] text-white font-body text-[13px] font-bold hover:bg-[#92400E] transition-colors"
        >
          Run 5-Agent Dossier <ArrowRight className="w-4 h-4" />
        </Link>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onToggleSave}
            className={`cursor-pointer py-2 px-3 rounded-full border font-body text-[12px] font-bold transition-colors ${
              saved
                ? "bg-[#1F2937] border-[#D97706] text-[#F59E0B]"
                : "bg-[#171F2B] border-[#273244] text-[#F1F5F9] hover:bg-[#1F2937]"
            }`}
          >
            {saved ? "Saved ✓" : "+ Watchlist"}
          </button>
          <Link
            href={`/compare?ticker=${encodeURIComponent(quote.symbol)}`}
            className="inline-flex items-center justify-center gap-1 py-2 px-3 rounded-full bg-[#171F2B] border border-[#273244] font-body text-[12px] font-bold text-[#F1F5F9] hover:bg-[#1F2937]"
          >
            <GitCompare className="w-3.5 h-3.5 text-[#22D3EE]" /> Compare
          </Link>
        </div>
      </div>
    </aside>
  );
}
