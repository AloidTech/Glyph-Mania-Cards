import React, { useEffect, useRef, useState } from 'react';
import { MIN_SOLID_CONFIDENCE } from '../engine/sigilRegistry';
import type { GlyphIssue, IngestedReading, ResolvedGlyph, SlotKey } from '../engine/types';
import { ExpandableText } from './ExpandableText';

interface DiagnosticsTabsProps {
  activePlayer?: 0 | 1;
  glyph: ResolvedGlyph;
  reading: IngestedReading | null;
  recognizerMode: 'loading' | 'tfjs' | 'geometric-fallback';
  recognizerNote: string;
  activeIssueId: string | null;
  focusUserTabSeq?: number;
  onSelectIssue: (issue: GlyphIssue | null) => void;
  onLoadModelWeights: (file: File) => Promise<{ ok: boolean; message: string }>;
}

const SLOT_ORDER: SlotKey[] = ['NW', 'N', 'NE', 'W', 'C', 'E', 'SW', 'S', 'SE'];

export const DiagnosticsTabs: React.FC<DiagnosticsTabsProps> = ({
  activePlayer = 0,
  glyph,
  reading,
  recognizerMode,
  recognizerNote,
  activeIssueId,
  focusUserTabSeq = 0,
  onSelectIssue,
  onLoadModelWeights,
}) => {
  const isP1 = activePlayer === 0;
  const [tab, setTab] = useState<'user' | 'console'>('user');
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (focusUserTabSeq > 0) {
      setTab('user');
    }
  }, [focusUserTabSeq]);

  const handleIssueClick = (issue: GlyphIssue) => {
    if (activeIssueId === issue.id) {
      onSelectIssue(null);
    } else {
      onSelectIssue(issue);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadStatus('Loading QuickDraw weights shard…');
    const result = await onLoadModelWeights(file);
    setUploadStatus(result.message);
  };

  const errorCount = glyph.blockingErrors.length;
  const warnCount = glyph.warnings.length;
  const totalCount = glyph.issues.length;
  const minConfPct = Math.round(MIN_SOLID_CONFIDENCE * 100);

  const orderedSigils = reading
    ? SLOT_ORDER.filter((slot) => Boolean(reading.sigils[slot])).map(
        (slot) => reading.sigils[slot]!,
      )
    : [];

  return (
    <section
      className={`border-[3px] flex flex-col transition-colors duration-200 ${
        isP1
          ? 'border-[#991b1b] bg-[#fffafa] pixel-shadow-red-sm'
          : 'border-[#1e3a8a] bg-[#f8fbff] pixel-shadow-blue-sm'
      }`}
    >
      {/* Tab Bar */}
      <div
        className={`flex items-center justify-between border-b-[3px] ${
          isP1
            ? 'border-[#991b1b] bg-[#fee2e2]'
            : 'border-[#1e3a8a] bg-[#dbeafe]'
        }`}
      >
        <div className="flex">
          <button
            type="button"
            onClick={() => setTab('user')}
            className={`font-px text-[9px] px-3 py-2.5 border-r-[3px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              isP1 ? 'border-[#991b1b]' : 'border-[#1e3a8a]'
            } ${
              tab === 'user'
                ? isP1
                  ? 'bg-[#b91c1c] text-white'
                  : 'bg-[#1d4ed8] text-white'
                : isP1
                  ? 'bg-[#fee2e2] text-[#7f1d1d] hover:bg-[#fecaca]'
                  : 'bg-[#dbeafe] text-[#1e3a8a] hover:bg-[#bfdbfe]'
            }`}
          >
            Fix Guide ({totalCount})
          </button>
          <button
            type="button"
            onClick={() => setTab('console')}
            className={`font-px text-[9px] px-3 py-2.5 border-r-[3px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              isP1 ? 'border-[#991b1b]' : 'border-[#1e3a8a]'
            } ${
              tab === 'console'
                ? isP1
                  ? 'bg-[#b91c1c] text-white'
                  : 'bg-[#1d4ed8] text-white'
                : isP1
                  ? 'bg-[#fee2e2] text-[#7f1d1d] hover:bg-[#fecaca]'
                  : 'bg-[#dbeafe] text-[#1e3a8a] hover:bg-[#bfdbfe]'
            }`}
          >
            Dev Console ({totalCount})
          </button>
        </div>

        {activeIssueId && (
          <button
            type="button"
            onClick={() => onSelectIssue(null)}
            className={`font-px text-[8px] px-2.5 py-1 mr-1.5 bg-white border-2 whitespace-nowrap shrink-0 cursor-pointer ${
              isP1
                ? 'border-[#7f1d1d] text-[#7f1d1d] hover:bg-[#fee2e2]'
                : 'border-[#1e3a8a] text-[#1e3a8a] hover:bg-[#dbeafe]'
            }`}
          >
            Clear Focus
          </button>
        )}
      </div>

      {/* Tab Content */}
      <div className="p-3 max-h-[320px] overflow-y-auto space-y-2">
        {tab === 'user' ? (
          <>
            {glyph.issues.length === 0 ? (
              <div className="p-2.5 border-2 border-[#15803d] bg-[#f0fdf4] text-[#14532d]">
                <div className="font-px text-[9px]">Glyph Solid — Ready to Cast</div>
                <p className="mt-1 text-[18px] leading-snug">
                  All sigils passed solidity and {minConfPct}%+ clarity checks. Add Stationary
                  anchors or matching form pairs to raise stability toward 100%.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between text-[16px] text-[#555]">
                  <span>Click any issue to highlight its sigil box on the card.</span>
                  <span className="tabular-nums">
                    {errorCount} err · {warnCount} warn
                  </span>
                </div>
                {glyph.issues.map((issue) => {
                  const isActive = activeIssueId === issue.id;
                  const isErr = issue.severity === 'error';
                  return (
                    <button
                      key={issue.id}
                      id={`issue-item-${issue.id}`}
                      type="button"
                      onClick={() => handleIssueClick(issue)}
                      className={`w-full text-left p-2.5 border-2 transition-colors ${
                        isActive
                          ? 'border-[#d62828] bg-[#fef2f2]'
                          : isErr
                            ? 'border-[#111] bg-white hover:bg-[#fff7ed]'
                            : 'border-[#b45309] bg-[#fffbeb] hover:bg-[#fef3c7]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-px text-[8px] ${
                            isErr ? 'text-[#d62828]' : 'text-[#b45309]'
                          }`}
                        >
                          {isErr ? 'BLOCKING' : 'WARNING'} · {issue.slots.join(' + ')}
                        </span>
                        <span className="text-[15px] text-[#555] underline">
                          {isActive ? 'Highlighting' : 'Locate'}
                        </span>
                      </div>
                      <p className="mt-1 text-[18px] leading-snug text-[#111]">
                        {issue.userMessage}
                      </p>
                    </button>
                  );
                })}
              </>
            )}
          </>
        ) : (
          <div className="space-y-2.5 font-mono text-[12px] leading-relaxed">
            {/* Engine Status + Optional group1-shard1of1.bin Loader */}
            <div className="border border-[#111] bg-[#18181b] text-[#e4e4e7] p-2.5 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="text-[#a1a1aa] break-words">
                  recognizer: <span className="text-white">{recognizerNote}</span>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`px-2 py-1 text-[10px] font-bold border shrink-0 whitespace-nowrap ${
                    recognizerMode === 'tfjs'
                      ? 'border-[#52525b] bg-[#27272a] text-[#d4d4d8] hover:bg-[#3f3f46]'
                      : 'border-[#f59e0b] bg-[#f59e0b] text-[#111] hover:bg-[#fbbf24]'
                  }`}
                >
                  {recognizerMode === 'tfjs' ? 'Reload .bin' : 'Load group1-shard1of1.bin'}
                </button>
              </div>
              <div className="text-[#a1a1aa]">
                source={reading?.source ?? 'idle'} · solid={String(glyph.solid)} · minConf=
                {minConfPct}% · stability={glyph.stability.totalPercent}% (el=
                {glyph.stability.elementPercent}, card={glyph.stability.cardinalCount}/4 [
                {glyph.stability.cardinalPercent}%], form={glyph.stability.validFormCount}/4 [
                {glyph.stability.formPercent}%])
              </div>
              <div className="text-[#a1a1aa]">
                mode={glyph.movementMode} · first={glyph.forms.first ?? 'null'} · last=
                {glyph.forms.last ?? 'null'} · pattern={glyph.emissionPattern}
              </div>
              {uploadStatus && (
                <div className="text-[#fde68a] pt-1 border-t border-[#27272a]">{uploadStatus}</div>
              )}
            </div>

            {/* Validation Issues */}
            {glyph.issues.length === 0 ? (
              <div className="p-2 border border-[#15803d] bg-[#f0fdf4] text-[#14532d]">
                [OK] 0 validation exceptions. All segmented slots passed role, parity, and{' '}
                {minConfPct}%+ confidence checks.
              </div>
            ) : (
              glyph.issues.map((issue) => {
                const isActive = activeIssueId === issue.id;
                return (
                  <button
                    key={`dev-${issue.id}`}
                    type="button"
                    onClick={() => handleIssueClick(issue)}
                    className={`w-full text-left p-2 border transition-colors ${
                      isActive
                        ? 'border-[#d62828] bg-[#fef2f2]'
                        : 'border-[#52525b] bg-[#fafafa] hover:bg-[#f4f4f5]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-bold text-[#111]">
                      <span>
                        {issue.severity.toUpperCase()} · {issue.code}
                      </span>
                      <span className="text-[#d62828]">slots=[{issue.slots.join(',')}]</span>
                    </div>
                    <div className="mt-0.5 text-[#27272a] break-words">{issue.devMessage}</div>
                    <div className="mt-1 text-[11px] text-[#52525b] break-words whitespace-pre-wrap">
                      meta: {JSON.stringify(issue.devMeta)?.replace(/,/g, ', ')}
                    </div>
                  </button>
                );
              })
            )}

            {/* Crisp Cutout & 28x28 CNN Input Inspector */}
            {orderedSigils.length > 0 && (
              <div className="border border-[#d4d4d8] bg-[#fafafa] p-2 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#111]">
                    Cutout &amp; 28×28 Tensor Inspector ({orderedSigils.length})
                  </span>
                  <span className="text-[10px] text-[#52525b]">Crop | 28×28 Input</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {orderedSigils.map((sg) => {
                    const confPct = Math.round(sg.confidence * 100);
                    const lowConf = sg.confidence < MIN_SOLID_CONFIDENCE;
                    return (
                      <div
                        key={`cut-${sg.slot}`}
                        className={`flex items-center gap-2 p-1.5 border bg-white ${
                          lowConf ? 'border-[#d62828]' : 'border-[#d4d4d8]'
                        }`}
                      >
                        <div className="flex items-center gap-1 shrink-0">
                          {sg.cutoutDataUrl && (
                            <img
                              src={sg.cutoutDataUrl}
                              alt={`${sg.slot} cutout`}
                              title="Isolated crisp cutout"
                              className="w-10 h-10 border border-[#111] bg-white object-contain"
                            />
                          )}
                          {sg.tensorPreviewDataUrl && (
                            <img
                              src={sg.tensorPreviewDataUrl}
                              alt={`${sg.slot} 28x28 tensor`}
                              title="Normalized 28x28 CNN input"
                              className="w-10 h-10 border border-[#111] bg-white object-contain"
                              style={{ imageRendering: 'pixelated' }}
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 text-[11px] leading-tight">
                          <ExpandableText
                            text={`[${sg.slot}] ${sg.displayLabel}`}
                            className="font-bold text-[#111]"
                          />
                          <ExpandableText text={sg.mlLabel} className="text-[#52525b]" />
                          <div className="flex items-center justify-between mt-0.5 tabular-nums">
                            <span
                              className={
                                lowConf ? 'font-bold text-[#d62828]' : 'font-bold text-[#15803d]'
                              }
                            >
                              {confPct}% {lowConf ? `(<${minConfPct}%)` : 'OK'}
                            </span>
                            {typeof sg.pixelCount === 'number' && (
                              <span className="text-[#71717a]">{sg.pixelCount}px</span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
