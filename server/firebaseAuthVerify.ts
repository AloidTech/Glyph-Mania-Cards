import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const SUPER_ADMIN_EMAILS = new Set(['zanealoid@gmail.com', 'aloidtech@gmail.com']);

interface FirebaseConfigSubset {
  projectId: string;
  firestoreDatabaseId: string;
}

let cachedConfig: FirebaseConfigSubset | null = null;

function getFirebaseConfig(): FirebaseConfigSubset {
  if (cachedConfig) return cachedConfig;

  let fileProjectId = '';
  let fileDatabaseId = '(default)';
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    if (parsed.projectId) fileProjectId = parsed.projectId.trim();
    if (parsed.firestoreDatabaseId) fileDatabaseId = parsed.firestoreDatabaseId.trim();
  } catch {
    // Fallback to environment variables if config file is unavailable
  }

  cachedConfig = {
    projectId: (process.env.FIREBASE_PROJECT_ID || fileProjectId).trim(),
    firestoreDatabaseId:
      (process.env.FIREBASE_FIRESTORE_DATABASE_ID || fileDatabaseId || '(default)').trim(),
  };
  return cachedConfig;
}

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CertCache | null = null;
let inflightCertFetch: Promise<Record<string, string>> | null = null;

function parseMaxAgeMs(cacheControl: string | null): number {
  if (!cacheControl) return 3600_000;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 3600_000;
  const secs = Number(match[1]);
  if (!Number.isFinite(secs) || secs <= 0) return 3600_000;
  return Math.min(24 * 3600_000, Math.max(60_000, secs * 1000));
}

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certCache && now < certCache.expiresAt) {
    return certCache.certs;
  }
  if (inflightCertFetch) {
    return inflightCertFetch;
  }
  inflightCertFetch = (async () => {
    const res = await fetch(GOOGLE_CERTS_URL);
    if (!res.ok) {
      throw new Error(`Failed to fetch Firebase public keys (HTTP ${res.status})`);
    }
    const certs = (await res.json()) as Record<string, string>;
    const ttlMs = parseMaxAgeMs(res.headers.get('cache-control'));
    certCache = {
      certs,
      expiresAt: Date.now() + ttlMs,
    };
    return certs;
  })();

  try {
    return await inflightCertFetch;
  } finally {
    inflightCertFetch = null;
  }
}

function decodeBase64UrlJson<T>(segment: string): T {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
  const jsonText = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(jsonText) as T;
}

interface JwtHeader {
  alg?: string;
  kid?: string;
}

interface FirebaseTokenClaims {
  aud?: string;
  iss?: string;
  sub?: string;
  exp?: number;
  iat?: number;
  auth_time?: number;
  email?: string;
  email_verified?: boolean;
  admin?: unknown;
  role?: unknown;
}

export interface VerifiedAdminCaller {
  uid: string;
  email: string | null;
  isSuperAdmin: boolean;
}

const adminGrantCache = new Map<string, { allowed: boolean; expiresAt: number }>();

function verifySignatureWithCert(signingInput: string, sigB64Url: string, pemCert: string): boolean {
  const normalized = sigB64Url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const sigBuf = Buffer.from(pad ? normalized + '='.repeat(4 - pad) : normalized, 'base64');
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(signingInput);
  verifier.end();
  const publicKey = new crypto.X509Certificate(pemCert).publicKey;
  return verifier.verify(publicKey, sigBuf);
}

async function verifyFirebaseIdToken(token: string): Promise<FirebaseTokenClaims> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<JwtHeader>(headerB64);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported token algorithm or missing key ID.');
  }

  let certs = await fetchGooglePublicCerts(false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await fetchGooglePublicCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) {
    throw new Error('Token key ID not recognized.');
  }

  const validSig = verifySignatureWithCert(`${headerB64}.${payloadB64}`, sigB64, pem);
  if (!validSig) {
    throw new Error('Invalid Firebase ID token signature.');
  }

  const claims = decodeBase64UrlJson<FirebaseTokenClaims>(payloadB64);
  const { projectId } = getFirebaseConfig();
  if (!projectId) {
    throw new Error('Firebase project configuration unavailable.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (claims.aud !== projectId) {
    throw new Error('Firebase token audience mismatch.');
  }
  if (claims.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Firebase token issuer mismatch.');
  }
  if (typeof claims.sub !== 'string' || claims.sub.length === 0 || claims.sub.length > 128) {
    throw new Error('Firebase token subject missing.');
  }
  if (typeof claims.exp !== 'number' || claims.exp <= nowSec - 30) {
    throw new Error('Firebase session expired. Refresh or sign in again.');
  }
  if (typeof claims.iat !== 'number' || claims.iat > nowSec + 300) {
    throw new Error('Firebase token issued-at claim invalid.');
  }
  if (typeof claims.auth_time === 'number' && claims.auth_time > nowSec + 300) {
    throw new Error('Firebase token auth_time claim invalid.');
  }

  return claims;
}

async function checkFirestoreAdminGrant(uid: string, bearerToken: string): Promise<boolean> {
  const cached = adminGrantCache.get(uid);
  const now = Date.now();
  if (cached && now < cached.expiresAt) {
    return cached.allowed;
  }

  const { projectId, firestoreDatabaseId } = getFirebaseConfig();
  if (!projectId || !/^[a-zA-Z0-9_-]+$/.test(uid)) {
    return false;
  }
  const dbId = firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/admins/${encodeURIComponent(uid)}`;

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    });
    const allowed = res.ok;
    adminGrantCache.set(uid, {
      allowed,
      expiresAt: now + (allowed ? 15_000 : 5_000),
    });
    return allowed;
  } catch {
    return false;
  }
}

export async function verifyAdminAuthorizationHeader(
  authHeader: string | undefined,
): Promise<
  | { ok: true; caller: VerifiedAdminCaller }
  | { ok: false; statusCode: number; error: string }
> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false, statusCode: 401, error: 'Missing admin authorization token.' };
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length > 8192) {
    return { ok: false, statusCode: 401, error: 'Invalid authorization token.' };
  }

  let claims: FirebaseTokenClaims;
  try {
    claims = await verifyFirebaseIdToken(token);
  } catch (err) {
    return {
      ok: false,
      statusCode: 401,
      error: err instanceof Error ? err.message : 'Unauthorized.',
    };
  }

  const uid = claims.sub!;
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : null;
  const verifiedEmail = claims.email_verified === true;
  const isSuperAdmin = Boolean(verifiedEmail && email && SUPER_ADMIN_EMAILS.has(email));

  if (isSuperAdmin) {
    return { ok: true, caller: { uid, email, isSuperAdmin: true } };
  }

  const claimsAdmin =
    verifiedEmail &&
    (claims.admin === true || claims.role === 'admin' || claims.role === 'super_admin');
  if (claimsAdmin) {
    return { ok: true, caller: { uid, email, isSuperAdmin: claims.role === 'super_admin' } };
  }

  if (verifiedEmail) {
    const hasGrant = await checkFirestoreAdminGrant(uid, token);
    if (hasGrant) {
      return { ok: true, caller: { uid, email, isSuperAdmin: false } };
    }
  }

  return { ok: false, statusCode: 403, error: 'Admin privileges required.' };
}
