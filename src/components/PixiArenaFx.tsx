import React, { useEffect, useRef } from 'react';
import { Application, BlurFilter, Graphics, TextureStyle } from 'pixi.js';
import {
  ARENA_LAUNCH_MS,
  ARENA_RESUME_MS,
  ARENA_SLOWMO_START_U,
  evalCompressArcOffset,
  evalLaunchFlightU,
  evalResumeFlightU,
  evalSlowMoFlightU,
  getClashRunwayPoints,
  getDefaultMageWorldX,
  getSpellRunwayPoints,
  getWallWorldX,
  type ArenaCameraState,
} from '../engine/arenaRunway';
import type {
  ElementId,
  FormKey,
  WizardReactionState,
} from '../engine/types';
import type {
  ArenaActionVisual,
  ArenaClashVisual,
  ArenaFighterState,
} from './ArenaScene';
import type { ReactionSlowMoState } from './SpellStudioArenaLayer';

interface PixiArenaFxProps {
  active: boolean;
  fighters: [ArenaFighterState, ArenaFighterState];
  activePlayer: 0 | 1;
  actionVisual: ArenaActionVisual | null;
  clashVisual: ArenaClashVisual | null;
  reactionSlowMo?: ReactionSlowMoState;
  hideCharacters: boolean;
  wizardReactions: [WizardReactionState, WizardReactionState];
  mageLRef: React.RefObject<HTMLDivElement | null>;
  mageRRef: React.RefObject<HTMLDivElement | null>;
  cameraRef: React.RefObject<ArenaCameraState>;
  /** When false, 3D SpellStudioArenaLayer renders spells/walls/summons while Pixi retains ground shadows, bursts & character status FX. */
  renderSpells?: boolean;
}

type ParticleLayer = 'back' | 'front';
type ParticleKind = 'spark' | 'smoke' | 'ember' | 'shard' | 'blade' | 'droplet' | 'dust';

interface PixelParticle {
  layer: ParticleLayer;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  drag: number;
  life: number;
  age: number;
  size: number;
  w: number;
  h: number;
  ramp: number[];
  ink: number;
  outline: boolean;
  glowCore: boolean;
  shrink: boolean;
}

interface ElementPixelPalette {
  ink: number;
  shadow: number;
  mid: number;
  bright: number;
  core: number;
  smoke: number;
  sparkRamp: number[];
  smokeRamp: number[];
  shardRamp: number[];
}

const snap = (v: number) => Math.round(v / 4) * 4;
const snap2 = (v: number) => Math.round(v / 2) * 2;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
const stepClock = (now: number, fps = 12) => Math.floor((now * fps) / 1000);
const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const easeInCubic = (t: number) => t * t * t;
const easeOutQuad = (t: number) => 1 - (1 - t) * (1 - t);

function hexToNum(hex: string): number {
  const clean = hex.replace('#', '');
  const parsed = Number.parseInt(clean, 16);
  return Number.isNaN(parsed) ? 0x111111 : parsed;
}

const INK = 0x111111;
const WHITE = 0xffffff;
const GOLD_CORE = 0xfffbeb;
const GOLD_LIGHT = 0xfde047;
const GOLD_MID = 0xf59e0b;
const GOLD_DEEP = 0xb45309;

/**
 * Custom hue-shifted 6-stop pixel-art palettes per element.
 * Shadows shift cooler/deeper and highlights shift warmer/brighter so every
 * silhouette reads crisply against the light retro arena without heavy blur.
 */
const ELEMENT_PALETTES: Record<ElementId, ElementPixelPalette> = {
  FIRE: {
    ink: 0x1f0a1d,     // Deep plum-soot outline
    shadow: 0x991b1b,  // Rich crimson trough
    mid: 0xdc2626,     // Scarlet body
    bright: 0xf97316,  // Hot orange highlight
    core: 0xfde047,    // Solar gold inner core
    smoke: 0x57534e,   // Charcoal rising soot
    sparkRamp: [0xfffbeb, 0xfde047, 0xf97316, 0xdc2626, 0x991b1b],
    smokeRamp: [0x78716c, 0x57534e, 0x292524],
    shardRamp: [0xfde047, 0xf97316, 0xdc2626, 0x7f1d1d],
  },
  WATER: {
    ink: 0x0f172a,     // Abyssal navy outline
    shadow: 0x1e3a8a,  // Deep sapphire trough
    mid: 0x0284c7,     // Teal-shifted cerulean body
    bright: 0x38bdf8,  // Crisp aqua crest
    core: 0xe0f2fe,    // Seafoam specular highlight
    smoke: 0x93c5fd,   // Cool spray mist
    sparkRamp: [0xf0f9ff, 0xbae6fd, 0x38bdf8, 0x0284c7, 0x1e3a8a],
    smokeRamp: [0xe0f2fe, 0x93c5fd, 0x60a5fa],
    shardRamp: [0xe0f2fe, 0x38bdf8, 0x0284c7, 0x1d4ed8],
  },
  EARTH: {
    ink: 0x1c1917,     // Basalt charcoal outline
    shadow: 0x5c3415,  // Deep umber shadow
    mid: 0x92400e,     // Terracotta stone body
    bright: 0xd97706,  // Ochre mineral rim
    core: 0xfbbf24,    // Warm amber fissure highlight
    smoke: 0xa8a29e,   // Kicked-up stone dust
    sparkRamp: [0xfef3c7, 0xfbbf24, 0xd97706, 0x92400e, 0x5c3415],
    smokeRamp: [0xe7e5e4, 0xa8a29e, 0x78716c],
    shardRamp: [0xd6d3d1, 0xd97706, 0x92400e, 0x5c3415],
  },
  AIR: {
    ink: 0x0f172a,     // Storm-navy outline
    shadow: 0x334155,  // Storm-slate trough
    mid: 0x0e7490,     // Cool wind-teal depth (reads cleanly on white arena)
    bright: 0x67e8f9,  // Crisp ice-cyan highlight
    core: 0xf8fafc,    // Razor-white leading wind edge
    smoke: 0x94a3b8,   // Ground grit dust
    sparkRamp: [0xffffff, 0xf8fafc, 0x67e8f9, 0x0e7490, 0x334155],
    smokeRamp: [0xe2e8f0, 0x94a3b8, 0x64748b],
    shardRamp: [0xf8fafc, 0x67e8f9, 0x0e7490, 0x334155],
  },
  LIGHTNING: {
    ink: 0x0a1a4a,     // Deep cobalt shadow outline
    shadow: 0x0f2d7a,  // Rich cobalt crystal trough
    mid: 0x2563eb,     // Vibrant electric-blue crystalline body
    bright: 0x38bdf8,  // Luminous cyan-blue beveled highlight
    core: 0xf8fdff,    // Brilliant white-cyan incandescent core
    smoke: 0xbae6fd,   // Soft icy-cyan scatter bloom
    sparkRamp: [0xffffff, 0xf8fdff, 0x7dd3fc, 0x2563eb, 0x0f2d7a],
    smokeRamp: [0xe0f2fe, 0xbae6fd, 0x7dd3fc],
    shardRamp: [0xf8fdff, 0x7dd3fc, 0x2563eb, 0x0f2d7a],
  },
};

export const PixiArenaFx: React.FC<PixiArenaFxProps> = ({
  active,
  fighters,
  activePlayer,
  actionVisual,
  clashVisual,
  reactionSlowMo,
  hideCharacters,
  wizardReactions,
  mageLRef,
  mageRRef,
  cameraRef,
  renderSpells = true,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const appRef = useRef<Application | null>(null);
  const particlesRef = useRef<PixelParticle[]>([]);

  const activeRef = useRef(active);
  activeRef.current = active;
  const fightersRef = useRef(fighters);
  fightersRef.current = fighters;
  const activePlayerRef = useRef(activePlayer);
  activePlayerRef.current = activePlayer;
  const actionRef = useRef(actionVisual);
  actionRef.current = actionVisual;
  const clashRef = useRef(clashVisual);
  clashRef.current = clashVisual;
  const reactionSlowMoRef = useRef<ReactionSlowMoState | undefined>(reactionSlowMo);
  reactionSlowMoRef.current = reactionSlowMo;
  const hideCharsRef = useRef(hideCharacters);
  hideCharsRef.current = hideCharacters;
  const reactionsRef = useRef(wizardReactions);
  reactionsRef.current = wizardReactions;
  const renderSpellsRef = useRef(renderSpells);
  renderSpellsRef.current = renderSpells;

  const lastActionKeyRef = useRef('');
  const lastClashKeyRef = useRef('');
  const spawnStartRef = useRef(performance.now());
  const flightStartRef = useRef(performance.now());
  const hoverStartRef = useRef(performance.now());
  const resumeStartRef = useRef(performance.now());
  const currentFlightURef = useRef(0);
  const resumeStartURef = useRef(ARENA_SLOWMO_START_U);
  const stage2StartRef = useRef(performance.now());
  const impactStartRef = useRef(performance.now());
  const clashPhaseStartRef = useRef(performance.now());

  // Emit layered clash particle bursts on clash phase transitions
  useEffect(() => {
    const key = clashVisual ? `${clashVisual.id}-${clashVisual.phase}` : '';
    if (key === lastClashKeyRef.current) return;
    lastClashKeyRef.current = key;
    clashPhaseStartRef.current = performance.now();

    if (!clashVisual || !hostRef.current) return;
    const rect = hostRef.current.getBoundingClientRect();
    const fw = Math.max(1, rect.width);
    const fh = Math.max(1, rect.height);
    const groundY = fh * 0.62;
    const midY = fh * 0.44;
    const { incoming, counter, resolution } = clashVisual;
    const cam = cameraRef.current;
    const p0X = cam?.p0WorldX ?? getDefaultMageWorldX(0, fw);
    const p1X = cam?.p1WorldX ?? getDefaultMageWorldX(1, fw);
    const clPts = getClashRunwayPoints(
      incoming.casterId,
      incoming.mode,
      counter.casterId,
      counter.mode,
      fw,
      p0X,
      p1X,
      hideCharsRef.current,
    );
    const { incDir, ctrStartX, ctrWallX, clashX } = clPts;
    const incIsWallEv = incoming.mode === 'STATIONARY';
    const ctrIsWallEv = counter.mode === 'STATIONARY';
    const hasAirOrbEv =
      !incIsWallEv &&
      !ctrIsWallEv &&
      (incoming.stage1Form === 'compress' || counter.stage1Form === 'compress');
    const clashY =
      incIsWallEv || ctrIsWallEv ? groundY - 72 : hasAirOrbEv ? midY - 76 : midY;

    const incPal = ELEMENT_PALETTES[incoming.element];
    const ctrPal = ELEMENT_PALETTES[counter.element];

    const emitLayeredBurst = (
      x: number,
      y: number,
      palA: ElementPixelPalette,
      palB: ElementPixelPalette,
      count: number,
      speedMax = 9.0,
      surgeGold = false,
    ) => {
      // Back-layer smoke/dust puffs
      const smokeCount = Math.round(count * 0.35);
      for (let i = 0; i < smokeCount; i++) {
        const ang = rnd(0, Math.PI * 2);
        const spd = rnd(1.0, speedMax * 0.45);
        const pal = i % 2 === 0 ? palA : palB;
        particlesRef.current.push({
          layer: 'back',
          kind: 'smoke',
          x: x + rnd(-10, 10),
          y: y + rnd(-10, 10),
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 0.6,
          g: -0.02,
          drag: 0.91,
          life: rnd(420, 760),
          age: 0,
          size: pick([8, 12]),
          w: 0,
          h: 0,
          ramp: pal.smokeRamp,
          ink: pal.ink,
          outline: false,
          glowCore: false,
          shrink: true,
        });
      }

      // Front-layer crisp sparks & directional shards
      for (let i = 0; i < count; i++) {
        const ang = rnd(0, Math.PI * 2);
        const spd = rnd(2.4, speedMax);
        const pal = i % 2 === 0 ? palA : palB;
        const isBlade = i % 4 === 0;
        particlesRef.current.push({
          layer: 'front',
          kind: isBlade ? 'blade' : 'spark',
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          g: 0.06,
          drag: 0.94,
          life: rnd(300, 680),
          age: 0,
          size: pick([4, 8]),
          w: isBlade ? 12 : 0,
          h: isBlade ? 4 : 0,
          ramp: surgeGold
            ? [WHITE, GOLD_CORE, GOLD_LIGHT, GOLD_MID, GOLD_DEEP]
            : pal.sparkRamp,
          ink: pal.ink,
          outline: true,
          glowCore: i % 3 === 0,
          shrink: true,
        });
      }
    };

    if (clashVisual.phase === 'counter-manifest') {
      const ctrX = counter.mode === 'STATIONARY' ? ctrWallX : ctrStartX;
      emitLayeredBurst(ctrX, counter.mode === 'STATIONARY' ? groundY - 40 : midY, ctrPal, ctrPal, 22, 5.6);
    } else if (clashVisual.phase === 'clash-lock') {
      emitLayeredBurst(clashX, clashY, incPal, ctrPal, 46, 9.6);
    } else if (clashVisual.phase === 'resolve-nullify') {
      emitLayeredBurst(clashX, clashY, incPal, ctrPal, 54, 10.2);
    } else if (clashVisual.phase === 'resolve-breach') {
      const brokenPal = resolution.winnerSide === 'incoming' ? ctrPal : incPal;
      emitLayeredBurst(clashX, clashY, brokenPal, brokenPal, 48, 11.0);
      // Heavy shattering wall blocks flying away from the breached barrier
      const shatterDir = resolution.winnerSide === 'incoming' ? incDir : -incDir;
      for (let i = 0; i < 20; i++) {
        particlesRef.current.push({
          layer: 'front',
          kind: 'shard',
          x: clashX + rnd(-18, 18),
          y: groundY - rnd(16, 138),
          vx: shatterDir * rnd(3.2, 9.8) + rnd(-1.4, 1.4),
          vy: rnd(-6.6, -1.2),
          g: 0.28,
          drag: 0.96,
          life: rnd(480, 920),
          age: 0,
          size: pick([8, 12, 16]),
          w: pick([12, 16, 20]),
          h: pick([8, 12, 16]),
          ramp: brokenPal.shardRamp,
          ink: brokenPal.ink,
          outline: true,
          glowCore: i % 4 === 0,
          shrink: false,
        });
      }
    } else if (clashVisual.phase === 'resolve-surge') {
      const winPal = resolution.winnerSide === 'incoming' ? incPal : ctrPal;
      emitLayeredBurst(clashX, clashY, winPal, winPal, 64, 11.8, true);
    }
  }, [clashVisual, mageLRef, mageRRef, cameraRef]);

  // Emit layered action particle bursts on spell cast / impact transitions
  useEffect(() => {
    const key = actionVisual ? `${actionVisual.id}-${actionVisual.phase}` : '';
    if (key === lastActionKeyRef.current) return;
    lastActionKeyRef.current = key;

    if (!actionVisual || !hostRef.current) return;
    const hostRect = hostRef.current.getBoundingClientRect();
    const fw = Math.max(1, hostRect.width);
    const fh = Math.max(1, hostRect.height);
    const cam = cameraRef.current;
    const p0X = cam?.p0WorldX ?? getDefaultMageWorldX(0, fw);
    const p1X = cam?.p1WorldX ?? getDefaultMageWorldX(1, fw);

    const getMageY = (idx: 0 | 1, fy: number) => {
      const el = idx === 0 ? mageLRef.current : mageRRef.current;
      if (!el || el.offsetHeight <= 0) return fh * 0.5;
      const r = el.getBoundingClientRect();
      return r.top + r.height * fy - hostRect.top;
    };

    const spawnBurst = (
      x: number,
      y: number,
      element: ElementId,
      form: FormKey | 'base',
      countMult = 1,
    ) => {
      const pal = ELEMENT_PALETTES[element];
      const push = (o: Partial<PixelParticle>) => {
        particlesRef.current.push({
          layer: 'front',
          kind: 'spark',
          x,
          y,
          vx: 0,
          vy: 0,
          g: 0,
          drag: 0.95,
          life: 620,
          age: 0,
          size: 8,
          w: 0,
          h: 0,
          ramp: pal.sparkRamp,
          ink: pal.ink,
          outline: true,
          glowCore: false,
          shrink: true,
          ...o,
        });
      };

      // Back-layer atmospheric smoke / dust ring
      const backN = Math.round(14 * countMult);
      for (let i = 0; i < backN; i++) {
        const ang = (i / Math.max(1, backN)) * Math.PI * 2 + rnd(-0.2, 0.2);
        const spd = rnd(1.4, 3.8);
        push({
          layer: 'back',
          kind: element === 'EARTH' || element === 'AIR' ? 'dust' : 'smoke',
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 0.4,
          g: element === 'WATER' ? 0.1 : -0.02,
          drag: 0.91,
          life: rnd(380, 680),
          size: pick([8, 12]),
          ramp: pal.smokeRamp,
          outline: false,
          glowCore: false,
        });
      }

      // Front-layer form-typed crisp pixel bursts
      const n = Math.round(32 * countMult);
      for (let i = 0; i < n; i++) {
        if (form === 'dash' || form === 'base') {
          const dir = actionVisual.caster === 0 ? 1 : -1;
          push({
            kind: 'blade',
            vx: dir * rnd(4.5, 11.2) + rnd(-1.4, 1.4),
            vy: rnd(-3.4, 3.4),
            drag: 0.94,
            w: pick([12, 16]),
            h: 4,
            life: rnd(280, 560),
            glowCore: i % 3 === 0,
          });
        } else if (form === 'whirl') {
          const ang = (i / n) * Math.PI * 2 + rnd(-0.25, 0.25);
          const spd = rnd(3.0, 7.6);
          push({
            kind: element === 'WATER' ? 'droplet' : 'spark',
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            drag: 0.95,
            size: pick([4, 8]),
            life: rnd(420, 780),
            glowCore: i % 4 === 0,
          });
        } else if (form === 'condense') {
          const dir = actionVisual.caster === 0 ? 1 : -1;
          push({
            kind: 'blade',
            vx: dir * rnd(5.4, 12.2),
            vy: rnd(-1.4, 1.4),
            drag: 0.96,
            w: 16,
            h: 4,
            life: rnd(240, 480),
            glowCore: i % 2 === 0,
          });
        } else {
          // Compress: heavy radial shrapnel + embers
          const ang = rnd(0, Math.PI * 2);
          const spd = rnd(2.2, 9.6);
          push({
            kind: 'shard',
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 1.5,
            g: 0.24,
            drag: 0.95,
            size: pick([8, 12]),
            w: pick([8, 12]),
            h: pick([8, 12]),
            ramp: pal.shardRamp,
            life: rnd(440, 860),
            glowCore: i % 4 === 0,
          });
        }
      }
    };

    const pts = getSpellRunwayPoints(
      actionVisual.caster,
      actionVisual.target,
      actionVisual.mode,
      fw,
      p0X,
      p1X,
      hideCharsRef.current,
    );
    const targetY = getMageY(actionVisual.target, 0.54);
    const originY = actionVisual.mode === 'STATIONARY' ? fh * 0.62 - 64 : targetY;

    if (actionVisual.phase === 'spawning') {
      spawnStartRef.current = performance.now();
      currentFlightURef.current = 0;
      spawnBurst(pts.fromX, originY, actionVisual.element, actionVisual.stage1Form, 0.75);
    } else if (actionVisual.phase === 'launching') {
      flightStartRef.current = performance.now();
      currentFlightURef.current = 0;
      spawnBurst(pts.fromX, originY, actionVisual.element, actionVisual.stage1Form, 0.9);
    } else if (actionVisual.phase === 'hover') {
      hoverStartRef.current = performance.now();
    } else if (actionVisual.phase === 'resuming-impact') {
      resumeStartRef.current = performance.now();
      resumeStartURef.current = Math.max(
        ARENA_SLOWMO_START_U,
        Math.min(0.95, currentFlightURef.current || ARENA_SLOWMO_START_U),
      );
    } else if (actionVisual.phase === 'impact') {
      impactStartRef.current = performance.now();
      spawnBurst(
        pts.toX,
        targetY,
        actionVisual.element,
        actionVisual.stage1Form,
        actionVisual.surged ? 1.85 : 1.45,
      );
    } else if (actionVisual.phase === 'wave-sustain') {
      spawnBurst(pts.toX, targetY, actionVisual.element, 'whirl', 1.3);
    } else if (actionVisual.phase === 'stage2-approach') {
      stage2StartRef.current = performance.now();
      spawnBurst(
        pts.stage2StartX,
        getMageY(actionVisual.target, 0.56),
        actionVisual.element,
        actionVisual.stage2Form ?? actionVisual.stage1Form,
        0.72,
      );
    } else if (actionVisual.phase === 'stage2') {
      impactStartRef.current = performance.now();
      spawnBurst(
        pts.toX,
        targetY,
        actionVisual.element,
        actionVisual.stage2Form ?? actionVisual.stage1Form,
        actionVisual.surged ? 1.9 : 1.75,
      );
    } else if (actionVisual.phase === 'stationary-pulse') {
      spawnBurst(pts.fromX, fh * 0.62 - 64, actionVisual.element, actionVisual.stage1Form, 1.35);
    }
  }, [actionVisual, mageLRef, mageRRef, cameraRef]);

  // PixiJS v8 WebGL Renderer Lifecycle
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    TextureStyle.defaultOptions.scaleMode = 'nearest';
    const app = new Application();
    let destroyed = false;
    let initialized = false;

    const initPixi = async () => {
      try {
        await app.init({
          backgroundAlpha: 0,
          antialias: false,
          roundPixels: true,
          resolution: Math.min(window.devicePixelRatio || 1, 2),
          autoDensity: true,
          resizeTo: host,
        });
      } catch {
        return;
      }

      if (destroyed) {
        app.destroy(true, { children: true });
        return;
      }

      initialized = true;
      appRef.current = app;
      app.canvas.style.width = '100%';
      app.canvas.style.height = '100%';
      app.canvas.style.display = 'block';
      app.canvas.style.imageRendering = 'pixelated';
      host.appendChild(app.canvas);
      if (!activeRef.current) {
        app.ticker.stop();
      }

      const syncRendererSize = () => {
        if (destroyed || !initialized) return;
        const w = Math.max(1, Math.round(host.clientWidth));
        const h = Math.max(1, Math.round(host.clientHeight));
        if (app.renderer.width !== w || app.renderer.height !== h) {
          app.renderer.resize(w, h);
        }
      };
      const resizeObserver = new ResizeObserver(syncRendererSize);
      resizeObserver.observe(host);
      (app as unknown as { __gmResizeObserver?: ResizeObserver }).__gmResizeObserver =
        resizeObserver;

      // 4 depth-ordered pixel-art layers (tamed tight core bloom so crisp pixels stay hero!)
      const backCrispG = new Graphics(); // Ground dithered shadows, dust wakes, back smoke & eddies
      const coreBloomG = new Graphics(); // Tight subtle additive rim strictly on luminous cores
      coreBloomG.blendMode = 'add';
      coreBloomG.filters = [new BlurFilter({ strength: 4, quality: 2 })];
      const midCrispG = new Graphics(); // Phenomena, walls, summon circles, shockwaves
      const frontCrispG = new Graphics(); // Front status overlays, flame tongues, gale blades, sparks

      app.stage.addChild(backCrispG, coreBloomG, midCrispG, frontCrispG);

      const getAnchor = (idx: 0 | 1, fx: number, fy: number) => {
        const el = idx === 0 ? mageLRef.current : mageRRef.current;
        const c = host.getBoundingClientRect();
        if (!el) return { x: c.width * (idx === 0 ? 0.14 : 0.86), y: c.height * 0.52 };
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width * fx - c.left, y: r.top + r.height * fy - c.top };
      };

      const px = (
        g: Graphics,
        x: number,
        y: number,
        w: number,
        h: number,
        color: number,
        alpha = 1,
      ) => {
        g.rect(snap(x), snap(y), Math.max(4, snap(w)), Math.max(4, snap(h))).fill({ color, alpha });
      };

      const pxFine = (
        g: Graphics,
        x: number,
        y: number,
        w: number,
        h: number,
        color: number,
        alpha = 1,
      ) => {
        g.rect(snap2(x), snap2(y), Math.max(2, snap2(w)), Math.max(2, snap2(h))).fill({
          color,
          alpha,
        });
      };

      const pxCoreGlow = (x: number, y: number, r: number, color: number, alpha = 0.2) => {
        coreBloomG.circle(snap(x), snap(y), Math.max(6, r)).fill({ color, alpha });
      };

      /**
       * Stepped pixel-art ground shadow + dithered highlight (replaces muddy blurred ground oval).
       */
      const drawGroundShadowDither = (
        x: number,
        groundY: number,
        pal: ElementPixelPalette,
        halfW = 36,
        alpha = 0.85,
      ) => {
        const sx = snap(x);
        const gy = snap(groundY);
        const hw = snap(halfW);
        // Place shadow cleanly below the 4px black horizon bar so it rests on the ground plane
        for (let dx = -hw; dx <= hw - 4; dx += 8) {
          px(backCrispG, sx + dx, gy + 12, 4, 4, pal.ink, alpha * 0.32);
        }
        // Core pixel ground reflection stripe
        px(backCrispG, sx - hw + 8, gy + 8, (hw - 8) * 2, 4, pal.shadow, alpha * 0.55);
        px(backCrispG, sx - Math.round(hw * 0.55), gy + 8, Math.round(hw * 1.1), 4, pal.bright, alpha * 0.65);
      };

      /**
       * Draws a crisp 4-point pixel star sprite (used for Stun, Surge glints, and Spell flares).
       */
      const drawPixelStar = (
        g: Graphics,
        x: number,
        y: number,
        size: number,
        ink: number,
        fill: number,
        core: number,
      ) => {
        const sx = snap(x);
        const sy = snap(y);
        const arm = snap(size);
        // Ink silhouette
        pxFine(g, sx - arm - 2, sy - 2, (arm + 2) * 2 + 4, 8, ink);
        pxFine(g, sx - 2, sy - arm - 2, 8, (arm + 2) * 2 + 4, ink);
        // Colored star arms
        pxFine(g, sx - arm, sy, arm * 2 + 4, 4, fill);
        pxFine(g, sx, sy - arm, 4, arm * 2 + 4, fill);
        // White-hot center pixel
        pxFine(g, sx, sy, 4, 4, core);
      };

      // Helper for drawing pixel-art rectangles rotated -90° around (originX, originY) so Stationary walls shoot UPWARD
      const pxRectUp = (
        g: Graphics,
        originX: number,
        originY: number,
        localForward: number,
        localPerp: number,
        lenForward: number,
        thicknessPerp: number,
        color: number,
        alpha = 1,
      ) => {
        const sx = snap(originX + localPerp);
        const sy = snap(originY - localForward - lenForward);
        g.rect(sx, sy, Math.max(4, snap(thicknessPerp)), Math.max(4, snap(lenForward))).fill({
          color,
          alpha,
        });
      };

      /**
       * Renders an element-distinct, 12fps-stepped pixel phenomenon silhouette
       * using the full 6-stop hue-shifted palette + elemental secondary details.
       */
      const drawPhenomenonShape = (
        x: number,
        y: number,
        form: FormKey | 'base',
        element: ElementId,
        now: number,
        dir: number,
        scale = 1,
        alpha = 1,
        whiteFlash = false,
      ) => {
        if (!renderSpellsRef.current) return;
        const sx = snap(x);
        const sy = snap(y);
        const pal = ELEMENT_PALETTES[element];
        const cel = stepClock(now, 12);
        const pulse = cel % 2 === 0;
        const sc = (v: number) => Math.round(v * scale);

        const cInk = whiteFlash ? WHITE : pal.ink;
        const cShad = whiteFlash ? WHITE : pal.shadow;
        const cMid = whiteFlash ? WHITE : pal.mid;
        const cBright = whiteFlash ? WHITE : pal.bright;
        const cCore = WHITE;

        // Subtle tight core bloom (keeps crisp pixels in front!)
        pxCoreGlow(sx, sy, sc(form === 'whirl' ? 28 : 20), pal.bright, 0.2 * alpha);

        const r = (ox: number, oy: number, w: number, h: number, color: number, g = midCrispG) => {
          px(g, sx + sc(ox), sy + sc(oy), sc(w), sc(h), color, alpha);
        };

        if (form === 'base') {
          // Distinct default Arcane Bolt: sleek faceted diamond warhead + swept stabilizer fins + glowing tail wake
          const wag = (cel % 4) - 1;
          r(-dir * 26, -6 + wag * 2, 14, 4, cMid, backCrispG);
          r(-dir * 26, 4 - wag * 2, 14, 4, cBright, backCrispG);
          r(-dir * 22, -2, 16, 4, cShad, backCrispG);

          // Swept stabilizer chevrons
          r(-dir * 12, -14, 10, 6, cInk);
          r(-dir * 12, 8, 10, 6, cInk);
          r(-dir * 10, -12, 6, 4, cMid);
          r(-dir * 10, 8, 6, 4, cMid);

          // Diamond bolt warhead outline & core
          r(-12, -10, 24, 20, cInk);
          r(dir * 10, -6, 12, 12, cInk);
          r(dir * 18, -2, 6, 4, cInk);
          r(-8, -6, 18, 12, cShad);
          r(-4, -6, 14, 12, cMid);
          r(dir * 2, -4, 12, 8, cBright);
          r(dir * 6, -2, 10, 4, cCore);
          return;
        }

        if (form === 'dash') {
          const tipX = dir * 24;
          const tailX = -dir * 24;
          // Stepped 3-tier wake trail
          const wag = (cel % 4) - 1;
          r(tailX - dir * (pulse ? 24 : 16), -12 + wag * 2, 16, 4, cMid, backCrispG);
          r(tailX - dir * (pulse ? 16 : 24), 8 - wag * 2, 20, 4, cBright, backCrispG);
          r(tailX - dir * 16, -2, 16, 4, cShad, backCrispG);

          // Main silhouette outline
          r(-24, -8, 48, 16, cInk);
          r(-12 + dir * 8, -16, 20, 32, cInk);
          r(tipX - (dir > 0 ? 4 : 8), -4, 12, 8, cInk);

          // 4-stop hue-shifted shading
          r(-20, -4, 40, 8, cShad);
          r(-16, -4, 32, 8, cMid);
          r(-8 + dir * 8, -12, 12, 24, cBright);
          r(-4 + dir * 10, -4, 16, 8, pal.core);
          r(dir * 12, -2, 8, 4, cCore);

          // Element-specific silhouette flair!
          if (!whiteFlash) {
            if (element === 'FIRE') {
              // Flickering stepped flame licks above & below spearhead
              const lick = pulse ? -22 : -18;
              r(-4 - dir * 4, lick, 8, 8, pal.bright);
              r(dir * 4, 14, 8, 6, pal.core);
            } else if (element === 'WATER') {
              // Trailing seafoam droplets + bubble highlight
              r(tailX - dir * 8, -16, 4, 4, pal.core);
              r(tailX - dir * 18, 12, 4, 4, pal.bright);
            } else if (element === 'EARTH') {
              // Faceted crag teeth & orbiting pebble grit
              r(-16, -14, 8, 6, pal.ink);
              r(-14, -12, 4, 4, pal.bright);
              r(-6, 14, 8, 6, pal.ink);
              r(-4, 14, 4, 4, pal.mid);
            } else {
              // Air: curled cyan slipstream hook behind wing
              const curlY = pulse ? -18 : -14;
              r(tailX - dir * 6, curlY, 12, 4, pal.bright);
              r(tailX - dir * 14, curlY + 4, 4, 4, pal.core);
            }
          }
          return;
        }

        if (form === 'whirl') {
          const rows = [
            { dy: -24, len: 52, phase: 0 },
            { dy: -12, len: 64, phase: 1.1 },
            { dy: 0, len: 76, phase: 2.2 },
            { dy: 12, len: 64, phase: 3.3 },
            { dy: 24, len: 52, phase: 4.4 },
          ];
          rows.forEach((row, idx) => {
            const surge = snap(Math.sin(cel * 0.72 + row.phase) * 10) * dir;
            const xStart = -row.len / 2 + surge;
            r(xStart - 4, row.dy - 4, row.len + 8, 12, cInk);
            r(xStart, row.dy, row.len, 8, idx % 2 === 0 ? cShad : cMid);
            r(xStart + 4, row.dy, Math.max(8, row.len - 12), 4, idx % 2 === 0 ? cMid : cBright);
            const crestX = dir > 0 ? xStart + row.len - 14 : xStart + 2;
            r(crestX, row.dy - 4, 12, 8, pal.core);
            r(crestX + (dir > 0 ? 4 : 0), row.dy - 4, 6, 4, cCore);
          });
          return;
        }

        if (form === 'condense') {
          const tipX = dir * 34;
          const tailX = -dir * 32;
          // Fletching tail fins
          r(tailX - (dir > 0 ? 6 : 2), -14, 12, 6, cInk);
          r(tailX - (dir > 0 ? 6 : 2), 8, 12, 6, cInk);
          r(tailX - (dir > 0 ? 4 : 0), -12, 8, 4, cBright);
          r(tailX - (dir > 0 ? 4 : 0), 8, 8, 4, cBright);

          // Lance shaft
          r(-30, -6, 60, 12, cInk);
          r(-26, -2, 52, 6, cShad);
          r(-22, -2, 44, 4, cMid);
          r(-16, -2, 32, 2, cCore);

          // Piercing multi-tiered lance head
          const headBase = dir * 10;
          r(headBase - 8, -16, 16, 32, cInk);
          r(headBase + dir * 8 - 6, -10, 12, 20, cInk);
          r(tipX - 6, -6, 12, 12, cInk);

          r(headBase - 4, -12, 10, 24, cMid);
          r(headBase + dir * 2 - 4, -10, 8, 20, cBright);
          r(headBase + dir * 6 - 4, -8, 10, 16, pal.core);
          r(tipX - 4, -4, 10, 8, cCore);

          // Element glint at tip
          if (!whiteFlash && pulse) {
            drawPixelStar(frontCrispG, sx + sc(tipX), sy, sc(6), pal.ink, pal.bright, WHITE);
          }
          return;
        }

        // Compress: dense pressurized core sphere + stepped orbiting satellites
        const rad = pulse ? 24 : 20;
        const ringR = pulse ? 32 : 28;
        const angle = (cel * 0.48) % (Math.PI * 2);
        for (let i = 0; i < 4; i++) {
          const a = angle + (i * Math.PI) / 2;
          const ox = Math.cos(a) * ringR;
          const oy = Math.sin(a) * ringR;
          r(ox - 6, oy - 6, 12, 12, cInk, i % 2 === 0 ? frontCrispG : backCrispG);
          r(ox - 4, oy - 4, 8, 8, i % 2 === 0 ? pal.core : cBright, i % 2 === 0 ? frontCrispG : backCrispG);
        }

        // Stepped octagon sphere silhouette
        r(-rad - 4, -rad + 4, (rad + 4) * 2, (rad - 4) * 2, cInk);
        r(-rad + 4, -rad - 4, (rad - 4) * 2, (rad + 4) * 2, cInk);
        r(-rad, -rad, rad * 2, rad * 2, cInk);

        // Hue-shifted spherical shading (top-left lit, bottom-right shaded)
        r(-rad + 4, -rad + 8, (rad - 4) * 2, (rad - 8) * 2, cShad);
        r(-rad + 8, -rad + 4, (rad - 8) * 2, (rad - 4) * 2, cMid);
        r(-rad + 8, -rad + 6, Math.round(rad * 1.15), Math.round(rad * 1.15), cBright);

        // Specular crescent & hot heart
        r(-10, -10, 12, 12, pal.core);
        r(-8, -8, 8, 8, cCore);
        if (!whiteFlash && element === 'FIRE') {
          // Swept jagged Fireball comet tail & ember chips matching the redesigned 3D Fireball
          r(-dir * 26 - 6, -12, 14, 24, pal.ink, backCrispG);
          r(-dir * 38 - 4, -8, 14, 16, pal.mid, backCrispG);
          r(-dir * 48 - 4, -4, 12, 8, pal.shadow, backCrispG);
          r(-dir * 28 - 2, -6, 12, 12, pal.bright, backCrispG);
          r(-dir * 44, -14 + (pulse ? 2 : 0), 6, 6, pal.bright, frontCrispG);
          r(-dir * 52, 8 - (pulse ? 2 : 0), 6, 4, pal.mid, frontCrispG);
        } else if (!whiteFlash && element === 'EARTH') {
          // Magma/amber crack seam across boulder
          r(0, -4, 8, 4, pal.ink);
          r(4, 0, 8, 4, pal.ink);
          r(4, -2, 4, 4, pal.core);
        }
      };

      /**
       * Stepped pixel rune circle with converging diamond ticks and crisp star-flare finish.
       */
      const drawSummonCircle = (
        x: number,
        y: number,
        element: ElementId,
        progress: number,
        now: number,
      ) => {
        if (!renderSpellsRef.current) return;
        const pal = ELEMENT_PALETTES[element];
        const sx = snap(x);
        const sy = snap(y);
        const cel = stepClock(now, 12);
        const easeP = easeInCubic(Math.min(1, progress));
        const outerR = Math.round(54 - easeP * 18);
        const spin = cel * 0.34;

        pxCoreGlow(sx, sy, outerR * 0.7, pal.bright, 0.16);

        // Stepped pixel ring segments (12 ticks around circumference)
        for (let i = 0; i < 12; i++) {
          const a = spin + (i * Math.PI * 2) / 12;
          const rx = sx + Math.cos(a) * outerR;
          const ry = sy + Math.sin(a) * outerR;
          const isMajor = i % 3 === 0;
          const sz = isMajor ? 10 : 6;
          pxFine(midCrispG, rx - sz / 2 - 2, ry - sz / 2 - 2, sz + 4, sz + 4, pal.ink);
          pxFine(midCrispG, rx - sz / 2, ry - sz / 2, sz, sz, isMajor ? pal.core : pal.bright);
        }

        // Counter-rotating inner diamond brackets
        const innerR = Math.round(36 - easeP * 14);
        for (let i = 0; i < 4; i++) {
          const a = -spin * 1.3 + (i * Math.PI) / 2;
          const ix = sx + Math.cos(a) * innerR;
          const iy = sy + Math.sin(a) * innerR;
          pxFine(midCrispG, ix - 4, iy - 4, 8, 8, pal.ink);
          pxFine(midCrispG, ix - 2, iy - 2, 4, 4, pal.mid);
        }

        // Crisp 4-point star flare near completion (replaces blurry plus-sign glow)
        if (progress > 0.72) {
          const flareU = (progress - 0.72) / 0.28;
          const starArm = Math.round(14 + easeOutExpo(flareU) * 28);
          drawPixelStar(frontCrispG, sx, sy, starArm, pal.ink, pal.bright, WHITE);
        }
      };

      /**
       * Renders any Stationary phenomenon rotated -90° shooting upward as a layered pixel Wall
       * with hue-shifted depth, dithered ground base, and element-specific animated details.
       */
      const drawVerticalWall = (
        x: number,
        groundY: number,
        form: FormKey | 'base',
        element: ElementId,
        now: number,
        growProgress = 1,
      ) => {
        const pal = ELEMENT_PALETTES[element];
        const sx = snap(x);
        const gy = snap(groundY);
        const effectiveForm: FormKey = form === 'base' ? 'dash' : form;
        const easedGrow = easeOutQuad(Math.max(0.16, Math.min(1, growProgress)));
        const wallHeight = snap(148 * easedGrow);
        const cel = stepClock(now, 12);
        const pulse = cel % 2 === 0;

        // Dithered pixel ground shadow + tight core luminance (replaces giant blurred pillar)
        drawGroundShadowDither(sx, gy, pal, 42, 0.9);
        if (!renderSpellsRef.current) return;
        pxCoreGlow(sx, gy - wallHeight * 0.5, 28, pal.bright, 0.18);

        // Grounded pixel plinth with stepped bevel
        px(midCrispG, sx - 32, gy - 8, 64, 12, pal.ink);
        px(midCrispG, sx - 28, gy - 4, 56, 8, pal.shadow);
        px(midCrispG, sx - 24, gy - 4, 48, 4, pal.mid);
        px(midCrispG, sx - 16, gy - 4, 32, 4, pal.core);

        const baseOriginY = gy - 8;

        if (effectiveForm === 'whirl') {
          const lanes = [
            { dy: -20, len: Math.round(wallHeight * 0.86) },
            { dy: -10, len: Math.round(wallHeight * 0.96) },
            { dy: 0, len: wallHeight },
            { dy: 10, len: Math.round(wallHeight * 0.96) },
            { dy: 20, len: Math.round(wallHeight * 0.86) },
          ];
          lanes.forEach((lane, idx) => {
            const rush = ((cel * 4 + idx * 12) % 24) - 8;
            const segLen = Math.max(24, lane.len + rush * 0.35);
            pxRectUp(midCrispG, sx, baseOriginY, -4, lane.dy - 6, segLen + 8, 12, pal.ink);
            pxRectUp(midCrispG, sx, baseOriginY, 0, lane.dy - 2, segLen, 8, idx % 2 === 0 ? pal.shadow : pal.mid);
            pxRectUp(midCrispG, sx, baseOriginY, 4, lane.dy - 2, Math.max(12, segLen - 8), 4, pal.bright);
            const crest1 = snap((cel * 8 + idx * 24) % Math.max(28, segLen - 16));
            pxRectUp(frontCrispG, sx, baseOriginY, crest1, lane.dy - 4, 12, 8, pal.core);
            pxRectUp(frontCrispG, sx, baseOriginY, crest1 + 4, lane.dy - 4, 4, 4, WHITE);
            pxRectUp(frontCrispG, sx, baseOriginY, Math.max(4, segLen - 12), lane.dy - 4, 12, 8, pal.core);
          });
        } else if (effectiveForm === 'condense') {
          const shaftLen = Math.max(36, wallHeight - 28);
          pxRectUp(midCrispG, sx, baseOriginY, 8, -22, 16, 44, pal.ink);
          pxRectUp(midCrispG, sx, baseOriginY, 12, -18, 8, 36, pal.bright);
          pxRectUp(midCrispG, sx, baseOriginY, 0, -10, shaftLen, 20, pal.ink);
          pxRectUp(midCrispG, sx, baseOriginY, 4, -6, Math.max(12, shaftLen - 4), 12, pal.shadow);
          pxRectUp(midCrispG, sx, baseOriginY, 4, -6, Math.max(12, shaftLen - 4), 8, pal.mid);
          pxRectUp(midCrispG, sx, baseOriginY, 8, -2, Math.max(8, shaftLen - 12), 4, pal.core);

          pxRectUp(midCrispG, sx, baseOriginY, shaftLen - 10, -22, 18, 44, pal.ink);
          pxRectUp(midCrispG, sx, baseOriginY, shaftLen + 4, -14, 16, 28, pal.ink);
          pxRectUp(midCrispG, sx, baseOriginY, shaftLen + 16, -8, 14, 16, pal.ink);
          pxRectUp(midCrispG, sx, baseOriginY, shaftLen - 6, -18, 12, 36, pal.mid);
          pxRectUp(midCrispG, sx, baseOriginY, shaftLen + 4, -10, 12, 20, pal.bright);
          pxRectUp(midCrispG, sx, baseOriginY, shaftLen + 12, -4, 12, 8, WHITE);
        } else if (effectiveForm === 'compress') {
          const nodeCount = Math.max(2, Math.round(wallHeight / 46));
          for (let i = 0; i < nodeCount; i++) {
            const cx = 24 + i * 44;
            if (cx > wallHeight + 8) break;
            const r = pulse ? 20 : 18;
            const ang = (cel * 0.45 + i * 1.4) % (Math.PI * 2);
            const ox = cx + Math.cos(ang) * 10;
            const oy = Math.sin(ang) * 26;
            const orbG = Math.cos(ang) >= 0 ? frontCrispG : backCrispG;
            pxRectUp(orbG, sx, baseOriginY, ox - 4, oy - 4, 8, 8, pal.ink);
            pxRectUp(orbG, sx, baseOriginY, ox - 2, oy - 2, 4, 4, pal.core);

            pxRectUp(midCrispG, sx, baseOriginY, cx - r - 4, -r + 4, (r + 4) * 2, (r - 4) * 2, pal.ink);
            pxRectUp(midCrispG, sx, baseOriginY, cx - r + 4, -r - 4, (r - 4) * 2, (r + 4) * 2, pal.ink);
            pxRectUp(midCrispG, sx, baseOriginY, cx - r, -r, r * 2, r * 2, pal.ink);
            pxRectUp(midCrispG, sx, baseOriginY, cx - r + 4, -r + 6, (r - 4) * 2, (r - 6) * 2, pal.shadow);
            pxRectUp(midCrispG, sx, baseOriginY, cx - r + 6, -r + 4, (r - 6) * 2, (r - 4) * 2, pal.mid);
            pxRectUp(midCrispG, sx, baseOriginY, cx - 6, -8, 12, 12, pal.bright);
            pxRectUp(midCrispG, sx, baseOriginY, cx - 4, -4, 8, 8, WHITE);
          }
        } else {
          // Dash wall: stepped energy barrier with hue-shifted bevel + rising chevrons
          pxRectUp(midCrispG, sx, baseOriginY, 0, -18, wallHeight, 36, pal.ink);
          pxRectUp(midCrispG, sx, baseOriginY, 4, -14, Math.max(12, wallHeight - 8), 28, pal.shadow);
          pxRectUp(midCrispG, sx, baseOriginY, 4, -14, Math.max(12, wallHeight - 8), 20, pal.mid);
          pxRectUp(midCrispG, sx, baseOriginY, 8, -8, Math.max(8, wallHeight - 16), 12, pal.bright);
          for (let i = 0; i < 3; i++) {
            const cy = snap((cel * 10 + i * 48) % Math.max(32, wallHeight - 16));
            pxRectUp(frontCrispG, sx, baseOriginY, cy, -12, 8, 6, pal.core);
            pxRectUp(frontCrispG, sx, baseOriginY, cy + 4, -6, 12, 12, WHITE);
            pxRectUp(frontCrispG, sx, baseOriginY, cy, 6, 8, 6, pal.core);
          }
        }

        // Layered ambient wall particles (back dust/soot + front element sparks)
        if (Math.random() < (effectiveForm === 'whirl' ? 0.65 : 0.36)) {
          const isBack = Math.random() < 0.35;
          particlesRef.current.push({
            layer: isBack ? 'back' : 'front',
            kind: isBack ? 'smoke' : element === 'AIR' ? 'blade' : 'spark',
            x: sx + rnd(-22, 22),
            y: gy - rnd(12, Math.max(24, wallHeight * 0.85)),
            vx: rnd(-0.6, 0.6),
            vy: -rnd(2.0, 4.4),
            g: -0.02,
            drag: 0.96,
            life: rnd(240, 480),
            age: 0,
            size: pick([4, 8]),
            w: 4,
            h: pick([8, 12]),
            ramp: isBack ? pal.smokeRamp : pal.sparkRamp,
            ink: pal.ink,
            outline: !isBack,
            glowCore: !isBack && Math.random() < 0.3,
            shrink: true,
          });
        }
      };

      const drawPowerSurgeHalo = (x: number, y: number, now: number) => {
        if (!renderSpellsRef.current) return;
        const sx = snap(x);
        const sy = snap(y);
        const cel = stepClock(now, 14);
        const pulseR = 38 + (cel % 2 === 0 ? 4 : -2);
        const spin = cel * 0.45;

        pxCoreGlow(sx, sy, pulseR * 0.85, GOLD_LIGHT, 0.24);

        // 4 crisp golden cardinal star-brackets
        drawPixelStar(frontCrispG, sx - pulseR, sy, 8, INK, GOLD_LIGHT, WHITE);
        drawPixelStar(frontCrispG, sx + pulseR, sy, 8, INK, GOLD_LIGHT, WHITE);
        drawPixelStar(frontCrispG, sx, sy - pulseR, 8, INK, GOLD_MID, WHITE);
        drawPixelStar(frontCrispG, sx, sy + pulseR, 8, INK, GOLD_MID, WHITE);

        // Orbiting stepped pixel sparks
        for (let i = 0; i < 6; i++) {
          const a = spin + (i * Math.PI * 2) / 6;
          const ox = sx + Math.cos(a) * (pulseR - 4);
          const oy = sy + Math.sin(a) * (pulseR - 4);
          pxFine(frontCrispG, ox - 4, oy - 4, 8, 8, INK);
          pxFine(frontCrispG, ox - 2, oy - 2, 4, 4, i % 2 === 0 ? GOLD_CORE : GOLD_MID);
        }
      };

      /**
       * Upgraded Clash Shockwave:
       * Replaces the old 2 expanding squares with an eased pixel diamond-octagon ring,
       * 8 radiating directional speed-lines, and a 2-frame white-hot impact hit-stop flash.
       */
      const drawClashShockwave = (
        x: number,
        y: number,
        now: number,
        elapsed: number,
        tintHex: string,
        incEl: ElementId,
        ctrEl: ElementId,
      ) => {
        if (!renderSpellsRef.current) return;
        const sx = snap(x);
        const sy = snap(y);
        const tint = hexToNum(tintHex);
        const incPal = ELEMENT_PALETTES[incEl];
        const ctrPal = ELEMENT_PALETTES[ctrEl];
        const cel = stepClock(now, 16);

        // 2-frame hit-stop white impact star on first 55ms of clash lock
        if (elapsed < 55) {
          drawPixelStar(frontCrispG, sx, sy, 34, INK, WHITE, WHITE);
          pxCoreGlow(sx, sy, 30, WHITE, 0.26);
          return;
        }

        // Eased cyclic expanding pixel shock ring (steep snap outward, quick dissipate)
        const cycleU = ((now % 460) / 460);
        const rOuter = snap(18 + easeOutExpo(cycleU) * 44);
        const rInner = snap(10 + easeOutExpo(((now + 230) % 460) / 460) * 34);

        // Draw stepped pixel octagon ring segments (8 vertices, zero muddy blur)
        const drawOctRing = (radius: number, color: number, thickness: number, g: Graphics) => {
          const pts = 16;
          for (let i = 0; i < pts; i++) {
            const a = (i / pts) * Math.PI * 2;
            const rx = sx + Math.cos(a) * radius;
            const ry = sy + Math.sin(a) * radius;
            pxFine(g, rx - thickness / 2, ry - thickness / 2, thickness, thickness, color);
          }
        };

        drawOctRing(rOuter + 2, INK, 6, midCrispG);
        drawOctRing(rOuter, tint, 4, midCrispG);
        drawOctRing(rInner, WHITE, 4, frontCrispG);

        // 5 slimmer radiating pixel speed-lines alternating incoming & counter element highlights
        for (let i = 0; i < 5; i++) {
          const a = (i * Math.PI * 2) / 5 + (cel % 2 === 0 ? 0.12 : 0.34);
          const len = i % 2 === 0 ? 15 : 10;
          const dist = 16 + ((cel * 5 + i * 7) % 24);
          const pal = i % 2 === 0 ? incPal : ctrPal;
          for (let s = 0; s < 3; s++) {
            const lx = sx + Math.cos(a) * (dist + s * (len / 3));
            const ly = sy + Math.sin(a) * (dist + s * (len / 3));
            pxFine(frontCrispG, lx - 1, ly - 1, 4, 4, pal.ink);
            pxFine(frontCrispG, lx, ly, 2, 2, s === 0 ? WHITE : pal.bright);
          }
        }

        // Flickering 4-point star clash core
        const coreArm = cel % 2 === 0 ? 15 : 11;
        pxCoreGlow(sx, sy, 18, tint, 0.2);
        drawPixelStar(frontCrispG, sx, sy, coreArm, INK, tint, WHITE);
      };

      /**
       * Upgraded Character Status VFX (all 5 statuses use layered pixel art,
       * custom hue-shifted ramps, stepped 12fps cels, and zero blurry blob bars):
       * - Burning: stepped roaring flame tongues + back soot puffs + cooling ember sparks
       * - Soaked: dithered pixel puddle crown + glistening specular teardrops + mist flecks
       * - Stun: crisp 4-point pixel-art star sprites orbiting on stepped pixel halo
       * - Wind (Gale Shear): storm-cyan curved pixel wind ribbons, curled trailing hooks,
       *   ground dust wake, diagonal shear slashes, and layered dust/blade particles
       * - Bleeding: stepped crimson droplets with plum-ink depth
       */
      const drawCharacterStatusFx = (now: number) => {
        if (hideCharsRef.current) return;
        const curFighters = fightersRef.current;
        const curActive = activePlayerRef.current;
        const curReactions = reactionsRef.current;

        for (const idx of [0, 1] as const) {
          const fighter = curFighters[idx];
          const reaction = curReactions[idx];
          const center = getAnchor(idx, 0.5, 0.54);
          const head = getAnchor(idx, 0.5, 0.16);
          const feet = getAnchor(idx, 0.5, 0.96);

          const hasBurning =
            reaction.kind === 'burn-flail' ||
            fighter.statuses.some((s) => s.effectType === 'BURNING');
          const hasSoaked =
            reaction.kind === 'soaked-shiver' ||
            fighter.statuses.some((s) => s.effectType === 'SLOWED');
          const hasStun =
            reaction.kind === 'stun-knockdown' ||
            reaction.kind === 'stun-getup' ||
            (fighter.pendingStunSec > 0 && fighter.statuses.length > 0);
          const hasWind =
            reaction.kind === 'wind-pushback' ||
            fighter.statuses.some((s) => s.effectType === 'GALE_MARK');
          const hasBleed = fighter.statuses.some((s) => s.effectType === 'BLEEDING');

          // ── 1. BURNING: Stepped 12fps flame tongues + back soot + cooling embers ──
          if (hasBurning) {
            const pal = ELEMENT_PALETTES.FIRE;
            const isFlail = reaction.kind === 'burn-flail';
            const cel = stepClock(now, isFlail ? 14 : 10);
            pxCoreGlow(center.x, center.y + 4, isFlail ? 26 : 18, pal.bright, 0.18);

            // 4 staggered tapered pixel flame tongues (back & front depth split)
            const tongueCount = isFlail ? 4 : 3;
            for (let i = 0; i < tongueCount; i++) {
              const offsetX = (i - (tongueCount - 1) / 2) * 18;
              const sway = Math.round(Math.sin(cel * 0.75 + i * 1.9) * 4);
              const rise = ((cel * 5 + i * 13) % 34);
              const fx = center.x + offsetX + sway;
              const fy = feet.y - 8 - rise;
              const g = i === 0 || i === tongueCount - 1 ? backCrispG : frontCrispG;

              // Tapered flame silhouette: wide crimson base -> orange mid -> gold tip -> white core
              pxFine(g, fx - 8, fy - 14, 16, 20, pal.ink);
              pxFine(g, fx - 4, fy - 20, 8, 8, pal.ink);
              pxFine(g, fx - 6, fy - 10, 12, 14, pal.shadow);
              pxFine(g, fx - 4, fy - 14, 8, 14, pal.bright);
              pxFine(g, fx - 2, fy - 18, 4, 10, pal.core);
              if (cel % 2 === i % 2) {
                pxFine(g, fx - 2, fy - 8, 4, 4, WHITE);
              }
            }

            // Spawn back-layer soot smoke + front-layer color-ramping embers
            if (Math.random() < (isFlail ? 0.55 : 0.28)) {
              const isSoot = Math.random() < 0.35;
              const statusScroll = cameraRef.current?.scrollPx ?? 0;
              particlesRef.current.push({
                layer: isSoot ? 'back' : 'front',
                kind: isSoot ? 'smoke' : 'ember',
                x: center.x + statusScroll + rnd(-24, 24),
                y: isSoot ? head.y + rnd(-4, 14) : center.y + rnd(-16, 24),
                vx: rnd(-0.7, 0.7),
                vy: -rnd(isSoot ? 1.0 : 1.8, isSoot ? 2.2 : 3.8),
                g: -0.02,
                drag: 0.95,
                life: rnd(260, 520),
                age: 0,
                size: isSoot ? 8 : 4,
                w: 0,
                h: 0,
                ramp: isSoot ? pal.smokeRamp : pal.sparkRamp,
                ink: pal.ink,
                outline: !isSoot,
                glowCore: !isSoot,
                shrink: true,
              });
            }
          }

          // ── 2. SOAKED: Stepped pixel puddle splash crown + specular teardrops ──
          if (hasSoaked) {
            const pal = ELEMENT_PALETTES.WATER;
            const isShiver = reaction.kind === 'soaked-shiver';
            const cel = stepClock(now, isShiver ? 14 : 10);

            // Stepped dithered pixel puddle at feet (no blurred blue ellipse)
            const puddleW = 56 + (cel % 2 === 0 ? 4 : 0);
            pxFine(backCrispG, feet.x - puddleW / 2 - 2, feet.y, puddleW + 4, 8, pal.ink);
            pxFine(backCrispG, feet.x - puddleW / 2, feet.y + 2, puddleW, 4, pal.mid);
            pxFine(backCrispG, feet.x - puddleW / 3, feet.y + 2, puddleW * 0.55, 2, pal.core);

            // Bouncing splash crown pixels on puddle edges
            const crownY = cel % 3 === 0 ? feet.y - 8 : feet.y - 4;
            pxFine(frontCrispG, feet.x - 22, crownY, 4, 4, pal.bright);
            pxFine(frontCrispG, feet.x + 18, crownY - (cel % 2) * 2, 4, 4, pal.core);

            // Tapered pixel teardrops with white specular glint
            for (let i = 0; i < 3; i++) {
              const dx = center.x + (i - 1) * 18 + (cel % 2 === 0 && isShiver ? 2 : 0);
              const dropY = head.y + ((cel * 7 + i * 26) % 72);
              pxFine(frontCrispG, dx - 4, dropY - 4, 8, 10, pal.ink);
              pxFine(frontCrispG, dx - 2, dropY - 8, 4, 6, pal.ink);
              pxFine(frontCrispG, dx - 2, dropY - 2, 4, 6, pal.mid);
              pxFine(frontCrispG, dx, dropY - 6, 2, 4, pal.bright);
              pxFine(frontCrispG, dx - 2, dropY, 2, 2, WHITE);
            }

            if (Math.random() < (isShiver ? 0.45 : 0.22)) {
              const statusScroll = cameraRef.current?.scrollPx ?? 0;
              particlesRef.current.push({
                layer: 'front',
                kind: 'droplet',
                x: center.x + statusScroll + rnd(-24, 24),
                y: center.y + rnd(-22, 10),
                vx: rnd(-0.6, 0.6),
                vy: rnd(0.8, 2.4),
                g: 0.16,
                drag: 0.98,
                life: rnd(240, 420),
                age: 0,
                size: 4,
                w: 4,
                h: 8,
                ramp: pal.sparkRamp,
                ink: pal.ink,
                outline: true,
                glowCore: false,
                shrink: true,
              });
            }
          }

          // ── 3. STUN: Crisp 4-point pixel stars + stepped halo + sparkle glints ──
          if (hasStun) {
            const isDown = reaction.kind === 'stun-knockdown';
            const dirOff = idx === 0 ? -36 : 36;
            const orbitX = isDown ? center.x + dirOff : head.x;
            const orbitY = isDown ? feet.y - 34 : head.y - 14;
            const cel = stepClock(now, 12);
            const spin = cel * 0.38;

            // Dotted stepped pixel orbit ring (replaces blurry yellow ellipse)
            for (let d = 0; d < 10; d++) {
              const a = (d / 10) * Math.PI * 2;
              const ox = orbitX + Math.cos(a) * 28;
              const oy = orbitY + Math.sin(a) * 9;
              if ((d + cel) % 2 === 0) {
                pxFine(backCrispG, ox - 2, oy - 2, 4, 4, GOLD_MID, 0.7);
              }
            }

            // 3 crisp 4-point pixel stars with depth sorting
            for (let i = 0; i < 3; i++) {
              const a = spin + (i * Math.PI * 2) / 3;
              const sx = orbitX + Math.cos(a) * 28;
              const sy = orbitY + Math.sin(a) * 9;
              const starG = Math.sin(a) >= 0 ? frontCrispG : backCrispG;
              const starArm = Math.sin(a) >= 0 ? 6 : 4;
              drawPixelStar(
                starG,
                sx,
                sy,
                starArm,
                INK,
                i % 2 === 0 ? GOLD_LIGHT : GOLD_MID,
                WHITE,
              );
            }
          }

          // ── 4. WIND (GALE SHEAR): Layered storm-cyan curved ribbons + dust wake + shear slashes ──
          if (hasWind) {
            const pal = ELEMENT_PALETTES.AIR;
            const pushDir: 1 | -1 = idx === 1 ? 1 : -1;
            const isPushbackBurst = reaction.kind === 'wind-pushback';
            const cel = stepClock(now, isPushbackBurst ? 16 : 12);

            // Layer 1 (BACK): Stepped ground dust wake
            const wakePhase = (cel % 6) / 6;
            const wakeWidth = snap(26 + easeOutExpo(wakePhase) * (isPushbackBurst ? 42 : 22));
            const wakeX = feet.x - pushDir * 12 + pushDir * wakePhase * 20;
            px(backCrispG, wakeX - wakeWidth * 0.5, feet.y - 4, wakeWidth, 4, pal.shadow, 0.72);
            px(backCrispG, wakeX - wakeWidth * 0.3, feet.y - 8, wakeWidth * 0.55, 4, pal.smoke, 0.85);
            px(backCrispG, wakeX + pushDir * (wakeWidth * 0.35), feet.y - 12, 8, 4, pal.bright, 0.9);

            // Layer 2 (BACK/FRONT): Staggered curved multi-segment wind ribbons with curled tips
            const ribbonCount = isPushbackBurst ? 4 : 3;
            for (let i = 0; i < ribbonCount; i++) {
              const cycleMs = isPushbackBurst ? 420 : 760;
              const rawT = ((now + i * 190) % cycleMs) / cycleMs;
              if (rawT > 0.78) continue; // Rhythmic gust lull so wind feels alive

              const t = easeOutExpo(rawT / 0.78);
              const travel = (-52 + t * 116) * pushDir;
              const baseY = center.y + (i - (ribbonCount - 1) / 2) * 20;
              const targetG = i % 2 === 0 ? frontCrispG : backCrispG;

              const segments = 6;
              for (let s = 0; s < segments; s++) {
                const segX = center.x + travel - pushDir * s * 8;
                const waveY = Math.round(Math.sin(cel * 0.55 + i * 1.7 + s * 0.65) * 6);
                const segY = baseY + waveY;
                const thickness = s <= 1 ? 8 : 4;
                const bodyColor =
                  s === 0
                    ? pal.core
                    : s <= 2
                      ? pal.bright
                      : s <= 4
                        ? pal.mid
                        : pal.shadow;

                if (s <= 3) {
                  pxFine(targetG, segX - 2, segY - 2, 10, thickness + 4, pal.ink);
                }
                pxFine(targetG, segX, segY, 8, thickness, bodyColor);

                // Curled pixel swirl hook at the trailing end of the ribbon
                if (s === segments - 1 && cel % 2 === 0) {
                  const curlDir = i % 2 === 0 ? -1 : 1;
                  pxFine(targetG, segX - pushDir * 4, segY + curlDir * 4, 4, 4, pal.bright);
                  pxFine(targetG, segX, segY + curlDir * 8, 4, 4, pal.mid);
                }
              }
            }

            // Layer 3 (FRONT): Diagonal gale-shear slash glint during heavy pushback
            if (isPushbackBurst && cel % 4 < 2) {
              const slashX = center.x + pushDir * ((cel % 2) * 10 - 6);
              for (let k = -2; k <= 2; k++) {
                const pxX = slashX + k * 4 * pushDir;
                const pxY = center.y + k * 8;
                pxFine(frontCrispG, pxX - 2, pxY - 2, 8, 8, pal.ink);
                pxFine(
                  frontCrispG,
                  pxX,
                  pxY,
                  4,
                  4,
                  Math.abs(k) <= 1 ? pal.core : pal.bright,
                );
              }
            }

            // Spawn layered back dust + front razor wind flecks
            if (Math.random() < (isPushbackBurst ? 0.62 : 0.26)) {
              const isDust = Math.random() < 0.45;
              const statusScroll = cameraRef.current?.scrollPx ?? 0;
              particlesRef.current.push({
                layer: isDust ? 'back' : 'front',
                kind: isDust ? 'dust' : 'blade',
                x: (isDust ? feet.x + rnd(-16, 16) : center.x - pushDir * rnd(18, 34)) + statusScroll,
                y: isDust ? feet.y - rnd(4, 14) : center.y + rnd(-28, 22),
                vx: pushDir * rnd(isPushbackBurst ? 4.2 : 2.2, isPushbackBurst ? 7.8 : 4.2),
                vy: isDust ? -rnd(0.6, 1.8) : rnd(-0.8, 0.8),
                g: isDust ? 0.04 : 0,
                drag: isDust ? 0.91 : 0.96,
                life: rnd(220, 420),
                age: 0,
                size: isDust ? 8 : 4,
                w: isDust ? 0 : 12,
                h: isDust ? 0 : 4,
                ramp: isDust ? pal.smokeRamp : pal.sparkRamp,
                ink: pal.ink,
                outline: !isDust,
                glowCore: false,
                shrink: true,
              });
            }
          }

          // ── 5. BLEEDING: Stepped crimson splash flecks ──
          if (hasBleed && Math.random() < 0.24) {
            const statusScroll = cameraRef.current?.scrollPx ?? 0;
            particlesRef.current.push({
              layer: 'front',
              kind: 'droplet',
              x: center.x + statusScroll + rnd(-18, 18),
              y: center.y + rnd(-12, 18),
              vx: rnd(-0.6, 0.6),
              vy: rnd(0.8, 2.2),
              g: 0.18,
              drag: 0.98,
              life: rnd(260, 440),
              age: 0,
              size: 4,
              w: 4,
              h: 6,
              ramp: [0xf87171, 0xdc2626, 0x7f1d1d],
              ink: 0x1f0a1d,
              outline: true,
              glowCore: false,
              shrink: true,
            });
          }
        }
      };

      let lastT = performance.now();

      app.ticker.add(() => {
        const now = performance.now();
        const dt = Math.min(48, now - lastT) / 16.67;
        lastT = now;

        const fw = app.screen.width;
        const fh = app.screen.height;
        const groundY = fh * 0.62;
        const midY = fh * 0.44;

        backCrispG.clear();
        coreBloomG.clear();
        midCrispG.clear();
        frontCrispG.clear();

        const curFighters = fightersRef.current;
        const act = actionRef.current;
        const clash = clashRef.current;
        const cam = cameraRef.current;
        const scrollPx = cam?.scrollPx ?? 0;
        const p0X = cam?.p0WorldX ?? getDefaultMageWorldX(0, fw);
        const p1X = cam?.p1WorldX ?? getDefaultMageWorldX(1, fw);
        const toScreenX = (wx: number) => wx - scrollPx;

        if (clash) {
          const { incoming, counter, resolution, phase } = clash;
          const elapsed = now - clashPhaseStartRef.current;
          const clPts = getClashRunwayPoints(
            incoming.casterId,
            incoming.mode,
            counter.casterId,
            counter.mode,
            fw,
            p0X,
            p1X,
            hideCharsRef.current,
          );
          const { incDir, ctrDir, incStartX, ctrStartX, incWallX, ctrWallX, clashX } = clPts;
          const incIsWall = incoming.mode === 'STATIONARY';
          const ctrIsWall = counter.mode === 'STATIONARY';
          const hasAirOrb =
            !incIsWall &&
            !ctrIsWall &&
            (incoming.stage1Form === 'compress' || counter.stage1Form === 'compress');
          const clashY = incIsWall || ctrIsWall ? groundY - 72 : hasAirOrb ? midY - 76 : midY;

          const incPal = ELEMENT_PALETTES[incoming.element];
          const ctrPal = ELEMENT_PALETTES[counter.element];

          if (phase === 'counter-manifest') {
            const u = Math.min(1, elapsed / 1150);
            if (ctrIsWall) {
              drawSummonCircle(toScreenX(ctrWallX), groundY - 24, counter.element, u, now);
              drawVerticalWall(toScreenX(ctrWallX), groundY, counter.stage1Form, counter.element, now, u);
            } else {
              const sx = toScreenX(ctrStartX);
              drawSummonCircle(sx, midY, counter.element, u, now);
              if (Math.random() < 0.75) {
                const ang = Math.random() * Math.PI * 2;
                const dist = rnd(40, 74);
                const spd = rnd(2.2, 4.4);
                particlesRef.current.push({
                  layer: 'front',
                  kind: 'spark',
                  x: ctrStartX + Math.cos(ang) * dist,
                  y: midY + Math.sin(ang) * dist,
                  vx: -Math.cos(ang) * spd,
                  vy: -Math.sin(ang) * spd,
                  g: 0,
                  drag: 0.94,
                  life: rnd(220, 400),
                  age: 0,
                  size: pick([4, 8]),
                  w: 0,
                  h: 0,
                  ramp: ctrPal.sparkRamp,
                  ink: ctrPal.ink,
                  outline: true,
                  glowCore: true,
                  shrink: true,
                });
              }
              const sc = u < 0.78 ? 0.25 + (u / 0.78) * 0.92 : 1.17 - ((u - 0.78) / 0.22) * 0.17;
              drawGroundShadowDither(sx, groundY, ctrPal, 38, 0.85);
              drawPhenomenonShape(
                sx,
                midY,
                counter.stage1Form,
                counter.element,
                now,
                ctrDir,
                sc,
                Math.min(1, 0.35 + u * 0.85),
              );
            }
          } else if (phase === 'incoming-approach') {
            const u = Math.min(1, elapsed / 700);
            const easeU = u * u * (3 - 2 * u);

            if (incIsWall && ctrIsWall) {
              drawVerticalWall(toScreenX(ctrWallX), groundY, counter.stage1Form, counter.element, now, 1);
              drawVerticalWall(toScreenX(incWallX), groundY, incoming.stage1Form, incoming.element, now, easeU);
            } else if (ctrIsWall && !incIsWall) {
              drawVerticalWall(toScreenX(ctrWallX), groundY, counter.stage1Form, counter.element, now, 1);
              const ix = toScreenX(incStartX + (clashX - incDir * 28 - incStartX) * easeU);
              drawGroundShadowDither(ix, groundY, incPal, 34, 0.85);
              drawPhenomenonShape(ix, clashY, incoming.stage1Form, incoming.element, now, incDir);
            } else if (incIsWall && !ctrIsWall) {
              drawVerticalWall(toScreenX(incWallX), groundY, incoming.stage1Form, incoming.element, now, 1);
              const cx = toScreenX(ctrStartX + (clashX - ctrDir * 28 - ctrStartX) * easeU);
              drawGroundShadowDither(cx, groundY, ctrPal, 34, 0.85);
              drawPhenomenonShape(cx, clashY, counter.stage1Form, counter.element, now, ctrDir);
            } else {
              const ix = toScreenX(incStartX + (clashX - incDir * 24 - incStartX) * easeU);
              const cx = toScreenX(ctrStartX + (clashX - ctrDir * 24 - ctrStartX) * easeU);
              const lift = midY - clashY;
              const iy =
                incoming.stage1Form === 'compress'
                  ? midY - lift * (1 - (1 - easeU) * (1 - easeU))
                  : midY + (clashY - midY) * easeU;
              const cy =
                counter.stage1Form === 'compress'
                  ? midY - lift * (1 - (1 - easeU) * (1 - easeU))
                  : midY + (clashY - midY) * easeU;
              drawGroundShadowDither(ix, groundY, incPal, 32, 0.85);
              drawGroundShadowDither(cx, groundY, ctrPal, 32, 0.85);
              drawPhenomenonShape(ix, iy, incoming.stage1Form, incoming.element, now, incDir);
              drawPhenomenonShape(cx, cy, counter.stage1Form, counter.element, now, ctrDir);
            }
          } else if (phase === 'clash-lock') {
            const cel = stepClock(now, 18);
            const jitter = (cel % 2 === 0 ? 1 : -1) * 4;
            const winnerBias =
              resolution.winnerSide === 'incoming'
                ? incDir * 14
                : resolution.winnerSide === 'counter'
                  ? ctrDir * 14
                  : 0;
            const push = easeInCubic(Math.min(1, elapsed / 1100)) * winnerBias;
            const whiteFlash = elapsed < 65;

            drawGroundShadowDither(toScreenX(clashX + push), groundY, incPal, 58, 0.95);

            if (ctrIsWall) {
              drawVerticalWall(toScreenX(ctrWallX + jitter * 0.5), groundY, counter.stage1Form, counter.element, now, 1);
            } else {
              drawPhenomenonShape(
                toScreenX(clashX - ctrDir * 20 + jitter + push),
                clashY,
                counter.stage1Form,
                counter.element,
                now,
                ctrDir,
                1,
                1,
                whiteFlash,
              );
            }

            if (incIsWall) {
              drawVerticalWall(toScreenX(incWallX - jitter * 0.5), groundY, incoming.stage1Form, incoming.element, now, 1);
            } else {
              drawPhenomenonShape(
                toScreenX(clashX - incDir * 20 - jitter + push),
                clashY,
                incoming.stage1Form,
                incoming.element,
                now,
                incDir,
                1,
                1,
                whiteFlash,
              );
            }

            drawClashShockwave(
              toScreenX(clashX + push),
              clashY,
              now,
              elapsed,
              resolution.elementInteraction.tintColor,
              incoming.element,
              counter.element,
            );

            if (Math.random() < 0.82) {
              const ang = rnd(0, Math.PI * 2);
              const spd = rnd(2.6, 7.2);
              const pal = Math.random() < 0.5 ? incPal : ctrPal;
              particlesRef.current.push({
                layer: 'front',
                kind: 'spark',
                x: clashX + push,
                y: clashY + rnd(-16, 16),
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                g: 0.06,
                drag: 0.94,
                life: rnd(200, 440),
                age: 0,
                size: pick([4, 8]),
                w: 0,
                h: 0,
                ramp: pal.sparkRamp,
                ink: pal.ink,
                outline: true,
                glowCore: true,
                shrink: true,
              });
            }
          } else if (phase === 'resolve-nullify') {
            if (
              (resolution.outcome === 'COUNTER_WALL_NULLIFY' ||
                resolution.outcome === 'DUAL_WALL_OVERLOAD') &&
              resolution.survivingCounterWallHp > 0
            ) {
              drawVerticalWall(toScreenX(ctrWallX), groundY, counter.stage1Form, counter.element, now, 1);
            } else if (
              (resolution.outcome === 'INCOMING_WALL_NULLIFY' ||
                resolution.outcome === 'DUAL_WALL_OVERLOAD') &&
              resolution.survivingIncomingWallHp > 0
            ) {
              drawVerticalWall(toScreenX(incWallX), groundY, incoming.stage1Form, incoming.element, now, 1);
            } else {
              // Crisp expanding pixel dissipation ring (replaces blurred white circle)
              const u = Math.min(1, elapsed / 850);
              if (u < 0.92) {
                const rad = snap(18 + easeOutExpo(u) * 52);
                const dotCount = 12;
                const clashSX = toScreenX(clashX);
                for (let i = 0; i < dotCount; i++) {
                  const a = (i / dotCount) * Math.PI * 2;
                  const rx = clashSX + Math.cos(a) * rad;
                  const ry = clashY + Math.sin(a) * rad;
                  const sz = u < 0.5 ? 8 : 4;
                  pxFine(frontCrispG, rx - sz / 2, ry - sz / 2, sz, sz, INK);
                  pxFine(frontCrispG, rx - sz / 2 + 2, ry - sz / 2 + 2, Math.max(2, sz - 4), Math.max(2, sz - 4), WHITE);
                }
              }
            }
          } else if (phase === 'resolve-standoff') {
            if (resolution.survivingIncomingWallHp > 0) {
              drawVerticalWall(toScreenX(incWallX), groundY, incoming.stage1Form, incoming.element, now, 1);
            }
            if (resolution.survivingCounterWallHp > 0) {
              drawVerticalWall(toScreenX(ctrWallX), groundY, counter.stage1Form, counter.element, now, 1);
            }
          } else if (phase === 'resolve-breach' || phase === 'resolve-surge') {
            const isIncomingWinner = resolution.winnerSide === 'incoming';
            const win = isIncomingWinner ? incoming : counter;
            const winPal = ELEMENT_PALETTES[win.element];
            const winDir = isIncomingWinner ? incDir : ctrDir;
            const targetWorldX = winDir > 0 ? p1X : p0X;
            const u = Math.min(1, elapsed / 850);
            const wx = clashX + (targetWorldX - clashX) * easeOutQuad(u);
            const sx = toScreenX(wx);
            const wy = clashY + (midY - clashY) * easeOutQuad(u);
            const whiteFlash = elapsed < 65;

            drawGroundShadowDither(sx, groundY, winPal, 46, 0.9);

            if (phase === 'resolve-surge') {
              drawPowerSurgeHalo(sx, wy, now);
            }
            drawPhenomenonShape(
              sx,
              wy,
              win.stage1Form,
              win.element,
              now,
              winDir,
              phase === 'resolve-surge' ? 1.24 : 1.04,
              1,
              whiteFlash,
            );

            if (Math.random() < 0.82) {
              particlesRef.current.push({
                layer: 'front',
                kind: 'blade',
                x: wx - winDir * rnd(8, 22),
                y: wy + rnd(-16, 16),
                vx: -winDir * rnd(2.2, 5.0),
                vy: rnd(-0.8, 0.8),
                g: 0,
                drag: 0.94,
                life: rnd(200, 400),
                age: 0,
                size: 4,
                w: 14,
                h: 4,
                ramp:
                  phase === 'resolve-surge'
                    ? [WHITE, GOLD_CORE, GOLD_LIGHT, GOLD_MID]
                    : winPal.sparkRamp,
                ink: winPal.ink,
                outline: true,
                glowCore: true,
                shrink: true,
              });
            }
          }
        } else {
          // Standing defensive Stationary walls (hidden during their own initial spawn)
          if (!hideCharsRef.current) {
            for (const fighter of curFighters) {
              if (!fighter.activeWall) continue;
              if (
                act &&
                act.mode === 'STATIONARY' &&
                act.caster === fighter.id &&
                act.phase === 'spawning'
              ) {
                continue;
              }
              const wallX = getWallWorldX(fighter.id, fw, p0X, p1X, hideCharsRef.current);
              drawVerticalWall(
                toScreenX(wallX),
                groundY,
                fighter.activeWall.form,
                fighter.activeWall.element,
                now,
                1,
              );
            }
          }

          if (act && act.phase !== 'idle' && act.phase !== 'fizzle') {
            const pts = getSpellRunwayPoints(
              act.caster,
              act.target,
              act.mode,
              fw,
              p0X,
              p1X,
              hideCharsRef.current,
            );
            const { dir } = pts;
            const toAnchor = getAnchor(act.target, 0.5, 0.56);
            const from = {
              x: pts.fromX,
              y: act.mode === 'STATIONARY' ? groundY - 64 : toAnchor.y,
            };
            const to = {
              x: pts.toX,
              y: toAnchor.y,
            };
            const hoverPos = { x: pts.hoverX, y: toAnchor.y };
            const actPal = ELEMENT_PALETTES[act.element];

            if (act.phase === 'spawning') {
              const u = Math.min(1, (now - spawnStartRef.current) / 1450);
              const fromSX = toScreenX(from.x);
              if (act.mode === 'STATIONARY') {
                drawSummonCircle(fromSX, groundY - 24, act.element, u, now);
                drawVerticalWall(fromSX, groundY, act.stage1Form, act.element, now, u);
              } else {
                drawSummonCircle(fromSX, from.y, act.element, u, now);
                if (Math.random() < 0.78) {
                  const ang = Math.random() * Math.PI * 2;
                  const dist = rnd(42, 76);
                  const speed = rnd(2.2, 4.4);
                  particlesRef.current.push({
                    layer: 'front',
                    kind: 'spark',
                    x: from.x + Math.cos(ang) * dist,
                    y: from.y + Math.sin(ang) * dist,
                    vx: -Math.cos(ang) * speed,
                    vy: -Math.sin(ang) * speed,
                    g: 0,
                    drag: 0.94,
                    life: rnd(240, 420),
                    age: 0,
                    size: pick([4, 8]),
                    w: 0,
                    h: 0,
                    ramp: actPal.sparkRamp,
                    ink: actPal.ink,
                    outline: true,
                    glowCore: true,
                    shrink: true,
                  });
                }
                const sc = u < 0.78 ? 0.22 + (u / 0.78) * 0.94 : 1.16 - ((u - 0.78) / 0.22) * 0.16;
                drawGroundShadowDither(fromSX, groundY, actPal, 38, 0.85);
                drawPhenomenonShape(
                  fromSX,
                  from.y,
                  act.stage1Form,
                  act.element,
                  now,
                  dir,
                  sc,
                  Math.min(1, 0.35 + u * 0.85),
                );
              }
            } else if (act.mode === 'STATIONARY') {
              if (!curFighters[act.caster].activeWall) {
                drawVerticalWall(toScreenX(from.x), groundY, act.stage1Form, act.element, now, 1);
              }
            } else if (
              act.phase === 'launching' ||
              act.phase === 'hover' ||
              act.phase === 'resuming-impact'
            ) {
              let flightU: number;
              if (act.phase === 'launching') {
                flightU = evalLaunchFlightU(now - flightStartRef.current, ARENA_LAUNCH_MS);
              } else if (act.phase === 'hover') {
                const sm = reactionSlowMoRef.current;
                let slowP: number;
                if (sm?.untimed) {
                  slowP = Math.min(0.85, Math.max(0, (now - hoverStartRef.current) / 18000));
                } else if (sm?.active && sm.openedAtMs !== undefined) {
                  slowP = Math.min(1, Math.max(0, (now - sm.openedAtMs) / Math.max(1000, sm.totalSeconds * 1000)));
                } else if (sm?.active && sm.remainingMs !== undefined && sm.syncedAtMs !== undefined) {
                  const liveRem = Math.max(0, sm.remainingMs - (now - sm.syncedAtMs));
                  slowP = Math.min(1, Math.max(0, 1 - liveRem / Math.max(1000, sm.totalSeconds * 1000)));
                } else {
                  slowP = Math.min(1, Math.max(0, (now - hoverStartRef.current) / Math.max(1000, (sm?.totalSeconds ?? 5) * 1000)));
                }
                flightU = evalSlowMoFlightU(slowP);
              } else {
                flightU = evalResumeFlightU(
                  resumeStartURef.current,
                  now - resumeStartRef.current,
                  ARENA_RESUME_MS,
                );
              }
              currentFlightURef.current = Math.max(0, flightU);
              const bx = from.x + (to.x - from.x) * flightU;
              const arcLift =
                act.stage1Form === 'compress' ? evalCompressArcOffset(flightU, 96) : 0;
              const by = from.y + (to.y - from.y) * Math.max(0, flightU) - arcLift;
              const bsx = toScreenX(bx);
              const fsx = toScreenX(from.x);
              if (Math.random() < (act.phase === 'hover' ? 0.28 : 0.72)) {
                const isBack = Math.random() < 0.32;
                particlesRef.current.push({
                  layer: isBack ? 'back' : 'front',
                  kind: isBack
                    ? 'smoke'
                    : act.stage1Form === 'dash' || act.stage1Form === 'condense'
                      ? 'blade'
                      : 'spark',
                  x: bx - dir * rnd(8, 22),
                  y: by + rnd(-14, 14),
                  vx: -dir * rnd(1.6, 3.8),
                  vy: rnd(-0.6, 0.6),
                  g: 0,
                  drag: 0.95,
                  life: rnd(200, 400),
                  age: 0,
                  size: pick([4, 8]),
                  w: !isBack && (act.stage1Form === 'dash' || act.stage1Form === 'condense') ? 14 : 0,
                  h: !isBack && (act.stage1Form === 'dash' || act.stage1Form === 'condense') ? 4 : 0,
                  ramp: isBack ? actPal.smokeRamp : actPal.sparkRamp,
                  ink: actPal.ink,
                  outline: !isBack,
                  glowCore: !isBack && Math.random() < 0.35,
                  shrink: true,
                });
              }
              if (act.phase === 'hover') {
                // 2D fallback parity: cool slate time-freeze wash behind vivid spell + expanding entry ripple + frozen dust
                const hoverElapsed = Math.max(0, now - hoverStartRef.current);
                const washAlpha = Math.min(0.42, (hoverElapsed / 220) * 0.42);
                backCrispG.rect(0, 0, fw, fh).fill({ color: 0x1e2430, alpha: washAlpha });
                if (hoverElapsed < 380) {
                  const ru = hoverElapsed / 380;
                  const rRadius = 22 + (1 - Math.pow(1 - ru, 2)) * Math.max(fw, fh) * 0.72;
                  backCrispG
                    .circle(bsx, by, rRadius)
                    .stroke({ color: 0xeef6ff, width: Math.max(2, 7 * (1 - ru)), alpha: (1 - ru) * 0.85 });
                }
                for (let d = 0; d < 26; d++) {
                  const dx = ((d * 197 + 41) % Math.max(1, Math.round(fw)));
                  const dy = ((d * 131 + 29) % Math.max(1, Math.round(fh))) + Math.sin(now * 0.0012 + d) * 3;
                  backCrispG
                    .rect(snap(dx), snap(dy), d % 3 === 0 ? 4 : 3, d % 3 === 0 ? 4 : 3)
                    .fill({ color: 0xe2e8f0, alpha: 0.48 + 0.3 * Math.sin(now * 0.003 + d * 1.7) });
                }
              }
              drawGroundShadowDither(bsx, groundY, actPal, 38, 0.85);
              if (act.surged) {
                drawPowerSurgeHalo(bsx, by, now);
              }
              if (act.stage1Form === 'condense') {
                // Anchored continuous beam shaft in 2D fallback
                const beamX0 = Math.min(fsx, bsx);
                const beamW = Math.max(12, Math.abs(bsx - fsx));
                frontCrispG.rect(beamX0, by - 12, beamW, 24).fill({ color: actPal.ink });
                frontCrispG.rect(beamX0, by - 8, beamW, 16).fill({ color: actPal.mid });
                frontCrispG.rect(beamX0, by - 4, beamW, 8).fill({ color: actPal.core });
              }
              drawPhenomenonShape(bsx, by, act.stage1Form, act.element, now, dir, act.surged ? 1.18 : 1);
            } else if (act.phase === 'impact') {
              // 2-frame white-hot pixel starburst flash right on impact!
              const impElapsed = now - impactStartRef.current;
              if (impElapsed < 140) {
                const starArm = impElapsed < 65 ? 40 : 26;
                drawPixelStar(
                  frontCrispG,
                  toScreenX(to.x),
                  to.y,
                  starArm,
                  actPal.ink,
                  impElapsed < 65 ? WHITE : actPal.bright,
                  WHITE,
                );
              }
            } else if (act.phase === 'wave-sustain') {
              const cel = stepClock(now, 12);
              const sweepSX = toScreenX(to.x + Math.round(Math.sin(cel * 0.7) * 18));
              if (Math.random() < 0.74) {
                particlesRef.current.push({
                  layer: 'front',
                  kind: 'blade',
                  x: to.x - dir * rnd(20, 42),
                  y: to.y + rnd(-26, 26),
                  vx: dir * rnd(2.2, 5.4),
                  vy: rnd(-1.2, 1.2),
                  g: 0,
                  drag: 0.94,
                  life: rnd(240, 460),
                  age: 0,
                  size: 4,
                  w: 14,
                  h: 4,
                  ramp: actPal.sparkRamp,
                  ink: actPal.ink,
                  outline: true,
                  glowCore: true,
                  shrink: true,
                });
              }
              drawGroundShadowDither(sweepSX, groundY, actPal, 48, 0.9);
              drawPhenomenonShape(sweepSX, to.y, 'whirl', act.element, now, dir, 1.05);
            } else if (act.phase === 'stage2-approach' && act.stage2Form) {
              // Appear ahead of the target on the runway, materialize cleanly, then accelerate forward to strike!
              const stage2Start = {
                x: pts.stage2StartX,
                y: to.y,
              };
              const elapsed = Math.max(0, now - stage2StartRef.current);
              const FORM_MS = 220;
              const FLY_MS = 320;

              if (elapsed < FORM_MS) {
                const uForm = Math.min(1, elapsed / FORM_MS);
                const coilX = stage2Start.x - dir * Math.sin(uForm * Math.PI) * 8;
                const coilSX = toScreenX(coilX);
                drawSummonCircle(toScreenX(stage2Start.x), stage2Start.y, act.element, uForm, now);
                if (Math.random() < 0.72) {
                  const ang = Math.random() * Math.PI * 2;
                  const dist = rnd(28, 52);
                  const speed = rnd(2.0, 3.8);
                  particlesRef.current.push({
                    layer: 'front',
                    kind: 'spark',
                    x: stage2Start.x + Math.cos(ang) * dist,
                    y: stage2Start.y + Math.sin(ang) * dist,
                    vx: -Math.cos(ang) * speed,
                    vy: -Math.sin(ang) * speed,
                    g: 0,
                    drag: 0.94,
                    life: rnd(180, 300),
                    age: 0,
                    size: pick([4, 8]),
                    w: 0,
                    h: 0,
                    ramp: actPal.sparkRamp,
                    ink: actPal.ink,
                    outline: true,
                    glowCore: true,
                    shrink: true,
                  });
                }
                const sc = (0.42 + uForm * 0.68) * (act.surged ? 1.12 : 1);
                drawGroundShadowDither(coilSX, groundY, actPal, 40, 0.85);
                if (act.surged) {
                  drawPowerSurgeHalo(coilSX, stage2Start.y, now);
                }
                drawPhenomenonShape(
                  coilSX,
                  stage2Start.y,
                  act.stage2Form,
                  act.element,
                  now,
                  dir,
                  sc,
                  Math.min(1, 0.45 + uForm * 0.65),
                );
              } else {
                const uFly = Math.min(1, (elapsed - FORM_MS) / FLY_MS);
                const easeU = uFly * uFly;
                const bx = stage2Start.x + (to.x - stage2Start.x) * easeU;
                const by = stage2Start.y + (to.y - stage2Start.y) * easeU;
                const bsx = toScreenX(bx);
                if (Math.random() < 0.8) {
                  const isBack = Math.random() < 0.3;
                  const isLinear = act.stage2Form === 'dash' || act.stage2Form === 'condense';
                  particlesRef.current.push({
                    layer: isBack ? 'back' : 'front',
                    kind: isBack ? 'smoke' : isLinear ? 'blade' : 'spark',
                    x: bx - dir * rnd(8, 22),
                    y: by + rnd(-14, 14),
                    vx: -dir * rnd(1.8, 4.2),
                    vy: rnd(-0.6, 0.6),
                    g: 0,
                    drag: 0.95,
                    life: rnd(180, 360),
                    age: 0,
                    size: pick([4, 8]),
                    w: !isBack && isLinear ? 14 : 0,
                    h: !isBack && isLinear ? 4 : 0,
                    ramp: isBack ? actPal.smokeRamp : actPal.sparkRamp,
                    ink: actPal.ink,
                    outline: !isBack,
                    glowCore: !isBack && Math.random() < 0.4,
                    shrink: true,
                  });
                }
                drawGroundShadowDither(bsx, groundY, actPal, 42, 0.88);
                if (act.surged) {
                  drawPowerSurgeHalo(bsx, by, now);
                }
                drawPhenomenonShape(
                  bsx,
                  by,
                  act.stage2Form,
                  act.element,
                  now,
                  dir,
                  act.surged ? 1.18 : 1.08,
                );
              }
            } else if (act.phase === 'stage2' && act.stage2Form) {
              // Crisp white-hot impact flash & burst right as the flying Stage 2 shape connects
              const impElapsed = now - impactStartRef.current;
              const toSX = toScreenX(to.x);
              if (impElapsed < 170) {
                const fadeAlpha =
                  impElapsed < 70 ? 1 : Math.max(0, 1 - (impElapsed - 70) / 100);
                drawGroundShadowDither(toSX, groundY, actPal, 46, 0.85 * fadeAlpha);
                drawPhenomenonShape(
                  toSX,
                  to.y,
                  act.stage2Form,
                  act.element,
                  now,
                  dir,
                  impElapsed < 70 ? 1.16 : 1.04,
                  fadeAlpha,
                  impElapsed < 70,
                );
              }
              if (impElapsed < 160) {
                const starArm = impElapsed < 70 ? 44 : 28;
                drawPixelStar(
                  frontCrispG,
                  toSX,
                  to.y,
                  starArm,
                  actPal.ink,
                  impElapsed < 70 ? WHITE : actPal.bright,
                  WHITE,
                );
              }
            }
          }

          // Live layered elemental status & knockdown VFX over visible wizards
          drawCharacterStatusFx(now);
        }

        // Update & render layered pixel particles (world-space X translated by camera scrollPx!)
        particlesRef.current = particlesRef.current.filter((p) => {
          p.age += dt * 16.67;
          return p.age < p.life;
        });

        for (const p of particlesRef.current) {
          p.vx *= Math.pow(p.drag, dt);
          p.vy = p.vy * Math.pow(p.drag, dt) + p.g * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;

          const norm = Math.min(0.999, p.age / p.life);
          const rampIdx = Math.floor(norm * p.ramp.length);
          const color = p.ramp[rampIdx] ?? p.ramp[p.ramp.length - 1];

          // Step pixel dimensions cleanly down over lifetime instead of linear alpha fade
          const sizeScale = !p.shrink ? 1 : norm < 0.55 ? 1 : norm < 0.82 ? 0.65 : 0.4;
          const pw = Math.max(4, snap((p.w || p.size) * sizeScale));
          const ph = Math.max(4, snap((p.h || p.size) * sizeScale));
          const sx = snap(p.x - scrollPx);
          const sy = snap(p.y);
          if (sx < -48 || sx > fw + 48) continue;
          const g = p.layer === 'back' ? backCrispG : frontCrispG;
          const alpha = p.layer === 'back' ? (norm < 0.7 ? 0.85 : 0.55) : 1;

          if (p.glowCore && norm < 0.45) {
            pxCoreGlow(sx + pw * 0.5, sy + ph * 0.5, Math.max(pw, ph) * 0.9, color, 0.18);
          }
          if (p.outline) {
            pxFine(g, sx - 2, sy - 2, pw + 4, ph + 4, p.ink, alpha);
          }
          pxFine(g, sx, sy, pw, ph, color, alpha);
        }
      });
    };

    void initPixi();

    return () => {
      destroyed = true;
      appRef.current = null;
      if (initialized) {
        try {
          (app as unknown as { __gmResizeObserver?: ResizeObserver }).__gmResizeObserver?.disconnect();
          app.destroy(true, { children: true });
        } catch {
          // Ignore teardown errors if WebGL context already lost
        }
      }
    };
  }, [mageLRef, mageRRef, cameraRef]);

  // Pause WebGL ticker while off-screen on the Drawing Page to keep mobile GPU & ML inference crisp
  useEffect(() => {
    const app = appRef.current;
    if (!app) return;
    if (active) {
      const host = hostRef.current;
      if (host) {
        const w = Math.max(1, Math.round(host.clientWidth));
        const h = Math.max(1, Math.round(host.clientHeight));
        if (app.renderer.width !== w || app.renderer.height !== h) {
          app.renderer.resize(w, h);
        }
      }
      if (!app.ticker.started) app.ticker.start();
    } else {
      if (app.ticker.started) app.ticker.stop();
    }
  }, [active]);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full"
    />
  );
};
