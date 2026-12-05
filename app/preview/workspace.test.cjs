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
Module._extensions[".css"] = () => {};
let state = [];
let index = 0;
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "react" && parent?.filename.endsWith("/app/Workspace.tsx")) return {
    ...React,
    useState(initial) {
      const current = index++;
      if (!(current in state)) state[current] = typeof initial === "function" ? initial() : initial;
      return [state[current], (value) => { state[current] = typeof value === "function" ? value(state[current]) : value; }];
    },
  };
  if (request === "next/image") return { __esModule: true, default: ({ src, alt, className }) => React.createElement("img", { src, alt, className }) };
  return originalLoad.call(this, request, parent, isMain);
};
const Workspace = require("./app/Workspace.tsx").default;
const { previewAgents, previewWorkspace } = require("./mock-data.ts");
Module._load = originalLoad;

function render() { index = 0; return Workspace(); }
function html() { return renderToStaticMarkup(render()); }
function elements(node, predicate) {
  if (Array.isArray(node)) return node.flatMap((child) => elements(child, predicate));
  if (!React.isValidElement(node)) return [];
  return [...(predicate(node) ? [node] : []), ...elements(node.props.children, predicate)];
}
function button(text) {
  const found = elements(render(), (node) => node.type === "button" && node.props.children === text)[0];
  assert.ok(found, text);
  return found;
}

test("neuf agents et intégrations fictives sans action réelle", () => {
  state = [];
  const output = html();
  assert.match(output, /9\/9 en ligne \(fictif\)/);
  for (const agent of previewAgents.agents) {
    assert.match(output, new RegExp(`alt="${agent.name}"`));
  }
  assert.doesNotMatch(output, /Maya|Connectés/);
  for (const integration of previewWorkspace.integrations) {
    assert.ok(output.includes(`${integration}</span><small>Prévue</small>`), integration);
  }
  assert.match(output, /<input disabled="" aria-label="Message à Jarvis : désactivé en aperçu"/);
  assert.match(output, /Validation requise avant achat/);
  assert.match(output, /Jarvis · Opérateur central/);
  assert.match(output, /aria-disabled="true"/);
});

test("compteurs calculés et filtre Work/Life", () => {
  state = [];
  let output = html();
  const projects = previewWorkspace.projects;
  assert.ok(output.includes(`Projets actifs (${projects.filter((project) => project.status !== "Terminé").length})`));
  for (const status of ["À faire", "En cours", "En validation", "Terminé"]) {
    assert.ok(output.includes(`${status} : ${projects.filter((project) => project.status === status).length}`));
  }
  button("Work").props.onClick();
  output = html();
  assert.ok(output.includes("Créer le plan de contenu du mois"));
  assert.ok(!output.includes("Comparer des offres pour un achat"));
  button("Life").props.onClick();
  output = html();
  assert.ok(output.includes("Comparer des offres pour un achat"));
  assert.ok(!output.includes("Créer le plan de contenu du mois"));
  const life = projects.filter((project) => project.agents.some((id) => previewAgents.agents.find((agent) => agent.id === id).division === "LIFE SUPPORT"));
  assert.ok(output.includes(`Projets actifs (${life.filter((project) => project.status !== "Terminé").length})`));
  const select = elements(render(), (node) => node.type === "select")[0];
  select.props.onChange({ target: { value: "Liste" } });
  assert.match(html(), /<table class="workspace-table">/);
});

test("onglets à venir et objectifs restent locaux", () => {
  state = [];
  let output = html();
  assert.ok(output.includes("50 %"));
  const checkbox = elements(render(), (node) => node.type === "input" && node.props.type === "checkbox")[0];
  checkbox.props.onChange({ target: { checked: false } });
  assert.ok(html().includes("25 %"));
  for (const tab of ["Projets", "Tâches", "Fichiers", "Connaissances", "Automatisations"]) {
    button(tab).props.onClick();
    output = html();
    assert.ok(output.includes("Prototype visuel : à venir"), tab);
    assert.ok(!output.includes("Projets actifs"), tab);
  }
  button("Mon espace").props.onClick();
  assert.ok(html().includes("25 %"));
});
