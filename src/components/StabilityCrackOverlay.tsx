import React from 'react';
import { getStabilityCrackMeta } from '../engine/sigilRegistry';

interface StabilityCrackOverlayProps {
  stabilityPercent: number;
  variant: 'card' | 'banner';
  inverted?: boolean;
  className?: string;
}

/**
 * Progressive pixel-ink fracture overlay representing a spell's structural stability:
 * - >= 90%: Pristine (0 cracks)
 * - 70–89%: Hairline (1 crisp corner fissure)
 * - 45–69%: Fractured (3 branching fissures)
 * - < 45%: Fragile (5 deep cross-fractures + crimson stress veins)
 */
export const StabilityCrackOverlay: React.FC<StabilityCrackOverlayProps> = ({
  stabilityPercent,
  variant,
  inverted = false,
  className = '',
}) => {
  const meta = getStabilityCrackMeta(stabilityPercent);
  if (meta.tier === 'pristine') return null;

  const isBanner = variant === 'banner';
  const useLightInk = isBanner || inverted;
  const mainInk = useLightInk ? 'rgba(255, 255, 255, 0.88)' : 'rgba(17, 17, 17, 0.84)';
  const shadowInk = useLightInk ? 'rgba(17, 17, 17, 0.92)' : 'rgba(255, 255, 255, 0.65)';
  const stressColor =
    meta.tier === 'fragile'
      ? useLightInk
        ? '#f87171'
        : '#d62828'
      : useLightInk
        ? '#fbbf24'
        : '#b45309';

  const cardCracks = [
    // Tier 1+: Hairline top-right rim fissure
    {
      minTier: 1,
      pts: '100,14 91,18 87,25 79,28 74,35',
      branch: '87,25 84,32',
    },
    // Tier 2+: Bottom-left rim fissure
    {
      minTier: 2,
      pts: '0,82 9,78 15,83 22,76 29,78',
      branch: '15,83 18,91',
    },
    // Tier 2+: Top-left diagonal hairline
    {
      minTier: 2,
      pts: '18,0 21,9 17,15 24,22 21,29',
      branch: '17,15 11,18',
    },
    // Tier 3: Fragile deep right-side fracture cutting toward center
    {
      minTier: 3,
      pts: '100,66 89,63 82,68 72,62 65,67 57,63',
      branch: '72,62 69,73',
    },
    // Tier 3: Fragile bottom-right fracture cutting upward
    {
      minTier: 3,
      pts: '76,100 73,90 79,84 71,77 75,71',
      branch: '79,84 86,87',
    },
  ];

  const bannerCracks = [
    // Tier 1+: Top-right hairline fissure
    {
      minTier: 1,
      pts: '200,12 186,18 180,26 171,29',
      branch: '180,26 176,36',
    },
    // Tier 2+: Bottom-left rim fissure
    {
      minTier: 2,
      pts: '0,76 14,70 22,74 33,66 41,69',
      branch: '22,74 26,84',
    },
    // Tier 2+: Top-left rim fissure
    {
      minTier: 2,
      pts: '28,0 32,12 27,20 35,27',
      branch: '27,20 19,23',
    },
    // Tier 3: Deep right fissure
    {
      minTier: 3,
      pts: '200,64 182,60 172,67 158,61 148,66',
      branch: '172,67 167,78',
    },
    // Tier 3: Deep center-bottom fracture
    {
      minTier: 3,
      pts: '122,100 118,86 125,78 117,68',
      branch: '125,78 134,82',
    },
  ];

  const tierRank = meta.tier === 'hairline' ? 1 : meta.tier === 'fractured' ? 2 : 3;
  const activeCracks = (isBanner ? bannerCracks : cardCracks).filter((c) => c.minTier <= tierRank);

  return (
    <svg
      aria-hidden="true"
      viewBox={isBanner ? '0 0 200 100' : '0 0 100 100'}
      preserveAspectRatio="none"
      className={`pointer-events-none absolute inset-0 h-full w-full z-20 ${className}`}
    >
      {activeCracks.map((crack, idx) => (
        <g
          key={idx}
          className={meta.tier === 'fragile' && idx >= 3 ? 'animate-sigil-pulse' : undefined}
        >
          {/* Contrast halo */}
          <polyline
            points={crack.pts}
            fill="none"
            stroke={shadowInk}
            strokeWidth={meta.tier === 'fragile' ? '2.6' : '2.0'}
            vectorEffect="non-scaling-stroke"
          />
          <polyline
            points={crack.branch}
            fill="none"
            stroke={shadowInk}
            strokeWidth="1.6"
            vectorEffect="non-scaling-stroke"
          />
          {/* Primary stepped fracture ink */}
          <polyline
            points={crack.pts}
            fill="none"
            stroke={mainInk}
            strokeWidth={meta.tier === 'fragile' ? '1.7' : '1.3'}
            vectorEffect="non-scaling-stroke"
          />
          <polyline
            points={crack.branch}
            fill="none"
            stroke={mainInk}
            strokeWidth="1.1"
            vectorEffect="non-scaling-stroke"
          />
          {/* Stress glow seam on Fractured / Fragile tiers */}
          {meta.tier !== 'hairline' && (
            <polyline
              points={crack.pts}
              fill="none"
              stroke={stressColor}
              strokeWidth={meta.tier === 'fragile' ? '1.0' : '0.7'}
              strokeDasharray={meta.tier === 'fragile' ? '4 2' : '2 4'}
              opacity={meta.tier === 'fragile' ? 0.92 : 0.65}
              vectorEffect="non-scaling-stroke"
            />
          )}
        </g>
      ))}
    </svg>
  );
};
