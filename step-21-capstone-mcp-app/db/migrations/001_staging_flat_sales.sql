CREATE SCHEMA IF NOT EXISTS staging;

CREATE TABLE IF NOT EXISTS staging.flat_sales (
	row_id SERIAL PRIMARY KEY,
	org_id TEXT NOT NULL,
	order_id TEXT NOT NULL,
	order_date DATE NOT NULL,
	customer_id TEXT NOT NULL,
	customer_name TEXT NOT NULL,
	customer_email TEXT NOT NULL,
	customer_city TEXT NOT NULL,
	product_id TEXT NOT NULL,
	product_name TEXT NOT NULL,
	category_name TEXT NOT NULL,
	unit_price NUMERIC(10, 2) NOT NULL,
	quantity INTEGER NOT NULL
);

INSERT INTO staging.flat_sales (
	org_id, order_id, order_date, customer_id, customer_name, customer_email, customer_city,
	product_id, product_name, category_name, unit_price, quantity
) VALUES
	('demo_org', 'ORD-1001', '2026-01-12', 'CUST-01', 'Karachi Foods', 'orders@karachifoods.pk', 'Karachi', 'PROD-01', 'Red Chili Powder 5kg', 'Spices', 2400.00, 10),
	('demo_org', 'ORD-1001', '2026-01-12', 'CUST-01', 'Karachi Foods', 'orders@karachifoods.pk', 'Karachi', 'PROD-02', 'Turmeric Powder 5kg', 'Spices', 1950.00, 8),
	('demo_org', 'ORD-1002', '2026-02-05', 'CUST-01', 'Karachi Foods', 'orders@karachifoods.pk', 'Lahore', 'PROD-01', 'Red Chili Powder 5kg', 'Spices', 2400.00, 15),
	('demo_org', 'ORD-1003', '2026-02-18', 'CUST-02', 'Mehran Bakers', 'supply@mehranbakers.pk', 'Karachi', 'PROD-03', 'Fine Pastry Flour 20kg', 'Baking', 3200.00, 12),
	('demo_org', 'ORD-1004', '2026-03-09', 'CUST-03', 'Indus Grocers', 'buy@indusgrocers.pk', 'Hyderabad', 'PROD-04', 'Basmati Rice 25kg', 'Grains', 6800.00, 6),
	('demo_org', 'ORD-1005', '2026-03-22', 'CUST-02', 'Mehran Bakers', 'supply@mehranbakers.pk', 'Karachi', 'PROD-05', 'Unsalted Butter 10kg', 'Dairy', 8900.00, 4),
	('demo_org', 'ORD-1006', '2026-04-14', 'CUST-04', 'Clifton Mart', 'procurement@cliftonmart.pk', 'Karachi', 'PROD-01', 'Red Chili Powder 5kg', 'Spices', 2500.00, 20),
	('demo_org', 'ORD-1007', '2026-04-27', 'CUST-01', 'Karachi Foods', 'orders@karachifoods.pk', 'Karachi', 'PROD-02, PROD-04', 'Turmeric Powder 5kg, Basmati Rice 25kg', 'Spices', 8750.00, 5);