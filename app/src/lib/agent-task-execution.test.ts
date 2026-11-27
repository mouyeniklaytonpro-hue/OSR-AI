import assert from "node:assert/strict";
import test from "node:test";
import { AGENT_IDS, AGENT_PROFILES } from "./agents";
import {
  buildAgentTaskMessages,
  parseAgentTaskOutput,
  type AgentTaskContext,
  type AgentTaskOutput,
} from "./agent-task-execution";
import {
  OPENAI_MODEL,
  OpenAIServiceError,
  isRetryableAgentTaskError,
  runSpecializedAgentTask,
} from "./openai-business-brain";

const taskContext: AgentTaskContext = {
  missionObjective: "Préparer une analyse de lancement.",
  taskDescription: "Établir les principaux risques et livrables de la tâche.",
  expectedResult: "Une analyse textuelle concise et des recommandations.",
  constraints: ["Aucun service externe n'est connecté."],
  dependencies: [
    {
      taskDescription: "Préparer les données déjà autorisées.",
      summary: "Le brief contient deux objectifs.",
      conclusions: ["La campagne doit rester consultative."],
      deliverables: [{ title: "Brief", content: "Deux objectifs de communication." }],
    },
  ],
};

const validOutput: AgentTaskOutput = {
  summary: "Analyse terminée à partir des informations fournies.",
  workDone: ["Les exigences ont été organisées."],
  conclusions: ["Aucune action externe n'a été effectuée."],
  recommendations: ["Faire valider le calendrier par la direction."],
  deliverables: [{ title: "Analyse de la tâche", content: "Proposition textuelle à valider." }],
  missingInformation: [],
  blockers: [],
  approvalsRequired: ["Validation humaine avant publication."],
};

test("les erreurs temporaires OpenAI sont distinguées des erreurs définitives", () => {
  assert.equal(isRetryableAgentTaskError(new OpenAIServiceError("rate limited", 503, true)), true);
  assert.equal(isRetryableAgentTaskError(new OpenAIServiceError("invalid request", 502)), false);
  assert.equal(isRetryableAgentTaskError(new TypeError("invalid task context")), false);
  const timeout = new Error("request timed out");
  timeout.name = "TimeoutError";
  assert.equal(isRetryableAgentTaskError(timeout), true);
  assert.equal(isRetryableAgentTaskError(new Error("unexpected")), false);
});

async function withMockedOpenAI(
  response: () => Response | Promise<Response>,
  run: (calls: Array<Record<string, unknown>>) => Promise<void>,
): Promise<void> {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousFetch = globalThis.fetch;
  const calls: Array<Record<string, unknown>> = [];
  process.env.OPENAI_API_KEY = "test-only-key";
  globalThis.fetch = async (_input, init) => {
    calls.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return response();
  };
  try {
    await run(calls);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  }
}

test("les six profils gardent leur identité et leurs instructions dans les tâches dédiées", async () => {
  assert.deepEqual(Object.keys(AGENT_PROFILES), AGENT_IDS);
  for (const agentId of AGENT_IDS) {
    const messages = buildAgentTaskMessages(agentId, taskContext);
    assert.ok(messages[0].content.includes(`Identifiant canonique: ${agentId}.`));
    assert.ok(
      messages[0].content.includes(`Identité: ${AGENT_PROFILES[agentId].firstName} (${AGENT_PROFILES[agentId].name}).`),
    );
    assert.ok(messages[0].content.includes(`Rôle: ${AGENT_PROFILES[agentId].role}.`));
    assert.ok(
      messages[0].content.includes(AGENT_PROFILES[agentId].systemInstructions.join("; ")),
    );
    for (const otherAgentId of AGENT_IDS.filter((id) => id !== agentId)) {
      assert.ok(
        !messages[0].content.includes(AGENT_PROFILES[otherAgentId].systemInstructions.join("; ")),
      );
    }
    assert.match(messages[0].content, /Aucune permission d'accès aux données/);
    assert.match(messages[0].content, /ne peux ni consulter la base/);
    assert.ok(messages[0].content.includes("déléguer directement à un autre spécialiste"));
    assert.equal(messages[1].content.includes("Example Company"), false);
    assert.equal(messages[1].content.includes("conversation"), false);
    assert.ok(messages[1].content.includes("Deux objectifs de communication."));
  }
});

test("valide le contrat structuré et exige un livrable textuel", () => {
  assert.deepEqual(parseAgentTaskOutput(validOutput), validOutput);
  assert.throws(
    () => parseAgentTaskOutput({ ...validOutput, inventedField: "not allowed" }),
    TypeError,
  );
  assert.throws(
    () => parseAgentTaskOutput({ ...validOutput, deliverables: [] }),
    TypeError,
  );
  assert.throws(
    () => parseAgentTaskOutput({
      ...validOutput,
      deliverables: [{ title: "Texte", content: "x".repeat(20001) }],
    }),
    TypeError,
  );
});

test("l’appel OpenAI est explicitement simulé dans ce test d’intégration", async () => {
  await withMockedOpenAI(
    () => Response.json({
      choices: [{ message: { content: JSON.stringify(validOutput) } }],
    }),
    async (calls) => {
      const result = await runSpecializedAgentTask("marketing-seo", taskContext);
      assert.deepEqual(result, validOutput);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].model, OPENAI_MODEL);
      const messages = calls[0].messages as Array<{ role: string; content: string }>;
      assert.ok(messages[0].content.includes("Identifiant canonique: marketing-seo."));
      assert.ok(messages[0].content.includes("Instructions métier spécialisées:"));
      assert.ok(messages[1].content.includes("Établir les principaux risques"));
      assert.equal(calls[0].response_format && typeof calls[0].response_format, "object");
    },
  );
});

test("chacun des six agents reçoit son identifiant canonique lors de l’appel simulé", async () => {
  await withMockedOpenAI(
    () => Response.json({
      choices: [{ message: { content: JSON.stringify(validOutput) } }],
    }),
    async (calls) => {
      for (const agentId of AGENT_IDS) {
        await runSpecializedAgentTask(agentId, taskContext);
      }
      assert.equal(calls.length, AGENT_IDS.length);
      for (const [index, agentId] of AGENT_IDS.entries()) {
        const messages = calls[index].messages as Array<{ role: string; content: string }>;
        assert.ok(messages[0].content.includes(`Identifiant canonique: ${agentId}.`));
        assert.ok(
          messages[0].content.includes(AGENT_PROFILES[agentId].systemInstructions.join("; ")),
        );
      }
    },
  );
});

test("les erreurs OpenAI et les sorties invalides sont explicites", async () => {
  await withMockedOpenAI(
    () => Response.json({ error: "test failure" }, { status: 429 }),
    async () => {
      await assert.rejects(
        runSpecializedAgentTask("content-creative", taskContext),
        (error: unknown) =>
          error instanceof OpenAIServiceError && error.status === 503,
      );
    },
  );
  await withMockedOpenAI(
    () => Response.json({ choices: [{ message: { content: "{}" } }] }),
    async () => {
      await assert.rejects(
        runSpecializedAgentTask("training-executive", taskContext),
        (error: unknown) =>
          error instanceof OpenAIServiceError && error.status === 502,
      );
    },
  );
});
