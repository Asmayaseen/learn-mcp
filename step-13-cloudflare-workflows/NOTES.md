# Step 13: Durable Jobs with Cloudflare Workflows

## Overview
Implemented a durable, multi-step year-end sales report workflow using **Cloudflare Workflows** (`WorkflowEntrypoint`) that computes tenant-scoped sales metrics, pauses for manager approval, and publishes or refuses the report upon receiving an approval event.

## Infrastructure & Configuration
- **Worker:** `learn-mcp-step-13` (`https://learn-mcp-step-13.asmayaseen.workers.dev`)
- **MCP Endpoint:** `https://learn-mcp-step-13.asmayaseen.workers.dev/mcp`
- **Workflow Export & Binding:** `SalesReportWorkflow` (`SALES_REPORT_WORKFLOW`, workflow name: `generate_sales_report`)
- **Queues Created:**
  - `learn-mcp-step-13-order-imports`
  - `learn-mcp-step-13-order-imports-dlq`
- **Database Table:** `public.sales_reports` (created via owner migration in Neon PostgreSQL)
- **Permissions:** Granted `SELECT, INSERT, UPDATE, DELETE` on `public.sales_reports` to `stockroom_connector`

## Files Added / Updated
- `src/sales-report-workflow.ts`: Implements `SalesReportWorkflow` with durable steps:
  1. `ensure-reports-table`
  2. `compute-sales-summary` (monthly breakdown, top 5 products, top 5 customers)
  3. `save-draft-report` (`awaiting_approval`)
  4. `wait-for-approval` (`step.waitForEvent` with `type: "report_approval"`, timeout: `7 days`)
  5. `publish-or-refuse-report` (re-validates approver admin role and starter membership before marking `published` / `rejected` / `refused`)
- `src/index.ts`: Exported `SalesReportWorkflow` and registered 3 new MCP tools:
  - `start_sales_report` (starts workflow and returns `runId`)
  - `get_report_status` (reads status and `summary_json` from `sales_reports`)
  - `approve_report` (admin-only; sends `report_approval` event to the workflow instance)
- `cloudflare.config.ts`: Added `SalesReportWorkflow` export and `SALES_REPORT_WORKFLOW` binding with `name: "generate_sales_report"`.

## Issues Encountered & Fixes
1. **Missing Workflow Options in `cf` v1.2.0 config:** Added `{ name: "generate_sales_report" }` to both `exports.workflow()` and `bindings.workflow()`.
2. **TypeScript Type Narrowing:** Cast `params.hyperdriveBinding` to `TenantContext["hyperdriveBinding"]`.
3. **Missing Queues on Deploy:** Created both `learn-mcp-step-13-order-imports` and `learn-mcp-step-13-order-imports-dlq` via `npx cf queues create`.
4. **Stale `BETTER_AUTH_URL` Secret:** Updated `.dev.vars` from `step-12` to `step-13` and redeployed with `--secrets-file .dev.vars`.
5. **Neon `permission denied for schema public`:** Removed runtime `CREATE TABLE IF NOT EXISTS` queries and created `public.sales_reports` via owner migration with explicit grants to `stockroom_connector`.

## Verification (End-to-End Tested)
Successfully verified the complete lifecycle (`start_sales_report` → `get_report_status` → `approve_report`) on both **Claude** and **ChatGPT**:
- **Claude Run ID:** `RPT-5D7FE99F` (`awaiting_approval` → `published`)
- **ChatGPT Run ID:** `RPT-1DDB5050` (`awaiting_approval` → `published`)
- **2026 Report Summary (`asmayaseen9960 Studio`):**
  - Total Revenue: `314,700` (11 orders across Jan, Feb, Mar, Apr, Dec)
  - Top Product: Red Chili Powder 5kg (51 units, 125,000)
  - Top Customer: Karachi Foods (5 orders, 136,300)
