import { NextRequest, NextResponse } from "next/server";
import {
  getAdminEmail,
  getAuthenticatedSessionContext,
  getAuthenticatedUser,
  isGoogleOAuthConfigured,
  toPublicAuthUser,
} from "@/lib/auth";
import { updateUserName } from "@/lib/db";

export async function GET(request: NextRequest) {
  const ctx = await getAuthenticatedSessionContext(request);
  return NextResponse.json({
    user: ctx ? toPublicAuthUser(ctx.user) : null,
    session: ctx
      ? {
          id: ctx.claims.sid,
          jti: ctx.claims.jti,
          alg: "HS256",
          expiresAt: new Date(ctx.claims.exp * 1000).toISOString(),
        }
      : null,
    googleConfigured: isGoogleOAuthConfigured(),
    adminEmail: getAdminEmail(),
  });
}

export async function PATCH(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  let body: { name?: string };
  try {
    body = (await request.json()) as { name?: string };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const trimmed = body.name?.trim() || "";
  if (trimmed.length < 2 || trimmed.length > 60) {
    return NextResponse.json(
      { error: "Display name must be between 2 and 60 characters." },
      { status: 400 }
    );
  }

  const updated = await updateUserName(user.id, trimmed);
  if (!updated) {
    return NextResponse.json(
      { error: "Could not update user profile." },
      { status: 500 }
    );
  }

  return NextResponse.json({ user: toPublicAuthUser(updated) });
}
