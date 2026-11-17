import { toNextJsHandler } from "better-auth/next-js";
import { connection } from "next/server";
import { getAuth } from "@/lib/auth.server";

const safeSignupErrorCodes = new Set([
  "EMAIL_PASSWORD_SIGN_UP_DISABLED",
  "FAILED_TO_CREATE_USER",
  "INVALID_EMAIL",
  "INVALID_PASSWORD",
  "PASSWORD_TOO_LONG",
  "PASSWORD_TOO_SHORT",
  "TOO_MANY_REQUESTS",
  "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
  "VALIDATION_ERROR",
]);

async function getSignupRequestMetadata(request: Request) {
  try {
    const body: unknown = await request.clone().json();
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return { bodyFormat: "unexpected" };
    }

    const fields = body as Record<string, unknown>;
    return {
      bodyFormat: "json",
      namePresent: Object.hasOwn(fields, "name"),
      nameType: typeof fields.name,
      nameLength: typeof fields.name === "string" ? fields.name.length : null,
      emailPresent: Object.hasOwn(fields, "email"),
      emailType: typeof fields.email,
      emailLength: typeof fields.email === "string" ? fields.email.length : null,
      emailHasOuterWhitespace:
        typeof fields.email === "string" &&
        fields.email !== fields.email.trim(),
      passwordPresent: Object.hasOwn(fields, "password"),
      passwordType: typeof fields.password,
      passwordLength:
        typeof fields.password === "string" ? fields.password.length : null,
      passwordWithinConfiguredLength:
        typeof fields.password === "string" &&
        fields.password.length >= 12 &&
        fields.password.length <= 128,
      imageType: typeof fields.image,
      callbackURLType: typeof fields.callbackURL,
    };
  } catch {
    return { bodyFormat: "unreadable" };
  }
}

async function getSafeSignupErrorCode(response: Response): Promise<string> {
  try {
    const payload: unknown = await response.clone().json();
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
      return "UNCLASSIFIED";
    }
    const code = (payload as Record<string, unknown>).code;
    return typeof code === "string" && safeSignupErrorCodes.has(code)
      ? code
      : "UNCLASSIFIED";
  } catch {
    return "UNCLASSIFIED";
  }
}

export async function GET(request: Request) {
  await connection();
  return toNextJsHandler(getAuth()).GET(request);
}

export async function POST(request: Request) {
  const isSignup = new URL(request.url).pathname.endsWith("/sign-up/email");
  if (!isSignup) return toNextJsHandler(getAuth()).POST(request);

  const requestMetadata = await getSignupRequestMetadata(request);
  const response = await toNextJsHandler(getAuth()).POST(request);
  if (response.status >= 400) {
    console.warn("[auth-signup-diagnostic]", {
      status: response.status,
      code: await getSafeSignupErrorCode(response),
      request: requestMetadata,
    });
  }
  return response;
}
