import { handleTasksGet, handleTasksCancel, handleTasksUpdate } from "./tasks";
import {
  createEventId,
  listRecentEvents,
  recordEvent,
  validateWebhookUrl,
  checkAndEmitSalesThreshold,
  type EventType,
  type EventSubscription,
} from "./events";

import {
  createStockroomSkillsExtension,
  type CompanyPlaybookData,
} from "./skills";
import { UserState } from "./user-state.ts";
import {
    enqueueBulkImport,
    getImportStatus,
    handleOrderImportDlq,
    handleOrderImportQueue,
    type ImportEnv,
    type OrderImportMessage,
} from "./imports.ts";
export { UserState };
import {
  sealConfirmationState,
  verifyConfirmationState,
  emitAuditLog,
} from "./security";
import {
  CreateSupplierSchema,
  AddStockSchema,
  MoveStockSchema,
  CreatePurchaseOrderSchema,
  ApprovePurchaseOrderSchema,
  ReceiveDeliverySchema,
  createSupplier,
  listSuppliers,
  listStockLevels,
  addStock,
  moveStock,
  createPurchaseOrder,
  approvePurchaseOrder,
  receiveDelivery,
} from "./inventory";


import { SalesReportWorkflow } from "./sales-report-workflow.ts";
export { SalesReportWorkflow };
import { requireMcpAuth } from "@better-auth/mcp";
import { McpServer } from "@modelcontextprotocol/server";
import {
    RESOURCE_MIME_TYPE,
    registerAppResource,
    registerAppTool,
} from "@modelcontextprotocol/ext-apps/server";
import { ORDER_FORM_HTML, ORDERS_TABLE_HTML, SALES_CHART_HTML } from "./generated-widgets.ts";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { createAuth, resolveBaseUrl, resolveMcpResourceUrl } from "./auth.ts";
import { ensureCompanySeeded, forTenant, lookupTenantRegistry } from "./db.ts";
import {
	POLICY_SIMILARITY_THRESHOLD,
	PRODUCT_SIMILARITY_THRESHOLD,
	embedOne,
	embedTexts,
	splitPolicyIntoPassages,
	toPgVectorLiteral,
} from "./embeddings.ts";
import {
	renderAcceptInvitePage,
	renderConsentPage,
	renderLoginPage,
	type CompanyOption,
	type PendingInvite,
} from "./pages.ts";
import {
	assertAdminRole,
	getCompanySettings,
	resolveTenantContext,
	tenantObjectName,
	updateCompanySettings,
	type TenantContext,
} from "./tenant.ts";

const QuestionEnum = z.enum([
	"monthly_revenue",
	"top_products",
	"best_customers",
	"revenue_by_category",
	"revenue_by_city",
	"average_order_value",
	"order_count_by_customer",
	"recent_orders",
	"price_drift_check",
	"total_sales_summary",
]);

const QUERIES: Record<z.infer<typeof QuestionEnum>, { label: string; sql: string }> = {
	monthly_revenue: {
		label: "Monthly Revenue (3NF Normalized)",
		sql: `SELECT TO_CHAR(o.order_date, 'YYYY-MM') AS month,
                     COUNT(DISTINCT o.order_id)::int AS orders,
                     SUM(oi.unit_price * oi.quantity)::numeric(12,2) AS revenue
              FROM orders o
              JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
              WHERE o.org_id = $1
              GROUP BY 1 ORDER BY 1`,
	},
	top_products: {
		label: "Top Products by Revenue",
		sql: `SELECT p.product_id, p.name AS product, c.name AS category,
                     SUM(oi.quantity)::int AS units_sold,
                     SUM(oi.unit_price * oi.quantity)::numeric(12,2) AS revenue
              FROM order_items oi
              JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
              JOIN categories c ON c.org_id = p.org_id AND c.category_id = p.category_id
              WHERE oi.org_id = $1
              GROUP BY p.product_id, p.name, c.name
              ORDER BY revenue DESC`,
	},
	best_customers: {
		label: "Best Customers by Total Spend",
		sql: `SELECT cu.customer_id, cu.name AS customer, cu.city,
                     COUNT(DISTINCT o.order_id)::int AS order_count,
                     SUM(oi.unit_price * oi.quantity)::numeric(12,2) AS total_spend
              FROM customers cu
              JOIN orders o ON o.org_id = cu.org_id AND o.customer_id = cu.customer_id
              JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
              WHERE cu.org_id = $1
              GROUP BY cu.customer_id, cu.name, cu.city
              ORDER BY total_spend DESC`,
	},
	revenue_by_category: {
		label: "Revenue by Category",
		sql: `SELECT c.name AS category,
                     SUM(oi.quantity)::int AS units_sold,
                     SUM(oi.unit_price * oi.quantity)::numeric(12,2) AS revenue
              FROM order_items oi
              JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
              JOIN categories c ON c.org_id = p.org_id AND c.category_id = p.category_id
              WHERE oi.org_id = $1
              GROUP BY c.name ORDER BY revenue DESC`,
	},
	revenue_by_city: {
		label: "Revenue by Customer City",
		sql: `SELECT cu.city,
                     COUNT(DISTINCT cu.customer_id)::int AS customers,
                     SUM(oi.unit_price * oi.quantity)::numeric(12,2) AS revenue
              FROM customers cu
              JOIN orders o ON o.org_id = cu.org_id AND o.customer_id = cu.customer_id
              JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
              WHERE cu.org_id = $1
              GROUP BY cu.city ORDER BY revenue DESC`,
	},
	average_order_value: {
		label: "Average Order Value (AOV)",
		sql: `WITH order_totals AS (
                SELECT o.order_id, SUM(oi.unit_price * oi.quantity) AS total
                FROM orders o
                JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
                WHERE o.org_id = $1
                GROUP BY o.order_id
              )
              SELECT COUNT(*)::int AS total_orders,
                     ROUND(AVG(total), 2)::numeric(12,2) AS avg_order_value,
                     SUM(total)::numeric(12,2) AS gross_revenue
              FROM order_totals`,
	},
	order_count_by_customer: {
		label: "Order Count per Customer",
		sql: `SELECT cu.customer_id, cu.name, cu.city, COUNT(o.order_id)::int AS orders
              FROM customers cu
              LEFT JOIN orders o ON o.org_id = cu.org_id AND o.customer_id = cu.customer_id
              WHERE cu.org_id = $1
              GROUP BY cu.customer_id, cu.name, cu.city
              ORDER BY orders DESC, cu.name ASC`,
	},
	recent_orders: {
		label: "Recent Orders",
		sql: `SELECT o.order_id, o.order_date::text AS order_date, cu.name AS customer,
                     SUM(oi.unit_price * oi.quantity)::numeric(12,2) AS order_total
              FROM orders o
              JOIN customers cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
              JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
              WHERE o.org_id = $1
              GROUP BY o.order_id, o.order_date, cu.name
              ORDER BY o.order_date DESC LIMIT 10`,
	},
	price_drift_check: {
		label: "Historical Sale Price vs Current Catalog Price",
		sql: `SELECT oi.order_id, p.name AS product,
                     oi.unit_price AS sold_unit_price,
                     p.catalog_price AS current_catalog_price,
                     (p.catalog_price - oi.unit_price)::numeric(10,2) AS price_diff
              FROM order_items oi
              JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
              WHERE oi.org_id = $1
              ORDER BY oi.order_id, p.product_id`,
	},
	total_sales_summary: {
		label: "Overall Sales Summary",
		sql: `SELECT COUNT(DISTINCT o.order_id)::int AS orders,
                     COUNT(DISTINCT o.customer_id)::int AS active_customers,
                     SUM(oi.quantity)::int AS total_units,
                     SUM(oi.unit_price * oi.quantity)::numeric(12,2) AS total_revenue
              FROM orders o
              JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
              WHERE o.org_id = $1`,
	},
};

function encodeCursor(orderDate: string, orderId: string): string {
	return btoa(JSON.stringify({ orderDate, orderId }));
}

function decodeCursor(cursor?: string): { orderDate: string; orderId: string } | null {
	if (!cursor) return null;
	try {
		const parsed = JSON.parse(atob(cursor));
		if (typeof parsed.orderDate === "string" && typeof parsed.orderId === "string") {
			return parsed;
		}
		return null;
	} catch {
		return null;
	}
}

async function listUserCompanies(env: Env, userId: string): Promise<CompanyOption[]> {
	const res = await env.AUTH_DB.prepare(
		`SELECT m.organizationId AS orgId, o.name AS orgName, m.role AS role
         FROM member m
         JOIN organization o ON o.id = m.organizationId
         WHERE m.userId = ?1
         ORDER BY m.createdAt ASC`,
	)
		.bind(userId)
		.all<CompanyOption>();
	return res.results ?? [];
}

function getUserStateStub(env: Env, caller: TenantContext): DurableObjectStub<UserState> {
    const name = tenantObjectName(caller, "user", caller.userId);
    const id = env.USER_STATE.idFromName(name);
    return env.USER_STATE.get(id) as DurableObjectStub<UserState>;
}

async function enforceWriteRateLimit(env: Env, caller: TenantContext) {
    const stub = getUserStateStub(env, caller);
    const rl = await stub.checkRateLimit();
    if (!rl.allowed) {
        return {
            isError: true as const,
            content: [
                {
                    type: "text" as const,
                    text: `Rate limit exceeded: you have reached the maximum of ${rl.limit} write-tool calls per minute for your user account. Please wait ${rl.retryAfterSeconds} second(s) and try again after ${rl.resetAt}. Do not retry immediately.`,
                },
            ],
        };
    }
    return null;
}
function createServer(env: Env, caller: TenantContext, baseURL: string): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-21",
		version: "1.0.0",
	});

  const skillsExt = createStockroomSkillsExtension({
    getOrgId: () => caller.orgId,
    loadPlaybook: async (orgId: string): Promise<CompanyPlaybookData | null> => {
      const raw = await env.SETTINGS_KV.get(`playbook:${orgId}`);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as CompanyPlaybookData;
      } catch {
        return null;
      }
    },
  });
  skillsExt.attach(server);

  server.registerTool(
    "update_company_playbook",
    {
      title: "Update Company Playbook",
      description:
        "Update the active company's playbook data (salesTargets, productTerms, signOffSteps). Requires admin role. Values are stored as plain data with strict length limits and rendered as quoted reference data in the company-playbook skill.",
      inputSchema: {
        salesTargets: z.string().max(1000).optional(),
        productTerms: z.string().max(1000).optional(),
        signOffSteps: z.string().max(1000).optional(),
      },
    },
    async ({ salesTargets, productTerms, signOffSteps }) => {
      const freshCaller = await resolveTenantContext(
        env,
        caller.userId,
        caller.orgId,
        (orgId) => lookupTenantRegistry(env, orgId)
      );
      assertAdminRole(freshCaller, "update company playbook");

      const key = `playbook:${freshCaller.orgId}`;
      const existingRaw = await env.SETTINGS_KV.get(key);
      let existing: CompanyPlaybookData = {
        salesTargets: "",
        productTerms: "",
        signOffSteps: "",
      };
      if (existingRaw) {
        try {
          existing = JSON.parse(existingRaw) as CompanyPlaybookData;
        } catch {
          // ignore malformed legacy entry
        }
      }

      const updated: CompanyPlaybookData = {
        salesTargets: salesTargets ?? existing.salesTargets,
        productTerms: productTerms ?? existing.productTerms,
        signOffSteps: signOffSteps ?? existing.signOffSteps,
        updatedAt: new Date().toISOString(),
      };

      await env.SETTINGS_KV.put(key, JSON.stringify(updated));

      return {
        content: [
          {
            type: "text",
            text: `Updated company playbook for ${freshCaller.orgName} (${freshCaller.orgId}) at ${updated.updatedAt}.`,
          },
        ],
        structuredContent: {
          orgId: freshCaller.orgId,
          updatedAt: updated.updatedAt,
          salesTargets: updated.salesTargets,
          productTerms: updated.productTerms,
          signOffSteps: updated.signOffSteps,
        },
      };
    }
  );

	server.registerTool(
		"list_my_companies",
		{
			title: "List My Companies",
			description:
				"List all companies the signed-in user belongs to, showing which company is active on this MCP connection. To switch companies, disconnect and reconnect OAuth selecting another company.",
			inputSchema: z.object({}),
			annotations: {
				title: "List My Companies",
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async () => {
			const companies = await listUserCompanies(env, caller.userId);
			const enriched = companies.map((c) => ({
				...c,
				active: c.orgId === caller.orgId,
			}));

			const lines = [
				`Active Company on this token: ${caller.orgName} (${caller.orgId}) | Role: ${caller.role} | Tier: ${caller.tier}`,
				`Your Company Memberships:`,
				...enriched.map(
					(c) =>
						`- ${c.orgName} (${c.orgId})  |  role: ${c.role}${c.active ? " [ACTIVE]" : ""}`,
				),
				`Note: Tokens are bound to one company at OAuth connect time. Reconnect to switch companies.`,
			];

			return {
				content: [{ type: "text", text: lines.join("\n") }],
				structuredContent: {
					activeOrgId: caller.orgId,
					tier: caller.tier,
					companies: enriched,
				},
			};
		},
	);

	server.registerTool(
		"invite_member",
		{
			title: "Invite Company Member (Admin Only)",
			description:
				"Invite a colleague by email to join the active company. No outbound email is sent; share the /accept-invite URL so the invitee can sign in with that exact email and accept.",
			inputSchema: z.object({
				email: z.string().email("Must be a valid email address"),
				role: z.enum(["member", "admin"]).default("member"),
			}),
			annotations: {
				title: "Invite Company Member (Admin Only)",
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: false,
			},
		},
		async ({ email, role }) => {
			// Re-verify live membership and role directly from D1 before acting
			const freshCaller = await resolveTenantContext(env, caller.userId, caller.orgId);
			assertAdminRole(freshCaller, "invite company members");

			const normalizedEmail = email.trim().toLowerCase();
			const inviteId = `inv_${crypto.randomUUID().slice(0, 12)}`;
			const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

			await env.AUTH_DB.prepare(
				`INSERT INTO invitation (id, organizationId, email, role, status, expiresAt, inviterId)
                 VALUES (?1, ?2, ?3, ?4, 'pending', ?5, ?6)`,
			)
				.bind(inviteId, freshCaller.orgId, normalizedEmail, role, expiresAt, freshCaller.userId)
				.run();

			const acceptUrl = `${baseURL}/accept-invite`;
			return {
				content: [
					{
						type: "text",
						text: `Created invitation ${inviteId} for ${normalizedEmail} to join ${freshCaller.orgName} as '${role}'. Ask them to sign in with ${normalizedEmail} and open ${acceptUrl} to accept.`,
					},
				],
				structuredContent: {
					invitationId: inviteId,
					orgId: freshCaller.orgId,
					orgName: freshCaller.orgName,
					email: normalizedEmail,
					role,
					status: "pending",
					expiresAt,
					acceptUrl,
				},
			};
		},
	);

	server.registerTool(
		"get_company_settings",
		{
			title: "Get Company Settings",
			description:
				"Read the active company's workspace settings (currency, taxRate, lowStockThreshold), backed by tenant-scoped KV cache and Neon RLS storage.",
			inputSchema: z.object({}),
			annotations: {
				title: "Get Company Settings",
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async () => {
			const settings = await getCompanySettings(env, caller, (fn) => forTenant(env, caller, fn));
			return {
				content: [
					{
						type: "text",
						text: `Settings for ${caller.orgName} (${caller.orgId}): currency=${settings.currency}, taxRate=${settings.taxRate}, lowStockThreshold=${settings.lowStockThreshold}`,
					},
				],
				structuredContent: settings,
			};
		},
	);

	server.registerTool(
		"get_my_plan",
		{
			title: "Get My Plan",
			description:
				"Read the active company's current billing plan, monthly tool usage, limits, and remaining quota.",
			inputSchema: z.object({}),
			annotations: {
				title: "Get My Plan",
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async () => {
			const month = new Date().toISOString().slice(0, 7);
			const plans = {
				free: { name: "Free", priceMonthlyUsd: 0, monthlyToolLimit: 100, monthlyReportLimit: 2 },
				pro: { name: "Pro", priceMonthlyUsd: 29, monthlyToolLimit: 2500, monthlyReportLimit: 25 },
				team: { name: "Team", priceMonthlyUsd: 99, monthlyToolLimit: 10000, monthlyReportLimit: 100 },
			};
			const tier = (caller.tier || "free").toLowerCase();
			const activePlan = tier === "enterprise" ? plans.team : tier === "pro" ? plans.pro : plans.free;
			const usageKey = `usage:${caller.orgId}:${month}`;
			const rawUsed = await env.SETTINGS_KV.get(usageKey);
			const toolCallsUsed = rawUsed ? Number(rawUsed) || 0 : 0;
			const nextUsed = toolCallsUsed + 1;
			await env.SETTINGS_KV.put(usageKey, String(nextUsed));
			const remainingToolCalls = Math.max(0, activePlan.monthlyToolLimit - nextUsed);
			const planData = {
				orgId: caller.orgId,
				orgName: caller.orgName,
				role: caller.role,
				tier: caller.tier,
				plan: activePlan.name,
				priceMonthlyUsd: activePlan.priceMonthlyUsd,
				month,
				toolCallsUsed: nextUsed,
				monthlyToolLimit: activePlan.monthlyToolLimit,
				remainingToolCalls,
				monthlyReportLimit: activePlan.monthlyReportLimit,
				upgradeNote: "Upgrades are handled outside the chat via Stripe Checkout (no card details pass through the chat).",
			};
			return {
				content: [
					{
						type: "text",
						text: `Plan for ${caller.orgName} (${caller.orgId}): ${activePlan.name} (${activePlan.priceMonthlyUsd}/mo). Month ${month}: ${nextUsed}/${activePlan.monthlyToolLimit} tool calls used (${remainingToolCalls} remaining). Report limit: ${activePlan.monthlyReportLimit}/mo.`,
					},
				],
				structuredContent: planData,
			};
		},
	);

	server.registerTool(
		"update_company_settings",
		{
			title: "Update Company Settings (Admin Only)",
			description:
				"Update the active company's companyName, currency, taxRate, or lowStockThreshold. Requires admin role.",
			inputSchema: z.object({
				companyName: z
					.string()
					.min(2)
					.max(80)
					.optional()
					.describe("New company display name (e.g., Asma Yaseen Studio)"),
				currency: z
					.string()
					.length(3)
					.optional()
					.describe("3-letter currency code (e.g., USD, PKR, EUR)"),
				taxRate: z
					.number()
					.min(0)
					.max(1)
					.optional()
					.describe("Decimal tax rate between 0 and 1 (e.g., 0.085)"),
				lowStockThreshold: z.number().int().min(0).max(100000).optional(),
			}),
			annotations: {
				title: "Update Company Settings (Admin Only)",
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async (patch) => {
			const freshCaller = await resolveTenantContext(env, caller.userId, caller.orgId, (orgId) =>
				lookupTenantRegistry(env, orgId),
			);
			const updated = await updateCompanySettings(env, freshCaller, patch, (fn) =>
				forTenant(env, freshCaller, fn),
			);

			let effectiveOrgName = freshCaller.orgName;
			if (patch.companyName && patch.companyName.trim()) {
				effectiveOrgName = patch.companyName.trim();
				await env.AUTH_DB.prepare("UPDATE organization SET name = ?1 WHERE id = ?2")
					.bind(effectiveOrgName, freshCaller.orgId)
					.run();
				await forTenant(env, freshCaller, async (client) => {
					await client.query(
						`INSERT INTO tenants (org_id, name, tier, hyperdrive_binding)
                         VALUES ($1, $2, $3, $4)
                         ON CONFLICT (org_id) DO UPDATE SET name = EXCLUDED.name`,
						[freshCaller.orgId, effectiveOrgName, freshCaller.tier, freshCaller.hyperdriveBinding],
					);
				});
			}

			return {
				content: [
					{
						type: "text",
						text: `Updated settings for ${effectiveOrgName}: currency=${updated.currency}, taxRate=${updated.taxRate}, lowStockThreshold=${updated.lowStockThreshold}`,
					},
				],
				structuredContent: {
					companyName: effectiveOrgName,
					...updated,
				},
			};
		},
	);

	server.registerTool(
		"describe_schema",
		{
			title: "Describe Sales Schema",
			description:
				"Inspect the normalized 3NF sales database schema (tables, columns, primary keys, foreign keys, and forced RLS tenant org_id isolation).",
			inputSchema: z.object({}),
			annotations: {
				title: "Describe Sales Schema",
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async () => {
			const tables = await forTenant(env, caller, async (client) => {
				await ensureCompanySeeded(client, caller.orgId);
				const res = await client.query<{
					table_schema: string;
					table_name: string;
					column_name: string;
					data_type: string;
					is_nullable: string;
				}>(
					`SELECT table_schema, table_name, column_name, data_type, is_nullable
                     FROM information_schema.columns
                     WHERE table_schema IN ('public', 'staging')
                       AND table_name IN ('customers', 'categories', 'products', 'orders', 'order_items', 'company_settings', 'flat_sales')
                     ORDER BY table_schema, table_name, ordinal_position`,
				);
				return res.rows;
			});

			const grouped: Record<string, string[]> = {};
			for (const col of tables) {
				const key = `${col.table_schema}.${col.table_name}`;
				grouped[key] ??= [];
				grouped[key].push(
					`${col.column_name} (${col.data_type}${col.is_nullable === "NO" ? ", NOT NULL" : ""})`,
				);
			}

			const lines = [
				`Company: ${caller.orgName} (${caller.orgId})`,
				`Normalized 3NF Tables (protected by Forced Row-Level Security on org_id):`,
				...Object.entries(grouped).map(([tbl, cols]) => `- ${tbl}: ${cols.join(", ")}`),
			];

			return {
				content: [{ type: "text", text: lines.join("\n") }],
				structuredContent: { company: caller.orgName, tables: grouped },
			};
		},
	);

	server.registerTool(
		"list_orders",
		{
			title: "List Orders (Paginated)",
			description:
				"List sales orders for the signed-in company with optional date range, customerId, or productId filters and cursor-based pagination.",
			inputSchema: z.object({
				dateFrom: z
					.string()
					.regex(/^\d{4}-\d{2}-\d{2}$/)
					.optional()
					.describe("Filter orders on or after YYYY-MM-DD"),
				dateTo: z
					.string()
					.regex(/^\d{4}-\d{2}-\d{2}$/)
					.optional()
					.describe("Filter orders on or before YYYY-MM-DD"),
				customerId: z.string().min(1).optional().describe("Filter by customer_id (e.g., CUST-01)"),
				productId: z
					.string()
					.min(1)
					.optional()
					.describe("Filter orders containing product_id (e.g., PROD-01)"),
				limit: z.number().int().min(1).max(25).default(5).describe("Page size (1-25, default 5)"),
				cursor: z
					.string()
					.optional()
					.describe("Opaque pagination cursor returned by previous page"),
			}),
			annotations: {
				title: "List Orders (Paginated)",
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ dateFrom, dateTo, customerId, productId, limit, cursor }) => {
			const decoded = decodeCursor(cursor);
			if (cursor && !decoded) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: "Invalid pagination cursor. Omit cursor to fetch the first page.",
						},
					],
				};
			}

			const page = await forTenant(env, caller, async (client) => {
				await ensureCompanySeeded(client, caller.orgId);

				const params: unknown[] = [caller.orgId];
				const conditions: string[] = ["o.org_id = $1"];

				if (dateFrom) {
					params.push(dateFrom);
					conditions.push(`o.order_date >= $${params.length}::date`);
				}
				if (dateTo) {
					params.push(dateTo);
					conditions.push(`o.order_date <= $${params.length}::date`);
				}
				if (customerId) {
					params.push(customerId);
					conditions.push(`o.customer_id = $${params.length}`);
				}
				if (productId) {
					params.push(productId);
					conditions.push(
						`EXISTS (SELECT 1 FROM order_items f_oi WHERE f_oi.org_id = o.org_id AND f_oi.order_id = o.order_id AND f_oi.product_id = $${params.length})`,
					);
				}
				if (decoded) {
					params.push(decoded.orderDate, decoded.orderId);
					const dIdx = params.length - 1;
					const idIdx = params.length;
					conditions.push(
						`(o.order_date < $${dIdx}::date OR (o.order_date = $${dIdx}::date AND o.order_id < $${idIdx}))`,
					);
				}

				params.push(limit + 1);
				const limitIdx = params.length;

				const sql = `
                    SELECT o.order_id,
                           o.order_date::text AS order_date,
                           o.customer_id,
                           cu.name AS customer_name, cu.city AS customer_city,
                           COUNT(oi.product_id)::int AS line_items,
                           COALESCE(SUM(oi.unit_price * oi.quantity), 0)::numeric(12,2) AS order_total
                    FROM orders o
                    JOIN customers cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
                    LEFT JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
                    WHERE ${conditions.join(" AND ")}
                    GROUP BY o.order_id, o.order_date, o.customer_id, cu.name
                    ORDER BY o.order_date DESC, o.order_id DESC
                    LIMIT $${limitIdx}
                `;

				const res = await client.query<{
					order_id: string;
					order_date: string;
					customer_id: string;
					customer_name: string;
					line_items: number;
					order_total: string;
				}>(sql, params);

				const hasMore = res.rows.length > limit;
				const items = hasMore ? res.rows.slice(0, limit) : res.rows;
				const last = items[items.length - 1];
				const nextCursor = hasMore && last ? encodeCursor(last.order_date, last.order_id) : null;
				const pageRevenue = items.reduce((acc, r) => acc + Number(r.order_total), 0).toFixed(2);

				return {
					items,
					nextCursor,
					hasMore,
					summary: {
						returnedCount: items.length,
						pageRevenue,
					},
				};
			});

			const textLines = [
				`Orders for ${caller.orgName} (returned ${page.summary.returnedCount}, page revenue: ${page.summary.pageRevenue}):`,
				...page.items.map(
					(o) =>
						`- ${o.order_id} | ${o.order_date} | ${o.customer_name} (${o.customer_id}) | items: ${o.line_items} | total: ${o.order_total}`,
				),
				page.nextCursor ? `Next cursor: ${page.nextCursor}` : "End of results.",
			];

			return {
				content: [{ type: "text", text: textLines.join("\n") }],
				structuredContent: page,
			};
		},
	);


	server.registerTool(
		"create_order",
		{
			title: "Create Sales Order",
			description:
				"Create a new order and its line items in a single atomic transaction for the signed-in company, copying current product catalog prices into order_items.unit_price.",
			inputSchema: z.object({
				orderId: z
					.string()
					.regex(/^ORD-[A-Za-z0-9_-]+$/, "orderId must start with ORD- (e.g., ORD-2001)")
					.describe("Unique order identifier starting with ORD-"),
				customerId: z
					.string()
					.min(1)
					.describe("Existing customer_id in your company (e.g., CUST-01)"),
				orderDate: z
					.string()
					.regex(/^\d{4}-\d{2}-\d{2}$/, "orderDate must be YYYY-MM-DD")
					.describe("Order date in YYYY-MM-DD format"),
				items: z
					.array(
						z.object({
							productId: z.string().min(1).describe("Existing product_id (e.g., PROD-01)"),
							quantity: z
								.number()
								.int()
								.positive()
								.max(10000)
								.describe("Positive integer quantity"),
						}),
					)
					.min(1, "At least one line item is required")
					.max(50),
			}),
			annotations: {
				title: "Create Sales Order",
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: false,
			},
		},
		async ({ orderId, customerId, orderDate, items }) => {
			const seenProducts = new Set<string>();
			for (const item of items) {
				if (seenProducts.has(item.productId)) {
					return {
						isError: true,
						content: [
							{
								type: "text",
								text: `Validation error: Duplicate productId '${item.productId}' in order items. Combine quantities into a single line.`,
							},
						],
					};
				}
				seenProducts.add(item.productId);
			}

			try {
				const created = await forTenant(env, caller, async (client) => {
					await ensureCompanySeeded(client, caller.orgId);

					const custRes = await client.query<{ customer_id: string; name: string }>(
						"SELECT customer_id, name FROM customers WHERE org_id = $1 AND customer_id = $2",
						[caller.orgId, customerId],
					);
					if ((custRes.rowCount ?? 0) === 0) {
						throw new Error(`NOT_FOUND: Customer '${customerId}' not found.`);
					}

					const existingOrder = await client.query(
						"SELECT 1 FROM orders WHERE org_id = $1 AND order_id = $2",
						[caller.orgId, orderId],
					);
					if ((existingOrder.rowCount ?? 0) > 0) {
						throw new Error(`CONFLICT: Order '${orderId}' already exists.`);
					}

					await client.query(
						"INSERT INTO orders (org_id, order_id, customer_id, order_date) VALUES ($1, $2, $3, $4::date)",
						[caller.orgId, orderId, customerId, orderDate],
					);

					const lineDetails: Array<{
						productId: string;
						productName: string;
						unitPrice: string;
						quantity: number;
						lineTotal: string;
					}> = [];

					let grandTotal = 0;

					for (const item of items) {
						const prodRes = await client.query<{
							product_id: string;
							name: string;
							catalog_price: string;
						}>(
							"SELECT product_id, name, catalog_price FROM products WHERE org_id = $1 AND product_id = $2",
							[caller.orgId, item.productId],
						);
						if ((prodRes.rowCount ?? 0) === 0) {
							throw new Error(`NOT_FOUND: Product '${item.productId}' not found.`);
						}

						const prod = prodRes.rows[0];
						await client.query(
							`INSERT INTO order_items (org_id, order_id, product_id, unit_price, quantity)
                             VALUES ($1, $2, $3, $4, $5)`,
							[caller.orgId, orderId, item.productId, prod.catalog_price, item.quantity],
						);

						const lineTotalNum = Number(prod.catalog_price) * item.quantity;
						grandTotal += lineTotalNum;

						lineDetails.push({
							productId: prod.product_id,
							productName: prod.name,
							unitPrice: prod.catalog_price,
							quantity: item.quantity,
							lineTotal: lineTotalNum.toFixed(2),
						});
					}

					return {
						orderId,
						orderDate,
						customerId,
						customerName: custRes.rows[0].name,
						items: lineDetails,
						orderTotal: grandTotal.toFixed(2),
					};
				});

				// Emit order.created event after transaction commits
				try {
					await recordEvent(env.SETTINGS_KV, {
						eventId: createEventId(),
						type: "order.created" as const,
						occurredAt: new Date().toISOString(),
						tenant: { orgId: caller.orgId, userId: caller.userId },
						data: {
							orderId: created.orderId,
							total: Number(created.orderTotal),
							customerName: created.customerName,
						},
					});
				} catch (evtErr) {
					console.error("Failed to record order.created event:", evtErr);
				}

				return {
					content: [
						{
							type: "text",
							text: `Created order ${created.orderId} for ${created.customerName} on ${created.orderDate}. Total: ${created.orderTotal}`,
						},
					],
					structuredContent: created,
				};
			} catch (err) {
				const msg = err instanceof Error ? err.message : "Failed to create order.";
				if (msg.startsWith("NOT_FOUND:") || msg.startsWith("CONFLICT:")) {
					return {
						isError: true,
						content: [{ type: "text", text: msg }],
					};
				}
				return {
					isError: true,
					content: [
						{ type: "text", text: "Validation or database constraint error while creating order." },
					],
				};
			}
		},
	);

	server.registerTool(
		"answer_business_question",
		{
			title: "Answer Business Question",
			description:
				"Run one of ten fixed, parameterized read-only SQL queries against the normalized 3NF sales database scoped to the signed-in company.",
			inputSchema: z.object({
				question: QuestionEnum.describe(
					"Named business question to run: monthly_revenue, top_products, best_customers, revenue_by_category, revenue_by_city, average_order_value, order_count_by_customer, recent_orders, price_drift_check, or total_sales_summary.",
				),
			}),
			annotations: {
				title: "Answer Business Question",
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ question }) => {
			const spec = QUERIES[question];
			const rows = await forTenant(env, caller, async (client) => {
				await ensureCompanySeeded(client, caller.orgId);
				const res = await client.query(spec.sql, [caller.orgId]);
				return res.rows;
			});

			const formatted =
				rows.length === 0 ? "No rows returned." : rows.map((r) => JSON.stringify(r)).join("\n");

			return {
				content: [
					{
						type: "text",
						text: `${spec.label} for ${caller.orgName}:\n${formatted}`,
					},
				],
				structuredContent: {
					question,
					label: spec.label,
					rows,
				},
			};
		},
	);

	server.registerTool(
		"compare_designs",
		{
			title: "Compare Flat vs 3NF Designs",
			description:
				"Compare staging.flat_sales against the normalized 3NF schema for the signed-in company.",
			inputSchema: z.object({
				focus: z
					.enum(["customer_city_conflict", "multi_value_cells", "revenue_comparison"])
					.default("customer_city_conflict")
					.describe("Which anomaly or comparison to inspect."),
			}),
			annotations: {
				title: "Compare Flat vs 3NF Designs",
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ focus }) => {
			const result = await forTenant(env, caller, async (client) => {
				await ensureCompanySeeded(client, caller.orgId);

				const flatCities = await client.query(
					`SELECT customer_id, customer_name, ARRAY_AGG(DISTINCT customer_city) AS cities_in_flat
                     FROM staging.flat_sales
                     WHERE org_id = $1
                     GROUP BY customer_id, customer_name
                     HAVING COUNT(DISTINCT customer_city) > 1`,
					[caller.orgId],
				);

				const normCities = await client.query(
					`SELECT customer_id, name, city FROM customers WHERE org_id = $1 ORDER BY customer_id`,
					[caller.orgId],
				);

				const nonAtomic = await client.query(
					`SELECT order_id, product_id, product_name, unit_price, quantity
                     FROM staging.flat_sales
                     WHERE org_id = $1 AND product_id LIKE '%,%'`,
					[caller.orgId],
				);

				const flatRevenue = await client.query(
					`SELECT SUM(unit_price * quantity)::numeric(12,2) AS flat_revenue
                     FROM staging.flat_sales WHERE org_id = $1`,
					[caller.orgId],
				);

				const normRevenue = await client.query(
					`SELECT SUM(unit_price * quantity)::numeric(12,2) AS normalized_revenue
                     FROM order_items WHERE org_id = $1`,
					[caller.orgId],
				);

				return {
					focus,
					flatCityConflicts: flatCities.rows,
					normalizedCustomers: normCities.rows,
					nonAtomicFlatRows: nonAtomic.rows,
					flatRevenue: flatRevenue.rows[0]?.flat_revenue ?? "0.00",
					normalizedRevenue: normRevenue.rows[0]?.normalized_revenue ?? "0.00",
				};
			});

			const text = [
				`Flat Spreadsheet vs 3NF Comparison (${focus}) for ${caller.orgName}:`,
				`1. Update Anomaly (Conflicting Cities in staging.flat_sales): ${JSON.stringify(result.flatCityConflicts)}`,
				`   -> Single source of truth in 3NF customers table: ${JSON.stringify(result.normalizedCustomers)}`,
				`2. 1NF Violation (Multiple products packed in one cell): ${JSON.stringify(result.nonAtomicFlatRows)}`,
				`3. Total Revenue Check -> Flat: ${result.flatRevenue} vs 3NF: ${result.normalizedRevenue}`,
			].join("\n");

			return {
				content: [{ type: "text", text }],
				structuredContent: result,
			};
		},
	);


	server.registerTool(
		"search_sales_policy",
		{
			title: "Search Sales Policy (Semantic)",
			description:
				"Search the signed-in company's sales policy documents by meaning (pgvector cosine similarity). Returns up to 3 relevant policy passages with document_id, line number, and similarity score, or abstains when no passage meets the similarity threshold. Always cite the exact document_id and line number for every rule you use.",
			inputSchema: z.object({
				question: z
					.string()
					.min(3, "Question must be at least 3 characters")
					.max(500)
					.describe("Natural-language question about discounts, returns, credit terms, or company sales policies"),
			}),
			annotations: {
				title: "Search Sales Policy (Semantic)",
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ question }) => {
			const qVec = await embedOne(env, question);
			const vecLiteral = toPgVectorLiteral(qVec);

			const matches = await forTenant(env, caller, async (client) => {
				await ensureCompanySeeded(client, caller.orgId);
				const res = await client.query<{
					document_id: string;
					title: string;
					line: number;
					content: string;
					similarity: number;
				}>(
					`SELECT pp.document_id,
					        pd.title,
					        pp.line,
					        pp.content,
					        ROUND((1 - (pp.embedding <=> $2::vector))::numeric, 4)::float8 AS similarity
					 FROM policy_passages pp
					 JOIN policy_documents pd
					   ON pd.org_id = pp.org_id AND pd.document_id = pp.document_id
					 WHERE pp.org_id = $1
					 ORDER BY pp.embedding <=> $2::vector ASC
					 LIMIT 3`,
					[caller.orgId, vecLiteral],
				);
				return res.rows;
			});

			const qualified = matches.filter((m) => m.similarity >= POLICY_SIMILARITY_THRESHOLD);
			if (qualified.length === 0) {
				const topSim = matches[0]?.similarity ?? 0;
				const abstainMsg = `ABSTAINED: No policy passage for ${caller.orgName} met the similarity threshold (${POLICY_SIMILARITY_THRESHOLD}; best match was ${topSim}). Tell the user plainly that their company's sales policies do not cover this question.`;
				return {
					content: [{ type: "text", text: abstainMsg }],
					structuredContent: {
						abstained: true,
						threshold: POLICY_SIMILARITY_THRESHOLD,
						bestSimilarity: topSim,
						passages: [],
						message: abstainMsg,
					},
				};
			}

			const lines = [
				`Policy matches for ${caller.orgName} (cite document_id and line in your answer):`,
				...qualified.map(
					(p) => `- [${p.document_id}:L${p.line}] (${p.title}, similarity=${p.similarity}): ${p.content}`,
				),
			];

			return {
				content: [{ type: "text", text: lines.join("\n") }],
				structuredContent: {
					abstained: false,
					threshold: POLICY_SIMILARITY_THRESHOLD,
					passages: qualified,
				},
			};
		},
	);

	server.registerTool(
		"find_products",
		{
			title: "Find Products by Meaning",
			description:
				"Search the signed-in company's product catalog by meaning using product description embeddings (e.g., 'something for keeping vaccines cold'). Cite product_id and product name when answering.",
			inputSchema: z.object({
				query: z
					.string()
					.min(2, "Query must be at least 2 characters")
					.max(300)
					.describe("Natural-language description of the product need or use case"),
				limit: z.number().int().min(1).max(10).default(3).describe("Max products to return (1-10, default 3)"),
			}),
			annotations: {
				title: "Find Products by Meaning",
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ query, limit }) => {
			const qVec = await embedOne(env, query);
			const vecLiteral = toPgVectorLiteral(qVec);

			const rows = await forTenant(env, caller, async (client) => {
				await ensureCompanySeeded(client, caller.orgId);

				const missing = await client.query<{ product_id: string; name: string; description: string | null }>(
					`SELECT product_id, name, description
					 FROM products
					 WHERE org_id = $1 AND description_embedding IS NULL`,
					[caller.orgId],
				);
				if (missing.rows.length > 0) {
					const texts = missing.rows.map((r) => r.description || r.name);
					const vecs = await embedTexts(env, texts);
					for (let i = 0; i < missing.rows.length; i++) {
						await client.query(
							`UPDATE products
							 SET description = COALESCE(description, $3),
							     description_embedding = $4::vector
							 WHERE org_id = $1 AND product_id = $2`,
							[caller.orgId, missing.rows[i].product_id, texts[i], toPgVectorLiteral(vecs[i])],
						);
					}
				}

				const res = await client.query<{
					product_id: string;
					name: string;
					category: string;
					catalog_price: string;
					description: string;
					similarity: number;
				}>(
					`SELECT p.product_id,
					        p.name,
					        c.name AS category,
					        p.catalog_price::text AS catalog_price,
					        COALESCE(p.description, p.name) AS description,
					        ROUND((1 - (p.description_embedding <=> $2::vector))::numeric, 4)::float8 AS similarity
					 FROM products p
					 JOIN categories c ON c.org_id = p.org_id AND c.category_id = p.category_id
					 WHERE p.org_id = $1 AND p.description_embedding IS NOT NULL
					 ORDER BY p.description_embedding <=> $2::vector ASC
					 LIMIT $3`,
					[caller.orgId, vecLiteral, limit],
				);
				return res.rows;
			});

			const qualified = rows.filter((r) => r.similarity >= PRODUCT_SIMILARITY_THRESHOLD);
			if (qualified.length === 0) {
				return {
					content: [
						{
							type: "text",
							text: `No products in ${caller.orgName}'s catalog matched "${query}" above similarity threshold ${PRODUCT_SIMILARITY_THRESHOLD}.`,
						},
					],
					structuredContent: { abstained: true, products: [] },
				};
			}

			const lines = [
				`Matching products for ${caller.orgName}:`,
				...qualified.map(
					(p) =>
						`- [${p.product_id}] ${p.name} (${p.category}, $${p.catalog_price}, similarity=${p.similarity}): ${p.description}`,
				),
			];

			return {
				content: [{ type: "text", text: lines.join("\n") }],
				structuredContent: { abstained: false, products: qualified },
			};
		},
	);

	server.registerTool(
		"add_policy_document",
		{
			title: "Add or Replace Policy Document (Admin Only)",
			description:
				"Admin-only tool that splits a policy document into one passage per rule, embeds each rule via Workers AI (@cf/baai/bge-m3), and atomically replaces any prior version of that document for the signed-in company.",
			inputSchema: z.object({
				documentId: z
					.string()
					.regex(/^[a-z0-9][a-z0-9_-]{1,63}$/, "documentId must be lowercase slug (e.g., discount-policy)")
					.describe("Document identifier slug (e.g., discount-policy, returns-policy)"),
				title: z.string().min(2).max(120).describe("Human-readable document title"),
				content: z
					.string()
					.min(10, "Document content is too short")
					.max(15000, "Document exceeds maximum size of 15,000 characters")
					.describe("Policy text with one rule per line"),
			}),
			annotations: {
				title: "Add or Replace Policy Document (Admin Only)",
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ documentId, title, content }) => {
			try {
				const freshCaller = await resolveTenantContext(env, caller.userId, caller.orgId);
				assertAdminRole(freshCaller, "add or replace policy documents");

				const passages = splitPolicyIntoPassages(content);
				if (passages.length === 0) {
					return {
						isError: true,
						content: [{ type: "text", text: "Validation error: Document contains no non-empty policy rules." }],
					};
				}
				if (passages.length > 100) {
					return {
						isError: true,
						content: [
							{
								type: "text",
								text: `Validation error: Document has ${passages.length} rules; maximum allowed is 100 rules per document.`,
							},
						],
					};
				}

				const embeddings = await embedTexts(
					env,
					passages.map((p) => p.content),
				);

				await forTenant(env, freshCaller, async (client) => {
					await client.query(
						`DELETE FROM policy_passages WHERE org_id = $1 AND document_id = $2`,
						[freshCaller.orgId, documentId],
					);
					await client.query(
						`INSERT INTO policy_documents (org_id, document_id, title, updated_at)
						 VALUES ($1, $2, $3, NOW())
						 ON CONFLICT (org_id, document_id)
						 DO UPDATE SET title = EXCLUDED.title, updated_at = NOW()`,
						[freshCaller.orgId, documentId, title],
					);
					for (let i = 0; i < passages.length; i++) {
						await client.query(
							`INSERT INTO policy_passages (org_id, document_id, line, content, embedding)
							 VALUES ($1, $2, $3, $4, $5::vector)`,
							[
								freshCaller.orgId,
								documentId,
								passages[i].line,
								passages[i].content,
								toPgVectorLiteral(embeddings[i]),
							],
						);
					}
				});

				return {
					content: [
						{
							type: "text",
							text: `Saved policy document "${title}" (${documentId}) for ${freshCaller.orgName} with ${passages.length} embedded rule passages.`,
						},
					],
					structuredContent: {
						orgId: freshCaller.orgId,
						documentId,
						title,
						passageCount: passages.length,
					},
				};
			} catch (err) {
				const msg = err instanceof Error ? err.message : "Failed to save policy document.";
				return {
					isError: true,
					content: [{ type: "text", text: msg }],
				};
			}
		},
	);
    // --- MCP Apps UI Resources (self-contained React bundles) ---
    registerAppResource(
        server,
        "Orders Table Widget",
        "ui://widgets/orders-table.html",
        { description: "Interactive paginated orders table with client-side search filter." },
        async () => ({
            contents: [
                {
                    uri: "ui://widgets/orders-table.html",
                    mimeType: RESOURCE_MIME_TYPE,
                    text: ORDERS_TABLE_HTML,
                },
            ],
        }),
    );

    registerAppResource(
        server,
        "Sales Chart Widget",
        "ui://widgets/sales-chart.html",
        { description: "Interactive sales revenue bar chart and KPI summary cards." },
        async () => ({
            contents: [
                {
                    uri: "ui://widgets/sales-chart.html",
                    mimeType: RESOURCE_MIME_TYPE,
                    text: SALES_CHART_HTML,
                },
            ],
        }),
    );

    registerAppResource(
        server,
        "Order Entry Form Widget",
        "ui://widgets/order-form.html",
        { description: "Interactive form to create a new sales order for the active company." },
        async () => ({
            contents: [
                {
                    uri: "ui://widgets/order-form.html",
                    mimeType: RESOURCE_MIME_TYPE,
                    text: ORDER_FORM_HTML,
                },
            ],
        }),
    );

    // --- Tool linked to SalesChart widget ---
    registerAppTool(
        server,
        "get_sales_summary",
        {
            title: "Get Sales Summary (Interactive Chart)",
            description:
                "Render an interactive SalesChart widget showing total revenue, order count, average order value, and a revenue bar chart grouped by month, category, or city for the signed-in company. Use this when the user asks for a sales chart, revenue breakdown, sales analytics, or performance visual.",
            inputSchema: z.object({
                groupBy: z
                    .enum(["month", "category", "city"])
                    .default("month")
                    .describe("Dimension to group chart bars by: month, category, or city"),
            }),
            annotations: {
                title: "Get Sales Summary (Interactive Chart)",
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
            _meta: { ui: { resourceUri: "ui://widgets/sales-chart.html" } },
        },
        async ({ groupBy }) => {
            const summary = await forTenant(env, caller, async (client) => {
                await ensureCompanySeeded(client, caller.orgId);

                const settingsRes = await client.query<{ currency: string }>(
                    "SELECT currency FROM company_settings WHERE org_id = $1 LIMIT 1",
                    [caller.orgId],
                );
                const currency = settingsRes.rows[0]?.currency ?? "PKR";

                const kpiRes = await client.query<{
                    total_orders: number;
                    total_revenue: string;
                    avg_order_value: string;
                }>(
                    `WITH order_totals AS (
                        SELECT o.order_id, SUM(oi.unit_price * oi.quantity) AS total
                        FROM orders o
                        JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
                        WHERE o.org_id = $1
                        GROUP BY o.order_id
                    )
                    SELECT COUNT(*)::int AS total_orders,
                           COALESCE(SUM(total), 0)::numeric(12,2)::text AS total_revenue,
                           COALESCE(ROUND(AVG(total), 2), 0)::numeric(12,2)::text AS avg_order_value
                    FROM order_totals`,
                    [caller.orgId],
                );

                let barSql = "";
                if (groupBy === "category") {
                    barSql = `SELECT c.name AS label,
                                     COUNT(DISTINCT o.order_id)::int AS orders,
                                     SUM(oi.unit_price * oi.quantity)::numeric(12,2)::text AS revenue
                              FROM order_items oi
                              JOIN orders o ON o.org_id = oi.org_id AND o.order_id = oi.order_id
                              JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
                              JOIN categories c ON c.org_id = p.org_id AND c.category_id = p.category_id
                              WHERE oi.org_id = $1
                              GROUP BY c.name ORDER BY SUM(oi.unit_price * oi.quantity) DESC`;
                } else if (groupBy === "city") {
                    barSql = `SELECT cu.city AS label,
                                     COUNT(DISTINCT o.order_id)::int AS orders,
                                     SUM(oi.unit_price * oi.quantity)::numeric(12,2)::text AS revenue
                              FROM customers cu
                              JOIN orders o ON o.org_id = cu.org_id AND o.customer_id = cu.customer_id
                              JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
                              WHERE cu.org_id = $1
                              GROUP BY cu.city ORDER BY SUM(oi.unit_price * oi.quantity) DESC`;
                } else {
                    barSql = `SELECT TO_CHAR(o.order_date, 'YYYY-MM') AS label,
                                     COUNT(DISTINCT o.order_id)::int AS orders,
                                     SUM(oi.unit_price * oi.quantity)::numeric(12,2)::text AS revenue
                              FROM orders o
                              JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
                              WHERE o.org_id = $1
                              GROUP BY 1 ORDER BY 1 ASC`;
                }

                const barsRes = await client.query<{ label: string; orders: number; revenue: string }>(barSql, [
                    caller.orgId,
                ]);

                const kpi = kpiRes.rows[0];
                return {
                    companyName: caller.orgName,
                    currency,
                    groupBy,
                    totals: {
                        totalRevenue: Number(kpi?.total_revenue ?? 0),
                        totalOrders: Number(kpi?.total_orders ?? 0),
                        avgOrderValue: Number(kpi?.avg_order_value ?? 0),
                    },
                    bars: barsRes.rows.map((r) => ({
                        label: r.label,
                        orders: Number(r.orders),
                        revenue: Number(r.revenue),
                    })),
                };
            });

            const textLines = [
                `Sales Summary for ${caller.orgName} (grouped by ${groupBy}):`,
                `Total Revenue: ${summary.currency} ${summary.totals.totalRevenue.toFixed(2)} | Orders: ${summary.totals.totalOrders} | AOV: ${summary.currency} ${summary.totals.avgOrderValue.toFixed(2)}`,
                ...summary.bars.map((b) => `- ${b.label}: ${summary.currency} ${b.revenue.toFixed(2)} (${b.orders} orders)`),
            ];

            return {
                content: [{ type: "text", text: textLines.join("\n") }],
                structuredContent: summary,
            };
        },
    );

    // --- Tool linked to OrderForm widget ---
    registerAppTool(
        server,
        "open_order_form",
        {
            title: "Open Order Entry Form (Interactive Form)",
            description:
                "Open an interactive OrderForm widget inside the chat so the user can pick a customer, product, and quantity and submit a new sales order. Use this whenever the user asks to place, enter, or create a new order via a form or UI.",
            inputSchema: z.object({}),
            annotations: {
                title: "Open Order Entry Form (Interactive Form)",
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
            _meta: { ui: { resourceUri: "ui://widgets/order-form.html" } },
        },
        async () => {
            const formData = await forTenant(env, caller, async (client) => {
                await ensureCompanySeeded(client, caller.orgId);

                const settingsRes = await client.query<{ currency: string }>(
                    "SELECT currency FROM company_settings WHERE org_id = $1 LIMIT 1",
                    [caller.orgId],
                );
                const customersRes = await client.query<{ customer_id: string; name: string; city: string }>(
                    "SELECT customer_id, name, city FROM customers WHERE org_id = $1 ORDER BY name ASC",
                    [caller.orgId],
                );
                const productsRes = await client.query<{ product_id: string; name: string; catalog_price: string }>(
                    "SELECT product_id, name, catalog_price::text AS catalog_price FROM products WHERE org_id = $1 ORDER BY name ASC",
                    [caller.orgId],
                );

                return {
                    companyName: caller.orgName,
                    currency: settingsRes.rows[0]?.currency ?? "PKR",
                    suggestedOrderId: `ORD-${Math.floor(1000 + Math.random() * 9000)}`,
                    today: new Date().toISOString().slice(0, 10),
                    customers: customersRes.rows.map((c) => ({
                        customerId: c.customer_id,
                        name: c.name,
                        city: c.city,
                    })),
                    products: productsRes.rows.map((p) => ({
                        productId: p.product_id,
                        name: p.name,
                        catalogPrice: p.catalog_price,
                    })),
                };
            });

            return {
                content: [
                    {
                        type: "text",
                        text: `Opened order entry form for ${caller.orgName} with ${formData.customers.length} customers and ${formData.products.length} products.`,
                    },
                ],
                structuredContent: formData,
            };
        },
    );


    // --- Step 4 (Capstone): Real Inventory Tools (RLS-protected) ---
    server.registerTool(
        "create_supplier",
        {
            title: "Create Supplier",
            description: "Register a new supplier for the signed-in company (tenant-isolated via RLS).",
            inputSchema: CreateSupplierSchema,
            annotations: { title: "Create Supplier", readOnlyHint: false, destructiveHint: false, idempotentHint: false },
        },
        async (input) => {
            const limited = await enforceWriteRateLimit(env, caller);
            if (limited) return limited;
            const supplier = await forTenant(env, caller.orgId, (client) => createSupplier(client, caller.orgId, input));
            emitAuditLog({ userId: caller.userId, orgId: caller.orgId, tool: "create_supplier", status: "ok", durationMs: 0 });
            return {
                content: [{ type: "text", text: `Supplier ${input.supplierId} (${input.name}) created.` }],
                structuredContent: supplier,
            };
        },
    );

    server.registerTool(
        "list_suppliers",
        {
            title: "List Suppliers",
            description: "List all suppliers registered for the signed-in company.",
            inputSchema: z.object({}),
            annotations: { title: "List Suppliers", readOnlyHint: true, destructiveHint: false, idempotentHint: true },
        },
        async () => {
            const suppliers = await forTenant(env, caller.orgId, (client) => listSuppliers(client, caller.orgId));
            return {
                content: [{ type: "text", text: suppliers.length === 0 ? "Found 0 supplier(s)." : `Found ${suppliers.length} supplier(s):\n${JSON.stringify(suppliers, null, 2)}` }],
                structuredContent: { suppliers },
            };
        },
    );

    server.registerTool(
        "list_stock_levels",
        {
            title: "List Stock Levels",
            description: "View current stock levels across warehouse locations. Set lowStockOnly=true to see SKUs at or below reorder point.",
            inputSchema: z.object({
                lowStockOnly: z.boolean().optional().default(false),
            }),
            annotations: { title: "List Stock Levels", readOnlyHint: true, destructiveHint: false, idempotentHint: true },
        },
        async ({ lowStockOnly }) => {
            const stock = await forTenant(env, caller.orgId, (client) => listStockLevels(client, caller.orgId, lowStockOnly));
            return {
                content: [{ type: "text", text: stock.length === 0 ? "Found 0 stock record(s)." : `Found ${stock.length} stock record(s):\n${JSON.stringify(stock, null, 2)}` }],
                structuredContent: { stock },
            };
        },
    );

    server.registerTool(
        "add_stock",
        {
            title: "Add Stock",
            description: "Add inventory quantity for a SKU at a warehouse location and record a stock movement.",
            inputSchema: AddStockSchema,
            annotations: { title: "Add Stock", readOnlyHint: false, destructiveHint: false, idempotentHint: false },
        },
        async (input) => {
            const limited = await enforceWriteRateLimit(env, caller);
            if (limited) return limited;
            const res = await forTenant(env, caller.orgId, (client) => addStock(client, caller.orgId, caller.userId, input));
            emitAuditLog({ userId: caller.userId, orgId: caller.orgId, tool: "add_stock", status: "ok", durationMs: 0 });
            return {
                content: [{ type: "text", text: `Added ${input.quantity} of ${input.sku} to ${input.location} (movement ${res.movementId}).` }],
                structuredContent: res,
            };
        },
    );

    server.registerTool(
        "move_stock",
        {
            title: "Move Stock",
            description: "Transfer stock quantity for a SKU between two warehouse locations atomically and log a movement.",
            inputSchema: MoveStockSchema,
            annotations: { title: "Move Stock", readOnlyHint: false, destructiveHint: false, idempotentHint: false },
        },
        async (input) => {
            const limited = await enforceWriteRateLimit(env, caller);
            if (limited) return limited;
            try {
                const res = await forTenant(env, caller.orgId, (client) => moveStock(client, caller.orgId, caller.userId, input));
                emitAuditLog({ userId: caller.userId, orgId: caller.orgId, tool: "move_stock", status: "ok", durationMs: 0 });
                return {
                    content: [{ type: "text", text: `Moved ${input.quantity} of ${input.sku} from ${input.fromLocation} to ${input.toLocation} (movement ${res.movementId}).` }],
                    structuredContent: res,
                };
            } catch (err) {
                emitAuditLog({ userId: caller.userId, orgId: caller.orgId, tool: "move_stock", status: "error", durationMs: 0 });
                return { isError: true, content: [{ type: "text", text: (err as Error).message }] };
            }
        },
    );

    server.registerTool(
        "create_purchase_order",
        {
            title: "Create Purchase Order",
            description: "Create a draft purchase order (PO) for a supplier with one or more line items.",
            inputSchema: CreatePurchaseOrderSchema,
            annotations: { title: "Create Purchase Order", readOnlyHint: false, destructiveHint: false, idempotentHint: false },
        },
        async (input) => {
            const limited = await enforceWriteRateLimit(env, caller);
            if (limited) return limited;
            const res = await forTenant(env, caller.orgId, (client) => createPurchaseOrder(client, caller.orgId, caller.userId, input));
            emitAuditLog({ userId: caller.userId, orgId: caller.orgId, tool: "create_purchase_order", status: "ok", durationMs: 0 });
            return {
                content: [{ type: "text", text: `Purchase order ${input.poId} created in draft status with ${res.itemCount} item(s).` }],
                structuredContent: res,
            };
        },
    );

    server.registerTool(
        "approve_purchase_order",
        {
            title: "Approve Purchase Order",
            description: "Approve a draft purchase order (admin/owner role recommended).",
            inputSchema: ApprovePurchaseOrderSchema,
            annotations: { title: "Approve Purchase Order", readOnlyHint: false, destructiveHint: false, idempotentHint: true },
        },
        async ({ poId }) => {
            const limited = await enforceWriteRateLimit(env, caller);
            if (limited) return limited;
            try {
                const po = await forTenant(env, caller.orgId, (client) => approvePurchaseOrder(client, caller.orgId, caller.userId, poId));
                emitAuditLog({ userId: caller.userId, orgId: caller.orgId, tool: "approve_purchase_order", status: "ok", durationMs: 0 });
                return {
                    content: [{ type: "text", text: `Purchase order ${poId} approved.` }],
                    structuredContent: po,
                };
            } catch (err) {
                emitAuditLog({ userId: caller.userId, orgId: caller.orgId, tool: "approve_purchase_order", status: "error", durationMs: 0 });
                return { isError: true, content: [{ type: "text", text: (err as Error).message }] };
            }
        },
    );

    server.registerTool(
        "receive_delivery",
        {
            title: "Receive Delivery",
            description: "Receive a delivery for an approved purchase order, incrementing stock levels and logging movements.",
            inputSchema: ReceiveDeliverySchema,
            annotations: { title: "Receive Delivery", readOnlyHint: false, destructiveHint: false, idempotentHint: false },
        },
        async (input) => {
            const limited = await enforceWriteRateLimit(env, caller);
            if (limited) return limited;
            try {
                const res = await forTenant(env, caller.orgId, (client) => receiveDelivery(client, caller.orgId, caller.userId, input));
                emitAuditLog({ userId: caller.userId, orgId: caller.orgId, tool: "receive_delivery", status: "ok", durationMs: 0 });
                return {
                    content: [{ type: "text", text: `Delivery ${input.deliveryId} received for PO ${input.poId} (${res.receivedItems} item(s) stocked at ${input.location}).` }],
                    structuredContent: res,
                };
            } catch (err) {
                emitAuditLog({ userId: caller.userId, orgId: caller.orgId, tool: "receive_delivery", status: "error", durationMs: 0 });
                return { isError: true, content: [{ type: "text", text: (err as Error).message }] };
            }
        },
    );

    // --- Step 11: Per-User Draft Order Tools (Durable Objects) ---
    server.registerTool(
        "add_to_draft",
        {
            title: "Add Item to Draft Order",
            description:
                "Add or increment an item in the signed-in user's persistent draft order stored in their private UserState Durable Object. Survives across chat messages and expires after 24 hours of inactivity. Enforces a 20/min per-user write rate limit.",
            inputSchema: z.object({
                sku: z.string().min(1).describe("Product ID / SKU (e.g., PROD-01)"),
                name: z.string().optional().describe("Optional product display name"),
                quantity: z.number().int().positive().max(10000).describe("Positive integer quantity to add"),
                unitPrice: z.number().nonnegative().optional().describe("Optional unit price preview"),
                customerName: z.string().optional().describe("Optional customer ID or name for this draft"),
                notes: z.string().max(500).optional().describe("Optional order notes"),
            }),
            annotations: {
                title: "Add Item to Draft Order",
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: false,
            },
        },
        async ({ sku, name, quantity, unitPrice, customerName, notes }) => {
            const limited = await enforceWriteRateLimit(env, caller);
            if (limited) return limited;

            const stub = getUserStateStub(env, caller);
            const draft = await stub.addToDraft({
                item: { sku, name, quantity, unitPrice },
                customerName,
                notes,
            });

            return {
                content: [
                    {
                        type: "text",
                        text: `Added ${quantity}x ${name ?? sku} to your draft order. Draft now has ${draft.items.length} line item(s). Updated at ${draft.updatedAt}.`,
                    },
                ],
                structuredContent: draft,
            };
        },
    );

    server.registerTool(
        "view_draft",
        {
            title: "View Draft Order",
            description:
                "View the signed-in user's current draft order stored in their private UserState Durable Object.",
            inputSchema: z.object({}),
            annotations: {
                title: "View Draft Order",
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
        },
        async () => {
            const stub = getUserStateStub(env, caller);
            const draft = await stub.viewDraft();
            if (!draft || draft.items.length === 0) {
                return {
                    content: [{ type: "text", text: "Your draft order is currently empty." }],
                    structuredContent: { empty: true, items: [] },
                };
            }

            const lines = [
                `Current draft order for ${caller.orgName} (updated ${draft.updatedAt}):`,
                ...draft.items.map((i) => `- ${i.sku}${i.name ? ` (${i.name})` : ""}: qty ${i.quantity}`),
                draft.customerName ? `Customer: ${draft.customerName}` : "",
                draft.notes ? `Notes: ${draft.notes}` : "",
            ].filter(Boolean);

            return {
                content: [{ type: "text", text: lines.join("\n") }],
                structuredContent: { empty: false, ...draft },
            };
        },
    );

    server.registerTool(
        "clear_draft",
        {
            title: "Clear Draft Order",
            description:
                "Delete the signed-in user's current draft order from their UserState Durable Object. Enforces a 20/min per-user write rate limit.",
            inputSchema: z.object({
                confirmationToken: z
                    .string()
                    .optional()
                    .describe("Sealed confirmation token returned on the first call to confirm clearing the draft."),
            }),
            annotations: {
                title: "Clear Draft Order",
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: true,
                openWorldHint: false,
            },
        },
        async ({ confirmationToken }) => {
            const limited = await enforceWriteRateLimit(env, caller);
            if (limited) return limited;

            const secret = (env as { BETTER_AUTH_SECRET?: string }).BETTER_AUTH_SECRET || "dev-confirmation-secret";
            if (!confirmationToken) {
                const token = await sealConfirmationState(secret, {
                    orgId: caller.orgId,
                    userId: caller.userId,
                    tool: "clear_draft",
                    args: {},
                });
                emitAuditLog({
                    userId: caller.userId,
                    orgId: caller.orgId,
                    tool: "clear_draft",
                    status: "denied",
                    durationMs: 0,
                });
                return {
                    content: [
                        {
                            type: "text",
                            text: `Confirmation required to clear your draft order. Re-call clear_draft with confirmationToken: ${token}`,
                        },
                    ],
                    structuredContent: { requiresConfirmation: true, confirmationToken: token },
                };
            }

            const verification = await verifyConfirmationState(
                secret,
                confirmationToken,
                {
                    orgId: caller.orgId,
                    userId: caller.userId,
                    tool: "clear_draft",
                    args: {},
                },
            );
            if (!verification.ok) {
                emitAuditLog({
                    userId: caller.userId,
                    orgId: caller.orgId,
                    tool: "clear_draft",
                    status: "denied",
                    durationMs: 0,
                });
                return {
                    isError: true,
                    content: [{ type: "text", text: `Invalid or expired confirmationToken: ${verification.error}` }],
                };
            }

            const stub = getUserStateStub(env, caller);
            const result = await stub.clearDraft();
            emitAuditLog({
                userId: caller.userId,
                orgId: caller.orgId,
                tool: "clear_draft",
                status: "ok",
                durationMs: 0,
            });
            return {
                content: [
                    {
                        type: "text",
                        text: result.cleared
                            ? "Your draft order has been cleared."
                            : "Your draft order was already empty.",
                    },
                ],
                structuredContent: result,
            };
        },
    );

    server.registerTool(
        "submit_draft",
        {
            title: "Submit Draft Order",
            description:
                "Validate the signed-in user's draft order, create the real order in Neon using the same atomic create_order logic, and clear the draft ONLY after the order is saved. Enforces a 20/min per-user write rate limit.",
            inputSchema: z.object({
                orderId: z
                    .string()
                    .regex(/^ORD-[A-Za-z0-9_-]+$/, "orderId must start with ORD- (e.g., ORD-3001)")
                    .optional()
                    .describe("Optional unique orderId starting with ORD-"),
                customerId: z.string().min(1).describe("Existing customer_id in your company (e.g., CUST-01)"),
                orderDate: z
                    .string()
                    .regex(/^\d{4}-\d{2}-\d{2}$/, "orderDate must be YYYY-MM-DD")
                    .optional()
                    .describe("Optional order date (defaults to today)"),
            }),
            annotations: {
                title: "Submit Draft Order",
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: false,
            },
        },
        async ({ orderId, customerId, orderDate }) => {
            const limited = await enforceWriteRateLimit(env, caller);
            if (limited) return limited;

            const stub = getUserStateStub(env, caller);
            const draft = await stub.viewDraft();
            if (!draft || draft.items.length === 0) {
                return {
                    isError: true,
                    content: [{ type: "text", text: "Cannot submit: your draft order is empty. Use add_to_draft first." }],
                };
            }

            const finalOrderId = orderId ?? `ORD-${Date.now().toString().slice(-6)}`;
            const finalOrderDate = orderDate ?? new Date().toISOString().slice(0, 10);

            try {
                const created = await forTenant(env, caller, async (client) => {
                    await ensureCompanySeeded(client, caller.orgId);

                    const custRes = await client.query<{ customer_id: string; name: string }>(
                        "SELECT customer_id, name FROM customers WHERE org_id = $1 AND customer_id = $2",
                        [caller.orgId, customerId],
                    );
                    if ((custRes.rowCount ?? 0) === 0) {
                        throw new Error(`NOT_FOUND: Customer '${customerId}' not found.`);
                    }

                    await client.query(
                        "INSERT INTO orders (org_id, order_id, customer_id, order_date) VALUES ($1, $2, $3, $4::date)",
                        [caller.orgId, finalOrderId, customerId, finalOrderDate],
                    );

                    let grandTotal = 0;
                    for (const item of draft.items) {
                        const prodRes = await client.query<{ product_id: string; catalog_price: string }>(
                            "SELECT product_id, catalog_price FROM products WHERE org_id = $1 AND product_id = $2",
                            [caller.orgId, item.sku],
                        );
                        if ((prodRes.rowCount ?? 0) === 0) {
                            throw new Error(`NOT_FOUND: Product '${item.sku}' not found.`);
                        }
                        const price = prodRes.rows[0].catalog_price;
                        await client.query(
                            `INSERT INTO order_items (org_id, order_id, product_id, unit_price, quantity)
                             VALUES ($1, $2, $3, $4, $5)`,
                            [caller.orgId, finalOrderId, item.sku, price, item.quantity],
                        );
                        grandTotal += Number(price) * item.quantity;
                    }

                    return {
                        orderId: finalOrderId,
                        orderDate: finalOrderDate,
                        customerId,
                        customerName: custRes.rows[0].name,
                        itemCount: draft.items.length,
                        orderTotal: grandTotal.toFixed(2),
                    };
                });

                // Clear draft ONLY after order is safely saved in Neon
                await stub.clearDraft();

                return {
                    content: [
                        {
                            type: "text",
                            text: `Draft submitted! Created order ${created.orderId} for ${created.customerName} on ${created.orderDate}. Total: ${created.orderTotal}. Your draft has been cleared.`,
                        },
                    ],
                    structuredContent: created,
                };
            } catch (err) {
                const msg = err instanceof Error ? err.message : "Failed to submit draft order.";
                return {
                    isError: true,
                    content: [{ type: "text", text: `${msg} (Your draft was preserved so you can fix and retry.)` }],
                };
            }
        },
    );
    
    server.registerTool(
        "bulk_import_orders",
        {
            title: "Bulk Import Orders",
            description:
                "Validate CSV order data (header: orderId,customerId,productId,quantity), create an import job in Neon, queue rows in batches of 50 with the caller's tenant envelope, and return an importId immediately.",
            inputSchema: {
                csv: z
                    .string()
                    .describe("CSV text with header row: orderId,customerId,productId,quantity"),
            },
            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: false,
            },
        },
        async ({ csv }) => {
            try {
                const result = await enqueueBulkImport(env as ImportEnv, caller, csv);
                return {
                    content: [
                        {
                            type: "text",
                            text: JSON.stringify(result, null, 2),
                        },
                    ],
                };
            } catch (err) {
                const msg = err instanceof Error ? err.message : "Failed to enqueue bulk order import.";
                return {
                    isError: true,
                    content: [{ type: "text", text: msg }],
                };
            }
        },
    );

    server.registerTool(
        "get_import_status",
        {
            title: "Get Import Status",
            description:
                "Check progress and failed rows (with reasons) for one of your background bulk order imports.",
            inputSchema: {
                importId: z.string().describe("Import ID returned by bulk_import_orders (e.g. IMP-1234ABCD)"),
            },
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
        },
        async ({ importId }) => {
            try {
                const status = await getImportStatus(env as ImportEnv, caller, importId.trim());
                return {
                    content: [
                        {
                            type: "text",
                            text: JSON.stringify(status, null, 2),
                        },
                    ],
                };
            } catch (err) {
                const msg = err instanceof Error ? err.message : "Failed to load import status.";
                return {
                    isError: true,
                    content: [{ type: "text", text: msg }],
                };
            }
        },
    );

    
    // --- Step 14: Long-Running Work with MCP Tasks ---
    server.registerTool(
        "generate_sales_report",
        {
            title: "Generate Sales Report (MCP Task)",
            description:
                "Start a year-end sales report as a durable MCP Task. Returns a task handle (taskId) immediately. Use tasks_get to track progress, tasks_cancel to terminate, or tasks_update to confirm reports covering more than 12 months.",
            inputSchema: z.object({
                year: z.number().int().min(2020).max(2030).default(2026),
                months: z.number().int().min(1).max(36).default(12).describe("Number of months to include. > 12 triggers input_required confirmation."),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
        },
        async ({ year, months }) => {
            const runId = `RPT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
            await env.SALES_REPORT_WORKFLOW.create({
                id: runId,
                params: {
                    runId,
                    orgId: caller.orgId,
                    createdByUserId: caller.userId,
                    reportYear: year,
                    months,
                    hyperdriveBinding: caller.hyperdriveBinding,
                },
            });
            return {
                content: [
                    {
                        type: "text",
                        text: `Started MCP Task ${runId} for ${caller.orgName} (${year}, ${months} months). Use tasks_get to track progress and retrieve the result.`,
                    },
                ],
                structuredContent: {
                    taskId: runId,
                    status: months > 12 ? "input_required" : "working",
                    reportYear: year,
                    months,
                },
            };
        }
    );

    server.registerTool(
        "tasks_get",
        {
            title: "Get MCP Task Status",
            description: "Read the current status, progress, elicitation prompt, or completed result of an MCP Task owned by your company.",
            inputSchema: z.object({
                taskId: z.string().min(1).describe("Task handle ID returned by generate_sales_report"),
            }),
            annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
        },
        async ({ taskId }) => {
            const res = await handleTasksGet(env, taskId.trim(), caller);
            if (!res.ok) {
                return {
                    isError: true,
                    content: [{ type: "text", text: res.error }],
                };
            }
            return {
                content: [{ type: "text", text: JSON.stringify(res.task, null, 2) }],
                structuredContent: res.task,
            };
        }
    );


    server.registerTool(
        "list_recent_events",
        {
            title: "List Recent Events",
            description: "List recent business events (order.created, sales.threshold_reached) for the authenticated company. Safe fallback for MCP clients that do not yet support the Events extension.",
            inputSchema: z.object({
                limit: z.number().int().min(1).max(50).optional().describe("Maximum events to return (default 20)"),
                eventType: z.enum(["order.created", "sales.threshold_reached"]).optional().describe("Optional filter by event type"),
            }),
        },
        async ({ limit, eventType }, extra) => {
            const tenant = await resolveTenantContext(env as any, caller.userId);
            const events = await listRecentEvents(
                env.SETTINGS_KV,
                tenant.orgId,
                limit ?? 20,
                eventType as EventType | undefined
            );
            return {
                content: [{
                    type: "text",
                    text: JSON.stringify({ orgId: tenant.orgId, count: events.length, events }, null, 2),
                }],
            };
        }
    );

    server.registerTool(
        "events_subscribe",
        {
            title: "Subscribe to Events",
            description: "Subscribe the authenticated user to company events (order.created, sales.threshold_reached). Optional HTTPS webhook URL must not point to local/private addresses.",
            inputSchema: z.object({
                eventTypes: z.array(z.enum(["order.created", "sales.threshold_reached"])).min(1),
                webhookUrl: z.string().url().optional().describe("Optional HTTPS webhook URL"),
            }),
        },
        async ({ eventTypes, webhookUrl }, extra) => {
            const tenant = await resolveTenantContext(env as any, caller.userId);
            if (webhookUrl) {
                const check = validateWebhookUrl(webhookUrl);
                if (!check.ok) {
                    return {
                        isError: true,
                        content: [{ type: "text", text: `Invalid webhookUrl: ${check.error}` }],
                    };
                }
            }
            const subKey = `events:subs:${tenant.orgId}`;
            const raw = await env.SETTINGS_KV.get(subKey);
            const subs: EventSubscription[] = raw ? JSON.parse(raw) : [];
            const subscription: EventSubscription = {
                subscriptionId: `SUB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
                orgId: tenant.orgId,
                userId: tenant.userId,
                eventTypes: eventTypes as EventType[],
                webhookUrl,
                webhookSecret: webhookUrl ? crypto.randomUUID().replace(/-/g, "") : undefined,
                createdAt: new Date().toISOString(),
            };
            const filtered = subs.filter((s) => s.userId !== tenant.userId);
            await env.SETTINGS_KV.put(subKey, JSON.stringify([...filtered, subscription]));
            return {
                content: [{
                    type: "text",
                    text: JSON.stringify({
                        subscribed: true,
                        subscriptionId: subscription.subscriptionId,
                        orgId: subscription.orgId,
                        eventTypes: subscription.eventTypes,
                        webhookConfigured: Boolean(webhookUrl),
                    }, null, 2),
                }],
            };
        }
    );

    server.registerTool(
        "events_emit_test",
        {
            title: "Emit Test Event",
            description: "Emit a test order.created or sales.threshold_reached event for the authenticated company to verify event tracking and deduplication.",
            inputSchema: z.object({
                type: z.enum(["order.created", "sales.threshold_reached"]),
                orderId: z.string().optional(),
                total: z.number().optional(),
                customerName: z.string().optional(),
                month: z.string().optional(),
                threshold: z.number().optional(),
            }),
        },
        async ({ type, orderId, total, customerName, month, threshold }, extra) => {
            const tenant = await resolveTenantContext(env as any, caller.userId);
            if (type === "order.created") {
                const evt = {
                    eventId: createEventId(),
                    type: "order.created" as const,
                    occurredAt: new Date().toISOString(),
                    tenant: { orgId: tenant.orgId, userId: tenant.userId },
                    data: {
                        orderId: orderId ?? `ORD-TEST-${Date.now().toString().slice(-4)}`,
                        total: total ?? 45000,
                        customerName: customerName ?? "Test Customer",
                    },
                };
                const res = await recordEvent(env.SETTINGS_KV, evt);
                return { content: [{ type: "text", text: JSON.stringify({ emitted: true, ...res, event: evt }, null, 2) }] };
            } else {
                const evt = await checkAndEmitSalesThreshold(
                    env.SETTINGS_KV,
                    { orgId: tenant.orgId, userId: tenant.userId },
                    month ?? "2026-12",
                    total ?? 314700,
                    threshold ?? 300000
                );
                return {
                    content: [{
                        type: "text",
                        text: JSON.stringify({
                            emitted: Boolean(evt),
                            note: evt ? "Threshold crossed event recorded." : "Threshold already sent or not crossed.",
                            event: evt,
                        }, null, 2),
                    }],
                };
            }
        }
    );

    server.registerTool(
        "tasks_cancel",
        {
            title: "Cancel MCP Task",
            description: "Cancel a running MCP Task and terminate its underlying Cloudflare Workflow instance.",
            inputSchema: z.object({
                taskId: z.string().min(1).describe("Task handle ID to cancel"),
            }),
            annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
        },
        async ({ taskId }) => {
            const isAdmin = caller.role === "admin" || caller.role === "owner";
            const res = await handleTasksCancel(env, taskId.trim(), caller.userId, caller, isAdmin);
            emitAuditLog({
                userId: caller.userId,
                orgId: caller.orgId,
                tool: "tasks_cancel",
                status: res.ok ? "ok" : "error",
                durationMs: 0,
            });
            if (!res.ok) {
                return {
                    isError: true,
                    content: [{ type: "text", text: res.error }],
                };
            }
            return {
                content: [{ type: "text", text: `Task ${res.task.taskId} cancelled.` }],
                structuredContent: res.task,
            };
        }
    );

    server.registerTool(
        "tasks_update",
        {
            title: "Update MCP Task (Elicitation Response)",
            description: "Respond to a task in input_required status (confirm or cancel a large report > 12 months).",
            inputSchema: z.object({
                taskId: z.string().min(1).describe("Task handle ID waiting for input"),
                action: z.enum(["confirm", "cancel"]),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
        },
        async ({ taskId, action }) => {
            const res = await handleTasksUpdate(env, taskId.trim(), caller.userId, caller, action);
            if (!res.ok) {
                return {
                    isError: true,
                    content: [{ type: "text", text: res.error }],
                };
            }
            return {
                content: [{ type: "text", text: `Task ${res.task.taskId} updated: ${res.task.message}` }],
                structuredContent: res.task,
            };
        }
    );

    // --- Step 13: Durable Jobs with Cloudflare Workflows ---
    server.registerTool(
        "start_sales_report",
        {
            title: "Start Year-End Sales Report",
            description:
                "Start a durable Cloudflare Workflow that builds a year-end sales report for the signed-in company and waits for manager approval before publishing. Returns a runId immediately.",
            inputSchema: z.object({
                year: z.number().int().min(2020).max(2030).default(2026).describe("Report year (e.g., 2026)"),
            }),
            annotations: {
                title: "Start Year-End Sales Report",
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: false,
            },
        },
        async ({ year }) => {
            const runId = `RPT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
            const wf = env.SALES_REPORT_WORKFLOW as Workflow;
            await wf.create({
                id: runId,
                params: {
                    orgId: caller.orgId,
                    orgName: caller.orgName,
                    userId: caller.userId,
                    role: caller.role,
                    tier: caller.tier,
                    hyperdriveBinding: caller.hyperdriveBinding,
                    year,
                },
            });

            return {
                content: [
                    {
                        type: "text",
                        text: `Started sales report workflow for ${caller.orgName} (${year}). Run ID: ${runId}. Use get_report_status to check progress.`,
                    },
                ],
                structuredContent: {
                    runId,
                    orgId: caller.orgId,
                    year,
                    status: "queued",
                },
            };
        },
    );

    server.registerTool(
        "get_report_status",
        {
            title: "Get Sales Report Status",
            description:
                "Check the status and summary of a sales report Workflow run owned by your company.",
            inputSchema: z.object({
                runId: z.string().min(1).describe("Run ID returned by start_sales_report (e.g., RPT-1234ABCD)"),
            }),
            annotations: {
                title: "Get Sales Report Status",
                readOnlyHint: true,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
            },
        },
        async ({ runId }) => {
            const cleanId = runId.trim();
            const row = await forTenant(env, caller, async (client) => {
                // sales_reports table created via owner migration
                const res = await client.query<{
                    run_id: string;
                    report_year: number;
                    status: string;
                    summary_json: unknown;
                    approved_by_user_id: string | null;
                    decision_reason: string | null;
                    updated_at: string;
                }>(
                    `SELECT run_id, report_year, status, summary_json, approved_by_user_id, decision_reason, updated_at::text
                     FROM sales_reports
                     WHERE org_id = $1 AND run_id = $2
                     LIMIT 1`,
                    [caller.orgId, cleanId],
                );
                return res.rows[0] ?? null;
            });

            if (!row) {
                return {
                    isError: true,
                    content: [
                        {
                            type: "text",
                            text: `No report found for run ID '${cleanId}' in ${caller.orgName}. It may still be starting or belong to another company.`,
                        },
                    ],
                };
            }

            return {
                content: [
                    {
                        type: "text",
                        text: JSON.stringify(row, null, 2),
                    },
                ],
                structuredContent: row,
            };
        },
    );

    server.registerTool(
        "approve_report",
        {
            title: "Approve or Reject Sales Report (Admin Only)",
            description:
                "Approve or reject a sales report Workflow run that is waiting for manager approval. Requires admin role in the active company.",
            inputSchema: z.object({
                runId: z.string().min(1).describe("Run ID returned by start_sales_report"),
                decision: z.enum(["approved", "rejected"]).default("approved"),
                note: z.string().max(300).optional(),
            }),
            annotations: {
                title: "Approve or Reject Sales Report (Admin Only)",
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: false,
            },
        },
        async ({ runId, decision, note }) => {
            const freshCaller = await resolveTenantContext(env, caller.userId, caller.orgId);
            assertAdminRole(freshCaller, "approve sales reports");

            const cleanId = runId.trim();
            const exists = await forTenant(env, freshCaller, async (client) => {
                const res = await client.query(
                    `SELECT 1 FROM sales_reports WHERE org_id = $1 AND run_id = $2 LIMIT 1`,
                    [freshCaller.orgId, cleanId],
                );
                return (res.rowCount ?? 0) > 0;
            });

            if (!exists) {
                return {
                    isError: true,
                    content: [
                        {
                            type: "text",
                            text: `Report '${cleanId}' not found for ${freshCaller.orgName}.`,
                        },
                    ],
                };
            }

            const wf = env.SALES_REPORT_WORKFLOW as Workflow;
            const instance = await wf.get(cleanId);
            await instance.sendEvent({
                type: "report_approval",
                payload: {
                    approverUserId: freshCaller.userId,
                    decision,
                    note,
                },
            });

            return {
                content: [
                    {
                        type: "text",
                        text: `Sent '${decision}' event to report ${cleanId}. Use get_report_status to confirm the final state.`,
                    },
                ],
                structuredContent: {
                    runId: cleanId,
                    decision,
                    approverUserId: freshCaller.userId,
                },
            };
        },
    );

    return server;
}

const CORS_HEADERS: Record<string, string> = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
	"Access-Control-Allow-Headers":
		"Content-Type, Authorization, MCP-Protocol-Version, Mcp-Session-Id",
	"Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
};

function withCors(res: Response): Response {
	const headers = new Headers(res.headers);
	for (const [k, v] of Object.entries(CORS_HEADERS)) {
		if (!headers.has(k)) {
			headers.set(k, v);
		}
	}
	return new Response(res.body, {
		status: res.status,
		statusText: res.statusText,
		headers,
	});
}

export default {
    async queue(batch: MessageBatch<OrderImportMessage>, env: Env): Promise<void> {
        if (batch.queue.endsWith("-dlq")) {
            await handleOrderImportDlq(batch, env as ImportEnv);
            return;
        }
        await handleOrderImportQueue(batch, env as ImportEnv);
    },
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		if (request.method === "OPTIONS") {
			return new Response(null, { status: 204, headers: CORS_HEADERS });
		}

		const url = new URL(request.url);
		const auth = createAuth(env, request.url);
		const baseURL = resolveBaseUrl(env, request.url);
		const resource = resolveMcpResourceUrl(env, request.url);

		if (url.pathname === "/login" && request.method === "GET") {
			return renderLoginPage(url.search);
		}

		if (url.pathname === "/consent" && request.method === "GET") {
			const session = await auth.api.getSession({ headers: request.headers }).catch(() => null);
			const companies = session?.user?.id ? await listUserCompanies(env, session.user.id) : [];
			return renderConsentPage(url.searchParams, companies);
		}

		if (url.pathname === "/api/tenant/select-company" && request.method === "POST") {
			const session = await auth.api.getSession({ headers: request.headers }).catch(() => null);
			if (!session?.user?.id) {
				return new Response(JSON.stringify({ error: "Not signed in" }), { status: 401 });
			}
			const body = (await request.json().catch(() => ({}))) as { orgId?: string };
			if (!body.orgId) {
				return new Response(JSON.stringify({ error: "Missing orgId" }), { status: 400 });
			}
			// Verify user actually belongs to orgId before saving selection
			await resolveTenantContext(env, session.user.id, body.orgId);
			if (env.SETTINGS_KV) {
				await env.SETTINGS_KV.put(`oauth_org:${session.user.id}`, body.orgId, {
					expirationTtl: 3600,
				});
			}
			return new Response(JSON.stringify({ ok: true, orgId: body.orgId }), {
				status: 200,
				headers: { "content-type": "application/json" },
			});
		}

		if (url.pathname === "/accept-invite" && request.method === "GET") {
			const session = await auth.api.getSession({ headers: request.headers }).catch(() => null);
			if (!session?.user?.email) {
				return Response.redirect(
					`${baseURL}/login?redirect=${encodeURIComponent("/accept-invite")}`,
					302,
				);
			}
			const invitesRes = await env.AUTH_DB.prepare(
				`SELECT i.id, i.organizationId, o.name AS organizationName, i.email, i.role, i.expiresAt
                 FROM invitation i
                 JOIN organization o ON o.id = i.organizationId
                 WHERE LOWER(i.email) = LOWER(?1) AND i.status = 'pending'`,
			)
				.bind(session.user.email)
				.all<PendingInvite>();
			return renderAcceptInvitePage(session.user.email, invitesRes.results ?? []);
		}

		if (url.pathname === "/api/tenant/accept-invite" && request.method === "POST") {
			const session = await auth.api.getSession({ headers: request.headers }).catch(() => null);
			if (!session?.user?.id || !session?.user?.email) {
				return new Response(JSON.stringify({ error: "Sign in required." }), { status: 401 });
			}
			const body = (await request.json().catch(() => ({}))) as { invitationId?: string };
			if (!body.invitationId) {
				return new Response(JSON.stringify({ error: "Missing invitationId." }), { status: 400 });
			}

			const invite = await env.AUTH_DB.prepare(
				`SELECT i.id, i.organizationId, o.name AS organizationName, i.email, i.role, i.status, i.expiresAt
                 FROM invitation i
                 JOIN organization o ON o.id = i.organizationId
                 WHERE i.id = ?1 LIMIT 1`,
			)
				.bind(body.invitationId)
				.first<PendingInvite & { status: string }>();

			if (!invite || invite.status !== "pending") {
				return new Response(JSON.stringify({ error: "Invitation not found or already used." }), {
					status: 404,
				});
			}

			// Enforce matching email address
			if (invite.email.toLowerCase() !== session.user.email.toLowerCase()) {
				return new Response(
					JSON.stringify({ error: "Signed-in email does not match invitation recipient." }),
					{ status: 403 },
				);
			}

			const memberId = `mem_${crypto.randomUUID().slice(0, 12)}`;
			const now = new Date().toISOString();
			await env.AUTH_DB.prepare(
				`INSERT INTO member (id, organizationId, userId, role, createdAt)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT DO NOTHING`,
			)
				.bind(memberId, invite.organizationId, session.user.id, invite.role, now)
				.run();

			await env.AUTH_DB.prepare(`UPDATE invitation SET status = 'accepted' WHERE id = ?1`)
				.bind(invite.id)
				.run();

			return new Response(
				JSON.stringify({
					ok: true,
					organizationId: invite.organizationId,
					organizationName: invite.organizationName,
					role: invite.role,
				}),
				{ status: 200, headers: { "content-type": "application/json" } },
			);
		}

		const issuer = `${baseURL}/api/auth`;
		const asMetadataPaths = new Set([
			"/.well-known/oauth-authorization-server",
			"/.well-known/oauth-authorization-server/api/auth",
			"/.well-known/openid-configuration",
			"/.well-known/openid-configuration/api/auth",
			"/api/auth/.well-known/openid-configuration",
			"/api/auth/.well-known/oauth-authorization-server",
		]);

		if (asMetadataPaths.has(url.pathname) && request.method === "GET") {
			const metadata = {
				issuer,
				authorization_endpoint: `${issuer}/oauth2/authorize`,
				token_endpoint: `${issuer}/oauth2/token`,
				jwks_uri: `${issuer}/jwks`,
				registration_endpoint: `${issuer}/oauth2/register`,
				introspection_endpoint: `${issuer}/oauth2/introspect`,
				revocation_endpoint: `${issuer}/oauth2/revoke`,
				userinfo_endpoint: `${issuer}/oauth2/userinfo`,
				end_session_endpoint: `${issuer}/oauth2/end-session`,
				scopes_supported: ["openid", "profile", "email", "offline_access"],
				response_types_supported: ["code"],
				response_modes_supported: ["query"],
				grant_types_supported: ["authorization_code", "client_credentials", "refresh_token"],
				token_endpoint_auth_methods_supported: [
					"none",
					"client_secret_basic",
					"client_secret_post",
					"private_key_jwt",
				],
				code_challenge_methods_supported: ["S256"],
				client_id_metadata_document_supported: true,
				authorization_response_iss_parameter_supported: true,
			};
			return withCors(
				new Response(JSON.stringify(metadata), {
					status: 200,
					headers: { "content-type": "application/json" },
				}),
			);
		}

		if (
			(url.pathname === "/.well-known/oauth-protected-resource" ||
				url.pathname === "/.well-known/oauth-protected-resource/mcp") &&
			request.method === "GET"
		) {
			return withCors(
				new Response(
					JSON.stringify({
						resource,
						authorization_servers: [issuer],
						bearer_methods_supported: ["header"],
					}),
					{
						status: 200,
						headers: { "content-type": "application/json" },
					},
				),
			);
		}

		if (url.pathname.startsWith("/api/auth") || url.pathname === "/jwks") {
			const res = await auth.handler(request);
			return withCors(res);
		}

		if (url.pathname === "/mcp") {
			const protectedMcp = requireMcpAuth(
				auth,
				async (req, claims) => {
					const userId = claims.sub;
					if (!userId) {
						return new Response(
							JSON.stringify({
								jsonrpc: "2.0",
								error: { code: -32001, message: "Token missing subject (sub) claim." },
								id: null,
							}),
							{
								status: 401,
								headers: { "content-type": "application/json" },
							},
						);
					}

					const selectedOrgId = env.SETTINGS_KV
						? await env.SETTINGS_KV.get(`oauth_org:${userId}`)
						: null;

					let caller: TenantContext;
					try {
						caller = await resolveTenantContext(env, userId, selectedOrgId, (orgId) =>
							lookupTenantRegistry(env, orgId),
						);
					} catch (err) {
						const msg = err instanceof Error ? err.message : "Forbidden";
						return new Response(
							JSON.stringify({
								jsonrpc: "2.0",
								error: { code: -32003, message: msg },
								id: null,
							}),
							{
								status: 403,
								headers: { "content-type": "application/json" },
							},
						);
					}

					const handler = createMcpHandler(() => createServer(env, caller, baseURL), {
						route: "/mcp",
					});
					return handler(req, env, ctx);
				},
				{
					issuer,
					resource,
				},
			);

			const res = await protectedMcp(request);
			return withCors(res);
		}

		return withCors(
			new Response(
				"Stockroom Sales MCP server (Step 13  |  Durable Jobs with Cloudflare Workflows) is running at /mcp",
				{
					status: 200,
					headers: { "content-type": "text/plain; charset=utf-8" },
				},
			),
		);
	},
};