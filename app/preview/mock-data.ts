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
