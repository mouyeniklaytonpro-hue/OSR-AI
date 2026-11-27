"use client";

import {
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { createAuthClient } from "better-auth/react";
import OsrLogo from "./OsrLogo";

const authClient = createAuthClient();
type AuthMode = "sign-in" | "sign-up" | "forgot" | "reset";

interface AuthPanelProps {
  onAuthenticated: () => void;
}

function subscribeToSearch(callback: () => void) {
  window.addEventListener("popstate", callback);
  return () => window.removeEventListener("popstate", callback);
}

function getSearchSnapshot() {
  return window.location.search;
}

function getServerSearchSnapshot() {
  return "";
}

export default function AuthPanel(props: AuthPanelProps) {
  const search = useSyncExternalStore(
    subscribeToSearch,
    getSearchSnapshot,
    getServerSearchSnapshot,
  );
  return <AuthPanelForm key={search} {...props} search={search} />;
}

function AuthPanelForm({
  onAuthenticated,
  search,
}: AuthPanelProps & { search: string }) {
  const params = new URLSearchParams(search);
  const resetToken = params.get("token") ?? "";
  const invitationToken = params.get("invitation") ?? "";
  const [mode, setMode] = useState<AuthMode>(
    resetToken ? "reset" : "sign-in",
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function completeSignIn() {
    if (invitationToken) {
      const response = await fetch("/api/invitations/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: invitationToken }),
      });
      if (!response.ok) {
        const payload: unknown = await response.json().catch(() => null);
        const description =
          typeof payload === "object" &&
          payload !== null &&
          "error" in payload &&
          typeof payload.error === "string"
            ? payload.error
            : "Impossible d'accepter l'invitation.";
        throw new Error(description);
      }
    }
    onAuthenticated();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setPending(true);
    try {
      if (mode === "sign-up") {
        const result = await authClient.signUp.email({
          name: name.trim(),
          email: email.trim(),
          password,
          callbackURL: invitationToken
            ? `${window.location.origin}/?invitation=${encodeURIComponent(invitationToken)}`
            : window.location.origin,
        });
        if (result.error) throw new Error(result.error.message);
        setMode("sign-in");
        setMessage("Compte créé. La vérification de l’adresse e-mail est nécessaire avant de vous connecter. Si vous ne recevez pas de lien, contactez l’administrateur de votre espace.");
        setPassword("");
      } else if (mode === "sign-in") {
        const result = await authClient.signIn.email({
          email: email.trim(),
          password,
        });
        if (result.error) throw new Error(result.error.message);
        if (!result.data?.user) {
          setMessage("Vérifiez votre adresse e-mail avant de vous connecter.");
          return;
        }
        await completeSignIn();
      } else if (mode === "forgot") {
        const result = await authClient.requestPasswordReset({
          email: email.trim(),
          redirectTo: `${window.location.origin}/`,
        });
        if (result.error) throw new Error(result.error.message);
        setMessage("Si ce compte existe, la demande a été prise en compte. Si vous ne recevez pas de lien, contactez l’administrateur de votre espace.");
      } else {
        const result = await authClient.resetPassword({
          newPassword: password,
          token: resetToken,
        });
        if (result.error) throw new Error(result.error.message);
        setPassword("");
        setMode("sign-in");
        setMessage("Mot de passe réinitialisé. Vous pouvez maintenant vous connecter.");
      }
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "La demande n'a pas pu être traitée.",
      );
    } finally {
      setPending(false);
    }
  }

  const title =
    mode === "sign-up"
      ? "Créer un compte"
      : mode === "forgot"
        ? "Mot de passe oublié"
        : mode === "reset"
          ? "Réinitialiser le mot de passe"
          : "Connexion";

  return (
    <main className="osr-auth-page" style={styles.page}>
      <section className="osr-auth-card" style={styles.card}>
        <div className="osr-auth-brand" aria-label="OSR-AI">
          <OsrLogo variant="loading" />
          <span className="osr-brand-caption">PLATEFORME D’INTELLIGENCE</span>
        </div>
        <p className="osr-auth-kicker" style={styles.kicker}>ACCÈS SÉCURISÉ</p>
        <h1 className="osr-auth-title" style={styles.title}>{title}</h1>
        <p className="osr-auth-intro" style={styles.intro}>
          Accédez à vos espaces de travail professionnels.
        </p>
        <form className="osr-auth-form" onSubmit={(event) => void submit(event)} style={styles.form}>
          {mode === "sign-up" && (
            <label className="osr-auth-label" style={styles.label}>
              Nom
              <input
                autoComplete="name"
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="osr-auth-input"
                style={styles.input}
              />
            </label>
          )}
          {mode !== "reset" && (
            <label className="osr-auth-label" style={styles.label}>
              Adresse e-mail
              <input
                autoComplete="email"
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="osr-auth-input"
                style={styles.input}
              />
            </label>
          )}
          {(mode === "sign-in" || mode === "sign-up" || mode === "reset") && (
            <label className="osr-auth-label" style={styles.label}>
              {mode === "reset" ? "Nouveau mot de passe" : "Mot de passe"}
              <input
                autoComplete={
                  mode === "sign-in" ? "current-password" : "new-password"
                }
                type="password"
                required
                minLength={mode === "sign-in" ? undefined : 12}
                maxLength={128}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="osr-auth-input"
                style={styles.input}
              />
              {(mode === "sign-up" || mode === "reset") && (
                <span style={styles.hint}>12 caractères minimum.</span>
              )}
            </label>
          )}
          {error && <p className="osr-auth-error" role="alert" style={styles.error}>{error}</p>}
          {message && <p className="osr-auth-message" role="status" style={styles.message}>{message}</p>}
          <button className="osr-auth-primary" type="submit" disabled={pending} style={styles.primary}>
            {pending ? "Patientez…" : title}
          </button>
        </form>

        <div className="osr-auth-links" style={styles.links}>
          {mode === "sign-in" && (
            <>
              <button className="osr-auth-link" type="button" onClick={() => setMode("sign-up")} style={styles.link}>
                Créer un compte
              </button>
              <button className="osr-auth-link" type="button" onClick={() => setMode("forgot")} style={styles.link}>
                Mot de passe oublié ?
              </button>
            </>
          )}
          {mode !== "sign-in" && (
            <button className="osr-auth-link" type="button" onClick={() => setMode("sign-in")} style={styles.link}>
              Retour à la connexion
            </button>
          )}
        </div>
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
  hint: { color: "#8995A8", fontSize: 10 },
  primary: {
    background: "#C6A15B",
    color: "#080D18",
    border: 0,
    borderRadius: 7,
    padding: 13,
    cursor: "pointer",
    fontWeight: 700,
  },
  links: {
    display: "flex",
    justifyContent: "space-between",
    gap: 12,
    marginTop: 18,
  },
  link: {
    padding: 0,
    border: 0,
    background: "transparent",
    color: "#C6A15B",
    cursor: "pointer",
    fontSize: 11,
  },
  error: { color: "#F08A8A", fontSize: 11 },
  message: { color: "#65C79B", fontSize: 11, lineHeight: 1.5 },
};
