import React, { useEffect, useState } from 'react';
import { Check, Swords, X } from 'lucide-react';
import type { LobbySettings, RoomChallengeSummary } from '../engine/multiplayerTypes';
import { WizardSprite } from './PixelIcons';

interface ChallengePopupModalProps {
  challenge: RoomChallengeSummary | null;
  settings: LobbySettings;
  onAccept: (challengeId: string) => void;
  onDecline: (challengeId: string) => void;
}

export const ChallengePopupModal: React.FC<ChallengePopupModalProps> = ({
  challenge,
  settings,
  onAccept,
  onDecline,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!challenge) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [challenge]);

  if (!challenge) return null;

  const totalMs = Math.max(1000, challenge.expiresAt - challenge.createdAt);
  const remMs = Math.max(0, challenge.expiresAt - nowMs);
  const secLeft = Math.ceil(remMs / 1000);
  const pct = Math.max(0, Math.min(100, (remMs / totalMs) * 100));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="challenge-popup-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div className="w-full max-w-[410px] border-[4px] border-[#111] bg-white pixel-shadow overflow-hidden animate-pair-banner-enter">
        {/* Top Crimson/Cobalt Clash Accent */}
        <div className="bg-[#111] text-white px-4 py-2.5 flex items-center justify-between gap-2 border-b-[3px] border-[#111]">
          <div className="flex items-center gap-2">
            <Swords className="w-4 h-4 text-[#facc15]" />
            <h2 id="challenge-popup-title" className="font-px text-[10px] tracking-wider uppercase">
              DUEL CHALLENGE!
            </h2>
          </div>
          <span className="font-px text-[9px] text-[#fde047] tabular-nums">{secLeft}s</span>
        </div>

        {/* Countdown Progress Bar */}
        <div className="w-full h-2 bg-[#e5e5e5] border-b-2 border-[#111] overflow-hidden">
          <div
            className="h-full bg-[#d62828] transition-[width] duration-200"
            style={{ width: `${pct}%` }}
          />
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-3.5 border-[3px] border-[#b91c1c] bg-[#fff5f5] p-3">
            <div className="w-16 h-16 shrink-0 flex items-center justify-center border-2 border-[#111] bg-white">
              <WizardSprite playerIndex={0} className="w-12 h-14" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-px text-[7.5px] text-[#b91c1c] uppercase">CHALLENGER</div>
              <div className="font-px text-[11px] text-[#111] truncate mt-0.5">
                {challenge.challengerName}
              </div>
              <p className="text-[17px] text-[#444] leading-snug mt-1">
                challenges you to a 1v1 spell duel!
              </p>
            </div>
          </div>

          <div className="border-2 border-[#111] bg-[#fafafa] px-3 py-2 text-center text-[16px] text-[#333] tabular-nums">
            {settings.maxHp} HP · {settings.castTimeSec}s Cast · {settings.counterTimeSec}s Counter
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onDecline(challenge.challengeId)}
              className="pixel-btn bg-white hover:bg-[#fee2e2] text-[#991b1b] border-[#991b1b] text-[9px] py-3 px-3 inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <X className="w-4 h-4 shrink-0" />
              <span>DECLINE</span>
            </button>
            <button
              type="button"
              onClick={() => onAccept(challenge.challengeId)}
              className="pixel-btn bg-[#15803d] hover:bg-[#166534] text-white text-[9px] py-3 px-3 inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4 shrink-0" />
              <span>ACCEPT DUEL</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
