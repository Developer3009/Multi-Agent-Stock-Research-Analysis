import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  buildGoogleAuthorizeUrl,
  getAppOrigin,
  isGoogleOAuthConfigured,
  OAUTH_STATE_COOKIE,
} from "@/lib/auth";

export async function GET(request: NextRequest) {
  const origin = getAppOrigin(request);
  if (!isGoogleOAuthConfigured()) {
    return NextResponse.redirect(
      new URL("/login?error=google_not_configured", origin)
    );
  }

  const state = crypto.randomBytes(24).toString("hex");
  const authUrl = buildGoogleAuthorizeUrl(origin, state);
  const response = NextResponse.redirect(authUrl);

  response.cookies.set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });

  return response;
}
