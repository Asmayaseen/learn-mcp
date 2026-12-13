import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

const nodeBuiltins = [
    "assert", "buffer", "crypto", "dns", "events", "fs", "net", "os",
    "path", "stream", "string_decoder", "tls", "url", "util", "util/types",
    /^node:/,
];

export default defineConfig({
    test: {
        testTimeout: 30000,
        projects: [
            {
                plugins: [cloudflareTest({ config: true })],
                test: {
                    name: "worker",
                    include: ["test/index.test.ts"],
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
                    name: "rls-matrix",
                    environment: "node",
                    testTimeout: 30000,
                    include: ["test/rls-matrix.test.ts"],
                },
            },
        ],
    },
});