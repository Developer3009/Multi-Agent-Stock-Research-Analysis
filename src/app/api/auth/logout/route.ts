import { NextRequest, NextResponse } from "next/server";
import {
  clearSessionCookie,
  deleteSessionByCookieValue,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";

export async function POST(request: NextRequest) {
  const cookieVal = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  await deleteSessionByCookieValue(cookieVal);

  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response);
  return response;
}
