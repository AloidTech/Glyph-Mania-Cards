import * as THREE from 'three';
import type { ElementId, FormKey } from './types';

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
    archetype: 'vortex',
    radius: 1.04,
    length: 2.9,
    taper: 0.16,
    twist: 3.4,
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

  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec2 sUv = uv + uScroll * uTime;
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

    float alpha = smoothstep(uDissolve, uDissolve + 0.22, combined);
    if (alpha < 0.04) discard;

    float edgeHot =
      smoothstep(uDissolve + 0.22, uDissolve + 0.04, combined) * step(0.02, uDissolve);

    vec3 edgeCol = mix(uColorEdge, vec3(0.92, 0.35, 0.05), uSurge * 0.45);
    vec3 midCol = mix(uColorMid, vec3(0.99, 0.78, 0.12), uSurge * 0.55);
    vec3 coreCol = mix(uColorCore, vec3(1.0, 0.99, 0.88), uSurge * 0.65);

    vec3 col = mix(edgeCol, midCol, smoothstep(0.16, 0.62, combined));
    col = mix(col, coreCol, clamp(smoothstep(0.58, 0.92, combined) + edgeHot * 0.75, 0.0, 1.0));

    if (uIsCore > 0.5) {
      col = mix(midCol, coreCol, 0.72) * (uGlow * 1.08);
      gl_FragColor = vec4(col, alpha * 0.98 * uOpacity);
    } else {
      col *= uGlow * (0.88 + fresnel * 0.72);
      gl_FragColor = vec4(col, alpha * 0.88 * uOpacity);
    }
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
  uniform vec2 uTexelSize;
  uniform float uPaletteSteps;
  uniform float uFlash;
  uniform float uUseDepthOutline;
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
    vec4 texel = texture2D(tDiffuse, vUv);
    vec3 col = linearToSRGB(texel.rgb);

    if (uPaletteSteps > 1.0) {
      col = floor(col * uPaletteSteps + 0.5) / uPaletteSteps;
    }

    // Crisp 1-texel retro pixel-art ink outline around 3D silhouettes (wizards, spells, pillars)
    if (uUseDepthOutline > 0.5) {
      float dC = linearizeDepth(texture2D(tDepth, vUv).r);
      if (dC < uCameraFar * 0.55) {
        float dL = linearizeDepth(texture2D(tDepth, vUv + vec2(-uTexelSize.x, 0.0)).r);
        float dR = linearizeDepth(texture2D(tDepth, vUv + vec2(uTexelSize.x, 0.0)).r);
        float dU = linearizeDepth(texture2D(tDepth, vUv + vec2(0.0, uTexelSize.y)).r);
        float dD = linearizeDepth(texture2D(tDepth, vUv + vec2(0.0, -uTexelSize.y)).r);
        float maxDiff = max(max(dL - dC, dR - dC), max(dU - dC, dD - dC));
        float threshold = max(0.42, dC * 0.065);
        if (maxDiff > threshold) {
          col = mix(col, vec3(0.08, 0.07, 0.10), 0.78);
        }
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

export class SpellStudioTextureCache {
  private readonly noiseMap: Record<SpellNoiseKind, THREE.DataTexture>;
  readonly sigilTexture: THREE.CanvasTexture;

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

  dispose(): void {
    this.noiseMap.flames.dispose();
    this.noiseMap.voronoi.dispose();
    this.noiseMap.swirl.dispose();
    this.sigilTexture.dispose();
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

  // Lathe profiles for 'beam' (piercing lance) and 'vortex' (flared drill cone).
  // After rotateX(PI / 2), h = 0 sits at z = 0 (back anchor) and h = 1 extends to z = +len (front tip)!
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 18; i++) {
    const h = i / 18;
    const rad =
      recipe.archetype === 'vortex'
        ? Math.max(0.05, r * (recipe.taper + (1 - recipe.taper) * Math.pow(h, 1.25))) +
          0.09 * Math.sin(h * Math.PI * 3) * r
        : Math.max(0.05, r * (1 - (1 - recipe.taper) * h) * (i === 0 ? 0.55 : 1));
    pts.push(new THREE.Vector2(rad, h * len));
  }

  const lathe = new THREE.LatheGeometry(pts, 24);
  lathe.rotateX(Math.PI / 2);
  applyTwistZ(lathe, recipe.twist);
  return lathe;
}

export function createSpellShaderMaterial(
  preset: SpellEffectPreset,
  noiseTexture: THREE.Texture,
  isCore: boolean,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: SPELL_VERTEX_SHADER,
    fragmentShader: SPELL_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: isCore,
    side: THREE.DoubleSide,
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
    },
  });
}

export interface DualShellSpellRig {
  group: THREE.Group;
  /** Inner body pivot so orbs spin around their center while group stays anchored at back tail (z = 0). */
  bodyPivot: THREE.Group;
  materials: THREE.ShaderMaterial[];
  accentRing: THREE.Mesh;
  accentMat: THREE.MeshBasicMaterial;
  archetype: SpellArchetype;
  length: number;
  preset: SpellEffectPreset;
  dispose: () => void;
}

/**
 * Builds a complete back-anchored (z = 0) 3-part Spell Studio 3D spell rig:
 * 1) Inner incandescent core shell (0.64 scale, depthWrite true, tight displacement)
 * 2) Outer turbulent energy aura shell (1.0 scale, Fresnel rim + dissolve)
 * 3) Secondary elemental energy ring (encircling orb/crescent; anchored at back tail for beam/vortex)
 */
export function createDualShellSpellRig(
  form: FormKey | 'base',
  element: ElementId,
  textures: SpellStudioTextureCache,
): DualShellSpellRig {
  const recipe = FORM_MODEL_RECIPES[form] ?? FORM_MODEL_RECIPES.dash;
  const preset = SPELL_ELEMENT_PRESETS[element];
  const noiseTex = textures.getNoise(preset.noise);

  const group = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const coreGeo = buildArchetypeGeometry(recipe, 0.64);
  const auraGeo = buildArchetypeGeometry(recipe, 1.0);

  // Align inner core inside back-anchored aura shell
  if (recipe.archetype === 'orb') {
    bodyPivot.position.z = recipe.radius;
  } else if (recipe.archetype === 'crescent') {
    auraGeo.computeBoundingBox();
    coreGeo.computeBoundingBox();
    const auraSpan = auraGeo.boundingBox ? auraGeo.boundingBox.max.z - auraGeo.boundingBox.min.z : recipe.length;
    const coreSpan = coreGeo.boundingBox ? coreGeo.boundingBox.max.z - coreGeo.boundingBox.min.z : recipe.length * 0.64;
    coreGeo.translate(0, 0, (auraSpan - coreSpan) * 0.42);
  } else {
    // Beam & vortex core stretches to ~88% of aura length from the same z = 0 back anchor
    coreGeo.scale(1, 1, 1.36);
  }

  const coreMat = createSpellShaderMaterial(preset, noiseTex, true);
  const auraMat = createSpellShaderMaterial(preset, noiseTex, false);

  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.renderOrder = 1;
  const auraMesh = new THREE.Mesh(auraGeo, auraMat);
  auraMesh.renderOrder = 2;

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
    opacity: 0.85,
    depthWrite: false,
  });
  const accentRing = new THREE.Mesh(ringGeo, accentMat);
  accentRing.renderOrder = 3;
  if (recipe.archetype === 'crescent') {
    accentRing.rotation.y = Math.PI / 2;
    accentRing.position.z = recipe.length * 0.44;
    accentRing.scale.set(0.85, 0.85, 0.85);
    group.add(bodyPivot, accentRing);
  } else if (recipe.archetype === 'orb') {
    // Orbit around the orb's center (inside bodyPivot at z = recipe.radius)
    bodyPivot.add(accentRing);
    group.add(bodyPivot);
  } else {
    // Place outer ring cleanly at the back anchor (z = 0.08) of beams, lances, and vortex drills
    accentRing.position.z = 0.08;
    group.add(bodyPivot, accentRing);
  }

  return {
    group,
    bodyPivot,
    materials: [coreMat, auraMat],
    accentRing,
    accentMat,
    archetype: recipe.archetype,
    length: recipe.archetype === 'orb' ? recipe.radius * 2 : recipe.length,
    preset,
    dispose: () => {
      coreGeo.dispose();
      auraGeo.dispose();
      ringGeo.dispose();
      coreMat.dispose();
      auraMat.dispose();
      accentMat.dispose();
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
): void {
  const surgeVal = surged ? 1.0 : 0.0;
  for (let i = 0; i < rig.materials.length; i++) {
    const u = rig.materials[i].uniforms;
    u.uTime.value = elapsedSec;
    u.uDissolve.value = dissolve;
    u.uOpacity.value = opacity;
    u.uSurge.value = surgeVal;
  }
  rig.accentMat.opacity = Math.max(0, Math.min(0.95, opacity * (1 - dissolve * 0.9)));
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
