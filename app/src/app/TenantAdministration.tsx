"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { CompanyProfile } from "@/lib/company-profile";

interface TenantMember {
  userId: string;
  name: string;
  email: string;
  role: "owner" | "admin" | "member" | "billing_admin";
}

function isTenantMember(value: unknown): value is TenantMember {
  if (typeof value !== "object" || value === null) return false;
  const member = value as Record<string, unknown>;
  return (
    typeof member.userId === "string" &&
    typeof member.name === "string" &&
    typeof member.email === "string" &&
    (member.role === "owner" ||
      member.role === "admin" ||
      member.role === "member" ||
      member.role === "billing_admin")
  );
}

interface TenantAdministrationProps {
  profile: CompanyProfile | null;
  role: string;
  onProfileChange: (profile: CompanyProfile) => void;
}

async function responseError(response: Response, fallback: string) {
  const payload: unknown = await response.json().catch(() => null);
  return typeof payload === "object" &&
    payload !== null &&
    "error" in payload &&
    typeof payload.error === "string"
    ? payload.error
    : fallback;
}

export default function TenantAdministration({
  profile,
  role,
  onProfileChange,
}: TenantAdministrationProps) {
  const [name, setName] = useState(profile?.name ?? "");
  const [services, setServices] = useState(profile?.services.join(", ") ?? "");
  const [deliveryModel, setDeliveryModel] = useState(profile?.deliveryModel ?? "");
  const [members, setMembers] = useState<TenantMember[]>([]);
  const [membersLoaded, setMembersLoaded] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"member" | "admin">("member");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  const canManage = role === "owner" || role === "admin";

  useEffect(() => {
    if (!canManage) return;
    const controller = new AbortController();
    void fetch("/api/tenants/members", {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(await responseError(response, "Impossible de charger les membres."));
        const data: unknown = await response.json();
        if (
          typeof data !== "object" ||
          data === null ||
          !("members" in data) ||
          !Array.isArray(data.members) ||
          !data.members.every(isTenantMember)
        ) {
          throw new Error("La liste des membres est invalide.");
        }
        setMembers(data.members);
      })
      .catch((loadError: unknown) => {
        if (!controller.signal.aborted) {
          setError(loadError instanceof Error ? loadError.message : "Erreur de chargement des membres.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setMembersLoaded(true);
      });
    return () => controller.abort();
  }, [canManage]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setPending(true);
    try {
      const response = await fetch("/api/company-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          services: services.split(",").map((service) => service.trim()).filter(Boolean),
          deliveryModel,
        }),
      });
      if (!response.ok) throw new Error(await responseError(response, "Impossible d'enregistrer le profil."));
      const result: unknown = await response.json();
      if (
        typeof result !== "object" ||
        result === null ||
        !("id" in result) ||
        typeof result.id !== "string" ||
        !("name" in result) ||
        typeof result.name !== "string" ||
        !("services" in result) ||
        !Array.isArray(result.services)
      ) {
        throw new Error("Le profil reçu est invalide.");
      }
      onProfileChange(result as CompanyProfile);
      setMessage("Profil enregistré.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Erreur lors de l'enregistrement.");
    } finally {
      setPending(false);
    }
  }

  async function inviteMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setPending(true);
    try {
      const response = await fetch("/api/tenants/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });
      if (!response.ok) throw new Error(await responseError(response, "Impossible d'envoyer l'invitation."));
      setInviteEmail("");
      setMessage("Invitation envoyée.");
    } catch (inviteError) {
      setError(inviteError instanceof Error ? inviteError.message : "Erreur d'invitation.");
    } finally {
      setPending(false);
    }
  }

  async function updateRole(userId: string, nextRole: "admin" | "member") {
    setError("");
    setMessage("");
    setPending(true);
    try {
      const response = await fetch("/api/tenants/members", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, role: nextRole }),
      });
      if (!response.ok) throw new Error(await responseError(response, "Impossible de modifier le rôle."));
      setMembers((current) =>
        current.map((member) => member.userId === userId ? { ...member, role: nextRole } : member),
      );
      setMessage("Rôle du membre mis à jour.");
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Erreur de permission.");
    } finally {
      setPending(false);
    }
  }

  async function removeMember(userId: string) {
    setError("");
    setMessage("");
    setPending(true);
    try {
      const response = await fetch("/api/tenants/members", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      if (!response.ok) throw new Error(await responseError(response, "Impossible de retirer ce membre."));
      setMembers((current) => current.filter((member) => member.userId !== userId));
      setMessage("Membre retiré de l’espace.");
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "Erreur de permission.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="osr-tenant-stack" style={styles.stack}>
      <section className="osr-admin-panel" style={styles.panel}>
        <h3 className="osr-admin-heading" style={styles.heading}>Profil de l&apos;entreprise</h3>
        <p className="osr-admin-description" style={styles.description}>
          Ces informations restent privées à l&apos;espace et servent de contexte au Business Brain.
        </p>
        {canManage ? (
          <form className="osr-admin-form" onSubmit={(event) => void saveProfile(event)} style={styles.form}>
            <label className="osr-admin-label" style={styles.label}>
              Nom de l’entreprise
              <input className="osr-admin-input" required maxLength={160} value={name} onChange={(event) => setName(event.target.value)} style={styles.input} />
            </label>
            <label className="osr-admin-label" style={styles.label}>
              Services (séparés par des virgules)
              <input className="osr-admin-input" value={services} onChange={(event) => setServices(event.target.value)} style={styles.input} />
            </label>
            <label className="osr-admin-label" style={styles.label}>
              Mode de prestation
              <input className="osr-admin-input" maxLength={500} value={deliveryModel} onChange={(event) => setDeliveryModel(event.target.value)} style={styles.input} />
            </label>
            <button className="osr-admin-action" type="submit" disabled={pending} style={styles.button}>
              Enregistrer le profil
            </button>
          </form>
        ) : (
          <p className="osr-admin-description" style={styles.description}>Seuls les propriétaires et administrateurs peuvent modifier ce profil.</p>
        )}
      </section>

      {canManage && (
        <section className="osr-admin-panel" style={styles.panel}>
          <h3 className="osr-admin-heading" style={styles.heading}>Membres et invitations</h3>
          <form className="osr-invite-form" onSubmit={(event) => void inviteMember(event)} style={styles.inviteForm}>
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(event) => setInviteEmail(event.target.value)}
              aria-label="Adresse e-mail du membre à inviter"
              placeholder="collaborateur@entreprise.com"
              className="osr-admin-input"
              style={styles.input}
            />
            <select
              aria-label="Rôle de l’invitation"
              value={inviteRole}
              onChange={(event) => setInviteRole(event.target.value as "member" | "admin")}
              className="osr-admin-input"
              style={styles.input}
            >
              <option value="member">Membre</option>
              {role === "owner" && <option value="admin">Administrateur</option>}
            </select>
            <button className="osr-admin-action" type="submit" disabled={pending} style={styles.button}>Inviter</button>
          </form>
          <div style={styles.memberList}>
            {!membersLoaded ? (
              <p className="osr-admin-description" style={styles.description}>Chargement des membres…</p>
            ) : members.length === 0 ? (
              <p className="osr-admin-description" style={styles.description}>Aucun membre n’a encore rejoint cet espace.</p>
            ) : members.map((member) => (
              <div key={member.userId} className="osr-member-row" style={styles.memberRow}>
                <div>
                  <div style={styles.memberName}>{member.name || member.email}</div>
                  <div className="osr-admin-description" style={styles.description}>{member.email}</div>
                </div>
                {member.role === "owner" ? (
                  <span style={styles.role}>Propriétaire</span>
                ) : (
                  <div className="osr-member-actions" style={styles.memberActions}>
                    {role === "owner" ? (
                      <select
                        aria-label={`Rôle de ${member.email}`}
                        value={member.role === "admin" ? "admin" : "member"}
                        disabled={pending}
                        onChange={(event) => void updateRole(member.userId, event.target.value as "admin" | "member")}
                        className="osr-admin-input"
                        style={styles.roleSelect}
                      >
                        <option value="member">Membre</option>
                        <option value="admin">Administrateur</option>
                      </select>
                    ) : (
                      <span style={styles.role}>{member.role === "admin" ? "Administrateur" : "Membre"}</span>
                    )}
                    <button
                      type="button"
                      disabled={pending || (role === "admin" && member.role !== "member")}
                      onClick={() => void removeMember(member.userId)}
                      className="osr-admin-remove"
                      style={styles.removeButton}
                    >
                      Retirer
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
      {error && <p className="osr-admin-error" role="alert" style={styles.error}>{error}</p>}
      {message && <p className="osr-admin-success" role="status" style={styles.success}>{message}</p>}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  stack: { display: "grid", gap: 18, marginTop: 24 },
  panel: {
    background: "#101827",
    border: "1px solid #202B3D",
    borderRadius: 10,
    padding: 20,
  },
  heading: { margin: "0 0 8px", fontSize: 14 },
  description: { color: "#8995A8", fontSize: 11, lineHeight: 1.6 },
  form: { display: "grid", gap: 14, maxWidth: 620, marginTop: 18 },
  inviteForm: {
    display: "grid",
    gridTemplateColumns: "minmax(160px, 1fr) 150px auto",
    gap: 10,
    margin: "18px 0",
  },
  label: { display: "grid", gap: 7, color: "#C5CFDC", fontSize: 11 },
  input: {
    minWidth: 0,
    background: "#080D18",
    color: "#F5F0E8",
    border: "1px solid #28374B",
    borderRadius: 7,
    padding: 11,
  },
  button: {
    background: "#C6A15B",
    color: "#080D18",
    border: 0,
    borderRadius: 7,
    padding: "11px 15px",
    cursor: "pointer",
    fontWeight: 700,
  },
  memberList: { display: "grid" },
  memberRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    padding: "13px 0",
    borderTop: "1px solid #202B3D",
  },
  memberName: { fontSize: 12 },
  memberActions: { display: "flex", alignItems: "center", gap: 12 },
  role: { color: "#C6A15B", fontSize: 11 },
  roleSelect: {
    background: "#080D18",
    color: "#F5F0E8",
    border: "1px solid #28374B",
    borderRadius: 6,
    padding: 8,
  },
  removeButton: {
    background: "transparent",
    color: "#F08A8A",
    border: "1px solid #653B48",
    borderRadius: 6,
    padding: 8,
    cursor: "pointer",
  },
  error: { color: "#F08A8A", fontSize: 11 },
  success: { color: "#65C79B", fontSize: 11 },
};
