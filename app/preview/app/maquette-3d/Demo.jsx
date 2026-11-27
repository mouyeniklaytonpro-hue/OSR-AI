"use client";

import Image from "next/image";
import { useState } from "react";
import PreviewSpaces from "./PreviewSpaces";
import { previewPresentation as agentPresentation } from "./preview-identities";
import illustration from "./siege-concept.webp";
import { BUILDING, DOORS, DOOR_WIDTH, SOUTH_ENTRY_WIDTH, ZONES } from "./layout.mjs";

const spaces = [
  { id: "hall", title: "Vue d’ensemble", icon: "⌂", description: "Accueil et circulation entre les espaces." },
  { id: "agents", title: "Agents IA", icon: "✧", description: "Les postes des six agents configurés." },
  { id: "departments", title: "Départements", icon: "◇", description: "Un espace pour les équipes et la collaboration." },
  { id: "workspace", title: "Espace de travail", icon: "▣", description: "Production, conversations et ressources." },
  { id: "analytics", title: "Analytics", icon: "▥", description: "Salle de pilotage et de visualisation." },
  { id: "settings", title: "Paramètres", icon: "⚙", description: "Centre de configuration et d’administration." },
  { id: "missions", title: "Mission Control", icon: "◎", description: "Supervision des missions et validation humaine." },
];

export function FloorPlan({ selected }) {
  return <svg viewBox={`0 0 ${BUILDING.width} ${BUILDING.depth}`} role="img"
    aria-label="Plan à l’échelle : 36 mètres sur 30, hall central et six pièces">
    {ZONES.map((zone) => <g key={zone.id}>
      <rect x={zone.x - zone.width / 2 + BUILDING.width / 2}
        y={zone.z - zone.depth / 2 + BUILDING.depth / 2} width={zone.width} height={zone.depth}
        fill={zone.id === selected ? "#625075" : zone.id === "hall" ? "#283b72" : "#171d38"}
        stroke="#c6a15b" strokeWidth=".15" />
      <text x={zone.x + BUILDING.width / 2} y={zone.z + BUILDING.depth / 2}
        textAnchor="middle" dominantBaseline="middle" fontSize=".9" fill="#f4f0e7">{zone.label}</text>
    </g>)}
    {[BUILDING.band, BUILDING.band * 2].flatMap((x) => DOORS.map((z) =>
      <line key={`${x}:${z}`} x1={x} x2={x} y1={z + BUILDING.depth / 2 - DOOR_WIDTH / 2}
        y2={z + BUILDING.depth / 2 + DOOR_WIDTH / 2} stroke="#101326" strokeWidth=".3" />))}
    <line x1={(BUILDING.width - SOUTH_ENTRY_WIDTH) / 2} x2={(BUILDING.width + SOUTH_ENTRY_WIDTH) / 2}
      y1={BUILDING.depth} y2={BUILDING.depth} stroke="#101326" strokeWidth=".3" />
  </svg>;
}

function BuildingIllustration({ selected, onSelect, mode }) {
  if (mode === "plan") return <div className="demo-plan"><FloorPlan selected={selected} /></div>;
  if (mode === "list") return <div className="demo-space-list">
    {spaces.map((space) => <button key={space.id} type="button" onClick={() => onSelect(space.id)}
      aria-pressed={selected === space.id}><span>{space.icon}</span><strong>{space.title}</strong><small>{space.description}</small></button>)}
  </div>;
  return <div className="demo-illustration">
    <Image src={illustration} alt="Illustration conceptuelle du siège : six espaces aménagés autour du hall central"
      sizes="(max-width: 760px) 100vw, (max-width: 1200px) 70vw, 55vw" priority unoptimized />
  </div>;
}

function ConversationPanel({ onOpenJarvis }) {
  return <aside className="demo-panel demo-conversation" aria-label="Conversations">
    <div className="demo-panel-heading"><Image src={agentPresentation.jarvis.portrait} alt="" width={46} height={46} unoptimized />
      <div><span className="demo-eyebrow">COORDINATION CENTRALE</span><h2>Conversations avec Jarvis</h2></div></div>
    <div className="demo-conversation-body">
      <p>Votre adjoint de direction coordonne les expertises de votre équipe.</p>
      <button type="button" className="demo-primary-link" onClick={onOpenJarvis}>Ouvrir son espace ↗</button>
      <p className="demo-disclaimer">Aucune conversation réelle n’est connectée à cette démonstration.</p>
    </div>
  </aside>;
}

function OverviewPanel({ onNavigate }) {
  return <aside className="demo-right">
    <section className="demo-panel demo-stats">
      <div className="demo-panel-heading"><span className="demo-heading-icon">▥</span><h2>Vue globale</h2></div>
      <p>Les données métier ne sont pas connectées à cette maquette.</p>
      <div className="demo-metrics">{["Prospects", "Missions actives", "Réponses"].map((metric) =>
        <div key={metric}><strong>—</strong><span>{metric}</span></div>)}</div>
    </section>
    <section className="demo-panel">
      <div className="demo-panel-heading"><span className="demo-heading-icon">✧</span><h2>Activité des agents</h2></div>
      <p>Statuts et activités non disponibles dans cette prévisualisation.</p>
    </section>
    <section className="demo-panel">
      <div className="demo-panel-heading"><span className="demo-heading-icon">◎</span><h2>Missions en cours</h2></div>
      <p>Aucune mission réelle n’est chargée ici.</p>
      <button type="button" className="demo-text-action" onClick={() => onNavigate("missions")}>Ouvrir Mission Control ↗</button>
    </section>
    <section className="demo-panel">
      <div className="demo-panel-heading"><span className="demo-heading-icon">▥</span><h2>Performance globale</h2></div>
      <p>Historique non disponible dans cette démonstration.</p>
      <button type="button" className="demo-text-action" onClick={() => onNavigate("analytics")}>Consulter Analytics ↗</button>
    </section>
  </aside>;
}

export default function Demo() {
  const [selected, setSelected] = useState("hall");
  const [mode, setMode] = useState("illustration");
  const [agentId, setAgentId] = useState("marketing-seo");
  const openAgent = (id) => { setAgentId(id); setSelected("workspace"); };
  return <main className={`demo-shell${selected === "departments" ? " demo-shell-departments" : ""}`}>
    <header className="demo-topbar">
      <div className="demo-brand"><span aria-hidden="true">◈</span> OSR-AI</div>
      <nav className="demo-nav" aria-label="Espaces du siège">
        {spaces.map((space) => <button type="button" key={space.id} onClick={() => setSelected(space.id)}
          aria-current={space.id === selected ? "page" : undefined}><span aria-hidden="true">{space.icon}</span> {space.title}</button>)}
      </nav>
      <span className="demo-preview-badge">DÉMONSTRATION</span>
    </header>
    {selected === "hall" ? <div className="demo-layout">
      <section className="demo-center" aria-label="Siège OSR-AI">
        <div className="demo-center-heading">
          <div><span className="demo-eyebrow">VOTRE CENTRE DE PILOTAGE</span><h1>Mon entreprise OSR-AI</h1><p>Une vision d’ensemble pour piloter votre activité.</p></div>
          <div className="demo-view-switch" role="group" aria-label="Mode de représentation">
            {[["illustration", "Illustration"], ["plan", "Plan"], ["list", "Accès rapides"]].map(([value, label]) =>
              <button type="button" key={value} aria-pressed={mode === value} onClick={() => setMode(value)}>{label}</button>)}
          </div>
        </div>
        <BuildingIllustration mode={mode} selected={selected} onSelect={setSelected} />
        <p className="demo-illustration-note">{mode === "illustration"
          ? "Illustration conceptuelle de l’entreprise · écrans décoratifs sans données réelles."
          : mode === "plan" ? "Plan conceptuel à l’échelle : 36 × 30 m · façade sud en bas." : "Sélectionnez un espace pour y accéder."}</p>
        <ConversationPanel onOpenJarvis={() => openAgent("jarvis")} />
        <section className="demo-panel demo-overview-team">
          <div className="hybrid-heading"><div><span className="hybrid-eyebrow">VOTRE ÉQUIPE</span><h2>Les expertises à vos côtés</h2>
            <p>Identités de la maquette · activité réelle non connectée</p></div>
            <button type="button" className="hybrid-action" onClick={() => setSelected("agents")}>Voir les agents ↗</button></div>
          <div className="demo-agent-grid">{Object.entries(agentPresentation).map(([id, agent]) =>
            <button type="button" className="demo-agent-card" key={id} onClick={() => openAgent(id)}>
              <Image src={agent.portrait} alt="" width={44} height={44} unoptimized />
              <span><strong>{agent.firstName}</strong><span>{agent.name}</span></span></button>)}</div>
        </section>
      </section>
      <OverviewPanel onNavigate={setSelected} />
    </div> : <div className={selected === "missions" ? "mc-page" : "preview-page"}>
      <PreviewSpaces page={selected} agentId={agentId} onAgent={openAgent} onNavigate={setSelected} />
    </div>}
  </main>;
}
