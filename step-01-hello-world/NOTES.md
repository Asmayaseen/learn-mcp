Live MCP URL: https://learn-mcp-step-01.asmayaseen.workers.dev/mcp

## Step 01 Notes — Minimal Remote MCP Server on Cloudflare

- Built a stateless remote MCP server in TypeScript using createMcpHandler (gents/mcp/server) and @modelcontextprotocol/server on Cloudflare Workers (learn-mcp-step-01).
- Implemented greet and get_time tools, verified concurrency safety with Vitest (@cloudflare/vitest-plugin), and connected the /mcp endpoint to both Claude and ChatGPT.

Practice: 1 B, 2 D, 3 A, 4 C, 5 A, 6 C, 7 B, 8 D, 9 B, 10 C, 11 D, 12 C, 13 A, 14 A, 15 D

## Reflection

- **What I learned:** How a stateless remote MCP server works over Streamable HTTP on Cloudflare Workers, creating a fresh McpServer per request inside createMcpHandler.
- **What was hard and how I got past it:** Understanding the difference between module-level handler creation and per-request server instantiation; testing 20 concurrent calls in Vitest confirmed zero cross-request state leakage.
- **What I will learn next on your own:** How to design richer tool schemas, descriptions, and structured outputs in Step 02.
