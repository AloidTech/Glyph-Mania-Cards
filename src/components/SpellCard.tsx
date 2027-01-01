import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildStampStrokes } from '../engine/glyphRecognizer';
import {
  ELEMENT_VISUALS,
  FORM_SPECS,
  getStabilityCrackMeta,
  SIGIL_COVER_IMAGES,
  SLOT_GUIDE_BOX,
  SLOT_ROLE,
} from '../engine/sigilRegistry';
import type {
  IngestedReading,
  MovementMode,
  ResolvedGlyph,
  SlotKey,
  Stroke,
} from '../engine/types';
import { ExpandableText } from './ExpandableText';
import { PIXEL_CARD_CLIP_PATH, PixelCardRingOverlay } from './PixelCardFrame';
import { ElementPixelIcon } from './PixelIcons';
import { StabilityCrackOverlay } from './StabilityCrackOverlay';

export type DrawTool = 'draw' | 'erase';

interface SpellCardProps {
  activePlayer: 0 | 1;
  strokes: Stroke[];
  reading: IngestedReading | null;
  glyph: ResolvedGlyph;
  movementMode: MovementMode;
  modeSwapSeq: number;
  wallStreak: number;
  drawTool: DrawTool;
  showGuides: boolean;
  highlightedSlots: SlotKey[];
  slotPreviews?: Partial<Record<SlotKey, string>>;
  /** Optional box-free faint trace previews (used by Draw Guide stamp mode). */
  ghostPreviews?: Partial<Record<SlotKey, string>>;
  disabled: boolean;
  shaking: boolean;
  slamming: boolean;
  breaking: boolean;
  breakReason: string | null;
  /** Suppresses card stability cracks (e.g. early tutorial before Stability is introduced). */
  disableCracks?: boolean;
  onStrokesChange: (next: Stroke[]) => void;
  onToggleMode: () => void;
  onPadInteract: () => void;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  /** Compact toolbar overlaid inside the top-right corner of the drawing pad. */
  toolbarOverlay?: React.ReactNode;
  /** Integrated Play Card action rendered in the bottom strip of the card. */
  onPlayCard?: () => void;
  playLabel?: string;
  playDisabled?: boolean;
  playReady?: boolean;
  playBtnRef?: React.Ref<HTMLButtonElement>;
}

const ERASE_RADIUS = 0.044;

function distSqPointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const ox = px - ax;
    const oy = py - ay;
    return ox * ox + oy * oy;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  const ox = px - cx;
  const oy = py - cy;
  return ox * ox + oy * oy;
}

const ERASE_DENSIFY_STEP = 0.008;

function strokeTouchedBySweep(
  stroke: Stroke,
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  radius: number,
): boolean {
  const pts = stroke.points;
  if (pts.length === 0) return false;
  const rSq = radius * radius;
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (radius * 0.5)));

  for (let s = 0; s <= steps; s++) {
    const u = s / steps;
    const ex = p0.x + dx * u;
    const ey = p0.y + dy * u;
    if (pts.length === 1) {
      const ox = ex - pts[0].x;
      const oy = ey - pts[0].y;
      if (ox * ox + oy * oy <= rSq) return true;
      continue;
    }
    for (let i = 0; i < pts.length - 1; i++) {
      if (
        distSqPointToSegment(ex, ey, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) <= rSq
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Paint-like partial eraser: only removes points/sub-segments touched by the eraser sweep capsule
 * (p0 -> p1 with radius) and splits surviving segments into clean sub-strokes.
 */
function erasePartialStroke(
  stroke: Stroke,
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  radius: number,
): { strokes: Stroke[]; changed: boolean } {
  if (!strokeTouchedBySweep(stroke, p0, p1, radius)) {
    return { strokes: [stroke], changed: false };
  }

  const pts = stroke.points;
  const rSq = radius * radius;

  if (pts.length === 1) {
    const hit = distSqPointToSegment(pts[0].x, pts[0].y, p0.x, p0.y, p1.x, p1.y) <= rSq;
    return hit ? { strokes: [], changed: true } : { strokes: [stroke], changed: false };
  }

  // Densify long segments so fast straight lines split cleanly right at the eraser boundary
  const dense: Array<{ x: number; y: number; t?: number }> = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const subdivisions = Math.max(1, Math.ceil(dist / ERASE_DENSIFY_STEP));
    for (let k = 1; k <= subdivisions; k++) {
      const u = k / subdivisions;
      const tVal =
        typeof a.t === 'number' && typeof b.t === 'number'
          ? Math.round(a.t + (b.t - a.t) * u)
          : a.t;
      dense.push({
        x: a.x + (b.x - a.x) * u,
        y: a.y + (b.y - a.y) * u,
        ...(typeof tVal === 'number' ? { t: tVal } : {}),
      });
    }
  }

  const survivingRuns: Array<Array<{ x: number; y: number; t?: number }>> = [];
  let currentRun: Array<{ x: number; y: number; t?: number }> = [];
  let erasedAny = false;

  for (const q of dense) {
    const inside = distSqPointToSegment(q.x, q.y, p0.x, p0.y, p1.x, p1.y) <= rSq;
    if (inside) {
      erasedAny = true;
      if (currentRun.length >= 2) {
        survivingRuns.push(currentRun);
      }
      currentRun = [];
    } else {
      currentRun.push(q);
    }
  }
  if (currentRun.length >= 2) {
    survivingRuns.push(currentRun);
  }

  if (!erasedAny) {
    return { strokes: [stroke], changed: false };
  }

  const out: Stroke[] = survivingRuns.map((run) => ({
    points: run,
    ...(typeof stroke.startedAt === 'number' ? { startedAt: stroke.startedAt } : {}),
    ...(typeof stroke.endedAt === 'number' ? { endedAt: stroke.endedAt } : {}),
  }));

  return { strokes: out, changed: true };
}

const INK = '#1f150d';

// Matching jagged pixel fracture polygons splitting the card cleanly into Left & Right halves
const LEFT_HALF_CLIP =
  'polygon(0% 0%, 52% 0%, 46% 18%, 55% 34%, 44% 52%, 56% 70%, 47% 86%, 52% 100%, 0% 100%)';
const RIGHT_HALF_CLIP =
  'polygon(52% 0%, 100% 0%, 100% 100%, 52% 100%, 47% 86%, 56% 70%, 44% 52%, 55% 34%, 46% 18%)';

const SpellCardInner: React.FC<SpellCardProps> = ({
  activePlayer,
  strokes,
  reading,
  glyph,
  movementMode,
  modeSwapSeq,
  wallStreak,
  drawTool,
  showGuides,
  highlightedSlots,
  slotPreviews,
  ghostPreviews,
  disabled,
  shaking,
  slamming,
  breaking,
  breakReason,
  disableCracks = false,
  onStrokesChange,
  onToggleMode,
  onPadInteract,
  canvasRef,
  toolbarOverlay,
  onPlayCard,
  playLabel = 'Play Card',
  playDisabled = false,
  playReady = false,
  playBtnRef,
}) => {
  const activeStrokeRef = useRef<Stroke | null>(null);
  const erasingRef = useRef(false);
  const eraseDraftRef = useRef<Stroke[] | null>(null);
  const eraseDidModifyRef = useRef(false);
  const eraseDirtyRef = useRef(false);
  const lastErasePtRef = useRef<{ x: number; y: number } | null>(null);
  const strokesRef = useRef<Stroke[]>(strokes);
  strokesRef.current = strokes;

  // Offscreen committed-ink layer so live pointermove only blits committed ink + draws active stroke
  const committedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderRafRef = useRef<number | null>(null);
  const cachedRectRef = useRef<DOMRect | null>(null);
  const eraserCursorElRef = useRef<HTMLDivElement | null>(null);

  const cardFrameRef = useRef<HTMLDivElement | null>(null);
  const activeTouchIdRef = useRef<number | null>(null);
  const lastNativeTouchMsRef = useRef<number>(0);
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const drawToolRef = useRef(drawTool);
  drawToolRef.current = drawTool;
  const onPadInteractRef = useRef(onPadInteract);
  onPadInteractRef.current = onPadInteract;
  const onStrokesChangeRef = useRef(onStrokesChange);
  onStrokesChangeRef.current = onStrokesChange;

  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);
  const [shuffleGhostMode, setShuffleGhostMode] = useState<MovementMode | null>(null);
  const [shuffleSeq, setShuffleSeq] = useState(0);
  const prevSwapSeqRef = useRef(modeSwapSeq);

  // Horizontal left/right swipe-to-shuffle gesture state (ignores strokes inside drawing pad)
  const swipeStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startT: number;
    dragging: boolean;
  } | null>(null);
  const suppressPlayClickRef = useRef(false);
  const [swipeDragX, setSwipeDragX] = useState(0);

  const isStationary = movementMode === 'STATIONARY';
  const elementVisual = glyph.element ? ELEMENT_VISUALS[glyph.element] : null;
  const crackMeta = getStabilityCrackMeta(glyph.stability.totalPercent);
  const highlightedSet = useMemo(() => new Set(highlightedSlots), [highlightedSlots]);

  const handleCardSwipeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const targetEl = e.target as HTMLElement | null;
    // Never hijack strokes on the drawing pad or clicks on toolbar icons
    if (targetEl?.closest('[data-draw-pad="true"]') || targetEl?.closest('[data-card-toolbar="true"]')) {
      return;
    }
    swipeStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startT: performance.now(),
      dragging: false,
    };
  };

  const handleCardSwipeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = swipeStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (!st.dragging) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.1) {
        st.dragging = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore capture failures
        }
      } else if (Math.abs(dy) > 18 && Math.abs(dy) > Math.abs(dx) * 1.3) {
        swipeStateRef.current = null;
        return;
      }
    }
    if (st.dragging) {
      const clamped = Math.max(-56, Math.min(56, dx * 0.62));
      setSwipeDragX(clamped);
    }
  };

  const finishCardSwipe = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const st = swipeStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    swipeStateRef.current = null;
    setSwipeDragX(0);
    if (cancelled || !st.dragging || disabled) return;

    const dx = e.clientX - st.startX;
    const dt = Math.max(16, performance.now() - st.startT);
    const vx = Math.abs(dx) / dt;
    if (Math.abs(dx) >= 32 || (Math.abs(dx) >= 18 && vx >= 0.35)) {
      suppressPlayClickRef.current = true;
      window.setTimeout(() => {
        suppressPlayClickRef.current = false;
      }, 120);
      onToggleMode();
    }
  };

  useEffect(() => {
    if (prevSwapSeqRef.current !== modeSwapSeq) {
      prevSwapSeqRef.current = modeSwapSeq;
      const outgoing: MovementMode = movementMode === 'STATIONARY' ? 'PROJECTILE' : 'STATIONARY';
      setShuffleGhostMode(outgoing);
      setShuffleSeq((n) => n + 1);
      const frameEl = cardFrameRef.current;
      if (frameEl) {
        frameEl.classList.remove('animate-card-shuffle-in');
        void frameEl.offsetWidth;
        frameEl.classList.add('animate-card-shuffle-in');
      }
      const timer = window.setTimeout(() => {
        setShuffleGhostMode(null);
      }, 540);
      return () => window.clearTimeout(timer);
    }
  }, [modeSwapSeq, movementMode]);

  useEffect(() => {
    if (breaking && canvasRef.current) {
      try {
        setSnapshotUrl(canvasRef.current.toDataURL('image/png'));
      } catch {
        setSnapshotUrl(null);
      }
    } else if (!breaking) {
      setSnapshotUrl(null);
    }
  }, [breaking, canvasRef]);

  const renderStrokeList = (ctx: CanvasRenderingContext2D, W: number, H: number, list: Stroke[]) => {
    ctx.clearRect(0, 0, W, H);
    ctx.lineWidth = Math.max(2, W * 0.0145);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;

    for (let s = 0; s < list.length; s++) {
      const pts = list[s].points;
      const len = pts.length;
      if (len === 0) continue;
      if (len === 1) {
        ctx.beginPath();
        ctx.arc(pts[0].x * W, pts[0].y * H, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(pts[0].x * W, pts[0].y * H);
      for (let i = 1; i < len - 1; i++) {
        const px = pts[i].x * W;
        const py = pts[i].y * H;
        const nx = pts[i + 1].x * W;
        const ny = pts[i + 1].y * H;
        ctx.quadraticCurveTo(px, py, (px + nx) * 0.5, (py + ny) * 0.5);
      }
      const last = pts[len - 1];
      ctx.lineTo(last.x * W, last.y * H);
      ctx.stroke();
    }
  };

  const renderSingleStroke = (ctx: CanvasRenderingContext2D, W: number, H: number, stroke: Stroke) => {
    const pts = stroke.points;
    const len = pts.length;
    if (len === 0) return;
    ctx.lineWidth = Math.max(2, W * 0.0145);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;
    if (len === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x * W, pts[0].y * H, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(pts[0].x * W, pts[0].y * H);
    for (let i = 1; i < len - 1; i++) {
      const px = pts[i].x * W;
      const py = pts[i].y * H;
      const nx = pts[i + 1].x * W;
      const ny = pts[i + 1].y * H;
      ctx.quadraticCurveTo(px, py, (px + nx) * 0.5, (py + ny) * 0.5);
    }
    const last = pts[len - 1];
    ctx.lineTo(last.x * W, last.y * H);
    ctx.stroke();
  };

  const ensureCommittedCanvas = (side: number): HTMLCanvasElement => {
    let off = committedCanvasRef.current;
    if (!off) {
      off = document.createElement('canvas');
      committedCanvasRef.current = off;
    }
    if (off.width !== side || off.height !== side) {
      off.width = side;
      off.height = side;
    }
    return off;
  };

  const redrawCommitted = (list: Stroke[]) => {
    const canvas = canvasRef.current;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return;
    const off = ensureCommittedCanvas(canvas.width);
    const octx = off.getContext('2d');
    if (octx) {
      renderStrokeList(octx, off.width, off.height, list);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(off, 0, 0);
  };

  const flushLiveFrame = () => {
    renderRafRef.current = null;
    const canvas = canvasRef.current;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (erasingRef.current && eraseDirtyRef.current && eraseDraftRef.current) {
      eraseDirtyRef.current = false;
      redrawCommitted(eraseDraftRef.current);
      return;
    }

    const active = activeStrokeRef.current;
    if (active) {
      const off = committedCanvasRef.current;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (off && off.width === canvas.width && off.height === canvas.height) {
        ctx.drawImage(off, 0, 0);
      }
      renderSingleStroke(ctx, canvas.width, canvas.height, active);
    }
  };

  const scheduleLiveFrame = () => {
    if (renderRafRef.current !== null) return;
    renderRafRef.current = window.requestAnimationFrame(flushLiveFrame);
  };

  const updateEraserCursorDom = (
    pt: { x: number; y: number } | null,
    rect?: DOMRect | null,
  ) => {
    const el = eraserCursorElRef.current;
    if (!el) return;
    if (!pt) {
      el.style.opacity = '0';
      return;
    }
    const r = rect ?? cachedRectRef.current ?? canvasRef.current?.getBoundingClientRect();
    if (!r) return;
    el.style.opacity = '1';
    el.style.transform = `translate3d(${(pt.x * r.width).toFixed(1)}px, ${(pt.y * r.height).toFixed(1)}px, 0) translate(-50%, -50%)`;
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const resize = () => {
      cachedRectRef.current = null;
      // Use untransformed layout dimensions (clientWidth/Height) so 3D card shuffle/slam
      // CSS transforms never skew the backing canvas aspect ratio or degrade glyph recognition.
      const cssW = canvas.clientWidth || canvas.getBoundingClientRect().width;
      const cssH = canvas.clientHeight || canvas.getBoundingClientRect().height;
      // Cap DPR at 2 to prevent oversized buffers on 3x phones while keeping crisp ink.
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const side = Math.max(1, Math.round(Math.min(cssW, cssH) * dpr));
      if (canvas.width !== side || canvas.height !== side) {
        canvas.width = side;
        canvas.height = side;
      }
      redrawCommitted(strokesRef.current);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', resize);
      vv.addEventListener('scroll', resize);
    }
    return () => {
      observer.disconnect();
      if (vv) {
        vv.removeEventListener('resize', resize);
        vv.removeEventListener('scroll', resize);
      }
      if (renderRafRef.current !== null) {
        window.cancelAnimationFrame(renderRafRef.current);
        renderRafRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // External history updates (Undo / Redo / Reset / Clear) must cleanly redraw regardless of active tool
    activeStrokeRef.current = null;
    erasingRef.current = false;
    eraseDraftRef.current = null;
    eraseDidModifyRef.current = false;
    eraseDirtyRef.current = false;
    lastErasePtRef.current = null;
    if (renderRafRef.current !== null) {
      window.cancelAnimationFrame(renderRafRef.current);
      renderRafRef.current = null;
    }
    redrawCommitted(strokes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strokes]);

  useEffect(() => {
    // Switching between Draw and Erase tools never mutates stroke history; just clear any mid-gesture draft
    activeStrokeRef.current = null;
    erasingRef.current = false;
    eraseDraftRef.current = null;
    eraseDidModifyRef.current = false;
    eraseDirtyRef.current = false;
    lastErasePtRef.current = null;
    if (drawTool !== 'erase') {
      updateEraserCursorDom(null);
    }
    redrawCommitted(strokesRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawTool]);

  const toNorm = (clientX: number, clientY: number, rect?: DOMRect | null) => {
    const r = rect ?? canvasRef.current!.getBoundingClientRect();
    const w = r.width || 1;
    const h = r.height || 1;
    return {
      x: Math.max(0, Math.min(1, (clientX - r.left) / w)),
      y: Math.max(0, Math.min(1, (clientY - r.top) / h)),
    };
  };

  const applyEraseSweep = (fromPt: { x: number; y: number }, toPt: { x: number; y: number }): boolean => {
    const draft = eraseDraftRef.current;
    if (!draft || draft.length === 0) return false;
    let changed = false;
    const next: Stroke[] = [];
    for (let i = 0; i < draft.length; i++) {
      const res = erasePartialStroke(draft[i], fromPt, toPt, ERASE_RADIUS);
      if (res.changed) changed = true;
      for (let j = 0; j < res.strokes.length; j++) {
        next.push(res.strokes[j]);
      }
    }
    if (changed) {
      eraseDraftRef.current = next;
      eraseDidModifyRef.current = true;
      eraseDirtyRef.current = true;
    }
    return changed;
  };

  const beginStrokeAt = (clientX: number, clientY: number, rect: DOMRect) => {
    if (disabledRef.current) return;
    onPadInteractRef.current();
    cachedRectRef.current = rect;
    const pt = toNorm(clientX, clientY, rect);

    if (drawToolRef.current === 'erase') {
      erasingRef.current = true;
      eraseDraftRef.current = [...strokesRef.current];
      eraseDidModifyRef.current = false;
      eraseDirtyRef.current = false;
      lastErasePtRef.current = pt;
      updateEraserCursorDom(pt, rect);
      if (applyEraseSweep(pt, pt)) {
        scheduleLiveFrame();
      }
      return;
    }

    const now = Date.now();
    const stroke: Stroke = {
      points: [{ x: pt.x, y: pt.y, t: 0 }],
      startedAt: now,
      endedAt: now,
    };
    activeStrokeRef.current = stroke;
    scheduleLiveFrame();
  };

  const extendStrokeAt = (
    coords: ReadonlyArray<{ clientX: number; clientY: number }>,
    rect: DOMRect,
  ) => {
    if (coords.length === 0) return;
    cachedRectRef.current = rect;
    const lastCoord = coords[coords.length - 1];

    if (drawToolRef.current === 'erase' && !disabledRef.current) {
      const pt = toNorm(lastCoord.clientX, lastCoord.clientY, rect);
      updateEraserCursorDom(pt, rect);
      if (erasingRef.current) {
        let prev = lastErasePtRef.current ?? pt;
        let anyChanged = false;
        for (let i = 0; i < coords.length; i++) {
          const cur = toNorm(coords[i].clientX, coords[i].clientY, rect);
          if (applyEraseSweep(prev, cur)) anyChanged = true;
          prev = cur;
        }
        lastErasePtRef.current = prev;
        if (anyChanged) {
          scheduleLiveFrame();
        }
      }
      return;
    }

    const current = activeStrokeRef.current;
    if (!current) return;
    const now = Date.now();
    const tDelta = Math.max(0, now - (current.startedAt ?? now));
    for (let i = 0; i < coords.length; i++) {
      const p = toNorm(coords[i].clientX, coords[i].clientY, rect);
      current.points.push({ x: p.x, y: p.y, t: tDelta });
    }
    current.endedAt = now;
    scheduleLiveFrame();
  };

  const finishStroke = () => {
    cachedRectRef.current = null;
    if (renderRafRef.current !== null) {
      window.cancelAnimationFrame(renderRafRef.current);
      renderRafRef.current = null;
    }
    if (erasingRef.current) {
      erasingRef.current = false;
      const modified = eraseDidModifyRef.current;
      const finalDraft = eraseDraftRef.current;
      eraseDraftRef.current = null;
      eraseDidModifyRef.current = false;
      eraseDirtyRef.current = false;
      lastErasePtRef.current = null;
      if (modified && finalDraft) {
        redrawCommitted(finalDraft);
        onStrokesChangeRef.current([...finalDraft]);
      }
      return;
    }

    const current = activeStrokeRef.current;
    if (!current) return;
    activeStrokeRef.current = null;
    const endedAt = Date.now();
    const immutableStroke: Stroke = {
      points: current.points.map((p) => ({
        x: p.x,
        y: p.y,
        ...(typeof p.t === 'number' ? { t: p.t } : {}),
      })),
      ...(current.stampLabel ? { stampLabel: current.stampLabel } : {}),
      startedAt: current.startedAt ?? endedAt,
      endedAt,
    };
    const nextStrokes = [...strokesRef.current, immutableStroke];
    redrawCommitted(nextStrokes);
    onStrokesChangeRef.current(nextStrokes);
  };

  // Native non-passive TouchEvent listeners on the drawing canvas:
  // prevents iOS Safari scroll/zoom/toolbar-shift and synthetic PointerEvent coordinate drift on iPhone.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const findTrackedTouch = (list: TouchList, id: number): Touch | null => {
      for (let i = 0; i < list.length; i++) {
        if (list[i].identifier === id) return list[i];
      }
      return null;
    };

    const handleNativeTouchStart = (e: TouchEvent) => {
      if (disabledRef.current) return;
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      lastNativeTouchMsRef.current = performance.now();
      if (activeTouchIdRef.current !== null) return;
      const touch = e.changedTouches[0];
      if (!touch) return;
      activeTouchIdRef.current = touch.identifier;
      const rect = canvas.getBoundingClientRect();
      beginStrokeAt(touch.clientX, touch.clientY, rect);
    };

    const handleNativeTouchMove = (e: TouchEvent) => {
      if (activeTouchIdRef.current === null) return;
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      lastNativeTouchMsRef.current = performance.now();
      const tracked =
        findTrackedTouch(e.changedTouches, activeTouchIdRef.current) ??
        findTrackedTouch(e.touches, activeTouchIdRef.current);
      if (!tracked) return;
      const rect = canvas.getBoundingClientRect();
      extendStrokeAt([{ clientX: tracked.clientX, clientY: tracked.clientY }], rect);
    };

    const handleNativeTouchEnd = (e: TouchEvent) => {
      if (activeTouchIdRef.current === null) return;
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      lastNativeTouchMsRef.current = performance.now();
      const ended = findTrackedTouch(e.changedTouches, activeTouchIdRef.current);
      if (!ended && e.touches.length > 0) return;
      activeTouchIdRef.current = null;
      finishStroke();
    };

    canvas.addEventListener('touchstart', handleNativeTouchStart, { passive: false });
    canvas.addEventListener('touchmove', handleNativeTouchMove, { passive: false });
    canvas.addEventListener('touchend', handleNativeTouchEnd, { passive: false });
    canvas.addEventListener('touchcancel', handleNativeTouchEnd, { passive: false });

    return () => {
      canvas.removeEventListener('touchstart', handleNativeTouchStart);
      canvas.removeEventListener('touchmove', handleNativeTouchMove);
      canvas.removeEventListener('touchend', handleNativeTouchEnd);
      canvas.removeEventListener('touchcancel', handleNativeTouchEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isTouchHandledNatively = (pointerType: string) =>
    pointerType === 'touch' &&
    (activeTouchIdRef.current !== null || performance.now() - lastNativeTouchMsRef.current < 1200);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled || isTouchHandledNatively(e.pointerType)) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture quirks on mobile WebKit
    }
    const rect = e.currentTarget.getBoundingClientRect();
    beginStrokeAt(e.clientX, e.clientY, rect);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isTouchHandledNatively(e.pointerType)) return;
    if (drawTool === 'erase' && !disabled) {
      const rect = e.currentTarget.getBoundingClientRect();
      const native = e.nativeEvent as PointerEvent;
      const events =
        e.pointerType !== 'touch' && native.getCoalescedEvents
          ? native.getCoalescedEvents()
          : [native];
      extendStrokeAt(events, rect);
      return;
    }

    if (!activeStrokeRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const native = e.nativeEvent as PointerEvent;
    const events =
      e.pointerType !== 'touch' && native.getCoalescedEvents
        ? native.getCoalescedEvents()
        : [native];
    extendStrokeAt(events, rect);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isTouchHandledNatively(e.pointerType)) return;
    finishStroke();
  };

  const handlePointerLeave = () => {
    if (!erasingRef.current) {
      updateEraserCursorDom(null);
    }
  };

  // Player 1 = Crimson-parchment Projectile card; Player 2 = Cobalt-parchment Projectile card.
  // Stationary cards use illuminated ivory-vellum with antique brass trim for BOTH players.
  const isP1 = activePlayer === 0;
  const getThemeClasses = (mode: MovementMode) =>
    mode === 'STATIONARY'
      ? {
          surface: 'bg-[#fdf8ea] text-[#1f150d]',
          header: 'bg-[#201710] text-[#f4d18b] border-b-[3px] border-[#8b7257]',
          divider: 'border-[#8b7257]',
          strip: 'bg-[#201710] hover:bg-[#312318] text-[#f4d18b]',
          iconFrame: 'border-[#8b7257] bg-[#faf3e2]',
          switchBtn: 'border-[#8b7257] bg-[#201710] text-[#f4d18b]',
          ring: {
            outer: '#120b06',
            mid: '#c6984b',
            inner: '#6c5136',
            pip: '#f4d18b',
          },
        }
      : isP1
        ? {
            surface: 'bg-[#f8ece4] text-[#1f150d]',
            header: 'bg-[#b91c1c] text-[#fbf4e4] border-b-[3px] border-[#7f1d1d]',
            divider: 'border-[#7f1d1d]',
            strip: 'bg-[#7f1d1d] hover:bg-[#991b1b] text-[#fbf4e4]',
            iconFrame: 'border-[#fca5a5] bg-[#faf3e2]',
            switchBtn: 'border-[#fca5a5] bg-[#b91c1c] text-[#fbf4e4]',
            ring: {
              outer: '#120b06',
              mid: '#b91c1c',
              inner: '#5c1814',
              pip: '#f4d18b',
            },
          }
        : {
            surface: 'bg-[#ebeef4] text-[#1f150d]',
            header: 'bg-[#1d4ed8] text-[#fbf4e4] border-b-[3px] border-[#1e3a8a]',
            divider: 'border-[#1e3a8a]',
            strip: 'bg-[#1e3a8a] hover:bg-[#1e40af] text-[#fbf4e4]',
            iconFrame: 'border-[#93c5fd] bg-[#faf3e2]',
            switchBtn: 'border-[#93c5fd] bg-[#1d4ed8] text-[#fbf4e4]',
            ring: {
              outer: '#120b06',
              mid: '#2563eb',
              inner: '#172554',
              pip: '#f4d18b',
            },
          };

  const theme = getThemeClasses(movementMode);
  const cardSurfaceClass = theme.surface;
  const cardHeaderClass = theme.header;
  const cardDividerClass = theme.divider;

  const cardTitle = glyph.element
    ? glyph.forms.first && glyph.forms.last
      ? `${ELEMENT_VISUALS[glyph.element].name} ${FORM_SPECS[glyph.forms.first].displayLabel}→${FORM_SPECS[glyph.forms.last].displayLabel}`
      : glyph.forms.first
        ? `${ELEMENT_VISUALS[glyph.element].name} ${FORM_SPECS[glyph.forms.first].displayLabel}`
        : glyph.forms.last
          ? `${ELEMENT_VISUALS[glyph.element].name} ${FORM_SPECS[glyph.forms.last].displayLabel}`
          : `${ELEMENT_VISUALS[glyph.element].name} ${isStationary ? 'Ward' : 'Bolt'}`
    : 'Untitled Spell';

  const renderCardCloneHalf = (side: 'left' | 'right') => (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 w-full p-[3px] ${cardSurfaceClass} ${
        side === 'left' ? 'animate-card-split-left' : 'animate-card-split-right'
      }`}
      style={{ clipPath: side === 'left' ? LEFT_HALF_CLIP : RIGHT_HALF_CLIP }}
    >
      <PixelCardRingOverlay
        outerColor={theme.ring.outer}
        midColor={theme.ring.mid}
        innerColor={theme.ring.inner}
        pipColor={theme.ring.pip}
        showPips={false}
      />
      <div className={`flex items-center justify-between gap-2 px-3.5 pt-2.5 pb-1.5 sm:px-4 sm:pt-3 sm:pb-2 ${cardHeaderClass}`}>
        <span className="font-px text-[9.5px] sm:text-[10px] leading-tight truncate">{cardTitle}</span>
        <span className="font-px text-[8.5px] sm:text-[9px] flex items-center gap-1.5 shrink-0 whitespace-nowrap">
          {elementVisual ? (
            <>
              <ElementPixelIcon element={elementVisual.elementId} className="w-3.5 h-3.5" />
              <span>{elementVisual.name}</span>
            </>
          ) : (
            <span className="opacity-75">No Effector</span>
          )}
        </span>
      </div>

      <div className="p-2 pt-1.5 pb-0">
        <div className="relative aspect-square w-full border-[3px] border-[#1f150d] bg-[#faf3e2] overflow-hidden">
          {snapshotUrl && (
            <img
              src={snapshotUrl}
              alt=""
              className="absolute inset-0 h-full w-full object-contain"
            />
          )}
        </div>
      </div>

      <div className="flex items-start justify-between gap-2 px-3 py-1.5 sm:px-3.5 sm:py-2 min-h-[50px]">
        <div className="flex items-start gap-2.5">
          <div className="flex flex-col">
            <span className="text-[14px] leading-none text-[#5a422d] whitespace-nowrap">1st (Top)</span>
            <span className="font-px text-[8.5px] sm:text-[9px] mt-1 text-[#1f150d]">
              {glyph.forms.first ? FORM_SPECS[glyph.forms.first].displayLabel : '—'}
            </span>
          </div>
          <div className="flex flex-col">
            <span className="text-[14px] leading-none text-[#5a422d] whitespace-nowrap">2nd (Bot)</span>
            <span className="font-px text-[8.5px] sm:text-[9px] mt-1 text-[#1f150d]">
              {glyph.forms.last ? FORM_SPECS[glyph.forms.last].displayLabel : '—'}
            </span>
          </div>
        </div>
        <div className="text-right leading-tight shrink-0">
          <div className="font-px text-[8.5px] sm:text-[9px] text-[#b91c1c]">BROKEN</div>
          <div className="text-[15px] sm:text-[16px] text-[#5a422d] tabular-nums whitespace-nowrap">
            Stability {glyph.stability.totalPercent}%
          </div>
        </div>
      </div>

      <div
        className={`w-full flex items-center justify-center gap-2 border-t-[3px] px-3 pt-2 pb-3 ${cardDividerClass} ${theme.strip}`}
      >
        <span className="font-px text-[10px] uppercase tracking-wider">{playLabel}</span>
      </div>
    </div>
  );

  const ghostTheme = shuffleGhostMode ? getThemeClasses(shuffleGhostMode) : null;

  return (
    <div className="relative z-10 isolate w-full max-w-[316px] sm:max-w-[348px] mx-auto">
      {/* Active-Player Color-Coded Dashed Play Mat Underneath Card */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -inset-2.5 -z-10 border-[3px] border-dashed translate-y-3 scale-[0.88] transition-colors duration-200 ${
          isP1
            ? 'border-[#b91c1c]/80 bg-[#3a1612]/65'
            : 'border-[#3b82f6]/80 bg-[#141f38]/65'
        }`}
      />

      {/* Mid-Deck Riffle Card Silhouette during exaggerated shuffle */}
      {shuffleGhostMode && (
        <div
          key={`riffle-${shuffleSeq}`}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-[2] animate-card-riffle-mid"
          style={{ filter: 'drop-shadow(4px 4px 0 #0d0805)' }}
        >
          <div
            className={`w-full h-full ${
              isStationary ? 'bg-[#fdf8ea]' : isP1 ? 'bg-[#f8ece4]' : 'bg-[#ebeef4]'
            }`}
            style={{ clipPath: PIXEL_CARD_CLIP_PATH }}
          >
            <PixelCardRingOverlay
              outerColor={theme.ring.outer}
              midColor={theme.ring.mid}
              innerColor={theme.ring.inner}
              pipColor={theme.ring.pip}
              showPips={false}
            />
          </div>
        </div>
      )}

      {/* Outgoing Card Deck Shuffle Ghost */}
      {shuffleGhostMode && ghostTheme && (
        <div
          key={`ghost-${shuffleSeq}`}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-[1] animate-card-shuffle-out"
          style={{ filter: 'drop-shadow(5px 5px 0 #0d0805)' }}
        >
          <div
            className={`relative w-full h-full p-[3px] ${ghostTheme.surface}`}
            style={{ clipPath: PIXEL_CARD_CLIP_PATH }}
          >
            <PixelCardRingOverlay
              outerColor={ghostTheme.ring.outer}
              midColor={ghostTheme.ring.mid}
              innerColor={ghostTheme.ring.inner}
              pipColor={ghostTheme.ring.pip}
              showPips={false}
            />
            <div className={`px-4 pt-3 pb-2 ${ghostTheme.header}`}>
              <span className="font-px text-[10px]">
                {shuffleGhostMode === 'STATIONARY' ? 'Stationary Card' : 'Projectile Card'}
              </span>
            </div>
            <div className="p-2.5">
              <div className="aspect-square w-full border-[3px] border-[#1f150d] bg-[#faf3e2]/90 flex items-center justify-center">
                <img
                  src={
                    shuffleGhostMode === 'STATIONARY'
                      ? SIGIL_COVER_IMAGES['aug-pos-station']
                      : SIGIL_COVER_IMAGES['aug-pos-projection']
                  }
                  alt=""
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 object-contain opacity-50"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Active Interactive Card (wrapped in drop-shadow filter so retro offset shadow tracks stepped corners) */}
      <div
        style={{
          filter: breaking
            ? undefined
            : isP1
              ? 'drop-shadow(5px 5px 0 #1f0a08)'
              : 'drop-shadow(5px 5px 0 #0a1222)',
        }}
      >
        <div
          ref={cardFrameRef}
          data-tutorial-target="spell-card"
          onPointerDown={handleCardSwipeDown}
          onPointerMove={handleCardSwipeMove}
          onPointerUp={(e) => finishCardSwipe(e, false)}
          onPointerCancel={(e) => finishCardSwipe(e, true)}
          style={{
            clipPath: PIXEL_CARD_CLIP_PATH,
            ...(swipeDragX !== 0
              ? {
                  transform: `translateX(${swipeDragX}px) rotate(${(swipeDragX * 0.08).toFixed(2)}deg)`,
                  transition: 'none',
                }
              : undefined),
          }}
          className={`relative w-full p-[3px] transition-colors duration-150 select-none overflow-hidden ${cardSurfaceClass} ${
            shaking ? 'animate-card-shake' : ''
          } ${slamming && !breaking ? 'animate-card-slam' : ''} ${
            shuffleGhostMode && !slamming && !breaking ? 'animate-card-shuffle-in' : ''
          } ${breaking ? 'opacity-0 pointer-events-none' : ''}`}
        >
          <PixelCardRingOverlay
            outerColor={theme.ring.outer}
            midColor={theme.ring.mid}
            innerColor={theme.ring.inner}
            pipColor={theme.ring.pip}
          />
          {/* Progressive Stability Fracture Tells (hidden before stability is introduced in tutorial) */}
          {!disableCracks && (strokes.length > 0 || glyph.element) && (
            <StabilityCrackOverlay
              stabilityPercent={glyph.stability.totalPercent}
              variant="card"
              protectDrawingArea
            />
          )}
          {/* Card Header (swipeable left/right to shuffle mode) */}
          <div
            className={`flex items-start justify-between gap-2 px-3.5 pt-2.5 pb-1.5 sm:px-4 sm:pt-3 sm:pb-2 mland:px-2.5 mland:pt-1.5 mland:pb-1 touch-pan-y cursor-grab active:cursor-grabbing ${cardHeaderClass}`}
          >
            <div className="min-w-0 flex-1">
              <ExpandableText
                text={cardTitle}
                className="font-px text-[9.5px] sm:text-[10px] mland:text-[7.5px] leading-tight"
              />
            </div>
            <span className="font-px text-[8.5px] sm:text-[9px] mland:text-[7px] flex items-center gap-1.5 mland:gap-1 shrink-0 whitespace-nowrap">
              {elementVisual ? (
                <>
                  <ElementPixelIcon element={elementVisual.elementId} className="w-3.5 h-3.5 mland:w-3 mland:h-3" />
                  <span>{elementVisual.name}</span>
                </>
              ) : (
                <span className="opacity-80">No Effector</span>
              )}
            </span>
          </div>

          {/* Dedicated Utility Toolbar Strip (docked above pad so it never overlaps N guide box) */}
          {toolbarOverlay && (
            <div data-card-toolbar="true" className="px-2 pt-2 mland:px-1.5 mland:pt-1 flex items-center justify-end">
              {toolbarOverlay}
            </div>
          )}

          {/* Drawing Pad (warm vellum backing, alpha-only recognition preserved) */}
          <div className="p-2 pt-1.5 pb-0 mland:p-1.5 mland:pt-1 mland:pb-0">
            <div
              data-draw-pad="true"
              className={`relative aspect-square w-full border-[3px] mland:border-2 bg-[#faf3e2] overflow-hidden touch-none overscroll-none transition-colors ${
                drawTool === 'erase'
                  ? 'border-[#d62828]'
                  : isStationary
                    ? 'border-[#6c5136]'
                    : isP1
                      ? 'border-[#7f1d1d]'
                      : 'border-[#1e3a8a]'
              }`}
            >
              <svg
                className="pointer-events-none absolute inset-0 h-full w-full"
                viewBox="0 0 100 100"
                fill="none"
                aria-hidden="true"
              >
                {showGuides && (
                  <g stroke={isStationary ? '#b59e7d' : isP1 ? '#c7928b' : '#8ea6c7'} strokeWidth="1.5">
                    <rect
                      x="36"
                      y="36"
                      width="28"
                      height="28"
                      strokeDasharray="3 3"
                      vectorEffect="non-scaling-stroke"
                    />
                    <rect x="46" y="6" width="8" height="8" vectorEffect="non-scaling-stroke" />
                    <rect x="86" y="46" width="8" height="8" vectorEffect="non-scaling-stroke" />
                    <rect x="46" y="86" width="8" height="8" vectorEffect="non-scaling-stroke" />
                    <rect x="6" y="46" width="8" height="8" vectorEffect="non-scaling-stroke" />
                    <path
                      d="M16 19h6M19 16v6M78 19h6M81 16v6M16 81h6M19 78v6M78 81h6M81 78v6"
                      vectorEffect="non-scaling-stroke"
                    />
                    <line
                      x1="6"
                      y1="50"
                      x2="24"
                      y2="50"
                      stroke={isStationary ? '#dfd2b5' : isP1 ? '#e2c1bc' : '#c2cfe2'}
                      strokeDasharray="2 3"
                      vectorEffect="non-scaling-stroke"
                    />
                    <line
                      x1="76"
                      y1="50"
                      x2="94"
                      y2="50"
                      stroke={isStationary ? '#dfd2b5' : isP1 ? '#e2c1bc' : '#c2cfe2'}
                      strokeDasharray="2 3"
                      vectorEffect="non-scaling-stroke"
                    />
                  </g>
                )}

                {/* Box-free ghost draw previews (Draw Guide mode) */}
                {ghostPreviews &&
                  (Object.entries(ghostPreviews) as Array<[SlotKey, string | undefined]>).map(
                    ([slot, mlLabel]) => {
                      if (!mlLabel) return null;
                      // Avoid double-rendering if tutorial already renders a highlighted preview for this slot
                      if (highlightedSet.has(slot) && slotPreviews?.[slot]) return null;
                      const seg = reading?.sigils[slot];
                      const slotSatisfied = Boolean(
                        seg && !seg.weak && seg.role === SLOT_ROLE[slot] && seg.mlLabel === mlLabel,
                      );
                      if (slotSatisfied) return null;
                      const previewStrokes = buildStampStrokes(slot, mlLabel);
                      const strokeHex = isStationary ? '#5a422d' : isP1 ? '#991b1b' : '#1e40af';
                    return (
                      <g key={`ghost-prev-${slot}-${mlLabel}`} opacity={seg ? 0.14 : 0.34}>
                        {previewStrokes.map((st, sIdx) => {
                          if (st.points.length < 2) return null;
                          const d = st.points
                            .map(
                              (pt, pIdx) =>
                                `${pIdx === 0 ? 'M' : 'L'} ${(pt.x * 100).toFixed(2)} ${(pt.y * 100).toFixed(2)}`,
                            )
                            .join(' ');
                          return (
                            <path
                              key={`gp-${slot}-${sIdx}`}
                              d={d}
                              fill="none"
                              stroke={strokeHex}
                              strokeWidth="2.1"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          );
                        })}
                      </g>
                    );
                  },
                )}

              {reading &&
                Object.values(reading.sigils).map((sg) => {
                  if (!sg) return null;
                  const isHighlighted = highlightedSet.has(sg.slot);
                  const strokeColor =
                    isHighlighted || sg.weak
                      ? '#d62828'
                      : isStationary
                        ? '#111111'
                        : isP1
                          ? '#7f1d1d'
                          : '#1e3a8a';
                  return (
                    <g key={`seg-${sg.slot}`}>
                      <rect
                        x={sg.box.x * 100}
                        y={sg.box.y * 100}
                        width={sg.box.w * 100}
                        height={sg.box.h * 100}
                        stroke={strokeColor}
                        strokeWidth={isHighlighted ? '3' : sg.weak ? '2' : '1.5'}
                        strokeDasharray={!isHighlighted && sg.weak ? '3 2' : undefined}
                        fill={
                          isHighlighted
                            ? 'rgba(214,40,40,0.12)'
                            : sg.weak
                              ? 'rgba(214,40,40,0.06)'
                              : 'none'
                        }
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                  );
                })}

              {reading?.stray.map((b, idx) => (
                <rect
                  key={`stray-${idx}`}
                  x={b.x * 100}
                  y={b.y * 100}
                  width={b.w * 100}
                  height={b.h * 100}
                  stroke="#d62828"
                  strokeWidth="1.5"
                  strokeDasharray="3 3"
                  vectorEffect="non-scaling-stroke"
                />
              ))}

              {highlightedSlots.map((slot) => {
                const seg = reading?.sigils[slot];
                const previewMlLabel = slotPreviews?.[slot];
                const isEffectorPreview = slot === 'C' && Boolean(previewMlLabel);
                const slotSatisfied = Boolean(
                  seg &&
                    !seg.weak &&
                    seg.role === SLOT_ROLE[slot] &&
                    (!isEffectorPreview || seg.mlLabel === previewMlLabel),
                );
                const previewStrokes =
                  previewMlLabel && !slotSatisfied
                    ? buildStampStrokes(slot, previewMlLabel)
                    : null;
                const box = previewStrokes ? SLOT_GUIDE_BOX[slot] : seg ? seg.box : SLOT_GUIDE_BOX[slot];
                const pad = !previewStrokes && seg ? 0.45 : 0.8;
                const x = Math.max(0.5, box.x * 100 - pad);
                const y = Math.max(0.5, box.y * 100 - pad);
                const w = Math.min(99 - x, box.w * 100 + pad * 2);
                const h = Math.min(99 - y, box.h * 100 + pad * 2);
                const previewScale = isEffectorPreview ? 1.38 : 1;
                const previewCenterX = (SLOT_GUIDE_BOX[slot].x + SLOT_GUIDE_BOX[slot].w / 2) * 100;
                const previewCenterY = (SLOT_GUIDE_BOX[slot].y + SLOT_GUIDE_BOX[slot].h / 2) * 100;

                return (
                  <g key={`hl-${slot}`}>
                    <g className="animate-sigil-pulse">
                      <rect
                        x={x}
                        y={y}
                        width={w}
                        height={h}
                        fill="rgba(214, 40, 40, 0.14)"
                        stroke="#d62828"
                        strokeWidth="3.5"
                        strokeDasharray={seg && !previewStrokes ? undefined : '4 2'}
                        vectorEffect="non-scaling-stroke"
                      />
                      <rect
                        x={x}
                        y={Math.max(1, y - 6.5)}
                        width={Math.max(10, slot.length * 4.5 + 5)}
                        height="6.5"
                        fill="#d62828"
                      />
                      <text
                        x={x + 1.5}
                        y={Math.max(5.5, y - 1.8)}
                        fill="#ffffff"
                        fontSize="4.6"
                        fontFamily="'Press Start 2P', monospace"
                      >
                        {slot}
                      </text>
                    </g>

                    {previewStrokes && (
                      <g opacity={seg ? (isEffectorPreview ? 0.34 : 0.18) : isEffectorPreview ? 0.48 : 0.36}>
                        {previewStrokes.map((st, sIdx) => {
                          if (st.points.length < 2) return null;
                          const d = st.points
                            .map((pt, pIdx) => {
                              const px = previewCenterX + (pt.x * 100 - previewCenterX) * previewScale;
                              const py = previewCenterY + (pt.y * 100 - previewCenterY) * previewScale;
                              return `${pIdx === 0 ? 'M' : 'L'} ${px.toFixed(2)} ${py.toFixed(2)}`;
                            })
                            .join(' ');
                          return (
                            <path
                              key={`prev-${slot}-${sIdx}`}
                              d={d}
                              fill="none"
                              stroke="#991b1b"
                              strokeWidth={isEffectorPreview ? '2.35' : '2.1'}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          );
                        })}
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>

            <canvas
              ref={canvasRef}
              aria-label={
                drawTool === 'erase'
                  ? 'Spell glyph drawing pad (erase mode)'
                  : 'Spell glyph drawing pad'
              }
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
              onPointerLeave={handlePointerLeave}
              style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
              className={`absolute inset-0 h-full w-full touch-none select-none ${
                drawTool === 'erase' ? 'cursor-none' : 'cursor-crosshair'
              }`}
            />

            {drawTool === 'erase' && !disabled && (
              <div
                ref={eraserCursorElRef}
                aria-hidden="true"
                className="pointer-events-none absolute left-0 top-0 rounded-full border-2 border-dashed border-[#d62828] bg-[#fef2f2]/45 will-change-transform"
                style={{
                  transform: 'translate3d(-999px, -999px, 0) translate(-50%, -50%)',
                  opacity: 0,
                  width: `${ERASE_RADIUS * 200}%`,
                  height: `${ERASE_RADIUS * 200}%`,
                }}
              />
            )}
          </div>
        </div>

        {/* Unified Card Mode Plate + Forms & Stability Readout (Swipe left/right swaps mode) */}
        <div
          data-tutorial-target="card-shuffle"
          title="Swipe left or right on the card to switch between Projectile and Stationary mode"
          className="px-2 pt-2 pb-2 mland:px-1.5 mland:pt-1 mland:pb-1 touch-pan-y cursor-grab active:cursor-grabbing"
        >
          <div
            className={`border-[2.5px] mland:border-2 overflow-hidden ${
              isStationary
                ? 'border-[#6c5136] bg-[#faf3e2]'
                : isP1
                  ? 'border-[#7f1d1d] bg-[#faf3e2]'
                  : 'border-[#1e3a8a] bg-[#faf3e2]'
            }`}
          >
            {/* Integrated Mode Emblem Banner */}
            <div
              className={`px-2.5 py-1.5 mland:px-1.5 mland:py-1 flex items-center justify-between gap-2 mland:gap-1 border-b-[2px] ${
                isStationary
                  ? 'border-[#6c5136] bg-[#201710] text-[#f4d18b]'
                  : isP1
                    ? 'border-[#7f1d1d] bg-[#991b1b] text-[#fbf4e4]'
                    : 'border-[#1e3a8a] bg-[#1d4ed8] text-[#fbf4e4]'
              }`}
            >
              <span className="flex items-center gap-2 mland:gap-1 min-w-0">
                <span className="inline-flex items-center justify-center border border-[#8b7257] bg-[#faf3e2] p-0.5 shrink-0">
                  <img
                    src={
                      isStationary
                        ? SIGIL_COVER_IMAGES['aug-pos-station']
                        : SIGIL_COVER_IMAGES['aug-pos-projection']
                    }
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="w-4 h-4 mland:w-3 mland:h-3 object-contain"
                  />
                </span>
                <span className="font-px text-[8px] sm:text-[8.5px] mland:text-[6.5px] tracking-wider leading-none shrink-0">
                  {isStationary ? 'STATIONARY' : 'PROJECTILE'}
                </span>
                {isStationary && wallStreak >= 1 && (
                  <span className="text-[13px] mland:text-[10px] leading-none text-[#fca5a5] truncate">
                    {wallStreak >= 2 ? '· Overload 10 HP!' : '· -25% Guard'}
                  </span>
                )}
              </span>
              <span
                className={`font-px text-[6.5px] sm:text-[7px] mland:text-[5.5px] tracking-wider whitespace-nowrap shrink-0 px-1.5 mland:px-1 py-0.5 border ${
                  isStationary
                    ? 'border-[#8b7257]/70 bg-[#35261a] text-[#f4d18b]'
                    : 'border-white/35 bg-black/20 text-[#fbf4e4]'
                }`}
              >
                ◄ SWIPE ►
              </span>
            </div>

            {/* Card Forms & Solidity Row */}
            <div
              className={`px-2.5 py-2 mland:px-1.5 mland:py-1 flex items-center justify-between gap-2 mland:gap-1 ${
                isStationary ? 'bg-[#faf3e2]' : isP1 ? 'bg-[#faf1e8]' : 'bg-[#f4f3ec]'
              }`}
            >
              <div className="flex items-start gap-3 mland:gap-2">
                <div className="flex flex-col">
                  <span
                    className={`text-[13.5px] mland:text-[10.5px] leading-none whitespace-nowrap ${
                      isStationary ? 'text-[#5a422d]' : isP1 ? 'text-[#7f1d1d]' : 'text-[#1e3a8a]'
                    }`}
                  >
                    1st (Top)
                  </span>
                  <span className="font-px text-[8.5px] sm:text-[9px] mland:text-[6.5px] mt-1 mland:mt-0.5 text-[#1f150d]">
                    {glyph.forms.first ? FORM_SPECS[glyph.forms.first].displayLabel : '—'}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span
                    className={`text-[13.5px] mland:text-[10.5px] leading-none whitespace-nowrap ${
                      isStationary ? 'text-[#5a422d]' : isP1 ? 'text-[#7f1d1d]' : 'text-[#1e3a8a]'
                    }`}
                  >
                    2nd (Bot)
                  </span>
                  <span className="font-px text-[8.5px] sm:text-[9px] mland:text-[6.5px] mt-1 mland:mt-0.5 text-[#1f150d]">
                    {glyph.forms.last ? FORM_SPECS[glyph.forms.last].displayLabel : '—'}
                  </span>
                </div>
              </div>

              <div className="text-right leading-tight shrink-0">
                <div
                  className={`font-px text-[8.5px] sm:text-[9px] mland:text-[6.5px] ${
                    glyph.solid ? 'text-[#3f6b28]' : 'text-[#b45309]'
                  }`}
                >
                  {glyph.solid ? 'SOLID' : 'UNSOLID'}
                </div>
                <div className="text-[14.5px] sm:text-[15.5px] mland:text-[11px] text-[#5a422d] tabular-nums whitespace-nowrap">
                  Stability{' '}
                  <strong style={{ color: crackMeta.color }}>{glyph.stability.totalPercent}%</strong>
                  <span className="text-[13px] mland:hidden" style={{ color: crackMeta.color }}>
                    {' · '}
                    {crackMeta.label}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Card Bottom Strip: Taller Integrated Play Card Button (extra pb clears bottom stepped corners) */}
        <button
          ref={playBtnRef}
          type="button"
          data-tutorial-target="play-card-btn"
          onClick={() => {
            if (suppressPlayClickRef.current) {
              suppressPlayClickRef.current = false;
              return;
            }
            if (onPlayCard) {
              onPlayCard();
            } else {
              onToggleMode();
            }
          }}
          disabled={onPlayCard ? playDisabled : disabled}
          title="Click to play card · Swipe left or right on card to shuffle Projectile / Stationary"
          className={`w-full flex items-center justify-center gap-2 mland:gap-1.5 border-t-[3px] mland:border-t-2 px-4 mland:px-2 pt-3.5 pb-4 sm:pt-4 sm:pb-4.5 mland:py-1.5 min-h-[54px] sm:min-h-[58px] mland:min-h-[34px] font-px text-[10.5px] sm:text-[11.5px] mland:text-[8px] tracking-wider uppercase whitespace-nowrap overflow-hidden transition-colors touch-pan-y cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${cardDividerClass} ${
            onPlayCard
              ? isStationary
                ? playReady
                  ? 'bg-[#201710] hover:bg-[#312318] text-[#f4d18b]'
                  : 'bg-[#efe0c2] text-[#6c5136]'
                : playReady
                  ? isP1
                    ? 'bg-[#b91c1c] hover:bg-[#991b1b] text-[#fbf4e4]'
                    : 'bg-[#1d4ed8] hover:bg-[#1e40af] text-[#fbf4e4]'
                  : isP1
                    ? 'bg-[#f2d6cf] text-[#7f1d1d]'
                    : 'bg-[#d6deec] text-[#1e3a8a]'
              : theme.strip
          }`}
        >
          <span className="shrink-0 leading-none">▶</span>
          <span className="min-w-0 truncate leading-none">{playLabel}</span>
        </button>
        </div>
      </div>

      {/* Instability Failure: Card Breaks Cleanly in Two */}
      {breaking && (
        <div className="pointer-events-none absolute inset-0 z-30">
          {renderCardCloneHalf('left')}
          {renderCardCloneHalf('right')}

          {/* Chunky 2D Angular Fracture Lightning Wedge down center */}
          <svg
            viewBox="0 0 100 130"
            preserveAspectRatio="none"
            className="animate-crack-flash absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <polygon
              points="49,0 55,0 49,23 59,44 48,68 60,91 51,112 55,130 49,130 43,112 52,91 40,68 51,44 42,23"
              fill="#120b06"
            />
            <polygon
              points="51,0 53,0 47,23 56,44 45,68 57,91 48,112 53,130 50,130 45,112 54,91 42,68 53,44 44,23"
              fill="#ef4444"
            />
            <polygon points="36,34 42,38 38,44" fill="#120b06" stroke="#fbf4e4" strokeWidth="1" />
            <polygon points="61,58 67,62 62,68" fill="#ef4444" stroke="#120b06" strokeWidth="1" />
            <polygon points="37,86 43,89 39,96" fill="#ef4444" stroke="#120b06" strokeWidth="1" />
            <polygon points="59,102 65,105 61,112" fill="#120b06" stroke="#fbf4e4" strokeWidth="1" />
          </svg>

          {/* Shattered Roll Notice */}
          <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 border-[3px] border-[#d62828] bg-[#201710]/95 text-[#fbf4e4] px-3 py-2.5 text-center pixel-shadow-red">
            <div className="font-px text-[11px] text-[#fca5a5]">CARD SHATTERED!</div>
            {breakReason && (
              <div className="mt-1 text-[17px] text-[#efe0c2] tabular-nums">{breakReason}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const SpellCard = React.memo(SpellCardInner);
