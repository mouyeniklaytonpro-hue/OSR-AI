import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MissionList } from "../app/MissionsPanel";
import MissionsPanel from "../app/MissionsPanel";
import AgentWidgets from "../app/AgentWidgets";
import { AgentSelector } from "../app/WorkspaceControlCenter";
import { AGENT_IDS, AGENT_PROFILES } from "./agents";
import { agentPresentation } from "./agent-presentation";
import { DeliverableCard, DeliverableSummary, type Deliverable } from "../app/DeliverablesPanel";
import { missionColumn, missionIsFinished, missionIsOverdue, missionLabels, missionMatchesFilter, missionRequest } from "./mission-interface";
import { logAuthDiagnostic, logServerError, missionErrorCode } from "./mission-diagnostics";
import type { MissionLifecycle } from "./mission-lifecycle";

test("la liste affiche les neuf statuts officiels et les espaces", () => {
  const expected: Record<MissionLifecycle, string> = {
    draft: "Brouillon", assigned: "Attribuée", in_progress: "En cours",
    waiting: "En attente", blocked: "Bloquée", in_review: "En validation",
    completed: "Terminée", delivered: "Livrée", archived: "Archivée",
  };
  assert.deepEqual(missionLabels, expected);
  const missions = Object.keys(expected).map((lifecycle, index) => ({
    id: String(index), workspaceId: index % 2 ? "b" : "a",
    request: `Demande ${index}`, objective: `Objectif ${index}`,
    lifecycle: lifecycle as MissionLifecycle, priority: "normal" as const,
    createdAt: "2025-01-01T00:00:00.000Z", dueAt: null,
  }));
  const html = renderToStaticMarkup(createElement(MissionList, {
    missions, workspaces: [{ id: "a", name: "Premier espace" }, { id: "b", name: "Second espace" }],
    selectedId: null, onSelect: () => {},
  }));
  for (const label of Object.values(expected)) assert.ok(html.includes(label));
  assert.match(html, /Objectif 0/);
  assert.match(html, /Premier espace/);
  assert.match(html, /Second espace/);
  const empty = renderToStaticMarkup(createElement(MissionList, {
    missions: [], workspaces: [], selectedId: null, onSelect: () => {},
  }));
  assert.match(empty, /Aucune mission accessible/);
});

test("les livrables affichent leur statut, leur agent et les versions masquées", () => {
  const item: Deliverable = {
    id: "1", title: "Analyse", status: "submitted", createdAt: "2025-01-01T00:00:00Z",
    required: true, canReview: false, decisions: [],
    versions: [{ id: "v1", version: 1, content: "Contenu", createdAt: "2025-01-01T00:00:00Z",
      isLatest: true, submittedByUserId: null, agentName: "Alex" }],
  };
  const html = renderToStaticMarkup(createElement(DeliverableSummary, { item }));
  assert.match(html, /Analyse/);
  assert.match(html, /En attente de validation/);
  assert.match(html, /Agent : Alex/);
  const card = renderToStaticMarkup(createElement(DeliverableCard, {
    item, scope: { workspaceId: "w", missionId: "m" }, lifecycle: "in_review",
    canManage: false, members: [], pending: false, post: async () => true,
  }));
  assert.match(card, /Version 1/);
  assert.match(card, /Contenu/);
  assert.doesNotMatch(card, /Valider le livrable/);
  const hidden = renderToStaticMarkup(createElement(DeliverableSummary, { item: { ...item, versions: [], status: "correction_requested" } }));
  assert.match(hidden, /À corriger/);
  assert.match(hidden, /Contenu non partagé/);
});

test("les erreurs API sont affichables et une réponse invalide ne paraît pas réussie", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ error: "Accès refusé." }, { status: 403 });
    await assert.rejects(missionRequest("/api/missions"), /Accès refusé/);
    globalThis.fetch = async () => new Response("non-json", { status: 500 });
    await assert.rejects(missionRequest("/api/missions"), /illisible/);
    globalThis.fetch = async () => Response.json({ error: "Impossible de traiter la mission." }, { status: 500 });
    await assert.rejects(missionRequest("/api/missions"), /Impossible de traiter la mission.*HTTP 500.*journaux serveur/);
    const reference = "1a30b986-4b0f-40ae-9b37-afeff829d53a";
    globalThis.fetch = async () => Response.json({ error: "Données internes sensibles", reference }, { status: 500 });
    await assert.rejects(missionRequest("/api/missions"), (error: Error) =>
      error.message.includes(reference) && !error.message.includes("Données internes sensibles"));
  } finally {
    globalThis.fetch = original;
  }
});

test("le diagnostic extrait le code de l’erreur PostgreSQL imbriquée sans transmettre la requête", () => {
  const cause = Object.assign(new Error("requête et paramètres privés"), { code: "42501" });
  const error = new Error("Failed query: données privées", { cause });
  assert.equal(missionErrorCode(error), "42501");
  assert.equal(missionErrorCode(Object.assign(new Error("privé"), { code: "texte confidentiel" })), undefined);
});

test("la corrélation des erreurs ne journalise ni message ni paramètres SQL", () => {
  const original = console.error;
  const entries: string[] = [];
  try {
    console.error = (entry: string) => { entries.push(entry); };
    const cause = Object.assign(new Error("valeur SQL privée"), { code: "42703" });
    const error = new Error("requête privée", { cause });
    const reference = logServerError("/api/missions", "GET list", error);
    assert.equal(entries.length, 1);
    assert.ok(entries[0].startsWith("OSR_SERVER_ERROR "));
    assert.doesNotMatch(entries[0], /privée|privé/);
    const entry = JSON.parse(entries[0].slice("OSR_SERVER_ERROR ".length));
    assert.equal(entry.reference, reference);
    assert.equal(entry.route, "/api/missions");
    assert.equal(entry.operation, "GET list");
    assert.equal(entry.type, "Error");
    assert.equal(entry.code, "42703");
    assert.ok(Number.isFinite(Date.parse(entry.timestamp)));
    const googleReference = logServerError("/api/integrations/google", "GET data", error);
    const googleEntry = JSON.parse(entries[1].slice("OSR_SERVER_ERROR ".length));
    assert.equal(googleEntry.reference, googleReference);
    assert.equal(googleEntry.route, "/api/integrations/google");
    assert.equal(googleEntry.operation, "GET data");
  } finally {
    console.error = original;
  }
});

test("les diagnostics Better Auth n’exposent pas les erreurs contenant des paramètres", () => {
  const original = console.error;
  const entries: string[] = [];
  try {
    console.error = (entry: string) => { entries.push(entry); };
    const error = Object.assign(new Error("token et paramètres privés"), { code: "42501" });
    logAuthDiagnostic("error", [error, { token: "secret" }]);
    assert.equal(entries.length, 1);
    assert.doesNotMatch(entries[0], /token|privés|secret/);
    const entry = JSON.parse(entries[0].slice("OSR_AUTH_DIAGNOSTIC ".length));
    assert.equal(entry.code, "42501");
    assert.equal(entry.level, "error");
  } finally {
    console.error = original;
  }
});

test("les indicateurs ne comptent pas les missions terminées comme en retard", () => {
  const now = Date.parse("2026-01-02T00:00:00Z");
  assert.equal(missionIsOverdue({ lifecycle: "blocked", dueAt: "2026-01-01T00:00:00Z" }, now), true);
  assert.equal(missionIsOverdue({ lifecycle: "in_progress", dueAt: null }, now), false);
  assert.equal(missionIsOverdue({ lifecycle: "in_progress", dueAt: "2026-01-03T00:00:00Z" }, now), false);
  for (const lifecycle of ["completed", "delivered", "archived"] as const) {
    assert.equal(missionIsFinished(lifecycle), true);
    assert.equal(missionIsOverdue({ lifecycle, dueAt: "2026-01-01T00:00:00Z" }, now), false);
  }
});

test("les filtres et le kanban respectent les statuts métier", () => {
  const expected = {
    draft: "todo", assigned: "todo", waiting: "waiting", blocked: "waiting",
    in_progress: "in_progress", in_review: "review", completed: "finished",
    delivered: "finished", archived: "finished",
  } as const;
  for (const [status, column] of Object.entries(expected)) {
    assert.equal(missionColumn(status as MissionLifecycle), column);
  }
  const blocked = { lifecycle: "blocked" as const, dueAt: "2026-01-01T00:00:00Z" };
  const now = Date.parse("2026-01-02T00:00:00Z");
  assert.equal(missionMatchesFilter(blocked, "blocked", now), true);
  assert.equal(missionMatchesFilter(blocked, "waiting", now), false);
  assert.equal(missionMatchesFilter(blocked, "overdue", now), true);
  assert.equal(missionMatchesFilter({ ...blocked, lifecycle: "delivered" }, "finished", now), true);
  assert.equal(missionMatchesFilter({ ...blocked, lifecycle: "delivered" }, "overdue", now), false);
});

test("Mission Control ne présente pas les compteurs en chargement comme des données réelles", () => {
  const html = renderToStaticMarkup(createElement(MissionsPanel, {
    workspaces: [{ id: "w", name: "Espace" }], canManage: true, onOpenJarvis() {},
  }));
  assert.match(html, /Mission Control/);
  assert.match(html, /Nouvelle mission/);
  assert.match(html, /Chargement des missions/);
  assert.doesNotMatch(html, />0<\/strong>/);
});

test("chaque espace affiche ses outils métier indisponibles sans simuler une connexion", () => {
  const expectedWidget = {
    "marketing-seo": "SEO &amp; visibilité",
    "content-creative": "Calendrier éditorial",
    "business-strategist": "Opportunités",
    "sales-analytics": "Performances de vente",
    "training-executive": "Progression pédagogique",
    jarvis: "Emails urgents",
  } as const;
  for (const agentId of AGENT_IDS) {
    const html = renderToStaticMarkup(createElement(AgentWidgets, {
      agentId, workspaces: [], onOpenMissions: () => {}, onOpenIntegrations: () => {},
    }));
    assert.match(html, /Non connecté/);
    assert.equal((html.match(/class="osr-agent-widget"/g) ?? []).length, 6);
    assert.match(html, /Missions &amp; livrables/);
    assert.match(html, /Alertes &amp; décisions/);
    assert.ok(html.includes(expectedWidget[agentId]));
    assert.doesNotMatch(html, /0 tâche/);
    assert.doesNotMatch(html, /Connecter Google/);
  }
  const jarvis = renderToStaticMarkup(createElement(AgentWidgets, {
    agentId: "jarvis", workspaces: [], onOpenMissions: () => {}, onOpenIntegrations: () => {},
  }));
  assert.match(jarvis, /Google Calendar/);
  assert.match(jarvis, /Gmail/);
  assert.match(jarvis, /Google Drive/);
  const alex = renderToStaticMarkup(createElement(AgentWidgets, {
    agentId: "marketing-seo", workspaces: [], onOpenMissions: () => {}, onOpenIntegrations: () => {},
  }));
  assert.match(alex, /SEO &amp; visibilité/);
  assert.doesNotMatch(alex, /Emails urgents/);
});

test("le sélecteur conserve les six agents et signale chaque sélection", () => {
  for (const selectedAgent of AGENT_IDS) {
    const html = renderToStaticMarkup(createElement(AgentSelector, {
      selectedAgent, onSelectAgent: () => {},
    }));
    assert.equal((html.match(/aria-pressed="true"/g) ?? []).length, 1);
    assert.equal((html.match(/aria-pressed="false"/g) ?? []).length, 5);
    for (const agentId of AGENT_IDS) {
      assert.match(html, new RegExp(AGENT_PROFILES[agentId].firstName));
      assert.ok(html.includes(encodeURIComponent(agentPresentation[agentId].portrait)));
    }
  }
});
