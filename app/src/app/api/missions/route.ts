import {
  AuthenticationRequiredError,
  withActiveTenant,
} from "@/lib/auth-context.server";
import { getApplicationBaseURL } from "@/lib/auth.server";
import { TenantAccessError } from "@/lib/db/database";
import {
  addMissionTask,
  createDeliverable,
  createMission,
  createMissionFromPlan,
  executeAssignedAgentTask,
  getMission,
  getMissionDeliverables,
  getMissionSupervision,
  listMissions,
  revokeMissionShare,
  reviewDeliverable,
  resumeReconciledAgentTask,
  setTaskBlock,
  shareMission,
  submitDeliverable,
  transitionMission,
  updateMissionSchedule,
} from "@/lib/mission-service.server";
import {
  OpenAIServiceError,
  planBusinessMission,
} from "@/lib/openai-business-brain";
import { getActiveCompanyProfile } from "@/lib/active-company.server";
import { missionLifecycle, missionPriority } from "@/lib/db/schema";
import { AGENT_IDS } from "@/lib/agents";
import { agentPermission } from "@/lib/db/schema";
import {
  grantAgentCapability,
  grantAgentContribution,
  grantCompleteAgentContribution,
  grantHumanVersionShare,
  listMissionAgentPermissions,
  revokeAgentCapability,
  revokeAgentContribution,
  revokeHumanVersionShare,
} from "@/lib/agent-permissions.server";
import { MissionConflictError } from "@/lib/mission-lifecycle";
import { inspectBlockedRun, recordRunReconciliation } from "@/lib/run-reconciliation.server";
import { logServerError } from "@/lib/mission-diagnostics";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const postOperations = new Set([
  "plan", "create", "execute_task", "reconcile_run", "resume_reconciled_run",
  "grant_version_share", "revoke_version_share", "grant_agent_capability",
  "revoke_agent_capability", "grant_agent_contribution", "grant_complete_agent_contribution",
  "revoke_agent_contribution", "share", "revoke_share", "add_task", "transition",
  "schedule", "block_task", "create_deliverable", "submit_deliverable", "review_deliverable",
]);

function text(value: unknown): string {
  if (typeof value !== "string") throw new TypeError("Une chaîne est requise.");
  return value;
}

function uuid(value: unknown): string {
  const result = text(value);
  if (!uuidPattern.test(result)) throw new TypeError("Identifiant invalide.");
  return result;
}

function bool(value: unknown): boolean {
  if (typeof value !== "boolean") throw new TypeError("Un booléen est requis.");
  return value;
}

function nullableDate(value: unknown): Date | null {
  if (value === null) return null;
  const date = new Date(text(value));
  if (!Number.isFinite(date.getTime())) throw new TypeError("Date invalide.");
  return date;
}

function errorResponse(error: unknown, operation: string): Response {
  if (error instanceof AuthenticationRequiredError) {
    return Response.json({ error: error.message }, { status: 401 });
  }
  if (error instanceof TenantAccessError) {
    return Response.json({ error: error.message }, { status: 403 });
  }
  if (error instanceof TypeError) {
    return Response.json({ error: error.message }, { status: 400 });
  }
  if (error instanceof MissionConflictError) {
    return Response.json({ error: error.message }, { status: 409 });
  }
  if (error instanceof OpenAIServiceError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  const reference = logServerError("/api/missions", operation, error);
  return Response.json({ error: "Impossible de traiter la mission.", reference }, { status: 500 });
}

export async function GET(request: Request) {
  let operation = "GET";
  try {
    const url = new URL(request.url);
    const workspaceId = uuid(url.searchParams.get("workspaceId"));
    if (!url.searchParams.has("missionId")) {
      operation = "GET list";
      if (url.searchParams.has("view")) {
        throw new TypeError("Une vue de mission nécessite un identifiant de mission.");
      }
      return Response.json(await listMissions(workspaceId), {
        headers: { "Cache-Control": "no-store" },
      });
    }
    const scope = {
      workspaceId,
      missionId: uuid(url.searchParams.get("missionId")),
    };
    const view = url.searchParams.get("view");
    if (view === "supervision") {
      operation = "GET supervision";
      return Response.json(await getMissionSupervision(scope), {
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (view === "deliverables") {
      operation = "GET deliverables";
      return Response.json(await getMissionDeliverables(scope), {
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (view === "agent_permissions") {
      operation = "GET agent_permissions";
      return Response.json(await listMissionAgentPermissions(scope), {
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (view === "run_reconciliation") {
      operation = "GET run_reconciliation";
      return Response.json(await inspectBlockedRun(scope, uuid(url.searchParams.get("runId"))), {
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (view !== null) throw new TypeError("Vue de mission inconnue.");
    operation = "GET detail";
    const mission = await getMission(scope);
    return Response.json(mission, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error, operation);
  }
}

export async function POST(request: Request) {
  let operation = "POST";
  try {
    if (request.headers.get("origin") !== getApplicationBaseURL()) {
      return Response.json({ error: "Origine non autorisée." }, { status: 403 });
    }
    const raw = await request.text();
    if (raw.length > 100_000) throw new TypeError("Requête trop volumineuse.");
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      throw new TypeError("La requête doit être un objet JSON valide.");
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new TypeError("La requête doit être un objet JSON.");
    }
    const body = value as Record<string, unknown>;
    const action = text(body.action);
    if (postOperations.has(action)) {
      operation = `POST ${action}`;
    }
    const workspaceId = uuid(body.workspaceId);
    if (action === "plan") {
      const { result: isOwner } = await withActiveTenant(async (_tx, actor) =>
        actor.role === "owner",
      );
      if (!isOwner) throw new TenantAccessError();

      const requestText = text(body.request);
      if (!requestText.trim() || requestText.length > 4000) {
        throw new TypeError("La demande doit contenir entre 1 et 4000 caractères.");
      }
      const companyProfile = await getActiveCompanyProfile();
      const plan = await planBusinessMission(requestText, companyProfile);
      const persisted = await createMissionFromPlan(workspaceId, plan);
      return Response.json({ ...persisted, plan }, { status: 201 });
    }
    if (action === "create") {
      const mission = await createMission({
        workspaceId,
        request: text(body.request),
        objective: text(body.objective),
      });
      return Response.json(mission, { status: 201 });
    }
    const scope = { workspaceId, missionId: uuid(body.missionId) };
    switch (action) {
      case "execute_task": {
        const allowed = new Set(["action", "workspaceId", "missionId", "taskId", "idempotencyKey"]);
        if (Object.keys(body).some((key) => !allowed.has(key))) {
          throw new TypeError("Paramètre d’exécution non autorisé.");
        }
        const result = await executeAssignedAgentTask(
          scope, uuid(body.taskId), uuid(body.idempotencyKey), { specialistsOnly: true },
        );
        return Response.json({
          runId: result.run.id, status: result.run.status, idempotentReplay: result.idempotentReplay,
        });
      }
      case "reconcile_run": {
        const classification = text(body.classification);
        const allowed = [
          "confirmed_result", "confirmed_failure", "provider_ambiguous",
          "human_intervention_required", "resume_authorized",
        ] as const;
        const selected = allowed.find((item) => item === classification);
        if (!selected) throw new TypeError("Classification invalide.");
        const evidenceKind = body.failureEvidenceKind === undefined ? undefined : text(body.failureEvidenceKind);
        if (evidenceKind !== undefined && evidenceKind !== "provider_confirmed_failure" &&
            evidenceKind !== "provider_confirmed_not_received") throw new TypeError("Type de preuve invalide.");
        const decision = await recordRunReconciliation(scope, {
          runId: uuid(body.runId), classification: selected,
          evidence: text(body.evidence), failureEvidenceKind: evidenceKind,
        });
        return Response.json(decision, { status: 201 });
      }
      case "resume_reconciled_run":
        return Response.json(await resumeReconciledAgentTask(scope, {
          previousRunId: uuid(body.runId), decisionId: uuid(body.decisionId),
        }), { status: 201 });
      case "grant_version_share": {
        const grant = await grantHumanVersionShare(scope, uuid(body.versionId), uuid(body.userId));
        return Response.json(grant, { status: 201 });
      }
      case "revoke_version_share":
        await revokeHumanVersionShare(scope, uuid(body.grantId));
        break;
      case "grant_agent_capability": {
        const permission = agentPermission.enumValues.find((item) => item === body.permission);
        if (!permission) throw new TypeError("Permission d’agent inconnue.");
        const grant = await grantAgentCapability(scope, uuid(body.beneficiaryAgentId), permission);
        return Response.json(grant, { status: 201 });
      }
      case "revoke_agent_capability":
        await revokeAgentCapability(scope, uuid(body.grantId));
        break;
      case "grant_agent_contribution": {
        const grant = await grantAgentContribution(scope, {
          beneficiaryAgentId: uuid(body.beneficiaryAgentId),
          runId: uuid(body.runId),
          versionId: body.versionId === null ? null : uuid(body.versionId),
        });
        return Response.json(grant, { status: 201 });
      }
      case "grant_complete_agent_contribution": {
        if (!Array.isArray(body.versionIds)) throw new TypeError("Les versions doivent être une liste explicite.");
        const grant = await grantCompleteAgentContribution(scope, {
          beneficiaryAgentId: uuid(body.beneficiaryAgentId),
          runId: uuid(body.runId),
          versionIds: body.versionIds.map(uuid),
        });
        return Response.json(grant, { status: 201 });
      }
      case "revoke_agent_contribution":
        await revokeAgentContribution(scope, uuid(body.grantId));
        break;
      case "share":
        await shareMission(scope, uuid(body.userId), bool(body.canValidate));
        break;
      case "revoke_share":
        await revokeMissionShare(scope, uuid(body.userId));
        break;
      case "add_task": {
        if (body.dependsOnTaskIds !== undefined && !Array.isArray(body.dependsOnTaskIds)) {
          throw new TypeError("Les dépendances doivent être une liste.");
        }
        const agentId = AGENT_IDS.find((id) => id === body.agentId);
        if (!agentId) throw new TypeError("Agent inconnu.");
        const result = await addMissionTask(scope, {
          description: text(body.description),
          agentId,
          dependsOnTaskIds: body.dependsOnTaskIds?.map(uuid),
          dueAt: body.dueAt === undefined ? undefined : nullableDate(body.dueAt) ?? undefined,
        });
        return Response.json(result.result, { status: 201 });
      }
      case "transition": {
        const status = text(body.status);
        const next = missionLifecycle.enumValues.find((item) => item === status);
        if (!next) throw new TypeError("Statut invalide.");
        await transitionMission(scope, next);
        break;
      }
      case "schedule": {
        const priority = text(body.priority);
        const next = missionPriority.enumValues.find((item) => item === priority);
        if (!next) throw new TypeError("Priorité invalide.");
        await updateMissionSchedule(scope, { dueAt: nullableDate(body.dueAt), priority: next });
        break;
      }
      case "block_task":
        await setTaskBlock(scope, uuid(body.taskId), body.reason === null ? null : text(body.reason));
        break;
      case "create_deliverable": {
        const result = await createDeliverable(scope, {
          title: text(body.title),
          taskId: body.taskId === undefined ? undefined : uuid(body.taskId),
          required: bool(body.required),
        });
        return Response.json(result.result, { status: 201 });
      }
      case "submit_deliverable": {
        const result = await submitDeliverable(scope, uuid(body.deliverableId), text(body.content));
        return Response.json(result.result, { status: 201 });
      }
      case "review_deliverable": {
        const decision = text(body.decision);
        if (decision !== "accepted" && decision !== "rejected" && decision !== "correction_requested") {
          throw new TypeError("Décision invalide.");
        }
        await reviewDeliverable(scope, uuid(body.deliverableId), decision, text(body.comment),
          body.versionId === undefined ? undefined : uuid(body.versionId));
        break;
      }
      default:
        throw new TypeError("Action de mission inconnue.");
    }
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error, operation);
  }
}
