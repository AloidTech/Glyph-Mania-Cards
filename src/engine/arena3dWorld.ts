import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildMergedFacetedBoltsGeometry, type BoltPathSpec } from './spellStudioVfx';
import type { ActiveStatusEffect, ElementId, WizardReactionState } from './types';

/** Shared 3D Arena World Constants (X axis = duel runway, Y = up, Z = camera depth). */
export const ARENA_3D_GROUND_Y = -1.35;
export const ARENA_3D_CAST_Y = 0.08;
export const ARENA_3D_WIZARD_X = 8.0;
export const ARENA_3D_HUD_Y = ARENA_3D_GROUND_Y + 2.95;

export interface Wizard3DRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  capeMesh: THREE.Mesh;
  staffCrystal: THREE.Mesh;
  crystalMat: THREE.MeshStandardMaterial;
  robeMat: THREE.MeshStandardMaterial;
  trimMat: THREE.MeshStandardMaterial;
  stunOrbitGroup: THREE.Group;
  statusRingMesh: THREE.Mesh;
  statusRingMat: THREE.MeshBasicMaterial;
  dampFloorGroup: THREE.Group;
  dampPuddleMat: THREE.MeshStandardMaterial;
  dampStainMat: THREE.MeshStandardMaterial;
  dampRippleRings: THREE.Mesh[];
  dampRippleMats: THREE.MeshBasicMaterial[];
  dampPuddleDrops: THREE.InstancedMesh;
  dampClothesDrops: THREE.InstancedMesh;
  dampDropMat: THREE.MeshBasicMaterial;
  electricAuraGroup: THREE.Group;
  electricBoltFrames: THREE.Group[];
  electricCoreMat: THREE.MeshBasicMaterial;
  electricGlowMat: THREE.MeshBasicMaterial;
  electricSparks: THREE.InstancedMesh;
  electricSparkMat: THREE.MeshBasicMaterial;
  fireAuraGroup: THREE.Group;
  fireFlameFrames: THREE.Group[];
  fireCoreMat: THREE.MeshBasicMaterial;
  fireMidMat: THREE.MeshBasicMaterial;
  fireEdgeMat: THREE.MeshBasicMaterial;
  fireEmbers: THREE.InstancedMesh;
  fireEmberMat: THREE.MeshBasicMaterial;
  baseX: number;
  facingDir: 1 | -1;
  dispose: () => void;
}

export type ArenaSkyTheme = 'day' | 'crimson' | 'cobalt';

export interface Arena3DStage {
  group: THREE.Group;
  envTexture: THREE.Texture;
  clouds: THREE.Group;
  update: (
    elapsedSec: number,
    dtSec?: number,
    skyTheme?: ArenaSkyTheme,
    nightMode?: boolean,
  ) => void;
  dispose: () => void;
}

/** Deterministic 2D hash in [0, 1) for crisp repeatable stone grain without random flicker. */
function hash2D(x: number, y: number, seed = 1337): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Crisp 128×128 retro pixel-art travertine & sandstone courtyard floor tile texture
 * with staggered ashlar stones, pixel bevels, stone grain, and tiny moss tufts.
 */
function createGroundStoneTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Earthy recessed mortar base
    ctx.fillStyle = '#756857';
    ctx.fillRect(0, 0, size, size);

    const rowH = 16;
    const mortar = 2;
    const rowPatterns: number[][] = [
      [32, 28, 36, 32],
      [24, 36, 32, 36],
      [36, 28, 32, 32],
      [28, 32, 36, 32],
      [32, 36, 24, 36],
      [36, 24, 36, 32],
      [28, 36, 32, 32],
      [32, 32, 28, 36],
    ];
    const rowShifts = [0, 14, 6, 22, 10, 26, 4, 18];
    const stonePalette = [
      { base: '#252932', hi: '#3f4756', sh: '#161920' },
      { base: '#2b303a', hi: '#454e5e', sh: '#181b22' },
      { base: '#1f232b', hi: '#373e4c', sh: '#12151a' },
      { base: '#313742', hi: '#4c5566', sh: '#1c2028' },
      { base: '#272b35', hi: '#414957', sh: '#171a21' },
      { base: '#2e333e', hi: '#485061', sh: '#191d25' },
    ];

    const drawTile = (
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
      const pal = stonePalette[Math.floor(h0 * stonePalette.length) % stonePalette.length];

      // Stone body
      ctx.fillStyle = pal.base;
      ctx.fillRect(ix, iy, iw, ih);

      // Crisp pixel sunlit top-left bevel & shaded bottom-right bevel
      ctx.fillStyle = pal.hi;
      ctx.fillRect(ix, iy, iw, 2);
      ctx.fillRect(ix, iy, 2, ih);
      ctx.fillStyle = pal.sh;
      ctx.fillRect(ix, iy + ih - 2, iw, 2);
      ctx.fillRect(ix + iw - 2, iy, 2, ih);

      // Deterministic pixel mineral speckles
      for (let s = 0; s < 3; s++) {
        const px = ix + 3 + Math.floor(hash2D(colIdx * 19 + s, rowIdx * 23, 301) * Math.max(2, iw - 7));
        const py = iy + 3 + Math.floor(hash2D(colIdx * 29 + s, rowIdx * 31, 409) * Math.max(2, ih - 7));
        ctx.fillStyle = s % 2 === 0 ? pal.hi : pal.sh;
        ctx.fillRect(px, py, 2, 2);
      }

      // Subtle dark mortar soot / moss specks at selected joints
      if (hash2D(colIdx, rowIdx, 773) > 0.82) {
        ctx.fillStyle = '#2d352e';
        ctx.fillRect(ix - 1, iy + ih - 2, 4, 2);
        ctx.fillStyle = '#3b443b';
        ctx.fillRect(ix, iy + ih - 2, 2, 1);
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
        drawTile(x, y, w, rowH, row, col);
        if (x < 0) {
          drawTile(x + size, y, w, rowH, row, col);
        }
        x += w;
        col++;
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 12);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural crisp rune-bordered stone duelists' runway strip texture with gold frieze & slate curbs. */
function createRunwayStripTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Dark charcoal brick center lane with burnished gold frieze borders
    ctx.fillStyle = '#121419';
    ctx.fillRect(0, 0, w, h);

    // Staggered dark charcoal masonry brick courses along the duel runway
    const brickPalette = ['#252932', '#2b303a', '#1f232b', '#2f3540'];
    const courseH = 11;
    const brickW = 32;
    const startY = 10;
    for (let r = 0; r < 4; r++) {
      const y = startY + r * courseH;
      const shift = (r % 2) * (brickW / 2);
      for (let x = -shift; x < w; x += brickW) {
        const idx = Math.abs(Math.floor((x + shift) / brickW) + r * 3) % brickPalette.length;
        ctx.fillStyle = brickPalette[idx];
        ctx.fillRect(x + 1, y + 1, brickW - 2, courseH - 2);
        // Subtle bevel highlights & recessed shadows
        ctx.fillStyle = '#3f4756';
        ctx.fillRect(x + 1, y + 1, brickW - 2, 1);
        ctx.fillRect(x + 1, y + 1, 1, courseH - 2);
        ctx.fillStyle = '#161920';
        ctx.fillRect(x + 1, y + courseH - 2, brickW - 2, 1);
        ctx.fillRect(x + brickW - 2, y + 1, 1, courseH - 2);
      }
    }

    // Outer crisp obsidian-iron curbs
    ctx.fillStyle = '#0d0f13';
    ctx.fillRect(0, 0, w, 3);
    ctx.fillRect(0, h - 3, w, 3);

    // Dark slate & burnished gold engraved border frieze bands
    ctx.fillStyle = '#1d2129';
    ctx.fillRect(0, 3, w, 7);
    ctx.fillRect(0, h - 10, w, 7);
    ctx.fillStyle = '#101217';
    ctx.fillRect(0, 9, w, 1);
    ctx.fillRect(0, h - 10, w, 1);

    // Repeating burnished gold pixel-rune frieze along both margins
    for (let x = 4; x < w; x += 16) {
      ctx.fillStyle = '#d4a147';
      ctx.fillRect(x + 2, 4, 4, 1);
      ctx.fillRect(x + 1, 5, 6, 2);
      ctx.fillRect(x + 2, 7, 4, 1);
      ctx.fillStyle = '#f7df99';
      ctx.fillRect(x + 3, 5, 2, 2);

      ctx.fillStyle = '#d4a147';
      ctx.fillRect(x + 2, h - 8, 4, 1);
      ctx.fillRect(x + 1, h - 7, 6, 2);
      ctx.fillRect(x + 2, h - 5, 4, 1);
      ctx.fillStyle = '#f7df99';
      ctx.fillRect(x + 3, h - 7, 2, 2);

      // Divider stud between frieze motifs
      ctx.fillStyle = '#b48332';
      ctx.fillRect(x + 11, 5, 2, 2);
      ctx.fillRect(x + 11, h - 7, 2, 2);
    }

    // Subtle dark-slate center guide lines & gold sight dashes
    ctx.fillStyle = '#3b4250';
    ctx.fillRect(0, h / 2 - 8, w, 1);
    ctx.fillRect(0, h / 2 + 7, w, 1);

    ctx.fillStyle = '#181c24';
    for (let x = 9; x < w; x += 32) {
      ctx.fillRect(x, h / 2 - 2, 10, 3);
      ctx.fillStyle = '#475061';
      ctx.fillRect(x + 1, h / 2 - 1, 8, 1);
      ctx.fillStyle = '#c49642';
      ctx.fillRect(x + 14, h / 2 - 1, 2, 2);
      ctx.fillStyle = '#181c24';
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(4.8, 1);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Crisp 128×128 retro pixel-art sandstone masonry brick texture
 * for citadel towers, curtain walls & arena pillars.
 */
function createStoneBrickTexture(
  baseHex = '#c8b89d',
  altHex = '#b8a589',
  darkHex = '#a69276',
  mortarHex = '#7d6e5a',
  highlightHex = '#ded2bc',
  repeatX = 2,
  repeatY = 3,
): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = mortarHex;
    ctx.fillRect(0, 0, size, size);

    const brickH = 16;
    const brickW = 32;
    const mortar = 2;
    const rows = size / brickH;
    const cols = size / brickW;

    for (let row = 0; row < rows; row++) {
      const y = row * brickH;
      const shift = (row % 2) * (brickW / 2);
      for (let col = -1; col <= cols; col++) {
        const x = col * brickW + shift;
        const wrappedCol = ((col % cols) + cols) % cols;
        const h0 = hash2D(wrappedCol, row, 19);
        const ix = x + mortar / 2;
        const iy = y + mortar / 2;
        const iw = brickW - mortar;
        const ih = brickH - mortar;

        ctx.fillStyle = h0 < 0.24 ? darkHex : h0 < 0.62 ? altHex : baseHex;
        ctx.fillRect(ix, iy, iw, ih);

        // Crisp 2px pixel bevels (clean, stable faces without noisy 2px speckles that shimmer at distance)
        ctx.fillStyle = highlightHex;
        ctx.fillRect(ix, iy, iw, 2);
        ctx.fillRect(ix, iy, 2, ih);
        ctx.fillStyle = darkHex;
        ctx.fillRect(ix, iy + ih - 2, iw, 2);
        ctx.fillRect(ix + iw - 2, iy, 2, ih);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural scalloped pixel-art roof shingle texture (royal blue, crimson, or cobalt). */
function createRoofTileTexture(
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

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural harmonious retro sky dome texture (sun/moon & radial scatter are blended smoothly in skyMat shader). */
function createPixelSkyDomeTexture(theme: ArenaSkyTheme | 'night' = 'day'): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Rich continuous vertical atmospheric gradient tuned per theme
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    if (theme === 'night') {
      grad.addColorStop(0.0, '#040814');
      grad.addColorStop(0.24, '#091229');
      grad.addColorStop(0.46, '#122042');
      grad.addColorStop(0.68, '#1b2e57');
      grad.addColorStop(0.84, '#243a64');
      grad.addColorStop(1.0, '#2b4068');
    } else if (theme === 'crimson') {
      grad.addColorStop(0.0, '#361218');
      grad.addColorStop(0.22, '#661d2b');
      grad.addColorStop(0.42, '#9c323f');
      grad.addColorStop(0.60, '#c96254');
      grad.addColorStop(0.76, '#e09172');
      grad.addColorStop(1.0, '#e9b092');
    } else if (theme === 'cobalt') {
      grad.addColorStop(0.0, '#10182b');
      grad.addColorStop(0.22, '#1c2f57');
      grad.addColorStop(0.42, '#2c4a7d');
      grad.addColorStop(0.60, '#4c70a4');
      grad.addColorStop(0.76, '#7b99be');
      grad.addColorStop(1.0, '#a6b7ca');
    } else {
      grad.addColorStop(0.0, '#1e6ec4');
      grad.addColorStop(0.22, '#3892e3');
      grad.addColorStop(0.45, '#6bb8f5');
      grad.addColorStop(0.68, '#a5d8fb');
      grad.addColorStop(0.86, '#d7effc');
      grad.addColorStop(1.0, '#eaf5fc');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle soft atmospheric cloud wisps tinted natively from the sky palette
    ctx.fillStyle =
      theme === 'night'
        ? 'rgba(130, 165, 224, 0.16)'
        : theme === 'crimson'
          ? 'rgba(255, 224, 206, 0.34)'
          : theme === 'cobalt'
            ? 'rgba(218, 236, 255, 0.30)'
            : 'rgba(255, 255, 255, 0.62)';
    const wisps: Array<[number, number, number, number]> = [
      [14, 52, 42, 2],
      [22, 50, 24, 2],
      [88, 58, 52, 2],
      [102, 56, 22, 2],
      [198, 54, 42, 2],
      [208, 52, 18, 2],
      [138, 44, 30, 2],
    ];
    for (const [wx, wy, ww, wh] of wisps) {
      ctx.fillRect(wx, wy, ww, wh);
    }

    ctx.fillStyle =
      theme === 'night'
        ? 'rgba(84, 118, 178, 0.14)'
        : theme === 'crimson'
          ? 'rgba(244, 178, 152, 0.22)'
          : theme === 'cobalt'
            ? 'rgba(176, 208, 244, 0.20)'
            : 'rgba(218, 238, 255, 0.42)';
    const lowerWisps: Array<[number, number, number]> = [
      [18, 54, 36],
      [94, 60, 42],
      [202, 56, 34],
    ];
    for (const [wx, wy, ww] of lowerWisps) {
      ctx.fillRect(wx, wy, ww, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Soft radial glow texture used for additive runway lantern light pools and flame halos. */
function createRadialGlowTexture(
  innerHex: string,
  midHex: string,
  outerRgba = 'rgba(0, 0, 0, 0)',
): THREE.CanvasTexture {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size / 2;
    const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
    grad.addColorStop(0.0, innerHex);
    grad.addColorStop(0.32, midHex);
    grad.addColorStop(1.0, outerRgba);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural carved stone compass & elemental clash medallion inlay for X = 0. */
function createClashMedallionTexture(): THREE.CanvasTexture {
  const size = 128;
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
    ctx.arc(c, c, 61, 0, Math.PI * 2);
    ctx.fill();

    // Burnished sandstone-gold inlaid ring
    ctx.fillStyle = '#cfa458';
    ctx.beginPath();
    ctx.arc(c, c, 56, 0, Math.PI * 2);
    ctx.fill();

    // Inner engraved slate ring
    ctx.strokeStyle = '#3e4756';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(c, c, 47, 0, Math.PI * 2);
    ctx.stroke();

    // Inner dark charcoal stone field harmonizing with the dark brick runway
    ctx.fillStyle = '#262b34';
    ctx.beginPath();
    ctx.arc(c, c, 43, 0, Math.PI * 2);
    ctx.fill();

    // 8-point arcane compass star
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const isCardinal = i % 2 === 0;
      const rOuter = isCardinal ? 41 : 31;
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(a);
      ctx.fillStyle = isCardinal ? '#4b5568' : '#b59457';
      ctx.beginPath();
      ctx.moveTo(0, -rOuter);
      ctx.lineTo(isCardinal ? 6 : 4, 0);
      ctx.lineTo(0, 6);
      ctx.lineTo(isCardinal ? -6 : -4, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 4 vivid elemental inlay gems at diagonal corners (Fire/Water/Earth/Air)
    const gemColors = ['#dc2626', '#2563eb', '#b45309', '#0891b2'];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const gx = Math.round(c + Math.cos(a) * 50);
      const gy = Math.round(c + Math.sin(a) * 50);
      ctx.fillStyle = '#1f242d';
      ctx.fillRect(gx - 4, gy - 4, 8, 8);
      ctx.fillStyle = gemColors[i];
      ctx.fillRect(gx - 3, gy - 3, 6, 6);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(gx - 2, gy - 2, 2, 2);
    }

    // Center dark-slate & gold keystone
    ctx.fillStyle = '#2b3240';
    ctx.beginPath();
    ctx.arc(c, c, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#eab308';
    ctx.fillRect(c - 4, c - 4, 8, 8);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(c - 2, c - 2, 4, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural crisp runic casting circle floor inlay for P1 (crimson) and P2 (cobalt). */
function createCastingCircleTexture(
  primaryHex: string,
  accentHex: string,
): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const c = size / 2;

    // Outer double ring
    ctx.strokeStyle = primaryHex;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(c, c, 57, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(c, c, 47, 0, Math.PI * 2);
    ctx.stroke();

    // Inscribed square & rotated diamond (classic arcane seal)
    ctx.strokeStyle = primaryHex;
    ctx.lineWidth = 2;
    ctx.strokeRect(c - 32, c - 32, 64, 64);
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(Math.PI / 4);
    ctx.strokeRect(-32, -32, 64, 64);
    ctx.restore();

    // 8 pixel-rune notches between outer & inner rings
    ctx.fillStyle = primaryHex;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const rx = Math.round(c + Math.cos(a) * 52);
      const ry = Math.round(c + Math.sin(a) * 52);
      ctx.fillRect(rx - 3, ry - 3, 6, 6);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(rx - 1, ry - 1, 2, 2);
      ctx.fillStyle = primaryHex;
    }

    // Center subtle circle
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(c, c, 18, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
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

  // 7b. Left & Right Leg Pivots + Stylized Boots (tucked inside robe hem at idle; splay out when knocked flat)
  const legUpperGeo = trackGeo(new THREE.CylinderGeometry(0.095, 0.08, 0.42, 8));
  legUpperGeo.translate(0, -0.21, 0);
  const bootGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.14, 0.28));
  const bootCuffGeo = trackGeo(new THREE.BoxGeometry(0.2, 0.06, 0.2));

  const leftLegPivot = new THREE.Group();
  leftLegPivot.position.set(-0.15, 0.56, 0.02);
  bodyGroup.add(leftLegPivot);
  const leftLegMesh = new THREE.Mesh(legUpperGeo, trimMat);
  leftLegMesh.castShadow = true;
  leftLegPivot.add(leftLegMesh);
  const leftBootCuff = new THREE.Mesh(bootCuffGeo, goldMat);
  leftBootCuff.position.set(0, -0.42, 0.01);
  leftLegPivot.add(leftBootCuff);
  const leftBoot = new THREE.Mesh(bootGeo, leatherMat);
  leftBoot.position.set(0, -0.48, 0.05);
  leftBoot.castShadow = true;
  leftLegPivot.add(leftBoot);

  const rightLegPivot = new THREE.Group();
  rightLegPivot.position.set(0.15, 0.56, 0.02);
  bodyGroup.add(rightLegPivot);
  const rightLegMesh = new THREE.Mesh(legUpperGeo, trimMat);
  rightLegMesh.castShadow = true;
  rightLegPivot.add(rightLegMesh);
  const rightBootCuff = new THREE.Mesh(bootCuffGeo, goldMat);
  rightBootCuff.position.set(0, -0.42, 0.01);
  rightLegPivot.add(rightBootCuff);
  const rightBoot = new THREE.Mesh(bootGeo, leatherMat);
  rightBoot.position.set(0, -0.48, 0.05);
  rightBoot.castShadow = true;
  rightLegPivot.add(rightBoot);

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

  // 12. Water Damp Floor Stain, Glossy Puddles, Ripples, Puddle Splashes & Clothes Drip Droplets
  const dampFloorGroup = new THREE.Group();
  dampFloorGroup.visible = false;
  dampFloorGroup.position.set(0, 0.025, 0);
  root.add(dampFloorGroup);

  const dampStainMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#0b1623',
      roughness: 0.24,
      metalness: 0.14,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const dampPuddleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#1d6fa5',
      emissive: '#072a45',
      emissiveIntensity: 0.36,
      roughness: 0.06,
      metalness: 0.44,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );

  const puddleCircleGeo = trackGeo(new THREE.CircleGeometry(1.0, 18));
  const stainDiscSpecs: Array<[number, number, number, number]> = [
    [0, -0.24, 1.52, 1.72],
    [0.42, 0.38, 0.88, 0.76],
    [-0.92, -0.45, 0.84, 0.72],
    [0.92, -0.42, 0.82, 0.74],
  ];
  for (const [sx, sz, rx, rz] of stainDiscSpecs) {
    const stain = new THREE.Mesh(puddleCircleGeo, dampStainMat);
    stain.rotation.x = -Math.PI / 2;
    stain.position.set(sx, 0.002, sz);
    stain.scale.set(rx, rz, 1);
    stain.renderOrder = 2;
    dampFloorGroup.add(stain);
  }

  const puddlePoolSpecs: Array<[number, number, number, number, number]> = [
    [0, -0.22, 1.12, 1.32, 0.15],
    [0.44, 0.42, 0.56, 0.48, -0.35],
    [-0.88, -0.46, 0.54, 0.44, 0.42],
    [0.88, -0.44, 0.52, 0.46, -0.48],
    [-0.32, -1.16, 0.62, 0.52, 0.2],
    [0.36, -1.12, 0.58, 0.48, -0.22],
  ];
  for (const [px, pz, rx, rz, rotZ] of puddlePoolSpecs) {
    const pool = new THREE.Mesh(puddleCircleGeo, dampPuddleMat);
    pool.rotation.set(-Math.PI / 2, 0, rotZ);
    pool.position.set(px, 0.012, pz);
    pool.scale.set(rx, rz, 1);
    pool.renderOrder = 3;
    dampFloorGroup.add(pool);
  }

  const dampRippleGeo = trackGeo(new THREE.RingGeometry(0.42, 0.5, 20));
  const dampRippleRings: THREE.Mesh[] = [];
  const dampRippleMats: THREE.MeshBasicMaterial[] = [];
  for (let i = 0; i < 2; i++) {
    const rMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: '#bae6fd',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const rMesh = new THREE.Mesh(dampRippleGeo, rMat);
    rMesh.rotation.x = -Math.PI / 2;
    rMesh.position.set(i === 0 ? 0 : -0.45, 0.02, i === 0 ? -0.22 : -0.58);
    rMesh.renderOrder = 4;
    dampFloorGroup.add(rMesh);
    dampRippleRings.push(rMesh);
    dampRippleMats.push(rMat);
  }

  const dampDropGeo = trackGeo(new THREE.OctahedronGeometry(0.055, 0));
  dampDropGeo.scale(0.68, 1.55, 0.68);
  const dampDropMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#bae6fd',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  const DAMP_DROP_COUNT = 14;
  const dampPuddleDrops = new THREE.InstancedMesh(dampDropGeo, dampDropMat, DAMP_DROP_COUNT);
  dampPuddleDrops.frustumCulled = false;
  dampPuddleDrops.renderOrder = 15;
  dampFloorGroup.add(dampPuddleDrops);

  const dampClothesDrops = new THREE.InstancedMesh(dampDropGeo, dampDropMat, DAMP_DROP_COUNT);
  dampClothesDrops.frustumCulled = false;
  dampClothesDrops.visible = false;
  dampClothesDrops.renderOrder = 15;
  bodyGroup.add(dampClothesDrops);

  // 13. Persistent Ambient Purple Electricity Cage & Crackling Sparks (active while Lightning-shocked until next round)
  const electricAuraGroup = new THREE.Group();
  electricAuraGroup.visible = false;
  root.add(electricAuraGroup);

  const electricGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#a855f7',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  const electricCoreMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#faf5ff',
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  const electricSparkMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#e9d5ff',
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );

  const electricBoltFrames: THREE.Group[] = [];
  for (let f = 0; f < 3; f++) {
    const frameGrp = new THREE.Group();
    const specs: BoltPathSpec[] = [];
    for (let b = 0; b < 5; b++) {
      const a0 = (b / 5) * Math.PI * 2 + f * 0.72;
      const a1 = a0 + 0.95 + (b % 2 === 0 ? 0.35 : -0.35);
      const r0 = 0.56 + ((b + f) % 2) * 0.16;
      const r1 = 0.62 + ((b + f + 1) % 2) * 0.22;
      const y0 = b === 4 ? 0.12 : 0.24 + (b % 3) * 0.55;
      const y1 = b === 4 ? 0.08 : 0.85 + ((b + 1) % 3) * 0.52;
      specs.push({
        start: new THREE.Vector3(Math.cos(a0) * r0, y0, Math.sin(a0) * r0),
        end: new THREE.Vector3(Math.cos(a1) * r1, y1, Math.sin(a1) * r1),
        segments: 5,
        jitter: 0.36,
        radius: b % 2 === 0 ? 0.095 : 0.078,
        seed: 210 + f * 43 + b * 17,
        forkCount: b < 2 ? 1 : 0,
        taperEnds: false,
      });
    }
    const coreBoltGeo = trackGeo(
      buildMergedFacetedBoltsGeometry(specs.map((s) => ({ ...s, radius: s.radius * 0.52 }))),
    );
    const glowBoltGeo = trackGeo(
      buildMergedFacetedBoltsGeometry(specs.map((s) => ({ ...s, radius: s.radius * 1.48 }))),
    );
    const glowBoltMesh = new THREE.Mesh(glowBoltGeo, electricGlowMat);
    glowBoltMesh.renderOrder = 15;
    const coreBoltMesh = new THREE.Mesh(coreBoltGeo, electricCoreMat);
    coreBoltMesh.renderOrder = 16;
    frameGrp.add(glowBoltMesh, coreBoltMesh);
    frameGrp.visible = f === 0;
    electricAuraGroup.add(frameGrp);
    electricBoltFrames.push(frameGrp);
  }

  const electricSparkGeo = trackGeo(new THREE.OctahedronGeometry(0.068, 0));
  electricSparkGeo.scale(0.45, 2.2, 0.45);
  const electricSparks = new THREE.InstancedMesh(electricSparkGeo, electricSparkMat, 12);
  electricSparks.frustumCulled = false;
  electricSparks.renderOrder = 17;
  electricAuraGroup.add(electricSparks);

  // 14. Persistent Burning DoT Flames & Rising Embers (active while burning/charred until next round)
  const fireAuraGroup = new THREE.Group();
  fireAuraGroup.visible = false;
  bodyGroup.add(fireAuraGroup);

  const fireEdgeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#dc2626',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const fireMidMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#f97316',
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const fireCoreMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const fireEmberMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    }),
  );

  const flameBladeGeo = trackGeo(new THREE.ConeGeometry(0.16, 0.62, 5));
  flameBladeGeo.translate(0, 0.3, 0);
  const fireFlameFrames: THREE.Group[] = [];
  for (let f = 0; f < 3; f++) {
    const frameGrp = new THREE.Group();
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + f * 0.42;
      const rad = i % 2 === 0 ? 0.38 : 0.48;
      const yBase = 0.25 + ((i + f) % 4) * 0.34;
      const mat = i % 3 === 0 ? fireCoreMat : i % 3 === 1 ? fireMidMat : fireEdgeMat;
      const tongue = new THREE.Mesh(flameBladeGeo, mat);
      const hScale = (i % 3 === 0 ? 0.92 : i % 3 === 1 ? 1.15 : 1.28) + ((f + i) % 2) * 0.16;
      tongue.position.set(Math.cos(ang) * rad, yBase, Math.sin(ang) * rad);
      tongue.rotation.set(Math.sin(ang) * 0.18, ang, -Math.cos(ang) * 0.18);
      tongue.scale.set(0.85, hScale, 0.62);
      tongue.renderOrder = i % 3 === 0 ? 17 : 15;
      frameGrp.add(tongue);
    }
    frameGrp.visible = f === 0;
    fireAuraGroup.add(frameGrp);
    fireFlameFrames.push(frameGrp);
  }

  const fireEmberGeo = trackGeo(new THREE.OctahedronGeometry(0.055, 0));
  const fireEmbers = new THREE.InstancedMesh(fireEmberGeo, fireEmberMat, 14);
  fireEmbers.frustumCulled = false;
  fireEmbers.renderOrder = 18;
  fireAuraGroup.add(fireEmbers);

  const baseX = isP1 ? -ARENA_3D_WIZARD_X : ARENA_3D_WIZARD_X;
  const facingDir: 1 | -1 = isP1 ? 1 : -1;
  root.position.set(baseX, ARENA_3D_GROUND_Y, 0);
  root.rotation.y = isP1 ? Math.PI / 2 : -Math.PI / 2;

  return {
    root,
    bodyGroup,
    leftArmPivot,
    rightArmPivot,
    leftLegPivot,
    rightLegPivot,
    capeMesh,
    staffCrystal,
    crystalMat,
    robeMat,
    trimMat,
    stunOrbitGroup,
    statusRingMesh,
    statusRingMat,
    dampFloorGroup,
    dampPuddleMat,
    dampStainMat,
    dampRippleRings,
    dampRippleMats,
    dampPuddleDrops,
    dampClothesDrops,
    dampDropMat,
    electricAuraGroup,
    electricBoltFrames,
    electricCoreMat,
    electricGlowMat,
    electricSparks,
    electricSparkMat,
    fireAuraGroup,
    fireFlameFrames,
    fireCoreMat,
    fireMidMat,
    fireEdgeMat,
    fireEmbers,
    fireEmberMat,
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
const hitStartByRig = new WeakMap<Wizard3DRig, { seq: number; startSec: number }>();
const waterHitStartByRig = new WeakMap<Wizard3DRig, { seq: number; startSec: number }>();
const dampLevelByRig = new WeakMap<Wizard3DRig, { level: number; startSec: number }>();
const charLevelByRig = new WeakMap<Wizard3DRig, { level: number; startSec: number }>();
const _dampDummy = new THREE.Object3D();
const _dampBaseColor = new THREE.Color();
const _dampWetColor = new THREE.Color('#0c4a6e');
const _charSootColor = new THREE.Color('#231814');
const _hitRedColor = new THREE.Color('#dc2626');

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
  let tiltBackX = 0; // Negative tilts backward (-Z in local space); Positive doubles forward
  let rotY = 0;
  let swayZ = 0;
  let leftArmX = -0.18 + Math.sin(elapsedSec * 2.4) * 0.08;
  let rightArmX = -0.45 + Math.cos(elapsedSec * 2.1) * 0.08;
  let leftArmZ = 0;
  let rightArmZ = 0;
  let leftLegX = 0;
  let rightLegX = 0;
  let leftLegZ = 0;
  let rightLegZ = 0;
  let legScaleY = 1;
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

  const isHitReaction =
    reaction.kind === 'hit-stagger' ||
    reaction.kind === 'burn-flail' ||
    reaction.kind === 'soaked-shiver' ||
    reaction.kind === 'stun-knockdown' ||
    reaction.kind === 'wind-pushback' ||
    isHit;

  let hitElapsed = 0;
  if (isHitReaction) {
    let ht = hitStartByRig.get(rig);
    if (!ht || ht.seq !== reaction.seq) {
      ht = { seq: reaction.seq, startSec: elapsedSec };
      hitStartByRig.set(rig, ht);
    }
    hitElapsed = Math.max(0, elapsedSec - ht.startSec);
  } else if (reaction.kind === 'idle' || reaction.kind === 'victory' || reaction.kind === 'ko') {
    hitStartByRig.delete(rig);
  }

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
    rig.bodyGroup.position.y = Math.max(0.28, 0.42 - fallEase * 0.06 + bounce);
    rig.capeMesh.rotation.x = 0.12 + fallEase * 0.45;
    leftArmX = 0.06 * fallEase - 0.35 * (1 - fallEase);
    rightArmX = 0.06 * fallEase - 0.5 * (1 - fallEase);
    leftArmZ = -1.1 * fallEase;
    rightArmZ = 1.1 * fallEase;
    leftLegZ = -0.52 * fallEase;
    rightLegZ = 0.52 * fallEase;
    leftLegX = -0.14 * fallEase;
    rightLegX = -0.14 * fallEase;
    legScaleY = 1 + 0.28 * fallEase;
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
  } else if (reaction.kind === 'stun-getup') {
    tiltBackX = -0.42;
    leftArmX = -0.8;
    rightArmX = -0.7;
  } else if (isHitReaction) {
    const boost = reaction.intensity === 'boosted' ? 1.32 : 1.0;
    const hitForm = reaction.form ?? 'base';
    const isElectricHit = reaction.element === 'LIGHTNING';

    // 1. Primary Form-Driven Impact Kinematics
    if (hitForm === 'condense') {
      // Pierced-in-the-gut reaction: sharp midsection crunch, doubled forward around waist, arms clutching stomach!
      const piercePeak = Math.min(1, hitElapsed / 0.12);
      const recover = Math.max(0, Math.min(1, (hitElapsed - 0.38) / 0.52));
      const crunchAmt = piercePeak * (1 - recover * 0.52);
      posX -= rig.facingDir * (0.14 + piercePeak * 0.22) * boost;
      tiltBackX = 0.84 * crunchAmt * boost;
      rig.bodyGroup.position.y = -0.18 * crunchAmt;
      leftArmX = -1.08 * crunchAmt;
      rightArmX = -0.96 * crunchAmt;
      leftArmZ = 0.48 * crunchAmt;
      rightArmZ = -0.48 * crunchAmt;
      swayZ = Math.sin(elapsedSec * 44) * 0.055 * crunchAmt;
    } else if (hitForm === 'compress') {
      // Whole-body detonation reaction: 0..0.18s inward crush -> violent full-body lift, splayed limbs, & backward fling!
      if (hitElapsed < 0.18) {
        const imp = hitElapsed / 0.18;
        rig.bodyGroup.position.y = -0.16 * imp;
        tiltBackX = 0.28 * imp;
        leftArmX = -0.85 * imp;
        rightArmX = -0.85 * imp;
        leftArmZ = 0.38 * imp;
        rightArmZ = -0.38 * imp;
      } else {
        const blastT = Math.min(1, (hitElapsed - 0.18) / 0.56);
        const fling = 1 - Math.pow(1 - blastT, 3);
        const arcY = Math.sin(blastT * Math.PI);
        posX -= rig.facingDir * (0.28 + fling * 0.58) * boost;
        posY = ARENA_3D_GROUND_Y + arcY * 0.46 * boost;
        tiltBackX = -(0.82 * (1 - blastT * 0.35)) * boost;
        rotY = Math.sin(elapsedSec * 28) * 0.16;
        swayZ = Math.sin(elapsedSec * 36) * 0.22;
        leftArmX = -1.72;
        rightArmX = -1.72;
        leftArmZ = -0.68;
        rightArmZ = 0.68;
        leftLegZ = -0.45;
        rightLegZ = 0.45;
        legScaleY = 1.22;
      }
    } else if (hitForm === 'dash') {
      // Razor cross-slash whip-spin & stagger back
      const slashT = Math.min(1, hitElapsed / 0.34);
      const whip = Math.sin(slashT * Math.PI);
      posX -= rig.facingDir * (0.48 * Math.min(1, hitElapsed / 0.14)) * boost;
      tiltBackX = -0.36 * boost;
      rotY = rig.facingDir * (0.62 * whip * boost + 0.22 * (1 - slashT));
      swayZ = -rig.facingDir * 0.28 * whip;
      leftArmX = -1.1;
      rightArmX = -1.35;
      leftArmZ = -0.34;
      rightArmZ = 0.52;
    } else if (hitForm === 'whirl') {
      // Buffeted swirling vortex wobble across torso & shoulders
      posX -= rig.facingDir * 0.34 * boost;
      tiltBackX = -0.22 + Math.sin(elapsedSec * 12) * 0.16;
      rotY = Math.cos(elapsedSec * 14) * 0.38;
      swayZ = Math.sin(elapsedSec * 16) * 0.28;
      leftArmX = -1.42 + Math.sin(elapsedSec * 18) * 0.42;
      rightArmX = -1.36 + Math.cos(elapsedSec * 18) * 0.42;
      leftArmZ = -0.32;
      rightArmZ = 0.32;
    } else {
      // Base Bolt impact: crisp chest recoil & shoulder knockback
      posX -= rig.facingDir * 0.4 * boost;
      tiltBackX = -0.44 * boost;
      leftArmX = -1.05;
      rightArmX = -0.82;
    }

    // 2. Elemental Status / Knockdown Blend (Earth/boosted stun topples flat; Lightning has its own electrocution arc stagger)
    if (reaction.kind === 'stun-knockdown' && !isElectricHit) {
      // Let form signature opening hit (0..0.34s gut-pierce / whole-body fling) play, then topple cleanly to the stone floor
      const kdStart = hitForm === 'condense' || hitForm === 'compress' ? 0.34 : 0.04;
      const kdFrac = Math.max(0, Math.min(1, (hitElapsed - kdStart) / 0.24));
      if (kdFrac > 0) {
        const kdEase = 1 - Math.pow(1 - kdFrac, 2);
        tiltBackX = THREE.MathUtils.lerp(tiltBackX, -1.36, kdEase);
        rig.bodyGroup.position.y = THREE.MathUtils.lerp(rig.bodyGroup.position.y, 0.36, kdEase);
        posY = THREE.MathUtils.lerp(posY, ARENA_3D_GROUND_Y, kdEase);
        leftArmX = THREE.MathUtils.lerp(leftArmX, -0.25, kdEase);
        rightArmX = THREE.MathUtils.lerp(rightArmX, -0.25, kdEase);
        leftArmZ = THREE.MathUtils.lerp(leftArmZ, -0.95, kdEase);
        rightArmZ = THREE.MathUtils.lerp(rightArmZ, 0.95, kdEase);
        leftLegZ = THREE.MathUtils.lerp(leftLegZ, -0.48, kdEase);
        rightLegZ = THREE.MathUtils.lerp(rightLegZ, 0.48, kdEase);
        leftLegX = THREE.MathUtils.lerp(leftLegX, -0.14, kdEase);
        rightLegX = THREE.MathUtils.lerp(rightLegX, -0.14, kdEase);
        legScaleY = THREE.MathUtils.lerp(legScaleY, 1.24, kdEase);
        rotY *= 1 - kdEase;
      }
    } else if (reaction.kind === 'wind-pushback') {
      posX -= rig.facingDir * 0.28 * boost;
      rig.capeMesh.rotation.x = 0.95;
    } else if (reaction.kind === 'burn-flail') {
      // Dedicated Fire DoT animation: frantic flailing burst on impact, then smoldering/singed coughing shiver until next round
      const settleU = Math.max(0, Math.min(1, (hitElapsed - 0.65) / 0.45));
      const settleEase = 1 - Math.pow(1 - settleU, 2);
      const flailAmp = THREE.MathUtils.lerp(1.0, 0.28, settleEase);
      const burnHop = Math.abs(Math.sin(elapsedSec * (16 - settleEase * 8))) * 0.16 * flailAmp;
      rig.bodyGroup.position.y += burnHop - settleEase * 0.08;
      swayZ += Math.sin(elapsedSec * (22 - settleEase * 10)) * 0.16 * flailAmp;
      tiltBackX = THREE.MathUtils.lerp(tiltBackX, -0.14 + Math.sin(elapsedSec * 9.5) * 0.06, settleEase);
      leftArmX = THREE.MathUtils.lerp(
        Math.min(leftArmX, -1.5) + Math.sin(elapsedSec * 24) * 0.45,
        -0.82 + Math.sin(elapsedSec * 11) * 0.16,
        settleEase,
      );
      rightArmX = THREE.MathUtils.lerp(
        Math.min(rightArmX, -1.4) + Math.cos(elapsedSec * 24) * 0.45,
        -0.74 + Math.cos(elapsedSec * 11) * 0.16,
        settleEase,
      );
    } else if (reaction.kind === 'soaked-shiver') {
      rig.bodyGroup.position.x += Math.sin(elapsedSec * 46) * 0.065;
    }

    // Lightning electric suspension on hit, then persistent backward-leaning electrified convulsion until the next round
    if (isElectricHit) {
      const dropU = Math.max(0, Math.min(1, (hitElapsed - 0.36) / 0.24));
      const dropEase = 1 - Math.pow(1 - dropU, 2);
      const elecPeak = Math.min(1, hitElapsed / 0.1);
      const elecEase = 1 - Math.pow(1 - elecPeak, 3);
      const shockPulse = Math.sin(elapsedSec * 7.4 + (rig.facingDir > 0 ? 0 : 1.7)) > 0.68 ? 1.0 : 0.0;
      const tremorScale = THREE.MathUtils.lerp(1.0, 0.45 + shockPulse * 0.55, dropEase);

      const shockLiftY = ARENA_3D_GROUND_Y + (0.46 * boost + Math.sin(elapsedSec * 36) * 0.06) * elecEase;
      posY = THREE.MathUtils.lerp(shockLiftY, ARENA_3D_GROUND_Y + shockPulse * 0.04, dropEase);
      rig.bodyGroup.position.y = THREE.MathUtils.lerp(rig.bodyGroup.position.y, -0.04, dropEase);
      rig.bodyGroup.position.x += Math.sin(elapsedSec * 52) * 0.042 * tremorScale;

      tiltBackX = THREE.MathUtils.lerp(-0.58 * boost, -0.46 - shockPulse * 0.14, dropEase);
      swayZ += Math.sin(elapsedSec * 54) * 0.16 * tremorScale;
      rotY += Math.cos(elapsedSec * 44) * 0.12 * tremorScale;
      leftArmX = THREE.MathUtils.lerp(-1.55, -0.95, dropEase) + Math.sin(elapsedSec * 42) * 0.22 * tremorScale;
      rightArmX = THREE.MathUtils.lerp(-1.45, -0.88, dropEase) + Math.cos(elapsedSec * 42) * 0.22 * tremorScale;
      leftArmZ = THREE.MathUtils.lerp(-0.62, -0.42 - shockPulse * 0.22, dropEase);
      rightArmZ = THREE.MathUtils.lerp(0.62, 0.42 + shockPulse * 0.22, dropEase);
      leftLegX = THREE.MathUtils.lerp(leftLegX, -0.16, dropEase);
      rightLegX = THREE.MathUtils.lerp(rightLegX, -0.16, dropEase);
      leftLegZ = THREE.MathUtils.lerp(leftLegZ, -0.18, dropEase);
      rightLegZ = THREE.MathUtils.lerp(rightLegZ, 0.18, dropEase);
    }

    // Water hit: ALWAYS float slightly on initial impact, then whip out flat on the floor with hands & legs spread wide
    // (Skipped on Stage 1 when a 2-stage spell still has a Stage 2 attack coming; triggers on the final Water attack!)
    const isWaterWipeout = reaction.element === 'WATER' && !reaction.skipWipeout;
    if (isWaterWipeout) {
      let wTrack = waterHitStartByRig.get(rig);
      if (!wTrack || wTrack.seq !== reaction.seq) {
        wTrack = { seq: reaction.seq, startSec: elapsedSec };
        waterHitStartByRig.set(rig, wTrack);
      }
      const waterElapsed = Math.max(0, elapsedSec - wTrack.startSec);

      const liftT = Math.min(1, waterElapsed / 0.12);
      const liftEase = 1 - Math.pow(1 - liftT, 3);
      const dropT = Math.max(0, Math.min(1, (waterElapsed - 0.32) / 0.22));
      const floatHang = liftEase * (1 - dropT * dropT);
      const waterHoverH = 0.52 * boost + Math.sin(elapsedSec * 24) * 0.04;

      const whipT = Math.max(0, Math.min(1, (waterElapsed - 0.3) / 0.22));
      const whipEase =
        whipT < 0.5 ? 2 * whipT * whipT : 1 - Math.pow(-2 * whipT + 2, 2) / 2;
      const slamBounce =
        whipT > 0.84 && whipT < 1.0
          ? Math.sin(((whipT - 0.84) / 0.16) * Math.PI) * 0.06
          : 0;
      const settleTremble = Math.max(0, 1 - Math.max(0, waterElapsed - 0.95) / 0.65);

      // Float up smoothly while getting hit, then slam cleanly down to ground on whip-out and stay flat until next round
      posY = ARENA_3D_GROUND_Y + waterHoverH * floatHang;
      posX = THREE.MathUtils.lerp(posX, rig.baseX - rig.facingDir * 0.52 * boost, whipEase);
      rig.bodyGroup.position.y = THREE.MathUtils.lerp(
        rig.bodyGroup.position.y,
        0.44 + slamBounce,
        whipEase,
      );

      // Lean back slightly while floating, then whip flat onto their back with arms & legs splayed wide
      const floatTilt = THREE.MathUtils.lerp(tiltBackX, -0.42, liftEase);
      tiltBackX = THREE.MathUtils.lerp(floatTilt, -1.52, whipEase);
      rotY = THREE.MathUtils.lerp(rotY, 0, whipEase);
      swayZ = THREE.MathUtils.lerp(
        swayZ + Math.sin(elapsedSec * 18) * 0.12 * liftEase,
        Math.sin(elapsedSec * 42) * 0.025 * settleTremble + Math.sin(elapsedSec * 2.6) * 0.012,
        whipEase,
      );

      leftArmX = THREE.MathUtils.lerp(THREE.MathUtils.lerp(leftArmX, -0.85, liftEase), 0.08, whipEase);
      rightArmX = THREE.MathUtils.lerp(THREE.MathUtils.lerp(rightArmX, -0.85, liftEase), 0.08, whipEase);
      leftArmZ = THREE.MathUtils.lerp(THREE.MathUtils.lerp(leftArmZ, -0.78, liftEase), -1.42, whipEase);
      rightArmZ = THREE.MathUtils.lerp(THREE.MathUtils.lerp(rightArmZ, 0.78, liftEase), 1.42, whipEase);

      leftLegX = THREE.MathUtils.lerp(THREE.MathUtils.lerp(leftLegX, -0.06, liftEase), -0.18, whipEase);
      rightLegX = THREE.MathUtils.lerp(THREE.MathUtils.lerp(rightLegX, -0.06, liftEase), -0.18, whipEase);
      leftLegZ = THREE.MathUtils.lerp(THREE.MathUtils.lerp(leftLegZ, -0.32, liftEase), -0.78, whipEase);
      rightLegZ = THREE.MathUtils.lerp(THREE.MathUtils.lerp(rightLegZ, 0.32, liftEase), 0.78, whipEase);
      legScaleY = THREE.MathUtils.lerp(THREE.MathUtils.lerp(legScaleY, 1.12, liftEase), 1.38, whipEase);
    } else {
      waterHitStartByRig.delete(rig);
    }
  } else if (isCasting) {
    waterHitStartByRig.delete(rig);
    // Heroic conjuration stance: hops slightly and thrusts arcane staff forward!
    rig.bodyGroup.position.y = 0.12 + Math.abs(Math.sin(elapsedSec * 7.5)) * 0.16;
    tiltBackX = 0.14;
    leftArmX = -1.25 + Math.sin(elapsedSec * 9.0) * 0.18;
    rightArmX = -1.48;
    crystalPulse = 2.6 + Math.sin(elapsedSec * 14.0) * 0.65;
  } else if (hasBurning) {
    waterHitStartByRig.delete(rig);
    swayZ = Math.sin(elapsedSec * 12) * 0.08;
  } else if (hasSoaked) {
    waterHitStartByRig.delete(rig);
    rig.bodyGroup.position.x = Math.sin(elapsedSec * 28) * 0.03;
  } else {
    waterHitStartByRig.delete(rig);
  }

  rig.root.position.set(posX, posY, 0);
  rig.bodyGroup.rotation.set(tiltBackX, rotY, swayZ);
  rig.leftArmPivot.rotation.set(leftArmX, 0, leftArmZ);
  rig.rightArmPivot.rotation.set(rightArmX, 0, rightArmZ);
  rig.leftLegPivot.rotation.set(leftLegX, 0, leftLegZ);
  rig.rightLegPivot.rotation.set(rightLegX, 0, rightLegZ);
  rig.leftLegPivot.scale.set(1, legScaleY, 1);
  rig.rightLegPivot.scale.set(1, legScaleY, 1);

  // Spinning luminous staff crystal
  rig.staffCrystal.rotation.y = elapsedSec * (isCasting ? 5.2 : 1.8);
  rig.staffCrystal.rotation.x = elapsedSec * 1.1;
  rig.crystalMat.emissiveIntensity = crystalPulse;

  // Hit / KO / status emissive & damp cloth feedback on robe and mantle/cape
  if (typeof rig.robeMat.userData.baseColorHex !== 'number') {
    rig.robeMat.userData.baseColorHex = rig.robeMat.color.getHex();
    rig.robeMat.userData.baseRoughness = rig.robeMat.roughness;
    rig.robeMat.userData.baseEnvIntensity = rig.robeMat.envMapIntensity ?? 1.0;
  }
  if (typeof rig.trimMat.userData.baseColorHex !== 'number') {
    rig.trimMat.userData.baseColorHex = rig.trimMat.color.getHex();
    rig.trimMat.userData.baseRoughness = rig.trimMat.roughness;
    rig.trimMat.userData.baseEnvIntensity = rig.trimMat.envMapIntensity ?? 1.0;
  }
  const baseRobeHex = rig.robeMat.userData.baseColorHex as number;
  const baseTrimHex = rig.trimMat.userData.baseColorHex as number;
  const isDampTarget =
    hasSoaked ||
    reaction.element === 'WATER' ||
    (reaction.kind === 'ko' && (dampLevelByRig.get(rig)?.level ?? 0) > 0.1);
  let dampTracker = dampLevelByRig.get(rig);
  if (isDampTarget) {
    if (!dampTracker) {
      dampTracker = { level: 0, startSec: elapsedSec };
      dampLevelByRig.set(rig, dampTracker);
    }
    const dampAge = Math.max(0, elapsedSec - dampTracker.startSec);
    dampTracker.level = Math.min(1, dampAge / 0.24);
  } else {
    dampLevelByRig.delete(rig);
    dampTracker = undefined;
  }
  const dampAmt = dampTracker?.level ?? 0;

  // Persistent charred/blackened robe state after a Fire hit (lasts until the next round / KO reset)
  const isCharTarget =
    hasBurning ||
    (reaction.kind !== 'idle' && reaction.kind !== 'victory' && reaction.element === 'FIRE') ||
    (reaction.kind === 'ko' && (charLevelByRig.get(rig)?.level ?? 0) > 0.1);
  let charTracker = charLevelByRig.get(rig);
  if (isCharTarget) {
    if (!charTracker) {
      charTracker = { level: 0, startSec: elapsedSec };
      charLevelByRig.set(rig, charTracker);
    }
    const charAge = Math.max(0, elapsedSec - charTracker.startSec);
    charTracker.level = Math.min(1, charAge / 0.28);
  } else {
    charLevelByRig.delete(rig);
    charTracker = undefined;
  }
  const charAmt = charTracker?.level ?? 0;

  const isWhirlShadowFlash =
    isHitReaction && reaction.form === 'whirl' && hitElapsed < 0.2;

  // Explicit true-red damage flash on diffuse albedo so blue wizards flash crisp RED instead of pink/magenta
  // and Water hits flash RED on initial impact instead of turning neon blue
  const isDamageRedFlash =
    reaction.kind !== 'ko' &&
    reaction.kind !== 'victory' &&
    ((isHit && reaction.kind !== 'burn-flail') ||
      (isHitReaction &&
        hitElapsed < 0.34 &&
        reaction.element !== 'LIGHTNING' &&
        !(reaction.element === 'WATER' && hitElapsed > 0.22)));

  if (isWhirlShadowFlash) {
    rig.robeMat.color.set('#08070d');
    rig.robeMat.emissive.set('#140d21');
    rig.robeMat.emissiveIntensity = 0.28;
  } else {
    // Compute base diffuse color (damp darkened OR charred/blackened OR original)
    _dampBaseColor.setHex(baseRobeHex);
    if (charAmt > 0.02) {
      _dampBaseColor.multiplyScalar(1 - charAmt * 0.56);
      _dampBaseColor.lerp(_charSootColor, charAmt * 0.48);
    } else if (dampAmt > 0.02) {
      _dampBaseColor.multiplyScalar(1 - dampAmt * 0.42);
      _dampBaseColor.lerp(_dampWetColor, dampAmt * 0.14);
    }
    if (isDamageRedFlash) {
      _dampBaseColor.lerp(_hitRedColor, 0.78);
    }
    rig.robeMat.color.copy(_dampBaseColor);

    _dampBaseColor.setHex(baseTrimHex);
    if (charAmt > 0.02) {
      _dampBaseColor.multiplyScalar(1 - charAmt * 0.56);
      _dampBaseColor.lerp(_charSootColor, charAmt * 0.44);
    } else if (dampAmt > 0.02) {
      _dampBaseColor.multiplyScalar(1 - dampAmt * 0.42);
      _dampBaseColor.lerp(_dampWetColor, dampAmt * 0.12);
    }
    if (isDamageRedFlash) {
      _dampBaseColor.lerp(_hitRedColor, 0.78);
    }
    rig.trimMat.color.copy(_dampBaseColor);

    if (charAmt > 0.02) {
      rig.robeMat.roughness = THREE.MathUtils.lerp(
        rig.robeMat.userData.baseRoughness as number,
        0.96,
        charAmt,
      );
      rig.robeMat.envMapIntensity = THREE.MathUtils.lerp(
        rig.robeMat.userData.baseEnvIntensity as number,
        0.45,
        charAmt,
      );
      rig.trimMat.roughness = THREE.MathUtils.lerp(
        rig.trimMat.userData.baseRoughness as number,
        0.94,
        charAmt,
      );
      rig.trimMat.envMapIntensity = THREE.MathUtils.lerp(
        rig.trimMat.userData.baseEnvIntensity as number,
        0.48,
        charAmt,
      );
    } else if (dampAmt > 0.02) {
      rig.robeMat.roughness = THREE.MathUtils.lerp(
        rig.robeMat.userData.baseRoughness as number,
        0.22,
        dampAmt,
      );
      rig.robeMat.envMapIntensity = THREE.MathUtils.lerp(
        rig.robeMat.userData.baseEnvIntensity as number,
        1.75,
        dampAmt,
      );
      rig.trimMat.roughness = THREE.MathUtils.lerp(
        rig.trimMat.userData.baseRoughness as number,
        0.24,
        dampAmt,
      );
      rig.trimMat.envMapIntensity = THREE.MathUtils.lerp(
        rig.trimMat.userData.baseEnvIntensity as number,
        1.65,
        dampAmt,
      );
    } else {
      rig.robeMat.roughness = rig.robeMat.userData.baseRoughness as number;
      rig.robeMat.envMapIntensity = rig.robeMat.userData.baseEnvIntensity as number;
      rig.trimMat.roughness = rig.trimMat.userData.baseRoughness as number;
      rig.trimMat.envMapIntensity = rig.trimMat.userData.baseEnvIntensity as number;
    }

    if (reaction.kind === 'ko') {
      rig.robeMat.emissive.set('#450a0a');
      rig.robeMat.emissiveIntensity = 0.35;
    } else if (reaction.kind === 'victory') {
      rig.robeMat.emissive.set('#facc15');
      rig.robeMat.emissiveIntensity = 0.22 + Math.sin(elapsedSec * 6.5) * 0.1;
    } else if (isDamageRedFlash) {
      // Pure crimson hit flash with matching diffuse override so neither blue nor red robes turn pink/blue
      rig.robeMat.emissive.set('#dc2626');
      rig.robeMat.emissiveIntensity = 0.42;
    } else if (isHitReaction && reaction.element === 'LIGHTNING') {
      // Restrained vivid violet electric arc flash so red robes don't wash out into bright pink
      const joltPeak = hitElapsed < 0.65 || Math.sin(elapsedSec * 7.4 + (rig.facingDir > 0 ? 0 : 1.7)) > 0.68;
      const shockBlink = Math.sin(elapsedSec * 52) > 0;
      rig.robeMat.emissive.set(joltPeak && shockBlink ? '#e9d5ff' : joltPeak ? '#9333ea' : '#6b21a8');
      rig.robeMat.emissiveIntensity = joltPeak ? (shockBlink ? 0.56 : 0.38) : 0.22 + Math.sin(elapsedSec * 20) * 0.08;
    } else if (hasBurning || charAmt > 0.02) {
      // Subtle smoldering ember glow flickering on charred robes
      rig.robeMat.emissive.set('#ea580c');
      rig.robeMat.emissiveIntensity = (0.14 + Math.sin(elapsedSec * 12) * 0.08) * Math.max(charAmt, hasBurning ? 1 : 0);
    } else {
      // Keep damp robes realistically wet & dark without flooding them with neon blue emissive
      rig.robeMat.emissive.set('#000000');
      rig.robeMat.emissiveIntensity = 0;
    }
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

  // Ground water puddles, damp floor stain, ripples & dripping droplets from soaked clothes
  const isWipedOutFlat =
    (reaction.element === 'WATER' && !reaction.skipWipeout) ||
    (reaction.kind === 'ko' && dampAmt > 0.1);
  if (dampAmt > 0.02) {
    const grow = 0.35 + dampAmt * 0.65;
    rig.dampFloorGroup.visible = true;
    rig.dampFloorGroup.position.set(
      0,
      0.024 - (posY - ARENA_3D_GROUND_Y),
      isWipedOutFlat ? -0.32 : 0,
    );
    rig.dampFloorGroup.scale.setScalar(grow);
    rig.dampStainMat.opacity = 0.48 * dampAmt;
    rig.dampPuddleMat.opacity = 0.78 * dampAmt;
    rig.dampPuddleMat.emissiveIntensity = 0.3 + Math.sin(elapsedSec * 4.2) * 0.08;
    rig.dampDropMat.opacity = 0.88 * dampAmt;

    for (let i = 0; i < rig.dampRippleRings.length; i++) {
      const cyc = (elapsedSec * 0.72 + i * 0.5) % 1;
      const ring = rig.dampRippleRings[i];
      const rMat = rig.dampRippleMats[i];
      ring.scale.setScalar(0.45 + cyc * 1.95);
      rMat.opacity = (1 - cyc) * 0.68 * dampAmt;
    }

    const puddleDropCount = rig.dampPuddleDrops.count;
    for (let i = 0; i < puddleDropCount; i++) {
      const cyc = (elapsedSec * (1.25 + (i % 3) * 0.25) + i / puddleDropCount) % 1;
      const ang = i * 2.39996 + Math.floor(elapsedSec + i) * 0.05;
      const rad = 0.35 + (i % 4) * 0.32 + cyc * 0.25;
      const arcY = Math.sin(cyc * Math.PI) * (0.18 + (i % 3) * 0.08);
      _dampDummy.position.set(Math.cos(ang) * rad, 0.03 + arcY, -0.2 + Math.sin(ang) * rad);
      _dampDummy.rotation.set(0, ang, 0);
      _dampDummy.scale.setScalar((0.65 + (i % 3) * 0.25) * (1 - cyc * 0.45) * dampAmt);
      _dampDummy.updateMatrix();
      rig.dampPuddleDrops.setMatrixAt(i, _dampDummy.matrix);
    }
    rig.dampPuddleDrops.instanceMatrix.needsUpdate = true;

    rig.dampClothesDrops.visible = true;
    const clothesDropCount = rig.dampClothesDrops.count;
    for (let i = 0; i < clothesDropCount; i++) {
      const cyc = (elapsedSec * (1.35 + (i % 4) * 0.22) + i / clothesDropCount) % 1;
      const ang = i * 1.93;
      const spread = 0.36 + (i % 3) * 0.18;
      const startY = 0.55 + (i % 4) * 0.36;
      const fallY = startY * (1 - cyc * cyc);
      _dampDummy.position.set(Math.cos(ang) * spread, Math.max(0.04, fallY), Math.sin(ang) * spread);
      _dampDummy.rotation.set(0, ang, 0);
      _dampDummy.scale.setScalar((0.72 + (i % 3) * 0.22) * (1 - cyc * 0.3) * dampAmt);
      _dampDummy.updateMatrix();
      rig.dampClothesDrops.setMatrixAt(i, _dampDummy.matrix);
    }
    rig.dampClothesDrops.instanceMatrix.needsUpdate = true;
  } else {
    rig.dampFloorGroup.visible = false;
    rig.dampClothesDrops.visible = false;
  }

  // Persistent Ambient Purple Electricity Aura & Crackling Sparks around Lightning-shocked wizard
  const isElectricAuraActive =
    reaction.kind !== 'ko' &&
    reaction.kind !== 'victory' &&
    reaction.kind !== 'idle' &&
    reaction.element === 'LIGHTNING';
  rig.electricAuraGroup.visible = isElectricAuraActive;
  if (isElectricAuraActive) {
    const joltSurge = hitElapsed < 0.65 || Math.sin(elapsedSec * 7.4 + (rig.facingDir > 0 ? 0 : 1.7)) > 0.68;
    const activeFrame = Math.floor(elapsedSec * (joltSurge ? 22 : 13)) % rig.electricBoltFrames.length;
    for (let f = 0; f < rig.electricBoltFrames.length; f++) {
      rig.electricBoltFrames[f].visible = f === activeFrame;
    }
    const flicker = Math.sin(elapsedSec * 46) > -0.75 ? 1 : 0.35;
    rig.electricCoreMat.opacity = (joltSurge ? 0.96 : 0.78) * flicker;
    rig.electricGlowMat.opacity = (joltSurge ? 0.84 : 0.62) * flicker;
    rig.electricSparkMat.opacity = (joltSurge ? 0.96 : 0.8) * flicker;
    rig.electricAuraGroup.rotation.y = Math.floor(elapsedSec * 10) * 0.45 * rig.facingDir;

    const sparkCount = rig.electricSparks.count;
    for (let i = 0; i < sparkCount; i++) {
      const cyc = (elapsedSec * (1.8 + (i % 3) * 0.45) + i / sparkCount) % 1;
      const ang = i * 2.399 + Math.floor(elapsedSec * 12) * 0.25;
      const rad = 0.45 + (i % 4) * 0.16 + Math.sin(cyc * Math.PI) * 0.22;
      const yPos = 0.15 + ((i * 0.31 + cyc * 1.1) % 1.85);
      const blink = Math.sin(elapsedSec * 42 + i * 2.1) > -0.35 ? 1 : 0.01;
      _dampDummy.position.set(Math.cos(ang) * rad, yPos, Math.sin(ang) * rad);
      _dampDummy.rotation.set(elapsedSec * 12 + i, ang, i * 0.7);
      _dampDummy.scale.setScalar((0.7 + (i % 3) * 0.26) * blink * (joltSurge ? 1.25 : 0.95));
      _dampDummy.updateMatrix();
      rig.electricSparks.setMatrixAt(i, _dampDummy.matrix);
    }
    rig.electricSparks.instanceMatrix.needsUpdate = true;
  }

  // Persistent Ambient Flames & Rising Embers around burning/charred wizard until next round
  const isFireAuraActive =
    reaction.kind !== 'ko' &&
    reaction.kind !== 'victory' &&
    (hasBurning || (reaction.kind !== 'idle' && reaction.element === 'FIRE'));
  rig.fireAuraGroup.visible = isFireAuraActive;
  if (isFireAuraActive) {
    const activeFireFrame = Math.floor(elapsedSec * 14) % rig.fireFlameFrames.length;
    for (let f = 0; f < rig.fireFlameFrames.length; f++) {
      rig.fireFlameFrames[f].visible = f === activeFireFrame;
    }
    const flicker = 0.88 + Math.sin(elapsedSec * 28) * 0.12;
    rig.fireCoreMat.opacity = 0.96 * flicker;
    rig.fireMidMat.opacity = 0.92 * flicker;
    rig.fireEdgeMat.opacity = 0.86 * flicker;
    rig.fireEmberMat.opacity = 0.92 * flicker;
    rig.fireAuraGroup.rotation.y = Math.sin(elapsedSec * 6.0) * 0.22;

    const emberCount = rig.fireEmbers.count;
    for (let i = 0; i < emberCount; i++) {
      const cyc = (elapsedSec * (0.95 + (i % 3) * 0.32) + i / emberCount) % 1;
      const ang = i * 2.399 + elapsedSec * 1.4;
      const rad = 0.34 + (i % 4) * 0.13 + Math.sin(cyc * Math.PI) * 0.16;
      const yPos = 0.2 + cyc * 2.35;
      _dampDummy.position.set(Math.cos(ang) * rad, yPos, Math.sin(ang) * rad);
      _dampDummy.rotation.set(elapsedSec * 5 + i, ang, i * 0.7);
      _dampDummy.scale.setScalar((0.85 - cyc * 0.52) * (0.78 + (i % 3) * 0.2));
      _dampDummy.updateMatrix();
      rig.fireEmbers.setMatrixAt(i, _dampDummy.matrix);
    }
    rig.fireEmbers.instanceMatrix.needsUpdate = true;
  }

  // Ground status aura ring
  const anyStatus = hasBurning || hasSoaked || hasWind || hasBleed || isElectricAuraActive || isFireAuraActive;
  rig.statusRingMesh.visible = anyStatus;
  if (anyStatus) {
    const col = isElectricAuraActive
      ? '#a855f7'
      : hasBurning
        ? '#f97316'
        : hasSoaked
          ? '#38bdf8'
          : hasWind
            ? '#06b6d4'
            : '#dc2626';
    rig.statusRingMesh.position.set(
      0,
      0.04 - (posY - ARENA_3D_GROUND_Y),
      isWipedOutFlat ? -0.45 : 0,
    );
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

  // Sunny Clear-Day Sky & Horizon Fog (crossfades smoothly into Night / Crimson / Cobalt)
  const bgColor = new THREE.Color('#cce7fb');
  const fogInstance = new THREE.Fog('#cce7fb', 58, 138);
  scene.background = bgColor;
  scene.fog = fogInstance;

  // Harmonious Sky Dome with Smooth Dusk-Amber / Night / Crimson / Cobalt Crossfade + 3D Sun/Moon & Twinkling Stars
  const skyDayTex = trackTex(createPixelSkyDomeTexture('day'));
  const skyNightTex = trackTex(createPixelSkyDomeTexture('night'));
  const skyRedTex = trackTex(createPixelSkyDomeTexture('crimson'));
  const skyBlueTex = trackTex(createPixelSkyDomeTexture('cobalt'));
  const skySunDir = new THREE.Vector3(0.42, 0.43, -0.79).normalize();
  const skyMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        tDay: { value: skyDayTex },
        tNight: { value: skyNightTex },
        tCrimson: { value: skyRedTex },
        tCobalt: { value: skyBlueTex },
        uNightMix: { value: 0.0 },
        uRedMix: { value: 0.0 },
        uBlueMix: { value: 0.0 },
        uTime: { value: 0.0 },
        uSunDir: { value: skySunDir },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vDir;
        void main() {
          vUv = uv;
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDay;
        uniform sampler2D tNight;
        uniform sampler2D tCrimson;
        uniform sampler2D tCobalt;
        uniform float uNightMix;
        uniform float uRedMix;
        uniform float uBlueMix;
        uniform float uTime;
        uniform vec3 uSunDir;
        varying vec2 vUv;
        varying vec3 vDir;

        float skyHash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        void main() {
          vec3 colDay = texture2D(tDay, vUv).rgb;
          vec3 colNight = texture2D(tNight, vUv).rgb;
          vec3 colRed = texture2D(tCrimson, vUv).rgb;
          vec3 colBlue = texture2D(tCobalt, vUv).rgb;

          vec3 baseAmbient = mix(colDay, colNight, uNightMix);
          // At night, keep cast skies moody & deep instead of blindingly bright
          vec3 castRed = mix(colRed, colRed * vec3(0.45, 0.34, 0.42), uNightMix);
          vec3 castBlue = mix(colBlue, colBlue * vec3(0.38, 0.42, 0.58), uNightMix);

          float sumMix = clamp(uRedMix + uBlueMix, 0.0, 1.0);
          float baseW = max(0.0, 1.0 - sumMix);
          vec3 baseSky = baseAmbient * baseW + castRed * uRedMix + castBlue * uBlueMix;

          // Theme-harmonized sun/moon core, atmospheric corona, and horizon haze
          vec3 dayCore = vec3(1.0, 0.99, 0.90);
          vec3 nightCore = vec3(0.92, 0.96, 1.0);
          vec3 dayCorona = vec3(1.0, 0.93, 0.72);
          vec3 nightCorona = vec3(0.38, 0.52, 0.82);
          vec3 dayHaze = vec3(0.86, 0.94, 1.0);
          vec3 nightHaze = vec3(0.18, 0.27, 0.46);

          vec3 sunCore = mix(dayCore, nightCore, uNightMix) * baseW
            + vec3(1.0, 0.95, 0.88) * uRedMix
            + vec3(0.95, 0.98, 1.0) * uBlueMix;
          vec3 sunCorona = mix(dayCorona, nightCorona, uNightMix) * baseW
            + vec3(0.96, 0.67, 0.52) * uRedMix * mix(1.0, 0.52, uNightMix)
            + vec3(0.72, 0.86, 0.97) * uBlueMix * mix(1.0, 0.52, uNightMix);
          vec3 sunHaze = mix(dayHaze, nightHaze, uNightMix) * baseW
            + vec3(0.91, 0.64, 0.56) * uRedMix * mix(1.0, 0.45, uNightMix)
            + vec3(0.55, 0.72, 0.90) * uBlueMix * mix(1.0, 0.45, uNightMix);

          vec3 dir = normalize(vDir);
          float sunDot = max(0.0, dot(dir, normalize(uSunDir)));

          // Broad atmospheric scatter melting the sun/moon naturally into surrounding sky
          float wideGlow = pow(sunDot, mix(5.0, 9.0, uNightMix)) * mix(0.36, 0.22, uNightMix);
          float midHalo = pow(sunDot, mix(28.0, 36.0, uNightMix)) * mix(0.48, 0.34, uNightMix);
          float innerCorona = smoothstep(0.986, 0.9958, sunDot) * mix(0.62, 0.48, uNightMix);
          float sunDisc = smoothstep(0.9960, 0.9974, sunDot);
          // Subtle crescent shadow carve when night moon is active
          vec3 moonShadowDir = normalize(uSunDir + vec3(0.026, 0.018, 0.0));
          float crescentCut = smoothstep(0.9964, 0.9978, dot(dir, moonShadowDir)) * uNightMix * baseW;

          float horizonBand = pow(1.0 - clamp(abs(dir.y), 0.0, 1.0), 3.6);
          float horizonSunWash = horizonBand * pow(sunDot, 2.2) * mix(0.28, 0.14, uNightMix);

          vec3 col = baseSky;
          col = mix(col, sunHaze, clamp(horizonSunWash, 0.0, 0.42));

          // Crisp twinkling starfield across the upper night dome
          if (uNightMix > 0.01 && dir.y > 0.06) {
            vec2 starUv = vec2(atan(dir.z, dir.x) * 26.0, asin(clamp(dir.y, -1.0, 1.0)) * 52.0);
            vec2 cell = floor(starUv);
            vec2 f = fract(starUv) - 0.5;
            float r = skyHash(cell);
            if (r > 0.962) {
              vec2 jitter = (vec2(skyHash(cell + 17.1), skyHash(cell + 41.7)) - 0.5) * 0.55;
              float dist = length(f - jitter);
              float starShape = smoothstep(0.26, 0.05, dist);
              float twinkle = 0.62 + 0.38 * sin(uTime * (1.8 + r * 3.5) + r * 62.83);
              float heightFade = smoothstep(0.06, 0.28, dir.y);
              vec3 starTint = r > 0.986 ? vec3(1.0, 0.93, 0.78) : vec3(0.84, 0.92, 1.0);
              col += starTint * starShape * twinkle * heightFade * uNightMix * (1.0 - sunDisc) * 0.92;
            }
          }

          col = mix(col, sunCorona, clamp(wideGlow + midHalo, 0.0, 0.78));
          col = mix(col, mix(sunCorona, sunCore, 0.65), innerCorona);
          col = mix(col, sunCore, sunDisc * (1.0 - crescentCut * 0.86));

          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    }),
  );
  const skyDome = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(96, 32, 20)), skyMat);
  skyDome.renderOrder = -10;
  group.add(skyDome);

  // Mandatory procedural RoomEnvironment for crisp metallic highlights on every device
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTexture;
  pmrem.dispose();

  // Balanced Sunny Daylight 3-Point Lighting Rig (smoothly transitions to cool moonlight + runway lamps at night)
  const hemiLight = new THREE.HemisphereLight('#cde6ff', '#a8967a', 0.98);
  hemiLight.position.set(0, 26, 0);
  group.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fff5d6', 1.48);
  keyLight.position.set(10, 19, 13);
  if (!isSoftwareGl) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 44;
    keyLight.shadow.camera.left = -15;
    keyLight.shadow.camera.right = 15;
    keyLight.shadow.camera.top = 10;
    keyLight.shadow.camera.bottom = -10;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
  }
  group.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#b5d8ff', 0.54);
  rimLight.position.set(-11, 11, -15);
  group.add(rimLight);

  // Max anisotropic filtering for rock-steady repeating stone/brick/roof textures across camera angles
  const maxAniso = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const stabilizeTex = <T extends THREE.Texture>(tex: T): T => {
    tex.anisotropy = maxAniso;
    return trackTex(tex);
  };

  // Extended outdoor warm travertine pixel-stone courtyard floor (184 x 136)
  const groundTex = stabilizeTex(createGroundStoneTexture());
  const groundMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  const groundMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(184, 136)), groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.y = ARENA_3D_GROUND_Y;
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  // Central Carved Duel Runway Stone Strip (y = GROUND_Y + 0.015 with polygonOffset to avoid Z-fighting)
  const runwayTex = stabilizeTex(createRunwayStripTexture());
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
  const runwayMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(21.8, 4.8)), runwayMat);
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
  const pillarBrickTex = stabilizeTex(
    createStoneBrickTexture(
      '#c8b89d',
      '#b8a589',
      '#a69276',
      '#7d6e5a',
      '#ded2bc',
      1.2,
      2.0,
    ),
  );
  const brickPillarMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: pillarBrickTex,
      roughness: 0.9,
      metalness: 0.04,
    }),
  );

  const thresholdGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.08, 4.9));
  for (const side of [-1, 1] as const) {
    const thresh = new THREE.Mesh(thresholdGeo, stoneTrimMat);
    thresh.position.set(side * 11.05, ARENA_3D_GROUND_Y + 0.04, 0);
    thresh.receiveShadow = true;
    group.add(thresh);
  }

  // Center Carved Compass & Elemental Clash Medallion at X = 0
  const medTex = trackTex(createClashMedallionTexture());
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
  const p1CircleTex = trackTex(createCastingCircleTexture('#dc2626', '#f87171'));
  const p2CircleTex = trackTex(createCastingCircleTexture('#2563eb', '#60a5fa'));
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
    new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.78,
      metalness: 0.15,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#d49b2a', roughness: 0.3, metalness: 0.76 }),
  );

  const pillarXs = [-9.6, -4.8, 0, 4.8, 9.6];
  const plinthLowGeo = trackGeo(new THREE.BoxGeometry(1.16, 0.22, 1.16));
  const plinthMidGeo = trackGeo(new THREE.BoxGeometry(0.92, 0.2, 0.92));
  const shaftGeo = trackGeo(new THREE.BoxGeometry(0.64, 1.56, 0.64));
  const insetGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.96, 0.72));
  const neckRingGeo = trackGeo(new THREE.BoxGeometry(0.78, 0.12, 0.78));
  const capGeo = trackGeo(new THREE.BoxGeometry(0.94, 0.22, 0.94));
  const finialPyGeo = trackGeo(new THREE.ConeGeometry(0.32, 0.42, 4));
  const bannerPoleGeo = trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.62, 6));
  const bannerClothGeo = trackGeo(new THREE.PlaneGeometry(0.46, 0.96));
  bannerClothGeo.translate(0, -0.48, 0);

  const balustradeGeo = trackGeo(new THREE.BoxGeometry(4.05, 0.34, 0.32));
  const balustradeCapGeo = trackGeo(new THREE.BoxGeometry(4.12, 0.08, 0.42));
  const southCurbGeo = trackGeo(new THREE.BoxGeometry(0.88, 0.26, 0.52));
  const southCapGeo = trackGeo(new THREE.BoxGeometry(0.96, 0.07, 0.58));
  const southRailGeo = trackGeo(new THREE.BoxGeometry(4.02, 0.12, 0.22));

  for (let idx = 0; idx < pillarXs.length; idx++) {
    const px = pillarXs[idx];
    const isCenter = px === 0;
    const isOuter = Math.abs(px) > 6.5;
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

  // ── Night-Ready Environmental Runway Lighting Rig (Lantern Bollards, Pillar Braziers, Curb Lamps, Pools & Point Lights) ──
  const glowAmberTex = trackTex(
    createRadialGlowTexture('rgba(255, 226, 150, 0.95)', 'rgba(255, 166, 62, 0.42)'),
  );
  const glowCrimsonTex = trackTex(
    createRadialGlowTexture('rgba(255, 178, 138, 0.9)', 'rgba(239, 68, 68, 0.36)'),
  );
  const glowCobaltTex = trackTex(
    createRadialGlowTexture('rgba(196, 226, 255, 0.9)', 'rgba(59, 130, 246, 0.36)'),
  );

  const lampIronMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#272326', roughness: 0.56, metalness: 0.68 }),
  );
  const lanternGlassAmberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fde68a',
      emissive: '#f59e0b',
      emissiveIntensity: 0.65,
      roughness: 0.24,
      metalness: 0.08,
    }),
  );
  const lanternGlassCrimsonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fecaca',
      emissive: '#ef4444',
      emissiveIntensity: 0.6,
      roughness: 0.24,
      metalness: 0.08,
    }),
  );
  const lanternGlassCobaltMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#bfdbfe',
      emissive: '#3b82f6',
      emissiveIntensity: 0.6,
      roughness: 0.24,
      metalness: 0.08,
    }),
  );

  const lanternHaloAmberMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: glowAmberTex,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const lanternHaloCrimsonMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: glowCrimsonTex,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const lanternHaloCobaltMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: glowCobaltTex,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );

  const poolAmberMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: glowAmberTex,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  const poolCrimsonMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: glowCrimsonTex,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  const poolCobaltMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: glowCobaltTex,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );

  const bollardBaseGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.12, 0.32));
  const bollardPostGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.44, 0.14));
  const bollardCollarGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.06, 0.24));
  const bollardGlassGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.22, 0.16));
  const bollardRoofGeo = trackGeo(new THREE.ConeGeometry(0.19, 0.14, 4));
  const haloCardGeo = trackGeo(new THREE.PlaneGeometry(1.15, 1.15));
  const poolDecalGeo = trackGeo(new THREE.PlaneGeometry(2.8, 2.5));
  const thresholdLightGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.04, 0.36));
  const markerGemGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.09, 0.12));
  const brazierBowlGeo = trackGeo(new THREE.CylinderGeometry(0.34, 0.18, 0.18, 6));
  const brazierFlameGeo = trackGeo(new THREE.OctahedronGeometry(0.18, 0));
  const curbLampGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.055, 0.14));

  const flickeringFlames: Array<{ mesh: THREE.Mesh; baseY: number; phase: number }> = [];

  // Composite Runway Edge Lantern Bollards flanking BOTH north & south runway sides (z = ±2.52)
  const runwayLampXs = [-10.2, -6.8, -3.4, 0, 3.4, 6.8, 10.2];
  for (let i = 0; i < runwayLampXs.length; i++) {
    const lx = runwayLampXs[i];
    const tint = lx <= -6.0 ? 'crimson' : lx >= 6.0 ? 'cobalt' : 'amber';
    const glassMat =
      tint === 'crimson'
        ? lanternGlassCrimsonMat
        : tint === 'cobalt'
          ? lanternGlassCobaltMat
          : lanternGlassAmberMat;
    const haloMat =
      tint === 'crimson'
        ? lanternHaloCrimsonMat
        : tint === 'cobalt'
          ? lanternHaloCobaltMat
          : lanternHaloAmberMat;
    const poolMat =
      tint === 'crimson' ? poolCrimsonMat : tint === 'cobalt' ? poolCobaltMat : poolAmberMat;

    for (const sideZ of [-1, 1] as const) {
      const lz = sideZ * 2.52;
      const bollard = new THREE.Group();
      bollard.position.set(lx, ARENA_3D_GROUND_Y, lz);

      const bBase = new THREE.Mesh(bollardBaseGeo, lampIronMat);
      bBase.position.y = 0.06;
      const bPost = new THREE.Mesh(bollardPostGeo, lampIronMat);
      bPost.position.y = 0.34;
      const bCollar = new THREE.Mesh(bollardCollarGeo, brassMat);
      bCollar.position.y = 0.56;
      const bGlass = new THREE.Mesh(bollardGlassGeo, glassMat);
      bGlass.position.y = 0.7;
      const bTop = new THREE.Mesh(bollardCollarGeo, brassMat);
      bTop.position.y = 0.84;
      const bRoof = new THREE.Mesh(bollardRoofGeo, lampIronMat);
      bRoof.rotation.y = Math.PI / 4;
      bRoof.position.y = 0.94;

      // Crossed additive halo cards around the lamp glass so it gleams from every camera angle
      const hA = new THREE.Mesh(haloCardGeo, haloMat);
      hA.position.y = 0.7;
      const hB = new THREE.Mesh(haloCardGeo, haloMat);
      hB.rotation.y = Math.PI / 2;
      hB.position.y = 0.7;

      bollard.add(bBase, bPost, bCollar, bGlass, bTop, bRoof, hA, hB);
      group.add(bollard);

      // Soft warm ground light pool spilling inward onto the duel runway stones
      const pool = new THREE.Mesh(poolDecalGeo, poolMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(lx, ARENA_3D_GROUND_Y + 0.022, sideZ * 1.92);
      group.add(pool);
    }
  }

  // Recessed runway end-threshold guide strips at X = ±11.05
  for (const sideX of [-1, 1] as const) {
    const tMat = sideX < 0 ? lanternGlassCrimsonMat : lanternGlassCobaltMat;
    for (const tz of [-1.8, -0.6, 0.6, 1.8]) {
      const strip = new THREE.Mesh(thresholdLightGeo, tMat);
      strip.position.set(sideX * 11.05, ARENA_3D_GROUND_Y + 0.09, tz);
      group.add(strip);
    }
  }

  // Glowing corner rune gems atop the 4 low stones framing P1 & P2 casting circles
  for (const wx of [-ARENA_3D_WIZARD_X, ARENA_3D_WIZARD_X]) {
    const gemMat = wx < 0 ? lanternGlassCrimsonMat : lanternGlassCobaltMat;
    for (const dx of [-1.22, 1.22]) {
      for (const dz of [-1.22, 1.22]) {
        const gem = new THREE.Mesh(markerGemGeo, gemMat);
        gem.position.set(wx + dx, ARENA_3D_GROUND_Y + 0.185, dz);
        group.add(gem);
      }
    }
  }

  // North Obelisk Pillar Braziers (elevated flickering flame beacons framing the background lane)
  const brazierHaloGeo = trackGeo(new THREE.PlaneGeometry(1.75, 1.75));
  for (let idx = 0; idx < pillarXs.length; idx++) {
    const px = pillarXs[idx];
    const isCenter = px === 0;
    const isOuter = Math.abs(px) > 6.5;
    const shaftScaleY = isCenter ? 1.42 : isOuter ? 1.12 : 0.98;
    const shaftH = 1.56 * shaftScaleY;
    const topY = ARENA_3D_GROUND_Y + 0.42 + shaftH + 0.34;
    const flameMat = isCenter
      ? lanternGlassAmberMat
      : px < 0
        ? lanternGlassCrimsonMat
        : lanternGlassCobaltMat;
    const haloMat = isCenter
      ? lanternHaloAmberMat
      : px < 0
        ? lanternHaloCrimsonMat
        : lanternHaloCobaltMat;

    const armGeo = trackGeo(new THREE.BoxGeometry(0.1, 0.08, 0.68));
    const bracket = new THREE.Mesh(armGeo, lampIronMat);
    bracket.position.set(px, topY - 0.02, -4.04);
    const bowl = new THREE.Mesh(brazierBowlGeo, lampIronMat);
    bowl.position.set(px, topY + 0.08, -3.72);
    const flame = new THREE.Mesh(brazierFlameGeo, flameMat);
    flame.position.set(px, topY + 0.28, -3.72);
    const fhA = new THREE.Mesh(brazierHaloGeo, haloMat);
    fhA.position.set(px, topY + 0.3, -3.72);
    const fhB = new THREE.Mesh(brazierHaloGeo, haloMat);
    fhB.rotation.y = Math.PI / 2;
    fhB.position.set(px, topY + 0.3, -3.72);
    group.add(bracket, bowl, flame, fhA, fhB);
    flickeringFlames.push({ mesh: flame, baseY: topY + 0.28, phase: idx * 1.45 });

    // South curb low recessed guide lamps (+Z) so side view stays clean and softly lit
    const cLamp = new THREE.Mesh(curbLampGeo, lanternGlassAmberMat);
    cLamp.position.set(px, ARENA_3D_GROUND_Y + 0.34, 4.35);
    group.add(cLamp);
  }

  // Real Three.js PointLight pool illuminating the runway stones, pillars, and both wizards at night (zero shadow maps)
  const runwayPointLights: Array<{
    light: THREE.PointLight;
    baseNightIntensity: number;
    baseDayIntensity: number;
    phase: number;
  }> = [
    {
      light: new THREE.PointLight('#ff9a62', 0, 15, 1.45),
      baseNightIntensity: 3.1,
      baseDayIntensity: 0.0,
      phase: 0.2,
    },
    {
      light: new THREE.PointLight('#ffd078', 0, 19, 1.38),
      baseNightIntensity: 3.8,
      baseDayIntensity: 0.0,
      phase: 1.7,
    },
    {
      light: new THREE.PointLight('#9ec7ff', 0, 15, 1.45),
      baseNightIntensity: 3.1,
      baseDayIntensity: 0.0,
      phase: 3.1,
    },
    {
      light: new THREE.PointLight('#ffb762', 0, 14, 1.5),
      baseNightIntensity: 2.35,
      baseDayIntensity: 0.0,
      phase: 4.4,
    },
    {
      light: new THREE.PointLight('#ffb762', 0, 14, 1.5),
      baseNightIntensity: 2.35,
      baseDayIntensity: 0.0,
      phase: 5.5,
    },
  ];
  runwayPointLights[0].light.position.set(-ARENA_3D_WIZARD_X, ARENA_3D_GROUND_Y + 1.45, 0.35);
  runwayPointLights[1].light.position.set(0, ARENA_3D_GROUND_Y + 1.75, 0.25);
  runwayPointLights[2].light.position.set(ARENA_3D_WIZARD_X, ARENA_3D_GROUND_Y + 1.45, 0.35);
  runwayPointLights[3].light.position.set(-4.8, ARENA_3D_GROUND_Y + 2.35, -3.4);
  runwayPointLights[4].light.position.set(4.8, ARENA_3D_GROUND_Y + 2.35, -3.4);
  for (const pl of runwayPointLights) {
    group.add(pl.light);
  }

  // Grand Arcane Citadel Materials: Crisp Pixel Sandstone Walls (world-proportioned brick UVs per structure),
  // Cool Slate Trim, Shingled Roofs, Stained Glass & Ivy
  const citadelBrickTex = stabilizeTex(
    createStoneBrickTexture(
      '#c7b699',
      '#b6a385',
      '#a38f72',
      '#7b6c58',
      '#dfd3bc',
      1.5,
      2.6,
    ),
  );
  const citadelMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: citadelBrickTex,
      roughness: 0.92,
      metalness: 0.03,
    }),
  );
  const curtainWallBrickTex = stabilizeTex(
    createStoneBrickTexture(
      '#c7b699',
      '#b6a385',
      '#a38f72',
      '#7b6c58',
      '#dfd3bc',
      2.8,
      1.25,
    ),
  );
  const curtainWallMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: curtainWallBrickTex,
      roughness: 0.92,
      metalness: 0.03,
    }),
  );
  const keepWallBrickTex = stabilizeTex(
    createStoneBrickTexture(
      '#c7b699',
      '#b6a385',
      '#a38f72',
      '#7b6c58',
      '#dfd3bc',
      2.2,
      1.8,
    ),
  );
  const keepWallMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: keepWallBrickTex,
      roughness: 0.92,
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
    new THREE.MeshStandardMaterial({
      color: '#613c21',
      roughness: 0.88,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const ironPortcullisMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#242933', roughness: 0.55, metalness: 0.45 }),
  );

  // Shingled Roof Materials (Royal Slate-Blue Keep, Crimson West Wing, Cobalt East Wing)
  const royalRoofTex = stabilizeTex(createRoofTileTexture('#2c4c7e', '#4670ad', '#192f52'));
  const crimsonRoofTex = stabilizeTex(createRoofTileTexture('#9f2a2a', '#c84747', '#611717'));
  const cobaltRoofTex = stabilizeTex(createRoofTileTexture('#204ba0', '#3d72d1', '#122c63'));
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
    new THREE.MeshStandardMaterial({
      color: '#1e2636',
      roughness: 0.9,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const stainedGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: '#d97706',
      emissiveIntensity: 0.55,
      roughness: 0.35,
      metalness: 0.15,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const stainedTealMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0.15,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const lanternGlowMat = trackMat(
    new THREE.MeshBasicMaterial({ color: '#fde047' }),
  );
  const ivyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#3b7349',
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  // Reusable architectural accent geometries (generous depth clearances to eliminate Z-fighting)
  const merlonGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.44, 0.36));
  const slitGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.92, 0.10));
  const slitFrameGeo = trackGeo(new THREE.BoxGeometry(0.48, 1.08, 0.10));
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
      frameF.position.set(0, wy, w / 2 + 0.04);
      const wf = new THREE.Mesh(slitGeo, wMat);
      wf.position.set(0, wy, w / 2 + 0.11);
      const wb = new THREE.Mesh(slitGeo, wMat);
      wb.position.set(0, wy, -(w / 2 + 0.08));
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
  const keepWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.6, 5.5, 2.5)), keepWallMat);
  keepWall.position.set(0, ARENA_3D_GROUND_Y + 2.75, -21.2);
  group.add(keepWall);

  const keepBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.8, 0.88, 2.75)), citadelPlinthMat);
  keepBase.position.set(0, ARENA_3D_GROUND_Y + 0.44, -21.2);
  group.add(keepBase);

  const keepParapet = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.85, 0.48, 2.8)), citadelTrimSlateMat);
  keepParapet.position.set(0, ARENA_3D_GROUND_Y + 5.65, -21.2);
  group.add(keepParapet);

  const keepGoldTrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.9, 0.12, 2.88)), brassMat);
  keepGoldTrim.position.set(0, ARENA_3D_GROUND_Y + 5.38, -21.2);
  group.add(keepGoldTrim);

  for (const mx of [-1.8, -0.9, 0, 0.9, 1.8]) {
    const km = new THREE.Mesh(merlonGeo, citadelWarmStoneMat);
    km.position.set(mx, ARENA_3D_GROUND_Y + 6.1, -20.02);
    group.add(km);
  }

  // Grand Gatehouse Archway + Warm Oak Timber Doors + Wrought-Iron Portcullis + Gold Keystone + Glowing Sconces
  // Distinct Z layers (>= 0.12 spacing) prevent any depth-buffer Z-fighting at courtyard distance
  const gateFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.55, 3.6, 2.76)), citadelTrimSlateMat);
  gateFrame.position.set(0, ARENA_3D_GROUND_Y + 1.8, -21.15);
  const gateDoors = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.88, 3.05, 2.98)), citadelOakMat);
  gateDoors.position.set(0, ARENA_3D_GROUND_Y + 1.52, -21.12);
  const gateKeystone = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 0.48, 0.28)), brassMat);
  gateKeystone.position.set(0, ARENA_3D_GROUND_Y + 3.45, -19.62);
  group.add(gateFrame, gateDoors, gateKeystone);

  // Portcullis iron lattice bars cleanly proud of the oak doors
  const barGeo = trackGeo(new THREE.BoxGeometry(0.09, 1.55, 0.1));
  for (const bx of [-0.6, -0.2, 0.2, 0.6]) {
    const bar = new THREE.Mesh(barGeo, ironPortcullisMat);
    bar.position.set(bx, ARENA_3D_GROUND_Y + 2.25, -19.54);
    group.add(bar);
  }
  const crossBarGeo = trackGeo(new THREE.BoxGeometry(1.85, 0.09, 0.1));
  for (const by of [1.85, 2.45]) {
    const cb = new THREE.Mesh(crossBarGeo, ironPortcullisMat);
    cb.position.set(0, ARENA_3D_GROUND_Y + by, -19.54);
    group.add(cb);
  }
  // Twin Glowing Amber Gatehouse Lanterns in iron cages (clean nested proportions, zero coplanar faces)
  const lanternCageGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.46, 0.26));
  const lanternGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.30, 0.34));
  for (const lx of [-1.56, 1.56]) {
    const cage = new THREE.Mesh(lanternCageGeo, ironPortcullisMat);
    cage.position.set(lx, ARENA_3D_GROUND_Y + 2.45, -19.66);
    const lantern = new THREE.Mesh(lanternGeo, lanternGlowMat);
    lantern.position.set(lx, ARENA_3D_GROUND_Y + 2.45, -19.66);
    group.add(cage, lantern);
  }

  // Sweeping Arched Side Curtain Walls / Aqueduct with Creeping Green Ivy
  // Recessed arches sit cleanly ABOVE the 0.72 base plinth with generous Z clearance (1.68 vs 1.45)
  const sideWallGeo = trackGeo(new THREE.BoxGeometry(7.9, 3.8, 1.45));
  const archCutGeo = trackGeo(new THREE.BoxGeometry(1.26, 1.56, 1.68));
  const ivyPatchGeo = trackGeo(new THREE.BoxGeometry(1.08, 1.42, 0.18));
  for (const side of [-1, 1] as const) {
    const wallGroup = new THREE.Group();
    wallGroup.position.set(side * 8.5, ARENA_3D_GROUND_Y, -19.2);
    wallGroup.rotation.y = side * -0.26;
    const sw = new THREE.Mesh(sideWallGeo, curtainWallMat);
    sw.position.y = 1.9;
    const swBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.95, 0.72, 1.65)), citadelPlinthMat);
    swBase.position.y = 0.36;
    const swTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.0, 0.38, 1.68)), citadelTrimSlateMat);
    swTop.position.y = 3.92;
    wallGroup.add(sw, swBase, swTop);
    for (const ax of [-2.3, 0, 2.3]) {
      const arch = new THREE.Mesh(archCutGeo, windowDarkMat);
      arch.position.set(ax, 1.62, 0);
      const bm = new THREE.Mesh(merlonGeo, citadelWarmStoneMat);
      bm.position.set(ax, 4.32, 0.58);
      wallGroup.add(arch, bm);
    }
    // Organic lush green ivy creeping cleanly above the plinth on the courtyard face
    const ivy1 = new THREE.Mesh(ivyPatchGeo, ivyMat);
    ivy1.position.set(-1.15, 1.52, 0.84);
    const ivy2 = new THREE.Mesh(ivyPatchGeo, ivyMat);
    ivy2.scale.set(0.82, 1.2, 1);
    ivy2.position.set(1.2, 1.66, 0.84);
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

  // Mid-North Flank Bastion Turrets (terminate NW/NE corner walls cleanly without wall-to-wall Z-fighting)
  addDetailedTower(-17.5, -12.8, 2.05, 6.1, {
    spire: true,
    spireHeight: 2.55,
    roofTheme: 'crimson',
  });
  addDetailedTower(17.5, -12.8, 2.05, 6.1, {
    spire: true,
    spireHeight: 2.55,
    roofTheme: 'cobalt',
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
  const westWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.6, 4.1, 5.5)), curtainWallMat);
  westWall.position.set(-19.2, ARENA_3D_GROUND_Y + 2.05, 0);
  const westCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.82, 0.36, 5.56)), citadelTrimSlateMat);
  westCap.position.set(-19.2, ARENA_3D_GROUND_Y + 4.25, 0);
  const westGate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.88, 2.5, 2.1)), citadelOakMat);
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
  const eastWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.6, 4.1, 5.5)), curtainWallMat);
  eastWall.position.set(19.2, ARENA_3D_GROUND_Y + 2.05, 0);
  const eastCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.82, 0.36, 5.56)), citadelTrimSlateMat);
  eastCap.position.set(19.2, ARENA_3D_GROUND_Y + 4.25, 0);
  const eastGate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.88, 2.5, 2.1)), citadelOakMat);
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
  const southKeepWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.9, 5.5, 2.5)), keepWallMat);
  southKeepWall.position.set(0, ARENA_3D_GROUND_Y + 2.75, 27.6);
  group.add(southKeepWall);

  const southKeepBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.1, 0.88, 2.75)), citadelPlinthMat);
  southKeepBase.position.set(0, ARENA_3D_GROUND_Y + 0.44, 27.6);
  group.add(southKeepBase);

  const southKeepParapet = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.15, 0.48, 2.8)), citadelTrimSlateMat);
  southKeepParapet.position.set(0, ARENA_3D_GROUND_Y + 5.65, 27.6);
  group.add(southKeepParapet);

  const southKeepGoldTrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.2, 0.12, 2.88)), brassMat);
  southKeepGoldTrim.position.set(0, ARENA_3D_GROUND_Y + 5.38, 27.6);
  group.add(southKeepGoldTrim);

  for (const mx of [-1.8, -0.9, 0, 0.9, 1.8]) {
    const skm = new THREE.Mesh(merlonGeo, citadelWarmStoneMat);
    skm.position.set(mx, ARENA_3D_GROUND_Y + 6.1, 26.42);
    group.add(skm);
  }

  // South Grand Gatehouse Archway + Warm Oak Doors + Iron Portcullis + Gold Keystone + Twin Lanterns
  const southGateFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.55, 3.6, 2.76)), citadelTrimSlateMat);
  southGateFrame.position.set(0, ARENA_3D_GROUND_Y + 1.8, 27.55);
  const southGateDoors = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.88, 3.05, 2.98)), citadelOakMat);
  southGateDoors.position.set(0, ARENA_3D_GROUND_Y + 1.52, 27.52);
  const southGateKeystone = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 0.48, 0.28)), brassMat);
  southGateKeystone.position.set(0, ARENA_3D_GROUND_Y + 3.45, 26.02);
  group.add(southGateFrame, southGateDoors, southGateKeystone);

  for (const bx of [-0.6, -0.2, 0.2, 0.6]) {
    const sBar = new THREE.Mesh(barGeo, ironPortcullisMat);
    sBar.position.set(bx, ARENA_3D_GROUND_Y + 2.25, 25.94);
    group.add(sBar);
  }
  for (const by of [1.85, 2.45]) {
    const sCb = new THREE.Mesh(crossBarGeo, ironPortcullisMat);
    sCb.position.set(0, ARENA_3D_GROUND_Y + by, 25.94);
    group.add(sCb);
  }
  for (const lx of [-1.56, 1.56]) {
    const sCage = new THREE.Mesh(lanternCageGeo, ironPortcullisMat);
    sCage.position.set(lx, ARENA_3D_GROUND_Y + 2.45, 26.06);
    const sLantern = new THREE.Mesh(lanternGeo, lanternGlowMat);
    sLantern.position.set(lx, ARENA_3D_GROUND_Y + 2.45, 26.06);
    group.add(sCage, sLantern);
  }

  // Sweeping Arched South Side Curtain Walls with Creeping Green Ivy (facing -Z into arena)
  const southSideWallGeo = trackGeo(new THREE.BoxGeometry(8.9, 3.8, 1.45));
  const southSideBaseGeo = trackGeo(new THREE.BoxGeometry(8.95, 0.72, 1.65));
  const southSideTopGeo = trackGeo(new THREE.BoxGeometry(9.0, 0.38, 1.68));
  for (const side of [-1, 1] as const) {
    const wallGroup = new THREE.Group();
    wallGroup.position.set(side * 9.1, ARENA_3D_GROUND_Y, 26.2);
    wallGroup.rotation.y = Math.PI + side * 0.22;
    const sw = new THREE.Mesh(southSideWallGeo, curtainWallMat);
    sw.position.y = 1.9;
    const swBase = new THREE.Mesh(southSideBaseGeo, citadelPlinthMat);
    swBase.position.y = 0.36;
    const swTop = new THREE.Mesh(southSideTopGeo, citadelTrimSlateMat);
    swTop.position.y = 3.92;
    wallGroup.add(sw, swBase, swTop);
    for (const ax of [-2.6, 0, 2.6]) {
      const arch = new THREE.Mesh(archCutGeo, windowDarkMat);
      arch.position.set(ax, 1.62, 0);
      const bm = new THREE.Mesh(merlonGeo, citadelWarmStoneMat);
      bm.position.set(ax, 4.32, 0.58);
      wallGroup.add(arch, bm);
    }
    const ivy1 = new THREE.Mesh(ivyPatchGeo, ivyMat);
    ivy1.position.set(-1.35, 1.52, 0.84);
    const ivy2 = new THREE.Mesh(ivyPatchGeo, ivyMat);
    ivy2.scale.set(0.85, 1.2, 1);
    ivy2.position.set(1.4, 1.66, 0.84);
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

  // Helper to build a crenellated stone curtain wall segment cleanly between any two courtyard towers
  const addPerimeterWallSegment = (x1: number, z1: number, x2: number, z2: number) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.5) return;
    const seg = new THREE.Group();
    seg.position.set((x1 + x2) / 2, ARENA_3D_GROUND_Y, (z1 + z2) / 2);
    seg.rotation.y = Math.atan2(-dz, dx);

    const wBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(len, 3.7, 1.4)), curtainWallMat);
    wBody.position.y = 1.85;
    const wBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(len + 0.08, 0.68, 1.6)), citadelPlinthMat);
    wBase.position.y = 0.34;
    const wCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(len + 0.12, 0.36, 1.64)), citadelTrimSlateMat);
    wCap.position.y = 3.82;
    seg.add(wBody, wBase, wCap);

    const count = Math.max(2, Math.floor(len / 2.5));
    for (let i = 0; i < count; i++) {
      const frac = count === 1 ? 0 : i / (count - 1) - 0.5;
      const ox = frac * Math.max(0.8, len - 2.0);
      // Recessed arch sits cleanly ABOVE the 0.68 plinth (bottom at y=0.80) so it never Z-fights with wBase
      const arch = new THREE.Mesh(archCutGeo, windowDarkMat);
      arch.position.set(ox, 1.58, 0);
      const bm1 = new THREE.Mesh(merlonGeo, citadelWarmStoneMat);
      bm1.position.set(ox, 4.22, 0.54);
      const bm2 = new THREE.Mesh(merlonGeo, citadelWarmStoneMat);
      bm2.position.set(ox, 4.22, -0.54);
      seg.add(arch, bm1, bm2);
    }
    group.add(seg);
  };

  // Close the South-West, South-East, North-West & North-East fortress corners cleanly (each segment tucks into tower cores)
  addPerimeterWallSegment(-19.15, 4.9, -19.02, 14.3);
  addPerimeterWallSegment(19.15, 4.9, 19.02, 14.3);
  addPerimeterWallSegment(-18.6, 16.0, -15.1, 23.7);
  addPerimeterWallSegment(18.6, 16.0, 15.1, 23.7);
  addPerimeterWallSegment(-19.0, -4.9, -17.7, -11.9);
  addPerimeterWallSegment(19.0, -4.9, 17.7, -11.9);
  addPerimeterWallSegment(-16.8, -13.6, -14.1, -16.6);
  addPerimeterWallSegment(16.8, -13.6, 14.1, -16.6);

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
    new THREE.MeshBasicMaterial({ color: '#fbf4e4', transparent: true, opacity: 0.96 }),
  );
  const cloudShadeMat = trackMat(
    new THREE.MeshBasicMaterial({ color: '#a6835c', transparent: true, opacity: 0.94 }),
  );
  // [startX, baseY, z, scale, driftSpeedX, bobPhase]
  const cloudSpecs: Array<[number, number, number, number, number, number]> = [
    // North horizon drifting pixel clouds (strictly behind castle spires, never over the courtyard)
    [-34, 12.2, -32, 1.18, 0.52, 0.4],
    [-21, 11.6, -30, 1.15, 0.64, 1.1],
    [-9, 13.8, -34, 1.32, 0.46, 2.2],
    [4, 12.4, -31, 1.08, 0.58, 3.0],
    [16, 14.0, -30, 1.24, 0.42, 4.1],
    [27, 11.8, -31, 0.98, 0.72, 5.2],
    [38, 13.2, -33, 1.12, 0.5, 0.9],
    [-26, 13.4, -38, 1.06, 0.62, 2.6],
    [2, 14.6, -39, 1.42, 0.36, 3.7],
    [24, 12.8, -37, 1.02, 0.56, 4.9],
    // South horizon drifting pixel clouds (strictly behind South Citadel keep, clear of zoomed-out cameras)
    [-28, 12.6, 36, 1.15, 0.54, 1.5],
    [-10, 13.9, 39, 1.28, 0.44, 2.8],
    [8, 12.5, 37, 1.1, 0.58, 4.2],
    [26, 13.4, 35, 1.2, 0.48, 5.5],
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
  const birdMat = trackMat(new THREE.MeshBasicMaterial({ color: '#201710' }));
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
  const PAL_BG_DAY = new THREE.Color('#cce7fb');
  const PAL_BG_NIGHT = new THREE.Color('#1a2845');
  const PAL_BG_RED = new THREE.Color('#e8a892');
  const PAL_BG_BLUE = new THREE.Color('#8cb2de');

  const PAL_HEMI_SKY_DAY = new THREE.Color('#cde6ff');
  const PAL_HEMI_SKY_NIGHT = new THREE.Color('#5a7db8');
  const PAL_HEMI_SKY_RED = new THREE.Color('#ffb5a7');
  const PAL_HEMI_SKY_BLUE = new THREE.Color('#8ec5ff');

  const PAL_HEMI_GND_DAY = new THREE.Color('#a8967a');
  const PAL_HEMI_GND_NIGHT = new THREE.Color('#1e2438');
  const PAL_HEMI_GND_RED = new THREE.Color('#9e746a');
  const PAL_HEMI_GND_BLUE = new THREE.Color('#7a879e');

  const PAL_KEY_DAY = new THREE.Color('#fff5d6');
  const PAL_KEY_NIGHT = new THREE.Color('#9fc0f2');
  const PAL_KEY_RED = new THREE.Color('#ffd6c2');
  const PAL_KEY_BLUE = new THREE.Color('#d8eaff');

  const PAL_RIM_DAY = new THREE.Color('#b5d8ff');
  const PAL_RIM_NIGHT = new THREE.Color('#6b8fd4');
  const PAL_RIM_RED = new THREE.Color('#ff7b89');
  const PAL_RIM_BLUE = new THREE.Color('#60a5fa');

  // Distinct complementary cloud crest & underside colors so clouds read vividly against EVERY sky
  const PAL_CLOUD_TOP_DAY = new THREE.Color('#fffdf8');
  const PAL_CLOUD_TOP_NIGHT = new THREE.Color('#6d85b3');
  const PAL_CLOUD_TOP_RED = new THREE.Color('#ffe0cf');
  const PAL_CLOUD_TOP_BLUE = new THREE.Color('#e6f2ff');

  const PAL_CLOUD_SHADE_DAY = new THREE.Color('#9ebad9');
  const PAL_CLOUD_SHADE_NIGHT = new THREE.Color('#1b2640');
  const PAL_CLOUD_SHADE_RED = new THREE.Color('#68253c');
  const PAL_CLOUD_SHADE_BLUE = new THREE.Color('#22396b');

  // Adaptive sky-contrast bird silhouettes
  const PAL_BIRD_DAY = new THREE.Color('#1e293b');
  const PAL_BIRD_NIGHT = new THREE.Color('#7c95c2');
  const PAL_BIRD_RED = new THREE.Color('#fef3c7');
  const PAL_BIRD_BLUE = new THREE.Color('#e0f2fe');

  const PAL_LANTERN_DAY = new THREE.Color('#fde047');
  const PAL_LANTERN_NIGHT = new THREE.Color('#fff3b0');

  const tmpBase = new THREE.Color();
  let curNightMix = 0;
  let curRedMix = 0;
  let curBlueMix = 0;

  const blendTriColor = (
    target: THREE.Color,
    cDay: THREE.Color,
    cNight: THREE.Color,
    cRed: THREE.Color,
    cBlue: THREE.Color,
    nightMix: number,
    wBase: number,
    wRed: number,
    wBlue: number,
  ) => {
    tmpBase.copy(cDay).lerp(cNight, nightMix);
    target.setRGB(
      tmpBase.r * wBase + cRed.r * wRed + cBlue.r * wBlue,
      tmpBase.g * wBase + cRed.g * wRed + cBlue.g * wBlue,
      tmpBase.b * wBase + cRed.b * wRed + cBlue.b * wBlue,
    );
  };

  const update = (
    elapsedSec: number,
    dtSec = 0.016,
    skyTheme: ArenaSkyTheme = 'day',
    nightMode = false,
  ) => {
    // Smooth atmospheric crossfade for Day/Night toggle & spell-cast sky swells
    const targetNight = nightMode ? 1 : 0;
    curNightMix = THREE.MathUtils.damp(curNightMix, targetNight, 3.0, dtSec);
    if (curNightMix < 0.002 && targetNight === 0) curNightMix = 0;
    if (curNightMix > 0.998 && targetNight === 1) curNightMix = 1;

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
    const normBase = Math.max(0, 1 - normRed - normBlue);

    skyMat.uniforms.uNightMix.value = curNightMix;
    skyMat.uniforms.uRedMix.value = normRed;
    skyMat.uniforms.uBlueMix.value = normBlue;
    skyMat.uniforms.uTime.value = elapsedSec;

    blendTriColor(
      bgColor,
      PAL_BG_DAY,
      PAL_BG_NIGHT,
      PAL_BG_RED,
      PAL_BG_BLUE,
      curNightMix,
      normBase,
      normRed,
      normBlue,
    );
    fogInstance.color.copy(bgColor);
    blendTriColor(
      hemiLight.color,
      PAL_HEMI_SKY_DAY,
      PAL_HEMI_SKY_NIGHT,
      PAL_HEMI_SKY_RED,
      PAL_HEMI_SKY_BLUE,
      curNightMix,
      normBase,
      normRed,
      normBlue,
    );
    blendTriColor(
      hemiLight.groundColor,
      PAL_HEMI_GND_DAY,
      PAL_HEMI_GND_NIGHT,
      PAL_HEMI_GND_RED,
      PAL_HEMI_GND_BLUE,
      curNightMix,
      normBase,
      normRed,
      normBlue,
    );
    blendTriColor(
      keyLight.color,
      PAL_KEY_DAY,
      PAL_KEY_NIGHT,
      PAL_KEY_RED,
      PAL_KEY_BLUE,
      curNightMix,
      normBase,
      normRed,
      normBlue,
    );
    blendTriColor(
      rimLight.color,
      PAL_RIM_DAY,
      PAL_RIM_NIGHT,
      PAL_RIM_RED,
      PAL_RIM_BLUE,
      curNightMix,
      normBase,
      normRed,
      normBlue,
    );

    // Lower ambient & key light smoothly at night so runway lamps & braziers carve warm pools
    hemiLight.intensity = THREE.MathUtils.lerp(0.96, 0.34, curNightMix);
    keyLight.intensity = THREE.MathUtils.lerp(1.4, 0.56, curNightMix);
    rimLight.intensity =
      THREE.MathUtils.lerp(0.52, 0.34, curNightMix) + (normRed + normBlue) * 0.32;

    // Practical runway lamps, ground light pools, halos, stained glass & casting circles ramp up at night
    const lampPulse = 0.94 + Math.sin(elapsedSec * 5.2) * 0.04 + Math.sin(elapsedSec * 11.7) * 0.02;
    const nightBoost = curNightMix;
    lanternGlassAmberMat.emissiveIntensity = THREE.MathUtils.lerp(0.45, 2.25 * lampPulse, nightBoost);
    lanternGlassCrimsonMat.emissiveIntensity = THREE.MathUtils.lerp(0.42, 2.05 * lampPulse, nightBoost);
    lanternGlassCobaltMat.emissiveIntensity = THREE.MathUtils.lerp(0.42, 2.05 * lampPulse, nightBoost);
    stainedGoldMat.emissiveIntensity = THREE.MathUtils.lerp(0.55, 1.85, nightBoost);
    stainedTealMat.emissiveIntensity = THREE.MathUtils.lerp(0.45, 1.65, nightBoost);
    lanternGlowMat.color.copy(PAL_LANTERN_DAY).lerp(PAL_LANTERN_NIGHT, nightBoost);

    lanternHaloAmberMat.opacity = nightBoost * 0.52 * lampPulse;
    lanternHaloCrimsonMat.opacity = nightBoost * 0.44 * lampPulse;
    lanternHaloCobaltMat.opacity = nightBoost * 0.44 * lampPulse;
    poolAmberMat.opacity = nightBoost * 0.46 * lampPulse;
    poolCrimsonMat.opacity = nightBoost * 0.38 * lampPulse;
    poolCobaltMat.opacity = nightBoost * 0.38 * lampPulse;

    p1PedMat.opacity = THREE.MathUtils.lerp(0.86, 0.98, nightBoost);
    p2PedMat.opacity = THREE.MathUtils.lerp(0.86, 0.98, nightBoost);

    for (const pl of runwayPointLights) {
      const flicker =
        0.92 +
        Math.sin(elapsedSec * 4.8 + pl.phase) * 0.05 +
        Math.cos(elapsedSec * 9.3 + pl.phase * 1.4) * 0.03;
      pl.light.intensity = THREE.MathUtils.lerp(
        pl.baseDayIntensity,
        pl.baseNightIntensity * flicker,
        nightBoost,
      );
    }

    for (const fl of flickeringFlames) {
      const s = 0.88 + Math.sin(elapsedSec * 7.6 + fl.phase) * 0.16;
      fl.mesh.scale.set(0.95, s * (1 + nightBoost * 0.25), 0.95);
      fl.mesh.position.y = fl.baseY + Math.sin(elapsedSec * 5.2 + fl.phase) * 0.025;
      fl.mesh.rotation.y = elapsedSec * 1.8 + fl.phase;
    }

    blendTriColor(
      cloudTopMat.color,
      PAL_CLOUD_TOP_DAY,
      PAL_CLOUD_TOP_NIGHT,
      PAL_CLOUD_TOP_RED,
      PAL_CLOUD_TOP_BLUE,
      curNightMix,
      normBase,
      normRed,
      normBlue,
    );
    blendTriColor(
      cloudShadeMat.color,
      PAL_CLOUD_SHADE_DAY,
      PAL_CLOUD_SHADE_NIGHT,
      PAL_CLOUD_SHADE_RED,
      PAL_CLOUD_SHADE_BLUE,
      curNightMix,
      normBase,
      normRed,
      normBlue,
    );
    blendTriColor(
      birdMat.color,
      PAL_BIRD_DAY,
      PAL_BIRD_NIGHT,
      PAL_BIRD_RED,
      PAL_BIRD_BLUE,
      curNightMix,
      normBase,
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
