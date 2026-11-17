import { createHash, randomBytes } from "node:crypto";
import { and, eq, lte, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import {
  AuthenticationRequiredError,
  withActiveTenant,
} from "@/lib/auth-context.server";
import { getApplicationBaseURL } from "@/lib/auth.server";
import { TenantAccessError } from "@/lib/db/database";
import { tenantInvitations, tenantMemberships, users } from "@/lib/db/schema";
import { sendApplicationEmail } from "@/lib/email.server";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json().catch(() => null);
    if (typeof body !== "object" || body === null) {
      return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
    }

    const data = body as Record<string, unknown>;
    const email =
      typeof data.email === "string" ? data.email.trim().toLowerCase() : "";
    const role = data.role;
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      (role !== "admin" && role !== "member")
    ) {
      return NextResponse.json(
        { error: "Adresse e-mail ou rôle invalide." },
        { status: 400 },
      );
    }

    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const inviteUrl = new URL("/", getApplicationBaseURL());
    inviteUrl.searchParams.set("invitation", token);
    const url = inviteUrl.toString();
    const safeUrl = escapeHtml(url);

    const { result: invitation } = await withActiveTenant(async (transaction, membership) => {
      if (membership.role !== "owner" && membership.role !== "admin") {
        throw new TenantAccessError();
      }
      if (role === "admin" && membership.role !== "owner") {
        throw new TenantAccessError();
      }

      const [existingMember] = await transaction
        .select({ userId: tenantMemberships.userId })
        .from(tenantMemberships)
        .innerJoin(users, eq(tenantMemberships.userId, users.id))
        .where(
          and(
            eq(tenantMemberships.tenantId, membership.tenantId),
            sql`lower(${users.email}) = ${email}`,
          ),
        )
        .limit(1);
      if (existingMember) {
        throw new Error("This email already belongs to a tenant member.");
      }

      await transaction
        .update(tenantInvitations)
        .set({ status: "expired" })
        .where(
          and(
            eq(tenantInvitations.email, email),
            eq(tenantInvitations.status, "pending"),
            lte(tenantInvitations.expiresAt, new Date()),
          ),
        );
      const [existingInvitation] = await transaction
        .select({ id: tenantInvitations.id })
        .from(tenantInvitations)
        .where(
          and(
            eq(tenantInvitations.email, email),
            eq(tenantInvitations.status, "pending"),
          ),
        )
        .limit(1);
      if (existingInvitation) {
        throw new Error("An invitation for this email already exists.");
      }

      const [created] = await transaction
        .insert(tenantInvitations)
        .values({
          tenantId: membership.tenantId,
          email,
          role,
          tokenHash,
          invitedByUserId: membership.userId,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        })
        .returning({ id: tenantInvitations.id });
      return created;
    });

    try {
      await sendApplicationEmail({
        to: email,
        subject: "Invitation à rejoindre un espace OSR-AI",
        text: `Vous avez reçu une invitation. Acceptez-la dans les 7 jours : ${url}`,
        html: `<p>Vous avez reçu une invitation à rejoindre un espace OSR-AI. <a href="${safeUrl}">Accepter l'invitation</a> (valable 7 jours).</p>`,
      });
    } catch (error) {
      await withActiveTenant(async (transaction) => {
        await transaction
          .delete(tenantInvitations)
          .where(eq(tenantInvitations.id, invitation.id));
      });
      throw error;
    }

    return NextResponse.json({ invitation: { id: invitation.id } }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof TenantAccessError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (
      (error instanceof Error && error.message.includes("already")) ||
      (typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505")
    ) {
      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Une invitation en attente existe déjà pour cette adresse.",
        },
        { status: 409 },
      );
    }
    throw error;
  }
}
