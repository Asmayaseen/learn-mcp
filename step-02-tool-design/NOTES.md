# Step 02: Designing Good Tools

**Live MCP Server URL:** `https://learn-mcp-step-02.asmayaseen.workers.dev/mcp`

## What Was Built
- Stateless MCP server on Cloudflare Workers backed by Workers KV (`NOTES` binding) so notes persist across separate HTTP requests and across both Claude and ChatGPT clients.
- Four focused, single-purpose tools (`list_notes`, `get_note`, `create_note`, `delete_note`) with clear "Use this when..." descriptions, strict Zod input validation, `structuredContent` matching `outputSchema`, actionable `{ isError: true }` responses, and safety annotations (`readOnlyHint` and `destructiveHint`).
- Side-by-side comparison against a deliberately overloaded/vague tool in `src/bad-tool-example.ts` and `TOOL_DESIGN_COMPARISON.md`.

## Reflection
- **What I learned:** I learned how tool names, clear descriptions, tight Zod schemas, structured outputs, and safety annotations (`readOnlyHint` and `destructiveHint`) directly guide both Claude and ChatGPT to pick the right tool and ask confirmation before destructive actions, as well as why stateless Cloudflare Workers require Workers KV instead of in-memory storage.
- **What was hardest and how I fixed it:** Configuring the `cf` CLI `v1.1.0` KV binding syntax (`env: { NOTES: bindings.kv(...) }` in `cloudflare.config.ts`) and passing a factory function `() => createServer(env)` to `createMcpHandler` caused initial TypeScript errors, which I resolved by inspecting `@cloudflare/config` types and running `npm run typecheck`.
- **What I want to explore next:** Adding OAuth/token authentication and connecting external APIs or databases to MCP tools.