import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { assertAdminRole, resolveTenantContext, tenantKey } from "../../src/tenant.ts";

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

describe("Step 07 Membership Lifecycle, Role Re-Verification & KV Isolation", () => {
	it("immediately revokes access when a member is removed or demoted in D1", async () => {
		const now = new Date().toISOString();
		await env.AUTH_DB.prepare(
			"INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u_alice', 'Alice', 'alice@step07.test', 1, ?1, ?1)",
		)
			.bind(now)
			.run();
		await env.AUTH_DB.prepare(
			"INSERT INTO organization (id, name, slug, createdAt) VALUES ('org_lifecycle', 'Lifecycle Co', 'lifecycle-co', ?1)",
		)
			.bind(now)
			.run();
		await env.AUTH_DB.prepare(
			"INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES ('m_alice', 'org_lifecycle', 'u_alice', 'admin', ?1)",
		)
			.bind(now)
			.run();

		const ctx1 = await resolveTenantContext(env, "u_alice", "org_lifecycle");
		expect(ctx1.role).toBe("admin");
		expect(() => assertAdminRole(ctx1, "invite members")).not.toThrow();

		await env.AUTH_DB.prepare("UPDATE member SET role = 'member' WHERE id = 'm_alice'").run();
		const ctx2 = await resolveTenantContext(env, "u_alice", "org_lifecycle");
		expect(ctx2.role).toBe("member");
		expect(() => assertAdminRole(ctx2, "invite members")).toThrow(/FORBIDDEN/);

		await env.AUTH_DB.prepare("DELETE FROM member WHERE id = 'm_alice'").run();
		await expect(resolveTenantContext(env, "u_alice", "org_lifecycle")).rejects.toThrow(
			/FORBIDDEN/,
		);
	});

	it("isolates Workers KV settings keys by org:<orgId>:settings", async () => {
		await env.SETTINGS_KV.put(
			tenantKey({ orgId: "org_one" }, "settings"),
			JSON.stringify({ orgId: "org_one", currency: "PKR" }),
		);
		await env.SETTINGS_KV.put(
			tenantKey({ orgId: "org_two" }, "settings"),
			JSON.stringify({ orgId: "org_two", currency: "USD" }),
		);

		const one = await env.SETTINGS_KV.get<{ currency: string }>("org:org_one:settings", "json");
		const two = await env.SETTINGS_KV.get<{ currency: string }>("org:org_two:settings", "json");

		expect(one?.currency).toBe("PKR");
		expect(two?.currency).toBe("USD");
	});

	it("blocks invitation acceptance when signed-in user email does not match invitation email", async () => {
		const now = new Date().toISOString();
		const expires = new Date(Date.now() + 86400_000).toISOString();

		await env.AUTH_DB.prepare(
			"INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u_owner', 'Owner', 'owner@invite.test', 1, ?1, ?1)",
		)
			.bind(now)
			.run();
		await env.AUTH_DB.prepare(
			"INSERT INTO organization (id, name, slug, createdAt) VALUES ('org_invite', 'Invite Corp', 'invite-corp', ?1)",
		)
			.bind(now)
			.run();
		await env.AUTH_DB.prepare(
			"INSERT INTO invitation (id, organizationId, email, role, status, expiresAt, createdAt, inviterId) VALUES ('inv_001', 'org_invite', 'intended@invite.test', 'member', 'pending', ?1, ?2, 'u_owner')",
		)
			.bind(expires, now)
			.run();

		const signUpRes = await SELF.fetch("http://localhost:8787/api/auth/sign-up/email", {
			method: "POST",
			headers: {
				"content-type": "application/json",
				origin: "http://localhost:8787",
			},
			body: JSON.stringify({
				name: "Wrong Person",
				email: "wrong@invite.test",
				password: "StrongPassword123!",
			}),
		});
		expect(signUpRes.status).toBe(200);
		const cookie = signUpRes.headers.get("set-cookie") ?? "";

		const acceptRes = await SELF.fetch("http://localhost:8787/api/tenant/accept-invite", {
			method: "POST",
			headers: {
				"content-type": "application/json",
				cookie,
			},
			body: JSON.stringify({ invitationId: "inv_001" }),
		});
		expect(acceptRes.status).toBe(403);
	});
});
