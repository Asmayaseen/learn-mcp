import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import "../shared/theme.css";
import { useMcpApp } from "../shared/useMcpApp";

interface ChartBar {
    label: string;
    revenue: number;
    orders: number;
}

interface SalesSummaryPayload {
    companyName?: string;
    currency?: string;
    groupBy: "month" | "category" | "city";
    totals: {
        totalRevenue: number;
        totalOrders: number;
        avgOrderValue: number;
    };
    bars: ChartBar[];
}

function SalesChartApp() {
    const { app, data, setData } = useMcpApp<SalesSummaryPayload>("SalesChart");
    const [switching, setSwitching] = useState(false);

    async function switchDimension(groupBy: "month" | "category" | "city") {
        if (!app || switching) return;
        setSwitching(true);
        try {
            const res = await app.callServerTool({
                name: "get_sales_summary",
                arguments: { groupBy },
            });
            if (res?.structuredContent) {
                setData(res.structuredContent as SalesSummaryPayload);
            }
        } finally {
            setSwitching(false);
        }
    }

    const bars = data?.bars ?? [];
    const maxVal = Math.max(...bars.map((b) => b.revenue), 1);
    const cur = data?.currency ?? "PKR";

    return (
        <div className="card">
            <div className="header">
                <div>
                    <h2 className="title">Sales Analytics — {data?.companyName ?? "Company"}</h2>
                    <div className="sub">Grouped by {data?.groupBy ?? "month"}</div>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                    {(["month", "category", "city"] as const).map((dim) => (
                        <button
                            key={dim}
                            className={data?.groupBy === dim ? "btn" : "btn-outline"}
                            onClick={() => switchDimension(dim)}
                            disabled={switching}
                        >
                            {dim[0].toUpperCase() + dim.slice(1)}
                        </button>
                    ))}
                </div>
            </div>

            {data?.totals && (
                <div
                    style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(3, 1fr)",
                        gap: 10,
                        padding: "12px 14px",
                        borderBottom: "1px solid var(--border)",
                    }}
                >
                    <div style={{ background: "var(--surface)", padding: 10, borderRadius: 8 }}>
                        <div className="sub">Total Revenue</div>
                        <div style={{ fontSize: 16, fontWeight: 700 }}>
                            {cur} {data.totals.totalRevenue.toLocaleString()}
                        </div>
                    </div>
                    <div style={{ background: "var(--surface)", padding: 10, borderRadius: 8 }}>
                        <div className="sub">Total Orders</div>
                        <div style={{ fontSize: 16, fontWeight: 700 }}>{data.totals.totalOrders}</div>
                    </div>
                    <div style={{ background: "var(--surface)", padding: 10, borderRadius: 8 }}>
                        <div className="sub">Avg Order Value</div>
                        <div style={{ fontSize: 16, fontWeight: 700 }}>
                            {cur} {data.totals.avgOrderValue.toLocaleString()}
                        </div>
                    </div>
                </div>
            )}

            <div style={{ padding: 14 }}>
                {bars.length === 0 ? (
                    <div style={{ textAlign: "center", color: "var(--muted)", padding: 16 }}>
                        {data ? "No sales data available." : "Loading sales chart..."}
                    </div>
                ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }} role="img" aria-label="Sales revenue bar chart">
                        {bars.map((b) => {
                            const pct = Math.max(4, Math.round((b.revenue / maxVal) * 100));
                            return (
                                <div key={b.label}>
                                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                                        <strong>{b.label}</strong>
                                        <span>
                                            {cur} {b.revenue.toLocaleString()} ({b.orders} orders)
                                        </span>
                                    </div>
                                    <div style={{ background: "var(--surface)", borderRadius: 6, height: 14, overflow: "hidden" }}>
                                        <div
                                            style={{
                                                width: `${pct}%`,
                                                height: "100%",
                                                background: "var(--accent)",
                                                borderRadius: 6,
                                                transition: "width 0.25s ease",
                                            }}
                                        />
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}

createRoot(document.getElementById("root")!).render(<SalesChartApp />);