import { AGENT_PROFILES, type AgentId } from "./agents";

export const agentPresentation: Record<
  AgentId,
  { name: string; firstName: string; portrait: string; icon: string; color: string }
> = {
  "marketing-seo": {
    name: "Marketing et SEO",
    firstName: AGENT_PROFILES["marketing-seo"].firstName,
    portrait: "/agents/alex.jpg?v=2",
    icon: "✦",
    color: "#C6A15B",
  },
  "content-creative": {
    name: "Contenu et création",
    firstName: AGENT_PROFILES["content-creative"].firstName,
    portrait: "/agents/lina.jpg?v=2",
    icon: "◈",
    color: "#8FA8D8",
  },
  "business-strategist": {
    name: "Stratégie commerciale",
    firstName: AGENT_PROFILES["business-strategist"].firstName,
    portrait: "/agents/marcus.jpg?v=2",
    icon: "⌘",
    color: "#B69AE8",
  },
  "sales-analytics": {
    name: "Ventes et analytique",
    firstName: AGENT_PROFILES["sales-analytics"].firstName,
    portrait: "/agents/elena.jpg?v=2",
    icon: "↗",
    color: "#65C79B",
  },
  "training-executive": {
    name: "Formation et direction",
    firstName: AGENT_PROFILES["training-executive"].firstName,
    portrait: "/agents/yanis.jpg?v=2",
    icon: "◎",
    color: "#D9A17D",
  },
  jarvis: {
    name: "Jarvis",
    firstName: AGENT_PROFILES.jarvis.firstName,
    portrait: "/agents/Jarvis.jpg?v=2",
    icon: "⌖",
    color: "#D3B778",
  },
};
