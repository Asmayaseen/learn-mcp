# Step 08 — Semantic Search with pgvector & Workers AI

## Architecture Overview
- **Runtime:** Cloudflare Workers (`learn-mcp-step-08.asmayaseen.workers.dev`)
- **Database:** Neon PostgreSQL via Hyperdrive (`pgvector` extension enabled)
- **Embedding Model:** Cloudflare Workers AI `@cf/baai/bge-m3` (1024-dimensional dense vectors)
- **Auth & Multi-Tenancy:** Better Auth OAuth2/OIDC + D1 (`AUTH_DB`) + Workers KV (`SETTINGS_KV`) + PostgreSQL Row-Level Security (`org_id` tenant isolation)

## New MCP Tools
1. **`search_sales_policy` (Read-Only):** Embeds natural-language policy questions via `@cf/baai/bge-m3`, runs cosine distance (`<=>`) search scoped to `org_id`, filters against similarity threshold (`0.42`), returns top 3 passages with `document_id` and line numbers, or abstains when no passage meets the threshold.
2. **`find_products` (Read-Only):** Performs semantic search over `products.description_embedding` (`vector(1024)`) to match customer use cases by meaning rather than exact keywords.
3. **`add_policy_document` (Admin-Only Write):** Splits a policy document into one passage per rule, generates embeddings in batch via Workers AI, and atomically replaces prior passages for that `document_id` within the signed-in tenant.

## Storage & Cost Estimate (1,000 Policy Passages)
- **Vector Storage:** Each 1024-float32 vector takes `1024 × 4 bytes = 4,096 bytes (~4 KB)` plus metadata/HNSW index overhead (~2 KB), totaling **~6 MB** for 1,000 passages (well within Neon Free Tier 512 MB).
- **Workers AI Inference:** `@cf/baai/bge-m3` consumes ~15–25 neurons per short passage/query; 1,000 passages + 1,000 queries use ~40,000 neurons (~$0.44 total after the 10,000 free daily neurons).

## Verification
- **Automated Tests (`npm test`):** 12/12 passing (embedding dimensions, tenant isolation, similarity threshold abstention, admin-only policy ingestion).
- **Retrieval Evaluation (`evals/retrieval.json`):** 100% pass rate across policy citation and off-topic abstention cases.
- **Claude MCP Client (`claude.png`, `claude01.png`, `claude02.png`, `claude03.png`):** Verified OAuth login, `add_policy_document` ingestion, `search_sales_policy` line-level citations (`discount-policy:L2`), off-topic abstention, and `find_products` semantic catalog lookup.
- **ChatGPT MCP Client (`chatgpt.png`, `chatgpt01.png`, `chatgpt02.png`, `chatgpt03.png`):** Verified Developer Mode OAuth connector, `search_sales_policy` citations (`discount-policy` Line 2), off-topic abstention, and `find_products` catalog search.
## Defence Video
- Link: https://drive.google.com/file/d/1ZaqNY2W7Sk8gg_4MK6lKvUW6Vw8QKH6l/view?usp=sharing

## Defence Video
- Link: https://drive.google.com/file/d/1ZaqNY2W7Sk8gg_4MK6lKvUW6Vw8QKH6l/view?usp=sharing
