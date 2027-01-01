import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ELEMENT_VISUALS,
  FORM_SPECS,
  getStabilityCrackMeta,
} from '../engine/sigilRegistry';
import type { ElementId, FormKey, MovementMode, Stroke } from '../engine/types';
import { PIXEL_CARD_CLIP_PATH, PixelCardRingOverlay } from './PixelCardFrame';
import {
  ElementPixelIcon,
  ProjectileModeIcon,
  StationaryModeIcon,
} from './PixelIcons';
import { StabilityCrackOverlay } from './StabilityCrackOverlay';

export interface PhenoFlashData {
  id: string;
  casterName: string;
  opponentName?: string;
  spellName: string;
  element: ElementId;
  mode: MovementMode;
  isWall: boolean;
  wallStrength: number;
  clashPower: number;
  isCounter?: boolean;
  stage1Form: FormKey | 'base';
  stage2Form: FormKey | null;
  totalDamage: number;
  statusLabel: string;
  penetration: number;
  durationSec: number;
  roll: number;
  requiredStability: number;
  strokes?: Stroke[];
  /** Seat index of the caster (0 = Crimson P1, 1 = Cobalt P2) for tabletop mat styling. */
  casterSeat?: 0 | 1;
  /** Origin card appearance before morphing into the dark inverted Preview Card. */
  originFace?: 'draft-front' | 'sealed-back';
  /** True when the stability roll failed and the card should shatter on tabletop slam impact. */
  shattered?: boolean;
  /** Failure reason badge shown on the shattered card halves. */
  breakReason?: string | null;
  /** Jump straight to the close-up interactive preview (e.g. mid-preview reconnect). */
  skipToPreview?: boolean;
}

interface PhenoFlashOverlayProps {
  data: PhenoFlashData | null;
  maxDurationSec?: number;
  /** Whether the local player is allowed to swipe/click to dismiss. Opponent waits for caster in online duels. */
  canDismiss?: boolean;
  /** Mandatory wait in seconds before swipe/click unlocks (local fallback when externalLockSecondsLeft is unset). */
  unlockDelaySec?: number;
  /** Server-authoritative remaining lock seconds (takes precedence over local timer when defined). */
  externalLockSecondsLeft?: number;
  /** Server-authoritative total lock seconds (e.g. 6) for progress bar calculation. */
  externalLockTotalSec?: number;
  /** When true (online mode), keep overlay visible in "Unleashing…" state until server clears `data`. */
  deferHideUntilCleared?: boolean;
  /** Display name of the caster when waiting in read-only mode. */
  waitingForCasterName?: string;
  onDismiss: () => void;
}

const SWIPE_DISMISS_PX = 90;
const SWIPE_VELOCITY_PX_PER_MS = 0.55;

export function drawInvertedGlyphStrokes(
  canvas: HTMLCanvasElement,
  strokes: Stroke[] | undefined,
  accentColor: string,
  lightSurface = false,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  if (!strokes || strokes.length === 0) return;

  const baseWidth = Math.max(2.2, W * 0.017);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const traceAll = () => {
    for (const stroke of strokes) {
      const pts = stroke.points.map((q) => ({ x: q.x * W, y: q.y * H }));
      if (pts.length === 0) continue;
      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        ctx.quadraticCurveTo(
          pts[i].x,
          pts[i].y,
          (pts[i].x + pts[i + 1].x) / 2,
          (pts[i].y + pts[i + 1].y) / 2,
        );
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
    }
  };

  // Subtle glow under-stroke matching preview accent (specially coloured elemental aura on white Static cards!)
  ctx.save();
  ctx.globalAlpha = lightSurface ? 0.38 : 0.45;
  ctx.strokeStyle = accentColor;
  ctx.fillStyle = accentColor;
  ctx.lineWidth = baseWidth * (lightSurface ? 2.0 : 2.1);
  traceAll();
  ctx.restore();

  // Crisp primary glyph stroke (espresso ink on vellum Stationary cards, warm ivory on dark Projectile cards)
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = lightSurface ? '#1f150d' : '#fbf4e4';
  ctx.fillStyle = lightSurface ? '#1f150d' : '#fbf4e4';
  ctx.lineWidth = baseWidth;
  traceAll();
  ctx.restore();
}

/**
 * Normal Drafting Card Face used as the starting visual before morphing into PhenoPreviewCard
 * when a player slams a card onto the duel tabletop.
 */
const ELEMENT_LANDED_TEXT: Record<
  ElementId,
  { lightColor: string; lightSub: string; lightGlow: string; darkColor: string; darkSub: string; darkGlow: string }
> = {
  FIRE: {
    lightColor: '#b91c1c',
    lightSub: '#9a3412',
    lightGlow: '0 0 10px rgba(249,115,22,0.75), 0 0 22px rgba(220,38,38,0.48), 1.5px 1.5px 0 rgba(254,215,170,0.9)',
    darkColor: '#fdba74',
    darkSub: '#fb923c',
    darkGlow: '0 0 12px rgba(249,115,22,0.96), 0 0 26px rgba(220,38,38,0.82), 2px 2px 0 #7c2d12',
  },
  WATER: {
    lightColor: '#1d4ed8',
    lightSub: '#0369a1',
    lightGlow: '0 0 10px rgba(59,130,246,0.74), 0 0 22px rgba(14,165,233,0.48), 1.5px 1.5px 0 rgba(191,219,254,0.9)',
    darkColor: '#93c5fd',
    darkSub: '#60a5fa',
    darkGlow: '0 0 12px rgba(56,189,248,0.96), 0 0 26px rgba(29,78,216,0.82), 2px 2px 0 #1e3a8a',
  },
  EARTH: {
    lightColor: '#854d0e',
    lightSub: '#713f12',
    lightGlow: '0 0 10px rgba(234,179,8,0.74), 0 0 22px rgba(161,98,7,0.48), 1.5px 1.5px 0 rgba(254,240,138,0.9)',
    darkColor: '#fde047',
    darkSub: '#facc15',
    darkGlow: '0 0 12px rgba(234,179,8,0.94), 0 0 26px rgba(161,98,7,0.78), 2px 2px 0 #451a03',
  },
  AIR: {
    lightColor: '#0f766e',
    lightSub: '#115e59',
    lightGlow: '0 0 10px rgba(20,184,166,0.74), 0 0 22px rgba(15,118,110,0.48), 1.5px 1.5px 0 rgba(204,251,241,0.9)',
    darkColor: '#99f6e4',
    darkSub: '#5eead4',
    darkGlow: '0 0 12px rgba(45,212,191,0.94), 0 0 26px rgba(15,118,110,0.78), 2px 2px 0 #134e4a',
  },
  LIGHTNING: {
    lightColor: '#7e22ce',
    lightSub: '#6b21a8',
    lightGlow: '0 0 10px rgba(168,85,247,0.84), 0 0 22px rgba(192,132,252,0.58), 1.5px 1.5px 0 rgba(243,232,255,0.95)',
    darkColor: '#f3e8ff',
    darkSub: '#d8b4fe',
    darkGlow: '0 0 12px rgba(168,85,247,0.96), 0 0 26px rgba(126,34,206,0.86), 2px 2px 0 #3b0764',
  },
};

export const NormalDraftCardFace: React.FC<{
  data: PhenoFlashData;
  tabletopMode?: boolean;
  elementLit?: boolean;
  className?: string;
  style?: React.CSSProperties;
}> = ({ data, tabletopMode = false, elementLit = true, className = '', style }) => {
  const glyphCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isWall = data.isWall || data.mode === 'STATIONARY';
  const isCrimsonCaster = (data.casterSeat ?? 0) === 0;
  const vis = ELEMENT_VISUALS[data.element];
  const crackMeta = getStabilityCrackMeta(data.requiredStability);
  const stage1Label =
    data.stage1Form === 'base' ? 'Bolt' : FORM_SPECS[data.stage1Form].displayLabel;
  const stage2Label = data.stage2Form ? FORM_SPECS[data.stage2Form].displayLabel : null;
  const hasStrokes = Boolean(data.strokes && data.strokes.length > 0);

  useEffect(() => {
    const canvas = glyphCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const side = Math.round(272 * dpr);
    if (canvas.width !== side || canvas.height !== side) {
      canvas.width = side;
      canvas.height = side;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, side, side);
    if (!data.strokes || data.strokes.length === 0) return;
    const baseWidth = Math.max(2.2, side * 0.017);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1f150d';
    ctx.fillStyle = '#1f150d';
    ctx.lineWidth = baseWidth;
    for (const stroke of data.strokes) {
      const pts = stroke.points.map((q) => ({ x: q.x * side, y: q.y * side }));
      if (pts.length === 0) continue;
      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, baseWidth / 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        ctx.quadraticCurveTo(
          pts[i].x,
          pts[i].y,
          (pts[i].x + pts[i + 1].x) / 2,
          (pts[i].y + pts[i + 1].y) / 2,
        );
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
    }
  }, [data.id, data.strokes]);

  const draftRing = isWall
    ? { outer: '#120b06', mid: '#c6984b', inner: '#6c5136', pip: '#f4d18b' }
    : isCrimsonCaster
      ? { outer: '#120b06', mid: '#b91c1c', inner: '#5c1814', pip: '#f4d18b' }
      : { outer: '#120b06', mid: '#2563eb', inner: '#172554', pip: '#f4d18b' };

  return (
    <div
      className={`relative ${
        tabletopMode ? 'w-[336px]' : 'w-[min(90vw,356px)]'
      } flex flex-col p-[3px] overflow-hidden select-none ${
        isWall
          ? 'bg-[#fdf8ea] text-[#1f150d]'
          : isCrimsonCaster
            ? 'bg-[#f8ece4] text-[#1f150d]'
            : 'bg-[#ebeef4] text-[#1f150d]'
      } ${className}`}
      style={{
        clipPath: PIXEL_CARD_CLIP_PATH,
        ...style,
      }}
    >
      <PixelCardRingOverlay
        outerColor={draftRing.outer}
        midColor={draftRing.mid}
        innerColor={draftRing.inner}
        pipColor={draftRing.pip}
      />
      <StabilityCrackOverlay
        stabilityPercent={data.requiredStability}
        variant="card"
        inverted={false}
        protectDrawingArea
      />

      {/* Normal Drafting Card Header */}
      <div
        className={`relative z-10 border-b-[3px] px-3.5 pt-2.5 pb-2 flex items-center justify-between gap-2 shrink-0 ${
          !elementLit
            ? 'border-[#8b7257] bg-[#efe0c2] text-[#0a0704]'
            : isWall
              ? 'border-[#8b7257] bg-[#201710] text-[#f4d18b]'
              : isCrimsonCaster
                ? 'border-[#7f1d1d] bg-[#b91c1c] text-[#fbf4e4]'
                : 'border-[#1e3a8a] bg-[#1d4ed8] text-[#fbf4e4]'
        }`}
      >
        <span className="font-px text-[9px] truncate">
          {isWall ? 'STATIC SPELL CARD' : `${data.casterName.toUpperCase()} · SPELL`}
        </span>
        <span className="font-px text-[8px] flex items-center gap-1 shrink-0">
          <ElementPixelIcon element={data.element} className="w-3.5 h-3.5 shrink-0" />
          <span>{vis.name}</span>
        </span>
      </div>

      {/* Normal Vellum Drawing Pad */}
      <div className="relative z-10 p-3 pb-2 shrink-0">
        <div
          className={`relative mx-auto ${
            tabletopMode
              ? 'w-[228px] h-[228px]'
              : 'w-[min(76vw,264px,31dvh)] h-[min(76vw,264px,31dvh)]'
          } border-[3px] bg-[#faf3e2] overflow-hidden ${
            isWall ? 'border-[#1f150d]' : isCrimsonCaster ? 'border-[#7f1d1d]' : 'border-[#1e3a8a]'
          }`}
        >
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            viewBox="0 0 100 100"
            fill="none"
            aria-hidden="true"
          >
            <g stroke="rgba(108,81,54,0.2)" strokeWidth="1.2">
              <rect x="36" y="36" width="28" height="28" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
              <rect x="46" y="6" width="8" height="8" vectorEffect="non-scaling-stroke" />
              <rect x="86" y="46" width="8" height="8" vectorEffect="non-scaling-stroke" />
              <rect x="46" y="86" width="8" height="8" vectorEffect="non-scaling-stroke" />
              <rect x="6" y="46" width="8" height="8" vectorEffect="non-scaling-stroke" />
            </g>
          </svg>
          {hasStrokes ? (
            <canvas ref={glyphCanvasRef} className="relative z-10 h-full w-full block" />
          ) : (
            <div className="relative z-10 h-full w-full flex items-center justify-center">
              <ElementPixelIcon element={data.element} className="w-16 h-16 opacity-25" />
            </div>
          )}
        </div>
      </div>

      {/* Normal Mode Strip + Forms Summary */}
      <div className="relative z-10 px-3 pb-3 shrink-0">
        <div
          className={`border-[2.5px] overflow-hidden ${
            isWall ? 'border-[#1f150d]' : isCrimsonCaster ? 'border-[#7f1d1d]' : 'border-[#1e3a8a]'
          }`}
        >
          <div
            className={`px-2.5 py-1.5 flex items-center justify-between gap-2 border-b-[2px] ${
              !elementLit
                ? 'border-[#8b7257] bg-[#efe0c2] text-[#0a0704]'
                : isWall
                  ? 'border-[#8b7257] bg-[#201710] text-[#f4d18b]'
                  : isCrimsonCaster
                    ? 'border-[#7f1d1d] bg-[#7f1d1d] text-[#fbf4e4]'
                    : 'border-[#1e3a8a] bg-[#1d4ed8] text-[#fbf4e4]'
            }`}
          >
            <span className="flex items-center gap-1.5 font-px text-[8px] tracking-wider">
              {isWall ? <StationaryModeIcon className="w-4 h-4 bg-[#faf3e2] p-0.5" /> : <ProjectileModeIcon className="w-4 h-4 bg-[#faf3e2] p-0.5" />}
              <span>{isWall ? 'STATIONARY' : 'PROJECTILE'}</span>
            </span>
            <span className="font-px text-[7px] opacity-85">CASTING…</span>
          </div>
          <div className="px-2.5 py-2 flex items-center justify-between gap-2 bg-[#faf3e2]">
            <div className="flex items-start gap-3">
              <div className="flex flex-col">
                <span className={`text-[12.5px] leading-none ${!elementLit ? 'text-[#0a0704]' : 'text-[#5a422d]'}`}>1st Form</span>
                <span className={`font-px text-[8.5px] mt-1 ${!elementLit ? 'text-[#0a0704]' : 'text-[#1f150d]'}`}>{stage1Label}</span>
              </div>
              <div className="flex flex-col">
                <span className={`text-[12.5px] leading-none ${!elementLit ? 'text-[#0a0704]' : 'text-[#5a422d]'}`}>2nd Form</span>
                <span className={`font-px text-[8.5px] mt-1 ${!elementLit ? 'text-[#0a0704]' : 'text-[#1f150d]'}`}>{stage2Label ?? '—'}</span>
              </div>
            </div>
            <div className="text-right leading-tight">
              <div className={`font-px text-[8.5px] ${!elementLit ? 'text-[#0a0704]' : 'text-[#15803d]'}`}>SOLID</div>
              <div className={`text-[13.5px] tabular-nums ${!elementLit ? 'text-[#0a0704]' : 'text-[#5a422d]'}`}>
                <strong style={!elementLit ? { color: '#0a0704' } : { color: crackMeta.color }}>{data.requiredStability}%</strong>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export interface PhenoPreviewCardProps {
  data: PhenoFlashData;
  tabletopMode?: boolean;
  /** False while card is airborne before tabletop slam impact; true once landed so text ignites into the element's color & glow. */
  elementLit?: boolean;
  showFooter?: boolean;
  footerContent?: React.ReactNode;
  showProgressBar?: boolean;
  progressPct?: number;
  progressColor?: string;
  className?: string;
  style?: React.CSSProperties;
  /** Skip heavy crack overlay SVGs and canvas redraws for cloned shatter shards. */
  lightweightClone?: boolean;
  /** Optional pre-rendered glyph data URL reused across shatter shards. */
  glyphSnapshotUrl?: string | null;
  onPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerCancel?: (e: React.PointerEvent<HTMLDivElement>) => void;
}

/**
 * Reusable portrait Preview Card face (inverted dark card theme with glowing glyph square,
 * 2x2 spell stats, 10-segment stability gauge, and optional swipe footer / progress bar).
 */
export const PhenoPreviewCard: React.FC<PhenoPreviewCardProps> = ({
  data,
  tabletopMode = false,
  elementLit = true,
  showFooter = false,
  footerContent,
  showProgressBar = false,
  progressPct = 0,
  progressColor = '#fde047',
  className = '',
  style,
  lightweightClone = false,
  glyphSnapshotUrl = null,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
}) => {
  const glyphCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const isWall = data.isWall || data.mode === 'STATIONARY';
  const elText = ELEMENT_LANDED_TEXT[data.element];
  const elHeroColor = isWall ? elText.lightColor : elText.darkColor;
  const elSubColor = isWall ? elText.lightSub : elText.darkSub;
  const elHeroGlow = isWall ? elText.lightGlow : elText.darkGlow;
  const unlitDarkEdge =
    !elementLit && !isWall
      ? '-1px 0 0 rgba(251,244,228,0.68), 1px 0 0 rgba(251,244,228,0.68), 0 -1px 0 rgba(251,244,228,0.68), 0 1px 0 rgba(251,244,228,0.68)'
      : 'none';
  const litTextTransition = 'color 340ms ease-out, text-shadow 380ms ease-out';

  useEffect(() => {
    if (lightweightClone && glyphSnapshotUrl) return;
    const canvas = glyphCanvasRef.current;
    if (!canvas) return;
    const accentColor = data.isCounter ? '#f59e0b' : ELEMENT_VISUALS[data.element].primaryColor;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const side = Math.round(272 * dpr);
    if (canvas.width !== side || canvas.height !== side) {
      canvas.width = side;
      canvas.height = side;
    }
    drawInvertedGlyphStrokes(canvas, data.strokes, accentColor, isWall);
  }, [data.id, data.strokes, data.element, data.isCounter, isWall, lightweightClone, glyphSnapshotUrl]);

  const vis = ELEMENT_VISUALS[data.element];
  const hasStrokes = Boolean(data.strokes && data.strokes.length > 0);
  const stage1Label =
    data.stage1Form === 'base' ? 'Bolt' : FORM_SPECS[data.stage1Form].displayLabel;
  const stage2Label = data.stage2Form ? FORM_SPECS[data.stage2Form].displayLabel : null;
  const crackMeta = getStabilityCrackMeta(data.requiredStability);
  const tierColor = isWall
    ? crackMeta.tier === 'fragile'
      ? '#b91c1c'
      : crackMeta.tier === 'fractured'
        ? '#b45309'
        : '#15803d'
    : crackMeta.tier === 'fragile'
      ? '#fca5a5'
      : crackMeta.tier === 'fractured'
        ? '#fde047'
        : '#86efac';
  const spellTrimColor = data.shattered ? '#dc2626' : vis.primaryColor;
  const staticTrimColor = spellTrimColor;
  const staticAccentSoft = data.shattered ? '#fee2e2' : `color-mix(in srgb, ${vis.primaryColor} 12%, #fbf4e4)`;
  const staticAccentMid = data.shattered ? '#fecaca' : `color-mix(in srgb, ${vis.primaryColor} 28%, #efe0c2)`;
  const filledSegments = Math.max(1, Math.min(10, Math.round(data.requiredStability / 10)));

  const previewRing = isWall
    ? {
        outer: '#120b06',
        mid: data.shattered ? '#dc2626' : '#c6984b',
        inner: '#6c5136',
        pip: '#f4d18b',
      }
    : {
        outer: '#120b06',
        mid: data.shattered ? '#ef4444' : '#c6984b',
        inner: data.shattered
          ? '#7f1d1d'
          : `color-mix(in srgb, ${vis.primaryColor} 58%, #18110c)`,
        pip: data.shattered ? '#fca5a5' : '#f4d18b',
      };

  return (
    <div
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      className={`relative ${
        tabletopMode ? 'w-[336px]' : 'w-[min(90vw,356px)] max-h-[95dvh]'
      } flex flex-col p-[3px] ${
        isWall
          ? 'bg-gradient-to-b from-[#fdf8ea] via-[#fbf4e4] to-[#efe0c2] text-[#1f150d]'
          : 'bg-[#16110d] text-[#fbf4e4]'
      } overflow-hidden touch-none select-none ${className}`}
      style={{
        ...(lightweightClone ? undefined : { clipPath: PIXEL_CARD_CLIP_PATH }),
        ...style,
      }}
    >
      {!lightweightClone && (
        <PixelCardRingOverlay
          outerColor={previewRing.outer}
          midColor={previewRing.mid}
          innerColor={previewRing.inner}
          pipColor={previewRing.pip}
        />
      )}
      {/* Subtle vellum diamond-ward lattice watermark exclusive to Static Cards */}
      {isWall && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 opacity-[0.42]"
          style={{
            backgroundImage: `radial-gradient(${staticAccentMid} 1.2px, transparent 1.2px), linear-gradient(135deg, ${staticAccentSoft} 0%, transparent 48%, ${staticAccentSoft} 100%)`,
            backgroundSize: '14px 14px, 100% 100%',
          }}
        />
      )}

      {/* Progressive Stability Cracks (skip heavy masked SVGs inside 12 shatter shard clones) */}
      {!lightweightClone && (
        <StabilityCrackOverlay
          stabilityPercent={data.requiredStability}
          variant="card"
          inverted={!isWall}
        />
      )}

      {/* Top spell-element pixel accent stripe */}
      {isWall ? (
        <div className="relative z-10 flex h-[6px] w-full shrink-0 border-b border-[#8b7257]/45">
          <div className="flex-1" style={{ backgroundColor: staticTrimColor }} />
          <div className="w-16" style={{ backgroundColor: vis.secondaryColor }} />
          <div className="flex-1" style={{ backgroundColor: staticTrimColor }} />
        </div>
      ) : (
        <div className="relative z-10 flex h-[5px] w-full shrink-0">
          <div className="flex-1" style={{ backgroundColor: spellTrimColor }} />
          <div className="w-16" style={{ backgroundColor: data.shattered ? '#fca5a5' : vis.secondaryColor }} />
          <div className="flex-1" style={{ backgroundColor: spellTrimColor }} />
        </div>
      )}

      {/* Card Header Strip (Caster · Mode | Element · Stability Tier) */}
      <div
        className={`relative z-10 border-b-[3px] px-3.5 py-2 flex items-center justify-between gap-2 shrink-0 ${
          isWall
            ? 'border-[#8b7257] text-[#1f150d]'
            : 'border-[#8b7257]/70 text-[#fbf4e4]'
        }`}
        style={
          isWall
            ? {
                background: `linear-gradient(90deg, ${staticAccentSoft} 0%, #fdf8ea 52%, ${staticAccentSoft} 100%)`,
              }
            : {
                background: data.shattered
                  ? 'linear-gradient(90deg, #3b1111 0%, #240c0c 52%, #3b1111 100%)'
                  : `linear-gradient(90deg, color-mix(in srgb, ${vis.primaryColor} 22%, #19130f) 0%, #19130f 52%, color-mix(in srgb, ${vis.primaryColor} 22%, #19130f) 100%)`,
              }
        }
      >
        <div className="flex items-center gap-2 min-w-0">
          <div
            className="shrink-0 w-7 h-7 border-2 flex items-center justify-center bg-[#faf3e2]"
            style={{
              borderColor: isWall ? staticTrimColor : '#f4d18b',
              boxShadow: isWall ? `2px 2px 0 ${staticAccentMid}` : undefined,
            }}
          >
            {isWall ? (
              <StationaryModeIcon className="w-5 h-5" />
            ) : (
              <ProjectileModeIcon className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0 leading-tight">
            <div
              className="font-px text-[8px] truncate"
              style={{
                color: !elementLit ? '#0a0704' : isWall ? elHeroColor : elHeroColor,
                textShadow: !elementLit ? unlitDarkEdge : isWall ? 'none' : `0 0 8px ${vis.secondaryColor}`,
                transition: litTextTransition,
              }}
            >
              {data.isCounter ? 'COUNTER · ' : ''}
              {data.casterName}
            </div>
            <div
              className="text-[13.5px] leading-none mt-0.5 truncate font-bold"
              style={{
                color: !elementLit ? '#0a0704' : elSubColor,
                textShadow: !elementLit ? unlitDarkEdge : 'none',
                transition: litTextTransition,
              }}
            >
              {isWall ? 'STATIC WARD · ×1.35' : 'Projectile Cast'}
            </div>
          </div>
        </div>

        <div className="shrink-0 text-right leading-tight">
          <div className="flex items-center justify-end gap-1.5 font-px text-[8px]">
            <ElementPixelIcon element={data.element} className="w-3.5 h-3.5 shrink-0" />
            <span
              className={elementLit ? 'animate-card-text-element-ignite inline-block' : 'inline-block'}
              style={{
                color: !elementLit ? '#0a0704' : elHeroColor,
                textShadow: !elementLit ? unlitDarkEdge : elHeroGlow,
                transition: litTextTransition,
              }}
            >
              {vis.name}
            </span>
          </div>
          <div
            className="font-px text-[7px] whitespace-nowrap mt-0.5"
            style={{
              color: !elementLit
                ? '#0a0704'
                : data.shattered
                  ? isWall
                    ? '#b91c1c'
                    : '#fca5a5'
                  : elSubColor,
              textShadow: !elementLit ? unlitDarkEdge : 'none',
              transition: litTextTransition,
            }}
          >
            {data.shattered ? 'UNSTABLE' : crackMeta.label.toUpperCase()}
          </div>
        </div>
      </div>

      {/* Hero Phenomenon Name Plate */}
      <div className={`relative z-10 px-3.5 ${tabletopMode ? 'pt-2 pb-1.5' : 'pt-2.5 pb-2'} flex items-center justify-between gap-2 shrink-0`}>
        <h2
          className={`font-px ${
            tabletopMode ? 'text-[12.5px] sm:text-[14.5px]' : 'text-[13px] sm:text-[16px]'
          } leading-snug tracking-tight break-words origin-left ${
            elementLit ? 'animate-card-text-element-ignite' : ''
          }`}
          style={{
            color: !elementLit ? '#0a0704' : data.shattered ? (isWall ? '#b91c1c' : '#fca5a5') : elHeroColor,
            textShadow: !elementLit
              ? unlitDarkEdge
              : data.shattered
                ? isWall
                  ? '2px 2px 0 rgba(254,202,202,0.85)'
                  : '0 0 14px rgba(239,68,68,0.85), 2px 2px 0 #7f1d1d'
                : elHeroGlow,
            transition: litTextTransition,
          }}
        >
          {data.spellName}
        </h2>
        {isWall && (
          <span
            className={`shrink-0 font-px text-[6.5px] px-1.5 py-0.5 border-2 uppercase tracking-wider bg-[#faf3e2] ${
              elementLit ? 'animate-card-text-element-ignite' : ''
            }`}
            style={{
              borderColor: !elementLit ? '#0a0704' : staticTrimColor,
              color: !elementLit ? '#0a0704' : elHeroColor,
              boxShadow: !elementLit ? 'none' : `2px 2px 0 ${staticAccentMid}`,
              textShadow: !elementLit ? 'none' : elHeroGlow,
              transition: litTextTransition,
            }}
          >
            STATIC
          </span>
        )}
      </div>

      {/* Square Drawn-Glyph Box */}
      <div className="relative z-10 px-3.5 shrink-0">
        <div
          className={`relative mx-auto ${
            tabletopMode
              ? 'w-[228px] h-[228px]'
              : 'w-[min(76vw,264px,31dvh)] h-[min(76vw,264px,31dvh)]'
          } border-[3px] overflow-hidden ${
            isWall ? 'bg-[#faf3e2]' : 'border-[#c6984b] bg-[#0f0a06]'
          }`}
          style={
            isWall
              ? {
                  borderColor: '#1f150d',
                  boxShadow: `inset 0 0 0 2px ${staticAccentMid}, 0 0 0 2px ${staticTrimColor}`,
                }
              : undefined
          }
        >
          {/* Elemental 2D Ward Corner Brackets on Static Vellum Cards */}
          {isWall && (
            <>
              <span aria-hidden="true" className="pointer-events-none absolute top-1 left-1 w-3 h-3 border-t-[3px] border-l-[3px] z-20" style={{ borderColor: staticTrimColor }} />
              <span aria-hidden="true" className="pointer-events-none absolute top-1 right-1 w-3 h-3 border-t-[3px] border-r-[3px] z-20" style={{ borderColor: staticTrimColor }} />
              <span aria-hidden="true" className="pointer-events-none absolute bottom-1 left-1 w-3 h-3 border-b-[3px] border-l-[3px] z-20" style={{ borderColor: staticTrimColor }} />
              <span aria-hidden="true" className="pointer-events-none absolute bottom-1 right-1 w-3 h-3 border-b-[3px] border-r-[3px] z-20" style={{ borderColor: staticTrimColor }} />
            </>
          )}

          {/* Subtle 9-slot arcane guide mirroring SpellCard */}
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            viewBox="0 0 100 100"
            fill="none"
            aria-hidden="true"
          >
            <g stroke={isWall ? 'rgba(108,81,54,0.2)' : 'rgba(244,209,139,0.2)'} strokeWidth="1.2">
              <rect
                x="36"
                y="36"
                width="28"
                height="28"
                strokeDasharray="3 3"
                vectorEffect="non-scaling-stroke"
              />
              <rect x="46" y="6" width="8" height="8" vectorEffect="non-scaling-stroke" />
              <rect x="86" y="46" width="8" height="8" vectorEffect="non-scaling-stroke" />
              <rect x="46" y="86" width="8" height="8" vectorEffect="non-scaling-stroke" />
              <rect x="6" y="46" width="8" height="8" vectorEffect="non-scaling-stroke" />
              <path
                d="M16 19h6M19 16v6M78 19h6M81 16v6M16 81h6M19 78v6M78 81h6M81 78v6"
                vectorEffect="non-scaling-stroke"
              />
              <line
                x1="6"
                y1="50"
                x2="24"
                y2="50"
                stroke={isWall ? 'rgba(108,81,54,0.12)' : 'rgba(244,209,139,0.12)'}
                strokeDasharray="2 3"
                vectorEffect="non-scaling-stroke"
              />
              <line
                x1="76"
                y1="50"
                x2="94"
                y2="50"
                stroke={isWall ? 'rgba(108,81,54,0.12)' : 'rgba(244,209,139,0.12)'}
                strokeDasharray="2 3"
                vectorEffect="non-scaling-stroke"
              />
            </g>
          </svg>

          {hasStrokes ? (
            lightweightClone && glyphSnapshotUrl ? (
              <img
                src={glyphSnapshotUrl}
                alt=""
                aria-hidden="true"
                className="relative z-10 h-full w-full block object-contain"
              />
            ) : (
              <canvas
                ref={glyphCanvasRef}
                aria-label="Drawn spell glyph preview"
                className="relative z-10 h-full w-full block"
              />
            )
          ) : (
            <div className="relative z-10 h-full w-full flex items-center justify-center">
              <ElementPixelIcon element={data.element} className="w-16 h-16 opacity-25" />
            </div>
          )}
        </div>
      </div>

      {/* 2x2 Card Stats Grid */}
      <div
        className={`relative z-10 px-3.5 pt-2.5 mt-2.5 border-t-2 grid grid-cols-2 gap-x-3 gap-y-2 tabular-nums shrink-0 ${
          isWall ? 'border-[#8b7257]/30' : 'border-[#8b7257]/35'
        }`}
      >
        <div className="min-w-0">
          <div
            className="text-[13px] leading-none"
            style={{
              color: !elementLit ? '#0a0704' : isWall ? '#5a422d' : 'rgba(229,210,175,0.78)',
              textShadow: !elementLit ? unlitDarkEdge : 'none',
              transition: litTextTransition,
            }}
          >
            {isWall ? 'Guard Fortification' : 'Direct Impact'}
          </div>
          <div
            className={`font-px text-[13px] mt-1 origin-left ${elementLit ? 'animate-card-text-element-ignite' : ''}`}
            style={{
              color: !elementLit
                ? '#0a0704'
                : data.shattered
                  ? isWall
                    ? '#b91c1c'
                    : '#fca5a5'
                  : elHeroColor,
              textShadow: !elementLit ? unlitDarkEdge : elHeroGlow,
              transition: litTextTransition,
            }}
          >
            {data.shattered ? 'FAILED' : isWall ? `PWR ${data.clashPower}` : `${data.totalDamage} DMG`}
          </div>
        </div>

        <div className="min-w-0">
          <div
            className="text-[13px] leading-none"
            style={{
              color: !elementLit ? '#0a0704' : isWall ? '#5a422d' : 'rgba(229,210,175,0.78)',
              textShadow: !elementLit ? unlitDarkEdge : 'none',
              transition: litTextTransition,
            }}
          >
            Clash Power
          </div>
          <div
            className={`font-px text-[13px] mt-1 origin-left ${elementLit ? 'animate-card-text-element-ignite' : ''}`}
            style={{
              color: !elementLit ? '#0a0704' : elHeroColor,
              textShadow: !elementLit ? unlitDarkEdge : elHeroGlow,
              transition: litTextTransition,
            }}
          >
            {data.shattered ? '—' : `PWR ${data.clashPower}${isWall ? ' ×1.35' : ''}`}
          </div>
        </div>

        <div className="min-w-0">
          <div
            className="text-[13px] leading-none"
            style={{
              color: !elementLit ? '#0a0704' : isWall ? '#5a422d' : 'rgba(229,210,175,0.78)',
              textShadow: !elementLit ? unlitDarkEdge : 'none',
              transition: litTextTransition,
            }}
          >
            Form Config
          </div>
          <div
            className="font-px text-[9.5px] mt-1 leading-snug break-words"
            style={{
              color: !elementLit ? '#0a0704' : elSubColor,
              textShadow: !elementLit ? unlitDarkEdge : isWall ? 'none' : `0 0 8px ${vis.primaryColor}`,
              transition: litTextTransition,
            }}
          >
            {stage2Label ? `${stage1Label} → ${stage2Label}` : stage1Label}
          </div>
        </div>

        <div className="min-w-0">
          <div
            className="text-[13px] leading-none"
            style={{
              color: !elementLit ? '#0a0704' : isWall ? '#5a422d' : 'rgba(229,210,175,0.78)',
              textShadow: !elementLit ? unlitDarkEdge : 'none',
              transition: litTextTransition,
            }}
          >
            {isWall ? 'Stationary Rule' : 'Effects'}
          </div>
          <div
            className="text-[16px] mt-0.5 leading-tight truncate"
            style={{
              color: !elementLit ? '#0a0704' : elSubColor,
              textShadow: !elementLit ? unlitDarkEdge : isWall ? 'none' : `0 0 8px ${vis.primaryColor}`,
              transition: litTextTransition,
            }}
          >
            {isWall ? '1-Hit Block · 2 Rounds' : data.statusLabel}
          </div>
        </div>
      </div>

      {/* Stability Integrity Gauge Bar */}
      <div
        className={`relative z-10 px-3.5 pt-2 mt-2 pb-3 border-t-2 space-y-1 tabular-nums shrink-0 ${
          isWall ? 'border-[#8b7257]/25' : 'border-[#8b7257]/30'
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-[14px]">
          <span
            className="font-px text-[7.5px] whitespace-nowrap"
            style={{
              color: !elementLit ? '#0a0704' : isWall ? '#1f150d' : '#fbf4e4',
              textShadow: !elementLit ? unlitDarkEdge : 'none',
              transition: litTextTransition,
            }}
          >
            STABILITY {data.requiredStability}% ·{' '}
            <span
              style={{
                color: !elementLit
                  ? '#0a0704'
                  : data.shattered
                    ? isWall
                      ? '#b91c1c'
                      : '#fca5a5'
                    : tierColor,
                transition: litTextTransition,
              }}
            >
              {data.shattered ? 'FAILED' : crackMeta.label}
            </span>
          </span>
          <span
            className="whitespace-nowrap"
            style={{
              color: !elementLit
                ? '#0a0704'
                : data.shattered
                  ? isWall
                    ? '#b91c1c'
                    : '#fca5a5'
                  : isWall
                    ? '#5a422d'
                    : '#e5d2af',
              textShadow: !elementLit ? unlitDarkEdge : 'none',
              transition: litTextTransition,
            }}
          >
            {data.shattered
              ? `Roll ${data.roll.toFixed(1)} > ${data.requiredStability}%`
              : `Roll ${data.roll.toFixed(1)} ≤ ${data.requiredStability}%`}
          </span>
        </div>

        <div className="grid grid-cols-10 gap-1" aria-label={`Stability ${data.requiredStability}%`}>
          {Array.from({ length: 10 }, (_, idx) => {
            const active = idx < filledSegments;
            const segBg = data.shattered
              ? '#ef4444'
              : crackMeta.tier === 'fragile'
                ? '#ef4444'
                : crackMeta.tier === 'fractured'
                  ? '#f59e0b'
                  : '#22c55e';
            return (
              <div
                key={idx}
                className={`h-2.5 border ${isWall ? 'border-[#1f150d]/75' : 'border-[#8b7257]/80'}`}
                style={{
                  backgroundColor: active
                    ? segBg
                    : isWall
                      ? '#e5d2af'
                      : 'rgba(15,10,6,0.65)',
                }}
              />
            );
          })}
        </div>
      </div>

      {/* Optional Compact Footer */}
      {showFooter && (
        <div
          className={`relative z-10 px-3.5 py-2 border-t text-center text-[15px] tabular-nums shrink-0 ${
            isWall ? 'border-[#8b7257]/30 text-[#1f150d]' : 'border-[#8b7257]/35 text-[#fbf4e4]'
          }`}
        >
          {footerContent}
        </div>
      )}

      {/* Optional Bottom progress bar */}
      {showProgressBar && (
        <div
          className={`relative z-10 h-[4px] w-full shrink-0 ${
            isWall ? 'bg-[#e5d2af]' : 'bg-[#0f0a06]'
          }`}
        >
          <div
            className="h-full transition-[width] duration-150 ease-linear"
            style={{
              width: `${progressPct}%`,
              backgroundColor: progressColor,
            }}
          />
        </div>
      )}
    </div>
  );
};

export const PhenoFlashOverlay: React.FC<PhenoFlashOverlayProps> = ({
  data,
  maxDurationSec = 6,
  canDismiss = true,
  unlockDelaySec = 0,
  externalLockSecondsLeft,
  externalLockTotalSec,
  deferHideUntilCleared = false,
  waitingForCasterName,
  onDismiss,
}) => {
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [exitDir, setExitDir] = useState<null | -1 | 1>(null);
  const [releasing, setReleasing] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(maxDurationSec);
  const [localLockSecondsLeft, setLocalLockSecondsLeft] = useState(
    Math.max(0, Math.ceil(unlockDelaySec)),
  );

  const dragStartRef = useRef<{ x: number; time: number; pointerId: number } | null>(null);
  const openedAtRef = useRef<number>(0);
  const dismissedRef = useRef(false);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  const useExternalLock = externalLockSecondsLeft !== undefined;
  const lockSecondsLeft = useExternalLock
    ? Math.max(0, Math.ceil(externalLockSecondsLeft))
    : localLockSecondsLeft;
  const lockTotalSec = useExternalLock
    ? Math.max(1, externalLockTotalSec ?? 6)
    : Math.max(0, unlockDelaySec);

  const hasTimer = maxDurationSec > 0;
  const isInteractiveNow = canDismiss && lockSecondsLeft <= 0 && !releasing;

  useEffect(() => {
    if (useExternalLock && lockSecondsLeft > 0 && releasing) {
      setReleasing(false);
      dismissedRef.current = false;
      setDragX(0);
      setExitDir(null);
    }
  }, [useExternalLock, lockSecondsLeft, releasing]);

  const triggerDismiss = useCallback(
    (dir: -1 | 1 = 1) => {
      if (dismissedRef.current) return;
      dismissedRef.current = true;
      setDragging(false);
      if (deferHideUntilCleared) {
        setDragX(0);
        setReleasing(true);
        onDismissRef.current();
        return;
      }
      setExitDir(dir);
      window.setTimeout(() => {
        onDismissRef.current();
      }, 200);
    },
    [deferHideUntilCleared],
  );

  useEffect(() => {
    if (!data) {
      dismissedRef.current = false;
      dragStartRef.current = null;
      setDragX(0);
      setDragging(false);
      setExitDir(null);
      setReleasing(false);
      return;
    }
    dismissedRef.current = false;
    dragStartRef.current = null;
    openedAtRef.current = performance.now();
    setDragX(0);
    setDragging(false);
    setExitDir(null);
    setReleasing(false);
    setSecondsLeft(maxDurationSec);
    setLocalLockSecondsLeft(Math.max(0, Math.ceil(unlockDelaySec)));

    const startMs = Date.now();
    const needsLocalLockTick = !useExternalLock && unlockDelaySec > 0;
    const needsTick = maxDurationSec > 0 || needsLocalLockTick;
    if (!needsTick) return;

    const intervalId = window.setInterval(() => {
      const elapsedSec = (Date.now() - startMs) / 1000;
      if (needsLocalLockTick) {
        setLocalLockSecondsLeft(Math.max(0, Math.ceil(unlockDelaySec - elapsedSec)));
      }
      if (maxDurationSec > 0) {
        const rem = Math.max(0, Math.ceil(maxDurationSec - elapsedSec));
        setSecondsLeft(rem);
        if (elapsedSec >= maxDurationSec) {
          window.clearInterval(intervalId);
          triggerDismiss(1);
        }
      } else if (needsLocalLockTick && elapsedSec >= unlockDelaySec) {
        window.clearInterval(intervalId);
      }
    }, 150);

    return () => window.clearInterval(intervalId);
  }, [data?.id, maxDurationSec, unlockDelaySec, useExternalLock, triggerDismiss]);

  useEffect(() => {
    if (!data || !isInteractiveNow) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
        e.preventDefault();
        triggerDismiss(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        triggerDismiss(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [data, isInteractiveNow, triggerDismiss]);

  if (!data) return null;

  const vis = ELEMENT_VISUALS[data.element];
  const timeProgressPct = hasTimer
    ? Math.max(0, Math.min(100, (secondsLeft / maxDurationSec) * 100))
    : lockTotalSec > 0
      ? Math.max(0, Math.min(100, ((lockTotalSec - lockSecondsLeft) / lockTotalSec) * 100))
      : 100;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isInteractiveNow || dismissedRef.current) return;
    if (performance.now() - openedAtRef.current < 260) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { x: e.clientX, time: performance.now(), pointerId: e.pointerId };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    if (!start || !isInteractiveNow || dismissedRef.current) return;
    setDragX(e.clientX - start.x);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    if (!start || dismissedRef.current) return;
    dragStartRef.current = null;
    setDragging(false);
    if (!isInteractiveNow) {
      setDragX(0);
      return;
    }

    const dx = e.clientX - start.x;
    const dt = Math.max(16, performance.now() - start.time);
    const velocity = Math.abs(dx) / dt;

    if (
      Math.abs(dx) >= SWIPE_DISMISS_PX ||
      (Math.abs(dx) >= 36 && velocity >= SWIPE_VELOCITY_PX_PER_MS) ||
      (Math.abs(dx) < 12 && dt < 320)
    ) {
      triggerDismiss(dx < -12 ? -1 : 1);
    } else {
      setDragX(0);
    }
  };

  const cardTransform =
    exitDir !== null
      ? `translateX(${exitDir * 125}%) rotate(${exitDir * 6}deg)`
      : `translateX(${dragX}px) rotate(${(dragX * 0.025).toFixed(2)}deg)`;

  const cardOpacity =
    exitDir !== null ? 0 : Math.max(0.35, 1 - Math.abs(dragX) / 420);

  return (
    <div
      key={data.id}
      role="dialog"
      aria-modal="true"
      aria-label={`Phenomenon Preview: ${data.spellName}`}
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden p-3 select-none"
    >
      <div
        className="absolute inset-0 bg-[#14100c]/60 transition-opacity duration-150 ease-out"
        style={{ opacity: exitDir !== null ? 0 : 1 }}
        onClick={() => {
          if (isInteractiveNow && performance.now() - openedAtRef.current >= 260) {
            triggerDismiss(1);
          }
        }}
      />

      <PhenoPreviewCard
        data={data}
        showFooter
        footerContent={
          !canDismiss ? (
            <span className="text-white/80">
              {lockSecondsLeft > 0
                ? `Inspect spell · Unlocks in ${lockSecondsLeft}s`
                : `Waiting for ${waitingForCasterName ?? data.casterName} to swipe…`}
            </span>
          ) : releasing ? (
            <span className="font-px text-[8.5px] text-[#86efac]">Unleashing…</span>
          ) : lockSecondsLeft > 0 ? (
            <span className="text-[#fde047]">Locked · Swipe in {lockSecondsLeft}s</span>
          ) : (
            <span className="font-px text-[8.5px] text-[#86efac] tracking-wide">
              {hasTimer ? `← Swipe to unleash · ${secondsLeft}s →` : '← Swipe to unleash →'}
            </span>
          )
        }
        showProgressBar={hasTimer || (lockTotalSec > 0 && lockSecondsLeft > 0)}
        progressPct={timeProgressPct}
        progressColor={hasTimer ? vis.secondaryColor : '#fde047'}
        className={`animate-pheno-enter ${
          !isInteractiveNow ? 'cursor-default' : dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        style={{
          transform: cardTransform,
          opacity: cardOpacity,
          transition: dragging
            ? 'none'
            : 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1), opacity 220ms ease-out',
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      />
    </div>
  );
};
