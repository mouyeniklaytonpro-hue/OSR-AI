"use client";

import { useState, type CSSProperties } from "react";
import { AGENT_PROFILES, type AgentId } from "@/lib/agents";
import { agentVisualConfig } from "@/lib/agent-visual-config";
import { previewAgents } from "../../preview/mock-data";
import SphereAvatar from "./SphereAvatar";
import "./agent-gallery.css";

const agents = [
  { id: "marketing-seo", previewId: "alex", skills: ["Campagnes", "SEO", "Réseaux sociaux"] },
  { id: "content-creative", previewId: "lina", skills: ["Rédaction", "Visuels", "Vidéo"] },
  { id: "business-strategist", previewId: "marcus", skills: ["Étude de marché", "Offres et tarifs", "Plan de croissance"] },
  { id: "sales-analytics", previewId: "elena", skills: ["Prospects", "Ventes", "Prévisions"] },
  { id: "training-executive", previewId: "yanis", skills: ["Formation", "Documentation", "Organisation"] },
  { id: "darius", previewId: "darius", skills: ["Sport", "Nutrition", "Sommeil"] },
  { id: "nisha", previewId: "nisha", skills: ["Budget", "Abonnements", "Épargne"] },
  { id: "kaito", previewId: "kaito", skills: ["Démarches", "Achats", "Tâches"] },
  { id: "naomi", previewId: "naomi", skills: ["Sorties", "Voyages", "Loisirs"] },
] as const;

type GalleryAgent = (typeof agents)[number];

const skillIcons = [
  <path key="campaign" d="M3 10v4h4l9 4V6l-9 4H3Zm4 4 1 5h3l-1-4M19 9l2-1M19 12h3M19 15l2 1" />,
  <path key="search" d="M10 17a7 7 0 1 1 0-14 7 7 0 0 1 0 14Zm5-2 6 6" />,
  <path key="share" d="M8 12 16 7M8 12l8 5M8 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm13-6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm0 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z" />,
];

function isAvailableAgent(agent: GalleryAgent): agent is Extract<GalleryAgent, { id: AgentId }> {
  return agent.id in AGENT_PROFILES;
}

function description(agent: GalleryAgent) {
  if (isAvailableAgent(agent)) return AGENT_PROFILES[agent.id].description;
  const profile = previewAgents.agents.find((item) => item.id === agent.previewId);
  if (!profile) throw new Error(`Profil de présentation introuvable : ${agent.previewId}`);
  return profile.description;
}

export default function AgentGallery({ preview, onDiscuss, onOpenDirectory }: {
  preview: boolean;
  onDiscuss: (agentId: AgentId) => void;
  onOpenDirectory: () => void;
}) {
  const [selectedId, setSelectedId] = useState<GalleryAgent["id"]>("marketing-seo");
  const selected = agents.find((agent) => agent.id === selectedId);
  if (!selected) throw new Error(`Agent introuvable : ${selectedId}`);
  const visual = agentVisualConfig[selected.id];
  const available = isAvailableAgent(selected) && visual.available;
  const color: CSSProperties & { "--gallery-agent-color": string } = { "--gallery-agent-color": visual.color };

  return <section className="agent-gallery" aria-label="Agents IA">
    <header className="agent-gallery-heading">
      <div><h1>Agents IA</h1><p>Votre équipe de 9 agents spécialisés.</p></div>
      <button type="button" className="agent-gallery-legacy" onClick={onOpenDirectory}>Ouvrir l’annuaire détaillé</button>
    </header>
    <div className="agent-gallery-layout">
      <nav className="agent-gallery-roster" aria-label="Choisir un agent">
        {(["Work Support", "Life Support"] as const).map((division) => <section key={division}>
          <h2>{division} <span>· {division === "Work Support" ? "Performance & Business" : "Équilibre & Quotidien"}</span></h2>
          {agents.filter((agent) => agentVisualConfig[agent.id].division === division).map((agent) => {
            const item = agentVisualConfig[agent.id];
            return <button type="button" key={agent.id} className="agent-gallery-choice"
              aria-pressed={selectedId === agent.id} onClick={() => setSelectedId(agent.id)}>
              <SphereAvatar agentId={agent.id} size="sm" />
              <span><strong>{item.name}</strong><small>{item.role}</small>
                {!item.available && <small className="agent-gallery-soon">Bientôt disponible</small>}
              </span>
            </button>;
          })}
        </section>)}
      </nav>
      <article className="agent-gallery-detail" style={color} aria-label={`Fiche de ${visual.name}`}>
        <div className="agent-gallery-identity">
          <SphereAvatar agentId={selected.id} size="xl" glow />
          <h2>{visual.name}</h2><p>{visual.role}</p>
        </div>
        <div className="agent-gallery-info">
          <p className="agent-gallery-description">{description(selected)}</p>
          <ul className="agent-gallery-skills" aria-label={`Compétences de ${visual.name}`}>
            {selected.skills.map((skill, index) => <li key={skill}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{skillIcons[index]}</svg>{skill}
            </li>)}
          </ul>
          <section className="agent-gallery-placeholder"><h3>Missions en cours</h3><p>Bientôt disponible</p></section>
          <section className="agent-gallery-placeholder"><h3>Dernière activité</h3><p>Bientôt disponible</p></section>
          <button type="button" className="agent-gallery-discuss"
            disabled={!available || preview}
            onClick={() => { if (isAvailableAgent(selected)) onDiscuss(selected.id); }}>
            {!available ? "Bientôt disponible" : `Discuter avec ${visual.name}`}
          </button>
          {preview && available && <small>Conversation désactivée en prévisualisation.</small>}
        </div>
      </article>
    </div>
  </section>;
}
