import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
    worker: {
        name: "learn-mcp-step-11",
        compatibilityDate: "2026-12-16",
        entrypoint,
        exports: {
            UserState: exports.durableObject({ storage: "sqlite" }),
        },
        env: {
            AUTH_DB: bindings.d1({
                id: "2dd12fe2-87a7-49d2-8044-bfde23839308",
            }),
            SETTINGS_KV: bindings.kv({
                id: "2a79a65f6bf54be88278be57bf95ca4f",
            }),
            AI: bindings.ai(),
            USER_STATE: bindings.durableObject({
                worker: "learn-mcp-step-11",
                exportName: "UserState",
            }),
            HYPERDRIVE: bindings.hyperdrive({
                id: "d66011e2b2a04d3fbcb39b721f197832",
                dev: {
                    connectionString:
                        process.env.DATABASE_URL ?? "postgresql://stockroom_connector:SET_IN_SECRET@ep-bitter-meadow-ai0wrrco.c-4.us-east-1.aws.neon.tech/neondb?sslmode=require",
                },
            }),
            BETTER_AUTH_URL: bindings.text("https://learn-mcp-step-11.asmayaseen.workers.dev"),
            BETTER_AUTH_SECRET: bindings.secret(),
        },
    },
});