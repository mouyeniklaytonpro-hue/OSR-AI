import { config } from "dotenv";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { authorizeConfiguredDatabaseTarget } from "./db-target-guard.cjs";
import { isWorkerBuildCurrent } from "./worker-build-guard.mjs";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [worker = ""] = process.argv.slice(2);
const workerFiles = {
  once: "worker/agent-worker.js",
  supervise: "worker/worker-supervisor.js",
};
if (!Object.hasOwn(workerFiles, worker)) {
  console.error("Worker start blocked: operation is not recognized.");
  process.exit(1);
}

config({ path: process.env.ENV_FILE ?? ".env.local", quiet: true });
try {
  authorizeConfiguredDatabaseTarget("DATABASE_URL");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Worker start blocked.");
  process.exit(1);
}

const buildDirectory = path.join(appRoot, "build-worker");
if (!isWorkerBuildCurrent(appRoot, buildDirectory)) {
  console.error("Worker start blocked: compiled worker is missing or stale.");
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  [
    "--conditions=react-server",
    "--import",
    "./scripts/register-worker-aliases.mjs",
    path.join(buildDirectory, workerFiles[worker]),
  ],
  { cwd: appRoot, stdio: "inherit" },
);
if (result.error) {
  console.error("Worker could not be started.");
  process.exit(1);
}
process.exit(result.status ?? 1);
