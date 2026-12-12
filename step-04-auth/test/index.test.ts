import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";

const SCHEMA_STATEMENTS = [
	`create table if not exists "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null)`,
	`create table if not exists "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade, "activeOrganizationId" text)`,
	`create table if not exists "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null)`,
	`create table if not exists "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null)`,
	`create table if not exists "jwks" ("id" text not null primary key, "publicKey" text not null, "privateKey" text not null, "createdAt" date not null, "expiresAt" date, "alg" text, "crv" text)`,
	`create table if not exists "oauthClient" ("id" text not null primary key, "clientId" text not null unique, "clientSecret" text, "clientDiscoveryId" text, "disabled" integer, "skipConsent" integer, "enableEndSession" integer, "subjectType" text, "scopes" text, "clientCredentialsScopes" text, "userId" text references "user" ("id") on delete cascade, "createdAt" date, "updatedAt" date, "name" text, "uri" text, "icon" text, "contacts" text, "tos" text, "policy" text, "softwareId" text, "softwareVersion" text, "softwareStatement" text, "redirectUris" text not null, "postLogoutRedirectUris" text, "backchannelLogoutUri" text, "backchannelLogoutSessionRequired" integer, "tokenEndpointAuthMethod" text, "applicationType" text, "jwks" text, "jwksUri" text, "grantTypes" text, "responseTypes" text, "requirePKCE" integer, "dpopBoundAccessTokens" integer, "referenceId" text, "metadata" text)`,
	`create table if not exists "oauthResource" ("id" text not null primary key, "identifier" text not null unique, "name" text not null, "accessTokenTtl" integer, "refreshTokenTtl" integer, "signingAlgorithm" text, "signingKeyId" text, "allowedScopes" text, "customClaims" text, "dpopBoundAccessTokensRequired" integer, "disabled" integer, "createdAt" date, "updatedAt" date, "policyVersion" integer, "metadata" text)`,
	`create table if not exists "oauthClientResource" ("id" text not null primary key, "clientId" text not null references "oauthClient" ("clientId") on delete cascade, "resourceId" text not null references "oauthResource" ("identifier") on delete cascade, "metadata" text, "createdAt" date)`,
	`create table if not exists "oauthRefreshToken" ("id" text not null primary key, "token" text not null unique, "clientId" text not null references "oauthClient" ("clientId") on delete cascade, "sessionId" text references "session" ("id") on delete set null, "userId" text not null references "user" ("id") on delete cascade, "referenceId" text, "authorizationCodeId" text, "resources" text, "requestedUserInfoClaims" text, "expiresAt" date not null, "createdAt" date not null, "revoked" date, "rotatedAt" date, "rotationReplayResponse" text, "rotationReplayExpiresAt" date, "authTime" date, "confirmation" text, "scopes" text not null)`,
	`create table if not exists "oauthAccessToken" ("id" text not null primary key, "token" text not null unique, "clientId" text not null references "oauthClient" ("clientId") on delete cascade, "sessionId" text references "session" ("id") on delete set null, "userId" text references "user" ("id") on delete cascade, "referenceId" text, "authorizationCodeId" text, "resources" text, "requestedUserInfoClaims" text, "refreshId" text references "oauthRefreshToken" ("id") on delete cascade, "expiresAt" date not null, "createdAt" date not null, "revoked" date, "confirmation" text, "scopes" text not null)`,
	`create table if not exists "oauthConsent" ("id" text not null primary key, "clientId" text not null references "oauthClient" ("clientId") on delete cascade, "userId" text references "user" ("id") on delete cascade, "referenceId" text, "resources" text, "requestedUserInfoClaims" text, "scopes" text not null, "createdAt" date not null, "updatedAt" date not null)`,
	`create table if not exists "oauthClientAssertion" ("id" text not null primary key, "expiresAt" date not null)`,
	`create table if not exists "organization" ("id" text not null primary key, "name" text not null, "slug" text not null unique, "logo" text, "createdAt" date not null, "metadata" text)`,
	`create table if not exists "member" ("id" text not null primary key, "organizationId" text not null references "organization" ("id") on delete cascade, "userId" text not null references "user" ("id") on delete cascade, "role" text not null, "createdAt" date not null)`,
	`create table if not exists "invitation" ("id" text not null primary key, "organizationId" text not null references "organization" ("id") on delete cascade, "email" text not null, "role" text, "status" text not null, "expiresAt" date not null, "createdAt" date not null, "inviterId" text not null references "user" ("id") on delete cascade)`,
];

beforeAll(async () => {
	for (const stmt of SCHEMA_STATEMENTS) {
		await env.AUTH_DB.prepare(stmt).run();
	}
});

describe("Step 04: Better Auth + D1 + Per-User MCP Notes", () => {
	it("rejects unauthenticated requests to /mcp with 401 and WWW-Authenticate", async () => {
		const response = await SELF.fetch("http://localhost:8787/mcp", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: "tools/list",
			}),
		});

		expect(response.status).toBe(401);
		const wwwAuth = response.headers.get("www-authenticate");
		expect(wwwAuth).toBeTruthy();
		expect(wwwAuth).toContain("resource_metadata=");
	});

	it("serves RFC 9728 protected resource metadata and RFC 8414 authorization server metadata", async () => {
		const expectedBase = env.BETTER_AUTH_URL.replace(/\/+$/, "");

		const prRes = await SELF.fetch("http://localhost:8787/.well-known/oauth-protected-resource");
		expect(prRes.status).toBe(200);
		const prJson = (await prRes.json()) as {
			resource: string;
			authorization_servers: string[];
		};
		expect(prJson.resource).toBe(`${expectedBase}/mcp`);
		expect(prJson.authorization_servers[0]).toContain(expectedBase);

		const asRes = await SELF.fetch("http://localhost:8787/.well-known/oauth-authorization-server");
		expect(asRes.status).toBe(200);
		const asJson = (await asRes.json()) as {
			issuer: string;
			client_id_metadata_document_supported?: boolean;
		};
		expect(asJson.issuer).toContain(expectedBase);
		expect(asJson.client_id_metadata_document_supported).toBe(true);
	});

	it("creates a personal company with admin role automatically on user signup", async () => {
		const signUpRes = await SELF.fetch("http://localhost:8787/api/auth/sign-up/email", {
			method: "POST",
			headers: {
				"content-type": "application/json",
				origin: "http://localhost:8787",
			},
			body: JSON.stringify({
				name: "Asma Yaseen",
				email: "asma@example.com",
				password: "StrongPassword123!",
			}),
		});

		expect(signUpRes.status).toBe(200);

		const memberRow = await env.AUTH_DB.prepare(
			`SELECT m.role AS role, o.name AS orgName
             FROM member m
             JOIN user u ON u.id = m.userId
             JOIN organization o ON o.id = m.organizationId
             WHERE u.email = ?1`,
		)
			.bind("asma@example.com")
			.first<{ role: string; orgName: string }>();

		expect(memberRow).toBeTruthy();
		expect(memberRow?.role).toBe("admin");
		expect(memberRow?.orgName).toBe("Asma Yaseen's Company");
	});

	it("isolates KV notes per user prefix", async () => {
		await env.NOTES.put(
			"user:user_alice:note:note_1111",
			JSON.stringify({
				id: "note_1111",
				ownerUserId: "user_alice",
				account: "Alpha Traders",
				category: "pricing",
				body: "Alice confidential pricing note",
				createdAt: new Date().toISOString(),
			}),
		);

		const bobList = await env.NOTES.list({ prefix: "user:user_bob:note:" });
		expect(bobList.keys).toHaveLength(0);

		const aliceList = await env.NOTES.list({ prefix: "user:user_alice:note:" });
		expect(aliceList.keys).toHaveLength(1);
	});
});
