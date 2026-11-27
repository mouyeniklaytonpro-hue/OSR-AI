export const MAX_AGENT_WORKER_BATCH_SIZE = 10;
export const MAX_AGENT_RUN_ATTEMPTS = 3;
export const AGENT_RUN_LEASE_MS = 5 * 60 * 1000;

export interface AgentWorkerConfig {
  tenantId: string;
  userId: string;
  maxTasks: number;
  enableJarvisConsolidation?: boolean;
}

export class AgentWorkerConfigurationError extends TypeError {
  constructor(message: string) {
    super(message);
    this.name = "AgentWorkerConfigurationError";
  }
}

export function retryDelayMs(attempt: number): number {
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new TypeError("Le numéro de tentative doit être positif.");
  }
  return Math.min(30_000 * 2 ** (attempt - 1), 15 * 60_000);
}

export function parseAgentWorkerConfig(
  env: Readonly<Record<string, string | undefined>>,
): AgentWorkerConfig {
  const tenantId = env.AGENT_WORKER_TENANT_ID;
  const userId = env.AGENT_WORKER_USER_ID;
  const maxTasksValue = env.AGENT_WORKER_MAX_TASKS ?? "1";
  const maxTasks = Number(maxTasksValue);
  const jarvisEnabled = env.AGENT_WORKER_JARVIS_CONSOLIDATION ?? "false";
  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  if (!tenantId || !uuidPattern.test(tenantId)) {
    throw new AgentWorkerConfigurationError("AGENT_WORKER_TENANT_ID doit être un UUID valide.");
  }
  if (!userId || !uuidPattern.test(userId)) {
    throw new AgentWorkerConfigurationError("AGENT_WORKER_USER_ID doit être un UUID valide.");
  }
  if (
    !Number.isInteger(maxTasks) ||
    maxTasks < 1 ||
    maxTasks > MAX_AGENT_WORKER_BATCH_SIZE
  ) {
    throw new AgentWorkerConfigurationError(
      `AGENT_WORKER_MAX_TASKS doit être compris entre 1 et ${MAX_AGENT_WORKER_BATCH_SIZE}.`,
    );
  }
  if (jarvisEnabled !== "true" && jarvisEnabled !== "false") {
    throw new AgentWorkerConfigurationError("AGENT_WORKER_JARVIS_CONSOLIDATION doit valoir true ou false.");
  }
  if (!env.DATABASE_URL) {
    throw new AgentWorkerConfigurationError("DATABASE_URL est requis pour le worker.");
  }
  if (!env.OPENAI_API_KEY) {
    throw new AgentWorkerConfigurationError("OPENAI_API_KEY est requis pour le worker.");
  }

  return { tenantId, userId, maxTasks, enableJarvisConsolidation: jarvisEnabled === "true" };
}
