/* FIGÉ – validé le 26/11/2026 – ne pas modifier sans accord. */
"use client";

import Image from "next/image";
import type { AgentId } from "@/lib/agents";
import hero from "../../src/app/overview-mountains.webp";
import { previewOverview as data } from "../mock-data";

type Props = {
  onSelectAgent: (id: AgentId) => void;
  onOpenAgents: () => void;
  onOpenMissions: () => void;
  onOpenJarvisDraft: (draft: string) => void;
};

export default function Overview({ onSelectAgent, onOpenAgents, onOpenMissions, onOpenJarvisDraft }: Props) {
  const points = data.performance.values.map((value, i) => `${20 + i * 92},${125 - value}`).join(" ");
  return (
    <div className="preview-dashboard" aria-label="Vue d’ensemble fictive">
      <div className="preview-dashboard-main">
        <section className="preview-glass preview-hero">
          <Image className="preview-hero-image" src={hero} alt="" priority />
          <div className="preview-hero-copy">
            <span className="preview-kicker">OSR-AI</span>
            <h2>Vos agents IA, au service de la <em>performance</em> de vos activités.</h2>
            <p>Marketing · Contenu · Stratégie · Ventes · Formation</p>
            <div className="preview-hero-actions">
              <button className="preview-gold" type="button" onClick={() => onSelectAgent("jarvis")}>▶ Démarrer une mission</button>
              <button className="preview-button" type="button" onClick={onOpenAgents}>Explorer les agents</button>
            </div>
          </div>
        </section>

        <section className="preview-team">
          <div className="preview-heading"><h3>Vos agents IA <span>{data.agents.length}</span></h3><button type="button" onClick={onOpenAgents}>Voir tous les agents →</button></div>
          <div className="preview-agents">
            {data.agents.map((agent) => (
              <button type="button" className={`preview-agent preview-agent-${agent.tone}`} key={agent.id} onClick={() => onSelectAgent(agent.id)}>
                <Image src={agent.photo} alt="" width={300} height={300} unoptimized />
                <span className="preview-agent-info"><strong>{agent.name}</strong><small>{agent.role}</small><span>● En ligne (fictif)</span></span>
              </button>
            ))}
          </div>
        </section>

        <section className="preview-metrics" aria-label="Indicateurs fictifs">
          {data.metrics.map((metric) => <article className="preview-glass" key={metric.label}>
            <span className="preview-metric-icon" aria-hidden="true">{metric.icon}</span>
            <div><small>{metric.label}</small><strong>{metric.value}</strong><span>↑ {metric.change}</span></div>
          </article>)}
        </section>

        <div className="preview-insights">
          <section className="preview-glass preview-chart">
            <h3>Performance globale</h3>
            <div className="preview-chart-value">{data.performance.value} <span>↑ {data.performance.change}</span></div>
            <svg viewBox="0 0 500 145" role="img" aria-label="Évolution fictive de la performance">
              <defs><linearGradient id="preview-chart-fill" x1="0" x2="0" y1="0" y2="1"><stop stopColor="#f2b24c" stopOpacity=".4"/><stop offset="1" stopColor="#f2b24c" stopOpacity="0"/></linearGradient></defs>
              <path d={`M ${points.replaceAll(" ", " L ")} L 480,140 L 20,140 Z`} fill="url(#preview-chart-fill)" />
              <polyline points={points} fill="none" stroke="#ffd98a" strokeWidth="3" strokeLinejoin="round" />
            </svg>
            <div className="preview-months">{data.performance.months.map((month) => <span key={month}>{month}</span>)}</div>
          </section>
          <section className="preview-glass preview-distribution">
            <h3>Répartition par activité</h3>
            <div className="preview-distribution-body">
              <svg viewBox="0 0 120 120" className="preview-donut" role="img" aria-label="Répartition fictive par activité">
                {data.activities.map((item, index) => {
                  const start = data.activities.slice(0, index).reduce((sum, activity) => sum + activity.value, 0);
                  return <circle key={item.label} cx="60" cy="60" r="44" fill="none" stroke={item.color} strokeWidth="18" pathLength="100" strokeDasharray={`${item.value} ${100 - item.value}`} strokeDashoffset={-start} transform="rotate(-90 60 60)" />;
                })}
                <text x="60" y="58" textAnchor="middle">{data.performance.value}</text><text x="60" y="73" textAnchor="middle">Total fictif</text>
              </svg>
              <ul>{data.activities.map((item) => <li key={item.label}><i style={{ backgroundColor: item.color }} />{item.label}<strong>{item.value} %</strong></li>)}</ul>
            </div>
          </section>
        </div>
      </div>
      <aside className="preview-dashboard-side" aria-label="Pilotage quotidien fictif">
        <section className="preview-glass preview-command">
          <div className="preview-heading"><h3><span className="preview-star">✦</span> Command Center IA</h3><span className="preview-online">Fictif</span></div>
          <div className="preview-jarvis"><Image src="/agents/Jarvis.jpg" alt="" width={42} height={42} unoptimized /><p>Bonjour, que souhaitez-vous préparer aujourd’hui ?</p></div>
          <div className="preview-suggestions">{data.suggestions.map((suggestion) => <button type="button" key={suggestion} onClick={() => onOpenJarvisDraft(suggestion)}><span>✦</span>{suggestion}</button>)}</div>
          <div className="preview-compose"><input aria-label="Saisie indisponible en prévisualisation" placeholder="Saisie désactivée en aperçu" disabled /><button type="button" disabled aria-label="Envoi désactivé">➤</button></div>
        </section>
        <section className="preview-glass preview-tasks">
          <div className="preview-heading"><h3>▣ Tâches du jour</h3><button type="button" onClick={onOpenMissions}>Voir tout →</button></div>
          <ul>{data.tasks.map((task) => <li key={task.label}><span className={task.done ? "is-done" : ""}>{task.done ? "✓" : ""}</span><span>{task.label}</span></li>)}</ul>
        </section>
        <section className="preview-glass preview-agenda">
          <div className="preview-heading"><h3>▦ Agenda</h3><small>Exemple fictif</small></div>
          <ul>{data.agenda.map((item) => <li key={item.time}><time>{item.time}</time><i style={{ backgroundColor: item.color }} /><div><strong>{item.title}</strong><small>{item.detail}</small></div></li>)}</ul>
        </section>
      </aside>
    </div>
  );
}
