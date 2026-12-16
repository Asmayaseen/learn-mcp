import fs from "node:fs";
import path from "node:path";
import pg from "pg";

function loadEnvFile() {
	const devVarsPath = path.resolve(".dev.vars");
	if (!fs.existsSync(devVarsPath)) return;
	const lines = fs.readFileSync(devVarsPath, "utf8").split(/\r?\n/);
	for (const line of lines) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;
		const eqIdx = trimmed.indexOf("=");
		if (eqIdx === -1) continue;
		const key = trimmed.slice(0, eqIdx).trim();
		const val = trimmed.slice(eqIdx + 1).trim();
		if (!process.env[key]) {
			process.env[key] = val;
		}
	}
}

loadEnvFile();

const targets = [];
if (process.env.NEON_SHARED_OWNER_URL) {
	targets.push({ label: "shared (step-07)", url: process.env.NEON_SHARED_OWNER_URL });
}
if (process.env.NEON_ENTERPRISE_OWNER_URL) {
	targets.push({
		label: "enterprise (step-07-enterprise)",
		url: process.env.NEON_ENTERPRISE_OWNER_URL,
	});
}
if (targets.length === 0 && process.env.DATABASE_URL) {
	targets.push({ label: "default", url: process.env.DATABASE_URL });
}

if (targets.length === 0) {
	throw new Error("No Neon owner URLs found in environment or .dev.vars");
}

const migrationsDir = path.resolve("db/migrations");
const files = fs
	.readdirSync(migrationsDir)
	.filter((f) => f.endsWith(".sql"))
	.sort();

for (const target of targets) {
	console.log(`\n=== Migrating Neon database: ${target.label} ===`);
	const client = new pg.Client({ connectionString: target.url });
	await client.connect();
	try {
		await client.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
                filename TEXT PRIMARY KEY,
                applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
        `);

		for (const file of files) {
			const already = await client.query("SELECT 1 FROM schema_migrations WHERE filename = $1", [
				file,
			]);
			if (already.rowCount > 0) {
				console.log(`Skipping already applied: ${file}`);
				continue;
			}
			const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
			console.log(`Applying ${file}...`);
			await client.query("BEGIN");
			try {
				await client.query("SELECT set_config('app.tenant_id', 'demo_org', true)");
				await client.query(sql);
				await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [file]);
				await client.query("COMMIT");
				console.log(`Applied ${file}`);
			} catch (err) {
				await client.query("ROLLBACK");
				throw err;
			}
		}
	} finally {
		await client.end();
	}
}

console.log("\nAll tenant databases migrated successfully.");
