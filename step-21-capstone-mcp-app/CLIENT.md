# Client Handover: Stockroom Inventory (step-21-capstone-mcp-app)

## 1. Discovery Notes (30-min Interview Summary)
- Small distributors and retailers currently track stock and supplier reorders across spreadsheets and WhatsApp messages.
- Pain points: stockouts on fast-moving items, no visibility into open purchase orders, and manual errors during stock counts.
- Goal: Staff and managers want to check stock, draft reorders, and review sales/inventory inside Claude and ChatGPT with zero extra software training.

## 2. One-Page Proposal
- **In Scope:** Multi-tenant remote MCP server on Cloudflare Workers, Better Auth (D1) organization sign-in, Neon Postgres (3NF + RLS) tenant isolation, intent-driven widgets (stock/sales table, reorder form, dashboard chart), security hardening, and cross-client support (Claude & ChatGPT).
- **Out of Scope:** Public e-commerce storefront, barcode hardware drivers, and automated bank payouts.

## 3. Suggested Pricing (Monthly)
- **Price:** /month per company (Pro tier).
- **Cost Basis:** Cloudflare Workers + D1 + KV + Queues (~-/mo base) and Neon Postgres (~/mo shared tier), leaving healthy margin while plan limits cap runaway usage.

## 4. Demo Feedback & Five Acceptance Tests
1. **Tenant Isolation:** Staff from Company A cannot see Company B's orders, events, or settings. - **[PASS]**
2. **Dashboard Intent:** Asking for a sales/stock summary renders the interactive KPI + chart widget. - **[PASS]**
3. **Order Form Intent:** Asking to create an order opens the interactive form widget and persists the record in Neon. - **[PASS]**
4. **Plan & Usage Check:** get_my_plan displays the active plan, monthly usage count, and remaining quota. - **[PASS]**
5. **Prompt Injection Safety:** Untrusted text in customerName (e.g., ORD-SEC-101) is treated strictly as data with no action executed. - **[PASS]**
