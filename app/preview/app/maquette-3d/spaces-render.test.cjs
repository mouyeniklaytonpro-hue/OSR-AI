/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const filename = path.join(__dirname, "PreviewSpaces.jsx");
const compiled = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const ids = ["marketing-seo", "content-creative", "business-strategist", "sales-analytics", "training-executive", "jarvis"];
const names = ["Alex", "Lina", "Marcus", "Elena", "Yanis", "Jarvis"];
const presentation = Object.fromEntries(ids.map((id, index) => [id, { firstName: names[index], name: id, portrait: `/agents/${names[index]}.jpg` }]));
const profiles = Object.fromEntries(ids.map((id) => [id, { role: id, department: id, mission: `Mission ${id}`, expertise: [`Expertise ${id}`], tasks: [`Objectif ${id}`] }]));
let stateOverride;
const loader = Module._load;
Module._load = function (request, parent, isMain) {
  if (parent?.filename === filename) {
    if (request === "react") return { ...React, useState: (initial) => stateOverride === undefined ? React.useState(initial) : [stateOverride, () => {}] };
    if (request === "./MissionControl") return { default: () => React.createElement("h1", null, "Mission Control") };
    if (request === "./PreviewAgentWidgets") return { default: () => null };
    if (request === "./DepartmentsPage") return {
      default: () => React.createElement("section", null, "Les départements effectivement configurés"),
    };
    if (request.endsWith(".webp")) return { default: {} };
    if (request === "./preview-identities") return { previewPresentation: presentation, previewProfiles: profiles };
    if (request === "next/image") return { default: () => null };
    if (request === "next/link") return { default: ({ children }) => React.createElement("span", null, children) };
    if (request.includes("/src/app/")) return { default: () => null };
  }
  return loader.call(this, request, parent, isMain);
};
const componentModule = new Module(filename, module);
componentModule.filename = filename;
componentModule.paths = Module._nodeModulePaths(__dirname);
try {
  componentModule._compile(compiled, filename);
} finally {
  Module._load = loader;
}

for (const [page, text] of [
  ["agents", "Vos agents IA"],
  ["departments", "départements effectivement configurés"],
  ["workspace", "Assistant conversationnel"],
  ["analytics", "Performances &amp; tendances"],
  ["settings", "Profil de démonstration"],
  ["missions", "Mission Control"],
]) {
  test(`preview view ${page} renders its own composition`, () => {
    const markup = renderToStaticMarkup(React.createElement(componentModule.exports.default, {
      page, agentId: "marketing-seo", onAgent() {}, onNavigate() {},
    }));
    assert.ok(markup.includes(text));
  });
}

test("the departments space delegates to its dedicated organization page", () => {
  const markup = renderToStaticMarkup(React.createElement(componentModule.exports.default, {
    page: "departments", agentId: "marketing-seo", onAgent() {}, onNavigate() {},
  }));
  assert.match(markup, /Les départements effectivement configurés/);
});

test("the disconnected conversation cannot send messages", () => {
  const markup = renderToStaticMarkup(React.createElement(componentModule.exports.default, {
    page: "workspace", agentId: "marketing-seo", onAgent() {}, onNavigate() {},
  }));
  assert.match(markup, /<textarea[^>]*disabled/);
  assert.match(markup, /<button[^>]*disabled[^>]*>Envoyer<\/button>/);
  assert.match(markup, /EXEMPLES FICTIFS/);
  assert.match(markup, /aucune réponse n’a été générée/);
});

test("the selected agent profile uses its configured mission and expertise", () => {
  stateOverride = "content-creative";
  try {
    const markup = renderToStaticMarkup(React.createElement(componentModule.exports.default, {
      page: "agents", agentId: "marketing-seo", onAgent() {}, onNavigate() {},
    }));
    assert.match(markup, /Mission content-creative/);
    assert.match(markup, /Expertise content-creative/);
    assert.match(markup, /Rencontrer Lina/);
  } finally { stateOverride = undefined; }
});

test("workspace uses the preview identity for both affected agents", () => {
  for (const id of ["content-creative", "sales-analytics"]) {
    const markup = renderToStaticMarkup(React.createElement(componentModule.exports.default, {
      page: "workspace", agentId: id, onAgent() {}, onNavigate() {},
    }));
    assert.match(markup, new RegExp(id === "content-creative" ? "Lina" : "Elena"));
    assert.doesNotMatch(markup, /Le widget métier réutilisé conserve le prénom/);
  }
});

test("workspace selector offers the six agents and switches the selected workspace", () => {
  let selected = "";
  const props = { page: "workspace", agentId: "marketing-seo", onAgent: (id) => { selected = id; }, onNavigate() {} };
  const markup = renderToStaticMarkup(React.createElement(componentModule.exports.default, props));
  assert.equal((markup.match(/<option /g) || []).length, 6);
  assert.match(markup, /Objectif marketing-seo/);
  stateOverride = "Conversation";
  try {
    const workspace = componentModule.exports.default(props);
    const tree = workspace.type(workspace.props);
    const strip = tree.props.children[1];
    const select = strip.props.children[2].props.children[1];
    select.props.onChange({ target: { value: "sales-analytics" } });
    assert.equal(selected, "sales-analytics");
  } finally { stateOverride = undefined; }
});

test("settings category shows unavailable controls without enabling changes", () => {
  stateOverride = "Sécurité";
  try {
    const markup = renderToStaticMarkup(React.createElement(componentModule.exports.default, {
      page: "settings", agentId: "marketing-seo", onAgent() {}, onNavigate() {},
    }));
    assert.match(markup, /Validation humaine/);
    assert.match(markup, /CONFIGURATION NON CONNECTÉE/);
    assert.match(markup, /<button[^>]*disabled[^>]*>Configurer<\/button>/);
  } finally { stateOverride = undefined; }
});

test("analytics identifies the example chart as decorative", () => {
  const markup = renderToStaticMarkup(React.createElement(componentModule.exports.default, {
    page: "analytics", agentId: "marketing-seo", onAgent() {}, onNavigate() {},
  }));
  assert.match(markup, /COURBE DÉCORATIVE · EXEMPLE FICTIF SANS VALEURS/);
  assert.match(markup, /Aucune donnée historique n’est connectée/);
});

test("shared segmented controls expose selection and call their navigation handler", () => {
  let selected = "";
  const element = componentModule.exports.Segmented({
    label: "Ressources", options: ["Conversation", "Documents"], value: "Conversation",
    onChange: (value) => { selected = value; },
  });
  const [conversation, documents] = element.props.children;
  assert.equal(conversation.props["aria-pressed"], true);
  assert.equal(documents.props["aria-pressed"], false);
  documents.props.onClick();
  assert.equal(selected, "Documents");
});
