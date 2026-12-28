import { NextRequest, NextResponse } from "next/server";
import { generateResetToken, recordSecurityAudit } from "@/lib/auth";
import { createPasswordResetToken, findUserByEmail } from "@/lib/db";
import {
  applyRateLimitHeaders,
  checkRateLimit,
  createRateLimitErrorResponse,
  getClientIp,
} from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateEmailAddress } from "@/lib/validate";

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    key: `auth:forgot:${ip}`,
    limit: 6,
    windowSeconds: 15 * 60,
  });
  if (!rl.allowed) {
    return createRateLimitErrorResponse(
      rl,
      "Too many password reset requests. Please try again later."
    );
  }

  const parsed = await parseJsonBody<{ email?: string }>(request);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const email = validateEmailAddress(parsed.data.email);
  if (!email) {
    return NextResponse.json(
      { error: "Please provide a valid email address." },
      { status: 400 }
    );
  }

  // Always return a generic message to prevent email enumeration
  const user = await findUserByEmail(email);
  let devResetLink: string | undefined;

  if (user && user.provider === "email") {
    const { rawToken, tokenHash } = generateResetToken();
    await createPasswordResetToken({
      userId: user.id,
      tokenHash,
      ttlMinutes: 30,
    });

    await recordSecurityAudit({
      request,
      userId: user.id,
      action: "AUTH_PASSWORD_RESET_REQUEST",
      status: "SUCCESS",
      details: { email },
    });

    const resetUrl = `${request.nextUrl.origin}/login#reset_token=${encodeURIComponent(rawToken)}`;
    // Expose link ONLY in local non-production dev mode when no SMTP webhook is configured
    if (process.env.NODE_ENV !== "production" && !process.env.SMTP_WEBHOOK_URL) {
      devResetLink = resetUrl;
    }

    if (process.env.SMTP_WEBHOOK_URL?.trim()) {
      await fetch(process.env.SMTP_WEBHOOK_URL.trim(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(5000),
        body: JSON.stringify({
          to: email,
          subject: "Lucid Trade AI — Password Reset",
          resetUrl,
        }),
      }).catch(() => undefined);
    }
  }

  return applyRateLimitHeaders(
    NextResponse.json({
      ok: true,
      message:
        "If an email-authenticated account exists for that address, a single-use reset link valid for 30 minutes has been issued.",
      ...(devResetLink ? { devResetLink } : {}),
    }),
    rl
  );
}
