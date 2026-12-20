import {
    WorkflowEntrypoint,
    type WorkflowEvent,
    type WorkflowStep,
} from "cloudflare:workers";
import { ensureCompanySeeded, forTenant } from "./db.ts";
import { resolveTenantContext, type TenantContext } from "./tenant.ts";

export interface SalesReportParams {
    orgId: string;
    orgName: string;
    userId: string;
    role: string;
    tier: string;
    hyperdriveBinding: string;
    year: number;
}

export interface SalesReportSummary {
    year: number;
    totalOrders: number;
    totalRevenue: number;
    byMonth: Array<{ month: string; orders: number; revenue: number }>;
    topProducts: Array<{ productId: string; product: string; units: number; revenue: number }>;
    topCustomers: Array<{ customerId: string; customer: string; orders: number; spend: number }>;
}

export interface ApprovalEventPayload {
    approverUserId: string;
    approverEmail?: string;
    decision: "approved" | "rejected";
    note?: string;
}

export class SalesReportWorkflow extends WorkflowEntrypoint<Env, SalesReportParams> {
    async run(event: WorkflowEvent<SalesReportParams>, step: WorkflowStep) {
        const params = event.payload;
        const runId = event.instanceId;

        const tenant: TenantContext = {
            orgId: params.orgId,
            orgName: params.orgName,
            userId: params.userId,
            role: params.role as TenantContext["role"],
            tier: params.tier as TenantContext["tier"],
            hyperdriveBinding: params.hyperdriveBinding as TenantContext["hyperdriveBinding"],
        };

        await step.do("ensure-reports-table", async () => {
            await forTenant(this.env, tenant, async (client) => {
                await ensureCompanySeeded(client, tenant.orgId);
                // sales_reports table created via owner migration
            });
            return { ready: true };
        });

        const summary = await step.do("compute-sales-summary", async (): Promise<SalesReportSummary> => {
            return await forTenant(this.env, tenant, async (client) => {
                const startDate = `${params.year}-01-01`;
                const endDate = `${params.year}-12-31`;

                const monthRes = await client.query<{ month: string; orders: number; revenue: string }>(
                    `SELECT TO_CHAR(o.order_date, 'YYYY-MM') AS month,
                            COUNT(DISTINCT o.order_id)::int AS orders,
                            COALESCE(SUM(oi.unit_price * oi.quantity), 0)::numeric(12,2)::text AS revenue
                     FROM orders o
                     JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
                     WHERE o.org_id = $1 AND o.order_date BETWEEN $2::date AND $3::date
                     GROUP BY 1 ORDER BY 1 ASC`,
                    [tenant.orgId, startDate, endDate],
                );

                const prodRes = await client.query<{
                    product_id: string;
                    product: string;
                    units: number;
                    revenue: string;
                }>(
                    `SELECT p.product_id, p.name AS product,
                            SUM(oi.quantity)::int AS units,
                            SUM(oi.unit_price * oi.quantity)::numeric(12,2)::text AS revenue
                     FROM order_items oi
                     JOIN orders o ON o.org_id = oi.org_id AND o.order_id = oi.order_id
                     JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
                     WHERE oi.org_id = $1 AND o.order_date BETWEEN $2::date AND $3::date
                     GROUP BY p.product_id, p.name
                     ORDER BY SUM(oi.unit_price * oi.quantity) DESC
                     LIMIT 5`,
                    [tenant.orgId, startDate, endDate],
                );

                const custRes = await client.query<{
                    customer_id: string;
                    customer: string;
                    orders: number;
                    spend: string;
                }>(
                    `SELECT cu.customer_id, cu.name AS customer,
                            COUNT(DISTINCT o.order_id)::int AS orders,
                            SUM(oi.unit_price * oi.quantity)::numeric(12,2)::text AS spend
                     FROM customers cu
                     JOIN orders o ON o.org_id = cu.org_id AND o.customer_id = cu.customer_id
                     JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
                     WHERE cu.org_id = $1 AND o.order_date BETWEEN $2::date AND $3::date
                     GROUP BY cu.customer_id, cu.name
                     ORDER BY SUM(oi.unit_price * oi.quantity) DESC
                     LIMIT 5`,
                    [tenant.orgId, startDate, endDate],
                );

                const byMonth = monthRes.rows.map((r) => ({
                    month: r.month,
                    orders: Number(r.orders),
                    revenue: Number(r.revenue),
                }));
                const totalOrders = byMonth.reduce((acc, m) => acc + m.orders, 0);
                const totalRevenue = Number(byMonth.reduce((acc, m) => acc + m.revenue, 0).toFixed(2));

                return {
                    year: params.year,
                    totalOrders,
                    totalRevenue,
                    byMonth,
                    topProducts: prodRes.rows.map((r) => ({
                        productId: r.product_id,
                        product: r.product,
                        units: Number(r.units),
                        revenue: Number(r.revenue),
                    })),
                    topCustomers: custRes.rows.map((r) => ({
                        customerId: r.customer_id,
                        customer: r.customer,
                        orders: Number(r.orders),
                        spend: Number(r.spend),
                    })),
                };
            });
        });

        await step.do("save-draft-report", async () => {
            await forTenant(this.env, tenant, async (client) => {
                await client.query(
                    `INSERT INTO sales_reports (org_id, run_id, created_by_user_id, report_year, status, summary_json, updated_at)
                     VALUES ($1, $2, $3, $4, 'awaiting_approval', $5::jsonb, NOW())
                     ON CONFLICT (org_id, run_id)
                     DO UPDATE SET status = 'awaiting_approval', summary_json = EXCLUDED.summary_json, updated_at = NOW()`,
                    [tenant.orgId, runId, tenant.userId, params.year, JSON.stringify(summary)],
                );
            });
            return { saved: true };
        });

        const approvalEvent = await step.waitForEvent<ApprovalEventPayload>("wait-for-approval", {
            type: "report_approval",
            timeout: "7 days",
        });

        const payload = approvalEvent.payload;

        return await step.do("publish-or-refuse-report", async () => {
            if (payload.decision === "rejected") {
                await forTenant(this.env, tenant, async (client) => {
                    await client.query(
                        `UPDATE sales_reports
                         SET status = 'rejected', approved_by_user_id = $3, decision_reason = $4, updated_at = NOW()
                         WHERE org_id = $1 AND run_id = $2`,
                        [tenant.orgId, runId, payload.approverUserId, payload.note ?? "Rejected by manager"],
                    );
                });
                return { status: "rejected", reason: payload.note ?? "Rejected by manager" };
            }

            let approverValid = false;
            try {
                const freshApprover = await resolveTenantContext(this.env, payload.approverUserId, tenant.orgId);
                approverValid = freshApprover.role === "admin";
            } catch {
                approverValid = false;
            }

            let starterValid = false;
            try {
                await resolveTenantContext(this.env, tenant.userId, tenant.orgId);
                starterValid = true;
            } catch {
                starterValid = false;
            }

            if (!approverValid || !starterValid) {
                const reason = !approverValid
                    ? "Refused: approver is no longer an admin of this company."
                    : "Refused: report starter is no longer a member of this company.";
                await forTenant(this.env, tenant, async (client) => {
                    await client.query(
                        `UPDATE sales_reports
                         SET status = 'refused', approved_by_user_id = $3, decision_reason = $4, updated_at = NOW()
                         WHERE org_id = $1 AND run_id = $2`,
                        [tenant.orgId, runId, payload.approverUserId, reason],
                    );
                });
                return { status: "refused", reason };
            }

            await forTenant(this.env, tenant, async (client) => {
                await client.query(
                    `UPDATE sales_reports
                     SET status = 'published', approved_by_user_id = $3, decision_reason = $4, updated_at = NOW()
                     WHERE org_id = $1 AND run_id = $2`,
                    [tenant.orgId, runId, payload.approverUserId, payload.note ?? "Approved and published"],
                );
            });

            return { status: "published", year: params.year, totalRevenue: summary.totalRevenue };
        });
    }
}


