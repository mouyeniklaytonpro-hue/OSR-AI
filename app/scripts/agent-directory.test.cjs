/* eslint-disable @typescript-eslint/no-require-imports */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const root = path.resolve(__dirname, "..");
const load = Module._load;
let overview;

for (const extension of [".ts", ".tsx"]) {
  Module._extensions[extension] = (module, filename) => {
    const source = fs.readFileSync(filename, "utf8");
    const result = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    });
    module._compile(result.outputText, filename);
  };
}

Module._load = function (request, parent, isMain) {
  if (request === "next/image") {
    return { __esModule: true, default: ({ src, alt }) => React.createElement("img", { src, alt }) };
  }
  if (request === "./useMissionOverview") {
    return { useMissionOverview: () => overview };
  }
  if (request === "./ChatMarkdown") {
    return { __esModule: true, default: ({ content }) => React.createElement("p", null, content) };
  }
  if (request.startsWith("@/")) request = path.join(root, "src", request.slice(2));
  return load.call(this, request, parent, isMain);
};

const {
  default: AgentDirectory,
  getAgentIdsForFilter,
} = require("../src/app/AgentDirectory.tsx");
const agentIds = [
  "marketing-seo",
  "content-creative",
  "business-strategist",
  "sales-analytics",
  "training-executive",
  "jarvis",
];
const workspacePresentation = Object.fromEntries(
  agentIds.map((agentId) => [agentId, { greeting: "", suggestions: ["Préparer une analyse"] }]),
);

function setOverview() {
  const mission = {
    id: "mission-1",
    workspaceId: "workspace-1",
    request: "Demande réelle",
    objective: "Objectif réel",
    lifecycle: "in_progress",
    priority: "normal",
    createdAt: "2026-01-10T12:00:00.000Z",
    dueAt: null,
  };
  overview = {
    missions: [mission],
    snapshots: [{
      mission,
      supervision: {
        tasks: [
          { id: "task-1", description: "Tâche réussie", status: "succeeded", agent: { profileKey: "marketing-seo", name: "Alex" } },
          { id: "task-2", description: "Tâche échouée", status: "failed", agent: { profileKey: "content-creative", name: "Lina" } },
          { id: "task-3", description: "Tâche bloquée", status: "blocked", agent: { profileKey: "business-strategist", name: "Marcus" } },
        ],
      },
    }],
    loading: false,
    detailLoading: false,
    error: "",
    detailError: "",
    observedAt: Date.now(),
  };
}

function render(props = {}) {
  return renderToStaticMarkup(React.createElement(AgentDirectory, {
    workspaces: [{ id: "workspace-1", name: "Espace réel" }],
    preview: false,
    onOpenWorkspace() {},
    onOpenMissions() {},
    messagesByAgent: {},
    draftsByAgent: {},
    workspacePresentation,
    isSending: false,
    onDraftChange() {},
    ...props,
  }));
}

test("filters retain only the official agents in their real specialties", () => {
  assert.deepEqual(getAgentIdsForFilter("Tous les agents"), agentIds);
  assert.deepEqual(getAgentIdsForFilter("Marketing"), ["marketing-seo"]);
  assert.deepEqual(getAgentIdsForFilter("Création"), ["content-creative"]);
  assert.deepEqual(getAgentIdsForFilter("Stratégie"), ["business-strategist", "jarvis"]);
  assert.deepEqual(getAgentIdsForFilter("Ventes"), ["sales-analytics"]);
  assert.deepEqual(getAgentIdsForFilter("Formation"), ["training-executive"]);
});

test("renders the six official agents and uses accessible task outcomes for metrics", () => {
  setOverview();
  const markup = render();

  assert.equal((markup.match(/class="osr-directory-card osr-directory-/g) ?? []).length, 6);
  for (const name of ["Alex", "Lina", "Marcus", "Elena", "Yanis", "Jarvis"]) {
    assert.match(markup, new RegExp(name));
  }
  assert.doesNotMatch(markup, /Maya|Eva/);
  assert.match(markup, /Adjoint de direction \/ coordinateur central/);
  assert.match(markup, /<span>Tâches effectuées<\/span><strong>1<\/strong>/);
  assert.match(markup, /<span>Taux de réussite<\/span><strong>50 %<\/strong>/);
  assert.match(markup, /Aucun workflow ni état d’automatisation n’est enregistré/);
});

test("shows current session messages without inventing timestamps", () => {
  setOverview();
  const markup = render({
    messagesByAgent: {
      "marketing-seo": [
        { role: "user", content: "Question déjà saisie" },
        { role: "assistant", content: "Réponse déjà reçue", selectedAgents: ["marketing-seo"] },
      ],
    },
  });

  assert.match(markup, /Question déjà saisie/);
  assert.match(markup, /Réponse déjà reçue/);
  assert.match(markup, /Les horodatages ne sont pas disponibles/);
});

test("preview disables conversation inputs and quick actions", () => {
  setOverview();
  const markup = render({ preview: true });

  assert.match(markup, /Aucune conversation enregistrée\. La conversation est désactivée en prévisualisation\./);
  assert.match(markup, /<textarea[^>]*disabled/);
  assert.match(markup, /Préparer une analyse<\/button>/);
  assert.match(markup, /type="submit" disabled/);
  assert.match(markup, /<span>Tâches effectuées<\/span><strong>—<\/strong>/);
  assert.match(markup, /<span>Taux de réussite<\/span><strong>—<\/strong>/);
  assert.doesNotMatch(markup, /1 tâche\(s\) accessible\(s\)/);
});
