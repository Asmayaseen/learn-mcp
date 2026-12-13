import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
    worker: {
        name: "learn-mcp-step-06",
        compatibilityDate: "2026-12-12",
        compatibilityFlags: ["nodejs_compat"],
        entrypoint,
        env: {
            AUTH_DB: bindings.d1({
                id: "2be3f8b8-2f27-4e89-93bf-33cbbb815425",
            }),
            HYPERDRIVE: bindings.hyperdrive({
                id: "feb6b94f8a354f2b91831bf276d8a0a0",
                dev: {
                    connectionString: "postgresql://stockroom_connector:stockroom_conn_step06_pw@ep-rough-art-ai7mrgzw.c-4.us-east-1.aws.neon.tech/neondb?sslmode=require",
                },
            }),
            DATABASE_URL: bindings.secret(),
            BETTER_AUTH_URL: bindings.text("https://learn-mcp-step-06.asmayaseen.workers.dev"),
            BETTER_AUTH_SECRET: bindings.secret(),
        },
    },
});