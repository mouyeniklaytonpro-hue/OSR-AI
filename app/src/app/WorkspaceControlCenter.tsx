"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { AGENT_IDS, type AgentId } from "@/lib/agents";
import { agentPresentation } from "@/lib/agent-presentation";
import { serverErrorReference } from "@/lib/mission-interface";

type MissionStatus = "pending" | "running" | "awaiting_approval";

interface MissionItem {
  id: string;
  request: string;
  objective: string | null;
  status: MissionStatus;
  createdAt: string;
  agentId: AgentId;
}

interface ApprovalItem {
  id: string;
  missionId: string;
  request: string;
  reason: string;
  createdAt: string;
  agentId: AgentId;
}

interface ControlCenterData {
  missions: MissionItem[];
  openMissionCounts: Partial<Record<AgentId, number>>;
  pendingApprovalCounts: Partial<Record<AgentId, number>>;
  pendingApprovals: ApprovalItem[];
  availability: {
    missionPriority: false;
    missionDueDate: false;
    unreadNotifications: false;
    integrations: false;
    automations: false;
  };
}

interface WorkspaceControlCenterProps {
  selectedAgent: AgentId | null;
}

export function AgentSelector({ selectedAgent, onSelectAgent }: {
  selectedAgent: AgentId | null;
  onSelectAgent: (agentId: AgentId) => void;
}) {
  return <section className="osr-agent-selector" aria-label="Choisir un agent IA">
    <div className="osr-agent-selector-list">
      {AGENT_IDS.map((agentId) => {
        const presentation = agentPresentation[agentId];
        return <button key={agentId} type="button" className="osr-agent-selector-item"
          aria-pressed={selectedAgent === agentId} onClick={() => onSelectAgent(agentId)}>
          <Image src={presentation.portrait} alt="" width={46} height={46} />
          <span>{presentation.firstName}</span>
        </button>;
      })}
    </div>
  </section>;
}

function JarvisExecutivePanel({
  data,
  loading,
}: {
  data: ControlCenterData | null;
  loading: boolean;
}) {
  const colleagues = AGENT_IDS.filter((agentId) => agentId !== "jarvis");

  return (
    <section className="osr-control-module osr-jarvis-executive">
      <div className="osr-control-module-heading">
        <div>
          <span className="osr-control-eyebrow">AGENT 06 · NIVEAU 3</span>
          <h3>Briefing exécutif</h3>
        </div>
        <span className="osr-control-unavailable">Connecteurs absents</span>
      </div>
      <p className="osr-jarvis-briefing">
        {loading
          ? "Chargement des missions de votre espace…"
          : data
            ? `${data.openMissionCounts.jarvis ?? 0} mission(s) ouverte(s) et ${data.pendingApprovalCounts.jarvis ?? 0} validation(s) en attente pour Jarvis.`
            : "Les missions exécutives ne sont pas disponibles."}
      </p>

      <div className="osr-jarvis-workspace-group">
        <h4>Coordination des agents</h4>
        <ul className="osr-jarvis-agent-status">
          {colleagues.map((agentId) => (
            <li key={agentId}>
              <span>{agentPresentation[agentId].firstName}</span>
              <span>
                {loading
                  ? "…"
                  : data
                    ? `${data.openMissionCounts[agentId] ?? 0} mission(s) ouverte(s)`
                    : "Données indisponibles"}
              </span>
            </li>
          ))}
        </ul>
        <p>
          Compteurs issus des missions du tenant actif; aucune disponibilité
          individuelle n’est enregistrée.
        </p>
      </div>

      <div className="osr-jarvis-workspace-group">
        <h4>Connecteurs</h4>
        <ul className="osr-jarvis-integrations">
          <li>Google Calendar <span>Indisponible</span></li>
          <li>Gmail <span>Indisponible</span></li>
          <li>Google Drive <span>Indisponible</span></li>
          <li>Google Meet <span>Indisponible</span></li>
          <li>Voix <span>Non implémentée</span></li>
        </ul>
        <p>
          Une réunion nécessiterait une autorisation explicite; Jarvis resterait
          silencieux et ne prendrait que des notes consenties.
        </p>
      </div>

      <div className="osr-jarvis-workspace-group">
        <h4>Mémoire et permissions</h4>
        <p>
          Le journal de décisions et la mémoire exécutive privée ne sont pas
          enregistrés. Les accès restent ceux du tenant et du rôle utilisateur;
          Jarvis ne peut pas les élargir.
        </p>
      </div>
    </section>
  );
}

function isAgentId(value: unknown): value is AgentId {
  return (
    typeof value === "string" &&
    (AGENT_IDS as readonly string[]).includes(value)
  );
}

function isControlCenterData(value: unknown): value is ControlCenterData {
  if (typeof value !== "object" || value === null) return false;
  const data = value as Record<string, unknown>;
  return (
    Array.isArray(data.missions) &&
    typeof data.openMissionCounts === "object" &&
    data.openMissionCounts !== null &&
    typeof data.pendingApprovalCounts === "object" &&
    data.pendingApprovalCounts !== null &&
    data.missions.every(
      (item) =>
        typeof item === "object" &&
        item !== null &&
        typeof item.id === "string" &&
        typeof item.request === "string" &&
        (typeof item.objective === "string" || item.objective === null) &&
        (item.status === "pending" ||
          item.status === "running" ||
          item.status === "awaiting_approval") &&
        typeof item.createdAt === "string" &&
        isAgentId(item.agentId),
    ) &&
    Array.isArray(data.pendingApprovals) &&
    data.pendingApprovals.every(
      (item) =>
        typeof item === "object" &&
        item !== null &&
        typeof item.id === "string" &&
        typeof item.missionId === "string" &&
        typeof item.request === "string" &&
        typeof item.reason === "string" &&
        typeof item.createdAt === "string" &&
        isAgentId(item.agentId),
    )
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function missionStatusLabel(status: MissionStatus) {
  switch (status) {
    case "pending":
      return "En attente";
    case "running":
      return "En cours";
    case "awaiting_approval":
      return "Validation requise";
  }
}

export default function WorkspaceControlCenter({
  selectedAgent,
}: WorkspaceControlCenterProps) {
  const [data, setData] = useState<ControlCenterData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expandedItem, setExpandedItem] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function loadControlCenter() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch("/api/workspace/control-center", {
          signal: controller.signal,
          cache: "no-store",
        });
        const payload: unknown = await response.json();
        if (!response.ok) {
          const message =
            typeof payload === "object" &&
            payload !== null &&
            "error" in payload &&
            typeof payload.error === "string"
              ? payload.error
              : "Impossible de charger le centre de pilotage.";
          const reference = serverErrorReference(payload);
          throw new Error(`${message}${reference ? ` Référence : ${reference}.` : ""}`);
        }
        if (!isControlCenterData(payload)) {
          throw new Error("Les données du centre de pilotage sont invalides.");
        }
        setData(payload);
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Impossible de charger le centre de pilotage.",
          );
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadControlCenter();
    return () => controller.abort();
  }, []);

  const selectedMissions = selectedAgent
    ? (data?.missions.filter((mission) => mission.agentId === selectedAgent) ?? [])
    : [];
  const selectedApprovals = selectedAgent
    ? (data?.pendingApprovals.filter(
        (approval) => approval.agentId === selectedAgent,
      ) ?? [])
    : [];
  const selectedApprovalCount = selectedAgent
    ? (data?.pendingApprovalCounts[selectedAgent] ?? 0)
    : 0;
  const selectedMissionCount = selectedAgent
    ? (data?.openMissionCounts[selectedAgent] ?? 0)
    : 0;

  return (
    <aside className="osr-control-column" aria-label="Centre de pilotage">
      {selectedAgent === "jarvis" && (
        <JarvisExecutivePanel data={data} loading={loading} />
      )}
      <section className="osr-control-module" aria-labelledby="osr-control-heading">
        <div className="osr-control-module-heading">
          <div>
            <span className="osr-control-eyebrow">PILOTAGE PAR AGENT</span>
            <h3 id="osr-control-heading">
              {selectedAgent
                ? agentPresentation[selectedAgent].name
                : "Choisissez un agent"}
            </h3>
          </div>
          {selectedAgent && (
            <Image
              className="osr-control-agent-avatar"
              src={agentPresentation[selectedAgent].portrait}
              alt=""
              width={42}
              height={42}
            />
          )}
        </div>

        {error && <p className="osr-control-error" role="alert">{error}</p>}

        <section className="osr-control-section" aria-labelledby="osr-priorities-heading">
          <div className="osr-control-section-heading">
            <h4 id="osr-priorities-heading">Tâches prioritaires</h4>
            {selectedAgent && (
              <span className="osr-control-count">
                {loading ? "…" : data ? selectedMissionCount : "—"}
              </span>
            )}
          </div>

          <div className="osr-control-metrics" aria-label="État des notifications">
            <div>
              <span>Urgences</span>
              <strong>Non suivies</strong>
            </div>
            <div>
              <span>Non lues</span>
              <strong>Indisponible</strong>
            </div>
            <div>
              <span>Approbations</span>
              <strong>{loading ? "…" : data ? selectedApprovalCount : "—"}</strong>
            </div>
          </div>

          {!selectedAgent ? (
            <p className="osr-control-empty">
              Sélectionnez un agent pour consulter ses missions et validations.
            </p>
          ) : loading ? (
            <p className="osr-control-empty" role="status">Chargement des données de l’espace…</p>
          ) : error ? null : (
            <>
              <p className="osr-control-data-note">
                Les données actuelles ne contiennent ni niveau de priorité ni échéance.
                Les missions ne peuvent donc pas être qualifiées d’urgentes.
              </p>

              {selectedApprovals.length > 0 && (
                <div className="osr-control-list-section">
                  <h5>Validations nécessaires</h5>
                  {selectedApprovals.map((approval) => (
                    <button
                      className="osr-control-task"
                      key={approval.id}
                      type="button"
                      aria-expanded={expandedItem === approval.id}
                      onClick={() =>
                        setExpandedItem(
                          expandedItem === approval.id ? null : approval.id,
                        )
                      }
                    >
                      <span className="osr-control-task-topline">
                        <span className="osr-control-status is-approval">
                          Validation requise
                        </span>
                        <time dateTime={approval.createdAt}>
                          {formatDate(approval.createdAt)}
                        </time>
                      </span>
                      <strong>{approval.request}</strong>
                      {expandedItem === approval.id && (
                        <span className="osr-control-task-detail">
                          {approval.reason}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}

              <div className="osr-control-list-section">
                <h5>Missions ouvertes</h5>
                {selectedMissions.length === 0 ? (
                  <p className="osr-control-empty">
                    Aucune mission ouverte enregistrée pour cet agent.
                  </p>
                ) : (
                  selectedMissions.map((mission) => (
                    <button
                      className="osr-control-task"
                      key={`${mission.id}:${mission.agentId}`}
                      type="button"
                      aria-expanded={expandedItem === mission.id}
                      onClick={() =>
                        setExpandedItem(
                          expandedItem === mission.id ? null : mission.id,
                        )
                      }
                    >
                      <span className="osr-control-task-topline">
                        <span className={`osr-control-status is-${mission.status}`}>
                          {missionStatusLabel(mission.status)}
                        </span>
                        <time dateTime={mission.createdAt}>
                          {formatDate(mission.createdAt)}
                        </time>
                      </span>
                      <strong>{mission.objective || mission.request}</strong>
                      {expandedItem === mission.id && (
                        <span className="osr-control-task-detail">
                          {mission.objective
                            ? `${mission.request} · ${mission.objective}`
                            : mission.request}
                        </span>
                      )}
                    </button>
                  ))
                )}
              </div>
            </>
          )}
        </section>

        <section className="osr-control-section" aria-labelledby="osr-integrations-heading">
          <div className="osr-control-section-heading">
            <h4 id="osr-integrations-heading">Intégrations</h4>
            <span className="osr-control-unavailable">Non connectées</span>
          </div>
          <p className="osr-control-empty">
            Aucun registre d’intégrations par agent n’est disponible dans cet espace.
          </p>
        </section>

        <section className="osr-control-section" aria-labelledby="osr-automations-heading">
          <div className="osr-control-section-heading">
            <h4 id="osr-automations-heading">Automatisations</h4>
            <span className="osr-control-unavailable">Indisponibles</span>
          </div>
          <p className="osr-control-empty">
            Aucun workflow ni état d’automatisation n’est enregistré.
          </p>
        </section>
      </section>

    </aside>
  );
}
