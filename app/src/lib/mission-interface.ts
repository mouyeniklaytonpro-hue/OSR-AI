import type { MissionLifecycle } from "./mission-lifecycle";

export const missionLabels: Record<MissionLifecycle, string> = {
  draft: "Brouillon",
  assigned: "Attribuée",
  in_progress: "En cours",
  waiting: "En attente",
  blocked: "Bloquée",
  in_review: "En validation",
  completed: "Terminée",
  delivered: "Livrée",
  archived: "Archivée",
};

export const taskLabels = {
  pending: "En attente",
  running: "En cours",
  succeeded: "Terminée",
  failed: "Échouée",
  blocked: "Bloquée",
  cancelled: "Annulée",
} as const;

export function missionIsFinished(lifecycle: MissionLifecycle): boolean {
  return lifecycle === "completed" || lifecycle === "delivered" || lifecycle === "archived";
}

export function missionIsOverdue(
  mission: { lifecycle: MissionLifecycle; dueAt: string | null }, now: number,
): boolean {
  return !missionIsFinished(mission.lifecycle) && mission.dueAt !== null &&
    Date.parse(mission.dueAt) < now;
}

export type MissionFilter = "all" | "waiting" | "in_progress" | "finished" | "blocked" | "overdue";
export type MissionColumn = "todo" | "waiting" | "in_progress" | "review" | "finished";

export function missionMatchesFilter(
  mission: { lifecycle: MissionLifecycle; dueAt: string | null },
  filter: MissionFilter,
  now: number,
): boolean {
  switch (filter) {
    case "all": return true;
    case "waiting": return mission.lifecycle === "waiting";
    case "in_progress": return mission.lifecycle === "in_progress";
    case "finished": return missionIsFinished(mission.lifecycle);
    case "blocked": return mission.lifecycle === "blocked";
    case "overdue": return missionIsOverdue(mission, now);
  }
}

export function missionColumn(lifecycle: MissionLifecycle): MissionColumn {
  switch (lifecycle) {
    case "draft":
    case "assigned": return "todo";
    case "waiting":
    case "blocked": return "waiting";
    case "in_progress": return "in_progress";
    case "in_review": return "review";
    case "completed":
    case "delivered":
    case "archived": return "finished";
  }
}

export function serverErrorReference(payload: unknown): string | null {
  return typeof payload === "object" && payload !== null &&
    "reference" in payload && typeof payload.reference === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.reference)
    ? payload.reference : null;
}

export async function missionRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, cache: "no-store" });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("La réponse du serveur de missions est illisible.");
  }
  if (!response.ok) {
    if (response.status >= 500) {
      const errorReference = serverErrorReference(payload);
      const reference = errorReference ? ` Référence : ${errorReference}.` : "";
      throw new Error(`Impossible de traiter la mission (HTTP ${response.status}). Consultez les journaux serveur.${reference}`);
    }
    const message = typeof payload === "object" && payload !== null &&
      "error" in payload && typeof payload.error === "string"
      ? payload.error : "Impossible de traiter la demande de mission.";
    throw new Error(message);
  }
  return payload as T;
}
