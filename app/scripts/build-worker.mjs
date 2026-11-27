import { rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getWorkerSourceFingerprint } from "./worker-build-guard.mjs";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = path.join(appRoot, "build-worker");
rmSync(outputDir, { recursive: true, force: true });

const result = spawnSync(
  process.execPath,
  ["node_modules/typescript/bin/tsc", "-p", "tsconfig.worker.json"],
  { cwd: appRoot, stdio: "inherit" },
);
if (result.error) {
  console.error("Worker compilation could not be started.");
  process.exit(1);
}
if (result.status !== 0) process.exit(result.status ?? 1);

writeFileSync(
  path.join(outputDir, ".source-fingerprint"),
  getWorkerSourceFingerprint(appRoot),
);
