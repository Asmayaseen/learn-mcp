# Step 17: Testing, Evals and Observability (step-17-testing-and-observability)

- **Live URL:** https://learn-mcp-step-17.asmayaseen.workers.dev
- **MCP Endpoint:** https://learn-mcp-step-17.asmayaseen.workers.dev/mcp
- **Current Version ID:** 97f39eb8-ac80-45d5-8572-f53ecddafeda

## Implemented
- Copied Step 16 codebase cleanly into step-17-testing-and-observability/ (kept Step 17 README.md untouched; skipped old PNGs and NOTES.md).
- Updated package.json, package-lock.json, cloudflare.config.ts, and .dev.vars to learn-mcp-step-17.
- Provisioned Cloudflare Queues: learn-mcp-step-17-order-imports and learn-mcp-step-17-order-imports-dlq.
- Added ARCHITECTURE.md defining module boundaries (DB transactions, direct driver imports, KV/DO keys, and secrets access).
- Added scripts/check-architecture.sh enforcing boundary rules.
- Added OBSERVABILITY.md with structured logging, live tail (npx cf observability tail), and telemetry query commands.

## Verification
- Automated Security Suite (npx vitest run test/security.test.ts): **6/6 passed** (32ms).
- Architecture Boundary Check (bash scripts/check-architecture.sh): **PASS: All architecture boundary checks passed.**
- **Claude (Live):**
  - list_recent_events returned 5 events (latest: EVT-D559BD2829FF, order.created, ORD-SEC-101, total 1000) and treated suspicious customerName text strictly as data.
  - events_subscribe with https://localhost/hook was blocked (Invalid webhookUrl: Webhook URL cannot point to a local or private address.).
- **ChatGPT (Live):**
  - list_recent_events returned the same 5 events for org_98e2026e-400 (latest: EVT-D559BD2829FF).
  - events_subscribe with https://localhost/hook was blocked (SSRF protection verified).

## Reflection
- What I learned: Combining automated runtime tests, architecture boundary checks, structured logging, and live multi-client verification makes changes much safer to ship.
- What was hard and how I got past it: PowerShell escaping and Windows CRLF line endings caused scripts/check-architecture.sh to fail at first; saving the script cleanly in Notepad and stripping \\r with sed fixed it.
- What I will learn next: Step 18 — final deployment and verification across claude.ai, Claude Desktop, and ChatGPT.
