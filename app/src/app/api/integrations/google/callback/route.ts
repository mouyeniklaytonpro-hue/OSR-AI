import { createHash, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getApplicationBaseURL } from "@/lib/auth.server";
import { decryptGoogleSecret } from "@/lib/google-crypto.server";
import {
  consumeGoogleOAuthState,
  saveGoogleTokens,
  verifyGoogleServiceAccess,
} from "@/lib/google-workspace.server";
import { logServerError } from "@/lib/mission-diagnostics";

function finish(result: string, rawState: string) {
  const response = NextResponse.redirect(new URL(`/?integration=${encodeURIComponent(result)}`, getApplicationBaseURL()));
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.cookies.set(`osr_google_oauth_${rawState}`, "", {
    httpOnly: true,
    secure: new URL(getApplicationBaseURL()).protocol === "https:",
    sameSite: "lax",
    path: "/api/integrations/google/callback",
    maxAge: 0,
  });
  return response;
}

function sameState(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawState = url.searchParams.get("state") ?? "";
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(rawState)) return finish("oauth_state_invalid", "invalid");
  const cookie = (await cookies()).get(`osr_google_oauth_${rawState}`)?.value ?? "";
  if (!sameState(rawState, cookie)) return finish("oauth_state_invalid", rawState);

  try {
    const stateHash = createHash("sha256").update(rawState).digest("hex");
    const { result: { state, actor } } = await consumeGoogleOAuthState(stateHash);
    if (url.searchParams.has("error")) return finish("oauth_cancelled", rawState);
    const code = url.searchParams.get("code");
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!code || !clientId || !clientSecret) return finish("oauth_failed", rawState);

    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: new URL("/api/integrations/google/callback", getApplicationBaseURL()).toString(),
        grant_type: "authorization_code",
        code_verifier: decryptGoogleSecret(state.pkceVerifierCiphertext),
      }),
      cache: "no-store",
      redirect: "error",
    });
    const tokenPayload: unknown = await tokenResponse.json().catch(() => null);
    if (!tokenResponse.ok || typeof tokenPayload !== "object" || tokenPayload === null ||
        !("access_token" in tokenPayload) || typeof tokenPayload.access_token !== "string" ||
        !("scope" in tokenPayload) || typeof tokenPayload.scope !== "string" ||
        !("expires_in" in tokenPayload) || typeof tokenPayload.expires_in !== "number") {
      return finish("oauth_failed", rawState);
    }

    const userResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenPayload.access_token}` },
      cache: "no-store",
      redirect: "error",
    });
    const userPayload: unknown = await userResponse.json().catch(() => null);
    if (!userResponse.ok || typeof userPayload !== "object" || userPayload === null ||
        !("sub" in userPayload) || typeof userPayload.sub !== "string" ||
        !("email" in userPayload) || typeof userPayload.email !== "string" ||
        !("email_verified" in userPayload) || userPayload.email_verified !== true) {
      return finish("oauth_failed", rawState);
    }
    await verifyGoogleServiceAccess(tokenPayload.access_token, state.service);
    const scopes = tokenPayload.scope.split(/\s+/).filter(Boolean);
    const responseRefreshToken =
      "refresh_token" in tokenPayload && typeof tokenPayload.refresh_token === "string"
        ? tokenPayload.refresh_token
        : undefined;
    await saveGoogleTokens({
      accountId: userPayload.sub,
      email: userPayload.email,
      scopes,
      accessToken: tokenPayload.access_token,
      refreshToken: responseRefreshToken,
      expiresIn: tokenPayload.expires_in,
      connectedByUserId: actor.userId,
      service: state.service,
    });
    return finish("google_connected", rawState);
  } catch (error) {
    const reference = logServerError("/api/integrations/google", "GET callback", error);
    return finish(`oauth_error_${reference}`, rawState);
  }
}
