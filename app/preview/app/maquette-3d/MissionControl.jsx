"use client";

import { useState } from "react";
import MissionsPanel from "./PreviewMissionsPanel";
import { useMissionOverview } from "../../../src/app/useMissionOverview";
import { missionIsFinished, missionIsOverdue, missionLabels } from "../../../src/lib/mission-interface";
import { previewProfiles as AGENT_PROFILES, previewPresentation } from "./preview-identities";
import MissionRoom from "./MissionRoom";

const tabs = [
  ["overview", "Vue d’ensemble"],
  ["missions", "Missions"],
  ["priorities", "Priorités"],
  ["resources", "Ressources"],
];

export function ControlDashboard({ workspaces, tab }) {
  const { missions, snapshots, loading, detailLoading, error, detailError, observedAt } = useMissionOverview(workspaces);
  const active = missions.filter((mission) => !missionIsFinished(mission.lifecycle) && mission.lifecycle !== "draft");
  const priorities = active.filter((mission) => mission.priority === "high" || mission.priority === "urgent");
  const activeSnapshots = snapshots.filter(({ mission }) => active.some((item) => item.id === mission.id));
  const tasks = activeSnapshots.flatMap(({ supervision }) => supervision.tasks);
  const agents = [...new Set(tasks.flatMap((task) => task.agent ? [task.agent.profileKey] : []))];
  const departments = [...new Set(agents.flatMap((id) => AGENT_PROFILES[id]?.department ? [AGENT_PROFILES[id].department] : []))];
  const issues = activeSnapshots.flatMap(({ supervision }) => supervision.issues);
  const pendingValidations = snapshots.flatMap(({ supervision }) => supervision.deliverables.filter((item) => item.status === "submitted"));
  const detailsReady = !loading && !error && !detailLoading && !detailError;
  const departmentsReady = detailsReady && agents.every((id) => AGENT_PROFILES[id]?.department);

  if (tab === "missions") return <section className="mc-business">
    <p className="mc-notice">Démonstration fictive · lecture seule. Les permissions existantes restent appliquées.</p>
    <MissionsPanel workspaces={workspaces} />
  </section>;

  return <>
    {(error || detailError) && <p className="mc-notice" role="alert">{error || detailError}</p>}
    {tab === "resources" ? <section className="mc-card mc-resource">
      <span className="mc-kicker">RESSOURCES MOBILISÉES</span><h2>Agents et départements</h2>
      <p>Agents associés aux tâches des missions actives de la démonstration.</p>
      {!detailsReady ? <p>Suivi des ressources indisponible ou en cours de chargement.</p> : agents.length ?
        <ul>{agents.map((id) => <li key={id}>{previewPresentation[id]?.firstName || AGENT_PROFILES[id]?.name || id} · {AGENT_PROFILES[id]?.department || "Département indisponible"}</li>)}</ul> :
        <p>Aucun agent associé aux missions actives.</p>}
    </section> : <>
      {tab === "overview" && <div className="mc-main-grid">
        <section className="mc-card mc-stage" aria-label="Salle de commandement">
          <div className="mc-stage-heading"><div><span className="mc-kicker">CENTRE DE COMMANDEMENT</span><h2>Salle de supervision</h2></div>
            <span className="mc-live"><i /> DÉMONSTRATION</span></div>
          <MissionRoom />
          <p>Illustration conceptuelle · écrans décoratifs, sans données en direct</p>
        </section>
        <aside className="mc-card mc-supervision">
          <div className="mc-card-heading"><span className="mc-icon">◎</span><div><span className="mc-kicker">CENTRE DE SUIVI</span><h2>Situation globale</h2></div></div>
          <p>Données fictives de prévisualisation</p>
          <div className="mc-metrics">
            <div><span>Missions actives</span><strong>{loading || error ? "—" : active.length}</strong></div>
            <div><span>Missions terminées</span><strong>{loading || error ? "—" : missions.filter((mission) => missionIsFinished(mission.lifecycle)).length}</strong></div>
            <div><span>Missions en retard</span><strong>{loading || error || observedAt == null ? "—" : missions.filter((mission) => missionIsOverdue(mission, observedAt)).length}</strong></div>
            <div><span>Missions bloquées</span><strong>{loading || error ? "—" : missions.filter((mission) => mission.lifecycle === "blocked").length}</strong></div>
            <div><span>Agents mobilisés</span><strong>{detailsReady ? agents.length : "—"}</strong></div>
            <div><span>Départements concernés</span><strong>{departmentsReady ? departments.length : "—"}</strong></div>
            <div><span>Livrables en attente de validation</span><strong>{detailsReady ? pendingValidations.length : "—"}</strong></div>
          </div>
          <p>Agents et départements associés aux tâches des missions actives.</p>
          <div className="mc-section"><h3>Avancement des missions</h3>
            {detailsReady && tasks.length ? <><div className="mc-progress"><span style={{ width: `${tasks.filter((task) => task.status === "succeeded").length / tasks.length * 100}%` }} /></div>
              <p>{tasks.filter((task) => task.status === "succeeded").length} / {tasks.length} tâches terminées</p></> :
              <p>{detailsReady ? "Aucune tâche à mesurer." : "Suivi indisponible ou en cours de chargement."}</p>}
          </div>
          <div className="mc-section"><h3>Alertes et actions nécessaires</h3>
            {!detailsReady ? <p>Suivi indisponible ou en cours de chargement.</p> : issues.length ?
              <ul>{issues.map((issue, index) => <li key={`${issue.kind}-${index}`}>{issue.message}</li>)}</ul> :
              <p>Aucune alerte dans les données de démonstration.</p>}
          </div>
          <div className="mc-approval"><span aria-hidden="true">◇</span><div><strong>Validation humaine</strong>
            <p>Les actions externes sensibles nécessitent les autorisations et validations applicables.</p></div></div>
          <div className="mc-section"><h3>Activité récente</h3><p>Historique non disponible dans cette prévisualisation.</p></div>
        </aside>
      </div>}
      <div className="mc-bottom-grid">
        <section className="mc-card mc-bottom"><div className="mc-card-heading"><span className="mc-icon">◈</span>
          <div><span className="mc-kicker">À SUIVRE</span><h2>Missions prioritaires</h2></div></div>
          {loading ? <p>Chargement des missions…</p> : error ? <p>Missions indisponibles.</p> : priorities.length ?
            priorities.map((mission) => {
              const snapshot = snapshots.find((item) => item.mission.id === mission.id);
              const missionTasks = snapshot?.supervision.tasks || [];
              const completed = missionTasks.filter((task) => task.status === "succeeded").length;
              return <article className="mc-priority" key={mission.id}><strong>{mission.request}</strong>
                <span>{missionLabels[mission.lifecycle]} · {mission.priority === "urgent" ? "Urgente" : "Haute"}</span>
                {snapshot && missionTasks.length > 0 ? <><div className="mc-progress"><span style={{ width: `${completed / missionTasks.length * 100}%` }} /></div>
                  <small>{completed} / {missionTasks.length} tâches terminées</small></> : <small>Avancement indisponible</small>}</article>;
            }) : <p>Aucune mission de priorité haute ou urgente dans la démonstration.</p>}
        </section>
        <section className="mc-card mc-bottom"><div className="mc-card-heading"><span className="mc-icon">▥</span>
          <div><span className="mc-kicker">TENDANCES</span><h2>Performance sur 30 jours</h2></div></div>
          <div className="hybrid-demo-label">COURBE DÉCORATIVE · EXEMPLE FICTIF SANS VALEURS</div>
          <div className="hybrid-chart" role="img" aria-label="Courbe décorative fictive sans valeurs de performance"><svg viewBox="0 0 600 150" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 120 C70 110 75 82 140 95 S220 72 270 78 S350 36 400 55 S505 25 600 30" />
          </svg></div><p>Données historiques non disponibles.</p>
        </section>
      </div>
    </>}
  </>;
}

export default function MissionControl({ SessionData }) {
  const [tab, setTab] = useState("overview");
  return <div className="mc-layout">
    <div className="mc-content">
      <div className="mc-page-heading"><div><span className="mc-kicker">OSR-AI / SUPERVISION</span>
        <h1>Mission Control</h1><p>Coordination par Jarvis · supervision et validation humaine</p></div>
        <span className="mc-demo-badge">DONNÉES FICTIVES · LECTURE SEULE</span></div>
      <div className="mc-tabs" role="group" aria-label="Vues Mission Control">{tabs.map(([id, label]) =>
        <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}</div>
      <SessionData>{({ workspaces, role }) => <ControlDashboard workspaces={workspaces} role={role} tab={tab} />}</SessionData>
    </div>
  </div>;
}
