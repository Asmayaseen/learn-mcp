import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

describe("Stateless MCP Server concurrency", () => {
	it("handles 20 concurrent greet calls without mixing request state", async () => {
		const names = Array.from({ length: 20 }, (_, i) => `User-${i + 1}`);

		const responses = await Promise.all(
			names.map(async (name, index) => {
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
							name: "greet",
							arguments: { name },
						},
					}),
				});

				expect(res.status).toBe(200);
				const text = await res.text();
				return { expectedName: name, body: text };
			}),
		);

		for (const { expectedName, body } of responses) {
			expect(body).toContain(`Hello, ${expectedName}!`);
		}
	});
});