import { AGENT_IDS } from "./agents";

export function isExecutionIdentityEligible(input: {
  actorIsOwner: boolean;
  creatorIsOwner: boolean;
  missionInProgress: boolean;
  agentId: string;
  assignedAgentId: string | null;
  agentProfile: string;
  agentEnabled: boolean;
  taskStatus: string;
  runStatus: string;
  leaseExpiresAt: number;
  now: number;
  permissionsComplete: boolean;
}): boolean {
  return input.actorIsOwner && input.creatorIsOwner && input.missionInProgress &&
    input.agentEnabled && input.agentId === input.assignedAgentId &&
    (AGENT_IDS as readonly string[]).includes(input.agentProfile) &&
    input.taskStatus === "running" && input.runStatus === "running" &&
    input.leaseExpiresAt > input.now && input.permissionsComplete;
}
