import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../shared/theme.css";
import { useMcpApp } from "../shared/useMcpApp";

interface CustomerOption {
    customerId: string;
    name: string;
    city: string;
}

interface ProductOption {
    productId: string;
    name: string;
    catalogPrice: string;
}

interface OrderFormBootstrap {
    companyName?: string;
    currency?: string;
    suggestedOrderId: string;
    today: string;
    customers: CustomerOption[];
    products: ProductOption[];
}

function OrderFormApp() {
    const { app, data } = useMcpApp<OrderFormBootstrap>("OrderForm");
    const [orderId, setOrderId] = useState("");
    const [orderDate, setOrderDate] = useState("");
    const [customerId, setCustomerId] = useState("");
    const [productId, setProductId] = useState("");
    const [quantity, setQuantity] = useState(1);
    const [submitting, setSubmitting] = useState(false);
    const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

    useEffect(() => {
        if (!data) return;
        if (!orderId && data.suggestedOrderId) setOrderId(data.suggestedOrderId);
        if (!orderDate && data.today) setOrderDate(data.today);
        if (!customerId && data.customers[0]) setCustomerId(data.customers[0].customerId);
        if (!productId && data.products[0]) setProductId(data.products[0].productId);
    }, [data]);

    const selectedProduct = data?.products.find((p) => p.productId === productId);
    const estTotal = selectedProduct ? (Number(selectedProduct.catalogPrice) * quantity).toFixed(2) : "0.00";

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!app || !customerId || !productId || !orderId) return;
        setSubmitting(true);
        setStatusMsg(null);
        try {
            const res = await app.callServerTool({
                name: "create_order",
                arguments: {
                    orderId: orderId.trim(),
                    orderDate,
                    customerId,
                    items: [{ productId, quantity: Number(quantity) }],
                },
            });
            const textPart = res?.content?.find((c) => c.type === "text");
            const msg = textPart && "text" in textPart ? String(textPart.text) : "Order created.";
            if (res?.isError) {
                setStatusMsg({ ok: false, text: msg });
            } else {
                setStatusMsg({ ok: true, text: msg });
                await app.sendMessage({
                    role: "user",
                    content: [{ type: "text", text: `Submitted order via form: ${msg}` }],
                });
            }
        } catch (err) {
            setStatusMsg({ ok: false, text: err instanceof Error ? err.message : "Order submission failed." });
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <div className="card">
            <div className="header">
                <div>
                    <h2 className="title">New Sales Order — {data?.companyName ?? "Company"}</h2>
                    <div className="sub">Creates an order directly in your company database</div>
                </div>
            </div>

            <form onSubmit={handleSubmit} style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <span className="sub">Order ID</span>
                        <input
                            className="input"
                            value={orderId}
                            onChange={(e) => setOrderId(e.target.value)}
                            required
                        />
                    </label>
                    <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <span className="sub">Order Date</span>
                        <input
                            className="input"
                            type="date"
                            value={orderDate}
                            onChange={(e) => setOrderDate(e.target.value)}
                            required
                        />
                    </label>
                </div>

                <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <span className="sub">Customer</span>
                    <select className="select" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                        {(data?.customers ?? []).map((c) => (
                            <option key={c.customerId} value={c.customerId}>
                                {c.name} ({c.customerId} — {c.city})
                            </option>
                        ))}
                    </select>
                </label>

                <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 10 }}>
                    <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <span className="sub">Product</span>
                        <select className="select" value={productId} onChange={(e) => setProductId(e.target.value)}>
                            {(data?.products ?? []).map((p) => (
                                <option key={p.productId} value={p.productId}>
                                    {p.name} ({data?.currency ?? "PKR"} {p.catalogPrice})
                                </option>
                            ))}
                        </select>
                    </label>
                    <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <span className="sub">Quantity</span>
                        <input
                            className="input"
                            type="number"
                            min={1}
                            max={1000}
                            value={quantity}
                            onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
                            required
                        />
                    </label>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4 }}>
                    <div>
                        <span className="sub">Estimated Total: </span>
                        <strong>{data?.currency ?? "PKR"} {estTotal}</strong>
                    </div>
                    <button className="btn" type="submit" disabled={submitting || !data}>
                        {submitting ? "Creating Order..." : "Create Order"}
                    </button>
                </div>

                {statusMsg && (
                    <div
                        style={{
                            padding: "8px 10px",
                            borderRadius: 6,
                            background: "var(--surface)",
                            color: statusMsg.ok ? "var(--success)" : "var(--danger)",
                            fontWeight: 500,
                        }}
                    >
                        {statusMsg.text}
                    </div>
                )}
            </form>
        </div>
    );
}

createRoot(document.getElementById("root")!).render(<OrderFormApp />);