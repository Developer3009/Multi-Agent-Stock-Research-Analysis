import { NextRequest, NextResponse } from "next/server";
import {
  clearSessionCookie,
  getAuthenticatedSessionContext,
  revokeAllUserSessionsAndBlacklist,
  revokeOtherUserSessionsAndBlacklist,
  revokeSessionAndBlacklist,
  rotateAuthenticatedSessionCookie,
} from "@/lib/auth";
import { listActiveUserSessions } from "@/lib/db";

function serializeSessions(
  rows: Awaited<ReturnType<typeof listActiveUserSessions>>,
  currentSid: string
) {
  return rows.map((row) => ({
    id: row.id,
    userAgent: row.user_agent || "Unknown client",
    ipAddress: row.ip_address || "local",
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at || row.created_at,
    expiresAt: row.expires_at,
    isCurrent: row.id === currentSid,
  }));
}

export async function GET(request: NextRequest) {
  const ctx = await getAuthenticatedSessionContext(request);
  if (!ctx) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  const active = await listActiveUserSessions(ctx.user.id);
  return NextResponse.json({
    jwt: {
      alg: "HS256",
      sid: ctx.claims.sid,
      jti: ctx.claims.jti,
      iss: ctx.claims.iss,
      aud: ctx.claims.aud,
      issuedAt: new Date(ctx.claims.iat * 1000).toISOString(),
      expiresAt: new Date(ctx.claims.exp * 1000).toISOString(),
      provider: ctx.claims.provider ?? ctx.user.provider,
    },
    sessions: serializeSessions(active, ctx.session.id),
  });
}

export async function POST(request: NextRequest) {
  const ctx = await getAuthenticatedSessionContext(request);
  if (!ctx) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  let body: { action?: string };
  try {
    body = (await request.json()) as { action?: string };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (body.action === "refresh") {
    const activeBefore = await listActiveUserSessions(ctx.user.id);
    const placeholder = NextResponse.json({ ok: true });
    const claims = await rotateAuthenticatedSessionCookie(placeholder, ctx);
    if (!claims) {
      return NextResponse.json(
        { error: "Session could not be refreshed." },
        { status: 409 }
      );
    }
    const finalResponse = NextResponse.json({
      ok: true,
      jwt: {
        alg: "HS256",
        sid: claims.sid,
        jti: claims.jti,
        iss: claims.iss,
        aud: claims.aud,
        issuedAt: new Date(claims.iat * 1000).toISOString(),
        expiresAt: new Date(claims.exp * 1000).toISOString(),
        provider: claims.provider ?? ctx.user.provider,
      },
      sessions: serializeSessions(activeBefore, ctx.session.id),
    });
    const refreshedCookie = placeholder.cookies.get("stockmind_session");
    if (refreshedCookie) {
      finalResponse.cookies.set(refreshedCookie);
    }
    return finalResponse;
  }

  if (body.action === "revoke_others") {
    const revokedIds = await revokeOtherUserSessionsAndBlacklist(
      ctx.user.id,
      ctx.session.id
    );
    const active = await listActiveUserSessions(ctx.user.id);
    return NextResponse.json({
      ok: true,
      revokedCount: revokedIds.length,
      sessions: serializeSessions(active, ctx.session.id),
    });
  }

  if (body.action === "revoke_all") {
    const revokedIds = await revokeAllUserSessionsAndBlacklist(ctx.user.id);
    const response = NextResponse.json({
      ok: true,
      revokedCount: revokedIds.length,
      signedOut: true,
    });
    clearSessionCookie(response);
    return response;
  }

  return NextResponse.json(
    { error: "Unsupported session action." },
    { status: 400 }
  );
}

export async function DELETE(request: NextRequest) {
  const ctx = await getAuthenticatedSessionContext(request);
  if (!ctx) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  const targetId = request.nextUrl.searchParams.get("id")?.trim();
  if (!targetId) {
    return NextResponse.json(
      { error: "Session id query parameter is required." },
      { status: 400 }
    );
  }

  const revoked = await revokeSessionAndBlacklist(ctx.user.id, targetId);
  if (!revoked) {
    return NextResponse.json(
      { error: "Active session not found." },
      { status: 404 }
    );
  }

  const isCurrent = targetId === ctx.session.id;
  const active = isCurrent ? [] : await listActiveUserSessions(ctx.user.id);
  const response = NextResponse.json({
    ok: true,
    revokedCurrent: isCurrent,
    sessions: isCurrent ? [] : serializeSessions(active, ctx.session.id),
  });
  if (isCurrent) {
    clearSessionCookie(response);
  }
  return response;
}
