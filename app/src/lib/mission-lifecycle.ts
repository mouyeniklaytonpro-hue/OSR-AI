import type { missionLifecycle } from "./db/schema";

export type MissionLifecycle = (typeof missionLifecycle.enumValues)[number];

export class MissionConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MissionConflictError";
  }
}

const transitions: Record<MissionLifecycle, readonly MissionLifecycle[]> = {
  draft: ["assigned", "archived"],
  assigned: ["in_progress", "waiting", "blocked", "archived"],
  in_progress: ["waiting", "blocked", "in_review"],
  waiting: ["in_progress", "blocked", "archived"],
  blocked: ["in_progress", "waiting", "archived"],
  in_review: ["in_progress", "completed"],
  completed: ["in_progress", "delivered"],
  delivered: ["archived"],
  archived: [],
};

export function assertMissionTransition(
  from: MissionLifecycle,
  to: MissionLifecycle,
  deliverables: readonly { required: boolean; status: string }[],
): void {
  if (!transitions[from].includes(to)) {
    throw new MissionConflictError(`Transition de mission interdite : ${from} → ${to}.`);
  }
  if (
    (to === "completed" || to === "delivered") &&
    deliverables.some((item) => item.required && item.status !== "accepted")
  ) {
    throw new MissionConflictError("Tous les livrables obligatoires doivent être acceptés.");
  }
  if (to === "in_review" && !deliverables.some((item) => item.status === "submitted")) {
    throw new MissionConflictError("Un livrable soumis est nécessaire pour demander une validation.");
  }
}
