import "server-only";

import { headers, cookies } from "next/headers";
import { and, eq } from "drizzle-orm";
import { getAuth } from "@/lib/auth.server";
import {
  TenantAccessError,
  withTenantContext,
  withUserContext,
  type TenantMembershipContext,
} from "@/lib/db/database";
import { tenantMemberships, tenants } from "@/lib/db/schema";

export const ACTIVE_TENANT_COOKIE = "osr_active_tenant";

export class AuthenticationRequiredError extends Error {
  constructor() {
    super("Authentification requise.");
    this.name = "AuthenticationRequiredError";
  }
}

export async function requireAuthenticatedUser() {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) throw new AuthenticationRequiredError();
  return session.user;
}

export async function withActiveTenant<Result>(
  operation: Parameters<typeof withTenantContext<Result>>[2],
): Promise<{
  result: Result;
  user: Awaited<ReturnType<typeof requireAuthenticatedUser>>;
  membership: TenantMembershipContext;
  tenantId: string;
}> {
  const user = await requireAuthenticatedUser();
  const tenantId = (await cookies()).get(ACTIVE_TENANT_COOKIE)?.value;
  if (!tenantId) throw new TenantAccessError();

  let membership: TenantMembershipContext | undefined;
  const result = await withTenantContext(user.id, tenantId, async (transaction, context) => {
    membership = context;
    return operation(transaction, context);
  });

  if (!membership) throw new TenantAccessError();
  return { result, user, membership, tenantId };
}

export async function listUserTenants(userId: string) {
  return withUserContext(userId, (transaction) =>
    transaction
      .select({
        id: tenants.id,
        name: tenants.name,
        slug: tenants.slug,
        role: tenantMemberships.role,
      })
      .from(tenantMemberships)
      .innerJoin(tenants, eq(tenantMemberships.tenantId, tenants.id))
      .where(
        and(
          eq(tenantMemberships.userId, userId),
          eq(tenants.status, "active"),
        ),
      )
      .orderBy(tenants.createdAt),
  );
}
