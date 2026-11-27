import { useId } from "react";

export default function OsrLogo({ variant = "sidebar" }: { variant?: "sidebar" | "hero" | "loading" }) {
  const id = useId();
  const gold = `${id}-gold`;
  const glow = `${id}-glow`;
  const arc = `${id}-arc`;

  return (
    <svg className={`osr-logo osr-logo--${variant}`} viewBox="0 0 160 60" role="img" aria-label="OSR-AI">
      <defs>
        <linearGradient id={gold} x1="0" y1="0" x2=".8" y2="1">
          <stop stopColor="#f4e3ba" />
          <stop offset=".48" stopColor="#d7bb83" />
          <stop offset="1" stopColor="#a7824b" />
        </linearGradient>
        <radialGradient id={glow}>
          <stop stopColor="#e4c389" stopOpacity=".4" />
          <stop offset="1" stopColor="#c9a96e" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={arc}>
          <stop stopColor="#d9bc85" stopOpacity="0" />
          <stop offset=".48" stopColor="#f2d5a0" stopOpacity=".8" />
          <stop offset="1" stopColor="#c9a96e" stopOpacity="0" />
        </linearGradient>
      </defs>
      <ellipse cx="42" cy="27" rx="43" ry="25" fill={`url(#${glow})`} />
      <ellipse cx="41" cy="54" rx="43" ry="5" fill={`url(#${glow})`} />
      <path d="M7 53c15 4 41 4 61-1" fill="none" stroke={`url(#${arc})`} strokeWidth="1.2" />
      <path d="M5 25C16 9 44 3 77 9" fill="none" stroke={`url(#${arc})`} strokeWidth="1.5" />
      <path
        d="M34 17.5c-10.2 0-16.7 7.3-16.7 16.7S23.8 51 34 51s16.7-7.4 16.7-16.8S44.2 17.5 34 17.5Zm0 3.2c8 0 13 5.7 13 13.5s-5 13.6-13 13.6-13-5.8-13-13.6 5-13.5 13-13.5Z"
        fill={`url(#${gold})`}
        fillRule="evenodd"
      />
      <path d="M17 51.8 48.8 15.9l2.4 1.7L19.6 53Z" fill={`url(#${gold})`} />
      <g fill="none" stroke={`url(#${gold})`} strokeLinecap="round" strokeLinejoin="round">
        <path d="M74 22c-2.7-2.1-5.8-3.1-9.4-3.1-5.2 0-8.8 2.8-8.8 7 0 4 3.2 5.7 8.6 7 5.9 1.4 9.3 3.3 9.3 8s-4 8.1-9.7 8.1c-4.1 0-7.9-1.6-10.7-4" strokeWidth="2.4" />
        <path d="M81 49V19h10.2c6.3 0 9.8 3 9.8 8.1 0 5-3.5 8-9.8 8H81m10.5 0L102 49" strokeWidth="2.4" />
        <path d="M108 36h7m5 13 10-30 10 30m-16.5-9h13M147 19v30" strokeWidth="1.9" />
      </g>
    </svg>
  );
}
