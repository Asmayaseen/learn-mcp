# Observability Guide - learn-mcp-step-17

## 1. Where to Look When Something Breaks
- Structured Audit & Tool Logs: emitted as JSON via emitAuditLog() in src/security.ts (timestamp, userId, orgId, tool, status, durationMs - no secrets or full PII).
- Live Tail: npx cf observability tail
- Query Telemetry: npx cf o11y telemetry query

## 2. Key Signals
- 401 / 403 spikes: token audience/expiry mismatch or missing per-tool scope.
- Slow tool calls: check Neon/Hyperdrive latency, ORDER_IMPORTS_QUEUE backlog, or SALES_REPORT_WORKFLOW step timings.
- DLQ messages: inspect learn-mcp-step-17-order-imports-dlq for failed async order imports.
