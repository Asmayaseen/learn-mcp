# Step 03 — Resources and Prompts

## Live Server URL
https://learn-mcp-step-03.asmayaseen.workers.dev/mcp

## What Was Added
1. **Dynamic Note Resources (note://{id}):**
   - Registered a ResourceTemplate("note://{id}", { list }) backed by Cloudflare KV (env.NOTES).
   - resources/list returns every saved customer note with its note://{id} URI, account/category title, short preview, and text/plain MIME type.
   - resources/read resolves note://{id} from KV and returns the full formatted note metadata and body.
2. **Resource List-Changed Notifications (notifications/resources/list_changed):**
   - create_note and delete_note trigger server.sendResourceListChanged() whenever a note is added or deleted so connected MCP clients know to refresh their resource list.
3. **Reusable Prompt Template (summarize_notes):**
   - Registered summarize_notes with an optional tag argument (pricing, follow-up, order, general).
   - Returns structured user message instructions telling the model to inspect any attached note:// resources and call list_notes (filtered by category if tag is provided) to produce an account-by-account summary with action items.

## Client Support Comparison (Claude Desktop vs. ChatGPT)

| MCP Feature | Claude Desktop | ChatGPT (Custom MCP Connector) | Notes |
| :--- | :--- | :--- | :--- |
| **Tools (list_notes, get_note, create_note, delete_note)** | Supported | Supported | Both clients discover and execute all 4 KV-backed tools cleanly. |
| **Prompts (summarize_notes / prompts/list & prompts/get)** | Supported (visible in + -> Plugins menu) | Not exposed in UI prompt picker | Claude surfaces Summarize Account Notes directly in the menu; ChatGPT custom connectors only expose tools in the UI. |
| **Resources (note://{id} / resources/list & resources/read)** | Protocol supported (verified via Vitest), though remote connector UI only exposes tools/prompts in the attachment menu | Not exposed in UI attachment menu | Verified end-to-end via MCP JSON-RPC integration tests (resources/list and resources/read). |
| **List-Changed Notifications (sendResourceListChanged)** | Emitted safely on create_note and delete_note | Emitted safely on create_note and delete_note | Wrapped cleanly so stateless HTTP requests succeed even without an open SSE notification stream. |

## Skills vs. Prompts
- **MCP Prompts (prompts/list, prompts/get):** Server-defined, parameterized message templates owned by the MCP server. They stay close to the data source and give users one-click workflows (like summarize_notes with an optional tag filter) that automatically tell the model how to combine that server's tools and resources.
- **Agent Skills (SKILL.md):** Client-side procedural instruction bundles (often with scripts, references, and workflows) loaded by the AI agent across any project or multiple MCP servers. Use an MCP Prompt when a specific server wants to offer standardized queries or summaries over its own resources/tools; use a Skill when teaching the agent a broader multi-step methodology, coding standard, or cross-tool workflow.

## Reflection
Adding note://{id} resources and the summarize_notes prompt showed how MCP separates passive context (resources) and reusable entry-point templates (prompts) from state-changing actions (tools). Testing across both Claude Desktop and ChatGPT also highlighted how real-world MCP clients vary in UI support—tools work everywhere, whereas prompts and resource pickers depend on each client's connector interface.
