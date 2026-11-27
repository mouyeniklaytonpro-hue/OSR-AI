"use client";

export default function MissionRoom() {
  return <svg className="mc-room-art" viewBox="0 0 920 540" role="img"
    aria-label="Illustration d’une salle de commandement, table centrale et écrans décoratifs">
    <defs>
      <linearGradient id="mc-wall" x2="0" y2="1"><stop stopColor="#171429" /><stop offset="1" stopColor="#080a15" /></linearGradient>
      <linearGradient id="mc-floor" x2=".8" y2="1"><stop stopColor="#28203b" /><stop offset="1" stopColor="#090c18" /></linearGradient>
      <linearGradient id="mc-table" x2="0" y2="1"><stop stopColor="#372e42" /><stop offset="1" stopColor="#0d0e18" /></linearGradient>
      <linearGradient id="mc-screen" x2="1" y2="1"><stop stopColor="#140c2b" /><stop offset=".5" stopColor="#30204c" /><stop offset="1" stopColor="#100d22" /></linearGradient>
      <radialGradient id="mc-glow"><stop stopColor="#a861ed" stopOpacity=".4" /><stop offset="1" stopColor="#7d35d1" stopOpacity="0" /></radialGradient>
      <filter id="mc-soft"><feGaussianBlur stdDeviation="11" /></filter>
      <pattern id="mc-grid" width="25" height="25" patternUnits="userSpaceOnUse"><path d="M25 0H0V25" fill="none" stroke="#b285dd" strokeOpacity=".16" /></pattern>
    </defs>
    <rect width="920" height="540" fill="#080914" />
    <path d="M0 0H920V340L460 450 0 340Z" fill="url(#mc-wall)" />
    <path d="M0 350L460 270 920 350V540H0Z" fill="url(#mc-floor)" />
    <ellipse cx="460" cy="370" rx="340" ry="130" fill="url(#mc-glow)" />
    <g fill="none" stroke="#c6a15b" opacity=".58">
      <path d="M0 334L460 255 920 334M0 347L460 269 920 347" />
      <path d="M68 0V320M852 0V320M80 0V319M840 0V319" strokeWidth="3" />
      <path d="M0 466L460 272 920 466M165 540L460 272 755 540M0 401H920M0 480H920" opacity=".25" />
    </g>
    <path d="M116 25H804V245H116Z" fill="#080913" stroke="#b49760" strokeWidth="4" />
    <path d="M127 36H793V234H127Z" fill="url(#mc-screen)" stroke="#9e62e4" strokeOpacity=".8" strokeWidth="2" />
    <path d="M127 36H793V234H127Z" fill="url(#mc-grid)" />
    <g fill="#c19cf6" opacity=".85">
      <path d="M257 82l32-15 33 4 11 11 27 3-6 15-18 4-5 15-15 4-7 17-11-3-7-18-15-6-5-13-19-3z" />
      <path d="M332 135l18 6 13 19-4 19-14 21-5 16-10-12-2-26-8-17z" />
      <path d="M414 91l19-12 22 4 8 10-10 8-20-4-7 8-12-4z" />
      <path d="M433 115l18-11 20 4 11 18-5 28-17 26-9-5-6-22-12-15z" />
      <path d="M462 83l38-14 51 3 19 10 41 2 19 14-13 12-29-3-13 12-28-2-12 13-22-5-7-12-26 4-14-12z" />
      <path d="M584 153l25-5 19 13 2 12-17 8-23-8z" />
      <path d="M642 104l9-6 8 10-4 10zM635 139l8 3 3 10-7 2z" />
    </g>
    <g fill="none" stroke="#d4b8ff" strokeOpacity=".45">
      <ellipse cx="460" cy="130" rx="205" ry="75" /><ellipse cx="460" cy="130" rx="115" ry="75" />
      <path d="M255 130H665M460 55V205M280 100H640M280 160H640" />
    </g>
    <g>
      <path d="M10 109L104 83V251L10 274Z" fill="#0b0b17" stroke="#b39764" strokeWidth="3" />
      <path d="M19 116L94 96V235L19 255Z" fill="url(#mc-screen)" stroke="#a366ed" />
      <path d="M29 161L45 150 56 160 71 136 84 143M28 211L84 196" fill="none" stroke="#bf8dff" strokeWidth="3" />
      <path d="M816 83L910 109V274L816 251Z" fill="#0b0b17" stroke="#b39764" strokeWidth="3" />
      <path d="M826 96L901 116V255L826 235Z" fill="url(#mc-screen)" stroke="#a366ed" />
      <circle cx="864" cy="158" r="22" fill="none" stroke="#aa70ed" strokeWidth="6" />
      <path d="M836 199L892 213M836 211L892 224" stroke="#d2a7f9" opacity=".7" />
    </g>
    <path d="M279 305Q460 250 641 305L703 397Q460 458 217 397Z" fill="#8a56bb" opacity=".22" filter="url(#mc-soft)" />
    <path d="M251 339L669 339 697 404Q460 469 223 404Z" fill="#0a0b13" stroke="#9e8154" strokeWidth="3" />
    <ellipse cx="460" cy="342" rx="238" ry="80" fill="url(#mc-table)" stroke="#d3b77b" strokeWidth="4" />
    <ellipse cx="460" cy="338" rx="218" ry="64" fill="none" stroke="#a66de2" strokeWidth="2" />
    <ellipse cx="460" cy="340" rx="95" ry="27" fill="#171323" stroke="#c6a15b" strokeWidth="2" />
    <text x="460" y="346" textAnchor="middle" fill="#e6c984" fontFamily="Arial, sans-serif" fontSize="22" fontWeight="bold" letterSpacing="3">OSR-AI</text>
    <g fill="#17121f" stroke="#aa8a60" strokeWidth="2">
      <path d="M197 289q-18-11-27 4l-3 32q14 15 36 4l7-21zM261 253q-15-12-28 1l-5 29q12 13 31 8l12-21zM359 235q-14-15-29-3l-6 27q13 13 33 10l10-17z" />
      <path d="M723 289q18-11 27 4l3 32q-14 15-36 4l-7-21zM659 253q15-12 28 1l5 29q-12 13-31 8l-12-21zM561 235q14-15 29-3l6 27q-13 13-33 10l-10-17z" />
      <path d="M226 420q-15-8-23 6l6 30q17 12 35 0l-2-22zM325 454q-15-8-23 6l6 30q17 12 35 0l-2-22zM430 466q-15-8-23 6l6 30q17 12 35 0l-2-22z" />
      <path d="M694 420q15-8 23 6l-6 30q-17 12-35 0l2-22zM595 454q15-8 23 6l-6 30q-17 12-35 0l2-22zM490 466q15-8 23 6l-6 30q-17 12-35 0l2-22z" />
    </g>
    <path d="M125 27H795" stroke="#e6bd77" strokeWidth="3" opacity=".85" />
    <path d="M128 235H792" stroke="#c87af1" strokeWidth="3" opacity=".8" />
  </svg>;
}
