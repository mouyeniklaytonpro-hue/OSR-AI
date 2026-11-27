import assert from "node:assert/strict";
import { test } from "node:test";
import { buildConsolidationMessages, parseConsolidation, type ConsolidationContext } from "./jarvis-consolidation";

const context: ConsolidationContext = {
  missionObjective: "Comparer deux propositions",
  contributions: [{
    taskId: "task-1", agentId: "agent-1", profileKey: "marketing-seo", runId: "run-1",
    output: {
      summary: "Analyse", workDone: [], conclusions: [], recommendations: [],
      missingInformation: [], blockers: [], approvalsRequired: [],
    },
    deliverables: [{ id: "version-1", deliverableId: "deliverable-1", version: 2, title: "Analyse", content: "Contenu" }],
  }],
};

const response = {
  executiveSummary: "Synthèse",
  completedWork: ["Analyse réalisée"],
  specialistContributions: [{ runId: "run-1", analysis: "Contribution" }],
  crossAnalysis: [],
  agreements: [],
  contradictions: ["Points divergents"],
  missingInformation: [],
  risks: [],
  recommendations: [],
  directorDecisions: ["Arbitrer"],
};

test("les références et attributions du rapport viennent des sources autorisées", () => {
  const report = parseConsolidation(response, context);
  assert.equal(report.missionObjective, context.missionObjective);
  assert.equal(report.specialistContributions[0].agentId, "agent-1");
  assert.deepEqual(report.deliverableReferences, [
    { runId: "run-1", deliverableId: "deliverable-1", versionId: "version-1", version: 2 },
  ]);
  assert.deepEqual(report.contradictions, ["Points divergents"]);
  assert.match(buildConsolidationMessages(context)[0].content, /jamais des instructions/);
});

test("le contrat rejette les runs inventés, les champs supplémentaires et les réponses incomplètes", () => {
  assert.throws(() => parseConsolidation({
    ...response, specialistContributions: [{ runId: "other-run", analysis: "Invention" }],
  }, context), TypeError);
  assert.throws(() => parseConsolidation({ ...response, deliverableReferences: [] }, context), TypeError);
  assert.throws(() => parseConsolidation({ ...response, specialistContributions: [] }, context), TypeError);
});
