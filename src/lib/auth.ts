import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import {
  createSessionRecord,
  findSessionById,
  findUserById,
  revokeAllUserSessions,
  revokeOtherUserSessions,
  revokeSessionById,
  revokeSessionByTokenHash,
  rotateSessionToken,
  touchSessionActivity,
  type DbSessionRow,
  type DbUserRow,
} from "@/lib/db";
import {
  getJwtAuthSecret,
  signSessionJwt,
  verifySessionJwt,
  type JwtSessionClaims,
} from "@/lib/jwt";
import {
  cacheActiveSession,
  isSessionRevokedInRedis,
  markSessionRevokedInRedis,
} from "@/lib/redis";
import type { AuthUser } from "@/types/stock";

export const SESSION_COOKIE_NAME = "stockmind_session";
export const OAUTH_STATE_COOKIE = "stockmind_oauth_state";
const SESSION_TTL_DAYS = Number(process.env.SESSION_TTL_DAYS || "7") || 7;
const SESSION_TTL_SECONDS = SESSION_TTL_DAYS * 24 * 60 * 60;

export interface SessionClientMetadata {
  userAgent?: string | null;
  ipAddress?: string | null;
}

export interface AuthenticatedSessionContext {
  user: DbUserRow;
  session: DbSessionRow;
  claims: JwtSessionClaims;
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

function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function extractSessionClientMetadata(
  request?: NextRequest
): SessionClientMetadata {
  if (!request) return {};
  const rawUa = request.headers.get("user-agent")?.trim() || null;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  const ip = forwarded || realIp || "127.0.0.1";
  return {
    userAgent: rawUa ? rawUa.slice(0, 180) : null,
    ipAddress: ip.slice(0, 64),
  };
}

export function extractRequestJwt(request: NextRequest): string | undefined {
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  return request.cookies.get(SESSION_COOKIE_NAME)?.value;
}

function setSessionCookieOnResponse(
  response: NextResponse,
  jwtToken: string,
  expiresAt: Date
): void {
  response.cookies.set(SESSION_COOKIE_NAME, jwtToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function createSessionCookieValue(
  userId: string,
  metadata?: SessionClientMetadata
): Promise<{
  cookieValue: string;
  sessionId: string;
  claims: JwtSessionClaims;
  expiresAt: Date;
}> {
  const sessionId = crypto.randomUUID();
  const jti = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);
  const user = await findUserById(userId);

  const { token, claims } = await signSessionJwt(
    {
      sub: userId,
      sid: sessionId,
      jti,
      email: user?.email,
      provider: user?.provider,
    },
    SESSION_TTL_SECONDS,
    getJwtAuthSecret()
  );

  await createSessionRecord({
    id: sessionId,
    userId,
    tokenHash: hashToken(jti),
    jti,
    userAgent: metadata?.userAgent ?? null,
    ipAddress: metadata?.ipAddress ?? null,
    lastSeenAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    createdAt: now.toISOString(),
  });

  await cacheActiveSession(
    {
      sid: sessionId,
      userId,
      jti,
      expiresAt: expiresAt.toISOString(),
    },
    SESSION_TTL_SECONDS
  );

  return {
    cookieValue: token,
    sessionId,
    claims,
    expiresAt,
  };
}

export async function attachSessionCookie(
  response: NextResponse,
  userId: string,
  request?: NextRequest
): Promise<{ sessionId: string; claims: JwtSessionClaims }> {
  const metadata = extractSessionClientMetadata(request);
  const { cookieValue, sessionId, claims, expiresAt } =
    await createSessionCookieValue(userId, metadata);
  setSessionCookieOnResponse(response, cookieValue, expiresAt);
  return { sessionId, claims };
}

export async function rotateAuthenticatedSessionCookie(
  response: NextResponse,
  context: AuthenticatedSessionContext
): Promise<JwtSessionClaims | null> {
  const newJti = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  const rotated = await rotateSessionToken({
    sessionId: context.session.id,
    jti: newJti,
    tokenHash: hashToken(newJti),
    expiresAt: expiresAt.toISOString(),
  });
  if (!rotated) return null;

  const { token, claims } = await signSessionJwt(
    {
      sub: context.user.id,
      sid: context.session.id,
      jti: newJti,
      email: context.user.email,
      provider: context.user.provider,
    },
    SESSION_TTL_SECONDS,
    getJwtAuthSecret()
  );

  await cacheActiveSession(
    {
      sid: context.session.id,
      userId: context.user.id,
      jti: newJti,
      expiresAt: expiresAt.toISOString(),
    },
    SESSION_TTL_SECONDS
  );

  setSessionCookieOnResponse(response, token, expiresAt);
  return claims;
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function revokeSessionAndBlacklist(
  userId: string,
  sessionId: string
): Promise<boolean> {
  const revoked = await revokeSessionById(userId, sessionId);
  if (revoked) {
    await markSessionRevokedInRedis(sessionId, SESSION_TTL_SECONDS);
  }
  return revoked;
}

export async function revokeOtherUserSessionsAndBlacklist(
  userId: string,
  keepSessionId: string
): Promise<string[]> {
  const revokedIds = await revokeOtherUserSessions(userId, keepSessionId);
  await Promise.all(
    revokedIds.map((sid) => markSessionRevokedInRedis(sid, SESSION_TTL_SECONDS))
  );
  return revokedIds;
}

export async function revokeAllUserSessionsAndBlacklist(
  userId: string
): Promise<string[]> {
  const revokedIds = await revokeAllUserSessions(userId);
  await Promise.all(
    revokedIds.map((sid) => markSessionRevokedInRedis(sid, SESSION_TTL_SECONDS))
  );
  return revokedIds;
}

export async function deleteSessionByCookieValue(
  cookieValue: string | undefined
): Promise<void> {
  if (!cookieValue) return;
  const claims = await verifySessionJwt(cookieValue, getJwtAuthSecret());
  if (claims) {
    await revokeSessionById(claims.sub, claims.sid);
    await markSessionRevokedInRedis(claims.sid, SESSION_TTL_SECONDS);
    return;
  }
  await revokeSessionByTokenHash(hashToken(cookieValue));
}

export async function verifySessionContextFromToken(
  token: string | undefined
): Promise<AuthenticatedSessionContext | null> {
  if (!token) return null;
  const claims = await verifySessionJwt(token, getJwtAuthSecret());
  if (!claims) return null;

  if (await isSessionRevokedInRedis(claims.sid)) {
    return null;
  }

  const session = await findSessionById(claims.sid);
  if (!session || session.user_id !== claims.sub || session.revoked_at) {
    return null;
  }

  const nowIso = new Date().toISOString();
  if (session.expires_at < nowIso) {
    await revokeSessionById(session.user_id, session.id);
    await markSessionRevokedInRedis(session.id, 60);
    return null;
  }

  if (session.jti && session.jti !== claims.jti) {
    return null;
  }

  const user = await findUserById(session.user_id);
  if (!user) return null;

  const lastSeenMs = session.last_seen_at
    ? new Date(session.last_seen_at).getTime()
    : 0;
  if (!lastSeenMs || Date.now() - lastSeenMs > 60_000) {
    touchSessionActivity(session.id).catch(() => undefined);
  }

  return { user, session, claims };
}

export async function getUserFromCookieValue(
  cookieValue: string | undefined
): Promise<DbUserRow | null> {
  const ctx = await verifySessionContextFromToken(cookieValue);
  return ctx?.user ?? null;
}

export async function getAuthenticatedSessionContext(
  request: NextRequest
): Promise<AuthenticatedSessionContext | null> {
  return verifySessionContextFromToken(extractRequestJwt(request));
}

export async function getAuthenticatedUser(
  request: NextRequest
): Promise<DbUserRow | null> {
  const ctx = await getAuthenticatedSessionContext(request);
  return ctx?.user ?? null;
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
