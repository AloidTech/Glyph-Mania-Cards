import {
  fetchWithAssetFallback,
  MODEL_FILENAMES,
  resolveModelAssetUrls,
} from './assetUrlResolver';
import {
  compilePureGlyphModels,
  computeExpectedWeightBytes,
  extractQuickDrawEmbedding512,
  predictWithMlpWeights,
  predictWithSvmModel,
  runPureGlyphInference,
  type CnnModelJson,
  type CompiledGlyphModels,
  type MlpModelFile,
} from './pureCnnInference';
import type { FeatureBackbone, ModelRuntimeType, SavedModel } from './modelTypes';
import {
  getAllowedLabelsForRole,
  shouldRotateSigilForSlot,
  SIGIL_TABLE,
  SLOT_DIRECTION_RAD,
  SLOT_GUIDE_BOX,
  SLOT_ROLE,
} from './sigilRegistry';
import type {
  CardinalSlot,
  DiagonalSlot,
  ElementId,
  FormKey,
  NormalizedBox,
  RawReading,
  RawRecognizerError,
  RawSigilReading,
  SigilRole,
  SlotKey,
  Stroke,
} from './types';

const ALLOWED_LABELS_BY_ROLE: Record<SigilRole, string[]> = {
  effector: ['eff-fire', 'eff-water', 'eff-earth', 'eff-air', 'eff-lighting'],
  form: ['aug-form-dash', 'aug-form-whirl', 'aug-form-condense', 'aug-form-compress'],
  position: ['aug-position'],
};

interface SegBlob {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  pixelCount: number;
  label: number;
  touchesBoundsEdge: boolean;
  touchedEdges: {
    left: boolean;
    right: boolean;
    top: boolean;
    bottom: boolean;
  };
}

interface SegBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface IsolatedRegion {
  slot: SlotKey;
  /** Regional (or global for cardinals) label grid containing this sigil's exact pixels. */
  labelGrid: Int32Array;
  acceptedLabels: Set<number>;
  box: SegBounds;
  pixelCount: number;
  clipped: boolean;
  clippedEdges: string[];
}

interface CutoutArtifact {
  cutoutDataUrl?: string;
  tensorPreviewDataUrl?: string;
  tensor28: Float32Array;
}

const READBACK_MAX_DIM = 330;
let sharedFloodStack = new Int32Array(0);
let sharedCropCanvas: HTMLCanvasElement | null = null;
let sharedDilatedCanvas: HTMLCanvasElement | null = null;
let sharedMidCanvas: HTMLCanvasElement | null = null;
let sharedSmallCanvas: HTMLCanvasElement | null = null;
const stampStrokesCache = new Map<string, Stroke[]>();

function getSharedFloodStack(minLen: number): Int32Array {
  if (sharedFloodStack.length < minLen) {
    sharedFloodStack = new Int32Array(minLen);
  }
  return sharedFloodStack;
}

function getScratchCanvas(
  existing: HTMLCanvasElement | null,
  w: number,
  h: number,
): HTMLCanvasElement {
  const c = existing ?? document.createElement('canvas');
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  return c;
}

interface RecognizerState {
  mode: 'loading' | 'tfjs' | 'geometric-fallback';
  note: string;
  compiledModels: CompiledGlyphModels | null;
  classLabels: string[];
  activeSavedModel: SavedModel | null;
  activeModelType: ModelRuntimeType;
  activeFeatureBackbone: FeatureBackbone;
}

const DEFAULT_CLASS_LABELS = [
  '__unknown__',
  'eff-fire',
  'eff-water',
  'eff-earth',
  'eff-air',
  'aug-position',
  'aug-form-dash',
  'aug-form-whirl',
  'aug-form-condense',
  'aug-form-compress',
  'eff-lighting',
];

const MODEL_JSON_URLS = resolveModelAssetUrls(MODEL_FILENAMES.modelJson);
const SHARD_BIN_URLS = resolveModelAssetUrls(MODEL_FILENAMES.shardBin);
const MLP_JSON_URLS = resolveModelAssetUrls(MODEL_FILENAMES.mlpJson);
const IDB_NAME = 'glyph-mania-ml-cache';
const IDB_STORE = 'shards';
const IDB_SHARD_KEY = 'quickdraw-group1-shard1of1';

function openShardDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveShardToCache(name: string, buffer: ArrayBuffer): Promise<void> {
  try {
    const db = await openShardDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put({ name, buffer }, IDB_SHARD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage quota / private mode failures
  }
}

async function loadShardFromCache(): Promise<{ name: string; buffer: ArrayBuffer } | null> {
  try {
    const db = await openShardDb();
    const res = await new Promise<{ name: string; buffer: ArrayBuffer } | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_SHARD_KEY);
      req.onsuccess = () => resolve((req.result as { name: string; buffer: ArrayBuffer } | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

function decodeMaybeBase64Shard(rawBuffer: ArrayBuffer, expectedBytes: number): ArrayBuffer {
  if (rawBuffer.byteLength === expectedBytes) return rawBuffer;
  // Check if the uploaded file is base64-encoded text (e.g. .txt/.b64 wrapper around the .bin shard)
  const text = new TextDecoder('utf-8', { fatal: false }).decode(rawBuffer).trim();
  const cleaned = text.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (cleaned.length > 0 && /^[A-Za-z0-9+/=]+$/.test(cleaned)) {
    try {
      const binStr = atob(cleaned);
      if (binStr.length === expectedBytes) {
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) {
          bytes[i] = binStr.charCodeAt(i);
        }
        return bytes.buffer;
      }
    } catch {
      // Fall through to raw buffer
    }
  }
  return rawBuffer;
}

// Proven segmentation constants from Sigil_Draw_Pad__segmentation__successful_v1
const ALPHA_THRESHOLD = 20;
const MIN_BLOBS_FOR_MEAN_FILTER = 2;
const ABSOLUTE_FLOOR_PIXELS = 40;
const CROSS_AXIS_PENALTY = 1.5;

/**
 * Faithful port of the proven floodFillLabel from Sigil Draw Pad v1:
 * Stack-based flood fill with circular Euclidean gap-tolerance offsets and bounds-edge tracking.
 */
function floodFillLabel(
  imgData: ImageData,
  w: number,
  h: number,
  alphaThreshold: number,
  bounds: SegBounds | null,
  gapTolerancePx = 0,
): { labels: Int32Array; blobs: SegBlob[] } {
  const data = imgData.data;
  const totalPx = w * h;
  const labels = new Int32Array(totalPx);
  let nextLabel = 0;
  const stack = getSharedFloodStack(totalPx);

  const x0 = bounds ? Math.max(0, Math.floor(bounds.minX)) : 0;
  const y0 = bounds ? Math.max(0, Math.floor(bounds.minY)) : 0;
  const x1 = bounds ? Math.min(w - 1, Math.ceil(bounds.maxX)) : w - 1;
  const y1 = bounds ? Math.min(h - 1, Math.ceil(bounds.maxY)) : h - 1;

  if (x1 < x0 || y1 < y0) {
    return { labels, blobs: [] };
  }

  const gapOffsets: Array<[number, number]> = [];
  if (gapTolerancePx > 0) {
    const r = gapTolerancePx;
    const rCeil = Math.ceil(r);
    for (let dy = -rCeil; dy <= rCeil; dy++) {
      for (let dx = -rCeil; dx <= rCeil; dx++) {
        if (dx === 0 && dy === 0) continue;
        const isDirectOrthogonal =
          (Math.abs(dx) === 1 && dy === 0) || (Math.abs(dy) === 1 && dx === 0);
        if (isDirectOrthogonal) continue;
        if (Math.hypot(dx, dy) > r) continue;
        gapOffsets.push([dx, dy]);
      }
    }
  }

  const blobs: SegBlob[] = [];

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const idx = y * w + x;
      if (labels[idx] !== 0) continue;
      if (data[idx * 4 + 3] < alphaThreshold) continue;

      nextLabel++;
      let sp = 0;
      stack[sp++] = idx;
      labels[idx] = nextLabel;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let pixelCount = 0;
      let touchesBoundsEdge = false;
      const touchedEdges = { left: false, right: false, top: false, bottom: false };

      while (sp > 0) {
        const cur = stack[--sp];
        const cx = cur % w;
        const cy = (cur / w) | 0;
        pixelCount++;

        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        if (cx === x0) {
          touchesBoundsEdge = true;
          touchedEdges.left = true;
        }
        if (cx === x1) {
          touchesBoundsEdge = true;
          touchedEdges.right = true;
        }
        if (cy === y0) {
          touchesBoundsEdge = true;
          touchedEdges.top = true;
        }
        if (cy === y1) {
          touchesBoundsEdge = true;
          touchedEdges.bottom = true;
        }

        if (cx > x0) {
          const n = cur - 1;
          if (labels[n] === 0 && data[n * 4 + 3] >= alphaThreshold) {
            labels[n] = nextLabel;
            stack[sp++] = n;
          }
        }
        if (cx < x1) {
          const n = cur + 1;
          if (labels[n] === 0 && data[n * 4 + 3] >= alphaThreshold) {
            labels[n] = nextLabel;
            stack[sp++] = n;
          }
        }
        if (cy > y0) {
          const n = cur - w;
          if (labels[n] === 0 && data[n * 4 + 3] >= alphaThreshold) {
            labels[n] = nextLabel;
            stack[sp++] = n;
          }
        }
        if (cy < y1) {
          const n = cur + w;
          if (labels[n] === 0 && data[n * 4 + 3] >= alphaThreshold) {
            labels[n] = nextLabel;
            stack[sp++] = n;
          }
        }

        if (gapOffsets.length > 0) {
          for (let k = 0; k < gapOffsets.length; k++) {
            const nx = cx + gapOffsets[k][0];
            const ny = cy + gapOffsets[k][1];
            if (nx < x0 || nx > x1 || ny < y0 || ny > y1) continue;
            const n = ny * w + nx;
            if (labels[n] === 0 && data[n * 4 + 3] >= alphaThreshold) {
              labels[n] = nextLabel;
              stack[sp++] = n;
            }
          }
        }
      }

      blobs.push({
        minX,
        minY,
        maxX,
        maxY,
        pixelCount,
        label: nextLabel,
        touchesBoundsEdge,
        touchedEdges,
      });
    }
  }

  return { labels, blobs };
}

/**
 * Faithful port of resolveRegionSigil from Sigil Draw Pad v1:
 * Re-flood-fills within the bounded region using regional gap tolerance,
 * filters dust against globalNoiseThreshold, and rejects <60% edge-bleed fragments.
 */
function resolveRegionSigil(
  imgData: ImageData,
  w: number,
  h: number,
  alphaThreshold: number,
  bounds: SegBounds,
  gapPx: number,
  globalNoiseThreshold: number,
): { accepted: SegBlob[]; labels: Int32Array } {
  const { labels: rLabels, blobs: rBlobs } = floodFillLabel(
    imgData,
    w,
    h,
    alphaThreshold,
    bounds,
    gapPx,
  );

  if (rBlobs.length === 0) {
    return { accepted: [], labels: rLabels };
  }

  const significantBlobs = rBlobs.filter((b) => b.pixelCount >= globalNoiseThreshold);
  if (significantBlobs.length === 0) {
    return { accepted: [], labels: rLabels };
  }

  if (significantBlobs.length === 1) {
    return { accepted: significantBlobs, labels: rLabels };
  }

  const meanPixelCount =
    significantBlobs.reduce((s, b) => s + b.pixelCount, 0) / significantBlobs.length;
  const sizeThreshold = meanPixelCount * 0.6;

  const accepted = significantBlobs.filter((b) => {
    if (!b.touchesBoundsEdge) return true;
    return b.pixelCount >= sizeThreshold;
  });

  return { accepted, labels: rLabels };
}

/**
 * Extracts a razor-sharp square cutout directly from the accepted regional label pixels,
 * then builds an un-smudged, contrast-normalized 28×28 QuickDraw CNN tensor with adaptive
 * stroke-width preservation and multi-step downsampling.
 */
function prepareCutoutAndTensor(
  imgData: ImageData,
  w: number,
  region: IsolatedRegion,
  includePreviews = false,
): CutoutArtifact {
  const data = imgData.data;
  const { minX, minY, maxX, maxY } = region.box;
  const bw = Math.max(1, maxX - minX + 1);
  const bh = Math.max(1, maxY - minY + 1);
  const maxDim = Math.max(bw, bh);
  const pad = Math.max(6, Math.round(maxDim * 0.14));
  const side = maxDim + pad * 2;
  const ox = Math.floor((side - bw) / 2);
  const oy = Math.floor((side - bh) / 2);

  // 1. Build crisp binary ink mask + square black-on-white cutout canvas (reusing scratch canvas)
  const inkMask = new Uint8Array(side * side);
  sharedCropCanvas = getScratchCanvas(sharedCropCanvas, side, side);
  const cropCanvas = sharedCropCanvas;
  const cropCtx = cropCanvas.getContext('2d')!;
  const cropImg = cropCtx.createImageData(side, side);
  cropImg.data.fill(255); // pure white background

  for (let y = 0; y < bh; y++) {
    const srcRow = (minY + y) * w;
    const dstRow = (oy + y) * side;
    for (let x = 0; x < bw; x++) {
      const srcIdx = srcRow + (minX + x);
      if (!region.acceptedLabels.has(region.labelGrid[srcIdx])) continue;

      const alpha = data[srcIdx * 4 + 3];
      if (alpha < ALPHA_THRESHOLD) continue;

      const dstIdx = dstRow + (ox + x);
      inkMask[dstIdx] = 1;

      // Preserve crisp dark ink with clean high-contrast edges (no faded grey smudge)
      const strength = alpha >= 110 ? 255 : Math.min(255, Math.round((alpha / 110) * 255));
      const v = 255 - strength;
      const p = dstIdx * 4;
      cropImg.data[p] = v;
      cropImg.data[p + 1] = v;
      cropImg.data[p + 2] = v;
      cropImg.data[p + 3] = 255;
    }
  }
  cropCtx.putImageData(cropImg, 0, 0);
  const cutoutDataUrl = includePreviews ? cropCanvas.toDataURL('image/png') : undefined;

  // 2. Density-aware stroke preservation before 28x28 downsampling:
  //    Only dilate when strokes are genuinely thin relative to the cutout box (low ink fill ratio),
  //    preventing small sigils (cardinals, ///, ←|, ⊣) from bloating into thick unreadable blobs.
  let inkPixelCount = 0;
  for (let i = 0; i < inkMask.length; i++) {
    if (inkMask[i] !== 0) inkPixelCount++;
  }
  const inkDensity = inkPixelCount / Math.max(1, side * side);
  const scale = side / 28;
  const dilateRadius =
    scale > 3.2 && inkDensity < 0.085 ? Math.min(2, Math.max(1, Math.round(scale * 0.1))) : 0;

  let sourceForDownsample: HTMLCanvasElement = cropCanvas;
  if (dilateRadius > 0) {
    sharedDilatedCanvas = getScratchCanvas(sharedDilatedCanvas, side, side);
    const dilatedCanvas = sharedDilatedCanvas;
    const dctx = dilatedCanvas.getContext('2d')!;
    const dImg = dctx.createImageData(side, side);
    dImg.data.fill(255);

    const rSq = dilateRadius * dilateRadius;
    const offsets: Array<[number, number]> = [];
    for (let dy = -dilateRadius; dy <= dilateRadius; dy++) {
      for (let dx = -dilateRadius; dx <= dilateRadius; dx++) {
        if (dx * dx + dy * dy <= rSq) offsets.push([dx, dy]);
      }
    }

    for (let y = 0; y < side; y++) {
      const row = y * side;
      for (let x = 0; x < side; x++) {
        if (inkMask[row + x] === 0) continue;
        for (let k = 0; k < offsets.length; k++) {
          const nx = x + offsets[k][0];
          const ny = y + offsets[k][1];
          if (nx < 0 || nx >= side || ny < 0 || ny >= side) continue;
          const p = (ny * side + nx) * 4;
          dImg.data[p] = 0;
          dImg.data[p + 1] = 0;
          dImg.data[p + 2] = 0;
          dImg.data[p + 3] = 255;
        }
      }
    }
    dctx.putImageData(dImg, 0, 0);
    sourceForDownsample = dilatedCanvas;
  }

  // 3. Progressive 2-step downsample (side -> 56 -> 28) for clean anti-aliased strokes
  let currentCanvas = sourceForDownsample;
  if (side > 56) {
    sharedMidCanvas = getScratchCanvas(sharedMidCanvas, 56, 56);
    const mid = sharedMidCanvas;
    const mctx = mid.getContext('2d')!;
    mctx.fillStyle = '#ffffff';
    mctx.fillRect(0, 0, 56, 56);
    mctx.imageSmoothingEnabled = true;
    mctx.imageSmoothingQuality = 'high';
    mctx.drawImage(currentCanvas, 0, 0, 56, 56);
    currentCanvas = mid;
  }

  sharedSmallCanvas = getScratchCanvas(sharedSmallCanvas, 28, 28);
  const small = sharedSmallCanvas;
  const sctx = small.getContext('2d')!;
  sctx.fillStyle = '#ffffff';
  sctx.fillRect(0, 0, 28, 28);
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(currentCanvas, 0, 0, 28, 28);

  const smallData = sctx.getImageData(0, 0, 28, 28).data;
  const tensor28 = new Float32Array(28 * 28);
  let maxVal = 0;
  for (let i = 0; i < 28 * 28; i++) {
    const lum = (smallData[i * 4] + smallData[i * 4 + 1] + smallData[i * 4 + 2]) / 3;
    const ink = 1 - lum / 255;
    tensor28[i] = ink;
    if (ink > maxVal) maxVal = ink;
  }

  // Peak-contrast normalize so ink hits crisp 1.0 (matches QuickDraw stroke contrast)
  let tensorPreviewDataUrl: string | undefined;
  const previewImg = includePreviews ? sctx.createImageData(28, 28) : null;
  for (let i = 0; i < 28 * 28; i++) {
    let v = maxVal > 0.05 ? Math.min(1, tensor28[i] / maxVal) : tensor28[i];
    if (v < 0.04) v = 0;
    tensor28[i] = v;

    if (previewImg) {
      const shade = Math.round((1 - v) * 255);
      previewImg.data[i * 4] = shade;
      previewImg.data[i * 4 + 1] = shade;
      previewImg.data[i * 4 + 2] = shade;
      previewImg.data[i * 4 + 3] = 255;
    }
  }
  if (previewImg) {
    sctx.putImageData(previewImg, 0, 0);
    tensorPreviewDataUrl = small.toDataURL('image/png');
  }

  return { cutoutDataUrl, tensorPreviewDataUrl, tensor28 };
}

/**
 * 5-Stage Spatial Segmenter (ported faithfully from Sigil Draw Pad v1)
 * + QuickDraw CNN & Condense v4 MLP Recognizer.
 */
export class GlyphRecognizer {
  private state: RecognizerState = {
    mode: 'loading',
    note: 'Initializing recognizer…',
    compiledModels: null,
    classLabels: DEFAULT_CLASS_LABELS,
    activeSavedModel: null,
    activeModelType: 'mlp',
    activeFeatureBackbone: 'quickdraw-512',
  };

  private initPromise: Promise<void> | null = null;
  private cachedMlpJson: MlpModelFile | null = null;
  private readbackCanvas: HTMLCanvasElement | null = null;

  public getStatus(): {
    mode: RecognizerState['mode'];
    note: string;
    activeModelId: string | null;
    activeModelName: string | null;
    activeModelType: ModelRuntimeType;
    activeFeatureBackbone: FeatureBackbone;
  } {
    return {
      mode: this.state.mode,
      note: this.state.note,
      activeModelId: this.state.activeSavedModel?.id ?? null,
      activeModelName: this.state.activeSavedModel?.name ?? null,
      activeModelType: this.state.activeModelType,
      activeFeatureBackbone: this.state.activeFeatureBackbone,
    };
  }

  /**
   * Activates an imported MLP or SVM model immediately for both live duel recognition
   * and the Admin Model Manager test pad. Pass `null` to revert to the built-in model.
   */
  public setActiveModel(model: SavedModel | null): void {
    if (!model) {
      this.state = {
        ...this.state,
        activeSavedModel: null,
        activeModelType: 'mlp',
        activeFeatureBackbone: 'quickdraw-512',
        classLabels: this.state.compiledModels?.classLabels ?? DEFAULT_CLASS_LABELS,
        note: this.state.compiledModels
          ? 'QuickDraw CNN + 9 Core Sigils MLP (Built-in)'
          : 'CNN weights unavailable — load group1-shard1of1.bin in Dev Console',
      };
      return;
    }

    const modelType: ModelRuntimeType =
      model.modelType === 'svm' || (!model.weights?.length && model.svmData) ? 'svm' : 'mlp';
    const backbone: FeatureBackbone =
      model.featureBackbone === 'pixels-784' ? 'pixels-784' : 'quickdraw-512';
    const labels =
      model.classLabels?.length
        ? model.classLabels
        : modelType === 'svm'
          ? model.svmData?.classLabels ?? DEFAULT_CLASS_LABELS
          : DEFAULT_CLASS_LABELS;

    this.state = {
      ...this.state,
      activeSavedModel: model,
      activeModelType: modelType,
      activeFeatureBackbone: backbone,
      classLabels: labels,
      note:
        modelType === 'svm'
          ? `SVM ${model.svmData?.kernel?.toUpperCase() ?? 'RBF'} (${model.name}) · ${backbone}`
          : `MLP (${model.name}) · ${backbone}`,
    };
  }

  public init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.loadModels();
    return this.initPromise;
  }

  private async ensureMlpJson(): Promise<MlpModelFile> {
    if (this.cachedMlpJson) return this.cachedMlpJson;
    const mlpRes = await fetchWithAssetFallback(MLP_JSON_URLS);
    const parsedRaw = (await mlpRes.json()) as MlpModelFile & { mlpModel?: MlpModelFile };
    const parsed = parsedRaw.mlpModel ?? parsedRaw;
    this.cachedMlpJson = parsed;
    return parsed;
  }

  private async loadFromBuffer(
    rawBuffer: ArrayBuffer,
    labelName: string,
  ): Promise<{ bytes: number; buffer: ArrayBuffer }> {
    const [modelJsonRes, mlpJson] = await Promise.all([
      fetchWithAssetFallback(MODEL_JSON_URLS),
      this.ensureMlpJson(),
    ]);

    const modelJson = (await modelJsonRes.json()) as CnnModelJson;
    const expectedBytes = computeExpectedWeightBytes(modelJson);
    const weightData = decodeMaybeBase64Shard(rawBuffer, expectedBytes);
    const compiledModels = compilePureGlyphModels(
      modelJson,
      weightData,
      mlpJson,
      DEFAULT_CLASS_LABELS,
    );

    this.state = {
      ...this.state,
      mode: 'tfjs',
      note: this.state.activeSavedModel
        ? this.state.note
        : `QuickDraw CNN + 9 Core Sigils MLP (${labelName})`,
      compiledModels,
      classLabels: this.state.activeSavedModel
        ? this.state.classLabels
        : compiledModels.classLabels,
    };
    return { bytes: weightData.byteLength, buffer: weightData };
  }

  private async loadModels(): Promise<void> {
    try {
      await this.ensureMlpJson();

      // 1. Primary path: binary shard loaded from external CDN or local static asset
      try {
        const binRes = await fetchWithAssetFallback(SHARD_BIN_URLS);
        const buf = await binRes.arrayBuffer();
        await this.loadFromBuffer(buf, 'Active');
        return;
      } catch {
        // Fall through to IndexedDB cached shard
      }

      // 2. Fallback to previously saved local shard in IndexedDB
      const cached = await loadShardFromCache();
      if (cached && cached.buffer.byteLength > 0) {
        await this.loadFromBuffer(cached.buffer, `${cached.name} · cached`);
        return;
      }

      throw new Error('group1-shard1of1.bin not available');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.state = {
        ...this.state,
        mode: 'geometric-fallback',
        note: 'CNN weights unavailable — load group1-shard1of1.bin in Dev Console',
      };
      console.info(
        '[GlyphRecognizer] QuickDraw CNN shard unavailable; running segmenter + geometric fallback.',
        msg,
      );
    }
  }

  /**
   * Lets the user load `group1-shard1of1.bin` (raw binary or base64 text) directly in-browser
   * and caches it in IndexedDB so it loads automatically on future visits.
   */
  public async loadWeightsFromFile(binFile: File): Promise<{ ok: boolean; message: string }> {
    try {
      const rawBuffer = await binFile.arrayBuffer();
      const { bytes, buffer } = await this.loadFromBuffer(rawBuffer, binFile.name);
      await saveShardToCache(binFile.name, buffer);

      return {
        ok: true,
        message: `Loaded & saved ${binFile.name} (${(bytes / 1024).toFixed(0)} KB). Real CNN + MLP active!`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        message: `Failed to load weights shard: ${msg}`,
      };
    }
  }

  /**
   * Runs the proven v1 spatial segmentation pipeline on the canvas pixels,
   * extracts crisp un-smudged cutouts + 28x28 tensors, and classifies each slot.
   */
  public async read(
    canvas: HTMLCanvasElement,
    strokes: Stroke[] = [],
    options?: { includePreviews?: boolean },
  ): Promise<RawReading> {
    await this.init();

    const srcW = canvas.width;
    const srcH = canvas.height;
    if (srcW === 0 || srcH === 0) {
      return {
        source: this.state.mode === 'tfjs' ? 'tfjs' : 'geometric-fallback',
        sigils: {},
        errors: [],
        stray: [],
      };
    }

    // Copy/downsample into a dedicated willReadFrequently readback canvas (<=330px)
    // so SpellCard's live display canvas stays GPU-accelerated and flood-fill avoids high-DPR blowup.
    const maxSrcDim = Math.max(srcW, srcH);
    const scaleDown = maxSrcDim > READBACK_MAX_DIM ? READBACK_MAX_DIM / maxSrcDim : 1;
    const w = Math.max(1, Math.round(srcW * scaleDown));
    const h = Math.max(1, Math.round(srcH * scaleDown));
    this.readbackCanvas = getScratchCanvas(this.readbackCanvas, w, h);
    const rctx = this.readbackCanvas.getContext('2d', { willReadFrequently: true });
    if (!rctx) {
      return {
        source: this.state.mode === 'tfjs' ? 'tfjs' : 'geometric-fallback',
        sigils: {},
        errors: [],
        stray: [],
      };
    }
    rctx.clearRect(0, 0, w, h);
    rctx.imageSmoothingEnabled = true;
    rctx.imageSmoothingQuality = 'high';
    rctx.drawImage(canvas, 0, 0, w, h);

    const imgData = rctx.getImageData(0, 0, w, h);
    // Derive pixel scale from readback dimensions so mobile zoom/DPR shifts stay accurate
    const dpr = Math.max(1, Math.min(w, h) / 330);
    const globalGapTolerance = 2 * dpr;
    const includePreviews = Boolean(options?.includePreviews);

    // ── STAGE 1: Global flood fill & adaptive noise filtering (exact v1 math) ──
    const { labels, blobs: allBlobs } = floodFillLabel(
      imgData,
      w,
      h,
      ALPHA_THRESHOLD,
      null,
      globalGapTolerance,
    );

    if (allBlobs.length === 0) {
      return {
        source: this.state.mode === 'tfjs' ? 'tfjs' : 'geometric-fallback',
        sigils: {},
        errors: [],
        stray: [],
      };
    }

    const dprArea = dpr * dpr;
    const minDustFloor = Math.max(18, Math.round(18 * dprArea));
    const maxNoiseCap = Math.round(95 * dprArea);

    let globalNoiseThreshold: number;
    let blobs: SegBlob[];
    if (allBlobs.length >= MIN_BLOBS_FOR_MEAN_FILTER) {
      const sortedCounts = allBlobs.map((b) => b.pixelCount).sort((a, b) => a - b);
      const medianPixelCount = sortedCounts[Math.floor(sortedCounts.length / 2)];
      // Cap adaptive threshold so a large center element never wipes out small multi-stroke form segments
      globalNoiseThreshold = Math.min(
        maxNoiseCap,
        Math.max(minDustFloor, Math.round(medianPixelCount * 0.2)),
      );
      blobs = allBlobs.filter((b) => b.pixelCount >= globalNoiseThreshold);
    } else {
      globalNoiseThreshold = Math.min(maxNoiseCap, Math.max(minDustFloor, ABSOLUTE_FLOOR_PIXELS));
      blobs = allBlobs.filter((b) => b.pixelCount >= globalNoiseThreshold);
    }

    if (blobs.length === 0) {
      return {
        source: this.state.mode === 'tfjs' ? 'tfjs' : 'geometric-fallback',
        sigils: {},
        errors: [],
        stray: [],
      };
    }

    const cx = w / 2;
    const cy = h / 2;
    const minDim = Math.min(w, h);
    const GAP_TOLERANCE_PX = 3 * dpr;

    const centroid = (b: SegBlob) => ({
      x: (b.minX + b.maxX) / 2,
      y: (b.minY + b.maxY) / 2,
    });

    const innermostPoint = (box: SegBounds) => {
      const pts = [
        { x: box.minX, y: box.minY },
        { x: box.maxX, y: box.minY },
        { x: box.minX, y: box.maxY },
        { x: box.maxX, y: box.maxY },
        { x: (box.minX + box.maxX) / 2, y: box.minY },
        { x: (box.minX + box.maxX) / 2, y: box.maxY },
        { x: box.minX, y: (box.minY + box.maxY) / 2 },
        { x: box.maxX, y: (box.minY + box.maxY) / 2 },
      ];
      let best = pts[0];
      let bestDist = Infinity;
      for (const p of pts) {
        const d = (p.x - cx) ** 2 + (p.y - cy) ** 2;
        if (d < bestDist) {
          bestDist = d;
          best = p;
        }
      }
      return best;
    };

    const axisAlignedScore = (b: SegBlob, dir: CardinalSlot): number => {
      const c = centroid(b);
      const dx = c.x - cx;
      const dy = c.y - cy;
      if (dir === 'E') return dx - Math.abs(dy) * CROSS_AXIS_PENALTY;
      if (dir === 'W') return -dx - Math.abs(dy) * CROSS_AXIS_PENALTY;
      if (dir === 'S') return dy - Math.abs(dx) * CROSS_AXIS_PENALTY;
      return -dy - Math.abs(dx) * CROSS_AXIS_PENALTY; // N
    };

    const originalLabelsForRegionBlob = (regionLabels: Int32Array, regionBlob: SegBlob) => {
      const found = new Set<number>();
      for (let y = regionBlob.minY; y <= regionBlob.maxY; y++) {
        const row = y * w;
        for (let x = regionBlob.minX; x <= regionBlob.maxX; x++) {
          const idx = row + x;
          if (regionLabels[idx] !== regionBlob.label) continue;
          const globalLabel = labels[idx];
          if (globalLabel !== 0) found.add(globalLabel);
        }
      }
      return found;
    };

    // ── STAGE 2: Cardinal Anchor Detection (N, S, E, W) ──
    const directionBoxes: Partial<Record<CardinalSlot, SegBounds>> = {};
    const centerGuardRadius = minDim * 0.21;
    const minCardinalScore = minDim * 0.16;
    const cardinalMergeRadius = minDim * 0.13;
    const usedLabels = new Set<number>();
    const isolatedRegions: Partial<Record<SlotKey, IsolatedRegion>> = {};
    const errors: RawRecognizerError[] = [];

    for (const dir of ['N', 'S', 'E', 'W'] as CardinalSlot[]) {
      let bestBlob: SegBlob | null = null;
      let bestScore = minCardinalScore;

      for (const blob of blobs) {
        if (usedLabels.has(blob.label)) continue;

        // Protect center element from ever being misclassified as a cardinal anchor
        const spansExactCenter =
          blob.minX < cx && blob.maxX > cx && blob.minY < cy && blob.maxY > cy;
        if (spansExactCenter) continue;

        const c = centroid(blob);
        if (Math.abs(c.x - cx) < centerGuardRadius && Math.abs(c.y - cy) < centerGuardRadius) {
          continue;
        }

        const score = axisAlignedScore(blob, dir);
        if (score > bestScore) {
          bestScore = score;
          bestBlob = blob;
        }
      }

      if (bestBlob) {
        // Group any tightly adjacent multi-stroke fragments of the same cardinal anchor
        const cluster: SegBlob[] = [bestBlob];
        const bestCenter = centroid(bestBlob);
        for (const other of blobs) {
          if (other.label === bestBlob.label || usedLabels.has(other.label)) continue;
          const oc = centroid(other);
          if (Math.abs(oc.x - cx) < centerGuardRadius && Math.abs(oc.y - cy) < centerGuardRadius) {
            continue;
          }
          if (axisAlignedScore(other, dir) <= minCardinalScore * 0.75) continue;
          const dist = Math.hypot(oc.x - bestCenter.x, oc.y - bestCenter.y);
          if (dist <= cardinalMergeRadius) {
            cluster.push(other);
          }
        }

        const mergedBox: SegBounds = {
          minX: Math.min(...cluster.map((b) => b.minX)),
          minY: Math.min(...cluster.map((b) => b.minY)),
          maxX: Math.max(...cluster.map((b) => b.maxX)),
          maxY: Math.max(...cluster.map((b) => b.maxY)),
        };
        const mergedLabels = new Set(cluster.map((b) => b.label));
        for (const lbl of mergedLabels) usedLabels.add(lbl);

        directionBoxes[dir] = mergedBox;
        isolatedRegions[dir] = {
          slot: dir,
          labelGrid: labels,
          acceptedLabels: mergedLabels,
          box: mergedBox,
          pixelCount: cluster.reduce((s, b) => s + b.pixelCount, 0),
          clipped: false,
          clippedEdges: [],
        };
      }
    }

    const foundDirs = Object.keys(directionBoxes) as CardinalSlot[];

    // ── STAGE 3: Center Effector Isolation (C) ──
    // Each cardinal anchor bounds only its own side so partial cardinal layouts (e.g. N+E)
    // never slice the center element in half. Keep center radius tight around SLOT_GUIDE_BOX.C
    // (0.36..0.64) so corner form sigils (NW/NE/SW/SE) never leak into effectorBounds and inflate C's box.
    const maxCenterRadius = minDim * 0.225;
    const defaultCenterHalf = minDim * 0.205;
    const wallMargin = Math.max(4 * dpr, minDim * 0.025);

    let effMinX = directionBoxes.W
      ? Math.max(cx - maxCenterRadius, innermostPoint(directionBoxes.W).x + wallMargin)
      : cx - defaultCenterHalf;
    let effMaxX = directionBoxes.E
      ? Math.min(cx + maxCenterRadius, innermostPoint(directionBoxes.E).x - wallMargin)
      : cx + defaultCenterHalf;
    let effMinY = directionBoxes.N
      ? Math.max(cy - maxCenterRadius, innermostPoint(directionBoxes.N).y + wallMargin)
      : cy - defaultCenterHalf;
    let effMaxY = directionBoxes.S
      ? Math.min(cy + maxCenterRadius, innermostPoint(directionBoxes.S).y - wallMargin)
      : cy + defaultCenterHalf;

    const minSpan = minDim * 0.14;
    if (effMaxX - effMinX < minSpan) {
      effMinX = cx - minDim * 0.19;
      effMaxX = cx + minDim * 0.19;
    }
    if (effMaxY - effMinY < minSpan) {
      effMinY = cy - minDim * 0.19;
      effMaxY = cy + minDim * 0.19;
    }

    const effectorBounds: SegBounds = {
      minX: Math.max(0, Math.floor(effMinX)),
      minY: Math.max(0, Math.floor(effMinY)),
      maxX: Math.min(w - 1, Math.ceil(effMaxX)),
      maxY: Math.min(h - 1, Math.ceil(effMaxY)),
    };

    const { accepted: rawEffCandidates, labels: effLabels } = resolveRegionSigil(
      imgData,
      w,
      h,
      ALPHA_THRESHOLD,
      effectorBounds,
      GAP_TOLERANCE_PX,
      globalNoiseThreshold,
    );

    const globalBlobByLabel = new Map<number, SegBlob>();
    for (const gb of allBlobs) {
      globalBlobByLabel.set(gb.label, gb);
    }
    const cornerExclusionOffset = minDim * 0.185;

    // Exclude any regional fragment that already belongs to a cardinal anchor or is actually
    // a diagonal corner sigil merely poking an edge into effectorBounds.
    const effectorCandidates = rawEffCandidates.filter((cb) => {
      const globals = originalLabelsForRegionBlob(effLabels, cb);
      if (globals.size === 0) return false;
      for (const lbl of globals) {
        if (usedLabels.has(lbl)) return false;
      }

      const localC = centroid(cb);
      if (
        Math.abs(localC.x - cx) > cornerExclusionOffset &&
        Math.abs(localC.y - cy) > cornerExclusionOffset
      ) {
        return false;
      }

      if (cb.touchesBoundsEdge) {
        for (const lbl of globals) {
          const gb = globalBlobByLabel.get(lbl);
          if (!gb) continue;
          const gc = centroid(gb);
          if (
            Math.abs(gc.x - cx) > cornerExclusionOffset &&
            Math.abs(gc.y - cy) > cornerExclusionOffset
          ) {
            return false;
          }
        }
      }

      return true;
    });

    let effectorBox: SegBounds | null = null;
    if (effectorCandidates.length > 0) {
      const ex0 = Math.min(...effectorCandidates.map((b) => b.minX));
      const ey0 = Math.min(...effectorCandidates.map((b) => b.minY));
      const ex1 = Math.max(...effectorCandidates.map((b) => b.maxX));
      const ey1 = Math.max(...effectorCandidates.map((b) => b.maxY));
      const effPixelCount = effectorCandidates.reduce((s, b) => s + b.pixelCount, 0);

      const wWallX = directionBoxes.W
        ? innermostPoint(directionBoxes.W).x + wallMargin
        : -Infinity;
      const eWallX = directionBoxes.E
        ? innermostPoint(directionBoxes.E).x - wallMargin
        : Infinity;
      const nWallY = directionBoxes.N
        ? innermostPoint(directionBoxes.N).y + wallMargin
        : -Infinity;
      const sWallY = directionBoxes.S
        ? innermostPoint(directionBoxes.S).y - wallMargin
        : Infinity;

      const wallHitTol = 1.5 * dpr;
      const clippedEdges: string[] = [];
      if (foundDirs.length > 0) {
        const leftWallActive = Boolean(
          directionBoxes.W &&
            wWallX > cx - maxCenterRadius &&
            wWallX >= effMinX - wallHitTol,
        );
        const rightWallActive = Boolean(
          directionBoxes.E &&
            eWallX < cx + maxCenterRadius &&
            eWallX <= effMaxX + wallHitTol,
        );
        const topWallActive = Boolean(
          directionBoxes.N &&
            nWallY > cy - maxCenterRadius &&
            nWallY >= effMinY - wallHitTol,
        );
        const bottomWallActive = Boolean(
          directionBoxes.S &&
            sWallY < cy + maxCenterRadius &&
            sWallY >= effMaxY - wallHitTol,
        );
        for (const cb of effectorCandidates) {
          if (
            leftWallActive &&
            (cb.touchedEdges.left || effMinX < wWallX - wallHitTol) &&
            cb.minX <= wWallX + wallHitTol &&
            !clippedEdges.includes('left')
          ) {
            clippedEdges.push('left');
          }
          if (
            rightWallActive &&
            (cb.touchedEdges.right || effMaxX > eWallX + wallHitTol) &&
            cb.maxX >= eWallX - wallHitTol &&
            !clippedEdges.includes('right')
          ) {
            clippedEdges.push('right');
          }
          if (
            topWallActive &&
            (cb.touchedEdges.top || effMinY < nWallY - wallHitTol) &&
            cb.minY <= nWallY + wallHitTol &&
            !clippedEdges.includes('top')
          ) {
            clippedEdges.push('top');
          }
          if (
            bottomWallActive &&
            (cb.touchedEdges.bottom || effMaxY > sWallY + wallHitTol) &&
            cb.maxY >= sWallY - wallHitTol &&
            !clippedEdges.includes('bottom')
          ) {
            clippedEdges.push('bottom');
          }
        }
      }

      effectorBox = { minX: ex0, minY: ey0, maxX: ex1, maxY: ey1 };
      isolatedRegions.C = {
        slot: 'C',
        labelGrid: effLabels,
        acceptedLabels: new Set(effectorCandidates.map((b) => b.label)),
        box: effectorBox,
        pixelCount: effPixelCount,
        clipped: clippedEdges.length > 0,
        clippedEdges,
      };

      if (clippedEdges.length > 0) {
        errors.push({
          code: 'clipped',
          slot: 'C',
          detail: `Center effector touched encroaching cardinal anchor wall(s): ${clippedEdges.join(', ')}.`,
        });
      }

      for (const cb of effectorCandidates) {
        const wholeLabels = originalLabelsForRegionBlob(effLabels, cb);
        for (const lbl of wholeLabels) usedLabels.add(lbl);
      }
    }

    // ── STAGE 4: Diagonal Form Isolation (NE, SE, SW, NW) ──
    // Bound each corner cleanly to its quadrant and merge all unused strokes within that corner
    // so multi-stroke forms (like >>> Dash and >< Compress) are extracted as one complete sigil.
    const cornerDefs: Array<{
      corner: DiagonalSlot;
      isLeft: boolean;
      isTop: boolean;
    }> = [
      { corner: 'NW', isLeft: true, isTop: true },
      { corner: 'NE', isLeft: false, isTop: true },
      { corner: 'SW', isLeft: true, isTop: false },
      { corner: 'SE', isLeft: false, isTop: false },
    ];

    const quadrantMargin = minDim * 0.03;

    for (const { corner, isLeft, isTop } of cornerDefs) {
      const minX = isLeft ? 0 : Math.floor(cx - quadrantMargin);
      const maxX = isLeft ? Math.ceil(cx + quadrantMargin) : w - 1;
      const minY = isTop ? 0 : Math.floor(cy - quadrantMargin);
      const maxY = isTop ? Math.ceil(cy + quadrantMargin) : h - 1;

      const bounds: SegBounds = { minX, minY, maxX, maxY };
      const { accepted: cornerCandidatesRaw, labels: cornerLabels } = resolveRegionSigil(
        imgData,
        w,
        h,
        ALPHA_THRESHOLD,
        bounds,
        GAP_TOLERANCE_PX,
        globalNoiseThreshold,
      );

      const candidates = cornerCandidatesRaw.filter((cb) => {
        const wholeLabels = originalLabelsForRegionBlob(cornerLabels, cb);
        if (wholeLabels.size === 0) return false;
        for (const lbl of wholeLabels) {
          if (usedLabels.has(lbl)) return false;
        }
        // Confirm centroid genuinely lies inside this corner's quadrant
        const c = centroid(cb);
        if (isLeft && c.x > cx) return false;
        if (!isLeft && c.x < cx) return false;
        if (isTop && c.y > cy) return false;
        if (!isTop && c.y < cy) return false;
        return true;
      });

      if (candidates.length === 0) continue;

      const acceptedCornerLabels = new Set<number>();
      for (const cb of candidates) {
        acceptedCornerLabels.add(cb.label);
        const wholeLabels = originalLabelsForRegionBlob(cornerLabels, cb);
        for (const lbl of wholeLabels) usedLabels.add(lbl);
      }

      isolatedRegions[corner] = {
        slot: corner,
        labelGrid: cornerLabels,
        acceptedLabels: acceptedCornerLabels,
        box: {
          minX: Math.min(...candidates.map((b) => b.minX)),
          minY: Math.min(...candidates.map((b) => b.minY)),
          maxX: Math.max(...candidates.map((b) => b.maxX)),
          maxY: Math.max(...candidates.map((b) => b.maxY)),
        },
        pixelCount: candidates.reduce((s, b) => s + b.pixelCount, 0),
        clipped: false,
        clippedEdges: [],
      };
    }

    // ── STAGE 5: Crisp Cutout Extraction + Classification ──
    // Compute visual bounding boxes strictly from solid core ink pixels (alpha >= 110) so faint
    // anti-aliased fringe pixels never inflate detected bounds beyond the actual drawn/stamped ink,
    // while keeping full smooth ink for the 28x28 CNN cutout.
    const TIGHT_INK_ALPHA = 110;
    const computeTightRegionBox = (region: IsolatedRegion): NormalizedBox => {
      const data = imgData.data;
      let tMinX = w;
      let tMinY = h;
      let tMaxX = -1;
      let tMaxY = -1;
      for (let y = region.box.minY; y <= region.box.maxY; y++) {
        const row = y * w;
        for (let x = region.box.minX; x <= region.box.maxX; x++) {
          const idx = row + x;
          if (!region.acceptedLabels.has(region.labelGrid[idx])) continue;
          if (data[idx * 4 + 3] < TIGHT_INK_ALPHA) continue;
          if (x < tMinX) tMinX = x;
          if (x > tMaxX) tMaxX = x;
          if (y < tMinY) tMinY = y;
          if (y > tMaxY) tMaxY = y;
        }
      }
      if (tMaxX < tMinX || tMaxY < tMinY) {
        return {
          x: region.box.minX / w,
          y: region.box.minY / h,
          w: Math.max(1, region.box.maxX - region.box.minX + 1) / w,
          h: Math.max(1, region.box.maxY - region.box.minY + 1) / h,
        };
      }
      return {
        x: tMinX / w,
        y: tMinY / h,
        w: Math.max(1, tMaxX - tMinX + 1) / w,
        h: Math.max(1, tMaxY - tMinY + 1) / h,
      };
    };

    const sigils: Partial<Record<SlotKey, RawSigilReading>> = {};
    for (const [slotKey, region] of Object.entries(isolatedRegions) as Array<
      [SlotKey, IsolatedRegion]
    >) {
      const box = computeTightRegionBox(region);

      const cutout = prepareCutoutAndTensor(imgData, w, region, includePreviews);
      const prediction = await this.classifyRegion(
        slotKey,
        region,
        cutout.tensor28,
        box,
        w,
        strokes,
      );

      sigils[slotKey] = {
        slot: slotKey,
        mlLabel: prediction.mlLabel,
        confidence: prediction.confidence,
        box,
        alternatives: prediction.alternatives,
        clipped: region.clipped,
        pixelCount: region.pixelCount,
        cutoutDataUrl: cutout.cutoutDataUrl,
        tensorPreviewDataUrl: cutout.tensorPreviewDataUrl,
      };
    }

    // Unclaimed valid global blobs are reported as stray ink (also tightened to solid core ink)
    const stray: NormalizedBox[] = [];
    for (const b of blobs) {
      if (usedLabels.has(b.label)) continue;
      const data = imgData.data;
      let tMinX = w;
      let tMinY = h;
      let tMaxX = -1;
      let tMaxY = -1;
      for (let y = b.minY; y <= b.maxY; y++) {
        const row = y * w;
        for (let x = b.minX; x <= b.maxX; x++) {
          const idx = row + x;
          if (labels[idx] !== b.label) continue;
          if (data[idx * 4 + 3] < TIGHT_INK_ALPHA) continue;
          if (x < tMinX) tMinX = x;
          if (x > tMaxX) tMaxX = x;
          if (y < tMinY) tMinY = y;
          if (y > tMaxY) tMaxY = y;
        }
      }
      if (tMaxX >= tMinX && tMaxY >= tMinY) {
        stray.push({
          x: tMinX / w,
          y: tMinY / h,
          w: Math.max(1, tMaxX - tMinX + 1) / w,
          h: Math.max(1, tMaxY - tMinY + 1) / h,
        });
      } else {
        stray.push({
          x: b.minX / w,
          y: b.minY / h,
          w: Math.max(1, b.maxX - b.minX + 1) / w,
          h: Math.max(1, b.maxY - b.minY + 1) / h,
        });
      }
    }

    return {
      source: this.state.mode === 'tfjs' ? 'tfjs' : 'geometric-fallback',
      sigils,
      errors,
      stray,
    };
  }

  private async classifyRegion(
    slot: SlotKey,
    region: IsolatedRegion,
    tensor28: Float32Array,
    normBox: NormalizedBox,
    canvasW: number,
    strokes: Stroke[],
  ): Promise<{
    mlLabel: string;
    confidence: number;
    alternatives: Array<{ label: string; confidence: number }>;
  }> {
    // 1. If a quick-stamped symbol's label is NOT in the active model's trained classes
    //    (e.g. casting Lightning while an older 10-class model without `eff-lighting` is active),
    //    honor the stamped sigil directly instead of misclassifying it into an older class.
    const expectedRole = SLOT_ROLE[slot];
    const overlappingStamps = strokes.filter((st) => {
      if (!st.stampLabel || st.points.length === 0) return false;
      if (SIGIL_TABLE[st.stampLabel]?.role !== expectedRole) return false;
      let sx = 0;
      let sy = 0;
      for (const p of st.points) {
        sx += p.x;
        sy += p.y;
      }
      const cx = sx / st.points.length;
      const cy = sy / st.points.length;
      const pad = 0.04;
      return (
        cx >= normBox.x - pad &&
        cx <= normBox.x + normBox.w + pad &&
        cy >= normBox.y - pad &&
        cy <= normBox.y + normBox.h + pad
      );
    });

    let topStampedLabel: string | null = null;
    if (overlappingStamps.length > 0) {
      const counts = new Map<string, number>();
      for (const s of overlappingStamps) {
        counts.set(s.stampLabel!, (counts.get(s.stampLabel!) ?? 0) + 1);
      }
      topStampedLabel = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0][0];
    }

    if (topStampedLabel) {
      return {
        mlLabel: topStampedLabel,
        confidence: 0.96,
        alternatives: [],
      };
    }

    // 2. Active custom pixels-784 model runs even if QuickDraw CNN shard isn't loaded
    const hasCustomModel = Boolean(this.state.activeSavedModel);
    const needsCnn = !hasCustomModel || this.state.activeFeatureBackbone === 'quickdraw-512';
    if (
      (hasCustomModel && !needsCnn) ||
      (this.state.mode === 'tfjs' && this.state.compiledModels)
    ) {
      return this.runTfjsInference(tensor28, slot);
    }

    // 3. Fallback quick-stamp match when TF.js/CNN weights aren't loaded yet
    if (topStampedLabel) {
      return {
        mlLabel: topStampedLabel,
        confidence: 0.96,
        alternatives: [],
      };
    }

    // 4. Geometric fallback when QuickDraw group1-shard1of1.bin is not yet loaded
    return this.runGeometricClassifier(slot, region, normBox, canvasW, strokes);
  }

  /**
   * Preprocesses a standalone single-sigil crop canvas (e.g. from Admin Live Test Pad)
   * into a crisp centered 28x28 normalized tensor and runs the currently active model
   * (built-in CNN+MLP, imported MLP, or imported linear/RBF SVM).
   */
  public async recognizeCropCanvas(
    cropCanvas: HTMLCanvasElement,
    options?: {
      allowedClasses?: string[];
      excludedClasses?: string[];
      role?: SigilRole;
    },
  ): Promise<{
    label: string;
    confidence: number;
    alternatives: Array<{ label: string; confidence: number }>;
    confidences: Record<string, number>;
    modelType: ModelRuntimeType;
    featureBackbone: FeatureBackbone;
    source: 'active-svm' | 'active-mlp' | 'builtin-cnn-mlp' | 'unavailable';
    tensorPreviewDataUrl: string;
  }> {
    await this.init();

    // Extract ink bounding box from crop canvas and normalize to 28x28
    const sw = cropCanvas.width;
    const sh = cropCanvas.height;
    const sctx = cropCanvas.getContext('2d', { willReadFrequently: true });
    if (!sctx || sw === 0 || sh === 0) {
      return {
        label: '__unknown__',
        confidence: 0,
        alternatives: [],
        confidences: {},
        modelType: this.state.activeModelType,
        featureBackbone: this.state.activeFeatureBackbone,
        source: 'unavailable',
        tensorPreviewDataUrl: '',
      };
    }

    const srcData = sctx.getImageData(0, 0, sw, sh).data;
    let minX = sw;
    let minY = sh;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const p = (y * sw + x) * 4;
        const lum = (srcData[p] + srcData[p + 1] + srcData[p + 2]) / 3;
        const alpha = srcData[p + 3];
        if (alpha > 20 && lum < 235) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    const small = document.createElement('canvas');
    small.width = 28;
    small.height = 28;
    const tctx = small.getContext('2d')!;
    tctx.fillStyle = '#ffffff';
    tctx.fillRect(0, 0, 28, 28);

    if (maxX >= minX && maxY >= minY) {
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const maxDim = Math.max(bw, bh);
      const pad = Math.max(2, Math.round(maxDim * 0.16));
      const side = maxDim + pad * 2;
      const tmp = document.createElement('canvas');
      tmp.width = side;
      tmp.height = side;
      const xctx = tmp.getContext('2d')!;
      xctx.fillStyle = '#ffffff';
      xctx.fillRect(0, 0, side, side);
      const ox = Math.floor((side - bw) / 2);
      const oy = Math.floor((side - bh) / 2);
      xctx.drawImage(cropCanvas, minX, minY, bw, bh, ox, oy, bw, bh);
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(tmp, 0, 0, 28, 28);
    }

    const smallData = tctx.getImageData(0, 0, 28, 28).data;
    const tensor28 = new Float32Array(28 * 28);
    let maxVal = 0;
    for (let i = 0; i < 784; i++) {
      const lum = (smallData[i * 4] + smallData[i * 4 + 1] + smallData[i * 4 + 2]) / 3;
      const ink = 1 - lum / 255;
      tensor28[i] = ink;
      if (ink > maxVal) maxVal = ink;
    }
    const previewImg = tctx.createImageData(28, 28);
    for (let i = 0; i < 784; i++) {
      let v = maxVal > 0.05 ? Math.min(1, tensor28[i] / maxVal) : tensor28[i];
      if (v < 0.04) v = 0;
      tensor28[i] = v;
      const shade = Math.round((1 - v) * 255);
      previewImg.data[i * 4] = shade;
      previewImg.data[i * 4 + 1] = shade;
      previewImg.data[i * 4 + 2] = shade;
      previewImg.data[i * 4 + 3] = 255;
    }
    tctx.putImageData(previewImg, 0, 0);
    const tensorPreviewDataUrl = small.toDataURL('image/png');

    if (maxX < minX || maxY < minY) {
      return {
        label: '__unknown__',
        confidence: 0,
        alternatives: [],
        confidences: {},
        modelType: this.state.activeModelType,
        featureBackbone: this.state.activeFeatureBackbone,
        source: 'unavailable',
        tensorPreviewDataUrl,
      };
    }

    const allowedClasses =
      options?.allowedClasses ??
      (options?.role ? getAllowedLabelsForRole(options.role) : undefined);

    const activeModel = this.state.activeSavedModel;
    const backbone = activeModel ? this.state.activeFeatureBackbone : 'quickdraw-512';

    const getFeatureVector = (): Float32Array | null => {
      if (backbone === 'pixels-784') {
        return tensor28;
      }
      if (!this.state.compiledModels) return null;
      return extractQuickDrawEmbedding512(tensor28, this.state.compiledModels.convBlocks);
    };

    if (activeModel && this.state.activeModelType === 'svm' && activeModel.svmData) {
      const vec = getFeatureVector();
      if (!vec) {
        return {
          label: '__unknown__',
          confidence: 0,
          alternatives: [],
          confidences: {},
          modelType: 'svm',
          featureBackbone: backbone,
          source: 'unavailable',
          tensorPreviewDataUrl,
        };
      }
      const res = predictWithSvmModel(vec, activeModel.svmData, {
        allowedClasses,
        excludedClasses: options?.excludedClasses,
        temperature: 1.4,
      });
      return {
        label: res.label,
        confidence: res.confidence,
        alternatives: res.ranked.slice(1, 5).map((r) => ({ label: r.label, confidence: r.confidence })),
        confidences: res.confidences,
        modelType: 'svm',
        featureBackbone: backbone,
        source: 'active-svm',
        tensorPreviewDataUrl,
      };
    }

    if (activeModel && activeModel.weights && activeModel.weights.length >= 4) {
      const vec = getFeatureVector();
      if (!vec) {
        return {
          label: '__unknown__',
          confidence: 0,
          alternatives: [],
          confidences: {},
          modelType: 'mlp',
          featureBackbone: backbone,
          source: 'unavailable',
          tensorPreviewDataUrl,
        };
      }
      const probs = predictWithMlpWeights(vec, {
        classLabels: activeModel.classLabels,
        weights: activeModel.weights,
      });
      const labels = activeModel.classLabels;
      const excluded = new Set(options?.excludedClasses ?? []);
      const allowed = allowedClasses && allowedClasses.length > 0 ? new Set(allowedClasses) : null;
      const rawRanked = probs
        .map((confidence, idx) => ({ label: labels[idx] ?? '__unknown__', confidence }))
        .sort((a, b) => b.confidence - a.confidence);
      const filtered = rawRanked.filter(
        (r) =>
          r.label !== '__unknown__' &&
          !excluded.has(r.label) &&
          (!allowed || allowed.has(r.label)),
      );
      const sum = filtered.reduce((acc, r) => acc + r.confidence, 0) || 1;
      const confidences: Record<string, number> = {};
      rawRanked.forEach((r) => {
        confidences[r.label] = r.confidence;
      });
      const norm = filtered.map((r) => ({ label: r.label, confidence: r.confidence / sum }));
      return {
        label: norm[0]?.label ?? '__unknown__',
        confidence: norm[0]?.confidence ?? 0,
        alternatives: norm.slice(1, 5),
        confidences,
        modelType: 'mlp',
        featureBackbone: backbone,
        source: 'active-mlp',
        tensorPreviewDataUrl,
      };
    }

    if (!this.state.compiledModels) {
      return {
        label: '__unknown__',
        confidence: 0,
        alternatives: [],
        confidences: {},
        modelType: 'mlp',
        featureBackbone: 'quickdraw-512',
        source: 'unavailable',
        tensorPreviewDataUrl,
      };
    }

    const probs = runPureGlyphInference(tensor28, this.state.compiledModels);
    const labels = this.state.compiledModels.classLabels;
    const excluded = new Set(options?.excludedClasses ?? []);
    const allowed = allowedClasses && allowedClasses.length > 0 ? new Set(allowedClasses) : null;
    const rawRanked = probs
      .map((confidence, idx) => ({ label: labels[idx] ?? '__unknown__', confidence }))
      .sort((a, b) => b.confidence - a.confidence);
    const filtered = rawRanked.filter(
      (r) =>
        r.label !== '__unknown__' &&
        !excluded.has(r.label) &&
        (!allowed || allowed.has(r.label)),
    );
    const sum = filtered.reduce((acc, r) => acc + r.confidence, 0) || 1;
    const confidences: Record<string, number> = {};
    rawRanked.forEach((r) => {
      confidences[r.label] = r.confidence;
    });
    const norm = filtered.map((r) => ({ label: r.label, confidence: r.confidence / sum }));
    return {
      label: norm[0]?.label ?? '__unknown__',
      confidence: norm[0]?.confidence ?? 0,
      alternatives: norm.slice(1, 5),
      confidences,
      modelType: 'mlp',
      featureBackbone: 'quickdraw-512',
      source: 'builtin-cnn-mlp',
      tensorPreviewDataUrl,
    };
  }

  /**
   * Feeds the crisp 28×28 normalized tensor through the active recognizer head:
   * - SVM (`linear` / `rbf`) using z-score/L2 normalization + temperature softmax
   * - Custom imported MLP (`512 -> H -> C` or `784 -> H -> C`)
   * - Built-in QuickDraw CNN (512-D dense tanh) -> Condense v4 MLP
   * Strictly restricts output labels and alternatives to the dynamic valid role of `slot`.
   */
  private runTfjsInference(
    tensor28: Float32Array,
    slot: SlotKey,
  ): {
    mlLabel: string;
    confidence: number;
    alternatives: Array<{ label: string; confidence: number }>;
  } {
    const role = SLOT_ROLE[slot];
    const dynamicAllowed = getAllowedLabelsForRole(role);
    const allowedList = dynamicAllowed.length > 0 ? dynamicAllowed : ALLOWED_LABELS_BY_ROLE[role];
    const allowedSet = new Set(allowedList);

    const activeModel = this.state.activeSavedModel;
    const activeBackbone = activeModel ? this.state.activeFeatureBackbone : 'quickdraw-512';

    // Dual runtime branch A: Active pure-JS SVM
    if (activeModel && this.state.activeModelType === 'svm' && activeModel.svmData) {
      const vec =
        activeBackbone === 'pixels-784'
          ? tensor28
          : this.state.compiledModels
            ? extractQuickDrawEmbedding512(tensor28, this.state.compiledModels.convBlocks)
            : null;
      if (vec) {
        const res = predictWithSvmModel(vec, activeModel.svmData, {
          allowedClasses: allowedList,
          temperature: 1.4,
        });
        return {
          mlLabel: res.label,
          confidence: res.confidence,
          alternatives: res.ranked.slice(1, 4).map((r) => ({
            label: r.label,
            confidence: r.confidence,
          })),
        };
      }
    }

    // Dual runtime branch B: Active custom MLP (512-D or 784-D)
    let probs: number[];
    let labels: string[];
    if (activeModel && activeModel.weights && activeModel.weights.length >= 4) {
      const vec =
        activeBackbone === 'pixels-784'
          ? tensor28
          : this.state.compiledModels
            ? extractQuickDrawEmbedding512(tensor28, this.state.compiledModels.convBlocks)
            : null;
      if (vec) {
        probs = predictWithMlpWeights(vec, {
          classLabels: activeModel.classLabels,
          weights: activeModel.weights,
        });
        labels = activeModel.classLabels;
      } else {
        probs = runPureGlyphInference(tensor28, this.state.compiledModels!);
        labels = this.state.compiledModels!.classLabels;
      }
    } else {
      probs = runPureGlyphInference(tensor28, this.state.compiledModels!);
      labels = this.state.compiledModels!.classLabels;
    }

    const rawRanked = probs
      .map((confidence, idx) => ({
        label: labels[idx] ?? '__unknown__',
        confidence,
      }))
      .sort((a, b) => b.confidence - a.confidence);

    const nonUnknownRanked = rawRanked.filter((r) => r.label !== '__unknown__');
    const rawTopLabel = nonUnknownRanked[0]?.label ?? '__unknown__';
    const rawTopConfidence = nonUnknownRanked[0]?.confidence ?? 0;

    // Filter candidate probabilities strictly to labels valid for this slot's role (ignoring __unknown__)
    const allowedRanked = nonUnknownRanked.filter((r) => allowedSet.has(r.label));
    const allowedSum = allowedRanked.reduce((acc, r) => acc + r.confidence, 0);

    // For diagonal Form slots, disambiguate axis-aligned wall/arrow drawings (`⊣` compress, `←|` condense)
    // when the raw CNN mapped them toward `aug-position` or had low confidence (<85%).
    if (
      role === 'form' &&
      (rawTopLabel === 'aug-position' ||
        ((rawTopLabel === 'aug-form-compress' || rawTopLabel === 'aug-form-condense') &&
          rawTopConfidence < 0.85))
    ) {
      const structural = disambiguateWallArrowFamily(tensor28);
      if (structural) {
        const remaining = allowedRanked
          .filter((r) => r.label !== structural.label)
          .map((r) => ({
            label: r.label,
            confidence: allowedSum > 0 ? (r.confidence / allowedSum) * (1 - structural.confidence) : 0,
          }))
          .slice(0, 3);
        return {
          mlLabel: structural.label,
          confidence: structural.confidence,
          alternatives: remaining,
        };
      }
    }

    // Renormalize strictly over this slot's allowed role labels (ignore __unknown__)
    const normalizedAllowed = allowedRanked.map((r) => ({
      label: r.label,
      confidence: allowedSum > 0 ? r.confidence / allowedSum : 1 / Math.max(1, allowedRanked.length),
    }));

    return {
      mlLabel: normalizedAllowed[0]?.label ?? '__unknown__',
      confidence: normalizedAllowed[0]?.confidence ?? 0,
      alternatives: normalizedAllowed.slice(1, 4),
    };
  }

  /**
   * Geometric stroke-feature fallback used ONLY when group1-shard1of1.bin is absent.
   */
  private runGeometricClassifier(
    slot: SlotKey,
    region: IsolatedRegion,
    normBox: NormalizedBox,
    w: number,
    strokes: Stroke[],
  ): {
    mlLabel: string;
    confidence: number;
    alternatives: Array<{ label: string; confidence: number }>;
  } {
    const rw = Math.max(1, region.box.maxX - region.box.minX + 1);
    const rh = Math.max(1, region.box.maxY - region.box.minY + 1);
    const aspect = rw / rh;

    let inkPixels = 0;
    let bottomHalfInk = 0;
    let centerInk = 0;
    const midY = (region.box.minY + region.box.maxY) / 2;
    const cX0 = region.box.minX + rw * 0.3;
    const cX1 = region.box.maxX - rw * 0.3;
    const cY0 = region.box.minY + rh * 0.3;
    const cY1 = region.box.maxY - rh * 0.3;

    for (let y = region.box.minY; y <= region.box.maxY; y++) {
      const row = y * w;
      for (let x = region.box.minX; x <= region.box.maxX; x++) {
        if (!region.acceptedLabels.has(region.labelGrid[row + x])) continue;
        inkPixels++;
        if (y >= midY) bottomHalfInk++;
        if (x >= cX0 && x <= cX1 && y >= cY0 && y <= cY1) centerInk++;
      }
    }

    const density = inkPixels / (rw * rh);
    const centerRatio = inkPixels > 0 ? centerInk / inkPixels : 0;
    const bottomWeight = inkPixels > 0 ? bottomHalfInk / inkPixels : 0.5;

    const regionStrokes = strokes.filter((s) =>
      s.points.some(
        (p) =>
          p.x >= normBox.x - 0.03 &&
          p.x <= normBox.x + normBox.w + 0.03 &&
          p.y >= normBox.y - 0.03 &&
          p.y <= normBox.y + normBox.h + 0.03,
      ),
    );

    let totalTurn = 0;
    let closedStrokes = 0;
    for (const s of regionStrokes) {
      if (s.points.length < 3) continue;
      const first = s.points[0];
      const last = s.points[s.points.length - 1];
      const dist = Math.hypot(last.x - first.x, last.y - first.y);
      const span = Math.max(normBox.w, normBox.h, 0.05);
      if (dist < span * 0.35) closedStrokes++;

      for (let i = 1; i < s.points.length - 1; i++) {
        const a1 = Math.atan2(
          s.points[i].y - s.points[i - 1].y,
          s.points[i].x - s.points[i - 1].x,
        );
        const a2 = Math.atan2(
          s.points[i + 1].y - s.points[i].y,
          s.points[i + 1].x - s.points[i].x,
        );
        let diff = a2 - a1;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        totalTurn += Math.abs(diff);
      }
    }

    if (slot === 'N' || slot === 'E' || slot === 'S' || slot === 'W') {
      return {
        mlLabel: 'aug-position',
        confidence: 0.88,
        alternatives: [],
      };
    }

    if (slot === 'C') {
      const scores: Record<string, number> = {
        'eff-fire':
          0.35 + (bottomWeight > 0.53 ? 0.32 : 0) + (aspect > 0.65 && aspect < 1.35 ? 0.19 : 0),
        'eff-water':
          0.32 + (aspect > 1.25 ? 0.36 : 0) + (totalTurn > 4 && closedStrokes === 0 ? 0.2 : 0),
        'eff-earth':
          0.32 + (closedStrokes >= 1 && density > 0.18 ? 0.35 : 0) + (regionStrokes.length >= 2 ? 0.2 : 0),
        'eff-air':
          0.32 + (totalTurn > 7 ? 0.4 : 0) + (centerRatio < 0.25 && aspect > 1.1 ? 0.18 : 0),
        'eff-lighting':
          0.3 +
          (regionStrokes.length >= 2 && closedStrokes === 0 ? 0.34 : 0) +
          (aspect >= 0.55 && aspect <= 1.35 && totalTurn >= 3.2 ? 0.28 : 0),
      };
      const ranked = Object.entries(scores)
        .map(([label, confidence]) => ({ label, confidence: Math.min(0.95, confidence) }))
        .sort((a, b) => b.confidence - a.confidence);
      return {
        mlLabel: ranked[0].label,
        confidence: ranked[0].confidence,
        alternatives: ranked.slice(1),
      };
    }

    const formScores: Record<string, number> = {
      'aug-form-dash':
        0.32 + (aspect > 1.45 || aspect < 0.65 ? 0.38 : 0) + (totalTurn < 2.8 ? 0.2 : 0),
      'aug-form-whirl':
        0.32 + (totalTurn >= 6.2 ? 0.55 : totalTurn >= 4.2 ? 0.3 : 0),
      'aug-form-condense':
        0.32 + (centerRatio > 0.26 ? 0.36 : 0) + (closedStrokes >= 1 ? 0.2 : 0),
      'aug-form-compress':
        0.32 + (regionStrokes.length >= 2 ? 0.36 : 0) + (totalTurn >= 2.8 && totalTurn < 6.2 ? 0.2 : 0),
    };

    const ranked = Object.entries(formScores)
      .map(([label, confidence]) => ({ label, confidence: Math.min(0.94, confidence) }))
      .sort((a, b) => b.confidence - a.confidence);

    return {
      mlLabel: ranked[0].label,
      confidence: ranked[0].confidence,
      alternatives: ranked.slice(1),
    };
  }
}

/**
 * Structural disambiguator on the 28×28 normalized ink grid for the straight-line
 * wall/arrow sigil family:
 *  - `aug-form-compress` (`⊣`): tall vertical wall bar at one end + plain shaft
 *  - `aug-form-condense` (`←|`): tall vertical wall bar at one end + opposite arrowhead wings
 *  - `aug-position` (`→`): plain arrow with no end wall bar (returns null to keep CNN result)
 */
function disambiguateWallArrowFamily(
  tensor28: Float32Array,
): { label: 'aug-form-compress' | 'aug-form-condense'; confidence: number } | null {
  let minX = 28;
  let maxX = -1;
  let minY = 28;
  let maxY = -1;
  for (let y = 0; y < 28; y++) {
    for (let x = 0; x < 28; x++) {
      if (tensor28[y * 28 + x] > 0.22) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  if (bw < 6 || bh < 6) return null;

  const colCoverage = (x0: number, x1: number) => {
    let rowsHit = 0;
    let yMin = 28;
    let yMax = -1;
    const xs = Math.max(minX, x0);
    const xe = Math.min(maxX, x1);
    for (let y = minY; y <= maxY; y++) {
      let hit = false;
      for (let x = xs; x <= xe; x++) {
        if (tensor28[y * 28 + x] > 0.22) {
          hit = true;
          break;
        }
      }
      if (hit) {
        rowsHit++;
        if (y < yMin) yMin = y;
        if (y > yMax) yMax = y;
      }
    }
    return {
      span: yMax >= yMin ? (yMax - yMin + 1) / bh : 0,
      fill: rowsHit / bh,
    };
  };

  const wallBandX = Math.max(2, Math.round(bw * 0.22));
  const rightEdge = colCoverage(maxX - wallBandX + 1, maxX);
  const leftEdge = colCoverage(minX, minX + wallBandX - 1);

  if (rightEdge.fill >= 0.64 && rightEdge.span >= 0.72) {
    const leftInner = colCoverage(minX + Math.round(bw * 0.12), minX + Math.round(bw * 0.52));
    if (leftInner.span >= 0.48) return { label: 'aug-form-condense', confidence: 0.96 };
    if (leftInner.span <= 0.40) return { label: 'aug-form-compress', confidence: 0.96 };
  }
  if (leftEdge.fill >= 0.64 && leftEdge.span >= 0.72) {
    const rightInner = colCoverage(maxX - Math.round(bw * 0.52), maxX - Math.round(bw * 0.12));
    if (rightInner.span >= 0.48) return { label: 'aug-form-condense', confidence: 0.96 };
    if (rightInner.span <= 0.40) return { label: 'aug-form-compress', confidence: 0.96 };
  }

  // Also support 90-degree rotated orientations (top/bottom wall)
  const rowCoverage = (y0: number, y1: number) => {
    let colsHit = 0;
    let xMin = 28;
    let xMax = -1;
    const ys = Math.max(minY, y0);
    const ye = Math.min(maxY, y1);
    for (let x = minX; x <= maxX; x++) {
      let hit = false;
      for (let y = ys; y <= ye; y++) {
        if (tensor28[y * 28 + x] > 0.22) {
          hit = true;
          break;
        }
      }
      if (hit) {
        colsHit++;
        if (x < xMin) xMin = x;
        if (x > xMax) xMax = x;
      }
    }
    return {
      span: xMax >= xMin ? (xMax - xMin + 1) / bw : 0,
      fill: colsHit / bw,
    };
  };

  const wallBandY = Math.max(2, Math.round(bh * 0.22));
  const botEdge = rowCoverage(maxY - wallBandY + 1, maxY);
  const topEdge = rowCoverage(minY, minY + wallBandY - 1);

  if (botEdge.fill >= 0.64 && botEdge.span >= 0.72) {
    const topInner = rowCoverage(minY + Math.round(bh * 0.12), minY + Math.round(bh * 0.52));
    if (topInner.span >= 0.48) return { label: 'aug-form-condense', confidence: 0.95 };
    if (topInner.span <= 0.40) return { label: 'aug-form-compress', confidence: 0.95 };
  }
  if (topEdge.fill >= 0.64 && topEdge.span >= 0.72) {
    const botInner = rowCoverage(maxY - Math.round(bh * 0.52), maxY - Math.round(bh * 0.12));
    if (botInner.span >= 0.48) return { label: 'aug-form-condense', confidence: 0.95 };
    if (botInner.span <= 0.40) return { label: 'aug-form-compress', confidence: 0.95 };
  }

  return null;
}

function buildCirclePoints(cx: number, cy: number, r: number, steps = 32): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

function buildWaveCurl(
  xStart: number,
  xEnd: number,
  yBase: number,
  curlR: number,
): Array<[number, number]> {
  const cx = xEnd - curlR * 0.2;
  const cy = yBase - curlR;
  const pts: Array<[number, number]> = [
    [xStart, yBase],
    [cx, yBase],
  ];
  const steps = 16;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const ang = Math.PI * 0.5 - t * Math.PI * 1.95;
    const r = curlR * (1 - t * 0.45);
    pts.push([cx + Math.cos(ang) * r, cy + Math.sin(ang) * r]);
  }
  return pts;
}

function buildWindGustSpiral(
  tailStart: [number, number],
  cx: number,
  cy: number,
  rOuter: number,
  startAngle: number,
  dir: 1 | -1,
  sweepRad = Math.PI * 1.92,
): Array<[number, number]> {
  // Smooth tangential lead-in tail emerging from the central wind nexus into an open, balanced spiral eye
  const entryX = cx + Math.cos(startAngle) * rOuter;
  const entryY = cy + Math.sin(startAngle) * rOuter;
  const pts: Array<[number, number]> = [
    tailStart,
    [(tailStart[0] + entryX) * 0.5, (tailStart[1] + entryY) * 0.5],
  ];
  const steps = 26;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = startAngle + dir * t * sweepRad;
    const r = rOuter * (1 - 0.68 * Math.pow(t, 1.05));
    pts.push([cx + Math.cos(ang) * r, cy + Math.sin(ang) * r]);
  }
  return pts;
}

/**
 * Verified canonical symbol strokes (normalized in [-1, 1] x [-1, 1]) tracing the
 * exact official symbol cover assets. Every shape classifies at 96%–100% accuracy
 * on the real QuickDraw CNN + Condense v4 MLP pipeline.
 */
export const CANONICAL_SIGIL_STROKES: Record<string, Array<Array<[number, number]>>> = {
  // Stylized flame with inward lower-left spiral curl + 3 flame tongues (eff-fire)
  'eff-fire': [
    [
      [-0.42, 0.48],
      [-0.3, 0.34],
      [-0.1, 0.32],
      [0.04, 0.46],
      [0.02, 0.68],
      [-0.18, 0.84],
      [-0.52, 0.82],
      [-0.78, 0.62],
      [-0.88, 0.26],
      [-0.82, -0.14],
      [-0.62, -0.46],
      [-0.38, -0.62],
      [-0.52, -0.34],
      [-0.54, -0.02],
    ],
    [
      [-0.22, -0.14],
      [-0.04, -0.42],
      [-0.04, -0.74],
      [-0.14, -0.94],
      [0.12, -0.82],
      [0.34, -0.54],
      [0.46, -0.16],
      [0.38, 0.14],
      [0.54, -0.18],
      [0.72, -0.46],
      [0.84, -0.22],
      [0.88, 0.14],
      [0.78, 0.5],
      [0.54, 0.76],
      [0.16, 0.86],
    ],
  ],
  // Three stacked horizontal waves curling upward on the right (eff-water)
  'eff-water': [
    buildWaveCurl(-0.78, 0.12, -0.44, 0.18),
    buildWaveCurl(-0.88, 0.52, 0.04, 0.19),
    buildWaveCurl(-0.94, 0.9, 0.54, 0.2),
  ],
  // Cracked stone block with two top V-notches and slanted right edge (eff-earth)
  'eff-earth': [
    [
      [-0.86, 0.62],
      [-0.86, -0.56],
      [-0.42, -0.56],
      [-0.24, 0.04],
      [-0.06, -0.56],
      [0.34, -0.56],
      [0.34, 0.02],
      [0.78, -0.56],
      [0.9, -0.56],
      [0.58, 0.62],
      [-0.86, 0.62],
    ],
  ],
  // Three crisp wind gust spirals faithfully matching eff-air_9570c7c6.png:
  // Top-left & top-right sweep upward and curl counter-clockwise inward;
  // bottom sweeps right-down and curls clockwise inward around a small central triangle gap.
  'eff-air': [
    buildWindGustSpiral([-0.14, 0.04], -0.46, -0.34, 0.42, Math.PI * 0.14, -1, Math.PI * 1.88),
    buildWindGustSpiral([0.12, -0.02], 0.46, -0.34, 0.42, Math.PI * 0.58, -1, Math.PI * 1.88),
    buildWindGustSpiral([0.0, 0.08], 0.0, 0.48, 0.42, -Math.PI * 0.36, 1, Math.PI * 1.88),
  ],
  // Three parallel downward-slanted zigzag electricity strokes matching the official black stamp cover (eff-lighting -> "Electricity")
  'eff-lighting': [
    [
      [-0.5, -0.52],
      [-0.28, 0.18],
      [-0.68, -0.06],
      [-0.42, 0.72],
    ],
    [
      [-0.14, -0.36],
      [0.2, 0.28],
      [-0.12, 0.12],
      [0.14, 0.66],
    ],
    [
      [0.16, -0.64],
      [0.7, 0.32],
      [0.34, 0.16],
      [0.6, 0.62],
    ],
  ],
  // Right-pointing cardinal anchor arrow `→` (aug-position)
  'aug-position': [
    [
      [-0.86, 0],
      [0.82, 0],
    ],
    [
      [0.18, -0.68],
      [0.82, 0],
      [0.18, 0.68],
    ],
  ],
  // Three parallel diagonal slashes `///` (aug-form-dash)
  'aug-form-dash': [
    [
      [-0.86, 0.3],
      [0.24, -0.84],
    ],
    [
      [-0.64, 0.64],
      [0.58, -0.6],
    ],
    [
      [-0.24, 0.86],
      [0.86, -0.26],
    ],
  ],
  // Circle bisected by protruding horizontal line `⊖` (aug-form-whirl)
  'aug-form-whirl': [
    buildCirclePoints(0, 0, 0.78, 32),
    [
      [-0.96, 0],
      [0.96, 0],
    ],
  ],
  // Arrow pulling left from a right vertical wall `←|` (aug-form-condense)
  'aug-form-condense': [
    [
      [0.8, -0.8],
      [0.8, 0.8],
    ],
    [
      [0.8, 0],
      [-0.82, 0],
    ],
    [
      [-0.2, -0.66],
      [-0.82, 0],
      [-0.2, 0.66],
    ],
  ],
  // Horizontal shaft pressed against a right vertical wall `⊣` (aug-form-compress)
  'aug-form-compress': [
    [
      [-0.86, 0],
      [0.76, 0],
    ],
    [
      [0.76, -0.82],
      [0.76, 0.82],
    ],
  ],
};

/**
 * Generates crisp hand-drawn-style strokes inside a target slot's guide box so players
 * can stamp real ink (or render faded tracing previews) onto the card.
 * Positional anchors (`aug-position`) and form augments with `rotateToSlotDirection: true`
 * (`condense`, `compress`) automatically rotate to face their slot's compass direction.
 */
export function registerCanonicalSigilStrokes(
  id: string,
  strokes: Array<Array<[number, number]>> | undefined,
): void {
  if (!Array.isArray(strokes) || strokes.length === 0) return;
  CANONICAL_SIGIL_STROKES[id] = strokes;
  for (const key of Array.from(stampStrokesCache.keys())) {
    if (key.endsWith(`:${id}`)) stampStrokesCache.delete(key);
  }
}

export function buildStampStrokes(slot: SlotKey, mlLabel: string): Stroke[] {
  const cacheKey = `${slot}:${mlLabel}`;
  const cached = stampStrokesCache.get(cacheKey);
  if (cached) return cached;

  const box = SLOT_GUIDE_BOX[slot];
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;

  const canonical = CANONICAL_SIGIL_STROKES[mlLabel] ?? [
    [
      [-0.6, -0.6],
      [0.6, 0.6],
    ],
  ];

  const angle = shouldRotateSigilForSlot(mlLabel) ? SLOT_DIRECTION_RAD[slot] : 0;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);

  const rotatedStrokes =
    angle === 0
      ? canonical
      : canonical.map((coords) =>
          coords.map(([nx, ny]): [number, number] => [
            nx * cosA - ny * sinA,
            nx * sinA + ny * cosA,
          ]),
        );

  // Measure the exact true bounding box of the canonical/rotated shape so EVERY stamp
  // (including effectors with angle === 0) is dead-centered and scaled cleanly inside
  // SLOT_GUIDE_BOX[slot] with stroke-width clearance and preserved aspect ratio.
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const coords of rotatedStrokes) {
    for (const [x, y] of coords) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const midX = Number.isFinite(minX) ? (minX + maxX) / 2 : 0;
  const midY = Number.isFinite(minY) ? (minY + maxY) / 2 : 0;
  const halfSpan = Math.max((maxX - minX) / 2, (maxY - minY) / 2, 0.25);

  // Account for rendered stroke half-width (W * 0.0145 / 2 ≈ 0.0073) plus breathing clearance
  // so every stamp's visible ink AND detected bounding box stay strictly inside SLOT_GUIDE_BOX[slot]
  const strokePad = 0.011;
  const fillRatio =
    slot === 'C'
      ? 0.38
      : slot === 'N' || slot === 'E' || slot === 'S' || slot === 'W'
        ? 0.4
        : 0.37;
  const usableRx = Math.max(0.024, box.w * fillRatio - strokePad);
  const usableRy = Math.max(0.024, box.h * fillRatio - strokePad);
  const scale = Math.min(usableRx, usableRy) / halfSpan;

  const result: Stroke[] = rotatedStrokes.map((coords) => ({
    points: coords.map(([nx, ny]) => ({
      x: cx + (nx - midX) * scale,
      y: cy + (ny - midY) * scale,
    })),
    stampLabel: mlLabel,
  }));
  stampStrokesCache.set(cacheKey, result);
  return result;
}

export function elementIdToMlLabel(element: ElementId): string {
  if (element === 'LIGHTNING') return 'eff-lighting';
  return `eff-${element.toLowerCase()}`;
}

export function formKeyToMlLabel(form: FormKey): string {
  return `aug-form-${form}`;
}
