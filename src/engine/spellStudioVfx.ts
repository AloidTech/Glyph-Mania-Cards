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
  | 'low-hero'
  | 'tight-arc'
  | 'overhead-summon'
  | 'portal-closeup'
  | 'diagonal-crane';

export type TravelSlowMoCameraPreset =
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
  /** Shot 1: Summon & initial launch around the caster and directional glyph portal. */
  activation: ActivationCameraPreset;
  /** Shot 2: Clear travel framing spanning slow-mo window and approach across the runway. */
  travel: TravelSlowMoCameraPreset;
  /** Shot 3: Dedicated hit impact camera around the struck defender. */
  impact: ImpactCameraPreset;
  /** Shot 4+: Follow-up / multi-hit camera presets (Whirl wave-sustain, Stage 2 approach & impact). */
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

const ACTIVATION_CAMERA_POOL: readonly ActivationCameraPreset[] = [
  'low-hero',
  'tight-arc',
  'overhead-summon',
  'portal-closeup',
  'diagonal-crane',
];
const TRAVEL_SLOWMO_CAMERA_POOL: readonly TravelSlowMoCameraPreset[] = [
  'parry-symmetric',
  'overhead-tactical',
  'low-ground-skimmer',
  'aerial-diagonal',
  'orbit-drift',
];
const IMPACT_CAMERA_POOL: readonly ImpactCameraPreset[] = [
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

  const impact = pickRandomImpactPreset();
  const sustain = pickRandomImpactPreset([impact]);
  const stage2Approach = pickRandomImpactPreset([impact, sustain]);
  const stage2Impact = pickRandomImpactPreset([impact, sustain, stage2Approach]);

  return {
    activation,
    travel,
    impact,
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
    colorCore: '#fff59d',
    colorMid: '#ff4d00',
    colorEdge: '#d91e00',
    scrollX: 0.16,
    scrollY: -2.85,
    volatility: 0.48,
    glow: 1.08,
    fresnel: 1.65,
    dissolve: 0.14,
    particleCore: '#ffea5a',
    particleMid: '#ff3300',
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
    colorCore: '#f8fafc',
    colorMid: '#94a3b8',
    colorEdge: '#475569',
    scrollX: 0.85,
    scrollY: -2.05,
    volatility: 0.48,
    glow: 1.18,
    fresnel: 2.25,
    dissolve: 0.16,
    particleCore: '#ffffff',
    particleMid: '#cbd5e1',
  },
  LIGHTNING: {
    noise: 'voronoi',
    colorCore: '#fae8ff',
    colorMid: '#c084fc',
    colorEdge: '#7e22ce',
    scrollX: 0.85,
    scrollY: -2.8,
    volatility: 0.45,
    glow: 1.48,
    fresnel: 2.35,
    dissolve: 0.12,
    particleCore: '#f3e8ff',
    particleMid: '#a855f7',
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
  uniform float uMotion;

  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  void main() {
    vUv = vec2(uv.x, uv.y * uUvScaleY);
    float timeSpeed = 1.0 + clamp(uMotion, 0.0, 1.5) * 0.85;
    vec2 sUv = vUv + uScroll * (uTime * timeSpeed);
    float n = texture2D(uMap, sUv).r;
    float disp = (uIsCore > 0.5 ? uDisplace * 0.35 : uDisplace) * (1.0 + clamp(uMotion, 0.0, 1.0) * 0.25);
    vec3 pos = position + normal * (n - 0.5) * disp;
    // Subtle aerodynamic slipstream pull toward -Z when projectile is in high-speed motion
    float wakeMask = clamp(-normal.z * 0.5 + 0.5, 0.0, 1.0);
    pos.z -= clamp(uMotion, 0.0, 1.0) * wakeMask * (n * 0.24);
    vLocalPos = pos;
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

/**
 * Spell Studio Dual-Shell Fragment Shader:
 * Dual counter-scrolling noise layers + Fresnel rim + smoothstep dissolve with
 * incandescent hot edge + 3-stop energy gradient (Edge -> Mid -> Core) + optional Cel-Fire banding + Surge boost.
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
  uniform float uCelStep;
  uniform float uMotion;

  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  void main() {
    float speedMult = 1.0 + clamp(uMotion, 0.0, 1.5) * 0.9;
    vec2 uv1 = vUv + uScroll * (uTime * speedMult);
    vec2 uv2 = vUv * 1.6 - uScroll * vec2(-0.55, 0.7) * (uTime * speedMult);
    float n1 = texture2D(uMap, uv1).r;
    float n2 = texture2D(uMap, uv2).r;
    float energy = clamp(n1 * 0.65 + n2 * 0.55, 0.0, 1.0);

    float ndotv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
    float fresnel = pow(1.0 - clamp(ndotv, 0.0, 1.0), max(0.5, uFresnel));
    float combined = clamp(energy * 0.85 + fresnel * 0.62, 0.0, 1.0);

    vec3 edgeCol = uColorEdge;
    vec3 midCol = uColorMid;
    vec3 coreCol = uColorCore;
    vec3 goldGlow = vec3(1.0, 0.85, 0.2);
    float goldRim = pow(1.0 - clamp(ndotv, 0.0, 1.0), 1.35) * uSurge;

    if (uCelStep > 0.5) {
      // Earth-Whirl-style inside-out fire contrast:
      // - Inner core (uIsCore > 0.5): bright saturated golden-yellow showing strongly inside/front.
      // - Outer shell (uCelStep ~= 1.0): rich crimson-red & fiery orange with crisp flame cutouts
      //   exposing the yellow core inside even when uDissolve is 0 during flight.
      // - Outer flares/ribbons (uCelStep > 1.5): jagged red-dominant flares with fiery orange inner licks.
      float flameEnergy = clamp(n1 * 0.56 + n2 * 0.50, 0.0, 1.0);
      if (uIsCore > 0.5) {
        float coreFade = 1.0 - smoothstep(0.56, 0.94, uDissolve);
        if (coreFade * uOpacity < 0.05) discard;
        float coreBand = clamp(flameEnergy * 0.85 + (1.0 - fresnel) * 0.28, 0.0, 1.0);
        vec3 col = mix(edgeCol, midCol, smoothstep(0.16, 0.30, coreBand));
        col = mix(col, coreCol, smoothstep(0.36, 0.52, coreBand));
        col *= uGlow * (0.94 + (1.0 - fresnel) * 0.08);
        // Clamp crest luminance so golden-yellow stays vivid yellow instead of saturating to white
        col = mix(col, min(col, vec3(1.12, 0.96, 0.54)), 1.0 - uSurge * 0.5);
        gl_FragColor = vec4(col, clamp(coreFade * uOpacity, 0.0, 1.0));
      } else {
        float cutoutStart = uCelStep > 1.5
          ? clamp(0.18 + uDissolve * 0.78, 0.0, 0.95)
          : clamp(0.40 + uDissolve * 0.58, 0.0, 0.95);
        float alpha = smoothstep(cutoutStart, cutoutStart + 0.08, flameEnergy);
        if (alpha < 0.34) discard;
        float outerBand = clamp(flameEnergy * 0.86 - fresnel * 0.24, 0.0, 1.0);
        float b1 = smoothstep(0.40, 0.50, outerBand);
        float b2 = smoothstep(0.66, 0.76, outerBand);
        vec3 col = mix(edgeCol, midCol, b1);
        col = mix(col, coreCol, b2 * 0.85);
        col *= uGlow * (0.94 + (1.0 - fresnel) * 0.08 + clamp(uMotion, 0.0, 1.0) * 0.04);
        col = mix(col, min(col, vec3(1.10, 0.88, 0.46)), 1.0 - uSurge * 0.5);
        // Subtle radiant gold rim glow when surged without altering inner elemental bands
        col = mix(col, goldGlow * 1.15, smoothstep(0.45, 0.88, goldRim) * 0.72);
        col += goldGlow * (goldRim * 0.24);
        gl_FragColor = vec4(col, smoothstep(0.34, 0.54, alpha) * uOpacity);
      }
      return;
    }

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
      // Radiant gold rim glow along outer edges when surged while preserving authentic spell color inside
      col = mix(col, goldGlow * 1.28, smoothstep(0.42, 0.88, goldRim) * 0.78);
      col += goldGlow * (goldRim * 0.34);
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
  uniform float uSurge;

  void main() {
    vec2 sUv = vec2(uv.x, uv.y * uUvScaleY) + uScroll * uTime;
    float n = texture2D(uMap, sUv).r;
    vec3 scaledN = vec3(normal.x, normal.y, normal.z * uZNormalScale);
    float width = uOutlineWidth * (1.0 + uSurge * 0.85);
    vec3 pos = position + scaledN * ((n - 0.5) * uDisplace + width);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

export const SPELL_OUTLINE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform float uDissolve;
  uniform float uSurge;

  void main() {
    float fade = (1.0 - smoothstep(0.32, 0.78, uDissolve)) * uOpacity;
    if (fade < 0.05) discard;
    vec3 inkCol = vec3(0.08, 0.07, 0.11);
    vec3 goldCol = vec3(1.0, 0.85, 0.18);
    vec3 outCol = mix(inkCol, goldCol, uSurge);
    float outAlpha = mix(fade * 0.94, min(1.0, fade * 1.04), uSurge);
    gl_FragColor = vec4(outCol, outAlpha);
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
      uCelStep: { value: 0.0 },
      uMotion: { value: 0.0 },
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
      uSurge: { value: 0.0 },
    },
  });
}

const CRYSTALLINE_LIGHTNING_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uMotion;
  uniform float uUvScaleY;
  uniform float uLayerMode;

  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  void main() {
    vUv = vec2(uv.x, uv.y * uUvScaleY);
    vec3 p = position;
    if (uLayerMode > 1.5) {
      // Soft atmospheric blue bloom shell expands gently with motion/pulse
      float bloomPush = 0.05 + sin(uTime * 10.0) * 0.015 + clamp(uMotion, 0.0, 1.0) * 0.03;
      p += normal * bloomPush;
    }
    vLocalPos = p;
    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const CRYSTALLINE_LIGHTNING_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform sampler2D uMap;
  uniform float uDissolve;
  uniform float uOpacity;
  uniform float uSurge;
    uniform float uLayerMode; // 0.0 = inner incandescent white-lavender core, 1.0 = translucent electric-purple crystal, 2.0 = soft violet bloom scatter
    uniform float uMotion;

    varying vec2 vUv;
    varying vec3 vNormalView;
    varying vec3 vViewDir;
    varying vec3 vLocalPos;

    void main() {
      vec3 N = normalize(vNormalView);
      vec3 V = normalize(vViewDir);
      float ndotv = abs(dot(N, V));
      float speed = 1.0 + clamp(uMotion, 0.0, 1.2) * 0.75;

      // Smooth flowing crystalline internal energy caustics
      float n1 = texture2D(uMap, vUv * 1.15 + vec2(0.18, -0.55) * (uTime * speed)).r;
      float n2 = texture2D(uMap, vUv * 2.1 - vec2(-0.24, 0.42) * (uTime * speed)).r;
      float caustic = clamp(n1 * 0.58 + n2 * 0.42, 0.0, 1.0);

      vec3 deepSky = vec3(0.28, 0.05, 0.58);
      vec3 skyBlue = vec3(0.60, 0.16, 0.96);
      vec3 brightCyan = vec3(0.85, 0.52, 1.0);
      vec3 pureWhite = vec3(0.99, 0.94, 1.0);
      vec3 goldGlow = vec3(1.0, 0.85, 0.2);

    if (uLayerMode < 0.5) {
      // Inner incandescent core: blinding white-pink center fading to luminous violet edge
      float fade = (1.0 - smoothstep(0.55, 0.95, uDissolve)) * uOpacity;
      if (fade < 0.04) discard;
      float coreHot = pow(clamp(ndotv, 0.0, 1.0), 0.68);
      vec3 col = mix(brightCyan * 1.24, pureWhite * 1.38, smoothstep(0.2, 0.68, coreHot + caustic * 0.15));
      gl_FragColor = vec4(col, clamp(fade, 0.0, 1.0));
      return;
    }

    if (uLayerMode > 1.5) {
      // Soft atmospheric violet glow halo (adds golden outer aura on surge)
      float scatter = pow(clamp(ndotv, 0.0, 1.0), 1.55);
      float outerHalo = pow(1.0 - clamp(ndotv, 0.0, 1.0), 1.35) * uSurge;
      float pulse = 0.88 + 0.12 * sin(uTime * 11.0);
      float alpha = clamp(scatter * 0.5 + outerHalo * 0.34, 0.0, 0.84) * pulse * (1.0 - smoothstep(0.4, 0.92, uDissolve)) * uOpacity;
      if (alpha < 0.015) discard;
      vec3 col = mix(skyBlue, brightCyan, scatter * 0.65 + caustic * 0.22) * 1.32;
      col = mix(col, goldGlow * 1.28, smoothstep(0.25, 0.75, outerHalo) * 0.85);
      gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.82));
      return;
    }

    // Smooth luminous purple plasma shell (minimal hard crystal faceting)
    vec3 L1 = normalize(vec3(0.48, 0.78, 0.42));
    float softLight = dot(N, L1) * 0.25 + 0.75;
    float fresnel = pow(1.0 - clamp(ndotv, 0.0, 1.0), 1.5);
    float goldRim = pow(1.0 - clamp(ndotv, 0.0, 1.0), 1.45) * uSurge;
    vec3 H = normalize(L1 + V);
    float spec = pow(max(0.0, dot(N, H)), 14.0) * 0.55;
    float internalGlow = pow(clamp(ndotv, 0.0, 1.0), 1.15) * (0.58 + caustic * 0.32);

    vec3 bodyCol = mix(deepSky, skyBlue, smoothstep(0.42, 0.94, softLight));
    bodyCol = mix(bodyCol, brightCyan, clamp(internalGlow * 0.68 + fresnel * 0.82, 0.0, 1.0));
    bodyCol += pureWhite * (spec * 0.68 + pow(fresnel, 2.6) * 0.52);
    bodyCol *= 1.16;
    // Crisp golden outline/rim glow when surged while preserving authentic purple arcs inside
    bodyCol = mix(bodyCol, goldGlow * 1.32, smoothstep(0.45, 0.88, goldRim) * 0.82);
    bodyCol += goldGlow * (goldRim * 0.28);

    float alpha = (0.62 + fresnel * 0.3 + spec * 0.14) * (1.0 - smoothstep(0.5, 0.96, uDissolve)) * uOpacity;
    if (alpha < 0.03) discard;
    gl_FragColor = vec4(bodyCol, clamp(alpha, 0.0, 0.96));
  }
`;

/**
 * Creates a stylized 3D fantasy crystalline plasma ShaderMaterial for the redesigned Lightning element.
 */
export function createCrystallineLightningMaterial(
  noiseTexture: THREE.Texture,
  layerMode: 'core' | 'crystal' | 'bloom',
  doubleSided = false,
): THREE.ShaderMaterial {
  const modeVal = layerMode === 'core' ? 0.0 : layerMode === 'bloom' ? 2.0 : 1.0;
  return new THREE.ShaderMaterial({
    vertexShader: CRYSTALLINE_LIGHTNING_VERTEX_SHADER,
    fragmentShader: CRYSTALLINE_LIGHTNING_FRAGMENT_SHADER,
    transparent: true,
    // Keep depthWrite false so the Pass 2 depth-edge ink outline never draws black lines over lightning cores.
    depthWrite: false,
    side: doubleSided || layerMode === 'crystal' ? THREE.DoubleSide : THREE.FrontSide,
    blending: layerMode === 'bloom' ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uMap: { value: noiseTexture },
      uDissolve: { value: 0.0 },
      uOpacity: { value: 1.0 },
      uSurge: { value: 0.0 },
      uUvScaleY: { value: 1.0 },
      uLayerMode: { value: modeVal },
      uMotion: { value: 0.0 },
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
 * Builds a jagged, spiky, fractured basalt fang-lance anchored at z = 0 extending to z = +length
 * for Earth Condense spells.
 */
function buildEarthSolidLanceGeometry(radius: number, length: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.02, 0),
    new THREE.Vector2(radius * 1.18, length * 0.06),
    new THREE.Vector2(radius * 0.84, length * 0.14),
    new THREE.Vector2(radius * 1.08, length * 0.24),
    new THREE.Vector2(radius * 0.66, length * 0.34),
    new THREE.Vector2(radius * 0.9, length * 0.46),
    new THREE.Vector2(radius * 0.48, length * 0.58),
    new THREE.Vector2(radius * 0.66, length * 0.69),
    new THREE.Vector2(radius * 0.28, length * 0.82),
    new THREE.Vector2(radius * 0.36, length * 0.89),
    new THREE.Vector2(0.02, length),
  ];
  const base = new THREE.LatheGeometry(pts, 6);
  base.rotateX(Math.PI / 2);
  const geo = base.toNonIndexed();
  base.dispose();

  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const r = Math.hypot(v.x, v.y);
    if (r > 0.05 && v.z < length * 0.97) {
      const ang = Math.atan2(v.y, v.x);
      // Sharp alternating ridges & deep angular gouges for a fractured stone silhouette
      const hFrac = Math.min(1, Math.max(0, v.z / Math.max(0.001, length)));
      const spikeHash = Math.sin(ang * 3.0 + Math.floor(hFrac * 9.0) * 2.15);
      const notch = Math.cos(ang * 5.0 - hFrac * 18.0);
      const crag = 1 + spikeHash * 0.24 + notch * 0.14;
      const zShift = (spikeHash * 0.045 * (1 - hFrac * 0.5)) * length;
      pos.setXYZ(i, v.x * crag, v.y * crag, Math.max(0, Math.min(length, v.z + zShift)));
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
  /** True for the redesigned swept-tongue Fireball comet (keeps flame cowl oriented backward while rolling). */
  isFireComet?: boolean;
  /** Optional per-frame updater for embedded tumbling rocks, motion tails, solid rock glow, & multi-bolt electricity. */
  onUpdateRocks?: (
    elapsedSec: number,
    opacity: number,
    surged: boolean,
    dissolve?: number,
    motion?: number,
  ) => void;
  length: number;
  preset: SpellEffectPreset;
  dispose: () => void;
}

export interface BoltPathSpec {
  start: THREE.Vector3;
  end: THREE.Vector3;
  segments: number;
  jitter: number;
  radius: number;
  seed: number;
  forkCount?: number;
  taperEnds?: boolean;
}

const _boltUpY = new THREE.Vector3(0, 1, 0);
const _boltUpX = new THREE.Vector3(1, 0, 0);
const _boltTan = new THREE.Vector3();
const _boltBin = new THREE.Vector3();
const _boltNrm = new THREE.Vector3();

function pseudoRand(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Generates sharp angular zigzag points + optional forked offshoots, then extrudes
 * them into a faceted 4-sided diamond prism mesh merged into a single fast BufferGeometry.
 */
export function buildMergedFacetedBoltsGeometry(specs: BoltPathSpec[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];

  const appendChain = (pts: THREE.Vector3[], baseRadius: number, taperEnds: boolean) => {
    if (pts.length < 2) return;
    const baseVertex = positions.length / 3;
    const lastIdx = pts.length - 1;

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(lastIdx, i + 1)];
      _boltTan.subVectors(next, prev);
      if (_boltTan.lengthSq() < 1e-8) {
        _boltTan.set(0, 0, 1);
      } else {
        _boltTan.normalize();
      }
      const refAxis = Math.abs(_boltTan.y) > 0.88 ? _boltUpX : _boltUpY;
      _boltBin.crossVectors(_boltTan, refAxis).normalize();
      _boltNrm.crossVectors(_boltTan, _boltBin).normalize();

      const t = i / lastIdx;
      const taper = taperEnds
        ? 0.05 + Math.pow(Math.sin(t * Math.PI), 0.7) * 0.95
        : 0.06 + (1 - t * 0.9) * 0.94;
      const r = Math.max(0.005, baseRadius * taper);

      // 4 sharp diamond prism corners around the bolt spine
      positions.push(
        p.x + _boltBin.x * r,
        p.y + _boltBin.y * r,
        p.z + _boltBin.z * r,
        p.x + _boltNrm.x * r,
        p.y + _boltNrm.y * r,
        p.z + _boltNrm.z * r,
        p.x - _boltBin.x * r,
        p.y - _boltBin.y * r,
        p.z - _boltBin.z * r,
        p.x - _boltNrm.x * r,
        p.y - _boltNrm.y * r,
        p.z - _boltNrm.z * r,
      );
    }

    for (let i = 0; i < lastIdx; i++) {
      const r0 = baseVertex + i * 4;
      const r1 = baseVertex + (i + 1) * 4;
      for (let side = 0; side < 4; side++) {
        const nextSide = (side + 1) % 4;
        const a = r0 + side;
        const b = r0 + nextSide;
        const c = r1 + side;
        const d = r1 + nextSide;
        indices.push(a, c, b, b, c, d);
      }
    }
    // Cap start & end tips cleanly
    indices.push(
      baseVertex,
      baseVertex + 2,
      baseVertex + 1,
      baseVertex,
      baseVertex + 3,
      baseVertex + 2,
    );
    const tail = baseVertex + lastIdx * 4;
    indices.push(tail, tail + 1, tail + 2, tail, tail + 2, tail + 3);
  };

  for (let sIdx = 0; sIdx < specs.length; sIdx++) {
    const spec = specs[sIdx];
    const dir = new THREE.Vector3().subVectors(spec.end, spec.start);
    const totalLen = dir.length();
    if (totalLen < 1e-4) continue;
    const dirNorm = dir.clone().divideScalar(totalLen);
    const refAxis = Math.abs(dirNorm.y) > 0.85 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const perpA = new THREE.Vector3().crossVectors(dirNorm, refAxis).normalize();
    const perpB = new THREE.Vector3().crossVectors(dirNorm, perpA).normalize();

    const segs = Math.max(3, spec.segments);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= segs; i++) {
      const rawT = i / segs;
      // Irregular axial spacing makes knees snap at sharp asymmetric lightning angles
      const tShift =
        i > 0 && i < segs
          ? (pseudoRand(spec.seed + i * 29.1) - 0.5) * (0.42 / segs)
          : 0;
      const t = Math.max(0, Math.min(1, rawT + tShift));
      const p = new THREE.Vector3().lerpVectors(spec.start, spec.end, t);
      if (i > 0 && i < segs) {
        const env = 0.45 + 0.55 * Math.sin(t * Math.PI);
        const signA = i % 2 === 0 ? 1 : -1;
        const signB = (i + sIdx) % 2 === 0 ? -1 : 1;
        const bigKnee = i === Math.floor(segs * 0.45) || i === Math.floor(segs * 0.72) ? 1.32 : 1.0;
        const randA = (0.68 + pseudoRand(spec.seed + i * 17.3) * 0.95) * bigKnee;
        const randB = 0.4 + pseudoRand(spec.seed + i * 31.7 + 9) * 0.92;
        p.addScaledVector(perpA, signA * spec.jitter * env * randA);
        p.addScaledVector(perpB, signB * spec.jitter * 0.82 * env * randB);
      }
      pts.push(p);
    }

    appendChain(pts, spec.radius, spec.taperEnds ?? true);

    const forks = spec.forkCount ?? 0;
    for (let f = 0; f < forks; f++) {
      const pivotIdx = Math.max(
        1,
        Math.min(pts.length - 2, Math.floor((0.22 + pseudoRand(spec.seed + f * 41.1) * 0.54) * segs)),
      );
      const forkOrigin = pts[pivotIdx];
      const ang = pseudoRand(spec.seed + f * 53.9) * Math.PI * 2;
      const spread = 0.54 + pseudoRand(spec.seed + f * 19.3) * 0.56;
      const forkDir = dirNorm
        .clone()
        .multiplyScalar(0.72)
        .addScaledVector(perpA, Math.cos(ang) * spread)
        .addScaledVector(perpB, Math.sin(ang) * spread)
        .normalize();
      const forkLen = totalLen * (0.28 + pseudoRand(spec.seed + f * 71.7) * 0.26);
      const forkEnd = forkOrigin.clone().addScaledVector(forkDir, forkLen);
      const fPerpA = new THREE.Vector3().crossVectors(forkDir, refAxis);
      if (fPerpA.lengthSq() < 1e-4) fPerpA.set(1, 0, 0);
      fPerpA.normalize();
      const fPerpB = new THREE.Vector3().crossVectors(forkDir, fPerpA).normalize();

      const forkPts: THREE.Vector3[] = [];
      const fSegs = 4;
      for (let k = 0; k <= fSegs; k++) {
        const ft = k / fSegs;
        const fp = new THREE.Vector3().lerpVectors(forkOrigin, forkEnd, ft);
        if (k > 0 && k < fSegs) {
          const fs = k % 2 === 0 ? 1 : -1;
          fp.addScaledVector(
            fPerpA,
            fs * spec.jitter * 0.72 * (0.75 + pseudoRand(spec.seed + f * 11 + k) * 0.65),
          );
          fp.addScaledVector(fPerpB, -fs * spec.jitter * 0.52);
        }
        forkPts.push(fp);
      }
      appendChain(forkPts, spec.radius * 0.66, false);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export interface StylizedArcChainSpec {
  points: THREE.Vector3[];
  radius: number;
  taperBothEnds?: boolean;
}

/**
 * Extrudes curved or angular 3D lightning polylines into crisp beveled 4-sided prisms
 * with razor-tapered ends for coiled lance arcs and orbital orb loops.
 */
export function buildStylizedArcChainGeometry(specs: StylizedArcChainSpec[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];

  for (let s = 0; s < specs.length; s++) {
    const { points: pts, radius: baseRadius, taperBothEnds = true } = specs[s];
    if (pts.length < 2) continue;
    const baseVertex = positions.length / 3;
    const lastIdx = pts.length - 1;

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(lastIdx, i + 1)];
      _boltTan.subVectors(next, prev);
      if (_boltTan.lengthSq() < 1e-8) {
        _boltTan.set(0, 0, 1);
      } else {
        _boltTan.normalize();
      }
      const refAxis = Math.abs(_boltTan.y) > 0.88 ? _boltUpX : _boltUpY;
      _boltBin.crossVectors(_boltTan, refAxis).normalize();
      _boltNrm.crossVectors(_boltTan, _boltBin).normalize();

      const t = i / lastIdx;
      const taper = taperBothEnds
        ? Math.max(0.03, Math.sin(t * Math.PI))
        : Math.max(0.03, 1 - t * 0.96);
      const r = Math.max(0.003, baseRadius * taper);

      positions.push(
        p.x + _boltBin.x * r,
        p.y + _boltBin.y * r,
        p.z + _boltBin.z * r,
        p.x + _boltNrm.x * r,
        p.y + _boltNrm.y * r,
        p.z + _boltNrm.z * r,
        p.x - _boltBin.x * r,
        p.y - _boltBin.y * r,
        p.z - _boltBin.z * r,
        p.x - _boltNrm.x * r,
        p.y - _boltNrm.y * r,
        p.z - _boltNrm.z * r,
      );
    }

    for (let i = 0; i < lastIdx; i++) {
      const r0 = baseVertex + i * 4;
      const r1 = baseVertex + (i + 1) * 4;
      for (let side = 0; side < 4; side++) {
        const nextSide = (side + 1) % 4;
        const a = r0 + side;
        const b = r0 + nextSide;
        const c = r1 + side;
        const d = r1 + nextSide;
        indices.push(a, c, b, b, c, d);
      }
    }
    indices.push(
      baseVertex,
      baseVertex + 2,
      baseVertex + 1,
      baseVertex,
      baseVertex + 3,
      baseVertex + 2,
    );
    const tail = baseVertex + lastIdx * 4;
    indices.push(tail, tail + 1, tail + 2, tail, tail + 2, tail + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds Image-1 style sculpted 3D faceted crystalline lightning lance geometry:
 * pointed diamond keel base -> flared swept star-crystal guard -> fluted concave crystalline spire -> razor tip.
 * Anchored at z = 0 extending along +Z to +length with flat-faceted beveled planes.
 */
export function buildCrystalLightningLanceGeometry(
  radius: number,
  length: number,
  starPoints = 6,
): THREE.BufferGeometry {
  const radialSegs = starPoints * 2;
  const rings = 14;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let zi = 0; zi <= rings; zi++) {
    const h = zi / rings; // 0 = base keel point, 1 = razor spear apex
    const z = h * length;

    let profile: number;
    let fluteDepth: number;
    if (h <= 0.13) {
      // Pointed diamond keel flaring sharply into the crystal crown base
      const t = h / 0.13;
      profile = 0.03 + 1.22 * Math.pow(t, 0.72);
      fluteDepth = 0.28 + 0.24 * t;
    } else {
      // Concave-curved crystalline spire tapering to razor tip
      const t = (h - 0.13) / 0.87;
      profile = 1.25 * Math.pow(Math.max(0.015, 1 - t), 1.38);
      fluteDepth = 0.52 * (1 - t * 0.55);
    }

    const twist = h * 0.28;
    for (let ai = 0; ai <= radialSegs; ai++) {
      const u = ai / radialSegs;
      const ang = u * Math.PI * 2 + twist;
      const isPeak = ai % 2 === 0;
      const starMult = isPeak ? 1.0 + fluteDepth * 0.26 : 1.0 - fluteDepth;
      const asym = 1.0 + (isPeak ? Math.sin(ai * 1.9) * 0.09 : 0);
      const rad = Math.max(0.014, radius * profile * starMult * asym);
      // Slight backward flare on base star points for the iconic Image-1 silhouette
      const zFlare = h > 0.08 && h < 0.22 && isPeak ? -length * 0.035 : 0;
      positions.push(Math.cos(ang) * rad, Math.sin(ang) * rad, Math.max(0, z + zFlare));
      uvs.push(u * 2.0, h);
    }
  }

  for (let zi = 0; zi < rings; zi++) {
    for (let ai = 0; ai < radialSegs; ai++) {
      const a = zi * (radialSegs + 1) + ai;
      const b = a + 1;
      const c = a + (radialSegs + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  indexed.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  indexed.setIndex(indices);
  // Convert to non-indexed flat crystal facets so every beveled ridge and valley catches light sharply
  const faceted = indexed.toNonIndexed();
  indexed.dispose();
  faceted.computeVertexNormals();
  faceted.computeBoundingBox();
  faceted.computeBoundingSphere();
  return faceted;
}

/**
 * Builds Image-2 style swirling angular beveled energy blade fins wrapping around a sphere of `radius`.
 */
export function buildOrbEnergyBladeShellGeometry(
  radius: number,
  bladeCount = 6,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const segs = 12;

  for (let b = 0; b < bladeCount; b++) {
    const phi0 = (b / bladeCount) * Math.PI * 2;
    const tiltX = ((b % 3) - 1) * 0.62 + (b % 2 === 0 ? 0.28 : -0.28);
    const tiltY = (b / bladeCount) * Math.PI;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(tiltX, tiltY, phi0));
    const baseVert = positions.length / 3;
    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    const pC = new THREE.Vector3();

    for (let i = 0; i <= segs; i++) {
      const f = i / segs;
      const theta = -Math.PI * 0.48 + f * Math.PI * 1.15;
      const env = Math.sin(f * Math.PI);
      const rIn = radius * (0.86 + env * 0.14);
      const rOut = radius * (0.94 + env * 0.28);
      const halfW = radius * (0.04 + env * 0.17);

      pA.set(Math.cos(theta) * rIn, Math.sin(theta) * rIn, -halfW).applyQuaternion(q);
      pB.set(Math.cos(theta) * rOut, Math.sin(theta) * rOut, 0).applyQuaternion(q);
      pC.set(Math.cos(theta) * rIn, Math.sin(theta) * rIn, halfW).applyQuaternion(q);

      positions.push(pA.x, pA.y, pA.z, pB.x, pB.y, pB.z, pC.x, pC.y, pC.z);
      uvs.push(0, f, 0.5, f, 1, f);
    }

    for (let i = 0; i < segs; i++) {
      const row0 = baseVert + i * 3;
      const row1 = baseVert + (i + 1) * 3;
      indices.push(row0, row1, row0 + 1, row0 + 1, row1, row1 + 1);
      indices.push(row0 + 1, row1 + 1, row0 + 2, row0 + 2, row1 + 1, row1 + 2);
    }
  }

  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  indexed.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  indexed.setIndex(indices);
  const faceted = indexed.toNonIndexed();
  indexed.dispose();
  faceted.computeVertexNormals();
  return faceted;
}

/**
 * Builds an elongated diamond-prism crystal fragment for floating energy shards.
 */
export function buildCrystalShardGeometry(size = 0.13): THREE.BufferGeometry {
  const raw = new THREE.OctahedronGeometry(size, 0);
  raw.scale(0.45, 0.34, 1.65);
  const faceted = raw.toNonIndexed();
  raw.dispose();
  faceted.computeVertexNormals();
  return faceted;
}

/**
 * Builds an enlarged, elongated barbed chevron spearhead + flared rear tail stabilizer + slightly zigzagging faceted central rod:
 * longer & wider pointed front blade (+Z = length), bold flared back section (0..0.25*length), and a subtly zigzagged central shaft.
 */
export function buildSketchLightningSpearheadGeometry(
  radius: number,
  length: number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];

  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, uA = 0.5, vA = 1, uB = 0, vB = 0, uC = 1, vC = 0) => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    uvs.push(uA, vA, uB, vB, uC, vC);
  };

  // 1. Enlarged & elongated front barbed chevron spearhead (spans 0.44*len -> 1.00*len)
  const wingW = radius * 1.44;
  const ridgeZ = length * 0.62;
  const barbZ = length * 0.44;
  const tipZ = length;
  const collarZ = length * 0.58;
  const ridgeThick = radius * 0.28;

  const wingDefs = [
    { angle: 0, wMult: 1.0, tMult: 1.0 },
    { angle: Math.PI / 2, wMult: 0.78, tMult: 0.88 },
  ];

  for (const wDef of wingDefs) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), wDef.angle);
    const w = wingW * wDef.wMult;
    const t = ridgeThick * wDef.tMult;

    const tip = new THREE.Vector3(0, 0, tipZ).applyQuaternion(q);
    const collar = new THREE.Vector3(0, 0, collarZ).applyQuaternion(q);
    const ridgeF = new THREE.Vector3(0, t, ridgeZ).applyQuaternion(q);
    const ridgeB = new THREE.Vector3(0, -t, ridgeZ).applyQuaternion(q);
    const barbPos = new THREE.Vector3(w, 0, barbZ).applyQuaternion(q);
    const barbNeg = new THREE.Vector3(-w, 0, barbZ).applyQuaternion(q);
    const notchPos = new THREE.Vector3(w * 0.34, 0, length * 0.65).applyQuaternion(q);
    const notchNeg = new THREE.Vector3(-w * 0.34, 0, length * 0.65).applyQuaternion(q);

    // +Wing beveled faces (front ridge + back ridge)
    pushTri(tip, barbPos, ridgeF, 0.5, 1, 1, 0, 0.5, 0.45);
    pushTri(tip, ridgeB, barbPos, 0.5, 1, 0.5, 0.45, 1, 0);
    pushTri(barbPos, notchPos, ridgeF, 1, 0, 0.65, 0.25, 0.5, 0.45);
    pushTri(barbPos, ridgeB, notchPos, 1, 0, 0.5, 0.45, 0.65, 0.25);
    pushTri(notchPos, collar, ridgeF, 0.65, 0.25, 0.5, 0.1, 0.5, 0.45);
    pushTri(notchPos, ridgeB, collar, 0.65, 0.25, 0.5, 0.45, 0.5, 0.1);

    // -Wing beveled faces
    pushTri(tip, ridgeF, barbNeg, 0.5, 1, 0.5, 0.45, 0, 0);
    pushTri(tip, barbNeg, ridgeB, 0.5, 1, 0, 0, 0.5, 0.45);
    pushTri(barbNeg, ridgeF, notchNeg, 0, 0, 0.5, 0.45, 0.35, 0.25);
    pushTri(barbNeg, notchNeg, ridgeB, 0, 0, 0.35, 0.25, 0.5, 0.45);
    pushTri(notchNeg, ridgeF, collar, 0.35, 0.25, 0.5, 0.45, 0.5, 0.1);
    pushTri(notchNeg, collar, ridgeB, 0.35, 0.25, 0.5, 0.1, 0.5, 0.45);

    // 2. Bigger & longer flared rear tail stabilizer fins (0.00*len -> 0.25*len)
    const tw = radius * 0.90 * wDef.wMult;
    const tt = radius * 0.24 * wDef.tMult;
    const tailTip = new THREE.Vector3(0, 0, 0).applyQuaternion(q);
    const tailCollar = new THREE.Vector3(0, 0, length * 0.25).applyQuaternion(q);
    const tailRidgeF = new THREE.Vector3(0, tt, length * 0.12).applyQuaternion(q);
    const tailRidgeB = new THREE.Vector3(0, -tt, length * 0.12).applyQuaternion(q);
    const tailWingPos = new THREE.Vector3(tw, 0, length * 0.06).applyQuaternion(q);
    const tailWingNeg = new THREE.Vector3(-tw, 0, length * 0.06).applyQuaternion(q);
    const tailShPos = new THREE.Vector3(tw * 0.46, 0, length * 0.17).applyQuaternion(q);
    const tailShNeg = new THREE.Vector3(-tw * 0.46, 0, length * 0.17).applyQuaternion(q);

    pushTri(tailTip, tailRidgeF, tailWingPos, 0.5, 0, 0.5, 0.5, 1, 0.2);
    pushTri(tailTip, tailWingPos, tailRidgeB, 0.5, 0, 1, 0.2, 0.5, 0.5);
    pushTri(tailWingPos, tailRidgeF, tailShPos, 1, 0.2, 0.5, 0.5, 0.7, 0.7);
    pushTri(tailWingPos, tailShPos, tailRidgeB, 1, 0.2, 0.7, 0.7, 0.5, 0.5);
    pushTri(tailShPos, tailRidgeF, tailCollar, 0.7, 0.7, 0.5, 0.5, 0.5, 1);
    pushTri(tailShPos, tailCollar, tailRidgeB, 0.7, 0.7, 0.5, 1, 0.5, 0.5);

    pushTri(tailTip, tailWingNeg, tailRidgeF, 0.5, 0, 0, 0.2, 0.5, 0.5);
    pushTri(tailTip, tailRidgeB, tailWingNeg, 0.5, 0, 0.5, 0.5, 0, 0.2);
    pushTri(tailWingNeg, tailShNeg, tailRidgeF, 0, 0.2, 0.3, 0.7, 0.5, 0.5);
    pushTri(tailWingNeg, tailRidgeB, tailShNeg, 0, 0.2, 0.5, 0.5, 0.3, 0.7);
    pushTri(tailShNeg, tailCollar, tailRidgeF, 0.3, 0.7, 0.5, 1, 0.5, 0.5);
    pushTri(tailShNeg, tailRidgeB, tailCollar, 0.3, 0.7, 0.5, 0.5, 0.5, 1);
  }

  // 3. Slightly zigzagging faceted diamond central rod connecting enlarged tail (0.08*len) into front blade spine (0.92*len)
  const rodStations: ReadonlyArray<readonly [number, number, number, number]> = [
    [0.0, 0.0, 0.08, 0.16],
    [0.14, 0.05, 0.20, 0.23],
    [-0.16, -0.05, 0.31, 0.24],
    [0.15, -0.05, 0.41, 0.24],
    [-0.11, 0.05, 0.50, 0.22],
    [0.0, 0.0, 0.59, 0.20],
    [0.0, 0.0, 0.92, 0.05],
  ];

  const rings: THREE.Vector3[][] = rodStations.map(([xf, yf, zf, rf]) => {
    const cx = xf * radius;
    const cy = yf * radius;
    const cz = zf * length;
    const sr = rf * radius;
    return [
      new THREE.Vector3(cx + sr, cy, cz),
      new THREE.Vector3(cx, cy + sr, cz),
      new THREE.Vector3(cx - sr, cy, cz),
      new THREE.Vector3(cx, cy - sr, cz),
    ];
  });

  for (let s = 0; s < rings.length - 1; s++) {
    const r0 = rings[s];
    const r1 = rings[s + 1];
    const v0 = s / (rings.length - 1);
    const v1 = (s + 1) / (rings.length - 1);
    for (let side = 0; side < 4; side++) {
      const nextSide = (side + 1) % 4;
      const a = r0[side];
      const b = r0[nextSide];
      const c = r1[side];
      const d = r1[nextSide];
      pushTri(a, b, c, side * 0.25, v0, (side + 1) * 0.25, v0, side * 0.25, v1);
      pushTri(b, d, c, (side + 1) * 0.25, v0, (side + 1) * 0.25, v1, side * 0.25, v1);
    }
  }
  // Cap rear & front rod ends cleanly
  pushTri(rings[0][0], rings[0][2], rings[0][1], 0, 0, 1, 0, 0.5, 0);
  pushTri(rings[0][0], rings[0][3], rings[0][2], 0, 0, 0.5, 0, 1, 0);
  const lastRing = rings[rings.length - 1];
  pushTri(lastRing[0], lastRing[1], lastRing[2], 0, 1, 0.5, 1, 1, 1);
  pushTri(lastRing[0], lastRing[2], lastRing[3], 0, 1, 1, 1, 0.5, 1);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds thick, bold Lightning Lance bolt specs:
 * ~40% fewer surrounding bolts than before, heavily concentrated along the back rod side (0.03..0.54*len)
 * with only one subtle accent near the rear blade collar so the elongated front spearhead reads cleanly.
 */
export function buildSketchLightningLanceSpecs(
  radius: number,
  length: number,
  seedOffset: number,
  spinAngle = 0,
): BoltPathSpec[] {
  const specs: BoltPathSpec[] = [];
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), spinAngle);
  const rot = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(q);

  // 1 & 2. Two bold, thick back-rod jagged lightning arcs flaring off the rear tail & hugging the back shaft (0.03..0.52*len)
  for (const side of [-1, 1]) {
    const outerY = side * radius * (1.16 + pseudoRand(seedOffset + side * 19) * 0.24);
    const tailY = side * radius * (0.72 + pseudoRand(seedOffset + side * 37) * 0.22);
    const zDepth = side * radius * 0.22;

    specs.push({
      start: rot(-zDepth * 0.5, tailY, length * 0.04),
      end: rot(zDepth, outerY, length * 0.50),
      segments: 5,
      jitter: radius * 0.38,
      radius: 0.26,
      seed: seedOffset + side * 61.3,
      forkCount: 0,
      taperEnds: false,
    });
  }

  // 3. One thick rear-rod cross-arc coiling strictly over the back shaft half (0.14..0.48*len)
  specs.push({
    start: rot(radius * 0.88, -radius * 0.42, length * 0.14),
    end: rot(-radius * 0.84, radius * 0.56, length * 0.46),
    segments: 4,
    jitter: radius * 0.34,
    radius: 0.24,
    seed: seedOffset + 109.7,
    forkCount: 0,
    taperEnds: false,
  });

  // 4. Single restrained bolt along the rear outer barb collar only (0.46..0.68*len), leaving the front blade tip crisp
  const bladeSide = Math.floor(seedOffset) % 2 === 0 ? 1 : -1;
  specs.push({
    start: rot(bladeSide * radius * 0.2, bladeSide * radius * 1.12, length * 0.46),
    end: rot(bladeSide * radius * 0.12, bladeSide * radius * 0.44, length * 0.68),
    segments: 4,
    jitter: radius * 0.24,
    radius: 0.20,
    seed: seedOffset + 149.1,
    forkCount: 0,
    taperEnds: false,
  });

  return specs;
}

/**
 * Builds angular jagged lightning arcs coiling around the Base Thunderbolt spire.
 */
function buildLanceSpiralArcSpecs(
  radius: number,
  length: number,
  spiralCount: number,
  seedOffset: number,
): { curved: StylizedArcChainSpec[]; spurs: BoltPathSpec[] } {
  const curved: StylizedArcChainSpec[] = [];
  const spurs: BoltPathSpec[] = [];

  for (let s = 0; s < spiralCount; s++) {
    const pts: THREE.Vector3[] = [];
    const steps = 10;
    const baseTheta = (s / Math.max(1, spiralCount)) * Math.PI * 2 + seedOffset * 0.4;
    const turns = 1.2 + (s % 2) * 0.3;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const z = length * (0.08 + f * 0.86);
      const rCone = radius * 1.18 * Math.pow(Math.max(0.08, 1 - f), 1.08) + 0.08;
      const zig =
        i > 0 && i < steps
          ? (i % 2 === 0 ? 1 : -1) * (0.14 + pseudoRand(seedOffset + s * 19 + i) * 0.22)
          : 0;
      const theta = baseTheta + f * Math.PI * 2 * turns + zig * 2.6;
      const rOut = rCone + Math.abs(zig) * 0.72;
      const p = new THREE.Vector3(Math.cos(theta) * rOut, Math.sin(theta) * rOut, z);
      pts.push(p);

      if (i === Math.floor(steps * 0.45) && s === 0) {
        const spurDir = new THREE.Vector3(Math.cos(theta + zig), Math.sin(theta + zig), -0.35).normalize();
        const spurLen = radius * (0.95 + pseudoRand(seedOffset + i * 17 + s) * 0.55);
        spurs.push({
          start: p.clone(),
          end: p.clone().addScaledVector(spurDir, spurLen),
          segments: 4,
          jitter: 0.22,
          radius: 0.11,
          seed: seedOffset + s * 41 + i * 9,
          forkCount: 1,
          taperEnds: false,
        });
      }
    }
    curved.push({ points: pts, radius: s === 0 ? 0.132 : 0.11, taperBothEnds: true });
  }
  return { curved, spurs };
}

/**
 * Builds bold, sharply kinked jagged orbital lightning arcs around a sphere of `radius`.
 */
export function buildOrbitalArcSpecs(
  radius: number,
  loopCount: number,
  seedOffset: number,
): { loops: StylizedArcChainSpec[]; spurs: BoltPathSpec[] } {
  const loops: StylizedArcChainSpec[] = [];
  const spurs: BoltPathSpec[] = [];

  for (let l = 0; l < loopCount; l++) {
    const pts: THREE.Vector3[] = [];
    const steps = 8;
    const tilt = new THREE.Euler(
      (l / Math.max(1, loopCount)) * Math.PI * 1.4 + seedOffset * 0.25,
      ((l * 2 + 1) / Math.max(1, loopCount)) * Math.PI,
      l * 0.72,
    );
    const q = new THREE.Quaternion().setFromEuler(tilt);
    const isOuterLoop = l % 2 === 0;
    const span = isOuterLoop ? Math.PI * 1.38 : Math.PI * 1.08;
    const startAng = pseudoRand(seedOffset + l * 23) * Math.PI * 2;

    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const a = startAng + f * span;
      const env = Math.sin(f * Math.PI);
      const zig =
        i > 0 && i < steps
          ? (i % 2 === 0 ? 1 : -1) * (0.18 + pseudoRand(seedOffset + l * 31 + i) * 0.26)
          : 0;
      const r = radius * ((isOuterLoop ? 1.12 + env * 0.52 : 1.02 + env * 0.26) + zig);
      const zWobble = Math.sin(f * Math.PI * 3 + l) * radius * 0.22 + zig * 0.65;
      const p = new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, zWobble).applyQuaternion(q);
      pts.push(p);

      if (i === Math.floor(steps * 0.5) && l === 0) {
        const outDir = p.clone().normalize().add(new THREE.Vector3(zig, -zig, 0.2)).normalize();
        spurs.push({
          start: p.clone(),
          end: p.clone().addScaledVector(outDir, radius * (0.78 + pseudoRand(seedOffset + i * 13 + l) * 0.4)),
          segments: 4,
          jitter: radius * 0.26,
          radius: 0.118,
          seed: seedOffset + l * 53 + i * 7,
          forkCount: 1,
          taperEnds: false,
        });
      }
    }
    loops.push({ points: pts, radius: isOuterLoop ? 0.138 : 0.112, taperBothEnds: true });
  }
  return { loops, spurs };
}

/**
 * Builds sculpted, notched anime/faceted swept flame tongues curving backward from +Z toward -Z.
 * Used for the redesigned Fireball cowl and Fire spell wakes.
 */
function buildSweptFlameTonguesGeometry(
  radius: number,
  length: number,
  tongueCount: number,
  flareOut = 0.28,
  widthScale = 1.0,
  zStartFactor = 0.42,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const segsAlong = 9;

  for (let t = 0; t < tongueCount; t++) {
    const baseAngle = (t / tongueCount) * Math.PI * 2;
    const tongueLen = length * (0.84 + pseudoRand(t * 17.3 + 5) * 0.34);
    const halfWidthBase =
      ((Math.PI * 2 * radius) / tongueCount) * (0.48 + (t % 2) * 0.14) * widthScale;
    const twistDir = t % 2 === 0 ? 1 : -1;
    const hookTurn = twistDir * (0.28 + pseudoRand(t * 31.1) * 0.26);
    const baseVert = positions.length / 3;

    for (let i = 0; i <= segsAlong; i++) {
      const f = i / segsAlong; // 0 = front leading shoulder (+Z), 1 = hooked tip (-Z)
      const z = radius * zStartFactor - f * tongueLen;
      // Smooth wrap around the orb crown then flare outward with sharp jagged sawtooth notches
      const notch = i > 0 && i < segsAlong ? Math.sin(f * Math.PI * 5.0 + t * 1.9) * 0.18 : 0;
      const radialEnv = Math.sin(Math.min(1, f * 1.25) * Math.PI * 0.55);
      const rCenter = radius * (0.78 + radialEnv * (0.28 + flareOut) + notch);
      const ang = baseAngle + f * hookTurn;

      // Blade tapers to a sharp hooked tip at f = 1
      const widthEnv = Math.sin(Math.pow(f, 0.65) * Math.PI) * (1 - f * 0.45);
      const halfW = Math.max(0.015, halfWidthBase * (0.24 + widthEnv * 0.92));

      const cx = Math.cos(ang) * rCenter;
      const cy = Math.sin(ang) * rCenter;
      const tx = -Math.sin(ang);
      const ty = Math.cos(ang);

      positions.push(cx - tx * halfW, cy - ty * halfW, z);
      positions.push(cx + tx * halfW, cy + ty * halfW, z);
      uvs.push(0, 1 - f);
      uvs.push(1, 1 - f);
    }

    for (let i = 0; i < segsAlong; i++) {
      const a = baseVert + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a tapered jagged comet-wake cone extending from z = 0 backward to z = -tailLength.
 * Deep fluted angular notches break up the cone into crisp fiery/water plumes instead of a smooth cone.
 */
function buildJaggedFlameTailGeometry(
  baseRadius: number,
  tailLength: number,
  flutes = 9,
): THREE.BufferGeometry {
  const segsZ = 10;
  const segsAng = flutes * 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let zi = 0; zi <= segsZ; zi++) {
    const f = zi / segsZ; // 0 = base (z = 0), 1 = jagged tip (z = -tailLength)
    const z = -f * tailLength;
    const baseTaper = Math.pow(Math.max(0.01, 1 - f), 0.78);
    for (let ai = 0; ai <= segsAng; ai++) {
      const uAng = ai / segsAng;
      const ang = uAng * Math.PI * 2;
      const fluteWave = Math.sin(ang * flutes + f * 4.5);
      const jaggedNotch = 1 + fluteWave * (0.16 + f * 0.24);
      const rad = Math.max(0.012, baseRadius * baseTaper * jaggedNotch);
      const zSer = z - Math.max(0, fluteWave) * (0.14 * tailLength) * (0.3 + f * 0.7);
      positions.push(Math.cos(ang) * rad, Math.sin(ang) * rad, zSer);
      uvs.push(uAng * 2.0, 1 - f);
    }
  }

  for (let zi = 0; zi < segsZ; zi++) {
    for (let ai = 0; ai < segsAng; ai++) {
      const a = zi * (segsAng + 1) + ai;
      const b = a + 1;
      const c = a + (segsAng + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a sleek tapering slipstream ribbon spiraling backward from z = 0 to z = -tailLength.
 */
function buildSlipstreamRibbonGeometry(
  radius: number,
  tailLength: number,
  turns: number,
  halfWidth: number,
  phaseOffset = 0,
): THREE.BufferGeometry {
  const segs = 28;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const f = i / segs;
    const z = -f * tailLength;
    const ang = phaseOffset + f * Math.PI * 2 * turns;
    const rad = radius * (1.02 - f * 0.68);
    const w = Math.max(0.015, halfWidth * (1 - f * 0.82) * Math.sin(Math.min(1, 0.22 + f * 0.85) * Math.PI * 0.85));
    const cx = Math.cos(ang);
    const sy = Math.sin(ang);
    positions.push(cx * rad, sy * rad, z - w);
    positions.push(cx * (rad + w * 0.55), sy * (rad + w * 0.55), z + w);
    uvs.push(0, 1 - f);
    uvs.push(1, 1 - f);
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

type MotionTailUpdater = (elapsedSec: number, opacity: number, surged: boolean, motion: number) => void;

/**
 * Attaches an element-tailored directional motion tail + aerodynamic bow effect to `group`
 * at `(0, 0, recipe.radius)` so it streams cleanly backward along `-Z` whenever the Compress orb moves,
 * without tumbling around with `bodyPivot`. Returns a zero-GC per-frame updater.
 */
function attachCompressMotionRig(
  group: THREE.Group,
  element: ElementId,
  recipe: SpellModelRecipe,
  preset: SpellEffectPreset,
  textures: SpellStudioTextureCache,
  extraGeos: THREE.BufferGeometry[],
  extraMats: THREE.Material[],
  shaderMatsOut: THREE.ShaderMaterial[],
): MotionTailUpdater {
  const motionGroup = new THREE.Group();
  motionGroup.position.set(0, 0, recipe.radius);
  motionGroup.visible = false;
  group.add(motionGroup);

  const noiseTex = textures.getNoise(preset.noise);
  const shardColors: string[] =
    element === 'FIRE'
      ? ['#fff59d', '#ffb703', '#ff4d00', '#d91e00']
      : element === 'EARTH'
        ? ['#fef3c7', '#f59e0b', '#d97706', '#92400e']
        : element === 'WATER'
          ? ['#e0f2fe', '#7dd3fc', '#38bdf8', '#0284c7']
          : ['#ffffff', '#e0f2fe', '#bae6fd', '#67e8f9'];

  const shardGeo = new THREE.OctahedronGeometry(0.11, 0);
  if (element === 'AIR') {
    shardGeo.scale(0.32, 0.18, 3.2);
  } else if (element === 'EARTH') {
    shardGeo.scale(0.85, 0.65, 1.45);
  } else {
    shardGeo.scale(0.55, 0.38, 2.15);
  }
  const shardMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#ffffff'),
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
    blending: element === 'EARTH' ? THREE.NormalBlending : THREE.AdditiveBlending,
  });
  extraGeos.push(shardGeo);
  extraMats.push(shardMat);

  const shardCount = element === 'FIRE' ? 24 : element === 'WATER' ? 18 : 16;
  const shardInstanced = new THREE.InstancedMesh(shardGeo, shardMat, shardCount);
  shardInstanced.frustumCulled = false;
  shardInstanced.renderOrder = 14;
  const tmpCol = new THREE.Color();
  for (let i = 0; i < shardCount; i++) {
    tmpCol.set(shardColors[i % shardColors.length]);
    shardInstanced.setColorAt(i, tmpCol);
  }
  if (shardInstanced.instanceColor) shardInstanced.instanceColor.needsUpdate = true;
  motionGroup.add(shardInstanced);

  const ribbonSpinners: THREE.Mesh[] = [];
  const coneCollarMats: THREE.MeshBasicMaterial[] = [];
  const tailMeshes: THREE.Mesh[] = [];
  const tailMaxSpan = recipe.radius * (element === 'FIRE' ? 4.3 : element === 'AIR' ? 3.8 : 3.3);

  if (element === 'FIRE') {
    // Water-style dual-shell comet wake + 2 spiraling flame slipstream ribbons + glowing bow collar
    // using the exact pale-yellow core -> fiery red-orange -> vivid scarlet palette from the reference image
    const wakeGeo = buildJaggedFlameTailGeometry(recipe.radius * 0.94, recipe.radius * 3.15, 8);
    const ribGeoA = buildSlipstreamRibbonGeometry(recipe.radius * 1.08, recipe.radius * 3.35, 1.4, 0.22, 0);
    const ribGeoB = buildSlipstreamRibbonGeometry(recipe.radius * 1.02, recipe.radius * 3.1, 1.4, 0.18, Math.PI);
    const bowGeo = new THREE.ConeGeometry(recipe.radius * 1.2, recipe.radius * 0.92, 14, 1, true);
    bowGeo.rotateX(-Math.PI / 2);
    bowGeo.translate(0, 0, recipe.radius * 0.16);
    extraGeos.push(wakeGeo, ribGeoA, ribGeoB, bowGeo);

    const wakeMat = createSpellShaderMaterial(
      { ...preset, colorCore: '#ffae00', colorMid: '#ff4d00', colorEdge: '#d91e00' },
      noiseTex,
      false,
      true,
    );
    const ribMatA = createSpellShaderMaterial(
      { ...preset, colorCore: '#ff9e00', colorMid: '#ff3b00', colorEdge: '#d91e00' },
      noiseTex,
      false,
      true,
    );
    const ribMatB = createSpellShaderMaterial(
      { ...preset, colorCore: '#fff59d', colorMid: '#ffb703', colorEdge: '#ff4d00' },
      noiseTex,
      true,
      true,
    );
    const bowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff8a00'),
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    extraMats.push(wakeMat, ribMatA, ribMatB, bowMat);
    shaderMatsOut.push(wakeMat, ribMatA, ribMatB);
    coneCollarMats.push(bowMat);

    const wakeMesh = new THREE.Mesh(wakeGeo, wakeMat);
    wakeMesh.renderOrder = 11;
    const ribMeshA = new THREE.Mesh(ribGeoA, ribMatA);
    ribMeshA.renderOrder = 13;
    const ribMeshB = new THREE.Mesh(ribGeoB, ribMatB);
    ribMeshB.renderOrder = 13;
    const bowMesh = new THREE.Mesh(bowGeo, bowMat);
    bowMesh.renderOrder = 13;
    motionGroup.add(wakeMesh, ribMeshA, ribMeshB, bowMesh);
    tailMeshes.push(wakeMesh, ribMeshA, ribMeshB);
    ribbonSpinners.push(ribMeshA, ribMeshB);
  } else if (element === 'EARTH') {
    // Atmospheric re-entry fire-orange nose cone + billowing amber-sandstone dusty meteor wake
    const heatPreset = SPELL_ELEMENT_PRESETS.FIRE;
    const meteorTailGeo = buildJaggedFlameTailGeometry(recipe.radius * 0.96, recipe.radius * 3.1, 8);
    const heatWakeGeo = buildJaggedFlameTailGeometry(recipe.radius * 0.68, recipe.radius * 2.2, 6);
    const entryConeGeo = new THREE.ConeGeometry(recipe.radius * 1.24, recipe.radius * 1.35, 12, 1, true);
    entryConeGeo.rotateX(-Math.PI / 2);
    entryConeGeo.translate(0, 0, recipe.radius * 0.25);
    extraGeos.push(meteorTailGeo, heatWakeGeo, entryConeGeo);

    const meteorTailMat = createSpellShaderMaterial(preset, textures.getNoise('flames'), false, true);
    const heatWakeMat = createSpellShaderMaterial(
      { ...heatPreset, colorCore: '#fde68a', colorMid: '#f59e0b', colorEdge: '#92400e', glow: 1.15 },
      textures.getNoise('flames'),
      true,
      true,
    );
    const entryConeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#fb923c'),
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    extraMats.push(meteorTailMat, heatWakeMat, entryConeMat);
    shaderMatsOut.push(meteorTailMat, heatWakeMat);
    coneCollarMats.push(entryConeMat);

    const meteorMesh = new THREE.Mesh(meteorTailGeo, meteorTailMat);
    meteorMesh.renderOrder = 11;
    const heatMesh = new THREE.Mesh(heatWakeGeo, heatWakeMat);
    heatMesh.renderOrder = 12;
    const entryMesh = new THREE.Mesh(entryConeGeo, entryConeMat);
    entryMesh.renderOrder = 13;
    motionGroup.add(meteorMesh, heatMesh, entryMesh);
    tailMeshes.push(meteorMesh, heatMesh);
    ribbonSpinners.push(meteorMesh);
  } else if (element === 'WATER') {
    // Aqua comet wake + 2 spiraling hydro-stream ribbons + foaming front bow collar
    const wakeGeo = buildJaggedFlameTailGeometry(recipe.radius * 0.94, recipe.radius * 3.1, 8);
    const ribGeoA = buildSlipstreamRibbonGeometry(recipe.radius * 1.08, recipe.radius * 3.3, 1.4, 0.2, 0);
    const ribGeoB = buildSlipstreamRibbonGeometry(recipe.radius * 1.02, recipe.radius * 3.1, 1.4, 0.16, Math.PI);
    const bowGeo = new THREE.ConeGeometry(recipe.radius * 1.2, recipe.radius * 0.92, 14, 1, true);
    bowGeo.rotateX(-Math.PI / 2);
    bowGeo.translate(0, 0, recipe.radius * 0.16);
    extraGeos.push(wakeGeo, ribGeoA, ribGeoB, bowGeo);

    const wakeMat = createSpellShaderMaterial(preset, noiseTex, false, true);
    const ribMat = createSpellShaderMaterial(preset, noiseTex, true, true);
    const bowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#bae6fd'),
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    extraMats.push(wakeMat, ribMat, bowMat);
    shaderMatsOut.push(wakeMat, ribMat);
    coneCollarMats.push(bowMat);

    const wakeMesh = new THREE.Mesh(wakeGeo, wakeMat);
    wakeMesh.renderOrder = 11;
    const ribMeshA = new THREE.Mesh(ribGeoA, ribMat);
    ribMeshA.renderOrder = 13;
    const ribMeshB = new THREE.Mesh(ribGeoB, ribMat);
    ribMeshB.renderOrder = 13;
    const bowMesh = new THREE.Mesh(bowGeo, bowMat);
    bowMesh.renderOrder = 13;
    motionGroup.add(wakeMesh, ribMeshA, ribMeshB, bowMesh);
    tailMeshes.push(wakeMesh, ribMeshA, ribMeshB);
    ribbonSpinners.push(ribMeshA, ribMeshB);
  } else {
    // AIR: Stacked supersonic Prandtl-Glauert Mach vapor cones + 3 spiraling cyan-white slipstream ribbons
    const machGeoA = new THREE.ConeGeometry(recipe.radius * 1.38, recipe.radius * 1.15, 16, 1, true);
    machGeoA.rotateX(-Math.PI / 2);
    machGeoA.translate(0, 0, recipe.radius * 0.22);
    const machGeoB = new THREE.ConeGeometry(recipe.radius * 1.62, recipe.radius * 1.35, 16, 1, true);
    machGeoB.rotateX(-Math.PI / 2);
    machGeoB.translate(0, 0, -recipe.radius * 0.45);

    const machMatA = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f0fdfa'),
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const machMatB = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#67e8f9'),
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const ribMat = createSpellShaderMaterial(preset, noiseTex, false, true);
    extraGeos.push(machGeoA, machGeoB);
    extraMats.push(machMatA, machMatB, ribMat);
    shaderMatsOut.push(ribMat);
    coneCollarMats.push(machMatA, machMatB);

    const machMeshA = new THREE.Mesh(machGeoA, machMatA);
    machMeshA.renderOrder = 13;
    const machMeshB = new THREE.Mesh(machGeoB, machMatB);
    machMeshB.renderOrder = 12;
    motionGroup.add(machMeshA, machMeshB);

    for (let k = 0; k < 3; k++) {
      const rGeo = buildSlipstreamRibbonGeometry(
        recipe.radius * (0.98 + k * 0.08),
        recipe.radius * 3.65,
        1.75,
        0.16,
        (k * Math.PI * 2) / 3,
      );
      extraGeos.push(rGeo);
      const rMesh = new THREE.Mesh(rGeo, ribMat);
      rMesh.renderOrder = 12;
      motionGroup.add(rMesh);
      tailMeshes.push(rMesh);
      ribbonSpinners.push(rMesh);
    }
  }

  return (elapsedSec, opacity, surged, motion) => {
    const m = Math.max(0, Math.min(1.2, motion));
    if (m < 0.03 || opacity < 0.02) {
      motionGroup.visible = false;
      return;
    }
    motionGroup.visible = true;
    const lenScale = 0.25 + m * 0.85;
    const radScale = 0.72 + m * 0.32;
    for (let i = 0; i < tailMeshes.length; i++) {
      tailMeshes[i].scale.set(radScale, radScale, lenScale);
    }
    for (let i = 0; i < ribbonSpinners.length; i++) {
      ribbonSpinners[i].rotation.z = elapsedSec * (i % 2 === 0 ? 7.5 : -6.2) * (0.65 + m * 0.55);
    }
    for (let i = 0; i < coneCollarMats.length; i++) {
      const baseOp = i === 0 ? 0.74 : 0.56;
      coneCollarMats[i].opacity = Math.max(0, Math.min(0.95, opacity * m * baseOp));
      if (surged) coneCollarMats[i].color.set('#fef08a');
    }
    shardMat.opacity = Math.max(0, Math.min(0.96, opacity * m));

    const speed = 1.9 + m * 1.45;
    for (let i = 0; i < shardCount; i++) {
      const phase = (elapsedSec * speed + i / shardCount + pseudoRand(i * 19.7) * 0.3) % 1;
      const z = -0.15 - phase * tailMaxSpan * (0.45 + m * 0.65);
      const ang = i * 2.39996 + elapsedSec * (2.6 + (i % 3) * 0.7);
      const spread =
        recipe.radius *
        (0.28 + pseudoRand(i * 41.3) * 0.88) *
        (1.0 - phase * 0.52) *
        (element === 'FIRE' ? 1.18 : 1.0);
      _rockDummy.position.set(Math.cos(ang) * spread, Math.sin(ang) * spread, z);
      _rockDummy.rotation.set(
        elapsedSec * 5.0 + i,
        elapsedSec * 3.8 - i * 0.6,
        ang,
      );
      const sc =
        (0.75 + (i % 4) * 0.28) *
        Math.max(0.12, 1 - phase * 0.82) *
        m *
        (surged ? 1.25 : 1.0);
      _rockDummy.scale.setScalar(sc);
      _rockDummy.updateMatrix();
      shardInstanced.setMatrixAt(i, _rockDummy.matrix);
    }
    shardInstanced.instanceMatrix.needsUpdate = true;
  };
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
  isWall = false,
): DualShellSpellRig {
  const recipe = FORM_MODEL_RECIPES[form] ?? FORM_MODEL_RECIPES.base;
  const preset = SPELL_ELEMENT_PRESETS[element];
  const noiseTex = textures.getNoise(preset.noise);
  const isOpenRibbon = recipe.archetype === 'crescent';
  const isEarth = element === 'EARTH';
  const isSolidEarthWall = isEarth && isWall && form !== 'whirl';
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
      // Form-specific Earth Wall architectures erupting straight UP along +Z
      if (form === 'compress') {
        // EARTH + COMPRESS WALL: Dense armored bastion dome-monolith braced by heavy crouched wedge buttresses & amber compression girdle
        trueLength = 1.92;
        const bastionCoreGeo = buildFacetedRockGeometry(1.0, 1, 71, 0.74, 0.58, 1.12);
        bastionCoreGeo.computeBoundingBox();
        if (bastionCoreGeo.boundingBox) bastionCoreGeo.translate(0, 0, -bastionCoreGeo.boundingBox.min.z);
        extraGeos.push(bastionCoreGeo);
        const bastionCore = new THREE.Mesh(bastionCoreGeo, primaryRockMat);
        bastionCore.castShadow = true;
        bastionCore.receiveShadow = true;
        bodyPivot.add(bastionCore);

        const flankSpecs = [
          { x: -0.68, y: 0.14, rx: 0.48, ry: 0.44, zH: 1.48, seed: 83, tiltY: 0.28, mat: darkRockMat },
          { x: 0.68, y: -0.14, rx: 0.48, ry: 0.44, zH: 1.48, seed: 89, tiltY: -0.28, mat: darkRockMat },
          { x: -0.24, y: 0.48, rx: 0.46, ry: 0.34, zH: 1.24, seed: 97, tiltY: 0.12, mat: warmRockMat },
          { x: 0.24, y: -0.48, rx: 0.46, ry: 0.34, zH: 1.24, seed: 103, tiltY: -0.12, mat: warmRockMat },
        ];
        for (const s of flankSpecs) {
          const g = buildFacetedRockGeometry(1.0, 1, s.seed, s.rx, s.ry, s.zH * 0.54);
          g.computeBoundingBox();
          if (g.boundingBox) g.translate(0, 0, -g.boundingBox.min.z);
          extraGeos.push(g);
          const m = new THREE.Mesh(g, s.mat);
          m.position.set(s.x, s.y, 0);
          m.rotation.y = s.tiltY;
          m.castShadow = true;
          m.receiveShadow = true;
          bodyPivot.add(m);
        }

        const girdleGeo = new THREE.TorusGeometry(0.92, 0.065, 6, 10);
        extraGeos.push(girdleGeo);
        const girdle = new THREE.Mesh(girdleGeo, runeCoreMat);
        girdle.position.z = 0.72;
        girdle.renderOrder = 13;
        bodyPivot.add(girdle);

        accentRing.position.z = 0.08;
        accentRing.scale.setScalar(1.18);
        group.add(bodyPivot, accentRing);

        onUpdateRocks = (elapsedSec, opacity, surged) => {
          const pulse = (surged ? 1.15 : 0.8) + Math.sin(elapsedSec * 5.0) * 0.16;
          for (let i = 0; i < rockMaterials.length; i++) {
            rockMaterials[i].emissiveIntensity = pulse;
          }
          runeCoreMat.color.set(surged ? '#fde047' : '#f59e0b');
          runeCoreMat.opacity = Math.max(0, Math.min(0.9, opacity * 0.82));
        };
      } else if (form === 'condense') {
        // EARTH + CONDENSE WALL: Towering piercing basalt obelisk spires + glowing amber mana fissure bands
        trueLength = 2.65;
        const mainObeliskGeo = buildEarthSolidLanceGeometry(0.5, 2.65);
        extraGeos.push(mainObeliskGeo);
        const mainObelisk = new THREE.Mesh(mainObeliskGeo, primaryRockMat);
        mainObelisk.castShadow = true;
        mainObelisk.receiveShadow = true;
        bodyPivot.add(mainObelisk);

        const spireSpecs = [
          { x: -0.58, y: 0.14, rad: 0.34, len: 2.15, tiltY: -0.14, mat: darkRockMat },
          { x: 0.58, y: -0.14, rad: 0.34, len: 2.2, tiltY: 0.14, mat: darkRockMat },
          { x: -1.02, y: -0.12, rad: 0.26, len: 1.68, tiltY: -0.24, mat: warmRockMat },
          { x: 1.02, y: 0.12, rad: 0.26, len: 1.72, tiltY: 0.24, mat: warmRockMat },
        ];
        for (const sp of spireSpecs) {
          const g = buildEarthSolidLanceGeometry(sp.rad, sp.len);
          extraGeos.push(g);
          const m = new THREE.Mesh(g, sp.mat);
          m.position.set(sp.x, sp.y, 0);
          m.rotation.y = sp.tiltY;
          m.castShadow = true;
          m.receiveShadow = true;
          bodyPivot.add(m);
        }

        const bandGeo = new THREE.TorusGeometry(0.46, 0.048, 6, 6);
        extraGeos.push(bandGeo);
        for (let i = 0; i < 2; i++) {
          const band = new THREE.Mesh(bandGeo, runeCoreMat);
          band.position.z = 0.65 + i * 0.68;
          band.scale.setScalar(1 - i * 0.24);
          band.renderOrder = 13;
          bodyPivot.add(band);
        }

        accentRing.position.z = 0.08;
        group.add(bodyPivot, accentRing);

        onUpdateRocks = (elapsedSec, opacity, surged) => {
          const pulse = (surged ? 1.18 : 0.84) + Math.sin(elapsedSec * 6.0) * 0.18;
          for (let i = 0; i < rockMaterials.length; i++) {
            rockMaterials[i].emissiveIntensity = pulse;
          }
          runeCoreMat.color.set(surged ? '#fde047' : '#f59e0b');
          runeCoreMat.opacity = Math.max(0, Math.min(0.92, opacity * 0.86));
        };
      } else if (form === 'dash') {
        // EARTH + DASH WALL: Swept slanted chevron stone shield-blades & forward-raked tectonic fins
        trueLength = 2.15;
        const finSlabSpecs = [
          { x: 0, y: 0, zH: 2.22, rx: 0.44, ry: 0.24, tiltY: 0.34, tiltX: 0, seed: 131, mat: primaryRockMat },
          { x: -0.52, y: 0.12, zH: 1.85, rx: 0.36, ry: 0.22, tiltY: 0.42, tiltX: 0.1, seed: 137, mat: darkRockMat },
          { x: 0.52, y: -0.12, zH: 1.92, rx: 0.36, ry: 0.22, tiltY: -0.38, tiltX: -0.1, seed: 149, mat: darkRockMat },
          { x: -0.96, y: -0.06, zH: 1.45, rx: 0.3, ry: 0.2, tiltY: 0.5, tiltX: 0.14, seed: 157, mat: warmRockMat },
          { x: 0.96, y: 0.06, zH: 1.48, rx: 0.3, ry: 0.2, tiltY: -0.48, tiltX: -0.14, seed: 163, mat: warmRockMat },
        ];
        for (const s of finSlabSpecs) {
          const g = buildFacetedRockGeometry(1.0, 0, s.seed, s.rx, s.ry, s.zH * 0.58);
          g.computeBoundingBox();
          if (g.boundingBox) g.translate(0, 0, -g.boundingBox.min.z);
          extraGeos.push(g);
          const slab = new THREE.Mesh(g, s.mat);
          slab.position.set(s.x, s.y, 0);
          slab.rotation.set(s.tiltX, s.tiltY, 0);
          slab.castShadow = true;
          slab.receiveShadow = true;
          bodyPivot.add(slab);
        }

        const splinterGeo = buildFacetedRockGeometry(0.24, 0, 173, 0.72, 0.55, 1.45);
        extraGeos.push(splinterGeo);
        for (let i = 0; i < 4; i++) {
          const sp = new THREE.Mesh(splinterGeo, i % 2 === 0 ? warmRockMat : darkRockMat);
          const side = i % 2 === 0 ? 1 : -1;
          sp.position.set(side * (0.45 + Math.floor(i / 2) * 0.45), (i - 1.5) * 0.22, 0.28);
          sp.rotation.y = side * 0.55;
          bodyPivot.add(sp);
        }

        accentRing.position.z = 0.08;
        group.add(bodyPivot, accentRing);

        onUpdateRocks = (elapsedSec, _opacity, surged) => {
          const pulse = (surged ? 1.12 : 0.78) + Math.sin(elapsedSec * 5.6) * 0.18;
          for (let i = 0; i < rockMaterials.length; i++) {
            rockMaterials[i].emissiveIntensity = pulse;
          }
        };
      } else {
        // EARTH + BASE WALL: Interlocking jagged stone barricade slabs erupting straight UP along +Z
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
          const pulse = (surged ? 1.12 : 0.78) + Math.sin(elapsedSec * 5.2) * 0.18;
          for (let i = 0; i < rockMaterials.length; i++) {
            rockMaterials[i].emissiveIntensity = pulse;
          }
        };
      }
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

      const boulderShaderMats: THREE.ShaderMaterial[] = [];
      const boulderMotionUpdater = attachCompressMotionRig(
        group,
        'EARTH',
        recipe,
        preset,
        textures,
        extraGeos,
        extraMats,
        boulderShaderMats,
      );

      onUpdateRocks = (elapsedSec, opacity, surged, _dissolve = 0, motion = 0) => {
        const m = Math.max(0, Math.min(1.2, motion));
        const pulse = (surged ? 1.2 : 0.88) + Math.sin(elapsedSec * 8.0) * 0.2 + m * 0.35;
        for (let i = 0; i < rockMaterials.length; i++) {
          rockMaterials[i].emissiveIntensity = pulse;
        }
        const orbitR = recipe.radius * (1.34 + m * 0.14);
        for (let i = 0; i < satCount; i++) {
          const ang = elapsedSec * (2.6 + m * 1.8 + (i % 3) * 0.65) + (i / satCount) * Math.PI * 2;
          const tilt = ((i % 2 === 0 ? 1 : -1) * 0.55) + Math.sin(elapsedSec * 2 + i) * 0.18;
          // Sweep pebbles into a trailing wake behind the hurtling meteor boulder when in motion
          const wakeZ = m > 0.25 ? -m * (0.45 + (i % 3) * 0.42) : 0;
          _rockDummy.position.set(
            Math.cos(ang) * orbitR,
            Math.sin(ang) * orbitR * Math.cos(tilt),
            Math.sin(ang) * orbitR * Math.sin(tilt) + wakeZ,
          );
          _rockDummy.rotation.set(elapsedSec * 3.2 + i, elapsedSec * 2.4 - i, i * 0.8);
          _rockDummy.scale.setScalar((0.75 + (i % 3) * 0.22) * (surged ? 1.15 : 1.0));
          _rockDummy.updateMatrix();
          satMesh.setMatrixAt(i, _rockDummy.matrix);
        }
        satMesh.instanceMatrix.needsUpdate = true;
        boulderMotionUpdater(elapsedSec, opacity, surged, m);
      };

      return {
        group,
        bodyPivot,
        materials: boulderShaderMats,
        outlineMat: null,
        accentRing,
        accentMat,
        archetype: recipe.archetype,
        isWhirlBeam: false,
        isSolidRockWall: false,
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
        const pulse = (surged ? 1.22 : 0.92) + Math.sin(elapsedSec * 9.5) * 0.2;
        for (let i = 0; i < rockMaterials.length; i++) {
          rockMaterials[i].emissiveIntensity = pulse;
        }
        runeCoreMat.color.set(surged ? '#fde047' : '#f59e0b');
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

      // 3 tapered jagged stone collar bands + glowing amber fissure rings hugging the fractured lance
      const collarGeo = buildFacetedRockGeometry(recipe.radius * 0.82, 0, 53, 1.38, 1.38, 0.28);
      const glowRingGeo = new THREE.TorusGeometry(recipe.radius * 0.9, 0.042, 6, 6);
      extraGeos.push(collarGeo, glowRingGeo);
      const collarSpecs: Array<{ z: number; sc: number }> = [
        { z: 0.1, sc: 1.06 },
        { z: 0.34, sc: 0.74 },
        { z: 0.58, sc: 0.45 },
      ];
      for (let i = 0; i < collarSpecs.length; i++) {
        const { z, sc } = collarSpecs[i];
        const collar = new THREE.Mesh(collarGeo, i === 2 ? warmRockMat : darkRockMat);
        collar.position.z = recipe.length * z;
        collar.rotation.z = i * 0.8;
        collar.scale.setScalar(sc);
        collar.castShadow = true;
        bodyPivot.add(collar);

        const gRing = new THREE.Mesh(glowRingGeo, runeCoreMat);
        gRing.position.z = recipe.length * (z + 0.035);
        gRing.scale.setScalar(sc);
        gRing.rotation.z = i * 0.5;
        gRing.renderOrder = 13;
        bodyPivot.add(gRing);
      }

      // Sharp protruding swept-back basalt thorns & crown spikes breaking up the cone silhouette
      const thornGeoRaw = new THREE.ConeGeometry(recipe.radius * 0.22, recipe.length * 0.46, 4);
      thornGeoRaw.translate(0, recipe.length * 0.2, 0);
      const thornGeo = thornGeoRaw.toNonIndexed();
      thornGeoRaw.dispose();
      thornGeo.computeVertexNormals();
      extraGeos.push(thornGeo);

      const spikeRings: Array<{ count: number; zFrac: number; radMult: number; tiltBack: number; scale: number; phase: number }> = [
        // Heavy flared rear crown spikes angled outward & backward
        { count: 5, zFrac: 0.14, radMult: 0.78, tiltBack: 1.05, scale: 1.08, phase: 0.18 },
        // Mid-body jagged barbs bristling along the taper
        { count: 5, zFrac: 0.38, radMult: 0.52, tiltBack: 1.18, scale: 0.86, phase: 0.82 },
        // Forward spearhead tooth fins gripping the tip
        { count: 4, zFrac: 0.62, radMult: 0.28, tiltBack: 1.28, scale: 0.62, phase: 0.4 },
      ];
      for (let rIdx = 0; rIdx < spikeRings.length; rIdx++) {
        const ring = spikeRings[rIdx];
        for (let i = 0; i < ring.count; i++) {
          const ang = (i / ring.count) * Math.PI * 2 + ring.phase;
          const jitter = 0.88 + (((i * 7 + rIdx * 3) % 5) / 4) * 0.28;
          const spikePivot = new THREE.Group();
          spikePivot.position.set(
            Math.cos(ang) * recipe.radius * ring.radMult,
            Math.sin(ang) * recipe.radius * ring.radMult,
            recipe.length * ring.zFrac,
          );
          spikePivot.rotation.z = ang - Math.PI / 2;
          const spikeMesh = new THREE.Mesh(
            thornGeo,
            i % 2 === 0 ? (rIdx === 1 ? warmRockMat : darkRockMat) : primaryRockMat,
          );
          spikeMesh.rotation.x = -ring.tiltBack;
          spikeMesh.scale.set(ring.scale * 0.9, ring.scale * jitter, ring.scale * 0.72);
          spikeMesh.castShadow = true;
          spikePivot.add(spikeMesh);
          bodyPivot.add(spikePivot);
        }
      }

      accentRing.position.z = 0.08;
      group.add(bodyPivot, accentRing);

      onUpdateRocks = (elapsedSec, opacity, surged) => {
        const pulse = (surged ? 1.25 : 0.92) + Math.sin(elapsedSec * 9.0) * 0.22;
        for (let i = 0; i < rockMaterials.length; i++) {
          rockMaterials[i].emissiveIntensity = pulse;
        }
        runeCoreMat.color.set(surged ? '#fde047' : '#f59e0b');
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

  // ── STYLIZED 3D ELECTRICITY RIGS (Purple Lightning + Sketch-Modeled Chevron Lance + Thick Jagged Arcs) ──
  if (element === 'LIGHTNING') {
    const coreCrystalMat = createCrystallineLightningMaterial(noiseTex, 'core', false);
    const crystalGlassMat = createCrystallineLightningMaterial(noiseTex, 'crystal', true);
    const bloomAuraMat = createCrystallineLightningMaterial(noiseTex, 'bloom', false);
    const boltCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#faf5ff'),
      transparent: true,
      opacity: 0.98,
      // Enable depthWrite so lightning bolts render crisp black depth-edge outlines.
      depthWrite: true,
      side: THREE.DoubleSide,
    });
    const boltSheathMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#a855f7'),
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const shardMat = createCrystallineLightningMaterial(noiseTex, 'crystal', true);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#d8b4fe'),
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const crystalShaderMats: THREE.ShaderMaterial[] = [
      coreCrystalMat,
      crystalGlassMat,
      bloomAuraMat,
      shardMat,
    ];
    extraMats.push(
      coreCrystalMat,
      crystalGlassMat,
      bloomAuraMat,
      boltCoreMat,
      boltSheathMat,
      shardMat,
      sparkMat,
    );

    const phaseGroups: Array<{ group: THREE.Group; phase: number; spinBias: number }> = [0, 1, 2].map(
      (idx) => {
        const g = new THREE.Group();
        bodyPivot.add(g);
        return { group: g, phase: idx * 2.1, spinBias: idx % 2 === 0 ? 1 : -1 };
      },
    );

    const addBoltLayer = (
      target: THREE.Group,
      specs: BoltPathSpec[],
      coreRadMult: number,
      glowRadMult: number,
    ) => {
      if (specs.length === 0) return;
      const cGeo = buildMergedFacetedBoltsGeometry(specs.map((s) => ({ ...s, radius: s.radius * coreRadMult })));
      const gGeo = buildMergedFacetedBoltsGeometry(specs.map((s) => ({ ...s, radius: s.radius * glowRadMult })));
      extraGeos.push(cGeo, gGeo);
      const gMesh = new THREE.Mesh(gGeo, boltSheathMat);
      gMesh.renderOrder = 13;
      const cMesh = new THREE.Mesh(cGeo, boltCoreMat);
      cMesh.renderOrder = 14;
      target.add(gMesh, cMesh);
    };

    const addCurvedArcLayer = (
      target: THREE.Group,
      chains: StylizedArcChainSpec[],
      coreRadMult: number,
      glowRadMult: number,
    ) => {
      if (chains.length === 0) return;
      const cGeo = buildStylizedArcChainGeometry(
        chains.map((c) => ({ ...c, radius: c.radius * coreRadMult })),
      );
      const gGeo = buildStylizedArcChainGeometry(
        chains.map((c) => ({ ...c, radius: c.radius * glowRadMult })),
      );
      extraGeos.push(cGeo, gGeo);
      const gMesh = new THREE.Mesh(gGeo, boltSheathMat);
      gMesh.renderOrder = 13;
      const cMesh = new THREE.Mesh(cGeo, boltCoreMat);
      cMesh.renderOrder = 14;
      target.add(gMesh, cMesh);
    };

    // Floating crystalline diamond fragments + fine pinpoint sparks
    const shardGeo = buildCrystalShardGeometry(0.14);
    const sparkGeo = new THREE.OctahedronGeometry(0.068, 0);
    sparkGeo.scale(0.45, 2.2, 0.45);
    extraGeos.push(shardGeo, sparkGeo);

    const shardCount = form === 'compress' ? 14 : form === 'condense' ? 0 : 10;
    const shardInstanced = new THREE.InstancedMesh(shardGeo, shardMat, Math.max(1, shardCount));
    shardInstanced.frustumCulled = false;
    shardInstanced.visible = shardCount > 0;
    shardInstanced.renderOrder = 14;
    bodyPivot.add(shardInstanced);

    const sparkCount = form === 'compress' ? 14 : form === 'condense' ? 5 : 10;
    const sparkInstanced = new THREE.InstancedMesh(sparkGeo, sparkMat, sparkCount);
    sparkInstanced.frustumCulled = false;
    sparkInstanced.renderOrder = 15;
    bodyPivot.add(sparkInstanced);

    let trueLength = recipe.length;
    const isWhirlBeam = form === 'whirl';

    if (isWall) {
      // Crystalline Lightning Prism Barrier: central towering faceted crystal monolith + twin flanking crystal spires + crackling barrier arcs
      trueLength = 2.28;
      const mainSpireGeo = buildCrystalLightningLanceGeometry(0.56, 2.35, 6);
      const sideSpireGeo = buildCrystalLightningLanceGeometry(0.36, 1.92, 5);
      const mainCoreGeo = buildCrystalLightningLanceGeometry(0.24, 2.18, 6);
      const sideCoreGeo = buildCrystalLightningLanceGeometry(0.16, 1.75, 5);
      const bloomGeo = buildCrystalLightningLanceGeometry(0.72, 2.42, 6);
      extraGeos.push(mainSpireGeo, sideSpireGeo, mainCoreGeo, sideCoreGeo, bloomGeo);

      const cBloom = new THREE.Mesh(bloomGeo, bloomAuraMat);
      cBloom.renderOrder = 10;
      const cBody = new THREE.Mesh(mainSpireGeo, crystalGlassMat);
      cBody.renderOrder = 12;
      const cCore = new THREE.Mesh(mainCoreGeo, coreCrystalMat);
      cCore.renderOrder = 11;
      bodyPivot.add(cBloom, cCore, cBody);

      for (const side of [-1, 1]) {
        const sBody = new THREE.Mesh(sideSpireGeo, crystalGlassMat);
        sBody.position.x = side * 0.96;
        sBody.rotation.y = -side * 0.08;
        sBody.renderOrder = 12;
        const sCore = new THREE.Mesh(sideCoreGeo, coreCrystalMat);
        sCore.position.x = side * 0.96;
        sCore.rotation.y = -side * 0.08;
        sCore.renderOrder = 11;
        bodyPivot.add(sCore, sBody);
      }

      const bins: [BoltPathSpec[], BoltPathSpec[], BoltPathSpec[]] = [[], [], []];
      for (let i = 0; i < 9; i++) {
        const zA = 0.24 + ((i + 0.5) / 9) * 1.88;
        const zB = Math.max(0.2, Math.min(2.2, zA + ((i % 3) - 1) * 0.34));
        const yOff = ((i % 3) - 1) * 0.14;
        bins[i % 3].push({
          start: new THREE.Vector3(-0.98, yOff, zA),
          end: new THREE.Vector3(0.98, -yOff, zB),
          segments: 6,
          jitter: 0.34 + (i % 3) * 0.08,
          radius: i % 3 === 0 ? 0.112 : 0.086,
          seed: 31 + i * 23.7,
          forkCount: 2,
        });
      }
      for (let p = 0; p < 3; p++) addBoltLayer(phaseGroups[p].group, bins[p], 0.58, 1.55);

      accentRing.position.z = 0.1;
      group.add(bodyPivot, accentRing);
    } else if (form === 'compress') {
      // Electric Purple Plasma Orb: blazing white-lavender core + translucent purple crystal sphere + energy blade fins + thick jagged orbital bolts
      bodyPivot.position.z = recipe.radius;
      trueLength = recipe.radius * 2;

      const innerSphereGeo = new THREE.IcosahedronGeometry(recipe.radius * 0.52, 2);
      const crystalSphereGeo = new THREE.IcosahedronGeometry(recipe.radius * 0.88, 2).toNonIndexed();
      crystalSphereGeo.computeVertexNormals();
      const bloomSphereGeo = new THREE.IcosahedronGeometry(recipe.radius * 1.15, 2);
      const energyBladesGeo = buildOrbEnergyBladeShellGeometry(recipe.radius * 0.96, 5);
      extraGeos.push(innerSphereGeo, crystalSphereGeo, bloomSphereGeo, energyBladesGeo);

      const bloomMesh = new THREE.Mesh(bloomSphereGeo, bloomAuraMat);
      bloomMesh.renderOrder = 10;
      const innerCoreMesh = new THREE.Mesh(innerSphereGeo, coreCrystalMat);
      innerCoreMesh.renderOrder = 11;
      const crystalSphereMesh = new THREE.Mesh(crystalSphereGeo, crystalGlassMat);
      crystalSphereMesh.renderOrder = 12;
      const bladesMesh = new THREE.Mesh(energyBladesGeo, crystalGlassMat);
      bladesMesh.renderOrder = 12;
      bodyPivot.add(bloomMesh, innerCoreMesh, crystalSphereMesh, bladesMesh);

      for (let p = 0; p < 3; p++) {
        const { loops, spurs } = buildOrbitalArcSpecs(recipe.radius, 1, 210 + p * 77);
        addCurvedArcLayer(phaseGroups[p].group, loops, 0.56, 1.56);
        addBoltLayer(phaseGroups[p].group, spurs, 0.56, 1.52);
      }

      bodyPivot.add(accentRing);
      group.add(bodyPivot);

      // Directional purple lightning motion tail bolts & chevrons when Orb moves
      const lnMotionGroup = new THREE.Group();
      lnMotionGroup.position.set(0, 0, recipe.radius);
      lnMotionGroup.visible = false;
      group.add(lnMotionGroup);

      const lnTailPhases: Array<{ group: THREE.Group; phase: number; spinBias: number }> = [0, 1, 2].map(
        (idx) => {
          const g = new THREE.Group();
          lnMotionGroup.add(g);
          return { group: g, phase: idx * 2.3, spinBias: idx % 2 === 0 ? 1 : -1 };
        },
      );
      const lnTailBins: [BoltPathSpec[], BoltPathSpec[], BoltPathSpec[]] = [[], [], []];
      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * Math.PI * 2;
        const rStart = recipe.radius * (0.56 + (i % 2) * 0.2);
        const rEnd = recipe.radius * (0.18 + (i % 3) * 0.16);
        const zEnd = -recipe.radius * (3.0 + (i % 2) * 0.6);
        lnTailBins[i % 3].push({
          start: new THREE.Vector3(Math.cos(ang) * rStart, Math.sin(ang) * rStart, 0.14),
          end: new THREE.Vector3(Math.cos(ang + 0.52) * rEnd, Math.sin(ang + 0.52) * rEnd, zEnd),
          segments: 6,
          jitter: recipe.radius * 0.36,
          radius: 0.128,
          seed: 910 + i * 29.7,
          forkCount: 1,
        });
      }
      for (let p = 0; p < 3; p++) {
        addBoltLayer(lnTailPhases[p].group, lnTailBins[p], 0.56, 1.56);
      }

      const machArcGeo = new THREE.TorusGeometry(recipe.radius * 1.15, 0.048, 4, 8);
      const tailWakeGeo = buildSlipstreamRibbonGeometry(recipe.radius * 1.05, recipe.radius * 3.4, 1.35, 0.22, 0);
      extraGeos.push(machArcGeo, tailWakeGeo);
      const machArcA = new THREE.Mesh(machArcGeo, crystalGlassMat);
      machArcA.position.z = recipe.radius * 0.34;
      machArcA.scale.set(0.95, 0.95, 1.4);
      machArcA.renderOrder = 13;
      const machArcB = new THREE.Mesh(machArcGeo, boltSheathMat);
      machArcB.position.z = -recipe.radius * 0.18;
      machArcB.scale.set(1.16, 1.16, 1.4);
      machArcB.renderOrder = 13;
      const tailWakeA = new THREE.Mesh(tailWakeGeo, crystalGlassMat);
      tailWakeA.renderOrder = 12;
      const tailWakeB = new THREE.Mesh(tailWakeGeo, crystalGlassMat);
      tailWakeB.rotation.z = Math.PI;
      tailWakeB.renderOrder = 12;
      lnMotionGroup.add(machArcA, machArcB, tailWakeA, tailWakeB);

      const tailSparkCount = 16;
      const tailSparkInstanced = new THREE.InstancedMesh(shardGeo, shardMat, tailSparkCount);
      tailSparkInstanced.frustumCulled = false;
      tailSparkInstanced.renderOrder = 14;
      lnMotionGroup.add(tailSparkInstanced);

      (bodyPivot as THREE.Group & { _lnMotionCtx?: unknown })._lnMotionCtx = {
        lnMotionGroup,
        lnTailPhases,
        machArcA,
        machArcB,
        tailWakeA,
        tailWakeB,
        tailSparkInstanced,
        tailSparkCount,
      };
    } else if (form === 'dash') {
      // Crescent Lightning Blade: beveled electric-purple crystal blade + thick jagged lightning arcs
      const rawBladeGeo = buildArchetypeGeometry(recipe, 1.0);
      const crystalBladeGeo = rawBladeGeo.toNonIndexed();
      rawBladeGeo.dispose();
      crystalBladeGeo.computeVertexNormals();
      const coreBladeGeo = buildArchetypeGeometry(recipe, 0.78);
      const bloomBladeGeo = buildArchetypeGeometry(recipe, 1.14);
      extraGeos.push(crystalBladeGeo, coreBladeGeo, bloomBladeGeo);

      const bBloom = new THREE.Mesh(bloomBladeGeo, bloomAuraMat);
      bBloom.renderOrder = 10;
      const bCore = new THREE.Mesh(coreBladeGeo, coreCrystalMat);
      bCore.renderOrder = 11;
      const bCrystal = new THREE.Mesh(crystalBladeGeo, crystalGlassMat);
      bCrystal.renderOrder = 12;
      bodyPivot.add(bBloom, bCore, bCrystal);

      const bins: [BoltPathSpec[], BoltPathSpec[], BoltPathSpec[]] = [[], [], []];
      const rArc = recipe.radius * 1.18;
      for (let i = 0; i < 3; i++) {
        const u = (i + 0.5) / 3;
        const theta0 = (u - 0.55) * Math.PI * 0.94;
        const theta1 = theta0 + 0.54 + (i % 2) * 0.16;
        const xSpread = ((i % 3) - 1) * 0.16;
        const z0 = Math.cos(theta0) * recipe.length * 0.44;
        const z1 = Math.cos(theta1) * recipe.length * 0.98;
        bins[i % 3].push({
          start: new THREE.Vector3(xSpread, Math.sin(theta0) * rArc, Math.max(0.1, z0)),
          end: new THREE.Vector3(-xSpread * 0.65, Math.sin(theta1) * rArc * 1.08, Math.max(0.25, z1)),
          segments: 6,
          jitter: 0.34 + (i % 2) * 0.06,
          radius: 0.142,
          seed: 120 + i * 29.1,
          forkCount: 1,
        });
      }
      for (let p = 0; p < 3; p++) addBoltLayer(phaseGroups[p].group, bins[p], 0.56, 1.58);

      accentRing.rotation.y = Math.PI / 2;
      accentRing.position.z = recipe.length * 0.44;
      accentRing.scale.setScalar(0.86);
      group.add(bodyPivot, accentRing);
    } else if (form === 'whirl') {
      // Purple Thunder-Vortex Beam: fluted translucent crystal beam + blinding core spine + twin helical ribbons + thick jagged arcs
      const rawShaftGeo = buildArchetypeGeometry(recipe, 1.0);
      const crystalShaftGeo = rawShaftGeo.toNonIndexed();
      rawShaftGeo.dispose();
      crystalShaftGeo.computeVertexNormals();
      const coreShaftGeo = buildArchetypeGeometry(recipe, 0.7);
      coreShaftGeo.scale(1, 1, 1.35);
      const bloomShaftGeo = buildArchetypeGeometry(recipe, 1.15);
      const helixA = buildBeamHelixRibbonGeometry(recipe.radius * 1.3, recipe.length, 3.2, 0.22, 0);
      const helixB = buildBeamHelixRibbonGeometry(recipe.radius * 1.2, recipe.length, 3.2, 0.18, Math.PI);
      extraGeos.push(crystalShaftGeo, coreShaftGeo, bloomShaftGeo, helixA, helixB);

      const wBloom = new THREE.Mesh(bloomShaftGeo, bloomAuraMat);
      wBloom.renderOrder = 10;
      const wCore = new THREE.Mesh(coreShaftGeo, coreCrystalMat);
      wCore.renderOrder = 11;
      const wCrystal = new THREE.Mesh(crystalShaftGeo, crystalGlassMat);
      wCrystal.renderOrder = 12;
      const wRibA = new THREE.Mesh(helixA, crystalGlassMat);
      wRibA.renderOrder = 13;
      const wRibB = new THREE.Mesh(helixB, coreCrystalMat);
      wRibB.renderOrder = 13;
      bodyPivot.add(wBloom, wCore, wCrystal, wRibA, wRibB);

      const bins: [BoltPathSpec[], BoltPathSpec[], BoltPathSpec[]] = [[], [], []];
      const rad = recipe.radius * 1.26;
      for (let i = 0; i < 3; i++) {
        const ang0 = (i / 3) * Math.PI * 2;
        const ang1 = ang0 + (i % 2 === 0 ? 1.65 : -1.45);
        const r0 = rad * (0.76 + (i % 2) * 0.22);
        const r1 = rad * (0.84 + ((i + 1) % 2) * 0.22);
        bins[i % 3].push({
          start: new THREE.Vector3(Math.cos(ang0) * r0, Math.sin(ang0) * r0, (i % 3) * 0.12),
          end: new THREE.Vector3(Math.cos(ang1) * r1, Math.sin(ang1) * r1, recipe.length * (0.9 + (i % 2) * 0.06)),
          segments: 7,
          jitter: 0.38 + (i % 2) * 0.08,
          radius: 0.145,
          seed: 220 + i * 23.9,
          forkCount: 1,
        });
      }
      for (let p = 0; p < 3; p++) addBoltLayer(phaseGroups[p].group, bins[p], 0.56, 1.56);

      accentRing.position.z = 0.08;
      group.add(bodyPivot, accentRing);
    } else if (form === 'condense') {
      // ENLARGED SPEARHEAD + FLARED BACK + SLIGHTLY ZIGZAGGING ROD + THICK BACK-CONCENTRATED BOLTS
      trueLength = recipe.length * 1.44;
      const lanceRadius = recipe.radius * 1.26;
      const lanceCrystalGeo = buildSketchLightningSpearheadGeometry(lanceRadius * 1.06, trueLength);
      const lanceCoreGeo = buildSketchLightningSpearheadGeometry(lanceRadius * 0.54, trueLength * 0.96);
      lanceCoreGeo.translate(0, 0, trueLength * 0.02);
      const lanceBloomGeo = buildSketchLightningSpearheadGeometry(lanceRadius * 1.24, trueLength * 1.02);
      extraGeos.push(lanceCrystalGeo, lanceCoreGeo, lanceBloomGeo);

      const lBloom = new THREE.Mesh(lanceBloomGeo, bloomAuraMat);
      lBloom.renderOrder = 10;
      const lCore = new THREE.Mesh(lanceCoreGeo, coreCrystalMat);
      lCore.renderOrder = 11;
      const lCrystal = new THREE.Mesh(lanceCrystalGeo, crystalGlassMat);
      lCrystal.renderOrder = 12;
      bodyPivot.add(lBloom, lCore, lCrystal);

      for (let p = 0; p < 3; p++) {
        const specs = buildSketchLightningLanceSpecs(
          lanceRadius * 1.06,
          trueLength,
          45 + p * 67,
          p * 0.68,
        );
        addBoltLayer(phaseGroups[p].group, specs, 0.78, 1.78);
      }

      accentRing.position.z = 0.1;
      group.add(bodyPivot, accentRing);
    } else {
      // BASE (Default Purple Thunderbolt)
      const boltCrystalGeo = buildCrystalLightningLanceGeometry(recipe.radius * 0.92, recipe.length, 5);
      const boltCoreGeo = buildCrystalLightningLanceGeometry(recipe.radius * 0.4, recipe.length * 0.92, 5);
      boltCoreGeo.translate(0, 0, recipe.length * 0.04);
      const boltBloomGeo = buildCrystalLightningLanceGeometry(recipe.radius * 1.1, recipe.length * 1.02, 5);
      extraGeos.push(boltCrystalGeo, boltCoreGeo, boltBloomGeo);

      const dBloom = new THREE.Mesh(boltBloomGeo, bloomAuraMat);
      dBloom.renderOrder = 10;
      const dCore = new THREE.Mesh(boltCoreGeo, coreCrystalMat);
      dCore.renderOrder = 11;
      const dCrystal = new THREE.Mesh(boltCrystalGeo, crystalGlassMat);
      dCrystal.renderOrder = 12;
      bodyPivot.add(dBloom, dCore, dCrystal);

      for (let p = 0; p < 3; p++) {
        const { curved, spurs } = buildLanceSpiralArcSpecs(recipe.radius * 1.08, recipe.length, 1, 12 + p * 47);
        addCurvedArcLayer(phaseGroups[p].group, curved, 0.56, 1.58);
        addBoltLayer(phaseGroups[p].group, spurs, 0.56, 1.52);
      }

      accentRing.position.z = recipe.length * 0.2;
      accentRing.scale.setScalar(0.88);
      group.add(bodyPivot, accentRing);
    }

    const onUpdateLightning = (
      elapsedSec: number,
      opacity: number,
      surged: boolean,
      dissolve = 0,
      motion = 0,
    ) => {
      const m = Math.max(0, Math.min(1.2, motion));
      const alive = Math.max(0, Math.min(1, opacity * (1 - dissolve * 0.85)));

      for (let i = 0; i < crystalShaderMats.length; i++) {
        const u = crystalShaderMats[i].uniforms;
        u.uTime.value = elapsedSec;
        u.uDissolve.value = dissolve;
        u.uOpacity.value = opacity;
        u.uSurge.value = surged ? 1.0 : 0.0;
        if ('uMotion' in u) u.uMotion.value = m;
      }

      boltCoreMat.color.set('#faf5ff');
      boltSheathMat.color.set('#a855f7');
      sparkMat.color.set('#d8b4fe');
      accentMat.color.set(surged ? '#fde047' : '#c084fc');

      const strobeRate = 32.0 + m * 22.0;
      const strobe = 0.78 + Math.abs(Math.sin(elapsedSec * strobeRate)) * 0.22;
      boltCoreMat.opacity = alive;
      boltSheathMat.opacity = alive * (0.72 + strobe * 0.24);
      sparkMat.opacity = alive * 0.94;

      if (form === 'compress') {
        bodyPivot.scale.set(1 - m * 0.06, 1 - m * 0.06, 1 + m * 0.2);
      }

      const activePhaseIdx = Math.floor(elapsedSec * 14.0) % phaseGroups.length;
      for (let i = 0; i < phaseGroups.length; i++) {
        const pg = phaseGroups[i];
        const snap = Math.sin(elapsedSec * (34.0 + m * 18.0) + pg.phase);
        pg.group.visible = form === 'condense' ? i === activePhaseIdx : i === 0 || snap > -0.45;
        if (isWall) {
          pg.group.position.y = Math.sin(elapsedSec * 30.0 + pg.phase) * 0.035;
        } else if (form === 'compress') {
          pg.group.rotation.set(
            Math.floor(elapsedSec * (11.0 + m * 7.0) + pg.phase) * 0.42 * pg.spinBias,
            Math.floor(elapsedSec * (9.0 + m * 5.0) + pg.phase) * 0.38,
            Math.floor(elapsedSec * (13.0 + m * 9.0) + pg.phase) * 0.48 * pg.spinBias,
          );
        } else if (form === 'dash') {
          pg.group.position.x = Math.sin(elapsedSec * 36.0 + pg.phase) * 0.04;
        } else {
          pg.group.rotation.z = Math.floor(elapsedSec * 14.0 + pg.phase) * 0.62 * pg.spinBias;
        }
      }

      // Animate directional crystalline tail bolts & Mach chevrons when compress orb moves
      const motionCtx = (bodyPivot as THREE.Group & {
        _lnMotionCtx?: {
          lnMotionGroup: THREE.Group;
          lnTailPhases: Array<{ group: THREE.Group; phase: number; spinBias: number }>;
          machArcA: THREE.Mesh;
          machArcB: THREE.Mesh;
          tailWakeA: THREE.Mesh;
          tailWakeB: THREE.Mesh;
          tailSparkInstanced: THREE.InstancedMesh;
          tailSparkCount: number;
        };
      })._lnMotionCtx;
      if (motionCtx) {
        if (m > 0.03 && alive > 0.02) {
          motionCtx.lnMotionGroup.visible = true;
          const tailLenScale = 0.35 + m * 0.85;
          for (let i = 0; i < motionCtx.lnTailPhases.length; i++) {
            const tp = motionCtx.lnTailPhases[i];
            tp.group.visible = i === 0 || Math.sin(elapsedSec * 42.0 + tp.phase) > -0.35;
            tp.group.scale.set(0.82 + m * 0.24, 0.82 + m * 0.24, tailLenScale);
            tp.group.rotation.z = Math.floor(elapsedSec * 20.0 + tp.phase) * 0.58 * tp.spinBias;
          }
          motionCtx.machArcA.rotation.z = elapsedSec * 10.5;
          motionCtx.machArcB.rotation.z = -elapsedSec * 9.5;
          motionCtx.tailWakeA.scale.set(0.8 + m * 0.25, 0.8 + m * 0.25, tailLenScale);
          motionCtx.tailWakeB.scale.set(0.8 + m * 0.25, 0.8 + m * 0.25, tailLenScale);
          motionCtx.tailWakeA.rotation.z = elapsedSec * 6.5;
          motionCtx.tailWakeB.rotation.z = elapsedSec * 6.5 + Math.PI;
          for (let i = 0; i < motionCtx.tailSparkCount; i++) {
            const phase = (elapsedSec * (2.2 + m * 1.5) + i / motionCtx.tailSparkCount) % 1;
            const z = -0.15 - phase * recipe.radius * 3.8 * (0.5 + m * 0.6);
            const ang = i * 2.39996 + elapsedSec * 3.8;
            const spread = recipe.radius * (0.36 + (i % 4) * 0.22) * (1 - phase * 0.45);
            _rockDummy.position.set(Math.cos(ang) * spread, Math.sin(ang) * spread, z);
            _rockDummy.rotation.set(elapsedSec * 6.5 + i, ang, elapsedSec * 4.5 + i);
            _rockDummy.scale.setScalar((0.7 + (i % 3) * 0.28) * (1 - phase * 0.65) * m * (surged ? 1.25 : 1));
            _rockDummy.updateMatrix();
            motionCtx.tailSparkInstanced.setMatrixAt(i, _rockDummy.matrix);
          }
          motionCtx.tailSparkInstanced.instanceMatrix.needsUpdate = true;
        } else {
          motionCtx.lnMotionGroup.visible = false;
        }
      }

      // Animate floating angular crystalline energy shards surrounding the main crystal structure
      for (let i = 0; i < shardCount; i++) {
        const ang = elapsedSec * (1.8 + (i % 3) * 0.55) + (i / shardCount) * Math.PI * 2;
        if (form === 'compress') {
          const r = recipe.radius * (1.26 + (i % 3) * 0.2 + Math.sin(elapsedSec * 2.4 + i) * 0.08);
          const phi = Math.sin(i * 1.7 + elapsedSec * 1.8) * 1.1;
          _rockDummy.position.set(
            Math.cos(ang) * Math.cos(phi) * r,
            Math.sin(phi) * r,
            Math.sin(ang) * Math.cos(phi) * r,
          );
          _rockDummy.rotation.set(elapsedSec * 3.2 + i, ang, phi);
        } else if (isWall) {
          const zFrac = (elapsedSec * 0.42 + i / shardCount) % 1;
          _rockDummy.position.set(
            Math.cos(ang) * (0.45 + (i % 3) * 0.38),
            Math.sin(ang) * 0.42,
            0.18 + zFrac * 2.05,
          );
          _rockDummy.rotation.set(elapsedSec * 2.5 + i, ang, 0);
        } else {
          const zFrac = (i + 0.5) / shardCount;
          const z = zFrac * trueLength * 0.92;
          const spreadR =
            recipe.radius *
            (form === 'condense' ? 1.38 * (1 - zFrac * 0.65) : 0.92 + (i % 3) * 0.28) +
            Math.sin(elapsedSec * 3.2 + i) * 0.08;
          _rockDummy.position.set(Math.cos(ang) * spreadR, Math.sin(ang) * spreadR, z);
          _rockDummy.rotation.set(elapsedSec * 2.8 + i, ang, Math.PI * 0.25);
        }
        const sc = (0.72 + (i % 4) * 0.22) * (0.75 + Math.sin(elapsedSec * 5 + i * 1.3) * 0.25) * (surged ? 1.22 : 1.0);
        _rockDummy.scale.setScalar(sc);
        _rockDummy.updateMatrix();
        shardInstanced.setMatrixAt(i, _rockDummy.matrix);
      }
      shardInstanced.instanceMatrix.needsUpdate = true;

      // Animate subtle pinpoint sparks around the silhouette
      for (let i = 0; i < sparkCount; i++) {
        const ang = elapsedSec * (4.8 + (i % 4) * 1.2) + (i / sparkCount) * Math.PI * 2;
        if (form === 'compress') {
          const r = recipe.radius * (1.02 + ((elapsedSec * 1.9 + i * 0.23) % 1) * 1.15);
          const phi = Math.sin(i * 2.1 + elapsedSec * 2.4) * 1.2;
          _rockDummy.position.set(
            Math.cos(ang) * Math.cos(phi) * r,
            Math.sin(phi) * r,
            Math.sin(ang) * Math.cos(phi) * r,
          );
          _rockDummy.rotation.set(ang, phi, elapsedSec * 7.5 + i);
        } else if (isWall) {
          const z = 0.2 + ((elapsedSec * 1.4 + i / sparkCount) % 1) * 2.05;
          _rockDummy.position.set(
            Math.sin(elapsedSec * 12 + i * 2.7) * 0.96,
            Math.cos(elapsedSec * 14 + i * 1.9) * 0.3,
            z,
          );
          _rockDummy.rotation.set(elapsedSec * 8 + i, i, Math.PI / 2);
        } else {
          const zFrac = (elapsedSec * 1.25 + i / sparkCount) % 1;
          const z = form === 'condense' ? (0.05 + zFrac * 0.48) * trueLength : zFrac * trueLength;
          const spreadR =
            recipe.radius * (form === 'condense' ? 1.15 : 0.8 + (i % 3) * 0.32);
          _rockDummy.position.set(Math.cos(ang) * spreadR, Math.sin(ang) * spreadR, z);
          _rockDummy.rotation.set(Math.PI / 2, ang, elapsedSec * 6.5 + i);
        }
        const blink = Math.sin(elapsedSec * 40 + i * 3.1) > -0.42 ? 1 : 0.01;
        _rockDummy.scale.setScalar((0.68 + (i % 3) * 0.24) * blink * (surged ? 1.22 : 1.0));
        _rockDummy.updateMatrix();
        sparkInstanced.setMatrixAt(i, _rockDummy.matrix);
      }
      sparkInstanced.instanceMatrix.needsUpdate = true;
    };

    return {
      group,
      bodyPivot,
      materials: crystalShaderMats,
      outlineMat: null,
      accentRing,
      accentMat,
      archetype: recipe.archetype,
      isWhirlBeam,
      isSolidRockWall: isWall,
      isSolidRockForm: false,
      onUpdateRocks: onUpdateLightning,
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

  // Route FIRE + COMPRESS through the Water-style Dual-Shell Orb rig below so it shares the smooth orb + spiraling ribbons comet look
  if (false && element === 'FIRE' && !isWall && form === 'compress') {
    bodyPivot.position.z = recipe.radius;
    const trueLength = recipe.radius * 2;
    // Larger forward-biased golden-yellow core so the yellow side clearly shines through the red outer flares
    const fireCoreGeo = new THREE.IcosahedronGeometry(recipe.radius * 0.92, 2);
    fireCoreGeo.scale(0.98, 0.98, 1.18);
    fireCoreGeo.translate(0, 0, recipe.radius * 0.12);
    const innerTonguesGeo = buildSweptFlameTonguesGeometry(
      recipe.radius * 0.96,
      recipe.radius * 2.5,
      6,
      0.22,
      0.66,
      0.1,
    );
    const outerTonguesGeo = buildSweptFlameTonguesGeometry(
      recipe.radius * 1.18,
      recipe.radius * 3.15,
      6,
      0.48,
      0.72,
      0.02,
    );
    outerTonguesGeo.rotateZ(Math.PI / 6);
    extraGeos.push(fireCoreGeo, innerTonguesGeo, outerTonguesGeo);

    const coreHeadMat = createSpellShaderMaterial(
      { ...preset, colorCore: '#fef08a', colorMid: '#facc15', colorEdge: '#ea580c' },
      noiseTex,
      true,
      false,
    );
    const innerTongueMat = createSpellShaderMaterial(
      { ...preset, colorCore: '#fde047', colorMid: '#ea580c', colorEdge: '#b91c1c' },
      noiseTex,
      false,
      true,
    );
    innerTongueMat.uniforms.uCelStep.value = 2.0;
    const outerTongueMat = createSpellShaderMaterial(
      { ...preset, colorCore: '#f97316', colorMid: '#dc2626', colorEdge: '#7f1d1d' },
      noiseTex,
      false,
      true,
    );
    outerTongueMat.uniforms.uCelStep.value = 2.0;
    const fireOutlineMat = createSpellOutlineMaterial(preset, noiseTex);
    extraMats.push(coreHeadMat, innerTongueMat, outerTongueMat);

    const outlineMesh = new THREE.Mesh(fireCoreGeo, fireOutlineMat);
    outlineMesh.renderOrder = 10;
    const coreHeadMesh = new THREE.Mesh(fireCoreGeo, coreHeadMat);
    coreHeadMesh.renderOrder = 11;
    const innerTonguesMesh = new THREE.Mesh(innerTonguesGeo, innerTongueMat);
    innerTonguesMesh.renderOrder = 12;
    const outerTonguesMesh = new THREE.Mesh(outerTonguesGeo, outerTongueMat);
    outerTonguesMesh.renderOrder = 13;

    bodyPivot.add(outlineMesh, coreHeadMesh, innerTonguesMesh, outerTonguesMesh, accentRing);
    group.add(bodyPivot);

    const fireRigMats: THREE.ShaderMaterial[] = [coreHeadMat, innerTongueMat, outerTongueMat];
    const motionUpdater = attachCompressMotionRig(
      group,
      'FIRE',
      recipe,
      preset,
      textures,
      extraGeos,
      extraMats,
      fireRigMats,
    );

    const onUpdateFireComet: DualShellSpellRig['onUpdateRocks'] = (
      elapsedSec,
      opacity,
      surged,
      _dissolve = 0,
      motion = 0,
    ) => {
      const m = Math.max(0, Math.min(1.2, motion));
      bodyPivot.scale.set(1 - m * 0.06, 1 - m * 0.06, 1 + m * 0.22);
      innerTonguesMesh.rotation.z = elapsedSec * (1.8 + m * 1.4);
      outerTonguesMesh.rotation.z = -elapsedSec * (1.4 + m * 1.2);
      motionUpdater(elapsedSec, opacity, surged, m);
    };

    return {
      group,
      bodyPivot,
      materials: fireRigMats,
      outlineMat: fireOutlineMat,
      accentRing,
      accentMat,
      archetype: recipe.archetype,
      isWhirlBeam: false,
      isFireComet: true,
      onUpdateRocks: onUpdateFireComet,
      length: trueLength,
      preset,
      dispose: () => {
        ringGeo.dispose();
        fireOutlineMat.dispose();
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

  const corePreset =
    element === 'FIRE'
      ? { ...preset, colorCore: '#fff59d', colorMid: '#ffae00', colorEdge: '#ff4d00' }
      : preset;
  const auraPreset =
    element === 'FIRE'
      ? { ...preset, colorCore: '#ffae00', colorMid: '#ff4d00', colorEdge: '#d91e00' }
      : preset;
  const coreMat = createSpellShaderMaterial(corePreset, noiseTex, true, isOpenRibbon);
  const auraMat = createSpellShaderMaterial(auraPreset, noiseTex, false, isOpenRibbon);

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

    const finMat =
      element === 'FIRE'
        ? createSpellShaderMaterial(
            { ...preset, colorCore: '#ffae00', colorMid: '#ff4d00', colorEdge: '#d91e00' },
            noiseTex,
            false,
            true,
          )
        : createSpellShaderMaterial(preset, noiseTex, true, true);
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
    // (for Fire Whirl, use the classic smooth dual-shell flow closer to the original default model with the reference image palette)
    const helixPreset =
      element === 'FIRE'
        ? { ...preset, colorCore: '#ffae00', colorMid: '#ff4d00', colorEdge: '#d91e00', glow: 1.06 }
        : preset;
    const helixMat = createSpellShaderMaterial(helixPreset, noiseTex, false, true);
    const lightFireHelixMat =
      element === 'FIRE'
        ? createSpellShaderMaterial(
            { ...preset, colorCore: '#fff59d', colorMid: '#ffb703', colorEdge: '#ff4d00', glow: 1.08 },
            noiseTex,
            true,
            true,
          )
        : null;
    extraMats.push(helixMat);
    if (lightFireHelixMat) extraMats.push(lightFireHelixMat);
    const helixGeoA = buildBeamHelixRibbonGeometry(
      recipe.radius * 1.28,
      recipe.length,
      3.2,
      0.22,
      0,
    );
    const helixGeoB = buildBeamHelixRibbonGeometry(
      recipe.radius * 1.16,
      recipe.length,
      3.2,
      0.19,
      Math.PI,
    );
    extraGeos.push(helixGeoA, helixGeoB);
    const helixMeshA = new THREE.Mesh(helixGeoA, helixMat);
    const helixMeshB = new THREE.Mesh(helixGeoB, lightFireHelixMat ?? accentMat);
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

  // Add Compress directional motion tails for Fire, Water & Air orbs (Fire now shares Water's orb + spiraling ribbons comet rig)
  if (
    recipe.archetype === 'orb' &&
    !isWall &&
    (element === 'FIRE' || element === 'WATER' || element === 'AIR')
  ) {
    const orbMotionUpdater = attachCompressMotionRig(
      group,
      element,
      recipe,
      preset,
      textures,
      extraGeos,
      extraMats,
      rigMaterials,
    );
    const prevUpdate = onUpdateRocks;
    onUpdateRocks = (elapsedSec, opacity, surged, dissolve = 0, motion = 0) => {
      const m = Math.max(0, Math.min(1.2, motion));
      bodyPivot.scale.set(1 - m * 0.05, 1 - m * 0.05, 1 + m * 0.16);
      prevUpdate?.(elapsedSec, opacity, surged, dissolve, m);
      orbMotionUpdater(elapsedSec, opacity, surged, m);
    };
  }

  // Upgrade remaining non-vortex, non-compress FIRE spell forms (base bolt, dash crescent, condense lance, walls)
  // while Fire whirl stays close to the default dual-shell vortex and Fire compress matches the Water orb comet rig
  if (element === 'FIRE' && form !== 'whirl' && (form !== 'compress' || isWall)) {
    const tongueRad = recipe.radius * (isWall ? 1.08 : 0.96);
    const tongueLen = isWall ? recipe.length * 0.95 : recipe.length * 0.65;
    const tongueGeo = buildSweptFlameTonguesGeometry(
      tongueRad,
      tongueLen,
      isWall ? 6 : 5,
      0.34,
      0.72,
      0.16,
    );
    tongueGeo.rotateZ(Math.PI);
    tongueGeo.translate(0, 0, isWall ? recipe.length * 0.48 : recipe.length * 0.56);
    const tongueMat = createSpellShaderMaterial(
      { ...preset, colorCore: '#ffae00', colorMid: '#ff4d00', colorEdge: '#d91e00' },
      noiseTex,
      false,
      true,
    );
    const tongueMesh = new THREE.Mesh(tongueGeo, tongueMat);
    tongueMesh.renderOrder = 13;
    bodyPivot.add(tongueMesh);

    extraGeos.push(tongueGeo);
    extraMats.push(tongueMat);
    rigMaterials.push(tongueMat);

    // Keep Lance (`condense`) free of particle propelling trails behind the model
    if (form !== 'condense' || isWall) {
      const emberGeo = new THREE.OctahedronGeometry(0.095, 0);
      emberGeo.scale(0.65, 0.42, 1.85);
      const emberMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color('#ffffff'),
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const emberCount = 14;
      const emberInstanced = new THREE.InstancedMesh(emberGeo, emberMat, emberCount);
      emberInstanced.frustumCulled = false;
      emberInstanced.renderOrder = 14;
      const emberColors = ['#fff59d', '#ffb703', '#ff4d00', '#d91e00'];
      const tmpECol = new THREE.Color();
      for (let i = 0; i < emberCount; i++) {
        tmpECol.set(emberColors[i % emberColors.length]);
        emberInstanced.setColorAt(i, tmpECol);
      }
      if (emberInstanced.instanceColor) emberInstanced.instanceColor.needsUpdate = true;
      bodyPivot.add(emberInstanced);

      extraGeos.push(emberGeo);
      extraMats.push(emberMat);

      const prevFireUpdate = onUpdateRocks;
      onUpdateRocks = (elapsedSec, opacity, surged, dissolve = 0, motion = 0) => {
        prevFireUpdate?.(elapsedSec, opacity, surged, dissolve, motion);
        emberMat.opacity = Math.max(0, Math.min(0.95, opacity * (1 - dissolve * 0.85)));
        for (let i = 0; i < emberCount; i++) {
          const phase = (elapsedSec * 1.45 + i / emberCount) % 1;
          const ang = i * 2.39996 + elapsedSec * 2.2;
          const radial = recipe.radius * (0.45 + (i % 4) * 0.28) * (isWall ? 1.15 : 1.0 - phase * 0.35);
          const z = isWall
            ? phase * trueLength * 1.1
            : trueLength * 0.65 - phase * trueLength * 1.15;
          _rockDummy.position.set(Math.cos(ang) * radial, Math.sin(ang) * radial, z);
          _rockDummy.rotation.set(elapsedSec * 4.5 + i, elapsedSec * 3.2 - i, ang);
          _rockDummy.scale.setScalar((0.7 + (i % 3) * 0.24) * (1 - phase * 0.65) * (surged ? 1.2 : 1));
          _rockDummy.updateMatrix();
          emberInstanced.setMatrixAt(i, _rockDummy.matrix);
        }
        emberInstanced.instanceMatrix.needsUpdate = true;
      };
    }
  }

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
 * Updates shader uniforms and any embedded Earth rock instances, motion tails, or multi-bolt rigs without allocating objects.
 */
export function updateSpellRigUniforms(
  rig: DualShellSpellRig,
  elapsedSec: number,
  dissolve: number,
  opacity: number,
  surged: boolean,
  uvScaleY = 1.0,
  zNormalScale = 1.0,
  motion = 0.0,
): void {
  const surgeVal = surged ? 1.0 : 0.0;
  for (let i = 0; i < rig.materials.length; i++) {
    const u = rig.materials[i].uniforms;
    u.uTime.value = elapsedSec;
    u.uDissolve.value = dissolve;
    u.uOpacity.value = opacity;
    u.uSurge.value = surgeVal;
    u.uUvScaleY.value = uvScaleY;
    if ('uMotion' in u) {
      u.uMotion.value = motion;
    }
  }
  if (rig.outlineMat) {
    rig.outlineMat.uniforms.uTime.value = elapsedSec;
    rig.outlineMat.uniforms.uDissolve.value = dissolve;
    rig.outlineMat.uniforms.uOpacity.value = opacity;
    rig.outlineMat.uniforms.uUvScaleY.value = uvScaleY;
    rig.outlineMat.uniforms.uZNormalScale.value = zNormalScale;
    rig.outlineMat.uniforms.uSurge.value = surgeVal;
  }
  rig.accentMat.color.set(
    surged
      ? '#fde047'
      : rig.isSolidRockForm
        ? '#f59e0b'
        : rig.preset.noise === 'flames'
          ? '#ff3b00'
          : rig.preset.colorCore,
  );
  rig.accentMat.opacity = Math.max(
    0,
    Math.min(rig.isSolidRockWall ? 0.55 : 0.95, opacity * (1 - dissolve * 0.9)),
  );
  rig.onUpdateRocks?.(elapsedSec, opacity, surged, dissolve, motion);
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
