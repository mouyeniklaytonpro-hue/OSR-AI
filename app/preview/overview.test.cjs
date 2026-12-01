/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
let scope = "Tout";

for (const extension of [".ts", ".tsx"]) {
  Module._extensions[extension] = (module, filename) => {
    const result = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    });
    module._compile(result.outputText, filename);
  };
}
Module._extensions[".webp"] = (module) => {
  module.exports = { default: { src: "/hero.webp", width: 1, height: 1 } };
};
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "react" && parent?.filename.endsWith("/app/Overview.tsx")) {
    return { ...React, useState: () => [scope, (value) => { scope = value; }] };
  }
  if (request === "next/image") {
    return { __esModule: true, default: ({ src, alt }) =>
      React.createElement("img", { src: typeof src === "string" ? src : src.src, alt }) };
  }
  return originalLoad.call(this, request, parent, isMain);
};
const Overview = require("./app/Overview.tsx").default;
const { previewOverview, previewAgents } = require("./mock-data.ts");
Module._load = originalLoad;

function elements(node, predicate) {
  if (Array.isArray(node)) return node.flatMap((child) => elements(child, predicate));
  if (!React.isValidElement(node)) return [];
  return [...(predicate(node) ? [node] : []), ...elements(node.props.children, predicate)];
}

test("les graphiques et indicateurs utilisent les données fictives cohérentes", () => {
  for (const data of [previewOverview, ...Object.values(previewOverview.divisionInsights)]) {
    assert.equal(data.activities.reduce((total, item) => total + item.value, 0), 100);
    assert.equal(data.performance.values.length, data.performance.months.length);
  }
  scope = "Tout";
  const noop = () => {};
  const html = renderToStaticMarkup(React.createElement(Overview, {
    onSelectAgent: noop, onOpenAgents: noop, onOpenMissions: noop, onOpenJarvisDraft: noop,
  }));
  for (const { name, photo } of previewAgents.agents) {
    assert.ok(html.includes(name));
    assert.ok(html.includes(photo));
  }
  assert.equal(previewAgents.agents.length, 9);
  assert.equal(previewAgents.agents.filter((agent) => agent.division === "WORK SUPPORT").length, 5);
  assert.equal(previewAgents.agents.filter((agent) => agent.division === "LIFE SUPPORT").length, 4);
  assert.match(html, /Évolution fictive de la performance/);
  assert.match(html, /Répartition fictive par activité/);
  assert.equal((html.match(/● En ligne/g) ?? []).length, 9);
  assert.match(html, /Opérateur central/);
  assert.match(html, /Work Support — Performance &amp; Business/);
  assert.match(html, /Life Support — Équilibre &amp; Quotidien/);
  assert.doesNotMatch(html, /SAFTI|Le Ryad|OSR Auto/);
});

test("les actions de l’aperçu conservent leurs destinations existantes", () => {
  scope = "Tout";
  const calls = [];
  const tree = Overview({
    onSelectAgent: (id) => calls.push(["agent", id]),
    onOpenAgents: () => calls.push(["agents"]),
    onOpenMissions: () => calls.push(["missions"]),
    onOpenJarvisDraft: (draft) => calls.push(["draft", draft]),
  });
  const buttons = elements(tree, (element) => element.type === "button");
  buttons.find((button) => button.props.children === "Explorer les agents").props.onClick();
  const cards = elements(tree, (element) => element.props.agent && element.props.onOpenAgents);
  assert.equal(cards.length, 9);
  cards[0].props.onOpenAgents();
  buttons.find((button) => button.props.children === "Voir tout →").props.onClick();
  buttons.find((button) => button.props.children?.[1] === previewOverview.suggestions[0]).props.onClick();
  assert.deepEqual(calls, [
    ["agents"], ["agents"], ["missions"], ["draft", previewOverview.suggestions[0]],
  ]);
});

test("les deux bascules synchronisent les données fictives des divisions", () => {
  scope = "Tout";
  const noop = () => {};
  const props = { onSelectAgent: noop, onOpenAgents: noop, onOpenMissions: noop, onOpenJarvisDraft: noop };
  for (const selected of ["Work", "Life", "Tout"]) {
    const tree = Overview(props);
    const filters = elements(tree, (element) => element.props.label?.startsWith("Filtrer "));
    assert.equal(filters.length, 2);
    const buttons = elements(filters[0].type(filters[0].props), (element) => element.type === "button");
    buttons.find((button) => button.props.children === selected).props.onClick();
    const updated = Overview(props);
    for (const filter of elements(updated, (element) => element.props.label?.startsWith("Filtrer "))) {
      const selectedButton = elements(filter.type(filter.props), (element) => element.type === "button").find((button) => button.props["aria-pressed"]);
      assert.equal(selectedButton.props.children, selected);
    }
    const html = renderToStaticMarkup(React.createElement(Overview, props));
    const expected = selected === "Tout" ? previewOverview : previewOverview.divisionInsights[selected];
    assert.ok(html.includes(expected.performance.value));
    for (const activity of expected.activities) assert.ok(html.includes(activity.label.replaceAll("&", "&amp;")));
  }
});
