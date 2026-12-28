export interface LiteracyTopic {
  id: string;
  term: string;
  aliases: string[];
  category: "valuation" | "fundamental" | "technical" | "risk" | "ml_stats";
  shortDefinition: string;
  howToRead: string;
  caveat: string;
}

export const LITERACY_TOPICS: LiteracyTopic[] = [
  {
    id: "pe_ratio",
    term: "P/E Ratio (Price-to-Earnings)",
    aliases: ["pe", "p/e", "price to earnings", "forward pe"],
    category: "valuation",
    shortDefinition: "Compares the current share price to earnings per share (EPS) over the trailing or forward 12 months.",
    howToRead: "A higher P/E often signals growth expectations; a lower P/E may signal mature cash flows, cyclical peaks, or elevated risk.",
    caveat: "Always compare within the same sector and accounting standard; negative or depressed earnings distort P/E.",
  },
  {
    id: "pb_ratio",
    term: "P/B Ratio (Price-to-Book)",
    aliases: ["pb", "p/b", "price to book"],
    category: "valuation",
    shortDefinition: "Share price divided by net asset (book) value per share.",
    howToRead: "Especially informative for banks, insurers, and asset-heavy businesses where book equity reflects earning capacity.",
    caveat: "Asset-light software and consumer brands often trade at high P/B because intangibles are not capitalized on the balance sheet.",
  },
  {
    id: "roe",
    term: "ROE (Return on Equity)",
    aliases: ["roe", "return on equity"],
    category: "fundamental",
    shortDefinition: "Net income divided by shareholders' equity, measuring how efficiently equity capital generates profit.",
    howToRead: "Sustained ROE above 15% typically indicates durable profitability or capital efficiency.",
    caveat: "High financial leverage (debt) can artificially inflate ROE; verify alongside Debt-to-Equity.",
  },
  {
    id: "debt_to_equity",
    term: "Debt-to-Equity (D/E)",
    aliases: ["d/e", "debt to equity", "leverage"],
    category: "fundamental",
    shortDefinition: "Total debt divided by shareholders' equity, capturing balance-sheet leverage.",
    howToRead: "Lower ratios generally imply greater financial cushion during downturns or rising interest rates.",
    caveat: "Financial institutions and utilities naturally operate with higher leverage than technology firms.",
  },
  {
    id: "dcf",
    term: "DCF (Discounted Cash Flow)",
    aliases: ["dcf", "discounted cash flow", "intrinsic value"],
    category: "valuation",
    shortDefinition: "Estimates intrinsic value by discounting projected future free cash flows and a terminal value back to today.",
    howToRead: "Useful for testing what growth rate and discount rate (WACC) the market price currently implies.",
    caveat: "Highly sensitive to WACC and terminal growth assumptions; always read alongside the sensitivity matrix.",
  },
  {
    id: "wacc",
    term: "WACC (Weighted Average Cost of Capital)",
    aliases: ["wacc", "discount rate", "cost of capital"],
    category: "valuation",
    shortDefinition: "Blended required return of equity and debt holders, weighted by market capital structure.",
    howToRead: "Higher WACC reduces the present value of distant cash flows; lower WACC increases implied valuation.",
    caveat: "Terminal growth must always remain strictly lower than WACC or the perpetuity formula breaks down.",
  },
  {
    id: "terminal_growth",
    term: "Terminal Growth Rate",
    aliases: ["terminal growth", "perpetuity growth"],
    category: "valuation",
    shortDefinition: "Long-run sustainable annual growth rate assumed beyond the explicit DCF forecast horizon.",
    howToRead: "Typically anchored near long-term nominal GDP growth / inflation (around 2%–4% for mature markets).",
    caveat: "Small changes in terminal growth disproportionately swing implied per-share DCF values.",
  },
  {
    id: "iqr",
    term: "IQR Outlier Filtering",
    aliases: ["iqr", "interquartile range", "outlier"],
    category: "ml_stats",
    shortDefinition: "Interquartile range (Q3 − Q1) used to flag extreme peer multiples outside [Q1 − 1.5×IQR, Q3 + 1.5×IQR].",
    howToRead: "Removing extreme outliers keeps peer-group median and mean multiples grounded in representative companies.",
    caveat: "Outliers may be genuine structural winners or distressed turnarounds — inspect excluded peers manually.",
  },
  {
    id: "rsi",
    term: "RSI-14 (Wilder Relative Strength Index)",
    aliases: ["rsi", "rsi14", "rsi-14", "relative strength"],
    category: "technical",
    shortDefinition: "Momentum oscillator ranging from 0 to 100 based on average gains vs. losses over 14 sessions.",
    howToRead: "Above 70 is classically tagged overbought; below 30 is tagged oversold; 40–60 reflects neutral momentum.",
    caveat: "Strong trends can stay overbought or oversold for weeks; RSI is descriptive, not a reversal guarantee.",
  },
  {
    id: "macd",
    term: "MACD (12, 26, 9)",
    aliases: ["macd", "moving average convergence"],
    category: "technical",
    shortDefinition: "Difference between EMA-12 and EMA-26 plotted alongside its 9-period EMA signal line and histogram.",
    howToRead: "Histogram turning positive shows accelerating short-term trend momentum relative to the baseline.",
    caveat: "Lagging indicator that can whipsaw during sideways range-bound markets.",
  },
  {
    id: "bollinger",
    term: "Bollinger Bands (20, 2)",
    aliases: ["bollinger", "bb", "bands"],
    category: "technical",
    shortDefinition: "SMA-20 center line flanked by ±2 rolling standard deviation bands.",
    howToRead: "Narrow squeezes reflect compressed volatility; outer-band touches highlight stretched short-term moves.",
    caveat: "A band touch alone is not a reversal signal — breakouts frequently ride the upper or lower band.",
  },
  {
    id: "vwap",
    term: "VWAP (Volume-Weighted Average Price)",
    aliases: ["vwap"],
    category: "technical",
    shortDefinition: "Intraday average price weighted by traded volume across the session.",
    howToRead: "Price above VWAP reflects buyer-weighted session control; below VWAP reflects seller-weighted pressure.",
    caveat: "Most meaningful for intraday sessions; resets at the market open each day.",
  },
  {
    id: "orb",
    term: "ORB (15-Minute Opening Range Breakout)",
    aliases: ["orb", "opening range"],
    category: "technical",
    shortDefinition: "Captures the high and low printed during the first 15 minutes of a trading session.",
    howToRead: "Sustained breaks above ORB High or below ORB Low flag directional intraday expansion regimes.",
    caveat: "False breakouts happen frequently around low-volume opens or macro announcements.",
  },
  {
    id: "atr",
    term: "ATR-14 (Average True Range)",
    aliases: ["atr", "true range"],
    category: "risk",
    shortDefinition: "Smoothed average of daily high-to-low trading ranges accounting for overnight gaps.",
    howToRead: "Useful for calibrating volatility-aware stop-loss distances and position sizing.",
    caveat: "Measures volatility magnitude only — never price direction.",
  },
  {
    id: "max_drawdown",
    term: "Maximum Drawdown",
    aliases: ["drawdown", "max drawdown", "mdd"],
    category: "risk",
    shortDefinition: "Largest peak-to-trough percentage decline observed over a historical window.",
    howToRead: "Shows historical downside severity that a holder would have endured from the worst entry point.",
    caveat: "Future drawdowns can exceed historical worst cases during structural or macro shocks.",
  },
  {
    id: "var",
    term: "Value at Risk (95% Historical VaR)",
    aliases: ["var", "value at risk"],
    category: "risk",
    shortDefinition: "5th percentile of historical daily returns, estimating a typical worst-1-in-20 session drop.",
    howToRead: "A 95% daily VaR of 2.8% means 95% of historical sessions lost less than 2.8%.",
    caveat: "VaR says nothing about how severe the worst 5% tail losses can be.",
  },
  {
    id: "z_score",
    term: "Z-Score Anomaly",
    aliases: ["z-score", "zscore", "anomaly", "anomalies"],
    category: "ml_stats",
    shortDefinition: "Counts how many standard deviations a session's return, volume, or volatility lies from its rolling baseline.",
    howToRead: "|Z| ≥ 2.5 flags a statistically unusual session worthy of news and filing review.",
    caveat: "Temporal proximity to a headline does not prove statistical causation.",
  },
  {
    id: "cagr",
    term: "CAGR (Compound Annual Growth Rate)",
    aliases: ["cagr", "compound annual"],
    category: "fundamental",
    shortDefinition: "Smoothed annualized growth rate linking a beginning value and ending value over elapsed years.",
    howToRead: "Allows apples-to-apples comparisons across multi-year revenue or earnings histories.",
    caveat: "Masks intermediate volatility and cannot be computed cleanly when the starting value is zero or negative.",
  },
  {
    id: "adx",
    term: "ADX-14 (Average Directional Index)",
    aliases: ["adx", "adx-14", "trend strength"],
    category: "technical",
    shortDefinition: "Wilder's trend-strength gauge (0–100) paired with +DI and -DI directional lines.",
    howToRead: "Above 25 signals a strong active trend; below 20 indicates a sideways, range-bound, or choppy market.",
    caveat: "ADX measures trend strength only — not direction. Check +DI vs -DI or price slope for direction.",
  },
  {
    id: "stochastic",
    term: "Stochastic Oscillator (14, 3)",
    aliases: ["stochastic", "%k", "%d"],
    category: "technical",
    shortDefinition: "Compares a stock's closing price to its high–low range over the past 14 bars (%K smoothed by 3-bar %D).",
    howToRead: "Above 80 reflects stretched upward momentum (overbought); below 20 reflects depressed momentum (oversold).",
    caveat: "In strong uptrends, Stochastic can hover above 80 for extended runs without immediately reversing.",
  },
  {
    id: "obv",
    term: "OBV (On-Balance Volume)",
    aliases: ["obv", "on-balance volume", "on balance volume"],
    category: "technical",
    shortDefinition: "Cumulative running total that adds volume on up-close sessions and subtracts volume on down-close sessions.",
    howToRead: "Rising OBV alongside rising price confirms accumulation; falling OBV warns of distribution underneath the move.",
    caveat: "Absolute OBV numbers don't matter — focus on the slope and divergences vs. price.",
  },
  {
    id: "poc",
    term: "Volume Profile POC (Point of Control)",
    aliases: ["poc", "point of control", "volume profile", "value area"],
    category: "technical",
    shortDefinition: "The exact price zone where the highest share of volume traded over the recent 120-bar window.",
    howToRead: "Acts as a fair-value magnet during consolidation and a key support/resistance pivot after breakouts.",
    caveat: "Derived from OHLCV price-bin distribution rather than exchange-level order-by-order depth.",
  },
  {
    id: "reverse_dcf",
    term: "Reverse-DCF (Implied Growth)",
    aliases: ["reverse dcf", "reverse-dcf", "implied growth"],
    category: "valuation",
    shortDefinition: "Flips a DCF model around: solves for the 5-year FCF growth rate required to justify today's live share price.",
    howToRead: "Compare implied growth vs. actual historical growth to see whether optimism or skepticism is already priced in.",
    caveat: "Sensitive to the chosen WACC and terminal growth rate; inspect alongside the DCF sensitivity matrix.",
  },
  {
    id: "beta",
    term: "Beta",
    aliases: ["beta"],
    category: "risk",
    shortDefinition: "Measures how strongly a stock historically moves relative to the broader benchmark index.",
    howToRead: "Beta of 1.2 moves ~20% more than the market in either direction; below 1.0 indicates lower sensitivity.",
    caveat: "Historical beta shifts over time and does not protect against company-specific shocks.",
  },
  {
    id: "free_cash_flow",
    term: "Free Cash Flow (FCF)",
    aliases: ["fcf", "free cash flow"],
    category: "fundamental",
    shortDefinition: "Operating cash flow minus capital expenditures — the actual cash left for debt reduction, buybacks, or growth.",
    howToRead: "Consistent positive FCF supports durable balance sheets and self-funded expansion.",
    caveat: "High-growth companies investing heavily in capacity may temporarily show lower FCF despite strong demand.",
  },
  {
    id: "composite_score",
    term: "Composite Research Score",
    aliases: ["composite score", "overall score"],
    category: "ml_stats",
    shortDefinition: "Blended 0–100 summary synthesizing fundamental quality, technical trend posture, and headline sentiment.",
    howToRead: "Use as a structured starting compass — always inspect disagreements between agents before drawing conclusions.",
    caveat: "Educational summary score only; not a buy/sell rating or expected return guarantee.",
  },
];

export function getLiteracyTopicById(id: string): LiteracyTopic | null {
  return LITERACY_TOPICS.find((t) => t.id === id) ?? null;
}

export function findLiteracyTopic(query: string): LiteracyTopic | null {
  const lower = query.toLowerCase();
  for (const topic of LITERACY_TOPICS) {
    if (lower.includes(topic.term.toLowerCase().split(" (")[0].toLowerCase())) {
      return topic;
    }
    if (topic.aliases.some((alias) => new RegExp(`\\b${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(lower))) {
      return topic;
    }
  }
  return null;
}
