export type Timeframe = "1D" | "1W" | "1M" | "3M" | "1Y" | "ALL";

export type DataSourceKind =
  | "yahoo"
  | "alphavantage"
  | "finnhub"
  | "simulated";

export type ProviderMode = "auto" | "simulated";

export interface OHLCVBar {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface StockQuote {
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  sector: string;
  industry: string;
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
  open: number;
  dayHigh: number;
  dayLow: number;
  volume: number;
  avgVolume: number;
  marketCap: number;
  high52W: number;
  low52W: number;
  updatedAt: string;
}

export interface StockFundamentals {
  cik?: string;
  peRatio: number | null;
  forwardPe: number | null;
  pbRatio?: number | null;
  eps: number | null;
  revenueGrowthPct: number | null;
  revenueCagr5YPct?: number | null;
  operatingMarginPct?: number | null;
  profitMarginPct: number | null;
  roePct?: number | null;
  debtToEquity: number | null;
  dividendYieldPct: number | null;
  beta: number | null;
  freeCashFlowB: number | null;
  analystTargetPrice: number | null;
  annualizedVolatilityPct?: number | null;
  maxDrawdown1YPct?: number | null;
  maxDrawdown5YPct?: number | null;
  drawdownRecoveryMonths?: number | null;
  historicalPeriod?: string;
  historicalSummary?: string;
  marginShift?: string;
  balanceSheetNote?: string;
  valuationHistoryNote?: string;
  earningsToneNote?: string;
  analystFocusNote?: string;
  description: string;
}

export interface AuthUser {
  name: string;
  email: string;
  provider: "email" | "google" | "demo";
  role?: "user" | "admin";
  signedInAt: string;
  customNameSet?: boolean;
}

export interface ResearchJobRecord {
  id: string;
  symbol: string;
  companyName: string;
  periodDays: number;
  timeframe: Timeframe;
  status: "COMPLETED" | "PARTIAL" | "FAILED";
  citationsCount: number;
  wallTimeSec: number;
  dataAsOf: string;
  source: DataSourceKind;
  includeFilings: boolean;
  createdAt: string;
}

export interface NewsItem {
  id: string;
  title: string;
  publisher: string;
  publishedAt: string;
  url: string;
  sentiment: "positive" | "neutral" | "negative";
  sentimentScore: number; // -1 to +1
  eventTag?:
    | "earnings"
    | "acquisition"
    | "regulatory"
    | "dividend"
    | "guidance"
    | "macro"
    | "general";
}

export interface IndicatorSeries {
  sma20: (number | null)[];
  sma50: (number | null)[];
  sma200: (number | null)[];
  ema12: (number | null)[];
  ema26: (number | null)[];
  rsi14: (number | null)[];
  macd: (number | null)[];
  macdSignal: (number | null)[];
  macdHistogram: (number | null)[];
  bollingerUpper: (number | null)[];
  bollingerMiddle: (number | null)[];
  bollingerLower: (number | null)[];
  atr14: (number | null)[];
}

export type SignalBias =
  | "Strong Bullish"
  | "Bullish"
  | "Neutral"
  | "Bearish"
  | "Strong Bearish";

export interface IndicatorSignalBreakdown {
  name: string;
  value: string;
  bias: "bullish" | "neutral" | "bearish";
  detail: string;
  weight: number;
}

export interface TechnicalSummary {
  overallBias: SignalBias;
  score: number; // -100 to +100
  latestRsi: number | null;
  latestMacd: number | null;
  latestMacdSignal: number | null;
  latestSma20: number | null;
  latestSma50: number | null;
  latestSma200: number | null;
  latestAtr: number | null;
  volatilityPct: number | null;
  supportLevel: number;
  resistanceLevel: number;
  signals: IndicatorSignalBreakdown[];
}

export interface RiskMetrics {
  annualizedVolatilityPct: number | null;
  maxDrawdownPct: number | null;
  tradingDays: number;
  windowLabel: string;
}

export interface DataQualitySummary {
  validBars: number;
  duplicateDatesRemoved: number;
  invalidBarsDropped: number;
  staleData: boolean;
  dataAsOf: string;
  secFactsAvailable: boolean;
  warnings: string[];
}

export interface SourceDocumentRecord {
  id: string;
  provider: string;
  sourceType: "SEC_FILING" | "SEC_XBRL" | "PRICE_API" | "OFFICIAL_NEWS" | "SIMULATED";
  title: string;
  sourceUrl: string;
  publishedAt: string | null;
  retrievedAt: string;
  contentHash: string;
  excerpt: string | null;
}

export interface StageRunRecord {
  id: string;
  agentName: string;
  status: "COMPLETED" | "PARTIAL" | "FAILED" | "SKIPPED";
  inputSummary: Record<string, unknown>;
  outputJson: Record<string, unknown>;
  evidenceIds: string[];
  warnings: string[];
  startedAt: string;
  completedAt: string;
}

export interface SentimentSummary {
  label: "Bullish" | "Neutral" | "Bearish";
  score: number; // -100 to +100
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
}

export interface FundamentalScorecard {
  score: number; // 0 to 100
  grade: "A" | "B" | "C" | "D";
  valuationLabel: "Undervalued" | "Fair Value" | "Rich Valuation" | "N/A";
  highlights: string[];
  risks: string[];
}

export interface StockMindAnalysis {
  symbol: string;
  generatedAt: string;
  engine:
    | "hermes-agent"
    | "nvidia-nim"
    | "gemini"
    | "groq"
    | "openai"
    | "stock-mind-quant";
  compositeScore: number; // 0 to 100
  stance: SignalBias;
  headline: string;
  summary: string;
  bullCase: string[];
  bearCase: string[];
  catalysts: string[];
  technicalAlignment: string;
  disclaimer: string;
}

export interface HorizonScenario {
  horizonDays: number;
  currentPrice: number;
  bearPrice: number;
  basePrice: number;
  bullPrice: number;
  bearReturnPct: number;
  baseReturnPct: number;
  bullReturnPct: number;
  directionalHitRatePct: number | null;
  maePct: number | null;
  rmsePct: number | null;
  sampleCount: number;
  confidence: "high" | "medium" | "low" | "insufficient";
}

export interface MlFeatureDriver {
  feature: string;
  weight: number;
  direction: "positive" | "negative";
}

export interface MlForecastSummary {
  modelName: string;
  trainedSamples: number;
  horizons: HorizonScenario[];
  topDrivers: MlFeatureDriver[];
  disclaimer: string;
}

export interface StockDetailPayload {
  quote: StockQuote;
  fundamentals: StockFundamentals;
  bars: OHLCVBar[];
  news: NewsItem[];
  indicators: IndicatorSeries;
  technicalSummary: TechnicalSummary;
  riskMetrics?: RiskMetrics;
  mlForecast?: MlForecastSummary;
  dataQuality?: DataQualitySummary;
  sourceDocuments?: SourceDocumentRecord[];
  markdown?: string;
  coordination?: {
    agreements: string[];
    disagreements: string[];
    compatibleSignals: string[];
    unresolvedSignals: string[];
    consensusLevel: "high" | "mixed" | "divergent";
  };
  financialHealth?: {
    overallScore: number;
    tier: "Strong" | "Healthy" | "Moderate" | "Weak";
    dimensions: Array<{
      key: string;
      label: string;
      weightPct: number;
      score: number;
      detail: string;
    }>;
  };
  anomalies?: Array<{
    date: string;
    metric: "daily_return" | "volume_surge" | "volatility_20d";
    observedValue: number;
    baselineMean: number;
    baselineStd: number;
    zScore: number;
    severity: "high" | "moderate";
    summary: string;
    nearbyHeadlines: string[];
    caveat: string;
  }>;
  sentimentSummary: SentimentSummary;
  fundamentalScorecard: FundamentalScorecard;
  analysis: StockMindAnalysis;
  source: DataSourceKind;
  sourceNote: string;
}

export interface SearchResultItem {
  symbol: string;
  name: string;
  exchange: string;
  sector: string;
  type: "EQUITY" | "ETF";
}

export interface PortfolioHolding {
  symbol: string;
  name: string;
  sector: string;
  shares: number;
  avgCost: number;
  addedAt: string;
}

export interface ProviderStatus {
  yahooFinance: boolean;
  alphaVantageConfigured?: boolean;
  finnhubConfigured?: boolean;
  geminiConfigured?: boolean;
  groqConfigured?: boolean;
  openaiConfigured?: boolean;
  hermesCliConfigured?: boolean;
  nvidiaNimConfigured?: boolean;
  llmConfigured?: boolean;
  llmModel?: string;
  googleOAuthConfigured?: boolean;
  secUserAgentEmail?: string;
  alphaVantageCallsToday?: number;
  alphaVantageDailyLimit?: number;
  userReportsDailyLimit?: number;
  databaseKind?: "postgres" | "sqlite";
  redisStatus?: "connected" | "disabled" | "unavailable";
}

export interface LiveTickSnapshot {
  symbol: string;
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
  volume: number;
  timestamp: string;
  feedSource: "redis-ws" | "yahoo-live" | "simulated-tick";
  latencyMs?: number;
  marketOpen: boolean;
  marketSessionLabel: string;
}

export interface IntradayHorizonPrediction {
  horizonMinutes: number;
  label: string;
  bearPrice: number;
  basePrice: number;
  bullPrice: number;
  bearReturnPct: number;
  baseReturnPct: number;
  bullReturnPct: number;
  probabilityUpPct: number;
  sampleCount: number;
  confidence: "high" | "medium" | "low" | "insufficient";
}

export interface IntradaySessionPrediction {
  modelName: string;
  generatedAt: string;
  currentPrice: number;
  vwap: number;
  vwapUpper1: number;
  vwapLower1: number;
  vwapDistancePct: number;
  vwapZScore: number;
  orbHigh: number | null;
  orbLow: number | null;
  orbState: "Above ORB High" | "Below ORB Low" | "Inside ORB" | "Unavailable";
  volumeSurgeRatio: number;
  intradayBias: SignalBias;
  regime:
    | "Trend Expansion"
    | "VWAP Mean-Reversion"
    | "High-Vol Breakout"
    | "Consolidation";
  horizons: IntradayHorizonPrediction[];
  disclaimer: string;
}

export interface LiveMarketStreamEvent {
  tick: LiveTickSnapshot;
  bars: OHLCVBar[];
  vwapSeries: (number | null)[];
  intradayPrediction: IntradaySessionPrediction;
  exchangeTimeLabel: string;
}
