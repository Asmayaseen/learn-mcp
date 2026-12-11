import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

function createServer(): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-01",
		version: "1.0.0",
	});

	server.registerTool(
		"greet",
		{
			title: "Greet User",
			description:
				"Return a friendly greeting for a person by name. Use this when the user asks to greet or welcome someone.",
			inputSchema: {
				name: z.string().min(1).describe("The name of the person to greet"),
			},
		},
		async ({ name }) => {
			return {
				content: [
					{
						type: "text",
						text: `Hello, ${name}! Welcome to Stockroom's MCP server.`,
					},
				],
			};
		},
	);

	server.registerTool(
		"get_time",
		{
			title: "Get Current Time",
			description:
				"Return the current date and time, optionally formatted for a specific IANA timezone such as Asia/Karachi or America/New_York. Use this when the user asks for the current time or date.",
			inputSchema: {
				timezone: z
					.string()
					.min(1)
					.optional()
					.describe(
						"Optional IANA timezone identifier (for example, 'Asia/Karachi' or 'UTC'). Defaults to UTC if omitted.",
					),
			},
		},
		async ({ timezone }) => {
			const tz = timezone?.trim() || "UTC";
			try {
				const formatted = new Intl.DateTimeFormat("en-US", {
					timeZone: tz,
					dateStyle: "full",
					timeStyle: "long",
				}).format(new Date());

				return {
					content: [
						{
							type: "text",
							text: `Current time in ${tz}: ${formatted}`,
						},
					],
				};
			} catch {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `Invalid IANA timezone: "${tz}". Please provide a valid timezone like "Asia/Karachi" or "UTC".`,
						},
					],
				};
			}
		},
	);

	return server;
}

const mcpHandler = createMcpHandler(createServer, {
	route: "/mcp",
});

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname === "/mcp") {
			return mcpHandler(request, env, ctx);
		}
		return new Response("MCP server is running. Connect at /mcp", {
			status: 200,
			headers: { "content-type": "text/plain; charset=utf-8" },
		});
	},
};