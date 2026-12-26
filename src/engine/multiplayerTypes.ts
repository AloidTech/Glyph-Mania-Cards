import type { DeductedSigilInfo } from './glyphResolver';
import type {
  ClashContender,
  ClashResolution,
  ElementId,
  FormKey,
  MovementMode,
  SpellFormKey,
  StampAssistMode,
  Stroke,
} from './types';

export type RoomPrivacy = 'public' | 'private';

export type RoomStatus = 'waiting' | 'in-match' | 'paused-disconnect' | 'finished';

export type OnlineMatchPhase =
  | 'intro'
  | 'draw'
  | 'reaction-window'
  | 'counter-draw'
  | 'timeout-deduction'
  | 'round-concluded'
  | 'victory';

export interface OnlineIntroState {
  elapsedMs: number;
  totalMs: number;
  skippedSeats: Array<0 | 1>;
}

export interface LobbySettings {
  privacy: RoomPrivacy;
  maxHp: 60 | 100 | 150;
  castTimeSec: 15 | 20 | 30 | 45 | 60;
  counterTimeSec: 10 | 15 | 20 | 30;
  reactionWindowSec: 10 | 15 | 20;
  stampMode: StampAssistMode;
}

export const DEFAULT_LOBBY_SETTINGS: LobbySettings = {
  privacy: 'public',
  maxHp: 100,
  castTimeSec: 30,
  counterTimeSec: 15,
  reactionWindowSec: 10,
  stampMode: 'stamp',
};

export interface SeatSummary {
  seat: 0 | 1;
  nickname: string;
  uid: string | null;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
}

export interface PublicRoomListing {
  code: string;
  hostNickname: string;
  playerCount: number;
  maxPlayers: 2;
  maxHp: number;
  castTimeSec: number;
  counterTimeSec: number;
  createdAt: number;
}

export interface OnlineStandingWall {
  element: ElementId;
  form: SpellFormKey;
  spellName: string;
  hp: number;
  maxHp: number;
  turnsLeft: number;
  contender: ClashContender;
}

export interface OnlinePendingIncoming {
  attackerId: 0 | 1;
  contender: ClashContender;
  castTimeSec: number;
}

export interface OpponentDraftState {
  seat: 0 | 1;
  stabilityPercent: number;
  hasInk: boolean;
  movementMode: MovementMode;
  strokeCount: number;
}

export interface OnlineFighterSnapshot {
  seat: 0 | 1;
  name: string;
  hp: number;
  maxHp: number;
  stunSec: number;
  wallStreak: number;
  standingWall: OnlineStandingWall | null;
}

export interface DisconnectPauseState {
  disconnectedSeat: 0 | 1;
  disconnectedName: string;
  pausedAt: number;
  graceRemainingMs: number;
  graceTotalMs: number;
  canClaimForfeit: boolean;
  waitingExtended: boolean;
}

export interface OnlineActivePreviewState {
  seq: number;
  casterSeat: 0 | 1;
  casterName: string;
  opponentName: string;
  isCounter: boolean;
  lockRemainingMs: number;
  lockTotalMs: number;
  unlocked: boolean;
  spellName: string;
  element: ElementId;
  mode: MovementMode;
  isWall: boolean;
  wallStrength: number;
  clashPower: number;
  stage1Form: FormKey | 'base';
  stage2Form: FormKey | null;
  totalDamage: number;
  statusLabel: string;
  penetration: number;
  durationSec: number;
  roll: number;
  requiredStability: number;
  strokes?: Stroke[];
}

export interface OnlineTimeoutDeductionState {
  seq: number;
  seat: 0 | 1;
  playerName: string;
  opponentName: string;
  isCounterMode: boolean;
  incomingSpellName?: string;
  deductedSlots: DeductedSigilInfo[];
  lostStabilityPercent: number;
  originalPotentialPercent: number;
  finalStabilityPercent: number;
  salvagedSolid: boolean;
  autoResolveRemainingMs: number;
  autoResolveTotalMs: number;
}

export interface OnlineRoundConcludedState {
  seq: number;
  nextPlayerSeat: 0 | 1;
  nextPlayerName: string;
  summaryTitle: string;
  summaryDetail: string;
}

export interface OnlineMatchSnapshot {
  phase: OnlineMatchPhase;
  turnNumber: number;
  activePlayer: 0 | 1;
  /** Who is currently drawing (activePlayer in 'draw', defender in 'counter-draw'). */
  drawingSeat: 0 | 1 | null;
  /** Who is deciding Take Hit vs Counter during 'reaction-window'. */
  reactingSeat: 0 | 1 | null;
  timerRemainingMs: number;
  timerTotalMs: number;
  /** True while the server holds the active countdown until the acting player finishes viewing previews and loads their interactive screen. */
  timerPaused: boolean;
  /** Monotonic server event sequence number for synchronizing phase-ready handshakes. */
  eventSeq: number;
  /** Stun penalty (seconds) deducted at the start of the current turn, if any. */
  lastStunAppliedSec: number;
  fighters: [OnlineFighterSnapshot, OnlineFighterSnapshot];
  pendingIncoming: OnlinePendingIncoming | null;
  opponentDraft: OpponentDraftState;
  /** Server-authoritative synchronized Spell Card Preview state (10s lock, caster-only swipe). */
  activePreview: OnlineActivePreviewState | null;
  /** Server-authoritative Time's Up Invalid/Non-Solid Glyph Deduction popup state. */
  pendingDeduction: OnlineTimeoutDeductionState | null;
  /** Server-authoritative post-round pause waiting for the next player's button press. */
  roundConcluded: OnlineRoundConcludedState | null;
  /** Server-authoritative pre-duel Duelist Showcase & 3-2-1-DRAW intro state. */
  intro: OnlineIntroState | null;
  winnerSeat: 0 | 1 | null;
  winReason: 'ko' | 'forfeit' | null;
}

export interface RoomSnapshot {
  code: string;
  status: RoomStatus;
  settings: LobbySettings;
  seats: [SeatSummary | null, SeatSummary | null];
  mySeat: 0 | 1;
  match: OnlineMatchSnapshot | null;
  disconnectPause: DisconnectPauseState | null;
}

/**
 * Broadcast on cast (primary or counter) so the opponent's Card Back 3D-flips to reveal
 * the exact drawn strokes, followed by Attack Preview Banner + Arena playback.
 */
export interface CastRevealEvent {
  seq: number;
  casterSeat: 0 | 1;
  casterName: string;
  isCounter: boolean;
  strokes: Stroke[];
  movementMode: MovementMode;
  spellTitle: string;
  element: ElementId | null;
  firstForm: FormKey | null;
  lastForm: FormKey | null;
  stabilityPercent: number;
  solid: boolean;
  succeeded: boolean;
  roll: number;
  requiredStability: number;
  timedOut: boolean;
  salvageNote: string | null;
  rejectReason: string | null;
  /** Populated when a solid spell succeeded on its stability roll. */
  contender: ClashContender | null;
  /** Populated when this cast triggered an immediate clash (counter vs incoming, or vs standing wall). */
  clash: ClashResolution | null;
  /** Incoming contender for clash animation pairing. */
  incomingContender: ClashContender | null;
  /** Direct resolution outcome if no reaction window is needed (wall cast, misfire, clash, or auto-wall). */
  directDamageToSeat: 0 | 1 | null;
  directDamageAmount: number;
  directElement: ElementId | null;
  directBoosted: boolean;
  directStunSec: number;
  /** Backlash damage (e.g. Wall Overload or Dual Wall Overload recoil). */
  backlashSeat: 0 | 1 | 'both' | null;
  backlashAmount: number;
  /** Opens defender's reaction window after card flip & preview finish. */
  opensReactionWindow: boolean;
  /** Mandatory wait (ms) before the caster can swipe to unleash the spell preview (e.g. 10000ms). */
  previewLockMs?: number;
  /** Authoritative post-event snapshot synced to both clients. */
  snapshot: RoomSnapshot;
}

export interface DirectHitEvent {
  seq: number;
  attackerSeat: 0 | 1;
  defenderSeat: 0 | 1;
  contender: ClashContender;
  damage: number;
  stunSec: number;
  blockedByWall: boolean;
  clash: ClashResolution | null;
  wallContender?: ClashContender | null;
  snapshot: RoomSnapshot;
}

export interface RoomActionNotice {
  level: 'info' | 'warning' | 'error';
  message: string;
}

export type ServerWsMessage =
  | { type: 'room:state'; snapshot: RoomSnapshot }
  | { type: 'room:draft-update'; draft: OpponentDraftState }
  | {
      type: 'room:timer-sync';
      phase: OnlineMatchPhase;
      timerRemainingMs: number;
      timerTotalMs: number;
      timerPaused?: boolean;
    }
  | { type: 'match:cast-reveal'; event: CastRevealEvent }
  | { type: 'match:cast-rejected'; message: string }
  | {
      type: 'match:preview-tick';
      seq: number;
      lockRemainingMs: number;
      lockTotalMs: number;
      unlocked: boolean;
    }
  | { type: 'match:preview-released'; seq: number; event?: CastRevealEvent; snapshot: RoomSnapshot }
  | {
      type: 'match:deduction-tick';
      seq: number;
      autoResolveRemainingMs: number;
      autoResolveTotalMs: number;
    }
  | { type: 'match:direct-hit'; event: DirectHitEvent }
  | { type: 'room:disconnect-pause'; pause: DisconnectPauseState; snapshot: RoomSnapshot }
  | { type: 'room:reconnected'; reconnectedSeat: 0 | 1; reconnectedName: string; snapshot: RoomSnapshot }
  | { type: 'room:notice'; notice: RoomActionNotice }
  | { type: 'room:kicked'; reason: string }
  | { type: 'room:closed'; reason: string }
  | { type: 'pong'; serverTime: number };

export type ClientWsMessage =
  | { type: 'ping'; clientTime: number }
  | { type: 'lobby:update-settings'; settings: Partial<LobbySettings> }
  | { type: 'lobby:set-ready'; ready: boolean }
  | { type: 'lobby:start-match' }
  | { type: 'lobby:kick-guest' }
  | { type: 'lobby:leave' }
  | { type: 'match:draft-progress'; strokes: Stroke[]; movementMode: MovementMode }
  | { type: 'match:submit-cast'; strokes: Stroke[]; movementMode: MovementMode }
  | { type: 'match:release-preview'; seq: number }
  | { type: 'match:deduction-choice'; seq: number; choice: 'cast' | 'pass' }
  | { type: 'match:proceed-next-turn'; seq: number }
  | { type: 'match:reaction-choice'; choice: 'take-hit' | 'counter' }
  | { type: 'match:phase-ready'; phase: OnlineMatchPhase; seq: number }
  | { type: 'match:skip-intro' }
  | { type: 'match:keep-waiting' }
  | { type: 'match:forfeit-claim' }
  | { type: 'match:rematch' };
