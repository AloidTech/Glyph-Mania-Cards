import React from 'react';
import type { ElementId, FormKey, StatusEffectDefinition } from '../engine/types';

const WIZ_MAP = [
  '......kk.....o',
  '.....kkkk....o',
  '.....kkkk....y',
  '....kkkkkk...y',
  '....aaaaaa...y',
  '.kkkkkkkkkkkky',
  '....ssssss...y',
  '....ssssks...y',
  '....wwwwww...y',
  '...rwwwwwwr..y',
  '..rrrwwwwrrr.y',
  '..rrrrwwrrrssy',
  '..rrrrrrrrrr.y',
  '.rrrrrrrrrrrry',
  '.rrrrrrrrrrrry',
  '.rrrrrrrrrrrry',
  'rrrrrrrrrrrrry',
  'rrrrrrrrrrrrry',
  'rrrrrrrrrrrrry',
  'rrrrrrrrrrrrry',
];

const WIZ_PALETTES: Array<Record<string, string>> = [
  { k: '#111', r: '#111', a: '#d62828', s: '#f2c48d', w: '#bdbdbd', y: '#7a4b1e', o: '#d62828' },
  { k: '#111', r: '#475569', a: '#1d4ed8', s: '#f2c48d', w: '#bdbdbd', y: '#7a4b1e', o: '#1d4ed8' },
];

const WIZ_HIT_PALETTE: Record<string, string> = {
  k: '#7f1d1d',
  r: '#ef4444',
  a: '#fecaca',
  s: '#fee2e2',
  w: '#fca5a5',
  y: '#991b1b',
  o: '#dc2626',
};

export const WizardSprite: React.FC<{
  playerIndex: 0 | 1;
  isHit?: boolean;
  className?: string;
}> = ({ playerIndex, isHit = false, className = '' }) => {
  const pal = isHit ? WIZ_HIT_PALETTE : WIZ_PALETTES[playerIndex];
  return (
    <svg
      viewBox="0 0 14 20"
      aria-hidden="true"
      className={className}
      style={playerIndex === 1 ? { transform: 'scaleX(-1)' } : undefined}
    >
      {WIZ_MAP.map((row, y) =>
        row.split('').map((ch, x) =>
          ch === '.' ? null : (
            <rect
              key={`${x}-${y}`}
              x={x}
              y={y}
              width="1.03"
              height="1.03"
              fill={pal[ch]}
            />
          ),
        ),
      )}
      {isHit &&
        WIZ_MAP.map((row, y) =>
          row.split('').map((ch, x) =>
            ch === '.' ? null : (
              <rect
                key={`tint-${x}-${y}`}
                x={x}
                y={y}
                width="1.03"
                height="1.03"
                fill="#dc2626"
                fillOpacity="0.46"
              />
            ),
          ),
        )}
    </svg>
  );
};

/**
 * Pixel-art Projectile Mode icon (blue & black flying rune spear + speed trail, 16×16 grid)
 */
export const ProjectileModeIcon: React.FC<{ className?: string }> = ({
  className = 'w-7 h-7',
}) => (
  <svg viewBox="0 0 16 16" aria-hidden="true" className={className}>
    <rect x="1" y="7" width="3" height="2" fill="#60a5fa" />
    <rect x="2" y="4" width="2" height="1" fill="#1d4ed8" />
    <rect x="2" y="11" width="2" height="1" fill="#1d4ed8" />
    <rect x="4" y="6" width="2" height="4" fill="#1d4ed8" />
    <rect x="5" y="5" width="5" height="6" fill="#111111" />
    <rect x="9" y="3" width="2" height="10" fill="#111111" />
    <rect x="11" y="4" width="2" height="8" fill="#111111" />
    <rect x="13" y="6" width="2" height="4" fill="#111111" />
    <rect x="15" y="7" width="1" height="2" fill="#111111" />
    <rect x="6" y="6" width="4" height="4" fill="#1d4ed8" />
    <rect x="10" y="5" width="2" height="6" fill="#3b82f6" />
    <rect x="12" y="6" width="2" height="4" fill="#93c5fd" />
    <rect x="8" y="7" width="3" height="2" fill="#ffffff" />
  </svg>
);

/**
 * Pixel-art Stationary Mode icon (black & white anchored rune obelisk + pedestal, 16×16 grid)
 */
export const StationaryModeIcon: React.FC<{ className?: string }> = ({
  className = 'w-7 h-7',
}) => (
  <svg viewBox="0 0 16 16" aria-hidden="true" className={className}>
    <rect x="2" y="4" width="2" height="2" fill="#111111" />
    <rect x="12" y="4" width="2" height="2" fill="#111111" />
    <rect x="1" y="9" width="2" height="1" fill="#555555" />
    <rect x="13" y="9" width="2" height="1" fill="#555555" />
    <rect x="7" y="1" width="2" height="1" fill="#111111" />
    <rect x="6" y="2" width="4" height="2" fill="#111111" />
    <rect x="5" y="4" width="6" height="7" fill="#111111" />
    <rect x="3" y="11" width="10" height="2" fill="#111111" />
    <rect x="2" y="13" width="12" height="2" fill="#111111" />
    <rect x="7" y="2" width="2" height="2" fill="#ffffff" />
    <rect x="6" y="4" width="4" height="7" fill="#ffffff" />
    <rect x="7" y="5" width="2" height="4" fill="#111111" />
    <rect x="4" y="12" width="8" height="1" fill="#ffffff" />
    <rect x="3" y="14" width="10" height="1" fill="#111111" />
  </svg>
);

export const ElementPixelIcon: React.FC<{ element: ElementId; className?: string }> = ({
  element,
  className = 'w-4 h-4',
}) => {
  if (element === 'FIRE') {
    return (
      <svg viewBox="0 0 10 10" aria-hidden="true" className={className}>
        <rect x="4" y="1" width="2" height="2" fill="#fcbf49" />
        <rect x="3" y="3" width="4" height="2" fill="#f77f00" />
        <rect x="2" y="5" width="6" height="3" fill="#d62828" />
        <rect x="3" y="8" width="4" height="1" fill="#d62828" />
        <rect x="4" y="5" width="2" height="3" fill="#fff" />
      </svg>
    );
  }
  if (element === 'WATER') {
    return (
      <svg viewBox="0 0 10 10" aria-hidden="true" className={className}>
        <rect x="4" y="1" width="2" height="2" fill="#93c5fd" />
        <rect x="3" y="3" width="4" height="2" fill="#3b82f6" />
        <rect x="2" y="5" width="6" height="3" fill="#1d4ed8" />
        <rect x="3" y="8" width="4" height="1" fill="#1d4ed8" />
        <rect x="3" y="5" width="1" height="2" fill="#fff" />
      </svg>
    );
  }
  if (element === 'EARTH') {
    return (
      <svg viewBox="0 0 10 10" aria-hidden="true" className={className}>
        <rect x="2" y="2" width="6" height="6" fill="#7a4b1e" />
        <rect x="1" y="4" width="8" height="4" fill="#57534e" />
        <rect x="3" y="3" width="4" height="2" fill="#a16207" />
        <rect x="2" y="8" width="6" height="1" fill="#111" />
      </svg>
    );
  }
  if (element === 'LIGHTNING') {
    return (
      <svg viewBox="0 0 10 10" aria-hidden="true" className={className}>
        <rect x="5" y="0" width="3" height="2" fill="#0284c7" />
        <rect x="4" y="2" width="3" height="2" fill="#38bdf8" />
        <rect x="2" y="4" width="6" height="2" fill="#7dd3fc" />
        <rect x="4" y="4" width="2" height="2" fill="#f0f9ff" />
        <rect x="4" y="6" width="3" height="2" fill="#38bdf8" />
        <rect x="3" y="8" width="2" height="2" fill="#0284c7" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 10 10" aria-hidden="true" className={className}>
      <rect x="1" y="2" width="6" height="1" fill="#94a3b8" />
      <rect x="6" y="3" width="2" height="1" fill="#475569" />
      <rect x="2" y="5" width="7" height="1" fill="#334155" />
      <rect x="1" y="7" width="5" height="1" fill="#64748b" />
      <rect x="5" y="8" width="2" height="1" fill="#94a3b8" />
    </svg>
  );
};

/** Pixel-art Concordance Grimoire / Index Book Icon */
export const ConcordanceBookIcon: React.FC<{ className?: string; monochrome?: boolean }> = ({
  className = 'w-5 h-5',
  monochrome = false,
}) =>
  monochrome ? (
    <svg viewBox="0 0 14 14" aria-hidden="true" className={className} shapeRendering="crispEdges">
      {/* Crisp white pixel notebook matching HUD reference */}
      <rect x="2" y="1" width="9" height="12" fill="currentColor" />
      <rect x="3" y="2" width="7" height="10" fill="#161922" />
      <rect x="4" y="3" width="5" height="1" fill="currentColor" />
      <rect x="4" y="5" width="5" height="1" fill="currentColor" />
      <rect x="4" y="7" width="5" height="1" fill="currentColor" />
      <rect x="4" y="9" width="3" height="1" fill="currentColor" />
      {/* Page tabs on right edge */}
      <rect x="11" y="3" width="1" height="2" fill="currentColor" />
      <rect x="11" y="6" width="1" height="2" fill="currentColor" />
      <rect x="11" y="9" width="1" height="2" fill="currentColor" />
    </svg>
  ) : (
    <svg viewBox="0 0 14 14" aria-hidden="true" className={className}>
      <rect x="2" y="1" width="10" height="12" fill="#111111" />
      <rect x="3" y="2" width="2" height="10" fill="#d62828" />
      <rect x="5" y="2" width="6" height="10" fill="#ffffff" />
      <rect x="6" y="4" width="4" height="1" fill="#111111" />
      <rect x="6" y="6" width="4" height="1" fill="#111111" />
      <rect x="6" y="8" width="3" height="1" fill="#555555" />
      <rect x="12" y="3" width="1" height="2" fill="#d62828" />
      <rect x="12" y="6" width="1" height="2" fill="#1d4ed8" />
      <rect x="12" y="9" width="1" height="2" fill="#15803d" />
    </svg>
  );

/** Pixel-art Impact / Damage Icon */
export const DamagePixelIcon: React.FC<{ className?: string }> = ({
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
    <rect x="5" y="1" width="2" height="3" fill="#d62828" />
    <rect x="5" y="8" width="2" height="3" fill="#d62828" />
    <rect x="1" y="5" width="3" height="2" fill="#d62828" />
    <rect x="8" y="5" width="3" height="2" fill="#d62828" />
    <rect x="2" y="2" width="2" height="2" fill="#f77f00" />
    <rect x="8" y="2" width="2" height="2" fill="#f77f00" />
    <rect x="2" y="8" width="2" height="2" fill="#f77f00" />
    <rect x="8" y="8" width="2" height="2" fill="#f77f00" />
    <rect x="4" y="4" width="4" height="4" fill="#111111" />
    <rect x="5" y="5" width="2" height="2" fill="#fcbf49" />
  </svg>
);

/** Pixel-art Golden-Sand Hourglass / Duration Icon (14×14 grid matching reference HUD) */
export const DurationPixelIcon: React.FC<{ className?: string }> = ({
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 14 14" aria-hidden="true" className={className} shapeRendering="crispEdges">
    {/* Dark outer silhouette */}
    <rect x="2" y="0" width="10" height="2" fill="#090a0f" />
    <rect x="2" y="12" width="10" height="2" fill="#090a0f" />
    <rect x="3" y="2" width="8" height="3" fill="#090a0f" />
    <rect x="4" y="5" width="6" height="1" fill="#090a0f" />
    <rect x="5" y="6" width="4" height="2" fill="#090a0f" />
    <rect x="4" y="8" width="6" height="1" fill="#090a0f" />
    <rect x="3" y="9" width="8" height="3" fill="#090a0f" />
    {/* Bronze / wooden top & bottom caps */}
    <rect x="3" y="1" width="8" height="1" fill="#a16207" />
    <rect x="4" y="1" width="4" height="1" fill="#eab308" />
    <rect x="3" y="12" width="8" height="1" fill="#92400e" />
    <rect x="4" y="12" width="4" height="1" fill="#d97706" />
    {/* Upper glass bulb + amber sand */}
    <rect x="4" y="2" width="6" height="2" fill="#94a3b8" />
    <rect x="5" y="2" width="4" height="1" fill="#e2e8f0" />
    <rect x="5" y="4" width="4" height="1" fill="#f59e0b" />
    <rect x="6" y="5" width="2" height="1" fill="#fbbf24" />
    {/* Pinch & falling sand stream */}
    <rect x="6" y="6" width="2" height="2" fill="#fbbf24" />
    <rect x="6" y="8" width="2" height="1" fill="#f59e0b" />
    {/* Lower glass bulb + piled glowing golden sand */}
    <rect x="4" y="9" width="6" height="3" fill="#64748b" />
    <rect x="5" y="9" width="4" height="1" fill="#fbbf24" />
    <rect x="4" y="10" width="6" height="2" fill="#ea580c" />
    <rect x="5" y="10" width="4" height="1" fill="#f59e0b" />
    <rect x="6" y="11" width="2" height="1" fill="#fde047" />
  </svg>
);

/** Pixel-art Pierce / Penetration Icon */
export const PiercePixelIcon: React.FC<{ className?: string }> = ({
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
    <rect x="1" y="5" width="8" height="2" fill="#1d4ed8" />
    <rect x="7" y="3" width="2" height="6" fill="#111111" />
    <rect x="9" y="4" width="2" height="4" fill="#111111" />
    <rect x="11" y="5" width="1" height="2" fill="#111111" />
    <rect x="5" y="2" width="1" height="8" fill="#9a9a9a" />
  </svg>
);

/** Pixel-art Stability / Anchor Shield Icon */
export const ShieldAnchorPixelIcon: React.FC<{ className?: string }> = ({
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
    <rect x="2" y="1" width="8" height="2" fill="#111111" />
    <rect x="2" y="3" width="8" height="5" fill="#1d4ed8" />
    <rect x="3" y="8" width="6" height="2" fill="#1d4ed8" />
    <rect x="5" y="10" width="2" height="1" fill="#111111" />
    <rect x="5" y="3" width="2" height="5" fill="#ffffff" />
    <rect x="3" y="5" width="6" height="1" fill="#ffffff" />
  </svg>
);

/** Pixel-art Speed / Velocity Icon */
export const SpeedPixelIcon: React.FC<{ className?: string }> = ({
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
    <rect x="1" y="3" width="4" height="1" fill="#15803d" />
    <rect x="2" y="6" width="5" height="1" fill="#15803d" />
    <rect x="1" y="9" width="4" height="1" fill="#15803d" />
    <rect x="6" y="2" width="2" height="2" fill="#111111" />
    <rect x="8" y="4" width="2" height="4" fill="#111111" />
    <rect x="10" y="5" width="1" height="2" fill="#111111" />
    <rect x="6" y="8" width="2" height="2" fill="#111111" />
  </svg>
);

/** Pixel-art Status Effect Icon (Burning, Slowed, Stunned, Gale Mark) */
export const StatusEffectPixelIcon: React.FC<{
  effectType: StatusEffectDefinition['effectType'];
  className?: string;
}> = ({ effectType, className = 'w-4 h-4' }) => {
  if (effectType === 'BURNING') {
    return (
      <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
        <rect x="5" y="1" width="2" height="2" fill="#fcbf49" />
        <rect x="4" y="3" width="4" height="2" fill="#f77f00" />
        <rect x="2" y="5" width="8" height="4" fill="#d62828" />
        <rect x="3" y="9" width="6" height="2" fill="#991b1b" />
        <rect x="5" y="6" width="2" height="3" fill="#fef08a" />
      </svg>
    );
  }
  if (effectType === 'SLOWED') {
    return (
      <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
        <rect x="5" y="1" width="2" height="2" fill="#93c5fd" />
        <rect x="4" y="3" width="4" height="2" fill="#3b82f6" />
        <rect x="3" y="5" width="6" height="4" fill="#1d4ed8" />
        <rect x="4" y="9" width="4" height="2" fill="#1e3a8a" />
        <rect x="4" y="6" width="1" height="2" fill="#ffffff" />
      </svg>
    );
  }
  if (effectType === 'STUNNED') {
    return (
      <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
        <rect x="6" y="1" width="3" height="2" fill="#b45309" />
        <rect x="4" y="3" width="4" height="2" fill="#f59e0b" />
        <rect x="3" y="5" width="6" height="2" fill="#111111" />
        <rect x="5" y="7" width="3" height="2" fill="#f59e0b" />
        <rect x="3" y="9" width="3" height="2" fill="#b45309" />
      </svg>
    );
  }
  if (effectType === 'BLEEDING') {
    return (
      <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
        <rect x="5" y="1" width="2" height="2" fill="#ef4444" />
        <rect x="4" y="3" width="4" height="2" fill="#dc2626" />
        <rect x="3" y="5" width="6" height="4" fill="#b91c1c" />
        <rect x="4" y="9" width="4" height="2" fill="#7f1d1d" />
        <rect x="4" y="5" width="1" height="2" fill="#fecaca" />
      </svg>
    );
  }
  if (effectType === 'WAVE_SURGE') {
    return (
      <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
        <rect x="1" y="3" width="4" height="2" fill="#38bdf8" />
        <rect x="4" y="2" width="4" height="2" fill="#0284c7" />
        <rect x="7" y="3" width="4" height="2" fill="#1d4ed8" />
        <rect x="1" y="7" width="4" height="2" fill="#0284c7" />
        <rect x="4" y="6" width="4" height="2" fill="#1d4ed8" />
        <rect x="7" y="7" width="4" height="2" fill="#1e3a8a" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
      <rect x="1" y="2" width="7" height="2" fill="#475569" />
      <rect x="8" y="1" width="2" height="2" fill="#94a3b8" />
      <rect x="2" y="5" width="8" height="2" fill="#1e293b" />
      <rect x="1" y="8" width="6" height="2" fill="#64748b" />
      <rect x="7" y="9" width="2" height="2" fill="#94a3b8" />
    </svg>
  );
};

/** Pixel-art Form Silhouette Icon */
export const FormPixelIcon: React.FC<{ formKey: FormKey | 'base'; className?: string }> = ({
  formKey,
  className = 'w-4 h-4',
}) => {
  if (formKey === 'base') {
    return (
      <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
        <rect x="1" y="5" width="2" height="2" fill="#64748b" />
        <rect x="3" y="4" width="2" height="4" fill="#111111" />
        <rect x="5" y="2" width="2" height="8" fill="#111111" />
        <rect x="7" y="4" width="2" height="4" fill="#1d4ed8" />
        <rect x="9" y="5" width="2" height="2" fill="#d62828" />
        <rect x="5" y="5" width="2" height="2" fill="#ffffff" />
      </svg>
    );
  }
  if (formKey === 'dash') {
    return (
      <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
        <rect x="1" y="3" width="2" height="2" fill="#111111" />
        <rect x="3" y="5" width="2" height="2" fill="#111111" />
        <rect x="1" y="7" width="2" height="2" fill="#111111" />
        <rect x="5" y="3" width="2" height="2" fill="#1d4ed8" />
        <rect x="7" y="5" width="2" height="2" fill="#1d4ed8" />
        <rect x="5" y="7" width="2" height="2" fill="#1d4ed8" />
        <rect x="9" y="5" width="2" height="2" fill="#d62828" />
      </svg>
    );
  }
  if (formKey === 'whirl') {
    return (
      <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
        <rect x="3" y="1" width="6" height="2" fill="#111111" />
        <rect x="9" y="3" width="2" height="6" fill="#111111" />
        <rect x="3" y="9" width="6" height="2" fill="#111111" />
        <rect x="1" y="3" width="2" height="4" fill="#1d4ed8" />
        <rect x="5" y="5" width="2" height="2" fill="#d62828" />
      </svg>
    );
  }
  if (formKey === 'condense') {
    return (
      <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
        <rect x="5" y="1" width="2" height="2" fill="#111111" />
        <rect x="5" y="9" width="2" height="2" fill="#111111" />
        <rect x="1" y="5" width="2" height="2" fill="#111111" />
        <rect x="9" y="5" width="2" height="2" fill="#111111" />
        <rect x="4" y="4" width="4" height="4" fill="#1d4ed8" />
        <rect x="5" y="5" width="2" height="2" fill="#ffffff" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
      <rect x="1" y="2" width="2" height="8" fill="#111111" />
      <rect x="3" y="4" width="2" height="4" fill="#111111" />
      <rect x="9" y="2" width="2" height="8" fill="#111111" />
      <rect x="7" y="4" width="2" height="4" fill="#111111" />
      <rect x="5" y="4" width="2" height="4" fill="#d62828" />
    </svg>
  );
};

/** Pixel-art Undo Curved Left Arrow Icon */
export const UndoPixelIcon: React.FC<{ className?: string }> = ({
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
    <rect x="3" y="2" width="2" height="2" fill="currentColor" />
    <rect x="1" y="4" width="8" height="2" fill="currentColor" />
    <rect x="3" y="6" width="2" height="2" fill="currentColor" />
    <rect x="9" y="5" width="2" height="4" fill="currentColor" />
    <rect x="6" y="8" width="4" height="2" fill="currentColor" />
  </svg>
);

/** Pixel-art Redo Curved Right Arrow Icon */
export const RedoPixelIcon: React.FC<{ className?: string }> = ({
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
    <rect x="7" y="2" width="2" height="2" fill="currentColor" />
    <rect x="3" y="4" width="8" height="2" fill="currentColor" />
    <rect x="7" y="6" width="2" height="2" fill="currentColor" />
    <rect x="1" y="5" width="2" height="4" fill="currentColor" />
    <rect x="2" y="8" width="4" height="2" fill="currentColor" />
  </svg>
);

/** Pixel-art Block Eraser Icon */
export const EraserPixelIcon: React.FC<{ active?: boolean; className?: string }> = ({
  active = false,
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
    {/* Outer angled silhouette */}
    <rect x="5" y="1" width="5" height="2" fill={active ? '#ffffff' : '#111111'} />
    <rect x="4" y="2" width="7" height="2" fill={active ? '#ffffff' : '#111111'} />
    <rect x="3" y="4" width="7" height="2" fill={active ? '#ffffff' : '#111111'} />
    <rect x="2" y="6" width="6" height="3" fill={active ? '#ffffff' : '#111111'} />
    <rect x="1" y="9" width="10" height="2" fill={active ? '#ffffff' : '#111111'} />
    {/* Pink rubber tip (upper-right) */}
    <rect x="6" y="2" width="3" height="2" fill={active ? '#fecaca' : '#f87171'} />
    <rect x="5" y="4" width="3" height="1" fill={active ? '#fecaca' : '#f87171'} />
    {/* White sleeve body (lower-left) */}
    <rect x="4" y="5" width="3" height="2" fill={active ? '#d62828' : '#ffffff'} />
    <rect x="3" y="7" width="3" height="1" fill={active ? '#d62828' : '#ffffff'} />
  </svg>
);

/** Pixel-art Enter / Exit Fullscreen Icon */
export const FullscreenPixelIcon: React.FC<{ isFullscreen: boolean; className?: string }> = ({
  isFullscreen,
  className = 'w-4 h-4',
}) =>
  isFullscreen ? (
    <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
      {/* Inward corners (exit fullscreen) */}
      <rect x="3" y="1" width="2" height="4" fill="currentColor" />
      <rect x="1" y="3" width="4" height="2" fill="currentColor" />
      <rect x="7" y="1" width="2" height="4" fill="currentColor" />
      <rect x="7" y="3" width="4" height="2" fill="currentColor" />
      <rect x="3" y="7" width="2" height="4" fill="currentColor" />
      <rect x="1" y="7" width="4" height="2" fill="currentColor" />
      <rect x="7" y="7" width="2" height="4" fill="currentColor" />
      <rect x="7" y="7" width="4" height="2" fill="currentColor" />
    </svg>
  ) : (
    <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
      {/* Outward corners (enter fullscreen) */}
      <rect x="1" y="1" width="4" height="2" fill="currentColor" />
      <rect x="1" y="1" width="2" height="4" fill="currentColor" />
      <rect x="7" y="1" width="4" height="2" fill="currentColor" />
      <rect x="9" y="1" width="2" height="4" fill="currentColor" />
      <rect x="1" y="9" width="4" height="2" fill="currentColor" />
      <rect x="1" y="7" width="2" height="4" fill="currentColor" />
      <rect x="7" y="9" width="4" height="2" fill="currentColor" />
      <rect x="9" y="7" width="2" height="4" fill="currentColor" />
    </svg>
  );

/** Pixel-art House / Home Icon (12x12 grid) */
export const HomePixelIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 12 12" aria-hidden="true" className={className}>
    <rect x="5" y="1" width="2" height="1" fill="currentColor" />
    <rect x="4" y="2" width="4" height="1" fill="currentColor" />
    <rect x="3" y="3" width="6" height="1" fill="currentColor" />
    <rect x="2" y="4" width="8" height="1" fill="currentColor" />
    <rect x="1" y="5" width="10" height="1" fill="currentColor" />
    <rect x="2" y="6" width="8" height="5" fill="currentColor" />
    <rect x="5" y="8" width="2" height="3" fill="#ffffff" />
  </svg>
);

const MENTOR_PORTRAIT_NEUTRAL = [
  '......kk......g.',
  '.....kbbk....gog',
  '....kbbbbk....y.',
  '....kbgbbk....y.',
  '...kggggggk...y.',
  '.kkkkkkkkkkkk.y.',
  '...kssssssk...y.',
  '...ksessesk...y.',
  '...kssssssk...y.',
  '..kwwwwwwwwk..y.',
  '..kwwwwwwwwk..y.',
  '.kbbwwwwwwbbk.y.',
  '.kbbbwwwwbbbsky.',
  '.kbbbbwwbbbbk.y.',
  'kbbbbbggbbbbk.y.',
  'kbbbbbbbbbbbk.y.',
];

const MENTOR_PORTRAIT_HAPPY = [
  '....*.kk....*.g.',
  '.....kbbk....gog',
  '....kbbbbk....y.',
  '....kbgbbk..*.y.',
  '...kggggggk...y.',
  '.kkkkkkkkkkkk.y.',
  '...kssssssk...y.',
  '...kskssksk...y.',
  '...kssssssk...y.',
  '..kwwwwwwwwk..y.',
  '..kwwwwwwwwk..y.',
  '.kbbwwwwwwbbk.y.',
  '.kbbbwwwwbbbsky.',
  '.kbbbbwwbbbbk.y.',
  'kbbbbbggbbbbk.y.',
  'kbbbbbbbbbbbk.y.',
];

const MENTOR_PORTRAIT_POINTING = [
  '......kk.....gg.',
  '.....kbbk...goOg',
  '....kbbbbk...gg.',
  '....kbgbbk....y.',
  '...kggggggk...y.',
  '.kkkkkkkkkkkk.y.',
  '...kssssssk...y.',
  '...ksessesk...y.',
  '...kssssssk...y.',
  '..kwwwwwwwwk..y.',
  '..kwwwwwwwwk.sy.',
  '.kbbwwwwwwbbksy.',
  '.kbbbwwwwbbbk.y.',
  '.kbbbbwwbbbbk.y.',
  'kbbbbbggbbbbk.y.',
  'kbbbbbbbbbbbk.y.',
];

const MENTOR_PALETTE: Record<string, string> = {
  k: '#111111',
  b: '#1e3a8a',
  g: '#f59e0b',
  o: '#fde047',
  O: '#ffffff',
  y: '#78350f',
  s: '#f4c892',
  e: '#111111',
  w: '#e5e7eb',
  '*': '#fde047',
};

/** Pixel-art Archmage Mentor Portrait (16×16 grid) for the RPG tutorial dialogue box */
export const MentorWizardPortrait: React.FC<{
  mood?: 'neutral' | 'pointing' | 'happy';
  className?: string;
}> = ({ mood = 'neutral', className = 'w-14 h-14' }) => {
  const map =
    mood === 'happy'
      ? MENTOR_PORTRAIT_HAPPY
      : mood === 'pointing'
        ? MENTOR_PORTRAIT_POINTING
        : MENTOR_PORTRAIT_NEUTRAL;

  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={className} shapeRendering="crispEdges">
      {map.map((row, y) =>
        row.split('').map((ch, x) =>
          ch === '.' ? null : (
            <rect
              key={`${x}-${y}`}
              x={x}
              y={y}
              width="1.03"
              height="1.03"
              fill={MENTOR_PALETTE[ch] ?? '#111111'}
            />
          ),
        ),
      )}
    </svg>
  );
};

/** Pixel-art Crimson Health Heart Icon (12×12 grid) with dark outline and glossy highlight */
export const HeartHealthIcon: React.FC<{ className?: string }> = ({
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 12 12" aria-hidden="true" className={className} shapeRendering="crispEdges">
    {/* Black pixel border */}
    <rect x="2" y="1" width="3" height="1" fill="#090a0f" />
    <rect x="7" y="1" width="3" height="1" fill="#090a0f" />
    <rect x="1" y="2" width="1" height="4" fill="#090a0f" />
    <rect x="5" y="2" width="2" height="1" fill="#090a0f" />
    <rect x="10" y="2" width="1" height="4" fill="#090a0f" />
    <rect x="2" y="6" width="1" height="2" fill="#090a0f" />
    <rect x="9" y="6" width="1" height="2" fill="#090a0f" />
    <rect x="3" y="8" width="1" height="1" fill="#090a0f" />
    <rect x="8" y="8" width="1" height="1" fill="#090a0f" />
    <rect x="4" y="9" width="1" height="1" fill="#090a0f" />
    <rect x="7" y="9" width="1" height="1" fill="#090a0f" />
    <rect x="5" y="10" width="2" height="1" fill="#090a0f" />
    {/* Glossy crimson red heart body matching HUD reference */}
    <rect x="2" y="2" width="3" height="4" fill="#ef4444" />
    <rect x="7" y="2" width="3" height="4" fill="#ef4444" />
    <rect x="5" y="3" width="2" height="3" fill="#ef4444" />
    <rect x="3" y="6" width="6" height="2" fill="#dc2626" />
    <rect x="4" y="8" width="4" height="1" fill="#b91c1c" />
    <rect x="5" y="9" width="2" height="1" fill="#991b1b" />
    {/* Crisp bright specular shine */}
    <rect x="3" y="3" width="1" height="1" fill="#fecaca" />
    <rect x="2" y="3" width="1" height="1" fill="#f87171" />
  </svg>
);

/** Pixel-art Pause Icon (two crisp vertical bars) */
export const PausePixelIcon: React.FC<{ className?: string }> = ({
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 12 12" aria-hidden="true" className={className} shapeRendering="crispEdges">
    <rect x="2" y="2" width="3" height="8" fill="currentColor" />
    <rect x="7" y="2" width="3" height="8" fill="currentColor" />
  </svg>
);

const HOME_CARD_DIAMOND_GRID: string[] = [
  '................',
  '.......##.......',
  '......####......',
  '.....##..##.....',
  '....##.##.##....',
  '...##.####.##...',
  '..##.######.##..',
  '.##.###..###.##.',
  '.##.###..###.##.',
  '..##.######.##..',
  '...##.####.##...',
  '....##.##.##....',
  '.....##..##.....',
  '......####......',
  '.......##.......',
  '................',
];

/** Crisp 16x16 shared pixel-art diamond emblem for all homepage tarot cards (inherits currentColor) */
export const HomeCardPixelEmblem: React.FC<{
  id?: 'local' | 'online' | 'tutorial';
  className?: string;
}> = ({ className = 'w-10 h-10' }) => (
  <svg
    viewBox="0 0 16 16"
    aria-hidden="true"
    className={className}
    shapeRendering="crispEdges"
    fill="currentColor"
  >
    {HOME_CARD_DIAMOND_GRID.map((row, y) =>
      row.split('').map((ch, x) =>
        ch === '#' ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" /> : null,
      ),
    )}
  </svg>
);

