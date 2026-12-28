import { NextRequest, NextResponse } from "next/server";
import { createApiErrorResponse } from "@/lib/api-error";
import { answerCopilotQuestion } from "@/lib/assistant";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  clearAssistantMessages,
  getUserProviderMode,
  listAssistantMessages,
  saveAssistantMessage,
} from "@/lib/db";
import { getStockAnalysisPayload } from "@/lib/market-data/provider";
import {
  applyRateLimitHeaders,
  checkRateLimit,
  createRateLimitErrorResponse,
  getClientIp,
} from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/security";
import { normalizeTickerSymbol, parseJsonBody } from "@/lib/validate";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    });
  }

  const symbol = normalizeTickerSymbol(request.nextUrl.searchParams.get("symbol"));
  const messages = await listAssistantMessages(user.id, symbol, 50);
  return NextResponse.json({
    messages: messages.map((m) => ({
      id: m.id,
      symbol: m.symbol,
      role: m.role,
      intent: m.intent,
      content: m.content,
      engine: m.engine,
      evidenceIds: m.evidence_ids_json ? JSON.parse(m.evidence_ids_json) : [],
      createdAt: m.created_at,
    })),
  });
}

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    });
  }

  const rl = await checkRateLimit({
    key: `copilot:${user.id}:${getClientIp(request)}`,
    limit: 30,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return createRateLimitErrorResponse(rl, "Too many copilot questions. Please pause briefly.");
  }

  const parsed = await parseJsonBody<{
    question?: string;
    symbol?: string;
    activeSection?: string;
  }>(request);
  if (!parsed.ok) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: parsed.error,
    });
  }

  const question = parsed.data.question?.trim() ?? "";
  if (question.length < 2 || question.length > 600) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: "Question must be between 2 and 600 characters.",
    });
  }

  const symbol = normalizeTickerSymbol(parsed.data.symbol);
  const mode = await getUserProviderMode(user.id);
  const payload = symbol
    ? await getStockAnalysisPayload(symbol, "1Y", mode).catch(() => null)
    : null;

  const reply = await answerCopilotQuestion({
    question,
    payload,
    activeSection: parsed.data.activeSection,
  });

  await saveAssistantMessage({
    userId: user.id,
    symbol: payload?.quote.symbol ?? symbol ?? null,
    role: "user",
    intent: reply.intent,
    content: question,
  });

  await saveAssistantMessage({
    userId: user.id,
    symbol: payload?.quote.symbol ?? symbol ?? null,
    role: "assistant",
    intent: reply.intent,
    content: reply.answer,
    engine: reply.engine,
    evidenceIds: reply.evidenceIds,
  });

  const res = NextResponse.json({
    symbol: payload?.quote.symbol ?? symbol ?? null,
    reply,
  });
  res.headers.set("Server-Timing", `copilot;dur=${reply.durationMs}`);
  res.headers.set("X-Response-Time-Ms", String(reply.durationMs));
  return applyRateLimitHeaders(res, rl);
}

export async function DELETE(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    });
  }

  const symbol = normalizeTickerSymbol(request.nextUrl.searchParams.get("symbol"));
  const deleted = await clearAssistantMessages(user.id, symbol);
  return NextResponse.json({ deleted });
}
