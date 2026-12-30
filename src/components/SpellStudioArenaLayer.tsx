import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  ARENA_3D_CAST_Y,
  ARENA_3D_GROUND_Y,
  ARENA_3D_HUD_Y,
  ARENA_3D_WIZARD_X,
  createArena3DStage,
  createWizard3DModel,
  updateWizard3DAnimation,
  type ArenaSkyTheme,
} from '../engine/arena3dWorld';
import {
  ARENA_LAUNCH_MS,
  ARENA_RESUME_MS,
  ARENA_SLOWMO_START_U,
  easeOutQuad,
  evalCompressArcOffset,
  evalCompressArcSlope,
  evalLaunchFlightU,
  evalResumeFlightU,
  evalSlowMoFlightU,
} from '../engine/arenaRunway';
import { retroAudio } from '../engine/audio';
import {
  BLIT_FRAGMENT_SHADER,
  BLIT_VERTEX_SHADER,
  DEFAULT_SPELL_VFX_SETTINGS,
  FORM_MODEL_RECIPES,
  SPELL_ELEMENT_PRESETS,
  SpellStudioTextureCache,
  createClashRaysMaterial,
  createDualShellSpellRig,
  createFrozenDustMaterial,
  detectSoftwareWebGL,
  getSpellElementPaletteHexes,
  pickRandomCastCameraPlan,
  pickRandomClashPreset,
  pickRandomImpactPreset,
  updateSpellRigUniforms,
  type ActivationCameraPreset,
  type CastCameraPlan,
  type ClashCameraPreset,
  type DualShellSpellRig,
  type ImpactCameraPreset,
  type TravelSlowMoCameraPreset,
} from '../engine/spellStudioVfx';
import {
  createDamageEffectRig,
  createFloorBeamRig,
  type DamageEffectRig,
  type FloorBeamRig,
} from '../engine/spellDamageVfx';
import type { ElementId, FormKey, WizardReactionState } from '../engine/types';
import type {
  ArenaActionVisual,
  ArenaClashVisual,
  ArenaFighterState,
} from './ArenaScene';

export type ArenaCameraMode = 'cinema' | 'side';

export interface ReactionSlowMoState {
  active: boolean;
  totalSeconds: number;
  openedAtMs?: number;
  remainingMs?: number;
  syncedAtMs?: number;
  untimed?: boolean;
}

interface SpellStudioArenaLayerProps {
  active: boolean;
  fighters: [ArenaFighterState, ArenaFighterState];
  activePlayer: 0 | 1;
  /** Explicit round/match winner (0 | 1) or 'both' on a clash draw/nullify so the camera frames cleanly. */
  focusPlayer?: 0 | 1 | 'both' | null;
  castingPlayer: 0 | 1 | null;
  hitPlayer: 0 | 1 | null;
  wizardReactions: [WizardReactionState, WizardReactionState];
  actionVisual: ArenaActionVisual | null;
  clashVisual: ArenaClashVisual | null;
  reactionSlowMo?: ReactionSlowMoState;
  hideCharacters: boolean;
  cameraMode: ArenaCameraMode;
  nightMode?: boolean;
  p0HudRef: React.RefObject<HTMLDivElement | null>;
  p1HudRef: React.RefObject<HTMLDivElement | null>;
  onReadyChange?: (ready: boolean) => void;
}

const MAX_PARTICLES = 320;
const PIXEL_HEIGHT = DEFAULT_SPELL_VFX_SETTINGS.pixelHeight;
const PALETTE_STEPS = DEFAULT_SPELL_VFX_SETTINGS.paletteSteps;
const CAMERA_FOV = 43;
const SIDE_CAMERA_FOV = 41;
const SIDE_CAMERA_Z = 13.4;
const SIDE_CAMERA_Y = 0.78;
const SIDE_LOOK_Y = -0.18;

const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

// Reusable scratch math objects outside the render loop (zero GC churn)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _camOffset = new THREE.Vector3();
const _camGoalPos = new THREE.Vector3(-4.5, 1.55, 10.6);

/**
 * Applies one of the dynamic 3D hit camera angles around a struck wizard, writing into
 * `_camGoalPos` and `_camGoalLook` with safe ground clearance and returning `{ fov, damp }`.
 */
function applyImpactCameraAngle(
  preset: ImpactCameraPreset,
  targetX: number,
  dir: number,
  u: number,
  isStage2 = false,
): { fov: number; damp: number } {
  const s2Lift = isStage2 ? u * 0.42 : 0;
  switch (preset) {
    case 'target-front':
      _camGoalPos.set(
        targetX + dir * (3.1 + u * 0.45),
        ARENA_3D_CAST_Y + 1.18 + (isStage2 ? 0.14 : 0),
        3.55 + u * 0.4,
      );
      _camGoalLook.set(targetX - dir * 0.32, ARENA_3D_CAST_Y + s2Lift, 0);
      return { fov: 48 + (1 - u) * 4.0, damp: 10.5 };
    case 'impact-close':
      _camGoalPos.set(
        targetX - dir * 2.25,
        ARENA_3D_CAST_Y + 0.85 + (isStage2 ? 0.1 : 0),
        5.5 + u * 0.45,
      );
      _camGoalLook.set(targetX, ARENA_3D_CAST_Y + s2Lift, 0);
      return { fov: 45 + (1 - u) * 4.0, damp: 10.5 };
    case 'high-angle-crash':
      _camGoalPos.set(
        targetX - dir * (2.85 - u * 0.35),
        ARENA_3D_CAST_Y + 3.25,
        6.3 + u * 0.45,
      );
      _camGoalLook.set(targetX, ARENA_3D_GROUND_Y + 1.15 + s2Lift, 0);
      return { fov: 45 + (1 - u) * 3.0, damp: 10.0 };
    case 'low-worm-hero':
      _camGoalPos.set(
        targetX - dir * (3.1 + u * 0.35),
        ARENA_3D_GROUND_Y + 0.92 + (isStage2 ? u * 0.58 : u * 0.16),
        7.4 - u * 0.35,
      );
      _camGoalLook.set(
        targetX + dir * 0.18,
        ARENA_3D_CAST_Y + 0.32 + (isStage2 ? u * 0.52 : 0),
        0,
      );
      return { fov: 53 + (1 - u) * 3.5, damp: 10.5 };
    case 'rear-flank-snap':
      _camGoalPos.set(
        targetX + dir * (2.65 + u * 0.4),
        ARENA_3D_CAST_Y + 1.38 + (isStage2 ? 0.12 : 0),
        4.75 + u * 0.3,
      );
      _camGoalLook.set(targetX - dir * 0.45, ARENA_3D_CAST_Y + s2Lift, 0);
      return { fov: 47 + (1 - u) * 3.5, damp: 10.5 };
    case 'orbit-whip': {
      const ang = (-0.38 + u * 0.76) * dir;
      const rad = 5.65;
      _camGoalPos.set(
        targetX + Math.sin(ang) * rad,
        ARENA_3D_CAST_Y + 1.05 + (isStage2 ? u * 0.45 : 0.12),
        Math.cos(ang) * rad,
      );
      _camGoalLook.set(targetX, ARENA_3D_CAST_Y + s2Lift, 0);
      return { fov: 46 + (1 - u) * 4.0, damp: 11.5 };
    }
    case 'overhead-birds-eye':
      _camGoalPos.set(
        targetX - dir * (1.15 - u * 0.55),
        ARENA_3D_CAST_Y + 7.2 - u * 0.75,
        2.55 + u * 0.35,
      );
      _camGoalLook.set(targetX, ARENA_3D_CAST_Y + 0.08 + s2Lift * 0.5, 0);
      return { fov: 47 + (1 - u) * 3.0, damp: 10.0 };
    case 'dutch-ground-slam':
      _camGoalPos.set(
        targetX + dir * (2.35 + u * 0.45),
        ARENA_3D_GROUND_Y + 0.86 + (isStage2 ? u * 0.55 : u * 0.2),
        6.4 + u * 0.35,
      );
      _camGoalLook.set(targetX - dir * 0.25, ARENA_3D_CAST_Y + 0.44 + s2Lift, 0);
      return { fov: 54 + (1 - u) * 3.5, damp: 11.0 };
    case 'sky-drop-zoom':
      _camGoalPos.set(
        targetX - dir * (2.6 - u * 0.7),
        ARENA_3D_CAST_Y + 5.6 - u * 2.4,
        5.3 - u * 0.85,
      );
      _camGoalLook.set(targetX + dir * 0.12, ARENA_3D_CAST_Y + 0.12 + s2Lift, 0);
      return { fov: 46 + (1 - u) * 3.5, damp: 10.8 };
    case 'reverse-whip-pan': {
      const ang = (0.48 - u * 0.92) * dir;
      const rad = 5.3;
      _camGoalPos.set(
        targetX + Math.sin(ang) * rad,
        ARENA_3D_CAST_Y + 1.55 - u * 0.35 + (isStage2 ? 0.25 : 0),
        Math.cos(ang) * rad,
      );
      _camGoalLook.set(targetX - dir * 0.18, ARENA_3D_CAST_Y + s2Lift, 0);
      return { fov: 47 + (1 - u) * 3.5, damp: 11.2 };
    }
    case 'wide-horizon-pan':
    default:
      _camGoalPos.set(
        targetX - dir * (2.1 - u * 0.85),
        ARENA_3D_CAST_Y + 1.18 + (isStage2 ? 0.12 : 0),
        7.9 - u * 0.45,
      );
      _camGoalLook.set(targetX + dir * 0.25, ARENA_3D_CAST_Y + 0.18 + s2Lift, 0);
      return { fov: 52 + (1 - u) * 3.5, damp: 9.5 };
  }
}

/**
 * Summon + Initial Fire 3D camera controller (shared across `spawning` and `launching` so
 * summoning and the first muzzle burst stay on one cohesive caster angle before Travel takes over).
 */
function applyActivationCameraAngle(
  preset: ActivationCameraPreset,
  casterX: number,
  fromX: number,
  tipX: number,
  dir: number,
  animU: number,
  isLaunch = false,
): { fov: number; damp: number } {
  const launchLead = isLaunch
    ? THREE.MathUtils.clamp((tipX - fromX) * dir * 0.45, 0, 2.8)
    : 0;
  switch (preset) {
    case 'low-hero':
      _camGoalPos.set(
        fromX + dir * (3.35 - animU * 0.35 + launchLead * 0.38),
        ARENA_3D_GROUND_Y + 0.92 + animU * 0.22,
        6.6 + (isLaunch ? 0.55 : 0),
      );
      _camGoalLook.set(casterX + dir * (1.45 + launchLead * 0.62), ARENA_3D_CAST_Y + 0.16, 0);
      return { fov: 48 - animU * 1.5, damp: 9.0 };
    case 'overhead-summon':
      _camGoalPos.set(
        casterX + dir * (1.35 + animU * 0.55 + launchLead * 0.55),
        ARENA_3D_CAST_Y + 7.2 - animU * 0.65,
        2.85 + animU * 0.25,
      );
      _camGoalLook.set(fromX + dir * (0.45 + launchLead * 0.7), ARENA_3D_CAST_Y, 0);
      return { fov: 47 - animU * 2.0, damp: 9.0 };
    case 'portal-closeup':
      _camGoalPos.set(
        fromX + dir * (2.55 - animU * 0.3 + launchLead * 0.45),
        ARENA_3D_CAST_Y + 0.62 - animU * 0.1,
        3.95 - animU * 0.2 + (isLaunch ? 0.65 : 0),
      );
      _camGoalLook.set(casterX + dir * (1.1 + launchLead * 0.65), ARENA_3D_CAST_Y + 0.04, 0);
      return { fov: 45 - animU * 2.0, damp: 9.0 };
    case 'diagonal-crane':
      _camGoalPos.set(
        casterX - dir * (1.65 - animU * 0.75 - launchLead * 0.5),
        ARENA_3D_CAST_Y + 3.6 - animU * 0.45,
        6.35 - animU * 0.35 + (isLaunch ? 0.5 : 0),
      );
      _camGoalLook.set(fromX + dir * (1.45 + launchLead * 0.7), ARENA_3D_CAST_Y - 0.04, 0);
      return { fov: 46 - animU * 1.5, damp: 9.0 };
    case 'tight-arc':
    default: {
      const arcAngle = (animU - 0.5) * 0.68;
      _camGoalPos.set(
        fromX + dir * launchLead * 0.5 + Math.sin(arcAngle) * 3.9 * dir,
        ARENA_3D_CAST_Y + 0.98,
        Math.cos(arcAngle) * 5.6 + 1.2 + (isLaunch ? 0.45 : 0),
      );
      _camGoalLook.set(fromX + dir * (0.65 + launchLead * 0.65), ARENA_3D_CAST_Y, 0);
      return { fov: 45, damp: 9.0 };
    }
  }
}

/**
 * Travel 3D camera controller (spans slow-mo reaction window & final charge across the runway),
 * keeping the traveling spell, its tail, and its trajectory prominently centered before Hit cuts to `applyImpactCameraAngle`.
 */
function applyUnifiedTravelCameraAngle(
  preset: TravelSlowMoCameraPreset,
  _casterX: number,
  targetX: number,
  tipX: number,
  spellY: number,
  dir: number,
  flightU: number,
  impactU: number,
  parryEntryPunch: number,
): { fov: number; damp: number } {
  const clampedFlight = THREE.MathUtils.clamp(flightU, 0, 1);
  const clampedImpact = THREE.MathUtils.clamp(impactU, 0, 1);
  const spellFocus = tipX - dir * 0.85;
  const towardDefender = THREE.MathUtils.lerp(tipX, targetX, 0.24);
  const focusX = THREE.MathUtils.lerp(
    spellFocus,
    THREE.MathUtils.lerp(towardDefender, targetX, clampedImpact * 0.75),
    THREE.MathUtils.smoothstep(clampedFlight, 0.55, 0.98),
  );
  const focusY = THREE.MathUtils.lerp(spellY, ARENA_3D_CAST_Y, 0.22 + clampedImpact * 0.78);
  const spanDist = Math.abs(targetX - tipX);
  const baseZ = THREE.MathUtils.clamp(8.4 + spanDist * 0.22, 8.8, 11.2);
  const punchPull = parryEntryPunch * 0.24;
  const damp = 4.6;

  switch (preset) {
    case 'overhead-tactical':
      _camGoalPos.set(
        focusX - dir * (0.45 - clampedFlight * 0.35),
        Math.max(6.4, focusY + 6.9 - clampedFlight * 0.75 - punchPull * 0.35),
        THREE.MathUtils.clamp(4.6 + spanDist * 0.18, 4.6, 6.6) - clampedFlight * 0.35,
      );
      _camGoalLook.set(focusX, focusY - 0.06, 0);
      return { fov: 44.0 - clampedFlight * 2.5 - parryEntryPunch * 1.4, damp };
    case 'low-ground-skimmer':
      // Zoomed-out low ground angle so the entire spell silhouette, tail, and path stay clearly visible
      _camGoalPos.set(
        focusX - dir * (1.85 - clampedFlight * 0.65),
        ARENA_3D_GROUND_Y + 0.92 + clampedFlight * 0.16,
        Math.max(11.6, baseZ + 3.0 - clampedFlight * 0.45 - punchPull),
      );
      _camGoalLook.set(focusX + dir * 0.25, focusY + 0.16, 0);
      return { fov: 46.5 - clampedFlight * 1.8 - parryEntryPunch * 1.2, damp };
    case 'aerial-diagonal':
      _camGoalPos.set(
        focusX - dir * (2.6 - clampedFlight * 0.8),
        Math.max(3.6, focusY + 3.4 - clampedFlight * 0.35),
        baseZ + 0.35 - clampedFlight * 0.8 - punchPull,
      );
      _camGoalLook.set(focusX + dir * 0.18, focusY - 0.05, 0);
      return { fov: 42.5 - clampedFlight * 2.2 - parryEntryPunch * 1.4, damp };
    case 'orbit-drift': {
      const sweep = (-0.32 + clampedFlight * 0.64) * dir;
      const rad = baseZ + 0.2 - clampedFlight * 0.7 - punchPull;
      _camGoalPos.set(
        focusX + Math.sin(sweep) * rad * 0.52,
        Math.max(1.55, focusY + 1.08 - clampedFlight * 0.18),
        Math.cos(sweep) * rad,
      );
      _camGoalLook.set(focusX, focusY - 0.04, 0);
      return { fov: 42.0 - clampedFlight * 2.2 - parryEntryPunch * 1.4, damp };
    }
    case 'parry-symmetric':
    default:
      _camGoalPos.set(
        focusX,
        Math.max(1.42, focusY + 0.58 - parryEntryPunch * 0.1),
        baseZ + 0.25 - clampedFlight * 0.95 - punchPull,
      );
      _camGoalLook.set(focusX, focusY - 0.06, 0);
      return { fov: 42.0 - clampedFlight * 2.6 - parryEntryPunch * 1.5, damp };
  }
}
const _camGoalLook = new THREE.Vector3(-2.4, -0.05, 0);
const _camCurrentPos = new THREE.Vector3(-4.5, 1.55, 10.6);
const _camCurrentLook = new THREE.Vector3(-2.4, -0.05, 0);
const _color = new THREE.Color();

interface CachedRigSlot {
  key: string;
  rig: DualShellSpellRig | null;
}

interface PortalGate {
  group: THREE.Group;
  runeMesh: THREE.Mesh;
  runeMat: THREE.MeshBasicMaterial;
  rimMesh: THREE.Mesh;
  rimMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

function get3DWizardX(idx: 0 | 1): number {
  return idx === 0 ? -ARENA_3D_WIZARD_X : ARENA_3D_WIZARD_X;
}

function get3DWallX(ownerId: 0 | 1): number {
  const towardCenter = ownerId === 0 ? 1 : -1;
  return get3DWizardX(ownerId) + towardCenter * 1.75;
}

function get3DProjectileOriginX(casterId: 0 | 1, hasActiveWall = false): number {
  const dir = casterId === 0 ? 1 : -1;
  if (hasActiveWall) {
    // Spawn cleanly ahead of the caster's own Stationary Wall with clear breathing room
    return get3DWallX(casterId) + dir * 1.45;
  }
  return get3DWizardX(casterId) + dir * 1.35;
}

export const SpellStudioArenaLayer: React.FC<SpellStudioArenaLayerProps> = ({
  active,
  fighters,
  activePlayer,
  focusPlayer = null,
  castingPlayer,
  hitPlayer,
  wizardReactions,
  actionVisual,
  clashVisual,
  reactionSlowMo,
  hideCharacters,
  cameraMode,
  nightMode = false,
  p0HudRef,
  p1HudRef,
  onReadyChange,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const activeRef = useRef(active);
  activeRef.current = active;
  const wakeRenderLoopRef = useRef<(() => void) | null>(null);
  const fightersRef = useRef(fighters);
  fightersRef.current = fighters;
  const activePlayerRef = useRef(activePlayer);
  activePlayerRef.current = activePlayer;
  const focusPlayerRef = useRef<0 | 1 | 'both' | null>(focusPlayer);
  focusPlayerRef.current = focusPlayer;
  const castingPlayerRef = useRef(castingPlayer);
  castingPlayerRef.current = castingPlayer;
  const hitPlayerRef = useRef(hitPlayer);
  hitPlayerRef.current = hitPlayer;
  const reactionsRef = useRef(wizardReactions);
  reactionsRef.current = wizardReactions;
  const actionRef = useRef(actionVisual);
  actionRef.current = actionVisual;
  const clashRef = useRef(clashVisual);
  clashRef.current = clashVisual;
  const reactionSlowMoRef = useRef<ReactionSlowMoState | undefined>(reactionSlowMo);
  reactionSlowMoRef.current = reactionSlowMo;
  const hideCharsRef = useRef(hideCharacters);
  hideCharsRef.current = hideCharacters;
  const cameraModeRef = useRef<ArenaCameraMode>(cameraMode);
  cameraModeRef.current = cameraMode;
  const nightModeRef = useRef<boolean>(nightMode);
  nightModeRef.current = nightMode;
  const onReadyChangeRef = useRef(onReadyChange);
  onReadyChangeRef.current = onReadyChange;

  const lastFocusedSideRef = useRef<0 | 1>(activePlayer);
  const lastActionKeyRef = useRef('');
  const lastActionIdRef = useRef('');
  const lastClashKeyRef = useRef('');
  const castCameraPlanRef = useRef<CastCameraPlan>(pickRandomCastCameraPlan());
  const currentFlightURef = useRef(0);
  const resumeStartURef = useRef(ARENA_SLOWMO_START_U);
  const phaseStartRef = useRef({
    spawn: performance.now(),
    launch: performance.now(),
    hover: performance.now(),
    resume: performance.now(),
    impact: performance.now(),
    stage2: performance.now(),
    clash: performance.now(),
  });
  const pendingEventRef = useRef<
    Array<{
      type: 'burst' | 'clash-lock' | 'hitstop';
      element: ElementId;
      elementB?: ElementId;
      count: number;
      surge?: boolean;
      flash?: number;
    }>
  >([]);

  // Track phase transitions to stamp timers, pick randomized 3D camera shots, and queue burst/hitstop events
  useEffect(() => {
    const key = actionVisual ? `${actionVisual.id}-${actionVisual.phase}` : '';
    if (key === lastActionKeyRef.current) return;
    lastActionKeyRef.current = key;
    if (!actionVisual) return;

    if (actionVisual.id !== lastActionIdRef.current) {
      lastActionIdRef.current = actionVisual.id;
      castCameraPlanRef.current = pickRandomCastCameraPlan();
      currentFlightURef.current = 0;
      resumeStartURef.current = ARENA_SLOWMO_START_U;
    }

    const now = performance.now();
    if (actionVisual.phase === 'spawning') {
      phaseStartRef.current.spawn = now;
      currentFlightURef.current = 0;
      lastFocusedSideRef.current = actionVisual.caster;
    } else if (actionVisual.phase === 'launching') {
      phaseStartRef.current.launch = now;
      currentFlightURef.current = 0;
      pendingEventRef.current.push({
        type: 'hitstop',
        element: actionVisual.element,
        count: 0,
        flash: 0.42,
      });
    } else if (actionVisual.phase === 'hover') {
      phaseStartRef.current.hover = now;
    } else if (actionVisual.phase === 'resuming-impact') {
      phaseStartRef.current.resume = now;
      resumeStartURef.current = Math.max(
        ARENA_SLOWMO_START_U,
        Math.min(0.95, currentFlightURef.current || ARENA_SLOWMO_START_U),
      );
      if (actionVisual.mode === 'PROJECTILE') {
        retroAudio.playTimeSlowExit();
        pendingEventRef.current.push({
          type: 'hitstop',
          element: actionVisual.element,
          count: 0,
          flash: 0.24,
        });
      }
    } else if (actionVisual.phase === 'impact') {
      phaseStartRef.current.impact = now;
      lastFocusedSideRef.current = actionVisual.target;
      pendingEventRef.current.push({
        type: 'burst',
        element: actionVisual.element,
        count: actionVisual.surged ? 68 : 52,
        surge: actionVisual.surged,
        flash: 0.8,
      });
    } else if (actionVisual.phase === 'stage2-approach') {
      phaseStartRef.current.stage2 = now;
      lastFocusedSideRef.current = actionVisual.target;
    } else if (actionVisual.phase === 'stage2') {
      phaseStartRef.current.impact = now;
      lastFocusedSideRef.current = actionVisual.target;
      pendingEventRef.current.push({
        type: 'burst',
        element: actionVisual.element,
        count: actionVisual.surged ? 72 : 56,
        surge: actionVisual.surged,
        flash: 0.88,
      });
    }
  }, [actionVisual]);

  const clashPresetRef = useRef<ClashCameraPreset>('center-orbit');
  const clashImpactPresetRef = useRef<ImpactCameraPreset>('impact-close');

  useEffect(() => {
    const key = clashVisual ? `${clashVisual.id}-${clashVisual.phase}` : '';
    if (key === lastClashKeyRef.current) return;
    lastClashKeyRef.current = key;
    if (!clashVisual) return;

    phaseStartRef.current.clash = performance.now();
    if (clashVisual.phase === 'counter-manifest' || clashVisual.phase === 'incoming-approach' || clashVisual.phase === 'clash-lock') {
      clashPresetRef.current = pickRandomClashPreset(clashPresetRef.current);
    }
    if (clashVisual.phase === 'resolve-breach' || clashVisual.phase === 'resolve-surge') {
      clashImpactPresetRef.current = pickRandomImpactPreset(clashImpactPresetRef.current);
    }
    if (
      clashVisual.phase === 'clash-lock' ||
      clashVisual.phase === 'resolve-nullify' ||
      clashVisual.phase === 'resolve-breach' ||
      clashVisual.phase === 'resolve-surge'
    ) {
      pendingEventRef.current.push({
        type: 'clash-lock',
        element: clashVisual.incoming.element,
        elementB: clashVisual.counter.element,
        count: clashVisual.phase === 'resolve-surge' ? 60 : 44,
        surge: clashVisual.phase === 'resolve-surge',
        flash: clashVisual.phase === 'clash-lock' ? 0.34 : 0.24,
      });
    }
  }, [clashVisual]);

  useEffect(() => {
    if (hitPlayer !== null) {
      lastFocusedSideRef.current = hitPlayer;
    }
  }, [hitPlayer]);

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      onReadyChangeRef.current?.(false);
      return;
    }

    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor('#3d281e', 1);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.imageRendering = 'pixelated';
    host.replaceChildren(renderer.domElement);
    onReadyChangeRef.current?.(true);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 16 / 9, 0.45, 160);
    camera.position.copy(_camCurrentPos);
    camera.lookAt(_camCurrentLook);

    // 360-degree 3D Pixel-Art Arena Stage + Both 3D Composite Wizard Models
    const stage = createArena3DStage(scene, renderer, isSoftwareGl);
    const wiz0 = createWizard3DModel(0);
    const wiz1 = createWizard3DModel(1);
    scene.add(wiz0.root, wiz1.root);

    // Zero-GC full-scene Clash Light-Rays state (colors pulled exclusively from both clashing spells!)
    const clashRaysGeo = new THREE.PlaneGeometry(2, 2);
    const clashRaysMat = createClashRaysMaterial();
    const clashRaysMesh = new THREE.Mesh(clashRaysGeo, clashRaysMat);
    clashRaysMesh.frustumCulled = false;
    clashRaysMesh.visible = false;
    clashRaysMesh.renderOrder = 5;
    scene.add(clashRaysMesh);

    const _clashRayProj = new THREE.Vector3();
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let clashRaysIntensity = 0;
    let clashRaysTargetX = 0;
    let clashBeatNextAt = 0;
    let clashBeatSeed = 0;
    let clashBeatPhase = '';
    let clashResolveBeatsLeft = 0;
    const clashColorScratch: string[] = [];

    const shuffleClashRayColors = (
      incEl: ElementId,
      ctrEl: ElementId,
      boostGold: boolean,
    ) => {
      clashColorScratch.length = 0;
      const incHexes = getSpellElementPaletteHexes(incEl);
      const ctrHexes = getSpellElementPaletteHexes(ctrEl);
      for (let i = 0; i < incHexes.length; i++) clashColorScratch.push(incHexes[i]);
      for (let i = 0; i < ctrHexes.length; i++) clashColorScratch.push(ctrHexes[i]);
      if (boostGold) {
        clashColorScratch.push('#fde047', '#fff7b2');
      }
      // Fisher-Yates shuffle in-place (zero array allocations) so every beat mixes all spell colors erratically
      for (let i = clashColorScratch.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = clashColorScratch[i];
        clashColorScratch[i] = clashColorScratch[j];
        clashColorScratch[j] = tmp;
      }
      // Pick 4 distinct colors across the combined clashing-spell palette
      const picked: string[] = [];
      for (let i = 0; i < clashColorScratch.length && picked.length < 4; i++) {
        if (!picked.includes(clashColorScratch[i])) {
          picked.push(clashColorScratch[i]);
        }
      }
      while (picked.length < 4) {
        picked.push(clashColorScratch[picked.length % clashColorScratch.length]);
      }
      (clashRaysMat.uniforms.uColorA.value as THREE.Color).set(picked[0]);
      (clashRaysMat.uniforms.uColorB.value as THREE.Color).set(picked[1]);
      (clashRaysMat.uniforms.uColorC.value as THREE.Color).set(picked[2]);
      (clashRaysMat.uniforms.uColorD.value as THREE.Color).set(picked[3]);
      clashBeatSeed += 1.37 + Math.random() * 4.8;
      clashRaysMat.uniforms.uBeatSeed.value = clashBeatSeed;
    };

    const textures = new SpellStudioTextureCache();
    const useDepthOutline = renderer.capabilities.isWebGL2;

    // Offscreen low-res NearestFilter RenderTarget + Depth Texture for crisp 1-texel retro ink outlines
    let rtWidth = 384;
    let rtHeight = isSoftwareGl ? 172 : PIXEL_HEIGHT;
    const createOffscreenTarget = (w: number, h: number) => {
      let depthTex: THREE.DepthTexture | null = null;
      if (useDepthOutline) {
        depthTex = new THREE.DepthTexture(w, h);
        depthTex.minFilter = THREE.NearestFilter;
        depthTex.magFilter = THREE.NearestFilter;
      }
      const rt = new THREE.WebGLRenderTarget(w, h, {
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        format: THREE.RGBAFormat,
        depthBuffer: true,
        ...(depthTex ? { depthTexture: depthTex } : {}),
      });
      return { rt, depthTex };
    };

    let { rt: renderTarget, depthTex: renderDepthTex } = createOffscreenTarget(rtWidth, rtHeight);

    // Lightweight low-res vivid-object mask target (rendered ONLY during time-freeze slow-mo!)
    // Allows true depth-occluded selective color: greyscale world + blazing full-color incoming spell!
    const VIVID_LAYER = 1;
    const enableVividLayer = (obj: THREE.Object3D) => {
      obj.layers.enable(VIVID_LAYER);
      obj.traverse((child) => {
        child.layers.enable(VIVID_LAYER);
      });
    };
    const createVividMaskTarget = (w: number, h: number) =>
      new THREE.WebGLRenderTarget(w, h, {
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        format: THREE.RGBAFormat,
        depthBuffer: true,
      });
    let vividMaskTarget = createVividMaskTarget(rtWidth, rtHeight);
    const depthOnlyMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      depthTest: true,
    });

    const blitScene = new THREE.Scene();
    const blitCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const blitGeo = new THREE.PlaneGeometry(2, 2);
    const blitMat = new THREE.ShaderMaterial({
      vertexShader: BLIT_VERTEX_SHADER,
      fragmentShader: BLIT_FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: renderTarget.texture },
        tDepth: { value: renderDepthTex },
        tVividMask: { value: vividMaskTarget.texture },
        uTexelSize: { value: new THREE.Vector2(1 / rtWidth, 1 / rtHeight) },
        uPaletteSteps: { value: PALETTE_STEPS },
        uFlash: { value: 0 },
        uSlowMo: { value: 0 },
        uUseVividMask: { value: 0 },
        uSpellScreenUv: { value: new THREE.Vector2(0.5, 0.5) },
        uAspect: { value: 16 / 9 },
        uRippleProgress: { value: 0 },
        uRippleStrength: { value: 0 },
        uUseDepthOutline: { value: renderDepthTex ? 1.0 : 0.0 },
        uOutlineStrength: { value: 1.0 },
        uCameraNear: { value: camera.near },
        uCameraFar: { value: camera.far },
      },
    });
    const blitQuad = new THREE.Mesh(blitGeo, blitMat);
    blitScene.add(blitQuad);

    // Directional 3D Magic Portal Gates (Hex Sigil Plane + 3D Torus Rim Frame — renders ABOVE clash light rays, BEHIND spells)
    const makePortalGate = (): PortalGate => {
      const group = new THREE.Group();
      const runeGeo = new THREE.PlaneGeometry(2.75, 2.75);
      const runeMat = new THREE.MeshBasicMaterial({
        map: textures.sigilTexture,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const runeMesh = new THREE.Mesh(runeGeo, runeMat);
      runeMesh.renderOrder = 8;

      const rimGeo = new THREE.TorusGeometry(1.26, 0.055, 8, 28);
      const rimMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const rimMesh = new THREE.Mesh(rimGeo, rimMat);
      rimMesh.renderOrder = 9;

      group.add(runeMesh, rimMesh);
      group.visible = false;
      scene.add(group);
      return {
        group,
        runeMesh,
        runeMat,
        rimMesh,
        rimMat,
        dispose: () => {
          scene.remove(group);
          runeGeo.dispose();
          runeMat.dispose();
          rimGeo.dispose();
          rimMat.dispose();
        },
      };
    };

    const mainPortal = makePortalGate();
    enableVividLayer(mainPortal.group);
    const secondaryPortal = makePortalGate();
    enableVividLayer(secondaryPortal.group);
    const floorPortal = makePortalGate();
    const wallPortal0 = makePortalGate();
    const wallPortal1 = makePortalGate();

    // Expanding 3D Impact / Clash Shockwave Rings (render cleanly ABOVE spells & clash rays)
    const shockGeo = new THREE.RingGeometry(0.42, 0.66, 24);
    const shockMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shockRing = new THREE.Mesh(shockGeo, shockMat);
    shockRing.visible = false;
    shockRing.renderOrder = 16;
    enableVividLayer(shockRing);
    scene.add(shockRing);

    const shockGeo2 = new THREE.RingGeometry(0.68, 0.85, 18);
    const shockMat2 = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shockRing2 = new THREE.Mesh(shockGeo2, shockMat2);
    shockRing2.visible = false;
    shockRing2.renderOrder = 17;
    enableVividLayer(shockRing2);
    scene.add(shockRing2);

    // 3D Expanding Parry Time-Freeze Entry Ring (World Layer — crisp silver-white shockwave erupting from spell)
    const parryRingGeo = new THREE.RingGeometry(0.76, 0.94, 32);
    const parryRingMat = new THREE.MeshBasicMaterial({
      color: 0xeef6ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const parryRingMesh = new THREE.Mesh(parryRingGeo, parryRingMat);
    parryRingMesh.visible = false;
    parryRingMesh.renderOrder = 15;
    scene.add(parryRingMesh);

    // Suspended 3D Frozen Dust Motes (World Layer — frosty silver-grey flakes hovering in frozen air!)
    const FROZEN_DUST_COUNT = 165;
    const dustPositions = new Float32Array(FROZEN_DUST_COUNT * 3);
    const dustSizes = new Float32Array(FROZEN_DUST_COUNT);
    const dustPhases = new Float32Array(FROZEN_DUST_COUNT);
    for (let i = 0; i < FROZEN_DUST_COUNT; i++) {
      dustPositions[i * 3] = (Math.random() - 0.5) * 24;
      dustPositions[i * 3 + 1] = ARENA_3D_GROUND_Y + 0.35 + Math.random() * 6.5;
      dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 9.5;
      dustSizes[i] = 16 + Math.random() * 24;
      dustPhases[i] = Math.random();
    }
    const frozenDustGeo = new THREE.BufferGeometry();
    frozenDustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
    frozenDustGeo.setAttribute('aSize', new THREE.BufferAttribute(dustSizes, 1));
    frozenDustGeo.setAttribute('aPhase', new THREE.BufferAttribute(dustPhases, 1));
    const frozenDustMat = createFrozenDustMaterial();
    const frozenDustPoints = new THREE.Points(frozenDustGeo, frozenDustMat);
    frozenDustPoints.frustumCulled = false;
    frozenDustPoints.visible = false;
    frozenDustPoints.renderOrder = 14;
    scene.add(frozenDustPoints);

    const seedFrozenDust = (centerX: number, centerY: number) => {
      for (let i = 0; i < FROZEN_DUST_COUNT; i++) {
        // Concentrate 65% along the zoomed spell-to-defender corridor and 35% wider for depth parallax
        const wide = i % 3 === 0;
        const spanX = wide ? 22 : 12.5;
        const spanY = wide ? 6.8 : 4.2;
        const spanZ = wide ? 10.5 : 6.4;
        dustPositions[i * 3] = centerX + (Math.random() - 0.5) * spanX;
        dustPositions[i * 3 + 1] = Math.max(
          ARENA_3D_GROUND_Y + 0.28,
          centerY + (Math.random() - 0.42) * spanY,
        );
        dustPositions[i * 3 + 2] = (Math.random() - 0.5) * spanZ + 1.2;
      }
      (frozenDustGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    };

    // 3D Pixel Particle Pool (Points — Vivid Layer so frozen spell embers glow in full elemental color!)
    const pPositions = new Float32Array(MAX_PARTICLES * 3);
    const pColors = new Float32Array(MAX_PARTICLES * 3);
    const pVel: THREE.Vector3[] = Array.from({ length: MAX_PARTICLES }, () => new THREE.Vector3());
    const pLife = new Float32Array(MAX_PARTICLES);
    for (let i = 0; i < MAX_PARTICLES; i++) pPositions[i * 3 + 1] = -999;

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(pColors, 3));
    const pMat = new THREE.PointsMaterial({
      size: 0.28,
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const pPoints = new THREE.Points(pGeo, pMat);
    pPoints.frustumCulled = false;
    pPoints.renderOrder = 18;
    enableVividLayer(pPoints);
    scene.add(pPoints);
    let pCursor = 0;

    const spawnParticle = (pos: THREE.Vector3, vel: THREE.Vector3, hex: string, life = 0.55) => {
      const idx = pCursor;
      pCursor = (pCursor + 1) % MAX_PARTICLES;
      pPositions[idx * 3] = pos.x;
      pPositions[idx * 3 + 1] = pos.y;
      pPositions[idx * 3 + 2] = pos.z;
      pVel[idx].copy(vel);
      pLife[idx] = life;
      _color.set(hex);
      pColors[idx * 3] = _color.r;
      pColors[idx * 3 + 1] = _color.g;
      pColors[idx * 3 + 2] = _color.b;
    };

    const updateParticles = (dt: number) => {
      let anyAlive = false;
      const damp = Math.max(0, 1 - 1.55 * dt);
      for (let i = 0; i < MAX_PARTICLES; i++) {
        if (pLife[i] > 0) {
          anyAlive = true;
          pLife[i] -= dt;
          pPositions[i * 3] += pVel[i].x * dt;
          pPositions[i * 3 + 1] += pVel[i].y * dt;
          pPositions[i * 3 + 2] += pVel[i].z * dt;
          pVel[i].multiplyScalar(damp);
          if (pLife[i] <= 0) {
            pPositions[i * 3 + 1] = -999;
          }
        }
      }
      if (anyAlive) {
        (pGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        (pGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
      }
    };

    // Cached 3D dual-shell spell rig slots
    const primarySlot: CachedRigSlot = { key: '', rig: null };
    const secondarySlot: CachedRigSlot = { key: '', rig: null };
    const wallSlot0: CachedRigSlot = { key: '', rig: null };
    const wallSlot1: CachedRigSlot = { key: '', rig: null };
    const allSlots = [primarySlot, secondarySlot, wallSlot0, wallSlot1];

    // Cached dedicated 3D customized Damage Model & Floor-Beam Eruption Rig slots
    const damageSlot: { key: string; rig: DamageEffectRig | null } = { key: '', rig: null };
    const floorBeamSlot: { key: string; rig: FloorBeamRig | null } = { key: '', rig: null };

    const ensureRig = (
      slot: CachedRigSlot,
      form: FormKey | 'base',
      element: ElementId,
      isWall = false,
    ): DualShellSpellRig => {
      const nextKey = `${form}:${element}:${isWall ? 'wall' : 'proj'}`;
      if (slot.key === nextKey && slot.rig) {
        return slot.rig;
      }
      if (slot.rig) {
        scene.remove(slot.rig.group);
        slot.rig.dispose();
      }
      const rig = createDualShellSpellRig(form, element, textures, isWall);
      if (slot === primarySlot) {
        enableVividLayer(rig.group);
      }
      scene.add(rig.group);
      slot.key = nextKey;
      slot.rig = rig;
      return rig;
    };

    const ensureDamageRig = (
      form: FormKey | 'base',
      element: ElementId,
    ): DamageEffectRig => {
      const nextKey = `${form}:${element}`;
      if (damageSlot.key === nextKey && damageSlot.rig) {
        return damageSlot.rig;
      }
      if (damageSlot.rig) {
        scene.remove(damageSlot.rig.group);
        damageSlot.rig.dispose();
      }
      const rig = createDamageEffectRig(form, element, textures);
      scene.add(rig.group);
      damageSlot.key = nextKey;
      damageSlot.rig = rig;
      return rig;
    };

    const ensureFloorBeamRig = (element: ElementId): FloorBeamRig => {
      if (floorBeamSlot.key === element && floorBeamSlot.rig) {
        return floorBeamSlot.rig;
      }
      if (floorBeamSlot.rig) {
        scene.remove(floorBeamSlot.rig.group);
        floorBeamSlot.rig.dispose();
      }
      const rig = createFloorBeamRig(element, textures);
      scene.add(rig.group);
      floorBeamSlot.key = element;
      floorBeamSlot.rig = rig;
      return rig;
    };

    let viewW = Math.max(1, host.clientWidth);
    let viewH = Math.max(1, host.clientHeight);

    const syncSize = () => {
      const w = Math.max(1, Math.round(host.clientWidth));
      const h = Math.max(1, Math.round(host.clientHeight));
      const aspect = w / h;
      const minDim = isSoftwareGl ? 168 : PIXEL_HEIGHT;
      const nextRtW =
        aspect < 1
          ? minDim
          : Math.max(minDim, Math.min(640, Math.round(minDim * aspect)));
      const nextRtH =
        aspect < 1
          ? Math.max(minDim, Math.min(460, Math.round(minDim / Math.max(0.42, aspect))))
          : minDim;

      if (w === viewW && h === viewH && renderTarget.width === nextRtW && renderTarget.height === nextRtH) {
        return;
      }
      viewW = w;
      viewH = h;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);

      rtWidth = nextRtW;
      rtHeight = nextRtH;
      renderTarget.dispose();
      renderDepthTex?.dispose();
      vividMaskTarget.dispose();
      const next = createOffscreenTarget(rtWidth, rtHeight);
      renderTarget = next.rt;
      renderDepthTex = next.depthTex;
      vividMaskTarget = createVividMaskTarget(rtWidth, rtHeight);
      blitMat.uniforms.tDiffuse.value = renderTarget.texture;
      blitMat.uniforms.tDepth.value = renderDepthTex;
      blitMat.uniforms.tVividMask.value = vividMaskTarget.texture;
      blitMat.uniforms.uTexelSize.value.set(1 / rtWidth, 1 / rtHeight);
      frozenDustMat.uniforms.uPixelScale.value = Math.max(0.75, rtHeight / PIXEL_HEIGHT);
    };

    let fsSyncTimer = 0;
    const handleFullscreenSync = () => {
      syncSize();
      window.clearTimeout(fsSyncTimer);
      fsSyncTimer = window.setTimeout(syncSize, 120);
    };

    syncSize();
    const resizeObserver = new ResizeObserver(syncSize);
    resizeObserver.observe(host);
    window.addEventListener('resize', syncSize);
    window.visualViewport?.addEventListener('resize', syncSize);
    document.addEventListener('fullscreenchange', handleFullscreenSync);
    document.addEventListener('webkitfullscreenchange', handleFullscreenSync);

    // Orient back-anchored DualShellSpellRig horizontally along dir (+1 = +X, -1 = -X)
    const orientHorizontalSpell = (
      rig: DualShellSpellRig,
      dir: number,
      elapsedSec: number,
      scaleX: number,
      scaleY: number,
      scaleZ: number,
    ) => {
      rig.group.rotation.order = 'ZYX';
      rig.group.rotation.set(0, dir > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
      rig.group.scale.set(scaleX, scaleY, scaleZ);

      if (rig.archetype === 'vortex') {
        rig.bodyPivot.rotation.set(0, 0, elapsedSec * 9.5 * dir);
        rig.accentRing.rotation.set(0, 0, -elapsedSec * 5.0);
      } else if (rig.archetype === 'beam') {
        const beamSpin = rig.isWhirlBeam ? 10.5 : rig.isSolidRockForm ? 1.15 : 4.2;
        rig.bodyPivot.rotation.set(0, 0, elapsedSec * beamSpin * dir);
        rig.accentRing.rotation.set(0, 0, elapsedSec * (rig.isWhirlBeam ? -7.5 : 6.0) * dir);
      } else if (rig.archetype === 'orb') {
        // bodyPivot sits at z = recipe.radius, so orb spins around its own center while rear stays at z = 0!
        if (rig.isFireComet) {
          // Swept Fireball comet barrel-rolls around Z so blazing head always leads (+Z) and flame tongues trail (-Z)
          rig.bodyPivot.rotation.set(
            Math.sin(elapsedSec * 5.2) * 0.08,
            Math.cos(elapsedSec * 4.4) * 0.08,
            elapsedSec * 4.6 * dir,
          );
          rig.accentRing.rotation.set(0.24, 0.24, -elapsedSec * 4.8 * dir);
        } else if (rig.isSolidRockForm) {
          rig.bodyPivot.rotation.set(elapsedSec * 0.95, elapsedSec * 1.75 * dir, elapsedSec * 0.65);
          rig.accentRing.rotation.set(Math.PI * 0.35 + elapsedSec * 3.2, elapsedSec * 4.5, 0);
        } else {
          rig.bodyPivot.rotation.set(elapsedSec * 1.4, elapsedSec * 2.8 * dir, elapsedSec * 1.1);
          rig.accentRing.rotation.set(Math.PI * 0.35 + elapsedSec * 3.2, elapsedSec * 4.5, 0);
        }
      } else if (rig.archetype === 'bolt') {
        // Default Arcane Bolt: crisp rifled spin along its forward Z axis with counter-spinning tail ring
        rig.bodyPivot.rotation.set(0, 0, elapsedSec * 6.8 * dir);
        rig.accentRing.rotation.set(0, 0, -elapsedSec * 5.2 * dir);
      } else {
        // Crescent slash: gentle dynamic banking wave
        rig.bodyPivot.rotation.set(Math.sin(elapsedSec * 6.5) * 0.14, 0, 0);
        rig.accentRing.rotation.set(elapsedSec * 3.5, Math.PI / 2, 0);
      }
    };

    // Helper: fire a continuous anchored Beam / Piercing Lance from (originX, originY) straight to (tipX, tipY)
    const renderContinuousBeam = (
      rig: DualShellSpellRig,
      originX: number,
      tipX: number,
      dir: number,
      radiusScale: number,
      simTime: number,
      dissolve: number,
      opacity: number,
      surged: boolean,
      motion = 1.0,
      originY = ARENA_3D_CAST_Y,
      tipY = ARENA_3D_CAST_Y,
    ) => {
      const dx = (tipX - originX) * dir;
      const dy = tipY - originY;
      const worldLen = Math.max(0.85, Math.hypot(dx, dy));
      const stretchZ = worldLen / Math.max(0.5, rig.length);
      rig.group.visible = true;
      rig.group.position.set(originX, originY, 0);
      orientHorizontalSpell(rig, dir, simTime, radiusScale, radiusScale, stretchZ);
      if (Math.abs(dy) > 0.001) {
        rig.group.rotation.z = dir * Math.atan2(dy, Math.max(0.01, dx));
      }
      const uvTileY = Math.max(1.0, stretchZ * 0.72);
      const zNormScale = 1.0 / Math.max(1.0, stretchZ);
      updateSpellRigUniforms(rig, simTime, dissolve, opacity, surged, uvTileY, zNormScale, motion);
    };

    // Orient back-anchored DualShellSpellRig vertically upward out of the ground circle as a Stationary Wall
    const orientVerticalWall = (
      rig: DualShellSpellRig,
      wallX: number,
      elapsedSec: number,
      grow: number,
    ) => {
      const easedGrow = easeOutQuad(Math.max(0.14, Math.min(1, grow)));
      rig.group.rotation.order = 'XYZ';
      if (rig.isSolidRockWall) {
        // Solid Earth monolith wall: firmly grounded slabs with seismic tremor while erupting (no spinning!)
        const tremorX = grow < 0.98 ? Math.sin(elapsedSec * 52) * (1 - grow) * 0.09 : 0;
        const hScale = 1.25 * easedGrow;
        const rScale = 1.02;
        rig.group.position.set(wallX + tremorX, ARENA_3D_GROUND_Y + 0.04, 0);
        rig.group.rotation.set(-Math.PI / 2, 0, 0);
        rig.group.scale.set(rScale, rScale, hScale);
        rig.bodyPivot.rotation.set(0, 0, 0);
        rig.accentRing.rotation.set(0, 0, -elapsedSec * 2.2);
        return;
      }
      const hScale =
        (rig.archetype === 'beam' ? 1.15 : rig.archetype === 'vortex' ? 1.32 : 1.65) * easedGrow;
      const rScale = rig.archetype === 'beam' ? 1.55 : 1.08;
      rig.group.position.set(wallX, ARENA_3D_GROUND_Y + 0.06, 0);
      // Local +Z points straight UP (+Y) when rotated -PI/2 around X
      rig.group.rotation.set(-Math.PI / 2, 0, 0);
      rig.group.scale.set(rScale, rScale, hScale);
      rig.bodyPivot.rotation.set(0, 0, elapsedSec * (rig.archetype === 'vortex' ? 4.8 : 1.6));
      rig.accentRing.rotation.set(0, 0, -elapsedSec * 3.2);
    };

    // Helper: position a directional vertical magic portal facing down the launch direction (+X or -X)
    const showLaunchPortal = (
      portal: PortalGate,
      x: number,
      y: number,
      dir: number,
      scale: number,
      colorHex: string,
      coreHex: string,
      opacity: number,
      spinRate: number,
      elapsedSec: number,
      glyphTex?: THREE.Texture,
    ) => {
      const effectiveScale = scale * 1.48;
      const rimHalfHeight = 1.26 * effectiveScale;
      const floorGap = y - ARENA_3D_GROUND_Y;
      const liftY = Math.max(0, rimHalfHeight - floorGap) * 0.25;
      portal.group.visible = opacity > 0.02;
      portal.group.position.set(x, y + liftY, 0);
      // Plane faces +Z in local space; rotateY(±PI/2) faces it straight along the launch vector!
      portal.group.rotation.set(0, dir > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
      portal.group.scale.setScalar(effectiveScale);
      portal.runeMesh.rotation.z = elapsedSec * spinRate * dir;
      if (glyphTex && portal.runeMat.map !== glyphTex) {
        portal.runeMat.map = glyphTex;
        portal.runeMat.needsUpdate = true;
      }
      portal.runeMat.color.set(colorHex);
      portal.runeMat.opacity = opacity;
      portal.rimMat.color.set(coreHex);
      portal.rimMat.opacity = opacity * 0.92;
    };

    // Helper: position a flat ground magic portal facing straight UP (+Y) beneath a Stationary Wall
    const showGroundPortal = (
      portal: PortalGate,
      wallX: number,
      scale: number,
      colorHex: string,
      coreHex: string,
      opacity: number,
      elapsedSec: number,
      glyphTex?: THREE.Texture,
    ) => {
      portal.group.visible = opacity > 0.02;
      portal.group.position.set(wallX, ARENA_3D_GROUND_Y + 0.06, 0);
      portal.group.rotation.set(-Math.PI / 2, 0, 0);
      portal.group.scale.setScalar(scale * 1.55);
      portal.runeMesh.rotation.z = elapsedSec * 1.6;
      if (glyphTex && portal.runeMat.map !== glyphTex) {
        portal.runeMat.map = glyphTex;
        portal.runeMat.needsUpdate = true;
      }
      portal.runeMat.color.set(colorHex);
      portal.runeMat.opacity = opacity;
      portal.rimMat.color.set(coreHex);
      portal.rimMat.opacity = opacity * 0.85;
    };

    // Project a 3D world point above each wizard to DOM overlay pixel coordinates
    const syncWizardHudAnchor = (
      hudEl: HTMLDivElement | null,
      worldX: number,
      visible: boolean,
    ) => {
      if (!hudEl) return;
      if (!visible) {
        hudEl.style.opacity = '0';
        return;
      }
      _projVec.set(worldX, ARENA_3D_HUD_Y, 0).project(camera);
      if (
        _projVec.z < -1 ||
        _projVec.z > 1 ||
        _projVec.x < -1.25 ||
        _projVec.x > 1.25 ||
        _projVec.y < -1.25 ||
        _projVec.y > 1.25
      ) {
        hudEl.style.opacity = '0';
        return;
      }
      const sx = (_projVec.x * 0.5 + 0.5) * viewW;
      const sy = (-_projVec.y * 0.5 + 0.5) * viewH;
      hudEl.style.opacity = '1';
      hudEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
    };

    let disposed = false;
    let rafId = 0;
    let lastTime = performance.now();
    let elapsedSec = 0;
    let simTimeSec = 0;
    let timeScale = 1.0;
    let slowMoBlend = 0.0;
    let parryRippleActive = false;
    let parryRippleElapsed = 0;
    let parryEntryPunch = 0;
    let parryTriggeredId = '';
    let parrySpellX = 0;
    let parrySpellY = ARENA_3D_CAST_Y;
    const _parryProj = new THREE.Vector3();
    let hitStopFlash = 0;
    let cameraShakePower = 0;
    let camCurrentFov = CAMERA_FOV;
    let wasActive = false;
    let trackedActPhaseKey = '';
    let spawnElapsedSec = 0;
    let launchElapsedSec = 0;
    let stage2ElapsedSec = 0;
    let hoverCamBlendSec = 0;
    let prewarmedActId = '';
    let prewarmedLaunchActId = '';

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (state === gl.UNSIGNALED) {
            rafId = window.setTimeout(poll, 4);
          } else {
            if (sync) gl.deleteSync(sync);
            rafId = window.setTimeout(cb, 12);
          }
        };
        rafId = window.setTimeout(poll, 4);
      } else {
        rafId = window.setTimeout(cb, 16);
      }
    };

    let loopRunning = false;

    const tick = () => {
      if (disposed) return;

      if (!activeRef.current) {
        wasActive = false;
        loopRunning = false;
        return;
      }

      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      elapsedSec += dt;
      hitStopFlash = Math.max(0, hitStopFlash - dt * 5.2);
      cameraShakePower = Math.max(0, cameraShakePower - dt * 2.8);

      // Hide all dynamic spell & impact meshes first, then reveal active entities
      for (const s of allSlots) {
        if (s.rig) s.rig.group.visible = false;
      }
      if (damageSlot.rig) damageSlot.rig.group.visible = false;
      if (floorBeamSlot.rig) floorBeamSlot.rig.group.visible = false;
      mainPortal.group.visible = false;
      secondaryPortal.group.visible = false;
      floorPortal.group.visible = false;
      wallPortal0.group.visible = false;
      wallPortal1.group.visible = false;
      shockRing.visible = false;
      shockRing2.visible = false;
      parryRingMesh.visible = false;
      parryEntryPunch = Math.max(0, parryEntryPunch - dt * 3.8);

      const act = actionRef.current;
      const cl = clashRef.current;
      const sm = reactionSlowMoRef.current;
      const curFighters = fightersRef.current;
      const curReactions = reactionsRef.current;
      const hideChars = hideCharsRef.current;
      const isCinema = cameraModeRef.current === 'cinema';

      // Smooth dt-clamped phase accumulators so shader compiles / frame hitches never skip summon, launch, or Stage 2 whirl animations
      const actPhaseKey = act ? `${act.id}:${act.phase}` : '';
      const dtSafe = Math.min(dt, 0.04);
      if (actPhaseKey !== trackedActPhaseKey) {
        trackedActPhaseKey = actPhaseKey;
        if (act?.phase === 'spawning') spawnElapsedSec = 0;
        if (act?.phase === 'launching') launchElapsedSec = 0;
        if (act?.phase === 'hover') hoverCamBlendSec = 0;
        if (act?.phase === 'stage2-approach') stage2ElapsedSec = 0;
      } else if (act) {
        if (act.phase === 'spawning') spawnElapsedSec += dtSafe;
        if (act.phase === 'launching') launchElapsedSec += dtSafe;
        if (act.phase === 'hover') hoverCamBlendSec += dtSafe;
        if (act.phase === 'stage2-approach') stage2ElapsedSec += dtSafe;
      }

      // Compute cinematic Time-Freeze Parry timeScale & Blur-style entry ramp
      let targetTimeScale = 1.0;
      let targetSlowMo = 0.0;
      let timeDampLambda = 9.5;
      if (!cl && act && act.mode === 'PROJECTILE') {
        const reactSec = Math.max(1.5, sm?.totalSeconds ?? 5);
        const scaledSlowFactor = sm?.untimed
          ? 0.06
          : THREE.MathUtils.clamp(0.15 * (5 / reactSec), 0.045, 0.2);
        if (act.phase === 'hover') {
          targetTimeScale = scaledSlowFactor;
          targetSlowMo = 1.0;
          timeDampLambda = 10.5;
        } else if (act.phase === 'launching') {
          const launchFrac = Math.min(1, Math.max(0, (launchElapsedSec * 1000) / ARENA_LAUNCH_MS));
          if (launchFrac > 0.7) {
            const ramp = (launchFrac - 0.7) / 0.3;
            targetTimeScale = THREE.MathUtils.lerp(1.0, Math.max(0.16, scaledSlowFactor * 1.25), ramp);
            targetSlowMo = Math.min(1.0, 0.3 + ramp * 0.7);
            timeDampLambda = 12.0;
          }
        } else if (act.phase === 'resuming-impact') {
          targetTimeScale = 1.0;
          targetSlowMo = 0.0;
          timeDampLambda = 18.0;
        }
      }
      timeScale = THREE.MathUtils.damp(timeScale, targetTimeScale, timeDampLambda, dt);
      slowMoBlend = THREE.MathUtils.damp(slowMoBlend, targetSlowMo, timeDampLambda, dt);
      if (slowMoBlend < 0.015 && targetSlowMo === 0) {
        parryRippleActive = false;
      }
      if (parryRippleActive) {
        parryRippleElapsed += dt;
        if (parryRippleElapsed >= 0.44) {
          parryRippleActive = false;
        }
      }
      const simDt = dt * timeScale;
      simTimeSec += simDt;

      // Compute dramatic player-themed casting sky color (crimson for P1, cobalt for P2, crisp day otherwise)
      let skyTheme: ArenaSkyTheme = 'day';
      if (cl) {
        if (cl.phase === 'counter-manifest') {
          skyTheme = cl.counter.casterId === 0 ? 'crimson' : 'cobalt';
        } else if (cl.phase === 'resolve-breach' || cl.phase === 'resolve-surge') {
          const winnerId =
            cl.resolution.winnerSide === 'counter' ? cl.counter.casterId : cl.incoming.casterId;
          skyTheme = winnerId === 0 ? 'crimson' : 'cobalt';
        } else if (cl.phase === 'incoming-approach' || cl.phase === 'clash-lock') {
          const dominantId =
            cl.resolution.winnerSide === 'counter' ? cl.counter.casterId : cl.incoming.casterId;
          skyTheme = dominantId === 0 ? 'crimson' : 'cobalt';
        }
      } else if (
        act &&
        act.phase !== 'idle' &&
        act.phase !== 'fizzle'
      ) {
        skyTheme = act.caster === 0 ? 'crimson' : 'cobalt';
      } else if (castingPlayerRef.current !== null) {
        skyTheme = castingPlayerRef.current === 0 ? 'crimson' : 'cobalt';
      }

      // Ambient 3D arena life: day/night crossfade, casting sky transitions, drifting clouds, banners, runway lamps & circling birds
      stage.update(simTimeSec, dt, skyTheme, nightModeRef.current);

      // Update 3D Wizard models & combat animations on simulation time
      wiz0.root.visible = !hideChars;
      wiz1.root.visible = !hideChars;
      if (!hideChars) {
        const recoil0 =
          act && act.caster === 0 ? act.recoilOffset * 0.045 : 0;
        const recoil1 =
          act && act.caster === 1 ? act.recoilOffset * 0.045 : 0;
        const clCast0 = Boolean(
          cl &&
            ((cl.phase === 'counter-manifest' && cl.counter.casterId === 0) ||
              ((cl.phase === 'incoming-approach' || cl.phase === 'clash-lock') &&
                ((cl.incoming.casterId === 0 &&
                  cl.incoming.mode === 'PROJECTILE' &&
                  cl.incoming.stage1Form === 'whirl') ||
                  (cl.counter.casterId === 0 &&
                    cl.counter.mode === 'PROJECTILE' &&
                    cl.counter.stage1Form === 'whirl')))),
        );
        const clCast1 = Boolean(
          cl &&
            ((cl.phase === 'counter-manifest' && cl.counter.casterId === 1) ||
              ((cl.phase === 'incoming-approach' || cl.phase === 'clash-lock') &&
                ((cl.incoming.casterId === 1 &&
                  cl.incoming.mode === 'PROJECTILE' &&
                  cl.incoming.stage1Form === 'whirl') ||
                  (cl.counter.casterId === 1 &&
                    cl.counter.mode === 'PROJECTILE' &&
                    cl.counter.stage1Form === 'whirl')))),
        );
        updateWizard3DAnimation(wiz0, simTimeSec, {
          isCasting:
            castingPlayerRef.current === 0 || (act?.caster === 0 && act.phase === 'spawning') || clCast0,
          isHit: hitPlayerRef.current === 0,
          reaction: curReactions[0],
          statuses: curFighters[0].statuses,
          pendingStunSec: curFighters[0].pendingStunSec,
          recoilWorldX: recoil0,
        });
        updateWizard3DAnimation(wiz1, simTimeSec, {
          isCasting:
            castingPlayerRef.current === 1 || (act?.caster === 1 && act.phase === 'spawning') || clCast1,
          isHit: hitPlayerRef.current === 1,
          reaction: curReactions[1],
          statuses: curFighters[1].statuses,
          pendingStunSec: curFighters[1].pendingStunSec,
          recoilWorldX: recoil1,
        });
      }

      // Compute default / post-round focus side & camera goal:
      // Smoothly frame the round/match winner (0 | 1) or both wizards ('both') on a draw/block.
      const explicitFocus = focusPlayerRef.current;
      const isBothDrawFocus =
        explicitFocus === 'both' &&
        hitPlayerRef.current === null &&
        castingPlayerRef.current === null;
      const explicitSide: 0 | 1 | null =
        explicitFocus === 0 || explicitFocus === 1 ? explicitFocus : null;
      const focusSide: 0 | 1 =
        hitPlayerRef.current !== null
          ? hitPlayerRef.current
          : castingPlayerRef.current !== null
            ? castingPlayerRef.current
            : explicitSide !== null
              ? explicitSide
              : activePlayerRef.current;
      const focusX = get3DWizardX(focusSide);
      const focusDir = focusSide === 0 ? 1 : -1;
      const isWinnerHeroFocus =
        explicitSide !== null &&
        hitPlayerRef.current === null &&
        castingPlayerRef.current === null;
      let sideFocusX = isBothDrawFocus
        ? 0
        : isWinnerHeroFocus
          ? focusX * 0.86
          : focusX * 0.72;
      let sideFocusYBoost = 0;

      if (isCinema) {
        if (isBothDrawFocus) {
          // Balanced wide framing showing both wizards & lengthened runway cleanly on a clash draw / standoff
          _camGoalPos.set(0, 2.95, 22.0);
          _camGoalLook.set(0, 0.25, 0);
        } else if (isWinnerHeroFocus) {
          // Crisp hero portrait framing focused directly on the round/match winner
          _camGoalPos.set(focusX + focusDir * 1.45, ARENA_3D_CAST_Y + 0.62, 6.4);
          _camGoalLook.set(focusX, ARENA_3D_CAST_Y + 0.08, 0);
        } else {
          _camGoalPos.set(focusX * 0.78, 1.58, 11.4);
          _camGoalLook.set(focusX * 0.68, 0.05, 0);
        }
      } else {
        _camGoalPos.set(
          sideFocusX,
          isBothDrawFocus ? SIDE_CAMERA_Y + 0.8 : SIDE_CAMERA_Y,
          isBothDrawFocus ? SIDE_CAMERA_Z + 6.8 : isWinnerHeroFocus ? 8.4 : SIDE_CAMERA_Z,
        );
        _camGoalLook.set(sideFocusX, SIDE_LOOK_Y, 0);
      }
      let camGoalFov = isCinema
        ? isBothDrawFocus
          ? 48
          : isWinnerHeroFocus
            ? 38
            : CAMERA_FOV
        : isBothDrawFocus
          ? SIDE_CAMERA_FOV + 8
          : isWinnerHeroFocus
            ? 36
            : SIDE_CAMERA_FOV;
      let camDampLambda = isWinnerHeroFocus || isBothDrawFocus ? 3.2 : 6.5;
      let isOverShoulderShot = false;

      // Consume queued one-shot burst/hitstop events in 3D world space
      while (pendingEventRef.current.length > 0) {
        const ev = pendingEventRef.current.shift()!;
        if (ev.flash) {
          hitStopFlash = Math.max(hitStopFlash, ev.flash);
          cameraShakePower = Math.max(cameraShakePower, ev.flash * 0.3);
        }

        if (ev.type === 'burst' && act) {
          const targetX = get3DWizardX(act.target);
          _vA.set(targetX, ARENA_3D_CAST_Y, 0.15);
          const preset = SPELL_ELEMENT_PRESETS[ev.element];
          for (let i = 0; i < ev.count; i++) {
            _vB
              .set(Math.random() - 0.5, Math.random() - 0.35, Math.random() - 0.5)
              .normalize()
              .multiplyScalar(2.6 + Math.random() * 5.8);
            const hex =
              ev.surge && i % 2 === 0
                ? '#fde047'
                : i % 3 === 0
                  ? preset.particleCore
                  : preset.particleMid;
            spawnParticle(_vA, _vB, hex, 0.5 + Math.random() * 0.4);
          }
        } else if (ev.type === 'clash-lock' && cl) {
          const incIsWall = cl.incoming.mode === 'STATIONARY';
          const ctrIsWall = cl.counter.mode === 'STATIONARY';
          const incIsOrbEv = !incIsWall && FORM_MODEL_RECIPES[cl.incoming.stage1Form].archetype === 'orb';
          const ctrIsOrbEv = !ctrIsWall && FORM_MODEL_RECIPES[cl.counter.stage1Form].archetype === 'orb';
          const evClashLift = !incIsWall && !ctrIsWall && (incIsOrbEv || ctrIsOrbEv) ? 1.85 : incIsOrbEv || ctrIsOrbEv ? 0.85 : 0;
          const clashX = incIsWall
            ? get3DWallX(cl.incoming.casterId)
            : ctrIsWall
              ? get3DWallX(cl.counter.casterId)
              : 0;
          _vA.set(clashX, ARENA_3D_CAST_Y + evClashLift, 0.2);
          const pA = SPELL_ELEMENT_PRESETS[ev.element];
          const pB = SPELL_ELEMENT_PRESETS[ev.elementB ?? ev.element];
          for (let i = 0; i < ev.count; i++) {
            _vB
              .set(Math.random() - 0.5, Math.random() - 0.35, Math.random() - 0.5)
              .normalize()
              .multiplyScalar(3.0 + Math.random() * 6.4);
            const preset = i % 2 === 0 ? pA : pB;
            const hex =
              ev.surge && i % 3 === 0
                ? '#fde047'
                : i % 3 === 0
                  ? preset.particleCore
                  : preset.particleMid;
            spawnParticle(_vA, _vB, hex, 0.48 + Math.random() * 0.42);
          }
        }
      }

      const renderWallAt = (
        slot: CachedRigSlot,
        portalSlot: PortalGate,
        wallX: number,
        form: FormKey | 'base',
        element: ElementId,
        grow: number,
        glyphKey?: string,
        glyphStrokes?: import('../engine/types').Stroke[],
      ) => {
        const rig = ensureRig(slot, form, element, true);
        rig.group.visible = true;
        orientVerticalWall(rig, wallX, elapsedSec, grow);
        updateSpellRigUniforms(
          rig,
          elapsedSec,
          rig.preset.dissolve + (1 - Math.min(1, grow)) * 0.45,
          Math.min(1, 0.35 + grow * 0.7),
          false,
        );
        const wallGlyphTex = textures.getGlyphCircleTexture(
          glyphKey ?? `wall:${form}:${element}`,
          glyphStrokes,
        );
        showGroundPortal(
          portalSlot,
          wallX,
          0.95 * Math.min(1, 0.45 + grow * 0.6),
          rig.preset.colorMid,
          rig.preset.colorCore,
          0.9 * Math.min(1, grow * 1.25),
          elapsedSec,
          wallGlyphTex,
        );
      };

      // ── 1. CLASH CINEMA (Spell-Driven 3D Dual-Spell Clash built from the two current spells' real animations!) ──
      if (cl) {
        const elapsed = Math.max(0, now - phaseStartRef.current.clash);
        const { incoming, counter, resolution, phase } = cl;
        const incDir = incoming.casterId === 0 ? 1 : -1;
        const ctrDir = counter.casterId === 0 ? 1 : -1;
        const incIsWall = incoming.mode === 'STATIONARY';
        const ctrIsWall = counter.mode === 'STATIONARY';
        const incHasWall = !incIsWall && Boolean(curFighters[incoming.casterId].activeWall);
        const ctrHasWall = !ctrIsWall && Boolean(curFighters[counter.casterId].activeWall);
        const incStartX = get3DProjectileOriginX(incoming.casterId, incHasWall);
        const ctrStartX = get3DProjectileOriginX(counter.casterId, ctrHasWall);
        const incWallX = get3DWallX(incoming.casterId);
        const ctrWallX = get3DWallX(counter.casterId);
        const incArch = FORM_MODEL_RECIPES[incoming.stage1Form].archetype;
        const ctrArch = FORM_MODEL_RECIPES[counter.stage1Form].archetype;
        const incIsOrb = !incIsWall && incArch === 'orb';
        const ctrIsOrb = !ctrIsWall && ctrArch === 'orb';
        const ORB_CLASH_ARC = 1.85;
        const midAirLift =
          !incIsWall && !ctrIsWall && (incIsOrb || ctrIsOrb)
            ? ORB_CLASH_ARC
            : incIsOrb || ctrIsOrb
              ? ORB_CLASH_ARC * 0.45
              : 0;
        const clashY = ARENA_3D_CAST_Y + midAirLift;
        const incGlyphTex = textures.getGlyphCircleTexture(`${cl.id}-inc`, incoming.strokes);
        const ctrGlyphTex = textures.getGlyphCircleTexture(`${cl.id}-ctr`, counter.strokes);
        const clashX = incIsWall
          ? incWallX + incDir * 0.4
          : ctrIsWall
            ? ctrWallX + ctrDir * 0.4
            : 0;
        sideFocusX = clashX;

        // Slim, sparse Clash Light Flashes pulled from both clashing spells' palettes (crisp pulse + quick decay)
        clashRaysTargetX = clashX;
        if (phase !== clashBeatPhase) {
          clashBeatPhase = phase;
          if (phase === 'clash-lock') {
            clashBeatNextAt = now;
          } else if (
            phase === 'resolve-breach' ||
            phase === 'resolve-surge' ||
            phase === 'resolve-nullify' ||
            phase === 'resolve-standoff'
          ) {
            clashResolveBeatsLeft = prefersReducedMotion ? 1 : 2;
            clashBeatNextAt = now;
          } else if (phase === 'incoming-approach') {
            clashBeatNextAt = now + 260;
          } else {
            clashBeatNextAt = Infinity;
            clashRaysIntensity = 0;
          }
        }

        if (phase === 'incoming-approach') {
          if (now >= clashBeatNextAt) {
            shuffleClashRayColors(incoming.element, counter.element, false);
            clashRaysIntensity = prefersReducedMotion ? 0.32 : 0.48;
            retroAudio.playClashBeat(false);
            clashBeatNextAt =
              now + (prefersReducedMotion ? 480 : 280 + Math.random() * 190);
          } else {
            clashRaysIntensity = Math.max(0.08, clashRaysIntensity - dt * 1.9);
          }
        } else if (phase === 'clash-lock') {
          if (now >= clashBeatNextAt) {
            shuffleClashRayColors(incoming.element, counter.element, false);
            clashRaysIntensity = prefersReducedMotion ? 0.52 : 0.78;
            retroAudio.playClashBeat(true);
            cameraShakePower = Math.max(cameraShakePower, prefersReducedMotion ? 0.05 : 0.18);
            hitStopFlash = Math.max(hitStopFlash, prefersReducedMotion ? 0.02 : 0.06);

            // Emit crisp clash sparks right on each clash beat
            const beatPreset =
              Math.random() > 0.5
                ? SPELL_ELEMENT_PRESETS[incoming.element]
                : SPELL_ELEMENT_PRESETS[counter.element];
            for (let b = 0; b < 8; b++) {
              _vA.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
              _vB.set(clashX, clashY, 0);
              _vA.multiplyScalar(3.0 + Math.random() * 4.8);
              spawnParticle(
                _vB,
                _vA,
                b % 2 === 0 ? beatPreset.particleCore : beatPreset.particleMid,
                0.32 + Math.random() * 0.24,
              );
            }

            // Cleaner, less frantic beat cadence so flashes stay punchy without overwhelming the spells
            const intervalMs = prefersReducedMotion
              ? 480
              : 210 + Math.random() * 170;
            clashBeatNextAt = now + intervalMs;
          } else {
            // Decay cleanly between beats so flashes read as sharp light bursts instead of constant glare
            clashRaysIntensity = Math.max(
              prefersReducedMotion ? 0.16 : 0.22,
              clashRaysIntensity - dt * 2.35,
            );
          }
        } else if (
          phase === 'resolve-breach' ||
          phase === 'resolve-surge' ||
          phase === 'resolve-nullify' ||
          phase === 'resolve-standoff'
        ) {
          if (clashResolveBeatsLeft > 0 && now >= clashBeatNextAt) {
            clashResolveBeatsLeft -= 1;
            shuffleClashRayColors(incoming.element, counter.element, phase === 'resolve-surge');
            clashRaysIntensity = prefersReducedMotion ? 0.48 : 0.72;
            retroAudio.playClashBeat(true);
            cameraShakePower = Math.max(cameraShakePower, prefersReducedMotion ? 0.05 : 0.16);
            clashBeatNextAt = now + (prefersReducedMotion ? 360 : 190 + Math.random() * 110);
          } else if (clashResolveBeatsLeft === 0) {
            clashRaysIntensity = Math.max(0, clashRaysIntensity - dt * 2.5);
          } else {
            clashRaysIntensity = Math.max(0.18, clashRaysIntensity - dt * 2.1);
          }
        }

        // Render any background standing wall belonging to a projectile caster during the clash
        if (incHasWall && !ctrIsWall) {
          const fw = curFighters[incoming.casterId].activeWall!;
          renderWallAt(
            incoming.casterId === 0 ? wallSlot0 : wallSlot1,
            incoming.casterId === 0 ? wallPortal0 : wallPortal1,
            get3DWallX(incoming.casterId),
            fw.form,
            fw.element,
            1,
            `standing-wall-${incoming.casterId}-${fw.name}`,
            fw.contender?.strokes,
          );
        }
        if (ctrHasWall && !incIsWall) {
          const fw = curFighters[counter.casterId].activeWall!;
          renderWallAt(
            counter.casterId === 0 ? wallSlot0 : wallSlot1,
            counter.casterId === 0 ? wallPortal0 : wallPortal1,
            get3DWallX(counter.casterId),
            fw.form,
            fw.element,
            1,
            `standing-wall-${counter.casterId}-${fw.name}`,
            fw.contender?.strokes,
          );
        }

        // Helper: render a projectile contender along its authentic form-specific flight trajectory into clashX
        const renderSpellApproach = (
          contender: typeof incoming,
          slot: CachedRigSlot,
          launchPortal: PortalGate,
          dir: number,
          startX: number,
          glyphTex: THREE.Texture,
          rawU: number,
          startBiasU: number,
        ): number => {
          const rig = ensureRig(slot, contender.stage1Form, contender.element);
          const easedU = easeOutQuad(rawU);
          const flightU = startBiasU + (1 - startBiasU) * easedU;
          const span = Math.max(1.2, Math.abs(clashX - startX));
          const baseScale = 1.06;
          const aimPitch =
            rig.archetype !== 'orb' && midAirLift > 0.02
              ? Math.atan2(clashY - ARENA_3D_CAST_Y, span)
              : 0;

          if (rig.isWhirlBeam) {
            const tipX = startX + (clashX - startX) * flightU;
            const tipY = ARENA_3D_CAST_Y + (clashY - ARENA_3D_CAST_Y) * flightU;
            const beamPulse = rig.isWhirlBeam ? 1 + Math.sin(simTimeSec * 16) * 0.1 : 1;
            renderContinuousBeam(
              rig,
              startX,
              tipX,
              dir,
              baseScale * beamPulse,
              simTimeSec,
              rig.preset.dissolve,
              1,
              false,
              1.0,
              ARENA_3D_CAST_Y,
              tipY,
            );
            // Keep caster launch portal blazing behind the extending beam
            showLaunchPortal(
              launchPortal,
              startX - dir * 0.08,
              ARENA_3D_CAST_Y,
              dir,
              1.24 + Math.sin(simTimeSec * 10) * 0.07,
              rig.preset.colorMid,
              rig.preset.colorCore,
              0.94,
              rig.isWhirlBeam ? 4.4 : 3.4,
              simTimeSec,
              glyphTex,
            );
            if (Math.random() < 0.62) {
              const along = Math.random() < 0.55 ? 1.0 : Math.random();
              const px = startX + (tipX - startX) * along;
              const py = ARENA_3D_CAST_Y + (tipY - ARENA_3D_CAST_Y) * along;
              _vA.set(px, py + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.45);
              _vB.set(-dir * (1.8 + Math.random() * 2.2), (Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 0.7);
              spawnParticle(_vA, _vB, Math.random() > 0.45 ? rig.preset.particleCore : rig.preset.particleMid, 0.36);
            }
            return tipY;
          }

          rig.group.visible = true;
          const stretchZ =
            rig.archetype === 'vortex'
              ? baseScale * (1.1 + Math.sin(simTimeSec * 11) * 0.12)
              : baseScale;
          const backDist = Math.min(2.35, rig.length * 0.85 * baseScale);
          const endBackX = clashX - dir * Math.cos(aimPitch) * backDist;
          const endBackY = clashY - Math.sin(aimPitch) * backDist;
          // Crescent dashes snap faster at the end; orbs follow a smooth rising arc into clashY
          const progressX =
            rig.archetype === 'crescent'
              ? startBiasU + (1 - startBiasU) * (easedU * 0.55 + rawU * rawU * 0.45)
              : flightU;
          const cx = startX + (endBackX - startX) * progressX;
          let cy = ARENA_3D_CAST_Y;
          const useCompressArc = rig.archetype === 'orb';
          if (useCompressArc) {
            // Smooth rising parabolic arc climbing from cast height up to the mid-air clash point
            cy = ARENA_3D_CAST_Y + midAirLift * (1 - (1 - flightU) * (1 - flightU));
          } else if (midAirLift > 0.02) {
            // Direct travel spell aims straight upward from caster toward the mid-air orb clash point
            cy = ARENA_3D_CAST_Y + (endBackY - ARENA_3D_CAST_Y) * progressX;
          }

          rig.group.position.set(cx, cy, 0);
          orientHorizontalSpell(rig, dir, simTimeSec, baseScale, baseScale, stretchZ);
          if (useCompressArc) {
            const slope = (2 * midAirLift * (1 - flightU)) / span;
            rig.group.rotation.z = dir * Math.atan(slope) * 0.85;
          } else if (aimPitch > 0.001) {
            rig.group.rotation.z = dir * aimPitch;
          } else if (rig.archetype === 'crescent') {
            // Dynamic kinetic slash bank during dash approach
            rig.bodyPivot.rotation.set(Math.sin(simTimeSec * 12) * 0.24, 0, dir * 0.16);
          }
          const approachMotion = startBiasU > 0.1 && rawU < 0.02 ? 0.45 : 1.0;
          updateSpellRigUniforms(rig, simTimeSec, rig.preset.dissolve, 1, false, 1.0, 1.0, approachMotion);

          // Fading departure magic portal for launched non-beam projectiles
          if (rawU < 0.62 && startBiasU < 0.1) {
            showLaunchPortal(
              launchPortal,
              startX - dir * 0.08,
              ARENA_3D_CAST_Y,
              dir,
              1.18 + rawU * 0.35,
              rig.preset.colorMid,
              rig.preset.colorCore,
              Math.max(0, 0.85 * (1 - rawU / 0.62)),
              3.0,
              simTimeSec,
              glyphTex,
            );
          }

          if (Math.random() < 0.55) {
            _vA.set(cx - dir * 0.2, cy + (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.4);
            _vB.set(-dir * (1.8 + Math.random() * 2.2), (Math.random() - 0.5) * 1.1, (Math.random() - 0.5) * 0.6);
            spawnParticle(_vA, _vB, Math.random() > 0.4 ? rig.preset.particleMid : rig.preset.particleCore, 0.38);
          }
          return cy;
        };

        // Helper: render a projectile contender during clash-lock with form-specific collision kinematics
        const renderSpellClashLock = (
          contender: typeof incoming,
          slot: CachedRigSlot,
          launchPortal: PortalGate,
          dir: number,
          startX: number,
          glyphTex: THREE.Texture,
          jitterOffset: number,
          pushOffset: number,
        ) => {
          const rig = ensureRig(slot, contender.stage1Form, contender.element);
          const lockTipX = clashX + jitterOffset + pushOffset;
          if (rig.isWhirlBeam) {
            const beamPulse = 1.14 + Math.sin(simTimeSec * (rig.isWhirlBeam ? 17 : 12)) * 0.1;
            renderContinuousBeam(
              rig,
              startX,
              lockTipX,
              dir,
              beamPulse,
              simTimeSec,
              rig.preset.dissolve,
              1,
              false,
              1.0,
              ARENA_3D_CAST_Y,
              clashY,
            );
            showLaunchPortal(
              launchPortal,
              startX - dir * 0.08,
              ARENA_3D_CAST_Y,
              dir,
              1.3 + Math.sin(simTimeSec * 12) * 0.09,
              rig.preset.colorMid,
              rig.preset.colorCore,
              0.96,
              rig.isWhirlBeam ? 4.8 : 3.8,
              simTimeSec,
              glyphTex,
            );
            if (Math.random() < 0.52) {
              const along = Math.random();
              const px = startX + (clashX + pushOffset - startX) * along;
              const py = ARENA_3D_CAST_Y + (clashY - ARENA_3D_CAST_Y) * along;
              _vA.set(px, py + (Math.random() - 0.5) * 0.65, (Math.random() - 0.5) * 0.55);
              _vB.set(dir * (2.2 + Math.random() * 2.4), (Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.2);
              spawnParticle(_vA, _vB, Math.random() > 0.45 ? rig.preset.particleCore : rig.preset.particleMid, 0.36);
            }
            return;
          }

          rig.group.visible = true;
          const tipOffset = Math.min(2.45, rig.length * 0.88);
          const spanLock = Math.max(0.5, Math.abs(clashX + pushOffset - startX));
          const aimPitch =
            rig.archetype !== 'orb' && midAirLift > 0.02
              ? Math.atan2(clashY - ARENA_3D_CAST_Y, spanLock)
              : 0;
          let sx = 1.12;
          let sy = 1.12;
          let sz = 1.12;
          let yJitter = 0;

          if (rig.archetype === 'orb') {
            // Violent compression squash-and-stretch pressing into the opposing spell
            const squash = Math.sin(elapsedSec * 24) * 0.14;
            sx = 1.18 + squash;
            sy = 1.18 + squash;
            sz = 1.0 - squash * 0.85;
            yJitter = Math.sin(elapsedSec * 14) * 0.09;
          } else if (rig.archetype === 'vortex') {
            // High-RPM drill boring into the clash point with axial pulse
            sz = 1.2 + Math.sin(elapsedSec * 18) * 0.14;
            sx = 1.1;
            sy = 1.1;
          } else if (rig.archetype === 'crescent') {
            // Sharp vibrating blade clash
            yJitter = Math.cos(elapsedSec * 36) * 0.07;
          }

          rig.group.position.set(
            lockTipX - dir * Math.cos(aimPitch) * tipOffset,
            clashY - Math.sin(aimPitch) * tipOffset + yJitter,
            0,
          );
          orientHorizontalSpell(rig, dir, simTimeSec * (rig.archetype === 'vortex' ? 1.5 : 1.0), sx, sy, sz);
          if (aimPitch > 0.001) {
            rig.group.rotation.z = dir * aimPitch;
          }
          if (rig.archetype === 'crescent') {
            rig.bodyPivot.rotation.set(Math.sin(elapsedSec * 32) * 0.32, 0, Math.cos(elapsedSec * 26) * 0.22);
          }
          updateSpellRigUniforms(rig, simTimeSec, rig.preset.dissolve, 1, false);
        };

        if (phase === 'counter-manifest') {
          const u = Math.min(1, elapsed / 650);
          sideFocusX = ctrIsWall ? ctrWallX : ctrStartX;

          // Keep the incoming spell visibly suspended/poised in its authentic form across the arena!
          if (incIsWall) {
            renderWallAt(
              wallSlot0,
              wallPortal0,
              incWallX,
              incoming.stage1Form,
              incoming.element,
              1,
              `${cl.id}-inc`,
              incoming.strokes,
            );
          } else {
            renderSpellApproach(
              incoming,
              primarySlot,
              mainPortal,
              incDir,
              incStartX,
              incGlyphTex,
              0,
              0.25 + u * 0.08,
            );
          }

          // Animate the counter spell using its REAL form-specific summon choreography (matching regular spawning!)
          if (ctrIsWall) {
            renderWallAt(
              wallSlot1,
              wallPortal1,
              ctrWallX,
              counter.stage1Form,
              counter.element,
              u,
              `${cl.id}-ctr`,
              counter.strokes,
            );
            if (Math.random() < 0.65) {
              const p = SPELL_ELEMENT_PRESETS[counter.element];
              _vA.set(ctrWallX + (Math.random() - 0.5) * 1.4, ARENA_3D_GROUND_Y + 0.15, (Math.random() - 0.5) * 1.1);
              _vB.set((Math.random() - 0.5) * 1.1, 2.2 + Math.random() * 2.4, (Math.random() - 0.5) * 1.1);
              spawnParticle(_vA, _vB, Math.random() > 0.4 ? p.particleMid : p.particleCore, 0.44);
            }
          } else {
            const rig = ensureRig(secondarySlot, counter.stage1Form, counter.element);
            const overshoot = 1 + 1.75 * Math.pow(u - 1, 3) + 0.85 * Math.pow(u - 1, 2);
            const sc = Math.max(0.18, 1.04 * overshoot);
            const dissolveVal = (1 - u) * 0.52 + rig.preset.dissolve;
            const alphaVal = Math.min(1, 0.38 + u * 0.85);

            if (rig.isWhirlBeam) {
              // Authentic growing muzzle beam firing out of the counter's directional magic circle
              const muzzleTipX = ctrStartX + ctrDir * (0.85 + 2.25 * easeOutQuad(u));
              renderContinuousBeam(
                rig,
                ctrStartX,
                muzzleTipX,
                ctrDir,
                0.44 + 0.66 * u,
                simTimeSec,
                dissolveVal,
                alphaVal,
                false,
              );
              shockRing.visible = u > 0.18;
              shockRing.position.set(muzzleTipX - ctrDir * 0.18, ARENA_3D_CAST_Y, 0.08);
              shockRing.scale.setScalar(0.5 + u * 0.48 + Math.sin(simTimeSec * 14) * 0.08);
              shockMat.color.set(rig.preset.colorCore);
              shockMat.opacity = Math.min(0.84, u * 1.1);
            } else {
              rig.group.visible = true;
              const orbLift =
                rig.archetype === 'orb'
                  ? easeOutQuad(u) * 0.36 + Math.sin(elapsedSec * 8) * 0.07
                  : 0;
              const dashLunge =
                rig.archetype === 'crescent' ? ctrDir * easeOutExpo(u) * 0.45 : 0;
              rig.group.position.set(ctrStartX + dashLunge, ARENA_3D_CAST_Y + orbLift, 0);
              const stretchZ =
                rig.archetype === 'vortex'
                  ? Math.max(0.24, sc * (0.45 + 0.72 * u))
                  : Math.max(0.2, sc * (0.38 + 0.62 * u));
              orientHorizontalSpell(rig, ctrDir, simTimeSec, sc, sc, stretchZ);
              if (rig.archetype === 'crescent') {
                rig.bodyPivot.rotation.set(-0.28 + easeOutQuad(u) * 0.42, 0, ctrDir * 0.18);
              }
              updateSpellRigUniforms(rig, simTimeSec, dissolveVal, alphaVal, false);
            }

            showLaunchPortal(
              secondaryPortal,
              ctrStartX - ctrDir * 0.08,
              ARENA_3D_CAST_Y,
              ctrDir,
              0.28 + 0.96 * easeOutQuad(u),
              rig.preset.colorMid,
              rig.preset.colorCore,
              Math.min(0.95, u * 1.55),
              rig.archetype === 'beam' ? 3.2 : 2.4,
              simTimeSec,
              ctrGlyphTex,
            );

            // Converging elemental summon sparks pulled into the counter portal
            if (Math.random() < 0.7) {
              _vA.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
              _vB.set(ctrStartX, ARENA_3D_CAST_Y, 0).addScaledVector(_vA, 1.75 + Math.random() * 1.0);
              _vA.multiplyScalar(-2.8);
              spawnParticle(
                _vB,
                _vA,
                Math.random() > 0.35 ? rig.preset.particleMid : rig.preset.particleCore,
                0.44,
              );
            }
          }

          // Spell-driven counter-manifest camera framing tailored to the counter spell's archetype
          if (isCinema) {
            camDampLambda = 9.0;
            if (ctrIsWall) {
              _camGoalPos.set(ctrWallX + ctrDir * 2.75, ARENA_3D_GROUND_Y + 1.15 + u * 0.35, 6.4);
              _camGoalLook.set(ctrWallX - ctrDir * 0.4, ARENA_3D_GROUND_Y + 1.35, 0);
              camGoalFov = 45;
            } else if (ctrArch === 'beam') {
              // Side-angle barrel shot tracking the counter beam muzzle firing down the corridor
              _camGoalPos.set(
                ctrStartX + ctrDir * (2.6 + u * 0.3),
                ARENA_3D_CAST_Y + 0.92,
                6.2,
              );
              _camGoalLook.set(ctrStartX + ctrDir * 3.8, ARENA_3D_CAST_Y, 0);
              camGoalFov = 47;
            } else if (ctrArch === 'orb') {
              // Low hero rising shot framing the condensing counter orb lifting off
              _camGoalPos.set(
                ctrStartX + ctrDir * (2.35 - u * 0.25),
                ARENA_3D_GROUND_Y + 0.95 + u * 0.38,
                4.9,
              );
              _camGoalLook.set(ctrStartX + ctrDir * 0.45, ARENA_3D_CAST_Y + 0.25, 0);
              camGoalFov = 45;
            } else {
              // Kinetic tight-arc sweep tracking crescent slash / vortex spin-up
              const arcAngle = (u - 0.5) * 0.68;
              _camGoalPos.set(
                ctrStartX + Math.sin(arcAngle) * 3.5 * ctrDir,
                ARENA_3D_CAST_Y + 0.96,
                Math.cos(arcAngle) * 4.9 + 0.9,
              );
              _camGoalLook.set(ctrStartX + ctrDir * 0.85, ARENA_3D_CAST_Y, 0);
              camGoalFov = 45;
            }
          }
        } else if (phase === 'incoming-approach') {
          const rawU = Math.min(1, elapsed / 700);
          let ctrY = ARENA_3D_CAST_Y;
          let incY = ARENA_3D_CAST_Y;

          if (ctrIsWall) {
            renderWallAt(
              wallSlot1,
              wallPortal1,
              ctrWallX,
              counter.stage1Form,
              counter.element,
              1,
              `${cl.id}-ctr`,
              counter.strokes,
            );
          } else {
            ctrY = renderSpellApproach(
              counter,
              secondarySlot,
              secondaryPortal,
              ctrDir,
              ctrStartX,
              ctrGlyphTex,
              rawU,
              0,
            );
          }

          if (incIsWall) {
            renderWallAt(
              wallSlot0,
              wallPortal0,
              incWallX,
              incoming.stage1Form,
              incoming.element,
              1,
              `${cl.id}-inc`,
              incoming.strokes,
            );
          } else {
            incY = renderSpellApproach(
              incoming,
              primarySlot,
              mainPortal,
              incDir,
              incStartX,
              incGlyphTex,
              rawU,
              0.3,
            );
          }

          const highestY = Math.max(ctrY, incY);
          sideFocusYBoost = Math.max(0, (highestY - ARENA_3D_CAST_Y) * 0.35);

          // Spell-driven approach camera framing based on the clashing spell pair
          if (isCinema) {
            camDampLambda = 8.5;
            if (!incIsWall && !ctrIsWall && incArch === 'beam' && ctrArch === 'beam') {
              // Low sweeping beam-corridor frame showing both portals blasting beams across the arena
              _camGoalPos.set(clashX, ARENA_3D_GROUND_Y + 1.18, 10.6 - rawU * 0.8);
              _camGoalLook.set(clashX, ARENA_3D_CAST_Y + 0.05, 0);
              camGoalFov = 45;
            } else if (clashPresetRef.current === 'overhead-clash') {
              // Sweeping overhead aerial view watching both spells converge across the arena
              _camGoalPos.set(clashX, 7.6 - rawU * 0.9, 4.4 - rawU * 0.5);
              _camGoalLook.set(clashX, ARENA_3D_CAST_Y, 0);
              camGoalFov = 48;
            } else if (clashPresetRef.current === 'low-clash-sweep') {
              // Low dramatic zoomed-out collision track skimming the flagstones
              _camGoalPos.set(clashX + incDir * (1.2 - rawU * 0.8), ARENA_3D_GROUND_Y + 0.96, 11.4 - easeOutQuad(rawU) * 1.1);
              _camGoalLook.set(clashX, ARENA_3D_CAST_Y + 0.22, 0);
              camGoalFov = 50;
            } else if (incIsOrb || ctrIsOrb) {
              // Elevated arc-tracking camera so high parabolic orb & mid-air upward clashes stay gloriously in frame
              const arcLift = Math.max(midAirLift, Math.max(0, highestY - ARENA_3D_CAST_Y));
              _camGoalPos.set(clashX, 2.25 + arcLift * 0.52, 12.1 - rawU * 0.6);
              _camGoalLook.set(clashX, ARENA_3D_CAST_Y + arcLift * 0.55, 0);
              camGoalFov = 48;
            } else if (incIsWall || ctrIsWall) {
              // Tighter defender-wall intercept shot
              const wallDir = ctrIsWall ? ctrDir : incDir;
              _camGoalPos.set(clashX + wallDir * 1.1, 1.62, 9.8 - rawU * 0.9);
              _camGoalLook.set(clashX, ARENA_3D_CAST_Y, 0);
              camGoalFov = 44;
            } else {
              // Fast closing collision dolly for dashes / vortexes / mixed clashes
              _camGoalPos.set(clashX, 1.75, 11.2 - easeOutQuad(rawU) * 1.8);
              _camGoalLook.set(clashX, ARENA_3D_CAST_Y, 0);
              camGoalFov = 46;
            }
          }
        } else if (phase === 'clash-lock') {
          const jitter = Math.sin(elapsedSec * 52) * 0.14;
          const push =
            resolution.winnerSide === 'incoming'
              ? incDir * Math.min(0.65, (elapsed / 1100) * 0.65)
              : resolution.winnerSide === 'counter'
                ? ctrDir * Math.min(0.65, (elapsed / 1100) * 0.65)
                : 0;

          if (ctrIsWall) {
            renderWallAt(
              wallSlot1,
              wallPortal1,
              ctrWallX + jitter * 0.5,
              counter.stage1Form,
              counter.element,
              1,
              `${cl.id}-ctr`,
              counter.strokes,
            );
          } else {
            renderSpellClashLock(
              counter,
              secondarySlot,
              secondaryPortal,
              ctrDir,
              ctrStartX,
              ctrGlyphTex,
              jitter,
              push,
            );
          }

          if (incIsWall) {
            renderWallAt(
              wallSlot0,
              wallPortal0,
              incWallX - jitter * 0.5,
              incoming.stage1Form,
              incoming.element,
              1,
              `${cl.id}-inc`,
              incoming.strokes,
            );
          } else {
            renderSpellClashLock(
              incoming,
              primarySlot,
              mainPortal,
              incDir,
              incStartX,
              incGlyphTex,
              -jitter,
              push,
            );
          }

          // Pulsing twin 3D Clash Shockwave Rings right where spell tips collide
          const cyc = (elapsed % 440) / 440;
          shockRing.visible = true;
          shockRing.position.set(clashX + push, clashY, 0.2);
          shockRing.scale.setScalar(0.75 + easeOutExpo(cyc) * 2.55);
          shockMat.color.set(resolution.elementInteraction.tintColor);
          shockMat.opacity = Math.max(0.16, (1 - cyc) * 0.9);

          shockRing2.visible = true;
          shockRing2.position.set(clashX + push, clashY, 0.2);
          shockRing2.rotation.set(0.55, 0.55, -elapsedSec * 7.2);
          shockRing2.scale.setScalar(0.5 + easeOutExpo((cyc + 0.5) % 1) * 2.0);
          shockMat2.color.set('#ffffff');
          shockMat2.opacity = 0.82;

          // Double-form Clash telegraph: ignite a pulsing arcane sigil charging in the floor right under the clash point
          // (uses dedicated floorPortal so it never steals mainPortal/secondaryPortal from active beams!)
          const floorContender =
            resolution.winnerSide === 'counter' && counter.stage2Form
              ? counter
              : incoming.stage2Form
                ? incoming
                : counter.stage2Form
                  ? counter
                  : null;
          if (floorContender) {
            const chargeU = Math.min(1, elapsed / 1100);
            const fbRig = ensureFloorBeamRig(floorContender.element);
            fbRig.group.visible = true;
            fbRig.group.position.set(clashX + push, ARENA_3D_GROUND_Y, 0);
            fbRig.update(chargeU, 0, 0, simTimeSec, false);
            showGroundPortal(
              floorPortal,
              clashX + push,
              0.72 + chargeU * 0.58,
              fbRig.preset.colorMid,
              fbRig.preset.colorCore,
              0.42 + chargeU * 0.45,
              elapsedSec,
              textures.getGlyphCircleTexture(`${cl.id}-floor-lock`, floorContender.strokes),
            );
          }

          // Spell-driven & randomized clash-lock camera choreography
          if (isCinema) {
            camDampLambda = 9.0;
            if (clashPresetRef.current === 'overhead-clash') {
              const orbit = Math.sin(elapsedSec * 1.6) * 1.6;
              _camGoalPos.set(clashX + push + orbit, clashY + 6.3, 2.8);
              _camGoalLook.set(clashX + push, clashY, 0);
              camGoalFov = 46;
            } else if (clashPresetRef.current === 'low-clash-sweep') {
              const sway = Math.sin(elapsedSec * 1.9) * 1.8;
              _camGoalPos.set(clashX + push + sway, ARENA_3D_GROUND_Y + 0.95, 8.6 + midAirLift * 0.55);
              _camGoalLook.set(clashX + push, clashY * 0.85, 0);
              camGoalFov = 50;
            } else if (clashPresetRef.current === 'diagonal-tension') {
              const sway = Math.sin(elapsedSec * 1.7) * 1.3;
              _camGoalPos.set(clashX + push + incDir * 2.4 + sway, clashY + 2.55, 6.8 + midAirLift * 0.45);
              _camGoalLook.set(clashX + push, clashY, 0);
              camGoalFov = 46;
            } else if (!incIsWall && !ctrIsWall && incArch === 'beam' && ctrArch === 'beam') {
              // Sweeping beam-struggle dolly wide enough to appreciate both glowing portals & locked shafts across the longer runway
              const orbit = Math.sin(elapsedSec * 1.55) * 2.7;
              _camGoalPos.set(clashX + push + orbit, clashY + 0.75, 10.6);
              _camGoalLook.set(clashX + push, clashY, 0);
              camGoalFov = 49;
            } else if (incIsWall || ctrIsWall) {
              // Dramatic angled wall-defense close-up
              const wallDir = ctrIsWall ? ctrDir : incDir;
              const sway = Math.sin(elapsedSec * 2.0) * 1.25;
              _camGoalPos.set(clashX + push + wallDir * 1.5 + sway, ARENA_3D_GROUND_Y + 1.35, 7.6);
              _camGoalLook.set(clashX + push, clashY, 0);
              camGoalFov = 46;
            } else if (incIsOrb || ctrIsOrb) {
              // Wide dynamic mid-air orbit framing the suspended orb clash & angled counter spell cleanly
              const orbit = Math.sin(elapsedSec * 1.85) * 2.2;
              _camGoalPos.set(clashX + push + orbit, clashY + 0.65, 10.8);
              _camGoalLook.set(clashX + push, ARENA_3D_CAST_Y + midAirLift * 0.72, 0);
              camGoalFov = 50;
            } else {
              // Wide high-energy clash orbit
              const orbit = Math.sin(elapsedSec * 2.1) * 2.2;
              _camGoalPos.set(clashX + push + orbit, clashY + 0.95, 8.8);
              _camGoalLook.set(clashX + push, clashY, 0);
              camGoalFov = 48;
            }
          }
        } else if (phase === 'resolve-nullify') {
          if (
            (resolution.outcome === 'COUNTER_WALL_NULLIFY' ||
              resolution.outcome === 'DUAL_WALL_OVERLOAD') &&
            resolution.survivingCounterWallHp > 0
          ) {
            renderWallAt(
              wallSlot1,
              wallPortal1,
              ctrWallX,
              counter.stage1Form,
              counter.element,
              1,
              `${cl.id}-ctr`,
              counter.strokes,
            );
          } else if (
            (resolution.outcome === 'INCOMING_WALL_NULLIFY' ||
              resolution.outcome === 'DUAL_WALL_OVERLOAD') &&
            resolution.survivingIncomingWallHp > 0
          ) {
            renderWallAt(
              wallSlot0,
              wallPortal0,
              incWallX,
              incoming.stage1Form,
              incoming.element,
              1,
              `${cl.id}-inc`,
              incoming.strokes,
            );
          } else {
            const u = Math.min(1, elapsed / 750);
            shockRing.visible = u < 0.95;
            shockRing.position.set(clashX, clashY, 0.25);
            shockRing.scale.setScalar(0.9 + easeOutExpo(u) * 3.6);
            shockMat.color.set('#ffffff');
            shockMat.opacity = Math.max(0, (1 - u) * 0.9);
          }
          if (isCinema) {
            _camGoalPos.set(0, 2.35, 18.8);
            _camGoalLook.set(0, 0.18, 0);
            camGoalFov = 48;
            camDampLambda = 5.5;
          }
        } else if (phase === 'resolve-standoff') {
          if (resolution.survivingIncomingWallHp > 0) {
            renderWallAt(
              wallSlot0,
              wallPortal0,
              incWallX,
              incoming.stage1Form,
              incoming.element,
              1,
              `${cl.id}-inc`,
              incoming.strokes,
            );
          }
          if (resolution.survivingCounterWallHp > 0) {
            renderWallAt(
              wallSlot1,
              wallPortal1,
              ctrWallX,
              counter.stage1Form,
              counter.element,
              1,
              `${cl.id}-ctr`,
              counter.strokes,
            );
          }
          if (isCinema) {
            _camGoalPos.set(0, 2.95, 22.0);
            _camGoalLook.set(0, 0.25, 0);
            camGoalFov = 48;
          }
        } else if (phase === 'resolve-breach' || phase === 'resolve-surge') {
          const isIncomingWinner = resolution.winnerSide === 'incoming';
          const win = isIncomingWinner ? incoming : counter;
          const winDir = isIncomingWinner ? incDir : ctrDir;
          const winOriginX = isIncomingWinner ? incStartX : ctrStartX;
          const winGlyphTex = isIncomingWinner ? incGlyphTex : ctrGlyphTex;
          const losingWizardId: 0 | 1 = winDir > 0 ? 1 : 0;
          const losingWizX = get3DWizardX(losingWizardId);
          const targetX = losingWizX - winDir * 0.75;
          // Drive winning spell smoothly across the extended Clash resolve hold straight into the losing wizard
          const rawU = Math.min(1, elapsed / 1550);
          const u = easeOutQuad(rawU);
          const wx = clashX + (targetX - clashX) * u;
          const isSurge = phase === 'resolve-surge';
          sideFocusX = wx;

          const rig = ensureRig(primarySlot, win.stage1Form, win.element);
          const sc = isSurge ? 1.36 : 1.16;
          let wy = THREE.MathUtils.lerp(clashY, ARENA_3D_CAST_Y, u);

          if (rig.isWhirlBeam) {
            // Winning beam stays anchored to its blazing launch portal and blasts straight through into the loser
            const beamPulse = rig.isWhirlBeam ? 1 + Math.sin(simTimeSec * 16) * 0.13 : 1;
            renderContinuousBeam(
              rig,
              winOriginX,
              wx,
              winDir,
              sc * beamPulse,
              simTimeSec,
              rig.preset.dissolve,
              1,
              isSurge,
              1.0,
              ARENA_3D_CAST_Y,
              wy,
            );
            showLaunchPortal(
              mainPortal,
              winOriginX - winDir * 0.08,
              ARENA_3D_CAST_Y,
              winDir,
              1.32 + Math.sin(simTimeSec * 11) * 0.08,
              rig.preset.colorMid,
              rig.preset.colorCore,
              0.96,
              rig.isWhirlBeam ? 4.6 : 3.8,
              simTimeSec,
              winGlyphTex,
            );
            if (Math.random() < 0.72) {
              const along = Math.random() < 0.5 ? 1.0 : Math.random();
              const px = winOriginX + (wx - winOriginX) * along;
              const py = ARENA_3D_CAST_Y + (wy - ARENA_3D_CAST_Y) * along;
              _vA.set(px, py + (Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.5);
              _vB.set(winDir * (2.2 + Math.random() * 2.8), (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 0.9);
              spawnParticle(
                _vA,
                _vB,
                isSurge && Math.random() < 0.28 ? '#fde047' : rig.preset.particleCore,
                0.42,
              );
            }
          } else {
            rig.group.visible = rawU < 0.92;
            const rigWorldLen = rig.length * sc;
            const ORB_BREACH_ARC = midAirLift > 0.02 ? 0.75 : 1.45;
            const useCompressArc = rig.archetype === 'orb';
            if (useCompressArc) {
              wy =
                THREE.MathUtils.lerp(clashY, ARENA_3D_CAST_Y, u) +
                evalCompressArcOffset(u, ORB_BREACH_ARC);
              sideFocusYBoost = Math.max(0, (wy - ARENA_3D_CAST_Y) * 0.35);
            }
            const stretchZ =
              rig.archetype === 'vortex' ? sc * (1.14 + Math.sin(simTimeSec * 14) * 0.12) : sc;
            rig.group.position.set(
              wx - winDir * Math.min(rigWorldLen * 0.65, 1.8),
              wy,
              0,
            );
            orientHorizontalSpell(rig, winDir, simTimeSec, sc, sc, stretchZ);
            if (useCompressArc) {
              const breachSpan = Math.max(1.2, Math.abs(targetX - clashX));
              const slope =
                evalCompressArcSlope(u, ORB_BREACH_ARC, breachSpan) -
                (clashY - ARENA_3D_CAST_Y) / breachSpan;
              rig.group.rotation.z = winDir * Math.atan(slope) * 0.85;
            } else if (midAirLift > 0.02) {
              const breachSpan = Math.max(1.2, Math.abs(targetX - clashX));
              rig.group.rotation.z =
                winDir * Math.atan2(ARENA_3D_CAST_Y - clashY, breachSpan);
            } else if (rig.archetype === 'crescent') {
              rig.bodyPivot.rotation.set(Math.sin(simTimeSec * 14) * 0.22, 0, winDir * 0.18);
            }
            updateSpellRigUniforms(rig, simTimeSec, rig.preset.dissolve, 1, isSurge, 1.0, 1.0, 1.0);

            if (Math.random() < 0.68) {
              _vA.set(wx - winDir * 0.3, wy + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.5);
              _vB.set(-winDir * (1.8 + Math.random() * 2.4), (Math.random() - 0.5) * 1.3, (Math.random() - 0.5) * 0.8);
              spawnParticle(
                _vA,
                _vB,
                isSurge && Math.random() < 0.28 ? '#fde047' : rig.preset.particleMid,
                0.42,
              );
            }
          }

          // Trigger the winning spell's dedicated customized 3D damage effect right as it breaks into the losing wizard!
          if (rawU >= 0.62) {
            const dmgU = Math.min(1, (rawU - 0.62) / 0.38);
            const dmgRig = ensureDamageRig(win.stage1Form, win.element);
            dmgRig.group.visible = true;
            dmgRig.group.position.set(
              losingWizX,
              ARENA_3D_CAST_Y + (win.element === 'LIGHTNING' ? 0.56 : 0),
              0.08,
            );
            dmgRig.update(dmgU, simTimeSec, winDir, isSurge, win.stage1Form === 'whirl');
            if (dmgU < 0.85 && Math.random() < 0.65) {
              _vA.set(
                losingWizX + (Math.random() - 0.5) * 1.1,
                ARENA_3D_CAST_Y + (Math.random() - 0.45) * 1.2,
                (Math.random() - 0.5) * 0.9,
              );
              _vB.set(
                winDir * (1.2 + Math.random() * 2.6) + (Math.random() - 0.5) * 2.0,
                0.8 + Math.random() * 2.4,
                (Math.random() - 0.5) * 2.0,
              );
              spawnParticle(
                _vA,
                _vB,
                isSurge && Math.random() < 0.28
                  ? '#fde047'
                  : Math.random() > 0.45
                    ? dmgRig.preset.particleCore
                    : dmgRig.preset.particleMid,
                0.4,
              );
            }
          }

          // Double-form Clash breakthrough: erupt the second form's vertical floor-beam right out of the clash floor
          if (win.stage2Form) {
            const fbRig = ensureFloorBeamRig(win.element);
            const eruptU = Math.min(1, elapsed / 320);
            const fadeU = Math.max(0, Math.min(1, (elapsed - 650) / 550));
            fbRig.group.visible = fadeU < 0.98;
            fbRig.group.position.set(clashX, ARENA_3D_GROUND_Y, 0);
            fbRig.update(1, eruptU, fadeU, simTimeSec, isSurge);
            if (fadeU < 0.95) {
              showGroundPortal(
                floorPortal,
                clashX,
                1.28 * (1 - fadeU * 0.35),
                fbRig.preset.colorMid,
                fbRig.preset.colorCore,
                (1 - fadeU) * 0.92,
                elapsedSec,
                textures.getGlyphCircleTexture(`${cl.id}-win-floor`, win.strokes),
              );
            }
          }

          if (isSurge) {
            shockRing2.visible = true;
            shockRing2.position.set(wx, wy, 0);
            shockRing2.rotation.set(0.25, winDir * 0.4, simTimeSec * 8);
            shockRing2.scale.setScalar(1.35 + Math.sin(simTimeSec * 16) * 0.18);
            shockMat2.color.set('#fde047');
            shockMat2.opacity = 0.9;
          }

          // Spell-driven breakthrough camera tracking the winning spell, transitioning into a randomized hit angle on impact
          if (isCinema) {
            if (rawU >= 0.62) {
              const dmgU = Math.min(1, (rawU - 0.62) / 0.38);
              const shot = applyImpactCameraAngle(
                clashImpactPresetRef.current,
                losingWizX,
                winDir,
                dmgU,
                Boolean(win.stage2Form),
              );
              camGoalFov = shot.fov;
              camDampLambda = shot.damp;
              isOverShoulderShot = false;
            } else {
              camDampLambda = 10.0;
              if (rig.archetype === 'orb') {
                _camGoalPos.set(wx - winDir * 3.1, wy + 1.85, 5.4);
                _camGoalLook.set(losingWizX, ARENA_3D_CAST_Y, 0);
                camGoalFov = 46;
              } else if (rig.archetype === 'beam') {
                _camGoalPos.set(wx - winDir * 4.2, ARENA_3D_CAST_Y + 1.05, 4.4);
                _camGoalLook.set(losingWizX, ARENA_3D_CAST_Y, 0);
                camGoalFov = 49;
              } else {
                _camGoalPos.set(wx - winDir * 3.8, ARENA_3D_CAST_Y + 1.2, 4.0);
                _camGoalLook.set(wx + winDir * 3.4, ARENA_3D_CAST_Y, 0);
                camGoalFov = 49;
              }
            }
          }
        }
      } else {
        if (clashRaysIntensity > 0 || clashBeatPhase !== '') {
          clashRaysIntensity = 0;
          clashBeatPhase = '';
          clashResolveBeatsLeft = 0;
        }

        // ── 2. STANDING DEFENSIVE WALLS ──
        if (!hideChars) {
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
            renderWallAt(
              fighter.id === 0 ? wallSlot0 : wallSlot1,
              fighter.id === 0 ? wallPortal0 : wallPortal1,
              get3DWallX(fighter.id),
              fighter.activeWall.form,
              fighter.activeWall.element,
              1,
              `standing-wall-${fighter.id}-${fighter.activeWall.name}`,
              fighter.activeWall.contender?.strokes ?? fighter.activeWall.strokes,
            );
          }
        }

        // ── 3. ACTIVE SPELL ACTION (Spawning, Launching, Hover, Resume, Impact, Wave-Sustain, Stage 2) ──
        if (act && act.phase !== 'idle' && act.phase !== 'fizzle') {
          const dir = act.caster === 0 ? 1 : -1;
          const casterX = get3DWizardX(act.caster);
          const targetX = get3DWizardX(act.target);
          const casterHasWall =
            act.mode === 'PROJECTILE' && Boolean(curFighters[act.caster].activeWall);
          const fromX = get3DProjectileOriginX(act.caster, casterHasWall);
          const wallX = get3DWallX(act.caster);
          const toX = targetX - dir * 0.75;
          const stage2StartX = targetX - dir * 3.6;
          const camPlan = castCameraPlanRef.current;
          const actGlyphTex = textures.getGlyphCircleTexture(act.id, act.strokes);

          if (act.phase === 'spawning') {
            // Pre-warm Stage 1, Stage 2, Damage, and Floor-Beam rigs during summoning so launch & Stage 2 whirl never hitch!
            if (prewarmedActId !== act.id) {
              prewarmedActId = act.id;
              if (act.mode === 'PROJECTILE') {
                ensureRig(primarySlot, act.stage1Form, act.element);
                ensureDamageRig(act.stage1Form, act.element);
                if (act.stage2Form) {
                  ensureRig(secondarySlot, act.stage2Form, act.element);
                  ensureFloorBeamRig(act.element);
                }
              }
            }
            const u = Math.min(1, spawnElapsedSec / 2.1);
            if (act.mode === 'STATIONARY') {
              sideFocusX = wallX;
              renderWallAt(
                act.caster === 0 ? wallSlot0 : wallSlot1,
                act.caster === 0 ? wallPortal0 : wallPortal1,
                wallX,
                act.stage1Form,
                act.element,
                u,
                act.id,
                act.strokes,
              );
              cameraShakePower = Math.max(
                cameraShakePower,
                prefersReducedMotion ? 0.012 : 0.022 + easeOutQuad(u) * 0.068,
              );
              if (isCinema) {
                _camGoalPos.set(wallX + dir * 2.8, ARENA_3D_GROUND_Y + 1.15 + u * 0.35, 6.2);
                _camGoalLook.set(wallX - dir * 0.5, ARENA_3D_GROUND_Y + 1.35, 0);
                camGoalFov = 44;
                camDampLambda = 8.0;
              }
            } else {
              cameraShakePower = Math.max(
                cameraShakePower,
                prefersReducedMotion ? 0.016 : 0.032 + easeOutQuad(u) * 0.095,
              );
              sideFocusX = fromX + dir * 1.1;
              const rig = ensureRig(primarySlot, act.stage1Form, act.element);
              rig.group.visible = true;
              rig.group.position.set(fromX, ARENA_3D_CAST_Y, 0);

              // Elastic overshoot summon emerging forward from the directional magic circle (z = 0)!
              const overshoot = 1 + 1.75 * Math.pow(u - 1, 3) + 0.85 * Math.pow(u - 1, 2);
              const sc = Math.max(0.14, 1.04 * overshoot);
              if (rig.isWhirlBeam) {
                const muzzleTipX = fromX + dir * (0.85 + 2.15 * easeOutQuad(u));
                renderContinuousBeam(
                  rig,
                  fromX,
                  muzzleTipX,
                  dir,
                  0.42 + 0.66 * u,
                  simTimeSec,
                  (1 - u) * 0.56 + rig.preset.dissolve,
                  Math.min(1, 0.35 + u * 0.85),
                  Boolean(act.surged),
                );
              } else {
                orientHorizontalSpell(rig, dir, simTimeSec, sc, sc, Math.max(0.18, sc * (0.35 + 0.65 * u)));
                updateSpellRigUniforms(
                  rig,
                  simTimeSec,
                  (1 - u) * 0.56 + rig.preset.dissolve,
                  Math.min(1, 0.35 + u * 0.85),
                  Boolean(act.surged),
                );
              }

              // Directional 3D Magic Circle with the player's stylized drawn card glyph, positioned clear of any active wall!
              showLaunchPortal(
                mainPortal,
                fromX - dir * 0.08,
                ARENA_3D_CAST_Y,
                dir,
                0.24 + 0.98 * easeOutQuad(u),
                rig.preset.colorMid,
                rig.preset.colorCore,
                Math.min(0.95, u * 1.6),
                2.1,
                simTimeSec,
                actGlyphTex,
              );

              // Randomized 3D Summon + Initial Fire Camera Shots (zoomed-out & clear, zero OTS occlusion)
              if (isCinema) {
                const shot = applyActivationCameraAngle(
                  camPlan.activation,
                  casterX,
                  fromX,
                  fromX,
                  dir,
                  u,
                  false,
                );
                camGoalFov = shot.fov;
                camDampLambda = shot.damp;
              }

              // Converging Spell Studio summon sparks pulled into the directional portal
              if (Math.random() < 0.72) {
                _vA.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
                _vB.set(fromX, ARENA_3D_CAST_Y, 0).addScaledVector(_vA, 1.8 + Math.random() * 1.1);
                _vA.multiplyScalar(-2.9);
                spawnParticle(
                  _vB,
                  _vA,
                  Math.random() > 0.35 ? rig.preset.particleMid : rig.preset.particleCore,
                  0.46,
                );
              }
            }
          } else if (act.mode === 'STATIONARY') {
            sideFocusX = wallX;
            if (!curFighters[act.caster].activeWall) {
              renderWallAt(
                act.caster === 0 ? wallSlot0 : wallSlot1,
                act.caster === 0 ? wallPortal0 : wallPortal1,
                wallX,
                act.stage1Form,
                act.element,
                1,
                act.id,
                act.strokes,
              );
            }
            if (isCinema) {
              _camGoalPos.set(wallX + dir * 3.0, ARENA_3D_CAST_Y + 0.6, 7.2);
              _camGoalLook.set(wallX, ARENA_3D_GROUND_Y + 1.25, 0);
              camGoalFov = 44;
            }
          } else if (
            act.phase === 'launching' ||
            act.phase === 'hover' ||
            act.phase === 'resuming-impact'
          ) {
            const rig = ensureRig(primarySlot, act.stage1Form, act.element);
            if (prewarmedLaunchActId !== act.id) {
              prewarmedLaunchActId = act.id;
              if (act.stage2Form) {
                ensureRig(secondarySlot, act.stage2Form, act.element);
                ensureFloorBeamRig(act.element);
              }
            }
            // Strictly symmetric canonical corridor [-4.05 .. +4.65] / [+4.05 .. -4.65] for the
            // leading front tip so P1->P2 and P2->P1 slow-motion distance is mirror-identical even
            // if one caster has an active standing wall!
            const symmetricFromX = casterX + dir * 1.35;
            const fullRunwaySpan = Math.abs(toX - symmetricFromX);

            // Unified continuous full-runway flight progress u ∈ [0..1]:
            // 0 -> ARENA_SLOWMO_START_U fast launch, START -> END reaction-scaled slow-mo, currentU -> 1.0 full-speed impact!
            let flightU: number;
            let launchFrac = 1;
            if (act.phase === 'launching') {
              const launchElapsed = Math.max(0, launchElapsedSec * 1000);
              launchFrac = Math.min(1, launchElapsed / ARENA_LAUNCH_MS);
              flightU = evalLaunchFlightU(launchElapsed, ARENA_LAUNCH_MS);
            } else if (act.phase === 'hover') {
              let slowProgress: number;
              if (sm?.untimed) {
                slowProgress = Math.min(0.85, Math.max(0, (now - phaseStartRef.current.hover) / 18000));
              } else if (sm?.active && sm.openedAtMs !== undefined) {
                slowProgress = Math.min(
                  1,
                  Math.max(0, (now - sm.openedAtMs) / Math.max(1000, sm.totalSeconds * 1000)),
                );
              } else if (sm?.active && sm.remainingMs !== undefined && sm.syncedAtMs !== undefined) {
                const liveRem = Math.max(0, sm.remainingMs - (now - sm.syncedAtMs));
                slowProgress = Math.min(
                  1,
                  Math.max(0, 1 - liveRem / Math.max(1000, sm.totalSeconds * 1000)),
                );
              } else {
                const fallbackMs = Math.max(1000, (sm?.totalSeconds ?? 5) * 1000);
                slowProgress = Math.min(1, Math.max(0, (now - phaseStartRef.current.hover) / fallbackMs));
              }
              flightU = evalSlowMoFlightU(slowProgress);
            } else {
              flightU = evalResumeFlightU(
                resumeStartURef.current,
                Math.max(0, now - phaseStartRef.current.resume),
                ARENA_RESUME_MS,
              );
            }
            currentFlightURef.current = Math.max(0, flightU);

            const baseScale = act.surged ? 1.28 : 1.08;
            const stretchZ =
              rig.archetype === 'vortex'
                ? baseScale * (1.08 + Math.sin(simTimeSec * 10) * 0.1)
                : baseScale;
            const rigWorldLen = rig.length * stretchZ;

            // Compute mirror-exact leading front tip X across the runway (blending smoothly from
            // wall-shifted fromX during early launch so the tip hits identical world X by slow-mo entry!)
            const symTipX = symmetricFromX + (toX - symmetricFromX) * flightU;
            const launchBlend =
              act.phase === 'launching' ? easeOutQuad(Math.min(1, launchFrac / 0.72)) : 1;
            const startTipX = fromX + dir * Math.min(rigWorldLen, 1.4);
            const tipX =
              act.phase === 'launching' && casterHasWall
                ? THREE.MathUtils.lerp(startTipX, symTipX, launchBlend)
                : symTipX;

            // Place back-anchored projectile rear so its LEADING FRONT TIP sits strictly at tipX!
            let bx = tipX - dir * rigWorldLen;
            if (act.phase === 'launching' && !rig.isWhirlBeam) {
              // Emerge cleanly out of the launch portal at fromX without slipping behind it
              const emergedRear = fromX + (bx - fromX) * launchBlend;
              bx = dir > 0 ? Math.max(fromX, emergedRear) : Math.min(fromX, emergedRear);
            }
            let by = ARENA_3D_CAST_Y;

            // All Compress (orb) spells including Fireball follow a true full-runway parabolic projectile arc!
            const ORB_ARC_PEAK = 2.25;
            const useCompressArc = rig.archetype === 'orb';
            if (useCompressArc) {
              by = ARENA_3D_CAST_Y + evalCompressArcOffset(flightU, ORB_ARC_PEAK);
              sideFocusYBoost = Math.max(0, (by - ARENA_3D_CAST_Y) * 0.42);
            }

            if (rig.isWhirlBeam) {
              // TRUE BEAM ANIMATION: tail stays anchored in the blazing magic portal at fromX while the lance head stretches to tipX!
              const beamRadScale = baseScale * (act.phase === 'resuming-impact' ? 1.18 : 1.06);
              renderContinuousBeam(
                rig,
                fromX,
                tipX,
                dir,
                beamRadScale,
                simTimeSec,
                rig.preset.dissolve,
                1,
                Boolean(act.surged),
              );

              // Keep the casting magic portal blazing & spinning at fromX feeding energy into the beam!
              showLaunchPortal(
                mainPortal,
                fromX - dir * 0.08,
                ARENA_3D_CAST_Y,
                dir,
                1.26 + Math.sin(simTimeSec * 10) * 0.08,
                rig.preset.colorMid,
                rig.preset.colorCore,
                0.94,
                3.6,
                simTimeSec,
                actGlyphTex,
              );

              // Piercing energy ring flaring right around the advancing lance head!
              shockRing.visible = true;
              shockRing.position.set(tipX - dir * 0.25, ARENA_3D_CAST_Y, 0.08);
              shockRing.scale.setScalar(
                (act.surged ? 1.05 : 0.85) + Math.sin(simTimeSec * 14) * 0.1,
              );
              shockMat.color.set(rig.preset.colorCore);
              shockMat.opacity = 0.82;
            } else {
              rig.group.visible = true;
              rig.group.position.set(bx, by, 0);
              orientHorizontalSpell(rig, dir, simTimeSec, baseScale, baseScale, stretchZ);
              if (useCompressArc) {
                // Pitch orb & trailing tail along the parabolic velocity tangent
                const slope = evalCompressArcSlope(flightU, ORB_ARC_PEAK, fullRunwaySpan);
                rig.group.rotation.z = dir * Math.atan(slope) * 0.85;
              }
              const motionAmount =
                act.phase === 'hover'
                  ? 0.62
                  : act.phase === 'launching'
                    ? Math.min(1, 0.28 + launchFrac * 0.85)
                    : 1.0;
              updateSpellRigUniforms(
                rig,
                simTimeSec,
                rig.preset.dissolve,
                1,
                Boolean(act.surged),
                1.0,
                1.0,
                motionAmount,
              );

              // Fading directional magic portal remains anchored at launch origin so departure motion pops!
              if (act.phase === 'launching' && launchFrac < 0.78) {
                showLaunchPortal(
                  mainPortal,
                  fromX - dir * 0.08,
                  ARENA_3D_CAST_Y,
                  dir,
                  1.22 + launchFrac * 0.35,
                  rig.preset.colorMid,
                  rig.preset.colorCore,
                  Math.max(0, 0.88 * (1 - launchFrac / 0.78)),
                  3.2,
                  simTimeSec,
                  actGlyphTex,
                );
              }
            }

            // Track live spell leading front tip for Blur ripple origin, 3D entry ring & symmetric parry framing
            parrySpellX = tipX;
            parrySpellY = by;

            const shouldTriggerParry = !cl && act.phase === 'hover';
            if (shouldTriggerParry && parryTriggeredId !== act.id) {
              parryTriggeredId = act.id;
              parryRippleActive = true;
              parryRippleElapsed = 0;
              parryEntryPunch = 1.0;
              cameraShakePower = Math.max(cameraShakePower, prefersReducedMotion ? 0.04 : 0.16);
              hitStopFlash = Math.max(hitStopFlash, prefersReducedMotion ? 0.03 : 0.14);
              retroAudio.playTimeSlowEnter();

              // Seed suspended 3D frozen dust motes across the zoomed spell-to-defender corridor
              const dustCenterX = THREE.MathUtils.lerp(tipX, targetX, 0.42);
              seedFrozenDust(dustCenterX, THREE.MathUtils.lerp(by, ARENA_3D_CAST_Y, 0.45));

              // Emit a burst of vivid suspended elemental sparks right around the incoming spell front tip
              for (let s = 0; s < 22; s++) {
                _vA.set(
                  tipX + (Math.random() - 0.5) * 2.2,
                  by + (Math.random() - 0.5) * 1.7,
                  (Math.random() - 0.5) * 1.5,
                );
                _vB.set(
                  -dir * (0.7 + Math.random() * 1.5),
                  (Math.random() - 0.5) * 1.2,
                  (Math.random() - 0.5) * 0.9,
                );
                spawnParticle(
                  _vA,
                  _vB,
                  act.surged && s % 4 === 0
                    ? '#fde047'
                    : s % 2 === 0
                      ? rig.preset.particleCore
                      : rig.preset.particleMid,
                  1.35 + Math.random() * 0.85,
                );
              }
            }

            // Crisp 3D expanding silver entry shockwave ring erupting from the incoming spell front tip
            if (parryRippleActive && parryRippleElapsed < 0.36) {
              const ru = Math.min(1, parryRippleElapsed / 0.36);
              parryRingMesh.visible = true;
              parryRingMesh.position.set(tipX, by, 0.25);
              parryRingMesh.scale.setScalar(0.55 + easeOutExpo(ru) * 6.4);
              parryRingMat.opacity = Math.max(0, (1 - ru) * 0.88);
            }

            // Separate camera angles per phase group:
            // - Summon + Initial Fire (`spawning` + `launching`) -> Activation angle tracking initial burst
            // - Travel (`hover` + `resuming-impact`) -> Dedicated unobstructed Travel angle keeping spell centered
            const parryLookX = tipX - dir * 0.65;
            const parryLookY = THREE.MathUtils.lerp(by, ARENA_3D_CAST_Y, 0.35);
            const inParryZoom = act.phase === 'hover';
            sideFocusX =
              act.phase === 'launching'
                ? fromX + dir * 1.65
                : inParryZoom
                  ? parryLookX
                  : tipX - dir * 0.45;

            if (isCinema) {
              isOverShoulderShot = false;
              if (act.phase === 'launching') {
                const launchShot = applyActivationCameraAngle(
                  camPlan.activation,
                  casterX,
                  fromX,
                  tipX,
                  dir,
                  launchFrac,
                  true,
                );
                camGoalFov = launchShot.fov;
                camDampLambda = launchShot.damp;
              } else {
                const travelShot = applyUnifiedTravelCameraAngle(
                  camPlan.travel,
                  casterX,
                  targetX,
                  tipX,
                  by,
                  dir,
                  flightU,
                  0,
                  inParryZoom ? parryEntryPunch : 0,
                );
                camGoalFov = travelShot.fov;
                if (inParryZoom) {
                  // Slow, sweeping cinematic camera glide from launch angle into counter angle
                  const glideU = easeOutQuad(Math.min(1, hoverCamBlendSec / 1.35));
                  camDampLambda = THREE.MathUtils.lerp(1.75, 4.5, glideU);
                } else {
                  camDampLambda = 5.8;
                }
              }
            }

            if (act.surged) {
              shockRing2.visible = true;
              shockRing2.position.set(tipX - dir * 0.35, by, 0);
              shockRing2.rotation.set(0.3, dir * 0.45, simTimeSec * 7.5);
              shockRing2.scale.setScalar(1.32 + Math.sin(simTimeSec * 14) * 0.16);
              shockMat2.color.set('#fde047');
              shockMat2.opacity = 0.88;
            }

            // Trailing 3D particles (spawn rate scales with timeScale so bullet-time trails drift cleanly without clumping!)
            const particleChance = 0.82 * Math.max(0.24, timeScale);
            if (Math.random() < particleChance) {
              if (rig.isWhirlBeam) {
                // Emit sparks both from the piercing lance tip AND streaming along the active beam shaft
                const along = Math.random() < 0.55 ? 1.0 : Math.random();
                const px = fromX + (tipX - fromX) * along;
                _vA.set(
                  px,
                  ARENA_3D_CAST_Y + (Math.random() - 0.5) * 0.65,
                  (Math.random() - 0.5) * 0.45,
                );
                _vB.set(
                  -dir * (2.0 + Math.random() * 2.6),
                  (Math.random() - 0.5) * 1.4,
                  (Math.random() - 0.5) * 0.7,
                );
              } else {
                _vA.set(
                  bx - dir * (0.1 + Math.random() * 0.35),
                  by + (Math.random() - 0.5) * 0.55,
                  (Math.random() - 0.5) * 0.45,
                );
                _vB.set(
                  -dir * (1.8 + Math.random() * 2.4),
                  (Math.random() - 0.5) * 1.1,
                  (Math.random() - 0.5) * 0.65,
                );
              }
              spawnParticle(
                _vA,
                _vB,
                act.surged && Math.random() < 0.28
                  ? '#fde047'
                  : Math.random() > 0.4
                    ? rig.preset.particleMid
                    : rig.preset.particleCore,
                0.42,
              );
            }
          } else if (act.phase === 'impact') {
            // DEDICATED CUSTOMIZED 3D DAMAGE MODEL & EFFECT (unique to act.stage1Form + act.element — NO duplicate projectile replay!)
            const impElapsed = Math.max(0, now - phaseStartRef.current.impact);
            const u = Math.min(1, impElapsed / 740);
            const dmgRig = ensureDamageRig(act.stage1Form, act.element);
            sideFocusX = targetX * 0.76;

            if (u < 0.99) {
              const dmgY = ARENA_3D_CAST_Y + (act.element === 'LIGHTNING' ? 0.56 : 0);
              dmgRig.group.visible = true;
              dmgRig.group.position.set(targetX, dmgY, 0.08);
              dmgRig.update(u, simTimeSec, dir, Boolean(act.surged), false);

              // Expanding crisp elemental shockwave ring right around the struck wizard
              const ringU = Math.min(1, impElapsed / 480);
              if (ringU < 0.96) {
                shockRing.visible = true;
                shockRing.position.set(targetX, dmgY, 0.28);
                shockRing.scale.setScalar(0.55 + easeOutExpo(ringU) * (act.surged ? 4.3 : 3.35));
                shockMat.color.set(dmgRig.preset.colorCore);
                shockMat.opacity = Math.max(0, (1 - ringU) * 0.94);
              }

              // Sustained impact sparks during the first 60% of the custom damage model
              if (u < 0.6 && Math.random() < 0.72) {
                _vA.set(
                  targetX + (Math.random() - 0.5) * 1.1,
                  ARENA_3D_CAST_Y + (Math.random() - 0.45) * 1.2,
                  (Math.random() - 0.5) * 0.9,
                );
                _vB.set(
                  dir * (1.2 + Math.random() * 2.8) + (Math.random() - 0.5) * 2.2,
                  0.8 + Math.random() * 2.8,
                  (Math.random() - 0.5) * 2.2,
                );
                spawnParticle(
                  _vA,
                  _vB,
                  act.surged && Math.random() < 0.28
                    ? '#fde047'
                    : Math.random() > 0.45
                      ? dmgRig.preset.particleCore
                      : dmgRig.preset.particleMid,
                  0.38 + Math.random() * 0.25,
                );
              }
            }

            if (act.stage1Form === 'whirl' && u < 0.85) {
              // Keep the Whirl beam visibly blasting straight into the target as impact hands off to wave-sustain
              const beamRig = ensureRig(primarySlot, 'whirl', act.element);
              const pulse = 1.08 + Math.sin(simTimeSec * 16) * 0.12;
              renderContinuousBeam(
                beamRig,
                fromX,
                targetX,
                dir,
                (act.surged ? 1.32 : 1.12) * pulse,
                simTimeSec,
                beamRig.preset.dissolve,
                1,
                Boolean(act.surged),
              );
              showLaunchPortal(
                mainPortal,
                fromX - dir * 0.08,
                ARENA_3D_CAST_Y,
                dir,
                1.3 + Math.sin(simTimeSec * 12) * 0.08,
                beamRig.preset.colorMid,
                beamRig.preset.colorCore,
                0.95,
                4.2,
                simTimeSec,
                actGlyphTex,
              );
            }

            if (isCinema) {
              // Dedicated Hit camera angle separate from Travel!
              isOverShoulderShot = false;
              const shot = applyImpactCameraAngle(
                camPlan.impact,
                targetX,
                dir,
                u,
                false,
              );
              camGoalFov = shot.fov;
              camDampLambda = shot.damp;
            }
          } else if (act.phase === 'wave-sustain') {
            // Whirl's continuous spiraling Vortex Beam stays locked from caster portal straight into the target wizard,
            // pulsing intensely on every wave tick while the horizontal vortex torrent engulfs the target!
            const beamRig = ensureRig(primarySlot, 'whirl', act.element);
            const beamPulse = 1.0 + Math.sin(simTimeSec * 15.0) * 0.14;
            renderContinuousBeam(
              beamRig,
              fromX,
              targetX,
              dir,
              (act.surged ? 1.34 : 1.16) * beamPulse,
              simTimeSec,
              beamRig.preset.dissolve,
              1,
              Boolean(act.surged),
            );
            showLaunchPortal(
              mainPortal,
              fromX - dir * 0.08,
              ARENA_3D_CAST_Y,
              dir,
              1.32 + Math.sin(simTimeSec * 12) * 0.1,
              beamRig.preset.colorMid,
              beamRig.preset.colorCore,
              0.96,
              4.6,
              simTimeSec,
              actGlyphTex,
            );

            const dmgRig = ensureDamageRig('whirl', act.element);
            dmgRig.group.visible = true;
            dmgRig.group.position.set(targetX, ARENA_3D_CAST_Y, 0.08);
            dmgRig.update(0.5, simTimeSec, dir, Boolean(act.surged), true);
            sideFocusX = THREE.MathUtils.lerp(fromX, targetX, 0.72);

            if (Math.random() < 0.78) {
              const along = Math.random() < 0.5 ? 1.0 : Math.random();
              const px = fromX + (targetX - fromX) * along;
              const ang = Math.random() * Math.PI * 2;
              _vA.set(px, ARENA_3D_CAST_Y + Math.cos(ang) * 0.75, Math.sin(ang) * 0.75);
              _vB.set(dir * (2.2 + Math.random() * 2.8), Math.sin(ang) * 2.2, -Math.cos(ang) * 2.2);
              spawnParticle(
                _vA,
                _vB,
                Math.random() > 0.4 ? dmgRig.preset.particleMid : dmgRig.preset.particleCore,
                0.44,
              );
            }

            if (isCinema) {
              const sustainU = 0.5 + Math.sin(simTimeSec * 1.4) * 0.28;
              const shot = applyImpactCameraAngle(camPlan.sustain, targetX, dir, sustainU, false);
              camGoalFov = shot.fov;
              camDampLambda = 7.8;
              isOverShoulderShot = false;
            }
          } else if (act.phase === 'stage2-approach' && act.stage2Form) {
            // DOUBLE FORM FLOOR-BEAM ERUPTION:
            // After Stage 1 hits & finishes its damage, a blazing arcane floor portal cracks open right
            // under the target wizard and Stage 2 BEAMS STRAIGHT UP OUT OF THE FLOOR through them!
            const elapsed = Math.max(0, stage2ElapsedSec * 1000);
            const isWhirlS2 = act.stage2Form === 'whirl';
            const CHARGE_MS = 220;
            const ERUPT_MS = isWhirlS2 ? 880 : 540;
            const rig = ensureRig(secondarySlot, act.stage2Form, act.element);
            const fbRig = ensureFloorBeamRig(act.element);
            sideFocusX = targetX * 0.76;

            const chargeU = Math.min(1, elapsed / CHARGE_MS);
            const eruptU = elapsed > CHARGE_MS ? Math.min(1, (elapsed - CHARGE_MS) / ERUPT_MS) : 0;

            // Blazing flat floor magic circle right beneath the target wizard's feet!
            showGroundPortal(
              mainPortal,
              targetX,
              0.38 + easeOutQuad(chargeU) * 1.18 + eruptU * (isWhirlS2 ? 0.52 : 0.25),
              rig.preset.colorMid,
              rig.preset.colorCore,
              Math.min(0.96, 0.35 + chargeU * 0.72),
              elapsedSec,
              actGlyphTex,
            );

            // Vertical Floor Beam Pillar erupting straight UP from ARENA_3D_GROUND_Y!
            fbRig.group.visible = true;
            fbRig.group.position.set(targetX, ARENA_3D_GROUND_Y, 0);
            fbRig.update(chargeU, eruptU, 0, simTimeSec, Boolean(act.surged));

            if (eruptU > 0.01) {
              // Stage 2's actual 3D form shoots STRAIGHT UP out of the floor portal through the target wizard!
              rig.group.visible = true;
              const whirlPulse = isWhirlS2 ? 1 + Math.sin(simTimeSec * 16) * 0.14 : 1;
              const riseOffset = easeOutQuad(eruptU) * (isWhirlS2 ? 1.85 : 1.55);
              rig.group.position.set(
                targetX,
                ARENA_3D_GROUND_Y + 0.08 + riseOffset * (isWhirlS2 ? 0.55 : 0.42),
                0.06,
              );
              // Local +Z points straight UP (+Y) when rotated -PI/2 around X
              rig.group.rotation.order = 'XYZ';
              rig.group.rotation.set(-Math.PI / 2, 0, 0);
              const scR =
                (act.surged ? 1.24 : 1.08) *
                (isWhirlS2 ? 1.22 : 1.0) *
                whirlPulse *
                (0.65 + easeOutExpo(Math.min(1, eruptU * 1.35)) * 0.45);
              const scH =
                (rig.archetype === 'beam' || isWhirlS2 ? 1.52 : 1.25) *
                (0.35 + easeOutExpo(Math.min(1, eruptU * 1.25)) * 1.08);
              rig.group.scale.set(scR, scR, scH);
              rig.bodyPivot.rotation.set(0, 0, simTimeSec * (isWhirlS2 ? 14.5 : 8.5) * dir);
              rig.accentRing.rotation.set(0, 0, -simTimeSec * (isWhirlS2 ? 9.5 : 5.2));
              updateSpellRigUniforms(
                rig,
                simTimeSec,
                (1 - Math.min(1, eruptU * 1.5)) * 0.34 + rig.preset.dissolve,
                Math.min(1, 0.58 + eruptU * 0.52),
                Boolean(act.surged),
                rig.archetype === 'beam' || isWhirlS2 ? 1.72 : 1.0,
                1.0,
                eruptU > 0.06 ? 0.9 : 0,
              );

              // Expanding vertical floor-breach shockwave ring right at feet level
              shockRing.visible = true;
              shockRing.position.set(targetX, ARENA_3D_GROUND_Y + 0.14, 0.15);
              shockRing.scale.setScalar(0.55 + easeOutExpo(eruptU) * 3.1);
              shockMat.color.set(rig.preset.colorCore);
              shockMat.opacity = Math.max(0, (1 - eruptU * 0.75) * 0.92);

              // Rising vertical elemental sparks rocketing up out of the floor!
              if (Math.random() < 0.9) {
                const ang = Math.random() * Math.PI * 2;
                const rad = 0.25 + Math.random() * 0.95;
                _vA.set(targetX + Math.cos(ang) * rad, ARENA_3D_GROUND_Y + 0.12, Math.sin(ang) * rad);
                _vB.set(Math.cos(ang) * 0.9, 5.2 + Math.random() * 4.5, Math.sin(ang) * 0.9);
                spawnParticle(
                  _vA,
                  _vB,
                  act.surged && Math.random() < 0.28
                    ? '#fde047'
                    : Math.random() > 0.45
                      ? rig.preset.particleCore
                      : rig.preset.particleMid,
                  0.42 + Math.random() * 0.22,
                );
              }
            } else if (Math.random() < 0.75) {
              // Ground-charge sparks converging inward toward the floor glyph before eruption
              const ang = Math.random() * Math.PI * 2;
              const rad = 1.6 + Math.random() * 0.8;
              _vA.set(targetX + Math.cos(ang) * rad, ARENA_3D_GROUND_Y + 0.15, Math.sin(ang) * rad);
              _vB.set(-Math.cos(ang) * 3.2, 0.55, -Math.sin(ang) * 3.2);
              spawnParticle(_vA, _vB, rig.preset.particleMid, 0.3);
            }

            if (isCinema) {
              const shot = applyImpactCameraAngle(
                camPlan.stage2Approach,
                targetX,
                dir,
                eruptU * 0.72,
                true,
              );
              camGoalFov = shot.fov;
              camDampLambda = 9.5;
              isOverShoulderShot = false;
            }
          } else if (act.phase === 'stage2' && act.stage2Form) {
            // Stage 2's dedicated customized 3D damage model detonates around the target while the floor beam fades!
            const impElapsed = Math.max(0, now - phaseStartRef.current.impact);
            const u = Math.min(1, impElapsed / 740);
            const dmgRig = ensureDamageRig(act.stage2Form, act.element);
            const fbRig = ensureFloorBeamRig(act.element);
            sideFocusX = targetX * 0.76;

            const beamFade = Math.min(1, impElapsed / (act.stage2Form === 'whirl' ? 680 : 460));
            if (beamFade < 0.98) {
              fbRig.group.visible = true;
              fbRig.group.position.set(targetX, ARENA_3D_GROUND_Y, 0);
              fbRig.update(1, 1, beamFade, simTimeSec, Boolean(act.surged));
              showGroundPortal(
                mainPortal,
                targetX,
                1.55 * (1 - beamFade * 0.3),
                dmgRig.preset.colorMid,
                dmgRig.preset.colorCore,
                Math.max(0, (1 - beamFade) * 0.9),
                elapsedSec,
                actGlyphTex,
              );
              // Keep Stage 2's spinning vertical form (especially whirl!) roaring & fading out smoothly during early impact
              if (act.stage2Form === 'whirl' && beamFade < 0.92) {
                const s2Rig = ensureRig(secondarySlot, act.stage2Form, act.element);
                s2Rig.group.visible = true;
                s2Rig.group.position.set(targetX, ARENA_3D_GROUND_Y + 1.05, 0.06);
                s2Rig.group.rotation.order = 'XYZ';
                s2Rig.group.rotation.set(-Math.PI / 2, 0, 0);
                const fadeSc = (act.surged ? 1.48 : 1.32) * (1 - beamFade * 0.25);
                s2Rig.group.scale.set(fadeSc, fadeSc, 1.65 * (1 - beamFade * 0.18));
                s2Rig.bodyPivot.rotation.set(0, 0, simTimeSec * 14.5 * dir);
                s2Rig.accentRing.rotation.set(0, 0, -simTimeSec * 9.5);
                updateSpellRigUniforms(
                  s2Rig,
                  simTimeSec,
                  beamFade * 0.72 + s2Rig.preset.dissolve,
                  Math.max(0, 1 - beamFade),
                  Boolean(act.surged),
                  1.72,
                  1.0,
                  Math.max(0, 0.85 * (1 - beamFade)),
                );
              }
            }

            if (u < 0.99) {
              const dmgY = ARENA_3D_CAST_Y + (act.element === 'LIGHTNING' ? 0.56 : 0);
              dmgRig.group.visible = true;
              dmgRig.group.position.set(targetX, dmgY, 0.08);
              dmgRig.update(u, simTimeSec, dir, Boolean(act.surged), false);

              const ringU = Math.min(1, impElapsed / 500);
              if (ringU < 0.96) {
                shockRing.visible = true;
                shockRing.position.set(targetX, dmgY, 0.28);
                shockRing.scale.setScalar(0.65 + easeOutExpo(ringU) * (act.surged ? 4.5 : 3.6));
                shockMat.color.set(dmgRig.preset.colorCore);
                shockMat.opacity = Math.max(0, (1 - ringU) * 0.96);
              }
            }

            if (isCinema) {
              const shot = applyImpactCameraAngle(camPlan.stage2Impact, targetX, dir, u, true);
              camGoalFov = shot.fov + 1.5;
              camDampLambda = shot.damp;
              isOverShoulderShot = false;
            }
          }
        }
      }

      // Override to crisp tracking Side View when cameraMode === 'side' (with Parry Zoom-In during slow-motion!)
      if (!isCinema) {
        const clampedSideX = Math.max(-6.8, Math.min(6.8, sideFocusX));
        const parryZoomPullZ = slowMoBlend * 2.8 + parryEntryPunch * 0.55;
        _camGoalPos.set(
          clampedSideX,
          SIDE_CAMERA_Y + sideFocusYBoost - slowMoBlend * 0.22,
          SIDE_CAMERA_Z + sideFocusYBoost * 0.85 - parryZoomPullZ,
        );
        _camGoalLook.set(clampedSideX, SIDE_LOOK_Y + sideFocusYBoost * 0.72, 0);
        camGoalFov = SIDE_CAMERA_FOV - slowMoBlend * 6.5 - parryEntryPunch * 1.2;
        if (act?.phase === 'hover') {
          const glideU = easeOutQuad(Math.min(1, hoverCamBlendSec / 1.35));
          camDampLambda = THREE.MathUtils.lerp(1.85, 4.6, glideU);
        } else {
          camDampLambda = 7.5;
        }
      }

      // Responsive Mobile Zoom-Out (Portrait & Landscape + short-height viewports):
      // Preserves exact 3D camera angles while pulling back & widening FOV so wizards,
      // walls, magic circles, and spells always fit comfortably without cropping.
      const aspect = viewW / Math.max(1, viewH);
      const isWideBothDrawShot =
        (isBothDrawFocus && !act && !cl) ||
        cl?.phase === 'resolve-standoff' ||
        cl?.phase === 'resolve-nullify';
      let zoomOutMult = 1.0;
      if (aspect < 1.05 && isWideBothDrawShot) {
        // Mobile portrait Draw / Nullify / Standoff shot: fit full lengthened runway, both wizards (±8.0),
        // staves, and enlarged casting magic circles while staying strictly inside the South Citadel wall.
        const clampedAspect = Math.max(0.38, aspect);
        const targetHalfWorldW = 10.6 + (clampedAspect - 0.38) * 1.1;
        const maxDrawZ = 22.8;
        const basePortraitFov = THREE.MathUtils.clamp(
          56 + (1.05 - clampedAspect) * 40,
          56,
          82,
        );
        const baseHalfVertTan = Math.tan(THREE.MathUtils.degToRad(basePortraitFov * 0.5));
        const baseHorizHalfTan = Math.max(0.24, baseHalfVertTan * clampedAspect);
        const rawDrawZ = targetHalfWorldW / baseHorizHalfTan;
        const drawZ = THREE.MathUtils.clamp(rawDrawZ, 16.5, maxDrawZ);
        // When clamped at the south wall on narrow phones, widen vertical FOV slightly (capped cleanly)
        // and lift Y modestly so both duelists stay fully visible without backing into the wall.
        const requiredHorizHalfTan = targetHalfWorldW / drawZ;
        const requiredVertFov = THREE.MathUtils.radToDeg(
          2 * Math.atan(requiredHorizHalfTan / clampedAspect),
        );
        const narrowLift = THREE.MathUtils.clamp((0.62 - clampedAspect) / 0.24, 0, 1);
        camGoalFov = THREE.MathUtils.clamp(
          Math.max(basePortraitFov, requiredVertFov),
          56,
          86,
        );
        _camGoalPos.set(0, 2.65 + narrowLift * 1.0, drawZ);
        _camGoalLook.set(0, 0.35, 0);
        zoomOutMult = 1.0;
      } else if (aspect < 1.05) {
        // Mobile portrait (e.g. 9:20 fullscreen, 9:16, 3:4) — preserves generous horizontal framing
        const clampedAspect = Math.max(0.38, aspect);
        const baseFovRad = THREE.MathUtils.degToRad(camGoalFov);
        const targetHorizFovRad = 2 * Math.atan(Math.tan(baseFovRad * 0.5) * 1.38);
        const portraitVertFov = THREE.MathUtils.radToDeg(
          2 * Math.atan(Math.tan(targetHorizFovRad * 0.5) / clampedAspect),
        );
        const shortPortraitBoost = viewH < 680 ? ((680 - Math.max(360, viewH)) / 320) * 0.30 : 0;
        camGoalFov = THREE.MathUtils.clamp(
          portraitVertFov + shortPortraitBoost * 16,
          camGoalFov + 10,
          79,
        );
        zoomOutMult = 1.34 + (1.05 - clampedAspect) * 0.68 + shortPortraitBoost;
      } else if (viewH <= 540) {
        // Mobile landscape phones — extra zoom-out & wider framing so UI + duelists have breathing room
        const shortH = (540 - Math.max(260, viewH)) / 280;
        zoomOutMult = 1.42 + shortH * 0.46;
        camGoalFov = Math.min(72, camGoalFov + 6 + shortH * 9);
      } else if (viewH < 600 || viewW < 960) {
        // Compact landscape tablets & small desktop windows
        const shortH = viewH < 600 ? (600 - Math.max(260, viewH)) / 340 : 0;
        const narrowW = viewW < 960 ? (960 - Math.max(480, viewW)) / 480 : 0;
        zoomOutMult = 1.24 + Math.max(shortH * 0.48, narrowW * 0.34);
        camGoalFov = Math.min(68, camGoalFov + 3 + shortH * 9);
      }

      if (zoomOutMult > 1.001 && !isOverShoulderShot) {
        _camOffset.subVectors(_camGoalPos, _camGoalLook).multiplyScalar(zoomOutMult);
        _camGoalPos.copy(_camGoalLook).add(_camOffset);
      } else if (isOverShoulderShot && aspect < 1.05) {
        // Keep OTS anchored tight behind the wizard's shoulder on narrow portrait screens; widen FOV moderately
        camGoalFov = Math.min(72, camGoalFov + 10);
      }

      // Always keep the camera safely above the stone floor and strictly inside the enclosed courtyard walls
      // (including angled south side walls, south gate portcullis/lanterns at z=25.94, and flank towers).
      _camGoalPos.x = THREE.MathUtils.clamp(_camGoalPos.x, -15.8, 15.8);
      const cornerPullIn = Math.max(0, Math.abs(_camGoalPos.x) - 8.5) * 0.25;
      const maxSafeZ = 22.8 - cornerPullIn;
      _camGoalPos.z = THREE.MathUtils.clamp(_camGoalPos.z, -16.8, maxSafeZ);
      if (_camGoalPos.y < ARENA_3D_GROUND_Y + 0.55) {
        _camGoalPos.y = ARENA_3D_GROUND_Y + 0.55;
      }

      // Snap cleanly on first entry into Arena so there is no jump from stale camera coords
      if (!wasActive) {
        _camCurrentPos.copy(_camGoalPos);
        _camCurrentLook.copy(_camGoalLook);
        camCurrentFov = camGoalFov;
        wasActive = true;
      } else {
        _camCurrentPos.x = THREE.MathUtils.damp(_camCurrentPos.x, _camGoalPos.x, camDampLambda, dt);
        _camCurrentPos.y = THREE.MathUtils.damp(_camCurrentPos.y, _camGoalPos.y, camDampLambda, dt);
        _camCurrentPos.z = THREE.MathUtils.damp(_camCurrentPos.z, _camGoalPos.z, camDampLambda, dt);
        _camCurrentLook.x = THREE.MathUtils.damp(_camCurrentLook.x, _camGoalLook.x, camDampLambda, dt);
        _camCurrentLook.y = THREE.MathUtils.damp(_camCurrentLook.y, _camGoalLook.y, camDampLambda, dt);
        _camCurrentLook.z = THREE.MathUtils.damp(_camCurrentLook.z, _camGoalLook.z, camDampLambda, dt);
        camCurrentFov = THREE.MathUtils.damp(camCurrentFov, camGoalFov, camDampLambda, dt);

        // Lock exactly onto target once settled to prevent sub-pixel asymptotic creep on still cameras
        if (_camCurrentPos.distanceToSquared(_camGoalPos) < 0.000025) {
          _camCurrentPos.copy(_camGoalPos);
        }
        if (_camCurrentLook.distanceToSquared(_camGoalLook) < 0.000025) {
          _camCurrentLook.copy(_camGoalLook);
        }
        if (Math.abs(camCurrentFov - camGoalFov) < 0.01) {
          camCurrentFov = camGoalFov;
        }
      }

      if (Math.abs(camera.fov - camCurrentFov) > 0.02) {
        camera.fov = camCurrentFov;
        camera.updateProjectionMatrix();
      }

      const shakeX = cameraShakePower > 0.004 ? (Math.random() - 0.5) * cameraShakePower : 0;
      const shakeY = cameraShakePower > 0.004 ? (Math.random() - 0.5) * cameraShakePower : 0;
      camera.position.set(_camCurrentPos.x + shakeX, _camCurrentPos.y + shakeY, _camCurrentPos.z);
      camera.lookAt(_camCurrentLook);
      camera.updateMatrixWorld();

      if (shockRing.visible) {
        shockRing.lookAt(camera.position);
      }
      if (parryRingMesh.visible) {
        parryRingMesh.lookAt(camera.position);
      }

      // Suspended 3D frozen dust motes fade in smoothly during time-freeze slow-motion
      if (slowMoBlend > 0.02) {
        frozenDustPoints.visible = true;
        frozenDustMat.uniforms.uTime.value = elapsedSec;
        frozenDustMat.uniforms.uOpacity.value = Math.min(0.92, slowMoBlend * 0.95);
      } else {
        frozenDustPoints.visible = false;
        frozenDustMat.uniforms.uOpacity.value = 0;
      }

      // Project incoming spell head into 2D screen UVs for Blur shockwave ripple center & radial focus pull
      if (slowMoBlend > 0.01 || parryRippleActive) {
        _parryProj.set(parrySpellX, parrySpellY, 0).project(camera);
        const sUvX = THREE.MathUtils.clamp(_parryProj.x * 0.5 + 0.5, 0.08, 0.92);
        const sUvY = THREE.MathUtils.clamp(_parryProj.y * 0.5 + 0.5, 0.12, 0.88);
        (blitMat.uniforms.uSpellScreenUv.value as THREE.Vector2).set(sUvX, sUvY);
      }

      // Position & update full-scene Clash Light Rays radiating directly from the projected 3D clash center
      if (clashRaysIntensity > 0.01) {
        clashRaysMesh.visible = true;
        _clashRayProj.set(clashRaysTargetX, ARENA_3D_CAST_Y, 0).project(camera);
        const uvX = Math.max(0.08, Math.min(0.92, _clashRayProj.x * 0.5 + 0.5));
        const uvY = Math.max(0.12, Math.min(0.88, _clashRayProj.y * 0.5 + 0.5));
        clashRaysMat.uniforms.uTime.value = elapsedSec;
        clashRaysMat.uniforms.uIntensity.value = clashRaysIntensity;
        clashRaysMat.uniforms.uAspect.value = aspect;
        (clashRaysMat.uniforms.uCenter.value as THREE.Vector2).set(uvX, uvY);
      } else {
        clashRaysMesh.visible = false;
        clashRaysMat.uniforms.uIntensity.value = 0;
      }

      updateParticles(simDt);

      // Project 3D wizard positions to DOM HUD anchors (nameplates, opponent HP/guard bars, floating combat damage)
      syncWizardHudAnchor(p0HudRef.current, wiz0.root.position.x, !hideChars);
      syncWizardHudAnchor(p1HudRef.current, wiz1.root.position.x, !hideChars);

      // Pass 1A: Render full 3D pixel-art arena + wizards + frozen dust + opaque spells & VFX
      renderer.setRenderTarget(renderTarget);
      renderer.setClearColor('#f5f7fa', 1);
      renderer.clear(true, true, true);
      camera.layers.set(0);
      renderer.render(scene, camera);

      // Pass 1B: Selective-Color Vivid Mask (runs ONLY while slow-mo parry freeze is active!)
      // Writes world/wizard depth first so occlusion stays exact, then writes alpha for the vivid incoming spell & sparks.
      const useVividMask = slowMoBlend > 0.01 && clashRaysIntensity < 0.05;
      if (useVividMask) {
        const savedBg = scene.background;
        const pRigVis = primarySlot.rig ? primarySlot.rig.group.visible : false;
        const mPortalVis = mainPortal.group.visible;
        const sRingVis = shockRing.visible;
        const sRing2Vis = shockRing2.visible;
        const pPtsVis = pPoints.visible;
        const dustVis = frozenDustPoints.visible;
        const parryRingVis = parryRingMesh.visible;

        scene.background = null;
        renderer.setRenderTarget(vividMaskTarget);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, true, true);

        // Depth-only pass for world/wizards/walls so anything in front of the spell properly occludes the vivid mask
        if (primarySlot.rig) primarySlot.rig.group.visible = false;
        mainPortal.group.visible = false;
        shockRing.visible = false;
        shockRing2.visible = false;
        pPoints.visible = false;
        frozenDustPoints.visible = false;
        parryRingMesh.visible = false;
        scene.overrideMaterial = depthOnlyMat;
        camera.layers.set(0);
        renderer.render(scene, camera);

        // Vivid-only color/alpha pass on VIVID_LAYER (incoming spell, casting portal, shock rings & elemental sparks)
        scene.overrideMaterial = null;
        if (primarySlot.rig) primarySlot.rig.group.visible = pRigVis;
        mainPortal.group.visible = mPortalVis;
        shockRing.visible = sRingVis;
        shockRing2.visible = sRing2Vis;
        pPoints.visible = pPtsVis;
        camera.layers.set(VIVID_LAYER);
        renderer.render(scene, camera);

        // Restore full scene state cleanly
        camera.layers.set(0);
        frozenDustPoints.visible = dustVis;
        parryRingMesh.visible = parryRingVis;
        scene.background = savedBg;
        renderer.setClearColor('#f5f7fa', 1);
      }

      // Compute Blur-style shockwave ripple progress & decay envelope
      const rippleNorm = parryRippleActive ? Math.min(1, parryRippleElapsed / 0.42) : 0;
      const rippleProgress = parryRippleActive ? 0.04 + easeOutQuad(rippleNorm) * 1.48 : 0;
      const rippleStrength = parryRippleActive
        ? (prefersReducedMotion ? 0.42 : 1.0) * Math.pow(1 - rippleNorm, 0.72)
        : 0;

      // Pass 2: Palette quantization + 1-texel depth outlines + Blur shockwave ripple + selective monochrome world grade
      blitMat.uniforms.uFlash.value = hitStopFlash;
      blitMat.uniforms.uSlowMo.value = slowMoBlend;
      blitMat.uniforms.uUseVividMask.value = useVividMask ? 1.0 : 0.0;
      blitMat.uniforms.uAspect.value = aspect;
      blitMat.uniforms.uRippleProgress.value = rippleProgress;
      blitMat.uniforms.uRippleStrength.value = rippleStrength;
      blitMat.uniforms.uOutlineStrength.value = Math.max(0.45, 1 - clashRaysIntensity * 0.48);
      renderer.setRenderTarget(null);
      renderer.clear(true, true, true);
      renderer.render(blitScene, blitCam);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    const wakeLoop = () => {
      if (disposed || loopRunning || !activeRef.current) return;
      loopRunning = true;
      lastTime = performance.now();
      if (isSoftwareGl) {
        rafId = window.setTimeout(tick, 16);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    wakeRenderLoopRef.current = wakeLoop;
    if (activeRef.current) {
      wakeLoop();
    }

    return () => {
      disposed = true;
      loopRunning = false;
      wakeRenderLoopRef.current = null;
      cancelAnimationFrame(rafId);
      window.clearTimeout(rafId);
      window.clearTimeout(fsSyncTimer);
      resizeObserver.disconnect();
      window.removeEventListener('resize', syncSize);
      window.visualViewport?.removeEventListener('resize', syncSize);
      document.removeEventListener('fullscreenchange', handleFullscreenSync);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenSync);
      for (const s of allSlots) {
        if (s.rig) {
          scene.remove(s.rig.group);
          s.rig.dispose();
          s.rig = null;
        }
      }
      if (damageSlot.rig) {
        scene.remove(damageSlot.rig.group);
        damageSlot.rig.dispose();
        damageSlot.rig = null;
      }
      if (floorBeamSlot.rig) {
        scene.remove(floorBeamSlot.rig.group);
        floorBeamSlot.rig.dispose();
        floorBeamSlot.rig = null;
      }
      scene.remove(clashRaysMesh);
      clashRaysGeo.dispose();
      clashRaysMat.dispose();
      mainPortal.dispose();
      secondaryPortal.dispose();
      floorPortal.dispose();
      wallPortal0.dispose();
      wallPortal1.dispose();
      shockGeo.dispose();
      shockMat.dispose();
      shockGeo2.dispose();
      shockMat2.dispose();
      scene.remove(parryRingMesh);
      parryRingGeo.dispose();
      parryRingMat.dispose();
      scene.remove(frozenDustPoints);
      frozenDustGeo.dispose();
      frozenDustMat.dispose();
      pGeo.dispose();
      pMat.dispose();
      blitGeo.dispose();
      blitMat.dispose();
      depthOnlyMat.dispose();
      renderTarget.dispose();
      renderDepthTex?.dispose();
      vividMaskTarget.dispose();
      scene.remove(wiz0.root, wiz1.root);
      wiz0.dispose();
      wiz1.dispose();
      stage.dispose();
      textures.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, [p0HudRef, p1HudRef]);

  useEffect(() => {
    if (active) {
      wakeRenderLoopRef.current?.();
    }
  }, [active]);

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 w-full h-full"
    />
  );
};
