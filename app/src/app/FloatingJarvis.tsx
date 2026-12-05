"use client";

import { useEffect, useState } from "react";
import { AGENT_IDS, type AgentId } from "../lib/agents";
import { agentVisualConfig, type VisualAgentId } from "../lib/agent-visual-config";
import SphereAvatar from "./SphereAvatar";
import ChatMarkdown from "./ChatMarkdown";

type Message = {
  role: "user" | "assistant";
  content: string;
  selectedAgents?: readonly AgentId[];
  humanApprovalRequired?: boolean;
};

export default function FloatingJarvis({ open, onOpen, onClose, selected, onSelect, messagesByAgent, draftsByAgent, onDraftChange, onSend, isSending, error, preview }: {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  selected: AgentId;
  onSelect: (id: AgentId) => void;
  messagesByAgent: Partial<Record<AgentId, readonly Message[]>>;
  draftsByAgent: Partial<Record<AgentId, string>>;
  onDraftChange: (id: AgentId, draft: string) => void;
  onSend: (id: AgentId) => void;
  isSending: boolean;
  error: string;
  preview: boolean;
}) {
  const [unavailableNotice, setUnavailableNotice] = useState("");
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const agent = agentVisualConfig[selected];
  const messages = messagesByAgent[selected] ?? [];
  const draft = draftsByAgent[selected] ?? "";
  const ids = Object.keys(agentVisualConfig) as VisualAgentId[];

  return <div className="ref-floating">
    {!open ? <button className="ref-floating-launcher" type="button" aria-label="Ouvrir la conversation Jarvis"
      aria-controls="floating-jarvis-panel" aria-expanded={false} onClick={onOpen}>
      <SphereAvatar agentId="jarvis" size="sm" glow />
    </button> : <section id="floating-jarvis-panel" className="ref-floating-panel" aria-label="Conversation avec les agents">
      <div className="ref-floating-top">
        <div className="ref-agent-selector" role="group" aria-label="Choisir un agent">
          {ids.map((id) => {
            const candidate = agentVisualConfig[id];
            const agentId = AGENT_IDS.find((value) => value === id);
            const unavailable = !candidate.available || !agentId;
            const title = `${candidate.name}${unavailable ? " · Bientôt disponible" : ""}`;
            return <button key={id} type="button" aria-label={title} aria-pressed={selected === id}
              aria-disabled={unavailable || undefined} data-tooltip={title} title={title}
              onClick={() => {
                if (unavailable || !agentId) {
                  setUnavailableNotice(`${candidate.name} · Bientôt disponible`);
                  return;
                }
                setUnavailableNotice("");
                onSelect(agentId);
              }}>
              <SphereAvatar agentId={id} size="xs" glow={selected === id} muted={unavailable} />
            </button>;
          })}
        </div>
        <button type="button" className="ref-panel-close" aria-label="Fermer la conversation" onClick={onClose}>×</button>
      </div>
      {unavailableNotice && <p className="ref-availability-notice" role="status">{unavailableNotice}</p>}
      <div className="ref-floating-agent">
        <SphereAvatar agentId={selected} size="md" glow />
        <div><strong>{agent.name}</strong><span>{agent.role}</span></div>
      </div>
      <div className="ref-floating-messages" aria-live="polite">
        <p className="ref-history-note">Conversation de cette session uniquement ; non conservée après rechargement.</p>
        {messages.length === 0 && <p>Comment puis-je vous aider ?</p>}
        {messages.map((message, index) => <article key={index} className={`ref-message is-${message.role}`}>
          <span>{message.role === "user" ? "Vous" : message.selectedAgents?.map((id) => agentVisualConfig[id].name).join(" · ") || "OSR-AI · Business Brain"}</span>
          {message.role === "assistant" ? <ChatMarkdown content={message.content} /> : <p>{message.content}</p>}
          {message.humanApprovalRequired && <small>Validation humaine requise avant toute action externe.</small>}
        </article>)}
        {error && <p role="alert">{error}</p>}
        {isSending && <p role="status">Une réponse est en préparation…</p>}
      </div>
      <form className="ref-floating-compose" onSubmit={(event) => { event.preventDefault(); onSend(selected); }}>
        <input aria-label={`Message à ${agent.name}`} value={draft} disabled={preview || isSending}
          placeholder={preview ? "Conversation désactivée en prévisualisation" : `Écrire à ${agent.name}…`}
          onChange={(event) => onDraftChange(selected, event.target.value)} />
        <button type="submit" disabled={preview || isSending || !draft.trim()}>Envoyer</button>
      </form>
      {preview && <p className="ref-history-note">Actions réelles désactivées en prévisualisation.</p>}
    </section>}
  </div>;
}
