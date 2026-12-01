"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  AGENT_IDS,
  AGENT_PROFILES,
  type AgentId,
} from "@/lib/agents";
import { agentPresentation } from "@/lib/agent-presentation";
import type { CompanyProfile } from "@/lib/company-profile";
import ChatMarkdown from "./ChatMarkdown";
import AuthPanel from "./AuthPanel";
import TenantSetup from "./TenantSetup";
import TenantAdministration from "./TenantAdministration";
import { AgentSelector } from "./WorkspaceControlCenter";
import ExecutiveOverview from "./ExecutiveOverview";
import OsrLogo from "./OsrLogo";
import overviewLogo from "./overview-logo.webp";
import appPackage from "../../package.json";
import AgentDirectory, { type AgentDirectoryIdentity } from "./AgentDirectory";
import MissionsPanel from "./MissionsPanel";
import AgentWidgets from "./AgentWidgets";
import GoogleIntegrations from "./GoogleIntegrations";
import ActionGovernance from "./ActionGovernance";
import SpatialScene from "./SpatialScene";
import { DepartmentsPresentation } from "../../preview/app/maquette-3d/DepartmentsPage";
import PreviewDepartments from "../../preview/app/Departments";
import { previewAgents } from "../../preview/mock-data";
import "../../preview/app/maquette-3d/departments.css";
import { serverErrorReference } from "@/lib/mission-interface";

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

interface MissionPlanCreationResponse {
  mission: { id: string };
  tasks: unknown[];
  plan: {
    primaryAgent: AgentId;
    secondaryAgents: AgentId[];
    humanApproval: { required: boolean };
  };
}

interface ApplicationSession {
  user: { id: string; name: string; email: string; emailVerified: boolean };
  tenants: { id: string; name: string; slug: string; role: string }[];
  activeTenantId: string | null;
  workspaces: { id: string; name: string }[];
}

function isAgentId(value: unknown): value is AgentId {
  return (
    typeof value === "string" &&
    (AGENT_IDS as readonly string[]).includes(value)
  );
}

function isMissionPlanCreationResponse(
  value: unknown,
): value is MissionPlanCreationResponse {
  if (typeof value !== "object" || value === null) return false;
  const result = value as Record<string, unknown>;
  if (
    typeof result.mission !== "object" ||
    result.mission === null ||
    !("id" in result.mission) ||
    typeof result.mission.id !== "string" ||
    !Array.isArray(result.tasks) ||
    typeof result.plan !== "object" ||
    result.plan === null
  ) {
    return false;
  }
  const plan = result.plan as Record<string, unknown>;
  if (
    !isAgentId(plan.primaryAgent) ||
    !Array.isArray(plan.secondaryAgents) ||
    !plan.secondaryAgents.every(isAgentId) ||
    typeof plan.humanApproval !== "object" ||
    plan.humanApproval === null ||
    !("required" in plan.humanApproval) ||
    typeof plan.humanApproval.required !== "boolean"
  ) {
    return false;
  }
  return true;
}

function isApplicationSession(value: unknown): value is ApplicationSession {
  if (typeof value !== "object" || value === null) return false;
  const data = value as Record<string, unknown>;
  return (
    typeof data.user === "object" &&
    data.user !== null &&
    typeof (data.user as Record<string, unknown>).id === "string" &&
    typeof (data.user as Record<string, unknown>).name === "string" &&
    typeof (data.user as Record<string, unknown>).email === "string" &&
    typeof (data.user as Record<string, unknown>).emailVerified === "boolean" &&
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
    (data.activeTenantId === null || typeof data.activeTenantId === "string") &&
    Array.isArray(data.workspaces) &&
    data.workspaces.every(
      (workspace) =>
        typeof workspace === "object" &&
        workspace !== null &&
        typeof (workspace as Record<string, unknown>).id === "string" &&
        typeof (workspace as Record<string, unknown>).name === "string",
    )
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

const agentWorkspacePresentation: Record<
  AgentId,
  { greeting: string; suggestions: readonly string[] }
> = {
  "marketing-seo": {
    greeting:
      "Clarifions vos priorités de visibilité et construisons une approche SEO cohérente à partir des informations que vous partagez.",
    suggestions: [
      "Organise ces mots-clés par intention et priorité : …",
      "Prépare un calendrier éditorial pour cette audience : …",
      "Propose une feuille de route SEO à partir de ces éléments : …",
    ],
  },
  "content-creative": {
    greeting:
      "Transformons vos idées en pistes éditoriales et en contenus adaptés à votre audience et à votre message.",
    suggestions: [
      "Propose trois angles éditoriaux pour ce sujet : …",
      "Rédige un brouillon destiné à cette audience : …",
      "Prépare un calendrier de contenu pour ces canaux : …",
    ],
  },
  "business-strategist": {
    greeting:
      "Prenons du recul sur votre enjeu, explicitons les hypothèses et comparons les options qui s’offrent à vous.",
    suggestions: [
      "Structure ce problème et fais ressortir les hypothèses : …",
      "Compare ces options selon les critères suivants : …",
      "Prépare un plan d’action à partir de ces priorités : …",
    ],
  },
  "sales-analytics": {
    greeting:
      "Organisons votre démarche commerciale et examinons les indicateurs à partir des données que vous fournissez.",
    suggestions: [
      "Structure les étapes de ce processus de vente : …",
      "Définis des indicateurs adaptés à cet objectif : …",
      "Résume ces données commerciales et leurs limites : …",
    ],
  },
  "training-executive": {
    greeting:
      "Structurons votre plan de travail ou un parcours de formation à partir de vos objectifs et du public visé.",
    suggestions: [
      "Propose un plan de formation pour ce public : …",
      "Structure ces objectifs en modules et exercices : …",
      "Prépare un ordre du jour pour cette réunion : …",
    ],
  },
  jarvis: {
    greeting:
      "Bonsoir. Je peux vous aider à structurer vos priorités et préparer vos décisions à partir des informations accessibles dans cet espace.",
    suggestions: [
      "Prépare un briefing exécutif à partir des informations suivantes : …",
      "Rédige un brouillon de réponse à cet email, sans l’envoyer : …",
      "Structure les décisions, responsables et échéances de ces notes : …",
    ],
  },
};

const departments = [
  { number: "01", agentId: "marketing-seo" },
  { number: "02", agentId: "business-strategist" },
  { number: "03", agentId: "sales-analytics" },
  { number: "04", agentId: "content-creative" },
  { number: "05", agentId: "training-executive" },
  { number: "06", agentId: "jarvis" },
] as const;

const navItems = [
  "Overview",
  "AI Agents",
  "Departments",
  "Workspace",
  "Analytics",
  "Settings",
  "Missions",
] as const;

type View = (typeof navItems)[number] | "Integrations";

const navLabels: Record<View, string> = {
  Overview: "Vue d’ensemble",
  "AI Agents": "Agents IA",
  Departments: "Départements",
  Workspace: "Espace de travail",
  Missions: "Mission Control",
  Analytics: "Analytics",
  Integrations: "Intégrations",
  Settings: "Paramètres",
};

const navIcons: Record<View, string> = {
  Overview: "◫",
  "AI Agents": "✧",
  Departments: "▦",
  Workspace: "▤",
  Missions: "◷",
  Analytics: "↗",
  Integrations: "◇",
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

export default function Home({ preview = false }: { preview?: boolean } = {}) {
  if (preview && process.env.NODE_ENV !== "development") {
    throw new Error("La prévisualisation est réservée au développement.");
  }
  type ConversationKey = AgentId | "auto";
  const [appSession, setAppSession] = useState<ApplicationSession | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);
  const [sessionError, setSessionError] = useState("");
  const [active, setActive] = useState<View>("Overview");
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile | null>(
    null,
  );
  const [selectedAgent, setSelectedAgent] = useState<AgentId | null>("marketing-seo");
  const [workspaceAgentPresentation, setWorkspaceAgentPresentation] = useState<{
    firstName: string;
    name: string;
    portrait: string;
    icon: string;
    color: string;
  } | null>(null);
  const [messagesByAgent, setMessagesByAgent] = useState<
    Partial<Record<ConversationKey, ChatMessage[]>>
  >({});
  const [draftsByAgent, setDraftsByAgent] = useState<
    Partial<Record<ConversationKey, string>>
  >({});
  const [isSending, setIsSending] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [workspaceFullscreen, setWorkspaceFullscreen] = useState(false);
  const [missionRevision, setMissionRevision] = useState(0);
  const promptRef = useRef<HTMLInputElement>(null);
  const conversationKey: ConversationKey = selectedAgent ?? "auto";
  const messages = messagesByAgent[conversationKey] ?? [];
  const prompt = draftsByAgent[conversationKey] ?? "";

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
        if (!response.ok) {
          const payload: unknown = await response.json().catch(() => null);
          const reference = serverErrorReference(payload);
          throw new Error(`Impossible de charger la session.${reference ? ` Référence : ${reference}.` : ""}`);
        }
        const value: unknown = await response.json();
        if (!isApplicationSession(value)) {
          throw new Error("La session reçue est invalide.");
        }
        if (new URL(window.location.href).searchParams.has("integration")) {
          setActive("Integrations");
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

  useEffect(() => {
    if (!workspaceFullscreen) return;

    function exitFullscreen(event: KeyboardEvent) {
      if (event.key === "Escape") setWorkspaceFullscreen(false);
    }

    window.addEventListener("keydown", exitFullscreen);
    return () => window.removeEventListener("keydown", exitFullscreen);
  }, [workspaceFullscreen]);

  if (!sessionLoaded) {
    return (
      <main className="osr-auth-page osr-loading-screen" style={styles.authLoading}>
        <section className="osr-loading-panel" aria-live="polite">
          <div className="osr-auth-brand" aria-label="OSR-AI">
            <OsrLogo variant="loading" />
            <span className="osr-brand-caption">PLATEFORME D’INTELLIGENCE</span>
          </div>
          <span className="osr-loading-indicator" aria-hidden="true" />
          <p>Chargement de votre espace sécurisé…</p>
        </section>
      </main>
    );
  }
  if (sessionError) {
    return (
      <main className="osr-auth-page osr-loading-screen" style={styles.authLoading}>
        <section className="osr-loading-panel">
          <div className="osr-auth-brand" aria-label="OSR-AI">
            <OsrLogo variant="loading" />
            <span className="osr-brand-caption">PLATEFORME D’INTELLIGENCE</span>
          </div>
          <p role="alert">{sessionError}</p>
          <button className="osr-loading-retry" type="button" onClick={() => window.location.reload()} style={styles.outlineButton}>
          Réessayer
          </button>
        </section>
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
    setWorkspaceAgentPresentation(null);
    setSelectedAgent(agentId);
    setActive("Workspace");
    setMenuOpen(false);
  }

  function openJarvisDraft(draft: string) {
    setDraftsByAgent((previous) => ({ ...previous, jarvis: draft }));
    selectAgent("jarvis");
  }

  function openDirectoryConversation(agentId: AgentId, identity: AgentDirectoryIdentity, draft?: string) {
    const configuredPresentation = agentPresentation[agentId];
    setWorkspaceAgentPresentation({
      firstName: identity.name,
      name: identity.specialty,
      portrait: identity.portrait,
      icon: configuredPresentation.icon,
      color: configuredPresentation.color,
    });
    if (draft !== undefined) {
      setDraftsByAgent((previous) => ({ ...previous, [agentId]: draft }));
    }
    setSelectedAgent(agentId);
    setActive("Workspace");
    setMenuOpen(false);
  }

  function selectWorkspaceAgent(agentId: AgentId | null) {
    setWorkspaceAgentPresentation(null);
    setSelectedAgent(agentId);
  }

  async function sendMessage() {
    const activeConversationKey = conversationKey;
    const preferredAgentId = selectedAgent;
    const message = prompt.trim();
    if (!message || isSending) return;

    setMessagesByAgent((previous) => ({
      ...previous,
      [activeConversationKey]: [
        ...(previous[activeConversationKey] ?? []),
        { role: "user", content: message },
      ],
    }));
    setDraftsByAgent((previous) => ({
      ...previous,
      [activeConversationKey]: "",
    }));
    setRequestError("");
    setIsSending(true);

    try {
      const creatingMission = preferredAgentId === "jarvis";
      const workspaceId = appSession?.workspaces[0]?.id;
      if (creatingMission && !workspaceId) {
        throw new Error("Aucun espace de travail n’est disponible pour créer la mission.");
      }

      const response = await fetch(
        creatingMission ? "/api/missions" : "/api/business-brain",
        {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          creatingMission
            ? { action: "plan", workspaceId, request: message }
            : {
                message,
                ...(preferredAgentId ? { preferredAgentId } : {}),
              },
        ),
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
            : creatingMission
              ? "Jarvis n'a pas pu créer la mission."
              : "Le Business Brain n'a pas pu traiter la demande.";
        throw new Error(errorMessage);
      }

      let answer: string;
      let selectedAgents: readonly AgentId[];
      let humanApprovalRequired: boolean;
      if (creatingMission) {
        if (!isMissionPlanCreationResponse(payload)) {
          throw new Error("La réponse de création de mission est invalide.");
        }
        setMissionRevision((revision) => revision + 1);
        selectedAgents = [
          payload.plan.primaryAgent,
          ...payload.plan.secondaryAgents,
        ];
        humanApprovalRequired = payload.plan.humanApproval.required;
        answer = [
          `Mission ${payload.mission.id} créée en brouillon.`,
          `${payload.tasks.length} sous-tâche(s) persistée(s) ; Jarvis est désigné pour centraliser leurs contributions.`,
          "Aucune exécution automatisée des spécialistes n’est encore disponible et aucune action externe n’a été effectuée.",
          ...(humanApprovalRequired
            ? ["La demande est signalée comme nécessitant une validation humaine ; aucune action sensible n’est exécutée par cette fonctionnalité."]
            : []),
        ].join("\n\n");
      } else {
        if (!isBusinessBrainResponse(payload)) {
          throw new Error("La réponse du Business Brain est invalide.");
        }
        answer = payload.answer;
        selectedAgents = payload.mission.selectedAgents;
        humanApprovalRequired = payload.mission.humanApproval.required;
      }

      setMessagesByAgent((previous) => ({
        ...previous,
        [activeConversationKey]: [
          ...(previous[activeConversationKey] ?? []),
          {
            role: "assistant",
            content: answer,
            selectedAgents,
            humanApprovalRequired,
          },
        ],
      }));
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

  const activeTenant = appSession.tenants.find(
    (tenant) => tenant.id === appSession.activeTenantId,
  );
  const userDisplayName =
    appSession.user.name.trim() || appSession.user.email;
  const userInitials =
    appSession.user.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() || appSession.user.email[0].toUpperCase();
  const firstName =
    appSession.user.name.trim().split(/\s+/)[0] || "bienvenue";
  const activeCompanyName =
    companyProfile?.name ?? activeTenant?.name ?? "votre espace";
  const selectedAgentProfile = selectedAgent
    ? AGENT_PROFILES[selectedAgent]
    : null;
  const selectedAgentPresentation = selectedAgent
    ? workspaceAgentPresentation ?? agentPresentation[selectedAgent]
    : null;
  const selectedAgentWorkspace = selectedAgent
    ? agentWorkspacePresentation[selectedAgent]
    : null;

  return (
    <main className={`osr-app${active === "Workspace" ? " is-workspace-app" : ""}`} style={styles.app}>
      {preview && <div className="osr-preview-notice" role="note">
        PRÉVISUALISATION LOCALE — DONNÉES FICTIVES — ACTIONS RÉELLES DÉSACTIVÉES
      </div>}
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
        <div className="osr-brand-lockup" aria-label="OSR-AI">
          {active === "Overview" && !preview ? (
            <Image className="osr-logo osr-overview-logo" src={overviewLogo} alt="" />
          ) : <OsrLogo />}
        </div>

        <button
          type="button"
          className="osr-mobile-menu-button"
          aria-label={menuOpen ? "Fermer le menu" : "Ouvrir le menu"}
          aria-controls="osr-main-navigation"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span /><span /><span />
        </button>

        <div className="osr-sidebar-profile" title={`${userDisplayName} · ${formatRole(activeTenant?.role ?? "member")}`}>
          <div className="osr-profile-avatar" aria-hidden="true">{userInitials}</div>
          <div className="osr-sidebar-profile-copy">
            <div className="osr-profile-name">{userDisplayName}</div>
            <div className="osr-profile-role">{formatRole(activeTenant?.role ?? "member")}</div>
          </div>
        </div>

        <div className="osr-nav-label" style={styles.navLabel}>MENU PRINCIPAL</div>

        <nav id="osr-main-navigation" aria-label="Navigation principale">
          {navItems.map((item) => (
            <button
              key={item}
              onClick={() => {
                setActive(item);
                setMenuOpen(false);
              }}
              type="button"
              aria-current={active === item ? "page" : undefined}
              aria-label={navLabels[item]}
              data-tooltip={navLabels[item]}
              className="osr-nav-item"
              style={{
                ...styles.navItem,
                ...(active === item ? styles.navActive : {}),
              }}
            >
              <span className="osr-nav-icon" aria-hidden="true">{navIcons[item]}</span>
              <span className="osr-nav-text">{navLabels[item]}</span>
              {item === "AI Agents" && (
                <span className="osr-nav-count" style={styles.navCount}>{preview ? previewAgents.agents.length : AGENT_IDS.length}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="osr-sidebar-account" style={styles.sidebarBottom}>
          <div className="osr-sidebar-group" role="group" aria-label="OSR Group">
            <span className="osr-sidebar-group-title">OSR Group</span>
            <ul>
              {appSession.tenants.map((tenant) => (
                <li
                  key={tenant.id}
                  className={tenant.id === appSession.activeTenantId ? "is-active" : undefined}
                  title={tenant.name}
                  aria-current={tenant.id === appSession.activeTenantId ? "true" : undefined}
                >
                  <span aria-hidden="true" />
                  <span className="osr-sidebar-company-name">{tenant.name}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="osr-sidebar-version">{active === "Overview" ? "OSR-AI © 2026" : "OSR-AI"} <span>v{appPackage.version}</span></div>
        </div>
      </aside>

      <section
        className={`osr-main${active === "Workspace" ? " is-workspace-main" : ""}`}
        style={styles.main}
      >
        <header className="osr-header" style={styles.header}>
          <div className={active === "Overview" ? "osr-header-overview" : undefined}>
            {active === "Overview" ? <>
              <h1 className="osr-overview-page-title">{navLabels.Overview}</h1>
              <h2>Bonjour {firstName},</h2>
              <p>Votre centre de commandement IA pour piloter, développer et automatiser {activeCompanyName}.</p>
            </> : <>
            <div style={styles.breadcrumb}>
              {companyProfile?.name ?? activeTenant?.name ?? "Espace d’entreprise"}{" "}
              <span aria-hidden="true">/</span> OSR-AI
            </div>
            <h1 style={styles.pageTitle}>{active === "Workspace" ? "Centre de pilotage IA" : navLabels[active]}</h1>
            </>}
          </div>
          {active === "Workspace" && <AgentSelector selectedAgent={selectedAgent} onSelectAgent={selectWorkspaceAgent} />}
          <div className="osr-header-right" style={styles.headerRight}>
            {active === "Overview" && (
              <input
                className="osr-overview-search"
                type="search"
                aria-label="Recherche indisponible"
                placeholder="Recherche indisponible"
                disabled
              />
            )}
            <select
              className="osr-tenant-switcher"
              aria-label="Entreprise active"
              value={appSession.activeTenantId ?? ""}
              disabled={preview}
              onChange={(event) => void changeTenant(event.target.value)}
              style={styles.tenantSwitcher}
            >
              {appSession.tenants.map((tenant) => (
                <option key={tenant.id} value={tenant.id}>
                  {tenant.name} · {formatRole(tenant.role)}
                </option>
              ))}
            </select>
            <button
              className="osr-sign-out"
              type="button"
              disabled={preview}
              onClick={() => void signOut()}
              style={styles.signOutButton}
            >
              Déconnexion
            </button>
            <div className="osr-notification-wrap">
              <button
                type="button"
                aria-label="Notifications"
                aria-expanded={notificationsOpen}
                onClick={() => setNotificationsOpen((open) => !open)}
                style={styles.headerButton}
              >
                ◉
              </button>
              {notificationsOpen && (
                <div className="osr-notification-panel" role="status">
                  <strong>Notifications</strong>
                  <p>Le flux de notifications n’est pas encore connecté.</p>
                </div>
              )}
            </div>
            <button
              className="osr-header-settings"
              type="button"
              aria-label="Ouvrir les paramètres"
              onClick={() => setActive("Settings")}
              style={styles.headerButton}
            >
              ⚙
            </button>
            <div className="osr-header-profile">
              <span className="osr-header-avatar">{userInitials}</span>
              <span>{userDisplayName}</span>
            </div>
          </div>
        </header>

        <div
          className={`osr-content${active === "Workspace" ? " is-workspace-content" : ""}`}
          style={styles.content}
        >
          {active === "Overview" && (
            <ExecutiveOverview workspaces={appSession.workspaces} preview={preview} onSelectAgent={selectAgent}
              jarvisDraft={draftsByAgent.jarvis ?? ""}
              onJarvisDraftChange={(draft) => setDraftsByAgent((previous) => ({ ...previous, jarvis: draft }))}
              onOpenJarvisDraft={openJarvisDraft}
              jarvisSuggestions={agentWorkspacePresentation.jarvis.suggestions}
              onOpenMissions={() => setActive("Missions")}
              onOpenAgents={() => setActive("AI Agents")} />
          )}

          {active === "AI Agents" && (
            <AgentDirectory
              workspaces={appSession.workspaces}
              preview={preview}
              onOpenWorkspace={openDirectoryConversation}
              onOpenMissions={() => setActive("Missions")}
              messagesByAgent={messagesByAgent}
              draftsByAgent={draftsByAgent}
              workspacePresentation={agentWorkspacePresentation}
              isSending={isSending}
              onDraftChange={(agentId, draft) =>
                setDraftsByAgent((previous) => ({ ...previous, [agentId]: draft }))
              }
            />
          )}

          {active === "Departments" && (
            preview ? <PreviewDepartments /> : <DepartmentsPresentation onAgent={selectAgent} onNavigate={() => setActive("Missions")} />
          )}

          {active === "Workspace" && (
            <section
              className={`osr-brain${workspaceFullscreen ? " is-fullscreen" : ""}${selectedAgent ? ` osr-office-${selectedAgent}` : ""}`}
              style={styles.brain}
              aria-label="Espace de travail IA"
            >
              {workspaceFullscreen && <div className="osr-fullscreen-selector">
                <strong>Centre de pilotage IA</strong>
                <AgentSelector selectedAgent={selectedAgent} onSelectAgent={selectWorkspaceAgent} />
              </div>}

              <div className="osr-workspace-layout">
                <section className="osr-workspace-conversation">
              <section
                className={`osr-workspace-agent${selectedAgent ? " is-selected" : ""}`}
                aria-live="polite"
                aria-label={
                  selectedAgentPresentation
                    ? `Agent sélectionné : ${selectedAgentPresentation.name}`
                    : "Sélection automatique des agents"
                }
                style={
                  selectedAgentPresentation
                    ? { borderColor: `${selectedAgentPresentation.color}55` }
                    : undefined
                }
              >
                <SpatialScene kind="workspace" symbol={selectedAgentPresentation?.icon} agentId={selectedAgent ?? undefined} />
                {selectedAgentPresentation && selectedAgentProfile ? (
                  <>
                    <Image
                      className="osr-workspace-agent-photo"
                      src={selectedAgentPresentation.portrait}
                      alt={`Portrait de ${selectedAgentPresentation.firstName}`}
                      width={64}
                      height={64}
                    />
                    <div className="osr-workspace-agent-copy">
                      <div className="osr-workspace-agent-name">
                        <strong>{selectedAgentPresentation.firstName}</strong>
                        <span
                          className="osr-workspace-agent-specialty"
                          style={{ color: selectedAgentPresentation.color }}
                        >
                          {selectedAgentPresentation.name} · {selectedAgentProfile.role}
                        </span>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="osr-workspace-auto-agent">
                    <span className="osr-workspace-auto-icon" aria-hidden="true">✦</span>
                    <div>
                      <strong>Sélection automatique</strong>
                      <p>
                        Le Business Brain choisira les agents adaptés à votre demande.
                      </p>
                    </div>
                  </div>
                )}
                <button className="osr-auto-select" type="button" aria-pressed={!selectedAgent}
                  onClick={() => selectWorkspaceAgent(null)}>Sélection automatique</button>
              </section>

              <div className="osr-chat" style={styles.chat} aria-live="polite">
                <p className="osr-history-note">Historique de cette session uniquement ; il n’est pas conservé après rechargement.</p>
                {messages.length === 0 ? (
                  <div className="osr-empty-chat" style={styles.emptyChat}>
                    {selectedAgentPresentation && selectedAgentWorkspace ? (
                      <Image
                        className="osr-empty-agent-photo"
                        src={selectedAgentPresentation.portrait}
                        alt=""
                        width={58}
                        height={58}
                      />
                    ) : (
                      <div className="osr-empty-icon" aria-hidden="true">✦</div>
                    )}
                    <h3 style={{ color: "#F5F0E8" }}>
                      {selectedAgentPresentation
                        ? `Bonjour ${selectedAgentPresentation.firstName}.`
                        : "Que souhaitez-vous accomplir ?"}
                    </h3>
                    <p style={{ color: "#8995A8" }}>
                      {selectedAgentWorkspace?.greeting ??
                        "Aucun historique de conversation n’est disponible. Décrivez une demande pour démarrer une mission."}
                    </p>
                    {selectedAgentWorkspace && (
                      <div className="osr-workspace-suggestions">
                        <span className="osr-workspace-suggestions-label">
                          EXEMPLES DE DEMANDES
                        </span>
                        <div>
                          {selectedAgentWorkspace.suggestions.map((suggestion) => (
                            <button
                              key={suggestion}
                              type="button"
                              onClick={() =>
                                setDraftsByAgent((previous) => ({
                                  ...previous,
                                  [conversationKey]: suggestion,
                                }))
                              }
                            >
                              {suggestion}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <span className="osr-history-note">
                      Les livrables accessibles sont disponibles dans Mission Control.
                    </span>
                  </div>
                ) : (
                  messages.map((message, index) => (
                    <div key={index} className="osr-message" style={styles.message}>
                      {message.role === "user" ? (
                        <span className="osr-message-author">VOUS</span>
                      ) : (
                        <div className="osr-message-agents">
                          {message.selectedAgents?.map((agentId) => (
                            <span className="osr-message-agent" key={agentId}>
                              <Image
                                src={agentPresentation[agentId].portrait}
                                alt=""
                                width={32}
                                height={32}
                              />
                              <span>
                                {agentPresentation[agentId].firstName}
                                <small>{agentPresentation[agentId].name}</small>
                              </span>
                            </span>
                          )) ?? null}
                          {(!message.selectedAgents || message.selectedAgents.length === 0) && (
                            <span className="osr-message-author">OSR-AI · BUSINESS BRAIN</span>
                          )}
                        </div>
                      )}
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
                  ref={promptRef}
                  aria-label="Décrivez votre demande"
                  value={prompt}
                  disabled={isSending || preview}
                  onChange={(event) =>
                    setDraftsByAgent((previous) => ({
                      ...previous,
                      [conversationKey]: event.target.value,
                    }))
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void sendMessage();
                  }}
                  placeholder={preview ? "Conversation désactivée en prévisualisation" : "Décrivez l’objectif de votre entreprise…"}
                  style={styles.input}
                />
                <button
                  className="osr-send-button"
                  type="button"
                  aria-busy={isSending}
                  onClick={() => void sendMessage()}
                  disabled={preview || isSending || !prompt.trim()}
                  style={styles.sendButton}
                >
                  {isSending ? "ENVOI…" : "ENVOYER ↗"}
                </button>
              </div>
              <p className="osr-disclaimer" style={styles.disclaimer}>
                Les recommandations sont générées avec OpenAI. Toute action
                externe reste soumise a une validation humaine.
              </p>
                </section>
                  <div id="osr-workspace-control-panel" className="osr-control-panel-shell is-open">
                    <div className="osr-workspace-header-actions">
                      <button className="osr-new-request" type="button" onClick={() => promptRef.current?.focus()}>
                        + Nouvelle demande
                      </button>
                      <button className="osr-workspace-fullscreen" type="button" aria-pressed={workspaceFullscreen}
                        onClick={() => setWorkspaceFullscreen((current) => !current)}>
                        {workspaceFullscreen ? "Quitter le plein écran" : "Plein écran"}
                      </button>
                    </div>
                    <AgentWidgets agentId={selectedAgent} workspaces={appSession.workspaces}
                      preview={preview}
                      revision={missionRevision}
                      onOpenMissions={() => setActive("Missions")}
                      onOpenIntegrations={() => setActive("Integrations")} />
                  </div>
              </div>
            </section>
          )}

          {active === "Analytics" && (
            <>
              <div className="osr-spatial-room osr-analytics-room">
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
                  ["Espaces de travail accessibles", String(appSession.workspaces.length), "Espaces accessibles dans la session active"],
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
                    <div className="osr-unavailable-value" style={styles.unavailableValue}>Non disponible</div>
                    <div style={styles.infoDetail}>
                      Nécessite le moteur d’IA et des intégrations de données,
                      qui ne sont pas encore connectés.
                    </div>
                  </div>
                ))}
              </div>
              </div>
            </>
          )}

          {active === "Missions" && (
            <MissionsPanel key={appSession.activeTenantId} workspaces={appSession.workspaces}
              canManage={activeTenant?.role === "owner"} onSelectAgent={selectAgent} preview={preview} />
          )}

          {active === "Integrations" && (
            preview ? <section className="osr-spatial-room">
              <h2>Intégrations</h2>
              <p>Les intégrations réelles sont désactivées dans cette prévisualisation fictive.</p>
            </section> : <>
              <GoogleIntegrations />
              <ActionGovernance
                key={appSession.activeTenantId}
                canManage={activeTenant?.role === "owner" || activeTenant?.role === "admin"}
                workspaces={appSession.workspaces}
              />
            </>
          )}

          {active === "Settings" && (
            <>
              <div className="osr-spatial-room osr-settings-room">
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
                  ["Apparence", "Classic Premium", "Noir et or champagne"],
                  ["Moteur d’IA", "OpenAI", "Intégration côté serveur via OPENAI_API_KEY"],
                  ["Intégrations", "Google Workspace", "Calendar et Gmail en lecture seule · centre des intégrations"],
                ].map(([label, value, detail]) => (
                  <div key={label} className="osr-setting-row" style={styles.settingRow}>
                    <span style={styles.infoLabel}>{label}</span>
                    <span style={styles.settingValue}>{value}</span>
                    <span style={styles.infoDetail}>{detail}</span>
                  </div>
                ))}
              </div>
              <button type="button" className="osr-settings-integrations" onClick={() => setActive("Integrations")}>
                Ouvrir les intégrations et la gouvernance des actions
              </button>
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
              </div>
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