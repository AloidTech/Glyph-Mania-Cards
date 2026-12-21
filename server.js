// server.ts
import fsSync from "node:fs";
import http from "node:http";
import path2 from "node:path";
import express from "express";
import { WebSocketServer } from "ws";

// server/roomManager.ts
import crypto from "node:crypto";

// src/engine/clashEngine.ts
var STATIONARY_FORTIFICATION_MULT = 1.35;
var POWER_SURGE_DAMAGE_MULT = 1.35;
var POWER_SURGE_EFFECT_MULT = 1.35;
var ELEMENT_INTERACTIONS = {
  FIRE: {
    FIRE: {
      source: "FIRE",
      target: "FIRE",
      overcomeRatio: 1.15,
      reactionTitle: "Resonant Blaze",
      advantage: "neutral",
      tintColor: "#ea580c",
      summary: "Mirror flame clash \u2014 needs 1.15\xD7 power to overpower."
    },
    WATER: {
      source: "FIRE",
      target: "WATER",
      overcomeRatio: 1.05,
      reactionTitle: "Steam Flash",
      advantage: "neutral",
      tintColor: "#f59e0b",
      summary: "Direct elemental opposites \u2014 Fire vaporizes Water at 1.05\xD7 power."
    },
    EARTH: {
      source: "FIRE",
      target: "EARTH",
      overcomeRatio: 1.4,
      reactionTitle: "Flame vs. Crag",
      advantage: "target",
      tintColor: "#9a3412",
      summary: "Fire struggles against solid Earth \u2014 needs 1.40\xD7 power to break through."
    },
    AIR: {
      source: "FIRE",
      target: "AIR",
      overcomeRatio: 1.32,
      reactionTitle: "Wildfire Draft",
      advantage: "target",
      tintColor: "#d97706",
      summary: "Gale winds scatter loose flame \u2014 Fire needs 1.32\xD7 power to overwhelm Air."
    }
  },
  WATER: {
    FIRE: {
      source: "WATER",
      target: "FIRE",
      overcomeRatio: 0.95,
      reactionTitle: "Thermal Quench",
      advantage: "source",
      tintColor: "#0284c7",
      summary: "Direct elemental opposite \u2014 Water cleanly quenches Fire at 0.95\xD7 power."
    },
    WATER: {
      source: "WATER",
      target: "WATER",
      overcomeRatio: 1.15,
      reactionTitle: "Tidal Lock",
      advantage: "neutral",
      tintColor: "#1d4ed8",
      summary: "Mirror current clash \u2014 needs 1.15\xD7 power to overpower."
    },
    EARTH: {
      source: "WATER",
      target: "EARTH",
      overcomeRatio: 1.4,
      reactionTitle: "Tide vs. Stone",
      advantage: "target",
      tintColor: "#1e3a8a",
      summary: "Water has a hard time breaking heavy Earth \u2014 needs 1.40\xD7 power."
    },
    AIR: {
      source: "WATER",
      target: "AIR",
      overcomeRatio: 1.35,
      reactionTitle: "Mist Scatter",
      advantage: "target",
      tintColor: "#0369a1",
      summary: "High winds disperse water spray \u2014 Water needs 1.35\xD7 power against Air."
    }
  },
  EARTH: {
    FIRE: {
      source: "EARTH",
      target: "FIRE",
      overcomeRatio: 1.15,
      reactionTitle: "Smothering Crag",
      advantage: "source",
      tintColor: "#7a4b1e",
      summary: "Dense stone smothers flame \u2014 Earth overcomes Fire at 1.15\xD7 power."
    },
    WATER: {
      source: "EARTH",
      target: "WATER",
      overcomeRatio: 1.15,
      reactionTitle: "Earthen Breakwater",
      advantage: "source",
      tintColor: "#78350f",
      summary: "Heavy rock dams up water \u2014 Earth overcomes Water at 1.15\xD7 power."
    },
    EARTH: {
      source: "EARTH",
      target: "EARTH",
      overcomeRatio: 1.15,
      reactionTitle: "Seismic Grind",
      advantage: "neutral",
      tintColor: "#713f12",
      summary: "Mirror stone collision \u2014 needs 1.15\xD7 power to shatter."
    },
    AIR: {
      source: "EARTH",
      target: "AIR",
      overcomeRatio: 0.82,
      reactionTitle: "Stone Shelter",
      advantage: "source",
      tintColor: "#854d0e",
      summary: "Earth stops Air effortlessly \u2014 needs only 0.82\xD7 power to crush Wind."
    }
  },
  AIR: {
    FIRE: {
      source: "AIR",
      target: "FIRE",
      overcomeRatio: 1.12,
      reactionTitle: "Gale Scatter",
      advantage: "source",
      tintColor: "#475569",
      summary: "Focused gusts shear flame apart \u2014 Air overcomes Fire at 1.12\xD7 power."
    },
    WATER: {
      source: "AIR",
      target: "WATER",
      overcomeRatio: 1.2,
      reactionTitle: "Squall Shear",
      advantage: "source",
      tintColor: "#334155",
      summary: "Cutting squalls disperse water \u2014 Air overcomes Water at 1.20\xD7 power."
    },
    EARTH: {
      source: "AIR",
      target: "EARTH",
      overcomeRatio: 1.38,
      reactionTitle: "Wind vs. Monolith",
      advantage: "target",
      tintColor: "#475569",
      summary: "Wind struggles to crack solid rock \u2014 Air needs 1.38\xD7 power vs. Earth."
    },
    AIR: {
      source: "AIR",
      target: "AIR",
      overcomeRatio: 1.15,
      reactionTitle: "Twin Cyclone",
      advantage: "neutral",
      tintColor: "#64748b",
      summary: "Mirror gale collision \u2014 needs 1.15\xD7 power to overpower."
    }
  }
};
var FORM_INTERACTIONS = {
  dash: {
    dash: { source: "dash", target: "dash", multiplier: 1, note: "Even Dash clash" },
    whirl: { source: "dash", target: "whirl", multiplier: 0.94, note: "Wave drags linear Dash" },
    condense: { source: "dash", target: "condense", multiplier: 0.92, note: "Spear out-focuses Dash" },
    compress: { source: "dash", target: "compress", multiplier: 0.92, note: "Sphere outweighs Dash" }
  },
  whirl: {
    dash: { source: "whirl", target: "dash", multiplier: 1.08, note: "Wave engulfs Dash" },
    whirl: { source: "whirl", target: "whirl", multiplier: 1, note: "Opposing currents" },
    condense: { source: "whirl", target: "condense", multiplier: 1.18, note: "Wave deflects Spear" },
    compress: { source: "whirl", target: "compress", multiplier: 0.85, note: "Sphere splits Wave" }
  },
  condense: {
    dash: { source: "condense", target: "dash", multiplier: 1.1, note: "Spear pierces Dash" },
    whirl: { source: "condense", target: "whirl", multiplier: 0.88, note: "Wave washes Spear aside" },
    condense: { source: "condense", target: "condense", multiplier: 1, note: "Spear-on-Spear lock" },
    compress: { source: "condense", target: "compress", multiplier: 1.22, note: "Spear punctures Sphere" }
  },
  compress: {
    dash: { source: "compress", target: "dash", multiplier: 1.12, note: "Sphere crushes Dash" },
    whirl: { source: "compress", target: "whirl", multiplier: 1.22, note: "Sphere punches through Wave" },
    condense: { source: "compress", target: "condense", multiplier: 0.85, note: "Spear cracks Sphere" },
    compress: { source: "compress", target: "compress", multiplier: 1, note: "Heavy Sphere collision" }
  }
};
function computeBaseClashPower(glyph, assembly) {
  const { blueprintSummary } = assembly;
  const primary = blueprintSummary.stage1;
  const stage1Form = primary.shape.formKey === "base" ? "dash" : primary.shape.formKey;
  const stabilityBonus = Math.round(glyph.stability.totalPercent * 0.14);
  if (blueprintSummary.isWall || glyph.movementMode === "STATIONARY") {
    return Math.max(18, blueprintSummary.wallStrength + stabilityBonus);
  }
  const waveMassBonus = stage1Form === "whirl" ? 10 : 0;
  const statusEnergy = Math.round(blueprintSummary.totalStatusTickDamage * 0.28);
  const earthMassBonus = glyph.element === "EARTH" ? 4 : 0;
  return Math.max(
    18,
    blueprintSummary.totalExpectedHitDamage + statusEnergy + waveMassBonus + earthMassBonus + stabilityBonus
  );
}
function buildClashContender(casterId, casterName, glyph, assembly) {
  const { blueprintSummary } = assembly;
  const primary = blueprintSummary.stage1;
  const stage1Form = primary.shape.formKey === "base" ? "dash" : primary.shape.formKey;
  const stage2Form = blueprintSummary.stage2 && blueprintSummary.stage2.shape.formKey !== "base" ? blueprintSummary.stage2.shape.formKey : null;
  return {
    casterId,
    casterName,
    spellName: blueprintSummary.spellName,
    element: glyph.element,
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
    stage2Blueprint: blueprintSummary.stage2
  };
}
function resolvePhenomenonClash(incoming, counter, options) {
  const standingSingleBlock = options?.standingWallSingleBlock ?? false;
  const elIncVsCtr = ELEMENT_INTERACTIONS[incoming.element][counter.element];
  const elCtrVsInc = ELEMENT_INTERACTIONS[counter.element][incoming.element];
  const formInc = FORM_INTERACTIONS[incoming.stage1Form][counter.stage1Form];
  const formCtr = FORM_INTERACTIONS[counter.stage1Form][incoming.stage1Form];
  const incomingIsWall = incoming.mode === "STATIONARY";
  const counterIsWall = counter.mode === "STATIONARY";
  const incFortMult = incomingIsWall ? STATIONARY_FORTIFICATION_MULT : 1;
  const ctrFortMult = counterIsWall ? STATIONARY_FORTIFICATION_MULT : 1;
  const incomingEffectivePower = Math.round(
    incoming.baseClashPower * formInc.multiplier * incFortMult
  );
  const counterEffectivePower = Math.round(
    counter.baseClashPower * formCtr.multiplier * ctrFortMult
  );
  const incomingOvercomeThreshold = Math.round(counterEffectivePower * elIncVsCtr.overcomeRatio);
  const counterOvercomeThreshold = Math.round(incomingEffectivePower * elCtrVsInc.overcomeRatio);
  const incomingCanOvercome = incomingEffectivePower >= incomingOvercomeThreshold;
  const counterCanOvercome = counterEffectivePower >= counterOvercomeThreshold;
  if (incomingIsWall && counterIsWall) {
    let wallWinner = "none";
    if (incomingCanOvercome && !counterCanOvercome) {
      wallWinner = "incoming";
    } else if (counterCanOvercome && !incomingCanOvercome) {
      wallWinner = "counter";
    } else if (incomingCanOvercome && counterCanOvercome) {
      const incMargin = incomingEffectivePower / Math.max(1, incomingOvercomeThreshold);
      const ctrMargin = counterEffectivePower / Math.max(1, counterOvercomeThreshold);
      if (Math.abs(incMargin - ctrMargin) >= 0.05) {
        wallWinner = incMargin > ctrMargin ? "incoming" : "counter";
      }
    }
    if (wallWinner === "incoming") {
      const recoil = Math.max(
        6,
        Math.min(14, Math.round((incomingEffectivePower - counterEffectivePower * 0.65) * 0.28))
      );
      return {
        outcome: "DUAL_WALL_OVERLOAD",
        winnerSide: "incoming",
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
        survivingIncomingWallHp: Math.max(8, Math.round(incoming.wallStrength * 0.75)),
        survivingCounterWallHp: 0,
        wallRecoilDamage: recoil,
        wallRecoilTarget: "counter",
        headline: "WALL CRUSHED \xB7 RECOIL!",
        detailLine: `${incoming.spellName} overwhelms ${counter.spellName} \u2014 weaker wall shatters for ${recoil} shock DMG!`
      };
    }
    if (wallWinner === "counter") {
      const recoil = Math.max(
        6,
        Math.min(14, Math.round((counterEffectivePower - incomingEffectivePower * 0.65) * 0.28))
      );
      return {
        outcome: "DUAL_WALL_OVERLOAD",
        winnerSide: "counter",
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
        survivingCounterWallHp: Math.max(8, Math.round(counter.wallStrength * 0.75)),
        wallRecoilDamage: recoil,
        wallRecoilTarget: "incoming",
        headline: "COUNTER WALL CRUSH \xB7 RECOIL!",
        detailLine: `${counter.spellName} collapses ${incoming.spellName} \u2014 ${incoming.casterName} takes ${recoil} shock DMG!`
      };
    }
    return {
      outcome: "DUAL_WALL_OVERLOAD",
      winnerSide: "none",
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
      wallRecoilTarget: "both",
      headline: "WALL OVERLOAD \xB7 BOTH SHATTER!",
      detailLine: "Opposing Stationary barriers destabilize each other \u2014 both shatter and deal 6 shock DMG to both mages!"
    };
  }
  let winnerSide = "none";
  if (incomingCanOvercome && !counterCanOvercome) {
    winnerSide = "incoming";
  } else if (counterCanOvercome && !incomingCanOvercome) {
    winnerSide = "counter";
  } else if (incomingCanOvercome && counterCanOvercome) {
    const incMargin = incomingEffectivePower / Math.max(1, incomingOvercomeThreshold);
    const ctrMargin = counterEffectivePower / Math.max(1, counterOvercomeThreshold);
    if (Math.abs(incMargin - ctrMargin) < 0.04) {
      winnerSide = "none";
    } else {
      winnerSide = incMargin > ctrMargin ? "incoming" : "counter";
    }
  }
  const dominantInteraction = winnerSide === "incoming" ? elIncVsCtr : elCtrVsInc;
  if (winnerSide === "none") {
    if (counterIsWall && !incomingIsWall) {
      const residual = standingSingleBlock ? 0 : Math.max(6, Math.round(counter.wallStrength * 0.45));
      return {
        outcome: "COUNTER_WALL_NULLIFY",
        winnerSide: "counter",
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
        survivingCounterWallHp: residual,
        headline: standingSingleBlock ? "GUARD NULLIFIED & SHATTERED!" : "WALL NULLIFIED!",
        detailLine: standingSingleBlock ? `${counter.spellName} blocks ${incoming.spellName} cleanly (0 DMG) and breaks after one block.` : `${counter.spellName} halts ${incoming.spellName} (${residual} Wall HP remains).`
      };
    }
    if (incomingIsWall && !counterIsWall) {
      const residual = Math.max(6, Math.round(incoming.wallStrength * 0.45));
      return {
        outcome: "INCOMING_WALL_NULLIFY",
        winnerSide: "incoming",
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
        survivingIncomingWallHp: residual,
        survivingCounterWallHp: 0,
        headline: "WALL HELD \xB7 NULLIFIED!",
        detailLine: `${incoming.spellName} absorbs ${counter.spellName} (${residual} Wall HP remains).`
      };
    }
    return {
      outcome: "MUTUAL_NULLIFY",
      winnerSide: "none",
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
      headline: "CLASH NULLIFIED!",
      detailLine: `${elCtrVsInc.reactionTitle} \u2014 both phenomena cancel out (0 DMG).`
    };
  }
  if (winnerSide === "incoming") {
    if (incomingIsWall) {
      const ratio = Math.min(0.85, Math.max(0.35, 1 - counterEffectivePower / Math.max(1, incomingEffectivePower * 1.45)));
      const residual = Math.max(8, Math.round(incoming.wallStrength * ratio));
      return {
        outcome: "INCOMING_WALL_NULLIFY",
        winnerSide: "incoming",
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
        survivingIncomingWallHp: residual,
        survivingCounterWallHp: 0,
        headline: "WALL NULLIFIED COUNTER!",
        detailLine: `${incoming.spellName} holds firm \u2014 0 DMG (${residual} Wall HP left).`
      };
    }
    if (counterIsWall) {
      return {
        outcome: "INCOMING_BREACH",
        winnerSide: "incoming",
        elementInteraction: dominantInteraction,
        incomingFormInteraction: formInc,
        counterFormInteraction: formCtr,
        incomingEffectivePower,
        counterEffectivePower,
        incomingOvercomeThreshold,
        counterOvercomeThreshold,
        powerSurgeApplied: false,
        damageMultiplier: 1,
        effectMultiplier: 1,
        survivingIncomingWallHp: 0,
        survivingCounterWallHp: 0,
        headline: "WALL BREACHED!",
        detailLine: `${incoming.spellName} shatters the wall and strikes through (base power, no surge).`
      };
    }
    return {
      outcome: "INCOMING_OVERPOWER",
      winnerSide: "incoming",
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
      headline: "POWER SURGE +35%!",
      detailLine: `${incoming.spellName} overpowers the counter (${dominantInteraction.reactionTitle})!`
    };
  }
  if (counterIsWall) {
    const ratio = Math.min(0.85, Math.max(0.35, 1 - incomingEffectivePower / Math.max(1, counterEffectivePower * 1.45)));
    const residual = standingSingleBlock ? 0 : Math.max(8, Math.round(counter.wallStrength * ratio));
    return {
      outcome: "COUNTER_WALL_NULLIFY",
      winnerSide: "counter",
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
      survivingCounterWallHp: residual,
      headline: standingSingleBlock ? "GUARD NULLIFIED & SHATTERED!" : "WALL NULLIFIED ATTACK!",
      detailLine: standingSingleBlock ? `${counter.spellName} stops ${incoming.spellName} cold (0 DMG) and breaks after blocking one spell.` : `${counter.spellName} stops ${incoming.spellName} cold (${residual} Wall HP remains).`
    };
  }
  if (incomingIsWall) {
    return {
      outcome: "COUNTER_BREACH",
      winnerSide: "counter",
      elementInteraction: dominantInteraction,
      incomingFormInteraction: formInc,
      counterFormInteraction: formCtr,
      incomingEffectivePower,
      counterEffectivePower,
      incomingOvercomeThreshold,
      counterOvercomeThreshold,
      powerSurgeApplied: false,
      damageMultiplier: 1,
      effectMultiplier: 1,
      survivingIncomingWallHp: 0,
      survivingCounterWallHp: 0,
      headline: "WALL SHATTERED MID-CAST!",
      detailLine: `${counter.spellName} breaches ${incoming.spellName} and strikes ${incoming.casterName} (no surge).`
    };
  }
  return {
    outcome: "COUNTER_OVERPOWER",
    winnerSide: "counter",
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
    headline: "COUNTER SURGE +35%!",
    detailLine: `${counter.spellName} overpowers ${incoming.spellName} (${dominantInteraction.reactionTitle})!`
  };
}

// src/engine/sigilRegistry.ts
var CARDINAL_SLOTS = ["N", "E", "S", "W"];
var DIAGONAL_SLOTS = ["NW", "NE", "SW", "SE"];
var TOP_FORM_PAIR = ["NW", "NE"];
var BOTTOM_FORM_PAIR = ["SW", "SE"];
var SLOT_DIRECTION_RAD = {
  C: 0,
  E: 0,
  SE: Math.PI / 4,
  S: Math.PI / 2,
  SW: 3 * Math.PI / 4,
  W: Math.PI,
  NW: -3 * Math.PI / 4,
  N: -Math.PI / 2,
  NE: -Math.PI / 4
};
var SLOT_ROLE = {
  C: "effector",
  N: "position",
  E: "position",
  S: "position",
  W: "position",
  NW: "form",
  NE: "form",
  SW: "form",
  SE: "form"
};
var SLOT_DISPLAY_NAME = {
  C: "Center (Element)",
  N: "Top Anchor (N)",
  E: "Right Anchor (E)",
  S: "Bottom Anchor (S)",
  W: "Left Anchor (W)",
  NW: "Top-Left Form (NW)",
  NE: "Top-Right Form (NE)",
  SW: "Bottom-Left Form (SW)",
  SE: "Bottom-Right Form (SE)"
};
var SIGIL_TABLE = {
  "eff-fire": {
    systemKey: "SIGIL_EFF_FIRE_PYRE",
    mlLabel: "eff-fire",
    displayLabel: "Fire",
    role: "effector",
    elementId: "FIRE",
    baseHitDamage: 22,
    damageCategory: "THERMAL",
    description: "Ignites targets with high thermal impact and lingering burn."
  },
  "eff-water": {
    systemKey: "SIGIL_EFF_WATER_SURGE",
    mlLabel: "eff-water",
    displayLabel: "Water",
    role: "effector",
    elementId: "WATER",
    baseHitDamage: 18,
    damageCategory: "KINETIC",
    description: "Pressurized tide that slows enemy recovery."
  },
  "eff-earth": {
    systemKey: "SIGIL_EFF_EARTH_CRAG",
    mlLabel: "eff-earth",
    displayLabel: "Earth",
    role: "effector",
    elementId: "EARTH",
    baseHitDamage: 25,
    damageCategory: "KINETIC",
    description: "Heavy stone mass with blunt impact and stun shock."
  },
  "eff-air": {
    systemKey: "SIGIL_EFF_AIR_GALE",
    mlLabel: "eff-air",
    displayLabel: "Air",
    role: "effector",
    elementId: "AIR",
    baseHitDamage: 16,
    damageCategory: "KINETIC",
    description: "Cutting gale force that amplifies speed and follow-up hits."
  },
  "aug-position": {
    systemKey: "SIGIL_POS_STATIONARY",
    mlLabel: "aug-position",
    displayLabel: "Stationary",
    role: "position",
    rotateToSlotDirection: true,
    description: "Cardinal stability anchor (each adds +7.5% stability, up to +30%)."
  },
  "aug-form-dash": {
    systemKey: "SIGIL_FORM_DASH",
    mlLabel: "aug-form-dash",
    displayLabel: "Dash",
    role: "form",
    formKey: "dash",
    rotateToSlotDirection: false,
    description: "Default neutral form with \xD71.00 baseline multipliers. Used automatically when no Form pair is drawn."
  },
  "aug-form-whirl": {
    systemKey: "SIGIL_FORM_WHIRL",
    mlLabel: "aug-form-whirl",
    displayLabel: "Whirl",
    role: "form",
    formKey: "whirl",
    rotateToSlotDirection: false,
    description: "Sustained wave/current attack: small initial hit (\xD70.45), lasts 2\xD7 longer, deals continuous wave damage, and preserves elemental effects at \xD71.0."
  },
  "aug-form-condense": {
    systemKey: "SIGIL_FORM_CONDENSE",
    mlLabel: "aug-form-condense",
    displayLabel: "Condense",
    role: "form",
    formKey: "condense",
    rotateToSlotDirection: true,
    description: "Piercing arrow/spear form: highest initial damage (\xD71.65) and inflicts Bleeding for steady low continuous damage."
  },
  "aug-form-compress": {
    systemKey: "SIGIL_FORM_COMPRESS",
    mlLabel: "aug-form-compress",
    displayLabel: "Compress",
    role: "form",
    formKey: "compress",
    rotateToSlotDirection: true,
    description: "Pressurized sphere form: decent initial damage (\xD71.25) with huge status effect damage (\xD71.85) and much faster tick rate."
  }
};
var SIGIL_BY_KEY = Object.fromEntries(
  Object.values(SIGIL_TABLE).map((def) => [def.systemKey, def])
);
var ELEMENT_VISUALS = {
  FIRE: {
    elementId: "FIRE",
    name: "Fire",
    primaryColor: "#d62828",
    secondaryColor: "#f77f00",
    palette: ["#d62828", "#f77f00", "#fcbf49"],
    particleVfxKey: "vfx_fire_pyre"
  },
  WATER: {
    elementId: "WATER",
    name: "Water",
    primaryColor: "#1d4ed8",
    secondaryColor: "#3b82f6",
    palette: ["#1d4ed8", "#3b82f6", "#93c5fd"],
    particleVfxKey: "vfx_water_surge"
  },
  EARTH: {
    elementId: "EARTH",
    name: "Earth",
    primaryColor: "#7a4b1e",
    secondaryColor: "#a16207",
    palette: ["#7a4b1e", "#a16207", "#57534e"],
    particleVfxKey: "vfx_earth_crag"
  },
  AIR: {
    elementId: "AIR",
    name: "Air",
    primaryColor: "#334155",
    secondaryColor: "#64748b",
    palette: ["#334155", "#64748b", "#cbd5e1"],
    particleVfxKey: "vfx_air_gale"
  }
};
var ELEMENT_EFFECTS = {
  FIRE: [
    {
      effectType: "BURNING",
      label: "Burning",
      baseTickDamage: 4,
      intervalTicks: 5,
      // 0.5s
      durationTicks: 30
      // 3.0s
    }
  ],
  WATER: [
    {
      effectType: "SLOWED",
      label: "Soaked / Slowed",
      baseTickDamage: 2,
      intervalTicks: 6,
      durationTicks: 30,
      baseMagnitude: 0.35
    }
  ],
  EARTH: [
    {
      effectType: "STUNNED",
      label: "Quake Stun",
      baseTickDamage: 3,
      intervalTicks: 8,
      durationTicks: 24,
      baseMagnitude: 0.5
    }
  ],
  AIR: [
    {
      effectType: "GALE_MARK",
      label: "Gale Shear",
      baseTickDamage: 3,
      intervalTicks: 4,
      durationTicks: 24,
      baseMagnitude: 0.25
    }
  ]
};
var SURGE_BASE_STUN_SEC = 3.5;
function getTimeBracketStunMultiplier(castTimeSec) {
  if (castTimeSec <= 15) return 0.5;
  if (castTimeSec <= 20) return 0.75;
  if (castTimeSec <= 30) return 1;
  if (castTimeSec <= 45) return 1.5;
  if (castTimeSec <= 60) return 2;
  return Math.max(0.5, Math.round(castTimeSec / 30 * 4) / 4);
}
function computeElementStunPenaltySec(element, durationTicks, options) {
  const boosted = options?.boosted ?? false;
  const bracketMult = options?.castTimeSec !== void 0 ? getTimeBracketStunMultiplier(options.castTimeSec) : 1;
  const scale = (options?.scale ?? 1) * bracketMult;
  let baseSec = 0;
  if (element === "EARTH") {
    baseSec = durationTicks / 6 * scale;
  } else if (element === "AIR") {
    baseSec = durationTicks / 12 * scale;
  }
  let total = baseSec;
  if (boosted) {
    total = baseSec > 0 ? baseSec * 1.35 + SURGE_BASE_STUN_SEC * scale : SURGE_BASE_STUN_SEC * scale;
  }
  if (total <= 0) return 0;
  return Math.max(0.5, Math.round(total * 2) / 2);
}
var FORM_SPECS = {
  dash: {
    formKey: "dash",
    systemKey: "SIGIL_FORM_DASH",
    displayLabel: "Dash",
    rotateToSlotDirection: false,
    shapeType: "LANCE_RAY",
    radius: 18,
    penetrationCount: 1,
    hitDamageMultiplier: 1,
    tickDamageMultiplier: 1,
    durationMultiplier: 1,
    intervalMultiplier: 1,
    speedMultiplier: 1,
    recoilImpulse: 10,
    stage1Summary: "Default neutral form (\xD71.00 all multipliers)",
    stage2Summary: "Neutral follow-through burst (\xD71.00)"
  },
  whirl: {
    formKey: "whirl",
    systemKey: "SIGIL_FORM_WHIRL",
    displayLabel: "Whirl",
    rotateToSlotDirection: false,
    shapeType: "RING_VORTEX",
    radius: 38,
    penetrationCount: Infinity,
    hitDamageMultiplier: 0.45,
    tickDamageMultiplier: 1,
    durationMultiplier: 2,
    intervalMultiplier: 1,
    speedMultiplier: 0.72,
    recoilImpulse: 6,
    stage1Summary: "Sustained wave surge (small hit, continuous damage & effects)",
    stage2Summary: "Lingering wave current hazard"
  },
  condense: {
    formKey: "condense",
    systemKey: "SIGIL_FORM_CONDENSE",
    displayLabel: "Condense",
    rotateToSlotDirection: true,
    shapeType: "LANCE_RAY",
    radius: 14,
    penetrationCount: 3,
    hitDamageMultiplier: 1.65,
    tickDamageMultiplier: 1,
    durationMultiplier: 1.1,
    intervalMultiplier: 1,
    speedMultiplier: 1.35,
    recoilImpulse: 14,
    stage1Summary: "Piercing arrow/spear (high initial DMG + Bleeding)",
    stage2Summary: "Impaling spear follow-up + Bleed"
  },
  compress: {
    formKey: "compress",
    systemKey: "SIGIL_FORM_COMPRESS",
    displayLabel: "Compress",
    rotateToSlotDirection: true,
    shapeType: "SPHERE",
    radius: 30,
    penetrationCount: 1,
    hitDamageMultiplier: 1.25,
    tickDamageMultiplier: 1.85,
    durationMultiplier: 1.25,
    intervalMultiplier: 0.55,
    speedMultiplier: 0.92,
    recoilImpulse: 22,
    stage1Summary: "Dense sphere (decent hit, \xD71.85 effect DMG & rapid rate)",
    stage2Summary: "Pressurized sphere burst (amplified effects)"
  }
};
var MIN_SOLID_CONFIDENCE = 0.7;
function ingestReading(raw) {
  const sigils = {};
  for (const [slotKey, entry] of Object.entries(raw.sigils)) {
    if (!entry) continue;
    const def = SIGIL_TABLE[entry.mlLabel];
    sigils[slotKey] = {
      slot: slotKey,
      systemKey: def ? def.systemKey : "__unknown__",
      mlLabel: entry.mlLabel,
      displayLabel: def ? def.displayLabel : "Unknown",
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
      tensorPreviewDataUrl: entry.tensorPreviewDataUrl
    };
  }
  return {
    source: raw.source,
    sigils,
    errors: raw.errors ?? [],
    stray: raw.stray ?? []
  };
}

// src/engine/glyphResolver.ts
function formatSlots(slots) {
  return slots.join(", ");
}
function getFormName(formKey) {
  return FORM_SPECS[formKey].displayLabel;
}
function resolveGlyph(reading, movementMode) {
  if (!reading) {
    const emptyStability = {
      elementPercent: 0,
      cardinalCount: 0,
      cardinalPercent: 0,
      validFormCount: 0,
      formPercent: 0,
      totalPercent: 0,
      failChancePercent: 100,
      stage: 0,
      stageLabel: "Unformed"
    };
    const noElIssue = {
      id: "err-no-element",
      code: "NO_ELEMENT",
      severity: "error",
      slots: ["C"],
      userMessage: "Draw an Element sigil in the center square to form the core of your spell.",
      devMessage: "[NO_ELEMENT] Slot C is empty. A valid effector sigil is required for solidity.",
      devMeta: { slot: "C", expectedRole: "effector", found: null }
    };
    return {
      element: null,
      elementSystemKey: null,
      movementMode,
      forms: { first: null, last: null },
      validCardinals: [],
      validForms: [],
      emissionPattern: "SINGLE_CORE",
      solid: false,
      stability: emptyStability,
      issues: [noElIssue],
      blockingErrors: [noElIssue],
      warnings: [],
      weakSlots: []
    };
  }
  const sigils = reading.sigils;
  const issues = [];
  const getDef = (slot) => {
    const s = sigils[slot];
    return s ? SIGIL_BY_KEY[s.systemKey] ?? null : null;
  };
  const isRoleValid = (slot) => {
    const def = getDef(slot);
    return Boolean(def && def.role === SLOT_ROLE[slot]);
  };
  const centerSigil = sigils.C;
  const centerDef = getDef("C");
  const element = isRoleValid("C") && centerDef?.elementId ? centerDef.elementId : null;
  const elementSystemKey = element && centerDef ? centerDef.systemKey : null;
  if (!element) {
    if (!centerSigil) {
      issues.push({
        id: "err-no-element",
        code: "NO_ELEMENT",
        severity: "error",
        slots: ["C"],
        userMessage: "Draw an Element sigil (Fire, Water, Earth, or Air) inside the center dashed box.",
        devMessage: '[NO_ELEMENT] Slot C has no segmented blob. Solidity gate requires role="effector" in C.',
        devMeta: { slot: "C", expectedRole: "effector", actual: null }
      });
    } else {
      issues.push({
        id: "err-wrong-role-C",
        code: "WRONG_ROLE",
        severity: "error",
        slots: ["C"],
        userMessage: `The center drew as "${centerSigil.displayLabel}". Redraw a Fire, Water, Earth, or Air element sigil in the center.`,
        devMessage: `[WRONG_ROLE] Slot C classified as mlLabel="${centerSigil.mlLabel}" (systemKey="${centerSigil.systemKey}", role="${centerSigil.role ?? "none"}", conf=${centerSigil.confidence.toFixed(2)}); expected role="effector".`,
        devMeta: {
          slot: "C",
          expectedRole: "effector",
          mlLabel: centerSigil.mlLabel,
          systemKey: centerSigil.systemKey,
          confidence: centerSigil.confidence,
          box: centerSigil.box
        }
      });
    }
  }
  for (const slot of [...CARDINAL_SLOTS, ...DIAGONAL_SLOTS]) {
    const sg = sigils[slot];
    if (!sg) continue;
    if (!isRoleValid(slot)) {
      const expected = SLOT_ROLE[slot];
      const expectedHint = expected === "position" ? "a Stationary anchor" : "a Form sigil (Dash, Whirl, Condense, or Compress)";
      issues.push({
        id: `err-wrong-role-${slot}`,
        code: "WRONG_ROLE",
        severity: "error",
        slots: [slot],
        userMessage: `${SLOT_DISPLAY_NAME[slot]} read as "${sg.displayLabel}". Replace it with ${expectedHint} or erase it.`,
        devMessage: `[WRONG_ROLE] Slot ${slot} expected role="${expected}", received mlLabel="${sg.mlLabel}" -> systemKey="${sg.systemKey}" (role="${sg.role ?? "unknown"}", conf=${sg.confidence.toFixed(2)}).`,
        devMeta: {
          slot,
          expectedRole: expected,
          mlLabel: sg.mlLabel,
          systemKey: sg.systemKey,
          confidence: sg.confidence,
          box: sg.box
        }
      });
    }
  }
  const validCardinals = CARDINAL_SLOTS.filter((slot) => isRoleValid(slot));
  const validFormEntries = [];
  for (const slot of DIAGONAL_SLOTS) {
    const sg = sigils[slot];
    const def = getDef(slot);
    if (sg && def && def.role === "form" && def.formKey) {
      validFormEntries.push({ slot, sigil: sg, formKey: def.formKey });
    }
  }
  const formBySlot = {};
  for (const entry of validFormEntries) {
    formBySlot[entry.slot] = entry.formKey;
  }
  const formCount = validFormEntries.length;
  const uniqueFormTypes = Array.from(new Set(validFormEntries.map((e) => e.formKey)));
  let firstForm = null;
  let lastForm = null;
  let formStructureValid = true;
  if (uniqueFormTypes.length > 2) {
    formStructureValid = false;
    const slots = validFormEntries.map((e) => e.slot);
    issues.push({
      id: "err-too-many-form-types",
      code: "TOO_MANY_FORM_TYPES",
      severity: "error",
      slots,
      userMessage: `You used ${uniqueFormTypes.length} different form types (${uniqueFormTypes.map(getFormName).join(", ")}). Use at most 2 types: one matching pair on top and one on bottom, or all 4 the same.`,
      devMessage: `[TOO_MANY_FORM_TYPES] uniqueFormTypes.length=${uniqueFormTypes.length} (>2 max). Slots=${formatSlots(slots)}, types=[${uniqueFormTypes.join(", ")}].`,
      devMeta: {
        slots,
        formCount,
        uniqueFormTypes,
        slotMap: formBySlot
      }
    });
  }
  if (formCount % 2 !== 0) {
    formStructureValid = false;
    const topPresent = TOP_FORM_PAIR.filter((s) => formBySlot[s]);
    const botPresent = BOTTOM_FORM_PAIR.filter((s) => formBySlot[s]);
    const affectedSlots = [];
    if (topPresent.length === 1) {
      affectedSlots.push(...TOP_FORM_PAIR);
    }
    if (botPresent.length === 1) {
      affectedSlots.push(...BOTTOM_FORM_PAIR);
    }
    if (affectedSlots.length === 0) {
      affectedSlots.push(...validFormEntries.map((e) => e.slot));
    }
    const missingSide = topPresent.length === 1 ? `top pair (${TOP_FORM_PAIR[0]} + ${TOP_FORM_PAIR[1]})` : `bottom pair (${BOTTOM_FORM_PAIR[0]} + ${BOTTOM_FORM_PAIR[1]})`;
    issues.push({
      id: "err-odd-form-count",
      code: "ODD_FORM_COUNT",
      severity: "error",
      slots: affectedSlots,
      userMessage: `You drew ${formCount} form sigil${formCount === 1 ? "" : "s"}. Complete the matching ${missingSide} or erase the extra one so you have an even pair (0, 2, or 4).`,
      devMessage: `[ODD_FORM_COUNT] formCount=${formCount} (parity check failed: formCount % 2 !== 0). Occupied=${formatSlots(validFormEntries.map((e) => e.slot))}, highlightedPair=${formatSlots(affectedSlots)}.`,
      devMeta: {
        formCount,
        occupiedSlots: validFormEntries.map((e) => e.slot),
        highlightedSlots: affectedSlots,
        slotMap: formBySlot
      }
    });
  }
  const nw = formBySlot.NW ?? null;
  const ne = formBySlot.NE ?? null;
  const sw = formBySlot.SW ?? null;
  const se = formBySlot.SE ?? null;
  if (formCount === 2) {
    const isTopPair = Boolean(nw && ne);
    const isBottomPair = Boolean(sw && se);
    if (isTopPair && nw && ne) {
      if (nw !== ne) {
        formStructureValid = false;
        issues.push({
          id: "err-form-pair-mismatch-top",
          code: "FORM_PAIR_MISMATCH",
          severity: "error",
          slots: ["NW", "NE"],
          userMessage: `Top forms don't match (${getFormName(nw)} in NW vs. ${getFormName(ne)} in NE). Draw the same form in both top corners for your First Form.`,
          devMessage: `[FORM_PAIR_MISMATCH] Top pair mismatch: NW="${nw}" !== NE="${ne}". Expected identical formKey across TOP_FORM_PAIR.`,
          devMeta: { pair: "top", NW: nw, NE: ne }
        });
      } else {
        firstForm = nw;
      }
    } else if (isBottomPair && sw && se) {
      if (sw !== se) {
        formStructureValid = false;
        issues.push({
          id: "err-form-pair-mismatch-bottom",
          code: "FORM_PAIR_MISMATCH",
          severity: "error",
          slots: ["SW", "SE"],
          userMessage: `Bottom forms don't match (${getFormName(sw)} in SW vs. ${getFormName(se)} in SE). Draw the same form in both bottom corners for your Last Form.`,
          devMessage: `[FORM_PAIR_MISMATCH] Bottom pair mismatch: SW="${sw}" !== SE="${se}". Expected identical formKey across BOTTOM_FORM_PAIR.`,
          devMeta: { pair: "bottom", SW: sw, SE: se }
        });
      } else {
        lastForm = sw;
      }
    } else {
      formStructureValid = false;
      const occupied = validFormEntries.map((e) => e.slot);
      issues.push({
        id: "err-form-alignment-invalid",
        code: "FORM_ALIGNMENT_INVALID",
        severity: "error",
        slots: occupied,
        userMessage: `Forms in ${occupied.join(" and ")} aren't paired horizontally. Place matching forms across the top (NW + NE) or across the bottom (SW + SE).`,
        devMessage: `[FORM_ALIGNMENT_INVALID] formCount=2 but slots=[${occupied.join(", ")}] do not form TOP_FORM_PAIR (NW,NE) or BOTTOM_FORM_PAIR (SW,SE).`,
        devMeta: { occupiedSlots: occupied, slotMap: formBySlot }
      });
    }
  } else if (formCount === 4 && nw && ne && sw && se) {
    if (nw !== ne) {
      formStructureValid = false;
      issues.push({
        id: "err-form-pair-mismatch-top",
        code: "FORM_PAIR_MISMATCH",
        severity: "error",
        slots: ["NW", "NE"],
        userMessage: `Top pair mismatch: NW is ${getFormName(nw)} while NE is ${getFormName(ne)}. Both top corners must be the same First Form.`,
        devMessage: `[FORM_PAIR_MISMATCH] 4-form top pair mismatch: NW="${nw}" !== NE="${ne}".`,
        devMeta: { pair: "top", NW: nw, NE: ne }
      });
    } else {
      firstForm = nw;
    }
    if (sw !== se) {
      formStructureValid = false;
      issues.push({
        id: "err-form-pair-mismatch-bottom",
        code: "FORM_PAIR_MISMATCH",
        severity: "error",
        slots: ["SW", "SE"],
        userMessage: `Bottom pair mismatch: SW is ${getFormName(sw)} while SE is ${getFormName(se)}. Both bottom corners must be the same Last Form.`,
        devMessage: `[FORM_PAIR_MISMATCH] 4-form bottom pair mismatch: SW="${sw}" !== SE="${se}".`,
        devMeta: { pair: "bottom", SW: sw, SE: se }
      });
    } else {
      lastForm = sw;
    }
  } else if (formCount === 3) {
    if (nw && ne && nw !== ne) {
      issues.push({
        id: "err-form-pair-mismatch-top",
        code: "FORM_PAIR_MISMATCH",
        severity: "error",
        slots: ["NW", "NE"],
        userMessage: `Top forms don't match (${getFormName(nw)} in NW vs. ${getFormName(ne)} in NE). Match both top corners.`,
        devMessage: `[FORM_PAIR_MISMATCH] Top pair mismatch alongside odd count: NW="${nw}" !== NE="${ne}".`,
        devMeta: { pair: "top", NW: nw, NE: ne }
      });
    }
    if (sw && se && sw !== se) {
      issues.push({
        id: "err-form-pair-mismatch-bottom",
        code: "FORM_PAIR_MISMATCH",
        severity: "error",
        slots: ["SW", "SE"],
        userMessage: `Bottom forms don't match (${getFormName(sw)} in SW vs. ${getFormName(se)} in SE). Match both bottom corners.`,
        devMessage: `[FORM_PAIR_MISMATCH] Bottom pair mismatch alongside odd count: SW="${sw}" !== SE="${se}".`,
        devMeta: { pair: "bottom", SW: sw, SE: se }
      });
    }
    if (nw && ne && nw === ne) firstForm = nw;
    if (sw && se && sw === se) lastForm = sw;
  }
  for (const segErr of reading.errors) {
    issues.push({
      id: `err-clipped-${segErr.slot}`,
      code: "CLIPPED_SIGIL",
      severity: "error",
      slots: [segErr.slot],
      userMessage: segErr.slot === "C" ? "Your center element is squeezed too tightly by the anchors. Draw the cardinal anchors closer to the outer edges." : `${SLOT_DISPLAY_NAME[segErr.slot]} is touching its neighbor boundary. Give it a bit more breathing room.`,
      devMessage: `[CLIPPED_SIGIL] Slot ${segErr.slot}: ${segErr.detail}`,
      devMeta: { slot: segErr.slot, detail: segErr.detail }
    });
  }
  const weakSlots = [];
  for (const sg of Object.values(sigils)) {
    if (!sg) continue;
    if (sg.confidence < MIN_SOLID_CONFIDENCE && isRoleValid(sg.slot)) {
      weakSlots.push(sg.slot);
      const pct = Math.round(sg.confidence * 100);
      const minPct = Math.round(MIN_SOLID_CONFIDENCE * 100);
      issues.push({
        id: `err-low-conf-${sg.slot}`,
        code: "LOW_CONFIDENCE",
        severity: "error",
        slots: [sg.slot],
        userMessage: `${SLOT_DISPLAY_NAME[sg.slot]} (${sg.displayLabel}) only reached ${pct}% confidence (needs ${minPct}%+). Erase and redraw it more cleanly.`,
        devMessage: `[LOW_CONFIDENCE] Solidity gate blocked: Slot ${sg.slot} (${sg.systemKey}, mlLabel="${sg.mlLabel}") confidence=${sg.confidence.toFixed(3)} < ${MIN_SOLID_CONFIDENCE.toFixed(2)} minimum threshold.`,
        devMeta: {
          slot: sg.slot,
          systemKey: sg.systemKey,
          mlLabel: sg.mlLabel,
          confidence: Number(sg.confidence.toFixed(4)),
          threshold: MIN_SOLID_CONFIDENCE,
          pixelCount: sg.pixelCount ?? null,
          alternatives: sg.alternatives
        }
      });
    }
  }
  const blockingErrors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  const solid = Boolean(element) && blockingErrors.length === 0;
  const elementPercent = element ? 30 : 0;
  const cardinalCount = validCardinals.length;
  const cardinalPercent = cardinalCount / 4 * 30;
  let validMatchedPairCount = 0;
  if (formStructureValid) {
    if (firstForm) validMatchedPairCount++;
    if (lastForm) validMatchedPairCount++;
  }
  const formPercent = validMatchedPairCount === 2 ? 40 : validMatchedPairCount === 1 ? 20 : 0;
  const totalPercent = Math.min(100, elementPercent + cardinalPercent + formPercent);
  const failChancePercent = Math.max(0, 100 - totalPercent);
  let stage = 0;
  let stageLabel = "Unformed";
  if (element) {
    stage = 1;
    stageLabel = "Stage 1 \xB7 Core Only";
    if (cardinalCount === 4) {
      stage = 2;
      stageLabel = "Stage 2 \xB7 Anchored";
      if (validMatchedPairCount === 2) {
        stage = 3;
        stageLabel = "Stage 3 \xB7 Full Resonance";
      } else if (validMatchedPairCount === 1) {
        stageLabel = "Stage 2+ \xB7 Partial Form";
      }
    } else if (cardinalCount > 0) {
      stageLabel = `Stage 1+ \xB7 ${cardinalCount}/4 Anchors`;
    }
  }
  let emissionPattern = "SINGLE_CORE";
  if (firstForm && lastForm) {
    emissionPattern = firstForm === lastForm ? "RESONANT_TWIN_STAGE" : "DUAL_STAGE_CHAIN";
  } else if (firstForm || lastForm) {
    emissionPattern = "FOCUSED_SINGLE_STAGE";
  }
  return {
    element,
    elementSystemKey,
    movementMode,
    forms: {
      first: firstForm,
      last: lastForm
    },
    validCardinals,
    validForms: validFormEntries.map((e) => e.slot),
    emissionPattern,
    solid,
    stability: {
      elementPercent,
      cardinalCount,
      cardinalPercent,
      validFormCount: formStructureValid ? formCount : 0,
      formPercent,
      totalPercent,
      failChancePercent,
      stage,
      stageLabel
    },
    issues,
    blockingErrors,
    warnings,
    weakSlots
  };
}
function potentialStabilityForSlot(slot) {
  if (slot === "C") return 30;
  if (CARDINAL_SLOTS.includes(slot)) return 7.5;
  return 10;
}
function salvageGlyphOnTimeout(reading, movementMode) {
  const initialGlyph = resolveGlyph(reading, movementMode);
  if (!reading || initialGlyph.solid) {
    return {
      salvagedReading: reading,
      salvagedGlyph: initialGlyph,
      deductedSlots: [],
      lostStabilityPercent: 0,
      originalPotentialPercent: initialGlyph.stability.totalPercent
    };
  }
  const working = {
    source: reading.source,
    sigils: { ...reading.sigils },
    errors: [...reading.errors],
    stray: [...reading.stray]
  };
  const deductedSlots = [];
  const deductSlot = (slot, reason) => {
    const sg = working.sigils[slot];
    const hasSegErr = working.errors.some((e) => e.slot === slot);
    if (!sg && !hasSegErr) return false;
    const label = sg ? sg.displayLabel : SLOT_DISPLAY_NAME[slot];
    delete working.sigils[slot];
    working.errors = working.errors.filter((e) => e.slot !== slot);
    if (!deductedSlots.some((d) => d.slot === slot)) {
      deductedSlots.push({
        slot,
        displayLabel: label,
        reason,
        potentialStability: potentialStabilityForSlot(slot)
      });
    }
    return true;
  };
  for (let pass = 0; pass < 12; pass++) {
    const cur = resolveGlyph(working, movementMode);
    if (cur.solid) break;
    let madeProgress = false;
    const directErrors = cur.blockingErrors.filter(
      (e) => e.code === "WRONG_ROLE" || e.code === "LOW_CONFIDENCE" || e.code === "CLIPPED_SIGIL"
    );
    if (directErrors.length > 0) {
      for (const err of directErrors) {
        const reason = err.code === "LOW_CONFIDENCE" ? "Low confidence (<70%)" : err.code === "CLIPPED_SIGIL" ? "Clipped boundary" : "Wrong sigil type for slot";
        for (const sl of err.slots) {
          if (deductSlot(sl, reason)) {
            madeProgress = true;
          }
        }
      }
      if (madeProgress) continue;
    }
    const tooManyErr = cur.blockingErrors.find((e) => e.code === "TOO_MANY_FORM_TYPES");
    if (tooManyErr) {
      const nw = working.sigils.NW?.formKey;
      const ne = working.sigils.NE?.formKey;
      const sw = working.sigils.SW?.formKey;
      const se = working.sigils.SE?.formKey;
      if (nw && ne && nw === ne) {
        if (deductSlot("SW", "Excess form type")) madeProgress = true;
        if (deductSlot("SE", "Excess form type")) madeProgress = true;
      } else if (sw && se && sw === se) {
        if (deductSlot("NW", "Excess form type")) madeProgress = true;
        if (deductSlot("NE", "Excess form type")) madeProgress = true;
      } else {
        for (const sl of DIAGONAL_SLOTS) {
          if (deductSlot(sl, "Excess form types")) madeProgress = true;
        }
      }
      if (madeProgress) continue;
    }
    const mismatchErrors = cur.blockingErrors.filter((e) => e.code === "FORM_PAIR_MISMATCH");
    if (mismatchErrors.length > 0) {
      for (const err of mismatchErrors) {
        for (const sl of err.slots) {
          if (deductSlot(sl, "Mismatched form pair")) {
            madeProgress = true;
          }
        }
      }
      if (madeProgress) continue;
    }
    const oddErr = cur.blockingErrors.find((e) => e.code === "ODD_FORM_COUNT");
    if (oddErr) {
      const topOccupied = TOP_FORM_PAIR.filter((s) => Boolean(working.sigils[s]));
      const botOccupied = BOTTOM_FORM_PAIR.filter((s) => Boolean(working.sigils[s]));
      if (topOccupied.length === 1) {
        if (deductSlot(topOccupied[0], "Unpaired form sigil")) madeProgress = true;
      }
      if (botOccupied.length === 1) {
        if (deductSlot(botOccupied[0], "Unpaired form sigil")) madeProgress = true;
      }
      if (!madeProgress) {
        for (const sl of oddErr.slots) {
          if (deductSlot(sl, "Unpaired form sigil")) madeProgress = true;
        }
      }
      if (madeProgress) continue;
    }
    const alignErr = cur.blockingErrors.find((e) => e.code === "FORM_ALIGNMENT_INVALID");
    if (alignErr) {
      for (const sl of alignErr.slots) {
        if (deductSlot(sl, "Misaligned form pair")) {
          madeProgress = true;
        }
      }
      if (madeProgress) continue;
    }
    break;
  }
  const finalGlyph = resolveGlyph(working, movementMode);
  const lostStabilityPercent = Math.round(deductedSlots.reduce((sum, d) => sum + d.potentialStability, 0) * 10) / 10;
  const originalPotentialPercent = Math.min(
    100,
    Math.round((finalGlyph.stability.totalPercent + lostStabilityPercent) * 10) / 10
  );
  return {
    salvagedReading: working,
    salvagedGlyph: finalGlyph,
    deductedSlots,
    lostStabilityPercent,
    originalPotentialPercent
  };
}

// src/engine/multiplayerTypes.ts
var DEFAULT_LOBBY_SETTINGS = {
  privacy: "public",
  maxHp: 100,
  castTimeSec: 30,
  counterTimeSec: 15,
  reactionWindowSec: 10
};

// src/engine/phenomenonEngine.ts
var GAME_TICK_CONFIG = {
  TICK_HZ: 10,
  TICK_DELTA_SEC: 0.1,
  TICK_MS: 100
};
function createSideViewBasis(facingDir) {
  return {
    forward: { x: facingDir, y: 0, z: 0 },
    backward: { x: -facingDir, y: 0, z: 0 },
    up: { x: 0, y: -1, z: 0 },
    down: { x: 0, y: 1, z: 0 }
  };
}
var BasePhenomenon = class {
  constructor(blueprint, spawnOrigin, idSuffix = "") {
    this.elapsedTicks = 0;
    this.isDestroyed = false;
    this.hasTriggeredNextStage = false;
    this.id = `pheno-${Date.now()}-${Math.random().toString(36).slice(2, 6)}${idSuffix}`;
    this.blueprint = blueprint;
    this.movementState = blueprint.movement;
    this.remainingLifetimeTicks = blueprint.lifetimeTicks;
    this.penetrationRemaining = blueprint.shape.penetrationCount;
    this.currentPosition = blueprint.movement.type === "STATIONARY" ? { ...blueprint.movement.anchorPoint } : { ...spawnOrigin };
  }
  tick() {
    if (this.isDestroyed) return;
    this.elapsedTicks++;
    this.remainingLifetimeTicks--;
    this.updateMovement();
    this.onTickPeriodic();
    if (this.remainingLifetimeTicks <= 0) {
      this.dissipate();
    }
  }
  handleEntityOverlap(target, damageScale = 1) {
    if (this.isDestroyed) {
      return { hitDamage: 0, appliedStatuses: [], spawnedStage2: null };
    }
    const hitDamage = Math.max(1, Math.round(this.blueprint.baseHitDamage * damageScale));
    target.applyDamage(hitDamage, this.blueprint.visual.elementId, this.blueprint.damageCategory);
    const appliedStatuses = [];
    for (const status of this.blueprint.statusPayloads) {
      const active = {
        ...status,
        remainingTicks: status.durationTicks,
        elapsedTicks: 0
      };
      target.attachStatusEffect(active);
      appliedStatuses.push(active);
    }
    let spawnedStage2 = null;
    if (this.blueprint.nextStageBlueprint && !this.hasTriggeredNextStage) {
      this.hasTriggeredNextStage = true;
      spawnedStage2 = instantiateStage2Phenomenon(
        this.blueprint.nextStageBlueprint,
        { ...target.position }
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
  dissipate() {
    this.isDestroyed = true;
  }
};
var StationaryZonePhenomenon = class extends BasePhenomenon {
  updateMovement() {
  }
  onTickPeriodic() {
  }
};
var ProjectilePhenomenon = class extends BasePhenomenon {
  updateMovement() {
    if (this.movementState.type !== "LINEAR_PROJECTILE") return;
    const step = this.movementState.speed * GAME_TICK_CONFIG.TICK_DELTA_SEC;
    this.currentPosition.x += this.movementState.directionVector.x * step;
    this.currentPosition.y += this.movementState.directionVector.y * step;
    this.currentPosition.z += this.movementState.directionVector.z * step;
  }
  onTickPeriodic() {
  }
};
function instantiateStage2Phenomenon(stage2Blueprint, triggerOrigin) {
  const anchoredBlueprint = {
    ...stage2Blueprint,
    movement: { type: "STATIONARY", anchorPoint: { ...triggerOrigin } }
  };
  return new StationaryZonePhenomenon(anchoredBlueprint, triggerOrigin, "-s2");
}
function buildStageBlueprint(glyph, formKey, stageIndex, movement, emissionScale) {
  const elementId = glyph.element;
  const effector = glyph.elementSystemKey ? SIGIL_BY_KEY[glyph.elementSystemKey] : null;
  const visual = ELEMENT_VISUALS[elementId];
  const baseDamage = effector?.baseHitDamage ?? 18;
  const damageCategory = effector?.damageCategory ?? "THERMAL";
  const formSpec = formKey ? FORM_SPECS[formKey] : null;
  const hitMult = formSpec ? formSpec.hitDamageMultiplier : 1;
  const tickMult = formSpec ? formSpec.tickDamageMultiplier : 1;
  const durMult = formSpec ? formSpec.durationMultiplier : 1;
  const intMult = formSpec ? formSpec.intervalMultiplier : 1;
  const stageFactor = stageIndex === 2 ? 0.65 : 1;
  const computedHitDamage = Math.max(
    1,
    Math.round(baseDamage * hitMult * emissionScale * stageFactor)
  );
  const inheritedEffects = ELEMENT_EFFECTS[elementId] ?? [];
  const statusPayloads = inheritedEffects.map((eff) => ({
    effectType: eff.effectType,
    label: eff.label,
    tickDamage: Math.max(1, Math.round(eff.baseTickDamage * tickMult * emissionScale)),
    intervalTicks: Math.max(1, Math.round(eff.intervalTicks * intMult)),
    durationTicks: Math.max(4, Math.round(eff.durationTicks * durMult)),
    magnitude: eff.baseMagnitude
  }));
  if (formKey === "condense") {
    statusPayloads.push({
      effectType: "BLEEDING",
      label: "Bleeding",
      tickDamage: 2,
      intervalTicks: 5,
      durationTicks: 30,
      magnitude: 0.2
    });
  }
  if (formKey === "whirl") {
    statusPayloads.push({
      effectType: "WAVE_SURGE",
      label: "Wave Current",
      tickDamage: Math.max(2, Math.round(baseDamage * 0.16 * emissionScale)),
      intervalTicks: 4,
      durationTicks: Math.max(36, Math.round(24 * durMult)),
      magnitude: 0.3
    });
  }
  const shape = formSpec ? {
    shapeType: formSpec.shapeType,
    formKey: formSpec.formKey,
    radius: formSpec.radius,
    penetrationCount: formSpec.penetrationCount
  } : {
    shapeType: "SPHERE",
    formKey: "base",
    radius: 20,
    penetrationCount: 1
  };
  const formTitle = formSpec ? formSpec.displayLabel : "Bolt";
  const modeTitle = movement.type === "STATIONARY" ? "Ward" : formTitle;
  const lifetimeTicks = formKey === "whirl" ? Math.max(36, Math.round(28 * durMult)) : movement.type === "STATIONARY" ? Math.max(18, Math.round(24 * durMult)) : Math.max(12, Math.round(18 / (formSpec?.speedMultiplier ?? 1)));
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
    recoilImpulse: formSpec ? formSpec.recoilImpulse : 6
  };
}
var ELEMENT_EPITHETS = {
  FIRE: {
    dash: "Ember",
    whirl: "Wildfire",
    condense: "Crimson",
    compress: "Solar"
  },
  WATER: {
    dash: "Riptide",
    whirl: "Abyssal",
    condense: "Glacial",
    compress: "Maelstrom"
  },
  EARTH: {
    dash: "Granite",
    whirl: "Seismic",
    condense: "Obsidian",
    compress: "Tectonic"
  },
  AIR: {
    dash: "Zephyr",
    whirl: "Cyclone",
    condense: "Tempest",
    compress: "Vortex"
  }
};
var PROJECTILE_NOUNS = {
  dash: "Dash",
  whirl: "Wave",
  condense: "Spear",
  compress: "Sphere"
};
var WALL_NOUNS = {
  dash: "Wall",
  whirl: "Curtain Wall",
  condense: "Spire Wall",
  compress: "Bastion Wall"
};
var STAGE2_SUFFIX = {
  dash: "Surge",
  whirl: "Tide",
  condense: "Impale",
  compress: "Nova"
};
function generatePhenomenonName(glyph, primaryForm, secondaryForm) {
  const el = glyph.element ?? "FIRE";
  const isWall = glyph.movementMode === "STATIONARY";
  const anchors = glyph.validCardinals.length;
  const hasExplicitForm = Boolean(glyph.forms.first || glyph.forms.last);
  let prefix = "";
  if (glyph.emissionPattern === "RESONANT_TWIN_STAGE") {
    prefix = "Resonant";
  } else if (anchors === 4) {
    prefix = "Grand";
  } else if (anchors >= 2) {
    prefix = "Anchored";
  } else if (anchors === 0 && !hasExplicitForm) {
    prefix = "Raw";
  }
  const epithet = ELEMENT_EPITHETS[el]?.[primaryForm] ?? ELEMENT_VISUALS[el].name;
  const formNoun = isWall ? WALL_NOUNS[primaryForm] : PROJECTILE_NOUNS[primaryForm];
  const coreName = [prefix, epithet, formNoun].filter(Boolean).join(" ");
  if (secondaryForm && secondaryForm !== primaryForm) {
    return `${coreName} \xB7 ${STAGE2_SUFFIX[secondaryForm]}`;
  }
  return coreName;
}
function assemblePhenomenon(glyph, casterOrigin, targetOrigin, basis) {
  if (!glyph.solid || !glyph.element) return null;
  const firstForm = glyph.forms.first;
  const lastForm = glyph.forms.last;
  const isWall = glyph.movementMode === "STATIONARY";
  const primaryForm = firstForm ?? lastForm ?? "dash";
  const secondaryForm = firstForm && lastForm ? lastForm : null;
  const emissionScale = glyph.emissionPattern === "RESONANT_TWIN_STAGE" ? 1.15 : glyph.emissionPattern === "FOCUSED_SINGLE_STAGE" ? 1.05 : 1;
  const primaryFormSpec = FORM_SPECS[primaryForm];
  const speed = 340 * primaryFormSpec.speedMultiplier;
  const stage1Movement = isWall ? {
    type: "STATIONARY",
    anchorPoint: {
      x: casterOrigin.x + basis.forward.x * 84,
      y: casterOrigin.y,
      z: casterOrigin.z
    }
  } : {
    type: "LINEAR_PROJECTILE",
    speed,
    directionVector: { ...basis.forward }
  };
  let stage2Blueprint = null;
  if (secondaryForm) {
    const stage2Anchor = isWall ? {
      x: casterOrigin.x + basis.forward.x * 110,
      y: casterOrigin.y,
      z: casterOrigin.z
    } : { ...targetOrigin };
    stage2Blueprint = buildStageBlueprint(
      glyph,
      secondaryForm,
      2,
      { type: "STATIONARY", anchorPoint: stage2Anchor },
      emissionScale
    );
  }
  const stage1Blueprint = buildStageBlueprint(
    glyph,
    primaryForm,
    1,
    stage1Movement,
    emissionScale
  );
  if (stage2Blueprint) {
    stage1Blueprint.nextStageBlueprint = stage2Blueprint;
  }
  const primaryInstance = stage1Movement.type === "STATIONARY" ? new StationaryZonePhenomenon(stage1Blueprint, casterOrigin, "-s1") : new ProjectilePhenomenon(stage1Blueprint, casterOrigin, "-s1");
  const recoilMag = stage1Blueprint.recoilImpulse * (isWall ? 0.25 : 1);
  const casterRecoilImpulse = {
    x: -basis.forward.x * recoilMag,
    y: -basis.forward.y * recoilMag,
    z: -basis.forward.z * recoilMag
  };
  const spellName = generatePhenomenonName(glyph, primaryForm, secondaryForm);
  const effectorBase = glyph.elementSystemKey ? SIGIL_BY_KEY[glyph.elementSystemKey]?.baseHitDamage ?? 18 : 18;
  const wallBase = Math.max(
    stage1Blueprint.baseHitDamage,
    Math.round(effectorBase * (primaryForm === "whirl" ? 1.15 : 1) * emissionScale)
  );
  const stage2WallBonus = stage2Blueprint ? Math.max(6, Math.round(stage2Blueprint.baseHitDamage * 0.6)) : 0;
  const anchorWallBonus = glyph.validCardinals.length * 2;
  const wallStrength = isWall ? Math.max(14, wallBase + stage2WallBonus + anchorWallBonus) : 0;
  const totalExpectedHitDamage = isWall ? 0 : stage1Blueprint.baseHitDamage + (stage2Blueprint ? stage2Blueprint.baseHitDamage : 0);
  const totalStatusTickDamage = isWall ? 0 : stage1Blueprint.statusPayloads.reduce(
    (sum, st) => sum + st.tickDamage * Math.floor(st.durationTicks / st.intervalTicks),
    0
  );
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
      totalStatusTickDamage
    }
  };
}

// server/serverRecognizer.ts
import fs from "node:fs/promises";
import path from "node:path";
import * as tf from "@tensorflow/tfjs";
var ALLOWED_LABELS_BY_ROLE = {
  effector: ["eff-fire", "eff-water", "eff-earth", "eff-air"],
  form: ["aug-form-dash", "aug-form-whirl", "aug-form-condense", "aug-form-compress"],
  position: ["aug-position"]
};
var DEFAULT_CLASS_LABELS = [
  "__unknown__",
  "eff-fire",
  "eff-water",
  "eff-earth",
  "eff-air",
  "aug-position",
  "aug-form-dash",
  "aug-form-whirl",
  "aug-form-condense",
  "aug-form-compress"
];
var CANVAS_SIZE = 330;
var ALPHA_THRESHOLD = 20;
var MIN_BLOBS_FOR_MEAN_FILTER = 2;
var ABSOLUTE_FLOOR_PIXELS = 40;
var CROSS_AXIS_PENALTY = 1.5;
var MAX_STROKES_PER_CAST = 80;
var MAX_POINTS_PER_CAST = 4e3;
function validateAndSanitizeStrokes(rawStrokes, options) {
  if (!Array.isArray(rawStrokes)) {
    return { ok: false, reason: "Invalid stroke payload.", sanitizedStrokes: [] };
  }
  if (rawStrokes.length > MAX_STROKES_PER_CAST) {
    return {
      ok: false,
      reason: `Stroke limit exceeded (max ${MAX_STROKES_PER_CAST}).`,
      sanitizedStrokes: []
    };
  }
  let totalPoints = 0;
  let sawStampedHint = false;
  let minStart = Infinity;
  let maxEnd = -Infinity;
  let timedStrokeCount = 0;
  const sanitized = [];
  for (const item of rawStrokes) {
    if (!item || typeof item !== "object") continue;
    const raw = item;
    if (typeof raw.stampLabel === "string" && raw.stampLabel.length > 0) {
      sawStampedHint = true;
    }
    if (!Array.isArray(raw.points) || raw.points.length === 0) continue;
    const pts = [];
    for (const p of raw.points) {
      if (!p || typeof p !== "object") continue;
      const pt = p;
      const x = Number(pt.x);
      const y = Number(pt.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      totalPoints++;
      if (totalPoints > MAX_POINTS_PER_CAST) {
        return {
          ok: false,
          reason: `Drawing point limit exceeded (max ${MAX_POINTS_PER_CAST}).`,
          sanitizedStrokes: []
        };
      }
      const clampedX = Math.max(0, Math.min(1, x));
      const clampedY = Math.max(0, Math.min(1, y));
      const tVal = typeof pt.t === "number" && Number.isFinite(pt.t) ? Math.max(0, pt.t) : void 0;
      pts.push(tVal !== void 0 ? { x: clampedX, y: clampedY, t: tVal } : { x: clampedX, y: clampedY });
    }
    if (pts.length === 0) continue;
    const startedAt = typeof raw.startedAt === "number" && Number.isFinite(raw.startedAt) ? raw.startedAt : void 0;
    const endedAt = typeof raw.endedAt === "number" && Number.isFinite(raw.endedAt) ? raw.endedAt : void 0;
    if (startedAt !== void 0 && endedAt !== void 0) {
      timedStrokeCount++;
      if (startedAt < minStart) minStart = startedAt;
      if (endedAt > maxEnd) maxEnd = endedAt;
    }
    sanitized.push({
      points: pts,
      ...startedAt !== void 0 ? { startedAt } : {},
      ...endedAt !== void 0 ? { endedAt } : {}
    });
  }
  if (!options?.allowEmpty && sanitized.length === 0) {
    return { ok: true, reason: null, sanitizedStrokes: [] };
  }
  if (options?.checkKinematics) {
    if (sawStampedHint) {
      return {
        ok: false,
        reason: "Auto-stamp payloads are disabled in online duels.",
        sanitizedStrokes: []
      };
    }
    if (sanitized.length >= 4 && timedStrokeCount >= 4) {
      const spanMs = maxEnd - minStart;
      if (spanMs >= 0 && spanMs < 120) {
        return {
          ok: false,
          reason: "Drawing rejected: impossible stroke speed detected.",
          sanitizedStrokes: []
        };
      }
    }
  }
  return { ok: true, reason: null, sanitizedStrokes: sanitized };
}
function rasterizeStrokesAlpha(strokes, size = CANVAS_SIZE) {
  const alpha = new Uint8Array(size * size);
  const lineWidth = Math.max(2, size * 0.0145);
  const radius = lineWidth * 0.54;
  const rCeil = Math.ceil(radius + 1);
  const stampDisk = (cx, cy) => {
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
          const cov = Math.round((radius + 0.85 - d) / 1.35 * 255);
          if (cov > alpha[row + x]) alpha[row + x] = cov;
        }
      }
    }
  };
  const drawSegment = (x0, y0, x1, y1) => {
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
function floodFillLabelAlpha(alpha, w, h, alphaThreshold, bounds, gapTolerancePx = 0) {
  const labels = new Int32Array(w * h);
  let nextLabel = 0;
  const stack = new Int32Array(w * h);
  const x0 = bounds ? Math.max(0, Math.floor(bounds.minX)) : 0;
  const y0 = bounds ? Math.max(0, Math.floor(bounds.minY)) : 0;
  const x1 = bounds ? Math.min(w - 1, Math.ceil(bounds.maxX)) : w - 1;
  const y1 = bounds ? Math.min(h - 1, Math.ceil(bounds.maxY)) : h - 1;
  if (x1 < x0 || y1 < y0) return { labels, blobs: [] };
  const gapOffsets = [];
  if (gapTolerancePx > 0) {
    const r = gapTolerancePx;
    const rCeil = Math.ceil(r);
    for (let dy = -rCeil; dy <= rCeil; dy++) {
      for (let dx = -rCeil; dx <= rCeil; dx++) {
        if (dx === 0 && dy === 0) continue;
        if (Math.abs(dx) === 1 && dy === 0 || Math.abs(dy) === 1 && dx === 0) continue;
        if (Math.hypot(dx, dy) > r) continue;
        gapOffsets.push([dx, dy]);
      }
    }
  }
  const blobs = [];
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
        const cy = cur / w | 0;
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
        touchedEdges
      });
    }
  }
  return { labels, blobs };
}
function resolveRegionSigilAlpha(alpha, w, h, alphaThreshold, bounds, gapPx, globalNoiseThreshold) {
  const { labels: rLabels, blobs: rBlobs } = floodFillLabelAlpha(
    alpha,
    w,
    h,
    alphaThreshold,
    bounds,
    gapPx
  );
  if (rBlobs.length === 0) return { accepted: [], labels: rLabels };
  const significantBlobs = rBlobs.filter((b) => b.pixelCount >= globalNoiseThreshold);
  if (significantBlobs.length <= 1) return { accepted: significantBlobs, labels: rLabels };
  const meanPixelCount = significantBlobs.reduce((s, b) => s + b.pixelCount, 0) / significantBlobs.length;
  const sizeThreshold = meanPixelCount * 0.6;
  const accepted = significantBlobs.filter(
    (b) => !b.touchesBoundsEdge || b.pixelCount >= sizeThreshold
  );
  return { accepted, labels: rLabels };
}
function areaDownsample(src, srcSize, dstSize) {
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
function prepareTensor28FromAlpha(alpha, w, region) {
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
  const inkDensity = inkPixelCount / Math.max(1, side * side);
  const scale = side / 28;
  const dilateRadius = scale > 3.2 && inkDensity < 0.085 ? Math.min(2, Math.max(1, Math.round(scale * 0.1))) : 0;
  let working = inkGrid;
  if (dilateRadius > 0) {
    const dilated = new Float32Array(side * side);
    const rSq = dilateRadius * dilateRadius;
    const offsets = [];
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
  let cur = working;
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
function disambiguateWallArrowFamily(tensor28) {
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
  const colCoverage = (x0, x1) => {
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
      span: lastY >= firstY ? (lastY - firstY + 1) / bh : 0
    };
  };
  const wallBandX = Math.max(2, Math.round(bw * 0.22));
  const rightEdge = colCoverage(maxX - wallBandX + 1, maxX);
  const leftEdge = colCoverage(minX, minX + wallBandX - 1);
  if (rightEdge.fill >= 0.64 && rightEdge.span >= 0.72) {
    const leftInner = colCoverage(minX + Math.round(bw * 0.12), minX + Math.round(bw * 0.52));
    if (leftInner.span >= 0.48) return { label: "aug-form-condense", confidence: 0.95 };
    if (leftInner.span <= 0.4) return { label: "aug-form-compress", confidence: 0.95 };
  }
  if (leftEdge.fill >= 0.64 && leftEdge.span >= 0.72) {
    const rightInner = colCoverage(maxX - Math.round(bw * 0.52), maxX - Math.round(bw * 0.12));
    if (rightInner.span >= 0.48) return { label: "aug-form-condense", confidence: 0.95 };
    if (rightInner.span <= 0.4) return { label: "aug-form-compress", confidence: 0.95 };
  }
  const rowCoverage = (y0, y1) => {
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
      span: lastX >= firstX ? (lastX - firstX + 1) / bw : 0
    };
  };
  const wallBandY = Math.max(2, Math.round(bh * 0.22));
  const botEdge = rowCoverage(maxY - wallBandY + 1, maxY);
  const topEdge = rowCoverage(minY, minY + wallBandY - 1);
  if (botEdge.fill >= 0.64 && botEdge.span >= 0.72) {
    const topInner = rowCoverage(minY + Math.round(bh * 0.12), minY + Math.round(bh * 0.52));
    if (topInner.span >= 0.48) return { label: "aug-form-condense", confidence: 0.95 };
    if (topInner.span <= 0.4) return { label: "aug-form-compress", confidence: 0.95 };
  }
  if (topEdge.fill >= 0.64 && topEdge.span >= 0.72) {
    const botInner = rowCoverage(maxY - Math.round(bh * 0.52), maxY - Math.round(bh * 0.12));
    if (botInner.span >= 0.48) return { label: "aug-form-condense", confidence: 0.95 };
    if (botInner.span <= 0.4) return { label: "aug-form-compress", confidence: 0.95 };
  }
  return null;
}
function sanitizeModelTopology(topology) {
  const cloned = JSON.parse(JSON.stringify(topology));
  const layers = cloned.model_config?.config?.layers;
  if (Array.isArray(layers)) {
    for (let i = 1; i < layers.length; i++) {
      if (layers[i]?.config && "batch_input_shape" in layers[i].config) {
        delete layers[i].config.batch_input_shape;
      }
    }
  }
  return cloned;
}
var ServerGlyphRecognizer = class {
  constructor() {
    this.embeddingModel = null;
    this.mlpW0 = null;
    this.mlpB0 = null;
    this.mlpW1 = null;
    this.mlpB1 = null;
    this.classLabels = DEFAULT_CLASS_LABELS;
    this.ready = false;
    this.initPromise = null;
  }
  init() {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.loadModels();
    return this.initPromise;
  }
  async loadModels() {
    try {
      await tf.setBackend("cpu");
      await tf.ready();
      const candidates = [
        path.resolve(process.cwd(), "public/assets/aistudio"),
        path.resolve(process.cwd(), "dist/assets/aistudio")
      ];
      let assetDir = candidates[0];
      for (const dir of candidates) {
        try {
          await fs.access(path.join(dir, "model_b652eae4.json"));
          assetDir = dir;
          break;
        } catch {
        }
      }
      const [modelRaw, binRaw, mlpRaw] = await Promise.all([
        fs.readFile(path.join(assetDir, "model_b652eae4.json"), "utf8"),
        fs.readFile(path.join(assetDir, "group1-shard1of1.bin")),
        fs.readFile(path.join(assetDir, "condense_classifier_v4_model_02c5a057.json"), "utf8")
      ]);
      const modelJson = JSON.parse(modelRaw);
      const mlpJson = JSON.parse(mlpRaw);
      const weightSpecs = modelJson.weightsManifest.flatMap((g) => g.weights);
      const weightData = binRaw.buffer.slice(binRaw.byteOffset, binRaw.byteOffset + binRaw.byteLength);
      const ioHandler = tf.io.fromMemory({
        modelTopology: sanitizeModelTopology(modelJson.modelTopology),
        format: modelJson.format,
        generatedBy: modelJson.generatedBy,
        convertedBy: modelJson.convertedBy,
        weightSpecs,
        weightData
      });
      const cnn = await tf.loadLayersModel(ioHandler);
      const denseLayer = cnn.getLayer("dense");
      this.embeddingModel = tf.model({
        inputs: cnn.inputs,
        outputs: denseLayer.output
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
      console.log("[ServerRecognizer] QuickDraw CNN + Condense v4 MLP ready on CPU.");
    } catch (err) {
      console.error("[ServerRecognizer] Failed to load TF.js models:", err);
      this.ready = false;
    }
  }
  runInference(tensor28, slot) {
    if (!this.ready || !this.embeddingModel || !this.mlpW0 || !this.mlpB0 || !this.mlpW1 || !this.mlpB1) {
      return { mlLabel: "__unknown__", confidence: 0, alternatives: [] };
    }
    const probs = tf.tidy(() => {
      const input = tf.tensor4d(tensor28, [1, 28, 28, 1]);
      const emb = this.embeddingModel.predict(input);
      const hidden = tf.relu(tf.add(tf.matMul(emb, this.mlpW0), this.mlpB0));
      const logits = tf.add(tf.matMul(hidden, this.mlpW1), this.mlpB1);
      return Array.from(tf.softmax(logits).dataSync());
    });
    const role = SLOT_ROLE[slot];
    const allowedSet = new Set(ALLOWED_LABELS_BY_ROLE[role]);
    const rawRanked = probs.map((confidence, idx) => ({
      label: this.classLabels[idx] ?? "__unknown__",
      confidence
    })).sort((a, b) => b.confidence - a.confidence);
    const rawTopLabel = rawRanked[0]?.label ?? "__unknown__";
    const rawUnknownProb = rawRanked.find((r) => r.label === "__unknown__")?.confidence ?? 0;
    const allowedRanked = rawRanked.filter((r) => allowedSet.has(r.label));
    const allowedSum = allowedRanked.reduce((acc, r) => acc + r.confidence, 0);
    if (role === "form" && (rawTopLabel === "aug-position" || (rawTopLabel === "aug-form-compress" || rawTopLabel === "aug-form-condense") && (rawRanked[0]?.confidence ?? 0) < 0.85)) {
      const structural = disambiguateWallArrowFamily(tensor28);
      if (structural) {
        const remaining = allowedRanked.filter((r) => r.label !== structural.label).map((r) => ({
          label: r.label,
          confidence: allowedSum > 0 ? r.confidence / allowedSum * (1 - structural.confidence) : 0
        })).slice(0, 3);
        return {
          mlLabel: structural.label,
          confidence: structural.confidence,
          alternatives: remaining
        };
      }
    }
    if (rawUnknownProb > 0.9 && allowedSum < 0.01) {
      return {
        mlLabel: "__unknown__",
        confidence: rawUnknownProb,
        alternatives: allowedRanked.slice(0, 3)
      };
    }
    const denom = allowedSum + (rawUnknownProb > 0.05 ? rawUnknownProb : 0);
    const normalizedAllowed = allowedRanked.map((r) => ({
      label: r.label,
      confidence: denom > 0 ? r.confidence / denom : 1 / Math.max(1, allowedRanked.length)
    }));
    return {
      mlLabel: normalizedAllowed[0]?.label ?? "__unknown__",
      confidence: normalizedAllowed[0]?.confidence ?? 0,
      alternatives: normalizedAllowed.slice(1, 4)
    };
  }
  async readStrokes(strokes) {
    await this.init();
    if (strokes.length === 0) {
      return { source: "tfjs", sigils: {}, errors: [], stray: [] };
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
      globalGapTolerance
    );
    if (allBlobs.length === 0) {
      return { source: "tfjs", sigils: {}, errors: [], stray: [] };
    }
    const minDustFloor = 18;
    const maxNoiseCap = 95;
    let globalNoiseThreshold;
    if (allBlobs.length >= MIN_BLOBS_FOR_MEAN_FILTER) {
      const sortedCounts = allBlobs.map((b) => b.pixelCount).sort((a, b) => a - b);
      const medianPixelCount = sortedCounts[Math.floor(sortedCounts.length / 2)];
      globalNoiseThreshold = Math.min(
        maxNoiseCap,
        Math.max(minDustFloor, Math.round(medianPixelCount * 0.2))
      );
    } else {
      globalNoiseThreshold = Math.min(maxNoiseCap, Math.max(minDustFloor, ABSOLUTE_FLOOR_PIXELS));
    }
    const blobs = allBlobs.filter((b) => b.pixelCount >= globalNoiseThreshold);
    if (blobs.length === 0) {
      return { source: "tfjs", sigils: {}, errors: [], stray: [] };
    }
    const cx = w / 2;
    const cy = h / 2;
    const minDim = Math.min(w, h);
    const GAP_TOLERANCE_PX = 3 * dpr;
    const centroid = (b) => ({
      x: (b.minX + b.maxX) / 2,
      y: (b.minY + b.maxY) / 2
    });
    const innermostPoint = (box) => {
      const pts = [
        { x: box.minX, y: box.minY },
        { x: box.maxX, y: box.minY },
        { x: box.minX, y: box.maxY },
        { x: box.maxX, y: box.maxY },
        { x: (box.minX + box.maxX) / 2, y: box.minY },
        { x: (box.minX + box.maxX) / 2, y: box.maxY },
        { x: box.minX, y: (box.minY + box.maxY) / 2 },
        { x: box.maxX, y: (box.minY + box.maxY) / 2 }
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
    const axisAlignedScore = (b, dir) => {
      const c = centroid(b);
      const dx = c.x - cx;
      const dy = c.y - cy;
      if (dir === "E") return dx - Math.abs(dy) * CROSS_AXIS_PENALTY;
      if (dir === "W") return -dx - Math.abs(dy) * CROSS_AXIS_PENALTY;
      if (dir === "S") return dy - Math.abs(dx) * CROSS_AXIS_PENALTY;
      return -dy - Math.abs(dx) * CROSS_AXIS_PENALTY;
    };
    const originalLabelsForRegionBlob = (regionLabels, regionBlob) => {
      const found = /* @__PURE__ */ new Set();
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
    const directionBoxes = {};
    const centerGuardRadius = minDim * 0.21;
    const minCardinalScore = minDim * 0.16;
    const cardinalMergeRadius = minDim * 0.13;
    const usedLabels = /* @__PURE__ */ new Set();
    const isolatedRegions = {};
    const errors = [];
    for (const dir of ["N", "S", "E", "W"]) {
      let bestBlob = null;
      let bestScore = minCardinalScore;
      for (const blob of blobs) {
        if (usedLabels.has(blob.label)) continue;
        const spansExactCenter = blob.minX < cx && blob.maxX > cx && blob.minY < cy && blob.maxY > cy;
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
        const cluster = [bestBlob];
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
        const mergedBox = {
          minX: Math.min(...cluster.map((b) => b.minX)),
          minY: Math.min(...cluster.map((b) => b.minY)),
          maxX: Math.max(...cluster.map((b) => b.maxX)),
          maxY: Math.max(...cluster.map((b) => b.maxY))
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
          clippedEdges: []
        };
      }
    }
    const foundDirs = Object.keys(directionBoxes);
    const maxCenterRadius = minDim * 0.34;
    const defaultCenterHalf = minDim * 0.25;
    const wallMargin = Math.max(4 * dpr, minDim * 0.025);
    let effMinX = directionBoxes.W ? Math.max(cx - maxCenterRadius, innermostPoint(directionBoxes.W).x + wallMargin) : cx - defaultCenterHalf;
    let effMaxX = directionBoxes.E ? Math.min(cx + maxCenterRadius, innermostPoint(directionBoxes.E).x - wallMargin) : cx + defaultCenterHalf;
    let effMinY = directionBoxes.N ? Math.max(cy - maxCenterRadius, innermostPoint(directionBoxes.N).y + wallMargin) : cy - defaultCenterHalf;
    let effMaxY = directionBoxes.S ? Math.min(cy + maxCenterRadius, innermostPoint(directionBoxes.S).y - wallMargin) : cy + defaultCenterHalf;
    const minSpan = minDim * 0.14;
    if (effMaxX - effMinX < minSpan) {
      effMinX = cx - minDim * 0.22;
      effMaxX = cx + minDim * 0.22;
    }
    if (effMaxY - effMinY < minSpan) {
      effMinY = cy - minDim * 0.22;
      effMaxY = cy + minDim * 0.22;
    }
    const effectorBounds = {
      minX: Math.max(0, Math.floor(effMinX)),
      minY: Math.max(0, Math.floor(effMinY)),
      maxX: Math.min(w - 1, Math.ceil(effMaxX)),
      maxY: Math.min(h - 1, Math.ceil(effMaxY))
    };
    const { accepted: rawEffCandidates, labels: effLabels } = resolveRegionSigilAlpha(
      alpha,
      w,
      h,
      ALPHA_THRESHOLD,
      effectorBounds,
      GAP_TOLERANCE_PX,
      globalNoiseThreshold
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
      const clippedEdges = [];
      if (foundDirs.length > 0) {
        for (const cb of effectorCandidates) {
          if (directionBoxes.W && cb.touchedEdges.left && !clippedEdges.includes("left"))
            clippedEdges.push("left");
          if (directionBoxes.E && cb.touchedEdges.right && !clippedEdges.includes("right"))
            clippedEdges.push("right");
          if (directionBoxes.N && cb.touchedEdges.top && !clippedEdges.includes("top"))
            clippedEdges.push("top");
          if (directionBoxes.S && cb.touchedEdges.bottom && !clippedEdges.includes("bottom"))
            clippedEdges.push("bottom");
        }
      }
      isolatedRegions.C = {
        slot: "C",
        labelGrid: effLabels,
        acceptedLabels: new Set(effectorCandidates.map((b) => b.label)),
        box: { minX: ex0, minY: ey0, maxX: ex1, maxY: ey1 },
        pixelCount: effectorCandidates.reduce((s, b) => s + b.pixelCount, 0),
        clipped: clippedEdges.length > 0,
        clippedEdges
      };
      if (clippedEdges.length > 0) {
        errors.push({
          code: "clipped",
          slot: "C",
          detail: `Center effector touched cardinal boundary (${clippedEdges.join(", ")}).`
        });
      }
      for (const cb of effectorCandidates) {
        const wholeLabels = originalLabelsForRegionBlob(effLabels, cb);
        for (const lbl of wholeLabels) usedLabels.add(lbl);
      }
    }
    const cornerDefs = [
      { corner: "NW", isLeft: true, isTop: true },
      { corner: "NE", isLeft: false, isTop: true },
      { corner: "SW", isLeft: true, isTop: false },
      { corner: "SE", isLeft: false, isTop: false }
    ];
    const quadrantMargin = minDim * 0.03;
    for (const { corner, isLeft, isTop } of cornerDefs) {
      const bounds = {
        minX: isLeft ? 0 : Math.floor(cx - quadrantMargin),
        maxX: isLeft ? Math.ceil(cx + quadrantMargin) : w - 1,
        minY: isTop ? 0 : Math.floor(cy - quadrantMargin),
        maxY: isTop ? Math.ceil(cy + quadrantMargin) : h - 1
      };
      const { accepted: cornerCandidatesRaw, labels: cornerLabels } = resolveRegionSigilAlpha(
        alpha,
        w,
        h,
        ALPHA_THRESHOLD,
        bounds,
        GAP_TOLERANCE_PX,
        globalNoiseThreshold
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
      const acceptedCornerLabels = /* @__PURE__ */ new Set();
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
          maxY: Math.max(...candidates.map((b) => b.maxY))
        },
        pixelCount: candidates.reduce((s, b) => s + b.pixelCount, 0),
        clipped: false,
        clippedEdges: []
      };
    }
    const sigils = {};
    for (const [slotKey, region] of Object.entries(isolatedRegions)) {
      const box = {
        x: region.box.minX / w,
        y: region.box.minY / h,
        w: Math.max(1, region.box.maxX - region.box.minX + 1) / w,
        h: Math.max(1, region.box.maxY - region.box.minY + 1) / h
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
        pixelCount: region.pixelCount
      };
    }
    const stray = [];
    for (const b of blobs) {
      if (usedLabels.has(b.label)) continue;
      stray.push({
        x: b.minX / w,
        y: b.minY / h,
        w: Math.max(1, b.maxX - b.minX + 1) / w,
        h: Math.max(1, b.maxY - b.minY + 1) / h
      });
    }
    return { source: "tfjs", sigils, errors, stray };
  }
};
var serverGlyphRecognizer = new ServerGlyphRecognizer();

// server/roomManager.ts
var ROOM_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
var DISCONNECT_GRACE_MS = 2e4;
var HEARTBEAT_TIMEOUT_MS = 1e4;
var ROOM_IDLE_TTL_MS = 30 * 6e4;
var DRAFT_THROTTLE_MS = 550;
var MAX_ACTIVE_ROOMS = 200;
var SESSION_SECRET = process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16 ? process.env.SESSION_SECRET : crypto.randomBytes(32).toString("hex");
function sanitizeNicknameServer(raw) {
  const str = typeof raw === "string" ? raw : "";
  const cleaned = str.replace(/[^a-zA-Z0-9 _-]/g, "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "Scribe";
  return cleaned.slice(0, 16);
}
function sanitizeRoomCode(raw) {
  const str = typeof raw === "string" ? raw : "";
  return str.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
}
function signSession(payload) {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}
function verifySessionToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(encoded).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    );
    if (typeof parsed.roomCode !== "string" || parsed.seat !== 0 && parsed.seat !== 1 || typeof parsed.seatId !== "string") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
function normalizeSettings(current, patch) {
  if (!patch) return { ...current };
  const next = { ...current };
  if (patch.privacy === "public" || patch.privacy === "private") {
    next.privacy = patch.privacy;
  }
  if (patch.maxHp === 60 || patch.maxHp === 100 || patch.maxHp === 150) {
    next.maxHp = patch.maxHp;
  }
  if (patch.castTimeSec === 15 || patch.castTimeSec === 20 || patch.castTimeSec === 30 || patch.castTimeSec === 45 || patch.castTimeSec === 60) {
    next.castTimeSec = patch.castTimeSec;
  }
  if (patch.counterTimeSec === 10 || patch.counterTimeSec === 15 || patch.counterTimeSec === 20 || patch.counterTimeSec === 30) {
    next.counterTimeSec = patch.counterTimeSec;
  }
  if (patch.reactionWindowSec === 5 || patch.reactionWindowSec === 10 || patch.reactionWindowSec === 15) {
    next.reactionWindowSec = patch.reactionWindowSec;
  }
  return next;
}
function makeFighter(seat, name, maxHp) {
  return {
    seat,
    name,
    hp: maxHp,
    maxHp,
    stunSec: 0,
    wallStreak: 0,
    standingWall: null
  };
}
function buildSpellTitle(glyph) {
  if (!glyph.element) return "Unformed Spell";
  const elName = ELEMENT_VISUALS[glyph.element].name;
  if (glyph.forms.first && glyph.forms.last) {
    return `${elName} ${FORM_SPECS[glyph.forms.first].displayLabel}\u2192${FORM_SPECS[glyph.forms.last].displayLabel}`;
  }
  if (glyph.forms.first) {
    return `${elName} ${FORM_SPECS[glyph.forms.first].displayLabel}`;
  }
  if (glyph.forms.last) {
    return `${elName} ${FORM_SPECS[glyph.forms.last].displayLabel}`;
  }
  return `${elName} ${glyph.movementMode === "STATIONARY" ? "Ward" : "Bolt"}`;
}
var MultiplayerRoomManager = class {
  constructor() {
    this.rooms = /* @__PURE__ */ new Map();
    this.tickets = /* @__PURE__ */ new Map();
    this.ipRoomCreateLog = /* @__PURE__ */ new Map();
    this.tickInterval = setInterval(() => {
      this.tickRooms();
    }, 100);
  }
  destroy() {
    clearInterval(this.tickInterval);
  }
  generateRoomCode() {
    for (let attempt = 0; attempt < 30; attempt++) {
      let code = "";
      for (let i = 0; i < 6; i++) {
        code += ROOM_CODE_CHARS[crypto.randomInt(ROOM_CODE_CHARS.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return crypto.randomBytes(3).toString("hex").toUpperCase();
  }
  issueTicket(roomCode, seat, seatId) {
    const token = crypto.randomBytes(24).toString("base64url");
    this.tickets.set(token, {
      roomCode,
      seat,
      seatId,
      expiresAt: Date.now() + 45e3
    });
    return token;
  }
  consumeTicket(ticket) {
    const entry = this.tickets.get(ticket);
    if (!entry) return null;
    this.tickets.delete(ticket);
    if (Date.now() > entry.expiresAt) return null;
    return entry;
  }
  checkCreateRateLimit(ip) {
    const now = Date.now();
    const history = (this.ipRoomCreateLog.get(ip) ?? []).filter((t) => now - t < 6e4);
    if (history.length >= 12) return false;
    history.push(now);
    this.ipRoomCreateLog.set(ip, history);
    return true;
  }
  listPublicRooms() {
    const list = [];
    for (const room of this.rooms.values()) {
      if (room.status !== "waiting" || room.settings.privacy !== "public") continue;
      const host = room.seats[0];
      if (!host) continue;
      const count = (room.seats[0] ? 1 : 0) + (room.seats[1] ? 1 : 0);
      if (count >= 2) continue;
      list.push({
        code: room.code,
        hostNickname: host.nickname,
        playerCount: count,
        maxPlayers: 2,
        maxHp: room.settings.maxHp,
        castTimeSec: room.settings.castTimeSec,
        counterTimeSec: room.settings.counterTimeSec,
        createdAt: room.createdAt
      });
    }
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }
  createRoom(params) {
    if (!this.checkCreateRateLimit(params.clientIp)) {
      return { ok: false, error: "Too many rooms created recently. Wait a moment.", statusCode: 429 };
    }
    if (this.rooms.size >= MAX_ACTIVE_ROOMS) {
      return { ok: false, error: "Server room capacity reached. Try again shortly.", statusCode: 503 };
    }
    const code = this.generateRoomCode();
    const nickname = sanitizeNicknameServer(params.nickname);
    const uid = typeof params.uid === "string" && params.uid.length <= 128 ? params.uid : null;
    const seatId = crypto.randomBytes(16).toString("hex");
    const now = Date.now();
    const hostSeat = {
      seat: 0,
      seatId,
      nickname,
      uid,
      isHost: true,
      ready: true,
      connected: false,
      socket: null,
      lastPongAt: now,
      lastDraftEvalAt: 0,
      lastActionAt: now
    };
    const room = {
      code,
      status: "waiting",
      settings: normalizeSettings(DEFAULT_LOBBY_SETTINGS, params.settings),
      seats: [hostSeat, null],
      match: null,
      disconnectPause: null,
      createdAt: now,
      lastActivityAt: now
    };
    this.rooms.set(code, room);
    const sessionToken = signSession({
      roomCode: code,
      seat: 0,
      seatId,
      nickname,
      uid,
      iat: now
    });
    const wsTicket = this.issueTicket(code, 0, seatId);
    return {
      ok: true,
      snapshot: this.buildSnapshot(room, 0),
      sessionToken,
      wsTicket
    };
  }
  joinRoom(params) {
    const code = sanitizeRoomCode(params.code);
    if (code.length !== 6) {
      return { ok: false, error: "Enter a valid 6-character room code.", statusCode: 400 };
    }
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: "Room not found or already closed.", statusCode: 404 };
    }
    if (params.existingSession && params.existingSession.roomCode === code) {
      const existingSeat = room.seats[params.existingSession.seat];
      if (existingSeat && existingSeat.seatId === params.existingSession.seatId) {
        const wsTicket2 = this.issueTicket(code, existingSeat.seat, existingSeat.seatId);
        const refreshed = signSession({
          roomCode: code,
          seat: existingSeat.seat,
          seatId: existingSeat.seatId,
          nickname: existingSeat.nickname,
          uid: existingSeat.uid,
          iat: Date.now()
        });
        return {
          ok: true,
          snapshot: this.buildSnapshot(room, existingSeat.seat),
          sessionToken: refreshed,
          wsTicket: wsTicket2
        };
      }
    }
    if (room.status !== "waiting") {
      return { ok: false, error: "This match is already underway.", statusCode: 409 };
    }
    if (room.seats[1]) {
      return { ok: false, error: "This room is full (2/2 players).", statusCode: 409 };
    }
    const nickname = sanitizeNicknameServer(params.nickname);
    const uid = typeof params.uid === "string" && params.uid.length <= 128 ? params.uid : null;
    const seatId = crypto.randomBytes(16).toString("hex");
    const now = Date.now();
    const guestSeat = {
      seat: 1,
      seatId,
      nickname,
      uid,
      isHost: false,
      ready: false,
      connected: false,
      socket: null,
      lastPongAt: now,
      lastDraftEvalAt: 0,
      lastActionAt: now
    };
    room.seats[1] = guestSeat;
    room.lastActivityAt = now;
    this.broadcastRoomState(room);
    const sessionToken = signSession({
      roomCode: code,
      seat: 1,
      seatId,
      nickname,
      uid,
      iat: now
    });
    const wsTicket = this.issueTicket(code, 1, seatId);
    return {
      ok: true,
      snapshot: this.buildSnapshot(room, 1),
      sessionToken,
      wsTicket
    };
  }
  resumeSession(session) {
    if (!session) return { ok: false, error: "No active session." };
    const room = this.rooms.get(session.roomCode);
    if (!room) return { ok: false, error: "Room no longer exists." };
    const seat = room.seats[session.seat];
    if (!seat || seat.seatId !== session.seatId) {
      return { ok: false, error: "Seat no longer belongs to this session." };
    }
    const wsTicket = this.issueTicket(room.code, seat.seat, seat.seatId);
    return {
      ok: true,
      snapshot: this.buildSnapshot(room, seat.seat),
      wsTicket
    };
  }
  leaveBySession(session) {
    if (!session) return;
    const room = this.rooms.get(session.roomCode);
    if (!room) return;
    const seat = room.seats[session.seat];
    if (!seat || seat.seatId !== session.seatId) return;
    this.handlePlayerLeave(room, seat.seat);
  }
  attachSocket(ticket, ws) {
    const room = this.rooms.get(ticket.roomCode);
    if (!room) return false;
    const seat = room.seats[ticket.seat];
    if (!seat || seat.seatId !== ticket.seatId) return false;
    if (seat.socket && seat.socket !== ws) {
      try {
        seat.socket.terminate();
      } catch {
      }
    }
    const wasDisconnectedInPause = room.status === "paused-disconnect" && room.disconnectPause?.disconnectedSeat === seat.seat;
    seat.socket = ws;
    seat.connected = true;
    seat.lastPongAt = Date.now();
    room.lastActivityAt = Date.now();
    ws.on("message", (raw) => {
      try {
        const text = typeof raw === "string" ? raw : raw.toString("utf8");
        if (text.length > 26e4) return;
        const msg = JSON.parse(text);
        void this.handleWsMessage(room, seat, msg);
      } catch {
      }
    });
    ws.on("close", () => {
      if (seat.socket === ws) {
        this.handleSocketDrop(room, seat);
      }
    });
    if (wasDisconnectedInPause) {
      room.status = "in-match";
      room.disconnectPause = null;
      if (room.match) {
        room.match.playbackHoldUntil = Date.now() + 900;
      }
      for (const s of room.seats) {
        if (!s || !s.socket) continue;
        this.send(s.socket, {
          type: "room:reconnected",
          reconnectedSeat: seat.seat,
          reconnectedName: seat.nickname,
          snapshot: this.buildSnapshot(room, s.seat)
        });
      }
    } else {
      this.broadcastRoomState(room);
    }
    return true;
  }
  send(ws, msg) {
    if (!ws || ws.readyState !== 1) return;
    try {
      ws.send(JSON.stringify(msg));
    } catch {
    }
  }
  broadcastRoomState(room) {
    for (const s of room.seats) {
      if (!s || !s.socket) continue;
      this.send(s.socket, {
        type: "room:state",
        snapshot: this.buildSnapshot(room, s.seat)
      });
    }
  }
  buildSnapshot(room, mySeat) {
    const seats = [
      room.seats[0] ? {
        seat: 0,
        nickname: room.seats[0].nickname,
        uid: room.seats[0].uid,
        isHost: true,
        ready: room.seats[0].ready,
        connected: room.seats[0].connected
      } : null,
      room.seats[1] ? {
        seat: 1,
        nickname: room.seats[1].nickname,
        uid: room.seats[1].uid,
        isHost: false,
        ready: room.seats[1].ready,
        connected: room.seats[1].connected
      } : null
    ];
    const matchSnap = room.match ? {
      phase: room.match.phase,
      turnNumber: room.match.turnNumber,
      activePlayer: room.match.activePlayer,
      drawingSeat: room.match.drawingSeat,
      reactingSeat: room.match.reactingSeat,
      timerRemainingMs: Math.max(0, Math.round(room.match.timerRemainingMs)),
      timerTotalMs: room.match.timerTotalMs,
      fighters: [
        { ...room.match.fighters[0] },
        { ...room.match.fighters[1] }
      ],
      pendingIncoming: room.match.pendingIncoming,
      opponentDraft: { ...room.match.opponentDraft },
      winnerSeat: room.match.winnerSeat,
      winReason: room.match.winReason
    } : null;
    return {
      code: room.code,
      status: room.status,
      settings: { ...room.settings },
      seats,
      mySeat,
      match: matchSnap,
      disconnectPause: room.disconnectPause ? { ...room.disconnectPause } : null
    };
  }
  handleSocketDrop(room, seat) {
    seat.connected = false;
    seat.socket = null;
    room.lastActivityAt = Date.now();
    if (room.status === "in-match" && room.match && room.match.phase !== "victory") {
      const otherSeat = room.seats[seat.seat === 0 ? 1 : 0];
      room.status = "paused-disconnect";
      room.disconnectPause = {
        disconnectedSeat: seat.seat,
        disconnectedName: seat.nickname,
        pausedAt: Date.now(),
        graceRemainingMs: DISCONNECT_GRACE_MS,
        graceTotalMs: DISCONNECT_GRACE_MS,
        canClaimForfeit: false,
        waitingExtended: false
      };
      if (otherSeat?.socket) {
        this.send(otherSeat.socket, {
          type: "room:disconnect-pause",
          pause: { ...room.disconnectPause },
          snapshot: this.buildSnapshot(room, otherSeat.seat)
        });
      }
      return;
    }
    this.broadcastRoomState(room);
  }
  handlePlayerLeave(room, leavingSeat) {
    const leaving = room.seats[leavingSeat];
    const otherSeatIdx = leavingSeat === 0 ? 1 : 0;
    const other = room.seats[otherSeatIdx];
    if (leaving?.socket) {
      try {
        leaving.socket.close(1e3, "Left room");
      } catch {
      }
      leaving.socket = null;
    }
    if ((room.status === "in-match" || room.status === "paused-disconnect") && room.match && room.match.phase !== "victory") {
      room.match.phase = "victory";
      room.match.winnerSeat = otherSeatIdx;
      room.match.winReason = "forfeit";
      room.match.drawingSeat = null;
      room.match.reactingSeat = null;
      room.status = "finished";
      room.disconnectPause = null;
      if (other?.socket) {
        this.send(other.socket, {
          type: "room:notice",
          notice: {
            level: "info",
            message: `${leaving?.nickname ?? "Opponent"} left the duel \u2014 you win by forfeit!`
          }
        });
        this.send(other.socket, {
          type: "room:state",
          snapshot: this.buildSnapshot(room, other.seat)
        });
      }
      room.seats[leavingSeat] = null;
      return;
    }
    if (leavingSeat === 0) {
      if (other?.socket) {
        this.send(other.socket, {
          type: "room:closed",
          reason: "Host closed the lobby."
        });
      }
      this.rooms.delete(room.code);
      return;
    }
    room.seats[1] = null;
    if (room.status === "finished") {
      if (!room.seats[0]) {
        this.rooms.delete(room.code);
        return;
      }
    }
    this.broadcastRoomState(room);
  }
  async handleWsMessage(room, seat, msg) {
    const now = Date.now();
    seat.lastPongAt = now;
    room.lastActivityAt = now;
    if (msg.type === "ping") {
      this.send(seat.socket, { type: "pong", serverTime: now });
      return;
    }
    if (msg.type === "lobby:leave") {
      this.handlePlayerLeave(room, seat.seat);
      return;
    }
    if (msg.type === "lobby:update-settings") {
      if (!seat.isHost || room.status !== "waiting") return;
      if (now - seat.lastActionAt < 120) return;
      seat.lastActionAt = now;
      room.settings = normalizeSettings(room.settings, msg.settings);
      if (room.seats[1]) {
        room.seats[1].ready = false;
      }
      this.broadcastRoomState(room);
      return;
    }
    if (msg.type === "lobby:set-ready") {
      if (seat.isHost || room.status !== "waiting") return;
      seat.ready = Boolean(msg.ready);
      this.broadcastRoomState(room);
      return;
    }
    if (msg.type === "lobby:kick-guest") {
      if (!seat.isHost || room.status !== "waiting") return;
      const guest = room.seats[1];
      if (!guest) return;
      if (guest.socket) {
        this.send(guest.socket, { type: "room:kicked", reason: "Removed by host." });
        try {
          guest.socket.close(1e3, "Kicked");
        } catch {
        }
      }
      room.seats[1] = null;
      this.broadcastRoomState(room);
      return;
    }
    if (msg.type === "lobby:start-match") {
      if (!seat.isHost || room.status !== "waiting") return;
      const guest = room.seats[1];
      if (!guest) {
        this.send(seat.socket, {
          type: "room:notice",
          notice: { level: "warning", message: "Waiting for a Challenger to join." }
        });
        return;
      }
      if (!guest.ready) {
        this.send(seat.socket, {
          type: "room:notice",
          notice: { level: "warning", message: `${guest.nickname} is not ready yet.` }
        });
        return;
      }
      this.startMatch(room);
      return;
    }
    if (msg.type === "match:rematch") {
      if (room.status !== "finished") return;
      if (!room.seats[0] || !room.seats[1]) {
        this.send(seat.socket, {
          type: "room:notice",
          notice: { level: "warning", message: "Opponent has already left the room." }
        });
        return;
      }
      room.status = "waiting";
      room.match = null;
      room.disconnectPause = null;
      room.seats[0].ready = true;
      room.seats[1].ready = false;
      this.broadcastRoomState(room);
      return;
    }
    if (msg.type === "match:keep-waiting") {
      if (room.status === "paused-disconnect" && room.disconnectPause && room.disconnectPause.disconnectedSeat !== seat.seat) {
        room.disconnectPause.waitingExtended = true;
        this.broadcastRoomState(room);
      }
      return;
    }
    if (msg.type === "match:forfeit-claim") {
      if (room.status === "paused-disconnect" && room.disconnectPause && room.disconnectPause.disconnectedSeat !== seat.seat && room.disconnectPause.canClaimForfeit && room.match) {
        room.match.phase = "victory";
        room.match.winnerSeat = seat.seat;
        room.match.winReason = "forfeit";
        room.match.drawingSeat = null;
        room.match.reactingSeat = null;
        room.status = "finished";
        room.disconnectPause = null;
        this.broadcastRoomState(room);
      }
      return;
    }
    if (!room.match || room.status !== "in-match") return;
    const match = room.match;
    if (msg.type === "match:draft-progress") {
      if (match.drawingSeat !== seat.seat) return;
      if (match.phase !== "draw" && match.phase !== "counter-draw") return;
      const check = validateAndSanitizeStrokes(msg.strokes, {
        allowEmpty: true,
        checkKinematics: false
      });
      if (!check.ok) return;
      const mode = msg.movementMode === "STATIONARY" ? "STATIONARY" : "PROJECTILE";
      match.privateDraftStrokes = check.sanitizedStrokes;
      match.privateDraftMode = mode;
      if (now - seat.lastDraftEvalAt < DRAFT_THROTTLE_MS && check.sanitizedStrokes.length > 0) {
        return;
      }
      seat.lastDraftEvalAt = now;
      let stabilityPercent = 0;
      if (check.sanitizedStrokes.length > 0) {
        const raw = await serverGlyphRecognizer.readStrokes(check.sanitizedStrokes);
        const ingested = ingestReading(raw);
        const glyph = resolveGlyph(ingested, mode);
        stabilityPercent = glyph.stability.totalPercent;
      }
      const draft = {
        seat: seat.seat,
        stabilityPercent,
        hasInk: check.sanitizedStrokes.length > 0,
        movementMode: mode,
        strokeCount: check.sanitizedStrokes.length
      };
      match.opponentDraft = draft;
      const opp = room.seats[seat.seat === 0 ? 1 : 0];
      if (opp?.socket) {
        this.send(opp.socket, { type: "room:draft-update", draft });
      }
      return;
    }
    if (msg.type === "match:submit-cast") {
      if (match.drawingSeat !== seat.seat) return;
      if (match.phase !== "draw" && match.phase !== "counter-draw") return;
      if (match.resolvingCast) return;
      const mode = msg.movementMode === "STATIONARY" ? "STATIONARY" : "PROJECTILE";
      await this.resolveSubmittedCast(room, seat, msg.strokes, mode, false);
      return;
    }
    if (msg.type === "match:reaction-choice") {
      if (match.phase !== "reaction-window" || match.reactingSeat !== seat.seat) return;
      if (!match.pendingIncoming) return;
      if (msg.choice === "counter") {
        const defender = match.fighters[seat.seat];
        const totalMs = Math.max(4e3, room.settings.counterTimeSec * 1e3);
        match.phase = "counter-draw";
        match.drawingSeat = seat.seat;
        match.reactingSeat = null;
        match.timerTotalMs = totalMs;
        match.timerRemainingMs = totalMs;
        match.privateDraftStrokes = [];
        match.privateDraftMode = "PROJECTILE";
        match.opponentDraft = {
          seat: seat.seat,
          stabilityPercent: 0,
          hasInk: false,
          movementMode: "PROJECTILE",
          strokeCount: 0
        };
        this.broadcastRoomState(room);
        void defender;
      } else {
        this.resolveTakeHit(room);
      }
    }
  }
  startMatch(room) {
    const p0 = room.seats[0];
    const p1 = room.seats[1];
    const totalMs = room.settings.castTimeSec * 1e3;
    room.status = "in-match";
    room.disconnectPause = null;
    room.match = {
      phase: "draw",
      turnNumber: 1,
      activePlayer: 0,
      drawingSeat: 0,
      reactingSeat: null,
      timerRemainingMs: totalMs,
      timerTotalMs: totalMs,
      playbackHoldUntil: Date.now() + 600,
      fighters: [
        makeFighter(0, p0.nickname, room.settings.maxHp),
        makeFighter(1, p1.nickname, room.settings.maxHp)
      ],
      pendingIncoming: null,
      opponentDraft: {
        seat: 0,
        stabilityPercent: 0,
        hasInk: false,
        movementMode: "PROJECTILE",
        strokeCount: 0
      },
      privateDraftStrokes: [],
      privateDraftMode: "PROJECTILE",
      winnerSeat: null,
      winReason: null,
      eventSeq: 0,
      resolvingCast: false
    };
    this.broadcastRoomState(room);
  }
  advanceTurn(room, nextActive, holdMs = 3400) {
    const match = room.match;
    if (!match) return;
    if (match.fighters[0].hp <= 0 || match.fighters[1].hp <= 0) {
      match.phase = "victory";
      match.winnerSeat = match.fighters[0].hp <= 0 ? 1 : 0;
      match.winReason = "ko";
      match.drawingSeat = null;
      match.reactingSeat = null;
      match.pendingIncoming = null;
      room.status = "finished";
      return;
    }
    const nextFighter = match.fighters[nextActive];
    if (nextFighter.standingWall) {
      nextFighter.standingWall.turnsLeft -= 1;
      if (nextFighter.standingWall.turnsLeft <= 0) {
        nextFighter.standingWall = null;
      }
    }
    const stunDeduction = nextFighter.stunSec;
    nextFighter.stunSec = 0;
    const effectiveSec = Math.max(4, room.settings.castTimeSec - stunDeduction);
    const totalMs = Math.round(effectiveSec * 1e3);
    match.turnNumber += 1;
    match.activePlayer = nextActive;
    match.phase = "draw";
    match.drawingSeat = nextActive;
    match.reactingSeat = null;
    match.pendingIncoming = null;
    match.timerTotalMs = totalMs;
    match.timerRemainingMs = totalMs;
    match.playbackHoldUntil = Date.now() + holdMs;
    match.privateDraftStrokes = [];
    match.privateDraftMode = "PROJECTILE";
    match.opponentDraft = {
      seat: nextActive,
      stabilityPercent: 0,
      hasInk: false,
      movementMode: "PROJECTILE",
      strokeCount: 0
    };
  }
  async resolveSubmittedCast(room, seat, rawStrokes, movementMode, timedOut) {
    const match = room.match;
    if (!match) return;
    match.resolvingCast = true;
    try {
      const check = validateAndSanitizeStrokes(rawStrokes, {
        allowEmpty: true,
        checkKinematics: !timedOut
      });
      const isCounter = match.phase === "counter-draw";
      const casterSeat = seat.seat;
      const oppSeat = casterSeat === 0 ? 1 : 0;
      if (!check.ok) {
        this.send(seat.socket, {
          type: "room:notice",
          notice: { level: "error", message: check.reason ?? "Cast rejected by anti-cheat." }
        });
        if (!timedOut) return;
      }
      const strokes = check.ok ? check.sanitizedStrokes : [];
      const raw = await serverGlyphRecognizer.readStrokes(strokes);
      const ingested = ingestReading(raw);
      let glyph = resolveGlyph(ingested, movementMode);
      let salvageNote = null;
      if (timedOut && !glyph.solid) {
        const salvaged = salvageGlyphOnTimeout(ingested, movementMode);
        glyph = salvaged.salvagedGlyph;
        if (salvaged.deductedSlots.length > 0 && glyph.solid) {
          salvageNote = `Time up \u2014 salvaged ${glyph.stability.totalPercent}% stability after trimming ${salvaged.deductedSlots.map((d) => d.slot).join(", ")}.`;
        }
      }
      if (!timedOut && !glyph.solid) {
        const msg = glyph.blockingErrors[0]?.userMessage ?? "Glyph is not solid yet \u2014 fix blocking errors before casting.";
        this.send(seat.socket, {
          type: "room:notice",
          notice: { level: "warning", message: msg }
        });
        return;
      }
      match.eventSeq += 1;
      const seq = match.eventSeq;
      const spellTitle = buildSpellTitle(glyph);
      if (!glyph.solid || !glyph.element) {
        let directDamageToSeat = null;
        let directDamageAmount = 0;
        let directElement = null;
        let directStunSec = 0;
        const incomingForEvent = isCounter ? match.pendingIncoming?.contender ?? null : null;
        if (isCounter && match.pendingIncoming) {
          const inc = match.pendingIncoming.contender;
          const dmg = Math.max(1, Math.round(inc.hitDamage));
          match.fighters[casterSeat].hp = Math.max(0, match.fighters[casterSeat].hp - dmg);
          const stun = computeElementStunPenaltySec(inc.element, inc.stage1Blueprint.lifetimeTicks, {
            castTimeSec: room.settings.castTimeSec
          });
          if (stun > 0) match.fighters[casterSeat].stunSec += stun;
          directDamageToSeat = casterSeat;
          directDamageAmount = dmg;
          directElement = inc.element;
          directStunSec = stun;
          this.advanceTurn(room, casterSeat, 3200);
        } else {
          this.advanceTurn(room, oppSeat, 2400);
        }
        this.broadcastCastReveal(room, {
          seq,
          casterSeat,
          casterName: seat.nickname,
          isCounter,
          strokes,
          movementMode,
          spellTitle: "Fizzled Glyph",
          element: null,
          firstForm: null,
          lastForm: null,
          stabilityPercent: 0,
          solid: false,
          succeeded: false,
          roll: 100,
          requiredStability: 0,
          timedOut,
          salvageNote: timedOut ? "Time expired without a valid Element core." : null,
          rejectReason: null,
          contender: null,
          clash: null,
          incomingContender: incomingForEvent,
          directDamageToSeat,
          directDamageAmount,
          directElement,
          directBoosted: false,
          directStunSec,
          backlashSeat: null,
          backlashAmount: 0,
          opensReactionWindow: false,
          snapshot: this.buildSnapshot(room, casterSeat)
        });
        return;
      }
      const requiredStability = glyph.stability.totalPercent;
      const roll = crypto.randomInt(1001) / 10;
      const succeeded = roll <= requiredStability;
      if (!succeeded) {
        let directDamageToSeat = null;
        let directDamageAmount = 0;
        let directElement = null;
        let directStunSec = 0;
        const incomingForEvent = isCounter ? match.pendingIncoming?.contender ?? null : null;
        if (isCounter && match.pendingIncoming) {
          const inc = match.pendingIncoming.contender;
          const dmg = Math.max(1, Math.round(inc.hitDamage));
          match.fighters[casterSeat].hp = Math.max(0, match.fighters[casterSeat].hp - dmg);
          const stun = computeElementStunPenaltySec(inc.element, inc.stage1Blueprint.lifetimeTicks, {
            castTimeSec: room.settings.castTimeSec
          });
          if (stun > 0) match.fighters[casterSeat].stunSec += stun;
          directDamageToSeat = casterSeat;
          directDamageAmount = dmg;
          directElement = inc.element;
          directStunSec = stun;
          this.advanceTurn(room, casterSeat, 3400);
        } else {
          this.advanceTurn(room, oppSeat, 2600);
        }
        this.broadcastCastReveal(room, {
          seq,
          casterSeat,
          casterName: seat.nickname,
          isCounter,
          strokes,
          movementMode,
          spellTitle,
          element: glyph.element,
          firstForm: glyph.forms.first,
          lastForm: glyph.forms.last,
          stabilityPercent: requiredStability,
          solid: true,
          succeeded: false,
          roll,
          requiredStability,
          timedOut,
          salvageNote,
          rejectReason: null,
          contender: null,
          clash: null,
          incomingContender: incomingForEvent,
          directDamageToSeat,
          directDamageAmount,
          directElement,
          directBoosted: false,
          directStunSec,
          backlashSeat: null,
          backlashAmount: 0,
          opensReactionWindow: false,
          snapshot: this.buildSnapshot(room, casterSeat)
        });
        return;
      }
      const basis = createSideViewBasis(casterSeat === 0 ? 1 : -1);
      const casterOrigin = { x: casterSeat === 0 ? 180 : 720, y: 240, z: 0 };
      const targetOrigin = { x: casterSeat === 0 ? 720 : 180, y: 240, z: 0 };
      const assembly = assemblePhenomenon(glyph, casterOrigin, targetOrigin, basis);
      if (!assembly) return;
      const contender = buildClashContender(casterSeat, seat.nickname, glyph, assembly);
      const casterFighter = match.fighters[casterSeat];
      const oppFighter = match.fighters[oppSeat];
      if (isCounter && match.pendingIncoming) {
        const incoming = match.pendingIncoming.contender;
        const clash = resolvePhenomenonClash(incoming, contender);
        const res = this.applyClashOutcome(room, incoming, contender, clash);
        this.advanceTurn(room, casterSeat, 4200);
        this.broadcastCastReveal(room, {
          seq,
          casterSeat,
          casterName: seat.nickname,
          isCounter: true,
          strokes,
          movementMode,
          spellTitle: contender.spellName,
          element: contender.element,
          firstForm: glyph.forms.first,
          lastForm: glyph.forms.last,
          stabilityPercent: requiredStability,
          solid: true,
          succeeded: true,
          roll,
          requiredStability,
          timedOut,
          salvageNote,
          rejectReason: null,
          contender,
          clash,
          incomingContender: incoming,
          directDamageToSeat: res.directDamageToSeat,
          directDamageAmount: res.directDamageAmount,
          directElement: res.directElement,
          directBoosted: res.directBoosted,
          directStunSec: res.directStunSec,
          backlashSeat: res.backlashSeat,
          backlashAmount: res.backlashAmount,
          opensReactionWindow: false,
          snapshot: this.buildSnapshot(room, casterSeat)
        });
        return;
      }
      if (contender.mode === "STATIONARY") {
        let backlashSeat = null;
        let backlashAmount = 0;
        casterFighter.wallStreak += 1;
        let effWallStrength = contender.wallStrength;
        if (casterFighter.wallStreak === 2) {
          effWallStrength = Math.max(10, Math.round(effWallStrength * 0.75));
        } else if (casterFighter.wallStreak >= 3) {
          backlashSeat = casterSeat;
          backlashAmount = 10;
          casterFighter.hp = Math.max(0, casterFighter.hp - 10);
          casterFighter.wallStreak = 0;
        }
        const wallContender = {
          ...contender,
          wallStrength: effWallStrength
        };
        casterFighter.standingWall = {
          element: contender.element,
          form: contender.stage1Form,
          spellName: contender.spellName,
          hp: effWallStrength,
          maxHp: effWallStrength,
          turnsLeft: 2,
          contender: wallContender
        };
        this.advanceTurn(room, oppSeat, 3e3);
        this.broadcastCastReveal(room, {
          seq,
          casterSeat,
          casterName: seat.nickname,
          isCounter: false,
          strokes,
          movementMode,
          spellTitle: contender.spellName,
          element: contender.element,
          firstForm: glyph.forms.first,
          lastForm: glyph.forms.last,
          stabilityPercent: requiredStability,
          solid: true,
          succeeded: true,
          roll,
          requiredStability,
          timedOut,
          salvageNote,
          rejectReason: null,
          contender: wallContender,
          clash: null,
          incomingContender: null,
          directDamageToSeat: null,
          directDamageAmount: 0,
          directElement: null,
          directBoosted: false,
          directStunSec: 0,
          backlashSeat,
          backlashAmount,
          opensReactionWindow: false,
          snapshot: this.buildSnapshot(room, casterSeat)
        });
        return;
      }
      casterFighter.wallStreak = 0;
      match.pendingIncoming = {
        attackerId: casterSeat,
        contender,
        castTimeSec: room.settings.castTimeSec
      };
      const reactMs = room.settings.reactionWindowSec * 1e3;
      match.phase = "reaction-window";
      match.drawingSeat = null;
      match.reactingSeat = oppSeat;
      match.timerTotalMs = reactMs;
      match.timerRemainingMs = reactMs;
      match.playbackHoldUntil = Date.now() + 2600;
      this.broadcastCastReveal(room, {
        seq,
        casterSeat,
        casterName: seat.nickname,
        isCounter: false,
        strokes,
        movementMode,
        spellTitle: contender.spellName,
        element: contender.element,
        firstForm: glyph.forms.first,
        lastForm: glyph.forms.last,
        stabilityPercent: requiredStability,
        solid: true,
        succeeded: true,
        roll,
        requiredStability,
        timedOut,
        salvageNote,
        rejectReason: null,
        contender,
        clash: null,
        incomingContender: null,
        directDamageToSeat: null,
        directDamageAmount: 0,
        directElement: null,
        directBoosted: false,
        directStunSec: 0,
        backlashSeat: null,
        backlashAmount: 0,
        opensReactionWindow: true,
        snapshot: this.buildSnapshot(room, casterSeat)
      });
    } finally {
      if (room.match) {
        room.match.resolvingCast = false;
      }
    }
  }
  resolveTakeHit(room) {
    const match = room.match;
    if (!match || !match.pendingIncoming) return;
    const incoming = match.pendingIncoming.contender;
    const attackerSeat = match.pendingIncoming.attackerId;
    const defenderSeat = attackerSeat === 0 ? 1 : 0;
    const defender = match.fighters[defenderSeat];
    match.eventSeq += 1;
    const seq = match.eventSeq;
    let damage = 0;
    let stunSec = 0;
    let blockedByWall = false;
    let clash = null;
    if (defender.standingWall) {
      clash = resolvePhenomenonClash(incoming, defender.standingWall.contender, {
        standingWallSingleBlock: true
      });
      defender.standingWall = null;
      if (clash.outcome === "COUNTER_WALL_NULLIFY") {
        blockedByWall = true;
        damage = 0;
        stunSec = 0;
      } else {
        damage = Math.max(1, Math.round(incoming.hitDamage * clash.damageMultiplier));
        defender.hp = Math.max(0, defender.hp - damage);
        stunSec = computeElementStunPenaltySec(
          incoming.element,
          incoming.stage1Blueprint.lifetimeTicks,
          { boosted: clash.powerSurgeApplied, castTimeSec: room.settings.castTimeSec }
        );
        if (stunSec > 0) defender.stunSec += stunSec;
      }
    } else {
      damage = Math.max(1, Math.round(incoming.hitDamage));
      defender.hp = Math.max(0, defender.hp - damage);
      stunSec = computeElementStunPenaltySec(
        incoming.element,
        incoming.stage1Blueprint.lifetimeTicks,
        { castTimeSec: room.settings.castTimeSec }
      );
      if (stunSec > 0) defender.stunSec += stunSec;
    }
    this.advanceTurn(room, defenderSeat, 3e3);
    for (const s of room.seats) {
      if (!s?.socket) continue;
      const ev = {
        seq,
        attackerSeat,
        defenderSeat,
        contender: incoming,
        damage,
        stunSec,
        blockedByWall,
        clash,
        snapshot: this.buildSnapshot(room, s.seat)
      };
      this.send(s.socket, { type: "match:direct-hit", event: ev });
    }
  }
  applyClashOutcome(room, incoming, counter, clash) {
    const match = room.match;
    const incSeat = incoming.casterId;
    const ctrSeat = counter.casterId;
    let directDamageToSeat = null;
    let directDamageAmount = 0;
    let directElement = null;
    let directBoosted = false;
    let directStunSec = 0;
    let backlashSeat = null;
    let backlashAmount = 0;
    if (clash.outcome === "INCOMING_OVERPOWER" || clash.outcome === "INCOMING_BREACH") {
      const dmg = Math.max(1, Math.round(incoming.hitDamage * clash.damageMultiplier));
      match.fighters[ctrSeat].hp = Math.max(0, match.fighters[ctrSeat].hp - dmg);
      const stun = computeElementStunPenaltySec(
        incoming.element,
        incoming.stage1Blueprint.lifetimeTicks,
        { boosted: clash.powerSurgeApplied, castTimeSec: room.settings.castTimeSec }
      );
      if (stun > 0) match.fighters[ctrSeat].stunSec += stun;
      directDamageToSeat = ctrSeat;
      directDamageAmount = dmg;
      directElement = incoming.element;
      directBoosted = clash.powerSurgeApplied;
      directStunSec = stun;
    } else if (clash.outcome === "COUNTER_OVERPOWER" || clash.outcome === "COUNTER_BREACH") {
      const dmg = Math.max(1, Math.round(counter.hitDamage * clash.damageMultiplier));
      match.fighters[incSeat].hp = Math.max(0, match.fighters[incSeat].hp - dmg);
      const stun = computeElementStunPenaltySec(
        counter.element,
        counter.stage1Blueprint.lifetimeTicks,
        { boosted: clash.powerSurgeApplied, castTimeSec: room.settings.castTimeSec }
      );
      if (stun > 0) match.fighters[incSeat].stunSec += stun;
      directDamageToSeat = incSeat;
      directDamageAmount = dmg;
      directElement = counter.element;
      directBoosted = clash.powerSurgeApplied;
      directStunSec = stun;
    } else if (clash.outcome === "COUNTER_WALL_NULLIFY" && clash.survivingCounterWallHp > 0) {
      match.fighters[ctrSeat].standingWall = {
        element: counter.element,
        form: counter.stage1Form,
        spellName: counter.spellName,
        hp: clash.survivingCounterWallHp,
        maxHp: counter.wallStrength,
        turnsLeft: 2,
        contender: { ...counter, wallStrength: clash.survivingCounterWallHp }
      };
    } else if (clash.outcome === "DUAL_WALL_OVERLOAD" && clash.wallRecoilDamage) {
      backlashAmount = clash.wallRecoilDamage;
      if (clash.wallRecoilTarget === "both") {
        backlashSeat = "both";
        match.fighters[0].hp = Math.max(0, match.fighters[0].hp - clash.wallRecoilDamage);
        match.fighters[1].hp = Math.max(0, match.fighters[1].hp - clash.wallRecoilDamage);
      } else if (clash.wallRecoilTarget === "incoming") {
        backlashSeat = incSeat;
        match.fighters[incSeat].hp = Math.max(
          0,
          match.fighters[incSeat].hp - clash.wallRecoilDamage
        );
      } else if (clash.wallRecoilTarget === "counter") {
        backlashSeat = ctrSeat;
        match.fighters[ctrSeat].hp = Math.max(
          0,
          match.fighters[ctrSeat].hp - clash.wallRecoilDamage
        );
      }
    }
    return {
      directDamageToSeat,
      directDamageAmount,
      directElement,
      directBoosted,
      directStunSec,
      backlashSeat,
      backlashAmount
    };
  }
  broadcastCastReveal(room, baseEvent) {
    for (const s of room.seats) {
      if (!s?.socket) continue;
      this.send(s.socket, {
        type: "match:cast-reveal",
        event: {
          ...baseEvent,
          snapshot: this.buildSnapshot(room, s.seat)
        }
      });
    }
  }
  tickRooms() {
    const now = Date.now();
    for (const [k, t] of this.tickets.entries()) {
      if (now > t.expiresAt) this.tickets.delete(k);
    }
    for (const [code, room] of this.rooms.entries()) {
      const anyConnected = Boolean(room.seats[0]?.connected || room.seats[1]?.connected);
      if (!anyConnected && now - room.lastActivityAt > ROOM_IDLE_TTL_MS) {
        this.rooms.delete(code);
        continue;
      }
      for (const s of room.seats) {
        if (s && s.connected && s.socket && now - s.lastPongAt > HEARTBEAT_TIMEOUT_MS) {
          try {
            s.socket.terminate();
          } catch {
          }
          this.handleSocketDrop(room, s);
        }
      }
      if (room.status === "paused-disconnect" && room.disconnectPause) {
        const prevSec = Math.ceil(room.disconnectPause.graceRemainingMs / 1e3);
        room.disconnectPause.graceRemainingMs = Math.max(
          0,
          room.disconnectPause.graceRemainingMs - 100
        );
        const nextSec = Math.ceil(room.disconnectPause.graceRemainingMs / 1e3);
        const justUnlocked = room.disconnectPause.graceRemainingMs === 0 && !room.disconnectPause.canClaimForfeit;
        if (justUnlocked) {
          room.disconnectPause.canClaimForfeit = true;
        }
        if (nextSec !== prevSec || justUnlocked) {
          for (const s of room.seats) {
            if (!s?.socket) continue;
            this.send(s.socket, {
              type: "room:disconnect-pause",
              pause: { ...room.disconnectPause },
              snapshot: this.buildSnapshot(room, s.seat)
            });
          }
        }
        continue;
      }
      if (room.status === "in-match" && room.match && room.match.phase !== "victory") {
        const match = room.match;
        if (now < match.playbackHoldUntil || match.resolvingCast) continue;
        const prevSec = Math.ceil(match.timerRemainingMs / 1e3);
        match.timerRemainingMs = Math.max(0, match.timerRemainingMs - 100);
        const nextSec = Math.ceil(match.timerRemainingMs / 1e3);
        if (nextSec !== prevSec && match.timerRemainingMs > 0) {
          for (const s of room.seats) {
            if (!s?.socket) continue;
            this.send(s.socket, {
              type: "room:timer-sync",
              phase: match.phase,
              timerRemainingMs: match.timerRemainingMs,
              timerTotalMs: match.timerTotalMs
            });
          }
        }
        if (match.timerRemainingMs === 0) {
          if (match.phase === "reaction-window") {
            this.resolveTakeHit(room);
          } else if ((match.phase === "draw" || match.phase === "counter-draw") && match.drawingSeat !== null) {
            const drawer = room.seats[match.drawingSeat];
            if (drawer) {
              void this.resolveSubmittedCast(
                room,
                drawer,
                match.privateDraftStrokes,
                match.privateDraftMode,
                true
              );
            }
          }
        }
      }
    }
  }
};
var roomManager = new MultiplayerRoomManager();

// server.ts
var PORT = Number(process.env.PORT || 3e3);
var SESSION_COOKIE_NAME = "gm_mp_session";
function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}
function getSessionFromReq(req) {
  const cookies = parseCookies(req.headers.cookie);
  return verifySessionToken(cookies[SESSION_COOKIE_NAME]);
}
function setSessionCookie(res, token) {
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=21600`
  );
}
function clearSessionCookie(res) {
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
  );
}
function getClientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) {
    return fwd.split(",")[0].trim();
  }
  return req.socket.remoteAddress || "127.0.0.1";
}
function requireSameOriginMutation(req, res, next) {
  const origin = req.headers.origin;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        res.status(403).json({ error: "Cross-origin mutation rejected." });
        return;
      }
    } catch {
      res.status(403).json({ error: "Invalid Origin header." });
      return;
    }
  }
  if (req.headers["x-requested-with"] !== "GlyphMania") {
    res.status(403).json({ error: "Missing required request header." });
    return;
  }
  next();
}
async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "256kb" }));
  app.get("/api/multiplayer/rooms", (_req, res) => {
    res.json({ rooms: roomManager.listPublicRooms() });
  });
  app.post("/api/multiplayer/create", requireSameOriginMutation, (req, res) => {
    const body = req.body ?? {};
    const result = roomManager.createRoom({
      nickname: body.nickname,
      uid: body.uid ?? null,
      settings: body.settings,
      clientIp: getClientIp(req)
    });
    if (!result.ok) {
      res.status(result.statusCode).json({ error: result.error });
      return;
    }
    setSessionCookie(res, result.sessionToken);
    res.json({
      snapshot: result.snapshot,
      wsTicket: result.wsTicket
    });
  });
  app.post("/api/multiplayer/join", requireSameOriginMutation, (req, res) => {
    const body = req.body ?? {};
    const existingSession = getSessionFromReq(req);
    const result = roomManager.joinRoom({
      code: body.code,
      nickname: body.nickname,
      uid: body.uid ?? null,
      existingSession
    });
    if (!result.ok) {
      res.status(result.statusCode).json({ error: result.error });
      return;
    }
    setSessionCookie(res, result.sessionToken);
    res.json({
      snapshot: result.snapshot,
      wsTicket: result.wsTicket
    });
  });
  app.post("/api/multiplayer/resume", requireSameOriginMutation, (req, res) => {
    const session = getSessionFromReq(req);
    const result = roomManager.resumeSession(session);
    if (!result.ok) {
      clearSessionCookie(res);
      res.status(404).json({ error: result.error });
      return;
    }
    res.json({
      snapshot: result.snapshot,
      wsTicket: result.wsTicket
    });
  });
  app.post("/api/multiplayer/leave", requireSameOriginMutation, (req, res) => {
    const session = getSessionFromReq(req);
    roomManager.leaveBySession(session);
    clearSessionCookie(res);
    res.json({ ok: true });
  });
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 3e5 });
  server.on("upgrade", (request, socket, head) => {
    try {
      const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
      if (url.pathname !== "/ws/multiplayer") {
        socket.destroy();
        return;
      }
      const ticketParam = url.searchParams.get("ticket");
      if (!ticketParam) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }
      const ticket = roomManager.consumeTicket(ticketParam);
      if (!ticket) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        const attached = roomManager.attachSocket(ticket, ws);
        if (!attached) {
          ws.close(1008, "Room unavailable");
        }
      });
    } catch {
      socket.destroy();
    }
  });
  const distDir = path2.resolve(process.cwd(), "dist");
  const hasDistBuild = fsSync.existsSync(path2.join(distDir, "index.html"));
  const useViteDev = process.env.NODE_ENV === "development" || process.env.NODE_ENV !== "production" && !hasDistBuild;
  if (useViteDev) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path2.join(distDir, "index.html"));
    });
  }
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`[GlyphMania] Server listening on http://0.0.0.0:${PORT}`);
    void serverGlyphRecognizer.init();
  });
}
void startServer();
