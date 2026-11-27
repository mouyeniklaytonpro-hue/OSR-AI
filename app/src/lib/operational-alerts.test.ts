import assert from "node:assert/strict";
import test from "node:test";
import { detectOperationalAlerts } from "./operational-alerts";

test("détecte blocage, lease expiré et appel ambigu en dédupliquant un instantané", () => {
  const run = {
    id: "run", taskId: "task", status: "running",
    leaseExpiresAt: new Date("2026-01-01T00:00:00Z"), dispatchMarked: true, failedAttempts: 2,
  };
  const input = {
    tenantId: "tenant-a", workspaceId: "workspace", missionId: "mission",
    tasks: [{ id: "task", status: "blocked" }, { id: "task", status: "blocked" }],
    runs: [run, run],
  };
  const alerts = detectOperationalAlerts(input, new Date("2026-01-01T00:00:01Z"));
  assert.deepEqual(alerts.map((alert) => alert.kind), [
    "task_blocked", "lease_expired", "provider_ambiguous", "repeated_failure",
  ]);
  assert.ok(alerts.every((alert) => alert.tenantId === "tenant-a"));
  const other = detectOperationalAlerts({ ...input, tenantId: "tenant-b" }, new Date("2026-01-01T00:00:01Z"));
  assert.notEqual(alerts[0].key, other[0].key);
});
