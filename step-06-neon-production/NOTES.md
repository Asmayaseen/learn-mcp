https://learn-mcp-step-06.asmayaseen.workers.dev/mcp

# Step 06: Production Data Tools on Neon (Hyperdrive, Writes & Row-Level Security)

## Architecture & Security Summary
- **Live MCP Endpoint:** `https://learn-mcp-step-06.asmayaseen.workers.dev/mcp`
- **Production Branch:** `step-06` (`ep-wandering-snow-airx5yo4`)
- **Development Branch:** `step-06-dev` (`ep-rough-art-ai7mrgzw`)
- **Hyperdrive Binding (`HYPERDRIVE`):** `feb6b94f8a354f2b91831bf276d8a0a0` (`caching.disabled = true`, connecting as least-privilege role `stockroom_connector` with `NOBYPASSRLS`)
- **Migrations Applied (`001`–`006`):** Normalized schema (`1NF`–`3NF`), `ENABLE` + `FORCE ROW LEVEL SECURITY` on all business tables (`customers`, `categories`, `products`, `orders`, `order_items`, `staging.flat_sales`), scoped per transaction via `set_config('app.tenant_id', $1, true)` inside `forTenant()`, plus `006_grant_sequences.sql` granting `USAGE, SELECT` on `public` and `staging` sequences to `stockroom_connector`.

## Which Check Catches Which Bug
1. **RLS Data Matrix (`test/rls-matrix.test.ts`):**
   - Catches a policy with `WITH CHECK (true)` by attempting cross-tenant inserts/writes and verifying Postgres rejects rows whose `org_id` does not match `app.tenant_id`.
   - Catches queries executed outside `forTenant()` (where `app.tenant_id` is unset/null) by verifying fail-closed behavior (`current_setting('app.tenant_id', true)` evaluates to `NULL`, returning 0 rows and blocking writes).
2. **Static Query Audit (`test/rls-matrix.test.ts`):**
   - Catches a tool query missing `WHERE org_id = ...` in `src/index.ts`. The runtime data matrix cannot catch this bug because Forced RLS still filters out other tenants' rows at the database layer; scanning every business SQL statement ensures defense-in-depth at both application and database layers.

Practice: 1 B, 2 C, 3 A, 4 D, 5 B, 6 A, 7 D, 8 C, 9 C, 10 B, 11 A, 12 D, 13 D, 14 B, 15 C

## Reflection
- **What I learned:** How to pool short-lived Cloudflare Worker connections through Hyperdrive with query caching disabled, isolate environments with Neon branches, and enforce tenant isolation in Postgres using a `NOBYPASSRLS` connector role and Forced Row-Level Security scoped per transaction.
- **What was hard and how I got past it:** Bundling CommonJS `pg` inside `@cloudflare/vitest-plugin`, granting sequence permissions (`flat_sales_row_id_seq`) to the least-privilege role during live Claude testing, and passing secrets via the `cf` CLI on PowerShell caused errors; I solved them by configuring `deps.optimizer.ssr` with Node built-in externals in `vitest.config.ts`, adding `006_grant_sequences.sql`, and deploying via `cf deploy --secrets-file`.
- **What I will learn next on my own:** How to build multi-tenant administrative workflows, cursor-based analytics widgets, and automated database migration pipelines across Neon preview branches.