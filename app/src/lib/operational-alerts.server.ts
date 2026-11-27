import "server-only";

import { and, eq, gte, sql } from "drizzle-orm";
import { withActiveTenant } from "./auth-context.server";
import { TenantAccessError, type TenantMembershipContext, type TenantTransaction } from "./db/database";
import { agentRuns, auditEvents, missionEvents, missionTasks } from "./db/schema";
import { lockAuthorizedMission, type MissionScope } from "./mission-access.server";
import { MissionConflictError } from "./mission-lifecycle";
import { detectOperationalAlerts, type OperationalAlert } from "./operational-alerts";

type AlertState = "open" | "acknowledged" | "resolved";
type AlertEvent = { revision: number; state: AlertState; alert: OperationalAlert };

function isAlert(value: unknown): value is OperationalAlert {
  if (typeof value !== "object" || value === null) return false;
  const alert = value as Record<string, unknown>;
  return typeof alert.key === "string" &&
    typeof alert.kind === "string" &&
    ["task_blocked", "lease_expired", "provider_ambiguous", "repeated_failure", "access_denied", "permission_anomaly"].includes(alert.kind) &&
    (alert.severity === "warning" || alert.severity === "critical") &&
    typeof alert.tenantId === "string" && typeof alert.workspaceId === "string" &&
    typeof alert.missionId === "string" && typeof alert.detectedAt === "string" &&
    (alert.taskId === null || typeof alert.taskId === "string") &&
    (alert.runId === null || typeof alert.runId === "string");
}

async function loadHistory(tx: TenantTransaction, actor: TenantMembershipContext, scope: MissionScope) {
  const rows = await tx.select().from(missionEvents).where(and(
    eq(missionEvents.tenantId, actor.tenantId),
    eq(missionEvents.workspaceId, scope.workspaceId),
    eq(missionEvents.missionId, scope.missionId),
    eq(missionEvents.action, "operational_alert_changed"),
  ));
  const events = rows.map((row): AlertEvent & { id: string; actorUserId: string; createdAt: Date } => {
    const details = row.details;
    if (typeof details !== "object" || details === null || !("revision" in details) ||
        typeof details.revision !== "number" || !Number.isSafeInteger(details.revision) ||
        details.revision < 1 || !("state" in details) ||
        (details.state !== "open" && details.state !== "acknowledged" && details.state !== "resolved") ||
        !("alert" in details) || !isAlert(details.alert) ||
        details.alert.tenantId !== actor.tenantId || details.alert.workspaceId !== scope.workspaceId ||
        details.alert.missionId !== scope.missionId) {
      throw new MissionConflictError("L’historique des alertes est invalide.");
    }
    return { id: row.id, actorUserId: row.actorUserId, createdAt: row.createdAt,
      revision: details.revision, state: details.state, alert: details.alert };
  }).sort((left, right) => left.revision - right.revision);
  if (events.some((event, index) => event.revision !== index + 1)) {
    throw new MissionConflictError("L’historique des alertes est incohérent.");
  }
  return events;
}

async function requireOwner(tx: TenantTransaction, actor: TenantMembershipContext, scope: MissionScope) {
  if (actor.role !== "owner") throw new TenantAccessError();
  await lockAuthorizedMission(tx, actor, scope, "manage");
}

async function append(
  tx: TenantTransaction, actor: TenantMembershipContext, scope: MissionScope, event: AlertEvent,
) {
  await tx.insert(missionEvents).values({
    tenantId: actor.tenantId, workspaceId: scope.workspaceId, missionId: scope.missionId,
    actorUserId: actor.userId, action: "operational_alert_changed", details: event,
  });
}

export async function scanMissionAlertsInTransaction(
  tx: TenantTransaction, actor: TenantMembershipContext, scope: MissionScope, now = new Date(),
) {
  await requireOwner(tx, actor, scope);
  const history = await loadHistory(tx, actor, scope);
  const latest = new Map<string, AlertEvent>();
  for (const event of history) latest.set(event.alert.key, event);
  const tasks = await tx.select({ id: missionTasks.id, status: missionTasks.status }).from(missionTasks).where(and(
    eq(missionTasks.tenantId, actor.tenantId), eq(missionTasks.workspaceId, scope.workspaceId),
    eq(missionTasks.missionId, scope.missionId),
  ));
  const runs = await tx.select({
    id: agentRuns.id, taskId: agentRuns.taskId, status: agentRuns.status,
    leaseExpiresAt: agentRuns.leaseExpiresAt, output: agentRuns.output,
  }).from(agentRuns).where(and(
    eq(agentRuns.tenantId, actor.tenantId), eq(agentRuns.workspaceId, scope.workspaceId),
    eq(agentRuns.missionId, scope.missionId),
  ));
  const denied = await tx.select({ action: auditEvents.action }).from(auditEvents).where(and(
    eq(auditEvents.tenantId, actor.tenantId),
    eq(auditEvents.subjectType, "mission"), eq(auditEvents.subjectId, scope.missionId),
    gte(auditEvents.createdAt, new Date(now.getTime() - 15 * 60_000)),
    sql`${auditEvents.action} like 'agent_permission_%_denied'`,
  ));
  const failures = new Map<string, number>();
  for (const run of runs) {
    if (run.taskId && run.status === "failed") {
      failures.set(run.taskId, (failures.get(run.taskId) ?? 0) + 1);
    }
  }
  const detected = detectOperationalAlerts({
    tenantId: actor.tenantId, ...scope, tasks,
    runs: runs.map((run) => ({
      ...run,
      dispatchMarked: typeof run.output === "object" && run.output !== null &&
        "phase" in run.output &&
        (run.output.phase === "agent-task-dispatched" || run.output.phase === "jarvis-consolidation-dispatched"),
      failedAttempts: run.taskId ? failures.get(run.taskId) ?? 0 : 0,
    })),
    accessDenials: denied.length,
    permissionDenials: denied.filter((item) => item.action.includes("capability") || item.action.includes("task_execution")).length,
  }, now);
  const current = new Map(detected.map((alert) => [alert.key, alert]));
  let revision = history.length;
  for (const alert of detected) {
    const previous = latest.get(alert.key);
    if (!previous || previous.state === "resolved") {
      await append(tx, actor, scope, { revision: ++revision, state: "open", alert });
    }
  }
  for (const [key, event] of latest) {
    if (event.state !== "resolved" && !current.has(key)) {
      await append(tx, actor, scope, { revision: ++revision, state: "resolved", alert: event.alert });
    }
  }
  return loadHistory(tx, actor, scope);
}

export async function acknowledgeMissionAlertInTransaction(
  tx: TenantTransaction, actor: TenantMembershipContext, scope: MissionScope, key: string,
) {
  await requireOwner(tx, actor, scope);
  const history = await loadHistory(tx, actor, scope);
  const event = history.findLast((item) => item.alert.key === key);
  if (!event || event.state !== "open") throw new MissionConflictError("Cette alerte n’est pas ouverte.");
  await append(tx, actor, scope, { revision: history.length + 1, state: "acknowledged", alert: event.alert });
}

export async function scanMissionAlerts(scope: MissionScope) {
  const { result } = await withActiveTenant((tx, actor) => scanMissionAlertsInTransaction(tx, actor, scope));
  return result;
}

export async function acknowledgeMissionAlert(scope: MissionScope, key: string) {
  await withActiveTenant((tx, actor) => acknowledgeMissionAlertInTransaction(tx, actor, scope, key));
}
