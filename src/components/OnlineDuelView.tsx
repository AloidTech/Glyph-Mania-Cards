import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Wifi } from 'lucide-react';
import {
  ARENA_LAUNCH_MS,
  ARENA_RESUME_MS,
  ARENA_SLOWMO_START_U,
  evalSlowMoFlightU,
} from '../engine/arenaRunway';
import { retroAudio } from '../engine/audio';
import type { GlyphRecognizer } from '../engine/glyphRecognizer';
import { resolveGlyph, shouldPopupErrorLive } from '../engine/glyphResolver';
import type {
  CastRevealEvent,
  DirectHitEvent,
  OnlineFighterSnapshot,
  RoomSnapshot,
} from '../engine/multiplayerTypes';
import {
  ALL_FORM_SPECS,
  ELEMENT_VISUALS,
  FORM_SPECS,
  formatSecondsShort,
  ingestReading,
} from '../engine/sigilRegistry';
import type {
  ClashContender,
  FormKey,
  GlyphIssue,
  IngestedReading,
  MovementMode,
  SlotKey,
  Stroke,
  WizardReactionState,
} from '../engine/types';
import type { ConnectionState, MultiplayerSocketClient } from '../services/multiplayerClient';
import {
  ArenaScene,
  type ArenaActionVisual,
  type ArenaClashVisual,
  type ArenaDefenceState,
  type ArenaFighterState,
  type DamageCounterState,
  type FloatingTextEvent,
} from './ArenaScene';
import { CardPlayScene } from './CardPlayScene';
import { ConfirmLeaveModal } from './ConfirmLeaveModal';
import { DiagnosticsTabs } from './DiagnosticsTabs';
import { DisconnectGraceOverlay } from './DisconnectGraceOverlay';
import { ErrorToastPopup } from './ErrorToastPopup';
import { ExpandableText } from './ExpandableText';
import { FloatingDrawToolbar } from './FloatingDrawToolbar';
import { HealthBar } from './HealthBar';
import { HudTimerBar } from './HudTimerBar';
import { MatchIntroOverlay } from './MatchIntroOverlay';
import { OpponentCardBackScene } from './OpponentCardBackScene';
import { PauseMenuModal } from './PauseMenuModal';
import type { PhenoFlashData } from './PhenoFlashOverlay';
import {
  ConcordanceBookIcon,
  ElementPixelIcon,
  PausePixelIcon,
} from './PixelIcons';
import { QuickStampBar } from './QuickStampBar';
import { type DrawTool, SpellCard } from './SpellCard';
import {
  StabilityDeductionOverlay,
  type StabilityDeductionChoice,
  type StabilityDeductionOverlayData,
} from './StabilityDeductionOverlay';
import { StabilityPreviewPanel } from './StabilityPreviewPanel';
import { type TurnCalloutData, TurnCalloutOverlay } from './TurnCalloutOverlay';

interface OnlineDuelViewProps {
  snapshot: RoomSnapshot;
  socket: MultiplayerSocketClient;
  connectionState: ConnectionState;
  recognizer: GlyphRecognizer;
  recognizerMode: 'loading' | 'tfjs' | 'geometric-fallback';
  recognizerNote: string;
  latestCastReveal: CastRevealEvent | null;
  latestPreviewRelease: { seq: number; event?: CastRevealEvent } | null;
  castRejectedSeq: number;
  latestDirectHit: DirectHitEvent | null;
  noticeMessage: string | null;
  muted: boolean;
  isFullscreen: boolean;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onOpenConcordance: () => void;
  onReturnToRoom: () => void;
  onLeaveMatch: () => void;
  onClearNotice: () => void;
  isAdmin?: boolean;
}

interface StrokeHistoryState {
  past: Stroke[][];
  present: Stroke[];
  future: Stroke[][];
}

type StrokeHistoryAction =
  | { type: 'COMMIT'; next: Stroke[] }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'RESET' };

function strokeReducer(state: StrokeHistoryState, action: StrokeHistoryAction): StrokeHistoryState {
  switch (action.type) {
    case 'COMMIT':
      if (action.next === state.present) return state;
      if (action.next.length === 0 && state.present.length === 0) return state;
      return { past: [...state.past.slice(-39), state.present], present: action.next, future: [] };
    case 'UNDO': {
      if (state.past.length === 0) return state;
      const prev = state.past[state.past.length - 1];
      return {
        past: state.past.slice(0, -1),
        present: prev,
        future: [state.present, ...state.future.slice(0, 39)],
      };
    }
    case 'REDO': {
      if (state.future.length === 0) return state;
      const next = state.future[0];
      return {
        past: [...state.past.slice(-39), state.present],
        present: next,
        future: state.future.slice(1),
      };
    }
    case 'RESET':
      return { past: [], present: [], future: [] };
    default:
      return state;
  }
}

function toArenaFighter(f: OnlineFighterSnapshot): ArenaFighterState {
  return {
    id: f.seat,
    name: f.name,
    hp: f.hp,
    maxHp: f.maxHp,
    wardShield: f.standingWall ? f.standingWall.hp : 0,
    activeWall: f.standingWall
      ? {
          element: f.standingWall.element,
          form: f.standingWall.form,
          stage2Form: f.standingWall.contender?.stage2Form ?? null,
          name: f.standingWall.spellName,
          hp: f.standingWall.hp,
          maxHp: f.standingWall.maxHp,
          turnsRemaining: f.standingWall.turnsLeft,
          contender: f.standingWall.contender,
        }
      : null,
    wallStreak: f.wallStreak,
    statuses: [],
    pendingStunSec: f.stunSec,
  };
}

export const OnlineDuelView: React.FC<OnlineDuelViewProps> = ({
  snapshot,
  socket,
  connectionState,
  recognizer,
  recognizerMode,
  recognizerNote,
  latestCastReveal,
  latestPreviewRelease,
  castRejectedSeq,
  latestDirectHit,
  noticeMessage,
  muted,
  isFullscreen,
  onToggleMute,
  onToggleFullscreen,
  onOpenConcordance,
  onReturnToRoom,
  onLeaveMatch,
  onClearNotice,
  isAdmin = false,
}) => {
  const match = snapshot.match!;
  const mySeat = snapshot.mySeat;
  const oppSeat: 0 | 1 = mySeat === 0 ? 1 : 0;
  const oppName = snapshot.seats[oppSeat]?.nickname ?? match.fighters[oppSeat].name;

  const isMyDraw =
    (match.phase === 'draw' || match.phase === 'counter-draw') &&
    match.drawingSeat === mySeat &&
    snapshot.status === 'in-match';
  const isOpponentDraw =
    (match.phase === 'draw' || match.phase === 'counter-draw') &&
    match.drawingSeat === oppSeat;

  const [history, dispatchHistory] = useReducer(strokeReducer, {
    past: [],
    present: [],
    future: [],
  });
  const strokes = history.present;
  const padCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const readSeqRef = useRef(0);

  const [drawTool, setDrawTool] = useState<DrawTool>('draw');
  const [showGuides, setShowGuides] = useState(true);
  const [toolbarMinimized, setToolbarMinimized] = useState(false);
  const [ghostPreviews, setGhostPreviews] = useState<Partial<Record<SlotKey, string>>>({});
  const handleToggleGhostPreview = useCallback((slots: SlotKey[], mlLabel: string) => {
    setGhostPreviews((prev) => {
      const allMatch = slots.every((s) => prev[s] === mlLabel);
      const next = { ...prev };
      if (allMatch) {
        for (const s of slots) {
          delete next[s];
        }
      } else {
        for (const s of slots) {
          next[s] = mlLabel;
        }
      }
      return next;
    });
  }, []);
  const [movementMode, setMovementMode] = useState<MovementMode>('PROJECTILE');
  const [modeSwapSeq, setModeSwapSeq] = useState(0);
  const [reading, setReading] = useState<IngestedReading | null>(null);
  const [activeIssueId, setActiveIssueId] = useState<string | null>(null);
  const [focusUserTabSeq, setFocusUserTabSeq] = useState(0);
  const [errorToast, setErrorToast] = useState<{
    issue: GlyphIssue;
    totalCount: number;
    triggerKey: number;
  } | null>(null);
  const lastToastSigRef = useRef('');
  const [castSubmitting, setCastSubmitting] = useState(false);
  const [deductionSubmitting, setDeductionSubmitting] = useState(false);
  const [reactionSubmitting, setReactionSubmitting] = useState(false);
  const [proceedSubmitting, setProceedSubmitting] = useState(false);
  const [confirmExitMode, setConfirmExitMode] = useState<'return-room' | 'leave-room' | null>(null);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [turnCallout, setTurnCallout] = useState<TurnCalloutData | null>(null);
  const lastForfeitCalloutSeqRef = useRef<number>(0);

  // Trigger Clash-style kinetic forfeit -> draw popup whenever an online turn is forfeited on timeout
  useEffect(() => {
    const rc = match.roundConcluded;
    if (!rc || rc.summaryTitle !== 'ROUND FORFEITED') return;
    if (lastForfeitCalloutSeqRef.current === rc.seq) return;
    lastForfeitCalloutSeqRef.current = rc.seq;

    const nextSeat: 0 | 1 = rc.nextPlayerSeat;
    const forfeitedSeat: 0 | 1 = nextSeat === 0 ? 1 : 0;
    retroAudio.playError();

    setTurnCallout({
      id: `online-forfeit-${rc.seq}`,
      kicker: 'TIME EXPIRED',
      headline: `P${forfeitedSeat + 1} TURN FORFEITED!`,
      subLine: 'NO VALID GLYPH DRAWN',
      accentColor: forfeitedSeat === 0 ? '#ef4444' : '#3b82f6',
    });

    const t1 = window.setTimeout(() => {
      retroAudio.playToggle();
      setTurnCallout({
        id: `online-next-draw-${rc.seq}`,
        kicker: 'NEXT TURN',
        headline: `P${nextSeat + 1} DRAW!`,
        subLine: rc.nextPlayerName.toUpperCase(),
        accentColor: nextSeat === 0 ? '#ef4444' : '#3b82f6',
      });
    }, 1300);

    const t2 = window.setTimeout(() => {
      setTurnCallout(null);
    }, 2380);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [match.roundConcluded]);

  // Unified Card-Playing Scene (Morph -> Tabletop Slam -> Close-Up Preview / Shatter) -> Lockstep Arena Playback
  const [shatterSceneData, setShatterSceneData] = useState<PhenoFlashData | null>(null);
  const [casterBreakEvent, setCasterBreakEvent] = useState<CastRevealEvent | null>(null);
  const [activeFlipEvent, setActiveFlipEvent] = useState<CastRevealEvent | null>(null);
  const [completedFlipSeq, setCompletedFlipSeq] = useState(0);
  const [arenaPlaybackActive, setArenaPlaybackActive] = useState(false);
  const [arenaPerspectiveSeat, setArenaPerspectiveSeat] = useState<0 | 1 | null>(null);
  const [reactionControlsReady, setReactionControlsReady] = useState(false);
  const [frozenFighters, setFrozenFighters] = useState<[ArenaFighterState, ArenaFighterState] | null>(null);
  const [castingPlayer, setCastingPlayer] = useState<0 | 1 | null>(null);
  const [hitPlayer, setHitPlayer] = useState<0 | 1 | null>(null);
  const [hitSeq, setHitSeq] = useState(0);
  const [flashArena, setFlashArena] = useState(false);
  const [cameraShake, setCameraShake] = useState<{ id: number; intensity: 'normal' | 'heavy' } | null>(null);
  const [transientCaption, setTransientCaption] = useState<string | null>(null);
  const [actionVisual, setActionVisual] = useState<ArenaActionVisual | null>(null);
  const [clashVisual, setClashVisual] = useState<ArenaClashVisual | null>(null);
  const [floatingTexts, setFloatingTexts] = useState<FloatingTextEvent[]>([]);
  const [damageCounters, setDamageCounters] = useState<
    [DamageCounterState | null, DamageCounterState | null]
  >([null, null]);
  const damageCounterTimersRef = useRef<[number | null, number | null]>([null, null]);
  const [arenaFocusPlayer, setArenaFocusPlayer] = useState<0 | 1 | 'both' | null>(null);
  const [wizardReactions, setWizardReactions] = useState<[WizardReactionState, WizardReactionState]>([
    { kind: 'idle', intensity: 'normal', seq: 0 },
    { kind: 'idle', intensity: 'normal', seq: 0 },
  ]);
  const liveMatchRef = useRef(match);
  liveMatchRef.current = match;
  const lastReactionPausedURef = useRef<number>(ARENA_SLOWMO_START_U);

  const clearDamageCounters = useCallback(() => {
    for (const idx of [0, 1] as const) {
      if (damageCounterTimersRef.current[idx] !== null) {
        window.clearTimeout(damageCounterTimersRef.current[idx]!);
        damageCounterTimersRef.current[idx] = null;
      }
    }
    setDamageCounters([null, null]);
  }, []);

  const addDamageCounter = useCallback(
    (target: 0 | 1, amount: number, color: string, subLabel?: string) => {
      if (amount <= 0) return;
      if (damageCounterTimersRef.current[target] !== null) {
        window.clearTimeout(damageCounterTimersRef.current[target]!);
        damageCounterTimersRef.current[target] = null;
      }
      setDamageCounters((prev) => {
        const next: [DamageCounterState | null, DamageCounterState | null] = [prev[0], prev[1]];
        const cur = prev[target];
        if (cur) {
          next[target] = {
            total: cur.total + amount,
            hits: cur.hits + 1,
            color,
            subLabel: subLabel ?? cur.subLabel,
            seq: cur.seq + 1,
          };
        } else {
          next[target] = {
            total: amount,
            hits: 1,
            color,
            subLabel,
            seq: 1,
          };
        }
        return next;
      });
      damageCounterTimersRef.current[target] = window.setTimeout(() => {
        damageCounterTimersRef.current[target] = null;
        setDamageCounters((prev) => {
          if (!prev[target]) return prev;
          const next: [DamageCounterState | null, DamageCounterState | null] = [prev[0], prev[1]];
          next[target] = null;
          return next;
        });
      }, 3400);
    },
    [],
  );

  const castEventsBySeqRef = useRef<Map<number, CastRevealEvent>>(new Map());
  const pendingShatterRevealRef = useRef<CastRevealEvent | null>(null);
  const seenPreviewAnimatedSeqRef = useRef(0);
  const handledCastSeqRef = useRef(0);
  const handledReleaseSeqRef = useRef(0);
  const handledHitSeqRef = useRef(0);
  const playbackTimersRef = useRef<number[]>([]);
  const lastTurnKeyRef = useRef('');
  const lastReadySentKeyRef = useRef('');
  const liveArenaFightersRef = useRef<[ArenaFighterState, ArenaFighterState]>([
    toArenaFighter(match.fighters[0]),
    toArenaFighter(match.fighters[1]),
  ]);
  const prevArenaFightersRef = useRef<[ArenaFighterState, ArenaFighterState]>([
    toArenaFighter(match.fighters[0]),
    toArenaFighter(match.fighters[1]),
  ]);
  const lastStandingWallBySeatRef = useRef<[ClashContender | null, ClashContender | null]>([
    match.fighters[0].standingWall?.contender ?? null,
    match.fighters[1].standingWall?.contender ?? null,
  ]);
  const wasShowingArenaRef = useRef(false);
  const arenaPlaybackActiveRef = useRef(false);
  arenaPlaybackActiveRef.current = arenaPlaybackActive;
  const lastArenaExitAtRef = useRef(0);
  const prevShowArenaForReadyRef = useRef(false);

  const clearPlaybackTimers = useCallback(() => {
    for (const t of playbackTimersRef.current) window.clearTimeout(t);
    playbackTimersRef.current = [];
  }, []);

  useEffect(
    () => () => {
      clearPlaybackTimers();
      clearDamageCounters();
    },
    [clearPlaybackTimers, clearDamageCounters],
  );

  // Unlock Play Card immediately if server rejects a cast (e.g. non-solid mismatch)
  useEffect(() => {
    if (castRejectedSeq > 0) {
      setCastSubmitting(false);
      retroAudio.playError();
    }
  }, [castRejectedSeq]);

  // Reset per-phase submit flags cleanly whenever match phase/eventSeq advances
  useEffect(() => {
    if (match.phase !== 'timeout-deduction') setDeductionSubmitting(false);
    if (match.phase !== 'reaction-window') setReactionSubmitting(false);
    if (match.phase !== 'round-concluded') setProceedSubmitting(false);
  }, [match.phase, match.eventSeq]);

  // Reset local drawing pad cleanly each time a new local drawing phase begins.
  // Clear arena visuals when entering draw or counter-draw so the Drafting Table / Card Back mounts cleanly!
  const turnKey = `${match.turnNumber}:${match.phase}:${match.drawingSeat ?? 'none'}:${match.eventSeq}`;
  useEffect(() => {
    if (turnKey === lastTurnKeyRef.current) return;
    lastTurnKeyRef.current = turnKey;
    if (match.phase === 'draw' || match.phase === 'counter-draw') {
      clearPlaybackTimers();
      clearDamageCounters();
      pendingShatterRevealRef.current = null;
      setShatterSceneData(null);
      setCasterBreakEvent(null);
      setActiveFlipEvent(null);
      setArenaPlaybackActive(false);
      arenaPlaybackActiveRef.current = false;
      setArenaPerspectiveSeat(null);
      setArenaFocusPlayer(null);
      setReactionControlsReady(false);
      setFrozenFighters(null);
      setActionVisual(null);
      setClashVisual(null);
      setCastingPlayer(null);
      setHitPlayer(null);
      setTransientCaption(null);
      setWizardReactions([
        { kind: 'idle', intensity: 'normal', seq: Date.now() },
        { kind: 'idle', intensity: 'normal', seq: Date.now() },
      ]);
    }
    if (match.drawingSeat === mySeat && (match.phase === 'draw' || match.phase === 'counter-draw')) {
      dispatchHistory({ type: 'RESET' });
      setGhostPreviews({});
      setReading(null);
      setMovementMode('PROJECTILE');
      setDrawTool('draw');
      setActiveIssueId(null);
      setErrorToast(null);
      setCastSubmitting(false);
    }
  }, [turnKey, match.drawingSeat, match.phase, mySeat, clearPlaybackTimers, clearDamageCounters]);

  // Local client-side recognition preview while drawing
  useEffect(() => {
    if (!isMyDraw) return;
    const seq = ++readSeqRef.current;
    const timer = window.setTimeout(async () => {
      if (strokes.length === 0) {
        if (seq === readSeqRef.current) setReading(null);
        return;
      }
      const canvas = padCanvasRef.current;
      if (!canvas) return;
      const raw = await recognizer.read(canvas, strokes);
      if (seq === readSeqRef.current) {
        setReading(ingestReading(raw));
      }
    }, 260);
    return () => window.clearTimeout(timer);
  }, [strokes, isMyDraw, recognizer]);

  // Throttled draft progress upload to server -> drives live stability cracks on Opponent's Card Back!
  useEffect(() => {
    if (!isMyDraw) return;
    const timer = window.setTimeout(() => {
      socket.send({
        type: 'match:draft-progress',
        strokes,
        movementMode,
      });
    }, 550);
    return () => window.clearTimeout(timer);
  }, [strokes, movementMode, isMyDraw, socket]);

  const glyph = useMemo(() => resolveGlyph(reading, movementMode), [reading, movementMode]);

  // Only pop up issues explicitly marked for live feedback; play-only issues wait until Play Card is pressed
  useEffect(() => {
    if (!isMyDraw || strokes.length === 0 || !reading) {
      lastToastSigRef.current = '';
      setErrorToast(null);
      return;
    }
    const liveIssues = glyph.issues.filter(shouldPopupErrorLive);
    if (liveIssues.length === 0) {
      lastToastSigRef.current = '';
      setErrorToast((prev) => {
        if (!prev) return null;
        if (glyph.solid) return null;
        const stillExists = glyph.issues.some((i) => i.id === prev.issue.id);
        return stillExists ? prev : null;
      });
      return;
    }
    const primary = liveIssues.find((i) => i.severity === 'error') ?? liveIssues[0];
    const sig = `${primary.id}:${primary.userMessage}`;
    if (sig !== lastToastSigRef.current) {
      lastToastSigRef.current = sig;
      setErrorToast({
        issue: primary,
        totalCount: liveIssues.length,
        triggerKey: Date.now(),
      });
    }
  }, [glyph, reading, strokes.length, isMyDraw]);

  // Lockstep Arena launch / clash / wall / shatter playback triggered synchronously for BOTH clients
  const runArenaSequenceForCast = useCallback(
    (ev: CastRevealEvent) => {
      clearPlaybackTimers();
      clearDamageCounters();
      setArenaFocusPlayer(null);
      setActiveFlipEvent(null);
      setReactionControlsReady(false);
      arenaPlaybackActiveRef.current = true;
      setArenaPlaybackActive(true);

      const schedule = (fn: () => void, ms: number) => {
        const id = window.setTimeout(fn, ms);
        playbackTimersRef.current.push(id);
      };

      const concludePlaybackWithFocus = (
        roundWinner: 0 | 1 | null,
        drawFocusBoth = false,
      ) => {
        const cur = liveMatchRef.current;
        const p0Dead = cur.fighters[0].hp <= 0;
        const p1Dead = cur.fighters[1].hp <= 0;
        if (p0Dead || p1Dead) {
          const loserIdx: 0 | 1 = p0Dead ? 0 : 1;
          const winnerIdx: 0 | 1 = loserIdx === 0 ? 1 : 0;
          setActionVisual(null);
          setClashVisual(null);
          setCastingPlayer(null);
          setTransientCaption(null);
          setFrozenFighters(null);
          setHitPlayer(null);
          setArenaFocusPlayer(loserIdx);
          setWizardReactions((prev) => {
            const next: [WizardReactionState, WizardReactionState] = [...prev];
            next[loserIdx] = { kind: 'ko', intensity: 'boosted', seq: Date.now() };
            return next;
          });
          retroAudio.playShatter();
          setCameraShake({ id: Date.now(), intensity: 'heavy' });
          schedule(() => {
            setArenaFocusPlayer(winnerIdx);
            setWizardReactions((prev) => {
              const next: [WizardReactionState, WizardReactionState] = [...prev];
              next[winnerIdx] = { kind: 'victory', intensity: 'boosted', seq: Date.now() };
              return next;
            });
          }, 1150);
          schedule(() => {
            setArenaPlaybackActive(false);
          }, 1900);
          return;
        }
        setActionVisual(null);
        setClashVisual(null);
        setCastingPlayer(null);
        setHitPlayer(null);
        setTransientCaption(null);
        setFrozenFighters(null);
        setArenaFocusPlayer(
          roundWinner !== null
            ? roundWinner
            : drawFocusBoth
              ? 'both'
              : (cur.roundConcluded?.nextPlayerSeat ?? null),
        );
        arenaPlaybackActiveRef.current = false;
        setArenaPlaybackActive(false);
      };

      const pushFloat = (
        target: 0 | 1,
        text: string,
        color: string,
        subtext?: string,
      ) => {
        const id = `ft-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
        const combined = subtext ? `${text} (${subtext})` : text;
        setFloatingTexts((prev) => [...prev, { id, target, text: combined, color }]);
        schedule(() => {
          setFloatingTexts((prev) => prev.filter((f) => f.id !== id));
        }, 2800);
      };

      const triggerHitReaction = (
        targetIdx: 0 | 1,
        element: CastRevealEvent['element'],
        boosted: boolean,
        form: FormKey | 'base' = 'base',
        skipWipeout = false,
      ) => {
        setHitPlayer(targetIdx);
        setHitSeq((n) => n + 1);
        setFlashArena(true);
        setCameraShake({ id: Date.now(), intensity: boosted ? 'heavy' : 'normal' });
        const kind: WizardReactionState['kind'] =
          element === 'FIRE'
            ? 'burn-flail'
            : element === 'WATER'
              ? 'soaked-shiver'
              : element === 'EARTH' || element === 'LIGHTNING'
                ? 'stun-knockdown'
                : element === 'AIR'
                  ? 'wind-pushback'
                  : 'hit-stagger';
        setWizardReactions((prev) => {
          const next: [WizardReactionState, WizardReactionState] = [...prev];
          next[targetIdx] = {
            kind,
            intensity: boosted ? 'boosted' : 'normal',
            seq: Date.now(),
            form,
            element: element ?? undefined,
            skipWipeout,
          };
          return next;
        });
        const keepWaterWipeout = element === 'WATER' && !skipWipeout;
        schedule(() => {
          setFlashArena(false);
          setHitPlayer(null);
          if (keepWaterWipeout) return;
          setWizardReactions((prev) => {
            if (prev[targetIdx].kind === 'ko' || prev[targetIdx].kind === 'victory') return prev;
            const next: [WizardReactionState, WizardReactionState] = [...prev];
            next[targetIdx] = { kind: 'idle', intensity: 'normal', seq: Date.now() };
            return next;
          });
        }, element === 'WATER' ? 1050 : 1200);
      };

      // Wait for the 2-panel Arena pan (820ms transition in src/index.css) to land cleanly + double-rAF paint
      // so frame hitches during CardPlayScene unmount never clip the beginning of shatter/clash/spawning.
      const startAfterPan = (fn: () => void) => {
        schedule(() => {
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => fn());
          });
        }, 880);
      };

      // Misfire / Shattered card (no preview banner) — wait for pan so lag never skips the shatter feedback!
      if (!ev.succeeded || !ev.contender) {
        setFrozenFighters(null);
        // Frame the struck player (or caster) cleanly on screen
        if (ev.directDamageToSeat !== null) {
          setArenaPerspectiveSeat(ev.directDamageToSeat === 0 ? 1 : 0);
        } else {
          setArenaPerspectiveSeat(ev.casterSeat === 0 ? 1 : 0);
        }
        startAfterPan(() => {
          retroAudio.playShatter();
          setCameraShake({ id: Date.now(), intensity: 'normal' });
          setTransientCaption(
            ev.solid
              ? `${ev.casterName}'s card shattered! (Rolled ${ev.roll.toFixed(1)}% > ${ev.requiredStability}%)`
              : `${ev.casterName}'s glyph fizzled!`,
          );
          if (ev.directDamageToSeat !== null && ev.directDamageAmount > 0) {
            addDamageCounter(
              ev.directDamageToSeat,
              ev.directDamageAmount,
              '#d62828',
              ev.directStunSec > 0 ? `STUN -${formatSecondsShort(ev.directStunSec)}` : undefined,
            );
            triggerHitReaction(ev.directDamageToSeat, ev.directElement, false);
          }
          schedule(() => {
            const dmgWinner: 0 | 1 | null =
              ev.directDamageToSeat !== null && ev.directDamageAmount > 0
                ? ev.directDamageToSeat === 0
                  ? 1
                  : 0
                : null;
            concludePlaybackWithFocus(dmgWinner);
          }, 2200);
        });
        return;
      }

      const c = ev.contender;
      const targetSeat: 0 | 1 = ev.casterSeat === 0 ? 1 : 0;

      // ── Counter Clash Sequence (mirrors local mode's Clash Cinema!) ──
      if (ev.clash && ev.incomingContender) {
        const clash = ev.clash;
        const incoming = ev.incomingContender;
        const resolvePhase: ArenaClashVisual['phase'] =
          clash.outcome === 'MUTUAL_NULLIFY' ||
          clash.outcome === 'COUNTER_WALL_NULLIFY' ||
          clash.outcome === 'INCOMING_WALL_NULLIFY'
            ? 'resolve-nullify'
            : clash.outcome === 'DUAL_WALL_STANDOFF' || clash.outcome === 'DUAL_WALL_OVERLOAD'
              ? 'resolve-standoff'
              : clash.powerSurgeApplied
                ? 'resolve-surge'
                : 'resolve-breach';

        // If someone takes damage after the clash, frame the winner's perspective so the struck wizard is visible!
        const postClashPerspective: 0 | 1 =
          ev.directDamageToSeat !== null
            ? ev.directDamageToSeat === 0
              ? 1
              : 0
            : ev.casterSeat;
        const winningContender =
          clash.outcome === 'INCOMING_OVERPOWER' || clash.outcome === 'INCOMING_BREACH'
            ? incoming
            : c;

        startAfterPan(() => {
          setCastingPlayer(ev.casterSeat);
          retroAudio.playSpellActivation(c.element, c.stage1Form, c.mode === 'STATIONARY');
          setClashVisual({
            id: `clash-${ev.seq}`,
            incoming,
            counter: { ...c, strokes: ev.strokes },
            resolution: clash,
            phase: 'counter-manifest',
            incomingStartU:
              incoming.mode === 'PROJECTILE' ? lastReactionPausedURef.current : undefined,
          });
          schedule(() => {
            retroAudio.playSpellAttack(
              incoming.element,
              incoming.stage1Form,
              incoming.mode === 'STATIONARY',
            );
            setClashVisual((prev) => (prev ? { ...prev, phase: 'incoming-approach' } : null));
          }, 680);
          schedule(() => {
            retroAudio.playClashLock();
            setClashVisual((prev) => (prev ? { ...prev, phase: 'clash-lock' } : null));
            setCameraShake({ id: Date.now(), intensity: 'heavy' });
          }, 1350);
          schedule(() => {
            if (resolvePhase === 'resolve-nullify') retroAudio.playClashNullify();
            else if (resolvePhase === 'resolve-surge') retroAudio.playPowerSurge();
            else retroAudio.playShatter();
            setClashVisual((prev) => (prev ? { ...prev, phase: resolvePhase } : null));
            setCameraShake({ id: Date.now(), intensity: 'heavy' });
          }, 2400);
          schedule(() => {
            // Reveal struck wizard & drop HP bars directly into custom 3D damage VFX (no double flight!)
            setClashVisual(null);
            setCastingPlayer(null);
            setArenaPerspectiveSeat(postClashPerspective);
            setFrozenFighters(null);
            if (ev.directDamageToSeat !== null && ev.directDamageAmount > 0) {
              retroAudio.playSpellHit(winningContender.element, winningContender.stage1Form, {
                surged: ev.directBoosted,
              });
              const attackerSeat: 0 | 1 = ev.directDamageToSeat === 0 ? 1 : 0;
              setActionVisual({
                id: `clash-hit-${ev.seq}`,
                caster: attackerSeat,
                target: ev.directDamageToSeat,
                element: winningContender.element,
                mode: 'PROJECTILE',
                stage1Form: winningContender.stage1Form,
                stage2Form: winningContender.stage2Form,
                phase: 'impact',
                recoilOffset: 0,
                surged: ev.directBoosted,
              });
              addDamageCounter(
                ev.directDamageToSeat,
                ev.directDamageAmount,
                ELEMENT_VISUALS[winningContender.element].primaryColor,
                ev.directBoosted
                  ? 'SURGE +35%'
                  : ev.directStunSec > 0
                    ? `STUN -${formatSecondsShort(ev.directStunSec)}`
                    : undefined,
              );
              if (ev.directBoosted) {
                pushFloat(ev.directDamageToSeat, 'SURGE +35%!', '#d97706');
              }
              triggerHitReaction(
                ev.directDamageToSeat,
                ev.directElement,
                ev.directBoosted,
                winningContender.stage1Form,
              );
            } else if (ev.backlashSeat !== null && ev.backlashAmount > 0) {
              retroAudio.playSpellHit(c.element, c.stage1Form, { surged: false });
              setArenaFocusPlayer(ev.backlashSeat === 'both' ? 'both' : ev.backlashSeat);
              if (ev.backlashSeat === 'both') {
                addDamageCounter(0, ev.backlashAmount, '#d62828', 'WALL SHOCK');
                addDamageCounter(1, ev.backlashAmount, '#d62828', 'WALL SHOCK');
              } else {
                addDamageCounter(ev.backlashSeat, ev.backlashAmount, '#d62828', 'WALL SHOCK');
                triggerHitReaction(ev.backlashSeat, c.element, false, c.stage1Form);
              }
            } else {
              setArenaFocusPlayer('both');
              setTransientCaption(clash.headline ?? 'CLASH RESOLVED');
            }
          }, 4350);
          schedule(() => {
            const roundWinner: 0 | 1 | null =
              ev.directDamageToSeat !== null && ev.directDamageAmount > 0
                ? ev.directDamageToSeat === 0
                  ? 1
                  : 0
                : ev.backlashSeat !== null && ev.backlashSeat !== 'both' && ev.backlashAmount > 0
                  ? ev.backlashSeat === 0
                    ? 1
                    : 0
                  : null;
            concludePlaybackWithFocus(roundWinner, roundWinner === null);
          }, 6150);
        });
        return;
      }

      // ── Primary Launch -> Hover (Projectile) OR Spawning/Pulse (Stationary Wall) -> Opens Reaction Window ──
      if (ev.opensReactionWindow) {
        setArenaPerspectiveSeat(ev.casterSeat);
        if (c.mode === 'STATIONARY') {
          startAfterPan(() => {
            setCastingPlayer(ev.casterSeat);
            retroAudio.playSpellActivation(c.element, c.stage1Form, true);
            setTransientCaption(`Conjuring ${c.spellName}…`);
            setActionVisual({
              id: `act-${ev.seq}`,
              caster: ev.casterSeat,
              target: ev.casterSeat,
              element: c.element,
              mode: 'STATIONARY',
              stage1Form: c.stage1Form,
              stage2Form: c.stage2Form,
              phase: 'spawning',
              recoilOffset: 0,
              strokes: ev.strokes,
            });
            schedule(() => {
              retroAudio.playSpellAttack(c.element, c.stage1Form, true);
              setTransientCaption(null);
              setActionVisual((prev) => (prev ? { ...prev, phase: 'stationary-pulse' } : null));
              setCastingPlayer(null);
              setFrozenFighters(null);
              setReactionControlsReady(true);
              arenaPlaybackActiveRef.current = false;
              setArenaPlaybackActive(false);
            }, 2260);
          });
          return;
        }
        startAfterPan(() => {
          setCastingPlayer(ev.casterSeat);
          retroAudio.playSpellActivation(c.element, c.stage1Form, false);
          setTransientCaption(`Conjuring ${c.spellName}…`);
          setActionVisual({
            id: `act-${ev.seq}`,
            caster: ev.casterSeat,
            target: targetSeat,
            element: c.element,
            mode: c.mode,
            stage1Form: c.stage1Form,
            stage2Form: c.stage2Form,
            phase: 'spawning',
            recoilOffset: 0,
            strokes: ev.strokes,
          });
          schedule(() => {
            setTransientCaption(null);
            setCastingPlayer(null);
            retroAudio.playSpellAttack(c.element, c.stage1Form, false);
            setActionVisual((prev) => (prev ? { ...prev, phase: 'launching' } : null));
            schedule(() => {
              setActionVisual((prev) => (prev ? { ...prev, phase: 'hover' } : null));
              setFrozenFighters(null);
              setReactionControlsReady(true);
              arenaPlaybackActiveRef.current = false;
              setArenaPlaybackActive(false);
            }, ARENA_LAUNCH_MS + 40);
          }, 2260);
        });
        return;
      }

      // ── Wall Overload Backlash (Anti-Stall 3rd personal / 4th match-wide wall) ──
      setArenaPerspectiveSeat(ev.casterSeat === 0 ? 1 : 0);
      startAfterPan(() => {
        setFrozenFighters(null);
        retroAudio.playShatter();
        setCameraShake({ id: Date.now(), intensity: 'heavy' });
        if (ev.backlashSeat !== null && ev.backlashAmount > 0) {
          const target = ev.backlashSeat === 'both' ? ev.casterSeat : ev.backlashSeat;
          addDamageCounter(target, ev.backlashAmount, '#d62828', 'OVERLOAD');
          triggerHitReaction(target, c.element, true, c.stage1Form);
        }
        setTransientCaption(
          `WALL OVERLOAD! All barriers shatter (-${ev.backlashAmount} HP${ev.directStunSec > 0 ? ` · -${formatSecondsShort(ev.directStunSec)} Stun` : ''})`,
        );
        schedule(() => {
          const opponentSeat: 0 | 1 = ev.casterSeat === 0 ? 1 : 0;
          concludePlaybackWithFocus(opponentSeat);
        }, 1850);
      });
    },
    [clearPlaybackTimers, clearDamageCounters, addDamageCounter],
  );

  // Only the CASTER can release the preview (strictly after server 6s lock expires) -> unleashes for BOTH players!
  const handleCasterDismissPreview = useCallback(() => {
    const preview = match.activePreview;
    if (!preview || preview.casterSeat !== mySeat || !preview.unlocked) return;
    socket.send({
      type: 'match:release-preview',
      seq: preview.seq,
    });
  }, [match.activePreview, mySeat, socket]);

  const activeFlipEventRef = useRef<CastRevealEvent | null>(null);
  activeFlipEventRef.current = activeFlipEvent;

  const handleCardFlipComplete = useCallback(() => {
    const current = activeFlipEventRef.current;
    setActiveFlipEvent(null);
    if (!current) return;
    setCompletedFlipSeq((prev) => Math.max(prev, current.seq));

    // Shattered/misfired casts skip the preview banner and play shatter feedback in Arena
    if (!current.succeeded || !current.contender) {
      runArenaSequenceForCast(current);
      return;
    }

    // If the server already released this preview while a card flip was finishing, jump straight into Arena!
    if (handledReleaseSeqRef.current >= current.seq) {
      runArenaSequenceForCast(current);
      return;
    }

    // Otherwise, PhenoFlashOverlay now renders automatically from authoritative `match.activePreview`!
    retroAudio.playFlashWhoosh();
  }, [runArenaSequenceForCast]);

  const handleShatterSceneComplete = useCallback(() => {
    const ev = pendingShatterRevealRef.current;
    pendingShatterRevealRef.current = null;
    setShatterSceneData(null);
    if (ev) {
      runArenaSequenceForCast(ev);
    }
  }, [runArenaSequenceForCast]);

  // React to server CastRevealEvent
  useEffect(() => {
    if (!latestCastReveal || latestCastReveal.seq <= handledCastSeqRef.current) return;
    handledCastSeqRef.current = latestCastReveal.seq;
    seenPreviewAnimatedSeqRef.current = latestCastReveal.seq;
    castEventsBySeqRef.current.set(latestCastReveal.seq, latestCastReveal);
    setCastSubmitting(false);

    // Freeze pre-impact fighter HP during clash reveal so HP bars drop right when spells collide!
    if (latestCastReveal.clash) {
      setFrozenFighters([
        { ...prevArenaFightersRef.current[0] },
        { ...prevArenaFightersRef.current[1] },
      ]);
    }

    // Misfired / Shattered cast: play full CardPlayScene Morph -> Tabletop Slam -> Impact Shatter!
    if (!latestCastReveal.succeeded || !latestCastReveal.contender) {
      clearPlaybackTimers();
      setCasterBreakEvent(null);
      setActiveFlipEvent(null);
      pendingShatterRevealRef.current = latestCastReveal;
      setShatterSceneData({
        id: `shatter-${latestCastReveal.seq}`,
        casterSeat: latestCastReveal.casterSeat,
        casterName: latestCastReveal.casterName,
        spellName: latestCastReveal.spellTitle || 'Unstable Glyph',
        element: latestCastReveal.element ?? 'FIRE',
        mode: latestCastReveal.movementMode,
        isWall: latestCastReveal.movementMode === 'STATIONARY',
        wallStrength: 0,
        clashPower: 0,
        isCounter: latestCastReveal.isCounter,
        stage1Form: latestCastReveal.firstForm ?? 'base',
        stage2Form: latestCastReveal.lastForm,
        totalDamage: 0,
        statusLabel: 'Instability Failure',
        penetration: 0,
        durationSec: 0,
        roll: latestCastReveal.roll,
        requiredStability: latestCastReveal.requiredStability,
        strokes: latestCastReveal.strokes,
        originFace: latestCastReveal.casterSeat === mySeat ? 'draft-front' : 'sealed-back',
        shattered: true,
        breakReason: latestCastReveal.solid
          ? `Roll ${latestCastReveal.roll.toFixed(1)}% > ${latestCastReveal.requiredStability}% Stability`
          : 'Glyph fizzled — no valid Effector sigil',
      });
      return;
    }

    // Succeeded cast without a server preview (e.g. Wall Overload backlash) jumps straight to Arena
    if (!latestCastReveal.snapshot.match?.activePreview) {
      runArenaSequenceForCast(latestCastReveal);
      return;
    }

    // Normal succeeded cast -> CardPlayScene launches automatically from authoritative `match.activePreview`!
  }, [latestCastReveal, mySeat, runArenaSequenceForCast, clearPlaybackTimers]);

  // React to synchronized server `match:preview-released` -> BOTH players enter Arena playback in lockstep!
  useEffect(() => {
    if (!latestPreviewRelease || latestPreviewRelease.seq <= handledReleaseSeqRef.current) return;
    handledReleaseSeqRef.current = latestPreviewRelease.seq;
    setCompletedFlipSeq((prev) => Math.max(prev, latestPreviewRelease.seq));

    const ev =
      latestPreviewRelease.event ??
      castEventsBySeqRef.current.get(latestPreviewRelease.seq) ??
      (activeFlipEventRef.current?.seq === latestPreviewRelease.seq
        ? activeFlipEventRef.current
        : null);

    if (ev) {
      castEventsBySeqRef.current.set(ev.seq, ev);
      runArenaSequenceForCast(ev);
    }
  }, [latestPreviewRelease, runArenaSequenceForCast]);

  // React to server DirectHitEvent (Take Hit / Reaction Window expired / Counter forfeited)
  useEffect(() => {
    if (!latestDirectHit || latestDirectHit.seq <= handledHitSeqRef.current) return;
    handledHitSeqRef.current = latestDirectHit.seq;
    clearPlaybackTimers();
    clearDamageCounters();
    setArenaFocusPlayer(null);
    pendingShatterRevealRef.current = null;
    setShatterSceneData(null);
    setCasterBreakEvent(null);
    setActiveFlipEvent(null);
    setReactionControlsReady(false);
    setReactionSubmitting(false);
    arenaPlaybackActiveRef.current = true;
    setArenaPlaybackActive(true);
    const ev = latestDirectHit;

    const schedule = (fn: () => void, ms: number) => {
      const id = window.setTimeout(fn, ms);
      playbackTimersRef.current.push(id);
    };

    const concludeDirectHitWithFocus = (
      roundWinner: 0 | 1 | null,
      drawFocusBoth = false,
    ) => {
      const cur = liveMatchRef.current;
      const p0Dead = cur.fighters[0].hp <= 0;
      const p1Dead = cur.fighters[1].hp <= 0;
      if (p0Dead || p1Dead) {
        const loserIdx: 0 | 1 = p0Dead ? 0 : 1;
        const winnerIdx: 0 | 1 = loserIdx === 0 ? 1 : 0;
        setActionVisual(null);
        setClashVisual(null);
        setTransientCaption(null);
        setFrozenFighters(null);
        setHitPlayer(null);
        setArenaFocusPlayer(loserIdx);
        setWizardReactions((prev) => {
          const next: [WizardReactionState, WizardReactionState] = [...prev];
          next[loserIdx] = { kind: 'ko', intensity: 'boosted', seq: Date.now() };
          return next;
        });
        retroAudio.playShatter();
        setCameraShake({ id: Date.now(), intensity: 'heavy' });
        schedule(() => {
          setArenaFocusPlayer(winnerIdx);
          setWizardReactions((prev) => {
            const next: [WizardReactionState, WizardReactionState] = [...prev];
            next[winnerIdx] = { kind: 'victory', intensity: 'boosted', seq: Date.now() };
            return next;
          });
        }, 1150);
        schedule(() => {
          setArenaPlaybackActive(false);
        }, 1900);
        return;
      }
      setActionVisual(null);
      setClashVisual(null);
      setHitPlayer(null);
      setCastingPlayer(null);
      setTransientCaption(null);
      setFrozenFighters(null);
      setArenaFocusPlayer(
        roundWinner !== null
          ? roundWinner
          : drawFocusBoth
            ? 'both'
            : (cur.roundConcluded?.nextPlayerSeat ?? null),
      );
      setArenaPlaybackActive(false);
    };

    const pushHitFloat = (target: 0 | 1, label: string, color: string, ttlMs = 2400) => {
      const floatId = `hit-ft-${ev.seq}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      setFloatingTexts((prev) => [
        ...prev,
        {
          id: floatId,
          target,
          text: label,
          color,
        },
      ]);
      schedule(() => {
        setFloatingTexts((prev) => prev.filter((f) => f.id !== floatId));
      }, ttlMs);
    };

    const triggerDefenderHitReaction = (
      nowId: number,
      form: FormKey | 'base' = ev.contender.stage1Form,
      skipWipeout = false,
    ) => {
      setHitPlayer(ev.defenderSeat);
      setHitSeq((n) => n + 1);
      setFlashArena(true);
      setCameraShake({ id: nowId, intensity: 'normal' });
      const kind: WizardReactionState['kind'] =
        ev.contender.element === 'FIRE'
          ? 'burn-flail'
          : ev.contender.element === 'WATER'
            ? 'soaked-shiver'
            : ev.contender.element === 'EARTH' || ev.contender.element === 'LIGHTNING'
              ? 'stun-knockdown'
              : 'wind-pushback';
      setWizardReactions((prev) => {
        const next: [WizardReactionState, WizardReactionState] = [...prev];
        next[ev.defenderSeat] = {
          kind,
          intensity: 'normal',
          seq: nowId,
          form,
          element: ev.contender.element,
          skipWipeout,
        };
        return next;
      });
      const keepWaterWipeout = ev.contender.element === 'WATER' && !skipWipeout;
      schedule(() => {
        setFlashArena(false);
        setHitPlayer(null);
        if (keepWaterWipeout) return;
        setWizardReactions((prev) => {
          if (
            prev[ev.defenderSeat].kind === 'ko' ||
            prev[ev.defenderSeat].kind === 'victory'
          ) {
            return prev;
          }
          const next: [WizardReactionState, WizardReactionState] = [...prev];
          next[ev.defenderSeat] = { kind: 'idle', intensity: 'normal', seq: Date.now() };
          return next;
        });
      }, ev.contender.element === 'WATER' ? 1050 : 1450);
    };

    // Frame from attacker's perspective so the struck defender wizard (or erected wall) is visible on screen!
    setArenaPerspectiveSeat(ev.attackerSeat);

    // ── Unopposed Stationary Wall ("Let Guard Stand" or reaction timer expired) ──
    if (ev.contender.mode === 'STATIONARY') {
      setFrozenFighters(null);
      retroAudio.playSpellAttack(ev.contender.element, ev.contender.stage1Form, true);
      setActionVisual({
        id: `wall-stand-${ev.seq}`,
        caster: ev.attackerSeat,
        target: ev.attackerSeat,
        element: ev.contender.element,
        mode: 'STATIONARY',
        stage1Form: ev.contender.stage1Form,
        stage2Form: ev.contender.stage2Form,
        phase: 'stationary-pulse',
        recoilOffset: 0,
      });
      pushHitFloat(
        ev.attackerSeat,
        `GUARD PWR ${ev.contender.baseClashPower}`,
        ELEMENT_VISUALS[ev.contender.element].primaryColor,
        1800,
      );
      setTransientCaption(`${ev.contender.spellName} erected!`);
      schedule(() => {
        concludeDirectHitWithFocus(null);
      }, 1350);
      return;
    }

    // ── Standing Stationary Wall Clash Cinema (matches counter wall clashes!) ──
    if (ev.clash) {
      const clash = ev.clash;
      const defenderName = prevArenaFightersRef.current[ev.defenderSeat].name;
      const wallContender: ClashContender =
        ev.wallContender ??
        lastStandingWallBySeatRef.current[ev.defenderSeat] ?? {
          ...ev.contender,
          casterId: ev.defenderSeat,
          casterName: defenderName,
          spellName: `${defenderName}'s Guard`,
          mode: 'STATIONARY',
          hitDamage: 0,
        };
      lastStandingWallBySeatRef.current[ev.defenderSeat] = null;

      // Freeze pre-hit fighters so the standing wall & pre-hit HP remain visible until clash resolution
      setFrozenFighters([
        { ...prevArenaFightersRef.current[0] },
        { ...prevArenaFightersRef.current[1] },
      ]);

      const startDelay = wasShowingArenaRef.current ? 80 : 760;
      const resolvePhase: ArenaClashVisual['phase'] =
        ev.blockedByWall || clash.outcome === 'COUNTER_WALL_NULLIFY'
          ? 'resolve-nullify'
          : 'resolve-breach';

      schedule(() => {
        retroAudio.playSpellActivation(wallContender.element, wallContender.stage1Form, true);
        setActionVisual(null);
        setClashVisual({
          id: `wall-clash-${ev.seq}`,
          incoming: ev.contender,
          counter: wallContender,
          resolution: clash,
          phase: 'counter-manifest',
        });
        schedule(() => {
          retroAudio.playSpellAttack(ev.contender.element, ev.contender.stage1Form, false);
          setClashVisual((prev) => (prev ? { ...prev, phase: 'incoming-approach' } : null));
        }, 680);
        schedule(() => {
          retroAudio.playClashLock();
          setClashVisual((prev) => (prev ? { ...prev, phase: 'clash-lock' } : null));
          setCameraShake({ id: Date.now(), intensity: 'heavy' });
        }, 1350);
        schedule(() => {
          if (resolvePhase === 'resolve-nullify') {
            retroAudio.playClashNullify();
          }
          retroAudio.playShatter();
          setClashVisual((prev) => (prev ? { ...prev, phase: resolvePhase } : null));
          setCameraShake({ id: Date.now(), intensity: 'heavy' });
        }, 2400);
        schedule(() => {
          setClashVisual(null);
          setCastingPlayer(null);
          setArenaPerspectiveSeat(ev.attackerSeat);
          setFrozenFighters(null);
          if (!ev.blockedByWall && ev.damage > 0) {
            retroAudio.playSpellHit(ev.contender.element, ev.contender.stage1Form, {
              surged: false,
            });
            setActionVisual({
              id: `hit-${ev.seq}`,
              caster: ev.attackerSeat,
              target: ev.defenderSeat,
              element: ev.contender.element,
              mode: ev.contender.mode,
              stage1Form: ev.contender.stage1Form,
              stage2Form: ev.contender.stage2Form,
              phase: 'impact',
              recoilOffset: 0,
            });
            addDamageCounter(
              ev.defenderSeat,
              ev.damage,
              ELEMENT_VISUALS[ev.contender.element].primaryColor,
              ev.stunSec > 0 ? `STUN -${formatSecondsShort(ev.stunSec)}` : 'BREACHED',
            );
            triggerDefenderHitReaction(Date.now(), ev.contender.stage1Form);
          } else {
            setArenaFocusPlayer('both');
            pushHitFloat(ev.defenderSeat, 'BLOCKED · SHATTERED', '#60a5fa', 2200);
            setTransientCaption(clash.headline ?? 'GUARD NULLIFIED & SHATTERED!');
          }
        }, 4350);
        schedule(() => {
          const wallWinner = !ev.blockedByWall && ev.damage > 0 ? ev.attackerSeat : null;
          concludeDirectHitWithFocus(wallWinner, wallWinner === null);
        }, 6150);
      }, startDelay);
      return;
    }

    // Standard unopposed hit (no standing wall)
    const hasStage2 = Boolean(ev.contender.stage2Form && !ev.blockedByWall && ev.damage > 0);
    if (!ev.blockedByWall && ev.damage > 0) {
      // Hold pre-hit HP while Stage 1 streaks from hover into target
      setFrozenFighters([
        { ...prevArenaFightersRef.current[0] },
        { ...prevArenaFightersRef.current[1] },
      ]);
      setActionVisual({
        id: `hit-${ev.seq}`,
        caster: ev.attackerSeat,
        target: ev.defenderSeat,
        element: ev.contender.element,
        mode: ev.contender.mode,
        stage1Form: ev.contender.stage1Form,
        stage2Form: ev.contender.stage2Form,
        phase: 'resuming-impact',
        recoilOffset: 0,
      });

      const elVis = ELEMENT_VISUALS[ev.contender.element];
      const stage1Share = hasStage2 ? Math.max(1, Math.round(ev.damage * 0.6)) : ev.damage;
      const stage2Share = hasStage2 ? Math.max(1, ev.damage - stage1Share) : 0;

      const isWhirlS1 = ev.contender.stage1Form === 'whirl';
      const impactAt = ARENA_RESUME_MS;
      schedule(() => {
        setActionVisual((prev) =>
          prev ? { ...prev, phase: isWhirlS1 ? 'wave-sustain' : 'impact' } : null,
        );
        retroAudio.playSpellHit(ev.contender.element, ev.contender.stage1Form, { surged: false });
        addDamageCounter(
          ev.defenderSeat,
          stage1Share,
          elVis.primaryColor,
          !hasStage2 && ev.stunSec > 0
            ? `STUN -${formatSecondsShort(ev.stunSec)}`
            : undefined,
        );
        if (!hasStage2) {
          setFrozenFighters(null);
          const skipInitialWhirlWipeout = isWhirlS1 && ev.contender.element === 'WATER';
          triggerDefenderHitReaction(Date.now(), ev.contender.stage1Form, skipInitialWhirlWipeout);
          return;
        }
        // When Stage 2 is present, skip Water wipeout on Stage 1 and trigger wipeout only on the final Stage 2 attack!
        triggerDefenderHitReaction(Date.now(), ev.contender.stage1Form, true);
      }, impactAt);

      if (isWhirlS1 && !hasStage2) {
        schedule(() => {
          retroAudio.playSpellHit(ev.contender.element, 'whirl', {
            surged: false,
            isWaveTick: true,
          });
          if (ev.contender.element === 'WATER') {
            triggerDefenderHitReaction(Date.now(), 'whirl', false);
          }
        }, impactAt + 720);
      }

      if (hasStage2) {
        const s2Form = ev.contender.stage2Form!;
        const isWhirlS2 = s2Form === 'whirl';
        const s2ApproachMs = isWhirlS2 ? 1140 : 800;
        const s2Delay = isWhirlS1 ? 920 : 560;
        const s2CaptionPrefix =
          s2Form === 'compress'
            ? 'Overhead Drop'
            : s2Form === 'dash'
              ? 'Flash Slash'
              : s2Form === 'condense'
                ? 'Piercing Lance'
                : 'Floor Vortex';
        const s2BadgeTag =
          s2Form === 'compress'
            ? 'OVERHEAD COMPRESS'
            : s2Form === 'dash'
              ? 'FLASH SLASH'
              : s2Form === 'condense'
                ? 'PIERCING LANCE'
                : 'VORTEX SURGE';
        schedule(() => {
          retroAudio.playSpellActivation(ev.contender.element, s2Form, false);
          setTransientCaption(
            `${s2CaptionPrefix} · ${FORM_SPECS[s2Form].displayLabel}`,
          );
          setActionVisual((prev) => (prev ? { ...prev, phase: 'stage2-approach' } : null));
        }, impactAt + s2Delay);
        schedule(() => {
          retroAudio.playSpellAttack(ev.contender.element, s2Form, false);
        }, impactAt + s2Delay + 280);
        schedule(() => {
          setFrozenFighters(null);
          retroAudio.playSpellHit(ev.contender.element, s2Form, {
            isStage2: true,
          });
          setActionVisual((prev) => (prev ? { ...prev, phase: 'stage2' } : null));
          addDamageCounter(
            ev.defenderSeat,
            stage2Share,
            elVis.secondaryColor,
            ev.stunSec > 0 ? `STUN -${formatSecondsShort(ev.stunSec)}` : s2BadgeTag,
          );
          triggerDefenderHitReaction(
            Date.now(),
            s2Form,
            false,
          );
        }, impactAt + s2Delay + s2ApproachMs);
        schedule(() => {
          concludeDirectHitWithFocus(ev.attackerSeat);
        }, impactAt + s2Delay + s2ApproachMs + 1020);
        return;
      }

      schedule(() => {
        concludeDirectHitWithFocus(ev.attackerSeat);
      }, impactAt + (isWhirlS1 ? 1850 : 1550));
      return;
    }

    setFrozenFighters(null);
    setActionVisual({
      id: `hit-${ev.seq}`,
      caster: ev.attackerSeat,
      target: ev.defenderSeat,
      element: ev.contender.element,
      mode: ev.contender.mode,
      stage1Form: ev.contender.stage1Form,
      stage2Form: ev.contender.stage2Form,
      phase: 'impact',
      recoilOffset: 0,
    });

    if (ev.blockedByWall) {
      retroAudio.playClashNullify();
      setTransientCaption('STANDING WALL NULLIFIED ATTACK!');
    }

    schedule(() => {
      concludeDirectHitWithFocus(null);
    }, 1850);
  }, [latestDirectHit, clearPlaybackTimers, clearDamageCounters, addDamageCounter]);

  const handleSubmitCast = () => {
    if (!isMyDraw || castSubmitting) return;
    if (!glyph.solid) {
      retroAudio.playError();
      const firstErr = glyph.blockingErrors[0];
      if (firstErr) {
        setActiveIssueId(firstErr.id);
        setErrorToast({
          issue: firstErr,
          totalCount: glyph.blockingErrors.length,
          triggerKey: Date.now(),
        });
      }
      return;
    }
    retroAudio.playToggle();
    setCastSubmitting(true);
    socket.send({
      type: 'match:submit-cast',
      strokes,
      movementMode,
    });
  };

  const handleToggleMode = () => {
    if (!isMyDraw || castSubmitting) return;
    retroAudio.playCardShuffle();
    setMovementMode((m) => (m === 'PROJECTILE' ? 'STATIONARY' : 'PROJECTILE'));
    setModeSwapSeq((n) => n + 1);
  };

  const handleResolveDeduction = (choice: StabilityDeductionChoice) => {
    const ded = match.pendingDeduction;
    if (!ded || ded.seat !== mySeat || deductionSubmitting) return;
    setDeductionSubmitting(true);
    retroAudio.playToggle();
    socket.send({
      type: 'match:deduction-choice',
      seq: ded.seq,
      choice,
    });
  };

  const handleProceedNextTurn = () => {
    const rc = match.roundConcluded;
    if (!rc || rc.nextPlayerSeat !== mySeat || proceedSubmitting) return;
    setProceedSubmitting(true);
    retroAudio.playToggle();
    socket.send({
      type: 'match:proceed-next-turn',
      seq: rc.seq,
    });
  };

  const highlightedSlots = useMemo<SlotKey[]>(() => {
    if (!activeIssueId) return [];
    const found = glyph.issues.find((i) => i.id === activeIssueId);
    return found ? found.slots : [];
  }, [glyph.issues, activeIssueId]);

  const arenaFighters: [ArenaFighterState, ArenaFighterState] = useMemo(
    () => [toArenaFighter(match.fighters[0]), toArenaFighter(match.fighters[1])],
    [match.fighters],
  );
  if (!frozenFighters) {
    liveArenaFightersRef.current = arenaFighters;
  }
  const displayedFighters = frozenFighters ?? arenaFighters;

  // Shattered & succeeded casts both use CardPlayScene directly (no legacy 3D flip preview)
  const effectiveFlipEvent = activeFlipEvent;

  // Authoritative server-driven preview card data
  const activePreview = match.activePreview;
  const amIPreviewCaster = Boolean(activePreview && activePreview.casterSeat === mySeat);
  const phenoFlashData: PhenoFlashData | null = useMemo(() => {
    if (!activePreview || effectiveFlipEvent) return null;
    const previewStrokes =
      activePreview.strokes ??
      castEventsBySeqRef.current.get(activePreview.seq)?.strokes ??
      (latestCastReveal?.seq === activePreview.seq ? latestCastReveal.strokes : undefined);
    const shouldSkipIntro =
      seenPreviewAnimatedSeqRef.current !== activePreview.seq &&
      activePreview.lockRemainingMs < activePreview.lockTotalMs - 1500;
    return {
      id: `flash-${activePreview.seq}`,
      casterSeat: activePreview.casterSeat,
      originFace: activePreview.casterSeat === mySeat ? 'draft-front' : 'sealed-back',
      skipToPreview: shouldSkipIntro,
      casterName: activePreview.casterName,
      opponentName: activePreview.opponentName,
      spellName: activePreview.spellName,
      element: activePreview.element,
      mode: activePreview.mode,
      isWall: activePreview.isWall,
      wallStrength: activePreview.wallStrength,
      clashPower: activePreview.clashPower,
      isCounter: activePreview.isCounter,
      stage1Form: activePreview.stage1Form,
      stage2Form: activePreview.stage2Form,
      totalDamage: activePreview.totalDamage,
      statusLabel: activePreview.statusLabel,
      penetration: activePreview.penetration,
      durationSec: activePreview.durationSec,
      roll: activePreview.roll,
      requiredStability: activePreview.requiredStability,
      strokes: previewStrokes,
    };
  }, [activePreview, effectiveFlipEvent, latestCastReveal, mySeat]);

  const activeCardPlayData = shatterSceneData ?? phenoFlashData;
  const isCardPlayHolding = Boolean(activeCardPlayData);

  // Authoritative server-driven Time's Up Invalid / Non-Solid Glyph Deduction popup
  const pendingDeduction = match.phase === 'timeout-deduction' ? match.pendingDeduction : null;
  const isDeductionHolding = Boolean(pendingDeduction);
  const deductionOverlayData: StabilityDeductionOverlayData | null = useMemo(() => {
    if (!pendingDeduction) return null;
    return {
      id: `online-deduct-${pendingDeduction.seq}`,
      playerName: pendingDeduction.playerName,
      opponentName: pendingDeduction.opponentName,
      isCounterMode: pendingDeduction.isCounterMode,
      incomingSpellName: pendingDeduction.incomingSpellName,
      deductedSlots: pendingDeduction.deductedSlots,
      lostStabilityPercent: pendingDeduction.lostStabilityPercent,
      originalPotentialPercent: pendingDeduction.originalPotentialPercent,
      finalStabilityPercent: pendingDeduction.finalStabilityPercent,
      salvagedSolid: pendingDeduction.salvagedSolid,
    };
  }, [pendingDeduction]);

  const isReactionWindow = match.phase === 'reaction-window' && Boolean(match.pendingIncoming);
  const amIReacting = isReactionWindow && match.reactingSeat === mySeat;
  const isRoundConcluded =
    match.phase === 'round-concluded' &&
    Boolean(match.roundConcluded) &&
    !casterBreakEvent &&
    !effectiveFlipEvent &&
    !isCardPlayHolding &&
    !arenaPlaybackActive;

  // Track exact live paused runway fraction while reaction-window slow-mo is active
  useEffect(() => {
    if (match.phase === 'reaction-window') {
      const totalMs = Math.max(1000, snapshot.settings.reactionWindowSec * 1000);
      const prog = reactionControlsReady
        ? Math.min(1, Math.max(0, 1 - match.timerRemainingMs / totalMs))
        : 0;
      lastReactionPausedURef.current = evalSlowMoFlightU(prog);
    }
  }, [match.phase, match.timerRemainingMs, reactionControlsReady, snapshot.settings.reactionWindowSec]);

  // If a player reconnects straight into reaction-window (no active flip/preview/release playback), open controls safely.
  // Defer briefly and check arenaPlaybackActiveRef so a same-render match:preview-released flush never overwrites
  // runArenaSequenceForCast's spawning/launch intro and starts the reaction timer early.
  useEffect(() => {
    const hasUnhandledRelease = Boolean(
      latestPreviewRelease && latestPreviewRelease.seq > handledReleaseSeqRef.current,
    );
    if (
      !isReactionWindow ||
      effectiveFlipEvent ||
      isCardPlayHolding ||
      arenaPlaybackActive ||
      reactionControlsReady ||
      hasUnhandledRelease
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (
        !arenaPlaybackActiveRef.current &&
        !(latestPreviewRelease && latestPreviewRelease.seq > handledReleaseSeqRef.current)
      ) {
        setReactionControlsReady(true);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [
    isReactionWindow,
    effectiveFlipEvent,
    isCardPlayHolding,
    arenaPlaybackActive,
    reactionControlsReady,
    latestPreviewRelease,
  ]);

  const defenceState: ArenaDefenceState = useMemo(() => {
    const inc = match.pendingIncoming?.contender;
    const secLeft = Math.max(0, Math.ceil(match.timerRemainingMs / 1000));
    return {
      open: Boolean(
        amIReacting &&
          inc &&
          !effectiveFlipEvent &&
          !isCardPlayHolding &&
          reactionControlsReady &&
          !reactionSubmitting,
      ),
      defenderId: mySeat,
      defenderName: match.fighters[mySeat].name,
      secondsLeft: secLeft,
      totalSeconds: snapshot.settings.reactionWindowSec,
      counterDrawSec: snapshot.settings.counterTimeSec,
      incomingSpellName: inc?.spellName ?? '',
      incomingElement: inc?.element ?? 'FIRE',
      incomingMode: inc?.mode ?? 'PROJECTILE',
      incomingForm: inc?.stage1Form ?? 'base',
      incomingClashPower: inc?.baseClashPower ?? 0,
    };
  }, [
    amIReacting,
    match,
    mySeat,
    snapshot.settings,
    effectiveFlipEvent,
    isCardPlayHolding,
    reactionControlsReady,
    reactionSubmitting,
  ]);

  const onlineReactionSlowMo = useMemo(
    () => ({
      active: Boolean(
        isReactionWindow &&
          reactionControlsReady &&
          !effectiveFlipEvent &&
          !isCardPlayHolding,
      ),
      totalSeconds: snapshot.settings.reactionWindowSec,
      remainingMs: match.timerRemainingMs,
      syncedAtMs: performance.now(),
    }),
    [
      isReactionWindow,
      reactionControlsReady,
      effectiveFlipEvent,
      isCardPlayHolding,
      snapshot.settings.reactionWindowSec,
      match.timerRemainingMs,
    ],
  );

  // Do not show Victory banner until any final card play, shatter, preview, or clash animation finishes!
  const winnerFighter =
    match.phase === 'victory' &&
    match.winnerSeat !== null &&
    !casterBreakEvent &&
    !effectiveFlipEvent &&
    !isCardPlayHolding &&
    !arenaPlaybackActive
      ? arenaFighters[match.winnerSeat]
      : null;

  // Scene routing:
  // 1) Keep Drafting / Card-Back visible during CardPlayScene, preview lock, or timeout-deduction modal
  // 2) Victory, active Arena Playback, Round Concluded pause, or Reaction Window -> ArenaScene
  // 3) Opponent drawing -> OpponentCardBackScene
  // 4) Local player drawing -> Drafting Table
  const showArenaScene =
    !casterBreakEvent &&
    !effectiveFlipEvent &&
    !isCardPlayHolding &&
    !isDeductionHolding &&
    (match.phase === 'victory' ||
      arenaPlaybackActive ||
      isRoundConcluded ||
      (isReactionWindow && reactionControlsReady));
  const showOpponentCardScene =
    Boolean(effectiveFlipEvent) ||
    (!casterBreakEvent &&
      !showArenaScene &&
      !isCardPlayHolding &&
      (isOpponentDraw || (isDeductionHolding && pendingDeduction?.seat === oppSeat)));

  // Snapshot pre-event fighters & standing wall contenders AFTER event effects have run
  useEffect(() => {
    prevArenaFightersRef.current = arenaFighters;
    for (const seat of [0, 1] as const) {
      const wall = match.fighters[seat].standingWall;
      if (wall?.contender) {
        lastStandingWallBySeatRef.current[seat] = wall.contender;
      } else if (match.phase === 'draw') {
        lastStandingWallBySeatRef.current[seat] = null;
      }
    }
    wasShowingArenaRef.current = showArenaScene;
  }, [arenaFighters, match.fighters, match.phase, showArenaScene]);

  // Track exact moment we exit Arena back to the Drafting Table so draw/counter-draw phase-ready
  // waits for the 820ms .scene-pan transition to finish before starting the player's draw timer.
  if (prevShowArenaForReadyRef.current && !showArenaScene) {
    lastArenaExitAtRef.current = performance.now();
  }
  prevShowArenaForReadyRef.current = showArenaScene;

  // Signal server `match:phase-ready` ONLY AFTER the active player's interactive UI is fully slid in & painted!
  useEffect(() => {
    if (snapshot.status !== 'in-match') return;

    const readyForReaction =
      match.phase === 'reaction-window' &&
      match.reactingSeat === mySeat &&
      showArenaScene &&
      defenceState.open &&
      !effectiveFlipEvent &&
      !isCardPlayHolding;

    const readyForDrawing =
      (match.phase === 'draw' || match.phase === 'counter-draw') &&
      match.drawingSeat === mySeat &&
      !showArenaScene &&
      !showOpponentCardScene &&
      !effectiveFlipEvent &&
      !isCardPlayHolding &&
      !isDeductionHolding;

    if (!readyForReaction && !readyForDrawing) return;

    const key = `${match.phase}:${match.eventSeq}:${match.turnNumber}`;
    if (lastReadySentKeyRef.current === key) return;

    const waitMs = readyForDrawing
      ? Math.max(0, 860 - (performance.now() - lastArenaExitAtRef.current))
      : 0;

    let raf1 = 0;
    let raf2 = 0;
    const sendReady = () => {
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          lastReadySentKeyRef.current = key;
          socket.send({
            type: 'match:phase-ready',
            phase: match.phase,
            seq: match.eventSeq,
          });
        });
      });
    };

    const delayTimer = waitMs > 0 ? window.setTimeout(sendReady, waitMs) : 0;
    if (waitMs === 0) sendReady();

    return () => {
      if (delayTimer) window.clearTimeout(delayTimer);
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [
    snapshot.status,
    match.phase,
    match.reactingSeat,
    match.drawingSeat,
    match.eventSeq,
    match.turnNumber,
    mySeat,
    showArenaScene,
    showOpponentCardScene,
    defenceState.open,
    effectiveFlipEvent,
    isCardPlayHolding,
    isDeductionHolding,
    socket,
  ]);

  const secLeft = Math.max(0, Math.ceil(match.timerRemainingMs / 1000));
  const timerPct =
    match.timerTotalMs > 0
      ? Math.max(0, Math.min(100, (match.timerRemainingMs / match.timerTotalMs) * 100))
      : 0;
  const isCounterDraft = match.phase === 'counter-draw';

  // Clear, unambiguous phase pill for header feedback under latency
  const phaseBadge = useMemo(() => {
    if (match.phase === 'intro') return { label: 'MATCH INTRO', cls: 'bg-[#14100c] text-[#f4d18b]' };
    if (shatterSceneData) return { label: 'CARD SHATTERED!', cls: 'bg-[#f8ece4] text-[#991b1b]' };
    if (casterBreakEvent) return { label: 'CARD SHATTERED!', cls: 'bg-[#f8ece4] text-[#991b1b]' };
    if (effectiveFlipEvent) return { label: 'REVEALING CARD', cls: 'bg-[#f2e4c7] text-[#854d0e]' };
    if (isCardPlayHolding) {
      return {
        label: activePreview?.unlocked
          ? amIPreviewCaster
            ? 'SWIPE CARD'
            : 'OPP SWIPING'
          : 'SPELL PREVIEW',
        cls: activePreview?.unlocked
          ? 'bg-[#dcead5] text-[#14532d]'
          : 'bg-[#f2e4c7] text-[#854d0e]',
      };
    }
    if (isDeductionHolding) return { label: "TIME'S UP", cls: 'bg-[#f8ece4] text-[#991b1b]' };
    if (match.phase === 'victory') return { label: 'DUEL OVER', cls: 'bg-[#14100c] text-[#f4d18b]' };
    if (isRoundConcluded) return { label: 'ROUND COMPLETE', cls: 'bg-[#dcead5] text-[#14532d]' };
    if (isReactionWindow) {
      return amIReacting
        ? { label: 'COUNTER WINDOW', cls: 'bg-[#f8ece4] text-[#991b1b]' }
        : { label: 'OPP REACTING', cls: 'bg-[#f2e4c7] text-[#854d0e]' };
    }
    if (isMyDraw) {
      return isCounterDraft
        ? { label: 'YOUR COUNTER', cls: 'bg-[#b91c1c] text-[#fbf4e4]' }
        : { label: 'YOUR TURN', cls: mySeat === 0 ? 'bg-[#b91c1c] text-[#fbf4e4]' : 'bg-[#1d4ed8] text-[#fbf4e4]' };
    }
    if (isOpponentDraw) {
      return isCounterDraft
        ? { label: 'OPP COUNTERING', cls: 'bg-[#f2e4c7] text-[#854d0e]' }
        : { label: 'OPP DRAWING', cls: 'bg-[#e5d2af] text-[#1f150d]' };
    }
    return { label: 'IN DUEL', cls: 'bg-[#e5d2af] text-[#1f150d]' };
  }, [
    shatterSceneData,
    casterBreakEvent,
    effectiveFlipEvent,
    isCardPlayHolding,
    amIPreviewCaster,
    activePreview?.unlocked,
    isDeductionHolding,
    match.phase,
    isRoundConcluded,
    isReactionWindow,
    amIReacting,
    isMyDraw,
    isCounterDraft,
    mySeat,
    isOpponentDraw,
  ]);

  const effectiveArenaActivePlayer: 0 | 1 =
    arenaPerspectiveSeat ??
    (isReactionWindow && match.pendingIncoming
      ? match.pendingIncoming.attackerId
      : match.activePlayer);

  const requestReturnToRoom = () => {
    if (match.phase === 'victory') {
      onReturnToRoom();
    } else {
      setConfirmExitMode('return-room');
    }
  };

  const requestLeave = () => {
    if (match.phase === 'victory') {
      onLeaveMatch();
    } else {
      setConfirmExitMode('leave-room');
    }
  };

  const oppStatus = snapshot.opponentStatus;
  const rematchDisabled = Boolean(oppStatus && oppStatus.presence !== 'connected');
  const rematchLabel =
    oppStatus?.presence === 'in-room'
      ? 'Opp in Room'
      : oppStatus?.presence === 'left-room'
        ? 'Opp Left'
        : oppStatus?.presence === 'reconnecting'
          ? 'Reconnecting…'
          : 'Play Again';

  return (
    <div className="h-full w-full overflow-clip bg-[#14100c] text-[#1f150d] flex flex-col">
      {/* Reconnecting Banner */}
      {connectionState === 'reconnecting' && (
        <div className="bg-[#f2e4c7] border-b-2 border-[#0d0805] px-4 py-1.5 text-center font-px text-[8.5px] text-[#854d0e] flex items-center justify-center gap-2 shrink-0">
          <Wifi className="w-3.5 h-3.5 animate-pulse" />
          <span>CONNECTION LOST — RECONNECTING TO ROOM {snapshot.code}…</span>
        </div>
      )}

      {/* Server Notice Toast */}
      {noticeMessage && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 border-[3px] border-[#201710] bg-[#efe0c2] text-[#1f150d] px-3.5 py-2 pixel-shadow-sm flex items-center gap-3 max-w-[92vw]">
          <span className="text-[17px]">{noticeMessage}</span>
          <button
            type="button"
            onClick={onClearNotice}
            className="font-px text-[8px] px-1.5 py-0.5 border border-[#201710] bg-[#fbf4e4] text-[#1f150d] cursor-pointer"
          >
            X
          </button>
        </div>
      )}

      {/* Synchronized Pre-Duel Match Intro (Duelist Showcase + 3-2-1-DRAW Countdown) */}
      <MatchIntroOverlay
        open={match.phase === 'intro'}
        p1Name={match.fighters[0].name}
        p2Name={match.fighters[1].name}
        startingHp={snapshot.settings.maxHp}
        castTimeSec={snapshot.settings.castTimeSec}
        initialElapsedMs={match.intro?.elapsedMs ?? 0}
        onlineSkipState={{
          mySkipped: Boolean(match.intro?.skippedSeats.includes(mySeat)),
          opponentName: oppName,
          onRequestSkip: () => socket.send({ type: 'match:skip-intro' }),
        }}
        onComplete={() => {}}
      />

      {/* Dedicated Card-Playing Scene (Morph -> Tabletop Slam -> Server Lock Countdown -> Caster Free Swipe / Shatter) */}
      <CardPlayScene
        data={activeCardPlayData}
        canDismiss={amIPreviewCaster}
        externalLockSecondsLeft={
          activePreview ? Math.ceil(activePreview.lockRemainingMs / 1000) : 0
        }
        externalLockTotalSec={
          activePreview ? Math.max(1, Math.ceil(activePreview.lockTotalMs / 1000)) : 6
        }
        autoSkipSec={10}
        waitingForCasterName={activePreview?.casterName}
        deferHideUntilCleared
        onDismiss={handleCasterDismissPreview}
        onShatterComplete={handleShatterSceneComplete}
      />

      {/* Restored Time's Up Invalid / Non-Solid Glyph Deduction & Forfeit Round Popup */}
      <StabilityDeductionOverlay
        data={deductionOverlayData}
        readOnly={Boolean(pendingDeduction && pendingDeduction.seat !== mySeat)}
        autoResolveSecondsLeft={
          pendingDeduction
            ? Math.max(0, Math.ceil(pendingDeduction.autoResolveRemainingMs / 1000))
            : undefined
        }
        submitting={deductionSubmitting}
        onResolve={handleResolveDeduction}
      />

      <ErrorToastPopup
        issue={isMyDraw ? (errorToast?.issue ?? null) : null}
        totalCount={errorToast?.totalCount ?? 0}
        triggerKey={errorToast?.triggerKey ?? 0}
        onJumpToIssue={(iss) => {
          setActiveIssueId(iss.id);
          setFocusUserTabSeq((n) => n + 1);
          setErrorToast(null);
        }}
        onDismiss={() => setErrorToast(null)}
      />

      <DisconnectGraceOverlay
        pause={
          snapshot.status === 'paused-disconnect' &&
          snapshot.disconnectPause &&
          snapshot.disconnectPause.disconnectedSeat !== mySeat
            ? snapshot.disconnectPause
            : null
        }
        onKeepWaiting={() => socket.send({ type: 'match:keep-waiting' })}
        onClaimForfeit={() => socket.send({ type: 'match:forfeit-claim' })}
      />

      <PauseMenuModal
        open={pauseOpen}
        activePlayer={match.drawingSeat ?? match.activePlayer}
        muted={muted}
        isFullscreen={isFullscreen}
        isOnline
        roomCode={snapshot.code}
        onResume={() => {
          retroAudio.playToggle();
          setPauseOpen(false);
        }}
        onToggleMute={onToggleMute}
        onToggleFullscreen={onToggleFullscreen}
        onReturnToRoom={requestReturnToRoom}
        onExit={requestLeave}
      />

      <TurnCalloutOverlay callout={turnCallout} />

      <ConfirmLeaveModal
        open={confirmExitMode !== null}
        title={confirmExitMode === 'return-room' ? 'RETURN TO ROOM LOBBY?' : 'LEAVE ROOM COMPLETELY?'}
        description={
          confirmExitMode === 'return-room'
            ? `Returning to Room ${snapshot.code} mid-duel awards a forfeit victory to ${oppName}, while keeping you inside the room.`
            : `Leaving Room ${snapshot.code} mid-duel awards a forfeit victory to ${oppName} and disconnects you from the room.`
        }
        confirmLabel={confirmExitMode === 'return-room' ? 'Forfeit & Back to Room' : 'Forfeit & Leave'}
        onConfirm={() => {
          const mode = confirmExitMode;
          setConfirmExitMode(null);
          if (mode === 'return-room') {
            onReturnToRoom();
          } else {
            onLeaveMatch();
          }
        }}
        onCancel={() => setConfirmExitMode(null)}
      />

      {/* ══════════════ PERSISTENT 2-PANEL TRACK (PRE-MOUNTED ARENA = ZERO FREEZE / ZERO SKIPPED CLASH) ══════════════ */}
      <div className="flex-1 min-h-0 w-full relative overflow-clip">
        <div
          className={`scene-pan flex w-[200%] h-full ${
            showArenaScene ? '-translate-x-1/2' : 'translate-x-0'
          }`}
        >
          {/* PANEL 1 (LEFT): DRAFTING TABLE OR OPPONENT CARD-BACK SCENE */}
          <section
            aria-hidden={showArenaScene}
            className={`flex-none w-1/2 min-w-0 h-full min-h-0 flex flex-col overflow-y-auto overflow-x-clip overscroll-contain transition-colors duration-200 ${
              showArenaScene ? 'pointer-events-none ' : ''
            }${(match.drawingSeat ?? match.activePlayer) === 0 ? 'bg-drafting-p1' : 'bg-drafting-p2'}`}
          >
            <div
              aria-hidden="true"
              className="w-full h-2 shrink-0"
              style={{
                backgroundColor:
                  (match.drawingSeat ?? match.activePlayer) === 0 ? '#d62828' : '#1d4ed8',
              }}
            />

            {/* Online Match Header */}
            <header
              className={`w-full border-b-[3px] mland:border-b-2 bg-[#201710] text-[#fbf4e4] px-2.5 sm:px-4 mland:px-2.5 py-1.5 sm:py-2 mland:py-1 flex items-center justify-between gap-2 shrink-0 transition-opacity duration-150 ${
                isCardPlayHolding ? 'opacity-0 pointer-events-none ' : 'opacity-100 '
              }${
                (match.drawingSeat ?? match.activePlayer) === 0
                  ? 'border-[#b91c1c]'
                  : 'border-[#1d4ed8]'
              }`}
            >
              <div className="flex items-center gap-2 mland:gap-1.5 min-w-0">
                <span
                  className={`font-px text-[8px] mland:text-[6.5px] px-1.5 py-1 mland:py-0.5 border-2 border-[#0d0805] text-[#fbf4e4] whitespace-nowrap shrink-0 ${
                    (match.drawingSeat ?? match.activePlayer) === 0
                      ? 'bg-[#b91c1c]'
                      : 'bg-[#1e3a8a]'
                  }`}
                >
                  <span className="hidden sm:inline mland:hidden">ROOM </span>
                  {snapshot.code}
                </span>
                <span
                  className={`hidden md:inline-block mland:inline-block font-px text-[7.5px] mland:text-[6.5px] px-2 mland:px-1.5 py-1 mland:py-0.5 border-2 border-[#0d0805] whitespace-nowrap shrink-0 ${phaseBadge.cls}`}
                >
                  {phaseBadge.label}
                </span>
                {oppStatus && (
                  <span
                    title={`Opponent ${oppStatus.nickname}: ${oppStatus.activityLabel}`}
                    className="inline-flex items-center gap-1.5 border-2 border-[#0d0805] bg-[#faf3e2] px-2 py-0.5 mland:px-1.5 mland:py-0.5 min-w-0 max-w-[165px] sm:max-w-[220px]"
                  >
                    <span
                      className={`w-2 h-2 shrink-0 inline-block ${
                        oppStatus.presence === 'connected'
                          ? 'bg-[#16a34a]'
                          : oppStatus.presence === 'reconnecting'
                            ? 'bg-[#f59e0b] animate-pulse'
                            : oppStatus.presence === 'in-room'
                              ? 'bg-[#1d4ed8]'
                              : 'bg-[#71717a]'
                      }`}
                    />
                    <span className="font-px text-[6.5px] sm:text-[7px] text-[#1f150d] truncate">
                      {oppStatus.nickname}
                    </span>
                    <span className="hidden lg:inline text-[14px] text-[#5a422d] whitespace-nowrap">
                      · {oppStatus.activityLabel}
                    </span>
                  </span>
                )}
              </div>

              {/* Health Bars for both players (desktop & synced mobile landscape) */}
              <div className="hidden sm:flex mland:flex items-center gap-2 mland:gap-1.5 flex-1 justify-center max-w-[400px] mland:max-w-[290px]">
                <HealthBar
                  hp={match.fighters[0].hp}
                  maxHp={match.fighters[0].maxHp}
                  label="P1"
                  labelTone="p1"
                  size="sm"
                  showMax={false}
                  className={`flex-1 max-w-[180px] mland:max-w-[135px] ${(match.drawingSeat ?? match.activePlayer) === 0 ? '' : 'opacity-85'}`}
                />
                <HealthBar
                  hp={match.fighters[1].hp}
                  maxHp={match.fighters[1].maxHp}
                  label="P2"
                  labelTone="p2"
                  size="sm"
                  showMax={false}
                  className={`flex-1 max-w-[180px] mland:max-w-[135px] ${(match.drawingSeat ?? match.activePlayer) === 1 ? '' : 'opacity-85'}`}
                />
              </div>

              {/* Right Controls: Candlelit Brass Beveled Square Concordance & Pause Icon Buttons */}
              <div className="flex items-center gap-2 mland:gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onOpenConcordance}
                  aria-label="Open Sigil Concordance"
                  title="Sigil Concordance"
                  className="w-9 h-9 sm:w-10 sm:h-10 mland:w-7 mland:h-7 bg-[#312318] hover:bg-[#423022] active:translate-y-[1px] border-2 border-[#c6984b] text-[#f4d18b] inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                  style={{
                    boxShadow:
                      '0 0 0 2px #0d0805, inset 0 2px 0 rgba(244,209,139,0.16), inset 0 -2px 0 rgba(0,0,0,0.45)',
                  }}
                >
                  <ConcordanceBookIcon monochrome className="w-5 h-5 mland:w-3.5 mland:h-3.5 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    retroAudio.playToggle();
                    setPauseOpen(true);
                  }}
                  aria-label="Open Pause Menu"
                  title="Pause Menu (SFX, Fullscreen, Leave Match)"
                  className="w-9 h-9 sm:w-10 sm:h-10 mland:w-7 mland:h-7 bg-[#312318] hover:bg-[#423022] active:translate-y-[1px] border-2 border-[#c6984b] text-[#f4d18b] inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                  style={{
                    boxShadow:
                      '0 0 0 2px #0d0805, inset 0 2px 0 rgba(244,209,139,0.16), inset 0 -2px 0 rgba(0,0,0,0.45)',
                  }}
                >
                  <PausePixelIcon className="w-4 h-4 mland:w-3 mland:h-3 shrink-0" />
                </button>
              </div>
            </header>

            {showOpponentCardScene ? (
              <main
                className={`flex-1 flex items-center justify-center p-3 sm:p-5 mland:p-2 transition-opacity duration-150 ${
                  isCardPlayHolding ? 'opacity-0 pointer-events-none' : 'opacity-100'
                }`}
              >
                <OpponentCardBackScene
                  opponentSeat={oppSeat}
                  opponentName={oppName}
                  isCounterDraft={isCounterDraft}
                  timerRemainingMs={match.timerRemainingMs}
                  timerTotalMs={match.timerTotalMs}
                  timerPaused={match.timerPaused}
                  draft={match.opponentDraft}
                  fighters={match.fighters}
                  revealEvent={effectiveFlipEvent}
                  onRevealComplete={handleCardFlipComplete}
                />
              </main>
            ) : (
              <main
                className={`flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 mland:px-2.5 py-2 sm:py-3 mland:py-1.5 grid grid-cols-1 lg:grid-cols-12 mland:grid-cols-12 gap-4 sm:gap-5 mland:gap-2.5 items-start transition-opacity duration-150 ${
                  isCardPlayHolding ? 'opacity-0 pointer-events-none' : 'opacity-100'
                }`}
              >
                <div className="min-w-0 lg:col-span-6 mland:col-span-5 flex flex-col items-center gap-2 sm:gap-3 mland:gap-1.5">
                  {/* Counter Mode Intel */}
                  {isCounterDraft && match.pendingIncoming && (
                    <div
                      className={`w-full max-w-[316px] sm:max-w-[348px] mland:max-w-[244px] border-[3px] mland:border-2 px-3 py-2 mland:px-2 mland:py-1 ${
                        mySeat === 0
                          ? 'border-[#b91c1c] bg-[#efe0c2] pixel-shadow-red-sm'
                          : 'border-[#1d4ed8] bg-[#efe0c2] pixel-shadow-blue-sm'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-px text-[8.5px] mland:text-[6.5px] ${
                            mySeat === 0 ? 'text-[#991b1b]' : 'text-[#1e3a8a]'
                          }`}
                        >
                          COUNTER MODE
                        </span>
                        <span className="font-px text-[8px] mland:text-[6.5px] text-[#1f150d] tabular-nums">
                          PWR {match.pendingIncoming.contender.baseClashPower}
                          {match.pendingIncoming.contender.mode === 'STATIONARY' ? ' ×1.35' : ''}
                        </span>
                      </div>
                      <div className="mt-1 mland:mt-0.5 flex items-start gap-1.5 text-[17px] mland:text-[13px] text-[#1f150d] font-bold">
                        <ElementPixelIcon
                          element={match.pendingIncoming.contender.element}
                          className="w-4 h-4 mland:w-3 mland:h-3 shrink-0 mt-0.5"
                        />
                        <div className="min-w-0 flex-1">
                          <ExpandableText
                            text={match.pendingIncoming.contender.spellName}
                            className="font-bold leading-snug"
                          />
                        </div>
                      </div>
                      <div className="text-[15px] mland:text-[11.5px] text-[#5a422d] leading-tight">
                        {ELEMENT_VISUALS[match.pendingIncoming.contender.element].name} ·{' '}
                        {ALL_FORM_SPECS[match.pendingIncoming.contender.stage1Form].displayLabel} ·{' '}
                        {match.pendingIncoming.contender.mode === 'STATIONARY'
                          ? 'Stationary Wall (breach with Projectile)'
                          : 'Incoming Projectile'}
                      </div>
                    </div>
                  )}

                  {/* Mobile Portrait Green Health Bars (hidden on sm+ and mobile landscape) */}
                  <div className="w-full max-w-[316px] sm:max-w-[348px] flex sm:hidden mland:hidden items-center gap-2">
                    <HealthBar
                      hp={match.fighters[0].hp}
                      maxHp={match.fighters[0].maxHp}
                      label="P1"
                      labelTone="p1"
                      size="sm"
                      showMax={false}
                      className={`flex-1 ${mySeat === 0 ? '' : 'opacity-80'}`}
                    />
                    <HealthBar
                      hp={match.fighters[1].hp}
                      maxHp={match.fighters[1].maxHp}
                      label="P2"
                      labelTone="p2"
                      size="sm"
                      showMax={false}
                      className={`flex-1 ${mySeat === 1 ? '' : 'opacity-80'}`}
                    />
                  </div>

                  {/* Dark Beveled Pixel Hourglass Authoritative Cast Timer */}
                  <div className="w-full max-w-[316px] sm:max-w-[348px] mland:max-w-[244px]">
                    <HudTimerBar
                      pct={timerPct}
                      label={`${secLeft}s`}
                      urgent={secLeft <= 6 && !match.timerPaused}
                      positive={Boolean(match.timerPaused)}
                    >
                      {!isCounterDraft && match.lastStunAppliedSec > 0 && (
                        <div className="mt-1.5 font-px text-[7.5px] mland:text-[6.5px] text-[#fca5a5]">
                          -{formatSecondsShort(match.lastStunAppliedSec)} STUN APPLIED
                        </div>
                      )}
                      {castSubmitting && (
                        <div className="mt-1.5 font-px text-[7.5px] mland:text-[6.5px] text-[#93c5fd]">
                          VERIFYING GLYPH &amp; ROLLING STABILITY…
                        </div>
                      )}
                    </HudTimerBar>
                  </div>

                  {/* Spell Card with Integrated Bottom Play Button & Swipe-to-Shuffle */}
                  <div className="w-full max-w-[316px] sm:max-w-[348px] mland:max-w-[244px]">
                  <SpellCard
                    activePlayer={mySeat}
                    strokes={casterBreakEvent ? casterBreakEvent.strokes : strokes}
                    reading={reading}
                    glyph={glyph}
                    movementMode={casterBreakEvent ? casterBreakEvent.movementMode : movementMode}
                    modeSwapSeq={modeSwapSeq}
                    wallStreak={match.fighters[mySeat].wallStreak}
                    drawTool={drawTool}
                    showGuides={showGuides}
                    highlightedSlots={highlightedSlots}
                    ghostPreviews={
                      (snapshot.settings.stampMode ?? 'stamp') === 'preview'
                        ? ghostPreviews
                        : undefined
                    }
                    disabled={!isMyDraw || castSubmitting || Boolean(casterBreakEvent)}
                    shaking={false}
                    slamming={false}
                    breaking={false}
                    breakReason={null}
                    onStrokesChange={(next) => dispatchHistory({ type: 'COMMIT', next })}
                    onToggleMode={handleToggleMode}
                    onPadInteract={() => setActiveIssueId(null)}
                    canvasRef={padCanvasRef}
                    onPlayCard={handleSubmitCast}
                    playDisabled={!isMyDraw || castSubmitting}
                    playReady={glyph.solid}
                    playLabel={
                      castSubmitting
                        ? 'VERIFYING & CASTING…'
                        : glyph.solid
                          ? isCounterDraft
                            ? `Unleash Counter (${glyph.stability.totalPercent}%)`
                            : `Play Card (${glyph.stability.totalPercent}%)`
                          : 'Fix Blocking Issues to Play'
                    }
                    toolbarOverlay={
                      <FloatingDrawToolbar
                        activePlayer={mySeat}
                        minimized={toolbarMinimized}
                        disabled={!isMyDraw || castSubmitting}
                        drawTool={drawTool}
                        canUndo={history.past.length > 0}
                        canRedo={history.future.length > 0}
                        hasStrokes={strokes.length > 0}
                        showGuides={showGuides}
                        onToggleMinimized={() => {
                          retroAudio.playToggle();
                          setToolbarMinimized((v) => !v);
                        }}
                        onUndo={() => dispatchHistory({ type: 'UNDO' })}
                        onRedo={() => dispatchHistory({ type: 'REDO' })}
                        onSelectTool={(nextTool) => {
                          if (drawTool !== nextTool) {
                            retroAudio.playToggle();
                            setDrawTool(nextTool);
                          }
                        }}
                        onClear={() => {
                          dispatchHistory({ type: 'COMMIT', next: [] });
                          setGhostPreviews({});
                          setActiveIssueId(null);
                        }}
                        onToggleGuides={() => setShowGuides((v) => !v)}
                      />
                    }
                  />
                  </div>
                </div>

                <div className="min-w-0 lg:col-span-6 mland:col-span-7 flex flex-col gap-4 mland:gap-2 pb-6 mland:pb-3">
                  <StabilityPreviewPanel
                    activePlayer={mySeat}
                    glyph={glyph}
                    castTimeSec={snapshot.settings.castTimeSec}
                  />
                  {(snapshot.settings.stampMode ?? 'stamp') !== 'none' && (
                    <QuickStampBar
                      activePlayer={mySeat}
                      assistMode={
                        (snapshot.settings.stampMode ?? 'stamp') === 'preview'
                          ? 'preview'
                          : 'stamp'
                      }
                      strokes={strokes}
                      glyph={glyph}
                      reading={reading}
                      previewSlots={ghostPreviews}
                      disabled={!isMyDraw || castSubmitting || Boolean(casterBreakEvent)}
                      onReplaceStrokes={(next) => {
                        setActiveIssueId(null);
                        setDrawTool('draw');
                        dispatchHistory({ type: 'COMMIT', next });
                      }}
                      onTogglePreviewSlots={handleToggleGhostPreview}
                      onPlayCard={handleSubmitCast}
                      playDisabled={!isMyDraw || castSubmitting || Boolean(casterBreakEvent)}
                      playReady={glyph.solid}
                      isStationary={movementMode === 'STATIONARY'}
                      playLabel={
                        castSubmitting
                          ? 'VERIFYING & CASTING…'
                          : glyph.solid
                            ? isCounterDraft
                              ? `Unleash Counter (${glyph.stability.totalPercent}%)`
                              : `Play Card (${glyph.stability.totalPercent}%)`
                            : 'Fix Blocking Issues to Play'
                      }
                    />
                  )}
                  <DiagnosticsTabs
                    activePlayer={mySeat}
                    glyph={glyph}
                    reading={reading}
                    recognizerMode={recognizerMode}
                    recognizerNote={recognizerNote}
                    activeIssueId={activeIssueId}
                    focusUserTabSeq={focusUserTabSeq}
                    onSelectIssue={(iss) => setActiveIssueId(iss ? iss.id : null)}
                    onLoadModelWeights={async () => ({
                      ok: false,
                      message: 'Server-verified model active during online duels.',
                    })}
                    isAdmin={isAdmin}
                  />
                </div>
              </main>
            )}
          </section>

          {/* PANEL 2 (RIGHT): PRE-MOUNTED PERSISTENT ARENA SCENE (REACTION / CLASH / ROUND COMPLETE / VICTORY) */}
          <div
            aria-hidden={!showArenaScene}
            className={`flex-none w-1/2 min-w-0 h-full relative overflow-clip${
              !showArenaScene ? ' pointer-events-none' : ''
            }`}
          >
            <ArenaScene
              active={showArenaScene}
              fighters={displayedFighters}
              activePlayer={effectiveArenaActivePlayer}
              focusPlayer={
                arenaFocusPlayer ??
                (isRoundConcluded ? (match.roundConcluded?.nextPlayerSeat ?? null) : null)
              }
              castingPlayer={castingPlayer}
              hitPlayer={hitPlayer}
              hitSeq={hitSeq}
              wizardReactions={wizardReactions}
              flashArena={flashArena}
              cameraShake={cameraShake}
              sceneCut={null}
              transientCaption={transientCaption}
              actionVisual={actionVisual}
              clashVisual={clashVisual}
              hideCharacters={false}
              floatingTexts={floatingTexts}
              damageCounters={damageCounters}
              defenceState={defenceState}
              reactionSlowMo={onlineReactionSlowMo}
              nextTurnPrompt={{
                open: Boolean(
                  isRoundConcluded &&
                    match.roundConcluded &&
                    match.roundConcluded.nextPlayerSeat === mySeat &&
                    !proceedSubmitting,
                ),
                nextPlayerId: match.roundConcluded?.nextPlayerSeat ?? 0,
                nextPlayerName: match.roundConcluded?.nextPlayerName ?? 'Next Player',
              }}
              winner={winnerFighter}
              isFullscreen={isFullscreen}
              nightMode={Boolean(match.arenaNightMode)}
              onToggleFullscreen={onToggleFullscreen}
              onCounterCast={() => {
                if (reactionSubmitting) return;
                setReactionSubmitting(true);
                clearPlaybackTimers();
                arenaPlaybackActiveRef.current = false;
                setArenaPlaybackActive(false);
                setReactionControlsReady(false);
                setActionVisual(null);
                socket.send({ type: 'match:reaction-choice', choice: 'counter' });
              }}
              onTakeHit={() => {
                if (reactionSubmitting) return;
                setReactionSubmitting(true);
                setReactionControlsReady(false);
                socket.send({ type: 'match:reaction-choice', choice: 'take-hit' });
              }}
              onProceedNextTurn={handleProceedNextTurn}
              onRestart={() => socket.send({ type: 'match:rematch' })}
              onReturnToRoom={requestReturnToRoom}
              onGoHome={requestLeave}
              rematchDisabled={rematchDisabled}
              rematchLabel={rematchLabel}
              opponentStatus={oppStatus}
              onOpenPause={() => {
                retroAudio.playToggle();
                setPauseOpen(true);
              }}
            />

            {/* Arena Round Summary Banner during Post-Round Pause (never overlaps Clash, Callout, or Preview) */}
            {showArenaScene &&
              isRoundConcluded &&
              match.roundConcluded &&
              !clashVisual &&
              !turnCallout &&
              !winnerFighter && (
                <div className="pointer-events-none absolute inset-x-3 top-14 sm:top-16 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-30 sm:w-[min(92%,520px)]">
                  <div
                    className={`border-[4px] bg-[#efe0c2]/95 px-4 py-3 text-center ${
                      match.roundConcluded.nextPlayerSeat === 0
                        ? 'border-[#b91c1c] pixel-shadow-red'
                        : 'border-[#1d4ed8] pixel-shadow-blue'
                    }`}
                  >
                    <div
                      className={`font-px text-[10px] sm:text-[11px] ${
                        match.roundConcluded.nextPlayerSeat === 0
                          ? 'text-[#991b1b]'
                          : 'text-[#1e3a8a]'
                      }`}
                    >
                      {match.roundConcluded.summaryTitle}
                    </div>
                    <p className="mt-1 text-[17px] text-[#4a3625] leading-snug">
                      {match.roundConcluded.summaryDetail}
                    </p>
                  </div>
                </div>
              )}

            {/* Waiting Player Bottom Status Plate during Post-Round Pause (or while Proceed is syncing) */}
            {showArenaScene &&
              isRoundConcluded &&
              match.roundConcluded &&
              !winnerFighter &&
              (match.roundConcluded.nextPlayerSeat !== mySeat || proceedSubmitting) && (
                <div className="absolute inset-x-3 bottom-[max(1rem,calc(env(safe-area-inset-bottom,0px)+14px))] sm:bottom-[max(1.5rem,calc(env(safe-area-inset-bottom,0px)+18px))] sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-30 sm:w-[min(92%,440px)]">
                  <div
                    className={`border-[4px] bg-[#efe0c2]/95 px-4 py-3.5 text-center ${
                      match.roundConcluded.nextPlayerSeat === 0
                        ? 'border-[#b91c1c] pixel-shadow-red'
                        : 'border-[#1d4ed8] pixel-shadow-blue'
                    }`}
                  >
                    <div
                      className={`font-px text-[9px] ${
                        match.roundConcluded.nextPlayerSeat === 0
                          ? 'text-[#991b1b]'
                          : 'text-[#1e3a8a]'
                      }`}
                    >
                      {proceedSubmitting
                        ? 'STARTING NEXT TURN…'
                        : `WAITING FOR ${match.roundConcluded.nextPlayerName.toUpperCase()}…`}
                    </div>
                    <div className="text-[16px] text-[#5a422d] mt-1">
                      {proceedSubmitting
                        ? 'Syncing drafting table with server'
                        : `Round paused until ${match.roundConcluded.nextPlayerName} clicks Proceed`}
                    </div>
                  </div>
                </div>
              )}

            {/* Clear Bottom Status Plate for Attacker Waiting on Defender's Reaction Window (or while Defender choice sends) */}
            {showArenaScene &&
              isReactionWindow &&
              reactionControlsReady &&
              !winnerFighter &&
              (!amIReacting || reactionSubmitting) && (
                <div className="absolute inset-x-3 bottom-[max(1rem,calc(env(safe-area-inset-bottom,0px)+14px))] sm:bottom-[max(1.5rem,calc(env(safe-area-inset-bottom,0px)+18px))] sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-30 sm:w-[min(92%,440px)]">
                  <div
                    className={`border-[4px] bg-[#efe0c2]/95 px-4 py-3 space-y-2 ${
                      oppSeat === 0
                        ? 'border-[#b91c1c] pixel-shadow-red'
                        : 'border-[#1d4ed8] pixel-shadow-blue'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <ExpandableText
                          text={
                            reactionSubmitting
                              ? 'SENDING REACTION…'
                              : `WAITING FOR ${oppName.toUpperCase()} TO REACT`
                          }
                          className={`font-px text-[9px] leading-snug ${
                            oppSeat === 0 ? 'text-[#991b1b]' : 'text-[#1e3a8a]'
                          }`}
                        />
                      </div>
                      <span
                        className={`font-px text-[10px] tabular-nums shrink-0 ${
                          oppSeat === 0 ? 'text-[#b91c1c]' : 'text-[#1d4ed8]'
                        }`}
                      >
                        {match.timerPaused ? `${secLeft}s · SYNC` : `${secLeft}s`}
                      </span>
                    </div>
                    <div
                      className={`h-2.5 w-full border-2 overflow-hidden ${
                        oppSeat === 0
                          ? 'border-[#7f1d1d] bg-[#f8ece4]'
                          : 'border-[#1e3a8a] bg-[#ebeef4]'
                      }`}
                    >
                      <div
                        className={`h-full transition-[width] duration-150 ${
                          oppSeat === 0 ? 'bg-[#d62828]' : 'bg-[#1d4ed8]'
                        }`}
                        style={{ width: `${timerPct}%` }}
                      />
                    </div>
                    <div className="text-[15px] text-[#5a422d]">
                      {reactionSubmitting
                        ? 'Syncing with server…'
                        : `${oppName} is deciding whether to Counter Cast or ${match.pendingIncoming?.contender.mode === 'STATIONARY' ? 'Let Guard Stand' : 'Take Hit'}`}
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
