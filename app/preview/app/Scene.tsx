export default function Scene() {
  return <div className="preview-scene" aria-hidden="true">
    <svg className="scene-waves" viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="gw" x1="0" x2="1">
          <stop offset="0" stopColor="#f2b24c" stopOpacity="0" />
          <stop offset=".5" stopColor="#ffd98a" stopOpacity=".7" />
          <stop offset="1" stopColor="#f2b24c" stopOpacity="0" />
        </linearGradient>
        <filter id="gb"><feGaussianBlur stdDeviation="3" /></filter>
      </defs>
      <path d="M-100 720 C 300 560, 700 820, 1100 600 S 1500 520, 1700 560" fill="none" stroke="url(#gw)" strokeWidth="2" filter="url(#gb)" />
      <path d="M-100 160 C 300 60, 700 260, 1100 120 S 1500 40, 1700 100" fill="none" stroke="url(#gw)" strokeWidth="1.5" filter="url(#gb)" />
    </svg>
  </div>;
}
