import React from 'react';

export interface TurnCalloutData {
  id: string;
  kicker: string;
  headline: string;
  subLine?: string;
  accentColor: string;
}

interface TurnCalloutOverlayProps {
  callout: TurnCalloutData | null;
}

const HEAVY_OUTLINE =
  '-3px -3px 0 #0d0805, 3px -3px 0 #0d0805, -3px 3px 0 #0d0805, 3px 3px 0 #0d0805, 0 -3px 0 #0d0805, 0 3px 0 #0d0805, -3px 0 0 #0d0805, 3px 0 0 #0d0805, 0 6px 0 #0d0805';

const SUB_OUTLINE =
  '-2px -2px 0 #0d0805, 2px -2px 0 #0d0805, -2px 2px 0 #0d0805, 2px 2px 0 #0d0805, 0 3px 0 #0d0805';

/**
 * Full-screen kinetic Clash-style callout popup reused for timeout forfeits
 * (e.g., "P1 TURN FORFEITED!" followed by "P2 DRAW!").
 */
export const TurnCalloutOverlay: React.FC<TurnCalloutOverlayProps> = ({ callout }) => {
  if (!callout) return null;

  return (
    <div
      key={callout.id}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center pointer-events-none px-4"
      role="status"
      aria-live="assertive"
    >
      {/* Subtle dramatic backdrop vignette so the kinetic callout pops cleanly over the table */}
      <div className="absolute inset-0 bg-[#14100c]/55 backdrop-blur-[1.5px]" />

      <div className="relative z-10 flex flex-col items-center justify-center text-center max-w-[92vw]">
        {callout.kicker && (
          <div
            className="animate-clash-word-1 font-px uppercase tracking-[0.22em] text-[#fbf4e4]"
            style={{
              fontSize: 'clamp(13px, 2.2vw, 20px)',
              textShadow: SUB_OUTLINE,
              marginBottom: '6px',
            }}
          >
            {callout.kicker}
          </div>
        )}

        <div
          className="animate-clash-word-2 font-px uppercase tracking-wider leading-[1.12]"
          style={{
            fontSize: 'clamp(28px, 6.2vw, 60px)',
            color: callout.accentColor,
            textShadow: HEAVY_OUTLINE,
          }}
        >
          {callout.headline}
        </div>

        {callout.subLine && (
          <div
            className="animate-clash-sub-in mt-3.5 px-4 py-1.5 bg-[#201710]/95 border-2 border-[#f4d18b] font-px uppercase tracking-[0.14em] text-[#fbf4e4] pixel-shadow"
            style={{
              fontSize: 'clamp(9px, 1.4vw, 12px)',
            }}
          >
            {callout.subLine}
          </div>
        )}
      </div>
    </div>
  );
};
