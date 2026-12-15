import crypto from "node:crypto";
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

  const demoSlug = crypto.randomBytes(6).toString("hex");
  const user = await upsertOAuthUser({
    email: `demo-${demoSlug}@demo.lucidtrade.local`,
    name: `Demo Guest (${demoSlug.slice(0, 4).toUpperCase()})`,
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
