/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
let stateValues = [];
let stateIndex = 0;

const filename = path.join(__dirname, "Demo.jsx");
const source = fs.readFileSync(filename, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const loader = Module._load;
Module._load = function (request, parent, isMain) {
  if (parent?.filename === filename && request === "react") return {
    ...React,
    useState(initial) {
      const index = stateIndex++;
      if (!(index in stateValues)) stateValues[index] = initial;
      return [stateValues[index], (value) => { stateValues[index] = typeof value === "function" ? value(stateValues[index]) : value; }];
    },
  };
  if (parent?.filename === filename && request.endsWith(".webp")) return { default: {} };
  if (parent?.filename === filename && request === "./preview-identities") return { previewPresentation: { jarvis: { portrait: "/agents/Jarvis.jpg" } } };
  if (parent?.filename === filename && request === "./PreviewSpaces") return { default: () => null };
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

test("the rendered plan has seven rooms and the validated openings", () => {
  const markup = renderToStaticMarkup(React.createElement(componentModule.exports.FloorPlan, { selected: "missions" }));
  assert.match(markup, /viewBox="0 0 36 30"/);
  assert.equal((markup.match(/<rect /g) || []).length, 7);
  assert.equal((markup.match(/<line /g) || []).length, 7);
  assert.match(markup, /x="24" y="20" width="12" height="10" fill="#625075"/);
  assert.match(markup, /x1="12" x2="12" y1="4" y2="6"/);
  assert.match(markup, /x1="24" x2="24" y1="24" y2="26"/);
  assert.match(markup, /x1="16" x2="20" y1="30" y2="30"/);
});

test("overview keeps architectural artwork decorative without loading the interactive 3D scene", () => {
  assert.doesNotMatch(source, /SpatialPreview|demo-hotspot/);
  stateValues = [];
  stateIndex = 0;
  const tree = componentModule.exports.default();
  const center = tree.props.children[1].props.children[0];
  const modes = center.props.children[0].props.children[1].props.children.map((button) => button.props.children);
  assert.deepEqual(modes, ["Illustration", "Plan", "Accès rapides"]);
});

test("navigation remains available when switching to Mission Control and back", () => {
  stateValues = [];
  stateIndex = 0;
  const first = componentModule.exports.default();
  const navigation = first.props.children[0].props.children[1];
  assert.equal(navigation.props.children.length, 7);
  navigation.props.children.find((item) => item.key === "missions").props.onClick();
  stateIndex = 0;
  const missionView = componentModule.exports.default();
  const missionNavigation = missionView.props.children[0].props.children[1];
  assert.equal(missionNavigation.props.children.find((item) => item.key === "missions").props["aria-current"], "page");
  missionNavigation.props.children.find((item) => item.key === "hall").props.onClick();
  stateIndex = 0;
  const restored = componentModule.exports.default();
  assert.equal(restored.props.children[0].props.children[1].props.children.find((item) => item.key === "hall").props["aria-current"], "page");
});
