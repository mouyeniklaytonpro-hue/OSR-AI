import assert from "node:assert/strict";
import test from "node:test";
import { chainAuditEvent, verifyAuditChain, type AuditChainEvent } from "./audit-chain";

test("une ancre indépendante détecte altération, rupture, troncature et changement de tenant", () => {
  const event: AuditChainEvent = {
    id: "event-1", actorId: "actor", tenantId: "tenant-a", workspaceId: "workspace",
    missionId: "mission", taskId: "task", runId: "run", action: "read",
    occurredAt: "2026-01-01T00:00:00.000Z", result: "allowed", context: { reason: "test" },
  };
  const first = chainAuditEvent(1, null, event);
  const second = chainAuditEvent(2, first.hash, { ...event, id: "event-2" });
  const anchor = { sequence: 2, hash: second.hash };
  assert.equal(verifyAuditChain([first, second], "tenant-a", anchor), true);
  assert.equal(verifyAuditChain([{ ...first, event: { ...event, result: "denied" } }, second], "tenant-a", anchor), false);
  assert.equal(verifyAuditChain([first, { ...second, previousHash: "0".repeat(64) }], "tenant-a", anchor), false);
  assert.equal(verifyAuditChain([first], "tenant-a", anchor), false);
  assert.equal(verifyAuditChain([first, second], "tenant-b", anchor), false);
});
