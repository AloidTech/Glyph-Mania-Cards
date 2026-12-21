import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import defaultFirebaseConfig from '../../firebase-applet-config.json';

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
  path: string | null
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

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutPlayer(): Promise<void> {
  await signOut(auth);
}

export async function fetchOrCreatePlayerProfile(
  user: User,
  fallbackNickname: string
): Promise<PlayerProfile> {
  const path = `players/${user.uid}`;
  const ref = doc(db, 'players', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as PlayerProfile;
      return {
        uid: user.uid,
        nickname: sanitizeNickname(data.nickname || fallbackNickname),
        wins: typeof data.wins === 'number' ? data.wins : 0,
        losses: typeof data.losses === 'number' ? data.losses : 0,
        matchesPlayed: typeof data.matchesPlayed === 'number' ? data.matchesPlayed : 0,
        forfeitsWon: typeof data.forfeitsWon === 'number' ? data.forfeitsWon : 0,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
    }

    const defaultName = sanitizeNickname(
      user.displayName?.split(' ')[0] || fallbackNickname || 'Scribe'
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
    return safe;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordOnlineMatchResult(
  uid: string,
  outcome: { won: boolean; byForfeit: boolean }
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
