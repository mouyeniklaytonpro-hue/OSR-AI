import {
  authenticateGooglePurge,
  GooglePurgeConfigurationError,
  purgeExpiredGoogleRevocations,
} from "@/lib/google-revocation-purge.server";
import { logServerError } from "@/lib/mission-diagnostics";

export async function POST(request: Request) {
  try {
    if (!authenticateGooglePurge(request.headers.get("authorization"))) {
      return Response.json({ error: "Non autorisé." }, { status: 401 });
    }
    const result = await purgeExpiredGoogleRevocations();
    console.info(`OSR_GOOGLE_PURGE ${JSON.stringify({ expiredCount: result.expiredCount })}`);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const reference = logServerError("/api/internal/google-revocation-purge", "POST", error);
    return Response.json({
      error: error instanceof GooglePurgeConfigurationError
        ? "La tâche de purge Google n'est pas configurée."
        : "La purge Google a échoué.",
      reference,
    }, { status: error instanceof GooglePurgeConfigurationError ? 503 : 500 });
  }
}
