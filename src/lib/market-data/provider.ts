import crypto from "node:crypto";
import {
  analyzeHeadlineSentiment,
  buildQuantAnalysis,
  scoreFundamentals,
  summarizeSentiment,
} from "@/lib/analysis";
import {
  computeIndicators,
  computeRiskMetrics,
  summarizeTechnicals,
  validateAndNormalizeBars,
} from "@/lib/indicators";
import {
  getCachedMarketPayload,
  getProviderQuotaCount,
  incrementProviderQuota,
  pingDatabase,
  setCachedMarketPayload,
} from "@/lib/db";
import { pingRedis } from "@/lib/redis";
import {
  isGeminiEnabled,
  isGroqEnabled,
  isHermesCliEnabled,
  isNvidiaNimEnabled,
} from "@/lib/agents/llm-adapter";
import { normalizeCurrencyCode } from "@/lib/format";
import { buildReportMarkdown } from "@/lib/markdown-report";
import { computeMlForecast } from "@/lib/ml-forecast";
import { resolveUserDailyQuotaLimit } from "@/lib/validate";
import { tagNewsEvent } from "@/lib/validation";
import {
  fetchSecCompanySnapshot,
  getSecTickerDirectory,
} from "@/lib/market-data/sec-edgar";
import { recordProviderOutcome } from "@/lib/market-data/contracts";
import type {
  DataQualitySummary,
  DataSourceKind,
  NewsItem,
  OHLCVBar,
  ProviderMode,
  ProviderStatus,
  SearchResultItem,
  SourceDocumentRecord,
  StockDetailPayload,
  StockFundamentals,
  StockQuote,
  Timeframe,
} from "@/types/stock";
import {
  buildSimulatedNews,
  buildSimulatedQuote,
  CURATED_STOCKS,
  generateSimulatedBars,
  getSeedProfile,
  searchCuratedStocks,
} from "./mock-data";

const YAHOO_HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; StockMind/1.0)",
  Accept: "application/json",
};

function yahooParamsForTimeframe(timeframe: Timeframe): {
  range: string;
  interval: string;
} {
  switch (timeframe) {
    case "1D":
      return { range: "1d", interval: "5m" };
    case "1W":
      return { range: "5d", interval: "30m" };
    case "1M":
      return { range: "1mo", interval: "1d" };
    case "3M":
      return { range: "6mo", interval: "1d" };
    case "1Y":
      return { range: "2y", interval: "1d" };
    case "ALL":
      return { range: "5y", interval: "1wk" };
  }
}

const MAX_ALPHA_VANTAGE_CALLS_PER_DAY = Number(
  process.env.MAX_ALPHA_VANTAGE_CALLS_PER_DAY || "20"
);

// Single-flight request coalescing + 60s HTTP 429 circuit breaker (inspired by Shoaib-Siddiq)
const inFlightRequests = new Map<string, Promise<StockDetailPayload>>();
const circuitOpenUntil = new Map<string, number>();

export function isCircuitOpen(provider: string): boolean {
  const until = circuitOpenUntil.get(provider);
  if (!until) return false;
  if (Date.now() >= until) {
    circuitOpenUntil.delete(provider);
    return false;
  }
  return true;
}

export function tripCircuitBreaker(provider: string, cooldownMs = 60_000): void {
  circuitOpenUntil.set(provider, Date.now() + cooldownMs);
}

async function fetchGoogleNewsRss(symbol: string, companyName: string): Promise<NewsItem[]> {
  if (isCircuitOpen("google_news_rss")) return [];
  try {
    const isIndia = symbol.endsWith(".NS") || symbol.endsWith(".BO");
    const q = `${companyName || symbol} stock ${isIndia ? "NSE" : ""}`.trim();
    const hl = isIndia ? "en-IN&gl=IN&ceid=IN:en" : "en-US&gl=US&ceid=US:en";
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=${hl}`;
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; LucidTradeAI/1.0)" },
      signal: AbortSignal.timeout(3500),
    });
    if (res.status === 429) {
      tripCircuitBreaker("google_news_rss");
      return [];
    }
    if (!res.ok) return [];
    const xml = await res.text();
    const items: NewsItem[] = [];
    const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/g);
    const seen = new Set<string>();
    for (const match of itemMatches) {
      if (items.length >= 6) break;
      const block = match[1];
      const title = block.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/)?.[1]?.trim() ?? "";
      const link = block.match(/<link>([\s\S]*?)<\/link>/)?.[1]?.trim() ?? "";
      const pubDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1]?.trim() ?? "";
      const source = block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1]?.trim() ?? "Google News";
      if (!title || !link || seen.has(title.toLowerCase())) continue;
      seen.add(title.toLowerCase());
      const sent = analyzeHeadlineSentiment(title);
      const publishedAt = pubDate && Number.isFinite(Date.parse(pubDate))
        ? new Date(Date.parse(pubDate)).toISOString()
        : new Date().toISOString();
      items.push({
        id: crypto.createHash("sha256").update(link).digest("hex").slice(0, 12),
        title,
        publisher: source,
        publishedAt,
        url: link,
        sentiment: sent.sentiment,
        sentimentScore: sent.sentimentScore,
        eventTag: tagNewsEvent(title),
      });
    }
    return items;
  } catch {
    return [];
  }
}

export async function getProviderStatus(): Promise<ProviderStatus> {
  let alphaVantageCallsToday = 0;
  try {
    alphaVantageCallsToday = await getProviderQuotaCount("alphavantage");
  } catch {
    alphaVantageCallsToday = 0;
  }

  const [dbPing, redisStatus] = await Promise.all([pingDatabase(), pingRedis()]);

  return {
    yahooFinance: true,
    alphaVantageConfigured: Boolean(process.env.ALPHA_VANTAGE_API_KEY?.trim()),
    finnhubConfigured: Boolean(process.env.FINNHUB_API_KEY?.trim()),
    geminiConfigured: isGeminiEnabled(),
    groqConfigured: isGroqEnabled(),
    openaiConfigured: Boolean(process.env.OPENAI_API_KEY?.trim()),
    hermesCliConfigured: isHermesCliEnabled(),
    nvidiaNimConfigured: isNvidiaNimEnabled(),
    llmModel:
      process.env.LLM_MODEL?.trim() ||
      (isGroqEnabled()
        ? process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-20b"
        : isGeminiEnabled()
          ? process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash-lite"
          : "nvidia/nemotron-3.5-lightning-30b-a3b"),
    googleOAuthConfigured: Boolean(
      process.env.GOOGLE_CLIENT_ID?.trim() &&
        process.env.GOOGLE_CLIENT_SECRET?.trim()
    ),
    secUserAgentEmail: process.env.APP_ADMIN_EMAIL?.trim() || undefined,
    alphaVantageCallsToday,
    alphaVantageDailyLimit: MAX_ALPHA_VANTAGE_CALLS_PER_DAY,
    userReportsDailyLimit: resolveUserDailyQuotaLimit(),
    databaseKind: dbPing.kind,
    redisStatus,
  };
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        symbol?: string;
        shortName?: string;
        longName?: string;
        exchangeName?: string;
        fullExchangeName?: string;
        currency?: string;
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
        regularMarketDayHigh?: number;
        regularMarketDayLow?: number;
        regularMarketVolume?: number;
        fiftyTwoWeekHigh?: number;
        fiftyTwoWeekLow?: number;
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
  };
}

async function fetchYahooRawChart(
  symbol: string,
  range: string,
  interval: string,
  noStore = false
): Promise<{
  bars: OHLCVBar[];
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
  meta: NonNullable<NonNullable<YahooChartResponse["chart"]>["result"]>[number]["meta"] & {};
} | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?range=${range}&interval=${interval}&includePrePost=false`;

  try {
    const res = await fetch(
      url,
      noStore
        ? { headers: YAHOO_HEADERS, signal: AbortSignal.timeout(4000), cache: "no-store" }
        : {
            headers: YAHOO_HEADERS,
            signal: AbortSignal.timeout(4500),
            next: { revalidate: 60 },
          }
    );
    if (!res.ok) return null;

    const payload = (await res.json()) as YahooChartResponse;
    const result = payload.chart?.result?.[0];
    const meta = result?.meta;
    const timestamps = result?.timestamp;
    const rawQuote = result?.indicators?.quote?.[0];
    if (!meta || !timestamps || !rawQuote) return null;

    const bars: OHLCVBar[] = [];
    for (let i = 0; i < timestamps.length; i++) {
      const open = rawQuote.open?.[i];
      const high = rawQuote.high?.[i];
      const low = rawQuote.low?.[i];
      const close = rawQuote.close?.[i];
      const volume = rawQuote.volume?.[i] ?? 0;

      if (
        open == null ||
        high == null ||
        low == null ||
        close == null ||
        !Number.isFinite(close)
      ) {
        continue;
      }

      const dt = new Date(timestamps[i] * 1000);
      const timeStr =
        interval.endsWith("m") || interval.endsWith("h")
          ? dt.toISOString().slice(0, 16).replace("T", " ")
          : dt.toISOString().slice(0, 10);

      bars.push({
        time: timeStr,
        open: Math.round(open * 100) / 100,
        high: Math.round(high * 100) / 100,
        low: Math.round(low * 100) / 100,
        close: Math.round(close * 100) / 100,
        volume: Math.round(volume),
      });
    }

    if (bars.length < 5) return null;

    const latestBar = bars[bars.length - 1];
    const prevBar = bars[bars.length - 2] ?? latestBar;
    const price = meta.regularMarketPrice ?? latestBar.close;
    const previousClose =
      meta.chartPreviousClose ?? meta.previousClose ?? prevBar.close;
    const change = Math.round((price - previousClose) * 100) / 100;
    const changePercent =
      previousClose > 0
        ? Math.round((change / previousClose) * 10000) / 100
        : 0;

    return {
      bars,
      price: Math.round(price * 100) / 100,
      previousClose: Math.round(previousClose * 100) / 100,
      change,
      changePercent,
      meta,
    };
  } catch {
    return null;
  }
}

async function fetchYahooStock(
  symbol: string,
  timeframe: Timeframe
): Promise<{
  quote: StockQuote;
  bars: OHLCVBar[];
  fundamentals: StockFundamentals;
  news: NewsItem[];
} | null> {
  const { range, interval } = yahooParamsForTimeframe(timeframe);
  const parsed = await fetchYahooRawChart(symbol, range, interval, false);
  if (!parsed) return null;

  const { bars, price, previousClose, change, changePercent, meta } = parsed;
  const seedProfile = getSeedProfile(symbol);
  const latestBar = bars[bars.length - 1];
  const highs = bars.map((b) => b.high);
  const lows = bars.map((b) => b.low);
  const avgVol =
    bars.reduce((acc, b) => acc + b.volume, 0) / Math.max(1, bars.length);

  const upperSymbol = (meta.symbol ?? symbol).toUpperCase();
  const rawExch = (
    meta.exchangeName ??
    meta.fullExchangeName ??
    seedProfile.exchange
  ).toUpperCase();
  const normalizedExchange =
    rawExch === "NSI" || upperSymbol.endsWith(".NS")
      ? "NSE"
      : rawExch === "BOM" || rawExch === "BSE" || upperSymbol.endsWith(".BO")
        ? "BSE"
        : rawExch === "NMS" || rawExch === "NGM"
          ? "NASDAQ"
          : rawExch === "NYQ"
            ? "NYSE"
            : meta.fullExchangeName ?? meta.exchangeName ?? seedProfile.exchange;
  const resolvedCurrency = meta.currency?.trim()
    ? normalizeCurrencyCode(meta.currency, upperSymbol)
    : normalizeCurrencyCode(seedProfile.currency, upperSymbol);

  const quote: StockQuote = {
    symbol: upperSymbol,
    name: meta.longName ?? meta.shortName ?? seedProfile.name,
    exchange: normalizedExchange,
    currency: resolvedCurrency,
    sector: seedProfile.sector,
    industry: seedProfile.industry,
    price,
    previousClose,
    change,
    changePercent,
    open: latestBar.open,
    dayHigh: meta.regularMarketDayHigh ?? latestBar.high,
    dayLow: meta.regularMarketDayLow ?? latestBar.low,
    volume: meta.regularMarketVolume ?? latestBar.volume,
    avgVolume: Math.round(avgVol) || seedProfile.avgVolume,
    marketCap: seedProfile.marketCap,
    high52W: meta.fiftyTwoWeekHigh ?? Math.max(...highs),
    low52W: meta.fiftyTwoWeekLow ?? Math.min(...lows),
    updatedAt: new Date().toISOString(),
  };

  const yahooNews = await fetchYahooNews(symbol, seedProfile.symbol);
  const taggedYahooNews = yahooNews.map((n) => ({
    ...n,
    eventTag: n.eventTag ?? tagNewsEvent(n.title),
  }));
  const rssNews =
    taggedYahooNews.length === 0
      ? await fetchGoogleNewsRss(upperSymbol, quote.name)
      : [];
  const news = taggedYahooNews.length > 0 ? taggedYahooNews : rssNews;

  return {
    quote,
    bars,
    fundamentals: seedProfile.fundamentals,
    news:
      news.length > 0
        ? news
        : buildSimulatedNews(seedProfile).map((n) => ({
            ...n,
            eventTag: tagNewsEvent(n.title),
          })),
  };
}

/**
 * Fetches uncached 1-minute intraday session bars and quote for live SSE streaming.
 * Falls back cleanly to deterministic simulated 1m intraday bars when `mode === "simulated"`
 * or live feeds are unreachable.
 */
export async function fetchLiveIntradaySessionData(
  symbol: string,
  mode: ProviderMode = "auto"
): Promise<{
  symbol: string;
  bars: OHLCVBar[];
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
  volume: number;
  feedSource: "yahoo-live" | "simulated-tick";
}> {
  const upper = symbol.trim().toUpperCase();
  if (mode !== "simulated") {
    const live1m = await fetchYahooRawChart(upper, "1d", "1m", true);
    if (live1m) {
      const last = live1m.bars[live1m.bars.length - 1];
      return {
        symbol: upper,
        bars: live1m.bars.slice(-180),
        price: live1m.price,
        previousClose: live1m.previousClose,
        change: live1m.change,
        changePercent: live1m.changePercent,
        volume: live1m.meta.regularMarketVolume ?? last.volume,
        feedSource: "yahoo-live",
      };
    }
  }

  const seedProfile = getSeedProfile(upper);
  const simBars = generateSimulatedBars(upper, "1D");
  const last = simBars[simBars.length - 1];
  const prevClose = simBars[0]?.open ?? last.open;
  const microJitter = ((Date.now() % 17) - 8) * 0.00018;
  const tickPrice = Math.round(last.close * (1 + microJitter) * 100) / 100;
  const updatedBars = simBars.map((b, i) =>
    i === simBars.length - 1
      ? {
          ...b,
          close: tickPrice,
          high: Math.max(b.high, tickPrice),
          low: Math.min(b.low, tickPrice),
        }
      : b
  );
  const change = Math.round((tickPrice - prevClose) * 100) / 100;
  const changePercent =
    prevClose > 0 ? Math.round((change / prevClose) * 10000) / 100 : 0;

  return {
    symbol: seedProfile.symbol,
    bars: updatedBars,
    price: tickPrice,
    previousClose: prevClose,
    change,
    changePercent,
    volume: updatedBars.reduce((s, b) => s + b.volume, 0),
    feedSource: "simulated-tick",
  };
}

async function fetchYahooNews(
  symbol: string,
  fallbackSymbol: string
): Promise<NewsItem[]> {
  try {
    const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
      symbol
    )}&quotesCount=0&newsCount=6`;
    const res = await fetch(url, {
      headers: YAHOO_HEADERS,
      signal: AbortSignal.timeout(3000),
      next: { revalidate: 300 },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      news?: Array<{
        uuid?: string;
        title?: string;
        publisher?: string;
        link?: string;
        providerPublishTime?: number;
      }>;
    };
    const items = data.news ?? [];
    return items
      .filter((item) => item.title)
      .slice(0, 6)
      .map((item, idx) => {
        const title = item.title ?? "";
        const scored = analyzeHeadlineSentiment(title);
        return {
          id: item.uuid ?? `${fallbackSymbol}-ynews-${idx}`,
          title,
          publisher: item.publisher ?? "Yahoo Finance",
          publishedAt: item.providerPublishTime
            ? new Date(item.providerPublishTime * 1000).toISOString()
            : new Date().toISOString(),
          url:
            item.link ??
            `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}`,
          sentiment: scored.sentiment,
          sentimentScore: scored.sentimentScore,
        };
      });
  } catch {
    return [];
  }
}

async function fetchAlphaVantageDaily(
  symbol: string,
  apiKey: string
): Promise<{ bars: OHLCVBar[] | null; quotaExceeded?: boolean }> {
  if (
    (await getProviderQuotaCount("alphavantage")) >=
    MAX_ALPHA_VANTAGE_CALLS_PER_DAY
  ) {
    return { bars: null, quotaExceeded: true };
  }

  try {
    await incrementProviderQuota("alphavantage");
    const url = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${encodeURIComponent(
      symbol
    )}&outputsize=compact&apikey=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      next: { revalidate: 300 },
    });
    if (!res.ok) return { bars: null };
    const data = (await res.json()) as {
      "Time Series (Daily)"?: Record<string, Record<string, string>>;
      Note?: string;
      Information?: string;
    };
    if (data.Note || data.Information) {
      return { bars: null, quotaExceeded: true };
    }
    const series = data["Time Series (Daily)"];
    if (!series) return { bars: null };
    const bars: OHLCVBar[] = Object.entries(series)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, row]) => ({
        time: date,
        open: Math.round(Number(row["1. open"]) * 100) / 100,
        high: Math.round(Number(row["2. high"]) * 100) / 100,
        low: Math.round(Number(row["3. low"]) * 100) / 100,
        close: Math.round(Number(row["4. close"]) * 100) / 100,
        volume: Math.round(Number(row["5. volume"])),
      }))
      .filter((b) => Number.isFinite(b.close));
    return { bars: bars.length >= 10 ? bars : null };
  } catch {
    return { bars: null };
  }
}

async function fetchFinnhubQuote(
  symbol: string,
  apiKey: string
): Promise<{ price: number; previousClose: number; high: number; low: number; open: number } | null> {
  try {
    const url = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(
      symbol
    )}&token=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(4000),
      next: { revalidate: 60 },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      c?: number;
      pc?: number;
      h?: number;
      l?: number;
      o?: number;
    };
    if (!data.c || data.c <= 0) return null;
    return {
      price: data.c,
      previousClose: data.pc ?? data.c,
      high: data.h ?? data.c,
      low: data.l ?? data.c,
      open: data.o ?? data.c,
    };
  } catch {
    return null;
  }
}

export async function searchStocks(
  query: string,
  mode: ProviderMode = "auto"
): Promise<{ results: SearchResultItem[]; source: DataSourceKind }> {
  const local = searchCuratedStocks(query);
  const trimmed = query.trim();
  if (mode === "simulated" || !trimmed) {
    return { results: local, source: "simulated" };
  }

  try {
    const secDir = await getSecTickerDirectory();
    if (secDir.length > 0) {
      const qUpper = trimmed.toUpperCase();
      const qLower = trimmed.toLowerCase();
      const secMatches = secDir
        .filter(
          (entry) =>
            entry.ticker.startsWith(qUpper) ||
            entry.title.toLowerCase().includes(qLower)
        )
        .slice(0, 8)
        .map((entry) => ({
          symbol: entry.ticker,
          name: CURATED_STOCKS[entry.ticker]?.name ?? entry.title,
          exchange: CURATED_STOCKS[entry.ticker]?.exchange ?? "US",
          sector: CURATED_STOCKS[entry.ticker]?.sector ?? "US Equities",
          type: "EQUITY" as const,
        }));
      if (secMatches.length > 0 && local.length === 0) {
        return { results: secMatches, source: "yahoo" };
      }
      if (secMatches.length > 0 && local.length > 0) {
        const merged = [...local];
        for (const item of secMatches) {
          if (!merged.some((m) => m.symbol === item.symbol)) {
            merged.push(item);
          }
        }
        return { results: merged.slice(0, 8), source: "yahoo" };
      }
    }
  } catch {
    // ignore SEC directory error and try Yahoo
  }

  try {
    const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
      trimmed
    )}&quotesCount=8&newsCount=0`;
    const res = await fetch(url, {
      headers: YAHOO_HEADERS,
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) {
      return { results: local, source: "simulated" };
    }
    const data = (await res.json()) as {
      quotes?: Array<{
        symbol?: string;
        shortname?: string;
        longname?: string;
        exchDisp?: string;
        sector?: string;
        quoteType?: string;
      }>;
    };
    const live = (data.quotes ?? [])
      .filter(
        (q) =>
          q.symbol &&
          (q.quoteType === "EQUITY" || q.quoteType === "ETF") &&
          !q.symbol.includes("=")
      )
      .slice(0, 8)
      .map((q) => ({
        symbol: q.symbol!.toUpperCase(),
        name: q.longname ?? q.shortname ?? q.symbol!,
        exchange: q.exchDisp ?? "US",
        sector:
          q.sector ??
          CURATED_STOCKS[q.symbol!.toUpperCase()]?.sector ??
          "Equities",
        type: (q.quoteType === "ETF" ? "ETF" : "EQUITY") as "EQUITY" | "ETF",
      }));

    if (live.length > 0) {
      return { results: live, source: "yahoo" };
    }
  } catch {
    // fallback below
  }

  return { results: local, source: "simulated" };
}

export async function getStockAnalysisPayload(
  rawSymbol: string,
  timeframe: Timeframe = "3M",
  mode: ProviderMode = "auto"
): Promise<StockDetailPayload> {
  const symbol = rawSymbol.trim().toUpperCase().replace(/[^A-Z0-9.&-]/g, "") || "AAPL";
  const cacheKey = `${mode}:${symbol}:${timeframe}:${new Date()
    .toISOString()
    .slice(0, 10)}`;

  // Single-flight request coalescing prevents thundering-herd upstream fetches
  const existingFlight = inFlightRequests.get(cacheKey);
  if (existingFlight) {
    return existingFlight;
  }

  const flight = fetchStockAnalysisPayloadInternal(symbol, timeframe, mode, cacheKey);
  inFlightRequests.set(cacheKey, flight);
  try {
    return await flight;
  } finally {
    inFlightRequests.delete(cacheKey);
  }
}

async function fetchStockAnalysisPayloadInternal(
  symbol: string,
  timeframe: Timeframe,
  mode: ProviderMode,
  cacheKey: string
): Promise<StockDetailPayload> {

  try {
    const cached = await getCachedMarketPayload(cacheKey);
    if (
      cached &&
      cached.riskMetrics &&
      cached.dataQuality &&
      cached.markdown &&
      cached.mlForecast
    ) {
      return {
        ...cached,
        quote: {
          ...cached.quote,
          currency: normalizeCurrencyCode(cached.quote.currency, cached.quote.symbol || symbol),
        },
      };
    }
  } catch {
    // ignore cache read failures and compute fresh
  }

  const profile = getSeedProfile(symbol);
  const warnings: string[] = [];

  let quote: StockQuote | null = null;
  let bars: OHLCVBar[] | null = null;
  let fundamentals: StockFundamentals = { ...profile.fundamentals };
  let news: NewsItem[] = [];
  let source: DataSourceKind = "simulated";
  let sourceNote = "Simulated fallback dataset (offline or rate-limited).";
  const secDocuments: SourceDocumentRecord[] = [];
  let secFactsAvailable = false;

  if (mode === "auto") {
    const isIndianSymbol = symbol.endsWith(".NS") || symbol.endsWith(".BO");
    const t0 = performance.now();
    const [yahoo, secSnapshot] = await Promise.all([
      fetchYahooStock(symbol, timeframe),
      isIndianSymbol
        ? Promise.resolve(null)
        : fetchSecCompanySnapshot({ symbol, knownCik: profile.fundamentals.cik }),
    ]);
    const fetchMs = Math.round(performance.now() - t0);
    recordProviderOutcome({
      provider: "yahoo",
      ok: Boolean(yahoo),
      latencyMs: fetchMs,
      error: yahoo ? null : "Yahoo feed unavailable or rate-limited",
    });
    if (!isIndianSymbol) {
      recordProviderOutcome({
        provider: "sec_edgar",
        ok: Boolean(secSnapshot),
        latencyMs: fetchMs,
        error: secSnapshot ? null : "SEC EDGAR unavailable or CIK missing",
      });
    }

    if (yahoo) {
      quote = yahoo.quote;
      bars = yahoo.bars;
      fundamentals = { ...yahoo.fundamentals };
      news = yahoo.news;
      source = "yahoo";
      sourceNote = "Live market bars via Yahoo Finance public feed.";
    } else if (process.env.ALPHA_VANTAGE_API_KEY?.trim()) {
      const avStart = performance.now();
      const avResult = await fetchAlphaVantageDaily(
        symbol,
        process.env.ALPHA_VANTAGE_API_KEY.trim()
      );
      recordProviderOutcome({
        provider: "alphavantage",
        ok: Boolean(avResult.bars),
        latencyMs: Math.round(performance.now() - avStart),
        error: avResult.quotaExceeded ? "Daily quota exceeded" : avResult.bars ? null : "Alpha Vantage fetch failed",
      });
      if (avResult.quotaExceeded) {
        warnings.push(
          "Alpha Vantage free daily call quota reached; using cached/fallback bars."
        );
      }
      if (avResult.bars) {
        bars = avResult.bars;
        quote = buildSimulatedQuote(profile, avResult.bars);
        news = buildSimulatedNews(profile);
        source = "alphavantage";
        sourceNote = "Daily OHLCV bars via Alpha Vantage API.";
      }
    }

    if (secSnapshot) {
      secFactsAvailable = Object.keys(secSnapshot.factsSummary).length > 1;
      const computedPb =
        secSnapshot.stockholdersEquity &&
        secSnapshot.stockholdersEquity > 0 &&
        quote &&
        quote.marketCap > 0
          ? Math.round((quote.marketCap / secSnapshot.stockholdersEquity) * 100) / 100
          : undefined;
      fundamentals = {
        ...fundamentals,
        ...secSnapshot.factsSummary,
        ...(computedPb !== undefined ? { pbRatio: computedPb } : {}),
        cik: secSnapshot.cik,
      };
      if (quote && secSnapshot.entityName && quote.name === symbol) {
        quote = { ...quote, name: secSnapshot.entityName };
      }
      secDocuments.push(...secSnapshot.sourceDocuments);
      if (sourceNote && secFactsAvailable) {
        sourceNote = `${sourceNote} Enriched with SEC EDGAR XBRL & filings.`;
      }
    } else if (!symbol.endsWith(".NS") && !symbol.endsWith(".BO")) {
      warnings.push("SEC EDGAR live feed unreachable or CIK unavailable; using cached fundamentals profile.");
    }

    if (quote && process.env.FINNHUB_API_KEY?.trim()) {
      const fhStart = performance.now();
      const fh = await fetchFinnhubQuote(
        symbol,
        process.env.FINNHUB_API_KEY.trim()
      );
      recordProviderOutcome({
        provider: "finnhub",
        ok: Boolean(fh),
        latencyMs: Math.round(performance.now() - fhStart),
        error: fh ? null : "Finnhub quote fetch failed",
      });
      if (fh) {
        quote = {
          ...quote,
          price: Math.round(fh.price * 100) / 100,
          previousClose: Math.round(fh.previousClose * 100) / 100,
          dayHigh: Math.round(fh.high * 100) / 100,
          dayLow: Math.round(fh.low * 100) / 100,
          open: Math.round(fh.open * 100) / 100,
          change: Math.round((fh.price - fh.previousClose) * 100) / 100,
          changePercent:
            fh.previousClose > 0
              ? Math.round(
                  ((fh.price - fh.previousClose) / fh.previousClose) * 10000
                ) / 100
              : quote.changePercent,
        };
        if (source === "simulated") {
          source = "finnhub";
          sourceNote = "Live quote via Finnhub API with simulated history.";
        }
      }
    }
  } else {
    sourceNote = "Simulated mode selected by user (deterministic local market model).";
  }

  if (!bars || !quote) {
    bars = generateSimulatedBars(symbol, timeframe);
    quote = buildSimulatedQuote(profile, bars);
    news = buildSimulatedNews(profile);
    source = "simulated";
    recordProviderOutcome({ provider: "simulated", ok: true, latencyMs: 1 });
  }

  const validation = validateAndNormalizeBars(bars);
  bars = validation.bars.length > 0 ? validation.bars : generateSimulatedBars(symbol, timeframe);

  // Ensure enough history for long indicators even on short 1D/1W views
  const indicatorBars =
    bars.length < 60 && source === "simulated"
      ? generateSimulatedBars(symbol, "1Y")
      : bars;

  const fullIndicators = computeIndicators(indicatorBars);
  const technicalSummary = summarizeTechnicals(
    indicatorBars,
    fullIndicators,
    quote.currency
  );
  const riskMetrics = computeRiskMetrics(bars, timeframe);
  const mlForecast = computeMlForecast(indicatorBars, fullIndicators);

  const derivedPbRatio =
    fundamentals.pbRatio ??
    (fundamentals.peRatio !== null &&
    fundamentals.peRatio > 0 &&
    fundamentals.roePct != null &&
    fundamentals.roePct > 0
      ? Math.round(((fundamentals.peRatio * fundamentals.roePct) / 100) * 100) / 100
      : null);

  fundamentals = {
    ...fundamentals,
    pbRatio: derivedPbRatio,
    annualizedVolatilityPct:
      riskMetrics.annualizedVolatilityPct ?? fundamentals.annualizedVolatilityPct,
    maxDrawdown1YPct:
      riskMetrics.maxDrawdownPct ?? fundamentals.maxDrawdown1YPct,
  };

  // Align indicator arrays to displayed `bars` length
  const offset = Math.max(0, fullIndicators.sma20.length - bars.length);
  const indicators = {
    sma20: fullIndicators.sma20.slice(offset),
    sma50: fullIndicators.sma50.slice(offset),
    sma200: fullIndicators.sma200.slice(offset),
    ema12: fullIndicators.ema12.slice(offset),
    ema26: fullIndicators.ema26.slice(offset),
    rsi14: fullIndicators.rsi14.slice(offset),
    macd: fullIndicators.macd.slice(offset),
    macdSignal: fullIndicators.macdSignal.slice(offset),
    macdHistogram: fullIndicators.macdHistogram.slice(offset),
    bollingerUpper: fullIndicators.bollingerUpper.slice(offset),
    bollingerMiddle: fullIndicators.bollingerMiddle.slice(offset),
    bollingerLower: fullIndicators.bollingerLower.slice(offset),
    atr14: fullIndicators.atr14.slice(offset),
  };

  const retrievedAt = new Date().toISOString();
  const dataAsOf = bars[bars.length - 1]?.time ?? retrievedAt.slice(0, 10);
  const dataQuality: DataQualitySummary = {
    validBars: validation.bars.length,
    duplicateDatesRemoved: validation.duplicateDatesRemoved,
    invalidBarsDropped: validation.invalidBarsDropped,
    staleData: source === "simulated",
    dataAsOf,
    secFactsAvailable,
    warnings,
  };

  const priceSourceDoc: SourceDocumentRecord = {
    id: `price-${source}-${symbol.toLowerCase()}`,
    provider:
      source === "yahoo"
        ? "Yahoo Finance"
        : source === "alphavantage"
          ? "Alpha Vantage"
          : "Simulated Dataset",
    sourceType: source === "simulated" ? "SIMULATED" : "PRICE_API",
    title: `${symbol} Historical OHLCV Bars (${timeframe})`,
    sourceUrl:
      source === "alphavantage"
        ? `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${encodeURIComponent(symbol)}`
        : `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}`,
    publishedAt: `${dataAsOf.slice(0, 10)}T00:00:00.000Z`,
    retrievedAt,
    contentHash: crypto
      .createHash("sha256")
      .update(`${symbol}:${timeframe}:${dataAsOf}:${bars.length}`)
      .digest("hex")
      .slice(0, 16),
    excerpt: `${bars.length} validated OHLCV bars as of ${dataAsOf}.`,
  };

  const newsSourceDocs: SourceDocumentRecord[] = news.map((item, idx) => ({
    id: `news-${idx + 1}-${item.id.slice(0, 12)}`,
    provider: item.publisher,
    sourceType: source === "simulated" ? "SIMULATED" : "OFFICIAL_NEWS",
    title: item.title,
    sourceUrl: item.url,
    publishedAt: item.publishedAt,
    retrievedAt,
    contentHash: crypto
      .createHash("sha256")
      .update(item.title)
      .digest("hex")
      .slice(0, 16),
    excerpt: `Sentiment tag: ${item.sentiment}.`,
  }));

  const sourceDocuments: SourceDocumentRecord[] = [
    priceSourceDoc,
    ...secDocuments,
    ...newsSourceDocs,
  ];

  const sentimentSummary = summarizeSentiment(news);
  const fundamentalScorecard = scoreFundamentals(quote, fundamentals);
  const analysis = buildQuantAnalysis({
    quote,
    fundamentals,
    technicalSummary,
    sentimentSummary,
    fundamentalScorecard,
  });

  const payload: StockDetailPayload = {
    quote,
    fundamentals,
    bars,
    news,
    indicators,
    technicalSummary,
    riskMetrics,
    mlForecast,
    dataQuality,
    sourceDocuments,
    sentimentSummary,
    fundamentalScorecard,
    analysis,
    source,
    sourceNote,
  };
  payload.markdown = buildReportMarkdown(payload);

  try {
    await setCachedMarketPayload({
      cacheKey,
      symbol,
      timeframe,
      source,
      payload,
      ttlMinutes: source === "simulated" ? 60 * 12 : 15,
    });
  } catch {
    // ignore cache write errors
  }

  return payload;
}
