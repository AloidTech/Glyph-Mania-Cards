import React, { useEffect, useRef, useState } from 'react';
import { ALL_FORM_SPECS, ELEMENT_VISUALS, formatSecondsShort } from '../engine/sigilRegistry';
import {
  ARENA_LAUNCH_MS,
  ARENA_RESUME_MS,
  ARENA_RUNWAY_SPAN,
  ARENA_SLOWMO_START_U,
  clampCameraScroll,
  easeOutQuad,
  evalLaunchFlightU,
  evalResumeFlightU,
  evalSlowMoFlightU,
  getClashRunwayPoints,
  getDefaultMageWorldX,
  getMaxCameraScroll,
  getRunwayWidth,
  getSpellRunwayPoints,
  type ArenaCameraState,
} from '../engine/arenaRunway';
import type {
  ActiveStatusEffect,
  ClashContender,
  ClashResolution,
  ElementId,
  FormKey,
  MovementMode,
  SpellFormKey,
  Stroke,
  WizardReactionState,
} from '../engine/types';
import { ExpandableText } from './ExpandableText';
import { HealthBar } from './HealthBar';
import { PixiArenaFx } from './PixiArenaFx';
import {
  SpellStudioArenaLayer,
  type ArenaCameraMode,
  type ReactionSlowMoState,
} from './SpellStudioArenaLayer';
import {
  ElementPixelIcon,
  FullscreenPixelIcon,
  HomePixelIcon,
  PausePixelIcon,
  WizardSprite,
} from './PixelIcons';
import { ArenaFallbackSkySvg } from './PixelArenaBackdrop';

export interface ActiveWallState {
  element: ElementId;
  form: SpellFormKey;
  stage2Form: FormKey | null;
  name: string;
  hp: number;
  maxHp: number;
  /** Number of caster turns remaining before this untouched standing Stationary wall naturally decays. */
  turnsRemaining: number;
  /** Full ClashContender snapshot so standing Stationary phenomena clash through the exact same matrix. */
  contender?: ClashContender;
  /** Optional raw drawn glyph strokes for stylized arcane circle rendering. */
  strokes?: Stroke[];
}

export interface ArenaFighterState {
  id: 0 | 1;
  name: string;
  hp: number;
  maxHp: number;
  wardShield: number;
  activeWall: ActiveWallState | null;
  /** Consecutive Stationary casts without an intervening Projectile (drives Wall Fatigue & Overload). */
  wallStreak: number;
  pendingStunSec: number;
  statuses: ActiveStatusEffect[];
}

export interface ArenaActionVisual {
  id: string;
  caster: 0 | 1;
  target: 0 | 1;
  element: ElementId;
  mode: MovementMode;
  stage1Form: FormKey | 'base';
  stage2Form: FormKey | null;
  phase:
    | 'spawning'
    | 'launching'
    | 'hover'
    | 'resuming-impact'
    | 'impact'
    | 'wave-sustain'
    | 'stage2-approach'
    | 'stage2'
    | 'stationary-pulse'
    | 'fizzle'
    | 'idle';
  recoilOffset: number;
  surged?: boolean;
  /** Optional raw drawn glyph strokes for stylized arcane circle rendering. */
  strokes?: Stroke[];
}

export interface ArenaClashVisual {
  id: string;
  incoming: ClashContender;
  counter: ClashContender;
  resolution: ClashResolution;
  phase:
    | 'counter-manifest'
    | 'incoming-approach'
    | 'clash-lock'
    | 'resolve-nullify'
    | 'resolve-breach'
    | 'resolve-surge'
    | 'resolve-standoff';
  /** Normalized runway fraction [0..1] where the incoming projectile paused before entering Counter Clash. */
  incomingStartU?: number;
}

export interface FloatingTextEvent {
  id: string;
  target: 0 | 1;
  text: string;
  color: string;
  durationMs?: number;
}

export interface DamageCounterState {
  total: number;
  hits: number;
  color: string;
  subLabel?: string;
  seq: number;
}

export interface ArenaDefenceState {
  open: boolean;
  defenderId?: 0 | 1;
  defenderName: string;
  secondsLeft: number;
  totalSeconds: number;
  /** High-resolution timestamp (performance.now()) when the reaction window opened for 60fps slow-mo. */
  openedAtMs?: number;
  counterDrawSec: number;
  incomingSpellName: string;
  incomingElement: ElementId;
  incomingMode: MovementMode;
  incomingForm: SpellFormKey;
  incomingClashPower: number;
  untimed?: boolean;
  disableTakeHit?: boolean;
}

interface ArenaSceneProps {
  active: boolean;
  fighters: [ArenaFighterState, ArenaFighterState];
  activePlayer: 0 | 1;
  /** Explicit wizard to frame after a round/match (winner 0 | 1, or 'both' on a clash draw). */
  focusPlayer?: 0 | 1 | 'both' | null;
  castingPlayer: 0 | 1 | null;
  hitPlayer: 0 | 1 | null;
  hitSeq: number;
  wizardReactions: [WizardReactionState, WizardReactionState];
  flashArena: boolean;
  cameraShake: { id: number; intensity: 'normal' | 'heavy' } | null;
  sceneCut: { id: number; label: string; accent: string } | null;
  transientCaption: string | null;
  actionVisual: ArenaActionVisual | null;
  clashVisual: ArenaClashVisual | null;
  hideCharacters: boolean;
  floatingTexts: FloatingTextEvent[];
  /** Optional single bold cumulative damage counters per target wizard that add up live across hits. */
  damageCounters?: [DamageCounterState | null, DamageCounterState | null];
  defenceState: ArenaDefenceState;
  /** Optional explicit slow-motion timing (e.g., for Online Duel spectators/attackers). */
  reactionSlowMo?: ReactionSlowMoState;
  nextTurnPrompt: {
    open: boolean;
    nextPlayerId: 0 | 1;
    nextPlayerName: string;
  };
  winner: ArenaFighterState | null;
  isFullscreen: boolean;
  nightMode?: boolean;
  onToggleFullscreen: () => void;
  onCounterCast: () => void;
  onTakeHit: () => void;
  onProceedNextTurn: () => void;
  onRestart: () => void;
  onReturnToRoom?: () => void;
  onGoHome?: () => void;
  rematchDisabled?: boolean;
  rematchLabel?: string;
  opponentStatus?: {
    nickname: string;
    presence: 'connected' | 'reconnecting' | 'in-room' | 'left-room';
    activityLabel: string;
  } | null;
  onOpenPause?: () => void;
  /** Reserves top-right slot for the fixed Exit Tutorial button so HUD buttons never overlap it. */
  reserveTopRightSlot?: boolean;
}

function getWizardMotionClasses(
  idx: 0 | 1,
  reaction: WizardReactionState,
  fighter: ArenaFighterState,
  isHit: boolean,
  isCasting: boolean,
): { poseClass: string; tintClass: string; animKey: string } {
  const dir = idx === 0 ? 'left' : 'right';

  if (reaction.kind === 'ko') {
    return {
      poseClass: `animate-mage-ko-${dir}`,
      tintClass: 'animate-mage-red-tint',
      animKey: `p${idx}-ko-${reaction.seq}`,
    };
  }
  if (reaction.kind === 'victory') {
    return {
      poseClass: 'animate-mage-hop',
      tintClass: '',
      animKey: `p${idx}-win-${reaction.seq}`,
    };
  }
  if (reaction.kind === 'stun-knockdown') {
    return {
      poseClass: `animate-mage-knockdown-${dir}`,
      tintClass: 'animate-mage-red-tint',
      animKey: `p${idx}-kd-${reaction.seq}`,
    };
  }
  if (reaction.kind === 'stun-getup') {
    return {
      poseClass: `animate-mage-getup-${dir}`,
      tintClass: '',
      animKey: `p${idx}-gu-${reaction.seq}`,
    };
  }
  if (reaction.kind === 'wind-pushback') {
    const boostSuffix = reaction.intensity === 'boosted' ? '-boost' : '';
    return {
      poseClass: `animate-mage-wind-push-${dir}${boostSuffix}`,
      tintClass: isHit ? 'animate-mage-red-tint' : '',
      animKey: `p${idx}-wind-${reaction.seq}`,
    };
  }
  if (reaction.kind === 'burn-flail') {
    return {
      poseClass: 'animate-mage-burn-flail',
      tintClass: 'animate-mage-burn-tint',
      animKey: `p${idx}-burn-${reaction.seq}`,
    };
  }
  if (reaction.kind === 'soaked-shiver') {
    return {
      poseClass: 'animate-mage-soaked-shiver',
      tintClass: 'animate-mage-soaked-tint',
      animKey: `p${idx}-soak-${reaction.seq}`,
    };
  }
  if (reaction.kind === 'hit-stagger' || isHit) {
    if (reaction.element === 'LIGHTNING') {
      return {
        poseClass: `animate-mage-electric-hover-${dir}`,
        tintClass: 'animate-mage-electric-tint',
        animKey: `p${idx}-elec-${reaction.seq}`,
      };
    }
    return {
      poseClass: `animate-mage-stagger-${dir}`,
      tintClass: 'animate-mage-red-tint',
      animKey: `p${idx}-hit-${reaction.seq}`,
    };
  }
  if (isCasting) {
    return {
      poseClass: 'animate-mage-hop',
      tintClass: '',
      animKey: `p${idx}-cast`,
    };
  }

  // Lingering status idle posture while between impacts
  if (fighter.statuses.some((s) => s.effectType === 'BURNING')) {
    return {
      poseClass: 'animate-mage-burn-flail',
      tintClass: 'animate-mage-burn-tint',
      animKey: `p${idx}-status-burn`,
    };
  }
  if (fighter.statuses.some((s) => s.effectType === 'SLOWED')) {
    return {
      poseClass: 'animate-mage-soaked-shiver',
      tintClass: 'animate-mage-soaked-tint',
      animKey: `p${idx}-status-soak`,
    };
  }

  return {
    poseClass: 'animate-mage-idle-bob',
    tintClass: '',
    animKey: `p${idx}-idle`,
  };
}

export const ArenaScene: React.FC<ArenaSceneProps> = ({
  active,
  fighters,
  activePlayer,
  focusPlayer = null,
  castingPlayer,
  hitPlayer,
  hitSeq,
  wizardReactions,
  flashArena,
  cameraShake,
  sceneCut,
  transientCaption,
  actionVisual,
  clashVisual,
  hideCharacters,
  floatingTexts,
  damageCounters,
  defenceState,
  reactionSlowMo,
  nextTurnPrompt,
  winner,
  isFullscreen,
  nightMode = false,
  onToggleFullscreen,
  onCounterCast,
  onTakeHit,
  onProceedNextTurn,
  onRestart,
  onReturnToRoom,
  onGoHome,
  rematchDisabled = false,
  rematchLabel,
  opponentStatus = null,
  onOpenPause,
  reserveTopRightSlot = false,
}) => {
  const viewportRef = useRef<HTMLElement | null>(null);
  const cameraLayerRef = useRef<HTMLDivElement | null>(null);
  const parallaxSkyRef = useRef<HTMLDivElement | null>(null);
  const worldTrackRef = useRef<HTMLDivElement | null>(null);
  const mageLRef = useRef<HTMLDivElement | null>(null);
  const mageRRef = useRef<HTMLDivElement | null>(null);
  const p0HudRef = useRef<HTMLDivElement | null>(null);
  const p1HudRef = useRef<HTMLDivElement | null>(null);
  const [threeVfxReady, setThreeVfxReady] = useState(true);
  const [cameraMode, setCameraMode] = useState<ArenaCameraMode>('cinema');

  const cameraRef = useRef<ArenaCameraState>({
    scrollPx: 0,
    targetScrollPx: 0,
    viewW: 960,
    viewH: 540,
    runwayW: 960 * ARENA_RUNWAY_SPAN,
    p0WorldX: getDefaultMageWorldX(0, 960),
    p1WorldX: getDefaultMageWorldX(1, 960),
  });

  // Live refs for the 60fps side-scrolling camera controller (zero React re-renders)
  const activeRef = useRef(active);
  activeRef.current = active;
  const wakeCameraLoopRef = useRef<(() => void) | null>(null);
  const activePlayerRef = useRef(activePlayer);
  activePlayerRef.current = activePlayer;
  const focusPlayerRef = useRef<0 | 1 | 'both' | null>(focusPlayer);
  focusPlayerRef.current = focusPlayer;
  const castingPlayerRef = useRef(castingPlayer);
  castingPlayerRef.current = castingPlayer;
  const hitPlayerRef = useRef(hitPlayer);
  hitPlayerRef.current = hitPlayer;
  const hideCharsRef = useRef(hideCharacters);
  hideCharsRef.current = hideCharacters;
  const actionRef = useRef(actionVisual);
  actionRef.current = actionVisual;
  const clashRef = useRef(clashVisual);
  clashRef.current = clashVisual;
  const floatingTextsRef = useRef(floatingTexts);
  floatingTextsRef.current = floatingTexts;
  const nextTurnOpenRef = useRef(nextTurnPrompt.open);
  nextTurnOpenRef.current = nextTurnPrompt.open;

  const effectiveReactionSlowMo: ReactionSlowMoState = reactionSlowMo ?? {
    active: defenceState.open,
    totalSeconds: defenceState.totalSeconds,
    openedAtMs: defenceState.openedAtMs,
    untimed: defenceState.untimed,
  };
  const reactionSlowMoRef = useRef<ReactionSlowMoState>(effectiveReactionSlowMo);
  reactionSlowMoRef.current = effectiveReactionSlowMo;

  const lastFocusedSideRef = useRef<0 | 1>(activePlayer);
  const wasActiveRef = useRef(false);
  const lastActionKeyRef = useRef('');
  const lastClashKeyRef = useRef('');
  const camFlightURef = useRef(0);
  const camResumeStartURef = useRef(ARENA_SLOWMO_START_U);
  const camPhaseStartRef = useRef({
    launch: performance.now(),
    hover: performance.now(),
    resume: performance.now(),
    stage2: performance.now(),
    clash: performance.now(),
  });

  useEffect(() => {
    const key = actionVisual ? `${actionVisual.id}-${actionVisual.phase}` : '';
    if (key === lastActionKeyRef.current) return;
    lastActionKeyRef.current = key;
    if (!actionVisual) return;

    const now = performance.now();
    if (actionVisual.phase === 'launching') {
      camPhaseStartRef.current.launch = now;
      camFlightURef.current = 0;
    } else if (actionVisual.phase === 'hover') {
      camPhaseStartRef.current.hover = now;
    } else if (actionVisual.phase === 'resuming-impact') {
      camPhaseStartRef.current.resume = now;
      camResumeStartURef.current = Math.max(
        ARENA_SLOWMO_START_U,
        Math.min(0.95, camFlightURef.current || ARENA_SLOWMO_START_U),
      );
    } else if (actionVisual.phase === 'stage2-approach') {
      camPhaseStartRef.current.stage2 = now;
    }

    if (
      actionVisual.phase === 'impact' ||
      actionVisual.phase === 'wave-sustain' ||
      actionVisual.phase === 'stage2-approach' ||
      actionVisual.phase === 'stage2'
    ) {
      lastFocusedSideRef.current = actionVisual.target;
    } else if (actionVisual.phase === 'spawning' || actionVisual.phase === 'stationary-pulse') {
      lastFocusedSideRef.current = actionVisual.caster;
    }
  }, [actionVisual]);

  useEffect(() => {
    const key = clashVisual ? `${clashVisual.id}-${clashVisual.phase}` : '';
    if (key === lastClashKeyRef.current) return;
    lastClashKeyRef.current = key;
    if (clashVisual) {
      camPhaseStartRef.current.clash = performance.now();
    }
  }, [clashVisual]);

  useEffect(() => {
    if (hitPlayer !== null) {
      lastFocusedSideRef.current = hitPlayer;
    }
  }, [hitPlayer]);

  useEffect(() => {
    let rafId = 0;
    let disposed = false;
    let lastTime = performance.now();

    const stepCamera = () => {
      rafId = 0;
      if (disposed) return;
      if (!activeRef.current) {
        wasActiveRef.current = false;
        return;
      }

      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const vp = viewportRef.current;
      const worldEl = worldTrackRef.current;
      const skyEl = parallaxSkyRef.current;
      const cam = cameraRef.current;

      if (vp) {
        const vw = Math.max(1, vp.clientWidth);
        const vh = Math.max(1, vp.clientHeight);
        const prevVw = cam.viewW;
        cam.viewW = vw;
        cam.viewH = vh;
        cam.runwayW = getRunwayWidth(vw);
        if (Math.abs(prevVw - vw) > 1 && prevVw > 1) {
          cam.scrollPx = Math.max(0, Math.min(getMaxCameraScroll(vw), (cam.scrollPx / prevVw) * vw));
        }

        const ml = mageLRef.current;
        const mr = mageRRef.current;
        cam.p0WorldX =
          !hideCharsRef.current && ml && ml.offsetWidth > 0
            ? ml.offsetLeft + ml.offsetWidth * 0.5
            : getDefaultMageWorldX(0, vw);
        cam.p1WorldX =
          !hideCharsRef.current && mr && mr.offsetWidth > 0
            ? mr.offsetLeft + mr.offsetWidth * 0.5
            : getDefaultMageWorldX(1, vw);

        const maxScroll = getMaxCameraScroll(vw);
        const act = actionRef.current;
        const cl = clashRef.current;

        let targetScroll = lastFocusedSideRef.current === 0 ? 0 : maxScroll;
        let dampLambda = 7.5;

        if (cl) {
          const clPts = getClashRunwayPoints(
            cl.incoming.casterId,
            cl.incoming.mode,
            cl.counter.casterId,
            cl.counter.mode,
            vw,
            cam.p0WorldX,
            cam.p1WorldX,
            hideCharsRef.current,
          );
          const elapsed = Math.max(0, now - camPhaseStartRef.current.clash);
          if (cl.phase === 'counter-manifest') {
            targetScroll =
              cl.counter.mode === 'STATIONARY'
                ? cl.counter.casterId === 0
                  ? 0
                  : maxScroll
                : clampCameraScroll(clPts.ctrStartX, vw);
            dampLambda = 8.5;
          } else if (cl.phase === 'resolve-breach' || cl.phase === 'resolve-surge') {
            const isIncWin = cl.resolution.winnerSide === 'incoming';
            const winDir = isIncWin ? clPts.incDir : clPts.ctrDir;
            const winTargetX = winDir > 0 ? cam.p1WorldX : cam.p0WorldX;
            const u = easeOutQuad(Math.min(1, elapsed / 800));
            const wx = clPts.clashX + (winTargetX - clPts.clashX) * u;
            targetScroll = clampCameraScroll(wx + winDir * vw * 0.14, vw);
            dampLambda = 13.0;
          } else {
            targetScroll = clampCameraScroll(clPts.clashX, vw);
            dampLambda = 10.0;
          }
        } else if (act && act.phase !== 'idle' && act.phase !== 'fizzle') {
          const pts = getSpellRunwayPoints(
            act.caster,
            act.target,
            act.mode,
            vw,
            cam.p0WorldX,
            cam.p1WorldX,
            hideCharsRef.current,
          );

          if (act.phase === 'spawning') {
            targetScroll =
              act.mode === 'STATIONARY'
                ? act.caster === 0
                  ? 0
                  : maxScroll
                : clampCameraScroll(pts.fromX + pts.dir * vw * 0.24, vw);
            dampLambda = 9.0;
          } else if (act.phase === 'stationary-pulse') {
            targetScroll = act.caster === 0 ? 0 : maxScroll;
            dampLambda = 8.0;
          } else if (act.phase === 'launching') {
            const elapsed = Math.max(0, now - camPhaseStartRef.current.launch);
            const flightU = evalLaunchFlightU(elapsed, ARENA_LAUNCH_MS);
            camFlightURef.current = Math.max(0, flightU);
            const spellX = pts.fromX + (pts.toX - pts.fromX) * flightU;
            // Lead ahead slightly in direction of travel so the runway opens in front of the spell
            targetScroll = clampCameraScroll(spellX + pts.dir * vw * 0.14, vw);
            dampLambda = 12.5;
          } else if (act.phase === 'hover') {
            const sm = reactionSlowMoRef.current;
            let slowP: number;
            if (sm.untimed) {
              slowP = Math.min(0.85, Math.max(0, (now - camPhaseStartRef.current.hover) / 18000));
            } else if (sm.active && sm.openedAtMs !== undefined) {
              slowP = Math.min(1, Math.max(0, (now - sm.openedAtMs) / Math.max(1000, sm.totalSeconds * 1000)));
            } else if (sm.active && sm.remainingMs !== undefined && sm.syncedAtMs !== undefined) {
              const liveRem = Math.max(0, sm.remainingMs - (now - sm.syncedAtMs));
              slowP = Math.min(1, Math.max(0, 1 - liveRem / Math.max(1000, sm.totalSeconds * 1000)));
            } else {
              slowP = Math.min(1, Math.max(0, (now - camPhaseStartRef.current.hover) / Math.max(1000, (sm.totalSeconds || 5) * 1000)));
            }
            const flightU = evalSlowMoFlightU(slowP);
            camFlightURef.current = flightU;
            const spellX = pts.fromX + (pts.toX - pts.fromX) * flightU;
            targetScroll = clampCameraScroll(spellX + pts.dir * vw * 0.06, vw);
            dampLambda = 8.0;
          } else if (act.phase === 'resuming-impact') {
            const elapsed = Math.max(0, now - camPhaseStartRef.current.resume);
            const flightU = evalResumeFlightU(camResumeStartURef.current, elapsed, ARENA_RESUME_MS);
            camFlightURef.current = flightU;
            const spellX = pts.fromX + (pts.toX - pts.fromX) * flightU;
            targetScroll = clampCameraScroll(spellX + pts.dir * vw * 0.16, vw);
            dampLambda = 14.5;
          } else if (act.phase === 'stage2-approach') {
            const elapsed = Math.max(0, now - camPhaseStartRef.current.stage2);
            if (elapsed < 220) {
              targetScroll = clampCameraScroll(pts.toX - pts.dir * vw * 0.22, vw);
              dampLambda = 9.5;
            } else {
              targetScroll = act.target === 0 ? 0 : maxScroll;
              dampLambda = 14.0;
            }
          } else {
            // impact, wave-sustain, stage2
            targetScroll = act.target === 0 ? 0 : maxScroll;
            dampLambda = 12.0;
          }
        } else {
          // Idle / reaction / between turns — focus on round/match winner, or center on both wizards for a draw
          if (hitPlayerRef.current !== null) {
            targetScroll = hitPlayerRef.current === 0 ? 0 : maxScroll;
            dampLambda = 6.5;
          } else if (castingPlayerRef.current !== null) {
            targetScroll = castingPlayerRef.current === 0 ? 0 : maxScroll;
            dampLambda = 6.5;
          } else if (focusPlayerRef.current === 'both') {
            targetScroll = maxScroll * 0.5;
            dampLambda = 3.6;
          } else if (focusPlayerRef.current !== null) {
            targetScroll = focusPlayerRef.current === 0 ? 0 : maxScroll;
            lastFocusedSideRef.current = focusPlayerRef.current;
            dampLambda = 3.6;
          } else if (floatingTextsRef.current.length > 0) {
            const latestTarget =
              floatingTextsRef.current[floatingTextsRef.current.length - 1].target;
            targetScroll = latestTarget === 0 ? 0 : maxScroll;
            dampLambda = 6.5;
          } else if (nextTurnOpenRef.current) {
            targetScroll = lastFocusedSideRef.current === 0 ? 0 : maxScroll;
            dampLambda = 6.5;
          } else {
            targetScroll = activePlayerRef.current === 0 ? 0 : maxScroll;
            lastFocusedSideRef.current = activePlayerRef.current;
            dampLambda = 6.5;
          }
        }

        cam.targetScrollPx = Math.max(0, Math.min(maxScroll, targetScroll));

        // Snap immediately when first entering Arena so the camera starts cleanly on the caster
        if (activeRef.current && !wasActiveRef.current) {
          cam.scrollPx = cam.targetScrollPx;
        } else {
          const alpha = 1 - Math.exp(-dampLambda * dt);
          cam.scrollPx += (cam.targetScrollPx - cam.scrollPx) * alpha;
          if (Math.abs(cam.targetScrollPx - cam.scrollPx) < 0.25) {
            cam.scrollPx = cam.targetScrollPx;
          }
        }
        wasActiveRef.current = activeRef.current;

        if (worldEl) {
          worldEl.style.transform = `translate3d(${-cam.scrollPx.toFixed(2)}px, 0, 0)`;
        }
        if (skyEl) {
          skyEl.style.transform = `translate3d(${(-cam.scrollPx * 0.36).toFixed(2)}px, 0, 0)`;
        }
      }

      rafId = requestAnimationFrame(stepCamera);
    };

    const wakeLoop = () => {
      if (disposed || rafId !== 0 || !activeRef.current) return;
      lastTime = performance.now();
      rafId = requestAnimationFrame(stepCamera);
    };

    wakeCameraLoopRef.current = wakeLoop;
    if (activeRef.current) {
      wakeLoop();
    }
    return () => {
      disposed = true;
      wakeCameraLoopRef.current = null;
      if (rafId !== 0) cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    if (active) {
      wakeCameraLoopRef.current?.();
    }
  }, [active]);

  useEffect(() => {
    const el = cameraLayerRef.current;
    if (!el || !cameraShake) return;
    el.classList.remove('animate-arena-camera-shake', 'animate-arena-camera-shake-heavy');
    void el.offsetWidth;
    el.classList.add(
      cameraShake.intensity === 'heavy'
        ? 'animate-arena-camera-shake-heavy'
        : 'animate-arena-camera-shake',
    );
  }, [cameraShake]);

  const selfFighter = fighters[activePlayer];
  const oppIndex: 0 | 1 = activePlayer === 0 ? 1 : 0;
  const pips = Array.from({ length: defenceState.totalSeconds }, (_, idx) => idx);

  const p0Motion = getWizardMotionClasses(
    0,
    wizardReactions[0],
    fighters[0],
    hitPlayer === 0,
    castingPlayer === 0,
  );
  const p1Motion = getWizardMotionClasses(
    1,
    wizardReactions[1],
    fighters[1],
    hitPlayer === 1,
    castingPlayer === 1,
  );

  const renderOverheadOpponentBar = (fighter: ArenaFighterState) => {
    const guardPower = fighter.activeWall?.contender?.baseClashPower ?? fighter.wardShield;
    return (
      <div className="flex flex-col items-center gap-0.5 mb-0.5">
        <HealthBar
          hp={fighter.hp}
          maxHp={fighter.maxHp}
          size="overhead"
          showMax={false}
        />
        {(fighter.activeWall || fighter.pendingStunSec > 0 || fighter.statuses.length > 0) && (
          <div className="flex flex-col items-center gap-0.5 text-[12px] leading-none max-w-[96px] text-center bg-[#efe0c2]/90 border border-[#0d0805] px-1 py-0.5">
            {fighter.activeWall && (
              <span className="text-[#1e3a8a] font-bold tabular-nums whitespace-nowrap">
                PWR {guardPower} · {fighter.activeWall.turnsRemaining}T
              </span>
            )}
            {(fighter.pendingStunSec > 0 || fighter.statuses.length > 0) && (
              <div className="flex flex-wrap items-center justify-center gap-1">
                {fighter.pendingStunSec > 0 && (
                  <span className="text-[#d62828] font-bold tabular-nums whitespace-nowrap">
                    -{formatSecondsShort(fighter.pendingStunSec)}
                  </span>
                )}
                {(() => {
                  const uniqueStatuses: Array<{ effectType: string; name: string; count: number }> = [];
                  for (const st of fighter.statuses) {
                    const name = st.label.split(' ')[0];
                    const existing = uniqueStatuses.find((u) => u.effectType === st.effectType);
                    if (existing) {
                      existing.count += 1;
                    } else {
                      uniqueStatuses.push({ effectType: st.effectType, name, count: 1 });
                    }
                  }
                  return uniqueStatuses.slice(0, 2).map((st) => (
                    <span key={st.effectType} className="text-[#b45309] whitespace-nowrap">
                      {st.name}
                      {st.count > 1 ? ` ×${st.count}` : ''}
                    </span>
                  ));
                })()}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const selfGuardPower =
    selfFighter.activeWall?.contender?.baseClashPower ?? selfFighter.wardShield;

  const dmgNumOutline =
    '-3px -3px 0 #0d0805, 3px -3px 0 #0d0805, -3px 3px 0 #0d0805, 3px 3px 0 #0d0805, 0 -3px 0 #0d0805, 0 3px 0 #0d0805, -3px 0 0 #0d0805, 3px 0 0 #0d0805, 0 6px 0 #0d0805';

  // Colourful damage-tier palette that climbs up the spectrum as cumulative damage increases
  const getDamageTierVisual = (total: number) => {
    if (total >= 63) {
      return {
        color: '#f0abfc',
        glow: '#d946ef',
        accentGlow: '#fde047',
        border: '#e879f9',
        badgeText: '#fdf4ff',
        scale: 1.2,
      };
    }
    if (total >= 48) {
      return {
        color: '#ff3b5c',
        glow: '#e11d48',
        accentGlow: '#fb923c',
        border: '#ff3b5c',
        badgeText: '#fff1f2',
        scale: 1.15,
      };
    }
    if (total >= 35) {
      return {
        color: '#fb923c',
        glow: '#ea580c',
        accentGlow: '#fde047',
        border: '#fb923c',
        badgeText: '#fff7ed',
        scale: 1.1,
      };
    }
    if (total >= 23) {
      return {
        color: '#fde047',
        glow: '#eab308',
        accentGlow: '#f97316',
        border: '#fde047',
        badgeText: '#fefce8',
        scale: 1.06,
      };
    }
    if (total >= 13) {
      return {
        color: '#4ade80',
        glow: '#16a34a',
        accentGlow: '#22d3ee',
        border: '#4ade80',
        badgeText: '#f0fdf4',
        scale: 1.03,
      };
    }
    return {
      color: '#38bdf8',
      glow: '#0284c7',
      accentGlow: '#67e8f9',
      border: '#38bdf8',
      badgeText: '#f0f9ff',
      scale: 1.0,
    };
  };

  const renderTargetDamageStack = (targetIdx: 0 | 1, align: 'center' | 'left' | 'right') => {
    const counter = damageCounters?.[targetIdx] ?? null;
    const dmgTier = counter ? getDamageTierVisual(counter.total) : null;
    const statusTexts = floatingTexts.filter((ft) => ft.target === targetIdx);
    const posCls =
      align === 'center'
        ? 'left-1/2 -translate-x-1/2 items-center'
        : align === 'left'
          ? 'left-0 items-start'
          : 'right-0 items-end';

    return (
      <div className={`pointer-events-none absolute bottom-full mb-2 sm:mb-3 z-30 flex flex-col gap-1 ${posCls}`}>
        {statusTexts.map((ft) => (
          <div
            key={ft.id}
            className="animate-dmg-float-pop-edge whitespace-nowrap font-px text-[10px] sm:text-[12px] leading-none border-[2.5px] px-2.5 py-1.5 max-w-[calc(100vw-24px)] truncate"
            style={{
              backgroundColor: `color-mix(in srgb, ${ft.color} 32%, #201710)`,
              borderColor: `color-mix(in srgb, ${ft.color} 72%, #fbf4e4)`,
              boxShadow: `2px 2px 0 #0d0805, 0 0 12px color-mix(in srgb, ${ft.color} 70%, transparent)`,
              animationDuration: ft.durationMs ? `${ft.durationMs}ms` : undefined,
            }}
          >
            <span
              style={{
                color: `color-mix(in srgb, ${ft.color} 34%, #fbf4e4)`,
                textShadow:
                  '1px 1px 0 #0d0805, -1px -1px 0 #0d0805, 1px -1px 0 #0d0805, -1px 1px 0 #0d0805',
              }}
            >
              {ft.text}
            </span>
          </div>
        ))}
        {counter && dmgTier && (
          <div
            key={`dmg-ctr-${targetIdx}-${counter.seq}`}
            className={`animate-dmg-counter-kick flex flex-col ${
              align === 'center' ? 'items-center' : align === 'left' ? 'items-start' : 'items-end'
            } select-none`}
          >
            <div
              className="font-px text-[26px] sm:text-[36px] md:text-[44px] leading-none tracking-tight whitespace-nowrap tabular-nums"
              style={{
                color: dmgTier.color,
                transform: `scale(${dmgTier.scale})`,
                transformOrigin: align === 'center' ? 'bottom center' : align === 'left' ? 'bottom left' : 'bottom right',
                textShadow: `${dmgNumOutline}, 0 0 14px ${dmgTier.glow}, 0 0 26px ${dmgTier.accentGlow}`,
              }}
            >
              -{counter.total}
            </div>
            {(counter.hits > 1 || counter.subLabel) && (
              <div
                className="mt-1 px-1.5 py-0.5 bg-[#201710] border-2 font-px text-[7.5px] sm:text-[8.5px] uppercase tracking-wider whitespace-nowrap"
                style={{
                  borderColor: dmgTier.border,
                  color: dmgTier.badgeText,
                  boxShadow: `2px 2px 0 #0d0805, 0 0 8px ${dmgTier.glow}`,
                }}
              >
                {counter.hits > 1 ? `${counter.hits} HITS` : ''}
                {counter.hits > 1 && counter.subLabel ? ' · ' : ''}
                {counter.subLabel ?? ''}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <section ref={viewportRef} className="relative w-full h-full overflow-clip bg-[#14100c] select-none">
      {/* Camera Shake Layer: wraps parallax sky, long scrolling runway, wizards, PixiJS FX, 3D Spell Studio VFX & impact flash */}
      <div ref={cameraLayerRef} className="absolute inset-0 will-change-transform">
        {flashArena && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-20 bg-[#dc2626]/20"
          />
        )}

        {/* Full 360° 3D Pixel-Art Arena Stage + Composite 3D Wizards + Back-Anchored Spells + Directional Portals */}
        <SpellStudioArenaLayer
          active={active}
          fighters={fighters}
          activePlayer={activePlayer}
          focusPlayer={focusPlayer}
          castingPlayer={castingPlayer}
          hitPlayer={hitPlayer}
          wizardReactions={wizardReactions}
          actionVisual={actionVisual}
          clashVisual={clashVisual}
          reactionSlowMo={effectiveReactionSlowMo}
          hideCharacters={hideCharacters}
          cameraMode={cameraMode}
          nightMode={nightMode}
          p0HudRef={p0HudRef}
          p1HudRef={p1HudRef}
          onReadyChange={setThreeVfxReady}
        />

        {/* Projected 3D Wizard Nameplates, Overhead Opponent Bars & Cumulative Damage Counters */}
        {threeVfxReady && !hideCharacters && (
          <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
            <div
              ref={p0HudRef}
              className="absolute top-0 left-0 flex flex-col items-center gap-0.5 will-change-transform"
              style={{ opacity: 0 }}
            >
              <div className="pointer-events-none relative w-full h-0">
                {renderTargetDamageStack(0, 'center')}
              </div>
              {oppIndex === 0 && renderOverheadOpponentBar(fighters[0])}
              <span className="font-px text-[8.5px] whitespace-nowrap px-1.5 py-0.5 bg-[#f8ece4] text-[#991b1b] border border-[#b91c1c]">
                {fighters[0].name}
              </span>
            </div>

            <div
              ref={p1HudRef}
              className="absolute top-0 left-0 flex flex-col items-center gap-0.5 will-change-transform"
              style={{ opacity: 0 }}
            >
              <div className="pointer-events-none relative w-full h-0">
                {renderTargetDamageStack(1, 'center')}
              </div>
              {oppIndex === 1 && renderOverheadOpponentBar(fighters[1])}
              <span className="font-px text-[8.5px] whitespace-nowrap px-1.5 py-0.5 bg-[#ebeef4] text-[#1e3a8a] border border-[#1d4ed8]">
                {fighters[1].name}
              </span>
            </div>
          </div>
        )}

        {/* 2D Fallback Parallax Sky (only rendered if WebGL 3D is unavailable) */}
        {!threeVfxReady && (
          <div
            ref={parallaxSkyRef}
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-[38%] left-0 will-change-transform"
            style={{ width: `${Math.round((1 + (ARENA_RUNWAY_SPAN - 1) * 0.36) * 100)}%` }}
          >
            <ArenaFallbackSkySvg />
          </div>
        )}

        {/* Unified Top HUD Bar: Active Player Health Bar + Arena Corner Controls (zero-overlap flexbox) */}
        <div
          className={`pointer-events-none absolute inset-x-2 sm:inset-x-4 mland:inset-x-2 top-[max(0.5rem,env(safe-area-inset-top,0px))] sm:top-[max(1rem,env(safe-area-inset-top,0px))] mland:top-[max(0.35rem,env(safe-area-inset-top,0px))] z-30 flex items-start justify-between gap-2 ${
            activePlayer === 0 ? 'flex-row' : 'flex-row-reverse'
          }`}
        >
          {!hideCharacters ? (
            <div
              className={`pointer-events-auto min-w-0 flex-1 max-w-[176px] sm:max-w-[210px] mland:max-w-[146px] bg-[#201710]/95 text-[#fbf4e4] border-[3px] mland:border-2 px-2 py-1 sm:px-2.5 sm:py-1.5 mland:px-1.5 mland:py-0.5 ${
                activePlayer === 0
                  ? 'border-[#b91c1c] pixel-shadow-red'
                  : 'border-[#1d4ed8] pixel-shadow-blue'
              }`}
              style={{
                borderTopWidth: '4px',
                borderTopColor: activePlayer === 0 ? '#d62828' : '#2563eb',
              }}
            >
              <div className="min-w-0">
                <ExpandableText
                  text={`P${activePlayer + 1} · ${selfFighter.name}`}
                  className={`font-px text-[7px] sm:text-[8px] mland:text-[6px] leading-snug ${
                    activePlayer === 0 ? 'text-[#fca5a5]' : 'text-[#93c5fd]'
                  }`}
                />
              </div>
              <HealthBar
                hp={selfFighter.hp}
                maxHp={selfFighter.maxHp}
                size="sm"
                showMax
                className="mt-1 mland:mt-0.5 w-full"
              />
              {(selfFighter.activeWall ||
                selfFighter.pendingStunSec > 0 ||
                selfFighter.statuses.length > 0) && (
                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px] sm:text-[14px] mland:text-[10.5px] leading-none">
                  {selfFighter.activeWall && (
                    <span className="text-[#93c5fd] font-bold tabular-nums">
                      Guard PWR {selfGuardPower} · {selfFighter.activeWall.turnsRemaining}T
                    </span>
                  )}
                  {selfFighter.pendingStunSec > 0 && (
                    <span className="text-[#fca5a5] font-bold tabular-nums">
                      Stun -{formatSecondsShort(selfFighter.pendingStunSec)}
                    </span>
                  )}
                  {selfFighter.statuses[0] && (
                    <div className="min-w-0 max-w-full">
                      <ExpandableText
                        text={selfFighter.statuses[0].label}
                        className="text-[#f4d18b] leading-tight"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div />
          )}

          {/* Arena Corner Controls: Opponent Live Status + Camera Mode + Pause Menu */}
          <div className="pointer-events-auto shrink-0 flex items-center gap-1.5 sm:gap-2 mland:gap-1">
            {opponentStatus && (
              <div
                title={`${opponentStatus.nickname}: ${opponentStatus.activityLabel}`}
                className="border-[3px] mland:border-2 border-[#0d0805] bg-[#faf3e2]/95 px-2 py-1 sm:px-2.5 sm:py-1.5 mland:px-1.5 mland:py-0.5 flex items-center gap-1.5 max-w-[165px] sm:max-w-[230px]"
              >
                <span
                  className={`w-2 h-2 shrink-0 inline-block ${
                    opponentStatus.presence === 'connected'
                      ? 'bg-[#16a34a]'
                      : opponentStatus.presence === 'reconnecting'
                        ? 'bg-[#f59e0b] animate-pulse'
                        : opponentStatus.presence === 'in-room'
                          ? 'bg-[#1d4ed8]'
                          : 'bg-[#71717a]'
                  }`}
                />
                <div className="min-w-0 leading-none">
                  <div className="font-px text-[6.5px] sm:text-[7px] text-[#1f150d] truncate">
                    {opponentStatus.nickname}
                  </div>
                  <div className="text-[12px] sm:text-[13px] mland:text-[10.5px] text-[#5a422d] truncate leading-tight">
                    {opponentStatus.activityLabel}
                  </div>
                </div>
              </div>
            )}
            {threeVfxReady && (
              <button
                type="button"
                onClick={() => setCameraMode((prev) => (prev === 'cinema' ? 'side' : 'cinema'))}
                aria-label={cameraMode === 'cinema' ? 'Switch to Side View Camera' : 'Switch to 3D Cinema Camera'}
                title={cameraMode === 'cinema' ? 'Switch to Side View Camera' : 'Switch to 3D Cinema Camera'}
                className={`border-[3px] mland:border-2 bg-[#201710]/95 hover:bg-[#312318] text-[#f4d18b] px-2 py-1.5 sm:px-2.5 sm:py-2 mland:px-1.5 mland:py-1 flex items-center gap-1 cursor-pointer transition-colors ${
                  activePlayer === 0
                    ? 'border-[#b91c1c] pixel-shadow-red-sm'
                    : 'border-[#1d4ed8] pixel-shadow-blue-sm'
                }`}
              >
                <span className="font-px text-[7px] sm:text-[8px] mland:text-[6.5px] whitespace-nowrap">
                  {cameraMode === 'cinema' ? '3D Cam' : 'Side Cam'}
                </span>
              </button>
            )}
            {reserveTopRightSlot ? (
              <div aria-hidden="true" className="w-[116px] sm:w-[132px] mland:w-[88px] shrink-0" />
            ) : onOpenPause ? (
              <button
                type="button"
                onClick={onOpenPause}
                aria-label="Open Pause Menu"
                title="Pause Menu (SFX, Fullscreen, Exit)"
                className={`border-[3px] mland:border-2 bg-[#201710]/95 hover:bg-[#312318] text-[#f4d18b] p-1.5 sm:p-2 mland:p-1 flex items-center gap-1.5 mland:gap-1 cursor-pointer transition-colors ${
                  activePlayer === 0
                    ? 'border-[#b91c1c] pixel-shadow-red-sm'
                    : 'border-[#1d4ed8] pixel-shadow-blue-sm'
                }`}
              >
                <PausePixelIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 mland:w-3 mland:h-3 shrink-0" />
                <span className="hidden sm:inline mland:hidden font-px text-[8px] whitespace-nowrap">Pause</span>
              </button>
            ) : (
              <>
                {onGoHome && (
                  <button
                    type="button"
                    onClick={onGoHome}
                    aria-label="Return to Home Screen"
                    title="Return to Home Screen"
                    className={`border-[3px] mland:border-2 bg-[#201710]/95 hover:bg-[#312318] text-[#f4d18b] p-1.5 sm:p-2 mland:p-1 flex items-center gap-1.5 cursor-pointer transition-colors ${
                      activePlayer === 0
                        ? 'border-[#b91c1c] pixel-shadow-red-sm'
                        : 'border-[#1d4ed8] pixel-shadow-blue-sm'
                    }`}
                  >
                    <HomePixelIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 mland:w-3 mland:h-3 shrink-0" />
                    <span className="hidden sm:inline mland:hidden font-px text-[8px] whitespace-nowrap">Home</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                  title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                  className={`border-[3px] mland:border-2 bg-[#201710]/95 hover:bg-[#312318] text-[#f4d18b] p-1.5 sm:p-2 mland:p-1 flex items-center gap-1.5 cursor-pointer transition-colors ${
                    activePlayer === 0
                      ? 'border-[#b91c1c] pixel-shadow-red-sm'
                      : 'border-[#1d4ed8] pixel-shadow-blue-sm'
                  }`}
                >
                  <FullscreenPixelIcon isFullscreen={isFullscreen} className="w-3.5 h-3.5 sm:w-4 sm:h-4 mland:w-3 mland:h-3 shrink-0" />
                  <span className="hidden sm:inline mland:hidden font-px text-[8px] whitespace-nowrap">
                    {isFullscreen ? 'Exit Full' : 'Fullscreen'}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Kinetic Unboxed Clash Typography ("CLASH!" -> "P1 WON!" / "P2 WON!" / "DRAW!") */}
        {clashVisual &&
          (clashVisual.phase === 'clash-lock' ||
            clashVisual.phase === 'resolve-nullify' ||
            clashVisual.phase === 'resolve-breach' ||
            clashVisual.phase === 'resolve-surge' ||
            clashVisual.phase === 'resolve-standoff') &&
          (() => {
            const isLock = clashVisual.phase === 'clash-lock';
            const isWin =
              clashVisual.phase === 'resolve-breach' || clashVisual.phase === 'resolve-surge';
            const isSurge = clashVisual.phase === 'resolve-surge';
            const isWallBlock =
              clashVisual.resolution.outcome === 'COUNTER_WALL_NULLIFY' ||
              clashVisual.resolution.outcome === 'INCOMING_WALL_NULLIFY';
            const winnerContender =
              clashVisual.resolution.winnerSide === 'incoming'
                ? clashVisual.incoming
                : clashVisual.counter;
            const winnerSeat = winnerContender.casterId;
            const winnerTag = winnerSeat === 0 ? 'P1' : 'P2';
            const winnerName = fighters[winnerSeat].name;

            const verdictHeadline = isWin
              ? `${winnerTag} WON!`
              : 'DRAW!';

            const accentColor = isLock
              ? clashVisual.resolution.elementInteraction.tintColor
              : isWin
                ? winnerSeat === 0
                  ? '#ef4444'
                  : '#3b82f6'
                : clashVisual.phase === 'resolve-standoff'
                  ? '#fde047'
                  : '#38bdf8';

            const subLine = isLock
              ? `${ELEMENT_VISUALS[clashVisual.incoming.element].name} VS ${ELEMENT_VISUALS[clashVisual.counter.element].name}`
              : isWin
                ? `${winnerName}${isSurge ? ' · POWER SURGE +35%' : ' · WALL BREACHED!'}`
                : isWallBlock
                  ? `BLOCKED · ${clashVisual.resolution.headline}`
                  : clashVisual.resolution.headline || 'MUTUAL NULLIFY';

            const heavyOutline =
              '-3px -3px 0 #0d0805, 3px -3px 0 #0d0805, -3px 3px 0 #0d0805, 3px 3px 0 #0d0805, 0 -3px 0 #0d0805, 0 3px 0 #0d0805, -3px 0 0 #0d0805, 3px 0 0 #0d0805, 0 6px 0 #0d0805';
            const subOutline =
              '-2px -2px 0 #0d0805, 2px -2px 0 #0d0805, -2px 2px 0 #0d0805, 2px 2px 0 #0d0805, 0 3px 0 #0d0805';

            return (
              <div
                key={`${clashVisual.id}-${clashVisual.phase}`}
                className="pointer-events-none absolute inset-x-3 top-[12%] sm:top-[10%] mland:top-[8%] z-30 flex flex-col items-center text-center select-none"
              >
                {isLock ? (
                  <>
                    <div
                      className="animate-clash-word-1 font-px uppercase tracking-wider leading-none text-[30px] sm:text-[46px] md:text-[58px] mland:text-[26px] text-[#fbf4e4]"
                      style={{
                        textShadow: `${heavyOutline}, 0 10px 0 ${accentColor}`,
                      }}
                    >
                      CLASH!
                    </div>
                    <div
                      className="animate-clash-sub-in mt-2.5 mland:mt-1.5 font-px uppercase tracking-widest text-[9px] sm:text-[11px] mland:text-[8px] text-[#fbf4e4]"
                      style={{ textShadow: subOutline }}
                    >
                      {subLine}
                    </div>
                  </>
                ) : (
                  <>
                    <div
                      className="animate-clash-word-1 font-px uppercase tracking-widest leading-none text-[20px] sm:text-[28px] md:text-[36px] mland:text-[16px] text-[#fbf4e4]"
                      style={{ textShadow: heavyOutline }}
                    >
                      CLASH
                    </div>
                    <div
                      className="animate-clash-word-2 mt-1.5 sm:mt-2 mland:mt-1 font-px uppercase tracking-wider leading-none text-[34px] sm:text-[54px] md:text-[68px] mland:text-[28px]"
                      style={{
                        color: accentColor,
                        textShadow: `${heavyOutline}, 0 9px 0 #0d0805${isSurge ? ', 0 0 22px #facc15' : ''}`,
                      }}
                    >
                      {verdictHeadline}
                    </div>
                    <div
                      className="animate-clash-sub-in mt-2.5 mland:mt-1.5 px-3 mland:px-2 py-1 mland:py-0.5 bg-[#201710]/92 border-2 font-px uppercase tracking-wider text-[9px] sm:text-[11px] mland:text-[7.5px] text-[#fbf4e4]"
                      style={{
                        borderColor: isSurge ? '#facc15' : accentColor,
                        boxShadow: '3px 3px 0 #0d0805',
                      }}
                    >
                      {subLine}
                    </div>
                  </>
                )}
              </div>
            );
          })()}

        {/* Minimal Transient Caption (dropped below corner HUD on mobile to prevent overlap) */}
        {transientCaption && !clashVisual && (
          <div className="pointer-events-none absolute top-[72px] sm:top-4 mland:top-2 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-24px)] mland:max-w-[52%]">
            <div className="border-2 border-[#8b7257] bg-[#201710]/92 text-[#fbf4e4] font-px text-[8px] sm:text-[8.5px] mland:text-[6.5px] leading-snug px-2.5 sm:px-3 mland:px-2 py-1 sm:py-1.5 mland:py-0.5 text-center break-words">
              {transientCaption}
            </div>
          </div>
        )}

        {/* 2D Fallback World Track & PixiJS FX (only rendered when WebGL 3D is unavailable) */}
        {!threeVfxReady && (
          <>
            <div
              ref={worldTrackRef}
              className="absolute inset-y-0 left-0 will-change-transform"
              style={{ width: `${Math.round(ARENA_RUNWAY_SPAN * 100)}%` }}
            >
              <div className="absolute left-0 right-0 top-[calc(62%+4px)] bottom-0 bg-[#bda582]">
                <svg className="w-full h-full" preserveAspectRatio="none" aria-hidden="true">
                  <defs>
                    <pattern id="arena-dots" width="24" height="16" patternUnits="userSpaceOnUse">
                      <rect x="4" y="4" width="4" height="4" fill="#9e8664" />
                      <rect x="16" y="12" width="4" height="4" fill="#9e8664" />
                    </pattern>
                  </defs>
                  <rect width="100%" height="100%" fill="url(#arena-dots)" />
                </svg>
              </div>
              <div className="absolute left-0 right-0 top-[62%] h-[4px] bg-[#201710]" />

              <div aria-hidden="true" className="pointer-events-none absolute inset-0">
                {[20, 35, 50, 65, 80].map((pct) => {
                  const isCenter = pct === 50;
                  return (
                    <div
                      key={pct}
                      className="absolute bottom-[38%] -translate-x-1/2 flex flex-col items-center"
                      style={{ left: `${pct}%` }}
                    >
                      <div
                        className={`border-2 border-[#201710]/35 bg-[#d6c8ae] ${
                          isCenter ? 'w-5 h-7' : 'w-3 h-4'
                        }`}
                      />
                      <div
                        className={`bg-[#201710]/25 ${isCenter ? 'w-9 h-[3px] mt-0.5' : 'w-5 h-[2px] mt-0.5'}`}
                      />
                    </div>
                  );
                })}
                {[16, 28, 42, 58, 72, 84].map((pct) => (
                  <div
                    key={`ground-mark-${pct}`}
                    className="absolute top-[69%] -translate-x-1/2 flex items-center gap-1.5 opacity-45"
                    style={{ left: `${pct}%` }}
                  >
                    <span className="block w-3 h-1 bg-[#7c6952]" />
                    <span className="block w-1.5 h-1 bg-[#201710]" />
                    <span className="block w-3 h-1 bg-[#7c6952]" />
                  </div>
                ))}
              </div>

              <div
                ref={mageLRef}
                className={`absolute bottom-[38%] flex flex-col items-center gap-1 transition-opacity duration-300 ${
                  hideCharacters
                    ? 'opacity-0 pointer-events-none left-[1.6%] sm:left-[2.3%]'
                    : 'left-[1.6%] sm:left-[2.3%]'
                }`}
                style={{
                  transform:
                    !hideCharacters &&
                    actionVisual &&
                    actionVisual.caster === 0 &&
                    actionVisual.recoilOffset !== 0
                      ? `translateX(${actionVisual.recoilOffset}px)`
                      : undefined,
                }}
              >
                {!hideCharacters && renderTargetDamageStack(0, 'left')}

                {oppIndex === 0 && renderOverheadOpponentBar(fighters[0])}

                <span className="font-px text-[8.5px] whitespace-nowrap px-1.5 py-0.5 bg-[#f8ece4] text-[#991b1b] border border-[#b91c1c]">
                  {fighters[0].name}
                </span>
                <div
                  key={`${p0Motion.animKey}-${hitPlayer === 0 ? hitSeq : 0}`}
                  className={`relative ${p0Motion.poseClass}`}
                >
                  <div className={p0Motion.tintClass}>
                    <WizardSprite
                      playerIndex={0}
                      isHit={
                        hitPlayer === 0 ||
                        wizardReactions[0].kind === 'stun-knockdown' ||
                        wizardReactions[0].kind === 'burn-flail'
                      }
                      className="w-[64px] h-[92px] md:w-[82px] md:h-[116px]"
                    />
                  </div>
                </div>
              </div>

              <div
                ref={mageRRef}
                className={`absolute bottom-[38%] flex flex-col items-center gap-1 transition-opacity duration-300 ${
                  hideCharacters
                    ? 'opacity-0 pointer-events-none right-[1.6%] sm:right-[2.3%]'
                    : 'right-[1.6%] sm:right-[2.3%]'
                }`}
                style={{
                  transform:
                    !hideCharacters &&
                    actionVisual &&
                    actionVisual.caster === 1 &&
                    actionVisual.recoilOffset !== 0
                      ? `translateX(${actionVisual.recoilOffset}px)`
                      : undefined,
                }}
              >
                {!hideCharacters && renderTargetDamageStack(1, 'right')}

                {oppIndex === 1 && renderOverheadOpponentBar(fighters[1])}

                <span className="font-px text-[8.5px] whitespace-nowrap px-1.5 py-0.5 bg-[#ebeef4] text-[#1e3a8a] border border-[#1d4ed8]">
                  {fighters[1].name}
                </span>
                <div
                  key={`${p1Motion.animKey}-${hitPlayer === 1 ? hitSeq : 0}`}
                  className={`relative ${p1Motion.poseClass}`}
                >
                  <div className={p1Motion.tintClass}>
                    <WizardSprite
                      playerIndex={1}
                      isHit={
                        hitPlayer === 1 ||
                        wizardReactions[1].kind === 'stun-knockdown' ||
                        wizardReactions[1].kind === 'burn-flail'
                      }
                      className="w-[64px] h-[92px] md:w-[82px] md:h-[116px]"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="pointer-events-none absolute inset-0">
              <PixiArenaFx
                active={active}
                fighters={fighters}
                activePlayer={activePlayer}
                actionVisual={actionVisual}
                clashVisual={clashVisual}
                reactionSlowMo={effectiveReactionSlowMo}
                hideCharacters={hideCharacters}
                wizardReactions={wizardReactions}
                mageLRef={mageLRef}
                mageRRef={mageRRef}
                cameraRef={cameraRef}
                renderSpells
              />
            </div>
          </>
        )}
      </div>

      {/* Crisp Cutscene Shutter Wipe Transition between Attack, Clash, and Result Scenes */}
      {sceneCut && (
        <div
          key={sceneCut.id}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-50 overflow-hidden flex items-center justify-center"
        >
          <div
            className="animate-scene-cut-wipe absolute inset-y-0 -inset-x-8 bg-[#14100c] flex flex-col justify-center"
            style={{
              borderTop: `8px solid ${sceneCut.accent}`,
              borderBottom: `8px solid ${sceneCut.accent}`,
            }}
          >
            <div
              className="w-full h-1.5 opacity-80 mb-3"
              style={{ backgroundColor: sceneCut.accent }}
            />
            <div
              className="w-full h-0.5 opacity-45"
              style={{ backgroundColor: '#fbf4e4' }}
            />
            <div
              className="w-full h-1.5 opacity-80 mt-3"
              style={{ backgroundColor: sceneCut.accent }}
            />
          </div>
          <div
            className="animate-scene-cut-label relative z-10 border-[4px] border-[#f4d18b] bg-[#201710] px-5 py-3 text-[#fbf4e4] font-px text-[12px] sm:text-[15px] tracking-wide whitespace-nowrap"
            style={{ boxShadow: `6px 6px 0 ${sceneCut.accent}` }}
          >
            {sceneCut.label}
          </div>
        </div>
      )}

      {/* Reaction Window: Counter-Cast against Projectile OR Stationary Guard */}
      {defenceState.open &&
        (() => {
          const defenderSeat = defenceState.defenderId ?? oppIndex;
          const defRed = defenderSeat === 0;
          return (
            <div
              role="status"
              className={`absolute inset-x-3 bottom-[max(1rem,calc(env(safe-area-inset-bottom,0px)+14px))] sm:bottom-[max(1.5rem,calc(env(safe-area-inset-bottom,0px)+18px))] mland:bottom-[max(0.45rem,env(safe-area-inset-bottom,0px))] sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[min(94%,470px)] mland:inset-x-auto mland:left-1/2 mland:-translate-x-1/2 mland:w-[min(86%,380px)] z-30 border-[4px] mland:border-[3px] bg-[#efe0c2] p-3 sm:p-3.5 mland:p-2 ${
                defRed
                  ? 'border-[#b91c1c] pixel-shadow-red'
                  : 'border-[#1d4ed8] pixel-shadow-blue'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <ExpandableText
                    text={`${defenceState.defenderName}: Counter or Yield`}
                    className={`font-px text-[9px] sm:text-[10px] mland:text-[7.5px] leading-relaxed mland:leading-tight ${
                      defRed ? 'text-[#991b1b]' : 'text-[#1e3a8a]'
                    }`}
                  />
                </div>
                <span className="font-px text-[8px] mland:text-[6.5px] text-[#5a422d] tabular-nums whitespace-nowrap shrink-0 mt-0.5">
                  PWR {defenceState.incomingClashPower}
                  {defenceState.incomingMode === 'STATIONARY' ? ' ×1.35' : ''}
                </span>
              </div>

              <div className="mt-1 mland:mt-0.5 flex items-start gap-2 mland:gap-1.5 text-[15px] sm:text-[17px] mland:text-[12.5px] leading-snug text-[#4a3625]">
                <ElementPixelIcon element={defenceState.incomingElement} className="w-4 h-4 mland:w-3 mland:h-3 shrink-0 mt-0.5" />
                <span className="min-w-0">
                  <strong className="text-[#1f150d]">{defenceState.incomingSpellName}</strong> ·{' '}
                  {ELEMENT_VISUALS[defenceState.incomingElement].name}{' '}
                  {ALL_FORM_SPECS[defenceState.incomingForm].displayLabel}{' '}
                  {defenceState.incomingMode === 'STATIONARY' ? '(Stationary Guard)' : '(Projectile)'}
                </span>
              </div>

              {!defenceState.untimed && (
                <div className="flex gap-1 my-2 sm:my-2.5 mland:my-1">
                  {pips.map((i) => (
                    <span
                      key={i}
                      className={`flex-1 h-3 sm:h-3.5 mland:h-2 border-2 ${
                        defRed ? 'border-[#7f1d1d]' : 'border-[#1e3a8a]'
                      } ${
                        i < defenceState.secondsLeft
                          ? defRed
                            ? 'bg-[#d62828]'
                            : 'bg-[#1d4ed8]'
                          : defRed
                            ? 'bg-[#f8ece4]'
                            : 'bg-[#ebeef4]'
                      }`}
                    />
                  ))}
                </div>
              )}

              <div
                className={`grid items-center gap-2 sm:gap-2.5 mland:gap-1.5 ${
                  defenceState.untimed ? 'grid-cols-2 mt-2.5 mland:mt-1.5' : 'grid-cols-[auto_1fr_1fr]'
                }`}
              >
                {!defenceState.untimed && (
                  <span
                    className={`font-px text-[13px] sm:text-[15px] mland:text-[11px] min-w-[26px] sm:min-w-[34px] mland:min-w-[22px] text-center tabular-nums ${
                      defRed ? 'text-[#b91c1c]' : 'text-[#1d4ed8]'
                    }`}
                  >
                    {defenceState.secondsLeft}
                  </span>
                )}
                <button
                  type="button"
                  data-tutorial-target="arena-counter-btn"
                  onClick={onCounterCast}
                  className={`pixel-btn w-full text-white text-[7.5px] sm:text-[9px] mland:text-[7px] leading-snug min-h-[44px] mland:min-h-[30px] px-2 sm:px-2.5 mland:px-1.5 py-1.5 mland:py-1 text-center whitespace-normal sm:whitespace-nowrap cursor-pointer ${
                    defRed
                      ? 'bg-[#d62828] hover:bg-[#b91c1c] border-[#7f1d1d]'
                      : 'bg-[#1d4ed8] hover:bg-[#1e40af] border-[#1e3a8a]'
                  }`}
                >
                  {defenceState.untimed
                    ? 'Counter Cast (No Timer)'
                    : `Counter Cast (${defenceState.counterDrawSec}s)`}
                </button>
                <button
                  type="button"
                  onClick={onTakeHit}
                  disabled={Boolean(defenceState.disableTakeHit)}
                  className={`pixel-btn w-full bg-[#faf3e2] text-[7.5px] sm:text-[9px] mland:text-[7px] leading-snug min-h-[44px] mland:min-h-[30px] px-2 sm:px-2.5 mland:px-1.5 py-1.5 mland:py-1 text-center whitespace-normal sm:whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    defRed
                      ? 'hover:bg-[#f2e4c7] text-[#7f1d1d] border-[#991b1b]'
                      : 'hover:bg-[#f2e4c7] text-[#1e3a8a] border-[#1e40af]'
                  }`}
                >
                  {defenceState.incomingMode === 'STATIONARY' ? 'Let Guard Stand' : 'Take Hit'}
                </button>
              </div>
            </div>
          );
        })()}

      {/* Manual Proceed Button — color-coded for upcoming player */}
      {nextTurnPrompt.open && !defenceState.open && !winner && (
        <div className="absolute inset-x-3 bottom-[max(1rem,calc(env(safe-area-inset-bottom,0px)+14px))] sm:bottom-[max(1.5rem,calc(env(safe-area-inset-bottom,0px)+18px))] mland:bottom-[max(0.5rem,env(safe-area-inset-bottom,0px))] sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[min(92%,400px)] mland:inset-x-auto mland:left-1/2 mland:-translate-x-1/2 mland:w-[min(80%,310px)] z-30">
          <button
            type="button"
            onClick={onProceedNextTurn}
            className={`pixel-btn w-full text-white text-[8.5px] sm:text-[10px] mland:text-[7.5px] leading-snug min-h-[48px] sm:min-h-[52px] mland:min-h-[34px] px-3 sm:px-4 mland:px-2.5 py-2 mland:py-1 text-center whitespace-normal cursor-pointer ${
              nextTurnPrompt.nextPlayerId === 0
                ? 'bg-[#d62828] hover:bg-[#b91c1c]'
                : 'bg-[#1d4ed8] hover:bg-[#1e40af]'
            }`}
          >
            Proceed to P{nextTurnPrompt.nextPlayerId + 1} · {nextTurnPrompt.nextPlayerName}&apos;s
            Turn →
          </button>
        </div>
      )}

      {/* Match Victory Modal */}
      {winner && (
        <div className="absolute inset-0 z-40 bg-[#14100c]/65 flex items-center justify-center p-4 mland:p-2">
          <div
            className={`w-full max-w-md mland:max-w-sm border-[4px] mland:border-[3px] bg-[#efe0c2] p-5 sm:p-6 mland:p-3.5 text-center space-y-4 mland:space-y-2 ${
              winner.id === 0
                ? 'border-[#b91c1c] pixel-shadow-red'
                : 'border-[#1d4ed8] pixel-shadow-blue'
            }`}
          >
            <div
              className={`font-px text-[14px] mland:text-[11px] leading-relaxed ${
                winner.id === 0 ? 'text-[#991b1b]' : 'text-[#1e3a8a]'
              }`}
            >
              {winner.name} Wins!
            </div>
            <p className="text-[20px] mland:text-[15px] text-[#4a3625]">
              Remaining HP: {winner.hp}/{winner.maxHp}.{' '}
              {opponentStatus && opponentStatus.presence === 'in-room'
                ? `${opponentStatus.nickname} returned to the room lobby.`
                : opponentStatus && opponentStatus.presence === 'left-room'
                  ? `${opponentStatus.nickname} left the room.`
                  : 'Both spellbooks are ready for a rematch.'}
            </p>
            <div className="flex flex-col-reverse sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-center gap-2.5 mland:gap-2">
              {onReturnToRoom ? (
                <button
                  type="button"
                  onClick={onReturnToRoom}
                  className={`pixel-btn min-w-0 sm:flex-1 text-[9px] mland:text-[7.5px] leading-snug min-h-[46px] mland:min-h-[34px] px-3 mland:px-2.5 py-2 mland:py-1 text-center whitespace-normal cursor-pointer bg-[#faf3e2] ${
                    winner.id === 0
                      ? 'text-[#7f1d1d] border-[#991b1b] hover:bg-[#f2e4c7]'
                      : 'text-[#1e3a8a] border-[#1e40af] hover:bg-[#f2e4c7]'
                  }`}
                >
                  Back to Room
                </button>
              ) : onGoHome ? (
                <button
                  type="button"
                  onClick={onGoHome}
                  className={`pixel-btn min-w-0 sm:flex-1 text-[9.5px] mland:text-[7.5px] leading-snug min-h-[46px] mland:min-h-[34px] px-3.5 mland:px-2.5 py-2 mland:py-1 text-center whitespace-normal cursor-pointer bg-[#faf3e2] ${
                    winner.id === 0
                      ? 'text-[#7f1d1d] border-[#991b1b] hover:bg-[#f2e4c7]'
                      : 'text-[#1e3a8a] border-[#1e40af] hover:bg-[#f2e4c7]'
                  }`}
                >
                  Home
                </button>
              ) : null}
              <button
                type="button"
                disabled={rematchDisabled}
                onClick={onRestart}
                className={`pixel-btn min-w-0 sm:flex-1 text-white text-[9.5px] mland:text-[7.5px] leading-snug min-h-[46px] mland:min-h-[34px] px-3.5 mland:px-2.5 py-2 mland:py-1 text-center whitespace-normal cursor-pointer disabled:opacity-55 ${
                  winner.id === 0
                    ? 'bg-[#d62828] hover:bg-[#b91c1c] border-[#7f1d1d]'
                    : 'bg-[#1d4ed8] hover:bg-[#1e40af] border-[#1e3a8a]'
                }`}
              >
                {rematchLabel ?? 'Play Again'}
              </button>
            </div>
            {onReturnToRoom && onGoHome && (
              <button
                type="button"
                onClick={onGoHome}
                className="font-px text-[8px] text-[#5a422d] hover:text-[#1f150d] underline underline-offset-4 cursor-pointer"
              >
                Leave Room (Home)
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
