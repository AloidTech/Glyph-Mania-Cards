import type {
  ClashContender,
  ClashResolution,
  ElementId,
  FormKey,
  MovementMode,
  SpellFormKey,
  Stroke,
} from './types';
import type { DeductedSigilInfo } from './glyphResolver';
import type { ArenaTimeOfDay, StampAssistMode } from './types';

export type RoomPrivacy = 'public' | 'private';

export type RoomStatus = 'waiting' | 'in-match' | 'paused-disconnect' | 'finished';

export type RoomMaxPlayers = 2 | 4 | 6 | 8;

export interface LobbySettings {
  privacy: RoomPrivacy;
  maxPlayers: RoomMaxPlayers;
  maxHp: 60 | 100 | 150;
  castTimeSec: 15 | 20 | 30 | 45 | 60;
  counterTimeSec: 15 | 20 | 30 | 45;
  reactionWindowSec: 5 | 6 | 7 | 8 | 9 | 10;
  stampMode: StampAssistMode;
  arenaTimeOfDay: ArenaTimeOfDay;
}

export const DEFAULT_LOBBY_SETTINGS: LobbySettings = {
  privacy: 'public',
  maxPlayers: 2,
  maxHp: 150,
  castTimeSec: 30,
  counterTimeSec: 20,
  reactionWindowSec: 5,
  stampMode: 'stamp',
  arenaTimeOfDay: 'random',
};

export type RoomMemberStatus = 'lobby' | 'ready' | 'matching' | 'in-battle' | 'disconnected';

export interface SeatSummary {
  seat: 0 | 1;
  memberId?: string;
  nickname: string;
  uid: string | null;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
}

export interface RoomMemberSummary {
  memberId: string;
  nickname: string;
  uid: string | null;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  status: RoomMemberStatus;
  activeMatchId: string | null;
  activeOpponentId: string | null;
  activeOpponentName: string | null;
  matchSeat: 0 | 1 | null;
}

export interface RoomChallengeSummary {
  challengeId: string;
  challengerId: string;
  challengerName: string;
  targetId: string;
  targetName: string;
  createdAt: number;
  expiresAt: number;
}

export interface RoomMatchPairing {
  pairingId: string;
  matchId: string | null;
  phase: 'starting' | 'active';
  p0Id: string;
  p0Name: string;
  p1Id: string;
  p1Name: string;
  createdAt: number;
  startsAt: number;
}

export type OpponentMatchPresence =
  | 'connected'
  | 'reconnecting'
  | 'in-room'
  | 'left-room';

export interface OpponentLiveStatus {
  memberId: string;
  nickname: string;
  presence: OpponentMatchPresence;
  activityLabel: string;
}

export interface PublicRoomListing {
  code: string;
  hostNickname: string;
  playerCount: number;
  maxPlayers: RoomMaxPlayers;
  activeMatchCount: number;
  maxHp: number;
  castTimeSec: number;
  counterTimeSec: number;
  createdAt: number;
}

export interface StandingWallSnapshot {
  element: ElementId;
  form: SpellFormKey;
  spellName: string;
  hp: number;
  maxHp: number;
  turnsLeft: number;
  contender: ClashContender;
}

export interface OnlineFighterSnapshot {
  seat: 0 | 1;
  name: string;
  hp: number;
  maxHp: number;
  stunSec: number;
  wallStreak: number;
  standingWall: StandingWallSnapshot | null;
}

export interface OpponentDraftState {
  seat: 0 | 1;
  stabilityPercent: number;
  hasInk: boolean;
  movementMode: MovementMode;
  strokeCount: number;
}

export interface OnlinePendingIncoming {
  attackerId: 0 | 1;
  contender: ClashContender;
  castTimeSec: number;
}

export interface OnlineActivePreviewState {
  seq: number;
  casterSeat: 0 | 1;
  casterName: string;
  opponentName: string;
  isCounter: boolean;
  spellName: string;
  element: ElementId;
  mode: MovementMode;
  isWall: boolean;
  wallStrength: number;
  clashPower: number;
  stage1Form: SpellFormKey;
  stage2Form: FormKey | null;
  totalDamage: number;
  statusLabel: string;
  penetration: number;
  durationSec: number;
  roll: number;
  requiredStability: number;
  strokes: Stroke[];
  lockRemainingMs: number;
  lockTotalMs: number;
  unlocked: boolean;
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

export interface OnlineIntroState {
  elapsedMs: number;
  totalMs: number;
  skippedSeats: Array<0 | 1>;
}

export type OnlineMatchPhase =
  | 'intro'
  | 'draw'
  | 'timeout-deduction'
  | 'reaction-window'
  | 'counter-draw'
  | 'round-concluded'
  | 'victory';

export interface OnlineMatchSnapshot {
  matchId: string;
  phase: OnlineMatchPhase;
  turnNumber: number;
  activePlayer: 0 | 1;
  drawingSeat: 0 | 1 | null;
  reactingSeat: 0 | 1 | null;
  timerRemainingMs: number;
  timerTotalMs: number;
  timerPaused?: boolean;
  eventSeq: number;
  lastStunAppliedSec: number;
  fighters: [OnlineFighterSnapshot, OnlineFighterSnapshot];
  pendingIncoming: OnlinePendingIncoming | null;
  opponentDraft: OpponentDraftState;
  activePreview: OnlineActivePreviewState | null;
  pendingDeduction: OnlineTimeoutDeductionState | null;
  roundConcluded: OnlineRoundConcludedState | null;
  intro: OnlineIntroState | null;
  winnerSeat: 0 | 1 | null;
  winReason: 'ko' | 'forfeit' | null;
  arenaNightMode?: boolean;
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

export interface RoomSnapshot {
  code: string;
  /** Per-viewer status: 'waiting' while viewer is in the room lobby, or their active match status while dueling. */
  status: RoomStatus;
  settings: LobbySettings;
  /** Legacy 2-slot summary representing [You/Match P1, Paired Opponent/Match P2]. */
  seats: [SeatSummary | null, SeatSummary | null];
  mySeat: 0 | 1;
  myMemberId: string;
  isHost: boolean;
  /** Member ID of whoever last accepted your challenge (or whose challenge you accepted). */
  lastPairedMemberId: string | null;
  /** Fallback name when the last paired member has already left the room. */
  lastPairedNickname: string | null;
  /** Full room roster with live statuses. */
  members: RoomMemberSummary[];
  /** Active or starting 1v1 pairings inside this room (visible to everyone in the lobby). */
  activePairings: RoomMatchPairing[];
  /** Pending challenges addressed to you. */
  incomingChallenges: RoomChallengeSummary[];
  /** Your active outgoing challenge, if any. */
  outgoingChallenge: RoomChallengeSummary | null;
  /** Live status of the opponent currently dueling with you (when in a match). */
  opponentStatus: OpponentLiveStatus | null;
  match: OnlineMatchSnapshot | null;
  disconnectPause: DisconnectPauseState | null;
}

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
  contender: ClashContender | null;
  clash: ClashResolution | null;
  incomingContender: ClashContender | null;
  directDamageToSeat: 0 | 1 | null;
  directDamageAmount: number;
  directElement: ElementId | null;
  directBoosted: boolean;
  directStunSec: number;
  backlashSeat: 0 | 1 | 'both' | null;
  backlashAmount: number;
  opensReactionWindow: boolean;
  previewLockMs?: number;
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
  wallContender: ClashContender | null;
  snapshot: RoomSnapshot;
}

export interface RoomNotice {
  level: 'info' | 'warning' | 'error';
  message: string;
}

export type ClientWsMessage =
  | { type: 'ping'; clientTime: number }
  | { type: 'lobby:update-settings'; settings: Partial<LobbySettings> }
  | { type: 'lobby:set-ready'; ready: boolean }
  | { type: 'lobby:challenge-member'; targetMemberId: string }
  | { type: 'lobby:respond-challenge'; challengeId: string; accept: boolean }
  | { type: 'lobby:cancel-challenge'; challengeId?: string }
  | { type: 'lobby:kick-member'; targetMemberId: string }
  | { type: 'lobby:kick-guest' }
  | { type: 'lobby:start-match' }
  | { type: 'lobby:leave' }
  | { type: 'match:skip-intro' }
  | { type: 'match:draft-progress'; strokes: Stroke[]; movementMode: MovementMode }
  | { type: 'match:submit-cast'; strokes: Stroke[]; movementMode: MovementMode }
  | { type: 'match:deduction-choice'; seq: number; choice: 'cast' | 'pass' }
  | { type: 'match:release-preview'; seq: number }
  | { type: 'match:proceed-next-turn'; seq: number }
  | { type: 'match:reaction-choice'; choice: 'counter' | 'take-hit' }
  | { type: 'match:phase-ready'; phase: OnlineMatchPhase; seq: number }
  | { type: 'match:keep-waiting' }
  | { type: 'match:forfeit-claim' }
  | { type: 'match:rematch' }
  | { type: 'match:return-to-room' };

export type ServerWsMessage =
  | { type: 'pong'; serverTime: number }
  | { type: 'room:state'; snapshot: RoomSnapshot }
  | { type: 'room:challenge-received'; challenge: RoomChallengeSummary; snapshot: RoomSnapshot }
  | { type: 'room:match-starting'; pairing: RoomMatchPairing; snapshot: RoomSnapshot }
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
  | { type: 'match:preview-released'; seq: number; event?: CastRevealEvent; snapshot?: RoomSnapshot }
  | {
      type: 'match:deduction-tick';
      seq: number;
      autoResolveRemainingMs: number;
      autoResolveTotalMs: number;
    }
  | { type: 'match:direct-hit'; event: DirectHitEvent }
  | { type: 'room:disconnect-pause'; pause: DisconnectPauseState; snapshot: RoomSnapshot }
  | {
      type: 'room:reconnected';
      reconnectedSeat: 0 | 1;
      reconnectedName: string;
      snapshot: RoomSnapshot;
    }
  | { type: 'room:notice'; notice: RoomNotice }
  | { type: 'room:kicked'; reason: string }
  | { type: 'room:closed'; reason: string };

export type ActivePlayerMode = 'local' | 'tutorial' | 'online' | 'home' | 'admin';

export type OnlinePlayerRoomStage =
  | 'lobby'
  | 'ready'
  | 'starting'
  | 'in-match'
  | 'paused-disconnect';

export interface OnlineRoomPlayerInfo {
  roomCode: string;
  memberId: string;
  nickname: string;
  uid: string | null;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  stage: OnlinePlayerRoomStage;
  opponentNickname: string | null;
  turnNumber: number | null;
  matchPhase: OnlineMatchPhase | null;
  createdAt: number;
  lastActionAt: number;
}

export interface ActivePlayerPresencePayload {
  sessionId: string;
  mode: ActivePlayerMode;
  nickname: string;
  uid: string | null;
  email: string | null;
  detail: string;
  roomCode?: string | null;
  leaving?: boolean;
}

export interface ActivePlayerEntry {
  id: string;
  sessionId: string | null;
  mode: ActivePlayerMode;
  nickname: string;
  uid: string | null;
  email: string | null;
  detail: string;
  roomCode: string | null;
  roomStage: OnlinePlayerRoomStage | null;
  opponentNickname: string | null;
  isHost: boolean | null;
  connected: boolean;
  startedAt: number;
  lastSeenAt: number;
  source: 'presence' | 'room' | 'merged';
}

export interface ActivePlayersSnapshot {
  generatedAt: number;
  counts: {
    total: number;
    playing: number;
    local: number;
    tutorial: number;
    online: number;
    menu: number;
  };
  roomsCount: number;
  activeOnlineMatchesCount: number;
  players: ActivePlayerEntry[];
}

