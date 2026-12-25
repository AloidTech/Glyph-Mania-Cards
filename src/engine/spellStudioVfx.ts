import * as THREE from 'three';
import type { ElementId, FormKey, Stroke } from './types';

export type SpellArchetype = 'orb' | 'beam' | 'crescent' | 'vortex';
export type SpellNoiseKind = 'flames' | 'voronoi' | 'swirl';

export interface SpellEffectPreset {
  noise: SpellNoiseKind;
  colorCore: string;
  colorMid: string;
  colorEdge: string;
  scrollX: number;
  scrollY: number;
  volatility: number;
  glow: number;
  fresnel: number;
  dissolve: number;
  particleCore: string;
  particleMid: string;
}

export interface SpellModelRecipe {
  archetype: SpellArchetype;
  radius: number;
  length: number;
  taper: number;
  twist: number;
  motion: 'wave' | 'drill' | 'beam' | 'orb';
}

export type ActivationCameraPreset = 'over-shoulder' | 'low-hero' | 'tight-arc';
export type LaunchCameraPreset = 'side-view' | 'low-side-sweep' | 'chase-follow';
export type ImpactCameraPreset = 'target-front' | 'impact-close' | 'high-angle-crash';

export interface CastCameraPlan {
  activation: ActivationCameraPreset;
  launch: LaunchCameraPreset;
  impact: ImpactCameraPreset;
}

export interface SpellVfxRenderSettings {
  pixelHeight: number;
  paletteSteps: number;
  outlineEnabled: boolean;
  cameraShotsEnabled: boolean;
}

export const DEFAULT_SPELL_VFX_SETTINGS: SpellVfxRenderSettings = {
  pixelHeight: 228,
  paletteSteps: 20,
  outlineEnabled: true,
  cameraShotsEnabled: true,
};

const ACTIVATION_CAMERA_POOL: readonly ActivationCameraPreset[] = [
  'over-shoulder',
  'low-hero',
  'tight-arc',
];
const LAUNCH_CAMERA_POOL: readonly LaunchCameraPreset[] = [
  'side-view',
  'low-side-sweep',
  'chase-follow',
];
const IMPACT_CAMERA_POOL: readonly ImpactCameraPreset[] = [
  'target-front',
  'impact-close',
  'high-angle-crash',
];

export function pickRandomCastCameraPlan(): CastCameraPlan {
  return {
    activation:
      ACTIVATION_CAMERA_POOL[Math.floor(Math.random() * ACTIVATION_CAMERA_POOL.length)],
    launch: LAUNCH_CAMERA_POOL[Math.floor(Math.random() * LAUNCH_CAMERA_POOL.length)],
    impact: IMPACT_CAMERA_POOL[Math.floor(Math.random() * IMPACT_CAMERA_POOL.length)],
  };
}

/**
 * High-contrast elemental shader recipes ported from Spell Studio (3D Pixel VFX Pipeline)
 * and tuned so every element reads vividly against Glyph Mania's bright retro arena.
 */
export const SPELL_ELEMENT_PRESETS: Record<ElementId, SpellEffectPreset> = {
  FIRE: {
    noise: 'flames',
    colorCore: '#fff7b2',
    colorMid: '#ff6a00',
    colorEdge: '#b91c1c',
    scrollX: 0.12,
    scrollY: -2.4,
    volatility: 0.44,
    glow: 1.24,
    fresnel: 1.9,
    dissolve: 0.14,
    particleCore: '#fef08a',
    particleMid: '#f97316',
  },
  WATER: {
    noise: 'voronoi',
    colorCore: '#e0f9ff',
    colorMid: '#0ea5e9',
    colorEdge: '#1e3a8a',
    scrollX: 0.25,
    scrollY: -1.65,
    volatility: 0.34,
    glow: 1.2,
    fresnel: 2.1,
    dissolve: 0.12,
    particleCore: '#e0f2fe',
    particleMid: '#38bdf8',
  },
  EARTH: {
    noise: 'voronoi',
    colorCore: '#fde68a',
    colorMid: '#d97706',
    colorEdge: '#6b3410',
    scrollX: -0.08,
    scrollY: -1.1,
    volatility: 0.56,
    glow: 1.15,
    fresnel: 1.65,
    dissolve: 0.1,
    particleCore: '#fef3c7',
    particleMid: '#b45309',
  },
  AIR: {
    noise: 'swirl',
    colorCore: '#f0fdfa',
    colorMid: '#06b6d4',
    colorEdge: '#0f766e',
    scrollX: 0.85,
    scrollY: -2.05,
    volatility: 0.48,
    glow: 1.18,
    fresnel: 2.25,
    dissolve: 0.16,
    particleCore: '#f8fafc',
    particleMid: '#22d3ee',
  },
};

export const FORM_MODEL_RECIPES: Record<FormKey | 'base', SpellModelRecipe> = {
  base: {
    archetype: 'crescent',
    radius: 0.94,
    length: 1.62,
    taper: 0.25,
    twist: 0.38,
    motion: 'wave',
  },
  dash: {
    archetype: 'crescent',
    radius: 1.04,
    length: 1.82,
    taper: 0.24,
    twist: 0.45,
    motion: 'wave',
  },
  condense: {
    archetype: 'beam',
    radius: 0.58,
    length: 3.45,
    taper: 0.08,
    twist: 2.35,
    motion: 'beam',
  },
  whirl: {
    archetype: 'beam',
    radius: 0.78,
    length: 3.45,
    taper: 0.14,
    twist: 5.2,
    motion: 'drill',
  },
  compress: {
    archetype: 'orb',
    radius: 0.98,
    length: 1.35,
    taper: 0.5,
    twist: 0.0,
    motion: 'orb',
  },
};

/**
 * Spell Studio Dual-Shell Vertex Shader:
 * Displaces vertices along surface normals using scrolling procedural noise
 * (0.35x for inner core shell, 1.0x for turbulent outer aura shell).
 */
export const SPELL_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform sampler2D uMap;
  uniform vec2 uScroll;
  uniform float uDisplace;
  uniform float uIsCore;
  uniform float uUvScaleY;

  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;

  void main() {
    vUv = vec2(uv.x, uv.y * uUvScaleY);
    vec2 sUv = vUv + uScroll * uTime;
    float n = texture2D(uMap, sUv).r;
    float disp = uIsCore > 0.5 ? uDisplace * 0.35 : uDisplace;
    vec3 pos = position + normal * (n - 0.5) * disp;
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

/**
 * Spell Studio Dual-Shell Fragment Shader:
 * Dual counter-scrolling noise layers + Fresnel rim + smoothstep dissolve with
 * incandescent hot edge + 3-stop energy gradient (Edge -> Mid -> Core) + optional Surge gold boost.
 */
export const SPELL_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform sampler2D uMap;
  uniform vec3 uColorCore;
  uniform vec3 uColorMid;
  uniform vec3 uColorEdge;
  uniform vec2 uScroll;
  uniform float uGlow;
  uniform float uFresnel;
  uniform float uDissolve;
  uniform float uIsCore;
  uniform float uOpacity;
  uniform float uSurge;

  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;

  void main() {
    vec2 uv1 = vUv + uScroll * uTime;
    vec2 uv2 = vUv * 1.6 - uScroll * vec2(-0.55, 0.7) * uTime;
    float n1 = texture2D(uMap, uv1).r;
    float n2 = texture2D(uMap, uv2).r;
    float energy = clamp(n1 * 0.65 + n2 * 0.55, 0.0, 1.0);

    float ndotv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
    float fresnel = pow(1.0 - clamp(ndotv, 0.0, 1.0), max(0.5, uFresnel));
    float combined = clamp(energy * 0.85 + fresnel * 0.62, 0.0, 1.0);

    vec3 edgeCol = mix(uColorEdge, vec3(0.92, 0.35, 0.05), uSurge * 0.45);
    vec3 midCol = mix(uColorMid, vec3(0.99, 0.78, 0.12), uSurge * 0.55);
    vec3 coreCol = mix(uColorCore, vec3(1.0, 0.99, 0.88), uSurge * 0.65);

    if (uIsCore > 0.5) {
      // Solid opaque incandescent inner core: completely blocks the background & clash rays behind it!
      float coreFade = 1.0 - smoothstep(0.56, 0.94, uDissolve);
      if (coreFade * uOpacity < 0.05) discard;
      vec3 coreGrad = mix(edgeCol, midCol, smoothstep(0.08, 0.52, combined));
      coreGrad = mix(coreGrad, coreCol, smoothstep(0.36, 0.84, combined));
      vec3 col = mix(coreGrad, coreCol, 0.35) * (uGlow * 1.06);
      gl_FragColor = vec4(col, clamp(coreFade * uOpacity, 0.0, 1.0));
    } else {
      // Crisp, opaque turbulent outer energy shell (hard pixel cutout — zero ghostly translucency)
      float alpha = smoothstep(uDissolve, uDissolve + 0.09, combined);
      if (alpha < 0.35) discard;
      float solidAlpha = smoothstep(0.35, 0.58, alpha);
      float edgeHot =
        smoothstep(uDissolve + 0.22, uDissolve + 0.04, combined) * step(0.02, uDissolve);
      vec3 col = mix(edgeCol, midCol, smoothstep(0.16, 0.62, combined));
      col = mix(col, coreCol, clamp(smoothstep(0.58, 0.92, combined) + edgeHot * 0.75, 0.0, 1.0));
      col *= uGlow * (0.9 + fresnel * 0.68);
      gl_FragColor = vec4(col, solidAlpha * uOpacity);
    }
  }
`;

/**
 * Outer-silhouette-only inverted-hull ink shader for volumetric spells (orb, beam, vortex).
 * Renders behind the spell with NO internal dissolve-hole discards so spells get a crisp
 * outer retro pixel border without outlining noise holes inside the spell.
 */
export const SPELL_OUTLINE_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform sampler2D uMap;
  uniform vec2 uScroll;
  uniform float uDisplace;
  uniform float uOutlineWidth;
  uniform float uUvScaleY;
  uniform float uZNormalScale;

  void main() {
    vec2 sUv = vec2(uv.x, uv.y * uUvScaleY) + uScroll * uTime;
    float n = texture2D(uMap, sUv).r;
    vec3 scaledN = vec3(normal.x, normal.y, normal.z * uZNormalScale);
    vec3 pos = position + scaledN * ((n - 0.5) * uDisplace + uOutlineWidth);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

export const SPELL_OUTLINE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform float uDissolve;

  void main() {
    float fade = (1.0 - smoothstep(0.32, 0.78, uDissolve)) * uOpacity;
    if (fade < 0.05) discard;
    gl_FragColor = vec4(0.08, 0.07, 0.11, fade * 0.94);
  }
`;

/**
 * Full-screen Radial Clash Light-Rays Shader:
 * Draws erratic multi-layer starburst rays of light across the ENTIRE scene
 * (sky, ground, pillars, wizards) while spells, portals, shockwaves, and clash particles
 * render cleanly on top via higher renderOrder! Colors are pulled exclusively from the
 * two clashing spells' color palettes and reshuffled on every clash beat.
 */
export const CLASH_RAYS_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.9999, 1.0);
  }
`;

export const CLASH_RAYS_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uBeatSeed;
  uniform float uAspect;
  uniform vec2 uCenter;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform vec3 uColorC;
  uniform vec3 uColorD;

  varying vec2 vUv;

  float hash1(float n) {
    return fract(sin(n * 127.1 + 311.7) * 43758.5453123);
  }

  void main() {
    if (uIntensity < 0.01) discard;

    vec2 delta = vUv - uCenter;
    delta.x *= max(0.35, uAspect);
    float dist = length(delta);
    float angle = atan(delta.y, delta.x);

    // Fewer, slimmer radial light flashes snapping crisply per clash beat
    float rot1 = uBeatSeed * 3.7 + uTime * 0.42;
    float rot2 = -uBeatSeed * 5.9 - uTime * 0.72;

    float a1 = angle + rot1;
    float a2 = angle + rot2;

    // Layer 1: Sparse slim primary light shafts (7 angular slots, ~45% lit per beat)
    float sector1 = floor((a1 + 3.14159265) / 6.2831853 * 7.0);
    float rand1 = hash1(sector1 + uBeatSeed * 13.7);
    float wave1 = sin(a1 * 7.0 + rand1 * 1.9) * 0.5 + 0.5;
    float primaryRay = smoothstep(0.90, 0.975, wave1) * step(0.52, rand1);

    // Layer 2: Razor-thin secondary flash needles (13 angular slots, ~35% lit per beat)
    float sector2 = floor((a2 + 3.14159265) / 6.2831853 * 13.0);
    float rand2 = hash1(sector2 + uBeatSeed * 27.3);
    float wave2 = sin(a2 * 13.0 + rand2 * 2.7) * 0.5 + 0.5;
    float needleRay = smoothstep(0.945, 0.992, wave2) * step(0.62, rand2);

    // Taper outer ends gently while keeping a tight spark glare right at the clash core
    float radialFade = smoothstep(1.35, 0.14, dist);
    float centerFlare = smoothstep(0.19, 0.0, dist);
    float streakPulse = 0.90 + 0.10 * sin(dist * 14.0 - uTime * 18.0 + uBeatSeed * 4.0);

    float rayMask = clamp(
      primaryRay * (0.78 * radialFade + 0.22) +
      needleRay * (0.86 * radialFade + 0.14) +
      centerFlare * 0.58,
      0.0,
      1.0
    );

    float outAlpha = rayMask * clamp(uIntensity, 0.0, 0.86);
    if (outAlpha < 0.025) discard;

    // Color only the slim flashes from the two clashing spells' palettes
    vec3 col = mix(uColorB, uColorC, step(0.5, rand1));
    col = mix(col, uColorA, clamp(needleRay * 0.55, 0.0, 1.0));
    col = mix(col, uColorD * 1.15, clamp(needleRay * 0.65 + centerFlare * 0.85, 0.0, 1.0));
    col *= streakPulse;

    gl_FragColor = vec4(col, outAlpha);
  }
`;

/**
 * Spell Studio Pixelation + Palette Quantization + Hit-Stop Flash Blit Pass
 * adapted with alpha transparency and 1-texel retro pixel-art ink outlining so
 * 3D spells integrate seamlessly over Glyph Mania's light pixel arena.
 */
export const BLIT_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const BLIT_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D tDepth;
  uniform sampler2D tVividMask;
  uniform vec2 uTexelSize;
  uniform float uPaletteSteps;
  uniform float uFlash;
  uniform float uSlowMo;
  uniform float uUseVividMask;
  uniform vec2 uSpellScreenUv;
  uniform float uAspect;
  uniform float uRippleProgress;
  uniform float uRippleStrength;
  uniform float uUseDepthOutline;
  uniform float uOutlineStrength;
  uniform float uCameraNear;
  uniform float uCameraFar;

  varying vec2 vUv;

  vec3 linearToSRGB(vec3 c) {
    vec3 clamped = clamp(c, 0.0, 1.0);
    vec3 lo = clamped * 12.92;
    vec3 hi = 1.055 * pow(clamped, vec3(1.0 / 2.4)) - 0.055;
    return mix(lo, hi, step(vec3(0.0031308), clamped));
  }

  float linearizeDepth(float z) {
    float ndc = z * 2.0 - 1.0;
    return (2.0 * uCameraNear * uCameraFar) / max(0.0001, uCameraFar + uCameraNear - ndc * (uCameraFar - uCameraNear));
  }

  void main() {
    float slow = clamp(uSlowMo, 0.0, 1.0);
    float rippleAmp = clamp(uRippleStrength, 0.0, 1.0);

    // Aspect-corrected radial coordinates centered directly on the incoming spell's screen position
    vec2 toUv = vUv - uSpellScreenUv;
    vec2 toUvCorr = vec2(toUv.x * max(0.4, uAspect), toUv.y);
    float distFromSpell = length(toUvCorr);
    vec2 dirFromSpell = length(toUv) > 0.0005 ? normalize(toUv) : vec2(0.0);

    // Blur-style dual-crest shockwave ripple distortion radiating from the incoming spell
    float waveEnv = 0.0;
    float echoEnv = 0.0;
    float totalWave = 0.0;
    vec2 sampleUv = vUv;

    if (rippleAmp > 0.005) {
      float waveDelta = distFromSpell - uRippleProgress;
      waveEnv = exp(-(waveDelta * waveDelta) / 0.0085) * rippleAmp;
      float echoDelta = distFromSpell - (uRippleProgress - 0.14);
      echoEnv = exp(-(echoDelta * echoDelta) / 0.0042) * rippleAmp * 0.48;
      totalWave = waveEnv + echoEnv;
      sampleUv = clamp(vUv - dirFromSpell * totalWave * 0.038, 0.001, 0.999);
    }

    // Crisp RGB chromatic split along the shockwave crest + subtle peripheral parry-focus split
    float edgeMask = smoothstep(0.36, 1.18, distFromSpell);
    float chromaShift = totalWave * 0.017 + slow * edgeMask * 0.0036;
    vec3 linCol;
    if (chromaShift > 0.0004) {
      float r = texture2D(tDiffuse, clamp(sampleUv + dirFromSpell * chromaShift, 0.001, 0.999)).r;
      float g = texture2D(tDiffuse, sampleUv).g;
      float b = texture2D(tDiffuse, clamp(sampleUv - dirFromSpell * chromaShift, 0.001, 0.999)).b;
      linCol = vec3(r, g, b);
    } else {
      linCol = texture2D(tDiffuse, sampleUv).rgb;
    }

    // Subtle Blur-inspired peripheral radial speed-blur tunnel pull during entry punch & parry hold
    float edgePull = edgeMask * (rippleAmp * 0.62 + slow * 0.24);
    if (edgePull > 0.025) {
      vec2 pullStep = dirFromSpell * edgePull * 0.015;
      vec3 tap1 = texture2D(tDiffuse, clamp(sampleUv - pullStep, 0.001, 0.999)).rgb;
      vec3 tap2 = texture2D(tDiffuse, clamp(sampleUv - pullStep * 2.0, 0.001, 0.999)).rgb;
      linCol = mix(linCol, linCol * 0.52 + tap1 * 0.30 + tap2 * 0.18, clamp(edgePull * 0.68, 0.0, 0.58));
    }

    vec3 col = linearToSRGB(linCol);

    if (uPaletteSteps > 1.0) {
      col = floor(col * uPaletteSteps + 0.5) / uPaletteSteps;
    }

    // Crisp 1-texel retro pixel-art ink outline around 3D silhouettes (warps cleanly with ripple, fades behind clash rays)
    if (uUseDepthOutline > 0.5 && uOutlineStrength > 0.04) {
      float dC = linearizeDepth(texture2D(tDepth, sampleUv).r);
      if (dC < uCameraFar * 0.55) {
        float dL = linearizeDepth(texture2D(tDepth, sampleUv + vec2(-uTexelSize.x, 0.0)).r);
        float dR = linearizeDepth(texture2D(tDepth, sampleUv + vec2(uTexelSize.x, 0.0)).r);
        float dU = linearizeDepth(texture2D(tDepth, sampleUv + vec2(0.0, uTexelSize.y)).r);
        float dD = linearizeDepth(texture2D(tDepth, sampleUv + vec2(0.0, -uTexelSize.y)).r);
        float maxDiff = max(max(dL - dC, dR - dC), max(dU - dC, dD - dC));
        float threshold = max(0.42, dC * 0.065);
        if (maxDiff > threshold) {
          col = mix(col, vec3(0.08, 0.07, 0.10), 0.78 * clamp(uOutlineStrength, 0.0, 1.0));
        }
      }
    }

    // Selective Time-Freeze Parry Grade:
    // Monochrome silver-slate world sweeps outward directly behind the expanding ripple wave while
    // the incoming spell, casting magic circle & elemental sparks stay blazing in vivid full color!
    if (slow > 0.01) {
      float sweepFront = rippleAmp > 0.015
        ? 1.0 - smoothstep(uRippleProgress - 0.06, uRippleProgress + 0.08, distFromSpell)
        : 1.0;
      float freezeFactor = slow * clamp(sweepFront, 0.0, 1.0);

      float vividMask = 0.0;
      if (uUseVividMask > 0.5) {
        float mC = texture2D(tVividMask, sampleUv).a;
        float mL = texture2D(tVividMask, sampleUv + vec2(-uTexelSize.x, 0.0)).a;
        float mR = texture2D(tVividMask, sampleUv + vec2(uTexelSize.x, 0.0)).a;
        float mU = texture2D(tVividMask, sampleUv + vec2(0.0, uTexelSize.y)).a;
        float mD = texture2D(tVividMask, sampleUv + vec2(0.0, -uTexelSize.y)).a;
        vividMask = clamp(max(mC, max(max(mL, mR), max(mU, mD)) * 0.88), 0.0, 1.0);
      }

      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      float contrastLuma = clamp((luma - 0.46) * 1.24 + 0.44, 0.0, 1.0);
      vec3 monoWorld = vec3(contrastLuma) * vec3(0.92, 0.96, 1.03);
      vec3 vividPop = clamp(mix(vec3(luma), col, 1.22) * 1.05, 0.0, 1.0);

      col = mix(col, monoWorld, freezeFactor * (1.0 - vividMask) * 0.96);
      col = mix(col, vividPop, vividMask * freezeFactor * 0.68);

      // Dramatic cool-ink parry vignette around outer frame (never dims the vivid incoming spell)
      vec2 centered = (vUv - 0.5) * 2.0;
      float vig = smoothstep(0.56, 1.34, length(centered * vec2(0.92, 1.06)));
      col = mix(col, vec3(0.05, 0.07, 0.11), vig * freezeFactor * (1.0 - vividMask * 0.85) * 0.48);

      // Bright silver-cyan refraction glint along the Blur shockwave ripple crest
      if (totalWave > 0.01) {
        vec3 crestCol = mix(vec3(0.90, 0.96, 1.0), vec3(1.0, 0.95, 0.84), 0.25);
        col = mix(col, crestCol, clamp(waveEnv * 0.48 + echoEnv * 0.24, 0.0, 0.56));
      }
    }

    float flash = clamp(uFlash, 0.0, 1.0);
    col = mix(col, vec3(1.0) - col * 0.14 + vec3(0.28), flash * 0.72);

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

/** Deterministic hash helper for seamless toroidal procedural pixel noise. */
function hash2(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function periodicValueNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2(ix, iy, period, seed);
  const b = hash2(ix + 1, iy, period, seed);
  const c = hash2(ix, iy + 1, period, seed);
  const d = hash2(ix + 1, iy + 1, period, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function periodicFbm(u: number, v: number, basePeriod: number, seed: number): number {
  let sum = 0;
  let amp = 0.55;
  let freq = basePeriod;
  let norm = 0;
  for (let oct = 0; oct < 4; oct++) {
    sum += periodicValueNoise(u, v, freq, seed + oct * 19) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function createNoiseDataTexture(kind: SpellNoiseKind, size = 64): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);

  // Pre-generate seamless Voronoi feature points for cellular crackle / water caustics
  const cellCount = 6;
  const pts: Array<{ x: number; y: number }> = [];
  if (kind === 'voronoi') {
    for (let cy = 0; cy < cellCount; cy++) {
      for (let cx = 0; cx < cellCount; cx++) {
        pts.push({
          x: cx + 0.15 + hash2(cx, cy, cellCount, 11) * 0.7,
          y: cy + 0.15 + hash2(cx, cy, cellCount, 37) * 0.7,
        });
      }
    }
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let val = 0.5;

      if (kind === 'flames') {
        const warp = periodicFbm(u, v, 4, 3) * 0.22;
        const n1 = periodicFbm((u + warp) % 1, v, 6, 7);
        const n2 = periodicFbm(u, (v * 2) % 1, 8, 21);
        const streaks = Math.pow(Math.max(0, n1 * 0.7 + n2 * 0.45), 1.25);
        val = Math.min(1, Math.max(0, streaks * 1.15));
      } else if (kind === 'voronoi') {
        const gx = u * cellCount;
        const gy = v * cellCount;
        const icx = Math.floor(gx);
        const icy = Math.floor(gy);
        let d1 = 9;
        let d2 = 9;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const nx = ((icx + ox) % cellCount + cellCount) % cellCount;
            const ny = ((icy + oy) % cellCount + cellCount) % cellCount;
            const p = pts[ny * cellCount + nx];
            const px = p.x + (icx + ox - nx);
            const py = p.y + (icy + oy - ny);
            const dist = Math.hypot(gx - px, gy - py);
            if (dist < d1) {
              d2 = d1;
              d1 = dist;
            } else if (dist < d2) {
              d2 = dist;
            }
          }
        }
        // Bright crisp crystalline ridges + cellular interior glow
        const ridge = 1 - Math.min(1, (d2 - d1) * 2.2);
        const caustic = Math.pow(Math.min(1, d1 * 1.15), 1.2);
        val = Math.min(1, Math.max(0, ridge * 0.65 + caustic * 0.5));
      } else {
        // Swirl: diagonal helical wind ribbons
        const su = (u + v * 0.75) % 1;
        const sv = (v - u * 0.4 + 1) % 1;
        const bands = 0.5 + 0.5 * Math.sin((su * 6 + periodicFbm(u, v, 4, 53) * 1.4) * Math.PI * 2);
        const detail = periodicFbm(su, sv, 6, 89);
        val = Math.min(1, Math.max(0, bands * 0.58 + detail * 0.52));
      }

      // Quantize noise slightly to reinforce crisp pixel-art texture feel
      const q = Math.round(val * 10) / 10;
      const byte = Math.max(0, Math.min(255, Math.round(q * 255)));
      const idx = (y * size + x) * 4;
      data[idx] = byte;
      data[idx + 1] = byte;
      data[idx + 2] = byte;
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates Spell Studio's hexagonal arcane summoning sigil texture on an offscreen canvas.
 */
function createHexSigilTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const c = size / 2;
    ctx.clearRect(0, 0, size, size);
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#ffffff';
    ctx.lineCap = 'square';

    // Outer double concentric rune rings
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(c, c, size * 0.45, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(c, c, size * 0.37, 0, Math.PI * 2);
    ctx.stroke();

    // 12 radial rune notches between rings
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r0 = size * 0.37;
      const r1 = size * 0.45;
      ctx.lineWidth = i % 3 === 0 ? 3.5 : 2;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
      ctx.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
      ctx.stroke();
    }

    // Two overlapping equilateral triangles (arcane hexagram)
    ctx.lineWidth = 2.5;
    for (let t = 0; t < 2; t++) {
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3 + (t * Math.PI) / 3 - Math.PI / 2;
        const px = c + Math.cos(a) * size * 0.36;
        const py = c + Math.sin(a) * size * 0.36;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }

    // Inner rune ring & bright central diamond core
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(c, c, size * 0.16, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(c, c - size * 0.1);
    ctx.lineTo(c + size * 0.1, c);
    ctx.lineTo(c, c + size * 0.1);
    ctx.lineTo(c - size * 0.1, c);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a stylized arcane magic circle texture whose interior emblem is
 * the player's actual drawn glyph strokes from the card, framed cleanly inside
 * a double concentric circle boundary with radial rune notches & corner diamonds.
 */
export function createDrawnGlyphCircleTexture(
  strokes: Stroke[] | undefined,
  size = 192,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const c = size / 2;
    ctx.clearRect(0, 0, size, size);
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#ffffff';
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';

    // Outer double concentric circle boundary
    ctx.lineWidth = Math.max(3, size * 0.028);
    ctx.beginPath();
    ctx.arc(c, c, size * 0.455, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = Math.max(1.8, size * 0.014);
    ctx.beginPath();
    ctx.arc(c, c, size * 0.395, 0, Math.PI * 2);
    ctx.stroke();

    // 16 radial rune tick notches + 4 cardinal arcane diamonds along the ring band
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r0 = size * 0.395;
      const r1 = size * 0.455;
      if (i % 4 === 0) {
        const rm = (r0 + r1) * 0.5;
        const dx = c + Math.cos(a) * rm;
        const dy = c + Math.sin(a) * rm;
        const d = size * 0.028;
        ctx.beginPath();
        ctx.moveTo(dx, dy - d);
        ctx.lineTo(dx + d, dy);
        ctx.lineTo(dx, dy + d);
        ctx.lineTo(dx - d, dy);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.lineWidth = i % 2 === 0 ? Math.max(2.4, size * 0.018) : Math.max(1.4, size * 0.011);
        ctx.beginPath();
        ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
        ctx.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
        ctx.stroke();
      }
    }

    // Subtle inner containment ring framing the drawn glyph
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = Math.max(1.2, size * 0.01);
    ctx.beginPath();
    ctx.arc(c, c, size * 0.345, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    const validStrokes = (strokes ?? []).filter((s) => s.points && s.points.length > 0);
    if (validStrokes.length > 0) {
      // Compute tight bounding box of the player's drawn card glyph
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const s of validStrokes) {
        for (const p of s.points) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
      }
      const spanX = Math.max(0.18, maxX - minX);
      const spanY = Math.max(0.18, maxY - minY);
      const midX = (minX + maxX) * 0.5;
      const midY = (minY + maxY) * 0.5;
      const maxSpan = Math.max(spanX, spanY);
      // Fit cleanly inside the inner circle boundary (diameter ~0.58 of canvas)
      const scale = (size * 0.54) / maxSpan;
      const mapPt = (px: number, py: number) => ({
        x: c + (px - midX) * scale,
        y: c + (py - midY) * scale,
      });

      // Clip interior cleanly to the inner circle boundary so strokes never escape the circle
      ctx.save();
      ctx.beginPath();
      ctx.arc(c, c, size * 0.335, 0, Math.PI * 2);
      ctx.clip();

      const traceStylizedStrokes = () => {
        for (const stroke of validStrokes) {
          const pts = stroke.points.map((p) => mapPt(p.x, p.y));
          if (pts.length === 1) {
            ctx.beginPath();
            ctx.arc(pts[0].x, pts[0].y, ctx.lineWidth * 0.65, 0, Math.PI * 2);
            ctx.fill();
            continue;
          }
          // Subsample slightly so wobbly hand strokes become crisp runic segments
          const step = Math.max(1, Math.floor(pts.length / 28));
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = step; i < pts.length - 1; i += step) {
            ctx.lineTo(pts[i].x, pts[i].y);
          }
          const last = pts[pts.length - 1];
          ctx.lineTo(last.x, last.y);
          ctx.stroke();
        }
      };

      // Pass 1: Soft outer arcane glow halo
      ctx.save();
      ctx.globalAlpha = 0.38;
      ctx.lineWidth = Math.max(6, size * 0.056);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      traceStylizedStrokes();
      ctx.restore();

      // Pass 2: Razor-sharp stylized calligraphic runic ink core
      ctx.save();
      ctx.globalAlpha = 1.0;
      ctx.lineWidth = Math.max(3, size * 0.028);
      ctx.lineCap = 'square';
      ctx.lineJoin = 'miter';
      traceStylizedStrokes();
      ctx.restore();

      // Pass 3: Luminous diamond rune terminals at stroke start/end points
      const nodeR = Math.max(2.6, size * 0.022);
      for (const stroke of validStrokes) {
        const start = mapPt(stroke.points[0].x, stroke.points[0].y);
        const end = mapPt(
          stroke.points[stroke.points.length - 1].x,
          stroke.points[stroke.points.length - 1].y,
        );
        for (const pt of [start, end]) {
          ctx.beginPath();
          ctx.moveTo(pt.x, pt.y - nodeR);
          ctx.lineTo(pt.x + nodeR, pt.y);
          ctx.lineTo(pt.x, pt.y + nodeR);
          ctx.lineTo(pt.x - nodeR, pt.y);
          ctx.closePath();
          ctx.fill();
        }
      }

      ctx.restore();
    } else {
      // Fallback arcane hexagram when no custom strokes exist
      ctx.lineWidth = Math.max(2.2, size * 0.019);
      for (let t = 0; t < 2; t++) {
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const a = (i * Math.PI * 2) / 3 + (t * Math.PI) / 3 - Math.PI / 2;
          const px = c + Math.cos(a) * size * 0.32;
          const py = c + Math.sin(a) * size * 0.32;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(c, c - size * 0.09);
      ctx.lineTo(c + size * 0.09, c);
      ctx.lineTo(c, c + size * 0.09);
      ctx.lineTo(c - size * 0.09, c);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export class SpellStudioTextureCache {
  private readonly noiseMap: Record<SpellNoiseKind, THREE.DataTexture>;
  readonly sigilTexture: THREE.CanvasTexture;
  private readonly glyphCircleCache = new Map<string, THREE.CanvasTexture>();

  constructor() {
    this.noiseMap = {
      flames: createNoiseDataTexture('flames', 64),
      voronoi: createNoiseDataTexture('voronoi', 64),
      swirl: createNoiseDataTexture('swirl', 64),
    };
    this.sigilTexture = createHexSigilTexture(128);
  }

  getNoise(kind: SpellNoiseKind): THREE.DataTexture {
    return this.noiseMap[kind];
  }

  /** Returns a cached stylized drawn-glyph magic circle CanvasTexture (falls back to default sigil). */
  getGlyphCircleTexture(cacheKey: string, strokes: Stroke[] | undefined): THREE.CanvasTexture {
    if (!strokes || strokes.length === 0) {
      return this.sigilTexture;
    }
    const existing = this.glyphCircleCache.get(cacheKey);
    if (existing) return existing;

    // Keep bounded cache size (evict oldest beyond 12 casts)
    if (this.glyphCircleCache.size >= 12) {
      const oldestKey = this.glyphCircleCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.glyphCircleCache.get(oldestKey)?.dispose();
        this.glyphCircleCache.delete(oldestKey);
      }
    }
    const tex = createDrawnGlyphCircleTexture(strokes, 192);
    this.glyphCircleCache.set(cacheKey, tex);
    return tex;
  }

  dispose(): void {
    this.noiseMap.flames.dispose();
    this.noiseMap.voronoi.dispose();
    this.noiseMap.swirl.dispose();
    this.sigilTexture.dispose();
    for (const tex of this.glyphCircleCache.values()) {
      tex.dispose();
    }
    this.glyphCircleCache.clear();
  }
}

/**
 * Applies Spell Studio's helical Z-axis twist to Lathe geometries (`beam` & `vortex`).
 */
function applyTwistZ(geometry: THREE.BufferGeometry, twist: number): void {
  if (Math.abs(twist) < 0.001) return;
  const pos = geometry.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const angle = v.z * twist * 0.35;
    const cs = Math.cos(angle);
    const sn = Math.sin(angle);
    pos.setXYZ(i, v.x * cs - v.y * sn, v.x * sn + v.y * cs, v.z);
  }
  pos.needsUpdate = true;
  geometry.computeVertexNormals();
}

/**
 * Builds Spell Studio's 3D archetype BufferGeometry (`orb`, `crescent`, `beam`, `vortex`).
 * EVERY geometry is anchored at its BACK TAIL (z = 0) and projects forward along +Z
 * so spells erupt cleanly out of directional magic portals and walls grow upward from the ground!
 */
export function buildArchetypeGeometry(recipe: SpellModelRecipe, scale = 1): THREE.BufferGeometry {
  const r = recipe.radius * scale;
  const len = recipe.length * scale;

  if (recipe.archetype === 'orb') {
    // Orb geometry stays centered at origin inside its bodyPivot (placed at z = recipe.radius)
    // so the orb's rear surface touches z = 0 while spinning cleanly around its own center.
    return new THREE.IcosahedronGeometry(r, 3);
  }

  if (recipe.archetype === 'crescent') {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const arcSpan = 0.92 * Math.PI;
    const width = 0.88 * len;
    const segU = 24;
    const segV = 6;

    for (let vIdx = 0; vIdx <= segV; vIdx++) {
      const v = vIdx / segV;
      for (let uIdx = 0; uIdx <= segU; uIdx++) {
        const u = uIdx / segU;
        const theta = (u - 0.5) * arcSpan;
        const taper = Math.sin(u * Math.PI);
        const rad = r + (v - 0.3) * width * taper;
        const x = Math.sin(theta) * rad;
        const z = Math.cos(theta) * rad - 0.75 * r;
        const y = 0.22 * Math.sin(v * Math.PI) * taper + (u - 0.5) * recipe.twist * 0.5;
        positions.push(x, y, z);
        uvs.push(u, v);
      }
    }

    for (let vIdx = 0; vIdx < segV; vIdx++) {
      for (let uIdx = 0; uIdx < segU; uIdx++) {
        const a = (segU + 1) * vIdx + uIdx;
        const b = a + 1;
        const c = a + (segU + 1);
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    // Stand the crescent vertically so its sweeping blade edge faces forward (+Z)
    geo.rotateZ(Math.PI / 2);
    // Anchor rear-most vertex cleanly at z = 0 so the slash grows forward from the magic circle!
    geo.computeBoundingBox();
    if (geo.boundingBox) {
      geo.translate(0, 0, -geo.boundingBox.min.z);
    }
    return geo;
  }

  // Lathe profiles for 'beam' (Condense piercing lance OR Whirl spiraling vortex beam) and 'vortex'.
  // After rotateX(PI / 2), h = 0 sits at z = 0 (back anchor at magic portal) and h = 1 extends to z = +len (front tip)!
  const pts: THREE.Vector2[] = [];
  const isWhirlBeam = recipe.archetype === 'beam' && recipe.motion === 'drill';
  const segs = recipe.archetype === 'beam' ? 32 : 18;
  for (let i = 0; i <= segs; i++) {
    const h = i / segs;
    let rad: number;
    if (recipe.archetype === 'vortex') {
      rad =
        Math.max(0.05, r * (recipe.taper + (1 - recipe.taper) * Math.pow(h, 1.25))) +
        0.09 * Math.sin(h * Math.PI * 3) * r;
    } else if (isWhirlBeam) {
      // Swirling Vortex Beam: wide spiral-funnel muzzle -> deep helical wave-crest flutes -> flared vortex crown
      if (h <= 0.06) {
        const t = h / 0.06;
        rad = r * (0.48 + 0.84 * t);
      } else if (h <= 0.14) {
        const t = (h - 0.06) / 0.08;
        rad = r * (1.32 - 0.44 * t);
      } else if (h <= 0.86) {
        const wave = Math.sin(h * Math.PI * 14) * 0.15;
        const swell = 0.88 + (h - 0.14) * 0.18;
        rad = r * (swell + wave);
      } else if (h <= 0.94) {
        const t = (h - 0.86) / 0.08;
        rad = r * (1.02 + 0.36 * Math.sin(t * Math.PI * 0.65));
      } else {
        const t = Math.min(1, Math.max(0, (h - 0.94) / 0.06));
        rad = Math.max(0.08, r * 1.26 * Math.pow(Math.max(0, 1 - t), 0.95));
      }
    } else {
      // Condense Piercing Lance Beam: flared muzzle collar -> taut ribbed shaft -> sharp lance head -> needle tip
      if (h <= 0.04) {
        const t = h / 0.04;
        rad = r * (0.42 + 0.78 * t);
      } else if (h <= 0.1) {
        const t = (h - 0.04) / 0.06;
        rad = r * (1.2 - 0.36 * t);
      } else if (h <= 0.84) {
        const ripple = Math.sin(h * Math.PI * 10) * 0.055;
        rad = r * (0.84 + ripple);
      } else if (h <= 0.9) {
        const t = (h - 0.84) / 0.06;
        rad = r * (0.84 + 0.34 * t);
      } else {
        const t = Math.min(1, Math.max(0, (h - 0.9) / 0.1));
        rad = Math.max(0.04, r * 1.18 * Math.pow(Math.max(0, 1 - t), 1.15));
      }
    }
    pts.push(new THREE.Vector2(rad, h * len));
  }

  const lathe = new THREE.LatheGeometry(pts, 24);
  lathe.rotateX(Math.PI / 2);
  applyTwistZ(lathe, recipe.twist);
  return lathe;
}

/**
 * Builds a helical ribbon coiling along +Z around a Whirl beam shaft from z = 0 to z = length.
 */
function buildBeamHelixRibbonGeometry(
  radius: number,
  length: number,
  turns: number,
  ribbonWidth: number,
  phaseOffset = 0,
): THREE.BufferGeometry {
  const segs = 44;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const z = t * length;
    const ang = t * Math.PI * 2 * turns + phaseOffset;
    const env = Math.sin(Math.min(1, t * 1.05) * Math.PI);
    const rad = radius * (0.86 + 0.24 * env);
    const halfW = ribbonWidth * (0.55 + 0.55 * env);
    const cx = Math.cos(ang);
    const sy = Math.sin(ang);

    positions.push(cx * rad, sy * rad, z - halfW);
    positions.push(cx * (rad + halfW * 0.42), sy * (rad + halfW * 0.42), z + halfW);
    uvs.push(0, t * 3.0);
    uvs.push(1, t * 3.0);
  }

  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function getSpellElementPaletteHexes(element: ElementId): string[] {
  const p = SPELL_ELEMENT_PRESETS[element];
  return [p.colorCore, p.colorMid, p.colorEdge, p.particleCore, p.particleMid];
}

export function createClashRaysMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: CLASH_RAYS_VERTEX_SHADER,
    fragmentShader: CLASH_RAYS_FRAGMENT_SHADER,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uBeatSeed: { value: 0 },
      uAspect: { value: 16 / 9 },
      uCenter: { value: new THREE.Vector2(0.5, 0.5) },
      uColorA: { value: new THREE.Color('#b91c1c') },
      uColorB: { value: new THREE.Color('#ff6a00') },
      uColorC: { value: new THREE.Color('#0ea5e9') },
      uColorD: { value: new THREE.Color('#fff7b2') },
    },
  });
}

export function createSpellShaderMaterial(
  preset: SpellEffectPreset,
  noiseTexture: THREE.Texture,
  isCore: boolean,
  doubleSided = false,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: SPELL_VERTEX_SHADER,
    fragmentShader: SPELL_FRAGMENT_SHADER,
    transparent: true,
    // Keep depthWrite false so internal noise edges never punch depth cliffs into tDepth,
    // while opaque core & aura alpha (1.0) completely block the background and clash light rays!
    depthWrite: false,
    side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uMap: { value: noiseTexture },
      uColorCore: { value: new THREE.Color(preset.colorCore) },
      uColorMid: { value: new THREE.Color(preset.colorMid) },
      uColorEdge: { value: new THREE.Color(preset.colorEdge) },
      uScroll: { value: new THREE.Vector2(preset.scrollX, preset.scrollY) },
      uDisplace: { value: 0.55 * preset.volatility },
      uGlow: { value: preset.glow },
      uFresnel: { value: preset.fresnel },
      uDissolve: { value: preset.dissolve },
      uIsCore: { value: isCore ? 1.0 : 0.0 },
      uOpacity: { value: 1.0 },
      uSurge: { value: 0.0 },
      uUvScaleY: { value: 1.0 },
    },
  });
}

export function createSpellOutlineMaterial(
  preset: SpellEffectPreset,
  noiseTexture: THREE.Texture,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: SPELL_OUTLINE_VERTEX_SHADER,
    fragmentShader: SPELL_OUTLINE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    uniforms: {
      uTime: { value: 0 },
      uMap: { value: noiseTexture },
      uScroll: { value: new THREE.Vector2(preset.scrollX, preset.scrollY) },
      uDisplace: { value: 0.55 * preset.volatility },
      uOutlineWidth: { value: 0.06 },
      uOpacity: { value: 1.0 },
      uDissolve: { value: preset.dissolve },
      uUvScaleY: { value: 1.0 },
      uZNormalScale: { value: 1.0 },
    },
  });
}

export interface DualShellSpellRig {
  group: THREE.Group;
  /** Inner body pivot so orbs spin around their center while group stays anchored at back tail (z = 0). */
  bodyPivot: THREE.Group;
  materials: THREE.ShaderMaterial[];
  outlineMat: THREE.ShaderMaterial | null;
  accentRing: THREE.Mesh;
  accentMat: THREE.MeshBasicMaterial;
  archetype: SpellArchetype;
  /** True for Whirl's spiraling vortex-beam variant (faster spin + twin helical energy coils). */
  isWhirlBeam: boolean;
  length: number;
  preset: SpellEffectPreset;
  dispose: () => void;
}

/**
 * Builds a complete back-anchored (z = 0) Spell Studio 3D spell rig:
 * 0) Optional BackSide outer-silhouette ink hull (renderOrder 10 — zero hole outlines)
 * 1) Solid opaque incandescent inner core shell (renderOrder 11 — blocks background & clash rays completely)
 * 2) Crisp opaque turbulent outer energy aura shell (renderOrder 12 — Fresnel rim + hard cutout flames)
 * 3) Secondary elemental energy ring (renderOrder 13)
 */
export function createDualShellSpellRig(
  form: FormKey | 'base',
  element: ElementId,
  textures: SpellStudioTextureCache,
): DualShellSpellRig {
  const recipe = FORM_MODEL_RECIPES[form] ?? FORM_MODEL_RECIPES.dash;
  const preset = SPELL_ELEMENT_PRESETS[element];
  const noiseTex = textures.getNoise(preset.noise);
  const isOpenRibbon = recipe.archetype === 'crescent';

  const group = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const coreGeo = buildArchetypeGeometry(
    recipe,
    isOpenRibbon ? 0.88 : recipe.archetype === 'beam' ? 1.0 : 0.82,
  );
  const auraGeo = buildArchetypeGeometry(recipe, 1.0);

  // Align inner opaque core cleanly inside back-anchored aura shell so nothing bleeds through
  if (recipe.archetype === 'orb') {
    bodyPivot.position.z = recipe.radius;
  } else if (recipe.archetype === 'crescent') {
    auraGeo.computeBoundingBox();
    coreGeo.computeBoundingBox();
    const auraSpan = auraGeo.boundingBox ? auraGeo.boundingBox.max.z - auraGeo.boundingBox.min.z : recipe.length;
    const coreSpan = coreGeo.boundingBox ? coreGeo.boundingBox.max.z - coreGeo.boundingBox.min.z : recipe.length * 0.88;
    coreGeo.translate(0, 0, (auraSpan - coreSpan) * 0.45);
  } else if (recipe.archetype === 'beam') {
    // Beam core spans full shaft & lance tip radially tucked cleanly inside the outer aura shell
    coreGeo.scale(0.72, 0.72, 0.985);
  } else {
    // Vortex opaque core stretches to ~94% of aura length from the same z = 0 back anchor
    coreGeo.scale(1, 1, 1.15);
  }

  const coreMat = createSpellShaderMaterial(preset, noiseTex, true, isOpenRibbon);
  const auraMat = createSpellShaderMaterial(preset, noiseTex, false, isOpenRibbon);

  let outlineMat: THREE.ShaderMaterial | null = null;
  if (!isOpenRibbon) {
    outlineMat = createSpellOutlineMaterial(preset, noiseTex);
    const outlineMesh = new THREE.Mesh(auraGeo, outlineMat);
    outlineMesh.renderOrder = 10;
    bodyPivot.add(outlineMesh);
  }

  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.renderOrder = 11;
  const auraMesh = new THREE.Mesh(auraGeo, auraMat);
  auraMesh.renderOrder = 12;

  bodyPivot.add(coreMesh, auraMesh);

  // Secondary 3D accent halo ring tailored to each archetype:
  // Crescent (slash) and Orb keep encircling rings; Beam & Vortex place the outer ring at the back anchor (z = 0.08).
  const ringRadius =
    recipe.archetype === 'orb'
      ? recipe.radius * 1.24
      : recipe.archetype === 'beam'
        ? recipe.radius * 1.42
        : recipe.archetype === 'vortex'
          ? recipe.radius * 0.96
          : recipe.radius * 1.08;
  const ringTube = recipe.archetype === 'beam' ? 0.06 : 0.055;
  const ringGeo = new THREE.TorusGeometry(ringRadius, ringTube, 8, 24);
  const accentMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(preset.colorCore),
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const accentRing = new THREE.Mesh(ringGeo, accentMat);
  accentRing.renderOrder = 13;
  if (recipe.archetype === 'crescent') {
    accentRing.rotation.y = Math.PI / 2;
    accentRing.position.z = recipe.length * 0.44;
    accentRing.scale.set(0.85, 0.85, 0.85);
    group.add(bodyPivot, accentRing);
  } else if (recipe.archetype === 'orb') {
    bodyPivot.add(accentRing);
    group.add(bodyPivot);
  } else {
    accentRing.position.z = 0.08;
    group.add(bodyPivot, accentRing);
  }

  const isWhirlBeam = form === 'whirl';
  const extraGeos: THREE.BufferGeometry[] = [];
  const extraMats: THREE.Material[] = [];

  if (isWhirlBeam) {
    // Twin counter-offset helical energy ribbons coiling around the entire Whirl beam shaft
    const helixMat = createSpellShaderMaterial(preset, noiseTex, false, true);
    extraMats.push(helixMat);
    const helixGeoA = buildBeamHelixRibbonGeometry(recipe.radius * 1.28, recipe.length, 3.2, 0.2, 0);
    const helixGeoB = buildBeamHelixRibbonGeometry(
      recipe.radius * 1.18,
      recipe.length,
      3.2,
      0.16,
      Math.PI,
    );
    extraGeos.push(helixGeoA, helixGeoB);
    const helixMeshA = new THREE.Mesh(helixGeoA, helixMat);
    const helixMeshB = new THREE.Mesh(helixGeoB, accentMat);
    helixMeshA.renderOrder = 13;
    helixMeshB.renderOrder = 13;
    bodyPivot.add(helixMeshA, helixMeshB);

    // Sweeping vortex collar rings positioned along the beam shaft so stretching reads dynamically
    const midRingGeo = new THREE.TorusGeometry(recipe.radius * 1.34, 0.052, 7, 22);
    extraGeos.push(midRingGeo);
    const midRing1 = new THREE.Mesh(midRingGeo, accentMat);
    midRing1.position.z = recipe.length * 0.36;
    midRing1.renderOrder = 13;
    const midRing2 = new THREE.Mesh(midRingGeo, accentMat);
    midRing2.position.z = recipe.length * 0.72;
    midRing2.scale.setScalar(1.08);
    midRing2.renderOrder = 13;
    bodyPivot.add(midRing1, midRing2);
  }

  auraGeo.computeBoundingBox();
  const trueLength =
    recipe.archetype === 'orb'
      ? recipe.radius * 2
      : recipe.archetype === 'crescent' && auraGeo.boundingBox
        ? Math.max(0.4, auraGeo.boundingBox.max.z)
        : recipe.length;

  const rigMaterials: THREE.ShaderMaterial[] = [
    coreMat,
    auraMat,
    ...(extraMats.filter((m): m is THREE.ShaderMaterial => m instanceof THREE.ShaderMaterial)),
  ];

  return {
    group,
    bodyPivot,
    materials: rigMaterials,
    outlineMat,
    accentRing,
    accentMat,
    archetype: recipe.archetype,
    isWhirlBeam,
    length: trueLength,
    preset,
    dispose: () => {
      coreGeo.dispose();
      auraGeo.dispose();
      ringGeo.dispose();
      coreMat.dispose();
      auraMat.dispose();
      outlineMat?.dispose();
      accentMat.dispose();
      for (const g of extraGeos) g.dispose();
      for (const m of extraMats) m.dispose();
    },
  };
}

/**
 * Updates shader uniforms on a DualShellSpellRig without allocating objects.
 */
export function updateSpellRigUniforms(
  rig: DualShellSpellRig,
  elapsedSec: number,
  dissolve: number,
  opacity: number,
  surged: boolean,
  uvScaleY = 1.0,
  zNormalScale = 1.0,
): void {
  const surgeVal = surged ? 1.0 : 0.0;
  for (let i = 0; i < rig.materials.length; i++) {
    const u = rig.materials[i].uniforms;
    u.uTime.value = elapsedSec;
    u.uDissolve.value = dissolve;
    u.uOpacity.value = opacity;
    u.uSurge.value = surgeVal;
    u.uUvScaleY.value = uvScaleY;
  }
  if (rig.outlineMat) {
    rig.outlineMat.uniforms.uTime.value = elapsedSec;
    rig.outlineMat.uniforms.uDissolve.value = dissolve;
    rig.outlineMat.uniforms.uOpacity.value = opacity;
    rig.outlineMat.uniforms.uUvScaleY.value = uvScaleY;
    rig.outlineMat.uniforms.uZNormalScale.value = zNormalScale;
  }
  rig.accentMat.opacity = Math.max(0, Math.min(0.95, opacity * (1 - dissolve * 0.9)));
}

/**
 * Creates a crisp pixel-art suspended dust-mote ShaderMaterial for time-freeze parry atmosphere.
 * Renders diamond/square silver flakes that shimmer gently while hovering nearly motionless in 3D space.
 */
export function createFrozenDustMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uPixelScale: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aPhase;
      uniform float uTime;
      uniform float uPixelScale;
      varying float vPhase;
      varying float vDepthFade;

      void main() {
        vPhase = aPhase;
        vec3 p = position;
        // Glacial micro-hover bob so suspended dust feels frozen in thick air
        p.y += sin(uTime * 0.65 + aPhase * 6.2831) * 0.08;
        p.x += cos(uTime * 0.42 + aPhase * 9.4247) * 0.05;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        float dist = max(1.0, -mvPosition.z);
        vDepthFade = smoothstep(26.0, 4.5, dist);
        gl_PointSize = clamp((aSize * uPixelScale) / dist, 1.5, 9.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying float vPhase;
      varying float vDepthFade;

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        // Crisp diamond pixel-art dust flake silhouette
        float manhattan = abs(c.x) + abs(c.y);
        if (manhattan > 0.48) discard;
        float shimmer = 0.62 + 0.38 * sin(uTime * 2.2 + vPhase * 12.566);
        float core = smoothstep(0.48, 0.12, manhattan);
        vec3 col = mix(vec3(0.72, 0.78, 0.86), vec3(0.96, 0.98, 1.0), core);
        float alpha = uOpacity * vDepthFade * shimmer * (0.45 + core * 0.55);
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Detects software WebGL renderers (SwiftShader, llvmpipe, etc.) from GPU renderer string.
 */
export function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const rendererStr = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
  } catch {
    return false;
  }
}
