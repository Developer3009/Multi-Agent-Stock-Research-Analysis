import { formatCurrency, formatMarketCap } from "@/lib/format";
import type { StockDetailPayload } from "@/types/stock";

export function buildReportMarkdown(payload: StockDetailPayload): string {
  const docs = payload.sourceDocuments ?? [];
  const risk = payload.riskMetrics;
  const dq = payload.dataQuality;
  const currency = payload.quote.currency || "USD";

  const isSimulated = payload.source === "simulated" || Boolean(dq?.staleData);

  const lines: string[] = [
    `# ${payload.quote.name} (${payload.quote.symbol}) — Lucid Trade AI Research Report`,
    "",
    `> **Educational Research Only — Not Investment Advice:** Nothing in this report constitutes financial advice or a buy/sell recommendation.`,
    ...(isSimulated
      ? [
          "",
          `> **WARNING — SIMULATED / FALLBACK MARKET DATA:** Live exchange feeds were unavailable or Simulated mode was selected. Prices, OHLCV indicators, and citations reflect deterministic fallback models rather than live exchange prints.`,
        ]
      : []),
    "",
    `- **Research generated at:** ${payload.analysis.generatedAt}`,
    `- **Data as of:** ${dq?.dataAsOf ?? payload.quote.updatedAt}`,
    `- **Primary price provider:** ${payload.source.toUpperCase()} (${payload.sourceNote})`,
    `- **Exchange / Currency:** ${payload.quote.exchange} (${currency})`,
    ...(currency === "INR"
      ? []
      : [`- **CIK:** ${payload.fundamentals.cik ?? "Not resolved"}`]),
    `- **Synthesis engine:** ${payload.analysis.engine}`,
    "",
    `## 1. Executive Overview`,
    payload.analysis.summary,
    "",
    `## 2. Data Quality & Coverage`,
    `- **Valid OHLCV bars:** ${dq?.validBars ?? payload.bars.length}`,
    `- **Duplicate dates removed:** ${dq?.duplicateDatesRemoved ?? 0}`,
    `- **SEC XBRL facts available:** ${dq?.secFactsAvailable ? "Yes" : "Fallback / Partial"}`,
    `- **Stale cache flag:** ${dq?.staleData ? "Yes (cached fallback)" : "No"}`,
  ];

  if (dq?.warnings?.length) {
    lines.push(`- **Warnings:** ${dq.warnings.join("; ")}`);
  }

  lines.push(
    "",
    `## 3. Fundamental Metrics (Provider Facts + Calculated Ratios)`,
    `- **Market Cap:** ${formatMarketCap(payload.quote.marketCap, currency)}`,
    `- **Latest Close:** ${formatCurrency(payload.quote.price, currency)}`,
    `- **P/E (TTM / Forward):** ${payload.fundamentals.peRatio ?? "N/A"}x / ${payload.fundamentals.forwardPe ?? "N/A"}x`,
    `- **Price / Book (P/B):** ${payload.fundamentals.pbRatio !== null && payload.fundamentals.pbRatio !== undefined ? `${payload.fundamentals.pbRatio.toFixed(2)}x` : "N/A"}`,
    `- **Revenue Growth (YoY):** ${payload.fundamentals.revenueGrowthPct !== null ? `${payload.fundamentals.revenueGrowthPct.toFixed(1)}%` : "N/A"}`,
    `- **Profit Margin:** ${payload.fundamentals.profitMarginPct !== null ? `${payload.fundamentals.profitMarginPct.toFixed(1)}%` : "N/A"}`,
    `- **Debt / Equity:** ${payload.fundamentals.debtToEquity !== null ? `${payload.fundamentals.debtToEquity.toFixed(2)}x` : "N/A"}`,
    `- **Return on Equity (ROE):** ${payload.fundamentals.roePct !== null && payload.fundamentals.roePct !== undefined ? `${payload.fundamentals.roePct.toFixed(1)}%` : "N/A"}`,
    "",
    `## 4. Technical Indicators (Descriptive Historical Metrics Only)`,
    `- **Composite Technical Bias:** ${payload.technicalSummary.overallBias} (${payload.technicalSummary.score}/100)`,
    `- **RSI-14 (Wilder):** ${payload.technicalSummary.latestRsi?.toFixed(1) ?? "N/A"}`,
    `- **MACD (12/26/9):** ${payload.technicalSummary.latestMacd?.toFixed(2) ?? "N/A"}`,
    `- **SMA-50 / SMA-200:** ${payload.technicalSummary.latestSma50 != null ? formatCurrency(payload.technicalSummary.latestSma50, currency) : "N/A"} / ${payload.technicalSummary.latestSma200 != null ? formatCurrency(payload.technicalSummary.latestSma200, currency) : "N/A"}`,
    `- **Support / Resistance:** ${formatCurrency(payload.technicalSummary.supportLevel, currency)} / ${formatCurrency(payload.technicalSummary.resistanceLevel, currency)}`,
    "",
    `## 5. Risk & Agent Alignment`,
    `- **Annualized Historical Volatility:** ${risk?.annualizedVolatilityPct !== null && risk?.annualizedVolatilityPct !== undefined ? `${risk.annualizedVolatilityPct.toFixed(1)}%` : "N/A"}`,
    `- **Maximum Drawdown (${risk?.windowLabel ?? "Window"}):** ${risk?.maxDrawdownPct !== null && risk?.maxDrawdownPct !== undefined ? `${risk.maxDrawdownPct.toFixed(1)}%` : "N/A"}`,
    `- **Alignment Note:** ${payload.analysis.technicalAlignment}`,
    "",
    ...(payload.mlForecast
      ? [
          `## 6. Statistical ML Scenarios (${payload.mlForecast.modelName})`,
          ...payload.mlForecast.horizons.map(
            (h) =>
              `- **${h.horizonDays}-Day Range:** Bear ${formatCurrency(h.bearPrice, currency)} (${h.bearReturnPct}%) · Base ${formatCurrency(h.basePrice, currency)} (${h.baseReturnPct}%) · Bull ${formatCurrency(h.bullPrice, currency)} (${h.bullReturnPct}%) | Hit-Rate: ${h.directionalHitRatePct !== null ? `${h.directionalHitRatePct}%` : "N/A"} | RMSE: ${h.rmsePct !== null ? `${h.rmsePct}%` : "N/A"} (${h.confidence})`
          ),
          `> ${payload.mlForecast.disclaimer}`,
          "",
        ]
      : []),
    `## 7. Bull Drivers & Bear Watchouts`,
    ...payload.analysis.bullCase.map((item) => `- **Bull:** ${item}`),
    ...payload.analysis.bearCase.map((item) => `- **Risk:** ${item}`),
    "",
    `## 8. Cross-Agent Coordination & Disagreements`,
    ...(payload.coordination
      ? [
          `- **Consensus Level:** ${payload.coordination.consensusLevel.toUpperCase()}`,
          ...payload.coordination.agreements.map((a) => `- **Agreement:** ${a}`),
          ...payload.coordination.disagreements.map((d) => `- **Disagreement:** ${d}`),
          ...payload.coordination.unresolvedSignals.map((u) => `- **Unresolved:** ${u}`),
        ]
      : [`- ${payload.analysis.technicalAlignment}`]),
    "",
    ...(payload.financialHealth
      ? [
          `## 9. 5-Dimension Financial Health (${payload.financialHealth.overallScore}/100 — ${payload.financialHealth.tier})`,
          ...payload.financialHealth.dimensions.map(
            (d) => `- **${d.label} (${d.weightPct}%):** ${d.score}/100 — ${d.detail}`
          ),
          "",
        ]
      : []),
    ...(payload.anomalies && payload.anomalies.length > 0
      ? [
          `## 10. Detected Statistical Anomalies (|Z| >= 2.5)`,
          ...payload.anomalies.slice(0, 6).map(
            (a) => `- **${a.date} [${a.metric}, ${a.severity}]:** ${a.summary}`
          ),
          "",
        ]
      : []),
    `## 11. Official Announcements & News (${payload.sentimentSummary.label})`,
    ...(payload.news.length > 0
      ? payload.news.map(
          (item) =>
            `- [${item.title}](${item.url}) — ${item.publisher} (${item.sentiment}${item.eventTag ? `, ${item.eventTag}` : ""})`
        )
      : ["- Official announcement feed unavailable."]),
    "",
    `## 12. Source References`,
    ...(docs.length > 0
      ? docs.map(
          (doc, idx) =>
            `- [SRC-${String(idx + 1).padStart(2, "0")}] [${doc.title}](${doc.sourceUrl}) · ${doc.provider} · Retrieved ${doc.retrievedAt}`
        )
      : [`- Primary data provider: ${payload.source.toUpperCase()}`]),
    "",
    `## 13. Limitations & Disclaimer`,
    `> ${payload.analysis.disclaimer}`
  );

  return lines.join("\n");
}
