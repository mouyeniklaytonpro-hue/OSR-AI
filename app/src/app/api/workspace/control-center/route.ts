import { and, countDistinct, desc, eq, inArray } from "drizzle-orm";
import { connection, NextResponse } from "next/server";
import { AGENT_IDS } from "@/lib/agents";
import {
  AuthenticationRequiredError,
  withActiveTenant,
} from "@/lib/auth-context.server";
import { TenantAccessError } from "@/lib/db/database";
import { canViewAllMissions } from "@/lib/mission-permissions";
import { logServerError } from "@/lib/mission-diagnostics";
import {
  agentRuns,
  missionApprovals,
  missions,
  workspaceAgents,
} from "@/lib/db/schema";

const openMissionStatuses = ["pending", "running", "awaiting_approval"] as const;

export async function GET() {
  await connection();

  try {
    const { result } = await withActiveTenant(async (transaction, membership) => {
      if (!canViewAllMissions(membership.role)) {
        throw new TenantAccessError();
      }

      const missionRows = await transaction
        .select({
          id: missions.id,
          request: missions.request,
          objective: missions.objective,
          status: missions.status,
          createdAt: missions.createdAt,
          agentId: workspaceAgents.profileKey,
        })
        .from(missions)
        .innerJoin(
          agentRuns,
          and(
            eq(agentRuns.tenantId, missions.tenantId),
            eq(agentRuns.workspaceId, missions.workspaceId),
            eq(agentRuns.missionId, missions.id),
          ),
        )
        .innerJoin(
          workspaceAgents,
          and(
            eq(workspaceAgents.tenantId, agentRuns.tenantId),
            eq(workspaceAgents.workspaceId, agentRuns.workspaceId),
            eq(workspaceAgents.id, agentRuns.workspaceAgentId),
          ),
        )
        .where(
          and(
            eq(missions.tenantId, membership.tenantId),
            inArray(workspaceAgents.profileKey, AGENT_IDS),
            inArray(missions.status, openMissionStatuses),
          ),
        )
        .orderBy(desc(missions.createdAt))
        .limit(100);

      const missionCounts = await transaction
        .select({
          agentId: workspaceAgents.profileKey,
          count: countDistinct(missions.id),
        })
        .from(missions)
        .innerJoin(
          agentRuns,
          and(
            eq(agentRuns.tenantId, missions.tenantId),
            eq(agentRuns.workspaceId, missions.workspaceId),
            eq(agentRuns.missionId, missions.id),
          ),
        )
        .innerJoin(
          workspaceAgents,
          and(
            eq(workspaceAgents.tenantId, agentRuns.tenantId),
            eq(workspaceAgents.workspaceId, agentRuns.workspaceId),
            eq(workspaceAgents.id, agentRuns.workspaceAgentId),
          ),
        )
        .where(
          and(
            eq(missions.tenantId, membership.tenantId),
            inArray(workspaceAgents.profileKey, AGENT_IDS),
            inArray(missions.status, openMissionStatuses),
          ),
        )
        .groupBy(workspaceAgents.profileKey);

      const approvalCounts = await transaction
        .select({
          agentId: workspaceAgents.profileKey,
          count: countDistinct(missionApprovals.id),
        })
        .from(missionApprovals)
        .innerJoin(
          missions,
          and(
            eq(missions.tenantId, missionApprovals.tenantId),
            eq(missions.workspaceId, missionApprovals.workspaceId),
            eq(missions.id, missionApprovals.missionId),
          ),
        )
        .innerJoin(
          agentRuns,
          and(
            eq(agentRuns.tenantId, missions.tenantId),
            eq(agentRuns.workspaceId, missions.workspaceId),
            eq(agentRuns.missionId, missions.id),
          ),
        )
        .innerJoin(
          workspaceAgents,
          and(
            eq(workspaceAgents.tenantId, agentRuns.tenantId),
            eq(workspaceAgents.workspaceId, agentRuns.workspaceId),
            eq(workspaceAgents.id, agentRuns.workspaceAgentId),
          ),
        )
        .where(
          and(
            eq(missionApprovals.tenantId, membership.tenantId),
            eq(missionApprovals.status, "pending"),
            inArray(workspaceAgents.profileKey, AGENT_IDS),
          ),
        )
        .groupBy(workspaceAgents.profileKey);

      const approvalRows = await transaction
        .select({
          id: missionApprovals.id,
          missionId: missions.id,
          request: missions.request,
          reason: missionApprovals.reason,
          createdAt: missionApprovals.createdAt,
          agentId: workspaceAgents.profileKey,
        })
        .from(missionApprovals)
        .innerJoin(
          missions,
          and(
            eq(missions.tenantId, missionApprovals.tenantId),
            eq(missions.workspaceId, missionApprovals.workspaceId),
            eq(missions.id, missionApprovals.missionId),
          ),
        )
        .innerJoin(
          agentRuns,
          and(
            eq(agentRuns.tenantId, missions.tenantId),
            eq(agentRuns.workspaceId, missions.workspaceId),
            eq(agentRuns.missionId, missions.id),
          ),
        )
        .innerJoin(
          workspaceAgents,
          and(
            eq(workspaceAgents.tenantId, agentRuns.tenantId),
            eq(workspaceAgents.workspaceId, agentRuns.workspaceId),
            eq(workspaceAgents.id, agentRuns.workspaceAgentId),
          ),
        )
        .where(
          and(
            eq(missionApprovals.tenantId, membership.tenantId),
            eq(missionApprovals.status, "pending"),
            inArray(workspaceAgents.profileKey, AGENT_IDS),
          ),
        )
        .orderBy(desc(missionApprovals.createdAt))
        .limit(100);

      return {
        missions: missionRows.filter(
          (mission, index, rows) =>
            rows.findIndex(
              (candidate) =>
                candidate.id === mission.id &&
                candidate.agentId === mission.agentId,
            ) === index,
        ),
        openMissionCounts: Object.fromEntries(
          missionCounts.map(({ agentId, count }) => [agentId, count]),
        ),
        pendingApprovalCounts: Object.fromEntries(
          approvalCounts.map(({ agentId, count }) => [agentId, count]),
        ),
        pendingApprovals: approvalRows.filter(
          (approval, index, rows) =>
            rows.findIndex(
              (candidate) =>
                candidate.id === approval.id &&
                candidate.agentId === approval.agentId,
            ) === index,
        ),
        availability: {
          missionPriority: false,
          missionDueDate: false,
          unreadNotifications: false,
          integrations: false,
          automations: false,
        },
      };
    });

    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof TenantAccessError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    const reference = logServerError("/api/workspace/control-center", "GET", error);
    return NextResponse.json({ error: "Impossible de charger le centre de pilotage.", reference }, { status: 500 });
  }
}
