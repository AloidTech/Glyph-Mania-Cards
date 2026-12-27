import React, { useEffect } from 'react';
import { DoorOpen } from 'lucide-react';
import { FullscreenPixelIcon, HomePixelIcon, PausePixelIcon } from './PixelIcons';

interface PauseMenuModalProps {
  open: boolean;
  /** 0 = Player 1 (crimson), 1 = Player 2 (cobalt) */
  activePlayer: 0 | 1;
  muted: boolean;
  isFullscreen: boolean;
  isOnline?: boolean;
  roomCode?: string;
  onResume: () => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onReset?: () => void;
  onReturnToRoom?: () => void;
  onExit: () => void;
}

export const PauseMenuModal: React.FC<PauseMenuModalProps> = ({
  open,
  activePlayer,
  muted,
  isFullscreen,
  isOnline = false,
  roomCode,
  onResume,
  onToggleMute,
  onToggleFullscreen,
  onReset,
  onReturnToRoom,
  onExit,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onResume();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onResume]);

  if (!open) return null;

  const isP1 = activePlayer === 0;
  const headerBg = isP1 ? 'bg-[#7f1d1d]' : 'bg-[#1e3a8a]';
  const frameBorder = isP1 ? 'border-[#7f1d1d]' : 'border-[#1e3a8a]';
  const resumeBtnBg = isP1
    ? 'bg-[#991b1b] hover:bg-[#b91c1c] text-white border-[#450a0a]'
    : 'bg-[#1d4ed8] hover:bg-[#2563eb] text-white border-[#172554]';
  const surfaceBg = isP1 ? 'bg-[#fff5f5]' : 'bg-[#f0f6ff]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0d0d14]/75 backdrop-blur-[2px]"
      onClick={onResume}
      role="dialog"
      aria-modal="true"
      aria-label="Pause Menu"
    >
      <div
        className={`w-full max-w-[340px] ${surfaceBg} border-[3px] ${frameBorder} pixel-shadow-lg overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className={`${headerBg} text-white px-4 py-3 flex items-center justify-between border-b-2 border-[#111]`}>
          <div className="flex items-center gap-2">
            <PausePixelIcon className="w-4 h-4 text-white" />
            <h2 className="font-px text-[12px] tracking-wider uppercase">MATCH PAUSED</h2>
          </div>
          {isOnline && (
            <span className="font-px text-[7px] px-1.5 py-0.5 bg-black/30 border border-white/40 uppercase">
              LIVE CLOCK
            </span>
          )}
        </div>

        {/* Actions */}
        <div className="p-4 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className={`w-full py-2.5 px-3 border-2 font-px text-[10px] tracking-wider uppercase pixel-btn flex items-center justify-center gap-2 cursor-pointer ${resumeBtnBg}`}
          >
            <span>▶</span>
            <span>RESUME MATCH</span>
          </button>

          <div className="h-[1px] bg-[#111]/15 my-0.5" />

          {/* SFX Toggle */}
          <button
            type="button"
            onClick={onToggleMute}
            className="w-full py-2 px-3 bg-white hover:bg-[#f4f4f5] border-2 border-[#111] font-px text-[9px] text-[#111] pixel-btn flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <span className="text-[12px] leading-none">{muted ? '🔇' : '🔊'}</span>
              <span>SOUND FX (SFX)</span>
            </span>
            <span
              className={`px-1.5 py-0.5 border border-[#111] text-[8px] ${
                muted ? 'bg-[#e4e4e7] text-[#52525b]' : 'bg-[#16a34a] text-white'
              }`}
            >
              {muted ? 'OFF' : 'ON'}
            </span>
          </button>

          {/* Fullscreen Toggle */}
          <button
            type="button"
            onClick={onToggleFullscreen}
            className="w-full py-2 px-3 bg-white hover:bg-[#f4f4f5] border-2 border-[#111] font-px text-[9px] text-[#111] pixel-btn flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <FullscreenPixelIcon isFullscreen={isFullscreen} className="w-3.5 h-3.5" />
              <span>FULLSCREEN</span>
            </span>
            <span
              className={`px-1.5 py-0.5 border border-[#111] text-[8px] ${
                isFullscreen ? 'bg-[#16a34a] text-white' : 'bg-[#e4e4e7] text-[#52525b]'
              }`}
            >
              {isFullscreen ? 'ON' : 'OFF'}
            </span>
          </button>

          {/* Reset Match (Offline / Local only) */}
          {onReset && (
            <button
              type="button"
              onClick={() => {
                onResume();
                onReset();
              }}
              className="w-full py-2 px-3 bg-white hover:bg-[#fef3c7] border-2 border-[#111] font-px text-[9px] text-[#111] pixel-btn flex items-center justify-between cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <span className="text-[12px] leading-none">↺</span>
                <span>RESET MATCH</span>
              </span>
              <span className="text-[8px] text-[#71717a]">NEW DUEL</span>
            </button>
          )}

          {/* Return to Room (Online only) */}
          {isOnline && onReturnToRoom && (
            <button
              type="button"
              onClick={() => {
                onResume();
                onReturnToRoom();
              }}
              className="w-full py-2 px-3 bg-[#eff6ff] hover:bg-[#dbeafe] border-2 border-[#1e3a8a] font-px text-[9px] text-[#1e3a8a] pixel-btn flex items-center justify-between cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <DoorOpen className="w-3.5 h-3.5 shrink-0" />
                <span>BACK TO ROOM</span>
              </span>
              <span className="text-[8px]">{roomCode ?? 'LOBBY'}</span>
            </button>
          )}

          {/* Exit / Leave Room */}
          <button
            type="button"
            onClick={() => {
              onResume();
              onExit();
            }}
            className="w-full py-2 px-3 bg-[#fef2f2] hover:bg-[#fee2e2] border-2 border-[#991b1b] font-px text-[9px] text-[#991b1b] pixel-btn flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <HomePixelIcon className="w-3.5 h-3.5" />
              <span>{isOnline ? 'LEAVE ROOM (HOME)' : 'EXIT TO TITLE'}</span>
            </span>
            <span className="text-[8px]">EXIT</span>
          </button>
        </div>
      </div>
    </div>
  );
};
