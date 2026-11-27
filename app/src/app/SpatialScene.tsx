import { useId } from "react";
import type { AgentId } from "@/lib/agents";

type SceneKind = "building" | "agents" | "departments" | "workspace" | "analytics" | "settings" | "missions";

/** Decorative architecture; operational information remains in the existing interface. */
export default function SpatialScene({ kind, symbol, agentId }: { kind: SceneKind; symbol?: string; agentId?: AgentId }) {
  const id = useId();
  const floor = `floor-${id}`;
  const wall = `wall-${id}`;
  return (
    <div className={`osr-spatial-scene osr-spatial-${kind}`} aria-hidden="true">
      <svg viewBox="0 0 400 240" fill="none" focusable="false">
        <defs>
          <linearGradient id={floor} x1="30" y1="110" x2="340" y2="230" gradientUnits="userSpaceOnUse">
            <stop stopColor="#283a5d" /><stop offset="1" stopColor="#10182d" />
          </linearGradient>
          <linearGradient id={wall} x1="100" y1="25" x2="310" y2="175" gradientUnits="userSpaceOnUse">
            <stop stopColor="#26395a" /><stop offset="1" stopColor="#10172b" />
          </linearGradient>
        </defs>
        <ellipse cx="204" cy="205" rx="157" ry="24" fill="#030610" opacity=".45" />
        <path d="M37 145 199 58l166 88-165 89z" fill="#080d1a" stroke="#b89964" strokeOpacity=".35" />
        <path d="M37 136 199 49l166 88v9l-165 89-163-90z" fill={`url(#${floor})`} stroke="#d3b778" strokeOpacity=".55" />
        <path d="M37 136 199 49l166 88-165 89z" fill={`url(#${floor})`} stroke="#d3b778" strokeOpacity=".45" />
        <path d="m75 157 162-87M115 179l162-87M155 201l162-87M78 114l163 88M119 92l163 88M159 70l163 88" stroke="#a294d0" strokeOpacity=".12" />
        {kind === "building" || kind === "departments" ? (
          <g>
            <path d="M68 117V71l128-68v46z" fill={`url(#${wall})`} stroke="#bca77d" strokeOpacity=".55" />
            <path d="M196 3 332 76v45L196 49z" fill="#111b31" stroke="#bca77d" strokeOpacity=".55" />
            <path d="m68 71 128-68 136 73-136 69z" fill="#2c3a5b" fillOpacity=".45" stroke="#d3b778" strokeOpacity=".35" />
            <path d="M196 49v96M132 83l128 69M263 85l-129 69" stroke="#d2b579" strokeOpacity=".55" />
            <path d="m80 108 47-25v-20L80 88zM143 74l39-21V34l-39 21zM213 34l39 21v19l-39-21zM270 65l48 26v19l-48-26z" fill="#a586e2" fillOpacity=".16" stroke="#c6a9f6" strokeOpacity=".4" />
            <path d="m112 120 18-9 20 11-18 10zM220 119l19-10 20 11-19 10zM151 149l18-10 20 11-18 10zM237 158l18-10 20 11-18 10z" fill="#c6a15b" fillOpacity=".55" stroke="#e5c992" strokeOpacity=".65" />
            <path d="m112 120v8l20 11v-7m88-13v8l20 11v-8m-89 19v8l20 11v-8m66-2v8l20 11v-8" stroke="#b99b68" strokeOpacity=".6" />
            {symbol && <text x="196" y="106" textAnchor="middle" fill="#e1ca9c" fontSize="18">{symbol}</text>}
          </g>
        ) : (
          <g>
            <path d="M75 116V47l126-43v74z" fill={`url(#${wall})`} stroke="#bca77d" strokeOpacity=".55" />
            <path d="M201 4 325 53v69L201 78z" fill="#111b31" stroke="#bca77d" strokeOpacity=".55" />
            <path d="m90 55 96-33v39L90 96z" fill="#8e72cd" fillOpacity=".1" stroke="#b69ae8" strokeOpacity=".5" />
            <path d="m103 61 70-24M103 72l52-18M103 83l38-13" stroke="#d3b778" strokeOpacity=".55" strokeWidth="2" />
            <path d="m216 25 94 37v40l-94-35z" fill="#080f21" stroke="#a88cdb" strokeOpacity=".65" />
            <path d="m227 42 70 27M227 51l44 17M227 60l58 22" stroke="#bba0ed" strokeOpacity=".45" strokeWidth="2" />
            {kind === "missions" ? (
              <g>
                <rect x="78" y="48" width="243" height="49" rx="5" fill="#090e1c" stroke="#c6a15b" strokeOpacity=".75" />
                <rect x="84" y="54" width="231" height="37" rx="3" fill="#151337" stroke="#9b68f5" strokeOpacity=".85" />
                <rect x="92" y="61" width="215" height="2" fill="#d3b778" fillOpacity=".9" />
                <path d="M99 84h25v-8h18v8h23v-14h18v14h23v-11h18v11h23v-17h18v17h22" stroke="#a9d3df" strokeWidth="2" strokeLinejoin="round" />
                <path d="M99 75h25m18 9h23m18-14h18m23 14h23m18-17h18" stroke="#9b68f5" strokeOpacity=".65" />
                <circle cx="308" cy="62" r="3" fill="#d9b96f" />
                <text x="199" y="52" textAnchor="middle" fill="#f4f0e7" fontSize="7" letterSpacing="2">MISSION CONTROL · LIVE</text>

                <path d="m120 142 72-37 84 44-72 39z" fill="#3a2f42" stroke="#ead19a" strokeWidth="1.4" />
                <path d="m120 142 72-37 84 44-72 39z" fill="#b18a58" fillOpacity=".12" />
                <path d="M120 142v11l84 44v-9m72-39v9l-72 39" fill="#171a2b" stroke="#c6a15b" strokeOpacity=".8" />
                <path d="m132 147 60-31m-47 43 60-31m-32 43 60-31m-14-24 60 31m-73-18 60 31" stroke="#d6b875" strokeOpacity=".22" />
                <ellipse cx="204" cy="157" rx="48" ry="24" fill="#9b68f5" fillOpacity=".10" />

                {[
                  [111, 124, 0],
                  [296, 126, 180],
                  [132, 190, 0],
                  [276, 191, 180],
                ].map(([cx, cy, rotation], index) => (
                  <g key={index} transform={`rotate(${rotation} ${cx} ${cy})`}>
                    <ellipse cx={cx} cy={cy + 5} rx="10" ry="5" fill="#050713" opacity=".75" />
                    <rect x={cx - 7} y={cy - 9} width="14" height="18" rx="5" fill="#2b3047" stroke="#c6a15b" strokeOpacity=".75" />
                    <rect x={cx - 10} y={cy - 12} width="20" height="5" rx="2" fill="#171d38" stroke="#9b68f5" strokeOpacity=".5" />
                  </g>
                ))}

                <g>
                  <rect x="168" y="112" width="72" height="31" rx="4" fill="#0b1022" stroke="#c6a15b" strokeOpacity=".85" />
                  <rect x="174" y="118" width="60" height="19" rx="2" fill="#241c3f" stroke="#9b68f5" strokeOpacity=".75" />
                  <path d="M180 132l9-5 8 3 10-8 9 5 12-10" stroke="#d4c4a3" strokeWidth="1.5" />
                  <circle cx="228" cy="117" r="2" fill="#c6a15b" />
                </g>

                <g>
                  <path d="M66 181v-35l17-9v35z" fill="#26314a" stroke="#c6a15b" strokeOpacity=".5" />
                  <path d="M317 181v-35l17-9v35z" fill="#26314a" stroke="#c6a15b" strokeOpacity=".5" />
                  <circle cx="74" cy="150" r="4" fill="#9b68f5" />
                  <circle cx="325" cy="150" r="4" fill="#d3b778" />
                  <path d="M74 150v-27m251 27v-27" stroke="#d3b778" strokeWidth="2" />
                </g>
              </g>
            ) : (
              <path d="m123 141 75-38 78 40-75 40z" fill="#b39766" stroke="#e8d0a1" strokeOpacity=".8" />
            )}
            <path d="M123 141v9l78 42v-9m75-40v9l-75 40" fill="#493e3a" stroke="#d3b778" strokeOpacity=".5" />
            <path d="m170 122 22-11 25 13-22 11z" fill="#182944" stroke="#c0a3ed" />
            <path d="M174 120v-20l18-9v20z" fill="#10192e" stroke="#b69ae8" />
            <path d="M139 169v22m56 2v22m62-51v22" stroke="#d3b778" strokeOpacity=".6" strokeWidth="3" />
            <circle cx="115" cy="141" r="7" fill="#a98dcc" fillOpacity=".5" />
            <circle cx="277" cy="142" r="7" fill="#a98dcc" fillOpacity=".5" />
            {symbol && <text x="258" y="67" textAnchor="middle" fill="#e1ca9c" fontSize="19">{symbol}</text>}
            {agentId && <g className={`osr-office-detail-${agentId}`} stroke="#e1ca9c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {agentId === "marketing-seo" && <g>
                <circle cx="113" cy="71" r="9" /><path d="m120 77 9 9" />
              </g>}
              {agentId === "content-creative" && <g>
                <path d="m104 82 5-12 15-15 5 5-15 15-10 7zM109 70l5 5M119 60l5 5" />
              </g>}
              {agentId === "business-strategist" && <g>
                <rect x="106" y="55" width="10" height="9" /><rect x="100" y="76" width="10" height="9" />
                <rect x="119" y="70" width="10" height="9" /><path d="M111 64v8m-6 4v-4h19v-2" />
              </g>}
              {agentId === "sales-analytics" && <g>
                <path d="M101 59h29v23h-29zM101 67h29M111 67v15M121 67v15" />
              </g>}
              {agentId === "training-executive" && <g>
                <path d="M115 62c-5-4-10-4-15-3v20c5-1 10-1 15 3m0-20c5-4 10-4 15-3v20c-5-1-10-1-15 3zm0 0v20" />
              </g>}
              {agentId === "jarvis" && <g>
                <circle cx="115" cy="70" r="5" /><circle cx="101" cy="60" r="3" /><circle cx="129" cy="60" r="3" />
                <circle cx="101" cy="82" r="3" /><circle cx="129" cy="82" r="3" />
                <path d="m105 62 6 5m8 0 6-5m-20 18 6-6m8 0 6 6" />
              </g>}
            </g>}
          </g>
        )}
      </svg>
      <div className="osr-spatial-object">
        <span className="osr-spatial-object-top" />
        <span className="osr-spatial-object-front" />
        <span className="osr-spatial-object-side" />
      </div>
    </div>
  );
}
