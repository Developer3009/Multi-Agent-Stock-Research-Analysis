import crypto from "node:crypto";
import { NextResponse } from "next/server";

export type ApiErrorCode =
  | "invalid_request"
  | "unauthenticated"
  | "forbidden"
  | "csrf_origin_mismatch"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "daily_quota_exceeded"
  | "market_provider_quota_exceeded"
  | "provider_failure"
  | "service_unavailable";

export function createApiErrorResponse(params: {
  status: number;
  code: ApiErrorCode;
  message: string;
  retryable?: boolean;
  headers?: Record<string, string>;
}): NextResponse {
  const requestId = crypto.randomUUID();
  return NextResponse.json(
    {
      error: {
        code: params.code,
        message: params.message,
        retryable: params.retryable ?? params.status >= 500,
        request_id: requestId,
      },
      // Convenience mirror for legacy callers expecting a flat code string
      code: params.code,
    },
    {
      status: params.status,
      headers: params.headers,
    }
  );
}
