import { config as loadDotenv } from "dotenv";
import {
  AgentWorkerConfigurationError,
  parseAgentWorkerConfig,
} from "../lib/agent-worker";
import { closeDatabase } from "../lib/db/database";
import { runAgentTaskWorkerBatch } from "../lib/mission-service.server";
import { recordWorkerPulse } from "../lib/worker-health.server";

loadDotenv({ path: process.env.ENV_FILE ?? ".env.local" });

async function main() {
  const config = parseAgentWorkerConfig(process.env);
  const workerId = process.env.AGENT_WORKER_ID;
  if (workerId !== undefined && !/^[a-zA-Z0-9._-]{1,80}$/.test(workerId)) {
    throw new AgentWorkerConfigurationError("AGENT_WORKER_ID est invalide.");
  }
  if (workerId) await recordWorkerPulse(config.userId, config.tenantId, workerId, "running");
  const errors: unknown[] = [];
  let pending = Promise.resolve();
  const timer = workerId ? setInterval(() => {
    pending = pending.then(() => recordWorkerPulse(config.userId, config.tenantId, workerId, "running"))
      .catch((error: unknown) => { errors.push(error); });
  }, 30_000) : undefined;
  try {
    const summary = await runAgentTaskWorkerBatch(config);
    console.log(JSON.stringify(summary));
    if (summary.processed.some(({ status, retryAt }) => status === "failed" && !retryAt)) {
      process.exitCode = 1;
    }
  } catch (error) {
    errors.push(error);
  } finally {
    if (timer) clearInterval(timer);
    await pending;
  }
  if (workerId) {
    try {
      await recordWorkerPulse(config.userId, config.tenantId, workerId,
        errors.length || process.exitCode === 1 ? "failed" : "stopped");
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Le worker ou sa supervision a échoué.");
}

main()
  .catch((error: unknown) => {
    if (error instanceof AgentWorkerConfigurationError) {
      console.error(error.message);
    } else {
      const errorName = error instanceof Error ? error.name : "UnknownError";
      console.error(`agent-worker-failed:${errorName}`);
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabase();
  });
