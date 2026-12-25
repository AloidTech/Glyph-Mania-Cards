import React from 'react';
import { getStabilityCrackMeta } from '../engine/sigilRegistry';

interface StabilityCrackOverlayProps {
  stabilityPercent: number;
  variant: 'card' | 'banner';
  inverted?: boolean;
  className?: string;
}

interface SlimCrackCluster2D {
  minTier: 1 | 2 | 3;
  /** Slim, razor-tapered primary 2D fracture polygon slicing inward from the rim. */
  mainPoly: string;
  /** Thin 2D highlight bevel hugging one side of the primary fissure. */
  bevelPoly: string;
  /** Multiple slim forked 2D tributary branch polygons splitting off the main fissure. */
  branches: string[];
  /** Delicate tiny 2D micro-splinter chips near fork junctions. */
  chips: string[];
  /** Slim stress-accent hairline shard tucked along the main crack on Fractured / Fragile tiers. */
  stressPoly: string;
}

/**
 * Progressive slim, branch-like 2D graphic fracture overlay representing a spell's stability:
 * - >= 90%: Pristine (0 cracks)
 * - 70–89%: Hairline (1 slender branching corner fissure)
 * - 45–69%: Fractured (3 slim multi-branched fissures + warm amber inner stress accents)
 * - < 45%: Fragile (5 deep spidering branch fissures + crimson stress veins)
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

  const mainFill = useLightInk ? '#f8fafc' : '#141418';
  const outlineStroke = useLightInk ? 'rgba(9, 9, 11, 0.85)' : 'rgba(255, 255, 255, 0.85)';
  const bevelFill = useLightInk ? 'rgba(148, 163, 184, 0.48)' : 'rgba(255, 255, 255, 0.65)';
  const stressFill =
    meta.tier === 'fragile'
      ? useLightInk
        ? '#fb7185'
        : '#dc2626'
      : useLightInk
        ? '#fbbf24'
        : '#d97706';

  const cardClusters: SlimCrackCluster2D[] = [
    // Tier 1+: Top-right slim forked branch fissure
    {
      minTier: 1,
      mainPoly:
        '100,12.2 92.5,14.8 87.2,20.6 79.4,23.1 73.2,28.8 68.5,31.2 73.8,29.6 80.2,24.4 88.1,21.8 93.4,16.1 100,14.4',
      bevelPoly:
        '100,14.4 93.4,16.1 88.1,21.8 80.2,24.4 81.4,25.2 89.0,22.6 94.3,17.0 100,15.4',
      branches: [
        // Downward fork from mid-joint
        '87.6,21.2 84.8,27.5 86.2,32.8 84.4,37.4 87.2,32.5 86.0,27.6 88.8,21.6',
        // Upper twig off first bend
        '92.8,15.3 88.4,11.2 85.2,9.8 88.0,12.2 91.9,16.0',
        // Fine sub-branch near tip
        '79.6,23.6 76.2,19.4 73.4,18.2 75.8,20.3 78.9,24.2',
      ],
      chips: ['95.2,9.8 97.4,11.1 95.8,12.1', '82.1,26.8 83.8,26.0 83.2,28.0'],
      stressPoly: '99.5,12.9 93.0,15.3 87.6,21.1 80.0,23.7 87.9,21.5 93.3,15.8 99.5,13.7',
    },
    // Tier 2+: Bottom-left slender branching fissure
    {
      minTier: 2,
      mainPoly:
        '0,80.8 8.4,78.0 15.2,81.6 22.8,76.4 29.6,78.2 35.4,74.8 29.2,79.2 22.4,77.7 15.0,83.1 8.2,79.6 0,83.0',
      bevelPoly:
        '0,83.0 8.2,79.6 15.0,83.1 22.4,77.7 21.8,78.9 14.6,84.2 7.8,80.7 0,84.1',
      branches: [
        // Downward branch toward bottom rim
        '15.1,82.4 17.8,88.6 16.4,94.2 19.0,88.4 16.2,82.1',
        // Upward jagged twig
        '8.4,78.7 11.4,72.4 14.8,69.5 12.2,73.1 9.5,79.0',
        // Fine horizontal splinter fork
        '22.6,77.0 26.8,82.6 30.4,84.4 26.2,83.4 21.8,77.5',
      ],
      chips: ['5.2,74.4 7.4,75.2 6.0,76.6', '27.4,73.8 29.3,73.0 28.7,75.0'],
      stressPoly: '0.5,81.6 8.3,78.7 15.1,82.3 22.6,77.0 15.0,82.7 8.2,79.2 0.5,82.3',
    },
    // Tier 2+: Top-left slender root-like crack slicing down
    {
      minTier: 2,
      mainPoly:
        '16.4,0 18.8,8.6 15.4,15.6 20.4,22.8 17.6,29.6 20.6,34.4 18.8,29.4 21.7,22.4 16.8,15.3 20.4,8.3 18.4,0',
      bevelPoly:
        '18.4,0 20.4,8.3 16.8,15.3 21.7,22.4 22.6,21.6 17.8,15.0 21.4,8.0 19.3,0',
      branches: [
        // Left-reaching fork
        '16.0,15.4 10.2,17.8 6.4,16.8 10.4,18.9 16.4,16.3',
        // Right diagonal shoot
        '19.6,8.4 25.4,11.6 29.2,10.8 25.0,12.6 19.2,9.3',
        // Lower hairline twig
        '20.8,22.6 26.2,25.2 29.0,28.4 25.6,26.0 20.4,23.5',
      ],
      chips: ['12.6,6.8 14.5,6.2 13.9,8.1'],
      stressPoly: '17.2,0.5 19.5,8.4 16.0,15.4 20.9,22.6 16.4,15.4 19.9,8.4 17.8,0.5',
    },
    // Tier 3: Fragile deep right-edge spidering lightning branch
    {
      minTier: 3,
      mainPoly:
        '100,61.6 90.2,59.4 82.6,64.8 73.4,59.8 64.6,65.2 56.2,62.4 49.4,65.6 56.4,63.5 64.8,66.6 73.6,61.3 82.8,66.4 90.6,61.2 100,63.9',
      bevelPoly:
        '100,63.9 90.6,61.2 82.8,66.4 73.6,61.3 74.4,62.6 83.2,67.5 91.0,62.3 100,64.9',
      branches: [
        // Long downward lightning fork
        '73.5,60.6 70.4,69.6 66.2,74.8 68.4,78.8 67.2,74.6 71.6,69.8 74.6,61.2',
        // Upper branch splitting back toward top-right
        '82.6,65.4 78.4,56.2 81.2,51.2 79.4,56.2 83.6,64.8',
        // Fine forward sub-branch near tip
        '64.6,65.8 60.4,71.8 55.8,73.8 61.2,72.4 65.5,66.2',
        // Short rim splinter
        '90.4,60.3 86.2,54.6 83.4,53.2 85.8,55.5 89.6,60.8',
      ],
      chips: ['87.8,51.8 90.1,52.6 88.6,54.2', '67.2,56.2 69.2,55.4 68.6,57.4'],
      stressPoly:
        '99.5,62.5 90.4,60.2 82.7,65.5 73.5,60.5 64.7,65.8 73.6,61.0 82.8,66.0 90.5,60.8 99.5,63.2',
    },
    // Tier 3: Fragile bottom-right ascending branched fissure
    {
      minTier: 3,
      mainPoly:
        '73.6,100 71.2,90.4 76.4,83.4 70.8,75.2 74.4,68.2 72.2,63.2 75.4,68.4 72.1,75.4 77.9,83.4 73.0,90.6 75.8,100',
      bevelPoly:
        '75.8,100 73.0,90.6 77.9,83.4 78.9,84.1 74.1,90.9 76.8,100',
      branches: [
        // Right fork
        '77.0,83.4 84.4,85.6 89.2,83.8 84.2,86.7 76.6,84.3',
        // Left fork
        '71.6,75.4 64.4,78.4 60.6,77.6 64.6,79.5 72.0,76.3',
        // Lower rim twig
        '72.0,90.5 65.8,93.2 62.6,96.0 66.2,94.0 72.6,91.2',
      ],
      chips: ['82.2,77.6 84.4,78.2 83.0,79.8'],
      stressPoly: '74.5,99.5 72.0,90.5 77.0,83.4 71.5,75.3 77.4,83.4 72.6,90.5 75.1,99.5',
    },
  ];

  const bannerClusters: SlimCrackCluster2D[] = [
    // Tier 1+: Top-right slim forked branch
    {
      minTier: 1,
      mainPoly:
        '200,10.5 186.5,14.5 180.2,21.4 170.4,24.8 164.0,30.2 171.0,26.0 181.2,22.8 187.6,16.0 200,13.0',
      bevelPoly:
        '200,13.0 187.6,16.0 181.2,22.8 182.6,23.7 189.0,17.0 200,14.1',
      branches: [
        '180.6,22.0 177.2,30.6 179.0,36.8 178.4,30.5 181.8,22.4',
        '187.0,15.2 181.6,10.2 177.8,8.6 181.2,11.2 186.0,15.8',
      ],
      chips: ['190.5,7.2 193.4,8.6 191.4,10.0'],
      stressPoly: '199.4,11.4 187.0,15.1 180.7,22.0 187.4,15.6 199.4,12.2',
    },
    // Tier 2+: Bottom-left slim forked branch
    {
      minTier: 2,
      mainPoly:
        '0,75.2 13.8,71.2 22.6,75.6 33.4,69.0 42.6,71.4 33.0,70.6 22.4,77.2 13.4,73.0 0,77.8',
      bevelPoly:
        '0,77.8 13.4,73.0 22.4,77.2 21.6,78.5 12.8,74.2 0,79.0',
      branches: [
        '22.5,76.4 26.2,84.8 24.8,91.4 27.6,84.6 23.8,76.0',
        '13.6,72.0 18.0,64.8 22.4,61.6 18.8,65.6 14.8,72.4',
      ],
      chips: ['9.4,65.2 12.4,66.2 10.6,68.0'],
      stressPoly: '0.6,76.2 13.6,72.0 22.5,76.3 13.5,72.5 0.6,77.0',
    },
    // Tier 2+: Top-left root branch
    {
      minTier: 2,
      mainPoly:
        '26.4,0 29.8,10.2 25.2,18.2 32.0,26.0 28.4,32.6 33.6,25.6 26.8,17.8 31.6,9.8 28.8,0',
      bevelPoly:
        '28.8,0 31.6,9.8 26.8,17.8 28.2,18.2 33.0,9.8 30.0,0',
      branches: [
        '26.0,18.0 18.2,21.0 13.8,19.8 18.4,22.3 26.5,19.0',
        '30.8,10.0 38.4,13.6 43.2,12.6 38.0,14.8 30.2,11.0',
      ],
      chips: ['20.6,7.6 23.4,7.0 22.4,9.4'],
      stressPoly: '27.4,0.5 30.6,10.0 26.0,18.0 31.1,10.0 28.1,0.5',
    },
    // Tier 3: Fragile deep right lightning branch
    {
      minTier: 3,
      mainPoly:
        '200,60.4 182.2,57.8 171.6,64.2 158.2,58.6 146.4,64.6 138.0,62.4 146.8,66.0 158.4,60.2 171.8,66.0 182.8,59.8 200,63.0',
      bevelPoly:
        '200,63.0 182.8,59.8 171.8,66.0 173.2,67.3 184.0,61.0 200,64.2',
      branches: [
        '171.8,65.0 166.8,76.0 161.4,81.8 168.4,76.4 173.2,65.5',
        '158.2,59.4 152.6,50.8 155.4,46.2 154.0,51.0 159.4,59.0',
      ],
      chips: ['178.4,50.2 181.6,51.2 179.8,53.2'],
      stressPoly:
        '199.4,61.4 182.4,58.7 171.7,65.0 158.3,59.4 171.8,65.5 182.6,59.3 199.4,62.2',
    },
    // Tier 3: Fragile center-bottom branching spire
    {
      minTier: 3,
      mainPoly:
        '120.4,100 117.2,87.8 123.6,79.6 116.8,69.8 120.6,63.8 118.4,69.8 125.6,79.6 119.4,88.0 123.0,100',
      bevelPoly:
        '123.0,100 119.4,88.0 125.6,79.6 127.0,80.4 120.8,88.4 124.2,100',
      branches: [
        '124.4,79.6 134.8,82.4 140.4,80.6 134.4,83.8 123.8,80.8',
        '117.6,70.2 108.4,73.4 103.6,72.4 108.8,74.6 118.2,71.2',
      ],
      chips: ['111.2,89.4 114.2,88.6 113.2,91.2'],
      stressPoly: '121.4,99.5 118.2,87.9 124.4,79.6 118.8,87.9 122.2,99.5',
    },
  ];

  const tierRank = meta.tier === 'hairline' ? 1 : meta.tier === 'fractured' ? 2 : 3;
  const activeClusters = (isBanner ? bannerClusters : cardClusters).filter(
    (c) => c.minTier <= tierRank,
  );

  return (
    <svg
      aria-hidden="true"
      viewBox={isBanner ? '0 0 200 100' : '0 0 100 100'}
      preserveAspectRatio="none"
      className={`pointer-events-none absolute inset-0 h-full w-full z-20 ${className}`}
    >
      {activeClusters.map((c, idx) => (
        <g
          key={idx}
          className={meta.tier === 'fragile' && idx >= 3 ? 'animate-sigil-pulse' : undefined}
        >
          {/* Thin 2D highlight bevel along primary fracture */}
          <polygon points={c.bevelPoly} fill={bevelFill} />

          {/* Slim forked 2D tributary branches */}
          {c.branches.map((branchPts, bIdx) => (
            <polygon
              key={bIdx}
              points={branchPts}
              fill={mainFill}
              stroke={outlineStroke}
              strokeWidth="0.55"
              strokeLinejoin="miter"
              vectorEffect="non-scaling-stroke"
            />
          ))}

          {/* Slender primary tapered 2D fracture polygon */}
          <polygon
            points={c.mainPoly}
            fill={mainFill}
            stroke={outlineStroke}
            strokeWidth="0.7"
            strokeLinejoin="miter"
            vectorEffect="non-scaling-stroke"
          />

          {/* Tiny detached 2D splinter chips */}
          {c.chips.map((pts, chipIdx) => (
            <polygon
              key={chipIdx}
              points={pts}
              fill={meta.tier === 'fragile' && chipIdx === 0 ? stressFill : mainFill}
              stroke={outlineStroke}
              strokeWidth="0.5"
              strokeLinejoin="miter"
              vectorEffect="non-scaling-stroke"
            />
          ))}

          {/* Slim stress-accent vein inlay on Fractured / Fragile tiers */}
          {meta.tier !== 'hairline' && (
            <polygon
              points={c.stressPoly}
              fill={stressFill}
              opacity={meta.tier === 'fragile' ? 0.96 : 0.82}
            />
          )}
        </g>
      ))}
    </svg>
  );
};
