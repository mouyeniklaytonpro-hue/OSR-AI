/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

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
  if (request === "next/image") {
    return { __esModule: true, default: ({ src, alt }) =>
      React.createElement("img", { src: typeof src === "string" ? src : src.src, alt }) };
  }
  return originalLoad.call(this, request, parent, isMain);
};
const Overview = require("./app/Overview.tsx").default;
const { previewOverview } = require("./mock-data.ts");
Module._load = originalLoad;

function elements(node, predicate) {
  if (Array.isArray(node)) return node.flatMap((child) => elements(child, predicate));
  if (!React.isValidElement(node)) return [];
  return [...(predicate(node) ? [node] : []), ...elements(node.props.children, predicate)];
}

test("les graphiques et indicateurs utilisent les données fictives cohérentes", () => {
  assert.equal(previewOverview.activities.reduce((total, item) => total + item.value, 0), 100);
  assert.equal(previewOverview.performance.values.length, previewOverview.performance.months.length);
  const noop = () => {};
  const html = renderToStaticMarkup(React.createElement(Overview, {
    onSelectAgent: noop, onOpenAgents: noop, onOpenMissions: noop, onOpenJarvisDraft: noop,
  }));
  for (const { name, photo } of previewOverview.agents) {
    assert.ok(html.includes(name));
    assert.ok(html.includes(photo));
  }
  assert.match(html, /Évolution fictive de la performance/);
  assert.match(html, /Répartition fictive par activité/);
  assert.match(html, /En ligne \(fictif\)/);
});

test("les actions de l’aperçu conservent leurs destinations existantes", () => {
  const calls = [];
  const tree = Overview({
    onSelectAgent: (id) => calls.push(["agent", id]),
    onOpenAgents: () => calls.push(["agents"]),
    onOpenMissions: () => calls.push(["missions"]),
    onOpenJarvisDraft: (draft) => calls.push(["draft", draft]),
  });
  const buttons = elements(tree, (element) => element.type === "button");
  buttons.find((button) => button.props.children === "Explorer les agents").props.onClick();
  buttons.find((button) => button.props.className?.includes("preview-agent-gold")).props.onClick();
  buttons.find((button) => button.props.children === "Voir tout →").props.onClick();
  buttons.find((button) => button.props.children?.[1] === previewOverview.suggestions[0]).props.onClick();
  assert.deepEqual(calls, [
    ["agents"], ["agent", "marketing-seo"], ["missions"], ["draft", previewOverview.suggestions[0]],
  ]);
});
