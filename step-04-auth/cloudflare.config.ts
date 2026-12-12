import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-04",
		compatibilityDate: "2026-12-12",
		entrypoint,
		env: {
			NOTES: bindings.kv({
				id: "9c456b877e434281884e8970cefd811c",
			}),
			AUTH_DB: bindings.d1({
				id: "2be3f8b8-2f27-4e89-93bf-33cbbb815425",
			}),
			BETTER_AUTH_URL: bindings.text("https://learn-mcp-step-04.asmayaseen.workers.dev"),
			BETTER_AUTH_SECRET: bindings.secret(),
		},
	},
});
