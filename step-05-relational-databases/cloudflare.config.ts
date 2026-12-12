import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-05",
		compatibilityDate: "2026-12-12",
		compatibilityFlags: ["nodejs_compat"],
		entrypoint,
		env: {
			AUTH_DB: bindings.d1({
				id: "2be3f8b8-2f27-4e89-93bf-33cbbb815425",
			}),
			DATABASE_URL: bindings.secret(),
			BETTER_AUTH_URL: bindings.text("https://learn-mcp-step-05.asmayaseen.workers.dev"),
			BETTER_AUTH_SECRET: bindings.secret(),
		},
	},
});