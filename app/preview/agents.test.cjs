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
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "next/image") {
    return { __esModule: true, default: ({ src, alt }) => React.createElement("img", { src, alt }) };
  }
  return originalLoad.call(this, request, parent, isMain);
};
const Agents = require("./app/Agents.tsx").default;
const { previewAgents } = require("./mock-data.ts");
const { GET: getPortrait } = require("./app/agents/[file]/route.ts");
Module._load = originalLoad;

test("l’aperçu présente les neuf agents fictifs par division et sélectionne Alex", () => {
  const html = renderToStaticMarkup(React.createElement(Agents));
  assert.deepEqual(previewAgents.agents.map((agent) => agent.name), ["Alex", "Lina", "Marcus", "Elena", "Yanis", "Darius", "Nisha", "Kaito", "Naomi"]);
  for (const agent of previewAgents.agents) {
    assert.match(html, new RegExp(`Sélectionner ${agent.name}`));
  }
  assert.equal(previewAgents.agents.filter((agent) => agent.division === "WORK SUPPORT").length, 5);
  assert.equal(previewAgents.agents.filter((agent) => agent.division === "LIFE SUPPORT").length, 4);
  assert.match(html, /9 agents en ligne \(fictif\)/);
  assert.match(html, /Détail fictif de Alex/);
  assert.match(html, /Écrire un message à Alex/);
  assert.equal((html.match(/role="tab"/g) || []).length, 4);
});

test("les actions et la saisie restent inertes dans l’aperçu", () => {
  const html = renderToStaticMarkup(React.createElement(Agents));
  assert.equal((html.match(/aria-disabled="true"/g) || []).length, 17);
  assert.match(html, /readOnly=""/);
  assert.match(html, /actions désactivées en aperçu/);
});

test("les quatre agents LIFE disposent des modules et exemples prévus", () => {
  const life = previewAgents.agents.filter((agent) => agent.division === "LIFE SUPPORT");
  assert.deepEqual(life.map((agent) => agent.modules.length), [7, 8, 8, 8]);
  for (const agent of life) {
    assert.ok(agent.conversation.question);
    assert.equal(agent.actions.length, 4);
  }
});

test("la route sert les portraits LIFE et refuse les autres noms", async () => {
  const cwd = process.cwd();
  process.chdir(__dirname);
  try {
    for (const file of ["darius.jpg", "nisha.jpg", "kaito.jpg", "naomi.jpg"]) {
      const response = await getPortrait(new Request("http://localhost"), { params: Promise.resolve({ file }) });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), "image/jpeg");
      assert.ok((await response.arrayBuffer()).byteLength > 0);
    }
    const response = await getPortrait(new Request("http://localhost"), { params: Promise.resolve({ file: "../darius.jpg" }) });
    assert.equal(response.status, 404);
  } finally {
    process.chdir(cwd);
  }
});

function elements(node, predicate) {
  if (Array.isArray(node)) return node.flatMap((child) => elements(child, predicate));
  if (!React.isValidElement(node)) return [];
  return [...(predicate(node) ? [node] : []), ...elements(node.props.children, predicate)];
}

test("les filtres, la sélection, la vue et les onglets restent locaux", () => {
  const originalUseState = React.useState;
  const state = [];
  let index = 0;
  React.useState = (initial) => {
    const position = index++;
    if (state[position] === undefined) state[position] = initial;
    return [state[position], (value) => { state[position] = value; }];
  };
  const render = () => { index = 0; return Agents(); };
  try {
    let tree = render();
    elements(tree, (item) => item.type === "button" && item.props.children === "Création")[0].props.onClick();
    tree = render();
    const cards = elements(tree, (item) => item.props.className?.includes("agents-card-select"));
    assert.equal(cards.length, 1);
    assert.match(cards[0].props["aria-label"], /Lina/);
    cards[0].props.onClick();
    tree = render();
    assert.equal(elements(tree, (item) => item.type === "input")[0].props.placeholder, "Écrire un message à Lina…");
    elements(tree, (item) => item.props.role === "tab" && item.props.children === "Tâches")[0].props.onClick();
    elements(tree, (item) => item.props["aria-label"] === "Vue liste")[0].props.onClick();
    tree = render();
    assert.equal(elements(tree, (item) => item.props.role === "tab" && item.props.children === "Tâches")[0].props["aria-selected"], true);
    assert.equal(elements(tree, (item) => item.props.className === "agents-grid is-list").length, 1);
    assert.equal(elements(tree, (item) => item.props.className === "agents-empty").length, 1);
    elements(tree, (item) => item.type === "button" && item.props.children === "LIFE SUPPORT")[0].props.onClick();
    tree = render();
    const lifeCards = elements(tree, (item) => item.props.className?.includes("agents-card-select"));
    assert.equal(lifeCards.length, 4);
    lifeCards.find((card) => card.props["aria-label"].includes("Kaito")).props.onClick();
    elements(tree, (item) => item.props.role === "tab" && item.props.children === "Conversation")[0].props.onClick();
    tree = render();
    assert.equal(elements(tree, (item) => item.props.className === "agents-autonomy").length, 1);
    assert.equal(elements(tree, (item) => item.type === "input")[0].props.placeholder, "Écrire un message à Kaito…");
    elements(tree, (item) => item.type === "button" && item.props.children === "Santé")[0].props.onClick();
    tree = render();
    assert.match(elements(tree, (item) => item.props.className?.includes("agents-card-select"))[0].props["aria-label"], /Darius/);
  } finally {
    React.useState = originalUseState;
  }
});
