import { AGENT_IDS, type AgentId } from "@/lib/agents";
import {
  OpenAIServiceError,
  runBusinessBrain,
} from "@/lib/openai-business-brain";
import {
  AuthenticationRequiredError,
  withActiveTenant,
} from "@/lib/auth-context.server";
import { TenantAccessError } from "@/lib/db/database";
import { getActiveCompanyProfile } from "@/lib/active-company.server";

const MAX_REQUEST_LENGTH = 4000;

function isAgentId(value: unknown): value is AgentId {
  return (
    typeof value === "string" &&
    (AGENT_IDS as readonly string[]).includes(value)
  );
}

export async function POST(request: Request) {
  try {
    await withActiveTenant(async () => undefined);
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) {
      return Response.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof TenantAccessError) {
      return Response.json({ error: error.message }, { status: 403 });
    }
    throw error;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Le corps de la requête doit être au format JSON valide." },
      { status: 400 },
    );
  }

  if (typeof body !== "object" || body === null) {
    return Response.json(
      { error: "Le format de la requête est invalide." },
      { status: 400 },
    );
  }

  const data = body as Record<string, unknown>;
  if (
    typeof data.message !== "string" ||
    !data.message.trim() ||
    data.message.length > MAX_REQUEST_LENGTH
  ) {
    return Response.json(
      {
        error: `Votre demande doit contenir entre 1 et ${MAX_REQUEST_LENGTH} caractères.`,
      },
      { status: 400 },
    );
  }

  if (
    data.preferredAgentId !== undefined &&
    !isAgentId(data.preferredAgentId)
  ) {
    return Response.json(
      { error: "L’agent sélectionné n’existe pas." },
      { status: 400 },
    );
  }

  try {
    const companyProfile = await getActiveCompanyProfile();
    const result = await runBusinessBrain(
      data.message,
      companyProfile,
      isAgentId(data.preferredAgentId) ? data.preferredAgentId : undefined,
    );

    return Response.json({
      answer: result.answer,
      mission: {
        primaryAgent: result.mission.primaryAgent,
        secondaryAgents: result.mission.secondaryAgents,
        selectedAgents: [
          result.mission.primaryAgent,
          ...result.mission.secondaryAgents,
        ],
        analysisMethod: result.mission.analysisMethod,
        analysisRationale: result.mission.analysisRationale,
        humanApproval: result.mission.humanApproval,
      },
    });
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) {
      return Response.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof TenantAccessError) {
      return Response.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof OpenAIServiceError) {
      return Response.json({ error: error.message }, { status: error.status });
    }

    return Response.json(
      { error: "Une erreur est survenue pendant la génération de la réponse." },
      { status: 502 },
    );
  }
}
