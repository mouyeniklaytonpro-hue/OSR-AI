import { eq } from "drizzle-orm";
import { connection, NextResponse } from "next/server";
import {
  AuthenticationRequiredError,
  withActiveTenant,
} from "@/lib/auth-context.server";
import { getActiveCompanyProfile } from "@/lib/active-company.server";
import { TenantAccessError } from "@/lib/db/database";
import { tenants, tenantSettings } from "@/lib/db/schema";

export async function GET() {
  await connection();
  try {
    return NextResponse.json(await getActiveCompanyProfile(), {
      headers: { "Cache-Control": "no-store" },
    });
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
      typeof data.name !== "string" ||
      !data.name.trim() ||
      data.name.trim().length > 160 ||
      !Array.isArray(data.services) ||
      !data.services.every(
        (service) => typeof service === "string" && service.length <= 160,
      ) ||
      (data.deliveryModel !== undefined &&
        typeof data.deliveryModel !== "string")
    ) {
      return NextResponse.json(
        { error: "Le profil d'entreprise est invalide." },
        { status: 400 },
      );
    }

    const name = data.name.trim();
    const services = [
      ...new Set(
        data.services
          .filter((value): value is string => typeof value === "string")
          .map((value) => value.trim())
          .filter(Boolean),
      ),
    ];
    const deliveryModel =
      typeof data.deliveryModel === "string"
        ? data.deliveryModel.trim().slice(0, 500)
        : undefined;
    if (services.length > 30) {
      return NextResponse.json(
        { error: "Le profil ne peut pas contenir plus de 30 services." },
        { status: 400 },
      );
    }

    await withActiveTenant(async (transaction, membership) => {
      if (membership.role !== "owner" && membership.role !== "admin") {
        throw new TenantAccessError();
      }

      await transaction
        .update(tenants)
        .set({ name })
        .where(eq(tenants.id, membership.tenantId));

      const [current] = await transaction
        .select({ settings: tenantSettings.settings })
        .from(tenantSettings)
        .where(eq(tenantSettings.tenantId, membership.tenantId))
        .limit(1);
      const previous =
        typeof current?.settings === "object" && current.settings !== null
          ? (current.settings as Record<string, unknown>)
          : {};
      const currentBusinessProfile =
        typeof previous.businessProfile === "object" &&
        previous.businessProfile !== null
          ? (previous.businessProfile as Record<string, unknown>)
          : {};
      await transaction
        .update(tenantSettings)
        .set({
          settings: {
            ...previous,
            businessProfile: {
              ...currentBusinessProfile,
              services,
              ...(deliveryModel !== undefined
                ? { deliveryModel }
                : currentBusinessProfile.deliveryModel
                  ? { deliveryModel: currentBusinessProfile.deliveryModel }
                  : {}),
            },
          },
        })
        .where(eq(tenantSettings.tenantId, membership.tenantId));
    });

    return NextResponse.json(await getActiveCompanyProfile());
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