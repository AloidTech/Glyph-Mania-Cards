import React, { useCallback, useEffect, useRef, useState } from 'react';
import { retroAudio } from '../engine/audio';
import { ELEMENT_VISUALS } from '../engine/sigilRegistry';
import type { ElementId } from '../engine/types';
import {
  NormalDraftCardFace,
  PhenoPreviewCard,
  type PhenoFlashData,
} from './PhenoFlashOverlay';
import { WizardSprite } from './PixelIcons';

export interface CardPlaySceneProps {
  data: PhenoFlashData | null;
  maxDurationSec?: number;
  canDismiss?: boolean;
  unlockDelaySec?: number;
  externalLockSecondsLeft?: number;
  externalLockTotalSec?: number;
  deferHideUntilCleared?: boolean;
  waitingForCasterName?: string;
  onDismiss: () => void;
  onShatterComplete?: () => void;
}

type SceneStage =
  | 'entry'
  | 'lift'
  | 'morph-hold'
  | 'slam-impact'
  | 'shattered'
  | 'zoom-in'
  | 'preview-ready';

const DEFAULT_UNLOCK_DELAY_SEC = 4;
const SWIPE_FLING_MS = 280;
const TABLETOP_SCALE = 0.91;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const LEFT_HALF_CLIP =
  'polygon(0% 0%, 52% 0%, 46% 18%, 55% 34%, 44% 52%, 56% 70%, 47% 86%, 52% 100%, 0% 100%)';
const RIGHT_HALF_CLIP =
  'polygon(52% 0%, 100% 0%, 100% 100%, 52% 100%, 47% 86%, 56% 70%, 44% 52%, 55% 34%, 46% 18%)';

const BURST_RAYS = Array.from({ length: 24 }, (_, idx) => {
  const angle = (idx / 24) * Math.PI * 2;
  const cx = 100;
  const cy = 140;
  const rx = 102;
  const ry = 142;
  const inner = idx % 2 === 0 ? 1.02 : 1.06;
  const outer = idx % 3 === 0 ? 1.36 : 1.24;
  return {
    x1: cx + Math.cos(angle) * rx * inner,
    y1: cy + Math.sin(angle) * ry * inner,
    x2: cx + Math.cos(angle) * rx * outer,
    y2: cy + Math.sin(angle) * ry * outer,
    width: idx % 2 === 0 ? 3.2 : 1.9,
  };
});

interface ElementFormationNode {
  id: number;
  leftPct: number;
  bottomPct: number;
  threshold: number;
  sizePx: number;
  variant: 0 | 1 | 2;
  flip: boolean;
  swaySec: number;
  swayDelaySec: number;
  zLayer: 0 | 1 | 2;
}

/**
 * 42 deterministic formation coordinates fanning organically from the bottom & outer borders
 * inward and upward across the full viewport until the entire background around the Card Stand
 * is densely packed with roaring flames / crashing waves / erupting rock spires / swirling cyclones.
 */
const ELEMENT_FORMATIONS: ElementFormationNode[] = [
  // Wave 1 (0.02..0.24): Bottom edge & lower corners ignite/form first
  { id: 0, leftPct: 6, bottomPct: -4, threshold: 0.02, sizePx: 148, variant: 0, flip: false, swaySec: 1.05, swayDelaySec: -0.2, zLayer: 1 },
  { id: 1, leftPct: 94, bottomPct: -4, threshold: 0.04, sizePx: 152, variant: 1, flip: true, swaySec: 1.18, swayDelaySec: -0.6, zLayer: 1 },
  { id: 2, leftPct: 22, bottomPct: -6, threshold: 0.07, sizePx: 168, variant: 2, flip: false, swaySec: 1.12, swayDelaySec: -0.4, zLayer: 2 },
  { id: 3, leftPct: 78, bottomPct: -6, threshold: 0.1, sizePx: 164, variant: 0, flip: true, swaySec: 1.24, swayDelaySec: -0.8, zLayer: 2 },
  { id: 4, leftPct: 50, bottomPct: -7, threshold: 0.13, sizePx: 184, variant: 1, flip: false, swaySec: 1.08, swayDelaySec: -0.1, zLayer: 1 },
  { id: 5, leftPct: 36, bottomPct: -4, threshold: 0.16, sizePx: 156, variant: 0, flip: true, swaySec: 1.3, swayDelaySec: -0.5, zLayer: 2 },
  { id: 6, leftPct: 64, bottomPct: -4, threshold: 0.19, sizePx: 158, variant: 2, flip: false, swaySec: 1.16, swayDelaySec: -0.9, zLayer: 2 },
  { id: 7, leftPct: 0, bottomPct: 8, threshold: 0.22, sizePx: 144, variant: 1, flip: false, swaySec: 1.02, swayDelaySec: -0.3, zLayer: 1 },
  { id: 8, leftPct: 100, bottomPct: 8, threshold: 0.24, sizePx: 146, variant: 2, flip: true, swaySec: 1.22, swayDelaySec: -0.7, zLayer: 1 },

  // Wave 2 (0.27..0.52): Lower-mid flanks & rising plumes climbing up both sides
  { id: 9, leftPct: 13, bottomPct: 14, threshold: 0.27, sizePx: 174, variant: 2, flip: false, swaySec: 1.2, swayDelaySec: -0.4, zLayer: 0 },
  { id: 10, leftPct: 87, bottomPct: 14, threshold: 0.3, sizePx: 176, variant: 0, flip: true, swaySec: 1.14, swayDelaySec: -0.85, zLayer: 0 },
  { id: 11, leftPct: 4, bottomPct: 26, threshold: 0.33, sizePx: 160, variant: 0, flip: false, swaySec: 1.08, swayDelaySec: -0.15, zLayer: 1 },
  { id: 12, leftPct: 96, bottomPct: 26, threshold: 0.36, sizePx: 162, variant: 1, flip: true, swaySec: 1.28, swayDelaySec: -0.55, zLayer: 1 },
  { id: 13, leftPct: 27, bottomPct: 18, threshold: 0.39, sizePx: 186, variant: 1, flip: true, swaySec: 1.18, swayDelaySec: -0.95, zLayer: 0 },
  { id: 14, leftPct: 73, bottomPct: 18, threshold: 0.42, sizePx: 182, variant: 2, flip: false, swaySec: 1.06, swayDelaySec: -0.35, zLayer: 0 },
  { id: 15, leftPct: 17, bottomPct: 34, threshold: 0.45, sizePx: 166, variant: 0, flip: true, swaySec: 1.26, swayDelaySec: -0.7, zLayer: 1 },
  { id: 16, leftPct: 83, bottomPct: 34, threshold: 0.48, sizePx: 168, variant: 2, flip: false, swaySec: 1.11, swayDelaySec: -0.2, zLayer: 1 },
  { id: 17, leftPct: 50, bottomPct: 16, threshold: 0.5, sizePx: 196, variant: 0, flip: false, swaySec: 1.22, swayDelaySec: -0.6, zLayer: 0 },
  { id: 18, leftPct: 2, bottomPct: 44, threshold: 0.52, sizePx: 154, variant: 2, flip: false, swaySec: 1.04, swayDelaySec: -0.45, zLayer: 2 },

  // Wave 3 (0.55..0.77): Mid-upper flanks, wide blooms & central horizon surge
  { id: 19, leftPct: 98, bottomPct: 44, threshold: 0.55, sizePx: 156, variant: 0, flip: true, swaySec: 1.19, swayDelaySec: -0.8, zLayer: 2 },
  { id: 20, leftPct: 11, bottomPct: 52, threshold: 0.57, sizePx: 178, variant: 1, flip: false, swaySec: 1.13, swayDelaySec: -0.1, zLayer: 1 },
  { id: 21, leftPct: 89, bottomPct: 52, threshold: 0.6, sizePx: 180, variant: 1, flip: true, swaySec: 1.27, swayDelaySec: -0.5, zLayer: 1 },
  { id: 22, leftPct: 28, bottomPct: 42, threshold: 0.62, sizePx: 192, variant: 2, flip: false, swaySec: 1.09, swayDelaySec: -0.9, zLayer: 0 },
  { id: 23, leftPct: 72, bottomPct: 42, threshold: 0.65, sizePx: 190, variant: 0, flip: true, swaySec: 1.21, swayDelaySec: -0.3, zLayer: 0 },
  { id: 24, leftPct: 5, bottomPct: 64, threshold: 0.67, sizePx: 164, variant: 0, flip: true, swaySec: 1.15, swayDelaySec: -0.65, zLayer: 1 },
  { id: 25, leftPct: 95, bottomPct: 64, threshold: 0.7, sizePx: 166, variant: 2, flip: false, swaySec: 1.07, swayDelaySec: -0.25, zLayer: 1 },
  { id: 26, leftPct: 20, bottomPct: 66, threshold: 0.72, sizePx: 184, variant: 1, flip: false, swaySec: 1.25, swayDelaySec: -0.75, zLayer: 0 },
  { id: 27, leftPct: 80, bottomPct: 66, threshold: 0.75, sizePx: 184, variant: 0, flip: true, swaySec: 1.12, swayDelaySec: -0.4, zLayer: 0 },
  { id: 28, leftPct: 50, bottomPct: 46, threshold: 0.77, sizePx: 210, variant: 1, flip: true, swaySec: 1.18, swayDelaySec: -0.85, zLayer: 0 },

  // Wave 4 (0.79..0.97): Upper canopy, top corners & final dense engulfing surge!
  { id: 29, leftPct: 36, bottomPct: 62, threshold: 0.79, sizePx: 194, variant: 0, flip: false, swaySec: 1.08, swayDelaySec: -0.2, zLayer: 0 },
  { id: 30, leftPct: 64, bottomPct: 62, threshold: 0.81, sizePx: 194, variant: 2, flip: true, swaySec: 1.23, swayDelaySec: -0.6, zLayer: 0 },
  { id: 31, leftPct: 8, bottomPct: 80, threshold: 0.83, sizePx: 170, variant: 2, flip: false, swaySec: 1.14, swayDelaySec: -0.35, zLayer: 1 },
  { id: 32, leftPct: 92, bottomPct: 80, threshold: 0.85, sizePx: 172, variant: 1, flip: true, swaySec: 1.26, swayDelaySec: -0.75, zLayer: 1 },
  { id: 33, leftPct: 26, bottomPct: 82, threshold: 0.87, sizePx: 186, variant: 0, flip: true, swaySec: 1.1, swayDelaySec: -0.15, zLayer: 1 },
  { id: 34, leftPct: 74, bottomPct: 82, threshold: 0.89, sizePx: 186, variant: 2, flip: false, swaySec: 1.2, swayDelaySec: -0.55, zLayer: 1 },
  { id: 35, leftPct: 42, bottomPct: 78, threshold: 0.91, sizePx: 196, variant: 1, flip: false, swaySec: 1.06, swayDelaySec: -0.9, zLayer: 0 },
  { id: 36, leftPct: 58, bottomPct: 78, threshold: 0.93, sizePx: 196, variant: 0, flip: true, swaySec: 1.17, swayDelaySec: -0.3, zLayer: 0 },
  { id: 37, leftPct: 50, bottomPct: 86, threshold: 0.94, sizePx: 190, variant: 2, flip: false, swaySec: 1.12, swayDelaySec: -0.65, zLayer: 1 },
  { id: 38, leftPct: 16, bottomPct: 92, threshold: 0.95, sizePx: 168, variant: 1, flip: true, swaySec: 1.24, swayDelaySec: -0.45, zLayer: 2 },
  { id: 39, leftPct: 84, bottomPct: 92, threshold: 0.96, sizePx: 168, variant: 0, flip: false, swaySec: 1.09, swayDelaySec: -0.8, zLayer: 2 },
  { id: 40, leftPct: 34, bottomPct: 92, threshold: 0.97, sizePx: 172, variant: 2, flip: false, swaySec: 1.16, swayDelaySec: -0.2, zLayer: 2 },
  { id: 41, leftPct: 66, bottomPct: 92, threshold: 0.98, sizePx: 172, variant: 1, flip: true, swaySec: 1.21, swayDelaySec: -0.5, zLayer: 2 },
];

const AMBIENT_MOTES = Array.from({ length: 16 }, (_, i) => ({
  leftPct: (i * 6.4 + 3) % 94,
  bottomPct: (i * 15) % 62,
  sizePx: 5 + (i % 3) * 3,
  delaySec: -((i * 0.33) % 2.0),
  durationSec: 1.45 + (i % 4) * 0.32,
  driftPx: (i % 2 === 0 ? 1 : -1) * (12 + (i % 3) * 10),
  threshold: 0.08 + (i / 16) * 0.8,
}));

/** Multi-layered stylized SVG artwork for each forming elemental cluster (3 silhouettes per element). */
const ElementFormationSvg: React.FC<{ element: ElementId; variant: 0 | 1 | 2 }> = ({
  element,
  variant,
}) => {
  if (element === 'FIRE') {
    if (variant === 0) {
      // Classic towering forked roaring flame
      return (
        <svg viewBox="0 0 120 140" className="w-full h-full block overflow-visible">
          <path
            d="M60,6 C76,26 98,42 94,76 C104,64 111,50 107,38 C119,62 114,98 96,118 C82,134 38,136 22,116 C6,96 4,62 18,40 C16,56 22,68 30,74 C24,44 44,24 60,6 Z"
            fill="#dc2626"
            stroke="#450a0a"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <path
            d="M60,26 C74,44 86,58 84,86 C92,76 96,66 94,58 C102,78 96,104 82,118 C68,128 44,128 34,114 C20,98 22,72 34,56 C34,68 39,76 44,80 C40,56 49,38 60,26 Z"
            fill="#f97316"
          />
          <path
            d="M60,52 C70,66 77,78 75,98 C72,114 48,116 43,98 C40,82 49,66 60,52 Z"
            fill="#facc15"
          />
          <path
            d="M60,76 C66,86 68,96 65,106 C62,112 55,112 53,105 C50,96 54,86 60,76 Z"
            fill="#fef9c3"
          />
          <circle cx="32" cy="24" r="3.5" fill="#fde047" />
          <circle cx="90" cy="20" r="2.8" fill="#fb923c" />
        </svg>
      );
    }
    if (variant === 1) {
      // Swept leaning wildfire blaze with twin tongues
      return (
        <svg viewBox="0 0 120 140" className="w-full h-full block overflow-visible">
          <path
            d="M44,10 C64,22 76,46 72,72 C84,54 94,34 94,18 C110,44 114,82 98,110 C82,134 34,136 18,112 C4,90 10,52 28,32 C26,48 30,58 36,64 C32,42 36,24 44,10 Z"
            fill="#b91c1c"
            stroke="#450a0a"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <path
            d="M48,30 C64,44 70,64 68,84 C78,70 86,54 88,42 C98,66 96,96 82,114 C68,128 38,126 28,108 C18,88 26,60 40,46 C40,56 42,64 46,70 C42,54 44,40 48,30 Z"
            fill="#fb923c"
          />
          <path
            d="M56,56 C68,68 76,82 74,100 C70,116 44,118 39,102 C35,86 44,68 56,56 Z"
            fill="#fde047"
          />
          <path
            d="M58,80 C64,88 66,98 63,108 C59,113 52,112 50,105 C48,96 52,88 58,80 Z"
            fill="#ffffff"
          />
          <circle cx="72" cy="14" r="3" fill="#fef08a" />
        </svg>
      );
    }
    // Wide roaring campfire cluster with triple licks
    return (
      <svg viewBox="0 0 120 140" className="w-full h-full block overflow-visible">
        <path
          d="M28,28 C40,42 44,58 42,74 C48,48 56,22 64,8 C74,28 80,52 78,74 C86,58 94,42 98,26 C112,54 114,94 96,118 C78,136 42,136 22,118 C6,96 8,56 28,28 Z"
          fill="#dc2626"
          stroke="#450a0a"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path
          d="M36,48 C44,58 48,70 48,82 C54,60 60,40 64,28 C72,46 76,66 76,84 C82,70 88,58 92,48 C100,72 98,100 84,116 C68,128 48,128 34,114 C20,98 22,70 36,48 Z"
          fill="#f97316"
        />
        <path
          d="M62,56 C72,70 80,84 78,102 C74,118 46,118 42,102 C40,84 50,70 62,56 Z"
          fill="#facc15"
        />
        <path
          d="M61,80 C66,88 69,98 66,108 C62,114 55,114 53,106 C51,98 55,88 61,80 Z"
          fill="#fef9c3"
        />
      </svg>
    );
  }

  if (element === 'WATER') {
    if (variant === 0) {
      // Curling Hokusai-style ocean wave crest
      return (
        <svg viewBox="0 0 130 130" className="w-full h-full block overflow-visible">
          <path
            d="M8,118 C12,68 38,24 82,22 C108,20 120,38 114,58 C109,72 92,76 82,66 C74,58 80,46 90,46 C80,38 62,46 58,66 C54,84 72,96 98,94 C112,92 120,104 122,118 Z"
            fill="#0284c7"
            stroke="#082f49"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <path
            d="M22,114 C28,74 48,38 82,34 C96,32 106,40 104,50 C96,42 74,40 62,56 C50,72 56,96 86,102 C100,104 110,110 112,116 Z"
            fill="#38bdf8"
          />
          <path
            d="M72,22 C88,16 106,20 116,34 C122,42 122,56 112,64 C116,50 110,36 96,32 C84,28 74,30 66,34 Z"
            fill="#e0f2fe"
          />
          <circle cx="118" cy="24" r="5" fill="#f0f9ff" />
          <circle cx="104" cy="14" r="3.5" fill="#bae6fd" />
          <circle cx="52" cy="24" r="4" fill="#e0f2fe" />
        </svg>
      );
    }
    if (variant === 1) {
      // Surging geyser splash plume
      return (
        <svg viewBox="0 0 130 130" className="w-full h-full block overflow-visible">
          <path
            d="M24,120 C20,88 12,68 24,46 C32,58 38,66 44,72 C42,42 52,18 66,10 C80,22 88,46 84,72 C92,62 98,52 106,42 C116,66 112,94 102,120 Z"
            fill="#0369a1"
            stroke="#082f49"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <path
            d="M36,118 C34,92 32,74 42,60 C46,70 50,76 54,80 C54,54 60,34 66,24 C74,38 78,56 76,80 C82,72 86,64 92,58 C98,78 96,98 90,118 Z"
            fill="#0ea5e9"
          />
          <path
            d="M54,116 C52,92 56,64 66,44 C74,64 78,92 76,116 Z"
            fill="#7dd3fc"
          />
          <circle cx="66" cy="14" r="5" fill="#ffffff" />
          <circle cx="34" cy="34" r="4.2" fill="#e0f2fe" />
          <circle cx="98" cy="30" r="4" fill="#e0f2fe" />
        </svg>
      );
    }
    // Rolling double-crest tide swell
    return (
      <svg viewBox="0 0 130 130" className="w-full h-full block overflow-visible">
        <path
          d="M6,120 C8,76 26,46 52,44 C70,42 78,58 70,70 C80,50 96,38 112,48 C124,56 126,90 124,120 Z"
          fill="#0284c7"
          stroke="#082f49"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path
          d="M18,118 C22,82 36,58 54,56 C64,56 68,66 64,76 C76,62 94,54 108,64 C116,72 116,96 114,118 Z"
          fill="#38bdf8"
        />
        <path
          d="M28,50 C42,40 60,40 70,52 C60,48 44,48 34,58 Z"
          fill="#f0f9ff"
        />
        <path
          d="M84,48 C96,38 112,40 120,52 C110,48 98,48 90,56 Z"
          fill="#f0f9ff"
        />
        <circle cx="76" cy="34" r="4" fill="#e0f2fe" />
      </svg>
    );
  }

  if (element === 'EARTH') {
    if (variant === 0) {
      // Jagged faceted basalt spire cluster
      return (
        <svg viewBox="0 0 130 140" className="w-full h-full block overflow-visible">
          <polygon
            points="14,132 30,52 50,74 68,12 92,66 108,46 122,132"
            fill="#78350f"
            stroke="#291203"
            strokeWidth="3.2"
            strokeLinejoin="miter"
          />
          <polygon points="68,12 92,66 78,132 58,132" fill="#b45309" />
          <polygon points="68,12 50,74 58,132 68,86" fill="#d97706" />
          <polygon points="30,52 50,74 44,132 22,132" fill="#92400e" />
          <polygon points="108,46 122,132 96,132 92,66" fill="#d97706" />
          <polygon points="68,12 74,48 64,62 60,42" fill="#fbbf24" />
          <polygon points="18,38 26,34 24,44" fill="#f59e0b" stroke="#291203" strokeWidth="1.5" />
          <polygon points="106,26 114,32 104,36" fill="#fde68a" stroke="#291203" strokeWidth="1.5" />
        </svg>
      );
    }
    if (variant === 1) {
      // Heavy tilted monolith pillar with amber mineral vein
      return (
        <svg viewBox="0 0 130 140" className="w-full h-full block overflow-visible">
          <polygon
            points="16,132 28,36 62,14 96,42 114,132"
            fill="#5c2a0c"
            stroke="#291203"
            strokeWidth="3.2"
            strokeLinejoin="miter"
          />
          <polygon points="62,14 96,42 106,132 66,132" fill="#92400e" />
          <polygon points="28,36 62,14 66,132 26,132" fill="#b45309" />
          <polygon points="62,14 78,46 66,76 54,48" fill="#f59e0b" />
          <polyline
            points="64,28 54,58 72,82 60,114"
            fill="none"
            stroke="#fde68a"
            strokeWidth="3.5"
            strokeLinejoin="miter"
          />
          <polygon points="94,18 104,24 96,30" fill="#d97706" stroke="#291203" strokeWidth="1.5" />
        </svg>
      );
    }
    // Wide craggy boulder ridge
    return (
      <svg viewBox="0 0 130 140" className="w-full h-full block overflow-visible">
        <polygon
          points="6,132 20,66 44,44 68,62 88,30 114,62 126,132"
          fill="#78350f"
          stroke="#291203"
          strokeWidth="3.2"
          strokeLinejoin="miter"
        />
        <polygon points="44,44 68,62 64,132 24,132" fill="#b45309" />
        <polygon points="88,30 114,62 118,132 72,132" fill="#d97706" />
        <polygon points="88,30 96,64 78,80 74,56" fill="#fbbf24" />
        <polygon points="44,44 54,68 38,84 32,62" fill="#f59e0b" />
      </svg>
    );
  }

  // AIR: Spiraling gale cyclones & sweeping wind ribbons
  if (variant === 0) {
    return (
      <svg viewBox="0 0 140 130" className="w-full h-full block overflow-visible">
        <path
          d="M12,96 C38,108 82,102 104,76 C122,56 116,26 94,20 C74,14 58,30 62,48 C66,62 82,66 90,56 C96,48 92,38 84,38"
          fill="none"
          stroke="#0f766e"
          strokeWidth="12"
          strokeLinecap="round"
        />
        <path
          d="M12,96 C38,108 82,102 104,76 C122,56 116,26 94,20 C74,14 58,30 62,48 C66,62 82,66 90,56 C96,48 92,38 84,38"
          fill="none"
          stroke="#2dd4bf"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <path
          d="M22,74 C44,82 72,74 86,58"
          fill="none"
          stroke="#ecfeff"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <path
          d="M28,112 C56,118 92,110 118,86"
          fill="none"
          stroke="#99f6e4"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
        <circle cx="118" cy="36" r="4" fill="#ecfeff" />
        <circle cx="34" cy="46" r="3.5" fill="#99f6e4" />
      </svg>
    );
  }
  if (variant === 1) {
    return (
      <svg viewBox="0 0 140 130" className="w-full h-full block overflow-visible">
        <path
          d="M18,104 C48,88 52,50 80,32 C100,20 124,30 124,52 C124,72 102,82 88,70 C78,62 82,48 94,48"
          fill="none"
          stroke="#115e59"
          strokeWidth="11"
          strokeLinecap="round"
        />
        <path
          d="M18,104 C48,88 52,50 80,32 C100,20 124,30 124,52 C124,72 102,82 88,70 C78,62 82,48 94,48"
          fill="none"
          stroke="#5eead4"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <path
          d="M12,62 C36,56 48,32 72,18 C88,10 108,12 118,22"
          fill="none"
          stroke="#f0fdfa"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <circle cx="24" cy="36" r="3.5" fill="#ecfeff" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 140 130" className="w-full h-full block overflow-visible">
      <path
        d="M24,116 C56,118 96,104 114,78 M14,88 C48,92 86,78 106,52 C116,38 108,20 92,20 C76,20 68,36 78,46 M18,58 C42,58 64,44 76,26"
        fill="none"
        stroke="#0f766e"
        strokeWidth="10"
        strokeLinecap="round"
      />
      <path
        d="M24,116 C56,118 96,104 114,78 M14,88 C48,92 86,78 106,52 C116,38 108,20 92,20 C76,20 68,36 78,46 M18,58 C42,58 64,44 76,26"
        fill="none"
        stroke="#2dd4bf"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <path
        d="M36,102 C64,102 92,88 108,68"
        fill="none"
        stroke="#f0fdfa"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
    </svg>
  );
};

/**
 * Organic elemental background formation timer:
 * Actual stylized flames / waves / rock spires / wind cyclones progressively pop up and multiply
 * across the background as the lock timer counts down (0 -> 1 = completely filled & roaring!),
 * rendered behind the opaque Card Stand so the stand itself stays clean and untouched.
 */
const ElementalBackdropEngulf: React.FC<{
  element: ElementId;
  fillRatio: number; // 0..1
  isUnlocked: boolean;
  isStatic: boolean;
  visible: boolean;
}> = ({ element, fillRatio, isUnlocked, isStatic, visible }) => {
  if (!visible || fillRatio <= 0.005) return null;

  const effectiveRatio = isUnlocked ? 1 : fillRatio;
  const ambientTint =
    element === 'FIRE'
      ? isStatic
        ? 'radial-gradient(circle at 50% 80%, rgba(251, 146, 60, 0.34), rgba(239, 68, 68, 0.24) 65%, rgba(254, 215, 170, 0.16) 100%)'
        : 'radial-gradient(circle at 50% 82%, rgba(249, 115, 22, 0.42), rgba(153, 27, 27, 0.36) 62%, rgba(69, 10, 10, 0.42) 100%)'
      : element === 'WATER'
        ? isStatic
          ? 'radial-gradient(circle at 50% 80%, rgba(56, 189, 248, 0.32), rgba(14, 165, 233, 0.24) 65%, rgba(224, 242, 254, 0.18) 100%)'
          : 'radial-gradient(circle at 50% 82%, rgba(14, 165, 233, 0.4), rgba(3, 105, 161, 0.38) 62%, rgba(8, 47, 73, 0.44) 100%)'
        : element === 'EARTH'
          ? isStatic
            ? 'radial-gradient(circle at 50% 80%, rgba(217, 119, 6, 0.28), rgba(146, 64, 14, 0.22) 65%, rgba(254, 243, 199, 0.16) 100%)'
            : 'radial-gradient(circle at 50% 82%, rgba(180, 83, 9, 0.38), rgba(92, 42, 12, 0.4) 62%, rgba(41, 18, 3, 0.46) 100%)'
          : isStatic
            ? 'radial-gradient(circle at 50% 80%, rgba(45, 212, 191, 0.28), rgba(20, 184, 166, 0.22) 65%, rgba(204, 251, 241, 0.18) 100%)'
            : 'radial-gradient(circle at 50% 82%, rgba(20, 184, 166, 0.38), rgba(15, 118, 110, 0.36) 62%, rgba(19, 78, 74, 0.42) 100%)';

  const popClass =
    element === 'EARTH'
      ? 'animate-elem-rock-erupt'
      : element === 'AIR'
        ? 'animate-elem-wind-unfurl'
        : 'animate-elem-form-pop';

  const idleClass =
    element === 'FIRE'
      ? 'animate-elem-flame-flicker'
      : element === 'WATER'
        ? 'animate-elem-wave-swell'
        : element === 'EARTH'
          ? 'animate-elem-rock-settle'
          : 'animate-elem-wind-swirl';

  const moteColors: [string, string] =
    element === 'FIRE'
      ? ['#fef08a', '#fb923c']
      : element === 'WATER'
        ? ['#e0f2fe', '#7dd3fc']
        : element === 'EARTH'
          ? ['#fde68a', '#d97706']
          : ['#ecfeff', '#5eead4'];

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 z-0 overflow-hidden ${
        isUnlocked ? 'animate-elem-ready-pulse' : ''
      }`}
    >
      {/* Subtle atmospheric glow deepening behind the forming elements */}
      <div
        className="absolute inset-0 transition-opacity duration-300 ease-out"
        style={{
          background: ambientTint,
          opacity: clamp(effectiveRatio * 0.95, 0, 0.95),
        }}
      />

      {/* Individual actual flames / waves / rock spires / cyclones popping up & packing the BG */}
      {ELEMENT_FORMATIONS.map((node) => {
        if (effectiveRatio < node.threshold) return null;
        return (
          <div
            key={node.id}
            className="absolute"
            style={{
              left: `${node.leftPct}%`,
              bottom: `${node.bottomPct}%`,
              width: `${node.sizePx}px`,
              height: `${Math.round(node.sizePx * 1.12)}px`,
              zIndex: node.zLayer,
              transform: `translateX(-50%) ${node.flip ? 'scaleX(-1)' : ''}`,
            }}
          >
            <div className={`w-full h-full ${popClass}`}>
              <div
                className={`w-full h-full ${idleClass}`}
                style={{
                  animationDuration: `${node.swaySec}s`,
                  animationDelay: `${node.swayDelaySec}s`,
                  filter:
                    element === 'FIRE'
                      ? 'drop-shadow(0 0 12px rgba(249, 115, 22, 0.55))'
                      : element === 'WATER'
                        ? 'drop-shadow(0 0 10px rgba(56, 189, 248, 0.45))'
                        : element === 'AIR'
                          ? 'drop-shadow(0 0 10px rgba(45, 212, 191, 0.45))'
                          : 'drop-shadow(0 4px 6px rgba(0, 0, 0, 0.45))',
                }}
              >
                <ElementFormationSvg element={element} variant={node.variant} />
              </div>
            </div>
          </div>
        );
      })}

      {/* Rising embers / spray droplets / gravel chips / wind motes */}
      {AMBIENT_MOTES.map((m, idx) => {
        if (effectiveRatio < m.threshold) return null;
        return (
          <div
            key={idx}
            className="animate-elem-particle-rise absolute border border-black/20"
            style={
              {
                left: `${m.leftPct}%`,
                bottom: `${m.bottomPct}%`,
                width: `${m.sizePx}px`,
                height: `${m.sizePx}px`,
                zIndex: 4,
                backgroundColor: idx % 2 === 0 ? moteColors[0] : moteColors[1],
                borderRadius: element === 'WATER' ? '9999px' : '0px',
                transform: element === 'EARTH' ? 'rotate(45deg)' : undefined,
                animationDelay: `${m.delaySec}s`,
                animationDuration: `${m.durationSec}s`,
                '--drift-x': `${m.driftPx}px`,
              } as React.CSSProperties
            }
          />
        );
      })}
    </div>
  );
};

export const CardPlayScene: React.FC<CardPlaySceneProps> = ({
  data,
  maxDurationSec,
  canDismiss = true,
  unlockDelaySec,
  externalLockSecondsLeft,
  externalLockTotalSec,
  deferHideUntilCleared = false,
  waitingForCasterName,
  onDismiss,
  onShatterComplete,
}) => {
  const useExternalLock = externalLockSecondsLeft !== undefined;
  const lockTotalSec = useExternalLock
    ? Math.max(1, externalLockTotalSec ?? DEFAULT_UNLOCK_DELAY_SEC)
    : Math.max(0, unlockDelaySec ?? maxDurationSec ?? DEFAULT_UNLOCK_DELAY_SEC);

  const [stage, setStage] = useState<SceneStage>('entry');
  const [impactShakeKey, setImpactShakeKey] = useState(0);
  const [showImpactBurst, setShowImpactBurst] = useState(false);
  const [morphStarted, setMorphStarted] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [launchVec, setLaunchVec] = useState<{ x: number; y: number; ux: number; uy: number }>({
    x: 0,
    y: -600,
    ux: 0,
    uy: -1,
  });
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [localRemainingMs, setLocalRemainingMs] = useState(lockTotalSec * 1000);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>(() => {
    if (typeof window === 'undefined') return { w: 960, h: 720 };
    const vv = window.visualViewport;
    return {
      w: Math.round(vv && vv.width > 0 ? Math.min(window.innerWidth, vv.width) : window.innerWidth),
      h: Math.round(vv && vv.height > 0 ? Math.min(window.innerHeight, vv.height) : window.innerHeight),
    };
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncViewport = () => {
      const vv = window.visualViewport;
      setViewportSize({
        w: Math.round(vv && vv.width > 0 ? Math.min(window.innerWidth, vv.width) : window.innerWidth),
        h: Math.round(vv && vv.height > 0 ? Math.min(window.innerHeight, vv.height) : window.innerHeight),
      });
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    window.visualViewport?.addEventListener('resize', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.visualViewport?.removeEventListener('resize', syncViewport);
    };
  }, []);

  const dismissedRef = useRef(false);
  const leaveTimerRef = useRef<number | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const onShatterCompleteRef = useRef(onShatterComplete);
  onShatterCompleteRef.current = onShatterComplete;

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startT: number;
    lockedAtStart: boolean;
  } | null>(null);

  const triggerSwipeDismiss = useCallback(
    (ux: number, uy: number) => {
      if (dismissedRef.current) return;
      dismissedRef.current = true;
      retroAudio.playCardShuffle();
      const mag = Math.hypot(ux, uy) || 1;
      const nx = ux / mag;
      const ny = uy / mag;
      const throwDist = Math.max(520, Math.hypot(viewportSize.w, viewportSize.h) * 0.65);
      setLaunchVec({ x: nx * throwDist, y: ny * throwDist, ux: nx, uy: ny });
      setIsDragging(false);
      setDragOffset({ x: 0, y: 0 });
      setLeaving(true);

      if (deferHideUntilCleared) {
        onDismissRef.current();
        return;
      }
      if (leaveTimerRef.current !== null) {
        window.clearTimeout(leaveTimerRef.current);
      }
      leaveTimerRef.current = window.setTimeout(() => {
        leaveTimerRef.current = null;
        onDismissRef.current();
      }, SWIPE_FLING_MS);
    },
    [deferHideUntilCleared, viewportSize.w, viewportSize.h],
  );

  useEffect(() => {
    return () => {
      if (leaveTimerRef.current !== null) {
        window.clearTimeout(leaveTimerRef.current);
        leaveTimerRef.current = null;
      }
    };
  }, []);

  // Timeline: entry (Normal card) -> lift (Normal card charges) -> slam-impact (Morph wipe -> Preview card + slam!) -> zoom-in -> preview-ready (Elemental background engulfs!)
  useEffect(() => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    dragRef.current = null;
    setIsDragging(false);
    setDragOffset({ x: 0, y: 0 });

    if (!data) {
      dismissedRef.current = false;
      setLeaving(false);
      setShowImpactBurst(false);
      setMorphStarted(false);
      setStage('entry');
      return;
    }

    dismissedRef.current = false;
    setLeaving(false);
    setShowImpactBurst(false);
    setMorphStarted(Boolean(data.skipToPreview || data.originFace === 'sealed-back'));
    setLocalRemainingMs(lockTotalSec * 1000);

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if ((prefersReducedMotion || data.skipToPreview) && !data.shattered) {
      setMorphStarted(true);
      setStage('preview-ready');
      return;
    }

    const timers: number[] = [];
    let raf1 = 0;
    let raf2 = 0;
    const schedule = (fn: () => void, ms: number) => {
      timers.push(window.setTimeout(fn, ms));
    };

    if (prefersReducedMotion && data.shattered) {
      retroAudio.playShatter();
      setMorphStarted(true);
      setStage('shattered');
      schedule(() => onShatterCompleteRef.current?.(), 1900);
      return () => timers.forEach((t) => window.clearTimeout(t));
    }

    // Frame 0: Normal Draft Card enters at steep hand angle
    setStage('entry');
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        retroAudio.playCardShuffle();
        setStage('lift');
      });
    });

    // While the card is rising aloft, cleanly slide-transition from Normal Card -> Preview Card (from opposite side, no light bar!)
    schedule(() => {
      setMorphStarted(true);
    }, 520);

    // Pause briefly at the elevated apex so the transformed Preview Card has room to breathe before slamming down
    schedule(() => {
      setStage('morph-hold');
    }, 1020);

    // Slam the already-transformed Preview Card powerfully onto the Card Stand
    schedule(() => {
      setStage('slam-impact');
    }, 1520);

    schedule(() => {
      retroAudio.playCardSlam();
      setImpactShakeKey((k) => k + 1);
      setShowImpactBurst(true);
    }, 1900);

    if (data.shattered) {
      schedule(() => {
        retroAudio.playShatter();
        setImpactShakeKey((k) => k + 1);
        setStage('shattered');
      }, 2100);
      schedule(() => {
        onShatterCompleteRef.current?.();
      }, 4150);
    } else {
      schedule(() => {
        setShowImpactBurst(false);
        setStage('zoom-in');
      }, 2520);
      schedule(() => {
        setStage('preview-ready');
      }, 3360);
    }

    return () => {
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [data?.id, lockTotalSec]);

  // Local / offline lock countdown starts once zoomed in ('preview-ready')
  useEffect(() => {
    if (!data || data.shattered || stage !== 'preview-ready' || useExternalLock) return;
    const totalMs = lockTotalSec * 1000;
    if (totalMs <= 0) {
      setLocalRemainingMs(0);
      return;
    }
    const startMs = performance.now();
    setLocalRemainingMs(totalMs);

    const intervalId = window.setInterval(() => {
      const elapsed = performance.now() - startMs;
      const rem = Math.max(0, totalMs - elapsed);
      setLocalRemainingMs(rem);
      if (rem <= 0) {
        window.clearInterval(intervalId);
      }
    }, 40);

    return () => window.clearInterval(intervalId);
  }, [data?.id, data?.shattered, stage, useExternalLock, lockTotalSec]);

  // Online mode: smoothly interpolate lock countdown between server 1s ticks
  useEffect(() => {
    if (!data || data.shattered || !useExternalLock) return;
    const clampedSec = Math.max(0, Math.min(lockTotalSec, Math.ceil(externalLockSecondsLeft ?? 0)));
    setLocalRemainingMs(clampedSec * 1000);

    if (clampedSec > 0 && stage === 'preview-ready') {
      const tickStart = performance.now();
      const baseMs = clampedSec * 1000;
      const intervalId = window.setInterval(() => {
        const delta = Math.min(950, performance.now() - tickStart);
        setLocalRemainingMs(Math.max(0, baseMs - delta));
      }, 40);
      return () => window.clearInterval(intervalId);
    }
  }, [data?.id, data?.shattered, useExternalLock, externalLockSecondsLeft, lockTotalSec, stage]);

  if (!data) return null;

  const vis = ELEMENT_VISUALS[data.element];
  const isStatic = data.isWall || data.mode === 'STATIONARY';
  const accentColor = data.isCounter ? '#f59e0b' : vis.primaryColor;
  const isCrimsonCaster = (data.casterSeat ?? 0) === 0;
  const isSealedBack = data.originFace === 'sealed-back';
  const showTableStatusTrack = stage === 'preview-ready' && !data.shattered;
  const showBackFaceFlip = isSealedBack && stage === 'entry';

  // Show Normal Drafting Card during lift & side-slide transition (finishes sliding away during morph-hold before slam!)
  const showNormalDraftOverlay =
    !isSealedBack &&
    !data.skipToPreview &&
    stage !== 'shattered' &&
    (stage === 'entry' || stage === 'lift' || stage === 'morph-hold');
  const isSideSlideMorphing = !isSealedBack && !data.skipToPreview && morphStarted;

  const displaySecondsLeft = useExternalLock
    ? Math.max(0, Math.ceil(externalLockSecondsLeft ?? 0))
    : Math.max(0, Math.ceil(localRemainingMs / 1000));

  const isUnlocked = stage === 'preview-ready' && !data.shattered && displaySecondsLeft <= 0;
  const canSwipeNow = isUnlocked && canDismiss && !leaving;
  const showSwipeCues = canSwipeNow && !isDragging;

  const timeProgressPct = clamp(
    (localRemainingMs / Math.max(1000, lockTotalSec * 1000)) * 100,
    0,
    100,
  );
  // Engulf ratio rises from 0 -> 1 as the lock ticks down so the elemental flow fills the whole background!
  const lockEngulfRatio = data.shattered
    ? 0
    : stage === 'preview-ready'
      ? isUnlocked
        ? 1
        : clamp(1 - timeProgressPct / 100, 0, 1)
      : stage === 'zoom-in'
        ? 0.04
        : 0;

  // Free 360-degree pointer swipe handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stage !== 'preview-ready' || data.shattered || leaving || !canDismiss) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture failure on synthetic pointers
    }
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startT: performance.now(),
      lockedAtStart: !isUnlocked,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const rawDx = e.clientX - st.startX;
    const rawDy = e.clientY - st.startY;
    if (!isUnlocked) {
      const dist = Math.hypot(rawDx, rawDy);
      const damped = dist > 0 ? Math.min(14, dist * 0.14) / dist : 0;
      setDragOffset({ x: rawDx * damped, y: rawDy * damped });
      return;
    }
    setDragOffset({ x: rawDx, y: rawDy });
  };

  const finishPointerDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    dragRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release failure
    }

    if (cancelled || !isUnlocked || !canDismiss || leaving) {
      setIsDragging(false);
      setDragOffset({ x: 0, y: 0 });
      return;
    }

    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    const dist = Math.hypot(dx, dy);
    const dtMs = Math.max(16, performance.now() - st.startT);
    const velocity = dist / dtMs;

    if (dist >= 70 || (velocity >= 0.42 && dist >= 28)) {
      triggerSwipeDismiss(dx, dy);
      return;
    }

    setIsDragging(false);
    setDragOffset({ x: 0, y: 0 });
  };

  // Auto-fit the tabletop card stand + card cleanly to the live screen height
  const sceneFitScale = clamp(
    Math.min((viewportSize.h - 24) / 648, (viewportSize.w - 16) / 416),
    0.42,
    1,
  );
  const effectiveTabletopScale = TABLETOP_SCALE * sceneFitScale;

  // Dramatic 3D camera turn: steep side angle -> lift -> slam -> zoomed tabletop read
  let cameraTransform = `rotateX(62deg) rotateY(-32deg) rotateZ(16deg) translate3d(-22px, 42px, -70px) scale(${(
    0.76 * sceneFitScale
  ).toFixed(3)})`;
  let cameraTransition = 'transform 880ms cubic-bezier(0.22, 1, 0.36, 1)';

  if (stage === 'entry') {
    cameraTransition = 'none';
  } else if (stage === 'lift') {
    cameraTransform = `rotateX(52deg) rotateY(-24deg) rotateZ(12deg) translate3d(-12px, 26px, -42px) scale(${(
      0.81 * sceneFitScale
    ).toFixed(3)})`;
    cameraTransition = 'transform 960ms cubic-bezier(0.22, 1, 0.36, 1)';
  } else if (stage === 'morph-hold') {
    cameraTransform = `rotateX(46deg) rotateY(-18deg) rotateZ(9deg) translate3d(-8px, 20px, -30px) scale(${(
      0.84 * sceneFitScale
    ).toFixed(3)})`;
    cameraTransition = 'transform 520ms cubic-bezier(0.22, 1, 0.36, 1)';
  } else if (stage === 'slam-impact') {
    cameraTransform = `rotateX(36deg) rotateY(-11deg) rotateZ(5.5deg) translate3d(-5px, 14px, -18px) scale(${(
      0.85 * sceneFitScale
    ).toFixed(3)})`;
    cameraTransition = 'transform 440ms cubic-bezier(0.22, 1, 0.36, 1)';
  } else if (stage === 'shattered' || stage === 'zoom-in' || stage === 'preview-ready') {
    cameraTransform = `rotateX(19deg) rotateY(-2.5deg) rotateZ(1deg) translate3d(0, 4px, 0px) scale(${effectiveTabletopScale.toFixed(
      3,
    )})`;
    cameraTransition =
      stage === 'shattered'
        ? 'transform 760ms cubic-bezier(0.16, 1, 0.3, 1)'
        : stage === 'preview-ready'
          ? 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)'
          : 'transform 860ms cubic-bezier(0.22, 1, 0.36, 1)';
  }

  // Physical card lift -> elevated morph-hold -> slam -> settle -> free 360° swipe drag
  let cardTransform = `translate3d(-32px, 48px, 190px) rotateX(-24deg) rotateY(${
    showBackFaceFlip ? 198 : 18
  }deg) rotateZ(-10deg) scale(1.04)`;
  let cardTransition = 'none';

  const dragDist = Math.hypot(dragOffset.x, dragOffset.y);

  if (stage === 'lift') {
    cardTransform =
      'translate3d(-14px, -90px, 178px) rotateX(-16deg) rotateY(10deg) rotateZ(-6deg) scale(1.05)';
    cardTransition = 'transform 940ms cubic-bezier(0.22, 1, 0.36, 1)';
  } else if (stage === 'morph-hold') {
    cardTransform =
      'translate3d(-6px, -98px, 186px) rotateX(-11deg) rotateY(5deg) rotateZ(-3.5deg) scale(1.07)';
    cardTransition = 'transform 500ms cubic-bezier(0.22, 1, 0.36, 1)';
  } else if (stage === 'slam-impact' || stage === 'shattered') {
    cardTransform =
      'translate3d(0, -10px, 6px) rotateX(0deg) rotateY(0deg) rotateZ(-2.2deg) scale(0.96)';
    cardTransition = 'transform 380ms cubic-bezier(0.32, 0, 0.67, 0)';
  } else if (stage === 'zoom-in') {
    cardTransform =
      'translate3d(0, -10px, 6px) rotateX(0deg) rotateY(0deg) rotateZ(-0.8deg) scale(1)';
    cardTransition = 'transform 860ms cubic-bezier(0.22, 1, 0.36, 1)';
  } else if (stage === 'preview-ready') {
    if (leaving) {
      const flingRotX = clamp(-launchVec.uy * 28, -32, 32);
      const flingRotY = clamp(launchVec.ux * 28, -32, 32);
      const flingRotZ = clamp(launchVec.ux * 22, -24, 24);
      cardTransform = `translate3d(${launchVec.x.toFixed(1)}px, ${launchVec.y.toFixed(
        1,
      )}px, 145px) rotateX(${flingRotX.toFixed(1)}deg) rotateY(${flingRotY.toFixed(
        1,
      )}deg) rotateZ(${flingRotZ.toFixed(1)}deg) scale(0.84)`;
      cardTransition = `transform ${SWIPE_FLING_MS}ms cubic-bezier(0.16, 1, 0.3, 1)`;
    } else if (isDragging) {
      const liftZ = 7 + clamp(dragDist * 0.24, 0, 34);
      const tiltX = clamp(-dragOffset.y * 0.075, -22, 22);
      const tiltY = clamp(dragOffset.x * 0.085, -24, 24);
      const tiltZ = -0.8 + clamp(dragOffset.x * 0.045, -16, 16);
      const dragScale = clamp(1 - dragDist * 0.00035, 0.92, 1.02);
      cardTransform = `translate3d(${dragOffset.x.toFixed(1)}px, ${(-10 + dragOffset.y).toFixed(
        1,
      )}px, ${liftZ.toFixed(1)}px) rotateX(${tiltX.toFixed(1)}deg) rotateY(${tiltY.toFixed(
        1,
      )}deg) rotateZ(${tiltZ.toFixed(1)}deg) scale(${dragScale.toFixed(3)})`;
      cardTransition = 'none';
    } else {
      cardTransform =
        'translate3d(0px, -10px, 7px) rotateX(0deg) rotateY(0deg) rotateZ(-0.8deg) scale(1)';
      cardTransition = 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)';
    }
  }

  const shadowTransform =
    stage === 'entry'
      ? 'translate3d(-24px, 54px, -12px) scale(0.88)'
      : stage === 'lift' || stage === 'morph-hold'
        ? 'translate3d(-12px, 34px, -12px) scale(0.90)'
        : stage === 'preview-ready' && leaving
          ? `translate3d(${(launchVec.x * 0.85).toFixed(1)}px, ${(launchVec.y * 0.85).toFixed(
              1,
            )}px, -12px) scale(0.92)`
          : stage === 'preview-ready' && isDragging
            ? `translate3d(${(dragOffset.x * 0.82).toFixed(1)}px, ${(-4 + dragOffset.y * 0.82).toFixed(
                1,
              )}px, -12px) scale(${clamp(0.98 - dragDist * 0.0005, 0.86, 0.98).toFixed(3)})`
            : 'translate3d(0px, -4px, -12px) scale(0.98)';
  const shadowOpacity =
    stage === 'shattered' || leaving
      ? 0
      : stage === 'entry' || stage === 'lift' || stage === 'morph-hold'
        ? isStatic
          ? 0.34
          : 0.56
        : isDragging
          ? clamp((isStatic ? 0.28 : 0.44) - dragDist * 0.0014, 0.1, 0.44)
          : isStatic
            ? 0.28
            : 0.44;

  const deckBackBg = isStatic
    ? 'bg-white'
    : isCrimsonCaster
      ? 'bg-[#2b1014]'
      : 'bg-[#0f1d3a]';
  const deckHeaderBg = isStatic
    ? ''
    : isCrimsonCaster
      ? 'bg-[#d62828]'
      : 'bg-[#1d4ed8]';

  const casterWaitLabel = (waitingForCasterName || data.casterName || 'Caster').toUpperCase();
  const statusLabel = leaving
    ? 'UNLEASHING…'
    : !isUnlocked
      ? `CHARGING · ${displaySecondsLeft}S`
      : canDismiss
        ? 'SWIPE ANY DIRECTION TO UNLEASH'
        : `WAITING FOR ${casterWaitLabel} TO SWIPE…`;

  return (
    <div
      key={data.id}
      role="dialog"
      aria-modal="true"
      aria-label={`Playing Card: ${data.spellName}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointerDrag(e, false)}
      onPointerCancel={(e) => finishPointerDrag(e, true)}
      className={`fixed top-0 left-0 right-0 w-full z-50 flex items-center justify-center overflow-hidden p-2 sm:p-3 select-none touch-none ${
        canSwipeNow
          ? isDragging
            ? 'cursor-grabbing'
            : 'cursor-grab'
          : 'cursor-default'
      }`}
      style={{ perspective: '920px', height: 'var(--app-h, 100%)' }}
    >
      {/* Base Tabletop Backdrop: White Sanctuary Theme for Static Spells, Dark Felt/Wood for Projectile Spells */}
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-200 ease-out"
        style={{
          opacity: leaving ? 0 : 1,
          background: isStatic
            ? `repeating-linear-gradient(90deg, rgba(15,23,42,0.035) 0px, rgba(15,23,42,0.035) 2px, transparent 2px, transparent 56px), repeating-linear-gradient(0deg, rgba(15,23,42,0.03) 0px, rgba(15,23,42,0.03) 2px, transparent 2px, transparent 56px), radial-gradient(circle at 50% 42%, #ffffff 0%, #f1f5f9 55%, #dce5f1 100%)`
            : isCrimsonCaster
              ? 'repeating-linear-gradient(90deg, rgba(255,255,255,0.015) 0px, rgba(255,255,255,0.015) 2px, transparent 2px, transparent 74px), radial-gradient(circle at 50% 44%, #3c1c20 0%, #171316 62%, #09090b 100%)'
              : 'repeating-linear-gradient(90deg, rgba(255,255,255,0.015) 0px, rgba(255,255,255,0.015) 2px, transparent 2px, transparent 74px), radial-gradient(circle at 50% 44%, #182745 0%, #11131a 62%, #09090b 100%)',
        }}
      />

      {/* Elemental Engulfing Timer Layer: flows upward & engulfs 100% of the background EXCEPT the Card Stand! */}
      <ElementalBackdropEngulf
        element={data.element}
        fillRatio={lockEngulfRatio}
        isUnlocked={isUnlocked}
        isStatic={isStatic}
        visible={!leaving && !data.shattered && (stage === 'zoom-in' || stage === 'preview-ready')}
      />

      {/* Tabletop Shake Wrapper (sits ABOVE the elemental backdrop so the Card Stand stays un-engulfed!) */}
      <div
        key={`shake-${impactShakeKey}`}
        className={`pointer-events-none relative z-10 flex items-center justify-center w-full h-full ${
          impactShakeKey > 0 ? 'animate-table-slam-shake' : ''
        }`}
        style={{ transformStyle: 'preserve-3d' }}
      >
        {/* 3D Camera Rig */}
        <div
          className="relative flex items-center justify-center"
          style={{
            transformStyle: 'preserve-3d',
            transform: cameraTransform,
            transition: cameraTransition,
            willChange: 'transform',
          }}
        >
          {/* Opaque Card Stand / Duel Playmat (stays cleanly untouched while the elemental timer engulfs the background!) */}
          <div
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(92vw,394px)] h-[min(138vw,620px)] rounded-[22px] border-[4px]"
            style={{
              transform: 'translateZ(-16px)',
              borderColor: isStatic
                ? vis.primaryColor
                : isCrimsonCaster
                  ? '#d62828'
                  : '#1d4ed8',
              background: isStatic
                ? 'linear-gradient(180deg, #ffffff 0%, #f8fafc 58%, #e2e8f0 100%)'
                : isCrimsonCaster
                  ? 'linear-gradient(180deg, #2d181a 0%, #181416 100%)'
                  : 'linear-gradient(180deg, #162238 0%, #12151e 100%)',
              boxShadow: isUnlocked
                ? `0 0 0 4px #09090b, 0 12px 0 #09090b, 0 0 28px ${vis.secondaryColor}`
                : '0 0 0 4px #09090b, 0 12px 0 #09090b',
            }}
          >
            <div
              className="pointer-events-none absolute inset-3 rounded-[14px] border-2 border-dashed"
              style={{
                borderColor: isStatic
                  ? `color-mix(in srgb, ${vis.primaryColor} 40%, #cbd5e1)`
                  : 'rgba(255,255,255,0.2)',
              }}
            />
            <div
              className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 font-px text-[7px] tracking-widest whitespace-nowrap"
              style={{
                color: isStatic ? vis.primaryColor : 'rgba(255,255,255,0.42)',
              }}
            >
              {isStatic
                ? isCrimsonCaster
                  ? 'P1 STATIC STAND'
                  : 'P2 STATIC STAND'
                : isCrimsonCaster
                  ? 'P1 CARD STAND'
                  : 'P2 CARD STAND'}
            </div>

            {/* Subtle 4-way directional swipe indicators around the stand edges once unlocked */}
            {showSwipeCues && (
              <>
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute top-7 left-1/2 -translate-x-1/2 font-px text-[10px] animate-pulse ${
                    isStatic ? 'text-[#111]/60' : 'text-white/55'
                  }`}
                >
                  ▲
                </div>
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute bottom-12 left-1/2 -translate-x-1/2 font-px text-[10px] animate-pulse ${
                    isStatic ? 'text-[#111]/60' : 'text-white/55'
                  }`}
                >
                  ▼
                </div>
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 font-px text-[10px] animate-pulse ${
                    isStatic ? 'text-[#111]/60' : 'text-white/55'
                  }`}
                >
                  ◄
                </div>
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-px text-[10px] animate-pulse ${
                    isStatic ? 'text-[#111]/60' : 'text-white/55'
                  }`}
                >
                  ►
                </div>
              </>
            )}

            {/* Status Readout etched onto the bottom of the Card Stand */}
            <div
              className="pointer-events-none absolute bottom-3.5 inset-x-5 flex flex-col items-center gap-1 transition-opacity duration-250"
              style={{ opacity: showTableStatusTrack ? 1 : 0 }}
            >
              {isUnlocked && (
                <div
                  className="h-[3px] w-24 rounded-full animate-pulse"
                  style={{ backgroundColor: isStatic ? vis.primaryColor : '#86efac' }}
                />
              )}
              <div
                className="font-px text-[7px] sm:text-[7.5px] tracking-wider text-center whitespace-nowrap tabular-nums"
                style={{
                  color: isStatic
                    ? leaving || isUnlocked
                      ? '#15803d'
                      : vis.primaryColor
                    : leaving || isUnlocked
                      ? '#86efac'
                      : '#fde047',
                }}
              >
                {statusLabel}
              </div>
            </div>
          </div>

          {/* 3D Stacked Spell Deck Prop to the right of the Card Stand */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 left-[calc(50%+158px)] sm:left-[calc(50%+228px)] scale-[0.72] sm:scale-100 origin-left"
            style={{
              transform: 'translateZ(-10px) rotateZ(6deg)',
            }}
          >
            {[0, 1, 2, 3].map((layer) => (
              <div
                key={layer}
                className={`absolute top-0 left-0 w-[112px] h-[158px] border-[3px] border-[#111] overflow-hidden ${deckBackBg}`}
                style={{
                  transform: `translate(${-layer * 3}px, ${-layer * 4}px)`,
                  boxShadow: layer === 0 ? '6px 8px 0 #09090b' : undefined,
                }}
              >
                <div
                  className={`h-5 w-full border-b-2 border-[#111] ${deckHeaderBg}`}
                  style={isStatic ? { backgroundColor: vis.primaryColor } : undefined}
                />
                {layer === 3 && (
                  <div className="p-2 h-[calc(100%-20px)] flex flex-col items-center justify-center gap-1.5">
                    <div
                      className={`w-10 h-10 border-2 flex items-center justify-center ${
                        isStatic ? 'border-[#111] bg-[#f8fafc]' : 'border-white/80 bg-[#111]'
                      }`}
                    >
                      <WizardSprite playerIndex={data.casterSeat ?? 0} className="w-7 h-9" />
                    </div>
                    <div
                      className={`font-px text-[6px] text-center leading-tight ${
                        isStatic ? 'text-[#111]' : 'text-white/85'
                      }`}
                    >
                      {isStatic ? (
                        <>
                          STATIC
                          <br />
                          WARD
                        </>
                      ) : (
                        <>
                          SPELL
                          <br />
                          DECK
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
            <div className="w-[112px] h-[158px]" />
          </div>

          {/* Pre-feathered Contact Shadow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-2 rounded-[14px]"
            style={{
              background:
                'radial-gradient(ellipse at center, rgba(0,0,0,0.78) 0%, rgba(0,0,0,0.36) 55%, transparent 78%)',
              transform: shadowTransform,
              opacity: shadowOpacity,
              transition: isDragging
                ? 'none'
                : stage === 'slam-impact'
                  ? 'transform 380ms cubic-bezier(0.32, 0, 0.67, 0), opacity 200ms ease-out'
                  : `transform ${SWIPE_FLING_MS}ms cubic-bezier(0.16, 1, 0.3, 1), opacity 200ms ease-out`,
              willChange: 'transform, opacity',
            }}
          />

          {/* Expanding Pixel Shockwave Ring + Radiating Impact Burst Lines on Slam */}
          {showImpactBurst && (
            <>
              <div
                aria-hidden="true"
                className="animate-table-shockwave-ring pointer-events-none absolute -inset-4 border-[5px]"
                style={{
                  transform: 'translateZ(-4px)',
                  borderColor: isStatic ? accentColor : '#ffffff',
                  boxShadow: `0 0 0 3px ${isStatic ? '#111111' : accentColor}`,
                }}
              />
              <svg
                aria-hidden="true"
                viewBox="-40 -40 280 360"
                className="animate-table-burst-rays pointer-events-none absolute -inset-12 w-[calc(100%+96px)] h-[calc(100%+96px)] z-10 overflow-visible"
                style={{ transform: 'translateZ(-2px)' }}
              >
                {BURST_RAYS.map((ray, idx) => (
                  <line
                    key={idx}
                    x1={ray.x1}
                    y1={ray.y1}
                    x2={ray.x2}
                    y2={ray.y2}
                    stroke={
                      isStatic
                        ? idx % 2 === 0
                          ? accentColor
                          : '#111111'
                        : idx % 3 === 0
                          ? accentColor
                          : '#ffffff'
                    }
                    strokeWidth={ray.width}
                    strokeLinecap="square"
                  />
                ))}
              </svg>
            </>
          )}

          {/* Physical Spell Card lying on the Tabletop */}
          <div
            className="relative"
            style={{
              transformStyle: 'preserve-3d',
              transform: cardTransform,
              transition: cardTransition,
              willChange: 'transform',
            }}
          >
            {/* Front Face: Normal Draft Card slides out while Preview Card slides in from the other side (no light line!) */}
            <div
              className={`relative ${showNormalDraftOverlay ? 'overflow-hidden' : ''}`}
              style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}
            >
              <div
                className={
                  showNormalDraftOverlay && isSideSlideMorphing
                    ? 'animate-card-slide-in-from-side'
                    : undefined
                }
                style={
                  showNormalDraftOverlay && !isSideSlideMorphing
                    ? { transform: 'translate3d(102%, 0, 0)' }
                    : undefined
                }
              >
                <PhenoPreviewCard
                  data={data}
                  tabletopMode
                  showFooter={false}
                  showProgressBar={false}
                  style={{ opacity: stage === 'shattered' ? 0 : 1 }}
                />
              </div>

              {/* Normal Drafting Card face sliding cleanly off to the opposite side during lift */}
              {showNormalDraftOverlay && (
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 z-20 ${
                    isSideSlideMorphing ? 'animate-card-slide-out-to-side' : ''
                  }`}
                >
                  <NormalDraftCardFace
                    data={data}
                    tabletopMode
                    className="h-full"
                  />
                </div>
              )}
            </div>

            {/* Static 3D Back Face for Online Opponent Unseal Flip */}
            {isSealedBack && (
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 flex flex-col border-[4px] overflow-hidden ${
                  isStatic ? 'border-[#111] bg-white text-[#111]' : `border-white ${deckBackBg} text-white`
                }`}
                style={{
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                  transform: 'rotateY(180deg)',
                }}
              >
                <div
                  className={`px-3 py-2.5 flex items-center justify-between border-b-[3px] border-[#111] ${deckHeaderBg}`}
                  style={isStatic ? { backgroundColor: vis.primaryColor, color: '#ffffff' } : undefined}
                >
                  <span className="font-px text-[8.5px] text-white truncate">
                    {data.casterName}&apos;s CARD
                  </span>
                  <span className="font-px text-[7.5px] text-white/90">
                    {data.isCounter ? 'COUNTER' : isStatic ? 'STATIC' : 'SEALED'}
                  </span>
                </div>
                <div className="flex-1 flex flex-col items-center justify-center gap-3 p-4">
                  <div
                    className={`w-16 h-16 border-[3px] flex items-center justify-center ${
                      isStatic ? 'border-[#111] bg-[#f8fafc]' : `border-white ${deckHeaderBg}`
                    }`}
                  >
                    <WizardSprite playerIndex={data.casterSeat ?? 0} className="w-10 h-14" />
                  </div>
                  <div
                    className={`font-px text-[11px] tracking-wider ${
                      isStatic ? 'text-[#111]' : 'text-white'
                    }`}
                  >
                    GLYPH MANIA
                  </div>
                </div>
              </div>
            )}

            {/* Tabletop Shatter Halves (when roll fails) */}
            {stage === 'shattered' && (
              <div className="pointer-events-none absolute inset-0 z-30">
                <div
                  className="animate-card-split-left absolute inset-0"
                  style={{ clipPath: LEFT_HALF_CLIP }}
                >
                  <PhenoPreviewCard
                    data={data}
                    tabletopMode
                    showFooter={false}
                    showProgressBar={false}
                  />
                </div>
                <div
                  className="animate-card-split-right absolute inset-0"
                  style={{ clipPath: RIGHT_HALF_CLIP }}
                >
                  <PhenoPreviewCard
                    data={data}
                    tabletopMode
                    showFooter={false}
                    showProgressBar={false}
                  />
                </div>

                {/* Slim, Branched 2D Fracture Split + Micro-Splinters */}
                <svg
                  viewBox="0 0 100 130"
                  preserveAspectRatio="none"
                  className="animate-crack-flash absolute inset-0 h-full w-full"
                  aria-hidden="true"
                >
                  <polygon
                    points="50.5,0 53.2,0 47.6,23 56.2,44 45.8,68 56.8,91 48.6,112 52.8,130 50.0,130 45.6,112 53.6,91 42.8,68 53.2,44 44.8,23"
                    fill="#111111"
                  />
                  <polygon
                    points="51.2,0 52.4,0 46.8,23 55.0,44 44.8,68 55.6,91 47.6,112 51.8,130 50.6,130 46.4,112 54.4,91 43.6,68 54.0,44 45.6,23"
                    fill="#ef4444"
                  />
                  <polygon points="46.2,23 36.4,31 32.2,30 36.8,32.5 46.8,24.4" fill="#111111" />
                  <polygon points="55.2,44 65.8,38 71.2,40 65.2,39.6 54.6,45.6" fill="#111111" />
                  <polygon points="44.2,68 33.6,75 29.0,79 34.6,76.2 44.8,69.5" fill="#ef4444" />
                  <polygon points="55.6,91 66.8,97 72.0,95 66.4,98.6 55.0,92.6" fill="#ef4444" />
                  <polygon points="38,34 41.2,36 39,39" fill="#111111" stroke="#ffffff" strokeWidth="0.7" />
                  <polygon points="62,58 65.4,60 62.6,63" fill="#ef4444" stroke="#111111" strokeWidth="0.7" />
                  <polygon points="38,87 41.4,89 39.2,92" fill="#ef4444" stroke="#111111" strokeWidth="0.7" />
                </svg>

                {/* Shattered Roll Notice */}
                <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 border-[3px] border-white bg-[#111]/95 text-white px-3.5 py-3 text-center pixel-shadow-red">
                  <div className="font-px text-[11px] sm:text-[12px] text-[#fca5a5]">
                    CARD SHATTERED!
                  </div>
                  <div className="mt-1.5 text-[16px] text-white/90 tabular-nums leading-snug">
                    {data.breakReason ??
                      `Rolled ${data.roll.toFixed(1)}% > ${data.requiredStability}% Stability`}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
