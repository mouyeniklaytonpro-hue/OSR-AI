export type ExternalActionLevel = "read" | "prepare" | "write" | "sensitive";

export interface ExternalActionDescriptor {
  integration: "google";
  service: "gmail" | "calendar" | "drive" | "docs" | "sheets" | "slides" | "meet";
  operation:
    | "list"
    | "read"
    | "search"
    | "create_draft"
    | "send"
    | "create_event"
    | "update_event"
    | "create_file"
    | "update_file"
    | "delete_file"
    | "create_meeting"
    | "read_metadata";
  level: ExternalActionLevel;
}

const readOperations = ["list", "read", "search", "read_metadata"] as const;

export const EXTERNAL_ACTION_CATALOG: readonly ExternalActionDescriptor[] = [
  ...(["gmail"] as const).flatMap((service) => [
    ...(["list", "read", "search"] as const).map((operation) => ({
      integration: "google" as const, service, operation, level: "read" as const,
    })),
    { integration: "google" as const, service, operation: "create_draft" as const, level: "prepare" as const },
    { integration: "google" as const, service, operation: "send" as const, level: "sensitive" as const },
  ]),
  ...(["calendar"] as const).flatMap((service) => [
    ...readOperations.map((operation) => ({
      integration: "google" as const, service, operation, level: "read" as const,
    })),
    { integration: "google" as const, service, operation: "create_event" as const, level: "write" as const },
    { integration: "google" as const, service, operation: "update_event" as const, level: "write" as const },
  ]),
  ...(["drive", "docs", "sheets", "slides"] as const).flatMap((service) => [
    ...readOperations.map((operation) => ({
      integration: "google" as const, service, operation, level: "read" as const,
    })),
    { integration: "google" as const, service, operation: "create_file" as const, level: "write" as const },
    { integration: "google" as const, service, operation: "update_file" as const, level: "write" as const },
    { integration: "google" as const, service, operation: "delete_file" as const, level: "sensitive" as const },
  ]),
  ...(["meet"] as const).flatMap((service) => [
    { integration: "google" as const, service, operation: "read_metadata" as const, level: "read" as const },
    { integration: "google" as const, service, operation: "create_meeting" as const, level: "sensitive" as const },
  ]),
];

export function externalActionDescriptor(
  integration: unknown,
  service: unknown,
  operation: unknown,
): ExternalActionDescriptor | undefined {
  return EXTERNAL_ACTION_CATALOG.find((item) =>
    item.integration === integration &&
    item.service === service &&
    item.operation === operation,
  );
}

export const EXTERNAL_ACTION_LEVEL_LABELS: Record<ExternalActionLevel, string> = {
  read: "Lecture",
  prepare: "Préparation",
  write: "Écriture",
  sensitive: "Sensible · approbation obligatoire",
};

export const EXTERNAL_ACTION_STATUS_LABELS = {
  draft: "Brouillon",
  pending: "En attente",
  approved: "Approuvée",
  rejected: "Refusée",
  expired: "Expirée",
  revoked: "Révoquée",
  consumed: "Consommée",
} as const;
