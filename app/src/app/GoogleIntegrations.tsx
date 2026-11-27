"use client";

import { useCallback, useEffect, useState } from "react";
import { AGENT_IDS, type AgentId } from "@/lib/agents";
import { agentPresentation } from "@/lib/agent-presentation";

type GoogleService = "calendar" | "gmail";
type ConnectionStatus = "active" | "reauth_required" | "revoked" | "error";
type Grant = {
  id: string;
  connectionId: string;
  agentId: string;
  service: GoogleService;
  operation: string;
  createdAt: string;
  revokedAt: string | null;
};
type Connection = {
  id: string;
  email: string;
  scopes: string[];
  status: ConnectionStatus;
  connectedAt: string;
  lastVerifiedAt: string | null;
  revokedAt: string | null;
  lastErrorCode: string | null;
  revocationState: "not_required" | "pending" | "confirmed" | "expired";
  revocationExpiresAt: string | null;
};
type AuditEntry = {
  action: string;
  outcome: string;
  errorCode: string | null;
  createdAt: string;
  service: GoogleService | null;
  operation: string | null;
  agentId: string | null;
};
type Snapshot = {
  configured: boolean;
  configuration: { oauthClient: boolean; tokenEncryption: boolean };
  availableServices: GoogleService[];
  requiredScopes: Record<GoogleService, string>;
  connections: Connection[];
  grants: Grant[];
  audit: AuditEntry[];
};

const services: { id: GoogleService; title: string; scope: string; description: string }[] = [
  {
    id: "calendar",
    title: "Google Calendar",
    scope: "https://www.googleapis.com/auth/calendar.events.readonly",
    description: "Consultation en lecture seule des événements à venir.",
  },
  {
    id: "gmail",
    title: "Gmail",
    scope: "https://www.googleapis.com/auth/gmail.readonly",
    description: "Lecture des messages et métadonnées uniquement. Aucun envoi.",
  },
];

const operations: Record<GoogleService, readonly string[]> = {
  calendar: ["list", "read"],
  gmail: ["list", "read"],
};

function isSnapshot(value: unknown): value is Snapshot {
  if (typeof value !== "object" || value === null) return false;
  const data = value as Record<string, unknown>;
  return typeof data.configured === "boolean" &&
    typeof data.configuration === "object" && data.configuration !== null &&
    Array.isArray(data.connections) && Array.isArray(data.grants) &&
    Array.isArray(data.audit);
}

async function fetchSnapshot(): Promise<Snapshot> {
  const response = await fetch("/api/integrations/google", { cache: "no-store" });
  const payload: unknown = await response.json();
  if (!response.ok) {
    const message = typeof payload === "object" && payload !== null &&
      "error" in payload && typeof payload.error === "string"
      ? payload.error
      : "Impossible de charger les intégrations Google.";
    const reference = typeof payload === "object" && payload !== null &&
      "reference" in payload && typeof payload.reference === "string"
      ? payload.reference
      : "";
    throw new Error(`${message}${reference ? ` Référence : ${reference}.` : ""}`);
  }
  if (!isSnapshot(payload)) throw new Error("La réponse des intégrations est invalide.");
  return payload;
}

function statusLabel(status: ConnectionStatus) {
  switch (status) {
    case "active": return "Connecté";
    case "reauth_required": return "Autorisation expirée";
    case "revoked": return "Révoqué";
    case "error": return "Erreur de connexion";
  }
}

function formatDate(value: string | null) {
  return value
    ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value))
    : "Jamais";
}

export default function GoogleIntegrations() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [connectingService, setConnectingService] = useState<GoogleService | null>(null);
  const [agentByService, setAgentByService] = useState<Record<string, AgentId>>({});
  const [operationByService, setOperationByService] = useState<Record<string, string>>({});

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setSnapshot(await fetchSnapshot());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Erreur de chargement.");
      setSnapshot(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const url = new URL(window.location.href);
    const result = url.searchParams.get("integration");
    const oauthNotice = result === "google_connected"
      ? "Le compte Google a été autorisé et vérifié."
      : result === "oauth_cancelled"
        ? "La connexion Google a été annulée."
        : result?.startsWith("oauth_error_")
          ? `Échec OAuth. Référence : ${result.slice("oauth_error_".length)}`
          : result
            ? "La connexion Google n’a pas abouti. Vérifiez la configuration et réessayez."
            : "";
    if (result) {
      url.searchParams.delete("integration");
      window.history.replaceState(null, "", url);
    }
    void fetchSnapshot().then((data) => {
      if (active) {
        setSnapshot(data);
        if (oauthNotice) setNotice(oauthNotice);
      }
    }).catch((loadError: unknown) => {
      if (active) {
        setError(loadError instanceof Error ? loadError.message : "Erreur de chargement.");
        if (oauthNotice) setNotice(oauthNotice);
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  async function postAction(action: string, values: Record<string, string>) {
    setBusy(action);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/integrations/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...values }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message = typeof payload === "object" && payload !== null &&
          "error" in payload && typeof payload.error === "string"
          ? payload.error
          : "L’action n’a pas pu aboutir.";
        const reference = typeof payload === "object" && payload !== null &&
          "reference" in payload && typeof payload.reference === "string"
          ? payload.reference
          : "";
        throw new Error(`${message}${reference ? ` Référence : ${reference}.` : ""}`);
      }
      if (action === "test_connection") {
        setNotice("La connexion Google a été testée avec succès.");
      } else if (action === "revoke_connection") {
        const remote = typeof payload === "object" && payload !== null &&
          "remoteRevocation" in payload && payload.remoteRevocation === "pending";
        setNotice(remote
          ? "Accès local révoqué. La révocation distante doit être traitée manuellement."
          : "Accès local révoqué. Aucun jeton n’était disponible pour la révocation distante.");
      } else if (action === "retry_revocation") {
        const remote = typeof payload === "object" && payload !== null && "remoteRevocation" in payload
          ? payload.remoteRevocation : null;
        setNotice(remote === "confirmed" ? "Révocation distante confirmée." :
          remote === "expired" ? "Délai expiré : jeton supprimé sans confirmation distante." :
            "Révocation distante en attente. Réessayez avant l’échéance.");
      } else {
        setNotice(action === "grant" ? "Autorisation de l’agent enregistrée." : "Autorisation révoquée.");
      }
      await reload();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "L’action a échoué.");
    } finally {
      setBusy("");
    }
  }

  function startConnection(service: GoogleService) {
    setConnectingService(service);
    const form = document.createElement("form");
    form.method = "POST";
    form.action = "/api/integrations/google/start";
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = "service";
    input.value = service;
    form.append(input);
    document.body.append(form);
    form.submit();
  }

  return (
    <section className="osr-integrations-page" aria-labelledby="google-integrations-title">
      <header className="osr-integrations-heading">
        <div>
          <span className="osr-command-eyebrow">ACCÈS EXTERNES · ENTREPRISE ACTIVE</span>
          <h2 id="google-integrations-title">Centre des intégrations</h2>
          <p>Chaque autorisation est isolée par entreprise et accordée explicitement aux agents.</p>
        </div>
        <button type="button" onClick={() => void reload()} disabled={loading}>
          {loading ? "Actualisation…" : "Actualiser"}
        </button>
      </header>

      {notice && <p className="osr-integrations-notice" role="status">{notice}</p>}
      {error && <p className="osr-integrations-error" role="alert">{error}</p>}
      <p className="osr-integrations-warning" role="status">
        L’accès Google des agents et le test de connexion sont désactivés tant que leur sécurité n’est pas validée.
      </p>

      {loading && !snapshot ? <p className="osr-integrations-state">Chargement des intégrations…</p> :
        snapshot && <>
          {!snapshot.configured && <div className="osr-integrations-warning" role="status">
            Configuration serveur incomplète. Client OAuth : {snapshot.configuration.oauthClient ? "configuré" : "non configuré"} ·
            Chiffrement des jetons : {snapshot.configuration.tokenEncryption ? "configuré" : "non configuré"}.
            Renseignez GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET et GOOGLE_TOKEN_ENCRYPTION_KEY.
          </div>}
          <div className="osr-google-service-grid">
            {services.map((service) => {
              const serviceConnections = snapshot.connections.filter((connection) =>
                connection.scopes.includes(service.scope));
              const activeConnection = serviceConnections.find((connection) => connection.status === "active");
              const serviceState = connectingService === service.id
                ? "Connexion en cours"
                : !snapshot.configured
                ? "Non configuré"
                : activeConnection
                  ? "Connecté"
                  : serviceConnections.some((connection) => connection.status === "reauth_required")
                    ? "Autorisation expirée"
                    : serviceConnections.some((connection) => connection.status === "error")
                      ? "Erreur de connexion"
                      : "Non connecté";
              return <article className="osr-google-service-card" key={service.id}>
                <div className="osr-google-service-head">
                  <div><span className="osr-integrations-kicker">GOOGLE WORKSPACE</span><h3>{service.title}</h3></div>
                  <span className={`osr-google-status ${activeConnection ? "is-connected" : ""}`}>{serviceState}</span>
                </div>
                <p>{service.description}</p>
                {serviceConnections.map((connection) => <div className="osr-google-connection" key={connection.id}>
                  <strong>{connection.email}</strong>
                  <span>{statusLabel(connection.status)} · Vérifié : {formatDate(connection.lastVerifiedAt)}</span>
                  {connection.lastErrorCode && <span className="osr-google-error-code">Code technique : {connection.lastErrorCode}</span>}
                  {connection.revocationState === "pending" && <>
                    <span>Révocation distante en attente · Échéance : {formatDate(connection.revocationExpiresAt)}</span>
                    <button type="button" disabled={Boolean(busy)} onClick={() =>
                      void postAction("retry_revocation", { connectionId: connection.id })}>Traiter la révocation</button>
                  </>}
                  {connection.status === "active" && <>
                    <div className="osr-google-actions">
                      <button type="button" className="is-danger" disabled={Boolean(busy)} onClick={() =>
                        void postAction("revoke_connection", { connectionId: connection.id })}>
                        Révoquer
                      </button>
                    </div>
                    <div className="osr-google-grant-form">
                      <label>
                        Agent
                        <select
                          value={agentByService[`${connection.id}:${service.id}`] ?? AGENT_IDS[0]}
                          onChange={(event) => setAgentByService((previous) => ({
                            ...previous,
                            [`${connection.id}:${service.id}`]: event.target.value as AgentId,
                          }))}
                        >
                          {AGENT_IDS.map((agentId) => <option value={agentId} key={agentId}>
                            {agentPresentation[agentId].firstName}
                          </option>)}
                        </select>
                      </label>
                      <label>
                        Opération
                        <select
                          value={operationByService[`${connection.id}:${service.id}`] ?? operations[service.id][0]}
                          onChange={(event) => setOperationByService((previous) => ({
                            ...previous,
                            [`${connection.id}:${service.id}`]: event.target.value,
                          }))}
                        >
                          {operations[service.id].map((operation) => <option value={operation} key={operation}>
                            {operation === "list" ? "Lister" : "Lire"}
                          </option>)}
                        </select>
                      </label>
                      <button type="button" disabled={Boolean(busy)} onClick={() => {
                        const key = `${connection.id}:${service.id}`;
                        void postAction("grant", {
                          connectionId: connection.id,
                          agentId: agentByService[key] ?? AGENT_IDS[0],
                          service: service.id,
                          operation: operationByService[key] ?? operations[service.id][0],
                        });
                      }}>Autoriser l’agent</button>
                    </div>
                  </>}
                </div>)}
                {!serviceConnections.length && <span className="osr-google-empty">Aucun compte autorisé pour ce service.</span>}
                {snapshot.configured && <button className="osr-google-connect" type="button"
                  disabled={Boolean(connectingService)} onClick={() => startConnection(service.id)}>
                  {connectingService === service.id
                    ? "Connexion en cours…"
                    : serviceConnections.length ? "Connecter ou compléter les autorisations" : "Connecter Google"}
                </button>}
              </article>;
            })}
          </div>

          <section className="osr-google-access-section">
            <div className="osr-integrations-subheading"><div><span className="osr-integrations-kicker">CONTRÔLE D’ACCÈS</span><h3>Autorisations des agents</h3></div></div>
            {!snapshot.grants.some((grant) => !grant.revokedAt)
              ? <p className="osr-google-empty">Aucun agent ne dispose d’un accès Google.</p>
              : <ul className="osr-google-grant-list">{snapshot.grants.filter((grant) => !grant.revokedAt).map((grant) => (
                <li key={grant.id}>
                  <span><strong>{agentPresentation[grant.agentId as AgentId]?.firstName ?? "Agent"}</strong> · {grant.service} · {grant.operation}</span>
                  <button type="button" disabled={Boolean(busy)} onClick={() =>
                    void postAction("revoke_grant", { grantId: grant.id })}>Révoquer</button>
                </li>
              ))}</ul>}
          </section>

          <section className="osr-google-access-section">
            <div className="osr-integrations-subheading"><div><span className="osr-integrations-kicker">TRAÇABILITÉ</span><h3>Historique récent</h3></div></div>
            {!snapshot.audit.length
              ? <p className="osr-google-empty">Aucune action enregistrée.</p>
              : <ul className="osr-google-audit">{snapshot.audit.slice().reverse().map((entry, index) => (
                <li key={`${entry.action}-${entry.createdAt}-${index}`}>
                  <span>{entry.action.replaceAll("_", " ")}{entry.service ? ` · ${entry.service}` : ""}{entry.agentId ? ` · ${agentPresentation[entry.agentId as AgentId]?.firstName ?? "Agent"}` : ""}</span>
                  <span>{entry.outcome}{entry.errorCode ? ` · ${entry.errorCode}` : ""} · {formatDate(entry.createdAt)}</span>
                </li>
              ))}</ul>}
          </section>

          <p className="osr-google-scope-note">
            Scopes actuellement demandés : Calendar events.readonly et Gmail readonly. Gmail utilise un scope
            restreint pouvant nécessiter une vérification Google avant une diffusion publique. Aucun email n’est envoyé.
            Drive, Docs, Sheets, Slides et Meet : bientôt disponibles.
          </p>
        </>}
    </section>
  );
}
