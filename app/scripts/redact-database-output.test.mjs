import assert from "node:assert/strict";
import { test } from "node:test";
import { redactDatabaseOutput } from "./redact-database-output.mjs";

test("redacts database URLs and credential values from CLI errors", () => {
  const url = "postgres://admin:private-password@db.example.test/app?sslmode=verify-full";
  const apiKey = "private-api-key-value";
  const output = redactDatabaseOutput(
    `Connection failed for ${url}; token=${apiKey}`,
    {
      DATABASE_MIGRATION_URL: url,
      OPENAI_API_KEY: apiKey,
    },
  );
  assert.doesNotMatch(output, /postgres:\/\//);
  assert.doesNotMatch(output, /private-password/);
  assert.doesNotMatch(output, /db\.example\.test/);
  assert.doesNotMatch(output, new RegExp(apiKey));
  assert.match(output, /\[REDACTED DATABASE URL\]/);
  assert.match(output, /\[REDACTED\]/);
});
