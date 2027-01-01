import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import defaultFirebaseConfig from '../../firebase-applet-config.json';

/**
 * Super-user emails enforced both here and in `firestore.rules`.
 * These accounts always hold admin access and cannot be deleted or edited by anyone else.
 */
export const SUPER_ADMIN_EMAILS: ReadonlySet<string> = new Set([
  'zanealoid@gmail.com',
  'aloidtech@gmail.com',
]);

export function isSuperAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return SUPER_ADMIN_EMAILS.has(email.trim().toLowerCase());
}

const firebaseConfig = {
  ...defaultFirebaseConfig,
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || defaultFirebaseConfig.apiKey,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || defaultFirebaseConfig.authDomain,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || defaultFirebaseConfig.projectId,
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || defaultFirebaseConfig.storageBucket,
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || defaultFirebaseConfig.messagingSenderId,
  appId: import.meta.env.VITE_FIREBASE_APP_ID || defaultFirebaseConfig.appId,
  firestoreDatabaseId:
    import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
    defaultFirebaseConfig.firestoreDatabaseId,
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

// Ensure persistent Google Sign-In sessions work consistently on standalone Vercel deployments
void setPersistence(auth, browserLocalPersistence).catch(() => {
  // Ignore private-browsing storage restrictions
});

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export interface PlayerProfile {
  uid: string;
  nickname: string;
  wins: number;
  losses: number;
  matchesPlayed: number;
  forfeitsWon: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type AdminAccessSource = 'super-user' | 'custom-claim' | 'firestore-role' | 'none';

export interface UserRoleStatus {
  isAdmin: boolean;
  isSuperAdmin: boolean;
  source: AdminAccessSource;
  claimsAdmin: boolean;
}

export interface AdminUserAccountRow {
  uid: string;
  email: string;
  displayName: string;
  nickname: string;
  role: 'super_admin' | 'admin' | 'user';
  isSuperAdmin: boolean;
  isAdmin: boolean;
  grantedByUid: string;
  grantedByEmail: string;
  createdAtIso: string;
  lastSeenAtIso: string;
  wins: number;
  losses: number;
  matchesPlayed: number;
}

const NICKNAME_STORAGE_KEY = 'glyph_mania_guest_nickname';

export function sanitizeNickname(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9 _-]/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Scribe';
  return cleaned.slice(0, 16);
}

export function loadLocalNickname(): string {
  try {
    const saved = window.localStorage.getItem(NICKNAME_STORAGE_KEY);
    if (saved) return sanitizeNickname(saved);
  } catch {
    // Ignore storage errors
  }
  const suffix = Math.floor(100 + Math.random() * 900);
  const generated = `Mage${suffix}`;
  saveLocalNickname(generated);
  return generated;
}

export function saveLocalNickname(name: string): string {
  const safe = sanitizeNickname(name);
  try {
    window.localStorage.setItem(NICKNAME_STORAGE_KEY, safe);
  } catch {
    // Ignore storage errors
  }
  return safe;
}

export function subscribeAuthState(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export function getFirebaseAuthErrorMessage(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
  if (code === 'auth/unauthorized-domain') {
    return `Domain "${host}" is not yet authorized in Firebase Authentication. Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains.`;
  }
  if (code === 'auth/popup-blocked') {
    return 'Google Sign-In popup was blocked by your browser. Please allow popups for this site and try again.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return '';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Google Sign-In provider is disabled in Firebase Console. Enable Google under Authentication → Sign-in method.';
  }
  return 'Google Sign-In did not complete. You can still play as a guest!';
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutPlayer(): Promise<void> {
  await signOut(auth);
}

/**
 * Resolves a user's admin / super-user status from:
 * 1. Verified super-user email (`zanealoid@gmail.com` or `aloidtech@gmail.com`)
 * 2. Firebase Auth custom claims (`admin: true` or `role: 'admin' | 'super_admin'`)
 * 3. Firestore `/admins/{uid}` role grant doc
 */
export async function resolveUserAdminStatus(user: User | null): Promise<UserRoleStatus> {
  if (!user) {
    return { isAdmin: false, isSuperAdmin: false, source: 'none', claimsAdmin: false };
  }

  const verifiedSuper = user.emailVerified && isSuperAdminEmail(user.email);
  let claimsAdmin = false;
  let claimsSuper = false;

  try {
    const tokenRes = await user.getIdTokenResult();
    const claims = tokenRes.claims;
    claimsAdmin =
      claims.admin === true || claims.role === 'admin' || claims.role === 'super_admin';
    claimsSuper = claims.role === 'super_admin';
  } catch {
    // Non-fatal: continue checking verified email & Firestore role doc
  }

  if (verifiedSuper || claimsSuper) {
    return {
      isAdmin: true,
      isSuperAdmin: true,
      source: verifiedSuper ? 'super-user' : 'custom-claim',
      claimsAdmin,
    };
  }

  if (claimsAdmin) {
    return { isAdmin: true, isSuperAdmin: false, source: 'custom-claim', claimsAdmin: true };
  }

  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    if (adminSnap.exists()) {
      return {
        isAdmin: true,
        isSuperAdmin: false,
        source: 'firestore-role',
        claimsAdmin: false,
      };
    }
  } catch {
    // Permission denied or offline => treat as non-admin
  }

  return { isAdmin: false, isSuperAdmin: false, source: 'none', claimsAdmin: false };
}

/**
 * Records or updates the user's own account entry inside `/user_accounts/{uid}`
 * so admins can view accounts and manage roles without putting emails inside public player docs.
 */
export async function syncCurrentUserAccountRecord(
  user: User,
  nickname: string,
): Promise<void> {
  const email = (user.email ?? '').trim().toLowerCase();
  if (!email) return;
  const nowIso = new Date().toISOString();
  const isSuper = user.emailVerified && isSuperAdminEmail(email);
  const path = `user_accounts/${user.uid}`;
  const ref = doc(db, 'user_accounts', user.uid);

  try {
    const snap = await getDoc(ref);
    const safeNick = sanitizeNickname(nickname);
    const displayName = (user.displayName || safeNick || 'Scribe').slice(0, 80);

    if (snap.exists()) {
      const existing = snap.data();
      const payload: Record<string, unknown> = {
        displayName,
        nickname: safeNick,
        lastSeenAtIso: nowIso,
      };
      if (isSuper && (existing.isSuperAdmin !== true || existing.role !== 'super_admin')) {
        payload.isSuperAdmin = true;
        payload.role = 'super_admin';
      }
      await updateDoc(ref, payload);
      return;
    }

    await setDoc(ref, {
      uid: user.uid,
      email: email.slice(0, 160),
      displayName,
      nickname: safeNick,
      role: isSuper ? 'super_admin' : 'user',
      isSuperAdmin: isSuper,
      createdAtIso: nowIso,
      lastSeenAtIso: nowIso,
    });
  } catch (err) {
    console.warn(`[Firebase] Skipped syncing ${path}:`, err);
  }
}

export async function fetchOrCreatePlayerProfile(
  user: User,
  fallbackNickname: string,
): Promise<PlayerProfile> {
  const path = `players/${user.uid}`;
  const ref = doc(db, 'players', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as PlayerProfile;
      const safeNick = sanitizeNickname(data.nickname || fallbackNickname);
      void syncCurrentUserAccountRecord(user, safeNick);
      return {
        uid: user.uid,
        nickname: safeNick,
        wins: typeof data.wins === 'number' ? data.wins : 0,
        losses: typeof data.losses === 'number' ? data.losses : 0,
        matchesPlayed: typeof data.matchesPlayed === 'number' ? data.matchesPlayed : 0,
        forfeitsWon: typeof data.forfeitsWon === 'number' ? data.forfeitsWon : 0,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
    }

    const defaultName = sanitizeNickname(
      user.displayName?.split(' ')[0] || fallbackNickname || 'Scribe',
    );
    const initial: Omit<PlayerProfile, 'createdAt' | 'updatedAt'> & {
      createdAt: ReturnType<typeof serverTimestamp>;
      updatedAt: ReturnType<typeof serverTimestamp>;
    } = {
      uid: user.uid,
      nickname: defaultName,
      wins: 0,
      losses: 0,
      matchesPlayed: 0,
      forfeitsWon: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, initial);
    void syncCurrentUserAccountRecord(user, defaultName);
    return {
      uid: user.uid,
      nickname: defaultName,
      wins: 0,
      losses: 0,
      matchesPlayed: 0,
      forfeitsWon: 0,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updatePlayerNickname(uid: string, nickname: string): Promise<string> {
  const safe = sanitizeNickname(nickname);
  const path = `players/${uid}`;
  try {
    await updateDoc(doc(db, 'players', uid), {
      nickname: safe,
      updatedAt: serverTimestamp(),
    });
    if (auth.currentUser?.uid === uid) {
      void syncCurrentUserAccountRecord(auth.currentUser, safe);
    }
    return safe;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordOnlineMatchResult(
  uid: string,
  outcome: { won: boolean; byForfeit: boolean },
): Promise<void> {
  const path = `players/${uid}`;
  try {
    await updateDoc(doc(db, 'players', uid), {
      wins: increment(outcome.won ? 1 : 0),
      losses: increment(outcome.won ? 0 : 1),
      matchesPlayed: increment(1),
      forfeitsWon: increment(outcome.won && outcome.byForfeit ? 1 : 0),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Admin-only: Lists all registered user accounts combined with `/admins` grants and `/players` stats.
 */
export async function listAllAdminUserAccounts(): Promise<AdminUserAccountRow[]> {
  const [accountsSnap, adminsSnap, playersSnap] = await Promise.all([
    getDocs(query(collection(db, 'user_accounts'), limit(200))),
    getDocs(query(collection(db, 'admins'), limit(100))),
    getDocs(query(collection(db, 'players'), limit(200))),
  ]);

  const adminMap = new Map<string, { grantedByUid: string; grantedByEmail: string }>();
  for (const d of adminsSnap.docs) {
    const data = d.data();
    adminMap.set(d.id, {
      grantedByUid: String(data.grantedByUid ?? ''),
      grantedByEmail: String(data.grantedByEmail ?? ''),
    });
  }

  const statsMap = new Map<string, { wins: number; losses: number; matchesPlayed: number }>();
  for (const d of playersSnap.docs) {
    const data = d.data();
    statsMap.set(d.id, {
      wins: typeof data.wins === 'number' ? data.wins : 0,
      losses: typeof data.losses === 'number' ? data.losses : 0,
      matchesPlayed: typeof data.matchesPlayed === 'number' ? data.matchesPlayed : 0,
    });
  }

  const rows: AdminUserAccountRow[] = accountsSnap.docs.map((d) => {
    const data = d.data();
    const uid = String(data.uid ?? d.id);
    const email = String(data.email ?? '').toLowerCase();
    const isSuper = isSuperAdminEmail(email) || data.isSuperAdmin === true;
    const grant = adminMap.get(uid);
    const isAdmin = isSuper || Boolean(grant);
    const stats = statsMap.get(uid) ?? { wins: 0, losses: 0, matchesPlayed: 0 };

    return {
      uid,
      email,
      displayName: String(data.displayName ?? data.nickname ?? 'Scribe'),
      nickname: String(data.nickname ?? 'Scribe'),
      role: isSuper ? 'super_admin' : isAdmin ? 'admin' : 'user',
      isSuperAdmin: isSuper,
      isAdmin,
      grantedByUid: grant?.grantedByUid ?? '',
      grantedByEmail: grant?.grantedByEmail ?? '',
      createdAtIso: String(data.createdAtIso ?? ''),
      lastSeenAtIso: String(data.lastSeenAtIso ?? ''),
      wins: stats.wins,
      losses: stats.losses,
      matchesPlayed: stats.matchesPlayed,
    };
  });

  // Sort: super admins first, then admins, then newest activity
  rows.sort((a, b) => {
    if (a.isSuperAdmin !== b.isSuperAdmin) return a.isSuperAdmin ? -1 : 1;
    if (a.isAdmin !== b.isAdmin) return a.isAdmin ? -1 : 1;
    return (b.lastSeenAtIso || '').localeCompare(a.lastSeenAtIso || '');
  });
  return rows;
}

/**
 * Admin-only: Grants admin access to a user account via `/admins/{targetUid}`.
 * Note: Setting Firebase Auth Custom Claims (`setCustomUserClaims`) requires a user-owned
 * Firebase project with server-side Admin SDK access; this Firestore role grant works immediately
 * alongside `firestore.rules` AND custom claims checks.
 */
export async function grantAdminRole(target: {
  uid: string;
  email: string;
}): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Must be signed in as an admin.');
  if (isSuperAdminEmail(target.email)) {
    throw new Error('Super users already hold permanent admin privileges.');
  }
  const nowIso = new Date().toISOString();
  await setDoc(doc(db, 'admins', target.uid), {
    uid: target.uid,
    email: target.email.trim().toLowerCase().slice(0, 160),
    role: 'admin',
    grantedByUid: actor.uid,
    grantedByEmail: (actor.email ?? '').trim().toLowerCase().slice(0, 160),
    grantedAtIso: nowIso,
  });
  await updateDoc(doc(db, 'user_accounts', target.uid), {
    role: 'admin',
    lastSeenAtIso: nowIso,
  }).catch(() => {
    // Non-fatal if user_accounts entry was deleted
  });
}

/**
 * Admin-only: Revokes admin access for a non-super-user account.
 */
export async function revokeAdminRole(target: {
  uid: string;
  email: string;
}): Promise<void> {
  if (isSuperAdminEmail(target.email)) {
    throw new Error('Super users cannot be demoted or edited by other admins.');
  }
  await deleteDoc(doc(db, 'admins', target.uid));
  await updateDoc(doc(db, 'user_accounts', target.uid), {
    role: 'user',
    lastSeenAtIso: new Date().toISOString(),
  }).catch(() => {
    // Non-fatal
  });
}

/**
 * Admin-only: Removes a non-super-user account record from the admin directory.
 * Super users (`zanealoid@gmail.com`, `aloidtech@gmail.com`) are strictly protected.
 */
export async function deleteAdminUserAccount(target: {
  uid: string;
  email: string;
}): Promise<void> {
  if (isSuperAdminEmail(target.email)) {
    throw new Error('Super users cannot be deleted from the admin page.');
  }
  await deleteDoc(doc(db, 'admins', target.uid)).catch(() => {
    // Ignore if not an admin
  });
  await deleteDoc(doc(db, 'user_accounts', target.uid));
}

/**
 * Admin-only: Allows updating a non-super-user's display nickname (super users can only edit themselves).
 */
export async function updateAdminUserDisplayName(
  target: { uid: string; email: string },
  nextDisplayName: string,
): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Must be signed in.');
  if (isSuperAdminEmail(target.email) && actor.uid !== target.uid) {
    throw new Error('Super users can only be edited by themselves.');
  }
  const safe = nextDisplayName.trim().slice(0, 80);
  if (!safe) throw new Error('Display name cannot be empty.');
  await updateDoc(doc(db, 'user_accounts', target.uid), {
    displayName: safe,
    lastSeenAtIso: new Date().toISOString(),
  });
}

export async function getCurrentUserIdToken(forceRefresh = false): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

export function getFirebaseProjectInfo(): {
  projectId: string;
  authDomain: string;
  firestoreDatabaseId: string;
} {
  return {
    projectId: firebaseConfig.projectId,
    authDomain: firebaseConfig.authDomain,
    firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
  };
}
