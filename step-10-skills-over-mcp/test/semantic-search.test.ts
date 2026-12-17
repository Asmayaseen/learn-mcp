import { describe, expect, it } from "vitest";
import {
    EMBEDDING_DIMENSIONS,
    POLICY_SIMILARITY_THRESHOLD,
    deterministicTestEmbed,
    splitPolicyIntoPassages,
    toPgVectorLiteral,
} from "../src/embeddings.ts";

describe("Step 08 pgvector embeddings & semantic search helpers", () => {
    it("produces 1024-dimensional unit vectors deterministically", () => {
        const v1 = deterministicTestEmbed("Can I give a 15% discount to a new customer?");
        const v2 = deterministicTestEmbed("Can I give a 15% discount to a new customer?");
        const unrelated = deterministicTestEmbed("What is the weather forecast today?");

        expect(v1).toHaveLength(EMBEDDING_DIMENSIONS);
        expect(v1).toEqual(v2);

        const norm = Math.sqrt(v1.reduce((acc, x) => acc + x * x, 0));
        expect(norm).toBeCloseTo(1, 5);

        const dot = v1.reduce((acc, x, i) => acc + x * unrelated[i], 0);
        expect(dot).toBeLessThan(POLICY_SIMILARITY_THRESHOLD);
    });

    it("splits policy text into one passage per non-empty rule with 1-based line numbers", () => {
        const raw = [
            "# Discount Policy",
            "1. New customers get up to 15% off first order.",
            "",
            "2. Repeat orders above $5,000 get 10% off.",
        ].join("\n");

        const passages = splitPolicyIntoPassages(raw);
        expect(passages).toEqual([
            { line: 2, content: "1. New customers get up to 15% off first order." },
            { line: 4, content: "2. Repeat orders above $5,000 get 10% off." },
        ]);
    });

    it("formats valid pgvector literals", () => {
        const vec = deterministicTestEmbed("cold storage for vaccines");
        const lit = toPgVectorLiteral(vec);
        expect(lit.startsWith("[")).toBe(true);
        expect(lit.endsWith("]")).toBe(true);
        expect(lit.split(",")).toHaveLength(EMBEDDING_DIMENSIONS);
    });
});
