import "server-only";

import { randomUUID } from "node:crypto";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getDatabase } from "@/lib/db/database";
import {
  authAccounts,
  authRateLimits,
  authSessions,
  authVerifications,
  users,
} from "@/lib/db/schema";
import { sendApplicationEmail } from "@/lib/email.server";
import { logAuthDiagnostic } from "@/lib/mission-diagnostics";

const secureLocalDevelopmentOrigin = "https://localhost:3000";

function getCodespacesBaseURL(): string | undefined {
  const codespaceName = process.env.CODESPACE_NAME;
  const forwardingDomain =
    process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN;
  if (!codespaceName || !forwardingDomain) return undefined;
  return `https://${codespaceName}-3000.${forwardingDomain}`;
}

function parseApplicationURL(value: string, variableName: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${variableName} must be a valid absolute URL.`);
  }
  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username ||
    url.password
  ) {
    throw new Error(`${variableName} must be an HTTP(S) URL without credentials.`);
  }
  return url;
}

function getAuthURLs() {
  const isDevelopment = process.env.NODE_ENV === "development";
  const isProduction = process.env.NODE_ENV === "production";
  const appBaseURL = process.env.APP_BASE_URL;
  const betterAuthURL = process.env.BETTER_AUTH_URL;
  const codespacesBaseURL = isProduction ? undefined : getCodespacesBaseURL();
  const resolvedAppURL = appBaseURL ?? betterAuthURL ?? codespacesBaseURL;

  if (!resolvedAppURL) {
    throw new Error(
      "APP_BASE_URL or BETTER_AUTH_URL must be configured for authentication links.",
    );
  }

  const appURL = parseApplicationURL(resolvedAppURL, "APP_BASE_URL");
  const codespacesOrigin = codespacesBaseURL
    ? parseApplicationURL(codespacesBaseURL, "Codespaces URL").origin
    : undefined;
  const developmentOrigins = new Set(
    [
      codespacesOrigin,
      ...(isDevelopment ? [secureLocalDevelopmentOrigin] : []),
    ].filter((origin): origin is string => origin !== undefined),
  );
  const appBaseOrigin = appBaseURL
    ? parseApplicationURL(appBaseURL, "APP_BASE_URL").origin
    : undefined;
  const betterAuthOrigin = betterAuthURL
    ? parseApplicationURL(betterAuthURL, "BETTER_AUTH_URL").origin
    : undefined;

  if (
    isProduction &&
    [appURL.origin, appBaseOrigin, betterAuthOrigin].includes(
      secureLocalDevelopmentOrigin,
    )
  ) {
    throw new Error(
      "https://localhost:3000 may only be used as an authentication origin in development.",
    );
  }

  if (appBaseURL && betterAuthURL) {
    if (
      appBaseOrigin !== betterAuthOrigin &&
      (!isDevelopment ||
        !developmentOrigins.has(appBaseOrigin ?? "") ||
        !developmentOrigins.has(betterAuthOrigin ?? ""))
    ) {
      throw new Error(
        "BETTER_AUTH_URL and APP_BASE_URL must use the same origin unless both are explicitly recognized development origins.",
      );
    }
  }

  const baseURL = codespacesBaseURL ?? betterAuthURL ?? resolvedAppURL;
  const trustedOrigins = new Set([appURL.origin]);
  if (appBaseOrigin) trustedOrigins.add(appBaseOrigin);
  if (betterAuthOrigin) trustedOrigins.add(betterAuthOrigin);
  if (codespacesOrigin) trustedOrigins.add(codespacesOrigin);
  if (isDevelopment) trustedOrigins.add(secureLocalDevelopmentOrigin);

  return { baseURL, trustedOrigins: [...trustedOrigins] };
}

export function getApplicationBaseURL(): string {
  return parseApplicationURL(
    getAuthURLs().baseURL,
    process.env.BETTER_AUTH_URL ? "BETTER_AUTH_URL" : "APP_BASE_URL",
  ).origin;
}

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

function createAuthInstance() {
  const authSecret = process.env.BETTER_AUTH_SECRET;
  if (!authSecret || authSecret.length < 32) {
    throw new Error(
      "BETTER_AUTH_SECRET must be configured with at least 32 characters.",
    );
  }

  const { baseURL, trustedOrigins } = getAuthURLs();

  return betterAuth({
    appName: "OSR-AI",
    baseURL,
    trustedOrigins,
    secret: authSecret,
    logger: {
      log: (level, _message, ...args: unknown[]) => logAuthDiagnostic(level, args),
    },
    database: drizzleAdapter(getDatabase(), {
      provider: "pg",
      schema: {
        user: users,
        session: authSessions,
        account: authAccounts,
        verification: authVerifications,
        rateLimit: authRateLimits,
      },
      transaction: true,
    }),
    advanced: {
      database: { generateId: () => randomUUID() },
      useSecureCookies: process.env.NODE_ENV === "production",
      cookiePrefix: "osr_ai",
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 5 },
        "/request-password-reset": { window: 60, max: 3 },
        "/reset-password": { window: 60, max: 5 },
      },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        const link = escapeHtml(url);
        await sendApplicationEmail({
          to: user.email,
          subject: "Réinitialiser votre mot de passe OSR-AI",
          text: `Suivez ce lien pour réinitialiser votre mot de passe : ${url}`,
          html: `<p>Pour réinitialiser votre mot de passe OSR-AI, <a href="${link}">ouvrez ce lien sécurisé</a>.</p>`,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60,
      sendVerificationEmail: async ({ user, url }) => {
        const link = escapeHtml(url);
        await sendApplicationEmail({
          to: user.email,
          subject: "Vérifier votre adresse e-mail OSR-AI",
          text: `Suivez ce lien pour vérifier votre adresse e-mail : ${url}`,
          html: `<p>Pour vérifier votre adresse e-mail OSR-AI, <a href="${link}">ouvrez ce lien sécurisé</a>.</p>`,
        });
      },
    },
    user: {
      changeEmail: { enabled: false },
    },
    session: { expiresIn: 60 * 60 * 24 * 14 },
  });
}

let authInstance: ReturnType<typeof createAuthInstance> | undefined;

export function getAuth() {
  if (!authInstance) authInstance = createAuthInstance();
  return authInstance;
}
