"use client";

import type { AppView } from "./AppHeader";

const items = [
  { id: "home", label: "Accueil", view: "Overview", path: "M3 11 12 3l9 8M5 10v10h14V10M9 20v-6h6v6" },
  { id: "conversation", label: "Conversations", path: "M20 11a8 8 0 0 1-8 8 9 9 0 0 1-4-1l-4 2 1-4a8 8 0 1 1 15-5Z" },
  { id: "calendar", label: "Calendrier", path: "M4 6h16v14H4zM8 3v6M16 3v6M4 10h16", unavailable: true },
  { id: "workspace", label: "Workspace", view: "Workspace", path: "M3 6h7l2 2h9v11H3z" },
  { id: "reports", label: "Rapports", path: "M5 20v-6h3v6M10.5 20V9h3v11M16 20V4h3v16", unavailable: true },
] as const;

export default function AppSidebar({ active, menuOpen, onNavigate, onOpenConversation, onCloseMenu }: {
  active: AppView;
  menuOpen: boolean;
  onNavigate: (view: AppView) => void;
  onOpenConversation: () => void;
  onCloseMenu: () => void;
}) {
  return <>
    {menuOpen && <button className="ref-backdrop" type="button" aria-label="Fermer le menu" onClick={onCloseMenu} />}
    <aside className={`ref-sidebar${menuOpen ? " is-open" : ""}`}>
      <nav id="osr-main-navigation" aria-label="Navigation latérale">
        {items.map((item) => {
          const current = "view" in item && item.view === active;
          const unavailable = "unavailable" in item;
          const tooltip = `${item.label}${unavailable ? " · Bientôt" : ""}`;
          return <button key={item.id} type="button" aria-label={tooltip}
            aria-current={current ? "page" : undefined} aria-disabled={unavailable || undefined}
            data-tooltip={tooltip}
            onClick={() => {
              if (unavailable) return;
              if (item.id === "conversation") onOpenConversation();
              else if ("view" in item) onNavigate(item.view);
              onCloseMenu();
            }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={item.path} /></svg>
          </button>;
        })}
      </nav>
    </aside>
  </>;
}
