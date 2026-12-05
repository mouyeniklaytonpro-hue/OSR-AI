"use client";

import Image from "next/image";
import { useState } from "react";
import { AGENT_IDS, AGENT_PROFILES, type AgentId } from "@/lib/agents";
import { missionIsFinished, missionLabels, taskLabels } from "@/lib/mission-interface";
import { useMissionOverview, type MissionSnapshot, type Workspace } from "./useMissionOverview";
import ChatMarkdown from "./ChatMarkdown";

type DirectoryIdentity = {
  name: string;
  portrait: string;
  specialty: string;
  role: string;
  summary: string;
  focus: readonly string[];
  metrics: readonly [string, string, string][];
};

export type AgentDirectoryIdentity = Pick<DirectoryIdentity, "name" | "portrait" | "specialty">;
export type AgentDirectoryMessage = {
  role: "user" | "assistant";
  content: string;
  selectedAgents?: readonly AgentId[];
  humanApprovalRequired?: boolean;
};

const identities: Record<AgentId, DirectoryIdentity> = {
  "marketing-seo": {
    name: "Alex",
    portrait: "/agents/alex.jpg",
    specialty: "Marketing & SEO",
    role: AGENT_PROFILES["marketing-seo"].role,
    summary: "Développe la visibilité et structure l’acquisition à partir de vos objectifs et des informations fournies.",
    focus: ["SEO & référencement", "Mots-clés", "Acquisition & visibilité", "Analyse de contenu", "Calendrier éditorial"],
    metrics: [
      ["Mots-clés suivis", "Données SEO", "Aucune source SEO connectée"],
      ["Contenus SEO", "Données éditoriales", "Aucun calendrier connecté"],
      ["Visibilité", "Analytics", "Données indisponibles"],
    ],
  },
  "content-creative": {
    name: "Lina",
    portrait: "/agents/lina.jpg",
    specialty: "Contenu & Création",
    role: AGENT_PROFILES["content-creative"].role,
    summary: "Imagine des directions éditoriales et visuelles, puis prépare des contenus à réviser et valider.",
    focus: ["Création de contenus", "Identité visuelle & branding", "Réseaux sociaux", "Rédaction éditoriale", "Supports créatifs"],
    metrics: [
      ["Contenus à produire", "Suivi éditorial", "Aucun outil éditorial connecté"],
      ["Contenus validés", "Validations", "Historique indisponible"],
      ["Publications", "Réseaux sociaux", "Aucune plateforme connectée"],
    ],
  },
  "business-strategist": {
    name: "Marcus",
    portrait: "/agents/marcus.jpg",
    specialty: "Stratégie commerciale",
    role: AGENT_PROFILES["business-strategist"].role,
    summary: "Clarifie le positionnement, les opportunités et les plans de développement à partir des données accessibles.",
    focus: ["Positionnement", "Développement & croissance", "Structuration des offres", "Analyse des opportunités", "Plans d’action"],
    metrics: [
      ["Opportunités", "CRM", "Aucun CRM connecté"],
      ["Offres", "Documents commerciaux", "Aucun référentiel connecté"],
      ["Objectifs", "Suivi stratégique", "Données indisponibles"],
    ],
  },
  "sales-analytics": {
    name: "Elena",
    portrait: "/agents/elena.jpg",
    specialty: "Ventes & Analytique",
    role: AGENT_PROFILES["sales-analytics"].role,
    summary: "Organise les démarches commerciales et interprète les indicateurs issus des données fournies.",
    focus: ["Suivi des ventes", "Analyse des performances", "Tableaux de bord", "Indicateurs commerciaux", "Tendances & écarts"],
    metrics: [
      ["Ventes suivies", "CRM / ventes", "Aucune source de ventes connectée"],
      ["Conversion", "Données commerciales", "Données indisponibles"],
      ["Reporting", "Tableaux de bord", "Aucun reporting connecté"],
    ],
  },
  "training-executive": {
    name: "Yanis",
    portrait: "/agents/yanis.jpg",
    specialty: "Formation & Direction",
    role: AGENT_PROFILES["training-executive"].role,
    summary: "Structure des parcours pédagogiques, des procédures et des actions d’amélioration.",
    focus: ["Formation & accompagnement", "Parcours pédagogiques", "Organisation & procédures", "Documentation interne", "Amélioration continue"],
    metrics: [
      ["Formations", "LMS", "Aucun LMS connecté"],
      ["Compétences", "Évaluations", "Données indisponibles"],
      ["Procédures", "Documentation interne", "Aucun référentiel connecté"],
    ],
  },
  jarvis: {
    name: "Jarvis",
    portrait: "/agents/Jarvis.jpg",
    specialty: "Coordination centrale",
    role: "Adjoint de direction / coordinateur central",
    summary: "Coordonne les travaux, consolide les informations accessibles et prépare les arbitrages humains.",
    focus: ["Coordination des agents", "Synthèse des travaux", "Priorisation", "Préparation des décisions", "Supervision des validations"],
    metrics: [
      ["Priorités", "Missions accessibles", "Aucune priorité enregistrée"],
      ["Synthèses", "Historique des travaux", "Historique indisponible"],
      ["Décisions", "Journal de décisions", "Aucun journal connecté"],
    ],
  },
};

const deliverableLabels = {
  draft: "Brouillon",
  submitted: "En validation",
  accepted: "Validé",
  rejected: "Refusé",
  correction_requested: "À corriger",
} as const;

const agentFilters = [
  ["Tous les agents", AGENT_IDS],
  ["Marketing", ["marketing-seo"]],
  ["Création", ["content-creative"]],
  ["Stratégie", ["business-strategist", "jarvis"]],
  ["Ventes", ["sales-analytics"]],
  ["Formation", ["training-executive"]],
] as const satisfies readonly (readonly [string, readonly AgentId[]])[];

type AgentFilter = (typeof agentFilters)[number][0];

export function getAgentIdsForFilter(filter: AgentFilter): readonly AgentId[] {
  return agentFilters.find(([label]) => label === filter)?.[1] ?? AGENT_IDS;
}

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date indisponible"
    : date.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}

function isTaskAssignedTo(agentId: AgentId, snapshot: MissionSnapshot) {
  return snapshot.supervision.tasks.some((task) => task.agent?.profileKey === agentId);
}

function DirectoryCard({
  agentId,
  selected,
  taskCount,
  taskCountUnavailable,
  onOpen,
}: {
  agentId: AgentId;
  selected: boolean;
  taskCount: number;
  taskCountUnavailable: boolean;
  onOpen: (agentId: AgentId) => void;
}) {
  const identity = identities[agentId];
  const profile = AGENT_PROFILES[agentId];
  const status = profile.availabilityLabel ?? "Disponibilité non mesurée";

  return (
    <article className={`osr-directory-card osr-directory-${agentId}${selected ? " is-selected" : ""}`}>
      <div className="osr-directory-card-main">
        <div className="osr-directory-card-portrait">
          <Image
            src={identity.portrait}
            alt={`Portrait de ${identity.name}`}
            fill
            sizes="(max-width: 600px) 90px, (max-width: 1000px) 110px, 120px"
            unoptimized
          />
        </div>
        <div className="osr-directory-card-copy">
          <span className="osr-directory-specialty">{identity.specialty}</span>
          <h2>{identity.name}</h2>
          <p className="osr-directory-role">{identity.role}</p>
          {agentId !== "jarvis" && <span className={`osr-directory-status${profile.availabilityLabel ? " is-config-required" : ""}`}>
            <span aria-hidden="true" />
            {status}
          </span>}
        </div>
      </div>
      <p className="osr-directory-summary">{identity.summary}</p>
      <ul className="osr-directory-focus" aria-label={`Spécialités de ${identity.name}`}>
        {identity.focus.slice(0, 3).map((item) => <li key={item}>{item}</li>)}
      </ul>
      <div className="osr-agent-browser-card-footer">
        <span>{taskCountUnavailable ? "Tâches indisponibles" : `${taskCount} tâche(s) accessible(s)`}</span>
        <button className="osr-directory-open" type="button" aria-pressed={selected}
          aria-label={`Afficher les informations de ${identity.name}`} onClick={() => onOpen(agentId)}>
          {selected ? "Sélectionné" : "Sélectionner"} <span aria-hidden="true">→</span>
        </button>
      </div>
    </article>
  );
}

function AgentDetail({
  agentId,
  workspaces,
  preview,
  onBack,
  onOpenWorkspace,
  onOpenMissions,
}: {
  agentId: AgentId;
  workspaces: Workspace[];
  preview: boolean;
  onBack: () => void;
  onOpenWorkspace: (agentId: AgentId, identity: AgentDirectoryIdentity) => void;
  onOpenMissions: () => void;
}) {
  const identity = identities[agentId];
  const profile = AGENT_PROFILES[agentId];
  const { missions, snapshots, loading, detailLoading, error, detailError } =
    useMissionOverview(workspaces, 0, true);
  const dataUnavailable = Boolean(error || detailError);
  const dataReady = !loading && !detailLoading && !dataUnavailable;
  const relevantSnapshots = agentId === "jarvis"
    ? snapshots
    : snapshots.filter((snapshot) => isTaskAssignedTo(agentId, snapshot));
  const relatedMissions = agentId === "jarvis"
    ? missions
    : relevantSnapshots.map((snapshot) => snapshot.mission);
  const missionRows = agentId === "jarvis"
    ? missions.map((mission) => ({
        mission,
        snapshot: snapshots.find(({ mission: candidate }) =>
          candidate.id === mission.id && candidate.workspaceId === mission.workspaceId,
        ),
      }))
    : relevantSnapshots.map((snapshot) => ({ mission: snapshot.mission, snapshot }));
  const relevantIssues = relevantSnapshots.flatMap(({ supervision }) =>
    supervision.issues.filter((issue) =>
      agentId === "jarvis" || !issue.taskId ||
      supervision.tasks.some((task) => task.id === issue.taskId && task.agent?.profileKey === agentId),
    ),
  );
  const relevantDeliverables = relevantSnapshots.flatMap(({ mission, supervision }) =>
    supervision.deliverables.map((deliverable) => ({ mission, deliverable })),
  );
  const activity = [...relatedMissions].sort(
    (left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt),
  ).slice(0, 5);
  const count = (value: number, requiresDetails = true) => {
    if (loading || (requiresDetails && detailLoading)) return "…";
    if (error || (requiresDetails && detailError)) return "—";
    return String(value);
  };
  const metrics = agentId === "jarvis"
    ? [
        ["Missions accessibles", count(missions.length, false)],
        ["En validation", count(missions.filter((mission) => mission.lifecycle === "in_review").length)],
        ["Alertes de suivi", count(relevantIssues.length)],
        ["À valider", count(relevantDeliverables.filter(({ deliverable }) => deliverable.status === "submitted").length)],
      ]
    : [
        ["Missions en cours", count(relatedMissions.filter((mission) => mission.lifecycle === "in_progress").length)],
        ["Terminées", count(relatedMissions.filter((mission) => missionIsFinished(mission.lifecycle)).length)],
        ["En attente", count(relatedMissions.filter((mission) => ["draft", "assigned", "waiting", "in_review"].includes(mission.lifecycle)).length)],
        ["Bloquées", count(relatedMissions.filter((mission) => mission.lifecycle === "blocked").length)],
      ];

  function scrollTo(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className={`osr-agent-detail osr-directory-${agentId}`}>
      <button className="osr-agent-detail-back" type="button" onClick={onBack}>
        <span aria-hidden="true">←</span> Retour aux agents IA
      </button>

      <header className={`osr-agent-detail-hero${preview ? " is-preview" : ""}`}>
        <div className="osr-agent-detail-portrait">
          <Image
            src={identity.portrait}
            alt={`Portrait de ${identity.name}`}
            fill
            sizes="(max-width: 600px) 96px, 142px"
            unoptimized
          />
        </div>
        <div className="osr-agent-detail-identity">
          <span className="osr-directory-specialty">{identity.specialty}</span>
          <h2>{identity.name}</h2>
          <p>{identity.role}</p>
          {agentId !== "jarvis" && <span className={`osr-directory-status${profile.availabilityLabel ? " is-config-required" : ""}`}>
            <span aria-hidden="true" />
            {profile.availabilityLabel ?? "Disponibilité non mesurée"}
          </span>}
        </div>
        <div className="osr-agent-detail-actions">
          <button type="button" onClick={() => onOpenWorkspace(agentId, identity)}>
            Conversation avec {identity.name} <span aria-hidden="true">↗</span>
          </button>
          <button type="button" className="is-secondary" onClick={onOpenMissions}>
            Ouvrir Mission Control <span aria-hidden="true">↗</span>
          </button>
        </div>
        {preview && <p className="osr-agent-detail-preview-note">
          La conversation est désactivée en prévisualisation ; les actions métier restent indisponibles.
        </p>}
      </header>

      <div className="osr-agent-detail-layout">
        <nav className="osr-agent-detail-nav" aria-label={`Navigation de l’espace ${identity.name}`}>
          <span>ESPACE AGENT</span>
          {[
            ["agent-section-overview", "Vue d’ensemble"],
            ["agent-section-missions", "Missions"],
            ["agent-section-deliverables", "Livrables"],
            ["agent-section-priorities", "Priorités"],
            ["agent-section-activity", "Activité"],
          ].map(([id, label]) => (
            <button type="button" key={id} onClick={() => scrollTo(id)}>{label}</button>
          ))}
          <div className="osr-agent-detail-nav-note">
            Les spécialistes ne se délèguent pas directement de missions. Jarvis assure la coordination centrale.
          </div>
        </nav>

        <div className="osr-agent-detail-content">
          <section id="agent-section-overview" className="osr-agent-detail-section">
            <div className="osr-agent-detail-section-heading">
              <div><span>MANDAT &amp; PÉRIMÈTRE</span><h3>Mission de {identity.name}</h3></div>
            </div>
            <p className="osr-agent-detail-mission">{profile.mission}</p>
            <div className="osr-agent-detail-metrics" aria-label={`Indicateurs de suivi de ${identity.name}`}>
              {metrics.map(([label, value]) => (
                <article key={label}>
                  <strong>{value}</strong>
                  <span>{label}</span>
                </article>
              ))}
            </div>
            {dataUnavailable && <p className="osr-agent-data-error" role="alert">
              Une partie du suivi réel est indisponible. {error || detailError}
            </p>}
            <div className="osr-agent-specialty-metrics">
              {identity.metrics.map(([label, source, status]) => (
                <article key={label}>
                  <span>{label}</span>
                  <strong>Données indisponibles</strong>
                  <small>{source} · {status}</small>
                </article>
              ))}
            </div>
            <div className="osr-agent-detail-expertise">
              <h4>Domaines d’expertise</h4>
              <ul>{identity.focus.map((item) => <li key={item}>{item}</li>)}</ul>
            </div>
          </section>

          <section id="agent-section-missions" className="osr-agent-detail-section">
            <div className="osr-agent-detail-section-heading">
              <div><span>SUIVI OPÉRATIONNEL</span><h3>Missions &amp; tâches</h3></div>
              <button type="button" onClick={onOpenMissions}>Mission Control ↗</button>
            </div>
            {loading || detailLoading ? (
              <p className="osr-agent-empty-state" role="status">Chargement des missions accessibles…</p>
            ) : relatedMissions.length ? (
              <div className="osr-agent-mission-list">
                {missionRows.map(({ mission, snapshot }) => {
                    const tasks = snapshot?.supervision.tasks.filter((task) =>
                      agentId === "jarvis" || task.agent?.profileKey === agentId,
                    ) ?? [];
                    return (
                      <article className="osr-agent-mission-card" key={`${mission.workspaceId}:${mission.id}`}>
                        <div>
                          <span className={`osr-agent-mission-status is-${mission.lifecycle}`}>
                            {missionLabels[mission.lifecycle]}
                          </span>
                          <h4>{mission.objective || mission.request}</h4>
                          <p>{mission.request}</p>
                          <small>Créée le {dateLabel(mission.createdAt)} · Échéance : {mission.dueAt ? dateLabel(mission.dueAt) : "Non définie"}</small>
                        </div>
                        <div className="osr-agent-mission-tasks">
                          {!snapshot ? (
                            <span>Suivi de la mission indisponible.</span>
                          ) : tasks.length ? tasks.map((task) => (
                            <span key={task.id}>
                              <i className={`is-${task.status}`} aria-hidden="true" />
                              {task.description} · {taskLabels[task.status]}
                            </span>
                          )) : <span>Aucune tâche attribuée à cet agent dans cette mission.</span>}
                        </div>
                      </article>
                    );
                  })}
              </div>
            ) : dataUnavailable ? (
              <p className="osr-agent-empty-state">Missions indisponibles pour le moment.</p>
            ) : (
              <p className="osr-agent-empty-state">Aucune mission attribuée accessible.</p>
            )}
            {agentId === "jarvis" && dataReady && !relatedMissions.length && (
              <p className="osr-agent-detail-footnote">Les missions accessibles sont affichées dès qu’elles disposent d’un suivi consultable.</p>
            )}
          </section>

          <section id="agent-section-deliverables" className="osr-agent-detail-section">
            <div className="osr-agent-detail-section-heading">
              <div><span>DOCUMENTS &amp; VALIDATIONS</span><h3>Livrables associés</h3></div>
              <button type="button" onClick={onOpenMissions}>Consulter les livrables ↗</button>
            </div>
            {loading || detailLoading ? (
              <p className="osr-agent-empty-state" role="status">Chargement des livrables…</p>
            ) : relevantDeliverables.length ? (
              <ul className="osr-agent-deliverables">
                {relevantDeliverables.map(({ mission, deliverable }) => (
                  <li key={`${mission.workspaceId}:${mission.id}:${deliverable.id}`}>
                    <span className="osr-agent-deliverable-icon" aria-hidden="true">▤</span>
                    <span><strong>{deliverable.title}</strong><small>{mission.objective || mission.request}</small></span>
                    <span className={`osr-agent-deliverable-status is-${deliverable.status}`}>
                      {deliverableLabels[deliverable.status]}
                    </span>
                  </li>
                ))}
              </ul>
            ) : dataUnavailable ? (
              <p className="osr-agent-empty-state">Le suivi des livrables est indisponible.</p>
            ) : (
              <p className="osr-agent-empty-state">Aucun livrable associé accessible.</p>
            )}
            <p className="osr-agent-detail-footnote">
              Les fichiers et documents sont gérés dans les livrables de Mission Control ; aucun stockage parallèle n’est créé.
            </p>
          </section>

          <section id="agent-section-priorities" className="osr-agent-detail-section">
            <div className="osr-agent-detail-section-heading">
              <div><span>SPÉCIALITÉS MÉTIER</span><h3>Priorités &amp; prochaines actions</h3></div>
            </div>
            <ol className="osr-agent-priority-list">
              {identity.focus.map((focus, index) => (
                <li key={focus}><span>{String(index + 1).padStart(2, "0")}</span>{focus}</li>
              ))}
            </ol>
            <p className="osr-agent-detail-footnote">
              Ces domaines décrivent le périmètre de l’agent ; ils ne constituent pas une liste de tâches planifiées.
            </p>
          </section>

          <section id="agent-section-activity" className="osr-agent-detail-section">
            <div className="osr-agent-detail-section-heading">
              <div><span>HISTORIQUE ACCESSIBLE</span><h3>Dernières activités</h3></div>
            </div>
            {loading ? (
              <p className="osr-agent-empty-state" role="status">Chargement de l’activité…</p>
            ) : activity.length ? (
              <ul className="osr-agent-activity-list">
                {activity.map((mission) => (
                  <li key={`${mission.workspaceId}:${mission.id}`}>
                    <span aria-hidden="true">↗</span>
                    <div><strong>{mission.objective || mission.request}</strong><small>Mission créée le {dateLabel(mission.createdAt)}</small></div>
                    <time>{missionLabels[mission.lifecycle]}</time>
                  </li>
                ))}
              </ul>
            ) : dataUnavailable ? (
              <p className="osr-agent-empty-state">Historique indisponible.</p>
            ) : (
              <p className="osr-agent-empty-state">Aucune activité enregistrée pour cet agent.</p>
            )}
            {agentId === "jarvis" && <p className="osr-agent-detail-footnote">
              Les validations externes et décisions sensibles demeurent soumises à l’approbation humaine.
            </p>}
          </section>
        </div>
      </div>
    </div>
  );
}

export default function AgentDirectory({
  workspaces,
  preview,
  onOpenWorkspace,
  onOpenMissions,
  messagesByAgent,
  draftsByAgent,
  workspacePresentation,
  isSending,
  onDraftChange,
}: {
  workspaces: Workspace[];
  preview: boolean;
  onOpenWorkspace: (agentId: AgentId, identity: AgentDirectoryIdentity, draft?: string) => void;
  onOpenMissions: () => void;
  messagesByAgent: Partial<Record<AgentId, readonly AgentDirectoryMessage[]>>;
  draftsByAgent: Partial<Record<AgentId, string>>;
  workspacePresentation: Record<AgentId, { greeting: string; suggestions: readonly string[] }>;
  isSending: boolean;
  onDraftChange: (agentId: AgentId, draft: string) => void;
}) {
  const [selectedAgent, setSelectedAgent] = useState<AgentId>("marketing-seo");
  const [detailAgent, setDetailAgent] = useState<AgentId | null>(null);
  const [activeFilter, setActiveFilter] = useState<AgentFilter>("Tous les agents");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [activeTab, setActiveTab] = useState<"Conversation" | "Tâches" | "Projets" | "Données">("Conversation");
  const { missions, snapshots, loading, detailLoading, error, detailError } =
    useMissionOverview(workspaces, 0, true);
  const dataUnavailable = Boolean(error || detailError);
  const taskRecords = snapshots.flatMap(({ mission, supervision }) =>
    supervision.tasks
      .filter((task) => selectedAgent === "jarvis" || task.agent?.profileKey === selectedAgent)
      .map((task) => ({ mission, task })),
  );
  const relevantSnapshots = selectedAgent === "jarvis"
    ? snapshots
    : snapshots.filter((snapshot) => isTaskAssignedTo(selectedAgent, snapshot));
  const relevantMissions = selectedAgent === "jarvis"
    ? missions
    : relevantSnapshots.map(({ mission }) => mission);
  const allTasks = snapshots.flatMap(({ supervision }) => supervision.tasks);
  const succeededTasks = allTasks.filter(({ status }) => status === "succeeded").length;
  const terminalTasks = allTasks.filter(({ status }) =>
    status === "succeeded" || status === "failed",
  ).length;
  const completedRate = terminalTasks
    ? `${Math.round((succeededTasks / terminalTasks) * 100)} %`
    : "—";
  const metricsUnavailable = preview || loading || detailLoading || dataUnavailable;
  const visibleAgents = getAgentIdsForFilter(activeFilter);
  const conversation = messagesByAgent[selectedAgent] ?? [];
  const draft = draftsByAgent[selectedAgent] ?? "";
  const suggestions = workspacePresentation[selectedAgent].suggestions;
  const currentIdentity = identities[selectedAgent];
  const isPreview = preview;

  if (detailAgent) {
    return (
      <AgentDetail
        agentId={detailAgent}
        workspaces={workspaces}
        preview={preview}
        onBack={() => setDetailAgent(null)}
        onOpenWorkspace={onOpenWorkspace}
        onOpenMissions={onOpenMissions}
      />
    );
  }

  return (
    <section className="osr-agent-directory osr-agent-browser">
      <header className="osr-agent-browser-header">
        <div>
          <span className="osr-agent-browser-eyebrow">VOTRE ÉQUIPE D’EXPERTS</span>
          <h1>Agents IA</h1>
          <p>Vos experts IA spécialisés, disponibles pour exécuter, analyser et accélérer vos projets.</p>
          <span className="osr-agent-browser-availability">
            Disponibilité non mesurée
          </span>
        </div>
        <div className="osr-agent-browser-header-actions">
          <button type="button" disabled title="Aucun workflow ni état d’automatisation n’est enregistré.">
            Automatisations <span aria-hidden="true">↗</span>
          </button>
          <button type="button" disabled title="La création de workflows n’est pas connectée.">
            Nouveau workflow <span aria-hidden="true">＋</span>
          </button>
          <p>Aucun workflow ni état d’automatisation n’est enregistré.</p>
        </div>
      </header>

      <div className="osr-agent-browser-metrics" aria-label="Indicateurs des agents">
        <article><span>Agents actifs</span><strong>—</strong><small>Disponibilité non mesurée</small></article>
        <article><span>Automatisations</span><strong>—</strong><small>Aucune source connectée</small></article>
        <article>
          <span>Tâches effectuées</span>
          <strong>{metricsUnavailable ? "—" : succeededTasks}</strong>
          <small>{preview ? "Non disponible en prévisualisation" : dataUnavailable ? "Source de suivi indisponible" : "Tâches réussies dans les missions accessibles"}</small>
        </article>
        <article>
          <span>Taux de réussite</span>
          <strong>{metricsUnavailable ? "—" : completedRate}</strong>
          <small>{preview ? "Non disponible en prévisualisation" : dataUnavailable ? "Source de suivi indisponible" : terminalTasks ? "Sur les tâches réussies ou échouées accessibles" : "Aucune tâche terminée pour calculer ce taux"}</small>
        </article>
      </div>

      <div className="osr-agent-browser-toolbar">
        <div className="osr-agent-browser-filters" role="group" aria-label="Filtrer les agents">
          {agentFilters.map(([filter, agents]) => (
            <button type="button" key={filter} aria-pressed={activeFilter === filter}
              onClick={() => setActiveFilter(filter)}>
              {filter} <span>{agents.length}</span>
            </button>
          ))}
        </div>
        <div className="osr-agent-browser-view-toggle" role="group" aria-label="Mode d’affichage">
          <button type="button" aria-pressed={viewMode === "grid"} aria-label="Vue en grille"
            onClick={() => setViewMode("grid")}>▦</button>
          <button type="button" aria-pressed={viewMode === "list"} aria-label="Vue en liste"
            onClick={() => setViewMode("list")}>☷</button>
        </div>
      </div>

      <div className={`osr-agent-browser-layout${viewMode === "list" ? " is-list" : ""}`}>
        <section className="osr-agent-browser-roster" aria-label="Agents disponibles">
          <div className="osr-agent-browser-roster-heading">
            <div><span>ÉQUIPE OSR-AI</span><h2>Vos spécialistes</h2></div>
            <small>{visibleAgents.length} agents</small>
          </div>
          <div className="osr-agent-directory-grid">
            {visibleAgents.map((agentId) => {
              const agentTasks = snapshots.flatMap(({ supervision }) =>
                supervision.tasks.filter((task) =>
                  agentId === "jarvis" || task.agent?.profileKey === agentId,
                ),
              );
              return (
                <DirectoryCard
                  key={agentId}
                  agentId={agentId}
                  selected={selectedAgent === agentId}
                  taskCount={agentTasks.length}
                  taskCountUnavailable={metricsUnavailable}
                  onOpen={setSelectedAgent}
                />
              );
            })}
          </div>
        </section>

        <aside className="osr-agent-browser-detail" aria-label={`Détails de ${currentIdentity.name}`}>
          <header className="osr-agent-browser-detail-header">
            <div className="osr-agent-browser-detail-portrait">
              <Image src={currentIdentity.portrait} alt={`Portrait de ${currentIdentity.name}`}
                fill sizes="68px" unoptimized />
            </div>
            <div>
              <span className="osr-agent-directory-heading-label">{currentIdentity.specialty}</span>
              <h2>{currentIdentity.name}</h2>
              <p>{currentIdentity.role}</p>
              {selectedAgent !== "jarvis" && <span className={`osr-directory-status${AGENT_PROFILES[selectedAgent].availabilityLabel ? " is-config-required" : ""}`}>
                <span aria-hidden="true" />
                {AGENT_PROFILES[selectedAgent].availabilityLabel ?? "Disponibilité non mesurée"}
              </span>}
            </div>
          </header>
          <p className="osr-agent-browser-detail-summary">{currentIdentity.summary}</p>
          <div className="osr-agent-browser-detail-actions">
            <button type="button" onClick={() => setDetailAgent(selectedAgent)}>Profil détaillé <span aria-hidden="true">↗</span></button>
            <button type="button" onClick={() => onOpenWorkspace(selectedAgent, currentIdentity)}>Ouvrir l’espace <span aria-hidden="true">↗</span></button>
          </div>

          <div className="osr-agent-browser-tabs" role="tablist" aria-label={`Informations sur ${currentIdentity.name}`}>
            {(["Conversation", "Tâches", "Projets", "Données"] as const).map((tab) => (
              <button type="button" role="tab" id={`agent-directory-tab-${tab}`}
                aria-selected={activeTab === tab} aria-controls="agent-directory-tab-panel"
                key={tab} onClick={() => setActiveTab(tab)}>{tab}</button>
            ))}
          </div>

          <section className="osr-agent-browser-tab-panel" id="agent-directory-tab-panel"
            role="tabpanel" aria-labelledby={`agent-directory-tab-${activeTab}`}>
            {activeTab === "Conversation" && (
              <div className="osr-agent-browser-conversation">
                <div className="osr-agent-browser-panel-heading">
                  <div><span>ESPACE DE TRAVAIL</span><h3>Conversation</h3></div>
                  {isSending && <small role="status">Envoi en cours…</small>}
                </div>
                <p className="osr-agent-browser-history-note">
                  Historique de cette session uniquement ; il n’est pas conservé après rechargement. Les horodatages ne sont pas disponibles.
                </p>
                {conversation.length ? (
                  <div className="osr-agent-browser-messages" aria-live="polite">
                    {conversation.map((message, index) => (
                      <article className={`osr-agent-browser-message is-${message.role}`} key={`${message.role}-${index}`}>
                        <span>{message.role === "user"
                          ? "VOUS"
                          : message.selectedAgents?.length
                            ? message.selectedAgents.map((id) => identities[id].name).join(" · ")
                            : "OSR-AI · BUSINESS BRAIN"}
                        </span>
                        {message.role === "assistant"
                          ? <ChatMarkdown content={message.content} />
                          : <p>{message.content}</p>}
                        {message.humanApprovalRequired && <small>Validation humaine requise avant toute action externe.</small>}
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="osr-agent-browser-empty">
                    {isPreview
                      ? "Aucune conversation enregistrée. La conversation est désactivée en prévisualisation."
                      : "Aucune conversation enregistrée dans cette session. Saisissez une demande pour la poursuivre dans l’espace de travail."}
                  </p>
                )}
                {suggestions.length > 0 && (
                  <div className="osr-agent-browser-suggestions">
                    <span>ACTIONS RAPIDES · PRÉPARER UNE DEMANDE</span>
                    {suggestions.map((suggestion) => (
                      <button type="button" key={suggestion} disabled={isPreview || isSending}
                        onClick={() => onDraftChange(selectedAgent, suggestion)}>{suggestion}</button>
                    ))}
                  </div>
                )}
                <form className="osr-agent-browser-composer" onSubmit={(event) => {
                  event.preventDefault();
                  onOpenWorkspace(selectedAgent, currentIdentity, draft.trim());
                }}>
                  <textarea aria-label={`Demande à ${currentIdentity.name}`} value={draft}
                    disabled={isPreview || isSending}
                    placeholder={isPreview ? "Conversation désactivée en prévisualisation" : "Décrivez votre demande…"}
                    onChange={(event) => onDraftChange(selectedAgent, event.target.value)} />
                  <button type="submit" disabled={isPreview || isSending || !draft.trim()}>
                    Continuer dans l’espace de travail <span aria-hidden="true">↗</span>
                  </button>
                </form>
                {isPreview && <p className="osr-agent-browser-preview-note">Les actions réelles sont désactivées en prévisualisation.</p>}
              </div>
            )}

            {activeTab === "Tâches" && (
              <div className="osr-agent-browser-records">
                <div className="osr-agent-browser-panel-heading"><div><span>SUIVI RÉEL</span><h3>Tâches accessibles</h3></div></div>
                {(loading || detailLoading) ? <p role="status">Chargement du suivi…</p>
                  : error ? <p role="alert">Suivi des tâches indisponible. {error}</p>
                    : taskRecords.length ? taskRecords.map(({ mission, task }) => (
                      <article className="osr-agent-browser-record" key={`${mission.workspaceId}:${mission.id}:${task.id}`}>
                        <span className={`osr-agent-browser-task-status is-${task.status}`}>{taskLabels[task.status]}</span>
                        <strong>{task.description}</strong>
                        <small>{mission.objective || mission.request}</small>
                      </article>
                    )) : <p className="osr-agent-browser-empty">Aucune tâche attribuée accessible pour cet agent.</p>}
                {detailError && <p className="osr-agent-browser-data-warning" role="alert">{detailError}</p>}
              </div>
            )}

            {activeTab === "Projets" && (
              <div className="osr-agent-browser-records">
                <div className="osr-agent-browser-panel-heading"><div><span>MISSION CONTROL</span><h3>Missions accessibles</h3></div>
                  <button type="button" onClick={onOpenMissions}>Ouvrir ↗</button></div>
                <p className="osr-agent-browser-history-note">Aucun registre Projets distinct n’est connecté ; les missions accessibles sont affichées comme source de suivi existante.</p>
                {(loading || detailLoading) ? <p role="status">Chargement des missions…</p>
                  : error ? <p role="alert">Missions indisponibles. {error}</p>
                    : relevantMissions.length ? relevantMissions.map((mission) => (
                      <article className="osr-agent-browser-record" key={`${mission.workspaceId}:${mission.id}`}>
                        <span className={`osr-agent-browser-task-status is-${mission.lifecycle}`}>{missionLabels[mission.lifecycle]}</span>
                        <strong>{mission.objective || mission.request}</strong>
                        <small>Créée le {dateLabel(mission.createdAt)} · Échéance : {mission.dueAt ? dateLabel(mission.dueAt) : "Non définie"}</small>
                      </article>
                    )) : <p className="osr-agent-browser-empty">Aucune mission accessible pour cet agent.</p>}
                {detailError && <p className="osr-agent-browser-data-warning" role="alert">{detailError}</p>}
              </div>
            )}

            {activeTab === "Données" && (
              <div className="osr-agent-browser-records">
                <div className="osr-agent-browser-panel-heading"><div><span>SOURCES &amp; MESURES</span><h3>Données métier</h3></div></div>
                {currentIdentity.metrics.map(([label, source, status]) => (
                  <article className="osr-agent-browser-record" key={label}>
                    <strong>{label}</strong>
                    <small>{source} · {status}</small>
                  </article>
                ))}
                <p className="osr-agent-browser-data-warning">
                  Les données métier de cette spécialité ne sont pas connectées. Les mesures de disponibilité sont également indisponibles.
                </p>
              </div>
            )}
          </section>
        </aside>
      </div>

      <p className="osr-agent-directory-note">
        Les six profils officiels sont affichés. Les actions sensibles restent soumises à validation humaine.
      </p>
    </section>
  );
}
