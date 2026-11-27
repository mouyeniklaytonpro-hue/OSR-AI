/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const filename = path.join(__dirname, "MissionControl.jsx");
const mission = { id: "m", request: "Mission fictive", lifecycle: "in_progress", priority: "high" };
let overview = {
  missions: [mission],
  snapshots: [{ mission, supervision: { tasks: [
    { status: "succeeded", agent: { profileKey: "alex" } },
    { status: "pending", agent: { profileKey: "alex" } },
  ], issues: [], deliverables: [] } }],
  loading: false, detailLoading: false, error: "", detailError: "",
};
let selectedTab = "overview";
const loader = Module._load;
Module._load = function (request, parent, isMain) {
  if (parent?.filename === filename) {
    if (request === "react") return { ...React, useState: () => [selectedTab, (value) => { selectedTab = value; }] };
    if (request === "./PreviewMissionsPanel") return { default: () => React.createElement("p", null, "Panneau de prévisualisation") };
    if (request.endsWith("/useMissionOverview")) return { useMissionOverview: () => overview };
    if (request.endsWith("/mission-interface")) return {
      missionIsFinished: (state) => state === "completed",
      missionIsOverdue: () => false,
      missionLabels: { in_progress: "En cours" },
    };
    if (request === "./preview-identities") return {
      previewProfiles: { alex: { name: "Alex", department: "Marketing" } },
      previewPresentation: { alex: { firstName: "Alex" } },
    };
    if (request === "./MissionRoom") return { default: () => React.createElement("svg", { "aria-label": "Salle" }) };
  }
  return loader.call(this, request, parent, isMain);
};
const componentModule = new Module(filename, module);
componentModule.filename = filename;
componentModule.paths = Module._nodeModulePaths(__dirname);
try {
  componentModule._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText, filename);
} finally {
  Module._load = loader;
}

function render(tab) {
  return renderToStaticMarkup(React.createElement(componentModule.exports.ControlDashboard, {
    tab, workspaces: [], role: "member",
  }));
}

test("overview uses actual task and priority data and labels missing history", () => {
  const html = render("overview");
  assert.match(html, /Missions actives<\/span><strong>1/);
  assert.match(html, /Agents mobilisés<\/span><strong>1/);
  assert.match(html, /Missions terminées<\/span><strong>0/);
  assert.match(html, /Missions en retard<\/span><strong>—/);
  assert.match(html, /Livrables en attente de validation<\/span><strong>0/);
  assert.match(html, /1 \/ 2 tâches terminées/);
  assert.match(html, /Mission fictive/);
  assert.match(html, /Données historiques non disponibles/);
});

test("partial supervision does not present resource counts as complete", () => {
  const original = overview;
  overview = { ...overview, detailError: "Suivi partiel." };
  try {
    const html = render("overview");
    assert.match(html, /Suivi partiel/);
    assert.match(html, /Agents mobilisés<\/span><strong>—/);
  } finally { overview = original; }
});

test("each view has its corresponding content", () => {
  assert.match(render("missions"), /Panneau de prévisualisation/);
  assert.match(render("priorities"), /Mission fictive/);
  assert.match(render("resources"), /Alex · Marketing/);
});

test("view controls select a new dashboard without duplicating the shared navigation", () => {
  const props = { SessionData: () => null };
  const tree = componentModule.exports.default(props);
  const content = tree.props.children;
  const controls = content.props.children[1];
  controls.props.children[2].props.onClick();
  const updated = componentModule.exports.default(props);
  const updatedContent = updated.props.children;
  assert.equal(updatedContent.props.children[1].props.children[2].props["aria-pressed"], true);
  assert.equal(updatedContent.props.children[2].props.children({ workspaces: [], role: "member" }).props.tab, "priorities");
  selectedTab = "overview";
});
