import { Client } from "pg";
import type { TenantContext, TenantTier } from "./tenant.ts";

export interface DbEnv {
	HYPERDRIVE?: { connectionString: string };
	HYPERDRIVE_ENTERPRISE?: { connectionString: string };
	DATABASE_URL?: string;
}

export function resolveConnectionString(
	env: DbEnv,
	tier: TenantTier = "shared",
	bindingName: "HYPERDRIVE" | "HYPERDRIVE_ENTERPRISE" = "HYPERDRIVE",
): string {
	if (tier === "enterprise" || bindingName === "HYPERDRIVE_ENTERPRISE") {
		if (env.HYPERDRIVE_ENTERPRISE?.connectionString) {
			return env.HYPERDRIVE_ENTERPRISE.connectionString;
		}
	}
	if (env.HYPERDRIVE?.connectionString) {
		return env.HYPERDRIVE.connectionString;
	}
	if (env.DATABASE_URL) {
		return env.DATABASE_URL;
	}
	throw new Error("Neither HYPERDRIVE nor DATABASE_URL binding is configured.");
}

export async function withPgClient<T>(
	connectionString: string,
	fn: (client: Client) => Promise<T>,
): Promise<T> {
	const client = new Client({ connectionString });
	client.on("error", () => {
		// Suppress raw error logging to avoid leaking row values
	});
	await client.connect();
	try {
		return await fn(client);
	} finally {
		await client.end().catch(() => {});
	}
}

export async function lookupTenantRegistry(
	env: DbEnv,
	orgId: string,
): Promise<{ tier: TenantTier; hyperdriveBinding: "HYPERDRIVE" | "HYPERDRIVE_ENTERPRISE" } | null> {
	const connStr = resolveConnectionString(env, "shared", "HYPERDRIVE");
	return withPgClient(connStr, async (client) => {
		const res = await client.query<{
			tier: TenantTier;
			hyperdrive_binding: "HYPERDRIVE" | "HYPERDRIVE_ENTERPRISE";
		}>("SELECT tier, hyperdrive_binding FROM tenants WHERE org_id = $1 LIMIT 1", [orgId]);
		if ((res.rowCount ?? 0) === 0) return null;
		return {
			tier: res.rows[0].tier,
			hyperdriveBinding: res.rows[0].hyperdrive_binding,
		};
	});
}

export async function registerTenantTier(
	env: DbEnv,
	orgId: string,
	name: string,
	tier: TenantTier,
): Promise<void> {
	const hyperdriveBinding = tier === "enterprise" ? "HYPERDRIVE_ENTERPRISE" : "HYPERDRIVE";
	const sharedConn = resolveConnectionString(env, "shared", "HYPERDRIVE");
	await withPgClient(sharedConn, async (client) => {
		await client.query(
			`INSERT INTO tenants (org_id, name, tier, hyperdrive_binding)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (org_id) DO UPDATE
             SET name = EXCLUDED.name,
                 tier = EXCLUDED.tier,
                 hyperdrive_binding = EXCLUDED.hyperdrive_binding`,
			[orgId, name, tier, hyperdriveBinding],
		);
	});

	if (tier === "enterprise") {
		const entConn = resolveConnectionString(env, "enterprise", "HYPERDRIVE_ENTERPRISE");
		await withPgClient(entConn, async (client) => {
			await client.query(
				`INSERT INTO tenants (org_id, name, tier, hyperdrive_binding)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT (org_id) DO UPDATE
                 SET name = EXCLUDED.name,
                     tier = EXCLUDED.tier,
                     hyperdrive_binding = EXCLUDED.hyperdrive_binding`,
				[orgId, name, tier, hyperdriveBinding],
			);
		});
	}
}

export async function forTenant<T>(
	env: DbEnv,
	tenantOrOrgId: Pick<TenantContext, "orgId" | "tier" | "hyperdriveBinding"> | string,
	fn: (client: Client) => Promise<T>,
): Promise<T> {
	const orgId = typeof tenantOrOrgId === "string" ? tenantOrOrgId : tenantOrOrgId.orgId;
	const tier: TenantTier = typeof tenantOrOrgId === "string" ? "shared" : tenantOrOrgId.tier;
	const binding =
		typeof tenantOrOrgId === "string" ? "HYPERDRIVE" : tenantOrOrgId.hyperdriveBinding;

	if (!orgId || !orgId.trim()) {
		throw new Error("Tenant context missing.");
	}

	const connStr = resolveConnectionString(env, tier, binding);
	return withPgClient(connStr, async (client) => {
		await client.query("BEGIN");
		try {
			await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
			const result = await fn(client);
			await client.query("COMMIT");
			return result;
		} catch (err) {
			await client.query("ROLLBACK").catch(() => {});
			throw err;
		}
	});
}

export async function ensureCompanySeeded(client: Client, orgId: string): Promise<void> {
	const existing = await client.query("SELECT 1 FROM customers WHERE org_id = $1 LIMIT 1", [orgId]);
	if ((existing.rowCount ?? 0) > 0) return;

	// Temporarily read demo_org template rows inside this transaction, then restore caller orgId
	await client.query("SELECT set_config('app.tenant_id', 'demo_org', true)");
	const demoCustomers = await client.query(
		"SELECT customer_id, name, email, city FROM customers WHERE org_id = 'demo_org'",
	);
	const demoCategories = await client.query(
		"SELECT category_id, name FROM categories WHERE org_id = 'demo_org'",
	);
	const demoProducts = await client.query(
		"SELECT product_id, category_id, name, catalog_price, description, description_embedding::text AS description_embedding FROM products WHERE org_id = 'demo_org'",
	);
	const demoOrders = await client.query(
		"SELECT order_id, customer_id, order_date FROM orders WHERE org_id = 'demo_org'",
	);
	const demoItems = await client.query(
		"SELECT order_id, product_id, unit_price, quantity FROM order_items WHERE org_id = 'demo_org'",
	);
	const demoFlat = await client.query(
		`SELECT order_id, order_date, customer_id, customer_name, customer_email, customer_city,
                product_id, product_name, category_name, unit_price, quantity
         FROM staging.flat_sales WHERE org_id = 'demo_org'`,
	);

	// Restore tenant scope before inserting
	await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);

	for (const r of demoFlat.rows) {
		await client.query(
			`INSERT INTO staging.flat_sales (
                org_id, order_id, order_date, customer_id, customer_name, customer_email, customer_city,
                product_id, product_name, category_name, unit_price, quantity
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
			[
				orgId,
				r.order_id,
				r.order_date,
				r.customer_id,
				r.customer_name,
				r.customer_email,
				r.customer_city,
				r.product_id,
				r.product_name,
				r.category_name,
				r.unit_price,
				r.quantity,
			],
		);
	}

	for (const r of demoCustomers.rows) {
		await client.query(
			`INSERT INTO customers (org_id, customer_id, name, email, city)
             VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
			[orgId, r.customer_id, r.name, r.email, r.city],
		);
	}

	for (const r of demoCategories.rows) {
		await client.query(
			`INSERT INTO categories (org_id, category_id, name)
             VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
			[orgId, r.category_id, r.name],
		);
	}

	for (const r of demoProducts.rows) {
		await client.query(
			`INSERT INTO products (org_id, product_id, category_id, name, catalog_price, description, description_embedding)
             VALUES ($1, $2, $3, $4, $5, $6, $7::vector) ON CONFLICT DO NOTHING`,
			[orgId, r.product_id, r.category_id, r.name, r.catalog_price, r.description ?? null, r.description_embedding ?? null],
		);
	}

	for (const r of demoOrders.rows) {
		await client.query(
			`INSERT INTO orders (org_id, order_id, customer_id, order_date)
             VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
			[orgId, r.order_id, r.customer_id, r.order_date],
		);
	}

	for (const r of demoItems.rows) {
		await client.query(
			`INSERT INTO order_items (org_id, order_id, product_id, unit_price, quantity)
             VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
			[orgId, r.order_id, r.product_id, r.unit_price, r.quantity],
		);
	}

	await client.query(
		`INSERT INTO company_settings (org_id) VALUES ($1) ON CONFLICT (org_id) DO NOTHING`,
		[orgId],
	);
}
