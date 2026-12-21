# Step 19: Generative UI: An Intent-Driven Sales Dashboard (step-19-generative-ui-dashboard)

- **Live URL:** https://learn-mcp-step-19.asmayaseen.workers.dev
- **MCP Endpoint:** https://learn-mcp-step-19.asmayaseen.workers.dev/mcp
- **Current Version ID:** f7237c55-344d-478c-82c5-21dd03930b75

## Implemented
- Copied Step 18 codebase cleanly into step-19-generative-ui-dashboard/ (kept Step 19 README.md untouched).
- Updated package.json, package-lock.json, cloudflare.config.ts, src/auth.ts, src/index.ts, and docs to learn-mcp-step-19.
- Provisioned Cloudflare Queues: learn-mcp-step-19-order-imports and learn-mcp-step-19-order-imports-dlq.
- Added DASHBOARD_INTENTS.md and EVAL_PROMPTS.md for intent-to-widget mapping and cross-client evaluation.

## Verification Results
- **Claude (Live):** Connected learn-mcp-step-19 (31 tools). Two different intents produced two different widgets:
  - get_sales_summary rendered the monthly sales dashboard widget for asmayaseen9960 Studio (Dec: 4 orders, USD 30,550).
  - open_order_form rendered the interactive order form (4 customers, 6 products) and created live order ORD-7160 (Clifton Mart, 2026-12-21, USD 6,800.00).
- **ChatGPT (Live):** (add result after testing in ChatGPT)

## Reflection
- What I learned: Generative UI works best when the model chooses from a small library of approved, well-described widgets scoped to the user's company.
- What was hard and how I got past it: Keeping all file and step references consistent across steps 01-19 required an automated audit and rename script.
- What I will learn next: Step 20 — Billing and Distribution: Charging for Your Server and Listing It.
