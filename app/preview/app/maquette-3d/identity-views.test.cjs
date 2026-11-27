/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const root = path.resolve(__dirname, "../../../src");
const files = {
  agents: path.join(root, "lib/agents.ts"),
  presentation: path.join(root, "lib/agent-presentation.ts"),
  identities: path.join(__dirname, "preview-identities.js"),
  demo: path.join(__dirname, "Demo.jsx"),
  spaces: path.join(__dirname, "PreviewSpaces.jsx"),
  widgets: path.join(__dirname, "PreviewAgentWidgets.tsx"),
  missions: path.join(__dirname, "PreviewMissionsPanel.tsx"),
  control: path.join(__dirname, "MissionControl.jsx"),
  departments: path.join(__dirname, "DepartmentsPage.tsx"),
};
const cache = {};
const originalLoad = Module._load;
const overview = { missions: [], snapshots: [], loading: false, detailLoading: false, error: "", detailError: "", observedAt: null };
let overviewCalls = 0;
let missionStateOverride;
let missionStateIndex = 0;
let departmentStateOverride;
let departmentStateIndex = 0;
function compile(filename) {
  if (cache[filename]) return cache[filename].exports;
  const instance = new Module(filename, module);
  instance.filename = filename;
  instance.paths = Module._nodeModulePaths(path.dirname(filename));
  cache[filename] = instance;
  instance._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText, filename);
  return instance.exports;
}
Module._load = function (request, parent, isMain) {
  if (Object.values(files).includes(parent?.filename)) {
    if (parent?.filename === files.missions && request === "react") return {
      ...React,
      useState: (initial) => {
        if (!missionStateOverride) return React.useState(initial);
        const index = missionStateIndex++;
        return [missionStateOverride[index], (value) => {
          missionStateOverride[index] = typeof value === "function" ? value(missionStateOverride[index]) : value;
        }];
      },
      useEffect: (effect, dependencies) => missionStateOverride ? undefined : React.useEffect(effect, dependencies),
    };
    if (parent?.filename === files.departments && request === "react") return {
      ...React,
      useState: (initial) => {
        if (!departmentStateOverride) return React.useState(initial);
        const index = departmentStateIndex++;
        return [departmentStateOverride[index] ?? initial, () => {}];
      },
    };
    if (request === "./agents" || request.endsWith("/lib/agents")) return compile(files.agents);
    if (request.endsWith("/lib/agent-presentation")) return compile(files.presentation);
    if (request === "./preview-identities") return compile(files.identities);
    if (request === "./DepartmentsPage") return compile(files.departments);
    if (request.endsWith("/mission-interface")) return compile(path.join(root, "lib/mission-interface.ts"));
    if (request.endsWith("/useMissionOverview")) return { useMissionOverview: () => { overviewCalls++; return overview; } };
    if (request === "next/image") return { default: ({ src, alt }) => React.createElement("img", { src: typeof src === "string" ? src : "illustration", alt }) };
    if (request === "next/link") return { default: ({ children }) => React.createElement("span", null, children) };
    if (request.endsWith(".webp")) return { default: request };
    if (request === "./PreviewSpaces" || request === "./SpatialPreview" || request === "./MissionControl" ||
        request === "./PreviewAgentWidgets" || request === "./PreviewMissionsPanel" || request === "./MissionRoom" || request.endsWith("/TenantAdministration") ||
        request.endsWith("/DeliverablesPanel") || request.endsWith("/SpatialScene")) return { default: () => null };
    if (request.endsWith("/MissionsPanel")) return { MissionList: () => null };
  }
  return originalLoad.call(this, request, parent, isMain);
};
let demo, spaces, widgets, missions, control;
try {
  demo = compile(files.demo);
  spaces = compile(files.spaces);
  widgets = compile(files.widgets);
  missions = compile(files.missions);
  control = compile(files.control);
} finally {
  Module._load = originalLoad;
}

const expected = [
  ["marketing-seo", "Alex", "Marketing et SEO", "alex.jpg", "SEO &amp; visibilité"],
  ["content-creative", "Lina", "Contenu et création", "lina.jpg", "Calendrier éditorial"],
  ["business-strategist", "Marcus", "Stratégie commerciale", "marcus.jpg", "Opportunités"],
  ["sales-analytics", "Elena", "Ventes et analytique", "elena.jpg", "Performances de vente"],
  ["training-executive", "Yanis", "Formation et direction", "yanis.jpg", "Programmes &amp; sessions"],
  ["jarvis", "Jarvis", "Adjoint de direction / coordination centrale", "Jarvis.jpg", "Agenda &amp; réunions"],
];
function SessionData({ children }) {
  return children({ workspaces: [{ id: "demo-workspace", name: "Démonstration fictive" }] });
}
const props = { agentId: "marketing-seo", onAgent() {}, onNavigate() {}, spaces: [], SessionData };
function cards(html, className, tag) {
  return [...html.matchAll(new RegExp(`<${tag}[^>]*class="${className}"[^>]*>[\\s\\S]*?</${tag}>`, "g"))].map((match) => match[0]);
}
function checkCard(card, name, specialty, portrait) {
  assert.ok(card.includes(name), name);
  assert.ok(card.includes(specialty), specialty);
  assert.ok(card.includes(`/agents/${portrait}`), portrait);
}
test("the directory shows six identities and the configured operational departments omit Jarvis as a pole", () => {
  const overviewCards = cards(renderToStaticMarkup(React.createElement(demo.default)), "demo-agent-card", "button");
  const agentCards = cards(renderToStaticMarkup(React.createElement(spaces.default, { ...props, page: "agents" })), "preview-agent", "article");
  const departmentMarkup = renderToStaticMarkup(React.createElement(compile(files.departments).default, {
    SessionData, onAgent() {}, onNavigate() {},
  }));
  const departmentCards = cards(departmentMarkup, "department-card", "article");
  assert.equal(overviewCards.length, 6);
  assert.equal(agentCards.length, 6);
  assert.equal(departmentCards.length, 5);
  expected.forEach(([, name, specialty, portrait], index) => {
    for (const card of [overviewCards[index], agentCards[index]]) checkCard(card, name, specialty, portrait);
  });
  const profiles = compile(files.agents).AGENT_PROFILES;
  expected.slice(0, 5).forEach(([id, name, , portrait], index) => {
    assert.ok(departmentCards[index].includes(name));
    assert.ok(departmentCards[index].includes(profiles[id].department));
    assert.ok(departmentCards[index].includes(`/departments/${name.toLowerCase()}.webp`));
    assert.ok(!departmentCards[index].includes(`/agents/${portrait}`));
  });
  assert.match(departmentMarkup, /Jarvis/);
  assert.match(departmentMarkup, /hors pôles opérationnels/);
  assert.doesNotMatch(departmentCards.join(""), /Jarvis|Direction exécutive/);
});

test("the main application presentation does not load or invent mission data", () => {
  const before = overviewCalls;
  const markup = renderToStaticMarkup(React.createElement(compile(files.departments).DepartmentsPresentation, {
    onAgent() {}, onNavigate() {},
  }));
  assert.equal(overviewCalls, before);
  assert.equal(cards(markup, "department-card", "article").length, 5);
  assert.match(markup, /Les missions ne sont pas connectées à cette présentation/);
  assert.match(markup, /Ouvrir son espace/);
  assert.doesNotMatch(markup, /Données fictives|exemple fictif|PRÉVISUALISATION LOCALE/);
});

test("department detail filters missions and links to the agent and Mission Control areas", () => {
  const missions = [
    { id: "active", request: "Mission active fictive", objective: "Suivi SEO", lifecycle: "in_progress", priority: "normal",
      workspaceId: "demo", createdAt: "2026-02-01T10:00:00Z", dueAt: null },
    { id: "done", request: "Mission terminée fictive", objective: "Rapport clos", lifecycle: "completed", priority: "high",
      workspaceId: "demo", createdAt: "2026-02-02T10:00:00Z", dueAt: null },
    { id: "waiting", request: "Mission en attente fictive", objective: "Brief différé", lifecycle: "waiting", priority: "normal",
      workspaceId: "demo", createdAt: "2026-02-03T10:00:00Z", dueAt: null },
  ];
  overview.missions = missions;
  overview.snapshots = missions.map((mission) => ({
    mission,
    supervision: {
      tasks: [{ id: `${mission.id}-task`, status: "running", agent: { profileKey: "marketing-seo" } }],
      issues: [], deliverables: [],
    },
  }));
  departmentStateOverride = ["marketing-seo", "missions", "in_progress"];
  departmentStateIndex = 0;
  try {
    const markup = renderToStaticMarkup(React.createElement(compile(files.departments).default, {
      SessionData, onAgent() {}, onNavigate() {},
    }));
    assert.match(markup, /Suivi SEO/);
    assert.doesNotMatch(markup, /Rapport clos|Brief différé/);
    assert.match(markup, /En attente/);
    assert.match(markup, /Terminées/);
    assert.match(markup, /En retard/);
    assert.match(markup, /Ouvrir Mission Control/);
    assert.match(markup, /Ouvrir l’espace agent/);
  } finally {
    departmentStateOverride = undefined;
    overview.missions = [];
    overview.snapshots = [];
  }
});

test("each configured department opens a detail view for its own official agent", () => {
  const profiles = compile(files.agents).AGENT_PROFILES;
  for (const [agentId, name] of expected.slice(0, 5).map(([id, firstName]) => [id, firstName])) {
    departmentStateOverride = [agentId, "team", "all"];
    departmentStateIndex = 0;
    try {
      const markup = renderToStaticMarkup(React.createElement(compile(files.departments).default, {
        SessionData, onAgent() {}, onNavigate() {},
      }));
      assert.match(markup, new RegExp(profiles[agentId].department));
      assert.match(markup, new RegExp(`<h4>${name}</h4>`));
      assert.match(markup, /Mission Control/);
    } finally {
      departmentStateOverride = undefined;
    }
  }
});

test("department mission filters distinguish waiting, active, finished, and overdue missions", () => {
  const { matchesDepartmentMissionFilter } = compile(files.departments);
  const now = Date.parse("2026-03-01T00:00:00Z");
  const waiting = { lifecycle: "waiting", dueAt: null };
  const active = { lifecycle: "in_progress", dueAt: null };
  const finished = { lifecycle: "completed", dueAt: "2026-02-01T00:00:00Z" };
  const overdue = { lifecycle: "assigned", dueAt: "2026-02-28T00:00:00Z" };
  assert.equal(matchesDepartmentMissionFilter(waiting, "waiting", now), true);
  assert.equal(matchesDepartmentMissionFilter(active, "in_progress", now), true);
  assert.equal(matchesDepartmentMissionFilter(finished, "completed", now), true);
  assert.equal(matchesDepartmentMissionFilter(overdue, "overdue", now), true);
  assert.equal(matchesDepartmentMissionFilter(finished, "overdue", now), false);
  assert.equal(matchesDepartmentMissionFilter(active, "all", now), true);
});

test("department resources and event history stay explicitly unavailable when disconnected", () => {
  for (const [tab, expected] of [
    ["resources", "aucun stockage documentaire n’est connecté"],
    ["activity", "Mission enregistrée"],
  ]) {
    overview.missions = [{ id: "demo", workspaceId: "demo-workspace", request: "Mission fictive",
      objective: "Mission de démonstration", lifecycle: "in_progress", priority: "normal",
      createdAt: "2026-02-01T10:00:00Z", dueAt: null }];
    overview.snapshots = [{ mission: overview.missions[0], supervision: {
      tasks: [{ id: "task", status: "running", agent: { profileKey: "marketing-seo" } }],
      issues: [], deliverables: [],
    } }];
    departmentStateOverride = ["marketing-seo", tab, "all"];
    departmentStateIndex = 0;
    try {
      const markup = renderToStaticMarkup(React.createElement(compile(files.departments).default, {
        SessionData, onAgent() {}, onNavigate() {},
      }));
      assert.match(markup, new RegExp(expected, "i"));
      if (tab === "resources") {
        assert.match(markup, /Non connecté/);
        assert.doesNotMatch(markup, /Ajouter un fichier|Téléverser|Supprimer/);
      }
    } finally {
      departmentStateOverride = undefined;
      overview.missions = [];
      overview.snapshots = [];
    }
  }
});

test("each workspace and its widget use the selected identity and appropriate tools", () => {
  for (const [id, name, specialty, portrait, widget] of expected) {
    const workspace = renderToStaticMarkup(React.createElement(spaces.default, { ...props, page: "workspace", agentId: id }));
    checkCard(workspace, name, specialty, portrait);
    const panel = renderToStaticMarkup(React.createElement(widgets.default, { agentId: id, workspaces: [], onOpenMissions() {} }));
    assert.match(panel, new RegExp(`<span>${name}</span>`));
    assert.ok(panel.includes(widget), widget);
  }
});

test("mission team and task assignments use preview identities, not API names", () => {
  const team = renderToStaticMarkup(React.createElement(missions.PreviewMissionTeam, { snapshots: [], detailLoading: false, error: "" }));
  for (const [id, name, specialty, portrait] of expected) {
    assert.ok(team.includes(`<strong>${name}</strong><small>${specialty}</small>`));
    assert.ok(team.includes(`/agents/${portrait}`));
    const task = { id, description: "Exemple", status: "pending", agent: { profileKey: id, name: "Ancienne identité" },
      dueAt: null, blockedReason: null, agentAvailable: true, dependencies: [], runs: [] };
    const html = renderToStaticMarkup(React.createElement(missions.PreviewMissionTask, { task }));
    assert.ok(html.includes(`En attente · ${name}`));
    assert.doesNotMatch(html, /Ancienne identité/);
  }
});

test("mission resources associate each configured department with the correct preview name", () => {
  const mission = { id: "demo", lifecycle: "in_progress", priority: "normal" };
  const tasks = expected.map(([id]) => ({ status: "pending", agent: { profileKey: id } }));
  overview.missions = [mission];
  overview.snapshots = [{ mission, supervision: { tasks, deliverables: [], issues: [] } }];
  try {
    const html = renderToStaticMarkup(React.createElement(control.ControlDashboard, { workspaces: [], tab: "resources" }));
    const profiles = compile(files.agents).AGENT_PROFILES;
    for (const [id, name] of expected) assert.ok(html.includes(`${name} · ${profiles[id].department}`), id);
    const widget = renderToStaticMarkup(React.createElement(widgets.default, {
      agentId: "content-creative", workspaces: [{ id: "demo", name: "Démonstration" }], onOpenMissions() {},
    }));
    assert.match(widget, /1 tâche\(s\) attribuée\(s\) à cet agent/);
  } finally {
    overview.missions = [];
    overview.snapshots = [];
  }
});

test("local mission task retains unknown or missing agent names and widgets surface errors", () => {
  const task = { id: "unknown", description: "Exemple", status: "pending", agent: { profileKey: "unknown", name: "Agent externe" },
    dueAt: null, blockedReason: null, agentAvailable: true, dependencies: [], runs: [] };
  assert.match(renderToStaticMarkup(React.createElement(missions.PreviewMissionTask, { task })), /Agent externe/);
  assert.match(renderToStaticMarkup(React.createElement(missions.PreviewMissionTask, { task: { ...task, agent: null } })), /Agent non attribué/);
  overview.detailError = "Suivi partiel";
  try {
    const html = renderToStaticMarkup(React.createElement(widgets.default, {
      agentId: "sales-analytics", workspaces: [{ id: "demo", name: "Démonstration" }], onOpenMissions() {},
    }));
    assert.match(html, /Suivi partiel/);
    assert.match(html, /Suivi indisponible ou incomplet/);
  } finally { overview.detailError = ""; }
});

test("local mission panel renders selected mission and preserves refresh", () => {
  const mission = { id: "demo", workspaceId: "workspace", request: "Mission fictive", objective: "Objectif fictif",
    lifecycle: "in_progress", priority: "normal", createdAt: "2026-01-01T10:00:00Z", dueAt: null };
  const task = { id: "task", description: "Brief fictif", status: "pending", agent: { profileKey: "content-creative", name: "Lina" },
    dueAt: null, blockedReason: null, agentAvailable: true, dependencies: [], runs: [] };
  const detail = { tasks: [task], issues: [], deliverables: [] };
  overview.missions = [mission];
  missionStateOverride = [mission, 0, { workspaceId: "workspace", missionId: "demo", revision: 0, data: detail, error: "" }];
  try {
    missionStateIndex = 0;
    const html = renderToStaticMarkup(React.createElement(missions.default, { workspaces: [{ id: "workspace", name: "Démo" }] }));
    assert.match(html, /Objectif fictif/);
    assert.match(html, /Brief fictif/);
    assert.match(html, /En attente · Lina/);
    assert.match(html, /Actualiser/);
    missionStateIndex = 0;
    const tree = missions.default({ workspaces: [] });
    const heading = tree.props.children[0];
    heading.props.children[1].props.children.props.onClick();
    assert.equal(missionStateOverride[1], 1);
  } finally {
    missionStateOverride = undefined;
    overview.missions = [];
  }
});
