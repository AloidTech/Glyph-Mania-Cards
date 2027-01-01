import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  buildClashContender,
  evaluateWallStreakPolicy,
  resolvePhenomenonClash,
} from '../src/engine/clashEngine.ts';
import {
  resolveGlyph,
  salvageGlyphOnTimeout,
  type DeductedSigilInfo,
} from '../src/engine/glyphResolver.ts';
import {
  DEFAULT_LOBBY_SETTINGS,
  type CastRevealEvent,
  type ClientWsMessage,
  type DirectHitEvent,
  type DisconnectPauseState,
  type LobbySettings,
  type OnlineActivePreviewState,
  type OnlineFighterSnapshot,
  type OnlineIntroState,
  type OnlineMatchSnapshot,
  type OnlinePendingIncoming,
  type OnlinePlayerRoomStage,
  type OnlineRoomPlayerInfo,
  type OnlineRoundConcludedState,
  type OnlineTimeoutDeductionState,
  type OpponentDraftState,
  type OpponentLiveStatus,
  type PublicRoomListing,
  type RoomChallengeSummary,
  type RoomMatchPairing,
  type RoomMaxPlayers,
  type RoomMemberStatus,
  type RoomMemberSummary,
  type RoomSnapshot,
  type RoomStatus,
  type SeatSummary,
  type ServerWsMessage,
} from '../src/engine/multiplayerTypes.ts';
import {
  assemblePhenomenon,
  createSideViewBasis,
} from '../src/engine/phenomenonEngine.ts';
import {
  computeElementStunPenaltySec,
  ELEMENT_VISUALS,
  FORM_SPECS,
  ingestReading,
  SLOT_GUIDE_BOX,
} from '../src/engine/sigilRegistry.ts';
import type {
  ClashContender,
  ClashResolution,
  MovementMode,
  RawReading,
  ResolvedGlyph,
  SlotKey,
  Stroke,
} from '../src/engine/types.ts';
import {
  serverGlyphRecognizer,
  validateAndSanitizeStrokes,
} from './serverRecognizer.ts';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DISCONNECT_GRACE_MS = 20_000;
const HEARTBEAT_TIMEOUT_MS = 20_000;
const ROOM_IDLE_TTL_MS = 30 * 60_000;
const DRAFT_THROTTLE_MS = 550;
const MAX_ACTIVE_ROOMS = 200;
const PREVIEW_INTRO_MS = 1_900;
const PREVIEW_HOLD_SEC = 4;
const PREVIEW_LOCK_MS = PREVIEW_INTRO_MS + PREVIEW_HOLD_SEC * 1_000;
// Auto-skip preview 10 seconds after landing regardless of caster input
const PREVIEW_SAFETY_MS = PREVIEW_INTRO_MS + 10_000;
const DEDUCTION_AUTO_RESOLVE_MS = 30_000;
const MIN_STUNNED_TURN_SEC = 6;
const MATCH_INTRO_DURATION_MS = 6_250;
const CHALLENGE_TTL_MS = 25_000;
const MATCH_START_SHOWCASE_MS = 2_400;

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

export interface SignedSessionPayload {
  roomCode: string;
  memberId: string;
  nickname: string;
  uid: string | null;
  iat: number;
}

interface WsTicket {
  roomCode: string;
  memberId: string;
  expiresAt: number;
}

interface InternalMember {
  memberId: string;
  nickname: string;
  uid: string | null;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  socket: WebSocket | null;
  activeMatchId: string | null;
  startingPairingId: string | null;
  lastPairedMemberId: string | null;
  lastPairedNickname: string | null;
  lastPongAt: number;
  lastDraftEvalAt: number;
  lastActionAt: number;
  lastChallengeAt: number;
}

interface InternalChallenge {
  challengeId: string;
  challengerId: string;
  challengerName: string;
  targetId: string;
  targetName: string;
  createdAt: number;
  expiresAt: number;
}

interface InternalPairing {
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

interface PhaseReadyGate {
  seat: 0 | 1;
  phase: OnlineMatchSnapshot['phase'];
  seq: number;
  safetyDeadline: number;
}

interface ActivePreviewGate {
  seq: number;
  casterSeat: 0 | 1;
  unlockAt: number;
  lockTotalMs: number;
  safetyDeadline: number;
  lastBroadcastSec: number;
  unlockedBroadcasted: boolean;
  previewData: Omit<OnlineActivePreviewState, 'lockRemainingMs' | 'lockTotalMs' | 'unlocked'>;
  revealEventBase: CastRevealEvent;
}

interface InternalPendingDeduction {
  seq: number;
  seat: 0 | 1;
  playerName: string;
  opponentName: string;
  isCounterMode: boolean;
  incomingSpellName?: string;
  movementMode: MovementMode;
  prunedStrokes: Stroke[];
  salvagedGlyph: ResolvedGlyph;
  salvageNote: string | null;
  deductedSlots: DeductedSigilInfo[];
  lostStabilityPercent: number;
  originalPotentialPercent: number;
  finalStabilityPercent: number;
  salvagedSolid: boolean;
  autoResolveAt: number;
  autoResolveTotalMs: number;
  lastBroadcastSec: number;
}

interface InternalIntroState {
  startedAt: number;
  totalMs: number;
  pausedElapsedMs: number | null;
  skippedSeats: Set<0 | 1>;
}

interface InternalMatch {
  matchId: string;
  pairingId: string;
  participantIds: [string, string];
  participantNames: [string, string];
  status: 'in-match' | 'paused-disconnect' | 'finished';
  settings: LobbySettings;
  arenaNightMode: boolean;
  disconnectPause: DisconnectPauseState | null;
  phase: OnlineMatchSnapshot['phase'];
  turnNumber: number;
  activePlayer: 0 | 1;
  drawingSeat: 0 | 1 | null;
  reactingSeat: 0 | 1 | null;
  timerRemainingMs: number;
  timerTotalMs: number;
  playbackHoldUntil: number;
  phaseReadyGate: PhaseReadyGate | null;
  activePreview: ActivePreviewGate | null;
  pendingDeduction: InternalPendingDeduction | null;
  roundConcluded: OnlineRoundConcludedState | null;
  introState: InternalIntroState | null;
  consecutiveWallCasts: number;
  lastStunAppliedSec: number;
  fighters: [OnlineFighterSnapshot, OnlineFighterSnapshot];
  pendingIncoming: OnlinePendingIncoming | null;
  opponentDraft: OpponentDraftState;
  privateDraftStrokes: Stroke[];
  privateDraftMode: MovementMode;
  lastDraftRecognized: { fingerprint: string; raw: RawReading } | null;
  winnerSeat: 0 | 1 | null;
  winReason: 'ko' | 'forfeit' | null;
  eventSeq: number;
  resolvingCast: boolean;
}

interface InternalRoom {
  code: string;
  settings: LobbySettings;
  members: Map<string, InternalMember>;
  challenges: Map<string, InternalChallenge>;
  pairings: Map<string, InternalPairing>;
  matches: Map<string, InternalMatch>;
  createdAt: number;
  lastActivityAt: number;
}

function removeStrokesInSlotServer(strokes: Stroke[], slot: SlotKey): Stroke[] {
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

function fingerprintStrokes(strokes: Stroke[]): string {
  if (strokes.length === 0) return '0';
  const parts: string[] = [String(strokes.length)];
  for (const s of strokes) {
    const pts = s.points;
    if (pts.length === 0) {
      parts.push('e');
      continue;
    }
    const first = pts[0];
    const mid = pts[pts.length >> 1];
    const last = pts[pts.length - 1];
    parts.push(
      `${pts.length}:${Math.round(first.x * 1000)},${Math.round(first.y * 1000)}:${Math.round(mid.x * 1000)},${Math.round(mid.y * 1000)}:${Math.round(last.x * 1000)},${Math.round(last.y * 1000)}`,
    );
  }
  return parts.join('|');
}

export function sanitizeNicknameServer(raw: unknown): string {
  const str = typeof raw === 'string' ? raw : '';
  const cleaned = str.replace(/[^a-zA-Z0-9 _-]/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Scribe';
  return cleaned.slice(0, 16);
}

export function sanitizeRoomCode(raw: unknown): string {
  const str = typeof raw === 'string' ? raw : '';
  return str.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

function sanitizeId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

function signSession(payload: SignedSessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SignedSessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as SignedSessionPayload;
    if (
      typeof parsed.roomCode !== 'string' ||
      typeof parsed.memberId !== 'string' ||
      parsed.memberId.length === 0
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const VALID_MAX_PLAYERS: RoomMaxPlayers[] = [2, 4, 6, 8];

function normalizeSettings(
  current: LobbySettings,
  patch: Partial<LobbySettings> | undefined,
  minPlayers = 2,
): LobbySettings {
  if (!patch) return { ...current };
  const next = { ...current };
  if (patch.privacy === 'public' || patch.privacy === 'private') {
    next.privacy = patch.privacy;
  }
  if (
    patch.maxPlayers === 2 ||
    patch.maxPlayers === 4 ||
    patch.maxPlayers === 6 ||
    patch.maxPlayers === 8
  ) {
    const clamped =
      VALID_MAX_PLAYERS.find((cap) => cap >= Math.max(patch.maxPlayers!, minPlayers)) ?? 8;
    next.maxPlayers = clamped;
  }
  if (patch.maxHp === 60 || patch.maxHp === 100 || patch.maxHp === 150) {
    next.maxHp = patch.maxHp;
  }
  if (
    patch.castTimeSec === 15 ||
    patch.castTimeSec === 20 ||
    patch.castTimeSec === 30 ||
    patch.castTimeSec === 45 ||
    patch.castTimeSec === 60
  ) {
    next.castTimeSec = patch.castTimeSec;
  }
  if (
    patch.counterTimeSec === 15 ||
    patch.counterTimeSec === 20 ||
    patch.counterTimeSec === 30 ||
    patch.counterTimeSec === 45
  ) {
    next.counterTimeSec = patch.counterTimeSec;
  } else if (
    next.counterTimeSec !== 15 &&
    next.counterTimeSec !== 20 &&
    next.counterTimeSec !== 30 &&
    next.counterTimeSec !== 45
  ) {
    next.counterTimeSec = DEFAULT_LOBBY_SETTINGS.counterTimeSec;
  }
  if (
    patch.reactionWindowSec === 5 ||
    patch.reactionWindowSec === 6 ||
    patch.reactionWindowSec === 7 ||
    patch.reactionWindowSec === 8 ||
    patch.reactionWindowSec === 9 ||
    patch.reactionWindowSec === 10
  ) {
    next.reactionWindowSec = patch.reactionWindowSec;
  } else if (
    next.reactionWindowSec !== 5 &&
    next.reactionWindowSec !== 6 &&
    next.reactionWindowSec !== 7 &&
    next.reactionWindowSec !== 8 &&
    next.reactionWindowSec !== 9 &&
    next.reactionWindowSec !== 10
  ) {
    next.reactionWindowSec = DEFAULT_LOBBY_SETTINGS.reactionWindowSec;
  }
  if (
    patch.stampMode === 'stamp' ||
    patch.stampMode === 'preview' ||
    patch.stampMode === 'none'
  ) {
    next.stampMode = patch.stampMode;
  }
  if (
    patch.arenaTimeOfDay === 'day' ||
    patch.arenaTimeOfDay === 'night' ||
    patch.arenaTimeOfDay === 'random'
  ) {
    next.arenaTimeOfDay = patch.arenaTimeOfDay;
  }
  return next;
}

function makeFighter(seat: 0 | 1, name: string, maxHp: number): OnlineFighterSnapshot {
  return {
    seat,
    name,
    hp: maxHp,
    maxHp,
    stunSec: 0,
    wallStreak: 0,
    standingWall: null,
  };
}

function buildSpellTitle(glyph: ResolvedGlyph): string {
  if (!glyph.element) return 'Unformed Spell';
  const elName = ELEMENT_VISUALS[glyph.element].name;
  if (glyph.forms.first && glyph.forms.last) {
    return `${elName} ${FORM_SPECS[glyph.forms.first].displayLabel}→${FORM_SPECS[glyph.forms.last].displayLabel}`;
  }
  if (glyph.forms.first) {
    return `${elName} ${FORM_SPECS[glyph.forms.first].displayLabel}`;
  }
  if (glyph.forms.last) {
    return `${elName} ${FORM_SPECS[glyph.forms.last].displayLabel}`;
  }
  return `${elName} ${glyph.movementMode === 'STATIONARY' ? 'Ward' : 'Bolt'}`;
}

export class MultiplayerRoomManager {
  private rooms = new Map<string, InternalRoom>();
  private tickets = new Map<string, WsTicket>();
  private ipRoomCreateLog = new Map<string, number[]>();
  private tickInterval: ReturnType<typeof setInterval>;

  constructor() {
    this.tickInterval = setInterval(() => {
      this.tickRooms();
    }, 100);
  }

  public destroy(): void {
    clearInterval(this.tickInterval);
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 30; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += ROOM_CODE_CHARS[crypto.randomInt(ROOM_CODE_CHARS.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return crypto.randomBytes(3).toString('hex').toUpperCase();
  }

  private issueTicket(roomCode: string, memberId: string): string {
    const token = crypto.randomBytes(24).toString('base64url');
    this.tickets.set(token, {
      roomCode,
      memberId,
      expiresAt: Date.now() + 45_000,
    });
    return token;
  }

  public consumeTicket(ticket: string): WsTicket | null {
    const entry = this.tickets.get(ticket);
    if (!entry) return null;
    this.tickets.delete(ticket);
    if (Date.now() > entry.expiresAt) return null;
    return entry;
  }

  private checkCreateRateLimit(ip: string): boolean {
    const now = Date.now();
    const history = (this.ipRoomCreateLog.get(ip) ?? []).filter((t) => now - t < 60_000);
    if (history.length >= 12) return false;
    history.push(now);
    this.ipRoomCreateLog.set(ip, history);
    return true;
  }

  private getHostMember(room: InternalRoom): InternalMember | null {
    for (const m of room.members.values()) {
      if (m.isHost) return m;
    }
    return room.members.values().next().value ?? null;
  }

  private getMemberStatus(member: InternalMember): RoomMemberStatus {
    if (!member.connected) return 'disconnected';
    if (member.startingPairingId) return 'matching';
    if (member.activeMatchId) return 'in-battle';
    return member.ready ? 'ready' : 'lobby';
  }

  private getMemberMatchSeat(match: InternalMatch, memberId: string): 0 | 1 | null {
    if (match.participantIds[0] === memberId) return 0;
    if (match.participantIds[1] === memberId) return 1;
    return null;
  }

  private getMatchParticipants(
    room: InternalRoom,
    match: InternalMatch,
  ): Array<{ seat: 0 | 1; member: InternalMember }> {
    const out: Array<{ seat: 0 | 1; member: InternalMember }> = [];
    for (const seat of [0, 1] as const) {
      const m = room.members.get(match.participantIds[seat]);
      if (m && m.activeMatchId === match.matchId) {
        out.push({ seat, member: m });
      }
    }
    return out;
  }

  private getMatchOpponentStatus(
    room: InternalRoom,
    match: InternalMatch,
    mySeat: 0 | 1,
  ): OpponentLiveStatus {
    const oppSeat: 0 | 1 = mySeat === 0 ? 1 : 0;
    const oppId = match.participantIds[oppSeat];
    const oppFallbackName = match.participantNames[oppSeat];
    const oppMember = room.members.get(oppId);

    if (!oppMember) {
      return {
        memberId: oppId,
        nickname: oppFallbackName,
        presence: 'left-room',
        activityLabel: 'Left Room',
      };
    }

    if (oppMember.activeMatchId !== match.matchId) {
      return {
        memberId: oppId,
        nickname: oppMember.nickname,
        presence: 'in-room',
        activityLabel: oppMember.activeMatchId ? 'In Another Duel' : 'Back in Room',
      };
    }

    if (!oppMember.connected) {
      return {
        memberId: oppId,
        nickname: oppMember.nickname,
        presence: 'reconnecting',
        activityLabel: 'Reconnecting…',
      };
    }

    let activityLabel = 'In Duel';
    if (match.phase === 'victory') {
      activityLabel = 'Viewing Results';
    } else if (match.phase === 'intro') {
      activityLabel = match.introState?.skippedSeats.has(oppSeat) ? 'Ready to Draw' : 'Watching Intro';
    } else if (match.activePreview) {
      activityLabel =
        match.activePreview.casterSeat === oppSeat
          ? match.activePreview.unlockedBroadcasted
            ? 'Unleashing Card'
            : 'Viewing Card'
          : 'Watching Preview';
    } else if (match.phase === 'timeout-deduction') {
      activityLabel =
        match.pendingDeduction?.seat === oppSeat ? 'Choosing Salvage' : 'Waiting';
    } else if (match.phase === 'draw') {
      activityLabel = match.drawingSeat === oppSeat ? 'Drafting Spell' : 'Watching Table';
    } else if (match.phase === 'counter-draw') {
      activityLabel = match.drawingSeat === oppSeat ? 'Drafting Counter' : 'Watching Table';
    } else if (match.phase === 'reaction-window') {
      activityLabel = match.reactingSeat === oppSeat ? 'Choosing Reaction' : 'Awaiting Reaction';
    } else if (match.phase === 'round-concluded') {
      activityLabel =
        match.roundConcluded?.nextPlayerSeat === oppSeat ? 'Ready to Proceed' : 'Watching Round';
    }

    return {
      memberId: oppId,
      nickname: oppMember.nickname,
      presence: 'connected',
      activityLabel,
    };
  }

  public listPublicRooms(): PublicRoomListing[] {
    const list: PublicRoomListing[] = [];
    for (const room of this.rooms.values()) {
      if (room.settings.privacy !== 'public') continue;
      const host = this.getHostMember(room);
      if (!host) continue;
      const count = room.members.size;
      if (count >= room.settings.maxPlayers) continue;
      let activeMatchCount = 0;
      for (const m of room.matches.values()) {
        if (m.status === 'in-match' || m.status === 'paused-disconnect') {
          activeMatchCount += 1;
        }
      }
      list.push({
        code: room.code,
        hostNickname: host.nickname,
        playerCount: count,
        maxPlayers: room.settings.maxPlayers,
        activeMatchCount,
        maxHp: room.settings.maxHp,
        castTimeSec: room.settings.castTimeSec,
        counterTimeSec: room.settings.counterTimeSec,
        createdAt: room.createdAt,
      });
    }
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }

  public getOnlinePlayersSnapshot(): {
    players: OnlineRoomPlayerInfo[];
    roomsCount: number;
    activeMatchesCount: number;
  } {
    const players: OnlineRoomPlayerInfo[] = [];
    let activeMatchesCount = 0;

    for (const room of this.rooms.values()) {
      for (const m of room.matches.values()) {
        if (m.status === 'in-match' || m.status === 'paused-disconnect') {
          activeMatchesCount += 1;
        }
      }

      for (const member of room.members.values()) {
        let stage: OnlinePlayerRoomStage = member.ready ? 'ready' : 'lobby';
        let opponentNickname: string | null = null;
        let turnNumber: number | null = null;
        let matchPhase: OnlineMatchSnapshot['phase'] | null = null;

        if (member.activeMatchId) {
          const match = room.matches.get(member.activeMatchId);
          if (match && match.status !== 'finished') {
            stage = match.status === 'paused-disconnect' ? 'paused-disconnect' : 'in-match';
            const seat = match.participantIds[0] === member.memberId ? 0 : 1;
            opponentNickname = match.participantNames[seat === 0 ? 1 : 0] ?? null;
            turnNumber = match.turnNumber;
            matchPhase = match.phase;
          }
        } else if (member.startingPairingId) {
          const pairing = room.pairings.get(member.startingPairingId);
          if (pairing) {
            stage = 'starting';
            opponentNickname =
              pairing.p0Id === member.memberId ? pairing.p1Name : pairing.p0Name;
          }
        } else if (room.members.size === 2) {
          for (const other of room.members.values()) {
            if (other.memberId !== member.memberId) {
              opponentNickname = other.nickname;
              break;
            }
          }
        }

        players.push({
          roomCode: room.code,
          memberId: member.memberId,
          nickname: member.nickname,
          uid: member.uid,
          isHost: member.isHost,
          ready: member.ready,
          connected: member.connected,
          stage,
          opponentNickname,
          turnNumber,
          matchPhase,
          createdAt: room.createdAt,
          lastActionAt: Math.max(member.lastActionAt, member.lastPongAt),
        });
      }
    }

    return {
      players,
      roomsCount: this.rooms.size,
      activeMatchesCount,
    };
  }

  public createRoom(params: {
    nickname: unknown;
    uid?: string | null;
    settings?: Partial<LobbySettings>;
    clientIp: string;
  }):
    | { ok: true; snapshot: RoomSnapshot; sessionToken: string; wsTicket: string }
    | { ok: false; error: string; statusCode: number } {
    if (!this.checkCreateRateLimit(params.clientIp)) {
      return { ok: false, error: 'Too many rooms created recently. Wait a moment.', statusCode: 429 };
    }
    if (this.rooms.size >= MAX_ACTIVE_ROOMS) {
      return { ok: false, error: 'Server room capacity reached. Try again shortly.', statusCode: 503 };
    }

    const code = this.generateRoomCode();
    const nickname = sanitizeNicknameServer(params.nickname);
    const uid = typeof params.uid === 'string' && params.uid.length <= 128 ? params.uid : null;
    const memberId = crypto.randomBytes(16).toString('hex');
    const now = Date.now();

    const hostMember: InternalMember = {
      memberId,
      nickname,
      uid,
      isHost: true,
      ready: false,
      connected: false,
      socket: null,
      activeMatchId: null,
      startingPairingId: null,
      lastPairedMemberId: null,
      lastPairedNickname: null,
      lastPongAt: now,
      lastDraftEvalAt: 0,
      lastActionAt: now,
      lastChallengeAt: 0,
    };

    const room: InternalRoom = {
      code,
      settings: normalizeSettings(DEFAULT_LOBBY_SETTINGS, params.settings, 2),
      members: new Map([[memberId, hostMember]]),
      challenges: new Map(),
      pairings: new Map(),
      matches: new Map(),
      createdAt: now,
      lastActivityAt: now,
    };

    this.rooms.set(code, room);

    const sessionToken = signSession({
      roomCode: code,
      memberId,
      nickname,
      uid,
      iat: now,
    });
    const wsTicket = this.issueTicket(code, memberId);

    return {
      ok: true,
      snapshot: this.buildSnapshot(room, memberId),
      sessionToken,
      wsTicket,
    };
  }

  public joinRoom(params: {
    code: unknown;
    nickname: unknown;
    uid?: string | null;
    existingSession?: SignedSessionPayload | null;
  }):
    | { ok: true; snapshot: RoomSnapshot; sessionToken: string; wsTicket: string }
    | { ok: false; error: string; statusCode: number } {
    const code = sanitizeRoomCode(params.code);
    if (code.length !== 6) {
      return { ok: false, error: 'Enter a valid 6-character room code.', statusCode: 400 };
    }
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Room not found or already closed.', statusCode: 404 };
    }

    // If caller already holds a valid member session for this exact room, resume seamlessly!
    if (params.existingSession && params.existingSession.roomCode === code) {
      const existingMember = room.members.get(params.existingSession.memberId);
      if (existingMember) {
        const wsTicket = this.issueTicket(code, existingMember.memberId);
        const refreshed = signSession({
          roomCode: code,
          memberId: existingMember.memberId,
          nickname: existingMember.nickname,
          uid: existingMember.uid,
          iat: Date.now(),
        });
        return {
          ok: true,
          snapshot: this.buildSnapshot(room, existingMember.memberId),
          sessionToken: refreshed,
          wsTicket,
        };
      }
    }

    if (room.members.size >= room.settings.maxPlayers) {
      return {
        ok: false,
        error: `This room is full (${room.members.size}/${room.settings.maxPlayers} players).`,
        statusCode: 409,
      };
    }

    const nickname = sanitizeNicknameServer(params.nickname);
    const uid = typeof params.uid === 'string' && params.uid.length <= 128 ? params.uid : null;
    const memberId = crypto.randomBytes(16).toString('hex');
    const now = Date.now();

    const guestMember: InternalMember = {
      memberId,
      nickname,
      uid,
      isHost: false,
      ready: false,
      connected: false,
      socket: null,
      activeMatchId: null,
      startingPairingId: null,
      lastPairedMemberId: null,
      lastPairedNickname: null,
      lastPongAt: now,
      lastDraftEvalAt: 0,
      lastActionAt: now,
      lastChallengeAt: 0,
    };

    room.members.set(memberId, guestMember);
    room.lastActivityAt = now;

    this.broadcastRoomState(room);

    const sessionToken = signSession({
      roomCode: code,
      memberId,
      nickname,
      uid,
      iat: now,
    });
    const wsTicket = this.issueTicket(code, memberId);

    return {
      ok: true,
      snapshot: this.buildSnapshot(room, memberId),
      sessionToken,
      wsTicket,
    };
  }

  public resumeSession(session: SignedSessionPayload | null):
    | { ok: true; snapshot: RoomSnapshot; wsTicket: string }
    | { ok: false; error: string } {
    if (!session) return { ok: false, error: 'No active session.' };
    const room = this.rooms.get(session.roomCode);
    if (!room) return { ok: false, error: 'Room no longer exists.' };
    const member = room.members.get(session.memberId);
    if (!member) {
      return { ok: false, error: 'Session no longer belongs to this room.' };
    }
    const wsTicket = this.issueTicket(room.code, member.memberId);
    return {
      ok: true,
      snapshot: this.buildSnapshot(room, member.memberId),
      wsTicket,
    };
  }

  public leaveBySession(session: SignedSessionPayload | null): void {
    if (!session) return;
    const room = this.rooms.get(session.roomCode);
    if (!room) return;
    const member = room.members.get(session.memberId);
    if (!member) return;
    this.handleMemberLeaveRoom(room, member.memberId);
  }

  public updateSettingsBySession(
    session: SignedSessionPayload | null,
    patch: Partial<LobbySettings> | undefined,
  ):
    | { ok: true; snapshot: RoomSnapshot }
    | { ok: false; error: string; statusCode: number } {
    if (!session) {
      return { ok: false, error: 'No active session.', statusCode: 401 };
    }
    const room = this.rooms.get(session.roomCode);
    if (!room) {
      return { ok: false, error: 'Room no longer exists.', statusCode: 404 };
    }
    const member = room.members.get(session.memberId);
    if (!member) {
      return { ok: false, error: 'Session no longer belongs to this room.', statusCode: 404 };
    }
    if (!member.isHost) {
      return { ok: false, error: 'Only the room host can change room rules.', statusCode: 403 };
    }
    this.applyHostSettingsUpdate(room, member, patch);
    return {
      ok: true,
      snapshot: this.buildSnapshot(room, member.memberId),
    };
  }

  public attachSocket(ticket: WsTicket, ws: WebSocket): boolean {
    const room = this.rooms.get(ticket.roomCode);
    if (!room) return false;
    const member = room.members.get(ticket.memberId);
    if (!member) return false;

    // Close any stale socket from previous tab/refresh cleanly
    if (member.socket && member.socket !== ws) {
      try {
        member.socket.terminate();
      } catch {
        // Ignore close errors
      }
    }

    const activeMatch = member.activeMatchId ? room.matches.get(member.activeMatchId) ?? null : null;
    const myMatchSeat = activeMatch ? this.getMemberMatchSeat(activeMatch, member.memberId) : null;
    const wasDisconnectedInPause = Boolean(
      activeMatch &&
        myMatchSeat !== null &&
        activeMatch.status === 'paused-disconnect' &&
        activeMatch.disconnectPause?.disconnectedSeat === myMatchSeat,
    );

    member.socket = ws;
    member.connected = true;
    member.lastPongAt = Date.now();
    room.lastActivityAt = Date.now();

    ws.on('message', (raw) => {
      try {
        const text = typeof raw === 'string' ? raw : raw.toString('utf8');
        if (text.length > 260_000) return;
        const msg = JSON.parse(text) as ClientWsMessage;
        void this.handleWsMessage(room, member, msg);
      } catch {
        // Ignore malformed packets
      }
    });

    ws.on('close', () => {
      if (member.socket === ws) {
        this.handleSocketDrop(room, member);
      }
    });

    if (wasDisconnectedInPause && activeMatch && myMatchSeat !== null) {
      activeMatch.status = 'in-match';
      activeMatch.disconnectPause = null;
      activeMatch.playbackHoldUntil = Date.now() + 900;
      if (activeMatch.introState && activeMatch.introState.pausedElapsedMs !== null) {
        activeMatch.introState.startedAt = Date.now() - activeMatch.introState.pausedElapsedMs;
        activeMatch.introState.pausedElapsedMs = null;
      }
      for (const p of this.getMatchParticipants(room, activeMatch)) {
        if (!p.member.socket) continue;
        this.send(p.member.socket, {
          type: 'room:reconnected',
          reconnectedSeat: myMatchSeat,
          reconnectedName: member.nickname,
          snapshot: this.buildSnapshot(room, p.member.memberId),
        });
      }
      // Also inform lobby members that this member is back online
      this.broadcastLobbyOnlyState(room, new Set(activeMatch.participantIds));
    } else {
      this.broadcastRoomState(room);
    }

    return true;
  }

  private send(ws: WebSocket | null, msg: ServerWsMessage): void {
    if (!ws || ws.readyState !== 1) return;
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Ignore transient send failure
    }
  }

  private broadcastRoomState(room: InternalRoom): void {
    for (const m of room.members.values()) {
      if (!m.socket) continue;
      this.send(m.socket, {
        type: 'room:state',
        snapshot: this.buildSnapshot(room, m.memberId),
      });
    }
  }

  private broadcastLobbyOnlyState(room: InternalRoom, excludeIds?: Set<string>): void {
    for (const m of room.members.values()) {
      if (!m.socket) continue;
      if (excludeIds?.has(m.memberId)) continue;
      this.send(m.socket, {
        type: 'room:state',
        snapshot: this.buildSnapshot(room, m.memberId),
      });
    }
  }

  private broadcastMatchState(room: InternalRoom, match: InternalMatch): void {
    for (const p of this.getMatchParticipants(room, match)) {
      if (!p.member.socket) continue;
      this.send(p.member.socket, {
        type: 'room:state',
        snapshot: this.buildSnapshot(room, p.member.memberId),
      });
    }
  }

  private clearChallengesInvolving(room: InternalRoom, memberIds: Set<string>): boolean {
    let changed = false;
    for (const [cid, ch] of room.challenges.entries()) {
      if (memberIds.has(ch.challengerId) || memberIds.has(ch.targetId)) {
        room.challenges.delete(cid);
        changed = true;
      }
    }
    return changed;
  }

  private cleanupFinishedMatchIfEmpty(room: InternalRoom, matchId: string): void {
    const match = room.matches.get(matchId);
    if (!match || match.status !== 'finished') return;
    const stillInside = this.getMatchParticipants(room, match).length > 0;
    if (!stillInside) {
      room.matches.delete(matchId);
      room.pairings.delete(match.pairingId);
    }
  }

  private buildSnapshot(room: InternalRoom, viewerId: string): RoomSnapshot {
    const now = Date.now();
    const viewer = room.members.get(viewerId);
    const activeMatch =
      viewer && viewer.activeMatchId ? room.matches.get(viewer.activeMatchId) ?? null : null;
    const viewerMatchSeat =
      activeMatch && viewer ? this.getMemberMatchSeat(activeMatch, viewer.memberId) : null;

    // Build full room roster with live statuses & current battle partners
    const members: RoomMemberSummary[] = [];
    for (const m of room.members.values()) {
      let activeOpponentId: string | null = null;
      let activeOpponentName: string | null = null;
      let matchSeat: 0 | 1 | null = null;

      if (m.startingPairingId) {
        const pair = room.pairings.get(m.startingPairingId);
        if (pair) {
          if (pair.p0Id === m.memberId) {
            matchSeat = 0;
            activeOpponentId = pair.p1Id;
            activeOpponentName = pair.p1Name;
          } else if (pair.p1Id === m.memberId) {
            matchSeat = 1;
            activeOpponentId = pair.p0Id;
            activeOpponentName = pair.p0Name;
          }
        }
      } else if (m.activeMatchId) {
        const matchObj = room.matches.get(m.activeMatchId);
        if (matchObj) {
          const seat = this.getMemberMatchSeat(matchObj, m.memberId);
          if (seat !== null) {
            matchSeat = seat;
            const oppSeat: 0 | 1 = seat === 0 ? 1 : 0;
            activeOpponentId = matchObj.participantIds[oppSeat];
            activeOpponentName =
              room.members.get(activeOpponentId)?.nickname ?? matchObj.participantNames[oppSeat];
          }
        }
      }

      members.push({
        memberId: m.memberId,
        nickname: m.nickname,
        uid: m.uid,
        isHost: m.isHost,
        ready: m.ready,
        connected: m.connected,
        status: this.getMemberStatus(m),
        activeMatchId: m.activeMatchId,
        activeOpponentId,
        activeOpponentName,
        matchSeat,
      });
    }

    const activePairings: RoomMatchPairing[] = [];
    for (const p of room.pairings.values()) {
      activePairings.push({ ...p });
    }

    const incomingChallenges: RoomChallengeSummary[] = [];
    let outgoingChallenge: RoomChallengeSummary | null = null;
    for (const ch of room.challenges.values()) {
      if (ch.targetId === viewerId) {
        incomingChallenges.push({ ...ch });
      }
      if (ch.challengerId === viewerId) {
        outgoingChallenge = { ...ch };
      }
    }

    // Build legacy `seats` pair for compatibility with OnlineDuelView & lobby summaries
    let seats: [SeatSummary | null, SeatSummary | null] = [null, null];
    if (activeMatch) {
      for (const s of [0, 1] as const) {
        const pid = activeMatch.participantIds[s];
        const pm = room.members.get(pid);
        seats[s] = {
          seat: s,
          memberId: pid,
          nickname: pm?.nickname ?? activeMatch.participantNames[s],
          uid: pm?.uid ?? null,
          isHost: pm?.isHost ?? false,
          ready: pm?.ready ?? false,
          connected: Boolean(pm?.connected && pm.activeMatchId === activeMatch.matchId),
        };
      }
    } else if (viewer) {
      const paired = viewer.lastPairedMemberId
        ? room.members.get(viewer.lastPairedMemberId) ?? null
        : null;
      seats = [
        {
          seat: 0,
          memberId: viewer.memberId,
          nickname: viewer.nickname,
          uid: viewer.uid,
          isHost: viewer.isHost,
          ready: viewer.ready,
          connected: viewer.connected,
        },
        paired
          ? {
              seat: 1,
              memberId: paired.memberId,
              nickname: paired.nickname,
              uid: paired.uid,
              isHost: paired.isHost,
              ready: paired.ready,
              connected: paired.connected,
            }
          : null,
      ];
    }

    const activePreviewSnap: OnlineActivePreviewState | null = activeMatch?.activePreview
      ? (() => {
          const p = activeMatch.activePreview;
          const remMs = Math.max(0, p.unlockAt - now);
          return {
            ...p.previewData,
            lockRemainingMs: remMs,
            lockTotalMs: p.lockTotalMs,
            unlocked: remMs === 0,
          };
        })()
      : null;

    const pendingDeductionSnap: OnlineTimeoutDeductionState | null = activeMatch?.pendingDeduction
      ? (() => {
          const d = activeMatch.pendingDeduction;
          return {
            seq: d.seq,
            seat: d.seat,
            playerName: d.playerName,
            opponentName: d.opponentName,
            isCounterMode: d.isCounterMode,
            incomingSpellName: d.incomingSpellName,
            deductedSlots: d.deductedSlots,
            lostStabilityPercent: d.lostStabilityPercent,
            originalPotentialPercent: d.originalPotentialPercent,
            finalStabilityPercent: d.finalStabilityPercent,
            salvagedSolid: d.salvagedSolid,
            autoResolveRemainingMs: Math.max(0, d.autoResolveAt - now),
            autoResolveTotalMs: d.autoResolveTotalMs,
          };
        })()
      : null;

    const introSnap: OnlineIntroState | null = activeMatch?.introState
      ? (() => {
          const intro = activeMatch.introState;
          const rawElapsed =
            intro.pausedElapsedMs !== null ? intro.pausedElapsedMs : now - intro.startedAt;
          return {
            elapsedMs: Math.min(intro.totalMs, Math.max(0, Math.round(rawElapsed))),
            totalMs: intro.totalMs,
            skippedSeats: Array.from(intro.skippedSeats),
          };
        })()
      : null;

    const matchSnap: OnlineMatchSnapshot | null = activeMatch
      ? {
          matchId: activeMatch.matchId,
          phase: activeMatch.phase,
          turnNumber: activeMatch.turnNumber,
          activePlayer: activeMatch.activePlayer,
          drawingSeat: activeMatch.drawingSeat,
          reactingSeat: activeMatch.reactingSeat,
          timerRemainingMs: Math.max(0, Math.round(activeMatch.timerRemainingMs)),
          timerTotalMs: activeMatch.timerTotalMs,
          timerPaused: Boolean(
            activeMatch.resolvingCast ||
              activeMatch.activePreview ||
              activeMatch.phase === 'intro' ||
              activeMatch.phase === 'timeout-deduction' ||
              activeMatch.phase === 'round-concluded' ||
              (activeMatch.phaseReadyGate && now < activeMatch.phaseReadyGate.safetyDeadline) ||
              now < activeMatch.playbackHoldUntil,
          ),
          eventSeq: activeMatch.eventSeq,
          lastStunAppliedSec: activeMatch.lastStunAppliedSec,
          fighters: [{ ...activeMatch.fighters[0] }, { ...activeMatch.fighters[1] }],
          pendingIncoming: activeMatch.pendingIncoming,
          opponentDraft: { ...activeMatch.opponentDraft },
          activePreview: activePreviewSnap,
          pendingDeduction: pendingDeductionSnap,
          roundConcluded: activeMatch.roundConcluded ? { ...activeMatch.roundConcluded } : null,
          intro: introSnap,
          winnerSeat: activeMatch.winnerSeat,
          winReason: activeMatch.winReason,
          arenaNightMode: activeMatch.arenaNightMode,
        }
      : null;

    const viewStatus: RoomStatus = activeMatch ? activeMatch.status : 'waiting';
    const opponentStatus: OpponentLiveStatus | null =
      activeMatch && viewerMatchSeat !== null
        ? this.getMatchOpponentStatus(room, activeMatch, viewerMatchSeat)
        : null;

    return {
      code: room.code,
      status: viewStatus,
      settings: activeMatch ? { ...activeMatch.settings } : { ...room.settings },
      seats,
      mySeat: viewerMatchSeat ?? 0,
      myMemberId: viewerId,
      isHost: Boolean(viewer?.isHost),
      lastPairedMemberId: viewer?.lastPairedMemberId ?? null,
      lastPairedNickname: viewer?.lastPairedNickname ?? null,
      members,
      activePairings,
      incomingChallenges,
      outgoingChallenge,
      opponentStatus,
      match: matchSnap,
      disconnectPause: activeMatch?.disconnectPause ? { ...activeMatch.disconnectPause } : null,
    };
  }

  private handleSocketDrop(room: InternalRoom, member: InternalMember): void {
    member.connected = false;
    member.socket = null;
    room.lastActivityAt = Date.now();

    // Cancel any pending challenges sent by or addressed to a dropped lobby member
    this.clearChallengesInvolving(room, new Set([member.memberId]));

    // If they were in the 2.4s animated match-start countdown, cancel cleanly so partner isn't stuck
    if (member.startingPairingId) {
      const pairing = room.pairings.get(member.startingPairingId);
      if (pairing) {
        room.pairings.delete(pairing.pairingId);
        const otherId = pairing.p0Id === member.memberId ? pairing.p1Id : pairing.p0Id;
        const other = room.members.get(otherId);
        if (other && other.startingPairingId === pairing.pairingId) {
          other.startingPairingId = null;
          if (other.socket) {
            this.send(other.socket, {
              type: 'room:notice',
              notice: {
                level: 'warning',
                message: `${member.nickname} disconnected before the duel began.`,
              },
            });
          }
        }
      }
      member.startingPairingId = null;
    }

    const activeMatch = member.activeMatchId ? room.matches.get(member.activeMatchId) ?? null : null;
    if (activeMatch && activeMatch.status === 'in-match' && activeMatch.phase !== 'victory') {
      const mySeat = this.getMemberMatchSeat(activeMatch, member.memberId);
      if (mySeat !== null) {
        const oppSeat: 0 | 1 = mySeat === 0 ? 1 : 0;
        const oppMember = room.members.get(activeMatch.participantIds[oppSeat]);
        if (activeMatch.introState && activeMatch.introState.pausedElapsedMs === null) {
          activeMatch.introState.pausedElapsedMs = Math.min(
            activeMatch.introState.totalMs,
            Math.max(0, Date.now() - activeMatch.introState.startedAt),
          );
        }
        activeMatch.status = 'paused-disconnect';
        activeMatch.disconnectPause = {
          disconnectedSeat: mySeat,
          disconnectedName: member.nickname,
          pausedAt: Date.now(),
          graceRemainingMs: DISCONNECT_GRACE_MS,
          graceTotalMs: DISCONNECT_GRACE_MS,
          canClaimForfeit: false,
          waitingExtended: false,
        };
        if (oppMember?.socket && oppMember.activeMatchId === activeMatch.matchId) {
          this.send(oppMember.socket, {
            type: 'room:disconnect-pause',
            pause: { ...activeMatch.disconnectPause },
            snapshot: this.buildSnapshot(room, oppMember.memberId),
          });
        }
        this.broadcastLobbyOnlyState(room, new Set(activeMatch.participantIds));
        return;
      }
    }

    this.broadcastRoomState(room);
  }

  private forfeitMatchForMember(
    room: InternalRoom,
    match: InternalMatch,
    leavingMember: InternalMember,
    reasonMessage: string,
  ): void {
    const leavingSeat = this.getMemberMatchSeat(match, leavingMember.memberId);
    if (leavingSeat === null) return;
    const otherSeat: 0 | 1 = leavingSeat === 0 ? 1 : 0;
    const otherMember = room.members.get(match.participantIds[otherSeat]);

    if (
      (match.status === 'in-match' || match.status === 'paused-disconnect') &&
      match.phase !== 'victory'
    ) {
      match.phase = 'victory';
      match.winnerSeat = otherSeat;
      match.winReason = 'forfeit';
      match.drawingSeat = null;
      match.reactingSeat = null;
      match.activePreview = null;
      match.pendingDeduction = null;
      match.roundConcluded = null;
      match.introState = null;
      match.status = 'finished';
      match.disconnectPause = null;
      room.pairings.delete(match.pairingId);

      if (otherMember?.socket && otherMember.activeMatchId === match.matchId) {
        this.send(otherMember.socket, {
          type: 'room:notice',
          notice: {
            level: 'info',
            message: reasonMessage,
          },
        });
      }
    }
  }

  private handleReturnToRoom(room: InternalRoom, member: InternalMember): void {
    const matchId = member.activeMatchId;
    if (!matchId) {
      this.broadcastRoomState(room);
      return;
    }
    const match = room.matches.get(matchId);
    if (match) {
      if (
        (match.status === 'in-match' || match.status === 'paused-disconnect') &&
        match.phase !== 'victory'
      ) {
        this.forfeitMatchForMember(
          room,
          match,
          member,
          `${member.nickname} returned to the room — you win by forfeit!`,
        );
      }
    }

    member.activeMatchId = null;
    member.ready = false;
    if (match) {
      this.cleanupFinishedMatchIfEmpty(room, match.matchId);
    }
    this.broadcastRoomState(room);
  }

  private handleMemberLeaveRoom(room: InternalRoom, leavingMemberId: string): void {
    const leaving = room.members.get(leavingMemberId);
    if (!leaving) return;

    if (leaving.socket) {
      try {
        leaving.socket.close(1000, 'Left room');
      } catch {
        // Ignore close error
      }
      leaving.socket = null;
    }

    // Cancel any challenges involving this member
    this.clearChallengesInvolving(room, new Set([leavingMemberId]));

    // Cancel any starting pairing involving this member
    if (leaving.startingPairingId) {
      const pair = room.pairings.get(leaving.startingPairingId);
      if (pair) {
        room.pairings.delete(pair.pairingId);
        const otherId = pair.p0Id === leavingMemberId ? pair.p1Id : pair.p0Id;
        const other = room.members.get(otherId);
        if (other && other.startingPairingId === pair.pairingId) {
          other.startingPairingId = null;
          if (other.socket) {
            this.send(other.socket, {
              type: 'room:notice',
              notice: {
                level: 'warning',
                message: `${leaving.nickname} left the room before the match started.`,
              },
            });
          }
        }
      }
      leaving.startingPairingId = null;
    }

    // Handle active or finished match exit
    if (leaving.activeMatchId) {
      const match = room.matches.get(leaving.activeMatchId);
      leaving.activeMatchId = null;
      if (match) {
        if (
          (match.status === 'in-match' || match.status === 'paused-disconnect') &&
          match.phase !== 'victory'
        ) {
          this.forfeitMatchForMember(
            room,
            match,
            leaving,
            `${leaving.nickname} left the room — you win by forfeit!`,
          );
        }
        this.cleanupFinishedMatchIfEmpty(room, match.matchId);
      }
    }

    const wasHost = leaving.isHost;
    room.members.delete(leavingMemberId);

    // Close room if empty
    if (room.members.size === 0) {
      this.rooms.delete(room.code);
      return;
    }

    // Transfer host to next connected (or earliest) member cleanly so multi-member rooms keep going!
    if (wasHost) {
      let nextHost: InternalMember | null = null;
      for (const m of room.members.values()) {
        if (m.connected) {
          nextHost = m;
          break;
        }
      }
      if (!nextHost) {
        nextHost = room.members.values().next().value ?? null;
      }
      if (nextHost) {
        nextHost.isHost = true;
        for (const m of room.members.values()) {
          if (m.socket) {
            this.send(m.socket, {
              type: 'room:notice',
              notice: {
                level: 'info',
                message: `${leaving.nickname} left — ${nextHost.nickname} is now the room host.`,
              },
            });
          }
        }
      }
    }

    this.broadcastRoomState(room);
  }

  private beginChallengePairing(
    room: InternalRoom,
    p0: InternalMember,
    p1: InternalMember,
  ): void {
    const now = Date.now();
    // Clear any challenges involving either participant
    this.clearChallengesInvolving(room, new Set([p0.memberId, p1.memberId]));

    // Update each participant's reserved top-card opponent to whoever accepted/paired!
    p0.lastPairedMemberId = p1.memberId;
    p0.lastPairedNickname = p1.nickname;
    p1.lastPairedMemberId = p0.memberId;
    p1.lastPairedNickname = p0.nickname;

    const pairingId = crypto.randomBytes(8).toString('hex');
    const pairing: InternalPairing = {
      pairingId,
      matchId: null,
      phase: 'starting',
      p0Id: p0.memberId,
      p0Name: p0.nickname,
      p1Id: p1.memberId,
      p1Name: p1.nickname,
      createdAt: now,
      startsAt: now + MATCH_START_SHOWCASE_MS,
    };

    room.pairings.set(pairingId, pairing);
    p0.startingPairingId = pairingId;
    p1.startingPairingId = pairingId;

    // Broadcast animated match-starting showcase to EVERY member in the room!
    for (const m of room.members.values()) {
      if (!m.socket) continue;
      this.send(m.socket, {
        type: 'room:match-starting',
        pairing: { ...pairing },
        snapshot: this.buildSnapshot(room, m.memberId),
      });
    }
  }

  private applyHostSettingsUpdate(
    room: InternalRoom,
    member: InternalMember,
    patch: Partial<LobbySettings> | undefined,
  ): void {
    const now = Date.now();
    member.lastActionAt = now;
    room.lastActivityAt = now;
    const prevRulesKey = `${room.settings.maxHp}:${room.settings.castTimeSec}:${room.settings.counterTimeSec}:${room.settings.reactionWindowSec}:${room.settings.stampMode}:${room.settings.arenaTimeOfDay ?? 'random'}`;
    room.settings = normalizeSettings(room.settings, patch, room.members.size);
    const nextRulesKey = `${room.settings.maxHp}:${room.settings.castTimeSec}:${room.settings.counterTimeSec}:${room.settings.reactionWindowSec}:${room.settings.stampMode}:${room.settings.arenaTimeOfDay ?? 'random'}`;
    // If battle rules changed, unready idle lobby non-hosts so they review rules before accepting challenges
    if (prevRulesKey !== nextRulesKey) {
      for (const m of room.members.values()) {
        if (!m.isHost && !m.activeMatchId && !m.startingPairingId) {
          m.ready = false;
        }
      }
      room.challenges.clear();
    }
    if (this.maybeAutoStartTwoPlayerRoom(room)) return;
    this.broadcastRoomState(room);
  }

  private maybeAutoStartTwoPlayerRoom(room: InternalRoom): boolean {
    if (room.settings.maxPlayers !== 2) return false;
    if (room.members.size !== 2) return false;
    const [m0, m1] = Array.from(room.members.values());
    if (!m0 || !m1) return false;
    if (!m0.connected || !m1.connected) return false;
    if (!m0.ready || !m1.ready) return false;
    if (m0.activeMatchId || m1.activeMatchId) return false;
    if (m0.startingPairingId || m1.startingPairingId) return false;
    const [p0, p1] = m0.isHost ? [m0, m1] : [m1, m0];
    this.beginChallengePairing(room, p0, p1);
    return true;
  }

  private launchPairedMatch(room: InternalRoom, pairing: InternalPairing): void {
    const p0 = room.members.get(pairing.p0Id);
    const p1 = room.members.get(pairing.p1Id);

    if (!p0 || !p1 || !p0.connected || !p1.connected) {
      room.pairings.delete(pairing.pairingId);
      if (p0 && p0.startingPairingId === pairing.pairingId) p0.startingPairingId = null;
      if (p1 && p1.startingPairingId === pairing.pairingId) p1.startingPairingId = null;
      this.broadcastRoomState(room);
      return;
    }

    const matchSettings: LobbySettings = { ...room.settings };
    const resolvedTime = matchSettings.arenaTimeOfDay ?? 'random';
    const arenaNightMode =
      resolvedTime === 'night'
        ? true
        : resolvedTime === 'random'
          ? Math.random() < 0.5
          : false;
    const totalMs = matchSettings.castTimeSec * 1000;
    const matchId = crypto.randomBytes(10).toString('hex');

    const match: InternalMatch = {
      matchId,
      pairingId: pairing.pairingId,
      participantIds: [p0.memberId, p1.memberId],
      participantNames: [p0.nickname, p1.nickname],
      status: 'in-match',
      settings: matchSettings,
      arenaNightMode,
      disconnectPause: null,
      phase: 'intro',
      turnNumber: 1,
      activePlayer: 0,
      drawingSeat: null,
      reactingSeat: null,
      timerRemainingMs: totalMs,
      timerTotalMs: totalMs,
      playbackHoldUntil: 0,
      phaseReadyGate: null,
      activePreview: null,
      pendingDeduction: null,
      roundConcluded: null,
      introState: {
        startedAt: Date.now(),
        totalMs: MATCH_INTRO_DURATION_MS,
        pausedElapsedMs: null,
        skippedSeats: new Set(),
      },
      consecutiveWallCasts: 0,
      lastStunAppliedSec: 0,
      fighters: [
        makeFighter(0, p0.nickname, matchSettings.maxHp),
        makeFighter(1, p1.nickname, matchSettings.maxHp),
      ],
      pendingIncoming: null,
      opponentDraft: {
        seat: 0,
        stabilityPercent: 0,
        hasInk: false,
        movementMode: 'PROJECTILE',
        strokeCount: 0,
      },
      privateDraftStrokes: [],
      privateDraftMode: 'PROJECTILE',
      lastDraftRecognized: null,
      winnerSeat: null,
      winReason: null,
      eventSeq: 0,
      resolvingCast: false,
    };

    pairing.phase = 'active';
    pairing.matchId = matchId;
    p0.startingPairingId = null;
    p1.startingPairingId = null;
    p0.activeMatchId = matchId;
    p1.activeMatchId = matchId;
    p0.ready = false;
    p1.ready = false;

    room.matches.set(matchId, match);
    this.broadcastRoomState(room);
  }

  private async handleWsMessage(
    room: InternalRoom,
    member: InternalMember,
    msg: ClientWsMessage,
  ): Promise<void> {
    const now = Date.now();
    member.lastPongAt = now;
    room.lastActivityAt = now;

    if (msg.type === 'ping') {
      this.send(member.socket, { type: 'pong', serverTime: now });
      return;
    }

    if (msg.type === 'lobby:leave') {
      this.handleMemberLeaveRoom(room, member.memberId);
      return;
    }

    if (msg.type === 'match:return-to-room') {
      this.handleReturnToRoom(room, member);
      return;
    }

    // ── Lobby-level actions (only when not currently inside an active match) ──
    if (msg.type === 'lobby:update-settings') {
      if (!member.isHost) return;
      this.applyHostSettingsUpdate(room, member, msg.settings);
      return;
    }

    if (msg.type === 'lobby:set-ready') {
      if (member.activeMatchId || member.startingPairingId) return;
      const nextReady = Boolean(msg.ready);
      member.ready = nextReady;
      // If member unreadies, cancel any pending challenges targeting them
      if (!nextReady) {
        for (const [cid, ch] of room.challenges.entries()) {
          if (ch.targetId === member.memberId) {
            room.challenges.delete(cid);
            const challenger = room.members.get(ch.challengerId);
            if (challenger?.socket) {
              this.send(challenger.socket, {
                type: 'room:notice',
                notice: {
                  level: 'info',
                  message: `${member.nickname} is no longer ready — challenge cancelled.`,
                },
              });
            }
          }
        }
      } else if (this.maybeAutoStartTwoPlayerRoom(room)) {
        return;
      }
      this.broadcastRoomState(room);
      return;
    }

    if (msg.type === 'lobby:challenge-member') {
      if (member.activeMatchId || member.startingPairingId) return;
      if (now - member.lastChallengeAt < 500) return;
      const targetId = sanitizeId(msg.targetMemberId);
      if (!targetId || targetId === member.memberId) return;

      const target = room.members.get(targetId);
      if (!target) {
        this.send(member.socket, {
          type: 'room:notice',
          notice: { level: 'warning', message: 'That player is no longer in the room.' },
        });
        return;
      }
      if (!target.connected) {
        this.send(member.socket, {
          type: 'room:notice',
          notice: { level: 'warning', message: `${target.nickname} is currently disconnected.` },
        });
        return;
      }
      if (target.activeMatchId || target.startingPairingId) {
        this.send(member.socket, {
          type: 'room:notice',
          notice: { level: 'warning', message: `${target.nickname} is already in a battle.` },
        });
        return;
      }
      if (!target.ready) {
        this.send(member.socket, {
          type: 'room:notice',
          notice: { level: 'warning', message: `${target.nickname} is not ready yet.` },
        });
        return;
      }

      // Check if target already sent an incoming challenge to this member -> auto-accept!
      for (const ch of room.challenges.values()) {
        if (ch.challengerId === targetId && ch.targetId === member.memberId) {
          member.ready = true;
          this.beginChallengePairing(room, target, member);
          return;
        }
      }

      // Replace any previous outgoing challenge from this challenger
      for (const [cid, ch] of room.challenges.entries()) {
        if (ch.challengerId === member.memberId) {
          room.challenges.delete(cid);
        }
      }

      // Challenging someone automatically marks the challenger ready
      member.ready = true;
      member.lastChallengeAt = now;

      const challengeId = crypto.randomBytes(8).toString('hex');
      const challenge: InternalChallenge = {
        challengeId,
        challengerId: member.memberId,
        challengerName: member.nickname,
        targetId: target.memberId,
        targetName: target.nickname,
        createdAt: now,
        expiresAt: now + CHALLENGE_TTL_MS,
      };
      room.challenges.set(challengeId, challenge);

      if (target.socket) {
        this.send(target.socket, {
          type: 'room:challenge-received',
          challenge: { ...challenge },
          snapshot: this.buildSnapshot(room, target.memberId),
        });
      }
      // Update challenger + everyone else
      for (const m of room.members.values()) {
        if (!m.socket || m.memberId === target.memberId) continue;
        this.send(m.socket, {
          type: 'room:state',
          snapshot: this.buildSnapshot(room, m.memberId),
        });
      }
      return;
    }

    if (msg.type === 'lobby:cancel-challenge') {
      let removed = false;
      for (const [cid, ch] of room.challenges.entries()) {
        if (
          ch.challengerId === member.memberId &&
          (!msg.challengeId || ch.challengeId === msg.challengeId)
        ) {
          room.challenges.delete(cid);
          removed = true;
        }
      }
      if (removed) {
        this.broadcastRoomState(room);
      }
      return;
    }

    if (msg.type === 'lobby:respond-challenge') {
      const challengeId = sanitizeId(msg.challengeId);
      const challenge = room.challenges.get(challengeId);
      if (!challenge || challenge.targetId !== member.memberId) return;

      room.challenges.delete(challengeId);
      const challenger = room.members.get(challenge.challengerId);

      if (!msg.accept) {
        if (challenger?.socket) {
          this.send(challenger.socket, {
            type: 'room:notice',
            notice: {
              level: 'info',
              message: `${member.nickname} declined your duel challenge.`,
            },
          });
        }
        this.broadcastRoomState(room);
        return;
      }

      // Accept challenge: verify both players are still available in lobby
      if (
        !challenger ||
        !challenger.connected ||
        challenger.activeMatchId ||
        challenger.startingPairingId ||
        member.activeMatchId ||
        member.startingPairingId
      ) {
        this.send(member.socket, {
          type: 'room:notice',
          notice: {
            level: 'warning',
            message: 'That challenge is no longer available.',
          },
        });
        this.broadcastRoomState(room);
        return;
      }

      this.beginChallengePairing(room, challenger, member);
      return;
    }

    if (msg.type === 'lobby:kick-member' || msg.type === 'lobby:kick-guest') {
      if (!member.isHost) return;
      let target: InternalMember | undefined;
      if (msg.type === 'lobby:kick-member') {
        const targetId = sanitizeId(msg.targetMemberId);
        if (!targetId || targetId === member.memberId) return;
        target = room.members.get(targetId);
      } else {
        for (const m of room.members.values()) {
          if (m.memberId !== member.memberId) {
            target = m;
            break;
          }
        }
      }
      if (!target || target.memberId === member.memberId) return;
      if (target.socket) {
        this.send(target.socket, { type: 'room:kicked', reason: 'Removed by room host.' });
      }
      this.handleMemberLeaveRoom(room, target.memberId);
      return;
    }

    if (msg.type === 'lobby:start-match') {
      // Convenience fallback: in a 2-player room, Start Match challenges/pairs with the ready guest
      if (member.activeMatchId || member.startingPairingId) return;
      let readyOther: InternalMember | null = null;
      for (const m of room.members.values()) {
        if (
          m.memberId !== member.memberId &&
          m.connected &&
          m.ready &&
          !m.activeMatchId &&
          !m.startingPairingId
        ) {
          readyOther = m;
          break;
        }
      }
      if (!readyOther) {
        this.send(member.socket, {
          type: 'room:notice',
          notice: { level: 'warning', message: 'No ready challenger available right now.' },
        });
        return;
      }
      if (room.settings.maxPlayers === 2 && member.isHost) {
        this.beginChallengePairing(room, member, readyOther);
      } else {
        // Send formal challenge to ready member
        await this.handleWsMessage(room, member, {
          type: 'lobby:challenge-member',
          targetMemberId: readyOther.memberId,
        });
      }
      return;
    }

    // ── Match-level actions (scoped to this member's active match) ──
    const match = member.activeMatchId ? room.matches.get(member.activeMatchId) ?? null : null;
    if (!match) return;
    const mySeat = this.getMemberMatchSeat(match, member.memberId);
    if (mySeat === null) return;
    const oppSeat: 0 | 1 = mySeat === 0 ? 1 : 0;
    const oppMember = room.members.get(match.participantIds[oppSeat]) ?? null;

    if (msg.type === 'match:rematch') {
      if (match.status !== 'finished') return;
      if (!oppMember || !oppMember.connected) {
        this.send(member.socket, {
          type: 'room:notice',
          notice: { level: 'warning', message: 'Opponent is no longer connected.' },
        });
        return;
      }
      if (oppMember.activeMatchId !== match.matchId) {
        this.send(member.socket, {
          type: 'room:notice',
          notice: {
            level: 'info',
            message: `${oppMember.nickname} already returned to the room — head back to the room to challenge them again!`,
          },
        });
        return;
      }
      // Restart a fresh match directly for these two duelists
      const oldPairingId = match.pairingId;
      room.matches.delete(match.matchId);
      room.pairings.delete(oldPairingId);
      const p0 = room.members.get(match.participantIds[0])!;
      const p1 = room.members.get(match.participantIds[1])!;
      const newPairingId = crypto.randomBytes(8).toString('hex');
      const newPairing: InternalPairing = {
        pairingId: newPairingId,
        matchId: null,
        phase: 'active',
        p0Id: p0.memberId,
        p0Name: p0.nickname,
        p1Id: p1.memberId,
        p1Name: p1.nickname,
        createdAt: now,
        startsAt: now,
      };
      room.pairings.set(newPairingId, newPairing);
      this.launchPairedMatch(room, newPairing);
      return;
    }

    if (msg.type === 'match:keep-waiting') {
      if (
        match.status === 'paused-disconnect' &&
        match.disconnectPause &&
        match.disconnectPause.disconnectedSeat !== mySeat
      ) {
        match.disconnectPause.waitingExtended = true;
        this.broadcastMatchState(room, match);
      }
      return;
    }

    if (msg.type === 'match:forfeit-claim') {
      if (
        match.status === 'paused-disconnect' &&
        match.disconnectPause &&
        match.disconnectPause.disconnectedSeat !== mySeat &&
        match.disconnectPause.canClaimForfeit
      ) {
        match.phase = 'victory';
        match.winnerSeat = mySeat;
        match.winReason = 'forfeit';
        match.drawingSeat = null;
        match.reactingSeat = null;
        match.activePreview = null;
        match.pendingDeduction = null;
        match.roundConcluded = null;
        match.introState = null;
        match.status = 'finished';
        match.disconnectPause = null;
        room.pairings.delete(match.pairingId);
        this.broadcastRoomState(room);
      }
      return;
    }

    if (match.status !== 'in-match') return;

    if (msg.type === 'match:skip-intro') {
      if (match.phase !== 'intro' || !match.introState) return;
      match.introState.skippedSeats.add(mySeat);
      if (match.introState.skippedSeats.size >= 2) {
        this.finishIntroAndBeginTurn1(room, match);
      } else {
        this.broadcastMatchState(room, match);
      }
      return;
    }

    if (msg.type === 'match:draft-progress') {
      if (match.drawingSeat !== mySeat) return;
      if (match.phase !== 'draw' && match.phase !== 'counter-draw') return;

      const check = validateAndSanitizeStrokes(msg.strokes, {
        allowEmpty: true,
        checkKinematics: false,
        allowStamps: (match.settings.stampMode ?? 'stamp') === 'stamp',
      });
      if (!check.ok) return;

      const mode: MovementMode =
        msg.movementMode === 'STATIONARY' ? 'STATIONARY' : 'PROJECTILE';
      match.privateDraftStrokes = check.sanitizedStrokes;
      match.privateDraftMode = mode;

      if (now - member.lastDraftEvalAt < DRAFT_THROTTLE_MS && check.sanitizedStrokes.length > 0) {
        return;
      }
      member.lastDraftEvalAt = now;

      let stabilityPercent = 0;
      if (check.sanitizedStrokes.length > 0) {
        const fp = fingerprintStrokes(check.sanitizedStrokes);
        const raw =
          match.lastDraftRecognized && match.lastDraftRecognized.fingerprint === fp
            ? match.lastDraftRecognized.raw
            : await serverGlyphRecognizer.readStrokes(check.sanitizedStrokes);
        match.lastDraftRecognized = { fingerprint: fp, raw };
        const ingested = ingestReading(raw);
        const glyph = resolveGlyph(ingested, mode);
        stabilityPercent = glyph.stability.totalPercent;
      } else {
        match.lastDraftRecognized = null;
      }

      const draft: OpponentDraftState = {
        seat: mySeat,
        stabilityPercent,
        hasInk: check.sanitizedStrokes.length > 0,
        movementMode: mode,
        strokeCount: check.sanitizedStrokes.length,
      };
      match.opponentDraft = draft;

      if (oppMember?.socket && oppMember.activeMatchId === match.matchId) {
        this.send(oppMember.socket, { type: 'room:draft-update', draft });
      }
      return;
    }

    if (msg.type === 'match:release-preview') {
      const preview = match.activePreview;
      if (!preview) return;
      if (mySeat !== preview.casterSeat || msg.seq !== preview.seq) return;
      if (now >= preview.unlockAt) {
        this.releaseActivePreview(room, match, now);
      }
      return;
    }

    if (msg.type === 'match:deduction-choice') {
      const ded = match.pendingDeduction;
      if (match.phase !== 'timeout-deduction' || !ded) return;
      if (mySeat !== ded.seat || msg.seq !== ded.seq) return;
      if (match.resolvingCast) return;
      const choice: 'cast' | 'pass' = msg.choice === 'cast' ? 'cast' : 'pass';
      await this.resolveDeductionChoice(room, match, member, mySeat, choice);
      return;
    }

    if (msg.type === 'match:proceed-next-turn') {
      const rc = match.roundConcluded;
      if (match.phase !== 'round-concluded' || !rc) return;
      if (match.activePreview) return;
      if (mySeat !== rc.nextPlayerSeat || msg.seq !== rc.seq) return;
      this.beginNextTurn(room, match, rc.nextPlayerSeat);
      return;
    }

    if (msg.type === 'match:phase-ready') {
      if (match.activePreview) return;
      const gate = match.phaseReadyGate;
      if (
        gate &&
        gate.seat === mySeat &&
        gate.phase === msg.phase &&
        msg.seq >= gate.seq
      ) {
        match.phaseReadyGate = null;
        match.playbackHoldUntil = 0;
        for (const p of this.getMatchParticipants(room, match)) {
          if (!p.member.socket) continue;
          this.send(p.member.socket, {
            type: 'room:timer-sync',
            phase: match.phase,
            timerRemainingMs: match.timerRemainingMs,
            timerTotalMs: match.timerTotalMs,
            timerPaused: false,
          });
        }
      }
      return;
    }

    if (msg.type === 'match:submit-cast') {
      if (match.drawingSeat !== mySeat) return;
      if (match.phase !== 'draw' && match.phase !== 'counter-draw') return;
      if (match.resolvingCast || match.activePreview) return;
      match.phaseReadyGate = null;
      match.playbackHoldUntil = 0;
      const mode: MovementMode =
        msg.movementMode === 'STATIONARY' ? 'STATIONARY' : 'PROJECTILE';
      await this.resolveSubmittedCast(room, match, member, mySeat, msg.strokes, mode, false);
      return;
    }

    if (msg.type === 'match:reaction-choice') {
      if (match.phase !== 'reaction-window' || match.reactingSeat !== mySeat) return;
      if (!match.pendingIncoming || match.activePreview) return;
      match.phaseReadyGate = null;
      match.playbackHoldUntil = 0;
      if (msg.choice === 'counter') {
        match.eventSeq += 1;
        const validCounterSec =
          match.settings.counterTimeSec === 15 ||
          match.settings.counterTimeSec === 20 ||
          match.settings.counterTimeSec === 30 ||
          match.settings.counterTimeSec === 45
            ? match.settings.counterTimeSec
            : DEFAULT_LOBBY_SETTINGS.counterTimeSec;
        const totalMs = validCounterSec * 1000;
        match.phase = 'counter-draw';
        match.drawingSeat = mySeat;
        match.reactingSeat = null;
        match.timerTotalMs = totalMs;
        match.timerRemainingMs = totalMs;
        match.phaseReadyGate = {
          seat: mySeat,
          phase: 'counter-draw',
          seq: match.eventSeq,
          safetyDeadline: Date.now() + 25_000,
        };
        match.privateDraftStrokes = [];
        match.privateDraftMode = 'PROJECTILE';
        match.lastDraftRecognized = null;
        match.opponentDraft = {
          seat: mySeat,
          stabilityPercent: 0,
          hasInk: false,
          movementMode: 'PROJECTILE',
          strokeCount: 0,
        };
        this.broadcastMatchState(room, match);
      } else {
        this.resolveTakeHit(room, match);
      }
    }
  }

  private finishIntroAndBeginTurn1(room: InternalRoom, match: InternalMatch): void {
    if (match.phase !== 'intro') return;
    match.introState = null;
    match.phase = 'draw';
    match.drawingSeat = 0;
    match.reactingSeat = null;
    match.eventSeq += 1;
    match.phaseReadyGate = {
      seat: 0,
      phase: 'draw',
      seq: match.eventSeq,
      safetyDeadline: Date.now() + 25_000,
    };
    this.broadcastMatchState(room, match);
  }

  private releaseActivePreview(room: InternalRoom, match: InternalMatch, now: number): void {
    if (!match.activePreview) return;
    const preview = match.activePreview;
    match.activePreview = null;
    if (match.phaseReadyGate) {
      match.phaseReadyGate.safetyDeadline = now + 25_000;
    }
    for (const p of this.getMatchParticipants(room, match)) {
      if (!p.member.socket) continue;
      const snap = this.buildSnapshot(room, p.member.memberId);
      this.send(p.member.socket, {
        type: 'match:preview-released',
        seq: preview.seq,
        event: {
          ...preview.revealEventBase,
          snapshot: snap,
        },
        snapshot: snap,
      });
    }
  }

  private concludeRound(
    room: InternalRoom,
    match: InternalMatch,
    nextActive: 0 | 1,
    summaryTitle: string,
    summaryDetail: string,
  ): void {
    if (match.fighters[0].hp <= 0 || match.fighters[1].hp <= 0) {
      match.phase = 'victory';
      match.winnerSeat = match.fighters[0].hp <= 0 ? 1 : 0;
      match.winReason = 'ko';
      match.drawingSeat = null;
      match.reactingSeat = null;
      match.pendingIncoming = null;
      match.pendingDeduction = null;
      match.roundConcluded = null;
      match.phaseReadyGate = null;
      match.status = 'finished';
      room.pairings.delete(match.pairingId);
      return;
    }

    match.phase = 'round-concluded';
    match.drawingSeat = null;
    match.reactingSeat = null;
    match.pendingIncoming = null;
    match.pendingDeduction = null;
    match.phaseReadyGate = null;
    match.playbackHoldUntil = 0;
    match.roundConcluded = {
      seq: match.eventSeq,
      nextPlayerSeat: nextActive,
      nextPlayerName: match.fighters[nextActive].name,
      summaryTitle,
      summaryDetail,
    };
  }

  private beginNextTurn(room: InternalRoom, match: InternalMatch, nextActive: 0 | 1): void {
    const nextFighter = match.fighters[nextActive];
    if (nextFighter.standingWall) {
      nextFighter.standingWall.turnsLeft -= 1;
      if (nextFighter.standingWall.turnsLeft <= 0) {
        nextFighter.standingWall = null;
      }
    }

    const stunDeduction = nextFighter.stunSec;
    nextFighter.stunSec = 0;
    const effectiveSec = Math.max(MIN_STUNNED_TURN_SEC, match.settings.castTimeSec - stunDeduction);
    const actualStunApplied = Math.max(0, match.settings.castTimeSec - effectiveSec);
    const totalMs = Math.round(effectiveSec * 1000);

    match.eventSeq += 1;
    match.turnNumber += 1;
    match.activePlayer = nextActive;
    match.phase = 'draw';
    match.drawingSeat = nextActive;
    match.reactingSeat = null;
    match.pendingIncoming = null;
    match.pendingDeduction = null;
    match.roundConcluded = null;
    match.lastStunAppliedSec = actualStunApplied;
    match.timerTotalMs = totalMs;
    match.timerRemainingMs = totalMs;
    match.playbackHoldUntil = 0;
    match.phaseReadyGate = {
      seat: nextActive,
      phase: 'draw',
      seq: match.eventSeq,
      safetyDeadline: Date.now() + 25_000,
    };
    match.privateDraftStrokes = [];
    match.privateDraftMode = 'PROJECTILE';
    match.lastDraftRecognized = null;
    match.opponentDraft = {
      seat: nextActive,
      stabilityPercent: 0,
      hasInk: false,
      movementMode: 'PROJECTILE',
      strokeCount: 0,
    };

    this.broadcastMatchState(room, match);
  }

  private async resolveDeductionChoice(
    room: InternalRoom,
    match: InternalMatch,
    member: InternalMember,
    seatIdx: 0 | 1,
    choice: 'cast' | 'pass',
  ): Promise<void> {
    if (!match.pendingDeduction) return;
    const ded = match.pendingDeduction;
    match.pendingDeduction = null;

    if (
      choice === 'cast' &&
      ded.salvagedSolid &&
      ded.salvagedGlyph.solid &&
      ded.salvagedGlyph.element
    ) {
      match.resolvingCast = true;
      try {
        await this.executeSolidCast(
          room,
          match,
          member,
          seatIdx,
          ded.salvagedGlyph,
          ded.prunedStrokes,
          ded.movementMode,
          ded.isCounterMode,
          true,
          ded.salvageNote,
        );
      } finally {
        match.resolvingCast = false;
      }
      return;
    }

    const oppSeat: 0 | 1 = seatIdx === 0 ? 1 : 0;
    if (ded.isCounterMode && match.pendingIncoming) {
      this.resolveTakeHit(
        room,
        match,
        ded.salvagedSolid
          ? `${member.nickname} yielded counter after time expired.`
          : `${member.nickname}'s counter timed out with no valid Effector sigil.`,
      );
      return;
    }

    match.eventSeq += 1;
    const forfeitSeq = match.eventSeq;
    const detail = ded.salvagedSolid
      ? `${member.nickname} forfeited the turn after time expired.`
      : `${member.nickname} ran out of time without a valid Effector sigil — round forfeited.`;
    this.concludeRound(room, match, oppSeat, 'ROUND FORFEITED', detail);
    this.broadcastMatchState(room, match);
    setTimeout(() => {
      if (
        room.matches.get(match.matchId) === match &&
        match.phase === 'round-concluded' &&
        match.roundConcluded?.seq === forfeitSeq
      ) {
        this.beginNextTurn(room, match, oppSeat);
      }
    }, 2450);
  }

  private async resolveSubmittedCast(
    room: InternalRoom,
    match: InternalMatch,
    member: InternalMember,
    casterSeat: 0 | 1,
    rawStrokes: unknown,
    movementMode: MovementMode,
    timedOut: boolean,
  ): Promise<void> {
    match.resolvingCast = true;

    try {
      const check = validateAndSanitizeStrokes(rawStrokes, {
        allowEmpty: true,
        checkKinematics: !timedOut,
        allowStamps: (match.settings.stampMode ?? 'stamp') === 'stamp',
      });

      const isCounter = match.phase === 'counter-draw';
      const oppSeat: 0 | 1 = casterSeat === 0 ? 1 : 0;

      if (!check.ok) {
        const errMsg = check.reason ?? 'Cast rejected by anti-cheat.';
        this.send(member.socket, {
          type: 'match:cast-rejected',
          message: errMsg,
        });
        this.send(member.socket, {
          type: 'room:notice',
          notice: { level: 'error', message: errMsg },
        });
        if (!timedOut) return;
      }

      const strokes = check.ok ? check.sanitizedStrokes : [];
      const fp = fingerprintStrokes(strokes);
      const raw =
        strokes.length > 0 &&
        match.lastDraftRecognized &&
        match.lastDraftRecognized.fingerprint === fp
          ? match.lastDraftRecognized.raw
          : await serverGlyphRecognizer.readStrokes(strokes);
      const ingested = ingestReading(raw);
      const glyph = resolveGlyph(ingested, movementMode);

      if (!timedOut && (!glyph.solid || !glyph.element)) {
        const msg =
          glyph.blockingErrors[0]?.userMessage ??
          'Glyph is not solid yet — fix blocking errors before casting.';
        this.send(member.socket, {
          type: 'match:cast-rejected',
          message: msg,
        });
        this.send(member.socket, {
          type: 'room:notice',
          notice: { level: 'warning', message: msg },
        });
        return;
      }

      if (timedOut && (!glyph.solid || !glyph.element)) {
        const salvage = salvageGlyphOnTimeout(ingested, movementMode);
        let prunedStrokes = strokes;
        for (const item of salvage.deductedSlots) {
          prunedStrokes = removeStrokesInSlotServer(prunedStrokes, item.slot);
        }
        const salvagedSolid = Boolean(salvage.salvagedGlyph.solid && salvage.salvagedGlyph.element);

        if (!salvagedSolid) {
          if (isCounter && match.pendingIncoming) {
            this.resolveTakeHit(
              room,
              match,
              `${member.nickname}'s counter timed out with no valid Effector sigil.`,
            );
            return;
          }
          match.eventSeq += 1;
          const forfeitSeq = match.eventSeq;
          const detail = `${member.nickname} ran out of time without a valid Effector sigil — turn forfeited.`;
          this.concludeRound(room, match, oppSeat, 'ROUND FORFEITED', detail);
          this.broadcastMatchState(room, match);
          setTimeout(() => {
            if (
              room.matches.get(match.matchId) === match &&
              match.phase === 'round-concluded' &&
              match.roundConcluded?.seq === forfeitSeq
            ) {
              this.beginNextTurn(room, match, oppSeat);
            }
          }, 2450);
          return;
        }

        const salvageNote =
          salvage.deductedSlots.length > 0
            ? `Time up — salvaged ${salvage.salvagedGlyph.stability.totalPercent}% stability after trimming ${salvage.deductedSlots.map((d) => d.slot).join(', ')}.`
            : null;

        match.eventSeq += 1;
        const seq = match.eventSeq;
        const nowMs = Date.now();
        match.phase = 'timeout-deduction';
        match.drawingSeat = null;
        match.reactingSeat = null;
        match.phaseReadyGate = null;
        match.playbackHoldUntil = 0;
        match.pendingDeduction = {
          seq,
          seat: casterSeat,
          playerName: member.nickname,
          opponentName: match.fighters[oppSeat].name,
          isCounterMode: isCounter,
          incomingSpellName: isCounter ? match.pendingIncoming?.contender.spellName : undefined,
          movementMode,
          prunedStrokes,
          salvagedGlyph: salvage.salvagedGlyph,
          salvageNote,
          deductedSlots: salvage.deductedSlots,
          lostStabilityPercent: salvage.lostStabilityPercent,
          originalPotentialPercent: salvage.originalPotentialPercent,
          finalStabilityPercent: salvage.salvagedGlyph.stability.totalPercent,
          salvagedSolid: true,
          autoResolveAt: nowMs + DEDUCTION_AUTO_RESOLVE_MS,
          autoResolveTotalMs: DEDUCTION_AUTO_RESOLVE_MS,
          lastBroadcastSec: Math.ceil(DEDUCTION_AUTO_RESOLVE_MS / 1000),
        };
        this.broadcastMatchState(room, match);
        return;
      }

      await this.executeSolidCast(
        room,
        match,
        member,
        casterSeat,
        glyph,
        strokes,
        movementMode,
        isCounter,
        timedOut,
        null,
      );
    } finally {
      match.resolvingCast = false;
    }
  }

  private async executeSolidCast(
    room: InternalRoom,
    match: InternalMatch,
    member: InternalMember,
    casterSeat: 0 | 1,
    glyph: ResolvedGlyph,
    strokes: Stroke[],
    movementMode: MovementMode,
    isCounter: boolean,
    timedOut: boolean,
    salvageNote: string | null,
  ): Promise<void> {
    if (!glyph.solid || !glyph.element) return;

    const oppSeat: 0 | 1 = casterSeat === 0 ? 1 : 0;

    match.eventSeq += 1;
    const seq = match.eventSeq;
    const spellTitle = buildSpellTitle(glyph);

    const requiredStability = glyph.stability.totalPercent;
    const roll = crypto.randomInt(1001) / 10;
    const succeeded = roll <= requiredStability;

    if (!succeeded) {
      let directDamageToSeat: 0 | 1 | null = null;
      let directDamageAmount = 0;
      let directElement = null;
      let directStunSec = 0;
      const incomingForEvent = isCounter ? match.pendingIncoming?.contender ?? null : null;

      if (isCounter && match.pendingIncoming) {
        const inc = match.pendingIncoming.contender;
        if (inc.mode === 'STATIONARY') {
          match.fighters[inc.casterId].standingWall = {
            element: inc.element,
            form: inc.stage1Form,
            spellName: inc.spellName,
            hp: inc.wallStrength,
            maxHp: inc.wallStrength,
            turnsLeft: 2,
            contender: inc,
          };
          this.concludeRound(
            room,
            match,
            casterSeat,
            'COUNTER SHATTERED · GUARD STOOD!',
            `${member.nickname}'s counter shattered (${roll.toFixed(1)}% > ${requiredStability}%), so ${inc.spellName} stood unopposed!`,
          );
        } else {
          const defender = match.fighters[casterSeat];
          let dmg = 0;
          let stun = 0;
          let blockedByWall = false;
          let clash: ClashResolution | null = null;
          if (defender.standingWall) {
            clash = resolvePhenomenonClash(inc, defender.standingWall.contender, {
              standingWallSingleBlock: true,
            });
            defender.standingWall = null;
            if (clash.outcome === 'COUNTER_WALL_NULLIFY') {
              blockedByWall = true;
            } else {
              dmg = Math.max(1, Math.round(inc.hitDamage * clash.damageMultiplier));
              defender.hp = Math.max(0, defender.hp - dmg);
              stun = computeElementStunPenaltySec(inc.element, inc.stage1Blueprint.lifetimeTicks, {
                boosted: clash.powerSurgeApplied,
                castTimeSec: match.settings.castTimeSec,
              });
              if (stun > 0) defender.stunSec += stun;
            }
          } else {
            dmg = Math.max(1, Math.round(inc.hitDamage));
            defender.hp = Math.max(0, defender.hp - dmg);
            stun = computeElementStunPenaltySec(inc.element, inc.stage1Blueprint.lifetimeTicks, {
              castTimeSec: match.settings.castTimeSec,
            });
            if (stun > 0) defender.stunSec += stun;
          }
          directDamageToSeat = blockedByWall ? null : casterSeat;
          directDamageAmount = dmg;
          directElement = blockedByWall ? null : inc.element;
          directStunSec = stun;
          this.concludeRound(
            room,
            match,
            casterSeat,
            blockedByWall ? 'COUNTER SHATTERED · WALL HELD!' : 'COUNTER SHATTERED!',
            blockedByWall
              ? `${member.nickname}'s counter shattered (${roll.toFixed(1)}% > ${requiredStability}%), but their standing wall blocked ${inc.spellName} and shattered.`
              : clash
                ? `${member.nickname}'s counter shattered (${roll.toFixed(1)}% > ${requiredStability}%), ${inc.spellName} breached their standing wall and dealt ${dmg} DMG!`
                : `${member.nickname}'s counter shattered (${roll.toFixed(1)}% > ${requiredStability}%) and ${inc.spellName} dealt ${dmg} DMG!`,
          );
        }
      } else {
        this.concludeRound(
          room,
          match,
          oppSeat,
          'CARD SHATTERED!',
          `${member.nickname}'s ${spellTitle} shattered on cast (rolled ${roll.toFixed(1)}% > ${requiredStability}% stability).`,
        );
      }

      this.broadcastCastReveal(room, match, {
        seq,
        casterSeat,
        casterName: member.nickname,
        isCounter,
        strokes,
        movementMode,
        spellTitle,
        element: glyph.element,
        firstForm: glyph.forms.first,
        lastForm: glyph.forms.last,
        stabilityPercent: requiredStability,
        solid: true,
        succeeded: false,
        roll,
        requiredStability,
        timedOut,
        salvageNote,
        rejectReason: null,
        contender: null,
        clash: null,
        incomingContender: incomingForEvent,
        directDamageToSeat,
        directDamageAmount,
        directElement,
        directBoosted: false,
        directStunSec,
        backlashSeat: null,
        backlashAmount: 0,
        opensReactionWindow: false,
        snapshot: this.buildSnapshot(room, member.memberId),
      });
      if (match.status === 'finished') {
        this.broadcastLobbyOnlyState(room, new Set(match.participantIds));
      }
      return;
    }

    const basis = createSideViewBasis(casterSeat === 0 ? 1 : -1);
    const casterOrigin = { x: casterSeat === 0 ? 180 : 720, y: 240, z: 0 };
    const targetOrigin = { x: casterSeat === 0 ? 720 : 180, y: 240, z: 0 };
    const assembly = assemblePhenomenon(glyph, casterOrigin, targetOrigin, basis);
    if (!assembly) return;

    const contender = buildClashContender(casterSeat, member.nickname, glyph, assembly);
    const casterFighter = match.fighters[casterSeat];
    const oppFighter = match.fighters[oppSeat];
    const nowMs = Date.now();

    const makePreviewData = (
      c: ClashContender,
      counterFlag: boolean,
    ): Omit<OnlineActivePreviewState, 'lockRemainingMs' | 'lockTotalMs' | 'unlocked'> => ({
      seq,
      casterSeat,
      casterName: member.nickname,
      opponentName: oppFighter.name,
      isCounter: counterFlag,
      spellName: c.spellName,
      element: c.element,
      mode: c.mode,
      isWall: c.mode === 'STATIONARY',
      wallStrength: c.wallStrength,
      clashPower: c.baseClashPower,
      stage1Form: c.stage1Form,
      stage2Form: c.stage2Form,
      totalDamage: c.hitDamage,
      statusLabel: c.statusPayloads.map((s) => s.label).join(' · ') || 'Direct Impact',
      penetration: c.penetration,
      durationSec: c.durationSec,
      roll,
      requiredStability,
      strokes,
    });

    // ── BRANCH A: Counter Cast vs Pending Incoming Spell ──
    if (isCounter && match.pendingIncoming) {
      const incoming = match.pendingIncoming.contender;
      const clash = resolvePhenomenonClash(incoming, contender);
      const res = this.applyClashOutcome(match, incoming, contender, clash);
      this.concludeRound(room, match, casterSeat, clash.headline, clash.detailLine);

      const revealBase: CastRevealEvent = {
        seq,
        casterSeat,
        casterName: member.nickname,
        isCounter: true,
        strokes,
        movementMode,
        spellTitle: contender.spellName,
        element: contender.element,
        firstForm: glyph.forms.first,
        lastForm: glyph.forms.last,
        stabilityPercent: requiredStability,
        solid: true,
        succeeded: true,
        roll,
        requiredStability,
        timedOut,
        salvageNote,
        rejectReason: null,
        contender,
        clash,
        incomingContender: incoming,
        directDamageToSeat: res.directDamageToSeat,
        directDamageAmount: res.directDamageAmount,
        directElement: res.directElement,
        directBoosted: res.directBoosted,
        directStunSec: res.directStunSec,
        backlashSeat: res.backlashSeat,
        backlashAmount: res.backlashAmount,
        opensReactionWindow: false,
        previewLockMs: PREVIEW_LOCK_MS,
        snapshot: this.buildSnapshot(room, member.memberId),
      };

      match.activePreview = {
        seq,
        casterSeat,
        unlockAt: nowMs + PREVIEW_LOCK_MS,
        lockTotalMs: PREVIEW_LOCK_MS,
        safetyDeadline: nowMs + PREVIEW_SAFETY_MS,
        lastBroadcastSec: Math.ceil(PREVIEW_LOCK_MS / 1000),
        unlockedBroadcasted: false,
        previewData: makePreviewData(contender, true),
        revealEventBase: revealBase,
      };

      this.broadcastCastReveal(room, match, revealBase);
      if (match.status === 'finished') {
        this.broadcastLobbyOnlyState(room, new Set(match.participantIds));
      }
      return;
    }

    // ── BRANCH B: Primary Turn Cast — Stationary Wall ──
    if (contender.mode === 'STATIONARY') {
      const wallPolicy = evaluateWallStreakPolicy({
        movementMode: 'STATIONARY',
        currentWallStreak: casterFighter.wallStreak,
        currentGlobalWallCasts: match.consecutiveWallCasts,
        contender,
        castTimeSec: match.settings.castTimeSec,
      });
      match.consecutiveWallCasts = wallPolicy.nextGlobalWallCasts;

      if (wallPolicy.wallOverloadTriggered) {
        match.fighters[0].standingWall = null;
        match.fighters[0].wallStreak = 0;
        match.fighters[1].standingWall = null;
        match.fighters[1].wallStreak = 0;
        casterFighter.hp = Math.max(0, casterFighter.hp - wallPolicy.overloadDamage);
        casterFighter.stunSec += wallPolicy.overloadStunSec;

        this.concludeRound(
          room,
          match,
          oppSeat,
          'WALL OVERLOAD!',
          `${member.nickname}'s wall streak overloaded! All barriers shatter (-${wallPolicy.overloadDamage} HP · -${wallPolicy.overloadStunSec}s Stun).`,
        );

        this.broadcastCastReveal(room, match, {
          seq,
          casterSeat,
          casterName: member.nickname,
          isCounter: false,
          strokes,
          movementMode,
          spellTitle: wallPolicy.adjustedContender.spellName,
          element: wallPolicy.adjustedContender.element,
          firstForm: glyph.forms.first,
          lastForm: glyph.forms.last,
          stabilityPercent: requiredStability,
          solid: true,
          succeeded: true,
          roll,
          requiredStability,
          timedOut,
          salvageNote,
          rejectReason: null,
          contender: wallPolicy.adjustedContender,
          clash: null,
          incomingContender: null,
          directDamageToSeat: null,
          directDamageAmount: 0,
          directElement: null,
          directBoosted: false,
          directStunSec: wallPolicy.overloadStunSec,
          backlashSeat: casterSeat,
          backlashAmount: wallPolicy.overloadDamage,
          opensReactionWindow: false,
          snapshot: this.buildSnapshot(room, member.memberId),
        });
        if (match.status === 'finished') {
          this.broadcastLobbyOnlyState(room, new Set(match.participantIds));
        }
        return;
      }

      casterFighter.wallStreak = wallPolicy.nextWallStreak;
      const wallContender = wallPolicy.adjustedContender;

      match.pendingIncoming = {
        attackerId: casterSeat,
        contender: wallContender,
        castTimeSec: match.settings.castTimeSec,
      };
      const reactMs = match.settings.reactionWindowSec * 1000;
      match.phase = 'reaction-window';
      match.drawingSeat = null;
      match.reactingSeat = oppSeat;
      match.roundConcluded = null;
      match.pendingDeduction = null;
      match.timerTotalMs = reactMs;
      match.timerRemainingMs = reactMs;
      match.playbackHoldUntil = 0;
      match.lastDraftRecognized = null;
      match.phaseReadyGate = {
        seat: oppSeat,
        phase: 'reaction-window',
        seq,
        safetyDeadline: nowMs + PREVIEW_SAFETY_MS,
      };

      const revealBase: CastRevealEvent = {
        seq,
        casterSeat,
        casterName: member.nickname,
        isCounter: false,
        strokes,
        movementMode,
        spellTitle: wallContender.spellName,
        element: wallContender.element,
        firstForm: glyph.forms.first,
        lastForm: glyph.forms.last,
        stabilityPercent: requiredStability,
        solid: true,
        succeeded: true,
        roll,
        requiredStability,
        timedOut,
        salvageNote,
        rejectReason: null,
        contender: wallContender,
        clash: null,
        incomingContender: null,
        directDamageToSeat: null,
        directDamageAmount: 0,
        directElement: null,
        directBoosted: false,
        directStunSec: 0,
        backlashSeat: null,
        backlashAmount: 0,
        opensReactionWindow: true,
        previewLockMs: PREVIEW_LOCK_MS,
        snapshot: this.buildSnapshot(room, member.memberId),
      };

      match.activePreview = {
        seq,
        casterSeat,
        unlockAt: nowMs + PREVIEW_LOCK_MS,
        lockTotalMs: PREVIEW_LOCK_MS,
        safetyDeadline: nowMs + PREVIEW_SAFETY_MS,
        lastBroadcastSec: Math.ceil(PREVIEW_LOCK_MS / 1000),
        unlockedBroadcasted: false,
        previewData: makePreviewData(wallContender, false),
        revealEventBase: revealBase,
      };

      this.broadcastCastReveal(room, match, revealBase);
      return;
    }

    // ── BRANCH C: Primary Turn Cast — Projectile ──
    casterFighter.wallStreak = 0;
    match.consecutiveWallCasts = 0;

    match.pendingIncoming = {
      attackerId: casterSeat,
      contender,
      castTimeSec: match.settings.castTimeSec,
    };
    const reactMs = match.settings.reactionWindowSec * 1000;
    match.phase = 'reaction-window';
    match.drawingSeat = null;
    match.reactingSeat = oppSeat;
    match.roundConcluded = null;
    match.pendingDeduction = null;
    match.timerTotalMs = reactMs;
    match.timerRemainingMs = reactMs;
    match.playbackHoldUntil = 0;
    match.lastDraftRecognized = null;
    match.phaseReadyGate = {
      seat: oppSeat,
      phase: 'reaction-window',
      seq,
      safetyDeadline: nowMs + PREVIEW_SAFETY_MS,
    };

    const revealBase: CastRevealEvent = {
      seq,
      casterSeat,
      casterName: member.nickname,
      isCounter: false,
      strokes,
      movementMode,
      spellTitle: contender.spellName,
      element: contender.element,
      firstForm: glyph.forms.first,
      lastForm: glyph.forms.last,
      stabilityPercent: requiredStability,
      solid: true,
      succeeded: true,
      roll,
      requiredStability,
      timedOut,
      salvageNote,
      rejectReason: null,
      contender,
      clash: null,
      incomingContender: null,
      directDamageToSeat: null,
      directDamageAmount: 0,
      directElement: null,
      directBoosted: false,
      directStunSec: 0,
      backlashSeat: null,
      backlashAmount: 0,
      opensReactionWindow: true,
      previewLockMs: PREVIEW_LOCK_MS,
      snapshot: this.buildSnapshot(room, member.memberId),
    };

    match.activePreview = {
      seq,
      casterSeat,
      unlockAt: nowMs + PREVIEW_LOCK_MS,
      lockTotalMs: PREVIEW_LOCK_MS,
      safetyDeadline: nowMs + PREVIEW_SAFETY_MS,
      lastBroadcastSec: Math.ceil(PREVIEW_LOCK_MS / 1000),
      unlockedBroadcasted: false,
      previewData: makePreviewData(contender, false),
      revealEventBase: revealBase,
    };

    this.broadcastCastReveal(room, match, revealBase);
  }

  private resolveTakeHit(room: InternalRoom, match: InternalMatch, reasonNote?: string): void {
    if (!match.pendingIncoming) return;
    const incoming = match.pendingIncoming.contender;
    const attackerSeat = match.pendingIncoming.attackerId;
    const defenderSeat: 0 | 1 = attackerSeat === 0 ? 1 : 0;
    const defender = match.fighters[defenderSeat];

    match.eventSeq += 1;
    const seq = match.eventSeq;

    if (incoming.mode === 'STATIONARY') {
      match.fighters[attackerSeat].standingWall = {
        element: incoming.element,
        form: incoming.stage1Form,
        spellName: incoming.spellName,
        hp: incoming.wallStrength,
        maxHp: incoming.wallStrength,
        turnsLeft: 2,
        contender: incoming,
      };
      const summaryTitle = `${incoming.spellName.toUpperCase()} ERECTED`;
      const baseDetail = `${match.fighters[attackerSeat].name} raised a standing Stationary Guard (PWR ${incoming.baseClashPower} ×1.35).`;
      this.concludeRound(
        room,
        match,
        defenderSeat,
        summaryTitle,
        reasonNote ? `${reasonNote} ${baseDetail}` : baseDetail,
      );
      for (const p of this.getMatchParticipants(room, match)) {
        if (!p.member.socket) continue;
        const ev: DirectHitEvent = {
          seq,
          attackerSeat,
          defenderSeat,
          contender: incoming,
          damage: 0,
          stunSec: 0,
          blockedByWall: false,
          clash: null,
          wallContender: null,
          snapshot: this.buildSnapshot(room, p.member.memberId),
        };
        this.send(p.member.socket, { type: 'match:direct-hit', event: ev });
      }
      return;
    }

    let damage = 0;
    let stunSec = 0;
    let blockedByWall = false;
    let clash: ClashResolution | null = null;
    const wallContender = defender.standingWall ? defender.standingWall.contender : null;

    if (defender.standingWall) {
      clash = resolvePhenomenonClash(incoming, defender.standingWall.contender, {
        standingWallSingleBlock: true,
      });
      defender.standingWall = null;
      if (clash.outcome === 'COUNTER_WALL_NULLIFY') {
        blockedByWall = true;
        damage = 0;
        stunSec = 0;
      } else {
        damage = Math.max(1, Math.round(incoming.hitDamage * clash.damageMultiplier));
        defender.hp = Math.max(0, defender.hp - damage);
        stunSec = computeElementStunPenaltySec(
          incoming.element,
          incoming.stage1Blueprint.lifetimeTicks,
          { boosted: clash.powerSurgeApplied, castTimeSec: match.settings.castTimeSec },
        );
        if (stunSec > 0) defender.stunSec += stunSec;
      }
    } else {
      damage = Math.max(1, Math.round(incoming.hitDamage));
      defender.hp = Math.max(0, defender.hp - damage);
      stunSec = computeElementStunPenaltySec(
        incoming.element,
        incoming.stage1Blueprint.lifetimeTicks,
        { castTimeSec: match.settings.castTimeSec },
      );
      if (stunSec > 0) defender.stunSec += stunSec;
    }

    const summaryTitle = blockedByWall ? 'WALL BLOCKED ATTACK!' : `${incoming.spellName.toUpperCase()} HIT!`;
    const baseDetail = blockedByWall
      ? `${defender.name}'s standing wall nullified ${incoming.spellName} and shattered.`
      : `${defender.name} took ${damage} DMG${stunSec > 0 ? ` (-${stunSec}s Stun)` : ''}.`;
    this.concludeRound(
      room,
      match,
      defenderSeat,
      summaryTitle,
      reasonNote ? `${reasonNote} ${baseDetail}` : baseDetail,
    );

    for (const p of this.getMatchParticipants(room, match)) {
      if (!p.member.socket) continue;
      const ev: DirectHitEvent = {
        seq,
        attackerSeat,
        defenderSeat,
        contender: incoming,
        damage,
        stunSec,
        blockedByWall,
        clash,
        wallContender,
        snapshot: this.buildSnapshot(room, p.member.memberId),
      };
      this.send(p.member.socket, { type: 'match:direct-hit', event: ev });
    }
    if (match.status === 'finished') {
      this.broadcastLobbyOnlyState(room, new Set(match.participantIds));
    }
  }

  private applyClashOutcome(
    match: InternalMatch,
    incoming: ClashContender,
    counter: ClashContender,
    clash: ClashResolution,
  ): {
    directDamageToSeat: 0 | 1 | null;
    directDamageAmount: number;
    directElement: ClashContender['element'] | null;
    directBoosted: boolean;
    directStunSec: number;
    backlashSeat: 0 | 1 | 'both' | null;
    backlashAmount: number;
  } {
    const incSeat = incoming.casterId;
    const ctrSeat = counter.casterId;

    let directDamageToSeat: 0 | 1 | null = null;
    let directDamageAmount = 0;
    let directElement: ClashContender['element'] | null = null;
    let directBoosted = false;
    let directStunSec = 0;
    let backlashSeat: 0 | 1 | 'both' | null = null;
    let backlashAmount = 0;

    if (clash.outcome === 'INCOMING_OVERPOWER' || clash.outcome === 'INCOMING_BREACH') {
      const dmg = Math.max(1, Math.round(incoming.hitDamage * clash.damageMultiplier));
      match.fighters[ctrSeat].hp = Math.max(0, match.fighters[ctrSeat].hp - dmg);
      match.fighters[ctrSeat].standingWall = null;
      const stun = computeElementStunPenaltySec(
        incoming.element,
        incoming.stage1Blueprint.lifetimeTicks,
        { boosted: clash.powerSurgeApplied, castTimeSec: match.settings.castTimeSec },
      );
      if (stun > 0) match.fighters[ctrSeat].stunSec += stun;
      directDamageToSeat = ctrSeat;
      directDamageAmount = dmg;
      directElement = incoming.element;
      directBoosted = clash.powerSurgeApplied;
      directStunSec = stun;
    } else if (clash.outcome === 'COUNTER_OVERPOWER' || clash.outcome === 'COUNTER_BREACH') {
      const dmg = Math.max(1, Math.round(counter.hitDamage * clash.damageMultiplier));
      match.fighters[incSeat].hp = Math.max(0, match.fighters[incSeat].hp - dmg);
      if (clash.outcome === 'COUNTER_BREACH') {
        match.fighters[incSeat].standingWall = null;
      }
      const stun = computeElementStunPenaltySec(
        counter.element,
        counter.stage1Blueprint.lifetimeTicks,
        { boosted: clash.powerSurgeApplied, castTimeSec: match.settings.castTimeSec },
      );
      if (stun > 0) match.fighters[incSeat].stunSec += stun;
      directDamageToSeat = incSeat;
      directDamageAmount = dmg;
      directElement = counter.element;
      directBoosted = clash.powerSurgeApplied;
      directStunSec = stun;
    } else if (clash.outcome === 'DUAL_WALL_OVERLOAD' && clash.wallRecoilDamage) {
      if (clash.survivingIncomingWallHp <= 0) {
        match.fighters[incSeat].standingWall = null;
      }
      if (clash.survivingCounterWallHp <= 0) {
        match.fighters[ctrSeat].standingWall = null;
      }
      backlashAmount = clash.wallRecoilDamage;
      if (clash.wallRecoilTarget === 'both') {
        backlashSeat = 'both';
        match.fighters[0].hp = Math.max(0, match.fighters[0].hp - clash.wallRecoilDamage);
        match.fighters[1].hp = Math.max(0, match.fighters[1].hp - clash.wallRecoilDamage);
      } else if (clash.wallRecoilTarget === 'incoming') {
        backlashSeat = incSeat;
        match.fighters[incSeat].hp = Math.max(
          0,
          match.fighters[incSeat].hp - clash.wallRecoilDamage,
        );
      } else if (clash.wallRecoilTarget === 'counter') {
        backlashSeat = ctrSeat;
        match.fighters[ctrSeat].hp = Math.max(
          0,
          match.fighters[ctrSeat].hp - clash.wallRecoilDamage,
        );
      }
    }

    return {
      directDamageToSeat,
      directDamageAmount,
      directElement,
      directBoosted,
      directStunSec,
      backlashSeat,
      backlashAmount,
    };
  }

  private broadcastCastReveal(
    room: InternalRoom,
    match: InternalMatch,
    baseEvent: CastRevealEvent,
  ): void {
    for (const p of this.getMatchParticipants(room, match)) {
      if (!p.member.socket) continue;
      this.send(p.member.socket, {
        type: 'match:cast-reveal',
        event: {
          ...baseEvent,
          snapshot: this.buildSnapshot(room, p.member.memberId),
        },
      });
    }
  }

  private tickRooms(): void {
    const now = Date.now();

    for (const [k, t] of this.tickets.entries()) {
      if (now > t.expiresAt) this.tickets.delete(k);
    }

    for (const [code, room] of this.rooms.entries()) {
      let anyConnected = false;
      for (const m of room.members.values()) {
        if (m.connected) {
          anyConnected = true;
          if (m.socket && now - m.lastPongAt > HEARTBEAT_TIMEOUT_MS) {
            const stale = m.socket;
            try {
              stale.close(4000, 'Heartbeat timeout');
            } catch {
              try {
                stale.terminate();
              } catch {
                // Ignore
              }
            }
            this.handleSocketDrop(room, m);
          }
        }
      }

      if (!anyConnected && now - room.lastActivityAt > ROOM_IDLE_TTL_MS) {
        this.rooms.delete(code);
        continue;
      }

      // Expire stale pending challenges
      let challengesExpired = false;
      for (const [cid, ch] of room.challenges.entries()) {
        if (now >= ch.expiresAt) {
          room.challenges.delete(cid);
          challengesExpired = true;
          const challenger = room.members.get(ch.challengerId);
          if (challenger?.socket) {
            this.send(challenger.socket, {
              type: 'room:notice',
              notice: {
                level: 'info',
                message: `Challenge to ${ch.targetName} expired.`,
              },
            });
          }
        }
      }
      if (challengesExpired) {
        this.broadcastRoomState(room);
      }

      // Transition animated 'starting' pairings into live matches once showcase finishes!
      for (const pairing of Array.from(room.pairings.values())) {
        if (pairing.phase === 'starting' && now >= pairing.startsAt) {
          this.launchPairedMatch(room, pairing);
        }
      }

      // Tick each active match inside this room independently
      for (const match of Array.from(room.matches.values())) {
        if (match.status === 'paused-disconnect' && match.disconnectPause) {
          const prevSec = Math.ceil(match.disconnectPause.graceRemainingMs / 1000);
          match.disconnectPause.graceRemainingMs = Math.max(
            0,
            match.disconnectPause.graceRemainingMs - 100,
          );
          const nextSec = Math.ceil(match.disconnectPause.graceRemainingMs / 1000);
          const justUnlocked =
            match.disconnectPause.graceRemainingMs === 0 && !match.disconnectPause.canClaimForfeit;
          if (justUnlocked) {
            match.disconnectPause.canClaimForfeit = true;
          }
          if (nextSec !== prevSec || justUnlocked) {
            for (const p of this.getMatchParticipants(room, match)) {
              if (!p.member.socket) continue;
              this.send(p.member.socket, {
                type: 'room:disconnect-pause',
                pause: { ...match.disconnectPause },
                snapshot: this.buildSnapshot(room, p.member.memberId),
              });
            }
          }
          continue;
        }

        if (match.status !== 'in-match' || match.phase === 'victory') continue;
        if (match.resolvingCast) continue;

        if (match.phase === 'intro' && match.introState) {
          if (now - match.introState.startedAt >= match.introState.totalMs) {
            this.finishIntroAndBeginTurn1(room, match);
          }
          continue;
        }

        if (match.activePreview) {
          const preview = match.activePreview;
          const remMs = Math.max(0, preview.unlockAt - now);
          const remSec = Math.ceil(remMs / 1000);
          const unlocked = remMs === 0;
          if (remSec !== preview.lastBroadcastSec || (unlocked && !preview.unlockedBroadcasted)) {
            preview.lastBroadcastSec = remSec;
            if (unlocked) preview.unlockedBroadcasted = true;
            for (const p of this.getMatchParticipants(room, match)) {
              if (!p.member.socket) continue;
              this.send(p.member.socket, {
                type: 'match:preview-tick',
                seq: preview.seq,
                lockRemainingMs: remMs,
                lockTotalMs: preview.lockTotalMs,
                unlocked,
              });
            }
          }
          if (now >= preview.safetyDeadline) {
            this.releaseActivePreview(room, match, now);
          }
          continue;
        }

        if (match.phase === 'timeout-deduction' && match.pendingDeduction) {
          const ded = match.pendingDeduction;
          const remMs = Math.max(0, ded.autoResolveAt - now);
          const remSec = Math.ceil(remMs / 1000);
          if (remSec !== ded.lastBroadcastSec) {
            ded.lastBroadcastSec = remSec;
            for (const p of this.getMatchParticipants(room, match)) {
              if (!p.member.socket) continue;
              this.send(p.member.socket, {
                type: 'match:deduction-tick',
                seq: ded.seq,
                autoResolveRemainingMs: remMs,
                autoResolveTotalMs: ded.autoResolveTotalMs,
              });
            }
          }
          if (remMs === 0) {
            const seatMember = room.members.get(match.participantIds[ded.seat]);
            if (seatMember) {
              void this.resolveDeductionChoice(room, match, seatMember, ded.seat, 'pass');
            }
          }
          continue;
        }

        if (match.phase === 'round-concluded') {
          continue;
        }

        if (match.phaseReadyGate) {
          if (now < match.phaseReadyGate.safetyDeadline) continue;
          match.phaseReadyGate = null;
          for (const p of this.getMatchParticipants(room, match)) {
            if (!p.member.socket) continue;
            this.send(p.member.socket, {
              type: 'room:timer-sync',
              phase: match.phase,
              timerRemainingMs: match.timerRemainingMs,
              timerTotalMs: match.timerTotalMs,
              timerPaused: false,
            });
          }
        }
        if (now < match.playbackHoldUntil) continue;

        const prevSec = Math.ceil(match.timerRemainingMs / 1000);
        match.timerRemainingMs = Math.max(0, match.timerRemainingMs - 100);
        const nextSec = Math.ceil(match.timerRemainingMs / 1000);

        if (nextSec !== prevSec && match.timerRemainingMs > 0) {
          for (const p of this.getMatchParticipants(room, match)) {
            if (!p.member.socket) continue;
            this.send(p.member.socket, {
              type: 'room:timer-sync',
              phase: match.phase,
              timerRemainingMs: match.timerRemainingMs,
              timerTotalMs: match.timerTotalMs,
              timerPaused: false,
            });
          }
        }

        if (match.timerRemainingMs === 0) {
          if (match.phase === 'reaction-window') {
            this.resolveTakeHit(room, match);
          } else if (
            (match.phase === 'draw' || match.phase === 'counter-draw') &&
            match.drawingSeat !== null
          ) {
            const drawerMember = room.members.get(match.participantIds[match.drawingSeat]);
            if (drawerMember) {
              void this.resolveSubmittedCast(
                room,
                match,
                drawerMember,
                match.drawingSeat,
                match.privateDraftStrokes,
                match.privateDraftMode,
                true,
              );
            }
          }
        }
      }
    }
  }
}

export const roomManager = new MultiplayerRoomManager();
