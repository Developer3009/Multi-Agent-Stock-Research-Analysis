import { NextRequest, NextResponse } from "next/server";
import {
  attachSessionCookie,
  recordSecurityAudit,
  toPublicAuthUser,
  verifyPassword,
} from "@/lib/auth";
import {
  findUserByEmail,
  syncAdminRoleForVerifiedPasswordAccount,
  touchUserLastLogin,
} from "@/lib/db";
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
  const ipLimit = await checkRateLimit({
    key: `auth:login:ip:${ip}`,
    limit: 15,
    windowSeconds: 15 * 60,
  });
  if (!ipLimit.allowed) {
    return createRateLimitErrorResponse(
      ipLimit,
      "Too many sign-in attempts from this network. Please retry shortly."
    );
  }

  const parsed = await parseJsonBody<{ email?: string; password?: string }>(
    request
  );
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const email = validateEmailAddress(parsed.data.email) || "";
  const password =
    typeof parsed.data.password === "string" ? parsed.data.password : "";

  if (!email || !password) {
    return NextResponse.json(
      { error: "Valid email and password are required." },
      { status: 400 }
    );
  }

  const accountLimit = await checkRateLimit({
    key: `auth:login:acct:${ip}:${email}`,
    limit: 10,
    windowSeconds: 15 * 60,
  });
  if (!accountLimit.allowed) {
    await recordSecurityAudit({
      request,
      action: "AUTH_LOGIN",
      status: "BLOCKED",
      details: { email, reason: "rate_limited" },
    });
    return createRateLimitErrorResponse(
      accountLimit,
      "Too many failed login attempts for this account. Please wait 15 minutes."
    );
  }

  const user = await findUserByEmail(email);
  if (!user || !user.password_hash || !verifyPassword(password, user.password_hash)) {
    await recordSecurityAudit({
      request,
      userId: user?.id ?? null,
      action: "AUTH_LOGIN",
      status: "FAILURE",
      details: { email },
    });
    return applyRateLimitHeaders(
      NextResponse.json(
        {
          error:
            user && user.provider === "google" && !user.password_hash
              ? "This account uses Google Sign-In. Please click Continue with Google."
              : "Invalid email or password.",
        },
        { status: 401 }
      ),
      accountLimit
    );
  }

  await touchUserLastLogin(user.id);
  const syncedUser =
    (await syncAdminRoleForVerifiedPasswordAccount(user.id, user.email)) ?? user;
  await recordSecurityAudit({
    request,
    userId: syncedUser.id,
    action: "AUTH_LOGIN",
    status: "SUCCESS",
    details: { provider: "email", role: syncedUser.role ?? "user" },
  });

  const response = NextResponse.json({ user: toPublicAuthUser(syncedUser) });
  await attachSessionCookie(response, syncedUser.id, request);
  return applyRateLimitHeaders(response, accountLimit);
}
