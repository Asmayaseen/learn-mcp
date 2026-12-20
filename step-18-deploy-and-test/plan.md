# Production Plan - learn-mcp-step-18

## Environments
- dev: local development with .dev.vars
- staging: https://learn-mcp-step-18-staging.asmayaseen.workers.dev (separate D1/Neon branch, queues, and secrets)
- production: https://learn-mcp-step-18.asmayaseen.workers.dev (custom domain attached via cloudflare.config.ts)

## Bindings per Environment
- Durable Object: UserState
- Workflow: generate_sales_report
- Queues: learn-mcp-step-18-order-imports & learn-mcp-step-18-order-imports-dlq
- KV: SETTINGS_KV
- D1: AUTH_DB
- Hyperdrive: HYPERDRIVE
- AI: AI
