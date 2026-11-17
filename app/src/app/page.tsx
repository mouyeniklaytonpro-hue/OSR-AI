"use client";

import { useEffect, useState } from "react";
import {
  AGENT_IDS,
  AGENT_PROFILES,
  type AgentId,
} from "@/lib/agents";
import type { CompanyProfile } from "@/lib/company-profile";
import ChatMarkdown from "./ChatMarkdown";
import AuthPanel from "./AuthPanel";
import TenantSetup from "./TenantSetup";
import TenantAdministration from "./TenantAdministration";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  selectedAgents?: readonly AgentId[];
  humanApprovalRequired?: boolean;
}

interface BusinessBrainResponse {
  answer: string;
  mission: {
    selectedAgents: AgentId[];
    humanApproval: { required: boolean };
  };
}

interface ApplicationSession {
  user: { id: string; name: string; email: string; emailVerified: boolean };
  tenants: { id: string; name: string; slug: string; role: string }[];
  activeTenantId: string | null;
}

function isApplicationSession(value: unknown): value is ApplicationSession {
  if (typeof value !== "object" || value === null) return false;
  const data = value as Record<string, unknown>;
  return (
    typeof data.user === "object" &&
    data.user !== null &&
    typeof (data.user as Record<string, unknown>).email === "string" &&
    Array.isArray(data.tenants) &&
    data.tenants.every(
      (tenant) =>
        typeof tenant === "object" &&
        tenant !== null &&
        typeof (tenant as Record<string, unknown>).id === "string" &&
        typeof (tenant as Record<string, unknown>).name === "string" &&
        typeof (tenant as Record<string, unknown>).slug === "string" &&
        typeof (tenant as Record<string, unknown>).role === "string",
    ) &&
    (data.activeTenantId === null || typeof data.activeTenantId === "string")
  );
}

function isCompanyProfile(value: unknown): value is CompanyProfile {
  if (typeof value !== "object" || value === null) return false;
  const profile = value as Record<string, unknown>;
  return (
    typeof profile.id === "string" &&
    typeof profile.name === "string" &&
    Array.isArray(profile.services) &&
    profile.services.every((service) => typeof service === "string") &&
    (profile.deliveryModel === undefined ||
      typeof profile.deliveryModel === "string")
  );
}

function isBusinessBrainResponse(
  value: unknown,
): value is BusinessBrainResponse {
  if (typeof value !== "object" || value === null) return false;
  const result = value as Record<string, unknown>;
  if (
    typeof result.answer !== "string" ||
    typeof result.mission !== "object" ||
    result.mission === null
  ) {
    return false;
  }
  const mission = result.mission as Record<string, unknown>;
  return (
    Array.isArray(mission.selectedAgents) &&
    mission.selectedAgents.length > 0 &&
    mission.selectedAgents.every(
      (agentId) =>
        typeof agentId === "string" &&
        (AGENT_IDS as readonly string[]).includes(agentId),
    ) &&
    typeof mission.humanApproval === "object" &&
    mission.humanApproval !== null &&
    typeof (mission.humanApproval as Record<string, unknown>).required ===
    "boolean"
  );
}

const agentPresentation: Record<AgentId, { icon: string; color: string }> = {
  "marketing-seo": { icon: "✦", color: "#C6A15B" },
  "content-creative": { icon: "◈", color: "#8FA8D8" },
  "business-strategist": { icon: "⌘", color: "#B69AE8" },
  "sales-analytics": { icon: "↗", color: "#65C79B" },
  "training-executive": { icon: "◎", color: "#D9A17D" },
};

const departments = [
  { number: "01", agentId: "marketing-seo" },
  { number: "02", agentId: "business-strategist" },
  { number: "03", agentId: "sales-analytics" },
  { number: "04", agentId: "content-creative" },
  { number: "05", agentId: "training-executive" },
] as const;

const navItems = [
  "Overview",
  "AI Agents",
  "Departments",
  "Workspace",
  "Analytics",
  "Settings",
] as const;

type View = (typeof navItems)[number];

const navLabels: Record<View, string> = {
  Overview: "Vue d’ensemble",
  "AI Agents": "Agents IA",
  Departments: "Départements",
  Workspace: "Espace de travail",
  Analytics: "Analyses",
  Settings: "Paramètres",
};

const navIcons: Record<View, string> = {
  Overview: "◫",
  "AI Agents": "✧",
  Departments: "▦",
  Workspace: "▤",
  Analytics: "↗",
  Settings: "⚙",
};

function formatRole(role: string) {
  switch (role) {
    case "owner":
      return "Propriétaire";
    case "admin":
      return "Administrateur";
    case "billing_admin":
      return "Administrateur de facturation";
    case "member":
      return "Membre";
    default:
      return role;
  }
}

export default function Home() {
  const [appSession, setAppSession] = useState<ApplicationSession | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);
  const [sessionError, setSessionError] = useState("");
  const [active, setActive] = useState<View>("Overview");
  const [menuOpen, setMenuOpen] = useState(false);
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile | null>(
    null,
  );
  const [selectedAgent, setSelectedAgent] = useState<AgentId | null>(null);
  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [requestError, setRequestError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadSession() {
      try {
        const response = await fetch("/api/session", {
          signal: controller.signal,
          cache: "no-store",
        });
        if (response.status === 401) {
          setAppSession(null);
          return;
        }
        if (!response.ok) throw new Error("Impossible de charger la session.");
        const value: unknown = await response.json();
        if (!isApplicationSession(value)) {
          throw new Error("La session reçue est invalide.");
        }
        setAppSession(value);
      } catch (error) {
        if (!controller.signal.aborted) {
          setSessionError(
            error instanceof Error ? error.message : "Erreur de session.",
          );
        }
      } finally {
        if (!controller.signal.aborted) setSessionLoaded(true);
      }
    }

    async function loadCompanyProfile() {
      if (!appSession?.activeTenantId) return;
      try {
        const response = await fetch("/api/company-profile", {
          signal: controller.signal,
        });
        if (!response.ok) {
          const payload: unknown = await response.json().catch(() => null);
          const message =
            typeof payload === "object" &&
              payload !== null &&
              "error" in payload &&
              typeof payload.error === "string"
              ? payload.error
              : "Impossible de charger le profil de l'entreprise.";
          throw new Error(message);
        }

        const profile: unknown = await response.json();
        if (!isCompanyProfile(profile)) {
          throw new Error("Le profil de l'entreprise est invalide.");
        }
        setCompanyProfile(profile);
      } catch (error) {
        if (!controller.signal.aborted) {
          setCompanyProfile(null);
          setRequestError(
            error instanceof Error ? error.message : "Erreur de profil.",
          );
        }
      }
    }

    void loadSession();
    void loadCompanyProfile();
    return () => controller.abort();
  }, [appSession?.activeTenantId]);

  if (!sessionLoaded) {
    return (
      <main style={styles.authLoading}>
        <p>Chargement de votre espace sécurisé…</p>
      </main>
    );
  }
  if (sessionError) {
    return (
      <main style={styles.authLoading}>
        <p role="alert">{sessionError}</p>
        <button type="button" onClick={() => window.location.reload()} style={styles.outlineButton}>
          Réessayer
        </button>
      </main>
    );
  }
  if (!appSession) {
    return <AuthPanel onAuthenticated={() => window.location.reload()} />;
  }
  if (!appSession.tenants.length || !appSession.activeTenantId) {
    return (
      <TenantSetup
        email={appSession.user.email}
        tenants={appSession.tenants}
      />
    );
  }

  function selectAgent(agentId: AgentId) {
    setSelectedAgent(agentId);
    setActive("Workspace");
    setMenuOpen(false);
  }

  async function sendMessage() {
    const message = prompt.trim();
    if (!message || isSending) return;

    setMessages((previous) => [...previous, { role: "user", content: message }]);
    setPrompt("");
    setRequestError("");
    setIsSending(true);

    try {
      const response = await fetch("/api/business-brain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          ...(selectedAgent ? { preferredAgentId: selectedAgent } : {}),
        }),
      });

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new Error("La réponse du serveur est illisible.");
      }

      if (!response.ok) {
        const errorMessage =
          typeof payload === "object" &&
            payload !== null &&
            "error" in payload &&
            typeof payload.error === "string"
            ? payload.error
            : "Le Business Brain n'a pas pu traiter la demande.";
        throw new Error(errorMessage);
      }

      if (!isBusinessBrainResponse(payload)) {
        throw new Error("La réponse du Business Brain est invalide.");
      }

      setMessages((previous) => [
        ...previous,
        {
          role: "assistant",
          content: payload.answer,
          selectedAgents: payload.mission.selectedAgents,
          humanApprovalRequired: payload.mission.humanApproval.required,
        },
      ]);
    } catch (error) {
      setRequestError(
        error instanceof Error
          ? error.message
          : "Impossible de joindre le Business Brain.",
      );
    } finally {
      setIsSending(false);
    }
  }

  async function changeTenant(tenantId: string) {
    const response = await fetch("/api/tenants", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenantId }),
    });
    if (!response.ok) {
      const payload: unknown = await response.json().catch(() => null);
      setRequestError(
        typeof payload === "object" &&
          payload !== null &&
          "error" in payload &&
          typeof payload.error === "string"
          ? payload.error
          : "Impossible de changer d'entreprise.",
      );
      return;
    }
    window.location.reload();
  }

  async function signOut() {
    const response = await fetch("/api/auth/sign-out", { method: "POST" });
    if (!response.ok) {
      setRequestError("La déconnexion n'a pas pu être effectuée.");
      return;
    }
    window.location.reload();
  }

  const agentCards = AGENT_IDS.map((agentId) => {
    const agent = AGENT_PROFILES[agentId];
    const presentation = agentPresentation[agentId];

    return (
      <button
        key={agent.name}
        type="button"
        aria-label={`Sélectionner ${agent.name} dans l’espace de travail`}
        onClick={() => selectAgent(agentId)}
        style={styles.agentCard}
      >
        <div
          style={{
            ...styles.agentIcon,
            color: presentation.color,
            borderColor: `${presentation.color}55`,
          }}
        >
          {presentation.icon}
        </div>
        <h3 style={styles.agentName}>{agent.name}</h3>
        <p style={styles.agentRole}>{agent.role}</p>
        <div style={styles.agentFooter}>
          <span>
            <span style={styles.onlineDot} /> Disponible
          </span>
          <span style={{ color: "#C6A15B" }}>Sélectionner ↗</span>
        </div>
      </button>
    );
  });

  const departmentRows = departments.map(({ number, agentId }) => {
    const agent = AGENT_PROFILES[agentId];

    return (
      <div key={number} className="osr-department-row" style={styles.department}>
        <span style={styles.departmentNumber}>{number}</span>
        <span style={styles.departmentName}>{agent.department}</span>
        <button
          type="button"
          onClick={() => selectAgent(agentId)}
          style={styles.departmentAgent}
        >
          {agent.name}
        </button>
        <span style={styles.departmentCount}>1 agent IA</span>
      </div>
    );
  });

  return (
    <main className="osr-app" style={styles.app}>
      {menuOpen && (
        <button
          type="button"
          className="osr-menu-backdrop"
          aria-label="Fermer le menu"
          onClick={() => setMenuOpen(false)}
        />
      )}
      <aside
        id="osr-navigation"
        className={`osr-sidebar${menuOpen ? " is-open" : ""}`}
        style={styles.sidebar}
      >
        <div style={styles.logo}>
          <div style={styles.logoMark}>Ø</div>
          <div>
            <div style={styles.logoName}>OSR<span style={{ color: "#C6A15B" }}>-AI</span></div>
            <div style={styles.logoCaption}>SYSTÈME D’INTELLIGENCE</div>
          </div>
        </div>

        <div style={styles.navLabel}>MENU PRINCIPAL</div>

        {navItems.map((item) => (
          <button
            key={item}
            onClick={() => {
              setActive(item);
              setMenuOpen(false);
            }}
            type="button"
            style={{
              ...styles.navItem,
              ...(active === item ? styles.navActive : {}),
            }}
          >
            <span>{navIcons[item]}</span>
            {navLabels[item]}
            {item === "AI Agents" && (
              <span style={styles.navCount}>{AGENT_IDS.length}</span>
            )}
          </button>
        ))}

        <div style={styles.sidebarBottom}>
          <div style={styles.systemBox}>
            <div style={styles.onlineDot} />
            <span>Tous les systèmes sont opérationnels</span>
          </div>
          <div style={styles.profile}>
            <div style={styles.avatar}>OSR</div>
            <div>
              <div style={styles.profileName}>
                {companyProfile?.name ?? "Aucun espace sélectionné"}
              </div>
              <div style={styles.profileRole}>
                {appSession.user.email}
              </div>
            </div>
          </div>
        </div>
      </aside>

      <section className="osr-main" style={styles.main}>
        <header className="osr-header" style={styles.header}>
          <button
            type="button"
            className="osr-mobile-menu-button"
            aria-label={menuOpen ? "Fermer le menu" : "Ouvrir le menu"}
            aria-controls="osr-navigation"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span />
            <span />
            <span />
          </button>
          <div>
            <div style={styles.breadcrumb}>OSR-AI / {navLabels[active]}</div>
            <h1 style={styles.pageTitle}>{navLabels[active]}</h1>
          </div>
          <div className="osr-header-right" style={styles.headerRight}>
            <select
              className="osr-tenant-switcher"
              aria-label="Entreprise active"
              value={appSession.activeTenantId ?? ""}
              onChange={(event) => void changeTenant(event.target.value)}
              style={styles.tenantSwitcher}
            >
              {appSession.tenants.map((tenant) => (
                <option key={tenant.id} value={tenant.id}>
                  {tenant.name} · {formatRole(tenant.role)}
                </option>
              ))}
            </select>
            <div className="osr-system-status" style={styles.status}>
              <span style={styles.onlineDot} />
              SYSTÈME EN LIGNE
            </div>
            <button className="osr-sign-out" type="button" onClick={() => void signOut()} style={styles.signOutButton}>
              Déconnexion
            </button>
            <button type="button" aria-label="Rechercher" style={styles.headerButton}>⌕</button>
            <button
              type="button"
              aria-label="Ouvrir les paramètres"
              onClick={() => setActive("Settings")}
              style={styles.headerButton}
            >
              ⚙
            </button>
          </div>
        </header>

        <div className="osr-content" style={styles.content}>
          {active === "Overview" && (
            <>
              <section className="osr-hero" style={styles.hero}>
                <div className="osr-hero-copy">
                  <div style={styles.eyebrow}>
                    <span style={{ color: "#C6A15B" }}>✦</span>
                    ESPACE DE TRAVAIL PROFESSIONNEL AVEC IA
                  </div>
                  <h2 style={styles.heroTitle}>
                    Votre entreprise.
                    <br />
                    <span style={{ color: "#C6A15B" }}>Votre intelligence.</span>
                  </h2>
                  <p style={styles.heroText}>
                    Centralisez vos opérations, pilotez vos agents IA
                    et développez votre activité depuis un espace unique.
                  </p>
                </div>
                <div className="osr-hero-orb" style={styles.heroOrb}>
                  <div style={styles.orbInner}>ØSR</div>
                </div>
              </section>

              <div className="osr-stats" style={styles.stats}>
                {[
                  [String(AGENT_IDS.length), "AGENTS IA", `${departments.length} départements`],
                  [String(departments.length).padStart(2, "0"), "DÉPARTEMENTS", "Pôles d’activité"],
                  ["24/7", "DISPONIBILITÉ", "Toujours opérationnel"],
                  ["01", "ESPACE DE TRAVAIL", "Plateforme centralisée"],
                ].map(([value, label, detail]) => (
                  <div key={label} style={styles.statCard}>
                    <div style={styles.statValue}>{value}</div>
                    <div style={styles.statLabel}>{label}</div>
                    <div style={styles.statDetail}>{detail}</div>
                  </div>
                ))}
              </div>

              <div className="osr-section-heading" style={styles.sectionHeading}>
                <div>
                  <div style={styles.sectionEyebrow}>RÉSEAU D’INTELLIGENCE</div>
                  <h2 style={styles.sectionTitle}>Vos agents IA</h2>
                </div>
                <button
                  type="button"
                  style={styles.outlineButton}
                  onClick={() => setActive("AI Agents")}
                >
                  Voir tous les agents →
                </button>
              </div>

              <div className="osr-agent-grid" style={styles.agentGrid}>{agentCards}</div>

              <div className="osr-section-heading" style={styles.sectionHeading}>
                <div>
                  <div style={styles.sectionEyebrow}>ORGANISATION DE L’ENTREPRISE</div>
                  <h2 style={styles.sectionTitle}>Départements</h2>
                </div>
              </div>

              <div className="osr-department-list" style={styles.departmentList}>{departmentRows}</div>
            </>
          )}

          {active === "AI Agents" && (
            <>
              <div className="osr-section-heading" style={styles.sectionHeading}>
                <div>
                  <div style={styles.sectionEyebrow}>RÉSEAU D’INTELLIGENCE</div>
                  <h2 style={styles.sectionTitle}>Vos agents IA</h2>
                </div>
              </div>
              <div className="osr-agent-grid" style={styles.agentGrid}>{agentCards}</div>
            </>
          )}

          {active === "Departments" && (
            <>
              <div className="osr-section-heading" style={styles.sectionHeading}>
                <div>
                  <div style={styles.sectionEyebrow}>ORGANISATION DE L’ENTREPRISE</div>
                  <h2 style={styles.sectionTitle}>Départements</h2>
                </div>
              </div>
              <div className="osr-department-list" style={styles.departmentList}>{departmentRows}</div>
            </>
          )}

          {active === "Workspace" && (
            <section className="osr-brain" style={styles.brain}>
              <div className="osr-brain-header" style={styles.brainHeader}>
                <div>
                  <div style={styles.sectionEyebrow}>INTELLIGENCE OSR</div>
                  <h2 style={styles.sectionTitle}>Centre de commande IA</h2>
                </div>
                <span style={styles.status}>
                  <span style={styles.onlineDot} /> PRÊT
                </span>
              </div>

              <div style={styles.selectedAgent}>
                {selectedAgent
                  ? `Agent sélectionné : ${AGENT_PROFILES[selectedAgent].name}`
                  : "Le Business Brain sélectionnera les agents adaptés à votre demande."}
              </div>

              <div className="osr-chat" style={styles.chat}>
                {messages.length === 0 ? (
                  <div style={styles.emptyChat}>
                    <div style={{ fontSize: 30, color: "#C6A15B" }}>✧</div>
                    <h3 style={{ color: "#F5F0E8" }}>Comment OSR peut-il vous aider ?</h3>
                    <p style={{ color: "#8995A8" }}>
                      Posez une question ou décrivez votre prochain projet.
                    </p>
                  </div>
                ) : (
                  messages.map((message, index) => (
                    <div key={index} style={styles.message}>
                      <span style={{ color: "#C6A15B" }}>
                        {message.role === "user"
                          ? "VOUS"
                          : `OSR-AI${message.selectedAgents ? ` · ${message.selectedAgents.map((agentId) => AGENT_PROFILES[agentId].name).join(", ")}` : ""}`}
                      </span>
                      {message.role === "assistant" ? (
                        <ChatMarkdown content={message.content} />
                      ) : (
                        <p style={{ whiteSpace: "pre-wrap" }}>
                          {message.content}
                        </p>
                      )}
                      {message.humanApprovalRequired && (
                        <p role="note" style={styles.approvalNotice}>
                          Validation humaine requise avant toute action externe.
                        </p>
                      )}
                    </div>
                  ))
                )}
                {requestError && (
                  <p role="alert" style={styles.errorMessage}>
                    {requestError}
                  </p>
                )}
                {isSending && (
                  <p role="status" style={styles.loadingMessage}>
                    Le Business Brain prépare une réponse…
                  </p>
                )}
              </div>

              <div className="osr-input-area" style={styles.inputArea}>
                <input
                  value={prompt}
                  disabled={isSending}
                  onChange={(event) => setPrompt(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void sendMessage();
                  }}
                  placeholder="Décrivez l’objectif de votre entreprise…"
                  style={styles.input}
                />
                <button
                  type="button"
                  onClick={() => void sendMessage()}
                  disabled={isSending || !prompt.trim()}
                  style={styles.sendButton}
                >
                  {isSending ? "ENVOI…" : "ENVOYER ↗"}
                </button>
              </div>
              <p style={styles.disclaimer}>
                Les recommandations sont générées avec OpenAI. Toute action
                externe reste soumise a une validation humaine.
              </p>
            </section>
          )}

          {active === "Analytics" && (
            <>
              <div className="osr-section-heading" style={styles.sectionHeading}>
                <div>
                  <div style={styles.sectionEyebrow}>INTELLIGENCE D’AFFAIRES</div>
                  <h2 style={styles.sectionTitle}>Analyses</h2>
                </div>
              </div>
              <p style={styles.pageDescription}>
                Données de configuration disponibles et indicateurs qui ne
                peuvent pas encore être mesurés.
              </p>
              <h3 style={styles.subsectionTitle}>Données de configuration disponibles</h3>
              <div className="osr-info-grid" style={styles.infoGrid}>
                {[
                  ["Agents IA", String(AGENT_IDS.length), "Agents configurés dans l’application"],
                  ["Départements", String(departments.length), "Départements configurés dans l’application"],
                  ["Espaces de travail", "1", "Espace configuré"],
                ].map(([label, value, detail]) => (
                  <div key={label} style={styles.infoCard}>
                    <div style={styles.infoLabel}>{label}</div>
                    <div style={styles.statValue}>{value}</div>
                    <div style={styles.infoDetail}>{detail}</div>
                  </div>
                ))}
              </div>
              <h3 style={styles.subsectionTitle}>Données pas encore disponibles</h3>
              <div className="osr-info-grid" style={styles.infoGrid}>
                {[
                  "Utilisation et activité des agents",
                  "Volume de conversations",
                  "Performances et conversions de l’entreprise",
                ].map((metric) => (
                  <div key={metric} style={styles.unavailableCard}>
                    <div style={styles.infoLabel}>{metric}</div>
                    <div style={styles.unavailableValue}>Non disponible</div>
                    <div style={styles.infoDetail}>
                      Nécessite le moteur d’IA et des intégrations de données,
                      qui ne sont pas encore connectés.
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {active === "Settings" && (
            <>
              <div className="osr-section-heading" style={styles.sectionHeading}>
                <div>
                  <div style={styles.sectionEyebrow}>CONFIGURATION DE L’APPLICATION</div>
                  <h2 style={styles.sectionTitle}>Paramètres</h2>
                </div>
              </div>
              <p style={styles.pageDescription}>
                Configuration actuelle de l’application et état des intégrations.
              </p>
              <div className="osr-settings-list" style={styles.settingsList}>
                {[
                  ["Application", "OSR-AI", "Système d’intelligence"],
                  [
                    "Profil de l’entreprise",
                    companyProfile?.name ?? "Aucun espace sélectionné",
                    companyProfile?.services.join(" · ") ?? "",
                  ],
                  [
                    "Modèle de prestation",
                    companyProfile?.deliveryModel ?? "Non configuré",
                    "Aucun profil d’entreprise n’est actif.",
                  ],
                  ["Apparence", "Thème sombre", "Accent doré"],
                  ["Moteur d’IA", "OpenAI", "Intégration côté serveur via OPENAI_API_KEY"],
                  ["Intégrations", "Non connectées", "Prévues pour une prochaine étape"],
                ].map(([label, value, detail]) => (
                  <div key={label} className="osr-setting-row" style={styles.settingRow}>
                    <span style={styles.infoLabel}>{label}</span>
                    <span style={styles.settingValue}>{value}</span>
                    <span style={styles.infoDetail}>{detail}</span>
                  </div>
                ))}
              </div>
              <TenantAdministration
                key={`${companyProfile?.id ?? "profile"}:${companyProfile?.name ?? ""}`}
                profile={companyProfile}
                role={
                  appSession.tenants.find(
                    (tenant) => tenant.id === appSession.activeTenantId,
                  )?.role ?? "member"
                }
                onProfileChange={setCompanyProfile}
              />
            </>
          )}

          <footer className="osr-footer" style={styles.footer}>
            <span>OSR-AI © 2026</span>
            <span>VOTRE ENTREPRISE. VOTRE IA. VOTRE AVENIR.</span>
          </footer>
        </div>
      </section>
    </main>
  );
}

const styles: Record<string, React.CSSProperties> = {
  authLoading: {
    minHeight: "100vh",
    display: "grid",
    placeContent: "center",
    justifyItems: "center",
    gap: 12,
    background: "#080D18",
    color: "#8995A8",
    fontFamily: "Arial, sans-serif",
  },
  app: {
    minHeight: "100vh",
    display: "flex",
    background: "#080D18",
    color: "#F5F0E8",
    fontFamily: "Arial, sans-serif",
  },
  sidebar: {
    width: 245,
    minHeight: "100vh",
    background: "#0B1220",
    borderRight: "1px solid #202B3D",
    padding: "28px 18px",
    display: "flex",
    flexDirection: "column",
    flexShrink: 0,
  },
  logo: { display: "flex", alignItems: "center", gap: 12, marginBottom: 55 },
  logoMark: {
    width: 42,
    height: 42,
    border: "1px solid #C6A15B",
    borderRadius: 10,
    display: "grid",
    placeItems: "center",
    color: "#C6A15B",
    fontSize: 27,
  },
  logoName: { fontSize: 21, fontWeight: 800, letterSpacing: 2 },
  logoCaption: { color: "#8995A8", fontSize: 8, letterSpacing: 2 },
  navLabel: { color: "#66748A", fontSize: 10, letterSpacing: 2, marginBottom: 15 },
  navItem: {
    border: "none",
    background: "transparent",
    color: "#8995A8",
    padding: "13px 12px",
    display: "flex",
    gap: 13,
    alignItems: "center",
    textAlign: "left",
    borderRadius: 8,
    marginBottom: 5,
    cursor: "pointer",
    fontSize: 13,
  },
  navActive: {
    background: "#18243A",
    color: "#C6A15B",
    boxShadow: "inset 2px 0 #C6A15B",
  },
  navCount: {
    marginLeft: "auto",
    background: "#28374B",
    padding: "3px 7px",
    borderRadius: 10,
    fontSize: 10,
  },
  sidebarBottom: { marginTop: "auto" },
  systemBox: {
    padding: 12,
    border: "1px solid #202B3D",
    borderRadius: 8,
    display: "flex",
    alignItems: "center",
    gap: 9,
    color: "#8995A8",
    fontSize: 10,
    marginBottom: 5,
  },
  onlineDot: {
    display: "inline-block",
    width: 7,
    height: 7,
    borderRadius: "50%",
    background: "#65C79B",
    boxShadow: "0 0 8px #65C79B",
  },
  profile: {
    display: "flex",
    gap: 10,
    alignItems: "center",
    borderTop: "1px solid #202B3D",
    paddingTop: 5,
  },
  avatar: {
    background: "#C6A15B",
    color: "#080D18",
    borderRadius: 8,
    padding: 10,
    fontSize: 11,
    fontWeight: "bold",
  },
  profileName: { fontSize: 12 },
  profileRole: { fontSize: 10, color: "#8995A8", marginTop: 4 },
  main: { flex: 1, minWidth: 0 },
  header: {
    height: 85,
    borderBottom: "1px solid #202B3D",
    padding: "0 35px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  },
  breadcrumb: { color: "#8995A8", fontSize: 10, marginBottom: 7 },
  pageTitle: { fontSize: 19, margin: 0, fontWeight: 600 },
  headerRight: { display: "flex", gap: 12, alignItems: "center" },
  tenantSwitcher: {
    maxWidth: 240,
    background: "#121C2D",
    border: "1px solid #28374B",
    borderRadius: 8,
    color: "#F5F0E8",
    padding: 10,
  },
  signOutButton: {
    background: "transparent",
    border: "1px solid #28374B",
    borderRadius: 8,
    color: "#8995A8",
    padding: 10,
    cursor: "pointer",
    fontSize: 10,
  },
  status: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    border: "1px solid #28374B",
    padding: "8px 12px",
    borderRadius: 30,
    color: "#8995A8",
    fontSize: 9,
  },
  headerButton: {
    background: "#121C2D",
    border: "1px solid #28374B",
    borderRadius: 8,
    color: "#C6A15B",
    padding: 10,
    cursor: "pointer",
  },
  content: { maxWidth: 1250, margin: "auto", padding: 35 },
  hero: {
    background: "linear-gradient(120deg,#101B2D,#15223A)",
    border: "1px solid #28374B",
    borderRadius: 15,
    padding: "45px 40px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    overflow: "hidden",
  },
  eyebrow: { fontSize: 10, letterSpacing: 3, color: "#8995A8" },
  heroTitle: { fontSize: 43, lineHeight: 1.15, margin: "20px 0" },
  heroText: { color: "#8995A8", maxWidth: 470, fontSize: 13, lineHeight: 1.8 },
  heroOrb: {
    width: 170,
    height: 170,
    border: "1px solid #C6A15B",
    borderRadius: "50%",
    display: "grid",
    placeItems: "center",
    boxShadow: "0 0 65px #C6A15B22, inset 0 0 35px #C6A15B15",
  },
  orbInner: {
    width: 110,
    height: 110,
    border: "1px solid #C6A15B77",
    borderRadius: "50%",
    display: "grid",
    placeItems: "center",
    color: "#C6A15B",
    fontSize: 27,
    letterSpacing: 3,
  },
  stats: {
    display: "grid",
    gridTemplateColumns: "repeat(4,minmax(0,1fr))",
    gap: 15,
    margin: "25px 0 45px",
  },
  statCard: {
    background: "#101827",
    border: "1px solid #202B3D",
    borderRadius: 10,
    padding: 5,
  },
  statValue: { color: "#C6A15B", fontSize: 27, fontWeight: 700 },
  statLabel: { fontSize: 10, letterSpacing: 1.5, marginTop: 9 },
  statDetail: { fontSize: 10, color: "#8995A8", marginTop: 7 },
  sectionHeading: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 5,
    marginTop: 35,
  },
  sectionEyebrow: { fontSize: 9, letterSpacing: 2, color: "#C6A15B" },
  sectionTitle: { fontSize: 21, margin: "8px 0 0" },
  outlineButton: {
    background: "transparent",
    border: "1px solid #28374B",
    color: "#C6A15B",
    borderRadius: 7,
    padding: "10px 14px",
    cursor: "pointer",
    fontSize: 11,
  },
  agentGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(5,minmax(0,1fr))",
    gap: 12,
  },
  agentCard: {
    background: "#101827",
    border: "1px solid #202B3D",
    borderRadius: 10,
    padding: 17,
    textAlign: "left",
    cursor: "pointer",
    color: "#F5F0E8",
    minWidth: 0,
  },
  agentIcon: {
    width: 36,
    height: 36,
    borderWidth: 1,
    borderStyle: "solid",
    borderRadius: 9,
    display: "grid",
    placeItems: "center",
    fontSize: 19,
  },
  agentName: { fontSize: 12, marginTop: 17, lineHeight: 1.4 },
  agentRole: { color: "#8995A8", fontSize: 10, minHeight: 28, lineHeight: 1.5 },
  agentFooter: {
    borderTop: "1px solid #202B3D",
    paddingTop: 12,
    marginTop: 10,
    display: "flex",
    justifyContent: "space-between",
    fontSize: 9,
    color: "#8995A8",
  },
  departmentList: {
    border: "1px solid #202B3D",
    borderRadius: 10,
    overflow: "hidden",
  },
  department: {
    display: "flex",
    alignItems: "center",
    gap: 15,
    padding: "17px 20px",
    borderBottom: "1px solid #202B3D",
    fontSize: 12,
  },
  departmentNumber: { color: "#C6A15B", fontSize: 11 },
  departmentName: { flex: 1 },
  departmentCount: { color: "#8995A8", fontSize: 10 },
  departmentAgent: {
    background: "transparent",
    border: "none",
    color: "#C6A15B",
    cursor: "pointer",
    fontSize: 10,
    textAlign: "left",
  },
  brain: {
    background: "#101827",
    border: "1px solid #28374B",
    borderRadius: 12,
    padding: 24,
    marginTop: 45,
  },
  brainHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  },
  selectedAgent: {
    color: "#C6A15B",
    fontSize: 11,
    marginTop: 18,
  },
  chat: {
    background: "#080D18",
    border: "1px solid #202B3D",
    borderRadius: 9,
    minHeight: 150,
    maxHeight: 260,
    overflowY: "auto",
    padding: 5,
    marginTop: 5,
  },
  emptyChat: { textAlign: "center", padding: 5 },
  message: {
    borderBottom: "1px solid #202B3D",
    padding: 12,
    fontSize: 12,
  },
  errorMessage: { color: "#F08A8A", fontSize: 11, padding: "0 12px" },
  loadingMessage: { color: "#8995A8", fontSize: 11, padding: "0 12px" },
  approvalNotice: { color: "#C6A15B", fontSize: 11, marginTop: 10 },
  inputArea: { display: "flex", gap: 10, marginTop: 15 },
  input: {
    flex: 1,
    minWidth: 0,
    background: "#080D18",
    border: "1px solid #28374B",
    borderRadius: 8,
    padding: 15,
    color: "#F5F0E8",
    outline: "none",
    fontSize: 12,
  },
  sendButton: {
    background: "#C6A15B",
    color: "#080D18",
    border: "none",
    borderRadius: 8,
    padding: "0 22px",
    fontWeight: "bold",
    cursor: "pointer",
    fontSize: 10,
  },
  disclaimer: { color: "#66748A", fontSize: 9, marginTop: 12 },
  pageDescription: {
    color: "#8995A8",
    fontSize: 12,
    lineHeight: 1.7,
    margin: "15px 0 25px",
  },
  subsectionTitle: {
    color: "#F5F0E8",
    fontSize: 13,
    fontWeight: 600,
    margin: "28px 0 12px",
  },
  infoGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(3,minmax(0,1fr))",
    gap: 12,
  },
  infoCard: {
    background: "#101827",
    border: "1px solid #202B3D",
    borderRadius: 10,
    padding: 18,
  },
  infoLabel: { color: "#8995A8", fontSize: 10, letterSpacing: 0.5 },
  infoDetail: {
    color: "#8995A8",
    fontSize: 10,
    lineHeight: 1.6,
    marginTop: 8,
  },
  unavailableCard: {
    background: "#101827",
    border: "1px solid #202B3D",
    borderRadius: 10,
    padding: 18,
    minHeight: 125,
  },
  unavailableValue: {
    color: "#C6A15B",
    fontSize: 16,
    fontWeight: 600,
    marginTop: 12,
  },
  settingsList: {
    background: "#101827",
    border: "1px solid #202B3D",
    borderRadius: 10,
    overflow: "hidden",
  },
  settingRow: {
    display: "grid",
    gridTemplateColumns: "minmax(120px, 1fr) minmax(150px, 1fr) minmax(180px, 2fr)",
    alignItems: "center",
    gap: 15,
    padding: "17px 20px",
    borderBottom: "1px solid #202B3D",
  },
  settingValue: { color: "#F5F0E8", fontSize: 12 },
  footer: {
    display: "flex",
    justifyContent: "space-between",
    gap: 10,
    color: "#66748A",
    fontSize: 9,
    letterSpacing: 1.5,
    padding: "30px 0",
    marginTop: 5,
    borderTop: "1px solid #202B3D",
  },
};