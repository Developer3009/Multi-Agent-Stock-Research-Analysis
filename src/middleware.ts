import { NextRequest, NextResponse } from "next/server";
import { getJwtAuthSecret, verifySessionJwt } from "@/lib/jwt";

const PROTECTED_PAGE_PREFIXES = [
  "/dashboard",
  "/report",
  "/compare",
  "/history",
  "/settings",
];

const PROTECTED_API_PREFIXES = ["/api/v1/", "/api/auth/sessions"];

function extractMiddlewareToken(request: NextRequest): string | undefined {
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  return request.cookies.get("stockmind_session")?.value;
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const requestId =
    request.headers.get("x-request-id")?.trim() || globalThis.crypto.randomUUID();
  const nonceBytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(nonceBytes);
  const nonce = Buffer.from(nonceBytes).toString("base64");

  const isDev = process.env.NODE_ENV !== "production";
  const cspHeader = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: https://lh3.googleusercontent.com",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self' https://accounts.google.com",
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-request-id", requestId);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", cspHeader);

  const isProtectedApi = PROTECTED_API_PREFIXES.some((prefix) =>
    pathname.startsWith(prefix)
  );
  const isProtectedPage = PROTECTED_PAGE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );

  if (!isProtectedApi && !isProtectedPage) {
    const res = NextResponse.next({
      request: { headers: requestHeaders },
    });
    res.headers.set("X-Request-Id", requestId);
    res.headers.set("Content-Security-Policy", cspHeader);
    return res;
  }

  const token = extractMiddlewareToken(request);
  const claims = token
    ? await verifySessionJwt(token, getJwtAuthSecret())
    : null;

  if (!claims) {
    if (isProtectedApi) {
      const res = NextResponse.json(
        {
          error: {
            code: "unauthenticated",
            message: "Valid JWT session required.",
          },
          requestId,
        },
        { status: 401 }
      );
      res.headers.set("X-Request-Id", requestId);
      res.headers.set("Content-Security-Policy", cspHeader);
      return res;
    }

    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    const response = NextResponse.redirect(loginUrl);
    response.headers.set("X-Request-Id", requestId);
    response.headers.set("Content-Security-Policy", cspHeader);
    if (token) {
      response.cookies.set("stockmind_session", "", { path: "/", maxAge: 0 });
    }
    return response;
  }

  const res = NextResponse.next({
    request: { headers: requestHeaders },
  });
  res.headers.set("X-Request-Id", requestId);
  res.headers.set("Content-Security-Policy", cspHeader);
  return res;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.svg).*)",
  ],
};
