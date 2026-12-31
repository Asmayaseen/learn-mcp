https://learn-mcp-step-10.asmayaseen.workers.dev/mcp

# Step 10: Skills over MCP — Notes

## Client Support Status
- **MCP Inspector:** Fully verified (`skills/list`, `skills/get`, `resources/read`, and `update_company_playbook` all returning OK with `0 ERROR(S), 0 WARNING(S)`).
- **Claude (claude.ai / Claude Desktop / Claude Code):** Beta support for `io.modelcontextprotocol/skills` announced November 24, 2026 (on by default for Pro, Max, and Ultra plans; admin-enabled for Team).
- **ChatGPT (custom MCP server):** Partial support per the MCP extensions client support matrix. Tools and interactive UI (`get_sales_summary` widget, monthly revenue breakdown, top products, and price drift checks) work properly. When asked for `monthly-sales-review` and `company-playbook`, ChatGPT reported that the skills were not present in the available skill listing and did not invent targets, product terms, or sign-off steps.

## What Was Built & Verified
- **Shared skill:** `monthly-sales-review` (`skill://monthly-sales-review/SKILL.md`, 1556 bytes)
- **Per-company dynamic skill:** `company-playbook` (`skill://company-playbook/SKILL.md`, KV-backed via `SETTINGS_KV` with `cacheScope: "private"`)
- **Admin-only tool:** `update_company_playbook` executed for `asmayaseen9960 Studio` (`org_98e2026e-400`); file size updated from 975 to 1060 bytes and digest updated from `sha256:1aa44eb30...` to `sha256:684defac...`.
- **Quoted data blocks verified:**
  - Sales Targets: `Target $25,000/month, 15% YoY growth`
  - Product Terms: `30-day warranty, free shipping over $50`
  - Sign-Off Steps: `Manager review required for discounts over 10%`
- **Screenshots committed:** `claude.png` (plus `claude01.png`–`claude05.png`) and `chatgpt.png` (plus `chatgpt01.png`–`chatgpt04.png`).

## Project Defence Video
- Link: [ADD YOUR 5-MINUTE PROJECT DEFENCE LINK HERE]

## Reflection
- **What I learned:** How to expose shared and per-company dynamic skills over MCP using `cacheScope: "private"`, quoted untrusted data blocks, and content digests that change whenever a company's playbook is updated.
- **What was hard and how I got past it:** Verifying how different clients handle the Skills extension and resolving deployment details (`BETTER_AUTH_SECRET` handling and keeping tool descriptions clear); validating everything step-by-step in MCP Inspector and ChatGPT confirmed both the skills flow and the safe fallback behavior.
- **What I will learn next on my own:** Per-user state with Durable Objects in Step 11 and writing automated tenant-isolation tests for MCP skills.
## Defence Video
- Link: https://drive.google.com/file/d/1AgHvKWDuLw921rsD1oyyAAJY07sL7yQn/view?usp=sharing

## Defence Video
- Link: https://drive.google.com/file/d/1AgHvKWDuLw921rsD1oyyAAJY07sL7yQn/view?usp=sharing
