import { DurableObject } from "cloudflare:workers";

export interface DraftItem {
  sku: string;
  name?: string;
  quantity: number;
  unitPrice?: number;
}

export interface DraftOrder {
  items: DraftItem[];
  customerName?: string;
  notes?: string;
  updatedAt: string;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  retryAfterSeconds: number;
  resetAt: string;
}

const DRAFT_KEY = "draft_order";
const RATE_KEY = "rate_limit_timestamps";
const MAX_WRITES_PER_MINUTE = 20;
const WINDOW_MS = 60_000;
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export class UserState extends DurableObject {
  /**
   * Checks and records a write-tool call against the 20/min per-user limit.
   * Runs inside the single-threaded Durable Object so concurrent calls cannot race.
   */
  async checkRateLimit(): Promise<RateLimitResult> {
    const now = Date.now();
    const cutoff = now - WINDOW_MS;
    const raw = (await this.ctx.storage.get<number[]>(RATE_KEY)) ?? [];
    const active = raw.filter((ts) => ts > cutoff);

    if (active.length >= MAX_WRITES_PER_MINUTE) {
      const oldest = active[0];
      const resetMs = oldest + WINDOW_MS;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetMs - now) / 1000));
      return {
        allowed: false,
        remaining: 0,
        limit: MAX_WRITES_PER_MINUTE,
        retryAfterSeconds,
        resetAt: new Date(resetMs).toISOString(),
      };
    }

    active.push(now);
    await this.ctx.storage.put(RATE_KEY, active);

    return {
      allowed: true,
      remaining: MAX_WRITES_PER_MINUTE - active.length,
      limit: MAX_WRITES_PER_MINUTE,
      retryAfterSeconds: 0,
      resetAt: new Date(active[0] + WINDOW_MS).toISOString(),
    };
  }

  async addToDraft(input: {
    item: DraftItem;
    customerName?: string;
    notes?: string;
  }): Promise<DraftOrder> {
    const existing = (await this.ctx.storage.get<DraftOrder>(DRAFT_KEY)) ?? {
      items: [],
      updatedAt: new Date().toISOString(),
    };

    const idx = existing.items.findIndex((i) => i.sku === input.item.sku);
    if (idx >= 0) {
      existing.items[idx] = {
        ...existing.items[idx],
        quantity: existing.items[idx].quantity + input.item.quantity,
        name: input.item.name ?? existing.items[idx].name,
        unitPrice: input.item.unitPrice ?? existing.items[idx].unitPrice,
      };
    } else {
      existing.items.push(input.item);
    }

    if (input.customerName !== undefined) {
      existing.customerName = input.customerName;
    }
    if (input.notes !== undefined) {
      existing.notes = input.notes;
    }
    existing.updatedAt = new Date().toISOString();

    await this.ctx.storage.put(DRAFT_KEY, existing);
    // Reset 24-hour cleanup alarm on every draft update
    await this.ctx.storage.setAlarm(Date.now() + DRAFT_TTL_MS);

    return existing;
  }

  async viewDraft(): Promise<DraftOrder | null> {
    return (await this.ctx.storage.get<DraftOrder>(DRAFT_KEY)) ?? null;
  }

  async clearDraft(): Promise<{ cleared: boolean }> {
    const existed = (await this.ctx.storage.get<DraftOrder>(DRAFT_KEY)) !== undefined;
    await this.ctx.storage.delete(DRAFT_KEY);
    await this.ctx.storage.deleteAlarm();
    return { cleared: existed };
  }

  async alarm(): Promise<void> {
    // Automatically clear stale draft untouched for 24 hours
    const draft = await this.ctx.storage.get<DraftOrder>(DRAFT_KEY);
    if (!draft) return;

    const ageMs = Date.now() - Date.parse(draft.updatedAt);
    if (ageMs >= DRAFT_TTL_MS) {
      await this.ctx.storage.delete(DRAFT_KEY);
    } else {
      await this.ctx.storage.setAlarm(Date.now() + (DRAFT_TTL_MS - ageMs));
    }
  }
}