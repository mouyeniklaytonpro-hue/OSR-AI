import "server-only";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { AGENT_IDS, type AgentId } from "./agents";
import { REQUIRED_TASK_AGENT_PERMISSIONS } from "./agent-permissions.server";
import { TenantAccessError, type TenantMembershipContext, type TenantTransaction } from "./db/database";
import {
  agentCapabilityGrants, agentRuns, auditEvents, missionTasks, tenantMemberships, tenants, workspaceAgents,
} from "./db/schema";
import { lockAuthorizedMission, type MissionScope } from "./mission-access.server";
import { isExecutionIdentityEligible } from "./agent-execution-identity";

type ExecutionIdentity = Readonly<{
  tenantId: string;
  workspaceId: string;
  missionId: string;
  runId: string;
  taskId: string;
  agentId: string;
  agentProfile: AgentId;
  missionCreatorUserId: string;
  requestingUserId: string;
  executingUserId: string;
  leaseExpiresAt: number;
}>;

const capabilityBrand = Symbol("agent-execution");
export type ExecutionCapability = { readonly [capabilityBrand]: true };

type CapabilityState = { tx: TenantTransaction; identity: ExecutionIdentity; active: boolean; used: boolean };
const capabilities = new WeakMap<ExecutionCapability, CapabilityState>();

function isAgentProfile(value: string): value is AgentId {
  return (AGENT_IDS as readonly string[]).includes(value);
}

export async function consumeAgentExecutionIdentity(
  tx: TenantTransaction,
  capability: ExecutionCapability,
  runId: string,
): Promise<ExecutionIdentity> {
  const state = capabilities.get(capability);
  if (!state || !state.active || state.used || state.tx !== tx ||
      state.identity.runId !== runId || state.identity.leaseExpiresAt <= Date.now()) {
    throw new TenantAccessError();
  }
  state.used = true;
  const [clock] = await tx.execute<{ valid: boolean }>(sql`
    select clock_timestamp() < ${new Date(state.identity.leaseExpiresAt).toISOString()}::timestamptz as valid
  `);
  if (!state.active || !clock?.valid) throw new TenantAccessError();
  return state.identity;
}

export async function withAgentExecutionIdentity<T>(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: MissionScope,
  runId: string,
  operation: (capability: ExecutionCapability) => Promise<T>,
): Promise<T> {
  const [session] = await tx.execute<{ tenant_id: string | null; user_id: string | null }>(sql`
    select app.current_tenant_id() as tenant_id, app.current_user_id() as user_id
  `);
  if (session?.tenant_id !== actor.tenantId || session.user_id !== actor.userId) throw new TenantAccessError();

  const mission = await lockAuthorizedMission(tx, actor, scope, "manage");
  if (mission.lifecycle !== "in_progress") throw new TenantAccessError();
  const memberships = await tx.select({ userId: tenantMemberships.userId, role: tenantMemberships.role })
    .from(tenantMemberships).innerJoin(tenants, eq(tenants.id, tenantMemberships.tenantId))
    .where(and(
      eq(tenantMemberships.tenantId, actor.tenantId),
      inArray(tenantMemberships.userId, [actor.userId, mission.createdByUserId]),
      eq(tenants.status, "active"),
    )).for("share");
  const [current] = await tx.select({
    taskId: missionTasks.id,
    taskStatus: missionTasks.status,
    assignedAgentId: missionTasks.assignedAgentId,
    agentId: workspaceAgents.id,
    profile: workspaceAgents.profileKey,
    enabled: workspaceAgents.enabled,
    runStatus: agentRuns.status,
    lease: agentRuns.leaseExpiresAt,
    requestingUserId: agentRuns.requestedByUserId,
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
    eq(agentRuns.id, runId),
  )).for("share", { of: [agentRuns, missionTasks, workspaceAgents] });
  if (!current || !current.lease || current.requestingUserId !== actor.userId || !isAgentProfile(current.profile)) {
    throw new TenantAccessError();
  }
  const grants = await tx.select({ permission: agentCapabilityGrants.permission })
    .from(agentCapabilityGrants).where(and(
      eq(agentCapabilityGrants.tenantId, actor.tenantId),
      eq(agentCapabilityGrants.workspaceId, scope.workspaceId),
      eq(agentCapabilityGrants.missionId, scope.missionId),
      eq(agentCapabilityGrants.beneficiaryAgentId, current.agentId),
      inArray(agentCapabilityGrants.permission, [...REQUIRED_TASK_AGENT_PERMISSIONS]),
      isNull(agentCapabilityGrants.revokedAt),
    )).for("share");
  if (!isExecutionIdentityEligible({
    actorIsOwner: memberships.some((item) => item.userId === actor.userId && item.role === "owner"),
    creatorIsOwner: memberships.some((item) => item.userId === mission.createdByUserId && item.role === "owner"),
    missionInProgress: mission.lifecycle === "in_progress",
    agentId: current.agentId,
    assignedAgentId: current.assignedAgentId,
    agentProfile: current.profile,
    agentEnabled: current.enabled,
    taskStatus: current.taskStatus,
    runStatus: current.runStatus,
    leaseExpiresAt: current.lease.getTime(),
    now: Date.now(),
    permissionsComplete: REQUIRED_TASK_AGENT_PERMISSIONS.every((permission) => grants.some((grant) => grant.permission === permission)),
  })) {
    throw new TenantAccessError();
  }
  const identity: ExecutionIdentity = Object.freeze({
    tenantId: actor.tenantId,
    workspaceId: scope.workspaceId,
    missionId: scope.missionId,
    runId,
    taskId: current.taskId,
    agentId: current.agentId,
    agentProfile: current.profile,
    missionCreatorUserId: mission.createdByUserId,
    requestingUserId: current.requestingUserId,
    executingUserId: actor.userId,
    leaseExpiresAt: current.lease.getTime(),
  });
  const capability = Object.freeze({ [capabilityBrand]: true as const });
  const state = { tx, identity, active: true, used: false };
  await tx.insert(auditEvents).values({
    tenantId: actor.tenantId,
    actorUserId: actor.userId,
    action: "agent_execution_identity_verified",
    subjectType: "mission",
    subjectId: scope.missionId,
    metadata: {
      workspaceId: scope.workspaceId,
      runId,
      taskId: current.taskId,
      agentId: current.agentId,
      agentProfile: current.profile,
      missionCreatorUserId: mission.createdByUserId,
      requestingUserId: current.requestingUserId,
    },
  });
  capabilities.set(capability, state);
  try {
    return await operation(capability);
  } finally {
    state.active = false;
    capabilities.delete(capability);
  }
}
