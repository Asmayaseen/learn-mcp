export const EMBEDDING_MODEL = "@cf/baai/bge-m3";
export const EMBEDDING_DIMENSIONS = 1024;
export const POLICY_SIMILARITY_THRESHOLD = 0.52;
export const PRODUCT_SIMILARITY_THRESHOLD = 0.42;

export interface EmbeddingEnv {
    AI?: {
        run(
            model: string,
            input: { text: string[] },
        ): Promise<{ data?: number[][] } | number[][]>;
    };
    USE_TEST_EMBEDDER?: string;
    WORKERS_AI_API_TOKEN?: string;
    CLOUDFLARE_ACCOUNT_ID?: string;
}

export interface PolicyPassageInput {
    line: number;
    content: string;
}

export function splitPolicyIntoPassages(rawText: string): PolicyPassageInput[] {
    const rawLines = rawText.split(/\r?\n/);
    const passages: PolicyPassageInput[] = [];
    for (let i = 0; i < rawLines.length; i++) {
        const trimmed = rawLines[i].trim();
        if (!trimmed) continue;
        // Skip markdown headings
        if (trimmed.startsWith("#")) continue;
        passages.push({
            line: i + 1,
            content: trimmed,
        });
    }
    return passages;
}

export function assertValidVector(vec: unknown, index = 0): asserts vec is number[] {
    if (!Array.isArray(vec) || vec.length !== EMBEDDING_DIMENSIONS) {
        const actual = Array.isArray(vec) ? vec.length : typeof vec;
        throw new Error(
            `Embedding dimension mismatch at index ${index}: expected ${EMBEDDING_DIMENSIONS}, got ${actual}.`,
        );
    }
    for (let i = 0; i < vec.length; i++) {
        if (typeof vec[i] !== "number" || !Number.isFinite(vec[i])) {
            throw new Error(`Invalid non-finite float at vector[${index}][${i}].`);
        }
    }
}

export function toPgVectorLiteral(vec: number[]): string {
    assertValidVector(vec);
    return `[${vec.join(",")}]`;
}

/**
 * Deterministic 1024-d semantic-feature embedder for offline unit tests and CI.
 * Maps domain concepts + token n-grams into shared dimensions so paraphrases share cosine similarity.
 */
const CONCEPT_CLUSTERS: Array<{ idx: number; terms: string[] }> = [
    { idx: 0, terms: ["discount", "percent", "off", "rebate", "promo", "pricing", "new", "customer", "first", "order", "tier", "bulk"] },
    { idx: 1, terms: ["return", "returns", "refund", "opened", "unopened", "exchange", "restocking", "damaged", "defective", "days", "window"] },
    { idx: 2, terms: ["credit", "net", "invoice", "payment", "terms", "overdue", "late", "fee", "limit", "deposit", "upfront", "approval"] },
    { idx: 3, terms: ["cold", "storage", "vaccine", "vaccines", "thermal", "cooler", "fridge", "refrigerated", "temperature", "medical", "insulated"] },
    { idx: 4, terms: ["scanner", "barcode", "wireless", "handheld", "inventory", "picking", "receiving", "scan"] },
    { idx: 5, terms: ["label", "printer", "shipping", "sku", "thermal", "print"] },
    { idx: 6, terms: ["pallet", "rack", "shelving", "shelf", "heavy", "bulk", "organization", "warehouse"] },
    { idx: 7, terms: ["weather", "football", "recipe", "vacation", "movie", "music", "celebrity", "cricket", "astrology"] },
];

function fnv1aHash(str: string, seed = 2166136261): number {
    let h = seed >>> 0;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

export function deterministicTestEmbed(text: string): number[] {
    const vec = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
    const normalized = text
        .toLowerCase()
        .replace(/[^a-z0-9%\s-]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 2);

    for (const token of normalized) {
        for (const cluster of CONCEPT_CLUSTERS) {
            if (cluster.terms.includes(token)) {
                // Boost dedicated semantic cluster block (indices 0..63)
                const base = cluster.idx * 8;
                for (let k = 0; k < 8; k++) {
                    vec[base + k] += 3.5;
                }
            }
        }
        // Spread lexical hashes across remaining dimensions (64..1023)
        const h1 = fnv1aHash(token, 2166136261);
        const h2 = fnv1aHash(token, 16777619);
        const idx1 = 64 + (h1 % (EMBEDDING_DIMENSIONS - 64));
        const idx2 = 64 + (h2 % (EMBEDDING_DIMENSIONS - 64));
        vec[idx1] += 1.0;
        vec[idx2] += h1 % 2 === 0 ? 0.75 : -0.75;
    }

    // L2 normalize so cosine distance <=> behaves identically to normalized bge-m3 embeddings
    let norm = 0;
    for (let i = 0; i < vec.length; i++) {
        norm += vec[i] * vec[i];
    }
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

export async function embedTexts(env: EmbeddingEnv, texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];

    const useTest =
        env.USE_TEST_EMBEDDER === "1" ||
        env.USE_TEST_EMBEDDER === "true" ||
        (!env.AI && !env.WORKERS_AI_API_TOKEN);

    if (useTest) {
        return texts.map((t) => {
            const v = deterministicTestEmbed(t);
            assertValidVector(v);
            return v;
        });
    }

    if (env.AI) {
        const raw = await env.AI.run(EMBEDDING_MODEL, { text: texts });
        const rows = Array.isArray(raw) ? raw : raw?.data;
        if (!Array.isArray(rows) || rows.length !== texts.length) {
            throw new Error(
                `Workers AI ${EMBEDDING_MODEL} returned ${Array.isArray(rows) ? rows.length : 0} vectors for ${texts.length} inputs.`,
            );
        }
        rows.forEach((v, idx) => assertValidVector(v, idx));
        return rows;
    }

    // Fallback for Node CLI scripts using WORKERS_AI_API_TOKEN + CLOUDFLARE_ACCOUNT_ID
    if (env.WORKERS_AI_API_TOKEN && env.CLOUDFLARE_ACCOUNT_ID) {
        const resp = await fetch(
            `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${EMBEDDING_MODEL}`,
            {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${env.WORKERS_AI_API_TOKEN}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({ text: texts }),
            },
        );
        if (!resp.ok) {
            const errBody = await resp.text();
            throw new Error(`Workers AI REST error (${resp.status}): ${errBody}`);
        }
        const json = (await resp.json()) as { result?: { data?: number[][] } };
        const rows = json.result?.data;
        if (!Array.isArray(rows) || rows.length !== texts.length) {
            throw new Error(`Workers AI REST returned unexpected shape for ${texts.length} inputs.`);
        }
        rows.forEach((v, idx) => assertValidVector(v, idx));
        return rows;
    }

    throw new Error("No AI binding or WORKERS_AI_API_TOKEN configured.");
}

export async function embedOne(env: EmbeddingEnv, text: string): Promise<number[]> {
    const [vec] = await embedTexts(env, [text]);
    return vec;
}