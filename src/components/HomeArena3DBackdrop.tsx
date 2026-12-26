import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ARENA_3D_CAST_Y,
  ARENA_3D_GROUND_Y,
  createArena3DStage,
  createWizard3DModel,
  updateWizard3DAnimation,
} from '../engine/arena3dWorld';
import {
  BLIT_FRAGMENT_SHADER,
  BLIT_VERTEX_SHADER,
  DEFAULT_SPELL_VFX_SETTINGS,
  detectSoftwareWebGL,
} from '../engine/spellStudioVfx';
import type { WizardReactionState } from '../engine/types';
import { HomePixelBackdrop } from './PixelArenaBackdrop';

const PIXEL_HEIGHT = DEFAULT_SPELL_VFX_SETTINGS.pixelHeight;
const PALETTE_STEPS = DEFAULT_SPELL_VFX_SETTINGS.paletteSteps;
const TOUR_DURATION_SEC = 64; // Slow, stately full 360° cinematic pan duration

const IDLE_REACTION: WizardReactionState = { kind: 'idle', seq: 0, intensity: 'normal' };
const EMPTY_STATUSES: [] = [];

// Pre-allocated scratch vectors outside render loop (zero GC churn)
const _camGoalPos = new THREE.Vector3(0, 1.55, 13.8);
const _camGoalLook = new THREE.Vector3(0, 0.25, -1.2);
const _camOffset = new THREE.Vector3();
const _camCurrentPos = new THREE.Vector3(0, 1.55, 13.8);
const _camCurrentLook = new THREE.Vector3(0, 0.25, -1.2);

// Seamless closed-loop 3D camera tour: front courtyard -> around Crimson Mage flank ->
// behind Crimson Mage's back -> elevated rear courtyard sweep -> high overhead bird's-eye ->
// behind Cobalt Mage's back -> Cobalt Mage flank -> sunlit diagonal return.
const HOME_CAM_POS_CURVE = new THREE.CatmullRomCurve3(
  [
    new THREE.Vector3(0.0, 1.75, 14.8), // 1. Grand front courtyard establishing view
    new THREE.Vector3(-11.0, 1.85, 6.2), // 2. Low sweeping arc past Crimson Mage's front flank
    new THREE.Vector3(-10.4, 2.95, -6.2), // 3. Over-the-shoulder behind Crimson Mage's back
    new THREE.Vector3(-1.5, 4.95, -11.4), // 4. Elevated panorama behind both duelists looking back at South Castle
    new THREE.Vector3(2.0, 10.6, -2.4), // 5. Slow overhead bird's-eye glide above duel medallion
    new THREE.Vector3(10.4, 2.95, -6.2), // 6. Over-the-shoulder behind Cobalt Mage's back
    new THREE.Vector3(11.0, 1.85, 6.2), // 7. Low sweeping arc past Cobalt Mage's front flank
    new THREE.Vector3(6.0, 3.35, 13.4), // 8. Elevated south-east castle & courtyard return
  ],
  true,
  'centripetal',
);

const HOME_CAM_LOOK_CURVE = new THREE.CatmullRomCurve3(
  [
    new THREE.Vector3(0.0, ARENA_3D_CAST_Y + 0.24, -1.0),
    new THREE.Vector3(0.35, ARENA_3D_CAST_Y + 0.12, -0.2),
    new THREE.Vector3(1.1, ARENA_3D_CAST_Y + 0.08, 0.2),
    new THREE.Vector3(0.0, ARENA_3D_CAST_Y - 0.12, 0.5),
    new THREE.Vector3(0.0, ARENA_3D_CAST_Y - 0.45, 0.0),
    new THREE.Vector3(-1.1, ARENA_3D_CAST_Y + 0.08, 0.2),
    new THREE.Vector3(-0.35, ARENA_3D_CAST_Y + 0.12, -0.2),
    new THREE.Vector3(-0.5, ARENA_3D_CAST_Y + 0.26, -1.6),
  ],
  true,
  'centripetal',
);

/**
 * Full-bleed live 3D pixel-art castle arena backdrop for the Home Screen.
 * Renders the exact same 3D courtyard, castle battlements, drifting clouds,
 * circling birds, and standing P1/P2 3D wizards seen in battle, with a slow
 * continuous 360° cinematic camera pan around both characters and the arena.
 */
export const HomeArena3DBackdrop: React.FC = () => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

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
      setWebglFailed(true);
      return;
    }

    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor('#b8e2f8', 1);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.imageRendering = 'pixelated';
    host.replaceChildren(renderer.domElement);

    let contextLost = false;
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      setWebglFailed(true);
    };
    const handleContextRestored = () => {
      contextLost = false;
      setWebglFailed(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.25, 160);

    // Full 360-degree 3D Pixel-Art Arena Courtyard + Standing P1 (Crimson) & P2 (Cobalt) 3D Wizards
    const stage = createArena3DStage(scene, renderer, isSoftwareGl);
    const wiz0 = createWizard3DModel(0);
    const wiz1 = createWizard3DModel(1);
    scene.add(wiz0.root, wiz1.root);

    // Offscreen low-res NearestFilter RenderTarget + Depth Texture for crisp 1-texel retro outlines
    const useDepthOutline = renderer.capabilities.isWebGL2;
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

    // 1x1 dummy texture for unused tVividMask sampler uniform in shared BLIT_FRAGMENT_SHADER
    const dummyMaskTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
    dummyMaskTex.needsUpdate = true;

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
        tVividMask: { value: dummyMaskTex },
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

    let viewW = Math.max(320, host.clientWidth || window.innerWidth);
    let viewH = Math.max(200, host.clientHeight || window.innerHeight);

    const resize = () => {
      viewW = Math.max(320, host.clientWidth || window.innerWidth);
      viewH = Math.max(200, host.clientHeight || window.innerHeight);
      const aspect = viewW / viewH;

      camera.aspect = aspect;
      camera.updateProjectionMatrix();

      const minDim = isSoftwareGl ? 168 : PIXEL_HEIGHT;
      const nextH = aspect >= 1 ? minDim : Math.min(420, Math.round(minDim / Math.max(0.4, aspect)));
      const nextW = Math.max(160, Math.round(nextH * aspect));

      if (nextW !== rtWidth || nextH !== rtHeight) {
        rtWidth = nextW;
        rtHeight = nextH;
        renderTarget.dispose();
        renderDepthTex?.dispose();
        const created = createOffscreenTarget(rtWidth, rtHeight);
        renderTarget = created.rt;
        renderDepthTex = created.depthTex;
        blitMat.uniforms.tDiffuse.value = renderTarget.texture;
        blitMat.uniforms.tDepth.value = renderDepthTex;
        blitMat.uniforms.uTexelSize.value.set(1 / rtWidth, 1 / rtHeight);
      }

      blitMat.uniforms.uAspect.value = aspect;
      renderer.setSize(rtWidth, rtHeight, false);
    };

    let fsResizeTimer = 0;
    const handleFullscreenResize = () => {
      resize();
      window.clearTimeout(fsResizeTimer);
      fsResizeTimer = window.setTimeout(resize, 120);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    window.addEventListener('resize', resize);
    window.visualViewport?.addEventListener('resize', resize);
    document.addEventListener('fullscreenchange', handleFullscreenResize);
    document.addEventListener('webkitfullscreenchange', handleFullscreenResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const computeHomeCameraTarget = (t: number) => {
      const aspect = viewW / Math.max(1, viewH);
      const isPortrait = aspect < 1.0;
      const isMobileLandscape = aspect >= 1.25 && viewH <= 540;

      // Continuous constant-speed loop along our 360° closed spline around both characters & overhead
      const u = prefersReducedMotion ? 0 : (t / TOUR_DURATION_SEC) % 1;
      HOME_CAM_POS_CURVE.getPointAt(u, _camGoalPos);
      HOME_CAM_LOOK_CURVE.getPointAt(u, _camGoalLook);

      let zoomOutMult = 1.08;
      let targetFov = 45;

      if (isPortrait) {
        // Preserve wide horizontal framing on tall portrait & fullscreen phone screens so both wizards stay fully visible
        const clampedAspect = Math.max(0.38, aspect);
        const narrowFactor = THREE.MathUtils.clamp((1.0 - clampedAspect) / 0.58, 0, 1);
        const targetHorizHalfTan = 0.365 + (1 - narrowFactor) * 0.14;
        const portraitVertFov = THREE.MathUtils.radToDeg(
          2 * Math.atan(targetHorizHalfTan / clampedAspect),
        );
        targetFov = THREE.MathUtils.clamp(portraitVertFov, 52, 77);
        zoomOutMult = 1.28 + narrowFactor * 0.36;
      } else if (isMobileLandscape) {
        zoomOutMult = 1.24;
        targetFov = 48;
      } else if (aspect < 1.55) {
        const sqFactor = THREE.MathUtils.clamp((1.55 - aspect) / 0.55, 0, 1);
        zoomOutMult = 1.08 + sqFactor * 0.22;
        targetFov = 45 + sqFactor * 8;
      }

      if (zoomOutMult > 1.001) {
        _camOffset.subVectors(_camGoalPos, _camGoalLook).multiplyScalar(zoomOutMult);
        _camGoalPos.copy(_camGoalLook).add(_camOffset);
      }

      // Keep zoomed-out camera comfortably above the stone floor and strictly inside the 360° castle courtyard walls
      _camGoalPos.x = THREE.MathUtils.clamp(_camGoalPos.x, -16.4, 16.4);
      _camGoalPos.z = THREE.MathUtils.clamp(_camGoalPos.z, -16.8, 23.2);
      if (_camGoalPos.y < ARENA_3D_GROUND_Y + 0.95) {
        _camGoalPos.y = ARENA_3D_GROUND_Y + 0.95;
      }

      return targetFov;
    };

    // Snap initial camera position immediately so frame 0 is perfectly framed
    const initFov = computeHomeCameraTarget(0);
    camera.fov = initFov;
    camera.updateProjectionMatrix();
    _camCurrentPos.copy(_camGoalPos);
    _camCurrentLook.copy(_camGoalLook);
    camera.position.copy(_camCurrentPos);
    camera.lookAt(_camCurrentLook);

    let disposed = false;
    let rafId = 0;
    let timerId = 0;
    let lastNow = performance.now();
    let elapsedSec = 0;

    const afterDraw = (cb: () => void) => {
      if (disposed) return;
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
            timerId = window.setTimeout(poll, 8);
          } else {
            if (sync) gl.deleteSync(sync);
            timerId = window.setTimeout(cb, 80);
          }
        };
        timerId = window.setTimeout(poll, 8);
      } else {
        timerId = window.setTimeout(cb, 120);
      }
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      if (!contextLost && document.visibilityState !== 'hidden') {
        elapsedSec += dt;

        // Animate drifting clouds, circling birds, sunlit castle sky, and both idle 3D wizards
        stage.update(elapsedSec, dt, 'day');

        updateWizard3DAnimation(wiz0, elapsedSec, {
          isCasting: false,
          isHit: false,
          reaction: IDLE_REACTION,
          statuses: EMPTY_STATUSES,
          pendingStunSec: 0,
          recoilWorldX: 0,
        });
        updateWizard3DAnimation(wiz1, elapsedSec + 1.15, {
          isCasting: false,
          isHit: false,
          reaction: IDLE_REACTION,
          statuses: EMPTY_STATUSES,
          pendingStunSec: 0,
          recoilWorldX: 0,
        });

        const targetFov = computeHomeCameraTarget(elapsedSec);
        const camDamp = 3.2;
        _camCurrentPos.x = THREE.MathUtils.damp(_camCurrentPos.x, _camGoalPos.x, camDamp, dt);
        _camCurrentPos.y = THREE.MathUtils.damp(_camCurrentPos.y, _camGoalPos.y, camDamp, dt);
        _camCurrentPos.z = THREE.MathUtils.damp(_camCurrentPos.z, _camGoalPos.z, camDamp, dt);
        _camCurrentLook.x = THREE.MathUtils.damp(_camCurrentLook.x, _camGoalLook.x, camDamp, dt);
        _camCurrentLook.y = THREE.MathUtils.damp(_camCurrentLook.y, _camGoalLook.y, camDamp, dt);
        _camCurrentLook.z = THREE.MathUtils.damp(_camCurrentLook.z, _camGoalLook.z, camDamp, dt);

        if (Math.abs(camera.fov - targetFov) > 0.02) {
          camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 4.0, dt);
          camera.updateProjectionMatrix();
        }
        camera.position.copy(_camCurrentPos);
        camera.lookAt(_camCurrentLook);

        // Pass 1: Render 3D arena + wizards to low-res NearestFilter pixel target
        renderer.setRenderTarget(renderTarget);
        renderer.clear();
        renderer.render(scene, camera);

        // Pass 2: Blit with crisp 1-texel retro ink outlines & palette quantization
        renderer.setRenderTarget(null);
        renderer.render(blitScene, blitCam);
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      window.clearTimeout(fsResizeTimer);
      ro.disconnect();
      window.removeEventListener('resize', resize);
      window.visualViewport?.removeEventListener('resize', resize);
      document.removeEventListener('fullscreenchange', handleFullscreenResize);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      stage.dispose();
      wiz0.dispose();
      wiz1.dispose();
      renderTarget.dispose();
      renderDepthTex?.dispose();
      dummyMaskTex.dispose();
      blitGeo.dispose();
      blitMat.dispose();
      renderer.dispose();
      host.replaceChildren();
    };
  }, []);

  if (webglFailed) {
    return <HomePixelBackdrop />;
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-[#b8e2f8]"
    >
      <div ref={mountRef} className="w-full h-full" />
      {/* Subtle light atmospheric vignette to keep foreground title & pixel menu crisp without hiding the 3D arena */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 68% 62% at 50% 48%, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0.02) 60%, rgba(15,23,42,0.14) 100%)',
        }}
      />
    </div>
  );
};
