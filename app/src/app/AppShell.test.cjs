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
    const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    });
    module._compile(output.outputText, filename);
  };
}
Module._extensions[".css"] = (module) => {
  module.exports = new Proxy({}, { get: (_, property) => property === "__esModule" ? false : property });
};

let selected = "jarvis";
let unavailableNotice = "";
let keyHandler;
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "react" && parent?.filename.endsWith("/FloatingJarvis.tsx")) {
    return {
      ...React,
      useState: () => [unavailableNotice, (value) => { unavailableNotice = value; }],
      useEffect: (effect) => effect(),
    };
  }
  if (request === "./ChatMarkdown" && parent?.filename.endsWith("/FloatingJarvis.tsx")) {
    return { __esModule: true, default: ({ content }) => React.createElement("div", null, content) };
  }
  return originalLoad.call(this, request, parent, isMain);
};
const AppSidebar = require("./AppSidebar.tsx").default;
const AppHeader = require("./AppHeader.tsx").default;
const FloatingJarvis = require("./FloatingJarvis.tsx").default;
Module._load = originalLoad;

function elements(node, predicate) {
  if (Array.isArray(node)) return node.flatMap((child) => elements(child, predicate));
  if (!React.isValidElement(node)) return [];
  return [...(predicate(node) ? [node] : []), ...elements(node.props.children, predicate)];
}

test("la sidebar n’active que la vue correspondante et signale les vues à venir", () => {
  for (const [view, expected] of [
    ["Overview", "Accueil"], ["Workspace", "Workspace"], ["AI Agents", null],
    ["Missions", null], ["Settings", null], ["Departments", null], ["Analytics", null],
  ]) {
    const tree = AppSidebar({ active: view, menuOpen: false, onNavigate() {}, onOpenConversation() {}, onCloseMenu() {} });
    const buttons = elements(tree, (node) => node.type === "button");
    const current = buttons.filter((button) => button.props["aria-current"] === "page");
    assert.equal(current.length, expected ? 1 : 0, view);
    if (expected) assert.equal(current[0].props["aria-label"], expected);
    for (const label of ["Calendrier · Bientôt", "Rapports · Bientôt"]) {
      const button = buttons.find((item) => item.props["aria-label"] === label);
      assert.equal(button.props["aria-disabled"], true);
    }
  }
});

test("les projets restent annoncés comme indisponibles sans changer de vue", () => {
  const navigations = [];
  const tree = AppHeader({
    active: "Overview", onNavigate: (view) => navigations.push(view),
    tenants: [{ id: "demo", name: "Entreprise", role: "member" }], activeTenantId: "demo",
    onChangeTenant() {}, onSignOut() {}, userName: "Visiteur", userInitials: "V",
    formatRole: (role) => role, preview: false, notificationsOpen: false, onToggleNotifications() {},
    menuOpen: false, onToggleMenu() {}, agentCount: 6, version: "0", legacyItems: [],
  });
  const project = elements(tree, (node) => node.type === "button" && node.props["aria-disabled"] === true)[0];
  assert.ok(project);
  project.props.onClick();
  assert.deepEqual(navigations, []);
  assert.match(renderToStaticMarkup(tree), /Projets<span|Projets<small/);
});

test("le panneau s’ouvre depuis la sidebar et se ferme par bouton ou Échap", () => {
  selected = "jarvis";
  let open = false;
  const props = {
    onOpen: () => { open = true; }, onClose: () => { open = false; },
    selected, onSelect: (value) => { selected = value; },
    messagesByAgent: {}, draftsByAgent: {}, onDraftChange() {}, onSend() {},
    isSending: false, error: "", preview: false,
  };
  const previousWindow = global.window;
  global.window = { addEventListener: (_, handler) => { keyHandler = handler; }, removeEventListener() {} };
  try {
    const sidebar = AppSidebar({ active: "Overview", menuOpen: false, onNavigate() {}, onOpenConversation: props.onOpen, onCloseMenu() {} });
    elements(sidebar, (node) => node.props["aria-label"] === "Conversations")[0].props.onClick();
    assert.equal(open, true);
    let panel = FloatingJarvis({ ...props, open });
    elements(panel, (node) => node.props["aria-label"] === "Fermer la conversation")[0].props.onClick();
    assert.equal(open, false);
    panel = FloatingJarvis({ ...props, open });
    elements(panel, (node) => node.props["aria-label"] === "Ouvrir la conversation Jarvis")[0].props.onClick();
    assert.equal(open, true);
    FloatingJarvis({ ...props, open });
    keyHandler({ key: "Escape" });
    assert.equal(open, false);
  } finally {
    global.window = previousWindow;
  }
});

test("les quatre agents indisponibles ne peuvent pas être sélectionnés", () => {
  selected = "jarvis";
  unavailableNotice = "";
  const previousWindow = global.window;
  global.window = { addEventListener() {}, removeEventListener() {} };
  try {
    const props = { open: true, onOpen() {}, onClose() {}, selected, onSelect: (value) => { selected = value; }, messagesByAgent: {}, draftsByAgent: {},
      onDraftChange() {}, onSend() {}, isSending: false, error: "", preview: false };
    const tree = FloatingJarvis(props);
    for (const name of ["Darius", "Nisha", "Kaito", "Naomi"]) {
      const button = elements(tree, (node) => node.props["aria-label"] === `${name} · Bientôt disponible`)[0];
      assert.equal(button.props["aria-disabled"], true);
      button.props.onClick();
      assert.equal(selected, "jarvis");
      assert.equal(unavailableNotice, `${name} · Bientôt disponible`);
      assert.match(renderToStaticMarkup(FloatingJarvis(props)), new RegExp(`role="status">${name} · Bientôt disponible`));
    }
    elements(tree, (node) => node.props["aria-label"] === "Alex")[0].props.onClick();
    assert.equal(selected, "marketing-seo");
  } finally {
    global.window = previousWindow;
  }
});

test("la conversation et le brouillon partagés restent accessibles après fermeture et changement d’agent", () => {
  selected = "jarvis";
  const previousWindow = global.window;
  global.window = { addEventListener() {}, removeEventListener() {} };
  try {
    const messages = { jarvis: [{ role: "user", content: "Demande conservée" }] };
    const drafts = { jarvis: "Brouillon conservé" };
    const props = { onOpen() {}, onClose() {}, onSelect: (value) => { selected = value; }, messagesByAgent: messages, draftsByAgent: drafts,
      onDraftChange() {}, onSend() {}, isSending: false, error: "", preview: false };
    const panel = FloatingJarvis({ ...props, selected, open: true });
    elements(panel, (node) => node.props["aria-label"] === "Alex")[0].props.onClick();
    FloatingJarvis({ ...props, selected, open: false });
    const alexPanel = FloatingJarvis({ ...props, selected, open: true });
    elements(alexPanel, (node) => node.props["aria-label"] === "Jarvis")[0].props.onClick();
    const restored = FloatingJarvis({ ...props, selected, open: true });
    const html = renderToStaticMarkup(restored);
    assert.match(html, /Demande conservée/);
    assert.match(html, /value="Brouillon conservé"/);
  } finally {
    global.window = previousWindow;
  }
});
