import type {
  CustomSigilRecord,
  ExemplarsBatchPayload,
  FeatureBackbone,
  NewSigilDraft,
  ParsedImportBundle,
  PerClassMetric,
  RotationPolicy,
  SerializedMlpModel,
  SerializedSvmModel,
  SymbolPackClassEntry,
  SymbolPackEvalSection,
  UniversalSymbolPackV1,
} from './modelTypes';
import type { ElementId, SigilRole } from './types';

export const DEFAULT_ELEMENT_PALETTE = [
  '#d97706', // amber / lightning
  '#0ea5e9', // cyan / frost
  '#10b981', // emerald / nature
  '#8b5cf6', // violet / arcane
  '#e11d48', // crimson / magma
  '#f59e0b', // gold / solar
  '#6366f1', // indigo / void
  '#64748b', // slate / steel
];

export function formatLabelFromId(id: string): string {
  const stripped = id
    .replace(/^eff[-_]/i, '')
    .replace(/^aug[-_]form[-_]/i, '')
    .replace(/^aug[-_]pos[-_]?/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!stripped) return id;
  return stripped
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

export function inferRoleFromId(id: string, group?: string): SigilRole {
  const g = (group ?? '').toLowerCase();
  if (g === 'effector' || g === 'form' || g === 'position') return g;
  const lower = id.toLowerCase();
  if (lower.startsWith('aug-form-')) return 'form';
  if (lower.startsWith('aug-pos')) return 'position';
  if (lower.startsWith('eff-')) return 'effector';
  return 'effector';
}

export function inferRotationPolicy(
  id: string,
  role: SigilRole,
  explicit?: string,
): RotationPolicy {
  if (explicit === 'fixed' || explicit === 'diagonal-4' || explicit === 'cardinal-4') {
    return explicit;
  }
  if (role === 'position') return 'cardinal-4';
  const lower = id.toLowerCase();
  if (
    role === 'form' &&
    (lower.includes('condense') || lower.includes('compress'))
  ) {
    return 'diagonal-4';
  }
  return 'fixed';
}

export function inferClosestElementId(labelOrId: string, color?: string): ElementId {
  const lower = `${labelOrId} ${color ?? ''}`.toLowerCase();
  if (lower.includes('fire') || lower.includes('flame') || lower.includes('magma') || lower.includes('burn')) {
    return 'FIRE';
  }
  if (lower.includes('water') || lower.includes('ice') || lower.includes('frost') || lower.includes('tide')) {
    return 'WATER';
  }
  if (lower.includes('earth') || lower.includes('stone') || lower.includes('rock') || lower.includes('quake')) {
    return 'EARTH';
  }
  if (
    lower.includes('lightn') ||
    lower.includes('lighting') ||
    lower.includes('electr') ||
    lower.includes('thunder') ||
    lower.includes('volt') ||
    lower.includes('shock')
  ) {
    return 'LIGHTNING';
  }
  return 'AIR';
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Generates a crisp SVG thumbnail data URL from canonicalStrokes (if present)
 * or a styled initials badge using the sigil's elementColor.
 */
export function buildSigilThumbnailDataUrl(options: {
  label: string;
  color: string;
  canonicalStrokes?: Array<Array<[number, number]>>;
}): string {
  const color = options.color || '#8c5214';
  const strokes = options.canonicalStrokes;

  if (Array.isArray(strokes) && strokes.length > 0) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const stroke of strokes) {
      for (const [x, y] of stroke) {
        if (Number.isFinite(x) && Number.isFinite(y)) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (Number.isFinite(minX) && maxX >= minX && maxY >= minY) {
      const span = Math.max(maxX - minX, maxY - minY, 0.2);
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const scale = 64 / span;
      const paths = strokes
        .filter((st) => st.length >= 2)
        .map((st) =>
          st
            .map(([x, y], i) => {
              const px = (50 + (x - cx) * scale).toFixed(1);
              const py = (50 + (y - cy) * scale).toFixed(1);
              return `${i === 0 ? 'M' : 'L'}${px},${py}`;
            })
            .join(' '),
        )
        .map(
          (d) =>
            `<path d="${d}" fill="none" stroke="${escapeXml(color)}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>`,
        )
        .join('');

      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#fbf4e4" stroke="${escapeXml(color)}" stroke-width="4"/>${paths}</svg>`;
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    }
  }

  const words = options.label.trim().split(/\s+/).filter(Boolean);
  const initials =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : (words[0]?.slice(0, 2) || 'SG').toUpperCase();

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${escapeXml(color)}"/><rect x="6" y="6" width="88" height="88" fill="none" stroke="#fbf4e4" stroke-width="3" stroke-opacity="0.75"/><text x="50" y="62" text-anchor="middle" font-family="monospace" font-weight="700" font-size="36" fill="#fbf4e4">${escapeXml(initials)}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function normalizeEvalMetrics(
  section: SymbolPackEvalSection | undefined,
  classesMeta?: SymbolPackClassEntry[],
): { metrics: PerClassMetric[]; overall?: number } {
  if (!section) return { metrics: [] };
  const labelMap = new Map<string, string>();
  for (const c of classesMeta ?? []) {
    labelMap.set(c.id, c.label);
  }
  const metrics: PerClassMetric[] = (section.perClass ?? []).map((entry) => {
    const id = String(entry.id ?? entry.classId ?? entry.label ?? '');
    return {
      id,
      label: entry.label ?? labelMap.get(id) ?? formatLabelFromId(id),
      accuracy: typeof entry.accuracy === 'number' ? entry.accuracy : 0,
      precision: typeof entry.precision === 'number' ? entry.precision : 0,
      f1: typeof entry.f1 === 'number' ? entry.f1 : 0,
      support: typeof entry.support === 'number' ? entry.support : 0,
    };
  });
  const overall =
    typeof section.overallAccuracy === 'number'
      ? section.overallAccuracy
      : typeof section.accuracy === 'number'
        ? section.accuracy
        : metrics.length > 0
          ? metrics.reduce((acc, m) => acc + m.accuracy, 0) / metrics.length
          : undefined;
  return { metrics, overall };
}

function isExemplarsBatch(obj: Record<string, unknown>): obj is ExemplarsBatchPayload {
  const entries = Object.entries(obj);
  if (entries.length === 0) return false;
  let validLists = 0;
  for (const [, val] of entries) {
    if (!Array.isArray(val)) return false;
    if (val.length === 0) continue;
    const first = val[0] as Record<string, unknown> | null;
    if (first && typeof first === 'object' && Array.isArray(first.vec)) {
      validLists++;
    } else {
      return false;
    }
  }
  return validLists > 0;
}

function inferBackboneFromMlp(mlp: SerializedMlpModel): FeatureBackbone {
  const shape0 = mlp.weights?.[0]?.shape?.[0];
  return shape0 === 784 ? 'pixels-784' : 'quickdraw-512';
}

function inferBackboneFromSvm(svm: SerializedSvmModel): FeatureBackbone {
  const meanLen = svm.featureMean?.length ?? 0;
  const firstLinearLen = svm.binaryClassifiers?.[0]?.linearWeights?.length ?? 0;
  const firstSvLen = svm.binaryClassifiers?.[0]?.supportVectors?.[0]?.length ?? 0;
  const dim = meanLen || firstLinearLen || firstSvLen;
  if (dim === 784) return 'pixels-784';
  if (svm.featureBackbone === 'pixels-784') return 'pixels-784';
  return 'quickdraw-512';
}

function baseNameFromFile(fileName: string): string {
  return fileName
    .replace(/\.symbolpack\.json$/i, '')
    .replace(/_glyphmania_model\.json$/i, '')
    .replace(/_glyphmania_exemplars\.json$/i, '')
    .replace(/_svm_(linear|rbf)\.json$/i, '')
    .replace(/\.json$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
}

/**
 * Auto-detects and validates all 4 JSON formats produced by Symbol Workbench:
 * 1. Universal Symbol Pack (`*.symbolpack.json`) — `schemaVersion === 'symbol-pack/v1'`
 * 2. Glyph Mania SavedModel JSON (`*_glyphmania_model.json`)
 * 3. Standalone SVM JSON (`*_svm_linear.json` / `*_svm_rbf.json`)
 * 4. Exemplars Batch JSON (`*_glyphmania_exemplars.json`)
 */
export function parseWorkbenchImportJson(
  rawText: string,
  fileName: string,
): ParsedImportBundle {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    throw new Error(
      `Invalid JSON in "${fileName}": ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`"${fileName}" must contain a top-level JSON object.`);
  }
  const obj = parsed as Record<string, unknown>;
  const warnings: string[] = [];

  // 1. Universal Symbol Pack
  if (obj.schemaVersion === 'symbol-pack/v1') {
    const pack = obj as unknown as UniversalSymbolPackV1;
    const backbone: FeatureBackbone =
      pack.featureBackbone === 'pixels-784' ? 'pixels-784' : 'quickdraw-512';
    const classesMeta = Array.isArray(pack.classes) ? pack.classes : [];
    const mlpModel = pack.mlpModel && Array.isArray(pack.mlpModel.weights) ? pack.mlpModel : undefined;
    const svmModel =
      pack.svmModel && Array.isArray(pack.svmModel.binaryClassifiers) ? pack.svmModel : undefined;

    if (!mlpModel && !svmModel) {
      throw new Error('Symbol pack contains neither mlpModel nor svmModel.');
    }

    const labels = Array.from(
      new Set([
        ...(mlpModel?.classLabels ?? []),
        ...(svmModel?.classLabels ?? []),
        ...classesMeta.map((c) => c.id),
      ]),
    );

    const mlpEval = normalizeEvalMetrics(pack.evaluation?.mlp, classesMeta);
    const svmEval = normalizeEvalMetrics(pack.evaluation?.svm, classesMeta);

    if (mlpModel && !mlpModel.classLabels?.length) {
      warnings.push('Pack MLP is missing classLabels; using pack classes list.');
      mlpModel.classLabels = ['__unknown__', ...classesMeta.map((c) => c.id)];
    }
    if (svmModel && !svmModel.classLabels?.length) {
      warnings.push('Pack SVM is missing classLabels; using pack classes list.');
      svmModel.classLabels = ['__unknown__', ...classesMeta.map((c) => c.id)];
    }

    return {
      format: 'symbol-pack',
      fileName,
      projectName: pack.projectName || baseNameFromFile(fileName) || 'Symbol Pack',
      description: pack.description || `Imported from ${fileName} (symbol-pack/v1)`,
      featureBackbone: backbone,
      classLabels: labels,
      classesMeta,
      mlpModel,
      svmModel,
      mlpMetrics: mlpEval.metrics,
      svmMetrics: svmEval.metrics,
      mlpOverallAccuracy: mlpEval.overall,
      svmOverallAccuracy: svmEval.overall,
      confusionMatrices: {
        mlp: pack.evaluation?.mlp?.confusionMatrix,
        svm: pack.evaluation?.svm?.confusionMatrix,
      },
      warnings,
    };
  }

  // 2. Standalone SVM JSON
  if (
    (obj.kernel === 'linear' || obj.kernel === 'rbf') &&
    Array.isArray(obj.binaryClassifiers) &&
    Array.isArray(obj.classLabels)
  ) {
    const svm = obj as unknown as SerializedSvmModel;
    const backbone = inferBackboneFromSvm(svm);
    if (!Array.isArray(svm.featureMean)) svm.featureMean = [];
    if (!Array.isArray(svm.featureStd)) svm.featureStd = [];
    if (svm.featureMean.length === 0) {
      warnings.push('featureMean is empty — runtime will L2-normalize vectors onto the unit sphere.');
    }
    return {
      format: 'svm-model',
      fileName,
      projectName: svm.name || baseNameFromFile(fileName) || `SVM ${svm.kernel.toUpperCase()} Model`,
      description: `Standalone ${svm.kernel.toUpperCase()} SVM imported from ${fileName}`,
      featureBackbone: backbone,
      classLabels: svm.classLabels.map(String),
      svmModel: svm,
      svmOverallAccuracy: typeof svm.accuracy === 'number' ? svm.accuracy : undefined,
      warnings,
    };
  }

  // 3. Glyph Mania SavedModel MLP JSON
  if (Array.isArray(obj.classLabels) && Array.isArray(obj.weights)) {
    const mlp = obj as unknown as SerializedMlpModel;
    if (mlp.weights.length < 4) {
      warnings.push('Expected 4 weight tensors (w0, b0, w1, b1) for a 2-layer dense MLP.');
    }
    const backbone: FeatureBackbone =
      mlp.featureBackbone === 'pixels-784'
        ? 'pixels-784'
        : inferBackboneFromMlp(mlp);
    return {
      format: 'mlp-model',
      fileName,
      projectName: mlp.name || baseNameFromFile(fileName) || 'Glyph Mania MLP',
      description: `Imported MLP model from ${fileName}`,
      featureBackbone: backbone,
      classLabels: mlp.classLabels.map(String),
      mlpModel: mlp,
      mlpOverallAccuracy: typeof mlp.accuracy === 'number' ? mlp.accuracy : undefined,
      warnings,
    };
  }

  // 4. Exemplars Batch JSON
  if (isExemplarsBatch(obj)) {
    const payload = obj as ExemplarsBatchPayload;
    const labels = Object.keys(payload);
    const exemplarCount = labels.reduce((sum, k) => sum + (payload[k]?.length ?? 0), 0);
    return {
      format: 'exemplars-batch',
      fileName,
      projectName: baseNameFromFile(fileName) || 'Exemplars Batch',
      description: `${exemplarCount} labeled exemplars across ${labels.length} class(es)`,
      featureBackbone: 'quickdraw-512',
      classLabels: labels,
      exemplars: payload,
      exemplarCount,
      warnings,
    };
  }

  throw new Error(
    `Unrecognized JSON format in "${fileName}". Expected symbol-pack/v1, SavedModel MLP, SVM JSON, or Exemplars Batch JSON.`,
  );
}

/**
 * Generates editable NewSigilDraft entries for every class label not yet registered
 * in the built-in SIGIL_TABLE or existing custom sigils.
 */
export function buildNewSigilDrafts(
  bundle: ParsedImportBundle,
  existingIds: Set<string>,
): NewSigilDraft[] {
  const metaById = new Map<string, SymbolPackClassEntry>();
  for (const c of bundle.classesMeta ?? []) {
    metaById.set(c.id, c);
  }

  const unseenIds = bundle.classLabels.filter(
    (id) => id && id !== '__unknown__' && !existingIds.has(id),
  );

  return unseenIds.map((id, idx) => {
    const meta = metaById.get(id);
    const role = inferRoleFromId(id, meta?.group);
    const label = meta?.label?.trim() || formatLabelFromId(id);
    const rotationPolicy = inferRotationPolicy(id, role, meta?.rotationPolicy);
    const elementColor =
      meta?.color || DEFAULT_ELEMENT_PALETTE[idx % DEFAULT_ELEMENT_PALETTE.length];
    const canonicalStrokes =
      Array.isArray(meta?.canonicalStrokes) && meta.canonicalStrokes.length > 0
        ? meta.canonicalStrokes
        : undefined;

    return {
      id,
      label,
      role,
      rotationPolicy,
      baseHitDamage: 18,
      damageCategory: 'KINETIC',
      elementColor,
      statusEffect: null,
      hitDamageMultiplier: 1.0,
      tickDamageMultiplier: 1.0,
      durationMultiplier: 1.0,
      intervalMultiplier: 1.0,
      penetrationCount: 1,
      stabilityBonus: 7.5,
      canonicalStrokes,
      thumbnailDataUrl: buildSigilThumbnailDataUrl({
        label,
        color: elementColor,
        canonicalStrokes,
      }),
      description:
        meta?.description ||
        (role === 'effector'
          ? `Custom ${label} effector sigil imported from Symbol Workbench.`
          : role === 'form'
            ? `Custom ${label} form augment imported from Symbol Workbench.`
            : `Custom ${label} position anchor (+7.5% stability).`),
    };
  });
}

export function draftToCustomSigilRecord(draft: NewSigilDraft): CustomSigilRecord {
  const now = new Date().toISOString();
  const safeId = draft.id.trim();
  const slug = safeId.replace(/[^a-zA-Z0-9]+/g, '_').toUpperCase();
  const prefix =
    draft.role === 'effector'
      ? 'SIGIL_EFF_CUSTOM'
      : draft.role === 'form'
        ? 'SIGIL_FORM_CUSTOM'
        : 'SIGIL_POS_CUSTOM';

  return {
    id: safeId,
    systemKey: `${prefix}_${slug}`,
    label: draft.label.trim() || formatLabelFromId(safeId),
    role: draft.role,
    rotationPolicy: draft.rotationPolicy,
    elementId: inferClosestElementId(`${safeId} ${draft.label}`, draft.elementColor),
    baseHitDamage: Number.isFinite(draft.baseHitDamage) ? Math.max(1, draft.baseHitDamage) : 18,
    damageCategory: draft.damageCategory,
    elementColor: draft.elementColor || '#d97706',
    statusEffect: draft.statusEffect,
    hitDamageMultiplier: Number.isFinite(draft.hitDamageMultiplier)
      ? Math.max(0.1, draft.hitDamageMultiplier)
      : 1.0,
    tickDamageMultiplier: Number.isFinite(draft.tickDamageMultiplier)
      ? Math.max(0.1, draft.tickDamageMultiplier)
      : 1.0,
    durationMultiplier: Number.isFinite(draft.durationMultiplier)
      ? Math.max(0.1, draft.durationMultiplier)
      : 1.0,
    intervalMultiplier: Number.isFinite(draft.intervalMultiplier)
      ? Math.max(0.1, draft.intervalMultiplier)
      : 1.0,
    penetrationCount: Number.isFinite(draft.penetrationCount)
      ? Math.max(1, Math.round(draft.penetrationCount))
      : 1,
    stabilityBonus: Number.isFinite(draft.stabilityBonus)
      ? Math.max(0, draft.stabilityBonus)
      : 7.5,
    canonicalStrokes: draft.canonicalStrokes,
    thumbnailDataUrl:
      draft.thumbnailDataUrl ||
      buildSigilThumbnailDataUrl({
        label: draft.label,
        color: draft.elementColor,
        canonicalStrokes: draft.canonicalStrokes,
      }),
    description: draft.description,
    createdAt: now,
    updatedAt: now,
  };
}
