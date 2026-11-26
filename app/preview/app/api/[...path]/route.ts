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
const supervision = { mission, tasks: [task], deliverables: [], readyTaskIds: [], issues: [] };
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
    if (!id && !view) data = [mission];
    else if (id === missionId && view === "supervision") data = supervision;
    else if (id === missionId && view === "deliverables") data = { deliverables: [] };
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
