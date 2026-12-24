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
  activePlayer?: 0 | 1;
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
  activePlayer = 0,
  strokes,
  disabled,
  onReplaceStrokes,
  forceOpen = false,
  highlighted = false,
  recommendedAction = null,
  onStampUsed,
}) => {
  const isP1 = activePlayer === 0;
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

  const tileBorderCls = isP1
    ? 'border-[#991b1b] bg-white hover:bg-[#fef2f2]'
    : 'border-[#1e3a8a] bg-white hover:bg-[#eff6ff]';
  const headingCls = isP1 ? 'text-[#991b1b]' : 'text-[#1e3a8a]';

  return (
    <div
      data-tutorial-target="quick-stamp-bar"
      className={`border-[3px] transition-colors ${
        highlighted
          ? 'border-[#f59e0b] bg-white pixel-shadow-sm'
          : isP1
            ? 'border-[#991b1b] bg-[#fffafa] pixel-shadow-red-sm'
            : 'border-[#1e3a8a] bg-[#f8fbff] pixel-shadow-blue-sm'
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`w-full flex items-center justify-between px-3 py-2 text-left cursor-pointer transition-colors ${
          highlighted
            ? 'bg-[#fef3c7] hover:bg-[#fde68a]'
            : isP1
              ? 'bg-[#fee2e2] hover:bg-[#fecaca]'
              : 'bg-[#dbeafe] hover:bg-[#bfdbfe]'
        }`}
      >
        <span
          className={`font-px text-[9px] ${
            highlighted ? 'text-[#111]' : isP1 ? 'text-[#7f1d1d]' : 'text-[#1e3a8a]'
          }`}
        >
          {highlighted ? 'Quick Stamp Symbols · Tutorial Helper' : 'Quick Stamp Symbols'}
        </span>
        <span
          className={`text-[16px] ${
            highlighted ? 'text-[#555]' : isP1 ? 'text-[#7f1d1d]' : 'text-[#1e3a8a]'
          }`}
        >
          {open ? 'Hide' : 'Open'}
        </span>
      </button>

      {open && (
        <div
          className={`p-3 border-t-[3px] space-y-3 text-[16px] ${
            isP1 ? 'border-[#991b1b]' : 'border-[#1e3a8a]'
          }`}
        >
          <p className="text-[#555] leading-snug">
            {highlighted
              ? 'Tap the highlighted stamp below to place a clean, valid symbol straight onto your spell card!'
              : 'Stamps real ink strokes matching each official symbol cover onto the card so you can test stability stages, two-stage forms, or pair errors alongside freehand drawing.'}
          </p>

          <div>
            <div className={`font-px text-[8px] mb-1.5 ${headingCls}`}>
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
                    className={`flex flex-col items-center justify-center gap-1 font-px text-[8px] py-1.5 px-1 border-2 disabled:opacity-50 cursor-pointer ${
                      isRec ? recHighlightClass : tileBorderCls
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
            <div className={`font-px text-[8px] mb-1.5 flex items-center gap-1.5 ${headingCls}`}>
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
                  className={`font-px text-[8px] py-1.5 border-2 text-[#111] disabled:opacity-50 cursor-pointer ${tileBorderCls}`}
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
                    : isP1
                      ? 'border-[#7f1d1d] bg-[#b91c1c] text-white hover:bg-[#991b1b]'
                      : 'border-[#1e3a8a] bg-[#1d4ed8] text-white hover:bg-[#1e40af]'
                }`}
              >
                All 4
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className={`font-px text-[8px] mb-1.5 ${headingCls}`}>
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
                      className={`flex flex-col items-center justify-center gap-1 font-px text-[7.5px] py-1.5 px-1 border-2 text-[#111] disabled:opacity-50 cursor-pointer ${
                        isRec ? recHighlightClass : tileBorderCls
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
              <div className={`font-px text-[8px] mb-1.5 ${headingCls}`}>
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
                      className={`flex flex-col items-center justify-center gap-1 font-px text-[7.5px] py-1.5 px-1 border-2 text-[#111] disabled:opacity-50 cursor-pointer ${
                        isRec ? recHighlightClass : tileBorderCls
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
