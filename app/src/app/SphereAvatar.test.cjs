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
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    });
    module._compile(result.outputText, filename);
  };
}
Module._extensions[".css"] = (module) => {
  module.exports = new Proxy({}, { get: (_, property) => property === "__esModule" ? false : property });
};

const SphereAvatar = require("./SphereAvatar.tsx").default;
const { agentVisualConfig } = require("../lib/agent-visual-config.ts");
const entries = Object.entries(agentVisualConfig);
const render = (agentId, props = {}) => renderToStaticMarkup(
  React.createElement(SphereAvatar, { agentId, ...props }),
);

test("la configuration contient Jarvis et exactement les neuf agents, chacun avec une couleur unique", () => {
  assert.deepEqual(entries.map(([, agent]) => agent.name), [
    "Jarvis", "Alex", "Lina", "Marcus", "Elena", "Yanis", "Darius", "Nisha", "Kaito", "Naomi",
  ]);
  assert.equal(new Set(entries.map(([, agent]) => agent.color.toLowerCase())).size, 10);
});

test("chaque sphère porte le symbole Ø et identifie son agent", () => {
  for (const [id, agent] of entries) {
    const html = render(id, { label: true });
    assert.match(html, /<svg\b[^>]*>.*<title>Ø<\/title>.*<circle\b.*<path\b/);
    const role = agent.role.replaceAll("&", "&amp;");
    assert.ok(html.includes(`aria-label="${agent.name}, ${role}`));
  }
});

test("les sphères claires utilisent la variante de symbole contrastée", () => {
  for (const id of ["jarvis", "kaito"]) {
    assert.match(render(id), /class="sphere [^"]*\blight\b/);
  }
  assert.doesNotMatch(render("marketing-seo"), /class="sphere [^"]*\blight\b/);
});

test("Jarvis est plus grand que les autres agents à chaque taille", () => {
  for (const size of ["xs", "sm", "md", "lg", "xl"]) {
    const diameter = (id) => Number(render(id, { size }).match(/--sphere-diameter:([\d.]+)px/)[1]);
    const jarvis = diameter("jarvis");
    for (const [id] of entries) {
      if (id !== "jarvis") assert.ok(jarvis > diameter(id), `${id}, ${size}`);
    }
  }
});

test("seule la grande sphère Jarvis utilise le rendu héro", () => {
  assert.match(render("jarvis", { size: "hero", glow: true }), /\bjarvisHero\b/);
  assert.doesNotMatch(render("jarvis", { size: "xl", glow: true }), /\bjarvisHero\b/);
  assert.doesNotMatch(render("marketing-seo", { size: "hero", glow: true }), /\bjarvisHero\b/);
});

test("les quatre agents Life Support sont marqués bientôt disponibles", () => {
  const unavailable = entries.filter(([, agent]) => !agent.available);
  assert.deepEqual(unavailable.map(([, agent]) => agent.name), ["Darius", "Nisha", "Kaito", "Naomi"]);
  for (const [id] of unavailable) {
    assert.match(render(id, { label: true }), /Bientôt disponible/);
    assert.match(render(id), /aria-label="[^"]*bientôt disponible"/);
  }
  assert.doesNotMatch(render("jarvis", { label: true }), /Bientôt disponible/);
});
