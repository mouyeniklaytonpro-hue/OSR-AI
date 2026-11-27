import "server-only";

import { and, eq } from "drizzle-orm";
import { withActiveTenant } from "./auth-context.server";
import { TenantAccessError, type TenantMembershipContext, type TenantTransaction } from "./db/database";
import { agentRuns, missionEvents, missionTasks } from "./db/schema";
import { lockAuthorizedMission, type MissionScope } from "./mission-access.server";
import { MissionConflictError } from "./mission-lifecycle";

const classifications = [
  "confirmed_result",
  "confirmed_failure",
  "provider_ambiguous",
  "human_intervention_required",
  "resume_authorized",
] as const;
export type ReconciliationClassification = typeof classifications[number];
export type FailureEvidenceKind = "provider_confirmed_failure" | "provider_confirmed_not_received";
type ReconciliationInput = {
  runId: string;
  classification: ReconciliationClassification;
  evidence: string;
  failureEvidenceKind?: FailureEvidenceKind;
};

export async function inspectBlockedRunInTransaction(
  tx: TenantTransaction, actor: TenantMembershipContext, scope: MissionScope, runId: string,
) {
  if (actor.role !== "owner") throw new TenantAccessError();
  await lockAuthorizedMission(tx, actor, scope, "manage");
  const [row] = await tx.select({
    run: agentRuns, taskStatus: missionTasks.status, blockedReason: missionTasks.blockedReason,
  }).from(agentRuns).innerJoin(missionTasks, and(
    eq(missionTasks.tenantId, agentRuns.tenantId), eq(missionTasks.workspaceId, agentRuns.workspaceId),
    eq(missionTasks.missionId, agentRuns.missionId), eq(missionTasks.id, agentRuns.taskId),
  )).where(and(
    eq(agentRuns.tenantId, actor.tenantId), eq(agentRuns.workspaceId, scope.workspaceId),
    eq(agentRuns.missionId, scope.missionId), eq(agentRuns.id, runId),
  ));
  if (!row) throw new TenantAccessError();
  if (row.taskStatus !== "blocked") throw new MissionConflictError("La sous-tâche n’est pas bloquée.");
  const durable = typeof row.run.input === "object" && row.run.input !== null &&
    "dispatchProtocol" in row.run.input && row.run.input.dispatchProtocol === "durable-dispatch-v1";
  const marker = typeof row.run.output === "object" && row.run.output !== null &&
    "phase" in row.run.output &&
    (row.run.output.phase === "agent-task-dispatched" || row.run.output.phase === "jarvis-consolidation-dispatched");
  return {
    runId: row.run.id, taskId: row.run.taskId, attempt: row.run.attempt,
    status: row.run.status, leaseExpiresAt: row.run.leaseExpiresAt,
    completedAt: row.run.completedAt, lastError: row.run.lastError,
    blockedReason: row.blockedReason,
    providerTransmission: marker ? "possibly_sent" as const :
      durable && row.run.output === null && row.run.status === "failed" ? "not_dispatched" as const : "unknown" as const,
  };
}

export async function inspectBlockedRun(scope: MissionScope, runId: string) {
  const { result } = await withActiveTenant((tx, actor) => inspectBlockedRunInTransaction(tx, actor, scope, runId));
  return result;
}

async function decisionsForRun(
  tx: TenantTransaction, actor: TenantMembershipContext, scope: MissionScope, runId: string,
) {
  const history = await tx.select({ id: missionEvents.id, details: missionEvents.details }).from(missionEvents).where(and(
    eq(missionEvents.tenantId, actor.tenantId),
    eq(missionEvents.workspaceId, scope.workspaceId),
    eq(missionEvents.missionId, scope.missionId),
    eq(missionEvents.action, "run_reconciliation_decision_v2"),
  ));
  const decisions = history.flatMap(({ id, details }) => {
    if (typeof details !== "object" || details === null || !("runId" in details) || details.runId !== runId) return [];
    if (!("revision" in details) || typeof details.revision !== "number" ||
        !Number.isSafeInteger(details.revision) || details.revision < 1 || !("classification" in details)) {
      throw new MissionConflictError("L’historique de réconciliation est invalide.");
    }
    return [{ id, revision: details.revision, classification: details.classification,
      evidenceKind: "failureEvidenceKind" in details ? details.failureEvidenceKind : undefined }];
  }).sort((left, right) => right.revision - left.revision);
  if (decisions.some((decision, index) => decision.revision !== decisions.length - index)) {
    throw new MissionConflictError("L’historique de réconciliation est incohérent.");
  }
  return decisions;
}

export async function requireRunResumeAuthorizationInTransaction(
  tx: TenantTransaction, actor: TenantMembershipContext, scope: MissionScope, runId: string, decisionId: string,
) {
  if (actor.role !== "owner") throw new TenantAccessError();
  await lockAuthorizedMission(tx, actor, scope, "manage");
  const decisions = await decisionsForRun(tx, actor, scope, runId);
  if (decisions[0]?.id !== decisionId || decisions[0].classification !== "resume_authorized" ||
      decisions[1]?.classification !== "confirmed_failure" ||
      (decisions[1].evidenceKind !== "provider_confirmed_failure" &&
       decisions[1].evidenceKind !== "provider_confirmed_not_received")) {
    throw new MissionConflictError("La reprise exige une confirmation fournisseur et une autorisation humaine à jour.");
  }
}

export async function recordRunReconciliationInTransaction(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: MissionScope,
  input: ReconciliationInput,
) {
  if (actor.role !== "owner") throw new TenantAccessError();
  if (!(classifications as readonly string[]).includes(input.classification) ||
      typeof input.evidence !== "string" || !input.evidence.trim() || input.evidence.length > 1000) {
    throw new TypeError("Classification ou référence de preuve invalide.");
  }
  await lockAuthorizedMission(tx, actor, scope, "manage");
  const [run] = await tx.select().from(agentRuns).where(and(
    eq(agentRuns.tenantId, actor.tenantId),
    eq(agentRuns.workspaceId, scope.workspaceId),
    eq(agentRuns.missionId, scope.missionId),
    eq(agentRuns.id, input.runId),
  )).for("update");
  if (!run) throw new TenantAccessError();
  if (run.status === "pending" ||
      (run.status === "running" && (!run.leaseExpiresAt || run.leaseExpiresAt > new Date()))) {
    throw new MissionConflictError("Une exécution active ne peut pas être réconciliée.");
  }
  const marker = typeof run.output === "object" && run.output !== null &&
    "phase" in run.output &&
    (run.output.phase === "agent-task-dispatched" || run.output.phase === "jarvis-consolidation-dispatched");
  if (input.classification === "confirmed_result" &&
      (run.status !== "succeeded" || run.output === null || marker)) {
    throw new MissionConflictError("Aucun résultat réussi n’est enregistré pour ce run.");
  }
  if (input.classification === "confirmed_failure" && run.status !== "failed" && run.status !== "cancelled") {
    throw new MissionConflictError("L’exécution n’est pas enregistrée en échec ou annulée.");
  }
  if (input.classification === "confirmed_failure" &&
      input.failureEvidenceKind !== "provider_confirmed_failure" &&
      input.failureEvidenceKind !== "provider_confirmed_not_received") {
    throw new TypeError("Une preuve fournisseur explicite est requise pour confirmer l’échec.");
  }
  const decisions = await decisionsForRun(tx, actor, scope, run.id);
  if (input.classification === "resume_authorized" &&
      (run.status !== "failed" || decisions[0]?.classification !== "confirmed_failure" ||
       (decisions[0].evidenceKind !== "provider_confirmed_failure" &&
        decisions[0].evidenceKind !== "provider_confirmed_not_received"))) {
    throw new MissionConflictError("Une reprise exige une confirmation humaine préalable de l’échec.");
  }
  const [event] = await tx.insert(missionEvents).values({
    tenantId: actor.tenantId,
    workspaceId: scope.workspaceId,
    missionId: scope.missionId,
    actorUserId: actor.userId,
    action: "run_reconciliation_decision_v2",
    details: {
      runId: run.id,
      taskId: run.taskId,
      runStatus: run.status,
      classification: input.classification,
      revision: (decisions[0]?.revision ?? 0) + 1,
      evidence: input.evidence.trim(),
      ...(input.failureEvidenceKind ? { failureEvidenceKind: input.failureEvidenceKind } : {}),
    },
  }).returning({ id: missionEvents.id, createdAt: missionEvents.createdAt });
  if (!event) throw new Error("La décision de réconciliation n’a pas été enregistrée.");
  return event;
}

export async function recordRunReconciliation(
  scope: MissionScope,
  input: ReconciliationInput,
) {
  const { result } = await withActiveTenant((tx, actor) =>
    recordRunReconciliationInTransaction(tx, actor, scope, input));
  return result;
}
