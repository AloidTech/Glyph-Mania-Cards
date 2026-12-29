import * as THREE from 'three';
import type { ElementId, FormKey, Stroke } from './types';

export type SpellArchetype = 'orb' | 'beam' | 'crescent' | 'vortex' | 'bolt';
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
  motion: 'wave' | 'drill' | 'beam' | 'orb' | 'bolt';
}

export type ActivationCameraPreset =
  | 'over-shoulder'
  | 'low-hero'
  | 'tight-arc'
  | 'overhead-summon'
  | 'portal-closeup'
  | 'diagonal-crane';

export type TravelSlowMoCameraPreset =
  | 'attacker-over-shoulder'
  | 'defender-over-shoulder'
  | 'parry-symmetric'
  | 'overhead-tactical'
  | 'low-ground-skimmer'
  | 'aerial-diagonal'
  | 'orbit-drift';

export type ImpactCameraPreset =
  | 'target-front'
  | 'impact-close'
  | 'high-angle-crash'
  | 'low-worm-hero'
  | 'over-attacker-shoulder'
  | 'over-defender-shoulder'
  | 'rear-flank-snap'
  | 'orbit-whip'
  | 'wide-horizon-pan'
  | 'overhead-birds-eye'
  | 'dutch-ground-slam'
  | 'sky-drop-zoom'
  | 'reverse-whip-pan';

export type ClashCameraPreset =
  | 'center-orbit'
  | 'overhead-clash'
  | 'low-clash-sweep'
  | 'diagonal-tension';

export interface CastCameraPlan {
  /** Shot 1: Activation / Summon around the caster & directional glyph portal. */
  activation: ActivationCameraPreset;
  /** Shot 2: Unified continuous Travel camera spanning launch, slow-mo countdown, resume, and initial hit impact. */
  travel: TravelSlowMoCameraPreset;
  /** Shot 3+: Follow-up / multi-hit camera presets (Whirl wave-sustain, Stage 2 approach & impact). */
  sustain: ImpactCameraPreset;
  stage2Approach: ImpactCameraPreset;
  stage2Impact: ImpactCameraPreset;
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

// Give true over-the-shoulder presets strong presence in activation & travel pools so players clearly experience them
const ACTIVATION_CAMERA_POOL: readonly ActivationCameraPreset[] = [
  'over-shoulder',
  'over-shoulder',
  'low-hero',
  'tight-arc',
  'overhead-summon',
  'portal-closeup',
  'diagonal-crane',
];
const TRAVEL_SLOWMO_CAMERA_POOL: readonly TravelSlowMoCameraPreset[] = [
  'attacker-over-shoulder',
  'defender-over-shoulder',
  'parry-symmetric',
  'overhead-tactical',
  'low-ground-skimmer',
  'aerial-diagonal',
  'orbit-drift',
];
const IMPACT_CAMERA_POOL: readonly ImpactCameraPreset[] = [
  'over-defender-shoulder',
  'over-attacker-shoulder',
  'target-front',
  'impact-close',
  'high-angle-crash',
  'low-worm-hero',
  'rear-flank-snap',
  'orbit-whip',
  'wide-horizon-pan',
  'overhead-birds-eye',
  'dutch-ground-slam',
  'sky-drop-zoom',
  'reverse-whip-pan',
];
const CLASH_CAMERA_POOL: readonly ClashCameraPreset[] = [
  'center-orbit',
  'overhead-clash',
  'low-clash-sweep',
  'diagonal-tension',
];

let _lastPickedActivation: ActivationCameraPreset | null = null;
let _lastPickedTravel: TravelSlowMoCameraPreset | null = null;
let _lastPickedImpactPreset: ImpactCameraPreset | null = null;
let _lastPickedClashPreset: ClashCameraPreset | null = null;

function pickDistinct<T>(pool: readonly T[], excludes: ReadonlyArray<T | null | undefined>): T {
  const candidates = pool.filter((item) => !excludes.includes(item));
  const activePool = candidates.length > 0 ? candidates : pool;
  return activePool[Math.floor(Math.random() * activePool.length)];
}

export function pickRandomImpactPreset(
  exclude?: ImpactCameraPreset | ReadonlyArray<ImpactCameraPreset | null> | null,
): ImpactCameraPreset {
  const exList: Array<ImpactCameraPreset | null> = Array.isArray(exclude)
    ? [...exclude, _lastPickedImpactPreset]
    : [exclude ?? null, _lastPickedImpactPreset];
  const picked = pickDistinct(IMPACT_CAMERA_POOL, exList);
  _lastPickedImpactPreset = picked;
  return picked;
}

export function pickRandomClashPreset(exclude?: ClashCameraPreset | null): ClashCameraPreset {
  const picked = pickDistinct(CLASH_CAMERA_POOL, [exclude, _lastPickedClashPreset]);
  _lastPickedClashPreset = picked;
  return picked;
}

export function pickRandomCastCameraPlan(): CastCameraPlan {
  const activation = pickDistinct(ACTIVATION_CAMERA_POOL, [_lastPickedActivation]);
  _lastPickedActivation = activation;

  const travel = pickDistinct(TRAVEL_SLOWMO_CAMERA_POOL, [_lastPickedTravel]);
  _lastPickedTravel = travel;

  const sustain = pickRandomImpactPreset();
  const stage2Approach = pickRandomImpactPreset([sustain]);
  const stage2Impact = pickRandomImpactPreset([sustain, stage2Approach]);

  return {
    activation,
    travel,
    sustain,
    stage2Approach,
    stage2Impact,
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
  LIGHTNING: {
    noise: 'voronoi',
    colorCore: '#f0f9ff',
    colorMid: '#7dd3fc',
    colorEdge: '#0284c7',
    scrollX: 0.95,
    scrollY: -3.2,
    volatility: 0.62,
    glow: 1.38,
    fresnel: 2.45,
    dissolve: 0.18,
    particleCore: '#e0f2fe',
    particleMid: '#38bdf8',
  },
};

export const FORM_MODEL_RECIPES: Record<FormKey | 'base', SpellModelRecipe> = {
  base: {
    archetype: 'bolt',
    radius: 0.56,
    length: 2.35,
    taper: 0.14,
    twist: 0.0,
    motion: 'bolt',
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
    radius: 0.72,
    length: 2.95,
    taper: 0.04,
    twist: 1.85,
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
        float threshold = max(0.42, dC * 0.065 + dC * dC * 0.0014);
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
 * Generates paired seamless procedural pixel-stone textures (albedo + glowing mana-vein emissive)
 * reusing the Spell Studio Voronoi + FBM noise system so Earth rocks match the retro pixel aesthetic.
 */
function createCrackedRockTextures(size = 64): {
  albedo: THREE.DataTexture;
  emissive: THREE.DataTexture;
} {
  const albedoData = new Uint8Array(size * size * 4);
  const emissiveData = new Uint8Array(size * size * 4);

  const cellCount = 5;
  const pts: Array<{ x: number; y: number; shade: number }> = [];
  for (let cy = 0; cy < cellCount; cy++) {
    for (let cx = 0; cx < cellCount; cx++) {
      pts.push({
        x: cx + 0.16 + hash2(cx, cy, cellCount, 19) * 0.68,
        y: cy + 0.16 + hash2(cx, cy, cellCount, 43) * 0.68,
        shade: hash2(cx, cy, cellCount, 71),
      });
    }
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const gx = u * cellCount;
      const gy = v * cellCount;
      const icx = Math.floor(gx);
      const icy = Math.floor(gy);
      let d1 = 9;
      let d2 = 9;
      let cellShade = 0.5;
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
            cellShade = p.shade;
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }

      const edgeDist = d2 - d1;
      const grain = periodicFbm(u, v, 8, 29);
      const strata = 0.5 + 0.5 * Math.sin((v * 5 + grain * 1.15) * Math.PI * 2);
      const idx = (y * size + x) * 4;

      // Deep Voronoi fissure cracks carry molten amber-gold mana veins; stone plates stay earthy & faceted
      if (edgeDist < 0.08) {
        // Dark crack edge with glowing inner mana seam
        const hot = Math.max(0, 1 - edgeDist / 0.08);
        albedoData[idx] = Math.round(58 + hot * 95);
        albedoData[idx + 1] = Math.round(38 + hot * 56);
        albedoData[idx + 2] = Math.round(24 + hot * 18);
        albedoData[idx + 3] = 255;

        emissiveData[idx] = Math.round(215 + hot * 40);
        emissiveData[idx + 1] = Math.round(125 + hot * 95);
        emissiveData[idx + 2] = Math.round(18 + hot * 52);
        emissiveData[idx + 3] = 255;
      } else if (edgeDist < 0.145) {
        // Chipped dark bevel shoulder framing each crack
        albedoData[idx] = 66;
        albedoData[idx + 1] = 48;
        albedoData[idx + 2] = 34;
        albedoData[idx + 3] = 255;

        emissiveData[idx] = 0;
        emissiveData[idx + 1] = 0;
        emissiveData[idx + 2] = 0;
        emissiveData[idx + 3] = 255;
      } else {
        // Quantized pixel-stone palette blending sandstone, ochre, and dark basalt plates
        const tone = Math.round((cellShade * 0.42 + grain * 0.38 + strata * 0.2) * 5) / 5;
        const r = Math.min(255, Math.max(0, Math.round(92 + tone * 98)));
        const g = Math.min(255, Math.max(0, Math.round(68 + tone * 76)));
        const b = Math.min(255, Math.max(0, Math.round(48 + tone * 52)));
        albedoData[idx] = r;
        albedoData[idx + 1] = g;
        albedoData[idx + 2] = b;
        albedoData[idx + 3] = 255;

        emissiveData[idx] = 0;
        emissiveData[idx + 1] = 0;
        emissiveData[idx + 2] = 0;
        emissiveData[idx + 3] = 255;
      }
    }
  }

  const albedo = new THREE.DataTexture(albedoData, size, size, THREE.RGBAFormat);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.minFilter = THREE.NearestFilter;
  albedo.magFilter = THREE.NearestFilter;
  albedo.generateMipmaps = false;
  albedo.needsUpdate = true;

  const emissive = new THREE.DataTexture(emissiveData, size, size, THREE.RGBAFormat);
  emissive.colorSpace = THREE.SRGBColorSpace;
  emissive.wrapS = THREE.RepeatWrapping;
  emissive.wrapT = THREE.RepeatWrapping;
  emissive.minFilter = THREE.NearestFilter;
  emissive.magFilter = THREE.NearestFilter;
  emissive.generateMipmaps = false;
  emissive.needsUpdate = true;

  return { albedo, emissive };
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
  readonly rockAlbedoTexture: THREE.DataTexture;
  readonly rockEmissiveTexture: THREE.DataTexture;
  private readonly glyphCircleCache = new Map<string, THREE.CanvasTexture>();

  constructor() {
    this.noiseMap = {
      flames: createNoiseDataTexture('flames', 64),
      voronoi: createNoiseDataTexture('voronoi', 64),
      swirl: createNoiseDataTexture('swirl', 64),
    };
    this.sigilTexture = createHexSigilTexture(128);
    const rockTex = createCrackedRockTextures(64);
    this.rockAlbedoTexture = rockTex.albedo;
    this.rockEmissiveTexture = rockTex.emissive;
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
    this.rockAlbedoTexture.dispose();
    this.rockEmissiveTexture.dispose();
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

  if (recipe.archetype === 'bolt') {
    // Brand-new default spell model: sculpted 6-faceted crystalline Arcane Comet / Bolt
    // anchored cleanly at z = 0 (tail wake) -> flared faceted diamond crown -> sharp piercing apex at z = +len
    const boltPts: THREE.Vector2[] = [
      new THREE.Vector2(0.02, 0),
      new THREE.Vector2(r * 0.28, len * 0.14),
      new THREE.Vector2(r * 0.52, len * 0.34),
      new THREE.Vector2(r * 0.44, len * 0.46),
      new THREE.Vector2(r * 1.04, len * 0.64),
      new THREE.Vector2(r * 0.86, len * 0.76),
      new THREE.Vector2(r * 0.42, len * 0.9),
      new THREE.Vector2(0.02, len),
    ];
    const boltLathe = new THREE.LatheGeometry(boltPts, 6);
    boltLathe.rotateX(Math.PI / 2);
    boltLathe.computeVertexNormals();
    return boltLathe;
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
      // Condense Lance Cone (no handle/shaft): broad beveled base flaring cleanly into a continuous sharp cone tip
      if (h <= 0.04) {
        const t = h / 0.04;
        rad = Math.max(0.03, r * (0.08 + 1.1 * t));
      } else if (h <= 0.1) {
        const t = (h - 0.04) / 0.06;
        rad = r * (1.18 - 0.08 * t);
      } else {
        const t = Math.min(1, Math.max(0, (h - 0.1) / 0.9));
        const taper = Math.pow(Math.max(0, 1 - t), 1.08);
        const ridge = Math.sin(t * Math.PI * 6) * 0.025 * (1 - t);
        rad = Math.max(0.03, r * (1.1 * taper + ridge));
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

/**
 * Builds a watertight, deterministically faceted low-poly rock BufferGeometry.
 * Perturbs vertices purely by normalized direction so shared face corners stay sealed (zero cracks/NaNs).
 */
export function buildFacetedRockGeometry(
  radius: number,
  detail = 1,
  seed = 7,
  scaleX = 1,
  scaleY = 1,
  scaleZ = 1,
): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(Math.max(0.05, radius), detail);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const len = v.length() || 1;
    const dx = v.x / len;
    const dy = v.y / len;
    const dz = v.z / len;
    const f1 = Math.sin(dx * 5.2 + seed * 1.7) * Math.cos(dy * 4.6 - seed * 0.9);
    const f2 = Math.cos(dz * 5.8 + dx * 3.1 + seed * 2.3) * 0.55;
    const f3 = Math.sin((dx + dy + dz) * 7.4 - seed * 1.1) * 0.28;
    const disp = 0.84 + Math.max(-0.22, Math.min(0.28, (f1 + f2 + f3) * 0.19));
    pos.setXYZ(i, v.x * disp * scaleX, v.y * disp * scaleY, v.z * disp * scaleZ);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds a solid carved faceted basalt spear-pillar anchored at z = 0 extending to z = +length
 * for Earth Condense spells.
 */
function buildEarthSolidLanceGeometry(radius: number, length: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.02, 0),
    new THREE.Vector2(radius * 1.12, length * 0.06),
    new THREE.Vector2(radius * 1.04, length * 0.14),
    new THREE.Vector2(radius * 0.88, length * 0.28),
    new THREE.Vector2(radius * 0.7, length * 0.44),
    new THREE.Vector2(radius * 0.52, length * 0.6),
    new THREE.Vector2(radius * 0.34, length * 0.76),
    new THREE.Vector2(radius * 0.18, length * 0.89),
    new THREE.Vector2(0.02, length),
  ];
  const base = new THREE.LatheGeometry(pts, 7);
  base.rotateX(Math.PI / 2);
  const geo = base.toNonIndexed();
  base.dispose();

  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const r = Math.hypot(v.x, v.y);
    if (r > 0.05) {
      const ang = Math.atan2(v.y, v.x);
      const crag = 1 + Math.sin(ang * 3 + v.z * 2.4) * 0.1 + Math.cos(v.z * 4.5 - ang * 2) * 0.06;
      pos.setXYZ(i, v.x * crag, v.y * crag, v.z);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** Creates a crisp pixel-stone PBR material wired to SpellStudioTextureCache's cracked rock textures. */
export function createEarthRockMaterial(
  textures: SpellStudioTextureCache,
  tintHex = '#ffffff',
  emissiveIntensity = 0.85,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(tintHex),
    map: textures.rockAlbedoTexture,
    emissive: new THREE.Color('#f59e0b'),
    emissiveMap: textures.rockEmissiveTexture,
    emissiveIntensity,
    roughness: 0.88,
    metalness: 0.08,
    flatShading: true,
  });
}

// Reusable zero-GC scratch transform for tumbling rock instances in the render loop
const _rockDummy = new THREE.Object3D();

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
  /** True for solid rock monolith walls (stay firmly planted instead of spinning). */
  isSolidRockWall?: boolean;
  /** True for straight-up solid rock projectile forms (Earth Compress boulder & Condense spear). */
  isSolidRockForm?: boolean;
  /** Optional per-frame updater for embedded tumbling rocks & solid rock emissive surge glow. */
  onUpdateRocks?: (elapsedSec: number, opacity: number, surged: boolean) => void;
  length: number;
  preset: SpellEffectPreset;
  dispose: () => void;
}

/**
 * Builds a complete back-anchored (z = 0) Spell Studio 3D spell rig:
 * 0) Optional BackSide outer-silhouette ink hull (renderOrder 10 — zero hole outlines)
/**
 * Builds a sharp jagged 3D lightning bolt segment geometry between two points.
 * Uses straight zigzag tube segments so arcs read cleanly as crackling electricity.
 */
function buildLightningArcGeometry(
  start: THREE.Vector3,
  end: THREE.Vector3,
  segments: number,
  jitter: number,
  tubeRadius: number,
  seed: number,
): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const dir = new THREE.Vector3().subVectors(end, start);
  const up = Math.abs(dir.y) > Math.abs(dir.x) ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const perpA = new THREE.Vector3().crossVectors(dir, up).normalize();
  const perpB = new THREE.Vector3().crossVectors(dir, perpA).normalize();

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const p = new THREE.Vector3().lerpVectors(start, end, t);
    if (i > 0 && i < segments) {
      const env = Math.sin(t * Math.PI);
      const r1 = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
      const r2 = Math.sin(seed * 39.3468 + i * 19.19) * 24634.6345;
      const offA = ((r1 - Math.floor(r1)) * 2 - 1) * jitter * (0.45 + 0.55 * env);
      const offB = ((r2 - Math.floor(r2)) * 2 - 1) * jitter * (0.45 + 0.55 * env);
      p.addScaledVector(perpA, offA).addScaledVector(perpB, offB);
    }
    pts.push(p);
  }
  const curve = new THREE.CurvePath<THREE.Vector3>();
  for (let i = 0; i < pts.length - 1; i++) {
    curve.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
  }
  return new THREE.TubeGeometry(curve, segments * 2, tubeRadius, 5, false);
}

/**
 * 1) Solid opaque incandescent inner core shell (renderOrder 11 — blocks background & clash rays completely)
 * 2) Crisp opaque turbulent outer energy aura shell (renderOrder 12 — Fresnel rim + hard cutout flames)
 * 3) Secondary elemental energy ring (renderOrder 13)
 */
export function createDualShellSpellRig(
  form: FormKey | 'base',
  element: ElementId,
  textures: SpellStudioTextureCache,
  isWall = false,
): DualShellSpellRig {
  const recipe = FORM_MODEL_RECIPES[form] ?? FORM_MODEL_RECIPES.base;
  const preset = SPELL_ELEMENT_PRESETS[element];
  const noiseTex = textures.getNoise(preset.noise);
  const isOpenRibbon = recipe.archetype === 'crescent';
  const isEarth = element === 'EARTH';
  const isSolidEarthWall = isEarth && isWall;
  const isSolidEarthBoulder = isEarth && !isWall && form === 'compress';
  const isSolidEarthLance = isEarth && !isWall && form === 'condense';
  const isSolidEarthBolt = isEarth && !isWall && form === 'base';
  const isSolidEarthForm =
    isSolidEarthWall || isSolidEarthBoulder || isSolidEarthLance || isSolidEarthBolt;

  const group = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const extraGeos: THREE.BufferGeometry[] = [];
  const extraMats: THREE.Material[] = [];
  const rockMaterials: THREE.MeshStandardMaterial[] = [];

  // Shared base accent ring (subtle dust/rune collar on solid rock forms, bright ring on energy forms)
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
    color: new THREE.Color(isSolidEarthForm ? '#f59e0b' : preset.colorCore),
    transparent: true,
    opacity: isSolidEarthWall ? 0.55 : 0.96,
    depthWrite: false,
  });
  const accentRing = new THREE.Mesh(ringGeo, accentMat);
  accentRing.renderOrder = 13;

  // ── STRAIGHT-UP SOLID ROCK EARTH RIGS (Wall Monolith, Compress Boulder, Condense Stone Lance) ──
  if (isSolidEarthForm) {
    const primaryRockMat = createEarthRockMaterial(textures, '#ffffff', 0.82);
    const darkRockMat = createEarthRockMaterial(textures, '#b89f84', 0.65);
    const warmRockMat = createEarthRockMaterial(textures, '#e6cfb2', 0.95);
    rockMaterials.push(primaryRockMat, darkRockMat, warmRockMat);
    extraMats.push(primaryRockMat, darkRockMat, warmRockMat);

    // Thin inner glowing amber seam material for rune cracks / surge core
    const runeCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f59e0b'),
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    extraMats.push(runeCoreMat);

    let trueLength = recipe.length;
    let onUpdateRocks: DualShellSpellRig['onUpdateRocks'];

    if (isSolidEarthWall) {
      // Interlocking jagged stone barricade slabs erupting straight UP along +Z (orientVerticalWall rotates -PI/2 around X)
      const wallHeight = 2.05;
      trueLength = wallHeight;
      const slabSpecs = [
        { x: 0, y: 0, zH: 2.15, rx: 0.52, ry: 0.36, seed: 3, mat: primaryRockMat, tiltY: 0 },
        { x: -0.58, y: 0.08, zH: 1.72, rx: 0.42, ry: 0.32, seed: 11, mat: darkRockMat, tiltY: 0.1 },
        { x: 0.58, y: -0.06, zH: 1.78, rx: 0.44, ry: 0.32, seed: 17, mat: darkRockMat, tiltY: -0.1 },
        { x: -1.04, y: 0.04, zH: 1.24, rx: 0.34, ry: 0.28, seed: 23, mat: warmRockMat, tiltY: 0.16 },
        { x: 1.04, y: -0.04, zH: 1.28, rx: 0.34, ry: 0.28, seed: 31, mat: warmRockMat, tiltY: -0.16 },
      ];
      for (const s of slabSpecs) {
        const g = buildFacetedRockGeometry(1.0, 1, s.seed, s.rx, s.ry, s.zH * 0.56);
        g.computeBoundingBox();
        if (g.boundingBox) {
          g.translate(0, 0, -g.boundingBox.min.z);
        }
        extraGeos.push(g);
        const slab = new THREE.Mesh(g, s.mat);
        slab.position.set(s.x, s.y, 0);
        slab.rotation.y = s.tiltY;
        slab.castShadow = true;
        slab.receiveShadow = true;
        bodyPivot.add(slab);
      }

      // Chipped stone rubble buttresses bracing the base
      const rubbleGeo = buildFacetedRockGeometry(0.28, 0, 41, 1.15, 0.9, 0.78);
      extraGeos.push(rubbleGeo);
      const rubbleCoords: Array<[number, number, number, number]> = [
        [-0.78, 0.34, 0.18, 1.05],
        [0.74, 0.32, 0.16, 0.95],
        [-0.28, -0.34, 0.15, 1.1],
        [0.34, -0.34, 0.16, 0.9],
      ];
      for (let i = 0; i < rubbleCoords.length; i++) {
        const [rx, ry, rz, rs] = rubbleCoords[i];
        const m = new THREE.Mesh(rubbleGeo, i % 2 === 0 ? warmRockMat : darkRockMat);
        m.position.set(rx, ry, rz);
        m.scale.setScalar(rs);
        m.rotation.set(i * 0.9, i * 1.4, i * 0.6);
        bodyPivot.add(m);
      }

      accentRing.position.z = 0.08;
      group.add(bodyPivot, accentRing);

      onUpdateRocks = (elapsedSec, _opacity, surged) => {
        const pulse = (surged ? 1.55 : 0.78) + Math.sin(elapsedSec * 5.2) * 0.18;
        for (let i = 0; i < rockMaterials.length; i++) {
          rockMaterials[i].emissiveIntensity = pulse;
        }
      };
    } else if (isSolidEarthBoulder) {
      // Colossal solid cracked meteor boulder centered inside bodyPivot (at z = recipe.radius)
      bodyPivot.position.z = recipe.radius;
      trueLength = recipe.radius * 2;
      const boulderGeo = buildFacetedRockGeometry(recipe.radius * 1.06, 1, 7, 1.02, 0.96, 1.04);
      extraGeos.push(boulderGeo);
      const boulderMesh = new THREE.Mesh(boulderGeo, primaryRockMat);
      boulderMesh.castShadow = true;
      boulderMesh.receiveShadow = true;
      bodyPivot.add(boulderMesh);

      // 6 orbiting stone satellites bound tightly to the boulder's gravity well
      const satGeo = buildFacetedRockGeometry(recipe.radius * 0.22, 0, 29, 1.2, 0.85, 1.0);
      extraGeos.push(satGeo);
      const satCount = 6;
      const satMesh = new THREE.InstancedMesh(satGeo, warmRockMat, satCount);
      satMesh.frustumCulled = false;
      const satColors = ['#e0c09b', '#b88f65', '#8c6947', '#d4ae84', '#a17c56', '#c9a176'];
      const tmpColor = new THREE.Color();
      for (let i = 0; i < satCount; i++) {
        tmpColor.set(satColors[i % satColors.length]);
        satMesh.setColorAt(i, tmpColor);
      }
      if (satMesh.instanceColor) satMesh.instanceColor.needsUpdate = true;
      bodyPivot.add(satMesh);

      // Subtle glowing amber core collar encircling the boulder
      bodyPivot.add(accentRing);
      group.add(bodyPivot);

      onUpdateRocks = (elapsedSec, _opacity, surged) => {
        const pulse = (surged ? 1.85 : 0.88) + Math.sin(elapsedSec * 8.0) * 0.2;
        for (let i = 0; i < rockMaterials.length; i++) {
          rockMaterials[i].emissiveIntensity = pulse;
        }
        const orbitR = recipe.radius * 1.34;
        for (let i = 0; i < satCount; i++) {
          const ang = elapsedSec * (2.6 + (i % 3) * 0.65) + (i / satCount) * Math.PI * 2;
          const tilt = ((i % 2 === 0 ? 1 : -1) * 0.55) + Math.sin(elapsedSec * 2 + i) * 0.18;
          _rockDummy.position.set(
            Math.cos(ang) * orbitR,
            Math.sin(ang) * orbitR * Math.cos(tilt),
            Math.sin(ang) * orbitR * Math.sin(tilt),
          );
          _rockDummy.rotation.set(elapsedSec * 3.2 + i, elapsedSec * 2.4 - i, i * 0.8);
          _rockDummy.scale.setScalar((0.75 + (i % 3) * 0.22) * (surged ? 1.15 : 1.0));
          _rockDummy.updateMatrix();
          satMesh.setMatrixAt(i, _rockDummy.matrix);
        }
        satMesh.instanceMatrix.needsUpdate = true;
      };
    } else if (isSolidEarthBolt) {
      // EARTH + BASE (DEFAULT BOLT): Sculpted chiseled crystal-flint warhead dart with 3 angled stone stabilizer fins & glowing amber core band
      trueLength = recipe.length;
      const dartGeo = buildArchetypeGeometry(recipe, 1.0);
      extraGeos.push(dartGeo);
      const dartMesh = new THREE.Mesh(dartGeo, primaryRockMat);
      dartMesh.castShadow = true;
      dartMesh.receiveShadow = true;
      bodyPivot.add(dartMesh);

      // 3 swept carved obsidian/stone chevron fins around the rear tail
      const finShape = new THREE.Shape();
      finShape.moveTo(0, 0);
      finShape.lineTo(recipe.radius * 0.92, -recipe.length * 0.24);
      finShape.lineTo(recipe.radius * 0.56, recipe.length * 0.14);
      finShape.lineTo(0, recipe.length * 0.24);
      finShape.closePath();
      const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.08, bevelEnabled: false });
      finGeo.translate(0, 0, -0.04);
      finGeo.rotateX(Math.PI / 2);
      extraGeos.push(finGeo);

      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * Math.PI * 2;
        const fin = new THREE.Mesh(finGeo, i === 0 ? warmRockMat : darkRockMat);
        fin.position.z = recipe.length * 0.32;
        fin.rotation.z = ang;
        bodyPivot.add(fin);
      }

      // Glowing amber diamond collar right at the warhead shoulder
      const crownRingGeo = new THREE.TorusGeometry(recipe.radius * 1.12, 0.055, 6, 6);
      extraGeos.push(crownRingGeo);
      const crownRing = new THREE.Mesh(crownRingGeo, runeCoreMat);
      crownRing.position.z = recipe.length * 0.62;
      crownRing.renderOrder = 13;
      bodyPivot.add(crownRing);

      accentRing.position.z = recipe.length * 0.24;
      accentRing.scale.setScalar(0.84);
      group.add(bodyPivot, accentRing);

      onUpdateRocks = (elapsedSec, opacity, surged) => {
        const pulse = (surged ? 1.85 : 0.92) + Math.sin(elapsedSec * 9.5) * 0.2;
        for (let i = 0; i < rockMaterials.length; i++) {
          rockMaterials[i].emissiveIntensity = pulse;
        }
        runeCoreMat.color.set(surged ? '#fef08a' : '#f59e0b');
        runeCoreMat.opacity = Math.max(0, Math.min(0.95, opacity * 0.9));
      };
    } else {
      // EARTH + CONDENSE: Solid faceted basalt spear-lance with chiseled stone collar rings & glowing mana veins
      trueLength = recipe.length;
      const lanceGeo = buildEarthSolidLanceGeometry(recipe.radius * 1.08, recipe.length);
      extraGeos.push(lanceGeo);
      const lanceMesh = new THREE.Mesh(lanceGeo, primaryRockMat);
      lanceMesh.castShadow = true;
      lanceMesh.receiveShadow = true;
      bodyPivot.add(lanceMesh);

      // 3 tapered jagged stone collar bands + glowing amber fissure rings hugging the cone lance-head
      const collarGeo = buildFacetedRockGeometry(recipe.radius * 0.82, 0, 53, 1.32, 1.32, 0.28);
      const glowRingGeo = new THREE.TorusGeometry(recipe.radius * 0.92, 0.045, 6, 14);
      extraGeos.push(collarGeo, glowRingGeo);
      const collarSpecs: Array<{ z: number; sc: number }> = [
        { z: 0.1, sc: 1.05 },
        { z: 0.34, sc: 0.76 },
        { z: 0.58, sc: 0.48 },
      ];
      for (let i = 0; i < collarSpecs.length; i++) {
        const { z, sc } = collarSpecs[i];
        const collar = new THREE.Mesh(collarGeo, i === 2 ? warmRockMat : darkRockMat);
        collar.position.z = recipe.length * z;
        collar.rotation.z = i * 0.8;
        collar.scale.setScalar(sc);
        bodyPivot.add(collar);

        const gRing = new THREE.Mesh(glowRingGeo, runeCoreMat);
        gRing.position.z = recipe.length * (z + 0.04);
        gRing.scale.setScalar(sc);
        gRing.renderOrder = 13;
        bodyPivot.add(gRing);
      }

      accentRing.position.z = 0.08;
      group.add(bodyPivot, accentRing);

      onUpdateRocks = (elapsedSec, opacity, surged) => {
        const pulse = (surged ? 1.9 : 0.92) + Math.sin(elapsedSec * 9.0) * 0.22;
        for (let i = 0; i < rockMaterials.length; i++) {
          rockMaterials[i].emissiveIntensity = pulse;
        }
        runeCoreMat.color.set(surged ? '#fef08a' : '#f59e0b');
        runeCoreMat.opacity = Math.max(0, Math.min(0.95, opacity * 0.88));
      };
    }

    return {
      group,
      bodyPivot,
      materials: [],
      outlineMat: null,
      accentRing,
      accentMat,
      archetype: recipe.archetype,
      isWhirlBeam: false,
      isSolidRockWall: isSolidEarthWall,
      isSolidRockForm: true,
      onUpdateRocks,
      length: trueLength,
      preset,
      dispose: () => {
        ringGeo.dispose();
        accentMat.dispose();
        for (const g of extraGeos) g.dispose();
        for (const m of extraMats) m.dispose();
      },
    };
  }

  // ── DUAL-SHELL ENERGY RIGS (Fire / Water / Air + Earth Rocks-in-the-Flow Whirl & Dash) ──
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
  } else if (recipe.archetype === 'bolt') {
    // Faceted Bolt core sits cleanly inside the outer energy crystal shell with a sharp glowing nose
    coreGeo.scale(0.76, 0.76, 0.94);
    coreGeo.translate(0, 0, recipe.length * 0.04);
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

  if (recipe.archetype === 'crescent') {
    accentRing.rotation.y = Math.PI / 2;
    accentRing.position.z = recipe.length * 0.44;
    accentRing.scale.set(0.85, 0.85, 0.85);
    group.add(bodyPivot, accentRing);
  } else if (recipe.archetype === 'orb') {
    bodyPivot.add(accentRing);
    group.add(bodyPivot);
  } else if (recipe.archetype === 'bolt') {
    // 3 swept aerodynamic arcane energy fins framing the faceted Bolt's tail wake
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(recipe.radius * 0.98, -recipe.length * 0.22);
    finShape.lineTo(recipe.radius * 0.46, recipe.length * 0.16);
    finShape.lineTo(0, recipe.length * 0.24);
    finShape.closePath();
    const finGeo = new THREE.ShapeGeometry(finShape);
    finGeo.rotateX(Math.PI / 2);
    extraGeos.push(finGeo);

    const finMat = createSpellShaderMaterial(preset, noiseTex, true, true);
    extraMats.push(finMat);

    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      const fin = new THREE.Mesh(finGeo, finMat);
      fin.position.z = recipe.length * 0.34;
      fin.rotation.z = ang;
      fin.renderOrder = 13;
      bodyPivot.add(fin);
    }

    // Crisp hex-halo collar encircling the Bolt's faceted warhead crown
    const hexRingGeo = new THREE.TorusGeometry(recipe.radius * 1.18, 0.052, 6, 6);
    extraGeos.push(hexRingGeo);
    const hexRing = new THREE.Mesh(hexRingGeo, accentMat);
    hexRing.position.z = recipe.length * 0.62;
    hexRing.renderOrder = 13;
    bodyPivot.add(hexRing);

    accentRing.position.z = recipe.length * 0.22;
    accentRing.scale.setScalar(0.86);
    group.add(bodyPivot, accentRing);
  } else {
    accentRing.position.z = 0.08;
    group.add(bodyPivot, accentRing);
  }

  const isWhirlBeam = form === 'whirl';
  let onUpdateRocks: DualShellSpellRig['onUpdateRocks'];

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

    // EARTH + WHIRL (Rocks in the Flow): 18 jagged tumbling boulders & pebbles streaming helically along the earthen torrent!
    if (isEarth) {
      const chunkGeo = buildFacetedRockGeometry(0.24, 0, 19, 1.18, 0.86, 1.05);
      const chunkMat = createEarthRockMaterial(textures, '#ffffff', 0.72);
      extraGeos.push(chunkGeo);
      extraMats.push(chunkMat);
      rockMaterials.push(chunkMat);

      const rockCount = 18;
      const chunkInstanced = new THREE.InstancedMesh(chunkGeo, chunkMat, rockCount);
      chunkInstanced.frustumCulled = false;
      chunkInstanced.renderOrder = 14;
      const palette = ['#dec09a', '#b68c61', '#886240', '#caa074', '#9a714a'];
      const cTmp = new THREE.Color();
      for (let i = 0; i < rockCount; i++) {
        cTmp.set(palette[i % palette.length]);
        chunkInstanced.setColorAt(i, cTmp);
      }
      if (chunkInstanced.instanceColor) chunkInstanced.instanceColor.needsUpdate = true;
      bodyPivot.add(chunkInstanced);

      onUpdateRocks = (elapsedSec, _opacity, surged) => {
        chunkMat.emissiveIntensity = (surged ? 1.65 : 0.72) + Math.sin(elapsedSec * 9.0) * 0.16;
        for (let i = 0; i < rockCount; i++) {
          // Stream continuously forward along the beam length [0..recipe.length] in a tight helical orbit
          const phase = (elapsedSec * (0.92 + (i % 4) * 0.12) + i / rockCount) % 1;
          const zPos = phase * recipe.length;
          const ang = phase * Math.PI * 6.4 + i * 2.1;
          const env = 0.78 + Math.sin(phase * Math.PI) * 0.42;
          const orbitR = recipe.radius * (1.02 + (i % 3) * 0.24) * env;
          _rockDummy.position.set(Math.cos(ang) * orbitR, Math.sin(ang) * orbitR, zPos);
          _rockDummy.rotation.set(elapsedSec * 5.2 + i, elapsedSec * 4.1 - i * 0.7, i * 1.1);
          const sc = (0.62 + (i % 4) * 0.24) * (0.55 + Math.sin(phase * Math.PI) * 0.55) * (surged ? 1.18 : 1.0);
          _rockDummy.scale.setScalar(sc);
          _rockDummy.updateMatrix();
          chunkInstanced.setMatrixAt(i, _rockDummy.matrix);
        }
        chunkInstanced.instanceMatrix.needsUpdate = true;
      };
    }
  } else if (isEarth && isOpenRibbon) {
    // EARTH + DASH / BASE (Rocks in the Flow): 9 jagged stone splinters riding & tumbling along the crescent wave arc!
    const shardGeo = buildFacetedRockGeometry(0.22, 0, 37, 0.82, 1.38, 0.92);
    const shardMat = createEarthRockMaterial(textures, '#ffffff', 0.8);
    extraGeos.push(shardGeo);
    extraMats.push(shardMat);
    rockMaterials.push(shardMat);

    const shardCount = 9;
    const shardInstanced = new THREE.InstancedMesh(shardGeo, shardMat, shardCount);
    shardInstanced.frustumCulled = false;
    shardInstanced.renderOrder = 14;
    const palette = ['#e4c7a1', '#b98e62', '#87603e', '#d1a77a'];
    const cTmp = new THREE.Color();
    for (let i = 0; i < shardCount; i++) {
      cTmp.set(palette[i % palette.length]);
      shardInstanced.setColorAt(i, cTmp);
    }
    if (shardInstanced.instanceColor) shardInstanced.instanceColor.needsUpdate = true;
    bodyPivot.add(shardInstanced);

    auraGeo.computeBoundingBox();
    const maxZ = auraGeo.boundingBox ? auraGeo.boundingBox.max.z : recipe.length;
    onUpdateRocks = (elapsedSec, _opacity, surged) => {
      shardMat.emissiveIntensity = (surged ? 1.7 : 0.8) + Math.sin(elapsedSec * 8.5) * 0.16;
      for (let i = 0; i < shardCount; i++) {
        const u = (i + 0.5) / shardCount;
        const arc = (u - 0.5) * 0.86 * Math.PI;
        const edgeBow = Math.cos(arc);
        // Embed shards along the leading crescent rim + staggered trailing stone chips
        const trail = i % 2 === 0 ? 0.08 : -0.34 - (i % 3) * 0.14;
        const yPos = Math.sin(arc) * recipe.radius * 1.18;
        const zPos = Math.max(0.08, maxZ * (0.58 + edgeBow * 0.38) + trail);
        const xPos = Math.sin(elapsedSec * 6.0 + i * 1.7) * 0.22 + (i % 2 === 0 ? 0.14 : -0.14);
        _rockDummy.position.set(xPos, yPos, zPos);
        _rockDummy.rotation.set(elapsedSec * 6.5 + i * 1.3, elapsedSec * 5.0 - i, arc * 0.6);
        const sc = (0.72 + (i % 3) * 0.26) * (0.65 + edgeBow * 0.45) * (surged ? 1.16 : 1.0);
        _rockDummy.scale.setScalar(sc);
        _rockDummy.updateMatrix();
        shardInstanced.setMatrixAt(i, _rockDummy.matrix);
      }
      shardInstanced.instanceMatrix.needsUpdate = true;
    };
  }

  if (element === 'LIGHTNING') {
    // ── LIGHT-BLUE ELECTRIC ARCS & TESLA BARRIER DETAIL ACROSS EVERY LIGHTNING FORM ──
    const boltCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f0f9ff'),
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const boltGlowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#38bdf8'),
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    extraMats.push(boltCoreMat, boltGlowMat);

    const boltMeshes: Array<{ mesh: THREE.Mesh; baseRotZ: number; phase: number; isCore: boolean }> = [];

    if (isWall) {
      // High-voltage Tesla plasma fence: twin glowing corner pylons + 6 snapping horizontal arcs!
      const pylonGeo = new THREE.CylinderGeometry(0.08, 0.13, 2.35, 6);
      pylonGeo.rotateX(Math.PI / 2);
      pylonGeo.translate(0, 0, 1.18);
      const capGeo = new THREE.OctahedronGeometry(0.18, 0);
      extraGeos.push(pylonGeo, capGeo);

      for (const side of [-1, 1]) {
        const pylon = new THREE.Mesh(pylonGeo, boltGlowMat);
        pylon.position.x = side * 0.92;
        pylon.renderOrder = 14;
        const cap = new THREE.Mesh(capGeo, boltCoreMat);
        cap.position.set(side * 0.92, 0, 2.38);
        cap.renderOrder = 15;
        bodyPivot.add(pylon, cap);
      }

      for (let i = 0; i < 6; i++) {
        const zH = 0.28 + i * 0.36;
        const arcGeo = buildLightningArcGeometry(
          new THREE.Vector3(-0.92, 0, zH),
          new THREE.Vector3(0.92, 0, zH + (i % 2 === 0 ? 0.08 : -0.08)),
          7,
          0.18,
          i % 2 === 0 ? 0.038 : 0.052,
          17 + i * 11,
        );
        extraGeos.push(arcGeo);
        const arcMesh = new THREE.Mesh(arcGeo, i % 2 === 0 ? boltCoreMat : boltGlowMat);
        arcMesh.renderOrder = i % 2 === 0 ? 15 : 14;
        bodyPivot.add(arcMesh);
        boltMeshes.push({ mesh: arcMesh, baseRotZ: 0, phase: i * 1.4, isCore: i % 2 === 0 });
      }
    } else if (recipe.archetype === 'orb') {
      // Ball lightning: 6 crackling radial arcs orbiting & snapping around the pressurized sphere
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const rInner = recipe.radius * 0.72;
        const rOuter = recipe.radius * 1.52;
        const arcGeo = buildLightningArcGeometry(
          new THREE.Vector3(Math.cos(ang) * rInner, Math.sin(ang) * rInner, -0.35),
          new THREE.Vector3(Math.cos(ang + 1.15) * rOuter, Math.sin(ang + 1.15) * rOuter, 0.35),
          6,
          0.22,
          i % 2 === 0 ? 0.036 : 0.048,
          41 + i * 13,
        );
        extraGeos.push(arcGeo);
        const arcMesh = new THREE.Mesh(arcGeo, i % 2 === 0 ? boltCoreMat : boltGlowMat);
        arcMesh.renderOrder = i % 2 === 0 ? 15 : 14;
        bodyPivot.add(arcMesh);
        boltMeshes.push({ mesh: arcMesh, baseRotZ: ang, phase: i * 1.7, isCore: i % 2 === 0 });
      }
    } else if (recipe.archetype === 'crescent') {
      // Lightning Dash crescent: jagged thunderbolt arcs crackling along the sweeping blade arc
      for (let i = 0; i < 5; i++) {
        const a0 = -0.95 + i * 0.42;
        const a1 = a0 + 0.55;
        const rArc = recipe.radius * 1.08;
        const arcGeo = buildLightningArcGeometry(
          new THREE.Vector3((i % 2 === 0 ? 1 : -1) * 0.14, Math.sin(a0) * rArc, recipe.length * 0.48),
          new THREE.Vector3((i % 2 === 0 ? -1 : 1) * 0.14, Math.sin(a1) * rArc, recipe.length * 0.88),
          5,
          0.16,
          i % 2 === 0 ? 0.032 : 0.044,
          71 + i * 7,
        );
        extraGeos.push(arcGeo);
        const arcMesh = new THREE.Mesh(arcGeo, i % 2 === 0 ? boltCoreMat : boltGlowMat);
        arcMesh.renderOrder = i % 2 === 0 ? 15 : 14;
        bodyPivot.add(arcMesh);
        boltMeshes.push({ mesh: arcMesh, baseRotZ: 0, phase: i * 1.1, isCore: i % 2 === 0 });
      }
    } else {
      // Railgun Lightning Lance (condense), Twin-Coil Beam (whirl), or Thunderbolt Dart (base)
      const arcCount = form === 'whirl' ? 6 : 4;
      const isConeLance = form === 'condense';
      const rad = recipe.radius * (form === 'whirl' ? 1.24 : isConeLance ? 1.16 : 1.05);
      for (let i = 0; i < arcCount; i++) {
        const ang = (i / arcCount) * Math.PI * 2;
        const startRad = isConeLance ? rad * 1.04 : rad * 0.9;
        const endRad = isConeLance ? rad * 0.1 : rad * 0.35;
        const arcGeo = buildLightningArcGeometry(
          new THREE.Vector3(Math.cos(ang) * startRad, Math.sin(ang) * startRad, isConeLance ? 0.14 : 0.06),
          new THREE.Vector3(Math.cos(ang + 0.35) * endRad, Math.sin(ang + 0.35) * endRad, recipe.length * 0.98),
          form === 'whirl' ? 9 : 7,
          form === 'whirl' ? 0.24 : isConeLance ? 0.15 : 0.19,
          i % 2 === 0 ? 0.035 : 0.05,
          101 + i * 19,
        );
        extraGeos.push(arcGeo);
        const arcMesh = new THREE.Mesh(arcGeo, i % 2 === 0 ? boltCoreMat : boltGlowMat);
        arcMesh.renderOrder = i % 2 === 0 ? 15 : 14;
        bodyPivot.add(arcMesh);
        boltMeshes.push({ mesh: arcMesh, baseRotZ: ang, phase: i * 1.35, isCore: i % 2 === 0 });
      }
    }

    onUpdateRocks = (elapsedSec, opacity, surged) => {
      boltCoreMat.color.set(surged ? '#fef9c3' : '#f0f9ff');
      boltGlowMat.color.set(surged ? '#facc15' : '#38bdf8');
      const strobe = 0.72 + Math.abs(Math.sin(elapsedSec * 29.0)) * 0.28;
      boltCoreMat.opacity = Math.max(0, Math.min(1, opacity * strobe));
      boltGlowMat.opacity = Math.max(0, Math.min(0.92, opacity * (0.62 + strobe * 0.3)));

      for (let i = 0; i < boltMeshes.length; i++) {
        const b = boltMeshes[i];
        const flicker = Math.sin(elapsedSec * 38.0 + b.phase * 5.7);
        b.mesh.visible = flicker > -0.68 || b.isCore;
        if (isWall) {
          b.mesh.position.y = Math.sin(elapsedSec * 26.0 + b.phase) * 0.07;
          b.mesh.scale.set(1, 1 + Math.sin(elapsedSec * 32.0 + b.phase) * 0.25, 1);
        } else if (recipe.archetype === 'orb') {
          b.mesh.rotation.set(
            elapsedSec * 6.5 + b.phase,
            elapsedSec * 5.2 - b.phase,
            b.baseRotZ + elapsedSec * 4.4,
          );
        } else if (recipe.archetype === 'crescent') {
          b.mesh.position.x = Math.sin(elapsedSec * 34.0 + b.phase) * 0.06;
        } else {
          b.mesh.rotation.z = Math.floor(elapsedSec * 14.0 + b.phase) * 0.55;
        }
      }
    };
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
    onUpdateRocks,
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
 * Updates shader uniforms and any embedded Earth rock instances on a DualShellSpellRig without allocating objects.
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
  rig.accentMat.opacity = Math.max(
    0,
    Math.min(rig.isSolidRockWall ? 0.55 : 0.95, opacity * (1 - dissolve * 0.9)),
  );
  rig.onUpdateRocks?.(elapsedSec, opacity, surged);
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
