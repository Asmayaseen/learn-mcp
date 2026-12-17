https://learn-mcp-step-09.asmayaseen.workers.dev/mcp

# Step 09: Generative UI with MCP Apps — Notes

## Overview
- **Live MCP URL:** `https://learn-mcp-step-09.asmayaseen.workers.dev/mcp`
- **Worker URL:** `https://learn-mcp-step-09.asmayaseen.workers.dev`
- **Clean Production Version ID:** `66e2877b-cad9-4044-b308-817256587e9c`
- **Stack:** Cloudflare Workers, Better Auth (`AUTH_DB` D1), `SETTINGS_KV`, Neon PostgreSQL via `HYPERDRIVE` (forced RLS on `org_id`), Workers AI (`@cf/baai/bge-m3`), and `@modelcontextprotocol/ext-apps/server`.

## Interactive Widgets (`ui://` Resources)
- `ui://widgets/orders-table.html` — Orders Table Widget
- `ui://widgets/sales-chart.html` — Sales Chart Widget (`get_sales_summary`)
- `ui://widgets/order-form.html` — Order Entry Form Widget (`open_order_form`)

## Bug Fixed During Deployment
- **Issue:** `500 Internal server error` (`Tool get_sales_summary is already registered`) when connecting from Claude.
- **Cause:** A legacy `server.registerTool("get_sales_summary", ...)` block (lines 601–645 in `src/index.ts`) conflicted with the new `registerAppTool(server, "get_sales_summary", ...)` linked to the SalesChart widget.
- **Fix:** Removed the duplicate `server.registerTool("get_sales_summary", ...)` block, removed temporary `MCP_DEBUG` and `MCP_CRASH` logging, and redeployed cleanly.

## Verification
- **Claude:** Connected with all 14 tools; verified `get_sales_summary` (SalesChart widget) and `open_order_form` (OrderForm widget).
- **Live DB Write:** Created order `ORD-1954` for Clifton Mart (`USD 6,800.00`), then refreshed the monthly sales chart and confirmed revenue updated from `USD 284,150` (7 orders) to `USD 290,950` (8 orders) with a new `2026-12` bar.
- **ChatGPT:** Added as a custom MCP server (`Stockroom Step 09`, v1.0.0) under Plugins > Created by you.

## Practice
Practice: (optional — fill in your own answers if you try the 15 questions)

## Reflection
1. What I learned: I learned how MCP Apps use standard `ui://` resources and `registerAppTool` from `@modelcontextprotocol/ext-apps` to render self-contained React widgets (charts and forms) inside both Claude and ChatGPT, while still keeping tenant isolation on the server.
2. What was hard and how I got past it: Debugging a 500 error during connection was tricky, but temporary logs revealed a duplicate `get_sales_summary` registration in `src/index.ts`; removing the legacy tool block and cleaning up the debug logs fixed it.
3. What I will learn next on my own: Next, I want to explore how to compose dynamic UIs from approved parts and refine multi-tenant workflows in upcoming MCP steps.
