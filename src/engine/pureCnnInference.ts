import type {
  PredictSvmOptions,
  PredictSvmResult,
  SerializedMlpModel,
  SerializedSvmModel,
  SerializedWeight,
} from './modelTypes';

/**
 * Pure TypeScript FP32 CNN + Condense v4 MLP + SVM (Linear/RBF) forward-pass engine.
 * Replicates TensorFlow.js Keras Sequential (`28x28x1` -> `Conv2D(relu)` x6 + `MaxPool2D` x3 -> `Flatten` -> `Dense(512, tanh)` -> 2-layer MLP `relu`/`softmax`)
 * or pure-JS SVM decision margins with deterministic IEEE-754 math and zero external ML runtime dependencies.
 */

export interface WeightManifestEntry {
  name: string;
  shape: number[];
  dtype: string;
}

export interface KerasLayerDef {
  class_name: string;
  config?: {
    name?: string;
    filters?: number;
    kernel_size?: [number, number];
    strides?: [number, number];
    padding?: string;
    activation?: string;
    pool_size?: [number, number];
    use_bias?: boolean;
    units?: number;
  };
}

export interface CnnModelJson {
  modelTopology?: {
    model_config?: {
      config?: {
        layers?: KerasLayerDef[];
      };
    };
  };
  weightsManifest: Array<{
    paths: string[];
    weights: WeightManifestEntry[];
  }>;
}

export interface MlpWeightEntry {
  name: string;
  shape: number[];
  values?: number[];
  data?: number[];
}

export interface MlpModelFile {
  name?: string;
  classLabels: string[];
  weights: MlpWeightEntry[];
}

export interface CompiledGlyphModels {
  convBlocks: Array<
    | {
        kind: 'conv2d';
        filters: number;
        kH: number;
        kW: number;
        sH: number;
        sW: number;
        padding: 'same' | 'valid';
        activation: string;
        kernel: Float32Array;
        bias: Float32Array | null;
      }
    | {
        kind: 'maxpool2d';
        pH: number;
        pW: number;
        sH: number;
        sW: number;
        padding: 'valid' | 'same';
      }
    | {
        kind: 'dense';
        inDim: number;
        outDim: number;
        activation: string;
        kernel: Float32Array;
        bias: Float32Array | null;
      }
  >;
  mlpW0: Float32Array;
  mlpB0: Float32Array;
  mlpInDim: number;
  mlpHiddenDim: number;
  mlpW1: Float32Array;
  mlpB1: Float32Array;
  mlpOutDim: number;
  classLabels: string[];
}

export function computeExpectedWeightBytes(modelJson: CnnModelJson): number {
  const weightSpecs = modelJson.weightsManifest.flatMap((g) => g.weights);
  return weightSpecs.reduce((sum, spec) => {
    const elems = spec.shape.reduce((a, b) => a * b, 1);
    const bpe = spec.dtype === 'float32' || spec.dtype === 'int32' ? 4 : 1;
    return sum + elems * bpe;
  }, 0);
}

function parseWeightMap(
  weightSpecs: WeightManifestEntry[],
  weightBuffer: ArrayBuffer,
): Map<string, { data: Float32Array; shape: number[] }> {
  const view = new DataView(weightBuffer);
  const map = new Map<string, { data: Float32Array; shape: number[] }>();
  let byteOffset = 0;

  for (const spec of weightSpecs) {
    const elems = spec.shape.reduce((a, b) => a * b, 1);
    if (spec.dtype !== 'float32') {
      const bpe = spec.dtype === 'int32' ? 4 : 1;
      byteOffset += elems * bpe;
      continue;
    }
    const arr = new Float32Array(elems);
    // Little-endian IEEE-754 float32 (matches TensorFlow.js binary shards)
    for (let i = 0; i < elems; i++) {
      arr[i] = view.getFloat32(byteOffset + i * 4, true);
    }
    byteOffset += elems * 4;
    map.set(spec.name, { data: arr, shape: spec.shape });
  }

  return map;
}

export function compilePureGlyphModels(
  modelJson: CnnModelJson,
  weightBuffer: ArrayBuffer,
  mlpJson: MlpModelFile,
  defaultClassLabels: string[],
): CompiledGlyphModels {
  const weightSpecs = modelJson.weightsManifest.flatMap((g) => g.weights);
  const expectedBytes = computeExpectedWeightBytes(modelJson);
  if (weightBuffer.byteLength !== expectedBytes) {
    throw new Error(
      `Shard byte mismatch: got ${weightBuffer.byteLength} bytes, expected ${expectedBytes} bytes.`,
    );
  }

  const weights = parseWeightMap(weightSpecs, weightBuffer);
  const layers = modelJson.modelTopology?.model_config?.config?.layers ?? [];
  const convBlocks: CompiledGlyphModels['convBlocks'] = [];

  for (const layer of layers) {
    const name = layer.config?.name ?? '';
    if (layer.class_name === 'Conv2D') {
      const kernelEntry = weights.get(`${name}/kernel`);
      if (!kernelEntry) throw new Error(`Missing CNN kernel weight for ${name}`);
      const useBias = layer.config?.use_bias !== false;
      const biasEntry = useBias ? weights.get(`${name}/bias`) : undefined;
      const [kH, kW] = layer.config?.kernel_size ?? [3, 3];
      const [sH, sW] = layer.config?.strides ?? [1, 1];
      convBlocks.push({
        kind: 'conv2d',
        filters: layer.config?.filters ?? kernelEntry.shape[3],
        kH,
        kW,
        sH,
        sW,
        padding: layer.config?.padding === 'valid' ? 'valid' : 'same',
        activation: layer.config?.activation ?? 'linear',
        kernel: kernelEntry.data,
        bias: biasEntry?.data ?? null,
      });
    } else if (layer.class_name === 'MaxPooling2D') {
      const [pH, pW] = layer.config?.pool_size ?? [2, 2];
      const [sH, sW] = layer.config?.strides ?? [pH, pW];
      convBlocks.push({
        kind: 'maxpool2d',
        pH,
        pW,
        sH,
        sW,
        padding: layer.config?.padding === 'same' ? 'same' : 'valid',
      });
    } else if (layer.class_name === 'Dense') {
      const kernelEntry = weights.get(`${name}/kernel`);
      if (!kernelEntry) throw new Error(`Missing Dense kernel weight for ${name}`);
      const useBias = layer.config?.use_bias !== false;
      const biasEntry = useBias ? weights.get(`${name}/bias`) : undefined;
      convBlocks.push({
        kind: 'dense',
        inDim: kernelEntry.shape[0],
        outDim: kernelEntry.shape[1],
        activation: layer.config?.activation ?? 'linear',
        kernel: kernelEntry.data,
        bias: biasEntry?.data ?? null,
      });
      // Stop right after the 512-D embedding layer ('dense') matching TF.js embeddingModel
      if (name === 'dense') break;
    }
    // Dropout and Flatten are layout-preserving no-ops in inference (NHWC already flattened)
  }

  const w0 = mlpJson.weights[0];
  const b0 = mlpJson.weights[1];
  const w1 = mlpJson.weights[2];
  const b1 = mlpJson.weights[3];
  const v0 = w0?.values ?? w0?.data;
  const v1 = b0?.values ?? b0?.data;
  const v2 = w1?.values ?? w1?.data;
  const v3 = b1?.values ?? b1?.data;

  if (!v0 || !v1 || !v2 || !v3) {
    throw new Error('Condense MLP weights JSON is missing values/data arrays.');
  }

  return {
    convBlocks,
    mlpW0: Float32Array.from(v0),
    mlpB0: Float32Array.from(v1),
    mlpInDim: w0.shape[0],
    mlpHiddenDim: w0.shape[1],
    mlpW1: Float32Array.from(v2),
    mlpB1: Float32Array.from(v3),
    mlpOutDim: w1.shape[1],
    classLabels: mlpJson.classLabels?.length ? mlpJson.classLabels : defaultClassLabels,
  };
}

function applyActivation(val: number, activation: string): number {
  if (activation === 'relu') return val > 0 ? val : 0;
  if (activation === 'tanh') return Math.tanh(val);
  return val;
}

function runConv2D(
  input: Float32Array,
  hIn: number,
  wIn: number,
  cIn: number,
  block: Extract<CompiledGlyphModels['convBlocks'][number], { kind: 'conv2d' }>,
): { data: Float32Array; h: number; w: number; c: number } {
  const { filters: cOut, kH, kW, sH, sW, padding, activation, kernel, bias } = block;
  const hOut = padding === 'same' ? Math.ceil(hIn / sH) : Math.floor((hIn - kH) / sH) + 1;
  const wOut = padding === 'same' ? Math.ceil(wIn / sW) : Math.floor((wIn - kW) / sW) + 1;
  const padTotalH = padding === 'same' ? Math.max(0, (hOut - 1) * sH + kH - hIn) : 0;
  const padTotalW = padding === 'same' ? Math.max(0, (wOut - 1) * sW + kW - wIn) : 0;
  const padTop = Math.floor(padTotalH / 2);
  const padLeft = Math.floor(padTotalW / 2);

  const out = new Float32Array(hOut * wOut * cOut);
  const kernelStrideCIn = cOut;
  const kernelStrideKX = cIn * cOut;
  const kernelStrideKY = kW * kernelStrideKX;

  for (let y = 0; y < hOut; y++) {
    const inYBase = y * sH - padTop;
    for (let x = 0; x < wOut; x++) {
      const inXBase = x * sW - padLeft;
      const outBase = (y * wOut + x) * cOut;

      // Seed accumulators with bias (float32 addition matches CPU reference closely)
      if (bias) {
        for (let co = 0; co < cOut; co++) {
          out[outBase + co] = bias[co];
        }
      }

      for (let ky = 0; ky < kH; ky++) {
        const iy = inYBase + ky;
        if (iy < 0 || iy >= hIn) continue;
        const kYOffset = ky * kernelStrideKY;
        const inRowOffset = iy * wIn;

        for (let kx = 0; kx < kW; kx++) {
          const ix = inXBase + kx;
          if (ix < 0 || ix >= wIn) continue;
          const kXYOffset = kYOffset + kx * kernelStrideKX;
          const inPxOffset = (inRowOffset + ix) * cIn;

          for (let ci = 0; ci < cIn; ci++) {
            const xVal = input[inPxOffset + ci];
            if (xVal === 0) continue;
            const kBase = kXYOffset + ci * kernelStrideCIn;
            for (let co = 0; co < cOut; co++) {
              out[outBase + co] += xVal * kernel[kBase + co];
            }
          }
        }
      }

      if (activation !== 'linear') {
        for (let co = 0; co < cOut; co++) {
          out[outBase + co] = applyActivation(out[outBase + co], activation);
        }
      }
    }
  }

  return { data: out, h: hOut, w: wOut, c: cOut };
}

function runMaxPool2D(
  input: Float32Array,
  hIn: number,
  wIn: number,
  c: number,
  block: Extract<CompiledGlyphModels['convBlocks'][number], { kind: 'maxpool2d' }>,
): { data: Float32Array; h: number; w: number; c: number } {
  const { pH, pW, sH, sW, padding } = block;
  const hOut = padding === 'same' ? Math.ceil(hIn / sH) : Math.floor((hIn - pH) / sH) + 1;
  const wOut = padding === 'same' ? Math.ceil(wIn / sW) : Math.floor((wIn - pW) / sW) + 1;
  const padTop =
    padding === 'same' ? Math.floor(Math.max(0, (hOut - 1) * sH + pH - hIn) / 2) : 0;
  const padLeft =
    padding === 'same' ? Math.floor(Math.max(0, (wOut - 1) * sW + pW - wIn) / 2) : 0;

  const out = new Float32Array(hOut * wOut * c);

  for (let y = 0; y < hOut; y++) {
    const inYBase = y * sH - padTop;
    for (let x = 0; x < wOut; x++) {
      const inXBase = x * sW - padLeft;
      const outBase = (y * wOut + x) * c;

      for (let ch = 0; ch < c; ch++) {
        let best = -Infinity;
        for (let py = 0; py < pH; py++) {
          const iy = inYBase + py;
          if (iy < 0 || iy >= hIn) continue;
          const rowBase = iy * wIn;
          for (let px = 0; px < pW; px++) {
            const ix = inXBase + px;
            if (ix < 0 || ix >= wIn) continue;
            const v = input[(rowBase + ix) * c + ch];
            if (v > best) best = v;
          }
        }
        out[outBase + ch] = best === -Infinity ? 0 : best;
      }
    }
  }

  return { data: out, h: hOut, w: wOut, c };
}

function runDense(
  input: Float32Array,
  inDim: number,
  outDim: number,
  kernel: Float32Array,
  bias: Float32Array | null,
  activation: string,
): Float32Array {
  const out = new Float32Array(outDim);
  if (bias) {
    out.set(bias);
  }
  for (let i = 0; i < inDim; i++) {
    const xVal = input[i];
    if (xVal === 0) continue;
    const row = i * outDim;
    for (let j = 0; j < outDim; j++) {
      out[j] += xVal * kernel[row + j];
    }
  }
  if (activation !== 'linear') {
    for (let j = 0; j < outDim; j++) {
      out[j] = applyActivation(out[j], activation);
    }
  }
  return out;
}

export function runPureGlyphInference(
  tensor28: Float32Array,
  models: CompiledGlyphModels,
): number[] {
  let curData = tensor28;
  let h = 28;
  let w = 28;
  let c = 1;

  for (const block of models.convBlocks) {
    if (block.kind === 'conv2d') {
      const next = runConv2D(curData, h, w, c, block);
      curData = next.data;
      h = next.h;
      w = next.w;
      c = next.c;
    } else if (block.kind === 'maxpool2d') {
      const next = runMaxPool2D(curData, h, w, c, block);
      curData = next.data;
      h = next.h;
      w = next.w;
      c = next.c;
    } else {
      curData = runDense(
        curData,
        block.inDim,
        block.outDim,
        block.kernel,
        block.bias,
        block.activation,
      );
      h = 1;
      w = 1;
      c = block.outDim;
    }
  }

  const hidden = runDense(
    curData,
    models.mlpInDim,
    models.mlpHiddenDim,
    models.mlpW0,
    models.mlpB0,
    'relu',
  );
  const logits = runDense(
    hidden,
    models.mlpHiddenDim,
    models.mlpOutDim,
    models.mlpW1,
    models.mlpB1,
    'linear',
  );

  // Numerically stable softmax
  let maxLogit = -Infinity;
  for (let i = 0; i < logits.length; i++) {
    if (logits[i] > maxLogit) maxLogit = logits[i];
  }
  const probs = new Array<number>(logits.length);
  let sumExp = 0;
  for (let i = 0; i < logits.length; i++) {
    const e = Math.exp(logits[i] - maxLogit);
    probs[i] = e;
    sumExp += e;
  }
  if (sumExp > 0) {
    for (let i = 0; i < probs.length; i++) {
      probs[i] /= sumExp;
    }
  }
  return probs;
}

/**
 * Runs only the QuickDraw CNN feature extractor (`28x28x1` -> 512-D tanh embedding).
 * Reused by custom MLP heads and SVM classifiers with `featureBackbone === 'quickdraw-512'`.
 */
export function extractQuickDrawEmbedding512(
  tensor28: Float32Array,
  convBlocks: CompiledGlyphModels['convBlocks'],
): Float32Array {
  let curData = tensor28;
  let h = 28;
  let w = 28;
  let c = 1;

  for (const block of convBlocks) {
    if (block.kind === 'conv2d') {
      const next = runConv2D(curData, h, w, c, block);
      curData = next.data;
      h = next.h;
      w = next.w;
      c = next.c;
    } else if (block.kind === 'maxpool2d') {
      const next = runMaxPool2D(curData, h, w, c, block);
      curData = next.data;
      h = next.h;
      w = next.w;
      c = next.c;
    } else {
      curData = runDense(
        curData,
        block.inDim,
        block.outDim,
        block.kernel,
        block.bias,
        block.activation,
      );
      h = 1;
      w = 1;
      c = block.outDim;
    }
  }
  return curData;
}

function resolveWeightValues(entry: SerializedWeight | undefined): Float32Array | null {
  const arr = entry?.values ?? entry?.data;
  if (!arr || !Array.isArray(arr)) return null;
  return Float32Array.from(arr);
}

/**
 * Runs a serialized 2-layer dense MLP (`inDim -> hidden ReLU -> outDim Softmax`)
 * directly on any embedding/pixel vector (`512-D` or `784-D`).
 */
export function predictWithMlpWeights(
  vector: Float32Array | number[],
  mlp: SerializedMlpModel | { classLabels: string[]; weights: SerializedWeight[] },
): number[] {
  const w0Entry = mlp.weights[0];
  const b0Entry = mlp.weights[1];
  const w1Entry = mlp.weights[2];
  const b1Entry = mlp.weights[3];

  const w0 = resolveWeightValues(w0Entry);
  const b0 = resolveWeightValues(b0Entry);
  const w1 = resolveWeightValues(w1Entry);
  const b1 = resolveWeightValues(b1Entry);

  if (!w0 || !b0 || !w1 || !b1 || !w0Entry || !w1Entry) {
    throw new Error('MLP model is missing required layer weights (w0/b0/w1/b1).');
  }

  const input = vector instanceof Float32Array ? vector : Float32Array.from(vector);
  const inDim = w0Entry.shape[0];
  const hiddenDim = w0Entry.shape[1];
  const outDim = w1Entry.shape[1];

  const hidden = runDense(input, Math.min(inDim, input.length), hiddenDim, w0, b0, 'relu');
  const logits = runDense(hidden, hiddenDim, outDim, w1, b1, 'linear');

  let maxLogit = -Infinity;
  for (let i = 0; i < logits.length; i++) {
    if (logits[i] > maxLogit) maxLogit = logits[i];
  }
  const probs = new Array<number>(logits.length);
  let sumExp = 0;
  for (let i = 0; i < logits.length; i++) {
    const e = Math.exp(logits[i] - maxLogit);
    probs[i] = e;
    sumExp += e;
  }
  if (sumExp > 0) {
    for (let i = 0; i < probs.length; i++) {
      probs[i] /= sumExp;
    }
  }
  return probs;
}

/**
 * Pure-JS SVM inference supporting both `linear` and `rbf` kernels exported from Symbol Workbench.
 * - Uses z-score standardization when `featureMean` is populated; otherwise L2-normalizes onto the unit hypersphere.
 * - Supports `allowedClasses` / `excludedClasses` gating and ignores `'__unknown__'` unless it strongly dominates.
 * - Applies softmax temperature scaling (`temp = 1.4` default) to produce normalized `confidences`.
 */
export function predictWithSvmModel(
  vector: Float32Array | number[],
  svmModel: SerializedSvmModel,
  options?: PredictSvmOptions,
): PredictSvmResult {
  const dim = vector.length;
  const x = new Float64Array(dim);
  const hasMean =
    Array.isArray(svmModel.featureMean) &&
    svmModel.featureMean.length > 0 &&
    svmModel.featureMean.length === dim;

  if (hasMean) {
    const std = svmModel.featureStd ?? [];
    for (let i = 0; i < dim; i++) {
      const m = svmModel.featureMean[i] ?? 0;
      const s = std[i] !== undefined && Math.abs(std[i]) > 1e-8 ? std[i] : 1;
      x[i] = (vector[i] - m) / s;
    }
  } else {
    let normSq = 0;
    for (let i = 0; i < dim; i++) {
      normSq += vector[i] * vector[i];
    }
    const denom = Math.sqrt(normSq) + 1e-8;
    for (let i = 0; i < dim; i++) {
      x[i] = vector[i] / denom;
    }
  }

  const classLabels = svmModel.classLabels ?? [];
  const rawMargins = new Array<number>(classLabels.length).fill(-Infinity);
  const gamma = typeof svmModel.gamma === 'number' && svmModel.gamma > 0 ? svmModel.gamma : 1 / Math.max(1, dim);

  svmModel.binaryClassifiers.forEach((clf, clfIdx) => {
    const labelIdx =
      typeof clf.classIndex === 'number' && clf.classIndex >= 0 && clf.classIndex < classLabels.length
        ? clf.classIndex
        : clf.classLabel
          ? classLabels.indexOf(clf.classLabel)
          : clfIdx;
    if (labelIdx < 0 || labelIdx >= classLabels.length) return;

    let score = typeof clf.bias === 'number' ? clf.bias : 0;

    if (svmModel.kernel === 'linear' && Array.isArray(clf.linearWeights)) {
      const w = clf.linearWeights;
      const len = Math.min(dim, w.length);
      for (let i = 0; i < len; i++) {
        score += w[i] * x[i];
      }
    } else if (Array.isArray(clf.supportVectors) && Array.isArray(clf.dualCoefs)) {
      const svs = clf.supportVectors;
      const coefs = clf.dualCoefs;
      const nSv = Math.min(svs.length, coefs.length);
      for (let k = 0; k < nSv; k++) {
        const sv = svs[k];
        const len = Math.min(dim, sv.length);
        let distSq = 0;
        for (let i = 0; i < len; i++) {
          const d = x[i] - sv[i];
          distSq += d * d;
        }
        score += coefs[k] * Math.exp(-gamma * distSq);
      }
    } else if (Array.isArray(clf.linearWeights)) {
      const w = clf.linearWeights;
      const len = Math.min(dim, w.length);
      for (let i = 0; i < len; i++) {
        score += w[i] * x[i];
      }
    }

    rawMargins[labelIdx] = score;
  });

  // Fallback for any missing classifier entry
  for (let i = 0; i < rawMargins.length; i++) {
    if (!Number.isFinite(rawMargins[i])) rawMargins[i] = -5;
  }

  const margins: Record<string, number> = {};
  classLabels.forEach((lbl, idx) => {
    margins[lbl] = rawMargins[idx];
  });

  const temp = options?.temperature && options.temperature > 0 ? options.temperature : 1.4;
  const maxRawMargin = Math.max(...rawMargins);
  const fullExps = rawMargins.map((m) => Math.exp((m - maxRawMargin) / temp));
  const fullSum = fullExps.reduce((a, b) => a + b, 0) || 1;
  const fullProbs = fullExps.map((e) => e / fullSum);

  const allowedSet =
    options?.allowedClasses && options.allowedClasses.length > 0
      ? new Set(options.allowedClasses)
      : null;
  const excludedSet =
    options?.excludedClasses && options.excludedClasses.length > 0
      ? new Set(options.excludedClasses)
      : null;

  const isEligible = (lbl: string): boolean => {
    if (excludedSet?.has(lbl)) return false;
    if (allowedSet && !allowedSet.has(lbl)) return false;
    return true;
  };

  const unknownIdx = classLabels.indexOf('__unknown__');
  const unknownProb = unknownIdx >= 0 ? fullProbs[unknownIdx] : 0;

  // Compute normalized confidences over eligible non-unknown classes
  const candidateIndices: number[] = [];
  for (let i = 0; i < classLabels.length; i++) {
    const lbl = classLabels[i];
    if (lbl === '__unknown__') continue;
    if (isEligible(lbl)) candidateIndices.push(i);
  }

  const confidences: Record<string, number> = {};
  for (const lbl of classLabels) confidences[lbl] = 0;

  if (candidateIndices.length === 0) {
    classLabels.forEach((lbl, i) => {
      confidences[lbl] = fullProbs[i];
    });
    return {
      label: '__unknown__',
      confidence: unknownProb,
      confidences,
      ranked: classLabels
        .map((lbl, i) => ({ label: lbl, confidence: fullProbs[i], margin: rawMargins[i] }))
        .sort((a, b) => b.confidence - a.confidence),
      margins,
    };
  }

  const candMax = Math.max(...candidateIndices.map((i) => rawMargins[i]));
  const candExps = candidateIndices.map((i) => Math.exp((rawMargins[i] - candMax) / temp));
  const candSum = candExps.reduce((a, b) => a + b, 0) || 1;

  // Track whether __unknown__ dominates strongly against all eligible classes
  const allowedMass = candidateIndices.reduce((acc, i) => acc + fullProbs[i], 0);
  const unknownDominates = unknownIdx >= 0 && unknownProb > 0.88 && allowedMass < 0.04;

  const ranked = candidateIndices
    .map((idx, pos) => {
      const lbl = classLabels[idx];
      const conf = candExps[pos] / candSum;
      confidences[lbl] = conf;
      return { label: lbl, confidence: conf, margin: rawMargins[idx] };
    })
    .sort((a, b) => b.confidence - a.confidence);

  if (unknownIdx >= 0) {
    confidences['__unknown__'] = unknownProb;
  }

  if (unknownDominates) {
    return {
      label: '__unknown__',
      confidence: unknownProb,
      confidences,
      ranked,
      margins,
    };
  }

  return {
    label: ranked[0]?.label ?? '__unknown__',
    confidence: ranked[0]?.confidence ?? 0,
    confidences,
    ranked,
    margins,
  };
}

