import "server-only";

import { timingSafeEqual } from "node:crypto";
import { and, eq, lte, or, sql } from "drizzle-orm";
import {
  TenantAccessError,
  withTenantContext,
  type TenantMembershipContext,
  type TenantTransaction,
} from "./db/database";
import { googleConnections, googleIntegrationAudit } from "./db/schema";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class GooglePurgeConfigurationError extends Error {
  constructor() {
    super("La tâche de purge Google n'est pas configurée correctement.");
    this.name = "GooglePurgeConfigurationError";
  }
}

export function authenticateGooglePurge(authorization: string | null): boolean {
  const secret = process.env.GOOGLE_REVOCATION_PURGE_SECRET;
  if (!secret || !/^[0-9a-f]{64}$/i.test(secret)) throw new GooglePurgeConfigurationError();
  const expected = Buffer.from(`Bearer ${secret}`, "utf8");
  const received = Buffer.from(authorization ?? "", "utf8");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function googlePurgeContext() {
  const tenantId = process.env.GOOGLE_REVOCATION_PURGE_TENANT_ID;
  const userId = process.env.GOOGLE_REVOCATION_PURGE_USER_ID;
  if (!tenantId || !userId || !uuidPattern.test(tenantId) || !uuidPattern.test(userId)) {
    throw new GooglePurgeConfigurationError();
  }
  return { tenantId, userId };
}

export async function purgeExpiredGoogleRevocationsInTransaction(
  tx: TenantTransaction,
  actor: TenantMembershipContext,
) {
  if (actor.role !== "owner" && actor.role !== "admin") throw new TenantAccessError();
  const expired = await tx.update(googleConnections).set({
    revocationState: "expired",
    revocationTokenCiphertext: null,
    revocationExpiresAt: null,
    lastErrorCode: "google_revoke_expired",
  }).where(and(
    eq(googleConnections.tenantId, actor.tenantId),
    eq(googleConnections.status, "revoked"),
    eq(googleConnections.revocationState, "pending"),
    or(
      lte(googleConnections.revocationExpiresAt, sql`statement_timestamp()`),
      lte(googleConnections.revokedAt, sql`statement_timestamp() - interval '7 days'`),
    ),
  )).returning({ id: googleConnections.id });
  if (expired.length) {
    await tx.insert(googleIntegrationAudit).values(expired.map(({ id }) => ({
      tenantId: actor.tenantId,
      connectionId: id,
      actorUserId: actor.userId,
      action: "google_token_revocation",
      outcome: "expired",
      errorCode: "google_revoke_expired",
    })));
  }
  return { expiredCount: expired.length };
}

export async function purgeExpiredGoogleRevocations() {
  const { tenantId, userId } = googlePurgeContext();
  return withTenantContext(userId, tenantId, purgeExpiredGoogleRevocationsInTransaction);
}
