import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { getProviderStatus } from "@/lib/market-data/provider";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  const fullStatus = await getProviderStatus();
  if (user.role === "admin") {
    return NextResponse.json(fullStatus);
  }

  return NextResponse.json({
    yahooFinance: fullStatus.yahooFinance,
    googleOAuthConfigured: fullStatus.googleOAuthConfigured,
    userReportsDailyLimit: fullStatus.userReportsDailyLimit,
    databaseKind: fullStatus.databaseKind,
    redisStatus: fullStatus.redisStatus,
    llmConfigured: Boolean(
      fullStatus.hermesCliConfigured ||
        fullStatus.nvidiaNimConfigured ||
        fullStatus.geminiConfigured ||
        fullStatus.openaiConfigured
    ),
  });
}
