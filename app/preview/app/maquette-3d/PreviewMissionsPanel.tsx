"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { AGENT_IDS } from "../../../src/lib/agents";
import { missionIsFinished, missionIsOverdue, missionLabels, missionRequest, taskLabels } from "../../../src/lib/mission-interface";
import type { MissionSupervision } from "../../../src/lib/mission-supervision";
import DeliverablesPanel from "../../../src/app/DeliverablesPanel";
import { MissionList } from "../../../src/app/MissionsPanel";
import SpatialScene from "../../../src/app/SpatialScene";
import { missionUrl, useMissionOverview, type Mission, type MissionSnapshot, type Workspace } from "../../../src/app/useMissionOverview";
import { previewPresentation } from "./preview-identities";

function dateLabel(date: string | null) {
  return date ? new Date(date).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }) : "Non définie";
}

export function PreviewMissionTeam({ snapshots, detailLoading, error }: {
  snapshots: MissionSnapshot[]; detailLoading: boolean; error: string;
}) {
  return <div className="osr-mission-team">{AGENT_IDS.map((id) => {
    const tasks = snapshots.flatMap(({ supervision }) => supervision.tasks.filter((task) => task.agent?.profileKey === id));
    const agent = previewPresentation[id];
    return <div className="osr-mission-agent" key={id}><Image src={agent.portrait} alt="" width={38} height={38} />
      <span><strong>{agent.firstName}</strong><small>{agent.name}</small></span>
      <small>{detailLoading ? "Chargement…" : error ? "Suivi incomplet" : `${tasks.filter((task) => task.status === "running").length} en cours · ${tasks.filter((task) => task.status === "pending").length} en attente`}</small>
    </div>;
  })}</div>;
}

export function PreviewMissionTask({ task }: { task: MissionSupervision["tasks"][number] }) {
  const agentId = AGENT_IDS.find((id) => id === task.agent?.profileKey);
  return <article className="osr-mission-task"><strong>{task.description}</strong>
    <p>{taskLabels[task.status]} · {agentId ? previewPresentation[agentId].firstName : task.agent?.name ?? "Agent non attribué"}{!task.agentAvailable ? " · Agent indisponible" : ""}</p>
    <p>Échéance : {dateLabel(task.dueAt)}</p>
    {task.blockedReason && <p className="osr-mission-error">Blocage : {task.blockedReason}</p>}
    {task.dependencies.length > 0 && <ul>{task.dependencies.map((dependency) => <li key={dependency.taskId}>
      Dépend de « {dependency.description} » : {taskLabels[dependency.status]}</li>)}</ul>}
    {task.runs.map((run) => <p key={run.id}>Exécution {run.attempt} : {taskLabels[run.status]}{run.resultAvailable && run.status === "succeeded" ? " · Résultat enregistré" : ""}</p>)}
  </article>;
}

export default function PreviewMissionsPanel({ workspaces }: { workspaces: Workspace[] }) {
  const [selected, setSelected] = useState<Mission | null>(null);
  const [revision, setRevision] = useState(0);
  const [detailState, setDetailState] = useState<{
    workspaceId: string; missionId: string; revision: number; data: MissionSupervision | null; error: string;
  } | null>(null);
  const overview = useMissionOverview(workspaces, revision);
  const { missions, loading } = overview;
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    const scope = selected;
    void missionRequest<MissionSupervision>(missionUrl(scope.workspaceId, scope.id, "supervision"), { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setDetailState({ workspaceId: scope.workspaceId, missionId: scope.id, revision, data, error: "" }); })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setDetailState({ workspaceId: scope.workspaceId, missionId: scope.id, revision, data: null, error: failure instanceof Error ? failure.message : "Impossible de charger la mission." }); });
    return () => controller.abort();
  }, [selected, revision]);

  function choose(mission: Mission) {
    setSelected(mission);
    const target = document.getElementById("mission-detail");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  const current = selected ? missions.find((mission) => mission.id === selected.id && mission.workspaceId === selected.workspaceId) ?? selected : null;
  const currentDetail = current && detailState?.workspaceId === current.workspaceId && detailState.missionId === current.id && detailState.revision === revision ? detailState : null;
  const detail = currentDetail?.data;
  const detailError = currentDetail?.error;
  const detailLoading = Boolean(current && !currentDetail);
  const finished = (mission: Mission) => missionIsFinished(mission.lifecycle);
  const overdue = (mission: Mission) => overview.observedAt !== null && missionIsOverdue(mission, overview.observedAt);
  const scheduled = missions.filter((mission) => mission.dueAt && !finished(mission))
    .sort((a, b) => Date.parse(a.dueAt ?? "") - Date.parse(b.dueAt ?? ""));
  const pendingDeliverables = overview.snapshots.flatMap(({ mission, supervision }) =>
    supervision.deliverables.filter((item) => item.status === "submitted").map((item) => ({ mission, item })));
  const issues = overview.snapshots.flatMap(({ mission, supervision }) =>
    supervision.issues.filter((issue) => ["task-failed", "task-blocked", "lease-expired", "mission-overdue", "dependency-unsatisfied"].includes(issue.kind))
      .map((issue) => ({ mission, issue })));
  return <section className="osr-missions">
    <div className="osr-missions-heading"><div><span className="osr-command-eyebrow">PILOTAGE DE L’ACTIVITÉ</span>
      <h2>Mission Control</h2><p>Une vue de direction sur les missions accessibles de votre entreprise.</p></div>
      <div className="osr-mission-heading-actions"><button type="button" disabled={loading} onClick={() => setRevision((value) => value + 1)}>Actualiser</button></div></div>
    {(overview.error || detailError) && <p className="osr-mission-error" role="alert">{overview.error || detailError}</p>}
    <div className="osr-spatial-room osr-conference-room">
      <div className="osr-conference-heading"><span className="osr-command-eyebrow">SALLE DE CONFÉRENCE</span><h3>Tableau de supervision</h3></div>
      <div className="osr-conference-visual" aria-label="Salle de commandement isométrique" style={{
        position: "relative", minHeight: 260, marginBottom: 18, overflow: "hidden", border: "1px solid rgb(198 161 91 / 38%)",
        borderRadius: 14, background: "radial-gradient(ellipse at 50% 70%, rgb(155 104 245 / 19%), transparent 48%), linear-gradient(155deg, #172541, #070d1a)",
        boxShadow: "inset 0 1px rgb(255 255 255 / 7%), 0 16px 30px rgb(0 0 0 / 24%)",
      }}>
        <div style={{ width: "min(76%, 680px)", height: 260, margin: "0 auto", transform: "scale(1.08)", transformOrigin: "center 58%" }}><SpatialScene kind="missions" symbol="◎" /></div>
        <div className="osr-conference-caption" style={{ position: "absolute", right: 16, bottom: 16, display: "grid", gap: 4, minWidth: 150,
          padding: "10px 12px", border: "1px solid rgb(198 161 91 / 48%)", borderRadius: 8, background: "rgb(8 14 28 / 92%)",
          boxShadow: "0 8px 18px rgb(0 0 0 / 28%)" }}>
          <span style={{ color: "#d3b778", fontSize: 9, letterSpacing: ".12em" }}>MISSION CONTROL</span><strong style={{ color: "#f4f0e7", fontSize: 12 }}>Validation humaine</strong>
        </div>
      </div>
      <div className="osr-mission-metrics" aria-label="Indicateurs des missions accessibles">
        {[["Actives", missions.filter((mission) => !finished(mission)).length], ["Terminées", missions.filter(finished).length],
          ["En retard", missions.filter(overdue).length], ["Bloquées", missions.filter((mission) => mission.lifecycle === "blocked").length]]
          .map(([label, count]) => <div className="osr-mission-metric" key={label}><span>{label}</span><strong>{loading || overview.error || (label === "En retard" && overview.observedAt === null) ? "—" : count}</strong></div>)}
      </div>
      <p className="osr-mission-note">Actives : tous les statuts hors terminée, livrée et archivée. Terminées : ces trois derniers statuts.</p>
      <div className="osr-mission-overview">
        <section className="osr-mission-card"><h3>Équipe IA</h3>
          <p className="osr-mission-note">Tâches attribuées dans les missions accessibles ; ne reflète pas la disponibilité des agents.</p>
          <PreviewMissionTeam snapshots={overview.snapshots} detailLoading={overview.detailLoading} error={overview.detailError || overview.error} /></section>
        <section className="osr-mission-card"><h3>Planning & échéances</h3>
          {loading ? <p>Chargement…</p> : overview.error ? <p>Planning indisponible.</p> : scheduled.length ?
            scheduled.map((mission) => <button className="osr-overview-link" key={mission.id} type="button" onClick={() => choose(mission)}>
              <strong>{mission.objective || mission.request}</strong><span>{dateLabel(mission.dueAt)}{overdue(mission) ? " · En retard" : ""}</span></button>) :
            <p>Aucune échéance renseignée pour une mission active.</p>}</section>
        <section className="osr-mission-card"><h3>Validations en attente</h3>
          {overview.detailLoading ? <p>Chargement…</p> : overview.error || overview.detailError ? <p role="alert">File indisponible ou incomplète. {overview.detailError}</p> : pendingDeliverables.length ?
            pendingDeliverables.map(({ mission, item }) => <button className="osr-overview-link" key={`${mission.id}:${item.id}`} type="button" onClick={() => choose(mission)}>
              <strong>{item.title}</strong><span>{mission.objective || mission.request}</span></button>) : <p>Aucun livrable soumis dans les missions accessibles.</p>}</section>
        <section className="osr-mission-card"><h3>Alertes & blocages</h3>
          {overview.detailLoading ? <p>Chargement…</p> : overview.error || overview.detailError ? <p role="alert">Suivi indisponible ou incomplet. {overview.detailError}</p> : issues.length ?
            issues.map(({ mission, issue }, index) => <button className="osr-overview-link" key={`${mission.id}:${issue.kind}:${issue.taskId ?? index}`} type="button" onClick={() => choose(mission)}>
              <strong>{issue.message}</strong><span>{mission.objective || mission.request} · {issue.recommendation}</span></button>) : <p>Aucun blocage détecté dans le suivi accessible.</p>}</section>
      </div>
    </div>
    <div className="osr-mission-layout">
      <section className="osr-mission-card"><h3>Missions accessibles</h3>
        {loading ? <p role="status">Chargement des missions…</p> : overview.error ? <p>Liste indisponible.</p> :
          <MissionList missions={missions} workspaces={workspaces} selectedId={current?.id ?? null} onSelect={choose} />}</section>
      <section id="mission-detail" tabIndex={-1} className="osr-mission-card" aria-label="Détail de mission">
        {!current ? <p>Sélectionnez une mission pour consulter son suivi.</p> : <>
          <span className="osr-mission-badge">{missionLabels[current.lifecycle]}</span><h3>{current.objective || current.request}</h3>
          <p>{current.request}</p><p>Créée : {dateLabel(current.createdAt)} · Échéance : {dateLabel(current.dueAt)}</p>
          <p className="osr-mission-note">Prévisualisation en lecture seule : aucune action externe ne peut être exécutée.</p>
          <DeliverablesPanel key={`${current.workspaceId}:${current.id}`} workspaceId={current.workspaceId} missionId={current.id}
            lifecycle={current.lifecycle} canManage={false} onChange={() => setRevision((value) => value + 1)} />
          {detailLoading && <p role="status">Chargement du suivi…</p>}
          {detail && <><h4>Sous-tâches et exécutions</h4>
            {!detail.tasks.length && <p>Aucune tâche attribuée.</p>}
            {detail.tasks.length > 0 && <div className="osr-mission-progress"><label htmlFor="mission-task-progress">
              Tâches terminées : {detail.tasks.filter((task) => task.status === "succeeded").length} / {detail.tasks.length}</label>
              <progress id="mission-task-progress" value={detail.tasks.filter((task) => task.status === "succeeded").length} max={detail.tasks.length} />
              <span>Les tâches échouées, bloquées ou annulées ne sont pas comptées comme terminées.</span></div>}
            {detail.tasks.map((task) => <PreviewMissionTask key={task.id} task={task} />)}
            {detail.issues.length > 0 && <div className="osr-mission-issues"><h4>Points de suivi</h4>
              <ul>{detail.issues.map((issue, index) => <li key={`${issue.kind}:${issue.taskId ?? issue.deliverableId ?? index}`}>
                {issue.message} {issue.recommendation}</li>)}</ul></div>}</>}
        </>}
      </section>
    </div>
  </section>;
}
