# Tenancy Architecture & Decision Record (Step 07)

## 1. Isolation Models Comparison

| Dimension                      | Shared Schema + Row-Level Security (Pool)                                                | Schema per Tenant (Bridge)                                    | Database / Neon Project per Tenant (Silo)                                                               |
| :----------------------------- | :--------------------------------------------------------------------------------------- | :------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------ |
| **Data Isolation**             | Logical isolation via `org_id` + PostgreSQL `FORCE ROW LEVEL SECURITY` (`app.tenant_id`) | Namespace isolation (`org_<id>.*`) plus role grants           | Physical database isolation on dedicated Neon instance & Hyperdrive config                              |
| **Infrastructure Cost**        | Lowest — hundreds of tenants share one Neon database and Hyperdrive pool                 | Low-to-moderate — single DB instance, larger catalog metadata | Highest — dedicated Neon database/branch and Hyperdrive binding per enterprise client                   |
| **Schema Migrations**          | Single migration run updates all shared tenants simultaneously                           | Must loop migrations across N schemas; catalog bloat at scale | Automated runner (`npm run db:migrate`) applies identical numbered migrations to shared + dedicated DBs |
| **Noisy Neighbour Protection** | Moderate — mitigated via per-tenant rate/query limits                                    | Moderate — shares same compute & IOPS                         | Strong — isolated compute, memory, and storage I/O                                                      |
| **Compliance & Backups**       | Shared point-in-time recovery; tenant export requires filtered queries                   | Per-schema `pg_dump` possible                                 | Dedicated PITR, isolated backups, and regional/compliance residency                                     |

## 2. Architectural Decision

We implement a **Hybrid Multi-Tenant Model** behind a single tenant router (`src/db.ts` -> `forTenant()`):

1. **Shared Tier (`tier = "shared"`, default):** Small and mid-sized distributors share a single Neon PostgreSQL database via `HYPERDRIVE`. Every business table (`customers`, `categories`, `products`, `orders`, `order_items`, `company_settings`, `staging.flat_sales`) enforces `FORCE ROW LEVEL SECURITY` with policies bound to `current_setting('app.tenant_id', true)` set transaction-locally (`set_config(..., true)`). The connector role (`stockroom_connector`) has `NOBYPASSRLS`.
2. **Enterprise Tier (`tier = "enterprise"`):** Enterprise clients requiring physical database isolation are registered in the `tenants` table with `hyperdrive_binding = 'HYPERDRIVE_ENTERPRISE'`. `forTenant()` transparently routes their queries to their dedicated Neon database without any tier-specific branching inside MCP tool handlers.

## 3. Tenant Context & Non-Database Stores

- **Token-Derived Context (`src/tenant.ts`):** Every MCP request resolves `{ orgId, userId, role, tier, hyperdriveBinding }` from the verified Better Auth OAuth access token and re-verifies live membership and role in Cloudflare D1 (`member` table). No tool accepts `org_id` or `user_id` as input.
- **Workers KV:** Company settings are cached under `tenantKey(ctx, "settings")` -> `org:<orgId>:settings`.
- **Durable Objects & Background Envelopes:** `tenantObjectName(ctx, ...)` prefixes objects with `org:<orgId>:...`, and `TenantEnvelope` (`{ orgId, userId, requestId }`) propagates verified tenant identity into queues, workflows, and events.
- **Invitation Acceptance Limitation:** Because this server sends no outbound email, invitations created via `invite_member` are accepted on `/accept-invite` while signed in; the server enforces that the signed-in user's email matches the invitation email (`403` otherwise).

## 4. Cross-Tenant Test Results (`npm test`)

All 4 test suites (9/9 tests) pass:

- `test/rls-matrix.test.ts`: Confirms `stockroom_connector` has `NOBYPASSRLS`, all 7 tables have `FORCE ROW LEVEL SECURITY`, fail-closed zero-row reads without `app.tenant_id`, and `WITH CHECK` write rejection across tenants.
- `test/tenancy/isolation.test.ts`: Confirms tenant-scoped KV/DO keys and physical separation between `HYPERDRIVE` (shared DB) and `HYPERDRIVE_ENTERPRISE` (dedicated DB).
- `test/tenancy/membership-lifecycle.test.ts`: Confirms immediate access revocation upon D1 member removal or role demotion, KV key isolation (`org:<orgId>:settings`), and email-match enforcement on invitation acceptance.
- `test/index.test.ts`: Confirms unauthenticated `401` challenge with `WWW-Authenticate` metadata and automatic personal company creation (`<Name> Studio`, `admin` role) on sign-up.
