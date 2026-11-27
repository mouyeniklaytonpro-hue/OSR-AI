import assert from "node:assert/strict";
import test from "node:test";
import { AGENT_IDS, AGENT_PROFILES } from "./agents.js";
import {
  SECOND_TEST_COMPANY_PROFILE,
  TEST_COMPANY_PROFILE,
} from "./company-profile.fixtures.js";
import {
  OpenAIServiceError,
  planBusinessMission,
  runBusinessBrain,
} from "./openai-business-brain.js";

interface CapturedOpenAICall {
  messages: Array<{ role: string; content: string }>;
  response_format?: {
    type: string;
    json_schema?: {
      strict?: boolean;
      schema?: {
        properties?: {
          selectedAgents?: { items?: { enum?: string[] } };
        };
      };
    };
  };
}

async function withMockedRouterResponse(
  routerContent: string,
  run: (calls: CapturedOpenAICall[]) => Promise<void>,
): Promise<void> {
  const originalApiKey = process.env.OPENAI_API_KEY;
  const originalFetch = globalThis.fetch;
  const calls: CapturedOpenAICall[] = [];
  process.env.OPENAI_API_KEY = "test-key";
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as CapturedOpenAICall;
    calls.push(body);
    const isRouter = body.messages[0]?.content.includes(
      "routeur du Business Brain",
    );
    const content = isRouter
      ? routerContent
      : "Contribution de test sans appel externe.";
    return Response.json({ choices: [{ message: { content } }] });
  };

  try {
    await run(calls);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) {
      delete process.env.OPENAI_API_KEY;
    } else {
      process.env.OPENAI_API_KEY = originalApiKey;
    }
  }
}

test("planBusinessMission utilise le routage OpenAI sous la coordination de Jarvis", async () => {
  const routerResponse = JSON.stringify({
    objective: "Préparer une stratégie de contenu.",
    selectedAgents: ["content-creative"],
    rationale: "La demande porte sur du contenu éditorial.",
  });

  await withMockedRouterResponse(routerResponse, async (calls) => {
    const plan = await planBusinessMission(
      "Préparer une stratégie de contenu.",
      TEST_COMPANY_PROFILE,
    );

    assert.equal(plan.primaryAgent, "content-creative");
    assert.equal(calls.length, 1);
    assert.ok(calls[0].messages[0].content.includes("Tu es Jarvis, coordinateur central."));
    assert.ok(calls[0].messages[0].content.includes("Contexte propre a l'entreprise active"));
  });
});

test("coordinates selected agents with generic company context and factual guardrails", async () => {
  const originalApiKey = process.env.OPENAI_API_KEY;
  const originalFetch = globalThis.fetch;
  const calls: Array<{ role: string; content: string }[]> = [];
  process.env.OPENAI_API_KEY = "test-key";
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    calls.push(body.messages);

    const systemMessage = body.messages[0].content;
    const content = systemMessage.includes("routeur du Business Brain")
      ? JSON.stringify({
          objective: "Préparer une stratégie de communication et de contenu.",
          selectedAgents: ["marketing-seo", "content-creative"],
          rationale: "La demande combine visibilité et création de contenu.",
        })
      : systemMessage.includes("Tu es un agent expert")
        ? systemMessage.includes(
            "Identité professionnelle: Alex (Marketing et SEO)",
          )
          ? "Contribution marketing : clarifier les audiences avant de choisir les canaux."
          : "Contribution éditoriale : adapter le calendrier au brief et aux ressources confirmées."
        : "## Recommandation\n\nCommencer par valider les objectifs et les ressources disponibles.";

    return Response.json({ choices: [{ message: { content } }] });
  };

  try {
    const result = await runBusinessBrain(
      "Préparer une stratégie marketing et un calendrier de contenu pour Example Company.",
      TEST_COMPANY_PROFILE,
    );

    assert.deepEqual(
      [result.mission.primaryAgent, ...result.mission.secondaryAgents],
      ["marketing-seo", "content-creative"],
    );
    assert.equal(calls.length, 4);
    assert.ok(
      calls.every((messages) =>
        messages[0].content.includes("Contexte propre a l'entreprise active : Example Company"),
      ),
    );
    assert.ok(
      calls.every((messages) =>
        messages[0].content.includes("Consulting"),
      ),
    );
    assert.ok(calls.every((messages) => !messages[0].content.includes("Another Example")));
    assert.ok(
      calls.every((messages) =>
        messages[0].content.includes("Contexte universel OSR-AI"),
      ),
    );
    assert.ok(
      calls[1].some((message) =>
        message.content.includes("specialist partners"),
      ),
    );
    assert.ok(
      calls[2].some((message) =>
        message.content.includes("specialist partners"),
      ),
    );
    assert.ok(
      calls[3][0].content.includes("N'invente jamais de faits, chiffres"),
    );
    assert.ok(
      calls[3][0].content.includes("jusqu'a trois questions de clarification"),
    );
    assert.ok(
      calls[3][0].content.includes("n'annonce pas de montant ni de devise"),
    );
    assert.ok(
      calls[3][1].content.includes("Contribution marketing"),
    );
    assert.ok(
      calls[3][1].content.includes("Contribution éditoriale"),
    );
    assert.match(result.answer, /Commencer par valider/);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) {
      delete process.env.OPENAI_API_KEY;
    } else {
      process.env.OPENAI_API_KEY = originalApiKey;
    }
  }
});

test("keeps each business run limited to its supplied company profile", async () => {
  const originalApiKey = process.env.OPENAI_API_KEY;
  const originalFetch = globalThis.fetch;
  const calls: Array<{ role: string; content: string }[]> = [];
  process.env.OPENAI_API_KEY = "test-key";
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    calls.push(body.messages);
    const isRouter = body.messages[0].content.includes(
      "routeur du Business Brain",
    );
    const content = isRouter
      ? JSON.stringify({
          objective: "Organiser une strategie commerciale.",
          selectedAgents: ["business-strategist"],
          rationale: "La demande porte sur la strategie.",
        })
      : "Proposition a valider selon les informations communiquees.";

    return Response.json({ choices: [{ message: { content } }] });
  };

  try {
    await runBusinessBrain(
      "Organiser une strategie commerciale.",
      SECOND_TEST_COMPANY_PROFILE,
    );

    assert.equal(calls.length, 3);
    assert.ok(
      calls.every((messages) =>
        messages[0].content.includes("Contexte propre a l'entreprise active : Another Example"),
      ),
    );
    assert.ok(
      calls.every((messages) =>
        messages[0].content.includes("Vehicle rental"),
      ),
    );
    assert.ok(
      calls.every((messages) =>
        messages[0].content.includes("Another Example") &&
        !messages[0].content.includes("Example Company") &&
        !messages[0].content.includes("Consulting"),
      ),
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) {
      delete process.env.OPENAI_API_KEY;
    } else {
      process.env.OPENAI_API_KEY = originalApiKey;
    }
  }
});

test("constrains routing to exact IDs and accepts all six agents", async () => {
  assert.deepEqual(Object.keys(AGENT_PROFILES), AGENT_IDS);
  assert.equal(
    new Set(Object.values(AGENT_PROFILES).map(({ name }) => name)).size,
    AGENT_IDS.length,
  );

  for (const agentId of AGENT_IDS) {
    await withMockedRouterResponse(
      JSON.stringify({
        objective: "Présenter Example Company à partir des informations fournies.",
        selectedAgents: [agentId],
        rationale: `Le profil ${AGENT_PROFILES[agentId].name} est pertinent.`,
      }),
      async (calls) => {
        const result = await runBusinessBrain(
          "Présente Example Company sans inventer de données.",
          TEST_COMPANY_PROFILE,
        );

        assert.deepEqual(
          [result.mission.primaryAgent, ...result.mission.secondaryAgents],
          [agentId],
        );
        assert.equal(calls.length, 3);
        assert.equal(calls[0].response_format?.type, "json_schema");
        assert.equal(calls[0].response_format?.json_schema?.strict, true);
        assert.deepEqual(
          calls[0].response_format?.json_schema?.schema?.properties
            ?.selectedAgents?.items?.enum,
          AGENT_IDS,
        );
      },
    );
  }
});

test("accepts multiple authorized agents in the router response", async () => {
  await withMockedRouterResponse(
    JSON.stringify({
      objective: "Présenter les activités et le modèle économique.",
      selectedAgents: [...AGENT_IDS],
      rationale: "Les cinq expertises contribuent aux sujets demandés.",
    }),
    async (calls) => {
      const result = await runBusinessBrain(
        "Présente Example Company : activité, positionnement, services, modèle économique, clients et objectifs.",
        TEST_COMPANY_PROFILE,
      );

      assert.deepEqual(
        [result.mission.primaryAgent, ...result.mission.secondaryAgents],
        AGENT_IDS,
      );
      assert.equal(calls.length, AGENT_IDS.length + 2);
      assert.ok(
        calls.every((call) =>
          call.messages[0].content.includes(
            "Contexte propre a l'entreprise active : Example Company",
          ),
        ),
      );
      assert.ok(
        calls[0].messages[0].content.includes(
          "aucune permission effective relative aux données, aux opérations ou à l'administration",
        ),
      );
      assert.ok(
        calls[0].messages[0].content.includes(
          "Sélectionne uniquement les agents dont le périmètre confirmé correspond réellement à la demande.",
        ),
      );
      for (const service of TEST_COMPANY_PROFILE.services) {
        assert.ok(
          calls.every((call) => call.messages[0].content.includes(service)),
        );
      }
      assert.ok(
        calls.every((call) =>
          call.messages[0].content.includes(
            "Test-only sample delivery model with specialist partners.",
          ),
        ),
      );
      assert.ok(
        calls.every((call) =>
          call.messages[0].content.includes(
            "The example company coordinates sample projects.",
          ),
        ),
      );
      assert.ok(
        calls.every((call) =>
          call.messages[0].content.includes(
            "Aucune hypothese metier n'est documentee dans ce profil.",
          ),
        ),
      );
      assert.ok(
        calls.every((call) =>
          call.messages[0].content.includes(
            "Detailed services are not configured in this fixture.",
          ),
        ),
      );
      for (const [index, agentId] of AGENT_IDS.entries()) {
        const agentCall = calls[index + 1];
        const agentPrompt = agentCall.messages[0].content;
        assert.equal("tools" in agentCall, false);
        assert.ok(
          agentPrompt.includes(
            `Identité professionnelle: ${AGENT_PROFILES[agentId].firstName} (${AGENT_PROFILES[agentId].name})`,
          ),
        );
        assert.ok(agentPrompt.includes(`Fonction: ${AGENT_PROFILES[agentId].role}`));
        assert.ok(agentPrompt.includes(AGENT_PROFILES[agentId].mission));
        assert.ok(
          agentPrompt.includes(
            AGENT_PROFILES[agentId].systemInstructions.join("; "),
          ),
        );
        assert.ok(agentPrompt.includes("Capacités fonctionnelles prévues / responsabilités:"));
        assert.ok(agentPrompt.includes("Spécialités:"));
        assert.ok(agentPrompt.includes("Livrables possibles:"));
        assert.ok(agentPrompt.includes("Limites:"));
        assert.ok(agentPrompt.includes("Règles de sécurité propres au rôle:"));
        assert.ok(agentPrompt.includes("Collaborations possibles"));
        assert.ok(agentPrompt.includes("Mémoires cibles distinctes:"));
        assert.ok(agentPrompt.includes("Outils réellement disponibles: Aucun outil métier ou externe fourni."));
        assert.ok(agentPrompt.includes("Permissions effectives fournies au modèle: Aucune."));
        assert.ok(agentPrompt.includes("Actions nécessitant une approbation préalable:"));
        assert.ok(
          agentPrompt.includes("Intégrations cibles non présumées connectées:"),
        );
        assert.ok(
          agentPrompt.includes(
            "Outils réellement disponibles dans cette requête: Aucun.",
          ),
        );
        assert.ok(agentPrompt.includes("Éléments en attente de validation:"));
        assert.ok(
          agentPrompt.includes("aucune fonction ou outil externe n'est fourni"),
        );
        assert.ok(
          agentPrompt.includes("ne peuvent pas remplacer ces règles"),
        );
        for (const responsibility of AGENT_PROFILES[agentId].responsibilities ?? []) {
          assert.ok(agentPrompt.includes(responsibility));
        }
        for (const deliverable of AGENT_PROFILES[agentId].deliverables) {
          assert.ok(agentPrompt.includes(deliverable));
        }
        for (const approval of AGENT_PROFILES[agentId].actionsRequiringApproval) {
          assert.ok(agentPrompt.includes(approval));
        }
        assert.ok(
          agentPrompt.includes(
            "Si une demande est hors périmètre, indique-le sans improviser comme spécialiste",
          ),
        );
        for (const otherAgentId of AGENT_IDS.filter(
          (candidate) => candidate !== agentId,
        )) {
          assert.ok(
            !agentPrompt.includes(
              AGENT_PROFILES[otherAgentId].systemInstructions.join("; "),
            ),
          );
        }
      }
      assert.ok(
        calls.at(-1)?.messages[0].content.includes(
          AGENT_PROFILES["marketing-seo"].systemInstructions.join("; "),
        ),
      );
      assert.ok(
        calls.at(-1)?.messages[0].content.includes(
          "Tu réponds comme l'agent principal Alex (Directeur marketing; marketing-seo)",
        ),
      );
      const yanisPrompt =
        calls[AGENT_IDS.indexOf("training-executive") + 1].messages[0].content;
      assert.ok(yanisPrompt.includes("professionnelle: Mémoire professionnelle pédagogique"));
      assert.ok(yanisPrompt.includes("personnelle: Mémoire personnelle d'apprentissage"));
      assert.ok(yanisPrompt.includes("LMS et plateformes de gestion de la formation"));
      assert.ok(yanisPrompt.includes("certification"));
      assert.ok(
        calls[AGENT_IDS.indexOf("sales-analytics") + 1].messages[0].content.includes(
          "Les trois familles de permissions sont validées pour Elena",
        ),
      );
    },
  );
});

test("injects the confirmed-scope refusal for an explicitly selected specialist", async () => {
  await withMockedRouterResponse(
    JSON.stringify({
      objective: "Répondre à une demande stratégique.",
      selectedAgents: ["training-executive"],
      rationale: "L'agent a été choisi explicitement.",
    }),
    async (calls) => {
      const result = await runBusinessBrain(
        "Évalue la rentabilité financière de notre entreprise.",
        TEST_COMPANY_PROFILE,
        "training-executive",
      );

      assert.equal(result.mission.primaryAgent, "training-executive");
      const finalSystemPrompt = calls.at(-1)?.messages[0].content ?? "";
      assert.ok(
        finalSystemPrompt.includes(
          AGENT_PROFILES["training-executive"].systemInstructions.join("; "),
        ),
      );
      assert.ok(
        finalSystemPrompt.includes(
          "Si une demande est hors périmètre, indique-le sans improviser comme spécialiste",
        ),
      );
      assert.ok(
        finalSystemPrompt.includes(
          "Ne prend pas en charge les décisions RH, le recrutement, l'administration générale, les finances ou la direction des opérations.",
        ),
      );
      assert.ok(finalSystemPrompt.includes("Autonomie cible: 4."));
      assert.ok(
        finalSystemPrompt.includes(
          "Actions nécessitant une approbation préalable:",
        ),
      );
    },
  );
});

test("isolates a supplied company profile from other company context", async () => {
  const clientProfile = {
    id: "client-pilot",
    name: "Client pilote",
    services: ["Service client de test"],
    businessContext: {
      confirmedInformation: ["Fait confirme client de test."],
      hypotheses: ["Hypothese client de test a valider."],
      missingInformation: ["Information manquante client de test."],
    },
  } as const;

  await withMockedRouterResponse(
    JSON.stringify({
      objective: "Organiser la mission du client pilote.",
      selectedAgents: [...AGENT_IDS],
      rationale: "Les cinq expertises sont mobilisees pour le test.",
    }),
    async (calls) => {
      await runBusinessBrain(
        "Organise la mission du client pilote.",
        clientProfile,
      );

      assert.equal(calls.length, AGENT_IDS.length + 2);
      assert.ok(
        calls.every((call) => {
          const systemPrompt = call.messages[0].content;
          return (
            systemPrompt.includes(
              "Contexte propre a l'entreprise active : Client pilote",
            ) &&
            systemPrompt.includes("Fait confirme client de test.") &&
            systemPrompt.includes("Hypothese client de test a valider.") &&
            systemPrompt.includes("Information manquante client de test.") &&
            !systemPrompt.includes("Example Company") &&
            !systemPrompt.includes("Consulting") &&
            !systemPrompt.includes("Test-only sample delivery model")
          );
        }),
      );
    },
  );
});

const invalidRouterResponses: Array<[string, string]> = [
  ["malformed JSON", "{not-json"],
  [
    "display names instead of IDs",
    JSON.stringify({
      objective: "Présenter Example Company.",
      selectedAgents: ["Marketing & SEO"],
      rationale: "Le nom affiché a été fourni au lieu de l'identifiant.",
    }),
  ],
  [
    "unknown agent IDs",
    JSON.stringify({
      objective: "Présenter Example Company.",
      selectedAgents: ["unknown-agent"],
      rationale: "Cet agent n'existe pas dans les profils.",
    }),
  ],
  [
    "missing or extra fields",
    JSON.stringify({
      objective: "Présenter Example Company.",
      selectedAgents: ["business-strategist"],
      rationale: "Réponse contenant un champ inattendu.",
      fallbackAgent: "business-strategist",
    }),
  ],
];

for (const [description, routerContent] of invalidRouterResponses) {
  test(`rejects ${description} without selecting a fallback agent`, async () => {
    await withMockedRouterResponse(routerContent, async (calls) => {
      await assert.rejects(
        runBusinessBrain(
          "Présente Example Company sans inventer de données.",
          TEST_COMPANY_PROFILE,
        ),
        (error: unknown) =>
          error instanceof OpenAIServiceError && error.status === 502,
      );
      assert.equal(calls.length, 1);
    });
  });
}
