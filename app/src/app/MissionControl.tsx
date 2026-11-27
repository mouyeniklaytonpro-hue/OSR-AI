"use client";

import Image from "next/image";
import { useState } from "react";
import { AGENT_IDS, AGENT_PROFILES, type AgentId } from "@/lib/agents";
import { agentPresentation } from "@/lib/agent-presentation";
import {
  missionColumn, missionIsFinished, missionIsOverdue, missionLabels, missionMatchesFilter,
  type MissionColumn, type MissionFilter,
} from "@/lib/mission-interface";
import { type Mission, type MissionSnapshot, type Workspace, useMissionOverview } from "./useMissionOverview";

const filters: Array<[MissionFilter, string]> = [
  ["all", "Toutes"], ["waiting", "En attente"], ["in_progress", "En cours"],
  ["finished", "Terminées"], ["blocked", "Bloquées"], ["overdue", "En retard"],
];
const columns: Array<[MissionColumn, string]> = [
  ["todo", "À traiter"], ["waiting", "En attente"], ["in_progress", "En cours"],
  ["review", "En validation"], ["finished", "Terminées"],
];
const priorityLabels = { normal: "Normale", high: "Haute", urgent: "Urgente" } as const;
const priorityRank = { urgent: 0, high: 1, normal: 2 } as const;
const keyOf = (mission: Mission) => `${mission.workspaceId}:${mission.id}`;
const titleOf = (mission: Mission) => mission.objective || mission.request;
function dateLabel(value: string | null) {
  if (!value) return "Non renseignée";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Indisponible" : date.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}
function latestRun(snapshot: MissionSnapshot) {
  return snapshot.supervision.tasks.flatMap((task) => task.runs)
    .map((run) => run.completedAt).filter((value): value is string => value !== null && Number.isFinite(Date.parse(value)))
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;
}

export default function MissionControl({ overview, workspaces, onChoose, onSelectAgent, preview }: {
  overview: ReturnType<typeof useMissionOverview>;
  workspaces: Workspace[];
  onChoose: (mission: Mission) => void;
  onSelectAgent?: (id: AgentId) => void;
  preview: boolean;
}) {
  const [filter, setFilter] = useState<MissionFilter>("all");
  const [query, setQuery] = useState("");
  const { missions, snapshots, loading, detailLoading, error, detailError, observedAt } = overview;
  const detailsReady = !loading && !detailLoading && !error && !detailError;
  const snapshotByKey = new Map(snapshots.map((snapshot) => [keyOf(snapshot.mission), snapshot]));
  const overdue = (mission: Mission) => observedAt !== null && missionIsOverdue(mission, observedAt);
  const pendingDeliverables = snapshots.flatMap(({ mission, supervision }) =>
    supervision.deliverables.filter((item) => item.status === "submitted").map((item) => ({ mission, item })));
  const issues = snapshots.flatMap(({ mission, supervision }) =>
    supervision.issues.map((issue) => ({ mission, issue })));
  const attentionKeys = new Set([
    ...missions.filter((mission) => !missionIsFinished(mission.lifecycle) &&
      (mission.lifecycle === "blocked" || mission.lifecycle === "in_review" || mission.priority !== "normal" || overdue(mission))).map(keyOf),
    ...pendingDeliverables.map(({ mission }) => keyOf(mission)),
    ...issues.map(({ mission }) => keyOf(mission)),
  ]);
  const latest = snapshots.map(latestRun).filter((value): value is string => value !== null)
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;
  const count = (value: number, detail = false) => loading || error || (detail && !detailsReady) ? "—" : String(value);
  const filtered = missions.filter((mission) => {
    const snapshot = snapshotByKey.get(keyOf(mission));
    const text = [mission.request, mission.objective, missionLabels[mission.lifecycle],
      ...snapshot?.supervision.tasks.map((task) => task.agent?.name ?? "") ?? []].join(" ").toLocaleLowerCase("fr");
    return missionMatchesFilter(mission, filter, observedAt ?? 0) && text.includes(query.trim().toLocaleLowerCase("fr"));
  });
  const activity = [
    ...missions.map((mission) => ({ mission, date: mission.createdAt, text: "Mission créée" })),
    ...snapshots.flatMap((snapshot) => snapshot.supervision.tasks.flatMap((task) =>
      task.runs.filter((run) => run.status === "succeeded" && run.completedAt)
        .map((run) => ({ mission: snapshot.mission, date: run.completedAt!, text: `Exécution terminée · ${task.agent?.name ?? "Agent non attribué"}` })))),
  ].filter((event) => Number.isFinite(Date.parse(event.date)))
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 8);

  function snapshotText(mission: Mission) {
    const snapshot = snapshotByKey.get(keyOf(mission));
    if (!snapshot) return { agents: detailLoading ? "Chargement…" : "Suivi indisponible", departments: "—", progress: "—", deliverables: "—" };
    const tasks = snapshot.supervision.tasks;
    const agents = [...new Set(tasks.map((task) => task.agent?.name ?? "Agent non attribué"))];
    const agentIds = [...new Set(tasks.map((task) => task.agent?.profileKey).filter((id): id is AgentId => AGENT_IDS.some((agentId) => agentId === id)))];
    return {
      agents: agents.length ? agents.join(", ") : "Non attribué",
      departments: agentIds.length ? [...new Set(agentIds.map((id) => AGENT_PROFILES[id].department))].join(", ") : "Non renseigné",
      progress: tasks.length ? `${tasks.filter((task) => task.status === "succeeded").length}/${tasks.length} tâches` : "Non disponible",
      deliverables: snapshot.supervision.deliverables.length ? snapshot.supervision.deliverables.map((item) => item.title).join(", ") : "Aucun",
    };
  }

  return <div className="mc">
    {preview && <p className="mc-preview" role="note">Prévisualisation locale : toutes les données affichées sont fictives et en lecture seule.</p>}
    <div className="mc-metrics" aria-label="Indicateurs des missions accessibles">
      {[
        ["Missions totales", count(missions.length)],
        ["En attente", count(missions.filter((m) => m.lifecycle === "waiting").length)],
        ["En cours", count(missions.filter((m) => m.lifecycle === "in_progress").length)],
        ["Terminées", count(missions.filter((m) => missionIsFinished(m.lifecycle)).length)],
        ["Bloquées ou en retard", count(missions.filter((m) => m.lifecycle === "blocked" || overdue(m)).length)],
        ["Livrables à valider", count(pendingDeliverables.length, true)],
      ].map(([label, value]) => <div className="mc-metric" key={label}><span>{label}</span><strong>{value}</strong></div>)}
    </div>
    <p className="mc-note">Terminées inclut les missions livrées et archivées. Les validations comptent les livrables soumis accessibles.</p>
    {(error || detailError) && <p className="mc-error" role="alert">Suivi incomplet : {error || detailError}</p>}

    <section className="mc-jarvis" aria-label="Coordination Jarvis">
      <Image src={agentPresentation.jarvis.portrait} alt="Portrait de Jarvis" width={150} height={180} unoptimized />
      <div className="mc-jarvis-copy">
        <span className="mc-kicker">COORDINATION CENTRALE</span><h3>Jarvis</h3>
        <p>Adjoint de direction et coordinateur central</p>
        <span className="mc-status">Statut de coordination non mesuré</span>
        <p>{loading ? "Chargement des missions…" : error ? "Synthèse indisponible." :
          `${missions.length} missions accessibles à superviser · ${detailsReady ? attentionKeys.size : "Nombre indisponible"} nécessitent une attention (priorité, blocage, retard ou validation).`}</p>
        <small>Dernière exécution connue dans le suivi : {detailsReady ? dateLabel(latest) : "Indisponible"}. La direction conserve la décision finale.</small>
        {onSelectAgent && <button type="button" onClick={() => onSelectAgent("jarvis")}>Ouvrir la conversation avec Jarvis →</button>}
      </div>
    </section>

    <section aria-labelledby="mc-team-title">
      <div className="mc-section-heading"><div><span className="mc-kicker">ÉQUIPE OPÉRATIONNELLE</span><h3 id="mc-team-title">Les agents spécialistes</h3></div>
        <p>Les affectations correspondent aux tâches des missions accessibles, pas à une mesure de disponibilité.</p></div>
      <div className="mc-agents">
        {AGENT_IDS.filter((id) => id !== "jarvis").map((id) => {
          const assigned = snapshots.filter(({ supervision }) => supervision.tasks.some((task) => task.agent?.profileKey === id));
          const tasks = assigned.flatMap(({ supervision }) => supervision.tasks.filter((task) => task.agent?.profileKey === id));
          const ongoing = assigned.filter(({ mission, supervision }) => !missionIsFinished(mission.lifecycle) && supervision.tasks.some((task) => task.agent?.profileKey === id && task.status === "running"));
          const completed = assigned.filter(({ supervision }) => {
            const own = supervision.tasks.filter((task) => task.agent?.profileKey === id);
            return own.length > 0 && own.every((task) => task.status === "succeeded");
          });
          const active = assigned.filter(({ mission, supervision }) => !missionIsFinished(mission.lifecycle) &&
            supervision.tasks.some((task) => task.agent?.profileKey === id && !["succeeded", "cancelled"].includes(task.status)))
            .sort((a, b) => priorityRank[a.mission.priority] - priorityRank[b.mission.priority]);
          const last = tasks.flatMap((task) => task.runs.map((run) => run.completedAt))
            .filter((value): value is string => value !== null && Number.isFinite(Date.parse(value)))
            .sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;
          return <article className="mc-agent" key={id}>
            <div className="mc-agent-head"><Image src={agentPresentation[id].portrait} alt={`Portrait de ${AGENT_PROFILES[id].firstName}`} width={58} height={68} unoptimized />
              <div><h4>{AGENT_PROFILES[id].firstName}</h4><p>{agentPresentation[id].name}</p><small>Disponibilité non mesurée</small></div></div>
            <dl><div><dt>Missions attribuées</dt><dd>{count(assigned.length, true)}</dd></div>
              <div><dt>Missions en cours *</dt><dd>{count(ongoing.length, true)}</dd></div>
              <div><dt>Missions terminées *</dt><dd>{count(completed.length, true)}</dd></div></dl>
            <p>Priorité actuelle : <strong>{detailsReady ? active[0] ? priorityLabels[active[0].mission.priority] : "Aucune connue" : "Indisponible"}</strong></p>
            <p>Progression : <strong>{detailsReady && tasks.length ? `${tasks.filter((task) => task.status === "succeeded").length}/${tasks.length} tâches` : "Non disponible"}</strong></p>
            <p>Dernière exécution : {detailsReady ? dateLabel(last) : "Indisponible"}</p>
            {onSelectAgent && <button type="button" onClick={() => onSelectAgent(id)}>Ouvrir son espace →</button>}
          </article>;
        })}
      </div>
      <p className="mc-note">* En cours : au moins une tâche en exécution. Terminées : toutes les tâches attribuées à cet agent sont terminées, même si la mission globale ne l’est pas.</p>
    </section>

    <section className="mc-panel" aria-labelledby="mc-missions-title">
      <div className="mc-section-heading"><div><span className="mc-kicker">VUE CONSOLIDÉE</span><h3 id="mc-missions-title">Supervision des missions</h3></div>
        <label className="mc-search">Rechercher <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Mission ou agent" /></label></div>
      <div className="mc-filters" aria-label="Filtres des missions">{filters.map(([value, label]) =>
        <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div>
      {loading ? <p role="status">Chargement des missions…</p> : error ? <p>Liste indisponible.</p> : filtered.length === 0 ? <p>Aucune mission ne correspond à ces critères.</p> :
        <div className="mc-mission-list">{filtered.map((mission) => {
          const info = snapshotText(mission);
          return <article className="mc-mission-row" key={keyOf(mission)}>
            <div className="mc-mission-title"><button type="button" onClick={() => onChoose(mission)}>{titleOf(mission)} →</button><p>{mission.request}</p>
              <small>{workspaces.find((workspace) => workspace.id === mission.workspaceId)?.name ?? "Espace"}</small></div>
            <dl><div><dt>Agents associés</dt><dd>{info.agents}</dd></div><div><dt>Département</dt><dd>{info.departments}</dd></div>
              <div><dt>Priorité</dt><dd>{priorityLabels[mission.priority]}</dd></div><div><dt>Statut</dt><dd>{missionLabels[mission.lifecycle]}{overdue(mission) ? " · En retard" : ""}</dd></div>
              <div><dt>Création</dt><dd>{dateLabel(mission.createdAt)}</dd></div><div><dt>Échéance</dt><dd>{dateLabel(mission.dueAt)}</dd></div>
              <div><dt>Progression</dt><dd>{info.progress}</dd></div><div><dt>Livrables</dt><dd>{info.deliverables}</dd></div></dl>
          </article>;
        })}</div>}
      <p className="mc-note">Les agents et départements proviennent des tâches ; aucun responsable unique n’est indiqué par cette source. La progression mesure les tâches terminées.</p>
    </section>

    <section className="mc-panel" aria-labelledby="mc-kanban-title">
      <div className="mc-section-heading"><div><span className="mc-kicker">FLUX OPÉRATIONNEL</span><h3 id="mc-kanban-title">Kanban des missions</h3></div><p>Lecture seule · mêmes filtres et recherche<span className="mc-kanban-hint"> · Défilement horizontal</span></p></div>
      <div className="mc-kanban" role="region" aria-labelledby="mc-kanban-title" tabIndex={0}>{columns.map(([column, label]) => {
        const inColumn = filtered.filter((mission) => missionColumn(mission.lifecycle) === column);
        return <div className="mc-column" key={column}><h4>{label} <span>{loading || error ? "—" : inColumn.length}</span></h4>
          {inColumn.map((mission) => <button type="button" key={keyOf(mission)} onClick={() => onChoose(mission)}><strong>{titleOf(mission)}</strong><small>{missionLabels[mission.lifecycle]} · {priorityLabels[mission.priority]}</small></button>)}
          {!loading && !error && !inColumn.length && <p>Aucune mission</p>}</div>;
      })}</div>
      <p className="mc-note">Brouillons et missions attribuées : à traiter. Les missions bloquées restent identifiées dans « En attente ».</p>
    </section>

    <div className="mc-bottom">
      <section className="mc-panel"><span className="mc-kicker">DÉCISIONS &amp; SUIVI</span><h3>Priorités et alertes</h3>
        {loading ? <p>Chargement…</p> : error ? <p>Alertes indisponibles.</p> : <>
          {missions.filter((mission) => !missionIsFinished(mission.lifecycle) && (mission.priority !== "normal" || mission.lifecycle === "blocked" || overdue(mission) || mission.lifecycle === "in_review")).map((mission) =>
            <button className="mc-alert" type="button" key={keyOf(mission)} onClick={() => onChoose(mission)}><strong>{titleOf(mission)}</strong><small>{priorityLabels[mission.priority]} · {missionLabels[mission.lifecycle]}{overdue(mission) ? " · En retard" : ""}</small></button>)}
          {pendingDeliverables.map(({ mission, item }) => <button className="mc-alert" type="button" key={`${keyOf(mission)}:${item.id}`} onClick={() => onChoose(mission)}><strong>Validation humaine : {item.title}</strong><small>{titleOf(mission)}</small></button>)}
          {issues.map(({ mission, issue }, index) => <button className="mc-alert" type="button" key={`${keyOf(mission)}:${issue.kind}:${issue.taskId ?? issue.deliverableId ?? index}`} onClick={() => onChoose(mission)}><strong>{issue.message}</strong><small>{titleOf(mission)} · {issue.recommendation}</small></button>)}
          {detailsReady && !attentionKeys.size && <p>Aucune alerte détectée dans le suivi accessible.</p>}
          {!detailsReady && <p>Alertes détaillées indisponibles ou en cours de chargement.</p>}
        </>}
      </section>
      <section className="mc-panel"><span className="mc-kicker">JOURNAL ACCESSIBLE</span><h3>Activité globale</h3>
        {loading ? <p>Chargement…</p> : error ? <p>Activité indisponible.</p> : activity.length ? activity.map((event, index) =>
          <button className="mc-alert" type="button" key={`${keyOf(event.mission)}:${event.text}:${event.date}:${index}`} onClick={() => onChoose(event.mission)}>
            <strong>{event.text}</strong><small>{titleOf(event.mission)} · {dateLabel(event.date)}</small></button>) : <p>Aucune activité accessible.</p>}
        <p className="mc-note">Créations et exécutions terminées accessibles uniquement ; le journal complet des événements n’est pas disponible ici.</p>
      </section>
    </div>
  </div>;
}
