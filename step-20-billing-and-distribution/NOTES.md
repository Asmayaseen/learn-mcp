# Step 20: Billing and Distribution (step-20-billing-and-distribution)

- **Live URL:** https://learn-mcp-step-20.asmayaseen.workers.dev
- **MCP Endpoint:** https://learn-mcp-step-20.asmayaseen.workers.dev/mcp
- **Current Version ID:** (paste Version ID from cf deploy output)

## Implemented
- Copied Step 19 codebase cleanly into step-20-billing-and-distribution/ (kept Step 20 README.md untouched).
- Updated 19 files across configs, source, tests, and docs to learn-mcp-step-20.
- Provisioned Cloudflare Queues: learn-mcp-step-20-order-imports and learn-mcp-step-20-order-imports-dlq.
- Added DISTRIBUTION.md with plan tiers, billing safety rules, directory checklist, privacy policy, and terms draft.

## Reflection
- What I learned: Billing and usage limits belong strictly on the server (with Durable Object counters per company), while payment always happens outside the chat via Stripe Checkout.
- What was hard and how I got past it: Handling Stripe webhooks safely without a signed-in user and keeping ChatGPT directory rules compliant required separating checkout links from core tool enforcement.
- What I will learn next: Step 21 — Capstone: A Complete MCP App for a Real Client.
