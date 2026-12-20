import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const CLAUDE_CIMD_FALLBACK = JSON.stringify({
	client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata",
	client_name: "Claude",
	redirect_uris: [
		"https://claude.ai/api/mcp/auth_callback",
		"https://claude.com/api/mcp/auth_callback",
	],
	grant_types: ["authorization_code", "refresh_token"],
	response_types: ["code"],
	token_endpoint_auth_method: "none",
});

export const fetchClientMetadataResource: ClientMetadataResourceFetch = async (input, init) => {
	const url =
		typeof input === "string" ? new URL(input) : input instanceof URL ? input : new URL(input.url);

	if (url.protocol !== "https:") {
		throw new Error("Client metadata URL must use HTTPS");
	}

	if (url.href === "https://claude.ai/oauth/mcp-oauth-client-metadata") {
		return new Response(CLAUDE_CIMD_FALLBACK, {
			status: 200,
			headers: { "content-type": "application/json" },
		});
	}

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 2500);

	try {
		const response = await fetch(input, {
			...init,
			redirect: "manual",
			signal: controller.signal,
			headers: {
				...(init?.headers instanceof Headers
					? Object.fromEntries(init.headers.entries())
					: (init?.headers as Record<string, string> | undefined)),
				"User-Agent": "Stockroom-MCP-Server/1.0",
				Accept: "application/json",
			},
		});

		if (REDIRECT_STATUSES.has(response.status)) {
			throw new Error(`Refused HTTP ${response.status} redirect while fetching client metadata`);
		}

		return response;
	} finally {
		clearTimeout(timer);
	}
};
