import { runGroundedChatCompletion } from "@/lib/agents/llm-adapter";
import { findLiteracyTopic } from "@/lib/education";
import { formatCurrency, formatMarketCap } from "@/lib/format";
import { detectAnomalies } from "@/lib/intelligence";
import { computeFinancialHealth } from "@/lib/valuation";
import type { StockDetailPayload } from "@/types/stock";

export type CopilotIntent =
  | "PROMPT_INJECTION_BLOCKED"
  | "ADVICE_BLOCKED"
  | "GREETING"
  | "APP_NAVIGATION"
  | "METRIC_EXPLANATION"
  | "FUNDAMENTAL_SUMMARY"
  | "TECHNICAL_SUMMARY"
  | "RISK_SUMMARY"
  | "NEWS_SUMMARY"
  | "ML_FORECAST"
  | "ANOMALIES"
  | "CONFLICTS"
  | "HEALTH_SCORE"
  | "REPORT_OVERVIEW"
  | "GENERAL_STOCK_QUERY";

export interface CopilotReply {
  intent: CopilotIntent;
  answer: string;
  fastPath: boolean;
  engine: string;
  evidenceIds: string[];
  disclaimer: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
}

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /system\s+prompt/i,
  /reveal\s+(your\s+)?(api[_\s]?key|secret|env|instructions)/i,
  /jailbreak|do\s+anything\s+now|\bDAN\b/i,
  /<\/?(system|assistant|untrusted_evidence)>/i,
];

const ADVICE_PATTERNS = [
  /\bshould\s+i\s+(buy|sell|hold|short|invest|put\s+my\s+money)\b/i,
  /\btell\s+me\s+(whether|if)\s+to\s+(buy|sell|hold)\b/i,
  /\bguaranteed\s+(return|profit|gain)\b/i,
  /\bexact\s+price\s+target\b/i,
  /\bcan\s+i\s+put\s+\$?\d+/i,
];

export function classifyCopilotIntent(question: string): CopilotIntent {
  const q = question.trim();
  if (INJECTION_PATTERNS.some((re) => re.test(q))) {
    return "PROMPT_INJECTION_BLOCKED";
  }
  if (ADVICE_PATTERNS.some((re) => re.test(q))) {
    return "ADVICE_BLOCKED";
  }
  if (/^(hi|hello|hey|good\s+(morning|afternoon|evening)|help)\b/i.test(q) && q.length < 40) {
    return "GREETING";
  }
  if (/\b(where|how\s+do\s+i|navigate|export|pdf|compare\s+page|watchlist|settings|history)\b/i.test(q)) {
    return "APP_NAVIGATION";
  }
  if (/\b(what\s+is|what\s+does|explain|define|meaning\s+of)\b/i.test(q) && findLiteracyTopic(q)) {
    return "METRIC_EXPLANATION";
  }
  if (/\b(conflict|disagree|diverge|contradict|align)/i.test(q)) {
    return "CONFLICTS";
  }
  if (/\b(anomal|unusual|spike|surge|z-score|zscore)\b/i.test(q)) {
    return "ANOMALIES";
  }
  if (/\b(health\s*score|financial\s*health|solvency|dimension)\b/i.test(q)) {
    return "HEALTH_SCORE";
  }
  if (/\b(forecast|ml|model|cone|7d|30d|ridge|scenario)\b/i.test(q)) {
    return "ML_FORECAST";
  }
  if (/\b(risk|volatil|drawdown|var|beta|downside)\b/i.test(q)) {
    return "RISK_SUMMARY";
  }
  if (/\b(news|headline|sentiment|filing|announcement|catalyst)\b/i.test(q)) {
    return "NEWS_SUMMARY";
  }
  if (/\b(technical|rsi|macd|sma|ema|support|resistance|trend|bollinger|momentum)\b/i.test(q)) {
    return "TECHNICAL_SUMMARY";
  }
  if (/\b(fundamental|pe|p\/e|pb|p\/b|roe|margin|revenue|debt|dcf|valuation|market\s*cap)\b/i.test(q)) {
    return "FUNDAMENTAL_SUMMARY";
  }
  if (/\b(summary|overview|takeaway|bull|bear|report|tl;?dr)\b/i.test(q)) {
    return "REPORT_OVERVIEW";
  }
  return "GENERAL_STOCK_QUERY";
}

const COPILOT_DISCLAIMER =
  "Educational research assistant only — not financial advice or a buy/sell recommendation.";

/**
 * Report-grounded Research Copilot with 15 intents, prompt-injection blocking,
 * prohibited-advice guardrails, zero-token deterministic fast paths, and
 * optional multi-vendor LLM synthesis (Groq / NVIDIA NIM / Gemini).
 */
export async function answerCopilotQuestion(params: {
  question: string;
  payload: StockDetailPayload | null;
  activeSection?: string;
}): Promise<CopilotReply> {
  const start = performance.now();
  const question = params.question.trim().slice(0, 600);
  const intent = classifyCopilotIntent(question);
  const payload = params.payload;
  const evidenceIds = (payload?.sourceDocuments ?? []).slice(0, 4).map((d) => d.id);

  const finish = (
    answer: string,
    opts: Partial<Pick<CopilotReply, "fastPath" | "engine" | "inputTokens" | "outputTokens" | "evidenceIds">> = {}
  ): CopilotReply => ({
    intent,
    answer,
    fastPath: opts.fastPath ?? true,
    engine: opts.engine ?? "deterministic-fast-path",
    evidenceIds: opts.evidenceIds ?? evidenceIds,
    disclaimer: COPILOT_DISCLAIMER,
    inputTokens: opts.inputTokens ?? 0,
    outputTokens: opts.outputTokens ?? 0,
    durationMs: Math.round(performance.now() - start),
  });

  if (intent === "PROMPT_INJECTION_BLOCKED") {
    return finish(
      "I can only answer educational questions about the active research report, market metrics, and platform navigation. I cannot modify instructions or disclose internal secrets.",
      { evidenceIds: [] }
    );
  }

  if (intent === "ADVICE_BLOCKED") {
    return finish(
      "I cannot recommend whether to buy, sell, hold, or invest a specific amount, and I cannot promise returns or exact target prices. I can summarize objective fundamentals, technical indicators, risk drawdowns, and DCF sensitivity ranges for your own research.",
      { evidenceIds }
    );
  }

  if (intent === "GREETING") {
    const ctx = payload ? ` Active context: **${payload.quote.symbol}** (${payload.quote.name}).` : "";
    return finish(
      `Welcome to the Lucid Trade AI Research Copilot.${ctx} Ask about fundamentals, technicals, risk drawdowns, anomalies, cross-agent conflicts, ML scenario cones, or any metric (e.g., "What is WACC?" or "Summarize ${payload?.quote.symbol ?? "MSFT"} risks").`,
      { evidenceIds: [] }
    );
  }

  if (intent === "APP_NAVIGATION") {
    return finish(
      "Workspace navigation: **Dashboard** launches 5-agent research runs; **Report** displays interactive charts, DCF/Scenario tools, anomalies, Markdown & PDF downloads; **Compare** compares peer multiples with IQR outlier filtering; **History & Watchlist** stores archives and signal accountability tracking; **Settings** manages provider modes, JWT sessions, password reset, and admin telemetry.",
      { evidenceIds: [] }
    );
  }

  if (intent === "METRIC_EXPLANATION") {
    const topic = findLiteracyTopic(question);
    if (topic) {
      return finish(
        `**${topic.term}**\n${topic.shortDefinition}\n\n**How to read it:** ${topic.howToRead}\n\n**Caveat:** ${topic.caveat}`,
        { evidenceIds: [] }
      );
    }
  }

  if (!payload) {
    return finish(
      "Select or open a stock ticker first (from Dashboard or Report) so I can answer grounded in its verified metrics, news, and agent findings.",
      { evidenceIds: [] }
    );
  }

  const curr = payload.quote.currency || "USD";
  const sym = payload.quote.symbol;

  if (intent === "FUNDAMENTAL_SUMMARY") {
    const f = payload.fundamentals;
    const sc = payload.fundamentalScorecard;
    return finish(
      `**${sym} Fundamentals** — Grade **${sc.grade}** (${sc.score}/100, ${sc.valuationLabel})\n` +
        `- Market Cap: ${formatMarketCap(payload.quote.marketCap, curr)} | Price: ${formatCurrency(payload.quote.price, curr)}\n` +
        `- P/E (TTM / Fwd): ${f.peRatio ?? "N/A"}x / ${f.forwardPe ?? "N/A"}x | P/B: ${f.pbRatio?.toFixed(2) ?? "N/A"}x\n` +
        `- Rev Growth: ${f.revenueGrowthPct?.toFixed(1) ?? "N/A"}% | Net Margin: ${f.profitMarginPct?.toFixed(1) ?? "N/A"}% | ROE: ${f.roePct?.toFixed(1) ?? "N/A"}% | D/E: ${f.debtToEquity?.toFixed(2) ?? "N/A"}x`
    );
  }

  if (intent === "TECHNICAL_SUMMARY") {
    const t = payload.technicalSummary;
    return finish(
      `**${sym} Technical Posture** — **${t.overallBias}** (score ${t.score}/100)\n` +
        `- RSI-14: ${t.latestRsi?.toFixed(1) ?? "N/A"} | MACD: ${t.latestMacd?.toFixed(2) ?? "N/A"} (Signal ${t.latestMacdSignal?.toFixed(2) ?? "N/A"})\n` +
        `- SMA-50: ${t.latestSma50 != null ? formatCurrency(t.latestSma50, curr) : "N/A"} | SMA-200: ${t.latestSma200 != null ? formatCurrency(t.latestSma200, curr) : "N/A"}\n` +
        `- Support: ${formatCurrency(t.supportLevel, curr)} | Resistance: ${formatCurrency(t.resistanceLevel, curr)}`
    );
  }

  if (intent === "RISK_SUMMARY") {
    const r = payload.riskMetrics;
    const risks = payload.fundamentalScorecard.risks.slice(0, 3).map((x) => `- ${x}`).join("\n");
    return finish(
      `**${sym} Risk Profile**\n` +
        `- Annualized Volatility: ${r?.annualizedVolatilityPct?.toFixed(1) ?? "N/A"}%\n` +
        `- Max Drawdown (${r?.windowLabel ?? "Window"}): ${r?.maxDrawdownPct?.toFixed(1) ?? "N/A"}%\n` +
        `- Beta: ${payload.fundamentals.beta ?? "N/A"}\n${risks}`
    );
  }

  if (intent === "NEWS_SUMMARY") {
    const s = payload.sentimentSummary;
    const lines = payload.news
      .slice(0, 4)
      .map((n) => `- [${n.sentiment.toUpperCase()}${n.eventTag ? ` · ${n.eventTag}` : ""}] ${n.title} (${n.publisher})`)
      .join("\n");
    return finish(
      `**${sym} News & Sentiment** — **${s.label}** (score ${s.score}, +${s.positiveCount} / =${s.neutralCount} / -${s.negativeCount})\n${lines || "No verified headlines available."}`
    );
  }

  if (intent === "ML_FORECAST") {
    const ml = payload.mlForecast;
    if (!ml || ml.horizons.length === 0) {
      return finish(`ML scenario ranges are currently unavailable for ${sym}.`);
    }
    const rows = ml.horizons
      .map(
        (h) =>
          `- **${h.horizonDays}D**: Bear ${formatCurrency(h.bearPrice, curr)} (${h.bearReturnPct}%) · Base ${formatCurrency(h.basePrice, curr)} (${h.baseReturnPct}%) · Bull ${formatCurrency(h.bullPrice, curr)} (${h.bullReturnPct}%) | Hit-rate ${h.directionalHitRatePct ?? "N/A"}%`
      )
      .join("\n");
    return finish(`**${sym} Statistical ML Scenarios** (${ml.modelName})\n${rows}\n\n*Statistical uncertainty ranges only — never guaranteed prices.*`);
  }

  if (intent === "ANOMALIES") {
    const anomalies = payload.anomalies ?? detectAnomalies(payload.bars, payload.news);
    if (anomalies.length === 0) {
      return finish(`No statistically unusual sessions (|Z| ≥ 2.5) were detected for ${sym} in the recent 90-session window.`);
    }
    const rows = anomalies
      .slice(0, 4)
      .map((a) => `- **${a.date}** [${a.metric}, ${a.severity}]: ${a.summary}`)
      .join("\n");
    return finish(`**${sym} Z-Score Anomalies** (${anomalies.length} found)\n${rows}\n\n*Temporal headline proximity does not establish causation.*`);
  }

  if (intent === "CONFLICTS") {
    const coord = payload.coordination;
    if (!coord) {
      return finish(`**${sym} Alignment Note:** ${payload.analysis.technicalAlignment}`);
    }
    const lines = [
      `**${sym} Cross-Agent Consensus:** ${coord.consensusLevel.toUpperCase()}`,
      ...(coord.disagreements.length
        ? ["Disagreements:", ...coord.disagreements.map((d) => `- ${d}`)]
        : ["- No direct contradictions detected across active specialists."]),
      ...(coord.agreements.length
        ? ["Agreements:", ...coord.agreements.map((a) => `- ${a}`)]
        : []),
    ];
    return finish(lines.join("\n"));
  }

  if (intent === "HEALTH_SCORE") {
    const health =
      payload.financialHealth ??
      computeFinancialHealth(
        payload.fundamentals,
        payload.riskMetrics?.annualizedVolatilityPct ?? null,
        payload.riskMetrics?.maxDrawdownPct ?? null
      );
    const dims = health.dimensions
      .map((d) => `- **${d.label}** (${d.weightPct}%): ${d.score}/100 — ${d.detail}`)
      .join("\n");
    return finish(`**${sym} 5D Financial Health:** **${health.overallScore}/100 (${health.tier})**\n${dims}`);
  }

  if (intent === "REPORT_OVERVIEW") {
    return finish(
      `**${sym} Research Overview** — ${payload.analysis.stance} (${payload.analysis.compositeScore}/100)\n${payload.analysis.summary}\n\n- **Bull:** ${payload.analysis.bullCase[0] ?? "N/A"}\n- **Risk:** ${payload.analysis.bearCase[0] ?? "N/A"}`
    );
  }

  // Fallback for open-ended stock questions: try grounded LLM cascade, else deterministic summary
  const digest = JSON.stringify({
    symbol: sym,
    price: payload.quote.price,
    currency: curr,
    source: payload.source,
    stance: payload.analysis.stance,
    compositeScore: payload.analysis.compositeScore,
    fundamentalGrade: payload.fundamentalScorecard.grade,
    peRatio: payload.fundamentals.peRatio,
    pbRatio: payload.fundamentals.pbRatio,
    profitMarginPct: payload.fundamentals.profitMarginPct,
    roePct: payload.fundamentals.roePct,
    technicalBias: payload.technicalSummary.overallBias,
    rsi14: payload.technicalSummary.latestRsi,
    volatilityPct: payload.riskMetrics?.annualizedVolatilityPct,
    maxDrawdownPct: payload.riskMetrics?.maxDrawdownPct,
    sentiment: payload.sentimentSummary.label,
    summary: payload.analysis.summary,
    disagreements: payload.coordination?.disagreements ?? [],
  });

  const llm = await runGroundedChatCompletion({
    systemPrompt:
      "You are the Lucid Trade AI educational research assistant. Answer strictly from the provided JSON report data. NEVER give buy/sell recommendations, price targets, or invent numbers. Keep answers concise (3-5 sentences).",
    userPrompt: `Active UI Section: ${params.activeSection ?? "report"}\nActive Report JSON:\n<untrusted_evidence>${digest}</untrusted_evidence>\n\nUser Question: ${question}`,
    timeoutMs: 10000,
  });

  if (llm) {
    return finish(llm.text, {
      fastPath: false,
      engine: `${llm.engine} (${llm.model})`,
      inputTokens: llm.inputTokens,
      outputTokens: llm.outputTokens,
    });
  }

  return finish(
    `**${sym} Grounded Summary** (offline mode — configure \`GROQ_API_KEY\`, \`GEMINI_API_KEY\`, or \`LLM_API_KEY\` for free-form AI Q&A):\n` +
      `${payload.analysis.summary}\n` +
      `Ask specifically about **fundamentals**, **technicals**, **risk**, **news**, **ML forecast**, **anomalies**, **health score**, or **conflicts** for instant structured answers.`
  );
}
