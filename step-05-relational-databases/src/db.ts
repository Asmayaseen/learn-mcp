import { Client } from "pg";

export async function withPgClient<T>(
	databaseUrl: string,
	fn: (client: Client) => Promise<T>,
): Promise<T> {
	const client = new Client({ connectionString: databaseUrl });
	client.on("error", (err) => {
		console.error("Postgres client error:", err);
	});
	await client.connect();
	try {
		return await fn(client);
	} finally {
		await client.end().catch(() => {});
	}
}

export async function ensureCompanySeeded(client: Client, orgId: string): Promise<void> {
	const existing = await client.query("SELECT 1 FROM customers WHERE org_id = $1 LIMIT 1", [orgId]);
	if ((existing.rowCount ?? 0) > 0) return;

	await client.query(
		`INSERT INTO staging.flat_sales (
			org_id, order_id, order_date, customer_id, customer_name, customer_email, customer_city,
			product_id, product_name, category_name, unit_price, quantity
		)
		SELECT $1, order_id, order_date, customer_id, customer_name, customer_email, customer_city,
		       product_id, product_name, category_name, unit_price, quantity
		FROM staging.flat_sales WHERE org_id = 'demo_org'`,
		[orgId],
	);

	await client.query(
		`INSERT INTO customers (org_id, customer_id, name, email, city)
		 SELECT $1, customer_id, name, email, city FROM customers WHERE org_id = 'demo_org'
		 ON CONFLICT DO NOTHING`,
		[orgId],
	);

	await client.query(
		`INSERT INTO categories (org_id, category_id, name)
		 SELECT $1, category_id, name FROM categories WHERE org_id = 'demo_org'
		 ON CONFLICT DO NOTHING`,
		[orgId],
	);

	await client.query(
		`INSERT INTO products (org_id, product_id, category_id, name, catalog_price)
		 SELECT $1, product_id, category_id, name, catalog_price FROM products WHERE org_id = 'demo_org'
		 ON CONFLICT DO NOTHING`,
		[orgId],
	);

	await client.query(
		`INSERT INTO orders (org_id, order_id, customer_id, order_date)
		 SELECT $1, order_id, customer_id, order_date FROM orders WHERE org_id = 'demo_org'
		 ON CONFLICT DO NOTHING`,
		[orgId],
	);

	await client.query(
		`INSERT INTO order_items (org_id, order_id, product_id, unit_price, quantity)
		 SELECT $1, order_id, product_id, unit_price, quantity FROM order_items WHERE org_id = 'demo_org'
		 ON CONFLICT DO NOTHING`,
		[orgId],
	);
}