# Step 14: Long-Running Tasks & Workflows

## Live Deployment
- Worker URL: `https://learn-mcp-step-14.asmayaseen.workers.dev`
- MCP Endpoint: `https://learn-mcp-step-14.asmayaseen.workers.dev/mcp`
- Workflow: `generate_sales_report` (`SalesReportWorkflow`)

## Key Fixes Applied
- Cleaned UTF-8 BOM characters from `package.json`, `cloudflare.config.ts`, `src/tasks.ts`, `src/sales-report-workflow.ts`, and `widgets/task-status/TaskStatus.tsx`.
- Added missing `./tasks` handler imports (`handleTasksGet`, `handleTasksCancel`, `handleTasksUpdate`) in `src/index.ts`.
- Aligned `src/sales-report-workflow.ts` SQL queries with Step 13 production schema (`order_date` and `order_items` join via `forTenant` and `ensureCompanySeeded`).
- Fixed `resolveTenantContext` call to pass `createdByUserId` instead of `orgId`.
- Added `try/catch` error handling in the workflow so errors are recorded cleanly in KV task state (`status: "failed"`).

## End-to-End Verification
- **Claude Desktop / Web:**
  - 12-Month Report (`RPT-6EDE8D3E`): `completed` (100%) — 11 orders, Rs. 314,700 revenue.
  - Task Cancellation (`RPT-A5B62A38`): Started and immediately cancelled via `tasks_cancel` (`status: "cancelled"`).
  - 18-Month Elicitation (`RPT-15597CA5`): Paused at `input_required` (20%) → confirmed via `tasks_update` → `completed` (100%).
- **ChatGPT:**
  - 12-Month Report (`RPT-202DC622`): `working` (60%) → `completed` (100%) — 11 orders, Rs. 314,700 revenue (Jan–Apr, Dec 2026).
  - 18-Month Elicitation (`RPT-BE1D410A`): Paused at `input_required` (20%) with confirmation UI (~2,700 estimated rows).
