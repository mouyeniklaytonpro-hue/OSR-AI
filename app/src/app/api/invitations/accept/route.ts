import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuthenticatedUser, AuthenticationRequiredError } from "@/lib/auth-context.server";
import { getDatabase, TenantAccessError } from "@/lib/db/database";
import {
  tenantInvitations,
  tenantMemberships,
  tenants,
} from "@/lib/db/schema";
import { and, eq, sql } from "drizzle-orm";

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser();
    if (!user.emailVerified) {
      return NextResponse.json(
        { error: "Vérifiez votre adresse e-mail avant d'accepter une invitation." },
        { status: 403 },
      );
    }
    const body: unknown = await request.json().catch(() => null);
    const token =
      typeof body === "object" && body !== null
        ? (body as Record<string, unknown>).token
        : undefined;
    if (typeof token !== "string" || token.length < 32 || token.length > 128) {
      return NextResponse.json({ error: "Invitation invalide." }, { status: 400 });
    }

    const tokenHash = createHash("sha256").update(token).digest("hex");
    const accepted = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`
        select
          set_config('app.tenant_id', '', true),
          set_config('app.user_id', ${user.id}, true),
          set_config('app.tenant_membership_verified', '', true),
          set_config('app.invitation_token_hash', ${tokenHash}, true)
      `);

      const [invitation] = await transaction
        .select()
        .from(tenantInvitations)
        .where(eq(tenantInvitations.tokenHash, tokenHash))
        .limit(1);

      if (
        !invitation ||
        invitation.status !== "pending" ||
        invitation.expiresAt <= new Date() ||
        invitation.email.toLowerCase() !== user.email.toLowerCase()
      ) {
        throw new TenantAccessError();
      }
      await transaction.execute(sql`
        select set_config('app.tenant_id', ${invitation.tenantId}, true)
      `);
      const [existingMembership] = await transaction
        .select({ userId: tenantMemberships.userId })
        .from(tenantMemberships)
        .where(
          and(
            eq(tenantMemberships.tenantId, invitation.tenantId),
            eq(tenantMemberships.userId, user.id),
          ),
        )
        .limit(1);
      if (existingMembership) {
        throw new TenantAccessError();
      }
      await transaction.insert(tenantMemberships).values({
        tenantId: invitation.tenantId,
        userId: user.id,
        role: invitation.role,
      });
      const [tenant] = await transaction
        .select({ id: tenants.id, status: tenants.status })
        .from(tenants)
        .where(eq(tenants.id, invitation.tenantId))
        .limit(1);
      if (!tenant || tenant.status !== "active") {
        throw new TenantAccessError();
      }
      await transaction
        .update(tenantInvitations)
        .set({ status: "accepted", acceptedAt: new Date() })
        .where(eq(tenantInvitations.id, invitation.id));

      return { tenantId: invitation.tenantId };
    });

    const response = NextResponse.json({ tenantId: accepted.tenantId });
    response.cookies.set("osr_active_tenant", accepted.tenantId, {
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
      return NextResponse.json(
        { error: "Invitation invalide, expirée ou non destinée à votre compte." },
        { status: 403 },
      );
    }
    throw error;
  }
}
