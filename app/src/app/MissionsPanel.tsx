"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AGENT_IDS, AGENT_PROFILES, type AgentId } from "@/lib/agents";
import { missionLabels, missionRequest, taskLabels } from "@/lib/mission-interface";
import type { MissionLifecycle } from "@/lib/mission-lifecycle";
import type { MissionSupervision } from "@/lib/mission-supervision";
import DeliverablesPanel from "./DeliverablesPanel";
import { missionUrl, useMissionOverview, type Mission, type Workspace } from "./useMissionOverview";
import MissionControl from "./MissionControl";
import MissionsHome from "./MissionsHome";
import MissionRoom from "./MissionRoom";

type Supervision = Omit<MissionSupervision, "mission">;
type Capability = {
  beneficiaryAgentId: string; permission: string; revokedAt: string | null;
};
type Permissions = { capabilities: Capability[] };

const requiredPermissions = [
  ["read_mission", "Lire la mission"],
  ["execute_task", "Exécuter la tâche"],
  ["prepare_contribution", "Préparer une contribution"],
] as const;

const actions: Partial<Record<MissionLifecycle, readonly MissionLifecycle[]>> = {
  draft: ["assigned", "archived"],
  assigned: ["in_progress", "waiting", "blocked", "archived"],
  in_progress: ["waiting", "blocked", "in_review"],
  waiting: ["in_progress", "blocked", "archived"],
  blocked: ["in_progress", "waiting", "archived"],
  in_review: ["in_progress", "completed"],
  completed: ["in_progress", "delivered"],
  delivered: ["archived"],
};

function dateLabel(date: string | null) {
  return date ? new Date(date).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }) : "Non définie";
}

export function MissionList({ missions, workspaces, selectedId, onSelect }: {
  missions: Mission[]; workspaces: Workspace[]; selectedId: string | null;
  onSelect: (mission: Mission) => void;
}) {
  if (!missions.length) return <p>Aucune mission accessible dans ces espaces.</p>;
  return <div className="osr-mission-list">{missions.map((mission) => (
    <button type="button" className="osr-mission-item" key={`${mission.workspaceId}:${mission.id}`}
      aria-pressed={selectedId === mission.id} onClick={() => onSelect(mission)}>
      <span className="osr-mission-item-top">
        <strong>{mission.objective || mission.request}</strong>
        <span className="osr-mission-badge">{missionLabels[mission.lifecycle]}</span>
      </span>
      <span>{workspaces.find((item) => item.id === mission.workspaceId)?.name ?? "Espace"} · Créée {dateLabel(mission.createdAt)}</span>
      <span>Échéance : {dateLabel(mission.dueAt)}</span>
    </button>
  ))}</div>;
}

export default function MissionsPanel({ workspaces, canManage, onSelectAgent, onOpenJarvis, preview = false }: {
  workspaces: Workspace[]; canManage: boolean; onSelectAgent?: (agentId: AgentId) => void; onOpenJarvis: () => void; preview?: boolean;
}) {
  const [selected, setSelected] = useState<Mission | null>(null);
  const [workspaceId, setWorkspaceId] = useState(workspaces[0]?.id ?? "");
  const [request, setRequest] = useState("");
  const [objective, setObjective] = useState("");
  const [description, setDescription] = useState("");
  const [agentId, setAgentId] = useState<AgentId>("marketing-seo");
  const [dependsOnTaskIds, setDependsOnTaskIds] = useState<string[]>([]);
  const [data, setData] = useState<{ supervision: Supervision; permissions: Permissions | null } | null>(null);
  const [creationOpen, setCreationOpen] = useState(false);
  const [controlOpen, setControlOpen] = useState(false);
  const [roomOpen, setRoomOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const overview = useMissionOverview(workspaces, revision);
  const { missions, loading } = overview;

  useEffect(() => {
    if (!controlOpen || !selected) return;
    const detail = document.getElementById("mission-detail");
    detail?.focus({ preventScroll: true });
    detail?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [controlOpen, selected]);

  useEffect(() => {
    if (!controlOpen || !selected) return;
    const controller = new AbortController();
    async function load() {
      setDetailLoading(true);
      setData(null);
      try {
        const scope = selected!;
        const [supervision, permissions] = await Promise.all([
          missionRequest<Supervision>(missionUrl(scope.workspaceId, scope.id, "supervision"), { signal: controller.signal }),
          canManage ? missionRequest<Permissions>(missionUrl(scope.workspaceId, scope.id, "agent_permissions"), { signal: controller.signal }) : Promise.resolve(null),
        ]);
        if (!controller.signal.aborted) setData({ supervision, permissions });
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Impossible de charger la mission.");
      } finally {
        if (!controller.signal.aborted) setDetailLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [controlOpen, selected, canManage, revision]);

  async function post(body: Record<string, unknown>, success: string, execution = false) {
    setPending(true);
    setError("");
    setNotice("");
    try {
      const result = await missionRequest<{ id?: string; status?: keyof typeof taskLabels }>("/api/missions", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      setNotice(execution && result.status ? `Exécution : ${taskLabels[result.status]}.` : success);
      setRevision((value) => value + 1);
      return result;
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "La demande a échoué.";
      setError(execution ? `${message} Vérifiez le suivi avant toute nouvelle tentative ; le résultat peut être incertain.` : message);
      if (execution) setRevision((value) => value + 1);
      return null;
    } finally {
      setPending(false);
    }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = await post({ action: "create", workspaceId, request, objective }, "Mission créée en brouillon.");
    if (result?.id) {
      setData(null);
      setDetailLoading(true);
      setSelected({ id: result.id, workspaceId, request, objective, lifecycle: "draft", priority: "normal", createdAt: new Date().toISOString(), dueAt: null });
      setRequest("");
      setObjective("");
      setCreationOpen(false);
    }
  }

  async function addTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const result = await post({ action: "add_task", workspaceId: selected.workspaceId, missionId: selected.id, description, agentId, dependsOnTaskIds }, "Tâche attribuée.");
    if (result) {
      setDescription("");
      setDependsOnTaskIds([]);
    }
  }

  function choose(mission: Mission) {
    setError("");
    setNotice("");
    setDependsOnTaskIds([]);
    setData(null);
    setDetailLoading(true);
    setSelected(mission);
    if (controlOpen) {
      const detail = document.getElementById("mission-detail");
      detail?.focus({ preventScroll: true });
      detail?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      setRoomOpen(true);
    }
  }

  const current = selected ? missions.find((mission) => mission.id === selected.id && mission.workspaceId === selected.workspaceId) ?? selected : null;
  const scope = current ? { workspaceId: current.workspaceId, missionId: current.id } : null;
  const editable = current && current.lifecycle !== "archived" && current.lifecycle !== "delivered";
  if (!controlOpen && roomOpen && current) return <MissionRoom key={`${current.workspaceId}:${current.id}`} mission={current}
    snapshot={overview.snapshots.find((item) => item.mission.id === current.id && item.mission.workspaceId === current.workspaceId)}
    loading={overview.loading || overview.detailLoading} error={overview.error || overview.detailError || error}
    preview={preview} onBack={() => setRoomOpen(false)} onOpenControl={() => setControlOpen(true)} onOpenJarvis={onOpenJarvis} />;
  if (!controlOpen) return <MissionsHome overview={overview} preview={preview} canManage={canManage} operationError={error}
    onOpenControl={() => setControlOpen(true)} onChoose={choose}
    onAlert={(mission) => { choose(mission); setRoomOpen(false); setControlOpen(true); }}
    onCreate={() => { setCreationOpen(true); setControlOpen(true); }} />;

  return <section className="osr-missions">
    <button type="button" className="missions-home-back" onClick={() => { setControlOpen(false); setRoomOpen(false); }}>← Retour aux missions</button>
    <div className="osr-missions-heading">
      <div><span className="osr-command-eyebrow">PILOTAGE DE L’ACTIVITÉ</span><h2>Mission Control</h2>
        <p>Centre de commandement et de supervision des opérations OSR-AI.</p></div>
      <div className="osr-mission-heading-actions">
        <button type="button" disabled={pending || loading} onClick={() => { setError(""); setRevision((value) => value + 1); }}>Actualiser</button>
        {canManage && <button className="osr-mission-primary" type="button" aria-expanded={creationOpen}
          aria-controls="mission-create" onClick={() => setCreationOpen((open) => !open)}>+ Nouvelle mission</button>}
      </div>
    </div>
    {error && <p className="osr-mission-error" role="alert">{error}</p>}
    {overview.error && <p className="osr-mission-error" role="alert">{overview.error}</p>}
    {notice && <p className="osr-mission-notice" role="status">{notice}</p>}
    {canManage && creationOpen && <form id="mission-create" className="osr-mission-card osr-mission-form osr-mission-create" onSubmit={(event) => void create(event)}>
      <h3>Créer une mission</h3>
      {!workspaces.length && <p className="osr-mission-error">Aucun espace de travail accessible. Créez ou sélectionnez un espace avant de poursuivre.</p>}
      <label>Espace<select value={workspaceId} onChange={(event) => setWorkspaceId(event.target.value)} required>
        {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
      </select></label>
      <label>Demande<textarea value={request} onChange={(event) => setRequest(event.target.value)} required maxLength={4000} /></label>
      <label>Objectif<textarea value={objective} onChange={(event) => setObjective(event.target.value)} required maxLength={4000} /></label>
      <button type="submit" disabled={pending || !workspaceId}>Créer le brouillon</button>
    </form>}
    <MissionControl overview={overview} workspaces={workspaces} onChoose={choose}
      onSelectAgent={onSelectAgent} preview={preview} />
    <div className="osr-mission-detail-layout">
      <section id="mission-detail" tabIndex={-1} className="osr-mission-card" aria-label="Détail de mission">
        {!current ? <p>Sélectionnez une mission pour consulter son suivi.</p> : <>
          <span className="osr-mission-badge">{missionLabels[current.lifecycle]}</span>
          <h3>{current.objective || current.request}</h3>
          <p>{current.request}</p>
          <p>Créée : {dateLabel(current.createdAt)} · Échéance : {dateLabel(current.dueAt)}</p>
          {canManage && scope && <div className="osr-mission-actions">
            {(actions[current.lifecycle] ?? []).map((status) => <button key={status} type="button" disabled={pending}
              onClick={() => {
                if (status === "in_progress" && !window.confirm("Un worker déjà actif pourrait traiter les tâches autorisées. Passer cette mission en cours ?")) return;
                void post({ ...scope, action: "transition", status }, `Transition demandée : ${missionLabels[status]}.`);
              }}>{status === "in_progress" ? "Passer en cours" : `Passer : ${missionLabels[status]}`}</button>)}
          </div>}
          <p className="osr-mission-note">Passer une mission en cours ne démarre pas le worker. Un worker déjà actif peut traiter les tâches autorisées. Jarvis ne peut pas être lancé depuis cet écran.</p>
          <DeliverablesPanel key={`${current.workspaceId}:${current.id}`} workspaceId={current.workspaceId}
            missionId={current.id} lifecycle={current.lifecycle} canManage={canManage}
            onChange={() => setRevision((value) => value + 1)} />
          {detailLoading && <p role="status">Chargement du suivi…</p>}
          {data && <>
            <h4>Sous-tâches et exécutions</h4>
            {!data.supervision.tasks.length && <p>Aucune tâche attribuée.</p>}
            {data.supervision.tasks.length > 0 && <div className="osr-mission-progress">
              <label htmlFor="mission-task-progress">
                Tâches terminées : {data.supervision.tasks.filter((task) => task.status === "succeeded").length} / {data.supervision.tasks.length}
              </label>
              <progress id="mission-task-progress"
                value={data.supervision.tasks.filter((task) => task.status === "succeeded").length}
                max={data.supervision.tasks.length} />
              <span>Les tâches échouées, bloquées ou annulées ne sont pas comptées comme terminées.</span>
            </div>}
            {data.supervision.tasks.map((task) => {
              const assignedId = task.agent?.id;
              const executable = task.agent?.profileKey !== "jarvis" && task.status === "pending" &&
                data.supervision.readyTaskIds.includes(task.id);
              return <article className="osr-mission-task" key={task.id}>
                <strong>{task.description}</strong>
                <p>{taskLabels[task.status]} · {task.agent?.name ?? "Agent non attribué"}{!task.agentAvailable ? " · Agent indisponible" : ""}</p>
                <p>Échéance : {dateLabel(task.dueAt)}</p>
                {task.blockedReason && <p className="osr-mission-error">Blocage : {task.blockedReason}</p>}
                {task.dependencies.length > 0 && <ul>{task.dependencies.map((dependency) =>
                  <li key={dependency.taskId}>Dépend de « {dependency.description} » : {taskLabels[dependency.status]}</li>)}</ul>}
                {task.runs.map((run) => <p key={run.id}>Exécution {run.attempt} : {taskLabels[run.status]}{run.resultAvailable && run.status === "succeeded" ? " · Résultat enregistré" : ""}</p>)}
                {canManage && scope && assignedId && task.agent?.profileKey !== "jarvis" && editable && <div className="osr-mission-permissions">
                  <span>Permissions explicites pour cet agent dans cette mission :</span>
                  {requiredPermissions.map(([permission, label]) => {
                    const granted = data.permissions?.capabilities.some((item) =>
                      item.beneficiaryAgentId === assignedId && item.permission === permission && item.revokedAt === null);
                    return <button key={permission} type="button" disabled={pending || granted}
                      onClick={() => void post({ ...scope, action: "grant_agent_capability", beneficiaryAgentId: assignedId, permission }, `Permission accordée : ${label}.`)}>
                      {granted ? `✓ ${label}` : `Accorder : ${label}`}
                    </button>;
                  })}
                </div>}
                {canManage && scope && executable && <button type="button" disabled={pending}
                  onClick={() => {
                    if (!window.confirm("Exécuter cette tâche avec le fournisseur IA ?")) return;
                    void post({ ...scope, action: "execute_task", taskId: task.id, idempotencyKey: crypto.randomUUID() },
                      "Exécution enregistrée. Actualisez le suivi pour consulter son état.", true);
                  }}>Exécuter cette tâche</button>}
              </article>;
            })}
            {data.supervision.issues.length > 0 && <div className="osr-mission-issues"><h4>Points de suivi</h4>
              <ul>{data.supervision.issues.map((issue, index) => <li key={`${issue.kind}:${issue.taskId ?? issue.deliverableId ?? index}`}>
                {issue.message} {issue.recommendation}
              </li>)}</ul>
            </div>}
            {canManage && editable && <form className="osr-mission-form" onSubmit={(event) => void addTask(event)}>
              <h4>Attribuer une tâche</h4>
              <label>Description<textarea value={description} onChange={(event) => setDescription(event.target.value)} required maxLength={4000} /></label>
              <label>Agent<select value={agentId} onChange={(event) => {
                const next = AGENT_IDS.find((id) => id === event.target.value);
                if (next) setAgentId(next);
              }}>{AGENT_IDS.map((id) => <option key={id} value={id}>{AGENT_PROFILES[id].firstName} · {AGENT_PROFILES[id].role}</option>)}</select></label>
              {data.supervision.tasks.length > 0 && <fieldset><legend>Dépendances facultatives</legend>
                {data.supervision.tasks.map((task) => <label key={task.id} className="osr-mission-checkbox"><input type="checkbox"
                  checked={dependsOnTaskIds.includes(task.id)}
                  onChange={(event) => setDependsOnTaskIds((previous) => event.target.checked
                    ? [...previous, task.id] : previous.filter((id) => id !== task.id))} />{task.description}</label>)}
              </fieldset>}
              <button type="submit" disabled={pending}>Attribuer la tâche</button>
            </form>}
          </>}
        </>}
      </section>
    </div>
  </section>;
}
