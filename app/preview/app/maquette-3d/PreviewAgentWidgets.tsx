"use client";

import type { AgentId } from "../../../src/lib/agents";
import { useMissionOverview, type Workspace } from "../../../src/app/useMissionOverview";
import { previewPresentation } from "./preview-identities";

type Widget = { title: string; fields: string; source: string; google?: boolean };
const widgets: Record<AgentId, readonly Widget[]> = {
  jarvis: [
    { title: "Agenda & réunions", fields: "Rendez-vous à venir", source: "Google Calendar", google: true },
    { title: "Emails urgents", fields: "Messages récents non lus", source: "Gmail", google: true },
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

export default function PreviewAgentWidgets({ agentId, workspaces, onOpenMissions }: {
  agentId: AgentId; workspaces: Workspace[]; onOpenMissions: () => void;
}) {
  const { snapshots, loading, detailLoading, error, detailError } = useMissionOverview(workspaces);
  const relevant = snapshots.filter(({ supervision }) =>
    supervision.tasks.some((task) => task.agent?.profileKey === agentId));
  const tasks = relevant.flatMap(({ supervision }) => supervision.tasks.filter((task) => task.agent?.profileKey === agentId));
  const issues = (agentId === "jarvis" ? snapshots : relevant).flatMap(({ supervision }) =>
    supervision.issues.filter((issue) => agentId === "jarvis" || !issue.taskId ||
      supervision.tasks.some((task) => task.id === issue.taskId && task.agent?.profileKey === agentId)));
  const status = error || detailError ? "Suivi indisponible ou incomplet" : loading || detailLoading
    ? "Chargement…" : !workspaces.length ? "Aucun espace accessible" : null;

  return <aside className="osr-agent-widgets" aria-label="Suivi et outils">
    <div className="osr-widget-heading"><div><span className="osr-command-eyebrow">ESPACE MÉTIER</span>
      <h2>Suivi &amp; outils</h2></div><span>{previewPresentation[agentId].firstName}</span></div>
    {(error || detailError) && <p className="osr-widget-error" role="alert">{error || detailError}</p>}
    <div className="osr-widget-grid">
      <article className="osr-agent-widget"><span className="osr-widget-icon" aria-hidden="true">▤</span>
        <h3>Missions &amp; livrables</h3><p>{status ?? `${tasks.length} tâche(s) attribuée(s) à cet agent.`}</p>
        <button type="button" onClick={onOpenMissions}>Ouvrir Mission Control <span aria-hidden="true">↗</span></button></article>
      <article className="osr-agent-widget"><span className="osr-widget-icon" aria-hidden="true">◇</span>
        <h3>Alertes &amp; décisions</h3><p>{status ?? `${issues.length} point(s) de suivi dans les missions accessibles.`}</p>
        <button type="button" onClick={onOpenMissions}>Consulter le suivi <span aria-hidden="true">↗</span></button></article>
      {widgets[agentId].map((widget) => <article className="osr-agent-widget" key={widget.title}>
        <span className="osr-widget-icon" aria-hidden="true">✧</span><h3>{widget.title}</h3><p>{widget.fields}</p>
        <span className="osr-widget-disconnected" title={widget.google ? undefined : `Connexion à ${widget.source} non disponible`}>
          {widget.google ? "Désactivé en prévisualisation" : "Non connecté"}</span>
      </article>)}
    </div>
  </aside>;
}
