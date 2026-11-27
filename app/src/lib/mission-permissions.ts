import type { agentPermission, agentPermissionFamily, tenantRole } from "./db/schema";
import type { AgentId } from "./agents";

type TenantRole = (typeof tenantRole.enumValues)[number];
export type AgentPermission = (typeof agentPermission.enumValues)[number];
export type AgentPermissionFamily = (typeof agentPermissionFamily.enumValues)[number];

export const AGENT_PERMISSION_FAMILIES: Readonly<Record<AgentPermission, AgentPermissionFamily>> = {
  read_mission: "data",
  read_contribution: "data",
  read_run: "data",
  read_deliverable: "data",
  read_version: "data",
  execute_task: "operational",
  prepare_contribution: "operational",
  request_resume: "operational",
  propose_reassignment: "operational",
  prepare_consolidation: "operational",
  manage_agent_permissions: "administrative",
  manage_shares: "administrative",
  manage_mission_access: "administrative",
  read_authorization_logs: "administrative",
};

export function canViewAllMissions(role: TenantRole): boolean {
  return role === "owner";
}

export function canAccessMission(
  role: TenantRole,
  share: { canValidate: boolean } | undefined,
  access: "read" | "manage" | "validate",
): boolean {
  if (role === "owner") return true;
  if (access === "manage" || !share) return false;
  return access === "read" || share.canValidate;
}

export function canReviewVersion(
  reviewerUserId: string,
  submitterUserId: string,
): boolean {
  return reviewerUserId !== submitterUserId;
}

export function canViewMissionVersion(
  role: TenantRole,
  hasExplicitShare: boolean,
): boolean {
  return role === "owner" || hasExplicitShare;
}

export function canExecuteAssignedTask(
  assignedAgentId: string | null,
  workspaceAgent: {
    id: string;
    profileKey: string;
    enabled: boolean;
  },
  requestedAgentId: AgentId,
): boolean {
  return (
    workspaceAgent.enabled &&
    assignedAgentId === workspaceAgent.id &&
    workspaceAgent.profileKey === requestedAgentId
  );
}
