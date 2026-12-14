import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  addUserWatchlistItem,
  listUserWatchlist,
  removeUserWatchlistItem,
} from "@/lib/db";
import { verifySameOrigin } from "@/lib/security";
import { normalizeTickerSymbol, parseJsonBody } from "@/lib/validate";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const rows = await listUserWatchlist(user.id);
  return NextResponse.json({
    watchlist: rows.map((r) => ({
      symbol: r.symbol,
      name: r.company_name,
      exchange: r.exchange,
    })),
  });
}

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const parsed = await parseJsonBody<{
    symbol?: string;
    name?: string;
    exchange?: string;
  }>(request);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const body = parsed.data;

  const symbol = normalizeTickerSymbol(body.symbol);
  if (!symbol) {
    return NextResponse.json({ error: "Valid ticker symbol is required." }, { status: 400 });
  }

  const row = await addUserWatchlistItem({
    userId: user.id,
    symbol,
    companyName: body.name?.trim() || `${symbol} Corp.`,
    exchange: body.exchange?.trim() || "NASDAQ",
  });

  return NextResponse.json(
    {
      item: {
        symbol: row.symbol,
        name: row.company_name,
        exchange: row.exchange,
      },
    },
    { status: 201 }
  );
}

export async function DELETE(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const symbol = request.nextUrl.searchParams.get("symbol")?.trim().toUpperCase();
  if (!symbol) {
    return NextResponse.json({ error: "Ticker symbol is required." }, { status: 400 });
  }

  const removed = await removeUserWatchlistItem(user.id, symbol);
  return NextResponse.json({ removed, symbol });
}
