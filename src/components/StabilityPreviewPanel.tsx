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
          ? 'border-[#991b1b] bg-[#efe0c2] pixel-shadow-red-sm'
          : 'border-[#1e3a8a] bg-[#efe0c2] pixel-shadow-blue-sm'
      }`}
    >
      {/* Header & Numeric Total */}
      <div className="flex items-baseline justify-between gap-2">
        <div>
          <h2
            className={`font-px text-[10px] mland:text-[8px] ${
              isP1 ? 'text-[#7f1d1d]' : 'text-[#1e3a8a]'
            }`}
          >
            Stability Stages
          </h2>
          <p className="text-[16px] mland:text-[12.5px] text-[#5a422d] leading-tight">{stability.stageLabel}</p>
        </div>
        <div className="text-right tabular-nums">
          <div className="font-px text-[12px] mland:text-[9.5px] text-[#1f150d]">{stability.totalPercent}%</div>
          <div className="text-[15px] mland:text-[12px] text-[#b45309] leading-tight">
            Misfire risk: {stability.failChancePercent}%
          </div>
        </div>
      </div>

      {/* 3-Stage Segmented Bar (30% / 30% / 40%) */}
      <div
        className={`grid grid-cols-10 gap-1 h-4 mland:h-2.5 border-2 p-0.5 bg-[#201710] ${
          isP1 ? 'border-[#7f1d1d]' : 'border-[#1e3a8a]'
        }`}
      >
        {/* Stage 1: Element (3 cols = 30%) */}
        <div
          className={`col-span-3 h-full transition-colors ${
            stability.elementPercent > 0 ? 'bg-[#22c55e]' : 'bg-[#fbf4e4]/15'
          }`}
          title="Stage 1: Center Effector (+30%)"
        />
        {/* Stage 2: Cardinals (3 cols = 30%, proportional width inside) */}
        <div className="col-span-3 h-full bg-[#fbf4e4]/15 relative overflow-hidden">
          <div
            className={`h-full transition-all duration-150 ${
              isP1 ? 'bg-[#d62828]' : 'bg-[#3b82f6]'
            }`}
            style={{ width: `${(stability.cardinalCount / 4) * 100}%` }}
            title={`Stage 2: Stationary Anchors (${stability.cardinalPercent}%)`}
          />
        </div>
        {/* Stage 3: Forms (4 cols = 40%) */}
        <div className="col-span-4 h-full bg-[#fbf4e4]/15 relative overflow-hidden">
          <div
            className={`h-full transition-all duration-150 ${
              isP1 ? 'bg-[#f4d18b]' : 'bg-[#c6984b]'
            }`}
            style={{ width: `${(stability.formPercent / 40) * 100}%` }}
            title={`Stage 3: Diagonal Forms (${stability.formPercent}%)`}
          />
        </div>
      </div>

      {/* Stage Breakdown Details */}
      <div
        className={`grid grid-cols-3 gap-2 mland:gap-1.5 pt-1 border-t-2 text-[15px] mland:text-[12px] ${
          isP1 ? 'border-[#c89f93]' : 'border-[#9fb2d1]'
        }`}
      >
        <div>
          <div
            className={`font-px text-[7px] sm:text-[7.5px] mland:text-[6px] whitespace-nowrap ${
              isP1 ? 'text-[#7f1d1d]' : 'text-[#1e3a8a]'
            }`}
          >
            1. Effector
          </div>
          <div className="tabular-nums font-bold text-[#1f150d]">
            +{stability.elementPercent}% / 30%
          </div>
          <div className="text-[#5a422d] leading-tight">
            {glyph.element ? ELEMENT_VISUALS[glyph.element].name : 'Empty'}
          </div>
        </div>

        <div>
          <div
            className={`font-px text-[7px] sm:text-[7.5px] mland:text-[6px] whitespace-nowrap ${
              isP1 ? 'text-[#7f1d1d]' : 'text-[#1e3a8a]'
            }`}
          >
            2. Anchors
          </div>
          <div className="tabular-nums font-bold text-[#1f150d]">
            +{stability.cardinalPercent}% / 30%
          </div>
          <div className="flex flex-wrap gap-0.5 sm:gap-1 mt-0.5">
            {CARDINAL_SLOTS.map((slot) => (
              <span
                key={slot}
                className={`font-px text-[7px] mland:text-[5.5px] px-1 mland:px-0.5 py-0.5 border ${
                  cardSet.has(slot)
                    ? isP1
                      ? 'border-[#7f1d1d] bg-[#b91c1c] text-[#fbf4e4]'
                      : 'border-[#1e3a8a] bg-[#1d4ed8] text-[#fbf4e4]'
                    : isP1
                      ? 'border-[#c89f93] bg-[#fbf4e4] text-[#8b7257]'
                      : 'border-[#9fb2d1] bg-[#fbf4e4] text-[#8b7257]'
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
              isP1 ? 'text-[#7f1d1d]' : 'text-[#1e3a8a]'
            }`}
          >
            3. Forms
          </div>
          <div className="tabular-nums font-bold text-[#1f150d]">
            +{stability.formPercent}% / 40%
          </div>
          <div className="text-[#5a422d] leading-tight tabular-nums">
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
              isP1 ? 'text-[#7f1d1d]' : 'text-[#1e3a8a]'
            }`}
          >
            Phenomenon Output
          </span>
          <span className="text-[15px] mland:text-[12px] text-[#5a422d]">{EMISSION_LABELS[glyph.emissionPattern]}</span>
        </div>

        <div className="h-[158px] mland:h-[122px] flex flex-col justify-between overflow-hidden">
          {preview ? (
            <div className="flex flex-col gap-1.5 mland:gap-1 h-full text-[17px] mland:text-[13px]">
              <div
                className={`h-[34px] mland:h-[26px] shrink-0 flex items-center justify-between border-2 px-2.5 mland:px-2 gap-2 overflow-hidden ${
                  isP1
                    ? 'bg-[#fbf4e4] border-[#991b1b]'
                    : 'bg-[#fbf4e4] border-[#1e3a8a]'
                }`}
              >
                <div
                  title={preview.blueprintSummary.spellName}
                  className="min-w-0 flex-1 font-px text-[8.5px] mland:text-[7px] text-[#1f150d] leading-none truncate"
                >
                  {preview.blueprintSummary.spellName}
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
                  <span className="font-px text-[8.5px] mland:text-[7px] text-[#b91c1c] tabular-nums whitespace-nowrap shrink-0">
                    {preview.blueprintSummary.totalExpectedHitDamage} DMG
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1.5 mland:gap-1 shrink-0">
                {(() => {
                  const s1Title = glyph.forms.first
                    ? FORM_SPECS[glyph.forms.first].displayLabel
                    : 'Bolt (Default)';
                  const s1Summary = glyph.forms.first
                    ? FORM_SPECS[glyph.forms.first].stage1Summary
                    : BASE_FORM_SPEC.stage1Summary;
                  const s2Title = glyph.forms.last
                    ? FORM_SPECS[glyph.forms.last].displayLabel
                    : 'None';
                  const s2Summary = glyph.forms.last
                    ? FORM_SPECS[glyph.forms.last].stage2Summary
                    : 'Add SW+SE pair for 2nd stage';
                  const boxCls = `h-[88px] mland:h-[68px] flex flex-col justify-start gap-0.5 overflow-hidden border p-1.5 mland:p-1 ${
                    isP1
                      ? 'border-[#c89f93] bg-[#faf3e2]'
                      : 'border-[#9fb2d1] bg-[#faf3e2]'
                  }`;
                  const labelCls = `font-px text-[7px] mland:text-[6px] shrink-0 whitespace-nowrap truncate ${
                    isP1 ? 'text-[#7f1d1d]' : 'text-[#1e3a8a]'
                  }`;
                  return (
                    <>
                      <div className={boxCls} title={`${s1Title}: ${s1Summary}`}>
                        <div className={labelCls}>Stage 1 (Top)</div>
                        <div className="text-[#1f150d] font-bold text-[14px] mland:text-[11px] leading-tight shrink-0 truncate">
                          {s1Title}
                        </div>
                        <div className="text-[#5a422d] text-[13px] mland:text-[10.5px] leading-tight line-clamp-2 min-h-0 flex-1 overflow-hidden">
                          {s1Summary}
                        </div>
                      </div>

                      <div className={boxCls} title={`${s2Title}: ${s2Summary}`}>
                        <div className={labelCls}>Stage 2 (Bottom)</div>
                        <div className="text-[#1f150d] font-bold text-[14px] mland:text-[11px] leading-tight shrink-0 truncate">
                          {s2Title}
                        </div>
                        <div className="text-[#5a422d] text-[13px] mland:text-[10.5px] leading-tight line-clamp-2 min-h-0 flex-1 overflow-hidden">
                          {s2Summary}
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>

              <div className="h-[24px] mland:h-[18px] shrink-0 flex flex-nowrap items-center justify-between gap-2 text-[14px] mland:text-[11px] text-[#5a422d] tabular-nums overflow-hidden">
                {preview.blueprintSummary.isWall ? (
                  <>
                    <span
                      className="min-w-0 flex-1 truncate"
                      title="Role: Vertical Defensive Wall (0 DMG to opponent)"
                    >
                      Role: Vertical Defensive Wall (0 DMG)
                    </span>
                    <span className="shrink-0 whitespace-nowrap">
                      Shield: +{preview.blueprintSummary.wallStrength}
                    </span>
                  </>
                ) : (
                  (() => {
                    const statusText = preview.blueprintSummary.stage1.statusPayloads
                      .map(
                        (s) =>
                          `${s.label} (${s.tickDamage}/tick · ${(s.durationTicks / 10).toFixed(1)}s)`,
                      )
                      .join(', ');
                    const stunSec = glyph.element
                      ? computeElementStunPenaltySec(
                          glyph.element,
                          preview.blueprintSummary.stage1.statusPayloads[0]?.durationTicks ??
                            preview.blueprintSummary.stage1.lifetimeTicks ??
                            24,
                          { castTimeSec },
                        )
                      : 0;
                    const mult = getTimeBracketStunMultiplier(castTimeSec);
                    const fullStatusTitle =
                      stunSec > 0
                        ? `Status: ${statusText} · Stun -${formatSecondsShort(stunSec)} (×${mult})`
                        : `Status: ${statusText}`;
                    return (
                      <>
                        <span className="min-w-0 flex-1 truncate" title={fullStatusTitle}>
                          Status: {statusText}
                          {stunSec > 0 && (
                            <strong className="text-[#b91c1c] ml-1.5">
                              · Stun -{formatSecondsShort(stunSec)} (×{mult})
                            </strong>
                          )}
                        </span>
                        <span className="shrink-0 whitespace-nowrap">
                          Pierce:{' '}
                          {preview.blueprintSummary.stage1.shape.penetrationCount === Infinity
                            ? '∞'
                            : preview.blueprintSummary.stage1.shape.penetrationCount}
                        </span>
                      </>
                    );
                  })()
                )}
              </div>
            </div>
          ) : (
            <div className="h-full flex items-center justify-center text-center text-[15px] mland:text-[12px] text-[#8a4f0a] border border-dashed border-[#b45309] bg-[#fdf4dd] px-3">
              Resolve blocking issues in Fix Guide to assemble a solid phenomenon.
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export const StabilityPreviewPanel = React.memo(StabilityPreviewPanelInner);
