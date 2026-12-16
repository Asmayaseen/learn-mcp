import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { Kysely } from "kysely";
import { D1Dialect } from "kysely-d1";
import { fetchClientMetadataResource } from "./oauth-network.ts";

export function resolveBaseUrl(env: Env, requestUrl?: string): string {
	const configured = env.BETTER_AUTH_URL?.trim();
	if (configured) {
		return configured.replace(/\/+$/, "");
	}
	if (requestUrl) {
		return new URL(requestUrl).origin;
	}
	return "https://learn-mcp-step-07-v2.asmayaseen.workers.dev";
}

export function resolveMcpResourceUrl(env: Env, requestUrl?: string): string {
	return `${resolveBaseUrl(env, requestUrl)}/mcp`;
}

export function createAuth(env: Env, requestUrl?: string) {
	const baseURL = resolveBaseUrl(env, requestUrl);
	const resource = resolveMcpResourceUrl(env, requestUrl);
	const db = new Kysely({
		dialect: new D1Dialect({ database: env.AUTH_DB }),
	});

	return betterAuth({
		appName: "Stockroom Sales Assistant",
		baseURL,
		secret: env.BETTER_AUTH_SECRET,
		database: {
			db,
			type: "sqlite",
		},
		emailAndPassword: {
			enabled: true,
		},
		trustedOrigins: [
			baseURL,
			"http://localhost:8787",
			"https://learn-mcp-step-07-v2.asmayaseen.workers.dev",
			"https://claude.ai",
			"https://chatgpt.com",
		],
		plugins: [
			jwt({
				jwks: {
					keyPairConfig: {
						alg: "ES256",
					},
				},
			}),
			mcp({
				loginPage: "/login",
				consentPage: "/consent",
				resource,
				allowDynamicClientRegistration: true,
				allowUnauthenticatedClientRegistration: true,
				clientRegistrationDefaultApplicationType: "infer",
			}),
			cimd({
				fetchClientMetadataResource,
				metadataProfile: "mcp-2026-07-28",
			}),
			organization(),
		],
		databaseHooks: {
			user: {
				create: {
					after: async (user) => {
						const orgId = `org_${crypto.randomUUID().slice(0, 12)}`;
						const memberId = `mem_${crypto.randomUUID().slice(0, 12)}`;
						const now = new Date().toISOString();
						const displayName = user.name?.trim() || user.email.split("@")[0] || "Workspace";
						const slug = `${displayName
							.toLowerCase()
							.replace(/[^a-z0-9]+/g, "-")
							.replace(/^-|-$/g, "")}-${orgId.slice(-6)}`;

						await env.AUTH_DB.prepare(
							"INSERT INTO organization (id, name, slug, createdAt) VALUES (?1, ?2, ?3, ?4)",
						)
							.bind(orgId, `${displayName} Studio`, slug, now)
							.run();

						await env.AUTH_DB.prepare(
							"INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?1, ?2, ?3, ?4, ?5)",
						)
							.bind(memberId, orgId, user.id, "admin", now)
							.run();
					},
				},
			},
		},
	});
}

export type AppAuth = ReturnType<typeof createAuth>;
