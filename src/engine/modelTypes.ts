import type { DamageCategory, ElementId, SigilRole } from './types';

export type FeatureBackbone = 'quickdraw-512' | 'pixels-784';
export type ModelRuntimeType = 'mlp' | 'svm';
export type SvmKernelType = 'linear' | 'rbf';
export type RotationPolicy = 'fixed' | 'diagonal-4' | 'cardinal-4';
export type EditableStatusEffect = 'BURNING' | 'SLOWED' | 'STUNNED' | 'BLEEDING' | null;

export interface SerializedWeight {
  name: string;
  shape: number[];
  values?: number[];
  data?: number[];
}

export interface SerializedMlpModel {
  name?: string;
  classLabels: string[];
  weights: SerializedWeight[];
  featureBackbone?: FeatureBackbone;
  accuracy?: number;
}

export interface SvmBinaryClassifier {
  classLabel?: string;
  classIndex?: number;
  bias: number;
  linearWeights?: number[];
  supportVectors?: number[][];
  dualCoefs?: number[];
}

export interface SerializedSvmModel {
  name?: string;
  kernel: SvmKernelType;
  C: number;
  gamma: number;
  classLabels: string[];
  featureMean: number[];
  featureStd: number[];
  binaryClassifiers: SvmBinaryClassifier[];
  featureBackbone?: FeatureBackbone;
  accuracy?: number;
}

export interface PerClassMetric {
  id: string;
  label: string;
  accuracy: number;
  precision: number;
  f1: number;
  support: number;
}

export interface SymbolPackClassEntry {
  id: string;
  label: string;
  group: 'effector' | 'form' | 'position' | string;
  rotationPolicy?: RotationPolicy | string;
  canonicalStrokes?: Array<Array<[number, number]>>;
  description?: string;
  color?: string;
}

export interface SymbolPackEvalSection {
  overallAccuracy?: number;
  accuracy?: number;
  perClass?: Array<{
    id?: string;
    label?: string;
    classId?: string;
    accuracy?: number;
    precision?: number;
    f1?: number;
    support?: number;
  }>;
  confusionMatrix?: number[][];
}

export interface UniversalSymbolPackV1 {
  schemaVersion: 'symbol-pack/v1';
  projectName: string;
  description?: string;
  exportedAt?: string;
  featureBackbone: FeatureBackbone;
  classes: SymbolPackClassEntry[];
  mlpModel?: SerializedMlpModel;
  svmModel?: SerializedSvmModel;
  evaluation?: {
    mlp?: SymbolPackEvalSection;
    svm?: SymbolPackEvalSection;
  };
}

export type ExemplarsBatchPayload = Record<string, Array<{ vec: number[]; thumb: string }>>;

export interface TrainingExampleRecord {
  id: string;
  label: string;
  vec: number[];
  thumb: string;
  modelIds: string[];
  createdAt: string;
}

export interface SavedModel {
  id: string;
  name: string;
  description: string;
  classLabels: string[];
  modelType?: ModelRuntimeType;
  featureBackbone?: FeatureBackbone;
  weights?: SerializedWeight[];
  svmData?: SerializedSvmModel;
  perClassMetrics?: PerClassMetric[];
  overallAccuracy?: number;
  packName?: string;
  createdAt: string;
  updatedAt: string;
  syncedToCloud?: boolean;
  isActive?: boolean;
  isBuiltIn?: boolean;
}

export interface CustomSigilRecord {
  id: string; // mlLabel, e.g. 'eff-lightning'
  systemKey: string;
  label: string;
  role: SigilRole;
  rotationPolicy: RotationPolicy;
  elementId: ElementId;
  baseHitDamage: number;
  damageCategory: DamageCategory;
  elementColor: string;
  statusEffect: EditableStatusEffect;
  // Form defaults
  hitDamageMultiplier: number;
  tickDamageMultiplier: number;
  durationMultiplier: number;
  intervalMultiplier: number;
  penetrationCount: number;
  // Position defaults
  stabilityBonus: number;
  canonicalStrokes?: Array<Array<[number, number]>>;
  thumbnailDataUrl: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface NewSigilDraft {
  id: string;
  label: string;
  role: SigilRole;
  rotationPolicy: RotationPolicy;
  baseHitDamage: number;
  damageCategory: DamageCategory;
  elementColor: string;
  statusEffect: EditableStatusEffect;
  hitDamageMultiplier: number;
  tickDamageMultiplier: number;
  durationMultiplier: number;
  intervalMultiplier: number;
  penetrationCount: number;
  stabilityBonus: number;
  canonicalStrokes?: Array<Array<[number, number]>>;
  thumbnailDataUrl: string;
  description: string;
}

export interface PredictSvmOptions {
  allowedClasses?: string[];
  excludedClasses?: string[];
  temperature?: number;
}

export interface PredictSvmResult {
  label: string;
  confidence: number;
  confidences: Record<string, number>;
  ranked: Array<{ label: string; confidence: number; margin: number }>;
  margins: Record<string, number>;
}

export type DetectedImportFormat =
  | 'symbol-pack'
  | 'mlp-model'
  | 'svm-model'
  | 'exemplars-batch';

export interface ParsedImportBundle {
  format: DetectedImportFormat;
  fileName: string;
  projectName: string;
  description: string;
  featureBackbone: FeatureBackbone;
  classLabels: string[];
  classesMeta?: SymbolPackClassEntry[];
  mlpModel?: SerializedMlpModel;
  svmModel?: SerializedSvmModel;
  mlpMetrics?: PerClassMetric[];
  svmMetrics?: PerClassMetric[];
  mlpOverallAccuracy?: number;
  svmOverallAccuracy?: number;
  confusionMatrices?: {
    mlp?: number[][];
    svm?: number[][];
  };
  exemplars?: ExemplarsBatchPayload;
  exemplarCount?: number;
  warnings: string[];
}
