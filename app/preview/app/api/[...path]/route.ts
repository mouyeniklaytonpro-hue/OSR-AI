import { NextResponse } from "next/server";

const workspaceId = "demo-workspace";
const missionId = "demo-mission";
const mission = {
  id: missionId, workspaceId, request: "Exemple fictif : préparer un lancement",
  objective: "Exemple fictif de mission", lifecycle: "in_progress", priority: "normal",
  createdAt: "2026-01-01T10:00:00.000Z", dueAt: null,
};
const task = {
  id: "demo-task", description: "Exemple fictif : préparer un brief",
  status: "succeeded", dueAt: null, blockedReason: null, nextAttemptAt: null,
  agent: { profileKey: "marketing-seo", name: "Alex" }, agentAvailable: true,
  agentPermissionsAvailable: false, dependencies: [], runs: [],
};
const missions = [
  mission,
  { ...mission, id: "demo-mission-2", request: "Exemple fictif : préparer une étude", objective: "Exemple fictif : étude de marché", dueAt: "2026-12-10T10:00:00.000Z" },
  { ...mission, id: "demo-mission-3", request: "Exemple fictif : organiser une formation", objective: "Exemple fictif : formation", dueAt: "2026-12-15T10:00:00.000Z" },
];
const tasks = [
  [task,
    { ...task, id: "demo-task-2", description: "Exemple fictif : préparer des contenus", status: "running", agent: { profileKey: "content-creative", name: "Lina" } },
    { ...task, id: "demo-task-3", description: "Exemple fictif : analyser les résultats", status: "pending", agent: { profileKey: "sales-analytics", name: "Elena" } }],
  [{ ...task, id: "demo-task-4", description: "Exemple fictif : étudier le marché", agent: { profileKey: "business-strategist", name: "Marcus" } }],
  [{ ...task, id: "demo-task-5", description: "Exemple fictif : organiser une session", status: "running", agent: { profileKey: "training-executive", name: "Yanis" } }],
];
const deliverables = [
  ["Plan de prospection", "Visuels", "Rapport"].map((title, index) => ({
    id: `demo-deliverable-${index + 1}`, title: `Exemple fictif : ${title}`,
    status: "draft", createdAt: mission.createdAt, required: false, versions: [], decisions: [], canReview: false,
  })),
  [],
  [],
];
const blocked = () => NextResponse.json(
  { error: "Action indisponible : prévisualisation locale en lecture seule." },
  { status: 403, headers: { "Cache-Control": "no-store" } },
);

export async function GET(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const route = path.join("/");
  const url = new URL(request.url);
  let data: unknown;
  if (route === "session") {
    data = {
      user: { id: "demo-user", name: "Visiteur démo", email: "demo@example.invalid", emailVerified: true },
      tenants: [{ id: "demo-tenant", name: "Entreprise fictive", slug: "demo", role: "member" }],
      activeTenantId: "demo-tenant", workspaces: [{ id: workspaceId, name: "Espace fictif" }],
    };
  } else if (route === "company-profile") {
    data = { id: "demo-company", name: "Entreprise fictive", services: ["Exemple fictif"], deliveryModel: "Démonstration" };
  } else if (route === "missions" && url.searchParams.get("workspaceId") === workspaceId) {
    const id = url.searchParams.get("missionId");
    const view = url.searchParams.get("view");
    const index = missions.findIndex((item) => item.id === id);
    if (!id && !view) data = missions;
    else if (index >= 0 && view === "supervision") data = { mission: missions[index], tasks: tasks[index], deliverables: deliverables[index], readyTaskIds: [], issues: [] };
    else if (index >= 0 && view === "deliverables") data = { deliverables: deliverables[index] };
    else return blocked();
  } else {
    return blocked();
  }
  return NextResponse.json(data, { headers: { "Cache-Control": "no-store", "X-OSR-Preview": "fictional-read-only" } });
}

export const POST = blocked;
export const PUT = blocked;
export const PATCH = blocked;
export const DELETE = blocked;
