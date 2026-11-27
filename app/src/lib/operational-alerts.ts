export type OperationalAlertInput = {
  tenantId: string;
  workspaceId: string;
  missionId: string;
  tasks: readonly { id: string; status: string }[];
  runs: readonly {
    id: string;
    taskId: string | null;
    status: string;
    leaseExpiresAt: Date | null;
    dispatchMarked: boolean;
    failedAttempts: number;
  }[];
  accessDenials?: number;
  permissionDenials?: number;
};

export type OperationalAlert = {
  key: string;
  kind: "task_blocked" | "lease_expired" | "provider_ambiguous" | "repeated_failure" |
    "access_denied" | "permission_anomaly";
  severity: "warning" | "critical";
  tenantId: string;
  workspaceId: string;
  missionId: string;
  taskId: string | null;
  runId: string | null;
  detectedAt: string;
};

export function detectOperationalAlerts(input: OperationalAlertInput, now: Date): OperationalAlert[] {
  const alerts = new Map<string, OperationalAlert>();
  const add = (
    kind: OperationalAlert["kind"],
    severity: OperationalAlert["severity"],
    taskId: string | null,
    runId: string | null,
  ) => {
    const key = JSON.stringify([input.tenantId, input.workspaceId, input.missionId, kind, taskId, runId]);
    alerts.set(key, {
      key, kind, severity, tenantId: input.tenantId, workspaceId: input.workspaceId,
      missionId: input.missionId, taskId, runId, detectedAt: now.toISOString(),
    });
  };
  for (const task of input.tasks) {
    if (task.status === "blocked") add("task_blocked", "warning", task.id, null);
  }
  for (const run of input.runs) {
    const expired = run.status === "running" && run.leaseExpiresAt !== null && run.leaseExpiresAt <= now;
    if (expired) add("lease_expired", "critical", run.taskId, run.id);
    if (run.dispatchMarked && (expired || run.status === "failed" || run.status === "cancelled")) {
      add("provider_ambiguous", "critical", run.taskId, run.id);
    }
    if (run.failedAttempts >= 2) add("repeated_failure", "warning", run.taskId, null);
  }
  if ((input.accessDenials ?? 0) > 0) add("access_denied", "warning", null, null);
  if ((input.permissionDenials ?? 0) > 0) add("permission_anomaly", "warning", null, null);
  return [...alerts.values()];
}
