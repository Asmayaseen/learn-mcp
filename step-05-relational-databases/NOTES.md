Live MCP URL: https://learn-mcp-step-05.asmayaseen.workers.dev/mcp

## Step 05 Notes — Relational Databases & Schema Design on Neon

- Connected the remote MCP server (learn-mcp-step-05) to Neon serverless PostgreSQL alongside Better Auth OAuth2/OIDC on D1.
- Normalized flat sales records from staging.flat_sales through 1NF, 2NF, and 3NF into customers, categories, products, orders, and order_items with primary keys, foreign keys, and org_id scoping.
- Added read-only schema and sales query tools with strict Zod 4 validation, parameterized SQL queries, and eadOnlyHint annotations, verified in both Claude and ChatGPT.

Practice: 1 B, 2 C, 3 D, 4 A, 5 B, 6 C, 7 A, 8 D, 9 C, 10 A, 11 B, 12 D, 13 C, 14 B, 15 A

## Reflection

- **What I learned:** How to design normalized relational tables (1NF to 3NF) on Neon Postgres and expose safe, parameterized read-only SQL tools over MCP.
- **What was hard and how I got past it:** Managing Neon SSL connections from Cloudflare Workers and ensuring every SQL query strictly filters by the authenticated organization ID; testing in Vitest and both MCP clients verified clean isolation.
- **What I will learn next on your own:** How to pool connections with Hyperdrive and enforce database-level Row-Level Security (FORCE ROW LEVEL SECURITY) in Step 06.
