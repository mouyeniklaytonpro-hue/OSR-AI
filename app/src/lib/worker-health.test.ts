import assert from "node:assert/strict";
import test from "node:test";
import { detectWorkerHealth } from "./worker-health";

test("détecte arrêt, heartbeat manquant, accumulation et anomalies sans mélanger les entreprises", () => {
  const now = new Date("2026-01-01T12:00:00Z");
  const input = {
    tenantId: "tenant-a", workerId: "worker", lastPulse: new Date("2026-01-01T11:59:00Z"),
    lastState: "stopped" as const, pendingTasks: 5, expiredLeases: 1, blockedTasks: 1,
    repeatedErrors: 1, unacknowledgedAlerts: 1,
  };
  const options = { heartbeatTimeoutMs: 60_000, backlogThreshold: 5 };
  const alerts = detectWorkerHealth(input, now, options);
  assert.deepEqual(alerts.map((alert) => alert.kind), [
    "worker_stopped", "heartbeat_missing", "queue_backlog", "expired_leases",
    "blocked_tasks", "repeated_errors", "unacknowledged_alerts",
  ]);
  assert.notEqual(alerts[0].key, detectWorkerHealth({ ...input, tenantId: "tenant-b" }, now, options)[0].key);
  assert.ok(detectWorkerHealth({ ...input, lastPulse: null }, now, options).some((alert) => alert.kind === "heartbeat_missing"));
});
