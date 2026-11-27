import { eq } from "drizzle-orm";
import { connection, NextResponse } from "next/server";
import {
  AuthenticationRequiredError,
  listUserTenants,
  requireAuthenticatedUser,
  withActiveTenant,
  ACTIVE_TENANT_COOKIE,
} from "@/lib/auth-context.server";
import { cookies } from "next/headers";
import { workspaces as workspaceTable } from "@/lib/db/schema";
import { logServerError } from "@/lib/mission-diagnostics";

export async function GET() {
  await connection();
  try {
    const user = await requireAuthenticatedUser();
    const tenants = await listUserTenants(user.id);
    const activeTenantId = (await cookies()).get(ACTIVE_TENANT_COOKIE)?.value;
    const activeTenant = tenants.find(({ id }) => id === activeTenantId);
    const workspaces = activeTenant
      ? (await withActiveTenant((transaction, membership) =>
          transaction
            .select({ id: workspaceTable.id, name: workspaceTable.name })
            .from(workspaceTable)
            .where(eq(workspaceTable.tenantId, membership.tenantId))
            .orderBy(workspaceTable.createdAt),
        )).result
      : [];

    return NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerified: user.emailVerified,
      },
      tenants,
      activeTenantId: activeTenant?.id ?? null,
      workspaces,
    });
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    const reference = logServerError("/api/session", "GET", error);
    return NextResponse.json({ error: "Impossible de charger la session.", reference }, { status: 500 });
  }
}
