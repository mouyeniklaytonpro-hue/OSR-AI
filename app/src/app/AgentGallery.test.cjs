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
let selected = "marketing-seo";
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "react" && parent?.filename.endsWith("/AgentGallery.tsx")) {
    return { ...React, useState: () => [selected, (value) => { selected = value; }] };
  }
  if (request.startsWith("@/")) request = path.join(__dirname, "..", request.slice(2));
  return originalLoad.call(this, request, parent, isMain);
};
const AgentGallery = require("./AgentGallery.tsx").default;
Module._load = originalLoad;

function elements(node, predicate) {
  if (Array.isArray(node)) return node.flatMap((child) => elements(child, predicate));
  if (!React.isValidElement(node)) return [];
  return [...(predicate(node) ? [node] : []), ...elements(node.props.children, predicate)];
}

test("les neuf fiches présentent les compétences demandées et les agents Life sont indisponibles", () => {
  const skills = {
    Alex: ["Campagnes", "SEO", "Réseaux sociaux"],
    Lina: ["Rédaction", "Visuels", "Vidéo"],
    Marcus: ["Étude de marché", "Offres et tarifs", "Plan de croissance"],
    Elena: ["Prospects", "Ventes", "Prévisions"],
    Yanis: ["Formation", "Documentation", "Organisation"],
    Darius: ["Sport", "Nutrition", "Sommeil"],
    Nisha: ["Budget", "Abonnements", "Épargne"],
    Kaito: ["Démarches", "Achats", "Tâches"],
    Naomi: ["Sorties", "Voyages", "Loisirs"],
  };
  const discussions = [];
  const props = { preview: false, onDiscuss: (id) => discussions.push(id), onOpenDirectory() {} };
  for (const [name, expected] of Object.entries(skills)) {
    const roster = AgentGallery(props);
    const choice = elements(roster, (node) => node.type === "button" &&
      elements(node, (child) => child.type === "strong" && child.props.children === name).length > 0)[0];
    assert.ok(choice, name);
    choice.props.onClick();
    const tree = AgentGallery(props);
    const html = renderToStaticMarkup(tree);
    for (const skill of expected) assert.ok(html.includes(skill), `${name} : ${skill}`);
    const discuss = elements(tree, (node) => node.type === "button" && node.props.className === "agent-gallery-discuss")[0];
    const unavailable = ["Darius", "Nisha", "Kaito", "Naomi"].includes(name);
    assert.equal(discuss.props.disabled, unavailable, name);
    assert.equal(discuss.props.children, unavailable ? "Bientôt disponible" : `Discuter avec ${name}`);
    if (!unavailable) discuss.props.onClick();
    assert.match(html, /Missions en cours/);
    assert.match(html, /Dernière activité/);
    assert.match(html, /Bientôt disponible/);
  }
  assert.deepEqual(discussions, ["marketing-seo", "content-creative", "business-strategist", "sales-analytics", "training-executive"]);
});

test("la prévisualisation ne déclenche pas de conversation réelle", () => {
  selected = "marketing-seo";
  const tree = AgentGallery({ preview: true, onDiscuss() { assert.fail("conversation réelle"); }, onOpenDirectory() {} });
  const discuss = elements(tree, (node) => node.type === "button" && node.props.className === "agent-gallery-discuss")[0];
  assert.equal(discuss.props.disabled, true);
  assert.match(renderToStaticMarkup(tree), /Conversation désactivée en prévisualisation/);
  const skills = elements(tree, (node) => node.type === "ul" && node.props["aria-label"] === "Compétences de Alex")[0];
  const icons = elements(skills, (node) => node.type === "path").map((node) => node.props.d);
  assert.equal(icons.length, 3);
  assert.equal(new Set(icons).size, 3);
});
