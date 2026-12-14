import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  attachSessionCookie,
  exchangeGoogleAuthCode,
  getAppOrigin,
  OAUTH_STATE_COOKIE,
  recordSecurityAudit,
} from "@/lib/auth";
import { upsertOAuthUser } from "@/lib/db";

export async function GET(request: NextRequest) {
  const origin = getAppOrigin(request);
  const errorParam = request.nextUrl.searchParams.get("error");
  if (errorParam) {
    return NextResponse.redirect(
      new URL(`/login?error=${encodeURIComponent(errorParam)}`, origin)
    );
  }

  const code = request.nextUrl.searchParams.get("code");
  const returnedState = request.nextUrl.searchParams.get("state");
  const expectedState = request.cookies.get(OAUTH_STATE_COOKIE)?.value;

  if (!code || !returnedState || !expectedState) {
    return NextResponse.redirect(
      new URL("/login?error=missing_oauth_state", origin)
    );
  }

  const retBuf = Buffer.from(returnedState);
  const expBuf = Buffer.from(expectedState);
  if (retBuf.length !== expBuf.length || !crypto.timingSafeEqual(retBuf, expBuf)) {
    return NextResponse.redirect(
      new URL("/login?error=invalid_oauth_state", origin)
    );
  }

  const profile = await exchangeGoogleAuthCode({ origin, code });
  if (!profile) {
    return NextResponse.redirect(
      new URL("/login?error=google_token_exchange_failed", origin)
    );
  }

  if (profile.emailVerified !== true) {
    await recordSecurityAudit({
      request,
      action: "AUTH_GOOGLE_LOGIN",
      status: "BLOCKED",
      details: { email: profile.email, reason: "unverified_email" },
    });
    return NextResponse.redirect(
      new URL("/login?error=google_email_unverified", origin)
    );
  }

  const user = await upsertOAuthUser({
    email: profile.email,
    name: profile.name,
    provider: "google",
    avatarUrl: profile.picture ?? null,
    verifiedEmail: profile.emailVerified,
  });

  await recordSecurityAudit({
    request,
    userId: user.id,
    action: "AUTH_GOOGLE_LOGIN",
    status: "SUCCESS",
    details: { provider: "google" },
  });

  const targetPath = user.custom_name_set
    ? "/dashboard"
    : "/dashboard?setName=1";
  const response = NextResponse.redirect(new URL(targetPath, origin));
  response.cookies.set(OAUTH_STATE_COOKIE, "", { path: "/", maxAge: 0 });
  await attachSessionCookie(response, user.id, request);
  return response;
}
