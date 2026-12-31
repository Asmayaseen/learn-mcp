# Step 18: Deploying and Testing on claude.ai, Claude Desktop and ChatGPT (step-18-deploy-and-test)

- **Live URL:** https://learn-mcp-step-18.asmayaseen.workers.dev
- **MCP Endpoint:** https://learn-mcp-step-18.asmayaseen.workers.dev/mcp
- **Current Version ID:** 9c21abc1-3816-4be5-862e-135afef72053
- **Project Defence Video Link:** (add your link here)

## Implemented
- Copied Step 17 codebase cleanly into step-18-deploy-and-test/ (kept Step 18 README.md untouched; skipped old PNGs and NOTES.md).
- Updated package.json, package-lock.json, cloudflare.config.ts, and .dev.vars to learn-mcp-step-18.
- Provisioned Cloudflare Queues: learn-mcp-step-18-order-imports and learn-mcp-step-18-order-imports-dlq.
- Added plan.md, REVIEW.md, RELEASE_CHECKLIST.md, and CROSS_CLIENT_TEST_PLAN.md.
- Deployed learn-mcp-step-18 with UserState Durable Object, generate_sales_report workflow, KV, D1, Hyperdrive, AI, and secrets.

## Reflection
- What I learned: Separate environments, release review rules, rollback plans, and cross-client test plans make production MCP deployments much safer.
- What was hard and how I got past it: Managing clean step-by-step renames and queue creation across steps required careful verification; updating configs consistently and using cf queues create --queue-name resolved it cleanly.
- What I will learn next: Step 19 — Generative UI: An Intent-Driven Sales Dashboard.

## Defence Video
- Link: https://drive.google.com/file/d/1pESDu3cbRUnE8oQLjJhQebOT5utAniam/view?usp=sharing

## Defence Video
- Link: https://drive.google.com/file/d/1pESDu3cbRUnE8oQLjJhQebOT5utAniam/view?usp=sharing
