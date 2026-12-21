import React from 'react';
import type { MovementMode, ResolvedGlyph, SlotKey } from '../engine/types';
import {
  ConcordanceBookIcon,
  ElementPixelIcon,
  ProjectileModeIcon,
  StationaryModeIcon,
} from './PixelIcons';

export interface TutorialStepSpec {
  id: string;
  title: string;
  body: string;
  actionHint: string;
  highlightSlots: SlotKey[];
  /** Optional mlLabel to render as a faded tracing preview inside each highlighted slot. */
  slotPreviews?: Partial<Record<SlotKey, string>>;
  demoLabel?: string;
}

export const TUTORIAL_STEPS: TutorialStepSpec[] = [
  {
    id: 'draw-element',
    title: '1. Draw Your Core Element',
    body: 'Start every spell by drawing an Element sigil (Fire, Water, Earth, or Air) inside the Center box. A valid core unlocks +30% Stability — watch the heavy card cracks begin to heal.',
    actionHint: 'Trace the faded Fire sigil (or any Element) in Center, or tap "Demo Fire Core".',
    highlightSlots: ['C'],
    slotPreviews: { C: 'eff-fire' },
    demoLabel: 'Demo Fire Core',
  },
  {
    id: 'add-anchors',
    title: '2. Fortify with Anchors',
    body: 'Draw Position Anchor arrows in the 4 Cardinal boxes (N, E, S, W), each pointing outward in its cardinal direction (↑ → ↓ ←). Each anchor adds +7.5% Stability (up to +30%), healing more cracks on your card.',
    actionHint: 'Trace any faded Cardinal arrow, or tap "Demo Anchors" to see stability jump.',
    highlightSlots: ['N', 'E', 'S', 'W'],
    slotPreviews: {
      N: 'aug-position',
      E: 'aug-position',
      S: 'aug-position',
      W: 'aug-position',
    },
    demoLabel: 'Demo Anchors',
  },
  {
    id: 'pair-forms',
    title: '3. Pair Diagonal Forms',
    body: 'Draw matching Form sigils in the Top Pair (NW + NE) for Stage 1, and optionally Bottom Pair (SW + SE) for a Stage 2 chain! Directional forms like Condense and Compress rotate to face their corner.',
    actionHint: 'Trace the faded Top Condense pair (or any Form pair), or tap "Demo Condense Pair".',
    highlightSlots: ['NW', 'NE'],
    slotPreviews: {
      NW: 'aug-form-condense',
      NE: 'aug-form-condense',
    },
    demoLabel: 'Demo Condense Pair',
  },
  {
    id: 'flip-mode',
    title: '4. Projectile vs. Stationary Guard',
    body: 'Tap the Mode button on the Spell Card header to flip between Projectile (attacks your rival) and Stationary Guard (builds a defensive barrier with ×1.35 clash defense that nullifies cleanly and breaks after one block).',
    actionHint: 'Try flipping the card mode now, then flip back to Projectile to attack.',
    highlightSlots: [],
    demoLabel: 'Flip Card Mode',
  },
  {
    id: 'cast-spell',
    title: '5. Cast & Read the Preview',
    body: 'Hit "Play Card" to roll against your Stability % and unleash your spell! Before it strikes, a swipeable Preview Card reveals DMG, Clash Power, and Stability so the defender can decide whether to Take Hit or rush a live Counter-Cast.',
    actionHint: 'Press "Play Card" below the pad to watch your spell cast in the Arena!',
    highlightSlots: [],
  },
  {
    id: 'clashes-stun',
    title: '6. Clashes, Power Surge & Stun',
    body: 'Winning a Projectile-vs-Projectile clash triggers +35% Power Surge and Surge Stun (scaling with your Cast Time bracket). Earth and Wind always stun on hit, effects end as soon as damage finishes, and blocked spells inflict zero effects. Open the Concordance anytime for the full text guide.',
    actionHint: 'You are ready to duel! Jump straight into a match or return Home.',
    highlightSlots: [],
  },
];

interface TutorialOverlayProps {
  active: boolean;
  stepIndex: number;
  glyph: ResolvedGlyph;
  movementMode: MovementMode;
  hasFlippedMode: boolean;
  atArena: boolean;
  onPrev: () => void;
  onNext: () => void;
  onDemoStep: (stepIndex: number) => void;
  onOpenConcordanceTutorial: () => void;
  onFinishStartDuel: () => void;
  onExitHome: () => void;
}

export const TutorialOverlay: React.FC<TutorialOverlayProps> = ({
  active,
  stepIndex,
  glyph,
  movementMode,
  hasFlippedMode,
  atArena,
  onPrev,
  onNext,
  onDemoStep,
  onOpenConcordanceTutorial,
  onFinishStartDuel,
  onExitHome,
}) => {
  if (!active) return null;

  const step = TUTORIAL_STEPS[stepIndex] ?? TUTORIAL_STEPS[0];
  const isLast = stepIndex >= TUTORIAL_STEPS.length - 1;

  // Live objective completion check per step
  const stepCompleted =
    (stepIndex === 0 && Boolean(glyph.element)) ||
    (stepIndex === 1 && glyph.validCardinals.length > 0) ||
    (stepIndex === 2 && glyph.validForms.length >= 2) ||
    (stepIndex === 3 && hasFlippedMode) ||
    (stepIndex === 4 && atArena);

  return (
    <aside
      role="region"
      aria-label={`Interactive Tutorial Step ${stepIndex + 1} of ${TUTORIAL_STEPS.length}`}
      className="fixed bottom-3 left-1/2 -translate-x-1/2 z-40 w-[min(95vw,560px)] pointer-events-auto"
    >
      <div
        className="border-[4px] border-[#111] bg-[#fffdf5] text-[#111] pixel-shadow p-3.5 sm:p-4"
        style={{
          borderTopWidth: '6px',
          borderTopColor: stepCompleted ? '#15803d' : '#f59e0b',
        }}
      >
        {/* Header: Step Progress + Status + Exit */}
        <div className="flex items-center justify-between gap-2 pb-2 border-b-2 border-[#e5e5e5]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-px text-[8px] px-1.5 py-0.5 bg-[#111] text-[#fde047] whitespace-nowrap shrink-0 tabular-nums">
              TUTORIAL {stepIndex + 1}/{TUTORIAL_STEPS.length}
            </span>
            <h2 className="font-px text-[9px] sm:text-[10px] text-[#111] truncate">
              {step.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onExitHome}
            className="font-px text-[7.5px] px-2 py-1 border-2 border-[#111] bg-white text-[#111] hover:bg-[#f4f4f5] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Exit
          </button>
        </div>

        {/* Instruction Copy */}
        <p className="mt-2 text-[17px] sm:text-[18px] leading-snug text-[#222]">{step.body}</p>

        {/* Live Status / Hint Line */}
        <div
          className={`mt-2 px-2.5 py-1.5 border-2 text-[16px] flex items-center justify-between gap-2 ${
            stepCompleted
              ? 'border-[#15803d] bg-[#f0fdf4] text-[#166534]'
              : 'border-[#d4d4d8] bg-white text-[#444]'
          }`}
        >
          <span className="min-w-0 leading-snug">
            {stepCompleted ? (
              <strong>Step complete! Ready for the next tip.</strong>
            ) : (
              step.actionHint
            )}
          </span>
          {stepIndex === 3 && (
            <span className="shrink-0 inline-flex items-center gap-1 font-px text-[7.5px] text-[#111]">
              {movementMode === 'STATIONARY' ? (
                <StationaryModeIcon className="w-4 h-4" />
              ) : (
                <ProjectileModeIcon className="w-4 h-4" />
              )}
              <span>{movementMode === 'STATIONARY' ? 'GUARD' : 'PROJ'}</span>
            </span>
          )}
          {stepIndex === 0 && glyph.element && (
            <ElementPixelIcon element={glyph.element} className="w-4 h-4 shrink-0" />
          )}
        </div>

        {/* Action Row */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {stepIndex > 0 && (
              <button
                type="button"
                onClick={onPrev}
                className="font-px text-[8px] px-2.5 py-2 border-2 border-[#111] bg-white text-[#111] hover:bg-[#f4f4f5] whitespace-nowrap cursor-pointer"
              >
                ← Back
              </button>
            )}
            {step.demoLabel && (
              <button
                type="button"
                onClick={() => onDemoStep(stepIndex)}
                className="font-px text-[8px] px-2.5 py-2 border-2 border-[#111] bg-[#fef3c7] text-[#111] hover:bg-[#fde68a] whitespace-nowrap cursor-pointer"
              >
                {step.demoLabel}
              </button>
            )}
            {isLast && (
              <button
                type="button"
                onClick={onOpenConcordanceTutorial}
                className="font-px text-[7.5px] px-2.5 py-2 border-2 border-[#111] bg-white text-[#111] hover:bg-[#f4f4f5] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <ConcordanceBookIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Text Guide</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 ml-auto">
            {isLast ? (
              <>
                <button
                  type="button"
                  onClick={onExitHome}
                  className="font-px text-[8px] px-3 py-2 border-2 border-[#111] bg-white text-[#111] hover:bg-[#f4f4f5] whitespace-nowrap cursor-pointer"
                >
                  Home
                </button>
                <button
                  type="button"
                  onClick={onFinishStartDuel}
                  className="pixel-btn bg-[#d62828] hover:bg-[#b91c1c] text-white text-[8.5px] min-h-[38px] px-3.5 whitespace-nowrap cursor-pointer"
                >
                  Start Real Duel →
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onNext}
                className={`pixel-btn text-[8.5px] min-h-[38px] px-4 whitespace-nowrap cursor-pointer ${
                  stepCompleted
                    ? 'bg-[#15803d] hover:bg-[#166534] text-white'
                    : 'bg-[#111] hover:bg-[#27272a] text-white'
                }`}
              >
                Next →
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
};
