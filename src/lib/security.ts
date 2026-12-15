import { NextRequest, NextResponse } from "next/server";
import { createApiErrorResponse } from "@/lib/api-error";

/**
 * Verifies same-origin browser requests on state-changing routes (CSRF mitigation).
 * Allows non-browser Bearer-authenticated API clients while rejecting missing or cross-site Origin/Referer headers.
 */
export function verifySameOrigin(request: NextRequest): NextResponse | null {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return null;
  }

  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    return null;
  }

  const allowedOrigins = new Set<string>([request.nextUrl.origin]);
  const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configuredOrigin) {
    try {
      allowedOrigins.add(new URL(configuredOrigin).origin);
    } catch {
      // ignore invalid URL env
    }
  }

  const originHeader = request.headers.get("origin")?.trim();
  if (originHeader) {
    try {
      const parsed = new URL(originHeader).origin;
      if (!allowedOrigins.has(parsed)) {
        return createApiErrorResponse({
          status: 403,
          code: "csrf_origin_mismatch",
          message: "Cross-origin state mutation is not permitted.",
        });
      }
      return null;
    } catch {
      return createApiErrorResponse({
        status: 403,
        code: "csrf_origin_mismatch",
        message: "Malformed Origin header.",
      });
    }
  }

  const refererHeader = request.headers.get("referer")?.trim();
  if (refererHeader) {
    try {
      const parsed = new URL(refererHeader).origin;
      if (!allowedOrigins.has(parsed)) {
        return createApiErrorResponse({
          status: 403,
          code: "csrf_origin_mismatch",
          message: "Cross-origin Referer is not permitted.",
        });
      }
      return null;
    } catch {
      return createApiErrorResponse({
        status: 403,
        code: "csrf_origin_mismatch",
        message: "Malformed Referer header.",
      });
    }
  }

  return createApiErrorResponse({
    status: 403,
    code: "csrf_origin_mismatch",
    message: "Origin or Referer header is required for state-changing requests.",
  });
}
