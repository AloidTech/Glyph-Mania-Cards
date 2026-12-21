import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { LogOut, Wifi } from 'lucide-react';
import { retroAudio } from '../engine/audio';
import type { GlyphRecognizer } from '../engine/glyphRecognizer';
import { resolveGlyph } from '../engine/glyphResolver';
import type {
  CastRevealEvent,
  DirectHitEvent,
  OnlineFighterSnapshot,
  RoomSnapshot,
} from '../engine/multiplayerTypes';
import {
  ELEMENT_VISUALS,
  FORM_SPECS,
  ingestReading,
} from '../engine/sigilRegistry';
import type {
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
  type FloatingTextEvent,
} from './ArenaScene';
import { ConfirmLeaveModal } from './ConfirmLeaveModal';
import { DiagnosticsTabs } from './DiagnosticsTabs';
import { DisconnectGraceOverlay } from './DisconnectGraceOverlay';
import { ErrorToastPopup } from './ErrorToastPopup';
import { FloatingDrawToolbar } from './FloatingDrawToolbar';
import { OpponentCardBackScene } from './OpponentCardBackScene';
import { PhenoFlashOverlay, type PhenoFlashData } from './PhenoFlashOverlay';
import { ConcordanceBookIcon, ElementPixelIcon, FullscreenPixelIcon } from './PixelIcons';
import { type DrawTool, SpellCard } from './SpellCard';
import { StabilityPreviewPanel } from './StabilityPreviewPanel';

interface OnlineDuelViewProps {
  snapshot: RoomSnapshot;
  socket: MultiplayerSocketClient;
  connectionState: ConnectionState;
  recognizer: GlyphRecognizer;
  recognizerMode: 'loading' | 'tfjs' | 'geometric-fallback';
  recognizerNote: string;
  latestCastReveal: CastRevealEvent | null;
  releasedPreviewSeq: number;
  latestDirectHit: DirectHitEvent | null;
  noticeMessage: string | null;
  muted: boolean;
  isFullscreen: boolean;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onOpenConcordance: () => void;
  onLeaveMatch: () => void;
  onClearNotice: () => void;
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
  releasedPreviewSeq,
  latestDirectHit,
  noticeMessage,
  muted,
  isFullscreen,
  onToggleMute,
  onToggleFullscreen,
  onOpenConcordance,
  onLeaveMatch,
  onClearNotice,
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
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);

  // Opponent Card-Back 3D Flip Reveal -> Synchronized Caster-Controlled Preview (10s lock) -> Persistent Arena playback
  const [activeFlipEvent, setActiveFlipEvent] = useState<CastRevealEvent | null>(null);
  const [pendingPreviewEvent, setPendingPreviewEvent] = useState<CastRevealEvent | null>(null);
  const [previewUnlockAtMs, setPreviewUnlockAtMs] = useState(0);
  const [previewUnlockDelaySec, setPreviewUnlockDelaySec] = useState(0);
  const [phenoFlash, setPhenoFlash] = useState<PhenoFlashData | null>(null);
  const [arenaPlaybackActive, setArenaPlaybackActive] = useState(false);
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
  const [wizardReactions, setWizardReactions] = useState<[WizardReactionState, WizardReactionState]>([
    { kind: 'idle', intensity: 'normal', seq: 0 },
    { kind: 'idle', intensity: 'normal', seq: 0 },
  ]);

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

  const clearPlaybackTimers = useCallback(() => {
    for (const t of playbackTimersRef.current) window.clearTimeout(t);
    playbackTimersRef.current = [];
  }, []);

  useEffect(() => clearPlaybackTimers, [clearPlaybackTimers]);

  // Reset local drawing pad cleanly each time a new local drawing phase begins.
  // CRITICAL: When entering counter-draw, immediately exit Arena playback so the Counter Drawing page mounts right away!
  const turnKey = `${match.turnNumber}:${match.phase}:${match.drawingSeat ?? 'none'}:${match.eventSeq}`;
  useEffect(() => {
    if (turnKey === lastTurnKeyRef.current) return;
    lastTurnKeyRef.current = turnKey;
    if (match.phase === 'counter-draw') {
      clearPlaybackTimers();
      setActiveFlipEvent(null);
      setPendingPreviewEvent(null);
      setPhenoFlash(null);
      setArenaPlaybackActive(false);
      setReactionControlsReady(false);
      setActionVisual(null);
      setClashVisual(null);
      setCastingPlayer(null);
      setTransientCaption(null);
    }
    if (match.drawingSeat === mySeat && (match.phase === 'draw' || match.phase === 'counter-draw')) {
      dispatchHistory({ type: 'RESET' });
      setReading(null);
      setMovementMode('PROJECTILE');
      setDrawTool('draw');
      setActiveIssueId(null);
      setErrorToast(null);
      setCastSubmitting(false);
    }
  }, [turnKey, match.drawingSeat, match.phase, mySeat, clearPlaybackTimers]);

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
    }, 110);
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
    }, 380);
    return () => window.clearTimeout(timer);
  }, [strokes, movementMode, isMyDraw, socket]);

  const glyph = useMemo(() => resolveGlyph(reading, movementMode), [reading, movementMode]);

  // Show user error toast on new blocking issues while drawing
  useEffect(() => {
    if (!isMyDraw || strokes.length === 0 || !reading) {
      setErrorToast(null);
      return;
    }
    const primary = glyph.blockingErrors[0];
    if (!primary) {
      lastToastSigRef.current = '';
      setErrorToast(null);
      return;
    }
    const sig = `${primary.id}:${primary.userMessage}`;
    if (sig !== lastToastSigRef.current) {
      lastToastSigRef.current = sig;
      setErrorToast({
        issue: primary,
        totalCount: glyph.blockingErrors.length,
        triggerKey: Date.now(),
      });
    }
  }, [glyph, reading, strokes.length, isMyDraw]);

  // Step 3: Run Arena launch / clash / wall / misfire playback AFTER player swipes or clicks the preview banner
  const runArenaSequenceForCast = useCallback(
    (ev: CastRevealEvent) => {
      clearPlaybackTimers();
      setActiveFlipEvent(null);
      setPendingPreviewEvent(null);
      setPhenoFlash(null);
      setReactionControlsReady(false);
      setArenaPlaybackActive(true);

      const schedule = (fn: () => void, ms: number) => {
        const id = window.setTimeout(fn, ms);
        playbackTimersRef.current.push(id);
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
        }, 2600);
      };

      const triggerHitReaction = (
        targetIdx: 0 | 1,
        element: CastRevealEvent['element'],
        boosted: boolean,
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
              : element === 'EARTH'
                ? 'stun-knockdown'
                : element === 'AIR'
                  ? 'wind-pushback'
                  : 'hit-stagger';
        setWizardReactions((prev) => {
          const next: [WizardReactionState, WizardReactionState] = [...prev];
          next[targetIdx] = { kind, intensity: boosted ? 'boosted' : 'normal', seq: Date.now() };
          return next;
        });
        schedule(() => {
          setFlashArena(false);
          setHitPlayer(null);
          setWizardReactions((prev) => {
            const next: [WizardReactionState, WizardReactionState] = [...prev];
            next[targetIdx] = { kind: 'idle', intensity: 'normal', seq: Date.now() };
            return next;
          });
        }, 1150);
      };

      // Misfire / Shattered card (no preview banner)
      if (!ev.succeeded || !ev.contender) {
        retroAudio.playError();
        setTransientCaption(
          ev.solid
            ? `${ev.casterName}'s card shattered! (${ev.roll}% vs ${ev.requiredStability}%)`
            : `${ev.casterName}'s glyph fizzled!`,
        );
        if (ev.directDamageToSeat !== null && ev.directDamageAmount > 0) {
          pushFloat(
            ev.directDamageToSeat,
            `-${ev.directDamageAmount}`,
            '#d62828',
            ev.directStunSec > 0 ? `-${ev.directStunSec}s STUN` : undefined,
          );
          triggerHitReaction(ev.directDamageToSeat, ev.directElement, false);
        }
        schedule(() => {
          setTransientCaption(null);
          setArenaPlaybackActive(false);
        }, 1800);
        return;
      }

      const c = ev.contender;
      const targetSeat: 0 | 1 = ev.casterSeat === 0 ? 1 : 0;

      // Wait briefly for the 2-panel Arena pan to land cleanly before starting clash/launch timers
      // so the Arena & Clash scene are 100% visible from Frame 0 (never skipped before render!)
      const startAfterPan = (fn: () => void) => {
        schedule(() => {
          window.requestAnimationFrame(() => fn());
        }, 320);
      };

      if (ev.clash && ev.incomingContender) {
        const clash = ev.clash;
        const incoming = ev.incomingContender;
        const resolvePhase: ArenaClashVisual['phase'] =
          clash.outcome === 'MUTUAL_NULLIFY' ||
          clash.outcome === 'COUNTER_WALL_NULLIFY' ||
          clash.outcome === 'INCOMING_WALL_NULLIFY'
            ? 'resolve-nullify'
            : clash.outcome === 'DUAL_WALL_STANDOFF'
              ? 'resolve-standoff'
              : clash.powerSurgeApplied
                ? 'resolve-surge'
                : 'resolve-breach';

        startAfterPan(() => {
          setCastingPlayer(ev.casterSeat);
          retroAudio.playCast();
          setClashVisual({
            id: `clash-${ev.seq}`,
            incoming,
            counter: c,
            resolution: clash,
            phase: 'incoming-approach',
          });
          schedule(() => {
            retroAudio.playClashLock();
            setClashVisual((prev) => (prev ? { ...prev, phase: 'clash-lock' } : null));
            setCameraShake({ id: Date.now(), intensity: 'heavy' });
          }, 680);
          schedule(() => {
            // Release pre-impact HP freeze RIGHT on clash impact frame!
            setFrozenFighters(null);
            if (resolvePhase === 'resolve-nullify') retroAudio.playClashNullify();
            else if (resolvePhase === 'resolve-surge') retroAudio.playPowerSurge();
            else retroAudio.playImpact();
            setClashVisual((prev) => (prev ? { ...prev, phase: resolvePhase } : null));
            if (ev.directDamageToSeat !== null && ev.directDamageAmount > 0) {
              pushFloat(
                ev.directDamageToSeat,
                `-${ev.directDamageAmount}`,
                ev.directBoosted ? '#ea580c' : '#d62828',
                ev.directBoosted ? 'POWER SURGE +35%' : undefined,
              );
              triggerHitReaction(ev.directDamageToSeat, ev.directElement, ev.directBoosted);
            } else {
              setTransientCaption(clash.headline ?? 'CLASH RESOLVED');
            }
          }, 1450);
          schedule(() => {
            setClashVisual(null);
            setCastingPlayer(null);
            setTransientCaption(null);
            setFrozenFighters(null);
            setArenaPlaybackActive(false);
          }, 2900);
        });
        return;
      }

      if (ev.opensReactionWindow) {
        startAfterPan(() => {
          setCastingPlayer(ev.casterSeat);
          retroAudio.playCast();
          setActionVisual({
            id: `act-${ev.seq}`,
            caster: ev.casterSeat,
            target: targetSeat,
            element: c.element,
            mode: c.mode,
            stage1Form: c.stage1Form,
            stage2Form: c.stage2Form,
            phase: 'launching',
            recoilOffset: 0,
          });
          schedule(() => {
            setActionVisual((prev) => (prev ? { ...prev, phase: 'hover' } : null));
            setCastingPlayer(null);
            setFrozenFighters(null);
            // Reveal Counter / Take Hit controls cleanly now that the Arena & projectile are visible!
            setReactionControlsReady(true);
            // Hand off scene ownership to isReactionWindow so switching to counter-draw is instantaneous
            setArenaPlaybackActive(false);
          }, 650);
        });
        return;
      }

      // Stationary wall deployment
      startAfterPan(() => {
        setCastingPlayer(ev.casterSeat);
        setFrozenFighters(null);
        retroAudio.playWard();
        setActionVisual({
          id: `wall-${ev.seq}`,
          caster: ev.casterSeat,
          target: ev.casterSeat,
          element: c.element,
          mode: 'STATIONARY',
          stage1Form: c.stage1Form,
          stage2Form: c.stage2Form,
          phase: 'stationary-pulse',
          recoilOffset: 0,
        });
        if (ev.backlashSeat !== null && ev.backlashAmount > 0) {
          const target = ev.backlashSeat === 'both' ? ev.casterSeat : ev.backlashSeat;
          pushFloat(target, `-${ev.backlashAmount}`, '#d62828', 'WALL OVERLOAD');
        }
        schedule(() => {
          setActionVisual(null);
          setCastingPlayer(null);
          setArenaPlaybackActive(false);
        }, 1600);
      });
    },
    [clearPlaybackTimers],
  );

  // Step 2: Open synchronized Attack Preview Banner (Caster unlocks after 10s; Opponent is read-only & waits for Caster)
  const openPreviewOrArena = useCallback(
    (ev: CastRevealEvent, unlockAtMs: number) => {
      clearPlaybackTimers();
      setActiveFlipEvent(null);
      setReactionControlsReady(false);

      // Misfire / Shattered card skips preview banner and plays directly in Arena
      if (!ev.succeeded || !ev.contender) {
        setFrozenFighters(null);
        runArenaSequenceForCast(ev);
        return;
      }

      // If server already released this preview (e.g. reconnect / late flip), jump straight into Arena
      if (handledReleaseSeqRef.current >= ev.seq) {
        runArenaSequenceForCast(ev);
        return;
      }

      const c = ev.contender;
      const targetSeat: 0 | 1 = ev.casterSeat === 0 ? 1 : 0;
      const oppFighterName =
        ev.snapshot.match?.fighters[targetSeat]?.name ?? match.fighters[targetSeat].name;

      retroAudio.playFlashWhoosh();
      setPendingPreviewEvent(ev);
      setPreviewUnlockDelaySec(Math.max(0, (unlockAtMs - Date.now()) / 1000));
      setPhenoFlash({
        id: `flash-${ev.seq}`,
        casterName: ev.casterName,
        opponentName: oppFighterName,
        spellName: c.spellName,
        element: c.element,
        mode: c.mode,
        isWall: c.mode === 'STATIONARY',
        wallStrength: c.wallStrength,
        clashPower: c.baseClashPower,
        isCounter: Boolean(ev.clash),
        stage1Form: c.stage1Form,
        stage2Form: c.stage2Form,
        totalDamage: c.hitDamage,
        statusLabel: c.statusPayloads.map((s) => s.label).join(' · ') || 'Direct Impact',
        penetration: c.penetration,
        durationSec: c.durationSec,
        roll: ev.roll,
        requiredStability: ev.requiredStability,
      });
    },
    [clearPlaybackTimers, match.fighters, runArenaSequenceForCast],
  );

  // Only the CASTER can dismiss the preview (after the 10s mandatory wait) -> tells server to unleash for BOTH players!
  const handleCasterDismissPreview = useCallback(() => {
    const ev = pendingPreviewEvent;
    if (!ev || ev.casterSeat !== mySeat) return;
    socket.send({
      type: 'match:release-preview',
      seq: ev.seq,
    });
  }, [pendingPreviewEvent, mySeat, socket]);

  const activeFlipEventRef = useRef<CastRevealEvent | null>(null);
  activeFlipEventRef.current = activeFlipEvent;
  const previewUnlockAtRef = useRef<number>(0);
  previewUnlockAtRef.current = previewUnlockAtMs;

  const handleCardFlipComplete = useCallback(() => {
    const current = activeFlipEventRef.current;
    setActiveFlipEvent(null);
    if (current) {
      openPreviewOrArena(current, previewUnlockAtRef.current);
    }
  }, [openPreviewOrArena]);

  // React to server CastRevealEvent
  useEffect(() => {
    if (!latestCastReveal || latestCastReveal.seq <= handledCastSeqRef.current) return;
    handledCastSeqRef.current = latestCastReveal.seq;
    setCastSubmitting(false);

    // Freeze pre-impact fighter HP during clash reveal so HP bars drop right when spells collide!
    if (latestCastReveal.clash) {
      setFrozenFighters([
        { ...liveArenaFightersRef.current[0] },
        { ...liveArenaFightersRef.current[1] },
      ]);
    }

    const unlockAt = Date.now() + (latestCastReveal.previewLockMs ?? 10_000);
    setPreviewUnlockAtMs(unlockAt);
    previewUnlockAtRef.current = unlockAt;

    // If OPPONENT cast, flip their Card Back 3D first so we see their exact drawn strokes!
    if (latestCastReveal.casterSeat !== mySeat) {
      retroAudio.playCardShuffle();
      setActiveFlipEvent(latestCastReveal);
      return;
    }

    // If WE cast, open the synchronized Attack Preview Banner immediately (with 10s wait before swipe!)
    openPreviewOrArena(latestCastReveal, unlockAt);
  }, [latestCastReveal, mySeat, openPreviewOrArena]);

  // React to synchronized server `match:preview-released` -> BOTH players enter the pre-mounted Arena together!
  useEffect(() => {
    if (!releasedPreviewSeq || releasedPreviewSeq <= handledReleaseSeqRef.current) return;
    handledReleaseSeqRef.current = releasedPreviewSeq;

    const ev =
      (pendingPreviewEvent && pendingPreviewEvent.seq === releasedPreviewSeq
        ? pendingPreviewEvent
        : null) ??
      (activeFlipEvent && activeFlipEvent.seq === releasedPreviewSeq ? activeFlipEvent : null);

    if (ev) {
      runArenaSequenceForCast(ev);
    }
  }, [releasedPreviewSeq, pendingPreviewEvent, activeFlipEvent, runArenaSequenceForCast]);

  // React to server DirectHitEvent (Take Hit / Reaction Window expired)
  useEffect(() => {
    if (!latestDirectHit || latestDirectHit.seq <= handledHitSeqRef.current) return;
    handledHitSeqRef.current = latestDirectHit.seq;
    clearPlaybackTimers();
    setActiveFlipEvent(null);
    setPendingPreviewEvent(null);
    setPhenoFlash(null);
    setReactionControlsReady(false);
    setFrozenFighters(null);
    setArenaPlaybackActive(true);
    const ev = latestDirectHit;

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
    } else if (ev.damage > 0) {
      retroAudio.playImpact();
      const nowId = Date.now();
      const floatId = `hit-ft-${ev.seq}-${nowId}`;
      const label = ev.stunSec > 0 ? `-${ev.damage} (-${ev.stunSec}s STUN)` : `-${ev.damage}`;
      setFloatingTexts((prev) => [
        ...prev,
        {
          id: floatId,
          target: ev.defenderSeat,
          text: label,
          color: '#d62828',
        },
      ]);
      setHitPlayer(ev.defenderSeat);
      setHitSeq((n) => n + 1);
      setFlashArena(true);
      setCameraShake({ id: nowId, intensity: 'normal' });
      const kind: WizardReactionState['kind'] =
        ev.contender.element === 'FIRE'
          ? 'burn-flail'
          : ev.contender.element === 'WATER'
            ? 'soaked-shiver'
            : ev.contender.element === 'EARTH'
              ? 'stun-knockdown'
              : 'wind-pushback';
      setWizardReactions((prev) => {
        const next: [WizardReactionState, WizardReactionState] = [...prev];
        next[ev.defenderSeat] = { kind, intensity: 'normal', seq: nowId };
        return next;
      });
      const t1 = window.setTimeout(() => {
        setFlashArena(false);
        setHitPlayer(null);
        setFloatingTexts((prev) => prev.filter((f) => f.id !== floatId));
        setWizardReactions((prev) => {
          const next: [WizardReactionState, WizardReactionState] = [...prev];
          next[ev.defenderSeat] = { kind: 'idle', intensity: 'normal', seq: Date.now() };
          return next;
        });
      }, 1400);
      playbackTimersRef.current.push(t1);
    }

    const t2 = window.setTimeout(() => {
      setActionVisual(null);
      setTransientCaption(null);
      setArenaPlaybackActive(false);
    }, 1750);
    playbackTimersRef.current.push(t2);
  }, [latestDirectHit, clearPlaybackTimers]);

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
    retroAudio.playCardSlam();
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

  const highlightedSlots = useMemo<SlotKey[]>(() => {
    if (!activeIssueId) return [];
    const found = glyph.issues.find((i) => i.id === activeIssueId);
    return found ? found.slots : [];
  }, [glyph.issues, activeIssueId]);

  const arenaFighters: [ArenaFighterState, ArenaFighterState] = useMemo(
    () => [toArenaFighter(match.fighters[0]), toArenaFighter(match.fighters[1])],
    [match.fighters],
  );
  // Keep latest live fighters in ref (when not mid-clash freeze) so upcoming clash captures pre-impact HP
  if (!frozenFighters) {
    liveArenaFightersRef.current = arenaFighters;
  }
  const displayedFighters = frozenFighters ?? arenaFighters;

  const isReactionWindow = match.phase === 'reaction-window' && Boolean(match.pendingIncoming);
  const amIReacting = isReactionWindow && match.reactingSeat === mySeat;
  const isPreviewHolding = Boolean(pendingPreviewEvent && phenoFlash);
  const amIPreviewCaster = Boolean(pendingPreviewEvent && pendingPreviewEvent.casterSeat === mySeat);

  // If a player reconnects straight into reaction-window (no active flip/preview), open controls right away
  useEffect(() => {
    if (
      isReactionWindow &&
      !activeFlipEvent &&
      !isPreviewHolding &&
      !arenaPlaybackActive &&
      !reactionControlsReady
    ) {
      setReactionControlsReady(true);
    }
  }, [isReactionWindow, activeFlipEvent, isPreviewHolding, arenaPlaybackActive, reactionControlsReady]);

  const defenceState: ArenaDefenceState = useMemo(() => {
    const inc = match.pendingIncoming?.contender;
    const secLeft = Math.max(0, Math.ceil(match.timerRemainingMs / 1000));
    return {
      open: Boolean(amIReacting && inc && !activeFlipEvent && !isPreviewHolding && reactionControlsReady),
      defenderName: match.fighters[mySeat].name,
      secondsLeft: secLeft,
      totalSeconds: snapshot.settings.reactionWindowSec,
      counterDrawSec: snapshot.settings.counterTimeSec,
      incomingSpellName: inc?.spellName ?? '',
      incomingElement: inc?.element ?? 'FIRE',
      incomingMode: inc?.mode ?? 'PROJECTILE',
      incomingForm: inc?.stage1Form ?? 'dash',
      incomingClashPower: inc?.baseClashPower ?? 0,
    };
  }, [
    amIReacting,
    match,
    mySeat,
    snapshot.settings,
    activeFlipEvent,
    isPreviewHolding,
    reactionControlsReady,
  ]);

  // Do not show Victory banner until any final 3D flip, preview, or clash animation finishes!
  const winnerFighter =
    match.phase === 'victory' &&
    match.winnerSeat !== null &&
    !activeFlipEvent &&
    !isPreviewHolding &&
    !arenaPlaybackActive
      ? arenaFighters[match.winnerSeat]
      : null;

  // Decide which scene is currently on screen:
  // 1) Keep ArenaScene UNMOUNTED while 3D card flip or untimed Attack Preview is open (zero PixiJS mount freeze!)
  // 2) Victory, active Arena Playback, or Reaction Window (after preview dismissed) -> ArenaScene
  // 3) Opponent drawing OR opponent card 3D-flipping on cast -> OpponentCardBackScene
  // 4) Local player drawing -> Drafting Table
  const showArenaScene =
    !activeFlipEvent &&
    !isPreviewHolding &&
    (match.phase === 'victory' ||
      arenaPlaybackActive ||
      (isReactionWindow && reactionControlsReady));
  const showOpponentCardScene =
    Boolean(activeFlipEvent) || (!showArenaScene && !isPreviewHolding && isOpponentDraw);

  // Signal server `match:phase-ready` ONLY AFTER the active player's interactive UI is painted on screen!
  // This guarantees Reaction Window, Counter Draw, and Draw timers NEVER tick before the screen loads.
  useEffect(() => {
    if (snapshot.status !== 'in-match') return;

    const readyForReaction =
      match.phase === 'reaction-window' &&
      match.reactingSeat === mySeat &&
      showArenaScene &&
      defenceState.open &&
      !activeFlipEvent &&
      !isPreviewHolding;

    const readyForDrawing =
      (match.phase === 'draw' || match.phase === 'counter-draw') &&
      match.drawingSeat === mySeat &&
      !showArenaScene &&
      !showOpponentCardScene &&
      !activeFlipEvent &&
      !isPreviewHolding;

    if (!readyForReaction && !readyForDrawing) return;

    const key = `${match.phase}:${match.eventSeq}:${match.turnNumber}`;
    if (lastReadySentKeyRef.current === key) return;

    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        lastReadySentKeyRef.current = key;
        socket.send({
          type: 'match:phase-ready',
          phase: match.phase,
          seq: match.eventSeq,
        });
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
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
    activeFlipEvent,
    isPreviewHolding,
    socket,
  ]);

  const secLeft = Math.max(0, Math.ceil(match.timerRemainingMs / 1000));
  const timerPct =
    match.timerTotalMs > 0
      ? Math.max(0, Math.min(100, (match.timerRemainingMs / match.timerTotalMs) * 100))
      : 0;
  const isCounterDraft = match.phase === 'counter-draw';

  const requestLeave = () => {
    if (match.phase === 'victory') {
      onLeaveMatch();
    } else {
      setConfirmLeaveOpen(true);
    }
  };

  return (
    <div className="h-[100dvh] w-screen overflow-hidden bg-white text-[#111] flex flex-col">
      {/* Reconnecting Banner */}
      {connectionState === 'reconnecting' && (
        <div className="bg-[#fef3c7] border-b-2 border-[#111] px-4 py-1.5 text-center font-px text-[8.5px] text-[#92400e] flex items-center justify-center gap-2 shrink-0">
          <Wifi className="w-3.5 h-3.5 animate-pulse" />
          <span>CONNECTION LOST — RECONNECTING TO ROOM {snapshot.code}…</span>
        </div>
      )}

      {/* Server Notice Toast */}
      {noticeMessage && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 border-[3px] border-[#111] bg-[#eff6ff] text-[#1e3a8a] px-3.5 py-2 pixel-shadow-sm flex items-center gap-3 max-w-[92vw]">
          <span className="text-[17px]">{noticeMessage}</span>
          <button
            type="button"
            onClick={onClearNotice}
            className="font-px text-[8px] px-1.5 py-0.5 border border-[#111] bg-white text-[#111] cursor-pointer"
          >
            X
          </button>
        </div>
      )}

      <PhenoFlashOverlay
        data={phenoFlash}
        maxDurationSec={0}
        canDismiss={amIPreviewCaster}
        unlockDelaySec={previewUnlockDelaySec}
        waitingForCasterName={pendingPreviewEvent?.casterName}
        onDismiss={handleCasterDismissPreview}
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

      <ConfirmLeaveModal
        open={confirmLeaveOpen}
        title="FORFEIT ONLINE DUEL?"
        description="Leaving an active online duel awards an immediate forfeit victory to your opponent."
        confirmLabel="Forfeit & Leave"
        onConfirm={() => {
          setConfirmLeaveOpen(false);
          onLeaveMatch();
        }}
        onCancel={() => setConfirmLeaveOpen(false)}
      />

      {/* ══════════════ PERSISTENT 2-PANEL TRACK (PRE-MOUNTED ARENA = ZERO FREEZE / ZERO SKIPPED CLASH) ══════════════ */}
      <div className="flex-1 min-h-0 w-full relative overflow-hidden">
        <div
          className={`scene-pan flex w-[200vw] h-full ${
            showArenaScene ? '-translate-x-[100vw]' : 'translate-x-0'
          }`}
        >
          {/* PANEL 1 (LEFT): DRAFTING TABLE OR OPPONENT CARD-BACK SCENE */}
          <section
            className={`flex-none w-screen h-full min-h-0 flex flex-col overflow-y-auto overscroll-contain transition-colors duration-200 ${
              (match.drawingSeat ?? match.activePlayer) === 0 ? 'bg-[#fff8f8]' : 'bg-[#f4f8ff]'
            }`}
          >
          <div
            aria-hidden="true"
            className="w-full h-1.5 shrink-0"
            style={{
              backgroundColor:
                (match.drawingSeat ?? match.activePlayer) === 0 ? '#d62828' : '#1d4ed8',
            }}
          />

          {/* Online Match Header */}
          <header className="w-full border-b-[3px] border-[#111] bg-white px-2.5 sm:px-4 py-2 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={requestLeave}
                className="font-px text-[7.5px] px-2 py-1.5 border-2 border-[#111] bg-white hover:bg-[#fef2f2] text-[#d62828] inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Leave</span>
              </button>
              <span className="font-px text-[8px] px-1.5 py-1 border-2 border-[#111] bg-[#111] text-white shrink-0">
                ROOM {snapshot.code}
              </span>
              <span className="text-[17px] text-[#333] tabular-nums truncate">
                <strong className="text-[#d62828]">{match.fighters[0].name}</strong>{' '}
                {match.fighters[0].hp} HP ·{' '}
                <strong className="text-[#1d4ed8]">{match.fighters[1].name}</strong>{' '}
                {match.fighters[1].hp} HP
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onOpenConcordance}
                title="Sigil Concordance"
                className="font-px text-[7.5px] px-2 py-1.5 border-2 border-[#111] bg-white hover:bg-[#f4f4f5] inline-flex items-center gap-1 cursor-pointer"
              >
                <ConcordanceBookIcon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Book</span>
              </button>
              <button
                type="button"
                onClick={onToggleMute}
                className="font-px text-[7.5px] px-2 py-1.5 border-2 border-[#111] bg-white hover:bg-[#f4f4f5] cursor-pointer"
              >
                {muted ? 'SFX Off' : 'SFX On'}
              </button>
              <button
                type="button"
                onClick={onToggleFullscreen}
                className="font-px text-[7.5px] px-2 py-1.5 border-2 border-[#111] bg-white hover:bg-[#f4f4f5] inline-flex items-center gap-1 cursor-pointer"
              >
                <FullscreenPixelIcon isFullscreen={isFullscreen} className="w-3.5 h-3.5" />
              </button>
            </div>
          </header>

          {showOpponentCardScene ? (
            <main className="flex-1 flex items-center justify-center p-3 sm:p-5">
              <OpponentCardBackScene
                opponentSeat={oppSeat}
                opponentName={oppName}
                isCounterDraft={isCounterDraft}
                timerRemainingMs={match.timerRemainingMs}
                timerTotalMs={match.timerTotalMs}
                draft={match.opponentDraft}
                fighters={match.fighters}
                revealEvent={activeFlipEvent}
                onRevealComplete={handleCardFlipComplete}
              />
            </main>
          ) : (
            <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 py-3 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-6 flex flex-col items-center gap-3">
                {/* Counter Mode Intel */}
                {isCounterDraft && match.pendingIncoming && (
                  <div className="w-full max-w-[360px] border-[3px] border-[#d62828] bg-[#fef2f2] px-3 py-2 pixel-shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-px text-[8.5px] text-[#d62828]">COUNTER MODE</span>
                      <span className="font-px text-[8px] text-[#111] tabular-nums">
                        PWR {match.pendingIncoming.contender.baseClashPower}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[17px] text-[#111] font-bold">
                      <ElementPixelIcon
                        element={match.pendingIncoming.contender.element}
                        className="w-4 h-4 shrink-0"
                      />
                      <span className="truncate">{match.pendingIncoming.contender.spellName}</span>
                    </div>
                    <div className="text-[15px] text-[#444]">
                      {ELEMENT_VISUALS[match.pendingIncoming.contender.element].name} ·{' '}
                      {FORM_SPECS[match.pendingIncoming.contender.stage1Form].displayLabel}
                    </div>
                  </div>
                )}

                {/* Authoritative Cast Timer */}
                <div className="w-full max-w-[360px] border-[3px] border-[#111] bg-white px-3 py-2 pixel-shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-px text-[8.5px] ${
                        mySeat === 0 ? 'text-[#d62828]' : 'text-[#1d4ed8]'
                      }`}
                    >
                      {isCounterDraft ? 'COUNTER TIMER' : 'YOUR TURN TO DRAW'}
                    </span>
                    <span
                      className={`font-px text-[12px] tabular-nums ${
                        match.timerPaused
                          ? 'text-[#15803d]'
                          : secLeft <= 6
                            ? 'text-[#d62828]'
                            : 'text-[#111]'
                      }`}
                    >
                      {match.timerPaused ? `${secLeft}s · READY` : `${secLeft}s`}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2.5 w-full border-2 border-[#111] bg-[#f4f4f5] overflow-hidden">
                    <div
                      className="h-full transition-[width] duration-100"
                      style={{
                        width: `${timerPct}%`,
                        backgroundColor:
                          secLeft <= 6 ? '#d62828' : mySeat === 0 ? '#d62828' : '#1d4ed8',
                      }}
                    />
                  </div>
                </div>

                {/* Spell Card with Compact Single-Row Overlaid Toolbar inside Drawing Pad */}
                <SpellCard
                  activePlayer={mySeat}
                  strokes={strokes}
                  reading={reading}
                  glyph={glyph}
                  movementMode={movementMode}
                  modeSwapSeq={modeSwapSeq}
                  wallStreak={match.fighters[mySeat].wallStreak}
                  drawTool={drawTool}
                  showGuides={showGuides}
                  highlightedSlots={highlightedSlots}
                  disabled={!isMyDraw || castSubmitting}
                  shaking={false}
                  slamming={castSubmitting}
                  breaking={false}
                  breakReason={null}
                  onStrokesChange={(next) => dispatchHistory({ type: 'COMMIT', next })}
                  onToggleMode={handleToggleMode}
                  onPadInteract={() => setActiveIssueId(null)}
                  canvasRef={padCanvasRef}
                  toolbarOverlay={
                    <FloatingDrawToolbar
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
                      onToggleErase={() => {
                        retroAudio.playToggle();
                        setDrawTool((t) => (t === 'erase' ? 'draw' : 'erase'));
                      }}
                      onClear={() => {
                        dispatchHistory({ type: 'COMMIT', next: [] });
                        setActiveIssueId(null);
                      }}
                      onToggleGuides={() => setShowGuides((v) => !v)}
                    />
                  }
                />

                {/* Play Card CTA */}
                <button
                  type="button"
                  disabled={!isMyDraw || castSubmitting}
                  onClick={handleSubmitCast}
                  className={`pixel-btn w-full max-w-[360px] min-h-[52px] text-[10.5px] px-4 cursor-pointer disabled:opacity-50 ${
                    glyph.solid
                      ? mySeat === 0
                        ? 'bg-[#d62828] hover:bg-[#b91c1c] text-white'
                        : 'bg-[#1d4ed8] hover:bg-[#1e40af] text-white'
                      : 'bg-[#f4f4f5] text-[#555]'
                  }`}
                >
                  {castSubmitting
                    ? 'VERIFYING & CASTING…'
                    : glyph.solid
                      ? isCounterDraft
                        ? `Unleash Counter (${glyph.stability.totalPercent}% Stable)`
                        : `Play Card (${glyph.stability.totalPercent}% Stable)`
                      : 'Fix Blocking Issues to Play'}
                </button>
              </div>

              <div className="lg:col-span-6 flex flex-col gap-4 pb-6">
                <StabilityPreviewPanel glyph={glyph} castTimeSec={snapshot.settings.castTimeSec} />
                <DiagnosticsTabs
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
                />
                {/* Note: QuickStampBar is intentionally disabled in Online Duels (anti-cheat) */}
              </div>
            </main>
          )}
          </section>

          {/* PANEL 2 (RIGHT): PRE-MOUNTED PERSISTENT ARENA SCENE (REACTION / CLASH / VICTORY) */}
          <div className="flex-none w-screen h-full relative">
            <ArenaScene
              active={showArenaScene}
              fighters={displayedFighters}
              activePlayer={match.activePlayer}
              castingPlayer={castingPlayer}
              hitPlayer={hitPlayer}
              hitSeq={hitSeq}
              wizardReactions={wizardReactions}
              flashArena={flashArena}
              cameraShake={cameraShake}
              sceneCut={null}
              transientCaption={
                transientCaption ??
                (isReactionWindow && !amIReacting
                  ? match.timerPaused
                    ? `Waiting for ${oppName} to react…`
                    : `Waiting for ${oppName} to react (${secLeft}s)…`
                  : null)
              }
              actionVisual={actionVisual}
              clashVisual={clashVisual}
              hideCharacters={false}
              floatingTexts={floatingTexts}
              defenceState={defenceState}
              nextTurnPrompt={{ open: false, nextPlayerId: 0, nextPlayerName: '' }}
              winner={winnerFighter}
              isFullscreen={isFullscreen}
              onToggleFullscreen={onToggleFullscreen}
              onCounterCast={() => {
                clearPlaybackTimers();
                setArenaPlaybackActive(false);
                setReactionControlsReady(false);
                setActionVisual(null);
                socket.send({ type: 'match:reaction-choice', choice: 'counter' });
              }}
              onTakeHit={() => {
                setReactionControlsReady(false);
                socket.send({ type: 'match:reaction-choice', choice: 'take-hit' });
              }}
              onProceedNextTurn={() => {}}
              onRestart={() => socket.send({ type: 'match:rematch' })}
              onGoHome={requestLeave}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
