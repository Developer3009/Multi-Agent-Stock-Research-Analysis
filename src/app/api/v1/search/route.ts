import { NextRequest, NextResponse } from "next/server";
import { createApiErrorResponse } from "@/lib/api-error";
import { getAuthenticatedUser } from "@/lib/auth";
import { searchStocks } from "@/lib/market-data/provider";
import type { ProviderMode } from "@/types/stock";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    });
  }

  const query = request.nextUrl.searchParams.get("q") ?? "";
  if (query.length > 60) {
    return createApiErrorResponse({
      status: 400,
      code: "invalid_request",
      message: "Search query must be 60 characters or fewer.",
    });
  }

  const modeParam = request.nextUrl.searchParams.get("mode");
  const mode: ProviderMode = modeParam === "simulated" ? "simulated" : "auto";

  const payload = await searchStocks(query, mode);
  return NextResponse.json({
    ...payload,
    market: "US",
  });
}
