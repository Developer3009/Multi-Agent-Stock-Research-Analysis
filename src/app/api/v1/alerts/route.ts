import { NextRequest, NextResponse } from "next/server";
import { evaluateAlertRule, type AlertRuleType } from "@/lib/alerts";
import { createApiErrorResponse } from "@/lib/api-error";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  createAlertRule,
  deleteAlertRule,
  getUserProviderMode,
  listUserAlertEvents,
  listUserAlertRules,
  markAlertEventRead,
  recordAlertEvent,
} from "@/lib/db";
import { getStockAnalysisPayload } from "@/lib/market-data/provider";
import { verifySameOrigin } from "@/lib/security";
import { normalizeTickerSymbol, parseJsonBody } from "@/lib/validate";

const VALID_RULE_TYPES = new Set<AlertRuleType>([
  "rsi_below",
  "rsi_above",
  "price_below",
  "price_above",
  "volatility_above",
  "anomaly_zscore",
  "stale_report",
]);

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    });
  }
  const [rules, events] = await Promise.all([
    listUserAlertRules(user.id),
    listUserAlertEvents(user.id, 40),
  ]);
  return NextResponse.json({
    rules,
    events,
    unreadCount: events.filter((e) => !e.read_at).length,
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

  const parsed = await parseJsonBody<{
    action?: "create" | "evaluate" | "mark_read";
    symbol?: string;
    ruleType?: AlertRuleType;
    threshold?: number;
    eventId?: string;
  }>(request);
  if (!parsed.ok) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: parsed.error,
    });
  }

  if (parsed.data.action === "mark_read" && parsed.data.eventId) {
    const ok = await markAlertEventRead(user.id, parsed.data.eventId);
    return NextResponse.json({ ok });
  }

  if (parsed.data.action === "evaluate") {
    const rules = await listUserAlertRules(user.id);
    const mode = await getUserProviderMode(user.id);
    const symbols = Array.from(new Set(rules.map((r) => r.symbol))).slice(0, 12);
    const payloadMap = new Map<string, Awaited<ReturnType<typeof getStockAnalysisPayload>>>();
    await Promise.all(
      symbols.map(async (sym) => {
        const p = await getStockAnalysisPayload(sym, "1Y", mode).catch(() => null);
        if (p) payloadMap.set(sym, p);
      })
    );

    let triggered = 0;
    for (const r of rules) {
      const p = payloadMap.get(r.symbol);
      if (!p) continue;
      const hit = evaluateAlertRule(
        {
          id: r.id,
          symbol: r.symbol,
          ruleType: r.rule_type as AlertRuleType,
          threshold: r.threshold,
          enabled: r.enabled === 1,
        },
        p
      );
      if (hit) {
        await recordAlertEvent({
          ruleId: hit.ruleId,
          userId: user.id,
          symbol: hit.symbol,
          severity: hit.severity,
          title: hit.title,
          detail: hit.detail,
        });
        triggered += 1;
      }
    }
    return NextResponse.json({ evaluated: rules.length, triggered });
  }

  const symbol = normalizeTickerSymbol(parsed.data.symbol);
  const ruleType = parsed.data.ruleType;
  const threshold = Number(parsed.data.threshold);
  if (
    !symbol ||
    !ruleType ||
    !VALID_RULE_TYPES.has(ruleType) ||
    !Number.isFinite(threshold)
  ) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: "Valid symbol, ruleType, and numeric threshold are required.",
    });
  }

  const id = await createAlertRule({
    userId: user.id,
    symbol,
    ruleType,
    threshold,
  });
  return NextResponse.json({ id, symbol, ruleType, threshold }, { status: 201 });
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

  const id = request.nextUrl.searchParams.get("id")?.trim() ?? "";
  if (!id) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: "Rule id is required.",
    });
  }
  const deleted = await deleteAlertRule(user.id, id);
  return NextResponse.json({ deleted });
}
