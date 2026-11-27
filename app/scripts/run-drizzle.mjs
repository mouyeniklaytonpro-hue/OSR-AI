import { config } from "dotenv";
import { spawnSync } from "node:child_process";
import { authorizeConfiguredDatabaseTarget } from "./db-target-guard.cjs";
import { validateDrizzleCommand } from "./drizzle-command-guard.mjs";
import { redactDatabaseOutput } from "./redact-database-output.mjs";

const [command, ...args] = process.argv.slice(2);
try {
  validateDrizzleCommand(command, args);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Database target blocked.");
  process.exit(1);
}

if (command === "migrate") {
  config({ path: process.env.ENV_FILE ?? ".env.local", quiet: true });
  try {
    authorizeConfiguredDatabaseTarget("DATABASE_MIGRATION_URL");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Database target blocked.");
    process.exit(1);
  }
}

const result = spawnSync(
  process.execPath,
  ["node_modules/drizzle-kit/bin.cjs", command],
  { encoding: "utf8" },
);
if (result.error) {
  console.error("Drizzle could not be started.");
  process.exit(1);
}
if (result.stdout) process.stdout.write(redactDatabaseOutput(result.stdout));
if (result.stderr) process.stderr.write(redactDatabaseOutput(result.stderr));
process.exit(result.status ?? 1);
