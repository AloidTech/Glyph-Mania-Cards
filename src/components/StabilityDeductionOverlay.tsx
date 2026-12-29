import React from 'react';
import type { DeductedSigilInfo } from '../engine/glyphResolver';
import { ExpandableText } from './ExpandableText';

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
  /** True when viewing the opponent's timeout deduction (read-only status modal). */
  readOnly?: boolean;
  /** Optional server auto-forfeit countdown seconds (online anti-AFK protection). */
  autoResolveSecondsLeft?: number;
  /** Disables buttons while sending choice to server. */
  submitting?: boolean;
  onResolve: (choice: StabilityDeductionChoice) => void;
}

const fmtPct = (v: number) => (Number.isInteger(v) ? `${v}%` : `${v.toFixed(1)}%`);

export const StabilityDeductionOverlay: React.FC<StabilityDeductionOverlayProps> = ({
  data,
  readOnly = false,
  autoResolveSecondsLeft,
  submitting = false,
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
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0d0805]/75"
    >
      <div className="w-full max-w-[500px] bg-[#efe0c2] border-[4px] border-[#991b1b] outline outline-2 outline-[#1f150d] pixel-shadow-red text-[#1f150d] overflow-hidden">
        {/* Espresso-Crimson Header */}
        <div className="bg-[#7f1d1d] text-[#fbf4e4] px-4 py-3.5 border-b-[3px] border-[#1f150d] flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="font-px text-[10px] sm:text-[11px] leading-snug text-[#fde68a]">
              TIME&apos;S UP · {hasDeductedSlots ? 'SIGIL DEDUCTION' : 'INVALID GLYPH'}
            </div>
            <ExpandableText
              text={
                hasDeductedSlots
                  ? `${data.playerName}'s glyph was unsolid — offending sigils pruned`
                  : `${data.playerName} ran out of time without a valid Effector sigil`
              }
              className="text-[17px] text-[#f3e8d6] mt-0.5 leading-snug"
              resetKey={data.id}
            />
          </div>
          <span className="font-px text-[8px] border-2 border-[#f4d18b] bg-[#201710] text-[#f4d18b] px-2 py-1 whitespace-nowrap shrink-0">
            PAUSED
          </span>
        </div>

        {/* Big Stability Loss Readout */}
        <div className="px-4 py-4 bg-[#f5decb] border-b-[3px] border-[#4f3a26] flex items-center justify-between gap-4 tabular-nums">
          <div>
            <div className="font-px text-[8px] text-[#7f1d1d]">STABILITY DEDUCTED</div>
            <div className="font-px text-[22px] sm:text-[26px] text-[#b91c1c] mt-1 leading-none">
              -{fmtPct(data.lostStabilityPercent)}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[16px] text-[#5e4730]">
              Potential: {fmtPct(data.originalPotentialPercent)}
            </div>
            <div className="font-px text-[11px] text-[#1f150d] mt-1">
              Final: {fmtPct(data.finalStabilityPercent)}
            </div>
          </div>
        </div>

        {/* Deducted Slots Breakdown (or Missing Element Core Explanation) */}
        <div className="px-4 py-3.5 space-y-2 max-h-[220px] overflow-y-auto bg-[#efe0c2]">
          <div className="font-px text-[8px] text-[#5e4730]">
            {hasDeductedSlots
              ? `DEDUCTED SLOTS (${data.deductedSlots.length})`
              : 'MISSING REQUIRED EFFECTOR'}
          </div>

          {hasDeductedSlots ? (
            data.deductedSlots.map((item) => (
              <div
                key={item.slot}
                className="flex items-start justify-between gap-2 border-2 border-[#4f3a26] bg-[#fbf4e4] px-2.5 py-2 text-[17px] tabular-nums"
              >
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <span className="font-px text-[8px] px-1.5 py-0.5 bg-[#991b1b] text-[#fbf4e4] shrink-0 mt-0.5">
                    {item.slot}
                  </span>
                  <div className="min-w-0 flex-1">
                    <ExpandableText
                      text={`${item.displayLabel} · ${item.reason}`}
                      className="text-[#1f150d] leading-snug"
                      resetKey={`${data.id}-${item.slot}`}
                    />
                  </div>
                </div>
                <span className="font-px text-[9px] text-[#b91c1c] shrink-0 whitespace-nowrap mt-0.5">
                  -{fmtPct(item.potentialStability)}
                </span>
              </div>
            ))
          ) : (
            <div className="flex items-start justify-between gap-2 border-2 border-[#4f3a26] bg-[#fbf4e4] px-2.5 py-2 text-[17px] tabular-nums">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <span className="font-px text-[8px] px-1.5 py-0.5 bg-[#991b1b] text-[#fbf4e4] shrink-0 mt-0.5">
                  C
                </span>
                <div className="min-w-0 flex-1">
                  <ExpandableText
                    text="Center Effector · Required to define the phenomenon's effects"
                    className="text-[#1f150d] leading-snug"
                    resetKey={data.id}
                  />
                </div>
              </div>
              <span className="font-px text-[9px] text-[#b91c1c] shrink-0 whitespace-nowrap mt-0.5">
                -30%
              </span>
            </div>
          )}
        </div>

        {/* Outcome Notice + Interactive Action Choices (stays open until user clicks) */}
        <div className="px-4 py-3.5 border-t-[3px] border-[#4f3a26] bg-[#e7d5b2] space-y-3">
          <p className="text-[17px] text-[#2d1e12] leading-snug">
            {readOnly
              ? data.salvagedSolid
                ? `${data.playerName}'s time expired with an unsolid glyph. Invalid sigils were pruned to ${fmtPct(data.finalStabilityPercent)} stability — waiting for ${data.playerName} to Cast Salvaged or Forfeit.`
                : data.isCounterMode
                  ? `${data.playerName}'s counter timer expired with no valid Effector sigil. ${data.incomingSpellName ?? 'Your spell'} will resolve unopposed once they confirm.`
                  : `${data.playerName}'s timer expired with no valid Effector sigil — round forfeited. Waiting for ${data.playerName} to confirm.`
              : data.salvagedSolid
                ? `After pruning invalid slots, your remaining glyph is solid at ${fmtPct(data.finalStabilityPercent)} stability. Choose whether to cast it or forfeit.`
                : data.isCounterMode
                  ? `No valid Effector sigil remained to counter. ${data.incomingSpellName ?? 'The incoming spell'} will resolve unopposed.`
                  : `No valid Effector sigil remained on the card. Round forfeited — turn will pass to ${data.opponentName}.`}
          </p>

          {readOnly ? (
            <div className="w-full border-[3px] border-[#4f3a26] bg-[#fbf4e4] px-3.5 py-2.5 flex items-center justify-between gap-2 tabular-nums">
              <div className="min-w-0 flex-1">
                <ExpandableText
                  text={`WAITING FOR ${data.playerName.toUpperCase()}…`}
                  className="font-px text-[8.5px] text-[#1f150d] leading-snug"
                  resetKey={data.id}
                />
              </div>
              {autoResolveSecondsLeft !== undefined && (
                <span className="font-px text-[8px] text-[#5e4730] whitespace-nowrap shrink-0">
                  Auto-continue {autoResolveSecondsLeft}s
                </span>
              )}
            </div>
          ) : data.salvagedSolid ? (
            <div className="space-y-2">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => onResolve('cast')}
                  className="pixel-btn flex-1 bg-[#241a11] text-[#f4d18b] hover:bg-[#34261a] text-[9px] min-h-[46px] px-3 whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {submitting ? 'Sending…' : `Cast Salvaged (${fmtPct(data.finalStabilityPercent)})`}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => onResolve('pass')}
                  className="pixel-btn bg-[#fbf4e4] text-[#1f150d] hover:bg-[#dcc39a] text-[9px] min-h-[46px] px-3 whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {data.isCounterMode ? 'Yield Counter' : 'Forfeit Round'}
                </button>
              </div>
              {autoResolveSecondsLeft !== undefined && (
                <div className="text-right text-[14px] text-[#5e4730] tabular-nums">
                  Auto-forfeits in {autoResolveSecondsLeft}s if no choice is made
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => onResolve('pass')}
                className="pixel-btn w-full bg-[#241a11] text-[#f4d18b] hover:bg-[#34261a] text-[9.5px] min-h-[46px] px-4 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {submitting
                  ? 'Sending…'
                  : data.isCounterMode
                    ? 'Forfeit Counter & Continue to Arena →'
                    : `Forfeit Round & Pass to ${data.opponentName} →`}
              </button>
              {autoResolveSecondsLeft !== undefined && (
                <div className="text-right text-[14px] text-[#5e4730] tabular-nums">
                  Auto-continues in {autoResolveSecondsLeft}s
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
