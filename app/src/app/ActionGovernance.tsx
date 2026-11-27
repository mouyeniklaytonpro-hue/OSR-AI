"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  EXTERNAL_ACTION_CATALOG,
  EXTERNAL_ACTION_LEVEL_LABELS,
  EXTERNAL_ACTION_STATUS_LABELS,
} from "@/lib/external-action-catalog";

interface WorkspaceOption {
  id: string;
  name: string;
}

interface AgentOption {
  workspaceId: string;
  workspaceAgentId: string;
  profileKey: string;
  name: string;
}

interface Grant {
  id: string;
  workspaceId: string;
  workspaceAgentId: string;
  agentProfile: string;
  currentAgentProfile: string;
  agentName: string;
  integration: string;
  service: string;
  operation: string;
  level: "read" | "prepare" | "write" | "sensitive";
  grantedByUserId: string;
  createdAt: string;
  revokedAt: string | null;
}

interface Approval {
  id: string;
  workspaceId: string;
  missionId: string;
  agentRunId: string;
  agentProfile: string;
  integration: string;
  service: string;
  operation: string;
  level: "sensitive";
  parameters: Record<string, unknown>;
  payloadSha256: string;
  status: keyof typeof EXTERNAL_ACTION_STATUS_LABELS;
  executionOutcome: string;
  requestedByUserId: string;
  requesterName: string;
  decidedByUserId: string | null;
  deciderName: string | null;
  deciderRole: string | null;
  deciderPermissions: string[];
  decisionNote: string | null;
  createdAt: string;
  expiresAt: string;
  consumedAt: string | null;
}

interface GovernanceEvent {
  id: string;
  approvalId: string | null;
  actorKind: "human" | "agent" | "system";
  actorUserId: string | null;
  actorAgentProfile: string | null;
  action: string;
  outcome: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

interface Connection {
  id: string;
  email: string;
  scopes: string[];
  status: "active" | "reauth_required" | "revoked" | "error";
  connectedAt: string;
  revokedAt: string | null;
}

interface GovernanceSnapshot {
  integrationsEnabled: false;
  grants: Grant[];
  approvals: Approval[];
  events: GovernanceEvent[];
  connections: Connection[];
  agents: AgentOption[];
}

function isSnapshot(value: unknown): value is GovernanceSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const data = value as Record<string, unknown>;
  return data.integrationsEnabled === false &&
    Array.isArray(data.grants) &&
    Array.isArray(data.approvals) &&
    Array.isArray(data.events) &&
    Array.isArray(data.connections) &&
    Array.isArray(data.agents);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function operationLabel(service: string, operation: string) {
  const names: Record<string, string> = {
    "gmail.create_draft": "Préparer un brouillon Gmail",
    "gmail.send": "Envoyer un email",
    "calendar.create_event": "Créer un événement Calendar",
    "calendar.update_event": "Modifier un événement Calendar",
    "drive.create_file": "Créer un fichier Drive",
    "drive.update_file": "Modifier un fichier Drive",
    "drive.delete_file": "Supprimer un fichier Drive",
    "docs.create_file": "Créer un document Docs",
    "docs.update_file": "Modifier un document Docs",
    "docs.delete_file": "Supprimer un document Docs",
    "sheets.create_file": "Créer une feuille Sheets",
    "sheets.update_file": "Modifier une feuille Sheets",
    "sheets.delete_file": "Supprimer une feuille Sheets",
    "slides.create_file": "Créer une présentation Slides",
    "slides.update_file": "Modifier une présentation Slides",
    "slides.delete_file": "Supprimer une présentation Slides",
    "meet.create_meeting": "Créer une réunion Meet",
  };
  return names[`${service}.${operation}`] ?? `${service} · ${operation}`;
}

async function responseMessage(response: Response) {
  const payload: unknown = await response.json().catch(() => null);
  if (typeof payload === "object" && payload !== null &&
      "error" in payload && typeof payload.error === "string") {
    const reference = "reference" in payload && typeof payload.reference === "string"
      ? ` Référence : ${payload.reference}.`
      : "";
    return `${payload.error}${reference}`;
  }
  return `La requête a échoué (HTTP ${response.status}).`;
}

export default function ActionGovernance({
  canManage,
  workspaces,
}: {
  canManage: boolean;
  workspaces: WorkspaceOption[];
}) {
  const [snapshot, setSnapshot] = useState<GovernanceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [workspaceId, setWorkspaceId] = useState(workspaces[0]?.id ?? "");
  const [workspaceAgentId, setWorkspaceAgentId] = useState("");
  const [service, setService] = useState("gmail");
  const [operation, setOperation] = useState("send");
  const [statusFilter, setStatusFilter] = useState("all");

  const descriptors = useMemo(
    () => EXTERNAL_ACTION_CATALOG.filter((item) => item.service === service),
    [service],
  );
  const visibleAgents = useMemo(
    () => snapshot?.agents.filter((agent) => agent.workspaceId === workspaceId) ?? [],
    [snapshot, workspaceId],
  );
  const selectedWorkspaceAgentId = visibleAgents.some(
    (agent) => agent.workspaceAgentId === workspaceAgentId,
  ) ? workspaceAgentId : visibleAgents[0]?.workspaceAgentId ?? "";
  const selectedOperation = descriptors.some((item) => item.operation === operation)
    ? operation
    : descriptors[0]?.operation ?? "";
  const visibleApprovals = snapshot?.approvals.filter((approval) =>
    statusFilter === "all" || approval.status === statusFilter,
  ) ?? [];

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/workspace/action-governance", {
        cache: "no-store",
      });
      if (!response.ok) throw new Error(await responseMessage(response));
      const value: unknown = await response.json();
      if (!isSnapshot(value)) throw new Error("La réponse de gouvernance est invalide.");
      setSnapshot(value);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Impossible de charger la gouvernance.");
      setSnapshot(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!canManage) return;
    const controller = new AbortController();
    void fetch("/api/workspace/action-governance", {
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error(await responseMessage(response));
      const value: unknown = await response.json();
      if (!isSnapshot(value)) throw new Error("La réponse de gouvernance est invalide.");
      setSnapshot(value);
    }).catch((loadError: unknown) => {
      if (!controller.signal.aborted) {
        setError(loadError instanceof Error ? loadError.message : "Impossible de charger la gouvernance.");
        setSnapshot(null);
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [canManage]);

  async function post(action: string, values: Record<string, string>) {
    setBusy(action);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/workspace/action-governance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ...values }),
      });
      if (!response.ok) throw new Error(await responseMessage(response));
      setNotice("La décision a été enregistrée.");
      await reload();
    } catch (postError) {
      setError(postError instanceof Error ? postError.message : "La décision n’a pas été enregistrée.");
    } finally {
      setBusy("");
    }
  }

  if (!canManage) {
    return (
      <section className="osr-action-governance">
        <span className="osr-integrations-kicker">GOUVERNANCE</span>
        <h2>Autorisations et approbations</h2>
        <p>Cette vue est réservée aux propriétaires et administrateurs de l’entreprise.</p>
      </section>
    );
  }

  return (
    <section className="osr-action-governance" aria-labelledby="osr-action-governance-title">
      <header className="osr-integrations-heading osr-action-governance-heading">
        <div>
          <span className="osr-integrations-kicker">CONTRÔLE HUMAIN · JOURNALISÉ</span>
          <h2 id="osr-action-governance-title">Autorisations et approbations</h2>
          <p>
            Les décisions sont liées à un tenant, un agent, un run et au contenu exact.
            Une approbation ne remplace jamais l’autorisation active.
          </p>
        </div>
        <span className="osr-action-governance-disabled">Exécution externe désactivée</span>
      </header>

      {error && <p className="osr-action-governance-error" role="alert">{error}</p>}
      {notice && <p className="osr-action-governance-notice" role="status">{notice}</p>}

      <section className="osr-action-governance-card" aria-labelledby="osr-action-grants-title">
        <div className="osr-action-governance-card-heading">
          <div>
            <h3 id="osr-action-grants-title">Autorisations explicites par agent</h3>
            <p>Aucun droit n’est accordé par défaut. Lecture, préparation, écriture et opérations sensibles sont distinctes.</p>
          </div>
        </div>
        <div className="osr-action-governance-form">
          <label>
            Espace
            <select value={workspaceId} onChange={(event) => setWorkspaceId(event.target.value)} disabled={!workspaces.length}>
              {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
            </select>
          </label>
          <label>
            Agent
            <select value={selectedWorkspaceAgentId} onChange={(event) => setWorkspaceAgentId(event.target.value)} disabled={!visibleAgents.length}>
              {visibleAgents.map((agent) => <option key={agent.workspaceAgentId} value={agent.workspaceAgentId}>{agent.name}</option>)}
            </select>
          </label>
          <label>
            Intégration
            <select value="google" disabled aria-label="Intégration Google, désactivée"><option value="google">Google (désactivé)</option></select>
          </label>
          <label>
            Service
            <select value={service} onChange={(event) => setService(event.target.value)}>
              {[...new Set(EXTERNAL_ACTION_CATALOG.map((item) => item.service))].map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>
          <label>
            Opération
            <select value={selectedOperation} onChange={(event) => setOperation(event.target.value)}>
              {descriptors.map((item) => (
                <option key={item.operation} value={item.operation}>
                  {operationLabel(item.service, item.operation)} · {EXTERNAL_ACTION_LEVEL_LABELS[item.level]}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={Boolean(busy) || !workspaceId || !selectedWorkspaceAgentId || !selectedOperation}
            onClick={() => void post("grant_permission", {
              workspaceId, workspaceAgentId: selectedWorkspaceAgentId,
              integration: "google", service, operation: selectedOperation,
            })}
          >
            Accorder ce droit
          </button>
        </div>
        <p className="osr-action-governance-note">
          Une permission enregistre une règle, mais ne connecte aucun compte, n’ajoute aucun scope OAuth et n’active aucun appel fournisseur.
          Une permission de lecture ne donne jamais accès à l’écriture.
        </p>
        {loading ? <p className="osr-action-governance-empty" role="status">Chargement des autorisations…</p> :
          (snapshot?.grants.length ?? 0) === 0 ? (
            <p className="osr-action-governance-empty">Aucune autorisation d’action externe enregistrée.</p>
          ) : (
            <div className="osr-action-governance-list">
              {snapshot?.grants.map((grant) => (
                <article className="osr-action-governance-row" key={grant.id}>
                  <div>
                    <strong>{grant.agentName} · {operationLabel(grant.service, grant.operation)}</strong>
                    <span>{EXTERNAL_ACTION_LEVEL_LABELS[grant.level]} · {grant.integration} · profil {grant.agentProfile} · accordée le {formatDate(grant.createdAt)}</span>
                    {grant.agentProfile !== grant.currentAgentProfile &&
                      <span role="alert">Profil modifié ({grant.currentAgentProfile}) : autorisation bloquée, révoquez-la avant d’en accorder une nouvelle.</span>}
                    {grant.revokedAt && <span>Révoquée le {formatDate(grant.revokedAt)}</span>}
                  </div>
                  {grant.revokedAt ? (
                    <span className="osr-action-governance-state">Révoquée</span>
                  ) : (
                    <button type="button" disabled={Boolean(busy)} onClick={() => void post("revoke_permission", { grantId: grant.id })}>
                      Révoquer
                    </button>
                  )}
                </article>
              ))}
            </div>
          )}
      </section>

      <section className="osr-action-governance-card" aria-labelledby="osr-action-integrations-title">
        <div className="osr-action-governance-card-heading">
          <div>
            <h3 id="osr-action-integrations-title">Intégrations connectées</h3>
            <p>Seules les connexions persistées sont affichées. Aucun connecteur ne peut être activé depuis cette vue.</p>
          </div>
        </div>
        {loading ? <p className="osr-action-governance-empty" role="status">Chargement…</p> :
          (snapshot?.connections.length ?? 0) === 0 ? (
            <p className="osr-action-governance-empty">Aucune connexion Google enregistrée.</p>
          ) : (
            <div className="osr-action-governance-list">
              {snapshot?.connections.map((connection) => (
                <article className="osr-action-governance-row" key={connection.id}>
                  <div>
                    <strong>Google · {connection.email}</strong>
                    <span>{connection.scopes.join(" · ") || "Aucun scope"} · créée le {formatDate(connection.connectedAt)}</span>
                  </div>
                  <span className={`osr-action-governance-state is-${connection.status}`}>
                    {connection.status === "active" ? "Connexion active" : connection.status}
                  </span>
                </article>
              ))}
            </div>
          )}
      </section>

      <section className="osr-action-governance-card" aria-labelledby="osr-action-approvals-title">
        <div className="osr-action-governance-card-heading">
          <div>
            <h3 id="osr-action-approvals-title">Demandes et historique</h3>
            <p>Les opérations sensibles exigent une validation humaine owner/admin distincte de l’agent.</p>
          </div>
          <label className="osr-action-governance-filter">
            État
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="all">Tous</option>
              {Object.entries(EXTERNAL_ACTION_STATUS_LABELS).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </label>
        </div>
        {loading ? <p className="osr-action-governance-empty" role="status">Chargement des demandes…</p> :
          visibleApprovals.length === 0 ? (
            <p className="osr-action-governance-empty">Aucune demande persistée pour ce filtre.</p>
          ) : (
            <div className="osr-action-governance-list">
              {visibleApprovals.map((approval) => (
                <details className="osr-action-approval" key={approval.id}>
                  <summary>
                    <span>
                      <strong>{operationLabel(approval.service, approval.operation)}</strong>
                      <small>{approval.agentProfile} · {approval.requesterName} · {formatDate(approval.createdAt)}</small>
                    </span>
                    <span className={`osr-action-governance-state is-${approval.status}`}>
                      {EXTERNAL_ACTION_STATUS_LABELS[approval.status]}
                    </span>
                  </summary>
                  <div className="osr-action-approval-detail">
                    <dl>
                      <div><dt>Intégration</dt><dd>{approval.integration} · {approval.service}</dd></div>
                      <div><dt>Demandeur</dt><dd>{approval.requesterName} · {approval.requestedByUserId}</dd></div>
                      <div><dt>Agent et exécution</dt><dd>{approval.agentProfile} · run {approval.agentRunId}</dd></div>
                      <div><dt>Expiration</dt><dd>{formatDate(approval.expiresAt)}</dd></div>
                      <div><dt>Empreinte SHA-256</dt><dd className="osr-action-hash">{approval.payloadSha256}</dd></div>
                      {approval.decidedByUserId && (
                        <div><dt>Décision humaine</dt><dd>{approval.deciderName ?? approval.decidedByUserId} · {approval.deciderRole} · {approval.deciderPermissions.join(", ")}</dd></div>
                      )}
                      {approval.decisionNote && <div><dt>Note</dt><dd>{approval.decisionNote}</dd></div>}
                    </dl>
                    <h4>Contenu exact de l’opération</h4>
                    <pre>{JSON.stringify(approval.parameters, null, 2)}</pre>
                    {approval.status === "pending" && (
                      <div className="osr-action-approval-actions">
                        <button type="button" disabled={Boolean(busy)} onClick={() => void post("approve", { approvalId: approval.id })}>Approuver</button>
                        <button type="button" disabled={Boolean(busy)} onClick={() => void post("reject", { approvalId: approval.id })}>Refuser</button>
                      </div>
                    )}
                    {approval.status === "approved" && (
                      <button type="button" disabled={Boolean(busy)} onClick={() => void post("revoke_approval", { approvalId: approval.id })}>Révoquer l’approbation inutilisée</button>
                    )}
                    {approval.status === "consumed" && (
                      <p className="osr-action-governance-note">
                        Autorisation consommée. Résultat externe : {approval.executionOutcome}. Aucun fournisseur n’est activé dans cette version.
                      </p>
                    )}
                  </div>
                </details>
              ))}
            </div>
          )}
      </section>

      <section className="osr-action-governance-card" aria-labelledby="osr-action-events-title">
        <div className="osr-action-governance-card-heading">
          <div>
            <h3 id="osr-action-events-title">Journal des validations</h3>
            <p>Événements protégés en insertion seule par RLS; les paramètres sensibles ne sont pas copiés dans le journal.</p>
          </div>
        </div>
        {loading ? <p className="osr-action-governance-empty" role="status">Chargement du journal…</p> :
          (snapshot?.events.length ?? 0) === 0 ? (
            <p className="osr-action-governance-empty">Aucun événement de gouvernance enregistré.</p>
          ) : (
            <ol className="osr-action-governance-events">
              {snapshot?.events.map((event) => (
                <li key={event.id}>
                  <span>{event.actorKind === "agent" ? event.actorAgentProfile : event.actorUserId ?? "Système"}</span>
                  <strong>{event.action} · {event.outcome}</strong>
                  <time dateTime={event.createdAt}>{formatDate(event.createdAt)}</time>
                </li>
              ))}
            </ol>
          )}
      </section>
    </section>
  );
}

