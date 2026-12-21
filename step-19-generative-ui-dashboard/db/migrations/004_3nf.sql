DROP TABLE IF EXISTS order_items, orders, products, categories, customers CASCADE;
CREATE TABLE IF NOT EXISTS customers (
	org_id TEXT NOT NULL,
	customer_id TEXT NOT NULL,
	name TEXT NOT NULL,
	email TEXT NOT NULL,
	city TEXT NOT NULL,
	PRIMARY KEY (org_id, customer_id),
	UNIQUE (org_id, email)
);

CREATE TABLE IF NOT EXISTS categories (
	org_id TEXT NOT NULL,
	category_id TEXT NOT NULL,
	name TEXT NOT NULL,
	PRIMARY KEY (org_id, category_id),
	UNIQUE (org_id, name)
);

CREATE TABLE IF NOT EXISTS products (
	org_id TEXT NOT NULL,
	product_id TEXT NOT NULL,
	category_id TEXT NOT NULL,
	name TEXT NOT NULL,
	catalog_price NUMERIC(10, 2) NOT NULL CHECK (catalog_price >= 0),
	PRIMARY KEY (org_id, product_id),
	FOREIGN KEY (org_id, category_id) REFERENCES categories (org_id, category_id)
);

CREATE TABLE IF NOT EXISTS orders (
	org_id TEXT NOT NULL,
	order_id TEXT NOT NULL,
	customer_id TEXT NOT NULL,
	order_date DATE NOT NULL,
	PRIMARY KEY (org_id, order_id),
	FOREIGN KEY (org_id, customer_id) REFERENCES customers (org_id, customer_id)
);

CREATE TABLE IF NOT EXISTS order_items (
	org_id TEXT NOT NULL,
	order_id TEXT NOT NULL,
	product_id TEXT NOT NULL,
	unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
	quantity INTEGER NOT NULL CHECK (quantity > 0),
	PRIMARY KEY (org_id, order_id, product_id),
	FOREIGN KEY (org_id, order_id) REFERENCES orders (org_id, order_id),
	FOREIGN KEY (org_id, product_id) REFERENCES products (org_id, product_id)
);

INSERT INTO customers (org_id, customer_id, name, email, city) VALUES
	('demo_org', 'CUST-01', 'Karachi Foods', 'orders@karachifoods.pk', 'Karachi'),
	('demo_org', 'CUST-02', 'Mehran Bakers', 'supply@mehranbakers.pk', 'Karachi'),
	('demo_org', 'CUST-03', 'Indus Grocers', 'buy@indusgrocers.pk', 'Hyderabad'),
	('demo_org', 'CUST-04', 'Clifton Mart', 'procurement@cliftonmart.pk', 'Karachi')
ON CONFLICT DO NOTHING;

INSERT INTO categories (org_id, category_id, name) VALUES
	('demo_org', 'CAT-SPICES', 'Spices'),
	('demo_org', 'CAT-BAKING', 'Baking'),
	('demo_org', 'CAT-GRAINS', 'Grains'),
	('demo_org', 'CAT-DAIRY', 'Dairy')
ON CONFLICT DO NOTHING;

INSERT INTO products (org_id, product_id, category_id, name, catalog_price) VALUES
	('demo_org', 'PROD-01', 'CAT-SPICES', 'Red Chili Powder 5kg', 2500.00),
	('demo_org', 'PROD-02', 'CAT-SPICES', 'Turmeric Powder 5kg', 1950.00),
	('demo_org', 'PROD-03', 'CAT-BAKING', 'Fine Pastry Flour 20kg', 3200.00),
	('demo_org', 'PROD-04', 'CAT-GRAINS', 'Basmati Rice 25kg', 6800.00),
	('demo_org', 'PROD-05', 'CAT-DAIRY', 'Unsalted Butter 10kg', 8900.00)
ON CONFLICT DO NOTHING;

INSERT INTO orders (org_id, order_id, customer_id, order_date)
SELECT org_id, order_id, customer_id, order_date FROM staging.orders_2nf
ON CONFLICT DO NOTHING;

INSERT INTO order_items (org_id, order_id, product_id, unit_price, quantity)
SELECT org_id, order_id, product_id, unit_price, quantity FROM staging.sales_1nf
ON CONFLICT DO NOTHING;