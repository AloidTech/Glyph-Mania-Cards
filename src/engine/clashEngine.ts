import type { AssemblyResult } from './phenomenonEngine';
import { getTimeBracketStunMultiplier } from './sigilRegistry.ts';
import type {
  ClashContender,
  ClashResolution,
  ElementId,
  ElementInteraction,
  FormInteraction,
  FormKey,
  MovementMode,
  ResolvedGlyph,
  SpellFormKey,
} from './types';

/**
 * Stationary Walls gain a built-in defensive collision fortification bonus,
 * making them the premier defensive counter — but they ONLY nullify and never
 * overpower or receive a Power Surge boost.
 */
export const STATIONARY_FORTIFICATION_MULT = 1.35;

/**
 * Power Surge boost awarded strictly when a Projectile overpowers another Projectile.
 * Projectiles breaching a Stationary Wall do NOT receive a boost (1.0x base).
 */
export const POWER_SURGE_DAMAGE_MULT = 1.35;
export const POWER_SURGE_EFFECT_MULT = 1.35;

/**
 * Element-vs-Element Power-Threshold Matrix:
 * Every element can overcome any other element, but the power ratio needed scales by pairing:
 * - Natural opposites (Water <-> Fire) oppose each other cleanly at low ratios (~0.95x - 1.05x).
 * - Earth easily grounds Air (0.82x), while Air needs high power to break Earth (1.38x).
 * - Water or Fire have a hard time stopping Earth (1.40x) or Air (1.32x - 1.35x).
 * - Mirrors require a clear +15% power margin (1.15x) or they mutually nullify.
 */
export const ELEMENT_INTERACTIONS: Record<ElementId, Record<ElementId, ElementInteraction>> = {
  FIRE: {
    FIRE: {
      source: 'FIRE',
      target: 'FIRE',
      overcomeRatio: 1.15,
      reactionTitle: 'Resonant Blaze',
      advantage: 'neutral',
      tintColor: '#ea580c',
      summary: 'Mirror flame clash — needs 1.15× power to overpower.',
    },
    WATER: {
      source: 'FIRE',
      target: 'WATER',
      overcomeRatio: 1.05,
      reactionTitle: 'Steam Flash',
      advantage: 'neutral',
      tintColor: '#f59e0b',
      summary: 'Direct elemental opposites — Fire vaporizes Water at 1.05× power.',
    },
    EARTH: {
      source: 'FIRE',
      target: 'EARTH',
      overcomeRatio: 1.4,
      reactionTitle: 'Flame vs. Crag',
      advantage: 'target',
      tintColor: '#9a3412',
      summary: 'Fire struggles against solid Earth — needs 1.40× power to break through.',
    },
    AIR: {
      source: 'FIRE',
      target: 'AIR',
      overcomeRatio: 1.32,
      reactionTitle: 'Wildfire Draft',
      advantage: 'target',
      tintColor: '#d97706',
      summary: 'Gale winds scatter loose flame — Fire needs 1.32× power to overwhelm Air.',
    },
    LIGHTNING: {
      source: 'FIRE',
      target: 'LIGHTNING',
      overcomeRatio: 1.05,
      reactionTitle: 'Plasma Flash',
      advantage: 'neutral',
      tintColor: '#c084fc',
      summary: 'Superheated flame collides evenly with Electricity — needs 1.05× power.',
    },
  },
  WATER: {
    FIRE: {
      source: 'WATER',
      target: 'FIRE',
      overcomeRatio: 0.95,
      reactionTitle: 'Thermal Quench',
      advantage: 'source',
      tintColor: '#0284c7',
      summary: 'Direct elemental opposite — Water cleanly quenches Fire at 0.95× power.',
    },
    WATER: {
      source: 'WATER',
      target: 'WATER',
      overcomeRatio: 1.15,
      reactionTitle: 'Tidal Lock',
      advantage: 'neutral',
      tintColor: '#1d4ed8',
      summary: 'Mirror current clash — needs 1.15× power to overpower.',
    },
    EARTH: {
      source: 'WATER',
      target: 'EARTH',
      overcomeRatio: 1.4,
      reactionTitle: 'Tide vs. Stone',
      advantage: 'target',
      tintColor: '#1e3a8a',
      summary: 'Water has a hard time breaking heavy Earth — needs 1.40× power.',
    },
    AIR: {
      source: 'WATER',
      target: 'AIR',
      overcomeRatio: 1.35,
      reactionTitle: 'Mist Scatter',
      advantage: 'target',
      tintColor: '#0369a1',
      summary: 'High winds disperse water spray — Water needs 1.35× power against Air.',
    },
    LIGHTNING: {
      source: 'WATER',
      target: 'LIGHTNING',
      overcomeRatio: 1.32,
      reactionTitle: 'Short Circuit',
      advantage: 'target',
      tintColor: '#9333ea',
      summary: 'Water conducts Electricity straight back — Water needs 1.32× power.',
    },
  },
  EARTH: {
    FIRE: {
      source: 'EARTH',
      target: 'FIRE',
      overcomeRatio: 1.15,
      reactionTitle: 'Smothering Crag',
      advantage: 'source',
      tintColor: '#7a4b1e',
      summary: 'Dense stone smothers flame — Earth overcomes Fire at 1.15× power.',
    },
    WATER: {
      source: 'EARTH',
      target: 'WATER',
      overcomeRatio: 1.15,
      reactionTitle: 'Earthen Breakwater',
      advantage: 'source',
      tintColor: '#78350f',
      summary: 'Heavy rock dams up water — Earth overcomes Water at 1.15× power.',
    },
    EARTH: {
      source: 'EARTH',
      target: 'EARTH',
      overcomeRatio: 1.15,
      reactionTitle: 'Seismic Grind',
      advantage: 'neutral',
      tintColor: '#713f12',
      summary: 'Mirror stone collision — needs 1.15× power to shatter.',
    },
    AIR: {
      source: 'EARTH',
      target: 'AIR',
      overcomeRatio: 0.82,
      reactionTitle: 'Stone Shelter',
      advantage: 'source',
      tintColor: '#854d0e',
      summary: 'Earth stops Air effortlessly — needs only 0.82× power to crush Wind.',
    },
    LIGHTNING: {
      source: 'EARTH',
      target: 'LIGHTNING',
      overcomeRatio: 0.85,
      reactionTitle: 'Grounding Rod',
      advantage: 'source',
      tintColor: '#92400e',
      summary: 'Solid Earth grounds Electricity cleanly — needs only 0.85× power.',
    },
  },
  AIR: {
    FIRE: {
      source: 'AIR',
      target: 'FIRE',
      overcomeRatio: 1.12,
      reactionTitle: 'Gale Scatter',
      advantage: 'source',
      tintColor: '#475569',
      summary: 'Focused gusts shear flame apart — Air overcomes Fire at 1.12× power.',
    },
    WATER: {
      source: 'AIR',
      target: 'WATER',
      overcomeRatio: 1.2,
      reactionTitle: 'Squall Shear',
      advantage: 'source',
      tintColor: '#334155',
      summary: 'Cutting squalls disperse water — Air overcomes Water at 1.20× power.',
    },
    EARTH: {
      source: 'AIR',
      target: 'EARTH',
      overcomeRatio: 1.38,
      reactionTitle: 'Wind vs. Monolith',
      advantage: 'target',
      tintColor: '#475569',
      summary: 'Wind struggles to crack solid rock — Air needs 1.38× power vs. Earth.',
    },
    AIR: {
      source: 'AIR',
      target: 'AIR',
      overcomeRatio: 1.15,
      reactionTitle: 'Twin Cyclone',
      advantage: 'neutral',
      tintColor: '#64748b',
      summary: 'Mirror gale collision — needs 1.15× power to overpower.',
    },
    LIGHTNING: {
      source: 'AIR',
      target: 'LIGHTNING',
      overcomeRatio: 1.28,
      reactionTitle: 'Ionized Squall',
      advantage: 'target',
      tintColor: '#a855f7',
      summary: 'Charged air arcs rapidly — Air needs 1.28× power against Electricity.',
    },
  },
  LIGHTNING: {
    FIRE: {
      source: 'LIGHTNING',
      target: 'FIRE',
      overcomeRatio: 1.05,
      reactionTitle: 'Plasma Ignition',
      advantage: 'neutral',
      tintColor: '#c084fc',
      summary: 'High-energy plasma clash — Electricity needs 1.05× power against Fire.',
    },
    WATER: {
      source: 'LIGHTNING',
      target: 'WATER',
      overcomeRatio: 0.88,
      reactionTitle: 'Conductive Surge',
      advantage: 'source',
      tintColor: '#a855f7',
      summary: 'Electricity surges effortlessly through Water — needs only 0.88× power.',
    },
    EARTH: {
      source: 'LIGHTNING',
      target: 'EARTH',
      overcomeRatio: 1.42,
      reactionTitle: 'Grounded Discharge',
      advantage: 'target',
      tintColor: '#7e22ce',
      summary: 'Earth grounds Electricity — Electricity needs 1.42× power to break stone.',
    },
    AIR: {
      source: 'LIGHTNING',
      target: 'AIR',
      overcomeRatio: 0.92,
      reactionTitle: 'Ionized Gale',
      advantage: 'source',
      tintColor: '#d8b4fe',
      summary: 'Electricity tears straight through open Air — needs only 0.92× power.',
    },
    LIGHTNING: {
      source: 'LIGHTNING',
      target: 'LIGHTNING',
      overcomeRatio: 1.15,
      reactionTitle: 'Overcharge Arc',
      advantage: 'neutral',
      tintColor: '#a855f7',
      summary: 'Mirror voltage clash — needs 1.15× power to overpower.',
    },
  },
};

/**
 * Form-vs-Form Geometry Matchup Matrix (Symmetric 4-Form Cycle + Neutral Base Bolt):
 * - Dash (Crescent) > Whirl (Wave) > Condense (Spear) > Compress (Sphere) > Dash (Crescent).
 * - Base (Default Bolt) has no specialized form leverage (0.90x vs. shaped forms, 1.00x mirror).
 */
export const FORM_INTERACTIONS: Record<SpellFormKey, Record<SpellFormKey, FormInteraction>> = {
  base: {
    base: { source: 'base', target: 'base', multiplier: 1.0, note: 'Raw elemental bolts collide' },
    dash: { source: 'base', target: 'dash', multiplier: 0.9, note: 'Dash blade outpaces raw Bolt' },
    whirl: { source: 'base', target: 'whirl', multiplier: 0.9, note: 'Whirl wave swallows raw Bolt' },
    condense: { source: 'base', target: 'condense', multiplier: 0.9, note: 'Spear out-focuses raw Bolt' },
    compress: { source: 'base', target: 'compress', multiplier: 0.9, note: 'Dense Sphere crushes raw Bolt' },
  },
  dash: {
    base: { source: 'dash', target: 'base', multiplier: 1.1, note: 'Dash cleaves raw Bolt' },
    dash: { source: 'dash', target: 'dash', multiplier: 1.0, note: 'Twin crescent blades clash' },
    whirl: { source: 'dash', target: 'whirl', multiplier: 1.2, note: 'Razor Dash slices through Wave' },
    condense: { source: 'dash', target: 'condense', multiplier: 1.0, note: 'Velocity meets focused pierce' },
    compress: { source: 'dash', target: 'compress', multiplier: 0.84, note: 'Heavy Sphere halts Dash' },
  },
  whirl: {
    base: { source: 'whirl', target: 'base', multiplier: 1.1, note: 'Wave engulfs raw Bolt' },
    dash: { source: 'whirl', target: 'dash', multiplier: 0.84, note: 'Fast Dash slices through Wave' },
    whirl: { source: 'whirl', target: 'whirl', multiplier: 1.0, note: 'Opposing currents collide' },
    condense: { source: 'whirl', target: 'condense', multiplier: 1.2, note: 'Wide Wave deflects Spear' },
    compress: { source: 'whirl', target: 'compress', multiplier: 1.0, note: 'Current wraps heavy Sphere' },
  },
  condense: {
    base: { source: 'condense', target: 'base', multiplier: 1.1, note: 'Spear pierces raw Bolt' },
    dash: { source: 'condense', target: 'dash', multiplier: 1.0, note: 'Focused lance meets Dash' },
    whirl: { source: 'condense', target: 'whirl', multiplier: 0.84, note: 'Wave washes Spear aside' },
    condense: { source: 'condense', target: 'condense', multiplier: 1.0, note: 'Spear-on-Spear lock' },
    compress: { source: 'condense', target: 'compress', multiplier: 1.2, note: 'Spear punctures dense Sphere' },
  },
  compress: {
    base: { source: 'compress', target: 'base', multiplier: 1.1, note: 'Dense Sphere overwhelms Bolt' },
    dash: { source: 'compress', target: 'dash', multiplier: 1.2, note: 'Heavy Sphere crushes Dash' },
    whirl: { source: 'compress', target: 'whirl', multiplier: 1.0, note: 'Dense mass resists Wave' },
    condense: { source: 'compress', target: 'condense', multiplier: 0.84, note: 'Spear cracks dense Sphere' },
    compress: { source: 'compress', target: 'compress', multiplier: 1.0, note: 'Heavy Sphere collision' },
  },
};

/**
 * Computes a transparent, balanced Clash Power score from a resolved AssemblyResult
 * so Base Bolt, Dash, Whirl, Condense, Compress, and Stationary Walls all compete meaningfully.
 */
export function computeBaseClashPower(
  glyph: ResolvedGlyph,
  assembly: AssemblyResult,
): number {
  const { blueprintSummary } = assembly;
  const primary = blueprintSummary.stage1;
  const stage1Form: SpellFormKey = primary.shape.formKey;
  const stabilityBonus = Math.round(glyph.stability.totalPercent * 0.14);

  if (blueprintSummary.isWall || glyph.movementMode === 'STATIONARY') {
    return Math.max(18, blueprintSummary.wallStrength + stabilityBonus);
  }

  // Whirl trades initial hit damage (0.45x) for sustained current mass; credit its wave & status energy fairly
  const stage2Form: SpellFormKey | null = blueprintSummary.stage2?.shape.formKey ?? null;
  const waveMassBonus = (stage1Form === 'whirl' ? 10 : 0) + (stage2Form === 'whirl' ? 6 : 0);
  const statusEnergy = Math.round(blueprintSummary.totalStatusTickDamage * 0.28);
  const earthMassBonus = glyph.element === 'EARTH' ? 4 : 0;

  return Math.max(
    18,
    blueprintSummary.totalExpectedHitDamage + statusEnergy + waveMassBonus + earthMassBonus + stabilityBonus,
  );
}

export function buildClashContender(
  casterId: 0 | 1,
  casterName: string,
  glyph: ResolvedGlyph,
  assembly: AssemblyResult,
): ClashContender {
  const { blueprintSummary } = assembly;
  const primary = blueprintSummary.stage1;
  const stage1Form: SpellFormKey = primary.shape.formKey;
  const stage2Form: FormKey | null =
    blueprintSummary.stage2 && blueprintSummary.stage2.shape.formKey !== 'base'
      ? blueprintSummary.stage2.shape.formKey
      : null;

  return {
    casterId,
    casterName,
    spellName: blueprintSummary.spellName,
    element: glyph.element!,
    mode: glyph.movementMode,
    stage1Form,
    stage2Form,
    baseClashPower: computeBaseClashPower(glyph, assembly),
    hitDamage: blueprintSummary.totalExpectedHitDamage,
    wallStrength: blueprintSummary.wallStrength,
    stabilityPercent: glyph.stability.totalPercent,
    statusPayloads: primary.statusPayloads,
    penetration: primary.shape.penetrationCount,
    durationSec: primary.lifetimeTicks / 10,
    stage1Blueprint: primary,
    stage2Blueprint: blueprintSummary.stage2,
  };
}

/**
 * Pure Clash Resolution Engine:
 * Determines the outcome between an incoming phenomenon and a counter phenomenon using:
 * 1. Base Clash Power
 * 2. Form-vs-Form Geometry Multiplier
 * 3. Stationary Wall Fortification (x1.35, strictly nullify-only)
 * 4. Element-vs-Element Power-Threshold Matrix
 *
 * Rules honored:
 * - Stationary Walls have x1.35 fortification advantage, but ONLY nullify — they never boost or shoot back.
 * - Projectile vs. Projectile winner gains Power Surge (+35% direct damage & amplified status effects).
 * - Projectile breaking through a Stationary Wall gets NO boost (continues at 1.0x base strength).
 */
export function resolvePhenomenonClash(
  incoming: ClashContender,
  counter: ClashContender,
  options?: { standingWallSingleBlock?: boolean },
): ClashResolution {
  const standingSingleBlock = options?.standingWallSingleBlock ?? false;
  const elIncVsCtr = ELEMENT_INTERACTIONS[incoming.element][counter.element];
  const elCtrVsInc = ELEMENT_INTERACTIONS[counter.element][incoming.element];
  const formInc = FORM_INTERACTIONS[incoming.stage1Form][counter.stage1Form];
  const formCtr = FORM_INTERACTIONS[counter.stage1Form][incoming.stage1Form];

  const incomingIsWall = incoming.mode === 'STATIONARY';
  const counterIsWall = counter.mode === 'STATIONARY';

  const incFortMult = incomingIsWall ? STATIONARY_FORTIFICATION_MULT : 1.0;
  const ctrFortMult = counterIsWall ? STATIONARY_FORTIFICATION_MULT : 1.0;

  const incomingEffectivePower = Math.round(
    incoming.baseClashPower * formInc.multiplier * incFortMult,
  );
  const counterEffectivePower = Math.round(
    counter.baseClashPower * formCtr.multiplier * ctrFortMult,
  );

  const incomingOvercomeThreshold = Math.round(counterEffectivePower * elIncVsCtr.overcomeRatio);
  const counterOvercomeThreshold = Math.round(incomingEffectivePower * elCtrVsInc.overcomeRatio);

  const incomingCanOvercome = incomingEffectivePower >= incomingOvercomeThreshold;
  const counterCanOvercome = counterEffectivePower >= counterOvercomeThreshold;

  // Dual Stationary Wall clash -> run Element + Form pressure to prevent endless wall stalemates!
  // Dominant wall collapses the weaker wall with shockwave recoil; evenly matched walls overload and shatter BOTH!
  if (incomingIsWall && counterIsWall) {
    let wallWinner: 'incoming' | 'counter' | 'none' = 'none';
    if (incomingCanOvercome && !counterCanOvercome) {
      wallWinner = 'incoming';
    } else if (counterCanOvercome && !incomingCanOvercome) {
      wallWinner = 'counter';
    } else if (incomingCanOvercome && counterCanOvercome) {
      const incMargin = incomingEffectivePower / Math.max(1, incomingOvercomeThreshold);
      const ctrMargin = counterEffectivePower / Math.max(1, counterOvercomeThreshold);
      if (Math.abs(incMargin - ctrMargin) >= 0.05) {
        wallWinner = incMargin > ctrMargin ? 'incoming' : 'counter';
      }
    }

    if (wallWinner === 'incoming') {
      const recoil = Math.max(
        6,
        Math.min(14, Math.round((incomingEffectivePower - counterEffectivePower * 0.65) * 0.28)),
      );
      return {
        outcome: 'DUAL_WALL_OVERLOAD',
        winnerSide: 'incoming',
        elementInteraction: elIncVsCtr,
        incomingFormInteraction: formInc,
        counterFormInteraction: formCtr,
        incomingEffectivePower,
        counterEffectivePower,
        incomingOvercomeThreshold,
        counterOvercomeThreshold,
        powerSurgeApplied: false,
        damageMultiplier: 0,
        effectMultiplier: 0,
        survivingIncomingWallHp: 0,
        survivingCounterWallHp: 0,
        wallRecoilDamage: recoil,
        wallRecoilTarget: 'counter',
        headline: 'WALL CRUSHED · RECOIL!',
        detailLine: `${incoming.spellName} overwhelms ${counter.spellName} — both walls shatter and ${counter.casterName} takes ${recoil} shock DMG!`,
      };
    }

    if (wallWinner === 'counter') {
      const recoil = Math.max(
        6,
        Math.min(14, Math.round((counterEffectivePower - incomingEffectivePower * 0.65) * 0.28)),
      );
      return {
        outcome: 'DUAL_WALL_OVERLOAD',
        winnerSide: 'counter',
        elementInteraction: elCtrVsInc,
        incomingFormInteraction: formInc,
        counterFormInteraction: formCtr,
        incomingEffectivePower,
        counterEffectivePower,
        incomingOvercomeThreshold,
        counterOvercomeThreshold,
        powerSurgeApplied: false,
        damageMultiplier: 0,
        effectMultiplier: 0,
        survivingIncomingWallHp: 0,
        survivingCounterWallHp: 0,
        wallRecoilDamage: recoil,
        wallRecoilTarget: 'incoming',
        headline: 'COUNTER WALL CRUSH · RECOIL!',
        detailLine: `${counter.spellName} collapses ${incoming.spellName} — both walls shatter and ${incoming.casterName} takes ${recoil} shock DMG!`,
      };
    }

    // Equal walls -> Resonant Wall Overload shatters BOTH walls with 6 HP backlash to both casters (zero turtling!)
    return {
      outcome: 'DUAL_WALL_OVERLOAD',
      winnerSide: 'none',
      elementInteraction: elCtrVsInc,
      incomingFormInteraction: formInc,
      counterFormInteraction: formCtr,
      incomingEffectivePower,
      counterEffectivePower,
      incomingOvercomeThreshold,
      counterOvercomeThreshold,
      powerSurgeApplied: false,
      damageMultiplier: 0,
      effectMultiplier: 0,
      survivingIncomingWallHp: 0,
      survivingCounterWallHp: 0,
      wallRecoilDamage: 6,
      wallRecoilTarget: 'both',
      headline: 'WALL OVERLOAD · BOTH SHATTER!',
      detailLine:
        'Opposing Stationary barriers destabilize each other — both shatter and deal 6 shock DMG to both mages!',
    };
  }

  // Determine which side wins the power-threshold comparison
  let winnerSide: 'incoming' | 'counter' | 'none' = 'none';
  if (incomingCanOvercome && !counterCanOvercome) {
    winnerSide = 'incoming';
  } else if (counterCanOvercome && !incomingCanOvercome) {
    winnerSide = 'counter';
  } else if (incomingCanOvercome && counterCanOvercome) {
    // Both cleared low opposite ratios (e.g. Water vs Fire) -> compare margin over threshold
    const incMargin = incomingEffectivePower / Math.max(1, incomingOvercomeThreshold);
    const ctrMargin = counterEffectivePower / Math.max(1, counterOvercomeThreshold);
    if (Math.abs(incMargin - ctrMargin) < 0.04) {
      winnerSide = 'none';
    } else {
      winnerSide = incMargin > ctrMargin ? 'incoming' : 'counter';
    }
  }

  const dominantInteraction = winnerSide === 'incoming' ? elIncVsCtr : elCtrVsInc;

  // Case 1: Mutual Nullify (neither cleared overcome threshold)
  if (winnerSide === 'none') {
    // If one side was a Stationary Wall and the projectile failed to breach it, the Wall successfully nullified it!
    if (counterIsWall && !incomingIsWall) {
      return {
        outcome: 'COUNTER_WALL_NULLIFY',
        winnerSide: 'counter',
        elementInteraction: elCtrVsInc,
        incomingFormInteraction: formInc,
        counterFormInteraction: formCtr,
        incomingEffectivePower,
        counterEffectivePower,
        incomingOvercomeThreshold,
        counterOvercomeThreshold,
        powerSurgeApplied: false,
        damageMultiplier: 0,
        effectMultiplier: 0,
        survivingIncomingWallHp: 0,
        survivingCounterWallHp: 0,
        headline: standingSingleBlock ? 'GUARD NULLIFIED & SHATTERED!' : 'WALL NULLIFIED & SHATTERED!',
        detailLine: `${counter.spellName} stops ${incoming.spellName} cold (0 DMG) and shatters after 1 hit.`,
      };
    }

    if (incomingIsWall && !counterIsWall) {
      return {
        outcome: 'INCOMING_WALL_NULLIFY',
        winnerSide: 'incoming',
        elementInteraction: elIncVsCtr,
        incomingFormInteraction: formInc,
        counterFormInteraction: formCtr,
        incomingEffectivePower,
        counterEffectivePower,
        incomingOvercomeThreshold,
        counterOvercomeThreshold,
        powerSurgeApplied: false,
        damageMultiplier: 0,
        effectMultiplier: 0,
        survivingIncomingWallHp: 0,
        survivingCounterWallHp: 0,
        headline: 'WALL NULLIFIED & SHATTERED!',
        detailLine: `${incoming.spellName} blocks ${counter.spellName} (0 DMG) and shatters after 1 hit.`,
      };
    }

    return {
      outcome: 'MUTUAL_NULLIFY',
      winnerSide: 'none',
      elementInteraction: elCtrVsInc,
      incomingFormInteraction: formInc,
      counterFormInteraction: formCtr,
      incomingEffectivePower,
      counterEffectivePower,
      incomingOvercomeThreshold,
      counterOvercomeThreshold,
      powerSurgeApplied: false,
      damageMultiplier: 0,
      effectMultiplier: 0,
      survivingIncomingWallHp: 0,
      survivingCounterWallHp: 0,
      headline: 'CLASH NULLIFIED!',
      detailLine: `${elCtrVsInc.reactionTitle} — both phenomena cancel out (0 DMG).`,
    };
  }

  // Case 2: Incoming won the collision
  if (winnerSide === 'incoming') {
    if (incomingIsWall) {
      // Stationary Wall won -> NULLIFY ONLY (no boost, no shot back; shatters after 1 hit)
      return {
        outcome: 'INCOMING_WALL_NULLIFY',
        winnerSide: 'incoming',
        elementInteraction: dominantInteraction,
        incomingFormInteraction: formInc,
        counterFormInteraction: formCtr,
        incomingEffectivePower,
        counterEffectivePower,
        incomingOvercomeThreshold,
        counterOvercomeThreshold,
        powerSurgeApplied: false,
        damageMultiplier: 0,
        effectMultiplier: 0,
        survivingIncomingWallHp: 0,
        survivingCounterWallHp: 0,
        headline: 'WALL NULLIFIED & SHATTERED!',
        detailLine: `${incoming.spellName} blocks ${counter.spellName} (0 DMG) and shatters after 1 hit.`,
      };
    }

    if (counterIsWall) {
      // Projectile broke through Counter's Stationary Wall -> NO BOOST (1.0x base strength)
      return {
        outcome: 'INCOMING_BREACH',
        winnerSide: 'incoming',
        elementInteraction: dominantInteraction,
        incomingFormInteraction: formInc,
        counterFormInteraction: formCtr,
        incomingEffectivePower,
        counterEffectivePower,
        incomingOvercomeThreshold,
        counterOvercomeThreshold,
        powerSurgeApplied: false,
        damageMultiplier: 1.0,
        effectMultiplier: 1.0,
        survivingIncomingWallHp: 0,
        survivingCounterWallHp: 0,
        headline: 'WALL BREACHED!',
        detailLine: `${incoming.spellName} shatters the wall and strikes through (base power, no surge).`,
      };
    }

    // Projectile overpowered Projectile -> POWER SURGE (+35%)!
    return {
      outcome: 'INCOMING_OVERPOWER',
      winnerSide: 'incoming',
      elementInteraction: dominantInteraction,
      incomingFormInteraction: formInc,
      counterFormInteraction: formCtr,
      incomingEffectivePower,
      counterEffectivePower,
      incomingOvercomeThreshold,
      counterOvercomeThreshold,
      powerSurgeApplied: true,
      damageMultiplier: POWER_SURGE_DAMAGE_MULT,
      effectMultiplier: POWER_SURGE_EFFECT_MULT,
      survivingIncomingWallHp: 0,
      survivingCounterWallHp: 0,
      headline: 'POWER SURGE +35%!',
      detailLine: `${incoming.spellName} overpowers the counter (${dominantInteraction.reactionTitle})!`,
    };
  }

  // Case 3: Counter won the collision
  if (counterIsWall) {
    // Counter Stationary Wall won -> NULLIFY ONLY (no boost; shatters after 1 hit)
    return {
      outcome: 'COUNTER_WALL_NULLIFY',
      winnerSide: 'counter',
      elementInteraction: dominantInteraction,
      incomingFormInteraction: formInc,
      counterFormInteraction: formCtr,
      incomingEffectivePower,
      counterEffectivePower,
      incomingOvercomeThreshold,
      counterOvercomeThreshold,
      powerSurgeApplied: false,
      damageMultiplier: 0,
      effectMultiplier: 0,
      survivingIncomingWallHp: 0,
      survivingCounterWallHp: 0,
      headline: standingSingleBlock ? 'GUARD NULLIFIED & SHATTERED!' : 'WALL NULLIFIED & SHATTERED!',
      detailLine: `${counter.spellName} stops ${incoming.spellName} cold (0 DMG) and shatters after 1 hit.`,
    };
  }

  if (incomingIsWall) {
    // Counter Projectile smashed & breached Attacker's Stationary Wall mid-cast -> NO BOOST (1.0x base strength)!
    return {
      outcome: 'COUNTER_BREACH',
      winnerSide: 'counter',
      elementInteraction: dominantInteraction,
      incomingFormInteraction: formInc,
      counterFormInteraction: formCtr,
      incomingEffectivePower,
      counterEffectivePower,
      incomingOvercomeThreshold,
      counterOvercomeThreshold,
      powerSurgeApplied: false,
      damageMultiplier: 1.0,
      effectMultiplier: 1.0,
      survivingIncomingWallHp: 0,
      survivingCounterWallHp: 0,
      headline: 'WALL SHATTERED MID-CAST!',
      detailLine: `${counter.spellName} breaches ${incoming.spellName} and strikes ${incoming.casterName} (no surge).`,
    };
  }

  // Counter Projectile overpowered Incoming Projectile -> POWER SURGE (+35%)!
  return {
    outcome: 'COUNTER_OVERPOWER',
    winnerSide: 'counter',
    elementInteraction: dominantInteraction,
    incomingFormInteraction: formInc,
    counterFormInteraction: formCtr,
    incomingEffectivePower,
    counterEffectivePower,
    incomingOvercomeThreshold,
    counterOvercomeThreshold,
    powerSurgeApplied: true,
    damageMultiplier: POWER_SURGE_DAMAGE_MULT,
    effectMultiplier: POWER_SURGE_EFFECT_MULT,
    survivingIncomingWallHp: 0,
    survivingCounterWallHp: 0,
    headline: 'COUNTER SURGE +35%!',
    detailLine: `${counter.spellName} overpowers ${incoming.spellName} (${dominantInteraction.reactionTitle})!`,
  };
}

export interface WallStreakPolicyResult {
  nextWallStreak: number;
  nextGlobalWallCasts: number;
  wallFatigueApplied: boolean;
  wallOverloadTriggered: boolean;
  overloadDamage: number;
  overloadStunSec: number;
  adjustedContender: ClashContender;
}

/**
 * Shared Anti-Stall Wall Fatigue & Wall Overload Policy (used by BOTH Local and Online):
 * - Projectile resets both personal wallStreak and match-wide consecutive wall counter.
 * - 2nd consecutive personal wall applies Wall Fatigue (-25% to BOTH baseClashPower and wallStrength).
 * - 3rd consecutive personal wall (or 4th consecutive match-wide wall) triggers Wall Overload
 *   (shatters all standing walls, deals 10 piercing DMG + bracket-scaled Stun, resets counters).
 */
export function evaluateWallStreakPolicy(params: {
  movementMode: MovementMode;
  currentWallStreak: number;
  currentGlobalWallCasts: number;
  contender: ClashContender;
  castTimeSec: number;
}): WallStreakPolicyResult {
  const {
    movementMode,
    currentWallStreak,
    currentGlobalWallCasts,
    contender,
    castTimeSec,
  } = params;

  if (movementMode === 'PROJECTILE') {
    return {
      nextWallStreak: 0,
      nextGlobalWallCasts: 0,
      wallFatigueApplied: false,
      wallOverloadTriggered: false,
      overloadDamage: 0,
      overloadStunSec: 0,
      adjustedContender: contender,
    };
  }

  const nextStreak = currentWallStreak + 1;
  const nextGlobal = currentGlobalWallCasts + 1;
  const wallFatigueApplied = nextStreak >= 2;
  const adjustedContender: ClashContender = wallFatigueApplied
    ? {
        ...contender,
        baseClashPower: Math.max(14, Math.round(contender.baseClashPower * 0.75)),
        wallStrength: Math.max(10, Math.round(contender.wallStrength * 0.75)),
      }
    : contender;
  const wallOverloadTriggered = nextStreak >= 3 || nextGlobal >= 4;

  if (wallOverloadTriggered) {
    const overloadStunSec = Math.max(
      1,
      Math.round(2 * getTimeBracketStunMultiplier(castTimeSec) * 2) / 2,
    );
    return {
      nextWallStreak: 0,
      nextGlobalWallCasts: 0,
      wallFatigueApplied,
      wallOverloadTriggered: true,
      overloadDamage: 10,
      overloadStunSec,
      adjustedContender,
    };
  }

  return {
    nextWallStreak: nextStreak,
    nextGlobalWallCasts: nextGlobal,
    wallFatigueApplied,
    wallOverloadTriggered: false,
    overloadDamage: 0,
    overloadStunSec: 0,
    adjustedContender,
  };
}
