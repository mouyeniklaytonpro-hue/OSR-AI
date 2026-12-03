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

test("l’aperçu présente les neuf agents fictifs par division et sélectionne Darius", () => {
  const html = renderToStaticMarkup(React.createElement(Agents));
  assert.deepEqual(previewAgents.agents.map((agent) => agent.name), ["Alex", "Lina", "Marcus", "Elena", "Yanis", "Darius", "Nisha", "Kaito", "Naomi"]);
  for (const agent of previewAgents.agents) {
    assert.match(html, new RegExp(`Sélectionner ${agent.name}`));
  }
  assert.equal(previewAgents.agents.filter((agent) => agent.division === "WORK SUPPORT").length, 5);
  assert.equal(previewAgents.agents.filter((agent) => agent.division === "LIFE SUPPORT").length, 4);
  assert.match(html, /9 agents en ligne<\/span>/);
  assert.match(html, /Détail fictif de Darius/);
  assert.match(html, /Écrire un message à Darius/);
  assert.equal((html.match(/role="tab"/g) || []).length, 4);
});

test("les actions et la saisie restent inertes dans l’aperçu", () => {
  const html = renderToStaticMarkup(React.createElement(Agents));
  for (const className of ["agents-button", "agents-button agents-button--gold", "agents-manage-division", "agents-card-arrow", "agents-quick-action", "agents-send"]) {
    const buttons = [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)].map((match) => match[0])
      .filter((button) => button.includes(`class="${className}"`));
    assert.ok(buttons.length > 0, className);
    for (const button of buttons) {
      assert.match(button, /aria-disabled="true"/, className);
      assert.match(button, /title="Désactivé en aperçu"/, className);
    }
  }
  const input = html.match(/<input\b[^>]*>/)?.[0];
  assert.ok(input);
  assert.match(input, /aria-disabled="true"/);
  assert.match(input, /readOnly=""/);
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
  const originalUseRef = React.useRef;
  const originalUseEffect = React.useEffect;
  const originalWindow = global.window;
  const state = [];
  let index = 0;
  React.useState = (initial) => {
    const position = index++;
    if (state[position] === undefined) state[position] = initial;
    return [state[position], (value) => { state[position] = value; }];
  };
  React.useRef = (initial) => ({ current: initial });
  React.useEffect = () => {};
  global.window = { matchMedia: () => ({ matches: false }) };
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
    assert.equal(elements(tree, (item) => item.props.className?.includes("agents-grid--work is-list")).length, 1);
    assert.equal(elements(tree, (item) => item.props.className === "agents-empty").length, 1);
    elements(tree, (item) => item.type === "button" && item.props.children === "Life Support (4)")[0].props.onClick();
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
    React.useRef = originalUseRef;
    React.useEffect = originalUseEffect;
    if (originalWindow === undefined) delete global.window;
    else global.window = originalWindow;
  }
});
