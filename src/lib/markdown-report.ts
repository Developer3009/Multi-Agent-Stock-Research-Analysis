import { formatCompactNumber, formatCurrency } from "@/lib/format";
import type { StockDetailPayload } from "@/types/stock";

export function buildReportMarkdown(payload: StockDetailPayload): string {
  const docs = payload.sourceDocuments ?? [];
  const risk = payload.riskMetrics;
  const dq = payload.dataQuality;

  const lines: string[] = [
    `# ${payload.quote.name} (${payload.quote.symbol}) — Lucid Trade AI Research Report`,
    "",
    `- **Research generated at:** ${payload.analysis.generatedAt}`,
    `- **Data as of:** ${dq?.dataAsOf ?? payload.quote.updatedAt}`,
    `- **Primary price provider:** ${payload.source.toUpperCase()} (${payload.sourceNote})`,
    `- **CIK:** ${payload.fundamentals.cik ?? "Not resolved"}`,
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
    `- **Market Cap:** $${formatCompactNumber(payload.quote.marketCap)}`,
    `- **Latest Close:** ${formatCurrency(payload.quote.price)}`,
    `- **P/E (TTM / Forward):** ${payload.fundamentals.peRatio ?? "N/A"}x / ${payload.fundamentals.forwardPe ?? "N/A"}x`,
    `- **Revenue Growth (YoY):** ${payload.fundamentals.revenueGrowthPct !== null ? `${payload.fundamentals.revenueGrowthPct.toFixed(1)}%` : "N/A"}`,
    `- **Profit Margin:** ${payload.fundamentals.profitMarginPct !== null ? `${payload.fundamentals.profitMarginPct.toFixed(1)}%` : "N/A"}`,
    `- **Debt / Equity:** ${payload.fundamentals.debtToEquity !== null ? `${payload.fundamentals.debtToEquity.toFixed(2)}x` : "N/A"}`,
    `- **Return on Equity (ROE):** ${payload.fundamentals.roePct !== null && payload.fundamentals.roePct !== undefined ? `${payload.fundamentals.roePct.toFixed(1)}%` : "N/A"}`,
    "",
    `## 4. Technical Indicators (Descriptive Historical Metrics Only)`,
    `- **Composite Technical Bias:** ${payload.technicalSummary.overallBias} (${payload.technicalSummary.score}/100)`,
    `- **RSI-14 (Wilder):** ${payload.technicalSummary.latestRsi?.toFixed(1) ?? "N/A"}`,
    `- **MACD (12/26/9):** ${payload.technicalSummary.latestMacd?.toFixed(2) ?? "N/A"}`,
    `- **SMA-50 / SMA-200:** ${payload.technicalSummary.latestSma50?.toFixed(2) ?? "N/A"} / ${payload.technicalSummary.latestSma200?.toFixed(2) ?? "N/A"}`,
    `- **Support / Resistance:** $${payload.technicalSummary.supportLevel.toFixed(2)} / $${payload.technicalSummary.resistanceLevel.toFixed(2)}`,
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
              `- **${h.horizonDays}-Day Range:** Bear $${h.bearPrice.toFixed(2)} (${h.bearReturnPct}%) · Base $${h.basePrice.toFixed(2)} (${h.baseReturnPct}%) · Bull $${h.bullPrice.toFixed(2)} (${h.bullReturnPct}%) | Hit-Rate: ${h.directionalHitRatePct !== null ? `${h.directionalHitRatePct}%` : "N/A"} | RMSE: ${h.rmsePct !== null ? `${h.rmsePct}%` : "N/A"} (${h.confidence})`
          ),
          `> ${payload.mlForecast.disclaimer}`,
          "",
        ]
      : []),
    `## 7. Bull Drivers & Bear Watchouts`,
    ...payload.analysis.bullCase.map((item) => `- **Bull:** ${item}`),
    ...payload.analysis.bearCase.map((item) => `- **Risk:** ${item}`),
    "",
    `## 8. Official Announcements & News (${payload.sentimentSummary.label})`,
    ...(payload.news.length > 0
      ? payload.news.map(
          (item) =>
            `- [${item.title}](${item.url}) — ${item.publisher} (${item.sentiment})`
        )
      : ["- Official announcement feed unavailable."]),
    "",
    `## 9. Source References`,
    ...(docs.length > 0
      ? docs.map(
          (doc, idx) =>
            `- [SRC-${String(idx + 1).padStart(2, "0")}] [${doc.title}](${doc.sourceUrl}) · ${doc.provider} · Retrieved ${doc.retrievedAt}`
        )
      : [`- Primary data provider: ${payload.source.toUpperCase()}`]),
    "",
    `## 10. Limitations & Disclaimer`,
    `> ${payload.analysis.disclaimer}`
  );

  return lines.join("\n");
}
