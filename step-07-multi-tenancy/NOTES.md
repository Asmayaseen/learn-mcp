Live MCP URL: https://learn-mcp-step-07-v2.asmayaseen.workers.dev/mcp

## Step 07 Notes — Multi-Tenant MCP Servers and Databases

- Deployed hybrid multi-tenant MCP server on Cloudflare Workers (`learn-mcp-step-07`) with Better Auth OAuth2/OIDC + Organization plugin on D1, Workers KV per-tenant settings cache (`org:<orgId>:settings`), and Neon PostgreSQL (`FORCE ROW LEVEL SECURITY` for shared tenants + dedicated Hyperdrive binding for enterprise tenants).
- Tools implemented: `list_my_companies`, `invite_member` (admin), `remove_member` (admin), `get_company_settings`, `update_company_settings` (admin), plus tenant-isolated sales tools (`list_orders`, `get_order_details`, `create_order`, `get_sales_summary`, `list_products`).

Practice: 1 D, 2 B, 3 A, 4 C, 5 B, 6 D, 7 C, 8 A, 9 B, 10 C, 11 A, 12 B, 13 D, 14 A, 15 D

## Reflection

- **What I learned:** How to bind every MCP request to a verified OAuth token's active organization in D1 and route queries cleanly through a single tenant router across shared RLS tables and dedicated enterprise Neon databases.
- **What was hard and how I got past it:** Managing Neon connection cold starts and verifying `FORCE ROW LEVEL SECURITY` across all seven tables alongside Better Auth's organization and OAuth schemas in D1; I resolved it by automating schema migrations and writing targeted cross-tenant Vitest suites for both Neon and Workers D1/KV.
- **What I will learn next on my own:** How to configure per-company OIDC Single Sign-On (SSO) with Better Auth and propagate `TenantEnvelope` context into Cloudflare Queues and Workflows in Step 08+.
