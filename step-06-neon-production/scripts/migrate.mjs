import fs from "node:fs";
import path from "node:path";
import pg from "pg";

function loadDatabaseUrl() {
    if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
    const devVarsPath = path.resolve(".dev.vars");
    if (fs.existsSync(devVarsPath)) {
        const lines = fs.readFileSync(devVarsPath, "utf8").split(/\r?\n/);
        for (const line of lines) {
            const match = line.match(/^DATABASE_URL\s*=\s*(.+)$/);
            if (match) {
                return match[1].trim().replace(/^["']|["']$/g, "");
            }
        }
    }
    throw new Error("DATABASE_URL not found in environment or .dev.vars");
}

const connectionString = loadDatabaseUrl();
const client = new pg.Client({ connectionString });
await client.connect();

try {
    await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
            filename TEXT PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
    `);

    const migrationsDir = path.resolve("db/migrations");
    const files = fs
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith(".sql"))
        .sort();

    for (const file of files) {
        const already = await client.query(
            "SELECT 1 FROM schema_migrations WHERE filename = $1",
            [file],
        );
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
    console.log("All migrations complete.");
} finally {
    await client.end();
}
