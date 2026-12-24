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
type SwipeExitDir = null | 'left' | 'right' | 'up';

const SWIPE_DISMISS_X_PX = 76;
const SWIPE_DISMISS_UP_PX = 72;
const SWIPE_VELOCITY_PX_PER_MS = 0.42;
const TABLETOP_SCALE = 0.91;
const TABLETOP_TILT_RAD = (19 * Math.PI) / 180;
const TABLETOP_COS_TILT = Math.cos(TABLETOP_TILT_RAD);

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
  maxDurationSec = 6,
  canDismiss = true,
  unlockDelaySec = 0,
  externalLockSecondsLeft,
  externalLockTotalSec,
  deferHideUntilCleared = false,
  waitingForCasterName,
  onDismiss,
  onShatterComplete,
}) => {
  const [stage, setStage] = useState<SceneStage>('entry');
  const [impactShakeKey, setImpactShakeKey] = useState(0);
  const [showImpactBurst, setShowImpactBurst] = useState(false);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [exitDir, setExitDir] = useState<SwipeExitDir>(null);
  const [releasing, setReleasing] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(maxDurationSec);
  const [localLockSecondsLeft, setLocalLockSecondsLeft] = useState(
    Math.max(0, Math.ceil(unlockDelaySec)),
  );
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

  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startTime: number;
    lastX: number;
    lastY: number;
    lastTime: number;
    vx: number;
    vy: number;
  } | null>(null);
  const previewReadyAtRef = useRef<number>(0);
  const dismissedRef = useRef(false);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const onShatterCompleteRef = useRef(onShatterComplete);
  onShatterCompleteRef.current = onShatterComplete;

  const useExternalLock = externalLockSecondsLeft !== undefined;
  const lockSecondsLeft = useExternalLock
    ? Math.max(0, Math.ceil(externalLockSecondsLeft))
    : localLockSecondsLeft;
  const lockTotalSec = useExternalLock
    ? Math.max(1, externalLockTotalSec ?? 6)
    : Math.max(0, unlockDelaySec);

  const hasTimer = maxDurationSec > 0 && !data?.shattered;
  const isInteractiveNow =
    Boolean(data && !data.shattered) &&
    stage === 'preview-ready' &&
    canDismiss &&
    lockSecondsLeft <= 0 &&
    !releasing;

  useEffect(() => {
    if (useExternalLock && lockSecondsLeft > 0 && releasing) {
      setReleasing(false);
      dismissedRef.current = false;
      setDragOffset({ x: 0, y: 0 });
      setExitDir(null);
    }
  }, [useExternalLock, lockSecondsLeft, releasing]);

  const triggerDismiss = useCallback(
    (dir: Exclude<SwipeExitDir, null> = 'right') => {
      if (dismissedRef.current) return;
      dismissedRef.current = true;
      dragStateRef.current = null;
      setDragging(false);
      retroAudio.playCardShuffle();
      if (deferHideUntilCleared) {
        setDragOffset({ x: 0, y: 0 });
        setReleasing(true);
        onDismissRef.current();
        return;
      }
      setExitDir(dir);
      window.setTimeout(() => {
        onDismissRef.current();
      }, 250);
    },
    [deferHideUntilCleared],
  );

  // Pure GPU-composited timeline: entry -> lift -> slam-impact -> (shattered | zoom-in -> preview-ready)
  useEffect(() => {
    if (!data) {
      dismissedRef.current = false;
      dragStateRef.current = null;
      setDragOffset({ x: 0, y: 0 });
      setDragging(false);
      setExitDir(null);
      setReleasing(false);
      setShowImpactBurst(false);
      setStage('entry');
      return;
    }

    dismissedRef.current = false;
    dragStateRef.current = null;
    setDragOffset({ x: 0, y: 0 });
    setDragging(false);
    setExitDir(null);
    setReleasing(false);
    setShowImpactBurst(false);
    setSecondsLeft(maxDurationSec);
    setLocalLockSecondsLeft(Math.max(0, Math.ceil(unlockDelaySec)));

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if ((prefersReducedMotion || data.skipToPreview) && !data.shattered) {
      previewReadyAtRef.current = performance.now();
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
        previewReadyAtRef.current = performance.now();
        setStage('preview-ready');
      }, 2800);
    }

    return () => {
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [data?.id]);

  // Countdown timer starts ONLY once the zoomed-in tabletop view lands ('preview-ready')
  useEffect(() => {
    if (!data || data.shattered || stage !== 'preview-ready') return;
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
          triggerDismiss('right');
        }
      } else if (needsLocalLockTick && elapsedSec >= unlockDelaySec) {
        window.clearInterval(intervalId);
      }
    }, 150);

    return () => window.clearInterval(intervalId);
  }, [data?.id, data?.shattered, stage, maxDurationSec, unlockDelaySec, useExternalLock, triggerDismiss]);

  // Keyboard swipe/dismiss strictly when interactive & unlocked
  useEffect(() => {
    if (!data || !isInteractiveNow) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
        e.preventDefault();
        triggerDismiss('right');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        triggerDismiss('left');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        triggerDismiss('up');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [data, isInteractiveNow, triggerDismiss]);

  if (!data) return null;

  const vis = ELEMENT_VISUALS[data.element];
  const accentColor = data.isCounter ? '#f59e0b' : vis.primaryColor;
  const isCrimsonCaster = (data.casterSeat ?? 0) === 0;
  const isSealedBack = data.originFace === 'sealed-back';
  const showTableSlideTrack = stage === 'preview-ready' && !data.shattered;
  const showBackFaceFlip = isSealedBack && stage === 'entry';

  const timeProgressPct = hasTimer
    ? Math.max(0, Math.min(100, (secondsLeft / maxDurationSec) * 100))
    : lockTotalSec > 0
      ? Math.max(0, Math.min(100, ((lockTotalSec - lockSecondsLeft) / lockTotalSec) * 100))
      : 100;

  // Unified flat screen-space pointer handlers on the outer dialog stage so
  // swiping directly on the 3D-transformed card or playmat NEVER loses hit-testing or capture.
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isInteractiveNow || dismissedRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (performance.now() - previewReadyAtRef.current < 160) return;
    if (dragStateRef.current) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture support
    }
    const now = performance.now();
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startTime: now,
      lastX: e.clientX,
      lastY: e.clientY,
      lastTime: now,
      vx: 0,
      vy: 0,
    };
    setDragging(true);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !isInteractiveNow || dismissedRef.current) {
      return;
    }
    const now = performance.now();
    const dt = Math.max(4, now - drag.lastTime);
    const instVx = (e.clientX - drag.lastX) / dt;
    const instVy = (e.clientY - drag.lastY) / dt;
    drag.vx = drag.vx * 0.45 + instVx * 0.55;
    drag.vy = drag.vy * 0.45 + instVy * 0.55;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    drag.lastTime = now;

    setDragOffset({
      x: e.clientX - drag.startX,
      y: e.clientY - drag.startY,
    });
  };

  const handleStagePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId || dismissedRef.current) return;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    dragStateRef.current = null;
    setDragging(false);

    if (!isInteractiveNow) {
      setDragOffset({ x: 0, y: 0 });
      return;
    }

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const totalDist = Math.hypot(dx, dy);
    const dt = Math.max(16, performance.now() - drag.startTime);
    const avgVx = dx / dt;
    const avgVy = dy / dt;
    const peakVx = Math.abs(drag.vx) > Math.abs(avgVx) ? drag.vx : avgVx;
    const peakVy = Math.abs(drag.vy) > Math.abs(avgVy) ? drag.vy : avgVy;

    // 1. Horizontal swipe/flick left or right
    if (
      Math.abs(dx) >= SWIPE_DISMISS_X_PX ||
      (Math.abs(dx) >= 34 && Math.abs(peakVx) >= SWIPE_VELOCITY_PX_PER_MS)
    ) {
      triggerDismiss(dx < 0 ? 'left' : 'right');
      return;
    }

    // 2. Forward / upward flick onto the duel arena
    if (
      dy <= -SWIPE_DISMISS_UP_PX ||
      (dy <= -32 && peakVy <= -SWIPE_VELOCITY_PX_PER_MS)
    ) {
      triggerDismiss('up');
      return;
    }

    // 3. Clean quick tap anywhere to unleash
    if (totalDist < 12 && dt < 300) {
      triggerDismiss('right');
      return;
    }

    // Otherwise spring smoothly back onto the playmat
    setDragOffset({ x: 0, y: 0 });
  };

  // Auto-fit the tabletop playmat + card cleanly to the live screen height (zooms out on shorter/landscape screens)
  const sceneFitScale = clamp(
    Math.min((viewportSize.h - 24) / 648, (viewportSize.w - 16) / 416),
    0.42,
    1,
  );
  const effectiveTabletopScale = TABLETOP_SCALE * sceneFitScale;

  // Project screen-space drag onto the tilted 3D tabletop plane with physical lift & perspective banking
  const tableDragX = dragOffset.x / effectiveTabletopScale;
  const rawTableDragY = dragOffset.y / (effectiveTabletopScale * TABLETOP_COS_TILT);
  // Allow full upward flick forward onto the arena, gentle resistance if pulled downward
  const tableDragY = rawTableDragY > 0 ? rawTableDragY * 0.42 : rawTableDragY * 0.92;
  const dragMag = Math.hypot(dragOffset.x, dragOffset.y);
  const dragNorm = clamp(dragMag / 140, 0, 1);

  // Physical lift off the playmat when grabbed/swiped + 3D perspective bank & pitch
  const liftZ = dragging ? 16 + dragNorm * 42 : 7;
  const bankY = clamp(dragOffset.x * 0.13, -30, 30);
  const pitchX = clamp(-dragOffset.y * 0.095, -22, 26);
  const yawZ = -0.8 + clamp(dragOffset.x * 0.045, -18, 18);

  // Dramatic 3D camera turn + subtle parallax tilt while swiping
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
    const parallaxX = stage === 'preview-ready' ? clamp(dragOffset.x * 0.018, -5, 5) : 0;
    const parallaxY = stage === 'preview-ready' ? clamp(-dragOffset.y * 0.016, -4, 5) : 0;
    cameraTransform = `rotateX(${(19 + parallaxY).toFixed(2)}deg) rotateY(${(
      -2.5 + parallaxX
    ).toFixed(2)}deg) rotateZ(1deg) translate3d(0, 4px, 0px) scale(${effectiveTabletopScale.toFixed(
      3,
    )})`;
    cameraTransition =
      stage === 'preview-ready' && dragging
        ? 'none'
        : stage === 'shattered'
          ? 'transform 760ms cubic-bezier(0.16, 1, 0.3, 1)'
          : stage === 'preview-ready'
            ? 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)'
            : 'transform 900ms cubic-bezier(0.22, 1, 0.36, 1)';
  }

  // Physical card lift / slam / settle / 3D perspective swipe & fling trajectory
  let cardTransform = `translate3d(-32px, 48px, 190px) rotateX(-24deg) rotateY(${
    showBackFaceFlip ? 198 : 18
  }deg) rotateZ(-10deg) scale(1.04)`;
  let cardTransition = 'none';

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
    if (exitDir === 'left' || exitDir === 'right') {
      const sign = exitDir === 'left' ? -1 : 1;
      cardTransform = `translate3d(${sign * 165}%, ${(tableDragY - 36).toFixed(
        1,
      )}px, 92px) rotateX(14deg) rotateY(${sign * 36}deg) rotateZ(${sign * 17}deg) scale(0.92)`;
    } else if (exitDir === 'up') {
      cardTransform = `translate3d(${(tableDragX * 1.25).toFixed(
        1,
      )}px, -155%, 145px) rotateX(40deg) rotateY(${clamp(dragOffset.x * 0.08, -16, 16).toFixed(
        1,
      )}deg) rotateZ(${clamp(dragOffset.x * 0.03, -10, 10).toFixed(1)}deg) scale(0.84)`;
    } else {
      cardTransform = `translate3d(${tableDragX.toFixed(1)}px, ${(-10 + tableDragY).toFixed(
        1,
      )}px, ${liftZ.toFixed(1)}px) rotateX(${pitchX.toFixed(2)}deg) rotateY(${bankY.toFixed(
        2,
      )}deg) rotateZ(${yawZ.toFixed(2)}deg) scale(${(1 + dragNorm * 0.03).toFixed(3)})`;
    }
    cardTransition = dragging
      ? 'none'
      : 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)';
  }

  // Contact shadow tracks the lifted card physically across the felt playmat
  const shadowLiftOffsetX = dragging ? bankY * 0.45 : 0;
  const shadowLiftOffsetY = dragging ? 10 + dragNorm * 18 : 0;
  const shadowScale = dragging ? 1.0 + dragNorm * 0.1 : 0.98;
  const shadowTransform =
    stage === 'entry'
      ? 'translate3d(-24px, 54px, -12px) scale(0.88)'
      : stage === 'lift'
        ? 'translate3d(-14px, 34px, -12px) scale(0.90)'
        : stage === 'preview-ready'
          ? exitDir === 'left' || exitDir === 'right'
            ? `translate3d(${exitDir === 'left' ? -165 : 165}%, 8px, -12px) scale(1.06)`
            : exitDir === 'up'
              ? `translate3d(${(tableDragX * 1.1).toFixed(1)}px, -145%, -12px) scale(0.92)`
              : `translate3d(${(tableDragX + shadowLiftOffsetX).toFixed(1)}px, ${(
                  -4 +
                  tableDragY +
                  shadowLiftOffsetY
                ).toFixed(1)}px, -12px) rotateZ(${(yawZ * 0.7).toFixed(2)}deg) scale(${shadowScale.toFixed(
                  3,
                )})`
          : 'translate3d(0px, -4px, -12px) scale(0.98)';
  const shadowOpacity =
    stage === 'shattered' || exitDir !== null
      ? 0
      : stage === 'entry' || stage === 'lift'
        ? 0.56
        : dragging
          ? Math.max(0.2, 0.42 - dragNorm * 0.18)
          : 0.44;

  // Dynamic specular sheen across the tilted card face while swiping in 3D perspective
  const sheenOpacity = stage === 'preview-ready' && dragging ? clamp(dragNorm * 0.34, 0, 0.34) : 0;
  const sheenAngle = 115 + bankY * 1.6 - pitchX * 1.2;

  const deckBackBg = isCrimsonCaster ? 'bg-[#2b1014]' : 'bg-[#0f1d3a]';
  const deckHeaderBg = isCrimsonCaster ? 'bg-[#d62828]' : 'bg-[#1d4ed8]';

  const slideLabel = !canDismiss
    ? lockSecondsLeft > 0
      ? `INSPECTING · UNLOCKS IN ${lockSecondsLeft}S`
      : `WAITING FOR ${(waitingForCasterName ?? data.casterName).toUpperCase()}…`
    : releasing
      ? 'UNLEASHING…'
      : lockSecondsLeft > 0
        ? `LOCKED · ${lockSecondsLeft}S`
        : hasTimer
          ? `← SWIPE OR FLICK CARD · ${secondsLeft}S →`
          : '← SWIPE OR FLICK CARD TO UNLEASH →';

  return (
    <div
      key={data.id}
      role="dialog"
      aria-modal="true"
      aria-label={`Playing Card: ${data.spellName}`}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerEnd}
      onPointerCancel={handleStagePointerEnd}
      className={`fixed top-0 left-0 right-0 w-full z-50 flex items-center justify-center overflow-hidden p-2 sm:p-3 select-none touch-none ${
        isInteractiveNow ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default'
      }`}
      style={{ perspective: '920px', height: 'var(--app-h, 100%)' }}
    >
      {/* Lightweight atmospheric wooden/felt tabletop backdrop (no blur filters) */}
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-200 ease-out"
        style={{
          opacity: exitDir !== null ? 0 : 1,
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

            {/* On-Table Slide Track etched onto the playmat below the card */}
            <div
              className="pointer-events-none absolute bottom-3.5 inset-x-5 flex flex-col items-center gap-1.5 transition-opacity duration-250"
              style={{ opacity: showTableSlideTrack ? 1 : 0 }}
            >
              {(hasTimer || (lockTotalSec > 0 && lockSecondsLeft > 0)) && (
                <div className="h-[4px] w-full bg-white/15 overflow-hidden border border-white/25">
                  <div
                    className="h-full transition-[width] duration-150 ease-linear"
                    style={{
                      width: `${timeProgressPct}%`,
                      backgroundColor: hasTimer ? vis.secondaryColor : '#fde047',
                    }}
                  />
                </div>
              )}
              <div
                className="font-px text-[7.5px] sm:text-[8px] tracking-wider text-center whitespace-nowrap tabular-nums"
                style={{
                  color: !canDismiss
                    ? 'rgba(255,255,255,0.8)'
                    : releasing || lockSecondsLeft <= 0
                      ? '#86efac'
                      : '#fde047',
                }}
              >
                {slideLabel}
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

          {/* Pre-feathered Contact Shadow (tracks lifted card across the 3D playmat) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-2 rounded-[14px]"
            style={{
              background:
                'radial-gradient(ellipse at center, rgba(0,0,0,0.78) 0%, rgba(0,0,0,0.36) 55%, transparent 78%)',
              transform: shadowTransform,
              opacity: shadowOpacity,
              transition: dragging
                ? 'none'
                : stage === 'slam-impact'
                  ? 'transform 380ms cubic-bezier(0.32, 0, 0.67, 0), opacity 200ms ease-out'
                  : 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1), opacity 260ms ease-out',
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

              {/* Perspective tilt highlight sheen while swiping the lifted card */}
              {stage === 'preview-ready' && !data.shattered && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-20"
                  style={{
                    opacity: sheenOpacity,
                    background: `linear-gradient(${sheenAngle.toFixed(
                      1,
                    )}deg, transparent 22%, rgba(255,255,255,0.68) 49%, ${accentColor}88 55%, transparent 78%)`,
                    transition: dragging ? 'none' : 'opacity 200ms ease-out',
                  }}
                />
              )}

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
