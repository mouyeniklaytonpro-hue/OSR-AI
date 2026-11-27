import type { missionTaskStatus } from "./db/schema";
import { MissionConflictError } from "./mission-lifecycle";

export type MissionTaskStatus = (typeof missionTaskStatus.enumValues)[number];

export function assertTaskCanBeClaimed(status: MissionTaskStatus): void {
  if (status === "succeeded") {
    throw new MissionConflictError("Cette sous-tâche est déjà terminée.");
  }
  if (status === "cancelled") {
    throw new MissionConflictError("Cette sous-tâche a été annulée.");
  }
  if (status === "blocked") {
    throw new MissionConflictError("Cette sous-tâche est bloquée.");
  }
  if (status === "running") {
    throw new MissionConflictError("Cette sous-tâche possède déjà une exécution active.");
  }
}

export function assertDependenciesSucceeded(
  statuses: readonly MissionTaskStatus[],
): void {
  if (statuses.some((status) => status !== "succeeded")) {
    throw new MissionConflictError(
      "Les dépendances de cette sous-tâche ne sont pas toutes terminées avec succès.",
    );
  }
}

export function expiredRunRecovery(
  status: string,
  leaseExpiresAt: Date | null,
  hasPersistedOutput: boolean,
  now: Date,
): "not-expired" | "retryable" | "manual-review" {
  if (
    status !== "running" ||
    leaseExpiresAt === null ||
    leaseExpiresAt.getTime() > now.getTime()
  ) {
    return "not-expired";
  }
  return hasPersistedOutput ? "manual-review" : "retryable";
}
