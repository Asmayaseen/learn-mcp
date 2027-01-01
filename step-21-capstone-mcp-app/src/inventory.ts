import { z } from "zod";

export const CreateSupplierSchema = z.object({
  supplierId: z.string().min(2).max(64).regex(/^[A-Za-z0-9_-]+$/),
  name: z.string().min(2).max(120),
  contactEmail: z.string().email().optional(),
  phone: z.string().min(5).max(32).optional(),
  leadTimeDays: z.number().int().min(0).max(365).default(7),
});

export const AddStockSchema = z.object({
  sku: z.string().min(1).max(64),
  location: z.string().min(1).max(64).default("main-warehouse"),
  quantity: z.number().int().positive(),
  reorderPoint: z.number().int().min(0).default(10),
  reason: z.string().min(2).max(200).default("manual_restock"),
});

export const MoveStockSchema = z.object({
  sku: z.string().min(1).max(64),
  fromLocation: z.string().min(1).max(64),
  toLocation: z.string().min(1).max(64),
  quantity: z.number().int().positive(),
  reason: z.string().min(2).max(200).default("warehouse_transfer"),
});

export const CreatePurchaseOrderSchema = z.object({
  poId: z.string().min(3).max(64).regex(/^PO-[A-Za-z0-9_-]+$/),
  supplierId: z.string().min(2).max(64),
  items: z
    .array(
      z.object({
        sku: z.string().min(1).max(64),
        quantity: z.number().int().positive(),
        unitCost: z.number().min(0),
      }),
    )
    .min(1),
});

export const ApprovePurchaseOrderSchema = z.object({
  poId: z.string().min(3).max(64).regex(/^PO-[A-Za-z0-9_-]+$/),
});

export const ReceiveDeliverySchema = z.object({
  deliveryId: z.string().min(3).max(64).regex(/^DEL-[A-Za-z0-9_-]+$/),
  poId: z.string().min(3).max(64).regex(/^PO-[A-Za-z0-9_-]+$/),
  location: z.string().min(1).max(64).default("main-warehouse"),
  notes: z.string().max(300).optional(),
});

export interface SqlClient {
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount?: number | null }>;
}

export async function createSupplier(
  client: SqlClient,
  orgId: string,
  input: z.infer<typeof CreateSupplierSchema>,
) {
  const res = await client.query(
    `INSERT INTO suppliers (supplier_id, org_id, name, contact_email, phone, lead_time_days)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING supplier_id, org_id, name, contact_email, phone, lead_time_days, created_at`,
    [
      input.supplierId,
      orgId,
      input.name,
      input.contactEmail ?? null,
      input.phone ?? null,
      input.leadTimeDays,
    ],
  );
  return res.rows[0];
}

export async function listSuppliers(client: SqlClient, orgId: string) {
  const res = await client.query(
    `SELECT supplier_id, org_id, name, contact_email, phone, lead_time_days, created_at
     FROM suppliers
     WHERE org_id = $1
     ORDER BY created_at DESC`,
    [orgId],
  );
  return res.rows;
}

export async function listStockLevels(
  client: SqlClient,
  orgId: string,
  lowStockOnly = false,
) {
  const res = await client.query(
    lowStockOnly
      ? `SELECT sku, org_id, location, quantity, reorder_point, updated_at
         FROM stock_levels
         WHERE org_id = $1 AND quantity <= reorder_point
         ORDER BY sku ASC, location ASC`
      : `SELECT sku, org_id, location, quantity, reorder_point, updated_at
         FROM stock_levels
         WHERE org_id = $1
         ORDER BY sku ASC, location ASC`,
    [orgId],
  );
  return res.rows;
}

export async function addStock(
  client: SqlClient,
  orgId: string,
  userId: string,
  input: z.infer<typeof AddStockSchema>,
  options?: { preserveReorderPoint?: boolean },
) {
  const reorderUpdate = options?.preserveReorderPoint
    ? "stock_levels.reorder_point"
    : "EXCLUDED.reorder_point";

  const stockRes = await client.query(
    `INSERT INTO stock_levels (sku, org_id, location, quantity, reorder_point, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (org_id, sku, location)
     DO UPDATE SET
       quantity = stock_levels.quantity + EXCLUDED.quantity,
       reorder_point = ${reorderUpdate},
       updated_at = NOW()
     RETURNING sku, org_id, location, quantity, reorder_point, updated_at`,
    [input.sku, orgId, input.location, input.quantity, input.reorderPoint],
  );

  const movementId = `MOV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  await client.query(
    `INSERT INTO stock_movements (movement_id, org_id, sku, from_location, to_location, quantity, reason, created_by)
     VALUES ($1, $2, $3, NULL, $4, $5, $6, $7)`,
    [movementId, orgId, input.sku, input.location, input.quantity, input.reason, userId],
  );

  return { stock: stockRes.rows[0], movementId };
}

export async function moveStock(
  client: SqlClient,
  orgId: string,
  userId: string,
  input: z.infer<typeof MoveStockSchema>,
) {
  if (input.fromLocation === input.toLocation) {
    throw new Error("fromLocation and toLocation must be different.");
  }

  const decRes = await client.query(
    `UPDATE stock_levels
     SET quantity = quantity - $4, updated_at = NOW()
     WHERE org_id = $1 AND sku = $2 AND location = $3 AND quantity >= $4
     RETURNING sku, org_id, location, quantity`,
    [orgId, input.sku, input.fromLocation, input.quantity],
  );
  if (!decRes.rows[0]) {
    throw new Error(
      `Insufficient stock for ${input.sku} at ${input.fromLocation} to move ${input.quantity}.`,
    );
  }

  const incRes = await client.query(
    `INSERT INTO stock_levels (sku, org_id, location, quantity, updated_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (org_id, sku, location)
     DO UPDATE SET quantity = stock_levels.quantity + EXCLUDED.quantity, updated_at = NOW()
     RETURNING sku, org_id, location, quantity`,
    [input.sku, orgId, input.toLocation, input.quantity],
  );

  const movementId = `MOV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  await client.query(
    `INSERT INTO stock_movements (movement_id, org_id, sku, from_location, to_location, quantity, reason, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      movementId,
      orgId,
      input.sku,
      input.fromLocation,
      input.toLocation,
      input.quantity,
      input.reason,
      userId,
    ],
  );

  return {
    movementId,
    from: decRes.rows[0],
    to: incRes.rows[0],
  };
}

export async function createPurchaseOrder(
  client: SqlClient,
  orgId: string,
  userId: string,
  input: z.infer<typeof CreatePurchaseOrderSchema>,
) {
  const totalAmount = input.items.reduce(
    (sum, item) => sum + item.quantity * item.unitCost,
    0,
  );

  const poRes = await client.query(
    `INSERT INTO purchase_orders (po_id, org_id, supplier_id, status, total_amount, created_by)
     VALUES ($1, $2, $3, 'draft', $4, $5)
     RETURNING po_id, org_id, supplier_id, status, total_amount, created_by, created_at`,
    [input.poId, orgId, input.supplierId, totalAmount, userId],
  );

  for (const item of input.items) {
    await client.query(
      `INSERT INTO purchase_order_items (po_id, org_id, sku, quantity, unit_cost)
       VALUES ($1, $2, $3, $4, $5)`,
      [input.poId, orgId, item.sku, item.quantity, item.unitCost],
    );
  }

  return { purchaseOrder: poRes.rows[0], itemCount: input.items.length };
}

export async function approvePurchaseOrder(
  client: SqlClient,
  orgId: string,
  approverId: string,
  poId: string,
) {
  const res = await client.query(
    `UPDATE purchase_orders
     SET status = 'approved', approved_by = $3, approved_at = NOW()
     WHERE org_id = $1 AND po_id = $2 AND status = 'draft'
     RETURNING po_id, org_id, supplier_id, status, total_amount, approved_by, approved_at`,
    [orgId, poId, approverId],
  );
  if (!res.rows[0]) {
    throw new Error(`Purchase order ${poId} not found or not in draft status.`);
  }
  return res.rows[0];
}

export async function receiveDelivery(
  client: SqlClient,
  orgId: string,
  userId: string,
  input: z.infer<typeof ReceiveDeliverySchema>,
) {
  const poRes = await client.query<{ po_id: string; status: string }>(
    `SELECT po_id, status FROM purchase_orders WHERE org_id = $1 AND po_id = $2`,
    [orgId, input.poId],
  );
  if (!poRes.rows[0]) {
    throw new Error(`Purchase order ${input.poId} not found.`);
  }
  if (poRes.rows[0].status !== "approved") {
    throw new Error(
      `Purchase order ${input.poId} must be approved before receiving delivery (current status: ${poRes.rows[0].status}).`,
    );
  }

  const itemsRes = await client.query<{ sku: string; quantity: number }>(
    `SELECT sku, quantity FROM purchase_order_items WHERE org_id = $1 AND po_id = $2`,
    [orgId, input.poId],
  );

  for (const item of itemsRes.rows) {
    await addStock(
      client,
      orgId,
      userId,
      {
        sku: item.sku,
        location: input.location,
        quantity: Number(item.quantity),
        reorderPoint: 10,
        reason: `po_delivery:${input.poId}`,
      },
      { preserveReorderPoint: true },
    );
  }

  await client.query(
    `UPDATE purchase_orders SET status = 'received' WHERE org_id = $1 AND po_id = $2`,
    [orgId, input.poId],
  );

  const delRes = await client.query(
    `INSERT INTO deliveries (delivery_id, org_id, po_id, location, received_by, notes)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING delivery_id, org_id, po_id, location, received_by, notes, received_at`,
    [input.deliveryId, orgId, input.poId, input.location, userId, input.notes ?? null],
  );

  return { delivery: delRes.rows[0], receivedItems: itemsRes.rows.length };
}