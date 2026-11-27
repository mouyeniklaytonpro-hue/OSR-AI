import { createHash } from "node:crypto";

export type AuditChainEvent = {
  id: string;
  actorId: string;
  tenantId: string;
  workspaceId: string;
  missionId: string | null;
  taskId: string | null;
  runId: string | null;
  action: string;
  occurredAt: string;
  result: string;
  context: Record<string, string>;
};

export type AuditChainEntry = {
  sequence: number;
  previousHash: string | null;
  event: AuditChainEvent;
  hash: string;
};

function digest(sequence: number, previousHash: string | null, event: AuditChainEvent): string {
  const context = Object.keys(event.context).sort().map((key) => [key, event.context[key]]);
  const canonical = JSON.stringify([
    "osr-audit-v1", sequence, previousHash, event.id, event.actorId, event.tenantId,
    event.workspaceId, event.missionId, event.taskId, event.runId, event.action,
    event.occurredAt, event.result, context,
  ]);
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function chainAuditEvent(
  sequence: number,
  previousHash: string | null,
  event: AuditChainEvent,
): AuditChainEntry {
  if (!Number.isSafeInteger(sequence) || sequence < 1 ||
      (sequence === 1 ? previousHash !== null : !previousHash || !/^[0-9a-f]{64}$/.test(previousHash))) {
    throw new TypeError("Séquence ou empreinte précédente invalide.");
  }
  return { sequence, previousHash, event, hash: digest(sequence, previousHash, event) };
}

export function verifyAuditChain(
  entries: readonly AuditChainEntry[],
  tenantId: string,
  trustedAnchor: { sequence: number; hash: string },
): boolean {
  if (!entries.length || entries.length !== trustedAnchor.sequence) return false;
  let previousHash: string | null = null;
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (entry.sequence !== index + 1 || entry.previousHash !== previousHash ||
        entry.event.tenantId !== tenantId ||
        entry.hash !== digest(entry.sequence, entry.previousHash, entry.event)) return false;
    previousHash = entry.hash;
  }
  return previousHash === trustedAnchor.hash;
}
