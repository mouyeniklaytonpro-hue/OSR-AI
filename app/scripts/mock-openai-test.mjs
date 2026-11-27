if (process.env.OSR_TEST_MOCK_OPENAI !== "true" ||
    process.env.NODE_ENV === "production" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(new URL(process.env.APP_BASE_URL ?? "http://invalid").hostname)) {
  throw new Error("Le fournisseur simulé exige un serveur de test local explicitement configuré.");
}

const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (new URL(url).origin !== "https://api.openai.com") {
    if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)) {
      throw new Error("Requête externe interdite pendant le test local.");
    }
    return originalFetch(input, init);
  }
  if (url !== "https://api.openai.com/v1/chat/completions") {
    throw new Error("Requête fournisseur non prévue dans le test local.");
  }
  const body = JSON.parse(String(init?.body));
  if (!Array.isArray(body.messages)) throw new Error("Requête fournisseur simulée invalide.");
  const system = body.messages[0]?.content;
  const output = typeof system === "string" && system.includes("routeur du Business Brain")
    ? {
      objective: "Préparer une stratégie de contenu fictive.",
      selectedAgents: ["marketing-seo", "content-creative"],
      rationale: "Le scénario synthétique nécessite deux spécialistes.",
    }
    : typeof system === "string" && system.includes("sous-tâche consultative")
      ? {
        summary: "Résultat synthétique.", workDone: ["Travail synthétique."],
        conclusions: ["Conclusion synthétique."], recommendations: ["Validation humaine."],
        deliverables: [{ title: "Livrable synthétique", content: "Contenu synthétique." }],
        missingInformation: [], blockers: [], approvalsRequired: [],
      }
      : null;
  if (!output) throw new Error("Requête fournisseur simulée non prévue.");
  return Response.json({
    choices: [{ message: { content: JSON.stringify(output) } }],
  });
};
