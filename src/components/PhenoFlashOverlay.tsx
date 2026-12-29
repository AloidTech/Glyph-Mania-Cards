import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ELEMENT_VISUALS,
  FORM_SPECS,
  getStabilityCrackMeta,
} from '../engine/sigilRegistry';
import type { ElementId, FormKey, MovementMode, Stroke } from '../engine/types';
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

  // Crisp primary glyph stroke (dark ink on pure white Stationary cards, white on dark Projectile cards)
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = lightSurface ? '#111111' : '#ffffff';
  ctx.fillStyle = lightSurface ? '#111111' : '#ffffff';
  ctx.lineWidth = baseWidth;
  traceAll();
  ctx.restore();
}

/**
 * Normal Drafting Card Face used as the starting visual before morphing into PhenoPreviewCard
 * when a player slams a card onto the duel tabletop.
 */
export const NormalDraftCardFace: React.FC<{
  data: PhenoFlashData;
  tabletopMode?: boolean;
  className?: string;
  style?: React.CSSProperties;
}> = ({ data, tabletopMode = false, className = '', style }) => {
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
    ctx.strokeStyle = '#111111';
    ctx.fillStyle = '#111111';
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

  return (
    <div
      className={`relative ${
        tabletopMode ? 'w-[336px]' : 'w-[min(90vw,356px)]'
      } flex flex-col border-[4px] overflow-hidden select-none ${
        isWall
          ? 'border-[#111] bg-white text-[#111]'
          : isCrimsonCaster
            ? 'border-[#991b1b] bg-[#fff5f5] text-[#111]'
            : 'border-[#1e3a8a] bg-[#eff6ff] text-[#111]'
      } ${className}`}
      style={{
        boxShadow: isWall
          ? '0 0 0 3px #111, 0 5px 0 #d4d4d8, 0 8px 0 #09090b'
          : isCrimsonCaster
            ? '0 0 0 3px #111, 0 5px 0 #991b1b, 0 8px 0 #09090b'
            : '0 0 0 3px #111, 0 5px 0 #1e3a8a, 0 8px 0 #09090b',
        ...style,
      }}
    >
      <StabilityCrackOverlay
        stabilityPercent={data.requiredStability}
        variant="card"
        inverted={false}
        protectDrawingArea
      />

      {/* Normal Drafting Card Header */}
      <div
        className={`relative z-10 border-b-[3px] px-3 py-2 flex items-center justify-between gap-2 shrink-0 ${
          isWall
            ? 'border-[#111] bg-white text-[#111]'
            : isCrimsonCaster
              ? 'border-[#7f1d1d] bg-[#d62828] text-white'
              : 'border-[#1e3a8a] bg-[#1d4ed8] text-white'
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

      {/* Normal White Drawing Pad */}
      <div className="relative z-10 p-3 pb-2 shrink-0">
        <div
          className={`relative mx-auto ${
            tabletopMode
              ? 'w-[228px] h-[228px]'
              : 'w-[min(76vw,264px,31dvh)] h-[min(76vw,264px,31dvh)]'
          } border-[3px] bg-white overflow-hidden ${
            isWall ? 'border-[#111]' : isCrimsonCaster ? 'border-[#7f1d1d]' : 'border-[#1e3a8a]'
          }`}
        >
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            viewBox="0 0 100 100"
            fill="none"
            aria-hidden="true"
          >
            <g stroke="rgba(17,17,17,0.16)" strokeWidth="1.2">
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
            isWall ? 'border-[#111]' : isCrimsonCaster ? 'border-[#7f1d1d]' : 'border-[#1e3a8a]'
          }`}
        >
          <div
            className={`px-2.5 py-1.5 flex items-center justify-between gap-2 border-b-[2px] ${
              isWall
                ? 'border-[#111] bg-[#111] text-white'
                : isCrimsonCaster
                  ? 'border-[#7f1d1d] bg-[#991b1b] text-white'
                  : 'border-[#1e3a8a] bg-[#1d4ed8] text-white'
            }`}
          >
            <span className="flex items-center gap-1.5 font-px text-[8px] tracking-wider">
              {isWall ? <StationaryModeIcon className="w-4 h-4 bg-white p-0.5" /> : <ProjectileModeIcon className="w-4 h-4 bg-white p-0.5" />}
              <span>{isWall ? 'STATIONARY' : 'PROJECTILE'}</span>
            </span>
            <span className="font-px text-[7px] opacity-85">CASTING…</span>
          </div>
          <div className="px-2.5 py-2 flex items-center justify-between gap-2 bg-white">
            <div className="flex items-start gap-3">
              <div className="flex flex-col">
                <span className="text-[12.5px] leading-none text-[#52525b]">1st Form</span>
                <span className="font-px text-[8.5px] mt-1 text-[#111]">{stage1Label}</span>
              </div>
              <div className="flex flex-col">
                <span className="text-[12.5px] leading-none text-[#52525b]">2nd Form</span>
                <span className="font-px text-[8.5px] mt-1 text-[#111]">{stage2Label ?? '—'}</span>
              </div>
            </div>
            <div className="text-right leading-tight">
              <div className="font-px text-[8.5px] text-[#15803d]">SOLID</div>
              <div className="text-[13.5px] text-[#444] tabular-nums">
                <strong style={{ color: crackMeta.color }}>{data.requiredStability}%</strong>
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
  const isCrimsonCaster = (data.casterSeat ?? 0) === 0;
  const playerTintColor = isCrimsonCaster ? '#d62828' : '#1d4ed8';
  const staticTrimColor = data.shattered ? '#dc2626' : vis.primaryColor;
  const staticAccentSoft = data.shattered ? '#fef2f2' : `color-mix(in srgb, ${vis.primaryColor} 12%, #ffffff)`;
  const staticAccentMid = data.shattered ? '#fecaca' : `color-mix(in srgb, ${vis.primaryColor} 28%, #ffffff)`;
  const filledSegments = Math.max(1, Math.min(10, Math.round(data.requiredStability / 10)));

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
      } flex flex-col border-[4px] ${
        isWall
          ? 'border-[#111] bg-gradient-to-b from-white via-[#fcfdff] to-[#f1f5f9] text-[#111]'
          : `border-white ${isCrimsonCaster ? 'bg-[#1a0d10]' : 'bg-[#0d1526]'} text-white`
      } overflow-hidden touch-none select-none ${className}`}
      style={{
        boxShadow: isWall
          ? tabletopMode
            ? `0 0 0 3px ${staticTrimColor}, 0 0 0 6px #111, 0 8px 0 ${data.shattered ? '#991b1b' : '#cbd5e1'}, 0 11px 0 #09090b`
            : `0 0 0 3px ${staticTrimColor}, 0 0 0 6px #111, 9px 9px 0 ${data.shattered ? '#d62828' : '#111'}`
          : tabletopMode
            ? `0 0 0 3px #111, 0 5px 0 ${data.shattered ? '#991b1b' : playerTintColor}, 0 8px 0 #09090b`
            : `0 0 0 4px #111, 8px 8px 0 ${data.shattered ? '#d62828' : playerTintColor}`,
        ...style,
      }}
    >
      {/* Subtle porcelain diamond-ward lattice watermark exclusive to White Static Cards */}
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

      {/* Top colored pixel accent stripe (Elemental prism trim on White Static cards; Player hue on Projectile cards) */}
      {isWall ? (
        <div className="relative z-10 flex h-[6px] w-full shrink-0 border-b border-[#111]/40">
          <div className="flex-1" style={{ backgroundColor: staticTrimColor }} />
          <div className="w-16" style={{ backgroundColor: vis.secondaryColor }} />
          <div className="flex-1" style={{ backgroundColor: staticTrimColor }} />
        </div>
      ) : (
        <div
          className="h-[5px] w-full shrink-0"
          style={{ backgroundColor: data.shattered ? '#d62828' : playerTintColor }}
        />
      )}

      {/* Card Header Strip (Caster · Mode | Element · Stability Tier) */}
      <div
        className={`relative z-10 border-b-[3px] px-3 py-2 flex items-center justify-between gap-2 shrink-0 ${
          isWall
            ? 'border-[#111] text-[#111]'
            : `border-white/85 ${isCrimsonCaster ? 'bg-[#2b1014]' : 'bg-[#12203f]'} text-white`
        }`}
        style={
          isWall
            ? {
                background: `linear-gradient(90deg, ${staticAccentSoft} 0%, #ffffff 52%, ${staticAccentSoft} 100%)`,
              }
            : undefined
        }
      >
        <div className="flex items-center gap-2 min-w-0">
          <div
            className="shrink-0 w-7 h-7 border-2 flex items-center justify-center bg-white"
            style={{
              borderColor: isWall ? staticTrimColor : '#ffffff',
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
              className={`font-px text-[8px] truncate ${isWall ? 'text-[#111]' : 'text-white'}`}
            >
              {data.isCounter ? 'COUNTER · ' : ''}
              {data.casterName}
            </div>
            <div
              className={`text-[13.5px] leading-none mt-0.5 truncate font-bold ${
                isWall ? '' : 'text-white/75 font-normal'
              }`}
              style={isWall ? { color: staticTrimColor } : undefined}
            >
              {isWall ? 'STATIC WARD · ×1.35' : 'Projectile Cast'}
            </div>
          </div>
        </div>

        <div className="shrink-0 text-right leading-tight">
          <div
            className={`flex items-center justify-end gap-1.5 font-px text-[8px] ${
              isWall ? 'text-[#111]' : 'text-white'
            }`}
          >
            <ElementPixelIcon element={data.element} className="w-3.5 h-3.5 shrink-0" />
            <span style={isWall ? { color: staticTrimColor } : undefined}>{vis.name}</span>
          </div>
          <div
            className="font-px text-[7px] whitespace-nowrap mt-0.5"
            style={{ color: data.shattered ? (isWall ? '#b91c1c' : '#fca5a5') : tierColor }}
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
          } leading-snug tracking-tight break-words ${isWall ? 'text-[#111]' : 'text-white'}`}
          style={{
            textShadow: isWall
              ? `2px 2px 0 ${staticAccentMid}`
              : `3px 3px 0 ${data.shattered ? '#d62828' : vis.primaryColor}`,
          }}
        >
          {data.spellName}
        </h2>
        {isWall && (
          <span
            className="shrink-0 font-px text-[6.5px] px-1.5 py-0.5 border-2 uppercase tracking-wider bg-white"
            style={{
              borderColor: staticTrimColor,
              color: staticTrimColor,
              boxShadow: `2px 2px 0 ${staticAccentMid}`,
            }}
          >
            STATIC
          </span>
        )}
      </div>

      {/* Square Drawn-Glyph Box (pure radiant white with elemental corner brackets for Stationary; inverted dark for Projectile) */}
      <div className="relative z-10 px-3.5 shrink-0">
        <div
          className={`relative mx-auto ${
            tabletopMode
              ? 'w-[228px] h-[228px]'
              : 'w-[min(76vw,264px,31dvh)] h-[min(76vw,264px,31dvh)]'
          } border-[3px] overflow-hidden ${
            isWall ? 'bg-white' : 'border-white bg-[#09090b]'
          }`}
          style={
            isWall
              ? {
                  borderColor: '#111111',
                  boxShadow: `inset 0 0 0 2px ${staticAccentMid}, 0 0 0 2px ${staticTrimColor}`,
                }
              : undefined
          }
        >
          {/* Elemental 2D Ward Corner Brackets on Static White Cards */}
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
            <g stroke={isWall ? 'rgba(17,17,17,0.18)' : 'rgba(255,255,255,0.16)'} strokeWidth="1.2">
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
                stroke={isWall ? 'rgba(17,17,17,0.1)' : 'rgba(255,255,255,0.09)'}
                strokeDasharray="2 3"
                vectorEffect="non-scaling-stroke"
              />
              <line
                x1="76"
                y1="50"
                x2="94"
                y2="50"
                stroke={isWall ? 'rgba(17,17,17,0.1)' : 'rgba(255,255,255,0.09)'}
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
          isWall ? 'border-[#111]/20' : 'border-white/25'
        }`}
      >
        <div className="min-w-0">
          <div className={`text-[13px] leading-none ${isWall ? 'text-[#52525b]' : 'text-white/65'}`}>
            {isWall ? 'Guard Fortification' : 'Direct Impact'}
          </div>
          <div
            className="font-px text-[13px] mt-1"
            style={{
              color: data.shattered
                ? isWall
                  ? '#b91c1c'
                  : '#fca5a5'
                : isWall
                  ? staticTrimColor
                  : vis.palette[2] ?? '#fde047',
            }}
          >
            {data.shattered ? 'FAILED' : isWall ? `PWR ${data.clashPower}` : `${data.totalDamage} DMG`}
          </div>
        </div>

        <div className="min-w-0">
          <div className={`text-[13px] leading-none ${isWall ? 'text-[#52525b]' : 'text-white/65'}`}>
            Clash Power
          </div>
          <div
            className={`font-px text-[13px] mt-1 ${isWall ? '' : 'text-[#fde047]'}`}
            style={isWall ? { color: '#111111', textShadow: `1.5px 1.5px 0 ${staticAccentMid}` } : undefined}
          >
            {data.shattered ? '—' : `PWR ${data.clashPower}${isWall ? ' ×1.35' : ''}`}
          </div>
        </div>

        <div className="min-w-0">
          <div className={`text-[13px] leading-none ${isWall ? 'text-[#52525b]' : 'text-white/65'}`}>
            Form Config
          </div>
          <div
            className={`font-px text-[9.5px] mt-1 leading-snug break-words ${
              isWall ? 'text-[#111]' : 'text-white'
            }`}
          >
            {stage2Label ? `${stage1Label} → ${stage2Label}` : stage1Label}
          </div>
        </div>

        <div className="min-w-0">
          <div className={`text-[13px] leading-none ${isWall ? 'text-[#52525b]' : 'text-white/65'}`}>
            {isWall ? 'Stationary Rule' : 'Effects'}
          </div>
          <div
            className={`text-[16px] mt-0.5 leading-tight truncate ${
              isWall ? 'text-[#111]' : 'text-white'
            }`}
          >
            {isWall ? '1-Hit Block · 2 Rounds' : data.statusLabel}
          </div>
        </div>
      </div>

      {/* Stability Integrity Gauge Bar */}
      <div
        className={`relative z-10 px-3.5 pt-2 mt-2 pb-2.5 border-t-2 space-y-1 tabular-nums shrink-0 ${
          isWall ? 'border-[#111]/15' : 'border-white/20'
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-[14px]">
          <span
            className={`font-px text-[7.5px] whitespace-nowrap ${
              isWall ? 'text-[#111]' : 'text-white'
            }`}
          >
            STABILITY {data.requiredStability}% ·{' '}
            <span style={{ color: data.shattered ? (isWall ? '#b91c1c' : '#fca5a5') : tierColor }}>
              {data.shattered ? 'FAILED' : crackMeta.label}
            </span>
          </span>
          <span
            className="whitespace-nowrap"
            style={{
              color: data.shattered
                ? isWall
                  ? '#b91c1c'
                  : '#fca5a5'
                : isWall
                  ? '#52525b'
                  : 'rgba(255,255,255,0.8)',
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
                className={`h-2.5 border ${isWall ? 'border-[#111]/75' : 'border-white/65'}`}
                style={{
                  backgroundColor: active
                    ? segBg
                    : isWall
                      ? '#f4f4f5'
                      : 'rgba(255,255,255,0.14)',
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
            isWall ? 'border-[#111]/15 text-[#111]' : 'border-white/20 text-white'
          }`}
        >
          {footerContent}
        </div>
      )}

      {/* Optional Bottom progress bar */}
      {showProgressBar && (
        <div
          className={`relative z-10 h-[4px] w-full shrink-0 ${
            isWall ? 'bg-[#e4e4e7]' : 'bg-white/15'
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
        className="absolute inset-0 bg-[#111]/45 transition-opacity duration-150 ease-out"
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
