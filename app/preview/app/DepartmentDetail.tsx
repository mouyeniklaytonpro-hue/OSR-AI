"use client";

import Image from "next/image";
import { useState, type CSSProperties, type ReactNode } from "react";
import { previewAgents, previewDepartments, previewDepartmentDetails, type PreviewDepartmentAgentId, type PreviewDetailId, type PreviewMissionStatus } from "../mock-data";
import "../styles/department-detail.css";

const statuses: readonly ("Toutes" | PreviewMissionStatus)[] = ["Toutes", "En cours", "En attente", "À valider", "Terminées"];

function agentFor(id: PreviewDepartmentAgentId) {
  const agent = previewAgents.agents.find((item) => item.id === id);
  if (!agent) throw new Error(`Agent fictif introuvable : ${id}`);
  return agent;
}

function dateOffset(start: Date, days: number) {
  const date = new Date(start);
  date.setDate(date.getDate() + days);
  return date.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

function priorityClass(priority: "Haute" | "Moyenne" | "Normale") {
  return `dept-priority dept-priority--${priority === "Haute" ? "high" : priority === "Moyenne" ? "medium" : "normal"}`;
}

function statusClass(status: PreviewMissionStatus) {
  return `dept-status dept-status--${status === "En cours" ? "active" : status === "En attente" ? "waiting" : status === "À valider" ? "approval" : "done"}`;
}

export default function DepartmentDetail({ id, onBack, icon, start }: { id: PreviewDetailId; onBack: () => void; icon: ReactNode; start: Date }) {
  const [status, setStatus] = useState<(typeof statuses)[number]>("Toutes");
  const [checked, setChecked] = useState<readonly string[]>([]);
  const detail = previewDepartmentDetails[id];
  const agent = agentFor(id);
  const department = previewDepartments.find((item) => item.id === id);
  if (!department) throw new Error(`Département fictif introuvable : ${id}`);
  const missions = detail.missions.filter((mission) => status === "Toutes" || mission.status === status);
  const projects = detail.missions.filter((mission) => mission.project && mission.status !== "Terminées");

  return <div className="preview-dashboard preview-departments dept-detail" style={{ "--tint": department.tint } as CSSProperties}>
    <button className="dept-detail-back" type="button" onClick={onBack}>← Départements</button>
    <header className="glass dept-detail-hero">
      <Image className="dept-detail-portrait" src={agent.photo} alt={`Portrait de ${agent.name}`} width={100} height={100} unoptimized />
      <div className="dept-detail-hero-copy"><h2><span className="dept-detail-icon">{icon}</span>{department.name}</h2>
        <p>Directeur : {agent.name}</p><div className="dept-detail-chips"><span>{department.division === "WORK SUPPORT" ? "Work Support" : "Life Support"}</span><span>Prototype visuel</span></div>
      </div>
      <button type="button" className="dept-gold" disabled title="Prototype visuel">+ Nouvelle mission</button>
    </header>
    {detail.fixedLine && <p className="dept-detail-disclaimer">{detail.fixedLine}</p>}
    <p className="dept-notice">Prototype visuel · Données fictives · Actions réelles désactivées</p>

    <section className="glass dept-detail-section" aria-label="Mission du département">
      <h3>Mission du département</h3><p>{department.mission}</p>
      <div className="dept-detail-chips">{detail.responsibilities.map((item) => <span key={item}>{item}</span>)}</div>
    </section>
    <section className="dept-detail-section" aria-label="Indicateurs de performance">
      <h3>Indicateurs de performance <small>· Données fictives</small></h3>
      <div className="dept-detail-metrics">{detail.metrics.map((metric) => <article className="glass dept-detail-metric" key={metric.label}>
        <strong>{metric.value}</strong><span className="dept-detail-change">{metric.change}</span><small>{metric.label} (fictif)</small>
        <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d="M0 26 C20 25 22 13 40 19 S65 5 78 12 S93 4 100 4" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
      </article>)}</div>
    </section>
    <div className="dept-detail-grid">
      <section className="glass dept-panel dept-detail-section dept-detail-missions" aria-label="Missions en cours">
        <h3>Missions en cours <small>· Données fictives</small></h3>
        <div className="dept-filters" role="group" aria-label="Filtrer les missions du département par statut">
          {statuses.map((item) => <button key={item} type="button" aria-pressed={status === item} onClick={() => setStatus(item)}>{item} ({item === "Toutes" ? detail.missions.length : detail.missions.filter((mission) => mission.status === item).length})</button>)}
        </div>
        <div className="dept-table-wrap"><table className="dept-table dept-detail-table"><thead><tr><th>Mission</th><th>Priorité</th><th>Échéance</th><th>Statut</th><th>Progression</th></tr></thead>
          <tbody>{missions.map((mission) => <tr key={mission.id}>
            <td data-label="Mission"><strong>{mission.name}</strong></td>
            <td data-label="Priorité"><span className={priorityClass(mission.priority)}>{mission.priority}</span></td>
            <td data-label="Échéance">{dateOffset(start, mission.dueDay)}</td>
            <td data-label="Statut"><span className={statusClass(mission.status)}>{mission.status === "Terminées" ? "Terminée" : mission.status}</span></td>
            <td data-label="Progression"><span className="dept-progress"><progress value={mission.progress} max={100} aria-label={`Progression de ${mission.name}`} /><span>{mission.progress} %</span></span></td>
          </tr>)}</tbody></table>{missions.length === 0 && <p className="dept-empty">Aucune mission fictive pour ce statut.</p>}</div>
      </section>
      <section className="glass dept-panel dept-detail-section" aria-label="Projets actifs"><h3>Projets actifs <small>· Fictif</small></h3>
        <ul className="dept-detail-list">{projects.map((project) => <li key={project.id}><strong>{project.name}</strong><span>{project.progress} % · {dateOffset(start, project.dueDay)}</span><progress value={project.progress} max={100} aria-label={`Avancement de ${project.name}`} /></li>)}</ul>
      </section>
      <section className="glass dept-panel dept-detail-section" aria-label="Liste des tâches"><h3>Liste des tâches <small>· Fictif</small></h3>
        <ul className="dept-detail-list">{detail.tasks.map((task) => <li className="dept-detail-task" key={task.name}><label><input type="checkbox" checked={checked.includes(task.name)} onChange={(event) => { const isChecked = event.target.checked; setChecked((previous) => isChecked ? [...previous, task.name] : previous.filter((item) => item !== task.name)); }} /> {task.name}</label><span>{dateOffset(start, task.dueDay)} · <span className={priorityClass(task.priority)}>{task.priority}</span></span></li>)}</ul>
      </section>
      <section className="glass dept-panel dept-detail-section" aria-label="Compétences et capacités"><h3>Compétences et capacités</h3>
        <ul className="dept-detail-modules">{detail.modules.map((module, index) => <li key={module}><span aria-hidden="true">✦</span><b>{String.fromCharCode(65 + index)}</b>{module}</li>)}</ul>
      </section>
      <section className="glass dept-panel dept-detail-section" aria-label="Outils et intégrations"><h3>Outils et intégrations</h3>
        <ul className="dept-detail-list">{detail.tools.map((tool) => <li key={tool}><span>{tool}</span><span>Prévue</span></li>)}</ul>
      </section>
      <section className="glass dept-panel dept-detail-section" aria-label="Historique d’activité"><h3>Historique d’activité <small>· Fictif</small></h3>
        <ul className="dept-detail-list">{detail.activity.map((event) => <li key={event}><span>{agent.name} · {event}</span></li>)}</ul>
      </section>
      <section className="glass dept-panel dept-detail-section" aria-label="Alertes et validations"><h3>Alertes et validations <small>· Fictif</small></h3>
        <ul className="dept-detail-list">{detail.alerts.map((alert) => <li key={alert}><span>◇ {alert}</span></li>)}</ul>
      </section>
      {detail.gradedAutonomy && <section className="glass dept-panel dept-detail-section" aria-label="Autonomie graduée"><h3>Autonomie graduée <small>· Lecture seule</small></h3>
        <ul className="dept-detail-list">
          {detail.gradedAutonomy.autonomous.map((item) => <li key={item}><span>{item}</span><span>Autonome</span></li>)}
          {detail.gradedAutonomy.validation.map((item) => <li key={item}><span>{item}</span><span>Validation explicite obligatoire</span></li>)}
        </ul>
      </section>}
      <section className="glass dept-panel dept-detail-section" aria-label={`Conversation avec ${agent.name}`}><h3>Conversation avec {agent.name} <small>· Fictif</small></h3>
        <div className="dept-detail-conversation"><p><strong>Vous :</strong> {detail.conversation[0]}</p><p><strong>{agent.name} :</strong> {detail.conversation[1]}</p></div>
        <input className="dept-detail-message" disabled placeholder={`Écrire un message à ${agent.name}…`} aria-label={`Écrire un message à ${agent.name} : prototype visuel`} />
      </section>
    </div>
    <section className="glass dept-detail-section dept-detail-cross" aria-label="Missions transversales via Jarvis"><h3>Missions transversales via Jarvis <small>· Fictif</small></h3>
      <div className="dept-detail-cross-body"><div><strong>{detail.crossMission.name}</strong><p>{detail.crossMission.objective}</p></div>
        <p>Responsable : <b>{agentFor(detail.crossMission.lead).name}</b></p>
        <div className="dept-detail-contributors">{detail.crossMission.contributors.map((contributor) => {
          const person = agentFor(contributor);
          return <span key={contributor}><Image src={person.photo} alt="" width={28} height={28} unoptimized />{person.name}</span>;
        })}</div>
        <span className="dept-detail-state">{detail.crossMission.status}</span>
      </div>
    </section>
  </div>;
}
