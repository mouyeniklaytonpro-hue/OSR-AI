/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const ts = require("typescript");

const filename = path.join(__dirname, "preview-identities.js");
const configured = {
  "marketing-seo": { firstName: "Alex", name: "Marketing et SEO", portrait: "/agents/alex.jpg" },
  "content-creative": { firstName: "Lina", name: "Contenu et création", portrait: "/agents/lina.jpg" },
  "business-strategist": { firstName: "Marcus", name: "Stratégie commerciale", portrait: "/agents/marcus.jpg" },
  "sales-analytics": { firstName: "Elena", name: "Ventes et analytique", portrait: "/agents/elena.jpg" },
  "training-executive": { firstName: "Yanis", name: "Formation et direction", portrait: "/agents/yanis.jpg" },
  jarvis: { firstName: "Jarvis", name: "Jarvis", portrait: "/agents/Jarvis.jpg" },
};
const profiles = Object.fromEntries(Object.keys(configured).map((id) => [id, { department: id }]));
const loader = Module._load;
Module._load = function (request, parent, isMain) {
  if (parent?.filename === filename && request.endsWith("/lib/agents")) return { AGENT_PROFILES: profiles };
  if (parent?.filename === filename && request.endsWith("/lib/agent-presentation")) return { agentPresentation: configured };
  return loader.call(this, request, parent, isMain);
};
const componentModule = new Module(filename, module);
componentModule.filename = filename;
componentModule.paths = Module._nodeModulePaths(__dirname);
try {
  componentModule._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, filename);
} finally {
  Module._load = loader;
}

test("preview identities match the requested names, specialties and official portraits", () => {
  const { previewPresentation, previewProfiles } = componentModule.exports;
  for (const [id, firstName, specialty, portrait] of [
    ["marketing-seo", "Alex", "Marketing et SEO", "/agents/alex.jpg"],
    ["content-creative", "Lina", "Contenu et création", "/agents/lina.jpg"],
    ["business-strategist", "Marcus", "Stratégie commerciale", "/agents/marcus.jpg"],
    ["sales-analytics", "Elena", "Ventes et analytique", "/agents/elena.jpg"],
    ["training-executive", "Yanis", "Formation et direction", "/agents/yanis.jpg"],
    ["jarvis", "Jarvis", "Adjoint de direction / coordination centrale", "/agents/Jarvis.jpg"],
  ]) {
    assert.equal(previewPresentation[id].firstName, firstName);
    assert.equal(previewPresentation[id].name, specialty);
    assert.equal(previewPresentation[id].portrait, portrait);
    assert.equal(previewProfiles[id], profiles[id]);
  }
  assert.equal(configured["content-creative"].firstName, "Lina");
  assert.equal(configured["sales-analytics"].firstName, "Elena");
});
