import React, { useId, useMemo } from 'react';
import { ELEMENT_VISUALS } from '../engine/sigilRegistry';
import { drawInvertedGlyphStrokes, PhenoPreviewCard, type PhenoFlashData } from './PhenoFlashOverlay';

interface CardShatterBurstProps {
  data: PhenoFlashData;
  isStatic?: boolean;
}

type Pt = readonly [number, number];

interface ShatterShardDef {
  id: string;
  clipPath: string;
  svgPoints: string;
  /** Outward radial fly-out translation (px) */
  tx: number;
  ty: number;
  /** Spin angle (deg) */
  rot: number;
  /** End scale */
  endScale: number;
  /** Stagger delay (ms) */
  delayMs: number;
  /** Duration (ms) */
  durMs: number;
  /** True for inner core chunks that burst faster right around the glowing epicenter */
  isCore?: boolean;
}

function toClipPolygon(pts: ReadonlyArray<Pt>): string {
  return `polygon(${pts.map(([x, y]) => `${x}% ${y}%`).join(', ')})`;
}

function toSvgPoints(pts: ReadonlyArray<Pt>): string {
  return pts.map(([x, y]) => `${x},${y}`).join(' ');
}

function rev(pts: ReadonlyArray<Pt>): Pt[] {
  return [...pts].reverse();
}

// ── Exact Seamless Stepped-Radial Partition of [0..100] x [0..100] around Core (50, 48) ──
// Every shared boundary uses identical stepped/notched vertices (Image 2 blocky-angular shatter style)
// so all 12 shards tile 100% seamlessly at t = 0 and blast radially outward along crisp stepped seams.
const C: Pt = [50, 48];

// 8 Inner-Ring Stepped Arcs (clockwise from I0 top-left around C)
const ARC_0_1: Pt[] = [
  [42, 37],
  [46, 38],
  [47, 35],
  [51, 35],
];
const ARC_1_2: Pt[] = [
  [51, 35],
  [55, 36],
  [56, 39],
  [60, 38],
];
const ARC_2_3: Pt[] = [
  [60, 38],
  [61, 43],
  [64, 44],
  [63, 47],
];
const ARC_3_4: Pt[] = [
  [63, 47],
  [61, 51],
  [63, 53],
  [59, 57],
];
const ARC_4_5: Pt[] = [
  [59, 57],
  [54, 57],
  [53, 60],
  [49, 60],
];
const ARC_5_6: Pt[] = [
  [49, 60],
  [45, 58],
  [44, 60],
  [39, 56],
];
const ARC_6_7: Pt[] = [
  [39, 56],
  [40, 51],
  [36, 50],
  [37, 46],
];
const ARC_7_0: Pt[] = [
  [37, 46],
  [38, 42],
  [40, 42],
  [42, 37],
];

// 8 Outer Stepped Radial Fault Rays from I0..I7 to card perimeter with perpendicular step notches
const RAY_0: Pt[] = [
  [42, 37],
  [34, 27],
  [37, 25],
  [28, 14],
  [24, 16],
  [18, 0],
];
const RAY_1: Pt[] = [
  [51, 35],
  [55, 24],
  [59, 25],
  [63, 13],
  [60, 11],
  [68, 0],
];
const RAY_2: Pt[] = [
  [60, 38],
  [72, 33],
  [71, 29],
  [86, 23],
  [88, 26],
  [100, 19],
];
const RAY_3: Pt[] = [
  [63, 47],
  [77, 49],
  [76, 53],
  [90, 55],
  [91, 52],
  [100, 56],
];
const RAY_4: Pt[] = [
  [59, 57],
  [68, 70],
  [64, 72],
  [75, 86],
  [79, 84],
  [86, 100],
];
const RAY_5: Pt[] = [
  [49, 60],
  [45, 74],
  [41, 73],
  [37, 88],
  [40, 90],
  [34, 100],
];
const RAY_6: Pt[] = [
  [39, 56],
  [26, 64],
  [28, 68],
  [13, 75],
  [11, 71],
  [0, 78],
];
const RAY_7: Pt[] = [
  [37, 46],
  [23, 43],
  [24, 39],
  [10, 36],
  [9, 39],
  [0, 36],
];

function makeShard(
  id: string,
  pts: ReadonlyArray<Pt>,
  tx: number,
  ty: number,
  rot: number,
  endScale: number,
  delayMs: number,
  durMs: number,
  isCore = false,
): ShatterShardDef {
  return {
    id,
    clipPath: toClipPolygon(pts),
    svgPoints: toSvgPoints(pts),
    tx,
    ty,
    rot,
    endScale,
    delayMs,
    durMs,
    isCore,
  };
}

const SHATTER_SHARDS: readonly ShatterShardDef[] = [
  // ── 4 Inner Stepped Core Shards (explode first right around the white-hot core) ──
  makeShard(
    'core-tl',
    [C, ...ARC_7_0, ...ARC_0_1.slice(1)],
    -42,
    -54,
    -26,
    0.82,
    0,
    1480,
    true,
  ),
  makeShard(
    'core-tr',
    [C, ...ARC_1_2, ...ARC_2_3.slice(1)],
    52,
    -38,
    28,
    0.84,
    16,
    1480,
    true,
  ),
  makeShard(
    'core-br',
    [C, ...ARC_3_4, ...ARC_4_5.slice(1)],
    46,
    52,
    24,
    0.82,
    10,
    1520,
    true,
  ),
  makeShard(
    'core-bl',
    [C, ...ARC_5_6, ...ARC_6_7.slice(1)],
    -48,
    44,
    -30,
    0.80,
    22,
    1520,
    true,
  ),

  // ── 8 Outer Stepped Radial Card Plates (blast outward along radial fault lines) ──
  makeShard(
    'outer-top',
    [...RAY_0, ...rev(RAY_1), ...rev(ARC_0_1).slice(1, -1)],
    -14,
    -108,
    -11,
    0.92,
    36,
    1720,
  ),
  makeShard(
    'outer-tr',
    [...RAY_1, [100, 0], ...rev(RAY_2), ...rev(ARC_1_2).slice(1, -1)],
    92,
    -84,
    17,
    0.90,
    42,
    1740,
  ),
  makeShard(
    'outer-right',
    [...RAY_2, ...rev(RAY_3), ...rev(ARC_2_3).slice(1, -1)],
    114,
    -12,
    13,
    0.92,
    30,
    1700,
  ),
  makeShard(
    'outer-br',
    [...RAY_3, [100, 100], ...rev(RAY_4), ...rev(ARC_3_4).slice(1, -1)],
    88,
    94,
    19,
    0.90,
    48,
    1760,
  ),
  makeShard(
    'outer-bottom',
    [...RAY_4, ...rev(RAY_5), ...rev(ARC_4_5).slice(1, -1)],
    16,
    112,
    9,
    0.92,
    34,
    1720,
  ),
  makeShard(
    'outer-bl',
    [...RAY_5, [0, 100], ...rev(RAY_6), ...rev(ARC_5_6).slice(1, -1)],
    -92,
    88,
    -18,
    0.90,
    46,
    1760,
  ),
  makeShard(
    'outer-left',
    [...RAY_6, ...rev(RAY_7), ...rev(ARC_6_7).slice(1, -1)],
    -114,
    14,
    -14,
    0.92,
    28,
    1700,
  ),
  makeShard(
    'outer-tl',
    [...RAY_7, [0, 0], ...rev(RAY_0), ...rev(ARC_7_0).slice(1, -1)],
    -88,
    -86,
    -16,
    0.90,
    40,
    1740,
  ),
];

// Detached white-outlined angular & stepped debris chips (Image 2 floating quadrilaterals, triangles & sparks)
interface DebrisChipDef {
  id: string;
  /** SVG polygon or rect centered around (x, y) inside the expanded -25..125 viewBox */
  points: string;
  tx: number;
  ty: number;
  rot: number;
  delayMs: number;
  filled?: boolean;
}

const FLOATING_DEBRIS: readonly DebrisChipDef[] = [
  // Larger crisp white-outlined trapezoid (bottom-right, iconic in Image 2!)
  { id: 'd1', points: '68,74 79,71 75,85 65,81', tx: 92, ty: 108, rot: 42, delayMs: 25 },
  // Left-upper crisp triangle chip
  { id: 'd2', points: '16,32 23,29 20,37', tx: -108, ty: -46, rot: -55, delayMs: 40 },
  // Bottom-left small notched triangle
  { id: 'd3', points: '18,82 26,84 21,90', tx: -98, ty: 94, rot: -48, delayMs: 35 },
  // Top-right elongated stepped shard
  { id: 'd4', points: '74,16 84,12 86,18 76,22', tx: 104, ty: -92, rot: 36, delayMs: 20 },
  // Inner-top small stepped block
  { id: 'd5', points: '45,27 52,25 53,31 46,32', tx: -12, ty: -92, rot: -34, delayMs: 10 },
  // Inner-right small angular wedge
  { id: 'd6', points: '69,43 76,41 75,48 68,47', tx: 112, ty: -18, rot: 48, delayMs: 18 },
  // Inner-bottom small stepped splinter
  { id: 'd7', points: '52,68 60,67 58,74 51,72', tx: 28, ty: 116, rot: 32, delayMs: 28 },
  // Left-mid small stepped tab
  { id: 'd8', points: '25,52 32,50 31,57 24,56', tx: -116, ty: 24, rot: -44, delayMs: 15 },
  // Micro bright white pixel specks bursting out in all directions
  { id: 's1', points: '34,18 37,18 37,21 34,21', tx: -68, ty: -118, rot: 90, delayMs: 0, filled: true },
  { id: 's2', points: '65,24 68,24 68,27 65,27', tx: 84, ty: -102, rot: -75, delayMs: 15, filled: true },
  { id: 's3', points: '81,58 84,58 84,61 81,61', tx: 124, ty: 38, rot: 60, delayMs: 12, filled: true },
  { id: 's4', points: '26,68 29,68 29,71 26,71', tx: -108, ty: 72, rot: -85, delayMs: 22, filled: true },
  { id: 's5', points: '56,82 59,82 59,85 56,85', tx: 46, ty: 128, rot: 110, delayMs: 30, filled: true },
  { id: 's6', points: '38,60 40.5,60 40.5,62.5 38,62.5', tx: -76, ty: 64, rot: -65, delayMs: 5, filled: true },
];

// Stepped white radial fracture paths extending across & slightly past the card for the initial impact flash
const STEPPED_IMPACT_LINES: readonly string[] = [
  'M 42 37 L 34 27 L 37 25 L 28 14 L 24 16 L 14 -10',
  'M 51 35 L 55 24 L 59 25 L 63 13 L 60 11 L 72 -10',
  'M 60 38 L 72 33 L 71 29 L 86 23 L 88 26 L 112 13',
  'M 63 47 L 77 49 L 76 53 L 90 55 L 91 52 L 114 60',
  'M 59 57 L 68 70 L 64 72 L 75 86 L 79 84 L 92 112',
  'M 49 60 L 45 74 L 41 73 L 37 88 L 40 90 L 30 112',
  'M 39 56 L 26 64 L 28 68 L 13 75 L 11 71 L -12 84',
  'M 37 46 L 23 43 L 24 39 L 10 36 L 9 39 L -12 32',
  // Stepped concentric inner ring notches echoing Image 2's dense jagged core halo
  'M 37 46 L 38 42 L 40 42 L 42 37 L 46 38 L 47 35 L 51 35 L 55 36 L 56 39 L 60 38 L 61 43 L 64 44 L 63 47 L 61 51 L 63 53 L 59 57 L 54 57 L 53 60 L 49 60 L 45 58 L 44 60 L 39 56 L 40 51 L 36 50 Z',
  // Secondary parallel stepped stress brackets (Image 2 signature double-line notches)
  'M 31 24 L 38 20 L 41 25',
  'M 58 21 L 66 24 L 64 29',
  'M 75 45 L 80 46 L 79 52',
  'M 62 66 L 69 62 L 73 68',
  'M 38 69 L 44 71 L 42 77',
  'M 21 57 L 26 55 L 28 61',
];

/**
 * Multi-shard radial stepped-block shatter animation modeled on Image 2:
 * - Blinding white-hot central impact core + electric violet/crimson radial aura
 * - 12 seamlessly interlocking stepped-edge card shards (4 inner core + 8 outer plates)
 *   each rimmed in crisp white fracture lines exploding radially outward
 * - High-contrast white stepped radial fracture-web flash + 14 floating angular debris chips
 */
export const CardShatterBurst: React.FC<CardShatterBurstProps> = ({ data, isStatic = false }) => {
  const uid = useId().replace(/:/g, '');
  const coreGlowGradId = `shatter-core-glow-${uid}`;
  const shardStrokeColor = isStatic ? '#111111' : '#ffffff';
  const shardGlowColor = isStatic ? 'rgba(192, 38, 211, 0.72)' : 'rgba(192, 132, 252, 0.85)';

  // Render the drawn glyph ONCE to a reusable bitmap data URL instead of 12 duplicate 2x-DPR canvas draws
  const glyphSnapshotUrl = useMemo(() => {
    if (!data.strokes || data.strokes.length === 0 || typeof document === 'undefined') {
      return null;
    }
    try {
      const off = document.createElement('canvas');
      off.width = 272;
      off.height = 272;
      const accentColor = data.isCounter ? '#f59e0b' : ELEMENT_VISUALS[data.element].primaryColor;
      drawInvertedGlyphStrokes(off, data.strokes, accentColor, isStatic);
      return off.toDataURL('image/png');
    } catch {
      return null;
    }
  }, [data.id, data.strokes, data.element, data.isCounter, isStatic]);

  return (
    <div className="pointer-events-none absolute inset-0 z-30 overflow-visible">
      {/* 1. Electric Violet / Crimson-White Radial Impact Aura behind the exploding shards (Image 2 glow) */}
      <div
        aria-hidden="true"
        className="animate-shatter-aura-pulse pointer-events-none absolute -inset-24 rounded-full"
        style={{
          background:
            'radial-gradient(circle at 50% 48%, rgba(255,255,255,0.95) 0%, rgba(216,180,254,0.72) 15%, rgba(147,51,234,0.48) 32%, rgba(220,38,38,0.22) 52%, transparent 72%)',
          willChange: 'transform, opacity',
        }}
      />

      {/* 2. Twelve Interlocking Stepped-Edge Radial Card Shards */}
      {SHATTER_SHARDS.map((shard) => {
        const cssVars = {
          '--sx': `${shard.tx}px`,
          '--sy': `${shard.ty}px`,
          '--sr': `${shard.rot}deg`,
          '--sc': `${shard.endScale}`,
          '--shatter-delay': `${shard.delayMs}ms`,
          '--shatter-dur': `${shard.durMs}ms`,
          willChange: 'transform, opacity',
        } as React.CSSProperties;

        return (
          <div
            key={shard.id}
            className="animate-shatter-shard absolute inset-0"
            style={cssVars}
          >
            {/* Actual PhenoPreviewCard face clipped to this stepped shard */}
            <div
              className="absolute inset-0"
              style={{ clipPath: shard.clipPath }}
            >
              <PhenoPreviewCard
                data={data}
                tabletopMode
                lightweightClone
                glyphSnapshotUrl={glyphSnapshotUrl}
                showFooter={false}
                showProgressBar={false}
              />
            </div>

            {/* Crisp Image-2 Luminous Stepped Fracture Rim Outline traveling WITH each shard */}
            <svg
              aria-hidden="true"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              shapeRendering="geometricPrecision"
              className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
            >
              <polygon
                points={shard.svgPoints}
                fill="none"
                stroke={shardGlowColor}
                strokeWidth={shard.isCore ? '2.8' : '2.2'}
                strokeLinejoin="miter"
                vectorEffect="non-scaling-stroke"
                opacity="0.72"
              />
              <polygon
                points={shard.svgPoints}
                fill="none"
                stroke={shardStrokeColor}
                strokeWidth={shard.isCore ? '1.85' : '1.45'}
                strokeLinejoin="miter"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          </div>
        );
      })}

      {/* 3. High-Contrast White Stepped Radial Fracture Web Flash + Glowing White-Hot Impact Core */}
      <svg
        aria-hidden="true"
        viewBox="-20 -20 140 140"
        preserveAspectRatio="none"
        shapeRendering="geometricPrecision"
        className="animate-shatter-web-flash pointer-events-none absolute -inset-[20%] h-[140%] w-[140%] z-20 overflow-visible"
      >
        {/* Soft violet/crimson glow under-stroke for the radial stepped web */}
        <g
          fill="none"
          stroke={isStatic ? '#a21caf' : '#c084fc'}
          strokeWidth="3.2"
          strokeLinecap="square"
          strokeLinejoin="miter"
          vectorEffect="non-scaling-stroke"
          opacity="0.7"
        >
          {STEPPED_IMPACT_LINES.map((d, i) => (
            <path key={`g-${i}`} d={d} />
          ))}
        </g>

        {/* Crisp white stepped hand-inked radial impact lines (Image 2 signature!) */}
        <g
          fill="none"
          stroke="#ffffff"
          strokeWidth="1.6"
          strokeLinecap="square"
          strokeLinejoin="miter"
          vectorEffect="non-scaling-stroke"
        >
          {STEPPED_IMPACT_LINES.map((d, i) => (
            <path key={`w-${i}`} d={d} />
          ))}
        </g>
      </svg>

      {/* 4. Blinding White-Hot Impact Core Starburst at (50%, 48%) */}
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        shapeRendering="geometricPrecision"
        className="animate-shatter-core-flash pointer-events-none absolute inset-0 h-full w-full z-[25] overflow-visible"
      >
        <defs>
          <radialGradient id={coreGlowGradId} cx="50%" cy="48%" r="22%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
            <stop offset="45%" stopColor="#f5d0fe" stopOpacity="0.88" />
            <stop offset="80%" stopColor="#a855f7" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#a855f7" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="50" cy="48" r="22" fill={`url(#${coreGlowGradId})`} />
        {/* Jagged white-hot impact nucleus with tiny inner stepped notches (Image 2 center) */}
        <polygon
          points="50,38 53,41 57,40 56,45 60,48 56,52 57,56 52,55 49,59 46,54 41,55 43,50 40,46 44,44 45,39 48,41"
          fill="#ffffff"
        />
        {/* Crisp interior dark micro-specks giving depth to the glowing core */}
        <rect x="48.8" y="45.2" width="1.6" height="1.6" fill="#3b0764" opacity="0.55" />
        <rect x="52.0" y="49.4" width="1.2" height="1.2" fill="#3b0764" opacity="0.5" />
      </svg>

      {/* 5. Detached Floating White-Outlined Stepped Debris Chips & Spark Specks */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[25] overflow-visible"
      >
        {FLOATING_DEBRIS.map((chip) => {
          const cssVars = {
            '--dx': `${chip.tx}px`,
            '--dy': `${chip.ty}px`,
            '--dr': `${chip.rot}deg`,
            '--dd': `${chip.delayMs}ms`,
            willChange: 'transform, opacity',
          } as React.CSSProperties;

          return (
            <svg
              key={chip.id}
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              shapeRendering="geometricPrecision"
              className="animate-shatter-debris absolute inset-0 h-full w-full overflow-visible"
              style={cssVars}
            >
              <polygon
                points={chip.points}
                fill={chip.filled ? '#ffffff' : isStatic ? 'rgba(17,17,17,0.75)' : 'rgba(9,9,11,0.82)'}
                stroke="#ffffff"
                strokeWidth={chip.filled ? '0.6' : '1.5'}
                strokeLinejoin="miter"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          );
        })}
      </div>

      {/* 6. Shattered Roll Notice (punches in cleanly right after the core flash peak) */}
      <div className="animate-shatter-banner-in absolute inset-x-3 top-1/2 -translate-y-1/2 z-30 border-[3px] border-white bg-[#111]/95 text-white px-3.5 py-3 text-center pixel-shadow-red">
        <div className="font-px text-[11px] sm:text-[12px] text-[#fca5a5]">
          CARD SHATTERED!
        </div>
        <div className="mt-1.5 text-[16px] text-white/90 tabular-nums leading-snug">
          {data.breakReason ??
            `Rolled ${data.roll.toFixed(1)}% > ${data.requiredStability}% Stability`}
        </div>
      </div>
    </div>
  );
};
