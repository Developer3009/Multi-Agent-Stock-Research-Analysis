export type TaskClass =
  | "technical_math"
  | "financial_ratios"
  | "news_classification"
  | "statement_interpretation"
  | "report_synthesis"
  | "research_copilot"
  | "citation_audit";

export interface ModelRouteDecision {
  task: TaskClass;
  preferredEngine: "deterministic-ts" | "groq" | "gemini" | "nvidia-nim" | "hermes-agent";
  modelHint: string;
  maxRetries: number;
  timeoutMs: number;
  costTier: "free" | "low" | "medium";
  rationale: string;
}

/**
 * Intelligent task-aware model routing table.
 * Critical principle: AI interprets verified calculations — math and ratios
 * ALWAYS route to deterministic TypeScript, never free-form LLM text.
 */
export const MODEL_ROUTING_TABLE: Record<TaskClass, ModelRouteDecision> = {
  technical_math: {
    task: "technical_math",
    preferredEngine: "deterministic-ts",
    modelHint: "src/lib/indicators.ts",
    maxRetries: 0,
    timeoutMs: 2000,
    costTier: "free",
    rationale: "Exact analytical formulas (SMA/EMA/RSI/MACD/ADX/Stoch/OBV/POC) must be zero-hallucination.",
  },
  financial_ratios: {
    task: "financial_ratios",
    preferredEngine: "deterministic-ts",
    modelHint: "src/lib/valuation.ts + financial-statements.ts",
    maxRetries: 0,
    timeoutMs: 2000,
    costTier: "free",
    rationale: "DCF, Reverse-DCF, P/E, P/S, P/B, EV/EBITDA, and growth rates require exact arithmetic.",
  },
  news_classification: {
    task: "news_classification",
    preferredEngine: "gemini",
    modelHint: "gemini-2.5-flash-lite",
    maxRetries: 2,
    timeoutMs: 8000,
    costTier: "low",
    rationale: "Lightweight model classifies high-volume headlines cheaply with regex fallback.",
  },
  statement_interpretation: {
    task: "statement_interpretation",
    preferredEngine: "nvidia-nim",
    modelHint: "nvidia/nemotron-3.5-lightning-30b-a3b",
    maxRetries: 2,
    timeoutMs: 18000,
    costTier: "medium",
    rationale: "Strong reasoning model explains margin, cash-flow, and divergence drivers.",
  },
  report_synthesis: {
    task: "report_synthesis",
    preferredEngine: "hermes-agent",
    modelHint: "structured-json-supervisor",
    maxRetries: 2,
    timeoutMs: 28000,
    costTier: "medium",
    rationale: "Consolidates validated specialist findings under strict <allowed_evidence_ids> gating.",
  },
  research_copilot: {
    task: "research_copilot",
    preferredEngine: "groq",
    modelHint: "openai/gpt-oss-20b",
    maxRetries: 1,
    timeoutMs: 10000,
    costTier: "low",
    rationale: "Ultra-low-latency model after zero-token deterministic fast paths.",
  },
  citation_audit: {
    task: "citation_audit",
    preferredEngine: "deterministic-ts",
    modelHint: "src/lib/evidence-explorer.ts",
    maxRetries: 0,
    timeoutMs: 2000,
    costTier: "free",
    rationale: "Rule-based ID existence + numeric grounding audit detects unsupported statements.",
  },
};

export function routeModelForTask(task: TaskClass): ModelRouteDecision {
  return MODEL_ROUTING_TABLE[task];
}
