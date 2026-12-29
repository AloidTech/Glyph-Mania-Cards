import type { CustomSigilRecord } from './modelTypes';
import type {
  CardinalSlot,
  DamageCategory,
  DiagonalSlot,
  ElementId,
  ElementVisualData,
  FormKey,
  IngestedReading,
  IngestedSigil,
  NormalizedBox,
  RawReading,
  ShapeType,
  SigilRole,
  SlotKey,
  SpellFormKey,
  StatusEffectDefinition,
} from './types';

export interface SigilDefinition {
  systemKey: string;
  mlLabel: string;
  displayLabel: string;
  role: SigilRole;
  elementId?: ElementId;
  formKey?: FormKey;
  /** Whether auto-draw and guide previews rotate this sigil to match its slot's compass direction. */
  rotateToSlotDirection?: boolean;
  baseHitDamage?: number;
  damageCategory?: DamageCategory;
  description: string;
}

export interface FormSpec {
  formKey: SpellFormKey;
  systemKey: string;
  displayLabel: string;
  /** When true, auto-draw and guide previews rotate the form sigil to face its slot's direction; when false, drawn as-is. */
  rotateToSlotDirection: boolean;
  shapeType: ShapeType;
  radius: number;
  penetrationCount: number;
  hitDamageMultiplier: number;
  tickDamageMultiplier: number;
  durationMultiplier: number;
  intervalMultiplier: number;
  speedMultiplier: number;
  recoilImpulse: number;
  stage1Summary: string;
  stage2Summary: string;
}

export const CARDINAL_SLOTS: CardinalSlot[] = ['N', 'E', 'S', 'W'];
export const DIAGONAL_SLOTS: DiagonalSlot[] = ['NW', 'NE', 'SW', 'SE'];
export const TOP_FORM_PAIR: [DiagonalSlot, DiagonalSlot] = ['NW', 'NE'];
export const BOTTOM_FORM_PAIR: [DiagonalSlot, DiagonalSlot] = ['SW', 'SE'];

/**
 * Compass angle (radians in canvas coordinates where +x is East and +y is South)
 * for rotating directional sigils (position anchors and directional form augments) to match their slot.
 */
export const SLOT_DIRECTION_RAD: Record<SlotKey, number> = {
  C: 0,
  E: 0,
  SE: Math.PI / 4,
  S: Math.PI / 2,
  SW: (3 * Math.PI) / 4,
  W: Math.PI,
  NW: (-3 * Math.PI) / 4,
  N: -Math.PI / 2,
  NE: -Math.PI / 4,
};

export const SLOT_ROLE: Record<SlotKey, SigilRole> = {
  C: 'effector',
  N: 'position',
  E: 'position',
  S: 'position',
  W: 'position',
  NW: 'form',
  NE: 'form',
  SW: 'form',
  SE: 'form',
};

export const SLOT_DISPLAY_NAME: Record<SlotKey, string> = {
  C: 'Center (Element)',
  N: 'Top Anchor (N)',
  E: 'Right Anchor (E)',
  S: 'Bottom Anchor (S)',
  W: 'Left Anchor (W)',
  NW: 'Top-Left Form (NW)',
  NE: 'Top-Right Form (NE)',
  SW: 'Bottom-Left Form (SW)',
  SE: 'Bottom-Right Form (SE)',
};

/**
 * Guide box fallbacks (normalized 0..1) so clicking an error for a missing/empty slot
 * still highlights the exact zone on the card pad where the player needs to draw.
 */
export const SLOT_GUIDE_BOX: Record<SlotKey, NormalizedBox> = {
  C: { x: 0.36, y: 0.36, w: 0.28, h: 0.28 },
  N: { x: 0.43, y: 0.03, w: 0.14, h: 0.14 },
  E: { x: 0.83, y: 0.43, w: 0.14, h: 0.14 },
  S: { x: 0.43, y: 0.83, w: 0.14, h: 0.14 },
  W: { x: 0.03, y: 0.43, w: 0.14, h: 0.14 },
  NW: { x: 0.08, y: 0.08, w: 0.22, h: 0.22 },
  NE: { x: 0.70, y: 0.08, w: 0.22, h: 0.22 },
  SW: { x: 0.08, y: 0.70, w: 0.22, h: 0.22 },
  SE: { x: 0.70, y: 0.70, w: 0.22, h: 0.22 },
};

/**
 * Official symbol cover image assets provided for every sigil and card mode.
 */
export const SIGIL_COVER_IMAGES: Record<string, string> = {
  'eff-fire': '/assets/aistudio/eff-fire_764eb8b4.png',
  'eff-water': '/assets/aistudio/eff-water_65c93301.png',
  'eff-earth': '/assets/aistudio/eff-earth_b00e64fd.png',
  'eff-air': '/assets/aistudio/eff-air_9570c7c6.png',
  'eff-lighting':
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 128 128'%3E%3Cpolygon points='76,12 30,68 62,68 46,116 98,54 64,54' fill='%237dd3fc' stroke='%230284c7' stroke-width='6' stroke-linejoin='round'/%3E%3Cpolygon points='71,28 45,62 66,62 56,96 84,58 63,58' fill='%23f0f9ff'/%3E%3C/svg%3E",
  'aug-form-dash': '/assets/aistudio/aug-form-dash_22c4a0dd.png',
  'aug-form-whirl': '/assets/aistudio/aug-form-whirl_8fcefb43.png',
  'aug-form-condense': '/assets/aistudio/aug-form-condense_c2919e0e.png',
  'aug-form-compress': '/assets/aistudio/aug-form-compress_276fd362.png',
  'aug-position': '/assets/aistudio/aug-position_43819945.png',
  'aug-pos-projection': '/assets/aistudio/aug-pos-projection_b2ec0da4.png',
  'aug-pos-station': '/assets/aistudio/aug-pos-station_5ecfa898.png',
};

/**
 * Strict Ingestion Boundary Lookup Table (Master Spec 1.4):
 * Maps volatile ML classifier labels -> immutable system keys & semantic properties.
 * Note: The position augmentor is named "Stationary" (aug-position -> SIGIL_POS_STATIONARY).
 */
export const SIGIL_TABLE: Record<string, SigilDefinition> = {
  'eff-fire': {
    systemKey: 'SIGIL_EFF_FIRE_PYRE',
    mlLabel: 'eff-fire',
    displayLabel: 'Fire',
    role: 'effector',
    elementId: 'FIRE',
    baseHitDamage: 22,
    damageCategory: 'THERMAL',
    description: 'Ignites targets with high thermal impact and lingering burn.',
  },
  'eff-water': {
    systemKey: 'SIGIL_EFF_WATER_SURGE',
    mlLabel: 'eff-water',
    displayLabel: 'Water',
    role: 'effector',
    elementId: 'WATER',
    baseHitDamage: 18,
    damageCategory: 'KINETIC',
    description: 'Pressurized tide that slows enemy recovery.',
  },
  'eff-earth': {
    systemKey: 'SIGIL_EFF_EARTH_CRAG',
    mlLabel: 'eff-earth',
    displayLabel: 'Earth',
    role: 'effector',
    elementId: 'EARTH',
    baseHitDamage: 25,
    damageCategory: 'KINETIC',
    description: 'Heavy stone mass with blunt impact and stun shock.',
  },
  'eff-air': {
    systemKey: 'SIGIL_EFF_AIR_GALE',
    mlLabel: 'eff-air',
    displayLabel: 'Air',
    role: 'effector',
    elementId: 'AIR',
    baseHitDamage: 16,
    damageCategory: 'KINETIC',
    description: 'Cutting gale force that amplifies speed and follow-up hits.',
  },
  'eff-lighting': {
    systemKey: 'SIGIL_EFF_LIGHTNING_BOLT',
    mlLabel: 'eff-lighting',
    displayLabel: 'Lightning',
    role: 'effector',
    elementId: 'LIGHTNING',
    baseHitDamage: 20,
    damageCategory: 'KINETIC',
    description: 'High-voltage electricity that cracks through Water and Air with a jolting stun.',
  },
  'aug-position': {
    systemKey: 'SIGIL_POS_STATIONARY',
    mlLabel: 'aug-position',
    displayLabel: 'Stationary',
    role: 'position',
    rotateToSlotDirection: true,
    description: 'Cardinal stability anchor (each adds +7.5% stability, up to +30%).',
  },
  'aug-form-dash': {
    systemKey: 'SIGIL_FORM_DASH',
    mlLabel: 'aug-form-dash',
    displayLabel: 'Dash',
    role: 'form',
    formKey: 'dash',
    rotateToSlotDirection: false,
    description:
      'High-velocity crescent slash form: strong direct hit (×1.32), fastest speed (×1.48), 2× pierce, and crisp rapid status cadence (×0.85 duration/interval).',
  },
  'aug-form-whirl': {
    systemKey: 'SIGIL_FORM_WHIRL',
    mlLabel: 'aug-form-whirl',
    displayLabel: 'Whirl',
    role: 'form',
    formKey: 'whirl',
    rotateToSlotDirection: false,
    description:
      'Sustained wave/current attack: small initial hit (×0.45), lasts 2× longer, deals continuous wave damage, and preserves elemental effects at ×1.0.',
  },
  'aug-form-condense': {
    systemKey: 'SIGIL_FORM_CONDENSE',
    mlLabel: 'aug-form-condense',
    displayLabel: 'Condense',
    role: 'form',
    formKey: 'condense',
    rotateToSlotDirection: true,
    description:
      'Piercing arrow/spear form: highest initial damage (×1.65) and inflicts Bleeding for steady low continuous damage.',
  },
  'aug-form-compress': {
    systemKey: 'SIGIL_FORM_COMPRESS',
    mlLabel: 'aug-form-compress',
    displayLabel: 'Compress',
    role: 'form',
    formKey: 'compress',
    rotateToSlotDirection: true,
    description:
      'Pressurized sphere form: decent initial damage (×1.25) with huge status effect damage (×1.85) and much faster tick rate.',
  },
};

export const SIGIL_BY_KEY: Record<string, SigilDefinition> = Object.fromEntries(
  Object.values(SIGIL_TABLE).map((def) => [def.systemKey, def]),
);

export const BUILT_IN_SIGIL_IDS: ReadonlySet<string> = new Set(Object.keys(SIGIL_TABLE));

const customSigilRegistry = new Map<string, CustomSigilRecord>();

export function getRegisteredCustomSigils(): CustomSigilRecord[] {
  return Array.from(customSigilRegistry.values());
}

/**
 * Registers or replaces dynamically imported custom sigils inside SIGIL_TABLE,
 * SIGIL_BY_KEY, and SIGIL_COVER_IMAGES so the live game and recognizer use them immediately.
 */
export function registerCustomSigils(sigils: CustomSigilRecord[]): void {
  // Remove previously registered custom sigils that are no longer in the list
  const incomingIds = new Set(sigils.map((s) => s.id));
  for (const prevId of Array.from(customSigilRegistry.keys())) {
    if (!incomingIds.has(prevId) && !BUILT_IN_SIGIL_IDS.has(prevId)) {
      const prevDef = SIGIL_TABLE[prevId];
      if (prevDef) delete SIGIL_BY_KEY[prevDef.systemKey];
      delete SIGIL_TABLE[prevId];
      delete SIGIL_COVER_IMAGES[prevId];
      customSigilRegistry.delete(prevId);
    }
  }

  for (const sigil of sigils) {
    customSigilRegistry.set(sigil.id, sigil);
    const def: SigilDefinition = {
      systemKey: sigil.systemKey,
      mlLabel: sigil.id,
      displayLabel: sigil.label,
      role: sigil.role,
      elementId: sigil.role === 'effector' ? sigil.elementId : undefined,
      formKey: sigil.role === 'form' ? 'dash' : undefined,
      rotateToSlotDirection: sigil.rotationPolicy !== 'fixed',
      baseHitDamage: sigil.role === 'effector' ? sigil.baseHitDamage : undefined,
      damageCategory: sigil.role === 'effector' ? sigil.damageCategory : undefined,
      description: sigil.description,
    };
    SIGIL_TABLE[sigil.id] = def;
    SIGIL_BY_KEY[sigil.systemKey] = def;
    if (sigil.thumbnailDataUrl) {
      SIGIL_COVER_IMAGES[sigil.id] = sigil.thumbnailDataUrl;
    }
  }
}

export function getAllowedLabelsForRole(role: SigilRole): string[] {
  return Object.values(SIGIL_TABLE)
    .filter((def) => def.role === role)
    .map((def) => def.mlLabel);
}

export function getAllKnownSigilIds(): Set<string> {
  return new Set(Object.keys(SIGIL_TABLE));
}

export const roleOfLabel = (mlLabel: string): SigilRole | null =>
  SIGIL_TABLE[mlLabel]?.role ?? null;

export function shouldRotateSigilForSlot(mlLabel: string): boolean {
  const custom = customSigilRegistry.get(mlLabel);
  if (custom) {
    return custom.rotationPolicy !== 'fixed';
  }
  const def = SIGIL_TABLE[mlLabel];
  if (!def) return false;
  if (def.formKey) {
    return FORM_SPECS[def.formKey].rotateToSlotDirection;
  }
  return Boolean(def.rotateToSlotDirection);
}

/**
 * Presentation Layer (Master Spec 3.2):
 * Decoupled from mechanical combat logic.
 */
export const ELEMENT_VISUALS: Record<ElementId, ElementVisualData> = {
  FIRE: {
    elementId: 'FIRE',
    name: 'Fire',
    primaryColor: '#d62828',
    secondaryColor: '#f77f00',
    palette: ['#d62828', '#f77f00', '#fcbf49'],
    particleVfxKey: 'vfx_fire_pyre',
  },
  WATER: {
    elementId: 'WATER',
    name: 'Water',
    primaryColor: '#1d4ed8',
    secondaryColor: '#3b82f6',
    palette: ['#1d4ed8', '#3b82f6', '#93c5fd'],
    particleVfxKey: 'vfx_water_surge',
  },
  EARTH: {
    elementId: 'EARTH',
    name: 'Earth',
    primaryColor: '#7a4b1e',
    secondaryColor: '#a16207',
    palette: ['#7a4b1e', '#a16207', '#57534e'],
    particleVfxKey: 'vfx_earth_crag',
  },
  AIR: {
    elementId: 'AIR',
    name: 'Air',
    primaryColor: '#334155',
    secondaryColor: '#64748b',
    palette: ['#334155', '#64748b', '#cbd5e1'],
    particleVfxKey: 'vfx_air_gale',
  },
  LIGHTNING: {
    elementId: 'LIGHTNING',
    name: 'Lightning',
    primaryColor: '#0284c7',
    secondaryColor: '#38bdf8',
    palette: ['#0284c7', '#38bdf8', '#7dd3fc', '#e0f2fe'],
    particleVfxKey: 'vfx_lightning_bolt',
  },
};

/**
 * Composable Element Effect Registries (Master Spec 3.1 & 3.3):
 * Sigils dynamically resolve their effects from here at assembly time (never snapshot-copied).
 * All durations & intervals are in discrete 10 Hz ticks (1 tick = 100 ms).
 */
export const ELEMENT_EFFECTS: Record<ElementId, StatusEffectDefinition[]> = {
  FIRE: [
    {
      effectType: 'BURNING',
      label: 'Burning',
      baseTickDamage: 4,
      intervalTicks: 5, // 0.5s
      durationTicks: 30, // 3.0s
    },
  ],
  WATER: [
    {
      effectType: 'SLOWED',
      label: 'Soaked / Slowed',
      baseTickDamage: 2,
      intervalTicks: 6,
      durationTicks: 30,
      baseMagnitude: 0.35,
    },
  ],
  EARTH: [
    {
      effectType: 'STUNNED',
      label: 'Quake Stun',
      baseTickDamage: 3,
      intervalTicks: 8,
      durationTicks: 24,
      baseMagnitude: 0.5,
    },
  ],
  AIR: [
    {
      effectType: 'GALE_MARK',
      label: 'Gale Shear',
      baseTickDamage: 3,
      intervalTicks: 4,
      durationTicks: 24,
      baseMagnitude: 0.25,
    },
  ],
  LIGHTNING: [
    {
      effectType: 'STUNNED',
      label: 'Static Shock',
      baseTickDamage: 3,
      intervalTicks: 5,
      durationTicks: 18,
      baseMagnitude: 0.4,
    },
  ],
};

export const SURGE_BASE_STUN_SEC = 3.5;

/**
 * Scales spell Stun penalties by the selected Cast Time bracket so longer turns
 * carry proportionally stronger stun multipliers (30s = 1.0x baseline).
 * 15s -> x0.5, 20s -> x0.75, 30s -> x1.0, 45s -> x1.5, 60s -> x2.0.
 */
export function getTimeBracketStunMultiplier(castTimeSec: number): number {
  if (castTimeSec <= 15) return 0.5;
  if (castTimeSec <= 20) return 0.75;
  if (castTimeSec <= 30) return 1.0;
  if (castTimeSec <= 45) return 1.5;
  if (castTimeSec <= 60) return 2.0;
  return Math.max(0.5, Math.round((castTimeSec / 30) * 4) / 4);
}

/**
 * Converts a STUNNED status payload's durationTicks (10 Hz) into the number of seconds
 * deducted from the struck opponent's next-turn cast timer (half-second precision).
 * Base Earth (24 ticks) = 4s at 30s bracket; scales with Form duration & Cast Time bracket.
 */
export function computeStunCastTimePenaltySec(
  durationTicks: number,
  scale = 1,
  castTimeSec?: number,
): number {
  const bracketMult =
    castTimeSec !== undefined ? getTimeBracketStunMultiplier(castTimeSec) : 1;
  const raw = (durationTicks / 6) * scale * bracketMult;
  return Math.max(0.5, Math.round(raw * 2) / 2);
}

/**
 * Unified elemental & Clash-Boosted Stun penalty (seconds deducted from target's next turn):
 * - Earth always stuns (-4.0s base at 24 ticks in 30s bracket, scaled by Form duration & Time Bracket).
 * - Air (Wind) always stuns lighter than Earth (-2.0s base at 24 ticks in 30s bracket, scaled by Form & Time Bracket).
 * - Fire / Water deal 0s base Stun normally, but deal a punishing Surge Stun when Clash-Boosted.
 * - Boosted Earth & Wind stack their boosted base stun with Surge Stun (base * 1.35 + Surge).
 */
export function computeElementStunPenaltySec(
  element: ElementId,
  durationTicks: number,
  options?: { boosted?: boolean; scale?: number; castTimeSec?: number },
): number {
  const boosted = options?.boosted ?? false;
  const bracketMult =
    options?.castTimeSec !== undefined
      ? getTimeBracketStunMultiplier(options.castTimeSec)
      : 1;
  const scale = (options?.scale ?? 1) * bracketMult;

  let baseSec = 0;
  if (element === 'EARTH') {
    baseSec = (durationTicks / 6) * scale;
  } else if (element === 'LIGHTNING') {
    baseSec = (durationTicks / 6) * scale;
  } else if (element === 'AIR') {
    baseSec = (durationTicks / 12) * scale;
  }

  let total = baseSec;
  if (boosted) {
    total = baseSec > 0 ? baseSec * 1.35 + SURGE_BASE_STUN_SEC * scale : SURGE_BASE_STUN_SEC * scale;
  }

  if (total <= 0) return 0;
  return Math.max(0.5, Math.round(total * 2) / 2);
}

export function formatSecondsShort(sec: number): string {
  return Number.isInteger(sec) ? `${sec}s` : `${sec.toFixed(1)}s`;
}

export type StabilityCrackTier = 'pristine' | 'hairline' | 'fractured' | 'fragile';

export interface StabilityCrackMeta {
  tier: StabilityCrackTier;
  label: string;
  color: string;
  crackCount: number;
}

export function getStabilityCrackMeta(stabilityPercent: number): StabilityCrackMeta {
  if (stabilityPercent >= 90) {
    return { tier: 'pristine', label: 'Pristine', color: '#15803d', crackCount: 0 };
  }
  if (stabilityPercent >= 70) {
    return { tier: 'hairline', label: 'Stable', color: '#0f766e', crackCount: 1 };
  }
  if (stabilityPercent >= 45) {
    return { tier: 'fractured', label: 'Fractured', color: '#b45309', crackCount: 3 };
  }
  return { tier: 'fragile', label: 'Fragile', color: '#d62828', crackCount: 5 };
}

/**
 * Neutral Default Spell Spec ('base' — Bolt):
 * Automatically cast whenever a solid glyph has no diagonal Form pair drawn.
 */
export const BASE_FORM_SPEC: FormSpec = {
  formKey: 'base',
  systemKey: 'SIGIL_FORM_BASE',
  displayLabel: 'Bolt',
  rotateToSlotDirection: false,
  shapeType: 'SPHERE',
  radius: 19,
  penetrationCount: 1,
  hitDamageMultiplier: 1.0,
  tickDamageMultiplier: 1.0,
  durationMultiplier: 1.0,
  intervalMultiplier: 1.0,
  speedMultiplier: 1.0,
  recoilImpulse: 10,
  stage1Summary: 'Default neutral elemental bolt (×1.00 all multipliers). Used when no Form pair is drawn.',
  stage2Summary: 'Neutral elemental burst (×1.00)',
};

/**
 * Form Specs (Master Spec Part 2):
 * Forms scale Effector numbers and define geometry, penetration, and recoil.
 * Top pair (NW+NE) = First Form (Stage 1), Bottom pair (SW+SE) = Last Form (Stage 2).
 */
export const FORM_SPECS: Record<FormKey, FormSpec> = {
  dash: {
    formKey: 'dash',
    systemKey: 'SIGIL_FORM_DASH',
    displayLabel: 'Dash',
    rotateToSlotDirection: false,
    shapeType: 'LANCE_RAY',
    radius: 22,
    penetrationCount: 2,
    hitDamageMultiplier: 1.32,
    tickDamageMultiplier: 1.08,
    durationMultiplier: 0.85,
    intervalMultiplier: 0.85,
    speedMultiplier: 1.48,
    recoilImpulse: 18,
    stage1Summary: 'High-velocity crescent slash (×1.32 hit, ×1.48 speed, 2× pierce)',
    stage2Summary: 'Rapid cross-slash cleave burst (×1.32 hit)',
  },
  whirl: {
    formKey: 'whirl',
    systemKey: 'SIGIL_FORM_WHIRL',
    displayLabel: 'Whirl',
    rotateToSlotDirection: false,
    shapeType: 'RING_VORTEX',
    radius: 38,
    penetrationCount: Infinity,
    hitDamageMultiplier: 0.45,
    tickDamageMultiplier: 1.0,
    durationMultiplier: 2.0,
    intervalMultiplier: 1.0,
    speedMultiplier: 0.72,
    recoilImpulse: 6,
    stage1Summary: 'Sustained wave surge (small hit, continuous damage & effects)',
    stage2Summary: 'Lingering wave current hazard',
  },
  condense: {
    formKey: 'condense',
    systemKey: 'SIGIL_FORM_CONDENSE',
    displayLabel: 'Condense',
    rotateToSlotDirection: true,
    shapeType: 'LANCE_RAY',
    radius: 14,
    penetrationCount: 3,
    hitDamageMultiplier: 1.65,
    tickDamageMultiplier: 1.0,
    durationMultiplier: 1.1,
    intervalMultiplier: 1.0,
    speedMultiplier: 1.35,
    recoilImpulse: 14,
    stage1Summary: 'Piercing arrow/spear (high initial DMG + Bleeding)',
    stage2Summary: 'Impaling spear follow-up + Bleed',
  },
  compress: {
    formKey: 'compress',
    systemKey: 'SIGIL_FORM_COMPRESS',
    displayLabel: 'Compress',
    rotateToSlotDirection: true,
    shapeType: 'SPHERE',
    radius: 30,
    penetrationCount: 1,
    hitDamageMultiplier: 1.25,
    tickDamageMultiplier: 1.85,
    durationMultiplier: 1.25,
    intervalMultiplier: 0.55,
    speedMultiplier: 0.92,
    recoilImpulse: 22,
    stage1Summary: 'Dense sphere (decent hit, ×1.85 effect DMG & rapid rate)',
    stage2Summary: 'Pressurized sphere burst (amplified effects)',
  },
};

export const ALL_FORM_SPECS: Record<SpellFormKey, FormSpec> = {
  base: BASE_FORM_SPEC,
  ...FORM_SPECS,
};

export function getFormSpec(form: SpellFormKey | null | undefined): FormSpec {
  if (!form || form === 'base') return BASE_FORM_SPEC;
  return FORM_SPECS[form];
}

/** Minimum classifier confidence (70%) required for a sigil to be considered solid. */
export const MIN_SOLID_CONFIDENCE = 0.7;
export const WEAK_CONFIDENCE_THRESHOLD = MIN_SOLID_CONFIDENCE;

/**
 * Ingestion Boundary: converts raw ML/recognizer output into domain sigils
 * keyed by immutable systemKey. Downstream code never branches on mlLabel.
 */
export function ingestReading(raw: RawReading): IngestedReading {
  const sigils: Partial<Record<SlotKey, IngestedSigil>> = {};

  for (const [slotKey, entry] of Object.entries(raw.sigils) as Array<
    [SlotKey, RawReading['sigils'][SlotKey]]
  >) {
    if (!entry) continue;
    const def = SIGIL_TABLE[entry.mlLabel];
    sigils[slotKey] = {
      slot: slotKey,
      systemKey: def ? def.systemKey : '__unknown__',
      mlLabel: entry.mlLabel,
      displayLabel: def ? def.displayLabel : 'Unknown',
      role: def ? def.role : null,
      elementId: def?.elementId,
      formKey: def?.formKey,
      confidence: entry.confidence,
      weak: entry.confidence < MIN_SOLID_CONFIDENCE,
      box: entry.box,
      alternatives: entry.alternatives,
      clipped: entry.clipped,
      pixelCount: entry.pixelCount,
      cutoutDataUrl: entry.cutoutDataUrl,
      tensorPreviewDataUrl: entry.tensorPreviewDataUrl,
    };
  }

  return {
    source: raw.source,
    sigils,
    errors: raw.errors ?? [],
    stray: raw.stray ?? [],
  };
}
