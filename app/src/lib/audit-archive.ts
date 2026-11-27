import { chainAuditEvent, verifyAuditChain, type AuditChainEntry, type AuditChainEvent } from "./audit-chain";

export type AuditAnchor = { sequence: number; hash: string };

// Implementations must enforce identity, tenant isolation and atomic conditional append.
export interface AuditArchiveWriter {
  append(tenantId: string, expected: AuditAnchor | null, entries: readonly AuditChainEntry[]): Promise<void>;
}

export interface AuditArchiveReader {
  readAndAudit(tenantId: string): Promise<readonly AuditChainEntry[]>;
}

export interface IndependentAnchorStore {
  read(tenantId: string): Promise<AuditAnchor | null>;
  advance(tenantId: string, expected: AuditAnchor | null, next: AuditAnchor): Promise<void>;
}

export async function archiveAuditEvents(
  writer: AuditArchiveWriter,
  anchors: IndependentAnchorStore,
  tenantId: string,
  events: readonly AuditChainEvent[],
) {
  if (!tenantId || !events.length || events.some((event) => event.tenantId !== tenantId) ||
      new Set(events.map((event) => event.id)).size !== events.length) {
    throw new TypeError("Lot d’archive invalide.");
  }
  const previous = await anchors.read(tenantId);
  let sequence = previous?.sequence ?? 0;
  let hash: string | null = previous?.hash ?? null;
  const entries = events.map((event) => {
    const entry = chainAuditEvent(++sequence, hash, event);
    hash = entry.hash;
    return entry;
  });
  const next = { sequence, hash: entries[entries.length - 1].hash };
  await writer.append(tenantId, previous, entries);
  // A failure here leaves an unanchored suffix requiring operator reconciliation.
  await anchors.advance(tenantId, previous, next);
  return next;
}

export async function restoreVerifiedAuditArchive(
  reader: AuditArchiveReader,
  anchors: IndependentAnchorStore,
  tenantId: string,
) {
  const anchor = await anchors.read(tenantId);
  if (!anchor) throw new Error("Ancre indépendante absente.");
  const entries = await reader.readAndAudit(tenantId);
  if (!verifyAuditChain(entries, tenantId, anchor)) {
    throw new Error("L’intégrité ou la complétude de l’archive ne peut pas être vérifiée.");
  }
  return entries;
}
