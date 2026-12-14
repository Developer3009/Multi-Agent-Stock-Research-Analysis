import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  addUserWatchlistItem,
  listUserWatchlist,
  removeUserWatchlistItem,
} from "@/lib/db";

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
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  let body: { symbol?: string; name?: string; exchange?: string };
  try {
    body = (await request.json()) as {
      symbol?: string;
      name?: string;
      exchange?: string;
    };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const symbol = body.symbol?.trim().toUpperCase().replace(/[^A-Z0-9.-]/g, "");
  if (!symbol || symbol.length > 10) {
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
