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
import { HudTimerBar } from './HudTimerBar';
import { PIXEL_CARD_CLIP_PATH, PixelCardRingOverlay } from './PixelCardFrame';
import { ElementPixelIcon, WizardSprite } from './PixelIcons';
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
  ctx.strokeStyle = '#1f150d';
  ctx.fillStyle = '#1f150d';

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
  const accentBg = isCrimson ? 'bg-[#b91c1c]' : 'bg-[#1d4ed8]';
  const accentText = isCrimson ? 'text-[#991b1b]' : 'text-[#1e3a8a]';
  const matBorder = isCrimson
    ? 'border-[#b91c1c]/65 bg-[#3a1612]/45'
    : 'border-[#2563eb]/65 bg-[#141f38]/45';

  const revealMode = revealEvent?.movementMode ?? draft.movementMode;
  const isStationary = revealMode === 'STATIONARY';
  const revealElementVisual = revealEvent?.element ? ELEMENT_VISUALS[revealEvent.element] : null;

  const backRing = isCrimson
    ? { outer: '#120b06', mid: '#c6984b', inner: '#7f1d1d', pip: '#f4d18b' }
    : { outer: '#120b06', mid: '#c6984b', inner: '#1e3a8a', pip: '#f4d18b' };

  const frontRing = isStationary
    ? { outer: '#120b06', mid: '#c6984b', inner: '#6c5136', pip: '#f4d18b' }
    : isCrimson
      ? { outer: '#120b06', mid: '#b91c1c', inner: '#5c1814', pip: '#f4d18b' }
      : { outer: '#120b06', mid: '#2563eb', inner: '#172554', pip: '#f4d18b' };

  return (
    <div className="w-full max-w-[540px] mx-auto flex flex-col items-center gap-3 px-2 py-1">
      {/* Compact Match Status Strip */}
      <div
        className={`w-full border-[3px] px-3 py-2 space-y-2 ${
          isCrimson
            ? 'border-[#991b1b] bg-[#efe0c2] pixel-shadow-red-sm'
            : 'border-[#1e3a8a] bg-[#e5d2af] pixel-shadow-blue-sm'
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

        {/* Dark Beveled Pixel Hourglass Cast Timer */}
        {!flipped && (
          <HudTimerBar
            pct={pct}
            label={`${secLeft}s`}
            urgent={secLeft <= 6 && !timerPaused}
            positive={Boolean(timerPaused)}
            compact
          />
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
          <div
            style={{ clipPath: PIXEL_CARD_CLIP_PATH }}
            className="card-flip-face w-full p-[3px] bg-[#201710] text-[#fbf4e4] overflow-hidden"
          >
            <PixelCardRingOverlay
              outerColor={backRing.outer}
              midColor={backRing.mid}
              innerColor={backRing.inner}
              pipColor={backRing.pip}
            />
            {/* Live Stability Cracks directly on the Opponent's Card Back! */}
            {showCracks && (
              <StabilityCrackOverlay
                stabilityPercent={activeStability}
                variant="card"
                inverted
              />
            )}

            {/* Top Card-Back Header */}
            <div
              className={`px-3.5 pt-2.5 pb-2 flex items-center justify-between border-b-[3px] border-[#14100c] ${accentBg}`}
            >
              <span className="font-px text-[9px] text-[#fbf4e4] truncate">
                {opponentName}&apos;s SPELL CARD
              </span>
              <span className="font-px text-[8px] text-[#f4d18b]">
                {isCounterDraft ? 'COUNTER' : 'SEALED'}
              </span>
            </div>

            {/* Ornate Arcane Pixel Card Back Emblem */}
            <div className="p-3">
              <div
                className={`relative aspect-square w-full border-[3px] border-[#c6984b]/55 flex flex-col items-center justify-center p-4 overflow-hidden ${
                  isCrimson ? 'bg-[#2a1412]' : 'bg-[#151e34]'
                }`}
              >
                {/* Pixel Diamond Lattice Pattern */}
                <svg
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 w-full h-full opacity-25"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                >
                  <rect x="6" y="6" width="88" height="88" fill="none" stroke="#f4d18b" strokeWidth="1.5" />
                  <rect x="12" y="12" width="76" height="76" fill="none" stroke="#f4d18b" strokeWidth="1" strokeDasharray="3 3" />
                  <polygon points="50,16 84,50 50,84 16,50" fill="none" stroke="#f4d18b" strokeWidth="1.5" />
                  <polygon points="50,26 74,50 50,74 26,50" fill="none" stroke="#f4d18b" strokeWidth="1" />
                </svg>

                {/* Center Seal Crest */}
                <div className="relative z-10 flex flex-col items-center text-center gap-2.5">
                  <div
                    className={`w-16 h-16 border-[3px] border-[#f4d18b] flex items-center justify-center ${accentBg} shadow-[4px_4px_0_#0d0805]`}
                  >
                    <WizardSprite playerIndex={opponentSeat} className="w-10 h-14" />
                  </div>
                  <div className="font-px text-[12px] tracking-wider text-[#f4d18b]">GLYPH MANIA</div>
                  <div className="px-2.5 py-1 border-2 border-[#8b7257] bg-[#14100c]/85 text-[16px] text-[#fbf4e4]">
                    {showCracks
                      ? 'Ink Detected — Spell Forming…'
                      : 'Blank Card — Waiting for Ink…'}
                  </div>
                </div>
              </div>
            </div>

            {/* Live Fracture Tell Footer */}
            <div className="px-3.5 py-2.5 border-t-[3px] border-[#8b7257]/45 bg-[#14100c] flex items-center justify-between gap-2">
              <div className="flex flex-col">
                <span className="text-[14px] text-[#c7b394] leading-none">CARD INTEGRITY</span>
                <span
                  className="font-px text-[9px] mt-1"
                  style={{ color: showCracks ? crackMeta.color : '#8b7257' }}
                >
                  {showCracks ? crackMeta.label.toUpperCase() : 'UNMARKED'}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[14px] text-[#c7b394] leading-none block">STANCE</span>
                <span className="font-px text-[8.5px] text-[#f4d18b] mt-1 block">
                  {draft.movementMode === 'STATIONARY' ? 'STATIONARY' : 'PROJECTILE'}
                </span>
              </div>
            </div>
          </div>

          {/* ── CARD FRONT (3D Flips Over on Cast) ── */}
          <div
            style={{ clipPath: PIXEL_CARD_CLIP_PATH }}
            className={`card-flip-face card-flip-back absolute inset-0 w-full p-[3px] overflow-hidden ${
              isStationary
                ? 'bg-[#fdf8ea] text-[#1f150d]'
                : isCrimson
                  ? 'bg-[#f8ece4] text-[#1f150d]'
                  : 'bg-[#ebeef4] text-[#1f150d]'
            }`}
          >
            <PixelCardRingOverlay
              outerColor={frontRing.outer}
              midColor={frontRing.mid}
              innerColor={frontRing.inner}
              pipColor={frontRing.pip}
            />
            {revealEvent && showCracks && (
              <StabilityCrackOverlay
                stabilityPercent={revealEvent.stabilityPercent}
                variant="card"
                protectDrawingArea
              />
            )}

            {/* Revealed Header */}
            <div
              className={`flex items-center justify-between gap-2 px-3.5 pt-2.5 pb-2 border-b-[3px] ${
                isStationary
                  ? 'border-[#8b7257] bg-[#201710] text-[#f4d18b]'
                  : isCrimson
                    ? 'border-[#7f1d1d] bg-[#b91c1c] text-[#fbf4e4]'
                    : 'border-[#1e3a8a] bg-[#1d4ed8] text-[#fbf4e4]'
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
              <div className="relative aspect-square w-full border-[3px] border-[#1f150d] bg-[#faf3e2] overflow-hidden">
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
                        fill="#1f150d"
                      />
                      <polygon
                        points="51,0 53,0 47,23 56,44 45,68 57,91 48,112 53,130 50,130 45,112 54,91 42,68 53,44 44,23"
                        fill="#dc2626"
                      />
                      <polygon points="36,34 42,38 38,44" fill="#1f150d" stroke="#fbf4e4" strokeWidth="1" />
                      <polygon points="61,58 67,62 62,68" fill="#dc2626" stroke="#1f150d" strokeWidth="1" />
                    </svg>
                    <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 border-[3px] border-[#f4d18b] bg-[#201710]/95 text-[#fbf4e4] px-3 py-2 text-center pixel-shadow-red">
                      <div className="font-px text-[10px] text-[#fca5a5]">
                        {revealEvent.solid ? 'CARD SHATTERED!' : 'GLYPH FIZZLED!'}
                      </div>
                      <div className="text-[16px] text-[#e5d2af] tabular-nums mt-0.5">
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
            <div className="flex items-start justify-between gap-2 px-3.5 py-2.5 min-h-[62px]">
              <div className="flex items-start gap-3">
                <div className="flex flex-col">
                  <span className="text-[14px] leading-none text-[#5a422d]">1st Form</span>
                  <span className="font-px text-[8.5px] mt-1 text-[#1f150d]">
                    {revealEvent?.firstForm ? FORM_SPECS[revealEvent.firstForm].displayLabel : '—'}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-[14px] leading-none text-[#5a422d]">2nd Form</span>
                  <span className="font-px text-[8.5px] mt-1 text-[#1f150d]">
                    {revealEvent?.lastForm ? FORM_SPECS[revealEvent.lastForm].displayLabel : '—'}
                  </span>
                </div>
              </div>
              <div className="text-right leading-tight">
                <div
                  className={`font-px text-[9px] ${
                    revealEvent?.succeeded ? 'text-[#15803d]' : 'text-[#b91c1c]'
                  }`}
                >
                  {revealEvent?.succeeded ? 'CAST SUCCESS' : 'MISFIRED'}
                </div>
                <div className="text-[16px] text-[#5a422d] tabular-nums">
                  Stability <strong className="text-[#1f150d]">{revealEvent?.stabilityPercent ?? 0}%</strong>
                </div>
              </div>
            </div>

            {/* Mode Strip */}
            <div
              className={`w-full flex items-center justify-between gap-2 border-t-[3px] px-3.5 pt-2 pb-3 ${
                isStationary
                  ? 'border-[#8b7257] bg-[#201710] text-[#f4d18b]'
                  : isCrimson
                    ? 'border-[#7f1d1d] bg-[#7f1d1d] text-[#fbf4e4]'
                    : 'border-[#1e3a8a] bg-[#1e3a8a] text-[#fbf4e4]'
              }`}
            >
              <span className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center justify-center border-2 p-0.5 ${
                    isStationary ? 'border-[#8b7257] bg-[#faf3e2]' : 'border-[#fbf4e4]/75 bg-[#faf3e2]'
                  }`}
                >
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
              <span className="font-px text-[8px] opacity-85">REVEALING…</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
