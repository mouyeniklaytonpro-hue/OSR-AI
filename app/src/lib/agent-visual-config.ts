export const agentVisualConfig = {
  jarvis: {
    name: "Jarvis",
    role: "OSR-AI Core",
    division: null,
    color: "#F8EBCD",
    available: true,
  },
  "marketing-seo": {
    name: "Alex",
    role: "Marketing & SEO",
    division: "Work Support",
    color: "#E5A413",
    available: true,
  },
  "content-creative": {
    name: "Lina",
    role: "Contenu & Création",
    division: "Work Support",
    color: "#2F6BFF",
    available: true,
  },
  "business-strategist": {
    name: "Marcus",
    role: "Stratégie commerciale",
    division: "Work Support",
    color: "#7B4DFF",
    available: true,
  },
  "sales-analytics": {
    name: "Elena",
    role: "Ventes & Analytique",
    division: "Work Support",
    color: "#08C979",
    available: true,
  },
  "training-executive": {
    name: "Yanis",
    role: "Formation & Direction",
    division: "Work Support",
    color: "#BF5B2C",
    available: true,
  },
  darius: {
    name: "Darius",
    role: "Santé & Bien-être",
    division: "Life Support",
    color: "#0F5F4A",
    available: false,
  },
  nisha: {
    name: "Nisha",
    role: "Finance & Patrimoine",
    division: "Life Support",
    color: "#7A2A5E",
    available: false,
  },
  kaito: {
    name: "Kaito",
    role: "Conciergerie & Quotidien",
    division: "Life Support",
    color: "#8FB8D8",
    available: false,
  },
  naomi: {
    name: "Naomi",
    role: "Loisirs, Voyages & Expériences",
    division: "Life Support",
    color: "#F26B6B",
    available: false,
  },
} as const;

export type VisualAgentId = keyof typeof agentVisualConfig;
