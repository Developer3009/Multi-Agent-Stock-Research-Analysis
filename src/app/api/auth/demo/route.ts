import { NextRequest, NextResponse } from "next/server";
import {
  attachSessionCookie,
  recordSecurityAudit,
  toPublicAuthUser,
} from "@/lib/auth";
import { upsertOAuthUser } from "@/lib/db";
import {
  applyRateLimitHeaders,
  checkRateLimit,
  createRateLimitErrorResponse,
  getClientIp,
} from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/security";

const DEMO_WORKSPACE_EMAIL = "demo@lucidtrade.local";

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    key: `auth:demo:${ip}`,
    limit: 20,
    windowSeconds: 5 * 60,
  });
  if (!rl.allowed) {
    return createRateLimitErrorResponse(rl);
  }

  const user = await upsertOAuthUser({
    email: DEMO_WORKSPACE_EMAIL,
    name: "Demo Researcher (Lucid Trade AI)",
    provider: "demo",
  });

  await recordSecurityAudit({
    request,
    userId: user.id,
    action: "AUTH_DEMO_LOGIN",
    status: "SUCCESS",
    details: { provider: "demo" },
  });

  const response = NextResponse.json({ user: toPublicAuthUser(user) });
  await attachSessionCookie(response, user.id, request);
  return applyRateLimitHeaders(response, rl);
}
