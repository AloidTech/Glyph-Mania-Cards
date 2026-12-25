import React, { useCallback, useEffect, useRef, useState } from 'react';
import { retroAudio } from '../engine/audio';
import { ELEMENT_VISUALS } from '../engine/sigilRegistry';
import { PhenoPreviewCard, type PhenoFlashData } from './PhenoFlashOverlay';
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

type SceneStage = 'entry' | 'lift' | 'slam-impact' | 'shattered' | 'zoom-in' | 'preview-ready';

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
        // Online mode: notify server immediately while card flies off the playmat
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

  // Pure GPU-composited timeline: entry -> lift -> slam-impact -> (shattered | zoom-in -> preview-ready)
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
      setStage('entry');
      return;
    }

    dismissedRef.current = false;
    setLeaving(false);
    setShowImpactBurst(false);
    setLocalRemainingMs(lockTotalSec * 1000);

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if ((prefersReducedMotion || data.skipToPreview) && !data.shattered) {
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
      setStage('shattered');
      schedule(() => onShatterCompleteRef.current?.(), 1900);
      return () => timers.forEach((t) => window.clearTimeout(t));
    }

    // Frame 0: open immediately on the 3D Duel Tabletop in steep side angle
    setStage('entry');
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        retroAudio.playCardShuffle();
        setStage('lift');
      });
    });

    schedule(() => setStage('slam-impact'), 880);

    schedule(() => {
      retroAudio.playCardSlam();
      setImpactShakeKey((k) => k + 1);
      setShowImpactBurst(true);
    }, 1260);

    if (data.shattered) {
      schedule(() => {
        retroAudio.playShatter();
        setImpactShakeKey((k) => k + 1);
        setStage('shattered');
      }, 1440);
      schedule(() => {
        onShatterCompleteRef.current?.();
      }, 3550);
    } else {
      schedule(() => {
        setShowImpactBurst(false);
        setStage('zoom-in');
      }, 1900);
      schedule(() => {
        setStage('preview-ready');
      }, 2800);
    }

    return () => {
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [data?.id, lockTotalSec]);

  // Local / offline lock countdown starts once zoomed in ('preview-ready') and unlocks for free swipe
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
    }, 50);

    return () => window.clearInterval(intervalId);
  }, [data?.id, data?.shattered, stage, useExternalLock, lockTotalSec]);

  // Online mode: smoothly interpolate lock countdown bar between server 1s ticks (never auto-leaves!)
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
      }, 50);
      return () => window.clearInterval(intervalId);
    }
  }, [data?.id, data?.shattered, useExternalLock, externalLockSecondsLeft, lockTotalSec, stage]);

  if (!data) return null;

  const vis = ELEMENT_VISUALS[data.element];
  const accentColor = data.isCounter ? '#f59e0b' : vis.primaryColor;
  const isCrimsonCaster = (data.casterSeat ?? 0) === 0;
  const isSealedBack = data.originFace === 'sealed-back';
  const showTableStatusTrack = stage === 'preview-ready' && !data.shattered;
  const showBackFaceFlip = isSealedBack && stage === 'entry';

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

  // Free 360-degree pointer swipe handlers (works in left, right, up, down, diagonal, any angle)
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
    // If still locked, apply gentle damped resistance so the player feels the lock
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

    // Release on confident drag OR brisk flick in ANY direction
    if (dist >= 70 || (velocity >= 0.42 && dist >= 28)) {
      triggerSwipeDismiss(dx, dy);
      return;
    }

    setIsDragging(false);
    setDragOffset({ x: 0, y: 0 });
  };

  // Auto-fit the tabletop playmat + card cleanly to the live screen height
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
    cameraTransform = `rotateX(56deg) rotateY(-27deg) rotateZ(13.5deg) translate3d(-14px, 30px, -48px) scale(${(
      0.8 * sceneFitScale
    ).toFixed(3)})`;
    cameraTransition = 'transform 880ms cubic-bezier(0.22, 1, 0.36, 1)';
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
          : 'transform 900ms cubic-bezier(0.22, 1, 0.36, 1)';
  }

  // Physical card lift / slam / settle / free 360° swipe drag / directional launch
  let cardTransform = `translate3d(-32px, 48px, 190px) rotateX(-24deg) rotateY(${
    showBackFaceFlip ? 198 : 18
  }deg) rotateZ(-10deg) scale(1.04)`;
  let cardTransition = 'none';

  const dragDist = Math.hypot(dragOffset.x, dragOffset.y);

  if (stage === 'lift') {
    cardTransform =
      'translate3d(-16px, -88px, 175px) rotateX(-18deg) rotateY(12deg) rotateZ(-7deg) scale(1.05)';
    cardTransition = 'transform 840ms cubic-bezier(0.22, 1, 0.36, 1)';
  } else if (stage === 'slam-impact' || stage === 'shattered') {
    cardTransform =
      'translate3d(0, -10px, 6px) rotateX(0deg) rotateY(0deg) rotateZ(-2.2deg) scale(0.96)';
    cardTransition = 'transform 380ms cubic-bezier(0.32, 0, 0.67, 0)';
  } else if (stage === 'zoom-in') {
    cardTransform =
      'translate3d(0, -10px, 6px) rotateX(0deg) rotateY(0deg) rotateZ(-0.8deg) scale(1)';
    cardTransition = 'transform 900ms cubic-bezier(0.22, 1, 0.36, 1)';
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
      : stage === 'lift'
        ? 'translate3d(-14px, 34px, -12px) scale(0.90)'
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
      : stage === 'entry' || stage === 'lift'
        ? 0.56
        : isDragging
          ? clamp(0.44 - dragDist * 0.0014, 0.14, 0.44)
          : 0.44;

  const deckBackBg = isCrimsonCaster ? 'bg-[#2b1014]' : 'bg-[#0f1d3a]';
  const deckHeaderBg = isCrimsonCaster ? 'bg-[#d62828]' : 'bg-[#1d4ed8]';

  const casterWaitLabel = (waitingForCasterName || data.casterName || 'Caster').toUpperCase();
  const statusLabel = leaving
    ? 'UNLEASHING…'
    : !isUnlocked
      ? `LOCKED · ${displaySecondsLeft}S`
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
      {/* Lightweight atmospheric wooden/felt tabletop backdrop */}
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-200 ease-out"
        style={{
          opacity: leaving ? 0 : 1,
          background: isCrimsonCaster
            ? 'repeating-linear-gradient(90deg, rgba(255,255,255,0.015) 0px, rgba(255,255,255,0.015) 2px, transparent 2px, transparent 74px), radial-gradient(circle at 50% 44%, #3c1c20 0%, #171316 62%, #09090b 100%)'
            : 'repeating-linear-gradient(90deg, rgba(255,255,255,0.015) 0px, rgba(255,255,255,0.015) 2px, transparent 2px, transparent 74px), radial-gradient(circle at 50% 44%, #182745 0%, #11131a 62%, #09090b 100%)',
        }}
      />

      {/* Tabletop Shake Wrapper */}
      <div
        key={`shake-${impactShakeKey}`}
        className={`pointer-events-none relative flex items-center justify-center w-full h-full ${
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
          {/* Rounded Duel Playmat resting underneath the card */}
          <div
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(92vw,394px)] h-[min(138vw,620px)] rounded-[22px] border-[4px]"
            style={{
              transform: 'translateZ(-16px)',
              borderColor: isCrimsonCaster ? '#d62828' : '#1d4ed8',
              background: isCrimsonCaster
                ? 'linear-gradient(180deg, #2d181a 0%, #181416 100%)'
                : 'linear-gradient(180deg, #162238 0%, #12151e 100%)',
              boxShadow: '0 0 0 4px #09090b, 0 12px 0 #09090b',
            }}
          >
            <div className="pointer-events-none absolute inset-3 rounded-[14px] border-2 border-dashed border-white/20" />
            <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 font-px text-[7px] tracking-widest text-white/40 whitespace-nowrap">
              {isCrimsonCaster ? 'P1 PLAYMAT' : 'P2 PLAYMAT'}
            </div>

            {/* Subtle 4-way directional swipe indicators around the playmat edges once unlocked */}
            {showSwipeCues && (
              <>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-7 left-1/2 -translate-x-1/2 font-px text-[10px] text-white/45 animate-pulse"
                >
                  ▲
                </div>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-12 left-1/2 -translate-x-1/2 font-px text-[10px] text-white/45 animate-pulse"
                >
                  ▼
                </div>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 font-px text-[10px] text-white/45 animate-pulse"
                >
                  ◄
                </div>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-px text-[10px] text-white/45 animate-pulse"
                >
                  ►
                </div>
              </>
            )}

            {/* Lock Countdown Track -> Subtle Swipe Cue (No Button) etched onto playmat */}
            <div
              className="pointer-events-none absolute bottom-3.5 inset-x-5 flex flex-col items-center gap-1.5 transition-opacity duration-250"
              style={{ opacity: showTableStatusTrack ? 1 : 0 }}
            >
              {!isUnlocked ? (
                <div className="h-[4px] w-full bg-white/15 overflow-hidden border border-white/25">
                  <div
                    className="h-full transition-[width] duration-75 ease-linear"
                    style={{
                      width: `${timeProgressPct}%`,
                      backgroundColor: vis.secondaryColor,
                    }}
                  />
                </div>
              ) : (
                <div className="h-[3px] w-24 bg-[#86efac]/55 rounded-full animate-pulse" />
              )}
              <div
                className="font-px text-[7px] sm:text-[7.5px] tracking-wider text-center whitespace-nowrap tabular-nums"
                style={{
                  color: leaving || isUnlocked ? '#86efac' : '#fde047',
                }}
              >
                {statusLabel}
              </div>
            </div>
          </div>

          {/* 3D Stacked Spell Deck Prop to the right of the playmat */}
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
                <div className={`h-5 w-full border-b-2 border-[#111] ${deckHeaderBg}`} />
                {layer === 3 && (
                  <div className="p-2 h-[calc(100%-20px)] flex flex-col items-center justify-center gap-1.5">
                    <div className="w-10 h-10 border-2 border-white/80 bg-[#111] flex items-center justify-center">
                      <WizardSprite playerIndex={data.casterSeat ?? 0} className="w-7 h-9" />
                    </div>
                    <div className="font-px text-[6px] text-white/85 text-center leading-tight">
                      SPELL
                      <br />
                      DECK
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
                className="animate-table-shockwave-ring pointer-events-none absolute -inset-4 border-[5px] border-white"
                style={{
                  transform: 'translateZ(-4px)',
                  boxShadow: `0 0 0 3px ${accentColor}`,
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
                    stroke={idx % 3 === 0 ? accentColor : '#ffffff'}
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
            {/* Front Face */}
            <div style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}>
              <PhenoPreviewCard
                data={data}
                tabletopMode
                showFooter={false}
                showProgressBar={false}
                style={{ opacity: stage === 'shattered' ? 0 : 1 }}
              />

              {/* Lightweight opacity-only charge sheen for caster card entry */}
              {!isSealedBack && stage === 'lift' && (
                <div
                  aria-hidden="true"
                  className="animate-card-charge-sheen pointer-events-none absolute inset-0 z-20"
                  style={{
                    background: `linear-gradient(180deg, #ffffff 0%, ${accentColor} 55%, #ffffff 100%)`,
                  }}
                />
              )}
            </div>

            {/* Static 3D Back Face for Online Opponent Unseal Flip */}
            {isSealedBack && (
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 flex flex-col border-[4px] border-white overflow-hidden ${deckBackBg}`}
                style={{
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                  transform: 'rotateY(180deg)',
                }}
              >
                <div
                  className={`px-3 py-2.5 flex items-center justify-between border-b-[3px] border-[#111] ${deckHeaderBg}`}
                >
                  <span className="font-px text-[8.5px] text-white truncate">
                    {data.casterName}&apos;s CARD
                  </span>
                  <span className="font-px text-[7.5px] text-white/90">
                    {data.isCounter ? 'COUNTER' : 'SEALED'}
                  </span>
                </div>
                <div className="flex-1 flex flex-col items-center justify-center gap-3 p-4">
                  <div
                    className={`w-16 h-16 border-[3px] border-white flex items-center justify-center ${deckHeaderBg}`}
                  >
                    <WizardSprite playerIndex={data.casterSeat ?? 0} className="w-10 h-14" />
                  </div>
                  <div className="font-px text-[11px] tracking-wider text-white">GLYPH MANIA</div>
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

                {/* Jagged Pixel Fracture Lightning Flash */}
                <svg
                  viewBox="0 0 100 130"
                  preserveAspectRatio="none"
                  className="animate-crack-flash absolute inset-0 h-full w-full"
                  aria-hidden="true"
                >
                  <polyline
                    points="52,0 46,23 55,44 44,68 56,91 47,112 52,130"
                    fill="none"
                    stroke="#111111"
                    strokeWidth="4.5"
                  />
                  <polyline
                    points="52,0 46,23 55,44 44,68 56,91 47,112 52,130"
                    fill="none"
                    stroke="#d62828"
                    strokeWidth="2.4"
                  />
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
