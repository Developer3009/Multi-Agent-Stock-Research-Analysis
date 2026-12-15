import { NextRequest, NextResponse } from "next/server";
import {
  attachSessionCookie,
  getAdminEmail,
  hashPassword,
  recordSecurityAudit,
  toPublicAuthUser,
} from "@/lib/auth";
import { createEmailUser, findUserByEmail } from "@/lib/db";
import {
  applyRateLimitHeaders,
  checkRateLimit,
  createRateLimitErrorResponse,
  getClientIp,
} from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/security";
import {
  parseJsonBody,
  validateDisplayName,
  validateEmailAddress,
} from "@/lib/validate";

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const ip = getClientIp(request);
  if (ip !== "direct-client") {
    const ipRl = await checkRateLimit({
      key: `auth:signup:ip:${ip}`,
      limit: 6,
      windowSeconds: 15 * 60,
    });
    if (!ipRl.allowed) {
      return createRateLimitErrorResponse(
        ipRl,
        "Too many signup attempts. Please wait a few minutes before retrying."
      );
    }
  }

  const parsed = await parseJsonBody<{
    name?: string;
    email?: string;
    password?: string;
  }>(request);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const rawName =
    typeof parsed.data.name === "string" ? parsed.data.name.trim() : "";
  const validName = rawName ? validateDisplayName(rawName) : null;
  const email = validateEmailAddress(parsed.data.email);
  const password =
    typeof parsed.data.password === "string" ? parsed.data.password : "";

  if (rawName.length > 0 && !validName) {
    return NextResponse.json(
      { error: "Display name must be between 2 and 60 characters." },
      { status: 400 }
    );
  }
  if (!email) {
    return NextResponse.json(
      { error: "Please enter a valid email address." },
      { status: 400 }
    );
  }
  const rl = await checkRateLimit({
    key: `auth:signup:acct:${ip}:${email}`,
    limit: 6,
    windowSeconds: 15 * 60,
  });
  if (!rl.allowed) {
    return createRateLimitErrorResponse(
      rl,
      "Too many signup attempts. Please wait a few minutes before retrying."
    );
  }
  const adminEmail = getAdminEmail();
  if (adminEmail && email === adminEmail) {
    await recordSecurityAudit({
      request,
      action: "AUTH_SIGNUP",
      status: "BLOCKED",
      details: { email, reason: "admin_email_requires_verified_oauth" },
    });
    return NextResponse.json(
      {
        error:
          "This administrative email address requires verified Google OAuth sign-in.",
      },
      { status: 403 }
    );
  }
  if (password.length < 8 || password.length > 128) {
    return NextResponse.json(
      { error: "Password must be between 8 and 128 characters." },
      { status: 400 }
    );
  }

  if (await findUserByEmail(email)) {
    return NextResponse.json(
      { error: "An account with this email already exists. Please sign in." },
      { status: 409 }
    );
  }

  const initialName = validName || email.split("@")[0] || "Researcher";
  const user = await createEmailUser({
    name: initialName,
    email,
    passwordHash: hashPassword(password),
    customNameSet: Boolean(validName),
  });

  await recordSecurityAudit({
    request,
    userId: user.id,
    action: "AUTH_SIGNUP",
    status: "SUCCESS",
    details: { provider: "email" },
  });

  const response = NextResponse.json(
    { user: toPublicAuthUser(user) },
    { status: 201 }
  );
  await attachSessionCookie(response, user.id, request);
  return applyRateLimitHeaders(response, rl);
}
