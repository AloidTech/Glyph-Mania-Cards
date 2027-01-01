import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  ARENA_LAUNCH_MS,
  ARENA_RESUME_MS,
  ARENA_SLOWMO_START_U,
  evalSlowMoFlightU,
} from './engine/arenaRunway';
import {
  ArenaScene,
  type ArenaActionVisual,
  type ArenaClashVisual,
  type ArenaDefenceState,
  type ArenaFighterState,
  type DamageCounterState,
  type FloatingTextEvent,
} from './components/ArenaScene';
import { ConfirmLeaveModal } from './components/ConfirmLeaveModal';
import { DiagnosticsTabs } from './components/DiagnosticsTabs';
import { ErrorToastPopup } from './components/ErrorToastPopup';
import { FloatingDrawToolbar } from './components/FloatingDrawToolbar';
import { HealthBar } from './components/HealthBar';
import { HomeScreen, preloadHomeDeskAssets } from './components/HomeScreen';
import { HudTimerBar } from './components/HudTimerBar';
import { CardPlayScene } from './components/CardPlayScene';
import { UniversalLoadingScreen } from './components/UniversalLoadingScreen';
import { MatchIntroOverlay } from './components/MatchIntroOverlay';
import {
  DEFAULT_MATCH_SETTINGS,
  MatchSetupModal,
  type MatchSettings,
} from './components/MatchSetupModal';
import { OnlineDuelView } from './components/OnlineDuelView';
import { OnlineHubScreen } from './components/OnlineHubScreen';
import { AdminDashboardPage } from './components/admin/AdminDashboardPage';
import { ModelManagerPage } from './components/admin/ModelManagerPage';
import { NotFoundPage } from './components/NotFoundPage';
import { PauseMenuModal } from './components/PauseMenuModal';
import type { PhenoFlashData } from './components/PhenoFlashOverlay';
import {
  ConcordanceBookIcon,
  ElementPixelIcon,
  PausePixelIcon,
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
  type TurnCalloutData,
  TurnCalloutOverlay,
} from './components/TurnCalloutOverlay';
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
  ActivePlayerMode,
  ActivePlayerPresencePayload,
  CastRevealEvent,
  DirectHitEvent,
  LobbySettings,
  RoomSnapshot,
  ServerWsMessage,
} from './engine/multiplayerTypes';
import {
  fetchOrCreatePlayerProfile,
  getFirebaseAuthErrorMessage,
  loadLocalNickname,
  type PlayerProfile,
  recordOnlineMatchResult,
  resolveUserAdminStatus,
  saveLocalNickname,
  signInWithGoogle,
  signOutPlayer,
  subscribeAuthState,
  updatePlayerNickname,
  type UserRoleStatus,
} from './services/firebase';
import {
  clearSavedSession,
  type ConnectionState,
  createOnlineRoom,
  getPresenceSessionId,
  getSavedReconnectRoomCode,
  joinOnlineRoom,
  leaveOnlineSessionHttp,
  MultiplayerSocketClient,
  reportPlayerPresence,
  resumeOnlineSession,
  updateOnlineRoomSettingsHttp,
} from './services/multiplayerClient';
import {
  buildStampStrokes,
  GlyphRecognizer,
  registerCanonicalSigilStrokes,
} from './engine/glyphRecognizer';
import {
  getAdminModelsSnapshot,
  initAdminModelsStore,
  pullCloudAdminRecords,
  subscribeGlobalActiveModel,
} from './engine/savedModelsStore';
import { registerCustomSigils } from './engine/sigilRegistry';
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
  ALL_FORM_SPECS,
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
  incomingPausedU?: number;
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
  const [localArenaNightMode, setLocalArenaNightMode] = useState(false);

  const [activePlayer, setActivePlayer] = useState<0 | 1>(0);
  const [phase, setPhase] = useState<TurnPhase>('drawing');
  const [phaseLine, setPhaseLine] = useState('Draw your spell on the card');
  const [atArena, setAtArena] = useState(false);
  const [counterContext, setCounterContext] = useState<CounterContext | null>(null);
  const counterContextRef = useRef<CounterContext | null>(null);
  counterContextRef.current = counterContext;
  const lastReactionPausedURef = useRef<number>(ARENA_SLOWMO_START_U);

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

  const isOnlineRoute = () =>
    typeof window !== 'undefined' &&
    (/^\/online\/?$/i.test(window.location.pathname) ||
      new URLSearchParams(window.location.search).has('room'));

  const isAdminRoute = () =>
    typeof window !== 'undefined' && /^\/admin\/?$/i.test(window.location.pathname);

  const isAdminModelsRoute = () =>
    typeof window !== 'undefined' && /^\/admin\/models\/?$/i.test(window.location.pathname);

  const syncPageUrl = useCallback(
    (targetPath: '/' | '/online' | '/admin' | '/admin/models', replace = false) => {
      if (typeof window === 'undefined') return;
      if (window.location.pathname === targetPath && !window.location.search) return;
      const method = replace ? 'replaceState' : 'pushState';
      window.history[method]({}, '', targetPath);
    },
    [],
  );

  const [screen, setScreen] = useState<
    'home' | 'match' | 'online-hub' | 'online-lobby' | 'online-match' | 'admin' | 'admin-models'
  >(() =>
    isAdminModelsRoute()
      ? 'admin-models'
      : isAdminRoute()
        ? 'admin'
        : isOnlineRoute()
          ? 'online-hub'
          : 'home',
  );
  const [homeLoading, setHomeLoading] = useState(
    () => !isOnlineRoute() && !isAdminRoute() && !isAdminModelsRoute(),
  );
  const [homeBootDone, setHomeBootDone] = useState(false);
  const [localConfirmAction, setLocalConfirmAction] = useState<'home' | 'reset' | null>(null);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [turnCallout, setTurnCallout] = useState<TurnCalloutData | null>(null);

  const handleHomeReady = useCallback(() => {
    setHomeLoading(false);
    setHomeBootDone(true);
  }, []);

  const navigateHomeWithLoading = useCallback(() => {
    syncPageUrl('/');
    setHomeLoading(true);
    void preloadHomeDeskAssets();
    setSetupOpen(false);
    setConcordanceOpen(false);
    setScreen('home');
  }, [syncPageUrl]);

  useEffect(() => {
    if (screen !== 'home') {
      setHomeLoading(false);
    }
  }, [screen]);

  useEffect(() => {
    let active = true;
    const applyLoaded = () => {
      if (!active) return;
      const snap = getAdminModelsSnapshot();
      registerCustomSigils(snap.customSigils);
      for (const s of snap.customSigils) {
        registerCanonicalSigilStrokes(s.id, s.canonicalStrokes);
      }
      if (recognizerRef.current) {
        const activeModel = snap.activeModelId
          ? snap.models.find((m) => m.id === snap.activeModelId) ?? null
          : null;
        recognizerRef.current.setActiveModel(activeModel);
      }
    };

    void initAdminModelsStore().then(async () => {
      applyLoaded();
      await pullCloudAdminRecords();
      applyLoaded();
    });

    const unsubGlobal = subscribeGlobalActiveModel(() => {
      applyLoaded();
    });

    return () => {
      active = false;
      unsubGlobal();
    };
  }, []);

  useEffect(() => {
    const onPopState = () => {
      if (isAdminModelsRoute()) {
        setScreen('admin-models');
      } else if (isAdminRoute()) {
        setScreen('admin');
      } else if (isOnlineRoute()) {
        setOnlineError(null);
        setScreen((prev) =>
          prev === 'online-lobby' || prev === 'online-match' ? prev : 'online-hub',
        );
      } else {
        setSetupOpen(false);
        setConcordanceOpen(false);
        setHomeLoading(true);
        void preloadHomeDeskAssets();
        setScreen('home');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Player identity (Guest Nickname + optional Google Sign-In & Firestore stats)
  const [nickname, setNickname] = useState<string>(() => loadLocalNickname());
  const [signedInUser, setSignedInUser] = useState<{ uid: string; email: string | null } | null>(
    null,
  );
  const [playerProfile, setPlayerProfile] = useState<PlayerProfile | null>(null);
  const [roleStatus, setRoleStatus] = useState<UserRoleStatus>({
    isAdmin: false,
    isSuperAdmin: false,
    source: 'none',
    claimsAdmin: false,
  });
  const [authResolved, setAuthResolved] = useState(false);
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

  useEffect(() => {
    if (!onlineNotice) return;
    const timer = window.setTimeout(() => setOnlineNotice(null), 3000);
    return () => window.clearTimeout(timer);
  }, [onlineNotice]);

  useEffect(() => {
    if (!onlineError) return;
    const timer = window.setTimeout(() => setOnlineError(null), 3000);
    return () => window.clearTimeout(timer);
  }, [onlineError]);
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

  // Clear box-free ghost draw previews on turn/screen transitions
  useEffect(() => {
    setGhostPreviews({});
  }, [activePlayer, screen, matchStarted, counterContext]);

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
    incomingForm: 'base',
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

  // Subscribe to optional Firebase Google Auth & resolve PlayerProfile + Admin role
  useEffect(() => {
    let active = true;
    const unsub = subscribeAuthState((user) => {
      if (!user) {
        if (!active) return;
        setSignedInUser(null);
        setPlayerProfile(null);
        setRoleStatus({
          isAdmin: false,
          isSuperAdmin: false,
          source: 'none',
          claimsAdmin: false,
        });
        setAuthResolved(true);
        return;
      }
      setSignedInUser({ uid: user.uid, email: user.email });
      void resolveUserAdminStatus(user)
        .then((st) => {
          if (active) {
            setRoleStatus(st);
            setAuthResolved(true);
          }
        })
        .catch(() => {
          if (active) {
            setRoleStatus({
              isAdmin: false,
              isSuperAdmin: false,
              source: 'none',
              claimsAdmin: false,
            });
            setAuthResolved(true);
          }
        });
      void fetchOrCreatePlayerProfile(user, loadLocalNickname())
        .then((profile) => {
          if (!active) return;
          setPlayerProfile(profile);
          setNickname(saveLocalNickname(profile.nickname));
        })
        .catch((err) => {
          console.error('[Firebase] Failed loading profile:', err);
        });
    });
    return () => {
      active = false;
      unsub();
    };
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
      const friendly = getFirebaseAuthErrorMessage(err);
      if (friendly) {
        setOnlineError(friendly);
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

  const [rulesSyncError, setRulesSyncError] = useState<string | null>(null);
  const pendingSettingsPatchRef = useRef<Partial<LobbySettings> | null>(null);
  const lastAuthoritativeSettingsRef = useRef<LobbySettings | null>(null);
  const settingsFallbackTimerRef = useRef<number | null>(null);
  const settingsMutationSeqRef = useRef(0);

  const clearPendingSettingsSync = useCallback(() => {
    pendingSettingsPatchRef.current = null;
    if (settingsFallbackTimerRef.current !== null) {
      window.clearTimeout(settingsFallbackTimerRef.current);
      settingsFallbackTimerRef.current = null;
    }
  }, []);

  const applyRoomSnapshot = useCallback(
    (snap: RoomSnapshot) => {
      lastAuthoritativeSettingsRef.current = snap.settings;
      let nextSnap = snap;
      const pending = pendingSettingsPatchRef.current;
      if (pending) {
        if (!snap.isHost || snap.status !== 'waiting') {
          clearPendingSettingsSync();
        } else {
          const allConfirmed = (Object.keys(pending) as Array<keyof LobbySettings>).every(
            (key) => snap.settings[key] === pending[key],
          );
          if (allConfirmed) {
            clearPendingSettingsSync();
            setRulesSyncError(null);
          } else {
            nextSnap = {
              ...snap,
              settings: {
                ...snap.settings,
                ...pending,
              },
            };
          }
        }
      }
      setRoomSnapshot(nextSnap);
      setSavedReconnectRoomCode(nextSnap.code);
      if (nextSnap.status === 'waiting') {
        setLatestCastReveal(null);
        setLatestPreviewRelease(null);
        setLatestDirectHit(null);
        setScreen('online-lobby');
      } else {
        setScreen('online-match');
      }
    },
    [clearPendingSettingsSync],
  );

  const handleUpdateOnlineSettings = useCallback(
    (patch: Partial<LobbySettings>) => {
      retroAudio.playToggle();
      setRulesSyncError(null);
      const merged: Partial<LobbySettings> = {
        ...(pendingSettingsPatchRef.current ?? {}),
        ...patch,
      };
      pendingSettingsPatchRef.current = merged;
      const seq = ++settingsMutationSeqRef.current;

      setRoomSnapshot((prev) =>
        prev && prev.isHost && prev.status === 'waiting'
          ? {
              ...prev,
              settings: {
                ...prev.settings,
                ...patch,
              },
            }
          : prev,
      );

      if (settingsFallbackTimerRef.current !== null) {
        window.clearTimeout(settingsFallbackTimerRef.current);
        settingsFallbackTimerRef.current = null;
      }

      const sentOverWs =
        mpSocketRef.current?.send({ type: 'lobby:update-settings', settings: patch }) ?? false;

      settingsFallbackTimerRef.current = window.setTimeout(
        () => {
          settingsFallbackTimerRef.current = null;
          if (settingsMutationSeqRef.current !== seq) return;
          const pendingNow = pendingSettingsPatchRef.current;
          if (!pendingNow) return;
          const patchToSync = { ...pendingNow };
          if (sentOverWs) {
            mpSocketRef.current?.verifyAliveOrReconnect();
          }
          void updateOnlineRoomSettingsHttp(patchToSync)
            .then((authSnap) => {
              if (settingsMutationSeqRef.current === seq) {
                clearPendingSettingsSync();
                setRulesSyncError(null);
              }
              applyRoomSnapshot(authSnap);
            })
            .catch((err) => {
              if (settingsMutationSeqRef.current === seq) {
                clearPendingSettingsSync();
                setRoomSnapshot((prev) =>
                  prev && lastAuthoritativeSettingsRef.current
                    ? { ...prev, settings: lastAuthoritativeSettingsRef.current }
                    : prev,
                );
                const msg =
                  err instanceof Error ? err.message : 'Could not update room rules.';
                setRulesSyncError(msg);
                setOnlineNotice(msg);
              }
            });
        },
        sentOverWs ? 1400 : 0,
      );
    },
    [applyRoomSnapshot, clearPendingSettingsSync],
  );

  const connectMultiplayerSocket = useCallback(
    (wsTicket: string) => {
      mpSocketRef.current!.connect(wsTicket, {
        onStatus: setConnectionState,
        onMessage: (msg: ServerWsMessage) => {
          switch (msg.type) {
            case 'room:state':
              applyRoomSnapshot(msg.snapshot);
              break;
            case 'room:challenge-received':
              retroAudio.playToggle();
              applyRoomSnapshot(msg.snapshot);
              break;
            case 'room:match-starting':
              retroAudio.playClashLock();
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
                prev && prev.match && prev.match.phase === msg.phase
                  ? {
                      ...prev,
                      match: {
                        ...prev.match,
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
              clearPendingSettingsSync();
              mpSocketRef.current?.disconnect();
              clearSavedSession();
              setSavedReconnectRoomCode(null);
              setRoomSnapshot(null);
              setLatestCastReveal(null);
              setLatestPreviewRelease(null);
              setLatestDirectHit(null);
              setOnlineError(msg.reason);
              syncPageUrl('/online', true);
              setScreen('online-hub');
              break;
            default:
              break;
          }
        },
        onReconnectFailed: (reason) => {
          clearPendingSettingsSync();
          const saved = getSavedReconnectRoomCode();
          setSavedReconnectRoomCode(saved);
          setRoomSnapshot(null);
          setOnlineError(
            reason === 'network'
              ? 'Lost connection to server — tap Reconnect below once back online.'
              : 'Connection to room expired.',
          );
          syncPageUrl('/online', true);
          setScreen('online-hub');
        },
      });
    },
    [applyRoomSnapshot, clearPendingSettingsSync, syncPageUrl],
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
    const matchKey = `${roomSnapshot.code}:${m.matchId}:${m.turnNumber}:${m.winnerSeat}:${m.winReason}`;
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

  // Report live active player presence (Local, Tutorial, Online, Home, Admin) for the Admin monitor
  const currentPresencePayload = useMemo<ActivePlayerPresencePayload>(() => {
    const sessionId = getPresenceSessionId();
    const displayNick = playerProfile?.nickname || nickname;
    let mode: ActivePlayerMode = 'home';
    let detail = 'Title Screen';
    let roomCode: string | null = null;

    if (screen === 'match' && tutorialActive) {
      mode = 'tutorial';
      const beat = TUTORIAL_BEATS[tutorialBeatIndex] ?? TUTORIAL_BEATS[0];
      detail = `Beat ${tutorialBeatIndex + 1}/${TUTORIAL_BEATS.length}: ${beat.chapterLabel} (${tutorialSubStage})`;
    } else if (screen === 'match') {
      mode = 'local';
      if (winner) {
        detail = `Match Complete · ${winner.name} Won`;
      } else if (pauseOpen) {
        detail = `Paused · ${fighters[0].name} vs ${fighters[1].name}`;
      } else if (!matchStarted || introOpen) {
        detail = `Match Intro · ${fighters[0].name} vs ${fighters[1].name}`;
      } else {
        detail = `${fighters[0].name} (${fighters[0].hp} HP) vs ${fighters[1].name} (${fighters[1].hp} HP) · ${
          phase === 'defending' ? 'Counter' : 'Drawing'
        }`;
      }
    } else if (
      screen === 'online-hub' ||
      screen === 'online-lobby' ||
      screen === 'online-match'
    ) {
      mode = 'online';
      if (screen === 'online-match' && roomSnapshot?.match) {
        roomCode = roomSnapshot.code;
        detail = `Room ${roomSnapshot.code} · In Duel · Turn ${roomSnapshot.match.turnNumber}`;
      } else if (screen === 'online-lobby' && roomSnapshot) {
        roomCode = roomSnapshot.code;
        detail = `Room ${roomSnapshot.code} · Lobby (${roomSnapshot.members.length}/${roomSnapshot.settings.maxPlayers})`;
      } else {
        detail = 'Browsing Online Hub';
      }
    } else if (screen === 'admin' || screen === 'admin-models') {
      mode = 'admin';
      detail = screen === 'admin-models' ? 'Model Manager' : 'Admin Console';
    } else {
      mode = 'home';
      detail = setupOpen
        ? 'Local Match Setup'
        : concordanceOpen
          ? 'Reading Concordance'
          : 'Title Screen';
    }

    return {
      sessionId,
      mode,
      nickname: displayNick,
      uid: signedInUser?.uid ?? null,
      email: signedInUser?.email ?? null,
      detail,
      roomCode,
    };
  }, [
    playerProfile?.nickname,
    nickname,
    screen,
    tutorialActive,
    tutorialBeatIndex,
    tutorialSubStage,
    winner,
    pauseOpen,
    fighters,
    matchStarted,
    introOpen,
    phase,
    roomSnapshot,
    signedInUser?.uid,
    signedInUser?.email,
    setupOpen,
    concordanceOpen,
  ]);

  const latestPresenceRef = useRef<ActivePlayerPresencePayload>(currentPresencePayload);
  latestPresenceRef.current = currentPresencePayload;

  const presenceSignature = `${currentPresencePayload.mode}|${currentPresencePayload.nickname}|${currentPresencePayload.uid ?? ''}|${currentPresencePayload.roomCode ?? ''}|${currentPresencePayload.detail}`;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void reportPlayerPresence(latestPresenceRef.current);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [presenceSignature]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      void reportPlayerPresence(latestPresenceRef.current);
    }, 15_000);
    const onPageHide = () => {
      void reportPlayerPresence(
        { ...latestPresenceRef.current, leaving: true },
        { keepalive: true },
      );
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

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
          window.history.replaceState({}, '', '/online');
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
    clearPendingSettingsSync();
    setRulesSyncError(null);
    mpSocketRef.current?.send({ type: 'lobby:leave' });
    mpSocketRef.current?.disconnect();
    void leaveOnlineSessionHttp();
    setSavedReconnectRoomCode(null);
    setRoomSnapshot(null);
    setLatestCastReveal(null);
    setLatestPreviewRelease(null);
    setLatestDirectHit(null);
    setOnlineNotice(null);
    syncPageUrl('/online', true);
    setScreen('online-hub');
    retroAudio.playToggle();
  }, [clearPendingSettingsSync, syncPageUrl]);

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
    }, 300);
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

  const [damageCounters, setDamageCounters] = useState<
    [DamageCounterState | null, DamageCounterState | null]
  >([null, null]);
  const damageCounterTimersRef = useRef<[number | null, number | null]>([null, null]);
  const [arenaFocusPlayer, setArenaFocusPlayer] = useState<0 | 1 | 'both' | null>(null);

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

  const setWizardReaction = useCallback(
    (
      target: 0 | 1,
      kind: WizardReactionKind,
      intensity: 'normal' | 'boosted' = 'normal',
      clearAfterMs?: number,
      meta?: { form?: FormKey | 'base'; element?: ElementId; skipWipeout?: boolean },
    ) => {
      if (reactionTimersRef.current[target] !== null) {
        window.clearTimeout(reactionTimersRef.current[target]!);
        reactionTimersRef.current[target] = null;
      }
      setWizardReactions((prev) => {
        const next: [WizardReactionState, WizardReactionState] = [prev[0], prev[1]];
        next[target] = {
          kind,
          intensity,
          seq: prev[target].seq + 1,
          form: meta?.form,
          element: meta?.element,
          skipWipeout: meta?.skipWipeout,
        };
        return next;
      });
      if (clearAfterMs !== undefined && kind !== 'ko' && kind !== 'victory') {
        reactionTimersRef.current[target] = window.setTimeout(() => {
          reactionTimersRef.current[target] = null;
          setWizardReactions((prev) => {
            if (prev[target].kind === 'ko' || prev[target].kind === 'victory') return prev;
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
      form: FormKey | 'base' = 'base',
      options?: { skipWipeout?: boolean },
    ) => {
      const intensity: 'normal' | 'boosted' = boosted ? 'boosted' : 'normal';
      const meta = { form, element, skipWipeout: options?.skipWipeout };
      if (element === 'AIR') {
        setWizardReaction(target, 'wind-pushback', intensity, boosted ? 1160 : 1080, meta);
        await sleep(boosted ? 1160 : 1080);
        return;
      }
      if (element === 'LIGHTNING') {
        // Keep the struck wizard visibly shocked with ambient electricity until the next round (or until Stage 2 strikes!)
        const skipWipeout = Boolean(options?.skipWipeout);
        setWizardReaction(target, 'stun-knockdown', intensity, skipWipeout ? 1080 : undefined, meta);
        await sleep(skipWipeout ? 1080 : 1240);
        return;
      }
      if (element === 'EARTH' || (boosted && stunSec > 0)) {
        // Play signature form impact (e.g. condense gut-pierce / compress whole-body fling), then topple to the arena floor
        setWizardReaction(target, 'stun-knockdown', intensity, undefined, meta);
        await sleep(boosted ? 1320 : 1080);
        setWizardReaction(target, 'stun-getup', intensity, 680, meta);
        await sleep(700);
        return;
      }
      if (element === 'FIRE') {
        // On the final Fire strike, omit clearAfterMs so the wizard stays burning & slightly charred until next round.
        const skipWipeout = Boolean(options?.skipWipeout);
        setWizardReaction(target, 'burn-flail', intensity, skipWipeout ? 1080 : undefined, meta);
        await sleep(skipWipeout ? 1060 : 1240);
        return;
      }
      if (element === 'WATER') {
        // On the final Water strike, omit clearAfterMs so the wizard stays flat on the floor (with damp clothes & puddles) until next round.
        const skipWipeout = Boolean(options?.skipWipeout);
        setWizardReaction(target, 'soaked-shiver', intensity, skipWipeout ? 1080 : undefined, meta);
        await sleep(skipWipeout ? 1060 : 1380);
        return;
      }
      setWizardReaction(target, 'hit-stagger', intensity, 1080, meta);
      await sleep(1080);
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
              '#fb7185',
            );
          }
        } else if (st.effectType === 'BLEEDING') {
          pushFloatingText(target, 'BLEEDING', '#f87171');
        } else if (st.effectType === 'WAVE_SURGE') {
          pushFloatingText(target, 'WAVE SURGE', '#22d3ee');
        } else if (st.effectType === 'BURNING') {
          pushFloatingText(target, 'BURNING', '#fb923c');
        } else if (st.effectType === 'SLOWED') {
          pushFloatingText(target, 'SOAKED', '#38bdf8');
        } else if (st.effectType === 'GALE_MARK') {
          pushFloatingText(target, 'GALE PUSH', '#34d399');
        }
      }
      // Wind always inflicts stun & Clash-Boosted Fire/Water also inflict Surge Stun
      if (stunSec > 0 && !stunQueued) {
        pushFloatingText(
          target,
          `${boosted ? 'SURGE ' : ''}STUN -${formatSecondsShort(stunSec)}`,
          '#fb7185',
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
          const elapsedSlowMs = Math.max(0, performance.now() - t0);
          const slowProg = Math.min(1, elapsedSlowMs / Math.max(1000, windowMs));
          lastReactionPausedURef.current = evalSlowMoFlightU(slowProg);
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
    async (fighterIdx: 0 | 1, totalTicksToRun: number) => {
      let cumulativeDot = 0;
      let tickElement: ElementId | undefined;

      // Run status ticks progressively over their intended intervals so damage numbers accumulate cleanly
      const ticksPerStep = Math.max(1, Math.floor(totalTicksToRun / 6));
      const steps = Math.ceil(totalTicksToRun / ticksPerStep);

      for (let step = 0; step < steps; step++) {
        const span = Math.min(ticksPerStep, totalTicksToRun - step * ticksPerStep);
        let stepDamage = 0;
        setFighters((prev) => {
          const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
          const f = {
            ...next[fighterIdx],
            statuses: next[fighterIdx].statuses.map((s) => ({ ...s })),
          };

          for (let t = 0; t < span; t++) {
            for (const st of f.statuses) {
              if (st.remainingTicks <= 0) continue;
              st.elapsedTicks++;
              st.remainingTicks--;
              if (st.elapsedTicks % st.intervalTicks === 0) {
                stepDamage += st.tickDamage;
                if (!tickElement) {
                  tickElement =
                    st.effectType === 'BURNING'
                      ? 'FIRE'
                      : st.effectType === 'SLOWED' || st.effectType === 'WAVE_SURGE'
                        ? 'WATER'
                        : st.effectType === 'STUNNED'
                          ? 'EARTH'
                          : 'AIR';
                }
              }
            }
          }
          f.statuses = f.statuses.filter((s) => s.remainingTicks > 0);
          f.hp = Math.max(0, f.hp - stepDamage);
          next[fighterIdx] = f;
          return next;
        });

        if (stepDamage > 0) {
          cumulativeDot += stepDamage;
          retroAudio.playStatusTick(tickElement);
          triggerHit(fighterIdx, 720);
          addDamageCounter(fighterIdx, stepDamage, '#f59e0b', 'DOT');
          await sleep(180);
        } else {
          await sleep(80);
        }
      }
      return cumulativeDot;
    },
    [addDamageCounter, triggerHit],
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
      clearDamageCounters();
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
      setArenaFocusPlayer(null);
      clearDamageCounters();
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
      clearDamageCounters();
      timeoutGuardRef.current = false;

      // Auto-enter fullscreen on match start (user gesture)
      enterFullscreen();

      matchSettingsRef.current = nextSettings;
      setMatchSettings(nextSettings);
      const timeSetting = nextSettings.arenaTimeOfDay ?? 'random';
      setLocalArenaNightMode(
        timeSetting === 'night'
          ? true
          : timeSetting === 'random'
            ? Math.random() < 0.5
            : false,
      );
      setFighters(createInitialFighters(nextSettings));
      consecutiveWallCastsRef.current = 0;
      setWinner(null);
      setActivePlayer(0);
      setArenaFocusPlayer(null);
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
    clearDamageCounters();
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
    setArenaFocusPlayer(null);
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
    navigateHomeWithLoading();
    retroAudio.playToggle();
  }, [tutorialActive, navigateHomeWithLoading]);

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
    const stage1Form = primary.blueprint.shape.formKey;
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
    retroAudio.playSpellActivation('FIRE', stage1Form, false);
    showTransientCaption(`Conjuring ${contender.spellName}…`, 1220);
    setActionVisual({
      id: actionId,
      caster: rivalIdx,
      target: apprenticeIdx,
      element: 'FIRE',
      mode: 'PROJECTILE',
      stage1Form,
      stage2Form: null,
      phase: 'spawning',
      recoilOffset: 0,
      strokes: rivalStrokes,
    });
    await sleep(1240);
    if (!tutorialActiveRef.current) return;

    setCastingPlayer(null);
    retroAudio.playSpellAttack('FIRE', stage1Form, false);
    setActionVisual((prev) => (prev ? { ...prev, phase: 'launching' } : null));
    await sleep(ARENA_LAUNCH_MS + 40);
    if (!tutorialActiveRef.current) return;

    setActionVisual((prev) => (prev ? { ...prev, phase: 'hover' } : null));
    setPhase('defending');
    setTutorialClashStage('arena-prompt');
    const tutHoverT0 = performance.now();

    const choice = await new Promise<'counter' | 'yield' | 'expired'>((resolve) => {
      defenceResolveRef.current = (picked) => {
        defenceResolveRef.current = null;
        const elapsedSlow = Math.max(0, performance.now() - tutHoverT0);
        lastReactionPausedURef.current = evalSlowMoFlightU(Math.min(0.85, elapsedSlow / 18000));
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
      incomingPausedU: lastReactionPausedURef.current,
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

  const handleTutorialSkipSection = useCallback(() => {
    const beat = TUTORIAL_BEATS[tutorialBeatIndex];
    if (!beat || beat.id === 'graduation') return;

    // Clean up any active modal, preview, or clash prompt safely without resuming aborted async animations
    if (phenoFlashResolveRef.current) {
      phenoFlashResolveRef.current = null;
    }
    if (defenceResolveRef.current) {
      defenceResolveRef.current = null;
    }
    setConcordanceOpen(false);
    setPhenoFlash(null);
    setDefenceState((prev) => ({ ...prev, open: false }));
    setCounterContext(null);
    setActionVisual(null);
    setClashVisual(null);
    setSceneCut(null);
    setTransientCaption(null);
    setTutorialStampsFocus(false);
    setTutorialReadyToPlay(false);
    setTutorialPracticeCasting(false);
    tutorialPracticeCastingRef.current = false;
    setTutorialClashStage('idle');
    setAtArena(false);
    setPhase('drawing');
    setActiveIssueId(null);

    // Preserve progressive spell card continuity when skipping a crafting section
    if (beat.id === 'draw-fire') {
      const next = [...removeStrokesInSlot(strokesRef.current, 'C'), ...buildStampStrokes('C', 'eff-fire')];
      dispatchStrokeHistory({ type: 'COMMIT', next });
      setDrawTool('draw');
    } else if (beat.id === 'shuffle-mode') {
      if (movementModeRef.current === 'STATIONARY') {
        setMovementMode('PROJECTILE');
        setModeSwapSeq((n) => n + 1);
      }
    } else if (beat.id === 'draw-anchors') {
      let next = [...removeStrokesInSlot(strokesRef.current, 'C'), ...buildStampStrokes('C', 'eff-fire')];
      for (const slot of CARDINAL_SLOTS) {
        next = [...removeStrokesInSlot(next, slot), ...buildStampStrokes(slot, 'aug-position')];
      }
      dispatchStrokeHistory({ type: 'COMMIT', next });
      setDrawTool('draw');
    } else if (beat.id === 'draw-compress') {
      let next = [...removeStrokesInSlot(strokesRef.current, 'C'), ...buildStampStrokes('C', 'eff-fire')];
      for (const slot of CARDINAL_SLOTS) {
        next = [...removeStrokesInSlot(next, slot), ...buildStampStrokes(slot, 'aug-position')];
      }
      for (const slot of ['NW', 'NE'] as const) {
        next = [...removeStrokesInSlot(next, slot), ...buildStampStrokes(slot, 'aug-form-compress')];
      }
      dispatchStrokeHistory({ type: 'COMMIT', next });
      setDrawTool('draw');
    } else if (beat.id === 'draw-bottom-forms') {
      let next = [...removeStrokesInSlot(strokesRef.current, 'C'), ...buildStampStrokes('C', 'eff-fire')];
      for (const slot of CARDINAL_SLOTS) {
        next = [...removeStrokesInSlot(next, slot), ...buildStampStrokes(slot, 'aug-position')];
      }
      for (const slot of ['NW', 'NE'] as const) {
        next = [...removeStrokesInSlot(next, slot), ...buildStampStrokes(slot, 'aug-form-compress')];
      }
      for (const slot of ['SW', 'SE'] as const) {
        next = [...removeStrokesInSlot(next, slot), ...buildStampStrokes(slot, 'aug-form-dash')];
      }
      dispatchStrokeHistory({ type: 'COMMIT', next });
      setDrawTool('draw');
    }

    enterTutorialBeat(tutorialBeatIndex + 1);
  }, [tutorialBeatIndex, enterTutorialBeat]);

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
    setArenaFocusPlayer(null);
    clearDamageCounters();
    setPhase('resolving');
    setAtArena(false);
    await sleep(820);
    beginTurnForPlayer(nextIdx);
  };

  // Per-turn cast timer countdown (pauses while on home screen, tutorial, setup modal, match intro, pause menu, concordance, deduction popup, preview banner, callout, or stun strike intro is open)
  useEffect(() => {
    if (
      screen !== 'match' ||
      tutorialActive ||
      !matchStarted ||
      setupOpen ||
      introOpen ||
      pauseOpen ||
      concordanceOpen ||
      stunStrikePending ||
      Boolean(deductionOverlay) ||
      Boolean(phenoFlash) ||
      Boolean(turnCallout) ||
      phase !== 'drawing' ||
      winner
    ) {
      return;
    }
    const id = window.setInterval(() => {
      setTurnTimeLeftSec((prev) => {
        if (prev <= 0) return 0;
        const next = Math.max(0, Math.round((prev - 1) * 10) / 10);
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [
    screen,
    tutorialActive,
    matchStarted,
    setupOpen,
    introOpen,
    pauseOpen,
    concordanceOpen,
    stunStrikePending,
    deductionOverlay,
    phenoFlash,
    turnCallout,
    phase,
    winner,
  ]);

  const resolveUnopposedIncomingRef = useRef<
    (ctx: CounterContext, options?: { resumeFromHover?: boolean }) => Promise<void>
  >(async () => {});

  // Handle turn / counter timer expiry: auto-prune offending/unpaired sigils if salvageable, or trigger Clash-style forfeit -> draw callout if no valid glyph
  useEffect(() => {
    if (
      screen !== 'match' ||
      tutorialActive ||
      !matchStarted ||
      setupOpen ||
      introOpen ||
      pauseOpen ||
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
      const salvagedSolid = Boolean(salvage.salvagedGlyph.solid && salvage.salvagedGlyph.element);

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

      if (salvagedSolid) {
        setPhaseLine("Time's up! Review pruned sigils & choose");

        // Pause everything and keep the salvage deduction popup open until the player chooses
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
          salvagedSolid: true,
        });
        if (seqId !== timeoutSeqIdRef.current) return;

        if (choice === 'cast') {
          await handlePlayCardRef.current(salvage.salvagedGlyph);
          return;
        }
      }

      dispatchStrokeHistory({ type: 'RESET' });
      setDrawTool('draw');
      setReading(null);
      setActiveIssueId(null);

      // If Counter Draw Time expired or defender yielded -> Clash-style counter forfeit callout, then original spell resolves unopposed
      if (activeCounter) {
        setPhaseLine('Counter forfeited! Returning to arena…');
        setTurnCallout({
          id: `forfeit-counter-${Date.now()}`,
          kicker: 'TIME EXPIRED',
          headline: `P${activePlayer + 1} COUNTER FORFEITED!`,
          subLine: 'INCOMING SPELL UNOPPOSED',
          accentColor: activePlayer === 0 ? '#ef4444' : '#3b82f6',
        });
        await sleep(1150);
        if (seqId !== timeoutSeqIdRef.current) return;
        setTurnCallout(null);
        await resolveUnopposedIncomingRef.current(activeCounter, { resumeFromHover: false });
        return;
      }

      // Normal turn expired without valid glyph (or player forfeited) -> Clash-style kinetic popup: "P1 TURN FORFEITED!" then "P2 DRAW!"
      setPhaseLine(`P${activePlayer + 1} turn forfeited!`);
      setTurnCallout({
        id: `forfeit-turn-${Date.now()}`,
        kicker: 'TIME EXPIRED',
        headline: `P${activePlayer + 1} TURN FORFEITED!`,
        subLine: salvagedSolid ? 'TURN PASSED' : 'NO VALID GLYPH DRAWN',
        accentColor: activePlayer === 0 ? '#ef4444' : '#3b82f6',
      });
      await sleep(1300);
      if (seqId !== timeoutSeqIdRef.current) return;

      retroAudio.playToggle();
      setTurnCallout({
        id: `next-draw-${Date.now()}`,
        kicker: 'NEXT TURN',
        headline: `P${foe + 1} DRAW!`,
        subLine: fightersRef.current[foe].name.toUpperCase(),
        accentColor: foe === 0 ? '#ef4444' : '#3b82f6',
      });
      await sleep(1050);
      if (seqId !== timeoutSeqIdRef.current) return;

      setTurnCallout(null);
      beginTurnForPlayer(foe);
    };

    void runTimeoutSequence();
  }, [
    activePlayer,
    beginTurnForPlayer,
    introOpen,
    matchStarted,
    pauseOpen,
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

  const playLethalFinish = useCallback(
    async (loserIdx: 0 | 1, winnerIdx: 0 | 1) => {
      setActionVisual(null);
      setClashVisual(null);
      setHitPlayer(null);
      // Frame the knocked-out wizard briefly while they collapse onto the arena floor
      setArenaFocusPlayer(loserIdx);
      setWizardReaction(loserIdx, 'ko', 'boosted');
      retroAudio.playShatter();
      triggerCameraShake('heavy');
      await sleep(1180);
      // Pan camera to the victor in their triumphant pose before revealing the Victory Modal
      setArenaFocusPlayer(winnerIdx);
      setWizardReaction(winnerIdx, 'victory', 'boosted');
      await sleep(740);
    },
    [setWizardReaction, triggerCameraShake],
  );

  const finishTurnOrGameOver = useCallback(
    (
      nextPlayerIdx: 0 | 1,
      roundWinner: 0 | 1 | null = null,
      options?: { drawFocusBoth?: boolean },
    ) => {
      setActionVisual(null);
      setClashVisual(null);
      setHitPlayer(null);
      setCastingPlayer(null);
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
          setArenaFocusPlayer(null);
          setWizardReaction(0, 'idle');
          setWizardReaction(1, 'idle');
          clearDamageCounters();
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
        const champIdx: 0 | 1 = updated[0].hp > 0 ? 0 : 1;
        const champ = updated[champIdx];
        setArenaFocusPlayer(champIdx);
        setWizardReaction(champIdx, 'victory', 'boosted');
        retroAudio.playVictory();
        setWinner(champ);
        setPhase('gameover');
        return;
      }

      // Focus arena camera smoothly on the round winner, or both wizards on a clash draw/block
      setArenaFocusPlayer(
        roundWinner !== null ? roundWinner : options?.drawFocusBoth ? 'both' : nextPlayerIdx,
      );
      setPendingNextPlayer(nextPlayerIdx);
      setPhase('awaiting-next');
      setPhaseLine(`Ready for ${fightersRef.current[nextPlayerIdx].name}'s turn`);
    },
    [clearDamageCounters, runReadNow, setWizardReaction],
  );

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
        skipApproach?: boolean;
      },
    ): Promise<{ dealtDamage: boolean; lethal: boolean; blockedDraw?: boolean }> => {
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
      let skipApproach = Boolean(options.skipApproach);
      let liveTargetHp = fightersRef.current[targetIdx].hp;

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
            incomingStartU: options.resumeFromHover ? lastReactionPausedURef.current : undefined,
          });
        });
        retroAudio.playSpellActivation(wallContender.element, wallContender.stage1Form, true);
        await sleep(620);

        setClashVisual({
          id: clashId,
          incoming: contender,
          counter: wallContender,
          resolution: standingResolution,
          phase: 'incoming-approach',
        });
        retroAudio.playSpellAttack(contender.element, contender.stage1Form, false);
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
          await sleep(1950);
          setClashVisual(null);
          setArenaFocusPlayer('both');
          setActivePlayer(casterIdx);
          setHideCharacters(false);
          pushFloatingText(targetIdx, 'BLOCKED · SHATTERED', '#60a5fa');
          await sleep(1050);
          return { dealtDamage: false, lethal: false, blockedDraw: true };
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
        await sleep(1950);
        // Transition directly from clash breakthrough arrival into the dedicated 3D damage model (no duplicate flight!)
        setClashVisual(null);
        setActivePlayer(casterIdx);
        setHideCharacters(false);

        effectiveDamageMult = 1.0;
        effectiveEffectMult = 1.0;
        effectiveSurged = false;
        effectiveBreached = true;
        skipApproach = true;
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

      // Frame the struck wizard while the winning spell executes its impact
      setActivePlayer(casterIdx);
      setHideCharacters(false);
      setPhase('resolving');

      const impactActionId = `impact-${Date.now()}`;
      if (skipApproach) {
        // Coming straight out of a Clash breakthrough: spawn directly into dedicated custom 3D damage model!
        setActionVisual({
          id: impactActionId,
          caster: casterIdx,
          target: targetIdx,
          element: el,
          mode: 'PROJECTILE',
          stage1Form,
          stage2Form,
          phase: 'impact',
          recoilOffset: 0,
          surged: effectiveSurged,
          strokes: contender.strokes,
        });
      } else if (options.resumeFromHover && !standingWall) {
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
        // Unopposed direct streak into the target wizard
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

      const finalStage1Dmg = Math.max(0, overlapRes.hitDamage);
      stage1Dealt = finalStage1Dmg;
      liveTargetHp = Math.max(0, liveTargetHp - finalStage1Dmg);

      setFighters((prev) => {
        const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
        const def = { ...next[targetIdx], statuses: [...next[targetIdx].statuses] };
        def.hp = Math.max(0, def.hp - finalStage1Dmg);
        if (stage1StunSec > 0 && finalStage1Dmg > 0) {
          def.pendingStunSec += stage1StunSec;
        }
        if (finalStage1Dmg > 0) {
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

      if (stage1Form === 'whirl' && stage1Dealt > 0) {
        // Unified single Whirl hit: skip separate 'impact' explosion burst, flash brief dark
        // shadow silhouette over the struck wizard, then roll straight into continuous engulfing ticks.
        setActionVisual((prev) => (prev ? { ...prev, phase: 'wave-sustain' } : null));
        retroAudio.playSpellHit(el, 'whirl', { surged: effectiveSurged });
        setFlashArena(true);
        window.setTimeout(() => setFlashArena(false), 200);
        triggerCameraShake(effectiveSurged ? 'heavy' : 'normal');
        if (effectiveSurged) {
          pushFloatingText(targetIdx, 'SURGE +35%!', '#facc15');
        } else if (effectiveBreached) {
          pushFloatingText(targetIdx, 'BREACHED!', '#38bdf8');
        }
        triggerHit(targetIdx, 680);
        setWizardReaction(
          targetIdx,
          'hit-stagger',
          effectiveSurged ? 'boosted' : 'normal',
          760,
          { form: 'whirl', element: el, skipWipeout: el === 'WATER' || el === 'LIGHTNING' || el === 'FIRE' ? true : undefined },
        );
        addDamageCounter(
          targetIdx,
          stage1Dealt,
          elVis.primaryColor,
          effectiveSurged ? 'SURGE +35%' : effectiveBreached ? 'BREACHED' : undefined,
        );
        queueEffectTexts(targetIdx, scaledStatuses, stage1StunSec, effectiveSurged);

        // Hold briefly for the 200ms shadow silhouette snap inside the roaring vortex beam
        await sleep(220);

        if (!tutorialActiveRef.current && liveTargetHp <= 0) {
          setHitPlayer(null);
          await playLethalFinish(targetIdx, casterIdx);
          return { dealtDamage: true, lethal: true };
        }

        const waveTickDmg = Math.max(
          2,
          Math.round(primary.blueprint.baseHitDamage * 0.45 * effectiveDamageMult),
        );
        for (let w = 0; w < 2; w++) {
          await sleep(680);
          liveTargetHp = Math.max(0, liveTargetHp - waveTickDmg);
          setFighters((prev) => {
            const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
            const def = { ...next[targetIdx] };
            def.hp = Math.max(0, def.hp - waveTickDmg);
            next[targetIdx] = def;
            return next;
          });
          retroAudio.playSpellHit(el, 'whirl', { surged: effectiveSurged, isWaveTick: true });
          triggerCameraShake('normal');
          triggerHit(targetIdx, 640);
          const isFinalPersistentWave =
            (el === 'WATER' || el === 'LIGHTNING' || el === 'FIRE') && !spawnedStage2 && w === 1;
          // Omit form:'whirl' on follow-up ticks so the shadow silhouette only flashes once on initial contact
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
            isFinalPersistentWave ? undefined : 740,
            {
              element: el,
              skipWipeout:
                el === 'WATER' || el === 'LIGHTNING' || el === 'FIRE'
                  ? !isFinalPersistentWave
                  : undefined,
            },
          );
          addDamageCounter(targetIdx, waveTickDmg, elVis.secondaryColor, 'WAVE');
          if (!tutorialActiveRef.current && liveTargetHp <= 0) {
            await sleep(740);
            setHitPlayer(null);
            await playLethalFinish(targetIdx, casterIdx);
            return { dealtDamage: true, lethal: true };
          }
        }
        await sleep(580);
        setHitPlayer(null);
      } else {
        setActionVisual((prev) => (prev ? { ...prev, phase: 'impact' } : null));
        retroAudio.playSpellHit(el, stage1Form, { surged: effectiveSurged });
        setFlashArena(stage1Dealt > 0);
        if (stage1Dealt > 0) {
          window.setTimeout(() => setFlashArena(false), 260);
        }
        triggerCameraShake(
          effectiveSurged ||
            (stage1Dealt > 0 &&
              (el === 'EARTH' ||
                el === 'AIR' ||
                el === 'LIGHTNING' ||
                stage1Form === 'compress' ||
                stage1Form === 'condense'))
            ? 'heavy'
            : 'normal',
        );

        if (effectiveSurged) {
          pushFloatingText(targetIdx, 'SURGE +35%!', '#facc15');
        } else if (effectiveBreached) {
          pushFloatingText(targetIdx, 'BREACHED!', '#38bdf8');
        }
        if (stage1Dealt > 0) {
          triggerHit(targetIdx, 760);
          addDamageCounter(
            targetIdx,
            stage1Dealt,
            elVis.primaryColor,
            effectiveSurged ? 'SURGE +35%' : effectiveBreached ? 'BREACHED' : undefined,
          );
          queueEffectTexts(targetIdx, scaledStatuses, stage1StunSec, effectiveSurged);
          await playElementalReaction(targetIdx, el, stage1StunSec, effectiveSurged, stage1Form, {
            skipWipeout: Boolean(spawnedStage2 && stage2Form),
          });
        } else {
          setWizardReaction(targetIdx, 'idle');
          pushFloatingText(targetIdx, 'BLOCKED', '#60a5fa');
          await sleep(760);
          setHitPlayer(null);
          return { dealtDamage: false, lethal: false };
        }
        setHitPlayer(null);

        // If Stage 1 finished the defender's HP, let the lethal hit complete and play the full KO finish!
        if (!tutorialActiveRef.current && liveTargetHp <= 0) {
          await playLethalFinish(targetIdx, casterIdx);
          return { dealtDamage: true, lethal: true };
        }
      }

      if (spawnedStage2 && stage2Form) {
        // 1. Trigger form-specific Stage 2 summon & attack (e.g. Overhead Compress drop, Flash Dash slash, Piercing Condense lance, or Floor Whirl vortex)
        const s2CaptionPrefix =
          stage2Form === 'compress'
            ? 'Overhead Drop'
            : stage2Form === 'dash'
              ? 'Flash Slash'
              : stage2Form === 'condense'
                ? 'Piercing Lance'
                : 'Floor Vortex';
        const s2CounterTag =
          stage2Form === 'compress'
            ? 'OVERHEAD COMPRESS'
            : stage2Form === 'dash'
              ? 'FLASH SLASH'
              : stage2Form === 'condense'
                ? 'PIERCING LANCE'
                : 'VORTEX SURGE';
        retroAudio.playSpellActivation(el, stage2Form, false);
        showTransientCaption(`${s2CaptionPrefix} · ${spawnedStage2.blueprint.name}`, 1250);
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
        const isWhirlS2 = stage2Form === 'whirl';
        await sleep(560);
        retroAudio.playSpellAttack(el, stage2Form, false);
        triggerCameraShake('normal');
        await sleep(isWhirlS2 ? 880 : 480);

        // 2. Stage 2 Impact! Deal Stage 2 damage & add live to the cumulative damage counter
        retroAudio.playSpellHit(el, stage2Form, { surged: effectiveSurged, isStage2: true });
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

        liveTargetHp = Math.max(0, liveTargetHp - s2Raw);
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
        addDamageCounter(targetIdx, s2Raw, elVis.secondaryColor, s2CounterTag);
        queueEffectTexts(targetIdx, s2Statuses, s2StunSec, effectiveSurged);
        await playElementalReaction(targetIdx, el, s2StunSec, effectiveSurged, stage2Form);
        setHitPlayer(null);

        if (!tutorialActiveRef.current && liveTargetHp <= 0) {
          await playLethalFinish(targetIdx, casterIdx);
          return { dealtDamage: true, lethal: true };
        }
      }

      // Keep camera locked on the struck target during DOT & post-impact settle (prevents zooming out to two players before panning to winner).
      // Only stop the sustained Whirl beam if Stage 2 did not already replace it, while anchoring focus on targetIdx.
      if (stage1Form === 'whirl' && !spawnedStage2) {
        setArenaFocusPlayer(targetIdx);
        setActionVisual(null);
      }

      const dotDealt = await tickStatusesForFighter(
        targetIdx,
        stage1Form === 'whirl' ? GAME_TICK_CONFIG.TICK_HZ * 2 : GAME_TICK_CONFIG.TICK_HZ,
      );
      liveTargetHp = Math.max(0, liveTargetHp - dotDealt);
      await sleep(1150);

      if (!tutorialActiveRef.current && liveTargetHp <= 0) {
        await playLethalFinish(targetIdx, casterIdx);
        return { dealtDamage: true, lethal: true };
      }

      // All direct, wave, Stage 2, and DOT damage is now dealt — end active status effects & animations cleanly
      // (Keep Water floor wipeout & Lightning ambient shock active until beginTurnForPlayer starts the next round!)
      setFighters((prev) => {
        const next: [ArenaFighterState, ArenaFighterState] = [{ ...prev[0] }, { ...prev[1] }];
        next[targetIdx] = { ...next[targetIdx], statuses: [] };
        return next;
      });
      if (el !== 'WATER' && el !== 'LIGHTNING' && el !== 'FIRE') {
        setWizardReaction(targetIdx, 'idle');
      }
      setHitPlayer(null);
      return { dealtDamage: true, lethal: false };
    },
    [
      addDamageCounter,
      playElementalReaction,
      playLethalFinish,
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
      setArenaFocusPlayer(null);
      setActivePlayer(ctx.attackerIdx);
      setHideCharacters(false);
      setAtArena(true);
      setPhase('resolving');
      if (!resumeFromHover) {
        await sleep(450);
      }

      let roundWinner: 0 | 1 | null = null;
      let drawFocusBoth = false;
      if (ctx.incomingContender.mode === 'STATIONARY') {
        retroAudio.playSpellAttack(
          ctx.incomingContender.element,
          ctx.incomingContender.stage1Form,
          true,
        );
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
        // Wall erected with no clash damage -> focus on the player whose turn is next
        roundWinner = null;
      } else {
        const res = await deliverProjectileImpact(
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
        roundWinner = res.dealtDamage ? ctx.attackerIdx : null;
        drawFocusBoth = Boolean(res.blockedDraw);
      }

      finishTurnOrGameOver(ctx.defenderIdx, roundWinner, { drawFocusBoth });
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
    const stage1Form = primary.blueprint.shape.formKey;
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
      const liveHpAfterOverload = Math.max(0, fightersRef.current[me].hp - overloadDmg);
      setArenaFocusPlayer(null);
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
      triggerHit(me, 780);
      addDamageCounter(me, overloadDmg, '#d62828', 'OVERLOAD');
      await sleep(1200);
      if (liveHpAfterOverload <= 0) {
        await playLethalFinish(me, foe);
      } else {
        await sleep(450);
      }
      finishTurnOrGameOver(foe, foe);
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
          incomingStartU:
            activeCounter.incomingContender.mode === 'PROJECTILE'
              ? (activeCounter.incomingPausedU ?? lastReactionPausedURef.current)
              : undefined,
        });
      });
      retroAudio.playSpellActivation(
        contender.element,
        contender.stage1Form,
        contender.mode === 'STATIONARY',
      );
      await sleep(1200);

      // Step 2: Incoming phenomenon continues into the Counter phenomenon to clash
      retroAudio.playSpellAttack(
        activeCounter.incomingContender.element,
        activeCounter.incomingContender.stage1Form,
        activeCounter.incomingContender.mode === 'STATIONARY',
      );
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
        const attackerHpAfter =
          recoilDmg > 0 && (recoilTarget === 'incoming' || recoilTarget === 'both')
            ? Math.max(0, fightersRef.current[activeCounter.attackerIdx].hp - recoilDmg)
            : fightersRef.current[activeCounter.attackerIdx].hp;
        const defenderHpAfter =
          recoilDmg > 0 && (recoilTarget === 'counter' || recoilTarget === 'both')
            ? Math.max(0, fightersRef.current[activeCounter.defenderIdx].hp - recoilDmg)
            : fightersRef.current[activeCounter.defenderIdx].hp;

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

        const overloadWinner: 0 | 1 | null =
          recoilDmg > 0 && recoilTarget === 'incoming'
            ? activeCounter.defenderIdx
            : recoilDmg > 0 && recoilTarget === 'counter'
              ? activeCounter.attackerIdx
              : null;

        await sleep(2000);
        setClashVisual(null);
        // Anchor directly on the struck wizard (or both on a draw/mutual shock) so the camera never drifts to idle wide view
        setArenaFocusPlayer(
          recoilDmg > 0 && recoilTarget === 'incoming'
            ? activeCounter.attackerIdx
            : recoilDmg > 0 && recoilTarget === 'counter'
              ? activeCounter.defenderIdx
              : 'both',
        );
        setActivePlayer(activeCounter.attackerIdx);
        setHideCharacters(false);
        if (recoilDmg > 0) {
          if (recoilTarget === 'incoming' || recoilTarget === 'both') {
            triggerHit(activeCounter.attackerIdx, 700);
            addDamageCounter(activeCounter.attackerIdx, recoilDmg, '#d62828', 'WALL SHOCK');
          }
          if (recoilTarget === 'counter' || recoilTarget === 'both') {
            triggerHit(activeCounter.defenderIdx, 700);
            addDamageCounter(activeCounter.defenderIdx, recoilDmg, '#d62828', 'WALL SHOCK');
          }
        }
        await sleep(1100);
        if (attackerHpAfter <= 0 || defenderHpAfter <= 0) {
          const loserIdx: 0 | 1 =
            attackerHpAfter <= 0 ? activeCounter.attackerIdx : activeCounter.defenderIdx;
          const winnerIdx: 0 | 1 = loserIdx === 0 ? 1 : 0;
          await playLethalFinish(loserIdx, winnerIdx);
        }
        finishTurnOrGameOver(activeCounter.defenderIdx, overloadWinner, {
          drawFocusBoth: overloadWinner === null,
        });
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

        await sleep(2050);
        setClashVisual(null);
        // Draw / Blocked clash -> glide straight to framing both wizards cleanly
        setArenaFocusPlayer('both');
        setActivePlayer(activeCounter.attackerIdx);
        setHideCharacters(false);
        if (resolution.outcome === 'MUTUAL_NULLIFY') {
          pushFloatingText(activeCounter.defenderIdx, 'DRAW · NULLIFIED', '#a78bfa');
        } else {
          pushFloatingText(activeCounter.defenderIdx, 'BLOCKED · SHATTERED', '#60a5fa');
        }
        await sleep(1050);
        finishTurnOrGameOver(activeCounter.defenderIdx, null, { drawFocusBoth: true });
        return;
      }

      if (resolution.outcome === 'INCOMING_OVERPOWER') {
        // Projectile beat Projectile -> POWER SURGE (+35% DMG & stronger status effects)!
        retroAudio.playPowerSurge();
        triggerCameraShake('heavy');
        setClashVisual((prev) => (prev ? { ...prev, phase: 'resolve-surge' } : null));
        await sleep(2000);
        setClashVisual(null);
        setActivePlayer(activeCounter.attackerIdx);
        setHideCharacters(false);
        const res = await deliverProjectileImpact(
          activeCounter.attackerIdx,
          activeCounter.defenderIdx,
          activeCounter.incomingContender,
          activeCounter.incomingAssembly,
          {
            damageMult: resolution.damageMultiplier,
            effectMult: resolution.effectMultiplier,
            surged: true,
            breachedWall: false,
            skipApproach: true,
          },
        );
        finishTurnOrGameOver(
          activeCounter.defenderIdx,
          res.dealtDamage ? activeCounter.attackerIdx : null,
          { drawFocusBoth: !res.dealtDamage },
        );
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
        await sleep(1950);
        setClashVisual(null);
        setActivePlayer(activeCounter.attackerIdx);
        setHideCharacters(false);
        const res = await deliverProjectileImpact(
          activeCounter.attackerIdx,
          activeCounter.defenderIdx,
          activeCounter.incomingContender,
          activeCounter.incomingAssembly,
          {
            damageMult: 1.0,
            effectMult: 1.0,
            surged: false,
            breachedWall: true,
            skipApproach: true,
          },
        );
        finishTurnOrGameOver(
          activeCounter.defenderIdx,
          res.dealtDamage ? activeCounter.attackerIdx : null,
          { drawFocusBoth: !res.dealtDamage },
        );
        return;
      }

      if (resolution.outcome === 'COUNTER_OVERPOWER') {
        // Counter Projectile beat Incoming Projectile -> POWER SURGE (+35% DMG & stronger status effects)!
        retroAudio.playPowerSurge();
        triggerCameraShake('heavy');
        setClashVisual((prev) => (prev ? { ...prev, phase: 'resolve-surge' } : null));
        await sleep(2000);
        setClashVisual(null);
        setActivePlayer(activeCounter.defenderIdx);
        setHideCharacters(false);
        const res = await deliverProjectileImpact(
          activeCounter.defenderIdx,
          activeCounter.attackerIdx,
          contender,
          assembly,
          {
            damageMult: resolution.damageMultiplier,
            effectMult: resolution.effectMultiplier,
            surged: true,
            breachedWall: false,
            skipApproach: true,
          },
        );
        finishTurnOrGameOver(
          activeCounter.defenderIdx,
          res.dealtDamage ? activeCounter.defenderIdx : null,
          { drawFocusBoth: !res.dealtDamage },
        );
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
      await sleep(1950);
      setClashVisual(null);
      setActivePlayer(activeCounter.defenderIdx);
      setHideCharacters(false);
      const res = await deliverProjectileImpact(
        activeCounter.defenderIdx,
        activeCounter.attackerIdx,
        contender,
        assembly,
        {
          damageMult: 1.0,
          effectMult: 1.0,
          surged: false,
          breachedWall: true,
          skipApproach: true,
        },
      );
      finishTurnOrGameOver(
        activeCounter.defenderIdx,
        res.dealtDamage ? activeCounter.defenderIdx : null,
        { drawFocusBoth: !res.dealtDamage },
      );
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

    setArenaFocusPlayer(null);
    clearDamageCounters();
    setAtArena(true);
    await sleep(420);

    const actionId = `act-${Date.now()}`;
    const recoilPx = Math.round(casterRecoilImpulse.x * 0.9);

    // Deliberate Phenomenon Spawning Animation at the active caster's side edge (summon -> tight anticipation pull -> snappy release)
    setCastingPlayer(me);
    retroAudio.playSpellActivation(el, stage1Form, resolved.movementMode === 'STATIONARY');
    showTransientCaption(`Conjuring ${blueprintSummary.spellName}…`, 1220);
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
    await sleep(1280);
    setCastingPlayer(null);

    if (resolved.movementMode === 'STATIONARY') {
      // Hold Stationary Wall in place while giving the opponent a reaction window to Counter & breach mid-cast
      retroAudio.playSpellAttack(el, stage1Form, true);
      setActionVisual((prev) =>
        prev ? { ...prev, phase: 'stationary-pulse', recoilOffset: recoilPx } : null,
      );
    } else {
      retroAudio.playSpellAttack(el, stage1Form, false);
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
      setCounterContext({
        ...incomingCtx,
        incomingPausedU:
          resolved.movementMode === 'PROJECTILE' ? lastReactionPausedURef.current : undefined,
      });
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

  const isFixedMatchShell =
    screen !== 'home' &&
    screen !== 'online-hub' &&
    screen !== 'online-lobby' &&
    screen !== 'admin' &&
    screen !== 'admin-models';

  useEffect(() => {
    if (!isFixedMatchShell || typeof document === 'undefined') return;
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    const prevHtmlOverscroll = html.style.overscrollBehavior;
    const prevBodyOverscroll = body.style.overscrollBehavior;
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overscrollBehavior = 'none';
    window.scrollTo(0, 0);
    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
      html.style.overscrollBehavior = prevHtmlOverscroll;
      body.style.overscrollBehavior = prevBodyOverscroll;
    };
  }, [isFixedMatchShell]);

  return (
    <div
      className={
        !isFixedMatchShell
          ? 'min-h-[100svh] w-full bg-[#14100c] text-[#1f150d]'
          : 'fixed left-0 right-0 w-full overflow-clip bg-[#14100c] text-[#1f150d]'
      }
      style={
        !isFixedMatchShell
          ? undefined
          : { top: 'var(--app-top, 0px)', height: 'var(--app-h, 100%)' }
      }
    >
      {/* Universal Study Preloader (holds Home hidden until desk, fonts, and 3D tome draw cleanly) */}
      <UniversalLoadingScreen
        visible={screen === 'home' && homeLoading}
        message={homeBootDone ? 'Returning to Study…' : 'Preparing Study…'}
        detail="Warming candlelit desk, 3D tome & arcane cards"
      />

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

      {/* Dedicated Card-Playing Scene (Morph -> Tabletop Slam -> Lock Countdown -> Free Any-Direction Swipe / Shatter) */}
      <CardPlayScene
        data={screen === 'match' ? phenoFlash : null}
        canDismiss
        unlockDelaySec={3}
        autoSkipSec={10}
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
        canStampToCard={
          screen === 'match' &&
          !dockLocked &&
          (tutorialActive || (matchSettings.stampMode ?? 'stamp') === 'stamp')
        }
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
        onSkipSection={handleTutorialSkipSection}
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

      {/* Local Match Pause Menu Popup (SFX, Fullscreen, Reset, Exit) */}
      <PauseMenuModal
        open={screen === 'match' && pauseOpen}
        activePlayer={activePlayer}
        muted={muted}
        isFullscreen={isFullscreen}
        onResume={() => {
          retroAudio.playToggle();
          setPauseOpen(false);
        }}
        onToggleMute={handleToggleMute}
        onToggleFullscreen={handleToggleFullscreen}
        onReset={requestLocalRestart}
        onExit={requestLocalGoHome}
      />

      {/* Clash-style Kinetic Callout Popup for Timeout Forfeits & Turn Transitions */}
      <TurnCalloutOverlay callout={screen === 'match' ? turnCallout : null} />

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
          overlayOpen={concordanceOpen || setupOpen}
          onChangeNickname={handleChangeNickname}
          onGoogleSignIn={() => void handleGoogleSignIn()}
          onGoogleSignOut={() => void handleGoogleSignOut()}
          onOpenOnlineHub={() => {
            retroAudio.playToggle();
            setOnlineError(null);
            syncPageUrl('/online');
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
          onSceneReady={handleHomeReady}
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
            navigateHomeWithLoading();
          }}
          onOpenAdmin={
            roleStatus.isAdmin
              ? () => {
                  retroAudio.playToggle();
                  syncPageUrl('/admin');
                  setScreen('admin');
                }
              : undefined
          }
          onClearError={() => setOnlineError(null)}
        />
      ) : screen === 'admin' ? (
        !authResolved ? (
          <UniversalLoadingScreen visible message="Verifying…" detail="Checking access" />
        ) : roleStatus.isAdmin && signedInUser ? (
          <AdminDashboardPage
            currentUser={signedInUser}
            roleStatus={roleStatus}
            onBackHome={() => {
              retroAudio.playToggle();
              navigateHomeWithLoading();
            }}
            onOpenModelManager={() => {
              retroAudio.playToggle();
              syncPageUrl('/admin/models');
              setScreen('admin-models');
            }}
          />
        ) : (
          <NotFoundPage
            onBackHome={() => {
              retroAudio.playToggle();
              navigateHomeWithLoading();
            }}
          />
        )
      ) : screen === 'admin-models' ? (
        !authResolved ? (
          <UniversalLoadingScreen visible message="Verifying…" detail="Checking access" />
        ) : roleStatus.isAdmin ? (
          <ModelManagerPage
            recognizer={recognizerRef.current!}
            signedInUser={signedInUser}
            onBackHome={() => {
              retroAudio.playToggle();
              navigateHomeWithLoading();
            }}
            onOpenAdminConsole={() => {
              retroAudio.playToggle();
              syncPageUrl('/admin');
              setScreen('admin');
            }}
          />
        ) : (
          <NotFoundPage
            onBackHome={() => {
              retroAudio.playToggle();
              navigateHomeWithLoading();
            }}
          />
        )
      ) : screen === 'online-lobby' && roomSnapshot ? (
        <WaitingLobbyScreen
          snapshot={roomSnapshot}
          connectionState={connectionState}
          noticeMessage={onlineNotice}
          rulesErrorMessage={rulesSyncError}
          onClearNotice={() => setOnlineNotice(null)}
          onUpdateSettings={handleUpdateOnlineSettings}
          onToggleReady={(ready) => mpSocketRef.current?.send({ type: 'lobby:set-ready', ready })}
          onChallengeMember={(targetMemberId) => {
            retroAudio.playToggle();
            mpSocketRef.current?.send({ type: 'lobby:challenge-member', targetMemberId });
          }}
          onRespondChallenge={(challengeId, accept) => {
            retroAudio.playToggle();
            mpSocketRef.current?.send({ type: 'lobby:respond-challenge', challengeId, accept });
          }}
          onCancelChallenge={(challengeId) => {
            retroAudio.playToggle();
            mpSocketRef.current?.send({ type: 'lobby:cancel-challenge', challengeId });
          }}
          onKickMember={(targetMemberId) =>
            mpSocketRef.current?.send({ type: 'lobby:kick-member', targetMemberId })
          }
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
          isAdmin={roleStatus.isAdmin}
          onToggleMute={handleToggleMute}
          onToggleFullscreen={handleToggleFullscreen}
          onOpenConcordance={() => {
            retroAudio.playToggle();
            setConcordanceInitialTab('all');
            setConcordanceOpen(true);
          }}
          onReturnToRoom={() => {
            retroAudio.playToggle();
            mpSocketRef.current?.send({ type: 'match:return-to-room' });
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
          }${activePlayer === 0 ? 'bg-drafting-p1' : 'bg-drafting-p2'}`}
        >
          {/* Full-width Active Player Signature Color Bar (P1 Crimson / P2 Cobalt) */}
          <div
            aria-hidden="true"
            className="w-full h-2 mland:h-1 shrink-0 transition-colors duration-200"
            style={{ backgroundColor: activePlayer === 0 ? '#d62828' : '#1d4ed8' }}
          />
          <header
            className={`w-full border-b-[3px] mland:border-b-2 bg-[#201710] text-[#fbf4e4] transition-opacity duration-150 ${
              phenoFlash ? 'opacity-0 pointer-events-none ' : 'opacity-100 '
            }${
              activePlayer === 0
                ? 'border-[#b91c1c]'
                : 'border-[#1d4ed8]'
            }`}
          >
            <div className="w-full max-w-6xl mx-auto px-2.5 sm:px-4 mland:px-2.5 py-1.5 sm:py-2 mland:py-1 flex items-center justify-between gap-2 sm:gap-3 mland:gap-2">
              <div className="flex items-center gap-2 sm:gap-3 mland:gap-1.5 min-w-0">
                <span className="font-px text-[9.5px] sm:text-[12px] mland:text-[8.5px] whitespace-nowrap shrink-0 text-[#f4d18b]">
                  Glyph Mania
                </span>
                <span
                  className={`inline-flex font-px text-[7.5px] sm:text-[8px] mland:text-[6.5px] px-1.5 sm:px-2 mland:px-1.5 py-1 mland:py-0.5 text-[#fbf4e4] border-2 border-[#0d0805] whitespace-nowrap shrink-0 ${
                    activePlayer === 0 ? 'bg-[#b91c1c]' : 'bg-[#1d4ed8]'
                  }`}
                >
                  {tutorialActive ? 'TUTORIAL' : `P${activePlayer + 1} TURN`}
                </span>
              </div>

              {/* Health Bars for both players (desktop & synced mobile landscape) */}
              <div className="hidden md:flex mland:flex items-center gap-2.5 mland:gap-1.5 flex-1 justify-center max-w-[420px] mland:max-w-[300px]">
                <HealthBar
                  hp={fighters[0].hp}
                  maxHp={fighters[0].maxHp}
                  label="P1"
                  labelTone="p1"
                  size="sm"
                  showMax={false}
                  className={`flex-1 max-w-[185px] mland:max-w-[140px] ${activePlayer === 0 ? '' : 'opacity-85'}`}
                />
                <HealthBar
                  hp={fighters[1].hp}
                  maxHp={fighters[1].maxHp}
                  label="P2"
                  labelTone="p2"
                  size="sm"
                  showMax={false}
                  className={`flex-1 max-w-[185px] mland:max-w-[140px] ${activePlayer === 1 ? '' : 'opacity-85'}`}
                />
              </div>

              {/* Right Controls: Candlelit Brass Beveled Square Concordance & Pause Icon Buttons */}
              <div className="flex items-center gap-2 mland:gap-1.5 shrink-0">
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
                  className="w-9 h-9 sm:w-10 sm:h-10 mland:w-7 mland:h-7 bg-[#312318] hover:bg-[#423022] active:translate-y-[1px] border-2 border-[#c6984b] text-[#f4d18b] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                  style={{
                    boxShadow:
                      '0 0 0 2px #0d0805, inset 0 2px 0 rgba(244,209,139,0.16), inset 0 -2px 0 rgba(0,0,0,0.45)',
                  }}
                >
                  <ConcordanceBookIcon monochrome className="w-5 h-5 mland:w-3.5 mland:h-3.5 shrink-0" />
                </button>
                {tutorialActive ? (
                  <div aria-hidden="true" className="w-[116px] sm:w-[132px] mland:w-[88px] shrink-0" />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      retroAudio.playToggle();
                      setPauseOpen(true);
                    }}
                    aria-label="Open Pause Menu"
                    title="Pause Menu (SFX, Fullscreen, Reset, Exit)"
                    className="w-9 h-9 sm:w-10 sm:h-10 mland:w-7 mland:h-7 bg-[#312318] hover:bg-[#423022] active:translate-y-[1px] border-2 border-[#c6984b] text-[#f4d18b] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                    style={{
                      boxShadow:
                        '0 0 0 2px #0d0805, inset 0 2px 0 rgba(244,209,139,0.16), inset 0 -2px 0 rgba(0,0,0,0.45)',
                    }}
                  >
                    <PausePixelIcon className="w-4 h-4 mland:w-3 mland:h-3 shrink-0" />
                  </button>
                )}
              </div>
            </div>
          </header>

          <main
            className={`flex-1 w-full max-w-6xl mx-auto px-3 sm:px-4 mland:px-2.5 py-2 sm:py-3 mland:py-1.5 grid grid-cols-1 lg:grid-cols-12 mland:grid-cols-12 gap-4 sm:gap-5 mland:gap-2.5 items-start transition-opacity duration-150 ${
              phenoFlash ? 'opacity-0 pointer-events-none ' : 'opacity-100 '
            }${tutorialActive ? 'pb-60 sm:pb-52 mland:pb-36' : ''}`}
          >
            <div className="min-w-0 lg:col-span-6 mland:col-span-5 flex flex-col items-center gap-2 sm:gap-2.5 mland:gap-1.5">
              {/* Mobile Portrait Health Bars (hidden on desktop and mobile landscape since header shows them) */}
              <div className="w-full max-w-[316px] sm:max-w-[348px] flex md:hidden mland:hidden items-center gap-2">
                <HealthBar
                  hp={fighters[0].hp}
                  maxHp={fighters[0].maxHp}
                  label="P1"
                  labelTone="p1"
                  size="sm"
                  showMax={false}
                  className={`flex-1 ${activePlayer === 0 ? '' : 'opacity-80'}`}
                />
                <HealthBar
                  hp={fighters[1].hp}
                  maxHp={fighters[1].maxHp}
                  label="P2"
                  labelTone="p2"
                  size="sm"
                  showMax={false}
                  className={`flex-1 ${activePlayer === 1 ? '' : 'opacity-80'}`}
                />
              </div>

              {/* Counter Mode Intel Banner: shows incoming phenomenon stats while Defender drafts counter */}
              {counterContext && (
                <div
                  className={`w-full max-w-[316px] sm:max-w-[348px] mland:max-w-[244px] border-[3px] mland:border-2 px-3 py-2 mland:px-2 mland:py-1 ${
                    activePlayer === 0
                      ? 'border-[#b91c1c] bg-[#efe0c2] pixel-shadow-red-sm'
                      : 'border-[#1d4ed8] bg-[#efe0c2] pixel-shadow-blue-sm'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-px text-[8.5px] mland:text-[6.5px] whitespace-nowrap ${
                        activePlayer === 0 ? 'text-[#991b1b]' : 'text-[#1e3a8a]'
                      }`}
                    >
                      COUNTER MODE
                    </span>
                    <span className="font-px text-[8px] mland:text-[6.5px] text-[#1f150d] tabular-nums whitespace-nowrap">
                      PWR {counterContext.incomingContender.baseClashPower}
                      {counterContext.incomingContender.mode === 'STATIONARY' ? ' ×1.35' : ''}
                    </span>
                  </div>
                  <div className="mt-1 mland:mt-0.5 flex items-start gap-2 text-[17px] mland:text-[13px] leading-snug text-[#1f150d]">
                    <ElementPixelIcon
                      element={counterContext.incomingContender.element}
                      className="w-4 h-4 mland:w-3 mland:h-3 shrink-0 mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <ExpandableText
                        text={counterContext.incomingContender.spellName}
                        className="font-bold leading-snug"
                      />
                    </div>
                  </div>
                  <div className="text-[15px] mland:text-[11.5px] text-[#5a422d] mt-0.5 leading-tight">
                    {ELEMENT_VISUALS[counterContext.incomingContender.element].name} ·{' '}
                    {ALL_FORM_SPECS[counterContext.incomingContender.stage1Form].displayLabel} ·{' '}
                    {counterContext.incomingContender.mode === 'STATIONARY'
                      ? 'Stationary Wall (breach with Projectile)'
                      : 'Incoming Projectile'}
                  </div>
                </div>
              )}

              {/* Dark Beveled Pixel Hourglass Cast Timer */}
              <div data-tutorial-target="cast-timer" className="w-full max-w-[316px] sm:max-w-[348px] mland:max-w-[244px]">
                <HudTimerBar
                  pct={timerPct}
                  label={tutorialActive ? 'FREE' : `${Math.ceil(turnTimeLeftSec)}s`}
                  urgent={Boolean(stunNotice) || timerUrgent}
                  positive={tutorialActive}
                  transitionDurationMs={1000}
                  className={stunNotice ? 'animate-stun-timer-hit' : ''}
                >
                  {stunNotice && (
                    <div
                      key={stunNotice.id}
                      role="status"
                      className="animate-stun-deduct-pop pointer-events-none absolute -top-4 right-2 z-20 font-px text-[11px] mland:text-[8.5px] bg-[#f8ece4] text-[#b91c1c] border-2 border-[#b91c1c] px-2.5 py-1 pixel-shadow-sm whitespace-nowrap"
                    >
                      -{formatSecondsShort(stunNotice.amountSec)} STUN
                    </div>
                  )}
                  {timeUpNotice && (
                    <div
                      role="status"
                      className="mt-1.5 font-px text-[8px] mland:text-[6.5px] text-[#fca5a5] leading-snug"
                    >
                      {timeUpNotice}
                    </div>
                  )}
                </HudTimerBar>
              </div>

              {/* Drawing Pad Wrapper with Compact Single-Row Toolbar Docked Above the Pad */}
              <div
                ref={drawPadWrapperRef}
                className="relative w-full max-w-[316px] sm:max-w-[348px] mland:max-w-[244px] flex flex-col items-center scroll-mt-3"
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
                    ghostPreviews={
                      !tutorialActive && (matchSettings.stampMode ?? 'stamp') === 'preview'
                        ? ghostPreviews
                        : undefined
                    }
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
                    onPlayCard={() => void handlePlayCard()}
                    playBtnRef={playCardBtnRef}
                    playDisabled={dockLocked}
                    playReady={glyph.solid}
                    playLabel={
                      glyph.solid
                        ? counterContext
                          ? `Unleash Counter (${glyph.stability.totalPercent}%)`
                          : `Play Card · P${activePlayer + 1} (${glyph.stability.totalPercent}%)`
                        : 'Fix Blocking Issues to Play'
                    }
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
                        onSelectTool={(nextTool) => {
                          if (drawTool !== nextTool) {
                            retroAudio.playToggle();
                            setDrawTool(nextTool);
                          }
                        }}
                        onClear={() => {
                          commitStrokes([]);
                          setGhostPreviews({});
                          setActiveIssueId(null);
                        }}
                        onToggleGuides={() => setShowGuides((v) => !v)}
                      />
                    }
                  />
                </div>
              </div>
            </div>

            <div className="min-w-0 lg:col-span-6 mland:col-span-7 flex flex-col gap-4 mland:gap-2 pb-6 mland:pb-3">
              <div data-tutorial-target="stability-panel">
                <StabilityPreviewPanel
                  activePlayer={activePlayer}
                  glyph={glyph}
                  castTimeSec={matchSettings.castTimeSec}
                />
              </div>

              {(tutorialActive || (matchSettings.stampMode ?? 'stamp') !== 'none') && (
                <QuickStampBar
                  activePlayer={activePlayer}
                  assistMode={
                    tutorialActive
                      ? 'stamp'
                      : (matchSettings.stampMode ?? 'stamp') === 'preview'
                        ? 'preview'
                        : 'stamp'
                  }
                  strokes={strokes}
                  glyph={glyph}
                  reading={reading}
                  previewSlots={ghostPreviews}
                  disabled={dockLocked}
                  forceOpen={
                    tutorialActive &&
                    (tutorialStampsFocus || currentTutorialBeat.id === 'quick-stamps')
                  }
                  highlighted={
                    tutorialActive &&
                    (tutorialStampsFocus || currentTutorialBeat.id === 'quick-stamps')
                  }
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
                  onTogglePreviewSlots={handleToggleGhostPreview}
                  onPlayCard={() => void handlePlayCard()}
                  playDisabled={dockLocked}
                  playReady={glyph.solid}
                  isStationary={movementMode === 'STATIONARY'}
                  playLabel={
                    glyph.solid
                      ? counterContext
                        ? `Unleash Counter (${glyph.stability.totalPercent}%)`
                        : `Play Card · P${activePlayer + 1} (${glyph.stability.totalPercent}%)`
                      : 'Fix Blocking Issues to Play'
                  }
                />
              )}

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
                  isAdmin={roleStatus.isAdmin}
                />
              </div>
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
            focusPlayer={arenaFocusPlayer}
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
            damageCounters={damageCounters}
            defenceState={defenceState}
            nextTurnPrompt={{
              open: phase === 'awaiting-next' && pendingNextPlayer !== null,
              nextPlayerId: pendingNextPlayer ?? 0,
              nextPlayerName:
                pendingNextPlayer !== null ? fighters[pendingNextPlayer].name : 'Next Player',
            }}
            winner={winner}
            isFullscreen={isFullscreen}
            nightMode={localArenaNightMode}
            onToggleFullscreen={handleToggleFullscreen}
            onCounterCast={() => defenceResolveRef.current?.('counter')}
            onTakeHit={() => defenceResolveRef.current?.('yield')}
            onProceedNextTurn={handleProceedNextTurn}
            onRestart={requestLocalRestart}
            onGoHome={requestLocalGoHome}
            onOpenPause={() => {
              retroAudio.playToggle();
              setPauseOpen(true);
            }}
            reserveTopRightSlot={tutorialActive}
          />
        </div>
      </div>
      )}
    </div>
  );
}
