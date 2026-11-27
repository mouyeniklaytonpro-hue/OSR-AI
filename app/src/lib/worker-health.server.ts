import "server-only";

import { and, eq, gte, lte, sql } from "drizzle-orm";
import { withActiveTenant } from "./auth-context.server";
import { TenantAccessError, type TenantMembershipContext, type TenantTransaction, withTenantContext } from "./db/database";
import { agentRuns, auditEvents, missionEvents, missionTasks } from "./db/schema";
import { MissionConflictError } from "./mission-lifecycle";
import { detectWorkerHealth } from "./worker-health";

function requireOwner(actor: TenantMembershipContext, workerId: string) {
  if (actor.role !== "owner") throw new TenantAccessError();
  if (!/^[a-zA-Z0-9._-]{1,80}$/.test(workerId)) throw new TypeError("Identifiant de worker invalide.");
}

async function lockWorker(tx: TenantTransaction, actor: TenantMembershipContext, workerId: string) {
  requireOwner(actor, workerId);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${actor.tenantId}), hashtext(${workerId}))`);
}

async function loadWorkerAlertHistory(tx: TenantTransaction, actor: TenantMembershipContext, workerId: string) {
  const rows = await tx.select().from(auditEvents).where(and(
    eq(auditEvents.tenantId, actor.tenantId), eq(auditEvents.subjectType, "worker"),
    eq(auditEvents.subjectId, workerId), eq(auditEvents.action, "worker_health_alert_state"),
  ));
  const states = rows.map((row) => {
    const details = row.metadata;
    if (typeof details !== "object" || details === null || !("revision" in details) ||
        typeof details.revision !== "number" || !Number.isSafeInteger(details.revision) ||
        !("key" in details) || typeof details.key !== "string" || !("state" in details) ||
        (details.state !== "open" && details.state !== "acknowledged" && details.state !== "resolved")) {
      throw new Error("Historique de supervision invalide.");
    }
    return { ...row, details, revision: details.revision, key: details.key, state: details.state };
  }).sort((a, b) => a.revision - b.revision);
  if (states.some((entry, index) => entry.revision !== index + 1)) throw new Error("Historique de supervision incohérent.");
  return states;
}

export async function readWorkerAlertHistoryInTransaction(
  tx: TenantTransaction, actor: TenantMembershipContext, workerId: string,
) {
  await lockWorker(tx, actor, workerId);
  return loadWorkerAlertHistory(tx, actor, workerId);
}

export async function acknowledgeWorkerAlertInTransaction(
  tx: TenantTransaction, actor: TenantMembershipContext, workerId: string, key: string,
) {
  await lockWorker(tx, actor, workerId);
  const history = await loadWorkerAlertHistory(tx, actor, workerId);
  const alert = history.findLast((event) => event.key === key);
  if (!alert || alert.state !== "open") throw new MissionConflictError("Cette alerte n’est pas ouverte.");
  await tx.insert(auditEvents).values({
    tenantId: actor.tenantId, actorUserId: actor.userId, subjectType: "worker", subjectId: workerId,
    action: "worker_health_alert_state",
    metadata: { ...alert.details, state: "acknowledged", revision: history.length + 1 },
  });
}

export async function readWorkerAlertHistory(workerId: string) {
  const { result } = await withActiveTenant((tx, actor) => readWorkerAlertHistoryInTransaction(tx, actor, workerId));
  return result;
}

export async function acknowledgeWorkerAlert(workerId: string, key: string) {
  await withActiveTenant((tx, actor) => acknowledgeWorkerAlertInTransaction(tx, actor, workerId, key));
}

export async function recordWorkerPulse(
  userId: string, tenantId: string, workerId: string, state: "running" | "stopped" | "failed",
) {
  await withTenantContext(userId, tenantId, async (tx, actor) => {
    requireOwner(actor, workerId);
    await tx.insert(auditEvents).values({
      tenantId, actorUserId: actor.userId, action: "worker_health_pulse",
      subjectType: "worker", subjectId: workerId, metadata: { state },
    });
  });
}

export async function scanWorkerHealthInTransaction(
  tx: TenantTransaction, actor: TenantMembershipContext, workerId: string,
  options: { heartbeatTimeoutMs: number; backlogThreshold: number },
  now = new Date(),
) {
  await lockWorker(tx, actor, workerId);
  const pulseRows = await tx.select().from(auditEvents).where(and(
    eq(auditEvents.tenantId, actor.tenantId), eq(auditEvents.subjectType, "worker"),
    eq(auditEvents.subjectId, workerId), eq(auditEvents.action, "worker_health_pulse"),
  )).orderBy(sql`${auditEvents.createdAt} desc`, sql`${auditEvents.id} desc`).limit(1);
  const pulse = pulseRows[0];
  let state: "running" | "stopped" | "failed" | null = null;
  if (pulse) {
    const metadata = pulse.metadata;
    if (typeof metadata !== "object" || metadata === null || !("state" in metadata) ||
        (metadata.state !== "running" && metadata.state !== "stopped" && metadata.state !== "failed")) {
      throw new Error("Heartbeat invalide.");
    }
    state = metadata.state;
  }
  const tasks = await tx.select({ status: missionTasks.status }).from(missionTasks)
    .where(eq(missionTasks.tenantId, actor.tenantId));
  const expired = await tx.select({ id: agentRuns.id }).from(agentRuns).where(and(
    eq(agentRuns.tenantId, actor.tenantId), eq(agentRuns.status, "running"), lte(agentRuns.leaseExpiresAt, now),
  ));
  const failures = await tx.select({ taskId: agentRuns.taskId }).from(agentRuns).where(and(
    eq(agentRuns.tenantId, actor.tenantId), eq(agentRuns.status, "failed"),
    gte(agentRuns.completedAt, new Date(now.getTime() - 15 * 60_000)),
  ));
  const failedCounts = new Map<string, number>();
  for (const failure of failures) {
    if (failure.taskId) failedCounts.set(failure.taskId, (failedCounts.get(failure.taskId) ?? 0) + 1);
  }
  const alertHistory = await tx.select({ missionId: missionEvents.missionId, details: missionEvents.details })
    .from(missionEvents).where(and(eq(missionEvents.tenantId, actor.tenantId),
      eq(missionEvents.action, "operational_alert_changed")));
  const missionAlerts = new Map<string, { revision: number; state: string }>();
  for (const { missionId, details } of alertHistory) {
    if (typeof details !== "object" || details === null || !("revision" in details) ||
        typeof details.revision !== "number" || !("state" in details) || typeof details.state !== "string" ||
        !("alert" in details) || typeof details.alert !== "object" || details.alert === null ||
        !("key" in details.alert) || typeof details.alert.key !== "string") {
      throw new Error("Historique des alertes invalide.");
    }
    const key = JSON.stringify([missionId, details.alert.key]);
    if (!missionAlerts.has(key) || missionAlerts.get(key)!.revision < details.revision) {
      missionAlerts.set(key, { revision: details.revision, state: details.state });
    }
  }
  const detected = detectWorkerHealth({
    tenantId: actor.tenantId, workerId, lastPulse: pulse?.createdAt ?? null, lastState: state,
    pendingTasks: tasks.filter((task) => task.status === "pending").length,
    blockedTasks: tasks.filter((task) => task.status === "blocked").length,
    expiredLeases: expired.length,
    repeatedErrors: [...failedCounts.values()].filter((count) => count >= 2).length,
    unacknowledgedAlerts: [...missionAlerts.values()].filter((alert) => alert.state === "open").length,
  }, now, options);
  const states = await loadWorkerAlertHistory(tx, actor, workerId);
  const latest = new Map(states.map((entry) => [entry.key, entry]));
  const current = new Map(detected.map((item) => [item.key, item]));
  let revision = states.length;
  for (const alert of detected) {
    if (!latest.has(alert.key) || latest.get(alert.key)?.state === "resolved") {
      await tx.insert(auditEvents).values({
        tenantId: actor.tenantId, actorUserId: actor.userId, subjectType: "worker", subjectId: workerId,
        action: "worker_health_alert_state", metadata: { ...alert, state: "open", revision: ++revision },
      });
    }
  }
  for (const [key, entry] of latest) {
    if (entry.state !== "resolved" && !current.has(key)) {
      await tx.insert(auditEvents).values({
        tenantId: actor.tenantId, actorUserId: actor.userId, subjectType: "worker", subjectId: workerId,
        action: "worker_health_alert_state", metadata: { key, state: "resolved", revision: ++revision },
      });
    }
  }
  return detected;
}

export async function scanWorkerHealth(
  userId: string, tenantId: string, workerId: string,
  options: { heartbeatTimeoutMs: number; backlogThreshold: number },
) {
  return withTenantContext(userId, tenantId, (tx, actor) => scanWorkerHealthInTransaction(tx, actor, workerId, options));
}
