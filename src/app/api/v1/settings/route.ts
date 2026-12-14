import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  countTodayUserResearchJobs,
  getUserProviderMode,
  setUserProviderMode,
} from "@/lib/db";
import type { ProviderMode } from "@/types/stock";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const dailyQuotaLimit = Number(
    process.env.MAX_REPORTS_PER_USER_PER_DAY || "3"
  );

  const [providerMode, dailyQuotaUsed] = await Promise.all([
    getUserProviderMode(user.id),
    countTodayUserResearchJobs(user.id),
  ]);

  return NextResponse.json({
    providerMode,
    dailyQuotaUsed,
    dailyQuotaLimit,
  });
}

export async function PATCH(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  let body: { providerMode?: ProviderMode };
  try {
    body = (await request.json()) as { providerMode?: ProviderMode };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const mode: ProviderMode =
    body.providerMode === "simulated" ? "simulated" : "auto";
  const saved = await setUserProviderMode(user.id, mode);

  return NextResponse.json({ providerMode: saved });
}
