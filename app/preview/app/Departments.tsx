"use client";

import Image from "next/image";
import { useState, type CSSProperties } from "react";
import {
  previewAgents, previewDepartments, previewDepartmentMissions, previewDepartmentActivity, previewDepartmentBaseline,
  type PreviewDepartment, type PreviewDepartmentAgentId, type PreviewDepartmentMission, type PreviewMissionStatus, type PreviewDetailId,
} from "../mock-data";
import DepartmentDetail from "./DepartmentDetail";
import "../styles/departments.css";

type DivisionFilter = "Tous" | "Work" | "Life";
type StatusFilter = "Toutes" | PreviewMissionStatus;
type Period = "week" | "month";

const statuses: readonly StatusFilter[] = ["Toutes", "En cours", "En attente", "À valider", "Terminées"];
const divisions: readonly DivisionFilter[] = ["Tous", "Work", "Life"];

const departmentIcons: Record<PreviewDepartmentAgentId, string> = {
  alex: "M3 11v2h3l3 5h2l-1-5 8 3V8l-8 3H3Zm15-2 3-2m-3 6 3 2",
  lina: "M4 5h12v14H4z M16 9l4-2v10l-4-2z M8 9l5 3-5 3z",
  marcus: "M4 19h16M6 17v-4h3v4m3 0V9h3v8m3 0V5h3v12M4 10l5-3 4 1 6-5",
  elena: "M4 18l5-5 3 2 7-8m-4 0h4v4",
  yanis: "M2 9l10-5 10 5-10 5L2 9zm4 2v5c3 3 9 3 12 0v-5m3-1v6",
  darius: "M12 20S4 15 4 9a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 6-8 11-8 11z M6 12h3l1-2 2 4 1-2h4",
  nisha: "M4 6h16v13H4z M4 10h16 M15 14h3m-9 0h2m-1-3v6",
  kaito: "M5 8h14l-1 12H6L5 8zm4 0V6a3 3 0 0 1 6 0v2",
  naomi: "M3 17l7-2 5-10 2 1-2 8 5-1 2 2-8 3-4 3-2-1 2-3-7 1z",
};

function DepartmentIcon({ id }: { id: PreviewDepartmentAgentId }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={departmentIcons[id]} /></svg>;
}

function Trend({ difference, points = false }: { difference: number; points?: boolean }) {
  return <span className={`dept-metric-change${difference < 0 ? " is-down" : ""}`} aria-label={`Variation fictive par rapport à la période précédente : ${difference > 0 ? "+" : ""}${difference}${points ? " points" : ""}`}>
    {difference > 0 ? "↗ +" : difference < 0 ? "↘ " : "→ "}{difference}{points ? " pts" : ""}
  </span>;
}

function agentFor(id: PreviewDepartmentAgentId) {
  const agent = previewAgents.agents.find((item) => item.id === id);
  if (!agent) throw new Error(`Agent fictif introuvable : ${id}`);
  return agent;
}

function departmentFor(id: PreviewDepartmentAgentId) {
  const department = previewDepartments.find((item) => item.id === id);
  if (!department) throw new Error(`Département fictif introuvable : ${id}`);
  return department;
}

function belongsTo(mission: PreviewDepartmentMission, id: PreviewDepartmentAgentId) {
  return mission.departmentId === id || (mission.departmentId === null && mission.contributors.includes(id));
}

function matchesDivision(mission: PreviewDepartmentMission, division: DivisionFilter) {
  return division === "Tous" || mission.contributors.some((id) =>
    departmentFor(id).division === (division === "Work" ? "WORK SUPPORT" : "LIFE SUPPORT"));
}

function weekStart() {
  const now = new Date();
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  day.setDate(day.getDate() - (day.getDay() + 6) % 7);
  return day;
}

function dateOffset(start: Date, days: number) {
  const date = new Date(start);
  date.setDate(date.getDate() + days);
  return date.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

export default function Departments() {
  const [period, setPeriod] = useState<Period>("week");
  const [status, setStatus] = useState<StatusFilter>("Toutes");
  const [division, setDivision] = useState<DivisionFilter>("Tous");
  const [selected, setSelected] = useState<PreviewDepartmentAgentId | null>(null);
  const [detailId, setDetailId] = useState<PreviewDetailId | null>(null);
  const selectedDepartment = selected ? departmentFor(selected) : null;
  const baseMissions = previewDepartmentMissions.filter((mission) => matchesDivision(mission, division) && (!selected || belongsTo(mission, selected)));
  const visibleMissions = baseMissions.filter((mission) => status === "Toutes" || mission.status === status);
  const tasks = previewDepartmentMissions.reduce((sum, mission) => sum + mission.tasks[period], 0);
  const completed = previewDepartmentMissions.reduce((sum, mission) => sum + (period === "week" ? mission.tasks.completedWeek : mission.tasks.completedMonth), 0);
  const baseline = previewDepartmentBaseline[period];
  const missionCount = previewDepartmentMissions.filter((mission) => mission.status === "En cours").length;
  const projectCount = previewDepartmentMissions.filter((mission) => mission.project && mission.status !== "Terminées").length;
  const execution = tasks ? Math.round(completed / tasks * 100) : 0;
  const metrics = [
    { icon: "◎", value: missionCount, label: "Missions en cours", difference: missionCount - baseline.missions },
    { icon: "▱", value: projectCount, label: "Projets actifs", difference: projectCount - baseline.projects },
    { icon: "✓", value: tasks, label: `Tâches (${period === "week" ? "cette semaine" : "ce mois"})`, difference: tasks - baseline.tasks },
    { icon: "▥", value: `${execution} %`, label: "Taux d’exécution", difference: execution - baseline.execution, points: true },
  ];
  const [start] = useState(weekStart);

  function chooseDivision(value: DivisionFilter) {
    setDivision(value);
    if (selected && value !== "Tous" && departmentFor(selected).division !== (value === "Work" ? "WORK SUPPORT" : "LIFE SUPPORT")) setSelected(null);
  }

  function chooseDepartment(department: PreviewDepartment) {
    const next = selected === department.id ? null : department.id;
    setSelected(next);
    if (next && division !== "Tous" && department.division !== (division === "Work" ? "WORK SUPPORT" : "LIFE SUPPORT")) setDivision("Tous");
  }

  if (detailId) return <DepartmentDetail id={detailId} onBack={() => setDetailId(null)} icon={<DepartmentIcon id={detailId} />} start={start} />;

  return <div className="preview-dashboard preview-departments">
    <header className="dept-heading">
      <div className="dept-heading-copy"><span className="dept-heading-icon" aria-hidden="true">▱</span><div><h2>Départements</h2><p>Vue d’ensemble des pôles, missions en cours, éléments techniques et performances.</p></div></div>
      <div className="dept-heading-actions">
        <label><span className="dept-visually-hidden">Période des indicateurs</span><select value={period} onChange={(event) => setPeriod(event.target.value === "month" ? "month" : "week")}><option value="week">Cette semaine</option><option value="month">Ce mois</option></select></label>
        <button type="button" className="dept-gold" disabled title="Prototype visuel">＋ Nouvelle mission</button>
      </div>
    </header>
    <p className="dept-notice">Prototype visuel · Données fictives · Actions réelles désactivées</p>
    <section className="dept-metrics" aria-label="Indicateurs fictifs">
      {metrics.map((metric) => <article className="glass dept-metric" key={metric.label}>
        <span className="dept-metric-icon" aria-hidden="true">{metric.icon}</span><div className="dept-metric-copy"><strong>{metric.value}</strong><small>{metric.label} (fictif)</small></div>
        <Trend difference={metric.difference} points={metric.points} />
        <svg className="dept-metric-spark" viewBox="0 0 100 35" preserveAspectRatio="none" aria-hidden="true"><path d="M0 30 C20 32 22 17 42 21 S68 6 80 13 S94 4 100 5" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
      </article>)}
    </section>

    <div className="dept-roster">
      {(["WORK SUPPORT", "LIFE SUPPORT"] as const).map((group) => {
        const departments = previewDepartments.filter((item) => item.division === group);
        return <section className="dept-division" key={group} aria-label={group}>
          <div className="dept-division-heading"><h3>{group}</h3></div>
          <div className={`dept-cards ${group === "WORK SUPPORT" ? "dept-cards--work" : "dept-cards--life"}`}>
            {departments.map((department) => {
              const agent = agentFor(department.agentId);
              const missions = previewDepartmentMissions.filter((mission) => belongsTo(mission, department.id));
              const active = missions.filter((mission) => mission.status === "En cours").length;
              const taskCount = missions.reduce((sum, mission) => sum + mission.tasks[period], 0);
              return <article className={`dept-card${selected === department.id ? " is-selected" : ""}`} key={department.id} style={{ "--tint": department.tint } as CSSProperties}>
                <button type="button" className="dept-card-select" aria-pressed={selected === department.id} onClick={() => chooseDepartment(department)} aria-label={`Filtrer les missions : ${department.name}, ${agent.name}`}>
                  <span className="dept-card-icon"><DepartmentIcon id={department.id} /></span>
                  <span className="dept-card-copy"><strong title={department.name}>{department.name}</strong><span className="dept-card-stats">{active} mission{active === 1 ? "" : "s"} · {taskCount} tâches</span></span>
                </button>
              </article>;
            })}
          </div>
        </section>;
      })}
    </div>

    <section className="glass dept-team" aria-label="Équipe IA fictive">
      <div className="dept-team-heading"><h3><span aria-hidden="true">♧</span> Équipe IA — {previewAgents.agents.length} agents</h3><span className="dept-team-online">{previewAgents.agents.length}/{previewAgents.agents.length} en ligne (fictif)</span></div>
      <div className="dept-team-grid">
        {previewAgents.agents.map((agent, index) => <div className={`dept-team-agent${index === 5 ? " dept-team-agent--life" : ""}`} key={agent.id}>
          <span className="dept-team-avatar"><Image src={agent.photo} alt="" width={48} height={48} unoptimized /><i aria-hidden="true" /></span>
          <span className="dept-team-copy"><strong>{agent.name}</strong><small title={agent.role}>{agent.role}</small></span>
        </div>)}
      </div>
    </section>

    {selectedDepartment && <section className="glass dept-selected" aria-live="polite">
      <div><h3>{selectedDepartment.name} · Prototype visuel</h3><p>{selectedDepartment.mission}</p></div>
      <p><strong>Indicateurs prévus :</strong> {selectedDepartment.kpis.join(" · ")}</p>
      <p><strong>Types de missions :</strong> {selectedDepartment.missionTypes.join(" · ")}</p>
      {selectedDepartment.plannedIntegrations.length > 0 && <p><strong>Intégrations prévues :</strong> {selectedDepartment.plannedIntegrations.join(" · ")}</p>}
      {selectedDepartment.disclaimer && <p>{selectedDepartment.disclaimer}</p>}
      {selected === "alex" || selected === "darius"
        ? <button type="button" className="dept-open-detail" onClick={() => setDetailId(selected)}>Ouvrir la page du département</button>
        : <button type="button" className="dept-open-detail" disabled title="Page détaillée : à venir">Page détaillée : à venir</button>}
      <button type="button" onClick={() => setSelected(null)}>Effacer la sélection</button>
    </section>}

    <div className="dept-dashboard">
      <section className="glass dept-panel dept-missions" aria-labelledby="dept-missions-title">
        <h3 id="dept-missions-title"><span aria-hidden="true">▱</span> Missions en cours <small>· Données fictives</small></h3>
        <div className="dept-filters" role="group" aria-label="Filtrer par statut">
          {statuses.map((item) => <button key={item} type="button" aria-pressed={status === item} onClick={() => setStatus(item)}>{item} ({item === "Toutes" ? baseMissions.length : baseMissions.filter((mission) => mission.status === item).length})</button>)}
        </div>
        <div className="dept-filters dept-divisions-filter" role="group" aria-label="Filtrer par division">
          {divisions.map((item) => <button key={item} type="button" aria-pressed={division === item} onClick={() => chooseDivision(item)}>{item}</button>)}
        </div>
        {selectedDepartment && <p className="dept-filter-note">Département : {selectedDepartment.name} <button type="button" onClick={() => setSelected(null)}>Effacer</button></p>}
        <div className="dept-table-wrap"><table className="dept-table">
          <thead><tr><th>Mission</th><th>Département</th><th>Priorité</th><th>Échéance</th><th>Statut</th><th>Progression</th><th><span className="dept-visually-hidden">Menu</span></th></tr></thead>
          <tbody>{visibleMissions.map((mission) => <tr key={mission.id}>
            <td data-label="Mission"><span className="dept-mission-name"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h7l2 2h9v10H3z" /></svg><strong>{mission.name}</strong></span></td>
            <td data-label="Département">{mission.departmentId
              ? <span className="dept-tag dept-tag--department" title={departmentFor(mission.departmentId).name} style={{ "--tint": departmentFor(mission.departmentId).tint } as CSSProperties}>{agentFor(mission.departmentId).filter}</span>
              : <><span className="dept-tag dept-cross">Transversale · Jarvis</span><span className="dept-contributors">{mission.contributors.map((id) => <span className="dept-tag" style={{ "--tint": agentFor(id).tint } as CSSProperties} key={id}>{agentFor(id).name}</span>)}</span></>}
            </td>
            <td data-label="Priorité"><span className={`dept-priority dept-priority--${mission.priority === "Haute" ? "high" : mission.priority === "Moyenne" ? "medium" : "normal"}`}>{mission.priority}</span></td>
            <td data-label="Échéance">{dateOffset(start, mission.dueDay)}</td>
            <td data-label="Statut"><span className={`dept-status dept-status--${mission.status === "En cours" ? "active" : mission.status === "En attente" ? "waiting" : mission.status === "À valider" ? "approval" : "done"}`}>{mission.status === "Terminées" ? "Terminée" : mission.status}</span></td>
            <td data-label="Progression"><span className="dept-progress"><progress value={mission.progress} max={100} aria-label={`Progression de ${mission.name}`} /><span>{mission.progress} %</span></span></td>
            <td data-label="Menu"><button type="button" className="dept-mission-menu" disabled aria-label={`Menu de ${mission.name} : à venir`} title="Prototype visuel">⋯</button></td>
          </tr>)}</tbody>
        </table>{visibleMissions.length === 0 && <p className="dept-empty">Aucune mission fictive pour ces filtres.</p>}</div>
      </section>

      <div className="dept-center">
        <section className="glass dept-panel dept-tech"><h3><span aria-hidden="true">⌁</span> Éléments techniques</h3><p>Statut du prototype visuel</p>
          <ul>{[["Infrastructure", "Non connectée en aperçu"], ["API", "Non connectée en aperçu"], ["Base de données", "Non connectée en aperçu"], ["Intégrations externes", "Prévues"], ["Agents IA", "9 · prototype visuel"], ["Calendrier", "Prévu"]].map(([label, value]) => <li key={label}><span>{label}</span><strong>{value}</strong></li>)}</ul>
        </section>
        <section className="glass dept-panel dept-timeline"><h3><span aria-hidden="true">▦</span> Suivi de projet <small>· Timeline fictive</small></h3>
          <div className="dept-timeline-head"><span>Projet</span><div>{Array.from({ length: 5 }, (_, i) => <span key={i}>{dateOffset(start, i * 7)}</span>)}</div></div>
          {previewDepartmentMissions.filter((mission) => mission.project).slice(0, 5).map((mission, index) => <div className="dept-timeline-row" key={mission.id}><span title={mission.name}>{mission.name}</span><div className="dept-timeline-track"><i style={{ gridColumn: `${index % 3 + 1} / span ${index % 2 + 2}` }} /></div></div>)}
        </section>
      </div>

      <div className="dept-side">
        <section className="glass dept-panel dept-alerts"><h3><span aria-hidden="true">ϟ</span> Priorités & alertes <small>· Fictif</small></h3>
          <ul>{["Validation requise : action sensible en attente", "Une mission attend une validation", "Une échéance fictive approche", "Ressource à planifier"].map((item, index) => <li key={item}><span aria-hidden="true">{index === 0 ? "!" : "◇"}</span>{item}</li>)}</ul>
        </section>
        <section className="glass dept-panel dept-activity"><h3><span aria-hidden="true">⌁</span> Activité récente <small>· Fictif</small></h3>
          <ul>{previewDepartmentActivity.map((item) => <li key={item.agentId}><span className="dept-activity-icon" aria-hidden="true">✦</span><div><strong>{agentFor(item.agentId).name} · {item.text}</strong><small>{departmentFor(item.agentId).name}</small></div><time>{item.when}</time></li>)}</ul>
        </section>
      </div>
    </div>
  </div>;
}
