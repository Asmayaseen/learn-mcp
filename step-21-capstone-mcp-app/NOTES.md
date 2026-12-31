# Step 21: Capstone - Stockroom Inventory (step-21-capstone-mcp-app)

- **Live URL:** https://learn-mcp-step-21.asmayaseen.workers.dev
- **MCP Endpoint:** https://learn-mcp-step-21.asmayaseen.workers.dev/mcp
- **Current Version ID:** cbd28fb3-2a1e-4dae-9062-2f8b2170a6e7

## Architecture
`mermaid
flowchart LR
  Client[Claude / ChatGPT] -->|OAuth + HTTPS /mcp| Worker[Cloudflare Worker: learn-mcp-step-21]
  Worker --> Auth[Better Auth + D1]
  Worker --> KV[Workers KV: Settings & Usage]
  Worker --> DO[Durable Object: UserState]
  Worker --> Q[Queues: order-imports + DLQ]
  Worker --> WF[Workflow: generate_sales_report]
  Worker --> DB[Neon Postgres 3NF + RLS]
`",
  ",
  
- **Consistent per-user state (Durable Objects):** Needed for multi-turn drafts and per-user consistency where Workers KV could be stale. Cost: included in Workers Paid baseline for small volumes.
- **Background work (Queues):** Needed for bulk imports without blocking MCP tool timeouts. Cost: minimal per-million-operations usage.
- **Multi-step job with waiting (Workflows):** Needed for durable sales/stock report generation with retries.
- **Usage tracking & plan check (get_my_plan):** Needed to enforce per-company limits and expose remaining quota transparently.
- **Left out:** Company SSO (not requested by small distributors), Dedicated enterprise DB (shared RLS tables suffice for MVP), Public directory listing (deployed as custom connector first).

## 3-Minute Demo Script
1. Show learn-mcp-step-21 connected in Claude and ChatGPT (32 tools loaded).
2. Run get_my_plan to show company tenant, plan, and live shared usage counter.
3. Run get_sales_summary to show the intent-driven KPI + chart widget.
4. Run open_order_form to show the interactive form widget creating a live record.
5. Run list_recent_events to show tenant-scoped events and safe handling of untrusted text.

## Demo Video & Project Defence Links
- **Demo Video (<= 3 min):** (add link here)
- **Project Defence (<= 10 min):** (add link here)

## Required Reading (Outcome as a Service)
After reading *Sell the work, not the software*, the first service I would sell is an **Automated Monthly Inventory & Reorder Review** for small distributors and retailers in Karachi, priced per completed review cycle (e.g.,  per approved reorder plan) rather than charging a flat fee just for software access.

## Reflection
- What I learned: A strong capstone chooses the simplest architecture that solves the client's real problem and keeps tenant isolation enforced on the server at every layer.
- What was hard and how I got past it: Managing clean step-to-step renames, tool schema caching across Claude and ChatGPT, and consistent verification docs required automated scripts and explicit re-connection checks.
- What I will learn next: Preparing for the PCDV-F / CCDV-F exams in Step 22 and applying this MCP architecture to my own e-commerce brand.

## Defence Video
- Link: https://drive.google.com/file/d/1C3b2alPhZda9E_5Ek3yraz49JVdqh54b/view?usp=sharing

## Defence Video
- Link: https://drive.google.com/file/d/1C3b2alPhZda9E_5Ek3yraz49JVdqh54b/view?usp=sharing
