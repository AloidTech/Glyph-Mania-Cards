export type SlotKey = 'C' | 'N' | 'E' | 'S' | 'W' | 'NW' | 'NE' | 'SW' | 'SE';
export type CardinalSlot = 'N' | 'E' | 'S' | 'W';
export type DiagonalSlot = 'NW' | 'NE' | 'SW' | 'SE';
export type SigilRole = 'effector' | 'position' | 'form';
export type ElementId = 'FIRE' | 'WATER' | 'EARTH' | 'AIR' | 'LIGHTNING';
export type FormKey = 'dash' | 'whirl' | 'condense' | 'compress';
export type SpellFormKey = FormKey | 'base';
export type MovementMode = 'PROJECTILE' | 'STATIONARY';
export type StampAssistMode = 'stamp' | 'preview' | 'none';
export type ArenaTimeOfDay = 'day' | 'night' | 'random';
export type DamageCategory = 'THERMAL' | 'SPIRITUAL' | 'KINETIC';
export type ShapeType = 'SPHERE' | 'RING_VORTEX' | 'LANCE_RAY';

export interface NormalizedBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StrokePoint {
  x: number;
  y: number;
  /** Optional relative ms timestamp from stroke start for server anti-cheat validation. */
  t?: number;
}

export interface Stroke {
  points: StrokePoint[];
  /** Optional hint attached when using quick-stamp test symbols; still segmented through real ink pixels. */
  stampLabel?: string;
  /** Optional wall-clock ms timestamps for server anti-cheat kinematics checks. */
  startedAt?: number;
  endedAt?: number;
}

export interface RawSigilReading {
  slot: SlotKey;
  mlLabel: string;
  confidence: number;
  box: NormalizedBox;
  alternatives: Array<{ label: string; confidence: number }>;
  clipped?: boolean;
  pixelCount?: number;
  /** Crisp isolated sigil cutout extracted directly from accepted regional blob pixels. */
  cutoutDataUrl?: string;
  /** Exact 28x28 normalized grayscale tensor image fed into the QuickDraw CNN. */
  tensorPreviewDataUrl?: string;
}

export interface RawRecognizerError {
  code: 'clipped';
  slot: SlotKey;
  detail: string;
}

export interface RawReading {
  source: 'tfjs' | 'geometric-fallback';
  sigils: Partial<Record<SlotKey, RawSigilReading>>;
  errors: RawRecognizerError[];
  stray: NormalizedBox[];
}

export interface IngestedSigil {
  slot: SlotKey;
  systemKey: string;
  mlLabel: string;
  displayLabel: string;
  role: SigilRole | null;
  elementId?: ElementId;
  formKey?: FormKey;
  confidence: number;
  weak: boolean;
  box: NormalizedBox;
  alternatives: Array<{ label: string; confidence: number }>;
  clipped?: boolean;
  pixelCount?: number;
  cutoutDataUrl?: string;
  tensorPreviewDataUrl?: string;
}

export interface IngestedReading {
  source: RawReading['source'];
  sigils: Partial<Record<SlotKey, IngestedSigil>>;
  errors: RawRecognizerError[];
  stray: NormalizedBox[];
}

export type GlyphIssueCode =
  | 'NO_ELEMENT'
  | 'WRONG_ROLE'
  | 'ODD_FORM_COUNT'
  | 'FORM_PAIR_MISMATCH'
  | 'FORM_ALIGNMENT_INVALID'
  | 'TOO_MANY_FORM_TYPES'
  | 'CLIPPED_SIGIL'
  | 'LOW_CONFIDENCE';

export type IssuePopupTiming = 'on-play' | 'live';

export interface GlyphIssue {
  id: string;
  code: GlyphIssueCode;
  severity: 'error' | 'warning';
  /** Controls whether this issue pops up immediately while drawing or only when the player tries to play the card. */
  popupTiming?: IssuePopupTiming;
  /** Slots whose boundary boxes should highlight when this error is clicked. */
  slots: SlotKey[];
  /** Plain-language guidance helping the player fix their glyph. */
  userMessage: string;
  /** Structured developer message describing the exact trigger condition. */
  devMessage: string;
  /** Raw diagnostic payload for the Dev Console tab. */
  devMeta: Record<string, unknown>;
}

export interface StabilityStageBreakdown {
  /** Stage 1: +30% when a valid Effector sigil is drawn in Center (C). */
  elementPercent: number;
  /** Stage 2: +0% to +30% (+7.5% per valid Stationary cardinal anchor, 4 increments). */
  cardinalCount: number;
  cardinalPercent: number;
  /** Stage 3: +0% to +40% (+20% per valid matched pair, +40% when all 4 forms present). */
  validFormCount: number;
  formPercent: number;
  /** Total stability (0..100). */
  totalPercent: number;
  /** Misfire probability = 100 - totalPercent. */
  failChancePercent: number;
  /** Active stability stage reached (0..3). */
  stage: 0 | 1 | 2 | 3;
  stageLabel: string;
}

export type EmissionPattern =
  | 'SINGLE_CORE'
  | 'FOCUSED_SINGLE_STAGE'
  | 'RESONANT_TWIN_STAGE'
  | 'DUAL_STAGE_CHAIN';

export interface ResolvedGlyph {
  element: ElementId | null;
  elementSystemKey: string | null;
  movementMode: MovementMode;
  forms: {
    first: FormKey | null;
    last: FormKey | null;
  };
  validCardinals: CardinalSlot[];
  validForms: DiagonalSlot[];
  emissionPattern: EmissionPattern;
  /** Solidity determines whether the glyph can be cast at all. */
  solid: boolean;
  stability: StabilityStageBreakdown;
  issues: GlyphIssue[];
  blockingErrors: GlyphIssue[];
  warnings: GlyphIssue[];
  weakSlots: SlotKey[];
}

/* ───── Phenomenon Engine Contracts (Master Spec) ───── */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ElementVisualData {
  elementId: ElementId;
  name: string;
  primaryColor: string;
  secondaryColor: string;
  palette: string[];
  particleVfxKey: string;
}

export interface StatusEffectDefinition {
  effectType: 'BURNING' | 'SLOWED' | 'STUNNED' | 'GALE_MARK' | 'BLEEDING' | 'WAVE_SURGE';
  label: string;
  baseTickDamage: number;
  intervalTicks: number;
  durationTicks: number;
  baseMagnitude?: number;
}

export interface StatusEffectPayload {
  effectType: StatusEffectDefinition['effectType'];
  label: string;
  tickDamage: number;
  intervalTicks: number;
  durationTicks: number;
  magnitude?: number;
}

export interface ActiveStatusEffect extends StatusEffectPayload {
  remainingTicks: number;
  elapsedTicks: number;
}

export type MovementState =
  | { type: 'STATIONARY'; anchorPoint: Vec3 }
  | { type: 'LINEAR_PROJECTILE'; speed: number; directionVector: Vec3 };

export interface ShapeConfiguration {
  shapeType: ShapeType;
  formKey: FormKey | 'base';
  radius: number;
  penetrationCount: number; // 1 = single hit, N = pierces N, Infinity = persistent
}

export interface IPhenomenonBlueprint {
  name: string;
  stageIndex: 1 | 2;
  movement: MovementState;
  shape: ShapeConfiguration;
  baseHitDamage: number;
  damageCategory: DamageCategory;
  statusPayloads: StatusEffectPayload[];
  visual: ElementVisualData;
  lifetimeTicks: number;
  recoilImpulse: number;
  /** Optional Stage 2 blueprint spawned upon impact or Stage 1 culmination. */
  nextStageBlueprint?: IPhenomenonBlueprint;
}

export interface IDirectionalBasis {
  forward: Vec3;
  backward: Vec3;
  up: Vec3;
  down: Vec3;
}

export interface CombatEntity {
  id: number;
  name: string;
  hp: number;
  maxHp: number;
  position: Vec3;
  statuses: ActiveStatusEffect[];
  applyDamage(amount: number, elementId: ElementId, category: DamageCategory): void;
  attachStatusEffect(effect: ActiveStatusEffect): void;
}

/* ───── Phenomenon Clash & Interaction Contracts ───── */

export interface ElementInteraction {
  source: ElementId;
  target: ElementId;
  /** Required effective power ratio (P_source >= P_target * overcomeRatio) to overcome target. */
  overcomeRatio: number;
  reactionTitle: string;
  advantage: 'source' | 'target' | 'neutral';
  tintColor: string;
  summary: string;
}

export interface FormInteraction {
  source: SpellFormKey;
  target: SpellFormKey;
  /** Multiplier applied to source's Clash Power when colliding with target's form. */
  multiplier: number;
  note: string;
}

export interface ClashContender {
  casterId: 0 | 1;
  casterName: string;
  spellName: string;
  element: ElementId;
  mode: MovementMode;
  stage1Form: SpellFormKey;
  stage2Form: FormKey | null;
  baseClashPower: number;
  hitDamage: number;
  wallStrength: number;
  stabilityPercent: number;
  statusPayloads: StatusEffectPayload[];
  penetration: number;
  durationSec: number;
  stage1Blueprint: IPhenomenonBlueprint;
  stage2Blueprint: IPhenomenonBlueprint | null;
  strokes?: Stroke[];
}

export type ClashOutcome =
  | 'INCOMING_OVERPOWER'
  | 'INCOMING_BREACH'
  | 'COUNTER_OVERPOWER'
  | 'COUNTER_BREACH'
  | 'COUNTER_WALL_NULLIFY'
  | 'INCOMING_WALL_NULLIFY'
  | 'MUTUAL_NULLIFY'
  | 'DUAL_WALL_STANDOFF'
  | 'DUAL_WALL_OVERLOAD';

export interface ClashResolution {
  outcome: ClashOutcome;
  winnerSide: 'incoming' | 'counter' | 'none';
  elementInteraction: ElementInteraction;
  incomingFormInteraction: FormInteraction;
  counterFormInteraction: FormInteraction;
  incomingEffectivePower: number;
  counterEffectivePower: number;
  incomingOvercomeThreshold: number;
  counterOvercomeThreshold: number;
  /** True ONLY when a Projectile overpowers another Projectile (+35% Power Surge). Never true on wall breach or wall nullify. */
  powerSurgeApplied: boolean;
  damageMultiplier: number;
  effectMultiplier: number;
  /** Remaining HP of a surviving Stationary Wall if a wall nullified or won a dual-wall collision. */
  survivingIncomingWallHp: number;
  survivingCounterWallHp: number;
  /** Optional shockwave recoil damage dealt when two Stationary Walls collide and collapse/overload. */
  wallRecoilDamage?: number;
  wallRecoilTarget?: 'incoming' | 'counter' | 'both' | 'none';
  headline: string;
  detailLine: string;
}

/* ───── Expressive Wizard Hit & Status Reactions ───── */

export type WizardReactionKind =
  | 'idle'
  | 'hit-stagger'
  | 'burn-flail'
  | 'soaked-shiver'
  | 'stun-knockdown'
  | 'stun-getup'
  | 'wind-pushback'
  | 'ko'
  | 'victory';

export interface WizardReactionState {
  kind: WizardReactionKind;
  intensity: 'normal' | 'boosted';
  seq: number;
  form?: FormKey | 'base';
  element?: ElementId;
  skipWipeout?: boolean;
}

