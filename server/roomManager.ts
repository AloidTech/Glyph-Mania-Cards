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
  type OnlineRoundConcludedState,
  type OnlineTimeoutDeductionState,
  type OpponentDraftState,
  type PublicRoomListing,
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
const HEARTBEAT_TIMEOUT_MS = 10_000;
const ROOM_IDLE_TTL_MS = 30 * 60_000;
const DRAFT_THROTTLE_MS = 550;
const MAX_ACTIVE_ROOMS = 200;
const PREVIEW_INTRO_MS = 2_800;
const PREVIEW_HOLD_SEC = 4;
const PREVIEW_LOCK_MS = PREVIEW_INTRO_MS + PREVIEW_HOLD_SEC * 1_000;
// Auto-skip preview after 10 seconds (4s lock + 6s open window) regardless of caster input
const PREVIEW_SAFETY_MS = PREVIEW_LOCK_MS + 6_000;
const DEDUCTION_AUTO_RESOLVE_MS = 30_000;
const MIN_STUNNED_TURN_SEC = 6;
const MATCH_INTRO_DURATION_MS = 6_250;

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

export interface SignedSessionPayload {
  roomCode: string;
  seat: 0 | 1;
  seatId: string;
  nickname: string;
  uid: string | null;
  iat: number;
}

interface WsTicket {
  roomCode: string;
  seat: 0 | 1;
  seatId: string;
  expiresAt: number;
}

interface InternalSeat {
  seat: 0 | 1;
  seatId: string;
  nickname: string;
  uid: string | null;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  socket: WebSocket | null;
  lastPongAt: number;
  lastDraftEvalAt: number;
  lastActionAt: number;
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

interface InternalRoom {
  code: string;
  status: RoomStatus;
  settings: LobbySettings;
  seats: [InternalSeat | null, InternalSeat | null];
  match: InternalMatch | null;
  disconnectPause: DisconnectPauseState | null;
  createdAt: number;
  lastActivityAt: number;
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
      (parsed.seat !== 0 && parsed.seat !== 1) ||
      typeof parsed.seatId !== 'string'
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function normalizeSettings(
  current: LobbySettings,
  patch: Partial<LobbySettings> | undefined,
): LobbySettings {
  if (!patch) return { ...current };
  const next = { ...current };
  if (patch.privacy === 'public' || patch.privacy === 'private') {
    next.privacy = patch.privacy;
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
    patch.counterTimeSec === 10 ||
    patch.counterTimeSec === 15 ||
    patch.counterTimeSec === 20 ||
    patch.counterTimeSec === 30
  ) {
    next.counterTimeSec = patch.counterTimeSec;
  }
  if (
    patch.reactionWindowSec === 10 ||
    patch.reactionWindowSec === 15 ||
    patch.reactionWindowSec === 20
  ) {
    next.reactionWindowSec = patch.reactionWindowSec;
  } else if ((patch.reactionWindowSec as number | undefined) === 5) {
    next.reactionWindowSec = 10;
  }
  if (
    patch.stampMode === 'stamp' ||
    patch.stampMode === 'preview' ||
    patch.stampMode === 'none'
  ) {
    next.stampMode = patch.stampMode;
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

  private issueTicket(roomCode: string, seat: 0 | 1, seatId: string): string {
    const token = crypto.randomBytes(24).toString('base64url');
    this.tickets.set(token, {
      roomCode,
      seat,
      seatId,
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

  public listPublicRooms(): PublicRoomListing[] {
    const list: PublicRoomListing[] = [];
    for (const room of this.rooms.values()) {
      if (room.status !== 'waiting' || room.settings.privacy !== 'public') continue;
      const host = room.seats[0];
      if (!host) continue;
      const count = (room.seats[0] ? 1 : 0) + (room.seats[1] ? 1 : 0);
      if (count >= 2) continue;
      list.push({
        code: room.code,
        hostNickname: host.nickname,
        playerCount: count,
        maxPlayers: 2,
        maxHp: room.settings.maxHp,
        castTimeSec: room.settings.castTimeSec,
        counterTimeSec: room.settings.counterTimeSec,
        createdAt: room.createdAt,
      });
    }
    return list.sort((a, b) => b.createdAt - a.createdAt);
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
    const seatId = crypto.randomBytes(16).toString('hex');
    const now = Date.now();

    const hostSeat: InternalSeat = {
      seat: 0,
      seatId,
      nickname,
      uid,
      isHost: true,
      ready: true,
      connected: false,
      socket: null,
      lastPongAt: now,
      lastDraftEvalAt: 0,
      lastActionAt: now,
    };

    const room: InternalRoom = {
      code,
      status: 'waiting',
      settings: normalizeSettings(DEFAULT_LOBBY_SETTINGS, params.settings),
      seats: [hostSeat, null],
      match: null,
      disconnectPause: null,
      createdAt: now,
      lastActivityAt: now,
    };

    this.rooms.set(code, room);

    const sessionToken = signSession({
      roomCode: code,
      seat: 0,
      seatId,
      nickname,
      uid,
      iat: now,
    });
    const wsTicket = this.issueTicket(code, 0, seatId);

    return {
      ok: true,
      snapshot: this.buildSnapshot(room, 0),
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

    // If caller already holds a valid seat session for this exact room, resume seamlessly!
    if (params.existingSession && params.existingSession.roomCode === code) {
      const existingSeat = room.seats[params.existingSession.seat];
      if (existingSeat && existingSeat.seatId === params.existingSession.seatId) {
        const wsTicket = this.issueTicket(code, existingSeat.seat, existingSeat.seatId);
        const refreshed = signSession({
          roomCode: code,
          seat: existingSeat.seat,
          seatId: existingSeat.seatId,
          nickname: existingSeat.nickname,
          uid: existingSeat.uid,
          iat: Date.now(),
        });
        return {
          ok: true,
          snapshot: this.buildSnapshot(room, existingSeat.seat),
          sessionToken: refreshed,
          wsTicket,
        };
      }
    }

    if (room.status !== 'waiting') {
      return { ok: false, error: 'This match is already underway.', statusCode: 409 };
    }
    if (room.seats[1]) {
      return { ok: false, error: 'This room is full (2/2 players).', statusCode: 409 };
    }

    const nickname = sanitizeNicknameServer(params.nickname);
    const uid = typeof params.uid === 'string' && params.uid.length <= 128 ? params.uid : null;
    const seatId = crypto.randomBytes(16).toString('hex');
    const now = Date.now();

    const guestSeat: InternalSeat = {
      seat: 1,
      seatId,
      nickname,
      uid,
      isHost: false,
      ready: false,
      connected: false,
      socket: null,
      lastPongAt: now,
      lastDraftEvalAt: 0,
      lastActionAt: now,
    };

    room.seats[1] = guestSeat;
    room.lastActivityAt = now;

    this.broadcastRoomState(room);

    const sessionToken = signSession({
      roomCode: code,
      seat: 1,
      seatId,
      nickname,
      uid,
      iat: now,
    });
    const wsTicket = this.issueTicket(code, 1, seatId);

    return {
      ok: true,
      snapshot: this.buildSnapshot(room, 1),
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
    const seat = room.seats[session.seat];
    if (!seat || seat.seatId !== session.seatId) {
      return { ok: false, error: 'Seat no longer belongs to this session.' };
    }
    const wsTicket = this.issueTicket(room.code, seat.seat, seat.seatId);
    return {
      ok: true,
      snapshot: this.buildSnapshot(room, seat.seat),
      wsTicket,
    };
  }

  public leaveBySession(session: SignedSessionPayload | null): void {
    if (!session) return;
    const room = this.rooms.get(session.roomCode);
    if (!room) return;
    const seat = room.seats[session.seat];
    if (!seat || seat.seatId !== session.seatId) return;
    this.handlePlayerLeave(room, seat.seat);
  }

  public attachSocket(ticket: WsTicket, ws: WebSocket): boolean {
    const room = this.rooms.get(ticket.roomCode);
    if (!room) return false;
    const seat = room.seats[ticket.seat];
    if (!seat || seat.seatId !== ticket.seatId) return false;

    // Close any stale socket from previous tab/refresh cleanly
    if (seat.socket && seat.socket !== ws) {
      try {
        seat.socket.terminate();
      } catch {
        // Ignore close errors
      }
    }

    const wasDisconnectedInPause =
      room.status === 'paused-disconnect' &&
      room.disconnectPause?.disconnectedSeat === seat.seat;

    seat.socket = ws;
    seat.connected = true;
    seat.lastPongAt = Date.now();
    room.lastActivityAt = Date.now();

    ws.on('message', (raw) => {
      try {
        const text = typeof raw === 'string' ? raw : raw.toString('utf8');
        if (text.length > 260_000) return;
        const msg = JSON.parse(text) as ClientWsMessage;
        void this.handleWsMessage(room, seat, msg);
      } catch {
        // Ignore malformed packets
      }
    });

    ws.on('close', () => {
      if (seat.socket === ws) {
        this.handleSocketDrop(room, seat);
      }
    });

    if (wasDisconnectedInPause) {
      room.status = 'in-match';
      room.disconnectPause = null;
      if (room.match) {
        room.match.playbackHoldUntil = Date.now() + 900;
        if (room.match.introState && room.match.introState.pausedElapsedMs !== null) {
          room.match.introState.startedAt = Date.now() - room.match.introState.pausedElapsedMs;
          room.match.introState.pausedElapsedMs = null;
        }
      }
      for (const s of room.seats) {
        if (!s || !s.socket) continue;
        this.send(s.socket, {
          type: 'room:reconnected',
          reconnectedSeat: seat.seat,
          reconnectedName: seat.nickname,
          snapshot: this.buildSnapshot(room, s.seat),
        });
      }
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
    for (const s of room.seats) {
      if (!s || !s.socket) continue;
      this.send(s.socket, {
        type: 'room:state',
        snapshot: this.buildSnapshot(room, s.seat),
      });
    }
  }

  private buildSnapshot(room: InternalRoom, mySeat: 0 | 1): RoomSnapshot {
    const seats: [SeatSummary | null, SeatSummary | null] = [
      room.seats[0]
        ? {
            seat: 0,
            nickname: room.seats[0].nickname,
            uid: room.seats[0].uid,
            isHost: true,
            ready: room.seats[0].ready,
            connected: room.seats[0].connected,
          }
        : null,
      room.seats[1]
        ? {
            seat: 1,
            nickname: room.seats[1].nickname,
            uid: room.seats[1].uid,
            isHost: false,
            ready: room.seats[1].ready,
            connected: room.seats[1].connected,
          }
        : null,
    ];

    const now = Date.now();
    const activePreviewSnap: OnlineActivePreviewState | null = room.match?.activePreview
      ? (() => {
          const p = room.match.activePreview;
          const remMs = Math.max(0, p.unlockAt - now);
          return {
            ...p.previewData,
            lockRemainingMs: remMs,
            lockTotalMs: p.lockTotalMs,
            unlocked: remMs === 0,
          };
        })()
      : null;

    const pendingDeductionSnap: OnlineTimeoutDeductionState | null = room.match?.pendingDeduction
      ? (() => {
          const d = room.match.pendingDeduction;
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

    const introSnap: OnlineIntroState | null = room.match?.introState
      ? (() => {
          const intro = room.match.introState;
          const rawElapsed =
            intro.pausedElapsedMs !== null ? intro.pausedElapsedMs : now - intro.startedAt;
          return {
            elapsedMs: Math.min(intro.totalMs, Math.max(0, Math.round(rawElapsed))),
            totalMs: intro.totalMs,
            skippedSeats: Array.from(intro.skippedSeats),
          };
        })()
      : null;

    const matchSnap: OnlineMatchSnapshot | null = room.match
      ? {
          phase: room.match.phase,
          turnNumber: room.match.turnNumber,
          activePlayer: room.match.activePlayer,
          drawingSeat: room.match.drawingSeat,
          reactingSeat: room.match.reactingSeat,
          timerRemainingMs: Math.max(0, Math.round(room.match.timerRemainingMs)),
          timerTotalMs: room.match.timerTotalMs,
          timerPaused: Boolean(
            room.match.resolvingCast ||
              room.match.activePreview ||
              room.match.phase === 'intro' ||
              room.match.phase === 'timeout-deduction' ||
              room.match.phase === 'round-concluded' ||
              (room.match.phaseReadyGate && now < room.match.phaseReadyGate.safetyDeadline) ||
              now < room.match.playbackHoldUntil,
          ),
          eventSeq: room.match.eventSeq,
          lastStunAppliedSec: room.match.lastStunAppliedSec,
          fighters: [
            { ...room.match.fighters[0] },
            { ...room.match.fighters[1] },
          ],
          pendingIncoming: room.match.pendingIncoming,
          opponentDraft: { ...room.match.opponentDraft },
          activePreview: activePreviewSnap,
          pendingDeduction: pendingDeductionSnap,
          roundConcluded: room.match.roundConcluded ? { ...room.match.roundConcluded } : null,
          intro: introSnap,
          winnerSeat: room.match.winnerSeat,
          winReason: room.match.winReason,
        }
      : null;

    return {
      code: room.code,
      status: room.status,
      settings: { ...room.settings },
      seats,
      mySeat,
      match: matchSnap,
      disconnectPause: room.disconnectPause ? { ...room.disconnectPause } : null,
    };
  }

  private handleSocketDrop(room: InternalRoom, seat: InternalSeat): void {
    seat.connected = false;
    seat.socket = null;
    room.lastActivityAt = Date.now();

    if (room.status === 'in-match' && room.match && room.match.phase !== 'victory') {
      const otherSeat = room.seats[seat.seat === 0 ? 1 : 0];
      if (room.match.introState && room.match.introState.pausedElapsedMs === null) {
        room.match.introState.pausedElapsedMs = Math.min(
          room.match.introState.totalMs,
          Math.max(0, Date.now() - room.match.introState.startedAt),
        );
      }
      room.status = 'paused-disconnect';
      room.disconnectPause = {
        disconnectedSeat: seat.seat,
        disconnectedName: seat.nickname,
        pausedAt: Date.now(),
        graceRemainingMs: DISCONNECT_GRACE_MS,
        graceTotalMs: DISCONNECT_GRACE_MS,
        canClaimForfeit: false,
        waitingExtended: false,
      };
      if (otherSeat?.socket) {
        this.send(otherSeat.socket, {
          type: 'room:disconnect-pause',
          pause: { ...room.disconnectPause },
          snapshot: this.buildSnapshot(room, otherSeat.seat),
        });
      }
      return;
    }

    this.broadcastRoomState(room);
  }

  private handlePlayerLeave(room: InternalRoom, leavingSeat: 0 | 1): void {
    const leaving = room.seats[leavingSeat];
    const otherSeatIdx: 0 | 1 = leavingSeat === 0 ? 1 : 0;
    const other = room.seats[otherSeatIdx];

    if (leaving?.socket) {
      try {
        leaving.socket.close(1000, 'Left room');
      } catch {
        // Ignore close error
      }
      leaving.socket = null;
    }

    // Active match leave = immediate forfeit victory for the remaining player
    if (
      (room.status === 'in-match' || room.status === 'paused-disconnect') &&
      room.match &&
      room.match.phase !== 'victory'
    ) {
      room.match.phase = 'victory';
      room.match.winnerSeat = otherSeatIdx;
      room.match.winReason = 'forfeit';
      room.match.drawingSeat = null;
      room.match.reactingSeat = null;
      room.match.activePreview = null;
      room.match.pendingDeduction = null;
      room.match.roundConcluded = null;
      room.match.introState = null;
      room.status = 'finished';
      room.disconnectPause = null;
      if (other?.socket) {
        this.send(other.socket, {
          type: 'room:notice',
          notice: {
            level: 'info',
            message: `${leaving?.nickname ?? 'Opponent'} left the duel — you win by forfeit!`,
          },
        });
        this.send(other.socket, {
          type: 'room:state',
          snapshot: this.buildSnapshot(room, other.seat),
        });
      }
      room.seats[leavingSeat] = null;
      return;
    }

    if (leavingSeat === 0) {
      // Host leaving waiting lobby closes the room cleanly
      if (other?.socket) {
        this.send(other.socket, {
          type: 'room:closed',
          reason: 'Host closed the lobby.',
        });
      }
      this.rooms.delete(room.code);
      return;
    }

    // Challenger left waiting lobby
    room.seats[1] = null;
    if (room.status === 'finished') {
      if (!room.seats[0]) {
        this.rooms.delete(room.code);
        return;
      }
    }
    this.broadcastRoomState(room);
  }

  private async handleWsMessage(
    room: InternalRoom,
    seat: InternalSeat,
    msg: ClientWsMessage,
  ): Promise<void> {
    const now = Date.now();
    seat.lastPongAt = now;
    room.lastActivityAt = now;

    if (msg.type === 'ping') {
      this.send(seat.socket, { type: 'pong', serverTime: now });
      return;
    }

    if (msg.type === 'lobby:leave') {
      this.handlePlayerLeave(room, seat.seat);
      return;
    }

    if (msg.type === 'lobby:update-settings') {
      if (!seat.isHost || room.status !== 'waiting') return;
      if (now - seat.lastActionAt < 120) return;
      seat.lastActionAt = now;
      room.settings = normalizeSettings(room.settings, msg.settings);
      // Unready guest if rules changed so they review before match starts
      if (room.seats[1]) {
        room.seats[1].ready = false;
      }
      this.broadcastRoomState(room);
      return;
    }

    if (msg.type === 'lobby:set-ready') {
      if (seat.isHost || room.status !== 'waiting') return;
      seat.ready = Boolean(msg.ready);
      this.broadcastRoomState(room);
      return;
    }

    if (msg.type === 'lobby:kick-guest') {
      if (!seat.isHost || room.status !== 'waiting') return;
      const guest = room.seats[1];
      if (!guest) return;
      if (guest.socket) {
        this.send(guest.socket, { type: 'room:kicked', reason: 'Removed by host.' });
        try {
          guest.socket.close(1000, 'Kicked');
        } catch {
          // Ignore
        }
      }
      room.seats[1] = null;
      this.broadcastRoomState(room);
      return;
    }

    if (msg.type === 'lobby:start-match') {
      if (!seat.isHost || room.status !== 'waiting') return;
      const guest = room.seats[1];
      if (!guest) {
        this.send(seat.socket, {
          type: 'room:notice',
          notice: { level: 'warning', message: 'Waiting for a Challenger to join.' },
        });
        return;
      }
      if (!guest.ready) {
        this.send(seat.socket, {
          type: 'room:notice',
          notice: { level: 'warning', message: `${guest.nickname} is not ready yet.` },
        });
        return;
      }
      this.startMatch(room);
      return;
    }

    if (msg.type === 'match:rematch') {
      if (room.status !== 'finished') return;
      if (!room.seats[0] || !room.seats[1]) {
        this.send(seat.socket, {
          type: 'room:notice',
          notice: { level: 'warning', message: 'Opponent has already left the room.' },
        });
        return;
      }
      room.status = 'waiting';
      room.match = null;
      room.disconnectPause = null;
      room.seats[0].ready = true;
      room.seats[1].ready = false;
      this.broadcastRoomState(room);
      return;
    }

    if (msg.type === 'match:keep-waiting') {
      if (
        room.status === 'paused-disconnect' &&
        room.disconnectPause &&
        room.disconnectPause.disconnectedSeat !== seat.seat
      ) {
        room.disconnectPause.waitingExtended = true;
        this.broadcastRoomState(room);
      }
      return;
    }

    if (msg.type === 'match:forfeit-claim') {
      if (
        room.status === 'paused-disconnect' &&
        room.disconnectPause &&
        room.disconnectPause.disconnectedSeat !== seat.seat &&
        room.disconnectPause.canClaimForfeit &&
        room.match
      ) {
        room.match.phase = 'victory';
        room.match.winnerSeat = seat.seat;
        room.match.winReason = 'forfeit';
        room.match.drawingSeat = null;
        room.match.reactingSeat = null;
        room.match.activePreview = null;
        room.match.pendingDeduction = null;
        room.match.roundConcluded = null;
        room.match.introState = null;
        room.status = 'finished';
        room.disconnectPause = null;
        this.broadcastRoomState(room);
      }
      return;
    }

    if (!room.match || room.status !== 'in-match') return;
    const match = room.match;

    if (msg.type === 'match:skip-intro') {
      if (match.phase !== 'intro' || !match.introState) return;
      match.introState.skippedSeats.add(seat.seat);
      if (match.introState.skippedSeats.size >= 2) {
        this.finishIntroAndBeginTurn1(room);
      } else {
        this.broadcastRoomState(room);
      }
      return;
    }

    if (msg.type === 'match:draft-progress') {
      if (match.drawingSeat !== seat.seat) return;
      if (match.phase !== 'draw' && match.phase !== 'counter-draw') return;

      const check = validateAndSanitizeStrokes(msg.strokes, {
        allowEmpty: true,
        checkKinematics: false,
        allowStamps: (room.settings.stampMode ?? 'stamp') === 'stamp',
      });
      if (!check.ok) return;

      const mode: MovementMode =
        msg.movementMode === 'STATIONARY' ? 'STATIONARY' : 'PROJECTILE';
      match.privateDraftStrokes = check.sanitizedStrokes;
      match.privateDraftMode = mode;

      // Throttle server-side stability evaluation for opponent's live Card-Back cracks
      if (now - seat.lastDraftEvalAt < DRAFT_THROTTLE_MS && check.sanitizedStrokes.length > 0) {
        return;
      }
      seat.lastDraftEvalAt = now;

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
        seat: seat.seat,
        stabilityPercent,
        hasInk: check.sanitizedStrokes.length > 0,
        movementMode: mode,
        strokeCount: check.sanitizedStrokes.length,
      };
      match.opponentDraft = draft;

      // Broadcast ONLY stability/crack metadata — NEVER the raw strokes!
      const opp = room.seats[seat.seat === 0 ? 1 : 0];
      if (opp?.socket) {
        this.send(opp.socket, { type: 'room:draft-update', draft });
      }
      return;
    }

    if (msg.type === 'match:release-preview') {
      const preview = match.activePreview;
      if (!preview) return;
      if (seat.seat !== preview.casterSeat || msg.seq !== preview.seq) return;
      if (now >= preview.unlockAt) {
        this.releaseActivePreview(room, now);
      }
      return;
    }

    if (msg.type === 'match:deduction-choice') {
      const ded = match.pendingDeduction;
      if (match.phase !== 'timeout-deduction' || !ded) return;
      if (seat.seat !== ded.seat || msg.seq !== ded.seq) return;
      if (match.resolvingCast) return;
      const choice: 'cast' | 'pass' = msg.choice === 'cast' ? 'cast' : 'pass';
      await this.resolveDeductionChoice(room, seat, choice);
      return;
    }

    if (msg.type === 'match:proceed-next-turn') {
      const rc = match.roundConcluded;
      if (match.phase !== 'round-concluded' || !rc) return;
      if (match.activePreview) return;
      if (seat.seat !== rc.nextPlayerSeat || msg.seq !== rc.seq) return;
      this.beginNextTurn(room, rc.nextPlayerSeat);
      return;
    }

    if (msg.type === 'match:phase-ready') {
      if (match.activePreview) return;
      const gate = match.phaseReadyGate;
      if (
        gate &&
        gate.seat === seat.seat &&
        gate.phase === msg.phase &&
        msg.seq >= gate.seq
      ) {
        match.phaseReadyGate = null;
        match.playbackHoldUntil = 0;
        for (const s of room.seats) {
          if (!s?.socket) continue;
          this.send(s.socket, {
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
      if (match.drawingSeat !== seat.seat) return;
      if (match.phase !== 'draw' && match.phase !== 'counter-draw') return;
      if (match.resolvingCast || match.activePreview) return;
      match.phaseReadyGate = null;
      match.playbackHoldUntil = 0;
      const mode: MovementMode =
        msg.movementMode === 'STATIONARY' ? 'STATIONARY' : 'PROJECTILE';
      await this.resolveSubmittedCast(room, seat, msg.strokes, mode, false);
      return;
    }

    if (msg.type === 'match:reaction-choice') {
      if (match.phase !== 'reaction-window' || match.reactingSeat !== seat.seat) return;
      if (!match.pendingIncoming || match.activePreview) return;
      match.phaseReadyGate = null;
      match.playbackHoldUntil = 0;
      if (msg.choice === 'counter') {
        match.eventSeq += 1;
        const totalMs = Math.max(6_000, room.settings.counterTimeSec * 1000);
        match.phase = 'counter-draw';
        match.drawingSeat = seat.seat;
        match.reactingSeat = null;
        match.timerTotalMs = totalMs;
        match.timerRemainingMs = totalMs;
        match.phaseReadyGate = {
          seat: seat.seat,
          phase: 'counter-draw',
          seq: match.eventSeq,
          safetyDeadline: Date.now() + 8_000,
        };
        match.privateDraftStrokes = [];
        match.privateDraftMode = 'PROJECTILE';
        match.lastDraftRecognized = null;
        match.opponentDraft = {
          seat: seat.seat,
          stabilityPercent: 0,
          hasInk: false,
          movementMode: 'PROJECTILE',
          strokeCount: 0,
        };
        this.broadcastRoomState(room);
      } else {
        this.resolveTakeHit(room);
      }
    }
  }

  private startMatch(room: InternalRoom): void {
    const p0 = room.seats[0]!;
    const p1 = room.seats[1]!;
    const totalMs = room.settings.castTimeSec * 1000;

    room.status = 'in-match';
    room.disconnectPause = null;
    room.match = {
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
        makeFighter(0, p0.nickname, room.settings.maxHp),
        makeFighter(1, p1.nickname, room.settings.maxHp),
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

    this.broadcastRoomState(room);
  }

  private finishIntroAndBeginTurn1(room: InternalRoom): void {
    const match = room.match;
    if (!match || match.phase !== 'intro') return;
    match.introState = null;
    match.phase = 'draw';
    match.drawingSeat = 0;
    match.reactingSeat = null;
    match.eventSeq += 1;
    match.phaseReadyGate = {
      seat: 0,
      phase: 'draw',
      seq: match.eventSeq,
      safetyDeadline: Date.now() + 8_000,
    };
    this.broadcastRoomState(room);
  }

  private releaseActivePreview(room: InternalRoom, now: number): void {
    const match = room.match;
    if (!match || !match.activePreview) return;
    const preview = match.activePreview;
    match.activePreview = null;
    if (match.phaseReadyGate) {
      match.phaseReadyGate.safetyDeadline = now + 20_000;
    }
    for (const s of room.seats) {
      if (!s?.socket) continue;
      const snap = this.buildSnapshot(room, s.seat);
      this.send(s.socket, {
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
    nextActive: 0 | 1,
    summaryTitle: string,
    summaryDetail: string,
  ): void {
    const match = room.match;
    if (!match) return;

    // Check KO victory first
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
      room.status = 'finished';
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

  private beginNextTurn(room: InternalRoom, nextActive: 0 | 1): void {
    const match = room.match;
    if (!match) return;

    // Tick down standing wall duration on the player whose turn is starting
    const nextFighter = match.fighters[nextActive];
    if (nextFighter.standingWall) {
      nextFighter.standingWall.turnsLeft -= 1;
      if (nextFighter.standingWall.turnsLeft <= 0) {
        nextFighter.standingWall = null;
      }
    }

    // Apply any accumulated stun penalty to next player's cast timer (min 6s online)
    const stunDeduction = nextFighter.stunSec;
    nextFighter.stunSec = 0;
    const effectiveSec = Math.max(MIN_STUNNED_TURN_SEC, room.settings.castTimeSec - stunDeduction);
    const actualStunApplied = Math.max(0, room.settings.castTimeSec - effectiveSec);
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
      safetyDeadline: Date.now() + 10_000,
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

    this.broadcastRoomState(room);
  }

  private async resolveDeductionChoice(
    room: InternalRoom,
    seat: InternalSeat,
    choice: 'cast' | 'pass',
  ): Promise<void> {
    const match = room.match;
    if (!match || !match.pendingDeduction) return;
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
          seat,
          ded.salvagedGlyph,
          ded.prunedStrokes,
          ded.movementMode,
          ded.isCounterMode,
          true,
          ded.salvageNote,
        );
      } finally {
        if (room.match) room.match.resolvingCast = false;
      }
      return;
    }

    // Player forfeited / yielded or no valid Effector sigil remained
    const oppSeat: 0 | 1 = seat.seat === 0 ? 1 : 0;
    if (ded.isCounterMode && match.pendingIncoming) {
      this.resolveTakeHit(
        room,
        ded.salvagedSolid
          ? `${seat.nickname} yielded counter after time expired.`
          : `${seat.nickname}'s counter timed out with no valid Effector sigil.`,
      );
      return;
    }

    match.eventSeq += 1;
    const forfeitSeq = match.eventSeq;
    const detail = ded.salvagedSolid
      ? `${seat.nickname} forfeited the turn after time expired.`
      : `${seat.nickname} ran out of time without a valid Effector sigil — round forfeited.`;
    this.concludeRound(room, oppSeat, 'ROUND FORFEITED', detail);
    this.broadcastRoomState(room);
    setTimeout(() => {
      if (
        room.match &&
        room.match.phase === 'round-concluded' &&
        room.match.roundConcluded?.seq === forfeitSeq
      ) {
        this.beginNextTurn(room, oppSeat);
        this.broadcastRoomState(room);
      }
    }, 2450);
  }

  private async resolveSubmittedCast(
    room: InternalRoom,
    seat: InternalSeat,
    rawStrokes: unknown,
    movementMode: MovementMode,
    timedOut: boolean,
  ): Promise<void> {
    const match = room.match;
    if (!match) return;
    match.resolvingCast = true;

    try {
      const check = validateAndSanitizeStrokes(rawStrokes, {
        allowEmpty: true,
        checkKinematics: !timedOut,
        allowStamps: (room.settings.stampMode ?? 'stamp') === 'stamp',
      });

      const isCounter = match.phase === 'counter-draw';
      const casterSeat = seat.seat;
      const oppSeat: 0 | 1 = casterSeat === 0 ? 1 : 0;

      if (!check.ok) {
        const errMsg = check.reason ?? 'Cast rejected by anti-cheat.';
        this.send(seat.socket, {
          type: 'match:cast-rejected',
          message: errMsg,
        });
        this.send(seat.socket, {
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

      // If non-timeout manual cast is not solid, tell the caster without ending their turn
      if (!timedOut && (!glyph.solid || !glyph.element)) {
        const msg =
          glyph.blockingErrors[0]?.userMessage ??
          'Glyph is not solid yet — fix blocking errors before casting.';
        this.send(seat.socket, {
          type: 'match:cast-rejected',
          message: msg,
        });
        this.send(seat.socket, {
          type: 'room:notice',
          notice: { level: 'warning', message: msg },
        });
        return;
      }

      // Timeout with non-solid glyph -> if salvageable, pause on deduction modal; if no valid glyph, immediately forfeit & trigger Clash-style forfeit->draw callout!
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
              `${seat.nickname}'s counter timed out with no valid Effector sigil.`,
            );
            return;
          }
          match.eventSeq += 1;
          const forfeitSeq = match.eventSeq;
          const detail = `${seat.nickname} ran out of time without a valid Effector sigil — turn forfeited.`;
          this.concludeRound(room, oppSeat, 'ROUND FORFEITED', detail);
          this.broadcastRoomState(room);
          setTimeout(() => {
            if (
              room.match &&
              room.match.phase === 'round-concluded' &&
              room.match.roundConcluded?.seq === forfeitSeq
            ) {
              this.beginNextTurn(room, oppSeat);
              this.broadcastRoomState(room);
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
          playerName: seat.nickname,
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
        this.broadcastRoomState(room);
        return;
      }

      await this.executeSolidCast(
        room,
        seat,
        glyph,
        strokes,
        movementMode,
        isCounter,
        timedOut,
        null,
      );
    } finally {
      if (room.match) {
        room.match.resolvingCast = false;
      }
    }
  }

  private async executeSolidCast(
    room: InternalRoom,
    seat: InternalSeat,
    glyph: ResolvedGlyph,
    strokes: Stroke[],
    movementMode: MovementMode,
    isCounter: boolean,
    timedOut: boolean,
    salvageNote: string | null,
  ): Promise<void> {
    const match = room.match;
    if (!match || !glyph.solid || !glyph.element) return;

    const casterSeat = seat.seat;
    const oppSeat: 0 | 1 = casterSeat === 0 ? 1 : 0;

    match.eventSeq += 1;
    const seq = match.eventSeq;
    const spellTitle = buildSpellTitle(glyph);

    // Server-authoritative cryptographic stability roll (0.0 .. 100.0)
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
          directDamageToSeat = null;
          directDamageAmount = 0;
          directElement = null;
          directStunSec = 0;
          this.concludeRound(
            room,
            casterSeat,
            'COUNTER SHATTERED · GUARD STOOD!',
            `${seat.nickname}'s counter shattered (${roll.toFixed(1)}% > ${requiredStability}%), so ${inc.spellName} stood unopposed!`,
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
                castTimeSec: room.settings.castTimeSec,
              });
              if (stun > 0) defender.stunSec += stun;
            }
          } else {
            dmg = Math.max(1, Math.round(inc.hitDamage));
            defender.hp = Math.max(0, defender.hp - dmg);
            stun = computeElementStunPenaltySec(inc.element, inc.stage1Blueprint.lifetimeTicks, {
              castTimeSec: room.settings.castTimeSec,
            });
            if (stun > 0) defender.stunSec += stun;
          }
          directDamageToSeat = blockedByWall ? null : casterSeat;
          directDamageAmount = dmg;
          directElement = blockedByWall ? null : inc.element;
          directStunSec = stun;
          this.concludeRound(
            room,
            casterSeat,
            blockedByWall ? 'COUNTER SHATTERED · WALL HELD!' : 'COUNTER SHATTERED!',
            blockedByWall
              ? `${seat.nickname}'s counter shattered (${roll.toFixed(1)}% > ${requiredStability}%), but their standing wall blocked ${inc.spellName} and shattered.`
              : clash
                ? `${seat.nickname}'s counter shattered (${roll.toFixed(1)}% > ${requiredStability}%), ${inc.spellName} breached their standing wall and dealt ${dmg} DMG!`
                : `${seat.nickname}'s counter shattered (${roll.toFixed(1)}% > ${requiredStability}%) and ${inc.spellName} dealt ${dmg} DMG!`,
          );
        }
      } else {
        this.concludeRound(
          room,
          oppSeat,
          'CARD SHATTERED!',
          `${seat.nickname}'s ${spellTitle} shattered on cast (rolled ${roll.toFixed(1)}% > ${requiredStability}% stability).`,
        );
      }

      this.broadcastCastReveal(room, {
        seq,
        casterSeat,
        casterName: seat.nickname,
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
        snapshot: this.buildSnapshot(room, casterSeat),
      });
      return;
    }

    // Cast succeeded — assemble authoritative Phenomenon & Contender
    const basis = createSideViewBasis(casterSeat === 0 ? 1 : -1);
    const casterOrigin = { x: casterSeat === 0 ? 180 : 720, y: 240, z: 0 };
    const targetOrigin = { x: casterSeat === 0 ? 720 : 180, y: 240, z: 0 };
    const assembly = assemblePhenomenon(glyph, casterOrigin, targetOrigin, basis);
    if (!assembly) return;

    const contender = buildClashContender(casterSeat, seat.nickname, glyph, assembly);
    const casterFighter = match.fighters[casterSeat];
    const oppFighter = match.fighters[oppSeat];
    const nowMs = Date.now();

    const makePreviewData = (
      c: ClashContender,
      counterFlag: boolean,
    ): Omit<OnlineActivePreviewState, 'lockRemainingMs' | 'lockTotalMs' | 'unlocked'> => ({
      seq,
      casterSeat,
      casterName: seat.nickname,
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
      const res = this.applyClashOutcome(room, incoming, contender, clash);
      // After a counter exchange, the defender (casterSeat) gets the Proceed button for their turn
      this.concludeRound(room, casterSeat, clash.headline, clash.detailLine);

      const revealBase: CastRevealEvent = {
        seq,
        casterSeat,
        casterName: seat.nickname,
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
        snapshot: this.buildSnapshot(room, casterSeat),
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

      this.broadcastCastReveal(room, revealBase);
      return;
    }

    // ── BRANCH B: Primary Turn Cast — Stationary Wall ──
    if (contender.mode === 'STATIONARY') {
      const wallPolicy = evaluateWallStreakPolicy({
        movementMode: 'STATIONARY',
        currentWallStreak: casterFighter.wallStreak,
        currentGlobalWallCasts: match.consecutiveWallCasts,
        contender,
        castTimeSec: room.settings.castTimeSec,
      });
      match.consecutiveWallCasts = wallPolicy.nextGlobalWallCasts;

      // Anti-Stall Overload Backlash: 3rd personal wall or 4th match-wide wall shatters ALL barriers & skips reaction window
      if (wallPolicy.wallOverloadTriggered) {
        match.fighters[0].standingWall = null;
        match.fighters[0].wallStreak = 0;
        match.fighters[1].standingWall = null;
        match.fighters[1].wallStreak = 0;
        casterFighter.hp = Math.max(0, casterFighter.hp - wallPolicy.overloadDamage);
        casterFighter.stunSec += wallPolicy.overloadStunSec;

        this.concludeRound(
          room,
          oppSeat,
          'WALL OVERLOAD!',
          `${seat.nickname}'s wall streak overloaded! All barriers shatter (-${wallPolicy.overloadDamage} HP · -${wallPolicy.overloadStunSec}s Stun).`,
        );

        this.broadcastCastReveal(room, {
          seq,
          casterSeat,
          casterName: seat.nickname,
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
          snapshot: this.buildSnapshot(room, casterSeat),
        });
        return;
      }

      // Normal Stationary Wall: update streak & open Defender Reaction Window BEFORE erecting standing wall!
      casterFighter.wallStreak = wallPolicy.nextWallStreak;
      const wallContender = wallPolicy.adjustedContender;

      match.pendingIncoming = {
        attackerId: casterSeat,
        contender: wallContender,
        castTimeSec: room.settings.castTimeSec,
      };
      const reactMs = room.settings.reactionWindowSec * 1000;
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
        casterName: seat.nickname,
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
        snapshot: this.buildSnapshot(room, casterSeat),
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

      this.broadcastCastReveal(room, revealBase);
      return;
    }

    // ── BRANCH C: Primary Turn Cast — Projectile ──
    casterFighter.wallStreak = 0;
    match.consecutiveWallCasts = 0;

    // Projectile ALWAYS opens the Defender Reaction Window after 3D card flip & synchronized 10s preview!
    match.pendingIncoming = {
      attackerId: casterSeat,
      contender,
      castTimeSec: room.settings.castTimeSec,
    };
    const reactMs = room.settings.reactionWindowSec * 1000;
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
      casterName: seat.nickname,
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
      snapshot: this.buildSnapshot(room, casterSeat),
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

    this.broadcastCastReveal(room, revealBase);
  }

  private resolveTakeHit(room: InternalRoom, reasonNote?: string): void {
    const match = room.match;
    if (!match || !match.pendingIncoming) return;
    const incoming = match.pendingIncoming.contender;
    const attackerSeat = match.pendingIncoming.attackerId;
    const defenderSeat: 0 | 1 = attackerSeat === 0 ? 1 : 0;
    const defender = match.fighters[defenderSeat];

    match.eventSeq += 1;
    const seq = match.eventSeq;

    // Stationary Wall unopposed ("Let Guard Stand" or reaction timer expired) -> erect standing wall!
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
        defenderSeat,
        summaryTitle,
        reasonNote ? `${reasonNote} ${baseDetail}` : baseDetail,
      );
      for (const s of room.seats) {
        if (!s?.socket) continue;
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
          snapshot: this.buildSnapshot(room, s.seat),
        };
        this.send(s.socket, { type: 'match:direct-hit', event: ev });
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
          { boosted: clash.powerSurgeApplied, castTimeSec: room.settings.castTimeSec },
        );
        if (stunSec > 0) defender.stunSec += stunSec;
      }
    } else {
      damage = Math.max(1, Math.round(incoming.hitDamage));
      defender.hp = Math.max(0, defender.hp - damage);
      stunSec = computeElementStunPenaltySec(
        incoming.element,
        incoming.stage1Blueprint.lifetimeTicks,
        { castTimeSec: room.settings.castTimeSec },
      );
      if (stunSec > 0) defender.stunSec += stunSec;
    }

    const summaryTitle = blockedByWall ? 'WALL BLOCKED ATTACK!' : `${incoming.spellName.toUpperCase()} HIT!`;
    const baseDetail = blockedByWall
      ? `${defender.name}'s standing wall nullified ${incoming.spellName} and shattered.`
      : `${defender.name} took ${damage} DMG${stunSec > 0 ? ` (-${stunSec}s Stun)` : ''}.`;
    this.concludeRound(
      room,
      defenderSeat,
      summaryTitle,
      reasonNote ? `${reasonNote} ${baseDetail}` : baseDetail,
    );

    for (const s of room.seats) {
      if (!s?.socket) continue;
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
        snapshot: this.buildSnapshot(room, s.seat),
      };
      this.send(s.socket, { type: 'match:direct-hit', event: ev });
    }
  }

  private applyClashOutcome(
    room: InternalRoom,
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
    const match = room.match!;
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
        { boosted: clash.powerSurgeApplied, castTimeSec: room.settings.castTimeSec },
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
        { boosted: clash.powerSurgeApplied, castTimeSec: room.settings.castTimeSec },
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

  private broadcastCastReveal(room: InternalRoom, baseEvent: CastRevealEvent): void {
    for (const s of room.seats) {
      if (!s?.socket) continue;
      this.send(s.socket, {
        type: 'match:cast-reveal',
        event: {
          ...baseEvent,
          snapshot: this.buildSnapshot(room, s.seat),
        },
      });
    }
  }

  private tickRooms(): void {
    const now = Date.now();

    // Clean expired WS tickets
    for (const [k, t] of this.tickets.entries()) {
      if (now > t.expiresAt) this.tickets.delete(k);
    }

    for (const [code, room] of this.rooms.entries()) {
      // Garbage collect stale/abandoned rooms
      const anyConnected = Boolean(room.seats[0]?.connected || room.seats[1]?.connected);
      if (!anyConnected && now - room.lastActivityAt > ROOM_IDLE_TTL_MS) {
        this.rooms.delete(code);
        continue;
      }

      // Check heartbeat timeouts on active sockets
      for (const s of room.seats) {
        if (s && s.connected && s.socket && now - s.lastPongAt > HEARTBEAT_TIMEOUT_MS) {
          try {
            s.socket.terminate();
          } catch {
            // Ignore
          }
          this.handleSocketDrop(room, s);
        }
      }

      // Tick 20s disconnect grace countdown
      if (room.status === 'paused-disconnect' && room.disconnectPause) {
        const prevSec = Math.ceil(room.disconnectPause.graceRemainingMs / 1000);
        room.disconnectPause.graceRemainingMs = Math.max(
          0,
          room.disconnectPause.graceRemainingMs - 100,
        );
        const nextSec = Math.ceil(room.disconnectPause.graceRemainingMs / 1000);
        const justUnlocked =
          room.disconnectPause.graceRemainingMs === 0 && !room.disconnectPause.canClaimForfeit;
        if (justUnlocked) {
          room.disconnectPause.canClaimForfeit = true;
        }
        if (nextSec !== prevSec || justUnlocked) {
          for (const s of room.seats) {
            if (!s?.socket) continue;
            this.send(s.socket, {
              type: 'room:disconnect-pause',
              pause: { ...room.disconnectPause },
              snapshot: this.buildSnapshot(room, s.seat),
            });
          }
        }
        continue;
      }

      // Tick live match turn/reaction/counter timers
      if (room.status === 'in-match' && room.match && room.match.phase !== 'victory') {
        const match = room.match;
        if (match.resolvingCast) continue;

        // 0) Synchronized Pre-Duel Match Intro (Duelist showcase + 3-2-1-DRAW countdown)
        if (match.phase === 'intro' && match.introState) {
          if (now - match.introState.startedAt >= match.introState.totalMs) {
            this.finishIntroAndBeginTurn1(room);
          }
          continue;
        }

        // 1) Synchronized Spell Card Preview lock countdown -> caster swipes to release (safety timeout fallback)
        if (match.activePreview) {
          const preview = match.activePreview;
          const remMs = Math.max(0, preview.unlockAt - now);
          const remSec = Math.ceil(remMs / 1000);
          const unlocked = remMs === 0;
          if (remSec !== preview.lastBroadcastSec || (unlocked && !preview.unlockedBroadcasted)) {
            preview.lastBroadcastSec = remSec;
            if (unlocked) preview.unlockedBroadcasted = true;
            for (const s of room.seats) {
              if (!s?.socket) continue;
              this.send(s.socket, {
                type: 'match:preview-tick',
                seq: preview.seq,
                lockRemainingMs: remMs,
                lockTotalMs: preview.lockTotalMs,
                unlocked,
              });
            }
          }
          if (now >= preview.safetyDeadline) {
            this.releaseActivePreview(room, now);
          }
          continue;
        }

        // 2) Time's Up Invalid/Non-Solid Glyph Deduction pause (generous 30s auto-forfeit fallback)
        if (match.phase === 'timeout-deduction' && match.pendingDeduction) {
          const ded = match.pendingDeduction;
          const remMs = Math.max(0, ded.autoResolveAt - now);
          const remSec = Math.ceil(remMs / 1000);
          if (remSec !== ded.lastBroadcastSec) {
            ded.lastBroadcastSec = remSec;
            for (const s of room.seats) {
              if (!s?.socket) continue;
              this.send(s.socket, {
                type: 'match:deduction-tick',
                seq: ded.seq,
                autoResolveRemainingMs: remMs,
                autoResolveTotalMs: ded.autoResolveTotalMs,
              });
            }
          }
          if (remMs === 0) {
            const seatObj = room.seats[ded.seat];
            if (seatObj) {
              void this.resolveDeductionChoice(room, seatObj, 'pass');
            }
          }
          continue;
        }

        // 3) Post-Round Concluded pause — waits for the next player's Proceed button press!
        if (match.phase === 'round-concluded') {
          continue;
        }

        if (match.phaseReadyGate) {
          if (now < match.phaseReadyGate.safetyDeadline) continue;
          // Anti-stall fallback elapsed — release gate and start timer
          match.phaseReadyGate = null;
        }
        if (now < match.playbackHoldUntil) continue;

        const prevSec = Math.ceil(match.timerRemainingMs / 1000);
        match.timerRemainingMs = Math.max(0, match.timerRemainingMs - 100);
        const nextSec = Math.ceil(match.timerRemainingMs / 1000);

        if (nextSec !== prevSec && match.timerRemainingMs > 0) {
          for (const s of room.seats) {
            if (!s?.socket) continue;
            this.send(s.socket, {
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
            this.resolveTakeHit(room);
          } else if (
            (match.phase === 'draw' || match.phase === 'counter-draw') &&
            match.drawingSeat !== null
          ) {
            const drawer = room.seats[match.drawingSeat];
            if (drawer) {
              void this.resolveSubmittedCast(
                room,
                drawer,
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
