import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { withActiveTenant } from "./auth-context.server";
import { TenantAccessError, type TenantMembershipContext, type TenantTransaction } from "./db/database";
import { agentRuns, auditEvents, jarvisConsolidations, missionTasks } from "./db/schema";
import { getJarvisContributionsInTransaction } from "./jarvis-contributions.server";
import type { ConsolidationContext, ConsolidationReferences } from "./jarvis-consolidation";
import { MissionConflictError } from "./mission-lifecycle";
import { lockAuthorizedMission, type MissionScope } from "./mission-access.server";
import { OpenAIServiceError, runJarvisConsolidation } from "./openai-business-brain";
import { authorizeAgentTaskInTransaction } from "./agent-permissions.server";
import {
  consumeAgentExecutionIdentity,
  type ExecutionCapability,
} from "./agent-execution-identity.server";

function referenceKey(references: ConsolidationReferences): string {
  return JSON.stringify(references.map((item) => [
    item.taskId, item.agentId, item.runId, item.runGrantId,
    item.versions.map((version) => [version.versionId, version.version, version.grantId]),
  ]));
}

export async function consolidateJarvisMissionInTransaction(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: MissionScope,
  taskId: string,
  idempotencyKey: string,
  workerRunId?: string,
  executionCapability?: ExecutionCapability,
) {
  if (!workerRunId || !executionCapability) throw new TenantAccessError();
  const identity = await consumeAgentExecutionIdentity(tx, executionCapability, workerRunId);
  if (identity.tenantId !== actor.tenantId ||
      identity.workspaceId !== scope.workspaceId ||
      identity.missionId !== scope.missionId ||
      identity.taskId !== taskId ||
      identity.agentProfile !== "jarvis" ||
      identity.requestingUserId !== actor.userId ||
      identity.executingUserId !== actor.userId) {
    throw new TenantAccessError();
  }

  const key = idempotencyKey.trim();
  if (!key || key.length > 200) throw new TypeError("La clé d’idempotence est invalide.");

  // The contribution service locks the mission, rechecks all grants and keeps
  // those locks until this transaction, including the model request, completes.
  const read = await getJarvisContributionsInTransaction(tx, actor, scope, taskId);
  if (!read.allowed) return { kind: "denied" as const };
  if (!read.value.completeness.canConsolidate || !read.value.objective?.trim()) {
    await tx.insert(auditEvents).values({
      tenantId: actor.tenantId, actorUserId: actor.userId, action: "jarvis_consolidation_blocked",
      subjectType: "mission", subjectId: scope.missionId,
      metadata: { workspaceId: scope.workspaceId, taskId, ...read.value.completeness },
    });
    return {
      kind: "incomplete" as const,
      completeness: read.value.completeness,
      contributions: read.value.contributions.map(({ taskId, status }) => ({ taskId, status })),
      objectiveMissing: !read.value.objective?.trim(),
    };
  }

  const [coordinator] = await tx.select({ agentId: missionTasks.assignedAgentId }).from(missionTasks).where(and(
    eq(missionTasks.tenantId, actor.tenantId), eq(missionTasks.workspaceId, scope.workspaceId),
    eq(missionTasks.missionId, scope.missionId), eq(missionTasks.id, taskId),
  ));
  if (!coordinator?.agentId) throw new Error("L’affectation Jarvis vérifiée est introuvable.");
  if (identity.agentId !== coordinator.agentId) throw new TenantAccessError();
  {
    const [run] = await tx.select({
      status: agentRuns.status, taskId: agentRuns.taskId,
      agentId: agentRuns.workspaceAgentId, leaseExpiresAt: agentRuns.leaseExpiresAt, output: agentRuns.output,
    }).from(agentRuns).where(and(
      eq(agentRuns.tenantId, actor.tenantId), eq(agentRuns.workspaceId, scope.workspaceId),
      eq(agentRuns.missionId, scope.missionId), eq(agentRuns.id, workerRunId),
    )).for("update");
    if (!run || run.status !== "running" || run.taskId !== taskId ||
        run.agentId !== coordinator.agentId || !run.leaseExpiresAt || run.leaseExpiresAt <= new Date() ||
        typeof run.output !== "object" || run.output === null || !("phase" in run.output) ||
        run.output.phase !== "jarvis-consolidation-dispatched") {
      throw new MissionConflictError("Le lease de consolidation est invalide.");
    }
    if (!(await authorizeAgentTaskInTransaction(tx, actor, scope, taskId)).allowed) {
      return { kind: "denied" as const };
    }
  }

  const references: ConsolidationReferences = [];
  const context: ConsolidationContext = { missionObjective: read.value.objective, contributions: [] };
  for (const contribution of read.value.contributions) {
    if (!contribution.producer || !contribution.result) throw new Error("Contribution complète introuvable.");
    const { producer, result } = contribution;
    references.push({
      taskId: contribution.taskId, agentId: producer.id, runId: result.runId, runGrantId: result.runGrantId,
      versions: result.deliverables.map((item) => ({ versionId: item.id, version: item.version, grantId: item.grantId })),
    });
    context.contributions.push({
      taskId: contribution.taskId, agentId: producer.id, profileKey: producer.profileKey, runId: result.runId,
      output: result.output,
      deliverables: result.deliverables.map(({ id, deliverableId, version, title, content }) =>
        ({ id, deliverableId, version, title, content })),
    });
  }

  const [existing] = await tx.select().from(jarvisConsolidations).where(and(
    eq(jarvisConsolidations.tenantId, actor.tenantId),
    eq(jarvisConsolidations.workspaceId, scope.workspaceId),
    eq(jarvisConsolidations.missionId, scope.missionId),
    eq(jarvisConsolidations.idempotencyKey, key),
  ));
  if (existing) {
    if (existing.taskId !== taskId || existing.agentId !== coordinator.agentId ||
        existing.runId !== workerRunId ||
        existing.result.missionObjective !== context.missionObjective ||
        referenceKey(existing.references) !== referenceKey(references)) {
      throw new MissionConflictError("La clé d’idempotence correspond à un autre contexte de consolidation.");
    }
    return { kind: "prepared" as const, consolidation: existing, idempotentReplay: true };
  }
  const mission = await lockAuthorizedMission(tx, actor, scope, "manage");
  if (mission.lifecycle !== "in_progress") {
    throw new MissionConflictError("Cette mission ne peut plus être modifiée.");
  }

  let report;
  try {
    report = await runJarvisConsolidation(context);
  } catch (error) {
    if (!(error instanceof OpenAIServiceError) && !(error instanceof TypeError)) throw error;
    await tx.insert(auditEvents).values({
      tenantId: actor.tenantId, actorUserId: actor.userId, action: "jarvis_consolidation_failed",
      subjectType: "mission", subjectId: scope.missionId,
      metadata: { workspaceId: scope.workspaceId, taskId, error: error.name },
    });
    return { kind: "error" as const, error };
  }
  const [last] = await tx.select({ version: sql<number>`coalesce(max(${jarvisConsolidations.version}), 0)` })
    .from(jarvisConsolidations).where(and(
      eq(jarvisConsolidations.tenantId, actor.tenantId),
      eq(jarvisConsolidations.workspaceId, scope.workspaceId),
      eq(jarvisConsolidations.missionId, scope.missionId),
    ));
  const now = new Date();
  const runId = workerRunId;
  const [run] = await tx.select({ leaseExpiresAt: agentRuns.leaseExpiresAt }).from(agentRuns).where(and(
    eq(agentRuns.tenantId, actor.tenantId), eq(agentRuns.workspaceId, scope.workspaceId),
    eq(agentRuns.missionId, scope.missionId), eq(agentRuns.id, workerRunId),
    eq(agentRuns.status, "running"),
  ));
  if (!run?.leaseExpiresAt || run.leaseExpiresAt <= now) {
    throw new MissionConflictError("Le lease de consolidation a expiré avant la persistance.");
  }
  const [consolidation] = await tx.insert(jarvisConsolidations).values({
    tenantId: actor.tenantId, workspaceId: scope.workspaceId, missionId: scope.missionId,
    taskId, agentId: coordinator.agentId, runId, version: (last?.version ?? 0) + 1,
    idempotencyKey: key, status: "prepared", references, result: report, createdByUserId: actor.userId,
  }).returning();
  await tx.insert(auditEvents).values({
    tenantId: actor.tenantId, actorUserId: actor.userId, action: "jarvis_consolidation_prepared",
    subjectType: "mission", subjectId: scope.missionId,
    metadata: { workspaceId: scope.workspaceId, taskId, agentId: coordinator.agentId,
      runId, consolidationId: consolidation.id, version: consolidation.version },
  });
  return { kind: "prepared" as const, consolidation, idempotentReplay: false };
}

export async function consolidateJarvisMission(scope: MissionScope, taskId: string, idempotencyKey: string) {
  const { result } = await withActiveTenant((tx, actor) =>
    consolidateJarvisMissionInTransaction(tx, actor, scope, taskId, idempotencyKey));
  if (result.kind === "denied") throw new TenantAccessError();
  if (result.kind === "error") throw result.error;
  return result;
}
