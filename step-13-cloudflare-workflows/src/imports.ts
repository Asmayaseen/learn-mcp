import type { Client } from "pg";
import { withPgClient, resolveConnectionString, lookupTenantRegistry, type DbEnv } from "./db.ts";
import {
    createTenantEnvelope,
    resolveTenantContext,
    type TenantContext,
    type TenantEnvelope,
    type TenantEnv,
} from "./tenant.ts";

export const MAX_CSV_BYTES = 200_000;
export const MAX_CSV_ROWS = 500;
export const BATCH_SIZE = 50;
export const REQUIRED_HEADERS = ["orderid", "customerid", "productid", "quantity"] as const;

export interface ImportRowPayload {
    rowNumber: number;
    orderId: string;
    customerId: string;
    productId: string;
    quantity: string;
}

export interface OrderImportMessage {
    importId: string;
    envelope: TenantEnvelope;
    rows: ImportRowPayload[];
}

export interface ImportEnv extends TenantEnv, DbEnv {
    ORDER_IMPORTS_QUEUE?: Queue<OrderImportMessage>;
}

interface ParsedCsvResult {
    rows: ImportRowPayload[];
    error?: string;
}

export function parseOrdersCsv(csvText: string): ParsedCsvResult {
    const byteLength = new TextEncoder().encode(csvText).length;
    if (byteLength === 0) {
        return { rows: [], error: "CSV is empty. Provide a header row and at least one order row." };
    }
    if (byteLength > MAX_CSV_BYTES) {
        return {
            rows: [],
            error: `CSV exceeds max size limit (${MAX_CSV_BYTES} bytes). Split into smaller batches or wait for MCP File Uploads support.`,
        };
    }

    const lines = csvText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0);

    if (lines.length < 2) {
        return {
            rows: [],
            error: "CSV must include a header row (orderId,customerId,productId,quantity) and at least one data row.",
        };
    }

    const headerCols = lines[0].split(",").map((h) => h.trim().toLowerCase());
    const missing = REQUIRED_HEADERS.filter((h) => !headerCols.includes(h));
    if (missing.length > 0) {
        return {
            rows: [],
            error: `Missing required CSV header(s): ${missing.join(", ")}. Expected: orderId,customerId,productId,quantity`,
        };
    }

    const idxOrderId = headerCols.indexOf("orderid");
    const idxCustomerId = headerCols.indexOf("customerid");
    const idxProductId = headerCols.indexOf("productid");
    const idxQuantity = headerCols.indexOf("quantity");

    const dataLines = lines.slice(1);
    if (dataLines.length > MAX_CSV_ROWS) {
        return {
            rows: [],
            error: `CSV has ${dataLines.length} rows, exceeding the max limit of ${MAX_CSV_ROWS} rows per import.`,
        };
    }

    const rows: ImportRowPayload[] = dataLines.map((line, i) => {
        const cols = line.split(",").map((c) => c.trim());
        return {
            rowNumber: i + 1,
            orderId: cols[idxOrderId] ?? "",
            customerId: cols[idxCustomerId] ?? "",
            productId: cols[idxProductId] ?? "",
            quantity: cols[idxQuantity] ?? "",
        };
    });

    return { rows };
}

async function runInTenantTx<T>(
    env: ImportEnv,
    ctx: TenantContext,
    fn: (client: Client) => Promise<T>,
): Promise<T> {
    const connStr = resolveConnectionString(env, ctx.tier, ctx.hyperdriveBinding);
    return withPgClient(connStr, async (client) => {
        await client.query("BEGIN");
        try {
            await client.query("SELECT set_config('app.tenant_id', $1, true)", [ctx.orgId]);
            const result = await fn(client);
            await client.query("COMMIT");
            return result;
        } catch (err) {
            await client.query("ROLLBACK").catch(() => {});
            throw err;
        }
    });
}

function canImportOrders(role: string): boolean {
    const r = role.toLowerCase();
    return r === "admin" || r === "owner" || r === "member";
}

async function recomputeImportStatus(client: Client, importId: string, orgId: string): Promise<void> {
    const counts = await client.query<{
        total_rows: number;
        inserted_count: string;
        failed_count: string;
        status: string;
    }>(
        `SELECT i.total_rows,
                COUNT(r.row_number) FILTER (WHERE r.status = 'inserted')::text AS inserted_count,
                COUNT(r.row_number) FILTER (WHERE r.status = 'failed')::text AS failed_count,
                i.status
         FROM imports i
         LEFT JOIN import_rows r ON r.import_id = i.import_id
         WHERE i.import_id = $1 AND i.org_id = $2
         GROUP BY i.import_id`,
        [importId, orgId],
    );

    if ((counts.rowCount ?? 0) === 0) return;
    const row = counts.rows[0];
    const processed = Number(row.inserted_count);
    const failed = Number(row.failed_count);
    const done = processed + failed;

    let newStatus = row.status;
    if (newStatus !== "refused") {
        if (done >= row.total_rows) {
            newStatus = failed > 0 ? "completed_with_errors" : "completed";
        } else {
            newStatus = "processing";
        }
    }

    const errRes = await client.query<{ row_number: number; error_reason: string }>(
        `SELECT row_number, error_reason
         FROM import_rows
         WHERE import_id = $1 AND org_id = $2 AND status = 'failed'
         ORDER BY row_number ASC
         LIMIT 25`,
        [importId, orgId],
    );

    const errorsJson = errRes.rows.map((e) => ({
        rowNumber: e.row_number,
        reason: e.error_reason,
    }));

    await client.query(
        `UPDATE imports
         SET processed_rows = $3,
             failed_rows = $4,
             status = $5,
             errors = $6::jsonb,
             updated_at = NOW()
         WHERE import_id = $1 AND org_id = $2`,
        [importId, orgId, processed, failed, newStatus, JSON.stringify(errorsJson)],
    );
}

export async function enqueueBulkImport(
    env: ImportEnv,
    ctx: TenantContext,
    csvText: string,
): Promise<{ importId: string; totalRows: number; batchesQueued: number; status: string }> {
    if (!env.ORDER_IMPORTS_QUEUE) {
        throw new Error("ORDER_IMPORTS_QUEUE binding is not configured.");
    }
    if (!canImportOrders(ctx.role)) {
        throw new Error(`FORBIDDEN: Role '${ctx.role}' is not allowed to bulk import orders.`);
    }

    const parsed = parseOrdersCsv(csvText);
    if (parsed.error) {
        throw new Error(`INVALID_CSV: ${parsed.error}`);
    }

    const importId = `IMP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const envelope = createTenantEnvelope(ctx);

    await runInTenantTx(env, ctx, async (client) => {
        await client.query(
            `INSERT INTO imports (import_id, org_id, user_id, status, total_rows)
             VALUES ($1, $2, $3, 'queued', $4)`,
            [importId, ctx.orgId, ctx.userId, parsed.rows.length],
        );
    });

    let batchesQueued = 0;
    for (let i = 0; i < parsed.rows.length; i += BATCH_SIZE) {
        const chunk = parsed.rows.slice(i, i + BATCH_SIZE);
        const message: OrderImportMessage = {
            importId,
            envelope,
            rows: chunk,
        };
        await env.ORDER_IMPORTS_QUEUE.send(message);
        batchesQueued++;
    }

    return {
        importId,
        totalRows: parsed.rows.length,
        batchesQueued,
        status: "queued",
    };
}

export async function getImportStatus(
    env: ImportEnv,
    ctx: TenantContext,
    importId: string,
) {
    return runInTenantTx(env, ctx, async (client) => {
        const res = await client.query<{
            import_id: string;
            status: string;
            total_rows: number;
            processed_rows: number;
            failed_rows: number;
            errors: Array<{ rowNumber: number; reason: string }>;
            refused_reason: string | null;
            created_at: string;
            updated_at: string;
        }>(
            `SELECT import_id, status, total_rows, processed_rows, failed_rows, errors, refused_reason, created_at::text, updated_at::text
             FROM imports
             WHERE import_id = $1 AND org_id = $2 AND user_id = $3
             LIMIT 1`,
            [importId, ctx.orgId, ctx.userId],
        );

        if ((res.rowCount ?? 0) === 0) {
            throw new Error(`NOT_FOUND: Import '${importId}' not found for your account in this company.`);
        }

        const row = res.rows[0];
        const isFinished =
            row.status === "completed" ||
            row.status === "completed_with_errors" ||
            row.status === "refused";

        return {
            importId: row.import_id,
            status: row.status,
            isFinished,
            totalRows: Number(row.total_rows),
            rowsDone: Number(row.processed_rows),
            rowsFailed: Number(row.failed_rows),
            refusedReason: row.refused_reason,
            failedSamples: row.errors ?? [],
            createdAt: row.created_at,
            updatedAt: row.updated_at,
        };
    });
}

async function markImportRefused(
    env: ImportEnv,
    importId: string,
    orgId: string,
    reason: string,
): Promise<void> {
    const reg = await lookupTenantRegistry(env, orgId).catch(() => null);
    const tier = reg?.tier ?? "shared";
    const binding = reg?.hyperdriveBinding ?? "HYPERDRIVE";
    const connStr = resolveConnectionString(env, tier, binding);
    await withPgClient(connStr, async (client) => {
        await client.query("BEGIN");
        try {
            await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
            await client.query(
                `UPDATE imports
                 SET status = 'refused', refused_reason = $3, updated_at = NOW()
                 WHERE import_id = $1 AND org_id = $2`,
                [importId, orgId, reason],
            );
            await client.query("COMMIT");
        } catch (err) {
            await client.query("ROLLBACK").catch(() => {});
            throw err;
        }
    });
}

export async function handleOrderImportQueue(
    batch: MessageBatch<OrderImportMessage>,
    env: ImportEnv,
): Promise<void> {
    for (const msg of batch.messages) {
        const { importId, envelope, rows } = msg.body;

        if (!importId || !envelope?.orgId || !envelope?.userId || !Array.isArray(rows)) {
            msg.ack();
            continue;
        }

        let tenantCtx: TenantContext;
        try {
            tenantCtx = await resolveTenantContext(env, envelope.userId, envelope.orgId, (orgId) =>
                lookupTenantRegistry(env, orgId),
            );
            if (!canImportOrders(tenantCtx.role)) {
                throw new Error(`FORBIDDEN: Role '${tenantCtx.role}' may not import orders.`);
            }
        } catch (err) {
            const reason = err instanceof Error ? err.message : "User is no longer authorized to import orders.";
            await markImportRefused(env, importId, envelope.orgId, reason).catch(() => {});
            msg.ack();
            continue;
        }

        try {
            await runInTenantTx(env, tenantCtx, async (client) => {
                const check = await client.query<{ status: string }>(
                    `SELECT status FROM imports WHERE import_id = $1 AND org_id = $2 LIMIT 1`,
                    [importId, tenantCtx.orgId],
                );
                if ((check.rowCount ?? 0) === 0 || check.rows[0].status === "refused") {
                    return;
                }

                for (const r of rows) {
                    // Idempotency check: skip if this (import_id, row_number) was already processed
                    const existing = await client.query(
                        `SELECT 1 FROM import_rows WHERE import_id = $1 AND row_number = $2 LIMIT 1`,
                        [importId, r.rowNumber],
                    );
                    if ((existing.rowCount ?? 0) > 0) {
                        continue;
                    }

                    const qty = Number(r.quantity);
                    if (!r.orderId || !r.orderId.startsWith("ORD-")) {
                        await client.query(
                            `INSERT INTO import_rows (import_id, row_number, org_id, status, error_reason)
                             VALUES ($1, $2, $3, 'failed', $4) ON CONFLICT DO NOTHING`,
                            [importId, r.rowNumber, tenantCtx.orgId, "Invalid orderId (must start with ORD-)."],
                        );
                        continue;
                    }
                    if (!r.customerId) {
                        await client.query(
                            `INSERT INTO import_rows (import_id, row_number, org_id, status, error_reason)
                             VALUES ($1, $2, $3, 'failed', $4) ON CONFLICT DO NOTHING`,
                            [importId, r.rowNumber, tenantCtx.orgId, "Missing customerId."],
                        );
                        continue;
                    }
                    if (!r.productId) {
                        await client.query(
                            `INSERT INTO import_rows (import_id, row_number, org_id, status, error_reason)
                             VALUES ($1, $2, $3, 'failed', $4) ON CONFLICT DO NOTHING`,
                            [importId, r.rowNumber, tenantCtx.orgId, "Missing productId."],
                        );
                        continue;
                    }
                    if (!Number.isInteger(qty) || qty <= 0) {
                        await client.query(
                            `INSERT INTO import_rows (import_id, row_number, org_id, status, error_reason)
                             VALUES ($1, $2, $3, 'failed', $4) ON CONFLICT DO NOTHING`,
                            [importId, r.rowNumber, tenantCtx.orgId, `Invalid quantity '${r.quantity}' (must be a positive integer).`],
                        );
                        continue;
                    }

                    // Validate customer & product belong to this tenant
                    const custRes = await client.query(
                        `SELECT customer_id FROM customers WHERE customer_id = $1 AND org_id = $2 LIMIT 1`,
                        [r.customerId, tenantCtx.orgId],
                    );
                    if ((custRes.rowCount ?? 0) === 0) {
                        await client.query(
                            `INSERT INTO import_rows (import_id, row_number, org_id, status, error_reason)
                             VALUES ($1, $2, $3, 'failed', $4) ON CONFLICT DO NOTHING`,
                            [importId, r.rowNumber, tenantCtx.orgId, `Customer '${r.customerId}' not found in your company.`],
                        );
                        continue;
                    }

                    const prodRes = await client.query<{ unit_price: string }>(
                        `SELECT catalog_price::text AS unit_price FROM products WHERE product_id = $1 AND org_id = $2 LIMIT 1`,
                        [r.productId, tenantCtx.orgId],
                    );
                    if ((prodRes.rowCount ?? 0) === 0) {
                        await client.query(
                            `INSERT INTO import_rows (import_id, row_number, org_id, status, error_reason)
                             VALUES ($1, $2, $3, 'failed', $4) ON CONFLICT DO NOTHING`,
                            [importId, r.rowNumber, tenantCtx.orgId, `Product '${r.productId}' not found in your company.`],
                        );
                        continue;
                    }

                    const unitPrice = Number(prodRes.rows[0].unit_price);
                    const lineTotal = unitPrice * qty;

                    // Insert order idempotently
                    await client.query(
                        `INSERT INTO orders (order_id, org_id, customer_id, order_date, total_amount)
                         VALUES ($1, $2, $3, CURRENT_DATE, $4)
                         ON CONFLICT (order_id) DO NOTHING`,
                        [r.orderId, tenantCtx.orgId, r.customerId, lineTotal],
                    );

                    await client.query(
                        `INSERT INTO order_items (order_id, org_id, product_id, quantity, unit_price, line_total)
                         VALUES ($1, $2, $3, $4, $5, $6)
                         ON CONFLICT DO NOTHING`,
                        [r.orderId, tenantCtx.orgId, r.productId, qty, unitPrice, lineTotal],
                    );

                    await client.query(
                        `INSERT INTO import_rows (import_id, row_number, org_id, order_id, status)
                         VALUES ($1, $2, $3, $4, 'inserted')
                         ON CONFLICT (import_id, row_number) DO NOTHING`,
                        [importId, r.rowNumber, tenantCtx.orgId, r.orderId],
                    );
                }

                await recomputeImportStatus(client, importId, tenantCtx.orgId);
            });

            msg.ack();
        } catch {
            // Transient error (e.g. DB timeout/connection drop) — retry the message
            msg.retry();
        }
    }
}

export async function handleOrderImportDlq(
    batch: MessageBatch<OrderImportMessage>,
    env: ImportEnv,
): Promise<void> {
    for (const msg of batch.messages) {
        const { importId, envelope, rows } = msg.body;
        if (!importId || !envelope?.orgId || !Array.isArray(rows)) {
            msg.ack();
            continue;
        }

        try {
            const reg = await lookupTenantRegistry(env, envelope.orgId).catch(() => null);
            const tier = reg?.tier ?? "shared";
            const binding = reg?.hyperdriveBinding ?? "HYPERDRIVE";
            const connStr = resolveConnectionString(env, tier, binding);

            await withPgClient(connStr, async (client) => {
                await client.query("BEGIN");
                try {
                    await client.query("SELECT set_config('app.tenant_id', $1, true)", [envelope.orgId]);
                    for (const r of rows) {
                        await client.query(
                            `INSERT INTO import_rows (import_id, row_number, org_id, status, error_reason)
                             VALUES ($1, $2, $3, 'failed', 'Exceeded max retries (moved to dead-letter queue).')
                             ON CONFLICT (import_id, row_number) DO NOTHING`,
                            [importId, r.rowNumber, envelope.orgId],
                        );
                    }
                    await recomputeImportStatus(client, importId, envelope.orgId);
                    await client.query("COMMIT");
                } catch (err) {
                    await client.query("ROLLBACK").catch(() => {});
                    throw err;
                }
            });
        } catch {
            // Acknowledge DLQ messages so they don't loop forever
        }
        msg.ack();
    }
}