import React from "react";

export interface TaskStatusProps {
  taskId: string;
  status: "working" | "input_required" | "completed" | "failed" | "cancelled";
  progress: number;
  message: string;
  elicitation?: {
    message: string;
    estimatedRows: number;
  };
  result?: {
    reportYear: number;
    months?: number;
    totalOrders: number;
    totalRevenue: number;
    monthly: Array<{ month: number; orders: number; revenue: number }>;
  };
  onConfirm?: (taskId: string) => void;
  onCancel?: (taskId: string) => void;
}

const statusColors: Record<TaskStatusProps["status"], string> = {
  working: "#2563eb",
  input_required: "#d97706",
  completed: "#16a34a",
  failed: "#dc2626",
  cancelled: "#6b7280",
};

export function TaskStatusWidget({
  taskId,
  status,
  progress,
  message,
  elicitation,
  result,
  onConfirm,
  onCancel,
}: TaskStatusProps) {
  const color = statusColors[status] ?? "#2563eb";
  const pct = Math.max(0, Math.min(100, progress));

  return (
    <div
      style={{
        fontFamily: "system-ui, -apple-system, sans-serif",
        border: "1px solid #e5e7eb",
        borderRadius: 12,
        padding: 16,
        maxWidth: 480,
        background: "#ffffff",
        color: "#111827",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 8,
        }}
      >
        <strong style={{ fontSize: 15 }}>Task: {taskId}</strong>
        <span
          style={{
            background: color,
            color: "#ffffff",
            fontSize: 12,
            padding: "2px 8px",
            borderRadius: 999,
            textTransform: "uppercase",
          }}
        >
          {status}
        </span>
      </div>

      <p style={{ fontSize: 13, color: "#374151", margin: "6px 0 12px" }}>
        {message}
      </p>

      <div
        style={{
          height: 8,
          background: "#e5e7eb",
          borderRadius: 999,
          overflow: "hidden",
          marginBottom: 12,
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: "100%",
            background: color,
            transition: "width 0.3s ease",
          }}
        />
      </div>

      {status === "input_required" && elicitation && (
        <div
          style={{
            background: "#fffbeb",
            border: "1px solid #fcd34d",
            borderRadius: 8,
            padding: 12,
            marginTop: 10,
          }}
        >
          <p style={{ fontSize: 13, margin: "0 0 6px", fontWeight: 600 }}>
            {elicitation.message}
          </p>
          <p style={{ fontSize: 12, margin: "0 0 10px", color: "#92400e" }}>
            Estimated rows: ~{elicitation.estimatedRows}
          </p>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={() => onConfirm?.(taskId)}
              style={{
                background: "#16a34a",
                color: "#fff",
                border: "none",
                borderRadius: 6,
                padding: "6px 12px",
                cursor: "pointer",
              }}
            >
              Confirm & Run
            </button>
            <button
              onClick={() => onCancel?.(taskId)}
              style={{
                background: "#6b7280",
                color: "#fff",
                border: "none",
                borderRadius: 6,
                padding: "6px 12px",
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {status === "completed" && result && (
        <div
          style={{
            marginTop: 12,
            padding: 12,
            background: "#f9fafb",
            borderRadius: 8,
          }}
        >
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>
            {result.reportYear} Sales Report Summary
          </div>
          <div style={{ fontSize: 13 }}>
            Total Revenue: <strong>{result.totalRevenue.toLocaleString()}</strong>
            {" · "}
            Total Orders: <strong>{result.totalOrders}</strong>
          </div>
        </div>
      )}
    </div>
  );
}
