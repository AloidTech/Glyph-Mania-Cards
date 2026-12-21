import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ELEMENT_VISUALS,
  FORM_SPECS,
  getStabilityCrackMeta,
} from '../engine/sigilRegistry';
import type { ElementId, FormKey, MovementMode } from '../engine/types';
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
  /** Server-authoritative total lock seconds (e.g. 10) for progress bar calculation. */
  externalLockTotalSec?: number;
  /** When true (online mode), keep overlay visible in "Unleashing…" state until server clears `data`. */
  deferHideUntilCleared?: boolean;
  /** Display name of the caster when waiting in read-only mode. */
  waitingForCasterName?: string;
  onDismiss: () => void;
}

const SWIPE_DISMISS_PX = 90;
const SWIPE_VELOCITY_PX_PER_MS = 0.55;

export const PhenoFlashOverlay: React.FC<PhenoFlashOverlayProps> = ({
  data,
  maxDurationSec = 60,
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
    ? Math.max(1, externalLockTotalSec ?? 10)
    : Math.max(0, unlockDelaySec);

  const hasTimer = maxDurationSec > 0;
  const isInteractiveNow = canDismiss && lockSecondsLeft <= 0 && !releasing;

  // If server tells us the lock is still active after an optimistic release attempt, restore interactivity cleanly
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
        // Online mode: keep card centered in "Unleashing…" state until server broadcasts match:preview-released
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

  // Reset swipe state, optional local caster unlock countdown, and optional max-duration countdown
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

  // Allow keyboard swipe/dismiss ONLY when interactive & unlocked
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
  const isWall = data.isWall || data.mode === 'STATIONARY';
  const stage1Label =
    data.stage1Form === 'base' ? 'Dash' : FORM_SPECS[data.stage1Form].displayLabel;
  const stage2Label = data.stage2Form ? FORM_SPECS[data.stage2Form].displayLabel : null;
  const crackMeta = getStabilityCrackMeta(data.requiredStability);
  const filledSegments = Math.max(1, Math.min(10, Math.round(data.requiredStability / 10)));
  const timeProgressPct = hasTimer
    ? Math.max(0, Math.min(100, (secondsLeft / maxDurationSec) * 100))
    : lockTotalSec > 0
      ? Math.max(0, Math.min(100, ((lockTotalSec - lockSecondsLeft) / lockTotalSec) * 100))
      : 100;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isInteractiveNow || dismissedRef.current) return;
    if (performance.now() - openedAtRef.current < 260) return;
    // Let dedicated dismiss button handle its own click cleanly
    if ((e.target as HTMLElement).closest('button')) return;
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

    // Swipe OR crisp click/tap anywhere on the preview card dismisses it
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
      {/* Translucent backdrop scrim — clicking scrim continues only when interactive & unlocked */}
      <div
        className="absolute inset-0 bg-[#111]/45"
        onClick={() => {
          if (isInteractiveNow && performance.now() - openedAtRef.current >= 260) {
            triggerDismiss(1);
          }
        }}
      />

      {/* Phenomenon Preview Card */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        className={`animate-pheno-enter relative w-[min(96vw,840px)] border-y-[6px] border-x-[4px] border-white bg-[#111]/94 backdrop-blur-[2px] text-white px-5 py-5 sm:px-7 sm:py-6 overflow-hidden touch-pan-y ${
          !isInteractiveNow ? 'cursor-default' : dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        style={{
          boxShadow: `0 0 0 4px #111, 10px 10px 0 ${data.isCounter ? '#f59e0b' : vis.primaryColor}`,
          transform: cardTransform,
          opacity: cardOpacity,
          transition: dragging
            ? 'none'
            : 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1), opacity 220ms ease-out',
        }}
      >
        {/* Progressive Stability Cracks overlaid across the preview banner */}
        <StabilityCrackOverlay stabilityPercent={data.requiredStability} variant="banner" />

        {/* Top & bottom colored pixel accent stripes */}
        <div
          className="absolute top-0 left-0 right-0 h-[6px]"
          style={{ backgroundColor: data.isCounter ? '#f59e0b' : vis.primaryColor }}
        />

        {/* Eyebrow: Caster · Element · Mode */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 text-[17px] sm:text-[19px] text-white/85">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="shrink-0 w-9 h-9 border-2 border-white bg-white flex items-center justify-center">
              {isWall ? (
                <StationaryModeIcon className="w-6 h-6" />
              ) : (
                <ProjectileModeIcon className="w-6 h-6" />
              )}
            </div>
            <ElementPixelIcon element={data.element} className="w-5 h-5 shrink-0" />
            <span className="truncate">
              {data.isCounter ? 'COUNTER · ' : ''}
              {data.casterName} · {vis.name} ·{' '}
              {isWall ? 'Stationary Guard (×1.35 Clash)' : 'Projectile Cast'}
            </span>
          </div>
          <span
            className="font-px text-[9px] whitespace-nowrap"
            style={{
              color:
                crackMeta.tier === 'fragile'
                  ? '#fca5a5'
                  : crackMeta.tier === 'fractured'
                    ? '#fde047'
                    : '#86efac',
            }}
          >
            {crackMeta.label.toUpperCase()}
          </span>
        </div>

        {/* BIG Hero Phenomenon Name generated from the glyph config */}
        <div className="relative z-10 mt-3 mb-4">
          <h2
            className="font-px text-[20px] sm:text-[28px] md:text-[34px] leading-snug tracking-tight text-white break-words"
            style={{
              textShadow: `4px 4px 0 ${vis.primaryColor}`,
            }}
          >
            {data.spellName}
          </h2>
        </div>

        {/* Full Stats Bar including Clash Power so the opponent can immediately plan their Counter */}
        <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-3 border-t-2 border-white/30 pt-3.5 tabular-nums">
          <div>
            <div className="text-[15px] text-white/70 leading-none">
              {isWall ? 'Guard Fortification' : 'Direct Impact'}
            </div>
            <div
              className="font-px text-[15px] sm:text-[17px] mt-1.5"
              style={{ color: isWall ? '#93c5fd' : vis.palette[2] ?? '#fde047' }}
            >
              {isWall ? `PWR ${data.clashPower}` : `${data.totalDamage} DMG`}
            </div>
          </div>

          <div>
            <div className="text-[15px] text-white/70 leading-none">Clash Power</div>
            <div className="font-px text-[15px] sm:text-[17px] mt-1.5 text-[#fde047]">
              PWR {data.clashPower}
              {isWall ? ' ×1.35' : ''}
            </div>
          </div>

          <div>
            <div className="text-[15px] text-white/70 leading-none">Form Config</div>
            <div className="font-px text-[11px] sm:text-[12px] mt-1.5 text-white leading-snug">
              {stage2Label ? `${stage1Label} → ${stage2Label}` : stage1Label}
            </div>
          </div>

          <div>
            <div className="text-[15px] text-white/70 leading-none">
              {isWall ? 'Stationary Rule' : 'Effects'}
            </div>
            <div className="text-[18px] mt-0.5 text-white truncate">
              {isWall ? 'Nullify Only (1 Block)' : data.statusLabel}
            </div>
          </div>
        </div>

        {/* Bottom Stability Integrity Gauge Bar */}
        <div className="relative z-10 mt-3.5 pt-3 border-t-2 border-white/25 space-y-1.5 tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[16px]">
            <span className="font-px text-[9px] text-white">
              STABILITY {data.requiredStability}% ·{' '}
              <span
                style={{
                  color:
                    crackMeta.tier === 'fragile'
                      ? '#fca5a5'
                      : crackMeta.tier === 'fractured'
                        ? '#fde047'
                        : '#86efac',
                }}
              >
                {crackMeta.label}
              </span>
            </span>
            <span className="text-white/80">
              Cast Roll {data.roll.toFixed(1)} ≤ {data.requiredStability}%
            </span>
          </div>

          <div className="grid grid-cols-10 gap-1" aria-label={`Stability ${data.requiredStability}%`}>
            {Array.from({ length: 10 }, (_, idx) => {
              const active = idx < filledSegments;
              const segBg =
                crackMeta.tier === 'fragile'
                  ? '#ef4444'
                  : crackMeta.tier === 'fractured'
                    ? '#f59e0b'
                    : '#22c55e';
              return (
                <div
                  key={idx}
                  className="h-2.5 border border-white/60"
                  style={{
                    backgroundColor: active ? segBg : 'rgba(255,255,255,0.12)',
                  }}
                />
              );
            })}
          </div>
        </div>

        {/* Swipe-to-Dismiss Action Bar */}
        <div className="relative z-10 mt-3.5 pt-2.5 border-t border-white/20 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 text-[16px] text-white/85">
            {!canDismiss ? (
              <>
                <span className="truncate block">
                  Study {data.isCounter ? 'counter' : 'incoming'} spell stats —{' '}
                  {waitingForCasterName ?? data.casterName} controls launch
                </span>
                <span className="text-[14px] text-[#fde047] tabular-nums">
                  {lockSecondsLeft > 0
                    ? `Reading lock: ${lockSecondsLeft}s remaining · Timer paused`
                    : `Lock complete — waiting for ${waitingForCasterName ?? data.casterName} to swipe & unleash…`}
                </span>
              </>
            ) : releasing ? (
              <>
                <span className="truncate block text-[#86efac]">
                  Unleashing spell for both mages…
                </span>
                <span className="text-[14px] text-white/70">
                  Syncing arena playback with server
                </span>
              </>
            ) : lockSecondsLeft > 0 ? (
              <>
                <span className="truncate block">
                  Reading lock — giving {data.opponentName ?? 'opponent'} time to inspect your spell…
                </span>
                <span className="text-[14px] text-[#fde047] tabular-nums">
                  Swipe unlocks in {lockSecondsLeft}s · Timer paused
                </span>
              </>
            ) : (
              <>
                <span>Swipe card or click anywhere to unleash for both mages</span>
                {hasTimer ? (
                  <span className="block text-[14px] text-white/60 tabular-nums">
                    Auto-closes in {secondsLeft}s
                  </span>
                ) : (
                  <span className="block text-[14px] text-[#86efac]">
                    Unlocked — swipe or click whenever ready
                  </span>
                )}
              </>
            )}
          </div>

          {canDismiss ? (
            <button
              type="button"
              disabled={!isInteractiveNow}
              onClick={() => {
                if (isInteractiveNow) triggerDismiss(1);
              }}
              className={`pixel-btn text-[8.5px] min-h-[40px] px-3.5 whitespace-nowrap shrink-0 tabular-nums ${
                isInteractiveNow
                  ? 'bg-white text-[#111] hover:bg-[#f4f4f5] cursor-pointer'
                  : 'bg-[#27272a] text-white/65 border-white/40 cursor-not-allowed'
              }`}
            >
              {releasing
                ? 'Unleashing…'
                : lockSecondsLeft > 0
                  ? `Locked ${lockSecondsLeft}s…`
                  : 'Swipe / Unleash →'}
            </button>
          ) : (
            <div className="font-px text-[8px] px-3 py-2.5 border-2 border-white/40 bg-white/10 text-white/90 whitespace-nowrap shrink-0 tabular-nums">
              {lockSecondsLeft > 0 ? `LOCKED ${lockSecondsLeft}s` : 'WAITING FOR CASTER…'}
            </div>
          )}
        </div>

        {/* Bottom progress bar (for max-duration countdown OR 10s unlock progress) */}
        {(hasTimer || (lockTotalSec > 0 && lockSecondsLeft > 0)) && (
          <div className="absolute bottom-0 left-0 right-0 h-[4px] bg-white/15">
            <div
              className="h-full transition-[width] duration-150 ease-linear"
              style={{
                width: `${timeProgressPct}%`,
                backgroundColor: hasTimer ? vis.secondaryColor : '#fde047',
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
};
