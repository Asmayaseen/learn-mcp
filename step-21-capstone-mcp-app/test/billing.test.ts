import { describe, expect, it } from "vitest";
import {
  PLAN_LIMITS,
  checkAndIncrementUsage,
  currentBillingMonth,
  setOrgPlan,
  verifyStripeWebhookSignature,
} from "../src/billing";

function makeMemoryKV() {
  const store = new Map<string, string>();
  return {
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, value);
    },
  } as unknown as KVNamespace;
}

async function signStripePayload(
  payload: string,
  secret: string,
  timestamp: number,
): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signed = await crypto.subtle.sign(
    "HMAC",
    key,
    enc.encode(`${timestamp}.${payload}`),
  );
  const hex = Array.from(new Uint8Array(signed))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `t=${timestamp},v1=${hex}`;
}

describe("Billing & Metering (Step 5)", () => {
  it("increments usage and blocks when free plan limit is reached", async () => {
    const kv = makeMemoryKV();
    const orgId = "org_meter_test";
    const month = currentBillingMonth();

    // Seed near limit
    await kv.put(`usage:${orgId}:${month}`, String(PLAN_LIMITS.free - 1));

    const allowedRes = await checkAndIncrementUsage(kv, orgId);
    expect(allowedRes.allowed).toBe(true);
    expect(allowedRes.used).toBe(PLAN_LIMITS.free);
    expect(allowedRes.remaining).toBe(0);

    const blockedRes = await checkAndIncrementUsage(kv, orgId);
    expect(blockedRes.allowed).toBe(false);
    expect(blockedRes.used).toBe(PLAN_LIMITS.free);
    expect(blockedRes.remaining).toBe(0);
  });

  it("allows more calls after upgrading org plan to pro", async () => {
    const kv = makeMemoryKV();
    const orgId = "org_upgrade_test";
    const month = currentBillingMonth();

    await kv.put(`usage:${orgId}:${month}`, String(PLAN_LIMITS.free));
    expect((await checkAndIncrementUsage(kv, orgId)).allowed).toBe(false);

    await setOrgPlan(kv, orgId, "pro");
    const afterUpgrade = await checkAndIncrementUsage(kv, orgId);
    expect(afterUpgrade.allowed).toBe(true);
    expect(afterUpgrade.plan).toBe("pro");
    expect(afterUpgrade.limit).toBe(PLAN_LIMITS.pro);
  });

  it("verifies valid Stripe webhook signature and rejects tampered payload", async () => {
    const secret = "whsec_test_secret_123";
    const payload = JSON.stringify({
      type: "checkout.session.completed",
      data: { object: { metadata: { orgId: "org_1" } } },
    });
    const ts = Math.floor(Date.now() / 1000);
    const sigHeader = await signStripePayload(payload, secret, ts);

    const valid = await verifyStripeWebhookSignature(payload, sigHeader, secret);
    expect(valid.ok).toBe(true);

    const tampered = await verifyStripeWebhookSignature(
      payload + " ",
      sigHeader,
      secret,
    );
    expect(tampered.ok).toBe(false);
  });
});
