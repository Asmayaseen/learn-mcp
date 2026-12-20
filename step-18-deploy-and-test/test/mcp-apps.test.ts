import { describe, expect, it } from "vitest";
import { ORDER_FORM_HTML, ORDERS_TABLE_HTML, SALES_CHART_HTML } from "../src/generated-widgets.ts";

describe("Step 09: MCP Apps Self-Contained React Widgets", () => {
    it("bundles OrdersTable, SalesChart, and OrderForm as self-contained HTML without external CDNs", () => {
        for (const [name, html] of [
            ["OrdersTable", ORDERS_TABLE_HTML],
            ["SalesChart", SALES_CHART_HTML],
            ["OrderForm", ORDER_FORM_HTML],
        ] as const) {
            expect(html.length, `${name} should be a non-empty HTML bundle`).toBeGreaterThan(1000);
            expect(html.toLowerCase()).toContain("<!doctype html>");
            expect(html).toContain("<script");
            expect(html).not.toContain("esm.sh");
            expect(html).not.toContain("unpkg.com");
            expect(html).not.toContain("window.openai");
        }
    });
});