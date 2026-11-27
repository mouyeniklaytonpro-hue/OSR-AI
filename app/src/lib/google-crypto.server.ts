import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export class GoogleIntegrationConfigurationError extends Error {
  constructor() {
    super("La clé GOOGLE_TOKEN_ENCRYPTION_KEY doit être configurée avec 32 octets en hexadécimal ou Base64.");
    this.name = "GoogleIntegrationConfigurationError";
  }
}

function encryptionKey(): Buffer {
  const configured = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  if (!configured) throw new GoogleIntegrationConfigurationError();
  const key = /^[0-9a-f]{64}$/i.test(configured)
    ? Buffer.from(configured, "hex")
    : Buffer.from(configured, "base64");
  if (key.length !== 32) throw new GoogleIntegrationConfigurationError();
  return key;
}

export function assertGoogleEncryptionConfigured(): void {
  encryptionKey();
}

export function encryptGoogleSecret(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${ciphertext.toString("base64url")}`;
}

export function decryptGoogleSecret(value: string): string {
  const [version, encodedIv, encodedTag, encodedCiphertext, extra] = value.split(".");
  if (version !== "v1" || !encodedIv || !encodedTag || !encodedCiphertext || extra) {
    throw new Error("Le secret Google chiffré est invalide.");
  }
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(encodedIv, "base64url"));
  decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encodedCiphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}
