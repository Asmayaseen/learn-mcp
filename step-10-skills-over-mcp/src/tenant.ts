import type { Client } from "pg";

export type TenantTier = "shared" | "enterprise";

export interface TenantContext {
	userId: string;
	orgId: string;
	orgName: string;
	role: string;
	tier: TenantTier;
	hyperdriveBinding: "HYPERDRIVE" | "HYPERDRIVE_ENTERPRISE";
}

export interface TenantEnvelope {
	orgId: string;
	userId: string;
	requestId: string;
}

export interface CompanySettings {
	orgId: string;
	currency: string;
	taxRate: string;
	lowStockThreshold: number;
	updatedAt: string;
}

export interface TenantEnv {
	AUTH_DB: D1Database;
	SETTINGS_KV?: KVNamespace;
	HYPERDRIVE?: { connectionString: string };
	HYPERDRIVE_ENTERPRISE?: { connectionString: string };
	DATABASE_URL?: string;
}

/**
 * Tenant-scoped Workers KV key helper: org:<orgId>:<parts...>
 */
export function tenantKey(ctx: Pick<TenantContext, "orgId">, ...parts: string[]): string {
	return ["org", ctx.orgId, ...parts].join(":");
}

/**
 * Tenant-scoped Durable Object name helper: org:<orgId>:<parts...>
 */
export function tenantObjectName(ctx: Pick<TenantContext, "orgId">, ...parts: string[]): string {
	return ["org", ctx.orgId, ...parts].join(":");
}

/**
 * Background workflow / queue envelope carrying verified tenant attribution.
 */
export function createTenantEnvelope(
	ctx: Pick<TenantContext, "orgId" | "userId">,
	requestId = crypto.randomUUID(),
): TenantEnvelope {
	return {
		orgId: ctx.orgId,
		userId: ctx.userId,
		requestId,
	};
}

/**
 * Resolve and re-verify current membership, role, and tier on every request.
 * Throws if the user is no longer a member of the target organization.
 */
export async function resolveTenantContext(
	env: TenantEnv,
	userId: string,
	requestedOrgId?: string | null,
	lookupTier?: (orgId: string) => Promise<{
		tier: TenantTier;
		hyperdriveBinding: "HYPERDRIVE" | "HYPERDRIVE_ENTERPRISE";
	} | null>,
): Promise<TenantContext> {
	if (!userId || !userId.trim()) {
		throw new Error("UNAUTHENTICATED: Missing userId.");
	}

	const row = requestedOrgId
		? await env.AUTH_DB.prepare(
				`SELECT m.organizationId AS orgId, m.role AS role, o.name AS orgName
               FROM member m
               JOIN organization o ON o.id = m.organizationId
               WHERE m.userId = ?1 AND m.organizationId = ?2
               LIMIT 1`,
			)
				.bind(userId, requestedOrgId)
				.first<{ orgId: string; role: string; orgName: string }>()
		: await env.AUTH_DB.prepare(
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
		throw new Error(
			requestedOrgId
				? `FORBIDDEN: User is not an active member of company '${requestedOrgId}'.`
				: "FORBIDDEN: Authenticated user does not belong to an active company.",
		);
	}

	let tier: TenantTier = "shared";
	let hyperdriveBinding: "HYPERDRIVE" | "HYPERDRIVE_ENTERPRISE" = "HYPERDRIVE";

	if (lookupTier) {
		const reg = await lookupTier(row.orgId);
		if (reg) {
			tier = reg.tier;
			hyperdriveBinding = reg.hyperdriveBinding;
		}
	}

	return {
		userId,
		orgId: row.orgId,
		orgName: row.orgName,
		role: row.role,
		tier,
		hyperdriveBinding,
	};
}

export function assertAdminRole(ctx: TenantContext, actionDescription: string): void {
	const normalized = ctx.role.toLowerCase();
	if (normalized !== "admin" && normalized !== "owner") {
		throw new Error(
			`FORBIDDEN: Admin role required to ${actionDescription} (current role: ${ctx.role}).`,
		);
	}
}

export async function getCompanySettings(
	env: TenantEnv,
	ctx: TenantContext,
	runInTenantDb: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
): Promise<CompanySettings> {
	const kvKey = tenantKey(ctx, "settings");
	if (env.SETTINGS_KV) {
		const cached = await env.SETTINGS_KV.get<CompanySettings>(kvKey, "json");
		if (cached && cached.orgId === ctx.orgId) {
			return cached;
		}
	}

	const settings = await runInTenantDb(async (client) => {
		await client.query(
			`INSERT INTO company_settings (org_id) VALUES ($1) ON CONFLICT (org_id) DO NOTHING`,
			[ctx.orgId],
		);
		const res = await client.query<{
			org_id: string;
			currency: string;
			tax_rate: string;
			low_stock_threshold: number;
			updated_at: string;
		}>(
			`SELECT org_id, currency, tax_rate::text, low_stock_threshold, updated_at::text
             FROM company_settings WHERE org_id = $1`,
			[ctx.orgId],
		);
		const row = res.rows[0];
		return {
			orgId: row.org_id,
			currency: row.currency,
			taxRate: row.tax_rate,
			lowStockThreshold: Number(row.low_stock_threshold),
			updatedAt: row.updated_at,
		};
	});

	if (env.SETTINGS_KV) {
		await env.SETTINGS_KV.put(kvKey, JSON.stringify(settings), { expirationTtl: 60 });
	}

	return settings;
}

export async function updateCompanySettings(
	env: TenantEnv,
	ctx: TenantContext,
	patch: { currency?: string; taxRate?: number; lowStockThreshold?: number },
	runInTenantDb: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
): Promise<CompanySettings> {
	assertAdminRole(ctx, "update company settings");

	const updated = await runInTenantDb(async (client) => {
		await client.query(
			`INSERT INTO company_settings (org_id) VALUES ($1) ON CONFLICT (org_id) DO NOTHING`,
			[ctx.orgId],
		);

		const res = await client.query<{
			org_id: string;
			currency: string;
			tax_rate: string;
			low_stock_threshold: number;
			updated_at: string;
		}>(
			`UPDATE company_settings
             SET currency = COALESCE($2, currency),
                 tax_rate = COALESCE($3, tax_rate),
                 low_stock_threshold = COALESCE($4, low_stock_threshold),
                 updated_at = NOW()
             WHERE org_id = $1
             RETURNING org_id, currency, tax_rate::text, low_stock_threshold, updated_at::text`,
			[
				ctx.orgId,
				patch.currency ? patch.currency.toUpperCase() : null,
				patch.taxRate !== undefined ? patch.taxRate : null,
				patch.lowStockThreshold !== undefined ? patch.lowStockThreshold : null,
			],
		);

		const row = res.rows[0];
		return {
			orgId: row.org_id,
			currency: row.currency,
			taxRate: row.tax_rate,
			lowStockThreshold: Number(row.low_stock_threshold),
			updatedAt: row.updated_at,
		};
	});

	if (env.SETTINGS_KV) {
		await env.SETTINGS_KV.put(tenantKey(ctx, "settings"), JSON.stringify(updated), {
			expirationTtl: 60,
		});
	}

	return updated;
}
