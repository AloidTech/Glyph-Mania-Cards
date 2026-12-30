import React, { useEffect, useState } from 'react';
import {
  buildStampStrokes,
  elementIdToMlLabel,
  formKeyToMlLabel,
} from '../engine/glyphRecognizer';
import {
  CARDINAL_SLOTS,
  ELEMENT_VISUALS,
  FORM_SPECS,
  SIGIL_COVER_IMAGES,
  SLOT_GUIDE_BOX,
} from '../engine/sigilRegistry';
import type { TutorialShowMeAction } from '../engine/tutorialScript';
import type {
  CardinalSlot,
  ElementId,
  FormKey,
  IngestedReading,
  ResolvedGlyph,
  SlotKey,
  Stroke,
} from '../engine/types';

interface QuickStampBarProps {
  activePlayer?: 0 | 1;
  /** 'stamp' stamps real ink strokes onto the pad; 'preview' shows box-free ghost trace previews. */
  assistMode?: 'stamp' | 'preview';
  strokes: Stroke[];
  glyph?: ResolvedGlyph | null;
  reading?: IngestedReading | null;
  /** Active box-free ghost trace previews by slot (used when assistMode === 'preview'). */
  previewSlots?: Partial<Record<SlotKey, string>>;
  disabled: boolean;
  onReplaceStrokes: (next: Stroke[]) => void;
  /** Called in 'preview' mode to toggle/replace ghost preview guide strokes for the given slot(s). */
  onTogglePreviewSlots?: (slots: SlotKey[], mlLabel: string) => void;
  /** When true, automatically expands the stamp drawer (e.g. tutorial stuck helper). */
  forceOpen?: boolean;
  /** Highlights the panel with a warm amber tutorial helper border & prompt. */
  highlighted?: boolean;
  /** Highlights the specific stamp button(s) matching the current tutorial step. */
  recommendedAction?: TutorialShowMeAction | null;
  /** Called right after any stamp/preview button is pressed. */
  onStampUsed?: () => void;
  /** Optional integrated Play Card button right inside the Stamp Sigil section. */
  onPlayCard?: () => void;
  playDisabled?: boolean;
  playReady?: boolean;
  playLabel?: string;
  isStationary?: boolean;
}

const ELEMENTS_LIST: ElementId[] = ['FIRE', 'WATER', 'EARTH', 'AIR', 'LIGHTNING'];
const FORMS_LIST: FormKey[] = ['dash', 'whirl', 'condense', 'compress'];
const CARDINAL_LABELS: Record<CardinalSlot, { short: string; dir: string }> = {
  N: { short: 'N', dir: 'Top' },
  E: { short: 'E', dir: 'Right' },
  S: { short: 'S', dir: 'Bot' },
  W: { short: 'W', dir: 'Left' },
};

function strokeCenterInSlot(stroke: Stroke, slot: SlotKey): boolean {
  if (stroke.points.length === 0) return false;
  const b = SLOT_GUIDE_BOX[slot];
  const pad = 0.03;
  let sx = 0;
  let sy = 0;
  for (const p of stroke.points) {
    sx += p.x;
    sy += p.y;
  }
  const cx = sx / stroke.points.length;
  const cy = sy / stroke.points.length;
  return cx >= b.x - pad && cx <= b.x + b.w + pad && cy >= b.y - pad && cy <= b.y + b.h + pad;
}

function removeStrokesInSlot(strokes: Stroke[], slot: SlotKey): Stroke[] {
  return strokes.filter((s) => s.points.length > 0 && !strokeCenterInSlot(s, slot));
}

function hasStampedLabelInSlot(strokes: Stroke[], slot: SlotKey, mlLabel: string): boolean {
  return strokes.some((s) => s.stampLabel === mlLabel && strokeCenterInSlot(s, slot));
}

const QuickStampBarInner: React.FC<QuickStampBarProps> = ({
  activePlayer = 0,
  assistMode = 'stamp',
  strokes,
  glyph = null,
  reading = null,
  previewSlots = {},
  disabled,
  onReplaceStrokes,
  onTogglePreviewSlots,
  forceOpen = false,
  highlighted = false,
  recommendedAction = null,
  onStampUsed,
  onPlayCard,
  playDisabled = false,
  playReady = false,
  playLabel = 'Play Card',
  isStationary = false,
}) => {
  const isP1 = activePlayer === 0;
  const isPreviewMode = assistMode === 'preview';
  const [open, setOpen] = useState(true);

  useEffect(() => {
    if (forceOpen) {
      setOpen(true);
    }
  }, [forceOpen]);

  // Persistent selection detection (stays darkened for whatever is active on the card or in draw preview)
  const isElementSelected = (el: ElementId): boolean => {
    const ml = elementIdToMlLabel(el);
    if (isPreviewMode) {
      return previewSlots.C === ml;
    }
    if (glyph?.element === el) return true;
    if (reading?.sigils.C?.mlLabel === ml) return true;
    return hasStampedLabelInSlot(strokes, 'C', ml);
  };

  const isCardinalSelected = (slot: CardinalSlot): boolean => {
    if (isPreviewMode) {
      return previewSlots[slot] === 'aug-position';
    }
    if (glyph?.validCardinals.includes(slot)) return true;
    if (reading?.sigils[slot]?.mlLabel === 'aug-position') return true;
    return hasStampedLabelInSlot(strokes, slot, 'aug-position');
  };

  const isUpperFormSelected = (fk: FormKey): boolean => {
    const ml = formKeyToMlLabel(fk);
    if (isPreviewMode) {
      return previewSlots.NW === ml && previewSlots.NE === ml;
    }
    if (glyph?.forms.first === fk) return true;
    const nwMatch =
      reading?.sigils.NW?.mlLabel === ml || hasStampedLabelInSlot(strokes, 'NW', ml);
    const neMatch =
      reading?.sigils.NE?.mlLabel === ml || hasStampedLabelInSlot(strokes, 'NE', ml);
    return nwMatch && neMatch;
  };

  const isLowerFormSelected = (fk: FormKey): boolean => {
    const ml = formKeyToMlLabel(fk);
    if (isPreviewMode) {
      return previewSlots.SW === ml && previewSlots.SE === ml;
    }
    if (glyph?.forms.last === fk) return true;
    const swMatch =
      reading?.sigils.SW?.mlLabel === ml || hasStampedLabelInSlot(strokes, 'SW', ml);
    const seMatch =
      reading?.sigils.SE?.mlLabel === ml || hasStampedLabelInSlot(strokes, 'SE', ml);
    return swMatch && seMatch;
  };

  const handleSelectSlots = (
    slots: SlotKey[],
    mlLabel: string,
    currentlySelected: boolean,
    isTutorialRec: boolean,
  ) => {
    if (isPreviewMode) {
      onTogglePreviewSlots?.(slots, mlLabel);
      onStampUsed?.();
      return;
    }
    // In stamp mode, clicking an already-selected item toggles it off (unless tutorial explicitly highlights it)
    if (currentlySelected && !isTutorialRec) {
      let cleaned = strokes;
      for (const s of slots) {
        cleaned = removeStrokesInSlot(cleaned, s);
      }
      onReplaceStrokes(cleaned);
      onStampUsed?.();
      return;
    }
    let next = strokes;
    for (const s of slots) {
      next = removeStrokesInSlot(next, s);
      next = [...next, ...buildStampStrokes(s, mlLabel)];
    }
    onReplaceStrokes(next);
    onStampUsed?.();
  };

  const recHighlightClass =
    'border-[#c6984b] bg-[#fdf4dd] text-[#1f150d] ring-2 ring-[#f4d18b] animate-sigil-pulse';

  const tileUnselectedCls = isP1
    ? 'border-[#991b1b] bg-[#fbf4e4] hover:bg-[#f2d6cf] text-[#1f150d]'
    : 'border-[#1e3a8a] bg-[#fbf4e4] hover:bg-[#d6deec] text-[#1f150d]';

  // Persistent darkened active state for selected stamps / active previews
  const tileSelectedCls = isP1
    ? 'border-[#120b06] bg-[#450a0a] text-[#fbf4e4] shadow-[inset_0_2px_0_rgba(255,255,255,0.16)]'
    : 'border-[#120b06] bg-[#172554] text-[#fbf4e4] shadow-[inset_0_2px_0_rgba(255,255,255,0.16)]';

  const headingCls = isP1 ? 'text-[#7f1d1d]' : 'text-[#1e3a8a]';
  const subBadgeCls = isP1
    ? 'bg-[#f2d6cf] text-[#7f1d1d] border-[#b91c1c]/60'
    : 'bg-[#d6deec] text-[#1e3a8a] border-[#2563eb]/60';

  const isStuckHelper = highlighted && Boolean(recommendedAction);
  const barTitle = isStuckHelper
    ? 'Quick Stamp Symbols · Tutorial Helper'
    : isPreviewMode
      ? 'Draw Guide Previews'
      : 'Quick Stamp Symbols';

  return (
    <div
      data-tutorial-target="quick-stamp-bar"
      className={`w-full min-w-0 max-w-full overflow-x-clip border-[3px] transition-colors ${
        highlighted
          ? 'border-[#c6984b] bg-[#efe0c2] pixel-shadow-sm'
          : isP1
            ? 'border-[#991b1b] bg-[#efe0c2] pixel-shadow-red-sm'
            : 'border-[#1e3a8a] bg-[#efe0c2] pixel-shadow-blue-sm'
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`w-full min-w-0 flex items-center justify-between gap-2 px-3 py-2 mland:px-2 mland:py-1 text-left cursor-pointer transition-colors ${
          highlighted
            ? 'bg-[#f4d18b] hover:bg-[#eab860]'
            : isP1
              ? 'bg-[#e8cfc2] hover:bg-[#dfbeba]'
              : 'bg-[#d6deec] hover:bg-[#c4d0e6]'
        }`}
      >
        <span
          className={`min-w-0 truncate font-px text-[9px] mland:text-[7.5px] ${
            highlighted ? 'text-[#1f150d]' : isP1 ? 'text-[#7f1d1d]' : 'text-[#1e3a8a]'
          }`}
        >
          {barTitle}
        </span>
        <span
          className={`shrink-0 text-[16px] mland:text-[13px] ${
            highlighted ? 'text-[#5a422d]' : isP1 ? 'text-[#7f1d1d]' : 'text-[#1e3a8a]'
          }`}
        >
          {open ? 'Hide' : 'Open'}
        </span>
      </button>

      {open && (
        <div
          className={`min-w-0 p-3 mland:p-2 border-t-[3px] mland:border-t-2 space-y-3.5 mland:space-y-1.5 text-[16px] mland:text-[13px] ${
            isP1 ? 'border-[#991b1b]' : 'border-[#1e3a8a]'
          }`}
        >
          <p className="text-[#5a422d] leading-snug text-[15px] mland:hidden">
            {isStuckHelper
              ? 'Tap the highlighted stamp(s) below to place clean, valid symbols straight onto your spell card!'
              : isPreviewMode
                ? 'Tap any sigil below to toggle a faint trace preview directly on your drawing pad. Darkened tiles are currently active.'
                : 'Tap any sigil to stamp ink onto your card, or tap an active darkened tile again to clear it.'}
          </p>

          {/* 1. Center Effector (Elements) */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5 mland:mb-1">
              <span className={`font-px text-[8px] mland:text-[6.5px] ${headingCls}`}>
                Center Effector (Stage 1 · +30%)
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 mland:gap-1">
              {ELEMENTS_LIST.map((el) => {
                const ml = elementIdToMlLabel(el);
                const selected = isElementSelected(el);
                const isRec =
                  (recommendedAction === 'fire-core' && el === 'FIRE') ||
                  (recommendedAction === 'water-counter' && el === 'WATER');
                return (
                  <button
                    key={el}
                    type="button"
                    aria-pressed={selected}
                    disabled={disabled}
                    onClick={() => handleSelectSlots(['C'], ml, selected, isRec)}
                    className={`flex flex-col items-center justify-center gap-1 mland:gap-0.5 font-px text-[6.5px] sm:text-[7px] mland:text-[5.5px] py-1.5 mland:py-1 px-0.5 border-2 disabled:opacity-50 cursor-pointer transition-colors ${
                      selected
                        ? tileSelectedCls
                        : isRec
                          ? recHighlightClass
                          : tileUnselectedCls
                    }`}
                    style={selected ? undefined : { color: ELEMENT_VISUALS[el].primaryColor }}
                  >
                    <span
                      className={`inline-flex items-center justify-center p-0.5 border ${
                        selected ? 'bg-[#faf3e2] border-[#120b06]/40' : 'border-transparent'
                      }`}
                    >
                      <img
                        src={SIGIL_COVER_IMAGES[ml]}
                        alt=""
                        aria-hidden="true"
                        referrerPolicy="no-referrer"
                        className="w-7 h-7 mland:w-5 mland:h-5 object-contain"
                      />
                    </span>
                    <span className="truncate max-w-full leading-tight">
                      {ELEMENT_VISUALS[el].name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Position Anchors — Cardinals Only (No "All 4") */}
          <div>
            <div className={`font-px text-[8px] mland:text-[6.5px] mb-1.5 mland:mb-1 flex items-center gap-1.5 ${headingCls}`}>
              <img
                src={SIGIL_COVER_IMAGES['aug-position']}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="w-4 h-4 mland:w-3 mland:h-3 object-contain"
              />
              <span>Cardinal Anchors (Stage 2 · +7.5% each)</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 mland:gap-1">
              {CARDINAL_SLOTS.map((slot) => {
                const selected = isCardinalSelected(slot);
                const isRec = recommendedAction === 'cardinal-anchors' && !selected;
                const meta = CARDINAL_LABELS[slot];
                return (
                  <button
                    key={slot}
                    type="button"
                    aria-pressed={selected}
                    disabled={disabled}
                    onClick={() => handleSelectSlots([slot], 'aug-position', selected, isRec)}
                    className={`flex flex-col items-center justify-center py-1.5 mland:py-0.5 px-1 border-2 disabled:opacity-50 cursor-pointer transition-colors ${
                      selected
                        ? tileSelectedCls
                        : isRec
                          ? recHighlightClass
                          : tileUnselectedCls
                    }`}
                  >
                    <span className="font-px text-[9px] mland:text-[7px] leading-tight">{meta.short}</span>
                    <span
                      className={`text-[13px] mland:text-[10px] leading-none mt-0.5 ${
                        selected ? 'text-[#efe0c2]/85' : 'text-[#5a422d]'
                      }`}
                    >
                      {meta.dir}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Redesigned Form Stamps: All 4 Upper Corners on top, All 4 Lower Corners below */}
          <div className="space-y-2.5 mland:space-y-1.5 pt-0.5">
            {/* Upper Corners (1st Form · NW + NE) */}
            <div
              className={`border-2 p-2 mland:p-1.5 ${
                isP1 ? 'border-[#c89f93] bg-[#faf3e2]/90' : 'border-[#9fb2d1] bg-[#faf3e2]/90'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5 mland:mb-1">
                <span className={`font-px text-[8px] mland:text-[6.5px] flex items-center gap-1.5 ${headingCls}`}>
                  <span
                    aria-hidden="true"
                    className={`inline-flex items-center px-1 py-0.5 text-[7px] mland:text-[6px] border ${subBadgeCls}`}
                  >
                    ⌜ ⌝
                  </span>
                  <span>Upper Corners</span>
                </span>
                <span className="text-[14px] mland:text-[11px] text-[#5a422d] leading-none">
                  1st Form · NW + NE
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5 mland:gap-1">
                {FORMS_LIST.map((fk) => {
                  const ml = formKeyToMlLabel(fk);
                  const selected = isUpperFormSelected(fk);
                  const isRec =
                    (recommendedAction === 'compress-pair' ||
                      recommendedAction === 'water-counter') &&
                    fk === 'compress';
                  return (
                    <button
                      key={`upper-${fk}`}
                      type="button"
                      aria-pressed={selected}
                      disabled={disabled}
                      onClick={() => handleSelectSlots(['NW', 'NE'], ml, selected, isRec)}
                      className={`flex flex-col items-center justify-center gap-1 mland:gap-0.5 font-px text-[7px] sm:text-[7.5px] mland:text-[6px] py-1.5 mland:py-1 px-1 border-2 disabled:opacity-50 cursor-pointer transition-colors ${
                        selected
                          ? tileSelectedCls
                          : isRec
                            ? recHighlightClass
                            : tileUnselectedCls
                      }`}
                    >
                      <span
                        className={`inline-flex items-center justify-center p-0.5 border ${
                          selected ? 'bg-[#faf3e2] border-[#120b06]/40' : 'border-transparent'
                        }`}
                      >
                        <img
                          src={SIGIL_COVER_IMAGES[ml]}
                          alt=""
                          aria-hidden="true"
                          referrerPolicy="no-referrer"
                          className="w-6 h-6 mland:w-4 mland:h-4 object-contain"
                        />
                      </span>
                      <span className="truncate max-w-full">{FORM_SPECS[fk].displayLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Lower Corners (2nd Form · SW + SE) */}
            <div
              className={`border-2 p-2 mland:p-1.5 ${
                isP1 ? 'border-[#c89f93] bg-[#faf3e2]/90' : 'border-[#9fb2d1] bg-[#faf3e2]/90'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5 mland:mb-1">
                <span className={`font-px text-[8px] mland:text-[6.5px] flex items-center gap-1.5 ${headingCls}`}>
                  <span
                    aria-hidden="true"
                    className={`inline-flex items-center px-1 py-0.5 text-[7px] mland:text-[6px] border ${subBadgeCls}`}
                  >
                    ⌞ ⌟
                  </span>
                  <span>Lower Corners</span>
                </span>
                <span className="text-[14px] mland:text-[11px] text-[#5a422d] leading-none">
                  2nd Form · SW + SE
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5 mland:gap-1">
                {FORMS_LIST.map((fk) => {
                  const ml = formKeyToMlLabel(fk);
                  const selected = isLowerFormSelected(fk);
                  const isRec = recommendedAction === 'bottom-form-pair' && !selected;
                  return (
                    <button
                      key={`lower-${fk}`}
                      type="button"
                      aria-pressed={selected}
                      disabled={disabled}
                      onClick={() => handleSelectSlots(['SW', 'SE'], ml, selected, isRec)}
                      className={`flex flex-col items-center justify-center gap-1 mland:gap-0.5 font-px text-[7px] sm:text-[7.5px] mland:text-[6px] py-1.5 mland:py-1 px-1 border-2 disabled:opacity-50 cursor-pointer transition-colors ${
                        selected
                          ? tileSelectedCls
                          : isRec
                            ? recHighlightClass
                            : tileUnselectedCls
                      }`}
                    >
                      <span
                        className={`inline-flex items-center justify-center p-0.5 border ${
                          selected ? 'bg-[#faf3e2] border-[#120b06]/40' : 'border-transparent'
                        }`}
                      >
                        <img
                          src={SIGIL_COVER_IMAGES[ml]}
                          alt=""
                          aria-hidden="true"
                          referrerPolicy="no-referrer"
                          className="w-6 h-6 mland:w-4 mland:h-4 object-contain"
                        />
                      </span>
                      <span className="truncate max-w-full">{FORM_SPECS[fk].displayLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 4. Quick Play Card Button right inside the Stamp Sigil section (locked height & min-w-0 so label/state changes never shift container size) */}
          {onPlayCard && (
            <div className="pt-1 pb-1 mland:pt-0.5 mland:pb-0.5 w-full min-w-0">
              <button
                type="button"
                disabled={playDisabled}
                onClick={onPlayCard}
                className={`w-full min-w-0 max-w-full h-[44px] min-h-[44px] max-h-[44px] mland:h-[32px] mland:min-h-[32px] mland:max-h-[32px] shrink-0 box-border flex items-center justify-center gap-2 border-[3px] mland:border-2 px-2.5 sm:px-3 mland:px-2 font-px text-[8.5px] sm:text-[10px] mland:text-[7.5px] leading-none tracking-wider uppercase whitespace-nowrap overflow-hidden transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  isStationary
                    ? playReady
                      ? 'border-[#120b06] bg-[#201710] hover:bg-[#312318] text-[#f4d18b] shadow-[3px_3px_0_#0d0805]'
                      : 'border-[#8b7257] bg-[#e5d2af] text-[#5a422d] shadow-[3px_3px_0_rgba(13,8,5,0.2)]'
                    : playReady
                      ? isP1
                        ? 'border-[#120b06] bg-[#b91c1c] hover:bg-[#991b1b] text-[#fbf4e4] shadow-[3px_3px_0_#0d0805]'
                        : 'border-[#120b06] bg-[#1d4ed8] hover:bg-[#1e40af] text-[#fbf4e4] shadow-[3px_3px_0_#0d0805]'
                      : isP1
                        ? 'border-[#991b1b] bg-[#f2d6cf] text-[#7f1d1d] shadow-[3px_3px_0_rgba(127,29,29,0.22)]'
                        : 'border-[#1e3a8a] bg-[#d6deec] text-[#1e3a8a] shadow-[3px_3px_0_rgba(30,58,138,0.22)]'
                }`}
              >
                <span className="shrink-0 leading-none">▶</span>
                <span className="min-w-0 truncate leading-none">{playLabel}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const QuickStampBar = React.memo(QuickStampBarInner);
