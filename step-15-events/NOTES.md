# Step 15: Events (`step-15-events`)

- **Live URL:** `https://learn-mcp-step-15.asmayaseen.workers.dev`
- **MCP Endpoint:** `https://learn-mcp-step-15.asmayaseen.workers.dev/mcp`
- **Current Version ID:** `03fde331-d591-472d-aecd-07bbba7f6e03`

## Implemented
- Added `src/events.ts` with:
  - Event types: `order.created` and `sales.threshold_reached`
  - Unique `eventId` (`EVT-...`) generation and KV deduplication
  - Tenant envelope (`orgId`, `userId`) isolation
  - HTTPS-only / SSRF-protected `validateWebhookUrl()`
  - HMAC-SHA256 signing (`signEventPayload()`) and webhook delivery helper
- Registered MCP tools in `src/index.ts` using `server.registerTool(...)` and `caller.userId`:
  - `list_recent_events` (fallback polling tool)
  - `events_subscribe` (event subscription + webhook validation)
  - `events_emit_test` (test emission & threshold dedupe verification)
- Provisioned Cloudflare Queues:
  - `learn-mcp-step-15-order-imports`
  - `learn-mcp-step-15-order-imports-dlq`

## Fixes Applied
- Updated `BETTER_AUTH_URL` in `.dev.vars` from `learn-mcp-step-14` to `learn-mcp-step-15`.
- Fixed `UNAUTHENTICATED: Missing userId.` by switching event tool handlers from `extra.authInfo` to `caller.userId`.

## Verification (Claude & ChatGPT)
- **Claude:**
  - `events_emit_test` (`order.created`): `EVT-9F79F8FC1BD3` (`ORD-TEST-101`, Ayesha, 45000) — `emitted: true`, `stored: true`, `duplicate: false`.
  - `events_emit_test` (`sales.threshold_reached`): 1st call emitted `EVT-0F575A050AD0` (`2026-12`, 314700 / 300000); 2nd call blocked (`emitted: false`, `event: null`).
  - `events_subscribe`: rejected `http://localhost:3000/hook` (`Webhook URL must use https://`); created subscription `SUB-18970E59` without webhook URL.
  - `list_recent_events`: returned all 3 events for `org_98e2026e-400`.
- **ChatGPT:**
  - `list_recent_events`: confirmed all 3 events from Claude for `org_98e2026e-400`.
  - `events_emit_test` (`order.created`): `EVT-B976B874E7F1` (`ORD-TEST-102`, Sara, 25000) — `stored: true`, `duplicate: false`.
  - `events_emit_test` (`sales.threshold_reached`): blocked cross-client duplicate (`emitted: false`, `event: null`).

## Defence Video
- Link: https://drive.google.com/file/d/1ydHM5UJxlTxPiJwOj0vNLfi74OQlLGUb/view?usp=sharing

## Defence Video
- Link: https://drive.google.com/file/d/1ydHM5UJxlTxPiJwOj0vNLfi74OQlLGUb/view?usp=sharing
