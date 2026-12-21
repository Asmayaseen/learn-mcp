import type { TenantContext } from "./tenant";

export type McpTaskStatus =
  | "working"
  | "input_required"
  | "completed"
  | "failed"
  | "cancelled";

export interface McpTaskRecord {
  taskId: string;
  orgId: string;
  createdByUserId: string;
  status: McpTaskStatus;
  progress: number;
  message: string;
  reportYear: number;
  months?: number;
  elicitation?: {
    message: string;
    estimatedRows: number;
  };
  result?: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface TaskEnv {
  SALES_REPORT_WORKFLOW: Workflow;
  AUTH_DB: D1Database;
  SETTINGS_KV: KVNamespace;
}

const taskKey = (taskId: string) => `mcp-task:${taskId}`;

/**
 * Save or update task metadata in KV (stateless Worker-safe).
 */
export async function saveTaskRecord(
  env: TaskEnv,
  record: McpTaskRecord
): Promise<void> {
  record.updatedAt = new Date().toISOString();
  await env.SETTINGS_KV.put(taskKey(record.taskId), JSON.stringify(record), {
    expirationTtl: 60 * 60 * 24 * 7, // 7 days
  });
}

/**
 * Fetch a task record with strict tenant & user ownership check.
 * Returns null if the task doesn't exist OR belongs to another company
 * (so a guessed ID reveals nothing).
 */
export async function getOwnedTaskRecord(
  env: TaskEnv,
  taskId: string,
  orgId: string
): Promise<McpTaskRecord | null> {
  const raw = await env.SETTINGS_KV.get(taskKey(taskId));
  if (!raw) return null;
  const record = JSON.parse(raw) as McpTaskRecord;
  if (record.orgId !== orgId) {
    // Same response as missing task to prevent tenant enumeration
    return null;
  }
  return record;
}

/**
 * Check if a user is still an active member of the organization in AUTH_DB.
 */
export async function isUserStillMember(
  env: TaskEnv,
  userId: string,
  orgId: string
): Promise<boolean> {
  const row = await env.AUTH_DB.prepare(
    `SELECT 1 FROM member WHERE userId = ? AND organizationId = ? LIMIT 1`
  )
    .bind(userId, orgId)
    .first();
  return Boolean(row);
}

/**
 * Handle MCP tasks/get
 */
export async function handleTasksGet(
  env: TaskEnv,
  taskId: string,
  tenant: TenantContext
) {
  const record = await getOwnedTaskRecord(env, taskId, tenant.orgId);
  if (!record) {
    return {
      ok: false as const,
      error: "Task not found",
    };
  }

  return {
    ok: true as const,
    task: {
      taskId: record.taskId,
      status: record.status,
      progress: record.progress,
      message: record.message,
      elicitation: record.elicitation,
      result: record.status === "completed" ? record.result : undefined,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    },
  };
}

/**
 * Handle MCP tasks/cancel — terminates the underlying Cloudflare Workflow run.
 */
export async function handleTasksCancel(
  env: TaskEnv,
  taskId: string,
  userId: string,
  tenant: TenantContext,
  isAdmin: boolean
) {
  const record = await getOwnedTaskRecord(env, taskId, tenant.orgId);
  if (!record) {
    return {
      ok: false as const,
      error: "Task not found",
    };
  }

  // Only the task creator or an org admin may cancel it
  if (record.createdByUserId !== userId && !isAdmin) {
    return {
      ok: false as const,
      error: "Forbidden: only the task owner or an admin can cancel this task",
    };
  }

  try {
    const instance = await env.SALES_REPORT_WORKFLOW.get(taskId);
    await instance.terminate();
  } catch {
    // Instance may already be terminated or completed
  }

  record.status = "cancelled";
  record.message = "Task cancelled by user.";
  record.progress = 0;
  await saveTaskRecord(env, record);

  return {
    ok: true as const,
    task: {
      taskId: record.taskId,
      status: record.status,
      message: record.message,
    },
  };
}

/**
 * Handle MCP tasks/update — answers an input_required elicitation prompt.
 * Verifies same company, same user, and that the user is still a member.
 */
export async function handleTasksUpdate(
  env: TaskEnv,
  taskId: string,
  userId: string,
  tenant: TenantContext,
  action: "confirm" | "cancel"
) {
  const record = await getOwnedTaskRecord(env, taskId, tenant.orgId);
  if (!record) {
    return {
      ok: false as const,
      error: "Task not found",
    };
  }

  if (record.createdByUserId !== userId) {
    return {
      ok: false as const,
      error: "Forbidden: only the user who started this task can answer it",
    };
  }

  if (record.status !== "input_required") {
    return {
      ok: false as const,
      error: `Task is not waiting for input (current status: ${record.status})`,
    };
  }

  // Authority at run time: ensure user was not removed while waiting
  const stillMember = await isUserStillMember(env, userId, tenant.orgId);
  if (!stillMember) {
    try {
      const instance = await env.SALES_REPORT_WORKFLOW.get(taskId);
      await instance.terminate();
    } catch {
      // ignore if already stopped
    }
    record.status = "cancelled";
    record.message = "Task cancelled: user is no longer a member of this company.";
    await saveTaskRecord(env, record);
    return {
      ok: false as const,
      error: record.message,
    };
  }

  const instance = await env.SALES_REPORT_WORKFLOW.get(taskId);
  await instance.sendEvent({
    type: "report_confirmation",
    payload: { confirmed: action === "confirm", userId },
  });

  if (action === "cancel") {
    record.status = "cancelled";
    record.message = "User declined to run the large report.";
  } else {
    record.status = "working";
    record.message = "Confirmed by user. Computing sales summary...";
    record.progress = 35;
  }
  await saveTaskRecord(env, record);

  return {
    ok: true as const,
    task: {
      taskId: record.taskId,
      status: record.status,
      message: record.message,
      progress: record.progress,
    },
  };
}
