import fs from "node:fs";
import path from "node:path";
import pg from "pg";

function loadEnvFile() {
    const devVarsPath = path.resolve(".dev.vars");
    if (!fs.existsSync(devVarsPath)) return;
    const lines = fs.readFileSync(devVarsPath, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/);
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx === -1) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        const val = trimmed.slice(eqIdx + 1).trim();
        if (!process.env[key]) {
            process.env[key] = val;
        }
    }
}

loadEnvFile();

const EMBEDDING_MODEL = "@cf/baai/bge-m3";
const EMBEDDING_DIMENSIONS = 1024;

const CONCEPT_CLUSTERS = [
    { idx: 0, terms: ["discount", "percent", "off", "rebate", "promo", "pricing", "new", "customer", "first", "order", "tier", "bulk"] },
    { idx: 1, terms: ["return", "returns", "refund", "opened", "unopened", "exchange", "restocking", "damaged", "defective", "days", "window"] },
    { idx: 2, terms: ["credit", "net", "invoice", "payment", "terms", "overdue", "late", "fee", "limit", "deposit", "upfront", "approval"] },
    { idx: 3, terms: ["cold", "storage", "vaccine", "vaccines", "thermal", "cooler", "fridge", "refrigerated", "temperature", "medical", "insulated"] },
    { idx: 4, terms: ["scanner", "barcode", "wireless", "handheld", "inventory", "picking", "receiving", "scan"] },
    { idx: 5, terms: ["label", "printer", "shipping", "sku", "thermal", "print"] },
    { idx: 6, terms: ["pallet", "rack", "shelving", "shelf", "heavy", "bulk", "organization", "warehouse"] },
    { idx: 7, terms: ["weather", "football", "recipe", "vacation", "movie", "music", "celebrity", "cricket", "astrology"] },
];

function fnv1aHash(str, seed = 2166136261) {
    let h = seed >>> 0;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

function deterministicTestEmbed(text) {
    const vec = new Array(EMBEDDING_DIMENSIONS).fill(0);
    const normalized = text
        .toLowerCase()
        .replace(/[^a-z0-9%\s-]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 2);

    for (const token of normalized) {
        for (const cluster of CONCEPT_CLUSTERS) {
            if (cluster.terms.includes(token)) {
                const base = cluster.idx * 8;
                for (let k = 0; k < 8; k++) {
                    vec[base + k] += 3.5;
                }
            }
        }
        const h1 = fnv1aHash(token, 2166136261);
        const h2 = fnv1aHash(token, 16777619);
        const idx1 = 64 + (h1 % (EMBEDDING_DIMENSIONS - 64));
        const idx2 = 64 + (h2 % (EMBEDDING_DIMENSIONS - 64));
        vec[idx1] += 1.0;
        vec[idx2] += h1 % 2 === 0 ? 0.75 : -0.75;
    }

    let norm = 0;
    for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i];
    norm = Math.sqrt(norm);
    if (norm === 0) {
        vec[0] = 1;
        return vec;
    }
    for (let i = 0; i < vec.length; i++) {
        vec[i] = Number((vec[i] / norm).toFixed(8));
    }
    return vec;
}

async function embedBatch(texts) {
    const useTest = process.env.USE_TEST_EMBEDDER === "1" || !process.env.WORKERS_AI_API_TOKEN || !process.env.CLOUDFLARE_ACCOUNT_ID;
    if (useTest) {
        return texts.map((t) => deterministicTestEmbed(t));
    }
    const resp = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${EMBEDDING_MODEL}`,
        {
            method: "POST",
            headers: {
                Authorization: `Bearer ${process.env.WORKERS_AI_API_TOKEN}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ text: texts }),
        },
    );
    if (!resp.ok) {
        throw new Error(`Workers AI API failed (${resp.status}): ${await resp.text()}`);
    }
    const data = await resp.json();
    const vectors = data?.result?.data;
    if (!Array.isArray(vectors) || vectors.length !== texts.length) {
        throw new Error("Unexpected Workers AI response shape.");
    }
    for (const v of vectors) {
        if (!Array.isArray(v) || v.length !== EMBEDDING_DIMENSIONS) {
            throw new Error(`Expected ${EMBEDDING_DIMENSIONS} dimensions, got ${v?.length}`);
        }
    }
    return vectors;
}

const COMPANY_POLICIES = {
    demo_org: [
        {
            documentId: "discount-policy",
            title: "Stockroom Standard Discount Policy",
            rules: [
                { line: 1, content: "1. New customers qualify for up to a 15% introductory discount on their first purchase order with manager approval." },
                { line: 2, content: "2. Repeat orders above $5,000 qualify for an automatic 10% volume tier rebate." },
                { line: 3, content: "3. Promotional discounts cannot be stacked with clearance or contract pricing." },
            ],
        },
        {
            documentId: "returns-policy",
            title: "Stockroom Returns & Refunds Policy",
            rules: [
                { line: 1, content: "1. Unopened items in original sealed packaging may be returned within 30 days of delivery for a full refund." },
                { line: 2, content: "2. Opened items are eligible for return within 14 days only if unused and are subject to a 15% restocking fee." },
                { line: 3, content: "3. Defective or damaged cold-chain equipment is replaced free of charge within 7 days of receipt." },
            ],
        },
        {
            documentId: "credit-terms",
            title: "Stockroom Credit & Payment Terms",
            rules: [
                { line: 1, content: "1. Approved business accounts receive Net 30 invoice payment terms up to a $10,000 credit limit." },
                { line: 2, content: "2. First-time orders without an approved credit application require a 50% upfront deposit." },
                { line: 3, content: "3. Overdue invoices beyond 30 days incur a 1.5% monthly late fee." },
            ],
        },
    ],
    acme_supply: [
        {
            documentId: "discount-policy",
            title: "Acme Supply Discount Rules",
            rules: [
                { line: 1, content: "1. New customers are capped at a maximum 5% first-order discount; any higher discount requires VP sign-off." },
                { line: 2, content: "2. Bulk orders exceeding $10,000 receive an 8% volume discount." },
            ],
        },
        {
            documentId: "returns-policy",
            title: "Acme Supply Returns Policy",
            rules: [
                { line: 1, content: "1. Opened items cannot be returned unless defective upon arrival." },
                { line: 2, content: "2. Unopened merchandise may be returned within 21 days with a 10% restocking fee." },
            ],
        },
        {
            documentId: "credit-terms",
            title: "Acme Supply Credit Policy",
            rules: [
                { line: 1, content: "1. Standard payment terms are Net 15 after credit verification." },
            ],
        },
    ],
};

const dbUrl = process.env.NEON_SHARED_OWNER_URL || process.env.DATABASE_URL;
if (!dbUrl) throw new Error("Missing NEON_SHARED_OWNER_URL in .dev.vars or environment.");

const client = new pg.Client({ connectionString: dbUrl });
await client.connect();

try {
    for (const [orgId, docs] of Object.entries(COMPANY_POLICIES)) {
        console.log(`Embedding policies for company: ${orgId}...`);
        await client.query("BEGIN");
        await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);

        for (const doc of docs) {
            await client.query("DELETE FROM policy_passages WHERE org_id = $1 AND document_id = $2", [orgId, doc.documentId]);
            await client.query(
                `INSERT INTO policy_documents (org_id, document_id, title, updated_at)
                 VALUES ($1, $2, $3, NOW())
                 ON CONFLICT (org_id, document_id) DO UPDATE SET title = EXCLUDED.title, updated_at = NOW()`,
                [orgId, doc.documentId, doc.title],
            );
            const vectors = await embedBatch(doc.rules.map((r) => r.content));
            for (let i = 0; i < doc.rules.length; i++) {
                await client.query(
                    `INSERT INTO policy_passages (org_id, document_id, line, content, embedding)
                     VALUES ($1, $2, $3, $4, $5::vector)`,
                    [orgId, doc.documentId, doc.rules[i].line, doc.rules[i].content, `[${vectors[i].join(",")}]`],
                );
            }
        }

        // Ensure sample cold-storage + warehouse products exist and have embeddings for this company
        const prodCheck = await client.query("SELECT product_id, name, description FROM products WHERE org_id = $1", [orgId]);
        if (prodCheck.rowCount === 0) {
            await client.query(
                `INSERT INTO categories (org_id, category_id, name) VALUES ($1, 'CAT-COLD', 'Cold Chain') ON CONFLICT DO NOTHING`,
                [orgId],
            );
            await client.query(
                `INSERT INTO products (org_id, product_id, category_id, name, catalog_price, description)
                 VALUES ($1, 'PROD-COLD-01', 'CAT-COLD', 'CryoSafe Vaccine Cooler Box', 420.00,
                         'CryoSafe Vaccine Cooler Box: Insulated thermal cold-chain storage container engineered to keep temperature-sensitive vaccines and medical supplies cold.')
                 ON CONFLICT DO NOTHING`,
                [orgId],
            );
        } else {
            // Also add a dedicated cold-storage product if not yet present
            await client.query(
                `INSERT INTO categories (org_id, category_id, name) VALUES ($1, 'CAT-COLD', 'Cold Chain') ON CONFLICT DO NOTHING`,
                [orgId],
            );
            await client.query(
                `INSERT INTO products (org_id, product_id, category_id, name, catalog_price, description)
                 VALUES ($1, 'PROD-COLD-01', 'CAT-COLD', 'CryoSafe Vaccine Cooler Box', 420.00,
                         'CryoSafe Vaccine Cooler Box: Insulated thermal cold-chain storage container engineered to keep temperature-sensitive vaccines and medical supplies cold.')
                 ON CONFLICT DO NOTHING`,
                [orgId],
            );
        }

        const allProds = await client.query("SELECT product_id, name, description FROM products WHERE org_id = $1", [orgId]);
        const pTexts = allProds.rows.map((p) => p.description || p.name);
        const pVecs = await embedBatch(pTexts);
        for (let i = 0; i < allProds.rows.length; i++) {
            await client.query(
                `UPDATE products SET description = $3, description_embedding = $4::vector WHERE org_id = $1 AND product_id = $2`,
                [orgId, allProds.rows[i].product_id, pTexts[i], `[${pVecs[i].join(",")}]`],
            );
        }

        await client.query("COMMIT");
        console.log(`Embedded ${docs.length} policy docs and ${allProds.rows.length} products for ${orgId}.`);
    }
} catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
} finally {
    await client.end();
}
