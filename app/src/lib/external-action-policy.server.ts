import "server-only";

import { createHash } from "node:crypto";

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export const EXTERNAL_APPROVAL_TTL_MS = 15 * 60 * 1000;
const MAX_PARAMETERS_BYTES = 64 * 1024;
const MAX_PARAMETERS_DEPTH = 32;

function normalizeJson(
  value: unknown,
  depth = 0,
  ancestors: WeakSet<object> = new WeakSet(),
): JsonValue {
  if (depth > MAX_PARAMETERS_DEPTH) {
    throw new TypeError("Les paramètres dépassent la profondeur maximale.");
  }
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Les paramètres contiennent un nombre invalide.");
    return value;
  }
  if (Array.isArray(value)) {
    if (Object.keys(value).length !== value.length) {
      throw new TypeError("Les tableaux de paramètres doivent être denses.");
    }
    if (ancestors.has(value)) throw new TypeError("Les paramètres ne peuvent pas contenir de références circulaires.");
    ancestors.add(value);
    const normalized = value.map((item) => normalizeJson(item, depth + 1, ancestors));
    ancestors.delete(value);
    return normalized;
  }
  if (typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError("Les paramètres doivent être un objet JSON simple.");
  }
  if (ancestors.has(value)) throw new TypeError("Les paramètres ne peuvent pas contenir de références circulaires.");
  ancestors.add(value);
  const entries = Object.entries(value);
  const normalized = Object.fromEntries(
    entries.sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, normalizeJson(item, depth + 1, ancestors)]),
  ) as Record<string, JsonValue>;
  ancestors.delete(value);
  return normalized;
}

export function canonicalExternalActionParameters(value: unknown): {
  parameters: Record<string, JsonValue>;
  canonical: string;
  sha256: string;
} {
  const parameters = normalizeJson(value);
  if (parameters === null || Array.isArray(parameters) || typeof parameters !== "object") {
    throw new TypeError("Les paramètres d’une opération doivent être un objet JSON.");
  }
  const canonical = JSON.stringify(parameters);
  if (Buffer.byteLength(canonical, "utf8") > MAX_PARAMETERS_BYTES) {
    throw new TypeError("Les paramètres dépassent la taille maximale autorisée.");
  }
  return {
    parameters,
    canonical,
    sha256: createHash("sha256").update(canonical).digest("hex"),
  };
}
