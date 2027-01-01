export type BillingPlan = "free" | "pro" | "enterprise";

export const PLAN_LIMITS: Record<BillingPlan, number> = {
  free: 100,
  pro: 5000,
  enterprise: 100000,
};

export interface UsageResult {
  allowed: boolean;
  plan: BillingPlan;
  month: string;
  used: number;
  limit: number;
  remaining: number;
}

export function currentBillingMonth(date = new Date()): string {
  return date.toISOString().slice(0, 7); // YYYY-MM
}

export async function getOrgPlan(
  kv: KVNamespace,
  orgId: string,
): Promise<BillingPlan> {
  const raw = await kv.get(`plan:${orgId}`);
  if (raw === "pro" || raw === "enterprise") return raw;
  return "free";
}

export async function setOrgPlan(
  kv: KVNamespace,
  orgId: string,
  plan: BillingPlan,
): Promise<void> {
  await kv.put(`plan:${orgId}`, plan);
}

/**
 * Counts a tool call against the org's monthly quota in KV.
 * Blocks the call when used >= plan limit.
 */
export async function checkAndIncrementUsage(
  kv: KVNamespace,
  orgId: string,
  date = new Date(),
): Promise<UsageResult> {
  const plan = await getOrgPlan(kv, orgId);
  const limit = PLAN_LIMITS[plan];
  const month = currentBillingMonth(date);
  const key = `usage:${orgId}:${month}`;
  const rawUsed = await kv.get(key);
  const current = rawUsed ? Number.parseInt(rawUsed, 10) || 0 : 0;

  if (current >= limit) {
    return {
      allowed: false,
      plan,
      month,
      used: current,
      limit,
      remaining: 0,
    };
  }

  const nextUsed = current + 1;
  await kv.put(key, String(nextUsed));
  return {
    allowed: true,
    plan,
    month,
    used: nextUsed,
    limit,
    remaining: Math.max(0, limit - nextUsed),
  };
}

/**
 * Creates a Stripe Checkout session (test mode) via Stripe REST API.
 */
export async function createStripeCheckoutSession(params: {
  stripeSecretKey: string;
  priceId: string;
  orgId: string;
  customerEmail?: string;
  successUrl: string;
  cancelUrl: string;
}): Promise<{ id: string; url: string }> {
  const body = new URLSearchParams({
    mode: "subscription",
    "line_items[0][price]": params.priceId,
    "line_items[0][quantity]": "1",
    success_url: params.successUrl,
    cancel_url: params.cancelUrl,
    "metadata[orgId]": params.orgId,
  });
  if (params.customerEmail) {
    body.set("customer_email", params.customerEmail);
  }

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.stripeSecretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Stripe Checkout error (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { id: string; url: string };
  return { id: data.id, url: data.url };
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Verifies Stripe-Signature header using HMAC-SHA256 (t=...,v1=...).
 */
export async function verifyStripeWebhookSignature(
  payload: string,
  signatureHeader: string | null,
  webhookSecret: string,
  toleranceSeconds = 300,
): Promise<{ ok: boolean; error?: string }> {
  if (!signatureHeader) {
    return { ok: false, error: "Missing Stripe-Signature header." };
  }

  const parts = Object.fromEntries(
    signatureHeader.split(",").map((kv) => {
      const idx = kv.indexOf("=");
      return idx === -1 ? [kv, ""] : [kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()];
    }),
  );
  const timestamp = parts["t"];
  const sig = parts["v1"];
  if (!timestamp || !sig) {
    return { ok: false, error: "Invalid Stripe-Signature format." };
  }

  const tsNum = Number.parseInt(timestamp, 10);
  const nowSec = Math.floor(Date.now() / 1000);
  if (Number.isNaN(tsNum) || Math.abs(nowSec - tsNum) > toleranceSeconds) {
    return { ok: false, error: "Stripe webhook timestamp outside tolerance." };
  }

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(webhookSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signed = await crypto.subtle.sign(
    "HMAC",
    key,
    enc.encode(`${timestamp}.${payload}`),
  );
  const expectedHex = Array.from(new Uint8Array(signed))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  if (!timingSafeEqualHex(sig.toLowerCase(), expectedHex.toLowerCase())) {
    return { ok: false, error: "Stripe webhook signature mismatch." };
  }
  return { ok: true };
}
