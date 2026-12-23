import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  BLIT_FRAGMENT_SHADER,
  BLIT_VERTEX_SHADER,
  DEFAULT_SPELL_VFX_SETTINGS,
  SPELL_ELEMENT_PRESETS,
  SpellStudioTextureCache,
  createDualShellSpellRig,
  detectSoftwareWebGL,
  pickRandomCastCameraPlan,
  updateSpellRigUniforms,
  type CastCameraPlan,
  type DualShellSpellRig,
} from '../engine/spellStudioVfx';
import {
  ARENA_LAUNCH_MS,
  ARENA_RESUME_MS,
  evalLaunchSurgeU,
  getClashRunwayPoints,
  getDefaultMageWorldX,
  getSpellRunwayPoints,
  getWallWorldX,
  type ArenaCameraState,
} from '../engine/arenaRunway';
import type { ElementId, FormKey } from '../engine/types';
import type {
  ArenaActionVisual,
  ArenaClashVisual,
  ArenaFighterState,
} from './ArenaScene';

interface SpellStudioArenaLayerProps {
  active: boolean;
  fighters: [ArenaFighterState, ArenaFighterState];
  activePlayer: 0 | 1;
  actionVisual: ArenaActionVisual | null;
  clashVisual: ArenaClashVisual | null;
  hideCharacters: boolean;
  mageLRef: React.RefObject<HTMLDivElement | null>;
  mageRRef: React.RefObject<HTMLDivElement | null>;
  cameraRef: React.RefObject<ArenaCameraState>;
  onReadyChange?: (ready: boolean) => void;
}

const MAX_PARTICLES = 320;
const PIXEL_HEIGHT = DEFAULT_SPELL_VFX_SETTINGS.pixelHeight;
const PALETTE_STEPS = DEFAULT_SPELL_VFX_SETTINGS.paletteSteps;
const WORLD_VISIBLE_HEIGHT = 9.0;
const CAMERA_FOV = 38;
const CAMERA_Z = WORLD_VISIBLE_HEIGHT / (2 * Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV / 2)));

const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const easeOutQuad = (t: number) => 1 - (1 - t) * (1 - t);

// Reusable scratch math objects outside the render loop (zero GC churn)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vFrom = new THREE.Vector3();
const _vTo = new THREE.Vector3();
const _camGoalPos = new THREE.Vector3(0, 0, CAMERA_Z);
const _camGoalLook = new THREE.Vector3(0, 0, 0);
const _camCurrentPos = new THREE.Vector3(0, 0, CAMERA_Z);
const _camCurrentLook = new THREE.Vector3(0, 0, 0);
const _color = new THREE.Color();

interface CachedRigSlot {
  key: string;
  rig: DualShellSpellRig | null;
}

export const SpellStudioArenaLayer: React.FC<SpellStudioArenaLayerProps> = ({
  active,
  fighters,
  activePlayer,
  actionVisual,
  clashVisual,
  hideCharacters,
  mageLRef,
  mageRRef,
  cameraRef,
  onReadyChange,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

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
  const hideCharsRef = useRef(hideCharacters);
  hideCharsRef.current = hideCharacters;
  const onReadyChangeRef = useRef(onReadyChange);
  onReadyChangeRef.current = onReadyChange;

  // Phase timing, per-cast randomized 3D camera plan & one-shot trigger refs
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
      x: number;
      y: number;
      element: ElementId;
      elementB?: ElementId;
      count: number;
      surge?: boolean;
      flash?: number;
    }>
  >([]);

  // Track phase transitions to stamp timers, pick randomized 3D camera shots, and queue hit-stop / burst events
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
    } else if (actionVisual.phase === 'launching') {
      phaseStartRef.current.launch = now;
      pendingEventRef.current.push({
        type: 'hitstop',
        x: 0,
        y: 0,
        element: actionVisual.element,
        count: 0,
        flash: 0.45,
      });
    } else if (actionVisual.phase === 'resuming-impact') {
      phaseStartRef.current.resume = now;
    } else if (actionVisual.phase === 'impact') {
      phaseStartRef.current.impact = now;
      pendingEventRef.current.push({
        type: 'burst',
        x: 0,
        y: 0,
        element: actionVisual.element,
        count: actionVisual.surged ? 64 : 48,
        surge: actionVisual.surged,
        flash: 0.82,
      });
    } else if (actionVisual.phase === 'stage2-approach') {
      phaseStartRef.current.stage2 = now;
    } else if (actionVisual.phase === 'stage2') {
      phaseStartRef.current.impact = now;
      pendingEventRef.current.push({
        type: 'burst',
        x: 0,
        y: 0,
        element: actionVisual.element,
        count: actionVisual.surged ? 68 : 54,
        surge: actionVisual.surged,
        flash: 0.9,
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
        x: 0,
        y: 0,
        element: clashVisual.incoming.element,
        elementB: clashVisual.counter.element,
        count: clashVisual.phase === 'resolve-surge' ? 70 : 52,
        surge: clashVisual.phase === 'resolve-surge',
        flash: clashVisual.phase === 'clash-lock' ? 0.85 : 0.65,
      });
    }
  }, [clashVisual]);

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: true,
        powerPreference: 'high-performance',
        premultipliedAlpha: false,
      });
    } catch {
      onReadyChangeRef.current?.(false);
      return;
    }

    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.imageRendering = 'pixelated';
    host.replaceChildren(renderer.domElement);
    onReadyChangeRef.current?.(true);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 16 / 9, 0.1, 100);
    camera.position.set(0, 0, CAMERA_Z);
    camera.lookAt(0, 0, 0);

    const textures = new SpellStudioTextureCache();

    // Offscreen low-res NearestFilter RenderTarget + Palette-Quantized Blit Pass
    let rtWidth = 348;
    let rtHeight = PIXEL_HEIGHT;
    let renderTarget = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
    });

    const blitScene = new THREE.Scene();
    const blitCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const blitGeo = new THREE.PlaneGeometry(2, 2);
    const blitMat = new THREE.ShaderMaterial({
      vertexShader: BLIT_VERTEX_SHADER,
      fragmentShader: BLIT_FRAGMENT_SHADER,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: renderTarget.texture },
        uTexelSize: { value: new THREE.Vector2(1 / rtWidth, 1 / rtHeight) },
        uPaletteSteps: { value: PALETTE_STEPS },
        uFlash: { value: 0 },
      },
    });
    const blitQuad = new THREE.Mesh(blitGeo, blitMat);
    blitScene.add(blitQuad);

    // Reusable Hex Rune Summon Rings (primary cast + 2 standing wall ground runes)
    const makeSigilMesh = () => {
      const geo = new THREE.PlaneGeometry(2.7, 2.7);
      const mat = new THREE.MeshBasicMaterial({
        map: textures.sigilTexture,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, geo, mat };
    };
    const mainSigil = makeSigilMesh();
    const wallSigil0 = makeSigilMesh();
    const wallSigil1 = makeSigilMesh();

    // Expanding 3D Impact / Clash Shockwave Ring
    const shockGeo = new THREE.RingGeometry(0.42, 0.64, 24);
    const shockMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shockRing = new THREE.Mesh(shockGeo, shockMat);
    shockRing.visible = false;
    scene.add(shockRing);

    // Secondary Clash Shockwave Ring (counter-rotating double ring)
    const shockGeo2 = new THREE.RingGeometry(0.68, 0.84, 16);
    const shockMat2 = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shockRing2 = new THREE.Mesh(shockGeo2, shockMat2);
    shockRing2.visible = false;
    scene.add(shockRing2);

    // 3D Pixel Particle Pool (Points)
    const pPositions = new Float32Array(MAX_PARTICLES * 3);
    const pColors = new Float32Array(MAX_PARTICLES * 3);
    const pVel: THREE.Vector3[] = Array.from({ length: MAX_PARTICLES }, () => new THREE.Vector3());
    const pLife = new Float32Array(MAX_PARTICLES);
    for (let i = 0; i < MAX_PARTICLES; i++) pPositions[i * 3 + 1] = -999;

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(pColors, 3));
    const pMat = new THREE.PointsMaterial({
      size: 0.24,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const pPoints = new THREE.Points(pGeo, pMat);
    pPoints.frustumCulled = false;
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

    const updateParticles = (dt: number, scrollDeltaWorldX: number): boolean => {
      let anyAlive = false;
      const damp = Math.max(0, 1 - 1.55 * dt);
      for (let i = 0; i < MAX_PARTICLES; i++) {
        if (pLife[i] > 0) {
          anyAlive = true;
          pLife[i] -= dt;
          pPositions[i * 3] += pVel[i].x * dt - scrollDeltaWorldX;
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
      return anyAlive;
    };

    // Cached 3D dual-shell spell rig slots (rebuilt only when form/element changes)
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

    // Screen-to-World mapping at z=0 so 3D spells align 1:1 with ArenaScene wizards and groundY
    let viewW = Math.max(1, host.clientWidth);
    let viewH = Math.max(1, host.clientHeight);
    let worldW = WORLD_VISIBLE_HEIGHT * (viewW / viewH);

    const screenToWorld = (sx: number, sy: number, out: THREE.Vector3, z = 0): THREE.Vector3 => {
      const nx = sx / Math.max(1, viewW) - 0.5;
      const ny = 0.5 - sy / Math.max(1, viewH);
      return out.set(nx * worldW, ny * WORLD_VISIBLE_HEIGHT, z);
    };

    const getScrollPx = () => cameraRef.current?.scrollPx ?? 0;

    const runwayToWorld = (
      runwayX: number,
      screenY: number,
      out: THREE.Vector3,
      z = 0,
    ): THREE.Vector3 => screenToWorld(runwayX - getScrollPx(), screenY, out, z);

    const getCamMageWorldXs = () => {
      const cam = cameraRef.current;
      return {
        p0X: cam?.p0WorldX ?? getDefaultMageWorldX(0, viewW),
        p1X: cam?.p1WorldX ?? getDefaultMageWorldX(1, viewW),
      };
    };

    const getMageRunwayAnchor = (idx: 0 | 1, fy: number) => {
      const { p0X, p1X } = getCamMageWorldXs();
      const wx = idx === 0 ? p0X : p1X;
      const el = idx === 0 ? mageLRef.current : mageRRef.current;
      const c = host.getBoundingClientRect();
      if (!el || c.width < 2 || el.offsetHeight <= 0) {
        return { x: wx, y: viewH * 0.5 };
      }
      const r = el.getBoundingClientRect();
      return { x: wx, y: r.top + r.height * fy - c.top };
    };

    const syncSize = () => {
      const w = Math.max(1, Math.round(host.clientWidth));
      const h = Math.max(1, Math.round(host.clientHeight));
      if (w === viewW && h === viewH && renderTarget.height === PIXEL_HEIGHT) return;
      viewW = w;
      viewH = h;
      const aspect = w / h;
      worldW = WORLD_VISIBLE_HEIGHT * aspect;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);

      rtHeight = isSoftwareGl ? 160 : PIXEL_HEIGHT;
      rtWidth = Math.max(1, Math.round(aspect * rtHeight));
      renderTarget.dispose();
      renderTarget = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        format: THREE.RGBAFormat,
        depthBuffer: true,
      });
      blitMat.uniforms.tDiffuse.value = renderTarget.texture;
      blitMat.uniforms.uTexelSize.value.set(1 / rtWidth, 1 / rtHeight);
    };

    syncSize();
    const resizeObserver = new ResizeObserver(syncSize);
    resizeObserver.observe(host);

    // Orient a DualShellSpellRig horizontally along dir (+1 = right, -1 = left) with archetype choreography
    const orientHorizontalSpell = (
      rig: DualShellSpellRig,
      dir: number,
      elapsedSec: number,
      scaleX: number,
      scaleY: number,
      scaleZ: number,
    ) => {
      // Archetype geometries point along +Z; rotateY(dir * PI/2) points them toward +X or -X!
      rig.group.rotation.set(0, dir > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
      if (rig.archetype === 'vortex') {
        rig.group.rotateZ(elapsedSec * 9.5 * dir);
        rig.accentRing.rotation.set(0, 0, -elapsedSec * 5.0);
      } else if (rig.archetype === 'beam') {
        rig.group.rotateZ(elapsedSec * 4.2 * dir);
        rig.accentRing.rotation.set(0, 0, elapsedSec * 6.0);
      } else if (rig.archetype === 'orb') {
        rig.group.rotation.set(elapsedSec * 1.4, elapsedSec * 2.8 * dir, elapsedSec * 1.1);
        rig.accentRing.rotation.set(Math.PI * 0.35 + elapsedSec * 3.2, elapsedSec * 4.5, 0);
      } else {
        // Crescent slash: slight dynamic banking wave
        rig.group.rotateX(Math.sin(elapsedSec * 6.5) * 0.14);
        rig.accentRing.rotation.set(elapsedSec * 3.5, Math.PI / 2, 0);
      }
      rig.group.scale.set(scaleX, scaleY, scaleZ);
    };

    // Orient a DualShellSpellRig vertically upward as a Stationary Elemental Wall
    const orientVerticalWall = (
      rig: DualShellSpellRig,
      groundWorldPos: THREE.Vector3,
      elapsedSec: number,
      grow: number,
    ) => {
      const easedGrow = easeOutQuad(Math.max(0.14, Math.min(1, grow)));
      const hScale = 1.42 * easedGrow;
      const rScale = rig.archetype === 'beam' ? 1.55 : 1.05;
      rig.group.position.set(groundWorldPos.x, groundWorldPos.y + 1.35 * easedGrow, 0);
      // Point +Z upward (+Y) by rotating -PI/2 around X
      rig.group.rotation.set(-Math.PI / 2, 0, elapsedSec * (rig.archetype === 'vortex' ? 4.8 : 1.6));
      rig.group.scale.set(rScale, rScale, hScale);
      rig.accentRing.rotation.set(0, 0, -elapsedSec * 3.2);
    };

    let disposed = false;
    let rafId = 0;
    let lastTime = performance.now();
    let elapsedSec = 0;
    let hitStopFlash = 0;
    let cameraShakePower = 0;
    let camCurrentFov = CAMERA_FOV;
    let wasEmpty = false;
    let prevScrollPx = getScrollPx();
    _camCurrentPos.set(0, 0, CAMERA_Z);
    _camCurrentLook.set(0, 0, 0);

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
        if (isSoftwareGl) rafId = window.setTimeout(tick, 140);
        else rafId = requestAnimationFrame(tick);
        return;
      }

      elapsedSec += dt;
      hitStopFlash = Math.max(0, hitStopFlash - dt * 5.2);
      cameraShakePower = Math.max(0, cameraShakePower - dt * 2.8);

      // Default neutral 3D camera framing (aligned 1:1 with 2D ArenaScene wizards & walls)
      _camGoalPos.set(0, 0, CAMERA_Z);
      _camGoalLook.set(0, 0, 0);
      let camGoalFov = CAMERA_FOV;
      let camDampLambda = 7.0;

      // Hide all dynamic meshes first, then selectively reveal active entities
      for (const s of allSlots) {
        if (s.rig) s.rig.group.visible = false;
      }
      mainSigil.mesh.visible = false;
      wallSigil0.mesh.visible = false;
      wallSigil1.mesh.visible = false;
      shockRing.visible = false;
      shockRing2.visible = false;

      const act = actionRef.current;
      const cl = clashRef.current;
      const curFighters = fightersRef.current;
      const { p0X, p1X } = getCamMageWorldXs();
      const scrollPxNow = getScrollPx();
      const scrollDeltaPx = scrollPxNow - prevScrollPx;
      prevScrollPx = scrollPxNow;
      const scrollDeltaWorldX = (scrollDeltaPx / Math.max(1, viewW)) * worldW;
      const groundYPx = viewH * 0.62;
      const midYPx = viewH * 0.44;

      let hasVisibleMesh = false;

      // Consume queued one-shot burst/hitstop events
      while (pendingEventRef.current.length > 0) {
        const ev = pendingEventRef.current.shift()!;
        if (ev.flash) {
          hitStopFlash = Math.max(hitStopFlash, ev.flash);
          cameraShakePower = Math.max(cameraShakePower, ev.flash * 0.32);
        }

        if (ev.type === 'burst' && act) {
          const hitAnchor = getMageRunwayAnchor(act.target, 0.54);
          runwayToWorld(hitAnchor.x, hitAnchor.y, _vA, 0.2);
          const preset = SPELL_ELEMENT_PRESETS[ev.element];
          for (let i = 0; i < ev.count; i++) {
            _vB
              .set(Math.random() - 0.5, Math.random() - 0.35, (Math.random() - 0.5) * 0.7)
              .normalize()
              .multiplyScalar(2.4 + Math.random() * 5.2);
            const hex = ev.surge && i % 2 === 0 ? '#fde047' : i % 3 === 0 ? preset.particleCore : preset.particleMid;
            spawnParticle(_vA, _vB, hex, 0.48 + Math.random() * 0.38);
          }
        } else if (ev.type === 'clash-lock' && cl) {
          const clPts = getClashRunwayPoints(
            cl.incoming.casterId,
            cl.incoming.mode,
            cl.counter.casterId,
            cl.counter.mode,
            viewW,
            p0X,
            p1X,
            hideCharsRef.current,
          );
          const clashYPx =
            cl.incoming.mode === 'STATIONARY' || cl.counter.mode === 'STATIONARY'
              ? groundYPx - 72
              : midYPx;
          runwayToWorld(clPts.clashX, clashYPx, _vA, 0.3);
          const pA = SPELL_ELEMENT_PRESETS[ev.element];
          const pB = SPELL_ELEMENT_PRESETS[ev.elementB ?? ev.element];
          for (let i = 0; i < ev.count; i++) {
            _vB
              .set(Math.random() - 0.5, Math.random() - 0.4, (Math.random() - 0.5) * 0.8)
              .normalize()
              .multiplyScalar(2.8 + Math.random() * 6.0);
            const preset = i % 2 === 0 ? pA : pB;
            const hex = ev.surge && i % 3 === 0 ? '#fde047' : i % 3 === 0 ? preset.particleCore : preset.particleMid;
            spawnParticle(_vA, _vB, hex, 0.45 + Math.random() * 0.4);
          }
        }
      }

      const renderWallAt = (
        slot: CachedRigSlot,
        sigilSlot: typeof wallSigil0,
        wallWorldX: number,
        form: FormKey | 'base',
        element: ElementId,
        grow: number,
      ) => {
        const rig = ensureRig(slot, form, element);
        rig.group.visible = true;
        hasVisibleMesh = true;

        runwayToWorld(wallWorldX, groundYPx, _vA, 0);
        orientVerticalWall(rig, _vA, elapsedSec, grow);
        updateSpellRigUniforms(
          rig,
          elapsedSec,
          rig.preset.dissolve + (1 - Math.min(1, grow)) * 0.45,
          Math.min(1, 0.35 + grow * 0.7),
          false,
        );

        // Grounded flat 3D Hex Rune Ring beneath the standing wall
        sigilSlot.mesh.visible = true;
        sigilSlot.mesh.position.set(_vA.x, _vA.y + 0.06, 0);
        sigilSlot.mesh.rotation.set(Math.PI * 0.42, 0, elapsedSec * 1.4);
        sigilSlot.mesh.scale.setScalar(0.85 * Math.min(1, 0.4 + grow * 0.65));
        sigilSlot.mat.color.set(rig.preset.colorMid);
        sigilSlot.mat.opacity = 0.88 * Math.min(1, grow * 1.2);
      };

      // ── 1. CLASH CINEMA (3D Dual-Spell Clash on Long Runway) ──
      if (cl) {
        const elapsed = Math.max(0, now - phaseStartRef.current.clash);
        const { incoming, counter, resolution, phase } = cl;
        const clPts = getClashRunwayPoints(
          incoming.casterId,
          incoming.mode,
          counter.casterId,
          counter.mode,
          viewW,
          p0X,
          p1X,
          hideCharsRef.current,
        );
        const { incDir, ctrDir, incStartX, ctrStartX, incWallX, ctrWallX, clashX } = clPts;
        const incIsWall = incoming.mode === 'STATIONARY';
        const ctrIsWall = counter.mode === 'STATIONARY';
        const clashYPx = incIsWall || ctrIsWall ? groundYPx - 72 : midYPx;

        if (phase === 'counter-manifest') {
          const u = Math.min(1, elapsed / 650);
          if (ctrIsWall) {
            renderWallAt(wallSlot1, wallSigil1, ctrWallX, counter.stage1Form, counter.element, u);
          } else {
            const rig = ensureRig(secondarySlot, counter.stage1Form, counter.element);
            rig.group.visible = true;
            hasVisibleMesh = true;
            runwayToWorld(ctrStartX, midYPx, rig.group.position, 0);
            const sc = 0.45 + easeOutQuad(u) * 0.68;
            orientHorizontalSpell(rig, ctrDir, elapsedSec, sc, sc, sc);
            updateSpellRigUniforms(rig, elapsedSec, (1 - u) * 0.5 + rig.preset.dissolve, 1, false);

            mainSigil.mesh.visible = true;
            mainSigil.mesh.position.copy(rig.group.position);
            mainSigil.mesh.rotation.set(0, ctrDir * 0.45, elapsedSec * 2.2);
            mainSigil.mesh.scale.setScalar(0.35 + u * 0.9);
            mainSigil.mat.color.set(rig.preset.colorMid);
            mainSigil.mat.opacity = Math.min(0.9, u * 1.4);
          }
          if (incIsWall) {
            renderWallAt(wallSlot0, wallSigil0, incWallX, incoming.stage1Form, incoming.element, 1);
          }
        } else if (phase === 'incoming-approach') {
          const u = easeOutQuad(Math.min(1, elapsed / 700));
          if (ctrIsWall) {
            renderWallAt(wallSlot1, wallSigil1, ctrWallX, counter.stage1Form, counter.element, 1);
          } else {
            const rig = ensureRig(secondarySlot, counter.stage1Form, counter.element);
            rig.group.visible = true;
            hasVisibleMesh = true;
            const cx = ctrStartX + (clashX - ctrDir * 36 - ctrStartX) * u;
            runwayToWorld(cx, clashYPx, rig.group.position, 0);
            orientHorizontalSpell(rig, ctrDir, elapsedSec, 1.05, 1.05, 1.05);
            updateSpellRigUniforms(rig, elapsedSec, rig.preset.dissolve, 1, false);
          }
          if (incIsWall) {
            renderWallAt(wallSlot0, wallSigil0, incWallX, incoming.stage1Form, incoming.element, 1);
          } else {
            const rig = ensureRig(primarySlot, incoming.stage1Form, incoming.element);
            rig.group.visible = true;
            hasVisibleMesh = true;
            const ix = incStartX + (clashX - incDir * 36 - incStartX) * u;
            runwayToWorld(ix, clashYPx, rig.group.position, 0);
            orientHorizontalSpell(rig, incDir, elapsedSec, 1.05, 1.05, 1.05);
            updateSpellRigUniforms(rig, elapsedSec, rig.preset.dissolve, 1, false);
          }
        } else if (phase === 'clash-lock') {
          const jitter = Math.sin(elapsedSec * 52) * 8;
          const push =
            resolution.winnerSide === 'incoming'
              ? incDir * Math.min(24, (elapsed / 1100) * 24)
              : resolution.winnerSide === 'counter'
                ? ctrDir * Math.min(24, (elapsed / 1100) * 24)
                : 0;

          if (ctrIsWall) {
            renderWallAt(wallSlot1, wallSigil1, ctrWallX + jitter * 0.4, counter.stage1Form, counter.element, 1);
          } else {
            const rig = ensureRig(secondarySlot, counter.stage1Form, counter.element);
            rig.group.visible = true;
            hasVisibleMesh = true;
            runwayToWorld(clashX + incDir * 30 + jitter + push, clashYPx, rig.group.position, 0);
            orientHorizontalSpell(rig, ctrDir, elapsedSec, 1.12, 1.12, 1.12);
            updateSpellRigUniforms(rig, elapsedSec, rig.preset.dissolve, 1, false);
          }

          if (incIsWall) {
            renderWallAt(wallSlot0, wallSigil0, incWallX - jitter * 0.4, incoming.stage1Form, incoming.element, 1);
          } else {
            const rig = ensureRig(primarySlot, incoming.stage1Form, incoming.element);
            rig.group.visible = true;
            hasVisibleMesh = true;
            runwayToWorld(clashX - incDir * 30 - jitter + push, clashYPx, rig.group.position, 0);
            orientHorizontalSpell(rig, incDir, elapsedSec, 1.12, 1.12, 1.12);
            updateSpellRigUniforms(rig, elapsedSec, rig.preset.dissolve, 1, false);
          }

          // Pulsing twin 3D Clash Shockwave Rings at impact center
          runwayToWorld(clashX + push, clashYPx, _vA, 0.35);
          const cyc = (elapsed % 440) / 440;
          shockRing.visible = true;
          shockRing.position.copy(_vA);
          shockRing.rotation.set(0, 0, elapsedSec * 5);
          shockRing.scale.setScalar(0.75 + easeOutExpo(cyc) * 2.5);
          shockMat.color.set(resolution.elementInteraction.tintColor);
          shockMat.opacity = Math.max(0.15, (1 - cyc) * 0.95);

          shockRing2.visible = true;
          shockRing2.position.copy(_vA);
          shockRing2.rotation.set(0.55, 0.55, -elapsedSec * 7);
          shockRing2.scale.setScalar(0.5 + easeOutExpo((cyc + 0.5) % 1) * 2.0);
          shockMat2.color.set('#ffffff');
          shockMat2.opacity = 0.85;
          hasVisibleMesh = true;

          // Dramatic clash-lock 3D push-in camera framing
          _camGoalPos.set(_vA.x * 0.55, _vA.y + 0.35, CAMERA_Z * 0.82);
          _camGoalLook.set(_vA.x, _vA.y, 0);
          camGoalFov = 44;
          camDampLambda = 9.0;
        } else if (phase === 'resolve-nullify') {
          if (
            (resolution.outcome === 'COUNTER_WALL_NULLIFY' ||
              resolution.outcome === 'DUAL_WALL_OVERLOAD') &&
            resolution.survivingCounterWallHp > 0
          ) {
            renderWallAt(wallSlot1, wallSigil1, ctrWallX, counter.stage1Form, counter.element, 1);
          } else if (
            (resolution.outcome === 'INCOMING_WALL_NULLIFY' ||
              resolution.outcome === 'DUAL_WALL_OVERLOAD') &&
            resolution.survivingIncomingWallHp > 0
          ) {
            renderWallAt(wallSlot0, wallSigil0, incWallX, incoming.stage1Form, incoming.element, 1);
          } else {
            const u = Math.min(1, elapsed / 750);
            runwayToWorld(clashX, clashYPx, _vA, 0.25);
            shockRing.visible = u < 0.95;
            shockRing.position.copy(_vA);
            shockRing.scale.setScalar(0.9 + easeOutExpo(u) * 3.4);
            shockMat.color.set('#ffffff');
            shockMat.opacity = Math.max(0, (1 - u) * 0.92);
            hasVisibleMesh = shockRing.visible;
          }
        } else if (phase === 'resolve-standoff') {
          if (resolution.survivingIncomingWallHp > 0) {
            renderWallAt(wallSlot0, wallSigil0, incWallX, incoming.stage1Form, incoming.element, 1);
          }
          if (resolution.survivingCounterWallHp > 0) {
            renderWallAt(wallSlot1, wallSigil1, ctrWallX, counter.stage1Form, counter.element, 1);
          }
        } else if (phase === 'resolve-breach' || phase === 'resolve-surge') {
          const isIncomingWinner = resolution.winnerSide === 'incoming';
          const win = isIncomingWinner ? incoming : counter;
          const winDir = isIncomingWinner ? incDir : ctrDir;
          const targetWorldX = winDir > 0 ? p1X : p0X;
          const u = easeOutQuad(Math.min(1, elapsed / 800));
          const wx = clashX + (targetWorldX - clashX) * u;
          const isSurge = phase === 'resolve-surge';

          const rig = ensureRig(primarySlot, win.stage1Form, win.element);
          rig.group.visible = true;
          hasVisibleMesh = true;
          runwayToWorld(wx, midYPx, rig.group.position, 0.1);
          const sc = isSurge ? 1.38 : 1.15;
          orientHorizontalSpell(rig, winDir, elapsedSec, sc, sc, sc);
          updateSpellRigUniforms(rig, elapsedSec, rig.preset.dissolve, 1, isSurge);

          if (isSurge) {
            shockRing2.visible = true;
            shockRing2.position.copy(rig.group.position);
            shockRing2.rotation.set(0.25, winDir * 0.4, elapsedSec * 8);
            shockRing2.scale.setScalar(1.35 + Math.sin(elapsedSec * 16) * 0.18);
            shockMat2.color.set('#fde047');
            shockMat2.opacity = 0.9;
          }
        }
      } else {
        // ── 2. STANDING DEFENSIVE WALLS ──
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
            const wallX = getWallWorldX(fighter.id, viewW, p0X, p1X, hideCharsRef.current);
            renderWallAt(
              fighter.id === 0 ? wallSlot0 : wallSlot1,
              fighter.id === 0 ? wallSigil0 : wallSigil1,
              wallX,
              fighter.activeWall.form,
              fighter.activeWall.element,
              1,
            );
          }
        }

        // ── 3. ACTIVE SPELL ACTION (Spawning, Launching, Hover, Resume, Impact, Wave-Sustain, Stage 2) ──
        if (act && act.phase !== 'idle' && act.phase !== 'fizzle') {
          const pts = getSpellRunwayPoints(
            act.caster,
            act.target,
            act.mode,
            viewW,
            p0X,
            p1X,
            hideCharsRef.current,
          );
          const { dir } = pts;
          const toAnchor = getMageRunwayAnchor(act.target, 0.56);
          const fromPx = {
            x: pts.fromX,
            y: act.mode === 'STATIONARY' ? groundYPx - 64 : toAnchor.y,
          };
          const toPx = {
            x: pts.toX,
            y: toAnchor.y,
          };
          const hoverPx = {
            x: pts.hoverX,
            y: toAnchor.y,
          };
          runwayToWorld(fromPx.x, fromPx.y, _vFrom, 0);
          runwayToWorld(toPx.x, toPx.y, _vTo, 0);
          const camPlan = castCameraPlanRef.current;

          if (act.phase === 'spawning') {
            const u = Math.min(1, (now - phaseStartRef.current.spawn) / 1400);
            if (act.mode === 'STATIONARY') {
              renderWallAt(
                act.caster === 0 ? wallSlot0 : wallSlot1,
                act.caster === 0 ? wallSigil0 : wallSigil1,
                fromPx.x,
                act.stage1Form,
                act.element,
                u,
              );
              // Subtle low heroic rise for Stationary Guard activation
              _camGoalPos.set(_vFrom.x + dir * 1.1, _vFrom.y - 0.9, CAMERA_Z * 0.8);
              _camGoalLook.set(_vFrom.x, _vFrom.y + 0.5, 0);
              camGoalFov = 42;
              camDampLambda = 8.0;
            } else {
              const rig = ensureRig(primarySlot, act.stage1Form, act.element);
              rig.group.visible = true;
              hasVisibleMesh = true;
              rig.group.position.copy(_vFrom);

              // Spell Studio elastic overshoot summon scale + dissolve-in
              const overshoot = 1 + 1.8 * Math.pow(u - 1, 3) + 0.9 * Math.pow(u - 1, 2);
              const sc = Math.max(0.12, 1.05 * overshoot);
              if (rig.archetype === 'beam') {
                orientHorizontalSpell(rig, dir, elapsedSec, 0.35 + 0.7 * u, 0.35 + 0.7 * u, 0.25 + 0.85 * u);
              } else {
                orientHorizontalSpell(rig, dir, elapsedSec, sc, sc, sc);
              }
              updateSpellRigUniforms(
                rig,
                elapsedSec,
                (1 - u) * 0.56 + rig.preset.dissolve,
                Math.min(1, 0.35 + u * 0.85),
                Boolean(act.surged),
              );

              // Spinning 3D Hex Rune Summon Ring behind the forming spell
              mainSigil.mesh.visible = true;
              mainSigil.mesh.position.set(rig.group.position.x - dir * 0.35, rig.group.position.y, -0.3);
              mainSigil.mesh.rotation.set(0, dir * 0.55, elapsedSec * 1.9);
              mainSigil.mesh.scale.setScalar(0.2 + 1.08 * u);
              mainSigil.mat.color.set(rig.preset.colorMid);
              mainSigil.mat.opacity = Math.min(0.92, u * 1.5);

              // Randomized 3D Activation Camera Shot (framed so the spell visibly summons on the caster's flank looking downrange)
              camDampLambda = 9.0;
              if (camPlan.activation === 'over-shoulder') {
                _camGoalPos.set(
                  _vFrom.x - dir * (2.6 + u * 0.3),
                  _vFrom.y + 0.72 - u * 0.12,
                  5.2,
                );
                _camGoalLook.set(_vFrom.x + dir * 3.1, _vFrom.y, 0);
                camGoalFov = 48 - u * 3;
              } else if (camPlan.activation === 'low-hero') {
                _camGoalPos.set(
                  _vFrom.x * 0.55 + dir * (0.9 - u * 0.25),
                  _vFrom.y - 1.05 + u * 0.18,
                  CAMERA_Z * 0.78,
                );
                _camGoalLook.set(_vFrom.x * 0.58, _vFrom.y + 0.12, 0);
                camGoalFov = 44 - u * 2;
              } else {
                // tight-arc orbital reveal keeping caster flank clear of screen center
                const arcAngle = (u - 0.5) * 0.5;
                _camGoalPos.set(
                  _vFrom.x * 0.52 + dir * Math.sin(arcAngle) * 1.1,
                  _vFrom.y + 0.42,
                  CAMERA_Z * 0.78 - Math.cos(arcAngle) * 0.3,
                );
                _camGoalLook.set(_vFrom.x * 0.55, _vFrom.y, 0);
                camGoalFov = 43;
              }

              // Converging Spell Studio summon sparks
              if (Math.random() < 0.7) {
                _vA.set(Math.random() - 0.5, Math.random() - 0.5, (Math.random() - 0.5) * 0.6).normalize();
                _vB.copy(rig.group.position).addScaledVector(_vA, 1.7 + Math.random() * 1.2);
                _vA.multiplyScalar(-2.8);
                spawnParticle(
                  _vB,
                  _vA,
                  Math.random() > 0.35 ? rig.preset.particleMid : rig.preset.particleCore,
                  0.46,
                );
              }
            }
          } else if (act.mode === 'STATIONARY') {
            if (!curFighters[act.caster].activeWall) {
              renderWallAt(
                act.caster === 0 ? wallSlot0 : wallSlot1,
                act.caster === 0 ? wallSigil0 : wallSigil1,
                fromPx.x,
                act.stage1Form,
                act.element,
                1,
              );
            }
          } else if (
            act.phase === 'launching' ||
            act.phase === 'hover' ||
            act.phase === 'resuming-impact'
          ) {
            const rig = ensureRig(primarySlot, act.stage1Form, act.element);
            rig.group.visible = true;
            hasVisibleMesh = true;

            let bx: number;
            let by: number;
            let flightU = 1;
            if (act.phase === 'resuming-impact') {
              flightU = Math.min(1, (now - phaseStartRef.current.resume) / ARENA_RESUME_MS);
              const easeU = flightU * flightU;
              bx = hoverPx.x + (toPx.x - hoverPx.x) * easeU;
              by = hoverPx.y + (toPx.y - hoverPx.y) * easeU;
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
              bx = fromPx.x + (hoverPx.x - fromPx.x) * surgeU;
              by = fromPx.y + (hoverPx.y - fromPx.y) * Math.max(0, surgeU);
              // Spell Studio subtle arc for orbs & gentle hover bob
              if (rig.archetype === 'orb' && act.phase === 'launching') {
                by -= Math.sin(Math.max(0, flightU) * Math.PI) * 38;
              }
              if (act.phase === 'hover') {
                by += Math.sin(elapsedSec * 5.2) * 6;
              }
            }

            runwayToWorld(bx, by, rig.group.position, 0.15);
            const baseScale = act.surged ? 1.28 : 1.08;
            const stretchZ =
              rig.archetype === 'beam'
                ? baseScale * (act.phase === 'resuming-impact' ? 1.55 : 1.28)
                : rig.archetype === 'vortex'
                  ? baseScale * (1.08 + Math.sin(elapsedSec * 10) * 0.1)
                  : baseScale;
            orientHorizontalSpell(rig, dir, elapsedSec, baseScale, baseScale, stretchZ);
            updateSpellRigUniforms(rig, elapsedSec, rig.preset.dissolve, 1, Boolean(act.surged));

            // Fading summon ring stays anchored at the caster's launch origin on the runway so departure motion pops
            if (act.phase === 'launching' && flightU < 0.8) {
              runwayToWorld(fromPx.x, fromPx.y, mainSigil.mesh.position, -0.2);
              mainSigil.mesh.visible = true;
              mainSigil.mesh.rotation.set(0, dir * 0.55, elapsedSec * 3.1);
              mainSigil.mesh.scale.setScalar(1.25 + flightU * 0.35);
              mainSigil.mat.color.set(rig.preset.colorMid);
              mainSigil.mat.opacity = Math.max(0, 0.85 * (1 - flightU / 0.8));
            }

            // Randomized 3D Camera Shots for Initial Launch (anchored across the corridor so full flight motion reads clearly!)
            if (act.phase === 'launching') {
              camDampLambda = 7.5;
              if (camPlan.launch === 'side-view') {
                // Crisp wide side-view looking across the whole arena runway
                _camGoalPos.set(dir * 0.35, rig.group.position.y + 0.12, CAMERA_Z * 0.94);
                _camGoalLook.set(dir * 0.35, rig.group.position.y, 0);
                camGoalFov = 41;
              } else if (camPlan.launch === 'low-side-sweep') {
                // Anchored low dramatic angle watching the spell rocket across overhead
                _camGoalPos.set(dir * 0.2, rig.group.position.y - 1.15, CAMERA_Z * 0.88);
                _camGoalLook.set(dir * 0.4, rig.group.position.y + 0.15, 0);
                camGoalFov = 45;
              } else {
                // chase-follow: stays behind launch origin looking downrange so the spell rockets away in 3D perspective
                _camGoalPos.set(_vFrom.x - dir * 2.4, _vFrom.y + 0.55, 6.0);
                _camGoalLook.set(_vTo.x * 0.65, rig.group.position.y, 0);
                camGoalFov = 48;
              }
            } else if (act.phase === 'hover') {
              // Settle cleanly back to neutral wide view during Counter-Cast decision window
              _camGoalPos.set(0, 0, CAMERA_Z);
              _camGoalLook.set(0, 0, 0);
              camGoalFov = CAMERA_FOV;
              camDampLambda = 6.5;
            } else if (act.phase === 'resuming-impact') {
              // Begin transitioning into the chosen Final Impact 3D camera shot as the strike closes in
              camDampLambda = 10.5;
              if (camPlan.impact === 'target-front') {
                _camGoalPos.set(_vTo.x + dir * 2.4, _vTo.y + 0.32, 4.35);
                _camGoalLook.set(rig.group.position.x, rig.group.position.y, 0);
                camGoalFov = 50;
              } else if (camPlan.impact === 'impact-close') {
                _camGoalPos.set(_vTo.x - dir * 1.25, _vTo.y + 0.5, 5.1);
                _camGoalLook.set(_vTo.x, _vTo.y, 0);
                camGoalFov = 46;
              } else {
                _camGoalPos.set(_vTo.x - dir * 2.1, _vTo.y + 1.95, 5.8);
                _camGoalLook.set(_vTo.x, _vTo.y - 0.1, 0);
                camGoalFov = 44;
              }
            }

            // Golden Power Surge orbiting shock ring
            if (act.surged) {
              shockRing2.visible = true;
              shockRing2.position.copy(rig.group.position);
              shockRing2.rotation.set(0.3, dir * 0.45, elapsedSec * 7.5);
              shockRing2.scale.setScalar(1.3 + Math.sin(elapsedSec * 14) * 0.16);
              shockMat2.color.set('#fde047');
              shockMat2.opacity = 0.88;
            }

            // Trailing Spell Studio 3D particles
            if (Math.random() < 0.8) {
              _vA.set(
                rig.group.position.x - dir * (0.4 + Math.random() * 0.4),
                rig.group.position.y + (Math.random() - 0.5) * 0.5,
                (Math.random() - 0.5) * 0.4,
              );
              _vB.set(-dir * (1.6 + Math.random() * 2.2), (Math.random() - 0.5) * 1.1, (Math.random() - 0.5) * 0.6);
              spawnParticle(
                _vA,
                _vB,
                act.surged ? '#fde047' : Math.random() > 0.4 ? rig.preset.particleMid : rig.preset.particleCore,
                0.38,
              );
            }
          } else if (act.phase === 'impact') {
            // Spell Studio Impact Phase: rapid dissolve burst-out + expanding 3D shockRing!
            const impElapsed = Math.max(0, now - phaseStartRef.current.impact);
            const u = Math.min(1, impElapsed / 420);
            const rig = ensureRig(primarySlot, act.stage1Form, act.element);
            if (u < 0.96) {
              rig.group.visible = true;
              hasVisibleMesh = true;
              runwayToWorld(toPx.x, toPx.y, rig.group.position, 0.2);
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
              shockRing.position.set(rig.group.position.x, rig.group.position.y, 0.4);
              shockRing.scale.setScalar(0.55 + easeOutExpo(u) * (act.surged ? 4.2 : 3.2));
              shockMat.color.set(act.surged ? '#fde047' : rig.preset.colorCore);
              shockMat.opacity = Math.max(0, (1 - u) * 0.95);
            }

            // Hold Final Impact 3D camera shot through the explosion
            camDampLambda = 10.0;
            if (camPlan.impact === 'target-front') {
              _camGoalPos.set(_vTo.x + dir * (2.5 + u * 0.5), _vTo.y + 0.35, 4.45 + u * 0.45);
              _camGoalLook.set(_vTo.x - dir * 0.65, _vTo.y, 0);
              camGoalFov = 50 + (1 - u) * 5;
            } else if (camPlan.impact === 'impact-close') {
              _camGoalPos.set(_vTo.x - dir * 1.2, _vTo.y + 0.5, 4.95 + u * 0.5);
              _camGoalLook.set(_vTo.x, _vTo.y, 0);
              camGoalFov = 46 + (1 - u) * 4;
            } else {
              _camGoalPos.set(_vTo.x - dir * 2.1, _vTo.y + 2.0, 5.8 + u * 0.4);
              _camGoalLook.set(_vTo.x, _vTo.y - 0.08, 0);
              camGoalFov = 44 + (1 - u) * 3;
            }
          } else if (act.phase === 'wave-sustain') {
            const rig = ensureRig(primarySlot, 'whirl', act.element);
            rig.group.visible = true;
            hasVisibleMesh = true;
            const sweepX = toPx.x + Math.sin(elapsedSec * 9.0) * 18;
            runwayToWorld(sweepX, toPx.y, rig.group.position, 0.2);
            orientHorizontalSpell(rig, dir, elapsedSec, 1.22, 1.22, 1.18);
            updateSpellRigUniforms(rig, elapsedSec, rig.preset.dissolve, 0.95, Boolean(act.surged));

            camDampLambda = 7.5;
            _camGoalPos.set(_vTo.x - dir * 1.6, _vTo.y + 0.6, 5.6);
            _camGoalLook.set(_vTo.x, _vTo.y, 0);
            camGoalFov = 45;
          } else if (act.phase === 'stage2-approach' && act.stage2Form) {
            // Stage 2 materializes ahead of the target on the runway, coils, then rockets forward!
            const startPx = {
              x: pts.stage2StartX,
              y: toPx.y,
            };
            const elapsed = Math.max(0, now - phaseStartRef.current.stage2);
            const FORM_MS = 220;
            const FLY_MS = 320;
            const rig = ensureRig(secondarySlot, act.stage2Form, act.element);
            rig.group.visible = true;
            hasVisibleMesh = true;

            if (elapsed < FORM_MS) {
              const uForm = Math.min(1, elapsed / FORM_MS);
              const coilX = startPx.x - dir * Math.sin(uForm * Math.PI) * 10;
              runwayToWorld(coilX, startPx.y, rig.group.position, 0.2);
              const sc = (0.38 + uForm * 0.78) * (act.surged ? 1.18 : 1.05);
              orientHorizontalSpell(rig, dir, elapsedSec, sc, sc, sc);
              updateSpellRigUniforms(
                rig,
                elapsedSec,
                (1 - uForm) * 0.52 + rig.preset.dissolve,
                Math.min(1, 0.4 + uForm * 0.7),
                Boolean(act.surged),
              );

              mainSigil.mesh.visible = true;
              mainSigil.mesh.position.set(rig.group.position.x - dir * 0.28, rig.group.position.y, -0.15);
              mainSigil.mesh.rotation.set(0, dir * 0.55, elapsedSec * 3.0);
              mainSigil.mesh.scale.setScalar(0.28 + uForm * 0.85);
              mainSigil.mat.color.set(rig.preset.colorMid);
              mainSigil.mat.opacity = Math.min(0.92, uForm * 1.6);
            } else {
              const uFly = Math.min(1, (elapsed - FORM_MS) / FLY_MS);
              const easeU = uFly * uFly;
              const bx = startPx.x + (toPx.x - startPx.x) * easeU;
              const by = startPx.y + (toPx.y - startPx.y) * easeU;
              runwayToWorld(bx, by, rig.group.position, 0.22);
              const sc = act.surged ? 1.26 : 1.12;
              const stretchZ = rig.archetype === 'beam' ? sc * 1.45 : sc;
              orientHorizontalSpell(rig, dir, elapsedSec, sc, sc, stretchZ);
              updateSpellRigUniforms(rig, elapsedSec, rig.preset.dissolve, 1, Boolean(act.surged));

              if (Math.random() < 0.85) {
                _vA.copy(rig.group.position);
                _vA.x -= dir * 0.35;
                _vB.set(-dir * (2.2 + Math.random() * 2.5), (Math.random() - 0.5) * 1.3, 0);
                spawnParticle(
                  _vA,
                  _vB,
                  act.surged ? '#fde047' : rig.preset.particleCore,
                  0.32,
                );
              }
            }

            // Stage 2 uses the Impact camera framing so the secondary form surges dramatically into target
            camDampLambda = 9.5;
            if (camPlan.impact === 'target-front') {
              _camGoalPos.set(_vTo.x + dir * 2.45, _vTo.y + 0.35, 4.5);
              _camGoalLook.set(rig.group.position.x, rig.group.position.y, 0);
              camGoalFov = 50;
            } else {
              _camGoalPos.set(_vTo.x - dir * 1.6, _vTo.y + 0.75, 5.4);
              _camGoalLook.set(_vTo.x - dir * 0.35, _vTo.y, 0);
              camGoalFov = 46;
            }
          } else if (act.phase === 'stage2' && act.stage2Form) {
            const impElapsed = Math.max(0, now - phaseStartRef.current.impact);
            const u = Math.min(1, impElapsed / 420);
            const rig = ensureRig(secondarySlot, act.stage2Form, act.element);
            if (u < 0.96) {
              rig.group.visible = true;
              hasVisibleMesh = true;
              runwayToWorld(toPx.x, toPx.y, rig.group.position, 0.25);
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
              shockRing.position.set(rig.group.position.x, rig.group.position.y, 0.42);
              shockRing.scale.setScalar(0.6 + easeOutExpo(u) * (act.surged ? 4.4 : 3.5));
              shockMat.color.set(act.surged ? '#fde047' : rig.preset.colorCore);
              shockMat.opacity = Math.max(0, (1 - u) * 0.96);
            }

            camDampLambda = 10.5;
            if (camPlan.impact === 'target-front') {
              _camGoalPos.set(_vTo.x + dir * (2.6 + u * 0.5), _vTo.y + 0.38, 4.5 + u * 0.45);
              _camGoalLook.set(_vTo.x - dir * 0.55, _vTo.y, 0);
              camGoalFov = 52 + (1 - u) * 5;
            } else {
              _camGoalPos.set(_vTo.x - dir * 1.35, _vTo.y + 0.55, 5.0 + u * 0.5);
              _camGoalLook.set(_vTo.x, _vTo.y, 0);
              camGoalFov = 48 + (1 - u) * 4;
            }
          }
        }
      }

      // Lock all camera positions to clean side view when cameraShotsEnabled is false
      if (!DEFAULT_SPELL_VFX_SETTINGS.cameraShotsEnabled) {
        _camGoalPos.set(0, 0, CAMERA_Z);
        _camGoalLook.set(0, 0, 0);
        camGoalFov = CAMERA_FOV;
      }

      // Smoothly damp 3D camera position, lookAt target, and FOV + micro impact trauma shake
      _camCurrentPos.x = THREE.MathUtils.damp(_camCurrentPos.x, _camGoalPos.x, camDampLambda, dt);
      _camCurrentPos.y = THREE.MathUtils.damp(_camCurrentPos.y, _camGoalPos.y, camDampLambda, dt);
      _camCurrentPos.z = THREE.MathUtils.damp(_camCurrentPos.z, _camGoalPos.z, camDampLambda, dt);
      _camCurrentLook.x = THREE.MathUtils.damp(_camCurrentLook.x, _camGoalLook.x, camDampLambda, dt);
      _camCurrentLook.y = THREE.MathUtils.damp(_camCurrentLook.y, _camGoalLook.y, camDampLambda, dt);
      _camCurrentLook.z = THREE.MathUtils.damp(_camCurrentLook.z, _camGoalLook.z, camDampLambda, dt);

      camCurrentFov = THREE.MathUtils.damp(camCurrentFov, camGoalFov, camDampLambda, dt);
      if (Math.abs(camera.fov - camCurrentFov) > 0.05) {
        camera.fov = camCurrentFov;
        camera.updateProjectionMatrix();
      }

      const shakeX = cameraShakePower > 0.004 ? (Math.random() - 0.5) * cameraShakePower : 0;
      const shakeY = cameraShakePower > 0.004 ? (Math.random() - 0.5) * cameraShakePower : 0;
      camera.position.set(_camCurrentPos.x + shakeX, _camCurrentPos.y + shakeY, _camCurrentPos.z);
      camera.lookAt(_camCurrentLook);

      if (shockRing.visible) {
        shockRing.lookAt(camera.position);
      }

      const anyParticles = updateParticles(dt, scrollDeltaWorldX);
      const isEmpty = !hasVisibleMesh && !anyParticles;

      if (isEmpty) {
        if (!wasEmpty) {
          renderer.setRenderTarget(null);
          renderer.clear(true, true, true);
          wasEmpty = true;
        }
      } else {
        wasEmpty = false;
        blitMat.uniforms.uFlash.value = hitStopFlash;

        // Pass 1: Render 3D dual-shell spells to low-res NearestFilter target with alpha 0
        renderer.setRenderTarget(renderTarget);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, true, true);
        renderer.render(scene, camera);

        // Pass 2: Quantize to 16-step retro palette + 1px ink outline + hit-stop flash onto transparent arena canvas
        renderer.setRenderTarget(null);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, true, true);
        renderer.render(blitScene, blitCam);
      }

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
      for (const s of allSlots) {
        if (s.rig) {
          scene.remove(s.rig.group);
          s.rig.dispose();
          s.rig = null;
        }
      }
      mainSigil.geo.dispose();
      mainSigil.mat.dispose();
      wallSigil0.geo.dispose();
      wallSigil0.mat.dispose();
      wallSigil1.geo.dispose();
      wallSigil1.mat.dispose();
      shockGeo.dispose();
      shockMat.dispose();
      shockGeo2.dispose();
      shockMat2.dispose();
      pGeo.dispose();
      pMat.dispose();
      blitGeo.dispose();
      blitMat.dispose();
      renderTarget.dispose();
      textures.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, [mageLRef, mageRRef, cameraRef]);

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 w-full h-full"
    />
  );
};
