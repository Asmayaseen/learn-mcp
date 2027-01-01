-- 011_inventory.sql
-- Real inventory tables for Step 21 Capstone with Forced RLS

CREATE TABLE IF NOT EXISTS suppliers (
  supplier_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  contact_email TEXT,
  phone TEXT,
  lead_time_days INTEGER NOT NULL DEFAULT 7,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_levels (
  sku TEXT NOT NULL,
  org_id TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT 'main-warehouse',
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  reorder_point INTEGER NOT NULL DEFAULT 10,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (org_id, sku, location)
);

CREATE TABLE IF NOT EXISTS stock_movements (
  movement_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  from_location TEXT,
  to_location TEXT,
  quantity INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  po_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL REFERENCES suppliers(supplier_id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'received', 'cancelled')),
  total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  approved_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS purchase_order_items (
  po_id TEXT NOT NULL REFERENCES purchase_orders(po_id) ON DELETE CASCADE,
  org_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(12, 2) NOT NULL CHECK (unit_cost >= 0),
  PRIMARY KEY (po_id, sku)
);

CREATE TABLE IF NOT EXISTS deliveries (
  delivery_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  po_id TEXT NOT NULL REFERENCES purchase_orders(po_id),
  location TEXT NOT NULL DEFAULT 'main-warehouse',
  received_by TEXT NOT NULL,
  notes TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable and force RLS on every inventory table
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS suppliers_tenant_isolation ON suppliers;
CREATE POLICY suppliers_tenant_isolation ON suppliers
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE stock_levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_levels FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS stock_levels_tenant_isolation ON stock_levels;
CREATE POLICY stock_levels_tenant_isolation ON stock_levels
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS stock_movements_tenant_isolation ON stock_movements;
CREATE POLICY stock_movements_tenant_isolation ON stock_movements
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_orders FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS purchase_orders_tenant_isolation ON purchase_orders;
CREATE POLICY purchase_orders_tenant_isolation ON purchase_orders
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE purchase_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_order_items FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS purchase_order_items_tenant_isolation ON purchase_order_items;
CREATE POLICY purchase_order_items_tenant_isolation ON purchase_order_items
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE deliveries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS deliveries_tenant_isolation ON deliveries;
CREATE POLICY deliveries_tenant_isolation ON deliveries
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

-- Grants for app connector role
GRANT SELECT, INSERT, UPDATE, DELETE ON suppliers, stock_levels, stock_movements, purchase_orders, purchase_order_items, deliveries TO stockroom_connector;
