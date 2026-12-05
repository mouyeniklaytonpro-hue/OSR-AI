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
let states = [], index = 0, effect, response, requested;
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "react" && parent?.filename.endsWith("/MissionRoom.tsx")) {
    return { ...React, useState(initial) {
      const slot = index++;
      if (!(slot in states)) states[slot] = initial;
      return [states[slot], (value) => { states[slot] = value; }];
    }, useEffect: (fn) => { effect = fn; } };
  }
  if (request === "@/lib/mission-interface" && parent?.filename.endsWith("/MissionRoom.tsx")) {
    return { ...require("../lib/mission-interface.ts"), missionRequest: async (url) => {
      requested = url;
      if (response instanceof Error) throw response;
      return response;
    } };
  }
  if (request.startsWith("@/")) request = path.join(__dirname, "..", request.slice(2));
  return originalLoad.call(this, request, parent, isMain);
};
const MissionRoom = require("./MissionRoom.tsx").default;
const { Progress } = require("./MissionsHome.tsx");
Module._load = originalLoad;

const mission = { id: "m1", workspaceId: "w1", objective: "Mission réelle", request: "Demande",
  lifecycle: "in_progress", priority: "normal", createdAt: "2026-01-01", dueAt: null };
const task = (id, name, profileKey, status = "running") => ({
  id, description: `Tâche ${id}`, status, agent: { id: name, name, profileKey },
});
const snapshot = (tasks, deliverables = [], issues = []) => ({ mission, supervision: { tasks, deliverables, issues } });
const props = (overrides = {}) => ({ mission, preview: false, loading: false, error: "",
  onBack() {}, onOpenControl() {}, onOpenJarvis() {}, ...overrides });
function render(input) { index = 0; return MissionRoom(input); }
function html(input) { return renderToStaticMarkup(render(input)); }
function elements(node, predicate) {
  if (Array.isArray(node)) return node.flatMap((child) => elements(child, predicate));
  if (!React.isValidElement(node)) return [];
  return [...(predicate(node) ? [node] : []), ...elements(node.props.children, predicate)];
}
function reset() { states = []; index = 0; effect = undefined; response = undefined; requested = undefined; }

test("Mission Room : progression partagée, trois agents au maximum et tâches réelles", () => {
  reset();
  const tasks = [task("1", "Alex", "marketing-seo", "succeeded"), task("2", "Lina", "content-creative"),
    task("3", "Elena", "sales-analytics", "failed"), task("4", "Marcus", "business-strategist"),
    task("5", "Alex", "marketing-seo")];
  const output = html(props({ snapshot: snapshot(tasks) }));
  assert.match(output, /20 %/);
  assert.equal(elements(render(props({ snapshot: snapshot(tasks) })), (node) => node.type === Progress).length, 1);
  for (const text of ["Alex", "Lina", "Elena", "Tâche 1", "Terminée", "Tâche 2", "En cours", "Tâche 3", "Échouée", "+1", "Erreur ou attention"]) {
    assert.ok(output.includes(text), text);
  }
  assert.doesNotMatch(output, /Marcus|Tâche 4|Tâche 5|Exemple fictif/);
  assert.match(output, /aria-label="Écrire à l’équipe · Bientôt"[^>]*disabled/);
});

test("Mission Room : les trois statuts issus de la mission restent visibles", () => {
  reset();
  const validation = html(props({ snapshot: snapshot([task("1", "Alex", "marketing-seo", "succeeded")], [{ status: "submitted" }]) }));
  assert.match(validation, /Validation requise/);
  assert.match(validation, /Prête à valider/);
  assert.match(validation, /Ouvrir Mission Control/);
  const failed = html(props({ snapshot: snapshot([task("1", "Alex", "marketing-seo", "failed")]) }));
  assert.match(failed, /Erreur ou attention/);
  assert.doesNotMatch(failed, /Prête à valider/);
  assert.match(failed, /Ouvrir Mission Control/);
});

test("Mission Room : état vide, chargement, erreur et aperçu", () => {
  reset();
  const empty = html(props({ snapshot: snapshot([]) }));
  assert.match(empty, /Aucune tâche/);
  assert.match(empty, /Indisponible/);
  assert.doesNotMatch(empty, /0 %|Prête à valider/);
  assert.match(html(props({ loading: true })), /Chargement du suivi/);
  const error = html(props({ error: "Suivi refusé", preview: true }));
  assert.match(error, /Erreur de suivi : Suivi refusé/);
  assert.match(error, /Exemple fictif/);
});

test("Mission Room : livrables issus de l'API autorisée, erreurs et navigation", async () => {
  reset();
  response = { deliverables: [{ id: "d", title: "Livrable masqué" }, { id: "e", title: "Document partagé" }] };
  const calls = [];
  const input = props({ onBack: () => calls.push("liste"), onOpenControl: () => calls.push("control"),
    onOpenJarvis: () => calls.push("jarvis") });
  let tree = render(input);
  assert.match(renderToStaticMarkup(tree), /Chargement des livrables/);
  const cleanup = effect();
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(requested, /workspaceId=w1&missionId=m1&view=deliverables/);
  tree = render(input);
  const output = renderToStaticMarkup(tree);
  assert.match(output, /Livrable masqué/);
  assert.match(output, /Document partagé/);
  assert.match(output, /conversation est globale et n’est pas liée à la mission/);
  const buttons = elements(tree, (node) => node.type === "button");
  buttons.find((node) => node.props.children === "← Retour aux missions").props.onClick();
  buttons.find((node) => node.props.children === "Ouvrir Mission Control →").props.onClick();
  buttons.find((node) => node.props.children === "Voir la conversation globale avec Jarvis →").props.onClick();
  assert.deepEqual(calls, ["liste", "control", "jarvis"]);
  cleanup();
  reset();
  response = new Error("Accès refusé");
  render(input);
  const cleanupError = effect();
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(html(input), /Erreur de chargement des livrables : Accès refusé/);
  cleanupError();
});
