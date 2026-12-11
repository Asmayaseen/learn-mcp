import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// Deliberately badly designed toolset for comparison (not registered on the live server)
export function registerBadNotesTool(server: McpServer) {
	server.registerTool(
		"manage_data",
		{
			// Vague name, no title, no description, loose free-text schema, no outputSchema, no annotations
			inputSchema: {
				action: z.string(),
				query: z.string().optional(),
				payload: z.string().optional(),
			},
		},
		async ({ action, query, payload }) => {
			if (!action) {
				throw new Error("ERR_BAD_REQ");
			}
			return {
				content: [
					{
						type: "text",
						text: JSON.stringify({ status: "ok", action, query, payload }),
					},
				],
			};
		},
	);
}