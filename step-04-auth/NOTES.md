https://learn-mcp-step-04.asmayaseen.workers.dev/mcp

## Step 04 Notes — Authentication & Organization Multi-Tenancy

- Secured the remote MCP server with OAuth 2.1, Better Auth (@better-auth/mcp, @better-auth/cimd, organization plugin), Cloudflare D1, and org/user-scoped KV isolation (org:{orgId}:user:{userId}:note:{id}).
- Verified end-to-end authentication and cross-client note persistence across both Claude and ChatGPT (
ote_10129e21 created in Claude and retrieved in ChatGPT under the same Stockroom account).

Practice: 1 B, 2 C, 3 D, 4 A, 5 B, 6 C, 7 A, 8 D, 9 C, 10 A, 11 B, 12 D, 13 C, 14 B, 15 A

## Reflection
- **What I learned:** How OAuth 2.1, RFC 8414 discovery metadata, and Better Auth's organization plugin bind every MCP session to a verified user and company in D1.
- **What was hard and how I got past it:** Handling path-aware OAuth discovery endpoints and fast CIMD metadata resolution to eliminate token-exchange latency during client connection.
- **What I will learn next on your own:** How to model relational business data on Neon Postgres in Step 05.

## Defence Video
- Link: https://drive.google.com/file/d/1oiJXaSyG6RAUGWHblEX0S-kBzWdLE19k/view?usp=drive_link

## Defence Video
- Link: https://drive.google.com/file/d/1oiJXaSyG6RAUGWHblEX0S-kBzWdLE19k/view?usp=drive_link
