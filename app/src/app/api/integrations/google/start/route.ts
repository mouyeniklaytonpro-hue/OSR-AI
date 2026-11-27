import { createHash, randomBytes } from "node:crypto";
import { lt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getApplicationBaseURL } from "@/lib/auth.server";
import {
  AuthenticationRequiredError,
  withActiveTenant,
} from "@/lib/auth-context.server";
import { TenantAccessError } from "@/lib/db/database";
import { googleOAuthStates } from "@/lib/db/schema";
import {
  encryptGoogleSecret,
  assertGoogleEncryptionConfigured,
  GoogleIntegrationConfigurationError,
} from "@/lib/google-crypto.server";
import {
  GoogleIntegrationError,
  GOOGLE_SCOPES,
  isGoogleService,
} from "@/lib/google-workspace.server";
import { logServerError } from "@/lib/mission-diagnostics";

export async function POST(request: Request) {
  try {
    const baseURL = getApplicationBaseURL();
    if (request.headers.get("origin") !== baseURL) {
      return Response.json({ error: "Origine non autorisée." }, { status: 403 });
    }
    const form = await request.formData();
    const serviceValue = form.get("service");
    if (!isGoogleService(serviceValue) || !(serviceValue in GOOGLE_SCOPES)) {
      return Response.json({ error: "Service Google non disponible." }, { status: 400 });
    }
    const service = serviceValue as keyof typeof GOOGLE_SCOPES;
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      throw new GoogleIntegrationError("L’intégration Google n’est pas configurée sur ce serveur.", "integration_not_configured", 503);
    }
    assertGoogleEncryptionConfigured();

    const rawState = randomBytes(32).toString("base64url");
    const verifier = randomBytes(48).toString("base64url");
    const stateHash = createHash("sha256").update(rawState).digest("hex");
    const redirectUri = new URL("/api/integrations/google/callback", baseURL).toString();
    await withActiveTenant(async (tx, actor) => {
      if (actor.role !== "owner" && actor.role !== "admin") throw new TenantAccessError();
      await tx.delete(googleOAuthStates).where(lt(googleOAuthStates.expiresAt, new Date()));
      await tx.insert(googleOAuthStates).values({
        stateHash,
        tenantId: actor.tenantId,
        userId: actor.userId,
        service,
        pkceVerifierCiphertext: encryptGoogleSecret(verifier),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });
    });
    const authorization = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authorization.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: `openid email ${GOOGLE_SCOPES[service]}`,
      state: rawState,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      access_type: "offline",
      include_granted_scopes: "true",
      prompt: "consent",
    }).toString();
    const response = NextResponse.redirect(authorization, 303);
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.cookies.set(`osr_google_oauth_${rawState}`, rawState, {
      httpOnly: true,
      secure: new URL(baseURL).protocol === "https:",
      sameSite: "lax",
      path: "/api/integrations/google/callback",
      maxAge: 600,
    });
    return response;
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) {
      return Response.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof TenantAccessError) {
      return Response.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof GoogleIntegrationError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status });
    }
    if (error instanceof GoogleIntegrationConfigurationError) {
      return Response.json({ error: error.message, code: "integration_not_configured" }, { status: 503 });
    }
    const reference = logServerError("/api/integrations/google", "POST start", error);
    return Response.json({ error: "Impossible de démarrer la connexion Google.", reference }, { status: 500 });
  }
}
