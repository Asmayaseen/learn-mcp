-- Migration 010: tenants and sales_reports tables with RLS

CREATE TABLE IF NOT EXISTS tenants (
  org_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tier TEXT NOT NULL DEFAULT 'shared',
  hyperdrive_binding TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sales_reports (
  org_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL,
  report_year INT NOT NULL,
  status TEXT NOT NULL DEFAULT 'working',
  summary_json JSONB,
  approved_by_user_id TEXT,
  decision_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (org_id, run_id)
);

ALTER TABLE sales_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_reports FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sales_reports_tenant_isolation ON sales_reports;
CREATE POLICY sales_reports_tenant_isolation ON sales_reports
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON tenants TO stockroom_connector;
GRANT SELECT, INSERT, UPDATE, DELETE ON sales_reports TO stockroom_connector;
