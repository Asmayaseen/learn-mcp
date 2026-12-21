# Distribution & Directory Submission - learn-mcp-step-21

## 1. Pricing Plans (Server-Enforced)
| Plan | Price | Monthly Tool Limit | Report Runs |
| :--- | :--- | :--- | :--- |
| Free | /mo | 100 calls | 2/mo |
| Pro | /mo | 2,500 calls | 25/mo |
| Team | /mo | 10,000 calls | 100/mo |

## 2. Billing Safety Rules
- Plan and usage checks run on the server on every tool call via Durable Object (org:<orgId>).
- Checkout happens outside the chat via Stripe Checkout (URL-mode elicitation / link fallback); no card details pass through the chat.
- Stripe webhooks verify raw-body signatures and process each event ID idempotently.
- ChatGPT listing mode drops upgrade/checkout links to comply with OpenAI plugin guidelines (section 5.1) while keeping usage limits enforced.

## 3. Directory Checklist (Claude & ChatGPT)
- [x] Remote HTTPS MCP endpoint (/mcp) deployed on Cloudflare Workers
- [x] OAuth sign-in required with per-company tenant isolation
- [x] Interactive widgets verified in Claude & ChatGPT (get_sales_summary, open_order_form)
- [ ] Privacy Policy URL (draft below)
- [ ] Terms of Service URL (draft below)
- [ ] Reviewer test account credentials (provide outside git before submission)
- [ ] Directory screenshots (claude.png, chatgpt.png)

## 4. Privacy Policy (Draft)
This MCP server processes only the authenticated company's sales, order, and event data in Neon PostgreSQL and Cloudflare Workers. Data is strictly isolated per tenant and is never shared across organizations. Payment processing is handled directly by Stripe; no card details are stored by this server.

## 5. Terms of Service (Draft)
Usage is subject to the company's active plan limits enforced server-side. Subscriptions are billed through Stripe and may be cancelled at any time via Stripe's customer portal.
