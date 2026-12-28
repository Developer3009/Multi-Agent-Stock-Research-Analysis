import { NextRequest, NextResponse } from "next/server";
import { createApiErrorResponse } from "@/lib/api-error";
import { getAuthenticatedUser } from "@/lib/auth";
import { getUserProviderMode, saveCorporateEvents } from "@/lib/db";
import { collectCorporateEvents } from "@/lib/filings-events";
import { getStockAnalysisPayload } from "@/lib/market-data/provider";
import { normalizeTickerSymbol } from "@/lib/validate";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    });
  }

  const symbol = normalizeTickerSymbol(
    request.nextUrl.searchParams.get("symbol")
  );
  if (!symbol) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: "Valid ticker symbol is required.",
    });
  }

  const mode = await getUserProviderMode(user.id);
  const payload = await getStockAnalysisPayload(symbol, "1Y", mode);
  const events = await collectCorporateEvents({
    symbol: payload.quote.symbol,
    cik: payload.fundamentals.cik,
    news: payload.news,
  });

  await saveCorporateEvents(events).catch(() => undefined);
  return NextResponse.json({
    symbol: payload.quote.symbol,
    cik: payload.fundamentals.cik ?? null,
    events,
  });
}
