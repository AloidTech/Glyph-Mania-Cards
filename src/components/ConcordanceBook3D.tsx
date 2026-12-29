import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export interface ConcordanceBook3DProps {
  /** Whether the book is hovering/focused (subtly lifts). */
  hovered: boolean;
  /** Triggers the 3D opening animation sequence (flat cover hinge + flat turning leaves). */
  opening: boolean;
  /** Normalized rest position inside the container (0..1, origin top-left). */
  restX: number;
  restY: number;
  /** Rest scale relative to the container min dimension. */
  restScale: number;
  /** Incrementing this key immediately resets the book to its closed resting pose. */
  resetKey?: number;
  /** Fired once the opening animation completes (~920ms). */
  onOpenComplete?: () => void;
  /** Fired once WebGL textures, scene, and the very first frame have rendered. */
  onReady?: () => void;
}

const BOOK_W = 1.05;
const BOOK_H = 1.46;
const BLOCK_T = 0.26;
const COVER_T = 0.04;
const BOARD_OVERHANG = 0.042;
const NUM_ANIM_PAGES = 6;
const OPEN_DURATION_S = 0.94;

// Reusable scratch vectors (zero per-frame GC allocations)
const _targetPos = new THREE.Vector3();
const _targetScale = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function configurePixelTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

const BOOK_DIAMOND_GRID: string[] = [
  '.......##.......',
  '......####......',
  '.....##..##.....',
  '....##.##.##....',
  '...##.####.##...',
  '..##.######.##..',
  '.##.###..###.##.',
  '.##.###..###.##.',
  '..##.######.##..',
  '...##.####.##...',
  '....##.##.##....',
  '.....##..##.....',
  '......####......',
  '.......##.......',
];

const SPINE_DIAMOND_GRID: string[] = [
  '...##...',
  '..####..',
  '.##..##.',
  '##.##.##',
  '##.##.##',
  '.##..##.',
  '..####..',
  '...##...',
];

function stampGrid(
  ctx: CanvasRenderingContext2D,
  grid: string[],
  ox: number,
  oy: number,
  color: string,
) {
  ctx.fillStyle = color;
  for (let y = 0; y < grid.length; y++) {
    const row = grid[y];
    for (let x = 0; x < row.length; x++) {
      if (row[x] === '#') ctx.fillRect(ox + x, oy + y, 1, 1);
    }
  }
}

/**
 * Pure integer-grid pixel-art leather cover (48x70) for flat rectangular hardcover boards:
 * dark espresso leather, crisp pixel dither, detailed stepped brass frame, corner rivets,
 * filigree diamond stems, octagon compass ring, and shared faceted pixel diamond centerpiece.
 */
function createCoverTexture(kind: 'front' | 'back' | 'inner'): HTMLCanvasElement {
  const cw = 48;
  const ch = 70;
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  if (kind === 'inner') {
    ctx.fillStyle = '#efe0c2';
    ctx.fillRect(0, 0, cw, ch);
    for (let y = 2; y < ch - 2; y += 2) {
      for (let x = 2 + (y % 4 === 0 ? 0 : 1); x < cw - 2; x += 4) {
        ctx.fillStyle = '#e2cfa8';
        ctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.fillStyle = '#1b130c';
    ctx.fillRect(0, 0, cw, 2);
    ctx.fillRect(0, ch - 2, cw, 2);
    ctx.fillRect(0, 0, 2, ch);
    ctx.fillRect(cw - 2, 0, 2, ch);
    ctx.fillStyle = '#c6984b';
    ctx.fillRect(4, 4, cw - 8, 1);
    ctx.fillRect(4, ch - 5, cw - 8, 1);
    ctx.fillRect(4, 4, 1, ch - 8);
    ctx.fillRect(cw - 5, 4, 1, ch - 8);
    ctx.fillStyle = '#2b1f14';
    ctx.fillRect(3, 3, 2, 2);
    ctx.fillRect(cw - 5, 3, 2, 2);
    ctx.fillRect(3, ch - 5, 2, 2);
    ctx.fillRect(cw - 5, ch - 5, 2, 2);
    return c;
  }

  const base = '#1b130c';
  const panel = '#2a1e14';
  const rim = kind === 'front' ? '#c9a870' : '#a8895b';
  const inner = '#806441';
  const accent = kind === 'front' ? '#e8cc90' : '#bfa06a';
  const glyph = kind === 'front' ? '#fff2cc' : '#e6cfa0';

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, cw, ch);
  ctx.fillStyle = panel;
  ctx.fillRect(2, 2, cw - 4, ch - 4);

  // Subtle leather pixel dither
  for (let y = 5; y < ch - 5; y += 4) {
    for (let x = 5 + ((y / 4) % 2 === 0 ? 0 : 2); x < cw - 5; x += 4) {
      ctx.fillStyle = (x * 13 + y * 7) % 5 === 0 ? '#181009' : '#352619';
      ctx.fillRect(x, y, 1, 1);
    }
  }

  // Spine-side flat brass hinge trim strip (left on front, right on back)
  if (kind === 'front') {
    ctx.fillStyle = '#140d08';
    ctx.fillRect(2, 2, 2, ch - 4);
    ctx.fillStyle = '#7a6040';
    ctx.fillRect(4, 2, 1, ch - 4);
  } else {
    ctx.fillStyle = '#140d08';
    ctx.fillRect(cw - 4, 2, 2, ch - 4);
    ctx.fillStyle = '#7a6040';
    ctx.fillRect(cw - 5, 2, 1, ch - 4);
  }

  // Square-edge outer brass trim border
  ctx.fillStyle = rim;
  ctx.fillRect(1, 1, cw - 2, 1);
  ctx.fillRect(1, ch - 2, cw - 2, 1);
  ctx.fillRect(1, 1, 1, ch - 2);
  ctx.fillRect(cw - 2, 1, 1, ch - 2);

  // Inner recessed pixel-rounded brass & umber frame
  ctx.fillStyle = inner;
  ctx.fillRect(6, 4, cw - 12, 1);
  ctx.fillRect(6, ch - 5, cw - 12, 1);
  ctx.fillRect(4, 6, 1, ch - 12);
  ctx.fillRect(cw - 5, 6, 1, ch - 12);
  ctx.fillRect(5, 5, 1, 1);
  ctx.fillRect(cw - 6, 5, 1, 1);
  ctx.fillRect(5, ch - 6, 1, 1);
  ctx.fillRect(cw - 6, ch - 6, 1, 1);

  // 4 chunky corner brass rivet plates (baked flat onto cover)
  const corners = [
    [2, 2],
    [cw - 7, 2],
    [2, ch - 7],
    [cw - 7, ch - 7],
  ];
  for (const [cx, cy] of corners) {
    ctx.fillStyle = accent;
    ctx.fillRect(cx, cy, 5, 5);
    ctx.fillStyle = inner;
    ctx.fillRect(cx + 1, cy + 1, 3, 3);
    ctx.fillStyle = base;
    ctx.fillRect(cx + 2, cy + 2, 1, 1);
  }

  // Top & bottom filigree diamond stems
  const mx = cw / 2; // 24
  ctx.fillStyle = inner;
  ctx.fillRect(mx - 1, 7, 2, 12);
  ctx.fillRect(mx - 1, ch - 19, 2, 12);
  for (const dy of [11, ch - 16]) {
    ctx.fillStyle = base;
    ctx.fillRect(mx - 2, dy, 4, 4);
    ctx.fillStyle = accent;
    ctx.fillRect(mx - 1, dy - 1, 2, 6);
    ctx.fillRect(mx - 3, dy + 1, 6, 2);
    ctx.fillStyle = glyph;
    ctx.fillRect(mx - 1, dy + 1, 2, 2);
  }

  // Central pixel-stepped octagon compass ring
  const cyMid = 35;
  ctx.fillStyle = rim;
  ctx.fillRect(17, cyMid - 14, 14, 1);
  ctx.fillRect(17, cyMid + 13, 14, 1);
  ctx.fillRect(10, cyMid - 7, 1, 14);
  ctx.fillRect(37, cyMid - 7, 1, 14);
  // Diagonal staircase steps
  ctx.fillRect(14, cyMid - 13, 3, 1);
  ctx.fillRect(31, cyMid - 13, 3, 1);
  ctx.fillRect(14, cyMid + 12, 3, 1);
  ctx.fillRect(31, cyMid + 12, 3, 1);
  ctx.fillRect(12, cyMid - 12, 2, 2);
  ctx.fillRect(34, cyMid - 12, 2, 2);
  ctx.fillRect(12, cyMid + 10, 2, 2);
  ctx.fillRect(34, cyMid + 10, 2, 2);
  ctx.fillRect(11, cyMid - 10, 1, 3);
  ctx.fillRect(36, cyMid - 10, 1, 3);
  ctx.fillRect(11, cyMid + 7, 1, 3);
  ctx.fillRect(36, cyMid + 7, 1, 3);

  // Inner compass backing & hairline
  ctx.fillStyle = base;
  ctx.fillRect(15, cyMid - 9, 18, 18);
  ctx.fillRect(17, cyMid - 11, 14, 22);
  ctx.fillStyle = inner;
  ctx.fillRect(18, cyMid - 12, 12, 1);
  ctx.fillRect(18, cyMid + 11, 12, 1);
  ctx.fillRect(12, cyMid - 6, 1, 12);
  ctx.fillRect(35, cyMid - 6, 1, 12);

  // 8 radiating pixel ticks
  ctx.fillStyle = accent;
  ctx.fillRect(23, cyMid - 17, 2, 3);
  ctx.fillRect(23, cyMid + 14, 2, 3);
  ctx.fillRect(7, cyMid - 1, 3, 2);
  ctx.fillRect(38, cyMid - 1, 3, 2);
  ctx.fillStyle = inner;
  ctx.fillRect(13, cyMid - 15, 2, 2);
  ctx.fillRect(33, cyMid - 15, 2, 2);
  ctx.fillRect(13, cyMid + 13, 2, 2);
  ctx.fillRect(33, cyMid + 13, 2, 2);

  // Shared faceted pixel-art diamond emblem (matches all homepage cards!)
  stampGrid(ctx, BOOK_DIAMOND_GRID, 16, cyMid - 7, glyph);

  return c;
}

/**
 * Pure flat integer-grid pixel-art leather spine (16x74) matched to the flat BoxGeometry spine slab.
 * Zero cylindrical shading or bends — crisp square pixel art with brass hinge edges, 4 pixel bands,
 * and centered diamond emblem.
 */
function createSpineTexture(): HTMLCanvasElement {
  const cw = 16;
  const ch = 74;
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  // Flat dark espresso leather base (no cylindrical gradient)
  ctx.fillStyle = '#261b12';
  ctx.fillRect(0, 0, cw, ch);

  // Outer pixel frame around the rectangular spine face
  ctx.fillStyle = '#140e09';
  ctx.fillRect(0, 0, cw, 2);
  ctx.fillRect(0, ch - 2, cw, 2);
  ctx.fillRect(0, 0, 1, ch);
  ctx.fillRect(cw - 1, 0, 1, ch);

  // Brass vertical hinge rails along front/back board seams
  ctx.fillStyle = '#c9a870';
  ctx.fillRect(1, 2, 1, ch - 4);
  ctx.fillRect(cw - 2, 2, 1, ch - 4);
  ctx.fillStyle = '#1b130c';
  ctx.fillRect(2, 2, 1, ch - 4);
  ctx.fillRect(cw - 3, 2, 1, ch - 4);

  // Subtle leather pixel dither
  for (let y = 4; y < ch - 4; y += 3) {
    for (let x = 4 + ((y / 3) % 2 === 0 ? 0 : 1); x < cw - 4; x += 3) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#1d140d' : '#322417';
      ctx.fillRect(x, y, 1, 1);
    }
  }

  // 4 flat horizontal pixel binding bands with brass trim & dark crease
  for (const by of [6, 20, 50, 64]) {
    ctx.fillStyle = '#140e09';
    ctx.fillRect(1, by, cw - 2, 1);
    ctx.fillStyle = '#c9a870';
    ctx.fillRect(1, by + 1, cw - 2, 1);
    ctx.fillStyle = '#e8cc90';
    ctx.fillRect(3, by + 1, cw - 6, 1);
    ctx.fillStyle = '#7a6040';
    ctx.fillRect(1, by + 2, cw - 2, 1);
    ctx.fillStyle = '#140e09';
    ctx.fillRect(1, by + 3, cw - 2, 1);
  }

  // Small brass stitch pips flanking the diamond
  ctx.fillStyle = '#c9a870';
  ctx.fillRect(7, 27, 2, 1);
  ctx.fillRect(7, 29, 2, 1);
  ctx.fillRect(7, 44, 2, 1);
  ctx.fillRect(7, 46, 2, 1);

  // Centered flat pixel-art diamond emblem
  ctx.fillStyle = '#140e09';
  ctx.fillRect(3, 32, 10, 10);
  stampGrid(ctx, SPINE_DIAMOND_GRID, 4, 33, '#c9a870');
  ctx.fillStyle = '#fff2cc';
  ctx.fillRect(7, 36, 2, 2);

  return c;
}

/**
 * Pure integer-grid pixel-art stacked parchment page edges.
 * Tail edge (facing the viewer) includes a crisp pixel bookmark ribbon peeking out!
 */
function createPageEdgeTexture(
  verticalLines: boolean,
  withBookmark = false,
): HTMLCanvasElement {
  const cw = verticalLines ? 16 : 64;
  const ch = verticalLines ? 64 : 16;
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  const palette = ['#e4cea8', '#ccb187', '#b2966e', '#d6be96', '#9a7f5b'];
  const count = verticalLines ? cw : ch;
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = palette[(i * 7 + (i >> 1)) % palette.length];
    if (verticalLines) ctx.fillRect(i, 0, 1, ch);
    else ctx.fillRect(0, i, cw, 1);
  }

  // Subtle horizontal pixel breaks along page stripes so edges read as pixel art
  for (let i = 2; i < count - 2; i += 2) {
    ctx.fillStyle = i % 4 === 0 ? '#8c7252' : '#f0dfc0';
    if (verticalLines) {
      for (let y = (i * 5) % 8; y < ch; y += 9) ctx.fillRect(i, y, 1, 2);
    } else {
      for (let x = (i * 7) % 10; x < cw; x += 11) ctx.fillRect(x, i, 2, 1);
    }
  }

  // Quantized 2-pixel cover-edge crease shadows
  for (let s = 0; s < 2; s++) {
    ctx.fillStyle = s === 0 ? '#4d3c28' : '#735c40';
    if (verticalLines) {
      ctx.fillRect(s, 0, 1, ch);
      ctx.fillRect(cw - 1 - s, 0, 1, ch);
    } else {
      ctx.fillRect(0, s, cw, 1);
      ctx.fillRect(0, ch - 1 - s, cw, 1);
    }
  }

  // Crisp flat burgundy-and-gold pixel bookmark ribbon peeking out of the tail edge
  if (withBookmark && !verticalLines) {
    const bx = 26;
    ctx.fillStyle = '#3a1410';
    ctx.fillRect(bx - 1, 0, 6, ch);
    ctx.fillStyle = '#8e3529';
    ctx.fillRect(bx, 0, 4, ch);
    ctx.fillStyle = '#b64a3a';
    ctx.fillRect(bx + 1, 0, 1, ch);
    ctx.fillStyle = '#c9a870';
    ctx.fillRect(bx, 2, 4, 1);
    ctx.fillRect(bx, ch - 3, 4, 1);
  }

  return c;
}

/**
 * Pure integer-grid pixel-art leather & brass rim texture for the thin flat board edges.
 */
function createBoardEdgeTexture(horizontal: boolean): HTMLCanvasElement {
  const cw = horizontal ? 48 : 3;
  const ch = horizontal ? 3 : 48;
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = '#1b130c';
  ctx.fillRect(0, 0, cw, ch);

  if (horizontal) {
    ctx.fillStyle = '#3a291a';
    ctx.fillRect(1, 1, cw - 2, 1);
    // Corner brass caps
    ctx.fillStyle = '#c9a870';
    ctx.fillRect(0, 0, 5, 3);
    ctx.fillRect(cw - 5, 0, 5, 3);
    ctx.fillStyle = '#806441';
    ctx.fillRect(1, 1, 3, 1);
    ctx.fillRect(cw - 4, 1, 3, 1);
    // Subtle repeating pixel edge pips
    ctx.fillStyle = '#7a6040';
    for (let x = 10; x < cw - 10; x += 6) {
      ctx.fillRect(x, 1, 2, 1);
    }
  } else {
    ctx.fillStyle = '#3a291a';
    ctx.fillRect(1, 1, 1, ch - 2);
    ctx.fillStyle = '#c9a870';
    ctx.fillRect(0, 0, 3, 5);
    ctx.fillRect(0, ch - 5, 3, 5);
    ctx.fillStyle = '#806441';
    ctx.fillRect(1, 1, 1, 3);
    ctx.fillRect(1, ch - 4, 1, 3);
    ctx.fillStyle = '#7a6040';
    for (let y = 10; y < ch - 10; y += 6) {
      ctx.fillRect(1, y, 1, 2);
    }
  }

  return c;
}

/**
 * Pure integer-grid pixel-art texture for the flat top & bottom spine caps (16x3).
 */
function createSpineCapTexture(): HTMLCanvasElement {
  const cw = 16;
  const ch = 3;
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = '#1b130c';
  ctx.fillRect(0, 0, cw, ch);
  ctx.fillStyle = '#c9a870';
  ctx.fillRect(0, 0, 2, ch);
  ctx.fillRect(cw - 2, 0, 2, ch);
  ctx.fillStyle = '#806441';
  ctx.fillRect(3, 1, cw - 6, 1);
  return c;
}

/**
 * Pure integer-grid pixel-art open parchment spread (48x70) with rune lines and diamond sigil.
 */
function createOpenPageTexture(variant: number): HTMLCanvasElement {
  const cw = 48;
  const ch = 70;
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = '#fbf4e4';
  ctx.fillRect(0, 0, cw, ch);

  // Subtle parchment Bayer dither
  for (let y = 1; y < ch - 1; y += 3) {
    for (let x = 3 + ((y / 3) % 2 === 0 ? 0 : 2); x < cw - 2; x += 5) {
      ctx.fillStyle = '#f0e1c4';
      ctx.fillRect(x, y, 1, 1);
    }
  }

  // Quantized stepped spine-gutter shadow strips
  ctx.fillStyle = '#cbb38a';
  ctx.fillRect(0, 0, 2, ch);
  ctx.fillStyle = '#e0cca7';
  ctx.fillRect(2, 0, 2, ch);
  ctx.fillStyle = '#e0cca7';
  ctx.fillRect(cw - 2, 0, 2, ch);

  // Antique gold pixel border rule
  ctx.fillStyle = '#b88d4a';
  ctx.fillRect(4, 4, cw - 8, 1);
  ctx.fillRect(4, ch - 5, cw - 8, 1);
  ctx.fillRect(4, 4, 1, ch - 8);
  ctx.fillRect(cw - 5, 4, 1, ch - 8);

  // Header & body pixel rune lines
  ctx.fillStyle = '#2b1f14';
  ctx.fillRect(8, 8, 22, 2);
  ctx.fillStyle = '#8c6d46';
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(8, 13 + i * 3, i === 3 ? 18 : 30, 1);
  }

  // Center pixel sigil box + diamond
  const cx = 16;
  const cy = 30;
  ctx.fillStyle = variant % 2 === 0 ? '#b88d4a' : '#2b1f14';
  ctx.fillRect(cx - 2, cy - 2, 20, 1);
  ctx.fillRect(cx - 2, cy + 16, 20, 1);
  ctx.fillRect(cx - 2, cy - 2, 1, 19);
  ctx.fillRect(cx + 17, cy - 2, 1, 19);
  stampGrid(ctx, BOOK_DIAMOND_GRID, cx, cy, variant % 2 === 0 ? '#2b1f14' : '#8c6d46');

  // Footer rune lines
  ctx.fillStyle = '#8c6d46';
  for (let i = 0; i < 3; i++) {
    ctx.fillRect(8, 52 + i * 3, i === 2 ? 16 : 30, 1);
  }

  return c;
}

/**
 * Crisp grounded contact shadow directly beneath the flat rectangular book.
 */
function createContactShadowTexture(): THREE.CanvasTexture {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(6, 4, 2, 0.72)');
  g.addColorStop(0.58, 'rgba(8, 5, 3, 0.34)');
  g.addColorStop(1, 'rgba(8, 5, 3, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export const ConcordanceBook3D: React.FC<ConcordanceBook3DProps> = ({
  hovered,
  opening,
  restX,
  restY,
  restScale,
  resetKey = 0,
  onOpenComplete,
  onReady,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const hoveredRef = useRef(hovered);
  const openingRef = useRef(opening);
  const restRef = useRef({ restX, restY, restScale });
  const onOpenCompleteRef = useRef(onOpenComplete);
  const onReadyRef = useRef(onReady);
  const resetNowRef = useRef<(() => void) | null>(null);
  const wakeRef = useRef<(() => void) | null>(null);

  hoveredRef.current = hovered;
  openingRef.current = opening;
  restRef.current = { restX, restY, restScale };
  onOpenCompleteRef.current = onOpenComplete;
  onReadyRef.current = onReady;

  useEffect(() => {
    resetNowRef.current?.();
  }, [resetKey]);

  useEffect(() => {
    wakeRef.current?.();
  }, [hovered, opening, restX, restY, restScale]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.96;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.pointerEvents = 'none';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const fov = 34;
    const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 40);
    camera.position.set(0, 0, 8);
    camera.lookAt(0, 0, 0);

    // Balanced, glow-free directional desk lighting so every flat pixel-art side reads cleanly
    const hemi = new THREE.HemisphereLight(0xead6b6, 0x261a10, 0.62);
    scene.add(hemi);

    const candleKey = new THREE.DirectionalLight(0xffb480, 1.05);
    candleKey.position.set(-4.5, 2.8, 3.8);
    scene.add(candleKey);

    const coolFill = new THREE.DirectionalLight(0x9cb4d8, 0.48);
    coolFill.position.set(4.2, 1.4, 3.2);
    scene.add(coolFill);

    // ── Procedural Pure Pixel-Art Textures for Every Face (Zero 404s) ────────
    const frontTex = configurePixelTexture(createCoverTexture('front'));
    const backTex = configurePixelTexture(createCoverTexture('back'));
    const innerTex = configurePixelTexture(createCoverTexture('inner'));
    const spineTex = configurePixelTexture(createSpineTexture());
    const edgeForeTex = configurePixelTexture(createPageEdgeTexture(true, false));
    const edgeHeadTex = configurePixelTexture(createPageEdgeTexture(false, false));
    const edgeTailTex = configurePixelTexture(createPageEdgeTexture(false, true));
    const boardEdgeHorizTex = configurePixelTexture(createBoardEdgeTexture(true));
    const boardEdgeVertTex = configurePixelTexture(createBoardEdgeTexture(false));
    const spineCapTex = configurePixelTexture(createSpineCapTexture());
    const pageTexes = [0, 1, 2].map((i) => configurePixelTexture(createOpenPageTexture(i)));
    const shadowTex = createContactShadowTexture();

    const disposables: Array<{ dispose: () => void }> = [
      envTex,
      frontTex,
      backTex,
      innerTex,
      spineTex,
      edgeForeTex,
      edgeHeadTex,
      edgeTailTex,
      boardEdgeHorizTex,
      boardEdgeVertTex,
      spineCapTex,
      ...pageTexes,
      shadowTex,
    ];
    const track = <T extends { dispose: () => void }>(obj: T): T => {
      disposables.push(obj);
      return obj;
    };

    // ── Matte Pixel-Art Materials (zero emissive, zero glow) ─────────────────
    const matOpts = {
      roughness: 0.9,
      metalness: 0.04,
      envMapIntensity: 0.14,
    };

    const frontCoverMat = track(new THREE.MeshStandardMaterial({ map: frontTex, ...matOpts }));
    const backCoverMat = track(new THREE.MeshStandardMaterial({ map: backTex, ...matOpts }));
    const innerCoverMat = track(new THREE.MeshStandardMaterial({ map: innerTex, ...matOpts }));
    const spineMat = track(new THREE.MeshStandardMaterial({ map: spineTex, ...matOpts }));
    const boardEdgeHorizMat = track(
      new THREE.MeshStandardMaterial({ map: boardEdgeHorizTex, ...matOpts }),
    );
    const boardEdgeVertMat = track(
      new THREE.MeshStandardMaterial({ map: boardEdgeVertTex, ...matOpts }),
    );
    const spineCapMat = track(new THREE.MeshStandardMaterial({ map: spineCapTex, ...matOpts }));
    const pageEdgeForeMat = track(
      new THREE.MeshStandardMaterial({ map: edgeForeTex, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.08 }),
    );
    const pageEdgeHeadMat = track(
      new THREE.MeshStandardMaterial({ map: edgeHeadTex, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.08 }),
    );
    const pageEdgeTailMat = track(
      new THREE.MeshStandardMaterial({ map: edgeTailTex, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.08 }),
    );
    const basePageMat = track(
      new THREE.MeshStandardMaterial({ map: pageTexes[0], roughness: 0.92, metalness: 0.0, envMapIntensity: 0.08 }),
    );

    // ── Perfectly Square-Edged Flat Multi-Part Pixel-Art Book (Zero Bends) ───
    const bookRoot = new THREE.Group();
    scene.add(bookRoot);

    const bookWFull = BOOK_W + BOARD_OVERHANG;
    const bookHFull = BOOK_H + BOARD_OVERHANG * 2;
    const totalDepth = BLOCK_T + COVER_T * 2;
    const boardW = bookWFull - COVER_T;
    const spineRightX = -bookWFull * 0.5 + COVER_T;

    // Grounded contact shadow directly beneath the flat book on the wood desk
    const shadowGeo = track(new THREE.PlaneGeometry(bookWFull * 1.42, bookHFull * 1.28));
    const shadowMat = track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      }),
    );
    const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    contactShadow.position.set(0.05, -0.04, -totalDepth * 0.5 - 0.015);
    bookRoot.add(contactShadow);

    // 1. Flat Rectangular Back Board (flush against flat spine slab)
    const backBoardGeo = track(new THREE.BoxGeometry(boardW, bookHFull, COVER_T));
    const backBoard = new THREE.Mesh(backBoardGeo, [
      boardEdgeVertMat, // fore-edge +X
      boardEdgeVertMat, // inner spine seam -X
      boardEdgeHorizMat, // head +Y
      boardEdgeHorizMat, // tail -Y
      innerCoverMat, // inner pastedown +Z
      backCoverMat, // exterior back -Z
    ]);
    backBoard.position.set(spineRightX + boardW * 0.5, 0, -BLOCK_T * 0.5 - COVER_T * 0.5);
    bookRoot.add(backBoard);

    // 2. Crisp Rectangular Recessed Page Block (pixel-art stripes on all visible sides + bookmark on tail)
    const pageW = BOOK_W - COVER_T;
    const pageH = BOOK_H - 0.015;
    const pageBlockGeo = track(new THREE.BoxGeometry(pageW, pageH, BLOCK_T));
    const pageBlock = new THREE.Mesh(pageBlockGeo, [
      pageEdgeForeMat, // fore-edge +X
      spineCapMat, // spine interior -X
      pageEdgeHeadMat, // head +Y
      pageEdgeTailMat, // tail -Y (facing viewer!)
      basePageMat, // top open page +Z
      pageEdgeHeadMat, // bottom against back board -Z
    ]);
    pageBlock.position.set(spineRightX + pageW * 0.5, 0, 0);
    bookRoot.add(pageBlock);

    // 3. Flat Square 90° Spine Slab (zero cylinder, zero raised curved bands, zero bends)
    const spineGroup = new THREE.Group();
    spineGroup.position.set(spineRightX, 0, 0);
    bookRoot.add(spineGroup);

    const spineGeo = track(new THREE.BoxGeometry(COVER_T, bookHFull, totalDepth));
    const spineMesh = new THREE.Mesh(spineGeo, [
      boardEdgeVertMat, // inner +X
      spineMat, // exterior flat spine -X (facing viewer!)
      spineCapMat, // head cap +Y
      spineCapMat, // tail cap -Y
      boardEdgeVertMat, // front seam +Z
      boardEdgeVertMat, // back seam -Z
    ]);
    spineMesh.position.set(-COVER_T * 0.5, 0, 0);
    spineGroup.add(spineMesh);

    // 4. Hinged Flat Rectangular Front Cover Board (pivots cleanly at inside spine corner)
    const frontHinge = new THREE.Group();
    frontHinge.position.set(spineRightX, 0, BLOCK_T * 0.5);
    bookRoot.add(frontHinge);

    const frontBoardGeo = track(new THREE.BoxGeometry(boardW, bookHFull, COVER_T));
    const frontBoard = new THREE.Mesh(frontBoardGeo, [
      boardEdgeVertMat, // fore-edge +X
      boardEdgeVertMat, // hinge edge -X
      boardEdgeHorizMat, // head +Y
      boardEdgeHorizMat, // tail -Y
      frontCoverMat, // exterior front cover +Z
      innerCoverMat, // inner pastedown -Z
    ]);
    frontBoard.position.set(boardW * 0.5, 0, COVER_T * 0.5);
    frontHinge.add(frontBoard);

    // 5. Flat Rigid Turning Pixel-Art Leaves (zero arching/bending)
    interface AnimatedLeaf {
      pivot: THREE.Group;
      delay: number;
      targetAngle: number;
    }
    const leaves: AnimatedLeaf[] = [];
    for (let i = 0; i < NUM_ANIM_PAGES; i++) {
      const pivot = new THREE.Group();
      pivot.position.set(spineRightX + 0.008, 0, BLOCK_T * 0.5 + 0.003 + (NUM_ANIM_PAGES - i) * 0.002);
      bookRoot.add(pivot);

      const leafW = pageW - 0.02;
      const geo = track(new THREE.PlaneGeometry(leafW, pageH - 0.02, 1, 1));
      geo.translate(leafW * 0.5, 0, 0);

      const leafMat = track(
        new THREE.MeshStandardMaterial({
          map: pageTexes[i % pageTexes.length],
          roughness: 0.9,
          metalness: 0.0,
          envMapIntensity: 0.08,
          side: THREE.DoubleSide,
        }),
      );
      const leafMesh = new THREE.Mesh(geo, leafMat);
      pivot.add(leafMesh);

      leaves.push({
        pivot,
        delay: 0.1 + i * 0.075,
        targetAngle: -Math.PI * (0.86 - i * 0.105),
      });
    }

    // ── Viewport Projection Helpers (maps normalized 0..1 rest position to world space) ──
    let viewW = Math.max(1, container.clientWidth);
    let viewH = Math.max(1, container.clientHeight);
    let frustumH = 2 * Math.tan(THREE.MathUtils.degToRad(fov * 0.5)) * camera.position.z;
    let frustumW = frustumH * (viewW / viewH);

    const updateSize = () => {
      viewW = Math.max(1, container.clientWidth);
      viewH = Math.max(1, container.clientHeight);
      camera.aspect = viewW / viewH;
      camera.updateProjectionMatrix();
      renderer.setSize(viewW, viewH, false);
      frustumH = 2 * Math.tan(THREE.MathUtils.degToRad(fov * 0.5)) * camera.position.z;
      frustumW = frustumH * camera.aspect;
    };
    updateSize();

    const ro = new ResizeObserver(() => {
      updateSize();
      wake();
    });
    ro.observe(container);

    // ── Animation State & Smooth Loop ────────────────────────────────────────
    let rafId = 0;
    let timeoutId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let openProgress = 0;
    let hoverBlend = 0;
    let openDoneFired = false;

    const snapClosed = () => {
      openProgress = 0;
      hoverBlend = 0;
      openDoneFired = false;
      frontHinge.rotation.y = 0;
      shadowMat.opacity = 0.65;
      for (let i = 0; i < leaves.length; i++) {
        leaves[i].pivot.rotation.y = 0;
      }
      lastTime = performance.now();
    };
    resetNowRef.current = snapClosed;

    const placeBook = (dt: number) => {
      const { restX: rx, restY: ry, restScale: rs } = restRef.current;
      const isHovered = hoveredRef.current && !openingRef.current;
      const isOpening = openingRef.current;

      hoverBlend = THREE.MathUtils.damp(hoverBlend, isHovered ? 1 : 0, 9, dt);

      if (isOpening) {
        openProgress = Math.min(1, openProgress + dt / OPEN_DURATION_S);
      } else {
        openProgress = THREE.MathUtils.damp(openProgress, 0, 14, dt);
        openDoneFired = false;
      }

      const openEase = easeInOutCubic(openProgress);
      const liftEase = easeOutCubic(Math.min(1, openProgress * 1.15));

      const restWorldX = (rx - 0.5) * frustumW;
      const restWorldY = (0.5 - ry) * frustumH;
      const worldPerMin = Math.min(frustumW, frustumH);
      const sRest = worldPerMin * rs;
      const sOpen = worldPerMin * Math.min(0.42, rs * 2.15);

      _targetPos.set(
        THREE.MathUtils.lerp(restWorldX, 0.05, openEase),
        THREE.MathUtils.lerp(restWorldY, 0.12, openEase) + hoverBlend * 0.04,
        THREE.MathUtils.lerp(0, 1.5, openEase),
      );
      bookRoot.position.copy(_targetPos);

      const scaleVal = THREE.MathUtils.lerp(sRest, sOpen, liftEase) * (1 + hoverBlend * 0.04);
      _targetScale.set(scaleVal, scaleVal, scaleVal);
      bookRoot.scale.copy(_targetScale);

      // Resting pose on right desk: flat cover angled upward, flat spine facing player, tail pages facing right
      bookRoot.rotation.set(
        THREE.MathUtils.lerp(-1.14, -0.34, openEase) + hoverBlend * 0.08,
        0,
        THREE.MathUtils.lerp(1.32, 0.0, openEase) + hoverBlend * 0.03,
      );

      const coverT = Math.max(0, Math.min(1, openProgress / 0.68));
      frontHinge.rotation.y = -easeInOutCubic(coverT) * (Math.PI * 0.89);

      shadowMat.opacity = 0.65 * Math.max(0, 1 - openEase * 0.9);

      for (let i = 0; i < leaves.length; i++) {
        const leaf = leaves[i];
        const lt = Math.max(0, Math.min(1, (openProgress - leaf.delay) / 0.46));
        const le = easeInOutCubic(lt);
        leaf.pivot.rotation.y = le * leaf.targetAngle;
      }

      if (isOpening && openProgress >= 1 && !openDoneFired) {
        openDoneFired = true;
        onOpenCompleteRef.current?.();
      }
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        timeoutId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          timeoutId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          timeoutId = window.setTimeout(cb, 80);
        }
      };
      timeoutId = window.setTimeout(poll, 5);
    };

    let firstFrameFired = false;
    const signalReady = () => {
      if (firstFrameFired || disposed) return;
      firstFrameFired = true;
      onReadyRef.current?.();
    };

    const tick = (now?: number) => {
      if (disposed) return;
      const t = now ?? performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (t - lastTime) * 0.001));
      lastTime = t;

      placeBook(dt);
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(() => {
          signalReady();
          tick();
        });
      } else {
        signalReady();
        rafId = requestAnimationFrame(tick);
      }
    };

    const wake = () => {
      lastTime = performance.now();
    };
    wakeRef.current = wake;

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(timeoutId);
      ro.disconnect();
      wakeRef.current = null;
      for (const d of disposables) d.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-visible ${
        opening ? 'z-[29]' : 'z-[18]'
      }`}
    />
  );
};
