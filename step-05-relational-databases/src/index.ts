import { requireMcpAuth } from "@better-auth/mcp";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { createAuth, resolveBaseUrl, resolveMcpResourceUrl } from "./auth.ts";
import { ensureCompanySeeded, withPgClient } from "./db.ts";
import { renderConsentPage, renderLoginPage } from "./pages.ts";

interface CallerContext {
	userId: string;
	orgId: string;
	orgName: string;
	role: string;
}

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

async function resolveCallerContext(env: Env, userId: string): Promise<CallerContext> {
	const row = await env.AUTH_DB.prepare(
		`SELECT m.organizationId AS orgId, m.role AS role, o.name AS orgName
		 FROM member m
		 JOIN organization o ON o.id = m.organizationId
		 WHERE m.userId = ?1
		 ORDER BY m.createdAt ASC
		 LIMIT 1`,
	)
		.bind(userId)
		.first<{ orgId: string; role: string; orgName: string }>();

	if (!row) {
		throw new Error("Authenticated user does not belong to an active company.");
	}

	return {
		userId,
		orgId: row.orgId,
		orgName: row.orgName,
		role: row.role,
	};
}

function createServer(env: Env, caller: CallerContext): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-05",
		version: "1.0.0",
	});

	server.registerTool(
		"describe_schema",
		{
			title: "Describe Sales Schema",
			description:
				"Inspect the normalized 3NF sales database schema (tables, columns, primary keys, foreign keys, and tenant org_id isolation) and how it evolved from staging.flat_sales.",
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
			const tables = await withPgClient(env.DATABASE_URL, async (client) => {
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
					   AND table_name IN ('customers', 'categories', 'products', 'orders', 'order_items', 'flat_sales')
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
				`Normalized 3NF Tables (all keyed with composite tenant key org_id):`,
				...Object.entries(grouped).map(([tbl, cols]) => `- ${tbl}: ${cols.join(", ")}`),
				`Design Notes:`,
				`- Primary Keys: customers(org_id, customer_id), categories(org_id, category_id), products(org_id, product_id), orders(org_id, order_id), order_items(org_id, order_id, product_id).`,
				`- Copy on purpose: order_items.unit_price preserves historical sale price when products.catalog_price changes.`,
			];

			return {
				content: [{ type: "text", text: lines.join("\n") }],
				structuredContent: { company: caller.orgName, tables: grouped },
			};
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
			const rows = await withPgClient(env.DATABASE_URL, async (client) => {
				await ensureCompanySeeded(client, caller.orgId);
				const res = await client.query(spec.sql, [caller.orgId]);
				return res.rows;
			});

			const formatted =
				rows.length === 0
					? "No rows returned."
					: rows.map((r) => JSON.stringify(r)).join("\n");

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
				"Compare staging.flat_sales against the normalized 3NF schema for the signed-in company, highlighting 1NF multi-value cells, conflicting customer cities, and update anomalies.",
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
			const result = await withPgClient(env.DATABASE_URL, async (client) => {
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

	return server;
}

const CORS_HEADERS: Record<string, string> = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
	"Access-Control-Allow-Headers": "Content-Type, Authorization, MCP-Protocol-Version, Mcp-Session-Id",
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
			return renderConsentPage(url.searchParams);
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

					const caller = await resolveCallerContext(env, userId);
					const handler = createMcpHandler(() => createServer(env, caller), {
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
				"Stockroom Sales MCP server (Step 05 — Neon Postgres 3NF + Better Auth) is running at /mcp",
				{
					status: 200,
					headers: { "content-type": "text/plain; charset=utf-8" },
				},
			),
		);
	},
};