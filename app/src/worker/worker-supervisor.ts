import { config as loadDotenv } from "dotenv";
import { closeDatabase } from "../lib/db/database";
import { scanWorkerHealth } from "../lib/worker-health.server";

loadDotenv({ path: process.env.ENV_FILE ?? ".env.local" });

async function main() {
  const userId = process.env.AGENT_WORKER_USER_ID;
  const tenantId = process.env.AGENT_WORKER_TENANT_ID;
  const workerId = process.env.AGENT_WORKER_ID;
  if (!userId || !tenantId || !workerId) {
    throw new TypeError("La supervision exige les identifiants du tenant, du propriétaire et du worker.");
  }
  const result = await scanWorkerHealth(userId, tenantId, workerId, {
    heartbeatTimeoutMs: Number(process.env.WORKER_HEARTBEAT_TIMEOUT_MS ?? "120000"),
    backlogThreshold: Number(process.env.WORKER_BACKLOG_THRESHOLD ?? "5"),
  });
  console.log(JSON.stringify({ tenantId, workerId, alerts: result }));
}

main().catch((error: unknown) => {
  console.error(`worker-supervisor-failed:${error instanceof Error ? error.name : "UnknownError"}`);
  process.exitCode = 1;
}).finally(async () => {
  await closeDatabase();
});
