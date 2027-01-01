import fs from 'node:fs/promises';
import path from 'node:path';
import {
  getExternalAssetBaseUrl,
  MODEL_FILENAMES,
} from '../src/engine/assetUrlResolver.ts';
import {
  compilePureGlyphModels,
  extractQuickDrawEmbedding512,
  predictWithMlpWeights,
  predictWithSvmModel,
  runPureGlyphInference,
  type CnnModelJson,
  type CompiledGlyphModels,
  type MlpModelFile,
} from '../src/engine/pureCnnInference.ts';
import type { CustomSigilRecord, SavedModel } from '../src/engine/modelTypes.ts';
import {
  getAllowedLabelsForRole,
  registerCustomSigils,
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
  effector: ['eff-fire', 'eff-water', 'eff-earth', 'eff-air', 'eff-lighting'],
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
  'eff-lighting',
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

const PUBLISHED_REFRESH_TTL_MS = 15_000;

interface FirestoreRestDoc {
  name?: string;
  fields?: Record<string, Record<string, unknown>>;
}

function decodeFirestoreValue(val: Record<string, unknown> | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return String(val.stringValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    const arr = val.arrayValue as { values?: Array<Record<string, unknown>> } | undefined;
    return (arr?.values ?? []).map((item) => decodeFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const map = val.mapValue as { fields?: Record<string, Record<string, unknown>> } | undefined;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(map?.fields ?? {})) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreDocFields(doc: FirestoreRestDoc | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc?.fields ?? {})) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

class ServerGlyphRecognizer {
  private compiledModels: CompiledGlyphModels | null = null;
  private classLabels: string[] = DEFAULT_CLASS_LABELS;
  private publishedModel: SavedModel | null = null;
  private publishedModelId: string | null = null;
  private publishedUpdatedAtIso = '';
  private lastPublishedCheckMs = 0;
  private refreshPromise: Promise<void> | null = null;
  private firebaseBaseUrl: string | null = null;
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

  private async resolveFirestoreBaseUrl(): Promise<string | null> {
    if (this.firebaseBaseUrl) return this.firebaseBaseUrl;
    let projectId =
      process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || '';
    let databaseId =
      process.env.FIREBASE_FIRESTORE_DATABASE_ID ||
      process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
      '';
    if (!projectId || !databaseId) {
      try {
        const raw = await fs.readFile(
          path.resolve(process.cwd(), 'firebase-applet-config.json'),
          'utf8',
        );
        const cfg = JSON.parse(raw) as {
          projectId?: string;
          firestoreDatabaseId?: string;
        };
        if (!projectId && cfg.projectId) projectId = cfg.projectId;
        if (!databaseId && cfg.firestoreDatabaseId) databaseId = cfg.firestoreDatabaseId;
      } catch {
        // Optional config file
      }
    }
    if (!projectId) return null;
    const dbName = databaseId || '(default)';
    this.firebaseBaseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId,
    )}/databases/${encodeURIComponent(dbName)}/documents`;
    return this.firebaseBaseUrl;
  }

  private async fetchFirestoreJson<T>(url: string, timeoutMs = 3500): Promise<T | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return null;
      return (await res.json()) as T;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private async refreshPublishedModel(force = false): Promise<void> {
    const now = Date.now();
    if (!force && now - this.lastPublishedCheckMs < PUBLISHED_REFRESH_TTL_MS) {
      return;
    }
    if (this.refreshPromise) return this.refreshPromise;

    this.refreshPromise = (async () => {
      try {
        const base = await this.resolveFirestoreBaseUrl();
        this.lastPublishedCheckMs = Date.now();
        if (!base) return;

        // 1. Check `/app_config/ml_state`
        const mlStateDoc = await this.fetchFirestoreJson<FirestoreRestDoc>(
          `${base}/app_config/ml_state`,
        );
        if (!mlStateDoc) return;

        const mlFields = decodeFirestoreDocFields(mlStateDoc);
        const activeIdRaw =
          typeof mlFields.activeModelId === 'string' ? mlFields.activeModelId.trim() : '';
        const updatedAtIso =
          typeof mlFields.updatedAtIso === 'string' ? mlFields.updatedAtIso : '';
        const nextPublishedId = activeIdRaw.length > 0 ? activeIdRaw : null;

        if (
          nextPublishedId === this.publishedModelId &&
          updatedAtIso === this.publishedUpdatedAtIso
        ) {
          return;
        }

        // 2. Refresh `/shared_sigils` using a filtered :runQuery matching `allow list: if existing().isPublic == true`
        let sigilDocs: FirestoreRestDoc[] = [];
        try {
          const queryCtrl = new AbortController();
          const queryTimer = setTimeout(() => queryCtrl.abort(), 3500);
          try {
            const qRes = await fetch(`${base}:runQuery`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: queryCtrl.signal,
              body: JSON.stringify({
                structuredQuery: {
                  from: [{ collectionId: 'shared_sigils' }],
                  where: {
                    fieldFilter: {
                      field: { fieldPath: 'isPublic' },
                      op: 'EQUAL',
                      value: { booleanValue: true },
                    },
                  },
                  limit: 100,
                },
              }),
            });
            if (qRes.ok) {
              const rows = (await qRes.json()) as Array<{ document?: FirestoreRestDoc }>;
              sigilDocs = rows
                .map((row) => row.document)
                .filter((doc): doc is FirestoreRestDoc => Boolean(doc));
            }
          } finally {
            clearTimeout(queryTimer);
          }
        } catch {
          // Non-fatal: continue loading published model
        }
        if (sigilDocs.length > 0) {
          const customSigils: CustomSigilRecord[] = [];
          for (const d of sigilDocs) {
            const f = decodeFirestoreDocFields(d);
            const id = typeof f.id === 'string' ? f.id : '';
            if (!id || f.isPublic !== true) continue;
            let canonicalStrokes: CustomSigilRecord['canonicalStrokes'];
            if (typeof f.canonicalStrokesJson === 'string' && f.canonicalStrokesJson) {
              try {
                canonicalStrokes = JSON.parse(
                  f.canonicalStrokesJson,
                ) as CustomSigilRecord['canonicalStrokes'];
              } catch {
                // Ignore malformed JSON
              }
            }
            customSigils.push({
              id,
              systemKey: String(f.systemKey ?? `SIGIL_CUSTOM_${id.toUpperCase()}`),
              label: String(f.label ?? id),
              role:
                f.role === 'form' || f.role === 'position' || f.role === 'effector'
                  ? f.role
                  : 'effector',
              rotationPolicy:
                f.rotationPolicy === 'diagonal-4' ||
                f.rotationPolicy === 'cardinal-4' ||
                f.rotationPolicy === 'fixed'
                  ? f.rotationPolicy
                  : 'fixed',
              elementId:
                f.elementId === 'FIRE' ||
                f.elementId === 'WATER' ||
                f.elementId === 'EARTH' ||
                f.elementId === 'AIR' ||
                f.elementId === 'LIGHTNING'
                  ? f.elementId
                  : 'AIR',
              baseHitDamage: typeof f.baseHitDamage === 'number' ? f.baseHitDamage : 18,
              damageCategory:
                f.damageCategory === 'THERMAL' ||
                f.damageCategory === 'SPIRITUAL' ||
                f.damageCategory === 'KINETIC'
                  ? f.damageCategory
                  : 'KINETIC',
              elementColor: String(f.elementColor ?? '#38bdf8'),
              statusEffect:
                f.statusEffect === 'BURNING' ||
                f.statusEffect === 'SLOWED' ||
                f.statusEffect === 'STUNNED' ||
                f.statusEffect === 'BLEEDING'
                  ? f.statusEffect
                  : null,
              hitDamageMultiplier:
                typeof f.hitDamageMultiplier === 'number' ? f.hitDamageMultiplier : 1.0,
              tickDamageMultiplier:
                typeof f.tickDamageMultiplier === 'number' ? f.tickDamageMultiplier : 1.0,
              durationMultiplier:
                typeof f.durationMultiplier === 'number' ? f.durationMultiplier : 1.0,
              intervalMultiplier:
                typeof f.intervalMultiplier === 'number' ? f.intervalMultiplier : 1.0,
              penetrationCount:
                typeof f.penetrationCount === 'number' ? f.penetrationCount : 1,
              stabilityBonus: typeof f.stabilityBonus === 'number' ? f.stabilityBonus : 7.5,
              canonicalStrokes,
              thumbnailDataUrl: String(f.thumbnailDataUrl ?? ''),
              description: String(f.description ?? ''),
              createdAt: String(f.createdAt ?? new Date().toISOString()),
              updatedAt: String(f.updatedAt ?? new Date().toISOString()),
            });
          }
          registerCustomSigils(customSigils);
        }

        if (!nextPublishedId) {
          this.publishedModel = null;
          this.publishedModelId = null;
          this.publishedUpdatedAtIso = updatedAtIso;
          console.log('[ServerRecognizer] Reverted to built-in 9 Core Sigils MLP (published).');
          return;
        }

        // 3. Load `/shared_models/{nextPublishedId}` (+ chunks if chunked)
        const modelDoc = await this.fetchFirestoreJson<FirestoreRestDoc>(
          `${base}/shared_models/${encodeURIComponent(nextPublishedId)}`,
        );
        if (!modelDoc) return;
        const mFields = decodeFirestoreDocFields(modelDoc);
        if (mFields.isPublic !== true) return;

        let payloadJsonStr =
          mFields.payloadStoredInCloud && typeof mFields.payloadJson === 'string'
            ? mFields.payloadJson
            : '';
        const chunkCount = typeof mFields.chunkCount === 'number' ? mFields.chunkCount : 0;

        if (mFields.payloadStoredInCloud && !payloadJsonStr && chunkCount > 0) {
          const safeChunkCount = Math.min(chunkCount, 25);
          const orderedParts: string[] = new Array(safeChunkCount).fill('');
          let complete = true;
          const batchSize = 6;
          for (let start = 0; start < safeChunkCount; start += batchSize) {
            const end = Math.min(safeChunkCount, start + batchSize);
            const indices = Array.from({ length: end - start }, (_, i) => start + i);
            const docs = await Promise.all(
              indices.map((idx) =>
                this.fetchFirestoreJson<FirestoreRestDoc>(
                  `${base}/shared_models/${encodeURIComponent(nextPublishedId)}/chunks/chunk_${idx}`,
                  6000,
                ),
              ),
            );
            for (let i = 0; i < docs.length; i++) {
              const chunkDoc = docs[i];
              if (!chunkDoc) {
                complete = false;
                continue;
              }
              const cf = decodeFirestoreDocFields(chunkDoc);
              orderedParts[start + i] = typeof cf.data === 'string' ? cf.data : '';
            }
          }
          if (complete) {
            payloadJsonStr = orderedParts.join('');
          }
        }

        let weights: SavedModel['weights'];
        let svmData: SavedModel['svmData'];
        if (payloadJsonStr) {
          try {
            const parsed = JSON.parse(payloadJsonStr) as {
              weights?: SavedModel['weights'] | null;
              svmData?: SavedModel['svmData'] | null;
            };
            if (parsed.weights) weights = parsed.weights;
            if (parsed.svmData) svmData = parsed.svmData;
          } catch {
            // Ignore malformed payload
          }
        }

        if (!weights && !svmData) return;

        this.publishedModel = {
          id: nextPublishedId,
          name: String(mFields.name ?? nextPublishedId),
          description: String(mFields.description ?? ''),
          classLabels: Array.isArray(mFields.classLabels)
            ? (mFields.classLabels as string[])
            : DEFAULT_CLASS_LABELS,
          modelType: mFields.modelType === 'svm' ? 'svm' : 'mlp',
          featureBackbone:
            mFields.featureBackbone === 'pixels-784' ? 'pixels-784' : 'quickdraw-512',
          weights,
          svmData,
          createdAt: String(mFields.createdAt ?? new Date().toISOString()),
          updatedAt: String(mFields.updatedAt ?? new Date().toISOString()),
          syncedToCloud: true,
        };
        this.publishedModelId = nextPublishedId;
        this.publishedUpdatedAtIso = updatedAtIso;
        console.log(
          `[ServerRecognizer] Loaded published universal model "${this.publishedModel.name}" (${this.publishedModel.modelType}).`,
        );
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  private async loadModels(): Promise<void> {
    try {
      const candidates = [
        path.resolve(process.cwd(), 'public/assets/aistudio'),
        path.resolve(process.cwd(), 'dist/assets/aistudio'),
      ];
      let assetDir: string | null = null;
      for (const dir of candidates) {
        try {
          await fs.access(path.join(dir, MODEL_FILENAMES.modelJson));
          assetDir = dir;
          break;
        } catch {
          // Try next candidate
        }
      }

      let modelRaw: string;
      let binBuffer: ArrayBuffer;
      let mlpRaw: string;

      if (assetDir) {
        const [mStr, binRaw, pStr] = await Promise.all([
          fs.readFile(path.join(assetDir, MODEL_FILENAMES.modelJson), 'utf8'),
          fs.readFile(path.join(assetDir, MODEL_FILENAMES.shardBin)),
          fs.readFile(path.join(assetDir, MODEL_FILENAMES.mlpJson), 'utf8'),
        ]);
        modelRaw = mStr;
        binBuffer = binRaw.buffer.slice(binRaw.byteOffset, binRaw.byteOffset + binRaw.byteLength);
        mlpRaw = pStr;
      } else {
        const externalBase = getExternalAssetBaseUrl();
        if (!externalBase) {
          throw new Error('Model artifacts not found locally and EXTERNAL_ASSET_BASE_URL is unset.');
        }
        const [mRes, bRes, pRes] = await Promise.all([
          fetch(`${externalBase}/${MODEL_FILENAMES.modelJson}`),
          fetch(`${externalBase}/${MODEL_FILENAMES.shardBin}`),
          fetch(`${externalBase}/${MODEL_FILENAMES.mlpJson}`),
        ]);
        if (!mRes.ok || !bRes.ok || !pRes.ok) {
          throw new Error('Failed fetching model artifacts from EXTERNAL_ASSET_BASE_URL.');
        }
        [modelRaw, binBuffer, mlpRaw] = await Promise.all([
          mRes.text(),
          bRes.arrayBuffer(),
          pRes.text(),
        ]);
      }

      const modelJson = JSON.parse(modelRaw) as CnnModelJson;
      const mlpParsedRaw = JSON.parse(mlpRaw) as MlpModelFile & { mlpModel?: MlpModelFile };
      const mlpJson = mlpParsedRaw.mlpModel ?? mlpParsedRaw;
      this.compiledModels = compilePureGlyphModels(
        modelJson,
        binBuffer,
        mlpJson,
        DEFAULT_CLASS_LABELS,
      );
      this.classLabels = this.compiledModels.classLabels;
      this.ready = true;
      console.log('[ServerRecognizer] QuickDraw CNN + 9 Core Sigils MLP ready (Pure FP32).');
      await this.refreshPublishedModel(true);
    } catch (err) {
      console.error('[ServerRecognizer] Failed to load models:', err);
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
    if (!this.ready || !this.compiledModels) {
      return { mlLabel: '__unknown__', confidence: 0, alternatives: [] };
    }

    const role = SLOT_ROLE[slot];
    const dynamicAllowed = getAllowedLabelsForRole(role);
    const allowedList = dynamicAllowed.length > 0 ? dynamicAllowed : ALLOWED_LABELS_BY_ROLE[role];
    const allowedSet = new Set(allowedList);

    const activePublished = this.publishedModel;
    const backbone = activePublished?.featureBackbone ?? 'quickdraw-512';

    // Branch A: Universally published SVM model
    if (activePublished && activePublished.modelType === 'svm' && activePublished.svmData) {
      const vec =
        backbone === 'pixels-784'
          ? tensor28
          : extractQuickDrawEmbedding512(tensor28, this.compiledModels.convBlocks);
      const res = predictWithSvmModel(vec, activePublished.svmData, {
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

    // Branch B: Universally published custom MLP or Built-in 9-Core MLP
    let probs: number[];
    let labels: string[];
    if (activePublished && activePublished.weights && activePublished.weights.length >= 4) {
      const vec =
        backbone === 'pixels-784'
          ? tensor28
          : extractQuickDrawEmbedding512(tensor28, this.compiledModels.convBlocks);
      probs = predictWithMlpWeights(vec, {
        classLabels: activePublished.classLabels,
        weights: activePublished.weights,
      });
      labels = activePublished.classLabels;
    } else {
      probs = runPureGlyphInference(tensor28, this.compiledModels);
      labels = this.classLabels;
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
    const allowedRanked = nonUnknownRanked.filter((r) => allowedSet.has(r.label));
    const allowedSum = allowedRanked.reduce((acc, r) => acc + r.confidence, 0);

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

  public async readStrokes(strokes: Stroke[]): Promise<RawReading> {
    await this.init();
    await this.refreshPublishedModel(false);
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
    // Match client tight center-effector bounds around SLOT_GUIDE_BOX.C (0.36..0.64)
    // so diagonal form sigils (NW/NE/SW/SE) never leak into effectorBounds and squeeze C's crop.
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

    const { accepted: rawEffCandidates, labels: effLabels } = resolveRegionSigilAlpha(
      alpha,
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

    if (effectorCandidates.length > 0) {
      const ex0 = Math.min(...effectorCandidates.map((b) => b.minX));
      const ey0 = Math.min(...effectorCandidates.map((b) => b.minY));
      const ex1 = Math.max(...effectorCandidates.map((b) => b.maxX));
      const ey1 = Math.max(...effectorCandidates.map((b) => b.maxY));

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
          detail: `Center effector touched encroaching cardinal anchor wall(s): ${clippedEdges.join(', ')}.`,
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
