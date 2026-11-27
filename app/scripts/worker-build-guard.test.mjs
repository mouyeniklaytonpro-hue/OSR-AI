import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  getWorkerSourceFingerprint,
  isWorkerBuildCurrent,
} from "./worker-build-guard.mjs";

test("refuses a missing or stale compiled worker fingerprint", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "osr-worker-build-"));
  try {
    mkdirSync(path.join(root, "src"));
    mkdirSync(path.join(root, "build"));
    writeFileSync(path.join(root, "src/worker.ts"), "export const version = 1;");
    writeFileSync(path.join(root, "tsconfig.worker.json"), "{}");
    const build = path.join(root, "build");

    assert.equal(isWorkerBuildCurrent(root, build), false);
    writeFileSync(
      path.join(build, ".source-fingerprint"),
      getWorkerSourceFingerprint(root),
    );
    assert.equal(isWorkerBuildCurrent(root, build), true);

    writeFileSync(path.join(root, "src/worker.ts"), "export const version = 2;");
    assert.equal(isWorkerBuildCurrent(root, build), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
