import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { retroAudio } from '../engine/audio';
import { ELEMENT_VISUALS } from '../engine/sigilRegistry';
import type { ElementId } from '../engine/types';
import { CardShatterBurst } from './CardShatterBurst';
import {
  NormalDraftCardFace,
  PhenoPreviewCard,
  type PhenoFlashData,
} from './PhenoFlashOverlay';
import { PIXEL_CARD_CLIP_PATH, PixelCardRingOverlay } from './PixelCardFrame';
import { WizardSprite } from './PixelIcons';

interface FluidMote {
  /** Normalized position along perimeter / viewport [0..1] */
  u: number;
  /** Depth inward from border [0..1] */
  v: number;
  /** 0=bottom, 1=left, 2=right, 3=top */
  edge: 0 | 1 | 2 | 3;
  speed: number;
  drift: number;
  size: number;
  phase: number;
  alpha: number;
  hueShift: number;
}

function createFluidMotes(count: number): FluidMote[] {
  const out: FluidMote[] = [];
  for (let i = 0; i < count; i++) {
    // Seed deterministically so SSR/hydration & reduced-motion frames stay stable and richly distributed
    const s1 = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    const s2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
    const s3 = Math.sin(i * 419.2 + 74.1) * 43758.5453;
    const r1 = s1 - Math.floor(s1);
    const r2 = s2 - Math.floor(s2);
    const r3 = s3 - Math.floor(s3);
    const edge: 0 | 1 | 2 | 3 =
      i % 7 < 3 ? 0 : i % 7 === 3 || i % 7 === 4 ? 1 : i % 7 === 5 ? 2 : 3;
    out.push({
      u: r1,
      v: r2,
      edge,
      speed: 0.16 + r3 * 0.42,
      drift: (r1 - 0.5) * 2,
      size: 2.2 + r2 * 6.5,
      phase: r3 * Math.PI * 2,
      alpha: 0.35 + r1 * 0.55,
      hueShift: r2,
    });
  }
  return out;
}

const FLUID_MOTES = createFluidMotes(54);

/**
 * Helper: renders a continuous, seamless border curtain anchored off-screen (-48px outside the edge)
 * so there is NEVER a flat or chopped bottom edge, with smooth feathered gradients that blend into
 * adjacent layers and corners.
 */
function drawBorderCurtain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  edge: 'bottom' | 'left' | 'right' | 'top',
  maxReach: number,
  samples: number,
  heightFn: (u: number) => number,
  gradStops: ReadonlyArray<readonly [number, string]>,
  composite: GlobalCompositeOperation,
  extraCrestStroke?: { color: string; width: number; glow?: number },
): void {
  if (maxReach <= 1) return;
  ctx.save();
  ctx.globalCompositeOperation = composite;

  const pad = 48;
  const ptsX: number[] = [];
  const ptsY: number[] = [];

  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    const reach = Math.max(0, heightFn(u)) * maxReach;
    if (edge === 'bottom') {
      ptsX.push(-pad + u * (w + pad * 2));
      ptsY.push(h - reach);
    } else if (edge === 'top') {
      ptsX.push(-pad + u * (w + pad * 2));
      ptsY.push(reach);
    } else if (edge === 'left') {
      ptsX.push(reach);
      ptsY.push(-pad + u * (h + pad * 2));
    } else {
      ptsX.push(w - reach);
      ptsY.push(-pad + u * (h + pad * 2));
    }
  }

  ctx.beginPath();
  if (edge === 'bottom') {
    ctx.moveTo(-pad, h + pad);
    ctx.lineTo(ptsX[0], ptsY[0]);
  } else if (edge === 'top') {
    ctx.moveTo(-pad, -pad);
    ctx.lineTo(ptsX[0], ptsY[0]);
  } else if (edge === 'left') {
    ctx.moveTo(-pad, -pad);
    ctx.lineTo(ptsX[0], ptsY[0]);
  } else {
    ctx.moveTo(w + pad, -pad);
    ctx.lineTo(ptsX[0], ptsY[0]);
  }

  for (let i = 0; i < samples; i++) {
    const mx = (ptsX[i] + ptsX[i + 1]) * 0.5;
    const my = (ptsY[i] + ptsY[i + 1]) * 0.5;
    ctx.quadraticCurveTo(ptsX[i], ptsY[i], mx, my);
  }
  ctx.lineTo(ptsX[samples], ptsY[samples]);

  if (edge === 'bottom') {
    ctx.lineTo(w + pad, h + pad);
  } else if (edge === 'top') {
    ctx.lineTo(w + pad, -pad);
  } else if (edge === 'left') {
    ctx.lineTo(-pad, h + pad);
  } else {
    ctx.lineTo(w + pad, h + pad);
  }
  ctx.closePath();

  const grad =
    edge === 'bottom'
      ? ctx.createLinearGradient(0, h + 18, 0, h - maxReach * 1.12)
      : edge === 'top'
        ? ctx.createLinearGradient(0, -18, 0, maxReach * 1.12)
        : edge === 'left'
          ? ctx.createLinearGradient(-18, 0, maxReach * 1.12, 0)
          : ctx.createLinearGradient(w + 18, 0, w - maxReach * 1.12, 0);

  for (const [stop, color] of gradStops) {
    grad.addColorStop(stop, color);
  }
  ctx.fillStyle = grad;
  ctx.fill();

  if (extraCrestStroke) {
    ctx.beginPath();
    ctx.moveTo(ptsX[0], ptsY[0]);
    for (let i = 0; i < samples; i++) {
      const mx = (ptsX[i] + ptsX[i + 1]) * 0.5;
      const my = (ptsY[i] + ptsY[i + 1]) * 0.5;
      ctx.quadraticCurveTo(ptsX[i], ptsY[i], mx, my);
    }
    ctx.lineTo(ptsX[samples], ptsY[samples]);
    ctx.strokeStyle = extraCrestStroke.color;
    ctx.lineWidth = extraCrestStroke.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (extraCrestStroke.glow) {
      ctx.shadowColor = extraCrestStroke.color;
      ctx.shadowBlur = extraCrestStroke.glow;
    }
    ctx.stroke();
  }

  ctx.restore();
}

function renderFluidFire(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  p: number,
  unlock: number,
  isStatic: boolean,
): void {
  const minDim = Math.min(w, h);
  const reachScale = (0.14 + p * 0.34) * (1 + unlock * 0.08);
  const comp: GlobalCompositeOperation = isStatic ? 'source-over' : 'screen';
  const alphaBoost = isStatic ? 0.78 : 0.96;

  // 3 overlapping continuous flame strata per border (deep crimson -> molten orange -> sunlit gold)
  const layers = [
    {
      reachMult: 1.08,
      speed: 1.85,
      freq: 1.0,
      phase: 0.0,
      stops: [
        [0, `rgba(153, 27, 27, ${(0.88 * alphaBoost).toFixed(3)})`],
        [0.42, `rgba(220, 38, 38, ${(0.58 * alphaBoost).toFixed(3)})`],
        [0.78, `rgba(234, 88, 12, ${(0.22 * alphaBoost).toFixed(3)})`],
        [1, 'rgba(234, 88, 12, 0)'],
      ] as const,
    },
    {
      reachMult: 0.84,
      speed: 2.6,
      freq: 1.55,
      phase: 1.9,
      stops: [
        [0, `rgba(234, 88, 12, ${(0.84 * alphaBoost).toFixed(3)})`],
        [0.48, `rgba(249, 115, 22, ${(0.52 * alphaBoost).toFixed(3)})`],
        [0.84, `rgba(251, 191, 36, ${(0.18 * alphaBoost).toFixed(3)})`],
        [1, 'rgba(251, 191, 36, 0)'],
      ] as const,
    },
    {
      reachMult: 0.56,
      speed: 3.45,
      freq: 2.35,
      phase: 3.7,
      stops: [
        [0, `rgba(253, 224, 71, ${(0.86 * alphaBoost).toFixed(3)})`],
        [0.45, `rgba(251, 146, 60, ${(0.45 * alphaBoost).toFixed(3)})`],
        [0.85, `rgba(254, 240, 138, ${(0.12 * alphaBoost).toFixed(3)})`],
        [1, 'rgba(254, 240, 138, 0)'],
      ] as const,
    },
  ];

  const edges: Array<{ edge: 'bottom' | 'left' | 'right' | 'top'; span: number; weight: number }> = [
    { edge: 'bottom', span: h, weight: 1.15 },
    { edge: 'left', span: w, weight: 0.92 },
    { edge: 'right', span: w, weight: 0.92 },
    { edge: 'top', span: h, weight: 0.68 },
  ];

  for (const l of layers) {
    for (const e of edges) {
      const maxReach = Math.min(e.span * 0.44, minDim * reachScale * e.weight * l.reachMult);
      const isSide = e.edge === 'left' || e.edge === 'right';
      const dirSign = e.edge === 'left' ? -1 : 1;
      drawBorderCurtain(
        ctx,
        w,
        h,
        e.edge,
        maxReach,
        36,
        (u) => {
          // Rising/licking flame tongues with harmonic flicker — stronger near corners so edges fuse seamlessly
          const cornerBlend = 0.24 * Math.pow(Math.abs(u * 2 - 1), 1.8);
          const flowU = isSide ? u * 1.15 - t * 0.34 : u;
          const w1 = Math.sin(flowU * Math.PI * 5.2 * l.freq + t * l.speed * dirSign + l.phase);
          const w2 = Math.sin(flowU * Math.PI * 11.4 * l.freq - t * (l.speed * 1.45) + l.phase * 1.7);
          const w3 = Math.sin(flowU * Math.PI * 21.0 * l.freq + t * (l.speed * 2.15) - l.phase);
          // Sharpened upward-licking crests with soft continuous valleys
          const tongue = Math.pow(0.5 + 0.5 * (w1 * 0.54 + w2 * 0.32 + w3 * 0.14), 1.35);
          return 0.34 + cornerBlend + tongue * 0.72;
        },
        l.stops,
        comp,
      );
    }
  }

  // Rising glowing ember sparks drifting smoothly inward & upward
  ctx.save();
  ctx.globalCompositeOperation = isStatic ? 'source-over' : 'lighter';
  const emberReach = minDim * (0.18 + p * 0.36);
  for (let i = 0; i < FLUID_MOTES.length; i++) {
    const m = FLUID_MOTES[i];
    const life = (m.v + t * m.speed * 0.65) % 1;
    const fade = Math.sin(life * Math.PI);
    const sway = Math.sin(t * 2.8 + m.phase + life * 6) * 22;
    let x = 0;
    let y = 0;
    if (m.edge === 0) {
      x = m.u * w + sway;
      y = h - life * emberReach * 1.18;
    } else if (m.edge === 1) {
      x = life * emberReach * 0.95 + Math.sin(life * 5 + m.phase) * 10;
      y = m.u * h - life * 85;
    } else if (m.edge === 2) {
      x = w - life * emberReach * 0.95 + Math.sin(life * 5 + m.phase) * 10;
      y = m.u * h - life * 85;
    } else {
      x = m.u * w + sway * 0.7;
      y = life * emberReach * 0.62;
    }
    const r = m.size * (0.45 + (1 - life) * 0.75) * (0.65 + p * 0.45);
    const a = fade * m.alpha * (0.35 + p * 0.65) * (isStatic ? 0.8 : 1);
    if (a < 0.02) continue;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.2);
    g.addColorStop(0, `rgba(254, 249, 195, ${a.toFixed(3)})`);
    g.addColorStop(0.45, `rgba(249, 115, 22, ${(a * 0.72).toFixed(3)})`);
    g.addColorStop(1, 'rgba(220, 38, 38, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function renderFluidWater(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  p: number,
  unlock: number,
  isStatic: boolean,
): void {
  const minDim = Math.min(w, h);
  const reachScale = (0.14 + p * 0.34) * (1 + unlock * 0.08);
  const comp: GlobalCompositeOperation = isStatic ? 'source-over' : 'screen';
  const alphaBoost = isStatic ? 0.72 : 0.92;

  // 3 fluid overlapping tidal swells: deep indigo-blue -> cerulean liquid -> shimmering cyan-foam surface
  const layers = [
    {
      reachMult: 1.12,
      speed: 1.15,
      freq: 0.9,
      phase: 0.2,
      crest: undefined,
      stops: [
        [0, `rgba(29, 78, 216, ${(0.86 * alphaBoost).toFixed(3)})`],
        [0.48, `rgba(2, 132, 199, ${(0.54 * alphaBoost).toFixed(3)})`],
        [0.84, `rgba(56, 189, 248, ${(0.18 * alphaBoost).toFixed(3)})`],
        [1, 'rgba(56, 189, 248, 0)'],
      ] as const,
    },
    {
      reachMult: 0.86,
      speed: -1.55,
      freq: 1.35,
      phase: 2.1,
      crest: {
        color: isStatic ? 'rgba(14, 165, 233, 0.38)' : 'rgba(125, 211, 252, 0.42)',
        width: 2.6,
        glow: 10,
      },
      stops: [
        [0, `rgba(3, 105, 161, ${(0.76 * alphaBoost).toFixed(3)})`],
        [0.52, `rgba(14, 165, 233, ${(0.48 * alphaBoost).toFixed(3)})`],
        [0.88, `rgba(186, 230, 253, ${(0.2 * alphaBoost).toFixed(3)})`],
        [1, 'rgba(186, 230, 253, 0)'],
      ] as const,
    },
    {
      reachMult: 0.58,
      speed: 2.05,
      freq: 1.85,
      phase: 4.4,
      crest: {
        color: isStatic ? 'rgba(224, 242, 254, 0.72)' : 'rgba(224, 242, 254, 0.58)',
        width: 2.2,
        glow: 12,
      },
      stops: [
        [0, `rgba(56, 189, 248, ${(0.68 * alphaBoost).toFixed(3)})`],
        [0.5, `rgba(125, 211, 252, ${(0.38 * alphaBoost).toFixed(3)})`],
        [0.9, `rgba(224, 242, 254, ${(0.18 * alphaBoost).toFixed(3)})`],
        [1, 'rgba(224, 242, 254, 0)'],
      ] as const,
    },
  ];

  const edges: Array<{ edge: 'bottom' | 'left' | 'right' | 'top'; span: number; weight: number }> = [
    { edge: 'bottom', span: h, weight: 1.12 },
    { edge: 'left', span: w, weight: 0.94 },
    { edge: 'right', span: w, weight: 0.94 },
    { edge: 'top', span: h, weight: 0.72 },
  ];

  for (const l of layers) {
    for (const e of edges) {
      const maxReach = Math.min(e.span * 0.43, minDim * reachScale * e.weight * l.reachMult);
      const flip = e.edge === 'right' || e.edge === 'top' ? -1 : 1;
      drawBorderCurtain(
        ctx,
        w,
        h,
        e.edge,
        maxReach,
        40,
        (u) => {
          const cornerBlend = 0.25 * Math.pow(Math.abs(u * 2 - 1), 1.7);
          const s1 = Math.sin(u * Math.PI * 3.8 * l.freq + t * l.speed * flip + l.phase);
          const s2 = Math.sin(u * Math.PI * 7.6 * l.freq - t * (l.speed * 0.75) * flip + l.phase * 1.4);
          const s3 = Math.cos(u * Math.PI * 13.0 * l.freq + t * 1.3 + l.phase);
          // Smooth trochoid-like ocean wave swells
          const swell = 0.5 + 0.5 * (s1 * 0.58 + s2 * 0.3 + s3 * 0.12);
          return 0.36 + cornerBlend + swell * 0.58;
        },
        l.stops,
        comp,
        l.crest,
      );
    }
  }

  // Translucent rising bubbles & luminous sea-spray droplets
  ctx.save();
  ctx.globalCompositeOperation = isStatic ? 'source-over' : 'screen';
  const sprayReach = minDim * (0.16 + p * 0.34);
  for (let i = 0; i < FLUID_MOTES.length; i++) {
    const m = FLUID_MOTES[i];
    const life = (m.v + t * m.speed * 0.48) % 1;
    const fade = Math.sin(life * Math.PI);
    const bob = Math.sin(t * 2.2 + m.phase + life * 5) * 16;
    let x = 0;
    let y = 0;
    if (m.edge === 0) {
      x = m.u * w + bob;
      y = h - life * sprayReach * 1.1;
    } else if (m.edge === 1) {
      x = life * sprayReach * 0.92 + Math.sin(t * 1.8 + m.phase) * 8;
      y = m.u * h + bob * 0.7;
    } else if (m.edge === 2) {
      x = w - life * sprayReach * 0.92 + Math.sin(t * 1.8 + m.phase) * 8;
      y = m.u * h + bob * 0.7;
    } else {
      x = m.u * w + bob;
      y = life * sprayReach * 0.72;
    }
    const r = m.size * (0.55 + Math.sin(m.phase + t * 2) * 0.18) * (0.7 + p * 0.4);
    const a = fade * m.alpha * (0.35 + p * 0.6) * (isStatic ? 0.75 : 0.9);
    if (a < 0.02) continue;

    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(186, 230, 253, ${(a * 0.28).toFixed(3)})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(224, 242, 254, ${(a * 0.85).toFixed(3)})`;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Specular bubble glint
    ctx.beginPath();
    ctx.arc(x - r * 0.3, y - r * 0.3, Math.max(0.8, r * 0.24), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 255, 255, ${(a * 0.9).toFixed(3)})`;
    ctx.fill();
  }
  ctx.restore();
}

function renderFluidEarth(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  p: number,
  unlock: number,
  isStatic: boolean,
): void {
  const minDim = Math.min(w, h);
  const reachScale = (0.14 + p * 0.33) * (1 + unlock * 0.07);
  const alphaBoost = isStatic ? 0.82 : 0.96;

  // Seamless tectonic strata & molten-veined basalt ridges rising smoothly out of feathered earthen shadow (zero flat bottoms!)
  const pulse = 0.65 + 0.35 * Math.sin(t * 2.1) + unlock * 0.3;
  const layers = [
    {
      reachMult: 1.12,
      speed: 0.34,
      freq: 0.95,
      phase: 0.4,
      vein: {
        color: `rgba(234, 179, 8, ${(0.28 * pulse * alphaBoost).toFixed(3)})`,
        width: 2.0,
        glow: 10,
      },
      stops: [
        [0, `rgba(68, 42, 22, ${(0.92 * alphaBoost).toFixed(3)})`],
        [0.48, `rgba(113, 63, 18, ${(0.64 * alphaBoost).toFixed(3)})`],
        [0.82, `rgba(161, 98, 7, ${(0.24 * alphaBoost).toFixed(3)})`],
        [1, 'rgba(161, 98, 7, 0)'],
      ] as const,
    },
    {
      reachMult: 0.82,
      speed: -0.42,
      freq: 1.45,
      phase: 2.3,
      vein: {
        color: `rgba(250, 204, 21, ${(0.52 * pulse * alphaBoost).toFixed(3)})`,
        width: 2.4,
        glow: 14,
      },
      stops: [
        [0, `rgba(87, 55, 31, ${(0.88 * alphaBoost).toFixed(3)})`],
        [0.52, `rgba(161, 98, 7, ${(0.58 * alphaBoost).toFixed(3)})`],
        [0.86, `rgba(217, 119, 6, ${(0.22 * alphaBoost).toFixed(3)})`],
        [1, 'rgba(217, 119, 6, 0)'],
      ] as const,
    },
    {
      reachMult: 0.52,
      speed: 0.55,
      freq: 2.1,
      phase: 4.1,
      vein: {
        color: `rgba(254, 240, 138, ${(0.62 * pulse * alphaBoost).toFixed(3)})`,
        width: 1.8,
        glow: 12,
      },
      stops: [
        [0, `rgba(120, 53, 15, ${(0.86 * alphaBoost).toFixed(3)})`],
        [0.55, `rgba(202, 138, 4, ${(0.48 * alphaBoost).toFixed(3)})`],
        [0.9, `rgba(250, 204, 21, ${(0.18 * alphaBoost).toFixed(3)})`],
        [1, 'rgba(250, 204, 21, 0)'],
      ] as const,
    },
  ];

  const edges: Array<{ edge: 'bottom' | 'left' | 'right' | 'top'; span: number; weight: number }> = [
    { edge: 'bottom', span: h, weight: 1.14 },
    { edge: 'left', span: w, weight: 0.92 },
    { edge: 'right', span: w, weight: 0.92 },
    { edge: 'top', span: h, weight: 0.68 },
  ];

  for (const l of layers) {
    for (const e of edges) {
      const maxReach = Math.min(e.span * 0.42, minDim * reachScale * e.weight * l.reachMult);
      drawBorderCurtain(
        ctx,
        w,
        h,
        e.edge,
        maxReach,
        34,
        (u) => {
          const cornerBlend = 0.24 * Math.pow(Math.abs(u * 2 - 1), 1.6);
          // Organic sculpted ridge profiles: soft faceted peaks breathing slowly with seismic motion
          const r1 = 1 - Math.abs(Math.sin(u * Math.PI * 3.4 * l.freq + t * l.speed + l.phase));
          const r2 = 1 - Math.abs(Math.sin(u * Math.PI * 6.8 * l.freq - t * l.speed * 0.65 + l.phase * 1.5));
          const heave = Math.sin(t * 1.15 + u * 5.0 + l.phase) * 0.08;
          return 0.34 + cornerBlend + r1 * 0.42 + r2 * 0.26 + heave;
        },
        l.stops,
        'source-over',
        l.vein,
      );
    }
  }

  // Floating golden amber dust motes & levitating mineral shards drifting gently upward
  ctx.save();
  ctx.globalCompositeOperation = isStatic ? 'source-over' : 'lighter';
  const dustReach = minDim * (0.16 + p * 0.34);
  for (let i = 0; i < FLUID_MOTES.length; i++) {
    const m = FLUID_MOTES[i];
    const life = (m.v + t * m.speed * 0.26) % 1;
    const fade = Math.sin(life * Math.PI);
    const sway = Math.sin(t * 1.1 + m.phase) * 14;
    let x = 0;
    let y = 0;
    if (m.edge === 0) {
      x = m.u * w + sway;
      y = h - life * dustReach * 1.12;
    } else if (m.edge === 1) {
      x = life * dustReach * 0.9;
      y = m.u * h - life * 40;
    } else if (m.edge === 2) {
      x = w - life * dustReach * 0.9;
      y = m.u * h - life * 40;
    } else {
      x = m.u * w + sway * 0.7;
      y = life * dustReach * 0.65;
    }
    const r = m.size * 0.65 * (0.65 + p * 0.45);
    const a = fade * m.alpha * (0.35 + p * 0.62) * (isStatic ? 0.78 : 0.95);
    if (a < 0.02) continue;

    // Warm mineral aura + tiny rotated diamond facet
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.4);
    g.addColorStop(0, `rgba(254, 240, 138, ${(a * 0.85).toFixed(3)})`);
    g.addColorStop(0.5, `rgba(217, 119, 6, ${(a * 0.45).toFixed(3)})`);
    g.addColorStop(1, 'rgba(120, 53, 15, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(m.phase + t * 0.8 * (i % 2 === 0 ? 1 : -1));
    ctx.fillStyle = `rgba(254, 249, 195, ${(a * 0.9).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.75);
    ctx.lineTo(r * 0.5, 0);
    ctx.lineTo(0, r * 0.75);
    ctx.lineTo(-r * 0.5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function renderFluidAir(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  p: number,
  unlock: number,
  isStatic: boolean,
): void {
  const minDim = Math.min(w, h);
  const reachScale = (0.14 + p * 0.34) * (1 + unlock * 0.08);
  const comp: GlobalCompositeOperation = isStatic ? 'source-over' : 'screen';
  const alphaBoost = isStatic ? 0.68 : 0.9;

  // Soft misty atmospheric breeze curtains blending seamlessly around all 4 edges
  const mistLayers = [
    {
      reachMult: 1.14,
      speed: 2.2,
      freq: 0.85,
      phase: 0.0,
      stops: [
        [0, `rgba(15, 118, 110, ${(0.72 * alphaBoost).toFixed(3)})`],
        [0.48, `rgba(20, 184, 166, ${(0.42 * alphaBoost).toFixed(3)})`],
        [0.84, `rgba(94, 234, 212, ${(0.14 * alphaBoost).toFixed(3)})`],
        [1, 'rgba(94, 234, 212, 0)'],
      ] as const,
    },
    {
      reachMult: 0.78,
      speed: 3.15,
      freq: 1.45,
      phase: 2.4,
      stops: [
        [0, `rgba(45, 212, 191, ${(0.58 * alphaBoost).toFixed(3)})`],
        [0.52, `rgba(153, 246, 228, ${(0.3 * alphaBoost).toFixed(3)})`],
        [0.9, `rgba(240, 253, 250, ${(0.12 * alphaBoost).toFixed(3)})`],
        [1, 'rgba(240, 253, 250, 0)'],
      ] as const,
    },
  ];

  const edges: Array<{ edge: 'bottom' | 'left' | 'right' | 'top'; span: number; weight: number }> = [
    { edge: 'bottom', span: h, weight: 1.02 },
    { edge: 'left', span: w, weight: 0.98 },
    { edge: 'right', span: w, weight: 0.98 },
    { edge: 'top', span: h, weight: 0.82 },
  ];

  for (const l of mistLayers) {
    for (const e of edges) {
      const maxReach = Math.min(e.span * 0.42, minDim * reachScale * e.weight * l.reachMult);
      const dir = e.edge === 'right' || e.edge === 'top' ? -1 : 1;
      drawBorderCurtain(
        ctx,
        w,
        h,
        e.edge,
        maxReach,
        36,
        (u) => {
          const cornerBlend = 0.22 * Math.pow(Math.abs(u * 2 - 1), 1.6);
          const s1 = Math.sin(u * Math.PI * 3.2 * l.freq - t * l.speed * dir + l.phase);
          const s2 = Math.sin(u * Math.PI * 6.5 * l.freq - t * (l.speed * 1.4) * dir + l.phase * 1.6);
          return 0.32 + cornerBlend + (0.5 + 0.5 * (s1 * 0.65 + s2 * 0.35)) * 0.6;
        },
        l.stops,
        comp,
      );
    }
  }

  // Sweeping aerodynamic wind ribbons & curling vortex slipstreams flowing seamlessly around the perimeter
  ctx.save();
  ctx.globalCompositeOperation = comp;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const rxBase = w * (0.48 - p * 0.14);
  const ryBase = h * (0.48 - p * 0.14);
  const streamCount = 16;

  for (let i = 0; i < streamCount; i++) {
    const band = (i % 4) / 3; // 0 (outer border) -> 1 (encroaching inner slipstream)
    const dir = i % 2 === 0 ? 1 : -1;
    const speed = (0.42 + (i % 5) * 0.12) * dir;
    const headAngle = t * speed + (i / streamCount) * Math.PI * 2;
    const arcLen = 0.72 + (i % 3) * 0.28 + p * 0.32;
    const segs = 22;

    const rx = rxBase + (0.5 - band) * w * (0.14 + p * 0.12);
    const ry = ryBase + (0.5 - band) * h * (0.14 + p * 0.12);
    const curlAmp = (10 + p * 22) * (0.6 + band * 0.5);

    const xs: number[] = [];
    const ys: number[] = [];
    for (let s = 0; s <= segs; s++) {
      const f = s / segs;
      const ang = headAngle - dir * f * arcLen;
      const wave = Math.sin(ang * 3 + t * 2.6 + i) * curlAmp;
      // Add subtle curling tail hook at the very tip
      const curl = f > 0.78 ? Math.sin((f - 0.78) * 14) * 14 * (f - 0.78) * 4 : 0;
      xs.push(cx + Math.cos(ang) * (rx + wave + curl));
      ys.push(cy + Math.sin(ang) * (ry + wave * 0.85 - curl));
    }

    const grad = ctx.createLinearGradient(xs[0], ys[0], xs[segs], ys[segs]);
    const peakA = (0.28 + p * 0.52) * (isStatic ? 0.75 : 0.92);
    const mainRgb = isStatic ? '13, 148, 136' : i % 3 === 0 ? '240, 253, 250' : '94, 234, 212';
    grad.addColorStop(0, `rgba(${mainRgb}, 0)`);
    grad.addColorStop(0.28, `rgba(${mainRgb}, ${(peakA * 0.95).toFixed(3)})`);
    grad.addColorStop(0.68, `rgba(45, 212, 191, ${(peakA * 0.55).toFixed(3)})`);
    grad.addColorStop(1, `rgba(20, 184, 166, 0)`);

    ctx.beginPath();
    ctx.moveTo(xs[0], ys[0]);
    for (let s = 0; s < segs; s++) {
      const mx = (xs[s] + xs[s + 1]) * 0.5;
      const my = (ys[s] + ys[s + 1]) * 0.5;
      ctx.quadraticCurveTo(xs[s], ys[s], mx, my);
    }
    ctx.lineTo(xs[segs], ys[segs]);
    ctx.strokeStyle = grad;
    ctx.lineWidth = (2.2 + (i % 3) * 1.6) * (0.7 + p * 0.55);
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // Fast-gliding translucent wind wisps curving gracefully along the borders
  for (let i = 0; i < 28; i++) {
    const m = FLUID_MOTES[i];
    const ang = t * (0.55 + m.speed) * (i % 2 === 0 ? 1 : -1) + m.phase * 2;
    const radScale = 0.76 + (1 - p * 0.28) * 0.24 + m.u * 0.14;
    const x = cx + Math.cos(ang) * (w * 0.46 * radScale);
    const y = cy + Math.sin(ang) * (h * 0.46 * radScale);
    const tx = -Math.sin(ang) * (18 + m.size * 3.5);
    const ty = Math.cos(ang) * (18 + m.size * 3.5);
    const a = (0.22 + p * 0.45) * (0.5 + 0.5 * Math.sin(t * 3 + m.phase)) * (isStatic ? 0.75 : 1);
    const g = ctx.createLinearGradient(x - tx, y - ty, x + tx, y + ty);
    g.addColorStop(0, 'rgba(240, 253, 250, 0)');
    g.addColorStop(0.5, `rgba(204, 251, 241, ${a.toFixed(3)})`);
    g.addColorStop(1, 'rgba(94, 234, 212, 0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.6 + m.hueShift * 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - tx, y - ty);
    ctx.lineTo(x + tx, y + ty);
    ctx.stroke();
  }
  ctx.restore();
}

const ElementalBorderBackdrop: React.FC<{
  element: ElementId;
  progress: number;
  isUnlocked: boolean;
  isStatic: boolean;
  compact: boolean;
}> = React.memo(({ element, progress, isUnlocked, isStatic }) => {
  const vis = ELEMENT_VISUALS[element];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({
    element,
    targetProgress: progress,
    smoothProgress: Math.min(progress, 0.08),
    isUnlocked,
    smoothUnlock: isUnlocked ? 1 : 0,
    isStatic,
  });

  stateRef.current.element = element;
  stateRef.current.targetProgress = progress;
  stateRef.current.isUnlocked = isUnlocked;
  stateRef.current.isStatic = isStatic;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = 1;
    let height = 1;
    let dpr = 1;

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width || window.innerWidth));
      height = Math.max(1, Math.round(rect.height || window.innerHeight));
      dpr = Math.min(1.5, window.devicePixelRatio || 1);
      const pw = Math.max(1, Math.round(width * dpr));
      const ph = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
    };

    syncSize();
    window.addEventListener('resize', syncSize);

    const drawFrame = (tSec: number) => {
      const st = stateRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const p = st.smoothProgress;
      if (p <= 0.005) return;

      if (st.element === 'FIRE') {
        renderFluidFire(ctx, width, height, tSec, p, st.smoothUnlock, st.isStatic);
      } else if (st.element === 'WATER') {
        renderFluidWater(ctx, width, height, tSec, p, st.smoothUnlock, st.isStatic);
      } else if (st.element === 'EARTH') {
        renderFluidEarth(ctx, width, height, tSec, p, st.smoothUnlock, st.isStatic);
      } else {
        renderFluidAir(ctx, width, height, tSec, p, st.smoothUnlock, st.isStatic);
      }
    };

    if (prefersReducedMotion) {
      stateRef.current.smoothProgress = stateRef.current.targetProgress;
      stateRef.current.smoothUnlock = stateRef.current.isUnlocked ? 1 : 0;
      drawFrame(1.2);
      return () => {
        window.removeEventListener('resize', syncSize);
      };
    }

    let rafId = 0;
    const startMs = performance.now();
    let prevMs = startMs;

    const tick = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - prevMs) / 1000));
      prevMs = nowMs;
      const st = stateRef.current;
      const lerpP = 1 - Math.exp(-5.4 * dt);
      st.smoothProgress += (st.targetProgress - st.smoothProgress) * lerpP;
      const targetU = st.isUnlocked ? 1 : 0;
      st.smoothUnlock += (targetU - st.smoothUnlock) * (1 - Math.exp(-4.2 * dt));

      drawFrame((nowMs - startMs) / 1000);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncSize);
    };
  }, []);

  // Re-render static blended frame on state changes when user prefers reduced motion
  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!prefersReducedMotion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width || window.innerWidth));
    const height = Math.max(1, Math.round(rect.height || window.innerHeight));
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (progress <= 0.005) return;
    const unlock = isUnlocked ? 1 : 0;
    if (element === 'FIRE') {
      renderFluidFire(ctx, width, height, 1.2, progress, unlock, isStatic);
    } else if (element === 'WATER') {
      renderFluidWater(ctx, width, height, 1.2, progress, unlock, isStatic);
    } else if (element === 'EARTH') {
      renderFluidEarth(ctx, width, height, 1.2, progress, unlock, isStatic);
    } else {
      renderFluidAir(ctx, width, height, 1.2, progress, unlock, isStatic);
    }
  }, [element, isStatic, isUnlocked, progress]);

  // Soft seamless edge aura vignette that fuses the perimeter into the fluid canvas
  const edgeAlpha = Math.min(0.64, 0.14 + progress * 0.5);
  const edgeGlow =
    element === 'FIRE'
      ? isStatic
        ? `rgba(234, 88, 12, ${(edgeAlpha * 0.55).toFixed(3)})`
        : `rgba(220, 38, 38, ${(edgeAlpha * 0.85).toFixed(3)})`
      : element === 'WATER'
        ? isStatic
          ? `rgba(14, 165, 233, ${(edgeAlpha * 0.52).toFixed(3)})`
          : `rgba(29, 78, 216, ${(edgeAlpha * 0.85).toFixed(3)})`
        : element === 'EARTH'
          ? isStatic
            ? `rgba(161, 98, 7, ${(edgeAlpha * 0.52).toFixed(3)})`
            : `rgba(120, 53, 15, ${(edgeAlpha * 0.86).toFixed(3)})`
          : isStatic
            ? `rgba(13, 148, 136, ${(edgeAlpha * 0.5).toFixed(3)})`
            : `rgba(15, 118, 110, ${(edgeAlpha * 0.82).toFixed(3)})`;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[2] overflow-hidden"
    >
      {/* Seamless inward-breathing perimeter glow */}
      <div
        className="absolute inset-0 transition-opacity duration-300"
        style={{
          background: `radial-gradient(ellipse at 50% 50%, transparent ${Math.max(
            26,
            66 - progress * 34,
          ).toFixed(1)}%, ${edgeGlow} 100%)`,
          boxShadow: isUnlocked
            ? `inset 0 0 72px ${vis.secondaryColor}`
            : `inset 0 0 ${Math.round(20 + progress * 42)}px ${vis.primaryColor}`,
        }}
      />

      {/* Full-viewport seamless fluid Canvas 2D elemental simulation */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" />
    </div>
  );
});

export interface CardPlaySceneProps {
  data: PhenoFlashData | null;
  maxDurationSec?: number;
  canDismiss?: boolean;
  unlockDelaySec?: number;
  /** Unconditional auto-skip duration (seconds) once the preview card is displayed, regardless of user input. Defaults to 10. */
  autoSkipSec?: number;
  externalLockSecondsLeft?: number;
  externalLockTotalSec?: number;
  deferHideUntilCleared?: boolean;
  waitingForCasterName?: string;
  onDismiss: () => void;
  onShatterComplete?: () => void;
}

type SceneStage =
  | 'entry'
  | 'lift'
  | 'morph-hold'
  | 'slam-impact'
  | 'shattered'
  | 'zoom-in'
  | 'preview-ready';

const DEFAULT_UNLOCK_DELAY_SEC = 1.5;
const DEFAULT_AUTO_SKIP_SEC = 5;
const SWIPE_FLING_MS = 280;
const TABLETOP_SCALE = 0.91;

interface RandomSlamPose {
  dir: 1 | -1;
  entryX: number;
  entryY: number;
  entryZ: number;
  entryRotX: number;
  entryRotY: number;
  entryRotZ: number;
  liftX: number;
  liftY: number;
  liftZ: number;
  liftRotX: number;
  liftRotY: number;
  liftRotZ: number;
  apexX: number;
  apexY: number;
  apexZ: number;
  apexRotX: number;
  apexRotY: number;
  apexRotZ: number;
  impactRotX: number;
  impactRotY: number;
  impactRotZ: number;
  restRotZ: number;
  camLiftRotX: number;
  camLiftRotY: number;
  camLiftRotZ: number;
  camImpactRotX: number;
  camImpactRotY: number;
  camImpactRotZ: number;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const BURST_RAYS = Array.from({ length: 24 }, (_, idx) => {
  const angle = (idx / 24) * Math.PI * 2;
  const cx = 100;
  const cy = 140;
  const rx = 102;
  const ry = 142;
  const inner = idx % 2 === 0 ? 1.01 : 1.05;
  const outer = idx % 3 === 0 ? 1.52 : 1.36;
  return {
    x1: cx + Math.cos(angle) * rx * inner,
    y1: cy + Math.sin(angle) * ry * inner,
    x2: cx + Math.cos(angle) * rx * outer,
    y2: cy + Math.sin(angle) * ry * outer,
    width: idx % 2 === 0 ? 4.4 : 2.8,
  };
});

export const CardPlayScene: React.FC<CardPlaySceneProps> = ({
  data,
  maxDurationSec,
  canDismiss = true,
  unlockDelaySec,
  autoSkipSec = DEFAULT_AUTO_SKIP_SEC,
  externalLockSecondsLeft,
  externalLockTotalSec,
  deferHideUntilCleared = false,
  waitingForCasterName,
  onDismiss,
  onShatterComplete,
}) => {
  const useExternalLock = externalLockSecondsLeft !== undefined;
  const lockTotalSec = useExternalLock
    ? Math.max(1, externalLockTotalSec ?? DEFAULT_UNLOCK_DELAY_SEC)
    : Math.max(0, unlockDelaySec ?? maxDurationSec ?? DEFAULT_UNLOCK_DELAY_SEC);
  const autoSkipTotalSec = Math.max(lockTotalSec, autoSkipSec);

  const [stage, setStage] = useState<SceneStage>('entry');
  const [hasLanded, setHasLanded] = useState<boolean>(Boolean(data?.skipToPreview));
  const [impactShakeKey, setImpactShakeKey] = useState(0);
  const [showImpactBurst, setShowImpactBurst] = useState(false);
  const [morphStarted, setMorphStarted] = useState(false);

  // Fresh random 3D raise & slam tilt angles for every single played card
  const slamPose: RandomSlamPose = useMemo(() => {
    const dir: 1 | -1 = Math.random() < 0.5 ? -1 : 1;
    const rand = (min: number, max: number) => min + Math.random() * (max - min);
    return {
      dir,
      entryX: dir * rand(42, 78),
      entryY: rand(52, 86),
      entryZ: rand(215, 255),
      entryRotX: -rand(30, 46),
      entryRotY: -dir * rand(24, 44),
      entryRotZ: dir * rand(16, 34),
      liftX: dir * rand(12, 34),
      liftY: -rand(112, 152),
      liftZ: rand(220, 265),
      liftRotX: -rand(18, 34),
      liftRotY: -dir * rand(14, 30),
      liftRotZ: dir * rand(12, 28),
      apexX: dir * rand(6, 22),
      apexY: -rand(128, 168),
      apexZ: rand(236, 282),
      apexRotX: -rand(12, 26),
      apexRotY: -dir * rand(10, 24),
      apexRotZ: dir * rand(9, 24),
      impactRotX: (Math.random() - 0.5) * 14,
      impactRotY: -dir * rand(4, 12),
      impactRotZ: dir * rand(5, 16),
      restRotZ: dir * rand(0.6, 2.4),
      camLiftRotX: rand(50, 62),
      camLiftRotY: -dir * rand(24, 38),
      camLiftRotZ: dir * rand(12, 24),
      camImpactRotX: rand(26, 38),
      camImpactRotY: -dir * rand(12, 24),
      camImpactRotZ: dir * rand(6, 14),
    };
  }, [data?.id]);
  const [leaving, setLeaving] = useState(false);
  const [launchVec, setLaunchVec] = useState<{ x: number; y: number; ux: number; uy: number }>({
    x: 0,
    y: -600,
    ux: 0,
    uy: -1,
  });
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [localRemainingMs, setLocalRemainingMs] = useState(lockTotalSec * 1000);
  const [autoSkipRemainingMs, setAutoSkipRemainingMs] = useState(autoSkipTotalSec * 1000);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>(() => {
    if (typeof window === 'undefined') return { w: 960, h: 720 };
    const vv = window.visualViewport;
    return {
      w: Math.round(vv && vv.width > 0 ? Math.min(window.innerWidth, vv.width) : window.innerWidth),
      h: Math.round(vv && vv.height > 0 ? Math.min(window.innerHeight, vv.height) : window.innerHeight),
    };
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncViewport = () => {
      const vv = window.visualViewport;
      setViewportSize({
        w: Math.round(vv && vv.width > 0 ? Math.min(window.innerWidth, vv.width) : window.innerWidth),
        h: Math.round(vv && vv.height > 0 ? Math.min(window.innerHeight, vv.height) : window.innerHeight),
      });
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    window.visualViewport?.addEventListener('resize', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.visualViewport?.removeEventListener('resize', syncViewport);
    };
  }, []);

  const dismissedRef = useRef(false);
  const leaveTimerRef = useRef<number | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const onShatterCompleteRef = useRef(onShatterComplete);
  onShatterCompleteRef.current = onShatterComplete;

  const dragOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  dragOffsetRef.current = dragOffset;

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    velX: number;
    velY: number;
    startT: number;
    lockedAtStart: boolean;
  } | null>(null);

  const triggerSwipeDismiss = useCallback(
    (ux: number, uy: number) => {
      if (dismissedRef.current) return;
      dismissedRef.current = true;
      retroAudio.playCardShuffle();
      const mag = Math.hypot(ux, uy) || 1;
      const nx = ux / mag;
      const ny = uy / mag;
      const throwDist = Math.max(520, Math.hypot(viewportSize.w, viewportSize.h) * 0.65);
      const curOff = dragOffsetRef.current;
      setLaunchVec({
        x: curOff.x + nx * throwDist,
        y: curOff.y + ny * throwDist,
        ux: nx,
        uy: ny,
      });
      setIsDragging(false);
      setDragOffset({ x: 0, y: 0 });
      setLeaving(true);

      if (deferHideUntilCleared) {
        onDismissRef.current();
        return;
      }
      if (leaveTimerRef.current !== null) {
        window.clearTimeout(leaveTimerRef.current);
      }
      leaveTimerRef.current = window.setTimeout(() => {
        leaveTimerRef.current = null;
        onDismissRef.current();
      }, SWIPE_FLING_MS);
    },
    [deferHideUntilCleared, viewportSize.w, viewportSize.h],
  );

  useEffect(() => {
    return () => {
      if (leaveTimerRef.current !== null) {
        window.clearTimeout(leaveTimerRef.current);
        leaveTimerRef.current = null;
      }
    };
  }, []);

  // Timeline: entry (Normal card) -> lift (two halves of Preview card slide in from left & right) -> morph-hold -> slam-impact -> zoom-in -> preview-ready (with HudTimerBar)
  useEffect(() => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    dragRef.current = null;
    setIsDragging(false);
    setDragOffset({ x: 0, y: 0 });

    if (!data) {
      dismissedRef.current = false;
      setLeaving(false);
      setHasLanded(false);
      setShowImpactBurst(false);
      setMorphStarted(false);
      setStage('entry');
      return;
    }

    dismissedRef.current = false;
    setLeaving(false);
    setHasLanded(Boolean(data.skipToPreview));
    setShowImpactBurst(false);
    setMorphStarted(Boolean(data.skipToPreview || data.originFace === 'sealed-back'));
    setLocalRemainingMs(lockTotalSec * 1000);
    setAutoSkipRemainingMs(autoSkipTotalSec * 1000);

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if ((prefersReducedMotion || data.skipToPreview) && !data.shattered) {
      setMorphStarted(true);
      setHasLanded(true);
      setStage('preview-ready');
      return;
    }

    const timers: number[] = [];
    let raf1 = 0;
    let raf2 = 0;
    const schedule = (fn: () => void, ms: number) => {
      timers.push(window.setTimeout(fn, ms));
    };

    if (prefersReducedMotion && data.shattered) {
      retroAudio.playShatter();
      setMorphStarted(true);
      setHasLanded(true);
      setStage('shattered');
      schedule(() => onShatterCompleteRef.current?.(), 1900);
      return () => timers.forEach((t) => window.clearTimeout(t));
    }

    // Frame 0: Normal Draft Card enters at randomized steep hand angle
    setStage('entry');
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        retroAudio.playCardShuffle();
        setStage('lift');
      });
    });

    // While the card is rising aloft, cleanly slide-transition from Normal Card -> Preview Card
    schedule(() => {
      setMorphStarted(true);
    }, 520);

    // Pause briefly at the elevated apex before slamming down
    schedule(() => {
      setStage('morph-hold');
    }, 1020);

    // Slam the Preview Card powerfully onto the Card Stand
    schedule(() => {
      setStage('slam-impact');
    }, 1520);

    // Exact touch-down moment: ignite card text in its element's color & emit shockwave
    schedule(() => {
      retroAudio.playCardSlam();
      setHasLanded(true);
      setImpactShakeKey((k) => k + 1);
      setShowImpactBurst(true);
    }, 1750);

    if (data.shattered) {
      schedule(() => {
        retroAudio.playShatter();
        setImpactShakeKey((k) => k + 1);
        setStage('shattered');
      }, 1960);
      schedule(() => {
        onShatterCompleteRef.current?.();
      }, 4010);
    } else {
      schedule(() => {
        setShowImpactBurst(false);
        setStage('zoom-in');
      }, 2040);
      schedule(() => {
        setStage('preview-ready');
      }, 2540);
    }

    return () => {
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [data?.id, lockTotalSec]);

  // Local / offline lock countdown starts once zoomed in ('preview-ready')
  useEffect(() => {
    if (!data || data.shattered || stage !== 'preview-ready' || useExternalLock) return;
    const totalMs = lockTotalSec * 1000;
    if (totalMs <= 0) {
      setLocalRemainingMs(0);
      return;
    }
    const startMs = performance.now();
    setLocalRemainingMs(totalMs);

    const intervalId = window.setInterval(() => {
      const elapsed = performance.now() - startMs;
      const rem = Math.max(0, totalMs - elapsed);
      setLocalRemainingMs(rem);
      if (rem <= 0) {
        window.clearInterval(intervalId);
      }
    }, 200);

    return () => window.clearInterval(intervalId);
  }, [data?.id, data?.shattered, stage, useExternalLock, lockTotalSec]);

  // Online mode: smoothly interpolate lock countdown between server 1s ticks
  useEffect(() => {
    if (!data || data.shattered || !useExternalLock) return;
    const clampedSec = Math.max(0, Math.min(lockTotalSec, Math.ceil(externalLockSecondsLeft ?? 0)));
    setLocalRemainingMs(clampedSec * 1000);

    if (clampedSec > 0 && stage === 'preview-ready') {
      const tickStart = performance.now();
      const baseMs = clampedSec * 1000;
      const intervalId = window.setInterval(() => {
        const delta = Math.min(950, performance.now() - tickStart);
        setLocalRemainingMs(Math.max(0, baseMs - delta));
      }, 200);
      return () => window.clearInterval(intervalId);
    }
  }, [data?.id, data?.shattered, useExternalLock, externalLockSecondsLeft, lockTotalSec, stage]);

  // Unconditional 10-second auto-skip timer once preview-ready — never pauses or resets on user input
  useEffect(() => {
    if (!data || data.shattered || stage !== 'preview-ready') return;
    const totalMs = autoSkipTotalSec * 1000;
    const startMs = performance.now();
    setAutoSkipRemainingMs(totalMs);

    const intervalId = window.setInterval(() => {
      const rem = Math.max(0, totalMs - (performance.now() - startMs));
      setAutoSkipRemainingMs(rem);
      if (rem <= 0) {
        window.clearInterval(intervalId);
      }
    }, 200);

    return () => window.clearInterval(intervalId);
  }, [data?.id, data?.shattered, stage, autoSkipTotalSec]);

  // Auto-fling & dismiss as soon as the 10-second timer expires, continuing along the active drag direction if mid-drag
  useEffect(() => {
    if (!data || data.shattered || stage !== 'preview-ready' || leaving || !canDismiss) return;
    if (autoSkipRemainingMs > 0) return;
    if (useExternalLock && (externalLockSecondsLeft ?? 0) > 0) return;
    const activeDrag = dragRef.current;
    dragRef.current = null;
    let flingX = 0;
    let flingY = -1;
    if (activeDrag) {
      const totalDx = activeDrag.lastX - activeDrag.startX;
      const totalDy = activeDrag.lastY - activeDrag.startY;
      if (Math.hypot(activeDrag.velX, activeDrag.velY) >= 2) {
        flingX = activeDrag.velX;
        flingY = activeDrag.velY;
      } else if (Math.hypot(totalDx, totalDy) >= 4) {
        flingX = totalDx;
        flingY = totalDy;
      }
    }
    triggerSwipeDismiss(flingX, flingY);
  }, [
    data,
    stage,
    leaving,
    canDismiss,
    autoSkipRemainingMs,
    useExternalLock,
    externalLockSecondsLeft,
    triggerSwipeDismiss,
  ]);

  if (!data) return null;

  const vis = ELEMENT_VISUALS[data.element];
  const isStatic = data.isWall || data.mode === 'STATIONARY';
  const accentColor = data.isCounter ? '#f59e0b' : vis.primaryColor;
  const isCrimsonCaster = (data.casterSeat ?? 0) === 0;
  const isSealedBack = data.originFace === 'sealed-back';
  const showTableStatusTrack = stage === 'preview-ready' && !data.shattered;
  const showBackFaceFlip = isSealedBack && stage === 'entry';

  // Show Normal Drafting Card during lift & side-slide transition (finishes sliding away during morph-hold before slam!)
  const showNormalDraftOverlay =
    !isSealedBack &&
    !data.skipToPreview &&
    stage !== 'shattered' &&
    (stage === 'entry' || stage === 'lift' || stage === 'morph-hold');
  const isSideSlideMorphing = !isSealedBack && !data.skipToPreview && morphStarted;

  const displaySecondsLeft = useExternalLock
    ? Math.max(0, Math.ceil(externalLockSecondsLeft ?? 0))
    : Math.max(0, Math.ceil(localRemainingMs / 1000));

  const isUnlocked = stage === 'preview-ready' && !data.shattered && displaySecondsLeft <= 0;
  const canSwipeNow = isUnlocked && canDismiss && !leaving;
  const showSwipeCues = canSwipeNow && !isDragging;

  const timeProgressPct = clamp(
    (localRemainingMs / Math.max(1000, lockTotalSec * 1000)) * 100,
    0,
    100,
  );
  const autoSkipSecLeft = Math.max(0, Math.ceil(autoSkipRemainingMs / 1000));
  const postUnlockWindowMs = Math.max(1000, (autoSkipTotalSec - lockTotalSec) * 1000);
  const autoSkipProgressPct = clamp((autoSkipRemainingMs / postUnlockWindowMs) * 100, 0, 100);

  // Free 360-degree pointer swipe handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stage !== 'preview-ready' || data.shattered || leaving || !canDismiss) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture failure on synthetic pointers
    }
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      velX: 0,
      velY: 0,
      startT: performance.now(),
      lockedAtStart: !isUnlocked,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const stepX = e.clientX - st.lastX;
    const stepY = e.clientY - st.lastY;
    st.lastX = e.clientX;
    st.lastY = e.clientY;
    if (Math.hypot(stepX, stepY) >= 1) {
      st.velX = st.velX * 0.45 + stepX * 0.55;
      st.velY = st.velY * 0.45 + stepY * 0.55;
    }
    const rawDx = e.clientX - st.startX;
    const rawDy = e.clientY - st.startY;
    if (!isUnlocked) {
      const dist = Math.hypot(rawDx, rawDy);
      const damped = dist > 0 ? Math.min(14, dist * 0.14) / dist : 0;
      setDragOffset({ x: rawDx * damped, y: rawDy * damped });
      return;
    }
    setDragOffset({ x: rawDx, y: rawDy });
  };

  const finishPointerDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    dragRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release failure
    }

    if (cancelled || !isUnlocked || !canDismiss || leaving) {
      setIsDragging(false);
      setDragOffset({ x: 0, y: 0 });
      return;
    }

    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    const dist = Math.hypot(dx, dy);
    const dtMs = Math.max(16, performance.now() - st.startT);
    const velocity = dist / dtMs;

    if (dist >= 70 || (velocity >= 0.42 && dist >= 28)) {
      triggerSwipeDismiss(dx, dy);
      return;
    }

    setIsDragging(false);
    setDragOffset({ x: 0, y: 0 });
  };

  // Auto-fit the tabletop card stand + tall portrait card cleanly across desktop, portrait, and mobile landscape
  const isMobileLandscape = viewportSize.w > viewportSize.h && viewportSize.h <= 540;
  const topReserve = isMobileLandscape ? 16 : 38;
  const rawFitScale = clamp(
    Math.min((viewportSize.h - topReserve) / 628, (viewportSize.w - 20) / 412),
    0.44,
    1.02,
  );
  const sceneFitScale = rawFitScale;
  const effectiveTabletopScale = (isMobileLandscape ? 0.985 : TABLETOP_SCALE) * sceneFitScale;

  // Border-to-center elemental backdrop progress: awakens at slam-impact and sweeps inward as lock timer counts down
  const elementFillProgress = leaving
    ? 0
    : stage === 'entry' || stage === 'lift' || stage === 'morph-hold'
      ? 0
      : stage === 'slam-impact' || stage === 'shattered'
        ? 0.14
        : isUnlocked
          ? 1
          : clamp(0.16 + (1 - timeProgressPct / 100) * 0.84, 0.16, 1);

  // Dramatic 3D camera turn matching the randomized card angle -> lift -> slam -> zoomed tabletop read
  let cameraTransform = `rotateX(68deg) rotateY(${(-slamPose.dir * 38).toFixed(1)}deg) rotateZ(${(slamPose.dir * 21).toFixed(
    1,
  )}deg) translate3d(${(-slamPose.dir * 28).toFixed(1)}px, 48px, -85px) scale(${(0.73 * sceneFitScale).toFixed(3)})`;
  let cameraTransition = 'transform 880ms cubic-bezier(0.22, 1, 0.36, 1)';

  if (stage === 'entry') {
    cameraTransition = 'none';
  } else if (stage === 'lift') {
    cameraTransform = `rotateX(${slamPose.camLiftRotX.toFixed(1)}deg) rotateY(${slamPose.camLiftRotY.toFixed(
      1,
    )}deg) rotateZ(${slamPose.camLiftRotZ.toFixed(1)}deg) translate3d(${(-slamPose.dir * 16).toFixed(
      1,
    )}px, 30px, -48px) scale(${(0.79 * sceneFitScale).toFixed(3)})`;
    cameraTransition = 'transform 960ms cubic-bezier(0.22, 1, 0.36, 1)';
  } else if (stage === 'morph-hold') {
    cameraTransform = `rotateX(${(slamPose.camLiftRotX - 6).toFixed(1)}deg) rotateY(${(
      slamPose.camLiftRotY * 0.78
    ).toFixed(1)}deg) rotateZ(${(slamPose.camLiftRotZ * 0.78).toFixed(1)}deg) translate3d(${(
      -slamPose.dir * 10
    ).toFixed(1)}px, 22px, -32px) scale(${(0.82 * sceneFitScale).toFixed(3)})`;
    cameraTransition = 'transform 500ms cubic-bezier(0.22, 1, 0.36, 1)';
  } else if (stage === 'slam-impact') {
    cameraTransform = `rotateX(${slamPose.camImpactRotX.toFixed(1)}deg) rotateY(${slamPose.camImpactRotY.toFixed(
      1,
    )}deg) rotateZ(${slamPose.camImpactRotZ.toFixed(1)}deg) translate3d(${(-slamPose.dir * 7).toFixed(
      1,
    )}px, 16px, -20px) scale(${(0.85 * sceneFitScale).toFixed(3)})`;
    cameraTransition = 'transform 280ms cubic-bezier(0.32, 0, 0.67, 0)';
  } else if (stage === 'shattered' || stage === 'zoom-in' || stage === 'preview-ready') {
    const restRotX = isMobileLandscape ? 10 : 16;
    const restY = isMobileLandscape ? 6 : 14;
    cameraTransform = `rotateX(${restRotX}deg) rotateY(${(-slamPose.dir * 1.8).toFixed(
      1,
    )}deg) rotateZ(${(slamPose.dir * 0.8).toFixed(1)}deg) translate3d(0, ${restY}px, 0px) scale(${effectiveTabletopScale.toFixed(
      3,
    )})`;
    cameraTransition =
      stage === 'shattered'
        ? 'transform 760ms cubic-bezier(0.16, 1, 0.3, 1)'
        : stage === 'preview-ready'
          ? 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)'
          : 'transform 500ms cubic-bezier(0.22, 1, 0.36, 1)';
  }

  // Randomized 3D card raise -> elevated apex -> randomized slam -> settle -> free 360° swipe drag
  let cardTransform = `translate3d(${slamPose.entryX.toFixed(1)}px, ${slamPose.entryY.toFixed(
    1,
  )}px, ${slamPose.entryZ.toFixed(1)}px) rotateX(${slamPose.entryRotX.toFixed(1)}deg) rotateY(${(
    (showBackFaceFlip ? 180 : 0) + slamPose.entryRotY
  ).toFixed(1)}deg) rotateZ(${slamPose.entryRotZ.toFixed(1)}deg) scale(1.04)`;
  let cardTransition = 'none';

  const dragDist = Math.hypot(dragOffset.x, dragOffset.y);

  if (stage === 'lift') {
    cardTransform = `translate3d(${slamPose.liftX.toFixed(1)}px, ${slamPose.liftY.toFixed(
      1,
    )}px, ${slamPose.liftZ.toFixed(1)}px) rotateX(${slamPose.liftRotX.toFixed(
      1,
    )}deg) rotateY(${slamPose.liftRotY.toFixed(1)}deg) rotateZ(${slamPose.liftRotZ.toFixed(
      1,
    )}deg) scale(1.05)`;
    cardTransition = 'transform 940ms cubic-bezier(0.22, 1, 0.36, 1)';
  } else if (stage === 'morph-hold') {
    cardTransform = `translate3d(${slamPose.apexX.toFixed(1)}px, ${slamPose.apexY.toFixed(
      1,
    )}px, ${slamPose.apexZ.toFixed(1)}px) rotateX(${slamPose.apexRotX.toFixed(
      1,
    )}deg) rotateY(${slamPose.apexRotY.toFixed(1)}deg) rotateZ(${slamPose.apexRotZ.toFixed(
      1,
    )}deg) scale(1.07)`;
    cardTransition = 'transform 500ms cubic-bezier(0.22, 1, 0.36, 1)';
  } else if (stage === 'slam-impact' || stage === 'shattered') {
    cardTransform = `translate3d(0, -10px, 6px) rotateX(${slamPose.impactRotX.toFixed(
      1,
    )}deg) rotateY(${slamPose.impactRotY.toFixed(1)}deg) rotateZ(${slamPose.impactRotZ.toFixed(
      1,
    )}deg) scale(0.90)`;
    cardTransition = 'transform 240ms cubic-bezier(0.55, 0.02, 0.96, 0.42)';
  } else if (stage === 'zoom-in') {
    cardTransform = `translate3d(0, -10px, 6px) rotateX(0deg) rotateY(0deg) rotateZ(${slamPose.restRotZ.toFixed(
      1,
    )}deg) scale(1)`;
    cardTransition = 'transform 500ms cubic-bezier(0.22, 1, 0.36, 1)';
  } else if (stage === 'preview-ready') {
    if (leaving) {
      const flingRotX = clamp(-launchVec.uy * 28, -32, 32);
      const flingRotY = clamp(launchVec.ux * 28, -32, 32);
      const flingRotZ = clamp(launchVec.ux * 22, -24, 24);
      cardTransform = `translate3d(${launchVec.x.toFixed(1)}px, ${launchVec.y.toFixed(
        1,
      )}px, 145px) rotateX(${flingRotX.toFixed(1)}deg) rotateY(${flingRotY.toFixed(
        1,
      )}deg) rotateZ(${flingRotZ.toFixed(1)}deg) scale(0.84)`;
      cardTransition = `transform ${SWIPE_FLING_MS}ms cubic-bezier(0.16, 1, 0.3, 1)`;
    } else if (isDragging) {
      const liftZ = 7 + clamp(dragDist * 0.24, 0, 34);
      const tiltX = clamp(-dragOffset.y * 0.075, -22, 22);
      const tiltY = clamp(dragOffset.x * 0.085, -24, 24);
      const tiltZ = -0.8 + clamp(dragOffset.x * 0.045, -16, 16);
      const dragScale = clamp(1 - dragDist * 0.00035, 0.92, 1.02);
      cardTransform = `translate3d(${dragOffset.x.toFixed(1)}px, ${(-10 + dragOffset.y).toFixed(
        1,
      )}px, ${liftZ.toFixed(1)}px) rotateX(${tiltX.toFixed(1)}deg) rotateY(${tiltY.toFixed(
        1,
      )}deg) rotateZ(${tiltZ.toFixed(1)}deg) scale(${dragScale.toFixed(3)})`;
      cardTransition = 'none';
    } else {
      cardTransform = `translate3d(0px, -10px, 7px) rotateX(0deg) rotateY(0deg) rotateZ(${slamPose.restRotZ.toFixed(
        1,
      )}deg) scale(1)`;
      cardTransition = 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)';
    }
  }

  const shadowTransform =
    stage === 'entry'
      ? 'translate3d(-24px, 54px, -12px) scale(0.88)'
      : stage === 'lift' || stage === 'morph-hold'
        ? 'translate3d(-12px, 34px, -12px) scale(0.90)'
        : stage === 'preview-ready' && leaving
          ? `translate3d(${(launchVec.x * 0.85).toFixed(1)}px, ${(launchVec.y * 0.85).toFixed(
              1,
            )}px, -12px) scale(0.92)`
          : stage === 'preview-ready' && isDragging
            ? `translate3d(${(dragOffset.x * 0.82).toFixed(1)}px, ${(-4 + dragOffset.y * 0.82).toFixed(
                1,
              )}px, -12px) scale(${clamp(0.98 - dragDist * 0.0005, 0.86, 0.98).toFixed(3)})`
            : 'translate3d(0px, -4px, -12px) scale(0.98)';
  const shadowOpacity =
    stage === 'shattered' || leaving
      ? 0
      : stage === 'entry' || stage === 'lift' || stage === 'morph-hold'
        ? isStatic
          ? 0.34
          : 0.56
        : isDragging
          ? clamp((isStatic ? 0.28 : 0.44) - dragDist * 0.0014, 0.1, 0.44)
          : isStatic
            ? 0.28
            : 0.44;

  const deckBackBg = isStatic ? 'bg-[#fdf8ea]' : 'bg-[#16110d]';
  const deckHeaderBg = isStatic ? 'bg-[#201710]' : 'bg-[#201710]';

  const casterWaitLabel = (waitingForCasterName || data.casterName || 'Caster').toUpperCase();
  const statusLabel = leaving
    ? 'UNLEASHING…'
    : !isUnlocked
      ? `LOCKED · ${displaySecondsLeft}S`
      : canDismiss
        ? `SWIPE ANY DIRECTION · ${autoSkipSecLeft}S`
        : `WAITING FOR ${casterWaitLabel} · ${autoSkipSecLeft}S`;

  return (
    <div
      key={data.id}
      role="dialog"
      aria-modal="true"
      aria-label={`Playing Card: ${data.spellName}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointerDrag(e, false)}
      onPointerCancel={(e) => finishPointerDrag(e, true)}
      className={`fixed top-0 left-0 right-0 w-full z-50 flex items-center justify-center overflow-hidden p-2 sm:p-3 select-none touch-none ${
        canSwipeNow
          ? isDragging
            ? 'cursor-grabbing'
            : 'cursor-grab'
          : 'cursor-default'
      }`}
      style={{ perspective: '920px', height: 'var(--app-h, 100%)' }}
    >
      {/* Base Tabletop Backdrop: Illuminated Parchment Desk for Static Spells, Candlelit Espresso Velvet for Projectile Spells */}
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-200 ease-out"
        style={{
          opacity: leaving ? 0 : 1,
          background: isStatic
            ? `repeating-linear-gradient(90deg, rgba(139,114,87,0.08) 0px, rgba(139,114,87,0.08) 2px, transparent 2px, transparent 56px), repeating-linear-gradient(0deg, rgba(139,114,87,0.07) 0px, rgba(139,114,87,0.07) 2px, transparent 2px, transparent 56px), radial-gradient(circle at 50% 42%, #fbf4e4 0%, #efe0c2 56%, #d9c095 100%)`
            : isCrimsonCaster
              ? 'repeating-linear-gradient(90deg, rgba(244,209,139,0.025) 0px, rgba(244,209,139,0.025) 2px, transparent 2px, transparent 74px), radial-gradient(circle at 50% 44%, #361b17 0%, #1d120d 62%, #0d0805 100%)'
              : 'repeating-linear-gradient(90deg, rgba(244,209,139,0.025) 0px, rgba(244,209,139,0.025) 2px, transparent 2px, transparent 74px), radial-gradient(circle at 50% 44%, #172034 0%, #14100c 62%, #0d0805 100%)',
        }}
      />

      {/* Cinematic Border-to-Inward Elemental Backdrop (sits cleanly behind the opaque Card Stand!) */}
      {!leaving && elementFillProgress > 0.01 && (
        <ElementalBorderBackdrop
          element={data.element}
          progress={elementFillProgress}
          isUnlocked={isUnlocked}
          isStatic={isStatic}
          compact={isMobileLandscape}
        />
      )}

      {/* Subtle Hairline Lock Timer & Quiet Readout */}
      {showTableStatusTrack && !leaving && (
        <div
          aria-live="off"
          className="pointer-events-none fixed top-0 inset-x-0 z-30 flex flex-col items-center"
        >
          {/* Ultra-thin top-edge progress filament */}
          <div
            className={`w-full h-[2.5px] transition-opacity duration-500 ${
              isStatic ? 'bg-[#8b7257]/20' : 'bg-[#fbf4e4]/12'
            }`}
            style={{ opacity: isUnlocked ? 0.55 : 0.85 }}
          >
            <div
              className="h-full mx-auto transition-[width] duration-200 ease-linear"
              style={{
                width: `${isUnlocked ? autoSkipProgressPct : timeProgressPct}%`,
                background: isUnlocked
                  ? isStatic
                    ? vis.primaryColor
                    : '#f4d18b'
                  : `linear-gradient(90deg, ${vis.primaryColor}, ${vis.secondaryColor})`,
                boxShadow: `0 0 8px ${isUnlocked ? '#f4d18b' : vis.secondaryColor}`,
              }}
            />
          </div>

          {/* Whisper-quiet minimal timer readout */}
          <div
            className={`mt-1.5 mland:mt-1 flex items-center gap-1.5 transition-opacity duration-300 ${
              isStatic ? 'text-[#1f150d]/65' : 'text-[#fbf4e4]/65'
            }`}
            style={{
              opacity: isUnlocked ? 0.65 : 0.75,
              textShadow: isStatic ? '0 1px 2px rgba(251,244,228,0.85)' : '0 1px 4px rgba(13,8,5,0.85)',
            }}
          >
            <span
              className={`inline-block w-1.5 h-1.5 ${isUnlocked ? 'animate-pulse' : ''}`}
              style={{
                backgroundColor: isUnlocked
                  ? isStatic
                    ? '#15803d'
                    : '#86efac'
                  : vis.secondaryColor,
              }}
            />
            <span className="font-px text-[6.5px] mland:text-[6px] tracking-widest tabular-nums">
              {isUnlocked ? `READY · ${autoSkipSecLeft}s` : `${(localRemainingMs / 1000).toFixed(1)}s`}
            </span>
          </div>
        </div>
      )}

      {/* Tabletop Shake Wrapper */}
      <div
        key={`shake-${impactShakeKey}`}
        className={`pointer-events-none relative z-10 flex items-center justify-center w-full h-full ${
          impactShakeKey > 0 ? 'animate-table-slam-shake' : ''
        }`}
        style={{ transformStyle: 'preserve-3d' }}
      >
        {/* 3D Camera Rig */}
        <div
          className="relative flex items-center justify-center"
          style={{
            transformStyle: 'preserve-3d',
            transform: cameraTransform,
            transition: cameraTransition,
            willChange: 'transform',
          }}
        >
          {/* Opaque Card Stand / Duel Playmat (fixed intrinsic tall-card aspect ratio scaled uniformly by sceneFitScale) */}
          <div
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[392px] h-[618px] rounded-[22px] border-[4px]"
            style={{
              transform: 'translateZ(-16px)',
              borderColor: isStatic
                ? vis.primaryColor
                : isCrimsonCaster
                  ? '#b91c1c'
                  : '#1d4ed8',
              background: isStatic
                ? 'linear-gradient(180deg, #fdf8ea 0%, #efe0c2 62%, #e5d2af 100%)'
                : isCrimsonCaster
                  ? 'linear-gradient(180deg, #2b1812 0%, #18100b 100%)'
                  : 'linear-gradient(180deg, #161e2f 0%, #12100d 100%)',
              boxShadow: isUnlocked
                ? `0 0 0 4px #0d0805, 0 12px 0 #0d0805, 0 0 28px ${vis.secondaryColor}`
                : '0 0 0 4px #0d0805, 0 12px 0 #0d0805',
            }}
          >
            <div
              className="pointer-events-none absolute inset-3 rounded-[14px] border-2 border-dashed"
              style={{
                borderColor: isStatic
                  ? `color-mix(in srgb, ${vis.primaryColor} 38%, #8b7257)`
                  : 'rgba(244,209,139,0.28)',
              }}
            />
            <div
              className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 font-px text-[7px] tracking-widest whitespace-nowrap"
              style={{
                color: isStatic ? vis.primaryColor : 'rgba(244,209,139,0.58)',
              }}
            >
              {isStatic
                ? isCrimsonCaster
                  ? 'P1 STATIC STAND'
                  : 'P2 STATIC STAND'
                : isCrimsonCaster
                  ? 'P1 CARD STAND'
                  : 'P2 CARD STAND'}
            </div>

            {/* Subtle 4-way directional swipe indicators around the stand edges once unlocked */}
            {showSwipeCues && (
              <>
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute top-7 left-1/2 -translate-x-1/2 font-px text-[10px] animate-pulse ${
                    isStatic ? 'text-[#5a422d]/65' : 'text-[#f4d18b]/60'
                  }`}
                >
                  ▲
                </div>
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute bottom-12 left-1/2 -translate-x-1/2 font-px text-[10px] animate-pulse ${
                    isStatic ? 'text-[#5a422d]/65' : 'text-[#f4d18b]/60'
                  }`}
                >
                  ▼
                </div>
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 font-px text-[10px] animate-pulse ${
                    isStatic ? 'text-[#5a422d]/65' : 'text-[#f4d18b]/60'
                  }`}
                >
                  ◄
                </div>
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-px text-[10px] animate-pulse ${
                    isStatic ? 'text-[#5a422d]/65' : 'text-[#f4d18b]/60'
                  }`}
                >
                  ►
                </div>
              </>
            )}

            {/* Status Readout etched onto the bottom of the Card Stand */}
            <div
              className="pointer-events-none absolute bottom-3.5 inset-x-5 flex flex-col items-center gap-1 transition-opacity duration-250"
              style={{ opacity: showTableStatusTrack ? 1 : 0 }}
            >
              {isUnlocked && (
                <div
                  className="h-[3px] w-24 rounded-full animate-pulse"
                  style={{ backgroundColor: isStatic ? vis.primaryColor : '#f4d18b' }}
                />
              )}
              <div
                className="font-px text-[7px] sm:text-[7.5px] tracking-wider text-center whitespace-nowrap tabular-nums"
                style={{
                  color: isStatic
                    ? leaving || isUnlocked
                      ? '#15803d'
                      : vis.primaryColor
                    : leaving || isUnlocked
                      ? '#86efac'
                      : '#f4d18b',
                }}
              >
                {statusLabel}
              </div>
            </div>
          </div>

          {/* 3D Stacked Spell Deck Prop to the right of the Card Stand */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 left-[calc(50%+158px)] sm:left-[calc(50%+228px)] scale-[0.72] sm:scale-100 origin-left"
            style={{
              transform: 'translateZ(-10px) rotateZ(6deg)',
            }}
          >
            {[0, 1, 2, 3].map((layer) => (
              <div
                key={layer}
                className={`absolute top-0 left-0 w-[112px] h-[158px] border-[3px] border-[#120b06] overflow-hidden ${deckBackBg}`}
                style={{
                  transform: `translate(${-layer * 3}px, ${-layer * 4}px)`,
                  boxShadow: layer === 0 ? '6px 8px 0 #0d0805' : undefined,
                }}
              >
                <div
                  className={`h-5 w-full border-b-2 border-[#120b06] ${deckHeaderBg}`}
                  style={isStatic ? { backgroundColor: vis.primaryColor } : undefined}
                />
                {layer === 3 && (
                  <div className="p-2 h-[calc(100%-20px)] flex flex-col items-center justify-center gap-1.5">
                    <div
                      className={`w-10 h-10 border-2 flex items-center justify-center ${
                        isStatic ? 'border-[#8b7257] bg-[#faf3e2]' : 'border-[#c6984b] bg-[#201710]'
                      }`}
                    >
                      <WizardSprite playerIndex={data.casterSeat ?? 0} className="w-7 h-9" />
                    </div>
                    <div
                      className={`font-px text-[6px] text-center leading-tight ${
                        isStatic ? 'text-[#1f150d]' : 'text-[#f4d18b]'
                      }`}
                    >
                      {isStatic ? (
                        <>
                          STATIC
                          <br />
                          WARD
                        </>
                      ) : (
                        <>
                          SPELL
                          <br />
                          DECK
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
            <div className="w-[112px] h-[158px]" />
          </div>

          {/* Pre-feathered Contact Shadow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-2 rounded-[14px]"
            style={{
              background:
                'radial-gradient(ellipse at center, rgba(13,8,5,0.78) 0%, rgba(13,8,5,0.36) 55%, transparent 78%)',
              transform: shadowTransform,
              opacity: shadowOpacity,
              transition: isDragging
                ? 'none'
                : stage === 'slam-impact'
                  ? 'transform 240ms cubic-bezier(0.55, 0.02, 0.96, 0.42), opacity 160ms ease-out'
                  : `transform ${SWIPE_FLING_MS}ms cubic-bezier(0.16, 1, 0.3, 1), opacity 200ms ease-out`,
              willChange: 'transform, opacity',
            }}
          />

          {/* Expanding Pixel Shockwave Ring + Radiating Impact Burst Lines on Slam */}
          {showImpactBurst && (
            <>
              <div
                aria-hidden="true"
                className="animate-table-shockwave-ring pointer-events-none absolute -inset-4 border-[5px]"
                style={{
                  transform: 'translateZ(-4px)',
                  borderColor: isStatic ? accentColor : '#fbf4e4',
                  boxShadow: `0 0 0 3px ${isStatic ? '#1f150d' : accentColor}`,
                }}
              />
              <svg
                aria-hidden="true"
                viewBox="-40 -40 280 360"
                className="animate-table-burst-rays pointer-events-none absolute -inset-12 w-[calc(100%+96px)] h-[calc(100%+96px)] z-10 overflow-visible"
                style={{ transform: 'translateZ(-2px)' }}
              >
                {BURST_RAYS.map((ray, idx) => (
                  <line
                    key={idx}
                    x1={ray.x1}
                    y1={ray.y1}
                    x2={ray.x2}
                    y2={ray.y2}
                    stroke={
                      isStatic
                        ? idx % 2 === 0
                          ? accentColor
                          : '#1f150d'
                        : idx % 3 === 0
                          ? accentColor
                          : '#fbf4e4'
                    }
                    strokeWidth={ray.width}
                    strokeLinecap="square"
                  />
                ))}
              </svg>
            </>
          )}

          {/* Physical Spell Card lying on the Tabletop */}
          <div
            className="relative"
            style={{
              transformStyle: 'preserve-3d',
              transform: cardTransform,
              transition: cardTransition,
              willChange: 'transform',
            }}
          >
            {/* Front Face: Normal Draft Card stays centered while Preview Card halves slide in from BOTH left & right sides to meet cleanly in the middle */}
            <div
              className={`relative ${showNormalDraftOverlay ? 'overflow-hidden' : ''}`}
              style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}
            >
              {/* Base layout-sizing unified Preview Card (invisible during the split slide morph so card dimensions never jump on slam!) */}
              <PhenoPreviewCard
                data={data}
                tabletopMode
                elementLit={hasLanded}
                showFooter={false}
                showProgressBar={false}
                style={{ opacity: stage === 'shattered' || showNormalDraftOverlay ? 0 : 1 }}
              />

              {/* Stationary Normal Drafting Card + Two-Sided Inward Sliding Preview Card Halves */}
              {showNormalDraftOverlay && (
                <>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-10"
                  >
                    <NormalDraftCardFace
                      data={data}
                      tabletopMode
                      elementLit={false}
                      className="h-full"
                    />
                  </div>

                  {/* Left Half of Preview Card sliding inward from the left edge */}
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-0 z-20 ${
                      isSideSlideMorphing ? 'animate-card-preview-slide-from-left' : ''
                    }`}
                    style={{
                      clipPath: 'inset(0 49.6% 0 0)',
                      transform: isSideSlideMorphing ? undefined : 'translate3d(-52%, 0, 0)',
                      willChange: 'transform',
                    }}
                  >
                    <PhenoPreviewCard
                      data={data}
                      tabletopMode
                      elementLit={hasLanded}
                      showFooter={false}
                      showProgressBar={false}
                    />
                  </div>

                  {/* Right Half of Preview Card sliding inward from the right edge */}
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-0 z-20 ${
                      isSideSlideMorphing ? 'animate-card-preview-slide-from-right' : ''
                    }`}
                    style={{
                      clipPath: 'inset(0 0 0 49.6%)',
                      transform: isSideSlideMorphing ? undefined : 'translate3d(52%, 0, 0)',
                      willChange: 'transform',
                    }}
                  >
                    <PhenoPreviewCard
                      data={data}
                      tabletopMode
                      elementLit={hasLanded}
                      showFooter={false}
                      showProgressBar={false}
                    />
                  </div>
                </>
              )}
            </div>

            {/* Static 3D Back Face for Online Opponent Unseal Flip */}
            {isSealedBack && (
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 p-[3px] flex flex-col overflow-hidden ${
                  isStatic
                    ? 'bg-[#fdf8ea] text-[#1f150d]'
                    : `${deckBackBg} text-[#fbf4e4]`
                }`}
                style={{
                  clipPath: PIXEL_CARD_CLIP_PATH,
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                  transform: 'rotateY(180deg)',
                }}
              >
                <PixelCardRingOverlay
                  outerColor="#120b06"
                  midColor="#c6984b"
                  innerColor={
                    isStatic
                      ? '#6c5136'
                      : `color-mix(in srgb, ${vis.primaryColor} 58%, #18110c)`
                  }
                  pipColor="#f4d18b"
                />
                <div
                  className={`relative z-10 px-3 py-2.5 flex items-center justify-between border-b-[2px] border-[#120b06] ${deckHeaderBg}`}
                  style={{
                    backgroundColor: `color-mix(in srgb, ${vis.primaryColor} ${isStatic ? 92 : 42}%, #16110d)`,
                    color: '#fbf4e4',
                  }}
                >
                  <span className="font-px text-[8.5px] text-[#fbf4e4] truncate">
                    {data.casterName}&apos;s CARD
                  </span>
                  <span className="font-px text-[7.5px] text-[#f4d18b]">
                    {data.isCounter ? 'COUNTER' : isStatic ? 'STATIC' : 'SEALED'}
                  </span>
                </div>
                <div className="relative z-10 flex-1 flex flex-col items-center justify-center gap-3 p-4">
                  <div
                    className={`w-16 h-16 border-[3px] flex items-center justify-center ${
                      isStatic
                        ? 'border-[#8b7257] bg-[#faf3e2]'
                        : `border-[#c6984b] ${deckHeaderBg}`
                    }`}
                  >
                    <WizardSprite playerIndex={data.casterSeat ?? 0} className="w-10 h-14" />
                  </div>
                  <div
                    className={`font-px text-[11px] tracking-wider ${
                      isStatic ? 'text-[#1f150d]' : 'text-[#f4d18b]'
                    }`}
                  >
                    GLYPH MANIA
                  </div>
                </div>
              </div>
            )}

            {/* Tabletop Radial Stepped Multi-Shard Shatter Burst (when stability roll fails) */}
            {stage === 'shattered' && <CardShatterBurst data={data} isStatic={isStatic} />}
          </div>
        </div>
      </div>
    </div>
  );
};
