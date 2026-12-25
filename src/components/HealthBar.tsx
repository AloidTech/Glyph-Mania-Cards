import React from 'react';
import { HeartHealthIcon } from './PixelIcons';

export interface HealthBarProps {
  hp: number;
  maxHp?: number;
  /** Optional short player tag shown on the left (e.g. "P1", "P2", "YOU", "FOE") */
  label?: string;
  /** Optional accent color for the small player tag badge (bar fill is ALWAYS green) */
  labelTone?: 'p1' | 'p2' | 'neutral';
  /** Visual density preset */
  size?: 'sm' | 'md' | 'overhead';
  /** Whether to show "hp/maxHp" or just "hp" inside the bar */
  showMax?: boolean;
  /** Extra wrapper classes */
  className?: string;
}

const HP_TEXT_SHADOW =
  '-1px -1px 0 #052e16, 1px -1px 0 #052e16, -1px 1px 0 #052e16, 1px 1px 0 #052e16, 0 1.5px 0 #052e16';

/**
 * Shared pixel-arcade Health Bar used across local drafting, online drafting,
 * opponent card-back views, and Arena / Spell scenes.
 * Always displays a health icon, green fill for both players, and the HP number centered inside the bar.
 */
export const HealthBar: React.FC<HealthBarProps> = ({
  hp,
  maxHp = 100,
  label,
  labelTone = 'neutral',
  size = 'md',
  showMax = true,
  className = '',
}) => {
  const safeMax = Math.max(1, maxHp);
  const clampedHp = Math.max(0, Math.min(safeMax, Math.round(hp)));
  const pct = Math.max(0, Math.min(100, (clampedHp / safeMax) * 100));

  const labelClass =
    labelTone === 'p1'
      ? 'bg-[#991b1b] text-white border-[#450a0a]'
      : labelTone === 'p2'
        ? 'bg-[#1e3a8a] text-white border-[#172554]'
        : 'bg-[#111] text-white border-[#111]';

  if (size === 'overhead') {
    return (
      <div className={`inline-flex items-center gap-1 select-none ${className}`}>
        <HeartHealthIcon className="w-3.5 h-3.5 shrink-0 drop-shadow-[0_1px_0_rgba(0,0,0,0.9)]" />
        <div className="relative h-[14px] w-[72px] bg-[#0f1f14] border-[1.5px] border-[#111] overflow-hidden shadow-[0_2px_0_rgba(0,0,0,0.65)]">
          <div
            className="h-full transition-[width] duration-200 ease-out"
            style={{
              width: `${pct}%`,
              background: 'linear-gradient(180deg, #4ade80 0%, #22c55e 38%, #16a34a 100%)',
            }}
          />
          <div
            className="absolute inset-0 flex items-center justify-center font-px text-[7px] text-white leading-none tracking-tight pointer-events-none"
            style={{ textShadow: HP_TEXT_SHADOW }}
          >
            {showMax ? `${clampedHp}/${safeMax}` : `${clampedHp}`}
          </div>
        </div>
      </div>
    );
  }

  const isSmall = size === 'sm';

  return (
    <div className={`inline-flex items-center gap-1.5 select-none ${className}`}>
      {label && (
        <span
          className={`font-px border px-1.5 py-0.5 leading-none shrink-0 ${
            isSmall ? 'text-[7px]' : 'text-[8px]'
          } ${labelClass}`}
        >
          {label}
        </span>
      )}

      <div className="flex items-center flex-1 min-w-0">
        <div
          className={`flex items-center justify-center bg-[#052e16] border-2 border-[#111] border-r-0 shrink-0 ${
            isSmall ? 'h-[19px] w-[19px]' : 'h-[23px] w-[23px]'
          }`}
        >
          <HeartHealthIcon className={isSmall ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
        </div>

        <div
          className={`relative flex-1 min-w-[72px] bg-[#14291b] border-2 border-[#111] overflow-hidden ${
            isSmall ? 'h-[19px]' : 'h-[23px]'
          }`}
          role="progressbar"
          aria-valuenow={clampedHp}
          aria-valuemin={0}
          aria-valuemax={safeMax}
          aria-label={label ? `${label} health` : 'Health'}
        >
          {/* Green fill with top pixel highlight strip */}
          <div
            className="h-full transition-[width] duration-200 ease-out relative"
            style={{
              width: `${pct}%`,
              background: 'linear-gradient(180deg, #4ade80 0%, #22c55e 32%, #16a34a 100%)',
            }}
          >
            {pct > 0 && (
              <div className="absolute inset-x-0 top-0 h-[2px] bg-[#bbf7d0]/60 pointer-events-none" />
            )}
          </div>

          {/* HP Number centered directly inside the bar */}
          <div
            className={`absolute inset-0 flex items-center justify-center font-px text-white leading-none tracking-tight pointer-events-none ${
              isSmall ? 'text-[8px]' : 'text-[9px]'
            }`}
            style={{ textShadow: HP_TEXT_SHADOW }}
          >
            {showMax ? `${clampedHp}/${safeMax}` : `${clampedHp}`}
          </div>
        </div>
      </div>
    </div>
  );
};
