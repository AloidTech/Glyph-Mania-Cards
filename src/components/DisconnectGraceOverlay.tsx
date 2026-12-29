import React from 'react';
import { Clock, Trophy, WifiOff } from 'lucide-react';
import type { DisconnectPauseState } from '../engine/multiplayerTypes';

interface DisconnectGraceOverlayProps {
  pause: DisconnectPauseState | null;
  onKeepWaiting: () => void;
  onClaimForfeit: () => void;
}

export const DisconnectGraceOverlay: React.FC<DisconnectGraceOverlayProps> = ({
  pause,
  onKeepWaiting,
  onClaimForfeit,
}) => {
  if (!pause) return null;

  const secLeft = Math.max(0, Math.ceil(pause.graceRemainingMs / 1000));
  const pct =
    pause.graceTotalMs > 0
      ? Math.max(0, Math.min(100, (pause.graceRemainingMs / pause.graceTotalMs) * 100))
      : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="disconnect-grace-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d0805]/75 p-4"
    >
      <div className="w-full max-w-[420px] border-[4px] border-[#1f150d] outline outline-2 outline-[#8b7257] bg-[#efe0c2] p-5 pixel-shadow space-y-4 text-center text-[#1f150d]">
        <div className="mx-auto w-12 h-12 border-[3px] border-[#1f150d] bg-[#f8e7bf] text-[#b45309] flex items-center justify-center">
          <WifiOff className="w-6 h-6" />
        </div>

        <div className="space-y-1.5">
          <h2 id="disconnect-grace-title" className="font-px text-[11px] text-[#1f150d]">
            OPPONENT RECONNECTING
          </h2>
          <p className="text-[19px] text-[#4f3a26] leading-snug">
            <strong className="text-[#1f150d]">{pause.disconnectedName}</strong> lost connection. All duel timers are paused while they reconnect.
          </p>
        </div>

        {!pause.canClaimForfeit ? (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between text-[17px] text-[#5e4730] tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-4 h-4" />
                Auto-wait grace window
              </span>
              <strong className="font-px text-[11px] text-[#b45309]">{secLeft}s</strong>
            </div>
            <div className="w-full h-3.5 border-[3px] border-[#1f150d] bg-[#0f0a06] overflow-hidden">
              <div
                className="h-full bg-[#d97706] transition-[width] duration-200"
                style={{ width: `${pct}%` }}
              />
            </div>
            <p className="text-[16px] text-[#5e4730]">
              After 20s you can choose to keep waiting or claim victory and leave.
            </p>
          </div>
        ) : (
          <div className="space-y-3 pt-1">
            <div className="border-2 border-[#b45309] bg-[#f8e7bf] px-3 py-2 text-[17px] text-[#78350f]">
              {pause.waitingExtended
                ? `Still holding the table for ${pause.disconnectedName} — you can claim victory anytime.`
                : `${pause.disconnectedName} hasn't returned after 20s.`}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={onKeepWaiting}
                disabled={pause.waitingExtended}
                className="pixel-btn bg-[#fbf4e4] hover:bg-[#e7d4b0] text-[#1f150d] text-[8.5px] py-3 px-3 cursor-pointer disabled:opacity-60"
              >
                {pause.waitingExtended ? 'KEEPING TABLE…' : 'KEEP WAITING'}
              </button>
              <button
                type="button"
                onClick={onClaimForfeit}
                className="pixel-btn bg-[#15803d] hover:bg-[#166534] text-[#fbf4e4] text-[8.5px] py-3 px-3 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trophy className="w-3.5 h-3.5" />
                <span>CLAIM VICTORY</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
