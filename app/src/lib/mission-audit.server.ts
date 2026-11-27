import "server-only";

import { and, asc, eq } from "drizzle-orm";
import { withActiveTenant } from "./auth-context.server";
import { TenantAccessError, type TenantMembershipContext, type TenantTransaction } from "./db/database";
import { auditEvents, missionEvents } from "./db/schema";
import { lockAuthorizedMission, type MissionScope } from "./mission-access.server";

export async function readMissionAuditInTransaction(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: MissionScope,
) {
  if (actor.role !== "owner") throw new TenantAccessError();
  await lockAuthorizedMission(tx, actor, scope, "manage");
  const mission = await tx.select().from(missionEvents).where(and(
    eq(missionEvents.tenantId, actor.tenantId),
    eq(missionEvents.workspaceId, scope.workspaceId),
    eq(missionEvents.missionId, scope.missionId),
  )).orderBy(asc(missionEvents.createdAt), asc(missionEvents.id));
  const authorizations = await tx.select().from(auditEvents).where(and(
    eq(auditEvents.tenantId, actor.tenantId),
    eq(auditEvents.subjectType, "mission"),
    eq(auditEvents.subjectId, scope.missionId),
  )).orderBy(asc(auditEvents.createdAt), asc(auditEvents.id));
  return { mission, authorizations };
}

export async function readMissionAudit(scope: MissionScope) {
  const { result } = await withActiveTenant((tx, actor) =>
    readMissionAuditInTransaction(tx, actor, scope));
  return result;
}
