import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

describe("Stateless MCP Server concurrency", () => {
    it("handles 20 concurrent create_note calls without mixing request state", async () => {
        const accounts = Array.from({ length: 20 }, (_, i) => `Account-${i + 1}`);

        const responses = await Promise.all(
            accounts.map(async (account, index) => {
                const res = await SELF.fetch("http://example.com/mcp", {
                    method: "POST",
                    headers: {
                        "content-type": "application/json",
                        accept: "application/json, text/event-stream",
                    },
                    body: JSON.stringify({
                        jsonrpc: "2.0",
                        id: index + 1,
                        method: "tools/call",
                        params: {
                            name: "create_note",
                            arguments: {
                                account,
                                category: "general",
                                body: `Follow-up note for ${account}`,
                            },
                        },
                    }),
                });

                expect(res.status).toBe(200);
                const text = await res.text();
                return { expectedAccount: account, body: text };
            }),
        );

        for (const { expectedAccount, body } of responses) {
            expect(body).toContain(expectedAccount);
        }
    });
});
