import "server-only";

import { and, eq, gt, isNull } from "drizzle-orm";
import { AGENT_IDS, type AgentId } from "./agents";
import { withActiveTenant } from "./auth-context.server";
import { TenantAccessError } from "./db/database";
import {
  googleAgentGrants,
  googleConnections,
  googleIntegrationAudit,
  googleOAuthStates,
  googleOperation,
  googleService,
} from "./db/schema";
import {
  assertGoogleEncryptionConfigured,
  decryptGoogleSecret,
  encryptGoogleSecret,
  GoogleIntegrationConfigurationError,
} from "./google-crypto.server";
import { attemptGoogleRevocation, GOOGLE_REVOCATION_RETENTION_MS, prepareGoogleRevocation } from "./google-revocation.server";

export type GoogleService = (typeof googleService.enumValues)[number];
export type GoogleOperation = (typeof googleOperation.enumValues)[number];

export const GOOGLE_SCOPES = {
  calendar: "https://www.googleapis.com/auth/calendar.events.readonly",
  gmail: "https://www.googleapis.com/auth/gmail.readonly",
} as const satisfies Partial<Record<GoogleService, string>>;

const serviceScope: Partial<Record<GoogleService, string>> = {
  ...GOOGLE_SCOPES,
};

const serviceOperations: Record<GoogleService, readonly GoogleOperation[]> = {
  calendar: ["list", "read"],
  gmail: ["list", "read"],
  drive: ["list", "search", "read", "read_metadata"],
  docs: ["read", "create_file"],
  sheets: ["read", "create_file"],
  slides: ["read", "create_file"],
  meet: ["read_metadata", "create_meeting"],
};

export class GoogleIntegrationError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status = 502,
  ) {
    super(message);
    this.name = "GoogleIntegrationError";
  }
}

export function isGoogleService(value: unknown): value is GoogleService {
  return typeof value === "string" &&
    (googleService.enumValues as readonly string[]).includes(value);
}

export function isGoogleOperation(value: unknown): value is GoogleOperation {
  return typeof value === "string" &&
    (googleOperation.enumValues as readonly string[]).includes(value);
}

export function canGoogleServicePerform(service: GoogleService, operation: GoogleOperation) {
  return serviceOperations[service].includes(operation);
}

export function googleServiceConfigured(service: GoogleService): boolean {
  return Boolean(serviceScope[service]);
}

export function requiredGoogleScope(service: GoogleService): string | undefined {
  return serviceScope[service];
}

export function googleOAuthErrorCode(payload: unknown): string {
  if (typeof payload !== "object" || payload === null || !("error" in payload)) {
    return "token_refresh_failed";
  }
  switch (payload.error) {
    case "invalid_request":
    case "invalid_client":
    case "invalid_grant":
    case "unauthorized_client":
    case "unsupported_grant_type":
    case "invalid_scope":
      return payload.error;
    default:
      return "token_refresh_failed";
  }
}

export async function verifyGoogleServiceAccess(accessToken: string, service: GoogleService) {
  const url = service === "calendar"
    ? new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events")
    : service === "gmail"
      ? new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages")
      : null;
  if (!url || !requiredGoogleScope(service)) {
    throw new GoogleIntegrationError("Ce service Google n’est pas encore disponible.", "service_not_implemented", 503);
  }
  url.search = new URLSearchParams(service === "calendar"
    ? {
        timeMin: new Date().toISOString(),
        timeMax: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        maxResults: "1",
        singleEvents: "true",
      }
    : { q: "newer_than:1d", maxResults: "1" }).toString();
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      redirect: "error",
    });
  } catch {
    throw new GoogleIntegrationError("Le service Google ne répond pas.", "google_network_error", 502);
  }
  if (!response.ok) {
    const code = response.status === 401
      ? "google_access_revoked"
      : response.status === 403
        ? "google_scope_or_permission_denied"
        : "google_api_error";
    await response.body?.cancel();
    throw new GoogleIntegrationError("Google n’a pas confirmé l’accès au service demandé.", code, response.status === 401 ? 401 : 502);
  }
  await response.body?.cancel();
}

function googleOAuthCredentials() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new GoogleIntegrationError(
      "Google Workspace n’est pas configuré sur ce serveur.",
      "integration_not_configured",
      503,
    );
  }
  return { clientId, clientSecret };
}

export async function assertTenantAdmin() {
  return withActiveTenant(async (_tx, actor) => {
    if (actor.role !== "owner" && actor.role !== "admin") throw new TenantAccessError();
    return actor;
  });
}

export async function writeGoogleAudit(input: {
  connectionId?: string | null;
  actorUserId?: string | null;
  agentId?: string | null;
  service?: GoogleService | null;
  operation?: GoogleOperation | null;
  action: string;
  outcome: string;
  errorCode?: string | null;
}) {
  return withActiveTenant(async (tx, actor) => {
    await tx.insert(googleIntegrationAudit).values({
      tenantId: actor.tenantId,
      connectionId: input.connectionId ?? null,
      actorUserId: input.actorUserId ?? actor.userId,
      agentId: input.agentId ?? null,
      service: input.service ?? null,
      operation: input.operation ?? null,
      action: input.action,
      outcome: input.outcome,
      errorCode: input.errorCode ?? null,
    });
  });
}

export async function consumeGoogleOAuthState(stateHash: string) {
  return withActiveTenant(async (tx, actor) => {
    if (actor.role !== "owner" && actor.role !== "admin") throw new TenantAccessError();
    const [state] = await tx.delete(googleOAuthStates)
      .where(and(
        eq(googleOAuthStates.stateHash, stateHash),
        eq(googleOAuthStates.tenantId, actor.tenantId),
        eq(googleOAuthStates.userId, actor.userId),
        gt(googleOAuthStates.expiresAt, new Date()),
      ))
      .returning();
    if (!state) throw new TenantAccessError();
    return { state, actor };
  });
}

export function assertGoogleConnectionNotRevoked(connection: {
  revokedAt: Date | null;
  status: string;
} | undefined) {
  if (connection?.revokedAt || connection?.status === "revoked") {
    throw new GoogleIntegrationError("Une connexion révoquée ne peut pas être réactivée.", "connection_revoked", 409);
  }
}

export async function saveGoogleTokens(input: {
  accountId: string;
  email: string;
  scopes: string[];
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
  connectedByUserId: string;
  service: GoogleService;
}) {
  const requiredScope = requiredGoogleScope(input.service);
  if (!requiredScope || !input.scopes.includes(requiredScope)) {
    throw new GoogleIntegrationError("Google n’a pas accordé le scope demandé.", "required_scope_missing", 403);
  }
  return withActiveTenant(async (tx, actor) => {
    if (actor.role !== "owner" && actor.role !== "admin") throw new TenantAccessError();
    const [existing] = await tx.select().from(googleConnections).where(and(
      eq(googleConnections.tenantId, actor.tenantId),
      eq(googleConnections.provider, "google"),
      eq(googleConnections.accountId, input.accountId),
    )).for("update");
    assertGoogleConnectionNotRevoked(existing);
    const scopes = [...new Set(input.scopes)];
    const [connection] = existing
      ? await tx.update(googleConnections).set({
          email: input.email,
          scopes,
          status: "active",
          accessTokenCiphertext: encryptGoogleSecret(input.accessToken),
          refreshTokenCiphertext: input.refreshToken
            ? encryptGoogleSecret(input.refreshToken)
            : existing.refreshTokenCiphertext,
          accessTokenExpiresAt: new Date(Date.now() + Math.max(0, input.expiresIn) * 1000),
          connectedByUserId: input.connectedByUserId,
          lastVerifiedAt: new Date(),
          revokedAt: null,
          lastErrorCode: null,
        }).where(eq(googleConnections.id, existing.id)).returning()
      : await tx.insert(googleConnections).values({
          tenantId: actor.tenantId,
          accountId: input.accountId,
          email: input.email,
          scopes,
          status: "active",
          accessTokenCiphertext: encryptGoogleSecret(input.accessToken),
          refreshTokenCiphertext: input.refreshToken ? encryptGoogleSecret(input.refreshToken) : null,
          accessTokenExpiresAt: new Date(Date.now() + Math.max(0, input.expiresIn) * 1000),
          connectedByUserId: input.connectedByUserId,
          lastVerifiedAt: new Date(),
        }).returning();
    await tx.insert(googleIntegrationAudit).values({
      tenantId: actor.tenantId,
      connectionId: connection.id,
      actorUserId: actor.userId,
      service: input.service,
      action: "oauth_connected",
      outcome: "success",
    });
    return connection.id;
  });
}

export async function authorizeGoogleAgent(
  agentId: AgentId,
  service: GoogleService,
  operation: GoogleOperation,
  connectionId?: string,
) {
  requireTrustedGoogleAgentContext();
  if (!(AGENT_IDS as readonly string[]).includes(agentId) ||
      !canGoogleServicePerform(service, operation)) throw new TenantAccessError();
  const requiredScope = requiredGoogleScope(service);
  if (!requiredScope) {
    throw new GoogleIntegrationError("Ce service Google n’est pas encore connecté.", "service_not_implemented", 503);
  }
  const { result } = await withActiveTenant(async (tx, actor) => {
    const [authorized] = await tx.select({
      id: googleConnections.id,
      email: googleConnections.email,
      scopes: googleConnections.scopes,
      status: googleConnections.status,
      accessTokenCiphertext: googleConnections.accessTokenCiphertext,
      refreshTokenCiphertext: googleConnections.refreshTokenCiphertext,
      accessTokenExpiresAt: googleConnections.accessTokenExpiresAt,
    }).from(googleAgentGrants).innerJoin(
      googleConnections,
      and(
        eq(googleConnections.tenantId, googleAgentGrants.tenantId),
        eq(googleConnections.id, googleAgentGrants.connectionId),
      ),
    ).where(and(
      eq(googleAgentGrants.tenantId, actor.tenantId),
      eq(googleAgentGrants.agentId, agentId),
      eq(googleAgentGrants.service, service),
      eq(googleAgentGrants.operation, operation),
      ...(connectionId ? [eq(googleAgentGrants.connectionId, connectionId)] : []),
      isNull(googleAgentGrants.revokedAt),
      eq(googleConnections.status, "active"),
      eq(googleConnections.provider, "google"),
    )).limit(1);
    if (!authorized || !authorized.scopes.includes(requiredScope) ||
        !authorized.accessTokenCiphertext) throw new TenantAccessError();
    await tx.insert(googleIntegrationAudit).values({
      tenantId: actor.tenantId,
      connectionId: authorized.id,
      actorUserId: actor.userId,
      agentId,
      service,
      operation,
      action: "service_access",
      outcome: "authorized",
    });
    return authorized;
  });
  return {
    ...result,
    accessToken: decryptGoogleSecret(result.accessTokenCiphertext!),
    refreshToken: result.refreshTokenCiphertext
      ? decryptGoogleSecret(result.refreshTokenCiphertext)
      : null,
  };
}

// No authenticated agent execution context is currently available to this connector.
export function requireTrustedGoogleAgentContext(): void {
  throw new GoogleIntegrationError("L'identité de l'agent ne peut pas être vérifiée.", "agent_identity_unavailable", 403);
}

export async function refreshGoogleAccessToken(connectionId: string, refreshToken: string) {
  requireTrustedGoogleAgentContext();
  const { clientId, clientSecret } = googleOAuthCredentials();
  let response: Response;
  try {
    response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
      cache: "no-store",
      redirect: "error",
    });
  } catch {
    await writeGoogleAudit({
      connectionId,
      action: "token_refresh",
      outcome: "failed",
      errorCode: "google_network_error",
    });
    throw new GoogleIntegrationError("Le service Google ne répond pas.", "google_network_error", 502);
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok || typeof payload !== "object" || payload === null ||
      !("access_token" in payload) || typeof payload.access_token !== "string" ||
      !("expires_in" in payload) || typeof payload.expires_in !== "number") {
    const errorCode = googleOAuthErrorCode(payload);
    await withActiveTenant(async (tx, actor) => {
      await tx.update(googleConnections).set({
        status: errorCode === "invalid_grant" ? "reauth_required" : "error",
        accessTokenCiphertext: errorCode === "invalid_grant" ? null : undefined,
        refreshTokenCiphertext: errorCode === "invalid_grant" ? null : undefined,
        lastErrorCode: errorCode,
      }).where(and(
        eq(googleConnections.id, connectionId),
        eq(googleConnections.tenantId, actor.tenantId),
        eq(googleConnections.status, "active"),
      ));
      await tx.insert(googleIntegrationAudit).values({
        tenantId: actor.tenantId,
        connectionId,
        actorUserId: actor.userId,
        action: "token_refresh",
        outcome: "failed",
        errorCode,
      });
    });
    throw new GoogleIntegrationError("L’accès Google a expiré. Reconnectez le compte.", errorCode, 401);
  }
  const accessToken = payload.access_token;
  const expiresIn = payload.expires_in;
  const { result: updated } = await withActiveTenant(async (tx, actor) => {
    const [activeConnection] = await tx.update(googleConnections).set({
      accessTokenCiphertext: encryptGoogleSecret(accessToken),
      accessTokenExpiresAt: new Date(Date.now() + expiresIn * 1000),
      status: "active",
      lastVerifiedAt: new Date(),
      lastErrorCode: null,
    }).where(and(
      eq(googleConnections.id, connectionId),
      eq(googleConnections.tenantId, actor.tenantId),
      eq(googleConnections.status, "active"),
    )).returning({ id: googleConnections.id });
    if (!activeConnection) throw new TenantAccessError();
    await tx.insert(googleIntegrationAudit).values({
      tenantId: actor.tenantId,
      connectionId,
      actorUserId: actor.userId,
      action: "token_refresh",
      outcome: "success",
    });
    return activeConnection;
  });
  if (!updated) throw new TenantAccessError();
  return accessToken;
}

export async function googleApiFetch<T>(
  connection: Awaited<ReturnType<typeof authorizeGoogleAgent>>,
  url: URL,
  service: GoogleService,
  operation: GoogleOperation,
): Promise<T> {
  requireTrustedGoogleAgentContext();
  let token = connection.accessToken;
  if (!connection.accessTokenExpiresAt || connection.accessTokenExpiresAt.getTime() < Date.now() + 60_000) {
    if (!connection.refreshToken) {
      await withActiveTenant(async (tx, actor) => {
        await tx.update(googleConnections).set({ status: "reauth_required" }).where(and(
          eq(googleConnections.id, connection.id),
          eq(googleConnections.tenantId, actor.tenantId),
        ));
      });
      throw new GoogleIntegrationError("Reconnectez le compte Google pour poursuivre.", "refresh_token_missing", 401);
    }
    token = await refreshGoogleAccessToken(connection.id, connection.refreshToken);
  }
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      redirect: "error",
    });
  } catch {
    await withActiveTenant(async (tx, actor) => {
      await tx.update(googleConnections).set({ lastErrorCode: "google_network_error" }).where(and(
        eq(googleConnections.id, connection.id),
        eq(googleConnections.tenantId, actor.tenantId),
        eq(googleConnections.status, "active"),
      ));
    });
    await writeGoogleAudit({
      connectionId: connection.id,
      service,
      operation,
      action: "google_api_request",
      outcome: "failed",
      errorCode: "google_network_error",
    });
    throw new GoogleIntegrationError("Le service Google ne répond pas.", "google_network_error", 502);
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const errorCode = response.status === 401 ? "google_access_revoked" :
      response.status === 403 ? "google_scope_or_permission_denied" : "google_api_error";
    await withActiveTenant(async (tx, actor) => {
      await tx.update(googleConnections).set({
        status: response.status === 401 ? "reauth_required" : undefined,
        accessTokenCiphertext: response.status === 401 ? null : undefined,
        refreshTokenCiphertext: response.status === 401 ? null : undefined,
        lastErrorCode: errorCode,
      }).where(and(
        eq(googleConnections.id, connection.id),
        eq(googleConnections.tenantId, actor.tenantId),
      ));
    });
    await writeGoogleAudit({
      connectionId: connection.id,
      service,
      operation,
      action: "google_api_request",
      outcome: "failed",
      errorCode,
    });
    throw new GoogleIntegrationError("Google n’a pas pu traiter la demande.", errorCode, response.status === 401 ? 401 : 502);
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    await withActiveTenant(async (tx, actor) => {
      await tx.update(googleConnections).set({ lastErrorCode: "google_response_invalid" }).where(and(
        eq(googleConnections.id, connection.id),
        eq(googleConnections.tenantId, actor.tenantId),
        eq(googleConnections.status, "active"),
      ));
    });
    await writeGoogleAudit({
      connectionId: connection.id,
      service,
      operation,
      action: "google_api_request",
      outcome: "failed",
      errorCode: "google_response_invalid",
    });
    throw new GoogleIntegrationError("Google a renvoyé une réponse invalide.", "google_response_invalid", 502);
  }
  await withActiveTenant(async (tx, actor) => {
    await tx.update(googleConnections).set({
      lastVerifiedAt: new Date(),
      lastErrorCode: null,
    }).where(and(
      eq(googleConnections.id, connection.id),
      eq(googleConnections.tenantId, actor.tenantId),
      eq(googleConnections.status, "active"),
    ));
    await tx.insert(googleIntegrationAudit).values({
      tenantId: actor.tenantId,
      connectionId: connection.id,
      actorUserId: actor.userId,
      service,
      operation,
      action: "google_api_request",
      outcome: "success",
    });
  });
  return payload as T;
}

export async function revokeGoogleConnection(connectionId: string) {
  const { result } = await withActiveTenant(async (tx, actor) => {
    if (actor.role !== "owner" && actor.role !== "admin") throw new TenantAccessError();
    const [existing] = await tx.select().from(googleConnections).where(and(
      eq(googleConnections.tenantId, actor.tenantId),
      eq(googleConnections.id, connectionId),
      isNull(googleConnections.revokedAt),
    )).for("update");
    if (!existing) throw new TenantAccessError();
    const now = new Date();
    const revocation = prepareGoogleRevocation(existing, now);
    await tx.update(googleConnections).set(revocation)
      .where(and(eq(googleConnections.tenantId, actor.tenantId), eq(googleConnections.id, existing.id)));
    await tx.update(googleAgentGrants).set({
      revokedAt: now,
      revokedByUserId: actor.userId,
    }).where(and(
      eq(googleAgentGrants.tenantId, actor.tenantId),
      eq(googleAgentGrants.connectionId, existing.id),
      isNull(googleAgentGrants.revokedAt),
    ));
    await tx.insert(googleIntegrationAudit).values({
      tenantId: actor.tenantId,
      connectionId: existing.id,
      actorUserId: actor.userId,
      action: "connection_revoked",
      outcome: "success",
    });
    return { id: existing.id, remoteRevocation: revocation.revocationState };
  });
  return result;
}

export async function processGoogleRevocation(connectionId: string) {
  const { result } = await withActiveTenant(async (tx, actor) => {
    if (actor.role !== "owner" && actor.role !== "admin") throw new TenantAccessError();
    const [connection] = await tx.select().from(googleConnections).where(and(
      eq(googleConnections.tenantId, actor.tenantId),
      eq(googleConnections.id, connectionId),
      eq(googleConnections.status, "revoked"),
      eq(googleConnections.revocationState, "pending"),
    )).for("update");
    if (!connection?.revocationTokenCiphertext || !connection.revocationExpiresAt || !connection.revokedAt) {
      throw new TenantAccessError();
    }

    const deadline = new Date(Math.min(
      connection.revocationExpiresAt.getTime(),
      connection.revokedAt.getTime() + GOOGLE_REVOCATION_RETENTION_MS,
    ));
    const revocation = await attemptGoogleRevocation(connection.revocationTokenCiphertext, deadline);
    await tx.update(googleConnections).set(revocation)
      .where(and(eq(googleConnections.tenantId, actor.tenantId), eq(googleConnections.id, connection.id)));
    await tx.insert(googleIntegrationAudit).values({
      tenantId: actor.tenantId,
      connectionId: connection.id,
      actorUserId: actor.userId,
      action: "google_token_revocation",
      outcome: revocation.revocationState,
      errorCode: revocation.lastErrorCode,
    });
    return { remoteRevocation: revocation.revocationState };
  });
  return result;
}

export async function listGoogleIntegrationSnapshot() {
  const { result, membership } = await withActiveTenant(async (tx, actor) => {
    if (actor.role !== "owner" && actor.role !== "admin") throw new TenantAccessError();
    const connections = await tx.select({
      id: googleConnections.id,
      email: googleConnections.email,
      scopes: googleConnections.scopes,
      status: googleConnections.status,
      connectedAt: googleConnections.connectedAt,
      lastVerifiedAt: googleConnections.lastVerifiedAt,
      revokedAt: googleConnections.revokedAt,
      lastErrorCode: googleConnections.lastErrorCode,
      revocationState: googleConnections.revocationState,
      revocationExpiresAt: googleConnections.revocationExpiresAt,
    }).from(googleConnections).where(and(
      eq(googleConnections.tenantId, actor.tenantId),
      eq(googleConnections.provider, "google"),
    ));
    const grants = await tx.select({
      id: googleAgentGrants.id,
      connectionId: googleAgentGrants.connectionId,
      agentId: googleAgentGrants.agentId,
      service: googleAgentGrants.service,
      operation: googleAgentGrants.operation,
      createdAt: googleAgentGrants.createdAt,
      revokedAt: googleAgentGrants.revokedAt,
    }).from(googleAgentGrants).where(eq(googleAgentGrants.tenantId, actor.tenantId));
    const audit = await tx.select({
      action: googleIntegrationAudit.action,
      outcome: googleIntegrationAudit.outcome,
      errorCode: googleIntegrationAudit.errorCode,
      createdAt: googleIntegrationAudit.createdAt,
      service: googleIntegrationAudit.service,
      operation: googleIntegrationAudit.operation,
      agentId: googleIntegrationAudit.agentId,
    }).from(googleIntegrationAudit).where(eq(googleIntegrationAudit.tenantId, actor.tenantId))
      .orderBy(googleIntegrationAudit.createdAt).limit(50);
    return { connections, grants, audit };
  });
  const clientConfigured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  let encryptionConfigured = false;
  try {
    assertGoogleEncryptionConfigured();
    encryptionConfigured = true;
  } catch (error) {
    if (!(error instanceof GoogleIntegrationConfigurationError)) throw error;
  }
  return {
    canManage: membership.role === "owner" || membership.role === "admin",
    configured: clientConfigured && encryptionConfigured,
    configuration: {
      oauthClient: clientConfigured,
      tokenEncryption: encryptionConfigured,
    },
    availableServices: ["calendar", "gmail"],
    plannedServices: ["drive", "docs", "sheets", "slides", "meet"],
    requiredScopes: GOOGLE_SCOPES,
    connections: result.connections,
    grants: result.grants,
    audit: result.audit,
  };
}
