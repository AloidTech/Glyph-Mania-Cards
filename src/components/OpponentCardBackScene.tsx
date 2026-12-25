import React, { useEffect, useRef } from 'react';
import type {
  CastRevealEvent,
  OnlineFighterSnapshot,
  OpponentDraftState,
} from '../engine/multiplayerTypes';
import {
  ELEMENT_VISUALS,
  FORM_SPECS,
  getStabilityCrackMeta,
  SIGIL_COVER_IMAGES,
} from '../engine/sigilRegistry';
import type { Stroke } from '../engine/types';
import { HealthBar } from './HealthBar';
import { DurationPixelIcon, ElementPixelIcon, WizardSprite } from './PixelIcons';
import { StabilityCrackOverlay } from './StabilityCrackOverlay';

interface OpponentCardBackSceneProps {
  opponentSeat: 0 | 1;
  opponentName: string;
  isCounterDraft: boolean;
  timerRemainingMs: number;
  timerTotalMs: number;
  timerPaused?: boolean;
  draft: OpponentDraftState;
  fighters: [OnlineFighterSnapshot, OnlineFighterSnapshot];
  revealEvent: CastRevealEvent | null;
  onRevealComplete?: () => void;
}

function renderStrokesToCanvas(canvas: HTMLCanvasElement, strokes: Stroke[]): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.lineWidth = Math.max(2, W * 0.0155);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#111111';
  ctx.fillStyle = '#111111';

  for (const stroke of strokes) {
    const pts = stroke.points.map((q) => ({ x: q.x * W, y: q.y * H }));
    if (pts.length === 0) continue;
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      ctx.quadraticCurveTo(
        pts[i].x,
        pts[i].y,
        (pts[i].x + pts[i + 1].x) / 2,
        (pts[i].y + pts[i + 1].y) / 2,
      );
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }
}

export const OpponentCardBackScene: React.FC<OpponentCardBackSceneProps> = ({
  opponentSeat,
  opponentName,
  isCounterDraft,
  timerRemainingMs,
  timerTotalMs,
  timerPaused = false,
  draft,
  fighters,
  revealEvent,
  onRevealComplete,
}) => {
  const revealCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const onRevealCompleteRef = useRef(onRevealComplete);
  onRevealCompleteRef.current = onRevealComplete;
  const flipped = Boolean(revealEvent);

  useEffect(() => {
    if (!revealEvent || !revealCanvasRef.current) return;
    const canvas = revealCanvasRef.current;
    canvas.width = 360;
    canvas.height = 360;
    renderStrokesToCanvas(canvas, revealEvent.strokes);
  }, [revealEvent]);

  useEffect(() => {
    if (!revealEvent) return;
    const timer = window.setTimeout(() => {
      onRevealCompleteRef.current?.();
    }, 2100);
    return () => window.clearTimeout(timer);
  }, [revealEvent?.seq]);

  const secLeft = Math.max(0, Math.ceil(timerRemainingMs / 1000));
  const pct = timerTotalMs > 0 ? Math.max(0, Math.min(100, (timerRemainingMs / timerTotalMs) * 100)) : 0;

  const activeStability = revealEvent ? revealEvent.stabilityPercent : draft.stabilityPercent;
  const showCracks = revealEvent ? revealEvent.strokes.length > 0 : draft.hasInk;
  const crackMeta = getStabilityCrackMeta(activeStability);

  const isCrimson = opponentSeat === 0;
  const accentBg = isCrimson ? 'bg-[#d62828]' : 'bg-[#1d4ed8]';
  const accentText = isCrimson ? 'text-[#d62828]' : 'text-[#1d4ed8]';
  const matBorder = isCrimson
    ? 'border-[#d62828]/55 bg-[#fef2f2]/45'
    : 'border-[#1d4ed8]/55 bg-[#eff6ff]/45';

  const revealMode = revealEvent?.movementMode ?? draft.movementMode;
  const isStationary = revealMode === 'STATIONARY';
  const revealElementVisual = revealEvent?.element ? ELEMENT_VISUALS[revealEvent.element] : null;

  return (
    <div className="w-full max-w-[540px] mx-auto flex flex-col items-center gap-3 px-2 py-1">
      {/* Compact Match Status Strip (Green Health Bars + Single-Row Grey/Deep-Red Timer) */}
      <div
        className={`w-full border-[3px] px-3 py-2 space-y-2 ${
          isCrimson
            ? 'border-[#991b1b] bg-[#fff5f5] pixel-shadow-red-sm'
            : 'border-[#1e3a8a] bg-[#eff6ff] pixel-shadow-blue-sm'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <WizardSprite playerIndex={opponentSeat} className="w-6 h-8 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className={`font-px text-[9px] truncate ${accentText}`}>
              {flipped
                ? `${opponentName.toUpperCase()} CAST!`
                : isCounterDraft
                  ? `${opponentName.toUpperCase()} DRAFTING COUNTER…`
                  : `${opponentName.toUpperCase()} DRAWING SPELL…`}
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <HealthBar
                hp={fighters[0].hp}
                maxHp={fighters[0].maxHp}
                label="P1"
                labelTone="p1"
                size="sm"
                showMax={false}
                className="flex-1"
              />
              <HealthBar
                hp={fighters[1].hp}
                maxHp={fighters[1].maxHp}
                label="P2"
                labelTone="p2"
                size="sm"
                showMax={false}
                className="flex-1"
              />
            </div>
          </div>
        </div>

        {/* Compact Single-Row Cast Timer (Grey -> Red when low, counter beside bar) */}
        {!flipped && (
          <div className="flex items-center gap-2">
            <DurationPixelIcon className="w-3.5 h-3.5 shrink-0" />
            <div className="flex-1 h-3 border-2 border-[#27272a] bg-[#e4e4e7] overflow-hidden">
              <div
                className="h-full transition-[width,background-color] duration-150"
                style={{
                  width: `${pct}%`,
                  backgroundColor: secLeft <= 6 && !timerPaused ? '#d62828' : '#71717a',
                }}
              />
            </div>
            <span
              className={`font-px text-[10px] tabular-nums shrink-0 ${
                timerPaused
                  ? 'text-[#15803d]'
                  : secLeft <= 6
                    ? 'text-[#d62828]'
                    : 'text-[#3f3f46]'
              }`}
            >
              {timerPaused ? `${secLeft}s` : `${secLeft}s`}
            </span>
          </div>
        )}
      </div>

      {/* 3D Flip Card Stage */}
      <div className="relative w-full max-w-[360px] mx-auto card-flip-perspective">
        {/* Opponent Dashed Play Mat */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-2.5 -z-10 border-[3px] border-dashed translate-y-2 scale-[0.9] ${matBorder}`}
        />

        <div className={`card-flip-inner relative w-full ${flipped ? 'card-flip-flipped' : ''}`}>
          {/* ── CARD BACK (Hidden Drawing + Live Stability Cracks!) ── */}
          <div className="card-flip-face w-full border-[4px] border-[#111] bg-[#18181b] text-white pixel-shadow overflow-hidden">
            {/* Live Stability Cracks directly on the Opponent's Card Back! */}
            {showCracks && (
              <StabilityCrackOverlay stabilityPercent={activeStability} variant="card" />
            )}

            {/* Top Card-Back Header */}
            <div className={`px-3 py-2.5 flex items-center justify-between border-b-[3px] border-[#111] ${accentBg}`}>
              <span className="font-px text-[9px] text-white truncate">
                {opponentName}&apos;s SPELL CARD
              </span>
              <span className="font-px text-[8px] text-white/90">
                {isCounterDraft ? 'COUNTER' : 'SEALED'}
              </span>
            </div>

            {/* Ornate Arcane Pixel Card Back Emblem */}
            <div className="p-3">
              <div
                className={`relative aspect-square w-full border-[3px] border-white/25 flex flex-col items-center justify-center p-4 overflow-hidden ${
                  isCrimson ? 'bg-[#2b1014]' : 'bg-[#0f1d3a]'
                }`}
              >
                {/* Pixel Diamond Lattice Pattern */}
                <svg
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 w-full h-full opacity-20"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                >
                  <rect x="6" y="6" width="88" height="88" fill="none" stroke="#ffffff" strokeWidth="1.5" />
                  <rect x="12" y="12" width="76" height="76" fill="none" stroke="#ffffff" strokeWidth="1" strokeDasharray="3 3" />
                  <polygon points="50,16 84,50 50,84 16,50" fill="none" stroke="#ffffff" strokeWidth="1.5" />
                  <polygon points="50,26 74,50 50,74 26,50" fill="none" stroke="#ffffff" strokeWidth="1" />
                </svg>

                {/* Center Seal Crest */}
                <div className="relative z-10 flex flex-col items-center text-center gap-2.5">
                  <div
                    className={`w-16 h-16 border-[3px] border-white flex items-center justify-center ${accentBg} shadow-[4px_4px_0_#000]`}
                  >
                    <WizardSprite playerIndex={opponentSeat} className="w-10 h-14" />
                  </div>
                  <div className="font-px text-[12px] tracking-wider text-white">GLYPH MANIA</div>
                  <div className="px-2.5 py-1 border-2 border-white/40 bg-black/45 text-[16px] text-white/90">
                    {showCracks
                      ? 'Ink Detected — Spell Forming…'
                      : 'Blank Card — Waiting for Ink…'}
                  </div>
                </div>
              </div>
            </div>

            {/* Live Fracture Tell Footer (never reveals element/forms — only cracks/stability tell!) */}
            <div className="px-3 py-2.5 border-t-[3px] border-[#111] bg-[#111] flex items-center justify-between gap-2">
              <div className="flex flex-col">
                <span className="text-[14px] text-white/65 leading-none">CARD INTEGRITY</span>
                <span
                  className="font-px text-[9px] mt-1"
                  style={{ color: showCracks ? crackMeta.color : '#a1a1aa' }}
                >
                  {showCracks ? crackMeta.label.toUpperCase() : 'UNMARKED'}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[14px] text-white/65 leading-none block">STANCE</span>
                <span className="font-px text-[8.5px] text-white mt-1 block">
                  {draft.movementMode === 'STATIONARY' ? 'STATIONARY' : 'PROJECTILE'}
                </span>
              </div>
            </div>
          </div>

          {/* ── CARD FRONT (3D Flips Over on Cast — Stationary stays pure white!) ── */}
          <div
            className={`card-flip-face card-flip-back absolute inset-0 w-full border-[4px] overflow-hidden ${
              isStationary
                ? 'border-[#111] bg-white pixel-shadow'
                : isCrimson
                  ? 'border-[#111] bg-[#fee2e2] pixel-shadow-red'
                  : 'border-[#111] bg-[#dbeafe] pixel-shadow-blue'
            }`}
          >
            {revealEvent && showCracks && (
              <StabilityCrackOverlay stabilityPercent={revealEvent.stabilityPercent} variant="card" />
            )}

            {/* Revealed Header */}
            <div
              className={`flex items-center justify-between gap-2 px-3 py-2.5 border-b-[3px] border-[#111] ${
                isStationary
                  ? 'bg-white text-[#111]'
                  : isCrimson
                    ? 'bg-[#d62828] text-white'
                    : 'bg-[#1d4ed8] text-white'
              }`}
            >
              <span className="font-px text-[10px] truncate">
                {revealEvent?.spellTitle ?? 'Revealed Spell'}
              </span>
              <span className="font-px text-[9px] flex items-center gap-1.5 shrink-0">
                {revealElementVisual ? (
                  <>
                    <ElementPixelIcon element={revealElementVisual.elementId} className="w-3.5 h-3.5" />
                    <span>{revealElementVisual.name}</span>
                  </>
                ) : (
                  <span className="opacity-75">Fizzled</span>
                )}
              </span>
            </div>

            {/* Exact Opponent Drawn Strokes Canvas */}
            <div className="p-2.5 pb-0">
              <div className="relative aspect-square w-full border-[3px] border-[#111] bg-white overflow-hidden">
                <canvas
                  ref={revealCanvasRef}
                  aria-label="Opponent's drawn spell glyph"
                  className="w-full h-full object-contain"
                />

                {revealEvent && !revealEvent.succeeded && (
                  <>
                    <svg
                      viewBox="0 0 100 130"
                      preserveAspectRatio="none"
                      className="animate-crack-flash pointer-events-none absolute inset-0 h-full w-full"
                      aria-hidden="true"
                    >
                      <polygon
                        points="49,0 55,0 49,23 59,44 48,68 60,91 51,112 55,130 49,130 43,112 52,91 40,68 51,44 42,23"
                        fill="#111111"
                      />
                      <polygon
                        points="51,0 53,0 47,23 56,44 45,68 57,91 48,112 53,130 50,130 45,112 54,91 42,68 53,44 44,23"
                        fill="#ef4444"
                      />
                      <polygon points="36,34 42,38 38,44" fill="#111111" stroke="#ffffff" strokeWidth="1" />
                      <polygon points="61,58 67,62 62,68" fill="#ef4444" stroke="#111111" strokeWidth="1" />
                    </svg>
                    <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 border-[3px] border-[#111] bg-[#111]/92 text-white px-3 py-2 text-center pixel-shadow-red">
                      <div className="font-px text-[10px] text-[#fca5a5]">
                        {revealEvent.solid ? 'CARD SHATTERED!' : 'GLYPH FIZZLED!'}
                      </div>
                      <div className="text-[16px] text-white/90 tabular-nums mt-0.5">
                        {revealEvent.solid
                          ? `Rolled ${revealEvent.roll}% vs ${revealEvent.requiredStability}% Stability`
                          : 'No valid Effector sigil'}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Revealed Forms & Stability */}
            <div className="flex items-start justify-between gap-2 px-3 py-2.5 min-h-[62px]">
              <div className="flex items-start gap-3">
                <div className="flex flex-col">
                  <span className="text-[14px] leading-none text-[#555]">1st Form</span>
                  <span className="font-px text-[8.5px] mt-1 text-[#111]">
                    {revealEvent?.firstForm ? FORM_SPECS[revealEvent.firstForm].displayLabel : '—'}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-[14px] leading-none text-[#555]">2nd Form</span>
                  <span className="font-px text-[8.5px] mt-1 text-[#111]">
                    {revealEvent?.lastForm ? FORM_SPECS[revealEvent.lastForm].displayLabel : '—'}
                  </span>
                </div>
              </div>
              <div className="text-right leading-tight">
                <div
                  className={`font-px text-[9px] ${
                    revealEvent?.succeeded ? 'text-[#15803d]' : 'text-[#d62828]'
                  }`}
                >
                  {revealEvent?.succeeded ? 'CAST SUCCESS' : 'MISFIRED'}
                </div>
                <div className="text-[16px] text-[#333] tabular-nums">
                  Stability <strong>{revealEvent?.stabilityPercent ?? 0}%</strong>
                </div>
              </div>
            </div>

            {/* Mode Strip */}
            <div
              className={`w-full flex items-center justify-between gap-2 border-t-[3px] border-[#111] px-3 py-2 ${
                isStationary
                  ? isCrimson
                    ? 'bg-[#fef2f2] text-[#7f1d1d]'
                    : 'bg-[#eff6ff] text-[#1e3a8a]'
                  : isCrimson
                    ? 'bg-[#7f1d1d] text-white'
                    : 'bg-[#1e3a8a] text-white'
              }`}
            >
              <span className="flex items-center gap-2">
                <span className="inline-flex items-center justify-center border-2 border-[#111] bg-white p-0.5">
                  <img
                    src={
                      isStationary
                        ? SIGIL_COVER_IMAGES['aug-pos-station']
                        : SIGIL_COVER_IMAGES['aug-pos-projection']
                    }
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-5 h-5 object-contain"
                  />
                </span>
                <span className="font-px text-[8.5px]">
                  {isStationary ? 'STATIONARY' : 'PROJECTILE'}
                </span>
              </span>
              <span className="font-px text-[8px] opacity-80">REVEALING…</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
