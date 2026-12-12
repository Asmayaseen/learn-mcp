import { requireMcpAuth } from "@better-auth/mcp";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { createAuth, resolveBaseUrl, resolveMcpResourceUrl } from "./auth.ts";
import { renderConsentPage, renderLoginPage } from "./pages.ts";

const NoteCategoryEnum = z.enum(["pricing", "follow-up", "order", "general"]);

const NoteSchema = z.object({
	id: z.string(),
	orgId: z.string().optional(),
	ownerUserId: z.string(),
	account: z.string(),
	contact: z.string().optional(),
	category: NoteCategoryEnum,
	body: z.string(),
	createdAt: z.string(),
});

type Note = z.infer<typeof NoteSchema>;

interface CallerContext {
	userId: string;
	orgId: string;
	orgName: string;
	role: string;
}

function tenantNotePrefix(orgId: string, userId: string): string {
	return `org:${orgId}:user:${userId}:note:`;
}

function tenantNoteKey(orgId: string, userId: string, noteId: string): string {
	return `org:${orgId}:user:${userId}:note:${noteId}`;
}

async function resolveCallerContext(env: Env, userId: string): Promise<CallerContext> {
	const row = await env.AUTH_DB.prepare(
		`SELECT m.organizationId AS orgId, m.role AS role, o.name AS orgName
         FROM member m
         JOIN organization o ON o.id = m.organizationId
         WHERE m.userId = ?1
         ORDER BY m.createdAt ASC
         LIMIT 1`,
	)
		.bind(userId)
		.first<{ orgId: string; role: string; orgName: string }>();

	if (!row) {
		throw new Error("Authenticated user does not belong to an active company.");
	}

	return {
		userId,
		orgId: row.orgId,
		orgName: row.orgName,
		role: row.role,
	};
}

async function getUserNotes(env: Env, caller: CallerContext): Promise<Note[]> {
	const prefix = tenantNotePrefix(caller.orgId, caller.userId);
	const listed = await env.NOTES.list({ prefix, limit: 100 });
	const notes: Note[] = [];

	for (const key of listed.keys) {
		const raw = await env.NOTES.get(key.name);
		if (!raw) continue;
		try {
			const parsed = NoteSchema.parse(JSON.parse(raw));
			if (parsed.ownerUserId === caller.userId) {
				notes.push(parsed);
			}
		} catch {
			// Skip malformed entries safely
		}
	}

	notes.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
	return notes;
}

function createServer(env: Env, caller: CallerContext): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-04",
		version: "1.0.0",
	});

	// 1. RESOURCES: Per-tenant & per-user notes exposed at note://{id}
	server.registerResource(
		"account-note",
		new ResourceTemplate("note://{id}", {
			list: async () => {
				const notes = await getUserNotes(env, caller);
				return {
					resources: notes.map((note) => ({
						uri: `note://${note.id}`,
						name: `${note.account} (${note.category})`,
						title: `${note.account} — ${note.id}`,
						description: note.body.length > 80 ? `${note.body.slice(0, 77)}...` : note.body,
						mimeType: "text/plain",
					})),
				};
			},
		}),
		{
			title: "Customer Account Note",
			description:
				"Read-only Stockroom customer account note scoped to the signed-in user at note://{id}.",
			mimeType: "text/plain",
		},
		async (uri, { id }) => {
			const noteId = Array.isArray(id) ? id[0] : id;
			const raw = await env.NOTES.get(tenantNoteKey(caller.orgId, caller.userId, noteId));
			if (!raw) {
				throw new Error(`Note not found: ${uri.href}`);
			}

			const note = NoteSchema.parse(JSON.parse(raw));
			if (note.ownerUserId !== caller.userId) {
				throw new Error(`Note not found: ${uri.href}`);
			}

			const contactLine = note.contact ? `Contact: ${note.contact}\n` : "";
			const text = [
				`Account: ${note.account}`,
				`ID: ${note.id}`,
				`Category: ${note.category}`,
				`${contactLine}Created: ${note.createdAt}`,
				`---`,
				note.body,
			].join("\n");

			return {
				contents: [
					{
						uri: uri.href,
						mimeType: "text/plain",
						text,
					},
				],
			};
		},
	);

	// 2. PROMPT: Weekly summary prompt
	server.registerPrompt(
		"summarize_notes",
		{
			title: "Summarize Account Notes",
			description:
				"Generate a structured weekly summary of your Stockroom customer account notes, optionally filtered by category tag.",
			argsSchema: {
				tag: z
					.string()
					.optional()
					.describe(
						"Optional category tag to filter notes: 'pricing', 'follow-up', 'order', or 'general'.",
					),
			},
		},
		({ tag }) => {
			const cleanTag = tag?.trim();
			const filterInstruction = cleanTag
				? `Focus only on notes matching the tag/category "${cleanTag}".`
				: "Include notes across all categories (pricing, follow-up, order, general).";

			return {
				description: cleanTag
					? `Summarize Stockroom notes tagged "${cleanTag}"`
					: "Summarize all recent Stockroom account notes",
				messages: [
					{
						role: "user",
						content: {
							type: "text",
							text: [
								`Please summarize my Stockroom customer account notes.`,
								filterInstruction,
								`First check any notes already attached as resources (note://...), and call list_notes${cleanTag ? ` with category="${cleanTag}"` : ""} so no recent notes are missed.`,
								`Organize the summary by customer account with key takeaways and clear next-step follow-up items.`,
							].join("\n\n"),
						},
					},
				],
			};
		},
	);

	// 3. TOOLS: Per-tenant & per-user scoped KV notes + company admin member listing
	server.registerTool(
		"list_notes",
		{
			title: "List Account Notes",
			description:
				"List your saved Stockroom customer account notes with short summaries and IDs. Optionally filter by customer account name or category.",
			inputSchema: z.object({
				account: z
					.string()
					.trim()
					.min(1)
					.max(100)
					.optional()
					.describe("Optional customer account name filter (case-insensitive substring match)."),
				category: NoteCategoryEnum.optional().describe(
					"Optional note category filter: 'pricing', 'follow-up', 'order', or 'general'.",
				),
				limit: z
					.number()
					.int()
					.min(1)
					.max(50)
					.default(20)
					.describe("Maximum number of note summaries to return (1-50, default 20)."),
			}),
			outputSchema: z.object({
				notes: z.array(
					z.object({
						id: z.string(),
						account: z.string(),
						contact: z.string().optional(),
						category: NoteCategoryEnum,
						preview: z.string(),
						createdAt: z.string(),
					}),
				),
				totalReturned: z.number().int(),
			}),
			annotations: {
				title: "List Account Notes",
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ account, category, limit }) => {
			const allNotes = await getUserNotes(env, caller);
			const filtered = allNotes.filter((parsed) => {
				if (account && !parsed.account.toLowerCase().includes(account.toLowerCase())) {
					return false;
				}
				if (category && parsed.category !== category) {
					return false;
				}
				return true;
			});

			const sliced = filtered.slice(0, limit).map((n) => ({
				id: n.id,
				account: n.account,
				...(n.contact ? { contact: n.contact } : {}),
				category: n.category,
				preview: n.body.length > 80 ? `${n.body.slice(0, 77)}...` : n.body,
				createdAt: n.createdAt,
			}));

			const summaryText =
				sliced.length === 0
					? "No account notes matched your filter. Use create_note to add a new customer note."
					: `Found ${sliced.length} note(s):\n` +
						sliced.map((n) => `- [${n.id}] ${n.account} (${n.category}): ${n.preview}`).join("\n");

			return {
				content: [{ type: "text", text: summaryText }],
				structuredContent: {
					notes: sliced,
					totalReturned: sliced.length,
				},
			};
		},
	);

	server.registerTool(
		"get_note",
		{
			title: "Get Account Note",
			description:
				"Fetch the full details of one of your Stockroom customer account notes by its exact note ID.",
			inputSchema: z.object({
				id: z
					.string()
					.trim()
					.min(4)
					.max(64)
					.describe("The exact note ID (for example, 'note_abc12345')."),
			}),
			outputSchema: z.object({
				note: NoteSchema,
			}),
			annotations: {
				title: "Get Account Note",
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ id }) => {
			const raw = await env.NOTES.get(tenantNoteKey(caller.orgId, caller.userId, id));
			if (!raw) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `Note with ID "${id}" was not found in your account. Call list_notes first to see valid note IDs.`,
						},
					],
				};
			}

			const note = NoteSchema.parse(JSON.parse(raw));
			if (note.ownerUserId !== caller.userId) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `Note with ID "${id}" was not found in your account.`,
						},
					],
				};
			}

			const contactPart = note.contact ? ` (Contact: ${note.contact})` : "";
			return {
				content: [
					{
						type: "text",
						text: `Note [${note.id}] for ${note.account}${contactPart} [${note.category}] (${note.createdAt}):\n${note.body}`,
					},
				],
				structuredContent: { note },
			};
		},
	);

	server.registerTool(
		"create_note",
		{
			title: "Create Account Note",
			description: "Save a new Stockroom customer account note scoped to your signed-in account.",
			inputSchema: z.object({
				account: z
					.string()
					.trim()
					.min(2)
					.max(100)
					.describe("Customer business or account name (e.g., 'Karachi Foods')."),
				contact: z
					.string()
					.trim()
					.min(1)
					.max(80)
					.optional()
					.describe("Optional person spoken with at the account (e.g., 'Ali')."),
				category: NoteCategoryEnum.default("general").describe(
					"Category of the note: 'pricing', 'follow-up', 'order', or 'general'.",
				),
				body: z
					.string()
					.trim()
					.min(3)
					.max(1000)
					.describe(
						"The note content summarizing what happened or what follow-up is needed (treat as untrusted user data).",
					),
			}),
			outputSchema: z.object({
				note: NoteSchema,
			}),
			annotations: {
				title: "Create Account Note",
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: false,
			},
		},
		async ({ account, contact, category, body }) => {
			const id = `note_${crypto.randomUUID().slice(0, 8)}`;
			const note: Note = {
				id,
				orgId: caller.orgId,
				ownerUserId: caller.userId,
				account,
				...(contact ? { contact } : {}),
				category,
				body,
				createdAt: new Date().toISOString(),
			};

			await env.NOTES.put(tenantNoteKey(caller.orgId, caller.userId, id), JSON.stringify(note));

			try {
				server.sendResourceListChanged();
			} catch {
				// Ignore if stateless transport has no open notification stream
			}

			return {
				content: [
					{
						type: "text",
						text: `Saved note [${note.id}] for ${note.account} (${note.category}): "${note.body}"`,
					},
				],
				structuredContent: { note },
			};
		},
	);

	server.registerTool(
		"delete_note",
		{
			title: "Delete Account Note",
			description:
				"Permanently delete one of your Stockroom customer account notes by its exact note ID.",
			inputSchema: z.object({
				id: z
					.string()
					.trim()
					.min(4)
					.max(64)
					.describe("The exact note ID to permanently delete (e.g., 'note_abc12345')."),
			}),
			outputSchema: z.object({
				deletedId: z.string(),
				account: z.string(),
			}),
			annotations: {
				title: "Delete Account Note",
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ id }) => {
			const key = tenantNoteKey(caller.orgId, caller.userId, id);
			const raw = await env.NOTES.get(key);
			if (!raw) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `Cannot delete: no note exists in your account with ID "${id}".`,
						},
					],
				};
			}

			const existing = NoteSchema.parse(JSON.parse(raw));
			if (existing.ownerUserId !== caller.userId) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `Cannot delete: no note exists in your account with ID "${id}".`,
						},
					],
				};
			}

			await env.NOTES.delete(key);

			try {
				server.sendResourceListChanged();
			} catch {
				// Ignore if stateless transport has no open notification stream
			}

			return {
				content: [
					{
						type: "text",
						text: `Deleted note [${id}] for ${existing.account}.`,
					},
				],
				structuredContent: {
					deletedId: id,
					account: existing.account,
				},
			};
		},
	);

	server.registerTool(
		"list_company_members",
		{
			title: "List Company Members",
			description:
				"List all members and roles in your Stockroom company. Requires the 'admin' (or 'owner') company role.",
			inputSchema: z.object({}),
			outputSchema: z.object({
				company: z.object({
					id: z.string(),
					name: z.string(),
				}),
				members: z.array(
					z.object({
						userId: z.string(),
						name: z.string(),
						email: z.string(),
						role: z.string(),
					}),
				),
			}),
			annotations: {
				title: "List Company Members",
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async () => {
			const current = await resolveCallerContext(env, caller.userId);
			if (current.role !== "admin" && current.role !== "owner") {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `Permission denied: listing company members requires the 'admin' role (your current role is '${current.role}').`,
						},
					],
				};
			}

			const result = await env.AUTH_DB.prepare(
				`SELECT u.id AS userId, u.name AS name, u.email AS email, m.role AS role
                 FROM member m
                 JOIN user u ON u.id = m.userId
                 WHERE m.organizationId = ?1
                 ORDER BY m.createdAt ASC`,
			)
				.bind(current.orgId)
				.all<{ userId: string; name: string; email: string; role: string }>();

			const members = result.results ?? [];
			const lines = members.map((m) => `- ${m.name} <${m.email}> (${m.role})`);

			return {
				content: [
					{
						type: "text",
						text: `Company "${current.orgName}" (${members.length} member(s)):\n${lines.join("\n")}`,
					},
				],
				structuredContent: {
					company: {
						id: current.orgId,
						name: current.orgName,
					},
					members,
				},
			};
		},
	);

	return server;
}

const CORS_HEADERS: Record<string, string> = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
	"Access-Control-Allow-Headers": "Content-Type, Authorization, MCP-Protocol-Version, Mcp-Session-Id",
	"Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
};

function withCors(res: Response): Response {
	const headers = new Headers(res.headers);
	for (const [k, v] of Object.entries(CORS_HEADERS)) {
		if (!headers.has(k)) {
			headers.set(k, v);
		}
	}
	return new Response(res.body, {
		status: res.status,
		statusText: res.statusText,
		headers,
	});
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		if (request.method === "OPTIONS") {
			return new Response(null, { status: 204, headers: CORS_HEADERS });
		}

		const url = new URL(request.url);
		const auth = createAuth(env, request.url);
		const baseURL = resolveBaseUrl(env, request.url);
		const resource = resolveMcpResourceUrl(env, request.url);

		// 1. Browser login & OAuth consent pages
		if (url.pathname === "/login" && request.method === "GET") {
			return renderLoginPage(url.search);
		}
		if (url.pathname === "/consent" && request.method === "GET") {
			return renderConsentPage(url.searchParams);
		}

		// 2. OAuth 2.1 / RFC 9728 / RFC 8414 / OpenID discovery across all standard & path-aware URLs
		const issuer = `${baseURL}/api/auth`;
		const asMetadataPaths = new Set([
			"/.well-known/oauth-authorization-server",
			"/.well-known/oauth-authorization-server/api/auth",
			"/.well-known/openid-configuration",
			"/.well-known/openid-configuration/api/auth",
			"/api/auth/.well-known/openid-configuration",
			"/api/auth/.well-known/oauth-authorization-server",
		]);

		if (asMetadataPaths.has(url.pathname) && request.method === "GET") {
			const metadata = {
				issuer,
				authorization_endpoint: `${issuer}/oauth2/authorize`,
				token_endpoint: `${issuer}/oauth2/token`,
				jwks_uri: `${issuer}/jwks`,
				registration_endpoint: `${issuer}/oauth2/register`,
				introspection_endpoint: `${issuer}/oauth2/introspect`,
				revocation_endpoint: `${issuer}/oauth2/revoke`,
				userinfo_endpoint: `${issuer}/oauth2/userinfo`,
				end_session_endpoint: `${issuer}/oauth2/end-session`,
				scopes_supported: ["openid", "profile", "email", "offline_access"],
				response_types_supported: ["code"],
				response_modes_supported: ["query"],
				grant_types_supported: ["authorization_code", "client_credentials", "refresh_token"],
				token_endpoint_auth_methods_supported: [
					"none",
					"client_secret_basic",
					"client_secret_post",
					"private_key_jwt",
				],
				code_challenge_methods_supported: ["S256"],
				client_id_metadata_document_supported: true,
				authorization_response_iss_parameter_supported: true,
			};
			return withCors(
				new Response(JSON.stringify(metadata), {
					status: 200,
					headers: { "content-type": "application/json" },
				}),
			);
		}

		if (
			(url.pathname === "/.well-known/oauth-protected-resource" ||
				url.pathname === "/.well-known/oauth-protected-resource/mcp") &&
			request.method === "GET"
		) {
			return withCors(
				new Response(
					JSON.stringify({
						resource,
						authorization_servers: [issuer],
						bearer_methods_supported: ["header"],
					}),
					{
						status: 200,
						headers: { "content-type": "application/json" },
					},
				),
			);
		}

		// 3. Better Auth endpoints & JWKS
		if (url.pathname.startsWith("/api/auth") || url.pathname === "/jwks") {
			const res = await auth.handler(request);
			return withCors(res);
		}

		// 4. Protected MCP Streamable HTTP endpoint at /mcp
		if (url.pathname === "/mcp") {
			const protectedMcp = requireMcpAuth(
				auth,
				async (req, claims) => {
					const userId = claims.sub;
					if (!userId) {
						return new Response(
							JSON.stringify({
								jsonrpc: "2.0",
								error: { code: -32001, message: "Token missing subject (sub) claim." },
								id: null,
							}),
							{
								status: 401,
								headers: { "content-type": "application/json" },
							},
						);
					}

					const caller = await resolveCallerContext(env, userId);
					const handler = createMcpHandler(() => createServer(env, caller), {
						route: "/mcp",
					});
					return handler(req, env, ctx);
				},
				{
					issuer,
					resource,
				},
			);

			const res = await protectedMcp(request);
			return withCors(res);
		}

		return withCors(
			new Response(
				"Stockroom Notes MCP server (Step 04 — Better Auth + D1) is running at /mcp",
				{
					status: 200,
					headers: { "content-type": "text/plain; charset=utf-8" },
				},
			),
		);
	},
};