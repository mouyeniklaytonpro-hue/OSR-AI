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
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request.startsWith("@/")) request = path.join(__dirname, "..", request.slice(2));
  return originalLoad.call(this, request, parent, isMain);
};
const OverviewHome = require("./OverviewHome.tsx").default;
Module._load = originalLoad;

function elements(node, predicate) {
  if (Array.isArray(node)) return node.flatMap((child) => elements(child, predicate));
  if (!React.isValidElement(node)) return [];
  return [...(predicate(node) ? [node] : []), ...elements(node.props.children, predicate)];
}

function props(preview, calls) {
  return {
    firstName: "Visiteur", preview, jarvisDraft: "Préparer un briefing",
    onJarvisDraftChange: (draft) => calls.push(["change", draft]),
    onOpenJarvisDraft: (draft) => calls.push(["draft", draft]),
    onOpenMissions: () => calls.push(["missions"]), onOpenAgents: () => calls.push(["agents"]),
    onOpenDetail: () => calls.push(["detail"]),
  };
}

test("les exemples sont identifiés et le chiffre d’affaires est masqué en réel", () => {
  const demo = renderToStaticMarkup(React.createElement(OverviewHome, props(true, [])));
  const real = renderToStaticMarkup(React.createElement(OverviewHome, props(false, [])));
  assert.match(demo, /Chiffre d’affaires <small>· Exemple/);
  assert.match(demo, /Prochain rendez-vous <small>· Exemple/);
  assert.match(demo, /Réunion stratégie · Exemple fictif/);
  assert.doesNotMatch(real, /Chiffre d’affaires|12 840|Réunion stratégie/);
  assert.match(real, /Prochain rendez-vous <small>· Bientôt/);
  assert.match(demo, /Agent IA du jour <small>· Exemple/);
  assert.match(real, /Vos agents/);
  assert.doesNotMatch(real, /Exemple|fictif|Agent IA du jour|En ligne/);
  const tree = OverviewHome(props(false, []));
  const roster = elements(tree, (node) => node.type === "section" && node.props.className?.includes("overview-home-roster"))[0];
  const entries = elements(roster, (node) => node.type === "li");
  assert.equal(entries.length, 9);
  const rosterHtml = entries.map((entry) => renderToStaticMarkup(entry));
  for (const [index, name] of ["Alex", "Lina", "Marcus", "Elena", "Yanis", "Darius", "Nisha", "Kaito", "Naomi"].entries()) {
    assert.match(rosterHtml[index], new RegExp(name));
    assert.equal(rosterHtml[index].includes("<small>Bientôt</small>"), index >= 5, name);
    assert.match(rosterHtml[index], /<svg/);
  }
});

test("les raccourcis et le brouillon utilisent les actions existantes", () => {
  const calls = [];
  const tree = OverviewHome(props(false, calls));
  const buttons = elements(tree, (node) => node.type === "button");
  buttons.find((node) => node.props.children === "Ouvrir la vue détaillée →").props.onClick();
  for (const [label, disabled] of [["Nouvelle mission", false], ["Lancer un projet", true], ["Agents IA", false], ["Rapports", true]]) {
    const button = buttons.find((node) => Array.isArray(node.props.children) &&
      node.props.children.some((child) => typeof child === "string" && child.trim() === label));
    assert.ok(button, label);
    assert.equal(Boolean(button.props.disabled), disabled, label);
    if (!disabled) button.props.onClick();
  }
  const input = elements(tree, (node) => node.type === "input")[0];
  input.props.onChange({ target: { value: "Brouillon modifié" } });
  elements(tree, (node) => node.type === "form")[0].props.onSubmit({ preventDefault() {} });
  assert.deepEqual(calls, [["detail"], ["missions"], ["agents"], ["change", "Brouillon modifié"], ["draft", "Préparer un briefing"]]);
});

test("la prévisualisation ne permet pas l’envoi du brouillon", () => {
  const calls = [];
  const tree = OverviewHome(props(true, calls));
  assert.equal(elements(tree, (node) => node.type === "input")[0].props.disabled, true);
  assert.equal(elements(tree, (node) => node.type === "button" && node.props.type === "submit")[0].props.disabled, true);
  elements(tree, (node) => node.type === "form")[0].props.onSubmit({ preventDefault() {} });
  assert.deepEqual(calls, []);
});
