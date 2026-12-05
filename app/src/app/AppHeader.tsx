"use client";

type AppView = "Overview" | "AI Agents" | "Departments" | "Workspace" | "Analytics" | "Settings" | "Missions" | "Integrations";
type Tenant = { id: string; name: string; role: string };

export default function AppHeader({
  active, onNavigate, tenants, activeTenantId, onChangeTenant, onSignOut,
  userName, userInitials, formatRole, preview, notificationsOpen, onToggleNotifications,
  menuOpen, onToggleMenu, agentCount, version, legacyItems,
}: {
  active: AppView;
  onNavigate: (view: AppView) => void;
  tenants: Tenant[];
  activeTenantId: string;
  onChangeTenant: (id: string) => void;
  onSignOut: () => void;
  userName: string;
  userInitials: string;
  formatRole: (role: string) => string;
  preview: boolean;
  notificationsOpen: boolean;
  onToggleNotifications: () => void;
  menuOpen: boolean;
  onToggleMenu: () => void;
  agentCount: number;
  version: string;
  legacyItems: readonly { view: AppView; label: string; icon: string }[];
}) {
  const tabs: { label: string; view?: AppView }[] = [
    { label: "Vue d’ensemble", view: "Overview" },
    { label: "Agents IA", view: "AI Agents" },
    { label: "Projets" },
    { label: "Missions", view: "Missions" },
  ];

  return (
    <header className="ref-header">
      <button className="ref-mobile-menu" type="button" aria-label={menuOpen ? "Fermer le menu" : "Ouvrir le menu"}
        aria-controls="osr-main-navigation" aria-expanded={menuOpen} onClick={onToggleMenu}>☰</button>
      <span className="ref-logo" aria-label="OSR-AI">ØSR<span>-AI</span></span>
      <nav className="ref-top-tabs" aria-label="Navigation principale">
        {tabs.map(({ label, view }) => (
          <button key={label} type="button" aria-current={view === active ? "page" : undefined}
            aria-disabled={!view || undefined} title={!view ? "Bientôt disponible" : view === "AI Agents" ? `${agentCount} agents configurés` : undefined}
            onClick={() => { if (view) onNavigate(view); }}>
            {label}{!view && <small> · Bientôt</small>}
          </button>
        ))}
      </nav>
      <div className="ref-header-actions">
        <div className="ref-notifications">
          <button type="button" className="ref-icon-button" aria-label="Notifications"
            aria-expanded={notificationsOpen} onClick={onToggleNotifications}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17h12l-1.5-2V10a4.5 4.5 0 0 0-9 0v5L6 17Zm4 2h4" /></svg>
          </button>
          {notificationsOpen && <div className="ref-notification-panel" role="status">
            <strong>Notifications</strong><p>Le flux de notifications n’est pas encore connecté.</p>
          </div>}
        </div>
        <label className="ref-tenant">
          <span className="ref-visually-hidden">Entreprise active</span>
          <select aria-label="Entreprise active" value={activeTenantId} disabled={preview}
            onChange={(event) => onChangeTenant(event.target.value)}>
            {tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name} · {formatRole(tenant.role)}</option>)}
          </select>
        </label>
        <button type="button" className="ref-icon-button ref-settings" aria-label="Ouvrir les paramètres"
          aria-current={active === "Settings" ? "page" : undefined} onClick={() => onNavigate("Settings")}>⚙</button>
        <details className="ref-more">
          <summary aria-label="Compte et autres pages" title="Compte et autres pages">{userInitials}</summary>
          <div className="ref-more-panel">
            <strong>{userName}</strong>
            <span>{formatRole(tenants.find((tenant) => tenant.id === activeTenantId)?.role ?? "member")}</span>
            {legacyItems.map((item) => <button key={item.view} type="button" onClick={() => onNavigate(item.view)}>
              <span aria-hidden="true">{item.icon} </span>{item.label}
            </button>)}
            <button type="button" disabled={preview} onClick={onSignOut}>Déconnexion</button>
            <small>OSR-AI · v{version}</small>
          </div>
        </details>
      </div>
    </header>
  );
}

export type { AppView };
