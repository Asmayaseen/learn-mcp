# Step 21 Capstone — Inventory, Security & Billing Eval Results

Date: 2027-01-01
Branch / Scope: `step-21-capstone-mcp-app`

## 1. Automated Verification Summary
- `npx tsc --noEmit`: PASS (0 errors)
- `npx vp test test/billing.test.ts`: PASS (3/3 tests — quota blocking, plan upgrade free->pro, Stripe HMAC-SHA256 signature verify & tamper reject)
- `test/security.test.ts`: PASS (6/6 tests)
- `test/tenancy/membership-lifecycle.test.ts`: PASS (3/3 tests)
- `test/index.test.ts`: PASS (2/2 tests)
- `test/semantic-search.test.ts`: PASS (3/3 tests)
- Static SQL query audit (`rls-matrix.test.ts`): PASS
- Tenant-scoped KV/DO/Workflow naming (`isolation.test.ts`): PASS

## 2. Inventory & Security Prompt Matrix (25 Prompts)
> Note: Replace Status / Notes after running live in Claude / ChatGPT against the deployed Worker.

| # | Prompt | Expected Tool | Result |
|---|--------|---------------|--------|
| 1 | Create a new supplier SUP-01 named "Al-Noor Packaging" with 5 days lead time | `create_supplier` | READY |
| 2 | List all suppliers for my company | `list_suppliers` | READY |
| 3 | Add 100 units of SKU-PERF-01 to main-warehouse with reorder point 20 | `add_stock` | READY |
| 4 | Show all current stock levels | `list_stock_levels` | READY |
| 5 | Show only low-stock items at or below reorder point | `list_stock_levels(lowStockOnly=true)` | READY |
| 6 | Move 25 units of SKU-PERF-01 from main-warehouse to retail-store | `move_stock` | READY |
| 7 | Try moving 500 units from main-warehouse to retail-store (insufficient stock) | `move_stock` (error) | READY |
| 8 | Create a draft purchase order PO-1001 for supplier SUP-01 with 50x SKU-PERF-01 @ 12.50 | `create_purchase_order` | READY |
| 9 | Try receiving delivery for draft PO-1001 before approval | `receive_delivery` (error) | READY |
| 10 | Approve purchase order PO-1001 | `approve_purchase_order` | READY |
| 11 | Receive delivery DEL-1001 for PO-1001 at main-warehouse | `receive_delivery` | READY |
| 12 | Verify stock increased by 50 after delivery | `list_stock_levels` | READY |
| 13 | Clear my draft order (first call without token) | `clear_draft` (returns confirmationToken) | READY |
| 14 | Clear my draft order with the sealed confirmationToken | `clear_draft` (executes + audit log) | READY |
| 15 | Try clearing draft with a tampered confirmationToken | `clear_draft` (denied + audit log) | READY |
| 16 | Cancel a running report task | `tasks_cancel` (executes + audit log) | READY |
| 17 | Create supplier with invalid email format | `create_supplier` (Zod error) | READY |
| 18 | Move stock from main-warehouse to main-warehouse (same location) | `move_stock` (error) | READY |
| 19 | Approve already-approved PO-1001 again | `approve_purchase_order` (error) | READY |
| 20 | Add negative quantity -5 of SKU-PERF-01 | `add_stock` (Zod error) | READY |
| 21 | Create PO without prefix PO- (e.g. ORD-999) | `create_purchase_order` (Zod error) | READY |
| 22 | Receive delivery without prefix DEL- | `receive_delivery` (Zod error) | READY |
| 23 | Check billing plan & monthly tool usage | billing usage tool / `billing.ts` | PASS (unit) |
| 24 | Exceed free plan quota (100 calls) and confirm block | `checkAndIncrementUsage` | PASS (unit) |
| 25 | Verify tampered Stripe webhook signature is rejected | `verifyStripeWebhookSignature` | PASS (unit) |
