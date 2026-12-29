import React from 'react';
import { HeartHealthIcon } from './PixelIcons';

export interface HealthBarProps {
  hp: number;
  maxHp?: number;
  /** Optional short player tag shown on the left (e.g. "P1", "P2", "YOU", "FOE") */
  label?: string;
  /** Optional accent color for the small player tag badge (bar fill is ALWAYS emerald green) */
  labelTone?: 'p1' | 'p2' | 'neutral';
  /** Visual density preset */
  size?: 'sm' | 'md' | 'overhead';
  /** Whether to show "hp/maxHp" or just "hp" inside the bar */
  showMax?: boolean;
  /** Extra wrapper classes */
  className?: string;
}

const HP_TEXT_SHADOW =
  '-1px -1px 0 #0d0805, 1px -1px 0 #0d0805, -1px 1px 0 #0d0805, 1px 1px 0 #0d0805, 0 1.5px 0 #0d0805';

/**
 * Shared dark-framed pixel-beveled Health Bar matching the warm candlelit espresso & brass HUD aesthetic:
 * - Crimson P1 / Cobalt P2 beveled tag plaque
 * - Unified warm espresso beveled housing with glossy crimson pixel heart + emerald HP bar + centered outlined HP readout.
 */
export const HealthBar: React.FC<HealthBarProps> = ({
  hp,
  maxHp = 100,
  label,
  labelTone = 'neutral',
  size = 'md',
  showMax = false,
  className = '',
}) => {
  const safeMax = Math.max(1, maxHp);
  const clampedHp = Math.max(0, Math.min(safeMax, Math.round(hp)));
  const pct = Math.max(0, Math.min(100, (clampedHp / safeMax) * 100));

  const tagStyle: React.CSSProperties =
    labelTone === 'p1'
      ? {
          background: 'linear-gradient(180deg, #991b1b 0%, #6e151f 100%)',
          borderColor: '#c92a35',
          boxShadow:
            '0 0 0 1.5px #0d0805, inset 0 1px 0 rgba(251,244,228,0.22), inset 0 -1.5px 0 rgba(0,0,0,0.45)',
        }
      : labelTone === 'p2'
        ? {
            background: 'linear-gradient(180deg, #1e40af 0%, #172554 100%)',
            borderColor: '#3b82f6',
            boxShadow:
              '0 0 0 1.5px #0d0805, inset 0 1px 0 rgba(251,244,228,0.22), inset 0 -1.5px 0 rgba(0,0,0,0.45)',
          }
        : {
            background: 'linear-gradient(180deg, #3a2a1d 0%, #201710 100%)',
            borderColor: '#8b7257',
            boxShadow:
              '0 0 0 1.5px #0d0805, inset 0 1px 0 rgba(244,209,139,0.16), inset 0 -1.5px 0 rgba(0,0,0,0.5)',
          };

  if (size === 'overhead') {
    return (
      <div
        className={`inline-flex items-center gap-1 select-none bg-[#201710] border border-[#8b7257] px-1 py-[2px] ${className}`}
        style={{
          boxShadow: '0 0 0 1.5px #0d0805, 0 2px 0 rgba(13,8,5,0.8)',
        }}
      >
        <HeartHealthIcon className="w-3 h-3 shrink-0" />
        <div className="relative h-[12px] w-[66px] bg-[#0f0a06] border border-[#0d0805] overflow-hidden">
          <div
            className="h-full transition-[width] duration-200 ease-out relative"
            style={{
              width: `${pct}%`,
              background: 'linear-gradient(180deg, #4ade80 0%, #22c55e 42%, #15803d 100%)',
            }}
          >
            {pct > 0 && (
              <div className="absolute inset-x-0 top-0 h-[2px] bg-[#bbf7d0]/60 pointer-events-none" />
            )}
          </div>
          <div
            className="absolute inset-0 flex items-center justify-center font-px text-[6.5px] text-[#fbf4e4] leading-none tracking-tight pointer-events-none tabular-nums"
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
    <div className={`inline-flex items-center gap-1.5 mland:gap-1 select-none ${className}`}>
      {label && (
        <span
          className={`font-px border-[1.5px] text-[#fbf4e4] leading-none shrink-0 flex items-center justify-center ${
            isSmall
              ? 'text-[7.5px] mland:text-[6px] px-1.5 mland:px-1 h-[22px] mland:h-[17px]'
              : 'text-[8.5px] mland:text-[6.5px] px-2 mland:px-1.5 h-[26px] mland:h-[19px]'
          }`}
          style={tagStyle}
        >
          {label}
        </span>
      )}

      {/* Unified warm espresso beveled housing with glossy red pixel heart + green HP bar */}
      <div
        className={`flex items-center gap-1.5 mland:gap-1 flex-1 min-w-0 bg-[#201710] border-[1.5px] border-[#8b7257] ${
          isSmall
            ? 'px-1.5 mland:px-1 h-[22px] mland:h-[17px]'
            : 'px-2 mland:px-1.5 h-[26px] mland:h-[19px]'
        }`}
        style={{
          boxShadow:
            '0 0 0 1.5px #0d0805, inset 0 1px 0 rgba(244,209,139,0.14), inset 0 -1.5px 0 rgba(0,0,0,0.55)',
        }}
      >
        <HeartHealthIcon
          className={
            isSmall
              ? 'w-3.5 h-3.5 mland:w-2.5 mland:h-2.5 shrink-0'
              : 'w-4 h-4 mland:w-3 mland:h-3 shrink-0'
          }
        />

        <div
          className={`relative flex-1 min-w-[64px] mland:min-w-[44px] bg-[#0f0a06] border border-[#0d0805] overflow-hidden ${
            isSmall ? 'h-[13px] mland:h-[10px]' : 'h-[16px] mland:h-[11px]'
          }`}
          role="progressbar"
          aria-valuenow={clampedHp}
          aria-valuemin={0}
          aria-valuemax={safeMax}
          aria-label={label ? `${label} health` : 'Health'}
        >
          {/* Vibrant glossy emerald green fill with top highlight strip */}
          <div
            className="h-full transition-[width] duration-200 ease-out relative"
            style={{
              width: `${pct}%`,
              background: 'linear-gradient(180deg, #4ade80 0%, #22c55e 38%, #16a34a 100%)',
            }}
          >
            {pct > 0 && (
              <div className="absolute inset-x-0 top-0 h-[2px] bg-[#bbf7d0]/65 pointer-events-none" />
            )}
          </div>

          {/* Centered warm ivory outlined HP readout */}
          <div
            className={`absolute inset-0 flex items-center justify-center font-px text-[#fbf4e4] leading-none tracking-tight pointer-events-none tabular-nums ${
              isSmall ? 'text-[8px] mland:text-[6.5px]' : 'text-[9px] mland:text-[7px]'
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
