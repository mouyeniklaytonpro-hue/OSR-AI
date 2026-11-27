/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const root = path.resolve(__dirname, "..");
const originalLoad = Module._load;
const session = {
  user: { id: "user", name: "Test", email: "test@example.invalid", emailVerified: true },
  tenants: [{ id: "tenant", name: "Entreprise", slug: "entreprise", role: "owner" }],
  activeTenantId: "tenant",
  workspaces: [{ id: "one", name: "Un" }, { id: "two", name: "Deux" }],
};
let view = "Overview";
let homeStateIndex = 0;
let missionStateIndex = 0;
let directoryAgent = null;
let missionOverrides = {};
let overview = { missions: [], snapshots: [], loading: true, detailLoading: true, error: "", detailError: "", observedAt: null };

for (const extension of [".ts", ".tsx"]) {
  Module._extensions[extension] = (module, filename) => {
    const source = fs.readFileSync(filename, "utf8");
    const result = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    });
    module._compile(result.outputText, filename);
  };
}

function stateFor(component) {
  return {
    ...React,
    useState(initial) {
      const index = component === "home" ? homeStateIndex++
        : component === "mission" ? missionStateIndex++ : 0;
      if (component === "directory") return React.useState(directoryAgent ?? initial);
      const overrides = component === "home"
        ? { 0: session, 1: true, 3: view }
        : missionOverrides;
      return React.useState(Object.hasOwn(overrides, index) ? overrides[index] : initial);
    },
  };
}

const placeholder = (name) => function Placeholder() {
  return React.createElement("div", { "data-component": name });
};

Module._load = function load(request, parent, isMain) {
  const filename = parent?.filename ?? "";
  const home = filename.endsWith("/src/app/page.tsx");
  const mission = filename.endsWith("/src/app/MissionsPanel.tsx");
  const executive = filename.endsWith("/src/app/ExecutiveOverview.tsx");
  const directory = filename.endsWith("/src/app/AgentDirectory.tsx");
  if (request === "react" && (home || mission || directory)) {
    return stateFor(home ? "home" : mission ? "mission" : "directory");
  }
  if (request === "next/image") {
    return { __esModule: true, default: function Image({ src, alt, width, height, className }) {
      return React.createElement("img", { src, alt, width, height, className });
    } };
  }
  if (home && request === "./WorkspaceControlCenter") return { AgentSelector: placeholder("AgentSelector") };
  if (home && request.startsWith("./") && !["./MissionsPanel", "./SpatialScene", "./ExecutiveOverview", "./AgentDirectory"].includes(request)) {
    return { __esModule: true, default: placeholder(request.slice(2)) };
  }
  if (mission && request === "./DeliverablesPanel") return { __esModule: true, default: placeholder("DeliverablesPanel") };
  if ((mission || executive || directory) && request === "./useMissionOverview") {
    return { useMissionOverview: () => overview, missionUrl: () => "/mock" };
  }
  if (request.startsWith("@/")) request = path.join(root, "src", request.slice(2));
  return originalLoad.call(this, request, parent, isMain);
};

global.fetch = () => { throw new Error("Network access is not allowed in this test"); };
const Home = require("../src/app/page.tsx").default;
const MissionsPanel = require("../src/app/MissionsPanel.tsx").default;
const AgentDirectory = require("../src/app/AgentDirectory.tsx").default;

function renderHome(active, preview = false) {
  view = active;
  homeStateIndex = 0;
  missionStateIndex = 0;
  missionOverrides = {};
  return renderToStaticMarkup(React.createElement(Home, { preview }));
}

test("the seven existing views render their controls and content", () => {
  const building = renderHome("Overview");
  for (const label of ["Agents IA", "Départements", "Espace de travail", "Mission Control", "Analytics", "Paramètres"]) {
    assert.ok(building.includes(label), label);
  }
  assert.match(building, /osr-executive-metrics/);
  assert.match(building, /osr-ai-headquarters\.webp/);
  assert.match(building, /Bonjour, Test\./);
  assert.match(building, /Missions prioritaires/);
  assert.match(building, /Activité récente/);
  assert.match(building, /Ouvrir l’espace de Lina, Contenu &amp; Création/);
  assert.match(building, /Ouvrir l’espace de Elena, Ventes &amp; Analytique/);
  assert.match(building, /Parler à Jarvis/);
  assert.match(building, /Disponibilité non mesurée/);
  assert.doesNotMatch(building, /Le suivi des missions n’est pas encore connecté/);

  const agents = renderHome("AI Agents");
  for (const [name, portrait, specialty] of [
    ["Alex", "alex.jpg", "Marketing &amp; SEO"],
    ["Lina", "lina.jpg", "Contenu &amp; Création"],
    ["Marcus", "marcus.jpg", "Stratégie commerciale"],
    ["Elena", "elena.jpg", "Ventes &amp; Analytique"],
    ["Yanis", "yanis.jpg", "Formation &amp; Direction"],
    ["Jarvis", "Jarvis.jpg", "Coordination centrale"],
  ]) {
    assert.ok(agents.includes(`alt="Portrait de ${name}"`), name);
    assert.ok(agents.includes(`/agents/${portrait}`), portrait);
    assert.ok(agents.includes(specialty), specialty);
  }
  assert.equal((agents.match(/class="osr-directory-card osr-directory-/g) ?? []).length, 6);
  assert.equal((agents.match(/aria-label="Voir l’espace de /g) ?? []).length, 6);
  assert.match(agents, /Disponibilité non mesurée/);
  assert.match(agents, /Lina[\s\S]{0,400}Contenu &amp; Création[\s\S]{0,250}Directrice de création/);
  assert.match(agents, /Elena[\s\S]{0,400}Ventes &amp; Analytique[\s\S]{0,250}Directrice commerciale et Data/);

  const departments = renderHome("Departments");
  assert.equal((departments.match(/class="osr-department-room /g) ?? []).length, 6);
  assert.match(departments, /Marketing et communication/);

  const workspace = renderHome("Workspace");
  assert.match(workspace, /osr-workspace-conversation/);
  assert.match(workspace, /aria-label="Décrivez votre demande"/);
  assert.match(workspace, /data-component="AgentWidgets"/);
  assert.match(workspace, /\/agents\/alex\.jpg\?v=2/);
  assert.match(workspace, /osr-office-detail-marketing-seo/);

  const analytics = renderHome("Analytics");
  assert.match(analytics, /osr-analytics-room/);
  assert.match(analytics, /Espaces de travail accessibles<\/div><div[^>]*>2<\/div>/);
  assert.match(analytics, /Non disponible/);

  const settings = renderHome("Settings");
  assert.match(settings, /osr-settings-room/);
  assert.match(settings, /data-component="TenantAdministration"/);
  assert.match(settings, /Google Workspace/);
  assert.match(settings, /Ouvrir les intégrations et la gouvernance des actions/);

  const missions = renderHome("Missions");
  assert.match(missions, /osr-conference-room/);
  assert.match(missions, /Missions accessibles/);
  assert.match(missions, /Chargement des missions/);
});

test("agent detail uses official presentation identities and honest empty data states", () => {
  const previous = overview;
  try {
    directoryAgent = "content-creative";
    overview = {
      missions: [], snapshots: [], loading: false, detailLoading: false,
      error: "", detailError: "", observedAt: Date.now(),
    };
    const lina = renderToStaticMarkup(React.createElement(AgentDirectory, {
      workspaces: session.workspaces, preview: true,
      onOpenWorkspace() {}, onOpenMissions() {},
    }));
    assert.match(lina, /Lina/);
    assert.match(lina, /Directrice de création/);
    assert.match(lina, /branding/i);
    assert.match(lina, /Aucune mission attribuée accessible/);
    assert.match(lina, /Aucun livrable associé accessible/);
    assert.match(lina, /Aucun outil éditorial connecté/);
    assert.match(lina, /conversation est désactivée en prévisualisation/);
    assert.match(lina, /Jarvis assure la coordination centrale/);
    assert.match(lina, /Ouvrir Mission Control/);

    directoryAgent = "sales-analytics";
    const elena = renderToStaticMarkup(React.createElement(AgentDirectory, {
      workspaces: session.workspaces, preview: false,
      onOpenWorkspace() {}, onOpenMissions() {},
    }));
    assert.match(elena, /Elena/);
    assert.match(elena, /Directrice commerciale et Data/);
    assert.match(elena, /Aucune source de ventes connectée/);

    directoryAgent = "jarvis";
    overview = {
      missions: [], snapshots: [], loading: false, detailLoading: false,
      error: "API indisponible", detailError: "", observedAt: null,
    };
    const jarvis = renderToStaticMarkup(React.createElement(AgentDirectory, {
      workspaces: session.workspaces, preview: true,
      onOpenWorkspace() {}, onOpenMissions() {},
    }));
    assert.match(jarvis, /Suivi réel est indisponible|suivi réel est indisponible/);
    assert.match(jarvis, /Missions indisponibles pour le moment/);
    assert.match(jarvis, /Données indisponibles/);
  } finally {
    directoryAgent = null;
    overview = previous;
  }
});

test("agent mission indicators reflect assigned mission lifecycle states", () => {
  const previous = overview;
  const lifecycles = ["in_progress", "completed", "waiting", "blocked"];
  try {
    directoryAgent = "content-creative";
    const missions = lifecycles.map((lifecycle, index) => ({
      id: `mission-${index}`, workspaceId: "one", request: `Demande ${index}`,
      objective: `Objectif ${index}`, lifecycle, priority: "normal",
      createdAt: `2026-01-0${index + 1}T00:00:00Z`, dueAt: null,
    }));
    overview = {
      missions, loading: false, detailLoading: false, error: "", detailError: "",
      observedAt: Date.now(),
      snapshots: missions.map((mission, index) => ({
        mission,
        supervision: {
          mission, deliverables: [], issues: [], readyTaskIds: [],
          tasks: [{
            id: `task-${index}`, description: `Tâche ${index}`,
            status: ["running", "succeeded", "pending", "blocked"][index],
            agent: { profileKey: "content-creative", name: "Lina" },
          }],
        },
      })),
    };
    const html = renderToStaticMarkup(React.createElement(AgentDirectory, {
      workspaces: session.workspaces, preview: false,
      onOpenWorkspace() {}, onOpenMissions() {},
    }));
    for (const label of ["Missions en cours", "Terminées", "En attente", "Bloquées"]) {
      assert.ok(html.includes(`<strong>1</strong><span>${label}</span>`), label);
    }
    assert.match(html, /Mission Control/);
    assert.match(html, /Objectif 0/);
    assert.match(html, /Objectif 3/);
  } finally {
    directoryAgent = null;
    overview = previous;
  }
});

test("executive overview shows accessible mission data and surfaces errors", () => {
  const previous = overview;
  try {
    overview = {
      ...previous, loading: false, error: "",
      missions: [
        { id: "1", workspaceId: "one", objective: "Priorité réelle", request: "", lifecycle: "in_review", priority: "urgent", createdAt: "2026-01-02T00:00:00Z", dueAt: null },
        { id: "2", workspaceId: "one", objective: "Mission en cours", request: "", lifecycle: "in_progress", priority: "normal", createdAt: "2026-01-03T00:00:00Z", dueAt: null },
        { id: "3", workspaceId: "one", objective: "Mission terminée", request: "", lifecycle: "completed", priority: "high", createdAt: "2026-01-01T00:00:00Z", dueAt: null },
      ],
      detailLoading: false, detailError: "", observedAt: Date.parse("2026-01-04T00:00:00Z"),
      snapshots: [{ supervision: { tasks: [{ status: "succeeded" }, { status: "pending" }] } }],
    };
    const dashboard = renderHome("Overview");
    assert.match(dashboard, /Priorité réelle/);
    assert.match(dashboard, /Mission terminée/);
    assert.match(dashboard, /<span>Missions en cours<\/span><strong>1<\/strong>/);
    assert.match(dashboard, /Priorité réelle/);
    assert.match(dashboard, /50 %/);
    assert.match(dashboard, /Activité issue des missions accessibles/);
    overview = { ...overview, error: "Erreur de chargement" };
    const failed = renderHome("Overview");
    assert.match(failed, /Suivi incomplet : Erreur de chargement/);
    assert.doesNotMatch(failed, /Priorité réelle/);
  } finally {
    overview = previous;
  }
});

test("preview labels fictional data and disables real actions", () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  try {
    const workspace = renderHome("Workspace", true);
    assert.match(workspace, /PRÉVISUALISATION LOCALE/);
    assert.match(workspace, /Conversation désactivée en prévisualisation/);
    assert.match(workspace, /disabled=""[^>]*placeholder="Conversation désactivée/);
    const integrations = renderHome("Integrations", true);
    assert.match(integrations, /intégrations réelles sont désactivées/);
    assert.doesNotMatch(integrations, /data-component="GoogleIntegrations"/);
    process.env.NODE_ENV = "production";
    assert.throws(() => renderHome("Overview", true), /réservée au développement/);
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});

test("mission progression reflects succeeded tasks only and preserves error states", () => {
  const selected = {
    id: "m", workspaceId: "one", request: "Demande", objective: "Objectif",
    lifecycle: "in_progress", createdAt: "2026-01-01T00:00:00Z", dueAt: null,
  };
  const tasks = ["succeeded", "failed", "cancelled", "pending"].map((status, index) => ({
    id: String(index), status, description: `Tâche ${index}`, agent: null,
    agentAvailable: false, dueAt: null, blockedReason: null, dependencies: [], runs: [],
  }));
  overview = { missions: [selected], snapshots: [], loading: false, detailLoading: false, error: "", detailError: "", observedAt: null };
  missionStateIndex = 0;
  missionOverrides = { 0: selected, 7: { supervision: { tasks, issues: [], readyTaskIds: [] }, permissions: null } };
  const html = renderToStaticMarkup(React.createElement(MissionsPanel, { workspaces: session.workspaces, canManage: false }));
  assert.match(html, /SUPERVISION &amp; COORDINATION/);
  assert.doesNotMatch(html, /osr-conference-visual/);
  for (const section of ["Équipe IA", "Planning &amp; échéances", "Validations en attente", "Alertes &amp; blocages"]) {
    assert.ok(html.includes(section), section);
  }
  assert.match(html, /Tâches terminées : 1 \/ 4/);
  assert.match(html, /<progress id="mission-task-progress" value="1" max="4"/);
  assert.doesNotMatch(html, /\+ Nouvelle mission/);

  missionStateIndex = 0;
  missionOverrides = { 0: selected, 7: { supervision: { tasks: [], issues: [], readyTaskIds: [] }, permissions: null } };
  const emptyHtml = renderToStaticMarkup(React.createElement(MissionsPanel, { workspaces: session.workspaces, canManage: false }));
  assert.match(emptyHtml, /Aucune tâche attribuée/);
  assert.doesNotMatch(emptyHtml, /mission-task-progress/);

  overview = { ...overview, missions: [], error: "Suivi indisponible" };
  missionStateIndex = 0;
  missionOverrides = {};
  const errorHtml = renderToStaticMarkup(React.createElement(MissionsPanel, { workspaces: session.workspaces, canManage: false }));
  assert.match(errorHtml, /Suivi indisponible/);
  assert.doesNotMatch(errorHtml, /mission-task-progress/);
});
