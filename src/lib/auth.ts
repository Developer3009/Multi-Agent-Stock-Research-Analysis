import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import {
  createSessionRecord,
  deleteSessionByTokenHash,
  findSessionByTokenHash,
  findUserById,
  type DbUserRow,
} from "@/lib/db";
import type { AuthUser } from "@/types/stock";

export const SESSION_COOKIE_NAME = "stockmind_session";
export const OAUTH_STATE_COOKIE = "stockmind_oauth_state";
const SESSION_TTL_DAYS = 7;

function getAuthSecret(): string {
  return (
    process.env.AUTH_SECRET?.trim() ||
    "stockmind-dev-fallback-secret-change-in-env"
  );
}

export function getAdminEmail(): string {
  return process.env.APP_ADMIN_EMAIL?.trim() || "divyeshlaptopa15@gmail.com";
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim()
  );
}

export function getAppOrigin(request: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/$/, "");
  return request.nextUrl.origin;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function signToken(rawToken: string): string {
  const hmac = crypto
    .createHmac("sha256", getAuthSecret())
    .update(rawToken)
    .digest("hex");
  return `${rawToken}.${hmac}`;
}

function verifySignedToken(cookieValue: string): string | null {
  const dotIdx = cookieValue.lastIndexOf(".");
  if (dotIdx <= 0) return null;
  const rawToken = cookieValue.slice(0, dotIdx);
  const sigHex = cookieValue.slice(dotIdx + 1);
  if (!rawToken || !sigHex) return null;

  const expectedHex = crypto
    .createHmac("sha256", getAuthSecret())
    .update(rawToken)
    .digest("hex");
  const actualBuf = Buffer.from(sigHex, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(actualBuf, expectedBuf)) return null;
  return rawToken;
}

function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export async function createSessionCookieValue(userId: string): Promise<{
  cookieValue: string;
  expiresAt: Date;
}> {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(
    now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
  );

  await createSessionRecord({
    id: crypto.randomUUID(),
    userId,
    tokenHash,
    expiresAt: expiresAt.toISOString(),
    createdAt: now.toISOString(),
  });

  return {
    cookieValue: signToken(rawToken),
    expiresAt,
  };
}

export async function attachSessionCookie(
  response: NextResponse,
  userId: string
): Promise<void> {
  const { cookieValue, expiresAt } = await createSessionCookieValue(userId);
  response.cookies.set(SESSION_COOKIE_NAME, cookieValue, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function deleteSessionByCookieValue(
  cookieValue: string | undefined
): Promise<void> {
  if (!cookieValue) return;
  const rawToken = verifySignedToken(cookieValue);
  if (!rawToken) return;
  await deleteSessionByTokenHash(hashToken(rawToken));
}

export async function getUserFromCookieValue(
  cookieValue: string | undefined
): Promise<DbUserRow | null> {
  if (!cookieValue) return null;
  const rawToken = verifySignedToken(cookieValue);
  if (!rawToken) return null;

  const row = await findSessionByTokenHash(hashToken(rawToken));
  if (!row) return null;
  if (row.expires_at < new Date().toISOString()) {
    await deleteSessionByTokenHash(hashToken(rawToken));
    return null;
  }
  return findUserById(row.user_id);
}

export async function getAuthenticatedUser(
  request: NextRequest
): Promise<DbUserRow | null> {
  const cookieVal = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  return getUserFromCookieValue(cookieVal);
}

export async function getServerAuthenticatedUser(): Promise<DbUserRow | null> {
  const store = await cookies();
  const cookieVal = store.get(SESSION_COOKIE_NAME)?.value;
  return getUserFromCookieValue(cookieVal);
}

export function toPublicAuthUser(row: DbUserRow): AuthUser {
  return {
    name: row.name,
    email: row.email,
    provider: row.provider,
    signedInAt: row.last_login_at,
    customNameSet: Boolean(row.custom_name_set),
  };
}

export function buildGoogleAuthorizeUrl(
  origin: string,
  state: string
): string {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || "";
  const redirectUri = `${origin}/api/auth/google/callback`;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "online",
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGoogleAuthCode(params: {
  origin: string;
  code: string;
}): Promise<{
  email: string;
  name: string;
  picture?: string;
} | null> {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;

  const redirectUri = `${params.origin}/api/auth/google/callback`;
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({
      code: params.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  if (!tokenRes.ok) return null;
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) return null;

  const userRes = await fetch(
    "https://openidconnect.googleapis.com/v1/userinfo",
    {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      signal: AbortSignal.timeout(8000),
    }
  );
  if (!userRes.ok) return null;

  const profile = (await userRes.json()) as {
    email?: string;
    name?: string;
    picture?: string;
    email_verified?: boolean;
  };
  if (!profile.email) return null;

  return {
    email: profile.email,
    name: profile.name || profile.email.split("@")[0] || "Google Researcher",
    picture: profile.picture,
  };
}
