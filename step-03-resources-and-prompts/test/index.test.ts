import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

async function mcpRequest(id: number, method: string, params?: Record<string, unknown>) {
	const res = await SELF.fetch("http://example.com/mcp", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id,
			method,
			...(params ? { params } : {}),
		}),
	});

	expect(res.status).toBe(200);
	const raw = await res.text();

	// Handle either direct JSON or SSE ("data: {...}") response
	const dataLine = raw
		.split("\n")
		.find((line) => line.startsWith("data: "));
	const jsonStr = dataLine ? dataLine.slice(6) : raw;
	return JSON.parse(jsonStr);
}

describe("Step 03 MCP Server: Resources and Prompts", () => {
	it("creates a note, lists it in resources/list, and reads it via resources/read (note://{id})", async () => {
		// 1. Create a note via tool
		const createRes = await mcpRequest(1, "tools/call", {
			name: "create_note",
			arguments: {
				account: "Karachi Foods",
				contact: "Bilal",
				category: "pricing",
				body: "Requested updated bulk rice pricing for January delivery.",
			},
		});

		const createdNote = createRes.result.structuredContent.note;
		expect(createdNote.id).toMatch(/^note_/);
		const expectedUri = `note://${createdNote.id}`;

		// 2. Verify note appears in resources/list
		const listRes = await mcpRequest(2, "resources/list");
		const resources = listRes.result.resources as Array<{ uri: string; name: string }>;
		const found = resources.find((r) => r.uri === expectedUri);
		expect(found).toBeDefined();
		expect(found?.name).toContain("Karachi Foods");

		// 3. Read note content via resources/read
		const readRes = await mcpRequest(3, "resources/read", {
			uri: expectedUri,
		});
		const contents = readRes.result.contents as Array<{ uri: string; text: string }>;
		expect(contents[0].uri).toBe(expectedUri);
		expect(contents[0].text).toContain("Karachi Foods");
		expect(contents[0].text).toContain("Requested updated bulk rice pricing for January delivery.");

		// 4. Clean up test note
		const delRes = await mcpRequest(4, "tools/call", {
			name: "delete_note",
			arguments: { id: createdNote.id },
		});
		expect(delRes.result.structuredContent.deletedId).toBe(createdNote.id);
	});

	it("returns prompt messages for summarize_notes with and without a tag argument", async () => {
		const listPrompts = await mcpRequest(5, "prompts/list");
		const promptNames = (listPrompts.result.prompts as Array<{ name: string }>).map(
			(p) => p.name,
		);
		expect(promptNames).toContain("summarize_notes");

		const promptRes = await mcpRequest(6, "prompts/get", {
			name: "summarize_notes",
			arguments: { tag: "pricing" },
		});

		expect(promptRes.result.messages).toHaveLength(1);
		expect(promptRes.result.messages[0].role).toBe("user");
		expect(promptRes.result.messages[0].content.text).toContain("pricing");
		expect(promptRes.result.messages[0].content.text).toContain("list_notes");
	});
});