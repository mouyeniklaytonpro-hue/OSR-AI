import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

export function getWorkerSourceFingerprint(appRoot) {
  const sourceRoot = path.join(appRoot, "src");
  const files = [];
  function collect(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) collect(fullPath);
      else files.push(fullPath);
    }
  }
  collect(sourceRoot);
  files.push(path.join(appRoot, "tsconfig.worker.json"));

  const hash = createHash("sha256");
  for (const file of files.sort()) {
    hash.update(path.relative(appRoot, file));
    hash.update(readFileSync(file));
  }
  return hash.digest("hex");
}

export function isWorkerBuildCurrent(appRoot, buildDirectory) {
  try {
    return readFileSync(path.join(buildDirectory, ".source-fingerprint"), "utf8") ===
      getWorkerSourceFingerprint(appRoot);
  } catch {
    return false;
  }
}
