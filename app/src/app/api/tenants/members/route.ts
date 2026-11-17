import { and, eq } from "drizzle-orm";
import { connection, NextResponse } from "next/server";
import {
  AuthenticationRequiredError,
  withActiveTenant,
} from "@/lib/auth-context.server";
import { TenantAccessError } from "@/lib/db/database";
import { tenantMemberships, users } from "@/lib/db/schema";

const USER_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET() {
  await connection();
  try {
    const { result } = await withActiveTenant(async (transaction, membership) => {
      if (membership.role !== "owner" && membership.role !== "admin") {
        throw new TenantAccessError();
      }

      return transaction
        .select({
          userId: tenantMemberships.userId,
          name: users.name,
          email: users.email,
          role: tenantMemberships.role,
          joinedAt: tenantMemberships.createdAt,
        })
        .from(tenantMemberships)
        .innerJoin(users, eq(tenantMemberships.userId, users.id))
        .where(eq(tenantMemberships.tenantId, membership.tenantId));
    });

    return NextResponse.json({ members: result });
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

export async function PATCH(request: Request) {
  try {
    const body: unknown = await request.json().catch(() => null);
    if (typeof body !== "object" || body === null) {
      return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
    }

    const data = body as Record<string, unknown>;
    if (
      typeof data.userId !== "string" ||
      !USER_ID_PATTERN.test(data.userId) ||
      (data.role !== "admin" && data.role !== "member")
    ) {
      return NextResponse.json(
        { error: "Utilisateur ou rôle invalide." },
        { status: 400 },
      );
    }
    const userId = data.userId;
    const role = data.role;

    await withActiveTenant(async (transaction, actor) => {
      if (actor.role !== "owner" && actor.role !== "admin") {
        throw new TenantAccessError();
      }
      const [target] = await transaction
        .select({ role: tenantMemberships.role })
        .from(tenantMemberships)
        .where(
          and(
            eq(tenantMemberships.tenantId, actor.tenantId),
            eq(tenantMemberships.userId, userId),
          ),
        )
        .limit(1);
      if (
        !target ||
        target.role === "owner" ||
        (actor.role === "admin" && (target.role !== "member" || role === "admin"))
      ) {
        throw new TenantAccessError();
      }

      await transaction
        .update(tenantMemberships)
        .set({ role })
        .where(
          and(
            eq(tenantMemberships.tenantId, actor.tenantId),
            eq(tenantMemberships.userId, userId),
          ),
        );
    });
    return NextResponse.json({ updated: true });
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

export async function DELETE(request: Request) {
  try {
    const body: unknown = await request.json().catch(() => null);
    const userId =
      typeof body === "object" && body !== null
        ? (body as Record<string, unknown>).userId
        : undefined;
    if (typeof userId !== "string" || !USER_ID_PATTERN.test(userId)) {
      return NextResponse.json({ error: "Utilisateur invalide." }, { status: 400 });
    }

    await withActiveTenant(async (transaction, actor) => {
      if (actor.role !== "owner" && actor.role !== "admin") {
        throw new TenantAccessError();
      }
      const [target] = await transaction
        .select({ role: tenantMemberships.role })
        .from(tenantMemberships)
        .where(
          and(
            eq(tenantMemberships.tenantId, actor.tenantId),
            eq(tenantMemberships.userId, userId),
          ),
        )
        .limit(1);
      if (
        !target ||
        target.role === "owner" ||
        (actor.role === "admin" && target.role !== "member")
      ) {
        throw new TenantAccessError();
      }
      await transaction
        .delete(tenantMemberships)
        .where(
          and(
            eq(tenantMemberships.tenantId, actor.tenantId),
            eq(tenantMemberships.userId, userId),
          ),
        );
    });
    return NextResponse.json({ removed: true });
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
