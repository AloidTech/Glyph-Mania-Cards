import type { MovementMode } from './types';

/** Total horizontal span of the side-scrolling arena runway as a multiple of viewport width. */
export const ARENA_RUNWAY_SPAN = 2.6;

/** Launch flight duration (ms) across the long runway before hovering for counter-cast. */
export const ARENA_LAUNCH_MS = 1020;

/** Final charge duration (ms) from mid-runway hover into the defending wizard. */
export const ARENA_RESUME_MS = 520;

/** Shared mutable camera state synchronized across DOM, PixiJS, and Three.js layers. */
export interface ArenaCameraState {
  /** Current smoothed horizontal scroll in viewport pixels [0 .. (ARENA_RUNWAY_SPAN - 1) * viewW]. */
  scrollPx: number;
  /** Desired horizontal scroll target in viewport pixels. */
  targetScrollPx: number;
  /** Current viewport width & height in CSS pixels. */
  viewW: number;
  viewH: number;
  /** Total runway width in CSS pixels (viewW * ARENA_RUNWAY_SPAN). */
  runwayW: number;
  /** Measured or fallback runway world X center of Player 1 and Player 2. */
  p0WorldX: number;
  p1WorldX: number;
}

export const easeOutQuad = (t: number): number => 1 - (1 - t) * (1 - t);

export function getRunwayWidth(viewW: number): number {
  return Math.max(1, viewW) * ARENA_RUNWAY_SPAN;
}

export function getMaxCameraScroll(viewW: number): number {
  return Math.max(0, getRunwayWidth(viewW) - viewW);
}

/** Clamps a desired runway world X to sit cleanly at the horizontal center of the viewport. */
export function clampCameraScroll(centerWorldX: number, viewW: number): number {
  const maxScroll = getMaxCameraScroll(viewW);
  return Math.max(0, Math.min(maxScroll, centerWorldX - viewW * 0.5));
}

/** Default runway world X for each wizard when DOM measurement is not yet available. */
export function getDefaultMageWorldX(idx: 0 | 1, viewW: number): number {
  const runwayW = getRunwayWidth(viewW);
  const inset = viewW < 520 ? Math.max(54, viewW * 0.14) : Math.max(92, viewW * 0.11);
  return idx === 0 ? inset : runwayW - inset;
}

export function getCastClearancePx(mode: MovementMode, viewW: number): number {
  if (mode === 'STATIONARY') {
    return viewW < 520 ? 64 : 96;
  }
  return viewW < 520 ? 44 : 68;
}

export function getWallWorldX(
  ownerId: 0 | 1,
  viewW: number,
  p0WorldX: number,
  p1WorldX: number,
  hideCharacters: boolean,
): number {
  const runwayW = getRunwayWidth(viewW);
  if (hideCharacters) {
    return ownerId === 0 ? runwayW * 0.36 : runwayW * 0.64;
  }
  const anchorX = ownerId === 0 ? p0WorldX : p1WorldX;
  const towardCenter = ownerId === 0 ? 1 : -1;
  const clearance = getCastClearancePx('STATIONARY', viewW);
  return Math.max(64, Math.min(runwayW - 64, anchorX + towardCenter * clearance));
}

export interface SpellRunwayPoints {
  dir: 1 | -1;
  fromX: number;
  hoverX: number;
  toX: number;
  stage2StartX: number;
}

/** Computes exact caster origin, mid-runway hover, target impact, and Stage 2 spawn points in runway world X. */
export function getSpellRunwayPoints(
  caster: 0 | 1,
  target: 0 | 1,
  mode: MovementMode,
  viewW: number,
  p0WorldX: number,
  p1WorldX: number,
  hideCharacters: boolean,
): SpellRunwayPoints {
  const runwayW = getRunwayWidth(viewW);
  const dir: 1 | -1 = caster === 0 ? 1 : -1;
  const casterX = caster === 0 ? p0WorldX : p1WorldX;
  const targetX = target === 0 ? p0WorldX : p1WorldX;
  const clearance = getCastClearancePx(mode, viewW);

  const fallbackFromX = dir > 0 ? viewW * 0.2 : runwayW - viewW * 0.2;
  const fromX = hideCharacters
    ? fallbackFromX
    : Math.max(48, Math.min(runwayW - 48, casterX + dir * clearance));

  // Hover slightly past runway midpoint so launch covers >1.1x full viewport widths and resume covers ~1.0x
  const hoverX = dir > 0 ? runwayW * 0.54 : runwayW * 0.46;

  // Stage 2 materializes clearly ahead of the target and rockets in across the final stretch
  const stage2Offset = Math.max(130, Math.min(290, viewW * 0.42));
  const stage2StartX = Math.max(56, Math.min(runwayW - 56, targetX - dir * stage2Offset));

  return {
    dir,
    fromX,
    hoverX,
    toX: targetX,
    stage2StartX,
  };
}

export interface ClashRunwayPoints {
  incDir: 1 | -1;
  ctrDir: 1 | -1;
  incStartX: number;
  ctrStartX: number;
  incWallX: number;
  ctrWallX: number;
  clashX: number;
}

export function getClashRunwayPoints(
  incomingCaster: 0 | 1,
  incomingMode: MovementMode,
  counterCaster: 0 | 1,
  counterMode: MovementMode,
  viewW: number,
  p0WorldX: number,
  p1WorldX: number,
  hideCharacters: boolean,
): ClashRunwayPoints {
  const runwayW = getRunwayWidth(viewW);
  const incDir: 1 | -1 = incomingCaster === 0 ? 1 : -1;
  const ctrDir: 1 | -1 = incDir === 1 ? -1 : 1;

  const incWallX = getWallWorldX(incomingCaster, viewW, p0WorldX, p1WorldX, hideCharacters);
  const ctrWallX = getWallWorldX(counterCaster, viewW, p0WorldX, p1WorldX, hideCharacters);

  const incIsWall = incomingMode === 'STATIONARY';
  const ctrIsWall = counterMode === 'STATIONARY';

  const clashX =
    ctrIsWall && !incIsWall
      ? ctrWallX
      : incIsWall && !ctrIsWall
        ? incWallX
        : runwayW * 0.5;

  // Spawn projectile contenders cleanly off the flanks of the clash corridor so both streak into frame!
  const approachSpan = Math.max(viewW * 0.48, 220);
  const incStartX = Math.max(
    64,
    Math.min(runwayW - 64, clashX - incDir * approachSpan),
  );
  const ctrStartX = Math.max(
    64,
    Math.min(runwayW - 64, clashX - ctrDir * approachSpan),
  );

  return {
    incDir,
    ctrDir,
    incStartX,
    ctrStartX,
    incWallX,
    ctrWallX,
    clashX,
  };
}

/** Shared launch progression curve: brief snap-back coil on first 10%, then smooth fast surge down the runway. */
export function evalLaunchSurgeU(elapsedMs: number, durationMs = ARENA_LAUNCH_MS): number {
  const u = Math.max(0, Math.min(1, elapsedMs / Math.max(1, durationMs)));
  if (u < 0.1) {
    return -(u / 0.1) * 0.04;
  }
  return easeOutQuad((u - 0.1) / 0.9);
}
