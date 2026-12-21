CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS public.policy_documents (
    org_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    title TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (org_id, document_id)
);

CREATE TABLE IF NOT EXISTS public.policy_passages (
    org_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    line INTEGER NOT NULL,
    content TEXT NOT NULL,
    embedding vector(1024) NOT NULL,
    PRIMARY KEY (org_id, document_id, line),
    FOREIGN KEY (org_id, document_id)
        REFERENCES public.policy_documents (org_id, document_id)
        ON DELETE CASCADE
);

ALTER TABLE public.policy_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy_documents FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_policy_documents ON public.policy_documents;
CREATE POLICY tenant_isolation_policy_documents ON public.policy_documents
    USING (org_id = current_setting('app.tenant_id', true))
    WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE public.policy_passages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy_passages FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_policy_passages ON public.policy_passages;
CREATE POLICY tenant_isolation_policy_passages ON public.policy_passages
    USING (org_id = current_setting('app.tenant_id', true))
    WITH CHECK (org_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.policy_documents TO stockroom_connector;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.policy_passages TO stockroom_connector;

ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS description TEXT,
    ADD COLUMN IF NOT EXISTS description_embedding vector(1024);

UPDATE public.products
SET description = CASE
    WHEN name ILIKE '%cooler%' OR name ILIKE '%cold%' OR name ILIKE '%fridge%' THEN
        name || ': Insulated thermal cold-chain storage container engineered to keep temperature-sensitive medical supplies and vaccines cold.'
    WHEN name ILIKE '%scanner%' OR name ILIKE '%barcode%' THEN
        name || ': Handheld wireless warehouse barcode scanner for fast inventory receiving, cycle counts, and order picking.'
    WHEN name ILIKE '%label%' OR name ILIKE '%printer%' THEN
        name || ': Direct thermal shipping and SKU label printer built for high-volume warehouse fulfillment.'
    WHEN name ILIKE '%pallet%' OR name ILIKE '%rack%' OR name ILIKE '%shelv%' THEN
        name || ': Heavy-duty industrial warehouse shelving and pallet storage system for bulk stockroom organization.'
    ELSE
        name || ': Commercial warehouse and inventory supply item stocked for B2B fulfillment operations.'
END
WHERE description IS NULL;

CREATE INDEX IF NOT EXISTS idx_policy_passages_embedding_hnsw
    ON public.policy_passages
    USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_products_description_embedding_hnsw
    ON public.products
    USING hnsw (description_embedding vector_cosine_ops);