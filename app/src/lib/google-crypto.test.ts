import assert from "node:assert/strict";
import { test } from "node:test";
import {
  decryptGoogleSecret,
  encryptGoogleSecret,
} from "./google-crypto.server";

test("les jetons chiffrés sont récupérables et leur intégrité est vérifiée", () => {
  const previousKey = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  process.env.GOOGLE_TOKEN_ENCRYPTION_KEY = "ab".repeat(32);
  try {
    const encrypted = encryptGoogleSecret("test-token-not-a-real-credential");
    assert.notEqual(encrypted, "test-token-not-a-real-credential");
    assert.equal(decryptGoogleSecret(encrypted), "test-token-not-a-real-credential");
    const parts = encrypted.split(".");
    parts[2] = `${parts[2].startsWith("A") ? "B" : "A"}${parts[2].slice(1)}`;
    assert.throws(() => decryptGoogleSecret(parts.join(".")));
  } finally {
    if (previousKey === undefined) delete process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
    else process.env.GOOGLE_TOKEN_ENCRYPTION_KEY = previousKey;
  }
});

test("le chiffrement échoue explicitement si la clé dédiée manque", () => {
  const previousKey = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  delete process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  try {
    assert.throws(() => encryptGoogleSecret("test"), /GOOGLE_TOKEN_ENCRYPTION_KEY/);
  } finally {
    if (previousKey !== undefined) process.env.GOOGLE_TOKEN_ENCRYPTION_KEY = previousKey;
  }
});

test("les jetons chiffrés utilisent des IV distincts et refusent une autre clé", () => {
  const previousKey = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  process.env.GOOGLE_TOKEN_ENCRYPTION_KEY = "ab".repeat(32);
  try {
    const first = encryptGoogleSecret("test-token");
    const second = encryptGoogleSecret("test-token");
    assert.notEqual(first, second);
    assert.notEqual(first.split(".")[1], second.split(".")[1]);
    process.env.GOOGLE_TOKEN_ENCRYPTION_KEY = "cd".repeat(32);
    assert.throws(() => decryptGoogleSecret(first));
    assert.throws(() => decryptGoogleSecret("v1.invalid"));
  } finally {
    if (previousKey === undefined) delete process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
    else process.env.GOOGLE_TOKEN_ENCRYPTION_KEY = previousKey;
  }
});
