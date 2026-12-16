CREATE TABLE IF NOT EXISTS staging.orders_2nf (
	org_id TEXT NOT NULL,
	order_id TEXT NOT NULL,
	order_date DATE NOT NULL,
	customer_id TEXT NOT NULL,
	customer_name TEXT NOT NULL,
	customer_email TEXT NOT NULL,
	customer_city TEXT NOT NULL,
	PRIMARY KEY (org_id, order_id)
);

CREATE TABLE IF NOT EXISTS staging.products_2nf (
	org_id TEXT NOT NULL,
	product_id TEXT NOT NULL,
	product_name TEXT NOT NULL,
	category_name TEXT NOT NULL,
	catalog_price NUMERIC(10, 2) NOT NULL CHECK (catalog_price >= 0),
	PRIMARY KEY (org_id, product_id)
);

INSERT INTO staging.orders_2nf
SELECT DISTINCT ON (org_id, order_id)
	org_id, order_id, order_date, customer_id, customer_name, customer_email, customer_city
FROM staging.sales_1nf
ORDER BY org_id, order_id, order_date ASC;

INSERT INTO staging.products_2nf
SELECT DISTINCT ON (org_id, product_id)
	org_id, product_id, product_name, category_name, unit_price
FROM staging.sales_1nf
ORDER BY org_id, product_id, order_date DESC;
