import { NextRequest, NextResponse } from "next/server";
import { createApiErrorResponse } from "@/lib/api-error";
import { getAuthenticatedUser } from "@/lib/auth";
import { listUserResearchJobs } from "@/lib/db";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return createApiErrorResponse({
      status: 401,
      code: "unauthenticated",
      message: "Authentication required.",
    });
  }

  const sp = request.nextUrl.searchParams;
  const limitParam = Number(sp.get("limit") ?? "25");
  const limit = Number.isFinite(limitParam)
    ? Math.max(1, Math.min(100, Math.round(limitParam)))
    : 25;
  const cursor = sp.get("cursor")?.trim() || undefined;
  const ticker = sp.get("ticker")?.trim() || undefined;
  const status = sp.get("status")?.trim() || undefined;

  const items = await listUserResearchJobs(user.id, limit + 1, {
    cursorCreatedAt: cursor,
    ticker,
    status,
  });

  const hasMore = items.length > limit;
  const reports = hasMore ? items.slice(0, limit) : items;
  const nextCursor = hasMore ? reports[reports.length - 1]?.createdAt : null;

  return NextResponse.json({
    reports,
    nextCursor,
  });
}
