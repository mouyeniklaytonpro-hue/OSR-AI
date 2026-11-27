import "server-only";

import { and, asc, desc, eq, sql } from "drizzle-orm";
import { withActiveTenant } from "./auth-context.server";
import { hasAgentCapabilities, readAgentContributionInTransaction } from "./agent-permissions.server";
import { TenantAccessError, type TenantMembershipContext, type TenantTransaction } from "./db/database";
import {
  agentRuns,
  auditEvents,
  missionDeliverables,
  missionDeliverableVersions,
  missionTaskDependencies,
  missionTasks,
  workspaceAgents,
} from "./db/schema";
import { lockAuthorizedMission, type MissionScope } from "./mission-access.server";
import type { AgentPermission } from "./mission-permissions";

const REQUIRED_PERMISSIONS: readonly AgentPermission[] = [
  "read_mission", "read_contribution", "read_run", "read_deliverable",
  "read_version", "prepare_consolidation",
];

type ContributionStatus =
  | "available" | "missing" | "empty" | "invalid"
  | "blocked" | "failed" | "unauthorized" | "pending" | "running";

type ContributionRead = Awaited<ReturnType<typeof readAgentContributionInTransaction>>;
type AuthorizedContribution = Extract<ContributionRead, { allowed: true }>["value"];

export type JarvisContribution = {
  taskId: string;
  producer: { id: string; profileKey: string } | null;
  taskStatus: typeof missionTasks.$inferSelect.status;
  status: ContributionStatus;
  result?: {
    runId: string;
    executionStatus: "succeeded";
    producedAt: Date;
    output: AuthorizedContribution["output"];
    runGrantId: string;
    deliverables: Array<AuthorizedContribution["versions"][number] & {
      grantId: string;
      validationStatus: typeof missionDeliverables.$inferSelect.status;
    }>;
  };
};

export async function getJarvisContributionsInTransaction(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: MissionScope,
  coordinatorTaskId: string,
) {
  let mission;
  try {
    mission = await lockAuthorizedMission(tx, actor, scope, "manage");
  } catch (error) {
    if (!(error instanceof TenantAccessError)) throw error;
    await tx.insert(auditEvents).values({
      tenantId: actor.tenantId, actorUserId: actor.userId,
      action: "jarvis_contributions_denied", subjectType: "mission",
      subjectId: scope.missionId, metadata: { workspaceId: scope.workspaceId, taskId: coordinatorTaskId },
    });
    return { allowed: false as const };
  }
  const [coordinator] = await tx.select({
    agentId: workspaceAgents.id,
    profileKey: workspaceAgents.profileKey,
    enabled: workspaceAgents.enabled,
    taskStatus: missionTasks.status,
  }).from(missionTasks).innerJoin(workspaceAgents, and(
    eq(workspaceAgents.tenantId, missionTasks.tenantId),
    eq(workspaceAgents.workspaceId, missionTasks.workspaceId),
    eq(workspaceAgents.id, missionTasks.assignedAgentId),
  )).where(and(
    eq(missionTasks.tenantId, actor.tenantId),
    eq(missionTasks.workspaceId, scope.workspaceId),
    eq(missionTasks.missionId, scope.missionId),
    eq(missionTasks.id, coordinatorTaskId),
  )).for("share");

  const permitted = coordinator?.profileKey === "jarvis" && coordinator.enabled &&
    ["pending", "running", "failed"].includes(coordinator.taskStatus) &&
    await hasAgentCapabilities(tx, actor, scope, coordinator.agentId, REQUIRED_PERMISSIONS);
  if (!permitted) {
    await tx.insert(auditEvents).values({
      tenantId: actor.tenantId, actorUserId: actor.userId,
      action: "jarvis_contributions_denied", subjectType: "mission",
      subjectId: scope.missionId,
      metadata: { workspaceId: scope.workspaceId, taskId: coordinatorTaskId, agentId: coordinator?.agentId },
    });
    return { allowed: false as const };
  }

  const tasks = await tx.select({
    id: missionTasks.id,
    status: missionTasks.status,
    assignedAgentId: missionTasks.assignedAgentId,
    profileKey: workspaceAgents.profileKey,
  }).from(missionTaskDependencies).innerJoin(missionTasks, and(
    eq(missionTasks.tenantId, missionTaskDependencies.tenantId),
    eq(missionTasks.workspaceId, missionTaskDependencies.workspaceId),
    eq(missionTasks.missionId, missionTaskDependencies.missionId),
    eq(missionTasks.id, missionTaskDependencies.dependsOnTaskId),
  )).leftJoin(workspaceAgents, and(
    eq(workspaceAgents.tenantId, missionTasks.tenantId),
    eq(workspaceAgents.workspaceId, missionTasks.workspaceId),
    eq(workspaceAgents.id, missionTasks.assignedAgentId),
  )).where(and(
    eq(missionTaskDependencies.tenantId, actor.tenantId),
    eq(missionTaskDependencies.workspaceId, scope.workspaceId),
    eq(missionTaskDependencies.missionId, scope.missionId),
    eq(missionTaskDependencies.taskId, coordinatorTaskId),
  )).orderBy(asc(missionTasks.createdAt), asc(missionTasks.id));

  const contributions: JarvisContribution[] = [];
  for (const task of tasks) {
    const contribution: JarvisContribution = {
      taskId: task.id,
      producer: task.assignedAgentId && task.profileKey
        ? { id: task.assignedAgentId, profileKey: task.profileKey }
        : null,
      taskStatus: task.status,
      status: "pending",
    };
    contributions.push(contribution);
    if (!contribution.producer || contribution.producer.profileKey === "jarvis") {
      contribution.status = "blocked";
      continue;
    }
    if (task.status === "blocked" || task.status === "cancelled") {
      contribution.status = "blocked";
      continue;
    }
    const [run] = await tx.select({
      id: agentRuns.id,
      status: agentRuns.status,
      producerId: agentRuns.workspaceAgentId,
      completedAt: agentRuns.completedAt,
      hasOutput: sql<boolean>`${agentRuns.output} is not null`,
    }).from(agentRuns).where(and(
      eq(agentRuns.tenantId, actor.tenantId),
      eq(agentRuns.workspaceId, scope.workspaceId),
      eq(agentRuns.missionId, scope.missionId),
      eq(agentRuns.taskId, task.id),
    )).orderBy(desc(agentRuns.attempt), desc(agentRuns.createdAt), desc(agentRuns.id)).limit(1);
    if (task.status === "failed" || run?.status === "failed" || run?.status === "cancelled") {
      contribution.status = "failed";
      continue;
    }
    if (task.status === "running" || run?.status === "running") {
      contribution.status = "running";
      continue;
    }
    if (task.status !== "succeeded" || run?.status === "pending") continue;
    if (!run || !run.hasOutput || !run.completedAt || run.producerId !== task.assignedAgentId) {
      contribution.status = "missing";
      continue;
    }

    const versionRows = await tx.select({
      deliverableId: missionDeliverables.id,
      validationStatus: missionDeliverables.status,
      versionId: missionDeliverableVersions.id,
      sourceRunId: missionDeliverableVersions.submittedByAgentRunId,
    }).from(missionDeliverables).leftJoin(missionDeliverableVersions, and(
      eq(missionDeliverableVersions.tenantId, missionDeliverables.tenantId),
      eq(missionDeliverableVersions.workspaceId, missionDeliverables.workspaceId),
      eq(missionDeliverableVersions.missionId, missionDeliverables.missionId),
      eq(missionDeliverableVersions.deliverableId, missionDeliverables.id),
    )).where(and(
      eq(missionDeliverables.tenantId, actor.tenantId),
      eq(missionDeliverables.workspaceId, scope.workspaceId),
      eq(missionDeliverables.missionId, scope.missionId),
      eq(missionDeliverables.taskId, task.id),
    )).orderBy(asc(missionDeliverables.id), desc(missionDeliverableVersions.version));
    const versionsByDeliverable = new Map<string, (typeof versionRows)[number]>();
    for (const version of versionRows) {
      if (!versionsByDeliverable.has(version.deliverableId)) {
        versionsByDeliverable.set(version.deliverableId, version);
      }
    }
    const latestVersions = [...versionsByDeliverable.values()];
    if (!latestVersions.length || latestVersions.some((version) => !version.versionId)) {
      contribution.status = "missing";
      continue;
    }
    if (latestVersions.some((version) => version.sourceRunId !== run.id)) {
      contribution.status = "unauthorized";
      continue;
    }
    const versionIds = latestVersions.flatMap((version) => version.versionId ? [version.versionId] : []);
    const read = await readAgentContributionInTransaction(tx, actor, scope, {
      taskId: coordinatorTaskId, runId: run.id, versionIds,
    });
    if (!read.allowed) {
      contribution.status = read.reason === "empty_output" ? "empty"
        : read.reason === "invalid_output" ? "invalid" : "unauthorized";
      continue;
    }
    if (read.value.producerAgentId !== task.assignedAgentId ||
      read.value.expectedDeliverableCount > latestVersions.length) {
      contribution.status = "missing";
      continue;
    }
    contribution.status = "available";
    contribution.result = {
      runId: run.id, executionStatus: "succeeded", producedAt: run.completedAt,
      output: read.value.output, runGrantId: read.value.authorization.runGrantId,
      deliverables: read.value.versions.map((version) => {
        const grant = read.value.authorization.versionGrantIds.find((item) => item.versionId === version.id);
        const metadata = latestVersions.find((item) => item.versionId === version.id);
        if (!grant || !metadata) throw new Error("La référence autorisée du livrable est introuvable.");
        return { ...version, grantId: grant.grantId, validationStatus: metadata.validationStatus };
      }),
    };
  }

  const count = (status: ContributionStatus) => contributions.filter((item) => item.status === status).length;
  const pendingValidation = contributions.filter((item) =>
    item.result?.deliverables.some((version) => version.validationStatus === "submitted"),
  ).length;
  const validationBlocked = contributions.some((item) =>
    item.result?.deliverables.some((version) =>
      version.validationStatus === "draft" || version.validationStatus === "rejected" ||
      version.validationStatus === "correction_requested",
    ),
  );
  const completeness = {
    expected: contributions.length,
    available: count("available"),
    missing: count("missing"),
    empty: count("empty"),
    invalid: count("invalid"),
    blocked: count("blocked"),
    failed: count("failed"),
    unauthorized: count("unauthorized"),
    pending: count("pending"),
    running: count("running"),
    pendingValidation,
    canConsolidate: contributions.length > 0 &&
      contributions.every((item) => item.status === "available") && !validationBlocked,
  };
  await tx.insert(auditEvents).values({
    tenantId: actor.tenantId, actorUserId: actor.userId,
    action: "jarvis_contributions_read", subjectType: "mission",
    subjectId: scope.missionId,
    metadata: { workspaceId: scope.workspaceId, taskId: coordinatorTaskId, agentId: coordinator.agentId, ...completeness },
  });
  return {
    allowed: true as const,
    value: { missionId: scope.missionId, objective: mission.objective, coordinatorTaskId, contributions, completeness },
  };
}

export async function getJarvisContributions(scope: MissionScope, coordinatorTaskId: string) {
  const { result } = await withActiveTenant((tx, actor) =>
    getJarvisContributionsInTransaction(tx, actor, scope, coordinatorTaskId),
  );
  if (!result.allowed) throw new TenantAccessError();
  return result.value;
}
