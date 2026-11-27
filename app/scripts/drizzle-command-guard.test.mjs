import assert from "node:assert/strict";
import { test } from "node:test";
import { validateDrizzleCommand } from "./drizzle-command-guard.mjs";

test("allows only local generation, checking, and guarded migration commands", () => {
  for (const command of ["generate", "check", "migrate"]) {
    assert.doesNotThrow(() => validateDrizzleCommand(command));
  }
});

test("refuses direct schema-changing and introspection commands", () => {
  for (const command of ["push", "drop", "studio", "introspect", "unknown"]) {
    assert.throws(
      () => validateDrizzleCommand(command),
      /Drizzle command is not permitted/,
    );
  }
});

test("refuses alternate config and connection options", () => {
  for (const args of [
    ["--config", "other.config.ts"],
    ["-c", "other.config.ts"],
    ["--config=other.config.ts"],
    ["--url", "postgres://other"],
    ["--schema", "other-schema.ts"],
    ["--force"],
  ]) {
    assert.throws(
      () => validateDrizzleCommand("migrate", args),
      /Drizzle (configuration overrides|CLI options) are not permitted/,
    );
  }
});
