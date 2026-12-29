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
  const headerAccent = isP1 ? 'border-t-[4px] border-t-[#d62828]' : 'border-t-[4px] border-t-[#1d4ed8]';
  const resumeBtnBg = isP1
    ? 'bg-[#991b1b] hover:bg-[#b91c1c] text-[#fbf4e4] border-[#1f150d]'
    : 'bg-[#1d4ed8] hover:bg-[#2563eb] text-[#fbf4e4] border-[#1f150d]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0d0805]/80 backdrop-blur-[2px]"
      onClick={onResume}
      role="dialog"
      aria-modal="true"
      aria-label="Pause Menu"
    >
      <div
        className={`w-full max-w-[340px] bg-[#efe0c2] border-[4px] border-[#1f150d] outline outline-2 outline-[#8b7257] pixel-shadow-lg overflow-hidden ${headerAccent}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#201710] text-[#f4d18b] px-4 py-3 flex items-center justify-between border-b-[3px] border-[#8b7257]">
          <div className="flex items-center gap-2">
            <PausePixelIcon className="w-4 h-4 text-[#f4d18b]" />
            <h2 className="font-px text-[12px] tracking-wider uppercase">MATCH PAUSED</h2>
          </div>
          {isOnline && (
            <span className="font-px text-[7px] px-1.5 py-0.5 bg-[#34261a] border border-[#8b7257] text-[#cbb89d] uppercase">
              LIVE CLOCK
            </span>
          )}
        </div>

        {/* Actions */}
        <div className="p-4 flex flex-col gap-2.5 text-[#1f150d]">
          <button
            type="button"
            onClick={onResume}
            className={`w-full py-2.5 px-3 font-px text-[10px] tracking-wider uppercase pixel-btn flex items-center justify-center gap-2 cursor-pointer ${resumeBtnBg}`}
          >
            <span>▶</span>
            <span>RESUME MATCH</span>
          </button>

          <div className="h-[2px] bg-[#8b7257]/35 my-0.5" />

          {/* SFX Toggle */}
          <button
            type="button"
            onClick={onToggleMute}
            className="w-full py-2 px-3 bg-[#fbf4e4] hover:bg-[#e7d4b0] font-px text-[9px] text-[#1f150d] pixel-btn flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <span className="text-[12px] leading-none">{muted ? '🔇' : '🔊'}</span>
              <span>SOUND FX (SFX)</span>
            </span>
            <span
              className={`px-1.5 py-0.5 border border-[#1f150d] text-[8px] ${
                muted ? 'bg-[#dcc39a] text-[#5e4730]' : 'bg-[#15803d] text-[#fbf4e4]'
              }`}
            >
              {muted ? 'OFF' : 'ON'}
            </span>
          </button>

          {/* Fullscreen Toggle */}
          <button
            type="button"
            onClick={onToggleFullscreen}
            className="w-full py-2 px-3 bg-[#fbf4e4] hover:bg-[#e7d4b0] font-px text-[9px] text-[#1f150d] pixel-btn flex items-center justify-between cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <FullscreenPixelIcon isFullscreen={isFullscreen} className="w-3.5 h-3.5" />
              <span>FULLSCREEN</span>
            </span>
            <span
              className={`px-1.5 py-0.5 border border-[#1f150d] text-[8px] ${
                isFullscreen ? 'bg-[#15803d] text-[#fbf4e4]' : 'bg-[#dcc39a] text-[#5e4730]'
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
              className="w-full py-2 px-3 bg-[#fbf4e4] hover:bg-[#fde68a] font-px text-[9px] text-[#1f150d] pixel-btn flex items-center justify-between cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <span className="text-[12px] leading-none">↺</span>
                <span>RESET MATCH</span>
              </span>
              <span className="text-[8px] text-[#5e4730]">NEW DUEL</span>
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
              className="w-full py-2 px-3 bg-[#e6ecf7] hover:bg-[#d2ddf2] border-[#1e3a8a] font-px text-[9px] text-[#1e3a8a] pixel-btn flex items-center justify-between cursor-pointer"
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
            className="w-full py-2 px-3 bg-[#f9e4df] hover:bg-[#f2cbc2] border-[#991b1b] font-px text-[9px] text-[#991b1b] pixel-btn flex items-center justify-between cursor-pointer"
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
