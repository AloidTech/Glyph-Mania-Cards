import type {
  ClientWsMessage,
  LobbySettings,
  PublicRoomListing,
  RoomSnapshot,
  ServerWsMessage,
} from '../engine/multiplayerTypes';

export interface SessionJoinResponse {
  snapshot: RoomSnapshot;
  wsTicket: string;
}

const COMMON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'GlyphMania',
};

export async function fetchPublicRooms(): Promise<PublicRoomListing[]> {
  const res = await fetch('/api/multiplayer/rooms', { credentials: 'include' });
  if (!res.ok) throw new Error('Could not load public matches.');
  const data = (await res.json()) as { rooms?: PublicRoomListing[] };
  return Array.isArray(data.rooms) ? data.rooms : [];
}

export async function createOnlineRoom(params: {
  nickname: string;
  uid: string | null;
  settings?: Partial<LobbySettings>;
}): Promise<SessionJoinResponse> {
  const res = await fetch('/api/multiplayer/create', {
    method: 'POST',
    credentials: 'include',
    headers: COMMON_HEADERS,
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as SessionJoinResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Could not create match.');
  }
  return data;
}

export async function joinOnlineRoom(params: {
  code: string;
  nickname: string;
  uid: string | null;
}): Promise<SessionJoinResponse> {
  const res = await fetch('/api/multiplayer/join', {
    method: 'POST',
    credentials: 'include',
    headers: COMMON_HEADERS,
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as SessionJoinResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Could not join room.');
  }
  return data;
}

export async function resumeOnlineSession(): Promise<SessionJoinResponse | null> {
  const res = await fetch('/api/multiplayer/resume', {
    method: 'POST',
    credentials: 'include',
    headers: COMMON_HEADERS,
  });
  if (!res.ok) return null;
  return (await res.json()) as SessionJoinResponse;
}

export async function leaveOnlineSessionHttp(): Promise<void> {
  try {
    await fetch('/api/multiplayer/leave', {
      method: 'POST',
      credentials: 'include',
      headers: COMMON_HEADERS,
    });
  } catch {
    // Ignore network errors when leaving
  }
}

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export class MultiplayerSocketClient {
  private ws: WebSocket | null = null;
  private heartbeatTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private intentionalClose = false;
  private onMessageCb: ((msg: ServerWsMessage) => void) | null = null;
  private onStatusCb: ((status: ConnectionState) => void) | null = null;
  private onReconnectFailedCb: (() => void) | null = null;

  public connect(
    wsTicket: string,
    handlers: {
      onMessage: (msg: ServerWsMessage) => void;
      onStatus: (status: ConnectionState) => void;
      onReconnectFailed?: () => void;
    },
  ): void {
    this.disconnect(true);
    this.intentionalClose = false;
    this.reconnectAttempt = 0;
    this.onMessageCb = handlers.onMessage;
    this.onStatusCb = handlers.onStatus;
    this.onReconnectFailedCb = handlers.onReconnectFailed ?? null;
    this.openSocket(wsTicket, 'connecting');
  }

  private openSocket(wsTicket: string, initialStatus: ConnectionState): void {
    this.onStatusCb?.(initialStatus);
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws/multiplayer?ticket=${encodeURIComponent(wsTicket)}`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.reconnectAttempt = 0;
      this.onStatusCb?.('connected');
      this.startHeartbeat();
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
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
      this.send({ type: 'ping', clientTime: Date.now() });
    }, 4500);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.intentionalClose) return;
    this.onStatusCb?.('reconnecting');
    const delay = Math.min(8000, 600 * Math.pow(1.6, this.reconnectAttempt));
    this.reconnectAttempt += 1;

    this.reconnectTimer = window.setTimeout(async () => {
      if (this.intentionalClose) return;
      try {
        const resumed = await resumeOnlineSession();
        if (!resumed) {
          this.onStatusCb?.('disconnected');
          this.onReconnectFailedCb?.();
          return;
        }
        this.openSocket(resumed.wsTicket, 'reconnecting');
      } catch {
        if (this.reconnectAttempt < 12) {
          this.scheduleReconnect();
        } else {
          this.onStatusCb?.('disconnected');
          this.onReconnectFailedCb?.();
        }
      }
    }, delay);
  }

  public send(msg: ClientWsMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(msg));
    } catch {
      // Ignore transient send error
    }
  }

  public disconnect(silent = false): void {
    this.intentionalClose = true;
    this.stopHeartbeat();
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
