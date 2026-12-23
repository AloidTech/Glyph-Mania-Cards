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
import type { ElementId, FormKey, SlotKey, Stroke } from '../engine/types';

interface QuickStampBarProps {
  strokes: Stroke[];
  disabled: boolean;
  onReplaceStrokes: (next: Stroke[]) => void;
  /** When true, automatically expands the stamp drawer (e.g. tutorial stuck helper). */
  forceOpen?: boolean;
  /** Highlights the panel with a warm amber tutorial helper border & prompt. */
  highlighted?: boolean;
  /** Highlights the specific stamp button(s) matching the current tutorial step. */
  recommendedAction?: TutorialShowMeAction | null;
  /** Called right after any stamp button is pressed. */
  onStampUsed?: () => void;
}

const ELEMENTS_LIST: ElementId[] = ['FIRE', 'WATER', 'EARTH', 'AIR'];
const FORMS_LIST: FormKey[] = ['dash', 'whirl', 'condense', 'compress'];

function removeStrokesInSlot(strokes: Stroke[], slot: SlotKey): Stroke[] {
  const b = SLOT_GUIDE_BOX[slot];
  const pad = 0.03;
  return strokes.filter((s) => {
    if (s.points.length === 0) return false;
    let sx = 0;
    let sy = 0;
    for (const p of s.points) {
      sx += p.x;
      sy += p.y;
    }
    const cx = sx / s.points.length;
    const cy = sy / s.points.length;
    const inside =
      cx >= b.x - pad && cx <= b.x + b.w + pad && cy >= b.y - pad && cy <= b.y + b.h + pad;
    return !inside;
  });
}

export const QuickStampBar: React.FC<QuickStampBarProps> = ({
  strokes,
  disabled,
  onReplaceStrokes,
  forceOpen = false,
  highlighted = false,
  recommendedAction = null,
  onStampUsed,
}) => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (forceOpen) {
      setOpen(true);
    }
  }, [forceOpen]);

  const stampSlot = (slot: SlotKey, mlLabel: string) => {
    const cleaned = removeStrokesInSlot(strokes, slot);
    onReplaceStrokes([...cleaned, ...buildStampStrokes(slot, mlLabel)]);
    onStampUsed?.();
  };

  const stampPair = (slots: SlotKey[], mlLabel: string) => {
    let next = strokes;
    for (const s of slots) {
      next = removeStrokesInSlot(next, s);
      next = [...next, ...buildStampStrokes(s, mlLabel)];
    }
    onReplaceStrokes(next);
    onStampUsed?.();
  };

  const stampAllCardinals = () => {
    stampPair(CARDINAL_SLOTS, 'aug-position');
  };

  const recHighlightClass =
    'border-[#f59e0b] bg-[#fef3c7] ring-2 ring-[#f59e0b] animate-sigil-pulse';

  return (
    <div
      data-tutorial-target="quick-stamp-bar"
      className={`border-[3px] bg-white transition-colors ${
        highlighted ? 'border-[#f59e0b] pixel-shadow-sm' : 'border-[#111]'
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`w-full flex items-center justify-between px-3 py-2 text-left cursor-pointer ${
          highlighted
            ? 'bg-[#fef3c7] hover:bg-[#fde68a]'
            : 'bg-[#f3f3f3] hover:bg-[#e7e7e7]'
        }`}
      >
        <span className="font-px text-[9px] text-[#111]">
          {highlighted ? 'Quick Stamp Symbols · Tutorial Helper' : 'Quick Stamp Symbols'}
        </span>
        <span className="text-[16px] text-[#555]">{open ? 'Hide' : 'Open'}</span>
      </button>

      {open && (
        <div className="p-3 border-t-[3px] border-[#111] space-y-3 text-[16px]">
          <p className="text-[#555] leading-snug">
            {highlighted
              ? 'Tap the highlighted stamp below to place a clean, valid symbol straight onto your spell card!'
              : 'Stamps real ink strokes matching each official symbol cover onto the card so you can test stability stages, two-stage forms, or pair errors alongside freehand drawing.'}
          </p>

          <div>
            <div className="font-px text-[8px] text-[#555] mb-1.5">
              Center Effector (Stage 1 · +30%)
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {ELEMENTS_LIST.map((el) => {
                const ml = elementIdToMlLabel(el);
                const isRec =
                  (recommendedAction === 'fire-core' && el === 'FIRE') ||
                  (recommendedAction === 'water-counter' && el === 'WATER');
                return (
                  <button
                    key={el}
                    type="button"
                    disabled={disabled}
                    onClick={() => stampSlot('C', ml)}
                    className={`flex flex-col items-center justify-center gap-1 font-px text-[8px] py-1.5 px-1 border-2 hover:bg-[#f3f3f3] disabled:opacity-50 cursor-pointer ${
                      isRec ? recHighlightClass : 'border-[#111] bg-white'
                    }`}
                    style={{ color: ELEMENT_VISUALS[el].primaryColor }}
                  >
                    <img
                      src={SIGIL_COVER_IMAGES[ml]}
                      alt=""
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      className="w-7 h-7 object-contain"
                    />
                    <span>{ELEMENT_VISUALS[el].name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="font-px text-[8px] text-[#555] mb-1.5 flex items-center gap-1.5">
              <img
                src={SIGIL_COVER_IMAGES['aug-position']}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="w-4 h-4 object-contain"
              />
              <span>Position Anchors (Stage 2 · +7.5% each)</span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {CARDINAL_SLOTS.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  disabled={disabled}
                  onClick={() => stampSlot(slot, 'aug-position')}
                  className="font-px text-[8px] py-1.5 border-2 border-[#111] bg-white hover:bg-[#f3f3f3] disabled:opacity-50 cursor-pointer"
                >
                  +{slot}
                </button>
              ))}
              <button
                type="button"
                disabled={disabled}
                onClick={stampAllCardinals}
                className={`font-px text-[8px] py-1.5 border-2 disabled:opacity-50 cursor-pointer ${
                  recommendedAction === 'cardinal-anchors'
                    ? 'border-[#f59e0b] bg-[#f59e0b] text-[#111] ring-2 ring-[#111] animate-sigil-pulse'
                    : 'border-[#111] bg-[#111] text-white hover:bg-[#333]'
                }`}
              >
                All 4
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="font-px text-[8px] text-[#555] mb-1.5">
                Top Pair · 1st Form (NW+NE)
              </div>
              <div className="grid grid-cols-2 gap-1">
                {FORMS_LIST.map((fk) => {
                  const ml = formKeyToMlLabel(fk);
                  const isRec =
                    (recommendedAction === 'compress-pair' ||
                      recommendedAction === 'water-counter') &&
                    fk === 'compress';
                  return (
                    <button
                      key={`top-${fk}`}
                      type="button"
                      disabled={disabled}
                      onClick={() => stampPair(['NW', 'NE'], ml)}
                      className={`flex flex-col items-center justify-center gap-1 font-px text-[7.5px] py-1.5 px-1 border-2 hover:bg-[#f3f3f3] disabled:opacity-50 cursor-pointer ${
                        isRec ? recHighlightClass : 'border-[#111] bg-white'
                      }`}
                    >
                      <img
                        src={SIGIL_COVER_IMAGES[ml]}
                        alt=""
                        aria-hidden="true"
                        referrerPolicy="no-referrer"
                        className="w-6 h-6 object-contain"
                      />
                      <span>{FORM_SPECS[fk].displayLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="font-px text-[8px] text-[#555] mb-1.5">
                Bot Pair · 2nd Form (SW+SE)
              </div>
              <div className="grid grid-cols-2 gap-1">
                {FORMS_LIST.map((fk) => {
                  const ml = formKeyToMlLabel(fk);
                  const isRec = recommendedAction === 'bottom-form-pair';
                  return (
                    <button
                      key={`bot-${fk}`}
                      type="button"
                      disabled={disabled}
                      onClick={() => stampPair(['SW', 'SE'], ml)}
                      className={`flex flex-col items-center justify-center gap-1 font-px text-[7.5px] py-1.5 px-1 border-2 hover:bg-[#f3f3f3] disabled:opacity-50 cursor-pointer ${
                        isRec ? recHighlightClass : 'border-[#111] bg-white'
                      }`}
                    >
                      <img
                        src={SIGIL_COVER_IMAGES[ml]}
                        alt=""
                        aria-hidden="true"
                        referrerPolicy="no-referrer"
                        className="w-6 h-6 object-contain"
                      />
                      <span>{FORM_SPECS[fk].displayLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
