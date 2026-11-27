import assert from "node:assert/strict";
import test from "node:test";
import { archiveAuditEvents, restoreVerifiedAuditArchive, type AuditAnchor, type AuditArchiveReader, type AuditArchiveWriter, type IndependentAnchorStore } from "./audit-archive";
import type { AuditChainEntry, AuditChainEvent } from "./audit-chain";

test("archive séparée simulée : privilèges, restauration, suppression et altération", async () => {
  const rows: AuditChainEntry[] = [];
  let anchor: AuditAnchor | null = null;
  let reads = 0;
  const writer: AuditArchiveWriter = {
    async append(tenant, expected, entries) {
      assert.equal(tenant, "a");
      assert.deepEqual(expected, anchor);
      rows.push(...structuredClone(entries));
    },
  };
  const reader: AuditArchiveReader = {
    async readAndAudit(tenant) {
      if (tenant !== "a") throw new Error("Accès refusé.");
      reads++;
      return structuredClone(rows);
    },
  };
  const anchors: IndependentAnchorStore = {
    async read(tenant) { if (tenant !== "a") throw new Error("Accès refusé."); return anchor; },
    async advance(tenant, expected, next) {
      if (tenant !== "a" || expected !== anchor) throw new Error("Accès refusé.");
      anchor = next;
    },
  };
  const event: AuditChainEvent = {
    id: "1", actorId: "owner", tenantId: "a", workspaceId: "w", missionId: "m",
    taskId: null, runId: null, action: "read", occurredAt: "2026-01-01T00:00:00Z",
    result: "allowed", context: {},
  };
  await archiveAuditEvents(writer, anchors, "a", [event, { ...event, id: "2" }]);
  assert.equal((await restoreVerifiedAuditArchive(reader, anchors, "a")).length, 2);
  assert.equal(reads, 1);
  const deniedWriter: AuditArchiveWriter = { async append() { throw new Error("Écriture refusée."); } };
  const deniedReader: AuditArchiveReader = { async readAndAudit() { throw new Error("Lecture refusée."); } };
  await assert.rejects(archiveAuditEvents(deniedWriter, anchors, "a", [{ ...event, id: "3" }]), /Écriture refusée/);
  await assert.rejects(restoreVerifiedAuditArchive(deniedReader, anchors, "a"), /Lecture refusée/);
  assert.equal(rows.length, 2);
  await assert.rejects(restoreVerifiedAuditArchive(reader, anchors, "b"));
  await assert.rejects(archiveAuditEvents(writer, anchors, "b", [event]));
  const second = rows.pop();
  assert.ok(second);
  await assert.rejects(restoreVerifiedAuditArchive(reader, anchors, "a"));
  rows.push(second);
  const saved = structuredClone(rows);
  rows[0].event.result = "denied";
  await assert.rejects(restoreVerifiedAuditArchive(reader, anchors, "a"));
  rows.splice(0, rows.length, ...saved);
  assert.equal((await restoreVerifiedAuditArchive(reader, anchors, "a")).length, 2);
  rows.length = 0;
  await assert.rejects(restoreVerifiedAuditArchive(reader, anchors, "a"));
  rows.push(...saved);
  const failedAnchor: IndependentAnchorStore = {
    read: anchors.read,
    async advance() { throw new Error("Ancrage indisponible."); },
  };
  await assert.rejects(
    archiveAuditEvents(writer, failedAnchor, "a", [{ ...event, id: "3" }]),
    /Ancrage indisponible/,
  );
  await assert.rejects(restoreVerifiedAuditArchive(reader, anchors, "a"));
});
