import { and, eq } from "drizzle-orm";
import { connection, NextResponse } from "next/server";
import {
  ACTIVE_TENANT_COOKIE,
  AuthenticationRequiredError,
  listUserTenants,
  requireAuthenticatedUser,
} from "@/lib/auth-context.server";
import {
  createTenantForUser,
  TenantAccessError,
  withUserContext,
} from "@/lib/db/database";
import { tenantMemberships, tenants } from "@/lib/db/schema";

const SLUG_PATTERN = /^[a-z0-9]+([a-z0-9-]*[a-z0-9])?$/;

export async function GET() {
  await connection();
  try {
    const user = await requireAuthenticatedUser();
    return NextResponse.json({ tenants: await listUserTenants(user.id) });
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    throw error;
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const body: unknown = await request.json().catch(() => null);
    if (typeof body !== "object" || body === null) {
      return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
    }

    const data = body as Record<string, unknown>;
    if (
      typeof data.name !== "string" ||
      typeof data.slug !== "string" ||
      !data.name.trim() ||
      !SLUG_PATTERN.test(data.slug.trim().toLowerCase())
    ) {
      return NextResponse.json(
        { error: "Nom d'entreprise ou identifiant invalide." },
        { status: 400 },
      );
    }

    const tenant = await createTenantForUser(user.id, {
      name: data.name,
      slug: data.slug,
    });
    const response = NextResponse.json({ tenant }, { status: 201 });
    response.cookies.set(ACTIVE_TENANT_COOKIE, tenant.id, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    return response;
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof TenantAccessError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "23505"
    ) {
      return NextResponse.json(
        { error: "Cet identifiant d'entreprise est déjà utilisé." },
        { status: 409 },
      );
    }
    throw error;
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const body: unknown = await request.json().catch(() => null);
    const tenantId =
      typeof body === "object" && body !== null
        ? (body as Record<string, unknown>).tenantId
        : undefined;
    if (
      typeof tenantId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        tenantId,
      )
    ) {
      return NextResponse.json({ error: "Entreprise invalide." }, { status: 400 });
    }

    await withUserContext(user.id, async (transaction) => {
      const [membership] = await transaction
        .select({ tenantId: tenantMemberships.tenantId })
        .from(tenantMemberships)
        .innerJoin(tenants, eq(tenantMemberships.tenantId, tenants.id))
        .where(
          and(
            eq(tenantMemberships.userId, user.id),
            eq(tenantMemberships.tenantId, tenantId),
            eq(tenants.status, "active"),
          ),
        )
        .limit(1);
      if (!membership) throw new TenantAccessError();
    });

    const response = NextResponse.json({ activeTenantId: tenantId });
    response.cookies.set(ACTIVE_TENANT_COOKIE, tenantId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    return response;
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof TenantAccessError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    throw error;
  }
}
