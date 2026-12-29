import React, { useMemo } from 'react';
import { assemblePhenomenon, createSideViewBasis } from '../engine/phenomenonEngine';
import {
  BASE_FORM_SPEC,
  CARDINAL_SLOTS,
  computeElementStunPenaltySec,
  ELEMENT_VISUALS,
  FORM_SPECS,
  formatSecondsShort,
  getTimeBracketStunMultiplier,
} from '../engine/sigilRegistry';
import type { ResolvedGlyph } from '../engine/types';
import { ExpandableText } from './ExpandableText';

interface StabilityPreviewPanelProps {
  activePlayer?: 0 | 1;
  glyph: ResolvedGlyph;
  castTimeSec?: number;
}

const EMISSION_LABELS: Record<ResolvedGlyph['emissionPattern'], string> = {
  SINGLE_CORE: 'Base Single Core',
  FOCUSED_SINGLE_STAGE: 'Single-Stage Pair',
  RESONANT_TWIN_STAGE: 'Resonant Twin Stage (4x Same)',
  DUAL_STAGE_CHAIN: 'Two-Stage Chain (Top → Bot)',
};

const StabilityPreviewPanelInner: React.FC<StabilityPreviewPanelProps> = ({
  activePlayer = 0,
  glyph,
  castTimeSec = 30,
}) => {
  const { stability } = glyph;
  const isP1 = activePlayer === 0;

  const preview = useMemo(() => {
    if (!glyph.solid || !glyph.element) return null;
    return assemblePhenomenon(
      glyph,
      { x: 0, y: 0, z: 0 },
      { x: 300, y: 0, z: 0 },
      createSideViewBasis(1),
    );
  }, [glyph]);

  const cardSet = new Set(glyph.validCardinals);

  return (
    <section
      className={`border-[3px] mland:border-2 p-3 mland:p-2 space-y-3 mland:space-y-1.5 transition-colors duration-200 ${
        isP1
          ? 'border-[#991b1b] bg-[#fffafa] pixel-shadow-red-sm'
          : 'border-[#1e3a8a] bg-[#f8fbff] pixel-shadow-blue-sm'
      }`}
    >
      {/* Header & Numeric Total */}
      <div className="flex items-baseline justify-between gap-2">
        <div>
          <h2
            className={`font-px text-[10px] mland:text-[8px] ${
              isP1 ? 'text-[#991b1b]' : 'text-[#1e3a8a]'
            }`}
          >
            Stability Stages
          </h2>
          <p className="text-[16px] mland:text-[12.5px] text-[#555] leading-tight">{stability.stageLabel}</p>
        </div>
        <div className="text-right tabular-nums">
          <div className="font-px text-[12px] mland:text-[9.5px] text-[#111]">{stability.totalPercent}%</div>
          <div className="text-[15px] mland:text-[12px] text-[#b45309] leading-tight">
            Misfire risk: {stability.failChancePercent}%
          </div>
        </div>
      </div>

      {/* 3-Stage Segmented Bar (30% / 30% / 40%) */}
      <div
        className={`grid grid-cols-10 gap-1 h-4 mland:h-2.5 border-2 p-0.5 ${
          isP1 ? 'border-[#7f1d1d] bg-[#fee2e2]' : 'border-[#1e3a8a] bg-[#dbeafe]'
        }`}
      >
        {/* Stage 1: Element (3 cols = 30%) */}
        <div
          className={`col-span-3 h-full transition-colors ${
            stability.elementPercent > 0 ? 'bg-[#15803d]' : 'bg-transparent'
          }`}
          title="Stage 1: Center Effector (+30%)"
        />
        {/* Stage 2: Cardinals (3 cols = 30%, proportional width inside) */}
        <div className="col-span-3 h-full bg-white/80 relative overflow-hidden">
          <div
            className={`h-full transition-all duration-150 ${
              isP1 ? 'bg-[#d62828]' : 'bg-[#1d4ed8]'
            }`}
            style={{ width: `${(stability.cardinalCount / 4) * 100}%` }}
            title={`Stage 2: Stationary Anchors (${stability.cardinalPercent}%)`}
          />
        </div>
        {/* Stage 3: Forms (4 cols = 40%) */}
        <div className="col-span-4 h-full bg-white/80 relative overflow-hidden">
          <div
            className={`h-full transition-all duration-150 ${
              isP1 ? 'bg-[#991b1b]' : 'bg-[#1e3a8a]'
            }`}
            style={{ width: `${(stability.formPercent / 40) * 100}%` }}
            title={`Stage 3: Diagonal Forms (${stability.formPercent}%)`}
          />
        </div>
      </div>

      {/* Stage Breakdown Details */}
      <div
        className={`grid grid-cols-3 gap-2 mland:gap-1.5 pt-1 border-t-2 text-[15px] mland:text-[12px] ${
          isP1 ? 'border-[#fecaca]' : 'border-[#bfdbfe]'
        }`}
      >
        <div>
          <div
            className={`font-px text-[7px] sm:text-[7.5px] mland:text-[6px] whitespace-nowrap ${
              isP1 ? 'text-[#991b1b]' : 'text-[#1e3a8a]'
            }`}
          >
            1. Effector
          </div>
          <div className="tabular-nums font-bold text-[#111]">
            +{stability.elementPercent}% / 30%
          </div>
          <div className="text-[#555] leading-tight">
            {glyph.element ? ELEMENT_VISUALS[glyph.element].name : 'Empty'}
          </div>
        </div>

        <div>
          <div
            className={`font-px text-[7px] sm:text-[7.5px] mland:text-[6px] whitespace-nowrap ${
              isP1 ? 'text-[#991b1b]' : 'text-[#1e3a8a]'
            }`}
          >
            2. Anchors
          </div>
          <div className="tabular-nums font-bold text-[#111]">
            +{stability.cardinalPercent}% / 30%
          </div>
          <div className="flex flex-wrap gap-0.5 sm:gap-1 mt-0.5">
            {CARDINAL_SLOTS.map((slot) => (
              <span
                key={slot}
                className={`font-px text-[7px] mland:text-[5.5px] px-1 mland:px-0.5 py-0.5 border ${
                  cardSet.has(slot)
                    ? isP1
                      ? 'border-[#7f1d1d] bg-[#d62828] text-white'
                      : 'border-[#1e3a8a] bg-[#1d4ed8] text-white'
                    : isP1
                      ? 'border-[#fca5a5] bg-white text-[#999]'
                      : 'border-[#93c5fd] bg-white text-[#999]'
                }`}
              >
                {slot}
              </span>
            ))}
          </div>
        </div>

        <div>
          <div
            className={`font-px text-[7px] sm:text-[7.5px] mland:text-[6px] whitespace-nowrap ${
              isP1 ? 'text-[#991b1b]' : 'text-[#1e3a8a]'
            }`}
          >
            3. Forms
          </div>
          <div className="tabular-nums font-bold text-[#111]">
            +{stability.formPercent}% / 40%
          </div>
          <div className="text-[#555] leading-tight tabular-nums">
            {stability.validFormCount}/4 paired
          </div>
        </div>
      </div>

      {/* Live Two-Stage Phenomenon Preview */}
      <div
        className={`border-t-[3px] mland:border-t-2 pt-2.5 mland:pt-1.5 ${
          isP1 ? 'border-[#991b1b]' : 'border-[#1e3a8a]'
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-1.5 mland:mb-1">
          <span
            className={`font-px text-[8.5px] mland:text-[7px] ${
              isP1 ? 'text-[#991b1b]' : 'text-[#1e3a8a]'
            }`}
          >
            Phenomenon Output
          </span>
          <span className="text-[15px] mland:text-[12px] text-[#555]">{EMISSION_LABELS[glyph.emissionPattern]}</span>
        </div>

        {preview ? (
          <div className="space-y-1.5 mland:space-y-1 text-[17px] mland:text-[13px]">
            <div
              className={`flex items-start justify-between border-2 px-2.5 py-1.5 mland:px-2 mland:py-1 gap-2 ${
                isP1
                  ? 'bg-[#fef2f2] border-[#991b1b]'
                  : 'bg-[#eff6ff] border-[#1e3a8a]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <ExpandableText
                  text={preview.blueprintSummary.spellName}
                  className="font-px text-[8.5px] mland:text-[7px] text-[#111] leading-snug"
                />
              </div>
              {preview.blueprintSummary.isWall ? (
                <span
                  className={`font-px text-[8.5px] mland:text-[7px] tabular-nums whitespace-nowrap shrink-0 ${
                    isP1 ? 'text-[#991b1b]' : 'text-[#1e3a8a]'
                  }`}
                >
                  +{preview.blueprintSummary.wallStrength} WALL
                </span>
              ) : (
                <span className="font-px text-[8.5px] mland:text-[7px] text-[#d62828] tabular-nums whitespace-nowrap shrink-0">
                  {preview.blueprintSummary.totalExpectedHitDamage} DMG
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5 mland:gap-1 text-[15px] mland:text-[12px]">
              <div
                className={`border p-1.5 ${
                  isP1
                    ? 'border-[#fecaca] bg-[#fff5f5]'
                    : 'border-[#bfdbfe] bg-[#eff6ff]'
                }`}
              >
                <div
                  className={`font-px text-[7px] ${
                    isP1 ? 'text-[#991b1b]' : 'text-[#1e3a8a]'
                  }`}
                >
                  Stage 1 (Top)
                </div>
                <div className="text-[#111] font-bold">
                  {glyph.forms.first ? FORM_SPECS[glyph.forms.first].displayLabel : 'Bolt (Default)'}
                </div>
                <div className="text-[#555] leading-tight">
                  {glyph.forms.first
                    ? FORM_SPECS[glyph.forms.first].stage1Summary
                    : BASE_FORM_SPEC.stage1Summary}
                </div>
              </div>

              <div
                className={`border p-1.5 ${
                  isP1
                    ? 'border-[#fecaca] bg-[#fff5f5]'
                    : 'border-[#bfdbfe] bg-[#eff6ff]'
                }`}
              >
                <div
                  className={`font-px text-[7px] ${
                    isP1 ? 'text-[#991b1b]' : 'text-[#1e3a8a]'
                  }`}
                >
                  Stage 2 (Bottom)
                </div>
                <div className="text-[#111] font-bold">
                  {glyph.forms.last ? FORM_SPECS[glyph.forms.last].displayLabel : 'None'}
                </div>
                <div className="text-[#555] leading-tight">
                  {glyph.forms.last
                    ? FORM_SPECS[glyph.forms.last].stage2Summary
                    : 'Add SW+SE pair for 2nd stage'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[15px] text-[#555] tabular-nums">
              {preview.blueprintSummary.isWall ? (
                <>
                  <span>Role: Vertical Defensive Wall (0 DMG to opponent)</span>
                  <span>Shield: +{preview.blueprintSummary.wallStrength}</span>
                </>
              ) : (
                <>
                  <span>
                    Status:{' '}
                    {preview.blueprintSummary.stage1.statusPayloads
                      .map(
                        (s) =>
                          `${s.label} (${s.tickDamage}/tick · ${(s.durationTicks / 10).toFixed(1)}s)`,
                      )
                      .join(', ')}
                    {glyph.element &&
                      (() => {
                        const dur =
                          preview.blueprintSummary.stage1.statusPayloads[0]?.durationTicks ??
                          preview.blueprintSummary.stage1.lifetimeTicks ??
                          24;
                        const stunSec = computeElementStunPenaltySec(glyph.element, dur, {
                          castTimeSec,
                        });
                        if (stunSec <= 0) return null;
                        const mult = getTimeBracketStunMultiplier(castTimeSec);
                        return (
                          <strong className="text-[#d62828] ml-1.5">
                            · Stun -{formatSecondsShort(stunSec)} (×{mult})
                          </strong>
                        );
                      })()}
                  </span>
                  <span>
                    Pierce:{' '}
                    {preview.blueprintSummary.stage1.shape.penetrationCount === Infinity
                      ? '∞'
                      : preview.blueprintSummary.stage1.shape.penetrationCount}
                  </span>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="text-[16px] text-[#b45309] border border-dashed border-[#b45309] bg-[#fffbeb] px-2.5 py-1.5">
            Resolve blocking issues in Fix Guide to assemble a solid phenomenon.
          </div>
        )}
      </div>
    </section>
  );
};

export const StabilityPreviewPanel = React.memo(StabilityPreviewPanelInner);
