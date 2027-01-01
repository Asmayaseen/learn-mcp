import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

const nodeBuiltins = [
	"assert",
	"buffer",
	"crypto",
	"dns",
	"events",
	"fs",
	"net",
	"os",
	"path",
	"stream",
	"string_decoder",
	"tls",
	"url",
	"util",
	"util/types",
	/^node:/,
];

export default defineConfig({
	test: {
		testTimeout: 60000,
		projects: [
			{
				plugins: [cloudflareTest({ config: true })],
				test: {
					name: "worker",
					include: ["test/index.test.ts", "test/security.test.ts", "test/billing.test.ts", "test/tenancy/membership-lifecycle.test.ts"],
					deps: {
						optimizer: {
							ssr: {
								enabled: true,
								include: ["pg"],
								rolldownOptions: {
									external: nodeBuiltins,
								},
							},
						},
					},
				},
			},
			{
				test: {
					name: "rls-and-tenancy",
					environment: "node",
					testTimeout: 60000,
					include: ["test/rls-matrix.test.ts", "test/tenancy/isolation.test.ts", "test/semantic-search.test.ts"],
				},
			},
		],
	},
});

