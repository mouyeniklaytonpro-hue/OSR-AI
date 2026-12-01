/* FIGÉ – validé le 26/11/2026 – ne pas modifier sans accord. */
"use client";

import Image from "next/image";
import { useState, type CSSProperties } from "react";
import type { AgentId } from "@/lib/agents";
import hero from "../../src/app/overview-mountains.webp";
import { previewAgents, previewOverview as data, type PreviewAgent } from "../mock-data";

type Props = {
  onSelectAgent: (id: AgentId) => void;
  onOpenAgents: () => void;
  onOpenMissions: () => void;
  onOpenJarvisDraft: (draft: string) => void;
};

type InsightScope = "Tout" | "Work" | "Life";

function OverviewAgentCard({ agent, onOpenAgents }: { agent: PreviewAgent; onOpenAgents: () => void }) {
  return <button type="button" className="preview-overview-agent" style={{ "--tint": agent.tint } as CSSProperties} onClick={onOpenAgents} aria-label={`Voir ${agent.name}, ${agent.role} dans Agents IA`}>
    <span className="preview-overview-agent-status"><span>● En ligne</span></span>
    <span className="preview-overview-agent-photo">
      <Image src={agent.photo} alt="" width={300} height={300} unoptimized />
      <span className="preview-overview-agent-info"><strong>{agent.name}</strong><small>{agent.role}</small></span>
    </span>
  </button>;
}

function InsightFilters({ scope, onChange, label }: { scope: InsightScope; onChange: (scope: InsightScope) => void; label: string }) {
  return <div className="preview-insight-filters" role="group" aria-label={label}>
    {(["Tout", "Work", "Life"] as const).map((item) => <button key={item} type="button" aria-pressed={scope === item} onClick={() => onChange(item)}>{item}</button>)}
  </div>;
}

export default function Overview({ onSelectAgent, onOpenAgents, onOpenMissions, onOpenJarvisDraft }: Props) {
  const [scope, setScope] = useState<InsightScope>("Tout");
  const insights = scope === "Tout" ? data : data.divisionInsights[scope];
  const points = insights.performance.values.map((value, i) => `${20 + i * 92},${125 - value}`).join(" ");
  return (
    <div className="preview-dashboard" aria-label="Vue d’ensemble fictive">
      <div className="preview-dashboard-main">
        <section className="preview-glass preview-hero">
          <Image className="preview-hero-image" src={hero} alt="" priority />
          <div className="preview-hero-copy">
            <span className="preview-kicker">OSR-AI</span>
            <h2>Vos agents IA, au service de la <em>performance</em> de vos activités.</h2>
            <p>Work Support · Life Support</p>
            <div className="preview-hero-actions">
              <button className="preview-gold" type="button" onClick={() => onSelectAgent("jarvis")}>▶ Démarrer une mission</button>
              <button className="preview-button" type="button" onClick={onOpenAgents}>Explorer les agents</button>
            </div>
          </div>
        </section>

        <section className="preview-team" aria-label="Agents IA fictifs">
          <div className="preview-team-divisions">
            {(["WORK SUPPORT", "LIFE SUPPORT"] as const).map((division) => {
              const agents = previewAgents.agents.filter((agent) => agent.division === division);
              return <section className="preview-glass preview-team-division" key={division} aria-label={division}>
                <div className="preview-heading">
                  <h3>{division === "WORK SUPPORT" ? "Work Support — Performance & Business" : "Life Support — Équilibre & Quotidien"} <span>{agents.length}</span></h3>
                  <button type="button" onClick={onOpenAgents} aria-label={`Voir ${division} dans Agents IA`}>→</button>
                </div>
                <div className={`preview-team-cards ${division === "WORK SUPPORT" ? "preview-team-cards--work" : "preview-team-cards--life"}`}>
                  {agents.map((agent) => <OverviewAgentCard key={agent.id} agent={agent} onOpenAgents={onOpenAgents} />)}
                </div>
              </section>;
            })}
          </div>
        </section>

        <section className="preview-metrics" aria-label="Indicateurs fictifs">
          {data.metrics.map((metric) => <article className="preview-glass" key={metric.label}>
            <span className="preview-metric-icon" aria-hidden="true">{metric.icon}</span>
            <div><small>{metric.label} (fictif)</small><strong>{metric.value}</strong><span>↑ {metric.change}</span></div>
          </article>)}
        </section>

        <div className="preview-insights">
          <section className="preview-glass preview-chart">
            <div className="preview-insight-heading"><h3>Performance globale <small>(fictif)</small></h3><InsightFilters scope={scope} onChange={setScope} label="Filtrer la performance par division" /></div>
            <div className="preview-chart-value">{insights.performance.value} <span>↑ {insights.performance.change}</span></div>
            <svg viewBox="0 0 500 145" role="img" aria-label="Évolution fictive de la performance">
              <defs><linearGradient id="preview-chart-fill" x1="0" x2="0" y1="0" y2="1"><stop stopColor="#f2b24c" stopOpacity=".4"/><stop offset="1" stopColor="#f2b24c" stopOpacity="0"/></linearGradient></defs>
              <path d={`M ${points.replaceAll(" ", " L ")} L 480,140 L 20,140 Z`} fill="url(#preview-chart-fill)" />
              <polyline points={points} fill="none" stroke="#ffd98a" strokeWidth="3" strokeLinejoin="round" />
            </svg>
            <div className="preview-months">{insights.performance.months.map((month) => <span key={month}>{month}</span>)}</div>
          </section>
          <section className="preview-glass preview-distribution">
            <div className="preview-insight-heading"><h3>Répartition par activité <small>(fictif)</small></h3><InsightFilters scope={scope} onChange={setScope} label="Filtrer la répartition par division" /></div>
            <div className="preview-distribution-body">
              <svg viewBox="0 0 120 120" className="preview-donut" role="img" aria-label="Répartition fictive par activité">
                {insights.activities.map((item, index) => {
                  const start = insights.activities.slice(0, index).reduce((sum, activity) => sum + activity.value, 0);
                  return <circle key={item.label} cx="60" cy="60" r="44" fill="none" stroke={item.color} strokeWidth="18" pathLength="100" strokeDasharray={`${item.value} ${100 - item.value}`} strokeDashoffset={-start} transform="rotate(-90 60 60)" />;
                })}
                <text x="60" y="58" textAnchor="middle">{insights.performance.value}</text><text x="60" y="73" textAnchor="middle">Total fictif</text>
              </svg>
              <ul>{insights.activities.map((item) => <li key={item.label}><i style={{ backgroundColor: item.color }} />{item.label}<strong>{item.value} %</strong></li>)}</ul>
            </div>
          </section>
        </div>
      </div>
      <aside className="preview-dashboard-side" aria-label="Pilotage quotidien fictif">
        <section className="preview-glass preview-command">
          <div className="preview-heading"><h3><span className="preview-star">✦</span> Command Center IA</h3><span className="preview-online">Fictif</span></div>
          <div className="preview-jarvis"><Image src="/agents/Jarvis.jpg" alt="" width={42} height={42} unoptimized /><div><div className="preview-jarvis-title"><strong>Jarvis</strong><span>Opérateur central</span></div><p>Bonjour, que souhaitez-vous préparer aujourd’hui ?</p></div></div>
          <div className="preview-suggestions">{data.suggestions.map((suggestion) => <button type="button" key={suggestion} onClick={() => onOpenJarvisDraft(suggestion)}><span>✦</span>{suggestion}</button>)}</div>
          <div className="preview-compose"><input aria-label="Saisie indisponible en prévisualisation" placeholder="Saisie désactivée en aperçu" disabled /><button type="button" disabled aria-label="Envoi désactivé">➤</button></div>
        </section>
        <section className="preview-glass preview-tasks">
          <div className="preview-heading"><h3>▣ Tâches du jour <small>(fictif)</small></h3><button type="button" onClick={onOpenMissions}>Voir tout →</button></div>
          <ul>{data.tasks.map((task) => <li key={task.label}><span className={task.done ? "is-done" : ""}>{task.done ? "✓" : ""}</span><span className="preview-task-label">{task.label}</span><span className={`preview-division-badge preview-division-badge--${task.division.toLowerCase()}`}>{task.division}</span></li>)}</ul>
        </section>
        <section className="preview-glass preview-agenda">
          <div className="preview-heading"><h3>▦ Agenda</h3><small>Exemple fictif</small></div>
          <ul>{data.agenda.map((item) => <li key={item.time}><time>{item.time}</time><div><strong>{item.title}</strong><small>{item.detail}</small></div><span className={`preview-division-badge preview-division-badge--${item.division.toLowerCase()}`}>{item.division}</span></li>)}</ul>
        </section>
      </aside>
    </div>
  );
}
