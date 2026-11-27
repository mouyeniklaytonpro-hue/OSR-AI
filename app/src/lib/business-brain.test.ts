import assert from "node:assert/strict";
import test from "node:test";
import {
  approveMission,
  isMissionAuthorized,
  prepareMission,
  toPlannedMissionTasks,
} from "./business-brain.js";
import { AGENT_IDS, AGENT_PROFILES } from "./agents.js";
import { agentPresentation } from "./agent-presentation.js";
import { canAccessMission, canReviewVersion, canViewMissionVersion, canViewAllMissions } from "./mission-permissions.js";

test("seul le dirigeant voit toutes les missions sans partage explicite", () => {
  assert.equal(canViewAllMissions("owner"), true);
  for (const role of ["admin", "member", "billing_admin"] as const) {
    assert.equal(canViewAllMissions(role), false);
  }
});

test("un partage nominatif permet la lecture et, seulement si accordé, la validation", () => {
  for (const role of ["admin", "member", "billing_admin"] as const) {
    assert.equal(canAccessMission(role, undefined, "read"), false);
    assert.equal(canAccessMission(role, { canValidate: false }, "read"), true);
    assert.equal(canAccessMission(role, { canValidate: false }, "validate"), false);
    assert.equal(canAccessMission(role, { canValidate: true }, "validate"), true);
    assert.equal(canAccessMission(role, { canValidate: true }, "manage"), false);
  }
  assert.equal(canAccessMission("owner", undefined, "manage"), true);
  assert.equal(canAccessMission("owner", undefined, "validate"), true);
});

test("personne ne peut valider sa propre version, même avec un droit de validation", () => {
  assert.equal(canReviewVersion("a", "a"), false);
  assert.equal(canReviewVersion("a", "b"), true);
});

test("un partage de mission ne donne pas accès aux livrables d'agents", () => {
  for (const role of ["admin", "member", "billing_admin"] as const) {
    assert.equal(canViewMissionVersion(role, false), false);
    assert.equal(canViewMissionVersion(role, true), true);
  }
  assert.equal(canViewMissionVersion("owner", false), true);
});

test("route une demande SEO vers Marketing & SEO", async () => {
  const plan = await prepareMission(
    "Élaborer une stratégie SEO pour améliorer le référencement et la visibilité.",
  );

  assert.equal(plan.primaryAgent, "marketing-seo");
  assert.deepEqual(plan.secondaryAgents, []);
});

test("retient plusieurs agents pour une demande marketing et éditoriale", async () => {
  const plan = await prepareMission(
    "Préparer une campagne marketing, un calendrier de contenu et rédiger un article SEO.",
  );

  assert.equal(plan.primaryAgent, "marketing-seo");
  assert.deepEqual(plan.secondaryAgents, ["content-creative"]);
});

test("les sous-tâches persistées se terminent par une consolidation centrale de Jarvis", async () => {
  const plan = await prepareMission(
    "Préparer une campagne marketing, un calendrier de contenu et rédiger un article SEO.",
  );
  const tasks = toPlannedMissionTasks(plan);

  assert.deepEqual(tasks.map(({ agentId }) => agentId), [
    "marketing-seo",
    "content-creative",
    "jarvis",
  ]);
  assert.deepEqual(tasks[0].dependsOnIndexes, []);
  assert.deepEqual(tasks[1].dependsOnIndexes, []);
  assert.deepEqual(tasks[2].dependsOnIndexes, [0, 1]);
});

test("un plan sélectionnant Jarvis ne le traite pas comme sa propre contribution", async () => {
  const analyze = (selectedAgents: ("jarvis" | "marketing-seo")[]) => ({
    analyze: async () => ({
      objective: "Préparer un briefing.",
      selectedAgents,
      rationale: "Expertises sélectionnées.",
      method: "external-engine" as const,
    }),
  });
  const onlyJarvis = toPlannedMissionTasks(await prepareMission("Briefing", analyze(["jarvis"])));
  assert.deepEqual(onlyJarvis.map(({ agentId, dependsOnIndexes }) => ({ agentId, dependsOnIndexes })), [
    { agentId: "jarvis", dependsOnIndexes: [] },
  ]);
  const coordinated = toPlannedMissionTasks(await prepareMission("Briefing marketing", analyze(["jarvis", "marketing-seo"])));
  assert.deepEqual(coordinated.map(({ agentId, dependsOnIndexes }) => ({ agentId, dependsOnIndexes })), [
    { agentId: "marketing-seo", dependsOnIndexes: [] },
    { agentId: "jarvis", dependsOnIndexes: [0] },
  ]);
});

test("route une demande de stratégie d'entreprise", async () => {
  const plan = await prepareMission(
    "Comparer deux modèles d'affaires et prioriser les risques du lancement.",
  );

  assert.equal(plan.primaryAgent, "business-strategist");
});

test("route une demande de suivi commercial et de KPI", async () => {
  const plan = await prepareMission(
    "Définir les KPI commerciaux et améliorer le suivi des prospects dans le CRM.",
  );

  assert.equal(plan.primaryAgent, "sales-analytics");
});

test("route une demande de formation et de documentation", async () => {
  const plan = await prepareMission(
    "Créer un parcours de formation et documenter la procédure d'onboarding.",
  );

  assert.equal(plan.primaryAgent, "training-executive");
});

test("route les demandes de direction vers Jarvis sans modifier les expertises métier", async () => {
  const plan = await prepareMission(
    "Préparer un briefing exécutif et coordonner les missions des agents.",
  );

  assert.equal(plan.primaryAgent, "jarvis");
  assert.deepEqual(plan.secondaryAgents, []);
});

test("enregistre Jarvis comme agent 06 sans modifier les cinq agents historiques", () => {
  assert.deepEqual(AGENT_IDS.slice(0, 5), [
    "marketing-seo",
    "content-creative",
    "business-strategist",
    "sales-analytics",
    "training-executive",
  ]);
  assert.equal(AGENT_IDS[5], "jarvis");
  assert.equal(AGENT_PROFILES.jarvis.agentNumber, "06");
  assert.equal(AGENT_PROFILES.jarvis.autonomyLevel, 3);
  assert.match(
    AGENT_PROFILES.jarvis.limitations.join(" "),
    /Ne modifie pas les rôles ou permissions/,
  );
});

test("les six profils conservent leurs identifiants, identités et fonctions métier", () => {
  assert.deepEqual(
    AGENT_IDS.map((agentId) => [
      agentId,
      AGENT_PROFILES[agentId].agentNumber,
      AGENT_PROFILES[agentId].firstName,
      AGENT_PROFILES[agentId].name,
      AGENT_PROFILES[agentId].role,
    ]),
    [
      ["marketing-seo", "01", "Alex", "Marketing et SEO", "Directeur marketing"],
      ["content-creative", "02", "Lina", "Contenu et création", "Directrice de création"],
      ["business-strategist", "03", "Marcus", "Stratégie d’entreprise", "Directeur stratégie et développement"],
      ["sales-analytics", "04", "Elena", "Ventes et analyses", "Directrice commerciale et Data"],
      ["training-executive", "05", "Yanis", "Formation et pédagogie", "Directeur formation et pédagogie"],
      ["jarvis", "06", "Jarvis", "Jarvis", "Adjoint de direction"],
    ],
  );
  assert.deepEqual(
    AGENT_IDS.map((agentId) => agentPresentation[agentId].firstName),
    AGENT_IDS.map((agentId) => AGENT_PROFILES[agentId].firstName),
  );
  assert.deepEqual(
    AGENT_IDS.map((agentId) => AGENT_PROFILES[agentId].autonomyLevel),
    [4, 4, 4, 4, 4, 3],
  );
});

test("les trois familles de permissions d'Elena sont validées sans droits effectifs implicites", () => {
  const elena = AGENT_PROFILES["sales-analytics"];

  assert.match(
    elena.securityRules.join(" "),
    /accès aux données, permissions opérationnelles et permissions administratives/i,
  );
  assert.deepEqual(elena.pendingValidation, []);
  assert.deepEqual(elena.effectivePermissions, []);
});

test("Yanis conserve un cahier complet, deux mémoires distinctes et les limites de certification", () => {
  const yanis = AGENT_PROFILES["training-executive"];
  const responsibilities = yanis.responsibilities?.join(" ") ?? "";
  const deliverables = yanis.deliverables.join(" ");
  const limitations = yanis.limitations.join(" ");
  const memories = yanis.memory;
  const instructions = yanis.systemInstructions.join(" ");

  assert.equal(yanis.autonomyLevel, 4);
  assert.deepEqual(yanis.pendingValidation, []);
  assert.match(responsibilities, /objectifs pédagogiques/);
  assert.match(responsibilities, /modules/);
  assert.match(responsibilities, /évaluations formatives et sommatives/);
  assert.match(responsibilities, /certification.*accréditation/);
  assert.match(yanis.expertise.join(" "), /évaluations formatives et sommatives/);
  assert.match(yanis.tasks.join(" "), /banques de questions|évaluations/);
  assert.match(deliverables, /[Pp]rogrammes, parcours/);
  assert.match(deliverables, /évaluations/i);
  assert.match(deliverables, /certification/);
  assert.match(limitations, /Ne délivre ni ne valide une certification.*accréditation/);
  assert.match(instructions, /niveau 4/);
  assert.match(instructions, /mémoires cibles distinctes|mémoire professionnelle/i);
  assert.deepEqual(yanis.effectivePermissions, []);
  assert.ok(yanis.integrationTargets.includes("LMS et plateformes de gestion de la formation"));
  assert.ok(yanis.actionsRequiringApproval.some((action) => /certification/i.test(action)));
  assert.ok(memories.professional.scope.includes("Mémoire professionnelle"));
  assert.ok(memories.personal?.scope.includes("Mémoire personnelle"));
  assert.match(
    memories.professional.scope,
    /isolée par entreprise/,
  );
  assert.match(
    memories.personal?.requirements.join(" ") ?? "",
    /Ne jamais partager avec l'entreprise/,
  );
});

test("chaque profil distingue les capacités prévues, outils, permissions et approbations", () => {
  const expectedResponsibilities: Record<(typeof AGENT_IDS)[number], RegExp> = {
    "marketing-seo": /acquisition|SEO\/local/,
    "content-creative": /identité visuelle|direction artistique/,
    "business-strategist": /stratégie|budgets/,
    "sales-analytics": /prospects|CRM/,
    "training-executive": /modules|évaluations/,
    jarvis: /coordination|calendrier/,
  };

  for (const agentId of AGENT_IDS) {
    const agent = AGENT_PROFILES[agentId];
    const responsibilities = agent.responsibilities?.join(" ") ?? "";
    assert.match(responsibilities, expectedResponsibilities[agentId], agentId);
    assert.ok(agent.deliverables.length > 0, agentId);
    assert.ok(agent.limitations.length > 0, agentId);
    assert.ok(Array.isArray(agent.effectivePermissions), agentId);
    assert.ok(agent.actionsRequiringApproval.length > 0, agentId);
    assert.deepEqual(agent.effectivePermissions, [], agentId);
  }
  assert.ok(
    AGENT_IDS.every((agentId) => AGENT_PROFILES[agentId].availableTools.length === 0),
    "aucun outil métier externe n'est actuellement fourni",
  );
});

test("la préparation d'emails par Jarvis n'envoie rien sans approbation", async () => {
  const draft = await prepareMission(
    "Rédiger une réponse courriel à valider avant tout envoi.",
  );
  const send = await prepareMission(
    "Envoyer la réponse courriel au client.",
  );

  assert.equal(draft.primaryAgent, "jarvis");
  assert.equal(draft.humanApproval.required, false);
  assert.equal(send.primaryAgent, "jarvis");
  assert.equal(send.humanApproval.required, true);
  assert.equal(isMissionAuthorized(send), false);
});

test("rejoindre une réunion Meet requiert une approbation explicite", async () => {
  const plan = await prepareMission(
    "Rejoindre cette réunion Google Meet pour prendre des notes.",
  );

  assert.equal(plan.primaryAgent, "jarvis");
  assert.equal(plan.humanApproval.required, true);
  assert.equal(isMissionAuthorized(plan), false);
});

test("priorise la stratégie et mobilise Sales pour le diagnostic stratégique", async () => {
  const plan = await prepareMission(
    "Je dirige une entreprise de services B2B qui réalise 250 000 € de chiffre d’affaires annuel. Je souhaite développer mon activité, améliorer ma rentabilité et structurer mon organisation. Réalise un diagnostic stratégique et propose un plan d’action priorisé sur 90 jours.",
  );

  assert.equal(plan.primaryAgent, "business-strategist");
  assert.deepEqual(plan.secondaryAgents, ["sales-analytics"]);
  assert.equal(plan.steps.length, 3);
});

test("priorise Sales et exclut Training pour le développement commercial", async () => {
  const plan = await prepareMission(
    "Mon entreprise souhaite augmenter son chiffre d’affaires de 30 % sur les 12 prochains mois. Je veux améliorer ma prospection, structurer mon processus commercial, augmenter mon taux de conversion et suivre mes performances. Propose une stratégie commerciale complète avec des indicateurs KPI et un plan d’action sur 90 jours.",
  );

  assert.equal(plan.primaryAgent, "sales-analytics");
  assert.deepEqual(plan.secondaryAgents, ["business-strategist"]);
  assert.equal(plan.secondaryAgents.includes("training-executive"), false);
});

test("priorise Sales pour une stratégie commerciale et garde Business en appui", async () => {
  const plan = await prepareMission(
    "Comment augmenter mes ventes et améliorer le taux de conversion avec une stratégie commerciale adaptée ?",
  );

  assert.equal(plan.primaryAgent, "sales-analytics");
  assert.deepEqual(plan.secondaryAgents, ["business-strategist"]);
});

test("mobilise Marketing et Content pour une stratégie de communication éditoriale", async () => {
  const plan = await prepareMission(
    "Je dirige une entreprise de services qui souhaite améliorer sa visibilité et attirer de nouveaux clients professionnels. Construis une stratégie de communication digitale sur 30 jours comprenant le positionnement, les piliers éditoriaux, les réseaux sociaux prioritaires, un calendrier de publication et des idées de contenus.",
  );

  assert.equal(plan.primaryAgent, "marketing-seo");
  assert.deepEqual(plan.secondaryAgents, ["content-creative"]);
});

test("route une demande stratégique ambiguë sans activer les autres expertises", async () => {
  const plan = await prepareMission(
    "Aidez-moi à construire une stratégie d'entreprise pour développer mon activité.",
  );

  assert.equal(plan.primaryAgent, "business-strategist");
  assert.deepEqual(plan.secondaryAgents, []);
});

test("reconnaît le positionnement seul sans surinterpréter stratégie ou développement", async () => {
  const plan = await prepareMission(
    "Je souhaite préciser le positionnement de mon entreprise.",
  );
  const genericPlan = await prepareMission(
    "J’aimerais réfléchir à une stratégie et au développement de mon activité.",
  );

  assert.equal(plan.primaryAgent, "marketing-seo");
  assert.deepEqual(plan.secondaryAgents, []);
  assert.equal(genericPlan.primaryAgent, "business-strategist");
  assert.deepEqual(genericPlan.secondaryAgents, []);
  assert.match(genericPlan.analysisRationale, /Aucun mot-clé métier reconnu/);
});

test("reconnaît les synonymes financiers et les indicateurs de performance commerciale", async () => {
  const plan = await prepareMission(
    "Analyser nos bénéfices, la marge et les indicateurs de performance commerciale.",
  );

  assert.equal(plan.primaryAgent, "sales-analytics");
  assert.deepEqual(plan.secondaryAgents, []);
});

test("ne confond pas les mots génériques avec une intention commerciale ou de formation", async () => {
  const plan = await prepareMission(
    "Je veux revoir notre processus, réfléchir à une stratégie et au développement de notre produit.",
  );

  assert.equal(plan.primaryAgent, "business-strategist");
  assert.deepEqual(plan.secondaryAgents, []);
});

test("ne déclenche pas Sales sur une performance sans contexte commercial", async () => {
  const plan = await prepareMission("Évaluer la performance de cette application.");

  assert.equal(plan.primaryAgent, "business-strategist");
  assert.deepEqual(plan.secondaryAgents, []);
});

test("route vers Yanis uniquement pour des demandes de formation et pédagogie", async () => {
  const trainingPlan = await prepareMission(
    "Rédiger la procédure d'onboarding de l'équipe.",
  );
  const processPlan = await prepareMission(
    "Décrire le processus de livraison du produit.",
  );

  assert.equal(trainingPlan.primaryAgent, "business-strategist");
  assert.equal(trainingPlan.secondaryAgents.includes("training-executive"), false);
  assert.equal(processPlan.primaryAgent, "business-strategist");
  assert.deepEqual(processPlan.secondaryAgents, []);
});

test("route vers Yanis pour des parcours pédagogiques sans lui attribuer la direction des opérations", async () => {
  const plan = await prepareMission(
    "Concevoir un parcours pédagogique avec des modules de formation et des supports pédagogiques.",
  );
  const profile = AGENT_PROFILES["training-executive"];

  assert.equal(plan.primaryAgent, "training-executive");
  assert.deepEqual(plan.secondaryAgents, []);
  assert.match(profile.systemInstructions.join(" "), /directeur formation et pédagogie/i);
  assert.match(profile.limitations.join(" "), /autonomie de niveau 4/);
  assert.doesNotMatch(profile.responsibilities?.join(" ") ?? "", /direction des opérations/);
  assert.equal(profile.autonomyLevel, 4);
});

test("mobilise plusieurs expertises pertinentes sans confondre processus commercial et formation", async () => {
  const plan = await prepareMission(
    "Pour développer mon activité, améliorez notre visibilité SEO, construisez un calendrier éditorial de contenus et définissez un processus de prospection commerciale avec des KPI.",
  );

  assert.deepEqual(
    [plan.primaryAgent, ...plan.secondaryAgents],
    [
      "sales-analytics",
      "marketing-seo",
      "content-creative",
      "business-strategist",
    ],
  );
  assert.equal(plan.secondaryAgents.includes("training-executive"), false);
});

test("ne sélectionne que Marketing pour une demande SEO ciblée", async () => {
  const plan = await prepareMission(
    "Améliorer le référencement naturel et la visibilité SEO de mon site.",
  );

  assert.equal(plan.primaryAgent, "marketing-seo");
  assert.deepEqual(plan.secondaryAgents, []);
});

test("reconnaît les contenus au pluriel et les demandes de calendrier éditorial", async () => {
  const plan = await prepareMission(
    "Préparer des idées de contenus pour mes calendriers éditoriaux.",
  );

  assert.equal(plan.primaryAgent, "content-creative");
  assert.deepEqual(plan.secondaryAgents, []);
});

test("route une demande de contenu seule vers Content & Creative", async () => {
  const plan = await prepareMission(
    "Rédiger des newsletters et des scripts vidéo pour notre prochaine campagne.",
  );

  assert.equal(plan.primaryAgent, "content-creative");
  assert.deepEqual(plan.secondaryAgents, []);
});

test("utilise le fallback généraliste sans activer artificiellement les agents", async () => {
  const plan = await prepareMission(
    "Bonjour, merci de me souhaiter une bonne journée.",
  );

  assert.equal(plan.primaryAgent, "business-strategist");
  assert.deepEqual(plan.secondaryAgents, []);
  assert.match(plan.analysisRationale, /Aucun mot-clé métier reconnu/);
});

test("priorise les objectifs dominants et départage les scores de façon stable", async () => {
  const strategicPlan = await prepareMission(
    "Préparer un diagnostic stratégique sur la rentabilité et le chiffre d'affaires.",
  );
  const marketingPlan = await prepareMission(
    "Définir une stratégie marketing, améliorer la visibilité SEO et créer des contenus.",
  );

  assert.equal(strategicPlan.primaryAgent, "business-strategist");
  assert.deepEqual(strategicPlan.secondaryAgents, ["sales-analytics"]);
  assert.equal(marketingPlan.primaryAgent, "marketing-seo");
  assert.deepEqual(marketingPlan.secondaryAgents, ["content-creative"]);
});

test("bloque une action externe jusqu'à approbation humaine", async () => {
  const plan = await prepareMission("Envoie la campagne marketing au client.");

  assert.equal(plan.humanApproval.status, "pending");
  assert.equal(
    plan.humanApproval.reason,
    "L’action demandée peut avoir des conséquences externes.",
  );
  assert.equal(isMissionAuthorized(plan), false);
  assert.equal(isMissionAuthorized(approveMission(plan, "Responsable")), true);
});

test("demande une approbation pour les données sensibles", async () => {
  const plan = await prepareMission("Résumer ces données personnelles.");

  assert.equal(plan.humanApproval.status, "pending");
  assert.equal(isMissionAuthorized(plan), false);
});

test("indique explicitement l'absence de moteur IA", async () => {
  const plan = await prepareMission("Aidez-moi à organiser un projet.");

  assert.equal(plan.analysisMethod, "keyword-rules");
  assert.match(plan.analysisRationale, /Aucun moteur IA n'est connecté/);
});