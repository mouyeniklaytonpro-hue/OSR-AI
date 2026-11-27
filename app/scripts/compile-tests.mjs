import { rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = path.join(appRoot, "build-tests");
rmSync(outputDir, { recursive: true, force: true });

const result = spawnSync(
  process.execPath,
  ["node_modules/typescript/bin/tsc", "-p", "tsconfig.test.json"],
  { cwd: appRoot, stdio: "inherit" },
);
if (result.error) {
  console.error("TypeScript test compilation could not be started.");
  process.exit(1);
}
if (result.status !== 0) process.exit(result.status ?? 1);
