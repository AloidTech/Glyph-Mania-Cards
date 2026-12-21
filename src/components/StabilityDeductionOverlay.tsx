import React from 'react';
import type { DeductedSigilInfo } from '../engine/glyphResolver';

export type StabilityDeductionChoice = 'cast' | 'pass';

export interface StabilityDeductionOverlayData {
  id: string;
  playerName: string;
  opponentName: string;
  isCounterMode: boolean;
  incomingSpellName?: string;
  deductedSlots: DeductedSigilInfo[];
  lostStabilityPercent: number;
  originalPotentialPercent: number;
  finalStabilityPercent: number;
  salvagedSolid: boolean;
}

interface StabilityDeductionOverlayProps {
  data: StabilityDeductionOverlayData | null;
  onResolve: (choice: StabilityDeductionChoice) => void;
}

const fmtPct = (v: number) => (Number.isInteger(v) ? `${v}%` : `${v.toFixed(1)}%`);

export const StabilityDeductionOverlay: React.FC<StabilityDeductionOverlayProps> = ({
  data,
  onResolve,
}) => {
  if (!data) return null;

  const hasDeductedSlots = data.deductedSlots.length > 0;

  return (
    <div
      key={data.id}
      role="dialog"
      aria-modal="true"
      aria-label="Time's Up Invalid Glyph Deduction"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
    >
      <div className="w-full max-w-[500px] bg-white border-[4px] border-[#d62828] pixel-shadow-red text-[#111] overflow-hidden">
        {/* Crimson Header */}
        <div className="bg-[#d62828] text-white px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-px text-[10px] sm:text-[11px] leading-snug">
              TIME&apos;S UP · {hasDeductedSlots ? 'SIGIL DEDUCTION' : 'INVALID GLYPH'}
            </div>
            <div className="text-[17px] text-white/95 truncate mt-0.5">
              {hasDeductedSlots
                ? `${data.playerName}'s glyph was unsolid — offending sigils pruned`
                : `${data.playerName} ran out of time without a valid Element core`}
            </div>
          </div>
          <span className="font-px text-[8px] border-2 border-white px-2 py-1 whitespace-nowrap shrink-0">
            PAUSED
          </span>
        </div>

        {/* Big Stability Loss Readout */}
        <div className="px-4 py-4 bg-[#fef2f2] border-b-[3px] border-[#111] flex items-center justify-between gap-4 tabular-nums">
          <div>
            <div className="font-px text-[8px] text-[#7f1d1d]">STABILITY DEDUCTED</div>
            <div className="font-px text-[22px] sm:text-[26px] text-[#d62828] mt-1 leading-none">
              -{fmtPct(data.lostStabilityPercent)}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[16px] text-[#555]">
              Potential: {fmtPct(data.originalPotentialPercent)}
            </div>
            <div className="font-px text-[11px] text-[#111] mt-1">
              Final: {fmtPct(data.finalStabilityPercent)}
            </div>
          </div>
        </div>

        {/* Deducted Slots Breakdown (or Missing Element Core Explanation) */}
        <div className="px-4 py-3.5 space-y-2 max-h-[220px] overflow-y-auto bg-white">
          <div className="font-px text-[8px] text-[#555]">
            {hasDeductedSlots
              ? `DEDUCTED SLOTS (${data.deductedSlots.length})`
              : 'MISSING REQUIRED CORE'}
          </div>

          {hasDeductedSlots ? (
            data.deductedSlots.map((item) => (
              <div
                key={item.slot}
                className="flex items-center justify-between gap-2 border-2 border-[#111] bg-[#fafafa] px-2.5 py-2 text-[17px] tabular-nums"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-px text-[8px] px-1.5 py-0.5 bg-[#d62828] text-white shrink-0">
                    {item.slot}
                  </span>
                  <span className="font-bold text-[#111] truncate">{item.displayLabel}</span>
                  <span className="text-[#555] truncate">· {item.reason}</span>
                </div>
                <span className="font-px text-[9px] text-[#d62828] shrink-0 whitespace-nowrap">
                  -{fmtPct(item.potentialStability)}
                </span>
              </div>
            ))
          ) : (
            <div className="flex items-center justify-between gap-2 border-2 border-[#111] bg-[#fafafa] px-2.5 py-2 text-[17px] tabular-nums">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-px text-[8px] px-1.5 py-0.5 bg-[#d62828] text-white shrink-0">
                  C
                </span>
                <span className="font-bold text-[#111]">Center Element</span>
                <span className="text-[#555] truncate">· Required to form a castable glyph</span>
              </div>
              <span className="font-px text-[9px] text-[#d62828] shrink-0 whitespace-nowrap">
                -30%
              </span>
            </div>
          )}
        </div>

        {/* Outcome Notice + Interactive Action Choices (stays open until user clicks) */}
        <div className="px-4 py-3.5 border-t-[3px] border-[#111] bg-[#fafafa] space-y-3">
          <p className="text-[17px] text-[#333] leading-snug">
            {data.salvagedSolid
              ? `After pruning invalid slots, your remaining glyph is solid at ${fmtPct(data.finalStabilityPercent)} stability. Choose whether to cast it or forfeit.`
              : data.isCounterMode
                ? `No valid Element core remained to counter. ${data.incomingSpellName ?? 'The incoming spell'} will resolve unopposed.`
                : `No valid Element core remained on the card. Turn will pass to ${data.opponentName}.`}
          </p>

          {data.salvagedSolid ? (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <button
                type="button"
                onClick={() => onResolve('cast')}
                className="pixel-btn flex-1 bg-[#111] text-white hover:bg-[#27272a] text-[9px] min-h-[46px] px-3 whitespace-nowrap cursor-pointer"
              >
                Cast Salvaged ({fmtPct(data.finalStabilityPercent)})
              </button>
              <button
                type="button"
                onClick={() => onResolve('pass')}
                className="pixel-btn bg-white text-[#111] hover:bg-[#f4f4f5] text-[9px] min-h-[46px] px-3 whitespace-nowrap cursor-pointer"
              >
                {data.isCounterMode ? 'Yield Counter' : 'Forfeit Turn'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onResolve('pass')}
              className="pixel-btn w-full bg-[#111] text-white hover:bg-[#27272a] text-[9.5px] min-h-[46px] px-4 whitespace-nowrap cursor-pointer"
            >
              {data.isCounterMode
                ? 'Continue to Arena →'
                : `Pass Turn to ${data.opponentName} →`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
