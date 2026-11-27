"use client";

import { useEffect, useState, type FormEvent } from "react";
import { missionRequest } from "@/lib/mission-interface";
import type { MissionLifecycle } from "@/lib/mission-lifecycle";

type Version = {
  id: string; version: number; content: string; createdAt: string; isLatest: boolean;
  submittedByUserId: string | null; agentName: string | null;
};
type Decision = {
  id: string; actorUserId: string; createdAt: string;
  details: { version: number; decision: string; comment: string };
};
export type Deliverable = {
  id: string; title: string; status: "draft" | "submitted" | "accepted" | "rejected" | "correction_requested";
  createdAt: string; required: boolean; versions: Version[]; decisions: Decision[]; canReview: boolean;
};
type Member = { userId: string; name: string; role: string };
const labels: Record<Deliverable["status"], string> = {
  draft: "Brouillon", submitted: "En attente de validation", accepted: "Validé",
  rejected: "Refusé", correction_requested: "À corriger",
};
const decisions: Record<string, string> = {
  accepted: "Validé", rejected: "Refusé", correction_requested: "Correction demandée",
};
function date(value: string) {
  return new Date(value).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
}

export function DeliverableSummary({ item }: { item: Deliverable }) {
  const origin = item.versions.find((version) => version.agentName);
  return <>
    <strong>{item.title}</strong> <span className={`osr-deliverable-status osr-deliverable-${item.status}`}>{labels[item.status]}</span>
    <p>Créé le {date(item.createdAt)} · {item.required ? "Obligatoire" : "Facultatif"} · {origin ? `Agent : ${origin.agentName}` : "Origine non disponible ou humaine"}</p>
    {!item.versions.length && <p>Contenu non partagé ou aucune version disponible.</p>}
  </>;
}

export function DeliverableCard({ item, scope, lifecycle, canManage, members, pending, post }: {
  item: Deliverable; scope: { workspaceId: string; missionId: string }; lifecycle: MissionLifecycle;
  canManage: boolean; members: Member[]; pending: boolean;
  post: (body: Record<string, unknown>, message: string) => Promise<boolean>;
}) {
  const [versionId, setVersionId] = useState(item.versions.at(-1)?.id ?? "");
  const [compareId, setCompareId] = useState("");
  const [comment, setComment] = useState("");
  const [content, setContent] = useState("");
  const [memberId, setMemberId] = useState("");
  const version = item.versions.find((entry) => entry.id === versionId) ?? item.versions.at(-1);
  const comparison = item.versions.find((entry) => entry.id === compareId);
  async function review(decision: "accepted" | "correction_requested") {
    if (!version || !comment.trim()) return;
    if (await post({ ...scope, action: "review_deliverable", deliverableId: item.id, versionId: version.id, decision, comment },
      decision === "accepted" ? "Livrable validé." : "Correction demandée ; la mission est repassée en cours.")) setComment("");
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await post({ ...scope, action: "submit_deliverable", deliverableId: item.id, content }, "Nouvelle version soumise. Une autre personne devra la valider.")) setContent("");
  }
  return <article className="osr-mission-task">
    <DeliverableSummary item={item} />
    {item.versions.length > 0 && <>
      <label className="osr-deliverable-label">Version consultée
        <select value={version?.id ?? ""} onChange={(event) => setVersionId(event.target.value)}>
          {item.versions.map((entry) => <option key={entry.id} value={entry.id}>Version {entry.version} · {date(entry.createdAt)}{entry.isLatest ? " · actuelle" : ""}</option>)}
        </select>
      </label>
      {version && <><p>Soumise par : {version.agentName ? `agent ${version.agentName}` : version.submittedByUserId ? "utilisateur humain" : "origine indisponible"}</p>
        <div className="osr-deliverable-content">{version.content}</div></>}
      {item.versions.length > 1 && <>
        <label className="osr-deliverable-label">Comparer avec
          <select value={compareId} onChange={(event) => setCompareId(event.target.value)}>
            <option value="">Aucune comparaison</option>
            {item.versions.filter((entry) => entry.id !== version?.id).map((entry) => <option key={entry.id} value={entry.id}>Version {entry.version}</option>)}
          </select>
        </label>
        {comparison && comparison.id !== version?.id && <><p>Version {comparison.version}</p><div className="osr-deliverable-content">{comparison.content}</div></>}
      </>}
    </>}
    <h5>Décisions accessibles</h5>
    {item.decisions.length ? <ul>{item.decisions.map((decision) => <li key={decision.id}>
      {decisions[decision.details.decision] ?? decision.details.decision} · Version {decision.details.version} · {date(decision.createdAt)} · Auteur : {decision.actorUserId}<br />{decision.details.comment}
    </li>)}</ul> : <p>Aucune décision accessible.</p>}
    {item.canReview && version?.isLatest && <div className="osr-mission-form">
      <label>Commentaire de décision<textarea required maxLength={4000} value={comment} onChange={(event) => setComment(event.target.value)} /></label>
      <div className="osr-mission-actions">
        <button type="button" disabled={pending || !comment.trim()} onClick={() => void review("accepted")}>Valider le livrable</button>
        <button type="button" disabled={pending || !comment.trim()} onClick={() => void review("correction_requested")}>Demander une correction</button>
      </div>
    </div>}
    {canManage && lifecycle === "in_progress" && ["draft", "rejected", "correction_requested"].includes(item.status) &&
      <form className="osr-mission-form" onSubmit={(event) => void submit(event)}>
        <label>Contenu de la nouvelle version humaine<textarea required maxLength={50000} value={content} onChange={(event) => setContent(event.target.value)} /></label>
        <button type="submit" disabled={pending || !content.trim()}>Soumettre une nouvelle version</button>
      </form>}
    {canManage && version && members.length > 0 && <div className="osr-mission-form">
      <label>Collaborateur<select value={memberId} onChange={(event) => setMemberId(event.target.value)}>
        <option value="">Sélectionner un collaborateur</option>
        {members.filter((member) => member.role !== "owner").map((member) => <option key={member.userId} value={member.userId}>{member.name}</option>)}
      </select></label>
      <p className="osr-mission-note">Deux actions explicites sont nécessaires : autoriser la validation de la mission, puis partager la version sélectionnée. Une nouvelle version exige un nouveau partage.</p>
      <div className="osr-mission-actions">
        <button type="button" disabled={pending || !memberId} onClick={() => {
          if (window.confirm("Partager cette mission et autoriser ce collaborateur à valider ses livrables explicitement partagés ?"))
            void post({ ...scope, action: "share", userId: memberId, canValidate: true }, "Mission partagée avec droit de validation.");
        }}>Autoriser la validation de la mission</button>
        <button type="button" disabled={pending || !memberId} onClick={() => {
          if (window.confirm(`Partager explicitement la version ${version.version} avec ce collaborateur ?`))
            void post({ ...scope, action: "grant_version_share", userId: memberId, versionId: version.id }, "Version partagée.");
        }}>Partager cette version</button>
      </div>
    </div>}
  </article>;
}

export default function DeliverablesPanel({ workspaceId, missionId, lifecycle, canManage, onChange }: {
  workspaceId: string; missionId: string; lifecycle: MissionLifecycle; canManage: boolean; onChange: () => void;
}) {
  const [items, setItems] = useState<Deliverable[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ workspaceId, missionId, view: "deliverables" });
    void missionRequest<{ deliverables: Deliverable[] }>(`/api/missions?${params}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setItems(result.deliverables); })
      .catch((failure: unknown) => { if (!controller.signal.aborted) { setItems(null); setError(failure instanceof Error ? failure.message : "Chargement impossible."); } });
    return () => controller.abort();
  }, [workspaceId, missionId, revision]);
  useEffect(() => {
    if (!canManage) return;
    const controller = new AbortController();
    void missionRequest<{ members: Member[] }>("/api/tenants/members", { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setMembers(result.members); })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Chargement des collaborateurs impossible."); });
    return () => controller.abort();
  }, [canManage]);
  async function post(body: Record<string, unknown>, message: string) {
    setPending(true); setError(""); setNotice("");
    try {
      await missionRequest("/api/missions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      setNotice(message); setRevision((value) => value + 1); onChange();
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "La demande a échoué.");
      setRevision((value) => value + 1);
      return false;
    } finally { setPending(false); }
  }
  return <section aria-label="Livrables de la mission">
    <h4>Livrables</h4>
    {error && <p className="osr-mission-error" role="alert">{error}</p>}
    {notice && <p className="osr-mission-notice" role="status">{notice}</p>}
    {!items && !error && <p role="status">Chargement des livrables…</p>}
    {items?.length === 0 && <p>Aucun livrable pour cette mission.</p>}
    {items?.map((item) => <DeliverableCard key={item.id} item={item} scope={{ workspaceId, missionId }}
      lifecycle={lifecycle} canManage={canManage} members={members} pending={pending} post={post} />)}
  </section>;
}
