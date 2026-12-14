import { NextRequest, NextResponse } from "next/server";
import { buildQuantAnalysis } from "@/lib/analysis";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  applyRateLimitHeaders,
  checkRateLimit,
  createRateLimitErrorResponse,
  getClientIp,
} from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/security";
import type {
  FundamentalScorecard,
  SentimentSummary,
  StockFundamentals,
  StockMindAnalysis,
  StockQuote,
  TechnicalSummary,
} from "@/types/stock";

interface AnalyzeRequestBody {
  quote: StockQuote;
  fundamentals: StockFundamentals;
  technicalSummary: TechnicalSummary;
  sentimentSummary: SentimentSummary;
  fundamentalScorecard: FundamentalScorecard;
}

async function generateWithGemini(
  prompt: string,
  apiKey: string
): Promise<{ headline: string; summary: string; technicalAlignment: string } | null> {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(7000),
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json" },
        }),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;
    const parsed = JSON.parse(text) as {
      headline?: string;
      summary?: string;
      technicalAlignment?: string;
    };
    if (!parsed.headline || !parsed.summary) return null;
    return {
      headline: parsed.headline,
      summary: parsed.summary,
      technicalAlignment:
        parsed.technicalAlignment ?? "Synthesized via Gemini market brief.",
    };
  } catch {
    return null;
  }
}

async function generateWithOpenAI(
  prompt: string,
  apiKey: string
): Promise<{ headline: string; summary: string; technicalAlignment: string } | null> {
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(7000),
      body: JSON.stringify({
        model: "gpt-4o-mini",
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You are Lucid Trade AI, an objective equity research analyst. Never recommend executing trades; respond with JSON containing headline, summary, and technicalAlignment.",
          },
          { role: "user", content: prompt },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content;
    if (!text) return null;
    const parsed = JSON.parse(text) as {
      headline?: string;
      summary?: string;
      technicalAlignment?: string;
    };
    if (!parsed.headline || !parsed.summary) return null;
    return {
      headline: parsed.headline,
      summary: parsed.summary,
      technicalAlignment:
        parsed.technicalAlignment ?? "Synthesized via OpenAI market brief.",
    };
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  const rl = await checkRateLimit({
    key: `ai:analyze:${user.id}:${getClientIp(request)}`,
    limit: 20,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return createRateLimitErrorResponse(rl);
  }

  let body: AnalyzeRequestBody;
  try {
    body = (await request.json()) as AnalyzeRequestBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  if (!body?.quote?.symbol || !body?.technicalSummary || !body?.fundamentalScorecard) {
    return NextResponse.json(
      { error: "Missing required stock analysis fields" },
      { status: 400 }
    );
  }

  const base: StockMindAnalysis = buildQuantAnalysis(body);

  const prompt = JSON.stringify({
    task: "Write a concise 1-sentence headline, 2-sentence objective research summary, and 1-sentence technicalAlignment note. Return JSON {headline, summary, technicalAlignment}.",
    symbol: body.quote.symbol,
    price: body.quote.price,
    changePercent: body.quote.changePercent,
    technicalBias: body.technicalSummary.overallBias,
    rsi14: body.technicalSummary.latestRsi,
    fundamentalGrade: body.fundamentalScorecard.grade,
    sentiment: body.sentimentSummary.label,
  });

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    const ai = await generateWithGemini(prompt, geminiKey);
    if (ai) {
      return NextResponse.json({
        ...base,
        ...ai,
        engine: "gemini",
        generatedAt: new Date().toISOString(),
      } satisfies StockMindAnalysis);
    }
  }

  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (openaiKey) {
    const ai = await generateWithOpenAI(prompt, openaiKey);
    if (ai) {
      return NextResponse.json({
        ...base,
        ...ai,
        engine: "openai",
        generatedAt: new Date().toISOString(),
      } satisfies StockMindAnalysis);
    }
  }

  return applyRateLimitHeaders(NextResponse.json(base), rl);
}
