import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
    worker: {
        name: "learn-mcp-step-08",
        compatibilityDate: "2026-12-16",
        compatibilityFlags: ["nodejs_compat"],
        entrypoint,
        env: {
            AUTH_DB: bindings.d1({
                id: "caaea363-6ee0-4d6d-8e4c-bf01662f26aa",
            }),
            SETTINGS_KV: bindings.kv({
                id: "025d134d1b084f14be35c83f30088874",
            }),
            AI: bindings.ai(),
            HYPERDRIVE: bindings.hyperdrive({
                id: "d66011e2b2a04d3fbcb39b721f197832",
                dev: {
                    connectionString:
                        process.env.DATABASE_URL ?? "postgresql://stockroom_connector:SET_IN_SECRET@ep-bitter-meadow-ai0wrrco.c-4.us-east-1.aws.neon.tech/neondb?sslmode=require",
                },
            }),
            BETTER_AUTH_URL: bindings.text("https://learn-mcp-step-08.asmayaseen.workers.dev"),
            BETTER_AUTH_SECRET: bindings.secret(),
        },
    },
});
