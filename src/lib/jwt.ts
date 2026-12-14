export const JWT_ISSUER = "lucid-trade-ai";
export const JWT_AUDIENCE = "lucid-trade-ai-web";

export interface JwtSessionClaims {
  sub: string;
  sid: string;
  jti: string;
  email?: string;
  provider?: string;
  role?: "user" | "admin";
  iss: string;
  aud: string;
  iat: number;
  exp: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const globalForJwt = globalThis as unknown as {
  __lucidTradeDevJwtSecret?: string;
};

export function getJwtAuthSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim();
  if (configured) {
    return configured;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "AUTH_SECRET environment variable must be configured and non-blank in production."
    );
  }
  if (process.env.NODE_ENV === "test") {
    throw new Error(
      "AUTH_SECRET must be explicitly configured in test environments."
    );
  }
  if (!globalForJwt.__lucidTradeDevJwtSecret) {
    const bytes = new Uint8Array(32);
    globalThis.crypto.getRandomValues(bytes);
    globalForJwt.__lucidTradeDevJwtSecret = Array.from(bytes, (b) =>
      b.toString(16).padStart(2, "0")
    ).join("");
  }
  return globalForJwt.__lucidTradeDevJwtSecret;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlToBytes(input: string): Uint8Array | null {
  try {
    const padded =
      input.replace(/-/g, "+").replace(/_/g, "/") +
      "===".slice((input.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function encodeJsonPart(obj: Record<string, unknown>): string {
  return bytesToBase64Url(encoder.encode(JSON.stringify(obj)));
}

function decodeJsonPart<T>(segment: string): T | null {
  const bytes = base64UrlToBytes(segment);
  if (!bytes) return null;
  try {
    return JSON.parse(decoder.decode(bytes)) as T;
  } catch {
    return null;
  }
}

async function importHmacKey(
  secret: string,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usage
  );
}

/**
 * Signs an RFC 7519 HS256 JWT binding user identity (`sub`) to a server session (`sid`) and token ID (`jti`).
 */
export async function signSessionJwt(
  claims: {
    sub: string;
    sid: string;
    jti?: string;
    email?: string;
    provider?: string;
    role?: "user" | "admin";
  },
  ttlSeconds = 7 * 24 * 60 * 60,
  secret = getJwtAuthSecret()
): Promise<{ token: string; claims: JwtSessionClaims }> {
  const nowSec = Math.floor(Date.now() / 1000);
  const fullClaims: JwtSessionClaims = {
    sub: claims.sub,
    sid: claims.sid,
    jti: claims.jti ?? globalThis.crypto.randomUUID(),
    ...(claims.email ? { email: claims.email } : {}),
    ...(claims.provider ? { provider: claims.provider } : {}),
    ...(claims.role ? { role: claims.role } : {}),
    iss: JWT_ISSUER,
    aud: JWT_AUDIENCE,
    iat: nowSec,
    exp: nowSec + Math.max(1, Math.floor(ttlSeconds)),
  };

  const headerSegment = encodeJsonPart({ alg: "HS256", typ: "JWT" });
  const payloadSegment = encodeJsonPart(
    fullClaims as unknown as Record<string, unknown>
  );
  const signingInput = `${headerSegment}.${payloadSegment}`;

  const key = await importHmacKey(secret, ["sign"]);
  const signatureBuffer = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(signingInput)
  );
  const signatureSegment = bytesToBase64Url(new Uint8Array(signatureBuffer));

  return {
    token: `${signingInput}.${signatureSegment}`,
    claims: fullClaims,
  };
}

/**
 * Verifies an HS256 JWT signature, header, issuer, audience, and expiration in constant time.
 */
export async function verifySessionJwt(
  token: string,
  secret = getJwtAuthSecret()
): Promise<JwtSessionClaims | null> {
  if (!token || typeof token !== "string") return null;
  const parts = token.trim().split(".");
  if (parts.length !== 3) return null;

  const [headerSeg, payloadSeg, sigSeg] = parts;
  if (!headerSeg || !payloadSeg || !sigSeg) return null;

  const header = decodeJsonPart<{ alg?: string; typ?: string }>(headerSeg);
  if (!header || header.alg !== "HS256" || header.typ !== "JWT") {
    return null;
  }

  const sigBytes = base64UrlToBytes(sigSeg);
  if (!sigBytes) return null;

  const key = await importHmacKey(secret, ["verify"]);
  const sigCopy = new Uint8Array(sigBytes.length);
  sigCopy.set(sigBytes);
  const valid = await globalThis.crypto.subtle.verify(
    "HMAC",
    key,
    sigCopy.buffer,
    encoder.encode(`${headerSeg}.${payloadSeg}`)
  );
  if (!valid) return null;

  const payload = decodeJsonPart<Partial<JwtSessionClaims>>(payloadSeg);
  if (!payload) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (
    typeof payload.sub !== "string" ||
    !payload.sub ||
    typeof payload.sid !== "string" ||
    !payload.sid ||
    typeof payload.jti !== "string" ||
    !payload.jti ||
    payload.iss !== JWT_ISSUER ||
    payload.aud !== JWT_AUDIENCE ||
    typeof payload.iat !== "number" ||
    typeof payload.exp !== "number" ||
    payload.exp <= nowSec
  ) {
    return null;
  }

  return payload as JwtSessionClaims;
}
