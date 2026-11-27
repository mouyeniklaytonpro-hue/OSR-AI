import "server-only";

import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, exists, getTableColumns, gt, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { AGENT_IDS, AGENT_PROFILES, type AgentId } from "./agents";
import {
  AGENT_RUN_LEASE_MS,
  MAX_AGENT_RUN_ATTEMPTS,
  MAX_AGENT_WORKER_BATCH_SIZE,
  retryDelayMs,
  type AgentWorkerConfig,
} from "./agent-worker";
import {
  parseAgentTaskOutput,
  type AgentTaskContext,
  type AgentTaskDependency,
  type AgentTaskOutput,
} from "./agent-task-execution";
import {
  toPlannedMissionTasks,
  type MissionPlan,
  type PlannedMissionTask,
} from "./business-brain";
import { withActiveTenant } from "./auth-context.server";
import { TenantAccessError, type TenantMembershipContext, type TenantTransaction, withTenantContext } from "./db/database";
import {
  OPENAI_MODEL,
  OpenAIServiceError,
  isRetryableAgentTaskError,
  runSpecializedAgentTask,
} from "./openai-business-brain";
import {
  missionDeliverables,
  missionDeliverableVersions,
  missionEvents,
  missions,
  missionShares,
  missionTaskDependencies,
  missionTasks,
  agentRuns,
  agentCapabilityGrants,
  auditEvents,
  missionVersionShares,
  tenantMemberships,
  tenants,
  workspaceAgents,
} from "./db/schema";
import { assertMissionTransition, MissionConflictError, type MissionLifecycle } from "./mission-lifecycle";
import { assertDependenciesSucceeded, assertTaskCanBeClaimed, expiredRunRecovery } from "./mission-execution";
import { canExecuteAssignedTask, canReviewVersion, canViewMissionVersion, canViewAllMissions } from "./mission-permissions";
import { lockAuthorizedMission as lockMission, type MissionScope } from "./mission-access.server";
import {
  authorizeAgentTaskInTransaction,
  authorizedHumanVersionShares,
  hasAgentCapabilities,
  readAgentContributionInTransaction,
  REQUIRED_TASK_AGENT_PERMISSIONS,
} from "./agent-permissions.server";
import { buildMissionSupervision } from "./mission-supervision";
import { getJarvisContributionsInTransaction } from "./jarvis-contributions.server";
import { consolidateJarvisMissionInTransaction } from "./jarvis-consolidation.server";
import { requireRunResumeAuthorizationInTransaction } from "./run-reconciliation.server";
import { consumeAgentExecutionIdentity, withAgentExecutionIdentity } from "./agent-execution-identity.server";

type Scope = MissionScope;
type Priority = "normal" | "high" | "urgent";

function requiredText(value: string, label: string, max = 4000): string {
  const result = value.trim();
  if (!result || result.length > max) {
    throw new TypeError(`${label} doit contenir entre 1 et ${max} caractères.`);
  }
  return result;
}

function isAgentId(value: string): value is AgentId {
  return (AGENT_IDS as readonly string[]).includes(value);
}

function requireOwner(actor: TenantMembershipContext): void {
  if (actor.role !== "owner") throw new TenantAccessError();
}

function filterScope(actor: TenantMembershipContext, scope: Scope) {
  return and(
    eq(missions.tenantId, actor.tenantId),
    eq(missions.workspaceId, scope.workspaceId),
    eq(missions.id, scope.missionId),
  );
}

async function record(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: Scope,
  action: string,
  details: Record<string, unknown>,
) {
  await tx.insert(missionEvents).values({
    tenantId: actor.tenantId,
    workspaceId: scope.workspaceId,
    missionId: scope.missionId,
    actorUserId: actor.userId,
    action,
    details,
  });
}

async function hasUnsafePreviousAttempts(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: Scope,
  taskId: string,
  reconciledRunId?: string,
) {
  const runs = await tx.select({
    id: agentRuns.id,
    status: agentRuns.status, retryable: agentRuns.retryable,
    input: agentRuns.input, output: agentRuns.output,
  }).from(agentRuns).where(and(
    eq(agentRuns.tenantId, actor.tenantId),
    eq(agentRuns.workspaceId, scope.workspaceId),
    eq(agentRuns.missionId, scope.missionId),
    eq(agentRuns.taskId, taskId),
  ));
  return runs.some((run) =>
    run.id !== reconciledRunId && (
      run.status !== "failed" || !run.retryable || run.output !== null ||
      typeof run.input !== "object" || run.input === null ||
      !("dispatchProtocol" in run.input) || run.input.dispatchProtocol !== "durable-dispatch-v1"
    ),
  );
}

async function insertMission(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  input: { workspaceId: string; request: string; objective: string },
  result?: Record<string, unknown>,
) {
  requireOwner(actor);
  const [mission] = await tx.insert(missions).values({
    tenantId: actor.tenantId,
    workspaceId: input.workspaceId,
    request: input.request,
    objective: input.objective,
    ...(result ? { result } : {}),
    createdByUserId: actor.userId,
    lifecycle: "draft",
  }).returning();
  const scope = { workspaceId: input.workspaceId, missionId: mission.id };
  await record(tx, actor, scope, "created", {
    request: input.request,
    objective: input.objective,
  });
  return mission;
}

async function insertMissionTask(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: Scope,
  input: { description: string; agentId: AgentId; dependsOnTaskIds?: readonly string[]; dueAt?: Date },
) {
  const mission = await lockMission(tx, actor, scope, "manage");
  if (mission.lifecycle === "archived" || mission.lifecycle === "delivered") {
    throw new MissionConflictError("Cette mission ne peut plus être modifiée.");
  }
  await tx.insert(workspaceAgents).values({
    tenantId: actor.tenantId,
    workspaceId: scope.workspaceId,
    profileKey: input.agentId,
    name: AGENT_PROFILES[input.agentId].firstName,
  }).onConflictDoNothing();
  const [agent] = await tx.select().from(workspaceAgents).where(and(
    eq(workspaceAgents.tenantId, actor.tenantId),
    eq(workspaceAgents.workspaceId, scope.workspaceId),
    eq(workspaceAgents.profileKey, input.agentId),
    eq(workspaceAgents.enabled, true),
  ));
  if (!agent) {
    throw new MissionConflictError("L'agent attribué n'est pas disponible dans cet espace.");
  }
  const dependencies = [...new Set(input.dependsOnTaskIds ?? [])];
  if (dependencies.length) {
    const existing = await tx.select({ id: missionTasks.id }).from(missionTasks).where(and(
      eq(missionTasks.tenantId, actor.tenantId),
      eq(missionTasks.workspaceId, scope.workspaceId),
      eq(missionTasks.missionId, scope.missionId),
      inArray(missionTasks.id, dependencies),
    ));
    if (existing.length !== dependencies.length) {
      throw new MissionConflictError("Une dépendance n'appartient pas à cette mission.");
    }
  }
  const [task] = await tx.insert(missionTasks).values({
    tenantId: actor.tenantId,
    workspaceId: scope.workspaceId,
    missionId: scope.missionId,
    assignedAgentId: agent.id,
    description: requiredText(input.description, "La sous-tâche"),
    dueAt: input.dueAt,
  }).returning();
  if (dependencies.length) {
    await tx.insert(missionTaskDependencies).values(dependencies.map((dependsOnTaskId) => ({
      tenantId: actor.tenantId,
      workspaceId: scope.workspaceId,
      missionId: scope.missionId,
      taskId: task.id,
      dependsOnTaskId,
    })));
  }
  await record(tx, actor, scope, "task_assigned", {
    taskId: task.id,
    agentId: input.agentId,
    dependencies,
  });
  return task;
}

async function setLifecycle(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: Scope,
  from: MissionLifecycle,
  to: MissionLifecycle,
) {
  const deliverables = await tx.select({
    required: missionDeliverables.required,
    status: missionDeliverables.status,
  }).from(missionDeliverables).where(and(
    eq(missionDeliverables.tenantId, actor.tenantId),
    eq(missionDeliverables.workspaceId, scope.workspaceId),
    eq(missionDeliverables.missionId, scope.missionId),
  ));
  assertMissionTransition(from, to, deliverables);
  await tx.update(missions).set({ lifecycle: to }).where(filterScope(actor, scope));
  await record(tx, actor, scope, "status_changed", { from, to });
}

export async function createMission(input: {
  workspaceId: string;
  request: string;
  objective: string;
}) {
  const request = requiredText(input.request, "La demande");
  const objective = requiredText(input.objective, "L'objectif");
  const { result } = await withActiveTenant(async (tx, actor) => {
    return insertMission(tx, actor, { workspaceId: input.workspaceId, request, objective });
  });
  return result;
}

export async function createMissionFromPlan(
  workspaceId: string,
  plan: MissionPlan,
) {
  const request = requiredText(plan.initialRequest, "La demande");
  const objective = requiredText(plan.objective, "L'objectif");
  const tasks: PlannedMissionTask[] = toPlannedMissionTasks(plan);
  if (tasks.length > 10) {
    throw new TypeError("Le plan dépasse le nombre maximal de sous-tâches.");
  }
  for (const [taskIndex, task] of tasks.entries()) {
    if (!(AGENT_IDS as readonly string[]).includes(task.agentId)) {
      throw new TypeError("Le plan contient un agent inconnu.");
    }
    requiredText(task.description, "La sous-tâche");
    if (task.dependsOnIndexes.some((index) =>
      !Number.isInteger(index) || index < 0 || index >= taskIndex
    )) {
      throw new TypeError("Le plan contient une dépendance invalide.");
    }
  }

  const { result } = await withActiveTenant(async (tx, actor) => {
    const mission = await insertMission(
      tx,
      actor,
      { workspaceId, request, objective },
      {
        coordinatorAgentId: "jarvis",
        selectedAgents: [plan.primaryAgent, ...plan.secondaryAgents],
        analysisMethod: plan.analysisMethod,
        analysisRationale: plan.analysisRationale,
        expectedResult: plan.expectedResult,
        humanApproval: plan.humanApproval,
      },
    );
    const scope = { workspaceId, missionId: mission.id };
    const createdTasks: Awaited<ReturnType<typeof insertMissionTask>>[] = [];
    for (const task of tasks) {
      const dependsOnTaskIds = task.dependsOnIndexes.map((dependencyIndex) => {
        const dependency = createdTasks[dependencyIndex];
        if (!dependency) throw new TypeError("La dépendance doit précéder la tâche.");
        return dependency.id;
      });
      const createdTask = await insertMissionTask(tx, actor, scope, {
        description: task.description,
        agentId: task.agentId,
        dependsOnTaskIds,
      });
      createdTasks.push(createdTask);
    }
    await record(tx, actor, scope, "plan_created", {
      coordinatorAgentId: "jarvis",
      taskIds: createdTasks.map(({ id }) => id),
      selectedAgents: [plan.primaryAgent, ...plan.secondaryAgents],
      humanApproval: plan.humanApproval,
    });
    return { mission, tasks: createdTasks };
  });
  return result;
}

export async function shareMission(scope: Scope, userId: string, canValidate: boolean) {
  return withActiveTenant(async (tx, actor) => {
    await lockMission(tx, actor, scope, "manage");
    await tx.insert(missionShares).values({
      tenantId: actor.tenantId,
      workspaceId: scope.workspaceId,
      missionId: scope.missionId,
      userId,
      canValidate,
    }).onConflictDoUpdate({
      target: [missionShares.tenantId, missionShares.workspaceId, missionShares.missionId, missionShares.userId],
      set: { canValidate },
    });
    await record(tx, actor, scope, "share_changed", { userId, canValidate });
  });
}

export async function revokeMissionShare(scope: Scope, userId: string) {
  return withActiveTenant(async (tx, actor) => {
    await lockMission(tx, actor, scope, "manage");
    const filter = and(
      eq(missionShares.tenantId, actor.tenantId),
      eq(missionShares.workspaceId, scope.workspaceId),
      eq(missionShares.missionId, scope.missionId),
      eq(missionShares.userId, userId),
    );
    const [existing] = await tx.select({ userId: missionShares.userId }).from(missionShares).where(filter);
    if (!existing) throw new MissionConflictError("Ce partage n'existe pas.");
    const revokedVersions = await tx.update(missionVersionShares).set({
      revokedAt: new Date(), revokedByUserId: actor.userId,
    }).where(and(
      eq(missionVersionShares.tenantId, actor.tenantId),
      eq(missionVersionShares.workspaceId, scope.workspaceId),
      eq(missionVersionShares.missionId, scope.missionId),
      eq(missionVersionShares.userId, userId),
      isNull(missionVersionShares.revokedAt),
    )).returning({ id: missionVersionShares.id, versionId: missionVersionShares.versionId });
    if (revokedVersions.length) {
      await tx.insert(auditEvents).values(revokedVersions.map((grant) => ({
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: "agent_permission_human_version_revoke_allowed",
        subjectType: "mission",
        subjectId: scope.missionId,
        metadata: { workspaceId: scope.workspaceId, userId, grantId: grant.id, versionId: grant.versionId },
      })));
    }
    await tx.delete(missionShares).where(filter);
    await record(tx, actor, scope, "share_revoked", { userId });
  });
}

export async function addMissionTask(
  scope: Scope,
  input: { description: string; agentId: AgentId; dependsOnTaskIds?: readonly string[]; dueAt?: Date },
) {
  const description = requiredText(input.description, "La sous-tâche");
  if (!(AGENT_IDS as readonly string[]).includes(input.agentId)) {
    throw new TypeError("Agent inconnu.");
  }
  if (input.dueAt && !Number.isFinite(input.dueAt.getTime())) {
    throw new TypeError("Échéance invalide.");
  }
  return withActiveTenant(async (tx, actor) => {
    return insertMissionTask(tx, actor, scope, {
      ...input,
      description,
    });
  });
}

async function claimAssignedTaskCore(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: Scope,
  taskId: string,
  requestedAgentId: AgentId,
  idempotencyKey: string,
  reconciliation?: { previousRunId: string; decisionId: string },
) {
  const key = requiredText(idempotencyKey, "La clé d’idempotence", 200);
  if (!(AGENT_IDS as readonly string[]).includes(requestedAgentId)) {
    throw new TypeError("Agent inconnu.");
  }

  const mission = await lockMission(tx, actor, scope, "manage");
  const [task] = await tx.select().from(missionTasks).where(and(
    eq(missionTasks.tenantId, actor.tenantId),
    eq(missionTasks.workspaceId, scope.workspaceId),
    eq(missionTasks.missionId, scope.missionId),
    eq(missionTasks.id, taskId),
  )).for("update");
  if (!task) throw new MissionConflictError("Cette sous-tâche n’existe pas.");

  const [agent] = await tx.select().from(workspaceAgents).where(and(
    eq(workspaceAgents.tenantId, actor.tenantId),
    eq(workspaceAgents.workspaceId, scope.workspaceId),
    eq(workspaceAgents.profileKey, requestedAgentId),
  ));
  if (
    !agent ||
    !canExecuteAssignedTask(task.assignedAgentId, agent, requestedAgentId)
  ) {
    throw new TenantAccessError();
  }
  if (!await hasAgentCapabilities(tx, actor, scope, agent.id, REQUIRED_TASK_AGENT_PERMISSIONS)) {
    throw new TenantAccessError();
  }

  const [existingKey] = await tx.select().from(agentRuns).where(and(
    eq(agentRuns.tenantId, actor.tenantId),
    eq(agentRuns.workspaceId, scope.workspaceId),
    eq(agentRuns.idempotencyKey, key),
  )).limit(1);
  if (existingKey) {
    if (
      existingKey.missionId !== scope.missionId ||
      existingKey.taskId !== task.id ||
      existingKey.workspaceAgentId !== agent.id ||
      existingKey.requestedByUserId !== actor.userId
    ) {
      throw new MissionConflictError("Cette clé d’idempotence appartient à une autre exécution.");
    }
    return { run: existingKey, idempotentReplay: true };
  }

  if (mission.lifecycle !== "in_progress") {
    throw new MissionConflictError("La mission doit être en cours pour réclamer une sous-tâche.");
  }
  assertTaskCanBeClaimed(task.status);
  if (task.nextAttemptAt && task.nextAttemptAt > new Date()) {
    throw new MissionConflictError("La prochaine tentative de cette sous-tâche n’est pas encore disponible.");
  }

  const [activeRun] = await tx.select({ id: agentRuns.id }).from(agentRuns).where(and(
    eq(agentRuns.tenantId, actor.tenantId),
    eq(agentRuns.workspaceId, scope.workspaceId),
    eq(agentRuns.missionId, scope.missionId),
    eq(agentRuns.taskId, task.id),
    inArray(agentRuns.status, ["pending", "running"]),
  )).limit(1);
  if (activeRun) {
    throw new MissionConflictError("Une exécution est déjà active pour cette sous-tâche.");
  }
  if (await hasUnsafePreviousAttempts(tx, actor, scope, task.id, reconciliation?.previousRunId)) {
    throw new MissionConflictError("Une exécution précédente nécessite une réconciliation humaine.");
  }

  const dependencies = await tx.select({
    status: missionTasks.status,
  }).from(missionTaskDependencies).innerJoin(
    missionTasks,
    and(
      eq(missionTasks.tenantId, missionTaskDependencies.tenantId),
      eq(missionTasks.workspaceId, missionTaskDependencies.workspaceId),
      eq(missionTasks.missionId, missionTaskDependencies.missionId),
      eq(missionTasks.id, missionTaskDependencies.dependsOnTaskId),
    ),
  ).where(and(
    eq(missionTaskDependencies.tenantId, actor.tenantId),
    eq(missionTaskDependencies.workspaceId, scope.workspaceId),
    eq(missionTaskDependencies.missionId, scope.missionId),
    eq(missionTaskDependencies.taskId, task.id),
  ));
  assertDependenciesSucceeded(dependencies.map(({ status }) => status));

  const [previousAttempts] = await tx.select({
    count: sql<number>`coalesce(max(${agentRuns.attempt}), 0)`,
  }).from(agentRuns).where(and(
    eq(agentRuns.tenantId, actor.tenantId),
    eq(agentRuns.workspaceId, scope.workspaceId),
    eq(agentRuns.missionId, scope.missionId),
    eq(agentRuns.taskId, task.id),
  ));
  const attempt = Number(previousAttempts.count) + 1;
  if (attempt > MAX_AGENT_RUN_ATTEMPTS) {
    throw new MissionConflictError("Le nombre maximal de tentatives est atteint.");
  }

  const now = new Date();
  const leaseExpiresAt = new Date(now.getTime() + AGENT_RUN_LEASE_MS);
  const [run] = await tx.insert(agentRuns).values({
    tenantId: actor.tenantId,
    workspaceId: scope.workspaceId,
    missionId: scope.missionId,
    workspaceAgentId: agent.id,
    requestedByUserId: actor.userId,
    taskId: task.id,
    idempotencyKey: key,
    attempt,
    status: "running",
    input: {
      taskId: task.id, agentId: requestedAgentId, dispatchProtocol: "durable-dispatch-v1",
      ...(reconciliation ? { previousRunId: reconciliation.previousRunId, reconciliationDecisionId: reconciliation.decisionId } : {}),
    },
    startedAt: now,
    leaseExpiresAt,
  }).returning();

  await tx.update(missionTasks).set({
    status: "running",
    nextAttemptAt: null,
  }).where(and(
    eq(missionTasks.tenantId, actor.tenantId),
    eq(missionTasks.workspaceId, scope.workspaceId),
    eq(missionTasks.missionId, scope.missionId),
    eq(missionTasks.id, task.id),
  ));
  await record(tx, actor, scope, "agent_run_claimed", {
    taskId: task.id,
    runId: run.id,
    agentId: requestedAgentId,
    requestedByUserId: actor.userId,
    attempt,
    leaseExpiresAt: leaseExpiresAt.toISOString(),
  });
  return { run, idempotentReplay: false };
}

export async function claimAssignedTaskInTransaction(
  tx: TenantTransaction, actor: TenantMembershipContext, scope: Scope,
  taskId: string, requestedAgentId: AgentId, idempotencyKey: string,
) {
  return claimAssignedTaskCore(tx, actor, scope, taskId, requestedAgentId, idempotencyKey);
}

async function authorizedTaskDependencies(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: Scope,
  taskId: string,
  beneficiaryAgentId: string,
  beneficiaryProfile: AgentId,
): Promise<{ allowed: true; value: AgentTaskDependency[] } | { allowed: false }> {
  const dependencies = await tx.select({
    id: missionTasks.id,
    description: missionTasks.description,
    status: missionTasks.status,
  }).from(missionTaskDependencies).innerJoin(
    missionTasks,
    and(
      eq(missionTasks.tenantId, missionTaskDependencies.tenantId),
      eq(missionTasks.workspaceId, missionTaskDependencies.workspaceId),
      eq(missionTasks.missionId, missionTaskDependencies.missionId),
      eq(missionTasks.id, missionTaskDependencies.dependsOnTaskId),
    ),
  ).where(and(
    eq(missionTaskDependencies.tenantId, actor.tenantId),
    eq(missionTaskDependencies.workspaceId, scope.workspaceId),
    eq(missionTaskDependencies.missionId, scope.missionId),
    eq(missionTaskDependencies.taskId, taskId),
  ));
  if (!dependencies.length) return { allowed: true, value: [] };
  if (beneficiaryProfile === "jarvis" || dependencies.some((dependency) => dependency.status !== "succeeded")) {
    return { allowed: false };
  }
  const result: AgentTaskDependency[] = [];
  for (const dependency of dependencies) {
    const [run] = await tx.select({
      id: agentRuns.id,
      status: agentRuns.status,
      producerAgentId: agentRuns.workspaceAgentId,
      producerProfile: workspaceAgents.profileKey,
    }).from(agentRuns).leftJoin(workspaceAgents, and(
      eq(workspaceAgents.tenantId, agentRuns.tenantId),
      eq(workspaceAgents.workspaceId, agentRuns.workspaceId),
      eq(workspaceAgents.id, agentRuns.workspaceAgentId),
    )).where(and(
      eq(agentRuns.tenantId, actor.tenantId),
      eq(agentRuns.workspaceId, scope.workspaceId),
      eq(agentRuns.missionId, scope.missionId),
      eq(agentRuns.taskId, dependency.id),
    )).orderBy(desc(agentRuns.attempt), desc(agentRuns.createdAt)).limit(1);
    if (!run || run.status !== "succeeded" || !run.producerAgentId ||
      (run.producerAgentId !== beneficiaryAgentId && run.producerProfile !== "jarvis")) {
      await tx.insert(auditEvents).values({
        tenantId: actor.tenantId, actorUserId: actor.userId,
        action: "agent_permission_dependency_read_denied",
        subjectType: "mission", subjectId: scope.missionId,
        metadata: { workspaceId: scope.workspaceId, taskId, dependencyTaskId: dependency.id, beneficiaryAgentId },
      });
      return { allowed: false };
    }
    const versions = await tx.select({ id: missionDeliverableVersions.id })
      .from(missionDeliverableVersions).where(and(
        eq(missionDeliverableVersions.tenantId, actor.tenantId),
        eq(missionDeliverableVersions.workspaceId, scope.workspaceId),
        eq(missionDeliverableVersions.missionId, scope.missionId),
        eq(missionDeliverableVersions.submittedByAgentRunId, run.id),
      )).orderBy(asc(missionDeliverableVersions.createdAt), asc(missionDeliverableVersions.id));
    if (!versions.length || versions.length > 20) {
      await tx.insert(auditEvents).values({
        tenantId: actor.tenantId, actorUserId: actor.userId,
        action: "agent_permission_dependency_read_denied",
        subjectType: "mission", subjectId: scope.missionId,
        metadata: { workspaceId: scope.workspaceId, taskId, dependencyTaskId: dependency.id, beneficiaryAgentId, runId: run.id },
      });
      return { allowed: false };
    }
    const contribution = await readAgentContributionInTransaction(tx, actor, scope, {
      taskId, runId: run.id, versionIds: versions.map(({ id }) => id),
    });
    if (!contribution.allowed) return { allowed: false };
    result.push({
      taskDescription: dependency.description,
      summary: contribution.value.output.summary,
      conclusions: contribution.value.output.conclusions,
      deliverables: contribution.value.versions.map(({ title, content }) => ({ title, content })),
    });
  }
  return { allowed: true, value: result };
}

async function claimAssignedTaskWithContext(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: Scope,
  taskId: string,
  idempotencyKey: string,
  reconciliation?: { previousRunId: string; decisionId: string },
) {
  const mission = await lockMission(tx, actor, scope, "manage");
  const [task] = await tx.select().from(missionTasks).where(and(
    eq(missionTasks.tenantId, actor.tenantId),
    eq(missionTasks.workspaceId, scope.workspaceId),
    eq(missionTasks.missionId, scope.missionId),
    eq(missionTasks.id, taskId),
  )).for("update");
  if (!task?.assignedAgentId) {
    throw new MissionConflictError("La sous-tâche n’est pas attribuée à un agent.");
  }

  const [agent] = await tx.select().from(workspaceAgents).where(and(
    eq(workspaceAgents.tenantId, actor.tenantId),
    eq(workspaceAgents.workspaceId, scope.workspaceId),
    eq(workspaceAgents.id, task.assignedAgentId),
  ));
  if (!agent || !isAgentId(agent.profileKey)) {
    throw new TenantAccessError();
  }
  const dependencies = await authorizedTaskDependencies(tx, actor, scope, task.id, agent.id, agent.profileKey);
  if (!dependencies.allowed) return { accessDenied: true as const };

  const claim = await claimAssignedTaskCore(
    tx,
    actor,
    scope,
    task.id,
    agent.profileKey,
    idempotencyKey,
    reconciliation,
  );
  if (claim.idempotentReplay) {
    return { ...claim, accessDenied: false as const, agentId: agent.profileKey, context: null, consolidation: false as const };
  }

  const context: AgentTaskContext = {
    missionObjective: requiredText(
      mission.objective ?? "Objectif de mission non renseigné.",
      "L’objectif de mission",
    ),
    taskDescription: requiredText(task.description, "La sous-tâche"),
    expectedResult: requiredText(task.description, "Le résultat attendu"),
    constraints: [],
    dependencies: dependencies.value,
  };
  return { ...claim, accessDenied: false as const, agentId: agent.profileKey, context, consolidation: false as const };
}

export async function claimAssignedTaskForExecution(
  scope: Scope,
  taskId: string,
  idempotencyKey: string,
) {
  const { result } = await withActiveTenant(async (tx, actor) => {
    const authorization = await authorizeAgentTaskInTransaction(tx, actor, scope, taskId);
    if (!authorization.allowed) return { allowed: false as const };
    return { allowed: true as const, claim: await claimAssignedTaskWithContext(tx, actor, scope, taskId, idempotencyKey) };
  });
  if (!result.allowed || result.claim.accessDenied) throw new TenantAccessError();
  return result.claim;
}

function requireWorkerHumanRequest(): void {
  throw new MissionConflictError("La réservation automatique exige une demande humaine explicite et n’est pas disponible.");
}

async function claimNextWorkerTaskInTransaction(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  enableJarvisConsolidation: boolean,
) {
  requireWorkerHumanRequest();
  requireOwner(actor);
  const now = new Date();
  let offset = 0;
  while (true) {
    const candidates = await tx.select({
      taskId: missionTasks.id,
      workspaceId: missionTasks.workspaceId,
      missionId: missionTasks.missionId,
      assignedAgentProfile: workspaceAgents.profileKey,
    }).from(missionTasks).innerJoin(
      missions,
      and(
        eq(missions.tenantId, missionTasks.tenantId),
        eq(missions.workspaceId, missionTasks.workspaceId),
        eq(missions.id, missionTasks.missionId),
      ),
    ).innerJoin(
      workspaceAgents,
      and(
        eq(workspaceAgents.tenantId, missionTasks.tenantId),
        eq(workspaceAgents.workspaceId, missionTasks.workspaceId),
        eq(workspaceAgents.id, missionTasks.assignedAgentId),
        eq(workspaceAgents.enabled, true),
      ),
    ).where(and(
      eq(missionTasks.tenantId, actor.tenantId),
      eq(missions.lifecycle, "in_progress"),
      isNull(missionTasks.blockedReason),
      or(
        eq(missionTasks.status, "pending"),
        and(
          eq(missionTasks.status, "failed"),
          lte(missionTasks.nextAttemptAt, now),
        ),
      ),
      or(
        and(
          sql`${enableJarvisConsolidation}`,
          eq(workspaceAgents.profileKey, "jarvis"),
          exists(tx.select({ taskId: missionTaskDependencies.taskId }).from(missionTaskDependencies).where(and(
            eq(missionTaskDependencies.tenantId, actor.tenantId),
            eq(missionTaskDependencies.workspaceId, missionTasks.workspaceId),
            eq(missionTaskDependencies.missionId, missionTasks.missionId),
            eq(missionTaskDependencies.taskId, missionTasks.id),
          ))),
        ),
        sql`not exists (
        select 1
        from public.mission_task_dependencies dependency
        join public.mission_tasks prerequisite
          on prerequisite.tenant_id = dependency.tenant_id
          and prerequisite.workspace_id = dependency.workspace_id
          and prerequisite.mission_id = dependency.mission_id
          and prerequisite.id = dependency.depends_on_task_id
        left join lateral (
          select source_run.id, source_run.status, source_run.workspace_agent_id
          from public.agent_runs source_run
          where source_run.tenant_id = dependency.tenant_id
            and source_run.workspace_id = dependency.workspace_id
            and source_run.mission_id = dependency.mission_id
            and source_run.task_id = dependency.depends_on_task_id
          order by source_run.attempt desc, source_run.created_at desc
          limit 1
        ) source on true
        left join public.workspace_agents producer
          on producer.tenant_id = dependency.tenant_id
          and producer.workspace_id = dependency.workspace_id
          and producer.id = source.workspace_agent_id
        where dependency.tenant_id = ${actor.tenantId}
          and dependency.workspace_id = ${missionTasks.workspaceId}
          and dependency.mission_id = ${missionTasks.missionId}
          and dependency.task_id = ${missionTasks.id}
          and (
            ${workspaceAgents.profileKey} = 'jarvis'
            or prerequisite.status <> 'succeeded'
            or source.status is distinct from 'succeeded'
            or source.workspace_agent_id is null
            or (source.workspace_agent_id <> ${missionTasks.assignedAgentId}
                and producer.profile_key is distinct from 'jarvis')
            or exists (
              select 1 from (values ('read_contribution'), ('read_run'), ('read_deliverable'), ('read_version')) required(permission)
              where not exists (
                select 1 from public.agent_capability_grants capability
                where capability.tenant_id = dependency.tenant_id
                  and capability.workspace_id = dependency.workspace_id
                  and capability.mission_id = dependency.mission_id
                  and capability.beneficiary_agent_id = ${missionTasks.assignedAgentId}
                  and capability.permission::text = required.permission
                  and capability.revoked_at is null
              )
            )
            or not exists (
              select 1 from public.agent_contribution_grants grant_row
              where grant_row.tenant_id = dependency.tenant_id
                and grant_row.workspace_id = dependency.workspace_id
                and grant_row.mission_id = dependency.mission_id
                and grant_row.beneficiary_agent_id = ${missionTasks.assignedAgentId}
                and grant_row.producer_agent_id = source.workspace_agent_id
                and grant_row.run_id = source.id
                and grant_row.version_id is null
                and grant_row.revoked_at is null
            )
            or not exists (
              select 1 from public.mission_deliverable_versions version
              where version.tenant_id = dependency.tenant_id
                and version.workspace_id = dependency.workspace_id
                and version.mission_id = dependency.mission_id
                and version.submitted_by_agent_run_id = source.id
            )
            or exists (
              select 1 from public.mission_deliverable_versions version
              where version.tenant_id = dependency.tenant_id
                and version.workspace_id = dependency.workspace_id
                and version.mission_id = dependency.mission_id
                and version.submitted_by_agent_run_id = source.id
                and not exists (
                  select 1 from public.agent_contribution_grants grant_row
                  where grant_row.tenant_id = dependency.tenant_id
                    and grant_row.workspace_id = dependency.workspace_id
                    and grant_row.mission_id = dependency.mission_id
                    and grant_row.beneficiary_agent_id = ${missionTasks.assignedAgentId}
                    and grant_row.producer_agent_id = source.workspace_agent_id
                    and grant_row.run_id = source.id
                    and grant_row.version_id = version.id
                    and grant_row.revoked_at is null
                )
            )
          )
      )`,
      ),
      sql`not exists (
        select required.permission
        from (values ('read_mission'), ('execute_task'), ('prepare_contribution')) as required(permission)
        where not exists (
          select 1 from public.agent_capability_grants capability
          where capability.tenant_id = ${actor.tenantId}
            and capability.workspace_id = ${missionTasks.workspaceId}
            and capability.mission_id = ${missionTasks.missionId}
            and capability.beneficiary_agent_id = ${missionTasks.assignedAgentId}
            and capability.permission::text = required.permission
            and capability.revoked_at is null
        )
      )`,
      sql`not exists (
        select 1
        from public.agent_runs active_run
        where active_run.tenant_id = ${actor.tenantId}
          and active_run.workspace_id = ${missionTasks.workspaceId}
          and active_run.mission_id = ${missionTasks.missionId}
          and active_run.task_id = ${missionTasks.id}
          and active_run.status in ('pending', 'running')
      )`,
    )).orderBy(
      sql`case ${missions.priority}
        when 'urgent' then 0
        when 'high' then 1
        else 2
      end`,
      asc(missionTasks.createdAt),
      asc(missionTasks.id),
    ).limit(20).offset(offset);

    for (const candidate of candidates) {
      if (!isAgentId(candidate.assignedAgentProfile)) continue;
      const scope = {
        workspaceId: candidate.workspaceId,
        missionId: candidate.missionId,
      };
      const mission = await lockMission(tx, actor, scope, "manage");
      if (mission.lifecycle !== "in_progress") continue;
      const [task] = await tx.select({ id: missionTasks.id }).from(missionTasks)
        .where(and(
          eq(missionTasks.tenantId, actor.tenantId),
          eq(missionTasks.workspaceId, candidate.workspaceId),
          eq(missionTasks.missionId, candidate.missionId),
          eq(missionTasks.id, candidate.taskId),
          isNull(missionTasks.blockedReason),
          or(
            eq(missionTasks.status, "pending"),
            and(
              eq(missionTasks.status, "failed"),
              lte(missionTasks.nextAttemptAt, now),
            ),
          ),
        )).for("update", { skipLocked: true });
      if (!task) continue;
      if (await hasUnsafePreviousAttempts(tx, actor, scope, task.id)) {
        await tx.update(missionTasks).set({
          status: "blocked", blockedReason: "Exécution précédente non vérifiable ; réconciliation humaine requise.",
          nextAttemptAt: null,
        }).where(and(
          eq(missionTasks.tenantId, actor.tenantId),
          eq(missionTasks.workspaceId, scope.workspaceId),
          eq(missionTasks.missionId, scope.missionId),
          eq(missionTasks.id, task.id),
        ));
        await record(tx, actor, scope, "agent_run_reconciliation_required", { taskId: task.id });
        continue;
      }
      const dependencyStatuses = await tx.select({
        status: missionTasks.status,
      }).from(missionTaskDependencies).innerJoin(
        missionTasks,
        and(
          eq(missionTasks.tenantId, missionTaskDependencies.tenantId),
          eq(missionTasks.workspaceId, missionTaskDependencies.workspaceId),
          eq(missionTasks.missionId, missionTaskDependencies.missionId),
          eq(missionTasks.id, missionTaskDependencies.dependsOnTaskId),
        ),
      ).where(and(
        eq(missionTaskDependencies.tenantId, actor.tenantId),
        eq(missionTaskDependencies.workspaceId, candidate.workspaceId),
        eq(missionTaskDependencies.missionId, candidate.missionId),
        eq(missionTaskDependencies.taskId, candidate.taskId),
      ));
      if (dependencyStatuses.some(({ status }) => status !== "succeeded")) continue;
      const authorization = await authorizeAgentTaskInTransaction(tx, actor, scope, candidate.taskId);
      if (!authorization.allowed) continue;
      if (candidate.assignedAgentProfile === "jarvis" && dependencyStatuses.length > 0) {
        if (!enableJarvisConsolidation) continue;
        const contributions = await getJarvisContributionsInTransaction(tx, actor, scope, candidate.taskId);
        if (!contributions.allowed || !contributions.value.completeness.canConsolidate ||
            !contributions.value.objective?.trim()) continue;
        const claim = await claimAssignedTaskInTransaction(
          tx, actor, scope, candidate.taskId, "jarvis", randomUUID(),
        );
        return { ...claim, accessDenied: false as const, agentId: "jarvis" as const,
          context: null, consolidation: true as const };
      }
      const claim = await claimAssignedTaskWithContext(
        tx,
        actor,
        scope,
        candidate.taskId,
        randomUUID(),
      );
      if (claim.accessDenied) continue;
      return claim;
    }
    if (candidates.length < 20) return null;
    offset += candidates.length;
  }
}

export async function recoverExpiredAgentRunsInTransaction(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: Scope,
  now = new Date(),
) {
  await lockMission(tx, actor, scope, "manage");
  const expiredRuns = await tx.select().from(agentRuns).where(and(
    eq(agentRuns.tenantId, actor.tenantId),
    eq(agentRuns.workspaceId, scope.workspaceId),
    eq(agentRuns.missionId, scope.missionId),
    eq(agentRuns.status, "running"),
    lte(agentRuns.leaseExpiresAt, now),
  )).for("update", { skipLocked: true });

  const recovered = [];
  for (const run of expiredRuns) {
    if (!run.taskId) continue;
    const [task] = await tx.select().from(missionTasks).where(and(
      eq(missionTasks.tenantId, actor.tenantId),
      eq(missionTasks.workspaceId, scope.workspaceId),
      eq(missionTasks.missionId, scope.missionId),
      eq(missionTasks.id, run.taskId),
    )).for("update");
    if (!task) continue;

    let recovery = expiredRunRecovery(
      run.status,
      run.leaseExpiresAt,
      run.output !== null,
      now,
    );
    if (recovery === "not-expired") continue;
    if (recovery === "retryable" && (
      typeof run.input !== "object" || run.input === null ||
      !("dispatchProtocol" in run.input) || run.input.dispatchProtocol !== "durable-dispatch-v1"
    )) recovery = "manual-review";

    const retryable = recovery === "retryable" &&
      run.attempt < MAX_AGENT_RUN_ATTEMPTS;
    const lastError = recovery === "manual-review"
      ? "Lease expiré avec transmission ou historique incertain ; réconciliation manuelle requise."
      : retryable
        ? "Lease expiré avant persistance d’un résultat ; nouvelle tentative contrôlée planifiée."
        : "Lease expiré avant persistance d’un résultat ; nombre maximal de tentatives atteint.";
    const [failedRun] = await tx.update(agentRuns).set({
      status: "failed",
      lastError,
      retryable,
      completedAt: now,
      leaseExpiresAt: null,
    }).where(and(
      eq(agentRuns.tenantId, actor.tenantId),
      eq(agentRuns.workspaceId, scope.workspaceId),
      eq(agentRuns.missionId, scope.missionId),
      eq(agentRuns.id, run.id),
      eq(agentRuns.status, "running"),
    )).returning();
    if (!failedRun) {
      throw new MissionConflictError("L’exécution a changé avant l’enregistrement de l’échec.");
    }

    if (task.status === "running") {
      await tx.update(missionTasks).set({
        status: recovery === "manual-review" ? "blocked" : "failed",
        nextAttemptAt: retryable
          ? new Date(now.getTime() + retryDelayMs(run.attempt))
          : null,
        ...(recovery === "manual-review"
          ? { blockedReason: lastError }
          : {}),
      }).where(and(
        eq(missionTasks.tenantId, actor.tenantId),
        eq(missionTasks.workspaceId, scope.workspaceId),
        eq(missionTasks.missionId, scope.missionId),
        eq(missionTasks.id, task.id),
      ));
    }

    await record(tx, actor, scope, "agent_run_recovered", {
      taskId: task.id,
      runId: run.id,
      recovery,
      retryable,
      nextAttemptAt: retryable
        ? new Date(now.getTime() + retryDelayMs(run.attempt)).toISOString()
        : null,
      outputPersisted: run.output !== null,
    });
    recovered.push({ runId: run.id, taskId: task.id, recovery });
  }
  return recovered;
}

export async function recoverExpiredAgentRuns(scope: Scope) {
  const { result } = await withActiveTenant((tx, actor) =>
    recoverExpiredAgentRunsInTransaction(tx, actor, scope),
  );
  return result;
}

export async function failAgentTaskRunInTransaction(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: Scope,
  runId: string,
  errorCode: string,
  now = new Date(),
  retryableError = false,
) {
  await lockMission(tx, actor, scope, "manage");
  const [run] = await tx.select().from(agentRuns).where(and(
    eq(agentRuns.tenantId, actor.tenantId),
    eq(agentRuns.workspaceId, scope.workspaceId),
    eq(agentRuns.missionId, scope.missionId),
    eq(agentRuns.id, runId),
  )).for("update");
  if (!run) throw new MissionConflictError("L’exécution est introuvable.");
  if (run.status !== "running") return { failed: false, run };

  const [task] = run.taskId
    ? await tx.select().from(missionTasks).where(and(
        eq(missionTasks.tenantId, actor.tenantId),
        eq(missionTasks.workspaceId, scope.workspaceId),
        eq(missionTasks.missionId, scope.missionId),
        eq(missionTasks.id, run.taskId),
      )).for("update")
    : [];
  if (!task) throw new MissionConflictError("La sous-tâche de l’exécution est introuvable.");

  const manualReview = run.output !== null;
  const retryable = retryableError &&
    !manualReview &&
    run.attempt < MAX_AGENT_RUN_ATTEMPTS;
  const safeErrorCode = requiredText(errorCode, "Le code d’erreur", 80);
  const lastError = manualReview
    ? "Un résultat existe déjà ; une réconciliation manuelle est requise."
    : retryable
      ? `Échec temporaire de l’exécution (${safeErrorCode}) ; une reprise est planifiée.`
      : `Échec définitif de l’exécution (${safeErrorCode}).`;
  const [failedRun] = await tx.update(agentRuns).set({
    status: "failed",
    lastError,
    retryable,
    completedAt: now,
    leaseExpiresAt: null,
  }).where(and(
    eq(agentRuns.tenantId, actor.tenantId),
    eq(agentRuns.workspaceId, scope.workspaceId),
    eq(agentRuns.missionId, scope.missionId),
    eq(agentRuns.id, run.id),
    eq(agentRuns.status, "running"),
  )).returning();
  if (!failedRun) {
    throw new MissionConflictError("L’exécution a changé avant l’enregistrement de l’échec.");
  }
  if (task.status === "running") {
    await tx.update(missionTasks).set({
      status: manualReview ? "blocked" : "failed",
      nextAttemptAt: retryable
        ? new Date(now.getTime() + retryDelayMs(run.attempt))
        : null,
      ...(manualReview ? { blockedReason: lastError } : {}),
    }).where(and(
      eq(missionTasks.tenantId, actor.tenantId),
      eq(missionTasks.workspaceId, scope.workspaceId),
      eq(missionTasks.missionId, scope.missionId),
      eq(missionTasks.id, task.id),
      eq(missionTasks.status, "running"),
    ));
  }
  await record(tx, actor, scope, "agent_run_failed", {
    taskId: task.id,
    runId: run.id,
    errorCode: safeErrorCode,
    manualReview,
    retryable,
    nextAttemptAt: retryable
      ? new Date(now.getTime() + retryDelayMs(run.attempt)).toISOString()
      : null,
  });
  return { failed: true, run: failedRun };
}

export async function persistAgentTaskResultInTransaction(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: Scope,
  runId: string,
  untrustedOutput: unknown,
  now = new Date(),
) {
  const output = parseAgentTaskOutput(untrustedOutput);
  const mission = await lockMission(tx, actor, scope, "manage");
  if (mission.lifecycle !== "in_progress") {
    throw new MissionConflictError("La mission doit être en cours pour enregistrer un résultat.");
  }

  const [run] = await tx.select().from(agentRuns).where(and(
    eq(agentRuns.tenantId, actor.tenantId),
    eq(agentRuns.workspaceId, scope.workspaceId),
    eq(agentRuns.missionId, scope.missionId),
    eq(agentRuns.id, runId),
  )).for("update");
  if (!run || run.status !== "running" || !run.taskId || !run.workspaceAgentId) {
    throw new MissionConflictError("L’exécution n’est plus réclamée ou est invalide.");
  }

  const [task] = await tx.select().from(missionTasks).where(and(
    eq(missionTasks.tenantId, actor.tenantId),
    eq(missionTasks.workspaceId, scope.workspaceId),
    eq(missionTasks.missionId, scope.missionId),
    eq(missionTasks.id, run.taskId),
  )).for("update");
  const [agent] = await tx.select().from(workspaceAgents).where(and(
    eq(workspaceAgents.tenantId, actor.tenantId),
    eq(workspaceAgents.workspaceId, scope.workspaceId),
    eq(workspaceAgents.id, run.workspaceAgentId),
  ));
  if (
    !task ||
    task.status !== "running" ||
    !agent ||
    !isAgentId(agent.profileKey) ||
    !canExecuteAssignedTask(task.assignedAgentId, agent, agent.profileKey)
  ) {
    throw new TenantAccessError();
  }

  if (!run.leaseExpiresAt || run.leaseExpiresAt <= now) {
    await failAgentTaskRunInTransaction(
      tx,
      actor,
      scope,
      run.id,
      "lease-expired",
      now,
      true,
    );
    return { expired: true as const, run, deliverables: [] };
  }

  await withAgentExecutionIdentity(tx, actor, scope, run.id, async (capability) => {
    const identity = await consumeAgentExecutionIdentity(tx, capability, run.id);
    if (identity.taskId !== task.id || identity.agentId !== agent.id) throw new TenantAccessError();
  });

  const createdDeliverables = [];
  for (const item of output.deliverables) {
    const [deliverable] = await tx.insert(missionDeliverables).values({
      tenantId: actor.tenantId,
      workspaceId: scope.workspaceId,
      missionId: scope.missionId,
      taskId: task.id,
      title: item.title,
      required: true,
      status: "submitted",
    }).returning();
    const [version] = await tx.insert(missionDeliverableVersions).values({
      tenantId: actor.tenantId,
      workspaceId: scope.workspaceId,
      missionId: scope.missionId,
      deliverableId: deliverable.id,
      version: 1,
      content: item.content,
      submittedByAgentRunId: run.id,
    }).returning();
    createdDeliverables.push({ deliverable, version });
  }

  const [completedRun] = await tx.update(agentRuns).set({
    status: "succeeded",
    retryable: false,
    model: OPENAI_MODEL,
    output,
    completedAt: now,
    leaseExpiresAt: null,
    lastError: null,
  }).where(and(
    eq(agentRuns.tenantId, actor.tenantId),
    eq(agentRuns.workspaceId, scope.workspaceId),
    eq(agentRuns.missionId, scope.missionId),
    eq(agentRuns.id, run.id),
    eq(agentRuns.status, "running"),
  )).returning();
  if (!completedRun) {
    throw new MissionConflictError("L’exécution a changé avant l’enregistrement du résultat.");
  }
  const [completedTask] = await tx.update(missionTasks).set({
    status: "succeeded",
    blockedReason: null,
  }).where(and(
    eq(missionTasks.tenantId, actor.tenantId),
    eq(missionTasks.workspaceId, scope.workspaceId),
    eq(missionTasks.missionId, scope.missionId),
    eq(missionTasks.id, task.id),
    eq(missionTasks.status, "running"),
  )).returning();
  if (!completedTask) {
    throw new MissionConflictError("La sous-tâche a changé avant l’enregistrement du résultat.");
  }
  await record(tx, actor, scope, "agent_run_succeeded", {
    taskId: task.id,
    runId: run.id,
    agentId: agent.profileKey,
    deliverableIds: createdDeliverables.map(({ deliverable }) => deliverable.id),
    missingInformationCount: output.missingInformation.length,
    blockerCount: output.blockers.length,
    approvalCount: output.approvalsRequired.length,
  });
  return { expired: false as const, run: completedRun, deliverables: createdDeliverables };
}

type AgentTaskClaim = NonNullable<Awaited<ReturnType<typeof claimNextWorkerTaskInTransaction>>>;

async function lockExecutionAuthorization(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: Scope,
  claim: AgentTaskClaim,
  requireTaskDispatch = false,
) {
  const [membership] = await tx.select({
    role: tenantMemberships.role,
    tenantStatus: tenants.status,
  }).from(tenantMemberships).innerJoin(
    tenants, eq(tenants.id, tenantMemberships.tenantId),
  ).where(and(
    eq(tenantMemberships.tenantId, actor.tenantId),
    eq(tenantMemberships.userId, actor.userId),
  )).for("share");
  const [current] = await tx.select({
    taskAgent: missionTasks.assignedAgentId,
    taskStatus: missionTasks.status,
    agentId: workspaceAgents.id,
    profileKey: workspaceAgents.profileKey,
    enabled: workspaceAgents.enabled,
    runStatus: agentRuns.status,
    leaseExpiresAt: agentRuns.leaseExpiresAt,
    output: agentRuns.output,
    requestedByUserId: agentRuns.requestedByUserId,
  }).from(agentRuns).innerJoin(missionTasks, and(
    eq(missionTasks.tenantId, agentRuns.tenantId),
    eq(missionTasks.workspaceId, agentRuns.workspaceId),
    eq(missionTasks.missionId, agentRuns.missionId),
    eq(missionTasks.id, agentRuns.taskId),
  )).innerJoin(workspaceAgents, and(
    eq(workspaceAgents.tenantId, agentRuns.tenantId),
    eq(workspaceAgents.workspaceId, agentRuns.workspaceId),
    eq(workspaceAgents.id, agentRuns.workspaceAgentId),
  )).where(and(
    eq(agentRuns.tenantId, actor.tenantId),
    eq(agentRuns.workspaceId, scope.workspaceId),
    eq(agentRuns.missionId, scope.missionId),
    eq(agentRuns.id, claim.run.id),
  )).for("share", { of: [agentRuns, missionTasks, workspaceAgents] });
  const capabilities = current ? await tx.select({ permission: agentCapabilityGrants.permission })
    .from(agentCapabilityGrants).where(and(
      eq(agentCapabilityGrants.tenantId, actor.tenantId),
      eq(agentCapabilityGrants.workspaceId, scope.workspaceId),
      eq(agentCapabilityGrants.missionId, scope.missionId),
      eq(agentCapabilityGrants.beneficiaryAgentId, current.agentId),
      inArray(agentCapabilityGrants.permission, [...REQUIRED_TASK_AGENT_PERMISSIONS]),
      isNull(agentCapabilityGrants.revokedAt),
    )).for("share") : [];
  const allowed = membership?.role === "owner" && membership.tenantStatus === "active" &&
    current?.requestedByUserId === actor.userId &&
    current?.enabled === true && current.agentId === current.taskAgent &&
    current.agentId === claim.run.workspaceAgentId && current.profileKey === claim.agentId &&
    current.taskStatus === "running" && current.runStatus === "running" &&
    current.leaseExpiresAt !== null && current.leaseExpiresAt > new Date() &&
    (!requireTaskDispatch || (
      typeof current.output === "object" && current.output !== null &&
      "phase" in current.output && current.output.phase === "agent-task-dispatched"
    )) &&
    REQUIRED_TASK_AGENT_PERMISSIONS.every((permission) =>
      capabilities.some((capability) => capability.permission === permission),
    );
  await tx.insert(auditEvents).values({
    tenantId: actor.tenantId,
    actorUserId: actor.userId,
    action: `agent_permission_execution_recheck_${allowed ? "allowed" : "denied"}`,
    subjectType: "mission",
    subjectId: scope.missionId,
    metadata: {
      workspaceId: scope.workspaceId, taskId: claim.run.taskId, runId: claim.run.id,
      beneficiaryAgentId: claim.run.workspaceAgentId,
    },
  });
  return allowed;
}

async function executeClaimedJarvisConsolidation(
  scope: Scope,
  tenantId: string,
  userId: string,
  claim: AgentTaskClaim,
) {
  const taskId = claim.run.taskId;
  const agentId = claim.run.workspaceAgentId;
  if (!taskId || !agentId || claim.agentId !== "jarvis" || !claim.consolidation) {
    throw new TenantAccessError();
  }
  try {
    const ready = await withTenantContext(userId, tenantId, async (tx, actor) => {
      await lockMission(tx, actor, scope, "manage");
      if (!await lockExecutionAuthorization(tx, actor, scope, claim)) return false;
      const contributions = await getJarvisContributionsInTransaction(tx, actor, scope, taskId);
      if (!contributions.allowed || !contributions.value.completeness.canConsolidate ||
          !contributions.value.objective?.trim()) return false;
      const [marked] = await tx.update(agentRuns).set({
        output: { phase: "jarvis-consolidation-dispatched" },
      }).where(and(
        eq(agentRuns.tenantId, tenantId), eq(agentRuns.workspaceId, scope.workspaceId),
        eq(agentRuns.missionId, scope.missionId), eq(agentRuns.id, claim.run.id),
        eq(agentRuns.status, "running"),
      )).returning({ id: agentRuns.id });
      if (!marked) throw new MissionConflictError("L’exécution de consolidation a changé.");
      return true;
    });
    if (!ready) throw new TenantAccessError();

    const result = await withTenantContext(userId, tenantId, async (tx, actor) => {
      await lockMission(tx, actor, scope, "manage");
      if (!await lockExecutionAuthorization(tx, actor, scope, claim)) return { kind: "denied" as const };
      const consolidation = await withAgentExecutionIdentity(tx, actor, scope, claim.run.id, async (capability) => {
        return consolidateJarvisMissionInTransaction(
          tx, actor, scope, taskId, `worker:${claim.run.id}`, claim.run.id, capability,
        );
      });
      if (consolidation.kind !== "prepared") return consolidation;
      const content = requiredText(JSON.stringify(consolidation.consolidation.result), "Le rapport", 50000);
      const [deliverable] = await tx.insert(missionDeliverables).values({
        tenantId, workspaceId: scope.workspaceId, missionId: scope.missionId,
        taskId, title: "Consolidation Jarvis", required: true, status: "submitted",
      }).returning();
      const [version] = await tx.insert(missionDeliverableVersions).values({
        tenantId, workspaceId: scope.workspaceId, missionId: scope.missionId,
        deliverableId: deliverable.id, version: 1, content, submittedByAgentRunId: claim.run.id,
      }).returning();
      const now = new Date();
      const [run] = await tx.update(agentRuns).set({
        status: "succeeded", output: { consolidationId: consolidation.consolidation.id, deliverableId: deliverable.id },
        model: OPENAI_MODEL, completedAt: now, leaseExpiresAt: null, retryable: false, lastError: null,
      }).where(and(
        eq(agentRuns.tenantId, tenantId), eq(agentRuns.workspaceId, scope.workspaceId),
        eq(agentRuns.missionId, scope.missionId), eq(agentRuns.id, claim.run.id),
        eq(agentRuns.status, "running"), gt(agentRuns.leaseExpiresAt, now),
      )).returning();
      if (!run) throw new MissionConflictError("Le lease de consolidation a expiré avant la persistance.");
      const [task] = await tx.update(missionTasks).set({ status: "succeeded", blockedReason: null, nextAttemptAt: null })
        .where(and(
          eq(missionTasks.tenantId, tenantId), eq(missionTasks.workspaceId, scope.workspaceId),
          eq(missionTasks.missionId, scope.missionId), eq(missionTasks.id, taskId),
          eq(missionTasks.status, "running"), eq(missionTasks.assignedAgentId, agentId),
        )).returning({ id: missionTasks.id });
      if (!task) throw new MissionConflictError("La tâche de consolidation a changé.");
      await record(tx, actor, scope, "agent_run_succeeded", {
        taskId, runId: run.id, agentId: "jarvis", consolidationId: consolidation.consolidation.id,
        deliverableId: deliverable.id, versionId: version.id,
      });
      return { kind: "succeeded" as const, run };
    });
    if (result.kind === "error") throw result.error;
    if (result.kind !== "succeeded") throw new TenantAccessError();
    return { run: result.run, idempotentReplay: false, output: null, deliverables: [] };
  } catch (error) {
    try {
      await withTenantContext(userId, tenantId, (tx, actor) =>
        failAgentTaskRunInTransaction(tx, actor, scope, claim.run.id,
          error instanceof OpenAIServiceError ? `openai-${error.status}`
            : error instanceof Error ? error.name.slice(0, 80) : "unknown-error",
          new Date(), false));
    } catch (persistenceError) {
      throw new AggregateError([error, persistenceError], "La consolidation et l’enregistrement de son échec ont échoué.");
    }
    throw error;
  }
}

async function executeClaimedAgentTask(
  scope: Scope,
  tenantId: string,
  userId: string,
  claim: AgentTaskClaim,
) {
  if (claim.consolidation) {
    return executeClaimedJarvisConsolidation(scope, tenantId, userId, claim);
  }
  if (claim.idempotentReplay) {
    const output = claim.run.status === "succeeded" && claim.run.output !== null
      ? parseAgentTaskOutput(claim.run.output)
      : null;
    return {
      run: claim.run,
      idempotentReplay: true,
      output,
      deliverables: [],
    };
  }
  if (!claim.context) {
    throw new Error("Le contexte de l’exécution n’a pas été construit.");
  }
  const executionContext = claim.context;

  let output: AgentTaskOutput;
  try {
    const marked = await withTenantContext(userId, tenantId, async (tx, actor) => {
      const mission = await lockMission(tx, actor, scope, "manage");
      if (mission.lifecycle !== "in_progress" ||
          !await lockExecutionAuthorization(tx, actor, scope, claim)) return false;
      const now = new Date();
      const [run] = await tx.update(agentRuns).set({
        output: { phase: "agent-task-dispatched" },
      }).where(and(
        eq(agentRuns.tenantId, tenantId), eq(agentRuns.workspaceId, scope.workspaceId),
        eq(agentRuns.missionId, scope.missionId), eq(agentRuns.id, claim.run.id),
        eq(agentRuns.status, "running"), isNull(agentRuns.output),
        gt(agentRuns.leaseExpiresAt, now),
      )).returning({ id: agentRuns.id });
      if (!run) throw new MissionConflictError("L’exécution ne peut pas être marquée avant transmission.");
      await record(tx, actor, scope, "agent_run_dispatch_prepared", {
        taskId: claim.run.taskId, runId: run.id, attempt: claim.run.attempt,
      });
      return true;
    });
    if (!marked) throw new TenantAccessError();
    if (executionContext.dependencies.length) {
      const checked = await withTenantContext(userId, tenantId, async (tx, actor) => {
        const mission = await lockMission(tx, actor, scope, "manage");
        if (mission.lifecycle !== "in_progress") return { kind: "denied" as const };
        const authorization = await authorizeAgentTaskInTransaction(tx, actor, scope, claim.run.taskId!);
        if (!authorization.allowed) return { kind: "denied" as const };
        if (!await lockExecutionAuthorization(tx, actor, scope, claim, true)) return { kind: "denied" as const };
        const [current] = await tx.select({
          taskDescription: missionTasks.description,
          assignedAgentId: missionTasks.assignedAgentId,
          runStatus: agentRuns.status,
          leaseExpiresAt: agentRuns.leaseExpiresAt,
        }).from(agentRuns).innerJoin(missionTasks, and(
          eq(missionTasks.tenantId, agentRuns.tenantId),
          eq(missionTasks.workspaceId, agentRuns.workspaceId),
          eq(missionTasks.missionId, agentRuns.missionId),
          eq(missionTasks.id, agentRuns.taskId),
        )).where(and(
          eq(agentRuns.tenantId, tenantId),
          eq(agentRuns.workspaceId, scope.workspaceId),
          eq(agentRuns.missionId, scope.missionId),
          eq(agentRuns.id, claim.run.id),
        )).for("update");
        if (!current || current.assignedAgentId !== authorization.value.agentId ||
          current.assignedAgentId !== claim.run.workspaceAgentId || current.runStatus !== "running" ||
          !current.leaseExpiresAt || current.leaseExpiresAt <= new Date()) {
          return { kind: "denied" as const };
        }
        const dependencies = await authorizedTaskDependencies(
          tx, actor, scope, claim.run.taskId!, current.assignedAgentId, claim.agentId,
        );
        if (!dependencies.allowed || dependencies.value.length === 0) return { kind: "denied" as const };
        const context: AgentTaskContext = {
          missionObjective: requiredText(mission.objective ?? "Objectif de mission non renseigné.", "L’objectif de mission"),
          taskDescription: requiredText(current.taskDescription, "La sous-tâche"),
          expectedResult: requiredText(current.taskDescription, "Le résultat attendu"),
          constraints: [],
          dependencies: dependencies.value,
        };
        try {
          const output = await withAgentExecutionIdentity(tx, actor, scope, claim.run.id, async (capability) => {
            const identity = await consumeAgentExecutionIdentity(tx, capability, claim.run.id);
            if (identity.agentProfile !== claim.agentId || identity.agentId !== claim.run.workspaceAgentId ||
                identity.taskId !== claim.run.taskId) throw new TenantAccessError();
            return runSpecializedAgentTask(identity.agentProfile, context);
          });
          return { kind: "output" as const, output };
        } catch (error) {
          return { kind: "error" as const, error };
        }
      });
      if (checked.kind === "denied") throw new TenantAccessError();
      if (checked.kind === "error") throw checked.error;
      output = checked.output;
    } else {
      const checked = await withTenantContext(userId, tenantId, async (tx, actor) => {
        const mission = await lockMission(tx, actor, scope, "manage");
        if (mission.lifecycle !== "in_progress") return { kind: "denied" as const };
        if (!await lockExecutionAuthorization(tx, actor, scope, claim, true)) return { kind: "denied" as const };
        try {
          const output = await withAgentExecutionIdentity(tx, actor, scope, claim.run.id, async (capability) => {
            const identity = await consumeAgentExecutionIdentity(tx, capability, claim.run.id);
            if (identity.agentProfile !== claim.agentId || identity.agentId !== claim.run.workspaceAgentId ||
                identity.taskId !== claim.run.taskId) throw new TenantAccessError();
            return runSpecializedAgentTask(identity.agentProfile, executionContext);
          });
          return { kind: "output" as const, output };
        } catch (error) {
          return { kind: "error" as const, error };
        }
      });
      if (checked.kind === "denied") throw new TenantAccessError();
      if (checked.kind === "error") throw checked.error;
      output = checked.output;
    }
  } catch (error) {
    try {
      await withTenantContext(userId, tenantId, (tx, actor) =>
        failAgentTaskRunInTransaction(
          tx,
          actor,
          scope,
          claim.run.id,
          error instanceof OpenAIServiceError
            ? `openai-${error.status}`
            : error instanceof Error
              ? error.name.slice(0, 80)
              : "unknown-error",
          new Date(),
          isRetryableAgentTaskError(error),
        ),
      );
    } catch (persistenceError) {
      throw new AggregateError(
        [error, persistenceError],
        "Agent execution failed and its failure status could not be persisted.",
      );
    }
    throw error;
  }

  let persisted: Awaited<ReturnType<typeof persistAgentTaskResultInTransaction>>;
  try {
    persisted = await withTenantContext(userId, tenantId, (tx, actor) =>
      persistAgentTaskResultInTransaction(
        tx,
        actor,
        scope,
        claim.run.id,
        output,
      ),
    );
  } catch (error) {
    try {
      await withTenantContext(userId, tenantId, (tx, actor) =>
        failAgentTaskRunInTransaction(
          tx,
          actor,
          scope,
          claim.run.id,
          "result-persistence-error",
        ),
      );
    } catch (persistenceError) {
      throw new AggregateError(
        [error, persistenceError],
        "Agent output persistence failed and the run failure status could not be persisted.",
      );
    }
    throw error;
  }
  if (persisted.expired) {
    throw new MissionConflictError("Le lease a expiré avant la persistance du résultat.");
  }
  return {
    run: persisted.run,
    idempotentReplay: false,
    output,
    deliverables: persisted.deliverables,
  };
}

export async function prepareReconciledAgentTaskInTransaction(
  tx: TenantTransaction, actor: TenantMembershipContext, scope: Scope,
  input: { previousRunId: string; decisionId: string },
  enableJarvisConsolidation = false,
) {
  requireOwner(actor);
  const mission = await lockMission(tx, actor, scope, "manage");
  if (mission.lifecycle !== "in_progress") throw new MissionConflictError("La mission doit être en cours.");
  await requireRunResumeAuthorizationInTransaction(tx, actor, scope, input.previousRunId, input.decisionId);
  const [previous] = await tx.select().from(agentRuns).where(and(
    eq(agentRuns.tenantId, actor.tenantId), eq(agentRuns.workspaceId, scope.workspaceId),
    eq(agentRuns.missionId, scope.missionId), eq(agentRuns.id, input.previousRunId),
  )).for("update");
  if (!previous?.taskId || previous.status !== "failed") throw new MissionConflictError("Exécution précédente non admissible.");
  const [latest] = await tx.select({ id: agentRuns.id }).from(agentRuns).where(and(
    eq(agentRuns.tenantId, actor.tenantId), eq(agentRuns.workspaceId, scope.workspaceId),
    eq(agentRuns.missionId, scope.missionId), eq(agentRuns.taskId, previous.taskId),
  )).orderBy(desc(agentRuns.attempt), desc(agentRuns.createdAt)).limit(1);
  if (latest?.id !== previous.id) throw new MissionConflictError("Une tentative plus récente existe déjà.");
  const [task] = await tx.select().from(missionTasks).where(and(
    eq(missionTasks.tenantId, actor.tenantId), eq(missionTasks.workspaceId, scope.workspaceId),
    eq(missionTasks.missionId, scope.missionId), eq(missionTasks.id, previous.taskId),
  )).for("update");
  if (!task || task.status !== "blocked" || task.assignedAgentId !== previous.workspaceAgentId) {
    throw new MissionConflictError("La sous-tâche bloquée ou son affectation a changé.");
  }
  const authorization = await authorizeAgentTaskInTransaction(tx, actor, scope, task.id);
  if (!authorization.allowed) throw new TenantAccessError();
  const [agent] = await tx.select({ profileKey: workspaceAgents.profileKey }).from(workspaceAgents).where(and(
    eq(workspaceAgents.tenantId, actor.tenantId), eq(workspaceAgents.workspaceId, scope.workspaceId),
    eq(workspaceAgents.id, authorization.value.agentId),
  ));
  if (!agent || !isAgentId(agent.profileKey)) throw new TenantAccessError();
  const [dependency] = await tx.select({ id: missionTaskDependencies.taskId }).from(missionTaskDependencies).where(and(
    eq(missionTaskDependencies.tenantId, actor.tenantId), eq(missionTaskDependencies.workspaceId, scope.workspaceId),
    eq(missionTaskDependencies.missionId, scope.missionId), eq(missionTaskDependencies.taskId, task.id),
  )).limit(1);
  const jarvisConsolidation = agent.profileKey === "jarvis" && !!dependency;
  if (jarvisConsolidation) {
    if (!enableJarvisConsolidation) throw new MissionConflictError("La consolidation Jarvis n’est pas activée.");
    const contributions = await getJarvisContributionsInTransaction(tx, actor, scope, task.id);
    if (!contributions.allowed || !contributions.value.completeness.canConsolidate ||
        !contributions.value.objective?.trim()) throw new TenantAccessError();
  }
  await tx.update(missionTasks).set({ status: "pending", blockedReason: null, nextAttemptAt: null }).where(and(
    eq(missionTasks.tenantId, actor.tenantId), eq(missionTasks.workspaceId, scope.workspaceId),
    eq(missionTasks.missionId, scope.missionId), eq(missionTasks.id, task.id),
  ));
  const key = `reconciliation:${input.decisionId}`;
  const claim = jarvisConsolidation
    ? { ...await claimAssignedTaskCore(tx, actor, scope, task.id, "jarvis", key, {
        previousRunId: previous.id, decisionId: input.decisionId,
      }), accessDenied: false as const, agentId: "jarvis" as const, context: null, consolidation: true as const }
    : await claimAssignedTaskWithContext(tx, actor, scope, task.id, key, {
        previousRunId: previous.id, decisionId: input.decisionId,
      });
  if (claim.accessDenied || claim.idempotentReplay) throw new MissionConflictError("La reprise n’a pas pu être réclamée.");
  await record(tx, actor, scope, "agent_run_reconciliation_attempt_created", {
    taskId: task.id, previousRunId: previous.id, runId: claim.run.id, decisionId: input.decisionId,
  });
  return claim;
}

export async function resumeReconciledAgentTask(
  scope: Scope, input: { previousRunId: string; decisionId: string },
) {
  const { result, tenantId, user } = await withActiveTenant((tx, actor) =>
    prepareReconciledAgentTaskInTransaction(tx, actor, scope, input,
      process.env.AGENT_WORKER_JARVIS_CONSOLIDATION === "true"));
  return executeClaimedAgentTask(scope, tenantId, user.id, result);
}

export async function executeAssignedAgentTask(
  scope: Scope,
  taskId: string,
  idempotencyKey: string,
  options?: { specialistsOnly: boolean },
) {
  const claimContext = await withActiveTenant(async (tx, actor) => {
    const authorization = await authorizeAgentTaskInTransaction(tx, actor, scope, taskId);
    if (!authorization.allowed) return { allowed: false as const };
    const claim = await claimAssignedTaskWithContext(tx, actor, scope, taskId, idempotencyKey);
    if (!claim.accessDenied && options?.specialistsOnly && claim.agentId === "jarvis") {
      throw new MissionConflictError("L’exécution de Jarvis n’est pas disponible depuis cette interface.");
    }
    return { allowed: true as const, claim };
  });
  if (!claimContext.result.allowed || claimContext.result.claim.accessDenied) throw new TenantAccessError();
  return executeClaimedAgentTask(
    scope,
    claimContext.tenantId,
    claimContext.user.id,
    claimContext.result.claim,
  );
}

export async function runAgentTaskWorkerBatch(config: AgentWorkerConfig) {
  if (
    !Number.isInteger(config.maxTasks) ||
    config.maxTasks < 1 ||
    config.maxTasks > MAX_AGENT_WORKER_BATCH_SIZE
  ) {
    throw new TypeError("La taille du lot worker est invalide.");
  }
  requireWorkerHumanRequest();
  const tenantId = config.tenantId;
  const userId = config.userId;
  const recoveryCount = await withTenantContext(userId, tenantId, async (tx, actor) => {
    requireOwner(actor);
    const expiredRuns = await tx.select({
      workspaceId: agentRuns.workspaceId,
      missionId: agentRuns.missionId,
    }).from(agentRuns).innerJoin(
      missions,
      and(
        eq(missions.tenantId, agentRuns.tenantId),
        eq(missions.workspaceId, agentRuns.workspaceId),
        eq(missions.id, agentRuns.missionId),
      ),
    ).where(and(
      eq(agentRuns.tenantId, tenantId),
      eq(agentRuns.status, "running"),
      lte(agentRuns.leaseExpiresAt, new Date()),
      eq(missions.lifecycle, "in_progress"),
    ));
    const scopes = new Map(
      expiredRuns.map((scope) => [
        `${scope.workspaceId}:${scope.missionId}`,
        scope,
      ]),
    );
    let recoveredCount = 0;
    for (const scope of scopes.values()) {
      recoveredCount += (
        await recoverExpiredAgentRunsInTransaction(tx, actor, scope)
      ).length;
    }
    return recoveredCount;
  });

  const processed: Array<{
    taskId: string;
    runId: string;
    status: "succeeded" | "failed";
    retryAt: string | null;
    errorCode?: string;
  }> = [];
  for (let index = 0; index < config.maxTasks; index += 1) {
    const claim = await withTenantContext(userId, tenantId, async (tx, actor) => {
      requireOwner(actor);
      return claimNextWorkerTaskInTransaction(tx, actor, config.enableJarvisConsolidation === true);
    });
    if (!claim || claim.idempotentReplay) break;

    const scope = {
      workspaceId: claim.run.workspaceId,
      missionId: claim.run.missionId,
    };
    try {
      const result = await executeClaimedAgentTask(
        scope,
        tenantId,
        userId,
        claim,
      );
      processed.push({
        taskId: claim.run.taskId!,
        runId: claim.run.id,
        status: result.run.status === "succeeded" ? "succeeded" : "failed",
        retryAt: null,
      });
    } catch (error) {
      if (error instanceof AggregateError) throw error;
      const retryState = await withTenantContext(userId, tenantId, async (tx) => {
        const [task] = await tx.select({
          nextAttemptAt: missionTasks.nextAttemptAt,
        }).from(missionTasks).where(and(
          eq(missionTasks.tenantId, tenantId),
          eq(missionTasks.workspaceId, scope.workspaceId),
          eq(missionTasks.missionId, scope.missionId),
          eq(missionTasks.id, claim.run.taskId!),
        ));
        return task?.nextAttemptAt ?? null;
      });
      processed.push({
        taskId: claim.run.taskId!,
        runId: claim.run.id,
        status: "failed",
        retryAt: retryState?.toISOString() ?? null,
        errorCode: error instanceof OpenAIServiceError
          ? `openai-${error.status}`
          : error instanceof Error
            ? error.name.slice(0, 80)
            : "unknown-error",
      });
    }
  }
  const dependencyCounts = await withTenantContext(userId, tenantId, async (tx, actor) => {
    requireOwner(actor);
    const dependentTasks = alias(missionTasks, "worker_dependent_tasks");
    const prerequisiteTasks = alias(missionTasks, "worker_prerequisite_tasks");
    const dependencyRows = await tx.select({
      taskId: dependentTasks.id,
      dependencyStatus: prerequisiteTasks.status,
    }).from(missionTaskDependencies).innerJoin(
      dependentTasks,
      and(
        eq(dependentTasks.tenantId, missionTaskDependencies.tenantId),
        eq(dependentTasks.workspaceId, missionTaskDependencies.workspaceId),
        eq(dependentTasks.missionId, missionTaskDependencies.missionId),
        eq(dependentTasks.id, missionTaskDependencies.taskId),
      ),
    ).innerJoin(
      prerequisiteTasks,
      and(
        eq(prerequisiteTasks.tenantId, missionTaskDependencies.tenantId),
        eq(prerequisiteTasks.workspaceId, missionTaskDependencies.workspaceId),
        eq(prerequisiteTasks.missionId, missionTaskDependencies.missionId),
        eq(prerequisiteTasks.id, missionTaskDependencies.dependsOnTaskId),
      ),
    ).innerJoin(
      missions,
      and(
        eq(missions.tenantId, dependentTasks.tenantId),
        eq(missions.workspaceId, dependentTasks.workspaceId),
        eq(missions.id, dependentTasks.missionId),
      ),
    ).where(and(
      eq(missionTaskDependencies.tenantId, tenantId),
      eq(missions.lifecycle, "in_progress"),
      inArray(dependentTasks.status, ["pending", "failed"]),
    ));
    const statusesByTask = new Map<string, (typeof dependencyRows)[number]["dependencyStatus"][]>();
    for (const dependency of dependencyRows) {
      const statuses = statusesByTask.get(dependency.taskId) ?? [];
      statuses.push(dependency.dependencyStatus);
      statusesByTask.set(dependency.taskId, statuses);
    }
    let waitingForDependencies = 0;
    let blockedByDependencies = 0;
    let withSatisfiedDependencies = 0;
    for (const statuses of statusesByTask.values()) {
      if (statuses.some((status) =>
        status === "failed" || status === "blocked" || status === "cancelled"
      )) {
        blockedByDependencies += 1;
      } else if (statuses.some((status) => status !== "succeeded")) {
        waitingForDependencies += 1;
      } else {
        withSatisfiedDependencies += 1;
      }
    }
    return { waitingForDependencies, blockedByDependencies, withSatisfiedDependencies };
  });
  return { recovered: recoveryCount, processed, ...dependencyCounts };
}

export async function transitionMission(scope: Scope, to: MissionLifecycle) {
  return withActiveTenant(async (tx, actor) => {
    const mission = await lockMission(tx, actor, scope, "manage");
    if (!mission.lifecycle) throw new TenantAccessError();
    if (to === "assigned") {
      const [task] = await tx.select({ id: missionTasks.id }).from(missionTasks).where(and(
        eq(missionTasks.tenantId, actor.tenantId),
        eq(missionTasks.workspaceId, scope.workspaceId),
        eq(missionTasks.missionId, scope.missionId),
      )).limit(1);
      if (!task) throw new MissionConflictError("Une tâche attribuée est requise.");
    }
    await setLifecycle(tx, actor, scope, mission.lifecycle, to);
  });
}

export async function updateMissionSchedule(scope: Scope, input: { dueAt: Date | null; priority: Priority }) {
  if (!["normal", "high", "urgent"].includes(input.priority)) {
    throw new TypeError("Priorité invalide.");
  }
  if (input.dueAt && !Number.isFinite(input.dueAt.getTime())) {
    throw new TypeError("Échéance invalide.");
  }
  return withActiveTenant(async (tx, actor) => {
    const mission = await lockMission(tx, actor, scope, "manage");
    if (mission.lifecycle === "delivered" || mission.lifecycle === "archived") {
      throw new MissionConflictError("Cette mission ne peut plus être modifiée.");
    }
    await tx.update(missions).set({ dueAt: input.dueAt, priority: input.priority }).where(filterScope(actor, scope));
    await record(tx, actor, scope, "schedule_changed", {
      previousDueAt: mission.dueAt?.toISOString() ?? null,
      dueAt: input.dueAt?.toISOString() ?? null,
      previousPriority: mission.priority,
      priority: input.priority,
    });
  });
}

export async function setTaskBlock(scope: Scope, taskId: string, reason: string | null) {
  const blockedReason = reason === null ? null : requiredText(reason, "Le blocage");
  return withActiveTenant(async (tx, actor) => {
    const mission = await lockMission(tx, actor, scope, "manage");
    if (mission.lifecycle === "delivered" || mission.lifecycle === "archived") {
      throw new MissionConflictError("Cette mission ne peut plus être modifiée.");
    }
    const [task] = await tx.update(missionTasks).set({ blockedReason }).where(and(
      eq(missionTasks.tenantId, actor.tenantId),
      eq(missionTasks.workspaceId, scope.workspaceId),
      eq(missionTasks.missionId, scope.missionId),
      eq(missionTasks.id, taskId),
    )).returning();
    if (!task) throw new MissionConflictError("Cette sous-tâche n'existe pas.");
    await record(tx, actor, scope, blockedReason ? "task_blocked" : "task_unblocked", {
      taskId, reason: blockedReason,
    });
  });
}

export async function createDeliverable(scope: Scope, input: { title: string; taskId?: string; required: boolean }) {
  const title = requiredText(input.title, "Le titre", 200);
  return withActiveTenant(async (tx, actor) => {
    const mission = await lockMission(tx, actor, scope, "manage");
    if (mission.lifecycle !== "draft" && mission.lifecycle !== "assigned" && mission.lifecycle !== "in_progress") {
      throw new MissionConflictError("Impossible d'ajouter un livrable à cet état.");
    }
    const [deliverable] = await tx.insert(missionDeliverables).values({
      tenantId: actor.tenantId,
      workspaceId: scope.workspaceId,
      missionId: scope.missionId,
      title,
      taskId: input.taskId,
      required: input.required,
    }).returning();
    await record(tx, actor, scope, "deliverable_created", { deliverableId: deliverable.id, title, required: input.required });
    return deliverable;
  });
}

export async function submitDeliverable(scope: Scope, deliverableId: string, content: string) {
  const body = requiredText(content, "Le livrable", 50000);
  return withActiveTenant(async (tx, actor) => {
    const mission = await lockMission(tx, actor, scope, "manage");
    if (mission.lifecycle !== "in_progress") throw new MissionConflictError("La mission doit être en cours.");
    const filter = and(
      eq(missionDeliverables.tenantId, actor.tenantId),
      eq(missionDeliverables.workspaceId, scope.workspaceId),
      eq(missionDeliverables.missionId, scope.missionId),
      eq(missionDeliverables.id, deliverableId),
    );
    const [deliverable] = await tx.select().from(missionDeliverables).where(filter);
    if (!deliverable || !["draft", "rejected", "correction_requested"].includes(deliverable.status)) {
      throw new MissionConflictError("Le livrable ne peut pas être soumis.");
    }
    const [latest] = await tx.select({ version: sql<number>`coalesce(max(${missionDeliverableVersions.version}), 0)` })
      .from(missionDeliverableVersions).where(and(
        eq(missionDeliverableVersions.tenantId, actor.tenantId),
        eq(missionDeliverableVersions.workspaceId, scope.workspaceId),
        eq(missionDeliverableVersions.missionId, scope.missionId),
        eq(missionDeliverableVersions.deliverableId, deliverableId),
      ));
    const [version] = await tx.insert(missionDeliverableVersions).values({
      tenantId: actor.tenantId,
      workspaceId: scope.workspaceId,
      missionId: scope.missionId,
      deliverableId,
      version: Number(latest.version) + 1,
      content: body,
      submittedByUserId: actor.userId,
    }).returning();
    await tx.update(missionDeliverables).set({ status: "submitted" }).where(filter);
    await record(tx, actor, scope, "deliverable_submitted", { deliverableId, version: version.version });
    return version;
  });
}

export async function reviewDeliverable(
  scope: Scope,
  deliverableId: string,
  decision: "accepted" | "rejected" | "correction_requested",
  comment: string,
  expectedVersionId?: string,
) {
  const note = requiredText(comment, "La remarque");
  const response = await withActiveTenant(async (tx, actor) => {
    const deny = async (versionId?: string) => {
      await tx.insert(auditEvents).values({
        tenantId: actor.tenantId, actorUserId: actor.userId,
        action: "human_version_review_denied", subjectType: "mission", subjectId: scope.missionId,
        metadata: { workspaceId: scope.workspaceId, deliverableId, ...(versionId ? { versionId } : {}) },
      });
      return { allowed: false as const };
    };
    let mission;
    try {
      mission = await lockMission(tx, actor, scope, "validate");
    } catch (error) {
      if (!(error instanceof TenantAccessError)) throw error;
      return deny();
    }
    if (mission.lifecycle !== "in_review") throw new MissionConflictError("La mission n'est pas en validation.");
    const filter = and(
      eq(missionDeliverables.tenantId, actor.tenantId),
      eq(missionDeliverables.workspaceId, scope.workspaceId),
      eq(missionDeliverables.missionId, scope.missionId),
      eq(missionDeliverables.id, deliverableId),
    );
    const [deliverable] = await tx.select({ status: missionDeliverables.status }).from(missionDeliverables).where(filter);
    if (!deliverable || deliverable.status !== "submitted") throw new MissionConflictError("Aucun livrable soumis à valider.");
    const [version] = await tx.select({
      id: missionDeliverableVersions.id,
      version: missionDeliverableVersions.version,
      submittedByUserId: missionDeliverableVersions.submittedByUserId,
    }).from(missionDeliverableVersions).where(and(
      eq(missionDeliverableVersions.tenantId, actor.tenantId),
      eq(missionDeliverableVersions.workspaceId, scope.workspaceId),
      eq(missionDeliverableVersions.missionId, scope.missionId),
      eq(missionDeliverableVersions.deliverableId, deliverableId),
    )).orderBy(sql`${missionDeliverableVersions.version} desc`).limit(1);
    if (!version) throw new MissionConflictError("La version soumise est introuvable.");
    if (expectedVersionId && version.id !== expectedVersionId) {
      throw new MissionConflictError("La version a changé. Actualisez le livrable avant de décider.");
    }
    if (
      version.submittedByUserId &&
      !canReviewVersion(actor.userId, version.submittedByUserId)
    ) {
      return deny(version.id);
    }
    if (!canViewMissionVersion(actor.role,
      actor.role !== "owner" && (await authorizedHumanVersionShares(tx, actor, scope, version.id)).some((share) => share.id === version.id))) {
      return deny(version.id);
    }
    await tx.update(missionDeliverables).set({ status: decision }).where(filter);
    await record(tx, actor, scope, "deliverable_reviewed", {
      deliverableId, version: version.version, decision, comment: note,
    });
    if (decision !== "accepted") {
      await setLifecycle(tx, actor, scope, "in_review", "in_progress");
    }
    return { allowed: true as const };
  });
  if (!response.result.allowed) throw new TenantAccessError();
  return response;
}

export async function getMissionDeliverables(scope: Scope) {
  const { result } = await withActiveTenant(async (tx, actor) => {
    const mission = await lockMission(tx, actor, scope, "read");
    const shared = actor.role === "owner" ? [] : await authorizedHumanVersionShares(tx, actor, scope);
    const [share] = actor.role === "owner" ? [] : await tx.select({ canValidate: missionShares.canValidate })
      .from(missionShares).where(and(
        eq(missionShares.tenantId, actor.tenantId), eq(missionShares.workspaceId, scope.workspaceId),
        eq(missionShares.missionId, scope.missionId), eq(missionShares.userId, actor.userId),
      ));
    const items = await tx.select().from(missionDeliverables).where(and(
      eq(missionDeliverables.tenantId, actor.tenantId), eq(missionDeliverables.workspaceId, scope.workspaceId),
      eq(missionDeliverables.missionId, scope.missionId),
    )).orderBy(asc(missionDeliverables.createdAt), asc(missionDeliverables.id));
    const allVersions = await tx.select({
      id: missionDeliverableVersions.id, deliverableId: missionDeliverableVersions.deliverableId,
      version: missionDeliverableVersions.version, content: missionDeliverableVersions.content,
      createdAt: missionDeliverableVersions.createdAt, submittedByUserId: missionDeliverableVersions.submittedByUserId,
      submittedByAgentRunId: missionDeliverableVersions.submittedByAgentRunId,
      agentName: workspaceAgents.name,
      agentProfileKey: workspaceAgents.profileKey,
    }).from(missionDeliverableVersions)
      .leftJoin(agentRuns, and(
        eq(agentRuns.id, missionDeliverableVersions.submittedByAgentRunId),
        eq(agentRuns.tenantId, actor.tenantId), eq(agentRuns.workspaceId, scope.workspaceId),
        eq(agentRuns.missionId, scope.missionId),
      )).leftJoin(workspaceAgents, and(
        eq(workspaceAgents.id, agentRuns.workspaceAgentId),
        eq(workspaceAgents.tenantId, actor.tenantId), eq(workspaceAgents.workspaceId, scope.workspaceId),
      )).where(and(
        eq(missionDeliverableVersions.tenantId, actor.tenantId),
        eq(missionDeliverableVersions.workspaceId, scope.workspaceId),
        eq(missionDeliverableVersions.missionId, scope.missionId),
      )).orderBy(asc(missionDeliverableVersions.version));
    const visible = actor.role === "owner" ? allVersions : allVersions.filter((version) =>
      shared.some((item) => item.id === version.id));
    if (actor.role === "owner" && visible.length) {
      await tx.insert(auditEvents).values(visible.map((version) => ({
        tenantId: actor.tenantId, actorUserId: actor.userId, action: "human_version_read_allowed",
        subjectType: "mission", subjectId: scope.missionId,
        metadata: { workspaceId: scope.workspaceId, versionId: version.id, runId: version.submittedByAgentRunId },
      })));
    }
    const events = await tx.select({
      id: missionEvents.id, actorUserId: missionEvents.actorUserId,
      details: missionEvents.details, createdAt: missionEvents.createdAt,
    }).from(missionEvents).where(and(
      eq(missionEvents.tenantId, actor.tenantId), eq(missionEvents.workspaceId, scope.workspaceId),
      eq(missionEvents.missionId, scope.missionId), eq(missionEvents.action, "deliverable_reviewed"),
    )).orderBy(asc(missionEvents.createdAt), asc(missionEvents.id));
    return {
      deliverables: items.map((item) => {
        const versions = visible.filter((version) => version.deliverableId === item.id);
        const latest = allVersions.filter((version) => version.deliverableId === item.id).at(-1);
        const latestVisible = latest && versions.some((version) => version.id === latest.id);
        return {
          id: item.id, title: actor.role === "owner" ? item.title : shared.find((version) => version.deliverableId === item.id)?.title ?? "Livrable masqué",
          status: item.status, createdAt: item.createdAt, required: item.required,
          versions: versions.map(({ agentProfileKey, ...version }) => ({
            ...version,
            agentName: agentProfileKey && isAgentId(agentProfileKey)
              ? AGENT_PROFILES[agentProfileKey].firstName
              : version.agentName,
            isLatest: version.id === latest?.id,
          })),
          canReview: Boolean(latest && latestVisible && mission.lifecycle === "in_review" &&
            item.status === "submitted" && (actor.role === "owner" || share?.canValidate) &&
            (!latest.submittedByUserId || canReviewVersion(actor.userId, latest.submittedByUserId))),
          decisions: events.flatMap((event) => {
            const details = event.details;
            if (!details || typeof details !== "object" || !("deliverableId" in details) ||
              details.deliverableId !== item.id || !("version" in details) ||
              typeof details.version !== "number" || !("decision" in details) ||
              typeof details.decision !== "string" || !("comment" in details) ||
              typeof details.comment !== "string" ||
              !versions.some((version) => version.version === details.version)) return [];
            return [{
              id: event.id, actorUserId: event.actorUserId, createdAt: event.createdAt,
              details: { version: details.version, decision: details.decision, comment: details.comment },
            }];
          }),
        };
      }),
    };
  });
  return result;
}

export async function getMission(scope: Scope) {
  const { result } = await withActiveTenant(async (tx, actor) => {
    const mission = await lockMission(tx, actor, scope, "read");
    const sharedVersions = actor.role === "owner" ? [] : await authorizedHumanVersionShares(tx, actor, scope);
    const events = await tx.select().from(missionEvents).where(and(
      eq(missionEvents.tenantId, actor.tenantId),
      eq(missionEvents.workspaceId, scope.workspaceId),
      eq(missionEvents.missionId, scope.missionId),
      actor.role === "owner" ? undefined : sql`${missionEvents.details}->>'deliverableId' is null`,
      actor.role === "owner" ? undefined : sql`${missionEvents.action} not in ('run_reconciliation_recorded', 'run_reconciliation_decision_v2', 'agent_run_reconciliation_attempt_created', 'operational_alert_changed')`,
    )).orderBy(asc(missionEvents.createdAt), asc(missionEvents.id));
    const tasks = await tx.select().from(missionTasks).where(and(
      eq(missionTasks.tenantId, actor.tenantId),
      eq(missionTasks.workspaceId, scope.workspaceId),
      eq(missionTasks.missionId, scope.missionId),
    ));
    const dependencies = await tx.select().from(missionTaskDependencies).where(and(
      eq(missionTaskDependencies.tenantId, actor.tenantId),
      eq(missionTaskDependencies.workspaceId, scope.workspaceId),
      eq(missionTaskDependencies.missionId, scope.missionId),
    ));
    const deliverables = await tx.select({
      id: missionDeliverables.id,
      tenantId: missionDeliverables.tenantId,
      workspaceId: missionDeliverables.workspaceId,
      missionId: missionDeliverables.missionId,
      taskId: missionDeliverables.taskId,
      title: actor.role === "owner" ? missionDeliverables.title : sql<string>`'Livrable masqué'`,
      required: missionDeliverables.required,
      status: missionDeliverables.status,
      createdAt: missionDeliverables.createdAt,
    }).from(missionDeliverables).where(and(
      eq(missionDeliverables.tenantId, actor.tenantId),
      eq(missionDeliverables.workspaceId, scope.workspaceId),
      eq(missionDeliverables.missionId, scope.missionId),
    ));
    const versions = await tx.select().from(missionDeliverableVersions).where(and(
      eq(missionDeliverableVersions.tenantId, actor.tenantId),
      eq(missionDeliverableVersions.workspaceId, scope.workspaceId),
      eq(missionDeliverableVersions.missionId, scope.missionId),
      actor.role === "owner" ? undefined : inArray(missionDeliverableVersions.id, sharedVersions.map(({ id }) => id)),
    ));
    if (actor.role === "owner" && versions.length) {
      await tx.insert(auditEvents).values(versions.map((version) => ({
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: "human_version_read_allowed",
        subjectType: "mission",
        subjectId: scope.missionId,
        metadata: { workspaceId: scope.workspaceId, versionId: version.id, runId: version.submittedByAgentRunId },
      })));
    }
    return {
      mission, tasks, dependencies,
      deliverables: deliverables.map((item) => ({
        ...item,
        title: sharedVersions.find((version) => version.deliverableId === item.id)?.title ?? item.title,
      })),
      versions,
      events,
    };
  });
  return result;
}

export async function getMissionSupervision(scope: Scope, now = new Date()) {
  const { result } = await withActiveTenant(async (tx, actor) => {
    const mission = await lockMission(tx, actor, scope, "read");
    const sharedVersions = actor.role === "owner" ? [] : await authorizedHumanVersionShares(tx, actor, scope);
    const tasks = await tx.select({
      id: missionTasks.id,
      description: missionTasks.description,
      status: missionTasks.status,
      dueAt: missionTasks.dueAt,
      blockedReason: missionTasks.blockedReason,
      nextAttemptAt: missionTasks.nextAttemptAt,
      agentProfileKey: workspaceAgents.profileKey,
      agentName: workspaceAgents.name,
      agentEnabled: workspaceAgents.enabled,
      assignedAgentId: missionTasks.assignedAgentId,
    }).from(missionTasks).leftJoin(
      workspaceAgents,
      and(
        eq(workspaceAgents.tenantId, missionTasks.tenantId),
        eq(workspaceAgents.workspaceId, missionTasks.workspaceId),
        eq(workspaceAgents.id, missionTasks.assignedAgentId),
      ),
    ).where(and(
      eq(missionTasks.tenantId, actor.tenantId),
      eq(missionTasks.workspaceId, scope.workspaceId),
      eq(missionTasks.missionId, scope.missionId),
    ));
    const dependencies = await tx.select({
      taskId: missionTaskDependencies.taskId,
      dependsOnTaskId: missionTaskDependencies.dependsOnTaskId,
    }).from(missionTaskDependencies).where(and(
      eq(missionTaskDependencies.tenantId, actor.tenantId),
      eq(missionTaskDependencies.workspaceId, scope.workspaceId),
      eq(missionTaskDependencies.missionId, scope.missionId),
    ));
    const capabilities = await tx.select({
      agentId: agentCapabilityGrants.beneficiaryAgentId,
      permission: agentCapabilityGrants.permission,
    }).from(agentCapabilityGrants).where(and(
      eq(agentCapabilityGrants.tenantId, actor.tenantId),
      eq(agentCapabilityGrants.workspaceId, scope.workspaceId),
      eq(agentCapabilityGrants.missionId, scope.missionId),
      inArray(agentCapabilityGrants.permission, [...REQUIRED_TASK_AGENT_PERMISSIONS]),
      isNull(agentCapabilityGrants.revokedAt),
    ));
    const runs = await tx.select({
      id: agentRuns.id,
      taskId: agentRuns.taskId,
      status: agentRuns.status,
      attempt: agentRuns.attempt,
      retryable: agentRuns.retryable,
      leaseExpiresAt: agentRuns.leaseExpiresAt,
      completedAt: agentRuns.completedAt,
      resultAvailable: sql<boolean>`${agentRuns.output} is not null`,
    }).from(agentRuns).where(and(
      eq(agentRuns.tenantId, actor.tenantId),
      eq(agentRuns.workspaceId, scope.workspaceId),
      eq(agentRuns.missionId, scope.missionId),
    ));
    const deliverables = await tx.select({
      id: missionDeliverables.id,
      title: actor.role === "owner" ? missionDeliverables.title : sql<string>`'Livrable masqué'`,
      required: missionDeliverables.required,
      status: missionDeliverables.status,
    }).from(missionDeliverables).where(and(
      eq(missionDeliverables.tenantId, actor.tenantId),
      eq(missionDeliverables.workspaceId, scope.workspaceId),
      eq(missionDeliverables.missionId, scope.missionId),
    ));

    return buildMissionSupervision({
      mission: {
        id: mission.id,
        request: mission.request,
        objective: mission.objective,
        lifecycle: mission.lifecycle,
        priority: mission.priority,
        dueAt: mission.dueAt,
      },
      tasks: tasks.map((task) => {
        const profileKey = task.agentProfileKey && isAgentId(task.agentProfileKey)
          ? task.agentProfileKey
          : null;
        const agentName = profileKey
          ? AGENT_PROFILES[profileKey].firstName
          : task.agentName;
        return {
          id: task.id,
          description: task.description,
          status: task.status,
          dueAt: task.dueAt,
          blockedReason: task.blockedReason,
          nextAttemptAt: task.nextAttemptAt,
          agent: task.agentProfileKey && agentName
            ? {
              profileKey: task.agentProfileKey,
              name: agentName,
              ...(actor.role === "owner" && task.assignedAgentId ? { id: task.assignedAgentId } : {}),
            }
            : null,
          agentAvailable: Boolean(
            task.agentProfileKey &&
            agentName &&
            task.agentEnabled &&
            profileKey,
          ),
          agentPermissionsAvailable: Boolean(task.assignedAgentId) &&
            REQUIRED_TASK_AGENT_PERMISSIONS.every((permission) =>
              capabilities.some((capability) =>
                capability.agentId === task.assignedAgentId && capability.permission === permission,
              ),
            ),
        };
      }),
      dependencies,
      runs,
      deliverables: deliverables.map((item) => ({
        ...item,
        title: sharedVersions.find((version) => version.deliverableId === item.id)?.title ?? item.title,
      })),
    }, now);
  });
  return result;
}

export async function listMissions(workspaceId: string) {
  const { result } = await withActiveTenant(async (tx, actor) => {
    const shared = tx.select({ missionId: missionShares.missionId }).from(missionShares)
      .where(and(
        eq(missionShares.tenantId, missions.tenantId),
        eq(missionShares.workspaceId, missions.workspaceId),
        eq(missionShares.missionId, missions.id),
        eq(missionShares.userId, actor.userId),
      ));
    return tx.select({
      ...getTableColumns(missions),
      result: canViewAllMissions(actor.role) ? missions.result : sql<unknown>`null`,
    }).from(missions).where(and(
      eq(missions.tenantId, actor.tenantId),
      eq(missions.workspaceId, workspaceId),
      isNotNull(missions.lifecycle),
      canViewAllMissions(actor.role) ? undefined : exists(shared),
    )).orderBy(asc(missions.createdAt), asc(missions.id));
  });
  return result;
}
