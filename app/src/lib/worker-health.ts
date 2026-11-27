export type WorkerHealthInput = {
  tenantId: string;
  workerId: string;
  lastPulse: Date | null;
  lastState: "running" | "stopped" | "failed" | null;
  pendingTasks: number;
  expiredLeases: number;
  blockedTasks: number;
  repeatedErrors: number;
  unacknowledgedAlerts: number;
};

export type WorkerHealthKind = "worker_stopped" | "heartbeat_missing" | "queue_backlog" |
  "expired_leases" | "blocked_tasks" | "repeated_errors" | "unacknowledged_alerts";

export function detectWorkerHealth(input: WorkerHealthInput, now: Date, options: {
  heartbeatTimeoutMs: number;
  backlogThreshold: number;
}) {
  if (!input.tenantId || !/^[a-zA-Z0-9._-]{1,80}$/.test(input.workerId) ||
      !Number.isSafeInteger(options.heartbeatTimeoutMs) || options.heartbeatTimeoutMs < 1 ||
      !Number.isSafeInteger(options.backlogThreshold) || options.backlogThreshold < 1 ||
      !Number.isFinite(now.getTime()) || (input.lastPulse && !Number.isFinite(input.lastPulse.getTime())) ||
      [input.pendingTasks, input.expiredLeases, input.blockedTasks, input.repeatedErrors, input.unacknowledgedAlerts]
        .some((value) => !Number.isSafeInteger(value) || value < 0)) {
    throw new TypeError("Paramètres de supervision invalides.");
  }
  const kinds: WorkerHealthKind[] = [];
  if (input.lastState === "stopped" || input.lastState === "failed") kinds.push("worker_stopped");
  if (!input.lastPulse || now.getTime() - input.lastPulse.getTime() >= options.heartbeatTimeoutMs) kinds.push("heartbeat_missing");
  if (input.pendingTasks >= options.backlogThreshold) kinds.push("queue_backlog");
  if (input.expiredLeases > 0) kinds.push("expired_leases");
  if (input.blockedTasks > 0) kinds.push("blocked_tasks");
  if (input.repeatedErrors > 0) kinds.push("repeated_errors");
  if (input.unacknowledgedAlerts > 0) kinds.push("unacknowledged_alerts");
  return kinds.map((kind) => ({
    key: JSON.stringify([input.tenantId, input.workerId, kind]), kind,
    tenantId: input.tenantId, workerId: input.workerId,
    severity: kind === "worker_stopped" || kind === "heartbeat_missing" || kind === "expired_leases"
      ? "critical" as const : "warning" as const,
    detectedAt: now.toISOString(),
  }));
}
