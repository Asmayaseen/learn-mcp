import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { ensureCompanySeeded, forTenant } from "./db.ts";
import { resolveTenantContext, type TenantContext } from "./tenant.ts";
import {
  isUserStillMember,
  saveTaskRecord,
  type McpTaskRecord,
  type TaskEnv,
} from "./tasks";

export interface SalesReportParams {
  runId: string;
  orgId: string;
  createdByUserId: string;
  reportYear: number;
  months?: number;
  hyperdriveBinding: string;
}

export interface SalesReportEnv extends TaskEnv {
  HYPERDRIVE: Hyperdrive;
  NEON_SHARED_OWNER_URL?: string;
  NEON_ENTERPRISE_OWNER_URL?: string;
}

export class SalesReportWorkflow extends WorkflowEntrypoint<
  SalesReportEnv,
  SalesReportParams
> {
  async run(event: WorkflowEvent<SalesReportParams>, step: WorkflowStep) {
    const {
      runId,
      orgId,
      createdByUserId,
      reportYear,
      months = 12,
    } = event.payload;

    const now = new Date().toISOString();
    const baseTask: McpTaskRecord = {
      taskId: runId,
      orgId,
      createdByUserId,
      status: "working",
      progress: 10,
      message: "Starting sales report workflow...",
      reportYear,
      months,
      createdAt: now,
      updatedAt: now,
    };

    try {
      // Step 1: Initialize task record
      await step.do("init-task-status", async () => {
        await saveTaskRecord(this.env, baseTask);
      });

      // Step 2: If report covers > 12 months, pause for elicitation (input_required)
      if (months > 12) {
        await step.do("mark-input-required", async () => {
          await saveTaskRecord(this.env, {
            ...baseTask,
            status: "input_required",
            progress: 20,
            message: `This report covers ${months} months of orders. Please confirm before running.`,
            elicitation: {
              message: `Confirm generating a ${months}-month sales report for ${reportYear}?`,
              estimatedRows: months * 150,
            },
          });
        });

        const confirmEvent = await step.waitForEvent<{
          confirmed: boolean;
          userId: string;
        }>("wait-for-confirmation", {
          type: "report_confirmation",
          timeout: "7 days",
        });

        const allowedToContinue = await step.do(
          "verify-confirmation-and-membership",
          async () => {
            const stillMember = await isUserStillMember(
              this.env,
              createdByUserId,
              orgId
            );
            if (!stillMember) {
              await saveTaskRecord(this.env, {
                ...baseTask,
                status: "cancelled",
                progress: 0,
                message:
                  "Task cancelled: user is no longer a member of this company.",
              });
              return false;
            }

            if (!confirmEvent.payload?.confirmed) {
              await saveTaskRecord(this.env, {
                ...baseTask,
                status: "cancelled",
                progress: 0,
                message: "User declined to run the large report.",
              });
              return false;
            }

            await saveTaskRecord(this.env, {
              ...baseTask,
              status: "working",
              progress: 40,
              message: "Confirmed by user. Computing sales summary...",
            });
            return true;
          }
        );

        if (!allowedToContinue) {
          return { runId, status: "cancelled" };
        }
      }

      const tenant = await resolveTenantContext(this.env as any, createdByUserId);

      // Step 3: Compute sales summary using exact Step 13 schema (order_date + order_items)
      const summary = await step.do("compute-sales-summary", async () => {
        await saveTaskRecord(this.env, {
          ...baseTask,
          status: "working",
          progress: 60,
          message: "Querying orders and aggregating sales metrics...",
        });

        const startDate = `${reportYear}-01-01`;
        const endDate = `${reportYear}-12-31`;

        return await forTenant(this.env as any, tenant, async (client) => {
          await ensureCompanySeeded(client, tenant.orgId);

          const monthRes = await client.query<{
            month: string;
            orders: number;
            revenue: string;
          }>(
            `SELECT TO_CHAR(o.order_date, 'YYYY-MM') AS month,
                    COUNT(DISTINCT o.order_id)::int AS orders,
                    COALESCE(SUM(oi.unit_price * oi.quantity), 0)::numeric(12,2)::text AS revenue
             FROM orders o
             JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
             WHERE o.org_id = $1 AND o.order_date BETWEEN $2::date AND $3::date
             GROUP BY 1 ORDER BY 1 ASC`,
            [tenant.orgId, startDate, endDate]
          );

          const byMonth = monthRes.rows.map((r) => ({
            month: r.month,
            orders: Number(r.orders),
            revenue: Number(r.revenue),
          }));
          const totalOrders = byMonth.reduce((acc, m) => acc + m.orders, 0);
          const totalRevenue = Number(
            byMonth.reduce((acc, m) => acc + m.revenue, 0).toFixed(2)
          );

          return {
            reportYear,
            months,
            totalOrders,
            totalRevenue,
            monthly: byMonth,
          };
        });
      });

      // Step 4: Save draft report row in sales_reports table
      await step.do("save-draft-report", async () => {
        await saveTaskRecord(this.env, {
          ...baseTask,
          status: "working",
          progress: 85,
          message: "Saving report draft...",
        });

        await forTenant(this.env as any, tenant, async (client) => {
          await client.query(
            `INSERT INTO sales_reports (org_id, run_id, created_by_user_id, report_year, status, summary_json, updated_at)
             VALUES ($1, $2, $3, $4, 'awaiting_approval', $5::jsonb, NOW())
             ON CONFLICT (org_id, run_id)
             DO UPDATE SET status = 'awaiting_approval', summary_json = EXCLUDED.summary_json, updated_at = NOW()`,
            [
              tenant.orgId,
              runId,
              createdByUserId,
              reportYear,
              JSON.stringify(summary),
            ]
          );
        });
      });

      // Step 5: Mark task completed with saved result
      await step.do("complete-task", async () => {
        await saveTaskRecord(this.env, {
          ...baseTask,
          status: "completed",
          progress: 100,
          message: "Sales report generated and saved.",
          result: summary,
        });
      });

      // Optional: Wait for manager approval event (Step 13 compatibility)
      const approvalEvent = await step.waitForEvent<{
        approved: boolean;
        approverUserId: string;
        note?: string;
      }>("wait-for-approval", {
        type: "report_approval",
        timeout: "7 days",
      });

      await step.do("publish-or-refuse-report", async () => {
        const rawPayload = ((approvalEvent as any)?.payload ?? approvalEvent) as Record<string, any>;
        const isApproved =
          rawPayload?.approved === true ||
          rawPayload?.decision === "approve" ||
          rawPayload?.decision === "approved";
        const finalStatus = isApproved ? "published" : "rejected";
        await forTenant(this.env as any, tenant, async (client) => {
          await client.query(
            `UPDATE sales_reports
             SET status = $3, approved_by_user_id = $4, decision_reason = $5, updated_at = NOW()
             WHERE org_id = $1 AND run_id = $2`,
            [
              tenant.orgId,
              runId,
              finalStatus,
              rawPayload?.approverUserId ?? null,
              rawPayload?.note ?? null,
            ]
          );
        });
      });

      return { runId, status: "completed", summary };
    } catch (err: any) {
      await saveTaskRecord(this.env, {
        ...baseTask,
        status: "failed",
        progress: 0,
        message: `Error: ${err?.message ?? String(err)}`,
      });
      throw err;
    }
  }
}

export type _UnusedTenant = TenantContext;
