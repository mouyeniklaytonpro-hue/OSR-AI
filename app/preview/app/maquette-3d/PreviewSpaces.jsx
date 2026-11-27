"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import AgentWidgets from "./PreviewAgentWidgets";
import TenantAdministration from "../../../src/app/TenantAdministration";
import { previewProfiles as AGENT_PROFILES, previewPresentation as agentPresentation } from "./preview-identities";
import illustration from "./siege-concept.webp";
import MissionControl from "./MissionControl";
import DepartmentsPage from "./DepartmentsPage";

const settings = ["Profil et entreprise", "Équipe et accès", "Intégrations", "IA et modèles", "Sécurité", "Notifications", "Préférences", "Maintenance"];
const settingsDetails = {
  "Équipe et accès": ["Membres et invitations", "Rôles et autorisations", "Accès aux espaces"],
  "Intégrations": ["Services connectés", "Autorisations externes", "État des connexions"],
  "IA et modèles": ["Modèle de conversation", "Comportement des agents", "Utilisation des ressources"],
  "Sécurité": ["Authentification", "Validation humaine", "Journal de sécurité"],
  "Notifications": ["Alertes de mission", "Validations en attente", "Préférences de réception"],
  "Préférences": ["Langue et région", "Affichage", "Accessibilité"],
  "Maintenance": ["État des services", "Diagnostic", "Données et conservation"],
};
const resourceExamples = {
  Documents: [["Brief de lancement", "Document · Exemple fictif"], ["Note de cadrage", "Document · Exemple fictif"], ["Synthèse de projet", "Document · Exemple fictif"]],
  Fichiers: [["Identité de campagne", "Dossier · Exemple fictif"], ["Ressources partagées", "Dossier · Exemple fictif"]],
  Modèles: [["Brief créatif", "Modèle · Exemple fictif"], ["Compte rendu", "Modèle · Exemple fictif"]],
  Notes: [["Idées à explorer", "Note · Exemple fictif"], ["Points de validation", "Note · Exemple fictif"]],
  Historique: [["Préparation du projet", "Activité · Exemple fictif"], ["Revue du brief", "Activité · Exemple fictif"]],
};

function SectionHeading({ eyebrow, title, description, children }) {
  return <div className="hybrid-heading"><div><span className="hybrid-eyebrow">{eyebrow}</span>
    <h2>{title}</h2>{description && <p>{description}</p>}</div>{children}</div>;
}

export function Segmented({ label, options, value, onChange }) {
  return <div className="hybrid-segmented" role="group" aria-label={label}>{options.map((item) =>
    <button type="button" key={item} aria-pressed={value === item} onClick={() => onChange(item)}>{item}</button>)}</div>;
}

function SessionData({ children }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const [sessionResponse, profileResponse] = await Promise.all([
          fetch("/api/session", { signal: controller.signal, cache: "no-store" }),
          fetch("/api/company-profile", { signal: controller.signal, cache: "no-store" }),
        ]);
        if (!sessionResponse.ok || !profileResponse.ok) throw new Error("Impossible de charger les données de démonstration.");
        const [session, profile] = await Promise.all([sessionResponse.json(), profileResponse.json()]);
        if (!Array.isArray(session.workspaces) || !Array.isArray(session.tenants) ||
            typeof session.activeTenantId !== "string" || typeof profile?.name !== "string" ||
            !Array.isArray(profile.services) || typeof profile.id !== "string") {
          throw new Error("Les données de démonstration reçues sont invalides.");
        }
        const tenant = session.tenants.find((item) => item.id === session.activeTenantId);
        if (!tenant || typeof tenant.role !== "string") throw new Error("Le rôle de démonstration est indisponible.");
        setData({ workspaces: session.workspaces, role: tenant.role, profile });
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Erreur de prévisualisation.");
      }
    }
    void load();
    return () => controller.abort();
  }, []);
  if (error) return <p role="alert" className="preview-notice">{error}</p>;
  if (!data) return <p role="status" className="preview-notice">Chargement de la démonstration…</p>;
  return children(data, setData);
}

function Scene({ position, caption }) {
  return <div className={`preview-scene preview-scene-${position}`}>
    <Image src={illustration} alt="" fill sizes="(max-width: 760px) 100vw, 65vw" unoptimized />
    <span>{caption}</span>
  </div>;
}

function AgentsPage({ onAgent }) {
  const [selected, setSelected] = useState("jarvis");
  const selectedAgent = agentPresentation[selected];
  const profile = AGENT_PROFILES[selected];
  return <>
    <div className="preview-intro"><div><span className="demo-eyebrow">RÉSEAU D’INTELLIGENCE</span><h1>Vos agents IA</h1>
      <p>Les six expertises configurées dans OSR-AI.</p></div><span>Statuts réels indisponibles en démonstration</span></div>
    <div className="hybrid-feature"><Scene position="agents" caption="ESPACE DE COLLABORATION · CONCEPT" />
      <div className="hybrid-feature-copy"><span className="hybrid-eyebrow">UNE ÉQUIPE, DES EXPERTISES</span>
        <h2>Six regards pour une vision commune</h2><p>Jarvis coordonne les spécialistes. Retrouvez leurs bureaux et les outils disponibles dans leur espace.</p>
        <span className="hybrid-status">● Statuts non connectés</span></div></div>
    <SectionHeading eyebrow="ÉQUIPE OSR-AI" title="Les agents spécialisés" description="Sélectionnez un agent pour explorer son espace." />
    <div className="preview-agents">{Object.entries(agentPresentation).map(([id, agent]) =>
      <article key={id} className="preview-agent">
        <Image src={agent.portrait} alt={`Portrait de ${agent.firstName}`} width={150} height={180} unoptimized />
        <div><h2>{agent.firstName}</h2><strong>{agent.name}</strong><p>{AGENT_PROFILES[id].role}</p>
          <span>Statut indisponible</span><button type="button" aria-pressed={selected === id} onClick={() => setSelected(id)}>Voir sa fiche ↗</button></div>
      </article>)}</div>
    <SectionHeading eyebrow="PROFIL DE L’AGENT" title={`Rencontrer ${selectedAgent.firstName}`} description="Identité de la maquette et spécialité issue de la configuration existante." />
    <section className="hybrid-profile preview-card">
      <div className="hybrid-profile-portrait"><Scene position={`agent-${selected}`} caption="BUREAU CONCEPTUEL" />
        <Image src={selectedAgent.portrait} alt={`Portrait de ${selectedAgent.firstName}`} width={100} height={120} unoptimized /></div>
      <div className="preview-card-body"><span className="hybrid-eyebrow">{profile.department}</span>
        <h2>{selectedAgent.firstName} · {profile.role}</h2><p>{profile.mission}</p>
        <h3>Domaines d’expertise</h3><ul className="hybrid-profile-list">{(profile.expertise || []).slice(0, 3).map((item) => <li key={item}>{item}</li>)}</ul>
        <button type="button" className="hybrid-action" onClick={() => onAgent(selected)}>Ouvrir son espace de travail ↗</button>
        <p>Conversations, missions, connaissances et paramètres restent non connectés dans cette maquette.</p>
      </div>
    </section>
  </>;
}

function WorkspacePage({ agentId, onAgent, onNavigate }) {
  const agent = agentPresentation[agentId];
  const profile = AGENT_PROFILES[agentId];
  const [tab, setTab] = useState("Conversation");
  const tabs = ["Conversation", "Documents", "Fichiers", "Modèles", "Notes", "Historique"];
  return <>
    <div className="preview-intro"><div><span className="demo-eyebrow">COLLABORATION</span><h1>Espace de travail</h1>
      <p>{agent ? `${agent.firstName} · ${agent.name}` : "Vos outils et conversations"}</p></div></div>
    <div className="hybrid-agent-strip"><Image src={agent.portrait} alt={`Portrait de ${agent.firstName}`} width={58} height={58} unoptimized />
      <div><strong>{agent.firstName}</strong><span>{agent.name} · Statut non disponible</span></div>
      <label className="hybrid-agent-select">Agent
        <select value={agentId} onChange={(event) => onAgent(event.target.value)}>
          {Object.entries(agentPresentation).map(([id, item]) => <option key={id} value={id}>{item.firstName} · {item.name}</option>)}
        </select></label>
      <button type="button" onClick={() => onNavigate("agents")}>Voir l’équipe ↗</button></div>
    <div className="preview-workspace"><section className="preview-card">
      <Scene position={`agent-${agentId}`} caption="BUREAU DE PRODUCTION · CONCEPT" />
      <div className="preview-card-body"><h2>Assistant conversationnel</h2>
        <Segmented label="Ressources de l’espace de travail" options={tabs} value={tab} onChange={setTab} />
        <div className="hybrid-demo-label">EXEMPLES FICTIFS · AUCUNE DONNÉE RÉELLE</div>
        {tab === "Conversation" ? <div className="hybrid-conversation">
          <div className="hybrid-message hybrid-message-user"><span>VOUS · EXEMPLE</span><p>Préparons ensemble le prochain projet.</p></div>
          <div className="hybrid-message"><span>{agent.firstName.toUpperCase()} · EXEMPLE</span><p>Nous pouvons commencer par clarifier les objectifs et les prochaines étapes. Cet échange est illustratif et aucune réponse n’a été générée.</p></div>
        </div> : <div className="hybrid-resource-list">{resourceExamples[tab].map(([title, detail]) =>
          <article key={title}><span aria-hidden="true">▤</span><div><strong>{title}</strong><small>{detail}</small></div><span>Non connecté</span></article>)}</div>}
        {tab === "Conversation" && <div className="hybrid-composer">
          <label htmlFor="preview-message">Message à {agent.firstName}</label>
          <textarea id="preview-message" placeholder="Conversation indisponible en démonstration" disabled />
          <button type="button" disabled>Envoyer</button>
        </div>}
        <Link href="/" prefetch={false}>Ouvrir l’interface métier de démonstration ↗</Link>
        <div className="preview-tools">{["Documents", "Fichiers", "Modèles", "Notes"].map((item) =>
          <button type="button" key={item} onClick={() => setTab(item)}><strong>{item}</strong><span>Non connecté</span></button>)}</div></div>
    </section><div className="hybrid-context"><section className="preview-card preview-card-body">
      <span className="hybrid-eyebrow">EXPERTISE</span><h2>Objectifs et ressources</h2>
      <p>{profile.mission}</p><ul className="hybrid-profile-list">{profile.tasks.slice(0, 3).map((task) => <li key={task}>{task}</li>)}</ul>
      <p>Activité récente non connectée.</p></section>
      <SessionData>{({ workspaces }) => <AgentWidgets agentId={agentId} workspaces={workspaces}
        onOpenMissions={() => onNavigate("missions")} />}</SessionData></div></div>
  </>;
}

function AnalyticsPage() {
  const [period, setPeriod] = useState("30 jours");
  return <>
    <div className="preview-intro"><div><span className="demo-eyebrow">INTELLIGENCE D’AFFAIRES</span><h1>Analytics</h1>
      <p>Les indicateurs réels ne sont pas connectés à cette maquette.</p></div></div>
    <div className="hybrid-kpis">{["Activité des missions", "Performance agents", "Performance départements", "Tendances"].map((label) =>
      <div className="hybrid-kpi" key={label}><span>{label}</span><strong>—</strong><small>Non disponible</small></div>)}</div>
    <div className="preview-workspace"><section className="preview-card"><Scene position="analytics" caption="SALLE DE PILOTAGE · CONCEPT" />
      <div className="preview-card-body"><SectionHeading eyebrow="CENTRE D’ANALYSE" title="Performances & tendances"
        description={`Période sélectionnée : ${period}. Aucune donnée historique n’est connectée.`}>
        <Segmented label="Période d’analyse" options={["7 jours", "30 jours", "90 jours"]} value={period} onChange={setPeriod} /></SectionHeading>
        <div className="hybrid-demo-label">COURBE DÉCORATIVE · EXEMPLE FICTIF SANS VALEURS</div>
        <div className="hybrid-chart" role="img" aria-label="Courbe décorative fictive sans valeurs de performance">
          <svg viewBox="0 0 600 150" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 120 C70 110 75 82 140 95 S220 72 270 78 S350 36 400 55 S505 25 600 30" />
          </svg><div><span>Début de période</span><span>Fin de période</span></div>
        </div>
        <p>Les écrans de l’illustration sont décoratifs et ne représentent pas des données métier.</p></div></section>
      <aside className="preview-card preview-card-body"><span className="hybrid-eyebrow">SYNTHÈSE</span><h2>Indicateurs</h2>
        {["Prospects", "Missions actives", "Réponses", "Performances par département"].map((label) =>
          <div className="preview-stat" key={label}><span>{label}</span><strong>Non disponible</strong></div>)}</aside></div>
  </>;
}

function SettingsPage() {
  const [category, setCategory] = useState(settings[0]);
  return <>
    <div className="preview-intro"><div><span className="demo-eyebrow">ADMINISTRATION</span><h1>Paramètres</h1>
      <p>Configuration et accès de l’entreprise.</p></div></div>
    <div className="preview-workspace"><aside className="preview-card preview-card-body"><h2>Catégories</h2>
      <div className="hybrid-settings-nav" role="group" aria-label="Catégories de paramètres">
        {settings.map((name) => <button type="button" key={name} aria-pressed={name === category} onClick={() => setCategory(name)}>{name}<span aria-hidden="true">›</span></button>)}
      </div>
      <p>Les intégrations réelles sont désactivées en prévisualisation.</p></aside>
      <section className="preview-card"><Scene position="settings" caption="CENTRE DE CONFIGURATION · CONCEPT" />
        <div className="preview-card-body"><h2>{category === settings[0] ? "Profil de démonstration" : category}</h2>
          <p>Compte fictif en lecture seule ; les protections et permissions restent inchangées.</p>
          {category === settings[0] ? <SessionData>{({ profile, role }, setData) => <TenantAdministration profile={profile} role={role}
            onProfileChange={(value) => setData((previous) => ({ ...previous, profile: value }))} />}</SessionData>
            : <div className="hybrid-settings-detail"><div className="hybrid-demo-label">APERÇU · CONFIGURATION NON CONNECTÉE</div>
              {settingsDetails[category].map((item) => <div key={item}><span><strong>{item}</strong><small>Gestion indisponible dans cette démonstration</small></span>
                <button type="button" disabled>Configurer</button></div>)}
              <p>Aucune modification ni connexion externe ne peut être effectuée ici.</p></div>}</div></section></div>
  </>;
}

export default function PreviewSpaces({ page, agentId, onAgent, onNavigate }) {
  if (page === "agents") return <AgentsPage onAgent={onAgent} />;
  if (page === "departments") return <DepartmentsPage SessionData={SessionData} onAgent={onAgent} onNavigate={onNavigate} />;
  if (page === "workspace") return <WorkspacePage agentId={agentId} onAgent={onAgent} onNavigate={onNavigate} />;
  if (page === "analytics") return <AnalyticsPage />;
  if (page === "settings") return <SettingsPage />;
  if (page === "missions") return <MissionControl SessionData={SessionData} />;
  return null;
}
