# Client Handover: Stockroom Inventory (step-21-capstone-mcp-app)

## 1. Discovery Notes (30-min Interview Summary)
- Small distributors and retailers currently track stock and supplier reorders across spreadsheets and WhatsApp messages.
- Pain points: stockouts on fast-moving items, no visibility into open purchase orders, and manual errors during stock counts.
- Goal: Staff and managers want to check stock, draft reorders, and review sales/inventory inside Claude and ChatGPT with zero extra software training.

## 2. One-Page Proposal
- **In Scope:** Multi-tenant remote MCP server on Cloudflare Workers, Better Auth (D1) organization sign-in, Neon Postgres (3NF + RLS) tenant isolation, intent-driven widgets (stock/sales table, reorder form, dashboard chart), security hardening, and cross-client support (Claude & ChatGPT).
- **Out of Scope:** Public e-commerce storefront, barcode hardware drivers, and automated bank payouts.

## 3. Suggested Pricing (Monthly)
- **Price:** $49/month per company (Pro tier).
- **Cost Basis:** Cloudflare Workers + D1 + KV + Queues (~$5–$10/mo base) and Neon Postgres (~$19/mo shared tier), leaving healthy margin while plan limits cap runaway usage.

## 4. Demo Feedback & Five Acceptance Tests
1. **Tenant Isolation:** Staff from Company A cannot see Company B's orders, events, or settings. — **[PASS]**
2. **Dashboard Intent:** Asking for a sales/stock summary renders the interactive KPI + chart widget. — **[PASS]**
3. **Order Form Intent:** Asking to create an order opens the interactive form widget and persists the record in Neon. — **[PASS]**
4. **Plan & Usage Check:** `get_my_plan` displays the active plan, monthly usage count, and remaining quota. — **[PASS]**
5. **Prompt Injection Safety:** Untrusted text in `customerName` (e.g., `ORD-SEC-101`) is treated strictly as data with no action executed. — **[PASS]**

## 5. Client Communication & Delivery Status
- **Note:** Fresh Claude screenshots were also captured and verified alongside ChatGPT for the final capstone submission.
- **Status:** Feedback Received — Follow-up discussion requested
- **Client Feedback (Friday, January 1, 2027):** Client responded positively (*"acha bana hai, boht acha bana hai"*), and requested to discuss the project further.
- **Delivery Sent:** Wednesday, December 30, 2026 at 9:40 PM PKT (via WhatsApp)
- **Context:** Call could not be completed due to an internet issue, so the full project summary, screenshots, and GitHub repository link were sent asynchronously for review.
- **GitHub Repository:** https://github.com/Asmayaseen/learn-mcp

### Delivery Screenshots (WhatsApp — Dec 30, 2026)
- [01 — Dashboard & Intro Message](evals/client-delivery/01-whatsapp-intro-dashboard.png)
- [02 — Project Overview & Claude Demo](evals/client-delivery/02-whatsapp-overview-claude.png)
- [03 — ChatGPT Demo & GitHub Repo](evals/client-delivery/03-whatsapp-chatgpt-repo.png)
- [04 — Feedback Questions & Outro](evals/client-delivery/04-whatsapp-feedback-request.png)
- [05 — Sales Summary Sheet & Events Check](evals/client-delivery/05-whatsapp-sheets-events.png)
- [06 — ChatGPT Order Form & Forced RLS Check](evals/client-delivery/06-whatsapp-chatgpt-order-rls.png)

## 6. Live Deployment & Demo Video
- **Live Worker URL:** https://learn-mcp-step-21.asmayaseen.workers.dev
- **Worker Version ID:** `29e7b986-af41-423b-a03b-b5abf16ec5c2` (deployed Jan 1, 2027; text-response patch active)
- **Live Neon DB (`neondb`):** Migrations `011_inventory.sql` (6 inventory tables) and `012_tenants_and_sales_reports.sql` (`tenants`, `sales_reports`) tracked with Forced RLS (`rowsecurity = true`).
- **Live Eval Record:** `inventory-eval-results.md` — 22/22 prompts PASS (D1 + Neon Forced RLS + HMAC tamper rejection).
- **3-Minute Capstone Demo Video:** https://drive.google.com/file/d/1C3b2alPhZda9E_5Ek3yraz49JVdqh54b/view?usp=sharing (also referenced in `NOTES.md`)
