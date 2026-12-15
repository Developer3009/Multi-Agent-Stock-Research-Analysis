import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser, recordSecurityAudit } from "@/lib/auth";
import { clearMarketCache } from "@/lib/db";
import { verifySameOrigin } from "@/lib/security";

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  if (user.role !== "admin") {
    await recordSecurityAudit({
      request,
      userId: user.id,
      action: "CACHE_CLEARED",
      status: "BLOCKED",
      details: { reason: "admin_role_required" },
    });
    return NextResponse.json(
      { error: "Administrator privileges required to clear shared market cache." },
      { status: 403 }
    );
  }

  const clearedCount = await clearMarketCache();
  await recordSecurityAudit({
    request,
    userId: user.id,
    action: "CACHE_CLEARED",
    status: "SUCCESS",
    details: { clearedCount },
  });

  return NextResponse.json({
    clearedCount,
    clearedAt: new Date().toISOString(),
  });
}
