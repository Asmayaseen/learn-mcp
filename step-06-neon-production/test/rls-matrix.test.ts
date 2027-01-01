import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { describe, expect, it } from "vitest";

function loadDatabaseUrl(): string | null {
    if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
    const devVarsPath = path.resolve(".dev.vars");
    if (fs.existsSync(devVarsPath)) {
        const lines = fs.readFileSync(devVarsPath, "utf8").split(/\r?\n/);
        for (const line of lines) {
            const match = line.match(/^DATABASE_URL\s*=\s*(.+)$/);
            if (match) return match[1].trim().replace(/^["']|["']$/g, "");
        }
    }
    return null;
}

describe("Step 06 Security & Query Audit", () => {
    it("static query audit: every business SQL query in src/index.ts filters on org_id", () => {
        const source = fs.readFileSync(path.resolve("src/index.ts"), "utf8");
        const businessTables = ["customers", "categories", "products", "orders", "order_items", "flat_sales"];
        const sqlBlocks = source.match(/`[\s\S]*?`/g) ?? [];
        const queryBlocks = sqlBlocks.filter((b) =>
            businessTables.some((tbl) => new RegExp(`\\b(FROM|JOIN|INTO|UPDATE)\\s+(staging\\.)?${tbl}\\b`, "i").test(b)),
        );
        expect(queryBlocks.length).toBeGreaterThan(0);
        for (const q of queryBlocks) {
            expect(q).toMatch(/org_id/i);
        }
    });

    it("data matrix & role check: connector role has NOBYPASSRLS and forced RLS blocks cross-tenant reads/writes", async () => {
        const dbUrl = loadDatabaseUrl();
        if (!dbUrl) {
            throw new Error("DATABASE_URL missing in .dev.vars");
        }

        const adminClient = new pg.Client({ connectionString: dbUrl });
        await adminClient.connect();

        try {
            // 1. Verify connector role does NOT have BYPASSRLS
            const roleRes = await adminClient.query<{ rolbypassrls: boolean }>(
                "SELECT rolbypassrls FROM pg_roles WHERE rolname = 'stockroom_connector'",
            );
            expect(roleRes.rowCount).toBe(1);
            expect(roleRes.rows[0].rolbypassrls).toBe(false);

            // 2. Verify FORCE ROW LEVEL SECURITY is enabled on every business table
            const rlsRes = await adminClient.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
                `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
                 FROM pg_class c
                 JOIN pg_namespace n ON n.oid = c.relnamespace
                 WHERE (n.nspname = 'public' AND c.relname IN ('customers','categories','products','orders','order_items'))
                    OR (n.nspname = 'staging' AND c.relname = 'flat_sales')`,
            );
            expect(rlsRes.rows.length).toBe(6);
            for (const row of rlsRes.rows) {
                expect(row.relrowsecurity).toBe(true);
                expect(row.relforcerowsecurity).toBe(true);
            }

            // 3. Connect as least-privilege stockroom_connector role and run cross-tenant matrix
            const connUrl = new URL(dbUrl);
            connUrl.username = "stockroom_connector";
            connUrl.password = process.env.STOCKROOM_DB_PASSWORD ?? "";
            const tenantClient = new pg.Client({ connectionString: connUrl.toString() });
            await tenantClient.connect();

            try {
                // Fail-closed check: without app.tenant_id set, 0 rows visible
                const noTenantRes = await tenantClient.query("SELECT * FROM orders");
                expect(noTenantRes.rowCount).toBe(0);

                // Tenant A inserts a customer & order
                await tenantClient.query("BEGIN");
                await tenantClient.query("SELECT set_config('app.tenant_id', 'tenant_alpha', true)");
                await tenantClient.query(
                    "INSERT INTO customers (org_id, customer_id, name, email, city) VALUES ('tenant_alpha', 'C-A1', 'Alpha Corp', 'a@alpha.test', 'Karachi') ON CONFLICT DO NOTHING",
                );
                await tenantClient.query(
                    "INSERT INTO orders (org_id, order_id, customer_id, order_date) VALUES ('tenant_alpha', 'ORD-A1', 'C-A1', '2026-05-01') ON CONFLICT DO NOTHING",
                );
                await tenantClient.query("COMMIT");

                // Tenant B queries every table and sees 0 rows of tenant_alpha
                await tenantClient.query("BEGIN");
                await tenantClient.query("SELECT set_config('app.tenant_id', 'tenant_beta', true)");
                for (const tbl of ["customers", "categories", "products", "orders", "order_items", "staging.flat_sales"]) {
                    const crossRead = await tenantClient.query(`SELECT * FROM ${tbl} WHERE org_id = 'tenant_alpha'`);
                    expect(crossRead.rowCount).toBe(0);
                }

                // WITH CHECK guard: Tenant B cannot insert a row claiming org_id = 'tenant_alpha'
                await expect(
                    tenantClient.query(
                        "INSERT INTO customers (org_id, customer_id, name, email, city) VALUES ('tenant_alpha', 'C-EVIL', 'Evil', 'evil@test.com', 'Lahore')",
                    ),
                ).rejects.toThrow();
                await tenantClient.query("ROLLBACK");
            } finally {
                await tenantClient.end();
            }
        } finally {
            // Cleanup test rows as tenant_alpha
            await adminClient.query("BEGIN");
            await adminClient.query("SELECT set_config('app.tenant_id', 'tenant_alpha', true)");
            await adminClient.query("DELETE FROM orders WHERE org_id = 'tenant_alpha'");
            await adminClient.query("DELETE FROM customers WHERE org_id = 'tenant_alpha'");
            await adminClient.query("COMMIT");
            await adminClient.end();
        }
    });
});
