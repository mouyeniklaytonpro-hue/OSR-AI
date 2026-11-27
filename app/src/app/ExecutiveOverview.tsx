"use client";

import Image from "next/image";
import { type AgentId } from "@/lib/agents";
import { agentPresentation } from "@/lib/agent-presentation";
import { taskLabels } from "@/lib/mission-interface";
import { useMissionOverview, type Workspace } from "./useMissionOverview";
import OverviewAgentCarousel, { overviewAgents } from "./OverviewAgentCarousel";
import OsrLogo from "./OsrLogo";
import overviewMountains from "./overview-mountains.webp";

export default function ExecutiveOverview({
  workspaces,
  preview = false,
  onSelectAgent,
  jarvisDraft,
  onJarvisDraftChange,
  onOpenJarvisDraft,
  jarvisSuggestions,
  onOpenMissions,
  onOpenAgents,
}: {
  workspaces: Workspace[];
  preview?: boolean;
  onSelectAgent: (agentId: AgentId) => void;
  jarvisDraft: string;
  onJarvisDraftChange: (draft: string) => void;
  onOpenJarvisDraft: (draft: string) => void;
  jarvisSuggestions: readonly string[];
  onOpenMissions: () => void;
  onOpenAgents: () => void;
}) {
  const {
    snapshots,
    loading,
    detailLoading,
    error,
    detailError,
    observedAt,
  } = useMissionOverview(workspaces, 0, true);
  const todayTasks = observedAt === null ? [] : snapshots.flatMap(({ mission, supervision }) =>
    supervision.tasks
      .filter((task) => {
        if (!task.dueAt) return false;
        const due = new Date(task.dueAt);
        const today = new Date(observedAt);
        return !Number.isNaN(due.getTime()) &&
          due.getFullYear() === today.getFullYear() &&
          due.getMonth() === today.getMonth() &&
          due.getDate() === today.getDate();
      })
      .map((task) => ({ ...task, missionId: mission.id, workspaceId: mission.workspaceId, priority: mission.priority })),
  ).sort((a, b) => {
    const rank = { urgent: 0, high: 1, normal: 2 };
    return rank[a.priority] - rank[b.priority];
  });

  return (
    <div className="osr-overview-page">
    <div className="osr-executive osr-overview-dashboard">
      <div className="osr-overview-dashboard-main">
      <section className="osr-executive-hero" aria-label="Bienvenue dans votre espace">
        <Image className="osr-executive-hero-art" src={overviewMountains} alt="" priority />
        <div className="osr-executive-hero-copy">
          <OsrLogo variant="hero" />
          <h2>Vos agents IA, au service de la <span>performance</span> de vos activités.</h2>
          <p>Marketing · Contenu · Stratégie · Ventes · Formation</p>
          <div className="osr-executive-hero-actions">
            <button type="button" onClick={() => onSelectAgent("jarvis")}>
              Démarrer une mission <span aria-hidden="true">→</span>
            </button>
            <button type="button" onClick={onOpenAgents}>
              Explorer les agents <span aria-hidden="true">↗</span>
            </button>
          </div>
        </div>
        <span className="osr-executive-hero-index" aria-hidden="true">OSR-AI · 01</span>
      </section>

      <section className="osr-executive-team">
        <div className="osr-executive-team-heading">
          <div>
            <h3>Vos agents IA <span className="osr-overview-agent-count">{overviewAgents.length}</span></h3>
          </div>
          <button type="button" onClick={onOpenAgents}>Voir tous les agents →</button>
        </div>
        <OverviewAgentCarousel onSelectAgent={onSelectAgent} onOpenAgents={onOpenAgents} />
      </section>

      <section className="osr-overview-business-metrics" aria-label="Indicateurs commerciaux">
        {[
          { label: "Chiffre d’affaires mensuel", icon: <path d="M4 19V12m5 7V8m5 11V4m5 15V9" /> },
          { label: "Projets actifs", icon: <><path d="m3 8 9-5 9 5-9 5-9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></> },
          { label: "Leads", icon: <><circle cx="9" cy="8" r="3" /><path d="M3 20v-2a6 6 0 0 1 12 0v2H3Zm14-15a3 3 0 0 1 0 6m1 3a5 5 0 0 1 3 5v1h-3" /></> },
          { label: "Taux de conversion", icon: <><circle cx="11" cy="13" r="8" /><circle cx="11" cy="13" r="4" /><path d="m11 13 9-9m-3 0h3v3" /></> },
        ].map(({ label, icon }) => (
          <article key={label}>
            <svg className="osr-overview-metric-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icon}</svg>
            <div>
              <span>{label}</span>
              <strong>—</strong>
              <small>Source non connectée</small>
            </div>
          </article>
        ))}
      </section>

      {(error || detailError) && (
        <p className="osr-executive-error" role="alert">
          Suivi incomplet : {error || detailError}
        </p>
      )}

      <div className="osr-overview-insights">
        <section className="osr-executive-panel osr-overview-empty-chart">
          <span className="osr-executive-panel-kicker">ANALYSE</span>
          <h3>Performance globale</h3>
          <div className="osr-overview-chart-empty">
            <p>Les données d’évolution ne sont pas connectées. Aucun graphique disponible.</p>
          </div>
        </section>
        <section className="osr-executive-panel osr-overview-empty-chart">
          <span className="osr-executive-panel-kicker">RÉPARTITION</span>
          <h3>Répartition par activité</h3>
          <div className="osr-overview-distribution-empty">
            <span className="osr-overview-empty-ring" aria-hidden="true">—</span>
            <p>Les données de répartition par activité ne sont pas disponibles.</p>
          </div>
        </section>
      </div>

      </div>

      <aside className="osr-overview-dashboard-side" aria-label="Pilotage quotidien">
        <section className="osr-executive-panel osr-overview-command">
          <div className="osr-overview-command-heading"><h3>Command Center IA</h3><span>Disponibilité non mesurée</span></div>
          <div className="osr-overview-command-profile">
            <Image src={agentPresentation.jarvis.portrait} alt="Portrait de Jarvis" width={52} height={52} unoptimized />
            <div>
              <strong>Jarvis</strong>
              <small>Adjoint de direction · coordination centrale. Comment puis-je vous aider ?</small>
            </div>
          </div>
          <div className="osr-overview-suggestions" aria-label="Actions disponibles">
            {jarvisSuggestions.map((suggestion, index) => (
              <button type="button" key={suggestion} onClick={() => onOpenJarvisDraft(suggestion)}>
                {["Préparer un briefing exécutif", "Rédiger un brouillon d’email", "Structurer les décisions"][index] ?? suggestion}
              </button>
            ))}
            <button type="button" onClick={onOpenMissions}>Suivre les missions →</button>
          </div>
          <form className="osr-overview-compose" onSubmit={(event) => {
            event.preventDefault();
            if (jarvisDraft.trim() && !preview) onOpenJarvisDraft(jarvisDraft);
          }}>
            <input aria-label="Brouillon pour Jarvis" value={jarvisDraft} disabled={preview}
              onChange={(event) => onJarvisDraftChange(event.target.value)}
              placeholder={preview ? "Saisie désactivée en aperçu" : "Votre demande à Jarvis…"} />
            <button type="submit" disabled={preview || !jarvisDraft.trim()} aria-label="Continuer dans l’espace Jarvis"
              title="Ouvrir le brouillon dans l’espace Jarvis pour le vérifier avant envoi">→</button>
          </form>
          <button className="osr-overview-open-jarvis" type="button" onClick={() => onSelectAgent("jarvis")}>Ouvrir l’espace Jarvis →</button>
        </section>
        <section className="osr-executive-panel">
          <div className="osr-executive-panel-heading">
            <div><span className="osr-executive-panel-kicker">ÉCHÉANCES</span><h3>Tâches du jour</h3></div>
            <button type="button" onClick={onOpenMissions}>Voir tout →</button>
          </div>
          {loading || detailLoading ? <p>Chargement des tâches…</p> : error || detailError || observedAt === null
            ? <p>Suivi des tâches indisponible.</p>
            : todayTasks.length ? (
              <ul>{todayTasks.map((task) => (
                <li key={`${task.workspaceId}:${task.missionId}:${task.id}`}>
                  <span className={`osr-overview-task-status${task.status === "succeeded" ? " is-done" : ""}`} aria-hidden="true">{task.status === "succeeded" ? "✓" : ""}</span>
                  <span className="osr-executive-row-copy"><strong>{task.description}</strong><small>Échéance aujourd’hui · {taskLabels[task.status]}{task.priority === "urgent" ? " · Priorité urgente" : task.priority === "high" ? " · Priorité haute" : ""}</small></span>
                </li>
              ))}</ul>
            ) : <p>Aucune tâche avec échéance aujourd’hui dans le suivi accessible.</p>}
        </section>
        <section className="osr-executive-panel">
          <span className="osr-executive-panel-kicker">CALENDRIER</span>
          <h3>Agenda</h3>
          <p>Les rendez-vous ne sont pas disponibles dans cette vue.</p>
        </section>
      </aside>
    </div>
    </div>
  );
}
