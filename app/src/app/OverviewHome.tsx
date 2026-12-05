"use client";

import { previewOverview } from "../../preview/mock-data";
import { agentVisualConfig } from "@/lib/agent-visual-config";
import SphereAvatar from "./SphereAvatar";
import "./overview-home.css";

const rosterIds = (Object.keys(agentVisualConfig) as Array<keyof typeof agentVisualConfig>)
  .filter((id) => id !== "jarvis");

export default function OverviewHome({
  firstName, preview, jarvisDraft, onJarvisDraftChange, onOpenJarvisDraft,
  onOpenMissions, onOpenAgents, onOpenDetail,
}: {
  firstName: string;
  preview: boolean;
  jarvisDraft: string;
  onJarvisDraftChange: (draft: string) => void;
  onOpenJarvisDraft: (draft: string) => void;
  onOpenMissions: () => void;
  onOpenAgents: () => void;
  onOpenDetail: () => void;
}) {
  const revenue = previewOverview.metrics[0];
  return <section className="overview-home" aria-label="Vue d’ensemble">
    <div className="overview-home-top">
      <div className="overview-home-welcome">
        <h1>Bienvenue, <span>{firstName}.</span></h1>
        <p>Votre centre de pilotage OSR-AI.</p>
        <button type="button" className="overview-home-detail-link" onClick={onOpenDetail}>Ouvrir la vue détaillée →</button>
      </div>
      <div className="overview-home-jarvis">
        <SphereAvatar agentId="jarvis" size="hero" glow />
        <strong>Jarvis</strong><span>OSR-AI Core</span>
      </div>
      <section className="overview-home-card overview-home-assistant" aria-label="Jarvis Assistant">
        <h2><span aria-hidden="true">✧</span> Jarvis Assistant</h2>
        <p>Comment puis-je vous aider ?</p>
        <div className="overview-home-actions">
          <button type="button" onClick={onOpenMissions}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18" /></svg>Nouvelle mission</button>
          <button type="button" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 8 9-5 9 5-9 5-9-5Zm0 4 9 5 9-5M3 16l9 5 9-5" /></svg>Lancer un projet <small>· Bientôt</small></button>
          <button type="button" onClick={onOpenAgents}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3" /><path d="M3 20v-2a6 6 0 0 1 12 0v2H3Zm13-15a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v1h-3" /></svg>Agents IA</button>
          <button type="button" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20v-6h4v6H4Zm6 0V9h4v11h-4Zm6 0V4h4v16h-4Z" /></svg>Rapports <small>· Bientôt</small></button>
        </div>
        <form className="overview-home-compose" onSubmit={(event) => {
          event.preventDefault();
          if (!preview && jarvisDraft.trim()) onOpenJarvisDraft(jarvisDraft);
        }}>
          <input aria-label="Brouillon pour Jarvis" value={jarvisDraft} disabled={preview}
            onChange={(event) => onJarvisDraftChange(event.target.value)}
            placeholder={preview ? "Saisie désactivée en aperçu" : "Votre demande à Jarvis…"} />
          <button type="submit" disabled={preview || !jarvisDraft.trim()}>Continuer</button>
        </form>
        <small>Le brouillon s’ouvre dans l’espace Jarvis avant envoi.</small>
      </section>
    </div>
    <div className="overview-home-cards">
      {preview && <section className="overview-home-card overview-home-revenue">
        <h2>Chiffre d’affaires <small>· Exemple</small></h2>
        <strong>{revenue.value}</strong><span>{revenue.change} · Exemple fictif</span>
        <svg viewBox="0 0 300 70" preserveAspectRatio="none" role="img" aria-label="Courbe illustrative, exemple fictif">
          <path d="M0 64 C40 60 45 37 80 46 S125 22 160 30 200 11 225 19 265 15 300 3" />
        </svg>
      </section>}
      <section className="overview-home-card overview-home-appointment">
        <h2>Prochain rendez-vous <small>· {preview ? "Exemple" : "Bientôt"}</small></h2>
        {preview ? <p><strong>26 nov. · 09:30</strong><br />Réunion stratégie · Exemple fictif</p> : <p>Bientôt disponible</p>}
      </section>
      {preview ? <section className="overview-home-card overview-home-agent">
        <h2>Agent IA du jour <small>· Exemple</small></h2>
        <button type="button" onClick={onOpenAgents} aria-label="Découvrir les agents IA">
          <SphereAvatar agentId="sales-analytics" size="lg" glow />
          <span><strong>{agentVisualConfig["sales-analytics"].name}</strong><small>{agentVisualConfig["sales-analytics"].role}</small></span>
          <span aria-hidden="true">→</span>
        </button>
      </section> : <section className="overview-home-card overview-home-roster">
        <h2>Vos agents</h2>
        <ul>
          {rosterIds.map((id) => {
            const agent = agentVisualConfig[id];
            return <li key={id}>
              <SphereAvatar agentId={id} size="xs" />
              <span>{agent.name}{!agent.available && <small>Bientôt</small>}</span>
            </li>;
          })}
        </ul>
      </section>}
    </div>
  </section>;
}
