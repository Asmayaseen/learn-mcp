import { useEffect, useRef, useState } from "react";
import { App } from "@modelcontextprotocol/ext-apps";

export function useMcpApp<T = unknown>(appName: string) {
    const appRef = useRef<App | null>(null);
    const [data, setData] = useState<T | null>(null);
    const [theme, setTheme] = useState<"light" | "dark">("light");
    const [connected, setConnected] = useState(false);

    useEffect(() => {
        const app = new App({ name: appName, version: "1.0.0" }, {}, { autoResize: true });
        appRef.current = app;

        const applyTheme = (t?: string) => {
            const mode = t === "dark" ? "dark" : "light";
            setTheme(mode);
            document.documentElement.classList.toggle("dark", mode === "dark");
            document.documentElement.style.colorScheme = mode;
        };

        app.ontoolresult = (result) => {
            if (result?.structuredContent) {
                setData(result.structuredContent as T);
                return;
            }
            const textPart = result?.content?.find((c) => c.type === "text");
            if (textPart && "text" in textPart && typeof textPart.text === "string") {
                try {
                    setData(JSON.parse(textPart.text) as T);
                } catch {
                    // Keep previous data if text is non-JSON summary
                }
            }
        };

        app.onhostcontextchanged = (ctx) => {
            if (ctx?.theme) applyTheme(ctx.theme);
        };

        app.connect().then(() => {
            setConnected(true);
            const ctx = app.getHostContext();
            if (ctx?.theme) applyTheme(ctx.theme);
        });
    }, [appName]);

    return { app: appRef.current, data, setData, theme, connected };
}