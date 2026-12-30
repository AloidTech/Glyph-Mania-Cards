import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LogIn, LogOut, Settings, User, Volume2, VolumeX, X } from 'lucide-react';
import type { PlayerProfile } from '../services/firebase';
import type { MatchSettings } from './MatchSetupModal';
import { ConcordanceBook3D } from './ConcordanceBook3D';
import { FullscreenPixelIcon, HomeCardPixelEmblem } from './PixelIcons';
import portraitBgAsset from '../assets/images/home_desk_exact_portrait_1798409159785.jpg';
import wideBgAsset from '../assets/images/home_desk_exact_wide_clean_1798409179840.jpg';

interface HomeScreenProps {
  matchSettings: MatchSettings;
  hasActiveMatch: boolean;
  muted: boolean;
  isFullscreen: boolean;
  nickname: string;
  signedInUser: { uid: string; email: string | null } | null;
  playerProfile: PlayerProfile | null;
  authBusy: boolean;
  onChangeNickname: (next: string) => void;
  onGoogleSignIn: () => void;
  onGoogleSignOut: () => void;
  onOpenOnlineHub: () => void;
  onStartSetup: () => void;
  onQuickPlay: () => void;
  onStartTutorial: () => void;
  onResumeMatch: () => void;
  onOpenConcordance: () => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  overlayOpen?: boolean;
  onSceneReady?: () => void;
}

type CardId = 'local' | 'online' | 'tutorial';

interface DeskCardConfig {
  id: CardId;
  hoverLabel: string;
  frontTitle: string;
  frontSub: string;
  ariaLabel: string;
  peekDx: string;
  featured?: boolean;
}

const DESK_CARDS: DeskCardConfig[] = [
  {
    id: 'local',
    hoverLabel: 'LOCAL',
    frontTitle: 'LOCAL',
    frontSub: 'Pass & Play',
    ariaLabel: 'Local duel card',
    peekDx: '-6px',
  },
  {
    id: 'online',
    hoverLabel: 'ONLINE',
    frontTitle: 'ONLINE',
    frontSub: 'Live Rooms',
    ariaLabel: 'Online duel card',
    peekDx: '0px',
    featured: true,
  },
  {
    id: 'tutorial',
    hoverLabel: 'TUTORIAL',
    frontTitle: 'TUTORIAL',
    frontSub: 'Learn Sigils',
    ariaLabel: 'Tutorial card',
    peekDx: '6px',
  },
];

const CARD_ORDER: CardId[] = ['local', 'online', 'tutorial'];
const IDLE_DELAY_MS = 15000;
const PASSIVE_FLIP_DURATION_MS = 8200;
const PASSIVE_GAP_MS = 450;
const PASSIVE_LOOP_REST_MS = 2400;

const CENTER_EMBERS = [
  { left: '14%', bottom: '86%', dx: '-8px', dur: '3.4s', delay: '0s', size: 4 },
  { left: '32%', bottom: '94%', dx: '6px', dur: '4.1s', delay: '0.8s', size: 3 },
  { left: '54%', bottom: '90%', dx: '-5px', dur: '3.8s', delay: '1.5s', size: 4 },
  { left: '72%', bottom: '92%', dx: '9px', dur: '3.2s', delay: '0.3s', size: 3 },
  { left: '86%', bottom: '82%', dx: '7px', dur: '4.4s', delay: '1.9s', size: 3 },
  { left: '46%', bottom: '97%', dx: '-10px', dur: '3.6s', delay: '2.3s', size: 4 },
];

const ACTIVATE_PARTICLES = [
  { left: '16%', top: '76%', px: '-34px', py: '-42px', size: 4, dur: '580ms', delay: '0ms', color: '#fff8dc' },
  { left: '28%', top: '82%', px: '-22px', py: '-56px', size: 5, dur: '610ms', delay: '30ms', color: '#ffd97d' },
  { left: '42%', top: '80%', px: '-10px', py: '-64px', size: 4, dur: '560ms', delay: '15ms', color: '#ffffff' },
  { left: '54%', top: '84%', px: '12px', py: '-62px', size: 5, dur: '600ms', delay: '45ms', color: '#ffd97d' },
  { left: '68%', top: '80%', px: '26px', py: '-54px', size: 4, dur: '570ms', delay: '20ms', color: '#fff8dc' },
  { left: '84%', top: '74%', px: '36px', py: '-40px', size: 4, dur: '590ms', delay: '60ms', color: '#f4c05a' },
  { left: '20%', top: '52%', px: '-42px', py: '-30px', size: 3, dur: '540ms', delay: '50ms', color: '#ffd97d' },
  { left: '80%', top: '50%', px: '42px', py: '-32px', size: 3, dur: '550ms', delay: '40ms', color: '#fff8dc' },
  { left: '12%', top: '28%', px: '-36px', py: '-44px', size: 4, dur: '600ms', delay: '70ms', color: '#f4c05a' },
  { left: '88%', top: '28%', px: '36px', py: '-44px', size: 4, dur: '600ms', delay: '65ms', color: '#ffd97d' },
  { left: '36%', top: '18%', px: '-16px', py: '-52px', size: 3, dur: '560ms', delay: '80ms', color: '#fff8dc' },
  { left: '64%', top: '18%', px: '18px', py: '-52px', size: 3, dur: '560ms', delay: '75ms', color: '#ffffff' },
  { left: '48%', top: '68%', px: '-6px', py: '-72px', size: 4, dur: '620ms', delay: '10ms', color: '#ffffff' },
  { left: '56%', top: '68%', px: '8px', py: '-70px', size: 4, dur: '620ms', delay: '35ms', color: '#ffd97d' },
];

const PORTRAIT_BG = portraitBgAsset;
const WIDE_BG = wideBgAsset;
const PORTRAIT_ASPECT = 941 / 1672;
const WIDE_ASPECT = 16 / 9;

export async function preloadHomeDeskAssets(): Promise<void> {
  if (typeof window === 'undefined') return;
  const targetUrl = window.innerWidth > window.innerHeight ? WIDE_BG : PORTRAIT_BG;
  const imgPromise = new Promise<void>((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().catch(() => undefined).finally(resolve);
      } else {
        resolve();
      }
    };
    img.onerror = () => resolve();
    img.src = targetUrl;
    if (img.complete) resolve();
  });
  const fontsPromise =
    document.fonts?.ready.then(() => undefined).catch(() => undefined) ?? Promise.resolve();
  await Promise.race([
    Promise.all([imgPromise, fontsPromise]),
    new Promise<void>((resolve) => window.setTimeout(resolve, 1400)),
  ]);
}

interface FireflyConfig {
  left: string;
  top: string;
  size: number;
  dur: string;
  delay: string;
  alt?: boolean;
}

const PORTRAIT_FIREFLIES: FireflyConfig[] = [
  { left: '38.5%', top: '4.8%', size: 6, dur: '5.4s', delay: '0s' },
  { left: '61.6%', top: '11.4%', size: 6, dur: '6.2s', delay: '1.1s', alt: true },
  { left: '91.0%', top: '9.4%', size: 5, dur: '5.8s', delay: '2.3s' },
  { left: '19.5%', top: '14.5%', size: 4, dur: '6.8s', delay: '0.6s', alt: true },
  { left: '49.2%', top: '23.0%', size: 4, dur: '4.9s', delay: '1.9s' },
  { left: '78.4%', top: '4.2%', size: 4, dur: '6.5s', delay: '3.0s', alt: true },
  { left: '84.5%', top: '24.5%', size: 3, dur: '5.5s', delay: '1.4s' },
];

const WIDE_FIREFLIES: FireflyConfig[] = [
  { left: '41.5%', top: '8.5%', size: 6, dur: '5.6s', delay: '0s' },
  { left: '58.0%', top: '14.5%', size: 6, dur: '6.4s', delay: '1.2s', alt: true },
  { left: '81.5%', top: '11.5%', size: 5, dur: '5.9s', delay: '2.1s' },
  { left: '18.5%', top: '15.0%', size: 5, dur: '6.7s', delay: '0.7s', alt: true },
  { left: '49.5%', top: '26.0%', size: 4, dur: '5.1s', delay: '1.8s' },
  { left: '72.0%', top: '7.5%', size: 4, dur: '6.3s', delay: '2.9s', alt: true },
  { left: '88.5%', top: '26.5%', size: 4, dur: '5.4s', delay: '1.5s' },
];

interface StageRect {
  vw: number;
  vh: number;
  rw: number;
  rh: number;
  left: number;
  top: number;
  isLandscape: boolean;
}

function computeStageRect(vw: number, vh: number): StageRect {
  const safeW = Math.max(1, vw);
  const safeH = Math.max(1, vh);
  const isLandscape = safeW > safeH;
  const imgAspect = isLandscape ? WIDE_ASPECT : PORTRAIT_ASPECT;

  let rw: number;
  let rh: number;
  if (safeW / safeH > imgAspect) {
    rw = safeW;
    rh = safeW / imgAspect;
  } else {
    rh = safeH;
    rw = safeH * imgAspect;
  }
  return {
    vw: safeW,
    vh: safeH,
    rw,
    rh,
    left: (safeW - rw) * 0.5,
    top: (safeH - rh) * 0.5,
    isLandscape,
  };
}

// High-detail 96x168 integer-grid pixel-art rounded card geometry (symmetric 8-row corner arc)
const CARD_PX_W = 96;
const CARD_PX_H = 168;
const CARD_CORNER_C = 11;
const CARD_CORNER_R = 10.9;

function isInsideRoundedCard(x: number, y: number, inset: number): boolean {
  if (x < inset || y < inset || x >= CARD_PX_W - inset || y >= CARD_PX_H - inset) return false;
  const qx = Math.min(x, CARD_PX_W - 1 - x);
  const qy = Math.min(y, CARD_PX_H - 1 - y);
  if (qx >= CARD_CORNER_C || qy >= CARD_CORNER_C) return true;
  return Math.hypot(CARD_CORNER_C - qx - 0.5, CARD_CORNER_C - qy - 0.5) <= CARD_CORNER_R - inset;
}

const CARD_CORNER_INSETS: number[] = Array.from({ length: CARD_CORNER_C }, (_, y) => {
  for (let x = 0; x < CARD_CORNER_C; x++) {
    if (isInsideRoundedCard(x, y, 0)) return x;
  }
  return CARD_CORNER_C;
});

function buildCardPixelClipPath(): string {
  const pctX = (x: number) => `${((x / CARD_PX_W) * 100).toFixed(3)}%`;
  const pctY = (y: number) => `${((y / CARD_PX_H) * 100).toFixed(3)}%`;

  // Exact top-left staircase from bottom-most edge (x=0, y=firstFullY) up to top edge (x=insets[0], y=0)
  const tl: Array<[number, number]> = [];
  let firstFullY = CARD_CORNER_C;
  for (let y = 0; y < CARD_CORNER_C; y++) {
    if (CARD_CORNER_INSETS[y] === 0) {
      firstFullY = y;
      break;
    }
  }
  let prevIns = 0;
  for (let y = firstFullY - 1; y >= 0; y--) {
    const ins = CARD_CORNER_INSETS[y];
    if (ins !== prevIns) {
      tl.push([prevIns, y + 1]);
      tl.push([ins, y + 1]);
      prevIns = ins;
    }
  }
  tl.push([CARD_CORNER_INSETS[0], 0]);

  const tlRev = [...tl].reverse();
  const pts: Array<[number, number]> = [
    ...tl,
    ...tlRev.map(([x, y]): [number, number] => [CARD_PX_W - x, y]),
    ...tl.map(([x, y]): [number, number] => [CARD_PX_W - x, CARD_PX_H - y]),
    ...tlRev.map(([x, y]): [number, number] => [x, CARD_PX_H - y]),
  ];

  return `polygon(${pts.map(([x, y]) => `${pctX(x)} ${pctY(y)}`).join(', ')})`;
}

interface PixelRun {
  x: number;
  y: number;
  w: number;
  h: number;
}

function buildRoundedRingRuns(outerInset: number, innerInset: number): PixelRun[] {
  const runs: PixelRun[] = [];
  for (let y = outerInset; y < CARD_PX_H - outerInset; y++) {
    // Fast skip straight middle section (merge into 2 vertical rails below)
    if (y >= CARD_CORNER_C && y < CARD_PX_H - CARD_CORNER_C) continue;
    let start = -1;
    for (let x = outerInset; x < CARD_PX_W - outerInset; x++) {
      const inRing =
        isInsideRoundedCard(x, y, outerInset) && !isInsideRoundedCard(x, y, innerInset);
      if (inRing && start === -1) start = x;
      if (!inRing && start !== -1) {
        runs.push({ x: start, y, w: x - start, h: 1 });
        start = -1;
      }
    }
    if (start !== -1) {
      runs.push({ x: start, y, w: CARD_PX_W - outerInset - start, h: 1 });
    }
  }
  const thickness = innerInset - outerInset;
  const midH = CARD_PX_H - CARD_CORNER_C * 2;
  runs.push({ x: outerInset, y: CARD_CORNER_C, w: thickness, h: midH });
  runs.push({ x: CARD_PX_W - innerInset, y: CARD_CORNER_C, w: thickness, h: midH });
  return runs;
}

const CARD_PIXEL_CLIP_PATH = buildCardPixelClipPath();
const CARD_OUTER_BORDER_RUNS = buildRoundedRingRuns(0, 3);
const CARD_INNER_BEVEL_RUNS = buildRoundedRingRuns(3, 5);
const CARD_BACK_INNER_RUNS = buildRoundedRingRuns(6, 7);
const CARD_FRONT_INK_RUNS = buildRoundedRingRuns(0, 2);
const CARD_FRONT_GOLD_RUNS = buildRoundedRingRuns(2, 5);
const CARD_FRONT_UMBER_RUNS = buildRoundedRingRuns(5, 7);

const PixelRuns: React.FC<{ runs: PixelRun[]; fill: string }> = ({ runs, fill }) => (
  <>
    {runs.map((r, i) => (
      <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} fill={fill} />
    ))}
  </>
);

const CardBackArtwork: React.FC<{ featured?: boolean }> = ({ featured }) => {
  const outerBorder = featured ? '#f5d896' : '#a8895b';
  const innerLine = featured ? '#cfa663' : '#6f583a';
  const glyphColor = featured ? '#fff2cc' : '#e6cfa0';
  const accentColor = featured ? '#ffe29c' : '#b89660';
  const baseBg = featured ? '#241a11' : '#1b130c';
  const innerFill = featured ? '#312316' : '#241a11';

  return (
    <div
      className="relative w-full h-full"
      style={{
        filter: featured
          ? 'drop-shadow(0 0 10px rgba(245, 212, 138, 0.42))'
          : 'drop-shadow(0 2px 8px rgba(8, 5, 2, 0.72))',
      }}
    >
      <div
        className="relative w-full h-full overflow-hidden"
        style={{
          backgroundColor: baseBg,
          clipPath: CARD_PIXEL_CLIP_PATH,
        }}
      >
        {/* High-detail 96x168 pixel-art grimoire back with finely stepped rounded corners */}
        <svg
          viewBox={`0 0 ${CARD_PX_W} ${CARD_PX_H}`}
          className="w-full h-full block select-none pointer-events-none"
          shapeRendering="crispEdges"
          aria-hidden="true"
        >
          {/* Dark espresso leather base + subtle pixel dither */}
          <rect x="0" y="0" width={CARD_PX_W} height={CARD_PX_H} fill={baseBg} />
          <rect x="5" y="5" width={CARD_PX_W - 10} height={CARD_PX_H - 10} fill={innerFill} />
          {Array.from({ length: 10 }).map((_, row) =>
            Array.from({ length: 5 }).map((__, col) => (
              <rect
                key={`${row}-${col}`}
                x={12 + col * 16 + (row % 2 === 0 ? 0 : 8)}
                y={14 + row * 14}
                width="2"
                height="2"
                fill={outerBorder}
                fillOpacity={featured ? '0.14' : '0.09'}
              />
            )),
          )}

          {/* Detailed concentric pixel-art rounded borders */}
          <PixelRuns runs={CARD_OUTER_BORDER_RUNS} fill={outerBorder} />
          <PixelRuns runs={CARD_INNER_BEVEL_RUNS} fill={baseBg} />
          <PixelRuns runs={CARD_BACK_INNER_RUNS} fill={innerLine} />

          {/* Corner square brass pips tucked neatly inside the rounded arc */}
          <rect x="13" y="13" width="5" height="5" fill={accentColor} />
          <rect x="15" y="15" width="1" height="1" fill={baseBg} />
          <rect x="78" y="13" width="5" height="5" fill={accentColor} />
          <rect x="80" y="15" width="1" height="1" fill={baseBg} />
          <rect x="13" y="150" width="5" height="5" fill={accentColor} />
          <rect x="15" y="152" width="1" height="1" fill={baseBg} />
          <rect x="78" y="150" width="5" height="5" fill={accentColor} />
          <rect x="80" y="152" width="1" height="1" fill={baseBg} />

          {/* Vertical top & bottom diamond filigree stems */}
          <rect x="46" y="18" width="4" height="30" fill={innerLine} />
          <rect x="44" y="28" width="8" height="8" fill={baseBg} />
          <rect x="46" y="26" width="4" height="12" fill={accentColor} />
          <rect x="42" y="30" width="12" height="4" fill={accentColor} />
          <rect x="46" y="30" width="4" height="4" fill={glyphColor} />

          <rect x="46" y="120" width="4" height="30" fill={innerLine} />
          <rect x="44" y="132" width="8" height="8" fill={baseBg} />
          <rect x="46" y="130" width="4" height="12" fill={accentColor} />
          <rect x="42" y="134" width="12" height="4" fill={accentColor} />
          <rect x="46" y="134" width="4" height="4" fill={glyphColor} />

          {/* Center pixel-stepped octagon compass ring */}
          <rect x="34" y="54" width="28" height="4" fill={outerBorder} />
          <rect x="34" y="110" width="28" height="4" fill={outerBorder} />
          <rect x="18" y="70" width="4" height="28" fill={outerBorder} />
          <rect x="74" y="70" width="4" height="28" fill={outerBorder} />
          <rect x="26" y="58" width="8" height="4" fill={outerBorder} />
          <rect x="62" y="58" width="8" height="4" fill={outerBorder} />
          <rect x="26" y="106" width="8" height="4" fill={outerBorder} />
          <rect x="62" y="106" width="8" height="4" fill={outerBorder} />
          <rect x="22" y="62" width="4" height="8" fill={outerBorder} />
          <rect x="70" y="62" width="4" height="8" fill={outerBorder} />
          <rect x="22" y="98" width="4" height="8" fill={outerBorder} />
          <rect x="70" y="98" width="4" height="8" fill={outerBorder} />

          {/* Inner compass ring pixels */}
          <rect x="36" y="60" width="24" height="2" fill={innerLine} />
          <rect x="36" y="106" width="24" height="2" fill={innerLine} />
          <rect x="24" y="72" width="2" height="24" fill={innerLine} />
          <rect x="70" y="72" width="2" height="24" fill={innerLine} />

          {/* 12 radiating pixel compass ticks */}
          <rect x="46" y="46" width="4" height="8" fill={accentColor} />
          <rect x="46" y="114" width="4" height="8" fill={accentColor} />
          <rect x="12" y="82" width="6" height="4" fill={accentColor} />
          <rect x="78" y="82" width="6" height="4" fill={accentColor} />
          <rect x="28" y="52" width="4" height="4" fill={innerLine} />
          <rect x="64" y="52" width="4" height="4" fill={innerLine} />
          <rect x="28" y="112" width="4" height="4" fill={innerLine} />
          <rect x="64" y="112" width="4" height="4" fill={innerLine} />
          <rect x="16" y="64" width="4" height="4" fill={innerLine} />
          <rect x="76" y="64" width="4" height="4" fill={innerLine} />
          <rect x="16" y="100" width="4" height="4" fill={innerLine} />
          <rect x="76" y="100" width="4" height="4" fill={innerLine} />

          {/* Recessed inner medallion backing */}
          <rect x="30" y="66" width="36" height="36" fill={baseBg} />
          <rect x="34" y="62" width="28" height="44" fill={baseBg} />
        </svg>

        {/* Shared crisp 16x16 pixel-art diamond emblem across all cards */}
        <div
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
          style={{
            color: glyphColor,
            filter: featured
              ? 'drop-shadow(0 0 6px rgba(255, 224, 150, 0.8))'
              : 'drop-shadow(0 1px 0 rgba(10, 7, 4, 0.9))',
          }}
        >
          <HomeCardPixelEmblem className="w-[42%] h-auto aspect-square" />
        </div>

        {/* Subtle warm champagne-gold screen sheen on center Online card */}
        {featured && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 animate-home-card-glow"
            style={{
              background:
                'radial-gradient(ellipse 72% 62% at 50% 50%, rgba(255, 224, 150, 0.34) 0%, rgba(218, 174, 92, 0.14) 54%, transparent 82%)',
              mixBlendMode: 'screen',
            }}
          />
        )}
      </div>
    </div>
  );
};

/**
 * Warm dark-beige pixel-art parchment flipped face:
 * high-detail 96x168 stepped pixel-art rounded corners, Bayer-dithered cream/tan parchment,
 * triple espresso/gold/umber pixel frame, shared pixel diamond medallion, and clean fitted nameplate.
 */
const CardLabelFace: React.FC<{
  card: DeskCardConfig;
  cw: number;
  isActivating: boolean;
}> = ({ card, cw, isActivating }) => {
  const titleFontPx = Math.max(5.5, Math.min(9.5, (cw * 0.55) / Math.max(5, card.frontTitle.length)));
  const outerInk = isActivating ? '#ffd9a0' : '#2b1f14';

  return (
    <div
      className="relative w-full h-full"
      style={{
        filter: isActivating
          ? 'drop-shadow(0 0 14px rgba(255, 217, 160, 0.85))'
          : card.featured
            ? 'drop-shadow(0 0 10px rgba(244, 209, 139, 0.45))'
            : 'drop-shadow(0 2px 6px rgba(8, 5, 2, 0.55))',
      }}
    >
      <div
        className="relative w-full h-full overflow-hidden flex flex-col items-center justify-between py-[14%] px-[11%] text-center"
        style={{
          backgroundColor: '#efe0c2',
          backgroundImage:
            'radial-gradient(ellipse 70% 64% at 50% 42%, #fbf4e4 0%, #efe0c2 44%, #dec79e 76%, #cbb084 100%), repeating-conic-gradient(rgba(140,109,70,0.08) 0% 25%, transparent 0% 50%)',
          backgroundSize: '100% 100%, 4px 4px',
          filter: card.featured || isActivating ? 'none' : 'brightness(0.94) saturate(0.9)',
          clipPath: CARD_PIXEL_CLIP_PATH,
        }}
      >
        {/* High-detail stepped pixel-art triple border (espresso -> gold -> umber) */}
        <svg
          viewBox={`0 0 ${CARD_PX_W} ${CARD_PX_H}`}
          className="pointer-events-none absolute inset-0 w-full h-full block"
          shapeRendering="crispEdges"
          aria-hidden="true"
        >
          <PixelRuns runs={CARD_FRONT_INK_RUNS} fill={outerInk} />
          <PixelRuns runs={CARD_FRONT_GOLD_RUNS} fill="#c6984b" />
          <PixelRuns runs={CARD_FRONT_UMBER_RUNS} fill="#8c6d46" />

          {/* 4 crisp corner pixel squares tucked neatly inside the rounded arc */}
          <rect x="11" y="11" width="5" height="5" fill="#2b1f14" />
          <rect x="13" y="13" width="1" height="1" fill="#d4aa5a" />
          <rect x="80" y="11" width="5" height="5" fill="#2b1f14" />
          <rect x="82" y="13" width="1" height="1" fill="#d4aa5a" />
          <rect x="11" y="152" width="5" height="5" fill="#2b1f14" />
          <rect x="13" y="154" width="1" height="1" fill="#d4aa5a" />
          <rect x="80" y="152" width="5" height="5" fill="#2b1f14" />
          <rect x="82" y="154" width="1" height="1" fill="#d4aa5a" />
        </svg>

        {/* Top Pixel-Art Medallion */}
        <div className="relative z-10 w-[72%] aspect-square flex items-center justify-center mt-[2%]">
          <svg
            viewBox="0 0 32 32"
            className="w-full h-full block"
            shapeRendering="crispEdges"
            aria-hidden="true"
          >
            {/* Stepped pixel cardinal & diagonal rays */}
            <rect x="15" y="0" width="2" height="4" fill="#2b1f14" />
            <rect x="15" y="28" width="2" height="4" fill="#2b1f14" />
            <rect x="0" y="15" width="4" height="2" fill="#2b1f14" />
            <rect x="28" y="15" width="4" height="2" fill="#2b1f14" />
            <rect x="5" y="5" width="2" height="2" fill="#8c6d46" />
            <rect x="25" y="5" width="2" height="2" fill="#8c6d46" />
            <rect x="5" y="25" width="2" height="2" fill="#8c6d46" />
            <rect x="25" y="25" width="2" height="2" fill="#8c6d46" />
            <rect x="9" y="2" width="2" height="2" fill="#8c6d46" />
            <rect x="21" y="2" width="2" height="2" fill="#8c6d46" />
            <rect x="9" y="28" width="2" height="2" fill="#8c6d46" />
            <rect x="21" y="28" width="2" height="2" fill="#8c6d46" />
            <rect x="2" y="9" width="2" height="2" fill="#8c6d46" />
            <rect x="28" y="9" width="2" height="2" fill="#8c6d46" />
            <rect x="2" y="21" width="2" height="2" fill="#8c6d46" />
            <rect x="28" y="21" width="2" height="2" fill="#8c6d46" />

            {/* Outer espresso pixel octagon ring */}
            <rect x="11" y="4" width="10" height="24" fill="#2b1f14" />
            <rect x="4" y="11" width="24" height="10" fill="#2b1f14" />
            <rect x="6" y="7" width="20" height="18" fill="#2b1f14" />
            <rect x="7" y="6" width="18" height="20" fill="#2b1f14" />

            {/* Gold inner rim */}
            <rect x="11" y="6" width="10" height="20" fill="#c6984b" />
            <rect x="6" y="11" width="20" height="10" fill="#c6984b" />
            <rect x="8" y="8" width="16" height="16" fill="#c6984b" />

            {/* Espresso ink hairline */}
            <rect x="11" y="7" width="10" height="18" fill="#2b1f14" />
            <rect x="7" y="11" width="18" height="10" fill="#2b1f14" />
            <rect x="9" y="9" width="14" height="14" fill="#2b1f14" />

            {/* Recessed dark-umber emblem disc */}
            <rect x="12" y="8" width="8" height="16" fill="#2e2116" />
            <rect x="8" y="12" width="16" height="8" fill="#2e2116" />
            <rect x="10" y="10" width="12" height="12" fill="#2e2116" />
          </svg>
          <div
            className="pointer-events-none absolute inset-0 flex items-center justify-center transition-all duration-300"
            style={{
              color: isActivating ? '#fffbe6' : '#f5d896',
              filter: isActivating
                ? 'drop-shadow(0 0 8px rgba(255, 240, 178, 0.95))'
                : undefined,
            }}
          >
            <HomeCardPixelEmblem className="w-[44%] h-[44%]" />
          </div>
        </div>

        {/* Fitted Lower Espresso/Gold Nameplate (lights up warmly on click activation) */}
        <div className="relative z-10 w-full mb-[6%]">
          <div
            className={`w-full border-[2px] p-[2px] transition-colors duration-300 ${
              isActivating
                ? 'border-[#fff2cc] bg-[#ffe08a] shadow-[0_0_16px_rgba(255,222,126,0.9)]'
                : 'border-[#2b1f14] bg-[#c6984b]'
            }`}
          >
            <div
              className="w-full py-[14%] px-1 flex items-center justify-center overflow-hidden transition-colors duration-300"
              style={{
                background: isActivating ? '#14100c' : '#2e2116',
              }}
            >
              <span
                className={`font-px tracking-[0.02em] leading-none whitespace-nowrap ${
                  isActivating ? 'animate-home-card-text-ignite text-[#ffffff]' : 'text-[#fff4d8]'
                }`}
                style={{ fontSize: `${titleFontPx}px` }}
              >
                {card.frontTitle}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface PointerState {
  pointerId: number;
  startX: number;
  startY: number;
  dragged: boolean;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  matchSettings,
  hasActiveMatch,
  muted,
  isFullscreen,
  nickname,
  signedInUser,
  playerProfile,
  authBusy,
  onChangeNickname,
  onGoogleSignIn,
  onGoogleSignOut,
  onOpenOnlineHub,
  onStartSetup,
  onQuickPlay: _onQuickPlay,
  onStartTutorial,
  onResumeMatch,
  onOpenConcordance,
  onToggleMute,
  onToggleFullscreen,
  overlayOpen = false,
  onSceneReady,
}) => {
  const stageContainerRef = useRef<HTMLElement | null>(null);
  const bgImgRef = useRef<HTMLImageElement | null>(null);
  const settingsMenuRef = useRef<HTMLDivElement | null>(null);
  const onSceneReadyRef = useRef(onSceneReady);
  onSceneReadyRef.current = onSceneReady;
  const sceneReadyFiredRef = useRef(false);
  const [bgReady, setBgReady] = useState(false);
  const [bookReady, setBookReady] = useState(false);
  const [fontsReady, setFontsReady] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [stage, setStage] = useState<StageRect>(() =>
    computeStageRect(
      typeof window !== 'undefined' ? window.innerWidth : 390,
      typeof window !== 'undefined' ? window.innerHeight : 780,
    ),
  );

  const [nameDraft, setNameDraft] = useState(nickname);
  const [bgError, setBgError] = useState<{ portrait?: boolean; wide?: boolean }>({});
  const [flipped, setFlipped] = useState<Record<CardId, boolean>>({
    local: false,
    online: false,
    tutorial: false,
  });
  const [flipDeg, setFlipDeg] = useState<Record<CardId, number>>({
    local: 0,
    online: 0,
    tutorial: 0,
  });
  const [dragTilt, setDragTilt] = useState<Record<CardId, number>>({
    local: 0,
    online: 0,
    tutorial: 0,
  });
  const [nudgingCard, setNudgingCard] = useState<CardId | null>(null);
  const [flipAnim, setFlipAnim] = useState<
    Partial<Record<CardId, { fromDeg: number; midDeg: number; toDeg: number; seq: number }>>
  >({});
  const [hintCard, setHintCard] = useState<CardId | null>(null);
  const [activatingCard, setActivatingCard] = useState<CardId | null>(null);
  const [bookHovered, setBookHovered] = useState(false);
  const [bookOpening, setBookOpening] = useState(false);
  const [bookResetKey, setBookResetKey] = useState(0);
  const [lastFlippedCard, setLastFlippedCard] = useState<CardId | null>(null);

  const [passiveCard, setPassiveCard] = useState<CardId | null>(null);
  const [passiveCycleKey, setPassiveCycleKey] = useState(0);

  const flippedRef = useRef(flipped);
  flippedRef.current = flipped;
  const flipDegRef = useRef(flipDeg);
  flipDegRef.current = flipDeg;
  const pointersRef = useRef<Partial<Record<CardId, PointerState>>>({});
  const navTimerRef = useRef<number | null>(null);
  const nudgeTimerRef = useRef<number | null>(null);
  const hintTimerRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const seqTimerRef = useRef<number | null>(null);
  const flipClearTimersRef = useRef<Partial<Record<CardId, number>>>({});
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);

  const isBusy = activatingCard !== null || bookOpening;
  const anyCardFlipped = flipped.local || flipped.online || flipped.tutorial;

  useEffect(() => {
    if (bgImgRef.current?.complete && bgImgRef.current.naturalWidth > 0) {
      setBgReady(true);
    }
  }, [stage.isLandscape]);

  useEffect(() => {
    let active = true;
    const readyPromise = document.fonts?.ready;
    if (!readyPromise) {
      setFontsReady(true);
      return;
    }
    void readyPromise
      .then(() => {
        if (active) setFontsReady(true);
      })
      .catch(() => {
        if (active) setFontsReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const safety = window.setTimeout(() => {
      if (!sceneReadyFiredRef.current) {
        sceneReadyFiredRef.current = true;
        onSceneReadyRef.current?.();
      }
    }, 1500);
    return () => window.clearTimeout(safety);
  }, []);

  useEffect(() => {
    if (bgReady && bookReady && fontsReady && !sceneReadyFiredRef.current) {
      sceneReadyFiredRef.current = true;
      onSceneReadyRef.current?.();
    }
  }, [bgReady, bookReady, fontsReady]);

  // Measure actual <main> container continuously so backdrop image, cards, and 3D book share exact table coordinates
  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el) return;
    const measure = () => {
      setStage(computeStageRect(el.clientWidth, el.clientHeight));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setNameDraft(nickname);
  }, [nickname]);

  const stopPassiveAndClear = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (seqTimerRef.current !== null) {
      window.clearTimeout(seqTimerRef.current);
      seqTimerRef.current = null;
    }
    setPassiveCard(null);
  }, []);

  const schedulePassiveSequence = useCallback(() => {
    stopPassiveAndClear();
    if (overlayOpen || settingsOpen || anyCardFlipped || isBusy) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const runStep = (idx: number) => {
      const cardId = CARD_ORDER[idx];
      setPassiveCard(cardId);
      setPassiveCycleKey((k) => k + 1);

      seqTimerRef.current = window.setTimeout(() => {
        setPassiveCard(null);
        const nextIdx = (idx + 1) % CARD_ORDER.length;
        const delay = nextIdx === 0 ? PASSIVE_LOOP_REST_MS : PASSIVE_GAP_MS;
        seqTimerRef.current = window.setTimeout(() => {
          runStep(nextIdx);
        }, delay);
      }, PASSIVE_FLIP_DURATION_MS);
    };

    idleTimerRef.current = window.setTimeout(() => {
      runStep(0);
    }, IDLE_DELAY_MS);
  }, [anyCardFlipped, isBusy, overlayOpen, settingsOpen, stopPassiveAndClear]);

  // Reset the 3D Concordance book and cards cleanly when entering Home, closing/opening menus, or returning to the tab
  const resetHomeStage = useCallback(() => {
    if (navTimerRef.current !== null) {
      window.clearTimeout(navTimerRef.current);
      navTimerRef.current = null;
    }
    if (nudgeTimerRef.current !== null) {
      window.clearTimeout(nudgeTimerRef.current);
      nudgeTimerRef.current = null;
    }
    if (hintTimerRef.current !== null) {
      window.clearTimeout(hintTimerRef.current);
      hintTimerRef.current = null;
    }
    stopPassiveAndClear();
    setBookOpening(false);
    setBookHovered(false);
    setActivatingCard(null);
    setNudgingCard(null);
    setFlipAnim({});
    setHintCard(null);
    setFlipped({ local: false, online: false, tutorial: false });
    setFlipDeg({ local: 0, online: 0, tutorial: 0 });
    setLastFlippedCard(null);
    setSettingsOpen(false);
    setBookResetKey((k) => k + 1);
  }, [stopPassiveAndClear]);

  useEffect(() => {
    resetHomeStage();
  }, [overlayOpen, resetHomeStage]);

  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (settingsMenuRef.current && !settingsMenuRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSettingsOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [settingsOpen]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        resetHomeStage();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [resetHomeStage]);

  useEffect(() => {
    schedulePassiveSequence();

    const onActivity = () => {
      schedulePassiveSequence();
    };
    const onPointerMove = (e: PointerEvent) => {
      const prev = lastPointerPosRef.current;
      if (prev && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 4) return;
      lastPointerPosRef.current = { x: e.clientX, y: e.clientY };
      schedulePassiveSequence();
    };

    window.addEventListener('pointerdown', onActivity, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('touchstart', onActivity, { passive: true });
    window.addEventListener('wheel', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity);

    return () => {
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('touchstart', onActivity);
      window.removeEventListener('wheel', onActivity);
      window.removeEventListener('keydown', onActivity);
      stopPassiveAndClear();
    };
  }, [schedulePassiveSequence, stopPassiveAndClear]);

  useEffect(() => {
    return () => {
      if (navTimerRef.current !== null) window.clearTimeout(navTimerRef.current);
      if (nudgeTimerRef.current !== null) window.clearTimeout(nudgeTimerRef.current);
      if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
      stopPassiveAndClear();
    };
  }, [stopPassiveAndClear]);

  const commitName = () => {
    const t = nameDraft.trim();
    if (t && t !== nickname) {
      onChangeNickname(t);
    } else {
      setNameDraft(nickname);
    }
  };

  const triggerNudgeHint = (id: CardId) => {
    stopPassiveAndClear();
    setNudgingCard(id);
    setHintCard(id);
    if (nudgeTimerRef.current !== null) window.clearTimeout(nudgeTimerRef.current);
    if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
    nudgeTimerRef.current = window.setTimeout(() => setNudgingCard(null), 380);
    hintTimerRef.current = window.setTimeout(() => setHintCard(null), 1900);
  };

  const navigateForCard = (id: CardId) => {
    if (isBusy) return;
    stopPassiveAndClear();
    setActivatingCard(id);
    if (navTimerRef.current !== null) window.clearTimeout(navTimerRef.current);
    navTimerRef.current = window.setTimeout(() => {
      if (id === 'local') onStartSetup();
      else if (id === 'online') onOpenOnlineHub();
      else onStartTutorial();
    }, 620);
  };

  const handleBookClick = () => {
    if (isBusy) return;
    stopPassiveAndClear();
    setBookHovered(false);
    setBookOpening(true);
  };

  const handleBookOpenComplete = useCallback(() => {
    onOpenConcordance();
  }, [onOpenConcordance]);

  const scheduleFlipAnimClear = useCallback((cid: CardId) => {
    const existing = flipClearTimersRef.current[cid];
    if (existing !== undefined) {
      window.clearTimeout(existing);
    }
    flipClearTimersRef.current[cid] = window.setTimeout(() => {
      setFlipAnim((prev) => (prev[cid] ? { ...prev, [cid]: undefined } : prev));
    }, 620);
  }, []);

  // Flip one card open in the exact swipe direction and close any previously open card
  const flipOnlyCardOpen = useCallback(
    (targetId: CardId, dir: -1 | 1 = 1) => {
      const prevFlipped = flippedRef.current;
      const prevDegs = flipDegRef.current;
      const nextFlipped: Record<CardId, boolean> = {
        local: targetId === 'local',
        online: targetId === 'online',
        tutorial: targetId === 'tutorial',
      };
      const nextDegs: Record<CardId, number> = { ...prevDegs };
      const closingIds = CARD_ORDER.filter((cid) => cid !== targetId && prevFlipped[cid]);

      setFlipAnim((pa) => {
        const nextAnim = { ...pa };
        for (const cid of closingIds) {
          const fromDeg = prevDegs[cid];
          const closeDir: -1 | 1 = fromDeg >= 0 ? -1 : 1;
          const toDeg = fromDeg + closeDir * 180;
          nextDegs[cid] = toDeg;
          nextAnim[cid] = {
            fromDeg,
            midDeg: fromDeg + closeDir * 108,
            toDeg,
            seq: (pa[cid]?.seq ?? 0) + 1,
          };
          scheduleFlipAnimClear(cid);
        }
        if (!prevFlipped[targetId]) {
          const fromDeg = prevDegs[targetId];
          const toDeg = fromDeg + dir * 180;
          nextDegs[targetId] = toDeg;
          nextAnim[targetId] = {
            fromDeg,
            midDeg: fromDeg + dir * 108,
            toDeg,
            seq: (pa[targetId]?.seq ?? 0) + 1,
          };
          scheduleFlipAnimClear(targetId);
        }
        return nextAnim;
      });

      flippedRef.current = nextFlipped;
      flipDegRef.current = nextDegs;
      setFlipped(nextFlipped);
      setFlipDeg(nextDegs);
      setLastFlippedCard(targetId);
      setHintCard((cur) => (cur === targetId ? null : cur));
    },
    [scheduleFlipAnimClear],
  );

  const flipCardClosed = useCallback(
    (id: CardId, dir: -1 | 1 = -1) => {
      const fromDeg = flipDegRef.current[id];
      const toDeg = fromDeg + dir * 180;
      const nextFlipped = { ...flippedRef.current, [id]: false };
      const nextDegs = { ...flipDegRef.current, [id]: toDeg };

      flippedRef.current = nextFlipped;
      flipDegRef.current = nextDegs;
      setFlipped(nextFlipped);
      setFlipDeg(nextDegs);
      setFlipAnim((pa) => ({
        ...pa,
        [id]: {
          fromDeg,
          midDeg: fromDeg + dir * 108,
          toDeg,
          seq: (pa[id]?.seq ?? 0) + 1,
        },
      }));
      scheduleFlipAnimClear(id);
      setLastFlippedCard((cur) => {
        if (cur !== id) return cur;
        return CARD_ORDER.find((cid) => nextFlipped[cid]) ?? null;
      });
    },
    [scheduleFlipAnimClear],
  );

  const handleSealClick = () => {
    if (isBusy) return;
    stopPassiveAndClear();
    if (lastFlippedCard && flipped[lastFlippedCard]) {
      navigateForCard(lastFlippedCard);
      return;
    }
    const fallbackFlipped = CARD_ORDER.find((cid) => flipped[cid]);
    if (fallbackFlipped) {
      navigateForCard(fallbackFlipped);
      return;
    }
    if (passiveCard) {
      flipOnlyCardOpen(passiveCard, 1);
      return;
    }
    triggerNudgeHint('online');
  };

  const handleCardPointerDown = (id: CardId, e: React.PointerEvent<HTMLDivElement>) => {
    if (isBusy) return;
    stopPassiveAndClear();
    if ((e.target as HTMLElement).closest('button[data-secondary="true"]')) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointersRef.current[id] = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      dragged: false,
    };
  };

  const handleCardPointerMove = (id: CardId, e: React.PointerEvent<HTMLDivElement>) => {
    const p = pointersRef.current[id];
    if (!p || p.pointerId !== e.pointerId || p.dragged || isBusy) return;

    const dx = e.clientX - p.startX;
    const dy = e.clientY - p.startY;
    const isFlipped = flipped[id];

    const clampedTilt = Math.max(-24, Math.min(24, dx * 0.65));
    setDragTilt((prev) => (prev[id] === clampedTilt ? prev : { ...prev, [id]: clampedTilt }));

    if (!isFlipped && (Math.abs(dx) >= 20 || dy <= -20)) {
      p.dragged = true;
      const dir: -1 | 1 = dx < 0 ? -1 : 1;
      flipOnlyCardOpen(id, dir);
      setDragTilt((prev) => ({ ...prev, [id]: 0 }));
      return;
    }

    if (isFlipped && (Math.abs(dx) >= 28 || Math.abs(dy) >= 28)) {
      p.dragged = true;
      const dir: -1 | 1 = dx < 0 ? -1 : dx > 0 ? 1 : flipDegRef.current[id] >= 0 ? -1 : 1;
      flipCardClosed(id, dir);
      setDragTilt((prev) => ({ ...prev, [id]: 0 }));
    }
  };

  const handleCardPointerEnd = (id: CardId, e: React.PointerEvent<HTMLDivElement>) => {
    const p = pointersRef.current[id];
    if (!p || p.pointerId !== e.pointerId) return;
    pointersRef.current[id] = undefined;
    setDragTilt((prev) => ({ ...prev, [id]: 0 }));

    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (p.dragged || isBusy) return;
    if ((e.target as HTMLElement).closest('button[data-secondary="true"]')) return;

    if (flipped[id]) {
      navigateForCard(id);
    } else {
      triggerNudgeHint(id);
    }
  };

  const handleCardPointerCancel = (id: CardId) => {
    pointersRef.current[id] = undefined;
    setDragTilt((prev) => ({ ...prev, [id]: 0 }));
  };

  const handleCardKeyDown = (id: CardId, e: React.KeyboardEvent<HTMLDivElement>) => {
    if (isBusy) return;
    stopPassiveAndClear();
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!flipped[id]) {
        flipOnlyCardOpen(id, 1);
      } else {
        navigateForCard(id);
      }
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      const dir: -1 | 1 = e.key === 'ArrowLeft' ? -1 : 1;
      if (!flipped[id]) {
        flipOnlyCardOpen(id, dir);
      } else {
        flipCardClosed(id, dir);
      }
    }
  };

  // ── Exact Image-Locked Coordinates for Smaller Cards & 3D Book ──────────────
  // Shrink cards & book relative to the existing background framing so zero elements overlap.
  const usableRowW = stage.isLandscape
    ? Math.min(stage.vw * 0.66, stage.rw * 0.48)
    : Math.min(stage.vw * 0.84, stage.rw * 0.80);

  const sideCardW = usableRowW * 0.285;
  const centerCardW = usableRowW * 0.30;
  const cardGap = usableRowW * 0.045;
  // Longer sleek tarot proportion so cards sit visibly elongated and grounded on the table
  const sideCardH = sideCardW * 1.78;
  const centerCardH = centerCardW * 1.78;

  // Vertical center locked firmly across the middle of the wooden table
  const tableCardsCenterY = stage.top + stage.rh * 0.642;
  const tablePerspectivePx = stage.isLandscape ? stage.rw * 0.50 : stage.rw * 0.92;
  const tablePlaneTiltDeg = stage.isLandscape ? 54 : 58;
  const vanishY = stage.top + stage.rh * (stage.isLandscape ? 0.42 : 0.43);

  // Convert image-normalized book anchor -> viewport-normalized coords for the full-stage 3D WebGL canvas
  const rawBookStageX = stage.isLandscape ? 0.72 : 0.74;
  const rawBookStageY = stage.isLandscape ? 0.475 : 0.445;
  const bookScreenPxX = Math.min(
    stage.vw - Math.min(stage.vw, stage.rw) * 0.19,
    stage.left + stage.rw * rawBookStageX,
  );
  const bookScreenPxY = stage.top + stage.rh * rawBookStageY;
  const bookRestX = bookScreenPxX / stage.vw;
  const bookRestY = bookScreenPxY / stage.vh;
  const bookRestScale = stage.isLandscape
    ? Math.min(0.185, (stage.rh * 0.135) / Math.min(stage.vw, stage.vh))
    : Math.min(0.20, (stage.rw * 0.18) / Math.min(stage.vw, stage.vh));

  // Hit button centered tightly over the smaller resting 3D book
  const bookHitW = Math.min(stage.vw, stage.rw) * (stage.isLandscape ? 0.15 : 0.27);
  const bookHitH = bookHitW * 0.66;

  // Exact v4 circular seal geometry: portrait uses CSS (left 41.3%, top 82.2%, width 17.6%, aspect 1:1)
  const sealSizePx = stage.isLandscape
    ? Math.min(86, Math.max(60, Math.round(stage.rh * 0.118)))
    : stage.rw * 0.176;
  const sealCenterY = stage.isLandscape
    ? Math.min(
        stage.vh - sealSizePx * 0.86,
        Math.max(tableCardsCenterY + centerCardH * 0.62, stage.top + stage.rh * 0.86),
      )
    : stage.top + stage.rh * (0.822 + (0.176 * (941 / 1672)) * 0.5);
  const bottomLabelY = sealCenterY;
  const whisperHintY = Math.min(stage.vh - 16, sealCenterY + sealSizePx * 0.68);
  const titleTopY = Math.max(
    stage.isLandscape ? 14 : 58,
    stage.top + stage.rh * (stage.isLandscape ? 0.045 : 0.072),
  );

  const selectedFlippedCardId: CardId | null =
    lastFlippedCard && flipped[lastFlippedCard]
      ? lastFlippedCard
      : CARD_ORDER.find((cid) => flipped[cid]) ?? null;
  const activeBottomCardId: CardId | null =
    activatingCard ?? selectedFlippedCardId ?? (!anyCardFlipped && !isBusy ? passiveCard : null);
  const activeBottomCard = activeBottomCardId
    ? DESK_CARDS.find((c) => c.id === activeBottomCardId) ?? null
    : null;
  const bottomLabelIsPassive =
    !activatingCard &&
    !selectedFlippedCardId &&
    !anyCardFlipped &&
    !isBusy &&
    passiveCard !== null;
  const displayInitial = (nickname.trim()[0] || 'D').toUpperCase();
  const sealActive = activeBottomCard !== null;

  return (
    <div
      className="home-v4-shell relative w-full overflow-hidden text-[#f3e8d6] select-none flex items-center justify-center"
      style={{ height: 'var(--app-h, 100svh)' }}
    >
      {/* ── Top-Left Nameplate Profile Element (Hidden when Concordance / Setup is open) ── */}
      {!overlayOpen && (
        <div
          className="fixed z-40 flex items-center gap-2 pointer-events-auto"
          style={{
            top: 'max(10px, env(safe-area-inset-top))',
            left: 'max(10px, env(safe-area-inset-left))',
          }}
        >
        <div className="relative h-[44px] sm:h-[46px] mland:h-[38px] flex items-center gap-2 rounded-[4px] border-2 border-[#9a7e5c] bg-[#1a130d]/92 px-1.5 pr-2.5 shadow-[3px_3px_0_#0a0704] focus-within:border-[#ffd9a0] transition-colors">
          {/* Subtle brass pixel corner ticks */}
          <span aria-hidden="true" className="pointer-events-none absolute top-[2px] left-[2px] w-[3px] h-[3px] bg-[#c8a972]/80" />
          <span aria-hidden="true" className="pointer-events-none absolute bottom-[2px] right-[2px] w-[3px] h-[3px] bg-[#c8a972]/80" />

          {/* Avatar Crest Square */}
          <div
            aria-hidden="true"
            className={`w-[30px] h-[30px] sm:w-[32px] sm:h-[32px] mland:w-[26px] mland:h-[26px] rounded-[3px] border flex items-center justify-center shrink-0 ${
              signedInUser
                ? 'border-[#f4d18b] bg-gradient-to-b from-[#49371f] to-[#261c10] text-[#fff4d4]'
                : 'border-[#7c654b] bg-[#261d15] text-[#cbb89d]'
            }`}
          >
            {signedInUser ? (
              <span className="font-px text-[9px] leading-none">{displayInitial}</span>
            ) : (
              <User className="w-4 h-4" />
            )}
          </div>

          {/* Editable Nickname + Record Subline */}
          <div className="flex flex-col justify-center min-w-0 leading-none">
            <input
              type="text"
              value={nameDraft}
              maxLength={16}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitName();
                  (e.target as HTMLInputElement).blur();
                }
              }}
              aria-label="Your duelist nickname"
              className="w-[84px] sm:w-[116px] bg-transparent font-px text-[7.5px] sm:text-[8.5px] text-[#f6ebd8] placeholder-[#9f896d] focus:outline-none truncate"
            />
            <span className="mt-0.5 text-[12px] sm:text-[13px] mland:text-[11px] leading-none tabular-nums whitespace-nowrap text-[#cbb89d]">
              {signedInUser && playerProfile
                ? `${playerProfile.wins}W-${playerProfile.losses}L`
                : 'Guest Duelist'}
            </span>
          </div>

          {/* Compact inline auth button on wider viewports */}
          <button
            type="button"
            disabled={authBusy}
            onClick={signedInUser ? onGoogleSignOut : onGoogleSignIn}
            title={signedInUser ? 'Sign out of Google' : 'Sign in with Google'}
            aria-label={signedInUser ? 'Sign out of Google' : 'Sign in with Google'}
            className="home-v4-focus hidden sm:inline-flex h-[28px] w-[28px] items-center justify-center rounded-[3px] border border-[#7c654b]/80 bg-[#261d15] hover:bg-[#3a2d20] hover:border-[#f4d18b] text-[#f4d18b] cursor-pointer transition-colors disabled:opacity-50 shrink-0 ml-0.5"
          >
            {signedInUser ? <LogOut className="w-3.5 h-3.5" /> : <LogIn className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
      )}

      {/* ── Top-Right Settings Gear Button & Popover (Hidden when Concordance / Setup is open) ── */}
      {!overlayOpen && (
      <div
        ref={settingsMenuRef}
        className="fixed z-40 flex items-center gap-2 pointer-events-auto"
        style={{
          top: 'max(10px, env(safe-area-inset-top))',
          right: 'max(10px, env(safe-area-inset-right))',
        }}
      >
        {hasActiveMatch && (
          <button
            type="button"
            onClick={onResumeMatch}
            className="home-v4-focus h-[42px] sm:h-[44px] mland:h-[38px] rounded-[4px] font-px text-[7px] sm:text-[7.5px] px-2.5 sm:px-3 border-2 border-[#c8a96e] bg-[#4a3b20]/95 hover:bg-[#5e4b29] text-[#fff4d1] shadow-[3px_3px_0_#0a0704] inline-flex items-center justify-center whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            Resume →
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            stopPassiveAndClear();
            setSettingsOpen((open) => !open);
          }}
          aria-label="Open settings"
          aria-expanded={settingsOpen}
          aria-haspopup="dialog"
          title="Settings"
          className={`home-v4-focus h-[42px] w-[42px] sm:h-[44px] sm:w-[44px] mland:h-[38px] mland:w-[38px] rounded-[4px] border-2 shadow-[3px_3px_0_#0a0704] inline-flex items-center justify-center cursor-pointer transition-colors ${
            settingsOpen
              ? 'border-[#ffd9a0] bg-[#34281b] text-[#fff4d4]'
              : 'border-[#9a7e5c] bg-[#1a130d]/92 hover:bg-[#2a2016] hover:border-[#f4d18b] text-[#f3e8d6]'
          }`}
        >
          <Settings
            className={`w-[18px] h-[18px] sm:w-[20px] sm:h-[20px] transition-transform duration-300 ${
              settingsOpen ? 'rotate-90' : ''
            }`}
          />
        </button>

        {settingsOpen && (
          <div
            role="dialog"
            aria-label="Settings menu"
            className="absolute right-0 top-[calc(100%+8px)] w-[228px] rounded-[4px] border-2 border-[#9a7e5c] bg-[#1a130d]/96 p-3 shadow-[5px_5px_0_#0a0704] text-[#f3e8d6]"
          >
            <div className="flex items-center justify-between border-b border-[#6b5640]/70 pb-2 mb-2.5">
              <span className="font-px text-[8px] tracking-wider uppercase text-[#f4d18b]">
                Settings
              </span>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close settings"
                className="home-v4-focus w-7 h-7 rounded-[3px] border border-[#7c654b]/70 bg-[#261d15] hover:border-[#f4d18b] text-[#cbb89d] hover:text-[#fff4d4] inline-flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={onToggleMute}
                className="home-v4-focus h-[40px] w-full rounded-[4px] px-3 border border-[#7c654b]/85 bg-[#241b14] hover:bg-[#33271c] hover:border-[#f4d18b] flex items-center justify-between font-px text-[7.5px] cursor-pointer transition-colors"
              >
                <span>Sound Effects</span>
                <span className="inline-flex items-center gap-1.5 text-[#f4d18b]">
                  {muted ? (
                    <>
                      <VolumeX className="w-3.5 h-3.5 text-[#cbb89d]" />
                      <span className="text-[#cbb89d]">Off</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>On</span>
                    </>
                  )}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleFullscreen();
                  setSettingsOpen(false);
                }}
                className="home-v4-focus h-[40px] w-full rounded-[4px] px-3 border border-[#7c654b]/85 bg-[#241b14] hover:bg-[#33271c] hover:border-[#f4d18b] flex items-center justify-between font-px text-[7.5px] cursor-pointer transition-colors"
              >
                <span>Display</span>
                <span className="inline-flex items-center gap-1.5 text-[#f4d18b]">
                  <FullscreenPixelIcon isFullscreen={isFullscreen} className="w-3.5 h-3.5" />
                  <span>{isFullscreen ? 'Exit' : 'Full'}</span>
                </span>
              </button>

              <button
                type="button"
                disabled={authBusy}
                onClick={() => {
                  setSettingsOpen(false);
                  if (signedInUser) onGoogleSignOut();
                  else onGoogleSignIn();
                }}
                className="home-v4-focus h-[40px] w-full rounded-[4px] px-3 border border-[#8b7257]/85 bg-[#281f16] hover:bg-[#3a2d20] hover:border-[#f4d18b] flex items-center justify-between font-px text-[7.5px] text-[#f4d18b] cursor-pointer transition-colors disabled:opacity-50"
              >
                <span>{signedInUser ? 'Sign Out' : 'Google Sign In'}</span>
                {signedInUser ? (
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <LogIn className="w-3.5 h-3.5 shrink-0" />
                )}
              </button>

              {hasActiveMatch && (
                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    onResumeMatch();
                  }}
                  className="home-v4-focus h-[40px] w-full rounded-[4px] px-3 border border-[#c8a96e] bg-[#4a3b20] hover:bg-[#5e4b29] font-px text-[7.5px] text-[#fff4d1] flex items-center justify-center cursor-pointer transition-colors"
                >
                  Resume Match →
                </button>
              )}
            </div>

            <div className="mt-2.5 pt-2 border-t border-[#6b5640]/55 text-center text-[13px] text-[#cbb89d] tabular-nums">
              {matchSettings.castTimeSec}s Cast Time · {matchSettings.startingHp} HP
            </div>
          </div>
        )}
      </div>
      )}

      {/* ── Centered v4 Framed Stage (bg → gl → fx → ui → circular seal button) ─────── */}
      <main ref={stageContainerRef} className="home-v4-stage bg-[#14100c]">
        {/* Layer 1 (bg): Pixelated Desk Backdrop + Archway Shadow + Bottle Glass Tint */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-0 overflow-hidden bg-[#14100c]"
          style={{
            left: `${stage.left}px`,
            top: `${stage.top}px`,
            width: `${stage.rw}px`,
            height: `${stage.rh}px`,
          }}
        >
          {stage.isLandscape ? (
            !bgError.wide && (
              <img
                ref={bgImgRef}
                src={WIDE_BG}
                alt=""
                referrerPolicy="no-referrer"
                onLoad={() => setBgReady(true)}
                onError={() => {
                  setBgError((prev) => ({ ...prev, wide: true }));
                  setBgReady(true);
                }}
                className="w-full h-full block"
                style={{ imageRendering: 'pixelated' }}
              />
            )
          ) : (
            !bgError.portrait && (
              <img
                ref={bgImgRef}
                src={PORTRAIT_BG}
                alt=""
                referrerPolicy="no-referrer"
                onLoad={() => setBgReady(true)}
                onError={() => {
                  setBgError((prev) => ({ ...prev, portrait: true }));
                  setBgReady(true);
                }}
                className="w-full h-full block"
                style={{ imageRendering: 'pixelated' }}
              />
            )
          )}

          {/* Deep Archway & Side Curtain Depth Shadow (makes green fireflies pop) */}
          <div
            className="absolute inset-x-0 top-0"
            style={{
              height: stage.isLandscape ? '48%' : '44%',
              background:
                'linear-gradient(180deg, rgba(8, 10, 12, 0.46) 0%, rgba(14, 10, 14, 0.24) 55%, rgba(18, 10, 10, 0) 100%)',
            }}
          />

          {/* Cool Deep Slate-Indigo Potion Bottle Glass Contrast */}
          <div
            className="absolute"
            style={{
              left: stage.isLandscape ? '56%' : '51%',
              top: stage.isLandscape ? '18%' : '18.5%',
              width: stage.isLandscape ? '24%' : '31%',
              height: stage.isLandscape ? '30%' : '26%',
              mixBlendMode: 'color',
              background:
                'radial-gradient(ellipse 50% 48% at 50% 54%, rgba(56, 86, 168, 0.96) 0%, rgba(44, 64, 132, 0.82) 54%, rgba(36, 48, 96, 0) 100%)',
            }}
          />
          <div
            className="absolute"
            style={{
              left: stage.isLandscape ? '56%' : '51%',
              top: stage.isLandscape ? '18%' : '18.5%',
              width: stage.isLandscape ? '24%' : '31%',
              height: stage.isLandscape ? '30%' : '26%',
              mixBlendMode: 'multiply',
              background:
                'radial-gradient(ellipse 46% 44% at 50% 56%, rgba(48, 66, 128, 0.56) 0%, rgba(28, 36, 78, 0.34) 60%, rgba(20, 20, 48, 0) 100%)',
            }}
          />

          {/* Warm reddish-brown tint on the potion bottle cork */}
          <div
            className="absolute"
            style={{
              left: stage.isLandscape ? '63%' : '61%',
              top: stage.isLandscape ? '14%' : '14.5%',
              width: stage.isLandscape ? '10%' : '17%',
              height: stage.isLandscape ? '8%' : '6.5%',
              mixBlendMode: 'color',
              background:
                'radial-gradient(ellipse 52% 50% at 50% 50%, rgba(140, 48, 36, 0.85) 0%, transparent 100%)',
            }}
          />
        </div>

        {/* ── Perspective-Warped 3 Cards Locked to the Middle of the Table ──────────── */}
        <div
          className="home-table-stage absolute inset-0 z-[26] pointer-events-none"
          style={{
            perspective: `${tablePerspectivePx}px`,
            perspectiveOrigin: `50% ${vanishY}px`,
          }}
        >
          <div
            className="home-table-cards-plane pointer-events-none flex items-center justify-center"
            style={{
              position: 'absolute',
              left: '50%',
              top: `${tableCardsCenterY}px`,
              gap: `${cardGap}px`,
              transform: `translate(-50%, -50%) rotateX(${tablePlaneTiltDeg}deg)`,
            }}
          >
            {DESK_CARDS.map((card) => {
              const isFlipped = flipped[card.id];
              const isActivating = activatingCard === card.id;
              const isNudging = nudgingCard === card.id;
              const isPassive = passiveCard === card.id && !anyCardFlipped && !isBusy;
              const tilt = dragTilt[card.id];
              const baseZ = card.featured ? 22 : 0;
              const baseDeg = flipDeg[card.id];
              const rotateYDeg = baseDeg + tilt;
              const cw = card.featured ? centerCardW : sideCardW;
              const ch = card.featured ? centerCardH : sideCardH;
              const pedInsetX = Math.max(4, Math.round(cw * 0.05));
              const pedInsetY = Math.max(4, Math.round(ch * 0.032));
              const activeFlipAnim = !isPassive && !isActivating && tilt === 0 ? flipAnim[card.id] : undefined;

              return (
                <div
                  key={card.id}
                  role="button"
                  tabIndex={0}
                  aria-label={
                    isFlipped
                      ? `${card.frontTitle} — click to open`
                      : `${card.ariaLabel} — slide to flip`
                  }
                  onPointerDown={(e) => handleCardPointerDown(card.id, e)}
                  onPointerMove={(e) => handleCardPointerMove(card.id, e)}
                  onPointerUp={(e) => handleCardPointerEnd(card.id, e)}
                  onPointerCancel={() => handleCardPointerCancel(card.id)}
                  onKeyDown={(e) => handleCardKeyDown(card.id, e)}
                  className="pointer-events-auto relative home-perspective touch-none cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-[#f4d18b] focus-visible:outline-offset-6 shrink-0"
                  style={{
                    width: `${cw}px`,
                    height: `${ch}px`,
                    transform: `translateZ(${baseZ}px)`,
                    zIndex: isActivating ? 10 : isFlipped ? 5 : card.featured ? 2 : 1,
                  }}
                >
                  {/* Exact stepped pixel-art card-sized shadow resting flat on the table plane */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-[#070402]/72 blur-[2.5px]"
                    style={{
                      transform: `translateZ(${-baseZ}px)`,
                      clipPath: CARD_PIXEL_CLIP_PATH,
                    }}
                  />

                  {/* Middle Online Card: Inset 3D Rectangular Glowing Pedestal (warm champagne-gold) */}
                  {card.featured && (
                    <>
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute"
                        style={{
                          left: `${pedInsetX}px`,
                          right: `${pedInsetX}px`,
                          top: `${pedInsetY}px`,
                          bottom: `${pedInsetY}px`,
                          transformStyle: 'preserve-3d',
                        }}
                      >
                        {/* Warm honey-amber bottom cap glow sitting flush on the table at -baseZ */}
                        <div
                          className="absolute inset-0 bg-[#a87a34]/55"
                          style={{
                            transform: `translateZ(${-baseZ}px)`,
                            boxShadow: '0 0 20px rgba(244, 198, 112, 0.52)',
                          }}
                        />
                        {/* Front face (extends downward along -Z toward table from bottom edge) */}
                        <div
                          className="absolute inset-x-0 bottom-0 origin-bottom border-y border-[#e8c47a]/55"
                          style={{
                            height: `${baseZ}px`,
                            transform: 'rotateX(90deg)',
                            background:
                              'linear-gradient(180deg, #fff8e6 0%, #f5dfb0 48%, #cfa056 100%)',
                          }}
                        />
                        {/* Back face (extends downward along -Z toward table from top edge) */}
                        <div
                          className="absolute inset-x-0 top-0 origin-top border-y border-[#b88940]/55"
                          style={{
                            height: `${baseZ}px`,
                            transform: 'rotateX(-90deg)',
                            background:
                              'linear-gradient(180deg, #f8e6be 0%, #e4be76 52%, #a87a34 100%)',
                          }}
                        />
                        {/* Left face (candle-lit side) */}
                        <div
                          className="absolute inset-y-0 left-0 origin-left border-x border-[#e8c47a]/55"
                          style={{
                            width: `${baseZ}px`,
                            transform: 'rotateY(90deg)',
                            background:
                              'linear-gradient(90deg, #fff8e6 0%, #f5dfb0 48%, #cfa056 100%)',
                          }}
                        />
                        {/* Right face (shadowed side) */}
                        <div
                          className="absolute inset-y-0 right-0 origin-right border-x border-[#b88940]/60"
                          style={{
                            width: `${baseZ}px`,
                            transform: 'rotateY(-90deg)',
                            background:
                              'linear-gradient(270deg, #fff3d4 0%, #ebd094 50%, #b5863c 100%)',
                          }}
                        />
                      </div>

                      {CENTER_EMBERS.map((m, idx) => (
                        <span
                          key={idx}
                          aria-hidden="true"
                          className="pointer-events-none absolute rounded-[1px] bg-[#fff0c4] animate-home-ember-float"
                          style={
                            {
                              left: m.left,
                              bottom: m.bottom,
                              width: `${m.size}px`,
                              height: `${m.size}px`,
                              boxShadow: '0 0 8px rgba(248, 208, 122, 0.9)',
                              '--ember-dx': m.dx,
                              '--ember-dur': m.dur,
                              '--ember-delay': m.delay,
                            } as React.CSSProperties
                          }
                        />
                      ))}
                    </>
                  )}

                  {/* Thin card-edge thickness for side cards in warm espresso leather */}
                  {!card.featured && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] origin-bottom bg-[#3b2a1c]"
                      style={{ transform: 'rotateX(90deg)' }}
                    />
                  )}

                  {/* 3D Flipper Inner — flips smoothly in swipe direction; hovers up & ignites with particles on click */}
                  <div
                    key={
                      isPassive
                        ? `passive-${card.id}-${passiveCycleKey}`
                        : isActivating
                          ? `activate-${card.id}`
                          : activeFlipAnim
                            ? `flip-${card.id}-${activeFlipAnim.seq}`
                            : `static-${card.id}`
                    }
                    className={`home-card-inner relative w-full h-full ${
                      isPassive
                        ? 'animate-home-card-passive-peek'
                        : isActivating
                          ? 'animate-home-card-activate'
                          : activeFlipAnim
                            ? 'animate-home-card-flip'
                            : isNudging
                              ? 'animate-home-card-nudge'
                              : ''
                    }`}
                    onAnimationEnd={() => {
                      if (activeFlipAnim) {
                        const t = flipClearTimersRef.current[card.id];
                        if (t !== undefined) window.clearTimeout(t);
                        setFlipAnim((prev) => ({ ...prev, [card.id]: undefined }));
                      }
                    }}
                    style={
                      {
                        '--peek-dx': card.peekDx,
                        '--card-deg': `${baseDeg}deg`,
                        '--flip-from': `${activeFlipAnim?.fromDeg ?? 0}deg`,
                        '--flip-mid': `${activeFlipAnim?.midDeg ?? 108}deg`,
                        '--flip-to': `${activeFlipAnim?.toDeg ?? 180}deg`,
                        transform:
                          isPassive || isActivating || activeFlipAnim || isNudging
                            ? undefined
                            : `translate3d(0, 0, 0) rotateY(${rotateYDeg}deg)`,
                      } as React.CSSProperties
                    }
                  >
                    <div
                      className="home-card-face absolute inset-0"
                      style={{ transform: 'rotateY(0deg) translateZ(1px)' }}
                    >
                      <CardBackArtwork featured={card.featured} />
                    </div>

                    {/* Card Front (Flipped Side — Warm Beige Pixel-Art Parchment Face) */}
                    <div
                      className="home-card-face absolute inset-0"
                      style={{ transform: 'rotateY(180deg) translateZ(1px)' }}
                    >
                      <CardLabelFace
                        card={card}
                        cw={cw}
                        isActivating={isActivating}
                      />
                    </div>
                  </div>

                  {/* Burst of golden pixel-art sparks emitted from the clicked card & glowing nameplate */}
                  {isActivating &&
                    ACTIVATE_PARTICLES.map((pt, pIdx) => (
                      <span
                        key={pIdx}
                        aria-hidden="true"
                        className="pointer-events-none absolute animate-home-activate-particle"
                        style={
                          {
                            left: pt.left,
                            top: pt.top,
                            width: `${pt.size}px`,
                            height: `${pt.size}px`,
                            backgroundColor: pt.color,
                            boxShadow: '0 0 8px rgba(255, 224, 140, 0.95)',
                            imageRendering: 'pixelated',
                            transformStyle: 'preserve-3d',
                            '--px': pt.px,
                            '--py': pt.py,
                            '--p-dur': pt.dur,
                            '--p-delay': pt.delay,
                          } as React.CSSProperties
                        }
                      />
                    ))}
                </div>
              );
            })}
          </div>
        </div>

        {/* ── True Three.js 3D Concordance Book (Moody Leather + Flat Pixel Cover) ─── */}
        <ConcordanceBook3D
          hovered={bookHovered}
          opening={bookOpening}
          resetKey={bookResetKey}
          restX={bookRestX}
          restY={bookRestY}
          restScale={bookRestScale}
          onOpenComplete={handleBookOpenComplete}
          onReady={() => setBookReady(true)}
        />

        {/* Floating Default Label Matched to the Exact Projected Angle of the 3D Book */}
        <div
          className={`absolute flex flex-col items-center pointer-events-none transition-transform duration-300 ${
            bookOpening ? 'z-30' : 'z-[23]'
          }`}
          style={{
            left: `${bookScreenPxX}px`,
            top: `${bookScreenPxY}px`,
            transform: bookOpening
              ? `translate(-50%, calc(-50% - ${Math.round(bookHitH * 0.72)}px))`
              : `translate(-50%, calc(-50% - ${Math.round(bookHitH * 0.62)}px)) perspective(520px) rotateX(28deg) rotateZ(5.6deg)`,
          }}
        >
          <span
            className={`font-px text-[8px] sm:text-[9.5px] mland:text-[7px] tracking-wider uppercase whitespace-nowrap transition-all duration-300 ${
              bookOpening
                ? 'animate-home-label-ignite'
                : 'animate-home-label-bob text-[#e8d9be]/90'
            }`}
            style={{
              textShadow: bookOpening
                ? undefined
                : bookHovered
                  ? '0 2px 0 #1b140d'
                  : '0 2px 0 #140e09',
            }}
          >
            Concordance
          </span>
        </div>

        <button
          type="button"
          onClick={handleBookClick}
          onPointerEnter={() => setBookHovered(true)}
          onPointerLeave={() => setBookHovered(false)}
          onFocus={() => setBookHovered(true)}
          onBlur={() => setBookHovered(false)}
          disabled={isBusy && !bookOpening}
          aria-label="Open Concordance spellbook"
          className="absolute z-[23] cursor-pointer rounded-[6px] focus-visible:outline-2 focus-visible:outline-[#f4d18b] focus-visible:outline-offset-4 bg-transparent border-0"
          style={{
            left: `${bookScreenPxX}px`,
            top: `${bookScreenPxY}px`,
            width: `${bookHitW}px`,
            height: `${bookHitH}px`,
            transform: 'translate(-50%, -50%)',
          }}
        />

        {/* ── Layer 3 (fx): Screen-Blended Atmospheric Lighting & Fireflies ─────────── */}
        <div
          aria-hidden="true"
          className="home-v4-fx absolute z-[28] overflow-hidden"
          style={{
            left: `${stage.left}px`,
            top: `${stage.top}px`,
            width: `${stage.rw}px`,
            height: `${stage.rh}px`,
          }}
        >
          {/* Subtle warm amber light-cube bounce onto candle lower-right wax & saucer rim */}
          <div
            className="absolute animate-home-card-glow"
            style={{
              left: stage.isLandscape ? '33.5%' : '33.5%',
              top: stage.isLandscape ? '38.0%' : '45.2%',
              width: stage.isLandscape ? '10%' : '18%',
              height: stage.isLandscape ? '22%' : '14%',
              transform: 'translate(-50%, -50%)',
              background:
                'radial-gradient(ellipse 58% 62% at 62% 72%, rgba(255, 224, 152, 0.24) 0%, rgba(232, 184, 96, 0.1) 48%, transparent 78%)',
            }}
          />

          {/* Subtle warm light-cube bounce onto potion bottle lower-left glass belly */}
          <div
            className="absolute animate-home-card-glow"
            style={{
              left: stage.isLandscape ? '60.0%' : '57.5%',
              top: stage.isLandscape ? '42.0%' : '39.8%',
              width: stage.isLandscape ? '11%' : '19%',
              height: stage.isLandscape ? '18%' : '13%',
              transform: 'translate(-50%, -50%)',
              background:
                'radial-gradient(ellipse 60% 60% at 32% 68%, rgba(255, 226, 158, 0.22) 0%, rgba(226, 178, 92, 0.08) 52%, transparent 80%)',
            }}
          />

          {/* Subtle localized foreground table sheen right around the glowing middle pedestal cube */}
          <div
            className="absolute animate-home-card-glow"
            style={{
              left: '50%',
              top: stage.isLandscape ? '66.5%' : '65.2%',
              width: stage.isLandscape ? '30%' : '48%',
              height: stage.isLandscape ? '22%' : '16%',
              transform: 'translate(-50%, -50%)',
              background:
                'radial-gradient(ellipse 52% 48% at 50% 54%, rgba(255, 222, 144, 0.22) 0%, rgba(218, 168, 86, 0.08) 46%, transparent 76%)',
            }}
          />

          {/* Flickering warm amber-gold candle glint reflected on bottle belly */}
          <div
            className="absolute animate-home-candle-flicker"
            style={{
              left: stage.isLandscape ? '65.2%' : '67.4%',
              top: stage.isLandscape ? '33.8%' : '33.8%',
              width: stage.isLandscape ? '1.1%' : '2.2%',
              height: stage.isLandscape ? '1.8%' : '1.4%',
              transform: 'translate(-50%, -50%)',
              backgroundColor: '#ffcf98',
              boxShadow: '0 0 8px rgba(255, 162, 72, 0.92), 0 0 18px rgba(226, 122, 42, 0.52)',
              imageRendering: 'pixelated',
            }}
          />

          {/* Soft warm amber candlelight spill (v4 light(250, 620) shifted warm for beige desk) */}
          <div
            className="absolute animate-home-candle-flicker"
            style={{
              left: stage.isLandscape ? '30.1%' : '28.0%',
              top: stage.isLandscape ? '18.5%' : '27.8%',
              width: stage.isLandscape ? '36%' : '56%',
              height: stage.isLandscape ? '42%' : '30%',
              transform: 'translate(-50%, -44%)',
              background:
                'radial-gradient(ellipse 46% 42% at 50% 42%, rgba(255, 150, 40, 0.3) 0%, rgba(224, 118, 36, 0.12) 42%, transparent 76%)',
            }}
          />

          {/* Exact v4 3-Block Pixel Candle Flame Overlay with stepped tip-hop flicker */}
          <div
            className="absolute"
            style={{
              left: stage.isLandscape ? '30.1%' : '28.0%',
              top: stage.isLandscape ? '16.5%' : '26.8%',
              transform: 'translate(-50%, -55%)',
            }}
          >
            {/* Warm amber halo matching v4 light(253, 450, 75*fl, 85*fl, '255,150,40', .65) */}
            <div
              className="animate-home-candle-flicker rounded-full"
              style={{
                width: stage.isLandscape ? '48px' : '56px',
                height: stage.isLandscape ? '54px' : '64px',
                background:
                  'radial-gradient(ellipse at 50% 54%, rgba(255, 150, 40, 0.65) 0%, rgba(235, 112, 28, 0.28) 46%, transparent 74%)',
              }}
            />
            {/* Three layered crisp pixel blocks from glyph-home-v4.html line 298 */}
            <div
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
              style={{
                width: stage.isLandscape ? '18px' : '20px',
                height: stage.isLandscape ? '34px' : '38px',
                imageRendering: 'pixelated',
              }}
            >
              {/* Hopping upper tip block: fr(247, 432+(fl<.93?8:0), 12, 16, '#ffb52e') */}
              <div
                className="absolute animate-home-flame-tip-hop"
                style={{
                  left: '20%',
                  top: '0%',
                  width: '60%',
                  height: '42%',
                  backgroundColor: '#ffb52e',
                }}
              />
              {/* Outer main flame block: fr(243, 447, 20, 22, '#ffd76a') */}
              <div
                className="absolute"
                style={{
                  left: '0%',
                  top: '39%',
                  width: '100%',
                  height: '58%',
                  backgroundColor: '#ffd76a',
                }}
              />
              {/* Bright hot inner core block: fr(247, 455, 12, 12, '#fff0b0') */}
              <div
                className="absolute"
                style={{
                  left: '20%',
                  top: '60%',
                  width: '60%',
                  height: '32%',
                  backgroundColor: '#fff0b0',
                }}
              />
            </div>
          </div>

          {/* Animated Ambient Chartreuse-Green Fireflies */}
          {(stage.isLandscape ? WIDE_FIREFLIES : PORTRAIT_FIREFLIES).map((ff, idx) => (
            <span
              key={idx}
              className={`absolute rounded-[1px] ${
                ff.alt ? 'animate-home-firefly-alt' : 'animate-home-firefly'
              }`}
              style={
                {
                  left: ff.left,
                  top: ff.top,
                  width: `${ff.size}px`,
                  height: `${ff.size}px`,
                  marginLeft: `${-ff.size * 0.5}px`,
                  marginTop: `${-ff.size * 0.5}px`,
                  backgroundColor: '#f2ff82',
                  boxShadow:
                    '0 0 6px #b8ff3c, 0 0 14px rgba(142, 238, 48, 0.85), 0 0 28px rgba(96, 204, 38, 0.45)',
                  imageRendering: 'pixelated',
                  '--ff-dur': ff.dur,
                  '--ff-delay': ff.delay,
                } as React.CSSProperties
              }
            />
          ))}

          {/* Warm antique-gold screen glow behind the bottom circular seal */}
          <div
            className="absolute rounded-full animate-home-card-glow"
            style={{
              left: '50%',
              top: `${sealCenterY - stage.top}px`,
              width: `${sealSizePx * 2.1}px`,
              height: `${sealSizePx * 2.1}px`,
              marginLeft: `${-sealSizePx * 1.05}px`,
              marginTop: `${-sealSizePx * 1.05}px`,
              background: sealActive
                ? 'radial-gradient(circle, rgba(244, 204, 120, 0.42) 0%, rgba(212, 162, 78, 0.16) 46%, transparent 72%)'
                : 'radial-gradient(circle, rgba(244, 204, 120, 0.24) 0%, rgba(168, 128, 68, 0.1) 48%, transparent 72%)',
            }}
          />
        </div>

        {/* ── Layer 4 (ui): Non-Interactive Title Lockup, Flanking Lines & Seal Ring ── */}
        <div className="home-v4-ui absolute inset-0 z-30">
          {/* Soft ambient vignette across full stage */}
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 92% 74% at 50% 48%, rgba(20,16,12,0.02) 0%, rgba(16,12,8,0.22) 76%, rgba(10,7,4,0.52) 100%)',
            }}
          />

          {/* Title Lockup anchored cleanly in the upper dark doorway */}
          <div
            className="absolute inset-x-0 flex flex-col items-center text-center px-4"
            style={{ top: `${titleTopY}px` }}
          >
            <h1
              className="font-px text-[22px] sm:text-[32px] md:text-[38px] mland:text-[18px] leading-tight tracking-tight text-[#f6ebd8]"
              style={{
                textShadow:
                  '0 3px 0 #1f1710, 0 6px 18px rgba(10, 7, 4, 0.92), 0 0 24px rgba(244, 209, 139, 0.24)',
              }}
            >
              GLYPH MANIA
            </h1>
            <div
              aria-hidden="true"
              className="mt-1.5 mland:mt-0.5 flex items-center gap-2.5 w-full max-w-[210px] sm:max-w-[270px]"
            >
              <div className="h-px flex-1 bg-gradient-to-r from-transparent to-[#b99c74]/80" />
              <span className="w-1.5 h-1.5 rotate-45 bg-[#f4d18b]" />
              <div className="h-px flex-1 bg-gradient-to-l from-transparent to-[#b99c74]/80" />
            </div>
            <p
              className="mt-1 mland:mt-0.5 text-[13.5px] sm:text-[16.5px] mland:text-[12px] tracking-wide text-[#e5d4b7] tabular-nums"
              style={{ textShadow: '0 2px 6px rgba(10, 7, 4, 0.95)' }}
            >
              2-Player Spell Duel · {matchSettings.castTimeSec}s Cast Time · {matchSettings.startingHp} HP
            </p>
          </div>

          {/* Bottom Flanking-Line Label Slot + Warm Espresso & Brass Circular Seal Ring */}
          <div
            aria-live="polite"
            className="absolute inset-x-0 flex items-center justify-center px-5"
            style={{
              top: `${bottomLabelY}px`,
              transform: 'translateY(-50%)',
            }}
          >
            <div className="flex items-center justify-center w-full max-w-[300px] sm:max-w-[360px] gap-2.5 sm:gap-3.5">
              <div className="flex items-center flex-1 min-w-0">
                <div className="h-[2px] flex-1 bg-gradient-to-r from-[#8b7257]/20 via-[#8b7257] to-[#c8a972]" />
                <span className="w-[10px] h-[10px] rotate-45 bg-[#c9a870] flex items-center justify-center shrink-0">
                  <span className="w-[4px] h-[4px] bg-[#1b130c]" />
                </span>
              </div>

              <div
                className="relative flex items-center justify-center shrink-0 rounded-full border-[3px] overflow-hidden px-1 transition-all duration-200"
                style={{
                  width: `${sealSizePx}px`,
                  height: `${sealSizePx}px`,
                  borderColor: '#f4d18b',
                  backgroundColor: '#221810',
                  boxShadow: sealActive
                    ? '0 0 22px rgba(244, 198, 112, 0.72), inset 0 0 12px rgba(244, 209, 139, 0.28)'
                    : '0 0 14px rgba(208, 162, 86, 0.5), inset 0 0 8px rgba(10, 7, 4, 0.85)',
                }}
              >
                {/* Inner crisp ivory cream ring */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-[3px] rounded-full border-[1.5px] border-[#fff2d6]"
                />

                {activeBottomCard ? (
                  <span
                    key={
                      bottomLabelIsPassive
                        ? `bottom-passive-${passiveCycleKey}`
                        : `bottom-active-${activeBottomCard.id}-${activatingCard ? 'lit' : 'hold'}`
                    }
                    className={`relative z-10 font-px tracking-[0.02em] leading-none uppercase whitespace-nowrap ${
                      activatingCard === activeBottomCard.id
                        ? 'animate-home-bottom-label-ignite'
                        : bottomLabelIsPassive
                          ? 'animate-home-passive-label text-[#fff4d8]'
                          : 'text-[#fff4d8]'
                    }`}
                    style={{
                      fontSize: `${Math.max(
                        5,
                        Math.min(
                          9.5,
                          (sealSizePx * 0.64) / Math.max(5, activeBottomCard.hoverLabel.length),
                        ),
                      )}px`,
                      textShadow:
                        activatingCard === activeBottomCard.id
                          ? undefined
                          : '0 2px 0 #140e09, 0 0 10px rgba(244, 209, 139, 0.6)',
                    }}
                  >
                    {activeBottomCard.hoverLabel}
                  </span>
                ) : hintCard ? (
                  <span
                    key={`bottom-hint-${hintCard}`}
                    className="relative z-10 font-vt text-[14px] sm:text-[15.5px] mland:text-[12px] tracking-wider uppercase text-[#f4d18b] whitespace-nowrap animate-home-hint-fade"
                    style={{ textShadow: '0 2px 4px rgba(10, 7, 4, 0.95)' }}
                  >
                    Slide
                  </span>
                ) : (
                  <span className="relative z-10 font-px text-[12px] sm:text-[14px] text-[#fff4d8] leading-none">
                    ◈
                  </span>
                )}
              </div>

              <div className="flex items-center flex-1 min-w-0">
                <span className="w-[10px] h-[10px] rotate-45 bg-[#c9a870] flex items-center justify-center shrink-0">
                  <span className="w-[4px] h-[4px] bg-[#1b130c]" />
                </span>
                <div className="h-[2px] flex-1 bg-gradient-to-l from-[#8b7257]/20 via-[#8b7257] to-[#c8a972]" />
              </div>
            </div>
          </div>

          {/* Subtle Whisper Instruction Seated Comfortably Below Seal */}
          <div
            className="absolute inset-x-0 flex justify-center"
            style={{
              top: `${whisperHintY}px`,
              transform: 'translateY(-50%)',
            }}
          >
            <p
              aria-hidden="true"
              className="font-vt text-[14px] sm:text-[16px] mland:text-[12px] tracking-wider text-[#cbb89d]/85 whitespace-nowrap"
              style={{ textShadow: '0 2px 4px rgba(10, 7, 4, 0.96)' }}
            >
              {selectedFlippedCardId
                ? 'Tap card or seal to enter'
                : 'Slide a card to flip · Tap to enter'}
            </p>
          </div>
        </div>

        {/* ── Interactive Bottom Circular Seal Button (v4 exact portrait coords) ────── */}
        <button
          type="button"
          onClick={handleSealClick}
          disabled={isBusy}
          aria-label={
            selectedFlippedCardId
              ? `Enter ${selectedFlippedCardId} mode`
              : passiveCard
                ? `Flip ${passiveCard} card`
                : 'Select a card on the table'
          }
          className="home-v4-seal-btn absolute z-[35] pointer-events-auto"
          style={
            stage.isLandscape
              ? {
                  left: '50%',
                  top: `${sealCenterY}px`,
                  width: `${sealSizePx}px`,
                  height: `${sealSizePx}px`,
                  marginLeft: `${-sealSizePx * 0.5}px`,
                  marginTop: `${-sealSizePx * 0.5}px`,
                }
              : {
                  left: '41.3%',
                  top: '82.2%',
                  width: '17.6%',
                  aspectRatio: '1',
                }
          }
        />
      </main>
    </div>
  );
};
