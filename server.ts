import fsSync from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocketServer } from 'ws';
import {
  roomManager,
  verifySessionToken,
  type SignedSessionPayload,
} from './server/roomManager.ts';
import { verifyAdminAuthorizationHeader } from './server/firebaseAuthVerify.ts';
import { presenceRegistry } from './server/presenceRegistry.ts';
import { serverGlyphRecognizer } from './server/serverRecognizer.ts';

function resolvePort(): number {
  const portFlagIdx = process.argv.indexOf('--port');
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const parsed = Number(process.argv[portFlagIdx + 1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const envPort = Number(process.env.PORT);
  if (Number.isFinite(envPort) && envPort > 0) return envPort;
  return 3000;
}

const PORT = resolvePort();
const SESSION_COOKIE_NAME = 'gm_mp_session';
const SESSION_TOKEN_HEADER = 'x-session-token';

interface OriginRule {
  protocol: string;
  exactHost?: string;
  wildcardSuffix?: string;
}

function parseAllowedOrigins(raw: string | undefined): OriginRule[] {
  if (!raw) return [];
  const rules: OriginRule[] = [];
  for (const entry of raw.split(',')) {
    const trimmed = entry.trim().replace(/\/+$/, '');
    if (!trimmed) continue;
    const wildcardMatch = trimmed.match(/^(https?:)\/\/\*\.([a-z0-9.-]+(?::\d+)?)$/i);
    if (wildcardMatch) {
      rules.push({
        protocol: wildcardMatch[1].toLowerCase(),
        wildcardSuffix: `.${wildcardMatch[2].toLowerCase()}`,
      });
      continue;
    }
    try {
      const parsed = new URL(trimmed);
      rules.push({
        protocol: parsed.protocol.toLowerCase(),
        exactHost: parsed.host.toLowerCase(),
      });
    } catch {
      console.warn(`[GlyphMania] Ignoring invalid ALLOWED_ORIGINS entry: ${trimmed}`);
    }
  }
  return rules;
}

const ALLOWED_ORIGIN_RULES = parseAllowedOrigins(process.env.ALLOWED_ORIGINS);

// Built-in allowlist for this project's Vercel frontend deployments when hosting on
// AI Studio Cloud Run (which does not inject custom user env vars like ALLOWED_ORIGINS).
const DEFAULT_VERCEL_HOST_RE = /^glyph-mania-cards(?:-[a-z0-9-]+)?\.vercel\.app$/;

function isOriginAllowed(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  const protocol = parsed.protocol.toLowerCase();
  const originHost = parsed.host.toLowerCase();
  if (host && originHost === host.toLowerCase()) {
    return true;
  }
  if (protocol === 'https:' && DEFAULT_VERCEL_HOST_RE.test(originHost)) {
    return true;
  }
  for (const rule of ALLOWED_ORIGIN_RULES) {
    if (rule.protocol !== protocol) continue;
    if (rule.exactHost && originHost === rule.exactHost) return true;
    if (
      rule.wildcardSuffix &&
      originHost.endsWith(rule.wildcardSuffix) &&
      originHost.length > rule.wildcardSuffix.length
    ) {
      return true;
    }
  }
  if (
    process.env.NODE_ENV !== 'production' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
  ) {
    return true;
  }
  return false;
}

function getRequestHost(req: http.IncomingMessage): string | undefined {
  const fwd = req.headers['x-forwarded-host'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.headers.host;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function getSessionFromReq(req: Request): SignedSessionPayload | null {
  const headerToken = req.headers[SESSION_TOKEN_HEADER];
  if (typeof headerToken === 'string' && headerToken.trim().length > 0) {
    const verified = verifySessionToken(headerToken.trim());
    if (verified) return verified;
  }
  const cookies = parseCookies(req.headers.cookie);
  return verifySessionToken(cookies[SESSION_COOKIE_NAME]);
}

function isSecureRequest(req: Request): boolean {
  const fwdProto = req.headers['x-forwarded-proto'];
  if (typeof fwdProto === 'string') {
    return fwdProto.split(',')[0].trim() === 'https';
  }
  return req.secure;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const attrs = isSecureRequest(req)
    ? 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=21600'
    : 'Path=/; HttpOnly; SameSite=Lax; Max-Age=21600';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; ${attrs}`);
}

function clearSessionCookie(req: Request, res: Response): void {
  const attrs = isSecureRequest(req)
    ? 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0'
    : 'Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=; ${attrs}`);
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || '127.0.0.1';
}

/**
 * CSRF & Origin defense for cookie/token-authenticated POST endpoints:
 * verifies Origin matches Host or ALLOWED_ORIGINS when present, and requires X-Requested-With header.
 */
function requireAllowedOriginMutation(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  const host = getRequestHost(req);
  if (origin && !isOriginAllowed(origin, host)) {
    res.status(403).json({ error: 'Cross-origin mutation rejected.' });
    return;
  }
  if (req.headers['x-requested-with'] !== 'GlyphMania') {
    res.status(403).json({ error: 'Missing required request header.' });
    return;
  }
  next();
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  // ── CORS for split frontend/backend hosting (e.g. Vercel + Oracle Cloud) ──
  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    const host = getRequestHost(req);
    res.append('Vary', 'Origin');

    const allowed = isOriginAllowed(origin, host);
    if (origin && allowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, X-Requested-With, X-Session-Token, Authorization',
      );
      res.setHeader('Access-Control-Max-Age', '86400');
    }

    if (req.method === 'OPTIONS') {
      if (origin && !allowed) {
        res.status(403).json({ error: 'Origin not allowed.' });
        return;
      }
      res.sendStatus(204);
      return;
    }

    next();
  });

  // ── Healthcheck & Multiplayer REST Endpoints ──
  app.get('/healthz', (_req: Request, res: Response) => {
    res.status(200).json({ ok: true, recognizerReady: serverGlyphRecognizer.isReady() });
  });

  app.get('/api/multiplayer/rooms', (_req: Request, res: Response) => {
    res.json({ rooms: roomManager.listPublicRooms() });
  });

  app.post(
    '/api/multiplayer/create',
    requireAllowedOriginMutation,
    (req: Request, res: Response) => {
      const body = (req.body ?? {}) as {
        nickname?: unknown;
        uid?: string | null;
        settings?: Record<string, unknown>;
      };
      const result = roomManager.createRoom({
        nickname: body.nickname,
        uid: body.uid ?? null,
        settings: body.settings,
        clientIp: getClientIp(req),
      });
      if (!result.ok) {
        res.status(result.statusCode).json({ error: result.error });
        return;
      }
      void serverGlyphRecognizer.init();
      setSessionCookie(req, res, result.sessionToken);
      res.json({
        snapshot: result.snapshot,
        wsTicket: result.wsTicket,
        sessionToken: result.sessionToken,
      });
    },
  );

  app.post(
    '/api/multiplayer/join',
    requireAllowedOriginMutation,
    (req: Request, res: Response) => {
      const body = (req.body ?? {}) as {
        code?: unknown;
        nickname?: unknown;
        uid?: string | null;
      };
      const existingSession = getSessionFromReq(req);
      const result = roomManager.joinRoom({
        code: body.code,
        nickname: body.nickname,
        uid: body.uid ?? null,
        existingSession,
      });
      if (!result.ok) {
        res.status(result.statusCode).json({ error: result.error });
        return;
      }
      void serverGlyphRecognizer.init();
      setSessionCookie(req, res, result.sessionToken);
      res.json({
        snapshot: result.snapshot,
        wsTicket: result.wsTicket,
        sessionToken: result.sessionToken,
      });
    },
  );

  app.post(
    '/api/multiplayer/resume',
    requireAllowedOriginMutation,
    (req: Request, res: Response) => {
      const session = getSessionFromReq(req);
      const result = roomManager.resumeSession(session);
      if (!result.ok) {
        clearSessionCookie(req, res);
        res.status(404).json({ error: result.error });
        return;
      }
      res.json({
        snapshot: result.snapshot,
        wsTicket: result.wsTicket,
      });
    },
  );

  app.post(
    '/api/multiplayer/leave',
    requireAllowedOriginMutation,
    (req: Request, res: Response) => {
      const session = getSessionFromReq(req);
      roomManager.leaveBySession(session);
      clearSessionCookie(req, res);
      res.json({ ok: true });
    },
  );

  app.post(
    '/api/multiplayer/settings',
    requireAllowedOriginMutation,
    (req: Request, res: Response) => {
      const session = getSessionFromReq(req);
      const body = (req.body ?? {}) as { settings?: Record<string, unknown> };
      const result = roomManager.updateSettingsBySession(session, body.settings);
      if (!result.ok) {
        res.status(result.statusCode).json({ error: result.error });
        return;
      }
      res.json({ snapshot: result.snapshot });
    },
  );

  app.post(
    '/api/multiplayer/presence',
    requireAllowedOriginMutation,
    (req: Request, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = presenceRegistry.record(body);
      if (!result.ok) {
        res.status(400).json({ error: 'Invalid presence payload.' });
        return;
      }
      res.status(200).json({ ok: true });
    },
  );

  app.get(
    '/api/multiplayer/active-players',
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const authResult = await verifyAdminAuthorizationHeader(req.headers.authorization);
      if (!authResult.ok) {
        res.status(authResult.statusCode).json({ error: authResult.error });
        return;
      }
      const roomInfo = roomManager.getOnlinePlayersSnapshot();
      const snapshot = presenceRegistry.buildSnapshot({
        roomPlayers: roomInfo.players,
        roomsCount: roomInfo.roomsCount,
        activeOnlineMatchesCount: roomInfo.activeMatchesCount,
      });
      res.json(snapshot);
    },
  );

  const server = http.createServer(app);

  // ── WebSocket Server on /ws/multiplayer ──
  const wss = new WebSocketServer({ noServer: true, maxPayload: 300_000 });

  server.on('upgrade', (request, socket, head) => {
    try {
      const host = getRequestHost(request);
      if (request.headers.origin && !isOriginAllowed(request.headers.origin, host)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      const url = new URL(request.url || '/', `http://${host || 'localhost'}`);
      if (url.pathname !== '/ws/multiplayer') {
        socket.destroy();
        return;
      }

      const ticketParam = url.searchParams.get('ticket');
      if (!ticketParam) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      const ticket = roomManager.consumeTicket(ticketParam);
      if (!ticket) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        const attached = roomManager.attachSocket(ticket, ws);
        if (!attached) {
          ws.close(1008, 'Room unavailable');
        }
      });
    } catch {
      socket.destroy();
    }
  });

  // ── Backend-only API mode, Vite Dev Middleware, or Production Static Dist ──
  const backendOnly = process.env.BACKEND_ONLY === 'true';
  const distDir = path.resolve(process.cwd(), 'dist');
  const hasDistBuild = fsSync.existsSync(path.join(distDir, 'index.html'));
  const useViteDev =
    !backendOnly &&
    (process.env.NODE_ENV === 'development' ||
      (process.env.NODE_ENV !== 'production' && !hasDistBuild));

  if (backendOnly) {
    app.get('/', (_req: Request, res: Response) => {
      res.status(200).json({ service: 'glyph-mania-multiplayer', ok: true });
    });
  } else if (useViteDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (hasDistBuild) {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get('/', (_req: Request, res: Response) => {
      res.status(200).json({ service: 'glyph-mania-multiplayer', ok: true });
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[GlyphMania] Server listening on http://0.0.0.0:${PORT}${backendOnly ? ' (backend-only)' : ''}`,
    );
    // In production/backend-only mode, pre-warm TF.js recognizer immediately.
    // In Vite dev mode, load lazily on first multiplayer room create/join or cast
    // so dev server startup stays fast and never blocks initial preview healthchecks.
    if (!useViteDev) {
      void serverGlyphRecognizer.init();
    }
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[GlyphMania] Received ${signal}, shutting down gracefully...`);
    roomManager.destroy();
    presenceRegistry.clear();
    const forceTimer = setTimeout(() => {
      process.exit(1);
    }, 5_000);
    forceTimer.unref();
    wss.close(() => {
      server.close(() => {
        clearTimeout(forceTimer);
        process.exit(0);
      });
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('[GlyphMania] Fatal server startup error:', err);
  process.exit(1);
});
