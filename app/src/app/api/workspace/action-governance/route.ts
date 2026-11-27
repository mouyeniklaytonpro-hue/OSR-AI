import { connection } from "next/server";
import {
  AuthenticationRequiredError,
} from "@/lib/auth-context.server";
import { getApplicationBaseURL } from "@/lib/auth.server";
import { TenantAccessError } from "@/lib/db/database";
import {
  decideExternalActionApproval,
  ExternalActionGovernanceError,
  grantExternalActionPermission,
  listExternalActionGovernanceSnapshot,
  revokeExternalActionApproval,
  revokeExternalActionPermission,
} from "@/lib/external-action-governance.server";
import { logServerError } from "@/lib/mission-diagnostics";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function errorResponse(error: unknown, operation: string) {
  if (error instanceof AuthenticationRequiredError) {
    return Response.json({ error: error.message }, { status: 401 });
  }
  if (error instanceof TenantAccessError) {
    return Response.json({ error: error.message }, { status: 403 });
  }
  if (error instanceof ExternalActionGovernanceError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  if (error instanceof TypeError) {
    return Response.json({ error: error.message }, { status: 400 });
  }
  const reference = logServerError("/api/workspace/action-governance", operation, error);
  return Response.json({ error: "Impossible de traiter la gouvernance des actions.", reference }, { status: 500 });
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]) {
  return Object.keys(value).every((key) => allowed.includes(key));
}

export async function GET() {
  await connection();
  try {
    return Response.json(await listExternalActionGovernanceSnapshot(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error, "GET");
  }
}

export async function POST(request: Request) {
  try {
    if (request.headers.get("origin") !== getApplicationBaseURL()) {
      return Response.json({ error: "Origine non autorisée." }, { status: 403 });
    }
    const body: unknown = await request.json().catch(() => null);
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return Response.json({ error: "La requête doit être un objet JSON." }, { status: 400 });
    }
    const value = body as Record<string, unknown>;
    if (typeof value.action !== "string") {
      return Response.json({ error: "Action de gouvernance invalide." }, { status: 400 });
    }

    if (value.action === "grant_permission") {
      if (!hasOnlyKeys(value, ["action", "workspaceId", "workspaceAgentId", "integration", "service", "operation"]) ||
          typeof value.workspaceId !== "string" || !uuidPattern.test(value.workspaceId) ||
          typeof value.workspaceAgentId !== "string" || !uuidPattern.test(value.workspaceAgentId)) {
        return Response.json({ error: "Les paramètres de permission sont invalides." }, { status: 400 });
      }
      return Response.json(await grantExternalActionPermission({
        workspaceId: value.workspaceId,
        workspaceAgentId: value.workspaceAgentId,
        integration: value.integration,
        service: value.service,
        operation: value.operation,
      }), { status: 201 });
    }

    if (value.action === "revoke_permission") {
      if (!hasOnlyKeys(value, ["action", "grantId"]) ||
          typeof value.grantId !== "string" || !uuidPattern.test(value.grantId)) {
        return Response.json({ error: "Identifiant de permission invalide." }, { status: 400 });
      }
      return Response.json(await revokeExternalActionPermission(value.grantId));
    }

    if (value.action === "approve" || value.action === "reject") {
      if (!hasOnlyKeys(value, ["action", "approvalId", "note"]) ||
          typeof value.approvalId !== "string" || !uuidPattern.test(value.approvalId) ||
          (value.note !== undefined && (typeof value.note !== "string" || value.note.length > 1000))) {
        return Response.json({ error: "Les paramètres de décision sont invalides." }, { status: 400 });
      }
      return Response.json(await decideExternalActionApproval({
        approvalId: value.approvalId,
        decision: value.action === "approve" ? "approve" : "reject",
        note: typeof value.note === "string" ? value.note : undefined,
      }));
    }

    if (value.action === "revoke_approval") {
      if (!hasOnlyKeys(value, ["action", "approvalId"]) ||
          typeof value.approvalId !== "string" || !uuidPattern.test(value.approvalId)) {
        return Response.json({ error: "Identifiant d’approbation invalide." }, { status: 400 });
      }
      return Response.json(await revokeExternalActionApproval(value.approvalId));
    }

    return Response.json({ error: "Action de gouvernance inconnue." }, { status: 400 });
  } catch (error) {
    return errorResponse(error, "POST");
  }
}
