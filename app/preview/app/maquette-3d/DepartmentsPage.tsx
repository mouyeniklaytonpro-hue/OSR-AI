"use client";

import Image from "next/image";
import { useState } from "react";
import type { ComponentType, ReactNode } from "react";
import { AGENT_IDS, AGENT_PROFILES, type AgentId, type AgentProfile } from "../../../src/lib/agents";
import { missionIsFinished, missionIsOverdue, missionLabels } from "../../../src/lib/mission-interface";
import type { Mission, MissionSnapshot, Workspace } from "../../../src/app/useMissionOverview";
import { useMissionOverview } from "../../../src/app/useMissionOverview";
import headquarters from "../../../public/osr-ai-headquarters.webp";
import alexScene from "../../../public/departments/alex.webp";
import linaScene from "../../../public/departments/lina.webp";
import marcusScene from "../../../public/departments/marcus.webp";
import elenaScene from "../../../public/departments/elena.webp";
import yanisScene from "../../../public/departments/yanis.webp";
import { previewPresentation } from "./preview-identities";

const departmentTabs = [
  ["overview", "Vue générale"],
  ["team", "Équipe"],
  ["missions", "Missions"],
  ["resources", "Fichiers & ressources"],
  ["activity", "Activité & rapports"],
] as const;

const missionFilters = [
  ["all", "Toutes"],
  ["waiting", "En attente"],
  ["in_progress", "En cours"],
  ["completed", "Terminées"],
  ["overdue", "En retard"],
] as const;

type DepartmentId = Exclude<AgentId, "jarvis">;
type DepartmentTab = (typeof departmentTabs)[number][0];
type MissionFilter = (typeof missionFilters)[number][0];

const departmentIllustrations: Record<DepartmentId, { src: typeof alexScene; alt: string }> = {
  "marketing-seo": { src: alexScene, alt: "Alex analyse des campagnes marketing dans son bureau." },
  "content-creative": { src: linaScene, alt: "Lina conçoit des supports visuels avec sa tablette dans son studio." },
  "business-strategist": { src: marcusScene, alt: "Marcus présente une stratégie à ses collaborateurs." },
  "sales-analytics": { src: elenaScene, alt: "Elena examine des graphiques commerciaux dans son bureau." },
  "training-executive": { src: yanisScene, alt: "Yanis accompagne une équipe lors d’une séance de formation." },
};

type SessionDataProps = {
  children: (data: { workspaces: Workspace[] }) => ReactNode;
};

type DepartmentPageProps = {
  SessionData: ComponentType<SessionDataProps>;
  onAgent: (id: AgentId) => void;
  onNavigate: (page: "missions") => void;
};

type DepartmentOverview = ReturnType<typeof useMissionOverview>;

const unavailableOverview: DepartmentOverview = {
  missions: [],
  snapshots: [],
  loading: false,
  detailLoading: false,
  error: "Les missions ne sont pas connectées à cette présentation.",
  detailError: "",
  observedAt: null,
};

const departments = AGENT_IDS
  .filter((id): id is DepartmentId => id !== "jarvis")
  .map((agentId) => ({
    agentId,
    profile: AGENT_PROFILES[agentId],
    agent: previewPresentation[agentId],
  }));

export function matchesDepartmentMissionFilter(
  mission: Mission,
  filter: MissionFilter,
  now: number,
): boolean {
  switch (filter) {
    case "waiting":
      return mission.lifecycle === "draft" || mission.lifecycle === "assigned" || mission.lifecycle === "waiting";
    case "in_progress":
      return mission.lifecycle === "in_progress";
    case "completed":
      return missionIsFinished(mission.lifecycle);
    case "overdue":
      return missionIsOverdue(mission, now);
    default:
      return true;
  }
}

function missionsForDepartment(agentId: DepartmentId, snapshots: MissionSnapshot[]): MissionSnapshot[] {
  return snapshots.filter(({ supervision }) =>
    supervision.tasks.some((task) => task.agent?.profileKey === agentId),
  );
}

function dateLabel(value: string | null | undefined): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "Non disponible";
  return new Date(value).toLocaleDateString("fr-FR", { dateStyle: "medium" });
}

function DataState({ loading, error, unavailable = false, children }: {
  loading: boolean;
  error: string;
  unavailable?: boolean;
  children: ReactNode;
}) {
  if (unavailable) return <p className="department-empty" role="status">Les missions ne sont pas connectées à cette présentation.</p>;
  if (loading) return <p className="department-empty" role="status">Chargement des données de démonstration…</p>;
  if (error) return <p className="department-empty" role="alert">Données de missions indisponibles. {error}</p>;
  return children;
}

function DepartmentMetric({ label, value, note }: { label: string; value: string | number; note?: string }) {
  return <div className="department-metric">
    <span>{label}</span>
    <strong>{value}</strong>
    {note && <small>{note}</small>}
  </div>;
}

function DepartmentMissionList({
  snapshots,
  filter,
  now,
  onNavigate,
}: {
  snapshots: MissionSnapshot[];
  filter: MissionFilter;
  now: number;
  onNavigate: (page: "missions") => void;
}) {
  const visible = snapshots.filter(({ mission }) => matchesDepartmentMissionFilter(mission, filter, now));
  if (visible.length === 0) {
    return <p className="department-empty">Aucune mission dans ce filtre pour les données fictives chargées.</p>;
  }
  return <div className="department-mission-list">
    {visible.map(({ mission, supervision }) => {
      const completedTasks = supervision.tasks.filter((task) => task.status === "succeeded").length;
      const assignedAgents = [...new Set(supervision.tasks.flatMap((task) => {
        const id = AGENT_IDS.find((candidate) => candidate === task.agent?.profileKey);
        return id ? [id] : [];
      }))];
      return <article className="department-mission" key={`${mission.workspaceId}:${mission.id}`}>
        <div className="department-mission-main">
          <div className="department-mission-title">
            <h3>{mission.objective || mission.request}</h3>
            <span className={`department-status department-status-${mission.lifecycle}`}>{missionLabels[mission.lifecycle]}</span>
          </div>
          <p>{mission.request}</p>
          <div className="department-mission-meta">
            <span>Priorité : {mission.priority === "urgent" ? "Urgente" : mission.priority === "high" ? "Haute" : "Normale"}</span>
            <span>Créée : {dateLabel(mission.createdAt)}</span>
            <span>Échéance : {dateLabel(mission.dueAt)}</span>
            <span>Agent : {assignedAgents.length
              ? assignedAgents.map((id) => previewPresentation[id].firstName).join(", ")
              : "Non attribué"}</span>
          </div>
          {supervision.tasks.length > 0
            ? <div className="department-progress">
              <div><span>Progression des tâches</span><strong>{completedTasks} / {supervision.tasks.length}</strong></div>
              <progress value={completedTasks} max={supervision.tasks.length} />
            </div>
            : <small className="department-muted">Progression indisponible</small>}
        </div>
        <button type="button" className="department-link" onClick={() => onNavigate("missions")}>
          Consulter Mission Control <span aria-hidden="true">↗</span>
        </button>
      </article>;
    })}
  </div>;
}

function DepartmentDetail({
  agentId,
  profile,
  agent,
  snapshots,
  dataReady,
  dataError,
  now,
  onBack,
  onAgent,
  onNavigate,
  preview,
}: {
  agentId: DepartmentId;
  profile: AgentProfile;
  agent: (typeof previewPresentation)[AgentId];
  snapshots: MissionSnapshot[];
  dataReady: boolean;
  dataError: string;
  now: number;
  onBack: () => void;
  onAgent: (id: AgentId) => void;
  onNavigate: (page: "missions") => void;
  preview: boolean;
}) {
  const [tab, setTab] = useState<DepartmentTab>("overview");
  const [filter, setFilter] = useState<MissionFilter>("all");
  const associatedSnapshots = missionsForDepartment(agentId, snapshots);
  const assignedTasks = associatedSnapshots.flatMap(({ supervision }) =>
    supervision.tasks.filter((task) => task.agent?.profileKey === agentId),
  );
  const completedTasks = assignedTasks.filter((task) => task.status === "succeeded").length;
  const inProgressMissions = associatedSnapshots.filter(({ mission }) => mission.lifecycle === "in_progress").length;
  const completedMissions = associatedSnapshots.filter(({ mission }) => missionIsFinished(mission.lifecycle)).length;

  return <section className="department-detail" aria-labelledby="department-detail-title">
    <div className="department-detail-heading">
      <button type="button" className="department-back" onClick={onBack}>← Tous les départements</button>
      <div className="department-detail-identity">
        <Image src={agent.portrait} alt={`Portrait de ${agent.firstName}`} width={76} height={76} unoptimized />
        <div>
          <span className="department-eyebrow">PÔLE CONFIGURÉ · {agent.firstName}</span>
          <h2 id="department-detail-title">{profile.department}</h2>
          <p>{profile.role}</p>
        </div>
      </div>
      <div className="department-detail-actions">
        <button type="button" className="department-secondary-action" onClick={() => onAgent(agentId)}>
          Ouvrir l’espace agent
        </button>
        <button type="button" className="department-primary-action" onClick={() => onNavigate("missions")}>
          Mission Control
        </button>
      </div>
    </div>

    <div className="department-detail-metrics">
      <DepartmentMetric label="Agents configurés" value="1" note="Affectation issue du profil" />
      <DepartmentMetric label="Missions en cours" value={dataReady ? inProgressMissions : "—"} />
      <DepartmentMetric label="Missions terminées" value={dataReady ? completedMissions : "—"} />
      <DepartmentMetric label="Tâches terminées" value={dataReady ? `${completedTasks} / ${assignedTasks.length}` : "—"} />
    </div>

    <div className="department-tabs" role="tablist" aria-label={`Sections du département ${profile.department}`}>
      {departmentTabs.map(([id, label]) => <button
        key={id}
        type="button"
        role="tab"
        aria-selected={tab === id}
        onClick={() => setTab(id)}
      >{label}</button>)}
    </div>

    {tab === "overview" && <div className="department-detail-grid">
      <section className="department-panel">
        <span className="department-eyebrow">MISSION DU PÔLE</span>
        <h3>Présentation</h3>
        <p>{profile.description}</p>
        <h4>Objectifs configurés</h4>
        <ul>{profile.tasks.slice(0, 4).map((task) => <li key={task}>{task}</li>)}</ul>
      </section>
      <section className="department-panel">
        <span className="department-eyebrow">RESPONSABILITÉS</span>
        <h3>Périmètre opérationnel</h3>
        {profile.responsibilities?.length
          ? <ul>{profile.responsibilities.slice(0, 5).map((item) => <li key={item}>{item}</li>)}</ul>
          : <p className="department-muted">Responsabilités détaillées non configurées.</p>}
        <div className="department-agent-inline">
          <Image src={agent.portrait} alt="" width={42} height={42} unoptimized />
          <span><strong>{agent.firstName}</strong><small>{profile.role} · Agent référent</small></span>
          <button type="button" className="department-link" onClick={() => onAgent(agentId)}>Voir son espace ↗</button>
        </div>
      </section>
      <section className="department-panel department-panel-wide">
        <div className="department-panel-heading">
          <div><span className="department-eyebrow">{preview ? "SUIVI CONNECTÉ À LA DÉMO" : "SUIVI DES MISSIONS"}</span><h3>Missions du département</h3></div>
          <button type="button" className="department-link" onClick={() => setTab("missions")}>Voir les missions ↗</button>
        </div>
        <DataState loading={!dataReady && !dataError} error={dataError} unavailable={!preview}>
          {associatedSnapshots.length
            ? <DepartmentMissionList snapshots={associatedSnapshots.slice(0, 3)} filter="all" now={now} onNavigate={onNavigate} />
            : <p className="department-empty">Aucune mission associée à ce profil dans les données de démonstration.</p>}
        </DataState>
      </section>
    </div>}

    {tab === "team" && <section className="department-panel department-team-panel">
      <span className="department-eyebrow">ÉQUIPE CONFIGURÉE</span>
      <h3>Agent référent</h3>
      <article className="department-team-card">
        <Image src={agent.portrait} alt={`Portrait de ${agent.firstName}`} width={96} height={112} unoptimized />
        <div><h4>{agent.firstName}</h4><strong>{profile.role}</strong>
          <p>{profile.description}</p>
          <div className="department-team-meta">
            <span>Statut opérationnel : indisponible</span>
            <span>Missions attribuées : {dataReady ? associatedSnapshots.length : "—"}</span>
            <span>Charge active : {dataReady ? assignedTasks.filter((task) => task.status === "running").length : "—"}</span>
          </div>
          <button type="button" className="department-primary-action" onClick={() => onAgent(agentId)}>Ouvrir l’espace de {agent.firstName}</button>
        </div>
      </article>
      <h4>Spécialités configurées</h4>
      <ul className="department-specialties">{profile.expertise.slice(0, 6).map((item) => <li key={item}>{item}</li>)}</ul>
      <p className="department-muted">Jarvis coordonne les expertises à l’échelle centrale et n’est pas rattaché à ce pôle opérationnel.</p>
    </section>}

    {tab === "missions" && <section className="department-panel">
      <div className="department-panel-heading">
        <div><span className="department-eyebrow">SUIVI DES MISSIONS</span><h3>Missions associées</h3></div>
        <button type="button" className="department-primary-action" onClick={() => onNavigate("missions")}>Ouvrir Mission Control</button>
      </div>
      <div className="department-filters" role="group" aria-label="Filtrer les missions">
        {missionFilters.map(([id, label]) => <button
          key={id}
          type="button"
          aria-pressed={filter === id}
          onClick={() => setFilter(id)}
        >{label}</button>)}
      </div>
      {!dataReady
        ? <p className="department-empty" role="status">Suivi des missions indisponible ou en cours de chargement.</p>
        : <DepartmentMissionList snapshots={associatedSnapshots} filter={filter} now={now} onNavigate={onNavigate} />}
      <p className="department-governance-note">Consultation en lecture seule. La gouvernance et les validations humaines existantes ne sont pas modifiées.</p>
    </section>}

    {tab === "resources" && <section className="department-panel">
      <span className="department-eyebrow">ESPACE DOCUMENTAIRE</span>
      <h3>Fichiers et ressources</h3>
      <p>Les catégories prévues pour ce pôle sont présentées ci-dessous; aucun stockage documentaire n’est connecté à cette présentation.</p>
      <div className="department-resource-categories">
        {["Dossiers du département", "Documents", "Livrables", "Rapports", "Ressources de travail"].map((item) =>
          <div key={item}><span aria-hidden="true">▤</span><strong>{item}</strong><small>Non connecté</small></div>)}
      </div>
      <p className="department-empty">Aucun fichier n’est chargé. Les actions d’envoi, de modification et de suppression ne sont pas disponibles.</p>
    </section>}

    {tab === "activity" && <div className="department-detail-grid">
      <section className="department-panel department-panel-wide">
        <span className="department-eyebrow">JOURNAL ACCESSIBLE</span>
        <h3>Activité du département</h3>
        {dataReady && associatedSnapshots.length
          ? <div className="department-activity-list">{associatedSnapshots.map(({ mission }) =>
            <article key={mission.id}><span className="department-activity-icon" aria-hidden="true">◷</span>
              <div><strong>Mission enregistrée</strong><p>{mission.objective || mission.request}</p>
                <small>{agent.firstName} · {profile.department} · {dateLabel(mission.createdAt)}</small></div></article>)}</div>
          : <p className="department-empty">{dataReady ? "Aucune activité accessible dans les données de démonstration." : "Historique indisponible ou en cours de chargement."}</p>}
        <p className="department-governance-note">Le journal d’événements détaillé, les dates de validation et l’historique des livrables ne sont pas fournis par cette présentation.</p>
      </section>
      <section className="department-panel">
        <span className="department-eyebrow">RÉSULTATS & RAPPORTS</span>
        <h3>Résultats mesurables</h3>
        <p>Les performances métier et les rapports historiques ne sont pas connectés.</p>
        <div className="department-report-row"><span>Missions terminées</span><strong>{dataReady ? completedMissions : "—"}</strong></div>
        <div className="department-report-row"><span>Livrables disponibles</span><strong>Non disponible</strong></div>
        <button type="button" className="department-link" onClick={() => onNavigate("missions")}>Consulter Mission Control ↗</button>
      </section>
    </div>}
  </section>;
}

function DepartmentsWorkspace({
  overview,
  preview,
  onAgent,
  onNavigate,
}: {
  overview: DepartmentOverview;
  preview: boolean;
  onAgent: (id: AgentId) => void;
  onNavigate: (page: "missions") => void;
}) {
  const [selectedId, setSelectedId] = useState<DepartmentId | null>(null);
  const detailsLoading = overview.loading || overview.detailLoading;
  const detailsError = overview.error || overview.detailError;
  const dataReady = !detailsLoading && !detailsError;
  const now = overview.observedAt ?? 0;
  const selectedDepartment = departments.find(({ agentId }) => agentId === selectedId);
  const snapshots = overview.snapshots;
  const alertCount = snapshots.reduce((total, { supervision }) => total + supervision.issues.length, 0);

  if (selectedDepartment) return <DepartmentDetail
    key={selectedDepartment.agentId}
    agentId={selectedDepartment.agentId}
    profile={selectedDepartment.profile}
    agent={selectedDepartment.agent}
    snapshots={snapshots}
    dataReady={dataReady}
    dataError={detailsError}
    now={now}
    onBack={() => setSelectedId(null)}
    onAgent={onAgent}
    onNavigate={onNavigate}
    preview={preview}
  />;

  return <>
    <section className="department-hero" aria-labelledby="departments-title">
      <div className="department-hero-copy">
        <span className="department-eyebrow">ORGANISATION OSR-AI</span>
        <h1 id="departments-title">Départements</h1>
        <p>Pilotez vos pôles opérationnels, leurs équipes et leurs performances depuis un espace centralisé.</p>
        {preview && <div className="department-demo-banner" role="note">
          PRÉVISUALISATION LOCALE · DONNÉES FICTIVES · ACTIONS RÉELLES DÉSACTIVÉES
        </div>}
      </div>
      <div className="department-hero-image">
        <Image src={headquarters} alt="Bureau contemporain lumineux utilisé comme illustration de la maquette" fill sizes="(max-width: 760px) 100vw, 35vw" priority />
        <span>SIÈGE OSR-AI · ILLUSTRATION</span>
      </div>
    </section>

    <div className="department-metrics">
      <DepartmentMetric label="Départements configurés" value={departments.length} note="Profils spécialistes" />
      <DepartmentMetric label="Agents rattachés" value={departments.length} note="Configuration des profils" />
      <DepartmentMetric label="Missions en attente" value={overview.loading || overview.error ? "—" : overview.missions.filter((mission) =>
        mission.lifecycle === "draft" || mission.lifecycle === "assigned" || mission.lifecycle === "waiting").length} note={preview ? "Données fictives" : "Indisponible"} />
      <DepartmentMetric label="Missions en cours" value={overview.loading || overview.error ? "—" : overview.missions.filter((mission) =>
        mission.lifecycle === "in_progress").length} note={preview ? "Données fictives" : "Indisponible"} />
      <DepartmentMetric label="Missions terminées" value={overview.loading || overview.error ? "—" : overview.missions.filter((mission) =>
        missionIsFinished(mission.lifecycle)).length} note={preview ? "Données fictives" : "Indisponible"} />
      <DepartmentMetric label="Missions en retard" value={overview.loading || overview.error || overview.observedAt === null ? "—" : overview.missions.filter((mission) =>
        missionIsOverdue(mission, now)).length} note={preview ? "Données fictives" : "Indisponible"} />
      <DepartmentMetric label="Alertes" value={dataReady ? alertCount : "—"} note={dataReady ? "Suivi de démonstration" : "Indisponible"} />
    </div>

    <p className="department-data-disclaimer">
      {preview ? "Les rattachements proviennent des profils configurés. Les missions, tâches et alertes sont celles de l’API fictive locale; elles ne décrivent pas l’activité réelle d’une entreprise." : "Les rattachements proviennent des profils configurés. Les missions, tâches et alertes ne sont pas connectées à cette présentation."}
    </p>

    <div className="department-section-heading">
      <div><span className="department-eyebrow">ORGANISATION OPÉRATIONNELLE</span>
        <h2>Les pôles configurés</h2><p>Cinq spécialités issues des profils métier actuels; Jarvis assure la coordination centrale.</p></div>
      <div className="department-jarvis-note">
        <Image src={previewPresentation.jarvis.portrait} alt="" width={34} height={34} unoptimized />
        <span><strong>Jarvis</strong><small>Coordination centrale · hors pôles opérationnels</small></span>
        {!preview && <button type="button" className="department-link" onClick={() => onAgent("jarvis")}>Ouvrir son espace ↗</button>}
      </div>
    </div>

    <div className="department-grid">
      {departments.map(({ agentId, profile, agent }, index) => {
        const snapshotsForAgent = missionsForDepartment(agentId, snapshots);
        const tasksForAgent = snapshotsForAgent.flatMap(({ supervision }) =>
          supervision.tasks.filter((task) => task.agent?.profileKey === agentId),
        );
        const activeMissions = snapshotsForAgent.filter(({ mission }) => mission.lifecycle === "in_progress").length;
        const finishedMissions = snapshotsForAgent.filter(({ mission }) => missionIsFinished(mission.lifecycle)).length;
        const completedTaskCount = tasksForAgent.filter((task) => task.status === "succeeded").length;
        const latestMission = [...snapshotsForAgent].sort((a, b) =>
          Date.parse(b.mission.createdAt) - Date.parse(a.mission.createdAt),
        )[0]?.mission;
        const illustration = departmentIllustrations[agentId];
        return <article className="department-card" key={agentId}>
          <div className="department-card-illustration">
            <Image src={illustration.src} alt={illustration.alt}
              sizes="(max-width: 760px) calc(100vw - 56px), (max-width: 1100px) 48vw, 32vw" />
          </div>
          <div className="department-card-heading">
            <span className="department-card-number">{String(index + 1).padStart(2, "0")}</span>
            <span className="department-config-status">CONFIGURÉ</span>
          </div>
          <h3>{profile.department}</h3>
          <p className="department-card-description">{profile.description}</p>
          <div className="department-referent">
            <span><small>AGENT RÉFÉRENT</small><strong>{agent.firstName}</strong><em>{profile.role}</em></span>
          </div>
          <div className="department-card-stats">
            <div><span>Agents</span><strong>1</strong></div>
            <div><span>Missions en cours</span><strong>{dataReady ? activeMissions : "—"}</strong></div>
            <div><span>Terminées</span><strong>{dataReady ? finishedMissions : "—"}</strong></div>
          </div>
          {dataReady && tasksForAgent.length > 0
            ? <div className="department-progress">
              <div><span>Progression des tâches</span><strong>{completedTaskCount} / {tasksForAgent.length}</strong></div>
              <progress value={completedTaskCount} max={tasksForAgent.length} />
            </div>
            : <p className="department-card-note">{dataReady ? "Progression : non disponible" : "Métriques : indisponibles"}</p>}
          <div className="department-last-activity">
            <span>Dernière mission connue</span>
            <strong>{dataReady && latestMission ? dateLabel(latestMission.createdAt) : dataReady ? "Aucun élément" : "Indisponible"}</strong>
          </div>
          <div className="department-card-actions">
            <button type="button" className="department-primary-action" onClick={() => setSelectedId(agentId)}>
              Explorer le département
            </button>
            <button type="button" className="department-agent-action" onClick={() => onAgent(agentId)} aria-label={`Ouvrir l’espace de ${agent.firstName}`}>
              Espace agent <span aria-hidden="true">↗</span>
            </button>
          </div>
        </article>;
      })}
    </div>

    <section className="department-performance" aria-labelledby="department-performance-title">
      <div className="department-section-heading">
        <div><span className="department-eyebrow">PILOTAGE</span>
          <h2 id="department-performance-title">Performance globale</h2>
          <p>{preview ? "Répartition calculée à partir des tâches attribuées par département dans la prévisualisation." : "Les données de missions ne sont pas connectées à cette présentation."}</p></div>
      </div>
      <DataState loading={overview.loading} error={overview.error} unavailable={!preview}>
        <div className="department-status-summary">
          {([
            ["En attente", overview.missions.filter((mission) =>
              mission.lifecycle === "draft" || mission.lifecycle === "assigned" || mission.lifecycle === "waiting").length],
            ["En cours", overview.missions.filter((mission) => mission.lifecycle === "in_progress").length],
            ["Terminées", overview.missions.filter((mission) => missionIsFinished(mission.lifecycle)).length],
            ["En retard", overview.observedAt === null ? "—" : overview.missions.filter((mission) =>
              missionIsOverdue(mission, now)).length],
          ] as const).map(([label, count]) => <DepartmentMetric key={label} label={`Missions ${label.toLowerCase()}`} value={count} note="Données fictives" />)}
        </div>
      </DataState>
      <DataState loading={detailsLoading} error={detailsError} unavailable={!preview}>
        <div className="department-performance-grid">
          <section className="department-panel">
            <h3>Missions associées par département</h3>
            {departments.map(({ agentId, profile }) => {
              const value = missionsForDepartment(agentId, snapshots).length;
              const maximum = Math.max(1, ...departments.map(({ agentId: id }) => missionsForDepartment(id, snapshots).length));
              return <div className="department-bar-row" key={agentId}>
                <span>{profile.department}</span><div className="department-bar-track"><i style={{ width: `${value ? Math.max(7, value / maximum * 100) : 0}%` }} /></div>
                <strong>{value}</strong>
              </div>;
            })}
          </section>
          <section className="department-panel">
            <h3>Charge de travail</h3>
            <p>Nombre de tâches attribuées, hors tâches sans agent identifié.</p>
            {departments.map(({ agentId, profile }) => {
              const count = missionsForDepartment(agentId, snapshots).flatMap(({ supervision }) =>
                supervision.tasks.filter((task) => task.agent?.profileKey === agentId),
              ).filter((task) => task.status === "pending" || task.status === "running").length;
              return <div className="department-workload-row" key={agentId}>
                <span>{profile.department}</span><strong>{count} tâche{count === 1 ? "" : "s"} active{count === 1 ? "" : "s"}</strong>
              </div>;
            })}
          </section>
        </div>
      </DataState>
    </section>

    <section className="department-activity-overview">
      <div className="department-section-heading">
        <div><span className="department-eyebrow">JOURNAL</span><h2>Activité récente</h2>
          <p>{preview ? "Seules les créations de missions sont datées dans les données de démonstration." : "L’activité n’est pas connectée à cette présentation."}</p></div>
      </div>
      <DataState loading={detailsLoading} error={detailsError} unavailable={!preview}>
        {snapshots.length
          ? <div className="department-activity-list">{[...snapshots]
            .sort((a, b) => Date.parse(b.mission.createdAt) - Date.parse(a.mission.createdAt))
            .slice(0, 5).map(({ mission, supervision }) => {
              const department = departments.find(({ agentId }) =>
                supervision.tasks.some((task) => task.agent?.profileKey === agentId),
              );
              const profile = department?.profile;
              const agentName = department ? previewPresentation[department.agentId].firstName : null;
              return <article key={mission.id}>
                <span className="department-activity-icon" aria-hidden="true">◷</span>
                <div><strong>Mission créée · exemple fictif</strong><p>{mission.objective || mission.request}</p>
                  <small>{profile && agentName ? `${profile.department} · ${agentName}` : "Département non identifiable"} · {dateLabel(mission.createdAt)}</small></div>
                <button type="button" className="department-link" onClick={() => onNavigate("missions")}>Mission Control ↗</button>
              </article>;
            })}</div>
          : <p className="department-empty">Aucun événement accessible dans le journal fictif.</p>}
      </DataState>
    </section>

    <p className="department-jarvis-governance">
      Jarvis reste le coordinateur central. Les spécialistes ne se délèguent pas directement des missions; les actions externes et validations réelles restent soumises à l’autorité humaine.
    </p>
  </>;
}

function PreviewDepartmentsWorkspace({ workspaces, onAgent, onNavigate }: {
  workspaces: Workspace[];
  onAgent: (id: AgentId) => void;
  onNavigate: (page: "missions") => void;
}) {
  const overview = useMissionOverview(workspaces);
  return <DepartmentsWorkspace overview={overview} preview onAgent={onAgent} onNavigate={onNavigate} />;
}

export function DepartmentsPresentation({ onAgent, onNavigate }: Pick<DepartmentPageProps, "onAgent" | "onNavigate">) {
  return <div className="department-page">
    <DepartmentsWorkspace overview={unavailableOverview} preview={false} onAgent={onAgent} onNavigate={onNavigate} />
  </div>;
}

export default function DepartmentsPage({ SessionData, onAgent, onNavigate }: DepartmentPageProps) {
  return <div className="department-page">
    <SessionData>{({ workspaces }) =>
      <PreviewDepartmentsWorkspace workspaces={workspaces} onAgent={onAgent} onNavigate={onNavigate} />
    }</SessionData>
  </div>;
}
