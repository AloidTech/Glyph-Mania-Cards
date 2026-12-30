import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, OperationType } from '../services/firebase';
import type {
  CustomSigilRecord,
  ExemplarsBatchPayload,
  SavedModel,
  TrainingExampleRecord,
} from './modelTypes';

const IDB_NAME = 'glyph-mania-admin-models';
const IDB_VERSION = 1;
const STORE_MODELS = 'models';
const STORE_SIGILS = 'sigils';
const STORE_EXEMPLARS = 'exemplars';
const STORE_META = 'meta';
const META_LOCAL_OVERRIDE_KEY = 'localOverrideModelId';
const META_PUBLISHED_MODEL_KEY = 'publishedModelId';
const LOCAL_BUILTIN_SENTINEL = '__builtin__';

const INLINE_PAYLOAD_LIMIT_BYTES = 720_000;
const CHUNK_CHAR_SIZE = 700_000;
const MAX_CHUNKS = 24;
const CHUNK_UPLOAD_CONCURRENCY = 4;
const SHARED_MODELS_LIST_LIMIT = 50;
const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openAdminDb(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains(STORE_MODELS)) {
        database.createObjectStore(STORE_MODELS, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(STORE_SIGILS)) {
        database.createObjectStore(STORE_SIGILS, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(STORE_EXEMPLARS)) {
        database.createObjectStore(STORE_EXEMPLARS, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(STORE_META)) {
        database.createObjectStore(STORE_META);
      }
    };
    req.onsuccess = () => {
      const database = req.result;
      database.onclose = () => {
        cachedDbPromise = null;
      };
      database.onversionchange = () => {
        database.close();
        cachedDbPromise = null;
      };
      resolve(database);
    };
    req.onerror = () => {
      cachedDbPromise = null;
      reject(req.error);
    };
  });
  return cachedDbPromise;
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const database = await openAdminDb();
  return new Promise<T[]>((resolve, reject) => {
    const tx = database.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut<T>(storeName: string, value: T, key?: IDBValidKey): Promise<void> {
  const database = await openAdminDb();
  return new Promise<void>((resolve, reject) => {
    const tx = database.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    if (key !== undefined) {
      store.put(value, key);
    } else {
      store.put(value);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbPutBatch<T>(storeName: string, values: T[]): Promise<void> {
  if (values.length === 0) return;
  const database = await openAdminDb();
  return new Promise<void>((resolve, reject) => {
    const tx = database.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const value of values) {
      store.put(value);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(storeName: string, key: IDBValidKey): Promise<void> {
  const database = await openAdminDb();
  return new Promise<void>((resolve, reject) => {
    const tx = database.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbGetMeta<T>(key: string): Promise<T | null> {
  const database = await openAdminDb();
  return new Promise<T | null>((resolve, reject) => {
    const tx = database.transaction(STORE_META, 'readonly');
    const req = tx.objectStore(STORE_META).get(key);
    req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

function sanitizeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return (cleaned || `item-${Date.now()}`).slice(0, 120);
}

function utf8ByteLength(str: string): number {
  if (textEncoder) return textEncoder.encode(str).byteLength;
  return new Blob([str]).size;
}

function estimateJsonBytes(val: unknown): number {
  try {
    return utf8ByteLength(JSON.stringify(val));
  } catch {
    return Infinity;
  }
}

function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code) : '';
  const msg = 'message' in err ? String((err as { message?: unknown }).message) : '';
  return code === 'permission-denied' || msg.toLowerCase().includes('insufficient permissions');
}

function requireVerifiedAdminAuth(actionDesc: string): { uid: string } | { error: string } {
  const user = auth.currentUser;
  if (!user) {
    return { error: `Sign in as an admin to ${actionDesc}.` };
  }
  if (!user.emailVerified) {
    return { error: `Verify your admin email address to ${actionDesc}.` };
  }
  return { uid: user.uid };
}

function logFirestoreIssue(error: unknown, operationType: OperationType, path: string): string {
  const message = error instanceof Error ? error.message : String(error);
  const payload = {
    error: message,
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
    },
  };
  console.warn('[SavedModelsStore] Firestore error:', JSON.stringify(payload));
  return message;
}

export interface AdminModelsSnapshot {
  models: SavedModel[];
  /** Effective model ID currently running on THIS client (local override if set, else publishedModelId). */
  activeModelId: string | null;
  /** Universally published online model ID from Firestore (`/app_config/ml_state`). */
  publishedModelId: string | null;
  /** True when this client has an explicit local activation override instead of following publishedModelId. */
  hasLocalOverride: boolean;
  customSigils: CustomSigilRecord[];
  exemplarCountsByLabel: Record<string, number>;
  totalExemplars: number;
  loaded: boolean;
}

type Listener = (snap: AdminModelsSnapshot) => void;

const listeners = new Set<Listener>();

/** `undefined` = follow `publishedModelId`; `null` = forced built-in locally; `string` = local model override */
let localOverrideState: string | null | undefined = undefined;

/** Tracks last-known Firestore `updatedAt` per sanitized custom sigil docId to avoid redundant writes. */
const syncedSigilUpdatedAt = new Map<string, string>();

let state: AdminModelsSnapshot = {
  models: [],
  activeModelId: null,
  publishedModelId: null,
  hasLocalOverride: false,
  customSigils: [],
  exemplarCountsByLabel: {},
  totalExemplars: 0,
  loaded: false,
};

let initPromise: Promise<AdminModelsSnapshot> | null = null;
let cloudPullPromise: Promise<{
  modelsPulled: number;
  sigilsPulled: number;
  publishedModelId: string | null;
  modelsPushed: number;
  sigilsPushed: number;
  error?: string;
}> | null = null;

function resolveEffectiveActiveId(
  overrideVal: string | null | undefined,
  publishedId: string | null,
): string | null {
  return overrideVal !== undefined ? overrideVal : publishedId;
}

function rebuildState(patch: {
  models?: SavedModel[];
  publishedModelId?: string | null;
  customSigils?: CustomSigilRecord[];
  exemplarCountsByLabel?: Record<string, number>;
  totalExemplars?: number;
  loaded?: boolean;
}) {
  const nextPublished =
    patch.publishedModelId !== undefined ? patch.publishedModelId : state.publishedModelId;
  const nextEffective = resolveEffectiveActiveId(localOverrideState, nextPublished);
  const rawModels = patch.models ?? state.models;
  state = {
    models: rawModels.map((m) => ({ ...m, isActive: m.id === nextEffective })),
    activeModelId: nextEffective,
    publishedModelId: nextPublished,
    hasLocalOverride: localOverrideState !== undefined,
    customSigils: patch.customSigils ?? state.customSigils,
    exemplarCountsByLabel: patch.exemplarCountsByLabel ?? state.exemplarCountsByLabel,
    totalExemplars: patch.totalExemplars ?? state.totalExemplars,
    loaded: patch.loaded ?? state.loaded,
  };
}

function emit() {
  for (const cb of listeners) {
    try {
      cb(state);
    } catch {
      // Non-fatal subscriber error
    }
  }
}

function buildExemplarCounts(records: TrainingExampleRecord[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const r of records) {
    counts[r.label] = (counts[r.label] ?? 0) + 1;
  }
  return counts;
}

function hasModelPayload(model: SavedModel): boolean {
  return Boolean(
    (Array.isArray(model.weights) && model.weights.length > 0) ||
      (model.svmData && Array.isArray(model.svmData.binaryClassifiers)),
  );
}

export function getAdminModelsSnapshot(): AdminModelsSnapshot {
  return state;
}

export function subscribeAdminModels(cb: Listener): () => void {
  listeners.add(cb);
  cb(state);
  return () => {
    listeners.delete(cb);
  };
}

export async function initAdminModelsStore(): Promise<AdminModelsSnapshot> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    try {
      const [models, sigils, exemplars, rawOverride, cachedPublished] = await Promise.all([
        idbGetAll<SavedModel>(STORE_MODELS),
        idbGetAll<CustomSigilRecord>(STORE_SIGILS),
        idbGetAll<TrainingExampleRecord>(STORE_EXEMPLARS),
        idbGetMeta<string>(META_LOCAL_OVERRIDE_KEY),
        idbGetMeta<string>(META_PUBLISHED_MODEL_KEY),
      ]);

      models.sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));

      if (rawOverride === LOCAL_BUILTIN_SENTINEL) {
        localOverrideState = null;
      } else if (typeof rawOverride === 'string' && rawOverride.trim().length > 0) {
        localOverrideState = rawOverride;
      } else {
        localOverrideState = undefined;
      }

      const publishedId =
        typeof cachedPublished === 'string' && cachedPublished.trim().length > 0
          ? cachedPublished.trim()
          : null;

      rebuildState({
        models,
        publishedModelId: publishedId,
        customSigils: sigils,
        exemplarCountsByLabel: buildExemplarCounts(exemplars),
        totalExemplars: exemplars.length,
        loaded: true,
      });
    } catch {
      state = { ...state, loaded: true };
    }
    emit();
    return state;
  })();
  return initPromise;
}

async function deleteModelChunks(docId: string, minChunkIndex = 0): Promise<void> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'shared_models', docId, 'chunks'),
        where('isPublic', '==', true),
        limit(MAX_CHUNKS + 4),
      ),
    );
    const toDelete = snap.docs.filter((d) => {
      if (minChunkIndex <= 0) return true;
      const idx = d.data().chunkIndex;
      return typeof idx !== 'number' || idx >= minChunkIndex;
    });
    if (toDelete.length > 0) {
      await Promise.all(toDelete.map((d) => deleteDoc(d.ref)));
    }
  } catch {
    // Ignore cleanup failures
  }
}

interface SyncModelOptions {
  existingRemoteData?: Record<string, unknown> | null;
  metadataOnly?: boolean;
}

/**
 * Uploads a saved model to `/shared_models/{modelId}` (chunking payloads >720 KB)
 * without altering `/app_config/ml_state` (the published universal model).
 */
async function syncModelToFirestore(
  model: SavedModel,
  options?: SyncModelOptions,
): Promise<{ ok: boolean; error?: string; createdAt?: string }> {
  const authCheck = requireVerifiedAdminAuth('sync models to Firestore');
  if ('error' in authCheck) {
    return { ok: false, error: authCheck.error };
  }
  const { uid } = authCheck;
  const docId = sanitizeDocId(model.id);
  const path = `shared_models/${docId}`;
  const modelRef = doc(db, 'shared_models', docId);

  // Fast metadata-only update (e.g. rename / edit description) avoids re-uploading weight chunks.
  if (options?.metadataOnly) {
    const nextName = (model.name.trim() || docId).slice(0, 120);
    const nextDescription = (model.description || '').slice(0, 400);
    const nextUpdatedAt = (model.updatedAt || new Date().toISOString()).slice(0, 64);
    try {
      await updateDoc(modelRef, {
        ownerUid: uid,
        name: nextName,
        description: nextDescription,
        updatedAt: nextUpdatedAt,
      });
      return {
        ok: true,
        createdAt:
          typeof options.existingRemoteData?.createdAt === 'string'
            ? options.existingRemoteData.createdAt
            : model.createdAt,
      };
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      // If doc doesn't exist remotely yet, fall through to full upload below.
      if (code !== 'not-found') {
        const errorMsg = logFirestoreIssue(err, OperationType.UPDATE, path);
        return { ok: false, error: `${path}: ${errorMsg}` };
      }
    }
  }

  if (!hasModelPayload(model)) {
    return {
      ok: false,
      error: `Model "${model.name}" has no weights or SVM data loaded locally and cannot be uploaded.`,
    };
  }

  const fullPayload = {
    weights: model.weights ?? null,
    svmData: model.svmData ?? null,
  };
  const payloadStr = JSON.stringify(fullPayload);
  const payloadBytes = utf8ByteLength(payloadStr);
  const inlineFits = payloadBytes <= INLINE_PAYLOAD_LIMIT_BYTES;

  const chunks: string[] = [];
  if (!inlineFits) {
    for (let offset = 0; offset < payloadStr.length; offset += CHUNK_CHAR_SIZE) {
      chunks.push(payloadStr.slice(offset, offset + CHUNK_CHAR_SIZE));
    }
  }
  if (chunks.length > MAX_CHUNKS) {
    return {
      ok: false,
      error: `Model "${model.name}" exceeds the cloud storage limit (${chunks.length}/${MAX_CHUNKS} chunks).`,
    };
  }

  const metricsStr = model.perClassMetrics ? JSON.stringify(model.perClassMetrics) : '[]';
  const safeMetricsStr = utf8ByteLength(metricsStr) <= 80_000 ? metricsStr : '[]';
  const safeAccuracy =
    typeof model.overallAccuracy === 'number' && Number.isFinite(model.overallAccuracy)
      ? Math.min(100, Math.max(0, model.overallAccuracy))
      : 0;
  const safeLabels = model.classLabels.map((l) => String(l)).slice(0, 120);

  let effectiveCreatedAt = (model.createdAt || new Date().toISOString()).slice(0, 64);
  let previousChunkCount = 0;
  if (options?.existingRemoteData) {
    if (
      typeof options.existingRemoteData.createdAt === 'string' &&
      options.existingRemoteData.createdAt.length > 0
    ) {
      effectiveCreatedAt = options.existingRemoteData.createdAt.slice(0, 64);
    }
    if (typeof options.existingRemoteData.chunkCount === 'number') {
      previousChunkCount = options.existingRemoteData.chunkCount;
    }
  }

  const buildParentPayload = (createdAtVal: string) => ({
    id: docId,
    ownerUid: uid,
    isPublic: true,
    name: (model.name.trim() || docId).slice(0, 120),
    description: (model.description || '').slice(0, 400),
    modelType: model.modelType === 'svm' ? 'svm' : 'mlp',
    featureBackbone: model.featureBackbone === 'pixels-784' ? 'pixels-784' : 'quickdraw-512',
    classLabels: safeLabels,
    overallAccuracy: safeAccuracy,
    packName: (model.packName || '').slice(0, 120),
    perClassMetricsJson: safeMetricsStr,
    payloadJson: inlineFits ? payloadStr : '',
    chunkCount: inlineFits ? 0 : chunks.length,
    payloadStoredInCloud: true,
    createdAt: createdAtVal,
    updatedAt: (model.updatedAt || new Date().toISOString()).slice(0, 64),
  });

  try {
    try {
      await setDoc(modelRef, buildParentPayload(effectiveCreatedAt));
    } catch (firstErr) {
      // If an existing remote doc has a different createdAt, Firestore rules reject the update
      // due to createdAt immutability. Fetch existing createdAt once and retry.
      if (!options?.existingRemoteData && isPermissionDeniedError(firstErr)) {
        const remoteSnap = await getDoc(modelRef).catch(() => null);
        if (remoteSnap?.exists()) {
          const remoteData = remoteSnap.data() as Record<string, unknown>;
          if (typeof remoteData.chunkCount === 'number') {
            previousChunkCount = remoteData.chunkCount;
          }
          if (
            typeof remoteData.createdAt === 'string' &&
            remoteData.createdAt.length > 0 &&
            remoteData.createdAt !== effectiveCreatedAt
          ) {
            effectiveCreatedAt = remoteData.createdAt.slice(0, 64);
            await setDoc(modelRef, buildParentPayload(effectiveCreatedAt));
          } else {
            throw firstErr;
          }
        } else {
          throw firstErr;
        }
      } else {
        throw firstErr;
      }
    }

    if (!inlineFits && chunks.length > 0) {
      for (let start = 0; start < chunks.length; start += CHUNK_UPLOAD_CONCURRENCY) {
        const end = Math.min(chunks.length, start + CHUNK_UPLOAD_CONCURRENCY);
        await Promise.all(
          chunks.slice(start, end).map((chunkData, offset) => {
            const chunkIdx = start + offset;
            return setDoc(doc(db, 'shared_models', docId, 'chunks', `chunk_${chunkIdx}`), {
              modelId: docId,
              ownerUid: uid,
              isPublic: true,
              chunkIndex: chunkIdx,
              data: chunkData,
            }).catch((chunkErr) => {
              const chunkPath = `shared_models/${docId}/chunks/chunk_${chunkIdx}`;
              const msg = logFirestoreIssue(chunkErr, OperationType.WRITE, chunkPath);
              throw new Error(`Chunk ${chunkIdx + 1}/${chunks.length} (${chunkPath}): ${msg}`);
            });
          }),
        );
      }
    }

    // Remove stale tail chunks when shrinking or switching from chunked to inline storage.
    const targetChunkCount = inlineFits ? 0 : chunks.length;
    if (previousChunkCount > targetChunkCount) {
      await deleteModelChunks(docId, targetChunkCount);
    }

    return { ok: true, createdAt: effectiveCreatedAt };
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Chunk ')) {
      return { ok: false, error: err.message };
    }
    const errorMsg = logFirestoreIssue(err, OperationType.WRITE, path);
    return { ok: false, error: `${path}: ${errorMsg}` };
  }
}

async function syncSigilToFirestore(
  sigil: CustomSigilRecord,
): Promise<{ ok: boolean; error?: string }> {
  const authCheck = requireVerifiedAdminAuth('sync custom sigils to Firestore');
  if ('error' in authCheck) {
    return { ok: false, error: authCheck.error };
  }
  const { uid } = authCheck;
  const docId = sanitizeDocId(sigil.id);
  const strokesJson = sigil.canonicalStrokes ? JSON.stringify(sigil.canonicalStrokes) : '';
  const safeStrokesJson = utf8ByteLength(strokesJson) <= 80_000 ? strokesJson : '';
  const safeThumb =
    sigil.thumbnailDataUrl && sigil.thumbnailDataUrl.length <= 80_000
      ? sigil.thumbnailDataUrl
      : '';
  const path = `shared_sigils/${docId}`;
  const sigilRef = doc(db, 'shared_sigils', docId);
  const updatedAtVal = (sigil.updatedAt || new Date().toISOString()).slice(0, 64);

  const buildPayload = (createdAtVal: string) => ({
    id: docId,
    ownerUid: uid,
    isPublic: true,
    systemKey: (sigil.systemKey || `SIGIL_CUSTOM_${docId.toUpperCase()}`).slice(0, 120),
    label: (sigil.label || docId).slice(0, 80),
    role: sigil.role,
    rotationPolicy: sigil.rotationPolicy,
    elementId: sigil.elementId,
    baseHitDamage: Math.min(1000, Math.max(0, Number(sigil.baseHitDamage) || 0)),
    damageCategory: sigil.damageCategory,
    elementColor: (sigil.elementColor || '#38bdf8').slice(0, 24),
    statusEffect: (sigil.statusEffect ?? '').slice(0, 24),
    hitDamageMultiplier: Math.min(20, Math.max(0, Number(sigil.hitDamageMultiplier) || 0)),
    tickDamageMultiplier: Math.min(20, Math.max(0, Number(sigil.tickDamageMultiplier) || 0)),
    durationMultiplier: Math.min(20, Math.max(0, Number(sigil.durationMultiplier) || 0)),
    intervalMultiplier: Math.min(20, Math.max(0, Number(sigil.intervalMultiplier) || 0)),
    penetrationCount: Math.min(
      1000,
      Math.max(0, Number.isFinite(sigil.penetrationCount) ? sigil.penetrationCount : 999),
    ),
    stabilityBonus: Math.min(100, Math.max(0, Number(sigil.stabilityBonus) || 0)),
    canonicalStrokesJson: safeStrokesJson,
    thumbnailDataUrl: safeThumb,
    description: (sigil.description || '').slice(0, 300),
    createdAt: createdAtVal,
    updatedAt: updatedAtVal,
  });

  try {
    const initialCreatedAt = (sigil.createdAt || new Date().toISOString()).slice(0, 64);
    try {
      await setDoc(sigilRef, buildPayload(initialCreatedAt));
    } catch (firstErr) {
      if (isPermissionDeniedError(firstErr)) {
        const remoteSnap = await getDoc(sigilRef).catch(() => null);
        const remoteCreatedAt = remoteSnap?.exists()
          ? (remoteSnap.data().createdAt as unknown)
          : null;
        if (typeof remoteCreatedAt === 'string' && remoteCreatedAt && remoteCreatedAt !== initialCreatedAt) {
          await setDoc(sigilRef, buildPayload(remoteCreatedAt.slice(0, 64)));
        } else {
          throw firstErr;
        }
      } else {
        throw firstErr;
      }
    }
    syncedSigilUpdatedAt.set(docId, updatedAtVal);
    return { ok: true };
  } catch (err) {
    const errorMsg = logFirestoreIssue(err, OperationType.WRITE, path);
    return { ok: false, error: `${path}: ${errorMsg}` };
  }
}

async function syncPublishedModelIdToFirestore(
  modelId: string | null,
): Promise<{ ok: boolean; error?: string }> {
  const authCheck = requireVerifiedAdminAuth('publish a model universally');
  if ('error' in authCheck) {
    return { ok: false, error: authCheck.error };
  }
  const { uid } = authCheck;
  const cleanId = modelId ? sanitizeDocId(modelId) : '';
  const path = 'app_config/ml_state';
  try {
    await setDoc(doc(db, 'app_config', 'ml_state'), {
      activeModelId: cleanId,
      updatedByUid: uid,
      updatedAtIso: new Date().toISOString(),
    });
    return { ok: true };
  } catch (err) {
    const errorMsg = logFirestoreIssue(err, OperationType.WRITE, path);
    return { ok: false, error: `${path}: ${errorMsg}` };
  }
}

function parseSigilDoc(
  id: string,
  data: Record<string, unknown>,
  existing?: CustomSigilRecord,
): CustomSigilRecord {
  let canonicalStrokes = existing?.canonicalStrokes;
  if (typeof data.canonicalStrokesJson === 'string' && data.canonicalStrokesJson) {
    try {
      canonicalStrokes = JSON.parse(
        data.canonicalStrokesJson,
      ) as CustomSigilRecord['canonicalStrokes'];
    } catch {
      // Ignore malformed JSON
    }
  }
  return {
    id,
    systemKey: String(data.systemKey ?? existing?.systemKey ?? `SIGIL_CUSTOM_${id.toUpperCase()}`),
    label: String(data.label ?? existing?.label ?? id),
    role:
      data.role === 'form' || data.role === 'position' || data.role === 'effector'
        ? data.role
        : 'effector',
    rotationPolicy:
      data.rotationPolicy === 'diagonal-4' ||
      data.rotationPolicy === 'cardinal-4' ||
      data.rotationPolicy === 'fixed'
        ? data.rotationPolicy
        : 'fixed',
    elementId:
      data.elementId === 'FIRE' ||
      data.elementId === 'WATER' ||
      data.elementId === 'EARTH' ||
      data.elementId === 'AIR' ||
      data.elementId === 'LIGHTNING'
        ? data.elementId
        : 'AIR',
    baseHitDamage: typeof data.baseHitDamage === 'number' ? data.baseHitDamage : 18,
    damageCategory:
      data.damageCategory === 'THERMAL' ||
      data.damageCategory === 'SPIRITUAL' ||
      data.damageCategory === 'KINETIC'
        ? data.damageCategory
        : 'KINETIC',
    elementColor: String(data.elementColor ?? '#38bdf8'),
    statusEffect:
      data.statusEffect === 'BURNING' ||
      data.statusEffect === 'SLOWED' ||
      data.statusEffect === 'STUNNED' ||
      data.statusEffect === 'BLEEDING'
        ? data.statusEffect
        : null,
    hitDamageMultiplier:
      typeof data.hitDamageMultiplier === 'number' ? data.hitDamageMultiplier : 1.0,
    tickDamageMultiplier:
      typeof data.tickDamageMultiplier === 'number' ? data.tickDamageMultiplier : 1.0,
    durationMultiplier:
      typeof data.durationMultiplier === 'number' ? data.durationMultiplier : 1.0,
    intervalMultiplier:
      typeof data.intervalMultiplier === 'number' ? data.intervalMultiplier : 1.0,
    penetrationCount: typeof data.penetrationCount === 'number' ? data.penetrationCount : 1,
    stabilityBonus: typeof data.stabilityBonus === 'number' ? data.stabilityBonus : 7.5,
    canonicalStrokes,
    thumbnailDataUrl: String(data.thumbnailDataUrl ?? existing?.thumbnailDataUrl ?? ''),
    description: String(data.description ?? existing?.description ?? ''),
    createdAt: String(data.createdAt ?? existing?.createdAt ?? new Date().toISOString()),
    updatedAt: String(data.updatedAt ?? existing?.updatedAt ?? new Date().toISOString()),
  };
}

async function parseModelDoc(
  collectionPath: 'shared_models' | 'players',
  id: string,
  data: Record<string, unknown>,
  existing: SavedModel | undefined,
): Promise<SavedModel> {
  let weights = existing?.weights;
  let svmData = existing?.svmData;
  let payloadJsonStr =
    data.payloadStoredInCloud && typeof data.payloadJson === 'string' ? data.payloadJson : '';

  const chunkCount = typeof data.chunkCount === 'number' ? data.chunkCount : 0;
  if (
    collectionPath === 'shared_models' &&
    data.payloadStoredInCloud &&
    !payloadJsonStr &&
    chunkCount > 0
  ) {
    try {
      const chunkSnap = await getDocs(
        query(
          collection(db, 'shared_models', id, 'chunks'),
          where('isPublic', '==', true),
          limit(MAX_CHUNKS + 2),
        ),
      );
      const chunkByIndex = new Map<number, string>();
      for (const cd of chunkSnap.docs) {
        const cdata = cd.data();
        const idx = typeof cdata.chunkIndex === 'number' ? cdata.chunkIndex : -1;
        const text = typeof cdata.data === 'string' ? cdata.data : '';
        if (idx >= 0 && idx < chunkCount && text) {
          chunkByIndex.set(idx, text);
        }
      }
      if (chunkByIndex.size === chunkCount) {
        const ordered: string[] = [];
        for (let i = 0; i < chunkCount; i++) {
          ordered.push(chunkByIndex.get(i) ?? '');
        }
        payloadJsonStr = ordered.join('');
      } else if (chunkByIndex.size > 0) {
        console.warn(
          `[SavedModelsStore] Incomplete chunks for ${id}: got ${chunkByIndex.size}/${chunkCount}`,
        );
      }
    } catch (err) {
      logFirestoreIssue(err, OperationType.LIST, `shared_models/${id}/chunks`);
    }
  }

  if (payloadJsonStr) {
    try {
      const parsed = JSON.parse(payloadJsonStr) as {
        weights?: SavedModel['weights'] | null;
        svmData?: SavedModel['svmData'] | null;
      };
      if (parsed.weights) weights = parsed.weights;
      if (parsed.svmData) svmData = parsed.svmData;
    } catch {
      // Ignore malformed JSON
    }
  }

  let perClassMetrics = existing?.perClassMetrics;
  if (typeof data.perClassMetricsJson === 'string' && data.perClassMetricsJson) {
    try {
      perClassMetrics = JSON.parse(data.perClassMetricsJson) as SavedModel['perClassMetrics'];
    } catch {
      // Ignore malformed JSON
    }
  }

  return {
    id,
    name: String(data.name ?? existing?.name ?? id),
    description: String(data.description ?? existing?.description ?? ''),
    classLabels: Array.isArray(data.classLabels)
      ? (data.classLabels as string[])
      : existing?.classLabels ?? [],
    modelType: data.modelType === 'svm' ? 'svm' : 'mlp',
    featureBackbone: data.featureBackbone === 'pixels-784' ? 'pixels-784' : 'quickdraw-512',
    weights,
    svmData,
    perClassMetrics,
    overallAccuracy:
      typeof data.overallAccuracy === 'number' ? data.overallAccuracy : existing?.overallAccuracy,
    packName: typeof data.packName === 'string' ? data.packName : existing?.packName,
    createdAt: String(data.createdAt ?? existing?.createdAt ?? new Date().toISOString()),
    updatedAt: String(data.updatedAt ?? existing?.updatedAt ?? new Date().toISOString()),
    syncedToCloud: collectionPath === 'shared_models',
    isActive: false,
  };
}

/**
 * Pulls published models, custom sigils, and the universal published model pointer
 * (`/app_config/ml_state`) from Firestore across ALL deployments.
 * Skips re-downloading chunk payloads for models whose local `updatedAt` already matches Firestore.
 */
export async function pullCloudAdminRecords(options?: {
  pushLocal?: boolean;
}): Promise<{
  modelsPulled: number;
  sigilsPulled: number;
  publishedModelId: string | null;
  modelsPushed: number;
  sigilsPushed: number;
  error?: string;
}> {
  if (cloudPullPromise && !options?.pushLocal) {
    return cloudPullPromise;
  }

  const run = async () => {
    await initAdminModelsStore();
    const uid = auth.currentUser?.uid ?? null;

    let modelsPulled = 0;
    let sigilsPulled = 0;
    let modelsPushed = 0;
    let sigilsPushed = 0;
    let error: string | undefined;

    const mergedModels = new Map(state.models.map((m) => [m.id, m]));
    const mergedSigils = new Map(state.customSigils.map((s) => [s.id, s]));
    const cloudModelIds = new Set<string>();
    const cloudSigilUpdatedAt = new Map<string, string>();
    let nextPublishedId: string | null = state.publishedModelId;
    let hasCloudMlState = false;
    let modelsToPersist: SavedModel[] = [];
    let sigilsToPersist: CustomSigilRecord[] = [];

    try {
      // 1. Read universally published model ID + shared catalogs in parallel
      const [mlStateResult, sharedModelsSnap, sharedSigilsSnap] = await Promise.all([
        getDoc(doc(db, 'app_config', 'ml_state')).catch((err) => {
          logFirestoreIssue(err, OperationType.GET, 'app_config/ml_state');
          return null;
        }),
        getDocs(
          query(
            collection(db, 'shared_models'),
            where('isPublic', '==', true),
            limit(SHARED_MODELS_LIST_LIMIT),
          ),
        ),
        getDocs(query(collection(db, 'shared_sigils'), where('isPublic', '==', true), limit(100))),
      ]);

      if (mlStateResult?.exists()) {
        hasCloudMlState = true;
        const rawActive = mlStateResult.data().activeModelId;
        nextPublishedId =
          typeof rawActive === 'string' && rawActive.trim().length > 0 ? rawActive.trim() : null;
      }

      // 2. Reconcile shared models — skip downloading chunks when local copy is already up-to-date
      for (const d of sharedModelsSnap.docs) {
        const data = d.data() as Record<string, unknown>;
        const id = String(data.id ?? d.id);
        cloudModelIds.add(id);
        const existing = mergedModels.get(id);
        const cloudUpdatedAt = String(data.updatedAt ?? '');
        const existingHasWeights = Boolean(existing && hasModelPayload(existing));
        const localMatchesCloud =
          Boolean(existing) &&
          existingHasWeights &&
          existing!.syncedToCloud === true &&
          cloudUpdatedAt.length > 0 &&
          existing!.updatedAt === cloudUpdatedAt;

        if (localMatchesCloud) {
          continue;
        }

        // Only skip chunk download if local copy is strictly newer (pending local push).
        if (
          existing &&
          existingHasWeights &&
          cloudUpdatedAt.length > 0 &&
          existing.updatedAt > cloudUpdatedAt
        ) {
          continue;
        }

        const next = await parseModelDoc('shared_models', id, data, existing);
        const nextHasWeights = hasModelPayload(next);
        if (
          !existing ||
          next.updatedAt >= existing.updatedAt ||
          (!existingHasWeights && nextHasWeights) ||
          !existing.syncedToCloud
        ) {
          mergedModels.set(id, next);
          modelsToPersist.push(next);
          modelsPulled++;
        }
      }

      // Reconcile stale `syncedToCloud: true` flags if the remote list wasn't truncated
      if (sharedModelsSnap.docs.length < SHARED_MODELS_LIST_LIMIT) {
        for (const [id, model] of mergedModels.entries()) {
          if (model.syncedToCloud && !cloudModelIds.has(sanitizeDocId(id))) {
            const demoted: SavedModel = { ...model, syncedToCloud: false };
            mergedModels.set(id, demoted);
            modelsToPersist.push(demoted);
          }
        }
      }

      // 3. Pull shared custom sigils (`/shared_sigils`)
      for (const d of sharedSigilsSnap.docs) {
        const data = d.data() as Record<string, unknown>;
        const id = String(data.id ?? d.id);
        const docId = sanitizeDocId(id);
        const cloudUpdatedAt = String(data.updatedAt ?? '');
        cloudSigilUpdatedAt.set(docId, cloudUpdatedAt);
        syncedSigilUpdatedAt.set(docId, cloudUpdatedAt);
        const existing = mergedSigils.get(id);
        if (existing && cloudUpdatedAt && existing.updatedAt === cloudUpdatedAt) {
          continue;
        }
        const next = parseSigilDoc(id, data, existing);
        if (!existing || next.updatedAt >= existing.updatedAt) {
          mergedSigils.set(id, next);
          sigilsToPersist.push(next);
          sigilsPulled++;
        }
      }

      // 4. For signed-in admins requesting explicit sync, migrate legacy `/players/{uid}`
      //    and upload only missing/newer local library entries.
      if (uid && options?.pushLocal) {
        try {
          const [legacyModelsSnap, legacySigilsSnap] = await Promise.all([
            getDocs(query(collection(db, 'players', uid, 'models'), limit(50))),
            getDocs(query(collection(db, 'players', uid, 'sigils'), limit(100))),
          ]);
          for (const d of legacyModelsSnap.docs) {
            const data = d.data() as Record<string, unknown>;
            const id = String(data.id ?? d.id);
            const existing = mergedModels.get(id);
            if (existing && hasModelPayload(existing)) continue;
            const next = await parseModelDoc('players', id, data, existing);
            if (!existing || (hasModelPayload(next) && !existing.weights && !existing.svmData)) {
              mergedModels.set(id, next);
              modelsToPersist.push(next);
            }
          }
          for (const d of legacySigilsSnap.docs) {
            const data = d.data() as Record<string, unknown>;
            const id = String(data.id ?? d.id);
            if (!mergedSigils.has(id)) {
              const next = parseSigilDoc(id, data, undefined);
              mergedSigils.set(id, next);
              sigilsToPersist.push(next);
            }
          }
        } catch {
          // Ignore legacy read errors if user isn't owner/admin
        }

        for (const sigil of Array.from(mergedSigils.values())) {
          const docId = sanitizeDocId(sigil.id);
          const remoteUpdatedAt = cloudSigilUpdatedAt.get(docId);
          if (remoteUpdatedAt !== undefined && remoteUpdatedAt >= sigil.updatedAt) {
            continue;
          }
          const synced = await syncSigilToFirestore(sigil);
          if (synced.ok) sigilsPushed++;
          else if (!error) error = synced.error;
        }

        for (const model of Array.from(mergedModels.values())) {
          if (!model.syncedToCloud && hasModelPayload(model)) {
            const synced = await syncModelToFirestore(model);
            if (synced.ok) {
              const updated: SavedModel = {
                ...model,
                createdAt: synced.createdAt ?? model.createdAt,
                syncedToCloud: true,
              };
              mergedModels.set(model.id, updated);
              modelsToPersist.push(updated);
              modelsPushed++;
            } else if (!error) {
              error = synced.error;
            }
          }
        }
      }

      if (modelsToPersist.length > 0) {
        // Deduplicate by id keeping latest entry
        const dedup = new Map(modelsToPersist.map((m) => [m.id, m]));
        await idbPutBatch(STORE_MODELS, Array.from(dedup.values()));
      }
      if (sigilsToPersist.length > 0) {
        const dedup = new Map(sigilsToPersist.map((s) => [s.id, s]));
        await idbPutBatch(STORE_SIGILS, Array.from(dedup.values()));
      }

      if (hasCloudMlState) {
        if (nextPublishedId) {
          await idbPut(STORE_META, nextPublishedId, META_PUBLISHED_MODEL_KEY);
        } else {
          await idbDelete(STORE_META, META_PUBLISHED_MODEL_KEY);
        }
      }

      const sortedModels = Array.from(mergedModels.values()).sort((a, b) =>
        (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
      );
      rebuildState({
        models: sortedModels,
        publishedModelId: nextPublishedId,
        customSigils: Array.from(mergedSigils.values()),
      });
      emit();
    } catch (err) {
      error = logFirestoreIssue(err, OperationType.LIST, 'shared_models');
    }

    return {
      modelsPulled,
      sigilsPulled,
      publishedModelId: nextPublishedId,
      modelsPushed,
      sigilsPushed,
      error,
    };
  };

  const promise = run().finally(() => {
    if (cloudPullPromise === promise) {
      cloudPullPromise = null;
    }
  });
  if (!options?.pushLocal) {
    cloudPullPromise = promise;
  }
  return promise;
}

/**
 * Listens for universal model publish changes on `/app_config/ml_state`.
 * Clients without a local override switch immediately to the newly published model;
 * clients with an explicit local override update `publishedModelId` in UI while keeping their local test model.
 */
export function subscribeGlobalActiveModel(
  onEffectiveModelResolved?: (effectiveModel: SavedModel | null) => void,
): () => void {
  const docRef = doc(db, 'app_config', 'ml_state');
  let initialSnapshot = true;
  return onSnapshot(
    docRef,
    (snap) => {
      if (!snap.exists()) {
        initialSnapshot = false;
        return;
      }
      const raw = snap.data().activeModelId;
      const cloudPublishedId =
        typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : null;
      const needsModelDownload =
        Boolean(cloudPublishedId) && !state.models.some((m) => m.id === cloudPublishedId);
      const changed = cloudPublishedId !== state.publishedModelId;

      if (initialSnapshot && !changed && !needsModelDownload) {
        initialSnapshot = false;
        return;
      }
      initialSnapshot = false;

      if (needsModelDownload) {
        void pullCloudAdminRecords().then(() => {
          const effModel = state.activeModelId
            ? state.models.find((m) => m.id === state.activeModelId) ?? null
            : null;
          onEffectiveModelResolved?.(effModel);
        });
        return;
      }

      if (changed) {
        void (async () => {
          await initAdminModelsStore();
          if (cloudPublishedId) {
            await idbPut(STORE_META, cloudPublishedId, META_PUBLISHED_MODEL_KEY);
          } else {
            await idbDelete(STORE_META, META_PUBLISHED_MODEL_KEY);
          }
          rebuildState({ publishedModelId: cloudPublishedId });
          emit();
          const effModel = state.activeModelId
            ? state.models.find((m) => m.id === state.activeModelId) ?? null
            : null;
          onEffectiveModelResolved?.(effModel);
        })();
      }
    },
    (error) => {
      logFirestoreIssue(error, OperationType.GET, 'app_config/ml_state');
    },
  );
}

export async function saveModelToStore(model: SavedModel): Promise<SavedModel> {
  await initAdminModelsStore();
  const now = new Date().toISOString();
  const normalized: SavedModel = {
    ...model,
    id: sanitizeDocId(model.id),
    createdAt: model.createdAt || now,
    updatedAt: now,
  };

  await idbPut(STORE_MODELS, normalized);
  const synced = await syncModelToFirestore(normalized);
  const finalModel: SavedModel = {
    ...normalized,
    createdAt: synced.createdAt ?? normalized.createdAt,
    syncedToCloud: synced.ok,
  };
  await idbPut(STORE_MODELS, finalModel);

  const others = state.models.filter((m) => m.id !== finalModel.id);
  const nextModels = [finalModel, ...others].sort((a, b) =>
    (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
  );
  rebuildState({ models: nextModels });
  emit();
  return finalModel;
}

export async function updateModelMetaInStore(
  modelId: string,
  patch: Partial<Pick<SavedModel, 'name' | 'description'>>,
): Promise<SavedModel | null> {
  await initAdminModelsStore();
  const existing = state.models.find((m) => m.id === modelId);
  if (!existing) return null;
  const now = new Date().toISOString();
  const updatedLocal: SavedModel = {
    ...existing,
    id: sanitizeDocId(existing.id),
    name: patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
    description: patch.description !== undefined ? patch.description : existing.description,
    updatedAt: now,
  };

  await idbPut(STORE_MODELS, updatedLocal);
  const synced = await syncModelToFirestore(updatedLocal, {
    metadataOnly: Boolean(existing.syncedToCloud),
  });
  const finalModel: SavedModel = {
    ...updatedLocal,
    createdAt: synced.createdAt ?? updatedLocal.createdAt,
    syncedToCloud: synced.ok,
  };
  await idbPut(STORE_MODELS, finalModel);

  const others = state.models.filter((m) => m.id !== finalModel.id);
  const nextModels = [finalModel, ...others].sort((a, b) =>
    (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
  );
  rebuildState({ models: nextModels });
  emit();
  return finalModel;
}

export async function deleteModelFromStore(modelId: string): Promise<void> {
  await initAdminModelsStore();
  const docId = sanitizeDocId(modelId);
  await idbDelete(STORE_MODELS, modelId);
  const uid = auth.currentUser?.uid;
  if (uid) {
    try {
      await deleteModelChunks(docId);
      await deleteDoc(doc(db, 'shared_models', docId));
    } catch (err) {
      logFirestoreIssue(err, OperationType.DELETE, `shared_models/${docId}`);
    }
    try {
      await deleteDoc(doc(db, 'players', uid, 'models', docId));
    } catch {
      // Ignore legacy cleanup error
    }
  }
  if (localOverrideState === modelId) {
    localOverrideState = undefined;
    await idbDelete(STORE_META, META_LOCAL_OVERRIDE_KEY);
  }
  let nextPublished = state.publishedModelId;
  if (state.publishedModelId === modelId) {
    nextPublished = null;
    await idbDelete(STORE_META, META_PUBLISHED_MODEL_KEY);
    if (uid) {
      void syncPublishedModelIdToFirestore(null);
    }
  }
  rebuildState({
    models: state.models.filter((m) => m.id !== modelId),
    publishedModelId: nextPublished,
  });
  emit();
}

/**
 * Local-only activation for THIS browser/client only (stored in IndexedDB).
 * Does NOT affect other clients, deployments, or online server recognition.
 */
export async function setActiveModelIdInStore(modelId: string | null): Promise<SavedModel | null> {
  await initAdminModelsStore();
  if (modelId === null) {
    localOverrideState = null;
    await idbPut(STORE_META, LOCAL_BUILTIN_SENTINEL, META_LOCAL_OVERRIDE_KEY);
    rebuildState({});
    emit();
    return null;
  }

  const found = state.models.find((m) => m.id === modelId) ?? null;
  if (!found) return null;

  localOverrideState = found.id;
  await idbPut(STORE_META, found.id, META_LOCAL_OVERRIDE_KEY);
  rebuildState({});
  emit();
  return found;
}

/**
 * Clears this browser's local override so this client goes back to following
 * the globally published online model (`publishedModelId`).
 */
export async function clearLocalModelOverrideInStore(): Promise<SavedModel | null> {
  await initAdminModelsStore();
  localOverrideState = undefined;
  await idbDelete(STORE_META, META_LOCAL_OVERRIDE_KEY);
  rebuildState({});
  emit();
  return state.activeModelId
    ? state.models.find((m) => m.id === state.activeModelId) ?? null
    : null;
}

/**
 * Universally publishes a model (or built-in default when `modelId === null`) to Firestore
 * (`/shared_models` + `/app_config/ml_state`) so all web deployments, players, and the online
 * multiplayer server switch to it.
 */
export async function publishModelGloballyInStore(modelId: string | null): Promise<{
  model: SavedModel | null;
  cloudSynced: boolean;
  cloudError?: string;
}> {
  await initAdminModelsStore();

  const authCheck = requireVerifiedAdminAuth('publish a model universally');
  if ('error' in authCheck) {
    return { model: null, cloudSynced: false, cloudError: authCheck.error };
  }

  // Sync only dirty/unsynced custom sigils so unchanged sigils aren't rewritten on every publish.
  for (const sigil of state.customSigils) {
    const sigilDocId = sanitizeDocId(sigil.id);
    const sigilUpdatedAt = (sigil.updatedAt || '').slice(0, 64);
    if (sigilUpdatedAt && syncedSigilUpdatedAt.get(sigilDocId) === sigilUpdatedAt) {
      continue;
    }
    const sigilRes = await syncSigilToFirestore(sigil);
    if (!sigilRes.ok) {
      return { model: null, cloudSynced: false, cloudError: sigilRes.error };
    }
  }

  if (modelId === null) {
    const pubRes = await syncPublishedModelIdToFirestore(null);
    if (!pubRes.ok) {
      return { model: null, cloudSynced: false, cloudError: pubRes.error };
    }
    await idbDelete(STORE_META, META_PUBLISHED_MODEL_KEY);
    if (localOverrideState === null) {
      localOverrideState = undefined;
      await idbDelete(STORE_META, META_LOCAL_OVERRIDE_KEY);
    }
    rebuildState({ publishedModelId: null });
    emit();
    return { model: null, cloudSynced: true };
  }

  let found = state.models.find((m) => m.id === modelId) ?? null;
  if (!found) {
    return { model: null, cloudSynced: false, cloudError: 'Model not found.' };
  }

  const docId = sanitizeDocId(found.id);
  const modelRef = doc(db, 'shared_models', docId);
  let remoteData: Record<string, unknown> | null = null;
  try {
    const remoteSnap = await getDoc(modelRef);
    if (remoteSnap.exists()) {
      remoteData = remoteSnap.data() as Record<string, unknown>;
    }
  } catch (err) {
    const msg = logFirestoreIssue(err, OperationType.GET, `shared_models/${docId}`);
    return { model: found, cloudSynced: false, cloudError: `shared_models/${docId}: ${msg}` };
  }

  const remoteHasPayload = Boolean(
    remoteData &&
      remoteData.payloadStoredInCloud === true &&
      ((typeof remoteData.payloadJson === 'string' && remoteData.payloadJson.length > 0) ||
        (typeof remoteData.chunkCount === 'number' && remoteData.chunkCount > 0)),
  );
  const remoteMatchesLocal = Boolean(
    remoteData &&
      remoteHasPayload &&
      found.syncedToCloud &&
      String(remoteData.updatedAt ?? '') === found.updatedAt,
  );

  // Always upload if the remote doc is missing (stale local syncedToCloud flag),
  // lacks payload, or differs from the local version.
  if (!remoteMatchesLocal) {
    const pushRes = await syncModelToFirestore(found, { existingRemoteData: remoteData });
    if (!pushRes.ok) {
      if (found.syncedToCloud && !remoteData) {
        found = { ...found, syncedToCloud: false };
        await idbPut(STORE_MODELS, found);
        rebuildState({
          models: state.models.map((m) => (m.id === found!.id ? found! : m)),
        });
        emit();
      }
      return { model: found, cloudSynced: false, cloudError: pushRes.error };
    }
    found = {
      ...found,
      id: docId,
      createdAt: pushRes.createdAt ?? found.createdAt,
      syncedToCloud: true,
    };
    await idbPut(STORE_MODELS, found);
  } else if (
    remoteData &&
    typeof remoteData.createdAt === 'string' &&
    remoteData.createdAt !== found.createdAt
  ) {
    found = { ...found, createdAt: remoteData.createdAt, syncedToCloud: true };
    await idbPut(STORE_MODELS, found);
  }

  const pubRes = await syncPublishedModelIdToFirestore(docId);
  if (!pubRes.ok) {
    return { model: found, cloudSynced: false, cloudError: pubRes.error };
  }

  await idbPut(STORE_META, docId, META_PUBLISHED_MODEL_KEY);
  if (localOverrideState === found.id || localOverrideState === docId) {
    localOverrideState = undefined;
    await idbDelete(STORE_META, META_LOCAL_OVERRIDE_KEY);
  }

  const updatedModels = state.models.map((m) => (m.id === modelId || m.id === docId ? found! : m));
  rebuildState({ models: updatedModels, publishedModelId: docId });
  emit();
  return { model: found, cloudSynced: true };
}

export async function upsertCustomSigilsInStore(
  sigils: CustomSigilRecord[],
): Promise<CustomSigilRecord[]> {
  await initAdminModelsStore();
  const map = new Map(state.customSigils.map((s) => [s.id, s]));
  const toPersist: CustomSigilRecord[] = [];
  for (const sigil of sigils) {
    const now = new Date().toISOString();
    const record: CustomSigilRecord = {
      ...sigil,
      createdAt: sigil.createdAt || now,
      updatedAt: now,
    };
    toPersist.push(record);
    void syncSigilToFirestore(record);
    map.set(record.id, record);
  }
  await idbPutBatch(STORE_SIGILS, toPersist);
  const nextSigils = Array.from(map.values());
  rebuildState({ customSigils: nextSigils });
  emit();
  return nextSigils;
}

export async function deleteCustomSigilFromStore(sigilId: string): Promise<void> {
  await initAdminModelsStore();
  const docId = sanitizeDocId(sigilId);
  await idbDelete(STORE_SIGILS, sigilId);
  syncedSigilUpdatedAt.delete(docId);
  const uid = auth.currentUser?.uid;
  if (uid) {
    try {
      await deleteDoc(doc(db, 'shared_sigils', docId));
    } catch (err) {
      logFirestoreIssue(err, OperationType.DELETE, `shared_sigils/${docId}`);
    }
    try {
      await deleteDoc(doc(db, 'players', uid, 'sigils', docId));
    } catch {
      // Ignore legacy cleanup error
    }
  }
  rebuildState({
    customSigils: state.customSigils.filter((s) => s.id !== sigilId),
  });
  emit();
}

export async function importExemplarsToStore(
  payload: ExemplarsBatchPayload,
  targetModelId?: string | null,
): Promise<{ imported: number; labels: string[] }> {
  await initAdminModelsStore();
  const existing = await idbGetAll<TrainingExampleRecord>(STORE_EXEMPLARS);
  const now = new Date().toISOString();
  const newRecords: TrainingExampleRecord[] = [];
  const labels: string[] = [];

  for (const [label, items] of Object.entries(payload)) {
    if (!Array.isArray(items) || items.length === 0) continue;
    labels.push(label);
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || !Array.isArray(item.vec)) continue;
      const id = `${sanitizeDocId(label)}-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;
      newRecords.push({
        id,
        label,
        vec: item.vec,
        thumb: typeof item.thumb === 'string' ? item.thumb : '',
        modelIds: targetModelId ? [targetModelId] : [],
        createdAt: now,
      });
    }
  }

  await idbPutBatch(STORE_EXEMPLARS, newRecords);
  const combined = existing.concat(newRecords);

  rebuildState({
    exemplarCountsByLabel: buildExemplarCounts(combined),
    totalExemplars: combined.length,
  });
  emit();
  return { imported: newRecords.length, labels };
}

export function exportModelJson(model: SavedModel): string {
  if (model.modelType === 'svm' && model.svmData) {
    return JSON.stringify(
      {
        ...model.svmData,
        name: model.name,
        description: model.description,
        featureBackbone: model.featureBackbone ?? 'quickdraw-512',
      },
      null,
      2,
    );
  }
  return JSON.stringify(
    {
      name: model.name,
      description: model.description,
      classLabels: model.classLabels,
      featureBackbone: model.featureBackbone ?? 'quickdraw-512',
      weights: model.weights ?? [],
    },
    null,
    2,
  );
}
