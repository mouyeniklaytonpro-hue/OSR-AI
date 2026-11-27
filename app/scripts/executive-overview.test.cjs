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
const load = Module._load;
let overview;
for (const extension of [".ts", ".tsx"]) {
  Module._extensions[extension] = (module, filename) => {
    const source = fs.readFileSync(filename, "utf8");
    const result = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    });
    module._compile(result.outputText, filename);
  };
}
Module._load = function (request, parent, isMain) {
  if (request === "./overview-mountains.webp") return { __esModule: true, default: "/overview-mountains.webp" };
  if (request === "next/image") {
    return { __esModule: true, default: ({ src, alt }) => React.createElement("img", { src, alt }) };
  }
  if (request === "./useMissionOverview") return { useMissionOverview: () => overview };
  if (request.startsWith("@/")) request = path.join(root, "src", request.slice(2));
  return load.call(this, request, parent, isMain);
};
const ExecutiveOverview = require("../src/app/ExecutiveOverview.tsx").default;
const OverviewAgentCarousel = require("../src/app/OverviewAgentCarousel.tsx").default;
const render = (props = {}) => renderToStaticMarkup(React.createElement(ExecutiveOverview, {
  workspaces: [],
  onSelectAgent() {}, onOpenMissions() {}, onOpenAgents() {},
  jarvisDraft: "", onJarvisDraftChange() {}, onOpenJarvisDraft() {}, jarvisSuggestions: [],
  ...props,
}));

test("shows only today's accessible tasks and labels unavailable commercial data", () => {
  const now = new Date(2026, 4, 12, 12);
  const tomorrow = new Date(2026, 4, 13, 12);
  overview = {
    missions: [],
    snapshots: [{
      mission: { id: "mission", workspaceId: "one", priority: "normal" },
      supervision: { tasks: [
        { id: "today", description: "Échéance réelle", status: "running", dueAt: now.toISOString() },
        { id: "tomorrow", description: "Tâche de demain", status: "pending", dueAt: tomorrow.toISOString() },
      ] },
    }],
    loading: false, detailLoading: false, error: "", detailError: "", observedAt: now.getTime(),
  };
  const markup = render();
  assert.match(markup, /Échéance réelle/);
  assert.match(markup, /Échéance aujourd’hui · En cours/);
  assert.doesNotMatch(markup, /Tâche de demain/);
  assert.equal((markup.match(/Source non connectée/g) ?? []).length, 4);
  assert.match(markup, /Aucun graphique disponible/);
  assert.equal((markup.match(/class="osr-overview-agent-card"/g) ?? []).length, 5);
  assert.equal((markup.match(/class="osr-overview-directory-card"/g) ?? []).length, 1);
  assert.match(markup, /Découvrir l’équipe/);
  assert.match(markup, /Vos agents IA <span class="osr-overview-agent-count">5/);
  assert.doesNotMatch(markup, /Ouvrir l’espace de Jarvis/);
  assert.match(markup, /Alex[\s\S]*Lina[\s\S]*Marcus[\s\S]*Elena[\s\S]*Yanis/);
  assert.doesNotMatch(markup, /Eva|En ligne/);
  const hero = markup.match(/<section class="osr-executive-hero"[\s\S]*?<\/section>/)?.[0];
  assert.ok(hero);
  assert.equal((hero.match(/<button /g) ?? []).length, 2);
  assert.match(hero, /Démarrer une mission/);
  assert.match(hero, /Explorer les agents/);
  const side = markup.match(/<aside class="osr-overview-dashboard-side"[\s\S]*?<\/aside>/)?.[0];
  assert.ok(side);
  assert.equal((side.match(/<section /g) ?? []).length, 3);
  assert.match(side, /Command Center IA[\s\S]*Tâches du jour[\s\S]*Agenda/);
  overview = { ...overview, detailError: "Suivi incomplet" };
  const incomplete = render();
  assert.match(incomplete, /Suivi des tâches indisponible/);
  assert.doesNotMatch(incomplete, /Échéance réelle/);
});

test("today's tasks put urgent missions before normal ones", () => {
  const now = new Date(2026, 4, 12, 12);
  overview = {
    missions: [],
    snapshots: ["normal", "urgent"].map((priority) => ({
      mission: { id: priority, workspaceId: "one", priority },
      supervision: { tasks: [{ id: priority, description: `Tâche ${priority}`, status: "pending", dueAt: now.toISOString() }] },
    })),
    loading: false, detailLoading: false, error: "", detailError: "", observedAt: now.getTime(),
  };
  const markup = render();
  assert.ok(markup.indexOf("Tâche urgent") < markup.indexOf("Tâche normal"));
  assert.match(markup, /Priorité urgente/);
});

test("does not render the removed secondary indicator row", () => {
  overview = {
    missions: [],
    snapshots: [{ mission: { id: "one", workspaceId: "one" }, supervision: { tasks: [{ id: "one", status: "succeeded", dueAt: null }] } }],
    loading: false, detailLoading: false, error: "Suivi incomplet", detailError: "", observedAt: Date.now(),
  };
  const markup = render();
  for (const label of ["Profils IA configurés", "Départements configurés", "Missions en cours", "Taux de réalisation"]) {
    assert.doesNotMatch(markup, new RegExp(label));
  }
  assert.doesNotMatch(markup, /Missions prioritaires|Activité récente/);
  assert.doesNotMatch(markup, /100 %/);
});

test("preview disables composition while preserving available suggestions", () => {
  const markup = render({ preview: true, jarvisSuggestions: ["Briefing", "Email", "Décisions"] });
  assert.match(markup, /Préparer un briefing exécutif/);
  assert.match(markup, /Rédiger un brouillon d’email/);
  assert.match(markup, /Structurer les décisions/);
  assert.match(markup, /Suivre les missions/);
  assert.match(markup, /aria-label="Brouillon pour Jarvis"[^>]*disabled/);
  assert.match(markup, /type="submit" disabled/);
});

test("overview actions keep their existing navigation and draft behavior", () => {
  overview = {
    snapshots: [], loading: false, detailLoading: false, error: "", detailError: "", observedAt: Date.now(),
  };
  const calls = [];
  const tree = ExecutiveOverview({
    workspaces: [], jarvisDraft: "Ma demande",
    onSelectAgent: (id) => calls.push(["agent", id]),
    onOpenMissions: () => calls.push(["missions"]),
    onOpenAgents: () => calls.push(["agents"]),
    onJarvisDraftChange() {},
    onOpenJarvisDraft: (draft) => calls.push(["draft", draft]),
    jarvisSuggestions: ["Briefing"],
  });
  const elements = [];
  function collect(node) {
    if (!React.isValidElement(node)) return;
    elements.push(node);
    React.Children.forEach(node.props.children, collect);
  }
  collect(tree);
  const buttons = elements.filter((element) => element.type === "button");
  buttons.find((button) => React.Children.toArray(button.props.children).includes("Démarrer une mission ")).props.onClick();
  buttons.find((button) => React.Children.toArray(button.props.children).includes("Explorer les agents ")).props.onClick();
  buttons.find((button) => button.props.children === "Suivre les missions →").props.onClick();
  buttons.find((button) => button.props.children === "Préparer un briefing exécutif").props.onClick();
  elements.find((element) => element.type === "form").props.onSubmit({ preventDefault() {} });
  const carousel = OverviewAgentCarousel({ onSelectAgent() {}, onOpenAgents: () => calls.push(["agents"]) });
  const directoryButton = React.Children.toArray(carousel.props.children.props.children)
    .find((element) => element.props.className === "osr-overview-directory-card");
  directoryButton.props.onClick();
  assert.deepEqual(calls, [
    ["agent", "jarvis"], ["agents"], ["missions"], ["draft", "Briefing"], ["draft", "Ma demande"], ["agents"],
  ]);
});
