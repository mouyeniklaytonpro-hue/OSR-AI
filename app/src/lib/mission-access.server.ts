import "server-only";

import { and, eq, getTableColumns, sql } from "drizzle-orm";
import { TenantAccessError, type TenantMembershipContext, type TenantTransaction } from "./db/database";
import { missions, missionShares } from "./db/schema";
import { canAccessMission, canViewAllMissions } from "./mission-permissions";

export type MissionScope = { workspaceId: string; missionId: string };

export async function lockAuthorizedMission(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
  scope: MissionScope,
  access: "read" | "manage" | "validate",
) {
  const [mission] = await tx.select({
    ...getTableColumns(missions),
    result: canViewAllMissions(actor.role) ? missions.result : sql<unknown>`null`,
  }).from(missions).where(and(
    eq(missions.tenantId, actor.tenantId),
    eq(missions.workspaceId, scope.workspaceId),
    eq(missions.id, scope.missionId),
  )).for("update");
  if (!mission || !mission.lifecycle) throw new TenantAccessError();
  if (!canViewAllMissions(actor.role)) {
    const [share] = await tx.select().from(missionShares).where(and(
      eq(missionShares.tenantId, actor.tenantId),
      eq(missionShares.workspaceId, scope.workspaceId),
      eq(missionShares.missionId, scope.missionId),
      eq(missionShares.userId, actor.userId),
    ));
    if (!canAccessMission(actor.role, share, access)) throw new TenantAccessError();
  }
  return mission;
}
