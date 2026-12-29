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
  isAdmin?: boolean;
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
  isAdmin = false,
}) => {
  const isP1 = activePlayer === 0;
  const [tab, setTab] = useState<'user' | 'console'>('user');
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (focusUserTabSeq > 0 || !isAdmin) {
      setTab('user');
    }
  }, [focusUserTabSeq, isAdmin]);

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
          ? 'border-[#991b1b] bg-[#efe0c2] pixel-shadow-red-sm'
          : 'border-[#1e3a8a] bg-[#efe0c2] pixel-shadow-blue-sm'
      }`}
    >
      {/* Tab Bar */}
      <div
        className={`flex items-center justify-between border-b-[3px] ${
          isP1
            ? 'border-[#991b1b] bg-[#e8cfc2]'
            : 'border-[#1e3a8a] bg-[#d6deec]'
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
                  ? 'bg-[#b91c1c] text-[#fbf4e4]'
                  : 'bg-[#1d4ed8] text-[#fbf4e4]'
                : isP1
                  ? 'bg-[#e8cfc2] text-[#7f1d1d] hover:bg-[#dfbeba]'
                  : 'bg-[#d6deec] text-[#1e3a8a] hover:bg-[#c4d0e6]'
            }`}
          >
            Fix Guide ({totalCount})
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setTab('console')}
              className={`font-px text-[9px] px-3 py-2.5 border-r-[3px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isP1 ? 'border-[#991b1b]' : 'border-[#1e3a8a]'
              } ${
                tab === 'console'
                  ? isP1
                    ? 'bg-[#b91c1c] text-[#fbf4e4]'
                    : 'bg-[#1d4ed8] text-[#fbf4e4]'
                  : isP1
                    ? 'bg-[#e8cfc2] text-[#7f1d1d] hover:bg-[#dfbeba]'
                    : 'bg-[#d6deec] text-[#1e3a8a] hover:bg-[#c4d0e6]'
              }`}
            >
              Dev Console ({totalCount})
            </button>
          )}
        </div>

        {activeIssueId && (
          <button
            type="button"
            onClick={() => onSelectIssue(null)}
            className={`font-px text-[8px] px-2.5 py-1 mr-1.5 bg-[#fbf4e4] border-2 whitespace-nowrap shrink-0 cursor-pointer ${
              isP1
                ? 'border-[#7f1d1d] text-[#7f1d1d] hover:bg-[#f2d6cf]'
                : 'border-[#1e3a8a] text-[#1e3a8a] hover:bg-[#d6deec]'
            }`}
          >
            Clear Focus
          </button>
        )}
      </div>

      {/* Tab Content */}
      <div className="p-3 max-h-[320px] overflow-y-auto space-y-2">
        {!isAdmin || tab === 'user' ? (
          <>
            {glyph.issues.length === 0 ? (
              <div className="p-2.5 border-2 border-[#3f6b28] bg-[#e9f2e1] text-[#1d3b12]">
                <div className="font-px text-[9px]">Glyph Solid — Ready to Cast</div>
                <p className="mt-1 text-[18px] leading-snug">
                  All sigils passed solidity and {minConfPct}%+ clarity checks. Add Stationary
                  anchors or matching form pairs to raise stability toward 100%.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between text-[16px] text-[#5a422d]">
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
                          ? 'border-[#d62828] bg-[#f8e6e2]'
                          : isErr
                            ? 'border-[#6c5136] bg-[#fbf4e4] hover:bg-[#f2e4c7]'
                            : 'border-[#b45309] bg-[#fdf4dd] hover:bg-[#f7e7bc]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-px text-[8px] ${
                            isErr ? 'text-[#b91c1c]' : 'text-[#b45309]'
                          }`}
                        >
                          {isErr ? 'BLOCKING' : 'WARNING'} · {issue.slots.join(' + ')}
                        </span>
                        <span className="text-[15px] text-[#5a422d] underline">
                          {isActive ? 'Highlighting' : 'Locate'}
                        </span>
                      </div>
                      <p className="mt-1 text-[18px] leading-snug text-[#1f150d]">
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
            <div className="border-2 border-[#8b7257] bg-[#201710] text-[#efe0c2] p-2.5 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="text-[#c4aa88] break-words">
                  recognizer: <span className="text-[#fbf4e4]">{recognizerNote}</span>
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
                      ? 'border-[#8b7257] bg-[#312318] text-[#efe0c2] hover:bg-[#423022]'
                      : 'border-[#c6984b] bg-[#f4d18b] text-[#1f150d] hover:bg-[#eab860]'
                  }`}
                >
                  {recognizerMode === 'tfjs' ? 'Reload .bin' : 'Load group1-shard1of1.bin'}
                </button>
              </div>
              <div className="text-[#c4aa88]">
                source={reading?.source ?? 'idle'} · solid={String(glyph.solid)} · minConf=
                {minConfPct}% · stability={glyph.stability.totalPercent}% (el=
                {glyph.stability.elementPercent}, card={glyph.stability.cardinalCount}/4 [
                {glyph.stability.cardinalPercent}%], form={glyph.stability.validFormCount}/4 [
                {glyph.stability.formPercent}%])
              </div>
              <div className="text-[#c4aa88]">
                mode={glyph.movementMode} · first={glyph.forms.first ?? 'null'} · last=
                {glyph.forms.last ?? 'null'} · pattern={glyph.emissionPattern}
              </div>
              {uploadStatus && (
                <div className="text-[#f4d18b] pt-1 border-t border-[#4f3a26]">{uploadStatus}</div>
              )}
            </div>

            {/* Validation Issues */}
            {glyph.issues.length === 0 ? (
              <div className="p-2 border border-[#3f6b28] bg-[#e9f2e1] text-[#1d3b12]">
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
                        ? 'border-[#d62828] bg-[#f8e6e2]'
                        : 'border-[#8b7257] bg-[#fbf4e4] hover:bg-[#e5d2af]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-bold text-[#1f150d]">
                      <span>
                        {issue.severity.toUpperCase()} · {issue.code}
                      </span>
                      <span className="text-[#b91c1c]">slots=[{issue.slots.join(',')}]</span>
                    </div>
                    <div className="mt-0.5 text-[#3b2a1c] break-words">{issue.devMessage}</div>
                    <div className="mt-1 text-[11px] text-[#5a422d] break-words whitespace-pre-wrap">
                      meta: {JSON.stringify(issue.devMeta)?.replace(/,/g, ', ')}
                    </div>
                  </button>
                );
              })
            )}

            {/* Crisp Cutout & 28x28 CNN Input Inspector */}
            {orderedSigils.length > 0 && (
              <div className="border-2 border-[#8b7257] bg-[#e5d2af] p-2 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#1f150d]">
                    Cutout &amp; 28×28 Tensor Inspector ({orderedSigils.length})
                  </span>
                  <span className="text-[10px] text-[#5a422d]">Crop | 28×28 Input</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {orderedSigils.map((sg) => {
                    const confPct = Math.round(sg.confidence * 100);
                    const lowConf = sg.confidence < MIN_SOLID_CONFIDENCE;
                    return (
                      <div
                        key={`cut-${sg.slot}`}
                        className={`flex items-center gap-2 p-1.5 border bg-[#fbf4e4] ${
                          lowConf ? 'border-[#d62828]' : 'border-[#8b7257]'
                        }`}
                      >
                        <div className="flex items-center gap-1 shrink-0">
                          {sg.cutoutDataUrl && (
                            <img
                              src={sg.cutoutDataUrl}
                              alt={`${sg.slot} cutout`}
                              title="Isolated crisp cutout"
                              className="w-10 h-10 border border-[#6c5136] bg-[#faf3e2] object-contain"
                            />
                          )}
                          {sg.tensorPreviewDataUrl && (
                            <img
                              src={sg.tensorPreviewDataUrl}
                              alt={`${sg.slot} 28x28 tensor`}
                              title="Normalized 28x28 CNN input"
                              className="w-10 h-10 border border-[#6c5136] bg-[#faf3e2] object-contain"
                              style={{ imageRendering: 'pixelated' }}
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 text-[11px] leading-tight">
                          <ExpandableText
                            text={`[${sg.slot}] ${sg.displayLabel}`}
                            className="font-bold text-[#1f150d]"
                          />
                          <ExpandableText text={sg.mlLabel} className="text-[#5a422d]" />
                          <div className="flex items-center justify-between mt-0.5 tabular-nums">
                            <span
                              className={
                                lowConf ? 'font-bold text-[#b91c1c]' : 'font-bold text-[#3f6b28]'
                              }
                            >
                              {confPct}% {lowConf ? `(<${minConfPct}%)` : 'OK'}
                            </span>
                            {typeof sg.pixelCount === 'number' && (
                              <span className="text-[#785e43]">{sg.pixelCount}px</span>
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
