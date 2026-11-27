import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  authorizeConfiguredDatabaseTarget,
  authorizeDatabaseTarget,
  getDatabaseTargetId,
  runWithAuthorizedDatabaseTarget,
} from "./db-target-guard.cjs";

const defaultPolicy = {
  version: 2,
  allowedTargetIds: {
    development: [],
    destructiveTest: [],
    destructiveTestAdmin: [],
    migration: [],
  },
  blockedTargets: [{
    hostSuffix: ".neon.tech",
    database: "neondb",
    username: "neondb_owner",
  }],
};

const localTarget = "postgres://osr_test:fake-password@127.0.0.1:5432/osr_test";

test("refuses the known production identity even if it is allowlisted", () => {
  const url = "postgres://neondb_owner:production-password@ep-known.neon.tech/neondb";
  const policy = {
    ...defaultPolicy,
    allowedTargetIds: {
      ...defaultPolicy.allowedTargetIds,
      destructiveTest: [getDatabaseTargetId(`${url}?sslmode=verify-full`)],
    },
  };
  assert.throws(
    () => authorizeDatabaseTarget({
      url: `${url}?sslmode=verify-full`,
      variableName: "TEST_DATABASE_URL",
      policy,
    }),
    /matches a known production identity/,
  );
});

test("refuses an unrecognized Neon target", () => {
  const url = "postgres://test:fake-password@ep-unknown.neon.tech/osr_test?sslmode=verify-full";
  assert.throws(
    () => authorizeDatabaseTarget({ url, variableName: "TEST_DATABASE_URL" }),
    /not explicitly authorized/,
  );
});

test("refuses an unauthorized local database", () => {
  assert.throws(
    () => authorizeDatabaseTarget({
      url: localTarget,
      variableName: "TEST_DATABASE_URL",
    }),
    /not explicitly authorized/,
  );
});

test("refuses a missing target and never substitutes DATABASE_URL", () => {
  assert.throws(
    () => authorizeConfiguredDatabaseTarget("TEST_DATABASE_URL", {
      DATABASE_URL: localTarget,
    }),
    /TEST_DATABASE_URL is required; no fallback variable is permitted/,
  );
});

test("refuses migration when DATABASE_MIGRATION_URL is missing", () => {
  assert.throws(
    () => authorizeConfiguredDatabaseTarget("DATABASE_MIGRATION_URL", {
      DATABASE_URL: localTarget,
    }),
    /DATABASE_MIGRATION_URL is required; no fallback variable is permitted/,
  );
});

test("accepts only a target explicitly listed in the policy", () => {
  const targetId = getDatabaseTargetId(localTarget);
  const target = authorizeDatabaseTarget({
    url: localTarget,
    variableName: "TEST_DATABASE_URL",
    policy: {
      ...defaultPolicy,
      allowedTargetIds: {
        ...defaultPolicy.allowedTargetIds,
        destructiveTest: [targetId],
      },
    },
  });
  assert.equal(target.targetId, targetId);
  assert.equal(target.database, "osr_test");
});

test("validation fails before any database operation is invoked", async () => {
  let operationStarted = false;
  await assert.rejects(
    runWithAuthorizedDatabaseTarget({
      url: localTarget,
      variableName: "TEST_DATABASE_URL",
    }, () => {
      operationStarted = true;
    }),
    /not explicitly authorized/,
  );
  assert.equal(operationStarted, false);
});

test("refusal messages contain neither a secret nor the connection URL", () => {
  const secret = "highly-sensitive-test-password";
  const url = `postgres://osr_test:${secret}@127.0.0.1:5432/osr_test`;
  let message = "";
  try {
    authorizeDatabaseTarget({ url, variableName: "TEST_DATABASE_URL" });
  } catch (error) {
    message = error.message;
  }
  assert.match(message, /dbt_[a-f0-9]{64}/);
  assert.doesNotMatch(message, new RegExp(secret));
  assert.doesNotMatch(message, /postgres:\/\//);
  assert.doesNotMatch(message, /127\.0\.0\.1/);
});

test("refuses an invalid or unknown target policy", () => {
  assert.throws(
    () => authorizeDatabaseTarget({
      url: localTarget,
      variableName: "TEST_DATABASE_URL",
      policy: {
        version: 3,
        allowedTargetIds: {
          development: [],
          destructiveTest: [],
          destructiveTestAdmin: [],
          migration: [],
        },
        blockedTargets: [],
      },
    }),
    /target policy is invalid/,
  );
});

test("requires verified TLS for remote targets and rejects downgrade options", () => {
  const base = "postgres://test:secret@db.example.test/osr_test";
  for (const suffix of ["", "?sslmode=require", "?sslmode=disable"]) {
    assert.throws(
      () => getDatabaseTargetId(`${base}${suffix}`),
      /remote targets require sslmode=verify-full/,
    );
  }
  assert.throws(
    () => getDatabaseTargetId(`${base}?sslmode=verify-full&ssl=false`),
    /ssl option is not permitted/,
  );
  assert.throws(
    () => getDatabaseTargetId(`${base}?sslmode=verify-full&sslmode=disable`),
    /TLS mode is ambiguous/,
  );
  const target = authorizeDatabaseTarget({
    url: `${base}?sslmode=verify-full`,
    variableName: "TEST_DATABASE_URL",
    policy: {
      ...defaultPolicy,
      allowedTargetIds: {
        ...defaultPolicy.allowedTargetIds,
        destructiveTest: [getDatabaseTargetId(`${base}?sslmode=verify-full`)],
      },
    },
  });
  assert.equal(target.ssl, "verify-full");
  assert.doesNotMatch(target.connectionString, /sslmode=/);
  assert.equal(
    target.targetId,
    `dbt_${createHash("sha256").update(JSON.stringify({
      host: "db.example.test",
      port: "5432",
      database: "osr_test",
      username: "test",
      transport: "tls-verify-full-v1",
    })).digest("hex")}`,
  );
  assert.throws(
    () => getDatabaseTargetId("postgres://test:secret@192.0.2.10/osr_test?sslmode=verify-full"),
    /remote targets must use a DNS host for certificate verification/,
  );
});

test("authorization is isolated by runtime, destructive-test, and migration usage", () => {
  const targetId = getDatabaseTargetId(localTarget);
  const variablesByUsage = {
    development: "DATABASE_URL",
    destructiveTest: "TEST_DATABASE_URL",
    destructiveTestAdmin: "TEST_E4_ADMIN_DATABASE_URL",
    migration: "DATABASE_MIGRATION_URL",
  };
  for (const [authorizedUsage, variableName] of Object.entries(variablesByUsage)) {
    const policy = {
      ...defaultPolicy,
      allowedTargetIds: {
        ...defaultPolicy.allowedTargetIds,
        [authorizedUsage]: [targetId],
      },
    };
    assert.doesNotThrow(() => authorizeDatabaseTarget({
      url: localTarget,
      variableName,
      policy,
    }));
    for (const [usage, otherVariable] of Object.entries(variablesByUsage)) {
      if (usage === authorizedUsage) continue;
      assert.throws(
        () => authorizeDatabaseTarget({
          url: localTarget,
          variableName: otherVariable,
          policy,
        }),
        /not explicitly authorized/,
      );
    }
  }
});

test("a TLS downgrade is rejected before the guarded operation starts", async () => {
  let operationStarted = false;
  await assert.rejects(
    runWithAuthorizedDatabaseTarget({
      url: "postgres://test:private@db.example.test/osr_test?sslmode=require",
      variableName: "TEST_DATABASE_URL",
      policy: defaultPolicy,
    }, () => {
      operationStarted = true;
    }),
    /remote targets require sslmode=verify-full/,
  );
  assert.equal(operationStarted, false);
});

test("TLS refusal errors do not reveal the URL, host, or password", () => {
  const secret = "private-tls-password";
  let message = "";
  try {
    getDatabaseTargetId(
      `postgres://test:${secret}@private-db.example.test/osr_test?sslmode=require`,
    );
  } catch (error) {
    message = error.message;
  }
  assert.match(message, /remote targets require sslmode=verify-full/);
  assert.doesNotMatch(message, /postgres:\/\//);
  assert.doesNotMatch(message, /private-db\.example\.test/);
  assert.doesNotMatch(message, new RegExp(secret));
});
