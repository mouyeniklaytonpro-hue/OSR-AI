import { and, eq, isNull } from "drizzle-orm";
import { AGENT_IDS } from "@/lib/agents";
import {
  AuthenticationRequiredError,
  withActiveTenant,
} from "@/lib/auth-context.server";
import { getApplicationBaseURL } from "@/lib/auth.server";
import { TenantAccessError } from "@/lib/db/database";
import {
  googleAgentGrants,
  googleConnections,
  googleIntegrationAudit,
} from "@/lib/db/schema";
import {
  assertTenantAdmin,
  canGoogleServicePerform,
  GoogleIntegrationError,
  isGoogleOperation,
  isGoogleService,
  listGoogleIntegrationSnapshot,
  processGoogleRevocation,
  revokeGoogleConnection,
} from "@/lib/google-workspace.server";
import { logServerError } from "@/lib/mission-diagnostics";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const allowedOrigin = () => getApplicationBaseURL();

function isAgentId(value: unknown): value is (typeof AGENT_IDS)[number] {
  return typeof value === "string" && (AGENT_IDS as readonly string[]).includes(value);
}

function errorResponse(error: unknown, operation: string) {
  if (error instanceof AuthenticationRequiredError) {
    return Response.json({ error: error.message }, { status: 401 });
  }
  if (error instanceof TenantAccessError) {
    return Response.json({ error: error.message }, { status: 403 });
  }
  if (error instanceof GoogleIntegrationError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  const reference = logServerError("/api/integrations/google", operation, error);
  return Response.json({ error: "Impossible de traiter l’intégration Google.", reference }, { status: 500 });
}

export async function GET() {
  try {
    return Response.json(await listGoogleIntegrationSnapshot(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error, "GET");
  }
}

export async function POST(request: Request) {
  const operation = "POST";
  try {
    if (request.headers.get("origin") !== allowedOrigin()) {
      return Response.json({ error: "Origine non autorisée." }, { status: 403 });
    }
    const body: unknown = await request.json().catch(() => null);
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return Response.json({ error: "La requête doit être un objet JSON." }, { status: 400 });
    }
    const value = body as Record<string, unknown>;
    const action = value.action;
    await assertTenantAdmin();

    if (action === "grant") {
      if (typeof value.connectionId !== "string" || !uuidPattern.test(value.connectionId) ||
          !isAgentId(value.agentId) || !isGoogleService(value.service) ||
          !isGoogleOperation(value.operation) || !canGoogleServicePerform(value.service, value.operation)) {
        return Response.json({ error: "Les paramètres de permission sont invalides." }, { status: 400 });
      }
      const connectionId = value.connectionId;
      const agentId = value.agentId;
      const service = value.service;
      const grantOperation = value.operation;
      const { result } = await withActiveTenant(async (tx, actor) => {
        const [connection] = await tx.select({
          id: googleConnections.id,
          scopes: googleConnections.scopes,
          status: googleConnections.status,
        }).from(googleConnections).where(and(
          eq(googleConnections.tenantId, actor.tenantId),
          eq(googleConnections.id, connectionId),
        )).for("update");
        if (!connection) throw new TenantAccessError();
        if (connection.status !== "active") {
          throw new GoogleIntegrationError("Cette connexion Google n’est pas active.", "connection_not_active", 409);
        }
        const requiredScope = service === "calendar"
          ? "https://www.googleapis.com/auth/calendar.events.readonly"
          : service === "gmail"
            ? "https://www.googleapis.com/auth/gmail.readonly"
            : null;
        if (!requiredScope || !connection.scopes.includes(requiredScope)) {
          throw new GoogleIntegrationError("La connexion ne possède pas le scope requis.", "required_scope_missing", 409);
        }
        const [grant] = await tx.insert(googleAgentGrants).values({
          tenantId: actor.tenantId,
          connectionId: connection.id,
          agentId,
          service,
          operation: grantOperation,
          grantedByUserId: actor.userId,
        }).onConflictDoNothing().returning({ id: googleAgentGrants.id });
        if (!grant) {
          const [existing] = await tx.select({ id: googleAgentGrants.id }).from(googleAgentGrants).where(and(
            eq(googleAgentGrants.tenantId, actor.tenantId),
            eq(googleAgentGrants.connectionId, connection.id),
            eq(googleAgentGrants.agentId, agentId),
            eq(googleAgentGrants.service, service),
            eq(googleAgentGrants.operation, grantOperation),
            isNull(googleAgentGrants.revokedAt),
          ));
          return existing ?? null;
        }
        await tx.insert(googleIntegrationAudit).values({
          tenantId: actor.tenantId,
          connectionId: connection.id,
          actorUserId: actor.userId,
          agentId,
          service,
          operation: grantOperation,
          action: "agent_permission_granted",
          outcome: "success",
        });
        return grant;
      });
      return Response.json(result, { status: 201 });
    }

    if (action === "revoke_grant") {
      if (typeof value.grantId !== "string" || !uuidPattern.test(value.grantId)) {
        return Response.json({ error: "Identifiant d’autorisation invalide." }, { status: 400 });
      }
      const { result } = await withActiveTenant(async (tx, actor) => {
        const [grant] = await tx.update(googleAgentGrants).set({
          revokedAt: new Date(),
          revokedByUserId: actor.userId,
        }).where(and(
          eq(googleAgentGrants.tenantId, actor.tenantId),
          eq(googleAgentGrants.id, value.grantId as string),
          isNull(googleAgentGrants.revokedAt),
        )).returning();
        if (!grant) throw new TenantAccessError();
        await tx.insert(googleIntegrationAudit).values({
          tenantId: actor.tenantId,
          connectionId: grant.connectionId,
          actorUserId: actor.userId,
          agentId: grant.agentId,
          service: grant.service,
          operation: grant.operation,
          action: "agent_permission_revoked",
          outcome: "success",
        });
        return { id: grant.id };
      });
      return Response.json(result);
    }

    if (action === "revoke_connection") {
      if (typeof value.connectionId !== "string" || !uuidPattern.test(value.connectionId)) {
        return Response.json({ error: "Identifiant de connexion invalide." }, { status: 400 });
      }
      const connection = await revokeGoogleConnection(value.connectionId);
      return Response.json({ ok: true, remoteRevocation: connection.remoteRevocation });
    }

    if (action === "retry_revocation") {
      if (typeof value.connectionId !== "string" || !uuidPattern.test(value.connectionId)) {
        return Response.json({ error: "Identifiant de connexion invalide." }, { status: 400 });
      }
      return Response.json(await processGoogleRevocation(value.connectionId));
    }

    if (action === "test_connection") {
      throw new GoogleIntegrationError("Le test de connexion est temporairement désactivé.", "connection_test_unavailable", 503);
    }

    return Response.json({ error: "Action d’intégration inconnue." }, { status: 400 });
  } catch (error) {
    return errorResponse(error, operation);
  }
}
