import { NextRequest, NextResponse } from "next/server";
import {
  hashPassword,
  hashResetToken,
  recordSecurityAudit,
} from "@/lib/auth";
import { consumePasswordResetToken } from "@/lib/db";
import {
  applyRateLimitHeaders,
  checkRateLimit,
  createRateLimitErrorResponse,
  getClientIp,
} from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/security";
import { parseJsonBody } from "@/lib/validate";

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    key: `auth:reset:${ip}`,
    limit: 10,
    windowSeconds: 15 * 60,
  });
  if (!rl.allowed) {
    return createRateLimitErrorResponse(
      rl,
      "Too many password reset attempts. Please try again later."
    );
  }

  const parsed = await parseJsonBody<{ token?: string; newPassword?: string }>(
    request
  );
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const token = parsed.data.token?.trim() ?? "";
  const newPassword =
    typeof parsed.data.newPassword === "string" ? parsed.data.newPassword : "";

  if (token.length < 16) {
    return NextResponse.json(
      { error: "Invalid reset token." },
      { status: 400 }
    );
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    return NextResponse.json(
      { error: "New password must be between 8 and 128 characters." },
      { status: 400 }
    );
  }

  const outcome = await consumePasswordResetToken({
    tokenHash: hashResetToken(token),
    newPasswordHash: hashPassword(newPassword),
  });

  if (!outcome.ok) {
    await recordSecurityAudit({
      request,
      action: "AUTH_PASSWORD_RESET_COMPLETE",
      status: "FAILURE",
      details: { reason: outcome.reason },
    });
    return applyRateLimitHeaders(
      NextResponse.json({ error: outcome.reason }, { status: 400 }),
      rl
    );
  }

  await recordSecurityAudit({
    request,
    userId: outcome.userId,
    action: "AUTH_PASSWORD_RESET_COMPLETE",
    status: "SUCCESS",
  });

  return applyRateLimitHeaders(
    NextResponse.json({
      ok: true,
      message: "Password updated and all previous sessions have been revoked. Please sign in.",
    }),
    rl
  );
}
