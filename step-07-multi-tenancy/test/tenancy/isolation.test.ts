import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { describe, expect, it } from "vitest";
import { forTenant, lookupTenantRegistry, registerTenantTier, type DbEnv } from "../../src/db.ts";
import { createTenantEnvelope, tenantKey, tenantObjectName } from "../../src/tenant.ts";

function loadDevVars(): Record<string, string> {
	const out: Record<string, string> = {};
	const devVarsPath = path.resolve(".dev.vars");
	if (!fs.existsSync(devVarsPath)) return out;
	for (const line of fs.readFileSync(devVarsPath, "utf8").split(/\r?\n/)) {
		const idx = line.indexOf("=");
		if (idx > 0 && !line.trim().startsWith("#")) {
			out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
		}
	}
	return out;
}

function asConnectorUrl(ownerUrl: string): string {
	const u = new URL(ownerUrl);
	u.username = "stockroom_connector";
	u.password = process.env.STOCKROOM_DB_PASSWORD ?? "";
	return u.toString();
}

describe("Step 07 Hybrid Multi-Tenancy: Shared RLS + Dedicated Enterprise Routing", () => {
	it("generates strictly tenant-scoped KV keys, DO names, and workflow envelopes", () => {
		const ctx = {
			userId: "user_1",
			orgId: "org_karachi_01",
			orgName: "Karachi Distributors",
			role: "admin",
			tier: "shared" as const,
			hyperdriveBinding: "HYPERDRIVE" as const,
		};

		expect(tenantKey(ctx, "settings")).toBe("org:org_karachi_01:settings");
		expect(tenantObjectName(ctx, "user", ctx.userId)).toBe("org:org_karachi_01:user:user_1");

		const envl = createTenantEnvelope(ctx, "req_abc");
		expect(envl).toEqual({
			orgId: "org_karachi_01",
			userId: "user_1",
			requestId: "req_abc",
		});
	});

	it("routes shared tenants to shared Neon DB and enterprise tenants to dedicated Neon DB without cross-leakage", async () => {
		const vars = loadDevVars();
		const sharedOwner = process.env.NEON_SHARED_OWNER_URL || vars.NEON_SHARED_OWNER_URL;
		const entOwner = process.env.NEON_ENTERPRISE_OWNER_URL || vars.NEON_ENTERPRISE_OWNER_URL;

		if (!sharedOwner || !entOwner) {
			throw new Error("Both NEON_SHARED_OWNER_URL and NEON_ENTERPRISE_OWNER_URL are required.");
		}

		const dbEnv: DbEnv = {
			HYPERDRIVE: { connectionString: asConnectorUrl(sharedOwner) },
			HYPERDRIVE_ENTERPRISE: { connectionString: asConnectorUrl(entOwner) },
		};

		const sharedOrgId = "org_shared_test_07";
		const entOrgId = "org_ent_test_07";

		try {
			// Register one shared tenant and one dedicated enterprise tenant
			await registerTenantTier(dbEnv, sharedOrgId, "Shared Retailer", "shared");
			await registerTenantTier(dbEnv, entOrgId, "Enterprise MegaCorp", "enterprise");

			const sharedReg = await lookupTenantRegistry(dbEnv, sharedOrgId);
			const entReg = await lookupTenantRegistry(dbEnv, entOrgId);

			expect(sharedReg).toEqual({ tier: "shared", hyperdriveBinding: "HYPERDRIVE" });
			expect(entReg).toEqual({ tier: "enterprise", hyperdriveBinding: "HYPERDRIVE_ENTERPRISE" });

			// Write customer in shared tenant
			await forTenant(
				dbEnv,
				{ orgId: sharedOrgId, tier: "shared", hyperdriveBinding: "HYPERDRIVE" },
				async (client) => {
					await client.query(
						`INSERT INTO customers (org_id, customer_id, name, email, city)
                         VALUES ($1, 'CUST-S1', 'Shared Customer', 's@shared.test', 'Karachi')
                         ON CONFLICT DO NOTHING`,
						[sharedOrgId],
					);
				},
			);

			// Write customer in dedicated enterprise tenant
			await forTenant(
				dbEnv,
				{ orgId: entOrgId, tier: "enterprise", hyperdriveBinding: "HYPERDRIVE_ENTERPRISE" },
				async (client) => {
					await client.query(
						`INSERT INTO customers (org_id, customer_id, name, email, city)
                         VALUES ($1, 'CUST-E1', 'Enterprise VIP', 'vip@enterprise.test', 'Lahore')
                         ON CONFLICT DO NOTHING`,
						[entOrgId],
					);
				},
			);

			// Verify Enterprise data is physically absent from the Shared database even as owner
			const sharedAdmin = new pg.Client({ connectionString: sharedOwner });
			await sharedAdmin.connect();
			try {
				const leakCheck = await sharedAdmin.query("SELECT 1 FROM customers WHERE org_id = $1", [
					entOrgId,
				]);
				expect(leakCheck.rowCount).toBe(0);
			} finally {
				await sharedAdmin.end();
			}

			// Verify Enterprise database holds the enterprise customer
			const entCount = await forTenant(
				dbEnv,
				{ orgId: entOrgId, tier: "enterprise", hyperdriveBinding: "HYPERDRIVE_ENTERPRISE" },
				async (client) => {
					const res = await client.query(
						"SELECT name FROM customers WHERE org_id = $1 AND customer_id = 'CUST-E1'",
						[entOrgId],
					);
					return res.rows[0]?.name;
				},
			);
			expect(entCount).toBe("Enterprise VIP");
		} finally {
			// Cleanup test data from both databases
			for (const [ownerUrl, orgId] of [
				[sharedOwner, sharedOrgId],
				[entOwner, entOrgId],
			] as const) {
				const c = new pg.Client({ connectionString: ownerUrl });
				await c.connect();
				try {
					await c.query("BEGIN");
					await c.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
					await c.query("DELETE FROM customers WHERE org_id = $1", [orgId]);
					await c.query("DELETE FROM tenants WHERE org_id = $1", [orgId]);
					await c.query("COMMIT");
				} finally {
					await c.end();
				}
			}
		}
	});
});
