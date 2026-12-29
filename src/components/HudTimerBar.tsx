import React from 'react';
import { DurationPixelIcon } from './PixelIcons';

export interface HudTimerBarProps {
  /** Progress percentage 0..100 for the bar fill */
  pct: number;
  /** Formatted right-side readout (e.g. "26.9s", "4.0s", "FREE", "READY") */
  label: string;
  /** Highlight bar & readout red when low / urgent */
  urgent?: boolean;
  /** Optional green accent for ready/free/paused states */
  positive?: boolean;
  /** Optional compact height for tight embeds */
  compact?: boolean;
  /** Optional extra classes for the outer dark beveled frame */
  className?: string;
  /** Optional transition duration for smooth bar glide when ticked at lower frequency */
  transitionDurationMs?: number;
  /** Optional extra content rendered inside the frame below the bar row (e.g. stun notice) */
  children?: React.ReactNode;
}

/**
 * Shared dark-beveled Pixel Hourglass Timer Bar matching the reference HUD design:
 * - Dark slate beveled housing (#161922) with crisp outer pixel outline
 * - Golden-sand pixel hourglass icon on the left
 * - Recessed dark track with cool silver-grey fill + bright white leading cap block (turns red when urgent)
 * - Crisp bold white tabular countdown readout on the right.
 */
const HudTimerBarInner: React.FC<HudTimerBarProps> = ({
  pct,
  label,
  urgent = false,
  positive = false,
  compact = false,
  className = '',
  transitionDurationMs = 100,
  children,
}) => {
  const clampedPct = Math.max(0, Math.min(100, pct));

  const fillBg = urgent
    ? 'linear-gradient(180deg, #f87171 0%, #dc2626 100%)'
    : positive
      ? 'linear-gradient(180deg, #4ade80 0%, #16a34a 100%)'
      : 'linear-gradient(180deg, #d8b578 0%, #9b7a4b 100%)';

  const capBg = urgent ? '#fecaca' : positive ? '#dcfce7' : '#fbf4e4';

  const labelColor = urgent
    ? 'text-[#fca5a5]'
    : positive
      ? 'text-[#86efac]'
      : 'text-[#f4d18b]';

  return (
    <div
      className={`relative bg-[#201710] border-2 ${
        urgent ? 'border-[#ef4444]' : 'border-[#8b7257]'
      } ${compact ? 'px-2.5 py-1.5 mland:px-2 mland:py-1' : 'px-3 py-2 mland:px-2 mland:py-1'} ${className}`}
      style={{
        boxShadow:
          '0 0 0 2px #0d0805, inset 0 2px 0 rgba(244,209,139,0.12), inset 0 -2px 0 rgba(0,0,0,0.55)',
      }}
    >
      <div className="flex items-center gap-2.5 mland:gap-1.5">
        <DurationPixelIcon
          className={`${compact ? 'w-4 h-4 mland:w-3.5 mland:h-3.5' : 'w-5 h-5 mland:w-3.5 mland:h-3.5'} shrink-0`}
        />

        {/* Recessed warm espresso track with antique-gold fill + cream leading tip */}
        <div
          className={`flex-1 ${
            compact ? 'h-3 mland:h-2.5' : 'h-3.5 sm:h-4 mland:h-2.5'
          } bg-[#0f0a06] border border-[#4f3a26] overflow-hidden`}
        >
          <div
            className="h-full flex justify-end transition-[width,background-color] ease-linear"
            style={{
              width: `${clampedPct}%`,
              background: fillBg,
              transitionDuration: `${transitionDurationMs}ms`,
            }}
          >
            {clampedPct > 2 && (
              <div
                className={`${compact ? 'w-2.5 mland:w-2' : 'w-3.5 sm:w-4 mland:w-2'} h-full shrink-0`}
                style={{ backgroundColor: capBg }}
              />
            )}
          </div>
        </div>

        {/* Crisp warm gold tabular readout */}
        <span
          className={`font-px ${
            compact ? 'text-[9.5px] mland:text-[8px]' : 'text-[10px] sm:text-[11px] mland:text-[8px]'
          } tracking-tight tabular-nums whitespace-nowrap shrink-0 ${labelColor}`}
          style={{ textShadow: '0 1.5px 0 #0d0805' }}
        >
          {label}
        </span>
      </div>

      {children}
    </div>
  );
};

export const HudTimerBar = React.memo(HudTimerBarInner);
