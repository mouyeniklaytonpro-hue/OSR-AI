export const previewOverview = {
  agents: [
    { id: "marketing-seo", name: "Alex", role: "Marketing & SEO", photo: "/agents/alex.jpg", tone: "gold" },
    { id: "content-creative", name: "Lina", role: "Contenu & Création", photo: "/agents/lina.jpg", tone: "blue" },
    { id: "business-strategist", name: "Marcus", role: "Stratégie commerciale", photo: "/agents/marcus.jpg", tone: "violet" },
    { id: "sales-analytics", name: "Elena", role: "Ventes & Analytique", photo: "/agents/elena.jpg", tone: "green" },
    { id: "training-executive", name: "Yanis", role: "Formation & Direction", photo: "/agents/yanis.jpg", tone: "copper" },
  ],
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
  tasks: [
    { label: "Valider le plan de contenu", done: true },
    { label: "Analyser les leads immobiliers", done: false },
    { label: "Finaliser la campagne automobile", done: false },
    { label: "Préparer la formation d’équipe", done: false },
  ],
  agenda: [
    { time: "10:00", title: "Réunion stratégique", detail: "60 min · En ligne", color: "#f2b24c" },
    { time: "14:00", title: "Suivi performance", detail: "45 min", color: "#ad89ec" },
    { time: "17:00", title: "Préparation de campagne", detail: "30 min", color: "#3ddc84" },
  ],
  suggestions: ["Analyser mes performances", "Préparer une campagne marketing", "Générer du contenu", "Optimiser mes ventes"],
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
