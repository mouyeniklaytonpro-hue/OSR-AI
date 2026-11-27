// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createHash } = require("node:crypto");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const policy = require("./database-target-policy.json");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { isIP } = require("node:net");

function validatePolicy(value) {
  if (
    !value ||
    value.version !== 2 ||
    !value.allowedTargetIds ||
    ![
      "development",
      "destructiveTest",
      "destructiveTestAdmin",
      "migration",
    ].every((usage) =>
      Array.isArray(value.allowedTargetIds[usage]) &&
      value.allowedTargetIds[usage].every((id) => /^dbt_[a-f0-9]{64}$/.test(id))
    ) ||
    !Array.isArray(value.blockedTargets) ||
    value.blockedTargets.some((rule) =>
      !rule ||
      typeof rule.hostSuffix !== "string" ||
      !rule.hostSuffix ||
      typeof rule.database !== "string" ||
      !rule.database ||
      typeof rule.username !== "string" ||
      !rule.username
    )
  ) {
    throw new Error("Database target blocked: target policy is invalid.");
  }
  return value;
}

validatePolicy(policy);
const allowedQueryParameters = new Set([
  "application_name",
  "channel_binding",
  "connect_timeout",
  "sslmode",
]);
const usageByVariable = new Map([
  ["DATABASE_URL", "development"],
  ["TEST_DATABASE_URL", "destructiveTest"],
  ["TEST_E4_ADMIN_DATABASE_URL", "destructiveTestAdmin"],
  ["DATABASE_MIGRATION_URL", "migration"],
]);
const localHosts = new Set(["127.0.0.1", "[::1]"]);

function parseTarget(connectionString) {
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("Database target blocked: connection URL is invalid.");
  }

  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("Database target blocked: only PostgreSQL targets are permitted.");
  }

  let username;
  let database;
  try {
    username = decodeURIComponent(url.username);
    database = decodeURIComponent(url.pathname.slice(1));
  } catch {
    throw new Error("Database target blocked: target identity is invalid.");
  }

  if (!url.hostname || !username || !database || database.includes("/")) {
    throw new Error("Database target blocked: host, database, and role are required.");
  }

  const identity = {
    host: url.hostname.toLowerCase().replace(/\.$/, ""),
    port: url.port || "5432",
    database,
    username,
  };
  const isLocal = localHosts.has(identity.host);
  if (!isLocal && isIP(identity.host.replace(/^\[|\]$/g, ""))) {
    throw new Error(
      "Database target blocked: remote targets must use a DNS host for certificate verification.",
    );
  }
  const sslModes = url.searchParams.getAll("sslmode");
  if (sslModes.length > 1) {
    throw new Error("Database target blocked: TLS mode is ambiguous.");
  }
  const sslMode = sslModes[0];
  if (
    (isLocal && sslMode && sslMode !== "disable") ||
    (!isLocal && sslMode !== "verify-full")
  ) {
    throw new Error(
      "Database target blocked: remote targets require sslmode=verify-full.",
    );
  }
  if (url.searchParams.has("ssl")) {
    throw new Error("Database target blocked: the ssl option is not permitted.");
  }
  const transport = isLocal ? "loopback-cleartext-v1" : "tls-verify-full-v1";
  const targetId = `dbt_${createHash("sha256")
    .update(JSON.stringify({ ...identity, transport }))
    .digest("hex")}`;

  if (url.hash) {
    throw new Error(`Database target blocked (${targetId}): fragments are not permitted.`);
  }
  for (const key of url.searchParams.keys()) {
    if (!allowedQueryParameters.has(key.toLowerCase())) {
      throw new Error(
        `Database target blocked (${targetId}): connection option is not permitted.`,
      );
    }
  }

  url.searchParams.delete("sslmode");
  return {
    ...identity,
    targetId,
    connectionString: url.toString(),
    ssl: isLocal ? false : "verify-full",
  };
}

/**
 * @typedef {{
 *   version: number,
 *   allowedTargetIds: {
 *     development: string[],
 *     destructiveTest: string[],
 *     destructiveTestAdmin: string[],
 *     migration: string[]
 *   },
 *   blockedTargets: Array<{ hostSuffix: string, database: string, username: string }>
 * }} DatabaseTargetPolicy
 */

/**
 * @param {string} connectionString
 * @returns {string}
 */
function getDatabaseTargetId(connectionString) {
  return parseTarget(connectionString).targetId;
}

/**
 * @param {{ url: string | undefined, variableName: string, policy?: DatabaseTargetPolicy }} options
 * @returns {{ targetId: string, host: string, port: string, database: string, username: string, connectionString: string, ssl: false | "verify-full" }}
 */
function authorizeDatabaseTarget({
  url,
  variableName,
  policy: selectedPolicy = policy,
}) {
  if (!url) {
    throw new Error(
      `Database target blocked: ${variableName} is required; no fallback variable is permitted.`,
    );
  }

  validatePolicy(selectedPolicy);
  const target = parseTarget(url);
  const usage = usageByVariable.get(variableName);
  if (!usage) {
    throw new Error("Database target blocked: usage is not recognized.");
  }
  const blocked = selectedPolicy.blockedTargets.some((rule) =>
    target.host.endsWith(rule.hostSuffix.toLowerCase()) &&
    target.database === rule.database &&
    target.username === rule.username,
  );
  if (blocked) {
    throw new Error(
      `Database target blocked (${target.targetId}): matches a known production identity.`,
    );
  }

  if (!selectedPolicy.allowedTargetIds[usage].includes(target.targetId)) {
    throw new Error(
      `Database target blocked (${target.targetId}): target is not explicitly authorized for ${usage}.`,
    );
  }

  return target;
}

/**
 * @param {string} variableName
 * @param {Record<string, string | undefined>} [env]
 * @param {DatabaseTargetPolicy} [selectedPolicy]
 */
function authorizeConfiguredDatabaseTarget(
  variableName,
  env = process.env,
  selectedPolicy = policy,
) {
  return authorizeDatabaseTarget({
    url: env[variableName],
    variableName,
    policy: selectedPolicy,
  });
}

/**
 * @template Result
 * @param {{ url: string | undefined, variableName: string, policy?: DatabaseTargetPolicy }} options
 * @param {(target: ReturnType<typeof authorizeDatabaseTarget>) => Result | Promise<Result>} operation
 * @returns {Promise<Result>}
 */
async function runWithAuthorizedDatabaseTarget(options, operation) {
  const target = authorizeDatabaseTarget(options);
  return operation(target);
}

exports.getDatabaseTargetId = getDatabaseTargetId;
exports.authorizeDatabaseTarget = authorizeDatabaseTarget;
exports.authorizeConfiguredDatabaseTarget = authorizeConfiguredDatabaseTarget;
exports.runWithAuthorizedDatabaseTarget = runWithAuthorizedDatabaseTarget;
