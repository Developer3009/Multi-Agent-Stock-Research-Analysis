import { NextRequest } from "next/server";

export async function parseJsonBody<T>(
  request: NextRequest
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const parsed = (await request.json()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "Request body must be a JSON object." };
    }
    return { ok: true, data: parsed as T };
  } catch {
    return { ok: false, error: "Invalid JSON payload." };
  }
}

export function normalizeTickerSymbol(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9.&-]{0,15}$/.test(cleaned)) return null;
  return cleaned;
}

export function validateEmailAddress(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return null;
  }
  return email;
}

export function validateDisplayName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length < 2 || trimmed.length > 60) return null;
  return trimmed;
}
