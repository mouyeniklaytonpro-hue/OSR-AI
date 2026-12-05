"use client";

import { useState } from "react";
import { missionIsFinished, missionLabels } from "@/lib/mission-interface";
import { agentVisualConfig, type VisualAgentId } from "@/lib/agent-visual-config";
import type { MissionSupervision } from "@/lib/mission-supervision";
import SphereAvatar from "./SphereAvatar";
import { type Mission, type MissionSnapshot, useMissionOverview } from "./useMissionOverview";
import "./missions-home.css";

type Filter = "in_progress" | "todo" | "finished";

export function taskProgress(tasks: MissionSupervision["tasks"]): number | null {
  if (!tasks.length) return null;
  return Math.floor(tasks.filter((task) => task.status === "succeeded").length / tasks.length * 100);
}

const keyOf = (mission: Mission) => `${mission.workspaceId}:${mission.id}`;
export const isVisualAgentId = (id: string): id is VisualAgentId => Object.hasOwn(agentVisualConfig, id);

export function alerts(mission: Mission, snapshot?: MissionSnapshot) {
  const tasks = snapshot?.supervision.tasks ?? [];
  const issues = snapshot?.supervision.issues ?? [];
  return {
    validation: mission.lifecycle === "in_review" || mission.status === "awaiting_approval" || snapshot?.supervision.deliverables.some((item) => item.status === "submitted") ||
      issues.some((issue) => issue.kind === "validation-pending"),
    error: mission.lifecycle === "blocked" || mission.status === "failed" || tasks.some((task) => task.status === "failed" || task.status === "blocked") ||
      issues.some((issue) => !["contribution-pending", "validation-pending"].includes(issue.kind)),
  };
}

function AgentSpheres({ snapshot }: { snapshot?: MissionSnapshot }) {
  if (!snapshot) return <span>Suivi indisponible</span>;
  const agents = new Map<string, { name: string; id: VisualAgentId | null }>();
  for (const task of snapshot.supervision.tasks) {
    if (!task.agent) continue;
    const id = task.agent.profileKey;
    agents.set(task.agent.id ?? id, { id: isVisualAgentId(id) ? id : null, name: task.agent.name });
  }
  if (!agents.size) return <span>Aucun agent attribué</span>;
  return <div className="missions-home-agents">{Array.from(agents.entries()).map(([key, agent]) =>
    <span key={key} className="missions-home-agent">
      {agent.id && <SphereAvatar agentId={agent.id} size="sm" glow />}
      <span>{agent.name}</span>
    </span>)}</div>;
}

export function Progress({ snapshot, detailLoading, showUnavailable = false }: {
  snapshot?: MissionSnapshot; detailLoading: boolean; showUnavailable?: boolean;
}) {
  const percentage = snapshot ? taskProgress(snapshot.supervision.tasks) : null;
  if (percentage === null && !showUnavailable) return <span>{detailLoading && !snapshot ? "Chargement du suivi…" : "Progression indisponible"}</span>;
  return <span className="missions-home-progress">
    <svg viewBox="0 0 120 120" aria-hidden="true">
      <defs><linearGradient id="missions-progress-gold" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#ffc757" /><stop offset="55%" stopColor="#e99609" /><stop offset="100%" stopColor="#c97b00" />
      </linearGradient></defs>
      <circle cx="60" cy="60" r="52" pathLength="100" />
      {percentage !== null && <circle cx="60" cy="60" r="52" pathLength="100" strokeDasharray={`${percentage} 100`} />}
    </svg>
    <span><SphereAvatar agentId="jarvis" size="sm" glow /><strong>{percentage === null ? "Indisponible" : `${percentage} %`}</strong></span>
  </span>;
}

export function dateLabel(mission: Mission) {
  if (!mission.dueAt) return "Échéance non renseignée";
  const date = new Date(mission.dueAt);
  return Number.isNaN(date.getTime()) ? "Échéance indisponible" : `Échéance : ${date.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}`;
}

export function readyForReview(mission: Mission, snapshot?: MissionSnapshot) {
  const tasks = snapshot?.supervision.tasks;
  return !missionIsFinished(mission.lifecycle) && Boolean(tasks?.length) &&
    tasks?.every((task) => task.status === "succeeded") === true;
}

export default function MissionsHome({ overview, preview, canManage, operationError, onOpenControl, onChoose, onAlert, onCreate }: {
  overview: ReturnType<typeof useMissionOverview>;
  preview: boolean;
  canManage: boolean;
  operationError: string;
  onOpenControl: () => void;
  onChoose: (mission: Mission) => void;
  onAlert: (mission: Mission) => void;
  onCreate: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("in_progress");
  const { missions, snapshots, loading, detailLoading, error, detailError } = overview;
  const byKey = new Map(snapshots.map((snapshot) => [keyOf(snapshot.mission), snapshot]));
  const filtered = missions.filter((mission) => filter === "finished" ? missionIsFinished(mission.lifecycle) :
    filter === "in_progress" ? mission.lifecycle === "in_progress" :
      !missionIsFinished(mission.lifecycle) && mission.lifecycle !== "in_progress");
  const [featured, ...others] = filtered;
  const flagged = missions.filter((mission) => {
    const status = alerts(mission, byKey.get(keyOf(mission)));
    return status.validation || status.error;
  });
  function badges(mission: Mission) {
    const status = alerts(mission, byKey.get(keyOf(mission)));
    return <span className="missions-home-badges">
      {status.validation && <button type="button" onClick={() => onAlert(mission)}>Validation requise · Mission Control</button>}
      {status.error && <button type="button" onClick={() => onAlert(mission)}>Erreur ou attention · Mission Control</button>}
    </span>;
  }
  return <section className="missions-home" aria-label="Missions">
    <header className="missions-home-heading">
      <div><h1>Missions</h1><p>Pilotez vos missions avec vos agents IA.</p></div>
      <div className="missions-home-filters" aria-label="Filtrer les missions">
        {([["in_progress", "En cours"], ["todo", "À traiter"], ["finished", "Terminées"]] as const).map(([value, label]) =>
          <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}
      </div>
      {canManage && <button type="button" className="missions-home-create" onClick={onCreate}>+ Nouvelle mission</button>}
    </header>
    <button type="button" className="missions-home-control" onClick={onOpenControl}>Ouvrir Mission Control →</button>
    <p>Les validations de livrables sont consultables dans Mission Control. Les autres approbations ne sont pas toutes disponibles ici.</p>
    {preview && <p role="note">Prévisualisation locale · données fictives en lecture seule.</p>}
    {operationError && <p className="missions-home-error" role="alert">Erreur : {operationError} <button type="button" onClick={onOpenControl}>Ouvrir Mission Control</button></p>}
    {error && <p className="missions-home-error" role="alert">Erreur : {error} <button type="button" onClick={onOpenControl}>Ouvrir Mission Control</button></p>}
    {detailError && <p className="missions-home-error" role="alert">Erreur de suivi : {detailError} <button type="button" onClick={onOpenControl}>Ouvrir Mission Control</button></p>}
    {!loading && !error && flagged.length > 0 && <section className="missions-home-alerts" aria-label="Missions nécessitant une attention">
      <h2>À vérifier</h2>
      {flagged.map((mission) => <div key={keyOf(mission)}><strong>{mission.objective || mission.request}</strong>{badges(mission)}</div>)}
    </section>}
    {loading ? <p role="status">Chargement des missions…</p> : error ? null : !missions.length ?
      <p className="missions-home-empty">Aucune mission accessible. {canManage ? "Créez une mission pour commencer." : "Les missions partagées apparaîtront ici."}</p> :
      !featured ? <p className="missions-home-empty">Aucune mission dans cette catégorie.</p> : <>
        <article className="missions-home-featured">
          <div className="missions-home-gauge"><Progress snapshot={byKey.get(keyOf(featured))} detailLoading={detailLoading} /></div>
          <div className="missions-home-featured-info">
            <h2>{featured.objective || featured.request}</h2>
            <p>{dateLabel(featured)} · {missionLabels[featured.lifecycle]}</p>
            {detailLoading && !byKey.has(keyOf(featured)) ? <p>Chargement des agents…</p> : <AgentSpheres snapshot={byKey.get(keyOf(featured))} />}
            {readyForReview(featured, byKey.get(keyOf(featured))) && <p>Prête à valider · Toutes les tâches réussies</p>}
            {badges(featured)}
          </div>
          <button type="button" onClick={() => onChoose(featured)}>Ouvrir la mission →</button>
        </article>
        {others.length > 0 && <section className="missions-home-others"><h2>Autres missions</h2>
          {others.map((mission) => {
            const snapshot = byKey.get(keyOf(mission));
            const percentage = snapshot ? taskProgress(snapshot.supervision.tasks) : null;
            return <article className="missions-home-row" key={keyOf(mission)}>
              <button type="button" onClick={() => onChoose(mission)}>{mission.objective || mission.request}</button>
              {detailLoading && !snapshot ? <span>Chargement des agents…</span> : <AgentSpheres snapshot={snapshot} />}
              <span>{percentage === null ? "Progression indisponible" : `${percentage} %`}
                {readyForReview(mission, snapshot) && <small className="missions-home-ready">Prête à valider · Toutes les tâches réussies</small>}</span>
              <span>{dateLabel(mission)}</span>{badges(mission)}
            </article>;
          })}
        </section>}
      </>}
    <p className="missions-home-note">Progression : tâches réussies divisées par toutes les tâches, arrondie à l’entier inférieur. Les tâches en attente, en cours, échouées, bloquées et annulées restent au total sans être comptées comme réussies.</p>
  </section>;
}
