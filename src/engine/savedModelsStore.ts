import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  setDoc,
} from 'firebase/firestore';
import { auth, db } from '../services/firebase';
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
const META_ACTIVE_MODEL_KEY = 'activeModelId';

const MAX_FIRESTORE_JSON_BYTES = 850_000;

function openAdminDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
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
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const database = await openAdminDb();
  try {
    return await new Promise<T[]>((resolve, reject) => {
      const tx = database.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  } finally {
    database.close();
  }
}

async function idbPut<T>(storeName: string, value: T, key?: IDBValidKey): Promise<void> {
  const database = await openAdminDb();
  try {
    await new Promise<void>((resolve, reject) => {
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
  } finally {
    database.close();
  }
}

async function idbDelete(storeName: string, key: IDBValidKey): Promise<void> {
  const database = await openAdminDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    database.close();
  }
}

async function idbGetMeta<T>(key: string): Promise<T | null> {
  const database = await openAdminDb();
  try {
    return await new Promise<T | null>((resolve, reject) => {
      const tx = database.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } finally {
    database.close();
  }
}

function sanitizeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return (cleaned || `item-${Date.now()}`).slice(0, 120);
}

function estimateJsonBytes(val: unknown): number {
  try {
    return new Blob([JSON.stringify(val)]).size;
  } catch {
    return Infinity;
  }
}

export interface AdminModelsSnapshot {
  models: SavedModel[];
  activeModelId: string | null;
  customSigils: CustomSigilRecord[];
  exemplarCountsByLabel: Record<string, number>;
  totalExemplars: number;
  loaded: boolean;
}

type Listener = (snap: AdminModelsSnapshot) => void;

const listeners = new Set<Listener>();

let state: AdminModelsSnapshot = {
  models: [],
  activeModelId: null,
  customSigils: [],
  exemplarCountsByLabel: {},
  totalExemplars: 0,
  loaded: false,
};

let initPromise: Promise<AdminModelsSnapshot> | null = null;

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
      const [models, sigils, exemplars, activeModelId] = await Promise.all([
        idbGetAll<SavedModel>(STORE_MODELS),
        idbGetAll<CustomSigilRecord>(STORE_SIGILS),
        idbGetAll<TrainingExampleRecord>(STORE_EXEMPLARS),
        idbGetMeta<string>(META_ACTIVE_MODEL_KEY),
      ]);

      models.sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));

      state = {
        models: models.map((m) => ({ ...m, isActive: m.id === activeModelId })),
        activeModelId: activeModelId ?? null,
        customSigils: sigils,
        exemplarCountsByLabel: buildExemplarCounts(exemplars),
        totalExemplars: exemplars.length,
        loaded: true,
      };
    } catch {
      state = { ...state, loaded: true };
    }
    emit();
    return state;
  })();
  return initPromise;
}

/**
 * Syncs compact model metadata (plus payload if under Firestore's safe doc limit)
 * to the authenticated user's Firestore subcollection `/players/{uid}/models/{modelId}`.
 */
async function syncModelToFirestore(model: SavedModel): Promise<boolean> {
  const uid = auth.currentUser?.uid;
  if (!uid) return false;
  const docId = sanitizeDocId(model.id);

  // Store metadata always; include full payload JSON string only if compact enough for Firestore 1MB cap.
  const fullPayload = {
    weights: model.weights ?? null,
    svmData: model.svmData ?? null,
  };
  const payloadStr = JSON.stringify(fullPayload);
  const canEmbedPayload = estimateJsonBytes(payloadStr) <= MAX_FIRESTORE_JSON_BYTES;

  const metricsStr = model.perClassMetrics ? JSON.stringify(model.perClassMetrics) : '[]';
  const safeMetricsStr = estimateJsonBytes(metricsStr) <= 80_000 ? metricsStr : '[]';

  try {
    await setDoc(doc(db, 'players', uid, 'models', docId), {
      id: docId,
      ownerUid: uid,
      name: model.name.slice(0, 120),
      description: (model.description || '').slice(0, 400),
      modelType: model.modelType ?? 'mlp',
      featureBackbone: model.featureBackbone ?? 'quickdraw-512',
      classLabels: model.classLabels.slice(0, 120),
      overallAccuracy:
        typeof model.overallAccuracy === 'number' && Number.isFinite(model.overallAccuracy)
          ? model.overallAccuracy
          : 0,
      packName: (model.packName || '').slice(0, 120),
      perClassMetricsJson: safeMetricsStr,
      payloadJson: canEmbedPayload ? payloadStr : '',
      payloadStoredInCloud: canEmbedPayload,
      createdAt: model.createdAt,
      updatedAt: model.updatedAt,
    });
    return true;
  } catch (err) {
    console.warn('[SavedModelsStore] Cloud model sync skipped/failed:', err);
    return false;
  }
}

async function syncSigilToFirestore(sigil: CustomSigilRecord): Promise<boolean> {
  const uid = auth.currentUser?.uid;
  if (!uid) return false;
  const docId = sanitizeDocId(sigil.id);
  const strokesJson = sigil.canonicalStrokes ? JSON.stringify(sigil.canonicalStrokes) : '';
  const safeStrokesJson = estimateJsonBytes(strokesJson) <= 80_000 ? strokesJson : '';
  const safeThumb =
    sigil.thumbnailDataUrl && sigil.thumbnailDataUrl.length <= 80_000
      ? sigil.thumbnailDataUrl
      : '';

  try {
    await setDoc(doc(db, 'players', uid, 'sigils', docId), {
      id: docId,
      ownerUid: uid,
      systemKey: sigil.systemKey.slice(0, 120),
      label: sigil.label.slice(0, 80),
      role: sigil.role,
      rotationPolicy: sigil.rotationPolicy,
      elementId: sigil.elementId,
      baseHitDamage: sigil.baseHitDamage,
      damageCategory: sigil.damageCategory,
      elementColor: sigil.elementColor.slice(0, 24),
      statusEffect: sigil.statusEffect ?? '',
      hitDamageMultiplier: sigil.hitDamageMultiplier,
      tickDamageMultiplier: sigil.tickDamageMultiplier,
      durationMultiplier: sigil.durationMultiplier,
      intervalMultiplier: sigil.intervalMultiplier,
      penetrationCount: Number.isFinite(sigil.penetrationCount) ? sigil.penetrationCount : 999,
      stabilityBonus: sigil.stabilityBonus,
      canonicalStrokesJson: safeStrokesJson,
      thumbnailDataUrl: safeThumb,
      description: (sigil.description || '').slice(0, 300),
      createdAt: sigil.createdAt,
      updatedAt: sigil.updatedAt,
    });
    return true;
  } catch (err) {
    console.warn('[SavedModelsStore] Cloud sigil sync skipped/failed:', err);
    return false;
  }
}

export async function pullCloudAdminRecords(): Promise<{
  modelsPulled: number;
  sigilsPulled: number;
}> {
  await initAdminModelsStore();
  const uid = auth.currentUser?.uid;
  if (!uid) return { modelsPulled: 0, sigilsPulled: 0 };

  let modelsPulled = 0;
  let sigilsPulled = 0;

  try {
    const modelsSnap = await getDocs(
      query(collection(db, 'players', uid, 'models'), limit(50)),
    );
    const mergedModels = new Map(state.models.map((m) => [m.id, m]));

    for (const d of modelsSnap.docs) {
      const data = d.data();
      const id = String(data.id ?? d.id);
      const existing = mergedModels.get(id);
      let weights = existing?.weights;
      let svmData = existing?.svmData;
      if (data.payloadStoredInCloud && typeof data.payloadJson === 'string' && data.payloadJson) {
        try {
          const parsed = JSON.parse(data.payloadJson) as {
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

      const next: SavedModel = {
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
        syncedToCloud: true,
        isActive: id === state.activeModelId,
      };
      if (!existing || next.updatedAt >= existing.updatedAt) {
        mergedModels.set(id, next);
        await idbPut(STORE_MODELS, next);
        modelsPulled++;
      }
    }

    const sigilsSnap = await getDocs(
      query(collection(db, 'players', uid, 'sigils'), limit(100)),
    );
    const mergedSigils = new Map(state.customSigils.map((s) => [s.id, s]));

    for (const d of sigilsSnap.docs) {
      const data = d.data();
      const id = String(data.id ?? d.id);
      const existing = mergedSigils.get(id);
      let canonicalStrokes = existing?.canonicalStrokes;
      if (typeof data.canonicalStrokesJson === 'string' && data.canonicalStrokesJson) {
        try {
          canonicalStrokes = JSON.parse(data.canonicalStrokesJson) as CustomSigilRecord['canonicalStrokes'];
        } catch {
          // Ignore malformed JSON
        }
      }
      const next: CustomSigilRecord = {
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
      if (!existing || next.updatedAt >= existing.updatedAt) {
        mergedSigils.set(id, next);
        await idbPut(STORE_SIGILS, next);
        sigilsPulled++;
      }
    }

    const sortedModels = Array.from(mergedModels.values()).sort((a, b) =>
      (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
    );
    state = {
      ...state,
      models: sortedModels.map((m) => ({ ...m, isActive: m.id === state.activeModelId })),
      customSigils: Array.from(mergedSigils.values()),
    };
    emit();
  } catch (err) {
    console.warn('[SavedModelsStore] Could not pull cloud admin records:', err);
  }

  return { modelsPulled, sigilsPulled };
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
  const finalModel: SavedModel = { ...normalized, syncedToCloud: synced };
  await idbPut(STORE_MODELS, finalModel);

  const others = state.models.filter((m) => m.id !== finalModel.id);
  const nextModels = [{ ...finalModel, isActive: finalModel.id === state.activeModelId }, ...others].sort(
    (a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
  );
  state = { ...state, models: nextModels };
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
  return saveModelToStore({
    ...existing,
    name: patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
    description: patch.description !== undefined ? patch.description : existing.description,
    updatedAt: new Date().toISOString(),
  });
}

export async function deleteModelFromStore(modelId: string): Promise<void> {
  await initAdminModelsStore();
  await idbDelete(STORE_MODELS, modelId);
  const uid = auth.currentUser?.uid;
  if (uid) {
    try {
      await deleteDoc(doc(db, 'players', uid, 'models', sanitizeDocId(modelId)));
    } catch {
      // Ignore cloud delete error
    }
  }
  const nextActive = state.activeModelId === modelId ? null : state.activeModelId;
  if (state.activeModelId === modelId) {
    await idbDelete(STORE_META, META_ACTIVE_MODEL_KEY);
  }
  state = {
    ...state,
    activeModelId: nextActive,
    models: state.models.filter((m) => m.id !== modelId).map((m) => ({
      ...m,
      isActive: m.id === nextActive,
    })),
  };
  emit();
}

export async function setActiveModelIdInStore(modelId: string | null): Promise<SavedModel | null> {
  await initAdminModelsStore();
  if (modelId === null) {
    await idbDelete(STORE_META, META_ACTIVE_MODEL_KEY);
    state = {
      ...state,
      activeModelId: null,
      models: state.models.map((m) => ({ ...m, isActive: false })),
    };
    emit();
    return null;
  }
  const found = state.models.find((m) => m.id === modelId) ?? null;
  if (!found) return null;
  await idbPut(STORE_META, found.id, META_ACTIVE_MODEL_KEY);
  state = {
    ...state,
    activeModelId: found.id,
    models: state.models.map((m) => ({ ...m, isActive: m.id === found.id })),
  };
  emit();
  return found;
}

export async function upsertCustomSigilsInStore(
  sigils: CustomSigilRecord[],
): Promise<CustomSigilRecord[]> {
  await initAdminModelsStore();
  const map = new Map(state.customSigils.map((s) => [s.id, s]));
  for (const sigil of sigils) {
    const now = new Date().toISOString();
    const record: CustomSigilRecord = {
      ...sigil,
      createdAt: sigil.createdAt || now,
      updatedAt: now,
    };
    await idbPut(STORE_SIGILS, record);
    void syncSigilToFirestore(record);
    map.set(record.id, record);
  }
  const nextSigils = Array.from(map.values());
  state = { ...state, customSigils: nextSigils };
  emit();
  return nextSigils;
}

export async function deleteCustomSigilFromStore(sigilId: string): Promise<void> {
  await initAdminModelsStore();
  await idbDelete(STORE_SIGILS, sigilId);
  const uid = auth.currentUser?.uid;
  if (uid) {
    try {
      await deleteDoc(doc(db, 'players', uid, 'sigils', sanitizeDocId(sigilId)));
    } catch {
      // Ignore cloud delete error
    }
  }
  state = {
    ...state,
    customSigils: state.customSigils.filter((s) => s.id !== sigilId),
  };
  emit();
}

export async function importExemplarsToStore(
  payload: ExemplarsBatchPayload,
  targetModelId?: string | null,
): Promise<{ imported: number; labels: string[] }> {
  await initAdminModelsStore();
  const existing = await idbGetAll<TrainingExampleRecord>(STORE_EXEMPLARS);
  const now = new Date().toISOString();
  let imported = 0;
  const labels: string[] = [];

  for (const [label, items] of Object.entries(payload)) {
    if (!Array.isArray(items) || items.length === 0) continue;
    labels.push(label);
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || !Array.isArray(item.vec)) continue;
      const id = `${sanitizeDocId(label)}-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;
      const record: TrainingExampleRecord = {
        id,
        label,
        vec: item.vec,
        thumb: typeof item.thumb === 'string' ? item.thumb : '',
        modelIds: targetModelId ? [targetModelId] : [],
        createdAt: now,
      };
      await idbPut(STORE_EXEMPLARS, record);
      existing.push(record);
      imported++;
    }
  }

  state = {
    ...state,
    exemplarCountsByLabel: buildExemplarCounts(existing),
    totalExemplars: existing.length,
  };
  emit();
  return { imported, labels };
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
