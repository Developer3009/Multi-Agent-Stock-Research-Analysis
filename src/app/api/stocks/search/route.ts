import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { searchStocks } from "@/lib/market-data/provider";
import {
  applyRateLimitHeaders,
  checkRateLimit,
  createRateLimitErrorResponse,
  getClientIp,
} from "@/lib/rate-limit";
import type { ProviderMode } from "@/types/stock";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const rl = await checkRateLimit({
    key: `stocks:search:${user.id}:${getClientIp(request)}`,
    limit: 90,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return createRateLimitErrorResponse(rl);
  }

  const query = request.nextUrl.searchParams.get("q") ?? "";
  const modeParam = request.nextUrl.searchParams.get("mode");
  const mode: ProviderMode = modeParam === "simulated" ? "simulated" : "auto";

  const payload = await searchStocks(query, mode);
  return applyRateLimitHeaders(NextResponse.json(payload), rl);
}
