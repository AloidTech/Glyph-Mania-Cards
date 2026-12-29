import React, { useId } from 'react';
import { getStabilityCrackMeta } from '../engine/sigilRegistry';

interface StabilityCrackOverlayProps {
  stabilityPercent: number;
  variant: 'card' | 'banner';
  inverted?: boolean;
  /**
   * When true (used on the interactive drawing card and draft faces), cracks remain clearly
   * visible around the card frame, corners, header, and footer while being softened to ultra-light
   * edge-hugging hairlines inside the drawing pad so player strokes stay crystal clear.
   */
  protectDrawingArea?: boolean;
  className?: string;
}

interface GeometricFractureCluster {
  minTier: 1 | 2 | 3;
  /** Primary razor-sharp diagonal fracture slit polygon slicing from the card edge. */
  slitPoly: string;
  /** Crisp secondary diagonal fracture hairline path (`M ... L ...`) continuing inward. */
  hairlinePaths: string[];
  /** Translucent crystalline facet wedge polygon flanking the fracture seam (Image 3 style). */
  facetPolys: string[];
  /** Delicate orthogonal / 45° digital circuit-like micro-fracture traces (Image 3 style). */
  circuitPaths: string[];
  /** Crisp micro pixel-rectangles & geometric diamond debris chips near the seam. */
  microRects: Array<{ x: number; y: number; w: number; h: number; accent?: boolean }>;
  /** Thin luminous stress-accent line running right inside the primary diagonal seam. */
  accentLine: string;
}

/**
 * Progressive geometric crystalline & digital micro-fracture overlay (Image 3 aesthetic):
 * - >= 90%: Pristine (0 cracks)
 * - 70–89%: Hairline (sleek top-right diagonal crystal cut + delicate micro-circuit ticks)
 * - 45–69%: Fractured (adds top-left & bottom-left geometric shards + prismatic micro-filigree)
 * - < 45%: Fragile (adds lower-right & bottom-right crystalline splits + urgent chromatic glints)
 *
 * When `protectDrawingArea` is enabled, the central drawing canvas is masked so only faint,
 * edge-kissing hairlines touch its outer margin and strokes remain completely clear.
 */
const StabilityCrackOverlayInner: React.FC<StabilityCrackOverlayProps> = ({
  stabilityPercent,
  variant,
  inverted = false,
  protectDrawingArea = false,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const meta = getStabilityCrackMeta(stabilityPercent);
  if (meta.tier === 'pristine') return null;

  const isBanner = variant === 'banner';
  const useLightInk = isBanner || inverted;
  const tierRank = meta.tier === 'hairline' ? 1 : meta.tier === 'fractured' ? 2 : 3;

  // Sleek geometric crystalline palette (refined contrast — evident without visual mud)
  const primaryInk = useLightInk ? 'rgba(248, 250, 252, 0.88)' : 'rgba(24, 24, 34, 0.78)';
  const hairlineInk = useLightInk ? 'rgba(226, 232, 240, 0.72)' : 'rgba(30, 41, 59, 0.56)';
  const bevelHighlight = useLightInk ? 'rgba(186, 230, 253, 0.52)' : 'rgba(255, 255, 255, 0.72)';

  // Image 3 chromatic circuit & crystalline facet tint that escalates gently with instability
  const facetTint =
    meta.tier === 'fragile'
      ? useLightInk
        ? 'rgba(217, 70, 239, 0.17)'
        : 'rgba(190, 24, 93, 0.10)'
      : meta.tier === 'fractured'
        ? useLightInk
          ? 'rgba(167, 139, 250, 0.15)'
          : 'rgba(109, 40, 217, 0.08)'
        : useLightInk
          ? 'rgba(148, 163, 184, 0.14)'
          : 'rgba(71, 85, 105, 0.07)';

  const circuitColor =
    meta.tier === 'fragile'
      ? useLightInk
        ? 'rgba(103, 232, 249, 0.82)'
        : 'rgba(14, 116, 144, 0.58)'
      : meta.tier === 'fractured'
        ? useLightInk
          ? 'rgba(125, 211, 252, 0.72)'
          : 'rgba(37, 99, 235, 0.46)'
        : useLightInk
          ? 'rgba(186, 230, 253, 0.58)'
          : 'rgba(71, 85, 105, 0.44)';

  const stressAccent =
    meta.tier === 'fragile'
      ? useLightInk
        ? '#fb7185'
        : '#dc2626'
      : meta.tier === 'fractured'
        ? useLightInk
          ? '#c084fc'
          : '#9333ea'
        : useLightInk
          ? '#67e8f9'
          : '#0284c7';

  // Crisp straight-edge diagonal shards + orthogonal micro-circuit traces tailored to card framing
  const cardClusters: GeometricFractureCluster[] = [
    // Tier 1+: Top-right razor diagonal crystal cut (hugs corner & upper-right frame cleanly)
    {
      minTier: 1,
      slitPoly: '100,9.2 91.5,16.4 84.2,21.8 84.8,22.4 92.2,17.2 100,10.7',
      hairlinePaths: [
        'M 91.8 16.8 L 83.0 10.6 L 77.2 10.6',
        'M 84.5 22.1 L 78.8 27.6',
        'M 95.6 13.4 L 93.2 21.6 L 90.4 24.4',
      ],
      facetPolys: [
        '100,4.8 92.2,11.6 100,9.2',
        '100,10.7 92.2,17.2 94.8,21.4 100,16.8',
      ],
      circuitPaths: [
        'M 90.0 13.8 H 86.2 V 11.4 H 82.8',
        'M 94.6 18.8 H 91.8 V 22.4 H 89.2',
        'M 87.2 19.6 V 16.4 H 84.4',
      ],
      microRects: [
        { x: 95.4, y: 6.4, w: 1.8, h: 0.9, accent: true },
        { x: 88.2, y: 12.2, w: 1.2, h: 1.2 },
        { x: 91.6, y: 20.6, w: 1.5, h: 0.8, accent: true },
        { x: 84.8, y: 17.8, w: 0.9, h: 0.9 },
      ],
      accentLine: 'M 99.6 10.0 L 91.9 16.8 L 84.6 22.1',
    },
    // Tier 2+: Top-left sharp geometric prism slice (frames header & upper-left margin)
    {
      minTier: 2,
      slitPoly: '13.2,0 18.4,8.6 15.6,15.8 20.4,21.4 19.8,21.9 14.7,15.9 17.3,8.8 11.8,0',
      hairlinePaths: [
        'M 17.8 8.7 L 25.4 11.8 L 28.6 11.8',
        'M 15.1 15.8 L 8.2 19.2 L 4.0 19.2',
        'M 20.1 21.6 L 23.2 26.8',
      ],
      facetPolys: [
        '6.4,0 11.8,0 14.4,5.4 9.6,4.2',
        '13.2,0 18.4,8.6 22.2,6.2 17.6,0',
      ],
      circuitPaths: [
        'M 19.4 6.2 H 23.8 V 8.8 H 26.4',
        'M 12.2 11.6 H 8.4 V 14.6 H 6.2',
        'M 17.6 14.2 H 21.2 V 17.4',
      ],
      microRects: [
        { x: 8.6, y: 5.2, w: 1.6, h: 0.9, accent: true },
        { x: 21.8, y: 4.4, w: 1.1, h: 1.1 },
        { x: 11.0, y: 16.4, w: 1.4, h: 0.8, accent: true },
      ],
      accentLine: 'M 12.5 0.4 L 17.8 8.7 L 15.1 15.8 L 20.1 21.6',
    },
    // Tier 2+: Bottom-left angular shatter wedge (frames lower info bar cleanly)
    {
      minTier: 2,
      slitPoly: '0,76.8 9.6,72.2 18.4,78.4 25.8,74.2 26.3,74.8 18.3,79.5 9.4,73.4 0,78.2',
      hairlinePaths: [
        'M 9.5 72.8 L 13.8 66.4 L 16.6 64.2',
        'M 18.3 79.0 L 14.8 87.2 L 14.8 92.6',
        'M 26.0 74.5 L 31.8 77.6',
      ],
      facetPolys: [
        '0,71.2 6.8,68.4 9.6,72.2 0,76.8',
        '0,78.2 9.4,73.4 7.2,82.0 0,85.2',
      ],
      circuitPaths: [
        'M 4.6 70.6 H 8.2 V 67.8 H 11.4',
        'M 12.6 81.2 H 16.4 V 84.8 H 19.8',
        'M 21.2 76.2 V 72.8 H 24.8',
      ],
      microRects: [
        { x: 3.4, y: 82.8, w: 1.8, h: 0.9, accent: true },
        { x: 13.8, y: 70.2, w: 1.1, h: 1.1 },
        { x: 22.0, y: 80.2, w: 1.5, h: 0.8, accent: true },
        { x: 7.4, y: 87.6, w: 1.2, h: 1.2 },
      ],
      accentLine: 'M 0.4 77.5 L 9.5 72.8 L 18.3 78.9 L 26.0 74.5',
    },
    // Tier 3: Fragile right-lower geometric crystalline cut
    {
      minTier: 3,
      slitPoly: '100,66.2 90.4,69.8 83.2,64.8 75.4,69.2 75.8,69.9 83.3,66.0 90.6,71.1 100,67.8',
      hairlinePaths: [
        'M 90.5 70.4 L 86.2 78.2 L 82.6 80.4',
        'M 83.2 65.4 L 87.4 58.6',
        'M 75.6 69.5 L 69.4 67.2',
      ],
      facetPolys: [
        '100,60.8 93.4,64.2 90.4,69.8 100,66.2',
        '100,67.8 90.6,71.1 93.8,76.4 100,73.6',
      ],
      circuitPaths: [
        'M 95.2 63.4 H 91.2 V 60.4 H 88.0',
        'M 89.2 74.6 H 85.0 V 77.6 H 81.4',
        'M 80.4 68.4 V 72.2 H 76.8',
      ],
      microRects: [
        { x: 94.8, y: 58.8, w: 1.8, h: 0.9, accent: true },
        { x: 86.4, y: 61.8, w: 1.2, h: 1.2 },
        { x: 92.2, y: 77.8, w: 1.6, h: 0.8, accent: true },
        { x: 78.4, y: 73.4, w: 1.0, h: 1.0 },
      ],
      accentLine: 'M 99.6 67.0 L 90.5 70.4 L 83.3 65.4 L 75.6 69.5',
    },
    // Tier 3: Fragile bottom-right ascending prism split
    {
      minTier: 3,
      slitPoly: '76.4,100 72.2,91.2 77.6,84.4 72.8,77.6 73.5,77.2 78.8,84.4 73.5,91.2 78.0,100',
      hairlinePaths: [
        'M 78.2 84.4 L 86.4 86.8 L 91.2 86.8',
        'M 72.8 91.2 L 65.4 94.6 L 61.2 94.6',
        'M 73.2 77.4 L 68.4 74.2',
      ],
      facetPolys: [
        '70.8,100 76.4,100 72.2,91.2 68.6,95.4',
        '78.0,100 84.2,100 81.4,92.8 73.5,91.2',
      ],
      circuitPaths: [
        'M 81.2 88.6 H 85.8 V 91.8 H 89.4',
        'M 69.6 88.2 H 65.6 V 85.0 H 62.4',
        'M 75.4 81.2 H 79.8 V 78.2',
      ],
      microRects: [
        { x: 85.0, y: 94.4, w: 1.8, h: 0.9, accent: true },
        { x: 66.2, y: 91.0, w: 1.1, h: 1.1 },
        { x: 81.8, y: 81.6, w: 1.4, h: 0.8, accent: true },
      ],
      accentLine: 'M 77.2 99.6 L 72.9 91.2 L 78.2 84.4 L 73.2 77.4',
    },
  ];

  // Banner variant (200x100 wide viewBox) in matching Image 3 geometric crystal style
  const bannerClusters: GeometricFractureCluster[] = [
    {
      minTier: 1,
      slitPoly: '200,11.0 185.6,19.4 176.0,26.8 176.8,27.7 186.6,20.6 200,13.0',
      hairlinePaths: [
        'M 186.0 20.0 L 176.2 12.2 L 168.4 12.2',
        'M 176.4 27.2 L 169.8 33.4',
      ],
      facetPolys: ['200,4.8 188.4,13.2 200,11.0', '200,13.0 186.6,20.6 190.4,26.2 200,20.8'],
      circuitPaths: [
        'M 184.4 15.8 H 178.4 V 12.2 H 173.4',
        'M 191.2 22.8 H 186.2 V 27.4 H 182.0',
      ],
      microRects: [
        { x: 192.2, y: 7.4, w: 2.8, h: 1.3, accent: true },
        { x: 181.2, y: 15.2, w: 1.8, h: 1.8 },
      ],
      accentLine: 'M 199.4 12.0 L 186.1 20.0 L 176.4 27.2',
    },
    {
      minTier: 2,
      slitPoly: '0,75.4 15.2,69.8 27.8,77.6 38.6,72.2 39.2,73.1 27.6,79.1 15.0,71.4 0,77.4',
      hairlinePaths: [
        'M 15.1 70.6 L 21.4 62.4 L 25.8 59.8',
        'M 27.7 78.3 L 22.8 89.2',
      ],
      facetPolys: ['0,68.2 10.6,64.8 15.2,69.8 0,75.4', '0,77.4 15.0,71.4 11.4,82.4 0,86.8'],
      circuitPaths: [
        'M 8.2 67.4 H 13.8 V 63.8 H 18.8',
        'M 20.2 81.8 H 26.2 V 86.2 H 31.4',
      ],
      microRects: [
        { x: 5.4, y: 83.2, w: 2.8, h: 1.3, accent: true },
        { x: 31.6, y: 79.4, w: 2.2, h: 1.2, accent: true },
      ],
      accentLine: 'M 0.6 76.4 L 15.1 70.6 L 27.7 78.3 L 38.9 72.6',
    },
    {
      minTier: 2,
      slitPoly: '24.6,0 32.0,11.2 27.6,20.8 34.4,28.2 33.4,29.0 26.2,21.0 30.4,11.4 22.4,0',
      hairlinePaths: [
        'M 31.2 11.3 L 42.4 15.2 L 47.6 15.2',
        'M 26.9 20.9 L 16.4 25.2',
      ],
      facetPolys: ['14.2,0 22.4,0 26.2,7.2 19.2,5.6'],
      circuitPaths: ['M 34.2 8.2 H 40.4 V 11.6 H 45.2'],
      microRects: [{ x: 17.6, y: 7.4, w: 2.4, h: 1.2, accent: true }],
      accentLine: 'M 23.5 0.6 L 31.2 11.3 L 26.9 20.9 L 33.9 28.6',
    },
    {
      minTier: 3,
      slitPoly: '200,64.2 183.4,68.8 171.2,62.4 158.8,68.0 159.4,69.0 171.4,64.0 183.8,70.5 200,66.4',
      hairlinePaths: [
        'M 183.6 69.6 L 176.8 80.2',
        'M 171.3 63.2 L 177.2 54.4',
      ],
      facetPolys: ['200,57.4 188.6,61.8 183.4,68.8 200,64.2'],
      circuitPaths: ['M 188.8 75.0 H 181.6 V 79.0 H 176.2'],
      microRects: [{ x: 191.2, y: 55.2, w: 2.8, h: 1.3, accent: true }],
      accentLine: 'M 199.4 65.3 L 183.6 69.6 L 171.3 63.2 L 159.1 68.5',
    },
  ];

  const activeClusters = (isBanner ? bannerClusters : cardClusters).filter(
    (c) => c.minTier <= tierRank,
  );

  const outerMaskId = `crack-outer-${uid}`;
  const innerPadMaskId = `crack-inner-${uid}`;
  const padClearGradId = `crack-pad-clear-${uid}`;

  // Renders the full geometric crystalline fracture set (used directly or through outer/inner masks)
  const renderFractures = (softInteriorMode: boolean) =>
    activeClusters.map((c, idx) => (
      <g
        key={idx}
        className={
          !softInteriorMode && meta.tier === 'fragile' && idx >= 3
            ? 'animate-sigil-pulse'
            : undefined
        }
      >
        {/* Translucent crystalline prism facet chips (omitted in soft interior so pad stays crisp white) */}
        {!softInteriorMode &&
          c.facetPolys.map((pts, fIdx) => (
            <polygon
              key={`f-${fIdx}`}
              points={pts}
              fill={facetTint}
              stroke={bevelHighlight}
              strokeWidth="0.45"
              vectorEffect="non-scaling-stroke"
            />
          ))}

        {/* Delicate Image-3 orthogonal / digital circuit micro-fracture traces */}
        {c.circuitPaths.map((d, cIdx) => (
          <path
            key={`c-${cIdx}`}
            d={d}
            fill="none"
            stroke={circuitColor}
            strokeWidth={softInteriorMode ? '0.45' : '0.68'}
            strokeLinecap="square"
            strokeLinejoin="miter"
            vectorEffect="non-scaling-stroke"
            opacity={softInteriorMode ? 0.45 : 0.85}
          />
        ))}

        {/* Crisp straight geometric tributary hairlines */}
        {c.hairlinePaths.map((d, hIdx) => (
          <path
            key={`h-${hIdx}`}
            d={d}
            fill="none"
            stroke={hairlineInk}
            strokeWidth={softInteriorMode ? '0.55' : '0.85'}
            strokeLinecap="square"
            strokeLinejoin="miter"
            vectorEffect="non-scaling-stroke"
          />
        ))}

        {/* Razor-sharp diagonal primary fracture slit */}
        {softInteriorMode ? (
          <path
            d={c.accentLine}
            fill="none"
            stroke={hairlineInk}
            strokeWidth="0.7"
            strokeLinecap="square"
            vectorEffect="non-scaling-stroke"
          />
        ) : (
          <polygon
            points={c.slitPoly}
            fill={primaryInk}
            stroke={bevelHighlight}
            strokeWidth="0.42"
            strokeLinejoin="miter"
            vectorEffect="non-scaling-stroke"
          />
        )}

        {/* Luminous micro-stress core hairline inside the diagonal cut */}
        {!softInteriorMode && (
          <path
            d={c.accentLine}
            fill="none"
            stroke={stressAccent}
            strokeWidth={meta.tier === 'fragile' ? '0.95' : '0.72'}
            strokeLinecap="square"
            vectorEffect="non-scaling-stroke"
            opacity={meta.tier === 'hairline' ? 0.62 : meta.tier === 'fractured' ? 0.84 : 0.96}
          />
        )}

        {/* Tiny floating geometric pixel-rectangles / shards along the fracture border */}
        {!softInteriorMode &&
          c.microRects.map((r, rIdx) => (
            <rect
              key={`r-${rIdx}`}
              x={r.x}
              y={r.y}
              width={r.w}
              height={r.h}
              fill={r.accent ? stressAccent : primaryInk}
              opacity={r.accent ? 0.82 : 0.62}
            />
          ))}
      </g>
    ));

  const usePadProtection = !isBanner && protectDrawingArea;
  const interiorOpacity =
    meta.tier === 'hairline' ? 0.13 : meta.tier === 'fractured' ? 0.17 : 0.21;

  return (
    <svg
      aria-hidden="true"
      viewBox={isBanner ? '0 0 200 100' : '0 0 100 100'}
      preserveAspectRatio="none"
      shapeRendering="geometricPrecision"
      className={`pointer-events-none absolute inset-0 h-full w-full z-20 ${className}`}
    >
      {usePadProtection && (
        <defs>
          {/* Radial clear core inside the drawing pad so the center 75%+ stays 100% spotless */}
          <radialGradient id={padClearGradId} cx="50%" cy="43%" r="40%">
            <stop offset="0%" stopColor="black" stopOpacity="1" />
            <stop offset="68%" stopColor="black" stopOpacity="1" />
            <stop offset="100%" stopColor="white" stopOpacity="0.9" />
          </radialGradient>

          {/* Outer card frame mask: full crisp cracks on borders/header/footer, punched cleanly out of drawing pad */}
          <mask id={outerMaskId} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
            <rect x="0" y="0" width="100" height="100" fill="white" />
            <rect x="4.5" y="17" width="91" height="51" rx="1.5" fill="black" />
          </mask>

          {/* Inner drawing pad mask: permits only ultra-faint edge-kissing hairlines around the pad perimeter */}
          <mask id={innerPadMaskId} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
            <rect x="0" y="0" width="100" height="100" fill="black" />
            <rect x="4.5" y="17" width="91" height="51" fill={`url(#${padClearGradId})`} />
          </mask>
        </defs>
      )}

      {usePadProtection ? (
        <>
          {/* Evident, refined geometric fractures around card borders, header, toolbar corners & footer */}
          <g mask={`url(#${outerMaskId})`} opacity={meta.tier === 'hairline' ? 0.84 : 0.94}>
            {renderFractures(false)}
          </g>
          {/* Whisper-light hairline extensions barely kissing the outer rim of the drawing canvas */}
          <g mask={`url(#${innerPadMaskId})`} opacity={interiorOpacity}>
            {renderFractures(true)}
          </g>
        </>
      ) : (
        <g opacity={meta.tier === 'hairline' ? 0.82 : 0.92}>{renderFractures(false)}</g>
      )}
    </svg>
  );
};

export const StabilityCrackOverlay = React.memo(StabilityCrackOverlayInner);
