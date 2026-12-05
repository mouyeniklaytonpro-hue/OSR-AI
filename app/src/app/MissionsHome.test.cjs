/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

for (const extension of [".ts", ".tsx"]) {
  Module._extensions[extension] = (module, filename) => {
    const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    });
    module._compile(output.outputText, filename);
  };
}
Module._extensions[".css"] = (module) => { module.exports = {}; };
let filter = "in_progress";
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "react" && parent?.filename.endsWith("/MissionsHome.tsx")) {
    return { ...React, useState: () => [filter, (value) => { filter = value; }] };
  }
  if (request.startsWith("@/")) request = path.join(__dirname, "..", request.slice(2));
  return originalLoad.call(this, request, parent, isMain);
};
const { default: MissionsHome, taskProgress } = require("./MissionsHome.tsx");
Module._load = originalLoad;

const mission = (id, lifecycle = "in_progress") => ({
  id, workspaceId: "workspace", objective: `Mission ${id}`, request: "Demande",
  lifecycle, priority: "normal", createdAt: "2026-01-01T00:00:00Z", dueAt: null,
});
const task = (status, agent = null) => ({ status, agent });
const snapshot = (item, tasks = [], deliverables = [], issues = []) => ({
  mission: item, supervision: { tasks, deliverables, issues },
});
const overview = (missions = [], snapshots = [], overrides = {}) => ({
  missions, snapshots, loading: false, detailLoading: false, error: "", detailError: "", observedAt: 0, ...overrides,
});
function elements(node, predicate) {
  if (Array.isArray(node)) return node.flatMap((child) => elements(child, predicate));
  if (!React.isValidElement(node)) return [];
  return [...(predicate(node) ? [node] : []), ...elements(node.props.children, predicate)];
}
function props(data, calls = []) {
  return { overview: data, preview: false, canManage: true, operationError: "",
    onOpenControl: () => calls.push("control"), onChoose: (item) => calls.push(item.id),
    onAlert: (item) => calls.push(item.id),
    onCreate: () => calls.push("create") };
}

test("progression : seules les tâches réussies comptent, toutes restent au dénominateur", () => {
  assert.equal(taskProgress([]), null);
  assert.equal(taskProgress(["succeeded", "failed", "cancelled", "running", "pending", "blocked"].map((status) => task(status))), 16);
  assert.equal(taskProgress([...Array(199).fill(task("succeeded")), task("failed")]), 99);
  assert.equal(taskProgress([task("failed")]), 0);
  assert.equal(taskProgress([task("succeeded"), task("succeeded")]), 100);
});

test("missions réelles : agents attribués, alertes et accès au suivi même hors filtre", () => {
  filter = "in_progress";
  const active = mission("active");
  const review = { ...mission("review", "waiting"), status: "awaiting_approval" };
  const data = overview([active, review], [
    snapshot(active, [task("succeeded", { profileKey: "marketing-seo", name: "Alex" }), task("failed", { profileKey: "content-creative", name: "Lina" })]),
    snapshot(review),
  ]);
  const calls = [];
  const tree = MissionsHome(props(data, calls));
  const html = renderToStaticMarkup(tree);
  assert.match(html, /50 %/);
  assert.match(html, /Alex/);
  assert.match(html, /Lina/);
  assert.match(html, /Erreur ou attention · Mission Control/);
  assert.match(html, /Mission review/);
  assert.match(html, /Validation requise · Mission Control/);
  assert.doesNotMatch(html, /bonne voie|Exemple fictif/);
  elements(tree, (node) => node.type === "button" && node.props.children === "Ouvrir la mission →")[0].props.onClick();
  elements(tree, (node) => node.type === "button" && node.props.children === "Validation requise · Mission Control")[0].props.onClick();
  assert.deepEqual(calls, ["active", "review"]);
});

test("une mission avec une tâche échouée exige une attention même si les autres réussissent", () => {
  filter = "in_progress";
  const active = mission("active");
  const html = renderToStaticMarkup(MissionsHome(props(overview([active], [
    snapshot(active, [...Array(199).fill(task("succeeded")), task("failed")]),
  ]))));
  assert.match(html, /99 %/);
  assert.match(html, /Erreur ou attention · Mission Control/);
  assert.doesNotMatch(html, /bonne voie/i);
  assert.doesNotMatch(html, /Prête à valider/);
});

test("tâches réussies : prête à valider seulement pour une mission non terminée", () => {
  filter = "in_progress";
  const active = mission("active");
  const other = mission("other");
  const done = mission("done", "completed");
  const data = overview([active, other, done], [
    snapshot(active, [task("succeeded")]), snapshot(other, [task("succeeded")]), snapshot(done, [task("succeeded")]),
  ]);
  const activeHtml = renderToStaticMarkup(MissionsHome(props(data)));
  assert.equal((activeHtml.match(/Prête à valider/g) ?? []).length, 2);
  filter = "finished";
  assert.doesNotMatch(renderToStaticMarkup(MissionsHome(props(data))), /Prête à valider/);
  filter = "in_progress";
  assert.doesNotMatch(renderToStaticMarkup(MissionsHome(props(overview([active], [snapshot(active)])))), /Prête à valider/);
  assert.doesNotMatch(renderToStaticMarkup(MissionsHome(props(overview([active])))), /Prête à valider/);
});

test("la création de mission suit l'autorisation de gestion", () => {
  const tree = (canManage, preview) => MissionsHome({ ...props(overview()), canManage, preview });
  assert.match(renderToStaticMarkup(tree(true, false)), /\+ Nouvelle mission/);
  assert.doesNotMatch(renderToStaticMarkup(tree(false, false)), /\+ Nouvelle mission/);
  assert.doesNotMatch(renderToStaticMarkup(tree(false, true)), /\+ Nouvelle mission/);
});

test("état vide, erreurs, filtre et création ne masquent pas un suivi indisponible", () => {
  filter = "in_progress";
  assert.match(renderToStaticMarkup(MissionsHome(props(overview()))), /Aucune mission accessible/);
  assert.match(renderToStaticMarkup(MissionsHome(props(overview()))), /Les validations de livrables sont consultables dans Mission Control/);
  const active = mission("active");
  const waiting = mission("waiting", "waiting");
  const calls = [];
  let tree = MissionsHome(props(overview([active, waiting], [], { detailError: "Suivi incomplet" }), calls));
  let html = renderToStaticMarkup(tree);
  assert.match(html, /Erreur de suivi : Suivi incomplet/);
  assert.match(html, /Progression indisponible/);
  assert.doesNotMatch(html, /0 %/);
  elements(tree, (node) => node.type === "button" && node.props.children === "À traiter")[0].props.onClick();
  tree = MissionsHome(props(overview([active, waiting]), calls));
  html = renderToStaticMarkup(tree);
  assert.match(html, /Mission waiting/);
  assert.doesNotMatch(html, /Mission active/);
  elements(tree, (node) => node.type === "button" && node.props.children === "+ Nouvelle mission")[0].props.onClick();
  elements(tree, (node) => node.type === "button" && node.props.children === "Ouvrir Mission Control →")[0].props.onClick();
  assert.deepEqual(calls, ["create", "control"]);
  assert.match(renderToStaticMarkup(MissionsHome(props(overview([], [], { error: "Liste indisponible" })))), /Erreur : Liste indisponible/);
  assert.match(renderToStaticMarkup(MissionsHome({ ...props(overview()), operationError: "Action impossible" })), /Erreur : Action impossible/);
});

test("depuis la liste : Mission Control conserve création, actions et validation des livrables", async () => {
  filter = "in_progress";
  const active = mission("active");
  const delivered = {
    id: "deliverable", title: "Livrable à valider", status: "submitted", createdAt: active.createdAt,
    required: true, canReview: true, decisions: [],
    versions: [{ id: "version", version: 1, content: "Contenu", createdAt: active.createdAt, isLatest: true }],
  };
  const data = overview([active], [snapshot(active, [], [delivered])]);
  const calls = [];
  const states = { panel: [], deliverables: [], card: [] };
  let owner = "panel";
  let index = 0;
  let effects = [];
  const fakeReact = {
    ...React,
    useState(initial) {
      const state = states[owner];
      const slot = index++;
      if (!(slot in state)) state[slot] = typeof initial === "function" ? initial() : initial;
      return [state[slot], (value) => { state[slot] = typeof value === "function" ? value(state[slot]) : value; }];
    },
    useEffect(effect) { if (owner === "deliverables") effects.push(effect); },
  };
  const interfaceModule = require("../lib/mission-interface.ts");
  const load = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === "react" && /\/(MissionsPanel|DeliverablesPanel)\.tsx$/.test(parent?.filename ?? "")) return fakeReact;
    if (request === "./useMissionOverview" && parent?.filename.endsWith("/MissionsPanel.tsx")) {
      return { useMissionOverview: () => data, missionUrl: () => "/supervision" };
    }
    if (request === "@/lib/mission-interface" && /\/(MissionsPanel|DeliverablesPanel)\.tsx$/.test(parent?.filename ?? "")) {
      return { ...interfaceModule, missionRequest: async (url, init) => {
        if (init?.method === "POST") {
          calls.push(JSON.parse(init.body));
          return {};
        }
        if (url.startsWith("/api/missions?")) return { deliverables: [delivered] };
        if (url === "/api/tenants/members") return { members: [] };
        throw new Error(`Requête inattendue : ${url}`);
      } };
    }
    if (request.startsWith("@/")) request = path.join(__dirname, "..", request.slice(2));
    return load.call(this, request, parent, isMain);
  };
  let MissionsPanel, DeliverablesPanel, DeliverableCard;
  try {
    MissionsPanel = require("./MissionsPanel.tsx").default;
    ({ default: DeliverablesPanel, DeliverableCard } = require("./DeliverablesPanel.tsx"));
  } finally {
    Module._load = load;
  }
  const workspace = { id: "workspace", name: "Espace" };
  const render = (component, componentProps, componentOwner) => {
    owner = componentOwner;
    index = 0;
    return component(componentProps);
  };
  const panel = () => render(MissionsPanel, { workspaces: [workspace], canManage: true, onOpenJarvis() {} }, "panel");
  const home = () => MissionsHome(panel().props);
  const button = (tree, label) => {
    const found = elements(tree, (node) => node.type === "button" && node.props.children === label)[0];
    assert.ok(found, `Bouton absent : ${label}`);
    return found;
  };

  button(home(), "+ Nouvelle mission").props.onClick();
  let tree = panel();
  let form = elements(tree, (node) => node.type === "form" && node.props.id === "mission-create")[0];
  assert.match(renderToStaticMarkup(form), /Créer le brouillon/);
  const fields = elements(form, (node) => node.type === "textarea");
  fields[0].props.onChange({ target: { value: "Demande réelle" } });
  fields[1].props.onChange({ target: { value: "Objectif réel" } });
  tree = panel();
  form = elements(tree, (node) => node.type === "form" && node.props.id === "mission-create")[0];
  form.props.onSubmit({ preventDefault() {} });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls[0], { action: "create", workspaceId: "workspace", request: "Demande réelle", objective: "Objectif réel" });
  button(tree, "← Retour aux missions").props.onClick();
  button(home(), "Ouvrir Mission Control →").props.onClick();
  tree = panel();
  assert.ok(elements(tree, (node) => node.type === "h2" && node.props.children === "Mission Control").length);
  button(tree, "← Retour aux missions").props.onClick();
  button(home(), "Ouvrir la mission →").props.onClick();
  tree = panel();
  assert.equal(tree.type.name, "MissionRoom");
  assert.equal(tree.props.mission.id, "active");
  tree.props.onOpenControl();
  tree = panel();
  assert.ok(elements(tree, (node) => node.type === "h2" && node.props.children === "Mission Control").length);
  button(tree, "Passer : En attente").props.onClick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls[1], { workspaceId: "workspace", missionId: "active", action: "transition", status: "waiting" });

  const deliverables = elements(tree, (node) => node.type === DeliverablesPanel)[0];
  assert.ok(deliverables);
  assert.equal(deliverables.props.missionId, "active");
  render(DeliverablesPanel, deliverables.props, "deliverables");
  const cleanups = effects.map((effect) => effect());
  effects = [];
  await new Promise((resolve) => setImmediate(resolve));
  const deliverablesTree = render(DeliverablesPanel, deliverables.props, "deliverables");
  const card = elements(deliverablesTree, (node) => node.type === DeliverableCard)[0];
  assert.ok(card);
  let cardTree = render(DeliverableCard, card.props, "card");
  elements(cardTree, (node) => node.type === "textarea")[0].props.onChange({ target: { value: "Validation" } });
  cardTree = render(DeliverableCard, card.props, "card");
  assert.equal(button(cardTree, "Valider le livrable").props.disabled, false);
  button(cardTree, "Valider le livrable").props.onClick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls[2], {
    workspaceId: "workspace", missionId: "active", action: "review_deliverable",
    deliverableId: "deliverable", versionId: "version", decision: "accepted", comment: "Validation",
  });
  cleanups.forEach((cleanup) => cleanup?.());
});
