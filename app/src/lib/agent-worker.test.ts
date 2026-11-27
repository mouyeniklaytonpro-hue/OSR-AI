import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_AGENT_RUN_ATTEMPTS,
  parseAgentWorkerConfig,
  retryDelayMs,
} from "./agent-worker";

const tenantId = "50f40d63-6750-4c0d-bb7a-079eb2ded9b1";
const userId = "425d3e21-62d3-4f37-9fbe-2f8150a245c6";

test("le worker exige une configuration machine complète et borne son lot", () => {
  const env = {
    AGENT_WORKER_TENANT_ID: tenantId,
    AGENT_WORKER_USER_ID: userId,
    DATABASE_URL: "postgres://worker:test@localhost/osr",
    OPENAI_API_KEY: "test-only",
  };
  assert.deepEqual(parseAgentWorkerConfig(env), {
    tenantId,
    userId,
    maxTasks: 1,
    enableJarvisConsolidation: false,
  });
  assert.equal(parseAgentWorkerConfig({ ...env, AGENT_WORKER_JARVIS_CONSOLIDATION: "true" }).enableJarvisConsolidation, true);
  assert.throws(() => parseAgentWorkerConfig({ ...env, AGENT_WORKER_JARVIS_CONSOLIDATION: "yes" }), /AGENT_WORKER_JARVIS_CONSOLIDATION/);
  assert.equal(parseAgentWorkerConfig({
    ...env,
    AGENT_WORKER_MAX_TASKS: "10",
  }).maxTasks, 10);
  assert.throws(() => parseAgentWorkerConfig({
    ...env,
    AGENT_WORKER_TENANT_ID: "not-a-tenant",
  }), /AGENT_WORKER_TENANT_ID/);
  assert.throws(() => parseAgentWorkerConfig({
    ...env,
    AGENT_WORKER_MAX_TASKS: "11",
  }), /AGENT_WORKER_MAX_TASKS/);
  assert.throws(() => parseAgentWorkerConfig({
    ...env,
    OPENAI_API_KEY: undefined,
  }), /OPENAI_API_KEY/);
});

test("le worker applique un backoff exponentiel plafonné aux tentatives", () => {
  assert.equal(retryDelayMs(1), 30_000);
  assert.equal(retryDelayMs(2), 60_000);
  assert.equal(retryDelayMs(MAX_AGENT_RUN_ATTEMPTS), 120_000);
  assert.equal(retryDelayMs(10), 15 * 60_000);
  assert.throws(() => retryDelayMs(0), /positif/);
});
