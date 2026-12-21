# Security Threat Model — `learn-mcp-step-18`

## 1. Assets to Protect
- **Multi-tenant business data (Neon / Hyperdrive):** orders, order items, products, policies, and sales reports scoped by `orgId`.
- **Auth & identity data (D1 / Better Auth):** user accounts, sessions, org memberships, roles (`owner`, `admin`, `member`), and OAuth tokens.
- **State & async infrastructure:** `USER_STATE` Durable Object drafts, `SETTINGS_KV` task/event records, `ORDER_IMPORTS_QUEUE` bulk jobs, and `SALES_REPORT_WORKFLOW` executions.
- **Secrets:** `BETTER_AUTH_SECRET`, `NEON_SHARED_OWNER_URL`, `NEON_ENTERPRISE_OWNER_URL`, and `REQUEST_STATE_SECRET` (HMAC key for confirmations).

## 2. Attackers & Threat Actors
- **External unauthenticated caller:** probes `/mcp`, OAuth endpoints, or webhook validation.
- **Authenticated malicious or compromised user (cross-tenant):** tries guessed IDs, replayed tokens, or stale permissions after removal/demotion.
- **Indirect prompt injector (outsider text):** embeds instructions inside CSV order imports, customer names, product descriptions, or event payloads.
- **Replayer / MITM:** replays a token issued for another service or reuses an old/modified confirmation token.

## 3. Entry Points
- MCP HTTP endpoint (`/mcp`) — tools, resources, prompts, widgets, skills.
- OAuth / Better Auth endpoints (`/api/auth/*`, token verification).
- Background consumers & workflows (`ORDER_IMPORTS_QUEUE`, `SALES_REPORT_WORKFLOW`, `tasks_*`).
- Event ingestion, listing, and webhook subscriptions (`events_emit_test`, `events_subscribe`, `list_recent_events`).

## 4. Ranked Risks, Controls & Verification Plan

| Rank | Risk | Impact | Control / Fix | Proof / Test |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Wrong-audience or expired token replay** | High — unauthorized access using a token issued for another service | Verify token `iss`, `aud` (this server URL only), and `exp`; never pass user tokens downstream | Token check unit test: wrong `aud`, wrong `iss`, expired token all return `401` |
| **2** | **Cross-tenant data access / stale authority** | High — Company A reads/writes Company B's data or removed user runs jobs | Enforce `orgId` in tool checks + DB RLS; re-check live membership/role inside queue/workflow/task/event handlers | Cross-tenant isolation test + mid-run removal/demotion test |
| **3** | **Unconfirmed destructive/irreversible actions** | High — accidental or injected deletion/cancellation | Require `input_required` form elicitation (or 2-call fallback) with HMAC-sealed `requestState` bound to `orgId`, `userId`, `tool`, `args`, and short `exp` | Confirmation codec tests: tampered, expired, missing, wrong-user, wrong-args, cross-company replay all refused |
| **4** | **Prompt injection via untrusted text** | High — injected customer/product/CSV text triggers a write | Treat DB/CSV/event text as untrusted data, wrap/mark untrusted fields in tool outputs, escape text in widgets, require server-side auth & confirmations | Injection test: imported customer/product name containing instructions causes zero unapproved writes |
| **5** | **SSRF via webhook URLs** | Medium-High — server fetches internal/local hosts | Enforce `https://` only, block `localhost` / private IPv4 & IPv6 ranges, set `redirect: "error"` | Webhook validator test: `http://`, `localhost`, `127.0.0.1`, `10.*`, `192.168.*`, `169.254.*` all rejected |
| **6** | **Oversized / malformed input & abuse** | Medium — DoS, memory/cost spikes | Strict Zod bounds (`min`/`max`, enums, regex formats) + per-user KV rate limits | Input bounds test + rate-limit exceeded test |
| **7** | **Secret leakage & missing audit trail** | Medium — credential compromise, no forensics | Keep secrets out of code/logs/errors/tool results; emit structured audit log (`userId`, `orgId`, `tool`, `status`, `timestamp` — no secrets or full PII) | Audit/log sanitization test + `git status` / `.gitignore` check |

## 5. Secret Rotation Guide
- **`BETTER_AUTH_SECRET`**: Generate a new 32+ byte random string, update via `npx cf secret put BETTER_AUTH_SECRET`, and redeploy. Existing sessions will be invalidated.
- **`REQUEST_STATE_SECRET`**: Rotate in Cloudflare Secrets; pending confirmation tokens expire automatically within minutes and must be re-requested.
- **`NEON_SHARED_OWNER_URL` / `NEON_ENTERPRISE_OWNER_URL`**: Rotate password in Neon Console, update Worker secret, redeploy, and revoke old credentials.
