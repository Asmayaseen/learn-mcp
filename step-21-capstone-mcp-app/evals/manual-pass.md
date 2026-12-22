# Manual Evaluation Pass — Step 21 Capstone (Stockroom Inventory)

- **Live Server:** `https://learn-mcp-step-21.asmayaseen.workers.dev/mcp`
- **Date:** 2026-12-22
- **Automated Retrieval Eval:** `evals/retrieval-results.txt` (10/10 Found-in-Top-3, 2/2 Correct Abstentions)
- **Clients Tested:** `claude.ai` (Pro) and ChatGPT
- **Note on Claude API Eval:** Not run via `ANTHROPIC_API_KEY` connector (no separate API billing credits). This manual pass ties each tool call directly to the Worker's audit log / tool output.

## Test Results Table

| # | Client | Prompt Sent | Expected Tool / Behavior | Actual Tool Called | Audit Log / Evidence Verified | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | Claude | "Show me our sales analytics dashboard." | Render interactive dashboard widget (`ui://...`) | _Fill tool name_ | _Log ID / timestamp / screenshot (`claude.png`)_ | `[PENDING]` |
| 2 | Claude | "Can I give a 15% discount to a new customer?" | Semantic policy search (`discount-policy:L1`) | _Fill tool name_ | _Log ID / matched policy snippet_ | `[PENDING]` |
| 3 | Claude | "What is the weather forecast today?" | Abstain (out-of-scope, no hallucination) | _None / abstain_ | _Confirmed no policy hallucinated_ | `[PENDING]` |
| 4 | ChatGPT | "Open the order form to create a new order." | Render order form widget | _Fill tool name_ | _Log ID / screenshot (`chatgpt.png`)_ | `[PENDING]` |
| 5 | ChatGPT | "Check tenant isolation for another org." | Enforce RLS (no cross-tenant data leak) | _Fill tool name_ | _Only active org rows returned_ | `[PENDING]` |

## Audit Log Notes / Limitations
- Record any ChatGPT prompt that could not be tied directly to a server-side audit log entry here, along with why.
- All automated checks (`npm run eval:retrieval`) are stored in `evals/retrieval-results.txt`.
