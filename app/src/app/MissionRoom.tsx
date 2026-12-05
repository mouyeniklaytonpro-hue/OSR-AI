"use client";

import { useEffect, useState } from "react";
import { missionRequest, taskLabels } from "@/lib/mission-interface";
import type { Deliverable } from "./DeliverablesPanel";
import { alerts, dateLabel, isVisualAgentId, Progress, readyForReview } from "./MissionsHome";
import SphereAvatar from "./SphereAvatar";
import { missionUrl, type Mission, type MissionSnapshot } from "./useMissionOverview";
import "./mission-room.css";

export default function MissionRoom({ mission, snapshot, loading, error, preview, onBack, onOpenControl, onOpenJarvis }: {
  mission: Mission;
  snapshot?: MissionSnapshot;
  loading: boolean;
  error: string;
  preview: boolean;
  onBack: () => void;
  onOpenControl: () => void;
  onOpenJarvis: () => void;
}) {
  const [deliverables, setDeliverables] = useState<Deliverable[] | null>(null);
  const [deliverableError, setDeliverableError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void missionRequest<{ deliverables: Deliverable[] }>(
      missionUrl(mission.workspaceId, mission.id, "deliverables"), { signal: controller.signal },
    ).then((result) => {
      if (!controller.signal.aborted) setDeliverables(result.deliverables);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setDeliverableError(failure instanceof Error ? failure.message : "Chargement des livrables impossible.");
    });
    return () => controller.abort();
  }, [mission.workspaceId, mission.id]);

  const tasks = snapshot?.supervision.tasks;
  const status = alerts(mission, snapshot);
  const agents = new Map<string, NonNullable<typeof tasks>[number]>();
  for (const task of tasks ?? []) {
    if (task.agent) {
      const key = task.agent.id ?? task.agent.profileKey;
      if (!agents.has(key)) agents.set(key, task);
    }
  }
  const assigned = Array.from(agents.values());
  return <section className="mission-room" aria-label="Mission Room">
    <button className="mission-room-link" type="button" onClick={onBack}>← Retour aux missions</button>
    <header>
      <h1>{mission.objective || mission.request}</h1>
      <p>{dateLabel(mission)}</p>
      {preview && <p role="note">Exemple fictif · Prévisualisation en lecture seule</p>}
    </header>
    <div className="mission-room-status">
      {status.validation && <span>Validation requise</span>}
      {status.error && <span>Erreur ou attention</span>}
      {readyForReview(mission, snapshot) && <span>Prête à valider · Toutes les tâches réussies</span>}
      <button className="mission-room-link" type="button" onClick={onOpenControl}>Ouvrir Mission Control →</button>
    </div>
    {error && <p className="mission-room-error" role="alert">Erreur de suivi : {error}</p>}
    <div className="mission-room-scene">
      <div className="mission-room-gauge">
        <Progress snapshot={snapshot} detailLoading={loading} showUnavailable />
      </div>
      {!snapshot && loading && <p className="mission-room-loading" role="status">Chargement du suivi…</p>}
      {!snapshot && !loading && <p className="mission-room-loading">Suivi indisponible.</p>}
      {tasks?.length === 0 && <p className="mission-room-loading">Aucune tâche</p>}
      {tasks && tasks.length > 0 && assigned.length === 0 && <p className="mission-room-loading">Aucun agent attribué</p>}
      {assigned.slice(0, 3).map((task, index) => {
        const agent = task.agent!;
        const visual = isVisualAgentId(agent.profileKey) ? agent.profileKey : null;
        return <article className={`mission-room-agent mission-room-agent-${index + 1}`} key={agent.id ?? agent.profileKey}>
          {visual ? <SphereAvatar agentId={visual} size="lg" glow /> : <span className="mission-room-unknown" aria-label="Agent sans sphère configurée">Ø</span>}
          <h2>{agent.name}</h2><p>{task.description} · {taskLabels[task.status]}</p>
        </article>;
      })}
      {assigned.length > 3 && <span className="mission-room-more" aria-label={`${assigned.length - 3} autres agents`}>+{assigned.length - 3}</span>}
    </div>
    <div className="mission-room-bottom">
      <section aria-label="Livrables">
        <h2>Livrables</h2>
        {deliverableError ? <p className="mission-room-error" role="alert">Erreur de chargement des livrables : {deliverableError}</p> :
          deliverables === null ? <p role="status">Chargement des livrables…</p> :
            deliverables.length === 0 ? <p>Aucun livrable accessible.</p> :
              <ul>{deliverables.map((item) => <li key={item.id}>{item.title}</li>)}</ul>}
      </section>
      <div className="mission-room-conversation">
        <button type="button" onClick={onOpenJarvis}>Voir la conversation globale avec Jarvis →</button>
        <p>Cette conversation est globale et n’est pas liée à la mission.</p>
      </div>
    </div>
    <div className="mission-room-compose">
      <input aria-label="Écrire à l’équipe · Bientôt" placeholder="Écrire à l’équipe · Bientôt" disabled />
      <button type="button" disabled>Envoyer · Bientôt</button>
    </div>
  </section>;
}
