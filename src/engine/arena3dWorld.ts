import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { ActiveStatusEffect, ElementId, WizardReactionState } from './types';

/** Shared 3D Arena World Constants (X axis = duel runway, Y = up, Z = camera depth). */
export const ARENA_3D_GROUND_Y = -1.35;
export const ARENA_3D_CAST_Y = 0.08;
export const ARENA_3D_WIZARD_X = 5.4;
export const ARENA_3D_HUD_Y = ARENA_3D_GROUND_Y + 2.95;

export interface Wizard3DRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  capeMesh: THREE.Mesh;
  staffCrystal: THREE.Mesh;
  crystalMat: THREE.MeshStandardMaterial;
  robeMat: THREE.MeshStandardMaterial;
  trimMat: THREE.MeshStandardMaterial;
  stunOrbitGroup: THREE.Group;
  statusRingMesh: THREE.Mesh;
  statusRingMat: THREE.MeshBasicMaterial;
  baseX: number;
  facingDir: 1 | -1;
  dispose: () => void;
}

export type ArenaSkyTheme = 'day' | 'crimson' | 'cobalt';

export interface Arena3DStage {
  group: THREE.Group;
  envTexture: THREE.Texture;
  clouds: THREE.Group;
  update: (elapsedSec: number, dtSec?: number, skyTheme?: ArenaSkyTheme) => void;
  dispose: () => void;
}

/** Deterministic 2D hash in [0, 1) for crisp repeatable stone grain without random flicker. */
function hash2D(x: number, y: number, seed = 1337): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Applies mipmapped anisotropic filtering so surfaces stay crisp up close and never shimmer/crawl at distance. */
function configureStableWorldTexture(
  tex: THREE.CanvasTexture,
  renderer: THREE.WebGLRenderer,
  isColor: boolean,
  repeatX?: number,
  repeatY?: number,
): THREE.CanvasTexture {
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (repeatX !== undefined && repeatY !== undefined) {
    tex.repeat.set(repeatX, repeatY);
  }
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  return tex;
}

/**
 * High-detail 512×512 procedural travertine & sandstone courtyard floor brick set
 * (albedo + bump + roughness maps) with chiseled bevels, stone grain, hairline cracks,
 * and moss-tufted mortar seams, pre-filtered via mipmaps + anisotropy.
 */
function createGroundStoneTextureSet(renderer: THREE.WebGLRenderer): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  if (ctx && bCtx && rCtx) {
    // Deep earthy recessed mortar base
    ctx.fillStyle = '#756857';
    ctx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#1f1f1f';
    bCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#f5f5f5'; // Very matte mortar (~0.96 roughness)
    rCtx.fillRect(0, 0, size, size);

    // 8 staggered ashlar courtyard flagstone courses (exact tiling at 512px)
    const rowH = 64;
    const mortar = 6;
    const rowPatterns: number[][] = [
      [128, 112, 144, 128],
      [96, 144, 128, 144],
      [144, 112, 128, 128],
      [112, 128, 144, 128],
      [128, 144, 96, 144],
      [144, 96, 144, 128],
      [112, 144, 128, 128],
      [128, 128, 112, 144],
    ];
    const rowShifts = [0, 56, 24, 88, 40, 104, 16, 72];
    const stonePalette = [
      { base: '#d3c9b6', hi: '#eae2d2', sh: '#a79a84', mid: '#c5b9a3' },
      { base: '#c9beaa', hi: '#e2d9c8', sh: '#9d907b', mid: '#bcb09a' },
      { base: '#dacfb9', hi: '#f0e9da', sh: '#b0a38b', mid: '#cdc0a9' },
      { base: '#c1b5a0', hi: '#d9cfbc', sh: '#958873', mid: '#b2a690' },
      { base: '#cfc4af', hi: '#e6decb', sh: '#a39680', mid: '#c1b59f' },
      { base: '#c8bc9f', hi: '#e0d6be', sh: '#9b8f74', mid: '#b9ac8e' },
    ];

    const drawSingleFlagstone = (
      sx: number,
      sy: number,
      sw: number,
      sh: number,
      rowIdx: number,
      colIdx: number,
    ) => {
      const ix = sx + mortar / 2;
      const iy = sy + mortar / 2;
      const iw = sw - mortar;
      const ih = sh - mortar;
      const h0 = hash2D(colIdx, rowIdx, 41);
      const h1 = hash2D(colIdx, rowIdx, 97);
      const pal = stonePalette[Math.floor(h0 * stonePalette.length) % stonePalette.length];

      // Subtle warm-to-cool mortar lip right around each stone
      ctx.fillStyle = '#8b7e6b';
      ctx.fillRect(ix - 1, iy - 1, iw + 2, ih + 2);

      // Stone body
      ctx.fillStyle = pal.base;
      ctx.fillRect(ix, iy, iw, ih);

      // Soft inner tonal wash (natural weathered sandstone variation)
      const grad = ctx.createLinearGradient(ix, iy, ix + iw, iy + ih);
      grad.addColorStop(0, pal.hi);
      grad.addColorStop(0.45, pal.base);
      grad.addColorStop(1, pal.mid);
      ctx.globalAlpha = 0.42;
      ctx.fillStyle = grad;
      ctx.fillRect(ix + 2, iy + 2, iw - 4, ih - 4);
      ctx.globalAlpha = 1;

      // Chiseled sunlit top-left bevel & shaded bottom-right chamfer
      ctx.fillStyle = pal.hi;
      ctx.fillRect(ix, iy, iw, 4);
      ctx.fillRect(ix, iy, 4, ih);
      ctx.fillStyle = pal.sh;
      ctx.fillRect(ix, iy + ih - 5, iw, 5);
      ctx.fillRect(ix + iw - 5, iy, 5, ih);

      // Crisp inner highlight hairline along top/left lip
      ctx.fillStyle = '#f5efe2';
      ctx.globalAlpha = 0.45;
      ctx.fillRect(ix + 1, iy + 1, iw - 4, 2);
      ctx.fillRect(ix + 1, iy + 1, 2, ih - 4);
      ctx.globalAlpha = 1;

      // Fine travertine mineral speckles & pits (clipped inside stone)
      for (let s = 0; s < 14; s++) {
        const px = ix + 6 + Math.floor(hash2D(colIdx * 19 + s, rowIdx * 23, 301) * Math.max(4, iw - 14));
        const py = iy + 6 + Math.floor(hash2D(colIdx * 29 + s, rowIdx * 31, 409) * Math.max(4, ih - 14));
        const pw = s % 3 === 0 ? 6 : 4;
        const ph = s % 4 === 0 ? 4 : 3;
        ctx.fillStyle = s % 3 === 0 ? pal.hi : pal.sh;
        ctx.globalAlpha = s % 3 === 0 ? 0.32 : 0.28;
        ctx.fillRect(px, py, pw, ph);
      }
      ctx.globalAlpha = 1;

      // Occasional organic weathering crack on ~35% of stones
      if (h1 > 0.65) {
        const cx = ix + Math.floor(iw * (0.25 + hash2D(colIdx, rowIdx, 521) * 0.45));
        const cy = iy + Math.floor(ih * (0.2 + hash2D(colIdx, rowIdx, 613) * 0.35));
        ctx.fillStyle = '#8b7e6b';
        ctx.globalAlpha = 0.65;
        ctx.fillRect(cx, cy, 14, 2);
        ctx.fillRect(cx + 12, cy + 2, 2, 10);
        ctx.fillRect(cx + 14, cy + 10, 8, 2);
        ctx.globalAlpha = 1;

        bCtx.fillStyle = '#555555';
        bCtx.fillRect(cx, cy, 14, 2);
        bCtx.fillRect(cx + 12, cy + 2, 2, 10);
      }

      // Bump map: elevated beveled flagstone face with slight per-stone height variation
      const heightLvl = 185 + Math.floor(h0 * 40);
      const bevelLvl = Math.max(90, heightLvl - 65);
      bCtx.fillStyle = `rgb(${bevelLvl},${bevelLvl},${bevelLvl})`;
      bCtx.fillRect(ix, iy, iw, ih);
      bCtx.fillStyle = `rgb(${heightLvl},${heightLvl},${heightLvl})`;
      bCtx.fillRect(ix + 4, iy + 4, iw - 8, ih - 8);

      // Roughness map: worn smoother stone centers (0.72-0.84), rougher chiseled edges (0.90)
      const roughEdge = 228;
      const roughFace = 184 + Math.floor(h1 * 28);
      rCtx.fillStyle = `rgb(${roughEdge},${roughEdge},${roughEdge})`;
      rCtx.fillRect(ix, iy, iw, ih);
      rCtx.fillStyle = `rgb(${roughFace},${roughFace},${roughFace})`;
      rCtx.fillRect(ix + 5, iy + 5, iw - 10, ih - 10);

      // Tasteful moss tufts peeking from selected mortar corners (~22% of joints)
      if (hash2D(colIdx, rowIdx, 773) > 0.78) {
        const mx = ix - 2;
        const my = iy + ih - 5;
        ctx.fillStyle = '#5d8350';
        ctx.fillRect(mx, my, 12, 7);
        ctx.fillStyle = '#7fa56d';
        ctx.fillRect(mx + 2, my + 1, 7, 3);
        rCtx.fillStyle = '#f0f0f0';
        rCtx.fillRect(mx, my, 12, 7);
      }
    };

    for (let row = 0; row < rowPatterns.length; row++) {
      const y = row * rowH;
      const widths = rowPatterns[row];
      const shift = rowShifts[row];
      let x = -shift;
      let col = 0;
      while (x < size) {
        const w = widths[col % widths.length];
        drawSingleFlagstone(x, y, w, rowH, row, col);
        // Seamless horizontal wrap for stones straddling the 0/512 edge
        if (x < 0) {
          drawSingleFlagstone(x + size, y, w, rowH, row, col);
        }
        x += w;
        col++;
      }
    }
  }

  const map = configureStableWorldTexture(
    new THREE.CanvasTexture(albedoCanvas),
    renderer,
    true,
    16,
    12,
  );
  const bumpMap = configureStableWorldTexture(
    new THREE.CanvasTexture(bumpCanvas),
    renderer,
    false,
    16,
    12,
  );
  const roughnessMap = configureStableWorldTexture(
    new THREE.CanvasTexture(roughCanvas),
    renderer,
    false,
    16,
    12,
  );
  return { map, bumpMap, roughnessMap };
}

/** Procedural crisp rune-bordered stone duelists' runway strip texture with gold frieze & slate curbs. */
function createRunwayStripTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Cool ashlar slate center lane (contrasts sharply against warm courtyard)
    ctx.fillStyle = '#d8dee8';
    ctx.fillRect(0, 0, w, h);

    // Alternating stone slab bands along runway
    for (let x = 0; x < w; x += 64) {
      ctx.fillStyle = (x / 64) % 2 === 0 ? '#dde3ec' : '#cfd7e3';
      ctx.fillRect(x, 20, 64, h - 40);
      ctx.fillStyle = '#9aa5b8';
      ctx.fillRect(x, 20, 2, h - 40);
      ctx.fillStyle = '#eef3fa';
      ctx.fillRect(x + 2, 20, 2, h - 40);
    }

    // Outer crisp dark slate ink curbs
    ctx.fillStyle = '#232833';
    ctx.fillRect(0, 0, w, 6);
    ctx.fillRect(0, h - 6, w, 6);

    // Warm sandstone & burnished gold engraved border frieze bands
    ctx.fillStyle = '#5a6375';
    ctx.fillRect(0, 6, w, 14);
    ctx.fillRect(0, h - 20, w, 14);
    ctx.fillStyle = '#3c4352';
    ctx.fillRect(0, 19, w, 2);
    ctx.fillRect(0, h - 21, w, 2);

    // Repeating burnished gold pixel-rune frieze along both margins
    for (let x = 8; x < w; x += 32) {
      ctx.fillStyle = '#d4a147';
      ctx.fillRect(x + 4, 9, 8, 2);
      ctx.fillRect(x + 2, 11, 12, 3);
      ctx.fillRect(x + 4, 14, 8, 2);
      ctx.fillStyle = '#f7df99';
      ctx.fillRect(x + 6, 11, 4, 3);

      ctx.fillStyle = '#d4a147';
      ctx.fillRect(x + 4, h - 16, 8, 2);
      ctx.fillRect(x + 2, h - 14, 12, 3);
      ctx.fillRect(x + 4, h - 11, 8, 2);
      ctx.fillStyle = '#f7df99';
      ctx.fillRect(x + 6, h - 14, 4, 3);

      // Divider stud between frieze motifs
      ctx.fillStyle = '#b48332';
      ctx.fillRect(x + 22, 11, 3, 3);
      ctx.fillRect(x + 22, h - 14, 3, 3);
    }

    // Inner center runner guide lines & slate sight dashes
    ctx.fillStyle = '#a9b4c6';
    ctx.fillRect(0, h / 2 - 15, w, 2);
    ctx.fillRect(0, h / 2 + 13, w, 2);

    ctx.fillStyle = '#6f7c91';
    for (let x = 18; x < w; x += 64) {
      ctx.fillRect(x, h / 2 - 3, 20, 6);
      ctx.fillStyle = '#e7edf6';
      ctx.fillRect(x + 2, h / 2 - 2, 16, 2);
      ctx.fillStyle = '#c49642';
      ctx.fillRect(x + 28, h / 2 - 2, 4, 4);
      ctx.fillStyle = '#6f7c91';
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3.5, 1);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  return tex;
}

/**
 * High-resolution 512×512 mipmapped sandstone masonry brick set (albedo + bump)
 * for citadel towers, curtain walls & arena pillars. Sized & filtered to stay rock-steady
 * without sub-pixel shifting or crawling even during slow camera drifts.
 */
function createStoneBrickTextureSet(
  renderer: THREE.WebGLRenderer,
  baseHex = '#c8b89d',
  altHex = '#b8a589',
  darkHex = '#a69276',
  mortarHex = '#7d6e5a',
  highlightHex = '#ded2bc',
  repeatX = 1.5,
  repeatY = 2.5,
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  if (ctx && bCtx) {
    ctx.fillStyle = mortarHex;
    ctx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#2a2a2a';
    bCtx.fillRect(0, 0, size, size);

    // 8 balanced courses of 128×64 masonry blocks (well below Nyquist aliasing at castle distance)
    const brickH = 64;
    const brickW = 128;
    const mortar = 6;
    const rows = size / brickH;
    const cols = size / brickW;

    for (let row = 0; row < rows; row++) {
      const y = row * brickH;
      const shift = (row % 2) * (brickW / 2);
      for (let col = -1; col <= cols; col++) {
        const x = col * brickW + shift;
        const wrappedCol = ((col % cols) + cols) % cols;
        const h0 = hash2D(wrappedCol, row, 19);
        const h1 = hash2D(wrappedCol, row, 83);
        const ix = x + mortar / 2;
        const iy = y + mortar / 2;
        const iw = brickW - mortar;
        const ih = brickH - mortar;

        ctx.fillStyle = h0 < 0.24 ? darkHex : h0 < 0.62 ? altHex : baseHex;
        ctx.fillRect(ix, iy, iw, ih);

        // Soft top-to-bottom stone shading gradient (reduces harsh 1px shimmer)
        const g = ctx.createLinearGradient(ix, iy, ix, iy + ih);
        g.addColorStop(0, highlightHex);
        g.addColorStop(0.22, 'rgba(255,255,255,0)');
        g.addColorStop(0.82, 'rgba(0,0,0,0)');
        g.addColorStop(1, darkHex);
        ctx.globalAlpha = 0.48;
        ctx.fillStyle = g;
        ctx.fillRect(ix, iy, iw, ih);
        ctx.globalAlpha = 1;

        // Gentle chiseled side bevels
        ctx.fillStyle = highlightHex;
        ctx.globalAlpha = 0.42;
        ctx.fillRect(ix, iy, iw, 4);
        ctx.fillRect(ix, iy, 4, ih);
        ctx.fillStyle = darkHex;
        ctx.globalAlpha = 0.45;
        ctx.fillRect(ix, iy + ih - 5, iw, 5);
        ctx.fillRect(ix + iw - 5, iy, 5, ih);
        ctx.globalAlpha = 1;

        // Subtle sandstone grain speckles
        for (let k = 0; k < 6; k++) {
          const sx = ix + 8 + Math.floor(hash2D(wrappedCol * 11 + k, row * 17, 211) * (iw - 20));
          const sy = iy + 8 + Math.floor(hash2D(wrappedCol * 13 + k, row * 29, 317) * (ih - 20));
          ctx.fillStyle = k % 2 === 0 ? highlightHex : darkHex;
          ctx.globalAlpha = 0.22;
          ctx.fillRect(sx, sy, 6, 4);
        }
        ctx.globalAlpha = 1;

        // Matching bump relief
        const bVal = 175 + Math.floor(h1 * 45);
        bCtx.fillStyle = `rgb(${bVal - 55},${bVal - 55},${bVal - 55})`;
        bCtx.fillRect(ix, iy, iw, ih);
        bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
        bCtx.fillRect(ix + 4, iy + 4, iw - 8, ih - 8);
      }
    }
  }

  const map = configureStableWorldTexture(
    new THREE.CanvasTexture(canvas),
    renderer,
    true,
    repeatX,
    repeatY,
  );
  const bumpMap = configureStableWorldTexture(
    new THREE.CanvasTexture(bumpCanvas),
    renderer,
    false,
    repeatX,
    repeatY,
  );
  return { map, bumpMap };
}

/** Procedural scalloped pixel-art roof shingle texture (royal blue, crimson, or cobalt). */
function createRoofTileTexture(
  renderer: THREE.WebGLRenderer,
  baseHex: string,
  highlightHex: string,
  shadowHex: string,
): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);

    const rowH = 16;
    const tileW = 16;
    for (let row = 0; row < size / rowH; row++) {
      const y = row * rowH;
      const shift = (row % 2) * (tileW / 2);
      for (let col = -1; col <= size / tileW; col++) {
        const x = col * tileW + shift;
        ctx.fillStyle = baseHex;
        ctx.fillRect(x + 1, y + 1, tileW - 2, rowH - 3);
        // Sunlit tile crest
        ctx.fillStyle = highlightHex;
        ctx.fillRect(x + 2, y + 2, tileW - 4, 3);
        // Deep overlap shadow under each shingle row
        ctx.fillStyle = shadowHex;
        ctx.fillRect(x, y + rowH - 3, tileW, 3);
        ctx.fillRect(x, y, 2, rowH);
      }
    }
  }

  const tex = configureStableWorldTexture(new THREE.CanvasTexture(canvas), renderer, true, 2, 2);
  return tex;
}

/** Procedural stepped retro pixel sky dome texture for Day, Crimson Cast, or Cobalt Cast atmospheres. */
function createPixelSkyDomeTexture(theme: ArenaSkyTheme = 'day'): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const bands: Array<[number, number, string]> =
      theme === 'crimson'
        ? [
            [0, 22, '#541426'],
            [22, 38, '#7c1e34'],
            [38, 54, '#ad2e44'],
            [54, 68, '#d45158'],
            [68, 82, '#eb8372'],
            [82, 128, '#f09c86'],
          ]
        : theme === 'cobalt'
          ? [
              [0, 22, '#111d47'],
              [22, 38, '#1b3473'],
              [38, 54, '#2751a1'],
              [54, 68, '#4176c7'],
              [68, 82, '#6fa3e0'],
              [82, 128, '#87b8eb'],
            ]
          : [
              [0, 22, '#6caee8'],
              [22, 38, '#84bff0'],
              [38, 54, '#a2d2f6'],
              [54, 68, '#bfe1fa'],
              [68, 82, '#d6ecfb'],
              [82, 128, '#d6ebfa'],
            ];

    for (const [y0, y1, col] of bands) {
      ctx.fillStyle = col;
      ctx.fillRect(0, y0, w, y1 - y0);
    }

    // Crisp retro 2px dither stitches along every sky band boundary
    const stitches: Array<[number, string]> = [
      [21, bands[1][2]],
      [37, bands[2][2]],
      [53, bands[3][2]],
      [67, bands[4][2]],
    ];
    for (const [sy, scol] of stitches) {
      ctx.fillStyle = scol;
      for (let x = 0; x < w; x += 4) {
        ctx.fillRect(x, sy, 2, 2);
        ctx.fillRect(x + 2, sy - 2, 2, 2);
      }
    }

    // Celestial disc glow high in the back-right sky
    const sunX = 182;
    const sunY = 36;
    if (theme === 'crimson') {
      ctx.fillStyle = 'rgba(253, 186, 116, 0.32)';
      ctx.fillRect(sunX - 22, sunY - 15, 44, 30);
      ctx.fillStyle = 'rgba(254, 215, 170, 0.72)';
      ctx.fillRect(sunX - 12, sunY - 8, 24, 16);
      ctx.fillStyle = '#fff7ed';
      ctx.fillRect(sunX - 5, sunY - 5, 10, 10);
    } else if (theme === 'cobalt') {
      ctx.fillStyle = 'rgba(147, 197, 253, 0.30)';
      ctx.fillRect(sunX - 22, sunY - 15, 44, 30);
      ctx.fillStyle = 'rgba(224, 242, 254, 0.72)';
      ctx.fillRect(sunX - 12, sunY - 8, 24, 16);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(sunX - 5, sunY - 5, 10, 10);
    } else {
      ctx.fillStyle = 'rgba(254, 240, 138, 0.34)';
      ctx.fillRect(sunX - 20, sunY - 14, 40, 28);
      ctx.fillStyle = 'rgba(255, 251, 235, 0.72)';
      ctx.fillRect(sunX - 11, sunY - 8, 22, 16);
      ctx.fillStyle = '#fffef5';
      ctx.fillRect(sunX - 5, sunY - 5, 10, 10);
    }

    // High-altitude pixel cloud wisps (tinted so they remain legible in dramatic skies)
    ctx.fillStyle =
      theme === 'crimson'
        ? 'rgba(255, 226, 210, 0.62)'
        : theme === 'cobalt'
          ? 'rgba(219, 234, 254, 0.58)'
          : 'rgba(255, 255, 255, 0.75)';
    const wisps: Array<[number, number, number]> = [
      [18, 54, 36],
      [26, 52, 20],
      [92, 60, 44],
      [104, 58, 18],
      [204, 56, 34],
      [212, 54, 16],
      [142, 46, 26],
    ];
    for (const [wx, wy, ww] of wisps) {
      ctx.fillRect(wx, wy, ww, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural carved stone compass & elemental clash medallion inlay for X = 0. */
function createClashMedallionTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const c = size / 2;

    // Outer dark slate stone bezel
    ctx.fillStyle = '#333a47';
    ctx.beginPath();
    ctx.arc(c, c, 122, 0, Math.PI * 2);
    ctx.fill();

    // Burnished sandstone-gold inlaid ring
    ctx.fillStyle = '#cfa458';
    ctx.beginPath();
    ctx.arc(c, c, 112, 0, Math.PI * 2);
    ctx.fill();

    // Inner engraved slate ring
    ctx.strokeStyle = '#3e4756';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(c, c, 94, 0, Math.PI * 2);
    ctx.stroke();

    // Inner pale parchment-stone field
    ctx.fillStyle = '#e7e1d5';
    ctx.beginPath();
    ctx.arc(c, c, 87, 0, Math.PI * 2);
    ctx.fill();

    // 8-point arcane compass star
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const isCardinal = i % 2 === 0;
      const rOuter = isCardinal ? 82 : 62;
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(a);
      ctx.fillStyle = isCardinal ? '#3f4859' : '#9c8356';
      ctx.beginPath();
      ctx.moveTo(0, -rOuter);
      ctx.lineTo(isCardinal ? 11 : 7, 0);
      ctx.lineTo(0, 12);
      ctx.lineTo(isCardinal ? -11 : -7, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 4 vivid elemental inlay gems at diagonal corners (Fire/Water/Earth/Air)
    const gemColors = ['#dc2626', '#2563eb', '#b45309', '#0891b2'];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const gx = Math.round(c + Math.cos(a) * 101);
      const gy = Math.round(c + Math.sin(a) * 101);
      ctx.fillStyle = '#1f242d';
      ctx.fillRect(gx - 8, gy - 8, 16, 16);
      ctx.fillStyle = gemColors[i];
      ctx.fillRect(gx - 6, gy - 6, 12, 12);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(gx - 4, gy - 4, 3, 3);
    }

    // Center dark-slate & gold keystone
    ctx.fillStyle = '#2b3240';
    ctx.beginPath();
    ctx.arc(c, c, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#eab308';
    ctx.fillRect(c - 9, c - 9, 18, 18);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(c - 4, c - 4, 8, 8);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  return tex;
}

/** Procedural crisp runic casting circle floor inlay for P1 (crimson) and P2 (cobalt). */
function createCastingCircleTexture(
  renderer: THREE.WebGLRenderer,
  primaryHex: string,
  accentHex: string,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const c = size / 2;

    // Outer double ring
    ctx.strokeStyle = primaryHex;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(c, c, 114, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(c, c, 94, 0, Math.PI * 2);
    ctx.stroke();

    // Inscribed square & rotated diamond (classic arcane seal)
    ctx.strokeStyle = primaryHex;
    ctx.lineWidth = 4;
    ctx.strokeRect(c - 64, c - 64, 128, 128);
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(Math.PI / 4);
    ctx.strokeRect(-64, -64, 128, 128);
    ctx.restore();

    // 8 pixel-rune notches between outer & inner rings
    ctx.fillStyle = primaryHex;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const rx = Math.round(c + Math.cos(a) * 104);
      const ry = Math.round(c + Math.sin(a) * 104);
      ctx.fillRect(rx - 5, ry - 5, 10, 10);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(rx - 2, ry - 2, 4, 4);
      ctx.fillStyle = primaryHex;
    }

    // Center subtle circle
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(c, c, 36, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  return tex;
}

/** Builds a curved pointed wizard hat cone via LatheGeometry with jaunty backward peak bend. */
function createCurvedWizardHatCone(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const rad = Math.max(0.025, 0.44 * Math.pow(1 - t, 1.05));
    pts.push(new THREE.Vector2(rad, t * 1.05));
  }
  const geo = new THREE.LatheGeometry(pts, 12);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, y / 1.05);
    // Curve the tip slightly backward (-Z) and sideways (+X) for iconic retro silhouette
    pos.setZ(i, pos.getZ(i) - t * t * 0.44);
    pos.setX(i, pos.getX(i) + t * t * 0.14);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a composite 12-part procedural 3D Pixel-Art Wizard Model (`THREE.Group`),
 * bottom-center pivoted at y = 0 facing local +Z (rotated ±PI/2 around Y on the runway).
 */
export function createWizard3DModel(playerIndex: 0 | 1): Wizard3DRig {
  const isP1 = playerIndex === 0;
  const primaryHex = isP1 ? '#c82323' : '#1d4ed8';
  const trimHex = isP1 ? '#7f1d1d' : '#1e3a8a';
  const accentHex = isP1 ? '#f59e0b' : '#38bdf8';
  const eyeHex = isP1 ? '#fef08a' : '#e0f2fe';
  const crystalHex = isP1 ? '#fb923c' : '#38bdf8';

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Distinct PBR roughness/metalness contrast across cloth, leather, brass/gold, wood & glowing crystal
  const robeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: primaryHex,
      roughness: 0.88,
      metalness: 0.04,
      flatShading: true,
    }),
  );
  const trimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: trimHex,
      roughness: 0.82,
      metalness: 0.08,
      flatShading: true,
    }),
  );
  const goldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      roughness: 0.28,
      metalness: 0.78,
      flatShading: true,
    }),
  );
  const leatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#292524',
      roughness: 0.72,
      metalness: 0.12,
      flatShading: true,
    }),
  );
  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#5c3a21',
      roughness: 0.86,
      metalness: 0.05,
      flatShading: true,
    }),
  );
  const hoodShadowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#141418',
      roughness: 0.96,
      metalness: 0.0,
    }),
  );
  const eyeMat = trackMat(new THREE.MeshBasicMaterial({ color: eyeHex }));
  const crystalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: crystalHex,
      emissive: crystalHex,
      emissiveIntensity: 1.35,
      roughness: 0.16,
      metalness: 0.2,
      flatShading: true,
    }),
  );

  // 1. Flared Robe Skirt (LatheGeometry grounded flush at y = 0)
  const robePts = [
    new THREE.Vector2(0.56, 0.0),
    new THREE.Vector2(0.52, 0.22),
    new THREE.Vector2(0.42, 0.65),
    new THREE.Vector2(0.36, 1.05),
    new THREE.Vector2(0.42, 1.38),
    new THREE.Vector2(0.28, 1.5),
  ];
  const robeMesh = new THREE.Mesh(trackGeo(new THREE.LatheGeometry(robePts, 10)), robeMat);
  robeMesh.castShadow = true;
  robeMesh.receiveShadow = true;
  bodyGroup.add(robeMesh);

  // 2. Bottom Robe Hem Gold Trim Band
  const hemMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.54, 0.58, 0.1, 10)),
    goldMat,
  );
  hemMesh.position.y = 0.06;
  bodyGroup.add(hemMesh);

  // 3. Leather Belt + Metallic Gold Buckle
  const beltMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.39, 0.41, 0.13, 10)),
    leatherMat,
  );
  beltMesh.position.y = 0.98;
  bodyGroup.add(beltMesh);

  const buckleMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.16, 0.12)), goldMat);
  buckleMesh.position.set(0, 0.98, 0.39);
  bodyGroup.add(buckleMesh);

  // 4. Shoulder Mantle Collar + Trailing Back Cape
  const mantleMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.28, 0.56, 0.32, 10)),
    trimMat,
  );
  mantleMesh.position.y = 1.36;
  mantleMesh.castShadow = true;
  bodyGroup.add(mantleMesh);

  const capeGeo = trackGeo(new THREE.BoxGeometry(0.62, 1.05, 0.08));
  capeGeo.translate(0, -0.52, 0);
  const capeMesh = new THREE.Mesh(capeGeo, trimMat);
  capeMesh.position.set(0, 1.38, -0.32);
  capeMesh.rotation.x = 0.24;
  capeMesh.castShadow = true;
  bodyGroup.add(capeMesh);

  // 5. Shadowed Hooded Head + Crisp Glowing Pixel Eyes
  const headMesh = new THREE.Mesh(trackGeo(new THREE.IcosahedronGeometry(0.3, 1)), hoodShadowMat);
  headMesh.position.set(0, 1.72, 0.02);
  headMesh.castShadow = true;
  bodyGroup.add(headMesh);

  const eyeGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.065, 0.06));
  const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
  leftEye.position.set(-0.1, 1.73, 0.27);
  const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
  rightEye.position.set(0.1, 1.73, 0.27);
  bodyGroup.add(leftEye, rightEye);

  // 6. Iconic Wide Tilted Wizard Hat Brim + Gold Hatband + Bent Pointed Cone
  const hatGroup = new THREE.Group();
  hatGroup.position.set(0, 1.9, 0.0);
  hatGroup.rotation.x = -0.08;
  bodyGroup.add(hatGroup);

  const brimMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.76, 0.82, 0.09, 12)),
    robeMat,
  );
  brimMesh.castShadow = true;
  hatGroup.add(brimMesh);

  const hatBand = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.44, 0.055, 6, 12)),
    goldMat,
  );
  hatBand.rotation.x = Math.PI / 2;
  hatBand.position.y = 0.08;
  hatGroup.add(hatBand);

  const coneMesh = new THREE.Mesh(trackGeo(createCurvedWizardHatCone()), robeMat);
  coneMesh.position.y = 0.05;
  coneMesh.castShadow = true;
  hatGroup.add(coneMesh);

  // 7. Left Arm Pivot + Flared Sleeve + Gloved Hand
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.44, 1.38, 0.06);
  bodyGroup.add(leftArmPivot);

  const sleeveGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.18, 0.56, 8));
  sleeveGeo.translate(0, -0.26, 0);
  const leftSleeve = new THREE.Mesh(sleeveGeo, robeMat);
  leftSleeve.castShadow = true;
  leftArmPivot.add(leftSleeve);

  const gloveGeo = trackGeo(new THREE.BoxGeometry(0.15, 0.15, 0.15));
  const leftHand = new THREE.Mesh(gloveGeo, leatherMat);
  leftHand.position.set(0, -0.56, 0.04);
  leftArmPivot.add(leftHand);

  // 8. Right Casting Arm Pivot + Arcane Staff + Glowing Octahedron Crystal
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.44, 1.38, 0.06);
  bodyGroup.add(rightArmPivot);

  const rightSleeve = new THREE.Mesh(sleeveGeo, robeMat);
  rightSleeve.castShadow = true;
  rightArmPivot.add(rightSleeve);

  const rightHand = new THREE.Mesh(gloveGeo, leatherMat);
  rightHand.position.set(0, -0.56, 0.04);
  rightArmPivot.add(rightHand);

  const staffGroup = new THREE.Group();
  staffGroup.position.set(0.05, -0.54, 0.14);
  staffGroup.rotation.x = 0.32;
  rightArmPivot.add(staffGroup);

  const shaftMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.045, 0.055, 2.25, 8)),
    woodMat,
  );
  shaftMesh.position.y = 0.25;
  shaftMesh.castShadow = true;
  staffGroup.add(shaftMesh);

  const ferruleMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.085, 0.065, 0.18, 8)),
    goldMat,
  );
  ferruleMesh.position.y = 1.34;
  staffGroup.add(ferruleMesh);

  const cradleMesh = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.18, 0.032, 6, 12, Math.PI * 1.4)),
    goldMat,
  );
  cradleMesh.position.y = 1.54;
  cradleMesh.rotation.z = Math.PI * 0.8;
  staffGroup.add(cradleMesh);

  const staffCrystal = new THREE.Mesh(
    trackGeo(new THREE.OctahedronGeometry(0.14, 0)),
    crystalMat,
  );
  staffCrystal.position.y = 1.56;
  staffGroup.add(staffCrystal);

  // 9. Grounded Contact Shadow Disc (y = 0.02 so wizard never floats)
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#18181b',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
  );
  const shadowDisc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.76, 16)), shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.02;
  root.add(shadowDisc);

  // 10. Overhead 3D Stun Stars Ring (revealed when stunned / knocked down)
  const stunOrbitGroup = new THREE.Group();
  stunOrbitGroup.position.set(0, 2.75, 0);
  stunOrbitGroup.visible = false;
  const starGeo = trackGeo(new THREE.OctahedronGeometry(0.13, 0));
  const starMat = trackMat(new THREE.MeshBasicMaterial({ color: '#fde047' }));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const s = new THREE.Mesh(starGeo, starMat);
    s.position.set(Math.cos(a) * 0.56, 0, Math.sin(a) * 0.56);
    stunOrbitGroup.add(s);
  }
  root.add(stunOrbitGroup);

  // 11. Elemental Status Ground Aura Ring (burning / soaked / gale / bleed)
  const statusRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const statusRingMesh = new THREE.Mesh(trackGeo(new THREE.RingGeometry(0.72, 0.96, 18)), statusRingMat);
  statusRingMesh.rotation.x = -Math.PI / 2;
  statusRingMesh.position.y = 0.04;
  statusRingMesh.visible = false;
  root.add(statusRingMesh);

  const baseX = isP1 ? -ARENA_3D_WIZARD_X : ARENA_3D_WIZARD_X;
  const facingDir: 1 | -1 = isP1 ? 1 : -1;
  root.position.set(baseX, ARENA_3D_GROUND_Y, 0);
  root.rotation.y = isP1 ? Math.PI / 2 : -Math.PI / 2;

  return {
    root,
    bodyGroup,
    leftArmPivot,
    rightArmPivot,
    capeMesh,
    staffCrystal,
    crystalMat,
    robeMat,
    trimMat,
    stunOrbitGroup,
    statusRingMesh,
    statusRingMat,
    baseX,
    facingDir,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

/** Animates a 3D Wizard Rig every frame from combat reaction, cast state, statuses, and recoil. */
const koStartByRig = new WeakMap<Wizard3DRig, { seq: number; startSec: number }>();

export function updateWizard3DAnimation(
  rig: Wizard3DRig,
  elapsedSec: number,
  options: {
    isCasting: boolean;
    isHit: boolean;
    reaction: WizardReactionState;
    statuses: ActiveStatusEffect[];
    pendingStunSec: number;
    recoilWorldX: number;
    castElement?: ElementId;
  },
): void {
  const { isCasting, isHit, reaction, statuses, pendingStunSec, recoilWorldX } = options;

  // Base stance reset
  let posX = rig.baseX + recoilWorldX;
  let posY = ARENA_3D_GROUND_Y;
  let tiltBackX = 0; // Negative tilts backward (-Z in local space)
  let swayZ = 0;
  let leftArmX = -0.18 + Math.sin(elapsedSec * 2.4) * 0.08;
  let rightArmX = -0.45 + Math.cos(elapsedSec * 2.1) * 0.08;
  let crystalPulse = 1.25 + Math.sin(elapsedSec * 4.0) * 0.35;

  const hasBurning =
    reaction.kind === 'burn-flail' || statuses.some((s) => s.effectType === 'BURNING');
  const hasSoaked =
    reaction.kind === 'soaked-shiver' || statuses.some((s) => s.effectType === 'SLOWED');
  const hasWind =
    reaction.kind === 'wind-pushback' || statuses.some((s) => s.effectType === 'GALE_MARK');
  const hasBleed = statuses.some((s) => s.effectType === 'BLEEDING');
  const hasStun =
    reaction.kind === 'stun-knockdown' ||
    reaction.kind === 'stun-getup' ||
    (pendingStunSec > 0 && statuses.length > 0);

  // Idle breathing bob
  rig.bodyGroup.position.y = Math.sin(elapsedSec * 3.1) * 0.045;
  rig.bodyGroup.position.x = 0;
  rig.capeMesh.rotation.x = 0.24 + Math.sin(elapsedSec * 2.8) * 0.07;

  if (reaction.kind === 'ko') {
    // Full dramatic knockout collapse: knocked back, toppled flat onto the arena stone, staff crystal dimmed
    let koTrack = koStartByRig.get(rig);
    if (!koTrack || koTrack.seq !== reaction.seq) {
      koTrack = { seq: reaction.seq, startSec: elapsedSec };
      koStartByRig.set(rig, koTrack);
    }
    const koElapsed = Math.max(0, elapsedSec - koTrack.startSec);
    const fallT = Math.min(1, koElapsed / 0.52);
    const fallEase = 1 - Math.pow(1 - fallT, 3);
    const bounce = fallT > 0.78 ? Math.sin((fallT - 0.78) * Math.PI * 4.5) * 0.06 * (1 - fallT) : 0;
    posX -= rig.facingDir * (0.28 + fallEase * 0.58);
    tiltBackX = -1.52 * fallEase;
    swayZ = (rig.facingDir * 0.24) * fallEase;
    rig.bodyGroup.position.y = Math.max(0.14, 0.26 - fallEase * 0.1 + bounce);
    rig.capeMesh.rotation.x = 0.12 + fallEase * 0.45;
    leftArmX = -0.35 - fallEase * 1.45;
    rightArmX = -0.5 - fallEase * 1.15;
    crystalPulse = Math.max(0.08, 1.4 * (1 - fallEase));
  } else if (reaction.kind === 'victory') {
    koStartByRig.delete(rig);
    // Triumphant round/match winner stance: heroic lift + blazing raised staff crystal
    rig.bodyGroup.position.y = 0.1 + Math.abs(Math.sin(elapsedSec * 4.8)) * 0.14;
    tiltBackX = 0.08;
    rig.capeMesh.rotation.x = 0.36 + Math.sin(elapsedSec * 6.5) * 0.12;
    leftArmX = -2.25 + Math.sin(elapsedSec * 5.2) * 0.14;
    rightArmX = -2.45 + Math.cos(elapsedSec * 4.6) * 0.1;
    crystalPulse = 2.9 + Math.sin(elapsedSec * 10.0) * 0.6;
  } else if (reaction.kind === 'stun-knockdown') {
    tiltBackX = -1.28;
    rig.bodyGroup.position.y = 0.22;
    leftArmX = -1.6;
    rightArmX = -1.3;
  } else if (reaction.kind === 'stun-getup') {
    tiltBackX = -0.42;
    leftArmX = -0.8;
    rightArmX = -0.7;
  } else if (reaction.kind === 'wind-pushback') {
    const boost = reaction.intensity === 'boosted' ? 1.45 : 1.0;
    posX -= rig.facingDir * 0.55 * boost;
    tiltBackX = -0.45 * boost;
    rig.capeMesh.rotation.x = 0.95;
    leftArmX = -1.1;
    rightArmX = -0.9;
  } else if (reaction.kind === 'burn-flail') {
    rig.bodyGroup.position.y = Math.abs(Math.sin(elapsedSec * 16)) * 0.22;
    swayZ = Math.sin(elapsedSec * 22) * 0.22;
    leftArmX = -2.1 + Math.sin(elapsedSec * 24) * 0.65;
    rightArmX = -1.8 + Math.cos(elapsedSec * 24) * 0.65;
  } else if (reaction.kind === 'soaked-shiver') {
    rig.bodyGroup.position.x = Math.sin(elapsedSec * 46) * 0.07;
    leftArmX = -0.65;
    rightArmX = -0.65;
  } else if (reaction.kind === 'hit-stagger' || isHit) {
    posX -= rig.facingDir * 0.42;
    tiltBackX = -0.38;
    leftArmX = -1.05;
    rightArmX = -0.8;
  } else if (isCasting) {
    // Heroic conjuration stance: hops slightly and thrusts arcane staff forward!
    rig.bodyGroup.position.y = 0.12 + Math.abs(Math.sin(elapsedSec * 7.5)) * 0.16;
    tiltBackX = 0.14;
    leftArmX = -1.25 + Math.sin(elapsedSec * 9.0) * 0.18;
    rightArmX = -1.48;
    crystalPulse = 2.6 + Math.sin(elapsedSec * 14.0) * 0.65;
  } else if (hasBurning) {
    swayZ = Math.sin(elapsedSec * 12) * 0.08;
  } else if (hasSoaked) {
    rig.bodyGroup.position.x = Math.sin(elapsedSec * 28) * 0.03;
  }

  rig.root.position.set(posX, posY, 0);
  rig.bodyGroup.rotation.set(tiltBackX, 0, swayZ);
  rig.leftArmPivot.rotation.x = leftArmX;
  rig.rightArmPivot.rotation.x = rightArmX;

  // Spinning luminous staff crystal
  rig.staffCrystal.rotation.y = elapsedSec * (isCasting ? 5.2 : 1.8);
  rig.staffCrystal.rotation.x = elapsedSec * 1.1;
  rig.crystalMat.emissiveIntensity = crystalPulse;

  // Hit / KO / status emissive feedback tint on robe
  if (reaction.kind === 'ko') {
    rig.robeMat.emissive.set('#450a0a');
    rig.robeMat.emissiveIntensity = 0.35;
  } else if (reaction.kind === 'victory') {
    rig.robeMat.emissive.set('#facc15');
    rig.robeMat.emissiveIntensity = 0.22 + Math.sin(elapsedSec * 6.5) * 0.1;
  } else if (isHit || reaction.kind === 'hit-stagger' || reaction.kind === 'stun-knockdown') {
    rig.robeMat.emissive.set('#ef4444');
    rig.robeMat.emissiveIntensity = 0.55;
  } else if (hasBurning) {
    rig.robeMat.emissive.set('#f97316');
    rig.robeMat.emissiveIntensity = 0.32 + Math.sin(elapsedSec * 12) * 0.14;
  } else if (hasSoaked) {
    rig.robeMat.emissive.set('#0284c7');
    rig.robeMat.emissiveIntensity = 0.25;
  } else {
    rig.robeMat.emissive.set('#000000');
    rig.robeMat.emissiveIntensity = 0;
  }

  // Orbiting 3D stun stars
  rig.stunOrbitGroup.visible = hasStun;
  if (hasStun) {
    rig.stunOrbitGroup.position.set(
      0,
      reaction.kind === 'stun-knockdown' ? 1.15 : 2.72,
      reaction.kind === 'stun-knockdown' ? -1.1 : 0,
    );
    rig.stunOrbitGroup.rotation.y = elapsedSec * 4.4;
  }

  // Ground status aura ring
  const anyStatus = hasBurning || hasSoaked || hasWind || hasBleed;
  rig.statusRingMesh.visible = anyStatus;
  if (anyStatus) {
    const col = hasBurning
      ? '#f97316'
      : hasSoaked
        ? '#38bdf8'
        : hasWind
          ? '#06b6d4'
          : '#dc2626';
    rig.statusRingMat.color.set(col);
    rig.statusRingMat.opacity = 0.62 + Math.sin(elapsedSec * 7.0) * 0.18;
    rig.statusRingMesh.rotation.z = elapsedSec * 1.8;
    rig.statusRingMesh.scale.setScalar(1 + Math.sin(elapsedSec * 5.0) * 0.08);
  }
}

/**
 * Builds the 360-degree 3D Pixel-Art Outdoor Duel Arena Stage with Studio IBL,
 * warm/cool lighting, stepped pixel sky dome, ashlar stone terrain, rune-frieze
 * duel runway, compass medallion, casting circles, carved obelisk pillars with
 * fluttering banners, grand multi-part arcane citadel, aqueduct curtain walls,
 * flank watchtowers, stepped mountain peaks, cypress groves, and sculpted pixel clouds.
 */
export function createArena3DStage(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
): Arena3DStage {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  // Bright azure daylight sky & distant horizon fog (smoothly transitions to Crimson/Cobalt on casts)
  const bgColor = new THREE.Color('#d6ebfa');
  const fogInstance = new THREE.Fog('#d6ebfa', 54, 132);
  scene.background = bgColor;
  scene.fog = fogInstance;

  // Stepped Pixel Sky Dome with Smooth Day / Crimson / Cobalt Shader Crossfade
  const skyDayTex = trackTex(createPixelSkyDomeTexture('day'));
  const skyRedTex = trackTex(createPixelSkyDomeTexture('crimson'));
  const skyBlueTex = trackTex(createPixelSkyDomeTexture('cobalt'));
  const skyMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        tDay: { value: skyDayTex },
        tCrimson: { value: skyRedTex },
        tCobalt: { value: skyBlueTex },
        uRedMix: { value: 0.0 },
        uBlueMix: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDay;
        uniform sampler2D tCrimson;
        uniform sampler2D tCobalt;
        uniform float uRedMix;
        uniform float uBlueMix;
        varying vec2 vUv;
        void main() {
          vec3 colDay = texture2D(tDay, vUv).rgb;
          vec3 colRed = texture2D(tCrimson, vUv).rgb;
          vec3 colBlue = texture2D(tCobalt, vUv).rgb;
          float sumMix = clamp(uRedMix + uBlueMix, 0.0, 1.0);
          float dayW = max(0.0, 1.0 - sumMix);
          vec3 blended = colDay * dayW + colRed * uRedMix + colBlue * uBlueMix;
          gl_FragColor = vec4(blended, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    }),
  );
  const skyDome = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(96, 24, 16)), skyMat);
  skyDome.renderOrder = -10;
  group.add(skyDome);

  // Mandatory procedural RoomEnvironment for crisp metallic highlights on every device
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTexture;
  pmrem.dispose();

  // Balanced Warm/Cool 3-Point Outdoor Lighting Rig (preserves rich color saturation & crisp shadows)
  const hemiLight = new THREE.HemisphereLight('#c8e2ff', '#a89680', 0.94);
  hemiLight.position.set(0, 26, 0);
  group.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fff1d4', 1.38);
  keyLight.position.set(10, 19, 13);
  if (!isSoftwareGl) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 44;
    keyLight.shadow.camera.left = -13;
    keyLight.shadow.camera.right = 13;
    keyLight.shadow.camera.top = 10;
    keyLight.shadow.camera.bottom = -10;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
  }
  group.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#b7d5ff', 0.52);
  rimLight.position.set(-11, 11, -15);
  group.add(rimLight);

  // Extended outdoor warm travertine stone courtyard floor (184 x 136) with mipmapped PBR detail
  const groundTexSet = createGroundStoneTextureSet(renderer);
  trackTex(groundTexSet.map);
  trackTex(groundTexSet.bumpMap);
  trackTex(groundTexSet.roughnessMap);
  const groundMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: groundTexSet.map,
      bumpMap: groundTexSet.bumpMap,
      bumpScale: 0.045,
      roughnessMap: groundTexSet.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
    }),
  );
  const groundMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(184, 136)), groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.y = ARENA_3D_GROUND_Y;
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  // Central Carved Duel Runway Stone Strip (y = GROUND_Y + 0.015 with polygonOffset to avoid Z-fighting)
  const runwayTex = trackTex(createRunwayStripTexture(renderer));
  const runwayMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: runwayTex,
      roughness: 0.86,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const runwayMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(16.4, 4.8)), runwayMat);
  runwayMesh.rotation.x = -Math.PI / 2;
  runwayMesh.position.y = ARENA_3D_GROUND_Y + 0.015;
  runwayMesh.receiveShadow = true;
  group.add(runwayMesh);

  // Warm sandstone & cool slate architectural materials for runway pillars & curbs
  const stoneLightMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#c9bba3', roughness: 0.9, metalness: 0.04 }),
  );
  const stoneDarkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#6b7280', roughness: 0.84, metalness: 0.1 }),
  );
  const stoneTrimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#3b4252', roughness: 0.68, metalness: 0.22 }),
  );
  const pillarBrickSet = createStoneBrickTextureSet(
    renderer,
    '#c8b89d',
    '#b8a589',
    '#a69276',
    '#7d6e5a',
    '#ded2bc',
    1.15,
    1.85,
  );
  trackTex(pillarBrickSet.map);
  trackTex(pillarBrickSet.bumpMap);
  const brickPillarMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: pillarBrickSet.map,
      bumpMap: pillarBrickSet.bumpMap,
      bumpScale: 0.032,
      roughness: 0.88,
      metalness: 0.04,
    }),
  );

  const thresholdGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.08, 4.9));
  for (const side of [-1, 1] as const) {
    const thresh = new THREE.Mesh(thresholdGeo, stoneTrimMat);
    thresh.position.set(side * 8.35, ARENA_3D_GROUND_Y + 0.04, 0);
    thresh.receiveShadow = true;
    group.add(thresh);
  }

  // Center Carved Compass & Elemental Clash Medallion at X = 0
  const medTex = trackTex(createClashMedallionTexture(renderer));
  const medPlaneMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: medTex,
      transparent: true,
      roughness: 0.78,
      metalness: 0.14,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const centerMedallion = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.2, 3.2)), medPlaneMat);
  centerMedallion.rotation.x = -Math.PI / 2;
  centerMedallion.position.set(0, ARENA_3D_GROUND_Y + 0.024, 0);
  centerMedallion.receiveShadow = true;
  group.add(centerMedallion);

  // Crimson (P1) & Cobalt (P2) Runic Casting Circles at X = ±ARENA_3D_WIZARD_X
  const p1CircleTex = trackTex(createCastingCircleTexture(renderer, '#dc2626', '#f87171'));
  const p2CircleTex = trackTex(createCastingCircleTexture(renderer, '#2563eb', '#60a5fa'));
  const castPlaneGeo = trackGeo(new THREE.PlaneGeometry(2.7, 2.7));
  const p1PedMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: p1CircleTex,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const p2PedMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: p2CircleTex,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const p1Ped = new THREE.Mesh(castPlaneGeo, p1PedMat);
  p1Ped.rotation.x = -Math.PI / 2;
  p1Ped.position.set(-ARENA_3D_WIZARD_X, ARENA_3D_GROUND_Y + 0.026, 0);
  const p2Ped = new THREE.Mesh(castPlaneGeo, p2PedMat);
  p2Ped.rotation.x = -Math.PI / 2;
  p2Ped.position.set(ARENA_3D_WIZARD_X, ARENA_3D_GROUND_Y + 0.026, 0);
  group.add(p1Ped, p2Ped);

  // 4 Low Corner Rune-Marker Stones framing each Casting Circle
  const markerGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.14, 0.24));
  for (const wx of [-ARENA_3D_WIZARD_X, ARENA_3D_WIZARD_X]) {
    for (const dx of [-1.22, 1.22]) {
      for (const dz of [-1.22, 1.22]) {
        const mk = new THREE.Mesh(markerGeo, stoneTrimMat);
        mk.position.set(wx + dx, ARENA_3D_GROUND_Y + 0.07, dz);
        mk.receiveShadow = true;
        group.add(mk);
      }
    }
  }

  // Animated handles updated subtly each frame
  const animatedBanners: Array<{ mesh: THREE.Mesh; phase: number }> = [];

  // Composite Carved Rune Obelisk Pillars & Low Courtyard Balustrade along North (-Z) & South (+Z)
  const bannerCrimsonMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#c82323', roughness: 0.94, metalness: 0.0, side: THREE.DoubleSide }),
  );
  const bannerCobaltMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.94, metalness: 0.0, side: THREE.DoubleSide }),
  );
  const bannerGoldMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.92, metalness: 0.0, side: THREE.DoubleSide }),
  );
  const insetSlateMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.78, metalness: 0.15 }),
  );
  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#d49b2a', roughness: 0.3, metalness: 0.76 }),
  );

  const pillarXs = [-6.8, -3.4, 0, 3.4, 6.8];
  const plinthLowGeo = trackGeo(new THREE.BoxGeometry(1.16, 0.22, 1.16));
  const plinthMidGeo = trackGeo(new THREE.BoxGeometry(0.92, 0.2, 0.92));
  const shaftGeo = trackGeo(new THREE.BoxGeometry(0.64, 1.56, 0.64));
  const insetGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.96, 0.68));
  const neckRingGeo = trackGeo(new THREE.BoxGeometry(0.78, 0.12, 0.78));
  const capGeo = trackGeo(new THREE.BoxGeometry(0.94, 0.22, 0.94));
  const finialPyGeo = trackGeo(new THREE.ConeGeometry(0.32, 0.42, 4));
  const bannerPoleGeo = trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.62, 6));
  const bannerClothGeo = trackGeo(new THREE.PlaneGeometry(0.46, 0.96));
  bannerClothGeo.translate(0, -0.48, 0);

  const balustradeGeo = trackGeo(new THREE.BoxGeometry(2.65, 0.34, 0.32));
  const balustradeCapGeo = trackGeo(new THREE.BoxGeometry(2.72, 0.08, 0.42));
  const southCurbGeo = trackGeo(new THREE.BoxGeometry(0.88, 0.26, 0.52));
  const southCapGeo = trackGeo(new THREE.BoxGeometry(0.96, 0.07, 0.58));
  const southRailGeo = trackGeo(new THREE.BoxGeometry(2.62, 0.12, 0.22));

  for (let idx = 0; idx < pillarXs.length; idx++) {
    const px = pillarXs[idx];
    const isCenter = px === 0;
    const isOuter = Math.abs(px) > 5;
    const shaftScaleY = isCenter ? 1.42 : isOuter ? 1.12 : 0.98;
    const shaftH = 1.56 * shaftScaleY;

    const pillar = new THREE.Group();
    pillar.position.set(px, ARENA_3D_GROUND_Y, -4.35);

    const pLow = new THREE.Mesh(plinthLowGeo, stoneTrimMat);
    pLow.position.y = 0.11;
    pLow.castShadow = true;
    pLow.receiveShadow = true;

    const pMid = new THREE.Mesh(plinthMidGeo, stoneLightMat);
    pMid.position.y = 0.32;
    pMid.castShadow = true;
    pMid.receiveShadow = true;

    const shaft = new THREE.Mesh(shaftGeo, brickPillarMat);
    shaft.scale.y = shaftScaleY;
    shaft.position.y = 0.42 + shaftH / 2;
    shaft.castShadow = true;
    shaft.receiveShadow = true;

    const inset = new THREE.Mesh(insetGeo, insetSlateMat);
    inset.scale.y = shaftScaleY * 0.85;
    inset.position.y = 0.42 + shaftH / 2;

    const neck = new THREE.Mesh(neckRingGeo, brassMat);
    neck.position.y = 0.42 + shaftH + 0.06;

    const cap = new THREE.Mesh(capGeo, stoneTrimMat);
    cap.position.y = 0.42 + shaftH + 0.22;
    cap.castShadow = true;

    pillar.add(pLow, pMid, shaft, inset, neck, cap);

    const finial = new THREE.Mesh(finialPyGeo, brassMat);
    finial.rotation.y = Math.PI / 4;
    finial.position.y = 0.42 + shaftH + 0.54;
    pillar.add(finial);

    if (isCenter || isOuter) {
      const pole = new THREE.Mesh(bannerPoleGeo, brassMat);
      pole.rotation.z = Math.PI / 2;
      pole.position.set(0, 0.42 + shaftH - 0.14, 0.4);
      const bMat = isCenter ? bannerGoldMat : px < 0 ? bannerCrimsonMat : bannerCobaltMat;
      const cloth = new THREE.Mesh(bannerClothGeo, bMat);
      cloth.position.set(0, 0.42 + shaftH - 0.16, 0.42);
      pillar.add(pole, cloth);
      animatedBanners.push({ mesh: cloth, phase: idx * 1.1 });
    }

    group.add(pillar);

    // Connecting low stone terrace balustrade between north pillars
    if (idx < pillarXs.length - 1) {
      const midX = (px + pillarXs[idx + 1]) / 2;
      const wall = new THREE.Mesh(balustradeGeo, stoneLightMat);
      wall.position.set(midX, ARENA_3D_GROUND_Y + 0.17, -4.35);
      wall.receiveShadow = true;
      const wallCap = new THREE.Mesh(balustradeCapGeo, stoneTrimMat);
      wallCap.position.set(midX, ARENA_3D_GROUND_Y + 0.38, -4.35);
      wallCap.receiveShadow = true;
      group.add(wall, wallCap);

      // Subtle low floor coping along south edge (never blocks side camera)
      const sRail = new THREE.Mesh(southRailGeo, stoneLightMat);
      sRail.position.set(midX, ARENA_3D_GROUND_Y + 0.06, 4.35);
      sRail.receiveShadow = true;
      group.add(sRail);
    }

    // Sculpted low stone curb bollard on the +Z flank (keeps side view wide open)
    const curb = new THREE.Mesh(southCurbGeo, stoneDarkMat);
    curb.position.set(px, ARENA_3D_GROUND_Y + 0.13, 4.35);
    curb.receiveShadow = true;
    const curbCap = new THREE.Mesh(southCapGeo, stoneTrimMat);
    curbCap.position.set(px, ARENA_3D_GROUND_Y + 0.295, 4.35);
    group.add(curb, curbCap);
  }

  // Grand Arcane Citadel Materials: Mipmapped Warm Sandstone Walls, Cool Slate Trim, Shingled Roofs, Stained Glass & Ivy
  const citadelBrickSet = createStoneBrickTextureSet(
    renderer,
    '#c7b699',
    '#b6a385',
    '#a38f72',
    '#7b6c58',
    '#dfd3bc',
    1.4,
    2.4,
  );
  trackTex(citadelBrickSet.map);
  trackTex(citadelBrickSet.bumpMap);
  const citadelMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: citadelBrickSet.map,
      bumpMap: citadelBrickSet.bumpMap,
      bumpScale: 0.03,
      roughness: 0.9,
      metalness: 0.03,
    }),
  );
  const citadelWarmStoneMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#bda98a', roughness: 0.9, metalness: 0.03 }),
  );
  const citadelPlinthMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#586070', roughness: 0.86, metalness: 0.08 }),
  );
  const citadelTrimSlateMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#475063', roughness: 0.82, metalness: 0.12 }),
  );
  const citadelOakMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#613c21', roughness: 0.88, metalness: 0.04 }),
  );
  const ironPortcullisMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#242933', roughness: 0.55, metalness: 0.45 }),
  );

  // Shingled Roof Materials (Royal Slate-Blue Keep, Crimson West Wing, Cobalt East Wing)
  const royalRoofTex = trackTex(createRoofTileTexture(renderer, '#2c4c7e', '#4670ad', '#192f52'));
  const crimsonRoofTex = trackTex(createRoofTileTexture(renderer, '#9f2a2a', '#c84747', '#611717'));
  const cobaltRoofTex = trackTex(createRoofTileTexture(renderer, '#204ba0', '#3d72d1', '#122c63'));
  const royalRoofMat = trackMat(
    new THREE.MeshStandardMaterial({ map: royalRoofTex, roughness: 0.72, metalness: 0.08, flatShading: true }),
  );
  const crimsonRoofMat = trackMat(
    new THREE.MeshStandardMaterial({ map: crimsonRoofTex, roughness: 0.72, metalness: 0.08, flatShading: true }),
  );
  const cobaltRoofMat = trackMat(
    new THREE.MeshStandardMaterial({ map: cobaltRoofTex, roughness: 0.72, metalness: 0.08, flatShading: true }),
  );

  const windowDarkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#1e2636', roughness: 0.9, metalness: 0.08 }),
  );
  const stainedGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: '#d97706',
      emissiveIntensity: 0.55,
      roughness: 0.35,
      metalness: 0.15,
    }),
  );
  const stainedTealMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0.15,
    }),
  );
  const lanternGlowMat = trackMat(
    new THREE.MeshBasicMaterial({ color: '#fde047' }),
  );
  const ivyMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#3b7349', roughness: 0.92, metalness: 0.02 }),
  );

  // Reusable architectural accent geometries
  const merlonGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.44, 0.36));
  const slitGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.92, 0.14));
  const slitFrameGeo = trackGeo(new THREE.BoxGeometry(0.48, 1.08, 0.1));
  const spireFlagGeo = trackGeo(new THREE.PlaneGeometry(1.15, 0.44));
  spireFlagGeo.translate(0.58, 0, 0);
  const wallTapestryGeo = trackGeo(new THREE.PlaneGeometry(0.76, 2.35));
  wallTapestryGeo.translate(0, -1.175, 0);
  const goldFinialOrbGeo = trackGeo(new THREE.OctahedronGeometry(0.18, 0));

  type RoofTheme = 'royal' | 'crimson' | 'cobalt';

  const addDetailedTower = (
    x: number,
    z: number,
    w: number,
    h: number,
    opts?: {
      spire?: boolean;
      spireHeight?: number;
      roofTheme?: RoofTheme;
      bannerColor?: 'crimson' | 'cobalt' | 'gold';
      tapestry?: 'crimson' | 'cobalt' | 'gold';
      stainedGlass?: boolean;
      facingZ?: 1 | -1;
    },
  ) => {
    const tower = new THREE.Group();
    tower.position.set(x, ARENA_3D_GROUND_Y, z);
    if (opts?.facingZ === -1) {
      tower.rotation.y = Math.PI;
    }

    // Flared dark-slate stone foundation plinth
    const base = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(w * 1.2, 1.15, w * 1.2)),
      citadelPlinthMat,
    );
    base.position.y = 0.575;
    tower.add(base);

    // Warm sandstone masonry shaft
    const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, w)), citadelMat);
    body.position.y = h / 2;
    tower.add(body);

    // Contrasting vertical corner stone quoins on front corners for crisp silhouette detail
    const quoinGeo = trackGeo(new THREE.BoxGeometry(0.24, h - 0.6, 0.24));
    for (const qx of [-w / 2, w / 2]) {
      for (const qz of [-w / 2, w / 2]) {
        const q = new THREE.Mesh(quoinGeo, citadelPlinthMat);
        q.position.set(qx, h / 2 + 0.1, qz);
        tower.add(q);
      }
    }

    // Mid-height slate & gold string-course molding
    const band = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(w * 1.1, 0.3, w * 1.1)),
      citadelTrimSlateMat,
    );
    band.position.y = h * 0.54;
    tower.add(band);

    const goldBand = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(w * 1.12, 0.12, w * 1.12)),
      brassMat,
    );
    goldBand.position.y = h * 0.54 + 0.2;
    tower.add(goldBand);

    // Corbelled dark-slate parapet gallery
    const crownW = w * 1.26;
    const crown = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(crownW, 0.65, crownW)),
      citadelTrimSlateMat,
    );
    crown.position.y = h + 0.325;
    tower.add(crown);

    // Warm sandstone battlement merlons contrasting against dark parapet
    const merlonY = h + 0.86;
    const halfC = crownW / 2 - 0.2;
    const mOffsets = [-halfC, 0, halfC];
    for (const ox of mOffsets) {
      const mf = new THREE.Mesh(merlonGeo, citadelWarmStoneMat);
      mf.position.set(ox, merlonY, halfC);
      const mb = new THREE.Mesh(merlonGeo, citadelWarmStoneMat);
      mb.position.set(ox, merlonY, -halfC);
      tower.add(mf, mb);
    }
    const ml = new THREE.Mesh(merlonGeo, citadelWarmStoneMat);
    ml.position.set(-halfC, merlonY, 0);
    const mr = new THREE.Mesh(merlonGeo, citadelWarmStoneMat);
    mr.position.set(halfC, merlonY, 0);
    tower.add(ml, mr);

    // Framed dark arched arrow-slit windows (or glowing stained-glass windows on primary towers)
    const upperWinMat = opts?.stainedGlass
      ? opts.roofTheme === 'cobalt'
        ? stainedTealMat
        : stainedGoldMat
      : windowDarkMat;
    for (let wi = 0; wi < 2; wi++) {
      const wy = wi === 0 ? h * 0.34 : h * 0.75;
      const wMat = wi === 1 ? upperWinMat : windowDarkMat;
      const frameF = new THREE.Mesh(slitFrameGeo, citadelTrimSlateMat);
      frameF.position.set(0, wy, w / 2 + 0.01);
      const wf = new THREE.Mesh(slitGeo, wMat);
      wf.position.set(0, wy, w / 2 + 0.04);
      const wb = new THREE.Mesh(slitGeo, wMat);
      wb.position.set(0, wy, -(w / 2 + 0.04));
      tower.add(frameF, wf, wb);
    }

    // Optional long vertical faction tapestry draped on the tower front face
    if (opts?.tapestry) {
      const tMat =
        opts.tapestry === 'crimson'
          ? bannerCrimsonMat
          : opts.tapestry === 'cobalt'
            ? bannerCobaltMat
            : bannerGoldMat;
      const rod = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.96, 0.1, 0.14)),
        brassMat,
      );
      rod.position.set(0, h * 0.56, w / 2 + 0.12);
      const tap = new THREE.Mesh(wallTapestryGeo, tMat);
      tap.position.set(0, h * 0.55, w / 2 + 0.15);
      tower.add(rod, tap);
      animatedBanners.push({ mesh: tap, phase: x * 0.4 + 0.7 });
    }

    // Shingled Pointed Spire Roof + Gold Finial Orb + Mast + Fluttering Pennant
    if (opts?.spire !== false) {
      const sh = opts?.spireHeight ?? w * 1.4;
      const rMat =
        opts?.roofTheme === 'crimson'
          ? crimsonRoofMat
          : opts?.roofTheme === 'cobalt'
            ? cobaltRoofMat
            : royalRoofMat;
      const spire = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(w * 0.84, sh, 4)), rMat);
      spire.rotation.y = Math.PI / 4;
      spire.position.y = h + 0.65 + sh / 2;
      tower.add(spire);

      const orb = new THREE.Mesh(goldFinialOrbGeo, brassMat);
      orb.position.y = h + 0.65 + sh + 0.06;
      tower.add(orb);

      const mast = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.04, 0.055, 1.45, 6)),
        ironPortcullisMat,
      );
      mast.position.y = h + 0.65 + sh + 0.72;
      tower.add(mast);

      if (opts?.bannerColor) {
        const fMat =
          opts.bannerColor === 'crimson'
            ? bannerCrimsonMat
            : opts.bannerColor === 'cobalt'
              ? bannerCobaltMat
              : bannerGoldMat;
        const flag = new THREE.Mesh(spireFlagGeo, fMat);
        flag.position.set(0.03, h + 0.65 + sh + 1.18, 0);
        tower.add(flag);
        animatedBanners.push({ mesh: flag, phase: x * 0.3 + z * 0.2 });
      }
    }

    group.add(tower);
  };

  // Grand Central North Citadel: Royal-Blue High Spire Keep + Crimson/Cobalt Gatehouse Towers + Oak Portcullis Gate
  addDetailedTower(0, -25.2, 3.6, 11.4, {
    spire: true,
    spireHeight: 5.2,
    roofTheme: 'royal',
    bannerColor: 'gold',
    tapestry: 'gold',
    stainedGlass: true,
  });
  addDetailedTower(-3.6, -21.0, 2.45, 8.6, {
    spire: true,
    spireHeight: 3.4,
    roofTheme: 'crimson',
    bannerColor: 'crimson',
    tapestry: 'crimson',
    stainedGlass: true,
  });
  addDetailedTower(3.6, -21.0, 2.45, 8.6, {
    spire: true,
    spireHeight: 3.4,
    roofTheme: 'cobalt',
    bannerColor: 'cobalt',
    tapestry: 'cobalt',
    stainedGlass: true,
  });

  // Main Citadel Keep Curtain Wall + Dark Slate Parapet + Sandstone Battlements
  const keepWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.2, 5.5, 2.5)), citadelMat);
  keepWall.position.set(0, ARENA_3D_GROUND_Y + 2.75, -21.2);
  group.add(keepWall);

  const keepBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.4, 0.9, 2.75)), citadelPlinthMat);
  keepBase.position.set(0, ARENA_3D_GROUND_Y + 0.45, -21.2);
  group.add(keepBase);

  const keepParapet = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.4, 0.48, 2.8)), citadelTrimSlateMat);
  keepParapet.position.set(0, ARENA_3D_GROUND_Y + 5.65, -21.2);
  group.add(keepParapet);

  const keepGoldTrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.45, 0.12, 2.86)), brassMat);
  keepGoldTrim.position.set(0, ARENA_3D_GROUND_Y + 5.38, -21.2);
  group.add(keepGoldTrim);

  for (const mx of [-1.8, -0.9, 0, 0.9, 1.8]) {
    const km = new THREE.Mesh(merlonGeo, citadelWarmStoneMat);
    km.position.set(mx, ARENA_3D_GROUND_Y + 6.1, -20.02);
    group.add(km);
  }

  // Grand Gatehouse Archway + Warm Oak Timber Doors + Wrought-Iron Portcullis + Gold Keystone + Glowing Sconces
  const gateFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.55, 3.6, 2.68)), citadelTrimSlateMat);
  gateFrame.position.set(0, ARENA_3D_GROUND_Y + 1.8, -21.15);
  const gateDoors = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.88, 3.05, 2.74)), citadelOakMat);
  gateDoors.position.set(0, ARENA_3D_GROUND_Y + 1.52, -21.12);
  const gateKeystone = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 0.48, 0.25)), brassMat);
  gateKeystone.position.set(0, ARENA_3D_GROUND_Y + 3.45, -19.74);
  group.add(gateFrame, gateDoors, gateKeystone);

  // Portcullis iron lattice bars across the oak doors
  const barGeo = trackGeo(new THREE.BoxGeometry(0.09, 1.55, 0.1));
  for (const bx of [-0.6, -0.2, 0.2, 0.6]) {
    const bar = new THREE.Mesh(barGeo, ironPortcullisMat);
    bar.position.set(bx, ARENA_3D_GROUND_Y + 2.25, -19.72);
    group.add(bar);
  }
  const crossBarGeo = trackGeo(new THREE.BoxGeometry(1.85, 0.09, 0.1));
  for (const by of [1.85, 2.45]) {
    const cb = new THREE.Mesh(crossBarGeo, ironPortcullisMat);
    cb.position.set(0, ARENA_3D_GROUND_Y + by, -19.72);
    group.add(cb);
  }
  // Twin Glowing Amber Gatehouse Lanterns in iron cages
  const lanternCageGeo = trackGeo(new THREE.BoxGeometry(0.34, 0.44, 0.34));
  const lanternGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.32, 0.36));
  for (const lx of [-1.52, 1.52]) {
    const cage = new THREE.Mesh(lanternCageGeo, ironPortcullisMat);
    cage.position.set(lx, ARENA_3D_GROUND_Y + 2.45, -19.76);
    const lantern = new THREE.Mesh(lanternGeo, lanternGlowMat);
    lantern.position.set(lx, ARENA_3D_GROUND_Y + 2.45, -19.75);
    group.add(cage, lantern);
  }

  // Sweeping Arched Side Curtain Walls / Aqueduct with Creeping Green Ivy
  const sideWallGeo = trackGeo(new THREE.BoxGeometry(8.4, 3.8, 1.45));
  const archCutGeo = trackGeo(new THREE.BoxGeometry(1.3, 1.95, 1.54));
  const ivyPatchGeo = trackGeo(new THREE.BoxGeometry(1.1, 1.45, 0.18));
  for (const side of [-1, 1] as const) {
    const wallGroup = new THREE.Group();
    wallGroup.position.set(side * 8.5, ARENA_3D_GROUND_Y, -19.2);
    wallGroup.rotation.y = side * -0.26;
    const sw = new THREE.Mesh(sideWallGeo, citadelMat);
    sw.position.y = 1.9;
    const swBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.5, 0.72, 1.65)), citadelPlinthMat);
    swBase.position.y = 0.36;
    const swTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.55, 0.38, 1.68)), citadelTrimSlateMat);
    swTop.position.y = 3.92;
    wallGroup.add(sw, swBase, swTop);
    for (const ax of [-2.4, 0, 2.4]) {
      const arch = new THREE.Mesh(archCutGeo, windowDarkMat);
      arch.position.set(ax, 1.05, 0);
      const bm = new THREE.Mesh(merlonGeo, citadelWarmStoneMat);
      bm.position.set(ax, 4.32, 0.58);
      wallGroup.add(arch, bm);
    }
    // Organic lush green ivy creeping up lower masonry piers
    const ivy1 = new THREE.Mesh(ivyPatchGeo, ivyMat);
    ivy1.position.set(-1.2, 1.1, 0.78);
    const ivy2 = new THREE.Mesh(ivyPatchGeo, ivyMat);
    ivy2.scale.set(0.8, 1.25, 1);
    ivy2.position.set(1.3, 1.25, 0.78);
    wallGroup.add(ivy1, ivy2);
    group.add(wallGroup);
  }

  // Flank Horizon Watchtowers (North-West Crimson, North-East Cobalt, West & East Outposts)
  addDetailedTower(-13.4, -17.4, 2.2, 6.8, {
    spire: true,
    spireHeight: 2.9,
    roofTheme: 'crimson',
    bannerColor: 'crimson',
    stainedGlass: true,
  });
  addDetailedTower(13.4, -17.4, 2.2, 6.8, {
    spire: true,
    spireHeight: 2.9,
    roofTheme: 'cobalt',
    bannerColor: 'cobalt',
    stainedGlass: true,
  });

  // West (P1 Crimson) & East (P2 Cobalt) Twin Gatehouse Outposts with connecting arched bridge walls
  addDetailedTower(-19.2, -3.8, 2.45, 7.5, {
    spire: true,
    spireHeight: 3.1,
    roofTheme: 'crimson',
    bannerColor: 'crimson',
    tapestry: 'crimson',
  });
  addDetailedTower(-19.2, 3.8, 2.45, 6.9, {
    spire: true,
    spireHeight: 2.8,
    roofTheme: 'royal',
  });
  const westWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.6, 4.1, 6.4)), citadelMat);
  westWall.position.set(-19.2, ARENA_3D_GROUND_Y + 2.05, 0);
  const westCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.8, 0.36, 6.5)), citadelTrimSlateMat);
  westCap.position.set(-19.2, ARENA_3D_GROUND_Y + 4.25, 0);
  const westGate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.74, 2.5, 2.1)), citadelOakMat);
  westGate.position.set(-19.2, ARENA_3D_GROUND_Y + 1.25, 0);
  group.add(westWall, westCap, westGate);

  addDetailedTower(19.2, -3.8, 2.45, 7.5, {
    spire: true,
    spireHeight: 3.1,
    roofTheme: 'cobalt',
    bannerColor: 'cobalt',
    tapestry: 'cobalt',
  });
  addDetailedTower(19.2, 3.8, 2.45, 6.9, {
    spire: true,
    spireHeight: 2.8,
    roofTheme: 'royal',
  });
  const eastWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.6, 4.1, 6.4)), citadelMat);
  eastWall.position.set(19.2, ARENA_3D_GROUND_Y + 2.05, 0);
  const eastCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.8, 0.36, 6.5)), citadelTrimSlateMat);
  eastCap.position.set(19.2, ARENA_3D_GROUND_Y + 4.25, 0);
  const eastGate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.74, 2.5, 2.1)), citadelOakMat);
  eastGate.position.set(19.2, ARENA_3D_GROUND_Y + 1.25, 0);
  group.add(eastWall, eastCap, eastGate);

  // ============================================================================
  // SOUTH GRAND CITADEL & ENCLOSING PERIMETER CURTAIN WALLS (+Z OPPOSITE SIDE)
  // Positioned at z >= +25.2 so even zoomed-out fullscreen cameras stay safely inside the courtyard.
  // ============================================================================
  addDetailedTower(0, 31.6, 3.6, 11.2, {
    spire: true,
    spireHeight: 5.0,
    roofTheme: 'royal',
    bannerColor: 'gold',
    tapestry: 'gold',
    stainedGlass: true,
    facingZ: -1,
  });
  addDetailedTower(-3.8, 27.4, 2.45, 8.5, {
    spire: true,
    spireHeight: 3.35,
    roofTheme: 'crimson',
    bannerColor: 'crimson',
    tapestry: 'crimson',
    stainedGlass: true,
    facingZ: -1,
  });
  addDetailedTower(3.8, 27.4, 2.45, 8.5, {
    spire: true,
    spireHeight: 3.35,
    roofTheme: 'cobalt',
    bannerColor: 'cobalt',
    tapestry: 'cobalt',
    stainedGlass: true,
    facingZ: -1,
  });

  // South Citadel Keep Curtain Wall + Dark Slate Parapet + Sandstone Battlements (facing -Z into arena)
  const southKeepWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.6, 5.5, 2.5)), citadelMat);
  southKeepWall.position.set(0, ARENA_3D_GROUND_Y + 2.75, 27.6);
  group.add(southKeepWall);

  const southKeepBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8, 0.9, 2.75)), citadelPlinthMat);
  southKeepBase.position.set(0, ARENA_3D_GROUND_Y + 0.45, 27.6);
  group.add(southKeepBase);

  const southKeepParapet = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8, 0.48, 2.8)), citadelTrimSlateMat);
  southKeepParapet.position.set(0, ARENA_3D_GROUND_Y + 5.65, 27.6);
  group.add(southKeepParapet);

  const southKeepGoldTrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.85, 0.12, 2.86)), brassMat);
  southKeepGoldTrim.position.set(0, ARENA_3D_GROUND_Y + 5.38, 27.6);
  group.add(southKeepGoldTrim);

  for (const mx of [-1.8, -0.9, 0, 0.9, 1.8]) {
    const skm = new THREE.Mesh(merlonGeo, citadelWarmStoneMat);
    skm.position.set(mx, ARENA_3D_GROUND_Y + 6.1, 26.42);
    group.add(skm);
  }

  // South Grand Gatehouse Archway + Warm Oak Doors + Iron Portcullis + Gold Keystone + Twin Lanterns
  const southGateFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.55, 3.6, 2.68)), citadelTrimSlateMat);
  southGateFrame.position.set(0, ARENA_3D_GROUND_Y + 1.8, 27.55);
  const southGateDoors = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.88, 3.05, 2.74)), citadelOakMat);
  southGateDoors.position.set(0, ARENA_3D_GROUND_Y + 1.52, 27.52);
  const southGateKeystone = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 0.48, 0.25)), brassMat);
  southGateKeystone.position.set(0, ARENA_3D_GROUND_Y + 3.45, 26.14);
  group.add(southGateFrame, southGateDoors, southGateKeystone);

  for (const bx of [-0.6, -0.2, 0.2, 0.6]) {
    const sBar = new THREE.Mesh(barGeo, ironPortcullisMat);
    sBar.position.set(bx, ARENA_3D_GROUND_Y + 2.25, 26.12);
    group.add(sBar);
  }
  for (const by of [1.85, 2.45]) {
    const sCb = new THREE.Mesh(crossBarGeo, ironPortcullisMat);
    sCb.position.set(0, ARENA_3D_GROUND_Y + by, 26.12);
    group.add(sCb);
  }
  for (const lx of [-1.52, 1.52]) {
    const sCage = new THREE.Mesh(lanternCageGeo, ironPortcullisMat);
    sCage.position.set(lx, ARENA_3D_GROUND_Y + 2.45, 26.16);
    const sLantern = new THREE.Mesh(lanternGeo, lanternGlowMat);
    sLantern.position.set(lx, ARENA_3D_GROUND_Y + 2.45, 26.15);
    group.add(sCage, sLantern);
  }

  // Sweeping Arched South Side Curtain Walls with Creeping Green Ivy (facing -Z into arena)
  const southSideWallGeo = trackGeo(new THREE.BoxGeometry(9.4, 3.8, 1.45));
  const southSideBaseGeo = trackGeo(new THREE.BoxGeometry(9.5, 0.72, 1.65));
  const southSideTopGeo = trackGeo(new THREE.BoxGeometry(9.55, 0.38, 1.68));
  for (const side of [-1, 1] as const) {
    const wallGroup = new THREE.Group();
    wallGroup.position.set(side * 9.1, ARENA_3D_GROUND_Y, 26.2);
    wallGroup.rotation.y = Math.PI + side * 0.22;
    const sw = new THREE.Mesh(southSideWallGeo, citadelMat);
    sw.position.y = 1.9;
    const swBase = new THREE.Mesh(southSideBaseGeo, citadelPlinthMat);
    swBase.position.y = 0.36;
    const swTop = new THREE.Mesh(southSideTopGeo, citadelTrimSlateMat);
    swTop.position.y = 3.92;
    wallGroup.add(sw, swBase, swTop);
    for (const ax of [-2.8, 0, 2.8]) {
      const arch = new THREE.Mesh(archCutGeo, windowDarkMat);
      arch.position.set(ax, 1.05, 0);
      const bm = new THREE.Mesh(merlonGeo, citadelWarmStoneMat);
      bm.position.set(ax, 4.32, 0.58);
      wallGroup.add(arch, bm);
    }
    const ivy1 = new THREE.Mesh(ivyPatchGeo, ivyMat);
    ivy1.position.set(-1.5, 1.1, 0.78);
    const ivy2 = new THREE.Mesh(ivyPatchGeo, ivyMat);
    ivy2.scale.set(0.85, 1.25, 1);
    ivy2.position.set(1.6, 1.25, 0.78);
    wallGroup.add(ivy1, ivy2);
    group.add(wallGroup);
  }

  // South-West (Crimson) & South-East (Cobalt) Flank Watchtowers
  addDetailedTower(-14.6, 24.6, 2.25, 6.9, {
    spire: true,
    spireHeight: 2.9,
    roofTheme: 'crimson',
    bannerColor: 'crimson',
    stainedGlass: true,
    facingZ: -1,
  });
  addDetailedTower(14.6, 24.6, 2.25, 6.9, {
    spire: true,
    spireHeight: 2.9,
    roofTheme: 'cobalt',
    bannerColor: 'cobalt',
    stainedGlass: true,
    facingZ: -1,
  });

  // Mid-South Flank Bastion Turrets + Enclosing Curtain Walls linking West/East Gatehouses to South & North Watchtowers
  addDetailedTower(-19.0, 15.2, 2.05, 6.0, {
    spire: true,
    spireHeight: 2.5,
    roofTheme: 'crimson',
    facingZ: -1,
  });
  addDetailedTower(19.0, 15.2, 2.05, 6.0, {
    spire: true,
    spireHeight: 2.5,
    roofTheme: 'cobalt',
    facingZ: -1,
  });

  // Helper to build a crenellated stone curtain wall segment between any two courtyard perimeter points
  const addPerimeterWallSegment = (x1: number, z1: number, x2: number, z2: number) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.5) return;
    const seg = new THREE.Group();
    seg.position.set((x1 + x2) / 2, ARENA_3D_GROUND_Y, (z1 + z2) / 2);
    seg.rotation.y = Math.atan2(-dz, dx);

    const wBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(len, 3.7, 1.4)), citadelMat);
    wBody.position.y = 1.85;
    const wBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(len + 0.1, 0.7, 1.6)), citadelPlinthMat);
    wBase.position.y = 0.35;
    const wCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(len + 0.15, 0.36, 1.64)), citadelTrimSlateMat);
    wCap.position.y = 3.82;
    seg.add(wBody, wBase, wCap);

    const count = Math.max(2, Math.floor(len / 2.4));
    for (let i = 0; i < count; i++) {
      const frac = count === 1 ? 0 : i / (count - 1) - 0.5;
      const ox = frac * (len - 1.6);
      const arch = new THREE.Mesh(archCutGeo, windowDarkMat);
      arch.position.set(ox, 1.05, 0);
      const bm1 = new THREE.Mesh(merlonGeo, citadelWarmStoneMat);
      bm1.position.set(ox, 4.22, 0.54);
      const bm2 = new THREE.Mesh(merlonGeo, citadelWarmStoneMat);
      bm2.position.set(ox, 4.22, -0.54);
      seg.add(arch, bm1, bm2);
    }
    group.add(seg);
  };

  // Close the South-West, South-East, North-West & North-East fortress corners cleanly
  addPerimeterWallSegment(-19.2, 4.6, -19.0, 14.4);
  addPerimeterWallSegment(19.2, 4.6, 19.0, 14.4);
  addPerimeterWallSegment(-18.8, 16.0, -15.0, 24.1);
  addPerimeterWallSegment(18.8, 16.0, 15.0, 24.1);
  addPerimeterWallSegment(-19.2, -4.6, -17.6, -12.6);
  addPerimeterWallSegment(19.2, -4.6, 17.6, -12.6);
  addPerimeterWallSegment(-17.4, -13.0, -14.0, -17.0);
  addPerimeterWallSegment(17.4, -13.0, 14.0, -17.0);

  // Layered Stepped Landscape: Sunlit Meadow-Green Foothills + Misty Blue-Slate Alpine Mountain Peaks
  const hillMeadowMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#789e69', roughness: 0.94, metalness: 0.01 }),
  );
  const hillMeadowHighMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#8db27b', roughness: 0.94, metalness: 0.01 }),
  );
  const hillRockBaseMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#9c9282', roughness: 0.94, metalness: 0.02 }),
  );
  const alpineMidMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#7c94b8', roughness: 0.94, metalness: 0.01 }),
  );
  const alpineHighMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#91a8ca', roughness: 0.94, metalness: 0.01 }),
  );
  const snowCapMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#f3f7fc', roughness: 0.88, metalness: 0.01 }),
  );

  const addSteppedPeak = (
    x: number,
    z: number,
    w: number,
    h: number,
    d: number,
    far: boolean,
  ) => {
    const g = new THREE.Group();
    g.position.set(x, ARENA_3D_GROUND_Y, z);

    const tier1 = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(w, h * 0.42, d)),
      far ? alpineMidMat : hillRockBaseMat,
    );
    tier1.position.y = h * 0.21;
    const tier2 = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(w * 0.72, h * 0.36, d * 0.76)),
      far ? alpineHighMat : hillMeadowMat,
    );
    tier2.position.y = h * 0.42 + h * 0.18;
    const tier3 = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(w * 0.42, h * 0.24, d * 0.48)),
      far ? snowCapMat : hillMeadowHighMat,
    );
    tier3.position.y = h * 0.78 + h * 0.12;
    g.add(tier1, tier2, tier3);
    group.add(g);
  };

  // Near lush green terraced foothills
  addSteppedPeak(-23, -24, 15, 5.4, 7, false);
  addSteppedPeak(-8.5, -28, 13, 6.2, 7, false);
  addSteppedPeak(9.5, -28, 14, 6.0, 7, false);
  addSteppedPeak(23, -24, 15, 5.6, 7, false);
  addSteppedPeak(-31, -13, 12, 5.0, 10, false);
  addSteppedPeak(31, -13, 12, 5.2, 10, false);
  addSteppedPeak(-30, 12, 12, 4.4, 10, false);
  addSteppedPeak(30, 12, 12, 4.4, 10, false);
  // South sunlit terraced foothills behind the South Citadel
  addSteppedPeak(-24, 30, 15, 5.4, 7, false);
  addSteppedPeak(-9, 34, 14, 6.0, 7, false);
  addSteppedPeak(9, 34, 14, 6.0, 7, false);
  addSteppedPeak(24, 30, 15, 5.4, 7, false);

  // Far towering snow-capped alpine peaks in cool atmospheric blue-slate (full 360° horizon)
  addSteppedPeak(-34, -38, 22, 13.0, 11, true);
  addSteppedPeak(-14, -42, 20, 14.8, 11, true);
  addSteppedPeak(12, -43, 22, 15.6, 12, true);
  addSteppedPeak(34, -37, 20, 12.6, 11, true);
  addSteppedPeak(0, -47, 18, 14.0, 10, true);
  addSteppedPeak(-42, -4, 14, 10.8, 18, true);
  addSteppedPeak(42, -4, 14, 10.8, 18, true);
  addSteppedPeak(-34, 44, 22, 13.0, 11, true);
  addSteppedPeak(-13, 48, 20, 14.6, 11, true);
  addSteppedPeak(13, 49, 22, 15.2, 12, true);
  addSteppedPeak(34, 43, 20, 12.8, 11, true);
  addSteppedPeak(0, 52, 19, 14.2, 10, true);

  // Instanced Rich Forest-Green Pixel Cypress & Pine Trees framing the Citadel & Foothills
  const treeCoords: Array<[number, number, number]> = [
    [-10.2, -11.5, 1.0],
    [-11.8, -12.6, 0.85],
    [-15.8, -14.2, 1.15],
    [-17.4, -12.4, 0.92],
    [-15.2, -9.8, 0.88],
    [-8.6, -15.4, 1.08],
    [-6.2, -16.8, 0.9],
    [6.4, -16.6, 0.96],
    [8.8, -15.0, 1.12],
    [10.8, -11.8, 0.94],
    [12.2, -13.0, 0.86],
    [15.6, -14.0, 1.16],
    [17.2, -12.0, 0.92],
    [15.0, -9.6, 0.84],
    [-15.6, -6.4, 1.05],
    [-16.4, 6.8, 0.98],
    [-14.2, 9.2, 0.86],
    [15.6, -6.4, 1.04],
    [16.4, 6.8, 0.95],
    [14.2, 9.2, 0.88],
    [-21.0, -10.5, 1.2],
    [21.0, -10.5, 1.18],
    [-22.5, -16.2, 1.1],
    [22.5, -16.2, 1.12],
    // South courtyard & South Citadel framing cypress groves
    [-16.2, 12.4, 1.06],
    [-14.8, 17.8, 0.94],
    [-11.8, 21.8, 1.04],
    [-8.6, 23.2, 0.92],
    [16.2, 12.4, 1.05],
    [14.8, 17.8, 0.95],
    [11.8, 21.8, 1.02],
    [8.6, 23.2, 0.9],
    [-22.2, 19.5, 1.16],
    [22.2, 19.5, 1.14],
    [-19.5, 27.5, 1.12],
    [19.5, 27.5, 1.1],
  ];

  const trunkGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.72, 0.24));
  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#5c3c24', roughness: 0.95, metalness: 0.0 }),
  );
  const foliageLowGeo = trackGeo(new THREE.BoxGeometry(1.08, 1.18, 1.08));
  const foliageTopGeo = trackGeo(new THREE.BoxGeometry(0.68, 1.18, 0.68));
  const foliageMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, metalness: 0.02 }),
  );

  const treeCount = treeCoords.length;
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const folLowInst = new THREE.InstancedMesh(foliageLowGeo, foliageMat, treeCount);
  const folTopInst = new THREE.InstancedMesh(foliageTopGeo, foliageMat, treeCount);

  const dummy = new THREE.Object3D();
  const tintColor = new THREE.Color();
  const foliageShades = ['#2f6b47', '#3c7e54', '#265a3c', '#488d5f'];

  for (let i = 0; i < treeCount; i++) {
    const [tx, tz, sc] = treeCoords[i];
    const yaw = ((i * 37) % 10) * 0.14;

    dummy.position.set(tx, ARENA_3D_GROUND_Y + 0.36 * sc, tz);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tx, ARENA_3D_GROUND_Y + (0.68 + 0.56) * sc, tz);
    dummy.updateMatrix();
    folLowInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tx, ARENA_3D_GROUND_Y + (0.68 + 1.48) * sc, tz);
    dummy.updateMatrix();
    folTopInst.setMatrixAt(i, dummy.matrix);

    tintColor.set(foliageShades[i % foliageShades.length]);
    folLowInst.setColorAt(i, tintColor);
    tintColor.offsetHSL(0, 0.02, 0.06);
    folTopInst.setColorAt(i, tintColor);
  }
  trunkInst.instanceMatrix.needsUpdate = true;
  folLowInst.instanceMatrix.needsUpdate = true;
  folTopInst.instanceMatrix.needsUpdate = true;
  if (folLowInst.instanceColor) folLowInst.instanceColor.needsUpdate = true;
  if (folTopInst.instanceColor) folTopInst.instanceColor.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  folLowInst.computeBoundingSphere();
  folTopInst.computeBoundingSphere();
  group.add(trunkInst, folLowInst, folTopInst);

  // Sculpted Multi-Tier 3D Retro Pixel Clouds with Continuous Ambient Drift & Distinct Complementary Shades
  const clouds = new THREE.Group();
  const cloudTopMat = trackMat(
    new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.96 }),
  );
  const cloudShadeMat = trackMat(
    new THREE.MeshBasicMaterial({ color: '#bfd9f5', transparent: true, opacity: 0.94 }),
  );
  // [startX, baseY, z, scale, driftSpeedX, bobPhase]
  const cloudSpecs: Array<[number, number, number, number, number, number]> = [
    [-34, 9.2, -27, 1.18, 0.52, 0.4],
    [-21, 8.8, -24, 1.15, 0.64, 1.1],
    [-9, 10.8, -28, 1.32, 0.46, 2.2],
    [4, 9.4, -26, 1.08, 0.58, 3.0],
    [16, 11.0, -23, 1.24, 0.42, 4.1],
    [27, 8.6, -20, 0.98, 0.72, 5.2],
    [38, 10.2, -25, 1.12, 0.5, 0.9],
    [-26, 9.0, 5, 0.96, 0.68, 2.6],
    [2, 11.4, -34, 1.42, 0.36, 3.7],
    [24, 8.9, 6, 0.95, 0.62, 4.9],
    // South horizon drifting pixel clouds
    [-28, 9.6, 30, 1.15, 0.54, 1.5],
    [-10, 10.9, 34, 1.28, 0.44, 2.8],
    [8, 9.5, 31, 1.1, 0.58, 4.2],
    [26, 10.4, 29, 1.2, 0.48, 5.5],
  ];
  const cloudBellyGeo = trackGeo(new THREE.BoxGeometry(5.8, 0.55, 2.0));
  const cloudMidGeo = trackGeo(new THREE.BoxGeometry(4.8, 0.85, 1.9));
  const cloudCrownGeo = trackGeo(new THREE.BoxGeometry(2.6, 0.85, 1.55));
  const cloudPuffGeo = trackGeo(new THREE.BoxGeometry(1.7, 0.65, 1.45));

  const driftingClouds: Array<{
    group: THREE.Group;
    startX: number;
    baseY: number;
    z: number;
    speed: number;
    phase: number;
  }> = [];

  for (let i = 0; i < cloudSpecs.length; i++) {
    const [cx, cy, cz, sc, speed, phase] = cloudSpecs[i];
    const c = new THREE.Group();
    const belly = new THREE.Mesh(cloudBellyGeo, cloudShadeMat);
    belly.position.y = -0.32;
    const mid = new THREE.Mesh(cloudMidGeo, cloudTopMat);
    mid.position.y = 0.22;
    const crown = new THREE.Mesh(cloudCrownGeo, cloudTopMat);
    crown.position.set(i % 2 === 0 ? -0.35 : 0.35, 0.92, 0);
    const sidePuff = new THREE.Mesh(cloudPuffGeo, cloudTopMat);
    sidePuff.position.set(i % 2 === 0 ? 1.45 : -1.45, 0.64, 0.08);
    c.add(belly, mid, crown, sidePuff);
    c.position.set(cx, cy, cz);
    c.scale.setScalar(sc);
    clouds.add(c);
    driftingClouds.push({ group: c, startX: cx, baseY: cy, z: cz, speed, phase });
  }
  group.add(clouds);

  // Expanded Flocks of Gliding & Flapping Sky Birds with Adaptive Sky-Contrast Colors
  const birdsGroup = new THREE.Group();
  const birdWingGeo = trackGeo(new THREE.BoxGeometry(0.34, 0.055, 0.13));
  const birdBodyGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.08, 0.26));
  const birdMat = trackMat(new THREE.MeshBasicMaterial({ color: '#1e293b' }));
  const birds: Array<{
    root: THREE.Group;
    leftW: THREE.Mesh;
    rightW: THREE.Mesh;
    centerX: number;
    centerZ: number;
    radiusX: number;
    radiusZ: number;
    baseY: number;
    speed: number;
    phase: number;
    flapRate: number;
  }> = [];

  const birdSeeds: Array<[number, number, number, number, number, number, number, number]> = [
    // Flock 1: Circling high around the Grand Citadel spires
    [0, -20.5, 5.8, 2.8, 6.4, 0.24, 0.2, 1.0],
    [0.8, -21.0, 6.8, 3.2, 7.1, 0.25, 0.9, 0.92],
    [-0.6, -20.0, 7.8, 3.6, 6.8, 0.23, 1.65, 1.08],
    [0.4, -22.0, 9.2, 4.1, 7.8, 0.21, 2.5, 0.95],
    [-1.2, -19.5, 10.4, 4.4, 8.3, 0.2, 3.4, 1.15],
    // Flock 2: Mid-sky sweeping above the arena & flank watchtowers
    [-9.5, -13.5, 8.5, 4.2, 5.6, 0.28, 0.5, 1.12],
    [-8.4, -14.2, 9.1, 4.4, 6.1, 0.28, 0.85, 0.96],
    [-10.2, -13.0, 8.8, 4.0, 5.9, 0.28, 1.15, 0.88],
    [9.8, -14.0, 8.6, 4.2, 6.0, -0.26, 2.1, 1.1],
    [10.8, -14.8, 9.2, 4.5, 6.5, -0.26, 2.45, 0.94],
    [8.9, -13.4, 8.2, 3.9, 5.7, -0.26, 2.75, 0.9],
    // Flock 3: Wide high-altitude gliders sweeping across the full sky dome
    [0, -15.5, 18.5, 7.5, 9.4, 0.16, 0.4, 1.28],
    [0, -16.5, 19.8, 8.0, 10.1, 0.16, 1.2, 1.18],
    [0, -14.8, 17.2, 6.8, 8.9, -0.17, 4.0, 1.22],
  ];

  for (let i = 0; i < birdSeeds.length; i++) {
    const [centerX, centerZ, radiusX, radiusZ, baseY, speed, phase, sc] = birdSeeds[i];
    const bRoot = new THREE.Group();
    const body = new THREE.Mesh(birdBodyGeo, birdMat);
    const lw = new THREE.Mesh(birdWingGeo, birdMat);
    lw.position.x = -0.17;
    const rw = new THREE.Mesh(birdWingGeo, birdMat);
    rw.position.x = 0.17;
    bRoot.add(body, lw, rw);
    bRoot.scale.setScalar(sc);
    birdsGroup.add(bRoot);
    birds.push({
      root: bRoot,
      leftW: lw,
      rightW: rw,
      centerX,
      centerZ,
      radiusX,
      radiusZ,
      baseY,
      speed,
      phase,
      flapRate: 6.2 + (i % 4) * 0.75,
    });
  }
  group.add(birdsGroup);

  scene.add(group);

  const CLOUD_WRAP_SPAN = 92; // Wraps seamlessly from -46 to +46 beyond horizon edges

  // Pre-allocated atmospheric color palettes & scratch state (zero GC in tick loop!)
  const PAL_BG_DAY = new THREE.Color('#d6ebfa');
  const PAL_BG_RED = new THREE.Color('#eb9380');
  const PAL_BG_BLUE = new THREE.Color('#80b0e6');

  const PAL_HEMI_SKY_DAY = new THREE.Color('#c8e2ff');
  const PAL_HEMI_SKY_RED = new THREE.Color('#ffb5a7');
  const PAL_HEMI_SKY_BLUE = new THREE.Color('#8ec5ff');

  const PAL_HEMI_GND_DAY = new THREE.Color('#a89680');
  const PAL_HEMI_GND_RED = new THREE.Color('#9e746a');
  const PAL_HEMI_GND_BLUE = new THREE.Color('#7a879e');

  const PAL_KEY_DAY = new THREE.Color('#fff1d4');
  const PAL_KEY_RED = new THREE.Color('#ffd6c2');
  const PAL_KEY_BLUE = new THREE.Color('#d8eaff');

  const PAL_RIM_DAY = new THREE.Color('#b7d5ff');
  const PAL_RIM_RED = new THREE.Color('#ff7b89');
  const PAL_RIM_BLUE = new THREE.Color('#60a5fa');

  // Distinct complementary cloud crest & underside colors so clouds read vividly against EVERY sky
  const PAL_CLOUD_TOP_DAY = new THREE.Color('#ffffff');
  const PAL_CLOUD_TOP_RED = new THREE.Color('#ffe0cf');
  const PAL_CLOUD_TOP_BLUE = new THREE.Color('#e6f2ff');

  const PAL_CLOUD_SHADE_DAY = new THREE.Color('#bfd9f5');
  const PAL_CLOUD_SHADE_RED = new THREE.Color('#68253c');
  const PAL_CLOUD_SHADE_BLUE = new THREE.Color('#22396b');

  // Adaptive sky-contrast bird silhouettes (dark slate in bright daylight, bright warm/cool ivory in dramatic cast skies)
  const PAL_BIRD_DAY = new THREE.Color('#1e293b');
  const PAL_BIRD_RED = new THREE.Color('#fef3c7');
  const PAL_BIRD_BLUE = new THREE.Color('#e0f2fe');

  let curRedMix = 0;
  let curBlueMix = 0;

  const blendTriColor = (
    target: THREE.Color,
    cDay: THREE.Color,
    cRed: THREE.Color,
    cBlue: THREE.Color,
    wDay: number,
    wRed: number,
    wBlue: number,
  ) => {
    target.setRGB(
      cDay.r * wDay + cRed.r * wRed + cBlue.r * wBlue,
      cDay.g * wDay + cRed.g * wRed + cBlue.g * wBlue,
      cDay.b * wDay + cRed.b * wRed + cBlue.b * wBlue,
    );
  };

  const update = (elapsedSec: number, dtSec = 0.016, skyTheme: ArenaSkyTheme = 'day') => {
    // Cinematic atmospheric sky swell on spell casts & smooth graceful return to sunlit day
    const targetRed = skyTheme === 'crimson' ? 1 : 0;
    const targetBlue = skyTheme === 'cobalt' ? 1 : 0;
    const redLambda = targetRed > curRedMix ? 2.8 : 1.7;
    const blueLambda = targetBlue > curBlueMix ? 2.8 : 1.7;
    curRedMix = THREE.MathUtils.damp(curRedMix, targetRed, redLambda, dtSec);
    curBlueMix = THREE.MathUtils.damp(curBlueMix, targetBlue, blueLambda, dtSec);
    if (curRedMix < 0.002 && targetRed === 0) curRedMix = 0;
    if (curBlueMix < 0.002 && targetBlue === 0) curBlueMix = 0;

    const mixSum = curRedMix + curBlueMix;
    const normRed = mixSum > 1 ? curRedMix / mixSum : curRedMix;
    const normBlue = mixSum > 1 ? curBlueMix / mixSum : curBlueMix;
    const normDay = Math.max(0, 1 - normRed - normBlue);

    skyMat.uniforms.uRedMix.value = normRed;
    skyMat.uniforms.uBlueMix.value = normBlue;

    blendTriColor(bgColor, PAL_BG_DAY, PAL_BG_RED, PAL_BG_BLUE, normDay, normRed, normBlue);
    fogInstance.color.copy(bgColor);
    blendTriColor(hemiLight.color, PAL_HEMI_SKY_DAY, PAL_HEMI_SKY_RED, PAL_HEMI_SKY_BLUE, normDay, normRed, normBlue);
    blendTriColor(hemiLight.groundColor, PAL_HEMI_GND_DAY, PAL_HEMI_GND_RED, PAL_HEMI_GND_BLUE, normDay, normRed, normBlue);
    blendTriColor(keyLight.color, PAL_KEY_DAY, PAL_KEY_RED, PAL_KEY_BLUE, normDay, normRed, normBlue);
    blendTriColor(rimLight.color, PAL_RIM_DAY, PAL_RIM_RED, PAL_RIM_BLUE, normDay, normRed, normBlue);
    rimLight.intensity = 0.52 + (normRed + normBlue) * 0.38;

    blendTriColor(
      cloudTopMat.color,
      PAL_CLOUD_TOP_DAY,
      PAL_CLOUD_TOP_RED,
      PAL_CLOUD_TOP_BLUE,
      normDay,
      normRed,
      normBlue,
    );
    blendTriColor(
      cloudShadeMat.color,
      PAL_CLOUD_SHADE_DAY,
      PAL_CLOUD_SHADE_RED,
      PAL_CLOUD_SHADE_BLUE,
      normDay,
      normRed,
      normBlue,
    );
    blendTriColor(
      birdMat.color,
      PAL_BIRD_DAY,
      PAL_BIRD_RED,
      PAL_BIRD_BLUE,
      normDay,
      normRed,
      normBlue,
    );

    // Continuous seamless ambient cloud drift across the sky
    for (const cl of driftingClouds) {
      const shifted =
        (((cl.startX + elapsedSec * cl.speed + 46) % CLOUD_WRAP_SPAN) + CLOUD_WRAP_SPAN) %
          CLOUD_WRAP_SPAN -
        46;
      cl.group.position.set(
        shifted,
        cl.baseY + Math.sin(elapsedSec * 0.35 + cl.phase) * 0.22,
        cl.z,
      );
    }

    // Gentle breeze flutter on banners
    for (const b of animatedBanners) {
      b.mesh.rotation.y = Math.sin(elapsedSec * 2.6 + b.phase) * 0.16;
      b.mesh.rotation.x = Math.cos(elapsedSec * 1.9 + b.phase) * 0.08;
    }

    // Lively flocks of circling & gliding birds across the sky
    for (const bird of birds) {
      const a = elapsedSec * bird.speed + bird.phase;
      const bx = bird.centerX + Math.cos(a) * bird.radiusX;
      const bz = bird.centerZ + Math.sin(a) * bird.radiusZ;
      const by = bird.baseY + Math.sin(elapsedSec * 1.35 + bird.phase) * 0.32;
      bird.root.position.set(bx, by, bz);
      // Orient bird along tangent of its elliptical flight path
      const dx = -Math.sin(a) * bird.radiusX * bird.speed;
      const dz = Math.cos(a) * bird.radiusZ * bird.speed;
      bird.root.rotation.y = Math.atan2(dx, dz);
      // Natural flap cycle with occasional short soaring glides
      const glideMask = Math.sin(elapsedSec * 1.15 + bird.phase * 1.7) > -0.35 ? 1 : 0.18;
      const flap = Math.sin(elapsedSec * bird.flapRate + bird.phase * 2.0) * 0.46 * glideMask;
      bird.leftW.rotation.z = flap;
      bird.rightW.rotation.z = -flap;
    }
  };

  return {
    group,
    envTexture,
    clouds,
    update,
    dispose: () => {
      scene.remove(group);
      scene.environment = null;
      envTexture.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
