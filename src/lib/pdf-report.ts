import { formatCurrency, formatMarketCap } from "@/lib/format";
import type { StageRunRecord, StockDetailPayload } from "@/types/stock";

function normalizePdfText(raw: string): string {
  return raw
    .replace(/₹/g, "INR ")
    .replace(/—|–/g, "-")
    .replace(/·/g, "|")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/→/g, "->")
    .replace(/≤/g, "<=")
    .replace(/≥/g, ">=")
    .replace(/×/g, "x")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapePdfString(raw: string): string {
  return normalizePdfText(raw)
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrapLine(text: string, maxChars: number): string[] {
  const clean = normalizePdfText(text);
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

interface PdfLine {
  text: string;
  font: "F1" | "F2"; // F1=Helvetica, F2=Helvetica-Bold
  size: number;
  spaceAfter: number;
  color?: [number, number, number];
}

/**
 * Pure TypeScript zero-dependency multi-page PDF 1.4 generator.
 * Produces a valid downloadable PDF directly on Node.js / serverless without
 * browser headless runtimes or font bundling issues (normalizing ₹ -> "INR ").
 */
export function buildReportPdfBuffer(
  payload: StockDetailPayload,
  stageRuns: StageRunRecord[] = []
): Buffer {
  const currency = payload.quote.currency || "USD";
  const contentLines: PdfLine[] = [];

  const pushHeading = (text: string) => {
    contentLines.push({
      text: normalizePdfText(text),
      font: "F2",
      size: 13,
      spaceAfter: 5,
      color: [0.71, 0.33, 0.04],
    });
  };

  const pushBody = (text: string, size = 9.5, color: [number, number, number] = [0.12, 0.16, 0.22]) => {
    const wrapped = wrapLine(text, Math.floor(88 * (9.5 / size)));
    for (const w of wrapped) {
      contentLines.push({ text: w, font: "F1", size, spaceAfter: 3.5, color });
    }
  };

  const pushSpacer = (pts = 6) => {
    contentLines.push({ text: "", font: "F1", size: pts, spaceAfter: 0 });
  };

  // Title banner
  contentLines.push({
    text: normalizePdfText(`${payload.quote.name} (${payload.quote.symbol})`),
    font: "F2",
    size: 18,
    spaceAfter: 4,
    color: [0.07, 0.09, 0.14],
  });
  contentLines.push({
    text: normalizePdfText(
      `Lucid Trade AI Multi-Agent Equity Research Report | ${payload.quote.exchange} (${currency})`
    ),
    font: "F1",
    size: 10,
    spaceAfter: 4,
    color: [0.35, 0.4, 0.48],
  });
  contentLines.push({
    text: normalizePdfText(
      `Generated: ${payload.analysis.generatedAt} | Source: ${payload.source.toUpperCase()} | Engine: ${payload.analysis.engine}`
    ),
    font: "F1",
    size: 8.5,
    spaceAfter: 8,
    color: [0.4, 0.45, 0.52],
  });

  if (payload.source === "simulated" || payload.dataQuality?.staleData) {
    pushBody(
      "WARNING: SIMULATED / FALLBACK MARKET DATASET. Verify live exchange quotes independently.",
      9,
      [0.65, 0.2, 0.05]
    );
    pushSpacer(4);
  }

  pushBody(
    "EDUCATIONAL RESEARCH ONLY - NOT FINANCIAL ADVICE OR A BUY/SELL RECOMMENDATION.",
    8.5,
    [0.5, 0.15, 0.15]
  );
  pushSpacer(8);

  // 1. Executive Summary
  pushHeading("1. Executive Overview");
  pushBody(`Headline: ${payload.analysis.headline}`);
  pushBody(`Stance: ${payload.analysis.stance} | Composite Score: ${payload.analysis.compositeScore}/100`);
  pushBody(payload.analysis.summary);
  pushSpacer(6);

  // 2. Market & Fundamental Snapshot
  pushHeading("2. Price & Fundamental Metrics");
  const rows = [
    `Price: ${formatCurrency(payload.quote.price, currency)} | Market Cap: ${formatMarketCap(payload.quote.marketCap, currency)}`,
    `52W Range: ${formatCurrency(payload.quote.low52W, currency)} - ${formatCurrency(payload.quote.high52W, currency)}`,
    `P/E (TTM): ${payload.fundamentals.peRatio ?? "N/A"}x | Forward P/E: ${payload.fundamentals.forwardPe ?? "N/A"}x | P/B: ${payload.fundamentals.pbRatio?.toFixed(2) ?? "N/A"}x`,
    `Revenue Growth: ${payload.fundamentals.revenueGrowthPct?.toFixed(1) ?? "N/A"}% | Profit Margin: ${payload.fundamentals.profitMarginPct?.toFixed(1) ?? "N/A"}%`,
    `ROE: ${payload.fundamentals.roePct?.toFixed(1) ?? "N/A"}% | Debt/Equity: ${payload.fundamentals.debtToEquity?.toFixed(2) ?? "N/A"}x | Fundamental Grade: ${payload.fundamentalScorecard.grade} (${payload.fundamentalScorecard.score}/100)`,
  ];
  for (const r of rows) pushBody(r);
  pushSpacer(6);

  // 3. Technical Indicators & Risk
  pushHeading("3. Technical Indicators & Risk Metrics");
  pushBody(
    `Composite Technical Bias: ${payload.technicalSummary.overallBias} (${payload.technicalSummary.score}/100) | RSI-14: ${payload.technicalSummary.latestRsi?.toFixed(1) ?? "N/A"} | MACD: ${payload.technicalSummary.latestMacd?.toFixed(2) ?? "N/A"}`
  );
  pushBody(
    `SMA-50: ${payload.technicalSummary.latestSma50 != null ? formatCurrency(payload.technicalSummary.latestSma50, currency) : "N/A"} | SMA-200: ${payload.technicalSummary.latestSma200 != null ? formatCurrency(payload.technicalSummary.latestSma200, currency) : "N/A"}`
  );
  pushBody(
    `Support: ${formatCurrency(payload.technicalSummary.supportLevel, currency)} | Resistance: ${formatCurrency(payload.technicalSummary.resistanceLevel, currency)}`
  );
  if (payload.riskMetrics) {
    pushBody(
      `Annualized Volatility: ${payload.riskMetrics.annualizedVolatilityPct?.toFixed(1) ?? "N/A"}% | Max Drawdown (${payload.riskMetrics.windowLabel}): ${payload.riskMetrics.maxDrawdownPct?.toFixed(1) ?? "N/A"}%`
    );
  }
  pushBody(`Alignment Note: ${payload.analysis.technicalAlignment}`);
  pushSpacer(6);

  // 4. ML Scenarios
  if (payload.mlForecast && payload.mlForecast.horizons.length > 0) {
    pushHeading(`4. Statistical ML Scenarios (${payload.mlForecast.modelName})`);
    for (const h of payload.mlForecast.horizons) {
      pushBody(
        `${h.horizonDays}D Horizon: Bear ${formatCurrency(h.bearPrice, currency)} (${h.bearReturnPct}%) | Base ${formatCurrency(h.basePrice, currency)} (${h.baseReturnPct}%) | Bull ${formatCurrency(h.bullPrice, currency)} (${h.bullReturnPct}%) | Hit-Rate: ${h.directionalHitRatePct ?? "N/A"}%`
      );
    }
    pushSpacer(6);
  }

  // 5. Bull & Bear Case
  pushHeading("5. Bull Drivers & Risk Watchouts");
  for (const item of payload.analysis.bullCase) pushBody(`+ Bull: ${item}`);
  for (const item of payload.analysis.bearCase) pushBody(`- Risk: ${item}`);
  pushSpacer(6);

  // 6. Agent Execution Trace
  if (stageRuns.length > 0) {
    pushHeading("6. Multi-Agent Execution Trace");
    for (const st of stageRuns) {
      const evCount = st.evidenceIds.length;
      pushBody(`${st.agentName} [${st.status}] | ${evCount} citation(s) | Warnings: ${st.warnings.length}`);
    }
    pushSpacer(6);
  }

  // 7. News & Verified Source Citations
  pushHeading("7. News & Verified Source Citations");
  pushBody(
    `Sentiment Balance: ${payload.sentimentSummary.label} (Score ${payload.sentimentSummary.score}) | +${payload.sentimentSummary.positiveCount} / =${payload.sentimentSummary.neutralCount} / -${payload.sentimentSummary.negativeCount}`
  );
  for (const n of payload.news.slice(0, 8)) {
    pushBody(`* [${n.sentiment.toUpperCase()}] ${n.title} (${n.publisher})`);
  }
  const docs = payload.sourceDocuments ?? [];
  if (docs.length > 0) {
    pushSpacer(4);
    for (const [idx, doc] of docs.slice(0, 12).entries()) {
      pushBody(`[SRC-${String(idx + 1).padStart(2, "0")}] ${doc.title} (${doc.provider}) - ${doc.sourceUrl}`, 8.5);
    }
  }
  pushSpacer(8);

  // 8. Disclaimer
  pushHeading("8. Limitations & Educational Disclaimer");
  pushBody(payload.analysis.disclaimer, 8.5, [0.35, 0.35, 0.35]);

  // Paginate onto A4 pages (595.28 x 841.89 pt)
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const marginX = 46;
  const startY = pageHeight - 48;
  const minY = 50;

  const pages: Array<string[]> = [];
  let currentOps: string[] = [];
  let y = startY;

  const flushPage = () => {
    const pageNum = pages.length + 1;
    currentOps.push(
      `BT /F1 8 Tf 0.45 0.45 0.45 rg ${marginX} 28 Td (Lucid Trade AI - Educational Research Report - Page ${pageNum}) Tj ET`
    );
    pages.push(currentOps);
    currentOps = [];
    y = startY;
  };

  for (const line of contentLines) {
    const step = line.size + line.spaceAfter;
    if (y - step < minY) {
      flushPage();
    }
    if (line.text.length > 0) {
      const [r, g, b] = line.color ?? [0.1, 0.1, 0.1];
      currentOps.push(
        `BT /${line.font} ${line.size} Tf ${r.toFixed(2)} ${g.toFixed(2)} ${b.toFixed(2)} rg ${marginX} ${y.toFixed(2)} Td (${escapePdfString(line.text)}) Tj ET`
      );
    }
    y -= step;
  }
  if (currentOps.length > 0 || pages.length === 0) {
    flushPage();
  }

  // Assemble valid PDF 1.4 binary with exact byte-offset xref table
  const objects: string[] = [];
  const addObj = (body: string): number => {
    objects.push(body);
    return objects.length; // 1-indexed object number
  };

  const catalogId = addObj(""); // placeholder 1
  const pagesId = addObj(""); // placeholder 2
  const fontRegId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const fontBoldId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");

  const pageIds: number[] = [];
  for (const ops of pages) {
    const streamData = ops.join("\n");
    const contentId = addObj(
      `<< /Length ${Buffer.byteLength(streamData, "ascii")} >>\nstream\n${streamData}\nendstream`
    );
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontRegId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(pdf, "ascii"));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(pdf, "ascii");
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, "ascii");
}
