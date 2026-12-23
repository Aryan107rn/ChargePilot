/**
 * Architectural perspective wireframe EV charging canopy illustration.
 * Adapts automatically to Light & Dark theme tokens via CSS variables,
 * draws itself smoothly on mount, and animates gold energy pulses to the pedestals.
 */
export function StationCanopyWireframe({
  parallaxX = 0,
  parallaxY = 0,
}: {
  parallaxX?: number;
  parallaxY?: number;
}) {
  return (
    <svg
      viewBox="0 0 1120 420"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="pointer-events-none h-full w-full select-none transition-transform duration-300 ease-out"
      style={{
        transform: `translate3d(${parallaxX}px, ${parallaxY}px, 0)`,
      }}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="cpCanopyGlow" cx="52%" cy="35%" r="55%">
          <stop offset="0%" stopColor="var(--cp-wire-beam)" stopOpacity="0.16" />
          <stop offset="100%" stopColor="var(--cp-wire-beam)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="cpRoofShade" x1="180" y1="30" x2="960" y2="140" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--cp-wire-fill)" stopOpacity="0.95" />
          <stop offset="55%" stopColor="var(--cp-wire-fill)" stopOpacity="0.45" />
          <stop offset="100%" stopColor="var(--cp-wire-fill)" stopOpacity="0.08" />
        </linearGradient>
        <linearGradient id="cpEdgeFade" x1="0" y1="0" x2="1120" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="white" stopOpacity="0" />
          <stop offset="12%" stopColor="white" stopOpacity="1" />
          <stop offset="88%" stopColor="white" stopOpacity="1" />
          <stop offset="100%" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <mask id="cpSoftEdgeMask">
          <rect width="1120" height="420" fill="url(#cpEdgeFade)" />
        </mask>
      </defs>

      <g mask="url(#cpSoftEdgeMask)">
        {/* Subtle ambient canopy light pool */}
        <ellipse cx="560" cy="180" rx="440" ry="170" fill="url(#cpCanopyGlow)" />

        {/* Perspective ground grid lines */}
        <g stroke="var(--cp-wire-stroke-dim)" strokeWidth="1">
          <line x1="120" y1="352" x2="1030" y2="352" />
          <line x1="210" y1="364" x2="960" y2="364" />
          <line x1="160" y1="352" x2="290" y2="318" />
          <line x1="340" y1="352" x2="430" y2="318" />
          <line x1="560" y1="352" x2="560" y2="318" />
          <line x1="780" y1="352" x2="700" y2="318" />
          <line x1="960" y1="352" x2="835" y2="318" />
        </g>

        {/* Right glass station pavilion backdrop */}
        <g stroke="var(--cp-wire-stroke-dim)" strokeWidth="1.2" fill="var(--cp-wire-fill)" fillOpacity="0.35">
          <polygon points="695,148 1005,165 1005,340 695,332" />
          <line x1="755" y1="152" x2="755" y2="334" />
          <line x1="815" y1="155" x2="815" y2="335" />
          <line x1="875" y1="158" x2="875" y2="337" />
          <line x1="935" y1="161" x2="935" y2="338" />
          <line x1="695" y1="242" x2="1005" y2="250" />
        </g>

        {/* Slanted canopy roof outer shell */}
        <g stroke="var(--cp-wire-stroke)" strokeWidth="1.5">
          <polygon
            points="160,92 528,16 998,64 975,112 526,64 185,134"
            fill="url(#cpRoofShade)"
            className="cp-wire-draw"
            style={{ ['--dash-len' as string]: '2200' }}
          />
          {/* Inner fascia bevel */}
          <polyline
            points="185,134 526,64 975,112"
            strokeWidth="1.8"
            className="cp-wire-draw"
            style={{ ['--dash-len' as string]: '950' }}
          />
          {/* Roof soffit perspective slats */}
          <g stroke="var(--cp-wire-stroke-dim)" strokeWidth="1">
            <line x1="255" y1="138" x2="545" y2="80" />
            <line x1="305" y1="146" x2="590" y2="90" />
            <line x1="355" y1="154" x2="640" y2="98" />
            <line x1="405" y1="162" x2="690" y2="106" />
            <line x1="455" y1="170" x2="740" y2="114" />
            <line x1="510" y1="174" x2="800" y2="122" />
            <line x1="570" y1="176" x2="860" y2="128" />
            <line x1="635" y1="176" x2="915" y2="134" />
            <line x1="220" y1="128" x2="945" y2="148" />
          </g>
        </g>

        {/* Left wing sweeping structural arch */}
        <g stroke="var(--cp-wire-stroke)" strokeWidth="1.6">
          <path
            d="M172,135 L186,336 L252,336 L246,162 C246,148 258,136 274,134 L420,114 L420,336"
            fill="var(--cp-wire-fill)"
            fillOpacity="0.28"
            className="cp-wire-draw"
            style={{ ['--dash-len' as string]: '1300' }}
          />
          <rect
            x="252"
            y="162"
            width="136"
            height="148"
            rx="16"
            fill="none"
            stroke="var(--cp-wire-stroke)"
            strokeWidth="1.4"
          />
        </g>

        {/* Twin central ribbed canopy columns */}
        <g stroke="var(--cp-wire-stroke)" strokeWidth="1.4" fill="var(--cp-wire-pedestal)">
          {/* Column 1 */}
          <polygon points="484,78 518,74 518,342 484,346" />
          <polygon points="518,74 544,79 544,344 518,342" fill="var(--cp-wire-fill)" />
          <line x1="494" y1="77" x2="494" y2="345" stroke="var(--cp-wire-stroke-dim)" />
          <line x1="506" y1="75" x2="506" y2="343" stroke="var(--cp-wire-stroke-dim)" />
          <polygon points="476,342 522,339 552,343 552,352 476,352" fill="var(--cp-wire-fill)" />

          {/* Column 2 */}
          <polygon points="622,86 650,83 650,339 622,342" />
          <polygon points="650,83 672,88 672,341 650,339" fill="var(--cp-wire-fill)" />
          <line x1="636" y1="84" x2="636" y2="340" stroke="var(--cp-wire-stroke-dim)" />
          <polygon points="616,338 654,336 678,340 678,348 616,348" fill="var(--cp-wire-fill)" />
        </g>

        {/* Four sleek DC Fast Charging Pedestals */}
        <ChargerPedestal x={324} y={222} scale={0.94} delay="0s" />
        <ChargerPedestal x={412} y={232} scale={0.86} delay="0.6s" />
        <ChargerPedestal x={556} y={234} scale={0.88} delay="1.2s" />
        <ChargerPedestal x={662} y={228} scale={0.92} delay="1.8s" />

        {/* Animated gold energy pulse travelling along main roof fascia & down into bays */}
        <g stroke="var(--cp-wire-beam)" strokeWidth="2.2" strokeLinecap="round" fill="none">
          <polyline
            points="185,134 526,64 975,112"
            className="cp-energy-flow"
            opacity="0.85"
          />
          <line
            x1="502"
            y1="76"
            x2="502"
            y2="340"
            className="cp-energy-flow"
            style={{ animationDelay: '0.8s' }}
          />
          <line
            x1="636"
            y1="86"
            x2="636"
            y2="338"
            className="cp-energy-flow"
            style={{ animationDelay: '1.6s' }}
          />
        </g>
      </g>
    </svg>
  );
}

function ChargerPedestal({
  x,
  y,
  scale = 1,
  delay,
}: {
  x: number;
  y: number;
  scale?: number;
  delay: string;
}) {
  return (
    <g
      transform={`translate(${x}, ${y}) scale(${scale})`}
      stroke="var(--cp-wire-stroke)"
      strokeWidth="1.4"
    >
      {/* Plinth shadow */}
      <ellipse cx="26" cy="134" rx="28" ry="6" fill="var(--cp-wire-fill)" stroke="none" />
      {/* Body */}
      <rect x="4" y="8" width="44" height="122" rx="8" fill="var(--cp-wire-pedestal)" />
      <rect x="10" y="18" width="32" height="106" rx="5" fill="var(--cp-wire-fill)" stroke="var(--cp-wire-stroke-dim)" />
      {/* Display screen recess */}
      <rect x="15" y="34" width="22" height="30" rx="3" fill="var(--cp-canvas)" stroke="var(--cp-wire-stroke)" />
      {/* Pulsing gold status LED strip */}
      <line
        x1="15"
        y1="24"
        x2="37"
        y2="24"
        stroke="var(--cp-wire-beam)"
        strokeWidth="2.8"
        strokeLinecap="round"
        className="cp-glow-dot"
        style={{ animationDelay: delay }}
      />
      {/* Charging gun cable loop */}
      <path
        d="M48,54 C58,60 58,92 48,108"
        fill="none"
        stroke="var(--cp-wire-stroke)"
        strokeWidth="1.8"
      />
      {/* Base */}
      <rect x="0" y="126" width="52" height="9" rx="2" fill="var(--cp-wire-fill)" />
    </g>
  );
}
