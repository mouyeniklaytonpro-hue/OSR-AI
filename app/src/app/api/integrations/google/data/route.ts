import { AGENT_IDS, type AgentId } from "@/lib/agents";
import { connection as nextConnection } from "next/server";
import { AuthenticationRequiredError } from "@/lib/auth-context.server";
import {
  authorizeGoogleAgent,
  googleApiFetch,
  GoogleIntegrationError,
  isGoogleService,
  requireTrustedGoogleAgentContext,
} from "@/lib/google-workspace.server";
import { TenantAccessError } from "@/lib/db/database";
import { logServerError } from "@/lib/mission-diagnostics";

function agentId(value: string | null): value is AgentId {
  return Boolean(value && (AGENT_IDS as readonly string[]).includes(value));
}

function object(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function errorResponse(error: unknown) {
  if (error instanceof AuthenticationRequiredError) {
    return Response.json({ error: error.message }, { status: 401 });
  }
  if (error instanceof TenantAccessError) {
    return Response.json({ error: error.message }, { status: 403 });
  }
  if (error instanceof GoogleIntegrationError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  const reference = logServerError("/api/integrations/google", "GET data", error);
  return Response.json({
    error: "Impossible de charger les données Google.",
    reference,
  }, { status: 500 });
}

export async function GET(request: Request) {
  try {
    requireTrustedGoogleAgentContext();
    await nextConnection();
    const url = new URL(request.url);
    const service = url.searchParams.get("service");
    const selectedAgent = url.searchParams.get("agentId");
    if (!isGoogleService(service) || !agentId(selectedAgent)) {
      return Response.json({ error: "Service ou agent invalide." }, { status: 400 });
    }
    if (service !== "calendar" && service !== "gmail") {
      throw new GoogleIntegrationError("Ce service Google n’est pas encore disponible.", "service_not_implemented", 503);
    }

    if (service === "calendar") {
      const connection = await authorizeGoogleAgent(selectedAgent, "calendar", "list");
      const apiURL = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
      apiURL.search = new URLSearchParams({
        timeMin: new Date().toISOString(),
        timeMax: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
        maxResults: "20",
        singleEvents: "true",
        orderBy: "startTime",
      }).toString();
      const payload = object(await googleApiFetch(connection, apiURL, "calendar", "list"));
      const events = Array.isArray(payload?.items) ? payload.items.flatMap((item) => {
        const event = object(item);
        const start = object(event?.start);
        const end = object(event?.end);
        if (typeof event?.id !== "string") return [];
        return [{
          id: event.id,
          summary: typeof event.summary === "string" ? event.summary : "Événement sans titre",
          start: typeof start?.dateTime === "string" ? start.dateTime :
            typeof start?.date === "string" ? start.date : null,
          end: typeof end?.dateTime === "string" ? end.dateTime :
            typeof end?.date === "string" ? end.date : null,
        }];
      }) : [];
      return Response.json({ service, events }, { headers: { "Cache-Control": "no-store" } });
    }

    const connection = await authorizeGoogleAgent(selectedAgent, "gmail", "list");
    const listURL = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
    listURL.search = new URLSearchParams({ q: "is:unread newer_than:7d", maxResults: "10" }).toString();
    const listPayload = object(await googleApiFetch(connection, listURL, "gmail", "list"));
    const messageIds = Array.isArray(listPayload?.messages)
      ? listPayload.messages.flatMap((item) => {
          const message = object(item);
          return typeof message?.id === "string" ? [message.id] : [];
        })
      : [];
    const messages = await Promise.all(messageIds.map(async (id) => {
      const access = await authorizeGoogleAgent(selectedAgent, "gmail", "read", connection.id);
      const messageURL = new URL(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}`);
      const messageParams = new URLSearchParams({
        format: "metadata",
        metadataHeaders: "From",
      });
      for (const header of ["Subject", "Date", "Importance"]) {
        messageParams.append("metadataHeaders", header);
      }
      messageURL.search = messageParams.toString();
      const payload = object(await googleApiFetch(access, messageURL, "gmail", "read"));
      const headers = Array.isArray(object(payload?.payload)?.headers)
        ? object(payload?.payload)?.headers as unknown[]
        : [];
      const headerMap = new Map(headers.flatMap((entry) => {
        const header = object(entry);
        return typeof header?.name === "string" && typeof header.value === "string"
          ? [[header.name.toLowerCase(), header.value] as const]
          : [];
      }));
      const labels = Array.isArray(payload?.labelIds)
        ? payload.labelIds.filter((label): label is string => typeof label === "string")
        : [];
      return {
        id,
        from: headerMap.get("from") ?? "Expéditeur inconnu",
        subject: headerMap.get("subject") ?? "Sans objet",
        date: headerMap.get("date") ?? null,
        urgent: labels.includes("IMPORTANT") || labels.includes("STARRED"),
      };
    }));
    return Response.json({ service, messages }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
