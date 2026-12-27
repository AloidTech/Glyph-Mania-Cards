import {
  ELEMENT_EFFECTS,
  ELEMENT_VISUALS,
  getFormSpec,
  SIGIL_BY_KEY,
} from './sigilRegistry.ts';
import type {
  ActiveStatusEffect,
  CombatEntity,
  FormKey,
  IDirectionalBasis,
  IPhenomenonBlueprint,
  MovementState,
  ResolvedGlyph,
  ShapeConfiguration,
  SpellFormKey,
  StatusEffectPayload,
  Vec3,
} from './types.ts';

/**
 * Engine-Wide Discrete Tick Standard (Master Spec 4.1):
 * Fixed 10 Hz tick loop -> dt = 0.10s = 100ms per tick.
 */
export const GAME_TICK_CONFIG = {
  TICK_HZ: 10,
  TICK_DELTA_SEC: 0.1,
  TICK_MS: 100,
} as const;

/**
 * Injectable Directional Basis for the 2D Side-View Arena (Master Spec 5.1):
 * Keeps the Phenomenon engine decoupled from rendering perspective.
 */
export function createSideViewBasis(facingDir: 1 | -1): IDirectionalBasis {
  return {
    forward: { x: facingDir, y: 0, z: 0 },
    backward: { x: -facingDir, y: 0, z: 0 },
    up: { x: 0, y: -1, z: 0 },
    down: { x: 0, y: 1, z: 0 },
  };
}

export interface AssemblyResult {
  phenomena: BasePhenomenon[];
  casterRecoilImpulse: Vec3;
  blueprintSummary: {
    spellName: string;
    isWall: boolean;
    wallStrength: number;
    stage1: IPhenomenonBlueprint;
    stage2: IPhenomenonBlueprint | null;
    totalExpectedHitDamage: number;
    totalStatusTickDamage: number;
  };
}

export interface CastAttemptResult {
  succeeded: boolean;
  roll: number;
  requiredStability: number;
  assembly: AssemblyResult | null;
}

/**
 * BasePhenomenon (Master Spec 6.2):
 * Manages discrete 10 Hz lifecycle, movement, penetration counter, and Stage 1 -> Stage 2 chaining.
 */
export abstract class BasePhenomenon {
  public readonly id: string;
  public readonly blueprint: IPhenomenonBlueprint;
  public currentPosition: Vec3;
  public movementState: MovementState;
  public elapsedTicks = 0;
  public remainingLifetimeTicks: number;
  public penetrationRemaining: number;
  public isDestroyed = false;
  public hasTriggeredNextStage = false;

  constructor(blueprint: IPhenomenonBlueprint, spawnOrigin: Vec3, idSuffix = '') {
    this.id = `pheno-${Date.now()}-${Math.random().toString(36).slice(2, 6)}${idSuffix}`;
    this.blueprint = blueprint;
    this.movementState = blueprint.movement;
    this.remainingLifetimeTicks = blueprint.lifetimeTicks;
    this.penetrationRemaining = blueprint.shape.penetrationCount;
    this.currentPosition =
      blueprint.movement.type === 'STATIONARY'
        ? { ...blueprint.movement.anchorPoint }
        : { ...spawnOrigin };
  }

  public tick(): void {
    if (this.isDestroyed) return;
    this.elapsedTicks++;
    this.remainingLifetimeTicks--;

    this.updateMovement();
    this.onTickPeriodic();

    if (this.remainingLifetimeTicks <= 0) {
      this.dissipate();
    }
  }

  protected abstract updateMovement(): void;
  protected abstract onTickPeriodic(): void;

  public handleEntityOverlap(
    target: CombatEntity,
    damageScale = 1,
  ): { hitDamage: number; appliedStatuses: ActiveStatusEffect[]; spawnedStage2: BasePhenomenon | null } {
    if (this.isDestroyed) {
      return { hitDamage: 0, appliedStatuses: [], spawnedStage2: null };
    }

    const hitDamage = Math.max(1, Math.round(this.blueprint.baseHitDamage * damageScale));
    target.applyDamage(hitDamage, this.blueprint.visual.elementId, this.blueprint.damageCategory);

    const appliedStatuses: ActiveStatusEffect[] = [];
    for (const status of this.blueprint.statusPayloads) {
      const active: ActiveStatusEffect = {
        ...status,
        remainingTicks: status.durationTicks,
        elapsedTicks: 0,
      };
      target.attachStatusEffect(active);
      appliedStatuses.push(active);
    }

    let spawnedStage2: BasePhenomenon | null = null;
    if (this.blueprint.nextStageBlueprint && !this.hasTriggeredNextStage) {
      this.hasTriggeredNextStage = true;
      spawnedStage2 = instantiateStage2Phenomenon(
        this.blueprint.nextStageBlueprint,
        { ...target.position },
      );
    }

    if (this.penetrationRemaining !== Infinity) {
      this.penetrationRemaining--;
      if (this.penetrationRemaining <= 0) {
        this.dissipate();
      }
    }

    return { hitDamage, appliedStatuses, spawnedStage2 };
  }

  public dissipate(): void {
    this.isDestroyed = true;
  }
}

export class StationaryZonePhenomenon extends BasePhenomenon {
  protected updateMovement(): void {
    // Anchored at movementState.anchorPoint
  }

  protected onTickPeriodic(): void {
    // Periodic zone pulses handled by arena tick controller on intervalTicks
  }
}

export class ProjectilePhenomenon extends BasePhenomenon {
  protected updateMovement(): void {
    if (this.movementState.type !== 'LINEAR_PROJECTILE') return;
    const step = this.movementState.speed * GAME_TICK_CONFIG.TICK_DELTA_SEC;
    this.currentPosition.x += this.movementState.directionVector.x * step;
    this.currentPosition.y += this.movementState.directionVector.y * step;
    this.currentPosition.z += this.movementState.directionVector.z * step;
  }

  protected onTickPeriodic(): void {
    // Trail emissions handled by renderer from blueprint.visual
  }
}

function instantiateStage2Phenomenon(
  stage2Blueprint: IPhenomenonBlueprint,
  triggerOrigin: Vec3,
): BasePhenomenon {
  const anchoredBlueprint: IPhenomenonBlueprint = {
    ...stage2Blueprint,
    movement: { type: 'STATIONARY', anchorPoint: { ...triggerOrigin } },
  };
  return new StationaryZonePhenomenon(anchoredBlueprint, triggerOrigin, '-s2');
}

function buildStageBlueprint(
  glyph: ResolvedGlyph,
  formKey: SpellFormKey | null,
  stageIndex: 1 | 2,
  movement: MovementState,
  emissionScale: number,
): IPhenomenonBlueprint {
  const elementId = glyph.element!;
  const effector = glyph.elementSystemKey ? SIGIL_BY_KEY[glyph.elementSystemKey] : null;
  const visual = ELEMENT_VISUALS[elementId];
  const baseDamage = effector?.baseHitDamage ?? 18;
  const damageCategory = effector?.damageCategory ?? 'THERMAL';
  const resolvedForm: SpellFormKey = formKey ?? 'base';
  const formSpec = getFormSpec(resolvedForm);

  const hitMult = formSpec.hitDamageMultiplier;
  const tickMult = formSpec.tickDamageMultiplier;
  const durMult = formSpec.durationMultiplier;
  const intMult = formSpec.intervalMultiplier;

  // Stage 2 follow-up bursts apply a balanced 0.65x factor so 2-stage combos feel distinct & tactical
  const stageFactor = stageIndex === 2 ? 0.65 : 1.0;

  const computedHitDamage = Math.max(
    1,
    Math.round(baseDamage * hitMult * emissionScale * stageFactor),
  );

  // Dynamically inherit live element effects (no snapshot rot — Master Spec 3.3)
  const inheritedEffects = ELEMENT_EFFECTS[elementId] ?? [];
  const statusPayloads: StatusEffectPayload[] = inheritedEffects.map((eff) => ({
    effectType: eff.effectType,
    label: eff.label,
    tickDamage: Math.max(1, Math.round(eff.baseTickDamage * tickMult * emissionScale)),
    intervalTicks: Math.max(1, Math.round(eff.intervalTicks * intMult)),
    durationTicks: Math.max(4, Math.round(eff.durationTicks * durMult)),
    magnitude: eff.baseMagnitude,
  }));

  // Condense (spear/arrow form) inflicts low continuous Bleeding alongside its high initial strike
  if (formKey === 'condense') {
    statusPayloads.push({
      effectType: 'BLEEDING',
      label: 'Bleeding',
      tickDamage: 2,
      intervalTicks: 5,
      durationTicks: 30,
      magnitude: 0.2,
    });
  }

  // Whirl (wave/current form) adds sustained continuous wave damage while keeping elemental effects at 1.0x
  if (formKey === 'whirl') {
    statusPayloads.push({
      effectType: 'WAVE_SURGE',
      label: 'Wave Current',
      tickDamage: Math.max(2, Math.round(baseDamage * 0.16 * emissionScale)),
      intervalTicks: 4,
      durationTicks: Math.max(36, Math.round(24 * durMult)),
      magnitude: 0.3,
    });
  }

  const shape: ShapeConfiguration = {
    shapeType: formSpec.shapeType,
    formKey: formSpec.formKey,
    radius: formSpec.radius,
    penetrationCount: formSpec.penetrationCount,
  };

  const formTitle = formSpec.displayLabel;
  const modeTitle = movement.type === 'STATIONARY' ? 'Ward' : formTitle;
  const lifetimeTicks =
    resolvedForm === 'whirl'
      ? Math.max(36, Math.round(28 * durMult))
      : movement.type === 'STATIONARY'
        ? Math.max(18, Math.round(24 * durMult))
        : Math.max(12, Math.round(18 / formSpec.speedMultiplier));

  return {
    name: `${visual.name} ${stageIndex === 2 ? formTitle : modeTitle}`,
    stageIndex,
    movement,
    shape,
    baseHitDamage: computedHitDamage,
    damageCategory,
    statusPayloads,
    visual,
    lifetimeTicks,
    recoilImpulse: formSpec.recoilImpulse,
  };
}

const ELEMENT_EPITHETS: Record<string, Record<SpellFormKey, string>> = {
  FIRE: {
    base: 'Cinder',
    dash: 'Blaze',
    whirl: 'Wildfire',
    condense: 'Crimson',
    compress: 'Solar',
  },
  WATER: {
    base: 'Tide',
    dash: 'Riptide',
    whirl: 'Abyssal',
    condense: 'Glacial',
    compress: 'Maelstrom',
  },
  EARTH: {
    base: 'Flint',
    dash: 'Granite',
    whirl: 'Seismic',
    condense: 'Obsidian',
    compress: 'Tectonic',
  },
  AIR: {
    base: 'Breeze',
    dash: 'Zephyr',
    whirl: 'Cyclone',
    condense: 'Tempest',
    compress: 'Vortex',
  },
};

const PROJECTILE_NOUNS: Record<SpellFormKey, string> = {
  base: 'Bolt',
  dash: 'Dash',
  whirl: 'Wave',
  condense: 'Spear',
  compress: 'Sphere',
};

const WALL_NOUNS: Record<SpellFormKey, string> = {
  base: 'Ward',
  dash: 'Razor Wall',
  whirl: 'Curtain Wall',
  condense: 'Spire Wall',
  compress: 'Bastion Wall',
};

const STAGE2_SUFFIX: Record<FormKey, string> = {
  dash: 'Cleave',
  whirl: 'Tide',
  condense: 'Impale',
  compress: 'Nova',
};

/**
 * Generates an evocative, deterministic Phenomenon Name directly from the glyph's config:
 * stability/anchor tier + element + primary form + movement mode (Wall vs Projectile) + stage 2 form.
 */
export function generatePhenomenonName(
  glyph: ResolvedGlyph,
  primaryForm: SpellFormKey,
  secondaryForm: FormKey | null,
): string {
  const el = glyph.element ?? 'FIRE';
  const isWall = glyph.movementMode === 'STATIONARY';
  const anchors = glyph.validCardinals.length;
  const hasExplicitForm = Boolean(glyph.forms.first || glyph.forms.last);

  let prefix = '';
  if (glyph.emissionPattern === 'RESONANT_TWIN_STAGE') {
    prefix = 'Resonant';
  } else if (anchors === 4) {
    prefix = 'Grand';
  } else if (anchors >= 2) {
    prefix = 'Anchored';
  } else if (anchors === 0 && !hasExplicitForm) {
    prefix = 'Raw';
  }

  const epithet = ELEMENT_EPITHETS[el]?.[primaryForm] ?? ELEMENT_VISUALS[el].name;
  const formNoun = isWall ? WALL_NOUNS[primaryForm] : PROJECTILE_NOUNS[primaryForm];
  const coreName = [prefix, epithet, formNoun].filter(Boolean).join(' ');

  if (secondaryForm && secondaryForm !== primaryForm) {
    return `${coreName} · ${STAGE2_SUFFIX[secondaryForm]}`;
  }
  return coreName;
}

/**
 * PhenomenonAssembler (Master Spec 6.3):
 * Translates a solid ResolvedGlyph + view-specific IDirectionalBasis into
 * Stage 1 (First Form: NW+NE, defaulting to neutral 'base' Bolt when no form is drawn) -> Stage 2 (Last Form: SW+SE).
 */
export function assemblePhenomenon(
  glyph: ResolvedGlyph,
  casterOrigin: Vec3,
  targetOrigin: Vec3,
  basis: IDirectionalBasis,
): AssemblyResult | null {
  if (!glyph.solid || !glyph.element) return null;

  const firstForm = glyph.forms.first;
  const lastForm = glyph.forms.last;
  const isWall = glyph.movementMode === 'STATIONARY';

  // Default to neutral 'base' Bolt (1.0x multipliers) when no Form pair is provided
  const primaryForm: SpellFormKey = firstForm ?? lastForm ?? 'base';
  const secondaryForm: FormKey | null = firstForm && lastForm ? lastForm : null;

  // Emission scaling from diagonal form pattern
  const emissionScale =
    glyph.emissionPattern === 'RESONANT_TWIN_STAGE'
      ? 1.15
      : glyph.emissionPattern === 'FOCUSED_SINGLE_STAGE'
        ? 1.05
        : 1.0;

  const primaryFormSpec = getFormSpec(primaryForm);
  const speed = 340 * primaryFormSpec.speedMultiplier;

  const stage1Movement: MovementState = isWall
    ? {
        type: 'STATIONARY',
        anchorPoint: {
          x: casterOrigin.x + basis.forward.x * 84,
          y: casterOrigin.y,
          z: casterOrigin.z,
        },
      }
    : {
        type: 'LINEAR_PROJECTILE',
        speed,
        directionVector: { ...basis.forward },
      };

  let stage2Blueprint: IPhenomenonBlueprint | null = null;
  if (secondaryForm) {
    const stage2Anchor: Vec3 = isWall
      ? {
          x: casterOrigin.x + basis.forward.x * 110,
          y: casterOrigin.y,
          z: casterOrigin.z,
        }
      : { ...targetOrigin };

    stage2Blueprint = buildStageBlueprint(
      glyph,
      secondaryForm,
      2,
      { type: 'STATIONARY', anchorPoint: stage2Anchor },
      emissionScale,
    );
  }

  const stage1Blueprint = buildStageBlueprint(
    glyph,
    primaryForm,
    1,
    stage1Movement,
    emissionScale,
  );
  if (stage2Blueprint) {
    stage1Blueprint.nextStageBlueprint = stage2Blueprint;
  }

  const primaryInstance =
    stage1Movement.type === 'STATIONARY'
      ? new StationaryZonePhenomenon(stage1Blueprint, casterOrigin, '-s1')
      : new ProjectilePhenomenon(stage1Blueprint, casterOrigin, '-s1');

  const recoilMag = stage1Blueprint.recoilImpulse * (isWall ? 0.25 : 1);
  const casterRecoilImpulse: Vec3 = {
    x: -basis.forward.x * recoilMag,
    y: -basis.forward.y * recoilMag,
    z: -basis.forward.z * recoilMag,
  };

  const spellName = generatePhenomenonName(glyph, primaryForm, secondaryForm);

  // Sum full DoT potential across status payloads so DoT-heavy & Whirl spells
  // channel their sustained energy fairly into both Stationary Walls and Clashes.
  const sumStatusTickDamage = (bp: IPhenomenonBlueprint | null): number => {
    if (!bp) return 0;
    return bp.statusPayloads.reduce(
      (sum, st) => sum + st.tickDamage * Math.floor(st.durationTicks / st.intervalTicks),
      0,
    );
  };
  const stage1DotTotal = sumStatusTickDamage(stage1Blueprint);
  const stage2DotTotal = sumStatusTickDamage(stage2Blueprint);

  // Stationary phenomena form a defensive vertical Wall (0 damage to opponent),
  // converting direct impact + DoT energy + Whirl current mass + Earth mass into barrier strength.
  const effectorBase = glyph.elementSystemKey
    ? SIGIL_BY_KEY[glyph.elementSystemKey]?.baseHitDamage ?? 18
    : 18;
  const stage1WaveMass = primaryForm === 'whirl' ? 10 : 0;
  const stage2WaveMass = secondaryForm === 'whirl' ? 7 : 0;
  const earthMassBonus = glyph.element === 'EARTH' ? 4 : 0;
  const stage1WallEnergy =
    stage1Blueprint.baseHitDamage +
    Math.round(stage1DotTotal * 0.28) +
    stage1WaveMass +
    earthMassBonus;
  const stage2WallEnergy = stage2Blueprint
    ? stage2Blueprint.baseHitDamage + Math.round(stage2DotTotal * 0.22) + stage2WaveMass
    : 0;
  const wallBase = Math.max(
    Math.round(stage1WallEnergy * 0.86),
    Math.round(effectorBase * emissionScale),
  );
  const stage2WallBonus = stage2Blueprint
    ? Math.max(8, Math.round(stage2WallEnergy * 0.52))
    : 0;
  const anchorWallBonus = glyph.validCardinals.length * 2;
  const wallStrength = isWall ? Math.max(18, wallBase + stage2WallBonus + anchorWallBonus) : 0;

  const totalExpectedHitDamage = isWall
    ? 0
    : stage1Blueprint.baseHitDamage + (stage2Blueprint ? stage2Blueprint.baseHitDamage : 0);
  const totalStatusTickDamage = isWall
    ? 0
    : stage1DotTotal + Math.round(stage2DotTotal * 0.65);

  return {
    phenomena: [primaryInstance],
    casterRecoilImpulse,
    blueprintSummary: {
      spellName,
      isWall,
      wallStrength,
      stage1: stage1Blueprint,
      stage2: stage2Blueprint,
      totalExpectedHitDamage,
      totalStatusTickDamage,
    },
  };
}

/**
 * Rolls the Staged Stability check (0..100%) before activating the phenomenon.
 * Higher stability directly reduces misfire failure chance.
 */
export function attemptCast(
  glyph: ResolvedGlyph,
  casterOrigin: Vec3,
  targetOrigin: Vec3,
  basis: IDirectionalBasis,
  options?: { disableBreak?: boolean },
): CastAttemptResult {
  const requiredStability = glyph.stability.totalPercent;
  const rawRoll = Math.round(Math.random() * 1000) / 10; // 0.0 .. 100.0
  const roll = options?.disableBreak
    ? Math.min(rawRoll, Math.max(0, requiredStability - 0.1))
    : rawRoll;
  const succeeded = options?.disableBreak ? true : roll <= requiredStability;

  if (!succeeded) {
    return {
      succeeded: false,
      roll,
      requiredStability,
      assembly: null,
    };
  }

  return {
    succeeded: true,
    roll,
    requiredStability,
    assembly: assemblePhenomenon(glyph, casterOrigin, targetOrigin, basis),
  };
}
