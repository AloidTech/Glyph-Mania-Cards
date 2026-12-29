import React from 'react';

/**
 * Handcrafted crisp pixel-art sky, sculpted clouds, stepped mountains,
 * grand arcane citadel with spires & aqueduct walls, cypress trees, and
 * rune-frieze ashlar stone courtyard for the Home Screen.
 * Preserves Glyph Mania's iconic bright, airy light-stone palette so the
 * title lockup and menu controls remain effortlessly readable.
 */
export const HomePixelBackdrop: React.FC = () => {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
      {/* Full-bleed Crisp Pixel Sky, Mountains, Clouds & Grand Arcane Citadel */}
      <svg
        className="absolute inset-x-0 top-0 w-full h-[89%] sm:h-[72%]"
        viewBox="0 0 480 260"
        preserveAspectRatio="xMidYMax slice"
      >
        <defs>
          {/* Subtle masonry brick texture for citadel towers */}
          <pattern id="home-citadel-brick" width="12" height="8" patternUnits="userSpaceOnUse">
            <rect width="12" height="8" fill="#dbe1eb" />
            <rect x="0" y="0" width="12" height="1" fill="#c7d0df" />
            <rect x="0" y="4" width="12" height="1" fill="#c7d0df" />
            <rect x="0" y="0" width="1" height="4" fill="#c7d0df" />
            <rect x="6" y="4" width="1" height="4" fill="#c7d0df" />
            <rect x="1" y="1" width="10" height="1" fill="#e9eef6" />
          </pattern>
        </defs>

        {/* Stepped Retro Pixel Daylight Sky Bands */}
        <rect x="0" y="0" width="480" height="58" fill="#e7eff9" />
        <rect x="0" y="58" width="480" height="48" fill="#eef4fb" />
        <rect x="0" y="106" width="480" height="56" fill="#f5f8fc" />
        <rect x="0" y="162" width="480" height="98" fill="#fbfcfe" />

        {/* Retro 2px Dither Seam Strips Between Sky Bands */}
        <g fill="#eef4fb">
          {Array.from({ length: 60 }, (_, i) => (
            <rect key={`d1-${i}`} x={i * 8} y={56} width="4" height="2" />
          ))}
        </g>
        <g fill="#f5f8fc">
          {Array.from({ length: 60 }, (_, i) => (
            <rect key={`d2-${i}`} x={i * 8 + 4} y={104} width="4" height="2" />
          ))}
        </g>

        {/* Subtle Sunlit Halo Disc (Upper-Right) */}
        <g>
          <rect x="366" y="24" width="44" height="32" fill="#fffdf5" opacity="0.45" />
          <rect x="374" y="30" width="28" height="20" fill="#ffffff" opacity="0.72" />
          <rect x="380" y="34" width="16" height="12" fill="#ffffff" />
        </g>

        {/* Distant Wispy High-Altitude Pixel Cloud Streaks */}
        <g fill="#ffffff" opacity="0.78">
          <rect x="18" y="96" width="54" height="3" />
          <rect x="28" y="93" width="28" height="3" />
          <rect x="184" y="76" width="48" height="3" />
          <rect x="196" y="73" width="22" height="3" />
          <rect x="394" y="94" width="64" height="3" />
          <rect x="412" y="91" width="26" height="3" />
        </g>

        {/* Sculpted Multi-Tone Retro Pixel Clouds (Gently Drifting) */}
        <g className="animate-pixel-cloud-drift">
          {/* Left Hero Cloud */}
          <g>
            <rect x="20" y="48" width="84" height="8" fill="#dce4f0" />
            <rect x="26" y="38" width="70" height="12" fill="#f7f9fc" />
            <rect x="36" y="28" width="40" height="12" fill="#ffffff" />
            <rect x="64" y="32" width="24" height="8" fill="#ffffff" />
            <rect x="14" y="44" width="16" height="6" fill="#eef3fa" />
            <rect x="94" y="44" width="14" height="6" fill="#eef3fa" />
          </g>

          {/* Mid-Left High Puff */}
          <g>
            <rect x="152" y="24" width="48" height="6" fill="#e1e8f3" />
            <rect x="158" y="18" width="36" height="8" fill="#ffffff" />
            <rect x="166" y="13" width="18" height="6" fill="#ffffff" />
          </g>

          {/* Right Hero Cloud */}
          <g>
            <rect x="318" y="64" width="96" height="8" fill="#dce4f0" />
            <rect x="326" y="52" width="78" height="14" fill="#f7f9fc" />
            <rect x="342" y="42" width="42" height="12" fill="#ffffff" />
            <rect x="376" y="46" width="24" height="8" fill="#ffffff" />
            <rect x="310" y="60" width="16" height="6" fill="#eef3fa" />
          </g>
        </g>

        {/* Distant Gliding Pixel Birds */}
        <g fill="#a3b1c6">
          <rect x="130" y="108" width="4" height="2" />
          <rect x="134" y="110" width="2" height="2" />
          <rect x="136" y="108" width="4" height="2" />

          <rect x="148" y="118" width="3" height="2" />
          <rect x="151" y="120" width="2" height="2" />
          <rect x="153" y="118" width="3" height="2" />

          <rect x="328" y="114" width="4" height="2" />
          <rect x="332" y="116" width="2" height="2" />
          <rect x="334" y="114" width="4" height="2" />
        </g>

        {/* Far Stepped Pixel Mountain Range (Pale Cool Mist + Sunlit Peaks) */}
        <g fill="#e4ebf5">
          {/* Far Left Peaks */}
          <rect x="0" y="204" width="110" height="56" />
          <rect x="8" y="188" width="84" height="18" />
          <rect x="22" y="172" width="52" height="18" />
          <rect x="34" y="160" width="26" height="14" />
          <rect x="40" y="152" width="14" height="10" fill="#f6f9fd" />

          {/* Far Center-Left Peak */}
          <rect x="92" y="196" width="96" height="64" />
          <rect x="108" y="180" width="62" height="18" />
          <rect x="122" y="166" width="34" height="16" />
          <rect x="130" y="158" width="18" height="10" fill="#f6f9fd" />

          {/* Far Center-Right Peak */}
          <rect x="284" y="196" width="104" height="64" />
          <rect x="302" y="178" width="66" height="20" />
          <rect x="318" y="162" width="36" height="18" />
          <rect x="326" y="152" width="18" height="12" fill="#f6f9fd" />

          {/* Far Right Peaks */}
          <rect x="376" y="204" width="104" height="56" />
          <rect x="394" y="186" width="80" height="20" />
          <rect x="412" y="170" width="46" height="18" />
          <rect x="424" y="160" width="22" height="12" fill="#f6f9fd" />
        </g>

        {/* Near Rolling Stepped Foothills */}
        <g fill="#d7e0ec">
          <rect x="0" y="228" width="150" height="32" />
          <rect x="0" y="216" width="88" height="14" />
          <rect x="12" y="206" width="44" height="12" />
          <rect x="330" y="228" width="150" height="32" />
          <rect x="390" y="216" width="90" height="14" />
          <rect x="420" y="206" width="48" height="12" />
        </g>

        {/* Sweeping Side Aqueduct & Fortified Curtain Walls */}
        <g>
          {/* Left Curtain Wall + Arches */}
          <rect x="102" y="216" width="82" height="44" fill="#d3dbe7" />
          <rect x="102" y="212" width="82" height="4" fill="#bec8d8" />
          <g fill="#dfe6f0">
            <rect x="106" y="208" width="8" height="4" />
            <rect x="122" y="208" width="8" height="4" />
            <rect x="138" y="208" width="8" height="4" />
            <rect x="154" y="208" width="8" height="4" />
            <rect x="170" y="208" width="8" height="4" />
          </g>
          {/* Arched openings */}
          <g fill="#a6b2c6">
            <rect x="114" y="234" width="12" height="26" />
            <rect x="116" y="230" width="8" height="4" />
            <rect x="138" y="234" width="12" height="26" />
            <rect x="140" y="230" width="8" height="4" />
            <rect x="162" y="234" width="12" height="26" />
            <rect x="164" y="230" width="8" height="4" />
          </g>

          {/* Right Curtain Wall + Arches */}
          <rect x="296" y="216" width="82" height="44" fill="#d3dbe7" />
          <rect x="296" y="212" width="82" height="4" fill="#bec8d8" />
          <g fill="#dfe6f0">
            <rect x="302" y="208" width="8" height="4" />
            <rect x="318" y="208" width="8" height="4" />
            <rect x="334" y="208" width="8" height="4" />
            <rect x="350" y="208" width="8" height="4" />
            <rect x="366" y="208" width="8" height="4" />
          </g>
          <g fill="#a6b2c6">
            <rect x="306" y="234" width="12" height="26" />
            <rect x="308" y="230" width="8" height="4" />
            <rect x="330" y="234" width="12" height="26" />
            <rect x="332" y="230" width="8" height="4" />
            <rect x="354" y="234" width="12" height="26" />
            <rect x="356" y="230" width="8" height="4" />
          </g>
        </g>

        {/* Left & Right Flank Watchtowers */}
        <g>
          {/* Left Flank Tower */}
          <rect x="86" y="190" width="22" height="70" fill="url(#home-citadel-brick)" />
          <rect x="82" y="184" width="30" height="6" fill="#c1cbdb" />
          <rect x="82" y="179" width="6" height="5" fill="#d5dce8" />
          <rect x="94" y="179" width="6" height="5" fill="#d5dce8" />
          <rect x="106" y="179" width="6" height="5" fill="#d5dce8" />
          {/* Pointed Pixel Roof */}
          <rect x="86" y="176" width="22" height="4" fill="#9eacc2" />
          <rect x="90" y="170" width="14" height="6" fill="#9eacc2" />
          <rect x="93" y="164" width="8" height="6" fill="#91a0b8" />
          <rect x="96" y="154" width="2" height="10" fill="#7c8aa3" />
          {/* Crimson Pennant */}
          <rect x="98" y="154" width="9" height="4" fill="#d62828" opacity="0.68" />
          <rect x="107" y="155" width="4" height="2" fill="#d62828" opacity="0.68" />
          {/* Arrow Slits */}
          <rect x="95" y="202" width="4" height="10" fill="#8896ae" />
          <rect x="95" y="224" width="4" height="10" fill="#8896ae" />

          {/* Right Flank Tower */}
          <rect x="372" y="190" width="22" height="70" fill="url(#home-citadel-brick)" />
          <rect x="368" y="184" width="30" height="6" fill="#c1cbdb" />
          <rect x="368" y="179" width="6" height="5" fill="#d5dce8" />
          <rect x="380" y="179" width="6" height="5" fill="#d5dce8" />
          <rect x="392" y="179" width="6" height="5" fill="#d5dce8" />
          <rect x="372" y="176" width="22" height="4" fill="#9eacc2" />
          <rect x="376" y="170" width="14" height="6" fill="#9eacc2" />
          <rect x="379" y="164" width="8" height="6" fill="#91a0b8" />
          <rect x="382" y="154" width="2" height="10" fill="#7c8aa3" />
          {/* Cobalt Pennant */}
          <rect x="384" y="154" width="9" height="4" fill="#1d4ed8" opacity="0.68" />
          <rect x="393" y="155" width="4" height="2" fill="#1d4ed8" opacity="0.68" />
          <rect x="381" y="202" width="4" height="10" fill="#8896ae" />
          <rect x="381" y="224" width="4" height="10" fill="#8896ae" />
        </g>

        {/* Grand Central Arcane Citadel (High Rear Spire + Twin Gatehouse Towers + Portcullis Gate) */}
        <g>
          {/* Rear High Central Keep Spire */}
          <rect x="220" y="142" width="40" height="118" fill="#d2dae7" />
          <rect x="216" y="136" width="48" height="6" fill="#bec8d9" />
          <rect x="216" y="131" width="8" height="5" fill="#d2dae7" />
          <rect x="230" y="131" width="8" height="5" fill="#d2dae7" />
          <rect x="244" y="131" width="8" height="5" fill="#d2dae7" />
          <rect x="256" y="131" width="8" height="5" fill="#d2dae7" />
          {/* Central Pointed Spire Roof */}
          <rect x="222" y="128" width="36" height="4" fill="#97a6bd" />
          <rect x="226" y="120" width="28" height="8" fill="#97a6bd" />
          <rect x="230" y="112" width="20" height="8" fill="#8b9ab2" />
          <rect x="234" y="104" width="12" height="8" fill="#8b9ab2" />
          <rect x="238" y="96" width="4" height="8" fill="#7e8ea8" />
          <rect x="239" y="84" width="2" height="12" fill="#6f7f98" />
          {/* Gold Citadel Pennant */}
          <rect x="241" y="84" width="12" height="5" fill="#d97706" opacity="0.72" />
          <rect x="253" y="85" width="5" height="3" fill="#d97706" opacity="0.72" />
          {/* Central High Window */}
          <rect x="235" y="154" width="10" height="16" fill="#8b9ab2" />
          <rect x="237" y="150" width="6" height="4" fill="#8b9ab2" />

          {/* Main Front Curtain Keep Wall */}
          <rect x="206" y="196" width="68" height="64" fill="url(#home-citadel-brick)" />
          <rect x="206" y="192" width="68" height="4" fill="#bec8d8" />
          <g fill="#dde4ef">
            <rect x="210" y="186" width="8" height="6" />
            <rect x="224" y="186" width="8" height="6" />
            <rect x="236" y="186" width="8" height="6" />
            <rect x="248" y="186" width="8" height="6" />
            <rect x="262" y="186" width="8" height="6" />
          </g>

          {/* Grand Arched Gatehouse + Portcullis Bars + Twin Warm Sconces */}
          <rect x="224" y="216" width="32" height="44" fill="#bac5d6" />
          <rect x="228" y="222" width="24" height="38" fill="#7c8aa3" />
          <rect x="232" y="218" width="16" height="4" fill="#7c8aa3" />
          {/* Portcullis Grille */}
          <g fill="#5b677d">
            <rect x="232" y="222" width="2" height="16" />
            <rect x="237" y="222" width="2" height="16" />
            <rect x="242" y="222" width="2" height="16" />
            <rect x="247" y="222" width="2" height="16" />
            <rect x="228" y="228" width="24" height="2" />
            <rect x="228" y="234" width="24" height="2" />
          </g>
          {/* Twin Subtle Lantern Sconces */}
          <rect x="219" y="228" width="3" height="5" fill="#f59e0b" opacity="0.72" />
          <rect x="258" y="228" width="3" height="5" fill="#f59e0b" opacity="0.72" />

          {/* Left Gatehouse Tower */}
          <rect x="182" y="168" width="26" height="92" fill="url(#home-citadel-brick)" />
          <rect x="178" y="162" width="34" height="6" fill="#bec8d8" />
          <rect x="178" y="156" width="7" height="6" fill="#d8e0ec" />
          <rect x="191" y="156" width="8" height="6" fill="#d8e0ec" />
          <rect x="205" y="156" width="7" height="6" fill="#d8e0ec" />
          <rect x="183" y="152" width="24" height="4" fill="#99a8bf" />
          <rect x="187" y="145" width="16" height="7" fill="#99a8bf" />
          <rect x="191" y="138" width="8" height="7" fill="#8b9ab2" />
          <rect x="194" y="128" width="2" height="10" fill="#72819b" />
          <rect x="196" y="128" width="10" height="4" fill="#d62828" opacity="0.72" />
          <rect x="193" y="182" width="4" height="12" fill="#8290a8" />
          <rect x="193" y="208" width="4" height="12" fill="#8290a8" />
          <rect x="182" y="200" width="26" height="3" fill="#c1cbdb" />

          {/* Right Gatehouse Tower */}
          <rect x="272" y="168" width="26" height="92" fill="url(#home-citadel-brick)" />
          <rect x="268" y="162" width="34" height="6" fill="#bec8d8" />
          <rect x="268" y="156" width="7" height="6" fill="#d8e0ec" />
          <rect x="281" y="156" width="8" height="6" fill="#d8e0ec" />
          <rect x="295" y="156" width="7" height="6" fill="#d8e0ec" />
          <rect x="273" y="152" width="24" height="4" fill="#99a8bf" />
          <rect x="277" y="145" width="16" height="7" fill="#99a8bf" />
          <rect x="281" y="138" width="8" height="7" fill="#8b9ab2" />
          <rect x="284" y="128" width="2" height="10" fill="#72819b" />
          <rect x="286" y="128" width="10" height="4" fill="#1d4ed8" opacity="0.72" />
          <rect x="283" y="182" width="4" height="12" fill="#8290a8" />
          <rect x="283" y="208" width="4" height="12" fill="#8290a8" />
          <rect x="272" y="200" width="26" height="3" fill="#c1cbdb" />
        </g>

        {/* Stylized Pixel Cypress Trees Tucked Along Ridge & Outer Courtyard */}
        <g>
          {[
            { x: 24, y: 232, h: 24 },
            { x: 42, y: 238, h: 18 },
            { x: 64, y: 234, h: 22 },
            { x: 118, y: 242, h: 16 },
            { x: 168, y: 240, h: 18 },
            { x: 304, y: 240, h: 18 },
            { x: 354, y: 242, h: 16 },
            { x: 406, y: 234, h: 22 },
            { x: 428, y: 238, h: 18 },
            { x: 448, y: 230, h: 26 },
          ].map((tree, idx) => (
            <g key={`cy-${idx}`}>
              <rect x={tree.x + 3} y={260 - 6} width="4" height="6" fill="#9aa4b0" />
              <rect
                x={tree.x}
                y={260 - 6 - Math.round(tree.h * 0.55)}
                width="10"
                height={Math.round(tree.h * 0.55)}
                fill={idx % 2 === 0 ? '#b7c7bf' : '#c2d0c8'}
              />
              <rect
                x={tree.x + 2}
                y={260 - 6 - tree.h}
                width="6"
                height={Math.round(tree.h * 0.55)}
                fill={idx % 2 === 0 ? '#c3d1ca' : '#ccd8d1'}
              />
            </g>
          ))}
        </g>

        {/* Outer Flanking Courtyard Stone Rune Obelisks (Visible on Wider Screens) */}
        <g>
          {/* Left Crimson-Tinted Obelisk */}
          <rect x="30" y="248" width="18" height="12" fill="#bac3d2" />
          <rect x="34" y="220" width="10" height="28" fill="#d3dae6" />
          <rect x="37" y="226" width="4" height="14" fill="#94a3b8" />
          <rect x="32" y="216" width="14" height="4" fill="#8b95a5" />
          <rect x="37" y="208" width="4" height="5" fill="#d62828" opacity="0.78" />

          {/* Right Cobalt-Tinted Obelisk */}
          <rect x="432" y="248" width="18" height="12" fill="#bac3d2" />
          <rect x="436" y="220" width="10" height="28" fill="#d3dae6" />
          <rect x="439" y="226" width="4" height="14" fill="#94a3b8" />
          <rect x="434" y="216" width="14" height="4" fill="#8b95a5" />
          <rect x="439" y="208" width="4" height="5" fill="#1d4ed8" opacity="0.78" />
        </g>
      </svg>

      {/* Detailed Ashlar Flagstone Ground Plane + Engraved Pixel-Rune Frieze */}
      <div className="absolute left-0 right-0 top-[89%] sm:top-[72%] bottom-0 bg-[#e6e9f0]">
        <svg className="w-full h-full" preserveAspectRatio="none">
          <defs>
            {/* Engraved Pixel-Rune Top Frieze Strip */}
            <pattern id="home-rune-frieze" width="32" height="14" patternUnits="userSpaceOnUse">
              <rect width="32" height="14" fill="#dce1eb" />
              <rect x="0" y="12" width="32" height="2" fill="#b4bece" />
              <rect x="0" y="2" width="32" height="2" fill="#f1f4f9" />
              <rect x="8" y="5" width="8" height="4" fill="#99a4b7" />
              <rect x="10" y="6" width="4" height="2" fill="#eef2f8" />
              <rect x="24" y="6" width="4" height="2" fill="#aeb8c9" />
            </pattern>
            {/* Interlocking Ashlar Flagstones + Subtle Bevels & Cracks */}
            <pattern id="home-ashlar-stones" width="96" height="48" patternUnits="userSpaceOnUse">
              <rect width="96" height="48" fill="#e6e9f0" />
              {/* Row 1 pavers */}
              <rect x="2" y="2" width="44" height="20" fill="#ebedf3" />
              <rect x="2" y="2" width="44" height="2" fill="#f6f8fc" />
              <rect x="48" y="2" width="46" height="20" fill="#e2e6ee" />
              <rect x="48" y="2" width="46" height="2" fill="#f3f5fa" />
              {/* Row 2 staggered pavers */}
              <rect x="2" y="26" width="22" height="20" fill="#e3e7ef" />
              <rect x="26" y="26" width="46" height="20" fill="#eceef4" />
              <rect x="26" y="26" width="46" height="2" fill="#f7f9fc" />
              <rect x="74" y="26" width="20" height="20" fill="#e5e8f0" />
              {/* Mortar lines */}
              <rect x="0" y="0" width="96" height="2" fill="#c7cedb" />
              <rect x="0" y="24" width="96" height="2" fill="#c7cedb" />
              <rect x="0" y="0" width="2" height="24" fill="#c7cedb" />
              <rect x="46" y="0" width="2" height="24" fill="#c7cedb" />
              <rect x="24" y="24" width="2" height="24" fill="#c7cedb" />
              <rect x="72" y="24" width="2" height="24" fill="#c7cedb" />
              {/* Subtle pixel speckles & cracks */}
              <rect x="14" y="10" width="4" height="4" fill="#c2cad8" />
              <rect x="64" y="14" width="8" height="2" fill="#c2cad8" />
              <rect x="44" y="34" width="4" height="4" fill="#c2cad8" />
              <rect x="82" y="36" width="6" height="2" fill="#c2cad8" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#home-ashlar-stones)" />
          <rect x="0" y="0" width="100%" height="14" fill="url(#home-rune-frieze)" />
        </svg>
      </div>

      {/* Crisp Signature Ink Horizon Line */}
      <div className="absolute left-0 right-0 top-[89%] sm:top-[72%] h-[4px] bg-[#111]" />
    </div>
  );
};

/**
 * Rich Panoramic 2D Pixel Sky + Layered Mountains + Grand Arcane Citadel
 * used as the 2D Fallback Parallax Sky in ArenaScene if WebGL is unavailable.
 */
export const ArenaFallbackSkySvg: React.FC = () => {
  return (
    <svg className="w-full h-full" viewBox="0 0 900 220" preserveAspectRatio="xMidYMax slice">
      <defs>
        <linearGradient id="fallback-sky-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2a1d17" />
          <stop offset="28%" stopColor="#523626" />
          <stop offset="60%" stopColor="#9c6e46" />
          <stop offset="85%" stopColor="#d6a36b" />
          <stop offset="100%" stopColor="#ead4b0" />
        </linearGradient>
        <radialGradient id="fallback-sun-halo" cx="73.5%" cy="22%" r="36%">
          <stop offset="0%" stopColor="#fff9e8" stopOpacity="1" />
          <stop offset="16%" stopColor="#fde4a9" stopOpacity="0.86" />
          <stop offset="38%" stopColor="#ebb86f" stopOpacity="0.44" />
          <stop offset="68%" stopColor="#b9834e" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#7c5234" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* Harmonious Blended Warm Dusk Sky Gradient */}
      <rect x="0" y="0" width="900" height="220" fill="url(#fallback-sky-grad)" />
      {/* Smooth Sun Atmospheric Scatter + Circular Sun Disc */}
      <rect x="0" y="0" width="900" height="220" fill="url(#fallback-sun-halo)" />
      <circle cx="662" cy="48" r="22" fill="#f7d794" opacity="0.42" />
      <circle cx="662" cy="48" r="14" fill="#fde9b4" opacity="0.88" />
      <circle cx="662" cy="48" r="9.5" fill="#fff9e8" />

      {/* Sculpted Multi-Tone Warm Parchment Pixel Clouds */}
      <g>
        {[
          { x: 40, y: 34, s: 1 },
          { x: 266, y: 52, s: 1.1 },
          { x: 514, y: 30, s: 1.05 },
          { x: 736, y: 54, s: 1 },
        ].map((cl, i) => (
          <g key={`fc-${i}`} transform={`translate(${cl.x},${cl.y}) scale(${cl.s})`}>
            <rect x="0" y="14" width="88" height="8" fill="#b69168" />
            <rect x="8" y="4" width="72" height="12" fill="#eddabf" />
            <rect x="20" y="-6" width="38" height="12" fill="#fbf4e4" />
            <rect x="52" y="-2" width="22" height="8" fill="#fbf4e4" />
          </g>
        ))}
      </g>

      {/* Distant Warm Umber-Slate Dusk Mountains */}
      <g fill="#5a4a3f">
        <rect x="0" y="166" width="214" height="54" />
        <rect x="30" y="146" width="128" height="22" />
        <rect x="62" y="130" width="60" height="18" />
        <rect x="236" y="170" width="144" height="50" />
        <rect x="268" y="152" width="80" height="20" />
        <rect x="526" y="168" width="154" height="52" />
        <rect x="560" y="148" width="86" height="22" />
        <rect x="696" y="162" width="204" height="58" />
        <rect x="738" y="142" width="122" height="22" />
        <rect x="772" y="126" width="54" height="18" />
      </g>
      {/* Sunlit Mountain Facets & Warm Ivory Peaks */}
      <g fill="#7a6554">
        <rect x="92" y="146" width="66" height="22" />
        <rect x="308" y="152" width="40" height="20" />
        <rect x="604" y="148" width="42" height="22" />
        <rect x="800" y="142" width="60" height="22" />
      </g>
      <g fill="#e9dac1">
        <rect x="74" y="130" width="36" height="10" />
        <rect x="68" y="138" width="16" height="6" />
        <rect x="292" y="152" width="32" height="8" />
        <rect x="588" y="148" width="32" height="8" />
        <rect x="782" y="126" width="34" height="10" />
        <rect x="776" y="134" width="16" height="6" />
      </g>

      {/* Rolling Warm Olive-Moss Terraced Foothills */}
      <g>
        <rect x="0" y="190" width="260" height="30" fill="#677647" />
        <rect x="0" y="190" width="260" height="6" fill="#7b8b56" />
        <rect x="640" y="190" width="260" height="30" fill="#677647" />
        <rect x="640" y="190" width="260" height="6" fill="#7b8b56" />
        <rect x="240" y="198" width="420" height="22" fill="#5a683d" />
        <rect x="240" y="198" width="420" height="4" fill="#6f7f4d" />
      </g>

      {/* Forest-Green Cypress Trees Flanking the Ridge */}
      <g>
        {[46, 74, 186, 224, 338, 554, 672, 708, 822, 852].map((cx, i) => (
          <g key={`fcy-${i}`}>
            <rect x={cx + 3} y="212" width="4" height="8" fill="#462b18" />
            <rect
              x={cx}
              y={i % 2 === 0 ? 192 : 196}
              width="10"
              height={i % 2 === 0 ? 20 : 16}
              fill={i % 2 === 0 ? '#2b5537' : '#356643'}
            />
            <rect
              x={cx + 2}
              y={i % 2 === 0 ? 182 : 188}
              width="6"
              height="12"
              fill={i % 2 === 0 ? '#356643' : '#40744e'}
            />
          </g>
        ))}
      </g>

      {/* Left (Crimson P1) & Right (Cobalt P2) Flank Watchtowers */}
      {[128, 742].map((tx, idx) => {
        const roofDark = idx === 0 ? '#7d1e1e' : '#183a7e';
        const roofMain = idx === 0 ? '#9f2a2a' : '#204ba0';
        const bannerColor = idx === 0 ? '#d62828' : '#1d4ed8';
        return (
          <g key={`ft-${idx}`}>
            {/* Sandstone Shaft + Dark Slate Plinth & Cornice */}
            <rect x={tx} y="152" width="22" height="68" fill="#c7b699" />
            <rect x={tx + 14} y="152" width="8" height="68" fill="#b6a385" />
            <rect x={tx - 2} y="206" width="26" height="14" fill="#586070" />
            <rect x={tx - 4} y="146" width="30" height="6" fill="#475063" />
            <rect x={tx} y="182" width="22" height="3" fill="#d49b2a" />
            {/* Colored Shingled Spire Roof */}
            <rect x={tx + 2} y="136" width="18" height="10" fill={roofMain} />
            <rect x={tx + 6} y="128" width="10" height="8" fill={roofDark} />
            <rect x={tx + 10} y="118" width="2" height="10" fill="#d49b2a" />
            <rect x={tx + 12} y="118" width="9" height="4" fill={bannerColor} />
            {/* Glowing Upper Window & Lower Arrow Slit */}
            <rect x={tx + 8} y="164" width="6" height="10" fill="#475063" />
            <rect x={tx + 9} y="165" width="4" height="8" fill={idx === 0 ? '#f59e0b' : '#38bdf8'} />
            <rect x={tx + 9} y="190" width="4" height="10" fill="#242933" />
          </g>
        );
      })}

      {/* Grand Center Arcane Citadel */}
      <g>
        {/* Side Arched Curtain Walls with Creeping Ivy */}
        <rect x="348" y="176" width="48" height="44" fill="#b6a385" />
        <rect x="348" y="172" width="48" height="4" fill="#475063" />
        <rect x="358" y="192" width="12" height="28" fill="#586070" />
        <rect x="374" y="180" width="10" height="18" fill="#3b7349" />
        <rect x="378" y="194" width="8" height="14" fill="#2f6b47" />

        <rect x="504" y="176" width="48" height="44" fill="#b6a385" />
        <rect x="504" y="172" width="48" height="4" fill="#475063" />
        <rect x="530" y="192" width="12" height="28" fill="#586070" />
        <rect x="514" y="180" width="10" height="16" fill="#3b7349" />
        <rect x="510" y="192" width="8" height="14" fill="#2f6b47" />

        {/* High Rear Keep (Sandstone + Royal Slate-Blue Roof + Gold Finial) */}
        <rect x="430" y="110" width="40" height="110" fill="#c7b699" />
        <rect x="456" y="110" width="14" height="110" fill="#b6a385" />
        <rect x="426" y="104" width="48" height="6" fill="#475063" />
        <rect x="430" y="138" width="40" height="3" fill="#d49b2a" />
        <rect x="434" y="92" width="32" height="12" fill="#2c4c7e" />
        <rect x="442" y="80" width="16" height="12" fill="#1f3963" />
        <rect x="449" y="68" width="2" height="12" fill="#d49b2a" />
        <rect x="451" y="68" width="11" height="4" fill="#d97706" />
        {/* Glowing Stained Glass Rose & Upper Lancet Windows */}
        <rect x="445" y="118" width="10" height="14" fill="#475063" />
        <rect x="447" y="120" width="6" height="10" fill="#f59e0b" />
        <rect x="446" y="146" width="8" height="8" fill="#38bdf8" />

        {/* Front Keep Wall + Oak Gatehouse + Wrought-Iron Portcullis + Amber Lanterns */}
        <rect x="418" y="162" width="64" height="58" fill="#d3c4aa" />
        <rect x="418" y="158" width="64" height="4" fill="#475063" />
        <rect x="418" y="172" width="64" height="3" fill="#d49b2a" />
        <rect x="434" y="180" width="32" height="40" fill="#586070" />
        <rect x="446" y="178" width="8" height="4" fill="#d49b2a" />
        <rect x="438" y="186" width="24" height="34" fill="#613c21" />
        {/* Wrought-Iron Portcullis Bars */}
        <g fill="#242933">
          <rect x="442" y="186" width="2" height="22" />
          <rect x="449" y="186" width="2" height="22" />
          <rect x="456" y="186" width="2" height="22" />
          <rect x="438" y="194" width="24" height="2" />
          <rect x="438" y="202" width="24" height="2" />
        </g>
        {/* Glowing Caged Lanterns */}
        <rect x="428" y="194" width="4" height="6" fill="#fde047" />
        <rect x="468" y="194" width="4" height="6" fill="#fde047" />

        {/* Left Gatehouse Tower (Warm Crimson Roof & Tapestry) */}
        <rect x="396" y="136" width="24" height="84" fill="#c7b699" />
        <rect x="412" y="136" width="8" height="84" fill="#b6a385" />
        <rect x="392" y="130" width="32" height="6" fill="#475063" />
        <rect x="396" y="166" width="24" height="3" fill="#d49b2a" />
        <rect x="398" y="120" width="20" height="10" fill="#9f2a2a" />
        <rect x="403" y="112" width="10" height="8" fill="#7d1e1e" />
        <rect x="407" y="106" width="2" height="6" fill="#d49b2a" />
        <rect x="405" y="146" width="6" height="12" fill="#475063" />
        <rect x="406" y="148" width="4" height="8" fill="#f59e0b" />
        <rect x="404" y="176" width="8" height="22" fill="#b91c1c" />
        <rect x="406" y="180" width="4" height="14" fill="#eab308" />

        {/* Right Gatehouse Tower (Deep Cobalt Roof & Tapestry) */}
        <rect x="480" y="136" width="24" height="84" fill="#c7b699" />
        <rect x="496" y="136" width="8" height="84" fill="#b6a385" />
        <rect x="476" y="130" width="32" height="6" fill="#475063" />
        <rect x="480" y="166" width="24" height="3" fill="#d49b2a" />
        <rect x="482" y="120" width="20" height="10" fill="#204ba0" />
        <rect x="487" y="112" width="10" height="8" fill="#183a7e" />
        <rect x="491" y="106" width="2" height="6" fill="#d49b2a" />
        <rect x="489" y="146" width="6" height="12" fill="#475063" />
        <rect x="490" y="148" width="4" height="8" fill="#38bdf8" />
        <rect x="488" y="176" width="8" height="22" fill="#1d4ed8" />
        <rect x="490" y="180" width="4" height="14" fill="#eab308" />
      </g>
    </svg>
  );
};
