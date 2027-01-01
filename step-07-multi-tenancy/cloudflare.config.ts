import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-07-v2",
		compatibilityDate: "2026-12-13",
		compatibilityFlags: ["nodejs_compat"],
		entrypoint,
		env: {
			AUTH_DB: bindings.d1({
				id: "16fe4184-8580-49c5-a9c0-9b92c628cc4c",
			}),
			SETTINGS_KV: bindings.kv({
				id: "4596bb63e7cb47948743d7c61c12ee33",
			}),
			HYPERDRIVE: bindings.hyperdrive({
				id: "3a8e9e1479b94d4fb2d36cbdb5290540",
				dev: {
					connectionString:
						process.env.DATABASE_URL ?? "postgresql://stockroom_connector:SET_IN_SECRET@ep-flat-band-aitupv1l.c-4.us-east-1.aws.neon.tech/neondb?sslmode=require",
				},
			}),
			HYPERDRIVE_ENTERPRISE: bindings.hyperdrive({
				id: "290551af52a0466c82729a4115220cf6",
				dev: {
					connectionString:
						process.env.DATABASE_URL ?? "postgresql://stockroom_connector:SET_IN_SECRET@ep-jolly-hill-ailfyq2r.c-4.us-east-1.aws.neon.tech/neondb?sslmode=require",
				},
			}),
			BETTER_AUTH_URL: bindings.text("https://learn-mcp-step-07-v2.asmayaseen.workers.dev"),
			BETTER_AUTH_SECRET: bindings.secret(),
		},
	},
});
