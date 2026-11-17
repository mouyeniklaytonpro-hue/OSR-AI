import { connection, NextResponse } from "next/server";
import {
  AuthenticationRequiredError,
  listUserTenants,
  requireAuthenticatedUser,
  ACTIVE_TENANT_COOKIE,
} from "@/lib/auth-context.server";
import { cookies } from "next/headers";

export async function GET() {
  await connection();
  try {
    const user = await requireAuthenticatedUser();
    const tenants = await listUserTenants(user.id);
    const activeTenantId = (await cookies()).get(ACTIVE_TENANT_COOKIE)?.value;
    const activeTenant = tenants.find(({ id }) => id === activeTenantId);

    return NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerified: user.emailVerified,
      },
      tenants,
      activeTenantId: activeTenant?.id ?? null,
    });
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    throw error;
  }
}
