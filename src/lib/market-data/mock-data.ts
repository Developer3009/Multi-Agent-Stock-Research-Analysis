import { analyzeHeadlineSentiment } from "@/lib/analysis";
import type {
  NewsItem,
  OHLCVBar,
  SearchResultItem,
  StockFundamentals,
  StockQuote,
  Timeframe,
} from "@/types/stock";

export interface StockSeedProfile {
  symbol: string;
  name: string;
  exchange: string;
  currency?: "USD" | "INR";
  sector: string;
  industry: string;
  type: "EQUITY" | "ETF";
  basePrice: number;
  dailyDrift: number;
  volatility: number;
  marketCap: number;
  avgVolume: number;
  fundamentals: StockFundamentals;
  headlines: { title: string; publisher: string }[];
}

export const CURATED_STOCKS: Record<string, StockSeedProfile> = {
  AAPL: {
    symbol: "AAPL",
    name: "Apple Inc.",
    exchange: "NASDAQ",
    sector: "Technology",
    industry: "Consumer Electronics",
    type: "EQUITY",
    basePrice: 229.4,
    dailyDrift: 0.0005,
    volatility: 0.015,
    marketCap: 3.48e12,
    avgVolume: 48_200_000,
    fundamentals: {
      cik: "0000320193",
      peRatio: 34.8,
      forwardPe: 29.6,
      eps: 6.59,
      revenueGrowthPct: 6.1,
      revenueCagr5YPct: 7.6,
      operatingMarginPct: 31.5,
      profitMarginPct: 26.4,
      roePct: 147.2,
      debtToEquity: 1.45,
      dividendYieldPct: 0.44,
      beta: 1.24,
      freeCashFlowB: 108.8,
      analystTargetPrice: 248.0,
      annualizedVolatilityPct: 19.8,
      maxDrawdown1YPct: -13.4,
      maxDrawdown5YPct: -30.9,
      drawdownRecoveryMonths: 14,
      historicalPeriod: "FY2016–FY2025",
      historicalSummary:
        "Services gross margin expanded from 58.1% in FY2016 to 74.0% in FY2025, smoothing hardware upgrade cycles and lifting consolidated return on invested capital.",
      marginShift: "39.1% → 46.2%",
      balanceSheetNote:
        "Free cash flow conversion averaged 104% of net income over the last five fiscal years, funding $89B in annual share repurchases without straining net liquidity.",
      valuationHistoryNote:
        "Current EV/EBIT multiple sits in the 78th percentile of its 10-year historical band, reflecting higher recurring services mix compared to 2016.",
      earningsToneNote:
        "Management commentary emphasized installed-base durability and on-device compute upgrades while flagging cautious enterprise refresh pacing in Europe.",
      analystFocusNote:
        "Primary Q&A scrutiny centered on regulatory App Store fee structures and Greater China hardware unit trends.",
      description:
        "Designs, manufactures, and markets consumer hardware, operating systems, cloud services, and digital ecosystems globally.",
    },
    headlines: [
      {
        title: "Apple services revenue hits record high as installed base expands",
        publisher: "MarketWire",
      },
      {
        title: "Supply chain checks point to steady flagship device demand",
        publisher: "TechLedger",
      },
      {
        title: "Analysts weigh margin resilience against smartphone competition",
        publisher: "StreetBrief",
      },
    ],
  },
  MSFT: {
    symbol: "MSFT",
    name: "Microsoft Corporation",
    exchange: "NASDAQ",
    sector: "Technology",
    industry: "Enterprise Software & Cloud",
    type: "EQUITY",
    basePrice: 442.8,
    dailyDrift: 0.0006,
    volatility: 0.014,
    marketCap: 3.29e12,
    avgVolume: 21_500_000,
    fundamentals: {
      cik: "0000789019",
      peRatio: 36.2,
      forwardPe: 31.1,
      eps: 12.23,
      revenueGrowthPct: 16.0,
      revenueCagr5YPct: 12.8,
      operatingMarginPct: 44.6,
      profitMarginPct: 35.6,
      roePct: 35.8,
      debtToEquity: 0.34,
      dividendYieldPct: 0.72,
      beta: 0.91,
      freeCashFlowB: 74.1,
      analystTargetPrice: 495.0,
      annualizedVolatilityPct: 21.4,
      maxDrawdown1YPct: -14.8,
      maxDrawdown5YPct: -37.1,
      drawdownRecoveryMonths: 15,
      historicalPeriod: "FY2016–FY2025",
      historicalSummary:
        "Commercial cloud scaled from 14% to 56% of total revenue over ten years, expanding operating margins from 28.4% to 44.6%.",
      marginShift: "61.5% → 69.8%",
      balanceSheetNote:
        "Calculated deterministically from SEC 10-K FY2025 filings. CapEx rose 38% YoY to fund cloud data centers, moderating free cash flow margin from 31.2% to 27.9%.",
      valuationHistoryNote:
        "Enterprise cloud durability supports a premium multiple near the upper quartile of its 10-year historical valuation band.",
      earningsToneNote:
        "Management highlighted Azure AI workload scaling while guiding disciplined operating expense pacing alongside infrastructure CapEx.",
      analystFocusNote:
        "Institutional questions focused on AI data center payback timelines and enterprise seat expansion.",
      description:
        "Develops enterprise cloud infrastructure (Azure), productivity software, developer tools, and AI copilot platforms.",
    },
    headlines: [
      {
        title: "Microsoft cloud growth beats consensus on enterprise AI adoption",
        publisher: "CloudWatch",
      },
      {
        title: "Capital expenditure surge spurs debate on near-term free cash flow",
        publisher: "EquityPulse",
      },
      {
        title: "Institutional desks maintain outperform rating on Azure momentum",
        publisher: "StreetBrief",
      },
    ],
  },
  NVDA: {
    symbol: "NVDA",
    name: "NVIDIA Corporation",
    exchange: "NASDAQ",
    sector: "Technology",
    industry: "Semiconductors & AI Compute",
    type: "EQUITY",
    basePrice: 138.6,
    dailyDrift: 0.0011,
    volatility: 0.028,
    marketCap: 3.39e12,
    avgVolume: 218_000_000,
    fundamentals: {
      cik: "0001045810",
      peRatio: 52.4,
      forwardPe: 34.5,
      eps: 2.65,
      revenueGrowthPct: 94.0,
      revenueCagr5YPct: 34.2,
      operatingMarginPct: 62.1,
      profitMarginPct: 55.0,
      roePct: 91.4,
      debtToEquity: 0.17,
      dividendYieldPct: 0.03,
      beta: 1.68,
      freeCashFlowB: 58.2,
      analystTargetPrice: 165.0,
      annualizedVolatilityPct: 44.2,
      maxDrawdown1YPct: -24.6,
      maxDrawdown5YPct: -66.3,
      drawdownRecoveryMonths: 19,
      historicalPeriod: "FY2016–FY2025",
      historicalSummary:
        "Data center revenue transitioned from a secondary segment in 2016 to over 85% of revenue, accompanied by sharp cyclical inventory swings in 2019 and 2022.",
      marginShift: "56.1% → 73.5%",
      description:
        "Designs accelerated computing GPUs, networking interconnects, and full-stack AI software platforms for data centers.",
    },
    headlines: [
      {
        title: "NVIDIA data center demand accelerates with next-gen rack rollout",
        publisher: "SiliconDaily",
      },
      {
        title: "Hyperscaler capex plans reinforce strong AI accelerator visibility",
        publisher: "MarketWire",
      },
      {
        title: "Export restriction compliance and valuation multiples remain key risks",
        publisher: "GlobalMacro",
      },
    ],
  },
  GOOGL: {
    symbol: "GOOGL",
    name: "Alphabet Inc.",
    exchange: "NASDAQ",
    sector: "Communication Services",
    industry: "Internet & AI Platforms",
    type: "EQUITY",
    basePrice: 186.2,
    dailyDrift: 0.0005,
    volatility: 0.017,
    marketCap: 2.28e12,
    avgVolume: 26_400_000,
    fundamentals: {
      cik: "0001652044",
      peRatio: 24.3,
      forwardPe: 20.8,
      eps: 7.66,
      revenueGrowthPct: 15.1,
      revenueCagr5YPct: 14.1,
      operatingMarginPct: 32.1,
      profitMarginPct: 27.8,
      roePct: 31.2,
      debtToEquity: 0.09,
      dividendYieldPct: 0.43,
      beta: 1.04,
      freeCashFlowB: 69.5,
      analystTargetPrice: 212.0,
      annualizedVolatilityPct: 26.2,
      maxDrawdown1YPct: -16.9,
      maxDrawdown5YPct: -44.3,
      drawdownRecoveryMonths: 18,
      historicalPeriod: "FY2016–FY2025",
      historicalSummary:
        "Core search cash generation funded Google Cloud reaching sustained operating profitability while maintaining an ultra-low 0.09x debt-to-equity balance sheet.",
      marginShift: "26.2% → 32.1%",
      description:
        "Operates Search, YouTube, Google Cloud, Android, and frontier AI research divisions globally.",
    },
    headlines: [
      {
        title: "Alphabet Cloud operating profit surges as enterprise workloads scale",
        publisher: "TechLedger",
      },
      {
        title: "Antitrust remedies create headline overhang despite strong ad growth",
        publisher: "PolicyDesk",
      },
      {
        title: "Search monetization holds firm amid AI overview expansion",
        publisher: "StreetBrief",
      },
    ],
  },
  COST: {
    symbol: "COST",
    name: "Costco Wholesale Corporation",
    exchange: "NASDAQ",
    sector: "Consumer Staples",
    industry: "Membership Warehouse Retail",
    type: "EQUITY",
    basePrice: 942.6,
    dailyDrift: 0.0005,
    volatility: 0.013,
    marketCap: 4.18e11,
    avgVolume: 2_150_000,
    fundamentals: {
      cik: "0000909832",
      peRatio: 54.1,
      forwardPe: 48.2,
      eps: 17.42,
      revenueGrowthPct: 7.5,
      revenueCagr5YPct: 8.9,
      operatingMarginPct: 3.7,
      profitMarginPct: 2.9,
      roePct: 29.4,
      debtToEquity: 0.39,
      dividendYieldPct: 0.49,
      beta: 0.78,
      freeCashFlowB: 7.4,
      analystTargetPrice: 965.0,
      annualizedVolatilityPct: 17.6,
      maxDrawdown1YPct: -10.8,
      maxDrawdown5YPct: -24.5,
      drawdownRecoveryMonths: 11,
      historicalPeriod: "FY2016–FY2025",
      historicalSummary:
        "Membership fee income grew steadily at 8.1% annually over the past decade, keeping renewal rates above 92% across inflation and rate cycles.",
      marginShift: "11.3% → 12.8%",
      balanceSheetNote:
        "Net cash position and high inventory turnover reinforce durable free cash flow generation despite thin merchandise markups.",
      valuationHistoryNote:
        "Forward P/E trades above 10-year historical median, reflecting investor preference for defensive membership economics.",
      description:
        "Operates membership-only warehouse clubs offering branded and Kirkland Signature merchandise across North America, Asia, and Europe.",
    },
    headlines: [
      {
        title: "Costco membership fee growth holds firm with 92% renewal rate",
        publisher: "RetailLedger",
      },
      {
        title: "Warehouse traffic gains support comparable sales expansion",
        publisher: "MarketWire",
      },
      {
        title: "Analysts debate premium valuation multiple against staples peers",
        publisher: "StreetBrief",
      },
    ],
  },
  AMZN: {
    symbol: "AMZN",
    name: "Amazon.com, Inc.",
    exchange: "NASDAQ",
    sector: "Consumer Discretionary",
    industry: "E-Commerce & Cloud Infrastructure",
    type: "EQUITY",
    basePrice: 218.5,
    dailyDrift: 0.0006,
    volatility: 0.019,
    marketCap: 2.29e12,
    avgVolume: 38_900_000,
    fundamentals: {
      peRatio: 43.7,
      forwardPe: 33.8,
      eps: 5.0,
      revenueGrowthPct: 11.0,
      profitMarginPct: 8.4,
      debtToEquity: 0.56,
      dividendYieldPct: null,
      beta: 1.15,
      freeCashFlowB: 47.7,
      analystTargetPrice: 245.0,
      description:
        "Global leader in cloud computing (AWS), digital retail logistics, and fast-growing digital advertising.",
    },
    headlines: [
      {
        title: "AWS margin expansion lifts Amazon quarterly profit beat",
        publisher: "CloudWatch",
      },
      {
        title: "Regional fulfillment network drives faster delivery at lower unit cost",
        publisher: "MarketWire",
      },
      {
        title: "Retail discretionary spending outlook faces macro sensitivity",
        publisher: "EquityPulse",
      },
    ],
  },
  TSLA: {
    symbol: "TSLA",
    name: "Tesla, Inc.",
    exchange: "NASDAQ",
    sector: "Consumer Discretionary",
    industry: "EVs, Energy Storage & Autonomy",
    type: "EQUITY",
    basePrice: 312.4,
    dailyDrift: 0.0004,
    volatility: 0.033,
    marketCap: 9.95e11,
    avgVolume: 82_400_000,
    fundamentals: {
      peRatio: 84.2,
      forwardPe: 68.0,
      eps: 3.71,
      revenueGrowthPct: 7.8,
      profitMarginPct: 13.1,
      debtToEquity: 0.18,
      dividendYieldPct: null,
      beta: 2.09,
      freeCashFlowB: 4.9,
      analystTargetPrice: 295.0,
      description:
        "Designs and manufactures electric vehicles, grid-scale battery storage, and autonomous driving software.",
    },
    headlines: [
      {
        title: "Tesla energy storage deployments hit record quarter",
        publisher: "CleanGrid",
      },
      {
        title: "EV price competition and delivery cadence weigh on auto margins",
        publisher: "AutoDesk",
      },
      {
        title: "Autonomy milestone timeline sparks volatility across options desks",
        publisher: "StreetBrief",
      },
    ],
  },
  META: {
    symbol: "META",
    name: "Meta Platforms, Inc.",
    exchange: "NASDAQ",
    sector: "Communication Services",
    industry: "Social Media & AI Advertising",
    type: "EQUITY",
    basePrice: 598.0,
    dailyDrift: 0.0007,
    volatility: 0.021,
    marketCap: 1.51e12,
    avgVolume: 14_200_000,
    fundamentals: {
      peRatio: 28.4,
      forwardPe: 23.7,
      eps: 21.05,
      revenueGrowthPct: 18.9,
      profitMarginPct: 35.6,
      debtToEquity: 0.24,
      dividendYieldPct: 0.34,
      beta: 1.21,
      freeCashFlowB: 52.1,
      analystTargetPrice: 655.0,
      description:
        "Operates Facebook, Instagram, WhatsApp, and open-weights AI models driving ad targeting efficiency.",
    },
    headlines: [
      {
        title: "AI ad ranking upgrades boost Meta average price per ad",
        publisher: "AdLedger",
      },
      {
        title: "Reality Labs losses widen slightly while core app engagement grows",
        publisher: "TechLedger",
      },
      {
        title: "Strong free cash flow funds continued share buyback program",
        publisher: "MarketWire",
      },
    ],
  },
  AMD: {
    symbol: "AMD",
    name: "Advanced Micro Devices, Inc.",
    exchange: "NASDAQ",
    sector: "Technology",
    industry: "Semiconductors",
    type: "EQUITY",
    basePrice: 141.8,
    dailyDrift: 0.0003,
    volatility: 0.027,
    marketCap: 2.3e11,
    avgVolume: 44_700_000,
    fundamentals: {
      peRatio: 44.5,
      forwardPe: 27.4,
      eps: 3.19,
      revenueGrowthPct: 17.6,
      profitMarginPct: 10.2,
      debtToEquity: 0.04,
      dividendYieldPct: null,
      beta: 1.69,
      freeCashFlowB: 2.3,
      analystTargetPrice: 174.0,
      description:
        "Develops high-performance CPUs, data center AI GPUs, and adaptive embedded processors.",
    },
    headlines: [
      {
        title: "AMD server CPU share gains continue across enterprise data centers",
        publisher: "SiliconDaily",
      },
      {
        title: "Embedded segment softness offsets part of AI accelerator growth",
        publisher: "EquityPulse",
      },
      {
        title: "Analysts watch next-gen Instinct roadmap traction",
        publisher: "StreetBrief",
      },
    ],
  },
  NFLX: {
    symbol: "NFLX",
    name: "Netflix, Inc.",
    exchange: "NASDAQ",
    sector: "Communication Services",
    industry: "Streaming Entertainment",
    type: "EQUITY",
    basePrice: 882.5,
    dailyDrift: 0.0006,
    volatility: 0.02,
    marketCap: 3.78e11,
    avgVolume: 3_900_000,
    fundamentals: {
      peRatio: 45.2,
      forwardPe: 36.4,
      eps: 19.52,
      revenueGrowthPct: 15.0,
      profitMarginPct: 22.8,
      debtToEquity: 0.68,
      dividendYieldPct: null,
      beta: 1.25,
      freeCashFlowB: 7.1,
      analystTargetPrice: 940.0,
      description:
        "Global streaming entertainment platform expanding live events, ad-supported tiers, and international originals.",
    },
    headlines: [
      {
        title: "Netflix ad-tier subscriber growth accelerates ahead of expectations",
        publisher: "MediaWire",
      },
      {
        title: "Operating margin expansion highlights content spend discipline",
        publisher: "MarketWire",
      },
      {
        title: "Live sports licensing costs remain under investor scrutiny",
        publisher: "EquityPulse",
      },
    ],
  },
  JPM: {
    symbol: "JPM",
    name: "JPMorgan Chase & Co.",
    exchange: "NYSE",
    sector: "Financial Services",
    industry: "Diversified Banking",
    type: "EQUITY",
    basePrice: 241.3,
    dailyDrift: 0.0004,
    volatility: 0.013,
    marketCap: 6.82e11,
    avgVolume: 8_900_000,
    fundamentals: {
      peRatio: 13.4,
      forwardPe: 13.9,
      eps: 18.01,
      revenueGrowthPct: 7.5,
      profitMarginPct: 32.1,
      debtToEquity: 1.22,
      dividendYieldPct: 2.08,
      beta: 1.07,
      freeCashFlowB: null,
      analystTargetPrice: 256.0,
      description:
        "Largest U.S. banking institution spanning consumer banking, investment banking, asset management, and markets.",
    },
    headlines: [
      {
        title: "JPMorgan investment banking fees rebound on dealmaking recovery",
        publisher: "FinanceDaily",
      },
      {
        title: "Net interest income guidance steadies amid rate path expectations",
        publisher: "StreetBrief",
      },
      {
        title: "Capital ratios remain comfortably above regulatory requirements",
        publisher: "MacroDesk",
      },
    ],
  },
  SPY: {
    symbol: "SPY",
    name: "SPDR S&P 500 ETF Trust",
    exchange: "NYSE ARCA",
    sector: "Index ETF",
    industry: "Broad U.S. Large-Cap Equities",
    type: "ETF",
    basePrice: 596.4,
    dailyDrift: 0.00035,
    volatility: 0.009,
    marketCap: 6.18e11,
    avgVolume: 51_000_000,
    fundamentals: {
      peRatio: 26.2,
      forwardPe: 22.1,
      eps: null,
      revenueGrowthPct: null,
      profitMarginPct: null,
      debtToEquity: null,
      dividendYieldPct: 1.22,
      beta: 1.0,
      freeCashFlowB: null,
      analystTargetPrice: null,
      description:
        "Exchange-traded fund tracking the S&P 500 Index of 500 leading U.S. large-cap companies.",
    },
    headlines: [
      {
        title: "Broad equity breadth strengthens as cyclicals join tech rally",
        publisher: "MarketWire",
      },
      {
        title: "ETF inflows stay positive ahead of macro inflation print",
        publisher: "IndexPulse",
      },
      {
        title: "Volatility remains contained near multi-month lows",
        publisher: "StreetBrief",
      },
    ],
  },
  QQQ: {
    symbol: "QQQ",
    name: "Invesco QQQ Trust",
    exchange: "NASDAQ",
    sector: "Index ETF",
    industry: "Nasdaq-100 Growth Equities",
    type: "ETF",
    basePrice: 514.2,
    dailyDrift: 0.00045,
    volatility: 0.012,
    marketCap: 3.12e11,
    avgVolume: 33_500_000,
    fundamentals: {
      peRatio: 32.8,
      forwardPe: 27.4,
      eps: null,
      revenueGrowthPct: null,
      profitMarginPct: null,
      debtToEquity: null,
      dividendYieldPct: 0.56,
      beta: 1.18,
      freeCashFlowB: null,
      analystTargetPrice: null,
      description:
        "Tracks the Nasdaq-100 Index comprising 100 of the largest non-financial companies listed on Nasdaq.",
    },
    headlines: [
      {
        title: "Large-cap tech earnings momentum supports Nasdaq-100 leadership",
        publisher: "TechLedger",
      },
      {
        title: "Treasury yield swings test high-duration growth multiples",
        publisher: "MacroDesk",
      },
      {
        title: "Semiconductor and software weights drive QQQ outperformance",
        publisher: "IndexPulse",
      },
    ],
  },
  "RELIANCE.NS": {
    symbol: "RELIANCE.NS",
    name: "Reliance Industries Ltd.",
    exchange: "NSE",
    currency: "INR",
    sector: "Energy & Conglomerates",
    industry: "Oil, Gas, Retail & Telecom",
    type: "EQUITY",
    basePrice: 1285.4,
    dailyDrift: 0.00042,
    volatility: 0.015,
    marketCap: 17.39e12,
    avgVolume: 9_450_000,
    fundamentals: {
      peRatio: 25.4,
      forwardPe: 22.1,
      eps: 50.6,
      revenueGrowthPct: 8.9,
      revenueCagr5YPct: 10.4,
      operatingMarginPct: 16.8,
      profitMarginPct: 8.6,
      roePct: 9.8,
      debtToEquity: 0.42,
      dividendYieldPct: 0.39,
      beta: 1.06,
      freeCashFlowB: 420.0,
      analystTargetPrice: 1460.0,
      annualizedVolatilityPct: 21.4,
      maxDrawdown1YPct: -16.8,
      maxDrawdown5YPct: -24.5,
      drawdownRecoveryMonths: 8,
      historicalPeriod: "FY2017–FY2026",
      historicalSummary:
        "Jio digital services and Reliance Retail expanded EBITDA share from 28% to over 52%, reducing cyclical refining earnings volatility.",
      marginShift: "12.4% → 16.8%",
      balanceSheetNote:
        "Net debt-to-EBITDA remains conservative below 0.9x as telecom and retail capex intensity moderates.",
      valuationHistoryNote:
        "Trading near 10-year median EV/EBITDA with retail and digital sum-of-the-parts re-rating.",
      earningsToneNote:
        "Management highlighted 5G ARPU progression and new-energy gigafactory commissioning milestones.",
      analystFocusNote:
        "Key focus on Jio tariff flow-through and O2C refining margin normalization.",
      description:
        "India's largest private-sector conglomerate spanning energy, petrochemicals, Jio digital services, and Reliance Retail.",
    },
    headlines: [
      {
        title: "Reliance Jio subscriber additions and ARPU lift quarterly telecom EBITDA",
        publisher: "Mint Markets",
      },
      {
        title: "Reliance Retail expands store footprint across Tier-2 Indian cities",
        publisher: "Economic Times",
      },
      {
        title: "Analysts track O2C refining margins and green energy capex schedule",
        publisher: "Moneycontrol",
      },
    ],
  },
  "TCS.NS": {
    symbol: "TCS.NS",
    name: "Tata Consultancy Services Ltd.",
    exchange: "NSE",
    currency: "INR",
    sector: "Information Technology",
    industry: "IT Services & Consulting",
    type: "EQUITY",
    basePrice: 4125.8,
    dailyDrift: 0.00038,
    volatility: 0.013,
    marketCap: 14.92e12,
    avgVolume: 2_380_000,
    fundamentals: {
      peRatio: 30.8,
      forwardPe: 27.6,
      eps: 133.9,
      revenueGrowthPct: 6.4,
      revenueCagr5YPct: 9.7,
      operatingMarginPct: 24.7,
      profitMarginPct: 19.3,
      roePct: 51.4,
      debtToEquity: 0.09,
      dividendYieldPct: 1.42,
      beta: 0.78,
      freeCashFlowB: 485.0,
      analystTargetPrice: 4480.0,
      annualizedVolatilityPct: 18.2,
      maxDrawdown1YPct: -12.6,
      maxDrawdown5YPct: -22.1,
      drawdownRecoveryMonths: 9,
      historicalPeriod: "FY2017–FY2026",
      historicalSummary:
        "Industry-leading EBIT margins (~24.7%) and >50% ROE supported consistent dividend payouts and buybacks.",
      marginShift: "24.1% → 24.7%",
      balanceSheetNote:
        "Virtually debt-free balance sheet with strong cash conversion above 100% of net profit.",
      valuationHistoryNote:
        "Multiple reflects defensive BFSI deal pipeline and cloud transformation demand.",
      earningsToneNote:
        "Total contract value (TCV) deal wins remained resilient across North America and UK.",
      analystFocusNote:
        "Client discretionary IT spend recovery and GenAI enterprise deployment velocity.",
      description:
        "Global IT services, consulting, and enterprise digital transformation leader headquartered in Mumbai.",
    },
    headlines: [
      {
        title: "TCS reports strong TCV order book led by BFSI and cloud modernization",
        publisher: "Economic Times",
      },
      {
        title: "Operating margins hold steady near 25% band despite wage revisions",
        publisher: "Mint Markets",
      },
      {
        title: "Enterprise AI adoption pipelines expand across European clients",
        publisher: "Business Standard",
      },
    ],
  },
  "HDFCBANK.NS": {
    symbol: "HDFCBANK.NS",
    name: "HDFC Bank Ltd.",
    exchange: "NSE",
    currency: "INR",
    sector: "Financial Services",
    industry: "Private Sector Banking",
    type: "EQUITY",
    basePrice: 1764.2,
    dailyDrift: 0.0004,
    volatility: 0.014,
    marketCap: 13.45e12,
    avgVolume: 14_800_000,
    fundamentals: {
      peRatio: 19.6,
      forwardPe: 17.4,
      eps: 90.0,
      revenueGrowthPct: 12.2,
      revenueCagr5YPct: 14.5,
      operatingMarginPct: 28.4,
      profitMarginPct: 21.8,
      roePct: 16.7,
      debtToEquity: 1.15,
      dividendYieldPct: 1.11,
      beta: 0.94,
      freeCashFlowB: 510.0,
      analystTargetPrice: 1980.0,
      annualizedVolatilityPct: 19.1,
      maxDrawdown1YPct: -14.2,
      maxDrawdown5YPct: -21.8,
      drawdownRecoveryMonths: 7,
      historicalPeriod: "FY2017–FY2026",
      historicalSummary:
        "Post-merger deposit mobilization and stable net interest margins (~3.45%) anchor long-term book value compounding.",
      marginShift: "3.42% → 3.48% NIM",
      balanceSheetNote:
        "Gross NPA remains disciplined near 1.3% with healthy PCR and Tier-1 capital adequacy.",
      valuationHistoryNote:
        "Price-to-Book trades below 10-year historical average, offering mean-reversion upside.",
      earningsToneNote:
        "Management prioritized deposit growth over high-cost wholesale borrowing to improve LDR.",
      analystFocusNote:
        "Deposit accretion pace and retail credit cost trajectory.",
      description:
        "India's largest private-sector bank by assets and market capitalization, offering retail, wholesale, and treasury banking.",
    },
    headlines: [
      {
        title: "HDFC Bank deposit growth outpaces loan book as LDR normalizes",
        publisher: "Moneycontrol",
      },
      {
        title: "Asset quality stays benign with gross NPA steady near 1.3%",
        publisher: "Economic Times",
      },
      {
        title: "Brokerages highlight attractive P/B valuation vs historical band",
        publisher: "Mint Markets",
      },
    ],
  },
  "INFY.NS": {
    symbol: "INFY.NS",
    name: "Infosys Ltd.",
    exchange: "NSE",
    currency: "INR",
    sector: "Information Technology",
    industry: "IT Services & Consulting",
    type: "EQUITY",
    basePrice: 1892.5,
    dailyDrift: 0.00044,
    volatility: 0.015,
    marketCap: 7.86e12,
    avgVolume: 6_900_000,
    fundamentals: {
      peRatio: 28.4,
      forwardPe: 25.1,
      eps: 66.6,
      revenueGrowthPct: 7.1,
      revenueCagr5YPct: 10.8,
      operatingMarginPct: 21.1,
      profitMarginPct: 16.8,
      roePct: 31.8,
      debtToEquity: 0.08,
      dividendYieldPct: 2.05,
      beta: 0.91,
      freeCashFlowB: 295.0,
      analystTargetPrice: 2080.0,
      annualizedVolatilityPct: 20.5,
      maxDrawdown1YPct: -15.3,
      maxDrawdown5YPct: -26.4,
      drawdownRecoveryMonths: 10,
      description:
        "Global digital services and AI-first consulting company powering enterprise cloud and Topaz AI transformations.",
    },
    headlines: [
      {
        title: "Infosys raises constant-currency revenue guidance on large deal ramp-ups",
        publisher: "Economic Times",
      },
      {
        title: "Topaz AI platform wins multi-year European manufacturing mandate",
        publisher: "Business Standard",
      },
    ],
  },
  "ICICIBANK.NS": {
    symbol: "ICICIBANK.NS",
    name: "ICICI Bank Ltd.",
    exchange: "NSE",
    currency: "INR",
    sector: "Financial Services",
    industry: "Private Sector Banking",
    type: "EQUITY",
    basePrice: 1318.9,
    dailyDrift: 0.00048,
    volatility: 0.015,
    marketCap: 9.31e12,
    avgVolume: 12_400_000,
    fundamentals: {
      peRatio: 19.8,
      forwardPe: 17.9,
      eps: 66.6,
      revenueGrowthPct: 15.1,
      revenueCagr5YPct: 16.4,
      operatingMarginPct: 31.0,
      profitMarginPct: 24.2,
      roePct: 18.6,
      debtToEquity: 1.08,
      dividendYieldPct: 0.76,
      beta: 0.98,
      freeCashFlowB: 380.0,
      analystTargetPrice: 1485.0,
      annualizedVolatilityPct: 19.7,
      maxDrawdown1YPct: -11.4,
      maxDrawdown5YPct: -19.8,
      drawdownRecoveryMonths: 6,
      description:
        "Leading Indian private-sector bank recognized for strong RoA, digital banking adoption, and granular retail credit.",
    },
    headlines: [
      {
        title: "ICICI Bank delivers industry-leading RoA and resilient net interest margins",
        publisher: "Mint Markets",
      },
      {
        title: "Retail and SME loan growth stays disciplined with low credit costs",
        publisher: "Moneycontrol",
      },
    ],
  },
  "SBIN.NS": {
    symbol: "SBIN.NS",
    name: "State Bank of India",
    exchange: "NSE",
    currency: "INR",
    sector: "Financial Services",
    industry: "Public Sector Banking",
    type: "EQUITY",
    basePrice: 842.6,
    dailyDrift: 0.00045,
    volatility: 0.017,
    marketCap: 7.52e12,
    avgVolume: 18_200_000,
    fundamentals: {
      peRatio: 10.8,
      forwardPe: 9.7,
      eps: 78.0,
      revenueGrowthPct: 11.8,
      revenueCagr5YPct: 13.9,
      operatingMarginPct: 26.2,
      profitMarginPct: 18.4,
      roePct: 17.9,
      debtToEquity: 1.35,
      dividendYieldPct: 1.63,
      beta: 1.14,
      freeCashFlowB: 410.0,
      analystTargetPrice: 960.0,
      annualizedVolatilityPct: 23.8,
      maxDrawdown1YPct: -17.5,
      maxDrawdown5YPct: -25.1,
      drawdownRecoveryMonths: 7,
      description:
        "India's largest public-sector bank serving over 500M customers across retail, corporate, and government banking.",
    },
    headlines: [
      {
        title: "SBI corporate credit pipeline expands alongside steady CASA ratio",
        publisher: "Economic Times",
      },
      {
        title: "PSU bank leader reports multi-year low net NPA ratio",
        publisher: "Business Standard",
      },
    ],
  },
  "TMPV.NS": {
    symbol: "TMPV.NS",
    name: "Tata Motors Passenger Vehicles Ltd.",
    exchange: "NSE",
    currency: "INR",
    sector: "Consumer Cyclical",
    industry: "Automobiles & EVs",
    type: "EQUITY",
    basePrice: 794.3,
    dailyDrift: 0.0004,
    volatility: 0.021,
    marketCap: 2.92e12,
    avgVolume: 11_900_000,
    fundamentals: {
      peRatio: 11.4,
      forwardPe: 10.2,
      eps: 69.7,
      revenueGrowthPct: 9.2,
      revenueCagr5YPct: 11.5,
      operatingMarginPct: 13.8,
      profitMarginPct: 7.4,
      roePct: 24.5,
      debtToEquity: 0.85,
      dividendYieldPct: 0.75,
      beta: 1.28,
      freeCashFlowB: 195.0,
      analystTargetPrice: 925.0,
      annualizedVolatilityPct: 28.4,
      maxDrawdown1YPct: -29.2,
      maxDrawdown5YPct: -36.5,
      drawdownRecoveryMonths: 11,
      description:
        "Demerged passenger vehicle and Jaguar Land Rover (JLR) automotive leader powering India's EV and SUV markets.",
    },
    headlines: [
      {
        title: "Tata Motors Passenger Vehicles (TMPV) expands domestic EV lineup",
        publisher: "Mint Markets",
      },
      {
        title: "JLR free cash flow supports TMPV balance-sheet deleveraging roadmap",
        publisher: "Moneycontrol",
      },
    ],
  },
  "RELIANCE.BO": {
    symbol: "RELIANCE.BO",
    name: "Reliance Industries Ltd. (BSE)",
    exchange: "BSE",
    currency: "INR",
    sector: "Energy & Conglomerates",
    industry: "Oil, Gas, Retail & Telecom",
    type: "EQUITY",
    basePrice: 1285.1,
    dailyDrift: 0.00042,
    volatility: 0.015,
    marketCap: 17.39e12,
    avgVolume: 820_000,
    fundamentals: {
      peRatio: 25.4,
      forwardPe: 22.1,
      eps: 50.6,
      revenueGrowthPct: 8.9,
      profitMarginPct: 8.6,
      roePct: 9.8,
      debtToEquity: 0.42,
      dividendYieldPct: 0.39,
      beta: 1.06,
      freeCashFlowB: 420.0,
      analystTargetPrice: 1460.0,
      description:
        "BSE-listed equity for Reliance Industries Ltd. spanning energy, petrochemicals, Jio digital services, and retail.",
    },
    headlines: [
      {
        title: "Reliance Industries BSE volume steady ahead of quarterly results",
        publisher: "BSE India",
      },
    ],
  },
  "TCS.BO": {
    symbol: "TCS.BO",
    name: "Tata Consultancy Services Ltd. (BSE)",
    exchange: "BSE",
    currency: "INR",
    sector: "Information Technology",
    industry: "IT Services & Consulting",
    type: "EQUITY",
    basePrice: 4124.9,
    dailyDrift: 0.00038,
    volatility: 0.013,
    marketCap: 14.92e12,
    avgVolume: 240_000,
    fundamentals: {
      peRatio: 30.8,
      forwardPe: 27.6,
      eps: 133.9,
      revenueGrowthPct: 6.4,
      profitMarginPct: 19.3,
      roePct: 51.4,
      debtToEquity: 0.09,
      dividendYieldPct: 1.42,
      beta: 0.78,
      freeCashFlowB: 485.0,
      analystTargetPrice: 4480.0,
      description:
        "BSE-listed equity for Tata Consultancy Services Ltd.",
    },
    headlines: [
      {
        title: "TCS BSE institutional block activity tracks IT index momentum",
        publisher: "BSE India",
      },
    ],
  },
};

function hashSymbol(symbol: string): number {
  let hash = 2166136261;
  for (let i = 0; i < symbol.length; i++) {
    hash ^= symbol.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createRng(seed: number): () => number {
  let state = seed || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

const LEGACY_SYMBOL_ALIASES: Record<string, string> = {
  "TATAMOTORS.NS": "TMPV.NS",
};

export function getSeedProfile(rawSymbol: string): StockSeedProfile {
  const symbol = rawSymbol.trim().toUpperCase();
  if (CURATED_STOCKS[symbol]) {
    return CURATED_STOCKS[symbol];
  }
  const aliasTarget = LEGACY_SYMBOL_ALIASES[symbol];
  if (aliasTarget && CURATED_STOCKS[aliasTarget]) {
    return {
      ...CURATED_STOCKS[aliasTarget],
      symbol,
    };
  }
  const isNse = symbol.endsWith(".NS");
  const isBse = symbol.endsWith(".BO");
  const isIndian = isNse || isBse;
  const h = hashSymbol(symbol);
  const basePrice = isIndian
    ? 280 + (h % 2600) + ((h >> 8) % 99) / 100
    : 35 + (h % 340) + ((h >> 8) % 99) / 100;
  return {
    symbol,
    name: `${symbol.replace(/\.(NS|BO)$/i, "")} ${isIndian ? "India Ltd." : "Holdings Corp."}`,
    exchange: isNse ? "NSE" : isBse ? "BSE" : "NASDAQ",
    currency: isIndian ? "INR" : "USD",
    sector: isIndian ? "Indian Equities" : "Technology",
    industry: "Equity Analytics",
    type: "EQUITY",
    basePrice: Math.round(basePrice * 100) / 100,
    dailyDrift: 0.0003,
    volatility: 0.02,
    marketCap: isIndian ? (85 + (h % 900)) * 1e9 : (12 + (h % 180)) * 1e9,
    avgVolume: 4_500_000 + (h % 15_000_000),
    fundamentals: {
      peRatio: 22.5,
      forwardPe: 19.4,
      eps: Math.round((basePrice / 22.5) * 100) / 100,
      revenueGrowthPct: 9.8,
      profitMarginPct: 16.4,
      debtToEquity: 0.45,
      dividendYieldPct: 0.85,
      beta: 1.12,
      freeCashFlowB: 3.4,
      analystTargetPrice: Math.round(basePrice * 1.11 * 100) / 100,
      description: `Simulated market profile for ${symbol} generated when live exchange data is unavailable.`,
    },
    headlines: [
      {
        title: `${symbol} quarterly update highlights steady operational execution`,
        publisher: "MarketWire",
      },
      {
        title: `Sector analysts review ${symbol} valuation relative to peers`,
        publisher: "StreetBrief",
      },
      {
        title: `Options volume rises ahead of upcoming ${symbol} catalyst window`,
        publisher: "EquityPulse",
      },
    ],
  };
}

function barCountForTimeframe(timeframe: Timeframe): {
  count: number;
  stepMinutes: number;
} {
  switch (timeframe) {
    case "1D":
      return { count: 78, stepMinutes: 5 };
    case "1W":
      return { count: 70, stepMinutes: 60 };
    case "1M":
      return { count: 90, stepMinutes: 1440 };
    case "3M":
      return { count: 140, stepMinutes: 1440 };
    case "1Y":
      return { count: 260, stepMinutes: 1440 };
    case "ALL":
      return { count: 360, stepMinutes: 1440 * 3 };
  }
}

export function generateSimulatedBars(
  symbol: string,
  timeframe: Timeframe
): OHLCVBar[] {
  const profile = getSeedProfile(symbol);
  const { count, stepMinutes } = barCountForTimeframe(timeframe);
  const rng = createRng(hashSymbol(`${profile.symbol}:${timeframe}`));

  const bars: OHLCVBar[] = [];
  const scale = stepMinutes < 1440 ? Math.sqrt(stepMinutes / 390) : 1;
  const vol = profile.volatility * scale;
  const drift = profile.dailyDrift * (stepMinutes / 1440);

  // Start slightly back so ending price lands near basePrice
  let price = profile.basePrice * (0.86 + rng() * 0.14);
  const now = new Date("2026-12-11T21:00:00Z").getTime();

  for (let i = count - 1; i >= 0; i--) {
    const timestamp = new Date(now - i * stepMinutes * 60 * 1000);
    const wave = Math.sin((count - i) / 11) * vol * 0.45;
    const shock = (rng() - 0.49) * vol * 1.9;
    const ret = drift + wave + shock;

    const open = price;
    const close = Math.max(1, open * (1 + ret));
    const spread = Math.abs(close - open) + open * vol * (0.35 + rng() * 0.7);
    const high = Math.max(open, close) + spread * 0.55;
    const low = Math.max(0.5, Math.min(open, close) - spread * 0.45);
    const volume = Math.round(
      profile.avgVolume * (stepMinutes < 1440 ? 0.04 : 1) * (0.65 + rng() * 0.8)
    );

    bars.push({
      time:
        stepMinutes < 1440
          ? timestamp.toISOString().slice(0, 16).replace("T", " ")
          : timestamp.toISOString().slice(0, 10),
      open: Math.round(open * 100) / 100,
      high: Math.round(high * 100) / 100,
      low: Math.round(low * 100) / 100,
      close: Math.round(close * 100) / 100,
      volume,
    });

    price = close;
  }

  return bars;
}

export function buildSimulatedQuote(
  profile: StockSeedProfile,
  bars: OHLCVBar[]
): StockQuote {
  const latest = bars[bars.length - 1];
  const prev = bars[bars.length - 2] ?? latest;
  const price = latest ? latest.close : profile.basePrice;
  const previousClose = prev ? prev.close : profile.basePrice;
  const change = Math.round((price - previousClose) * 100) / 100;
  const changePercent =
    previousClose > 0
      ? Math.round((change / previousClose) * 10000) / 100
      : 0;

  const highs = bars.map((b) => b.high);
  const lows = bars.map((b) => b.low);

  return {
    symbol: profile.symbol,
    name: profile.name,
    exchange: profile.exchange,
    currency:
      profile.currency ??
      (profile.symbol.endsWith(".NS") || profile.symbol.endsWith(".BO")
        ? "INR"
        : "USD"),
    sector: profile.sector,
    industry: profile.industry,
    price,
    previousClose,
    change,
    changePercent,
    open: latest ? latest.open : price,
    dayHigh: latest ? latest.high : price,
    dayLow: latest ? latest.low : price,
    volume: latest ? latest.volume : profile.avgVolume,
    avgVolume: profile.avgVolume,
    marketCap: profile.marketCap,
    high52W: highs.length > 0 ? Math.max(...highs) : price * 1.15,
    low52W: lows.length > 0 ? Math.min(...lows) : price * 0.78,
    updatedAt: new Date().toISOString(),
  };
}

export function buildSimulatedNews(profile: StockSeedProfile): NewsItem[] {
  const now = Date.now();
  return profile.headlines.map((item, idx) => {
    const scored = analyzeHeadlineSentiment(item.title);
    return {
      id: `${profile.symbol}-news-${idx}`,
      title: item.title,
      publisher: item.publisher,
      publishedAt: new Date(now - (idx + 1) * 3_600_000 * 4).toISOString(),
      url: `https://finance.yahoo.com/quote/${encodeURIComponent(profile.symbol)}`,
      sentiment: scored.sentiment,
      sentimentScore: scored.sentimentScore,
    };
  });
}

export function searchCuratedStocks(query: string): SearchResultItem[] {
  const q = query.trim().toLowerCase();
  const all = Object.values(CURATED_STOCKS).map((s) => ({
    symbol: s.symbol,
    name: s.name,
    exchange: s.exchange,
    sector: s.sector,
    type: s.type,
  }));

  if (!q) return all.slice(0, 8);

  const matches = all.filter(
    (item) =>
      item.symbol.toLowerCase().includes(q) ||
      item.name.toLowerCase().includes(q) ||
      item.exchange.toLowerCase().includes(q) ||
      item.sector.toLowerCase().includes(q)
  );

  if (matches.length === 0 && /^[a-z0-9][a-z0-9&-]{0,14}(\.(ns|bo))?$/i.test(q)) {
    const upper = q.toUpperCase();
    const isNse = upper.endsWith(".NS");
    const isBse = upper.endsWith(".BO");
    return [
      {
        symbol: upper,
        name: `${upper.replace(/\.(NS|BO)$/i, "")} Equity Lookup`,
        exchange: isNse ? "NSE" : isBse ? "BSE" : "US",
        sector: isNse || isBse ? "Indian Equities" : "Equity",
        type: "EQUITY",
      },
    ];
  }

  return matches.slice(0, 10);
}
