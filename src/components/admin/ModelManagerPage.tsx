import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Cloud,
  Database,
  Download,
  Edit3,
  Eraser,
  FileJson,
  Globe,
  HardDrive,
  Layers,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  registerCanonicalSigilStrokes,
  type GlyphRecognizer,
} from '../../engine/glyphRecognizer';
import {
  buildNewSigilDrafts,
  buildSigilThumbnailDataUrl,
  draftToCustomSigilRecord,
  parseWorkbenchImportJson,
} from '../../engine/modelImport';
import type {
  CustomSigilRecord,
  EditableStatusEffect,
  NewSigilDraft,
  ParsedImportBundle,
  RotationPolicy,
  SavedModel,
} from '../../engine/modelTypes';
import {
  clearLocalModelOverrideInStore,
  deleteCustomSigilFromStore,
  deleteModelFromStore,
  exportModelJson,
  getAdminModelsSnapshot,
  importExemplarsToStore,
  initAdminModelsStore,
  publishModelGloballyInStore,
  pullCloudAdminRecords,
  saveModelToStore,
  setActiveModelIdInStore,
  subscribeAdminModels,
  updateModelMetaInStore,
  upsertCustomSigilsInStore,
  type AdminModelsSnapshot,
} from '../../engine/savedModelsStore';
import {
  BUILT_IN_SIGIL_IDS,
  getAllKnownSigilIds,
  registerCustomSigils,
  SIGIL_TABLE,
} from '../../engine/sigilRegistry';
import type { DamageCategory, SigilRole } from '../../engine/types';

interface ModelManagerPageProps {
  recognizer: GlyphRecognizer;
  signedInUser: { uid: string; email: string | null } | null;
  onBackHome: () => void;
  onOpenAdminConsole?: () => void;
}

type PackHeadChoice = 'mlp' | 'svm' | 'both';
type SortKey = 'newest' | 'name' | 'accuracy' | 'type';

const ROLE_SLOT_HINT: Record<SigilRole, string> = {
  effector: 'Center (C)',
  form: 'Diagonals (NW/NE/SW/SE)',
  position: 'Cardinals (N/E/S/W)',
};

function formatPct(val: number | undefined): string {
  if (val === undefined || !Number.isFinite(val)) return '—';
  const pct = val <= 1 ? val * 100 : val;
  return `${pct.toFixed(1)}%`;
}

function modelTypeLabel(model: SavedModel): string {
  if (model.modelType === 'svm') {
    return `SVM ${model.svmData?.kernel?.toUpperCase() ?? 'RBF'}`;
  }
  return 'MLP';
}

function formatDateShort(iso: string | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function getMissingBuiltinLabels(classLabels: string[]): string[] {
  const trained = new Set(classLabels);
  const missing: string[] = [];
  for (const id of BUILT_IN_SIGIL_IDS) {
    if (!trained.has(id)) {
      missing.push(SIGIL_TABLE[id]?.displayLabel ?? id);
    }
  }
  return missing;
}

export const ModelManagerPage: React.FC<ModelManagerPageProps> = ({
  recognizer,
  signedInUser,
  onBackHome,
  onOpenAdminConsole,
}) => {
  const [snap, setSnap] = useState<AdminModelsSnapshot>(() => getAdminModelsSnapshot());
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [publishingId, setPublishingId] = useState<string | null>(null);

  // Import state
  const [dragActive, setDragActive] = useState(false);
  const [parsedBundle, setParsedBundle] = useState<ParsedImportBundle | null>(null);
  const [modelNameDraft, setModelNameDraft] = useState('');
  const [modelDescDraft, setModelDescDraft] = useState('');
  const [packHeadChoice, setPackHeadChoice] = useState<PackHeadChoice>('both');
  const [activateOnSave, setActivateOnSave] = useState(true);
  const [targetExemplarModelId, setTargetExemplarModelId] = useState<string>('');
  const [sigilDrafts, setSigilDrafts] = useState<NewSigilDraft[]>([]);
  const [savingImport, setSavingImport] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Library state
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('newest');
  const [expandedMetricsId, setExpandedMetricsId] = useState<string | null>(null);
  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Live Test Pad state
  const padCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const [padHasInk, setPadHasInk] = useState(false);
  const [padRoleFilter, setPadRoleFilter] = useState<'all' | SigilRole>('all');
  const [padBusy, setPadBusy] = useState(false);
  const [padResult, setPadResult] = useState<{
    label: string;
    confidence: number;
    alternatives: Array<{ label: string; confidence: number }>;
    source: string;
    modelType: string;
    featureBackbone: string;
    tensorPreviewDataUrl: string;
  } | null>(null);

  const showNotice = useCallback((kind: 'ok' | 'err', text: string) => {
    setNotice({ kind, text });
  }, []);

  useEffect(() => {
    const unsub = subscribeAdminModels(setSnap);
    void initAdminModelsStore().then((loaded) => {
      registerCustomSigils(loaded.customSigils);
      for (const s of loaded.customSigils) {
        registerCanonicalSigilStrokes(s.id, s.canonicalStrokes);
      }
      if (loaded.activeModelId) {
        const active = loaded.models.find((m) => m.id === loaded.activeModelId) ?? null;
        if (active) recognizer.setActiveModel(active);
      }
    });
    return unsub;
  }, [recognizer]);

  // Clear white pad on mount
  const clearPad = useCallback(() => {
    const canvas = padCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setPadHasInk(false);
    setPadResult(null);
  }, []);

  useEffect(() => {
    clearPad();
  }, [clearPad]);

  const handleCloudSync = async () => {
    setSyncingCloud(true);
    try {
      const res = await pullCloudAdminRecords({ pushLocal: Boolean(signedInUser) });
      const latest = getAdminModelsSnapshot();
      registerCustomSigils(latest.customSigils);
      for (const s of latest.customSigils) {
        registerCanonicalSigilStrokes(s.id, s.canonicalStrokes);
      }
      const nextActive = latest.activeModelId
        ? latest.models.find((m) => m.id === latest.activeModelId) ?? null
        : null;
      recognizer.setActiveModel(nextActive);
      if (res.error) {
        showNotice('err', `Pulled ${res.modelsPulled} model(s), but cloud upload failed: ${res.error}`);
      } else {
        showNotice(
          'ok',
          signedInUser
            ? `Firestore sync complete (${res.modelsPulled} pulled, ${res.modelsPushed} model(s) & ${res.sigilsPushed} sigil(s) published across deployments).`
            : `Pulled ${res.modelsPulled} shared model(s) from Firestore. Sign in as an admin to publish local changes.`,
        );
      }
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Cloud sync failed.');
    } finally {
      setSyncingCloud(false);
    }
  };

  const handleFileObject = async (file: File) => {
    try {
      const text = await file.text();
      const bundle = parseWorkbenchImportJson(text, file.name);
      setParsedBundle(bundle);
      setModelNameDraft(bundle.projectName);
      setModelDescDraft(bundle.description);
      if (bundle.mlpModel && bundle.svmModel) {
        setPackHeadChoice('both');
      } else if (bundle.svmModel) {
        setPackHeadChoice('svm');
      } else {
        setPackHeadChoice('mlp');
      }
      if (bundle.format !== 'exemplars-batch') {
        const drafts = buildNewSigilDrafts(bundle, getAllKnownSigilIds());
        setSigilDrafts(drafts);
      } else {
        setSigilDrafts([]);
        setTargetExemplarModelId(snap.activeModelId ?? snap.models[0]?.id ?? '');
      }
      setNotice(null);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Could not parse JSON file.');
    }
  };

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFileObject(file);
  };

  const updateSigilDraft = (idx: number, patch: Partial<NewSigilDraft>) => {
    setSigilDrafts((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next: NewSigilDraft = { ...row, ...patch };
        if (patch.label !== undefined || patch.elementColor !== undefined) {
          next.thumbnailDataUrl = buildSigilThumbnailDataUrl({
            label: next.label,
            color: next.elementColor,
            canonicalStrokes: next.canonicalStrokes,
          });
        }
        return next;
      }),
    );
  };

  const handleCommitImport = async () => {
    if (!parsedBundle) return;
    setSavingImport(true);
    try {
      if (parsedBundle.format === 'exemplars-batch' && parsedBundle.exemplars) {
        const res = await importExemplarsToStore(
          parsedBundle.exemplars,
          targetExemplarModelId || null,
        );
        showNotice(
          'ok',
          `Imported ${res.imported} exemplars across ${res.labels.length} class(es) into IndexedDB.`,
        );
        setParsedBundle(null);
        return;
      }

      // 1. Register any reviewed new sigils into IndexedDB + Firestore + live game registry
      const newRecords: CustomSigilRecord[] = sigilDrafts.map(draftToCustomSigilRecord);
      if (newRecords.length > 0) {
        const allCustom = await upsertCustomSigilsInStore(newRecords);
        registerCustomSigils(allCustom);
        for (const s of newRecords) {
          registerCanonicalSigilStrokes(s.id, s.canonicalStrokes);
        }
      }

      // 2. Save model(s)
      const now = new Date().toISOString();
      const baseSlug = (modelNameDraft.trim() || parsedBundle.projectName || 'model')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const savedList: SavedModel[] = [];

      const shouldSaveMlp =
        Boolean(parsedBundle.mlpModel) &&
        (parsedBundle.format !== 'symbol-pack' ||
          packHeadChoice === 'mlp' ||
          packHeadChoice === 'both' ||
          !parsedBundle.svmModel);

      const shouldSaveSvm =
        Boolean(parsedBundle.svmModel) &&
        (parsedBundle.format !== 'symbol-pack' ||
          packHeadChoice === 'svm' ||
          packHeadChoice === 'both' ||
          !parsedBundle.mlpModel);

      if (shouldSaveMlp && parsedBundle.mlpModel) {
        const mlpSaved = await saveModelToStore({
          id: `${baseSlug}-mlp-${Date.now()}`,
          name:
            shouldSaveSvm && parsedBundle.format === 'symbol-pack'
              ? `${modelNameDraft.trim() || parsedBundle.projectName} (MLP)`
              : modelNameDraft.trim() || parsedBundle.projectName,
          description: modelDescDraft.trim(),
          classLabels: parsedBundle.mlpModel.classLabels,
          modelType: 'mlp',
          featureBackbone: parsedBundle.featureBackbone,
          weights: parsedBundle.mlpModel.weights,
          perClassMetrics: parsedBundle.mlpMetrics,
          overallAccuracy: parsedBundle.mlpOverallAccuracy,
          packName: parsedBundle.format === 'symbol-pack' ? parsedBundle.projectName : undefined,
          createdAt: now,
          updatedAt: now,
        });
        savedList.push(mlpSaved);
      }

      if (shouldSaveSvm && parsedBundle.svmModel) {
        const svmSaved = await saveModelToStore({
          id: `${baseSlug}-svm-${Date.now() + 1}`,
          name:
            shouldSaveMlp && parsedBundle.format === 'symbol-pack'
              ? `${modelNameDraft.trim() || parsedBundle.projectName} (SVM ${parsedBundle.svmModel.kernel.toUpperCase()})`
              : modelNameDraft.trim() || parsedBundle.projectName,
          description: modelDescDraft.trim(),
          classLabels: parsedBundle.svmModel.classLabels,
          modelType: 'svm',
          featureBackbone: parsedBundle.featureBackbone,
          svmData: parsedBundle.svmModel,
          perClassMetrics: parsedBundle.svmMetrics,
          overallAccuracy: parsedBundle.svmOverallAccuracy,
          packName: parsedBundle.format === 'symbol-pack' ? parsedBundle.projectName : undefined,
          createdAt: now,
          updatedAt: now,
        });
        savedList.push(svmSaved);
      }

      if (activateOnSave && savedList.length > 0) {
        const preferred =
          packHeadChoice === 'svm'
            ? savedList.find((m) => m.modelType === 'svm') ?? savedList[0]
            : savedList[0];
        await setActiveModelIdInStore(preferred.id);
        recognizer.setActiveModel(preferred);
      }

      showNotice(
        'ok',
        `Saved ${savedList.length} model(s)${
          newRecords.length > 0 ? ` and registered ${newRecords.length} new sigil(s)` : ''
        }${activateOnSave ? ' and activated locally for this client (click Publish to push live to all users).' : '.'}`,
      );
      setParsedBundle(null);
      setSigilDrafts([]);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to save import.');
    } finally {
      setSavingImport(false);
    }
  };

  const handleActivateModel = async (model: SavedModel | null) => {
    if (!model) {
      await setActiveModelIdInStore(null);
      recognizer.setActiveModel(null);
      showNotice(
        'ok',
        'Switched your local client recognizer to Built-in QuickDraw CNN + 9-Core MLP (other players unchanged).',
      );
      return;
    }
    const activated = await setActiveModelIdInStore(model.id);
    recognizer.setActiveModel(activated ?? model);
    showNotice(
      'ok',
      `Activated "${model.name}" (${modelTypeLabel(model)} · ${model.featureBackbone ?? 'quickdraw-512'}) for this client only (local override).`,
    );
  };

  const handleFollowPublished = async () => {
    const followed = await clearLocalModelOverrideInStore();
    recognizer.setActiveModel(followed);
    showNotice(
      'ok',
      followed
        ? `Local override cleared — now following published model "${followed.name}".`
        : 'Local override cleared — now following published Built-in 9-Core model.',
    );
  };

  const handlePublishModel = async (model: SavedModel | null) => {
    if (!signedInUser) {
      showNotice('err', 'Sign in as an admin to publish a model universally.');
      return;
    }
    const targetId = model ? model.id : '__builtin__';
    setPublishingId(targetId);
    try {
      const res = await publishModelGloballyInStore(model ? model.id : null);
      if (!res.cloudSynced) {
        showNotice(
          'err',
          `Publish failed: ${res.cloudError ?? 'Check admin permissions and try again.'}`,
        );
        return;
      }
      const latest = getAdminModelsSnapshot();
      const effective = latest.activeModelId
        ? latest.models.find((m) => m.id === latest.activeModelId) ?? null
        : null;
      recognizer.setActiveModel(effective);

      if (!model) {
        showNotice(
          'ok',
          'Published Built-in QuickDraw CNN + 9-Core MLP universally across all clients and online multiplayer.',
        );
      } else {
        showNotice(
          'ok',
          `Published "${model.name}" (${modelTypeLabel(model)}) universally across all clients and online multiplayer!`,
        );
      }
    } finally {
      setPublishingId(null);
    }
  };

  const handleSaveEdit = async (modelId: string) => {
    const updated = await updateModelMetaInStore(modelId, { name: editName, description: editDesc });
    if (updated && snap.activeModelId === modelId) {
      recognizer.setActiveModel(updated);
    }
    setEditingModelId(null);
    showNotice('ok', 'Model metadata updated.');
  };

  const handleExportModel = (model: SavedModel) => {
    const json = exportModelJson(model);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const suffix = model.modelType === 'svm' ? `_svm_${model.svmData?.kernel ?? 'rbf'}` : '_glyphmania_model';
    a.download = `${model.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}${suffix}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDeleteModel = async (modelId: string) => {
    const wasActive = snap.activeModelId === modelId;
    await deleteModelFromStore(modelId);
    if (wasActive) {
      recognizer.setActiveModel(null);
    }
    setConfirmDeleteId(null);
    showNotice('ok', 'Model removed.');
  };

  const handleDeleteCustomSigil = async (sigilId: string) => {
    await deleteCustomSigilFromStore(sigilId);
    const latest = getAdminModelsSnapshot();
    registerCustomSigils(latest.customSigils);
    showNotice('ok', `Removed custom sigil "${sigilId}".`);
  };

  const filteredModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = snap.models.filter((m) => {
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        (m.description || '').toLowerCase().includes(q) ||
        m.classLabels.some((l) => l.toLowerCase().includes(q)) ||
        modelTypeLabel(m).toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'accuracy') return (b.overallAccuracy ?? -1) - (a.overallAccuracy ?? -1);
      if (sortBy === 'type') return modelTypeLabel(a).localeCompare(modelTypeLabel(b));
      return (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt);
    });
  }, [snap.models, searchQuery, sortBy]);

  // Live Test Pad pointer handlers
  const getPadPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = padCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePadPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getPadPoint(e);
    lastPtRef.current = pt;
    const ctx = padCanvasRef.current?.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    setPadHasInk(true);
  };

  const handlePadPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const pt = getPadPoint(e);
    const prev = lastPtRef.current;
    const ctx = padCanvasRef.current?.getContext('2d');
    if (ctx && prev) {
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
    }
    lastPtRef.current = pt;
  };

  const runTestPadInference = useCallback(async () => {
    const canvas = padCanvasRef.current;
    if (!canvas || !padHasInk) return;
    setPadBusy(true);
    try {
      const res = await recognizer.recognizeCropCanvas(canvas, {
        role: padRoleFilter === 'all' ? undefined : padRoleFilter,
      });
      setPadResult({
        label: res.label,
        confidence: res.confidence,
        alternatives: res.alternatives,
        source: res.source,
        modelType: res.modelType,
        featureBackbone: res.featureBackbone,
        tensorPreviewDataUrl: res.tensorPreviewDataUrl,
      });
    } finally {
      setPadBusy(false);
    }
  }, [padHasInk, padRoleFilter, recognizer]);

  const handlePadPointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPtRef.current = null;
    void runTestPadInference();
  };

  const activeStatus = recognizer.getStatus();
  const activeCustomModel = snap.models.find((m) => m.id === snap.activeModelId) ?? null;
  const publishedCustomModel = snap.models.find((m) => m.id === snap.publishedModelId) ?? null;

  return (
    <div className="min-h-[100dvh] w-full bg-[#14100c] text-[#1f150d] flex flex-col">
      {/* Header */}
      <header className="w-full border-b-[3px] border-[#8b7257] bg-[#201710] text-[#f3e8d6] px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBackHome}
            aria-label="Back to home"
            className="font-px text-[8px] px-2.5 py-2 border-[3px] border-[#8b7257] bg-[#2a1f15] hover:bg-[#38291c] text-[#f3e8d6] pixel-shadow-sm inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#f4d18b]" />
            <span>Back</span>
          </button>
          <div className="min-w-0">
            <h1 className="font-px text-[11px] sm:text-[14px] text-[#f4d18b] leading-none truncate">
              MODEL MANAGER &amp; IMPORT
            </h1>
            <p className="text-[14px] text-[#cbb89d] leading-none mt-1 truncate">
              Import Symbol Workbench packs, activate MLP / SVM runtimes, and register custom sigils
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onOpenAdminConsole && (
            <button
              type="button"
              onClick={onOpenAdminConsole}
              className="font-px text-[8px] px-2.5 py-2 border-[3px] border-[#c6984b] bg-[#efe0c2] hover:bg-[#e5d2ab] text-[#14100c] pixel-shadow-sm cursor-pointer"
            >
              Admin
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCloudSync()}
            disabled={syncingCloud}
            className="font-px text-[8px] px-2.5 py-2 border-[3px] border-[#8b7257] bg-[#2a1f15] hover:bg-[#38291c] text-[#f3e8d6] pixel-shadow-sm inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#f4d18b] ${syncingCloud ? 'animate-spin' : ''}`} />
            <span>{signedInUser ? 'Sync Firestore' : 'Pull Shared'}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-5 py-4 space-y-4">
        {/* Notice Banner */}
        {notice && (
          <div
            className={`border-[3px] px-3 py-2 flex items-center justify-between gap-2 pixel-shadow-sm ${
              notice.kind === 'ok'
                ? 'border-[#14100c] bg-[#efe0c2] text-[#14100c]'
                : 'border-[#7c2d12] bg-[#fee2e2] text-[#7c2d12]'
            }`}
          >
            <span className="text-[15px] font-semibold">{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="p-1 cursor-pointer hover:opacity-75"
              aria-label="Dismiss notice"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Active Runtime Bar */}
        <section className="border-[3px] border-[#8b7257] bg-[#fbf4e4] pixel-shadow-sm p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="font-px text-[8px] uppercase text-[#6b533b] tracking-wide">
              Your Local Client Recognizer
            </div>
            <div className="text-[18px] font-bold text-[#14100c] flex flex-wrap items-center gap-2">
              <span>{activeCustomModel ? activeCustomModel.name : 'Built-in QuickDraw CNN + 9-Core MLP'}</span>
              <span className="font-px text-[7px] px-2 py-0.5 border-[2px] border-[#14100c] bg-[#14100c] text-[#f4d18b]">
                {activeCustomModel ? modelTypeLabel(activeCustomModel) : 'BUILT-IN MLP'}
              </span>
              <span className="font-px text-[7px] px-2 py-0.5 border-[2px] border-[#8b7257] bg-[#efe0c2] text-[#1f150d]">
                {activeStatus.activeFeatureBackbone}
              </span>
              <span
                className={`font-px text-[7px] px-2 py-0.5 border-[2px] ${
                  snap.hasLocalOverride
                    ? 'border-[#9a3412] bg-[#ffedd5] text-[#9a3412]'
                    : 'border-[#14532d] bg-[#dcfce7] text-[#14532d]'
                }`}
              >
                {snap.hasLocalOverride ? 'LOCAL OVERRIDE' : 'FOLLOWING PUBLISHED'}
              </span>
            </div>
            <div className="text-[13px] text-[#4f3a26] flex flex-wrap items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-[#14532d] shrink-0" />
              <span>Published Online (All Clients &amp; Server):</span>
              <strong className="text-[#14100c]">
                {publishedCustomModel
                  ? `${publishedCustomModel.name} (${modelTypeLabel(publishedCustomModel)})`
                  : 'Built-in QuickDraw CNN + 9-Core MLP'}
              </strong>
            </div>
            {activeCustomModel && getMissingBuiltinLabels(activeCustomModel.classLabels).length > 0 && (
              <div className="text-[12px] text-[#7c2d12]">
                Not trained on built-in sigil(s):{' '}
                <strong>{getMissingBuiltinLabels(activeCustomModel.classLabels).join(', ')}</strong> — freehand drawing
                will map to trained classes (Quick Stamp still casts them).
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-[14px] text-[#4f3a26]">
            <span className="inline-flex items-center gap-1">
              <Database className="w-3.5 h-3.5" /> {snap.models.length} saved
            </span>
            <span className="inline-flex items-center gap-1">
              <Layers className="w-3.5 h-3.5" /> {snap.customSigils.length} custom sigils
            </span>
            <span className="inline-flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" /> {snap.totalExemplars} exemplars
            </span>
            {snap.hasLocalOverride && (
              <button
                type="button"
                onClick={() => void handleFollowPublished()}
                className="font-px text-[7px] px-2 py-1.5 border-[2px] border-[#14532d] bg-[#dcfce7] hover:bg-[#bbf7d0] text-[#14532d] cursor-pointer"
                title="Clear local test override and use whichever model is published online"
              >
                Follow Published
              </button>
            )}
            {activeCustomModel && (
              <button
                type="button"
                onClick={() => void handleActivateModel(null)}
                className="font-px text-[7px] px-2 py-1.5 border-[2px] border-[#14100c] bg-[#efe0c2] hover:bg-[#e5d2ab] text-[#14100c] cursor-pointer"
                title="Switch only this local client to the built-in default model"
              >
                Use Built-in (Local)
              </button>
            )}
            {snap.publishedModelId !== null && (
              <button
                type="button"
                disabled={publishingId !== null}
                onClick={() => void handlePublishModel(null)}
                className="font-px text-[7px] px-2 py-1.5 border-[2px] border-[#14532d] bg-[#14532d] hover:bg-[#166534] text-[#f0fdf4] cursor-pointer disabled:opacity-60"
                title="Revert the universal published model for all clients and online multiplayer back to Built-in"
              >
                {publishingId === '__builtin__' ? 'PUBLISHING…' : 'Publish Built-in'}
              </button>
            )}
          </div>
        </section>

        {/* Top Grid: Import Dropzone + Live Test Pad */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* 1. Import Dropzone & Preview */}
          <section className="lg:col-span-7 border-[3px] border-[#8b7257] bg-[#fbf4e4] pixel-shadow-sm p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-px text-[10px] text-[#14100c] flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5" /> IMPORT SYMBOL WORKBENCH EXPORT
              </h2>
              <span className="text-[13px] text-[#6b533b]">
                .symbolpack.json · MLP · SVM · Exemplars
              </span>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={onDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-[3px] border-dashed px-4 py-6 text-center cursor-pointer transition-colors ${
                dragActive
                  ? 'border-[#14100c] bg-[#efe0c2]'
                  : 'border-[#8b7257] bg-[#f4ebd6] hover:bg-[#efe0c2]'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.symbolpack.json,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFileObject(file);
                  e.target.value = '';
                }}
              />
              <FileJson className="w-7 h-7 mx-auto text-[#4f3a26] mb-1.5" />
              <div className="font-px text-[8px] text-[#14100c]">
                DROP JSON FILE HERE OR CLICK TO BROWSE
              </div>
              <div className="text-[14px] text-[#6b533b] mt-1">
                Auto-detects symbol-pack/v1, SavedModel MLP, Linear/RBF SVM, and Exemplars Batch
              </div>
            </div>

            {parsedBundle && (
              <div className="border-[3px] border-[#14100c] bg-[#f5ecd8] p-3 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-px text-[7px] px-1.5 py-0.5 bg-[#14100c] text-[#f4d18b]">
                        {parsedBundle.format === 'symbol-pack'
                          ? 'SYMBOL PACK v1'
                          : parsedBundle.format === 'mlp-model'
                            ? 'MLP MODEL'
                            : parsedBundle.format === 'svm-model'
                              ? `SVM ${parsedBundle.svmModel?.kernel.toUpperCase() ?? ''}`
                              : 'EXEMPLARS BATCH'}
                      </span>
                      <span className="font-px text-[7px] px-1.5 py-0.5 border border-[#8b7257] bg-[#fbf4e4] text-[#4f3a26]">
                        {parsedBundle.featureBackbone}
                      </span>
                      {parsedBundle.mlpOverallAccuracy !== undefined && (
                        <span className="font-px text-[7px] px-1.5 py-0.5 border border-[#14100c] bg-[#efe0c2] text-[#14100c]">
                          MLP {formatPct(parsedBundle.mlpOverallAccuracy)}
                        </span>
                      )}
                      {parsedBundle.svmOverallAccuracy !== undefined && (
                        <span className="font-px text-[7px] px-1.5 py-0.5 border border-[#14100c] bg-[#efe0c2] text-[#14100c]">
                          SVM {formatPct(parsedBundle.svmOverallAccuracy)}
                        </span>
                      )}
                    </div>
                    <p className="text-[13px] text-[#6b533b] mt-1">{parsedBundle.fileName}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setParsedBundle(null);
                      setSigilDrafts([]);
                    }}
                    className="p-1 border border-[#8b7257] bg-[#fbf4e4] hover:bg-[#efe0c2] cursor-pointer"
                    aria-label="Cancel import"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {parsedBundle.warnings.length > 0 && (
                  <div className="border-[2px] border-[#8b7257] bg-[#fef3c7] px-2.5 py-1.5 text-[13px] text-[#78350f] space-y-0.5">
                    {parsedBundle.warnings.map((w, i) => (
                      <div key={i}>• {w}</div>
                    ))}
                  </div>
                )}

                {parsedBundle.format === 'exemplars-batch' ? (
                  <div className="space-y-2">
                    <div className="text-[15px] text-[#14100c]">
                      Found <strong>{parsedBundle.exemplarCount}</strong> exemplars across{' '}
                      <strong>{parsedBundle.classLabels.length}</strong> classes:{' '}
                      {parsedBundle.classLabels.join(', ')}
                    </div>
                    <label className="block text-[13px] font-semibold text-[#4f3a26]">
                      Associate with saved model (optional)
                      <select
                        value={targetExemplarModelId}
                        onChange={(e) => setTargetExemplarModelId(e.target.value)}
                        className="mt-1 w-full border-[2px] border-[#8b7257] bg-[#fbf4e4] px-2 py-1.5 text-[14px]"
                      >
                        <option value="">Unlinked (global pool)</option>
                        {snap.models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({modelTypeLabel(m)})
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label className="block text-[13px] font-semibold text-[#4f3a26]">
                        Model Name
                        <input
                          type="text"
                          value={modelNameDraft}
                          onChange={(e) => setModelNameDraft(e.target.value)}
                          className="mt-1 w-full border-[2px] border-[#8b7257] bg-[#fbf4e4] px-2 py-1 text-[14px] text-[#14100c]"
                        />
                      </label>
                      <label className="block text-[13px] font-semibold text-[#4f3a26]">
                        Description
                        <input
                          type="text"
                          value={modelDescDraft}
                          onChange={(e) => setModelDescDraft(e.target.value)}
                          className="mt-1 w-full border-[2px] border-[#8b7257] bg-[#fbf4e4] px-2 py-1 text-[14px] text-[#14100c]"
                        />
                      </label>
                    </div>

                    {parsedBundle.mlpModel && parsedBundle.svmModel && (
                      <div className="space-y-1">
                        <div className="font-px text-[7px] text-[#4f3a26]">
                          PACK CONTAINS BOTH HEADS — CHOOSE WHAT TO SAVE:
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {(['both', 'mlp', 'svm'] as PackHeadChoice[]).map((choice) => (
                            <button
                              key={choice}
                              type="button"
                              onClick={() => setPackHeadChoice(choice)}
                              className={`font-px text-[7px] px-2.5 py-1.5 border-[2px] cursor-pointer ${
                                packHeadChoice === choice
                                  ? 'border-[#14100c] bg-[#14100c] text-[#f4d18b]'
                                  : 'border-[#8b7257] bg-[#fbf4e4] text-[#1f150d] hover:bg-[#efe0c2]'
                              }`}
                            >
                              {choice === 'both' ? 'SAVE BOTH' : choice === 'mlp' ? 'MLP ONLY' : 'SVM ONLY'}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Per-symbol metrics breakdown */}
                    {((parsedBundle.mlpMetrics?.length ?? 0) > 0 ||
                      (parsedBundle.svmMetrics?.length ?? 0) > 0) && (
                      <div className="space-y-1">
                        <div className="font-px text-[7px] text-[#4f3a26]">
                          PER-SYMBOL ACCURACY
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {(packHeadChoice === 'svm'
                            ? parsedBundle.svmMetrics ?? parsedBundle.mlpMetrics
                            : parsedBundle.mlpMetrics ?? parsedBundle.svmMetrics
                          )?.map((m) => (
                            <span
                              key={m.id}
                              className="text-[12px] px-1.5 py-0.5 border border-[#8b7257] bg-[#fbf4e4] text-[#14100c]"
                            >
                              {m.label}: <strong>{formatPct(m.accuracy)}</strong>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Editable New Sigils Review Table */}
                    {sigilDrafts.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="font-px text-[8px] text-[#14100c] flex items-center gap-1">
                          <Sparkles className="w-3 h-3" /> NEW SIGILS REVIEW ({sigilDrafts.length})
                        </div>
                        <div className="overflow-x-auto border-[2px] border-[#8b7257] bg-[#fbf4e4]">
                          <table className="w-full text-left text-[13px]">
                            <thead className="bg-[#efe0c2] border-b-[2px] border-[#8b7257] font-px text-[7px] text-[#4f3a26]">
                              <tr>
                                <th className="p-2">Icon</th>
                                <th className="p-2">ID / Label</th>
                                <th className="p-2">Role / Slot</th>
                                <th className="p-2">Rotation</th>
                                <th className="p-2">Color</th>
                                <th className="p-2">Default Stats</th>
                              </tr>
                            </thead>
                            <tbody>
                              {sigilDrafts.map((row, idx) => (
                                <tr key={row.id} className="border-b border-[#d6c3a3] last:border-b-0 align-top">
                                  <td className="p-2">
                                    <img
                                      src={row.thumbnailDataUrl}
                                      alt={row.label}
                                      className="w-10 h-10 border border-[#8b7257] object-contain bg-[#fbf4e4]"
                                    />
                                  </td>
                                  <td className="p-2 min-w-[130px] space-y-1">
                                    <div className="font-mono text-[11px] text-[#6b533b]">{row.id}</div>
                                    <input
                                      type="text"
                                      value={row.label}
                                      onChange={(e) => updateSigilDraft(idx, { label: e.target.value })}
                                      className="w-full border border-[#8b7257] bg-white px-1.5 py-0.5 text-[13px]"
                                    />
                                  </td>
                                  <td className="p-2 min-w-[115px] space-y-1">
                                    <select
                                      value={row.role}
                                      onChange={(e) => {
                                        const role = e.target.value as SigilRole;
                                        updateSigilDraft(idx, {
                                          role,
                                          rotationPolicy:
                                            role === 'position'
                                              ? 'cardinal-4'
                                              : role === 'form'
                                                ? 'diagonal-4'
                                                : 'fixed',
                                        });
                                      }}
                                      className="w-full border border-[#8b7257] bg-white px-1 py-0.5 text-[12px]"
                                    >
                                      <option value="effector">effector</option>
                                      <option value="form">form</option>
                                      <option value="position">position</option>
                                    </select>
                                    <div className="text-[11px] text-[#6b533b]">{ROLE_SLOT_HINT[row.role]}</div>
                                  </td>
                                  <td className="p-2">
                                    <select
                                      value={row.rotationPolicy}
                                      onChange={(e) =>
                                        updateSigilDraft(idx, {
                                          rotationPolicy: e.target.value as RotationPolicy,
                                        })
                                      }
                                      className="border border-[#8b7257] bg-white px-1 py-0.5 text-[12px]"
                                    >
                                      <option value="fixed">fixed</option>
                                      <option value="diagonal-4">diagonal-4</option>
                                      <option value="cardinal-4">cardinal-4</option>
                                    </select>
                                  </td>
                                  <td className="p-2">
                                    <input
                                      type="color"
                                      value={row.elementColor}
                                      onChange={(e) =>
                                        updateSigilDraft(idx, { elementColor: e.target.value })
                                      }
                                      className="w-8 h-7 border border-[#8b7257] cursor-pointer"
                                    />
                                  </td>
                                  <td className="p-2 min-w-[165px]">
                                    {row.role === 'effector' ? (
                                      <div className="space-y-1 text-[12px]">
                                        <div className="flex items-center gap-1">
                                          <span>DMG</span>
                                          <input
                                            type="number"
                                            value={row.baseHitDamage}
                                            onChange={(e) =>
                                              updateSigilDraft(idx, {
                                                baseHitDamage: Number(e.target.value) || 18,
                                              })
                                            }
                                            className="w-14 border border-[#8b7257] bg-white px-1 py-0.5"
                                          />
                                          <select
                                            value={row.damageCategory}
                                            onChange={(e) =>
                                              updateSigilDraft(idx, {
                                                damageCategory: e.target.value as DamageCategory,
                                              })
                                            }
                                            className="border border-[#8b7257] bg-white px-1 py-0.5 text-[11px]"
                                          >
                                            <option value="KINETIC">KINETIC</option>
                                            <option value="THERMAL">THERMAL</option>
                                            <option value="SPIRITUAL">SPIRITUAL</option>
                                          </select>
                                        </div>
                                        <select
                                          value={row.statusEffect ?? ''}
                                          onChange={(e) =>
                                            updateSigilDraft(idx, {
                                              statusEffect: (e.target.value || null) as EditableStatusEffect,
                                            })
                                          }
                                          className="w-full border border-[#8b7257] bg-white px-1 py-0.5 text-[11px]"
                                        >
                                          <option value="">Status: None</option>
                                          <option value="BURNING">BURNING</option>
                                          <option value="SLOWED">SLOWED</option>
                                          <option value="STUNNED">STUNNED</option>
                                          <option value="BLEEDING">BLEEDING</option>
                                        </select>
                                      </div>
                                    ) : row.role === 'form' ? (
                                      <div className="grid grid-cols-2 gap-1 text-[11px]">
                                        <label className="flex items-center gap-1">
                                          Hit×
                                          <input
                                            type="number"
                                            step="0.05"
                                            value={row.hitDamageMultiplier}
                                            onChange={(e) =>
                                              updateSigilDraft(idx, {
                                                hitDamageMultiplier: Number(e.target.value) || 1,
                                              })
                                            }
                                            className="w-11 border border-[#8b7257] bg-white px-1"
                                          />
                                        </label>
                                        <label className="flex items-center gap-1">
                                          Tick×
                                          <input
                                            type="number"
                                            step="0.05"
                                            value={row.tickDamageMultiplier}
                                            onChange={(e) =>
                                              updateSigilDraft(idx, {
                                                tickDamageMultiplier: Number(e.target.value) || 1,
                                              })
                                            }
                                            className="w-11 border border-[#8b7257] bg-white px-1"
                                          />
                                        </label>
                                        <label className="flex items-center gap-1">
                                          Dur×
                                          <input
                                            type="number"
                                            step="0.05"
                                            value={row.durationMultiplier}
                                            onChange={(e) =>
                                              updateSigilDraft(idx, {
                                                durationMultiplier: Number(e.target.value) || 1,
                                              })
                                            }
                                            className="w-11 border border-[#8b7257] bg-white px-1"
                                          />
                                        </label>
                                        <label className="flex items-center gap-1">
                                          Pierce
                                          <input
                                            type="number"
                                            value={row.penetrationCount}
                                            onChange={(e) =>
                                              updateSigilDraft(idx, {
                                                penetrationCount: Number(e.target.value) || 1,
                                              })
                                            }
                                            className="w-10 border border-[#8b7257] bg-white px-1"
                                          />
                                        </label>
                                      </div>
                                    ) : (
                                      <label className="flex items-center gap-1 text-[12px]">
                                        Stability +
                                        <input
                                          type="number"
                                          step="0.5"
                                          value={row.stabilityBonus}
                                          onChange={(e) =>
                                            updateSigilDraft(idx, {
                                              stabilityBonus: Number(e.target.value) || 7.5,
                                            })
                                          }
                                          className="w-14 border border-[#8b7257] bg-white px-1 py-0.5"
                                        />
                                        %
                                      </label>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    <label className="inline-flex items-center gap-2 text-[14px] text-[#14100c] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activateOnSave}
                        onChange={(e) => setActivateOnSave(e.target.checked)}
                      />
                      <span>Activate locally after saving (this client only)</span>
                    </label>
                  </>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={savingImport}
                    onClick={() => void handleCommitImport()}
                    className="font-px text-[8px] px-3 py-2 border-[3px] border-[#14100c] bg-[#14100c] hover:bg-[#2a1f15] text-[#f4d18b] pixel-shadow-sm cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      {savingImport
                        ? 'SAVING…'
                        : parsedBundle.format === 'exemplars-batch'
                          ? 'IMPORT EXEMPLARS'
                          : sigilDrafts.length > 0
                            ? 'REGISTER NEW SIGILS & SAVE'
                            : 'SAVE MODEL'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* 3. Live Test Pad */}
          <section className="lg:col-span-5 border-[3px] border-[#8b7257] bg-[#fbf4e4] pixel-shadow-sm p-3.5 space-y-3 flex flex-col">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-px text-[10px] text-[#14100c]">LIVE TEST PAD</h2>
              <select
                value={padRoleFilter}
                onChange={(e) => setPadRoleFilter(e.target.value as 'all' | SigilRole)}
                className="border-[2px] border-[#8b7257] bg-[#efe0c2] px-1.5 py-0.5 text-[12px] text-[#14100c]"
              >
                <option value="all">All Classes</option>
                <option value="effector">Effector Only</option>
                <option value="form">Form Only</option>
                <option value="position">Position Only</option>
              </select>
            </div>

            <div className="flex items-start gap-3">
              <canvas
                ref={padCanvasRef}
                width={224}
                height={224}
                onPointerDown={handlePadPointerDown}
                onPointerMove={handlePadPointerMove}
                onPointerUp={handlePadPointerUp}
                onPointerCancel={handlePadPointerUp}
                className="w-[180px] h-[180px] sm:w-[210px] sm:h-[210px] border-[3px] border-[#14100c] bg-white touch-none cursor-crosshair shrink-0"
              />
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => void runTestPadInference()}
                    disabled={!padHasInk || padBusy}
                    className="font-px text-[7px] px-2.5 py-2 border-[2px] border-[#14100c] bg-[#14100c] text-[#f4d18b] hover:bg-[#2a1f15] cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1"
                  >
                    <Play className="w-3 h-3" /> {padBusy ? 'READING…' : 'TEST DRAW'}
                  </button>
                  <button
                    type="button"
                    onClick={clearPad}
                    className="font-px text-[7px] px-2.5 py-2 border-[2px] border-[#8b7257] bg-[#efe0c2] hover:bg-[#e5d2ab] text-[#14100c] cursor-pointer inline-flex items-center justify-center gap-1"
                  >
                    <Eraser className="w-3 h-3" /> CLEAR
                  </button>
                </div>

                {padResult?.tensorPreviewDataUrl && (
                  <div className="space-y-1">
                    <div className="font-px text-[6px] text-[#6b533b]">28×28 TENSOR</div>
                    <img
                      src={padResult.tensorPreviewDataUrl}
                      alt="28x28 tensor preview"
                      className="w-16 h-16 border-[2px] border-[#8b7257] bg-white [image-rendering:pixelated]"
                    />
                  </div>
                )}
              </div>
            </div>

            {padResult ? (
              <div className="border-[2px] border-[#14100c] bg-[#efe0c2] p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-px text-[6px] text-[#6b533b]">
                      {padResult.source.toUpperCase()} · {padResult.featureBackbone}
                    </div>
                    <div className="text-[19px] font-bold text-[#14100c] leading-tight">
                      {padResult.label}
                    </div>
                  </div>
                  <div className="font-px text-[12px] text-[#14100c]">
                    {(padResult.confidence * 100).toFixed(1)}%
                  </div>
                </div>
                <div className="w-full h-2.5 border border-[#14100c] bg-[#fbf4e4]">
                  <div
                    className="h-full bg-[#14100c]"
                    style={{ width: `${Math.min(100, Math.round(padResult.confidence * 100))}%` }}
                  />
                </div>
                {padResult.alternatives.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 text-[12px]">
                    {padResult.alternatives.map((alt) => (
                      <span
                        key={alt.label}
                        className="px-1.5 py-0.5 border border-[#8b7257] bg-[#fbf4e4] text-[#4f3a26]"
                      >
                        {alt.label}: {(alt.confidence * 100).toFixed(0)}%
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="text-[14px] text-[#6b533b] border-[2px] border-dashed border-[#cbb89d] p-2.5">
                Draw any sigil on the white pad to test the active{' '}
                {activeCustomModel ? modelTypeLabel(activeCustomModel) : 'built-in CNN + MLP'}{' '}
                recognizer immediately.
              </div>
            )}
          </section>
        </div>

        {/* 2. Saved Models Library */}
        <section className="border-[3px] border-[#8b7257] bg-[#fbf4e4] pixel-shadow-sm p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-px text-[10px] text-[#14100c]">
              SAVED MODELS LIBRARY ({snap.models.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-[#6b533b]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search models or classes…"
                  className="pl-7 pr-2 py-1 border-[2px] border-[#8b7257] bg-white text-[13px] text-[#14100c]"
                />
              </div>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                className="border-[2px] border-[#8b7257] bg-[#efe0c2] px-2 py-1 text-[13px] text-[#14100c]"
              >
                <option value="newest">Sort: Newest</option>
                <option value="name">Sort: Name</option>
                <option value="accuracy">Sort: Accuracy</option>
                <option value="type">Sort: Type</option>
              </select>
            </div>
          </div>

          {filteredModels.length === 0 ? (
            <div className="border-[2px] border-dashed border-[#cbb89d] p-5 text-center text-[15px] text-[#6b533b]">
              No imported models saved yet. Drop a Symbol Workbench JSON export above to get started.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredModels.map((model) => {
                const isActive = model.id === snap.activeModelId;
                const isPublished = model.id === snap.publishedModelId;
                const isEditing = editingModelId === model.id;
                const isExpanded = expandedMetricsId === model.id;

                return (
                  <article
                    key={model.id}
                    className={`border-[3px] p-3 space-y-2 ${
                      isActive || isPublished
                        ? 'border-[#14100c] bg-[#efe0c2]'
                        : 'border-[#8b7257] bg-[#f6eedc]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex-1 min-w-[200px] space-y-1">
                        {isEditing ? (
                          <div className="flex flex-wrap gap-2">
                            <input
                              type="text"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              className="border-[2px] border-[#14100c] bg-white px-2 py-1 text-[14px]"
                            />
                            <input
                              type="text"
                              value={editDesc}
                              onChange={(e) => setEditDesc(e.target.value)}
                              className="flex-1 min-w-[160px] border-[2px] border-[#8b7257] bg-white px-2 py-1 text-[13px]"
                            />
                            <button
                              type="button"
                              onClick={() => void handleSaveEdit(model.id)}
                              className="font-px text-[7px] px-2 py-1 bg-[#14100c] text-[#f4d18b] cursor-pointer"
                            >
                              SAVE
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingModelId(null)}
                              className="font-px text-[7px] px-2 py-1 border border-[#8b7257] bg-[#fbf4e4] cursor-pointer"
                            >
                              CANCEL
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[18px] font-bold text-[#14100c]">
                                {model.name}
                              </span>
                              <span className="font-px text-[7px] px-1.5 py-0.5 bg-[#14100c] text-[#f4d18b]">
                                {modelTypeLabel(model)}
                              </span>
                              <span className="font-px text-[7px] px-1.5 py-0.5 border border-[#8b7257] bg-[#fbf4e4] text-[#4f3a26]">
                                {model.featureBackbone ?? 'quickdraw-512'}
                              </span>
                              {model.overallAccuracy !== undefined && (
                                <span className="font-px text-[7px] px-1.5 py-0.5 border border-[#14100c] bg-[#fbf4e4] text-[#14100c]">
                                  {formatPct(model.overallAccuracy)}
                                </span>
                              )}
                              {isActive && (
                                <span className="font-px text-[7px] px-1.5 py-0.5 bg-[#2a1f15] text-[#f4d18b]">
                                  ACTIVE (LOCAL)
                                </span>
                              )}
                              {isPublished && (
                                <span className="font-px text-[7px] px-1.5 py-0.5 bg-[#14532d] text-[#f0fdf4] inline-flex items-center gap-1">
                                  <Globe className="w-2.5 h-2.5" />
                                  PUBLISHED
                                </span>
                              )}
                              <span
                                className="inline-flex items-center gap-1 text-[11px] text-[#6b533b]"
                                title={model.syncedToCloud ? 'Saved to IndexedDB & Firestore' : 'Saved locally in IndexedDB'}
                              >
                                {model.syncedToCloud ? (
                                  <Cloud className="w-3.5 h-3.5" />
                                ) : (
                                  <HardDrive className="w-3.5 h-3.5" />
                                )}
                                {model.syncedToCloud ? 'Cloud' : 'Local'}
                              </span>
                            </div>
                            {model.description && (
                              <p className="text-[14px] text-[#4f3a26]">{model.description}</p>
                            )}
                            <div className="text-[12px] text-[#6b533b]">
                              {model.classLabels.filter((l) => l !== '__unknown__').length} classes · Updated{' '}
                              {formatDateShort(model.updatedAt || model.createdAt)}
                              {getMissingBuiltinLabels(model.classLabels).length > 0 && (
                                <span className="text-[#9a3412] font-semibold">
                                  {' '}
                                  · Missing: {getMissingBuiltinLabels(model.classLabels).join(', ')}
                                </span>
                              )}
                            </div>
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => void handleActivateModel(model)}
                            title="Activate locally on this client only"
                            className="font-px text-[7px] px-2.5 py-1.5 border-[2px] border-[#14100c] bg-[#14100c] hover:bg-[#2a1f15] text-[#f4d18b] cursor-pointer"
                          >
                            ACTIVATE
                          </button>
                        )}
                        {!isPublished && (
                          <button
                            type="button"
                            disabled={publishingId !== null}
                            onClick={() => void handlePublishModel(model)}
                            title="Publish universally as the live online model for all clients and multiplayer"
                            className="font-px text-[7px] px-2.5 py-1.5 border-[2px] border-[#14532d] bg-[#14532d] hover:bg-[#166534] text-[#f0fdf4] cursor-pointer disabled:opacity-60 inline-flex items-center gap-1"
                          >
                            <Globe className="w-3 h-3" />
                            <span>{publishingId === model.id ? 'PUBLISHING…' : 'PUBLISH'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setExpandedMetricsId(isExpanded ? null : model.id)}
                          className="font-px text-[7px] px-2 py-1.5 border-[2px] border-[#8b7257] bg-[#fbf4e4] hover:bg-[#efe0c2] text-[#14100c] cursor-pointer"
                        >
                          {isExpanded ? 'HIDE STATS' : 'CLASSES'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingModelId(model.id);
                            setEditName(model.name);
                            setEditDesc(model.description || '');
                          }}
                          className="p-1.5 border-[2px] border-[#8b7257] bg-[#fbf4e4] hover:bg-[#efe0c2] cursor-pointer"
                          title="Rename / edit description"
                          aria-label="Edit model metadata"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportModel(model)}
                          className="p-1.5 border-[2px] border-[#8b7257] bg-[#fbf4e4] hover:bg-[#efe0c2] cursor-pointer"
                          title="Export JSON"
                          aria-label="Export model JSON"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        {confirmDeleteId === model.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteModel(model.id)}
                              className="font-px text-[7px] px-2 py-1.5 bg-[#7c2d12] text-[#fef2f2] cursor-pointer"
                            >
                              CONFIRM
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="font-px text-[7px] px-2 py-1.5 border border-[#8b7257] bg-[#fbf4e4] cursor-pointer"
                            >
                              NO
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(model.id)}
                            className="p-1.5 border-[2px] border-[#8b7257] bg-[#fbf4e4] hover:bg-[#fee2e2] text-[#7c2d12] cursor-pointer"
                            title="Delete model"
                            aria-label="Delete model"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="pt-2 border-t border-[#cbb89d] space-y-1.5">
                        {model.perClassMetrics && model.perClassMetrics.length > 0 ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 text-[12px]">
                            {model.perClassMetrics.map((m) => (
                              <div
                                key={m.id}
                                className="border border-[#8b7257] bg-[#fbf4e4] px-2 py-1 flex items-center justify-between gap-2"
                              >
                                <span className="truncate font-semibold">{m.label}</span>
                                <span className="font-mono text-[11px] shrink-0">
                                  {formatPct(m.accuracy)} · F1 {formatPct(m.f1)}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-1 text-[12px]">
                            {model.classLabels
                              .filter((l) => l !== '__unknown__')
                              .map((l) => (
                                <span
                                  key={l}
                                  className="px-1.5 py-0.5 border border-[#8b7257] bg-[#fbf4e4]"
                                >
                                  {l}
                                </span>
                              ))}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Registered Custom Sigils */}
        {snap.customSigils.length > 0 && (
          <section className="border-[3px] border-[#8b7257] bg-[#fbf4e4] pixel-shadow-sm p-3.5 space-y-2.5">
            <h2 className="font-px text-[10px] text-[#14100c]">
              REGISTERED CUSTOM SIGILS ({snap.customSigils.length})
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {snap.customSigils.map((sigil) => (
                <div
                  key={sigil.id}
                  className="border-[2px] border-[#8b7257] bg-[#f6eedc] p-2 flex items-center gap-2.5"
                >
                  <img
                    src={sigil.thumbnailDataUrl}
                    alt={sigil.label}
                    className="w-10 h-10 border border-[#8b7257] object-contain bg-[#fbf4e4] shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-[15px] font-bold text-[#14100c] truncate">
                      {sigil.label}
                    </div>
                    <div className="text-[12px] text-[#6b533b] truncate">
                      {sigil.id} · {sigil.role} · {sigil.rotationPolicy}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteCustomSigil(sigil.id)}
                    className="p-1.5 border border-[#8b7257] bg-[#fbf4e4] hover:bg-[#fee2e2] text-[#7c2d12] cursor-pointer"
                    title="Remove custom sigil"
                    aria-label={`Remove ${sigil.label}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
