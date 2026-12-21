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
import { serverGlyphRecognizer } from './server/serverRecognizer.ts';

const PORT = Number(process.env.PORT || 3000);
const SESSION_COOKIE_NAME = 'gm_mp_session';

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
  const cookies = parseCookies(req.headers.cookie);
  return verifySessionToken(cookies[SESSION_COOKIE_NAME]);
}

function setSessionCookie(res: Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=21600`,
  );
}

function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`,
  );
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || '127.0.0.1';
}

/**
 * CSRF & Origin defense for cookie-authenticated POST endpoints:
 * verifies Origin matches Host / X-Forwarded-Host when present, and requires X-Requested-With header.
 */
function requireSameOriginMutation(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        res.status(403).json({ error: 'Cross-origin mutation rejected.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Invalid Origin header.' });
      return;
    }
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

  // ── Healthcheck & Multiplayer REST Endpoints ──
  app.get('/healthz', (_req: Request, res: Response) => {
    res.status(200).json({ ok: true });
  });

  app.get('/api/multiplayer/rooms', (_req: Request, res: Response) => {
    res.json({ rooms: roomManager.listPublicRooms() });
  });

  app.post('/api/multiplayer/create', requireSameOriginMutation, (req: Request, res: Response) => {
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
    setSessionCookie(res, result.sessionToken);
    res.json({
      snapshot: result.snapshot,
      wsTicket: result.wsTicket,
    });
  });

  app.post('/api/multiplayer/join', requireSameOriginMutation, (req: Request, res: Response) => {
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
    setSessionCookie(res, result.sessionToken);
    res.json({
      snapshot: result.snapshot,
      wsTicket: result.wsTicket,
    });
  });

  app.post('/api/multiplayer/resume', requireSameOriginMutation, (req: Request, res: Response) => {
    const session = getSessionFromReq(req);
    const result = roomManager.resumeSession(session);
    if (!result.ok) {
      clearSessionCookie(res);
      res.status(404).json({ error: result.error });
      return;
    }
    res.json({
      snapshot: result.snapshot,
      wsTicket: result.wsTicket,
    });
  });

  app.post('/api/multiplayer/leave', requireSameOriginMutation, (req: Request, res: Response) => {
    const session = getSessionFromReq(req);
    roomManager.leaveBySession(session);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  const server = http.createServer(app);

  // ── WebSocket Server on /ws/multiplayer ──
  const wss = new WebSocketServer({ noServer: true, maxPayload: 300_000 });

  server.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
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

  // ── Vite Dev Middleware or Production Static Dist ──
  const distDir = path.resolve(process.cwd(), 'dist');
  const hasDistBuild = fsSync.existsSync(path.join(distDir, 'index.html'));
  const useViteDev =
    process.env.NODE_ENV === 'development' ||
    (process.env.NODE_ENV !== 'production' && !hasDistBuild);

  if (useViteDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[GlyphMania] Server listening on http://0.0.0.0:${PORT}`);
    // Pre-warm the server-side QuickDraw CNN + Condense MLP recognizer after binding PORT
    void serverGlyphRecognizer.init();
  });
}

startServer().catch((err) => {
  console.error('[GlyphMania] Fatal server startup error:', err);
  process.exit(1);
});
