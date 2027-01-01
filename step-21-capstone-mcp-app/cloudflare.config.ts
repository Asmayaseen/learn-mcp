import { bindings, defineConfig, exports, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
    worker: {
        name: "learn-mcp-step-21",
        compatibilityDate: "2026-12-16",
        entrypoint,
        exports: {
            UserState: exports.durableObject({ storage: "sqlite" }),
            SalesReportWorkflow: exports.workflow({ name: "step21_generate_sales_report" }),
        },
        triggers: [
            triggers.queue({
                name: "learn-mcp-step-21-order-imports",
                maxBatchSize: 10,
                maxBatchTimeout: 5,
                maxRetries: 3,
                deadLetterQueue: "learn-mcp-step-21-order-imports-dlq",
            }),
            triggers.queue({
                name: "learn-mcp-step-21-order-imports-dlq",
                maxBatchSize: 10,
                maxBatchTimeout: 5,
                maxRetries: 0,
            }),
        ],
        env: {
            AUTH_DB: bindings.d1({
                id: "92797713-23ea-4c55-afbf-8c0b22ea62ea",
            }),
            SETTINGS_KV: bindings.kv({
                id: "84d9e9d4aa654650a870b804e430fb7b",
            }),
            AI: bindings.ai(),
            USER_STATE: bindings.durableObject({
                worker: "learn-mcp-step-21",
                exportName: "UserState",
            }),
            ORDER_IMPORTS_QUEUE: bindings.queue({
                name: "learn-mcp-step-21-order-imports",
            }),
            SALES_REPORT_WORKFLOW: bindings.workflow({
                name: "step21_generate_sales_report",
                worker: "learn-mcp-step-21",
                exportName: "SalesReportWorkflow",
            }),
            HYPERDRIVE: bindings.hyperdrive({
                id: "d66011e2b2a04d3fbcb39b721f197832",
                dev: {
                    connectionString:
                        process.env.DATABASE_URL ?? "postgresql://stockroom_connector:SET_IN_SECRET@ep-bitter-meadow-ai0wrrco.c-4.us-east-1.aws.neon.tech/neondb?sslmode=require",
                },
            }),
            BETTER_AUTH_URL: bindings.text("https://learn-mcp-step-21.asmayaseen.workers.dev"),
            BETTER_AUTH_SECRET: bindings.secret(),
        },
    },
});
