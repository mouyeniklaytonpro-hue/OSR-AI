import { config } from "dotenv";
import {
  authorizeConfiguredDatabaseTarget,
  getDatabaseTargetId,
} from "./db-target-guard.cjs";

const [operation] = process.argv.slice(2);
const operationConfig = {
  runtime: { variableName: "DATABASE_URL", envFile: ".env.local" },
  migration: { variableName: "DATABASE_MIGRATION_URL", envFile: ".env.local" },
  test: { variableName: "TEST_DATABASE_URL", envFile: ".env.test" },
  "identify-migration": {
    variableName: "DATABASE_MIGRATION_URL",
    envFile: ".env.local",
  },
  "identify-test": {
    variableName: "TEST_DATABASE_URL",
    envFile: ".env.test",
  },
};
const selectedOperation = Object.hasOwn(operationConfig, operation)
  ? operationConfig[operation]
  : undefined;

if (!selectedOperation) {
  console.error("Database target blocked: operation is not recognized.");
  process.exitCode = 1;
} else {
  config({
    path: process.env.ENV_FILE ?? selectedOperation.envFile,
    quiet: true,
  });
  try {
    const { variableName } = selectedOperation;
    if (operation.startsWith("identify-")) {
      const url = process.env[variableName];
      if (!url) {
        throw new Error(
          `Database target blocked: ${variableName} is required; no fallback variable is permitted.`,
        );
      }
      console.log(`Database target ID: ${getDatabaseTargetId(url)}`);
    } else {
      authorizeConfiguredDatabaseTarget(variableName);
    }
  } catch (error) {
    console.error(
      error instanceof Error
        ? error.message
        : "Database target blocked: validation failed.",
    );
    process.exitCode = 1;
  }
}
