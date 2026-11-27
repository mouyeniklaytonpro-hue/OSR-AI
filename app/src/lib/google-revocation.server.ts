import "server-only";

import { decryptGoogleSecret } from "./google-crypto.server";

export const GOOGLE_REVOCATION_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export function prepareGoogleRevocation(
  connection: { refreshTokenCiphertext: string | null; accessTokenCiphertext: string | null },
  now: Date,
) {
  const token = connection.refreshTokenCiphertext ?? connection.accessTokenCiphertext;
  return {
    status: "revoked" as const,
    revokedAt: now,
    accessTokenCiphertext: null,
    refreshTokenCiphertext: null,
    accessTokenExpiresAt: null,
    revocationState: token ? "pending" : "not_required",
    revocationTokenCiphertext: token,
    revocationExpiresAt: token ? new Date(now.getTime() + GOOGLE_REVOCATION_RETENTION_MS) : null,
    lastErrorCode: null,
  };
}

export async function attemptGoogleRevocation(
  ciphertext: string,
  expiresAt: Date,
) {
  let outcome: "confirmed" | "pending" | "expired";
  if (expiresAt.getTime() <= Date.now()) {
    outcome = "expired";
  } else {
    const token = decryptGoogleSecret(ciphertext);
    let response: Response | undefined;
    try {
      response = await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      // The caller records the failure without storing the provider error or token.
    }
    if (response?.body) await response.body.cancel();
    outcome = response?.ok ? "confirmed" :
      expiresAt.getTime() <= Date.now() ? "expired" : "pending";
  }
  const errorCode = outcome === "pending" ? "google_revoke_failed" : outcome === "expired" ? "google_revoke_expired" : null;
  return {
    revocationState: outcome,
    revocationTokenCiphertext: outcome === "pending" ? ciphertext : null,
    revocationExpiresAt: outcome === "pending" ? expiresAt : null,
    lastErrorCode: errorCode,
  };
}
