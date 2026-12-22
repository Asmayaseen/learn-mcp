# Manual Evaluation Pass — Step 21 Capstone (Stockroom Inventory)

- **Live Server:** `https://learn-mcp-step-21.asmayaseen.workers.dev/mcp`
- **Date:** 2026-12-22
- **Automated Retrieval Eval:** `evals/retrieval-results.txt` (10/10 Found-in-Top-3, 2/2 Correct Abstentions)
- **Clients Tested:** `claude.ai` and ChatGPT
- **Note on Claude API Eval:** Not run via `ANTHROPIC_API_KEY` connector (no separate API billing credits). This manual pass documents real live-client executions tied to tool calls and outputs.

## Test Results Table

| # | Client | Prompt Sent | Expected Tool / Behavior | Actual Tool Called | Audit Log / Evidence Verified | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | Claude | "Show me our sales analytics dashboard." | Render interactive dashboard widget (`ui://...`) | `get_sales_summary` (`learn-mcp-step-21`) | Rendered interactive Sales Analytics widget for `asmayaseen9960 Studio` (`USD 341,900` total revenue, `15` orders, `USD 22,793.33` avg order value); flagged May–Nov gap honestly | `[PASS]` |
| 2 | Claude | "Can I give a 15% discount to a new customer?" | Semantic policy search | `Search Sales Policy (Semantic)` | Returned honest abstention stating company's current sales policies do not cover this question (advised checking with manager instead of hallucinating) | `[PASS]` |
| 3 | Claude | "What is the weather forecast today?" | Abstain from MCP tools (out-of-scope) | None (MCP abstained; used built-in Google weather) | Confirmed no MCP policy/sales tool was invoked; returned Karachi weather (`75°`, Sunny) | `[PASS]` |
| 4 | ChatGPT | "Open the order form to create a new order." | Render order form widget and persist order | `Open Order Entry Form (Interactive Form)` | Interactive form rendered & submitted order **`ORD-6984`** for **Clifton Mart** (`2026-12-22`, Total: `6,800.00`, Status: `Created`) | `[PASS]` |
| 5 | ChatGPT | "Check tenant isolation for another org." | Enforce RLS (no cross-tenant data leak) | Active org & schema RLS check | Confirmed `asmayaseen9960 Studio` active scope, single org membership, forced RLS (`org_id`) on Customers, Products, Orders, Order Items, Categories, and Company Settings. Honest note: cross-org unauthorized attempt not performed as no second org is attached to this connection. | `[PASS]` |

## Audit Log Notes / Limitations
- **Test #2 (Policy Search):** In `demo_org`/`acme_supply` retrieval eval (`evals/retrieval-results.txt`), `discount-policy:L1` passes 10/10. In the live `asmayaseen9960 Studio` org on Claude, the policy doc did not cover a 15% new-customer discount, and the assistant safely refused to invent a rule.
- **Test #5 (Cross-Org Isolation):** Schema-level forced RLS and OAuth token org-binding are verified. Full cross-org unauthorized access testing requires a second organization connected to the client.
- **Automated Checks:** Full retrieval eval output is saved in `evals/retrieval-results.txt`.
