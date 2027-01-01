import type {
  ActivePlayerPresencePayload,
  ActivePlayersSnapshot,
  ClientWsMessage,
  LobbySettings,
  PublicRoomListing,
  RoomSnapshot,
  ServerWsMessage,
} from '../engine/multiplayerTypes';

export interface SessionJoinResponse {
  snapshot: RoomSnapshot;
  wsTicket: string;
  sessionToken?: string;
}

const SESSION_TOKEN_STORAGE_KEY = 'glyph_mania_mp_session';
const LAST_ROOM_CODE_STORAGE_KEY = 'glyph_mania_mp_last_room';

const COMMON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'GlyphMania',
};

let memorySessionToken: string | null = null;
let memoryLastRoomCode: string | null = null;

function readStorage(key: string): string | null {
  try {
    const localVal = window.localStorage.getItem(key);
    if (localVal && localVal.trim().length > 0) return localVal.trim();
  } catch {
    // Fallback to sessionStorage
  }
  try {
    const sessionVal = window.sessionStorage.getItem(key);
    if (sessionVal && sessionVal.trim().length > 0) return sessionVal.trim();
  } catch {
    // Ignore storage errors
  }
  return null;
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
    return;
  } catch {
    // Fallback to sessionStorage
  }
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore storage errors
  }
}

function removeStorage(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

function loadStoredSessionToken(): string | null {
  return memorySessionToken || readStorage(SESSION_TOKEN_STORAGE_KEY);
}

function saveStoredSessionToken(token: string): void {
  memorySessionToken = token;
  writeStorage(SESSION_TOKEN_STORAGE_KEY, token);
}

function saveLastRoomCode(code: string): void {
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (clean.length === 6) {
    memoryLastRoomCode = clean;
    writeStorage(LAST_ROOM_CODE_STORAGE_KEY, clean);
  }
}

export function getSavedReconnectRoomCode(): string | null {
  if (!loadStoredSessionToken()) return null;
  const code = memoryLastRoomCode || readStorage(LAST_ROOM_CODE_STORAGE_KEY);
  if (!code) return null;
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return clean.length === 6 ? clean : null;
}

export function clearSavedSession(): void {
  memorySessionToken = null;
  memoryLastRoomCode = null;
  removeStorage(SESSION_TOKEN_STORAGE_KEY);
  removeStorage(LAST_ROOM_CODE_STORAGE_KEY);
}

function getApiBaseUrl(): string {
  const raw = import.meta.env.VITE_API_BASE_URL as string | undefined;
  return raw ? raw.trim().replace(/\/+$/, '') : '';
}

function getWsUrl(wsTicket: string): string {
  const explicitWs = import.meta.env.VITE_WS_BASE_URL as string | undefined;
  let base = explicitWs ? explicitWs.trim().replace(/\/+$/, '') : '';
  if (!base) {
    const apiBase = getApiBaseUrl();
    if (apiBase) {
      base = apiBase.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
    } else {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      base = `${proto}//${window.location.host}`;
    }
  }
  return `${base}/ws/multiplayer?ticket=${encodeURIComponent(wsTicket)}`;
}

function buildHeaders(includeSession = true): Record<string, string> {
  const headers: Record<string, string> = { ...COMMON_HEADERS };
  if (includeSession) {
    const token = loadStoredSessionToken();
    if (token) {
      headers['X-Session-Token'] = token;
    }
  }
  return headers;
}

export async function fetchPublicRooms(): Promise<PublicRoomListing[]> {
  const res = await fetch(`${getApiBaseUrl()}/api/multiplayer/rooms`, { credentials: 'include' });
  if (!res.ok) throw new Error('Could not load public matches.');
  const data = (await res.json()) as { rooms?: PublicRoomListing[] };
  return Array.isArray(data.rooms) ? data.rooms : [];
}

export async function createOnlineRoom(params: {
  nickname: string;
  uid: string | null;
  settings?: Partial<LobbySettings>;
}): Promise<SessionJoinResponse> {
  const res = await fetch(`${getApiBaseUrl()}/api/multiplayer/create`, {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders(false),
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as SessionJoinResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Could not create match.');
  }
  if (data.sessionToken) {
    saveStoredSessionToken(data.sessionToken);
  }
  if (data.snapshot?.code) {
    saveLastRoomCode(data.snapshot.code);
  }
  return data;
}

export async function joinOnlineRoom(params: {
  code: string;
  nickname: string;
  uid: string | null;
}): Promise<SessionJoinResponse> {
  const res = await fetch(`${getApiBaseUrl()}/api/multiplayer/join`, {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders(true),
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as SessionJoinResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Could not join room.');
  }
  if (data.sessionToken) {
    saveStoredSessionToken(data.sessionToken);
  }
  if (data.snapshot?.code) {
    saveLastRoomCode(data.snapshot.code);
  }
  return data;
}

export async function resumeOnlineSession(): Promise<SessionJoinResponse | null> {
  const res = await fetch(`${getApiBaseUrl()}/api/multiplayer/resume`, {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders(true),
  });
  if (res.status === 404) {
    clearSavedSession();
    return null;
  }
  if (!res.ok) {
    throw new Error('Could not reach multiplayer server.');
  }
  const data = (await res.json()) as SessionJoinResponse;
  if (data.snapshot?.code) {
    saveLastRoomCode(data.snapshot.code);
  }
  return data;
}

export async function leaveOnlineSessionHttp(): Promise<void> {
  try {
    await fetch(`${getApiBaseUrl()}/api/multiplayer/leave`, {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders(true),
    });
  } catch {
    // Ignore network errors when leaving
  } finally {
    clearSavedSession();
  }
}

export async function updateOnlineRoomSettingsHttp(
  settings: Partial<LobbySettings>,
): Promise<RoomSnapshot> {
  const res = await fetch(`${getApiBaseUrl()}/api/multiplayer/settings`, {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders(true),
    body: JSON.stringify({ settings }),
  });
  const rawText = await res.text();
  let data: { snapshot?: RoomSnapshot; error?: string } = {};
  try {
    data = JSON.parse(rawText) as { snapshot?: RoomSnapshot; error?: string };
  } catch {
    // Non-JSON error response (e.g., proxy 404/502 HTML)
  }
  if (!res.ok || !data.snapshot) {
    throw new Error(data.error || `Could not update room rules (HTTP ${res.status}).`);
  }
  return data.snapshot;
}

const PRESENCE_SESSION_STORAGE_KEY = 'glyph_mania_presence_session_id';
let memoryPresenceSessionId: string | null = null;

export function getPresenceSessionId(): string {
  if (memoryPresenceSessionId) return memoryPresenceSessionId;
  try {
    const existing = window.sessionStorage.getItem(PRESENCE_SESSION_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,96}$/.test(existing.trim())) {
      memoryPresenceSessionId = existing.trim();
      return memoryPresenceSessionId;
    }
  } catch {
    // Ignore storage restriction
  }
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  const generated = `gm_${randomPart}`;
  memoryPresenceSessionId = generated;
  try {
    window.sessionStorage.setItem(PRESENCE_SESSION_STORAGE_KEY, generated);
  } catch {
    // Ignore storage restriction
  }
  return generated;
}

export async function reportPlayerPresence(
  payload: ActivePlayerPresencePayload,
  options?: { keepalive?: boolean },
): Promise<void> {
  try {
    await fetch(`${getApiBaseUrl()}/api/multiplayer/presence`, {
      method: 'POST',
      credentials: 'include',
      keepalive: Boolean(options?.keepalive),
      headers: { ...COMMON_HEADERS },
      body: JSON.stringify(payload),
    });
  } catch {
    // Best-effort heartbeat; avoid surfacing transient network errors to players
  }
}

export async function fetchAdminActivePlayers(idToken: string): Promise<ActivePlayersSnapshot> {
  const res = await fetch(`${getApiBaseUrl()}/api/multiplayer/active-players`, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const rawText = await res.text();
  let data: (ActivePlayersSnapshot & { error?: string }) | null = null;
  try {
    data = JSON.parse(rawText) as ActivePlayersSnapshot & { error?: string };
  } catch {
    // Non-JSON response
  }
  if (!res.ok || !data || !Array.isArray(data.players)) {
    throw new Error(data?.error || `Could not load active players (HTTP ${res.status}).`);
  }
  return data;
}

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
export type ReconnectFailureReason = 'expired' | 'network';

export class MultiplayerSocketClient {
  private ws: WebSocket | null = null;
  private heartbeatTimer: number | null = null;
  private pongWatchdogTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private lastServerMessageAt = 0;
  private intentionalClose = false;
  private activeTicket: string | null = null;
  private onMessageCb: ((msg: ServerWsMessage) => void) | null = null;
  private onStatusCb: ((status: ConnectionState) => void) | null = null;
  private onReconnectFailedCb: ((reason: ReconnectFailureReason) => void) | null = null;
  private listenersAttached = false;

  private readonly handleVisibilityOrOnline = () => {
    if (this.intentionalClose) return;
    if (document.hidden) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.verifyAliveOrReconnect();
      return;
    }
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) return;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempt = 0;
    void this.attemptResume();
  };

  private attachReconnectListeners(): void {
    if (this.listenersAttached) return;
    this.listenersAttached = true;
    window.addEventListener('online', this.handleVisibilityOrOnline);
    document.addEventListener('visibilitychange', this.handleVisibilityOrOnline);
  }

  private detachReconnectListeners(): void {
    if (!this.listenersAttached) return;
    this.listenersAttached = false;
    window.removeEventListener('online', this.handleVisibilityOrOnline);
    document.removeEventListener('visibilitychange', this.handleVisibilityOrOnline);
  }

  public connect(
    wsTicket: string,
    handlers: {
      onMessage: (msg: ServerWsMessage) => void;
      onStatus: (status: ConnectionState) => void;
      onReconnectFailed?: (reason: ReconnectFailureReason) => void;
    },
  ): void {
    this.disconnect(true);
    this.intentionalClose = false;
    this.reconnectAttempt = 0;
    this.activeTicket = wsTicket;
    this.onMessageCb = handlers.onMessage;
    this.onStatusCb = handlers.onStatus;
    this.onReconnectFailedCb = handlers.onReconnectFailed ?? null;
    this.openSocket(wsTicket, 'connecting');
  }

  private forceDropDeadSocket(): void {
    this.stopHeartbeat();
    this.clearPongWatchdog();
    const dead = this.ws;
    this.ws = null;
    if (dead) {
      try {
        dead.close();
      } catch {
        // Ignore close error on stale socket
      }
    }
    if (!this.intentionalClose) {
      this.scheduleReconnect();
    }
  }

  private clearPongWatchdog(): void {
    if (this.pongWatchdogTimer !== null) {
      window.clearTimeout(this.pongWatchdogTimer);
      this.pongWatchdogTimer = null;
    }
  }

  /** Proactively verify an apparently OPEN socket responds to ping, else force-reconnect immediately. */
  public verifyAliveOrReconnect(): void {
    if (this.intentionalClose) return;
    if (!this.ws) {
      if (this.reconnectTimer === null) {
        this.scheduleReconnect();
      }
      return;
    }
    if (this.ws.readyState !== WebSocket.OPEN) return;

    const sentAt = Date.now();
    try {
      this.ws.send(JSON.stringify({ type: 'ping', clientTime: sentAt } satisfies ClientWsMessage));
    } catch {
      this.forceDropDeadSocket();
      return;
    }

    this.clearPongWatchdog();
    this.pongWatchdogTimer = window.setTimeout(() => {
      this.pongWatchdogTimer = null;
      if (this.intentionalClose) return;
      if (this.lastServerMessageAt < sentAt) {
        this.forceDropDeadSocket();
      }
    }, 2800);
  }

  private openSocket(wsTicket: string, initialStatus: ConnectionState): void {
    this.activeTicket = wsTicket;
    this.onStatusCb?.(initialStatus);
    const url = getWsUrl(wsTicket);
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.reconnectAttempt = 0;
      this.lastServerMessageAt = Date.now();
      this.clearPongWatchdog();
      this.attachReconnectListeners();
      this.onStatusCb?.('connected');
      this.flushPendingMessages();
      this.startHeartbeat();
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      this.lastServerMessageAt = Date.now();
      this.clearPongWatchdog();
      try {
        const msg = JSON.parse(String(ev.data)) as ServerWsMessage;
        this.onMessageCb?.(msg);
      } catch {
        // Ignore malformed packets
      }
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.stopHeartbeat();
      this.clearPongWatchdog();
      this.ws = null;
      if (this.intentionalClose) {
        this.onStatusCb?.('disconnected');
        return;
      }
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      // onclose handles reconnect cleanly
    };
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      if (Date.now() - this.lastServerMessageAt > 12_500) {
        this.forceDropDeadSocket();
        return;
      }
      this.send({ type: 'ping', clientTime: Date.now() });
    }, 4000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private async attemptResume(): Promise<void> {
    if (this.intentionalClose) return;
    try {
      const resumed = await resumeOnlineSession();
      if (!resumed) {
        this.detachReconnectListeners();
        this.onStatusCb?.('disconnected');
        this.onReconnectFailedCb?.('expired');
        return;
      }
      this.openSocket(resumed.wsTicket, 'reconnecting');
    } catch {
      if (this.reconnectAttempt < 16) {
        this.scheduleReconnect();
      } else {
        this.detachReconnectListeners();
        this.onStatusCb?.('disconnected');
        this.onReconnectFailedCb?.('network');
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.intentionalClose) return;
    if (this.reconnectTimer !== null) return;
    this.attachReconnectListeners();
    this.onStatusCb?.('reconnecting');
    const delay =
      this.reconnectAttempt === 0
        ? 300
        : Math.min(5000, 500 * Math.pow(1.5, this.reconnectAttempt));
    this.reconnectAttempt += 1;

    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      void this.attemptResume();
    }, delay);
  }

  private pendingMessages: ClientWsMessage[] = [];

  private queuePendingMessage(msg: ClientWsMessage): void {
    if (msg.type === 'ping') return;
    if (msg.type === 'lobby:update-settings') {
      const existingIdx = this.pendingMessages.findIndex(
        (m) => m.type === 'lobby:update-settings',
      );
      if (existingIdx !== -1) {
        const existing = this.pendingMessages[existingIdx];
        if (existing.type === 'lobby:update-settings') {
          this.pendingMessages[existingIdx] = {
            type: 'lobby:update-settings',
            settings: { ...existing.settings, ...msg.settings },
          };
          return;
        }
      }
    }
    if (this.pendingMessages.length < 24) {
      this.pendingMessages.push(msg);
    }
  }

  private flushPendingMessages(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (this.pendingMessages.length === 0) return;
    const queued = this.pendingMessages.splice(0);
    for (const m of queued) {
      try {
        this.ws.send(JSON.stringify(m));
      } catch {
        // Ignore transient send error
      }
    }
  }

  public send(msg: ClientWsMessage): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(msg));
        return true;
      } catch {
        if (msg.type !== 'ping') {
          this.queuePendingMessage(msg);
          this.forceDropDeadSocket();
        }
        return false;
      }
    }
    if (
      !this.intentionalClose &&
      msg.type !== 'ping' &&
      (!this.ws || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      this.queuePendingMessage(msg);
    }
    return false;
  }

  public disconnect(silent = false): void {
    this.intentionalClose = true;
    this.activeTicket = null;
    this.pendingMessages = [];
    this.detachReconnectListeners();
    this.stopHeartbeat();
    this.clearPongWatchdog();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close(1000, 'Client disconnect');
      } catch {
        // Ignore
      }
    }
    if (!silent) {
      this.onStatusCb?.('disconnected');
    }
  }
}
