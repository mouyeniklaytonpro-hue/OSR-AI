export const previewOverview = {
  metrics: [
    { label: "Chiffre d’affaires mensuel", value: "12 840 €", change: "+18,4 %", icon: "▥" },
    { label: "Projets actifs", value: "7", change: "+2", icon: "◇" },
    { label: "Leads ce mois", value: "142", change: "+27 %", icon: "♧" },
    { label: "Taux de conversion", value: "18,3 %", change: "+4,6 pts", icon: "◎" },
  ],
  performance: {
    value: "12 840 €",
    change: "+18,4 %",
    months: ["Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov."],
    values: [38, 45, 59, 51, 76, 91],
  },
  activities: [
    { label: "Conseil & Marketing", value: 42, color: "#f2b24c" },
    { label: "Location automobile", value: 24, color: "#e89f66" },
    { label: "Restauration", value: 14, color: "#92c8a9" },
    { label: "Immobilier", value: 12, color: "#a68bdc" },
    { label: "Vêtements", value: 8, color: "#92a9d8" },
  ],
  divisionInsights: {
    Work: {
      performance: { value: "8 640 €", change: "+12 %", months: ["Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov."], values: [30, 42, 48, 47, 65, 78] },
      activities: [
        { label: "Marketing", value: 40, color: "#f2b24c" },
        { label: "Création", value: 25, color: "#92a9d8" },
        { label: "Stratégie", value: 20, color: "#a68bdc" },
        { label: "Formation", value: 15, color: "#92c8a9" },
      ],
    },
    Life: {
      performance: { value: "82 %", change: "+5 pts", months: ["Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov."], values: [35, 40, 50, 55, 67, 82] },
      activities: [
        { label: "Santé", value: 35, color: "#92c8a9" },
        { label: "Finance", value: 25, color: "#a68bdc" },
        { label: "Conciergerie", value: 20, color: "#92a9d8" },
        { label: "Loisirs", value: 20, color: "#e89f66" },
      ],
    },
  },
  tasks: [
    { label: "Valider le plan de contenu", done: true, division: "Work" },
    { label: "Séance de sport 18:00", done: false, division: "Life" },
    { label: "Budget du mois", done: false, division: "Life" },
    { label: "Réserver week-end", done: false, division: "Life" },
  ],
  agenda: [
    { time: "10:00", title: "Réunion stratégique", detail: "60 min", division: "Work" },
    { time: "14:00", title: "Budget du mois", detail: "30 min", division: "Life" },
    { time: "18:00", title: "Séance de sport", detail: "45 min", division: "Life" },
  ],
  suggestions: ["Analyser mes performances", "Organiser ma semaine (Work + Life)", "Équilibrer travail et sport", "Préparer des vacances dans mon budget", "Générer du contenu"],
} as const;

export type PreviewDivision = "WORK SUPPORT" | "LIFE SUPPORT";
export type PreviewSpecialty = "Marketing" | "Création" | "Stratégie" | "Ventes" | "Formation" | "Santé" | "Finance" | "Conciergerie" | "Loisirs";
export type PreviewPermission = "lecture limitée au nécessaire" | "validation humaine obligatoire";
export type PreviewAutonomy = "prototype visuel" | "autonomie graduée prévue";
export type PreviewMemoryContext = { status: "à venir" };
export type PreviewHumanApproval = { status: "à venir" };
export type PreviewCapabilities = { modules: readonly string[]; skills: readonly string[] };
export type PreviewAgent = PreviewCapabilities & {
  id: string;
  division: PreviewDivision;
  name: string;
  role: string;
  filter: PreviewSpecialty;
  photo: string;
  tint: string;
  mission: string;
  autonomy: PreviewAutonomy;
  permissions: readonly PreviewPermission[];
  description: string;
  detail: string;
  tasks?: number;
  success?: number;
  conversation?: { question: string; answer: string };
  actions?: readonly string[];
  disclaimer?: string;
};
export type PreviewAgentRegistry = readonly PreviewAgent[];

const previewAgentRegistry = [
  { id: "alex", division: "WORK SUPPORT", name: "Alex", role: "Marketing & SEO", filter: "Marketing", photo: "/agents/alex.jpg", tint: "242 178 76", tasks: 24, success: 96, mission: "Développer la visibilité et l’acquisition.", skills: ["Marketing", "SEO", "Campagnes"], modules: [], autonomy: "prototype visuel", permissions: ["lecture limitée au nécessaire", "validation humaine obligatoire"], description: "Développe votre visibilité, génère du trafic qualifié et optimise votre présence digitale.", detail: "Votre expert en acquisition, visibilité et performance digitale. Il pilote vos stratégies marketing, votre SEO et vos campagnes." },
  { id: "lina", division: "WORK SUPPORT", name: "Lina", role: "Contenu & Création", filter: "Création", photo: "/agents/lina.jpg", tint: "70 130 230", tasks: 18, success: 96, mission: "Préparer des contenus cohérents avec votre image.", skills: ["Contenu", "Visuels", "Vidéo"], modules: [], autonomy: "prototype visuel", permissions: ["lecture limitée au nécessaire", "validation humaine obligatoire"], description: "Crée vos contenus, visuels et vidéos à forte valeur et cohérents avec votre image.", detail: "Votre experte en contenus, visuels et création. Elle prépare des idées cohérentes avec votre image." },
  { id: "marcus", division: "WORK SUPPORT", name: "Marcus", role: "Stratégie commerciale", filter: "Stratégie", photo: "/agents/marcus.jpg", tint: "140 110 255", tasks: 22, success: 97, mission: "Structurer les opportunités de croissance.", skills: ["Offre", "Marché", "Positionnement"], modules: [], autonomy: "prototype visuel", permissions: ["lecture limitée au nécessaire", "validation humaine obligatoire"], description: "Analyse, structure et pilote votre croissance (offre, marché, positionnement).", detail: "Votre expert en stratégie commerciale. Il analyse votre marché et structure vos opportunités de croissance." },
  { id: "elena", division: "WORK SUPPORT", name: "Elena", role: "Ventes & Analytique", filter: "Ventes", photo: "/agents/elena.jpg", tint: "60 190 130", tasks: 20, success: 96, mission: "Transformer les données commerciales en actions.", skills: ["Ventes", "Analytique", "Performance"], modules: [], autonomy: "prototype visuel", permissions: ["lecture limitée au nécessaire", "validation humaine obligatoire"], description: "Optimise vos ventes, suit vos performances et transforme les données en actions concrètes.", detail: "Votre experte en ventes et analytique. Elle suit vos performances et transforme les données en actions." },
  { id: "yanis", division: "WORK SUPPORT", name: "Yanis", role: "Formation & Direction", filter: "Formation", photo: "/agents/yanis.jpg", tint: "220 140 100", tasks: 16, success: 98, mission: "Structurer les parcours et les décisions.", skills: ["Formation", "Processus", "Direction"], modules: [], autonomy: "prototype visuel", permissions: ["lecture limitée au nécessaire", "validation humaine obligatoire"], description: "Conçoit vos formations, structure vos process et vous aide dans la prise de décision.", detail: "Votre expert en formation et direction. Il structure les parcours, les processus et les décisions." },
  {
    id: "darius", division: "LIFE SUPPORT", name: "Darius", role: "Santé & Bien-être", filter: "Santé", photo: "/agents/darius.jpg", tint: "40 200 120", tasks: 16, success: 97,
    mission: "Accompagner la santé, la condition physique et l’équilibre personnel.",
    skills: ["Bien-être global", "Prévention", "Condition physique"],
    modules: ["A · Sport et condition physique", "B · Nutrition", "C · Sommeil et récupération", "D · Suivi de santé", "E · Bien-être mental", "F · Prévention", "G · Planification santé"],
    autonomy: "prototype visuel", permissions: ["lecture limitée au nécessaire", "validation humaine obligatoire"],
    description: "Accompagne votre bien-être global, votre forme et vos habitudes de prévention.",
    detail: "Votre assistant de bien-être, condition physique et équilibre personnel.",
    conversation: { question: "Je souhaite perdre du poids, reprendre le sport et améliorer mon sommeil.", answer: "Nous pourrions préparer progressivement des habitudes de mouvement, d’alimentation et de sommeil adaptées à vos objectifs." },
    actions: ["Préparer une routine", "Organiser mon sommeil", "Planifier mes repas", "Suivre mes habitudes"],
    disclaimer: "Assistant bien-être et prévention, ne remplace pas un professionnel de santé. Ni diagnostic ni prescription.",
  },
  {
    id: "nisha", division: "LIFE SUPPORT", name: "Nisha", role: "Finance & Patrimoine", filter: "Finance", photo: "/agents/nisha.jpg", tint: "170 90 230", tasks: 18, success: 97,
    mission: "Aider à comprendre, gérer et développer son patrimoine financier.",
    skills: ["Budget", "Épargne", "Éducation financière"],
    modules: ["A · Analyse bancaire", "B · Gestion du budget", "C · Gestion des abonnements", "D · Épargne et objectifs", "E · Comprendre les investissements", "F · Gestion du patrimoine", "G · Éducation financière", "H · Planification financière"],
    autonomy: "prototype visuel", permissions: ["lecture limitée au nécessaire", "validation humaine obligatoire"],
    description: "Aide à comprendre votre budget, préparer vos objectifs et explorer votre patrimoine.",
    detail: "Votre assistante pour la compréhension financière et la préparation de vos objectifs.",
    conversation: { question: "Je gagne 2 200 € par mois et je souhaite acheter un appartement dans trois ans.", answer: "Nous pourrions examiner votre budget et simuler plusieurs scénarios d’épargne, sans recommandation financière réglementée." },
    actions: ["Explorer mon budget", "Simuler une épargne", "Examiner mes abonnements", "Préparer un objectif"],
    disclaimer: "Information, éducation et simulation, pas de conseil réglementé.",
  },
  {
    id: "kaito", division: "LIFE SUPPORT", name: "Kaito", role: "Conciergerie & Quotidien", filter: "Conciergerie", photo: "/agents/kaito.jpg", tint: "60 160 255", tasks: 14, success: 96,
    mission: "Transformer les contraintes du quotidien en actions concrètes.",
    skills: ["Organisation", "Comparaison", "Conciergerie"],
    modules: ["A · Assistance administrative", "B · Achats réfléchis", "C · Gestion des livraisons", "D · Préparation des réservations", "E · Maison et foyer", "F · Gestion des tâches personnelles", "G · Assistance numérique", "H · Automatisation des actions"],
    autonomy: "autonomie graduée prévue", permissions: ["lecture limitée au nécessaire", "validation humaine obligatoire"],
    description: "Organise les tâches du quotidien et prépare vos recherches et démarches.",
    detail: "Votre assistant personnel pour préparer recherches, démarches et organisation.",
    conversation: { question: "Trouve-moi un nouveau téléphone adapté à mes besoins et à mon budget, compare les offres et prépare la commande.", answer: "Un comparatif pourrait être préparé selon vos critères ; le budget pourrait être examiné avec Nisha via Jarvis. Votre validation serait obligatoire avant paiement." },
    actions: ["Comparer des produits", "Préparer une commande", "Organiser mes tâches", "Préparer une réservation"],
  },
  {
    id: "naomi", division: "LIFE SUPPORT", name: "Naomi", role: "Loisirs, Voyages & Expériences", filter: "Loisirs", photo: "/agents/naomi.jpg", tint: "225 110 190", tasks: 15, success: 97,
    mission: "Aider à profiter du temps libre, de la vie sociale et de nouvelles expériences.",
    skills: ["Loisirs", "Voyages", "Expériences"],
    modules: ["A · Découverte de divertissements", "B · Restaurants et sorties", "C · Préparation de voyages", "D · Recherche d’expériences", "E · Organisation de la vie sociale", "F · Gestion du temps libre", "G · Découvertes personnalisées", "H · Planification d’expériences"],
    autonomy: "prototype visuel", permissions: ["lecture limitée au nécessaire", "validation humaine obligatoire"],
    description: "Imagine vos loisirs, sorties et voyages selon vos envies et votre budget.",
    detail: "Votre assistante pour découvrir et préparer vos expériences personnelles.",
    conversation: { question: "Je souhaite partir trois jours avec ma partenaire le mois prochain, avec un budget maximum de 500 €.", answer: "Nous pourrions imaginer un séjour de trois jours ; via Jarvis, Nisha pourrait examiner le budget et Kaito préparer les réservations." },
    actions: ["Imaginer un séjour", "Découvrir des sorties", "Préparer une expérience", "Organiser mon temps libre"],
  },
] as const satisfies PreviewAgentRegistry;

export const previewAgents = {
  filters: ["Tous les agents", "WORK SUPPORT", "LIFE SUPPORT", "Marketing", "Création", "Stratégie", "Ventes", "Formation", "Santé", "Finance", "Conciergerie", "Loisirs"],
  metrics: [
    { label: "Agents actifs (fictif)", value: "9 / 9", icon: "✧" },
    { label: "Automatisations (fictif)", value: "64", icon: "▱" },
    { label: "Tâches effectuées (7 j, fictif)", value: "186", change: "+28 %", icon: "✓" },
    { label: "Taux de réussite (fictif)", value: "97 %", change: "+3,8 pts", icon: "▥" },
  ],
  agents: previewAgentRegistry,
  tabs: ["Conversation", "Tâches", "Projets", "Données"],
  conversation: {
    question: "Analyse les performances de ma campagne et propose des optimisations.",
    title: "Analyse terminée.",
    summary: "Voici un exemple fictif de résumé et de recommandations :",
    results: ["CTR : 2,8 % (+0,6 pt)", "Coût par lead : 3,40 € (−18 %)", "Leads qualifiés : 27 (+35 %)"],
    recommendations: ["Tester un nouveau visuel.", "Ajuster le ciblage.", "Répartir le budget sur les meilleures audiences."],
  },
  actions: ["Analyser une campagne", "Optimiser le SEO", "Générer du contenu", "Créer un planning"],
} as const;

export type PreviewDepartmentAgentId = (typeof previewAgentRegistry)[number]["id"];
export type PreviewDepartment = {
  id: PreviewDepartmentAgentId;
  division: PreviewDivision;
  name: string;
  agentId: PreviewDepartmentAgentId;
  mission: string;
  kpis: readonly string[];
  missionTypes: readonly string[];
  plannedIntegrations: readonly string[];
  tint: string;
  disclaimer?: string;
};

const departmentDetails: Record<PreviewDepartmentAgentId, Pick<PreviewDepartment, "mission" | "kpis" | "missionTypes" | "plannedIntegrations" | "disclaimer">> = {
  alex: { mission: "Visibilité, acquisition et présence numérique.", kpis: ["Trafic", "Taux de clic", "Coût par acquisition", "Leads"], missionTypes: ["Audit SEO", "Campagne marketing"], plannedIntegrations: [] },
  lina: { mission: "Contenus visuels, rédactionnels et numériques.", kpis: ["Contenus produits", "Respect du calendrier", "Engagement", "Portée"], missionTypes: ["Création de contenu", "Calendrier éditorial"], plannedIntegrations: [] },
  marcus: { mission: "Croissance, positionnement et offres.", kpis: ["Opportunités", "Objectifs", "Croissance prévisionnelle", "Avancement"], missionTypes: ["Analyse de marché", "Plan commercial"], plannedIntegrations: [] },
  elena: { mission: "Ventes, performances et données commerciales.", kpis: ["Chiffre d’affaires", "Conversion", "Leads qualifiés", "Atteinte des objectifs"], missionTypes: ["Analyse des ventes", "Suivi commercial"], plannedIntegrations: [] },
  yanis: { mission: "Formations, compétences et processus.", kpis: ["Formations créées", "Formations terminées", "Progression", "Satisfaction"], missionTypes: ["Création de formation", "Amélioration des processus"], plannedIntegrations: [] },
  darius: { mission: "Santé globale, sport, nutrition et bien-être.", kpis: ["Séances réalisées", "Progression des objectifs", "Régularité", "Habitudes suivies"], missionTypes: ["Programme sportif", "Habitudes de bien-être"], plannedIntegrations: ["Apple Health", "Health Connect"], disclaimer: "Bien-être et prévention : ne remplace pas un professionnel de santé." },
  nisha: { mission: "Finances personnelles et patrimoine.", kpis: ["Revenus", "Dépenses", "Capacité d’épargne", "Objectifs atteints"], missionTypes: ["Budget", "Simulation d’épargne"], plannedIntegrations: ["Open Banking", "Banques compatibles"], disclaimer: "Information, éducation et simulation ; pas de conseil réglementé." },
  kaito: { mission: "Démarches, achats, réservations et tâches.", kpis: ["Tâches accomplies", "Tâches en attente", "Démarches suivies", "Réservations"], missionTypes: ["Comparaison", "Préparation de réservation"], plannedIntegrations: ["Google Calendar", "Gmail", "Livraison"], disclaimer: "Paiements, résiliations et actions sensibles : validation explicite obligatoire." },
  naomi: { mission: "Temps libre, voyages et sorties.", kpis: ["Activités organisées", "Voyages préparés", "Réservations", "Respect du budget loisirs"], missionTypes: ["Organisation de sortie", "Préparation de voyage"], plannedIntegrations: ["Billetterie", "Voyages", "Cartographie"] },
};

export const previewDepartments: readonly PreviewDepartment[] = previewAgentRegistry.map((agent) => ({
  id: agent.id, agentId: agent.id, division: agent.division, name: agent.role, tint: agent.tint, ...departmentDetails[agent.id],
}));

export type PreviewMissionStatus = "En cours" | "En attente" | "À valider" | "Terminées";
export type PreviewDepartmentMission = {
  id: string;
  name: string;
  departmentId: PreviewDepartmentAgentId | null;
  contributors: readonly PreviewDepartmentAgentId[];
  priority: "Haute" | "Moyenne" | "Normale";
  dueDay: number;
  status: PreviewMissionStatus;
  progress: number;
  tasks: { week: number; month: number; completedWeek: number; completedMonth: number };
  project: boolean;
};

export const previewDepartmentMissions: readonly PreviewDepartmentMission[] = [
  { id: "seo", name: "Audit SEO du site vitrine", departmentId: "alex", contributors: ["alex"], priority: "Haute", dueDay: 3, status: "En cours", progress: 85, tasks: { week: 5, month: 8, completedWeek: 5, completedMonth: 8 }, project: true },
  { id: "contenu", name: "Calendrier de contenu", departmentId: "lina", contributors: ["lina"], priority: "Moyenne", dueDay: 5, status: "En cours", progress: 80, tasks: { week: 4, month: 7, completedWeek: 4, completedMonth: 6 }, project: true },
  { id: "strategie", name: "Plan commercial", departmentId: "marcus", contributors: ["marcus"], priority: "Haute", dueDay: 8, status: "À valider", progress: 90, tasks: { week: 3, month: 6, completedWeek: 3, completedMonth: 6 }, project: true },
  { id: "ventes", name: "Analyse des ventes", departmentId: "elena", contributors: ["elena"], priority: "Moyenne", dueDay: 6, status: "En cours", progress: 88, tasks: { week: 4, month: 6, completedWeek: 4, completedMonth: 5 }, project: true },
  { id: "formation", name: "Préparer une formation", departmentId: "yanis", contributors: ["yanis"], priority: "Normale", dueDay: 12, status: "En attente", progress: 60, tasks: { week: 2, month: 5, completedWeek: 1, completedMonth: 4 }, project: true },
  { id: "sport", name: "Programme sportif 4 semaines", departmentId: "darius", contributors: ["darius"], priority: "Normale", dueDay: 10, status: "En cours", progress: 85, tasks: { week: 4, month: 8, completedWeek: 4, completedMonth: 7 }, project: true },
  { id: "epargne", name: "Objectif d’épargne", departmentId: "nisha", contributors: ["nisha"], priority: "Moyenne", dueDay: 14, status: "En attente", progress: 65, tasks: { week: 2, month: 4, completedWeek: 2, completedMonth: 4 }, project: false },
  { id: "comparatif", name: "Comparer des offres", departmentId: "kaito", contributors: ["kaito"], priority: "Normale", dueDay: 4, status: "À valider", progress: 90, tasks: { week: 3, month: 4, completedWeek: 3, completedMonth: 4 }, project: false },
  { id: "sortie", name: "Préparer une sortie", departmentId: "naomi", contributors: ["naomi"], priority: "Normale", dueDay: 2, status: "Terminées", progress: 100, tasks: { week: 2, month: 3, completedWeek: 2, completedMonth: 3 }, project: false },
  { id: "vacances", name: "Organisation d’un week-end", departmentId: null, contributors: ["naomi", "nisha", "kaito"], priority: "Moyenne", dueDay: 15, status: "En cours", progress: 80, tasks: { week: 3, month: 6, completedWeek: 2, completedMonth: 5 }, project: true },
  { id: "semaine", name: "Organiser une semaine équilibrée", departmentId: null, contributors: ["alex", "darius"], priority: "Normale", dueDay: 7, status: "En attente", progress: 55, tasks: { week: 2, month: 3, completedWeek: 1, completedMonth: 2 }, project: false },
];

export const previewDepartmentActivity = [
  { agentId: "alex", text: "Audit préparé", when: "Il y a 12 min" },
  { agentId: "lina", text: "Contenu préparé", when: "Il y a 32 min" },
  { agentId: "darius", text: "Routine organisée", when: "Il y a 46 min" },
  { agentId: "nisha", text: "Objectif préparé", when: "Il y a 1 h" },
  { agentId: "naomi", text: "Sortie préparée", when: "Il y a 2 h" },
] as const satisfies readonly { agentId: PreviewDepartmentAgentId; text: string; when: string }[];

export const previewDepartmentBaseline = {
  week: { missions: 4, projects: 6, tasks: 27, execution: 85 },
  month: { missions: 3, projects: 5, tasks: 45, execution: 84 },
} as const;

export type PreviewDetailId = "alex" | "darius";
type DetailMission = Pick<PreviewDepartmentMission, "id" | "name" | "priority" | "dueDay" | "status" | "progress" | "project">;
type DetailTask = { name: string; dueDay: number; priority: PreviewDepartmentMission["priority"] };
export type PreviewDepartmentDetail = {
  responsibilities: readonly string[];
  metrics: readonly { label: string; value: string; change: string }[];
  missions: readonly DetailMission[];
  tasks: readonly DetailTask[];
  modules: readonly string[];
  tools: readonly string[];
  activity: readonly string[];
  alerts: readonly string[];
  conversation: readonly [string, string];
  crossMission: { name: string; objective: string; lead: PreviewDepartmentAgentId; contributors: readonly PreviewDepartmentAgentId[]; status: string };
};

const existingDetailMission = (id: string): DetailMission => {
  const mission = previewDepartmentMissions.find((item) => item.id === id);
  if (!mission) throw new Error(`Mission fictive introuvable : ${id}`);
  return mission;
};

export const previewDepartmentDetails: Record<PreviewDetailId, PreviewDepartmentDetail> = {
  alex: {
    responsibilities: ["Visibilité", "Acquisition", "SEO", "Campagnes", "Analyse"],
    metrics: [
      { label: "Trafic", value: "12 480", change: "+8 %" }, { label: "Impressions", value: "48 200", change: "+6 %" },
      { label: "Taux de clic", value: "3,2 %", change: "+0,4 pt" }, { label: "Coût par acquisition", value: "18 €", change: "−2 €" },
      { label: "Leads générés", value: "86", change: "+9" }, { label: "Conversion marketing", value: "4,1 %", change: "+0,3 pt" },
      { label: "Retour sur investissement publicitaire", value: "2,4 ×", change: "+0,2" },
    ],
    missions: [
      existingDetailMission("seo"),
      { id: "pub", name: "Campagne publicitaire", priority: "Haute", dueDay: 8, status: "En cours", progress: 65, project: true },
      { id: "acquisition", name: "Stratégie d’acquisition", priority: "Moyenne", dueDay: 14, status: "En attente", progress: 35, project: true },
      { id: "fiche", name: "Fiche Google Business Profile", priority: "Normale", dueDay: 10, status: "À valider", progress: 80, project: false },
      { id: "analyse", name: "Analyse de campagne", priority: "Moyenne", dueDay: 5, status: "Terminées", progress: 100, project: false },
    ],
    tasks: [
      { name: "Examiner les mots-clés", dueDay: 2, priority: "Haute" }, { name: "Préparer les annonces", dueDay: 3, priority: "Haute" },
      { name: "Analyser les audiences", dueDay: 4, priority: "Moyenne" }, { name: "Compléter la fiche locale", dueDay: 5, priority: "Normale" },
      { name: "Synthétiser la campagne", dueDay: 7, priority: "Moyenne" },
    ],
    modules: ["Stratégie marketing", "SEO", "Référencement local", "Acquisition", "Publicité", "Analyse concurrentielle", "Positionnement de marque", "Génération de leads"],
    tools: ["Analyse SEO", "Publicité numérique", "Google Business Profile"],
    activity: ["Audit SEO préparé", "Mots-clés examinés", "Campagne structurée", "Fiche locale préparée", "Synthèse rédigée"],
    alerts: ["Validation requise pour une campagne", "Une échéance fictive approche", "Ressource à planifier"],
    conversation: ["Peux-tu préparer une analyse de visibilité ?", "Voici une proposition fictive d’analyse et de priorités SEO."],
    crossMission: { name: "Campagne marketing", objective: "Préparer une campagne coordonnée.", lead: "alex", contributors: ["alex", "lina", "elena"], status: "À préparer" },
  },
  darius: {
    responsibilities: ["Sport", "Nutrition", "Sommeil", "Prévention", "Habitudes"],
    metrics: [
      { label: "Séances réalisées", value: "8", change: "+2" }, { label: "Progression des objectifs", value: "72 %", change: "+4 pts" },
      { label: "Régularité sportive", value: "3 / semaine", change: "+1" }, { label: "Habitudes suivies", value: "5", change: "+1" },
      { label: "Temps d’activité", value: "4 h", change: "+30 min" }, { label: "Progression des routines", value: "76 %", change: "+3 pts" },
    ],
    missions: [
      existingDetailMission("sport"),
      { id: "nutrition", name: "Programme nutritionnel", priority: "Moyenne", dueDay: 8, status: "En cours", progress: 55, project: true },
      { id: "entrainement", name: "Semaine d’entraînement", priority: "Normale", dueDay: 7, status: "À valider", progress: 75, project: true },
      { id: "sommeil", name: "Analyse du sommeil", priority: "Normale", dueDay: 11, status: "En attente", progress: 25, project: false },
      { id: "objectif", name: "Objectif de santé", priority: "Moyenne", dueDay: 4, status: "Terminées", progress: 100, project: false },
    ],
    tasks: [
      { name: "Préparer une routine", dueDay: 2, priority: "Moyenne" }, { name: "Organiser la semaine", dueDay: 3, priority: "Normale" },
      { name: "Planifier un temps de repos", dueDay: 4, priority: "Normale" }, { name: "Relire les objectifs", dueDay: 5, priority: "Moyenne" },
      { name: "Préparer un récapitulatif", dueDay: 7, priority: "Normale" },
    ],
    modules: ["Sport & Fitness", "Nutrition", "Sleep & Recovery", "Health Tracking", "Mental Wellness", "Preventive Care", "Health Planning"],
    tools: ["Apple Health", "Health Connect", "Montres", "Applications sportives", "Applications nutritionnelles"],
    activity: ["Routine préparée", "Semaine organisée", "Objectif relu", "Planning préparé", "Récapitulatif créé"],
    alerts: ["Validation requise pour une proposition", "Une échéance fictive approche", "Une tâche reste à planifier"],
    conversation: ["Peux-tu m’aider à reprendre une routine sportive ?", "Nous pourrions préparer progressivement une routine de bien-être fictive."],
    crossMission: { name: "Semaine équilibrée", objective: "Préparer une organisation équilibrée.", lead: "darius", contributors: ["darius", "alex"], status: "À préparer" },
  },
};
