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
} from '../engine/arena3dWorld';
import {
  ARENA_LAUNCH_MS,
  ARENA_RESUME_MS,
  easeOutQuad,
  evalLaunchSurgeU,
} from '../engine/arenaRunway';
import { retroAudio } from '../engine/audio';
import {
  BLIT_FRAGMENT_SHADER,
  BLIT_VERTEX_SHADER,
  DEFAULT_SPELL_VFX_SETTINGS,
  SPELL_ELEMENT_PRESETS,
  SpellStudioTextureCache,
  createClashRaysMaterial,
  createDualShellSpellRig,
  detectSoftwareWebGL,
  getSpellElementPaletteHexes,
  pickRandomCastCameraPlan,
  updateSpellRigUniforms,
  type CastCameraPlan,
  type DualShellSpellRig,
} from '../engine/spellStudioVfx';
import type { ElementId, FormKey, WizardReactionState } from '../engine/types';
import type {
  ArenaActionVisual,
  ArenaClashVisual,
  ArenaFighterState,
} from './ArenaScene';

export type ArenaCameraMode = 'cinema' | 'side';

interface SpellStudioArenaLayerProps {
  active: boolean;
  fighters: [ArenaFighterState, ArenaFighterState];
  activePlayer: 0 | 1;
  castingPlayer: 0 | 1 | null;
  hitPlayer: 0 | 1 | null;
  wizardReactions: [WizardReactionState, WizardReactionState];
  actionVisual: ArenaActionVisual | null;
  clashVisual: ArenaClashVisual | null;
  hideCharacters: boolean;
  cameraMode: ArenaCameraMode;
  p0HudRef: React.RefObject<HTMLDivElement | null>;
  p1HudRef: React.RefObject<HTMLDivElement | null>;
  onReadyChange?: (ready: boolean) => void;
}

const MAX_PARTICLES = 320;
const PIXEL_HEIGHT = DEFAULT_SPELL_VFX_SETTINGS.pixelHeight;
const PALETTE_STEPS = DEFAULT_SPELL_VFX_SETTINGS.paletteSteps;
const CAMERA_FOV = 42;
const SIDE_CAMERA_FOV = 40;
const SIDE_CAMERA_Z = 11.4;
const SIDE_CAMERA_Y = 0.72;
const SIDE_LOOK_Y = -0.18;

const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

// Reusable scratch math objects outside the render loop (zero GC churn)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _camOffset = new THREE.Vector3();
const _camGoalPos = new THREE.Vector3(-4.5, 1.55, 10.6);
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
  return get3DWizardX(ownerId) + towardCenter * 2.35;
}

function get3DProjectileOriginX(casterId: 0 | 1, hasActiveWall = false): number {
  const dir = casterId === 0 ? 1 : -1;
  if (hasActiveWall) {
    // Spawn cleanly ahead of the caster's own Stationary Wall with clear breathing room
    return get3DWallX(casterId) + dir * 2.25;
  }
  return get3DWizardX(casterId) + dir * 1.55;
}

export const SpellStudioArenaLayer: React.FC<SpellStudioArenaLayerProps> = ({
  active,
  fighters,
  activePlayer,
  castingPlayer,
  hitPlayer,
  wizardReactions,
  actionVisual,
  clashVisual,
  hideCharacters,
  cameraMode,
  p0HudRef,
  p1HudRef,
  onReadyChange,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const activeRef = useRef(active);
  activeRef.current = active;
  const fightersRef = useRef(fighters);
  fightersRef.current = fighters;
  const activePlayerRef = useRef(activePlayer);
  activePlayerRef.current = activePlayer;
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
  const hideCharsRef = useRef(hideCharacters);
  hideCharsRef.current = hideCharacters;
  const cameraModeRef = useRef<ArenaCameraMode>(cameraMode);
  cameraModeRef.current = cameraMode;
  const onReadyChangeRef = useRef(onReadyChange);
  onReadyChangeRef.current = onReadyChange;

  const lastFocusedSideRef = useRef<0 | 1>(activePlayer);
  const lastActionKeyRef = useRef('');
  const lastActionIdRef = useRef('');
  const lastClashKeyRef = useRef('');
  const castCameraPlanRef = useRef<CastCameraPlan>(pickRandomCastCameraPlan());
  const phaseStartRef = useRef({
    spawn: performance.now(),
    launch: performance.now(),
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
    }

    const now = performance.now();
    if (actionVisual.phase === 'spawning') {
      phaseStartRef.current.spawn = now;
      lastFocusedSideRef.current = actionVisual.caster;
    } else if (actionVisual.phase === 'launching') {
      phaseStartRef.current.launch = now;
      pendingEventRef.current.push({
        type: 'hitstop',
        element: actionVisual.element,
        count: 0,
        flash: 0.42,
      });
    } else if (actionVisual.phase === 'resuming-impact') {
      phaseStartRef.current.resume = now;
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

  useEffect(() => {
    const key = clashVisual ? `${clashVisual.id}-${clashVisual.phase}` : '';
    if (key === lastClashKeyRef.current) return;
    lastClashKeyRef.current = key;
    if (!clashVisual) return;

    phaseStartRef.current.clash = performance.now();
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
        count: clashVisual.phase === 'resolve-surge' ? 72 : 54,
        surge: clashVisual.phase === 'resolve-surge',
        flash: clashVisual.phase === 'clash-lock' ? 0.84 : 0.62,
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
    renderer.setClearColor('#f5f7fa', 1);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.imageRendering = 'pixelated';
    host.replaceChildren(renderer.domElement);
    onReadyChangeRef.current?.(true);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 16 / 9, 0.25, 110);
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
        uTexelSize: { value: new THREE.Vector2(1 / rtWidth, 1 / rtHeight) },
        uPaletteSteps: { value: PALETTE_STEPS },
        uFlash: { value: 0 },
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
    scene.add(shockRing2);

    // 3D Pixel Particle Pool (Points — renders cleanly ABOVE spells, shockwaves & clash rays)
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

    const ensureRig = (
      slot: CachedRigSlot,
      form: FormKey | 'base',
      element: ElementId,
    ): DualShellSpellRig => {
      const nextKey = `${form}:${element}`;
      if (slot.key === nextKey && slot.rig) {
        return slot.rig;
      }
      if (slot.rig) {
        scene.remove(slot.rig.group);
        slot.rig.dispose();
      }
      const rig = createDualShellSpellRig(form, element, textures);
      scene.add(rig.group);
      slot.key = nextKey;
      slot.rig = rig;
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
      const next = createOffscreenTarget(rtWidth, rtHeight);
      renderTarget = next.rt;
      renderDepthTex = next.depthTex;
      blitMat.uniforms.tDiffuse.value = renderTarget.texture;
      blitMat.uniforms.tDepth.value = renderDepthTex;
      blitMat.uniforms.uTexelSize.value.set(1 / rtWidth, 1 / rtHeight);
    };

    syncSize();
    const resizeObserver = new ResizeObserver(syncSize);
    resizeObserver.observe(host);
    window.addEventListener('resize', syncSize);
    window.visualViewport?.addEventListener('resize', syncSize);

    // Orient back-anchored DualShellSpellRig horizontally along dir (+1 = +X, -1 = -X)
    const orientHorizontalSpell = (
      rig: DualShellSpellRig,
      dir: number,
      elapsedSec: number,
      scaleX: number,
      scaleY: number,
      scaleZ: number,
    ) => {
      rig.group.rotation.set(0, dir > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
      rig.group.scale.set(scaleX, scaleY, scaleZ);

      if (rig.archetype === 'vortex') {
        rig.bodyPivot.rotation.set(0, 0, elapsedSec * 9.5 * dir);
        rig.accentRing.rotation.set(0, 0, -elapsedSec * 5.0);
      } else if (rig.archetype === 'beam') {
        rig.bodyPivot.rotation.set(0, 0, elapsedSec * 4.2 * dir);
        rig.accentRing.rotation.set(0, 0, elapsedSec * 6.0);
      } else if (rig.archetype === 'orb') {
        // bodyPivot sits at z = recipe.radius, so orb spins around its own center while rear stays at z = 0!
        rig.bodyPivot.rotation.set(elapsedSec * 1.4, elapsedSec * 2.8 * dir, elapsedSec * 1.1);
        rig.accentRing.rotation.set(Math.PI * 0.35 + elapsedSec * 3.2, elapsedSec * 4.5, 0);
      } else {
        // Crescent slash: gentle dynamic banking wave
        rig.bodyPivot.rotation.set(Math.sin(elapsedSec * 6.5) * 0.14, 0, 0);
        rig.accentRing.rotation.set(elapsedSec * 3.5, Math.PI / 2, 0);
      }
    };

    // Orient back-anchored DualShellSpellRig vertically upward out of the ground circle as a Stationary Wall
    const orientVerticalWall = (
      rig: DualShellSpellRig,
      wallX: number,
      elapsedSec: number,
      grow: number,
    ) => {
      const easedGrow = easeOutQuad(Math.max(0.14, Math.min(1, grow)));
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
      portal.group.visible = opacity > 0.02;
      portal.group.position.set(x, y, 0);
      // Plane faces +Z in local space; rotateY(±PI/2) faces it straight along the launch vector!
      portal.group.rotation.set(0, dir > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
      portal.group.scale.setScalar(scale);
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
      portal.group.scale.setScalar(scale);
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
    let hitStopFlash = 0;
    let cameraShakePower = 0;
    let camCurrentFov = CAMERA_FOV;
    let wasActive = false;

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
            rafId = window.setTimeout(poll, 6);
          } else {
            if (sync) gl.deleteSync(sync);
            rafId = window.setTimeout(cb, 70);
          }
        };
        rafId = window.setTimeout(poll, 6);
      } else {
        rafId = window.setTimeout(cb, 70);
      }
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      if (!activeRef.current) {
        wasActive = false;
        if (isSoftwareGl) rafId = window.setTimeout(tick, 140);
        else rafId = requestAnimationFrame(tick);
        return;
      }

      elapsedSec += dt;
      hitStopFlash = Math.max(0, hitStopFlash - dt * 5.2);
      cameraShakePower = Math.max(0, cameraShakePower - dt * 2.8);

      // Gentle cloud drift across the 3D sky
      stage.clouds.position.x = Math.sin(elapsedSec * 0.055) * 2.6;

      // Hide all dynamic spell meshes first, then reveal active entities
      for (const s of allSlots) {
        if (s.rig) s.rig.group.visible = false;
      }
      mainPortal.group.visible = false;
      wallPortal0.group.visible = false;
      wallPortal1.group.visible = false;
      shockRing.visible = false;
      shockRing2.visible = false;

      const act = actionRef.current;
      const cl = clashRef.current;
      const curFighters = fightersRef.current;
      const curReactions = reactionsRef.current;
      const hideChars = hideCharsRef.current;
      const isCinema = cameraModeRef.current === 'cinema';

      // Update 3D Wizard models & combat animations
      wiz0.root.visible = !hideChars;
      wiz1.root.visible = !hideChars;
      if (!hideChars) {
        const recoil0 =
          act && act.caster === 0 ? act.recoilOffset * 0.045 : 0;
        const recoil1 =
          act && act.caster === 1 ? act.recoilOffset * 0.045 : 0;
        updateWizard3DAnimation(wiz0, elapsedSec, {
          isCasting: castingPlayerRef.current === 0 || (act?.caster === 0 && act.phase === 'spawning'),
          isHit: hitPlayerRef.current === 0,
          reaction: curReactions[0],
          statuses: curFighters[0].statuses,
          pendingStunSec: curFighters[0].pendingStunSec,
          recoilWorldX: recoil0,
        });
        updateWizard3DAnimation(wiz1, elapsedSec, {
          isCasting: castingPlayerRef.current === 1 || (act?.caster === 1 && act.phase === 'spawning'),
          isHit: hitPlayerRef.current === 1,
          reaction: curReactions[1],
          statuses: curFighters[1].statuses,
          pendingStunSec: curFighters[1].pendingStunSec,
          recoilWorldX: recoil1,
        });
      }

      // Compute default idle focus side & camera goal
      const focusSide: 0 | 1 =
        hitPlayerRef.current !== null
          ? hitPlayerRef.current
          : castingPlayerRef.current !== null
            ? castingPlayerRef.current
            : activePlayerRef.current;
      const focusX = get3DWizardX(focusSide);
      let sideFocusX = focusX * 0.68;

      if (isCinema) {
        _camGoalPos.set(focusX * 0.74, 1.55, 10.6);
        _camGoalLook.set(focusX * 0.56, 0.05, 0);
      } else {
        _camGoalPos.set(sideFocusX, SIDE_CAMERA_Y, SIDE_CAMERA_Z);
        _camGoalLook.set(sideFocusX, SIDE_LOOK_Y, 0);
      }
      let camGoalFov = isCinema ? CAMERA_FOV : SIDE_CAMERA_FOV;
      let camDampLambda = 6.5;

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
          const clashX = incIsWall
            ? get3DWallX(cl.incoming.casterId)
            : ctrIsWall
              ? get3DWallX(cl.counter.casterId)
              : 0;
          _vA.set(clashX, ARENA_3D_CAST_Y, 0.2);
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
        const rig = ensureRig(slot, form, element);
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

      // ── 1. CLASH CINEMA (3D Dual-Spell Clash with both 3D Wizards visible!) ──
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
        const clashX = incIsWall
          ? incWallX + incDir * 0.4
          : ctrIsWall
            ? ctrWallX + ctrDir * 0.4
            : 0;
        sideFocusX = clashX;

        // Erratic full-scene Clash Light Rays built exclusively from all colors of both clashing spells!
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
            clashResolveBeatsLeft = prefersReducedMotion ? 2 : 4;
            clashBeatNextAt = now;
          } else if (phase === 'incoming-approach') {
            clashBeatNextAt = now + 140;
          } else {
            clashBeatNextAt = Infinity;
            clashRaysIntensity = 0;
          }
        }

        if (phase === 'incoming-approach') {
          if (now >= clashBeatNextAt) {
            shuffleClashRayColors(incoming.element, counter.element, false);
            clashRaysIntensity = prefersReducedMotion ? 0.42 : 0.64;
            retroAudio.playClashBeat(false);
            clashBeatNextAt =
              now + (prefersReducedMotion ? 360 : 140 + Math.random() * 185);
          } else {
            clashRaysIntensity = Math.max(0.28, clashRaysIntensity - dt * 1.1);
          }
        } else if (phase === 'clash-lock') {
          if (now >= clashBeatNextAt) {
            shuffleClashRayColors(incoming.element, counter.element, false);
            clashRaysIntensity = prefersReducedMotion ? 0.72 : 0.96;
            retroAudio.playClashBeat(true);
            cameraShakePower = Math.max(cameraShakePower, prefersReducedMotion ? 0.06 : 0.24);
            hitStopFlash = Math.max(hitStopFlash, prefersReducedMotion ? 0.04 : 0.16);

            // Emit crisp clash sparks right on each erratic beat hit
            const beatPreset =
              Math.random() > 0.5
                ? SPELL_ELEMENT_PRESETS[incoming.element]
                : SPELL_ELEMENT_PRESETS[counter.element];
            for (let b = 0; b < 10; b++) {
              _vA.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
              _vB.set(clashX, ARENA_3D_CAST_Y, 0);
              _vA.multiplyScalar(3.2 + Math.random() * 5.2);
              spawnParticle(
                _vB,
                _vA,
                b % 2 === 0 ? beatPreset.particleCore : beatPreset.particleMid,
                0.34 + Math.random() * 0.25,
              );
            }

            // Erratic irregular beat rhythm: occasional frantic double-tap or heavy hold
            const isDoubleTap = Math.random() < 0.36;
            const intervalMs = prefersReducedMotion
              ? 420
              : isDoubleTap
                ? 65 + Math.random() * 45
                : 105 + Math.random() * 125;
            clashBeatNextAt = now + intervalMs;
          } else {
            // Keep full-scene light rays blazing strongly between beats
            clashRaysIntensity = Math.max(
              prefersReducedMotion ? 0.62 : 0.86,
              clashRaysIntensity - dt * 0.6,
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
            clashRaysIntensity = prefersReducedMotion ? 0.68 : 0.94;
            retroAudio.playClashBeat(true);
            cameraShakePower = Math.max(cameraShakePower, prefersReducedMotion ? 0.05 : 0.2);
            clashBeatNextAt = now + (prefersReducedMotion ? 320 : 80 + Math.random() * 75);
          } else if (clashResolveBeatsLeft === 0) {
            // Fade the full-scene light rays smoothly out as the winning spell flies off
            clashRaysIntensity = Math.max(0, clashRaysIntensity - dt * 2.1);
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

        if (phase === 'counter-manifest') {
          const u = Math.min(1, elapsed / 650);
          sideFocusX = ctrIsWall ? ctrWallX : ctrStartX;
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
          } else {
            const rig = ensureRig(secondarySlot, counter.stage1Form, counter.element);
            rig.group.visible = true;
            rig.group.position.set(ctrStartX, ARENA_3D_CAST_Y, 0);
            const sc = 0.45 + easeOutQuad(u) * 0.65;
            orientHorizontalSpell(rig, ctrDir, elapsedSec, sc, sc, sc);
            updateSpellRigUniforms(rig, elapsedSec, (1 - u) * 0.5 + rig.preset.dissolve, 1, false);
            const ctrGlyphTex = textures.getGlyphCircleTexture(`${cl.id}-ctr`, counter.strokes);
            showLaunchPortal(
              mainPortal,
              ctrStartX - ctrDir * 0.08,
              ARENA_3D_CAST_Y,
              ctrDir,
              0.38 + u * 0.88,
              rig.preset.colorMid,
              rig.preset.colorCore,
              Math.min(0.95, u * 1.5),
              2.6,
              elapsedSec,
              ctrGlyphTex,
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
          }
          if (isCinema) {
            const ctrWizX = get3DWizardX(counter.casterId);
            _camGoalPos.set(ctrWizX - ctrDir * 2.8, ARENA_3D_CAST_Y + 1.45, 3.6);
            _camGoalLook.set(ctrStartX + ctrDir * 3.4, ARENA_3D_CAST_Y, 0);
            camGoalFov = 48;
            camDampLambda = 9.0;
          }
        } else if (phase === 'incoming-approach') {
          const u = easeOutQuad(Math.min(1, elapsed / 700));
          if (ctrIsWall) {
            renderWallAt(wallSlot1, wallPortal1, ctrWallX, counter.stage1Form, counter.element, 1);
          } else {
            const rig = ensureRig(secondarySlot, counter.stage1Form, counter.element);
            rig.group.visible = true;
            const endBackX = clashX - ctrDir * Math.min(2.4, rig.length * 0.85);
            const cx = ctrStartX + (endBackX - ctrStartX) * u;
            rig.group.position.set(cx, ARENA_3D_CAST_Y, 0);
            orientHorizontalSpell(rig, ctrDir, elapsedSec, 1.05, 1.05, 1.05);
            updateSpellRigUniforms(rig, elapsedSec, rig.preset.dissolve, 1, false);
          }
          if (incIsWall) {
            renderWallAt(wallSlot0, wallPortal0, incWallX, incoming.stage1Form, incoming.element, 1);
          } else {
            const rig = ensureRig(primarySlot, incoming.stage1Form, incoming.element);
            rig.group.visible = true;
            const endBackX = clashX - incDir * Math.min(2.4, rig.length * 0.85);
            const ix = incStartX + (endBackX - incStartX) * u;
            rig.group.position.set(ix, ARENA_3D_CAST_Y, 0);
            orientHorizontalSpell(rig, incDir, elapsedSec, 1.05, 1.05, 1.05);
            updateSpellRigUniforms(rig, elapsedSec, rig.preset.dissolve, 1, false);
          }
          if (isCinema) {
            _camGoalPos.set(clashX, 1.85, 11.4);
            _camGoalLook.set(clashX, ARENA_3D_CAST_Y, 0);
            camGoalFov = 46;
            camDampLambda = 8.0;
          }
        } else if (phase === 'clash-lock') {
          const jitter = Math.sin(elapsedSec * 52) * 0.16;
          const push =
            resolution.winnerSide === 'incoming'
              ? incDir * Math.min(0.65, (elapsed / 1100) * 0.65)
              : resolution.winnerSide === 'counter'
                ? ctrDir * Math.min(0.65, (elapsed / 1100) * 0.65)
                : 0;

          if (ctrIsWall) {
            renderWallAt(wallSlot1, wallPortal1, ctrWallX + jitter * 0.5, counter.stage1Form, counter.element, 1);
          } else {
            const rig = ensureRig(secondarySlot, counter.stage1Form, counter.element);
            rig.group.visible = true;
            const tipOffset = Math.min(2.5, rig.length * 0.9);
            rig.group.position.set(clashX - ctrDir * tipOffset + jitter + push, ARENA_3D_CAST_Y, 0);
            orientHorizontalSpell(rig, ctrDir, elapsedSec, 1.12, 1.12, 1.12);
            updateSpellRigUniforms(rig, elapsedSec, rig.preset.dissolve, 1, false);
          }

          if (incIsWall) {
            renderWallAt(wallSlot0, wallPortal0, incWallX - jitter * 0.5, incoming.stage1Form, incoming.element, 1);
          } else {
            const rig = ensureRig(primarySlot, incoming.stage1Form, incoming.element);
            rig.group.visible = true;
            const tipOffset = Math.min(2.5, rig.length * 0.9);
            rig.group.position.set(clashX - incDir * tipOffset - jitter + push, ARENA_3D_CAST_Y, 0);
            orientHorizontalSpell(rig, incDir, elapsedSec, 1.12, 1.12, 1.12);
            updateSpellRigUniforms(rig, elapsedSec, rig.preset.dissolve, 1, false);
          }

          // Pulsing twin 3D Clash Shockwave Rings right where spell tips collide
          const cyc = (elapsed % 440) / 440;
          shockRing.visible = true;
          shockRing.position.set(clashX + push, ARENA_3D_CAST_Y, 0.2);
          shockRing.scale.setScalar(0.8 + easeOutExpo(cyc) * 2.8);
          shockMat.color.set(resolution.elementInteraction.tintColor);
          shockMat.opacity = Math.max(0.18, (1 - cyc) * 0.95);

          shockRing2.visible = true;
          shockRing2.position.set(clashX + push, ARENA_3D_CAST_Y, 0.2);
          shockRing2.rotation.set(0.55, 0.55, -elapsedSec * 7.2);
          shockRing2.scale.setScalar(0.55 + easeOutExpo((cyc + 0.5) % 1) * 2.2);
          shockMat2.color.set('#ffffff');
          shockMat2.opacity = 0.88;

          if (isCinema) {
            // Dynamic orbiting push-in around the clash explosion
            const orbit = Math.sin(elapsedSec * 1.9) * 2.2;
            _camGoalPos.set(clashX + push + orbit, ARENA_3D_CAST_Y + 0.85, 6.4);
            _camGoalLook.set(clashX + push, ARENA_3D_CAST_Y, 0);
            camGoalFov = 46;
            camDampLambda = 9.0;
          }
        } else if (phase === 'resolve-nullify') {
          if (
            (resolution.outcome === 'COUNTER_WALL_NULLIFY' ||
              resolution.outcome === 'DUAL_WALL_OVERLOAD') &&
            resolution.survivingCounterWallHp > 0
          ) {
            renderWallAt(wallSlot1, wallPortal1, ctrWallX, counter.stage1Form, counter.element, 1);
          } else if (
            (resolution.outcome === 'INCOMING_WALL_NULLIFY' ||
              resolution.outcome === 'DUAL_WALL_OVERLOAD') &&
            resolution.survivingIncomingWallHp > 0
          ) {
            renderWallAt(wallSlot0, wallPortal0, incWallX, incoming.stage1Form, incoming.element, 1);
          } else {
            const u = Math.min(1, elapsed / 750);
            shockRing.visible = u < 0.95;
            shockRing.position.set(clashX, ARENA_3D_CAST_Y, 0.25);
            shockRing.scale.setScalar(0.9 + easeOutExpo(u) * 3.8);
            shockMat.color.set('#ffffff');
            shockMat.opacity = Math.max(0, (1 - u) * 0.94);
          }
          if (isCinema) {
            _camGoalPos.set(clashX, 1.35, 9.2);
            _camGoalLook.set(clashX, ARENA_3D_CAST_Y, 0);
            camGoalFov = 44;
            camDampLambda = 7.5;
          }
        } else if (phase === 'resolve-standoff') {
          if (resolution.survivingIncomingWallHp > 0) {
            renderWallAt(wallSlot0, wallPortal0, incWallX, incoming.stage1Form, incoming.element, 1);
          }
          if (resolution.survivingCounterWallHp > 0) {
            renderWallAt(wallSlot1, wallPortal1, ctrWallX, counter.stage1Form, counter.element, 1);
          }
          if (isCinema) {
            _camGoalPos.set(0, 2.1, 13.4);
            _camGoalLook.set(0, 0, 0);
            camGoalFov = 44;
          }
        } else if (phase === 'resolve-breach' || phase === 'resolve-surge') {
          const isIncomingWinner = resolution.winnerSide === 'incoming';
          const win = isIncomingWinner ? incoming : counter;
          const winDir = isIncomingWinner ? incDir : ctrDir;
          const targetX = get3DWizardX(winDir > 0 ? 1 : 0) - winDir * 0.8;
          const u = easeOutQuad(Math.min(1, elapsed / 800));
          const wx = clashX + (targetX - clashX) * u;
          const isSurge = phase === 'resolve-surge';
          sideFocusX = wx;

          const rig = ensureRig(primarySlot, win.stage1Form, win.element);
          rig.group.visible = true;
          rig.group.position.set(wx, ARENA_3D_CAST_Y, 0);
          const sc = isSurge ? 1.38 : 1.15;
          orientHorizontalSpell(rig, winDir, elapsedSec, sc, sc, sc);
          updateSpellRigUniforms(rig, elapsedSec, rig.preset.dissolve, 1, isSurge);

          if (isSurge) {
            shockRing2.visible = true;
            shockRing2.position.set(wx + winDir * rig.length * 0.45, ARENA_3D_CAST_Y, 0);
            shockRing2.rotation.set(0.25, winDir * 0.4, elapsedSec * 8);
            shockRing2.scale.setScalar(1.35 + Math.sin(elapsedSec * 16) * 0.18);
            shockMat2.color.set('#fde047');
            shockMat2.opacity = 0.9;
          }

          if (isCinema) {
            _camGoalPos.set(wx - winDir * 4.0, ARENA_3D_CAST_Y + 1.25, 4.0);
            _camGoalLook.set(wx + winDir * 3.8, ARENA_3D_CAST_Y, 0);
            camGoalFov = 50;
            camDampLambda = 10.0;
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
          const hoverX = dir > 0 ? 0.9 : -0.9;
          const toX = targetX - dir * 0.75;
          const stage2StartX = targetX - dir * 4.6;
          const camPlan = castCameraPlanRef.current;
          const actGlyphTex = textures.getGlyphCircleTexture(act.id, act.strokes);

          if (act.phase === 'spawning') {
            const u = Math.min(1, (now - phaseStartRef.current.spawn) / 1400);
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
              if (isCinema) {
                _camGoalPos.set(wallX + dir * 2.8, ARENA_3D_GROUND_Y + 1.15 + u * 0.35, 6.2);
                _camGoalLook.set(wallX - dir * 0.5, ARENA_3D_GROUND_Y + 1.35, 0);
                camGoalFov = 44;
                camDampLambda = 8.0;
              }
            } else {
              sideFocusX = fromX + dir * 1.1;
              const rig = ensureRig(primarySlot, act.stage1Form, act.element);
              rig.group.visible = true;
              rig.group.position.set(fromX, ARENA_3D_CAST_Y, 0);

              // Elastic overshoot summon emerging forward from the directional magic circle (z = 0)!
              const overshoot = 1 + 1.75 * Math.pow(u - 1, 3) + 0.85 * Math.pow(u - 1, 2);
              const sc = Math.max(0.14, 1.04 * overshoot);
              if (rig.archetype === 'beam') {
                orientHorizontalSpell(rig, dir, elapsedSec, 0.4 + 0.65 * u, 0.4 + 0.65 * u, 0.18 + 0.92 * u);
              } else {
                orientHorizontalSpell(rig, dir, elapsedSec, sc, sc, Math.max(0.18, sc * (0.35 + 0.65 * u)));
              }
              updateSpellRigUniforms(
                rig,
                elapsedSec,
                (1 - u) * 0.56 + rig.preset.dissolve,
                Math.min(1, 0.35 + u * 0.85),
                Boolean(act.surged),
              );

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
                elapsedSec,
                actGlyphTex,
              );

              // Randomized 3D Activation Camera Shots (Over-the-Shoulder, Low Hero, Tight Arc)
              if (isCinema) {
                camDampLambda = 8.5;
                if (camPlan.activation === 'over-shoulder') {
                  _camGoalPos.set(
                    casterX - dir * (3.0 + u * 0.25),
                    ARENA_3D_CAST_Y + 1.42 - u * 0.14,
                    2.45,
                  );
                  _camGoalLook.set(fromX + dir * 4.8, ARENA_3D_CAST_Y - 0.05, 0);
                  camGoalFov = 50 - u * 3;
                } else if (camPlan.activation === 'low-hero') {
                  _camGoalPos.set(
                    fromX + dir * (2.65 - u * 0.3),
                    ARENA_3D_GROUND_Y + 0.88 + u * 0.22,
                    4.8,
                  );
                  _camGoalLook.set(casterX + dir * 1.15, ARENA_3D_CAST_Y + 0.16, 0);
                  camGoalFov = 45 - u * 2;
                } else {
                  const arcAngle = (u - 0.5) * 0.72;
                  _camGoalPos.set(
                    fromX + Math.sin(arcAngle) * 3.8,
                    ARENA_3D_CAST_Y + 0.95,
                    Math.cos(arcAngle) * 5.2 + 1.1,
                  );
                  _camGoalLook.set(fromX + dir * 0.55, ARENA_3D_CAST_Y, 0);
                  camGoalFov = 44;
                }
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
            rig.group.visible = true;

            let bx: number;
            let by = ARENA_3D_CAST_Y;
            let flightU = 1;
            if (act.phase === 'resuming-impact') {
              flightU = Math.min(1, (now - phaseStartRef.current.resume) / ARENA_RESUME_MS);
              const easeU = flightU * flightU;
              bx = hoverX + (toX - hoverX) * easeU;
            } else {
              const launchElapsed = Math.max(0, now - phaseStartRef.current.launch);
              flightU =
                act.phase === 'hover'
                  ? 1
                  : Math.min(1, launchElapsed / ARENA_LAUNCH_MS);
              const surgeU =
                act.phase === 'hover'
                  ? 1
                  : evalLaunchSurgeU(launchElapsed, ARENA_LAUNCH_MS);
              bx = fromX + (hoverX - fromX) * surgeU;
              if (rig.archetype === 'orb' && act.phase === 'launching') {
                by += Math.sin(Math.max(0, flightU) * Math.PI) * 0.85;
              }
              if (act.phase === 'hover') {
                by += Math.sin(elapsedSec * 5.2) * 0.14;
              }
            }

            rig.group.position.set(bx, by, 0);
            const baseScale = act.surged ? 1.28 : 1.08;
            const stretchZ =
              rig.archetype === 'beam'
                ? baseScale * (act.phase === 'resuming-impact' ? 1.5 : 1.25)
                : rig.archetype === 'vortex'
                  ? baseScale * (1.08 + Math.sin(elapsedSec * 10) * 0.1)
                  : baseScale;
            orientHorizontalSpell(rig, dir, elapsedSec, baseScale, baseScale, stretchZ);
            updateSpellRigUniforms(rig, elapsedSec, rig.preset.dissolve, 1, Boolean(act.surged));

            sideFocusX = bx + dir * 1.1;

            // Fading directional magic portal remains anchored at launch origin so departure motion pops!
            if (act.phase === 'launching' && flightU < 0.78) {
              showLaunchPortal(
                mainPortal,
                fromX - dir * 0.08,
                ARENA_3D_CAST_Y,
                dir,
                1.22 + flightU * 0.35,
                rig.preset.colorMid,
                rig.preset.colorCore,
                Math.max(0, 0.88 * (1 - flightU / 0.78)),
                3.2,
                elapsedSec,
                actGlyphTex,
              );
            }

            // Randomized 3D Camera Shots for Initial Launch / Hover / Final Impact Approach
            if (isCinema) {
              if (act.phase === 'launching') {
                camDampLambda = 8.5;
                if (camPlan.launch === 'side-view') {
                  _camGoalPos.set(bx + dir * 1.2, by + 0.65, 10.2);
                  _camGoalLook.set(bx + dir * 1.0, by - 0.08, 0);
                  camGoalFov = 42;
                } else if (camPlan.launch === 'low-side-sweep') {
                  _camGoalPos.set(bx + dir * 1.8, ARENA_3D_GROUND_Y + 0.75, 6.6);
                  _camGoalLook.set(bx + dir * 0.8, by + 0.18, 0);
                  camGoalFov = 48;
                } else {
                  // chase-follow behind the back-anchored spell flying downrange!
                  _camGoalPos.set(bx - dir * 3.8, by + 1.15, 2.75);
                  _camGoalLook.set(bx + dir * 5.0, by - 0.05, 0);
                  camGoalFov = 52;
                }
              } else if (act.phase === 'hover') {
                _camGoalPos.set(hoverX + dir * 1.2, 1.85, 11.4);
                _camGoalLook.set(hoverX + dir * 1.6, 0.0, 0);
                camGoalFov = 43;
                camDampLambda = 6.5;
              } else if (act.phase === 'resuming-impact') {
                camDampLambda = 11.0;
                if (camPlan.impact === 'target-front') {
                  _camGoalPos.set(targetX + dir * 3.1, ARENA_3D_CAST_Y + 1.22, 2.65);
                  _camGoalLook.set(bx + dir * 0.9, by, 0);
                  camGoalFov = 50;
                } else if (camPlan.impact === 'impact-close') {
                  _camGoalPos.set(targetX - dir * 2.4, ARENA_3D_CAST_Y + 0.82, 5.4);
                  _camGoalLook.set(targetX, ARENA_3D_CAST_Y, 0);
                  camGoalFov = 45;
                } else {
                  _camGoalPos.set(targetX - dir * 3.2, ARENA_3D_CAST_Y + 3.4, 6.2);
                  _camGoalLook.set(targetX, ARENA_3D_GROUND_Y + 1.15, 0);
                  camGoalFov = 44;
                }
              }
            }

            if (act.surged) {
              shockRing2.visible = true;
              shockRing2.position.set(bx + dir * rig.length * 0.45, by, 0);
              shockRing2.rotation.set(0.3, dir * 0.45, elapsedSec * 7.5);
              shockRing2.scale.setScalar(1.32 + Math.sin(elapsedSec * 14) * 0.16);
              shockMat2.color.set('#fde047');
              shockMat2.opacity = 0.88;
            }

            // Trailing 3D particles streaming from the back tail (z = 0)
            if (Math.random() < 0.82) {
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
              spawnParticle(
                _vA,
                _vB,
                act.surged
                  ? '#fde047'
                  : Math.random() > 0.4
                    ? rig.preset.particleMid
                    : rig.preset.particleCore,
                0.38,
              );
            }
          } else if (act.phase === 'impact') {
            const impElapsed = Math.max(0, now - phaseStartRef.current.impact);
            const u = Math.min(1, impElapsed / 420);
            const rig = ensureRig(primarySlot, act.stage1Form, act.element);
            sideFocusX = targetX * 0.62;
            if (u < 0.96) {
              rig.group.visible = true;
              rig.group.position.set(toX, ARENA_3D_CAST_Y, 0);
              const burstScale = (act.surged ? 1.35 : 1.1) + u * 1.45;
              orientHorizontalSpell(rig, dir, elapsedSec, burstScale, burstScale, burstScale);
              updateSpellRigUniforms(
                rig,
                elapsedSec,
                rig.preset.dissolve + u * 0.92,
                Math.max(0, 1 - u * 0.9),
                Boolean(act.surged),
              );

              shockRing.visible = true;
              shockRing.position.set(targetX, ARENA_3D_CAST_Y, 0.25);
              shockRing.scale.setScalar(0.6 + easeOutExpo(u) * (act.surged ? 4.4 : 3.4));
              shockMat.color.set(act.surged ? '#fde047' : rig.preset.colorCore);
              shockMat.opacity = Math.max(0, (1 - u) * 0.95);
            }

            if (isCinema) {
              camDampLambda = 10.0;
              if (camPlan.impact === 'target-front') {
                _camGoalPos.set(targetX + dir * (3.2 + u * 0.45), ARENA_3D_CAST_Y + 1.25, 2.75 + u * 0.4);
                _camGoalLook.set(targetX - dir * 0.5, ARENA_3D_CAST_Y, 0);
                camGoalFov = 50 + (1 - u) * 5;
              } else if (camPlan.impact === 'impact-close') {
                _camGoalPos.set(targetX - dir * 2.3, ARENA_3D_CAST_Y + 0.85, 5.2 + u * 0.45);
                _camGoalLook.set(targetX, ARENA_3D_CAST_Y, 0);
                camGoalFov = 45 + (1 - u) * 4;
              } else {
                _camGoalPos.set(targetX - dir * 3.2, ARENA_3D_CAST_Y + 3.45, 6.2 + u * 0.4);
                _camGoalLook.set(targetX, ARENA_3D_GROUND_Y + 1.15, 0);
                camGoalFov = 44 + (1 - u) * 3;
              }
            }
          } else if (act.phase === 'wave-sustain') {
            const rig = ensureRig(primarySlot, 'whirl', act.element);
            rig.group.visible = true;
            const sweepX = toX - dir * 1.0 + Math.sin(elapsedSec * 9.0) * 0.45;
            rig.group.position.set(sweepX, ARENA_3D_CAST_Y, 0);
            orientHorizontalSpell(rig, dir, elapsedSec, 1.22, 1.22, 1.18);
            updateSpellRigUniforms(rig, elapsedSec, rig.preset.dissolve, 0.95, Boolean(act.surged));
            sideFocusX = targetX * 0.62;

            if (isCinema) {
              camDampLambda = 7.5;
              _camGoalPos.set(targetX - dir * 2.8, ARENA_3D_CAST_Y + 1.1, 6.0);
              _camGoalLook.set(targetX, ARENA_3D_CAST_Y, 0);
              camGoalFov = 45;
            }
          } else if (act.phase === 'stage2-approach' && act.stage2Form) {
            const elapsed = Math.max(0, now - phaseStartRef.current.stage2);
            const FORM_MS = 220;
            const FLY_MS = 320;
            const rig = ensureRig(secondarySlot, act.stage2Form, act.element);
            rig.group.visible = true;

            if (elapsed < FORM_MS) {
              const uForm = Math.min(1, elapsed / FORM_MS);
              const coilX = stage2StartX - dir * Math.sin(uForm * Math.PI) * 0.35;
              rig.group.position.set(coilX, ARENA_3D_CAST_Y, 0);
              const sc = (0.38 + uForm * 0.78) * (act.surged ? 1.18 : 1.05);
              orientHorizontalSpell(rig, dir, elapsedSec, sc, sc, sc);
              updateSpellRigUniforms(
                rig,
                elapsedSec,
                (1 - uForm) * 0.52 + rig.preset.dissolve,
                Math.min(1, 0.4 + uForm * 0.7),
                Boolean(act.surged),
              );
              showLaunchPortal(
                mainPortal,
                stage2StartX - dir * 0.08,
                ARENA_3D_CAST_Y,
                dir,
                0.32 + uForm * 0.86,
                rig.preset.colorMid,
                rig.preset.colorCore,
                Math.min(0.95, uForm * 1.65),
                3.2,
                elapsedSec,
                actGlyphTex,
              );
              sideFocusX = stage2StartX;
            } else {
              const uFly = Math.min(1, (elapsed - FORM_MS) / FLY_MS);
              const easeU = uFly * uFly;
              const bx = stage2StartX + (toX - stage2StartX) * easeU;
              rig.group.position.set(bx, ARENA_3D_CAST_Y, 0);
              const sc = act.surged ? 1.26 : 1.12;
              const stretchZ = rig.archetype === 'beam' ? sc * 1.45 : sc;
              orientHorizontalSpell(rig, dir, elapsedSec, sc, sc, stretchZ);
              updateSpellRigUniforms(rig, elapsedSec, rig.preset.dissolve, 1, Boolean(act.surged));
              sideFocusX = bx;

              if (uFly < 0.65) {
                showLaunchPortal(
                  mainPortal,
                  stage2StartX - dir * 0.08,
                  ARENA_3D_CAST_Y,
                  dir,
                  1.18 + uFly * 0.25,
                  rig.preset.colorMid,
                  rig.preset.colorCore,
                  Math.max(0, 0.85 * (1 - uFly / 0.65)),
                  3.5,
                  elapsedSec,
                  actGlyphTex,
                );
              }

              if (Math.random() < 0.85) {
                _vA.set(bx - dir * 0.15, ARENA_3D_CAST_Y, 0);
                _vB.set(-dir * (2.4 + Math.random() * 2.6), (Math.random() - 0.5) * 1.3, 0);
                spawnParticle(
                  _vA,
                  _vB,
                  act.surged ? '#fde047' : rig.preset.particleCore,
                  0.32,
                );
              }
            }

            if (isCinema) {
              camDampLambda = 9.5;
              if (camPlan.impact === 'target-front') {
                _camGoalPos.set(targetX + dir * 3.15, ARENA_3D_CAST_Y + 1.22, 2.75);
                _camGoalLook.set(rig.group.position.x + dir * 0.8, ARENA_3D_CAST_Y, 0);
                camGoalFov = 50;
              } else {
                _camGoalPos.set(targetX - dir * 2.7, ARENA_3D_CAST_Y + 1.25, 5.8);
                _camGoalLook.set(targetX - dir * 1.1, ARENA_3D_CAST_Y, 0);
                camGoalFov = 46;
              }
            }
          } else if (act.phase === 'stage2' && act.stage2Form) {
            const impElapsed = Math.max(0, now - phaseStartRef.current.impact);
            const u = Math.min(1, impElapsed / 420);
            const rig = ensureRig(secondarySlot, act.stage2Form, act.element);
            sideFocusX = targetX * 0.62;
            if (u < 0.96) {
              rig.group.visible = true;
              rig.group.position.set(toX, ARENA_3D_CAST_Y, 0);
              const burstScale = (act.surged ? 1.4 : 1.16) + u * 1.55;
              orientHorizontalSpell(rig, dir, elapsedSec, burstScale, burstScale, burstScale);
              updateSpellRigUniforms(
                rig,
                elapsedSec,
                rig.preset.dissolve + u * 0.92,
                Math.max(0, 1 - u * 0.9),
                Boolean(act.surged),
              );

              shockRing.visible = true;
              shockRing.position.set(targetX, ARENA_3D_CAST_Y, 0.25);
              shockRing.scale.setScalar(0.65 + easeOutExpo(u) * (act.surged ? 4.5 : 3.6));
              shockMat.color.set(act.surged ? '#fde047' : rig.preset.colorCore);
              shockMat.opacity = Math.max(0, (1 - u) * 0.96);
            }

            if (isCinema) {
              camDampLambda = 10.5;
              if (camPlan.impact === 'target-front') {
                _camGoalPos.set(targetX + dir * (3.2 + u * 0.45), ARENA_3D_CAST_Y + 1.28, 2.8 + u * 0.4);
                _camGoalLook.set(targetX - dir * 0.5, ARENA_3D_CAST_Y, 0);
                camGoalFov = 52 + (1 - u) * 5;
              } else {
                _camGoalPos.set(targetX - dir * 2.4, ARENA_3D_CAST_Y + 0.95, 5.2 + u * 0.45);
                _camGoalLook.set(targetX, ARENA_3D_CAST_Y, 0);
                camGoalFov = 48 + (1 - u) * 4;
              }
            }
          }
        }
      }

      // Override to crisp tracking Side View when cameraMode === 'side'
      if (!isCinema) {
        const clampedSideX = Math.max(-6.8, Math.min(6.8, sideFocusX));
        _camGoalPos.set(clampedSideX, SIDE_CAMERA_Y, SIDE_CAMERA_Z);
        _camGoalLook.set(clampedSideX, SIDE_LOOK_Y, 0);
        camGoalFov = SIDE_CAMERA_FOV;
        camDampLambda = 9.0;
      }

      // Responsive Mobile Zoom-Out (Portrait & Landscape + short-height viewports):
      // Preserves exact 3D camera angles while pulling back & widening FOV so wizards,
      // walls, magic circles, and spells always fit comfortably without cropping.
      const aspect = viewW / Math.max(1, viewH);
      let zoomOutMult = 1.0;
      if (aspect < 1.05) {
        // Mobile portrait (e.g. 9:19, 9:16, 3:4) — also zooms out extra if viewport height is shorter than expected
        const baseFovRad = THREE.MathUtils.degToRad(camGoalFov);
        const targetHorizFovRad = 2 * Math.atan(Math.tan(baseFovRad * 0.5) * 1.34);
        const portraitVertFov = THREE.MathUtils.radToDeg(
          2 * Math.atan(Math.tan(targetHorizFovRad * 0.5) / Math.max(0.42, aspect)),
        );
        const shortPortraitBoost = viewH < 680 ? ((680 - Math.max(360, viewH)) / 320) * 0.30 : 0;
        camGoalFov = THREE.MathUtils.clamp(
          portraitVertFov + shortPortraitBoost * 16,
          camGoalFov + 10,
          78,
        );
        zoomOutMult = 1.30 + (1.05 - Math.max(0.42, aspect)) * 0.66 + shortPortraitBoost;
      } else if (viewH < 600 || viewW < 960) {
        // Mobile landscape & compact/short screens
        const shortH = viewH < 600 ? (600 - Math.max(260, viewH)) / 340 : 0;
        const narrowW = viewW < 960 ? (960 - Math.max(480, viewW)) / 480 : 0;
        zoomOutMult = 1.24 + Math.max(shortH * 0.48, narrowW * 0.34);
        camGoalFov = Math.min(68, camGoalFov + 3 + shortH * 9);
      }

      if (zoomOutMult > 1.001) {
        _camOffset.subVectors(_camGoalPos, _camGoalLook).multiplyScalar(zoomOutMult);
        _camGoalPos.copy(_camGoalLook).add(_camOffset);
        // Never dip the camera below the stone ground plane when pulling back low-hero shots
        if (_camGoalPos.y < ARENA_3D_GROUND_Y + 0.55) {
          _camGoalPos.y = ARENA_3D_GROUND_Y + 0.55;
        }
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
      }

      if (Math.abs(camera.fov - camCurrentFov) > 0.05) {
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

      updateParticles(dt);

      // Project 3D wizard positions to DOM HUD anchors (nameplates, opponent HP/guard bars, floating combat damage)
      syncWizardHudAnchor(p0HudRef.current, wiz0.root.position.x, !hideChars);
      syncWizardHudAnchor(p1HudRef.current, wiz1.root.position.x, !hideChars);

      // Pass 1: Render full 3D pixel-art arena + full-scene Clash Light Rays + opaque spells & clash VFX on top
      blitMat.uniforms.uFlash.value = hitStopFlash;
      blitMat.uniforms.uOutlineStrength.value = Math.max(0, 1 - clashRaysIntensity * 0.96);
      renderer.setRenderTarget(renderTarget);
      renderer.clear(true, true, true);
      renderer.render(scene, camera);

      // Pass 2: Palette quantization + linearized depth 1-texel retro ink outlines + hit-stop flash
      renderer.setRenderTarget(null);
      renderer.clear(true, true, true);
      renderer.render(blitScene, blitCam);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      rafId = window.setTimeout(tick, 16);
    } else {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(rafId);
      resizeObserver.disconnect();
      window.removeEventListener('resize', syncSize);
      window.visualViewport?.removeEventListener('resize', syncSize);
      for (const s of allSlots) {
        if (s.rig) {
          scene.remove(s.rig.group);
          s.rig.dispose();
          s.rig = null;
        }
      }
      scene.remove(clashRaysMesh);
      clashRaysGeo.dispose();
      clashRaysMat.dispose();
      mainPortal.dispose();
      wallPortal0.dispose();
      wallPortal1.dispose();
      shockGeo.dispose();
      shockMat.dispose();
      shockGeo2.dispose();
      shockMat2.dispose();
      pGeo.dispose();
      pMat.dispose();
      blitGeo.dispose();
      blitMat.dispose();
      renderTarget.dispose();
      renderDepthTex?.dispose();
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

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 w-full h-full"
    />
  );
};
