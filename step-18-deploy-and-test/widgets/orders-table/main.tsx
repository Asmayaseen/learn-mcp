import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import "../shared/theme.css";
import { useMcpApp } from "../shared/useMcpApp";

interface OrderRow {
    orderId: string;
    orderDate: string;
    customerId: string;
    customerName: string;
    customerCity: string;
    itemCount: number;
    orderTotal: string;
}

interface OrdersPayload {
    companyName?: string;
    orders: OrderRow[];
    nextCursor?: string | null;
}

function OrdersTableApp() {
    const { app, data, setData } = useMcpApp<OrdersPayload>("OrdersTable");
    const [filter, setFilter] = useState("");
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const orders = data?.orders ?? [];
    const filtered = orders.filter(
        (o) =>
            o.orderId.toLowerCase().includes(filter.toLowerCase()) ||
            o.customerName.toLowerCase().includes(filter.toLowerCase()) ||
            o.customerCity.toLowerCase().includes(filter.toLowerCase()),
    );

    async function loadNextPage() {
        if (!app || !data?.nextCursor) return;
        setLoadingMore(true);
        setError(null);
        try {
            const res = await app.callServerTool({
                name: "list_orders",
                arguments: { cursor: data.nextCursor, limit: 5 },
            });
            const next = res?.structuredContent as OrdersPayload | undefined;
            if (next?.orders) {
                setData({
                    companyName: next.companyName ?? data.companyName,
                    orders: [...orders, ...next.orders],
                    nextCursor: next.nextCursor ?? null,
                });
            }
        } catch (e) {
            setError(e instanceof Error ? e.message : "Failed to load more orders.");
        } finally {
            setLoadingMore(false);
        }
    }

    return (
        <div className="card">
            <div className="header">
                <div>
                    <h2 className="title">Orders — {data?.companyName ?? "Company"}</h2>
                    <div className="sub">Showing {filtered.length} of {orders.length} loaded orders</div>
                </div>
                <input
                    className="input"
                    aria-label="Filter loaded orders"
                    placeholder="Filter customer, city, ID..."
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                />
            </div>

            {error && <div style={{ padding: "8px 14px", color: "var(--danger)" }}>{error}</div>}

            {filtered.length === 0 ? (
                <div style={{ padding: 20, textAlign: "center", color: "var(--muted)" }}>
                    {data ? "No matching orders found." : "Waiting for order data..."}
                </div>
            ) : (
                <table>
                    <thead>
                        <tr>
                            <th>Order ID</th>
                            <th>Date</th>
                            <th>Customer</th>
                            <th>City</th>
                            <th>Items</th>
                            <th style={{ textAlign: "right" }}>Total</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filtered.map((o) => (
                            <tr key={o.orderId}>
                                <td><strong>{o.orderId}</strong></td>
                                <td>{o.orderDate}</td>
                                <td>{o.customerName}</td>
                                <td><span className="badge">{o.customerCity}</span></td>
                                <td>{o.itemCount}</td>
                                <td style={{ textAlign: "right", fontWeight: 600 }}>{o.orderTotal}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}

            {data?.nextCursor && (
                <div style={{ padding: "10px 14px", display: "flex", justifyContent: "flex-end" }}>
                    <button className="btn" onClick={loadNextPage} disabled={loadingMore}>
                        {loadingMore ? "Loading..." : "Load Next Page"}
                    </button>
                </div>
            )}
        </div>
    );
}

createRoot(document.getElementById("root")!).render(<OrdersTableApp />);