import type { CSSProperties } from "react";
import { agentVisualConfig, type VisualAgentId } from "../lib/agent-visual-config";
import styles from "./SphereAvatar.module.css";

type SphereSize = "xs" | "sm" | "md" | "lg" | "xl" | "hero";

const sizes: Record<SphereSize, number> = {
  xs: 32,
  sm: 48,
  md: 72,
  lg: 112,
  xl: 176,
  hero: 220,
};

export default function SphereAvatar({
  agentId,
  size = "md",
  glow = false,
  active = false,
  muted = false,
  label = false,
}: {
  agentId: VisualAgentId;
  size?: SphereSize;
  glow?: boolean;
  active?: boolean;
  muted?: boolean;
  label?: boolean;
}) {
  const agent = agentVisualConfig[agentId];
  const diameter = sizes[size] * (agentId === "jarvis" ? 1.2 : 1);
  const description = `${agent.name}, ${agent.role}${agent.available ? "" : ", bientôt disponible"}`;
  const sphereStyle: CSSProperties & { "--sphere-color": string; "--sphere-diameter": string } = {
    "--sphere-color": agent.color,
    "--sphere-diameter": `${diameter}px`,
  };

  return (
    <span className={styles.avatar}>
      <span
        className={[
          styles.sphere,
          agentId === "jarvis" && styles.jarvis,
          agentId === "jarvis" && size === "hero" && styles.jarvisHero,
          (agentId === "jarvis" || agentId === "kaito") && styles.light,
          glow && styles.glow,
          active && styles.active,
          muted && styles.muted,
        ].filter(Boolean).join(" ")}
        style={sphereStyle}
        role="img"
        aria-label={description}
      >
        <svg className={styles.symbol} viewBox="0 0 64 64" aria-hidden="true">
          <title>Ø</title>
          <circle cx="32" cy="32" r="20" />
          <path d="M12 52 52 12" />
        </svg>
      </span>
      {label && (
        <span className={styles.label}>
          <strong>{agent.name}</strong>
          <span>{agent.role}</span>
          {!agent.available && <span className={styles.availability}>Bientôt disponible</span>}
        </span>
      )}
    </span>
  );
}
