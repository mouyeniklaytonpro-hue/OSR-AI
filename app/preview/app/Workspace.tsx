"use client";

import Image from "next/image";
import { useState, type CSSProperties, type ReactNode } from "react";
import { previewAgents, previewWorkspace, type PreviewDepartmentAgentId, type PreviewWorkspaceProject, type PreviewWorkspaceStatus } from "../mock-data";
import "../styles/workspace.css";

const tabs = ["Mon espace", "Projets", "Tâches", "Fichiers", "Connaissances", "Automatisations"] as const;
const statuses: readonly PreviewWorkspaceStatus[] = ["À faire", "En cours", "En validation", "Terminé"];
type DivisionFilter = "Tout" | "Work" | "Life";

function agentFor(id: PreviewDepartmentAgentId) {
  const agent = previewAgents.agents.find((item) => item.id === id);
  if (!agent) throw new Error(`Agent fictif introuvable : ${id}`);
  return agent;
}

function Avatar({ id }: { id: PreviewDepartmentAgentId }) {
  const agent = agentFor(id);
  return <Image className="workspace-avatar" src={agent.photo} alt={agent.name} width={36} height={36} unoptimized />;
}

function Inert({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return <button type="button" className={className} aria-disabled="true" aria-label={label} title="Désactivé en aperçu">{children}</button>;
}

function Project({ project }: { project: PreviewWorkspaceProject }) {
  const agent = agentFor(project.agents[0]);
  return <article className="workspace-project">
    <strong>{project.title}</strong>
    <div className="workspace-project-bottom">
      <span className="workspace-tag" style={{ "--tint": agent.tint } as CSSProperties}>{project.agents.length > 1 ? "Transversal" : agent.filter}</span>
      <span className="workspace-project-avatars">{project.agents.map((id) => <Avatar key={id} id={id} />)}</span>
    </div>
    {project.note && <small>{project.note}</small>}
  </article>;
}

export default function Workspace() {
  const [tab, setTab] = useState<(typeof tabs)[number]>("Mon espace");
  const [filter, setFilter] = useState<DivisionFilter>("Tout");
  const [view, setView] = useState<"Kanban" | "Liste">("Kanban");
  const [goals, setGoals] = useState<readonly string[]>(() => previewWorkspace.goals.filter((goal) => goal.done).map((goal) => goal.id));
  const projects: readonly PreviewWorkspaceProject[] = previewWorkspace.projects.filter((project) =>
    filter === "Tout" || project.agents.some((id) => agentFor(id).division === (filter === "Work" ? "WORK SUPPORT" : "LIFE SUPPORT")));
  const activeCount = projects.filter((project) => project.status !== "Terminé").length;
  const progress = Math.round(goals.length / previewWorkspace.goals.length * 100);

  return <div className="preview-dashboard preview-workspace">
    <header className="workspace-heading">
      <div><h2><span aria-hidden="true">▱</span> Workspace</h2><p>Votre espace de travail unifié pour collaborer avec vos agents IA, gérer vos projets, fichiers et livrables.</p></div>
      <div className="workspace-heading-actions"><Inert className="workspace-button">Entreprise fictive</Inert><Inert className="workspace-button workspace-button--gold">＋ Nouveau</Inert></div>
    </header>
    <p className="workspace-notice">Prototype visuel · Données fictives · Actions désactivées en aperçu</p>
    <div className="workspace-tabs" role="tablist" aria-label="Sections du Workspace">
      {tabs.map((item) => <button key={item} type="button" role="tab" aria-selected={tab === item} aria-controls="workspace-tab-panel" id={`workspace-tab-${tabs.indexOf(item)}`} onClick={() => setTab(item)}>{item}</button>)}
    </div>
    <div role="tabpanel" id="workspace-tab-panel" aria-labelledby={`workspace-tab-${tabs.indexOf(tab)}`}>
      {tab !== "Mon espace" ? <section className="glass workspace-panel workspace-empty"><h3>{tab}</h3><p>Prototype visuel : à venir</p></section> : <>
        <section className="glass workspace-jarvis" aria-label="Jarvis">
          <div className="workspace-jarvis-heading"><span aria-hidden="true">✦</span><div><h3>Que souhaitez-vous faire aujourd’hui ?</h3><p>Confiez une tâche, générez un livrable ou préparez un projet.</p></div><strong>Jarvis · Opérateur central</strong></div>
          <div className="workspace-compose"><input disabled aria-label="Message à Jarvis : désactivé en aperçu" placeholder="Décrivez votre besoin…" /><Inert className="workspace-button workspace-button--gold" label="Envoyer à Jarvis">➤</Inert></div>
          <small>Désactivé en aperçu</small>
        </section>
        <div className="workspace-layout">
          <main className="workspace-main">
            <section className="glass workspace-panel workspace-projects" aria-label="Projets fictifs">
              <div className="workspace-panel-heading"><h3>Projets actifs ({activeCount}) <small>· Fictif</small></h3>
                <div className="workspace-project-controls"><div role="group" aria-label="Filtrer les projets">{(["Tout", "Work", "Life"] as const).map((item) => <button key={item} type="button" aria-pressed={filter === item} onClick={() => setFilter(item)}>{item}</button>)}</div>
                  <label>Vue <select value={view} onChange={(event) => setView(event.target.value === "Liste" ? "Liste" : "Kanban")}><option>Kanban</option><option>Liste</option></select></label>
                </div>
              </div>
              {view === "Kanban" ? <div className="workspace-kanban">{statuses.map((status) => {
                const items = projects.filter((project) => project.status === status);
                return <section className="workspace-column" key={status} aria-label={`${status} : ${items.length}`}><h4>{status} <span>{items.length}</span></h4>
                  {items.map((project) => <Project key={project.id} project={project} />)}
                  {items.length === 0 && <p>Aucun projet fictif.</p>}
                </section>;
              })}</div> : <div className="workspace-table-wrap"><table className="workspace-table"><thead><tr><th>Projet</th><th>Statut</th><th>Agents</th></tr></thead>
                <tbody>{projects.map((project) => <tr key={project.id}><td>{project.title}{project.note && <small> · {project.note}</small>}</td><td>{project.status}</td><td>{project.agents.map((id) => agentFor(id).name).join(", ")}</td></tr>)}</tbody>
              </table></div>}
            </section>
            <div className="workspace-bottom">
              <section className="glass workspace-panel"><h3>Fichiers récents <small>· Prototype visuel</small></h3><ul className="workspace-files">
                {previewWorkspace.files.map((file) => <li key={file.name}><span className="workspace-file-type">{file.type}</span><span><strong>{file.name}</strong><small>{file.size} · {file.date} · Fictif</small></span><Inert label={`Menu de ${file.name}`}>⋯</Inert></li>)}
              </ul></section>
              <section className="glass workspace-panel"><h3>Mes raccourcis <small>· Prototype visuel</small></h3><div className="workspace-shortcuts">
                {previewWorkspace.shortcuts.map((shortcut) => <Inert key={shortcut.title}><span aria-hidden="true">✦</span><strong>{shortcut.title}</strong><small>{shortcut.agent}</small></Inert>)}
              </div></section>
              <section className="glass workspace-panel"><h3>Objectifs du mois <small>· Fictif</small> <span>{progress} %</span></h3>
                <progress className="workspace-progress" value={progress} max={100} aria-label="Progression des objectifs fictifs" />
                <ul className="workspace-goals">{previewWorkspace.goals.map((goal) => <li key={goal.id}><label><input type="checkbox" checked={goals.includes(goal.id)} onChange={(event) => {
                  const checked = event.target.checked;
                  setGoals((previous) => checked ? [...previous, goal.id] : previous.filter((id) => id !== goal.id));
                }} /> {goal.title}</label></li>)}</ul>
              </section>
            </div>
          </main>
          <aside className="workspace-side">
            <section className="glass workspace-panel"><h3>Agents disponibles <small>· {previewAgents.agents.length}/{previewAgents.agents.length} en ligne (fictif)</small></h3>
              {(["WORK SUPPORT", "LIFE SUPPORT"] as const).map((division) => <div className="workspace-agents" key={division} aria-label={division}>
                {previewAgents.agents.filter((agent) => agent.division === division).map((agent) => <div key={agent.id}><Avatar id={agent.id} /><span>{agent.name}</span></div>)}
              </div>)}
            </section>
            <section className="glass workspace-panel"><h3>Outils &amp; intégrations</h3><ul className="workspace-integrations">
              {previewWorkspace.integrations.map((name) => <li key={name}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4" /><path d="M8 12h8M12 8v8" /></svg><span>{name}</span><small>Prévue</small></li>)}
            </ul></section>
            <section className="glass workspace-panel"><h3>Activité récente <small>· Activité fictive</small></h3><ul className="workspace-activity">
              {previewWorkspace.activity.map((item) => { const agent = agentFor(item.agent); return <li key={item.agent}><Avatar id={item.agent} /><div><strong>{agent.name}</strong> {item.text}<small>{agent.role} · {item.when} · Activité fictive</small></div></li>; })}
            </ul><Inert className="workspace-link">Voir toute l’activité →</Inert></section>
          </aside>
        </div>
      </>}
    </div>
  </div>;
}
