import React from 'react';

export const PIXEL_CARD_W = 96;
export const PIXEL_CARD_H = 168;
const CORNER_C = 6;
const CORNER_R = 5.8;

function isInsideRoundedPixelCard(x: number, y: number, inset: number): boolean {
  if (x < inset || y < inset || x >= PIXEL_CARD_W - inset || y >= PIXEL_CARD_H - inset) {
    return false;
  }
  const qx = Math.min(x, PIXEL_CARD_W - 1 - x);
  const qy = Math.min(y, PIXEL_CARD_H - 1 - y);
  if (qx >= CORNER_C || qy >= CORNER_C) return true;
  return Math.hypot(CORNER_C - qx - 0.5, CORNER_C - qy - 0.5) <= CORNER_R - inset;
}

const CORNER_INSETS: number[] = Array.from({ length: CORNER_C }, (_, y) => {
  for (let x = 0; x < CORNER_C; x++) {
    if (isInsideRoundedPixelCard(x, y, 0)) return x;
  }
  return CORNER_C;
});

function buildSteppedCardClipPath(): string {
  const pctX = (x: number) => `${((x / PIXEL_CARD_W) * 100).toFixed(3)}%`;
  const pctY = (y: number) => `${((y / PIXEL_CARD_H) * 100).toFixed(3)}%`;
  const pts: Array<[number, number]> = [];
  const push = (x: number, y: number) => {
    const prev = pts[pts.length - 1];
    if (!prev || prev[0] !== x || prev[1] !== y) pts.push([x, y]);
  };

  // Top-left stair down -> top-right -> bottom-right -> bottom-left
  push(CORNER_INSETS[0], 0);
  push(PIXEL_CARD_W - CORNER_INSETS[0], 0);
  for (let y = 0; y < CORNER_C; y++) {
    const xRight = PIXEL_CARD_W - CORNER_INSETS[y];
    push(xRight, y);
    push(xRight, y + 1);
  }
  push(PIXEL_CARD_W, PIXEL_CARD_H - CORNER_C);
  for (let i = CORNER_C - 1; i >= 0; i--) {
    const xRight = PIXEL_CARD_W - CORNER_INSETS[i];
    const y = PIXEL_CARD_H - 1 - i;
    push(xRight, y);
    push(xRight, y + 1);
  }
  push(PIXEL_CARD_W - CORNER_INSETS[0], PIXEL_CARD_H);
  push(CORNER_INSETS[0], PIXEL_CARD_H);
  for (let i = 0; i < CORNER_C; i++) {
    const xLeft = CORNER_INSETS[i];
    const y = PIXEL_CARD_H - 1 - i;
    push(xLeft, y + 1);
    push(xLeft, y);
  }
  push(0, CORNER_C);
  for (let y = CORNER_C - 1; y >= 0; y--) {
    const xLeft = CORNER_INSETS[y];
    push(xLeft, y + 1);
    push(xLeft, y);
  }

  return `polygon(${pts.map(([x, y]) => `${pctX(x)} ${pctY(y)}`).join(', ')})`;
}

export const PIXEL_CARD_CLIP_PATH = buildSteppedCardClipPath();

function buildRingPathD(inset: number): string {
  const parts: string[] = [];
  let rowStart = -1;
  for (let y = 0; y < PIXEL_CARD_H; y++) {
    for (let x = 0; x < PIXEL_CARD_W; x++) {
      const onRing =
        isInsideRoundedPixelCard(x, y, inset) &&
        !isInsideRoundedPixelCard(x, y, inset + 1);
      if (onRing && rowStart === -1) {
        rowStart = x;
      } else if (!onRing && rowStart !== -1) {
        parts.push(`M${rowStart},${y}h${x - rowStart}v1h-${x - rowStart}z`);
        rowStart = -1;
      }
    }
    if (rowStart !== -1) {
      parts.push(`M${rowStart},${y}h${PIXEL_CARD_W - rowStart}v1h-${PIXEL_CARD_W - rowStart}z`);
      rowStart = -1;
    }
  }
  return parts.join('');
}

const OUTER_RING_PATH = buildRingPathD(0);
const MID_RING_PATH = buildRingPathD(1);
const INNER_RING_PATH = buildRingPathD(2);

interface PixelCardRingOverlayProps {
  outerColor?: string;
  midColor?: string;
  innerColor?: string;
  pipColor?: string;
  showPips?: boolean;
}

export const PixelCardRingOverlay: React.FC<PixelCardRingOverlayProps> = ({
  outerColor = '#120b06',
  midColor = '#c6984b',
  innerColor = '#4f3a26',
  pipColor = '#f4d18b',
  showPips = true,
}) => (
  <svg
    viewBox={`0 0 ${PIXEL_CARD_W} ${PIXEL_CARD_H}`}
    preserveAspectRatio="none"
    aria-hidden="true"
    className="pointer-events-none absolute inset-0 w-full h-full z-20"
    style={{ shapeRendering: 'crispEdges' }}
  >
    <path d={OUTER_RING_PATH} fill={outerColor} />
    <path d={MID_RING_PATH} fill={midColor} />
    <path d={INNER_RING_PATH} fill={innerColor} />
    {showPips && (
      <g fill={pipColor}>
        <rect x="5" y="5" width="2" height="2" />
        <rect x={PIXEL_CARD_W - 7} y="5" width="2" height="2" />
        <rect x="5" y={PIXEL_CARD_H - 7} width="2" height="2" />
        <rect x={PIXEL_CARD_W - 7} y={PIXEL_CARD_H - 7} width="2" height="2" />
      </g>
    )}
  </svg>
);
