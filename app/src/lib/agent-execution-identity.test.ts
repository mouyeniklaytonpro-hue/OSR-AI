import assert from "node:assert/strict";
import { test } from "node:test";
import { AGENT_IDS } from "./agents";
import { isExecutionIdentityEligible } from "./agent-execution-identity";
import { consumeAgentExecutionIdentity } from "./agent-execution-identity.server";
import { TenantAccessError } from "./db/database";
import { runAgentTaskWorkerBatch } from "./mission-service.server";
import { MissionConflictError } from "./mission-lifecycle";
import { consolidateJarvisMissionInTransaction } from "./jarvis-consolidation.server";

const valid = {
  actorIsOwner: true,
  creatorIsOwner: true,
  missionInProgress: true,
  agentId: "assigned-agent",
  assignedAgentId: "assigned-agent",
  agentProfile: "jarvis",
  agentEnabled: true,
  taskStatus: "running",
  runStatus: "running",
  leaseExpiresAt: 2000,
  now: 1000,
  permissionsComplete: true,
};

test("les six agents passent les mêmes contrôles sans permission par défaut", () => {
  for (const agentProfile of AGENT_IDS) {
    assert.equal(isExecutionIdentityEligible({ ...valid, agentProfile }), true);
    assert.equal(isExecutionIdentityEligible({ ...valid, agentProfile, permissionsComplete: false }), false);
  }
});

test("refuse l'usurpation, les permissions révoquées et les exécutions expirées", () => {
  for (const change of [
    { assignedAgentId: "another-agent" }, { agentProfile: "unknown" }, { agentEnabled: false },
    { actorIsOwner: false }, { creatorIsOwner: false }, { missionInProgress: false },
    { taskStatus: "cancelled" }, { runStatus: "failed" }, { leaseExpiresAt: 1000 },
    { permissionsComplete: false },
  ]) {
    assert.equal(isExecutionIdentityEligible({ ...valid, ...change }), false);
  }
});

test("un contexte fabriqué ou transmis par le client n'est jamais une capacité valide", async () => {
  for (const forged of [{}, { ...valid }, null, "jarvis"]) {
    await assert.rejects(Reflect.apply(consumeAgentExecutionIdentity, undefined, [{}, forged, "run"]), TenantAccessError);
  }
});

test("le worker refuse avant toute transaction tant qu'une demande humaine n'est pas persistée", async () => {
  await assert.rejects(
    runAgentTaskWorkerBatch({
      tenantId: "50f40d63-6750-4c0d-bb7a-079eb2ded9b1",
      userId: "425d3e21-62d3-4f37-9fbe-2f8150a245c6",
      maxTasks: 1,
    }),
    MissionConflictError,
  );
});

test("Jarvis refuse toute consolidation sans capacité d'identité liée à un run", async () => {
  await assert.rejects(
    Reflect.apply(consolidateJarvisMissionInTransaction, undefined, [
      {}, {}, {}, "task-id", "idempotency-key", "run-id", {},
    ]),
    TenantAccessError,
  );
});
