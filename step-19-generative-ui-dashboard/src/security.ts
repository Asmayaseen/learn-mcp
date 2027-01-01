// Core security hardening helpers for learn-mcp-step-21.
// Covers: token iss/aud/exp validation, per-tool scopes, HMAC-sealed
// confirmation requestState, untrusted data handling, rate limiting,
// and secret-free audit logging.

export interface TokenClaims {
  iss?: string;
  aud?: string | string[];
  exp?: number;
  sub?: string;
  scope?: string | string[];
}

export interface TokenValidationResult {
  ok: boolean;
  status: 200 | 401;
  error?: string;
}

/**
 * Validates that an access token's issuer, audience, and expiry match this server.
 */
export function validateAccessTokenClaims(
  claims: TokenClaims | null | undefined,
  expectedIssuer: string,
  expectedAudience: string,
  nowSec = Math.floor(Date.now() / 1000)
): TokenValidationResult {
  if (!claims) {
    return { ok: false, status: 401, error: "UNAUTHORIZED: Missing token claims." };
  }
  if (!claims.iss || claims.iss !== expectedIssuer) {
    return { ok: false, status: 401, error: "UNAUTHORIZED: Invalid token issuer." };
  }
  const audList = Array.isArray(claims.aud)
    ? claims.aud
    : typeof claims.aud === "string"
      ? [claims.aud]
      : [];
  if (!audList.includes(expectedAudience)) {
    return { ok: false, status: 401, error: "UNAUTHORIZED: Invalid token audience for this server." };
  }
  if (typeof claims.exp !== "number" || claims.exp <= nowSec) {
    return { ok: false, status: 401, error: "UNAUTHORIZED: Token expired." };
  }
  return { ok: true, status: 200 };
}

/**
 * Checks whether the caller's token scopes include the required scope for a tool.
 */
export function requireToolScope(
  grantedScopes: string | string[] | undefined,
  requiredScope: string
): { ok: boolean; status: 200 | 403; error?: string } {
  const scopes = new Set(
    Array.isArray(grantedScopes)
      ? grantedScopes
      : typeof grantedScopes === "string"
        ? grantedScopes.split(/\s+/).filter(Boolean)
        : []
  );
  if (!scopes.has(requiredScope) && !scopes.has("admin:*")) {
    return {
      ok: false,
      status: 403,
      error: `FORBIDDEN: Missing required scope '${requiredScope}'.`,
    };
  }
  return { ok: true, status: 200 };
}

// --- HMAC-sealed requestState for destructive action confirmations ---

export interface ConfirmationBinding {
  orgId: string;
  userId: string;
  tool: string;
  args: unknown;
  exp: number; // epoch seconds
}

function bytesToHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacSha256Hex(secret: string, data: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return bytesToHex(sig);
}

async function hashArgs(args: unknown): Promise<string> {
  const enc = new TextEncoder();
  const canonical = JSON.stringify(args ?? {});
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(canonical));
  return bytesToHex(digest);
}

function toBase64Url(str: string): string {
  return btoa(str).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function fromBase64Url(b64: string): string {
  const padded = b64.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(b64.length / 4) * 4, "=");
  return atob(padded);
}

export async function sealConfirmationState(
  secret: string,
  params: { orgId: string; userId: string; tool: string; args: unknown; ttlSeconds?: number }
): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + (params.ttlSeconds ?? 300);
  const argsHash = await hashArgs(params.args);
  const payload = JSON.stringify({
    orgId: params.orgId,
    userId: params.userId,
    tool: params.tool,
    argsHash,
    exp,
  });
  const encoded = toBase64Url(payload);
  const sig = await hmacSha256Hex(secret, encoded);
  return `${encoded}.${sig}`;
}

export async function verifyConfirmationState(
  secret: string,
  token: string | undefined,
  expected: { orgId: string; userId: string; tool: string; args: unknown },
  nowSec = Math.floor(Date.now() / 1000)
): Promise<{ ok: boolean; error?: string }> {
  if (!token || !token.includes(".")) {
    return { ok: false, error: "CONFIRMATION_REQUIRED: Missing or malformed confirmation token." };
  }
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) {
    return { ok: false, error: "CONFIRMATION_INVALID: Incomplete confirmation token." };
  }
  const expectedSig = await hmacSha256Hex(secret, encoded);
  if (!constantTimeEqual(sig, expectedSig)) {
    return { ok: false, error: "CONFIRMATION_INVALID: Signature mismatch (tampered state)." };
  }
  let parsed: { orgId?: string; userId?: string; tool?: string; argsHash?: string; exp?: number };
  try {
    parsed = JSON.parse(fromBase64Url(encoded));
  } catch {
    return { ok: false, error: "CONFIRMATION_INVALID: Corrupted payload." };
  }
  if (typeof parsed.exp !== "number" || parsed.exp <= nowSec) {
    return { ok: false, error: "CONFIRMATION_EXPIRED: Confirmation token has expired." };
  }
  if (parsed.orgId !== expected.orgId) {
    return { ok: false, error: "CONFIRMATION_FORBIDDEN: Cross-company confirmation replay blocked." };
  }
  if (parsed.userId !== expected.userId) {
    return { ok: false, error: "CONFIRMATION_FORBIDDEN: Confirmation belongs to another user." };
  }
  if (parsed.tool !== expected.tool) {
    return { ok: false, error: "CONFIRMATION_INVALID: Confirmation is for a different tool." };
  }
  const expectedArgsHash = await hashArgs(expected.args);
  if (parsed.argsHash !== expectedArgsHash) {
    return { ok: false, error: "CONFIRMATION_INVALID: Arguments changed after confirmation." };
  }
  return { ok: true };
}

// --- Prompt injection & XSS helpers ---

export function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Wraps untrusted external/user text so tool responses clearly mark it as data.
 */
export function wrapUntrustedData(label: string, value: string): string {
  return `[UNTRUSTED_DATA:${label}] ${value} [/UNTRUSTED_DATA:${label}]`;
}

// --- Per-user KV rate limiting ---

export async function checkRateLimit(
  kv: KVNamespace | undefined,
  userId: string,
  limitPerWindow = 60,
  windowSeconds = 60
): Promise<{ ok: boolean; remaining: number; error?: string }> {
  if (!kv) return { ok: true, remaining: limitPerWindow };
  const bucket = Math.floor(Date.now() / 1000 / windowSeconds);
  const key = `ratelimit:${userId}:${bucket}`;
  const raw = await kv.get(key);
  const count = raw ? Number(raw) : 0;
  if (count >= limitPerWindow) {
    return { ok: false, remaining: 0, error: "RATE_LIMITED: Too many requests. Please slow down." };
  }
  await kv.put(key, String(count + 1), { expirationTtl: windowSeconds + 5 });
  return { ok: true, remaining: limitPerWindow - count - 1 };
}

// --- Secret-free structured audit log ---

export interface AuditLogEntry {
  timestamp: string;
  userId: string;
  orgId: string;
  tool: string;
  status: "ok" | "error" | "denied";
  durationMs?: number;
  note?: string;
}

export function emitAuditLog(entry: Omit<AuditLogEntry, "timestamp">): AuditLogEntry {
  const safe: AuditLogEntry = {
    timestamp: new Date().toISOString(),
    userId: entry.userId,
    orgId: entry.orgId,
    tool: entry.tool,
    status: entry.status,
    durationMs: entry.durationMs,
    note: entry.note,
  };
  console.log(JSON.stringify({ type: "audit", ...safe }));
  return safe;
}
