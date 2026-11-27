"use client";

import Image from "next/image";
import { useState } from "react";
import { AGENT_IDS, type AgentId } from "@/lib/agents";
import { agentPresentation } from "@/lib/agent-presentation";

interface OverviewAgentCarouselProps {
  onSelectAgent: (agentId: AgentId) => void;
  onOpenAgents: () => void;
}

const agentSpecialties: Record<AgentId, string> = {
  "marketing-seo": "Marketing & SEO",
  "content-creative": "Contenu & Création",
  "business-strategist": "Stratégie commerciale",
  "sales-analytics": "Ventes & Analytique",
  "training-executive": "Formation & Direction",
  jarvis: "Adjoint de direction / coordinateur central",
};

export const overviewAgents = AGENT_IDS.filter((agentId) => agentId !== "jarvis");

function OverviewAgentCard({
  agentId,
  onSelectAgent,
}: {
  agentId: AgentId;
  onSelectAgent: (agentId: AgentId) => void;
}) {
  const [portraitUnavailable, setPortraitUnavailable] = useState(false);
  const presentation = agentPresentation[agentId];
  const name = presentation.firstName;

  return (
    <button
      className="osr-overview-agent-card"
      type="button"
      aria-label={`Ouvrir l’espace de ${name}, ${agentSpecialties[agentId]}`}
      onClick={() => onSelectAgent(agentId)}
    >
      {portraitUnavailable ? (
        <span className="osr-overview-agent-fallback" aria-hidden="true">{name.slice(0, 1)}</span>
      ) : (
        <Image
          className="osr-overview-agent-portrait"
          src={presentation.portrait}
          alt=""
          width={68}
          height={68}
          draggable={false}
          loading="eager"
          unoptimized
          onError={() => setPortraitUnavailable(true)}
        />
      )}
      <span className="osr-overview-agent-icon" aria-hidden="true">{presentation.icon}</span>
      <span className="osr-overview-agent-copy">
        <span className="osr-overview-agent-name">{name}</span>
        <span className="osr-overview-agent-specialty">{agentSpecialties[agentId]}</span>
      </span>
    </button>
  );
}

export default function OverviewAgentCarousel({
  onSelectAgent,
  onOpenAgents,
}: OverviewAgentCarouselProps) {
  return (
    <section
      className="osr-overview-agent-carousel"
      aria-label="Découvrir les agents IA"
    >
      <div className="osr-overview-agent-track">
        {overviewAgents.map((agentId) => (
          <OverviewAgentCard
            key={agentId}
            agentId={agentId}
            onSelectAgent={onSelectAgent}
          />
        ))}
        <button className="osr-overview-directory-card" type="button" onClick={onOpenAgents}>
          <span aria-hidden="true">✦</span>
          <strong>Découvrir l’équipe</strong>
          <small>Voir tous les agents →</small>
        </button>
      </div>
    </section>
  );
}
