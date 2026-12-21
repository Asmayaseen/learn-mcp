export type EventType = "order.created" | "sales.threshold_reached";

export interface TenantEnvelope {
  orgId: string;
  userId: string;
  plan?: string;
}

export interface OrderCreatedPayload {
  orderId: string;
  total: number;
  customerName: string;
}

export interface SalesThresholdReachedPayload {
  month: string; // e.g. "2026-12"
  total: number;
  threshold: number;
}

export interface DomainEvent<T = OrderCreatedPayload | SalesThresholdReachedPayload> {
  eventId: string;
  type: EventType;
  occurredAt: string;
  tenant: TenantEnvelope;
  data: T;
}

export interface EventSubscription {
  subscriptionId: string;
  orgId: string;
  userId: string;
  eventTypes: EventType[];
  webhookUrl?: string;
  webhookSecret?: string;
  createdAt: string;
}

export function createEventId(): string {
  return `EVT-${crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
}

/**
 * Validates a webhook URL to prevent SSRF:
 * - HTTPS only
 * - No localhost, loopback, or private IPv4/IPv6 ranges
 */
export function validateWebhookUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: "Invalid URL format." };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Webhook URL must use https://" };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^169\.254\./.test(host)
  ) {
    return { ok: false, error: "Webhook URL cannot point to a local or private address." };
  }

  return { ok: true, url: parsed.toString() };
}

/**
 * Signs an event payload with HMAC-SHA256 using the subscriber's shared secret.
 */
export async function signEventPayload(secret: string, body: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(body));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Stores a domain event per company in KV with deduplication by eventId.
 */
export async function recordEvent(
  kv: KVNamespace,
  event: DomainEvent
): Promise<{ stored: boolean; duplicate: boolean }> {
  const dedupeKey = `event:seen:${event.tenant.orgId}:${event.eventId}`;
  const alreadySeen = await kv.get(dedupeKey);
  if (alreadySeen) {
    return { stored: false, duplicate: true };
  }

  await kv.put(dedupeKey, "1", { expirationTtl: 60 * 60 * 24 * 7 });

  const listKey = `events:org:${event.tenant.orgId}`;
  const existingRaw = await kv.get(listKey);
  const existing: DomainEvent[] = existingRaw ? JSON.parse(existingRaw) : [];
  const updated = [event, ...existing].slice(0, 50);

  await kv.put(listKey, JSON.stringify(updated));
  return { stored: true, duplicate: false };
}

/**
 * Lists recent events for the authenticated tenant only (strict isolation).
 */
export async function listRecentEvents(
  kv: KVNamespace,
  orgId: string,
  limit = 20,
  eventType?: EventType
): Promise<DomainEvent[]> {
  const listKey = `events:org:${orgId}`;
  const raw = await kv.get(listKey);
  const events: DomainEvent[] = raw ? JSON.parse(raw) : [];

  const filtered = eventType ? events.filter((e) => e.type === eventType) : events;
  return filtered.slice(0, Math.min(Math.max(limit, 1), 50));
}

/**
 * Checks whether monthly sales crossed a threshold and ensures we emit
 * sales.threshold_reached only once per org/month/threshold.
 */
export async function checkAndEmitSalesThreshold(
  kv: KVNamespace,
  tenant: TenantEnvelope,
  month: string,
  monthlyTotal: number,
  threshold = 300000
): Promise<DomainEvent<SalesThresholdReachedPayload> | null> {
  if (monthlyTotal < threshold) return null;

  const sentKey = `event:threshold:${tenant.orgId}:${month}:${threshold}`;
  const alreadySent = await kv.get(sentKey);
  if (alreadySent) return null;

  const event: DomainEvent<SalesThresholdReachedPayload> = {
    eventId: createEventId(),
    type: "sales.threshold_reached",
    occurredAt: new Date().toISOString(),
    tenant,
    data: { month, total: monthlyTotal, threshold },
  };

  await recordEvent(kv, event);
  await kv.put(sentKey, event.eventId);
  return event;
}

/**
 * Delivers an event to matching webhook subscribers in the same company only.
 * Never follows redirects.
 */
export async function deliverEventToWebhooks(
  event: DomainEvent,
  subscriptions: EventSubscription[]
): Promise<{ attempted: number; delivered: number; failed: number }> {
  let attempted = 0;
  let delivered = 0;
  let failed = 0;

  for (const sub of subscriptions) {
    // Strict tenant check: never cross companies
    if (sub.orgId !== event.tenant.orgId) continue;
    if (!sub.eventTypes.includes(event.type)) continue;
    if (!sub.webhookUrl || !sub.webhookSecret) continue;

    const check = validateWebhookUrl(sub.webhookUrl);
    if (!check.ok) {
      failed++;
      continue;
    }

    attempted++;
    const body = JSON.stringify(event);
    const signature = await signEventPayload(sub.webhookSecret, body);

    try {
      const res = await fetch(check.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-mcp-event-id": event.eventId,
          "x-mcp-event-type": event.type,
          "x-mcp-signature": `sha256=${signature}`,
        },
        body,
        redirect: "error",
      });
      if (res.ok) delivered++;
      else failed++;
    } catch {
      failed++;
    }
  }

  return { attempted, delivered, failed };
}
