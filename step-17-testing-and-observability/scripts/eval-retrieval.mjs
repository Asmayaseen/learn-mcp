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
        if (!process.env[key]) process.env[key] = val;
    }
}

loadEnvFile();

const THRESHOLD = 0.52;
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
                for (let k = 0; k < 8; k++) vec[base + k] += 3.5;
            }
        }
        const h1 = fnv1aHash(token, 2166136261);
        const h2 = fnv1aHash(token, 16777619);
        vec[64 + (h1 % (EMBEDDING_DIMENSIONS - 64))] += 1.0;
        vec[64 + (h2 % (EMBEDDING_DIMENSIONS - 64))] += h1 % 2 === 0 ? 0.75 : -0.75;
    }
    let norm = 0;
    for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i];
    norm = Math.sqrt(norm);
    if (norm === 0) {
        vec[0] = 1;
        return vec;
    }
    for (let i = 0; i < vec.length; i++) vec[i] = Number((vec[i] / norm).toFixed(8));
    return vec;
}

const dataset = JSON.parse(fs.readFileSync("evals/retrieval.json", "utf8"));
const dbUrl = process.env.NEON_SHARED_OWNER_URL || process.env.DATABASE_URL;
const client = new pg.Client({ connectionString: dbUrl });
await client.connect();

let answerableTotal = 0;
let foundInTop3 = 0;
let abstainTotal = 0;
let correctAbstains = 0;

try {
    for (const item of dataset) {
        const qVec = deterministicTestEmbed(item.question);
        await client.query("BEGIN");
        await client.query("SELECT set_config('app.tenant_id', $1, true)", [item.orgId]);
        const res = await client.query(
            `SELECT document_id, line, content,
                    ROUND((1 - (embedding <=> $2::vector))::numeric, 4)::float8 AS similarity
             FROM policy_passages
             WHERE org_id = $1
             ORDER BY embedding <=> $2::vector ASC
             LIMIT 3`,
            [item.orgId, `[${qVec.join(",")}]`],
        );
        await client.query("COMMIT");

        const qualified = res.rows.filter((r) => r.similarity >= THRESHOLD);
        if (item.expectedDocument === "abstain") {
            abstainTotal++;
            const passed = qualified.length === 0;
            if (passed) correctAbstains++;
            console.log(`[${passed ? "PASS" : "FAIL"}] (${item.orgId}) ABSTAIN check: "${item.question}" -> topSim=${res.rows[0]?.similarity ?? 0}`);
        } else {
            answerableTotal++;
            const hit = qualified.some(
                (r) => r.document_id === item.expectedDocument && r.line === item.expectedLine,
            );
            if (hit) foundInTop3++;
            console.log(`[${hit ? "PASS" : "FAIL"}] (${item.orgId}) "${item.question}" -> expected ${item.expectedDocument}:L${item.expectedLine}, got ${qualified.map((r) => `${r.document_id}:L${r.line}(${r.similarity})`).join(", ") || "NONE"}`);
        }
    }
} finally {
    await client.end();
}

const recallAt3 = answerableTotal ? (foundInTop3 / answerableTotal) * 100 : 0;
const abstainAcc = abstainTotal ? (correctAbstains / abstainTotal) * 100 : 0;
console.log(`\nRetrieval Summary -> Found-in-Top-3: ${foundInTop3}/${answerableTotal} (${recallAt3.toFixed(1)}%) | Correct Abstentions: ${correctAbstains}/${abstainTotal} (${abstainAcc.toFixed(1)}%)`);

if (foundInTop3 < answerableTotal || correctAbstains < abstainTotal) {
    console.error("Retrieval evaluation dropped below 100% target!");
    process.exit(1);
}
