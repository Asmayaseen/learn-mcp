CREATE TABLE IF NOT EXISTS staging.sales_1nf (
	org_id TEXT NOT NULL,
	order_id TEXT NOT NULL,
	product_id TEXT NOT NULL,
	order_date DATE NOT NULL,
	customer_id TEXT NOT NULL,
	customer_name TEXT NOT NULL,
	customer_email TEXT NOT NULL,
	customer_city TEXT NOT NULL,
	product_name TEXT NOT NULL,
	category_name TEXT NOT NULL,
	unit_price NUMERIC(10, 2) NOT NULL,
	quantity INTEGER NOT NULL CHECK (quantity > 0),
	PRIMARY KEY (org_id, order_id, product_id)
);

INSERT INTO staging.sales_1nf
SELECT
	org_id, order_id, product_id, order_date,
	customer_id, customer_name, customer_email, customer_city,
	product_name, category_name, unit_price, quantity
FROM staging.flat_sales
WHERE product_id NOT LIKE '%,%';

INSERT INTO staging.sales_1nf VALUES
	('demo_org', 'ORD-1007', 'PROD-02', '2026-04-27', 'CUST-01', 'Karachi Foods', 'orders@karachifoods.pk', 'Karachi', 'Turmeric Powder 5kg', 'Spices', 1950.00, 5),
	('demo_org', 'ORD-1007', 'PROD-04', '2026-04-27', 'CUST-01', 'Karachi Foods', 'orders@karachifoods.pk', 'Karachi', 'Basmati Rice 25kg', 'Grains', 6800.00, 5);