import { randomUUID } from "node:crypto";

const connectionCodes = new Set([
  "ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "ETIMEDOUT", "EHOSTUNREACH",
]);

export function missionErrorCode(error: unknown): string | undefined {
  let current = error;
  for (let depth = 0; depth < 8 && current instanceof Error; depth++) {
    if ("code" in current && typeof current.code === "string" &&
        (/^[0-9A-Z]{5}$/.test(current.code) || connectionCodes.has(current.code))) {
      return current.code;
    }
    current = current.cause;
  }
  return undefined;
}

export function logServerError(
  route: "/api/missions" | "/api/session" | "/api/workspace/control-center" | "/api/workspace/action-governance" | "/api/integrations/google" | "/api/internal/google-revocation-purge",
  operation: string,
  error: unknown,
): string {
  const reference = randomUUID();
  const type = error instanceof TypeError ? "TypeError" :
    error instanceof Error ? "Error" : "NonError";
  console.error(`OSR_SERVER_ERROR ${JSON.stringify({
    reference,
    timestamp: new Date().toISOString(),
    route,
    operation,
    type,
    code: missionErrorCode(error) ?? null,
  })}`);
  return reference;
}

export function logAuthDiagnostic(level: "debug" | "info" | "warn" | "error", args: unknown[]): void {
  const error = args.find((item) => item instanceof Error);
  const record = JSON.stringify({
    reference: randomUUID(),
    timestamp: new Date().toISOString(),
    source: "better-auth",
    operation: "authentication",
    type: error instanceof TypeError ? "TypeError" : error instanceof Error ? "Error" : "NonError",
    code: missionErrorCode(error) ?? null,
    level,
  });
  if (level === "error") console.error(`OSR_AUTH_DIAGNOSTIC ${record}`);
  else if (level === "warn") console.warn(`OSR_AUTH_DIAGNOSTIC ${record}`);
  else console.log(`OSR_AUTH_DIAGNOSTIC ${record}`);
}
