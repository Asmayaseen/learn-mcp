CREATE TABLE IF NOT EXISTS public.company_settings (
    org_id TEXT PRIMARY KEY,
    currency TEXT NOT NULL DEFAULT 'USD',
    tax_rate NUMERIC(5, 4) NOT NULL DEFAULT 0.0000,
    low_stock_threshold INTEGER NOT NULL DEFAULT 10,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.company_settings (org_id, currency, tax_rate, low_stock_threshold)
VALUES ('demo_org', 'USD', 0.0850, 10)
ON CONFLICT (org_id) DO NOTHING;

ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_settings FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_company_settings ON public.company_settings;
CREATE POLICY tenant_isolation_company_settings ON public.company_settings
    USING (org_id = current_setting('app.tenant_id', true))
    WITH CHECK (org_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_settings TO stockroom_connector;