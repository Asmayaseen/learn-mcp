-- Step 12: Background bulk order imports & idempotent row tracking
CREATE TABLE IF NOT EXISTS imports (
    import_id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued', -- queued | processing | completed | completed_with_errors | refused
    total_rows INTEGER NOT NULL DEFAULT 0,
    processed_rows INTEGER NOT NULL DEFAULT 0,
    failed_rows INTEGER NOT NULL DEFAULT 0,
    errors JSONB NOT NULL DEFAULT '[]'::jsonb,
    refused_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS import_rows (
    import_id TEXT NOT NULL REFERENCES imports(import_id) ON DELETE CASCADE,
    row_number INTEGER NOT NULL,
    org_id TEXT NOT NULL,
    order_id TEXT,
    status TEXT NOT NULL, -- inserted | failed
    error_reason TEXT,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (import_id, row_number)
);

CREATE INDEX IF NOT EXISTS idx_imports_org_user ON imports(org_id, user_id);
CREATE INDEX IF NOT EXISTS idx_import_rows_import_id ON import_rows(import_id);

-- RLS policies for tenant isolation
ALTER TABLE imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_rows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS imports_org_isolation ON imports;
CREATE POLICY imports_org_isolation ON imports
    USING (org_id = current_setting('app.current_org_id', true))
    WITH CHECK (org_id = current_setting('app.current_org_id', true));

DROP POLICY IF EXISTS import_rows_org_isolation ON import_rows;
CREATE POLICY import_rows_org_isolation ON import_rows
    USING (org_id = current_setting('app.current_org_id', true))
    WITH CHECK (org_id = current_setting('app.current_org_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON imports, import_rows TO stockroom_connector;