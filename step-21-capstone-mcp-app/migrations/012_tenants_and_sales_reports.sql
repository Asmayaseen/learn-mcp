-- Migration 012: tenants and sales_reports tables (with Forced RLS)
-- Backfills the schema expected by src/db.ts, src/index.ts, and src/sales-report-workflow.ts

CREATE TABLE IF NOT EXISTS tenants (
    org_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    tier TEXT NOT NULL DEFAULT 'standard',
    hyperdrive_binding TEXT NOT NULL DEFAULT 'HYPERDRIVE'
        CHECK (hyperdrive_binding IN ('HYPERDRIVE', 'HYPERDRIVE_ENTERPRISE')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sales_reports (
    run_id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES tenants(org_id) ON DELETE CASCADE,
    report_year INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',
    summary_json JSONB,
    approved_by_user_id TEXT,
    decision_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sales_reports_org_id ON sales_reports (org_id);
CREATE INDEX IF NOT EXISTS idx_sales_reports_org_run ON sales_reports (org_id, run_id);

-- Enforce tenant isolation on sales_reports
ALTER TABLE sales_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_reports FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sales_reports_tenant_isolation ON sales_reports;
CREATE POLICY sales_reports_tenant_isolation ON sales_reports
    USING (org_id = current_setting('app.tenant_id', true))
    WITH CHECK (org_id = current_setting('app.tenant_id', true));
