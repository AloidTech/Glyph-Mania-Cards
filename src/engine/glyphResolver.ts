import {
  BOTTOM_FORM_PAIR,
  CARDINAL_SLOTS,
  DIAGONAL_SLOTS,
  FORM_SPECS,
  MIN_SOLID_CONFIDENCE,
  SIGIL_BY_KEY,
  SLOT_DISPLAY_NAME,
  SLOT_ROLE,
  TOP_FORM_PAIR,
} from './sigilRegistry.ts';
import type {
  CardinalSlot,
  DiagonalSlot,
  EmissionPattern,
  FormKey,
  GlyphIssue,
  GlyphIssueCode,
  IngestedReading,
  IngestedSigil,
  MovementMode,
  ResolvedGlyph,
  SlotKey,
  StabilityStageBreakdown,
} from './types.ts';

/**
 * Errors that naturally happen mid-drawing (e.g., finishing a two-stroke Fire sigil,
 * drawing the first corner of a Form pair before its match, or placing anchors before Center)
 * are designated as play-only so they never interrupt the player with a popup until they
 * actually attempt to play the card.
 */
export const PLAY_ONLY_ISSUE_CODES: ReadonlySet<GlyphIssueCode> = new Set<GlyphIssueCode>([
  'NO_ELEMENT',
  'WRONG_ROLE',
  'LOW_CONFIDENCE',
  'ODD_FORM_COUNT',
  'FORM_PAIR_MISMATCH',
  'FORM_ALIGNMENT_INVALID',
  'TOO_MANY_FORM_TYPES',
  'CLIPPED_SIGIL',
]);

export function shouldPopupErrorLive(issue: GlyphIssue): boolean {
  if (issue.popupTiming === 'on-play') return false;
  if (issue.popupTiming === 'live') return true;
  return !PLAY_ONLY_ISSUE_CODES.has(issue.code);
}

function formatSlots(slots: SlotKey[]): string {
  return slots.join(', ');
}

function getFormName(formKey: FormKey): string {
  return FORM_SPECS[formKey].displayLabel;
}

/**
 * Resolves an ingested 9-slot reading into:
 * 1. Solidity (can the glyph cast at all? Element + even valid form pairs + <=2 form types + no wrong-role/clipping)
 * 2. Staged Stability (30% Element + 30% in 4×7.5% increments for Stationary Cardinals + 40% for all 4 Forms)
 * 3. Two-Stage Form assignment (Top pair NW+NE = First Form, Bottom pair SW+SE = Last Form)
 * 4. Dual User + Developer Error Diagnostics tied directly to offending SlotKey[]
 */
export function resolveGlyph(
  reading: IngestedReading | null,
  movementMode: MovementMode,
): ResolvedGlyph {
  if (!reading) {
    const emptyStability: StabilityStageBreakdown = {
      elementPercent: 0,
      cardinalCount: 0,
      cardinalPercent: 0,
      validFormCount: 0,
      formPercent: 0,
      totalPercent: 0,
      failChancePercent: 100,
      stage: 0,
      stageLabel: 'Unformed',
    };
    const noElIssue: GlyphIssue = {
      id: 'err-no-element',
      code: 'NO_ELEMENT',
      severity: 'error',
      popupTiming: 'on-play',
      slots: ['C'],
      userMessage: 'Draw an Effector sigil in the center square to define the effects of your phenomenon.',
      devMessage: '[NO_ELEMENT] Slot C is empty. A valid effector sigil is required for solidity.',
      devMeta: { slot: 'C', expectedRole: 'effector', found: null },
    };
    return {
      element: null,
      elementSystemKey: null,
      movementMode,
      forms: { first: null, last: null },
      validCardinals: [],
      validForms: [],
      emissionPattern: 'SINGLE_CORE',
      solid: false,
      stability: emptyStability,
      issues: [noElIssue],
      blockingErrors: [noElIssue],
      warnings: [],
      weakSlots: [],
    };
  }

  const sigils = reading.sigils;
  const issues: GlyphIssue[] = [];

  const getDef = (slot: SlotKey) => {
    const s = sigils[slot];
    return s ? SIGIL_BY_KEY[s.systemKey] ?? null : null;
  };
  const isRoleValid = (slot: SlotKey): boolean => {
    const def = getDef(slot);
    return Boolean(def && def.role === SLOT_ROLE[slot]);
  };

  // 1. Center Effector (Element) check
  const centerSigil = sigils.C;
  const centerDef = getDef('C');
  const element = isRoleValid('C') && centerDef?.elementId ? centerDef.elementId : null;
  const elementSystemKey = element && centerDef ? centerDef.systemKey : null;

  if (!element) {
    if (!centerSigil) {
      issues.push({
        id: 'err-no-element',
        code: 'NO_ELEMENT',
        severity: 'error',
        slots: ['C'],
        userMessage: 'Draw an Effector sigil (such as Fire, Water, Earth, or Air) inside the center dashed box.',
        devMessage:
          '[NO_ELEMENT] Slot C has no segmented blob. Solidity gate requires role="effector" in C.',
        devMeta: { slot: 'C', expectedRole: 'effector', actual: null },
      });
    } else {
      issues.push({
        id: 'err-wrong-role-C',
        code: 'WRONG_ROLE',
        severity: 'error',
        slots: ['C'],
        userMessage: `The center drew as "${centerSigil.displayLabel}". Redraw a valid Effector sigil (Fire, Water, Earth, or Air) in the center.`,
        devMessage: `[WRONG_ROLE] Slot C classified as mlLabel="${centerSigil.mlLabel}" (systemKey="${centerSigil.systemKey}", role="${centerSigil.role ?? 'none'}", conf=${centerSigil.confidence.toFixed(2)}); expected role="effector".`,
        devMeta: {
          slot: 'C',
          expectedRole: 'effector',
          mlLabel: centerSigil.mlLabel,
          systemKey: centerSigil.systemKey,
          confidence: centerSigil.confidence,
          box: centerSigil.box,
        },
      });
    }
  }

  // 2. Role validation on all non-center occupied slots
  for (const slot of [...CARDINAL_SLOTS, ...DIAGONAL_SLOTS]) {
    const sg = sigils[slot];
    if (!sg) continue;
    if (!isRoleValid(slot)) {
      const expected = SLOT_ROLE[slot];
      const expectedHint =
        expected === 'position'
          ? 'a Stationary anchor'
          : 'a Form sigil (Dash, Whirl, Condense, or Compress)';
      issues.push({
        id: `err-wrong-role-${slot}`,
        code: 'WRONG_ROLE',
        severity: 'error',
        slots: [slot],
        userMessage: `${SLOT_DISPLAY_NAME[slot]} read as "${sg.displayLabel}". Replace it with ${expectedHint} or erase it.`,
        devMessage: `[WRONG_ROLE] Slot ${slot} expected role="${expected}", received mlLabel="${sg.mlLabel}" -> systemKey="${sg.systemKey}" (role="${sg.role ?? 'unknown'}", conf=${sg.confidence.toFixed(2)}).`,
        devMeta: {
          slot,
          expectedRole: expected,
          mlLabel: sg.mlLabel,
          systemKey: sg.systemKey,
          confidence: sg.confidence,
          box: sg.box,
        },
      });
    }
  }

  // 3. Cardinal Stationary Anchors (Stability only — missing cardinals do NOT break solidity)
  const validCardinals: CardinalSlot[] = CARDINAL_SLOTS.filter((slot) => isRoleValid(slot));

  // 4. Diagonal Forms: Even count + <= 2 types + paired horizontally (Top NW+NE = First, Bottom SW+SE = Last)
  const validFormEntries: Array<{ slot: DiagonalSlot; sigil: IngestedSigil; formKey: FormKey }> = [];
  for (const slot of DIAGONAL_SLOTS) {
    const sg = sigils[slot];
    const def = getDef(slot);
    if (sg && def && def.role === 'form' && def.formKey) {
      validFormEntries.push({ slot, sigil: sg, formKey: def.formKey });
    }
  }

  const formBySlot: Partial<Record<DiagonalSlot, FormKey>> = {};
  for (const entry of validFormEntries) {
    formBySlot[entry.slot] = entry.formKey;
  }

  const formCount = validFormEntries.length;
  const uniqueFormTypes = Array.from(new Set(validFormEntries.map((e) => e.formKey)));
  let firstForm: FormKey | null = null;
  let lastForm: FormKey | null = null;
  let formStructureValid = true;

  // Check > 2 distinct form types
  if (uniqueFormTypes.length > 2) {
    formStructureValid = false;
    const slots = validFormEntries.map((e) => e.slot);
    issues.push({
      id: 'err-too-many-form-types',
      code: 'TOO_MANY_FORM_TYPES',
      severity: 'error',
      slots,
      userMessage: `You used ${uniqueFormTypes.length} different form types (${uniqueFormTypes.map(getFormName).join(', ')}). Use at most 2 types: one matching pair on top and one on bottom, or all 4 the same.`,
      devMessage: `[TOO_MANY_FORM_TYPES] uniqueFormTypes.length=${uniqueFormTypes.length} (>2 max). Slots=${formatSlots(slots)}, types=[${uniqueFormTypes.join(', ')}].`,
      devMeta: {
        slots,
        formCount,
        uniqueFormTypes,
        slotMap: formBySlot,
      },
    });
  }

  // Check odd form count (1 or 3)
  if (formCount % 2 !== 0) {
    formStructureValid = false;
    const topPresent = TOP_FORM_PAIR.filter((s) => formBySlot[s]);
    const botPresent = BOTTOM_FORM_PAIR.filter((s) => formBySlot[s]);
    const affectedSlots: SlotKey[] = [];

    if (topPresent.length === 1) {
      affectedSlots.push(...TOP_FORM_PAIR);
    }
    if (botPresent.length === 1) {
      affectedSlots.push(...BOTTOM_FORM_PAIR);
    }
    if (affectedSlots.length === 0) {
      affectedSlots.push(...validFormEntries.map((e) => e.slot));
    }

    const missingSide =
      topPresent.length === 1
        ? `top pair (${TOP_FORM_PAIR[0]} + ${TOP_FORM_PAIR[1]})`
        : `bottom pair (${BOTTOM_FORM_PAIR[0]} + ${BOTTOM_FORM_PAIR[1]})`;

    issues.push({
      id: 'err-odd-form-count',
      code: 'ODD_FORM_COUNT',
      severity: 'error',
      slots: affectedSlots,
      userMessage: `You drew ${formCount} form sigil${formCount === 1 ? '' : 's'}. Complete the matching ${missingSide} or erase the extra one so you have an even pair (0, 2, or 4).`,
      devMessage: `[ODD_FORM_COUNT] formCount=${formCount} (parity check failed: formCount % 2 !== 0). Occupied=${formatSlots(validFormEntries.map((e) => e.slot))}, highlightedPair=${formatSlots(affectedSlots)}.`,
      devMeta: {
        formCount,
        occupiedSlots: validFormEntries.map((e) => e.slot),
        highlightedSlots: affectedSlots,
        slotMap: formBySlot,
      },
    });
  }

  // Check pair alignment & matching for top (NW+NE) and bottom (SW+SE)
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
          id: 'err-form-pair-mismatch-top',
          code: 'FORM_PAIR_MISMATCH',
          severity: 'error',
          slots: ['NW', 'NE'],
          userMessage: `Top forms don't match (${getFormName(nw)} in NW vs. ${getFormName(ne)} in NE). Draw the same form in both top corners for your First Form.`,
          devMessage: `[FORM_PAIR_MISMATCH] Top pair mismatch: NW="${nw}" !== NE="${ne}". Expected identical formKey across TOP_FORM_PAIR.`,
          devMeta: { pair: 'top', NW: nw, NE: ne },
        });
      } else {
        firstForm = nw;
      }
    } else if (isBottomPair && sw && se) {
      if (sw !== se) {
        formStructureValid = false;
        issues.push({
          id: 'err-form-pair-mismatch-bottom',
          code: 'FORM_PAIR_MISMATCH',
          severity: 'error',
          slots: ['SW', 'SE'],
          userMessage: `Bottom forms don't match (${getFormName(sw)} in SW vs. ${getFormName(se)} in SE). Draw the same form in both bottom corners for your Last Form.`,
          devMessage: `[FORM_PAIR_MISMATCH] Bottom pair mismatch: SW="${sw}" !== SE="${se}". Expected identical formKey across BOTTOM_FORM_PAIR.`,
          devMeta: { pair: 'bottom', SW: sw, SE: se },
        });
      } else {
        lastForm = sw;
      }
    } else {
      // 2 forms placed diagonally or vertically (e.g., NW + SE or NW + SW)
      formStructureValid = false;
      const occupied = validFormEntries.map((e) => e.slot);
      issues.push({
        id: 'err-form-alignment-invalid',
        code: 'FORM_ALIGNMENT_INVALID',
        severity: 'error',
        slots: occupied,
        userMessage: `Forms in ${occupied.join(' and ')} aren't paired horizontally. Place matching forms across the top (NW + NE) or across the bottom (SW + SE).`,
        devMessage: `[FORM_ALIGNMENT_INVALID] formCount=2 but slots=[${occupied.join(', ')}] do not form TOP_FORM_PAIR (NW,NE) or BOTTOM_FORM_PAIR (SW,SE).`,
        devMeta: { occupiedSlots: occupied, slotMap: formBySlot },
      });
    }
  } else if (formCount === 4 && nw && ne && sw && se) {
    if (nw !== ne) {
      formStructureValid = false;
      issues.push({
        id: 'err-form-pair-mismatch-top',
        code: 'FORM_PAIR_MISMATCH',
        severity: 'error',
        slots: ['NW', 'NE'],
        userMessage: `Top pair mismatch: NW is ${getFormName(nw)} while NE is ${getFormName(ne)}. Both top corners must be the same First Form.`,
        devMessage: `[FORM_PAIR_MISMATCH] 4-form top pair mismatch: NW="${nw}" !== NE="${ne}".`,
        devMeta: { pair: 'top', NW: nw, NE: ne },
      });
    } else {
      firstForm = nw;
    }

    if (sw !== se) {
      formStructureValid = false;
      issues.push({
        id: 'err-form-pair-mismatch-bottom',
        code: 'FORM_PAIR_MISMATCH',
        severity: 'error',
        slots: ['SW', 'SE'],
        userMessage: `Bottom pair mismatch: SW is ${getFormName(sw)} while SE is ${getFormName(se)}. Both bottom corners must be the same Last Form.`,
        devMessage: `[FORM_PAIR_MISMATCH] 4-form bottom pair mismatch: SW="${sw}" !== SE="${se}".`,
        devMeta: { pair: 'bottom', SW: sw, SE: se },
      });
    } else {
      lastForm = sw;
    }
  } else if (formCount === 3) {
    // Still report pair mismatch on the completed row if its two sigils differ
    if (nw && ne && nw !== ne) {
      issues.push({
        id: 'err-form-pair-mismatch-top',
        code: 'FORM_PAIR_MISMATCH',
        severity: 'error',
        slots: ['NW', 'NE'],
        userMessage: `Top forms don't match (${getFormName(nw)} in NW vs. ${getFormName(ne)} in NE). Match both top corners.`,
        devMessage: `[FORM_PAIR_MISMATCH] Top pair mismatch alongside odd count: NW="${nw}" !== NE="${ne}".`,
        devMeta: { pair: 'top', NW: nw, NE: ne },
      });
    }
    if (sw && se && sw !== se) {
      issues.push({
        id: 'err-form-pair-mismatch-bottom',
        code: 'FORM_PAIR_MISMATCH',
        severity: 'error',
        slots: ['SW', 'SE'],
        userMessage: `Bottom forms don't match (${getFormName(sw)} in SW vs. ${getFormName(se)} in SE). Match both bottom corners.`,
        devMessage: `[FORM_PAIR_MISMATCH] Bottom pair mismatch alongside odd count: SW="${sw}" !== SE="${se}".`,
        devMeta: { pair: 'bottom', SW: sw, SE: se },
      });
    }
    if (nw && ne && nw === ne) firstForm = nw;
    if (sw && se && sw === se) lastForm = sw;
  }

  // 5. Segmentation clipping errors
  for (const segErr of reading.errors) {
    issues.push({
      id: `err-clipped-${segErr.slot}`,
      code: 'CLIPPED_SIGIL',
      severity: 'error',
      slots: [segErr.slot],
      userMessage:
        segErr.slot === 'C'
          ? 'Your center effector is squeezed too tightly by the anchors. Draw the cardinal anchors closer to the outer edges.'
          : `${SLOT_DISPLAY_NAME[segErr.slot]} is touching its neighbor boundary. Give it a bit more breathing room.`,
      devMessage: `[CLIPPED_SIGIL] Slot ${segErr.slot}: ${segErr.detail}`,
      devMeta: { slot: segErr.slot, detail: segErr.detail },
    });
  }

  // 6. Blocking Solidity Error: any detected sigil with < 70% confidence needs a redraw
  const weakSlots: SlotKey[] = [];
  for (const sg of Object.values(sigils)) {
    if (!sg) continue;
    if (sg.confidence < MIN_SOLID_CONFIDENCE && isRoleValid(sg.slot)) {
      weakSlots.push(sg.slot);
      const pct = Math.round(sg.confidence * 100);
      const minPct = Math.round(MIN_SOLID_CONFIDENCE * 100);
      issues.push({
        id: `err-low-conf-${sg.slot}`,
        code: 'LOW_CONFIDENCE',
        severity: 'error',
        popupTiming: sg.slot === 'C' ? 'live' : 'on-play',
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
          alternatives: sg.alternatives,
        },
      });
    }
  }

  for (const issue of issues) {
    if (!issue.popupTiming) {
      issue.popupTiming = PLAY_ONLY_ISSUE_CODES.has(issue.code) ? 'on-play' : 'live';
    }
  }

  const blockingErrors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  const solid = Boolean(element) && blockingErrors.length === 0;

  // 7. Staged Stability Math:
  //    Stage 1: Element in C -> +30%
  //    Stage 2: Cardinals (Stationary anchors) -> +30% in 4 increments (+7.5% each)
  //    Stage 3: Forms -> +40% when all 4 valid forms are present (+20% for 1 valid matched pair of 2)
  const elementPercent = element ? 30 : 0;
  const cardinalCount = validCardinals.length;
  const cardinalPercent = (cardinalCount / 4) * 30; // 0, 7.5, 15, 22.5, 30

  let validMatchedPairCount = 0;
  if (formStructureValid) {
    if (firstForm) validMatchedPairCount++;
    if (lastForm) validMatchedPairCount++;
  }
  const formPercent =
    validMatchedPairCount === 2 ? 40 : validMatchedPairCount === 1 ? 20 : 0;

  const totalPercent = Math.min(100, elementPercent + cardinalPercent + formPercent);
  const failChancePercent = Math.max(0, 100 - totalPercent);

  let stage: 0 | 1 | 2 | 3 = 0;
  let stageLabel = 'Unformed';
  if (element) {
    stage = 1;
    stageLabel = 'Stage 1 · Core Only';
    if (cardinalCount === 4) {
      stage = 2;
      stageLabel = 'Stage 2 · Anchored';
      if (validMatchedPairCount === 2) {
        stage = 3;
        stageLabel = 'Stage 3 · Full Resonance';
      } else if (validMatchedPairCount === 1) {
        stageLabel = 'Stage 2+ · Partial Form';
      }
    } else if (cardinalCount > 0) {
      stageLabel = `Stage 1+ · ${cardinalCount}/4 Anchors`;
    }
  }

  // 8. Emission Pattern from Diagonal Forms
  let emissionPattern: EmissionPattern = 'SINGLE_CORE';
  if (firstForm && lastForm) {
    emissionPattern =
      firstForm === lastForm ? 'RESONANT_TWIN_STAGE' : 'DUAL_STAGE_CHAIN';
  } else if (firstForm || lastForm) {
    emissionPattern = 'FOCUSED_SINGLE_STAGE';
  }

  return {
    element,
    elementSystemKey,
    movementMode,
    forms: {
      first: firstForm,
      last: lastForm,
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
      stageLabel,
    },
    issues,
    blockingErrors,
    warnings,
    weakSlots,
  };
}

export interface DeductedSigilInfo {
  slot: SlotKey;
  displayLabel: string;
  reason: string;
  potentialStability: number;
}

export interface TimeoutSalvageResult {
  salvagedReading: IngestedReading | null;
  salvagedGlyph: ResolvedGlyph;
  deductedSlots: DeductedSigilInfo[];
  lostStabilityPercent: number;
  originalPotentialPercent: number;
}

function potentialStabilityForSlot(slot: SlotKey): number {
  if (slot === 'C') return 30;
  if (CARDINAL_SLOTS.includes(slot as CardinalSlot)) return 7.5;
  return 10; // Each diagonal form slot is half of a +20% matched pair
}

/**
 * When a player's cast timer hits 0 and their glyph is not solid:
 * iteratively deducts the sigils causing blocking errors, plus any additional
 * orphaned/mismatched sigils needed until the remaining glyph becomes solid
 * (or until no valid Center Effector sigil remains).
 * Also computes the stability the player would have gained from those deducted slots.
 */
export function salvageGlyphOnTimeout(
  reading: IngestedReading | null,
  movementMode: MovementMode,
): TimeoutSalvageResult {
  const initialGlyph = resolveGlyph(reading, movementMode);
  if (!reading || initialGlyph.solid) {
    return {
      salvagedReading: reading,
      salvagedGlyph: initialGlyph,
      deductedSlots: [],
      lostStabilityPercent: 0,
      originalPotentialPercent: initialGlyph.stability.totalPercent,
    };
  }

  const working: IngestedReading = {
    source: reading.source,
    sigils: { ...reading.sigils },
    errors: [...reading.errors],
    stray: [...reading.stray],
  };

  const deductedSlots: DeductedSigilInfo[] = [];

  const deductSlot = (slot: SlotKey, reason: string): boolean => {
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
        potentialStability: potentialStabilityForSlot(slot),
      });
    }
    return true;
  };

  for (let pass = 0; pass < 12; pass++) {
    const cur = resolveGlyph(working, movementMode);
    if (cur.solid) break;

    let madeProgress = false;

    // 1. Deduct directly invalid/weak/clipped slots first (non-center before center)
    const directErrors = cur.blockingErrors.filter(
      (e) =>
        e.code === 'WRONG_ROLE' ||
        e.code === 'LOW_CONFIDENCE' ||
        e.code === 'CLIPPED_SIGIL',
    );
    if (directErrors.length > 0) {
      for (const err of directErrors) {
        const reason =
          err.code === 'LOW_CONFIDENCE'
            ? 'Low confidence (<70%)'
            : err.code === 'CLIPPED_SIGIL'
              ? 'Clipped boundary'
              : 'Wrong sigil type for slot';
        for (const sl of err.slots) {
          if (deductSlot(sl, reason)) {
            madeProgress = true;
          }
        }
      }
      if (madeProgress) continue;
    }

    // 2. Too many distinct form types (>2): preserve a valid horizontal pair if one exists
    const tooManyErr = cur.blockingErrors.find((e) => e.code === 'TOO_MANY_FORM_TYPES');
    if (tooManyErr) {
      const nw = working.sigils.NW?.formKey;
      const ne = working.sigils.NE?.formKey;
      const sw = working.sigils.SW?.formKey;
      const se = working.sigils.SE?.formKey;
      if (nw && ne && nw === ne) {
        if (deductSlot('SW', 'Excess form type')) madeProgress = true;
        if (deductSlot('SE', 'Excess form type')) madeProgress = true;
      } else if (sw && se && sw === se) {
        if (deductSlot('NW', 'Excess form type')) madeProgress = true;
        if (deductSlot('NE', 'Excess form type')) madeProgress = true;
      } else {
        for (const sl of DIAGONAL_SLOTS) {
          if (deductSlot(sl, 'Excess form types')) madeProgress = true;
        }
      }
      if (madeProgress) continue;
    }

    // 3. Mismatched horizontal form pairs -> remove both halves of the mismatched row
    const mismatchErrors = cur.blockingErrors.filter((e) => e.code === 'FORM_PAIR_MISMATCH');
    if (mismatchErrors.length > 0) {
      for (const err of mismatchErrors) {
        for (const sl of err.slots) {
          if (deductSlot(sl, 'Mismatched form pair')) {
            madeProgress = true;
          }
        }
      }
      if (madeProgress) continue;
    }

    // 4. Odd form count (1 or 3) -> remove only the orphaned single form(s) in an incomplete row
    const oddErr = cur.blockingErrors.find((e) => e.code === 'ODD_FORM_COUNT');
    if (oddErr) {
      const topOccupied = TOP_FORM_PAIR.filter((s) => Boolean(working.sigils[s]));
      const botOccupied = BOTTOM_FORM_PAIR.filter((s) => Boolean(working.sigils[s]));
      if (topOccupied.length === 1) {
        if (deductSlot(topOccupied[0], 'Unpaired form sigil')) madeProgress = true;
      }
      if (botOccupied.length === 1) {
        if (deductSlot(botOccupied[0], 'Unpaired form sigil')) madeProgress = true;
      }
      if (!madeProgress) {
        for (const sl of oddErr.slots) {
          if (deductSlot(sl, 'Unpaired form sigil')) madeProgress = true;
        }
      }
      if (madeProgress) continue;
    }

    // 5. Invalid form alignment (2 forms placed diagonally or vertically) -> remove both
    const alignErr = cur.blockingErrors.find((e) => e.code === 'FORM_ALIGNMENT_INVALID');
    if (alignErr) {
      for (const sl of alignErr.slots) {
        if (deductSlot(sl, 'Misaligned form pair')) {
          madeProgress = true;
        }
      }
      if (madeProgress) continue;
    }

    // 6. If only NO_ELEMENT remains, cannot salvage without a Center Effector sigil
    break;
  }

  const finalGlyph = resolveGlyph(working, movementMode);
  const lostStabilityPercent =
    Math.round(deductedSlots.reduce((sum, d) => sum + d.potentialStability, 0) * 10) / 10;
  const originalPotentialPercent = Math.min(
    100,
    Math.round((finalGlyph.stability.totalPercent + lostStabilityPercent) * 10) / 10,
  );

  return {
    salvagedReading: working,
    salvagedGlyph: finalGlyph,
    deductedSlots,
    lostStabilityPercent,
    originalPotentialPercent,
  };
}

