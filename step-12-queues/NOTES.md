# Step 12: Background Bulk Order Imports (Cloudflare Queues)

## Live Deployment
- **MCP Endpoint URL:** `https://learn-mcp-step-12.asmayaseen.workers.dev/mcp`
- **Worker Name:** `learn-mcp-step-12`
- **Queue Producer:** `env.ORDER_IMPORTS_QUEUE` -> `learn-mcp-step-12-order-imports`
- **Queue Consumer:** `learn-mcp-step-12-order-imports` (maxBatchSize: 10, maxBatchTimeout: 5, maxRetries: 3, DLQ: `learn-mcp-step-12-order-imports-dlq`)
- **DLQ Consumer:** `learn-mcp-step-12-order-imports-dlq` (maxBatchSize: 10, maxBatchTimeout: 5, maxRetries: 0)

## What Was Built
- Migration `009_imports.sql` added `imports` and `import_rows` tables with Row-Level Security (RLS) policies across tenant databases.
- `src/imports.ts` handles CSV parsing, batch queuing to Cloudflare Queues, and idempotent per-row processing.
- `src/index.ts` exposes two new MCP tools:
  - `bulk_import_orders`: validates input CSV, creates an import job record, and enqueues rows for background processing.
  - `get_import_status`: polls import progress (`isFinished`, `status`, row counts, and per-row error reasons).

## Configuration Fix
- During deployment with `cf v1.1.0`, `cloudflare.config.ts` required:
  - `worker.triggers` as an **array** instead of an object.
  - `name` key instead of `queue` inside `triggers.queue(...)` and `bindings.queue(...)`.
- Updating `BETTER_AUTH_URL` in `.dev.vars` from `step-11` to `https://learn-mcp-step-12.asmayaseen.workers.dev` and re-deploying resolved the OAuth handshake refusal in Claude.

## Test Results

### Claude (`claude.png`, `claude01.png`–`claude04.png`)
- Connector `learn-mcp-step-12` connected cleanly with both `bulk_import_orders` and `get_import_status` visible.
- Tested CSV import (`IMP-F1F3F5FD`): finished with `isFinished: true` and `status: completed_with_errors`, reporting exact per-row reasons:
  - `ORD-Q101`, `ORD-Q102`: `Customer 'CUST-01' not found in your company.`
  - `BAD-103`: `Invalid orderId (must start with ORD-).`
  - `ORD-Q104`: `Invalid quantity '0' (must be a positive integer).`

### ChatGPT (`chatgpt.png`, `chatgpt01.png`)
- Connected to `https://learn-mcp-step-12.asmayaseen.workers.dev/mcp` and ran lookup + `bulk_import_orders` + `get_import_status` (`IMP-446AE6EE`).
- Finished with `completed_with_errors` and `isFinished: true`:
  - `ORD-G301`, `ORD-G302`: `Customer CUST-01 not found`
  - `BAD-303`: `Invalid order ID`
  - `ORD-G304`: `Quantity must be positive`

## Note on File Uploads Extension
For production bulk imports, pairing Cloudflare Queues with an object store (such as Cloudflare R2) allows accepting uploaded CSV files directly instead of pasting raw CSV text into the chat prompt, while keeping the MCP tool call fast by passing only a file reference or job ID into the queue.

## Reflection
1. Moving bulk order processing into Cloudflare Queues keeps MCP tool calls responsive and prevents timeouts while still tracking every row's outcome.
2. Per-row error reporting in `import_rows` makes debugging partial failures straightforward across both Claude and ChatGPT.
3. Checking config schema definitions and verifying `BETTER_AUTH_URL` early saved time when moving from Step 11 to Step 12.