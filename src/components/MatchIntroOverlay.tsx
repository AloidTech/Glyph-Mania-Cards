import React, { useEffect, useRef, useState } from 'react';
import { retroAudio } from '../engine/audio';
import { WizardSprite } from './PixelIcons';

interface MatchIntroOverlayProps {
  open: boolean;
  p1Name: string;
  p2Name: string;
  startingHp: number;
  castTimeSec: number;
  initialElapsedMs?: number;
  onlineSkipState?: {
    mySkipped: boolean;
    opponentName: string;
    onRequestSkip: () => void;
  };
  onComplete: () => void;
}

type IntroStep = 'p1' | 'p2' | 'count-3' | 'count-2' | 'count-1' | 'go';

const INTRO_TIMELINE: Array<{ atMs: number; step: IntroStep; sfx?: 'toggle' | 'tick' | 'go' }> = [
  { atMs: 0, step: 'p1', sfx: 'toggle' },
  { atMs: 1450, step: 'p2', sfx: 'toggle' },
  { atMs: 2900, step: 'count-3', sfx: 'tick' },
  { atMs: 3800, step: 'count-2', sfx: 'tick' },
  { atMs: 4700, step: 'count-1', sfx: 'tick' },
  { atMs: 5600, step: 'go', sfx: 'go' },
];
const INTRO_TOTAL_MS = 6250;

function getStepAtElapsed(elapsedMs: number): IntroStep {
  let current: IntroStep = 'p1';
  for (const item of INTRO_TIMELINE) {
    if (elapsedMs >= item.atMs) current = item.step;
  }
  return current;
}

export const MatchIntroOverlay: React.FC<MatchIntroOverlayProps> = ({
  open,
  p1Name,
  p2Name,
  startingHp,
  castTimeSec,
  initialElapsedMs = 0,
  onlineSkipState,
  onComplete,
}) => {
  const [step, setStep] = useState<IntroStep>(() => getStepAtElapsed(initialElapsedMs));
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const hasOnlineSkip = Boolean(onlineSkipState);

  useEffect(() => {
    if (!open) return;
    const clampedElapsed = Math.max(0, Math.min(INTRO_TOTAL_MS, initialElapsedMs));
    const initialStep = getStepAtElapsed(clampedElapsed);
    setStep(initialStep);

    const initialMeta = INTRO_TIMELINE.find((t) => t.step === initialStep);
    if (initialMeta?.sfx === 'toggle') retroAudio.playToggle();
    else if (initialMeta?.sfx === 'tick') retroAudio.playCountdownTick(false);
    else if (initialMeta?.sfx === 'go') retroAudio.playCountdownTick(true);

    const timers: number[] = [];
    const schedule = (ms: number, fn: () => void) => {
      timers.push(window.setTimeout(fn, ms));
    };

    for (const item of INTRO_TIMELINE) {
      if (item.atMs <= clampedElapsed) continue;
      schedule(item.atMs - clampedElapsed, () => {
        setStep(item.step);
        if (item.sfx === 'toggle') retroAudio.playToggle();
        else if (item.sfx === 'tick') retroAudio.playCountdownTick(false);
        else if (item.sfx === 'go') retroAudio.playCountdownTick(true);
      });
    }

    if (!hasOnlineSkip && clampedElapsed < INTRO_TOTAL_MS) {
      schedule(INTRO_TOTAL_MS - clampedElapsed, () => {
        onCompleteRef.current();
      });
    }

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [open, hasOnlineSkip]);

  if (!open) return null;

  const isShowcase = step === 'p1' || step === 'p2';
  const showcasePlayer: 0 | 1 = step === 'p2' ? 1 : 0;
  const countdownText =
    step === 'count-3'
      ? '3'
      : step === 'count-2'
        ? '2'
        : step === 'count-1'
          ? '1'
          : 'DRAW!';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Duelist Introduction and Match Countdown"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#14100c]/92 p-4 mland:p-2 text-[#fbf4e4] select-none"
    >
      {/* Top-Right Skip Intro Control */}
      <button
        type="button"
        disabled={Boolean(onlineSkipState?.mySkipped)}
        onClick={() => {
          if (onlineSkipState) {
            onlineSkipState.onRequestSkip();
          } else {
            onComplete();
          }
        }}
        className={`pixel-btn absolute top-4 right-4 mland:top-2 mland:right-2 text-[8.5px] mland:text-[7.5px] min-h-[40px] mland:min-h-[30px] px-3 mland:px-2.5 whitespace-nowrap border-[3px] border-[#1f150d] ${
          onlineSkipState?.mySkipped
            ? 'bg-[#e5d2af] text-[#5a422d] cursor-not-allowed opacity-85'
            : 'bg-[#efe0c2] text-[#1f150d] hover:bg-[#e5d2af] cursor-pointer'
        }`}
      >
        {onlineSkipState?.mySkipped
          ? `Skipped · Waiting for ${onlineSkipState.opponentName}…`
          : 'Skip Intro →'}
      </button>

      {isShowcase ? (
        <div
          key={step}
          className="animate-intro-card-in w-full max-w-[460px] mland:max-w-[330px] border-[4px] mland:border-[3px] border-[#c6984b] bg-[#201710] p-6 mland:p-3 text-center"
          style={{
            boxShadow: `0 0 0 4px #0d0805, 8px 8px 0 ${showcasePlayer === 0 ? '#b91c1c' : '#1d4ed8'}`,
          }}
        >
          <div className="flex items-center justify-between text-[16px] mland:text-[13px] text-[#e5d2af] border-b-2 border-[#8b7257]/45 pb-2 mland:pb-1">
            <span className="font-px text-[9px] mland:text-[7px]" style={{ color: showcasePlayer === 0 ? '#fca5a5' : '#93c5fd' }}>
              {showcasePlayer === 0 ? 'DUELIST 01 · FIRST TO DRAW' : 'DUELIST 02 · CHALLENGER'}
            </span>
            <span className="tabular-nums text-[#f4d18b]">{startingHp} HP</span>
          </div>

          <div className="my-6 mland:my-2.5 flex flex-col items-center justify-center">
            <div
              className="relative flex items-center justify-center w-[156px] h-[176px] mland:w-[94px] mland:h-[106px] border-[3px] mland:border-[2px] border-[#8b7257] bg-[#faf3e2]"
              style={{
                boxShadow: `6px 6px 0 ${showcasePlayer === 0 ? '#b91c1c' : '#1d4ed8'}`,
              }}
            >
              <div className="animate-mage-idle-bob">
                <WizardSprite
                  playerIndex={showcasePlayer}
                  className="w-[92px] h-[132px] mland:w-[56px] mland:h-[80px]"
                />
              </div>
            </div>
          </div>

          <h2
            className="font-px text-[20px] sm:text-[24px] mland:text-[14px] leading-snug text-[#fbf4e4] break-words"
            style={{
              textShadow: `3px 3px 0 ${showcasePlayer === 0 ? '#991b1b' : '#1e3a8a'}`,
            }}
          >
            {showcasePlayer === 0 ? p1Name : p2Name}
          </h2>
          <p className="mt-2 mland:mt-1 text-[19px] mland:text-[14px] mland:leading-tight text-[#e5d2af]">
            {showcasePlayer === 0
              ? `Ready your wand — ${castTimeSec}s cast timer begins after countdown.`
              : 'Standing opposite in the arena, ready to Counter-Cast.'}
          </p>
        </div>
      ) : (
        <div className="w-full max-w-[540px] mland:max-w-[420px] flex flex-col items-center text-center">
          {/* Both Duelists Facing Off */}
          <div className="mb-6 mland:mb-2.5 flex items-end justify-center gap-8 sm:gap-14 mland:gap-6">
            <div className="flex flex-col items-center gap-1.5 mland:gap-1">
              <div className="border-[3px] mland:border-[2px] border-[#c6984b] bg-[#faf3e2] p-2.5 mland:p-1.5 shadow-[4px_4px_0_#0d0805]">
                <WizardSprite playerIndex={0} className="w-[62px] h-[88px] mland:w-[40px] mland:h-[58px]" />
              </div>
              <span className="font-px text-[9px] mland:text-[7.5px] text-[#fca5a5] max-w-[130px] mland:max-w-[100px] truncate">
                {p1Name}
              </span>
            </div>

            <span className="font-px text-[14px] mland:text-[11px] text-[#f4d18b] pb-10 mland:pb-5">VS</span>

            <div className="flex flex-col items-center gap-1.5 mland:gap-1">
              <div className="border-[3px] mland:border-[2px] border-[#c6984b] bg-[#faf3e2] p-2.5 mland:p-1.5 shadow-[4px_4px_0_#0d0805]">
                <WizardSprite playerIndex={1} className="w-[62px] h-[88px] mland:w-[40px] mland:h-[58px]" />
              </div>
              <span className="font-px text-[9px] mland:text-[7.5px] text-[#93c5fd] max-w-[130px] mland:max-w-[100px] truncate">
                {p2Name}
              </span>
            </div>
          </div>

          <div className="font-px text-[10px] mland:text-[8px] text-[#e5d2af] tracking-wider uppercase mb-3 mland:mb-1.5">
            {p1Name}&apos;s Turn Begins In
          </div>

          <div
            key={step}
            className={`animate-countdown-pop font-px leading-none tabular-nums ${
              step === 'go'
                ? 'text-[42px] sm:text-[56px] mland:text-[32px] text-[#f4d18b]'
                : 'text-[64px] sm:text-[84px] mland:text-[42px] text-[#fbf4e4]'
            }`}
            style={{
              textShadow: step === 'go' ? '5px 5px 0 #991b1b' : '5px 5px 0 #1e3a8a',
            }}
          >
            {countdownText}
          </div>
        </div>
      )}
    </div>
  );
};
