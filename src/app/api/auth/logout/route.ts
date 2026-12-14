import { NextRequest, NextResponse } from "next/server";
import {
  clearSessionCookie,
  deleteSessionByCookieValue,
  getAuthenticatedSessionContext,
  recordSecurityAudit,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { verifySameOrigin } from "@/lib/security";

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const ctx = await getAuthenticatedSessionContext(request);
  const cookieVal = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  await deleteSessionByCookieValue(cookieVal);

  if (ctx) {
    await recordSecurityAudit({
      request,
      userId: ctx.user.id,
      action: "AUTH_LOGOUT",
      status: "SUCCESS",
      details: { sid: ctx.session.id },
    });
  }

  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response);
  return response;
}
