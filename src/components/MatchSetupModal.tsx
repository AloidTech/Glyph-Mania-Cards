import React, { useEffect, useState } from 'react';
import {
  computeElementStunPenaltySec,
  formatSecondsShort,
  getTimeBracketStunMultiplier,
} from '../engine/sigilRegistry';
import type { ArenaTimeOfDay, StampAssistMode } from '../engine/types';
import {
  DurationPixelIcon,
  ShieldAnchorPixelIcon,
  StatusEffectPixelIcon,
  WizardSprite,
} from './PixelIcons';

export interface MatchSettings {
  castTimeSec: number;
  counterTimeSec: number;
  startingHp: number;
  defendWindowSec: number;
  stampMode: StampAssistMode;
  arenaTimeOfDay: ArenaTimeOfDay;
  p1Name: string;
  p2Name: string;
}

export const DEFAULT_MATCH_SETTINGS: MatchSettings = {
  castTimeSec: 30,
  counterTimeSec: 15,
  startingHp: 150,
  defendWindowSec: 5,
  stampMode: 'stamp',
  arenaTimeOfDay: 'random',
  p1Name: 'Player 1',
  p2Name: 'Player 2',
};

const CAST_TIME_OPTIONS = [15, 20, 30, 45, 60];
const COUNTER_TIME_OPTIONS = [6, 8, 10, 12, 15, 20];
const HP_OPTIONS = [60, 100, 150];
const DEFEND_OPTIONS = [5, 6, 7, 8, 9, 10];
const STAMP_MODE_OPTIONS: Array<{ value: StampAssistMode; label: string; sub: string }> = [
  { value: 'stamp', label: 'Stamp Ink', sub: 'Draws onto pad' },
  { value: 'preview', label: 'Draw Guide', sub: 'Faint trace preview' },
  { value: 'none', label: 'No Stamps', sub: 'Pure freehand' },
];
const ARENA_TIME_OPTIONS: Array<{ value: ArenaTimeOfDay; label: string; sub: string }> = [
  { value: 'day', label: 'Day', sub: 'Sunny clear sky' },
  { value: 'night', label: 'Night', sub: 'Lanterns & stars' },
  { value: 'random', label: 'Alternate', sub: 'Pick each match' },
];

interface MatchSetupModalProps {
  open: boolean;
  initialSettings: MatchSettings;
  canCancel: boolean;
  cancelLabel?: string;
  onStartMatch: (settings: MatchSettings) => void;
  onCancel?: () => void;
  onGoHome?: () => void;
}

export const MatchSetupModal: React.FC<MatchSetupModalProps> = ({
  open,
  initialSettings,
  canCancel,
  cancelLabel = 'Resume',
  onStartMatch,
  onCancel,
  onGoHome,
}) => {
  const safeCastTime = (v: number) =>
    CAST_TIME_OPTIONS.includes(v) ? v : DEFAULT_MATCH_SETTINGS.castTimeSec;
  const safeCounterTime = (v: number) =>
    COUNTER_TIME_OPTIONS.includes(v) ? v : DEFAULT_MATCH_SETTINGS.counterTimeSec;
  const safeHp = (v: number) => (HP_OPTIONS.includes(v) ? v : DEFAULT_MATCH_SETTINGS.startingHp);
  const safeDefendWindow = (v: number) =>
    DEFEND_OPTIONS.includes(v) ? v : DEFAULT_MATCH_SETTINGS.defendWindowSec;

  const [step, setStep] = useState<0 | 1>(0);
  const [castTimeSec, setCastTimeSec] = useState(() => safeCastTime(initialSettings.castTimeSec));
  const [counterTimeSec, setCounterTimeSec] = useState(() =>
    safeCounterTime(initialSettings.counterTimeSec),
  );
  const [startingHp, setStartingHp] = useState(() => safeHp(initialSettings.startingHp));
  const [defendWindowSec, setDefendWindowSec] = useState(() =>
    safeDefendWindow(initialSettings.defendWindowSec),
  );
  const [stampMode, setStampMode] = useState<StampAssistMode>(initialSettings.stampMode ?? 'stamp');
  const [arenaTimeOfDay, setArenaTimeOfDay] = useState<ArenaTimeOfDay>(
    initialSettings.arenaTimeOfDay ?? 'random',
  );
  const [p1Name, setP1Name] = useState(initialSettings.p1Name);
  const [p2Name, setP2Name] = useState(initialSettings.p2Name);
  const [rulesExpanded, setRulesExpanded] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setCastTimeSec(safeCastTime(initialSettings.castTimeSec));
    setCounterTimeSec(safeCounterTime(initialSettings.counterTimeSec));
    setStartingHp(safeHp(initialSettings.startingHp));
    setDefendWindowSec(safeDefendWindow(initialSettings.defendWindowSec));
    setStampMode(initialSettings.stampMode ?? 'stamp');
    setArenaTimeOfDay(initialSettings.arenaTimeOfDay ?? 'random');
    setP1Name(initialSettings.p1Name);
    setP2Name(initialSettings.p2Name);
    setRulesExpanded(false);
  }, [open, initialSettings]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 0) {
      setStep(1);
      return;
    }
    onStartMatch({
      castTimeSec,
      counterTimeSec,
      startingHp,
      defendWindowSec,
      stampMode,
      arenaTimeOfDay,
      p1Name: p1Name.trim() || 'Player 1',
      p2Name: p2Name.trim() || 'Player 2',
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Match Setup"
      className="fixed inset-0 z-40 bg-[#0d0805]/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-[480px] max-h-[calc(100dvh-24px)] flex flex-col bg-[#efe0c2] border-[4px] border-[#1f150d] outline outline-2 outline-[#8b7257] pixel-shadow text-[#1f150d] my-auto overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 px-4 py-3 sm:px-5 sm:py-4 bg-[#201710] text-[#f3e8d6] border-b-[3px] border-[#8b7257] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-px text-[12px] md:text-[14px] leading-snug text-[#f4d18b]">
                {step === 0 ? 'Duelists' : 'Match Settings'}
              </h2>
              <span className="text-[15px] text-[#cbb89d] tabular-nums shrink-0">
                {step + 1} / 2
              </span>
            </div>
            <p className="text-[15px] sm:text-[17px] text-[#cbb89d] mt-0.5 leading-snug">
              {step === 0
                ? 'Name both wizards entering the arena.'
                : 'Configure timers, health, and counter response.'}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onGoHome && (
              <button
                type="button"
                onClick={onGoHome}
                className="font-px text-[8px] px-2.5 py-2 border-2 border-[#8b7257] bg-[#2a2118] text-[#f3e8d6] hover:border-[#f4d18b] hover:text-[#f4d18b] whitespace-nowrap cursor-pointer"
              >
                Home
              </button>
            )}
            {canCancel && onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="font-px text-[8px] px-2.5 py-2 border-2 border-[#c6984b] bg-[#34261a] text-[#f4d18b] hover:bg-[#4f3a26] whitespace-nowrap cursor-pointer"
              >
                {cancelLabel}
              </button>
            )}
          </div>
        </div>

        {/* Two-Slide Horizontal Track */}
        <div className="overflow-y-auto overflow-x-hidden flex-1 min-h-0">
          <div
            className="flex w-[200%] items-start transition-transform duration-300 ease-out"
            style={{ transform: step === 0 ? 'translateX(0%)' : 'translateX(-50%)' }}
          >
            {/* ── SLIDE 1: PLAYER NAMES ── */}
            <div
              className={`w-1/2 shrink-0 px-4 sm:px-5 flex flex-col gap-4 ${
                step === 0 ? 'py-4 sm:py-5 h-auto' : 'h-0 overflow-hidden py-0'
              }`}
            >
              <div className="space-y-4">
                <div className="border-[3px] border-[#4f3a26] bg-[#fbf4e4] p-3 flex items-center gap-3 pixel-shadow-sm">
                  <div className="p-1 bg-[#241a11] border-2 border-[#991b1b] shrink-0">
                    <WizardSprite playerIndex={0} className="w-10 h-14 block" />
                  </div>
                  <label className="block flex-1 min-w-0 space-y-1">
                    <span className="font-px text-[8.5px] text-[#b91c1c] block">Player 1</span>
                    <input
                      type="text"
                      maxLength={16}
                      value={p1Name}
                      onChange={(e) => setP1Name(e.target.value)}
                      placeholder="Player 1"
                      disabled={step !== 0}
                      className="w-full border-[3px] border-[#4f3a26] px-3 py-1.5 text-[20px] bg-[#fffaf0] text-[#1f150d] placeholder:text-[#8b7257] focus:outline-none focus:border-[#991b1b]"
                    />
                  </label>
                </div>

                <div className="border-[3px] border-[#4f3a26] bg-[#fbf4e4] p-3 flex items-center gap-3 pixel-shadow-sm">
                  <div className="p-1 bg-[#241a11] border-2 border-[#1e3a8a] shrink-0">
                    <WizardSprite playerIndex={1} className="w-10 h-14 block" />
                  </div>
                  <label className="block flex-1 min-w-0 space-y-1">
                    <span className="font-px text-[8.5px] text-[#1d4ed8] block">Player 2</span>
                    <input
                      type="text"
                      maxLength={16}
                      value={p2Name}
                      onChange={(e) => setP2Name(e.target.value)}
                      placeholder="Player 2"
                      disabled={step !== 0}
                      className="w-full border-[3px] border-[#4f3a26] px-3 py-1.5 text-[20px] bg-[#fffaf0] text-[#1f150d] placeholder:text-[#8b7257] focus:outline-none focus:border-[#1d4ed8]"
                    />
                  </label>
                </div>
              </div>

              <button
                type="submit"
                disabled={step !== 0}
                className="pixel-btn w-full bg-[#241a11] text-[#f4d18b] border-[#1f150d] hover:bg-[#34261a] text-[10px] min-h-[50px] px-4 whitespace-nowrap cursor-pointer"
              >
                Next: Match Settings →
              </button>
            </div>

            {/* ── SLIDE 2: MATCH SETTINGS ── */}
            <div
              className={`w-1/2 shrink-0 px-4 sm:px-5 space-y-3.5 ${
                step === 1 ? 'pt-4 sm:pt-5 pb-3 h-auto' : 'h-0 overflow-hidden py-0'
              }`}
            >
              {/* Cast Time Setting */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-px text-[9px] text-[#1f150d]">
                    <DurationPixelIcon className="w-4 h-4 shrink-0 text-[#5e4730]" />
                    <span>Cast Time</span>
                  </span>
                  <span className="text-[17px] text-[#5e4730] tabular-nums whitespace-nowrap">
                    {castTimeSec}s ·{' '}
                    <strong className="text-[#b91c1c]">
                      Stun ×{getTimeBracketStunMultiplier(castTimeSec)}
                    </strong>
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {CAST_TIME_OPTIONS.map((sec) => {
                    const active = castTimeSec === sec;
                    const mult = getTimeBracketStunMultiplier(sec);
                    return (
                      <button
                        key={sec}
                        type="button"
                        disabled={step !== 1}
                        onClick={() => setCastTimeSec(sec)}
                        className={`py-1.5 border-[3px] tabular-nums whitespace-nowrap transition-colors flex flex-col items-center leading-tight cursor-pointer ${
                          active
                            ? 'bg-[#241a11] text-[#f4d18b] border-[#1f150d] pixel-shadow-sm'
                            : 'bg-[#fbf4e4] text-[#1f150d] border-[#4f3a26] hover:bg-[#e7d4b0]'
                        }`}
                      >
                        <span className="font-px text-[9px]">{sec}s</span>
                        <span
                          className={`text-[13px] mt-0.5 ${
                            active ? 'text-[#fca5a5]' : 'text-[#b91c1c]'
                          }`}
                        >
                          ×{mult}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Counter Response Time (Time to tap Counter or Take Hit) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-px text-[9px] text-[#1f150d]">
                    <DurationPixelIcon className="w-4 h-4 shrink-0 text-[#5e4730]" />
                    <span>Counter Response Time</span>
                  </span>
                  <span className="text-[17px] text-[#5e4730] tabular-nums whitespace-nowrap">
                    {defendWindowSec}s to respond
                  </span>
                </div>
                <div className="grid grid-cols-6 gap-1.5">
                  {DEFEND_OPTIONS.map((sec) => {
                    const active = defendWindowSec === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        disabled={step !== 1}
                        onClick={() => setDefendWindowSec(sec)}
                        className={`font-px text-[8px] sm:text-[9px] py-2 border-[3px] tabular-nums whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#241a11] text-[#f4d18b] border-[#1f150d] pixel-shadow-sm'
                            : 'bg-[#fbf4e4] text-[#1f150d] border-[#4f3a26] hover:bg-[#e7d4b0]'
                        }`}
                      >
                        {sec}s
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Counter Draw Time Setting */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-px text-[9px] text-[#1f150d]">
                    <DurationPixelIcon className="w-4 h-4 shrink-0 text-[#5e4730]" />
                    <span>Counter Draw Time</span>
                  </span>
                  <span className="text-[17px] text-[#5e4730] tabular-nums whitespace-nowrap">
                    {counterTimeSec}s to draw
                  </span>
                </div>
                <div className="grid grid-cols-6 gap-1.5">
                  {COUNTER_TIME_OPTIONS.map((sec) => {
                    const active = counterTimeSec === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        disabled={step !== 1}
                        onClick={() => setCounterTimeSec(sec)}
                        className={`font-px text-[8px] sm:text-[9px] py-2 border-[3px] tabular-nums whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#241a11] text-[#f4d18b] border-[#1f150d] pixel-shadow-sm'
                            : 'bg-[#fbf4e4] text-[#1f150d] border-[#4f3a26] hover:bg-[#e7d4b0]'
                        }`}
                      >
                        {sec}s
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Starting Health */}
              <div className="space-y-1.5">
                <span className="flex items-center gap-2 min-h-[18px] font-px text-[8.5px] text-[#1f150d]">
                  <ShieldAnchorPixelIcon className="w-4 h-4 shrink-0 text-[#5e4730]" />
                  <span>Starting Health</span>
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {HP_OPTIONS.map((hp) => {
                    const active = startingHp === hp;
                    return (
                      <button
                        key={hp}
                        type="button"
                        disabled={step !== 1}
                        onClick={() => setStartingHp(hp)}
                        className={`font-px text-[8.5px] py-2 border-[3px] tabular-nums whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#241a11] text-[#f4d18b] border-[#1f150d] pixel-shadow-sm'
                            : 'bg-[#fbf4e4] text-[#1f150d] border-[#4f3a26] hover:bg-[#e7d4b0]'
                        }`}
                      >
                        {hp} HP
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Quick Stamp Assist Mode */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-px text-[8.5px] text-[#1f150d]">Quick Stamps Mode</span>
                  <span className="text-[16px] text-[#5e4730]">
                    {stampMode === 'stamp'
                      ? 'Auto-stamps ink'
                      : stampMode === 'preview'
                        ? 'Faint trace preview'
                        : 'Hidden in match'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {STAMP_MODE_OPTIONS.map((opt) => {
                    const active = stampMode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={step !== 1}
                        onClick={() => setStampMode(opt.value)}
                        className={`py-2 px-1.5 border-[3px] transition-colors flex flex-col items-center leading-tight cursor-pointer ${
                          active
                            ? 'bg-[#241a11] text-[#f4d18b] border-[#1f150d] pixel-shadow-sm'
                            : 'bg-[#fbf4e4] text-[#1f150d] border-[#4f3a26] hover:bg-[#e7d4b0]'
                        }`}
                      >
                        <span className="font-px text-[7.5px] sm:text-[8px] whitespace-nowrap">
                          {opt.label}
                        </span>
                        <span
                          className={`text-[12px] mt-0.5 leading-none ${
                            active ? 'text-[#cbb89d]' : 'text-[#5e4730]'
                          }`}
                        >
                          {opt.sub}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Arena Sky / Time of Day */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-px text-[8.5px] text-[#1f150d]">Arena Sky</span>
                  <span className="text-[16px] text-[#5e4730]">
                    {arenaTimeOfDay === 'day'
                      ? 'Sunny daylight'
                      : arenaTimeOfDay === 'night'
                        ? 'Starry lit night'
                        : 'Alternate per match'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {ARENA_TIME_OPTIONS.map((opt) => {
                    const active = arenaTimeOfDay === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={step !== 1}
                        onClick={() => setArenaTimeOfDay(opt.value)}
                        className={`py-2 px-1.5 border-[3px] transition-colors flex flex-col items-center leading-tight cursor-pointer ${
                          active
                            ? 'bg-[#241a11] text-[#f4d18b] border-[#1f150d] pixel-shadow-sm'
                            : 'bg-[#fbf4e4] text-[#1f150d] border-[#4f3a26] hover:bg-[#e7d4b0]'
                        }`}
                      >
                        <span className="font-px text-[7.5px] sm:text-[8px] whitespace-nowrap">
                          {opt.label}
                        </span>
                        <span
                          className={`text-[12px] mt-0.5 leading-none ${
                            active ? 'text-[#cbb89d]' : 'text-[#5e4730]'
                          }`}
                        >
                          {opt.sub}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Truncated Click-to-Expand Rules Box */}
              <button
                type="button"
                disabled={step !== 1}
                aria-expanded={rulesExpanded}
                onClick={() => setRulesExpanded((v) => !v)}
                className="w-full text-left border-2 border-[#4f3a26] bg-[#e7d5b2] hover:bg-[#dec79c] p-3 flex items-start gap-2.5 text-[17px] leading-snug text-[#2d1e12] transition-colors cursor-pointer"
              >
                <StatusEffectPixelIcon effectType="STUNNED" className="w-5 h-5 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className={rulesExpanded ? '' : 'line-clamp-2'}>
                    <strong className="text-[#1f150d]">Counter Clashes &amp; Stun:</strong> Read the
                    pre-cast banner to plan a Counter against any Projectile or Stationary phenomenon.
                    Stuns scale with your Cast Time bracket (currently{' '}
                    <span className="font-bold text-[#b91c1c]">
                      ×{getTimeBracketStunMultiplier(castTimeSec)}
                    </span>
                    ). Winning Projectile clashes trigger{' '}
                    <span className="font-bold text-[#9a3412]">+35% Power Surge + Surge Stun</span>{' '}
                    (all Surge hits stun at least -
                    {formatSecondsShort(
                      computeElementStunPenaltySec('FIRE', 24, { boosted: true, castTimeSec }),
                    )}
                    , and boosted Earth/Wind punish even harder). Stationary phenomena gain{' '}
                    <span className="font-bold text-[#1e3a8a]">×1.35</span> clash defense (both as
                    live Counters and standing guards), nullify cleanly with zero effects, and break
                    after blocking one spell; breaching them deals base 1.0× power. Earth deals{' '}
                    <span className="font-bold text-[#b91c1c]">
                      -
                      {formatSecondsShort(
                        computeElementStunPenaltySec('EARTH', 24, { castTimeSec }),
                      )}
                    </span>{' '}
                    base Stun and Wind deals{' '}
                    <span className="font-bold text-[#0f766e]">
                      -
                      {formatSecondsShort(computeElementStunPenaltySec('AIR', 24, { castTimeSec }))}
                    </span>{' '}
                    base Stun + pushback.
                  </p>
                  <span className="mt-1 inline-block font-px text-[8px] text-[#1f150d] underline">
                    {rulesExpanded ? 'Show less' : 'Show more'}
                  </span>
                </div>
              </button>

              {/* Back + Start Match CTA Row (sticky when rules expand on short mobile screens) */}
              <div className="sticky bottom-0 bg-[#e7d5b2] pt-2.5 pb-2 -mx-4 px-4 sm:-mx-5 sm:px-5 border-t-2 border-[#8b7257] flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={step !== 1}
                  onClick={() => setStep(0)}
                  className="pixel-btn bg-[#fbf4e4] text-[#1f150d] hover:bg-[#dcc39a] text-[9px] min-h-[50px] px-3 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  ← Back
                </button>
                <button
                  type="submit"
                  disabled={step !== 1}
                  className="pixel-btn flex-1 bg-[#241a11] text-[#f4d18b] hover:bg-[#34261a] text-[10px] min-h-[50px] px-4 whitespace-nowrap cursor-pointer"
                >
                  Start Match
                </button>
              </div>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
};
