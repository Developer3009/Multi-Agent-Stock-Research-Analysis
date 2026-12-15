import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  countTodayUserResearchJobs,
  getUserProviderMode,
  setUserProviderMode,
} from "@/lib/db";
import { verifySameOrigin } from "@/lib/security";
import { parseJsonBody, resolveUserDailyQuotaLimit } from "@/lib/validate";
import type { ProviderMode } from "@/types/stock";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const dailyQuotaLimit = resolveUserDailyQuotaLimit(user.role);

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
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const parsed = await parseJsonBody<{ providerMode?: ProviderMode }>(request);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const mode: ProviderMode =
    parsed.data.providerMode === "simulated" ? "simulated" : "auto";
  const saved = await setUserProviderMode(user.id, mode);

  return NextResponse.json({ providerMode: saved });
}
