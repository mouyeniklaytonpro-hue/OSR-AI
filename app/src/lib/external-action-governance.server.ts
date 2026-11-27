import "server-only";

import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  sql,
} from "drizzle-orm";
import { AGENT_IDS, AGENT_PROFILES, type AgentId } from "./agents";
import { withActiveTenant } from "./auth-context.server";
import {
  consumeAgentExecutionIdentity,
  type ExecutionCapability,
} from "./agent-execution-identity.server";
import {
  TenantAccessError,
  type TenantMembershipContext,
  type TenantTransaction,
} from "./db/database";
import {
  externalActionApprovalEvents,
  externalActionApprovals,
  externalActionGrants,
  googleConnections,
  tenantMemberships,
  users,
  workspaceAgents,
} from "./db/schema";
import { alias } from "drizzle-orm/pg-core";
import { externalActionDescriptor } from "./external-action-catalog";
import { canonicalExternalActionParameters, EXTERNAL_APPROVAL_TTL_MS } from "./external-action-policy.server";

function isAgentId(value: string): value is AgentId {
  return (AGENT_IDS as readonly string[]).includes(value);
}

const APPROVER_PERMISSION = "approve_external_actions";
const APPROVER_ROLES = ["owner", "admin"] as const;

function databaseTimestamp(value: Date | string | undefined) {
  const timestamp = value instanceof Date
    ? new Date(value.getTime())
    : typeof value === "string" ? new Date(value) : null;
  if (!timestamp || !Number.isFinite(timestamp.getTime())) {
    throw new Error("L’horloge PostgreSQL est indisponible.");
  }
  return timestamp;
}

async function databaseClock(tx: TenantTransaction) {
  const [row] = await tx.execute<{ now: Date | string }>(sql`select clock_timestamp() as now`);
  return databaseTimestamp(row?.now);
}

export class ExternalActionGovernanceError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ExternalActionGovernanceError";
  }
}

async function currentApproverRole(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
) {
  const [membership] = await tx.select({ role: tenantMemberships.role })
    .from(tenantMemberships)
    .where(and(
      eq(tenantMemberships.tenantId, actor.tenantId),
      eq(tenantMemberships.userId, actor.userId),
    ))
    .for("share");
  if (!membership || (membership.role !== "owner" && membership.role !== "admin")) {
    throw new TenantAccessError();
  }
  return membership.role;
}

async function writeEvent(
  tx: TenantTransaction,
  input: {
    tenantId: string;
    approvalId?: string | null;
    actorKind: "human" | "agent" | "system";
    actorUserId?: string | null;
    actorAgentProfile?: string | null;
    action: string;
    outcome: string;
    metadata?: Record<string, unknown>;
  },
) {
  await tx.insert(externalActionApprovalEvents).values({
    tenantId: input.tenantId,
    approvalId: input.approvalId ?? null,
    actorKind: input.actorKind,
    actorUserId: input.actorUserId ?? null,
    actorAgentProfile: input.actorAgentProfile ?? null,
    action: input.action,
    outcome: input.outcome,
    metadata: input.metadata ?? {},
  });
}

async function expireApprovals(tx: TenantTransaction, tenantId: string) {
  const now = await databaseClock(tx);
  const expired = await tx.update(externalActionApprovals).set({ status: "expired" })
    .where(and(
      eq(externalActionApprovals.tenantId, tenantId),
      inArray(externalActionApprovals.status, ["draft", "pending", "approved"]),
      lte(externalActionApprovals.expiresAt, now),
    ))
    .returning({ id: externalActionApprovals.id });
  if (expired.length) {
    await tx.insert(externalActionApprovalEvents).values(expired.map(({ id }) => ({
      tenantId,
      approvalId: id,
      actorKind: "system" as const,
      action: "approval_expired",
      outcome: "expired",
      metadata: {},
    })));
  }
}

export async function listExternalActionGovernanceSnapshot() {
  const { result } = await withActiveTenant(async (tx, actor) => {
    await currentApproverRole(tx, actor);
    await expireApprovals(tx, actor.tenantId);
    const requester = alias(users, "action_requester");
    const decider = alias(users, "action_decider");
    const grants = await tx.select({
      id: externalActionGrants.id,
      workspaceId: externalActionGrants.workspaceId,
      workspaceAgentId: externalActionGrants.workspaceAgentId,
      agentProfile: externalActionGrants.agentProfile,
      currentAgentProfile: workspaceAgents.profileKey,
      agentName: workspaceAgents.name,
      integration: externalActionGrants.integration,
      service: externalActionGrants.service,
      operation: externalActionGrants.operation,
      level: externalActionGrants.level,
      grantedByUserId: externalActionGrants.grantedByUserId,
      createdAt: externalActionGrants.createdAt,
      revokedAt: externalActionGrants.revokedAt,
    }).from(externalActionGrants).innerJoin(workspaceAgents, and(
      eq(workspaceAgents.tenantId, externalActionGrants.tenantId),
      eq(workspaceAgents.workspaceId, externalActionGrants.workspaceId),
      eq(workspaceAgents.id, externalActionGrants.workspaceAgentId),
    )).where(eq(externalActionGrants.tenantId, actor.tenantId))
      .orderBy(desc(externalActionGrants.createdAt)).limit(200);
    const approvals = await tx.select({
      id: externalActionApprovals.id,
      workspaceId: externalActionApprovals.workspaceId,
      missionId: externalActionApprovals.missionId,
      agentRunId: externalActionApprovals.agentRunId,
      agentProfile: externalActionApprovals.agentProfile,
      integration: externalActionApprovals.integration,
      service: externalActionApprovals.service,
      operation: externalActionApprovals.operation,
      level: externalActionApprovals.level,
      parameters: externalActionApprovals.parameters,
      payloadSha256: externalActionApprovals.payloadSha256,
      status: externalActionApprovals.status,
      executionOutcome: externalActionApprovals.executionOutcome,
      requestedByUserId: externalActionApprovals.requestedByUserId,
      requesterName: requester.name,
      decidedByUserId: externalActionApprovals.decidedByUserId,
      deciderName: decider.name,
      deciderRole: externalActionApprovals.deciderRole,
      deciderPermissions: externalActionApprovals.deciderPermissions,
      decisionNote: externalActionApprovals.decisionNote,
      createdAt: externalActionApprovals.createdAt,
      expiresAt: externalActionApprovals.expiresAt,
      consumedAt: externalActionApprovals.consumedAt,
    }).from(externalActionApprovals)
      .innerJoin(requester, eq(requester.id, externalActionApprovals.requestedByUserId))
      .leftJoin(decider, eq(decider.id, externalActionApprovals.decidedByUserId))
      .where(eq(externalActionApprovals.tenantId, actor.tenantId))
      .orderBy(desc(externalActionApprovals.createdAt)).limit(200);
    const events = await tx.select({
      id: externalActionApprovalEvents.id,
      approvalId: externalActionApprovalEvents.approvalId,
      actorKind: externalActionApprovalEvents.actorKind,
      actorUserId: externalActionApprovalEvents.actorUserId,
      actorAgentProfile: externalActionApprovalEvents.actorAgentProfile,
      action: externalActionApprovalEvents.action,
      outcome: externalActionApprovalEvents.outcome,
      metadata: externalActionApprovalEvents.metadata,
      createdAt: externalActionApprovalEvents.createdAt,
    }).from(externalActionApprovalEvents)
      .where(eq(externalActionApprovalEvents.tenantId, actor.tenantId))
      .orderBy(desc(externalActionApprovalEvents.createdAt)).limit(200);
    const connections = await tx.select({
      id: googleConnections.id,
      email: googleConnections.email,
      scopes: googleConnections.scopes,
      status: googleConnections.status,
      connectedAt: googleConnections.connectedAt,
      revokedAt: googleConnections.revokedAt,
    }).from(googleConnections).where(eq(googleConnections.tenantId, actor.tenantId))
      .orderBy(desc(googleConnections.connectedAt));
    const agents = await tx.select({
      workspaceId: workspaceAgents.workspaceId,
      workspaceAgentId: workspaceAgents.id,
      profileKey: workspaceAgents.profileKey,
      name: workspaceAgents.name,
    }).from(workspaceAgents).where(and(
      eq(workspaceAgents.tenantId, actor.tenantId),
      eq(workspaceAgents.enabled, true),
      inArray(workspaceAgents.profileKey, [...AGENT_IDS]),
    ));
    return { grants, approvals, events, connections, agents };
  });
  return {
    canManage: true,
    approverRoles: [...APPROVER_ROLES],
    approvalPermission: APPROVER_PERMISSION,
    integrationsEnabled: false,
    grants: result.grants.map((grant) => ({
      ...grant,
      agentName: isAgentId(grant.currentAgentProfile)
        ? AGENT_PROFILES[grant.currentAgentProfile].firstName
        : grant.agentName,
    })),
    approvals: result.approvals,
    events: result.events,
    connections: result.connections,
    agents: result.agents.map((agent) => ({
      ...agent,
      name: isAgentId(agent.profileKey) ? AGENT_PROFILES[agent.profileKey].firstName : agent.name,
    })),
  };
}

export async function grantExternalActionPermission(input: {
  workspaceId: string;
  workspaceAgentId: string;
  integration: unknown;
  service: unknown;
  operation: unknown;
}) {
  const descriptor = externalActionDescriptor(input.integration, input.service, input.operation);
  if (!descriptor) throw new ExternalActionGovernanceError("Opération inconnue.", "unknown_operation", 400);
  const { result } = await withActiveTenant(async (tx, actor) => {
    const role = await currentApproverRole(tx, actor);
    const [agent] = await tx.select({
      id: workspaceAgents.id,
      profileKey: workspaceAgents.profileKey,
    }).from(workspaceAgents).where(and(
      eq(workspaceAgents.tenantId, actor.tenantId),
      eq(workspaceAgents.workspaceId, input.workspaceId),
      eq(workspaceAgents.id, input.workspaceAgentId),
      eq(workspaceAgents.enabled, true),
    ));
    if (!agent || !(AGENT_IDS as readonly string[]).includes(agent.profileKey)) {
      throw new TenantAccessError();
    }
    const [created] = await tx.insert(externalActionGrants).values({
      tenantId: actor.tenantId,
      workspaceId: input.workspaceId,
      workspaceAgentId: agent.id,
      agentProfile: agent.profileKey,
      integration: descriptor.integration,
      service: descriptor.service,
      operation: descriptor.operation,
      level: descriptor.level,
      grantedByUserId: actor.userId,
    }).onConflictDoNothing().returning({ id: externalActionGrants.id });
    const [grant] = created
      ? [created]
      : await tx.select({ id: externalActionGrants.id }).from(externalActionGrants).where(and(
        eq(externalActionGrants.tenantId, actor.tenantId),
        eq(externalActionGrants.workspaceId, input.workspaceId),
        eq(externalActionGrants.workspaceAgentId, agent.id),
        eq(externalActionGrants.integration, descriptor.integration),
        eq(externalActionGrants.service, descriptor.service),
        eq(externalActionGrants.operation, descriptor.operation),
        isNull(externalActionGrants.revokedAt),
      )).limit(1);
    if (!grant) throw new Error("L’autorisation externe n’a pas été enregistrée.");
    if (created) {
      await writeEvent(tx, {
        tenantId: actor.tenantId,
        actorKind: "human",
        actorUserId: actor.userId,
        action: "permission_granted",
        outcome: "granted",
        metadata: {
          workspaceId: input.workspaceId,
          workspaceAgentId: agent.id,
          agentProfile: agent.profileKey,
          integration: descriptor.integration,
          service: descriptor.service,
          operation: descriptor.operation,
          level: descriptor.level,
          actorRole: role,
        },
      });
    }
    return { id: grant.id };
  });
  return result;
}

export async function revokeExternalActionPermission(grantId: string) {
  const { result } = await withActiveTenant(async (tx, actor) => {
    const role = await currentApproverRole(tx, actor);
    const [grant] = await tx.update(externalActionGrants).set({
      revokedAt: new Date(),
      revokedByUserId: actor.userId,
    }).where(and(
      eq(externalActionGrants.tenantId, actor.tenantId),
      eq(externalActionGrants.id, grantId),
      isNull(externalActionGrants.revokedAt),
    )).returning({
      id: externalActionGrants.id,
      workspaceId: externalActionGrants.workspaceId,
      workspaceAgentId: externalActionGrants.workspaceAgentId,
      integration: externalActionGrants.integration,
      service: externalActionGrants.service,
      operation: externalActionGrants.operation,
      level: externalActionGrants.level,
    });
    if (!grant) throw new TenantAccessError();
    await writeEvent(tx, {
      tenantId: actor.tenantId,
      actorKind: "human",
      actorUserId: actor.userId,
      action: "permission_revoked",
      outcome: "revoked",
      metadata: { ...grant, actorRole: role },
    });
    return { id: grant.id };
  });
  return result;
}

export async function proposeSensitiveExternalActionInTransaction(
  tx: TenantTransaction,
  capability: ExecutionCapability,
  runId: string,
  input: {
    integration: unknown;
    service: unknown;
    operation: unknown;
    parameters: unknown;
  },
) {
  const descriptor = externalActionDescriptor(input.integration, input.service, input.operation);
  if (!descriptor || descriptor.level === "read") throw new TenantAccessError();
  const { parameters, sha256 } = canonicalExternalActionParameters(input.parameters);
  const identity = await consumeAgentExecutionIdentity(tx, capability, runId);
  const [grant] = await tx.select({ id: externalActionGrants.id })
    .from(externalActionGrants).where(and(
      eq(externalActionGrants.tenantId, identity.tenantId),
      eq(externalActionGrants.workspaceId, identity.workspaceId),
      eq(externalActionGrants.workspaceAgentId, identity.agentId),
      eq(externalActionGrants.agentProfile, identity.agentProfile),
      eq(externalActionGrants.integration, descriptor.integration),
      eq(externalActionGrants.service, descriptor.service),
      eq(externalActionGrants.operation, descriptor.operation),
      eq(externalActionGrants.level, descriptor.level),
      isNull(externalActionGrants.revokedAt),
    )).for("share");
  if (!grant) throw new TenantAccessError();
  const [clock] = await tx.execute<{ expiresAt: Date | string }>(sql`
    select clock_timestamp() + (${EXTERNAL_APPROVAL_TTL_MS} * interval '1 millisecond') as "expiresAt"
  `);
  const expiresAt = databaseTimestamp(clock?.expiresAt);
  const [created] = await tx.insert(externalActionApprovals).values({
    tenantId: identity.tenantId,
    workspaceId: identity.workspaceId,
    missionId: identity.missionId,
    agentRunId: identity.runId,
    workspaceAgentId: identity.agentId,
    requestedByUserId: identity.requestingUserId,
    agentProfile: identity.agentProfile,
    integration: descriptor.integration,
    service: descriptor.service,
    operation: descriptor.operation,
    level: descriptor.level,
    parameters,
    payloadSha256: sha256,
    status: descriptor.level === "sensitive" ? "pending" : "draft",
    expiresAt,
  }).onConflictDoNothing().returning({
    id: externalActionApprovals.id,
    status: externalActionApprovals.status,
    expiresAt: externalActionApprovals.expiresAt,
  });
  const [approval] = created
    ? [created]
    : await tx.select({
      id: externalActionApprovals.id,
      status: externalActionApprovals.status,
      expiresAt: externalActionApprovals.expiresAt,
    }).from(externalActionApprovals).where(and(
      eq(externalActionApprovals.tenantId, identity.tenantId),
      eq(externalActionApprovals.workspaceId, identity.workspaceId),
      eq(externalActionApprovals.agentRunId, identity.runId),
      eq(externalActionApprovals.integration, descriptor.integration),
      eq(externalActionApprovals.service, descriptor.service),
      eq(externalActionApprovals.operation, descriptor.operation),
      eq(externalActionApprovals.payloadSha256, sha256),
      inArray(externalActionApprovals.status, ["draft", "pending", "approved", "consumed"]),
    )).limit(1);
  if (!approval) throw new Error("La demande d’approbation n’a pas été enregistrée.");
  if (created) {
    await writeEvent(tx, {
      tenantId: identity.tenantId,
      approvalId: approval.id,
      actorKind: "agent",
      actorAgentProfile: identity.agentProfile,
      action: descriptor.level === "sensitive" ? "approval_requested" : "action_drafted",
      outcome: descriptor.level === "sensitive" ? "pending_human_decision" : "stored_without_external_execution",
      metadata: {
        workspaceId: identity.workspaceId,
        missionId: identity.missionId,
        runId: identity.runId,
        agentId: identity.agentId,
        requestedByUserId: identity.requestingUserId,
        integration: descriptor.integration,
        service: descriptor.service,
        operation: descriptor.operation,
        level: descriptor.level,
        payloadSha256: sha256,
      },
    });
  }
  if (approval.status === "consumed") {
    throw new ExternalActionGovernanceError(
      "Cette opération a déjà consommé son autorisation dans ce run.",
      "approval_already_consumed",
      409,
    );
  }
  return { ...approval, payloadSha256: sha256 };
}

export async function decideExternalActionApprovalInTransaction(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  input: {
  approvalId: string;
  decision: "approve" | "reject";
  note?: string;
  },
) {
  const role = await currentApproverRole(tx, actor);
  const [approval] = await tx.select().from(externalActionApprovals).where(and(
    eq(externalActionApprovals.tenantId, actor.tenantId),
    eq(externalActionApprovals.id, input.approvalId),
  )).for("update").limit(1);
  if (!approval) throw new TenantAccessError();
  const now = await databaseClock(tx);
  if ((approval.status === "pending" || approval.status === "approved") &&
      approval.expiresAt <= now) {
    await tx.update(externalActionApprovals).set({ status: "expired" })
      .where(and(
        eq(externalActionApprovals.tenantId, actor.tenantId),
        eq(externalActionApprovals.id, approval.id),
      ));
    await writeEvent(tx, {
      tenantId: actor.tenantId,
      approvalId: approval.id,
      actorKind: "system",
      action: "approval_expired",
      outcome: "expired",
    });
    return { status: "expired" as const };
  }
  if (approval.status !== "pending") {
    throw new ExternalActionGovernanceError("Cette demande n’est plus en attente.", "approval_not_pending", 409);
  }
  if (input.decision === "approve") {
    const [grant] = await tx.select({ id: externalActionGrants.id })
      .from(externalActionGrants).where(and(
        eq(externalActionGrants.tenantId, actor.tenantId),
        eq(externalActionGrants.workspaceId, approval.workspaceId),
        eq(externalActionGrants.workspaceAgentId, approval.workspaceAgentId),
        eq(externalActionGrants.agentProfile, approval.agentProfile),
        eq(externalActionGrants.integration, approval.integration),
        eq(externalActionGrants.service, approval.service),
        eq(externalActionGrants.operation, approval.operation),
        eq(externalActionGrants.level, approval.level),
        isNull(externalActionGrants.revokedAt),
      )).for("share");
    if (!grant) {
      throw new ExternalActionGovernanceError(
        "L’autorisation de l’entreprise n’est plus active.",
        "permission_missing",
        409,
      );
    }
  }
  const nextStatus = input.decision === "approve" ? "approved" : "rejected";
  await tx.update(externalActionApprovals).set({
    status: nextStatus,
    decidedByUserId: actor.userId,
    deciderRole: role,
    deciderPermissions: [APPROVER_PERMISSION],
    decisionAt: now,
    decisionNote: input.note ?? null,
  }).where(and(
    eq(externalActionApprovals.tenantId, actor.tenantId),
    eq(externalActionApprovals.id, approval.id),
    eq(externalActionApprovals.status, "pending"),
  ));
  await writeEvent(tx, {
    tenantId: actor.tenantId,
    approvalId: approval.id,
    actorKind: "human",
    actorUserId: actor.userId,
    action: `approval_${input.decision === "approve" ? "approved" : "rejected"}`,
    outcome: nextStatus,
    metadata: { actorRole: role, permissions: [APPROVER_PERMISSION] },
  });
  return { status: nextStatus };
}

export async function decideExternalActionApproval(input: {
  approvalId: string;
  decision: "approve" | "reject";
  note?: string;
}) {
  const { result } = await withActiveTenant((tx, actor) =>
    decideExternalActionApprovalInTransaction(tx, actor, input),
  );
  return result;
}

export async function revokeExternalActionApprovalInTransaction(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  approvalId: string,
) {
  const role = await currentApproverRole(tx, actor);
  const [approval] = await tx.select().from(externalActionApprovals).where(and(
    eq(externalActionApprovals.tenantId, actor.tenantId),
    eq(externalActionApprovals.id, approvalId),
  )).for("update").limit(1);
  if (!approval) throw new TenantAccessError();
  const now = await databaseClock(tx);
  if (approval.status === "approved" && approval.expiresAt <= now) {
    await tx.update(externalActionApprovals).set({ status: "expired" })
      .where(and(
        eq(externalActionApprovals.tenantId, actor.tenantId),
        eq(externalActionApprovals.id, approval.id),
      ));
    await writeEvent(tx, {
      tenantId: actor.tenantId,
      approvalId: approval.id,
      actorKind: "system",
      action: "approval_expired",
      outcome: "expired",
    });
    return { status: "expired" as const };
  }
  if (approval.status !== "approved") {
    throw new ExternalActionGovernanceError(
      "Seule une approbation approuvée et inutilisée peut être révoquée.",
      "approval_not_revocable",
      409,
    );
  }
  await tx.update(externalActionApprovals).set({
    status: "revoked",
    revokedByUserId: actor.userId,
    revokedAt: now,
  }).where(and(
    eq(externalActionApprovals.tenantId, actor.tenantId),
    eq(externalActionApprovals.id, approval.id),
    eq(externalActionApprovals.status, "approved"),
  ));
  await writeEvent(tx, {
    tenantId: actor.tenantId,
    approvalId: approval.id,
    actorKind: "human",
    actorUserId: actor.userId,
    action: "approval_revoked",
    outcome: "revoked",
    metadata: { actorRole: role },
  });
  return { status: "revoked" as const };
}

export async function revokeExternalActionApproval(approvalId: string) {
  const { result } = await withActiveTenant((tx, actor) =>
    revokeExternalActionApprovalInTransaction(tx, actor, approvalId),
  );
  return result;
}

export async function consumeApprovedExternalActionInTransaction(
  tx: TenantTransaction,
  capability: ExecutionCapability,
  runId: string,
  approvalId: string,
  expectedParameters: unknown,
) {
  const identity = await consumeAgentExecutionIdentity(tx, capability, runId);
  const expected = canonicalExternalActionParameters(expectedParameters);
  const [approval] = await tx.select().from(externalActionApprovals).where(and(
    eq(externalActionApprovals.tenantId, identity.tenantId),
    eq(externalActionApprovals.id, approvalId),
    eq(externalActionApprovals.workspaceId, identity.workspaceId),
    eq(externalActionApprovals.missionId, identity.missionId),
    eq(externalActionApprovals.agentRunId, identity.runId),
    eq(externalActionApprovals.workspaceAgentId, identity.agentId),
    eq(externalActionApprovals.agentProfile, identity.agentProfile),
    eq(externalActionApprovals.requestedByUserId, identity.requestingUserId),
  )).for("update").limit(1);
  if (!approval) throw new TenantAccessError();
  const stored = canonicalExternalActionParameters(approval.parameters);
  const now = await databaseClock(tx);
  if ((approval.status === "approved" && approval.expiresAt <= now)) {
    await tx.update(externalActionApprovals).set({ status: "expired" })
      .where(and(
        eq(externalActionApprovals.id, approval.id),
        eq(externalActionApprovals.status, "approved"),
      ));
    await writeEvent(tx, {
      tenantId: identity.tenantId,
      approvalId: approval.id,
      actorKind: "system",
      action: "approval_expired",
      outcome: "expired",
    });
    return { consumed: false as const, reason: "expired" as const };
  }
  if (approval.status !== "approved" ||
      approval.level !== "sensitive" ||
      stored.sha256 !== approval.payloadSha256 ||
      expected.sha256 !== approval.payloadSha256) {
    throw new ExternalActionGovernanceError(
      "L’approbation est invalide, expirée ou ne correspond plus au contenu.",
      "approval_invalid",
      409,
    );
  }
  const [grant] = await tx.select({ id: externalActionGrants.id })
    .from(externalActionGrants).where(and(
      eq(externalActionGrants.tenantId, identity.tenantId),
      eq(externalActionGrants.workspaceId, identity.workspaceId),
      eq(externalActionGrants.workspaceAgentId, identity.agentId),
      eq(externalActionGrants.agentProfile, identity.agentProfile),
      eq(externalActionGrants.integration, approval.integration),
      eq(externalActionGrants.service, approval.service),
      eq(externalActionGrants.operation, approval.operation),
      eq(externalActionGrants.level, "sensitive"),
      isNull(externalActionGrants.revokedAt),
    )).for("update");
  if (!grant) {
    throw new ExternalActionGovernanceError(
      "L’autorisation de l’entreprise a été retirée.",
      "permission_revoked",
      409,
    );
  }
  const [consumed] = await tx.update(externalActionApprovals).set({
    status: "consumed",
    consumedAt: now,
    executionOutcome: "started",
  }).where(and(
    eq(externalActionApprovals.tenantId, identity.tenantId),
    eq(externalActionApprovals.id, approval.id),
    eq(externalActionApprovals.status, "approved"),
    gt(externalActionApprovals.expiresAt, now),
  )).returning({ id: externalActionApprovals.id });
  if (!consumed) {
    throw new ExternalActionGovernanceError("L’approbation a déjà été consommée.", "approval_consumed", 409);
  }
  await writeEvent(tx, {
    tenantId: identity.tenantId,
    approvalId: approval.id,
    actorKind: "agent",
    actorAgentProfile: identity.agentProfile,
    action: "approval_consumed",
    outcome: "authorization_consumed",
    metadata: { runId: identity.runId, payloadSha256: approval.payloadSha256 },
  });
  return {
    consumed: true as const,
    integration: approval.integration,
    service: approval.service,
    operation: approval.operation,
    parameters: approval.parameters,
    payloadSha256: approval.payloadSha256,
  };
}
