import "server-only";

import { eq } from "drizzle-orm";
import type { CompanyProfile } from "@/lib/company-profile";
import { withActiveTenant } from "@/lib/auth-context.server";
import { tenants, tenantSettings } from "@/lib/db/schema";

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isBusinessContext(
  value: unknown,
): value is NonNullable<CompanyProfile["businessContext"]> {
  if (typeof value !== "object" || value === null) return false;
  const context = value as Record<string, unknown>;
  return (
    isStringArray(context.confirmedInformation) &&
    isStringArray(context.hypotheses) &&
    isStringArray(context.missingInformation)
  );
}

export async function getActiveCompanyProfile(): Promise<CompanyProfile> {
  const { result, tenantId } = await withActiveTenant(
    async (transaction, membership) => {
    const [row] = await transaction
      .select({
        name: tenants.name,
        settings: tenantSettings.settings,
      })
      .from(tenants)
      .innerJoin(tenantSettings, eq(tenantSettings.tenantId, tenants.id))
      .where(eq(tenants.id, membership.tenantId))
      .limit(1);

    return row;
    },
  );

  const settings =
    typeof result?.settings === "object" && result.settings !== null
      ? (result.settings as Record<string, unknown>)
      : {};
  const savedProfile =
    typeof settings.businessProfile === "object" &&
    settings.businessProfile !== null
      ? (settings.businessProfile as Record<string, unknown>)
      : {};

  return {
    id: tenantId,
    name: result?.name ?? "",
    services: isStringArray(savedProfile.services)
      ? savedProfile.services
      : [],
    ...(typeof savedProfile.deliveryModel === "string"
      ? { deliveryModel: savedProfile.deliveryModel }
      : {}),
    ...(isBusinessContext(savedProfile.businessContext)
      ? { businessContext: savedProfile.businessContext }
      : {}),
  };
}
