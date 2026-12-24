import type { MovementMode } from './types';

/** Total horizontal span of the side-scrolling arena runway as a multiple of viewport width. */
export const ARENA_RUNWAY_SPAN = 1.36;

/** Initial fast launch duration (ms) from caster portal until cinematic time-slow begins before mid-runway. */
export const ARENA_LAUNCH_MS = 620;

/** Final charge duration (ms) snapping back to full speed from slow-motion into the defending wizard. */
export const ARENA_RESUME_MS = 420;

/** Normalized flight fraction [0..1] where cinematic time-slow kicks in (clearly before midpoint 0.50). */
export const ARENA_SLOWMO_START_U = 0.36;

/** Normalized flight fraction [0..1] reached as the reaction window expires (just past midpoint 0.50). */
export const ARENA_SLOWMO_END_U = 0.62;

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

/** Computes exact caster origin, mid-runway slow-mo entry, target impact, and Stage 2 spawn points in runway world X. */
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

  const hoverX = fromX + (targetX - fromX) * ARENA_SLOWMO_START_U;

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

/** Shared launch progression curve: brief snap-back coil on first 8%, then smooth cubic deceleration into bullet-time. */
export function evalLaunchSurgeU(elapsedMs: number, durationMs = ARENA_LAUNCH_MS): number {
  const u = Math.max(0, Math.min(1, elapsedMs / Math.max(1, durationMs)));
  if (u < 0.08) {
    return -(u / 0.08) * 0.03;
  }
  const t = (u - 0.08) / 0.92;
  return 1 - Math.pow(1 - t, 3);
}

/** Normalized full-runway position [0 .. ARENA_SLOWMO_START_U] during initial fast launch. */
export function evalLaunchFlightU(elapsedMs: number, durationMs = ARENA_LAUNCH_MS): number {
  return evalLaunchSurgeU(elapsedMs, durationMs) * ARENA_SLOWMO_START_U;
}

/**
 * Normalized full-runway position [ARENA_SLOWMO_START_U .. ARENA_SLOWMO_END_U] during the
 * cinematic reaction-window time-slow, scaled linearly to the reaction timer so the spell
 * glides smoothly from before mid-runway to just past midpoint right as time runs out.
 */
export function evalSlowMoFlightU(slowProgress: number): number {
  const p = Math.max(0, Math.min(1, slowProgress));
  return ARENA_SLOWMO_START_U + (ARENA_SLOWMO_END_U - ARENA_SLOWMO_START_U) * p;
}

/**
 * Normalized full-runway position [startU .. 1.0] when time snaps back to normal speed
 * after Take Hit or reaction timeout, accelerating cleanly from the exact slow-mo position.
 */
export function evalResumeFlightU(
  startU: number,
  elapsedMs: number,
  durationMs = ARENA_RESUME_MS,
): number {
  const t = Math.max(0, Math.min(1, elapsedMs / Math.max(1, durationMs)));
  const clampedStart = Math.max(0, Math.min(0.98, startU));
  // Rapidly accelerates out of slow-motion and drives hard into impact at t = 1
  const ease = t * t * (1.55 - 0.55 * t);
  return clampedStart + (1 - clampedStart) * ease;
}

/**
 * True parabolic gravity arc across the ENTIRE runway flight u ∈ [0..1] for Compress (orb) spells:
 * rises smoothly during launch, crests right across mid-runway during slow-motion (apex at u = 0.5),
 * and dives down onto the target when time resumes.
 */
export function evalCompressArcOffset(u: number, peakHeight: number): number {
  const uc = Math.max(0, Math.min(1, u));
  return 4 * uc * (1 - uc) * peakHeight;
}

/** Tangent slope dy/dx of the Compress parabolic arc for subtle pitching along trajectory. */
export function evalCompressArcSlope(u: number, peakHeight: number, runwaySpan: number): number {
  const uc = Math.max(0, Math.min(1, u));
  return (4 * (1 - 2 * uc) * peakHeight) / Math.max(1, Math.abs(runwaySpan));
}
