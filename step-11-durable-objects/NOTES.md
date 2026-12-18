# Step 11: Per-User State with Durable Objects

- **Worker URL:** https://learn-mcp-step-11.asmayaseen.workers.dev/mcp
- **Durable Object:** `UserState` (SQLite-backed, bound as `env.USER_STATE`)
- **Tenant Isolation:** Object IDs derived from `org:<orgId>:user:<userId>`
- **Rate Limit:** 20 write-tool calls per minute per user
- **Cleanup:** 24-hour inactivity cleanup alarm

## Tools Implemented
- `add_to_draft` — Add or increment items in the user's persistent draft order (rate-limited).
- `view_draft` — Read the current draft order from the user's `UserState` Durable Object.
- `clear_draft` — Delete the current draft order (rate-limited).
- `submit_draft` — Create the real order in Neon atomically and clear the draft only after success (rate-limited).

## Verification Results

### MCP Inspector
- Connected to `https://learn-mcp-step-11.asmayaseen.workers.dev/mcp` (19 tools listed).
- Called `add_to_draft` twice with `PROD-01` (qty 2 each) → incremented cleanly to `quantity: 4`.
- Called `view_draft` → confirmed persisted draft `PROD-01: qty 4`.
- Called `submit_draft` with `customerId: CUST-01` → created `ORD-292934` for Karachi Foods (total: `10000.00`) and cleared draft.
- Re-called `submit_draft` → rejected with `Cannot submit: your draft order is empty. Use add_to_draft first.`

### ChatGPT (Multi-Message Flow)
- `Add 2 units of PROD-01 to my draft order.` → Saved (1 line item).
- `Add 1 unit of PROD-02 to my draft order.` → Updated (2 line items, 3 total units).
- `Show me my current draft order.` → Returned `PROD-01: 2` and `PROD-02: 1`.
- `Submit my draft order for customer CUST-01.` → Created order `ORD-534705` for Karachi Foods (total: `6,950.00`) and cleared draft.

## Screenshots
- `chatgpt.png`, `chatgpt01.png`, `chatgpt02.png`
- `claude.png`, `claude01.png`, `claude02.png`, `claude03.png`, `claude04.png`