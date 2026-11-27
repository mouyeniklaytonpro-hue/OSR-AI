import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";
import { authorizeConfiguredDatabaseTarget } from "./scripts/db-target-guard.cjs";
import { validateDrizzleCommand } from "./scripts/drizzle-command-guard.mjs";

config({ path: process.env.ENV_FILE ?? ".env.local", quiet: true });

const command = process.argv[2] ?? "";
validateDrizzleCommand(command, process.argv.slice(3));

const migrationTarget = command === "migrate"
  ? authorizeConfiguredDatabaseTarget("DATABASE_MIGRATION_URL")
  : undefined;
const migrationUrl = migrationTarget
  ? new URL(migrationTarget.connectionString)
  : new URL("postgres://local-only.invalid/schema-only");
if (migrationTarget) migrationUrl.searchParams.set("sslmode", "verify-full");

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: migrationUrl.toString() },
  strict: true,
  verbose: true,
});
