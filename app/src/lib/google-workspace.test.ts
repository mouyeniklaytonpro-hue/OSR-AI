import assert from "node:assert/strict";
import { test } from "node:test";
import {
  authorizeGoogleAgent,
  assertGoogleConnectionNotRevoked,
  canGoogleServicePerform,
  googleOAuthErrorCode,
  googleServiceConfigured,
  GoogleIntegrationError,
  googleApiFetch,
  refreshGoogleAccessToken,
  verifyGoogleServiceAccess,
} from "./google-workspace.server";
import { encryptGoogleSecret } from "./google-crypto.server";
import { attemptGoogleRevocation, GOOGLE_REVOCATION_RETENTION_MS, prepareGoogleRevocation } from "./google-revocation.server";
import { GET as getGoogleData } from "../app/api/integrations/google/data/route";
import { POST as purgeGoogleTokens } from "../app/api/internal/google-revocation-purge/route";
import { googlePurgeContext, GooglePurgeConfigurationError } from "./google-revocation-purge.server";

test("la tâche de purge refuse toute requête sans secret valide", async () => {
  const previous = process.env.GOOGLE_REVOCATION_PURGE_SECRET;
  process.env.GOOGLE_REVOCATION_PURGE_SECRET = "ab".repeat(32);
  try {
    for (const authorization of [undefined, "Bearer wrong", `Bearer ${"cd".repeat(32)}`]) {
      const request = new Request("https://example.test/api/internal/google-revocation-purge", {
        method: "POST",
        headers: authorization ? { authorization } : {},
      });
      assert.equal((await purgeGoogleTokens(request)).status, 401);
    }
  } finally {
    if (previous === undefined) delete process.env.GOOGLE_REVOCATION_PURGE_SECRET;
    else process.env.GOOGLE_REVOCATION_PURGE_SECRET = previous;
  }
});

test("le tenant et l'utilisateur de purge proviennent exclusivement de la configuration serveur", () => {
  const tenant = process.env.GOOGLE_REVOCATION_PURGE_TENANT_ID;
  const user = process.env.GOOGLE_REVOCATION_PURGE_USER_ID;
  try {
    process.env.GOOGLE_REVOCATION_PURGE_TENANT_ID = "00000000-0000-4000-8000-000000000001";
    process.env.GOOGLE_REVOCATION_PURGE_USER_ID = "00000000-0000-4000-8000-000000000002";
    assert.deepEqual(googlePurgeContext(), {
      tenantId: "00000000-0000-4000-8000-000000000001",
      userId: "00000000-0000-4000-8000-000000000002",
    });
    process.env.GOOGLE_REVOCATION_PURGE_USER_ID = "invalid";
    assert.throws(() => googlePurgeContext(), GooglePurgeConfigurationError);
  } finally {
    if (tenant === undefined) delete process.env.GOOGLE_REVOCATION_PURGE_TENANT_ID;
    else process.env.GOOGLE_REVOCATION_PURGE_TENANT_ID = tenant;
    if (user === undefined) delete process.env.GOOGLE_REVOCATION_PURGE_USER_ID;
    else process.env.GOOGLE_REVOCATION_PURGE_USER_ID = user;
  }
});

test("un jeton présenté directement ne permet pas de contourner le refus d'identité", async () => {
  const originalFetch = globalThis.fetch;
  try {
    let calls = 0;
    globalThis.fetch = async () => { calls++; throw new Error("unexpected network call"); };
    const connection = {
      id: "00000000-0000-4000-8000-000000000001",
      email: "fixture@example.test",
      scopes: [],
      status: "revoked" as const,
      accessTokenCiphertext: "fake",
      refreshTokenCiphertext: null,
      accessTokenExpiresAt: new Date(),
      accessToken: "fake",
      refreshToken: null,
    };
    await assert.rejects(googleApiFetch(connection, new URL("https://example.test"), "gmail", "list"),
      (error: unknown) => error instanceof GoogleIntegrationError && error.code === "agent_identity_unavailable");
    await assert.rejects(refreshGoogleAccessToken(connection.id, "fake"),
      (error: unknown) => error instanceof GoogleIntegrationError && error.code === "agent_identity_unavailable");
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("les requêtes manipulant agentId ou connectionId sont refusées avant tout accès Google", async () => {
  const originalFetch = globalThis.fetch;
  try {
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      throw new Error("unexpected network call");
    };
    for (const agentId of ["jarvis", "marketing-seo", "sales-analytics", "unknown"]) {
      const request = new Request(`https://example.test/api/integrations/google/data?service=gmail&agentId=${agentId}&connectionId=00000000-0000-4000-8000-000000000001`);
      const response = await getGoogleData(request);
      assert.equal(response.status, 403);
      assert.equal((await response.json()).code, "agent_identity_unavailable");
    }
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("un agent choisi par le client, y compris Jarvis, ne prouve aucune identité", async () => {
  for (const agent of ["jarvis", "marketing-seo", "sales-analytics"] as const) {
    for (const connectionId of [undefined, "00000000-0000-4000-8000-000000000001"]) {
      await assert.rejects(authorizeGoogleAgent(agent, "gmail", "list", connectionId),
        (error: unknown) => error instanceof GoogleIntegrationError && error.code === "agent_identity_unavailable");
    }
  }
});

test("une connexion localement révoquée ne peut pas être réactivée", () => {
  for (const connection of [
    { status: "revoked", revokedAt: new Date() },
    { status: "active", revokedAt: new Date() },
    { status: "revoked", revokedAt: null },
  ]) {
    assert.throws(() => assertGoogleConnectionNotRevoked(connection),
      (error: unknown) => error instanceof GoogleIntegrationError && error.code === "connection_revoked");
  }
  assert.doesNotThrow(() => assertGoogleConnectionNotRevoked({ status: "active", revokedAt: null }));
});

test("révocation simulée : blocage local, échec distant puis confirmation", async () => {
  const previousKey = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  const originalFetch = globalThis.fetch;
  process.env.GOOGLE_TOKEN_ENCRYPTION_KEY = "ab".repeat(32);
  try {
    const refresh = encryptGoogleSecret("fake-refresh-token");
    const access = encryptGoogleSecret("fake-access-token");
    const now = new Date();
    const local = prepareGoogleRevocation({ refreshTokenCiphertext: refresh, accessTokenCiphertext: access }, now);
    assert.equal(local.status, "revoked");
    assert.equal(local.accessTokenCiphertext, null);
    assert.equal(local.refreshTokenCiphertext, null);
    assert.equal(local.revocationState, "pending");
    assert.equal(local.revocationTokenCiphertext, refresh);
    assert.equal(local.revocationExpiresAt?.getTime(), now.getTime() + GOOGLE_REVOCATION_RETENTION_MS);
    assert.ok(local.revocationExpiresAt);
    globalThis.fetch = async () => { throw new Error("fake network failure"); };
    const failed = await attemptGoogleRevocation(refresh, local.revocationExpiresAt);
    assert.equal(failed.revocationState, "pending");
    assert.equal(failed.revocationTokenCiphertext, refresh);
    assert.equal(failed.lastErrorCode, "google_revoke_failed");
    globalThis.fetch = async (_url, init) => {
      assert.equal(new URLSearchParams(String(init?.body)).get("token"), "fake-refresh-token");
      return new Response(null, { status: 200 });
    };
    const confirmed = await attemptGoogleRevocation(refresh, local.revocationExpiresAt);
    assert.equal(confirmed.revocationState, "confirmed");
    assert.equal(confirmed.revocationTokenCiphertext, null);
    assert.equal(confirmed.revocationExpiresAt, null);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
    else process.env.GOOGLE_TOKEN_ENCRYPTION_KEY = previousKey;
  }
});

test("révocation simulée : expiration sans appel réseau ni déchiffrement", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("unexpected network call"); };
    const result = await attemptGoogleRevocation("unreadable-ciphertext", new Date(Date.now() - 1));
    assert.equal(result.revocationState, "expired");
    assert.equal(result.revocationTokenCiphertext, null);
    assert.equal(result.revocationExpiresAt, null);
    assert.equal(result.lastErrorCode, "google_revoke_expired");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("les services implémentés n’autorisent que la lecture", () => {
  assert.equal(canGoogleServicePerform("calendar", "list"), true);
  assert.equal(canGoogleServicePerform("calendar", "read"), true);
  assert.equal(canGoogleServicePerform("calendar", "create_event"), false);
  assert.equal(canGoogleServicePerform("gmail", "list"), true);
  assert.equal(canGoogleServicePerform("gmail", "read"), true);
  assert.equal(canGoogleServicePerform("gmail", "send"), false);
  assert.equal(canGoogleServicePerform("gmail", "create_draft"), false);
});

test("la vérification appelle uniquement l’API de lecture bornée du service demandé", async () => {
  const originalFetch = globalThis.fetch;
  const requests: { url: string; authorization: string | null }[] = [];
  try {
    globalThis.fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      requests.push({
        url: String(input),
        authorization: headers.get("Authorization"),
      });
      return Response.json({ items: [] });
    };
    await verifyGoogleServiceAccess("unit-test-token", "calendar");
    await verifyGoogleServiceAccess("unit-test-token", "gmail");
    assert.equal(requests.length, 2);
    assert.match(requests[0].url, /^https:\/\/www\.googleapis\.com\/calendar\/v3\/calendars\/primary\/events\?/);
    assert.match(requests[0].url, /maxResults=1/);
    assert.match(requests[1].url, /^https:\/\/gmail\.googleapis\.com\/gmail\/v1\/users\/me\/messages\?/);
    assert.match(requests[1].url, /maxResults=1/);
    assert.deepEqual(requests.map((request) => request.authorization), [
      "Bearer unit-test-token",
      "Bearer unit-test-token",
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("une erreur de scope Google est remontée sans exposer la réponse du service", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json(
      { error: "private provider detail" },
      { status: 403 },
    );
    await assert.rejects(
      verifyGoogleServiceAccess("unit-test-token", "gmail"),
      (error: unknown) => error instanceof GoogleIntegrationError &&
        error.code === "google_scope_or_permission_denied" &&
        !error.message.includes("private provider detail"),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("les services prévus ne déclenchent pas d’appel réseau", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => {
      calls += 1;
      return Response.json({});
    };
    await assert.rejects(
      verifyGoogleServiceAccess("unit-test-token", "drive"),
      (error: unknown) => error instanceof GoogleIntegrationError &&
        error.code === "service_not_implemented",
    );
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("seuls Gmail et Calendar disposent de scopes configurés", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => {
      calls += 1;
      throw new Error("unexpected network call");
    };
    for (const service of ["drive", "docs", "sheets", "slides", "meet"] as const) {
      assert.equal(googleServiceConfigured(service), false);
      await assert.rejects(verifyGoogleServiceAccess("unit-test-token", service),
        (error: unknown) => error instanceof GoogleIntegrationError &&
          error.code === "service_not_implemented");
    }
    assert.equal(googleServiceConfigured("gmail"), true);
    assert.equal(googleServiceConfigured("calendar"), true);
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("les erreurs Google et réseau ne divulguent pas les secrets du fournisseur", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ error: "sensitive-provider-data" }, { status: 401 });
    await assert.rejects(verifyGoogleServiceAccess("sensitive-token", "calendar"),
      (error: unknown) => error instanceof GoogleIntegrationError &&
        error.code === "google_access_revoked" &&
        !error.message.includes("sensitive"));
    globalThis.fetch = async () => { throw new Error("sensitive-token"); };
    await assert.rejects(verifyGoogleServiceAccess("sensitive-token", "gmail"),
      (error: unknown) => error instanceof GoogleIntegrationError &&
        error.code === "google_network_error" &&
        !error.message.includes("sensitive"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("les erreurs OAuth non reconnues ne sont ni exposées ni journalisées comme codes", () => {
  assert.equal(googleOAuthErrorCode({ error: "invalid_grant" }), "invalid_grant");
  assert.equal(googleOAuthErrorCode({ error: "sensitive_provider_secret" }), "token_refresh_failed");
  assert.equal(googleOAuthErrorCode({ error: 42 }), "token_refresh_failed");
  assert.equal(googleOAuthErrorCode(null), "token_refresh_failed");
});
