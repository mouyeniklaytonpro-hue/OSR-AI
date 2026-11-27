"use client";

import { useState, type FormEvent } from "react";
import { createAuthClient } from "better-auth/react";

const authClient = createAuthClient();

interface TenantOption {
  id: string;
  name: string;
  slug: string;
  role: string;
}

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

export default function TenantSetup({
  email,
  tenants = [],
}: {
  email: string;
  tenants?: TenantOption[];
}) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function selectTenant(tenantId: string) {
    setError("");
    setPending(true);
    try {
      const response = await fetch("/api/tenants", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId }),
      });
      if (!response.ok) {
        const payload: unknown = await response.json().catch(() => null);
        const description =
          typeof payload === "object" &&
          payload !== null &&
          "error" in payload &&
          typeof payload.error === "string"
            ? payload.error
            : "Impossible de sélectionner cet espace.";
        throw new Error(description);
      }
      window.location.reload();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Impossible de sélectionner cet espace.",
      );
    } finally {
      setPending(false);
    }
  }

  function updateName(value: string) {
    setName(value);
    setSlug(
      value
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 80),
    );
  }

  async function createTenant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setPending(true);
    try {
      const response = await fetch("/api/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, slug }),
      });
      if (!response.ok) {
        const payload: unknown = await response.json().catch(() => null);
        const description =
          typeof payload === "object" &&
          payload !== null &&
          "error" in payload &&
          typeof payload.error === "string"
            ? payload.error
            : "Impossible de créer l’entreprise.";
        throw new Error(description);
      }
      window.location.reload();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Impossible de créer l’entreprise.",
      );
    } finally {
      setPending(false);
    }
  }

  async function signOut() {
    const result = await authClient.signOut();
    if (result.error) {
      setError(result.error.message ?? "La déconnexion n'a pas pu être effectuée.");
      return;
    }
    window.location.reload();
  }

  return (
    <main className="osr-auth-page" style={styles.page}>
      <section className="osr-auth-card osr-tenant-setup-card" style={styles.card}>
        <div className="osr-auth-brand" aria-label="OSR-AI">
          <span className="osr-brand-name">OSR<span>-AI</span></span>
          <span className="osr-brand-caption">PLATEFORME D’INTELLIGENCE</span>
        </div>
        <p className="osr-auth-kicker" style={styles.kicker}>ESPACE DE TRAVAIL</p>
        <h1 className="osr-auth-title" style={styles.title}>
          {tenants.length ? "Choisissez votre espace" : "Créez votre entreprise"}
        </h1>
        <p className="osr-auth-intro" style={styles.intro}>
          Votre compte : {email}
        </p>
        {tenants.length > 0 && (
          <div style={styles.tenantList}>
            {tenants.map((tenant) => (
              <button
                key={tenant.id}
                type="button"
                disabled={pending}
                onClick={() => void selectTenant(tenant.id)}
                className="osr-tenant-option"
                style={styles.tenantButton}
              >
                <span className="osr-tenant-option-name">{tenant.name}</span>
                <span style={styles.tenantRole}>{formatRole(tenant.role)}</span>
              </button>
            ))}
          </div>
        )}
        {tenants.length > 0 && (
          <p className="osr-auth-intro" style={styles.intro}>Ou créez une nouvelle entreprise :</p>
        )}
        <form className="osr-auth-form" onSubmit={(event) => void createTenant(event)} style={styles.form}>
          <label className="osr-auth-label" style={styles.label}>
            Nom de l&apos;entreprise
            <input
              required
              maxLength={160}
              value={name}
              onChange={(event) => updateName(event.target.value)}
              className="osr-auth-input"
              style={styles.input}
            />
          </label>
          <label className="osr-auth-label" style={styles.label}>
            Identifiant de l’espace
            <input
              required
              maxLength={80}
              pattern="[a-z0-9]+([a-z0-9-]*[a-z0-9])?"
              value={slug}
              onChange={(event) => setSlug(event.target.value.toLowerCase())}
              className="osr-auth-input"
              style={styles.input}
            />
          </label>
          {error && <p className="osr-auth-error" role="alert" style={styles.error}>{error}</p>}
          <button className="osr-auth-primary" type="submit" disabled={pending} style={styles.primary}>
            {pending ? "Création…" : "Créer l’espace"}
          </button>
        </form>
        <button className="osr-auth-link" type="button" onClick={() => void signOut()} style={styles.link}>
          Se déconnecter
        </button>
      </section>
    </main>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    display: "grid",
    placeItems: "center",
    padding: 24,
    background: "#080D18",
    color: "#F5F0E8",
    fontFamily: "Arial, sans-serif",
  },
  card: {
    width: "min(100%, 430px)",
    background: "#101827",
    border: "1px solid #28374B",
    borderRadius: 14,
    padding: 32,
  },
  kicker: { color: "#8995A8", fontSize: 9, letterSpacing: 2, marginTop: 22 },
  title: { fontSize: 24, margin: "10px 0" },
  intro: { color: "#8995A8", fontSize: 12, lineHeight: 1.6 },
  form: { display: "grid", gap: 16, marginTop: 24 },
  tenantList: { display: "grid", gap: 8, marginTop: 22 },
  tenantButton: {
    display: "flex",
    justifyContent: "space-between",
    background: "#080D18",
    color: "#F5F0E8",
    border: "1px solid #28374B",
    borderRadius: 7,
    padding: 12,
    cursor: "pointer",
  },
  tenantRole: { color: "#C6A15B", fontSize: 11 },
  label: { display: "grid", gap: 8, color: "#C5CFDC", fontSize: 12 },
  input: {
    width: "100%",
    boxSizing: "border-box",
    background: "#080D18",
    color: "#F5F0E8",
    border: "1px solid #28374B",
    borderRadius: 7,
    padding: 12,
    outline: "none",
  },
  primary: {
    background: "#C6A15B",
    color: "#080D18",
    border: 0,
    borderRadius: 7,
    padding: 13,
    cursor: "pointer",
    fontWeight: 700,
  },
  link: {
    padding: 0,
    border: 0,
    background: "transparent",
    color: "#C6A15B",
    cursor: "pointer",
    fontSize: 11,
    marginTop: 20,
  },
  error: { color: "#F08A8A", fontSize: 11 },
};
