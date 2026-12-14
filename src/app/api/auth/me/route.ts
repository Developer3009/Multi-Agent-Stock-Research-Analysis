import { NextRequest, NextResponse } from "next/server";
import {
  getAdminEmail,
  getAuthenticatedSessionContext,
  getAuthenticatedUser,
  isGoogleOAuthConfigured,
  recordSecurityAudit,
  toPublicAuthUser,
} from "@/lib/auth";
import { updateUserName } from "@/lib/db";
import { verifySameOrigin } from "@/lib/security";
import { parseJsonBody, validateDisplayName } from "@/lib/validate";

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
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  const parsed = await parseJsonBody<{ name?: string }>(request);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const trimmed = validateDisplayName(parsed.data.name);
  if (!trimmed) {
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

  await recordSecurityAudit({
    request,
    userId: user.id,
    action: "PROFILE_NAME_UPDATED",
    status: "SUCCESS",
    details: { name: updated.name },
  });

  return NextResponse.json({ user: toPublicAuthUser(updated) });
}
