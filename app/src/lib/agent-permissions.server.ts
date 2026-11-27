import "server-only";

import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { AGENT_IDS } from "./agents";
import { withActiveTenant } from "./auth-context.server";
import { parseAgentTaskOutput, type AgentTaskOutput } from "./agent-task-execution";
import { TenantAccessError, type TenantMembershipContext, type TenantTransaction } from "./db/database";
import {
  agentCapabilityGrants,
  agentContributionGrants,
  agentRuns,
  auditEvents,
  jarvisConsolidations,
  missionDeliverables,
  missionDeliverableVersions,
  missionShares,
  missionTaskDependencies,
  missionTasks,
  missionVersionShares,
  tenantMemberships,
  workspaceAgents,
} from "./db/schema";
import { lockAuthorizedMission, type MissionScope } from "./mission-access.server";
import { AGENT_PERMISSION_FAMILIES, type AgentPermission } from "./mission-permissions";

type Decision<T> = { allowed: true; value: T } | {
  allowed: false;
  reason?: "empty_output" | "invalid_output";
};
export const REQUIRED_TASK_AGENT_PERMISSIONS: readonly AgentPermission[] =
  ["read_mission", "execute_task", "prepare_contribution"];
type AuthorizedAgentContribution = {
  runId: string;
  producerAgentId: string | null;
  beneficiaryAgentId: string;
  output: Omit<AgentTaskOutput, "deliverables">;
  expectedDeliverableCount: number;
  versions: { id: string; version: number; content: string; deliverableId: string; title: string }[];
  authorization: {
    runGrantId: string;
    versionGrantIds: { versionId: string; grantId: string }[];
  };
};
type Reference = {
  taskId?: string;
  beneficiaryAgentId?: string;
  producerAgentId?: string;
  runId?: string;
  versionId?: string | null;
  versionIds?: readonly string[];
  permission?: AgentPermission;
  grantId?: string;
  userId?: string;
};

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) =>
      `${JSON.stringify(key)}:${canonicalJson(object[key])}`,
    ).join(",")}}`;
  }
  const result = JSON.stringify(value);
  if (result === undefined) throw new TypeError("La ressource ne peut pas être empreintée.");
  return result;
}

function fingerprint(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

async function audited<T>(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: MissionScope,
  action: string,
  reference: Reference,
  operation: () => Promise<Decision<T>>,
): Promise<Decision<T>> {
  let decision: Decision<T>;
  try {
    await lockAuthorizedMission(tx, actor, scope, "manage");
    decision = await operation();
  } catch (error) {
    if (!(error instanceof TenantAccessError)) throw error;
    decision = { allowed: false };
  }
  await tx.insert(auditEvents).values({
    tenantId: actor.tenantId,
    actorUserId: actor.userId,
    action: `agent_permission_${action}_${decision.allowed ? "allowed" : "denied"}`,
    subjectType: "mission",
    subjectId: scope.missionId,
    metadata: { workspaceId: scope.workspaceId, ...reference },
  });
  return decision;
}

function unwrap<T>(decision: Decision<T>): T {
  if (!decision.allowed) throw new TenantAccessError();
  return decision.value;
}

async function activeAgent(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: MissionScope,
  agentId: string,
) {
  const [agent] = await tx.select({ id: workspaceAgents.id, profileKey: workspaceAgents.profileKey })
    .from(workspaceAgents).where(and(
      eq(workspaceAgents.tenantId, actor.tenantId),
      eq(workspaceAgents.workspaceId, scope.workspaceId),
      eq(workspaceAgents.id, agentId),
      eq(workspaceAgents.enabled, true),
    ));
  return agent && (AGENT_IDS as readonly string[]).includes(agent.profileKey) ? agent : undefined;
}

export async function hasAgentCapabilities(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: MissionScope,
  agentId: string,
  required: readonly AgentPermission[],
) {
  const capabilities = await tx.select({ permission: agentCapabilityGrants.permission })
    .from(agentCapabilityGrants).where(and(
      eq(agentCapabilityGrants.tenantId, actor.tenantId),
      eq(agentCapabilityGrants.workspaceId, scope.workspaceId),
      eq(agentCapabilityGrants.missionId, scope.missionId),
      eq(agentCapabilityGrants.beneficiaryAgentId, agentId),
      inArray(agentCapabilityGrants.permission, [...required]),
      isNull(agentCapabilityGrants.revokedAt),
    ));
  return required.every((permission) => capabilities.some((item) => item.permission === permission));
}

export async function authorizeAgentTaskInTransaction(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: MissionScope,
  taskId: string,
) {
  const reference: Reference = { taskId };
  return audited<{ agentId: string }>(tx, actor, scope, "task_execution", reference, async () => {
    const [task] = await tx.select({ agentId: missionTasks.assignedAgentId }).from(missionTasks).where(and(
      eq(missionTasks.tenantId, actor.tenantId),
      eq(missionTasks.workspaceId, scope.workspaceId),
      eq(missionTasks.missionId, scope.missionId),
      eq(missionTasks.id, taskId),
    ));
    if (!task?.agentId) return { allowed: false };
    reference.beneficiaryAgentId = task.agentId;
    if (!await activeAgent(tx, actor, scope, task.agentId) ||
      !await hasAgentCapabilities(tx, actor, scope, task.agentId, REQUIRED_TASK_AGENT_PERMISSIONS)) {
      return { allowed: false };
    }
    return { allowed: true, value: { agentId: task.agentId } };
  });
}

export async function grantAgentCapabilityInTransaction(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: MissionScope,
  beneficiaryAgentId: string,
  permission: AgentPermission,
) {
  return audited<{ id: string }>(tx, actor, scope, "capability_grant", { beneficiaryAgentId, permission }, async () => {
    const family = AGENT_PERMISSION_FAMILIES[permission];
    if (!family || family === "administrative" || !await activeAgent(tx, actor, scope, beneficiaryAgentId)) {
      return { allowed: false };
    }
    await tx.insert(agentCapabilityGrants).values({
      tenantId: actor.tenantId,
      workspaceId: scope.workspaceId,
      missionId: scope.missionId,
      beneficiaryAgentId,
      family,
      permission,
      grantedByUserId: actor.userId,
    }).onConflictDoNothing();
    const [grant] = await tx.select({ id: agentCapabilityGrants.id }).from(agentCapabilityGrants).where(and(
      eq(agentCapabilityGrants.tenantId, actor.tenantId),
      eq(agentCapabilityGrants.workspaceId, scope.workspaceId),
      eq(agentCapabilityGrants.missionId, scope.missionId),
      eq(agentCapabilityGrants.beneficiaryAgentId, beneficiaryAgentId),
      eq(agentCapabilityGrants.permission, permission),
      isNull(agentCapabilityGrants.revokedAt),
    ));
    if (!grant) throw new Error("L’autorisation de capacité n’a pas été enregistrée.");
    return { allowed: true, value: grant };
  });
}

export async function revokeAgentCapabilityInTransaction(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: MissionScope,
  grantId: string,
) {
  const reference: Reference = { grantId };
  return audited<{ id: string }>(tx, actor, scope, "capability_revoke", reference, async () => {
    const [grant] = await tx.update(agentCapabilityGrants).set({
      revokedAt: new Date(), revokedByUserId: actor.userId,
    }).where(and(
      eq(agentCapabilityGrants.tenantId, actor.tenantId),
      eq(agentCapabilityGrants.workspaceId, scope.workspaceId),
      eq(agentCapabilityGrants.missionId, scope.missionId),
      eq(agentCapabilityGrants.id, grantId),
      isNull(agentCapabilityGrants.revokedAt),
    )).returning({
      id: agentCapabilityGrants.id,
      beneficiaryAgentId: agentCapabilityGrants.beneficiaryAgentId,
      permission: agentCapabilityGrants.permission,
    });
    if (grant) {
      reference.beneficiaryAgentId = grant.beneficiaryAgentId;
      reference.permission = grant.permission;
    }
    return grant ? { allowed: true, value: grant } : { allowed: false };
  });
}

async function versionResource(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: MissionScope,
  runId: string | null,
  versionId: string,
) {
  const [version] = await tx.select({
    id: missionDeliverableVersions.id,
    version: missionDeliverableVersions.version,
    content: missionDeliverableVersions.content,
    deliverableId: missionDeliverableVersions.deliverableId,
    title: missionDeliverables.title,
  }).from(missionDeliverableVersions).innerJoin(
    missionDeliverables,
    and(
      eq(missionDeliverables.tenantId, missionDeliverableVersions.tenantId),
      eq(missionDeliverables.workspaceId, missionDeliverableVersions.workspaceId),
      eq(missionDeliverables.missionId, missionDeliverableVersions.missionId),
      eq(missionDeliverables.id, missionDeliverableVersions.deliverableId),
    ),
  ).where(and(
    eq(missionDeliverableVersions.tenantId, actor.tenantId),
    eq(missionDeliverableVersions.workspaceId, scope.workspaceId),
    eq(missionDeliverableVersions.missionId, scope.missionId),
    runId === null ? undefined : eq(missionDeliverableVersions.submittedByAgentRunId, runId),
    eq(missionDeliverableVersions.id, versionId),
  )).for("update");
  return version;
}

export async function authorizedHumanVersionShares(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: MissionScope,
  versionId?: string,
) {
  const rows = await tx.select({
    hash: missionVersionShares.contentHash,
    version: {
      id: missionDeliverableVersions.id,
      version: missionDeliverableVersions.version,
      content: missionDeliverableVersions.content,
      deliverableId: missionDeliverableVersions.deliverableId,
      title: missionDeliverables.title,
    },
  }).from(missionVersionShares).innerJoin(
    missionDeliverableVersions,
    and(
      eq(missionDeliverableVersions.tenantId, missionVersionShares.tenantId),
      eq(missionDeliverableVersions.workspaceId, missionVersionShares.workspaceId),
      eq(missionDeliverableVersions.missionId, missionVersionShares.missionId),
      eq(missionDeliverableVersions.id, missionVersionShares.versionId),
    ),
  ).innerJoin(
    missionDeliverables,
    and(
      eq(missionDeliverables.tenantId, missionDeliverableVersions.tenantId),
      eq(missionDeliverables.workspaceId, missionDeliverableVersions.workspaceId),
      eq(missionDeliverables.missionId, missionDeliverableVersions.missionId),
      eq(missionDeliverables.id, missionDeliverableVersions.deliverableId),
    ),
  ).where(and(
    eq(missionVersionShares.tenantId, actor.tenantId),
    eq(missionVersionShares.workspaceId, scope.workspaceId),
    eq(missionVersionShares.missionId, scope.missionId),
    eq(missionVersionShares.userId, actor.userId),
    isNull(missionVersionShares.revokedAt),
    versionId ? eq(missionVersionShares.versionId, versionId) : undefined,
  )).for("share");
  if (rows.length) {
    await tx.insert(auditEvents).values(rows.map(({ version, hash }) => ({
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      action: `human_version_read_${fingerprint(version) === hash ? "allowed" : "denied"}`,
      subjectType: "mission",
      subjectId: scope.missionId,
      metadata: { workspaceId: scope.workspaceId, versionId: version.id },
    })));
  }
  return rows.filter(({ version, hash }) => fingerprint(version) === hash).map(({ version }) => version);
}

export async function grantHumanVersionShare(scope: MissionScope, versionId: string, userId: string) {
  const { result } = await withActiveTenant((tx, actor) =>
    audited<{ id: string }>(tx, actor, scope, "human_version_grant", { versionId, userId }, async () => {
      const [member] = await tx.select({ userId: tenantMemberships.userId }).from(tenantMemberships).where(and(
        eq(tenantMemberships.tenantId, actor.tenantId),
        eq(tenantMemberships.userId, userId),
      ));
      const [share] = await tx.select({ userId: missionShares.userId }).from(missionShares).where(and(
        eq(missionShares.tenantId, actor.tenantId),
        eq(missionShares.workspaceId, scope.workspaceId),
        eq(missionShares.missionId, scope.missionId),
        eq(missionShares.userId, userId),
      ));
      const [source] = await tx.select({
        runId: missionDeliverableVersions.submittedByAgentRunId,
      }).from(missionDeliverableVersions).where(and(
        eq(missionDeliverableVersions.tenantId, actor.tenantId),
        eq(missionDeliverableVersions.workspaceId, scope.workspaceId),
        eq(missionDeliverableVersions.missionId, scope.missionId),
        eq(missionDeliverableVersions.id, versionId),
      ));
      if (!member || !share || !source) return { allowed: false };
      const version = await versionResource(tx, actor, scope, source.runId, versionId);
      if (!version) return { allowed: false };
      const hash = fingerprint(version);
      const [existing] = await tx.select().from(missionVersionShares).where(and(
        eq(missionVersionShares.tenantId, actor.tenantId),
        eq(missionVersionShares.workspaceId, scope.workspaceId),
        eq(missionVersionShares.missionId, scope.missionId),
        eq(missionVersionShares.versionId, versionId),
        eq(missionVersionShares.userId, userId),
        isNull(missionVersionShares.revokedAt),
      ));
      if (existing) return existing.contentHash === hash
        ? { allowed: true, value: { id: existing.id } }
        : { allowed: false };
      const [grant] = await tx.insert(missionVersionShares).values({
        tenantId: actor.tenantId, workspaceId: scope.workspaceId, missionId: scope.missionId,
        versionId, userId, contentHash: hash, grantedByUserId: actor.userId,
      }).returning({ id: missionVersionShares.id });
      if (!grant) throw new Error("Le partage de version n’a pas été enregistré.");
      return { allowed: true, value: grant };
    }),
  );
  return unwrap(result);
}

export async function revokeHumanVersionShare(scope: MissionScope, grantId: string) {
  const reference: Reference = { grantId };
  const { result } = await withActiveTenant((tx, actor) =>
    audited<{ id: string }>(tx, actor, scope, "human_version_revoke", reference, async () => {
      const [grant] = await tx.update(missionVersionShares).set({
        revokedAt: new Date(), revokedByUserId: actor.userId,
      }).where(and(
        eq(missionVersionShares.tenantId, actor.tenantId),
        eq(missionVersionShares.workspaceId, scope.workspaceId),
        eq(missionVersionShares.missionId, scope.missionId),
        eq(missionVersionShares.id, grantId),
        isNull(missionVersionShares.revokedAt),
      )).returning({ id: missionVersionShares.id, userId: missionVersionShares.userId, versionId: missionVersionShares.versionId });
      if (grant) Object.assign(reference, grant);
      return grant ? { allowed: true, value: grant } : { allowed: false };
    }),
  );
  return unwrap(result);
}

export async function grantAgentContributionInTransaction(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: MissionScope,
  input: { beneficiaryAgentId: string; runId: string; versionId: string | null },
) {
  const reference: Reference = { ...input };
  return audited<{ id: string }>(tx, actor, scope, "contribution_grant", reference, async () => {
    if (!await activeAgent(tx, actor, scope, input.beneficiaryAgentId)) return { allowed: false };
    const [run] = await tx.select().from(agentRuns).where(and(
      eq(agentRuns.tenantId, actor.tenantId),
      eq(agentRuns.workspaceId, scope.workspaceId),
      eq(agentRuns.missionId, scope.missionId),
      eq(agentRuns.id, input.runId),
      eq(agentRuns.status, "succeeded"),
    )).for("update");
    if (!run?.workspaceAgentId || run.output === null) return { allowed: false };
    reference.producerAgentId = run.workspaceAgentId;
    const resource = input.versionId
      ? await versionResource(tx, actor, scope, input.runId, input.versionId)
      : run.output;
    if (!resource) return { allowed: false };
    const contentHash = fingerprint(resource);
    const [existing] = await tx.select().from(agentContributionGrants).where(and(
      eq(agentContributionGrants.tenantId, actor.tenantId),
      eq(agentContributionGrants.workspaceId, scope.workspaceId),
      eq(agentContributionGrants.missionId, scope.missionId),
      eq(agentContributionGrants.beneficiaryAgentId, input.beneficiaryAgentId),
      eq(agentContributionGrants.runId, input.runId),
      input.versionId
        ? eq(agentContributionGrants.versionId, input.versionId)
        : isNull(agentContributionGrants.versionId),
      isNull(agentContributionGrants.revokedAt),
    ));
    if (existing) {
      return existing.contentHash === contentHash
        ? { allowed: true, value: { id: existing.id } }
        : { allowed: false };
    }
    const [grant] = await tx.insert(agentContributionGrants).values({
      tenantId: actor.tenantId,
      workspaceId: scope.workspaceId,
      missionId: scope.missionId,
      beneficiaryAgentId: input.beneficiaryAgentId,
      producerAgentId: run.workspaceAgentId,
      runId: input.runId,
      versionId: input.versionId,
      contentHash,
      grantedByUserId: actor.userId,
    }).returning({ id: agentContributionGrants.id });
    if (!grant) throw new Error("L’autorisation de contribution n’a pas été enregistrée.");
    return { allowed: true, value: grant };
  });
}

export async function revokeAgentContributionInTransaction(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: MissionScope,
  grantId: string,
) {
  const reference: Reference = { grantId };
  return audited<{ id: string }>(tx, actor, scope, "contribution_revoke", reference, async () => {
    const [grant] = await tx.update(agentContributionGrants).set({
      revokedAt: new Date(), revokedByUserId: actor.userId,
    }).where(and(
      eq(agentContributionGrants.tenantId, actor.tenantId),
      eq(agentContributionGrants.workspaceId, scope.workspaceId),
      eq(agentContributionGrants.missionId, scope.missionId),
      eq(agentContributionGrants.id, grantId),
      isNull(agentContributionGrants.revokedAt),
    )).returning({
      id: agentContributionGrants.id,
      beneficiaryAgentId: agentContributionGrants.beneficiaryAgentId,
      producerAgentId: agentContributionGrants.producerAgentId,
      runId: agentContributionGrants.runId,
      versionId: agentContributionGrants.versionId,
    });
    if (grant) {
      Object.assign(reference, grant);
      const reports = await tx.select({
        id: jarvisConsolidations.id,
        agentId: jarvisConsolidations.agentId,
        runId: jarvisConsolidations.runId,
        version: jarvisConsolidations.version,
        references: jarvisConsolidations.references,
      }).from(jarvisConsolidations).where(and(
        eq(jarvisConsolidations.tenantId, actor.tenantId),
        eq(jarvisConsolidations.workspaceId, scope.workspaceId),
        eq(jarvisConsolidations.missionId, scope.missionId),
      ));
      for (const report of reports) {
        const affected = report.agentId === grant.beneficiaryAgentId && report.references.some((source) =>
          source.runId === grant.runId && (grant.versionId === null ||
          source.versions.some((version) => version.versionId === grant.versionId)),
        );
        if (!affected) continue;
        const shares = await tx.select({
          shareId: missionVersionShares.id,
          versionId: missionVersionShares.versionId,
          userId: missionVersionShares.userId,
        }).from(missionVersionShares).innerJoin(missionDeliverableVersions, and(
          eq(missionDeliverableVersions.tenantId, missionVersionShares.tenantId),
          eq(missionDeliverableVersions.workspaceId, missionVersionShares.workspaceId),
          eq(missionDeliverableVersions.missionId, missionVersionShares.missionId),
          eq(missionDeliverableVersions.id, missionVersionShares.versionId),
        )).where(and(
          eq(missionVersionShares.tenantId, actor.tenantId),
          eq(missionVersionShares.workspaceId, scope.workspaceId),
          eq(missionVersionShares.missionId, scope.missionId),
          eq(missionDeliverableVersions.submittedByAgentRunId, report.runId),
          isNull(missionVersionShares.revokedAt),
        ));
        await tx.insert(auditEvents).values({
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          action: "agent_permission_revocation_report_affected",
          subjectType: "mission",
          subjectId: scope.missionId,
          metadata: {
            workspaceId: scope.workspaceId, grantId: grant.id,
            reportId: report.id, reportRunId: report.runId,
            reportVersion: report.version, sharesToReview: shares,
          },
        });
      }
    }
    return grant ? { allowed: true, value: grant } : { allowed: false };
  });
}

export async function grantCompleteAgentContribution(
  scope: MissionScope,
  input: { beneficiaryAgentId: string; runId: string; versionIds: readonly string[] },
) {
  const reference: Reference = { ...input };
  const { result } = await withActiveTenant((tx, actor) =>
    audited<{ runGrantId: string; versionGrantIds: string[] }>(
      tx, actor, scope, "complete_contribution_grant", reference, async () => {
        if (!input.versionIds.length || input.versionIds.length > 20 ||
          new Set(input.versionIds).size !== input.versionIds.length ||
          !await activeAgent(tx, actor, scope, input.beneficiaryAgentId)) return { allowed: false };
        const [run] = await tx.select().from(agentRuns).where(and(
          eq(agentRuns.tenantId, actor.tenantId),
          eq(agentRuns.workspaceId, scope.workspaceId),
          eq(agentRuns.missionId, scope.missionId),
          eq(agentRuns.id, input.runId),
          eq(agentRuns.status, "succeeded"),
        )).for("update");
        if (!run?.workspaceAgentId || run.output === null) return { allowed: false };
        reference.producerAgentId = run.workspaceAgentId;
        const versions = await tx.select({ id: missionDeliverableVersions.id })
          .from(missionDeliverableVersions).where(and(
            eq(missionDeliverableVersions.tenantId, actor.tenantId),
            eq(missionDeliverableVersions.workspaceId, scope.workspaceId),
            eq(missionDeliverableVersions.missionId, scope.missionId),
            eq(missionDeliverableVersions.submittedByAgentRunId, input.runId),
          )).orderBy(asc(missionDeliverableVersions.id));
        if (versions.length !== input.versionIds.length ||
          versions.some(({ id }) => !input.versionIds.includes(id))) return { allowed: false };
        const existing = await tx.select().from(agentContributionGrants).where(and(
          eq(agentContributionGrants.tenantId, actor.tenantId),
          eq(agentContributionGrants.workspaceId, scope.workspaceId),
          eq(agentContributionGrants.missionId, scope.missionId),
          eq(agentContributionGrants.beneficiaryAgentId, input.beneficiaryAgentId),
          eq(agentContributionGrants.runId, input.runId),
          isNull(agentContributionGrants.revokedAt),
        ));
        const resources: Array<{ versionId: string | null; hash: string }> = [
          { versionId: null, hash: fingerprint(run.output) },
        ];
        for (const { id } of versions) {
          const resource = await versionResource(tx, actor, scope, input.runId, id);
          if (!resource) return { allowed: false };
          resources.push({ versionId: id, hash: fingerprint(resource) });
        }
        if (resources.some((resource) => {
          const grant = existing.find((item) => item.versionId === resource.versionId);
          return grant && grant.contentHash !== resource.hash;
        })) return { allowed: false };
        const grantIds: string[] = [];
        for (const resource of resources) {
          const grant = await grantAgentContributionInTransaction(tx, actor, scope, {
            beneficiaryAgentId: input.beneficiaryAgentId,
            runId: input.runId,
            versionId: resource.versionId,
          });
          if (!grant.allowed) throw new Error("L’autorisation complète a changé pendant sa création.");
          grantIds.push(grant.value.id);
        }
        return { allowed: true, value: { runGrantId: grantIds[0], versionGrantIds: grantIds.slice(1) } };
      },
    ),
  );
  return unwrap(result);
}

export async function readAgentContributionInTransaction(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: MissionScope,
  input: { taskId: string; runId: string; versionIds: readonly string[] },
) {
  const reference: Reference = { taskId: input.taskId, runId: input.runId, versionIds: input.versionIds };
  return audited<AuthorizedAgentContribution>(tx, actor, scope, "contribution_read", reference, async () => {
    if (input.versionIds.length > 20 || new Set(input.versionIds).size !== input.versionIds.length) {
      return { allowed: false };
    }
    const [task] = await tx.select({
      assignedAgentId: missionTasks.assignedAgentId,
      status: missionTasks.status,
    }).from(missionTasks).where(and(
      eq(missionTasks.tenantId, actor.tenantId),
      eq(missionTasks.workspaceId, scope.workspaceId),
      eq(missionTasks.missionId, scope.missionId),
      eq(missionTasks.id, input.taskId),
    ));
    if (!task?.assignedAgentId || !["pending", "running", "failed"].includes(task.status)) return { allowed: false };
    const agent = await activeAgent(tx, actor, scope, task.assignedAgentId);
    if (!agent) return { allowed: false };
    reference.beneficiaryAgentId = agent.id;
    const required: AgentPermission[] = ["read_mission", "read_contribution", "read_run"];
    if (input.versionIds.length) required.push("read_deliverable", "read_version");
    if (!await hasAgentCapabilities(tx, actor, scope, agent.id, required)) {
      return { allowed: false };
    }
    const grants = await tx.select().from(agentContributionGrants).where(and(
      eq(agentContributionGrants.tenantId, actor.tenantId),
      eq(agentContributionGrants.workspaceId, scope.workspaceId),
      eq(agentContributionGrants.missionId, scope.missionId),
      eq(agentContributionGrants.beneficiaryAgentId, agent.id),
      eq(agentContributionGrants.runId, input.runId),
      isNull(agentContributionGrants.revokedAt),
    ));
    const runGrant = grants.find((grant) => grant.versionId === null);
    if (!runGrant || input.versionIds.some((id) => !grants.some((grant) => grant.versionId === id))) {
      return { allowed: false };
    }
    reference.producerAgentId = runGrant.producerAgentId;
    const [runMetadata] = await tx.select({
      id: agentRuns.id,
      producerAgentId: agentRuns.workspaceAgentId,
      taskId: agentRuns.taskId,
    }).from(agentRuns).where(and(
      eq(agentRuns.tenantId, actor.tenantId),
      eq(agentRuns.workspaceId, scope.workspaceId),
      eq(agentRuns.missionId, scope.missionId),
      eq(agentRuns.id, input.runId),
      eq(agentRuns.status, "succeeded"),
    )).for("update");
    if (!runMetadata || !runMetadata.taskId || runMetadata.producerAgentId !== runGrant.producerAgentId) {
      return { allowed: false };
    }
    const [dependency] = await tx.select({ taskId: missionTaskDependencies.taskId })
      .from(missionTaskDependencies).where(and(
        eq(missionTaskDependencies.tenantId, actor.tenantId),
        eq(missionTaskDependencies.workspaceId, scope.workspaceId),
        eq(missionTaskDependencies.missionId, scope.missionId),
        eq(missionTaskDependencies.taskId, input.taskId),
        eq(missionTaskDependencies.dependsOnTaskId, runMetadata.taskId),
      ));
    if (!dependency) return { allowed: false };
    const [run] = await tx.select({ output: agentRuns.output }).from(agentRuns).where(and(
      eq(agentRuns.tenantId, actor.tenantId),
      eq(agentRuns.workspaceId, scope.workspaceId),
      eq(agentRuns.missionId, scope.missionId),
      eq(agentRuns.id, runMetadata.id),
    ));
    if (!run || run.output === null || fingerprint(run.output) !== runGrant.contentHash) return { allowed: false };
    let output: ReturnType<typeof parseAgentTaskOutput>;
    try {
      output = parseAgentTaskOutput(run.output);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      const empty = typeof run.output === "string" && !run.output.trim() ||
        (Array.isArray(run.output) && run.output.length === 0) ||
        (typeof run.output === "object" && run.output !== null &&
          !Array.isArray(run.output) && Object.keys(run.output).length === 0);
      return { allowed: false, reason: empty ? "empty_output" : "invalid_output" };
    }
    const versions = [];
    for (const id of input.versionIds) {
      const version = await versionResource(tx, actor, scope, input.runId, id);
      const grant = grants.find((item) => item.versionId === id);
      if (!version || !grant || grant.producerAgentId !== runMetadata.producerAgentId ||
        fingerprint(version) !== grant.contentHash) return { allowed: false };
      versions.push(version);
    }
    const runOutput = {
      summary: output.summary,
      workDone: output.workDone,
      conclusions: output.conclusions,
      recommendations: output.recommendations,
      missingInformation: output.missingInformation,
      blockers: output.blockers,
      approvalsRequired: output.approvalsRequired,
    };
    return {
      allowed: true,
      value: {
        runId: runMetadata.id,
        producerAgentId: runMetadata.producerAgentId,
        beneficiaryAgentId: agent.id,
        output: runOutput,
        expectedDeliverableCount: output.deliverables.length,
        versions,
        authorization: {
          runGrantId: runGrant.id,
          versionGrantIds: input.versionIds.map((id) => ({
            versionId: id,
            grantId: grants.find((grant) => grant.versionId === id)!.id,
          })),
        },
      },
    };
  });
}

export async function grantAgentCapability(scope: MissionScope, agentId: string, permission: AgentPermission) {
  const { result } = await withActiveTenant((tx, actor) =>
    grantAgentCapabilityInTransaction(tx, actor, scope, agentId, permission));
  return unwrap(result);
}

export async function revokeAgentCapability(scope: MissionScope, grantId: string) {
  const { result } = await withActiveTenant((tx, actor) =>
    revokeAgentCapabilityInTransaction(tx, actor, scope, grantId));
  return unwrap(result);
}

export async function grantAgentContribution(
  scope: MissionScope,
  input: { beneficiaryAgentId: string; runId: string; versionId: string | null },
) {
  const { result } = await withActiveTenant((tx, actor) =>
    grantAgentContributionInTransaction(tx, actor, scope, input));
  return unwrap(result);
}

export async function revokeAgentContribution(scope: MissionScope, grantId: string) {
  const { result } = await withActiveTenant((tx, actor) =>
    revokeAgentContributionInTransaction(tx, actor, scope, grantId));
  return unwrap(result);
}

export async function listMissionAgentPermissions(scope: MissionScope) {
  const { result } = await withActiveTenant((tx, actor) =>
    audited(tx, actor, scope, "list", {}, async () => {
      const capabilities = await tx.select({
        id: agentCapabilityGrants.id,
        beneficiaryAgentId: agentCapabilityGrants.beneficiaryAgentId,
        family: agentCapabilityGrants.family,
        permission: agentCapabilityGrants.permission,
        grantedByUserId: agentCapabilityGrants.grantedByUserId,
        createdAt: agentCapabilityGrants.createdAt,
        revokedAt: agentCapabilityGrants.revokedAt,
        revokedByUserId: agentCapabilityGrants.revokedByUserId,
      }).from(agentCapabilityGrants).where(and(
        eq(agentCapabilityGrants.tenantId, actor.tenantId),
        eq(agentCapabilityGrants.workspaceId, scope.workspaceId),
        eq(agentCapabilityGrants.missionId, scope.missionId),
      )).orderBy(asc(agentCapabilityGrants.createdAt), asc(agentCapabilityGrants.id));
      const contributions = await tx.select({
        id: agentContributionGrants.id,
        beneficiaryAgentId: agentContributionGrants.beneficiaryAgentId,
        producerAgentId: agentContributionGrants.producerAgentId,
        runId: agentContributionGrants.runId,
        versionId: agentContributionGrants.versionId,
        grantedByUserId: agentContributionGrants.grantedByUserId,
        createdAt: agentContributionGrants.createdAt,
        revokedAt: agentContributionGrants.revokedAt,
        revokedByUserId: agentContributionGrants.revokedByUserId,
      }).from(agentContributionGrants).where(and(
        eq(agentContributionGrants.tenantId, actor.tenantId),
        eq(agentContributionGrants.workspaceId, scope.workspaceId),
        eq(agentContributionGrants.missionId, scope.missionId),
      )).orderBy(asc(agentContributionGrants.createdAt), asc(agentContributionGrants.id));
      const versionShares = await tx.select({
        id: missionVersionShares.id,
        userId: missionVersionShares.userId,
        versionId: missionVersionShares.versionId,
        grantedByUserId: missionVersionShares.grantedByUserId,
        createdAt: missionVersionShares.createdAt,
        revokedAt: missionVersionShares.revokedAt,
        revokedByUserId: missionVersionShares.revokedByUserId,
      }).from(missionVersionShares).where(and(
        eq(missionVersionShares.tenantId, actor.tenantId),
        eq(missionVersionShares.workspaceId, scope.workspaceId),
        eq(missionVersionShares.missionId, scope.missionId),
      )).orderBy(asc(missionVersionShares.createdAt), asc(missionVersionShares.id));
      const recentEvents = await tx.select({
        id: auditEvents.id,
        actorUserId: auditEvents.actorUserId,
        action: auditEvents.action,
        metadata: auditEvents.metadata,
        createdAt: auditEvents.createdAt,
      }).from(auditEvents).where(and(
        eq(auditEvents.tenantId, actor.tenantId),
        eq(auditEvents.subjectType, "mission"),
        eq(auditEvents.subjectId, scope.missionId),
        or(
          sql`starts_with(${auditEvents.action}, 'agent_permission_')`,
          sql`starts_with(${auditEvents.action}, 'human_version_')`,
        ),
      )).orderBy(desc(auditEvents.createdAt), desc(auditEvents.id)).limit(100);
      return { allowed: true, value: { capabilities, contributions, versionShares, recentEvents } };
    }),
  );
  return unwrap(result);
}
