"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { previewAgents as data, type PreviewAgent, type PreviewDivision } from "../mock-data";
import "../styles/agents.css";

type AgentId = (typeof data.agents)[number]["id"];
type Filter = (typeof data.filters)[number];
type Tab = (typeof data.tabs)[number];

function Portrait({ agent }: { agent: PreviewAgent }) {
  return <Image src={agent.photo} alt="" width={300} height={300} unoptimized />;
}

function InertButton({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return <button type="button" className={className} aria-disabled="true" aria-describedby="agents-disabled-note" aria-label={label} title="Désactivé en aperçu">{children}</button>;
}

export default function Agents() {
  const [selectedId, setSelectedId] = useState<AgentId>("darius");
  const [filter, setFilter] = useState<Filter>("Tous les agents");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [tab, setTab] = useState<Tab>("Conversation");
  const pageRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const selected: PreviewAgent = data.agents.find((agent) => agent.id === selectedId) ?? data.agents[5];
  const visibleAgents = data.agents.filter((agent) => filter === "Tous les agents" || agent.division === filter || agent.filter === filter);
  const divisions: readonly PreviewDivision[] = ["WORK SUPPORT", "LIFE SUPPORT"];
  const filterLabel = (item: Filter) => item === "WORK SUPPORT" ? "Work Support (5)" : item === "LIFE SUPPORT" ? "Life Support (4)" : item;
  const mainSkills = selected.modules.length ? selected.modules : [...selected.skills, selected.mission].slice(0, 4);
  const quickActions = selected.actions?.slice(0, 3) ?? selected.skills.slice(0, 3).map((skill) => `Explorer : ${skill}`);

  useEffect(() => {
    const page = pageRef.current;
    const shell = page?.closest(".osr-app");
    const header = shell?.querySelector<HTMLElement>(".osr-header");
    const notice = shell?.querySelector<HTMLElement>(".osr-preview-notice");
    if (!page || !header) return;
    const update = () => {
      page.style.setProperty("--agents-header-height", `${header.getBoundingClientRect().height}px`);
      page.style.setProperty("--agents-notice-height", `${notice?.getBoundingClientRect().height ?? 0}px`);
    };
    const observer = new ResizeObserver(update);
    observer.observe(header);
    if (notice) observer.observe(notice);
    update();
    return () => observer.disconnect();
  }, []);

  function selectAgent(id: AgentId) {
    setSelectedId(id);
    if (window.matchMedia("(max-width: 1365px)").matches) {
      detailRef.current?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        block: "start",
      });
    }
  }

  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const direction = event.key === "ArrowRight" ? 1 : -1;
    const next = (index + direction + data.tabs.length) % data.tabs.length;
    setTab(data.tabs[next]);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  return (
    <div ref={pageRef} className="preview-dashboard preview-agents-page" aria-label="Agents IA fictifs">
      <header className="agents-heading">
        <div><h2>Agents IA</h2><p>Découvrez vos 9 experts IA spécialisés dans cette maquette fictive.</p></div>
        <div className="agents-heading-actions">
          <span className="agents-online">● 9 agents en ligne</span>
          <InertButton className="agents-button">✧ &nbsp; Automatisations</InertButton>
          <InertButton className="agents-button agents-button--gold">+ &nbsp; Nouveau workflow</InertButton>
        </div>
      </header>
      <p className="agents-fiction" id="agents-disabled-note">Données et activités fictives — actions désactivées en aperçu.</p>
      <section className="agents-metrics" aria-label="Indicateurs fictifs">
        {data.metrics.map((metric) => <article className="glass agents-metric" key={metric.label}>
          <span className="agents-metric-icon" aria-hidden="true">{metric.icon}</span>
          <div><strong>{metric.value}</strong><small>{metric.label}</small></div>
          {"change" in metric && <span className="agents-change">↗ {metric.change}</span>}
        </article>)}
      </section>
      <div className="agents-layout">
        <section className="agents-roster" aria-label="Liste des agents fictifs">
          <div className="agents-toolbar">
            <div className="agents-toolbar-primary">
              <div className="agents-filters agents-division-filters" role="group" aria-label="Filtrer par division">
                {data.filters.slice(0, 3).map((item) => <button key={item} type="button" aria-pressed={filter === item} onClick={() => setFilter(item)}>{filterLabel(item)}</button>)}
              </div>
              <div className="agents-views" role="group" aria-label="Affichage des agents">
                <button type="button" aria-label="Vue grille" aria-pressed={view === "grid"} onClick={() => setView("grid")}>▦</button>
                <button type="button" aria-label="Vue liste" aria-pressed={view === "list"} onClick={() => setView("list")}>☰</button>
              </div>
            </div>
            <div className="glass agents-filters agents-specialty-filters" role="group" aria-label="Filtrer par spécialité">
              {data.filters.slice(3).map((item) => <button key={item} type="button" aria-pressed={filter === item} onClick={() => setFilter(item)}>{filterLabel(item)}</button>)}
            </div>
          </div>
          {divisions.map((division) => {
            const agents = visibleAgents.filter((agent) => agent.division === division);
            if (!agents.length) return null;
            return <section className="glass agents-division" key={division} aria-label={division}>
              <div className="agents-division-heading">
                <h3><span aria-hidden="true">{division === "WORK SUPPORT" ? "▣" : "♡"}</span> {division === "WORK SUPPORT" ? "Work Support" : "Life Support"} <span className="agents-division-subtitle">— {division === "WORK SUPPORT" ? "Performance & Business" : "Équilibre & Quotidien"}</span></h3>
                <span className="agents-division-count">{division === "WORK SUPPORT" ? 5 : 4} agents</span>
                <InertButton className="agents-manage-division">Gérer la division →</InertButton>
              </div>
              <div className={`agents-grid${division === "WORK SUPPORT" ? " agents-grid--work" : " agents-grid--life"}${view === "list" ? " is-list" : ""}`}>
            {agents.map((agent) => <article key={agent.id} className={`glass glass--interactive agent-card${selectedId === agent.id ? " is-selected" : ""}`} style={{ "--tint": agent.tint } as CSSProperties}>
              <button type="button" className="agents-card-select" aria-pressed={selectedId === agent.id} aria-label={`Sélectionner ${agent.name}, ${agent.role}`} onClick={() => selectAgent(agent.id)}>
                <span className="agents-card-art">
                  <span className="agents-card-status"><span className="agents-online agents-card-online">● En ligne</span></span>
                  <span className="agents-card-photo"><Portrait agent={agent} /><span className="agents-card-copy"><strong>{agent.name}</strong><span>{agent.role}</span></span></span>
                </span>
                <span className="agents-card-metrics"><span><i aria-hidden="true">▥ </i>{agent.tasks} tâches</span><span><i aria-hidden="true">◎ </i>{agent.success} %</span></span>
              </button>
              <InertButton className="agents-card-arrow" label={`Action rapide pour ${agent.name}`}>→</InertButton>
            </article>)}
              </div>
            </section>;
          })}
        </section>
        <aside ref={detailRef} className="glass glass--strong agents-detail" aria-label={`Détail fictif de ${selected.name}`}>
          <div className="agents-detail-main">
          <div className="agents-detail-top">
          <div className="agents-detail-heading">
            <div className="agents-detail-portrait" style={{ "--tint": selected.tint } as CSSProperties}><Portrait agent={selected} /></div>
            <div><h3>{selected.name} <span className="agents-online">● En ligne</span></h3><strong>{selected.role}</strong><p>{selected.description}</p></div>
          </div>
          <div className="agents-tabs" role="tablist" aria-label="Détail de l’agent">
            {data.tabs.map((item, index) => <button key={item} type="button" role="tab" id={`agents-tab-${index}`} aria-controls="agents-tab-panel" aria-selected={tab === item} tabIndex={tab === item ? 0 : -1} onClick={() => setTab(item)} onKeyDown={(event) => navigateTabs(event, index)}>{item}</button>)}
          </div>
          </div>
          <div className="agents-tab-panel" role="tabpanel" id="agents-tab-panel" aria-labelledby={`agents-tab-${data.tabs.indexOf(tab)}`} tabIndex={0}>
            {tab === "Conversation" ? <div className="agents-conversation">
              <p className="agents-message agents-message--user"><strong>Vous · exemple fictif</strong><br />{selected.conversation?.question ?? `${selected.name}, ${data.conversation.question}`}</p>
              {selected.conversation
                ? <div className="agents-message"><strong>{selected.name} · exemple fictif</strong><p>{selected.conversation.answer}</p></div>
                : <div className="agents-message"><strong>✓ {data.conversation.title}</strong><p>{data.conversation.summary}</p><ul>{data.conversation.results.map((item) => <li key={item}>{item}</li>)}</ul><strong>Optimisations proposées :</strong><ol>{data.conversation.recommendations.map((item) => <li key={item}>{item}</li>)}</ol></div>}
            </div> : <p className="agents-empty">Aucune donnée fictive dans cet onglet.</p>}
          </div>
          </div>
          <div className="agents-detail-tools">
          <div className="agents-capabilities">
            <h4>Compétences de {selected.name} <span>· Prototype visuel</span></h4>
            <ul className="agents-skill-pills">{mainSkills.slice(0, 4).map((skill) => <li key={skill}><span aria-hidden="true">✧</span>{skill}</li>)}</ul>
            {mainSkills.length > 4 && <details className="agents-more-skills" key={selected.id}>
              <summary>Voir tout les modules</summary>
              <ul className="agents-skill-pills">{mainSkills.slice(4).map((skill) => <li key={skill}><span aria-hidden="true">✧</span>{skill}</li>)}</ul>
            </details>}
            {selected.disclaimer && <p className="agents-disclaimer">{selected.disclaimer}</p>}
            {selected.id === "kaito" && <div className="agents-autonomy">
              <strong>Autonomie graduée · prévue</strong>
              <p>Autonome : recherche, comparaison, préparation de commande.</p>
              <p>Validation obligatoire : achat, paiement, résiliation contractuelle, envoi de documents sensibles.</p>
            </div>}
            <p className="agents-foundations">Profils, permissions, mémoire et validation humaine : à venir.</p>
          </div>
          <div className="agents-quick-actions">{quickActions.map((action) => <InertButton key={action} className="agents-quick-action"><span aria-hidden="true">✧</span><span>{action}</span></InertButton>)}</div>
          <div className="agents-compose"><input aria-label={`Message à ${selected.name}`} aria-describedby="agents-disabled-note" aria-disabled="true" readOnly title="Désactivé en aperçu" placeholder={`Écrire un message à ${selected.name}…`} /><InertButton className="agents-send" label="Envoyer">➤</InertButton></div>
          </div>
        </aside>
      </div>
    </div>
  );
}
