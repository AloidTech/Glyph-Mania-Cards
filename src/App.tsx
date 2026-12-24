import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ARENA_LAUNCH_MS, ARENA_RESUME_MS } from './engine/arenaRunway';
import {
  ArenaScene,
  type ArenaActionVisual,
  type ArenaClashVisual,
  type ArenaDefenceState,
  type ArenaFighterState,
  type FloatingTextEvent,
} from './components/ArenaScene';
import { ConfirmLeaveModal } from './components/ConfirmLeaveModal';
import { DiagnosticsTabs } from './components/DiagnosticsTabs';
import { ErrorToastPopup } from './components/ErrorToastPopup';
import { FloatingDrawToolbar } from './components/FloatingDrawToolbar';
import { HomeScreen } from './components/HomeScreen';
import { CardPlayScene } from './components/CardPlayScene';
import { MatchIntroOverlay } from './components/MatchIntroOverlay';
import {
  DEFAULT_MATCH_SETTINGS,
  MatchSetupModal,
  type MatchSettings,
} from './components/MatchSetupModal';
import { OnlineDuelView } from './components/OnlineDuelView';
import { OnlineHubScreen } from './components/OnlineHubScreen';
import type { PhenoFlashData } from './components/PhenoFlashOverlay';
import {
  ConcordanceBookIcon,
  DurationPixelIcon,
  ElementPixelIcon,
  FullscreenPixelIcon,
  HomePixelIcon,
} from './components/PixelIcons';
import { ExpandableText } from './components/ExpandableText';
import { QuickStampBar } from './components/QuickStampBar';
import {
  type ConcordanceTab,
  SigilConcordanceDrawer,
} from './components/SigilConcordanceDrawer';
import { type DrawTool, SpellCard } from './components/SpellCard';
import {
  StabilityDeductionOverlay,
  type StabilityDeductionChoice,
  type StabilityDeductionOverlayData,
} from './components/StabilityDeductionOverlay';
import { StabilityPreviewPanel } from './components/StabilityPreviewPanel';
import {
  type GuidedClashStage,
  TutorialOverlay,
  type TutorialSubStage,
} from './components/TutorialOverlay';
import { WaitingLobbyScreen } from './components/WaitingLobbyScreen';
import {
  STABILITY_EXPLAIN_BEAT_INDEX,
  TUTORIAL_BEATS,
  type GuidedClashOutcome,
  type TutorialShowMeAction,
} from './engine/tutorialScript';
import { retroAudio } from './engine/audio';
import {
  buildClashContender,
  evaluateWallStreakPolicy,
  resolvePhenomenonClash,
} from './engine/clashEngine';
import type {
  CastRevealEvent,
  DirectHitEvent,
  LobbySettings,
  RoomSnapshot,
  ServerWsMessage,
} from './engine/multiplayerTypes';
import {
  fetchOrCreatePlayerProfile,
  loadLocalNickname,
  type PlayerProfile,
  recordOnlineMatchResult,
  saveLocalNickname,
  signInWithGoogle,
  signOutPlayer,
  subscribeAuthState,
  updatePlayerNickname,
} from './services/firebase';
import {
  clearSavedSession,
  type ConnectionState,
  createOnlineRoom,
  getSavedReconnectRoomCode,
  joinOnlineRoom,
  leaveOnlineSessionHttp,
  MultiplayerSocketClient,
  resumeOnlineSession,
} from './services/multiplayerClient';
import { buildStampStrokes, GlyphRecognizer } from './engine/glyphRecognizer';
import {
  resolveGlyph,
  salvageGlyphOnTimeout,
  shouldPopupErrorLive,
} from './engine/glyphResolver';
import {
  type AssemblyResult,
  attemptCast,
  createSideViewBasis,
  GAME_TICK_CONFIG,
} from './engine/phenomenonEngine';
import {
  CARDINAL_SLOTS,
  computeElementStunPenaltySec,
  ELEMENT_VISUALS,
  FORM_SPECS,
  formatSecondsShort,
  getTimeBracketStunMultiplier,
  ingestReading,
  SIGIL_TABLE,
  SLOT_GUIDE_BOX,
} from './engine/sigilRegistry';
import type {
  ClashContender,
  CombatEntity,
  ElementId,
  FormKey,
  GlyphIssue,
  IngestedReading,
  MovementMode,
  ResolvedGlyph,
  SlotKey,
  StatusEffectPayload,
  Stroke,
  WizardReactionKind,
  WizardReactionState,
} from './engine/types';

type TurnPhase =
  | 'drawing'
  | 'playing'
  | 'casting'
  | 'defending'
  | 'resolving'
  | 'awaiting-next'
  | 'gameover';

interface CounterContext {
  attackerIdx: 0 | 1;
  defenderIdx: 0 | 1;
  incomingContender: ClashContender;
  incomingAssembly: AssemblyResult;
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
  | { type: 'REPLACE_NO_HISTORY'; next: Stroke[] }
  | { type: 'RESET' };

const INITIAL_STROKE_HISTORY: StrokeHistoryState = {
  past: [],
  present: [],
  future: [],
};

/**
 * Pure atomic stroke history reducer:
 * Guarantees single-press Undo/Redo with zero StrictMode double-push duplication
 * and zero dependency on whether Draw or Erase tool is currently selected.
 */
function strokeHistoryReducer(
  state: StrokeHistoryState,
  action: StrokeHistoryAction,
): StrokeHistoryState {
  switch (action.type) {
    case 'COMMIT': {
      if (action.next === state.present) return state;
      if (action.next.length === 0 && state.present.length === 0) return state;
      return {
        past: [...state.past.slice(-49), state.present],
        present: action.next,
        future: [],
      };
    }
    case 'UNDO': {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      return {
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future.slice(0, 49)],
      };
    }
    case 'REDO': {
      if (state.future.length === 0) return state;
      const next = state.future[0];
      return {
        past: [...state.past.slice(-49), state.present],
        present: next,
        future: state.future.slice(1),
      };
    }
    case 'REPLACE_NO_HISTORY':
      return {
        ...state,
        present: action.next,
      };
    case 'RESET':
      return INITIAL_STROKE_HISTORY;
    default:
      return state;
  }
}

const MIN_TURN_TIME_SEC = 3;

const createInitialFighters = (
  settings: MatchSettings,
): [ArenaFighterState, ArenaFighterState] => [
  {
    id: 0,
    name: settings.p1Name,
    hp: settings.startingHp,
    maxHp: settings.startingHp,
    wardShield: 0,
    activeWall: null,
    wallStreak: 0,
    statuses: [],
    pendingStunSec: 0,
  },
  {
    id: 1,
    name: settings.p2Name,
    hp: settings.startingHp,
    maxHp: settings.startingHp,
    wardShield: 0,
    activeWall: null,
    wallStreak: 0,
    statuses: [],
    pendingStunSec: 0,
  },
];

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(resolve, reduced ? Math.min(ms, 40) : ms);
  });

function removeStrokesInSlot(strokes: Stroke[], slot: SlotKey): Stroke[] {
  const b = SLOT_GUIDE_BOX[slot];
  const pad = 0.03;
  return strokes.filter((s) => {
    if (s.points.length === 0) return false;
    let sx = 0;
    let sy = 0;
    for (const p of s.points) {
      sx += p.x;
      sy += p.y;
    }
    const cx = sx / s.points.length;
    const cy = sy / s.points.length;
    const inside =
      cx >= b.x - pad && cx <= b.x + b.w + pad && cy >= b.y - pad && cy <= b.y + b.h + pad;
    return !inside;
  });
}

export default function App() {
  const recognizerRef = useRef<GlyphRecognizer | null>(null);
  if (!recognizerRef.current) {
    recognizerRef.current = new GlyphRecognizer();
  }

  const padCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const readSeqRef = useRef(0);
  const lastRecognizedStrokesRef = useRef<Stroke[] | null>(null);
  const defenceResolveRef = useRef<((choice: 'counter' | 'yield' | 'expired') => void) | null>(
    null,
  );

  const [recognizerMode, setRecognizerMode] = useState<'loading' | 'tfjs' | 'geometric-fallback'>(
    'loading',
  );
  const [recognizerNote, setRecognizerNote] = useState('Initializing recognizer…');
  const [pendingNextPlayer, setPendingNextPlayer] = useState<0 | 1 | null>(null);
  const [strokeHistory, dispatchStrokeHistory] = useReducer(
    strokeHistoryReducer,
    INITIAL_STROKE_HISTORY,
  );
  const strokes = strokeHistory.present;
  const historyPast = strokeHistory.past;
  const historyFuture = strokeHistory.future;
  const strokesRef = useRef<Stroke[]>(strokes);
  strokesRef.current = strokes;
  const [drawTool, setDrawTool] = useState<DrawTool>('draw');
  const [reading, setReading] = useState<IngestedReading | null>(null);
  const [movementMode, setMovementMode] = useState<MovementMode>('PROJECTILE');
  const [modeSwapSeq, setModeSwapSeq] = useState(0);
  const consecutiveWallCastsRef = useRef(0);
  const [showGuides, setShowGuides] = useState(true);
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [activePlayer, setActivePlayer] = useState<0 | 1>(0);
  const [phase, setPhase] = useState<TurnPhase>('drawing');
  const [phaseLine, setPhaseLine] = useState('Draw your spell on the card');
  const [atArena, setAtArena] = useState(false);
  const [counterContext, setCounterContext] = useState<CounterContext | null>(null);
  const counterContextRef = useRef<CounterContext | null>(null);
  counterContextRef.current = counterContext;

  const [activeIssueId, setActiveIssueId] = useState<string | null>(null);
  const [focusUserTabSeq, setFocusUserTabSeq] = useState(0);
  const [errorToast, setErrorToast] = useState<{
    issue: GlyphIssue;
    totalCount: number;
    triggerKey: number;
  } | null>(null);
  const lastToastSigRef = useRef('');
  const diagnosticsRef = useRef<HTMLDivElement | null>(null);
  const draftingScrollRef = useRef<HTMLElement | null>(null);
  const drawPadWrapperRef = useRef<HTMLDivElement | null>(null);
  const playCardBtnRef = useRef<HTMLButtonElement | null>(null);
  const [cardShaking, setCardShaking] = useState(false);
  const [cardSlamming, setCardSlamming] = useState(false);
  const [cardBreaking, setCardBreaking] = useState(false);
  const [breakReason, setBreakReason] = useState<string | null>(null);
  const [rippleActive, setRippleActive] = useState(false);
  const [phenoFlash, setPhenoFlash] = useState<PhenoFlashData | null>(null);
  const phenoFlashResolveRef = useRef<(() => void) | null>(null);
  const [deductionOverlay, setDeductionOverlay] = useState<StabilityDeductionOverlayData | null>(
    null,
  );
  const deductionResolveRef = useRef<((choice: StabilityDeductionChoice) => void) | null>(null);

  const waitForPhenoFlashDismiss = useCallback((data: PhenoFlashData) => {
    if (phenoFlashResolveRef.current) {
      const prev = phenoFlashResolveRef.current;
      phenoFlashResolveRef.current = null;
      prev();
    }
    setPhenoFlash(data);
    return new Promise<void>((resolve) => {
      phenoFlashResolveRef.current = () => {
        phenoFlashResolveRef.current = null;
        setPhenoFlash(null);
        resolve();
      };
    });
  }, []);

  const handleDismissPhenoFlash = useCallback(() => {
    const fn = phenoFlashResolveRef.current;
    if (fn) {
      fn();
    } else {
      setPhenoFlash(null);
    }
  }, []);

  const waitForDeductionChoice = useCallback((data: StabilityDeductionOverlayData) => {
    if (deductionResolveRef.current) {
      const prev = deductionResolveRef.current;
      deductionResolveRef.current = null;
      prev('pass');
    }
    setDeductionOverlay(data);
    return new Promise<StabilityDeductionChoice>((resolve) => {
      deductionResolveRef.current = (choice) => {
        deductionResolveRef.current = null;
        setDeductionOverlay(null);
        resolve(choice);
      };
    });
  }, []);

  const handleResolveDeduction = useCallback((choice: StabilityDeductionChoice) => {
    const fn = deductionResolveRef.current;
    if (fn) {
      fn(choice);
    } else {
      setDeductionOverlay(null);
    }
  }, []);

  // Match configuration & per-turn cast timer state
  const [matchSettings, setMatchSettings] = useState<MatchSettings>(DEFAULT_MATCH_SETTINGS);
  const matchSettingsRef = useRef<MatchSettings>(DEFAULT_MATCH_SETTINGS);
  matchSettingsRef.current = matchSettings;

  const [screen, setScreen] = useState<
    'home' | 'match' | 'online-hub' | 'online-lobby' | 'online-match'
  >('home');
  const [localConfirmAction, setLocalConfirmAction] = useState<'home' | 'reset' | null>(null);

  // Player identity (Guest Nickname + optional Google Sign-In & Firestore stats)
  const [nickname, setNickname] = useState<string>(() => loadLocalNickname());
  const [signedInUser, setSignedInUser] = useState<{ uid: string; email: string | null } | null>(
    null,
  );
  const [playerProfile, setPlayerProfile] = useState<PlayerProfile | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // Online Multiplayer Lobby & Active Room state
  const mpSocketRef = useRef<MultiplayerSocketClient | null>(null);
  if (!mpSocketRef.current) {
    mpSocketRef.current = new MultiplayerSocketClient();
  }
  const [roomSnapshot, setRoomSnapshot] = useState<RoomSnapshot | null>(null);
  const [savedReconnectRoomCode, setSavedReconnectRoomCode] = useState<string | null>(() =>
    getSavedReconnectRoomCode(),
  );
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [onlineBusy, setOnlineBusy] = useState<string | null>(null);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [onlineNotice, setOnlineNotice] = useState<string | null>(null);
  const [latestCastReveal, setLatestCastReveal] = useState<CastRevealEvent | null>(null);
  const [latestPreviewRelease, setLatestPreviewRelease] = useState<{
    seq: number;
    event?: CastRevealEvent;
  } | null>(null);
  const [castRejectedSeq, setCastRejectedSeq] = useState(0);
  const [latestDirectHit, setLatestDirectHit] = useState<DirectHitEvent | null>(null);
  const [initialJoinCode, setInitialJoinCode] = useState<string>('');
  const recordedMatchKeyRef = useRef<string>('');

  const [matchStarted, setMatchStarted] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [introOpen, setIntroOpen] = useState(false);
  const [tutorialActive, setTutorialActive] = useState(false);
  const tutorialActiveRef = useRef(false);
  tutorialActiveRef.current = tutorialActive;
  const [tutorialBeatIndex, setTutorialBeatIndex] = useState(0);
  const [tutorialSubStage, setTutorialSubStage] = useState<TutorialSubStage>('intro');
  const [tutorialSlideIndex, setTutorialSlideIndex] = useState(0);
  const [tutorialClashStage, setTutorialClashStage] = useState<GuidedClashStage>('idle');
  const [tutorialClashOutcome, setTutorialClashOutcome] = useState<GuidedClashOutcome | null>(null);
  const tutorialClashOutcomeRef = useRef<GuidedClashOutcome | null>(null);
  const tutorialVisitedConcordanceRef = useRef(false);
  const tutorialVisitedClashTabRef = useRef(false);
  const tutorialAutoTimerRef = useRef<number | null>(null);
  const [tutorialStampsFocus, setTutorialStampsFocus] = useState(false);
  const [tutorialReadyToPlay, setTutorialReadyToPlay] = useState(false);
  const [tutorialPracticeCasting, setTutorialPracticeCasting] = useState(false);
  const tutorialPracticeCastingRef = useRef(false);
  tutorialPracticeCastingRef.current = tutorialPracticeCasting;
  const tutorialPreservedStrokesRef = useRef<Stroke[]>([]);
  const tutorialPreservedModeRef = useRef<MovementMode>('PROJECTILE');
  const tutorialCardBreakingDisabled =
    tutorialActive && tutorialBeatIndex < STABILITY_EXPLAIN_BEAT_INDEX;
  const tutorialCardBreakingDisabledRef = useRef(false);
  tutorialCardBreakingDisabledRef.current = tutorialCardBreakingDisabled;
  const [concordanceInitialTab, setConcordanceInitialTab] = useState<ConcordanceTab>('all');
  const [concordanceActiveTab, setConcordanceActiveTab] = useState<ConcordanceTab>('all');
  const [toolbarMinimized, setToolbarMinimized] = useState(false);
  const [turnMaxTimeSec, setTurnMaxTimeSec] = useState(DEFAULT_MATCH_SETTINGS.castTimeSec);
  const [turnTimeLeftSec, setTurnTimeLeftSec] = useState(DEFAULT_MATCH_SETTINGS.castTimeSec);
  const turnTimeLeftSecRef = useRef(turnTimeLeftSec);
  turnTimeLeftSecRef.current = turnTimeLeftSec;
  const [stunStrikePending, setStunStrikePending] = useState(false);
  const [stunNotice, setStunNotice] = useState<{ id: number; amountSec: number } | null>(null);
  const [timeUpNotice, setTimeUpNotice] = useState<string | null>(null);

  const stunApplyTimerRef = useRef<number | null>(null);
  const stunHideTimerRef = useRef<number | null>(null);
  const timeUpTimerRef = useRef<number | null>(null);
  const timeoutGuardRef = useRef(false);
  const readingRef = useRef<IngestedReading | null>(null);
  readingRef.current = reading;
  const movementModeRef = useRef<MovementMode>(movementMode);
  movementModeRef.current = movementMode;
  const handlePlayCardRef = useRef<(forcedGlyph?: ResolvedGlyph) => Promise<void>>(async () => {});

  // Arena combat state
  const [fighters, setFighters] = useState<[ArenaFighterState, ArenaFighterState]>(() =>
    createInitialFighters(DEFAULT_MATCH_SETTINGS),
  );
  const fightersRef = useRef(fighters);
  fightersRef.current = fighters;

  const [castingPlayer, setCastingPlayer] = useState<0 | 1 | null>(null);
  const [hitPlayer, setHitPlayer] = useState<0 | 1 | null>(null);
  const [hitSeq, setHitSeq] = useState(0);
  const hitTimeoutRef = useRef<number | null>(null);
  const [wizardReactions, setWizardReactions] = useState<
    [WizardReactionState, WizardReactionState]
  >([
    { kind: 'idle', intensity: 'normal', seq: 0 },
    { kind: 'idle', intensity: 'normal', seq: 0 },
  ]);
  const reactionTimersRef = useRef<[number | null, number | null]>([null, null]);
  const [concordanceOpen, setConcordanceOpen] = useState(false);
  const [flashArena, setFlashArena] = useState(false);
  const [cameraShake, setCameraShake] = useState<{
    id: number;
    intensity: 'normal' | 'heavy';
  } | null>(null);
  const [sceneCut, setSceneCut] = useState<{
    id: number;
    label: string;
    accent: string;
  } | null>(null);
  const [transientCaption, setTransientCaption] = useState<string | null>(null);
  const [actionVisual, setActionVisual] = useState<ArenaActionVisual | null>(null);
  const [clashVisual, setClashVisual] = useState<ArenaClashVisual | null>(null);
  const [hideCharacters, setHideCharacters] = useState(false);
  const [floatingTexts, setFloatingTexts] = useState<FloatingTextEvent[]>([]);
  const [defenceState, setDefenceState] = useState<ArenaDefenceState>({
    open: false,
    defenderName: DEFAULT_MATCH_SETTINGS.p2Name,
    secondsLeft: DEFAULT_MATCH_SETTINGS.defendWindowSec,
    totalSeconds: DEFAULT_MATCH_SETTINGS.defendWindowSec,
    counterDrawSec: DEFAULT_MATCH_SETTINGS.counterTimeSec,
    incomingSpellName: '',
    incomingElement: 'FIRE',
    incomingMode: 'PROJECTILE',
    incomingForm: 'dash',
    incomingClashPower: 0,
  });
  const [winner, setWinner] = useState<ArenaFighterState | null>(null);

  useEffect(() => {
    const rec = recognizerRef.current!;
    void rec.init().then(() => {
      const st = rec.getStatus();
      setRecognizerMode(st.mode);
      setRecognizerNote(st.note);
    });
  }, []);

  // Subscribe to optional Firebase Google Auth & load PlayerProfile career stats
  useEffect(() => {
    const unsub = subscribeAuthState((user) => {
      if (!user) {
        setSignedInUser(null);
        setPlayerProfile(null);
        return;
      }
      setSignedInUser({ uid: user.uid, email: user.email });
      void fetchOrCreatePlayerProfile(user, loadLocalNickname())
        .then((profile) => {
          setPlayerProfile(profile);
          setNickname(saveLocalNickname(profile.nickname));
        })
        .catch((err) => {
          console.error('[Firebase] Failed loading profile:', err);
        });
    });
    return unsub;
  }, []);

  const handleChangeNickname = useCallback(
    (nextRaw: string) => {
      const safe = saveLocalNickname(nextRaw);
      setNickname(safe);
      if (signedInUser) {
        void updatePlayerNickname(signedInUser.uid, safe)
          .then((saved) => {
            setPlayerProfile((prev) => (prev ? { ...prev, nickname: saved } : prev));
          })
          .catch((err) => {
            console.error('[Firebase] Failed updating nickname:', err);
          });
      }
    },
    [signedInUser],
  );

  const handleGoogleSignIn = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('popup-closed-by-user')) {
        setOnlineError('Google Sign-In did not complete. You can still play as a guest!');
      }
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleGoogleSignOut = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signOutPlayer();
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const applyRoomSnapshot = useCallback((snap: RoomSnapshot) => {
    setRoomSnapshot(snap);
    setSavedReconnectRoomCode(snap.code);
    if (snap.status === 'waiting') {
      setLatestCastReveal(null);
      setLatestPreviewRelease(null);
      setLatestDirectHit(null);
      setScreen('online-lobby');
    } else {
      setScreen('online-match');
    }
  }, []);

  const connectMultiplayerSocket = useCallback(
    (wsTicket: string) => {
      mpSocketRef.current!.connect(wsTicket, {
        onStatus: setConnectionState,
        onMessage: (msg: ServerWsMessage) => {
          switch (msg.type) {
            case 'room:state':
              applyRoomSnapshot(msg.snapshot);
              break;
            case 'room:draft-update':
              setRoomSnapshot((prev) =>
                prev && prev.match
                  ? { ...prev, match: { ...prev.match, opponentDraft: msg.draft } }
                  : prev,
              );
              break;
            case 'room:timer-sync':
              setRoomSnapshot((prev) =>
                prev && prev.match
                  ? {
                      ...prev,
                      match: {
                        ...prev.match,
                        phase: msg.phase,
                        timerRemainingMs: msg.timerRemainingMs,
                        timerTotalMs: msg.timerTotalMs,
                        timerPaused: msg.timerPaused ?? false,
                      },
                    }
                  : prev,
              );
              break;
            case 'match:cast-reveal':
              setLatestCastReveal(msg.event);
              applyRoomSnapshot(msg.event.snapshot);
              break;
            case 'match:cast-rejected':
              setCastRejectedSeq((n) => n + 1);
              setOnlineNotice(msg.message);
              break;
            case 'match:preview-tick':
              setRoomSnapshot((prev) =>
                prev && prev.match && prev.match.activePreview?.seq === msg.seq
                  ? {
                      ...prev,
                      match: {
                        ...prev.match,
                        activePreview: {
                          ...prev.match.activePreview,
                          lockRemainingMs: msg.lockRemainingMs,
                          lockTotalMs: msg.lockTotalMs,
                          unlocked: msg.unlocked,
                        },
                      },
                    }
                  : prev,
              );
              break;
            case 'match:preview-released':
              setLatestPreviewRelease({ seq: msg.seq, event: msg.event });
              if (msg.snapshot) {
                applyRoomSnapshot(msg.snapshot);
              }
              break;
            case 'match:deduction-tick':
              setRoomSnapshot((prev) =>
                prev && prev.match && prev.match.pendingDeduction?.seq === msg.seq
                  ? {
                      ...prev,
                      match: {
                        ...prev.match,
                        pendingDeduction: {
                          ...prev.match.pendingDeduction,
                          autoResolveRemainingMs: msg.autoResolveRemainingMs,
                          autoResolveTotalMs: msg.autoResolveTotalMs,
                        },
                      },
                    }
                  : prev,
              );
              break;
            case 'match:direct-hit':
              setLatestDirectHit(msg.event);
              applyRoomSnapshot(msg.event.snapshot);
              break;
            case 'room:disconnect-pause':
              applyRoomSnapshot(msg.snapshot);
              break;
            case 'room:reconnected':
              setOnlineNotice(`${msg.reconnectedName} reconnected — duel resumed!`);
              applyRoomSnapshot(msg.snapshot);
              break;
            case 'room:notice':
              setOnlineNotice(msg.notice.message);
              break;
            case 'room:kicked':
            case 'room:closed':
              mpSocketRef.current?.disconnect();
              clearSavedSession();
              setSavedReconnectRoomCode(null);
              setRoomSnapshot(null);
              setLatestCastReveal(null);
              setLatestPreviewRelease(null);
              setLatestDirectHit(null);
              setOnlineError(msg.reason);
              setScreen('online-hub');
              break;
            default:
              break;
          }
        },
        onReconnectFailed: (reason) => {
          const saved = getSavedReconnectRoomCode();
          setSavedReconnectRoomCode(saved);
          setRoomSnapshot(null);
          setOnlineError(
            reason === 'network'
              ? 'Lost connection to server — tap Reconnect below once back online.'
              : 'Connection to room expired.',
          );
          setScreen('online-hub');
        },
      });
    },
    [applyRoomSnapshot],
  );

  // Auto-resume existing multiplayer session on page refresh + handle ?room=CODE invite deep-links
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('room')?.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) ?? '';
    if (inviteCode.length === 6) {
      setInitialJoinCode(inviteCode);
    }

    let cancelled = false;
    void resumeOnlineSession()
      .then((resumed) => {
        if (cancelled) return;
        if (resumed) {
          applyRoomSnapshot(resumed.snapshot);
          connectMultiplayerSocket(resumed.wsTicket);
          return;
        }
        if (inviteCode.length === 6) {
          setScreen('online-hub');
        }
      })
      .catch(() => {
        if (!cancelled && inviteCode.length === 6) {
          setScreen('online-hub');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [applyRoomSnapshot, connectMultiplayerSocket]);

  // Clean up WebSocket on full unmount
  useEffect(() => {
    const sock = mpSocketRef.current;
    return () => sock?.disconnect(true);
  }, []);

  // Record career stats in Firestore once per completed online duel when signed in with Google
  useEffect(() => {
    if (!signedInUser || !roomSnapshot || !roomSnapshot.match) return;
    const m = roomSnapshot.match;
    if (m.phase !== 'victory' || m.winnerSeat === null) return;
    const matchKey = `${roomSnapshot.code}:${m.turnNumber}:${m.winnerSeat}:${m.winReason}`;
    if (recordedMatchKeyRef.current === matchKey) return;
    recordedMatchKeyRef.current = matchKey;

    const won = m.winnerSeat === roomSnapshot.mySeat;
    const byForfeit = m.winReason === 'forfeit';
    void recordOnlineMatchResult(signedInUser.uid, { won, byForfeit })
      .then(() => {
        setPlayerProfile((prev) =>
          prev
            ? {
                ...prev,
                wins: prev.wins + (won ? 1 : 0),
                losses: prev.losses + (won ? 0 : 1),
                matchesPlayed: prev.matchesPlayed + 1,
                forfeitsWon: prev.forfeitsWon + (won && byForfeit ? 1 : 0),
              }
            : prev,
        );
      })
      .catch((err) => {
        console.error('[Firebase] Failed recording online match result:', err);
      });
  }, [signedInUser, roomSnapshot]);

  const handleCreateOnlineRoom = useCallback(
    async (settings: Partial<LobbySettings>) => {
      setOnlineBusy('create');
      setOnlineError(null);
      setOnlineNotice(null);
      setLatestCastReveal(null);
      setLatestPreviewRelease(null);
      setLatestDirectHit(null);
      try {
        const res = await createOnlineRoom({
          nickname,
          uid: signedInUser?.uid ?? null,
          settings,
        });
        applyRoomSnapshot(res.snapshot);
        connectMultiplayerSocket(res.wsTicket);
      } catch (err) {
        setOnlineError(err instanceof Error ? err.message : 'Could not create room.');
      } finally {
        setOnlineBusy(null);
      }
    },
    [nickname, signedInUser, applyRoomSnapshot, connectMultiplayerSocket],
  );

  const handleJoinOnlineRoom = useCallback(
    async (code: string) => {
      setOnlineBusy('join');
      setOnlineError(null);
      setOnlineNotice(null);
      setLatestCastReveal(null);
      setLatestPreviewRelease(null);
      setLatestDirectHit(null);
      try {
        const res = await joinOnlineRoom({
          code,
          nickname,
          uid: signedInUser?.uid ?? null,
        });
        // Clear ?room= query param cleanly once joined
        if (window.location.search.includes('room=')) {
          window.history.replaceState({}, '', window.location.pathname);
        }
        applyRoomSnapshot(res.snapshot);
        connectMultiplayerSocket(res.wsTicket);
      } catch (err) {
        setOnlineError(err instanceof Error ? err.message : 'Could not join room.');
      } finally {
        setOnlineBusy(null);
      }
    },
    [nickname, signedInUser, applyRoomSnapshot, connectMultiplayerSocket],
  );

  const handleLeaveOnlineRoom = useCallback(() => {
    mpSocketRef.current?.send({ type: 'lobby:leave' });
    mpSocketRef.current?.disconnect();
    void leaveOnlineSessionHttp();
    setSavedReconnectRoomCode(null);
    setRoomSnapshot(null);
    setLatestCastReveal(null);
    setLatestPreviewRelease(null);
    setLatestDirectHit(null);
    setOnlineNotice(null);
    setScreen('online-hub');
    retroAudio.playToggle();
  }, []);

  const handleResumeOnlineRoom = useCallback(async () => {
    setOnlineBusy('resume');
    setOnlineError(null);
    setOnlineNotice(null);
    try {
      const resumed = await resumeOnlineSession();
      if (!resumed) {
        setSavedReconnectRoomCode(null);
        setOnlineError('That room is no longer active.');
        return;
      }
      applyRoomSnapshot(resumed.snapshot);
      connectMultiplayerSocket(resumed.wsTicket);
    } catch (err) {
      setOnlineError(
        err instanceof Error ? err.message : 'Could not reach multiplayer server.',
      );
    } finally {
      setOnlineBusy(null);
    }
  }, [applyRoomSnapshot, connectMultiplayerSocket]);

  const glyph = useMemo(() => resolveGlyph(reading, movementMode), [reading, movementMode]);

  const lastLoggedDevKeyRef = useRef('');
  useEffect(() => {
    if (!reading) return;
    const key = glyph.issues.map((i) => `${i.id}:${i.devMessage}`).join('|');
    if (key === lastLoggedDevKeyRef.current) return;
    lastLoggedDevKeyRef.current = key;
    if (glyph.blockingErrors.length > 0) {
      console.groupCollapsed(
        `[GlyphMania Dev] ${glyph.blockingErrors.length} blocking error(s) | solid=false | stability=${glyph.stability.totalPercent}%`,
      );
      for (const err of glyph.issues) {
        console.warn(err.devMessage, err.devMeta);
      }
      console.groupEnd();
    }
  }, [glyph, reading]);

  // Only pop up issues explicitly marked for live feedback; play-only issues wait until Play Card is clicked
  useEffect(() => {
    if (screen !== 'match' || phase !== 'drawing' || setupOpen || concordanceOpen || atArena) {
      lastToastSigRef.current = '';
      setErrorToast(null);
      return;
    }
    if (strokes.length === 0 || !reading || glyph.issues.length === 0) {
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
    const topIssue = liveIssues.find((i) => i.severity === 'error') ?? liveIssues[0];
    const sig = `${topIssue.id}:${topIssue.userMessage}:${liveIssues.length}`;
    if (sig === lastToastSigRef.current) return;
    lastToastSigRef.current = sig;
    setErrorToast({
      issue: topIssue,
      totalCount: liveIssues.length,
      triggerKey: Date.now(),
    });
  }, [glyph, reading, strokes.length, screen, phase, setupOpen, concordanceOpen, atArena]);

  const currentTutorialBeat = TUTORIAL_BEATS[tutorialBeatIndex] ?? TUTORIAL_BEATS[0];

  const highlightedSlots: SlotKey[] = useMemo(() => {
    const issueSlots = activeIssueId
      ? (glyph.issues.find((i) => i.id === activeIssueId)?.slots ?? [])
      : [];
    if (tutorialActive && screen === 'match' && !atArena && tutorialSubStage === 'task') {
      const tutSlots = currentTutorialBeat.task?.highlightSlots ?? [];
      if (tutSlots.length > 0) {
        return Array.from(new Set([...issueSlots, ...tutSlots]));
      }
    }
    return issueSlots;
  }, [activeIssueId, glyph.issues, tutorialActive, tutorialSubStage, currentTutorialBeat, screen, atArena]);

  const tutorialSlotPreviews = useMemo(() => {
    if (!tutorialActive || screen !== 'match' || atArena || tutorialSubStage !== 'task') {
      return undefined;
    }
    return currentTutorialBeat.task?.slotPreviews;
  }, [tutorialActive, tutorialSubStage, currentTutorialBeat, screen, atArena]);

  const runReadNow = useCallback(async (currentStrokes: Stroke[]) => {
    const seq = ++readSeqRef.current;
    if (currentStrokes.length === 0) {
      lastRecognizedStrokesRef.current = null;
      setReading(null);
      return null;
    }
    const canvas = padCanvasRef.current;
    if (!canvas) return null;

    const raw = await recognizerRef.current!.read(canvas, currentStrokes);
    if (seq !== readSeqRef.current) return null;

    const ingested = ingestReading(raw);
    lastRecognizedStrokesRef.current = currentStrokes;
    setReading(ingested);
    const st = recognizerRef.current!.getStatus();
    setRecognizerMode(st.mode);
    setRecognizerNote(st.note);
    return ingested;
  }, []);

  const handleLoadModelWeights = useCallback(
    async (file: File) => {
      const rec = recognizerRef.current!;
      const result = await rec.loadWeightsFromFile(file);
      const st = rec.getStatus();
      setRecognizerMode(st.mode);
      setRecognizerNote(st.note);
      if (result.ok && strokes.length > 0) {
        await runReadNow(strokes);
      }
      return result;
    },
    [strokes, runReadNow],
  );

  useEffect(() => {
    if (strokes.length === 0) {
      setReading(null);
      setActiveIssueId(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void runReadNow(strokes);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [strokes, runReadNow]);

  const triggerHit = useCallback((target: 0 | 1, clearAfterMs?: number) => {
    if (hitTimeoutRef.current !== null) {
      window.clearTimeout(hitTimeoutRef.current);
      hitTimeoutRef.current = null;
    }
    setHitPlayer(target);
    setHitSeq((n) => n + 1);
    if (clearAfterMs !== undefined) {
      hitTimeoutRef.current = window.setTimeout(() => {
        setHitPlayer(null);
        hitTimeoutRef.current = null;
      }, clearAfterMs);
    }
  }, []);

  const triggerCameraShake = useCallback((intensity: 'normal' | 'heavy' = 'normal') => {
    setCameraShake({ id: Date.now() + Math.random(), intensity });
  }, []);

  const floatingQueuesRef = useRef<[FloatingTextEvent[], FloatingTextEvent[]]>([[], []]);
  const floatingActiveRef = useRef<[boolean, boolean]>([false, false]);
  const floatingTimersRef = useRef<[number | null, number | null]>([null, null]);

  const clearFloatingQueues = useCallback(() => {
    for (const idx of [0, 1] as const) {
      if (floatingTimersRef.current[idx] !== null) {
        window.clearTimeout(floatingTimersRef.current[idx]!);
        floatingTimersRef.current[idx] = null;
      }
      floatingQueuesRef.current[idx] = [];
      floatingActiveRef.current[idx] = false;
    }
    setFloatingTexts([]);
  }, []);

  const pumpFloatingQueue = useCallback((target: 0 | 1) => {
    if (floatingActiveRef.current[target]) return;
    const queue = floatingQueuesRef.current[target];
    if (queue.length === 0) return;

    const nextItem = queue.shift()!;
    floatingActiveRef.current[target] = true;
    const hasMore = queue.length > 0;
    const durationMs = hasMore ? 2250 : 4400;
    const activeEvent: FloatingTextEvent = { ...nextItem, durationMs };

    setFloatingTexts((prev) => [...prev.filter((item) => item.target !== target), activeEvent]);

    floatingTimersRef.current[target] = window.setTimeout(() => {
      floatingTimersRef.current[target] = null;
      floatingActiveRef.current[target] = false;
      setFloatingTexts((prev) => prev.filter((item) => item.id !== activeEvent.id));
      pumpFloatingQueue(target);
    }, durationMs);
  }, []);

  const pushFloatingText = useCallback(
    (target: 0 | 1, text: string, color: string) => {
      const id = `ft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      floatingQueuesRef.current[target].push({ id, target, text, color });
      pumpFloatingQueue(target);
    },
    [pumpFloatingQueue],
  );

  const setWizardReaction = useCallback(
    (
      target: 0 | 1,
      kind: WizardReactionKind,
      intensity: 'normal' | 'boosted' = 'normal',
      clearAfterMs?: number,
    ) => {
      if (reactionTimersRef.current[target] !== null) {
        window.clearTimeout(reactionTimersRef.current[target]!);
        reactionTimersRef.current[target] = null;
      }
      setWizardReactions((prev) => {
        const next: [WizardReactionState, WizardReactionState] = [prev[0], prev[1]];
        next[target] = { kind, intensity, seq: prev[target].seq + 1 };
        return next;
      });
      if (clearAfterMs !== undefined) {
        reactionTimersRef.current[target] = window.setTimeout(() => {
          reactionTimersRef.current[target] = null;
          setWizardReactions((prev) => {
            const next: [WizardReactionState, WizardReactionState] = [prev[0], prev[1]];
            next[target] = { kind: 'idle', intensity: 'normal', seq: prev[target].seq + 1 };
            return next;
          });
        }, clearAfterMs);
      }
    },
    [],
  );

  const playElementalReaction = useCallback(
    async (
      target: 0 | 1,
      element: ElementId,
      stunSec: number,
      boosted: boolean,
    ) => {
      const intensity: 'normal' | 'boosted' = boosted ? 'boosted' : 'normal';
      if (element === 'AIR') {
        setWizardReaction(target, 'wind-pushback', intensity, boosted ? 1120 : 960);
        await sleep(boosted ? 1140 : 960);
        return;
      }
      if (element === 'EARTH' || (boosted && stunSec > 0)) {
        // Knock wizard flat to the arena floor, hold while dizzy stars spin, then get back up
        setWizardReaction(target, 'stun-knockdown', intensity);
        await sleep(boosted ? 1320 : 1080);
        setWizardReaction(target, 'stun-getup', intensity, 680);
        await sleep(700);
        return;
      }
      if (element === 'FIRE') {
        setWizardReaction(target, 'burn-flail', intensity, 1180);
        await sleep(980);
        return;
      }
      if (element === 'WATER') {
        setWizardReaction(target, 'soaked-shiver', intensity, 1180);
        await sleep(980);
        return;
      }
      setWizardReaction(target, 'hit-stagger', intensity, 840);
      await sleep(840);
    },
    [setWizardReaction],
  );

  const queueEffectTexts = useCallback(
    (target: 0 | 1, statuses: StatusEffectPayload[], stunSec: number, boosted = false) => {
      const seen = new Set<string>();
      let stunQueued = false;
      for (const st of statuses) {
        if (seen.has(st.effectType)) continue;
        seen.add(st.effectType);
        if (st.effectType === 'STUNNED') {
          if (stunSec > 0) {
            stunQueued = true;
            pushFloatingText(
              target,
              `${boosted ? 'SURGE ' : ''}STUN -${formatSecondsShort(stunSec)}`,
              '#d62828',
            );
          }
        } else if (st.effectType === 'BLEEDING') {
          pushFloatingText(target, 'BLEEDING', '#b91c1c');
        } else if (st.effectType === 'WAVE_SURGE') {
          pushFloatingText(target, 'WAVE SURGE', '#0284c7');
        } else if (st.effectType === 'BURNING') {
          pushFloatingText(target, 'BURNING', '#ea580c');
        } else if (st.effectType === 'SLOWED') {
          pushFloatingText(target, 'SOAKED', '#1d4ed8');
        } else if (st.effectType === 'GALE_MARK') {
          pushFloatingText(target, 'GALE PUSH', '#475569');
        }
      }
      // Wind always inflicts stun & Clash-Boosted Fire/Water also inflict Surge Stun
      if (stunSec > 0 && !stunQueued) {
        pushFloatingText(
          target,
          `${boosted ? 'SURGE ' : ''}STUN -${formatSecondsShort(stunSec)}`,
          '#d62828',
        );
      }
    },
    [pushFloatingText],
  );

  useEffect(() => {
    const syncFs = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    syncFs();
    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs);
    };
  }, []);

  const enterFullscreen = useCallback(() => {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    if (doc.fullscreenElement || doc.webkitFullscreenElement) return;
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    try {
      const res = el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.();
      if (res && typeof (res as Promise<void>).catch === 'function') {
        void (res as Promise<void>).catch(() => {});
      }
    } catch {
      // Ignore fullscreen restriction inside embedded iframes
    }
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      try {
        const res = doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.();
        if (res && typeof (res as Promise<void>).catch === 'function') {
          void (res as Promise<void>).catch(() => {});
        }
      } catch {
        // Ignore
      }
    } else {
      enterFullscreen();
    }
  }, [enterFullscreen]);

  const showTransientCaption = useCallback((text: string, durationMs = 950) => {
    setTransientCaption(text);
    window.setTimeout(() => {
      setTransientCaption((cur) => (cur === text ? null : cur));
    }, durationMs);
  }, []);

  const openDefenceWindow = useCallback(
    (defenderId: 0 | 1, defenderName: string, incoming: ClashContender) => {
      return new Promise<'counter' | 'yield' | 'expired'>((resolve) => {
        const totalSecs = matchSettingsRef.current.defendWindowSec;
        const windowMs = totalSecs * 1000;
        const t0 = performance.now();
        setDefenceState({
          open: true,
          defenderId,
          defenderName,
          secondsLeft: totalSecs,
          totalSeconds: totalSecs,
          openedAtMs: t0,
          counterDrawSec: matchSettingsRef.current.counterTimeSec,
          incomingSpellName: incoming.spellName,
          incomingElement: incoming.element,
          incomingMode: incoming.mode,
          incomingForm: incoming.stage1Form,
          incomingClashPower: incoming.baseClashPower,
        });
        let settled = false;
        let rafId = 0;

        const finish = (choice: 'counter' | 'yield' | 'expired') => {
          if (settled) return;
          settled = true;
          cancelAnimationFrame(rafId);
          defenceResolveRef.current = null;
          setDefenceState((s) => ({ ...s, open: false }));
          resolve(choice);
        };

        defenceResolveRef.current = finish;

        const tick = () => {
          if (settled) return;
          const left = Math.max(0, windowMs - (performance.now() - t0));
          const secs = Math.ceil(left / 1000);
          setDefenceState((s) => (s.secondsLeft === secs ? s : { ...s, secondsLeft: secs }));
          if (left <= 0) {
            finish('expired');
          } else {
            rafId = requestAnimationFrame(tick);
          }
        };
        rafId = requestAnimationFrame(tick);
      });
    },
    [],
  );

  const playSceneCut = useCallback(
    async (label: string, accent: string, onMidpoint?: () => void) => {
      setSceneCut({ id: Date.now() + Math.random(), label, accent });
      retroAudio.playFlashWhoosh();
      await sleep(190);
      onMidpoint?.();
      await sleep(240);
      setSceneCut(null);
    },
    [],
  );

  const tickStatusesForFighter = useCallback(
    (fighterIdx: 0 | 1, ticksToRun: number) => {
      let totalDotDamage = 0;
      setFighters((prev) => {
        const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
        const f = {
          ...next[fighterIdx],
          statuses: next[fighterIdx].statuses.map((s) => ({ ...s })),
        };

        for (let t = 0; t < ticksToRun; t++) {
          for (const st of f.statuses) {
            if (st.remainingTicks <= 0) continue;
            st.elapsedTicks++;
            st.remainingTicks--;
            if (st.elapsedTicks % st.intervalTicks === 0) {
              totalDotDamage += st.tickDamage;
            }
          }
        }
        f.statuses = f.statuses.filter((s) => s.remainingTicks > 0);
        f.hp = Math.max(0, f.hp - totalDotDamage);
        next[fighterIdx] = f;
        return next;
      });
      if (totalDotDamage > 0) {
        retroAudio.playImpact();
        triggerHit(fighterIdx, 840);
        pushFloatingText(fighterIdx, `-${totalDotDamage} DOT`, '#b45309');
      }
      return totalDotDamage;
    },
    [pushFloatingText, triggerHit],
  );

  const handleToggleMode = useCallback(() => {
    if (phase !== 'drawing') return;
    retroAudio.playCardShuffle();
    setMovementMode((m) => (m === 'PROJECTILE' ? 'STATIONARY' : 'PROJECTILE'));
    setModeSwapSeq((n) => n + 1);
    if (
      tutorialActiveRef.current &&
      currentTutorialBeat.id === 'shuffle-mode' &&
      tutorialSubStage === 'task'
    ) {
      if (tutorialAutoTimerRef.current !== null) {
        window.clearTimeout(tutorialAutoTimerRef.current);
      }
      tutorialAutoTimerRef.current = window.setTimeout(() => {
        tutorialAutoTimerRef.current = null;
        retroAudio.playWard();
        setTutorialSubStage('complete');
        setTutorialSlideIndex(0);
      }, 480);
    }
  }, [phase, currentTutorialBeat.id, tutorialSubStage]);

  const handleToggleMute = () => {
    const next = !muted;
    retroAudio.muted = next;
    setMuted(next);
  };

  const timeoutSeqIdRef = useRef(0);

  const clearTurnTimers = useCallback(() => {
    timeoutSeqIdRef.current++;
    if (stunApplyTimerRef.current !== null) {
      window.clearTimeout(stunApplyTimerRef.current);
      stunApplyTimerRef.current = null;
    }
    if (stunHideTimerRef.current !== null) {
      window.clearTimeout(stunHideTimerRef.current);
      stunHideTimerRef.current = null;
    }
    if (timeUpTimerRef.current !== null) {
      window.clearTimeout(timeUpTimerRef.current);
      timeUpTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTurnTimers();
      clearFloatingQueues();
      phenoFlashResolveRef.current = null;
      deductionResolveRef.current = null;
      if (hitTimeoutRef.current !== null) {
        window.clearTimeout(hitTimeoutRef.current);
      }
      for (const idx of [0, 1] as const) {
        if (reactionTimersRef.current[idx] !== null) {
          window.clearTimeout(reactionTimersRef.current[idx]!);
        }
      }
    };
  }, [clearTurnTimers, clearFloatingQueues]);

  const beginTurnForPlayer = useCallback(
    (nextIdx: 0 | 1) => {
      clearTurnTimers();
      timeoutGuardRef.current = false;

      const baseSec = matchSettingsRef.current.castTimeSec;
      const pending = fightersRef.current[nextIdx].pendingStunSec;

      // End all elemental status effects & wizard status animations after the completed round,
      // consume nextIdx's pending stun into their turn timer, and tick nextIdx's wall duration.
      for (const idx of [0, 1] as const) {
        if (reactionTimersRef.current[idx] !== null) {
          window.clearTimeout(reactionTimersRef.current[idx]!);
          reactionTimersRef.current[idx] = null;
        }
      }
      setWizardReactions((prev) => [
        { kind: 'idle', intensity: 'normal', seq: prev[0].seq + 1 },
        { kind: 'idle', intensity: 'normal', seq: prev[1].seq + 1 },
      ]);

      setFighters((prev) => {
        const next: [ArenaFighterState, ArenaFighterState] = [
          { ...prev[0], statuses: [] },
          { ...prev[1], statuses: [] },
        ];
        const f = { ...next[nextIdx], pendingStunSec: 0 };
        if (f.activeWall) {
          const remaining = f.activeWall.turnsRemaining - 1;
          if (remaining <= 0) {
            f.activeWall = null;
            f.wardShield = 0;
          } else {
            f.activeWall = { ...f.activeWall, turnsRemaining: remaining };
          }
        }
        next[nextIdx] = f;
        return next;
      });

      setCardSlamming(false);
      setCardBreaking(false);
      setBreakReason(null);
      setCounterContext(null);
      setClashVisual(null);
      setHideCharacters(false);
      dispatchStrokeHistory({ type: 'RESET' });
      setMovementMode('PROJECTILE');
      setDrawTool('draw');
      setReading(null);
      setActiveIssueId(null);
      setTimeUpNotice(null);
      setActivePlayer(nextIdx);
      setPhase('drawing');
      setPhaseLine('Draw your spell on the card');
      setTurnMaxTimeSec(baseSec);

      if (pending > 0) {
        const deduction = Math.min(pending, Math.max(0, baseSec - MIN_TURN_TIME_SEC));
        setTurnTimeLeftSec(baseSec);
        if (deduction > 0) {
          setStunStrikePending(true);
          stunApplyTimerRef.current = window.setTimeout(() => {
            stunApplyTimerRef.current = null;
            setStunStrikePending(false);
            setTurnTimeLeftSec(Math.max(MIN_TURN_TIME_SEC, baseSec - deduction));
            retroAudio.playError();
            setStunNotice({ id: Date.now(), amountSec: deduction });
            stunHideTimerRef.current = window.setTimeout(() => {
              stunHideTimerRef.current = null;
              setStunNotice(null);
            }, 3150);
          }, 260);
        } else {
          setStunStrikePending(false);
          setStunNotice(null);
        }
      } else {
        setStunStrikePending(false);
        setStunNotice(null);
        setTurnTimeLeftSec(baseSec);
      }
    },
    [clearTurnTimers],
  );

  const handleStartMatch = useCallback(
    (nextSettings: MatchSettings) => {
      if (defenceResolveRef.current) {
        defenceResolveRef.current('yield');
      }
      if (phenoFlashResolveRef.current) {
        phenoFlashResolveRef.current = null;
      }
      if (deductionResolveRef.current) {
        deductionResolveRef.current = null;
      }
      if (hitTimeoutRef.current !== null) {
        window.clearTimeout(hitTimeoutRef.current);
        hitTimeoutRef.current = null;
      }
      clearTurnTimers();
      clearFloatingQueues();
      timeoutGuardRef.current = false;

      // Auto-enter fullscreen on match start (user gesture)
      enterFullscreen();

      matchSettingsRef.current = nextSettings;
      setMatchSettings(nextSettings);
      setFighters(createInitialFighters(nextSettings));
      consecutiveWallCastsRef.current = 0;
      setWinner(null);
      setActivePlayer(0);
      setAtArena(false);
      setCounterContext(null);
      setClashVisual(null);
      setHideCharacters(false);
      dispatchStrokeHistory({ type: 'RESET' });
      setMovementMode('PROJECTILE');
      setDrawTool('draw');
      setReading(null);
      setActiveIssueId(null);
      setActionVisual(null);
      setHitPlayer(null);
      setWizardReactions([
        { kind: 'idle', intensity: 'normal', seq: 0 },
        { kind: 'idle', intensity: 'normal', seq: 0 },
      ]);
      setCameraShake(null);
      setSceneCut(null);
      setConcordanceOpen(false);
      setCardSlamming(false);
      setCardBreaking(false);
      setBreakReason(null);
      setPhenoFlash(null);
      setDeductionOverlay(null);
      setTransientCaption(null);
      setPendingNextPlayer(null);
      setStunStrikePending(false);
      setStunNotice(null);
      setTimeUpNotice(null);
      setTurnMaxTimeSec(nextSettings.castTimeSec);
      setTurnTimeLeftSec(nextSettings.castTimeSec);
      setPhase('drawing');
      setPhaseLine('Draw your spell on the card');
      setTutorialActive(false);
      setTutorialStampsFocus(false);
      setTutorialReadyToPlay(false);
      setTutorialPracticeCasting(false);
      tutorialPracticeCastingRef.current = false;
      tutorialPreservedStrokesRef.current = [];
      tutorialPreservedModeRef.current = 'PROJECTILE';
      setTutorialBeatIndex(0);
      setTutorialSubStage('intro');
      setTutorialSlideIndex(0);
      setTutorialClashStage('idle');
      setTutorialClashOutcome(null);
      tutorialClashOutcomeRef.current = null;
      setMatchStarted(true);
      setScreen('match');
      setSetupOpen(false);
      setIntroOpen(true);
      retroAudio.playToggle();
    },
    [clearTurnTimers, clearFloatingQueues, enterFullscreen],
  );

  const handleStartTutorial = useCallback(() => {
    if (defenceResolveRef.current) {
      defenceResolveRef.current('yield');
    }
    if (phenoFlashResolveRef.current) {
      phenoFlashResolveRef.current = null;
    }
    if (deductionResolveRef.current) {
      deductionResolveRef.current = null;
    }
    if (hitTimeoutRef.current !== null) {
      window.clearTimeout(hitTimeoutRef.current);
      hitTimeoutRef.current = null;
    }
    clearTurnTimers();
    clearFloatingQueues();
    timeoutGuardRef.current = false;

    const tutSettings: MatchSettings = {
      ...matchSettingsRef.current,
      p1Name: 'Apprentice',
      p2Name: 'Sparring Rival',
    };
    setFighters(createInitialFighters(tutSettings));
    consecutiveWallCastsRef.current = 0;
    setWinner(null);
    setActivePlayer(0);
    setAtArena(false);
    setCounterContext(null);
    setClashVisual(null);
    setHideCharacters(false);
    dispatchStrokeHistory({ type: 'RESET' });
    setMovementMode('PROJECTILE');
    setDrawTool('draw');
    setReading(null);
    setActiveIssueId(null);
    setActionVisual(null);
    setHitPlayer(null);
    setWizardReactions([
      { kind: 'idle', intensity: 'normal', seq: 0 },
      { kind: 'idle', intensity: 'normal', seq: 0 },
    ]);
    setCameraShake(null);
    setSceneCut(null);
    setConcordanceOpen(false);
    setCardSlamming(false);
    setCardBreaking(false);
    setBreakReason(null);
    setPhenoFlash(null);
    setDeductionOverlay(null);
    setTransientCaption(null);
    setPendingNextPlayer(null);
    setStunStrikePending(false);
    setStunNotice(null);
    setTimeUpNotice(null);
    setTurnMaxTimeSec(tutSettings.castTimeSec);
    setTurnTimeLeftSec(tutSettings.castTimeSec);
    setPhase('drawing');
    setPhaseLine('Guided Apprenticeship · No Timer');
    setMatchStarted(false);
    setIntroOpen(false);
    setSetupOpen(false);
    if (tutorialAutoTimerRef.current !== null) {
      window.clearTimeout(tutorialAutoTimerRef.current);
      tutorialAutoTimerRef.current = null;
    }
    tutorialVisitedConcordanceRef.current = false;
    tutorialVisitedClashTabRef.current = false;
    tutorialClashOutcomeRef.current = null;
    tutorialPracticeCastingRef.current = false;
    tutorialPreservedStrokesRef.current = [];
    tutorialPreservedModeRef.current = 'PROJECTILE';
    setTutorialStampsFocus(false);
    setTutorialReadyToPlay(false);
    setTutorialPracticeCasting(false);
    setTutorialActive(true);
    setTutorialBeatIndex(0);
    setTutorialSubStage('intro');
    setTutorialSlideIndex(0);
    setTutorialClashStage('idle');
    setTutorialClashOutcome(null);
    setScreen('match');
    retroAudio.playToggle();
  }, [clearTurnTimers, clearFloatingQueues]);

  const handleGoHome = useCallback(() => {
    if (tutorialActive) {
      if (tutorialAutoTimerRef.current !== null) {
        window.clearTimeout(tutorialAutoTimerRef.current);
        tutorialAutoTimerRef.current = null;
      }
      if (defenceResolveRef.current) {
        defenceResolveRef.current('yield');
      }
      if (phenoFlashResolveRef.current) {
        phenoFlashResolveRef.current = null;
      }
      if (deductionResolveRef.current) {
        deductionResolveRef.current = null;
      }
      setPhenoFlash(null);
      setDeductionOverlay(null);
      setDefenceState((prev) => ({ ...prev, open: false }));
      setCounterContext(null);
      counterContextRef.current = null;
      setTutorialActive(false);
      setTutorialStampsFocus(false);
      setTutorialReadyToPlay(false);
      setTutorialPracticeCasting(false);
      tutorialPracticeCastingRef.current = false;
      tutorialPreservedStrokesRef.current = [];
      tutorialPreservedModeRef.current = 'PROJECTILE';
      setTutorialBeatIndex(0);
      setTutorialSubStage('intro');
      setTutorialSlideIndex(0);
      setTutorialClashStage('idle');
      setTutorialClashOutcome(null);
      tutorialClashOutcomeRef.current = null;
      setAtArena(false);
    }
    setSetupOpen(false);
    setConcordanceOpen(false);
    setScreen('home');
    retroAudio.playToggle();
  }, [tutorialActive]);

  // Launch Guided Clash Challenge (Rival Fire Dash Projectile -> Untimed Counter-Cast)
  const startTutorialGuidedClash = useCallback(async () => {
    const rivalIdx: 0 | 1 = 1;
    const apprenticeIdx: 0 | 1 = 0;
    const dir: 1 | -1 = -1;
    const basis = createSideViewBasis(dir);

    const rivalStrokes: Stroke[] = [
      ...buildStampStrokes('C', 'eff-fire'),
      ...CARDINAL_SLOTS.flatMap((slot) => buildStampStrokes(slot, 'aug-position')),
      ...(['NW', 'NE', 'SW', 'SE'] as const).flatMap((slot) =>
        buildStampStrokes(slot, 'aug-form-dash'),
      ),
    ];
    const rivalReading = ingestReading({
      source: 'geometric-fallback',
      sigils: {
        C: { slot: 'C', mlLabel: 'eff-fire', confidence: 0.99, box: SLOT_GUIDE_BOX.C, alternatives: [] },
        N: { slot: 'N', mlLabel: 'aug-position', confidence: 0.99, box: SLOT_GUIDE_BOX.N, alternatives: [] },
        E: { slot: 'E', mlLabel: 'aug-position', confidence: 0.99, box: SLOT_GUIDE_BOX.E, alternatives: [] },
        S: { slot: 'S', mlLabel: 'aug-position', confidence: 0.99, box: SLOT_GUIDE_BOX.S, alternatives: [] },
        W: { slot: 'W', mlLabel: 'aug-position', confidence: 0.99, box: SLOT_GUIDE_BOX.W, alternatives: [] },
        NW: { slot: 'NW', mlLabel: 'aug-form-dash', confidence: 0.99, box: SLOT_GUIDE_BOX.NW, alternatives: [] },
        NE: { slot: 'NE', mlLabel: 'aug-form-dash', confidence: 0.99, box: SLOT_GUIDE_BOX.NE, alternatives: [] },
        SW: { slot: 'SW', mlLabel: 'aug-form-dash', confidence: 0.99, box: SLOT_GUIDE_BOX.SW, alternatives: [] },
        SE: { slot: 'SE', mlLabel: 'aug-form-dash', confidence: 0.99, box: SLOT_GUIDE_BOX.SE, alternatives: [] },
      },
      errors: [],
      stray: [],
    });
    const rivalGlyph = resolveGlyph(rivalReading, 'PROJECTILE');
    const attempt = attemptCast(
      rivalGlyph,
      { x: 0, y: 0, z: 0 },
      { x: 300 * dir, y: 0, z: 0 },
      basis,
      { disableBreak: true },
    );
    if (!attempt.succeeded || !attempt.assembly) return;

    const assembly = attempt.assembly;
    const primary = assembly.phenomena[0];
    const contender = buildClashContender(
      rivalIdx,
      fightersRef.current[rivalIdx].name,
      rivalGlyph,
      assembly,
    );
    const stage1Form: FormKey =
      primary.blueprint.shape.formKey === 'base' ? 'dash' : primary.blueprint.shape.formKey;
    const previewBaseDur =
      primary.blueprint.statusPayloads[0]?.durationTicks ?? primary.blueprint.lifetimeTicks ?? 24;
    const previewStunSec = computeElementStunPenaltySec('FIRE', previewBaseDur, {
      castTimeSec: matchSettingsRef.current.castTimeSec,
    });
    const baseStatusText =
      primary.blueprint.statusPayloads.map((st) => st.label.split(' ')[0]).join(' + ') || 'Fire';
    const flashStatusLabel =
      previewStunSec > 0
        ? `${baseStatusText} (-${formatSecondsShort(previewStunSec)})`
        : baseStatusText;

    // Untimed Rival Preview Card (Apprentice studies Effector/Form/Clash Power, then swipes)
    setTutorialClashStage('rival-preview');
    setHideCharacters(false);
    setActivePlayer(rivalIdx);
    setPhase('casting');

    await waitForPhenoFlashDismiss({
      id: `tut-rival-flash-${Date.now()}`,
      casterSeat: rivalIdx,
      originFace: 'sealed-back',
      casterName: fightersRef.current[rivalIdx].name,
      opponentName: fightersRef.current[apprenticeIdx].name,
      spellName: assembly.blueprintSummary.spellName,
      element: 'FIRE',
      mode: 'PROJECTILE',
      isWall: false,
      wallStrength: 0,
      clashPower: contender.baseClashPower,
      isCounter: false,
      stage1Form,
      stage2Form: null,
      totalDamage: assembly.blueprintSummary.totalExpectedHitDamage,
      statusLabel: flashStatusLabel,
      penetration: primary.blueprint.shape.penetrationCount,
      durationSec: primary.blueprint.lifetimeTicks / 10,
      roll: attempt.roll,
      requiredStability: attempt.requiredStability,
      strokes: rivalStrokes,
    });

    if (!tutorialActiveRef.current) return;

    // Rival Fire spell launches & hovers in Arena -> Untimed Counter Cast prompt
    setAtArena(true);
    await sleep(420);
    if (!tutorialActiveRef.current) return;

    const actionId = `tut-act-${Date.now()}`;
    setCastingPlayer(rivalIdx);
    retroAudio.playCast();
    setActionVisual({
      id: actionId,
      caster: rivalIdx,
      target: apprenticeIdx,
      element: 'FIRE',
      mode: 'PROJECTILE',
      stage1Form,
      stage2Form: null,
      phase: 'launching',
      recoilOffset: 0,
      strokes: rivalStrokes,
    });
    await sleep(ARENA_LAUNCH_MS + 40);
    if (!tutorialActiveRef.current) return;

    setCastingPlayer(null);
    setActionVisual((prev) => (prev ? { ...prev, phase: 'hover' } : null));
    setPhase('defending');
    setTutorialClashStage('arena-prompt');

    const choice = await new Promise<'counter' | 'yield' | 'expired'>((resolve) => {
      defenceResolveRef.current = (picked) => {
        defenceResolveRef.current = null;
        setDefenceState((prev) => ({ ...prev, open: false }));
        resolve(picked);
      };
      setDefenceState({
        open: true,
        defenderId: apprenticeIdx,
        defenderName: fightersRef.current[apprenticeIdx].name,
        secondsLeft: 99,
        totalSeconds: 99,
        counterDrawSec: matchSettingsRef.current.counterTimeSec,
        incomingSpellName: contender.spellName,
        incomingElement: 'FIRE',
        incomingMode: 'PROJECTILE',
        incomingForm: stage1Form,
        incomingClashPower: contender.baseClashPower,
        untimed: true,
        disableTakeHit: true,
      });
    });

    if (!tutorialActiveRef.current || choice !== 'counter') return;

    // Return to Drafting Table in Untimed Counter Mode!
    retroAudio.playToggle();
    const nextCounterCtx: CounterContext = {
      attackerIdx: rivalIdx,
      defenderIdx: apprenticeIdx,
      incomingContender: contender,
      incomingAssembly: assembly,
    };
    setCounterContext(nextCounterCtx);
    counterContextRef.current = nextCounterCtx;
    setActivePlayer(apprenticeIdx);
    dispatchStrokeHistory({ type: 'RESET' });
    setMovementMode('PROJECTILE');
    setDrawTool('draw');
    setReading(null);
    setActiveIssueId(null);
    setTimeUpNotice(null);
    setStunNotice(null);
    setPhase('drawing');
    setPhaseLine('Counter the incoming Fire spell (No Timer)');
    setTutorialClashStage('counter-draw');
    setAtArena(false);
  }, [waitForPhenoFlashDismiss]);

  const enterTutorialBeat = useCallback((nextIdx: number) => {
    const clamped = Math.max(0, Math.min(TUTORIAL_BEATS.length - 1, nextIdx));
    const targetBeat = TUTORIAL_BEATS[clamped];
    setTutorialBeatIndex(clamped);
    setTutorialSlideIndex(0);
    if (targetBeat.id === 'open-concordance') {
      tutorialVisitedConcordanceRef.current = false;
    }
    if (targetBeat.id === 'open-clash-matrix') {
      tutorialVisitedClashTabRef.current = false;
    }
    if (targetBeat.introSlides.length > 0 || targetBeat.id === 'graduation') {
      setTutorialSubStage('intro');
    } else if (targetBeat.task) {
      setTutorialSubStage('task');
    } else {
      setTutorialSubStage('intro');
    }
  }, []);

  const handleTutorialNextSlide = useCallback(() => {
    const beat = TUTORIAL_BEATS[tutorialBeatIndex];
    if (!beat) return;

    if (beat.id === 'graduation') {
      setTutorialSlideIndex((s) => Math.min(1, s + 1));
      return;
    }

    if (tutorialSubStage === 'intro') {
      if (tutorialSlideIndex < beat.introSlides.length - 1) {
        setTutorialSlideIndex((s) => s + 1);
        return;
      }
      if (beat.task) {
        setTutorialSubStage('task');
        setTutorialSlideIndex(0);
        if (beat.id === 'guided-clash') {
          void startTutorialGuidedClash();
        }
        return;
      }
      enterTutorialBeat(tutorialBeatIndex + 1);
      return;
    }

    if (tutorialSubStage === 'complete') {
      const slides = beat.completeSlides ?? [];
      if (tutorialSlideIndex < slides.length - 1) {
        setTutorialSlideIndex((s) => s + 1);
        return;
      }
      // After finishing the Shuffle-Mode lesson, restore Projectile cleanly if still in Stationary
      if (beat.id === 'shuffle-mode' && movementModeRef.current === 'STATIONARY') {
        setMovementMode('PROJECTILE');
        setModeSwapSeq((n) => n + 1);
      }
      enterTutorialBeat(tutorialBeatIndex + 1);
    }
  }, [
    tutorialBeatIndex,
    tutorialSubStage,
    tutorialSlideIndex,
    enterTutorialBeat,
    startTutorialGuidedClash,
  ]);

  const handleTutorialPrevSlide = useCallback(() => {
    setTutorialSlideIndex((s) => Math.max(0, s - 1));
  }, []);

  const handleTutorialShowMe = useCallback(
    (action: TutorialShowMeAction) => {
      if (phase !== 'drawing') return;
      if (action === 'fire-core') {
        let next = removeStrokesInSlot(strokesRef.current, 'C');
        next = [...next, ...buildStampStrokes('C', 'eff-fire')];
        dispatchStrokeHistory({ type: 'COMMIT', next });
        setDrawTool('draw');
        retroAudio.playToggle();
        return;
      }
      if (action === 'shuffle-mode') {
        handleToggleMode();
        return;
      }
      if (action === 'cardinal-anchors') {
        let next = strokesRef.current;
        for (const slot of CARDINAL_SLOTS) {
          next = removeStrokesInSlot(next, slot);
          next = [...next, ...buildStampStrokes(slot, 'aug-position')];
        }
        dispatchStrokeHistory({ type: 'COMMIT', next });
        setDrawTool('draw');
        retroAudio.playToggle();
        return;
      }
      if (action === 'compress-pair') {
        let next = strokesRef.current;
        for (const slot of ['NW', 'NE'] as const) {
          next = removeStrokesInSlot(next, slot);
          next = [...next, ...buildStampStrokes(slot, 'aug-form-compress')];
        }
        dispatchStrokeHistory({ type: 'COMMIT', next });
        setDrawTool('draw');
        retroAudio.playToggle();
        return;
      }
      if (action === 'bottom-form-pair') {
        let next = strokesRef.current;
        for (const slot of ['SW', 'SE'] as const) {
          next = removeStrokesInSlot(next, slot);
          next = [...next, ...buildStampStrokes(slot, 'aug-form-dash')];
        }
        dispatchStrokeHistory({ type: 'COMMIT', next });
        setDrawTool('draw');
        retroAudio.playToggle();
        return;
      }
      if (action === 'water-counter') {
        const next: Stroke[] = [
          ...buildStampStrokes('C', 'eff-water'),
          ...CARDINAL_SLOTS.flatMap((slot) => buildStampStrokes(slot, 'aug-position')),
          ...(['NW', 'NE'] as const).flatMap((slot) =>
            buildStampStrokes(slot, 'aug-form-compress'),
          ),
          ...(['SW', 'SE'] as const).flatMap((slot) => buildStampStrokes(slot, 'aug-form-dash')),
        ];
        dispatchStrokeHistory({ type: 'COMMIT', next });
        setMovementMode('PROJECTILE');
        setDrawTool('draw');
        retroAudio.playToggle();
      }
    },
    [phase, handleToggleMode],
  );

  // Reset Quick Stamps focus & practice play prompt whenever tutorial step or stage changes
  useEffect(() => {
    setTutorialStampsFocus(false);
    setTutorialReadyToPlay(false);
    setTutorialPracticeCasting(false);
    tutorialPracticeCastingRef.current = false;
  }, [tutorialActive, tutorialBeatIndex, tutorialSubStage, tutorialClashStage]);

  // Live auto-completion watchers for drawing tasks — strictly wait for a VALID, SOLID sigil before proceeding!
  useEffect(() => {
    if (!tutorialActive || screen !== 'match' || atArena || tutorialSubStage !== 'task') return;

    const isReady = Boolean(reading && strokes.length > 0 && glyph.solid);
    const beatId = currentTutorialBeat.id;
    const completed =
      isReady &&
      ((beatId === 'draw-fire' &&
        glyph.element === 'FIRE' &&
        !glyph.weakSlots.includes('C')) ||
        (beatId === 'draw-anchors' &&
          glyph.element === 'FIRE' &&
          glyph.validCardinals.length === 4) ||
        (beatId === 'draw-compress' &&
          glyph.element === 'FIRE' &&
          glyph.forms.first === 'compress') ||
        (beatId === 'draw-bottom-forms' &&
          glyph.element === 'FIRE' &&
          Boolean(glyph.forms.first) &&
          Boolean(glyph.forms.last)));

    if (currentTutorialBeat.task?.requirePlayCard) {
      if (tutorialPracticeCasting) return;
      if (!completed) {
        if (tutorialReadyToPlay) {
          setTutorialReadyToPlay(false);
        }
        return;
      }
      if (tutorialReadyToPlay) return;
      const timer = window.setTimeout(() => {
        setTutorialStampsFocus(false);
        retroAudio.playWard();
        setTutorialReadyToPlay(true);
      }, 480);
      return () => window.clearTimeout(timer);
    }

    if (!completed) return;

    const timer = window.setTimeout(() => {
      setTutorialStampsFocus(false);
      retroAudio.playWard();
      setTutorialSubStage('complete');
      setTutorialSlideIndex(0);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [
    tutorialActive,
    screen,
    atArena,
    tutorialSubStage,
    currentTutorialBeat.id,
    currentTutorialBeat.task?.requirePlayCard,
    tutorialPracticeCasting,
    tutorialReadyToPlay,
    reading,
    strokes.length,
    glyph.solid,
    glyph.element,
    glyph.weakSlots,
    glyph.validCardinals.length,
    glyph.forms.first,
    glyph.forms.last,
  ]);

  const handleRestartMatch = () => {
    if (defenceResolveRef.current) {
      defenceResolveRef.current('yield');
    }
    if (phenoFlashResolveRef.current) {
      phenoFlashResolveRef.current = null;
    }
    if (deductionResolveRef.current) {
      deductionResolveRef.current = null;
    }
    if (hitTimeoutRef.current !== null) {
      window.clearTimeout(hitTimeoutRef.current);
      hitTimeoutRef.current = null;
    }
    clearTurnTimers();
    setSceneCut(null);
    setPhenoFlash(null);
    setDeductionOverlay(null);
    setConcordanceOpen(false);
    setSetupOpen(true);
  };

  const requestLocalGoHome = useCallback(() => {
    if (screen === 'match' && matchStarted && !tutorialActive && !winner) {
      setLocalConfirmAction('home');
      return;
    }
    handleGoHome();
  }, [screen, matchStarted, tutorialActive, winner, handleGoHome]);

  const requestLocalRestart = useCallback(() => {
    if (screen === 'match' && matchStarted && !tutorialActive && !winner) {
      setLocalConfirmAction('reset');
      return;
    }
    handleRestartMatch();
  }, [screen, matchStarted, tutorialActive, winner]);

  const handleProceedNextTurn = async () => {
    if (phase !== 'awaiting-next' || pendingNextPlayer === null) return;
    const nextIdx = pendingNextPlayer;
    setPendingNextPlayer(null);
    setPhase('resolving');
    setAtArena(false);
    await sleep(820);
    beginTurnForPlayer(nextIdx);
  };

  // Per-turn cast timer countdown (pauses while on home screen, tutorial, setup modal, match intro, concordance, deduction popup, preview banner, or stun strike intro is open)
  useEffect(() => {
    if (
      screen !== 'match' ||
      tutorialActive ||
      !matchStarted ||
      setupOpen ||
      introOpen ||
      concordanceOpen ||
      stunStrikePending ||
      Boolean(deductionOverlay) ||
      Boolean(phenoFlash) ||
      phase !== 'drawing' ||
      winner
    ) {
      return;
    }
    const id = window.setInterval(() => {
      setTurnTimeLeftSec((prev) => {
        if (prev <= 0) return 0;
        const next = Math.max(0, Math.round((prev - 0.1) * 10) / 10);
        return next;
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [
    screen,
    tutorialActive,
    matchStarted,
    setupOpen,
    introOpen,
    concordanceOpen,
    stunStrikePending,
    deductionOverlay,
    phenoFlash,
    phase,
    winner,
  ]);

  const resolveUnopposedIncomingRef = useRef<
    (ctx: CounterContext, options?: { resumeFromHover?: boolean }) => Promise<void>
  >(async () => {});

  // Handle turn / counter timer expiry: auto-prune offending/unpaired sigils until solid and pause on the interactive stability deduction popup until resolved
  useEffect(() => {
    if (
      screen !== 'match' ||
      tutorialActive ||
      !matchStarted ||
      setupOpen ||
      introOpen ||
      stunStrikePending ||
      phase !== 'drawing' ||
      winner ||
      turnTimeLeftSec > 0
    ) {
      return;
    }
    if (timeoutGuardRef.current) return;
    timeoutGuardRef.current = true;
    const seqId = ++timeoutSeqIdRef.current;

    const runTimeoutSequence = async () => {
      let latestReading = readingRef.current;
      if (strokesRef.current.length > 0) {
        const fresh = await runReadNow(strokesRef.current);
        if (fresh) latestReading = fresh;
      }
      if (seqId !== timeoutSeqIdRef.current) return;

      const initialResolved = resolveGlyph(latestReading, movementModeRef.current);
      if (initialResolved.solid && initialResolved.element) {
        void handlePlayCardRef.current(initialResolved);
        return;
      }

      const salvage = salvageGlyphOnTimeout(latestReading, movementModeRef.current);
      const activeCounter = counterContextRef.current;
      const foe: 0 | 1 = activePlayer === 0 ? 1 : 0;

      if (salvage.deductedSlots.length > 0) {
        let prunedStrokes = strokesRef.current;
        for (const item of salvage.deductedSlots) {
          prunedStrokes = removeStrokesInSlot(prunedStrokes, item.slot);
        }
        dispatchStrokeHistory({ type: 'REPLACE_NO_HISTORY', next: prunedStrokes });
        setReading(salvage.salvagedReading);
        setActiveIssueId(null);
      }

      retroAudio.playError();
      setPhase('resolving');
      setPhaseLine(
        salvage.deductedSlots.length > 0
          ? "Time's up! Review pruned sigils & choose"
          : "Time's up! No valid Effector sigil",
      );

      // Pause everything and keep the invalid-glyph popup open until the player clicks a choice
      const choice = await waitForDeductionChoice({
        id: `deduct-${Date.now()}`,
        playerName: fightersRef.current[activePlayer].name,
        opponentName: fightersRef.current[foe].name,
        isCounterMode: Boolean(activeCounter),
        incomingSpellName: activeCounter?.incomingContender.spellName,
        deductedSlots: salvage.deductedSlots,
        lostStabilityPercent: salvage.lostStabilityPercent,
        originalPotentialPercent: salvage.originalPotentialPercent,
        finalStabilityPercent: salvage.salvagedGlyph.stability.totalPercent,
        salvagedSolid: Boolean(salvage.salvagedGlyph.solid && salvage.salvagedGlyph.element),
      });
      if (seqId !== timeoutSeqIdRef.current) return;

      if (choice === 'cast' && salvage.salvagedGlyph.solid && salvage.salvagedGlyph.element) {
        await handlePlayCardRef.current(salvage.salvagedGlyph);
        return;
      }

      dispatchStrokeHistory({ type: 'RESET' });
      setDrawTool('draw');
      setReading(null);
      setActiveIssueId(null);

      // If Counter Draw Time expired or defender yielded -> original spell resolves unopposed!
      if (activeCounter) {
        setPhaseLine('Counter forfeited! Returning to arena…');
        await resolveUnopposedIncomingRef.current(activeCounter, { resumeFromHover: false });
        return;
      }

      setPhaseLine("Time's up! Turn passed");
      beginTurnForPlayer(foe);
    };

    void runTimeoutSequence();
  }, [
    activePlayer,
    beginTurnForPlayer,
    introOpen,
    matchStarted,
    phase,
    runReadNow,
    screen,
    setupOpen,
    stunStrikePending,
    tutorialActive,
    turnTimeLeftSec,
    waitForDeductionChoice,
    winner,
  ]);

  const erectStationaryWall = useCallback(
    (casterIdx: 0 | 1, contender: ClashContender, overrideHp?: number) => {
      const wallGain = overrideHp ?? contender.wallStrength;
      if (wallGain <= 0) return;
      const elVis = ELEMENT_VISUALS[contender.element];
      const storedContender: ClashContender = {
        ...contender,
        mode: 'STATIONARY',
        wallStrength: wallGain,
      };
      setFighters((prev) => {
        const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
        next[casterIdx] = {
          ...next[casterIdx],
          wardShield: wallGain,
          activeWall: {
            element: contender.element,
            form: contender.stage1Form,
            stage2Form: contender.stage2Form,
            name: contender.spellName,
            hp: wallGain,
            maxHp: wallGain,
            turnsRemaining: 2,
            contender: storedContender,
          },
        };
        return next;
      });
      pushFloatingText(
        casterIdx,
        `GUARD PWR ${contender.baseClashPower}`,
        elVis.primaryColor,
      );
    },
    [pushFloatingText],
  );

  const finishTurnOrGameOver = useCallback((nextPlayerIdx: 0 | 1) => {
    setActionVisual(null);
    setClashVisual(null);
    setHideCharacters(false);
    setCounterContext(null);
    counterContextRef.current = null;
    setCardSlamming(false);

    if (tutorialActiveRef.current) {
      if (tutorialPracticeCastingRef.current) {
        tutorialPracticeCastingRef.current = false;
        setTutorialPracticeCasting(false);
        setTutorialReadyToPlay(false);
        consecutiveWallCastsRef.current = 0;
        setFighters((prev) => [
          {
            ...prev[0],
            hp: prev[0].maxHp,
            statuses: [],
            pendingStunSec: 0,
            activeWall: null,
            wardShield: 0,
            wallStreak: 0,
          },
          {
            ...prev[1],
            hp: prev[1].maxHp,
            statuses: [],
            pendingStunSec: 0,
            activeWall: null,
            wardShield: 0,
            wallStreak: 0,
          },
        ]);
        const preservedStrokes = [...tutorialPreservedStrokesRef.current];
        const preservedMode = tutorialPreservedModeRef.current;
        dispatchStrokeHistory({ type: 'REPLACE_NO_HISTORY', next: preservedStrokes });
        setMovementMode(preservedMode);
        setDrawTool('draw');
        setActiveIssueId(null);
        setActivePlayer(0);
        setAtArena(false);
        setPhase('drawing');
        setPhaseLine('Spell tested! Your drawn card was preserved for the next lesson.');
        void runReadNow(preservedStrokes);
        retroAudio.playWard();
        setTutorialSubStage('complete');
        setTutorialSlideIndex(0);
        return;
      }

      retroAudio.playVictory();
      setTutorialClashStage('done');
      setTutorialClashOutcome(tutorialClashOutcomeRef.current ?? 'win');
      setTutorialBeatIndex(TUTORIAL_BEATS.length - 1);
      setTutorialSubStage('intro');
      setTutorialSlideIndex(0);
      setPhase('awaiting-next');
      setPhaseLine('Apprenticeship Complete!');
      return;
    }

    const updated = fightersRef.current;
    if (updated[0].hp <= 0 || updated[1].hp <= 0) {
      const champ = updated[0].hp > 0 ? updated[0] : updated[1];
      retroAudio.playVictory();
      setWinner(champ);
      setPhase('gameover');
      return;
    }

    setPendingNextPlayer(nextPlayerIdx);
    setPhase('awaiting-next');
    setPhaseLine(`Ready for ${fightersRef.current[nextPlayerIdx].name}'s turn`);
  }, [runReadNow]);

  const deliverProjectileImpact = useCallback(
    async (
      casterIdx: 0 | 1,
      targetIdx: 0 | 1,
      contender: ClashContender,
      assembly: AssemblyResult,
      options: {
        damageMult: number;
        effectMult: number;
        surged: boolean;
        breachedWall: boolean;
        resumeFromHover?: boolean;
      },
    ) => {
      const el = contender.element;
      const elVis = ELEMENT_VISUALS[el];
      const stage1Form = contender.stage1Form;
      const stage2Form = contender.stage2Form;
      const primary = assembly.phenomena[0];
      const dir: 1 | -1 = casterIdx === 0 ? 1 : -1;

      let effectiveDamageMult = options.damageMult;
      let effectiveEffectMult = options.effectMult;
      let effectiveSurged = options.surged;
      let effectiveBreached = options.breachedWall;

      // Unified Standing Stationary Phenomenon Clash:
      // Any Stationary phenomenon already guarding targetIdx clashes through the exact same
      // Element + Form + x1.35 Fortification system and breaks immediately after blocking one spell!
      const standingWall = fightersRef.current[targetIdx].activeWall;
      if (standingWall && !effectiveBreached) {
        const wallContender: ClashContender = standingWall.contender ?? {
          casterId: targetIdx,
          casterName: fightersRef.current[targetIdx].name,
          spellName: standingWall.name,
          element: standingWall.element,
          mode: 'STATIONARY',
          stage1Form: standingWall.form,
          stage2Form: standingWall.stage2Form,
          baseClashPower: Math.max(18, standingWall.hp),
          hitDamage: 0,
          wallStrength: standingWall.hp,
          stabilityPercent: 70,
          statusPayloads: [],
          penetration: 1,
          durationSec: 2.4,
          stage1Blueprint: primary.blueprint,
          stage2Blueprint: null,
        };

        const standingResolution = resolvePhenomenonClash(contender, wallContender, {
          standingWallSingleBlock: true,
        });
        const clashId = `standing-clash-${Date.now()}`;

        // Cut via shutter-wipe into Clash Cinema with both 3D wizards visible in the arena
        await playSceneCut('WALL CLASH!', elVis.primaryColor, () => {
          setActivePlayer(casterIdx);
          setHideCharacters(false);
          setPhase('resolving');
          setActionVisual(null);
          setClashVisual({
            id: clashId,
            incoming: contender,
            counter: wallContender,
            resolution: standingResolution,
            phase: 'counter-manifest',
          });
        });
        retroAudio.playConjure();
        await sleep(620);

        setClashVisual({
          id: clashId,
          incoming: contender,
          counter: wallContender,
          resolution: standingResolution,
          phase: 'incoming-approach',
        });
        retroAudio.playCast();
        await sleep(660);

        setClashVisual({
          id: clashId,
          incoming: contender,
          counter: wallContender,
          resolution: standingResolution,
          phase: 'clash-lock',
        });
        retroAudio.playClashLock();
        triggerCameraShake('heavy');
        await sleep(1180);

        // Single-block rule: Standing Stationary phenomenon breaks whether it nullifies or is breached
        setFighters((prev) => {
          const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
          next[targetIdx] = { ...next[targetIdx], activeWall: null, wardShield: 0 };
          return next;
        });

        if (standingResolution.outcome === 'COUNTER_WALL_NULLIFY') {
          setClashVisual({
            id: clashId,
            incoming: contender,
            counter: wallContender,
            resolution: standingResolution,
            phase: 'resolve-nullify',
          });
          setWizardReaction(targetIdx, 'idle');
          retroAudio.playClashNullify();
          retroAudio.playShatter();
          await sleep(1050);
          await playSceneCut('BLOCKED!', '#1e3a8a', () => {
            setClashVisual(null);
            setActivePlayer(casterIdx);
            setHideCharacters(false);
          });
          pushFloatingText(targetIdx, 'BLOCKED · SHATTERED', '#1e3a8a');
          await sleep(650);
          return;
        }

        // Projectile breached the Standing Stationary phenomenon -> NO Power Surge boost (1.0x base)
        setClashVisual({
          id: clashId,
          incoming: contender,
          counter: wallContender,
          resolution: standingResolution,
          phase: 'resolve-breach',
        });
        retroAudio.playShatter();
        triggerCameraShake('heavy');
        await sleep(920);

        await playSceneCut('WALL BREACHED!', elVis.primaryColor, () => {
          setClashVisual(null);
          setActivePlayer(casterIdx);
          setHideCharacters(false);
        });

        effectiveDamageMult = 1.0;
        effectiveEffectMult = 1.0;
        effectiveSurged = false;
        effectiveBreached = true;
      }

      // Ironclad wall break guarantee: a breached wall can NEVER stay standing in the Getting Hit Scene
      if (effectiveBreached) {
        setFighters((prev) => {
          if (!prev[targetIdx].activeWall && prev[targetIdx].wardShield === 0) return prev;
          const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
          next[targetIdx] = { ...next[targetIdx], activeWall: null, wardShield: 0 };
          return next;
        });
      }

      // Frame the struck wizard at the edge while the winning projectile strikes from center-screen
      setActivePlayer(casterIdx);
      setHideCharacters(false);
      setPhase('resolving');

      const impactActionId = `impact-${Date.now()}`;
      if (options.resumeFromHover && !standingWall) {
        // Smoothly unpause the projectile from its exact mid-screen hover position straight into the defender
        setActionVisual((prev) =>
          prev
            ? { ...prev, phase: 'resuming-impact', surged: effectiveSurged }
            : {
                id: impactActionId,
                caster: casterIdx,
                target: targetIdx,
                element: el,
                mode: 'PROJECTILE',
                stage1Form,
                stage2Form,
                phase: 'resuming-impact',
                recoilOffset: 0,
                surged: effectiveSurged,
                strokes: contender.strokes,
              },
        );
        await sleep(ARENA_RESUME_MS);
      } else {
        // Coming straight out of a Clash Cutscene: streak from mid-runway into the losing wizard
        setActionVisual({
          id: impactActionId,
          caster: casterIdx,
          target: targetIdx,
          element: el,
          mode: 'PROJECTILE',
          stage1Form,
          stage2Form,
          phase: 'resuming-impact',
          recoilOffset: 0,
          surged: effectiveSurged,
          strokes: contender.strokes,
        });
        await sleep(ARENA_RESUME_MS + 20);
      }

      let stage1Dealt = 0;
      const targetState = fightersRef.current[targetIdx];
      const targetEntity: CombatEntity = {
        id: targetIdx,
        name: targetState.name,
        hp: targetState.hp,
        maxHp: targetState.maxHp,
        position: { x: 300 * dir, y: 0, z: 0 },
        statuses: [...targetState.statuses],
        applyDamage(amount) {
          stage1Dealt = Math.max(0, amount);
        },
        attachStatusEffect() {},
      };

      const overlapRes = primary.handleEntityOverlap(targetEntity, effectiveDamageMult);
      const spawnedStage2 = overlapRes.spawnedStage2;

      // Scale applied status effects when Power Surge is active (Projectile vs Projectile win)
      const scaledStatuses = overlapRes.appliedStatuses.map((st) =>
        effectiveEffectMult > 1
          ? {
              ...st,
              tickDamage: Math.max(1, Math.round(st.tickDamage * effectiveEffectMult)),
              durationTicks: Math.round(st.durationTicks * 1.25),
              remainingTicks: Math.round(st.durationTicks * 1.25),
            }
          : st,
      );

      const primaryDurTicks =
        scaledStatuses[0]?.durationTicks ?? primary.blueprint.lifetimeTicks ?? 24;
      const stage1StunSec = computeElementStunPenaltySec(el, primaryDurTicks, {
        boosted: effectiveSurged,
        scale: 1.0,
        castTimeSec: matchSettingsRef.current.castTimeSec,
      });

      setFighters((prev) => {
        const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
        const def = { ...next[targetIdx], statuses: [...next[targetIdx].statuses] };
        const finalDmg = Math.max(0, overlapRes.hitDamage);
        stage1Dealt = finalDmg;
        def.hp = Math.max(0, def.hp - finalDmg);
        if (stage1StunSec > 0 && finalDmg > 0) {
          def.pendingStunSec += stage1StunSec;
        }
        if (finalDmg > 0) {
          // A wall that failed to stop the phenomenon must never remain standing
          def.activeWall = null;
          def.wardShield = 0;
          for (const st of scaledStatuses) {
            def.statuses.push(st);
          }
        }
        next[targetIdx] = def;
        return next;
      });

      setActionVisual((prev) => (prev ? { ...prev, phase: 'impact' } : null));
      retroAudio.playImpact();
      setFlashArena(stage1Dealt > 0);
      if (stage1Dealt > 0) {
        window.setTimeout(() => setFlashArena(false), 260);
      }
      triggerCameraShake(
        effectiveSurged ||
          (stage1Dealt > 0 &&
            (el === 'EARTH' || el === 'AIR' || stage1Form === 'compress' || stage1Form === 'condense'))
          ? 'heavy'
          : 'normal',
      );

      if (effectiveSurged) {
        pushFloatingText(targetIdx, 'SURGE +35%!', '#d97706');
      } else if (effectiveBreached) {
        pushFloatingText(targetIdx, 'BREACHED!', '#1e3a8a');
      }
      if (stage1Dealt > 0) {
        triggerHit(targetIdx, 760);
        pushFloatingText(targetIdx, `-${stage1Dealt}`, elVis.primaryColor);
        queueEffectTexts(targetIdx, scaledStatuses, stage1StunSec, effectiveSurged);
        await playElementalReaction(targetIdx, el, stage1StunSec, effectiveSurged);
      } else {
        setWizardReaction(targetIdx, 'idle');
        pushFloatingText(targetIdx, 'BLOCKED', '#1e3a8a');
        await sleep(760);
        setHitPlayer(null);
        return;
      }
      setHitPlayer(null);

      // Whirl sustains a longer wave surge with continuous wave damage pulses
      if (stage1Form === 'whirl') {
        setActionVisual((prev) => (prev ? { ...prev, phase: 'wave-sustain' } : null));
        const waveTickDmg = Math.max(
          2,
          Math.round(primary.blueprint.baseHitDamage * 0.45 * effectiveDamageMult),
        );
        for (let w = 0; w < 2; w++) {
          await sleep(820);
          setFighters((prev) => {
            const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
            const def = { ...next[targetIdx] };
            def.hp = Math.max(0, def.hp - waveTickDmg);
            next[targetIdx] = def;
            return next;
          });
          retroAudio.playImpact();
          triggerCameraShake('normal');
          triggerHit(targetIdx, 640);
          setWizardReaction(
            targetIdx,
            el === 'FIRE'
              ? 'burn-flail'
              : el === 'WATER'
                ? 'soaked-shiver'
                : el === 'AIR'
                  ? 'wind-pushback'
                  : 'hit-stagger',
            effectiveSurged ? 'boosted' : 'normal',
            740,
          );
          pushFloatingText(targetIdx, `-${waveTickDmg} WAVE`, elVis.secondaryColor);
        }
        await sleep(700);
      }

      if (spawnedStage2 && stage2Form) {
        // 1. Materialize Stage 2 slightly in front of target & fly forward BEFORE dealing damage!
        retroAudio.playConjure();
        showTransientCaption(`Stage 2 · ${spawnedStage2.blueprint.name}`, 1200);
        setActionVisual((prev) =>
          prev
            ? { ...prev, phase: 'stage2-approach', surged: effectiveSurged }
            : {
                id: `stage2-${Date.now()}`,
                caster: casterIdx,
                target: targetIdx,
                element: el,
                mode: 'PROJECTILE',
                stage1Form,
                stage2Form,
                phase: 'stage2-approach',
                recoilOffset: 0,
                surged: effectiveSurged,
              },
        );
        await sleep(220);
        retroAudio.playCast();
        await sleep(320);

        // 2. Impact! Deal Stage 2 damage & trigger hit reactions right as the flying shape connects
        retroAudio.playStage2();
        setActionVisual((prev) => (prev ? { ...prev, phase: 'stage2' } : null));

        const s2Raw = Math.max(
          1,
          Math.round(spawnedStage2.blueprint.baseHitDamage * effectiveDamageMult),
        );
        const s2Statuses = spawnedStage2.blueprint.statusPayloads.map((st) =>
          effectiveEffectMult > 1
            ? {
                ...st,
                tickDamage: Math.max(1, Math.round(st.tickDamage * effectiveEffectMult)),
                durationTicks: Math.round(st.durationTicks * 1.25),
              }
            : st,
        );
        const s2DurTicks = s2Statuses[0]?.durationTicks ?? spawnedStage2.blueprint.lifetimeTicks ?? 24;
        const s2StunSec = computeElementStunPenaltySec(el, s2DurTicks, {
          boosted: effectiveSurged,
          scale: 0.5,
          castTimeSec: matchSettingsRef.current.castTimeSec,
        });

        setFighters((prev) => {
          const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
          const def = { ...next[targetIdx], statuses: [...next[targetIdx].statuses] };
          def.hp = Math.max(0, def.hp - s2Raw);
          if (s2StunSec > 0 && s2Raw > 0) {
            def.pendingStunSec += s2StunSec;
          }
          if (s2Raw > 0) {
            for (const st of s2Statuses) {
              def.statuses.push({ ...st, remainingTicks: st.durationTicks, elapsedTicks: 0 });
            }
          }
          next[targetIdx] = def;
          return next;
        });

        setFlashArena(true);
        window.setTimeout(() => setFlashArena(false), 260);
        triggerCameraShake('heavy');
        triggerHit(targetIdx, 760);
        pushFloatingText(targetIdx, `-${s2Raw} STAGE 2`, elVis.secondaryColor);
        queueEffectTexts(targetIdx, s2Statuses, s2StunSec, effectiveSurged);
        await playElementalReaction(targetIdx, el, s2StunSec, effectiveSurged);
        setHitPlayer(null);
      }

      // Clear the spell phenomenon sprite now that direct, Whirl, and Stage 2 hits have landed
      setActionVisual(null);

      tickStatusesForFighter(
        targetIdx,
        stage1Form === 'whirl' ? GAME_TICK_CONFIG.TICK_HZ * 2 : GAME_TICK_CONFIG.TICK_HZ,
      );
      await sleep(850);

      // All direct, wave, Stage 2, and DOT damage is now dealt — end active status effects & animations cleanly
      setFighters((prev) => {
        const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
        next[targetIdx] = { ...next[targetIdx], statuses: [] };
        return next;
      });
      setWizardReaction(targetIdx, 'idle');
      setHitPlayer(null);
    },
    [
      playElementalReaction,
      playSceneCut,
      pushFloatingText,
      queueEffectTexts,
      setWizardReaction,
      showTransientCaption,
      tickStatusesForFighter,
      triggerCameraShake,
      triggerHit,
    ],
  );

  const resolveUnopposedIncoming = useCallback(
    async (ctx: CounterContext, options?: { resumeFromHover?: boolean }) => {
      const resumeFromHover = Boolean(options?.resumeFromHover);
      setCounterContext(null);
      setClashVisual(null);
      setActivePlayer(ctx.attackerIdx);
      setHideCharacters(false);
      setAtArena(true);
      setPhase('resolving');
      if (!resumeFromHover) {
        await sleep(450);
      }

      if (ctx.incomingContender.mode === 'STATIONARY') {
        retroAudio.playWard();
        erectStationaryWall(ctx.attackerIdx, ctx.incomingContender);
        showTransientCaption(`${ctx.incomingContender.spellName} erected!`, 1250);
        setActionVisual({
          id: `wall-${Date.now()}`,
          caster: ctx.attackerIdx,
          target: ctx.defenderIdx,
          element: ctx.incomingContender.element,
          mode: 'STATIONARY',
          stage1Form: ctx.incomingContender.stage1Form,
          stage2Form: ctx.incomingContender.stage2Form,
          phase: 'stationary-pulse',
          recoilOffset: 0,
          strokes: ctx.incomingContender.strokes,
        });
        await sleep(1250);
      } else {
        await deliverProjectileImpact(
          ctx.attackerIdx,
          ctx.defenderIdx,
          ctx.incomingContender,
          ctx.incomingAssembly,
          {
            damageMult: 1.0,
            effectMult: 1.0,
            surged: false,
            breachedWall: false,
            resumeFromHover,
          },
        );
      }

      finishTurnOrGameOver(ctx.defenderIdx);
    },
    [deliverProjectileImpact, erectStationaryWall, finishTurnOrGameOver, showTransientCaption],
  );

  resolveUnopposedIncomingRef.current = resolveUnopposedIncoming;

  const handlePlayCard = async (forcedGlyph?: ResolvedGlyph) => {
    if (!forcedGlyph && phase !== 'drawing') return;

    let resolved: ResolvedGlyph;
    if (forcedGlyph) {
      resolved = forcedGlyph;
    } else {
      let latestReading = reading;
      if (strokes.length > 0 && (!reading || lastRecognizedStrokesRef.current !== strokes)) {
        latestReading = await runReadNow(strokes);
      }
      resolved = resolveGlyph(latestReading, movementMode);
    }

    if (!resolved.solid || !resolved.element) {
      retroAudio.playError();
      setCardShaking(true);
      const topIssue = resolved.blockingErrors[0] ?? resolved.issues[0] ?? null;
      if (topIssue) {
        setActiveIssueId(topIssue.id);
        setErrorToast({
          issue: topIssue,
          totalCount: resolved.issues.length,
          triggerKey: Date.now(),
        });
      }
      window.setTimeout(() => setCardShaking(false), 340);
      return;
    }

    const activeCounter = counterContextRef.current;
    const isTutorialPractice = tutorialActiveRef.current && !activeCounter;
    const me: 0 | 1 = activePlayer;
    const foe: 0 | 1 = me === 0 ? 1 : 0;
    const dir: 1 | -1 = me === 0 ? 1 : -1;
    const el = resolved.element;
    const elVis = ELEMENT_VISUALS[el];

    if (isTutorialPractice) {
      tutorialPreservedStrokesRef.current = [...strokesRef.current];
      tutorialPreservedModeRef.current = movementModeRef.current;
      setTutorialStampsFocus(false);
      setTutorialReadyToPlay(false);
      setTutorialPracticeCasting(true);
      tutorialPracticeCastingRef.current = true;
    } else if (tutorialActiveRef.current && activeCounter) {
      setTutorialClashStage('resolving');
    }
    setActiveIssueId(null);
    setPhase('playing');
    setPhaseLine(activeCounter ? 'Playing counter card…' : 'Playing spell card…');

    // Roll Staged Stability immediately so CardPlayScene can morph, slam, and shatter on impact if unstable
    // (card breaking is disabled in the tutorial until Stability is introduced)
    const basis = createSideViewBasis(dir);
    const attempt = attemptCast(
      resolved,
      { x: 0, y: 0, z: 0 },
      { x: 300 * dir, y: 0, z: 0 },
      basis,
      { disableBreak: tutorialCardBreakingDisabledRef.current },
    );

    // Instability shatter -> Morph -> Tabletop Slam -> Impact Shatter right on the playmat!
    if (!attempt.succeeded || !attempt.assembly) {
      setPhaseLine('Unstable glyph shattered!');
      const fallbackName = `${elVis.name} ${
        resolved.forms.first
          ? FORM_SPECS[resolved.forms.first].displayLabel
          : resolved.movementMode === 'STATIONARY'
            ? 'Ward'
            : 'Bolt'
      }`;
      await waitForPhenoFlashDismiss({
        id: `shatter-${Date.now()}`,
        casterSeat: me,
        originFace: 'draft-front',
        shattered: true,
        breakReason: `Roll ${attempt.roll.toFixed(1)} > ${attempt.requiredStability}% (${resolved.stability.stageLabel})`,
        casterName: fightersRef.current[me].name,
        opponentName: fightersRef.current[foe].name,
        spellName: fallbackName,
        element: el,
        mode: resolved.movementMode,
        isWall: resolved.movementMode === 'STATIONARY',
        wallStrength: 0,
        clashPower: 0,
        isCounter: Boolean(activeCounter),
        stage1Form: resolved.forms.first ?? 'base',
        stage2Form: resolved.forms.last,
        totalDamage: 0,
        statusLabel: 'Instability Failure',
        penetration: 0,
        durationSec: 0,
        roll: attempt.roll,
        requiredStability: attempt.requiredStability,
        strokes: [...strokesRef.current],
      });

      if (isTutorialPractice) {
        const preservedStrokes = [...tutorialPreservedStrokesRef.current];
        const preservedMode = tutorialPreservedModeRef.current;
        setCardBreaking(false);
        setCardSlamming(false);
        setBreakReason(null);
        tutorialPracticeCastingRef.current = false;
        setTutorialPracticeCasting(false);
        dispatchStrokeHistory({ type: 'REPLACE_NO_HISTORY', next: preservedStrokes });
        setMovementMode(preservedMode);
        setDrawTool('draw');
        setActiveIssueId(null);
        void runReadNow(preservedStrokes);
        timeoutGuardRef.current = false;
        setPhase('drawing');
        setTutorialReadyToPlay(true);
        setPhaseLine(
          'Instability broke the card! Your sigils were preserved — tap Play Card to try again.',
        );
        return;
      }

      if (!tutorialActiveRef.current && turnTimeLeftSecRef.current <= 0) {
        if (activeCounter) {
          setCardBreaking(false);
          setCardSlamming(false);
          setBreakReason(null);
          await resolveUnopposedIncoming(activeCounter);
          return;
        }
        beginTurnForPlayer(foe);
        return;
      }

      setCardBreaking(false);
      setCardSlamming(false);
      setBreakReason(null);
      dispatchStrokeHistory({ type: 'RESET' });
      setDrawTool('draw');
      setReading(null);
      setActiveIssueId(null);
      timeoutGuardRef.current = false;
      setPhase('drawing');
      if (tutorialActiveRef.current && activeCounter) {
        setTutorialClashStage('counter-draw');
      }
      setPhaseLine(
        activeCounter
          ? tutorialActiveRef.current
            ? 'Counter shattered! Draw again or tap Show Me Water Counter'
            : 'Counter shattered! Redraw before time runs out'
          : 'Card shattered! Draw again to retry',
      );
      return;
    }

    const assembly = attempt.assembly;
    const { phenomena, casterRecoilImpulse, blueprintSummary } = assembly;
    const primary = phenomena[0];
    const stage1Form: FormKey =
      primary.blueprint.shape.formKey === 'base' ? 'dash' : primary.blueprint.shape.formKey;
    const stage2Form: FormKey | null =
      blueprintSummary.stage2 && blueprintSummary.stage2.shape.formKey !== 'base'
        ? blueprintSummary.stage2.shape.formKey
        : null;
    let contender = buildClashContender(me, fightersRef.current[me].name, resolved, assembly);

    // Shared Anti-Stall Wall Fatigue (-25% on 2nd wall) & Overload Backlash (3rd wall or 4 consecutive walls across match)
    const wallPolicy = evaluateWallStreakPolicy({
      movementMode: resolved.movementMode,
      currentWallStreak: fightersRef.current[me].wallStreak,
      currentGlobalWallCasts: consecutiveWallCastsRef.current,
      contender,
      castTimeSec: matchSettingsRef.current.castTimeSec,
    });
    const castStrokes = [...strokesRef.current];
    contender = { ...wallPolicy.adjustedContender, strokes: castStrokes };
    consecutiveWallCastsRef.current = wallPolicy.nextGlobalWallCasts;
    setFighters((prev) => {
      const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
      next[me] = { ...next[me], wallStreak: wallPolicy.nextWallStreak };
      return next;
    });

    // Anti-Stall Overload Backlash: spamming 3+ walls in a row (or 4 walls match-wide without any projectile)
    // shatters ALL standing barriers, deals piercing Overload DMG + bracket-scaled Stun, and forces combat back into motion!
    if (wallPolicy.wallOverloadTriggered && !activeCounter && !isTutorialPractice) {
      const overloadDmg = wallPolicy.overloadDamage;
      const overloadStun = wallPolicy.overloadStunSec;
      setHideCharacters(false);
      setPhase('resolving');
      setAtArena(true);
      await sleep(550);
      retroAudio.playShatter();
      triggerCameraShake('heavy');
      setFighters((prev) => {
        const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
        next[0] = { ...next[0], activeWall: null, wardShield: 0, wallStreak: 0 };
        next[1] = { ...next[1], activeWall: null, wardShield: 0, wallStreak: 0 };
        next[me] = {
          ...next[me],
          hp: Math.max(0, next[me].hp - overloadDmg),
          pendingStunSec: next[me].pendingStunSec + overloadStun,
        };
        return next;
      });
      showTransientCaption(
        `WALL OVERLOAD! All barriers shatter (-${overloadDmg} HP · -${formatSecondsShort(overloadStun)} Stun)`,
        1800,
      );
      pushFloatingText(me, `-${overloadDmg} OVERLOAD!`, '#d62828');
      await sleep(1650);
      finishTurnOrGameOver(foe);
      return;
    }

    const previewBaseDur =
      primary.blueprint.statusPayloads[0]?.durationTicks ?? primary.blueprint.lifetimeTicks ?? 24;
    const previewStunSec = blueprintSummary.isWall
      ? 0
      : computeElementStunPenaltySec(el, previewBaseDur, {
          castTimeSec: matchSettingsRef.current.castTimeSec,
        });
    const baseStatusText =
      primary.blueprint.statusPayloads.map((st) => st.label.split(' ')[0]).join(' + ') ||
      elVis.name;
    const flashStatusLabel =
      previewStunSec > 0
        ? `${baseStatusText} (-${formatSecondsShort(previewStunSec)})`
        : baseStatusText;

    // ═══════════════════════════════════════════════════════════
    // BRANCH A: DEFENDER COUNTER-CAST -> CHARACTER-FREE CLASH CINEMA
    // ═══════════════════════════════════════════════════════════
    if (activeCounter) {
      const resolution = resolvePhenomenonClash(activeCounter.incomingContender, contender);
      if (tutorialActiveRef.current) {
        if (
          resolution.outcome === 'COUNTER_OVERPOWER' ||
          resolution.outcome === 'COUNTER_BREACH'
        ) {
          tutorialClashOutcomeRef.current = 'win';
        } else if (
          resolution.outcome === 'INCOMING_OVERPOWER' ||
          resolution.outcome === 'INCOMING_BREACH'
        ) {
          tutorialClashOutcomeRef.current = 'loss';
        } else {
          tutorialClashOutcomeRef.current = 'nullify';
        }
      }

      // Card-Playing Scene (Morph -> Tabletop Slam -> Zoom Close-Up Preview -> Swipe to Unleash)
      setPhase('casting');
      await waitForPhenoFlashDismiss({
        id: `flash-ctr-${Date.now()}`,
        casterSeat: me,
        originFace: 'draft-front',
        casterName: fightersRef.current[me].name,
        spellName: blueprintSummary.spellName,
        element: el,
        mode: resolved.movementMode,
        isWall: blueprintSummary.isWall,
        wallStrength: blueprintSummary.wallStrength,
        clashPower: contender.baseClashPower,
        isCounter: true,
        stage1Form,
        stage2Form,
        totalDamage: blueprintSummary.totalExpectedHitDamage,
        statusLabel: flashStatusLabel,
        penetration: primary.blueprint.shape.penetrationCount,
        durationSec: primary.blueprint.lifetimeTicks / 10,
        roll: attempt.roll,
        requiredStability: attempt.requiredStability,
        strokes: [...strokesRef.current],
      });

      // Pan to Arena with both 3D wizards visible for Clash Cinema
      setHideCharacters(false);
      setActionVisual(null);
      setAtArena(true);
      await sleep(420);

      const clashId = `clash-${Date.now()}`;

      // Step 1: Cut cleanly into Clash Cinema where the Counter manifests first
      await playSceneCut('COUNTER CLASH!', elVis.primaryColor, () => {
        setHideCharacters(false);
        setActionVisual(null);
        setClashVisual({
          id: clashId,
          incoming: activeCounter.incomingContender,
          counter: contender,
          resolution,
          phase: 'counter-manifest',
        });
      });
      retroAudio.playConjure();
      await sleep(1200);

      // Step 2: Incoming phenomenon continues into the Counter phenomenon to clash
      retroAudio.playCast();
      setClashVisual((prev) => (prev ? { ...prev, phase: 'incoming-approach' } : null));
      await sleep(780);

      // Step 3: Clash Lock + Interaction Readout Banner (even Dual Walls now clash & shockwave!)
      retroAudio.playClashLock();
      triggerCameraShake('heavy');
      setClashVisual((prev) => (prev ? { ...prev, phase: 'clash-lock' } : null));
      await sleep(1450);

      // Step 4: Resolve Collision Outcome
      if (
        resolution.outcome === 'DUAL_WALL_OVERLOAD' ||
        resolution.outcome === 'DUAL_WALL_STANDOFF'
      ) {
        retroAudio.playShatter();
        triggerCameraShake('heavy');
        setClashVisual((prev) => (prev ? { ...prev, phase: 'resolve-nullify' } : null));

        const recoilDmg = resolution.wallRecoilDamage ?? 0;
        const recoilTarget = resolution.wallRecoilTarget ?? 'none';

        setFighters((prev) => {
          const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
          next[activeCounter.attackerIdx] = {
            ...next[activeCounter.attackerIdx],
            activeWall: null,
            wardShield: 0,
          };
          next[activeCounter.defenderIdx] = {
            ...next[activeCounter.defenderIdx],
            activeWall: null,
            wardShield: 0,
          };
          if (recoilDmg > 0) {
            if (recoilTarget === 'incoming' || recoilTarget === 'both') {
              next[activeCounter.attackerIdx] = {
                ...next[activeCounter.attackerIdx],
                hp: Math.max(0, next[activeCounter.attackerIdx].hp - recoilDmg),
              };
            }
            if (recoilTarget === 'counter' || recoilTarget === 'both') {
              next[activeCounter.defenderIdx] = {
                ...next[activeCounter.defenderIdx],
                hp: Math.max(0, next[activeCounter.defenderIdx].hp - recoilDmg),
              };
            }
          }
          return next;
        });

        await sleep(1250);
        await playSceneCut(
          resolution.outcome === 'DUAL_WALL_OVERLOAD' ? 'WALL OVERLOAD!' : 'STANDOFF!',
          '#1e3a8a',
          () => {
            setClashVisual(null);
            setActivePlayer(activeCounter.attackerIdx);
            setHideCharacters(false);
          },
        );
        if (recoilDmg > 0) {
          if (recoilTarget === 'incoming' || recoilTarget === 'both') {
            pushFloatingText(activeCounter.attackerIdx, `-${recoilDmg} WALL SHOCK`, '#d62828');
          }
          if (recoilTarget === 'counter' || recoilTarget === 'both') {
            triggerHit(activeCounter.defenderIdx, 700);
            pushFloatingText(activeCounter.defenderIdx, `-${recoilDmg} WALL SHOCK`, '#d62828');
          }
        }
        await sleep(700);
        finishTurnOrGameOver(activeCounter.defenderIdx);
        return;
      }

      if (
        resolution.outcome === 'MUTUAL_NULLIFY' ||
        resolution.outcome === 'COUNTER_WALL_NULLIFY' ||
        resolution.outcome === 'INCOMING_WALL_NULLIFY'
      ) {
        retroAudio.playClashNullify();
        triggerCameraShake('normal');
        setWizardReaction(activeCounter.attackerIdx, 'idle');
        setWizardReaction(activeCounter.defenderIdx, 'idle');
        setClashVisual((prev) => (prev ? { ...prev, phase: 'resolve-nullify' } : null));

        if (
          resolution.outcome === 'COUNTER_WALL_NULLIFY' ||
          resolution.outcome === 'INCOMING_WALL_NULLIFY'
        ) {
          // 1-hit wall rule: any wall that blocks a spell disintegrates immediately after blocking
          retroAudio.playShatter();
          setFighters((prev) => {
            const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
            const ownerIdx =
              resolution.outcome === 'COUNTER_WALL_NULLIFY'
                ? activeCounter.defenderIdx
                : activeCounter.attackerIdx;
            next[ownerIdx] = { ...next[ownerIdx], activeWall: null, wardShield: 0 };
            return next;
          });
        }

        await sleep(1250);
        // Cut cleanly back to the player who cast the counter
        await playSceneCut(
          resolution.outcome === 'MUTUAL_NULLIFY' ? 'NULLIFIED!' : 'BLOCKED · SHATTERED!',
          '#1e3a8a',
          () => {
            setClashVisual(null);
            setActivePlayer(activeCounter.attackerIdx);
            setHideCharacters(false);
          },
        );
        if (resolution.outcome === 'MUTUAL_NULLIFY') {
          pushFloatingText(activeCounter.defenderIdx, 'NULLIFIED!', '#1e3a8a');
        }
        await sleep(650);
        finishTurnOrGameOver(activeCounter.defenderIdx);
        return;
      }

      if (resolution.outcome === 'INCOMING_OVERPOWER') {
        // Projectile beat Projectile -> POWER SURGE (+35% DMG & stronger status effects)!
        retroAudio.playPowerSurge();
        triggerCameraShake('heavy');
        setClashVisual((prev) => (prev ? { ...prev, phase: 'resolve-surge' } : null));
        await sleep(1050);
        await playSceneCut('POWER SURGE!', '#f59e0b', () => {
          setClashVisual(null);
          setActivePlayer(activeCounter.attackerIdx);
          setHideCharacters(false);
        });
        await deliverProjectileImpact(
          activeCounter.attackerIdx,
          activeCounter.defenderIdx,
          activeCounter.incomingContender,
          activeCounter.incomingAssembly,
          {
            damageMult: resolution.damageMultiplier,
            effectMult: resolution.effectMultiplier,
            surged: true,
            breachedWall: false,
          },
        );
        finishTurnOrGameOver(activeCounter.defenderIdx);
        return;
      }

      if (resolution.outcome === 'INCOMING_BREACH') {
        // Projectile broke through Counter Stationary Wall -> wall SHATTERS, NO BOOST (1.0x base strength)!
        setFighters((prev) => {
          const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
          next[activeCounter.defenderIdx] = {
            ...next[activeCounter.defenderIdx],
            activeWall: null,
            wardShield: 0,
          };
          return next;
        });
        retroAudio.playShatter();
        triggerCameraShake('heavy');
        setClashVisual((prev) => (prev ? { ...prev, phase: 'resolve-breach' } : null));
        await sleep(950);
        await playSceneCut(
          'WALL BREACHED!',
          ELEMENT_VISUALS[activeCounter.incomingContender.element].primaryColor,
          () => {
            setClashVisual(null);
            setActivePlayer(activeCounter.attackerIdx);
            setHideCharacters(false);
          },
        );
        await deliverProjectileImpact(
          activeCounter.attackerIdx,
          activeCounter.defenderIdx,
          activeCounter.incomingContender,
          activeCounter.incomingAssembly,
          {
            damageMult: 1.0,
            effectMult: 1.0,
            surged: false,
            breachedWall: true,
          },
        );
        finishTurnOrGameOver(activeCounter.defenderIdx);
        return;
      }

      if (resolution.outcome === 'COUNTER_OVERPOWER') {
        // Counter Projectile beat Incoming Projectile -> POWER SURGE (+35% DMG & stronger status effects)!
        retroAudio.playPowerSurge();
        triggerCameraShake('heavy');
        setClashVisual((prev) => (prev ? { ...prev, phase: 'resolve-surge' } : null));
        await sleep(1050);
        await playSceneCut('COUNTER SURGE!', '#f59e0b', () => {
          setClashVisual(null);
          setActivePlayer(activeCounter.defenderIdx);
          setHideCharacters(false);
        });
        await deliverProjectileImpact(
          activeCounter.defenderIdx,
          activeCounter.attackerIdx,
          contender,
          assembly,
          {
            damageMult: resolution.damageMultiplier,
            effectMult: resolution.effectMultiplier,
            surged: true,
            breachedWall: false,
          },
        );
        finishTurnOrGameOver(activeCounter.defenderIdx);
        return;
      }

      // COUNTER_BREACH: Counter Projectile smashed through Attacker's Stationary Wall mid-cast -> wall SHATTERS, NO BOOST (1.0x base)!
      setFighters((prev) => {
        const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
        next[activeCounter.attackerIdx] = {
          ...next[activeCounter.attackerIdx],
          activeWall: null,
          wardShield: 0,
        };
        return next;
      });
      retroAudio.playShatter();
      triggerCameraShake('heavy');
      setClashVisual((prev) => (prev ? { ...prev, phase: 'resolve-breach' } : null));
      await sleep(950);
      await playSceneCut('WALL SHATTERED!', elVis.primaryColor, () => {
        setClashVisual(null);
        setActivePlayer(activeCounter.defenderIdx);
        setHideCharacters(false);
      });
      await deliverProjectileImpact(
        activeCounter.defenderIdx,
        activeCounter.attackerIdx,
        contender,
        assembly,
        {
          damageMult: 1.0,
          effectMult: 1.0,
          surged: false,
          breachedWall: true,
        },
      );
      finishTurnOrGameOver(activeCounter.defenderIdx);
      return;
    }

    // ═══════════════════════════════════════════════════════════
    // BRANCH B: INITIAL TURN CAST (PROJECTILE OR STATIONARY WALL)
    // ═══════════════════════════════════════════════════════════
    // Card-Playing Scene (Morph -> Tabletop Slam -> Zoom Close-Up Preview -> Swipe to Unleash)
    setHideCharacters(false);
    setPhase('casting');
    await waitForPhenoFlashDismiss({
      id: `flash-${Date.now()}`,
      casterSeat: me,
      originFace: 'draft-front',
      casterName: fightersRef.current[me].name,
      opponentName: fightersRef.current[foe].name,
      spellName: blueprintSummary.spellName,
      element: el,
      mode: resolved.movementMode,
      isWall: blueprintSummary.isWall,
      wallStrength: blueprintSummary.wallStrength,
      clashPower: contender.baseClashPower,
      isCounter: false,
      stage1Form,
      stage2Form,
      totalDamage: blueprintSummary.totalExpectedHitDamage,
      statusLabel: flashStatusLabel,
      penetration: primary.blueprint.shape.penetrationCount,
      durationSec: primary.blueprint.lifetimeTicks / 10,
      roll: attempt.roll,
      requiredStability: attempt.requiredStability,
      strokes: [...strokesRef.current],
    });

    setAtArena(true);
    await sleep(420);

    const actionId = `act-${Date.now()}`;
    const recoilPx = Math.round(casterRecoilImpulse.x * 0.9);

    // Deliberate Phenomenon Spawning Animation at the active caster's side edge
    setCastingPlayer(me);
    retroAudio.playConjure();
    showTransientCaption(`Conjuring ${blueprintSummary.spellName}…`, 1450);
    setActionVisual({
      id: actionId,
      caster: me,
      target: foe,
      element: el,
      mode: resolved.movementMode,
      stage1Form,
      stage2Form,
      phase: 'spawning',
      recoilOffset: 0,
      strokes: castStrokes,
    });
    await sleep(1500);
    setCastingPlayer(null);

    if (resolved.movementMode === 'STATIONARY') {
      // Hold Stationary Wall in place while giving the opponent a reaction window to Counter & breach mid-cast
      setActionVisual((prev) =>
        prev ? { ...prev, phase: 'stationary-pulse', recoilOffset: recoilPx } : null,
      );
    } else {
      retroAudio.playCast();
      setActionVisual((prev) =>
        prev ? { ...prev, phase: 'launching', recoilOffset: recoilPx } : null,
      );
      await sleep(ARENA_LAUNCH_MS + 40);
      setActionVisual((prev) => (prev ? { ...prev, phase: 'hover', recoilOffset: 0 } : null));
    }

    const incomingCtx: CounterContext = {
      attackerIdx: me,
      defenderIdx: foe,
      incomingContender: contender,
      incomingAssembly: assembly,
    };

    if (isTutorialPractice) {
      // Tutorial practice casts resolve directly without a rival counter prompt, then preserve the drawn card!
      await resolveUnopposedIncoming(incomingCtx, {
        resumeFromHover: resolved.movementMode === 'PROJECTILE',
      });
      return;
    }

    // Open Reaction Window for BOTH Projectile AND Stationary Wall casts!
    setPhase('defending');
    setPhaseLine(`${fightersRef.current[foe].name} can Counter Cast…`);
    const defChoice = await openDefenceWindow(foe, fightersRef.current[foe].name, contender);

    if (defChoice === 'counter') {
      // Transition cleanly back to Drafting Table in Counter Mode for the Defender!
      retroAudio.playToggle();
      clearTurnTimers();
      timeoutGuardRef.current = false;
      const counterSec = matchSettingsRef.current.counterTimeSec;
      setCounterContext(incomingCtx);
      setActionVisual(null);
      setCardSlamming(false);
      setCardBreaking(false);
      setBreakReason(null);
      dispatchStrokeHistory({ type: 'RESET' });
      setMovementMode('PROJECTILE');
      setDrawTool('draw');
      setReading(null);
      setActiveIssueId(null);
      setTimeUpNotice(null);
      setStunStrikePending(false);
      setStunNotice(null);
      setActivePlayer(foe);
      setTurnMaxTimeSec(counterSec);
      setTurnTimeLeftSec(counterSec);
      setPhase('drawing');
      setPhaseLine(`COUNTER MODE · Draw counter in ${counterSec}s`);
      setAtArena(false);
      return;
    }

    // Defender yielded or reaction window expired -> unpause & resolve incoming spell unopposed from its current position
    await resolveUnopposedIncoming(incomingCtx, {
      resumeFromHover: resolved.movementMode === 'PROJECTILE',
    });
  };

  const handleSelectIssue = (issue: GlyphIssue | null) => {
    setActiveIssueId(issue ? issue.id : null);
  };

  const handleJumpToError = useCallback((issue: GlyphIssue) => {
    setActiveIssueId(issue.id);
    setFocusUserTabSeq((n) => n + 1);
    setErrorToast(null);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const target =
          document.getElementById(`issue-item-${issue.id}`) ?? diagnosticsRef.current;
        target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });
  }, []);

  const handleDismissErrorToast = useCallback(() => {
    setErrorToast(null);
  }, []);

  const commitStrokes = useCallback((next: Stroke[]) => {
    dispatchStrokeHistory({ type: 'COMMIT', next });
  }, []);

  const handleUndo = useCallback(() => {
    dispatchStrokeHistory({ type: 'UNDO' });
    setActiveIssueId(null);
  }, []);

  const handleRedo = useCallback(() => {
    dispatchStrokeHistory({ type: 'REDO' });
    setActiveIssueId(null);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        screen !== 'match' ||
        phase !== 'drawing' ||
        setupOpen ||
        introOpen ||
        concordanceOpen ||
        Boolean(deductionOverlay) ||
        Boolean(phenoFlash)
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    screen,
    phase,
    setupOpen,
    introOpen,
    concordanceOpen,
    deductionOverlay,
    phenoFlash,
    handleUndo,
    handleRedo,
  ]);

  const handleStampFromConcordance = useCallback(
    (mlLabel: string) => {
      if (phase !== 'drawing') return;
      const def = SIGIL_TABLE[mlLabel];
      if (!def) return;
      const targetSlots: SlotKey[] =
        def.role === 'effector'
          ? ['C']
          : def.role === 'form'
            ? ['NW', 'NE']
            : [...CARDINAL_SLOTS];

      let next = strokesRef.current;
      for (const slot of targetSlots) {
        next = removeStrokesInSlot(next, slot);
        next = [...next, ...buildStampStrokes(slot, mlLabel)];
      }
      commitStrokes(next);
      setDrawTool('draw');
      setActiveIssueId(null);
      setConcordanceOpen(false);
      retroAudio.playToggle();
    },
    [phase, commitStrokes],
  );

  handlePlayCardRef.current = handlePlayCard;

  const dockLocked =
    phase !== 'drawing' ||
    setupOpen ||
    introOpen ||
    Boolean(deductionOverlay) ||
    Boolean(phenoFlash);
  const timerPct =
    turnMaxTimeSec > 0 ? Math.max(0, Math.min(100, (turnTimeLeftSec / turnMaxTimeSec) * 100)) : 0;
  const timerUrgent = turnTimeLeftSec <= 6 || Boolean(stunNotice);

  return (
    <div
      className={
        screen === 'home' || screen === 'online-hub' || screen === 'online-lobby'
          ? 'min-h-[100svh] w-full bg-white text-[#111]'
          : 'fixed top-0 left-0 right-0 w-full overflow-clip bg-white text-[#111]'
      }
      style={
        screen === 'home' || screen === 'online-hub' || screen === 'online-lobby'
          ? undefined
          : { height: 'var(--app-h, 100%)' }
      }
    >
      {/* Start Match Settings Modal */}
      <MatchSetupModal
        open={setupOpen}
        initialSettings={matchSettings}
        canCancel={screen === 'home' || (matchStarted && !winner)}
        cancelLabel={screen === 'home' ? 'Close' : 'Resume'}
        onStartMatch={handleStartMatch}
        onCancel={() => setSetupOpen(false)}
        onGoHome={screen === 'match' ? handleGoHome : undefined}
      />

      {/* Pre-Match Character Showcase & 3-Second Countdown before Player 1 draws */}
      <MatchIntroOverlay
        open={screen === 'match' && introOpen}
        p1Name={matchSettings.p1Name}
        p2Name={matchSettings.p2Name}
        startingHp={matchSettings.startingHp}
        castTimeSec={matchSettings.castTimeSec}
        onComplete={() => setIntroOpen(false)}
      />

      {/* Dedicated Card-Playing Scene (Morph -> Tabletop Slam -> Zoom Close-Up Preview / Shatter) */}
      <CardPlayScene
        data={screen === 'match' ? phenoFlash : null}
        maxDurationSec={tutorialActive ? 0 : 6}
        onDismiss={handleDismissPhenoFlash}
        onShatterComplete={handleDismissPhenoFlash}
      />

      {/* Timeout Invalid Glyph / Auto-Pruning Stability Deduction Modal (pauses until choice clicked) */}
      <StabilityDeductionOverlay
        data={screen === 'match' ? deductionOverlay : null}
        onResolve={handleResolveDeduction}
      />

      {/* User Error Popup Toast (fades automatically, pauses while held, clicks to scroll to error) */}
      <ErrorToastPopup
        issue={screen === 'match' ? (errorToast?.issue ?? null) : null}
        totalCount={errorToast?.totalCount ?? 0}
        triggerKey={errorToast?.triggerKey ?? 0}
        onJumpToIssue={handleJumpToError}
        onDismiss={handleDismissErrorToast}
      />

      {/* Full-Screen Sigil Concordance Slider */}
      <SigilConcordanceDrawer
        open={concordanceOpen}
        activePlayer={
          screen === 'match'
            ? activePlayer
            : screen === 'online-match' && roomSnapshot
              ? roomSnapshot.mySeat
              : null
        }
        canStampToCard={screen === 'match' && !dockLocked}
        castTimeSec={matchSettings.castTimeSec}
        initialTab={concordanceInitialTab}
        onTabChange={(tab) => {
          setConcordanceActiveTab(tab);
          if (tutorialActive && currentTutorialBeat.id === 'open-clash-matrix' && tab === 'clash') {
            tutorialVisitedClashTabRef.current = true;
          }
        }}
        onClose={() => {
          setConcordanceOpen(false);
          if (tutorialActive && tutorialSubStage === 'task') {
            if (currentTutorialBeat.id === 'open-concordance') {
              retroAudio.playWard();
              enterTutorialBeat(tutorialBeatIndex + 1);
            } else if (
              currentTutorialBeat.id === 'open-clash-matrix' &&
              tutorialVisitedClashTabRef.current
            ) {
              retroAudio.playWard();
              setTutorialSubStage('complete');
              setTutorialSlideIndex(0);
            }
          }
        }}
        onStampSigil={handleStampFromConcordance}
        onSetMovementMode={(mode) => {
          if (screen !== 'match' || phase !== 'drawing') return;
          if (mode !== movementMode) {
            retroAudio.playCardShuffle();
            setMovementMode(mode);
            setModeSwapSeq((n) => n + 1);
          } else {
            retroAudio.playToggle();
          }
          setConcordanceOpen(false);
        }}
        onLaunchTutorial={() => {
          setConcordanceOpen(false);
          handleStartTutorial();
        }}
      />

      {/* Interactive RPG Mentor Tutorial & Focus-Blocking Spotlight Overlay */}
      <TutorialOverlay
        active={screen === 'match' && tutorialActive && !setupOpen}
        beatIndex={tutorialBeatIndex}
        subStage={tutorialSubStage}
        slideIndex={tutorialSlideIndex}
        glyph={glyph}
        concordanceOpen={concordanceOpen}
        concordanceTab={concordanceActiveTab}
        phenoFlashOpen={Boolean(phenoFlash)}
        readyToPlayCard={tutorialReadyToPlay}
        practiceCasting={tutorialPracticeCasting}
        guidedClashStage={tutorialClashStage}
        guidedClashOutcome={tutorialClashOutcome}
        onPrevSlide={handleTutorialPrevSlide}
        onNextSlide={handleTutorialNextSlide}
        onReopenTip={() => {
          setTutorialStampsFocus(false);
          setTutorialSubStage('intro');
          setTutorialSlideIndex(0);
        }}
        onShowMe={handleTutorialShowMe}
        stampsFocusOpen={tutorialStampsFocus}
        onToggleStampsFocus={setTutorialStampsFocus}
        onFinishStartDuel={() => {
          setTutorialActive(false);
          setTutorialStampsFocus(false);
          setTutorialReadyToPlay(false);
          setTutorialPracticeCasting(false);
          tutorialPracticeCastingRef.current = false;
          tutorialPreservedStrokesRef.current = [];
          tutorialPreservedModeRef.current = 'PROJECTILE';
          setTutorialBeatIndex(0);
          setTutorialSubStage('intro');
          setTutorialSlideIndex(0);
          setTutorialClashStage('idle');
          setTutorialClashOutcome(null);
          tutorialClashOutcomeRef.current = null;
          setAtArena(false);
          setSetupOpen(true);
        }}
        onExitHome={handleGoHome}
      />

      {/* Confirm Leave / Reset Modal for Active Local Matches */}
      <ConfirmLeaveModal
        open={localConfirmAction !== null}
        title={localConfirmAction === 'reset' ? 'RESET ACTIVE DUEL?' : 'LEAVE ACTIVE DUEL?'}
        description={
          localConfirmAction === 'reset'
            ? 'Resetting now will clear the current duel progress and open Match Setup.'
            : 'Return to the Home Screen? You can resume your local duel anytime from Home.'
        }
        confirmLabel={localConfirmAction === 'reset' ? 'Reset Match' : 'Go to Home'}
        danger={localConfirmAction === 'reset'}
        onConfirm={() => {
          const act = localConfirmAction;
          setLocalConfirmAction(null);
          if (act === 'reset') {
            handleRestartMatch();
          } else {
            handleGoHome();
          }
        }}
        onCancel={() => setLocalConfirmAction(null)}
      />

      {screen === 'home' ? (
        <HomeScreen
          matchSettings={matchSettings}
          hasActiveMatch={matchStarted && !winner}
          muted={muted}
          isFullscreen={isFullscreen}
          nickname={nickname}
          signedInUser={signedInUser}
          playerProfile={playerProfile}
          authBusy={authBusy}
          onChangeNickname={handleChangeNickname}
          onGoogleSignIn={() => void handleGoogleSignIn()}
          onGoogleSignOut={() => void handleGoogleSignOut()}
          onOpenOnlineHub={() => {
            retroAudio.playToggle();
            setOnlineError(null);
            setScreen('online-hub');
          }}
          onStartSetup={() => {
            retroAudio.playToggle();
            setSetupOpen(true);
          }}
          onQuickPlay={() => handleStartMatch(matchSettings)}
          onStartTutorial={handleStartTutorial}
          onResumeMatch={() => {
            retroAudio.playToggle();
            setScreen('match');
          }}
          onOpenConcordance={() => {
            retroAudio.playToggle();
            setConcordanceInitialTab('all');
            setConcordanceOpen(true);
          }}
          onToggleMute={handleToggleMute}
          onToggleFullscreen={handleToggleFullscreen}
        />
      ) : screen === 'online-hub' ? (
        <OnlineHubScreen
          nickname={nickname}
          signedInUser={signedInUser}
          playerProfile={playerProfile}
          authBusy={authBusy}
          initialJoinCode={initialJoinCode}
          reconnectRoomCode={savedReconnectRoomCode}
          busyAction={onlineBusy}
          errorMessage={onlineError}
          onChangeNickname={handleChangeNickname}
          onGoogleSignIn={() => void handleGoogleSignIn()}
          onGoogleSignOut={() => void handleGoogleSignOut()}
          onCreateRoom={(settings) => void handleCreateOnlineRoom(settings)}
          onJoinRoom={(code) => void handleJoinOnlineRoom(code)}
          onReconnectRoom={() => void handleResumeOnlineRoom()}
          onDismissReconnect={() => {
            clearSavedSession();
            setSavedReconnectRoomCode(null);
          }}
          onBackHome={() => {
            retroAudio.playToggle();
            setScreen('home');
          }}
          onClearError={() => setOnlineError(null)}
        />
      ) : screen === 'online-lobby' && roomSnapshot ? (
        <WaitingLobbyScreen
          snapshot={roomSnapshot}
          connectionState={connectionState}
          noticeMessage={onlineNotice}
          onUpdateSettings={(patch) =>
            mpSocketRef.current?.send({ type: 'lobby:update-settings', settings: patch })
          }
          onToggleReady={(ready) => mpSocketRef.current?.send({ type: 'lobby:set-ready', ready })}
          onStartMatch={() => mpSocketRef.current?.send({ type: 'lobby:start-match' })}
          onKickGuest={() => mpSocketRef.current?.send({ type: 'lobby:kick-guest' })}
          onLeaveLobby={handleLeaveOnlineRoom}
        />
      ) : screen === 'online-match' && roomSnapshot && roomSnapshot.match ? (
        <OnlineDuelView
          snapshot={roomSnapshot}
          socket={mpSocketRef.current!}
          connectionState={connectionState}
          recognizer={recognizerRef.current!}
          recognizerMode={recognizerMode}
          recognizerNote={recognizerNote}
          latestCastReveal={latestCastReveal}
          latestPreviewRelease={latestPreviewRelease}
          castRejectedSeq={castRejectedSeq}
          latestDirectHit={latestDirectHit}
          noticeMessage={onlineNotice}
          muted={muted}
          isFullscreen={isFullscreen}
          onToggleMute={handleToggleMute}
          onToggleFullscreen={handleToggleFullscreen}
          onOpenConcordance={() => {
            retroAudio.playToggle();
            setConcordanceInitialTab('all');
            setConcordanceOpen(true);
          }}
          onLeaveMatch={handleLeaveOnlineRoom}
          onClearNotice={() => setOnlineNotice(null)}
        />
      ) : (
      <div
        className={`scene-pan flex w-[200%] h-full ${
          atArena ? '-translate-x-1/2' : 'translate-x-0'
        }`}
      >
        {/* ══════════════ SCENE 1: DRAFTING TABLE ══════════════ */}
        <section
          ref={draftingScrollRef}
          aria-hidden={atArena}
          className={`flex-none w-1/2 min-w-0 h-full flex flex-col overflow-y-auto overflow-x-clip overscroll-contain transition-colors duration-200 ${
            atArena ? 'pointer-events-none ' : ''
          }${activePlayer === 0 ? 'bg-[#fff2f2]' : 'bg-[#eef5ff]'}`}
        >
          {/* Full-width Active Player Signature Color Bar (P1 Crimson / P2 Cobalt) */}
          <div
            aria-hidden="true"
            className="w-full h-2 shrink-0 transition-colors duration-200"
            style={{ backgroundColor: activePlayer === 0 ? '#d62828' : '#1d4ed8' }}
          />
          <header
            className={`w-full border-b-[3px] transition-opacity duration-150 ${
              phenoFlash ? 'opacity-0 pointer-events-none ' : 'opacity-100 '
            }${
              activePlayer === 0
                ? 'border-[#b91c1c] bg-[#fee2e2]'
                : 'border-[#1d4ed8] bg-[#dbeafe]'
            }`}
          >
            <div className="w-full max-w-6xl mx-auto px-2.5 sm:px-4 py-2 sm:py-2.5 flex items-center justify-between gap-2 sm:gap-4">
              <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
                <button
                  type="button"
                  onClick={requestLocalGoHome}
                  aria-label="Return to Home Screen"
                  title="Return to Home Screen"
                  className={`font-px text-[7px] sm:text-[8px] px-1.5 sm:px-2 py-1.5 sm:py-2 border-2 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    activePlayer === 0
                      ? 'border-[#7f1d1d] bg-[#fff5f5] hover:bg-[#fecaca] text-[#7f1d1d]'
                      : 'border-[#1e3a8a] bg-[#eff6ff] hover:bg-[#bfdbfe] text-[#1e3a8a]'
                  }`}
                >
                  <HomePixelIcon className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Home</span>
                </button>
                <span
                  className={`font-px text-[9.5px] sm:text-[13px] whitespace-nowrap shrink-0 ${
                    activePlayer === 0 ? 'text-[#7f1d1d]' : 'text-[#1e3a8a]'
                  }`}
                >
                  Glyph Mania
                </span>
                <span
                  className={`hidden sm:inline-flex font-px text-[8px] px-2 py-1 text-white border-2 border-[#111] whitespace-nowrap shrink-0 ${
                    activePlayer === 0 ? 'bg-[#d62828]' : 'bg-[#1d4ed8]'
                  }`}
                >
                  {tutorialActive ? 'TUTORIAL' : `P${activePlayer + 1} TURN`}
                </span>
                <span
                  className={`hidden xl:inline text-[17px] font-bold truncate ${
                    activePlayer === 0 ? 'text-[#991b1b]' : 'text-[#1e3a8a]'
                  }`}
                >
                  {fighters[activePlayer].name} · {phaseLine}
                </span>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2.5 text-[16px] tabular-nums shrink-0">
                <div className="hidden md:flex items-center gap-2.5 mr-1 text-[#444]">
                  <span
                    className={
                      activePlayer === 0
                        ? 'font-bold text-[#d62828] underline decoration-2 underline-offset-4'
                        : 'opacity-70'
                    }
                  >
                    P1 {fighters[0].name} {fighters[0].hp} HP
                  </span>
                  <span aria-hidden="true">/</span>
                  <span
                    className={
                      activePlayer === 1
                        ? 'font-bold text-[#1d4ed8] underline decoration-2 underline-offset-4'
                        : 'opacity-70'
                    }
                  >
                    P2 {fighters[1].name} {fighters[1].hp} HP
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleToggleFullscreen}
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                  title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                  className={`font-px text-[7px] sm:text-[8px] px-1.5 sm:px-2 py-1.5 sm:py-2 border-2 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    activePlayer === 0
                      ? 'border-[#7f1d1d] bg-[#fff5f5] hover:bg-[#fecaca] text-[#7f1d1d]'
                      : 'border-[#1e3a8a] bg-[#eff6ff] hover:bg-[#bfdbfe] text-[#1e3a8a]'
                  }`}
                >
                  <FullscreenPixelIcon isFullscreen={isFullscreen} className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">{isFullscreen ? 'Exit Full' : 'Full'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleMute}
                  className={`font-px text-[7px] sm:text-[8px] px-2 sm:px-2.5 py-1.5 sm:py-2 border-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    activePlayer === 0
                      ? 'border-[#7f1d1d] bg-[#fff5f5] hover:bg-[#fecaca] text-[#7f1d1d]'
                      : 'border-[#1e3a8a] bg-[#eff6ff] hover:bg-[#bfdbfe] text-[#1e3a8a]'
                  }`}
                >
                  {muted ? 'SFX Off' : 'SFX On'}
                </button>
                <button
                  type="button"
                  onClick={requestLocalRestart}
                  className={`font-px text-[7px] sm:text-[8px] px-2 sm:px-2.5 py-1.5 sm:py-2 border-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    activePlayer === 0
                      ? 'border-[#7f1d1d] bg-[#fff5f5] hover:bg-[#fecaca] text-[#7f1d1d]'
                      : 'border-[#1e3a8a] bg-[#eff6ff] hover:bg-[#bfdbfe] text-[#1e3a8a]'
                  }`}
                >
                  Reset
                </button>
              </div>
            </div>
          </header>

          <main
            className={`flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 py-2 sm:py-3 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start transition-opacity duration-150 ${
              phenoFlash ? 'opacity-0 pointer-events-none ' : 'opacity-100 '
            }${tutorialActive ? 'pb-60 sm:pb-52' : ''}`}
          >
            <div className="lg:col-span-6 flex flex-col items-center gap-2 sm:gap-3">
              <div className="w-full max-w-[316px] sm:max-w-[348px] flex sm:hidden items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`font-px text-[8px] px-1.5 py-0.5 text-white border-2 border-[#111] shrink-0 ${
                      activePlayer === 0 ? 'bg-[#d62828]' : 'bg-[#1d4ed8]'
                    }`}
                  >
                    P{activePlayer + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <ExpandableText
                      text={fighters[activePlayer].name}
                      className={`font-px text-[10px] leading-snug ${
                        activePlayer === 0 ? 'text-[#b91c1c]' : 'text-[#1d4ed8]'
                      }`}
                    />
                  </div>
                </div>
                <span className="text-[17px] text-[#555] tabular-nums shrink-0 whitespace-nowrap">
                  <strong className="text-[#d62828]">{fighters[0].hp}</strong>
                  {' · '}
                  <strong className="text-[#1d4ed8]">{fighters[1].hp}</strong> HP
                </span>
              </div>

              {/* Counter Mode Intel Banner: shows incoming phenomenon stats while Defender drafts counter */}
              {counterContext && (
                <div
                  className={`w-full max-w-[316px] sm:max-w-[348px] border-[3px] px-3 py-2 ${
                    activePlayer === 0
                      ? 'border-[#b91c1c] bg-[#fee2e2] pixel-shadow-red-sm'
                      : 'border-[#1d4ed8] bg-[#dbeafe] pixel-shadow-blue-sm'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-px text-[8.5px] whitespace-nowrap ${
                        activePlayer === 0 ? 'text-[#b91c1c]' : 'text-[#1d4ed8]'
                      }`}
                    >
                      COUNTER MODE
                    </span>
                    <span className="font-px text-[8px] text-[#111] tabular-nums whitespace-nowrap">
                      PWR {counterContext.incomingContender.baseClashPower}
                      {counterContext.incomingContender.mode === 'STATIONARY' ? ' ×1.35' : ''}
                    </span>
                  </div>
                  <div className="mt-1 flex items-start gap-2 text-[17px] leading-snug text-[#111]">
                    <ElementPixelIcon
                      element={counterContext.incomingContender.element}
                      className="w-4 h-4 shrink-0 mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <ExpandableText
                        text={counterContext.incomingContender.spellName}
                        className="font-bold leading-snug"
                      />
                    </div>
                  </div>
                  <div className="text-[15px] text-[#444] mt-0.5">
                    {ELEMENT_VISUALS[counterContext.incomingContender.element].name} ·{' '}
                    {FORM_SPECS[counterContext.incomingContender.stage1Form].displayLabel} ·{' '}
                    {counterContext.incomingContender.mode === 'STATIONARY'
                      ? 'Stationary Wall (breach with Projectile)'
                      : 'Incoming Projectile'}
                  </div>
                </div>
              )}

              {/* Per-Turn / Counter Cast Timer & Stun Deduction Banner */}
              <div className="w-full max-w-[316px] sm:max-w-[348px]">
                <div
                  className={`relative w-full border-[3px] px-2.5 py-1.5 sm:px-3 sm:py-2 transition-colors ${
                    stunNotice
                      ? 'border-[#d62828] bg-[#fef2f2] animate-stun-timer-hit pixel-shadow-red-sm'
                      : activePlayer === 0
                        ? 'border-[#b91c1c] bg-[#fff5f5] pixel-shadow-red-sm'
                        : timerUrgent
                          ? 'border-[#d62828] bg-[#eff6ff] pixel-shadow-blue-sm'
                          : 'border-[#1d4ed8] bg-[#eff6ff] pixel-shadow-blue-sm'
                  }`}
                >
                  {stunNotice && (
                    <div
                      key={stunNotice.id}
                      role="status"
                      className="animate-stun-deduct-pop pointer-events-none absolute -top-4 right-2 z-20 font-px text-[11px] bg-[#fef2f2] text-[#d62828] border-2 border-[#d62828] px-2.5 py-1 pixel-shadow-sm whitespace-nowrap"
                    >
                      -{formatSecondsShort(stunNotice.amountSec)} STUN
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <DurationPixelIcon className="w-4 h-4 shrink-0" />
                      <span
                        className={`font-px text-[8px] sm:text-[8.5px] whitespace-nowrap ${
                          activePlayer === 0 ? 'text-[#b91c1c]' : 'text-[#1d4ed8]'
                        }`}
                      >
                        {counterContext ? 'COUNTER' : 'CAST TIME'}
                      </span>
                      <button
                        type="button"
                        data-tutorial-target="concordance-btn"
                        onClick={() => {
                          retroAudio.playToggle();
                          if (tutorialActive && currentTutorialBeat.id === 'open-concordance') {
                            tutorialVisitedConcordanceRef.current = true;
                            setConcordanceInitialTab('effector');
                            setConcordanceActiveTab('effector');
                          } else if (
                            tutorialActive &&
                            currentTutorialBeat.id === 'open-clash-matrix'
                          ) {
                            setConcordanceInitialTab('all');
                            setConcordanceActiveTab('all');
                          }
                          setConcordanceOpen(true);
                        }}
                        aria-label="Open Sigil Concordance"
                        title="Sigil Concordance"
                        className={`shrink-0 w-7 h-7 border-2 bg-white active:translate-y-[1px] flex items-center justify-center transition-colors cursor-pointer ${
                          activePlayer === 0
                            ? 'border-[#7f1d1d] hover:bg-[#fee2e2] text-[#7f1d1d]'
                            : 'border-[#1e3a8a] hover:bg-[#dbeafe] text-[#1e3a8a]'
                        }`}
                      >
                        <ConcordanceBookIcon className="w-4 h-4" />
                      </button>
                      {stunNotice && (
                        <span className="font-px text-[7.5px] text-[#d62828] whitespace-nowrap">
                          -{formatSecondsShort(stunNotice.amountSec)}
                        </span>
                      )}
                    </div>

                    <div className="flex items-baseline gap-1 shrink-0 whitespace-nowrap">
                      {tutorialActive ? (
                        <span className="font-px text-[9.5px] sm:text-[10px] text-[#15803d]">
                          NO TIMER
                        </span>
                      ) : (
                        <>
                          <span
                            className={`font-px text-[11px] sm:text-[12px] ${
                              timerUrgent
                                ? 'text-[#d62828]'
                                : activePlayer === 0
                                  ? 'text-[#7f1d1d]'
                                  : 'text-[#1e3a8a]'
                            }`}
                          >
                            {turnTimeLeftSec.toFixed(1)}s
                          </span>
                          <span className="text-[15px] text-[#666]">/ {turnMaxTimeSec}s</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div
                    className={`mt-1.5 h-2.5 w-full border-2 overflow-hidden ${
                      activePlayer === 0
                        ? 'border-[#7f1d1d] bg-[#fee2e2]'
                        : 'border-[#1e3a8a] bg-[#dbeafe]'
                    }`}
                  >
                    <div
                      className="h-full transition-[width] duration-100"
                      style={{
                        width: `${timerPct}%`,
                        backgroundColor: timerUrgent
                          ? '#d62828'
                          : activePlayer === 0
                            ? '#d62828'
                            : '#1d4ed8',
                      }}
                    />
                  </div>

                  {timeUpNotice && (
                    <div
                      role="status"
                      className="mt-1.5 font-px text-[8.5px] text-[#d62828] leading-snug"
                    >
                      {timeUpNotice}
                    </div>
                  )}
                </div>
              </div>

              {/* Drawing Pad Wrapper with Compact Single-Row Toolbar Docked Above the Pad */}
              <div
                ref={drawPadWrapperRef}
                className="relative w-full max-w-[316px] sm:max-w-[348px] flex flex-col items-center scroll-mt-3"
              >
                <div
                  className={`relative w-full flex justify-center py-0.5 sm:py-1 ${
                    rippleActive ? 'animate-hand-thud' : ''
                  }`}
                >
                  {rippleActive && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 m-auto w-[300px] h-[300px]"
                    >
                      <span
                        className={`absolute inset-0 border-4 animate-ripple-sq ${
                          activePlayer === 0 ? 'border-[#d62828]' : 'border-[#1d4ed8]'
                        }`}
                      />
                      <span
                        className={`absolute inset-0 border-4 animate-ripple-sq ${
                          activePlayer === 0 ? 'border-[#d62828]' : 'border-[#1d4ed8]'
                        }`}
                        style={{ animationDelay: '100ms' }}
                      />
                    </div>
                  )}

                  <SpellCard
                    activePlayer={activePlayer}
                    strokes={strokes}
                    reading={reading}
                    glyph={glyph}
                    movementMode={movementMode}
                    modeSwapSeq={modeSwapSeq}
                    wallStreak={fighters[activePlayer].wallStreak}
                    drawTool={drawTool}
                    showGuides={showGuides}
                    highlightedSlots={highlightedSlots}
                    slotPreviews={tutorialSlotPreviews}
                    disabled={dockLocked}
                    shaking={cardShaking}
                    slamming={cardSlamming}
                    breaking={cardBreaking}
                    breakReason={breakReason}
                    disableCracks={tutorialCardBreakingDisabled}
                    onStrokesChange={commitStrokes}
                    onToggleMode={handleToggleMode}
                    onPadInteract={() => setActiveIssueId(null)}
                    canvasRef={padCanvasRef}
                    toolbarOverlay={
                      <FloatingDrawToolbar
                        activePlayer={activePlayer}
                        minimized={toolbarMinimized}
                        disabled={dockLocked}
                        drawTool={drawTool}
                        canUndo={historyPast.length > 0}
                        canRedo={historyFuture.length > 0}
                        hasStrokes={strokes.length > 0}
                        showGuides={showGuides}
                        onToggleMinimized={() => {
                          retroAudio.playToggle();
                          setToolbarMinimized((v) => !v);
                        }}
                        onUndo={handleUndo}
                        onRedo={handleRedo}
                        onToggleErase={() => {
                          retroAudio.playToggle();
                          setDrawTool((t) => (t === 'erase' ? 'draw' : 'erase'));
                        }}
                        onClear={() => {
                          commitStrokes([]);
                          setActiveIssueId(null);
                        }}
                        onToggleGuides={() => setShowGuides((v) => !v)}
                      />
                    }
                  />
                </div>
              </div>

              <div
                className={`w-full max-w-[316px] sm:max-w-[348px] flex flex-col gap-2 transition-opacity ${
                  dockLocked ? 'opacity-40 pointer-events-none' : ''
                }`}
              >
                <button
                  ref={playCardBtnRef}
                  type="button"
                  data-tutorial-target="play-card-btn"
                  onClick={() => void handlePlayCard()}
                  disabled={dockLocked}
                  className={`pixel-btn w-full min-h-[46px] sm:min-h-[50px] text-[10px] sm:text-[11px] px-4 whitespace-nowrap ${
                    glyph.solid
                      ? activePlayer === 0
                        ? 'bg-[#d62828] text-white hover:bg-[#b91c1c] border-[#7f1d1d] pixel-shadow-red-sm'
                        : 'bg-[#1d4ed8] text-white hover:bg-[#1e40af] border-[#1e3a8a] pixel-shadow-blue-sm'
                      : activePlayer === 0
                        ? 'bg-[#fee2e2] text-[#7f1d1d] border-[#991b1b]'
                        : 'bg-[#dbeafe] text-[#1e3a8a] border-[#1e40af]'
                  }`}
                >
                  {glyph.solid
                    ? counterContext
                      ? `Unleash Counter (${glyph.stability.totalPercent}% Stable)`
                      : `Play Card · P${activePlayer + 1} (${glyph.stability.totalPercent}% Stable)`
                    : 'Fix Blocking Issues to Play'}
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 flex flex-col gap-4 pb-6">
              <div data-tutorial-target="stability-panel">
                <StabilityPreviewPanel
                  activePlayer={activePlayer}
                  glyph={glyph}
                  castTimeSec={matchSettings.castTimeSec}
                />
              </div>

              <div ref={diagnosticsRef}>
                <DiagnosticsTabs
                  activePlayer={activePlayer}
                  glyph={glyph}
                  reading={reading}
                  recognizerMode={recognizerMode}
                  recognizerNote={recognizerNote}
                  activeIssueId={activeIssueId}
                  focusUserTabSeq={focusUserTabSeq}
                  onSelectIssue={handleSelectIssue}
                  onLoadModelWeights={handleLoadModelWeights}
                />
              </div>

              <QuickStampBar
                activePlayer={activePlayer}
                strokes={strokes}
                disabled={dockLocked}
                forceOpen={tutorialActive && tutorialStampsFocus}
                highlighted={tutorialActive && tutorialStampsFocus}
                recommendedAction={
                  tutorialActive && tutorialSubStage === 'task'
                    ? currentTutorialBeat.task?.showMeAction ?? null
                    : null
                }
                onStampUsed={() => {
                  if (tutorialStampsFocus) {
                    setTutorialStampsFocus(false);
                  }
                }}
                onReplaceStrokes={(next) => {
                  setActiveIssueId(null);
                  setDrawTool('draw');
                  commitStrokes(next);
                }}
              />
            </div>
          </main>
        </section>

        {/* ══════════════ SCENE 2: SIDE-VIEW ARENA ══════════════ */}
        <div
          aria-hidden={!atArena}
          className={`flex-none w-1/2 min-w-0 h-full relative overflow-clip${
            !atArena ? ' pointer-events-none' : ''
          }`}
        >
          <ArenaScene
            active={screen === 'match' && atArena}
            fighters={fighters}
            activePlayer={activePlayer}
            castingPlayer={castingPlayer}
            hitPlayer={hitPlayer}
            hitSeq={hitSeq}
            wizardReactions={wizardReactions}
            flashArena={flashArena}
            cameraShake={cameraShake}
            sceneCut={sceneCut}
            transientCaption={transientCaption}
            actionVisual={actionVisual}
            clashVisual={clashVisual}
            hideCharacters={hideCharacters}
            floatingTexts={floatingTexts}
            defenceState={defenceState}
            nextTurnPrompt={{
              open: phase === 'awaiting-next' && pendingNextPlayer !== null,
              nextPlayerId: pendingNextPlayer ?? 0,
              nextPlayerName:
                pendingNextPlayer !== null ? fighters[pendingNextPlayer].name : 'Next Player',
            }}
            winner={winner}
            isFullscreen={isFullscreen}
            onToggleFullscreen={handleToggleFullscreen}
            onCounterCast={() => defenceResolveRef.current?.('counter')}
            onTakeHit={() => defenceResolveRef.current?.('yield')}
            onProceedNextTurn={handleProceedNextTurn}
            onRestart={requestLocalRestart}
            onGoHome={requestLocalGoHome}
          />
        </div>
      </div>
      )}
    </div>
  );
}
