import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { clearMarketCache } from "@/lib/db";

export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const clearedCount = await clearMarketCache();
  return NextResponse.json({
    clearedCount,
    clearedAt: new Date().toISOString(),
  });
}
