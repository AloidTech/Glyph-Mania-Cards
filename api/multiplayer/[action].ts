import process from 'node:process';

const ALLOWED_GET_ACTIONS = new Set(['rooms', 'active-players']);
const ALLOWED_POST_ACTIONS = new Set([
  'create',
  'join',
  'resume',
  'leave',
  'settings',
  'presence',
]);

function getUpstreamBase(): string {
  return (process.env.MULTIPLAYER_UPSTREAM_URL || '').trim().replace(/\/+$/, '');
}

function getAction(request: Request): string | null {
  try {
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/api\/multiplayer\/([a-z-]+)\/?$/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const hostHeader = request.headers.get('x-forwarded-host') || request.headers.get('host');
  if (!hostHeader) return true;
  const host = hostHeader.split(',')[0].trim().toLowerCase();
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

function buildUpstreamHeaders(request: Request, isPost: boolean): Headers {
  const headers = new Headers();
  const cookie = request.headers.get('cookie');
  if (cookie) headers.set('cookie', cookie);

  const sessionToken = request.headers.get('x-session-token');
  if (sessionToken) headers.set('x-session-token', sessionToken);

  const authHeader = request.headers.get('authorization');
  if (authHeader) headers.set('authorization', authHeader);

  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) headers.set('x-forwarded-for', forwardedFor);

  if (isPost) {
    headers.set('content-type', 'application/json');
    headers.set('x-requested-with', 'GlyphMania');
  }

  return headers;
}

function buildProxyResponse(upstreamRes: Response, bodyText: string): Response {
  const responseHeaders = new Headers();
  responseHeaders.set('content-type', upstreamRes.headers.get('content-type') || 'application/json');
  responseHeaders.set('cache-control', 'no-store');

  const rawCookies =
    typeof upstreamRes.headers.getSetCookie === 'function'
      ? upstreamRes.headers.getSetCookie()
      : (() => {
          const single = upstreamRes.headers.get('set-cookie');
          return single ? [single] : [];
        })();
  for (const rawCookie of rawCookies) {
    // Only forward the app session cookie (skip Cloud Run's internal GAESA cookie)
    if (!rawCookie.trim().startsWith('gm_mp_session=')) continue;
    // Convert cross-site AI Studio cookie flags into a first-party Vercel cookie
    const rewritten = rawCookie
      .replace(/;\s*SameSite=None/gi, '; SameSite=Lax')
      .replace(/;\s*Partitioned/gi, '');
    responseHeaders.append('set-cookie', rewritten);
  }

  return new Response(bodyText, {
    status: upstreamRes.status,
    headers: responseHeaders,
  });
}

async function proxyRequest(request: Request, method: 'GET' | 'POST'): Promise<Response> {
  const upstreamBase = getUpstreamBase();
  if (!upstreamBase) {
    return Response.json({ error: 'Multiplayer backend not configured.' }, { status: 503 });
  }

  const action = getAction(request);
  const allowed = method === 'GET' ? ALLOWED_GET_ACTIONS : ALLOWED_POST_ACTIONS;
  if (!action || !allowed.has(action)) {
    return Response.json({ error: 'Not found.' }, { status: 404 });
  }

  if (method === 'POST') {
    if (!isSameOrigin(request)) {
      return Response.json({ error: 'Cross-origin mutation rejected.' }, { status: 403 });
    }
    if (request.headers.get('x-requested-with') !== 'GlyphMania') {
      return Response.json({ error: 'Missing required request header.' }, { status: 403 });
    }
  }

  try {
    const rawBody = method === 'POST' ? await request.text() : undefined;
    const upstreamRes = await fetch(`${upstreamBase}/api/multiplayer/${action}`, {
      method,
      headers: buildUpstreamHeaders(request, method === 'POST'),
      body: method === 'POST' ? (rawBody && rawBody.length > 0 ? rawBody : '{}') : undefined,
      redirect: 'manual',
    });
    const text = await upstreamRes.text();
    return buildProxyResponse(upstreamRes, text);
  } catch (err) {
    console.error('[MultiplayerProxy] Upstream error:', err);
    return Response.json({ error: 'Multiplayer server unavailable.' }, { status: 502 });
  }
}

export async function GET(request: Request): Promise<Response> {
  return proxyRequest(request, 'GET');
}

export async function POST(request: Request): Promise<Response> {
  return proxyRequest(request, 'POST');
}
