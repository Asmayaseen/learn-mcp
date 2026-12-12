https://learn-mcp-step-04.asmayaseen.workers.dev/mcp

## Project Defence
- Video Link: [Yahan apna unlisted video link paste karein]

## Practice Answers
Practice: 1 B, 2 C, 3 D, 4 A, 5 B, 6 C, 7 A, 8 D, 9 C, 10 A, 11 B, 12 D, 13 C, 14 B, 15 A

## Reflection
- Built and deployed a multi-tenant remote MCP server secured with OAuth 2.1, Better Auth, Cloudflare D1, and org/user-scoped KV isolation (`org:{orgId}:user:{userId}:note:{id}`).
- Verified end-to-end authentication and cross-client note persistence across both Claude and ChatGPT (`note_10129e21` created in Claude and retrieved in ChatGPT under the same Stockroom account).
- Handled RFC 8414 path-aware OAuth discovery endpoints and fast CIMD metadata resolution to eliminate token-exchange latency during client connection.
- Next, I will model relational business data and enforce row-level security using Neon Postgres in Step 05.