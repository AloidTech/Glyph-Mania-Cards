import fs from 'node:fs/promises';
import path from 'node:path';
import type * as TfNamespace from '@tensorflow/tfjs';
import {
  SLOT_ROLE,
} from '../src/engine/sigilRegistry.ts';
import type {
  CardinalSlot,
  DiagonalSlot,
  NormalizedBox,
  RawReading,
  RawRecognizerError,
  RawSigilReading,
  SigilRole,
  SlotKey,
  Stroke,
} from '../src/engine/types.ts';

const ALLOWED_LABELS_BY_ROLE: Record<SigilRole, string[]> = {
  effector: ['eff-fire', 'eff-water', 'eff-earth', 'eff-air'],
  form: ['aug-form-dash', 'aug-form-whirl', 'aug-form-condense', 'aug-form-compress'],
  position: ['aug-position'],
};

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
];

const CANVAS_SIZE = 330;
const ALPHA_THRESHOLD = 20;
const MIN_BLOBS_FOR_MEAN_FILTER = 2;
const ABSOLUTE_FLOOR_PIXELS = 40;
const CROSS_AXIS_PENALTY = 1.5;

export const MAX_STROKES_PER_CAST = 80;
export const MAX_POINTS_PER_CAST = 4000;

interface SegBlob {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  pixelCount: number;
  label: number;
  touchesBoundsEdge: boolean;
  touchedEdges: { left: boolean; right: boolean; top: boolean; bottom: boolean };
}

interface SegBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface IsolatedRegion {
  slot: SlotKey;
  labelGrid: Int32Array;
  acceptedLabels: Set<number>;
  box: SegBounds;
  pixelCount: number;
  clipped: boolean;
  clippedEdges: string[];
}

interface MlpWeightEntry {
  name: string;
  shape: number[];
  values?: number[];
  data?: number[];
}

interface MlpModelFile {
  classLabels: string[];
  weights: MlpWeightEntry[];
}

export interface AntiCheatCheckResult {
  ok: boolean;
  reason: string | null;
  sanitizedStrokes: Stroke[];
}

/**
 * Skribbl.io-style server anti-cheat validation on raw submitted strokes:
 * - Strips any client-supplied stampLabel hints (server always runs its own ink recognition).
 * - Enforces the room's Quick Stamp rule (rejects stamp payloads when stamps are disabled).
 * - Enforces payload caps (max strokes, max points, normalized [0,1] bounds).
 * - Rejects scripted/instantaneous multi-stroke macro dumps with impossible kinematics.
 */
export function validateAndSanitizeStrokes(
  rawStrokes: unknown,
  options?: { allowEmpty?: boolean; checkKinematics?: boolean; allowStamps?: boolean },
): AntiCheatCheckResult {
  if (!Array.isArray(rawStrokes)) {
    return { ok: false, reason: 'Invalid stroke payload.', sanitizedStrokes: [] };
  }
  if (rawStrokes.length > MAX_STROKES_PER_CAST) {
    return {
      ok: false,
      reason: `Stroke limit exceeded (max ${MAX_STROKES_PER_CAST}).`,
      sanitizedStrokes: [],
    };
  }

  let totalPoints = 0;
  let sawStampedHint = false;
  let minStart = Infinity;
  let maxEnd = -Infinity;
  let timedStrokeCount = 0;
  const sanitized: Stroke[] = [];

  for (const item of rawStrokes) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    if (typeof raw.stampLabel === 'string' && raw.stampLabel.length > 0) {
      sawStampedHint = true;
    }
    if (!Array.isArray(raw.points) || raw.points.length === 0) continue;

    const pts: Array<{ x: number; y: number; t?: number }> = [];
    for (const p of raw.points) {
      if (!p || typeof p !== 'object') continue;
      const pt = p as Record<string, unknown>;
      const x = Number(pt.x);
      const y = Number(pt.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      totalPoints++;
      if (totalPoints > MAX_POINTS_PER_CAST) {
        return {
          ok: false,
          reason: `Drawing point limit exceeded (max ${MAX_POINTS_PER_CAST}).`,
          sanitizedStrokes: [],
        };
      }
      const clampedX = Math.max(0, Math.min(1, x));
      const clampedY = Math.max(0, Math.min(1, y));
      const tVal = typeof pt.t === 'number' && Number.isFinite(pt.t) ? Math.max(0, pt.t) : undefined;
      pts.push(tVal !== undefined ? { x: clampedX, y: clampedY, t: tVal } : { x: clampedX, y: clampedY });
    }
    if (pts.length === 0) continue;

    const startedAt =
      typeof raw.startedAt === 'number' && Number.isFinite(raw.startedAt)
        ? raw.startedAt
        : undefined;
    const endedAt =
      typeof raw.endedAt === 'number' && Number.isFinite(raw.endedAt) ? raw.endedAt : undefined;
    if (startedAt !== undefined && endedAt !== undefined) {
      timedStrokeCount++;
      if (startedAt < minStart) minStart = startedAt;
      if (endedAt > maxEnd) maxEnd = endedAt;
    }

    // Explicitly omit stampLabel so the server never blindly trusts client label hints
    sanitized.push({
      points: pts,
      ...(startedAt !== undefined ? { startedAt } : {}),
      ...(endedAt !== undefined ? { endedAt } : {}),
    });
  }

  if (sawStampedHint && !options?.allowStamps) {
    return {
      ok: false,
      reason: 'Quick Stamps are disabled by this room’s rules.',
      sanitizedStrokes: [],
    };
  }

  if (!options?.allowEmpty && sanitized.length === 0) {
    return { ok: true, reason: null, sanitizedStrokes: [] };
  }

  if (options?.checkKinematics) {
    // Reject impossible instantaneous multi-stroke scripted dumps (freehand timed strokes)
    if (sanitized.length >= 4 && timedStrokeCount >= 4) {
      const spanMs = maxEnd - minStart;
      if (spanMs >= 0 && spanMs < 120) {
        return {
          ok: false,
          reason: 'Drawing rejected: impossible stroke speed detected.',
          sanitizedStrokes: [],
        };
      }
    }
  }

  return { ok: true, reason: null, sanitizedStrokes: sanitized };
}

/**
 * Pure-JS 330x330 alpha rasterizer replicating SpellCard's round-cap smooth strokes
 * without needing node-canvas or native binaries.
 */
function rasterizeStrokesAlpha(strokes: Stroke[], size = CANVAS_SIZE): Uint8Array {
  const alpha = new Uint8Array(size * size);
  const lineWidth = Math.max(2, size * 0.0145);
  const radius = lineWidth * 0.54;
  const rCeil = Math.ceil(radius + 1);

  const stampDisk = (cx: number, cy: number) => {
    const x0 = Math.max(0, Math.floor(cx - rCeil));
    const x1 = Math.min(size - 1, Math.ceil(cx + rCeil));
    const y0 = Math.max(0, Math.floor(cy - rCeil));
    const y1 = Math.min(size - 1, Math.ceil(cy + rCeil));
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      const row = y * size;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const d = Math.hypot(dx, dy);
        if (d <= radius - 0.5) {
          alpha[row + x] = 255;
        } else if (d < radius + 0.85) {
          const cov = Math.round(((radius + 0.85 - d) / 1.35) * 255);
          if (cov > alpha[row + x]) alpha[row + x] = cov;
        }
      }
    }
  };

  const drawSegment = (x0: number, y0: number, x1: number, y1: number) => {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / 0.85));
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      stampDisk(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u);
    }
  };

  for (const stroke of strokes) {
    const pts = stroke.points;
    if (pts.length === 0) continue;
    if (pts.length === 1) {
      stampDisk(pts[0].x * size, pts[0].y * size);
      continue;
    }
    for (let i = 0; i < pts.length - 1; i++) {
      drawSegment(pts[i].x * size, pts[i].y * size, pts[i + 1].x * size, pts[i + 1].y * size);
    }
  }

  return alpha;
}

function floodFillLabelAlpha(
  alpha: Uint8Array,
  w: number,
  h: number,
  alphaThreshold: number,
  bounds: SegBounds | null,
  gapTolerancePx = 0,
): { labels: Int32Array; blobs: SegBlob[] } {
  const labels = new Int32Array(w * h);
  let nextLabel = 0;
  const stack = new Int32Array(w * h);

  const x0 = bounds ? Math.max(0, Math.floor(bounds.minX)) : 0;
  const y0 = bounds ? Math.max(0, Math.floor(bounds.minY)) : 0;
  const x1 = bounds ? Math.min(w - 1, Math.ceil(bounds.maxX)) : w - 1;
  const y1 = bounds ? Math.min(h - 1, Math.ceil(bounds.maxY)) : h - 1;
  if (x1 < x0 || y1 < y0) return { labels, blobs: [] };

  const gapOffsets: Array<[number, number]> = [];
  if (gapTolerancePx > 0) {
    const r = gapTolerancePx;
    const rCeil = Math.ceil(r);
    for (let dy = -rCeil; dy <= rCeil; dy++) {
      for (let dx = -rCeil; dx <= rCeil; dx++) {
        if (dx === 0 && dy === 0) continue;
        if ((Math.abs(dx) === 1 && dy === 0) || (Math.abs(dy) === 1 && dx === 0)) continue;
        if (Math.hypot(dx, dy) > r) continue;
        gapOffsets.push([dx, dy]);
      }
    }
  }

  const blobs: SegBlob[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const idx = y * w + x;
      if (labels[idx] !== 0 || alpha[idx] < alphaThreshold) continue;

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
          if (labels[n] === 0 && alpha[n] >= alphaThreshold) {
            labels[n] = nextLabel;
            stack[sp++] = n;
          }
        }
        if (cx < x1) {
          const n = cur + 1;
          if (labels[n] === 0 && alpha[n] >= alphaThreshold) {
            labels[n] = nextLabel;
            stack[sp++] = n;
          }
        }
        if (cy > y0) {
          const n = cur - w;
          if (labels[n] === 0 && alpha[n] >= alphaThreshold) {
            labels[n] = nextLabel;
            stack[sp++] = n;
          }
        }
        if (cy < y1) {
          const n = cur + w;
          if (labels[n] === 0 && alpha[n] >= alphaThreshold) {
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
            if (labels[n] === 0 && alpha[n] >= alphaThreshold) {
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

function resolveRegionSigilAlpha(
  alpha: Uint8Array,
  w: number,
  h: number,
  alphaThreshold: number,
  bounds: SegBounds,
  gapPx: number,
  globalNoiseThreshold: number,
): { accepted: SegBlob[]; labels: Int32Array } {
  const { labels: rLabels, blobs: rBlobs } = floodFillLabelAlpha(
    alpha,
    w,
    h,
    alphaThreshold,
    bounds,
    gapPx,
  );
  if (rBlobs.length === 0) return { accepted: [], labels: rLabels };
  const significantBlobs = rBlobs.filter((b) => b.pixelCount >= globalNoiseThreshold);
  if (significantBlobs.length <= 1) return { accepted: significantBlobs, labels: rLabels };

  const meanPixelCount =
    significantBlobs.reduce((s, b) => s + b.pixelCount, 0) / significantBlobs.length;
  const sizeThreshold = meanPixelCount * 0.6;
  const accepted = significantBlobs.filter(
    (b) => !b.touchesBoundsEdge || b.pixelCount >= sizeThreshold,
  );
  return { accepted, labels: rLabels };
}

function areaDownsample(src: Float32Array, srcSize: number, dstSize: number): Float32Array {
  const dst = new Float32Array(dstSize * dstSize);
  const scale = srcSize / dstSize;
  for (let dy = 0; dy < dstSize; dy++) {
    const sy0 = dy * scale;
    const sy1 = (dy + 1) * scale;
    const iy0 = Math.max(0, Math.floor(sy0));
    const iy1 = Math.min(srcSize - 1, Math.ceil(sy1) - 1);
    for (let dx = 0; dx < dstSize; dx++) {
      const sx0 = dx * scale;
      const sx1 = (dx + 1) * scale;
      const ix0 = Math.max(0, Math.floor(sx0));
      const ix1 = Math.min(srcSize - 1, Math.ceil(sx1) - 1);
      let sum = 0;
      let weight = 0;
      for (let sy = iy0; sy <= iy1; sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        if (wy <= 0) continue;
        const row = sy * srcSize;
        for (let sx = ix0; sx <= ix1; sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          if (wx <= 0) continue;
          const w = wx * wy;
          sum += src[row + sx] * w;
          weight += w;
        }
      }
      dst[dy * dstSize + dx] = weight > 0 ? sum / weight : 0;
    }
  }
  return dst;
}

function prepareTensor28FromAlpha(
  alpha: Uint8Array,
  w: number,
  region: IsolatedRegion,
): Float32Array {
  const { minX, minY, maxX, maxY } = region.box;
  const bw = Math.max(1, maxX - minX + 1);
  const bh = Math.max(1, maxY - minY + 1);
  const maxDim = Math.max(bw, bh);
  const pad = Math.max(6, Math.round(maxDim * 0.14));
  const side = maxDim + pad * 2;
  const ox = Math.floor((side - bw) / 2);
  const oy = Math.floor((side - bh) / 2);

  const inkGrid = new Float32Array(side * side);
  let inkPixelCount = 0;

  for (let y = 0; y < bh; y++) {
    const srcRow = (minY + y) * w;
    const dstRow = (oy + y) * side;
    for (let x = 0; x < bw; x++) {
      const srcIdx = srcRow + (minX + x);
      if (!region.acceptedLabels.has(region.labelGrid[srcIdx])) continue;
      const a = alpha[srcIdx];
      if (a < ALPHA_THRESHOLD) continue;
      inkPixelCount++;
      const strength = a >= 110 ? 1 : Math.min(1, a / 110);
      inkGrid[dstRow + (ox + x)] = strength;
    }
  }

  // Match client density-aware stroke preservation
  const inkDensity = inkPixelCount / Math.max(1, side * side);
  const scale = side / 28;
  const dilateRadius =
    scale > 3.2 && inkDensity < 0.085 ? Math.min(2, Math.max(1, Math.round(scale * 0.1))) : 0;

  let working = inkGrid;
  if (dilateRadius > 0) {
    const dilated = new Float32Array(side * side);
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
        if (inkGrid[row + x] === 0) continue;
        for (let k = 0; k < offsets.length; k++) {
          const nx = x + offsets[k][0];
          const ny = y + offsets[k][1];
          if (nx < 0 || nx >= side || ny < 0 || ny >= side) continue;
          dilated[ny * side + nx] = 1;
        }
      }
    }
    working = dilated;
  }

  let cur: Float32Array = working;
  let curSize = side;
  if (curSize > 56) {
    cur = areaDownsample(cur, curSize, 56);
    curSize = 56;
  }
  const tensor28 = areaDownsample(cur, curSize, 28);

  let maxVal = 0;
  for (let i = 0; i < tensor28.length; i++) {
    if (tensor28[i] > maxVal) maxVal = tensor28[i];
  }
  for (let i = 0; i < tensor28.length; i++) {
    let v = maxVal > 0.05 ? Math.min(1, tensor28[i] / maxVal) : tensor28[i];
    if (v < 0.04) v = 0;
    tensor28[i] = v;
  }
  return tensor28;
}

function disambiguateWallArrowFamily(
  tensor28: Float32Array,
): { label: 'aug-form-condense' | 'aug-form-compress'; confidence: number } | null {
  let minX = 28;
  let maxX = -1;
  let minY = 28;
  let maxY = -1;
  for (let y = 0; y < 28; y++) {
    for (let x = 0; x < 28; x++) {
      if (tensor28[y * 28 + x] > 0.25) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return null;
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  if (bw < 6 || bh < 6) return null;

  const colCoverage = (x0: number, x1: number) => {
    let rowsWithInk = 0;
    let firstY = 28;
    let lastY = -1;
    for (let y = minY; y <= maxY; y++) {
      let has = false;
      for (let x = Math.max(minX, x0); x <= Math.min(maxX, x1); x++) {
        if (tensor28[y * 28 + x] > 0.25) {
          has = true;
          break;
        }
      }
      if (has) {
        rowsWithInk++;
        if (y < firstY) firstY = y;
        if (y > lastY) lastY = y;
      }
    }
    return {
      fill: rowsWithInk / bh,
      span: lastY >= firstY ? (lastY - firstY + 1) / bh : 0,
    };
  };

  const wallBandX = Math.max(2, Math.round(bw * 0.22));
  const rightEdge = colCoverage(maxX - wallBandX + 1, maxX);
  const leftEdge = colCoverage(minX, minX + wallBandX - 1);

  if (rightEdge.fill >= 0.64 && rightEdge.span >= 0.72) {
    const leftInner = colCoverage(minX + Math.round(bw * 0.12), minX + Math.round(bw * 0.52));
    if (leftInner.span >= 0.48) return { label: 'aug-form-condense', confidence: 0.95 };
    if (leftInner.span <= 0.4) return { label: 'aug-form-compress', confidence: 0.95 };
  }
  if (leftEdge.fill >= 0.64 && leftEdge.span >= 0.72) {
    const rightInner = colCoverage(maxX - Math.round(bw * 0.52), maxX - Math.round(bw * 0.12));
    if (rightInner.span >= 0.48) return { label: 'aug-form-condense', confidence: 0.95 };
    if (rightInner.span <= 0.4) return { label: 'aug-form-compress', confidence: 0.95 };
  }

  const rowCoverage = (y0: number, y1: number) => {
    let colsWithInk = 0;
    let firstX = 28;
    let lastX = -1;
    for (let x = minX; x <= maxX; x++) {
      let has = false;
      for (let y = Math.max(minY, y0); y <= Math.min(maxY, y1); y++) {
        if (tensor28[y * 28 + x] > 0.25) {
          has = true;
          break;
        }
      }
      if (has) {
        colsWithInk++;
        if (x < firstX) firstX = x;
        if (x > lastX) lastX = x;
      }
    }
    return {
      fill: colsWithInk / bw,
      span: lastX >= firstX ? (lastX - firstX + 1) / bw : 0,
    };
  };

  const wallBandY = Math.max(2, Math.round(bh * 0.22));
  const botEdge = rowCoverage(maxY - wallBandY + 1, maxY);
  const topEdge = rowCoverage(minY, minY + wallBandY - 1);

  if (botEdge.fill >= 0.64 && botEdge.span >= 0.72) {
    const topInner = rowCoverage(minY + Math.round(bh * 0.12), minY + Math.round(bh * 0.52));
    if (topInner.span >= 0.48) return { label: 'aug-form-condense', confidence: 0.95 };
    if (topInner.span <= 0.4) return { label: 'aug-form-compress', confidence: 0.95 };
  }
  if (topEdge.fill >= 0.64 && topEdge.span >= 0.72) {
    const botInner = rowCoverage(maxY - Math.round(bh * 0.52), maxY - Math.round(bh * 0.12));
    if (botInner.span >= 0.48) return { label: 'aug-form-condense', confidence: 0.95 };
    if (botInner.span <= 0.4) return { label: 'aug-form-compress', confidence: 0.95 };
  }

  return null;
}

function sanitizeModelTopology(topology: Record<string, unknown>): Record<string, unknown> {
  const cloned = JSON.parse(JSON.stringify(topology)) as {
    model_config?: { config?: { layers?: Array<{ config?: Record<string, unknown> }> } };
  };
  const layers = cloned.model_config?.config?.layers;
  if (Array.isArray(layers)) {
    for (let i = 1; i < layers.length; i++) {
      if (layers[i]?.config && 'batch_input_shape' in layers[i].config!) {
        delete layers[i].config!.batch_input_shape;
      }
    }
  }
  return cloned as Record<string, unknown>;
}

class ServerGlyphRecognizer {
  private tf: typeof TfNamespace | null = null;
  private embeddingModel: TfNamespace.LayersModel | null = null;
  private mlpW0: TfNamespace.Tensor2D | null = null;
  private mlpB0: TfNamespace.Tensor1D | null = null;
  private mlpW1: TfNamespace.Tensor2D | null = null;
  private mlpB1: TfNamespace.Tensor1D | null = null;
  private classLabels: string[] = DEFAULT_CLASS_LABELS;
  private ready = false;
  private initPromise: Promise<void> | null = null;

  public init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.loadModels();
    return this.initPromise;
  }

  public isReady(): boolean {
    return this.ready;
  }

  private async loadModels(): Promise<void> {
    try {
      const tf = await import('@tensorflow/tfjs');
      this.tf = tf;
      await tf.setBackend('cpu');
      await tf.ready();

      const candidates = [
        path.resolve(process.cwd(), 'public/assets/aistudio'),
        path.resolve(process.cwd(), 'dist/assets/aistudio'),
      ];
      let assetDir = candidates[0];
      for (const dir of candidates) {
        try {
          await fs.access(path.join(dir, 'model_b652eae4.json'));
          assetDir = dir;
          break;
        } catch {
          // Try next candidate
        }
      }
      const [modelRaw, binRaw, mlpRaw] = await Promise.all([
        fs.readFile(path.join(assetDir, 'model_b652eae4.json'), 'utf8'),
        fs.readFile(path.join(assetDir, 'group1-shard1of1.bin')),
        fs.readFile(path.join(assetDir, 'condense_classifier_v4_model_02c5a057.json'), 'utf8'),
      ]);

      const modelJson = JSON.parse(modelRaw) as {
        modelTopology: Record<string, unknown>;
        format?: string;
        generatedBy?: string;
        convertedBy?: string;
        weightsManifest: Array<{ paths: string[]; weights: TfNamespace.io.WeightsManifestEntry[] }>;
      };
      const mlpJson = JSON.parse(mlpRaw) as MlpModelFile;
      const weightSpecs = modelJson.weightsManifest.flatMap((g) => g.weights);
      const weightData = binRaw.buffer.slice(binRaw.byteOffset, binRaw.byteOffset + binRaw.byteLength);

      const ioHandler = tf.io.fromMemory({
        modelTopology: sanitizeModelTopology(modelJson.modelTopology),
        format: modelJson.format,
        generatedBy: modelJson.generatedBy,
        convertedBy: modelJson.convertedBy,
        weightSpecs,
        weightData,
      });

      const cnn = await tf.loadLayersModel(ioHandler);
      const denseLayer = cnn.getLayer('dense');
      this.embeddingModel = tf.model({
        inputs: cnn.inputs,
        outputs: denseLayer.output as TfNamespace.SymbolicTensor,
      });

      const w0 = mlpJson.weights[0];
      const b0 = mlpJson.weights[1];
      const w1 = mlpJson.weights[2];
      const b1 = mlpJson.weights[3];
      const v0 = w0.values ?? w0.data ?? [];
      const v1 = b0.values ?? b0.data ?? [];
      const v2 = w1.values ?? w1.data ?? [];
      const v3 = b1.values ?? b1.data ?? [];

      this.mlpW0 = tf.tensor2d(v0, [w0.shape[0], w0.shape[1]]);
      this.mlpB0 = tf.tensor1d(v1);
      this.mlpW1 = tf.tensor2d(v2, [w1.shape[0], w1.shape[1]]);
      this.mlpB1 = tf.tensor1d(v3);
      this.classLabels = mlpJson.classLabels?.length ? mlpJson.classLabels : DEFAULT_CLASS_LABELS;
      this.ready = true;
      console.log('[ServerRecognizer] QuickDraw CNN + Condense v4 MLP ready on CPU.');
    } catch (err) {
      console.error('[ServerRecognizer] Failed to load TF.js models:', err);
      this.ready = false;
    }
  }

  private runInference(
    tensor28: Float32Array,
    slot: SlotKey,
  ): {
    mlLabel: string;
    confidence: number;
    alternatives: Array<{ label: string; confidence: number }>;
  } {
    const tf = this.tf;
    if (!tf || !this.ready || !this.embeddingModel || !this.mlpW0 || !this.mlpB0 || !this.mlpW1 || !this.mlpB1) {
      return { mlLabel: '__unknown__', confidence: 0, alternatives: [] };
    }

    const probs = tf.tidy(() => {
      const input = tf.tensor4d(tensor28, [1, 28, 28, 1]);
      const emb = this.embeddingModel!.predict(input) as TfNamespace.Tensor2D;
      const hidden = tf.relu(tf.add(tf.matMul(emb, this.mlpW0!), this.mlpB0!));
      const logits = tf.add(tf.matMul(hidden, this.mlpW1!), this.mlpB1!);
      return Array.from(tf.softmax(logits).dataSync());
    });

    const role = SLOT_ROLE[slot];
    const allowedSet = new Set(ALLOWED_LABELS_BY_ROLE[role]);
    const rawRanked = probs
      .map((confidence, idx) => ({
        label: this.classLabels[idx] ?? '__unknown__',
        confidence,
      }))
      .sort((a, b) => b.confidence - a.confidence);

    const rawTopLabel = rawRanked[0]?.label ?? '__unknown__';
    const rawUnknownProb = rawRanked.find((r) => r.label === '__unknown__')?.confidence ?? 0;
    const allowedRanked = rawRanked.filter((r) => allowedSet.has(r.label));
    const allowedSum = allowedRanked.reduce((acc, r) => acc + r.confidence, 0);

    if (
      role === 'form' &&
      (rawTopLabel === 'aug-position' ||
        ((rawTopLabel === 'aug-form-compress' || rawTopLabel === 'aug-form-condense') &&
          (rawRanked[0]?.confidence ?? 0) < 0.85))
    ) {
      const structural = disambiguateWallArrowFamily(tensor28);
      if (structural) {
        const remaining = allowedRanked
          .filter((r) => r.label !== structural.label)
          .map((r) => ({
            label: r.label,
            confidence:
              allowedSum > 0 ? (r.confidence / allowedSum) * (1 - structural.confidence) : 0,
          }))
          .slice(0, 3);
        return {
          mlLabel: structural.label,
          confidence: structural.confidence,
          alternatives: remaining,
        };
      }
    }

    if (rawUnknownProb > 0.9 && allowedSum < 0.01) {
      return {
        mlLabel: '__unknown__',
        confidence: rawUnknownProb,
        alternatives: allowedRanked.slice(0, 3),
      };
    }

    const denom = allowedSum + (rawUnknownProb > 0.05 ? rawUnknownProb : 0);
    const normalizedAllowed = allowedRanked.map((r) => ({
      label: r.label,
      confidence: denom > 0 ? r.confidence / denom : 1 / Math.max(1, allowedRanked.length),
    }));

    return {
      mlLabel: normalizedAllowed[0]?.label ?? '__unknown__',
      confidence: normalizedAllowed[0]?.confidence ?? 0,
      alternatives: normalizedAllowed.slice(1, 4),
    };
  }

  public async readStrokes(strokes: Stroke[]): Promise<RawReading> {
    await this.init();
    if (strokes.length === 0) {
      return { source: 'tfjs', sigils: {}, errors: [], stray: [] };
    }

    const w = CANVAS_SIZE;
    const h = CANVAS_SIZE;
    const alpha = rasterizeStrokesAlpha(strokes, CANVAS_SIZE);
    const dpr = 1;
    const globalGapTolerance = 2 * dpr;

    const { labels, blobs: allBlobs } = floodFillLabelAlpha(
      alpha,
      w,
      h,
      ALPHA_THRESHOLD,
      null,
      globalGapTolerance,
    );
    if (allBlobs.length === 0) {
      return { source: 'tfjs', sigils: {}, errors: [], stray: [] };
    }

    const minDustFloor = 18;
    const maxNoiseCap = 95;
    let globalNoiseThreshold: number;
    if (allBlobs.length >= MIN_BLOBS_FOR_MEAN_FILTER) {
      const sortedCounts = allBlobs.map((b) => b.pixelCount).sort((a, b) => a - b);
      const medianPixelCount = sortedCounts[Math.floor(sortedCounts.length / 2)];
      globalNoiseThreshold = Math.min(
        maxNoiseCap,
        Math.max(minDustFloor, Math.round(medianPixelCount * 0.2)),
      );
    } else {
      globalNoiseThreshold = Math.min(maxNoiseCap, Math.max(minDustFloor, ABSOLUTE_FLOOR_PIXELS));
    }

    const blobs = allBlobs.filter((b) => b.pixelCount >= globalNoiseThreshold);
    if (blobs.length === 0) {
      return { source: 'tfjs', sigils: {}, errors: [], stray: [] };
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
      return -dy - Math.abs(dx) * CROSS_AXIS_PENALTY;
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
        const cluster: SegBlob[] = [bestBlob];
        const bestCenter = centroid(bestBlob);
        for (const other of blobs) {
          if (other.label === bestBlob.label || usedLabels.has(other.label)) continue;
          const oc = centroid(other);
          if (Math.abs(oc.x - cx) < centerGuardRadius && Math.abs(oc.y - cy) < centerGuardRadius) {
            continue;
          }
          if (axisAlignedScore(other, dir) <= minCardinalScore * 0.75) continue;
          if (Math.hypot(oc.x - bestCenter.x, oc.y - bestCenter.y) <= cardinalMergeRadius) {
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
    const maxCenterRadius = minDim * 0.34;
    const defaultCenterHalf = minDim * 0.25;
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
      effMinX = cx - minDim * 0.22;
      effMaxX = cx + minDim * 0.22;
    }
    if (effMaxY - effMinY < minSpan) {
      effMinY = cy - minDim * 0.22;
      effMaxY = cy + minDim * 0.22;
    }

    const effectorBounds: SegBounds = {
      minX: Math.max(0, Math.floor(effMinX)),
      minY: Math.max(0, Math.floor(effMinY)),
      maxX: Math.min(w - 1, Math.ceil(effMaxX)),
      maxY: Math.min(h - 1, Math.ceil(effMaxY)),
    };

    const { accepted: rawEffCandidates, labels: effLabels } = resolveRegionSigilAlpha(
      alpha,
      w,
      h,
      ALPHA_THRESHOLD,
      effectorBounds,
      GAP_TOLERANCE_PX,
      globalNoiseThreshold,
    );

    const effectorCandidates = rawEffCandidates.filter((cb) => {
      const globals = originalLabelsForRegionBlob(effLabels, cb);
      for (const lbl of globals) {
        if (usedLabels.has(lbl)) return false;
      }
      return globals.size > 0;
    });

    if (effectorCandidates.length > 0) {
      const ex0 = Math.min(...effectorCandidates.map((b) => b.minX));
      const ey0 = Math.min(...effectorCandidates.map((b) => b.minY));
      const ex1 = Math.max(...effectorCandidates.map((b) => b.maxX));
      const ey1 = Math.max(...effectorCandidates.map((b) => b.maxY));
      const clippedEdges: string[] = [];
      if (foundDirs.length > 0) {
        for (const cb of effectorCandidates) {
          if (directionBoxes.W && cb.touchedEdges.left && !clippedEdges.includes('left'))
            clippedEdges.push('left');
          if (directionBoxes.E && cb.touchedEdges.right && !clippedEdges.includes('right'))
            clippedEdges.push('right');
          if (directionBoxes.N && cb.touchedEdges.top && !clippedEdges.includes('top'))
            clippedEdges.push('top');
          if (directionBoxes.S && cb.touchedEdges.bottom && !clippedEdges.includes('bottom'))
            clippedEdges.push('bottom');
        }
      }

      isolatedRegions.C = {
        slot: 'C',
        labelGrid: effLabels,
        acceptedLabels: new Set(effectorCandidates.map((b) => b.label)),
        box: { minX: ex0, minY: ey0, maxX: ex1, maxY: ey1 },
        pixelCount: effectorCandidates.reduce((s, b) => s + b.pixelCount, 0),
        clipped: clippedEdges.length > 0,
        clippedEdges,
      };

      if (clippedEdges.length > 0) {
        errors.push({
          code: 'clipped',
          slot: 'C',
          detail: `Center effector touched cardinal boundary (${clippedEdges.join(', ')}).`,
        });
      }

      for (const cb of effectorCandidates) {
        const wholeLabels = originalLabelsForRegionBlob(effLabels, cb);
        for (const lbl of wholeLabels) usedLabels.add(lbl);
      }
    }

    const cornerDefs: Array<{ corner: DiagonalSlot; isLeft: boolean; isTop: boolean }> = [
      { corner: 'NW', isLeft: true, isTop: true },
      { corner: 'NE', isLeft: false, isTop: true },
      { corner: 'SW', isLeft: true, isTop: false },
      { corner: 'SE', isLeft: false, isTop: false },
    ];
    const quadrantMargin = minDim * 0.03;

    for (const { corner, isLeft, isTop } of cornerDefs) {
      const bounds: SegBounds = {
        minX: isLeft ? 0 : Math.floor(cx - quadrantMargin),
        maxX: isLeft ? Math.ceil(cx + quadrantMargin) : w - 1,
        minY: isTop ? 0 : Math.floor(cy - quadrantMargin),
        maxY: isTop ? Math.ceil(cy + quadrantMargin) : h - 1,
      };
      const { accepted: cornerCandidatesRaw, labels: cornerLabels } = resolveRegionSigilAlpha(
        alpha,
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
        for (const lbl of originalLabelsForRegionBlob(cornerLabels, cb)) usedLabels.add(lbl);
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

    const sigils: Partial<Record<SlotKey, RawSigilReading>> = {};
    for (const [slotKey, region] of Object.entries(isolatedRegions) as Array<
      [SlotKey, IsolatedRegion]
    >) {
      const box: NormalizedBox = {
        x: region.box.minX / w,
        y: region.box.minY / h,
        w: Math.max(1, region.box.maxX - region.box.minX + 1) / w,
        h: Math.max(1, region.box.maxY - region.box.minY + 1) / h,
      };
      const tensor28 = prepareTensor28FromAlpha(alpha, w, region);
      const pred = this.runInference(tensor28, slotKey);
      sigils[slotKey] = {
        slot: slotKey,
        mlLabel: pred.mlLabel,
        confidence: pred.confidence,
        box,
        alternatives: pred.alternatives,
        clipped: region.clipped,
        pixelCount: region.pixelCount,
      };
    }

    const stray: NormalizedBox[] = [];
    for (const b of blobs) {
      if (usedLabels.has(b.label)) continue;
      stray.push({
        x: b.minX / w,
        y: b.minY / h,
        w: Math.max(1, b.maxX - b.minX + 1) / w,
        h: Math.max(1, b.maxY - b.minY + 1) / h,
      });
    }

    return { source: 'tfjs', sigils, errors, stray };
  }
}

export const serverGlyphRecognizer = new ServerGlyphRecognizer();
