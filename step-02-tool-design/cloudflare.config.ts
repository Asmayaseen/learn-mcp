import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-02",
		compatibilityDate: "2026-12-11",
		entrypoint,
		env: {
			NOTES: bindings.kv({
				id: "dbd29b6e567b483494b9f83b7a1a9d6e",
			}),
		},
	},
});