"use client";

import { useEffect, useState } from "react";
import type { AgentId } from "@/lib/agents";
import { agentPresentation } from "@/lib/agent-presentation";
import { useMissionOverview, type Workspace } from "./useMissionOverview";

type GoogleService = "calendar" | "gmail";
type BusinessWidget = { title: string; fields: string; source: string; googleService?: GoogleService };

function GoogleIntegrationPreview({
  agentId,
  service,
  onOpenIntegrations,
}: {
  agentId: AgentId;
  service: GoogleService;
  onOpenIntegrations: () => void;
}) {
  const [entries, setEntries] = useState<{ label: string; detail: string }[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "unauthorized" | "unavailable" | "error">("loading");

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const query = new URLSearchParams({ service, agentId });
        const response = await fetch(`/api/integrations/google/data?${query}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload: unknown = await response.json();
        if (!response.ok) {
          const code = typeof payload === "object" && payload !== null &&
            "code" in payload && typeof payload.code === "string" ? payload.code : "";
          if (response.status === 403) setState("unauthorized");
          else if (response.status === 503 || code === "integration_not_configured") setState("unavailable");
          else setState("error");
          return;
        }
        if (typeof payload !== "object" || payload === null) {
          setState("error");
          return;
        }
        if (service === "calendar" && "events" in payload && Array.isArray(payload.events)) {
          const data = payload.events.flatMap((item) => {
            if (typeof item !== "object" || item === null || !("summary" in item) ||
                typeof item.summary !== "string") return [];
            const start = "start" in item && typeof item.start === "string" ? item.start : "";
            return [{
              label: item.summary,
              detail: start
                ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" }).format(new Date(start))
                : "",
            }];
          });
          setEntries(data);
          setState("ready");
        } else if (service === "gmail" && "messages" in payload && Array.isArray(payload.messages)) {
          const data = payload.messages.flatMap((item) => {
            if (typeof item !== "object" || item === null || !("subject" in item) ||
                typeof item.subject !== "string") return [];
            return [{
              label: item.subject,
              detail: "from" in item && typeof item.from === "string" ? item.from : "",
            }];
          });
          setEntries(data);
          setState("ready");
        } else {
          setState("error");
        }
      } catch {
        if (!controller.signal.aborted) setState("error");
      }
    })();
    return () => controller.abort();
  }, [agentId, service]);

  return <div className="osr-google-widget-preview" aria-label={service === "calendar" ? "Google Calendar" : "Gmail"}>
    {state === "loading" && <span>Chargement…</span>}
    {state === "ready" && (entries.length
      ? <ul>{entries.slice(0, 2).map((entry, index) => <li key={`${entry.label}-${index}`}>
          <strong>{entry.label}</strong>{entry.detail && <small>{entry.detail}</small>}
        </li>)}</ul>
      : <span>{service === "calendar" ? "Aucun rendez-vous à venir." : "Aucun message récent non lu."}</span>)}
    {state === "unauthorized" && <span>Non connecté ou accès agent non autorisé.</span>}
    {state === "unavailable" && <span>Bientôt disponible.</span>}
    {state === "error" && <span role="alert">Erreur de connexion Google.</span>}
    {state !== "loading" && <button type="button" onClick={onOpenIntegrations}>Gérer les intégrations</button>}
  </div>;
}

const businessWidgets: Record<AgentId, readonly BusinessWidget[]> = {
  jarvis: [
    { title: "Agenda & réunions", fields: "Rendez-vous à venir", source: "Google Calendar", googleService: "calendar" },
    { title: "Emails urgents", fields: "Messages récents non lus", source: "Gmail", googleService: "gmail" },
    { title: "Priorités de la journée", fields: "Priorités de direction", source: "une source de priorités" },
    { title: "Documents", fields: "Documents de travail", source: "Google Drive" },
  ],
  "marketing-seo": [
    { title: "SEO & visibilité", fields: "Mots-clés, positions et trafic", source: "un outil SEO" },
    { title: "Campagnes marketing", fields: "Campagnes et opportunités", source: "un outil marketing" },
    { title: "Priorités SEO", fields: "Optimisations à planifier", source: "un outil SEO" },
    { title: "Documents", fields: "Supports et stratégie marketing", source: "un outil documentaire" },
  ],
  "content-creative": [
    { title: "Calendrier éditorial", fields: "Publications et brouillons", source: "un outil éditorial" },
    { title: "Contenus & campagnes", fields: "Production et publications", source: "un outil de publication" },
    { title: "Priorités éditoriales", fields: "Contenus à produire", source: "un outil éditorial" },
    { title: "Documents", fields: "Supports et contenus", source: "un outil documentaire" },
  ],
  "business-strategist": [
    { title: "Opportunités", fields: "Développement commercial", source: "un outil de stratégie" },
    { title: "Pipeline commercial", fields: "Prospects et suivi", source: "un CRM" },
    { title: "Priorités stratégiques", fields: "Plans et objectifs", source: "un outil de gestion de projet" },
    { title: "Documents", fields: "Plans et supports commerciaux", source: "un outil documentaire" },
  ],
  "sales-analytics": [
    { title: "Pipeline commercial", fields: "Prospects et relances", source: "un CRM" },
    { title: "Performances de vente", fields: "Conversions et indicateurs", source: "un outil de vente" },
    { title: "Priorités commerciales", fields: "Actions et analyses", source: "un outil de vente" },
    { title: "Documents", fields: "Rapports et analyses", source: "un outil documentaire" },
  ],
  "training-executive": [
    { title: "Programmes & sessions", fields: "Formations et sessions", source: "un outil de formation" },
    { title: "Progression pédagogique", fields: "Progression et évaluations", source: "un outil pédagogique" },
    { title: "Priorités de formation", fields: "Programmes à préparer", source: "un outil de formation" },
    { title: "Documents", fields: "Supports pédagogiques", source: "un outil documentaire" },
  ],
};

const automaticWidgets: readonly BusinessWidget[] = [
  { title: "Agenda & réunions", fields: "Rendez-vous et réunions", source: "un agenda" },
  { title: "Emails urgents", fields: "Messages à traiter", source: "une messagerie" },
  { title: "Priorités de la journée", fields: "Priorités à planifier", source: "une source de priorités" },
  { title: "Documents", fields: "Documents de travail", source: "un outil documentaire" },
];

export default function AgentWidgets({ agentId, workspaces, onOpenMissions, onOpenIntegrations, revision = 0, preview = false }: {
  agentId: AgentId | null; workspaces: Workspace[]; onOpenMissions: () => void;
  onOpenIntegrations: () => void; revision?: number; preview?: boolean;
}) {
  const { snapshots, loading, detailLoading, error, detailError } = useMissionOverview(workspaces, revision);
  const relevant = agentId
    ? snapshots.filter(({ supervision }) =>
        supervision.tasks.some((task) => task.agent?.profileKey === agentId))
    : snapshots;
  const tasks = relevant.flatMap(({ supervision }) =>
    supervision.tasks.filter((task) => !agentId || task.agent?.profileKey === agentId));
  const issues = (agentId === "jarvis" ? snapshots : relevant).flatMap(({ supervision }) =>
    supervision.issues.filter((issue) =>
      !agentId || agentId === "jarvis" || !issue.taskId ||
      supervision.tasks.some((task) => task.id === issue.taskId && task.agent?.profileKey === agentId)));
  const status = error || detailError
    ? "Suivi indisponible ou incomplet"
    : loading || detailLoading
      ? "Chargement…"
      : !workspaces.length
        ? "Aucun espace accessible"
        : null;

  return <aside className="osr-agent-widgets" aria-label="Suivi et outils">
    <div className="osr-widget-heading">
      <div><span className="osr-command-eyebrow">ESPACE MÉTIER</span><h2>Suivi &amp; outils</h2></div>
      <span>{agentId ? agentPresentation[agentId].firstName : "Tous les agents"}</span>
    </div>
    {(error || detailError) && <p className="osr-widget-error" role="alert">{error || detailError}</p>}
    <div className="osr-widget-grid">
      <article className="osr-agent-widget">
        <span className="osr-widget-icon" aria-hidden="true">▤</span>
        <h3>Missions &amp; livrables</h3>
        <p>{status ?? `${tasks.length} tâche(s) attribuée(s)${agentId ? " à cet agent" : ""}.`}</p>
        <button type="button" onClick={onOpenMissions}>Ouvrir Mission Control <span aria-hidden="true">↗</span></button>
      </article>
      <article className="osr-agent-widget">
        <span className="osr-widget-icon" aria-hidden="true">◇</span>
        <h3>Alertes &amp; décisions</h3>
        <p>{status ?? `${issues.length} point(s) de suivi dans les missions accessibles.`}</p>
        <button type="button" onClick={onOpenMissions}>Consulter le suivi <span aria-hidden="true">↗</span></button>
      </article>
      {(agentId ? businessWidgets[agentId] : automaticWidgets).map((widget) =>
        <article className="osr-agent-widget" key={widget.title}>
          <span className="osr-widget-icon" aria-hidden="true">✧</span>
          <h3>{widget.title}</h3>
          <p>{widget.fields}</p>
          {preview && widget.googleService
            ? <span className="osr-widget-disconnected">Désactivé en prévisualisation</span>
            : widget.googleService && agentId
            ? <GoogleIntegrationPreview key={`${agentId}:${widget.googleService}`} agentId={agentId} service={widget.googleService}
                onOpenIntegrations={onOpenIntegrations} />
            : <span className="osr-widget-disconnected" title={`Connexion à ${widget.source} non disponible`}>Non connecté</span>}
        </article>)}
    </div>
  </aside>;
}
