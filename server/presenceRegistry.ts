import type {
  ActivePlayerEntry,
  ActivePlayerMode,
  ActivePlayerPresencePayload,
  ActivePlayersSnapshot,
  OnlineRoomPlayerInfo,
} from '../src/engine/multiplayerTypes.ts';

const PRESENCE_TTL_MS = 45_000;
const MAX_PRESENCE_ENTRIES = 1000;

interface StoredPresenceEntry {
  sessionId: string;
  mode: ActivePlayerMode;
  nickname: string;
  uid: string | null;
  email: string | null;
  detail: string;
  roomCode: string | null;
  startedAt: number;
  lastSeenAt: number;
}

const VALID_MODES = new Set<ActivePlayerMode>(['local', 'tutorial', 'online', 'home', 'admin']);

function sanitizeShortText(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

function sanitizeSessionId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^[a-zA-Z0-9_-]{8,96}$/.test(trimmed)) return null;
  return trimmed;
}

function sanitizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return clean.length === 6 ? clean : null;
}

function formatOnlineRoomDetail(info: OnlineRoomPlayerInfo): string {
  const stageLabel =
    info.stage === 'in-match'
      ? `In Duel${info.turnNumber ? ` · Turn ${info.turnNumber}` : ''}`
      : info.stage === 'paused-disconnect'
        ? 'Duel Paused (Reconnect)'
        : info.stage === 'starting'
          ? 'Starting Match'
          : info.stage === 'ready'
            ? 'Ready in Lobby'
            : 'Waiting in Lobby';
  const opp = info.opponentNickname ? ` vs ${info.opponentNickname}` : '';
  return `Room ${info.roomCode} · ${stageLabel}${opp}`;
}

export class ActivePresenceRegistry {
  private readonly entries = new Map<string, StoredPresenceEntry>();

  public prune(now = Date.now()): void {
    for (const [id, entry] of this.entries.entries()) {
      if (now - entry.lastSeenAt > PRESENCE_TTL_MS) {
        this.entries.delete(id);
      }
    }
  }

  public record(raw: Partial<ActivePlayerPresencePayload>): { ok: boolean } {
    const now = Date.now();
    this.prune(now);

    const sessionId = sanitizeSessionId(raw.sessionId);
    if (!sessionId) {
      return { ok: false };
    }

    if (raw.leaving === true) {
      this.entries.delete(sessionId);
      return { ok: true };
    }

    const mode: ActivePlayerMode =
      typeof raw.mode === 'string' && VALID_MODES.has(raw.mode as ActivePlayerMode)
        ? (raw.mode as ActivePlayerMode)
        : 'home';

    const existing = this.entries.get(sessionId);
    if (!existing && this.entries.size >= MAX_PRESENCE_ENTRIES) {
      // Evict oldest entry to keep memory bounded
      let oldestId: string | null = null;
      let oldestTime = Infinity;
      for (const [id, item] of this.entries.entries()) {
        if (item.lastSeenAt < oldestTime) {
          oldestTime = item.lastSeenAt;
          oldestId = id;
        }
      }
      if (oldestId) this.entries.delete(oldestId);
    }

    const nickname = sanitizeShortText(raw.nickname, 24, 'Scribe');
    const uid = sanitizeShortText(raw.uid, 128) || null;
    const email = sanitizeShortText(raw.email, 160) || null;
    const detail = sanitizeShortText(raw.detail, 140, mode === 'home' ? 'Title Screen' : '');
    const roomCode = mode === 'online' ? sanitizeRoomCode(raw.roomCode) : null;

    const modeChanged = existing ? existing.mode !== mode : false;
    this.entries.set(sessionId, {
      sessionId,
      mode,
      nickname,
      uid,
      email,
      detail,
      roomCode,
      startedAt: existing && !modeChanged ? existing.startedAt : now,
      lastSeenAt: now,
    });

    return { ok: true };
  }

  public buildSnapshot(params: {
    roomPlayers: OnlineRoomPlayerInfo[];
    roomsCount: number;
    activeOnlineMatchesCount: number;
  }): ActivePlayersSnapshot {
    const now = Date.now();
    this.prune(now);

    const matchedRoomMemberKeys = new Set<string>();
    const players: ActivePlayerEntry[] = [];

    const findMatchingRoomPlayer = (entry: StoredPresenceEntry): OnlineRoomPlayerInfo | null => {
      if (entry.mode !== 'online' || !entry.roomCode) return null;
      // Prefer exact uid match within same room
      if (entry.uid) {
        for (const rp of params.roomPlayers) {
          const key = `${rp.roomCode}:${rp.memberId}`;
          if (matchedRoomMemberKeys.has(key)) continue;
          if (rp.roomCode === entry.roomCode && rp.uid && rp.uid === entry.uid) {
            matchedRoomMemberKeys.add(key);
            return rp;
          }
        }
      }
      // Fallback: match nickname in same room
      const entryNickLower = entry.nickname.toLowerCase();
      for (const rp of params.roomPlayers) {
        const key = `${rp.roomCode}:${rp.memberId}`;
        if (matchedRoomMemberKeys.has(key)) continue;
        if (rp.roomCode === entry.roomCode && rp.nickname.toLowerCase() === entryNickLower) {
          matchedRoomMemberKeys.add(key);
          return rp;
        }
      }
      return null;
    };

    for (const entry of this.entries.values()) {
      const roomMatch = findMatchingRoomPlayer(entry);
      if (roomMatch) {
        players.push({
          id: `session:${entry.sessionId}`,
          sessionId: entry.sessionId,
          mode: 'online',
          nickname: roomMatch.nickname || entry.nickname,
          uid: roomMatch.uid ?? entry.uid,
          email: entry.email,
          detail: formatOnlineRoomDetail(roomMatch),
          roomCode: roomMatch.roomCode,
          roomStage: roomMatch.stage,
          opponentNickname: roomMatch.opponentNickname,
          isHost: roomMatch.isHost,
          connected: roomMatch.connected,
          startedAt: entry.startedAt,
          lastSeenAt: Math.max(entry.lastSeenAt, roomMatch.lastActionAt),
          source: 'merged',
        });
      } else {
        players.push({
          id: `session:${entry.sessionId}`,
          sessionId: entry.sessionId,
          mode: entry.mode,
          nickname: entry.nickname,
          uid: entry.uid,
          email: entry.email,
          detail: entry.detail,
          roomCode: entry.roomCode,
          roomStage: null,
          opponentNickname: null,
          isHost: null,
          connected: true,
          startedAt: entry.startedAt,
          lastSeenAt: entry.lastSeenAt,
          source: 'presence',
        });
      }
    }

    // Add any online room members not currently matched by a client presence heartbeat
    for (const rp of params.roomPlayers) {
      const key = `${rp.roomCode}:${rp.memberId}`;
      if (matchedRoomMemberKeys.has(key)) continue;
      players.push({
        id: `room:${rp.roomCode}:${rp.memberId}`,
        sessionId: null,
        mode: 'online',
        nickname: rp.nickname,
        uid: rp.uid,
        email: null,
        detail: formatOnlineRoomDetail(rp),
        roomCode: rp.roomCode,
        roomStage: rp.stage,
        opponentNickname: rp.opponentNickname,
        isHost: rp.isHost,
        connected: rp.connected,
        startedAt: rp.createdAt,
        lastSeenAt: rp.lastActionAt,
        source: 'room',
      });
    }

    const modeRank: Record<ActivePlayerMode, number> = {
      online: 0,
      local: 1,
      tutorial: 2,
      home: 3,
      admin: 4,
    };

    players.sort((a, b) => {
      const rankDiff = modeRank[a.mode] - modeRank[b.mode];
      if (rankDiff !== 0) return rankDiff;
      return b.lastSeenAt - a.lastSeenAt;
    });

    let local = 0;
    let tutorial = 0;
    let online = 0;
    let menu = 0;
    for (const p of players) {
      if (p.mode === 'local') local += 1;
      else if (p.mode === 'tutorial') tutorial += 1;
      else if (p.mode === 'online') online += 1;
      else menu += 1;
    }

    return {
      generatedAt: now,
      counts: {
        total: players.length,
        playing: local + tutorial + online,
        local,
        tutorial,
        online,
        menu,
      },
      roomsCount: params.roomsCount,
      activeOnlineMatchesCount: params.activeOnlineMatchesCount,
      players,
    };
  }

  public clear(): void {
    this.entries.clear();
  }
}

export const presenceRegistry = new ActivePresenceRegistry();
