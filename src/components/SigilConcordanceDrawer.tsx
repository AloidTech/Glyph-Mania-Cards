import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CANONICAL_SIGIL_STROKES } from '../engine/glyphRecognizer';
import {
  CARDINAL_SLOTS,
  computeElementStunPenaltySec,
  computeStunCastTimePenaltySec,
  DIAGONAL_SLOTS,
  ELEMENT_EFFECTS,
  ELEMENT_VISUALS,
  FORM_SPECS,
  formatSecondsShort,
  getTimeBracketStunMultiplier,
  SIGIL_COVER_IMAGES,
  SIGIL_TABLE,
} from '../engine/sigilRegistry';
import {
  ELEMENT_INTERACTIONS,
  FORM_INTERACTIONS,
  POWER_SURGE_DAMAGE_MULT,
  STATIONARY_FORTIFICATION_MULT,
} from '../engine/clashEngine';
import { retroAudio } from '../engine/audio';
import type { ElementId, FormKey, MovementMode, SlotKey, SpellFormKey } from '../engine/types';
import {
  DamagePixelIcon,
  DurationPixelIcon,
  ElementPixelIcon,
  FormPixelIcon,
  PiercePixelIcon,
  ShieldAnchorPixelIcon,
  SpeedPixelIcon,
  StationaryModeIcon,
  StatusEffectPixelIcon,
} from './PixelIcons';

type ConcordanceCategory = 'effector' | 'form' | 'position' | 'mode';

interface ConcordanceEntry {
  index: string;
  mlLabel: string;
  name: string;
  category: ConcordanceCategory;
  categoryLabel: string;
  slotLabel: string;
  validSlots: SlotKey[];
  accentColor: string;
  coverSrc: string;
  drawable: boolean;
  elementId?: ElementId;
  formKey?: FormKey;
  modeId?: MovementMode;
  description: string;
  drawingTip: string;
  tacticalNote: string;
}

const CONCORDANCE_ENTRIES: ConcordanceEntry[] = [
  // ── 01–04: Core Elemental Effectors ──
  {
    index: '01',
    mlLabel: 'eff-fire',
    name: SIGIL_TABLE['eff-fire'].displayLabel,
    category: 'effector',
    categoryLabel: 'Effector',
    slotLabel: 'Center (C)',
    validSlots: ['C'],
    accentColor: ELEMENT_VISUALS.FIRE.primaryColor,
    coverSrc: SIGIL_COVER_IMAGES['eff-fire'],
    drawable: true,
    elementId: 'FIRE',
    description: SIGIL_TABLE['eff-fire'].description,
    drawingTip:
      'Draw the curled lower-left spiral base sweeping up into the left tongue, then draw the tall central flame tongue and curved right outer tongue.',
    tacticalNote:
      'Highest thermal burn pressure (22 base DMG + 4/tick Burning). Pairs with Compress for massive rapid-tick Burning (×1.85 power, 0.55× interval) or Whirl for extended wave duration.',
  },
  {
    index: '02',
    mlLabel: 'eff-water',
    name: SIGIL_TABLE['eff-water'].displayLabel,
    category: 'effector',
    categoryLabel: 'Effector',
    slotLabel: 'Center (C)',
    validSlots: ['C'],
    accentColor: ELEMENT_VISUALS.WATER.primaryColor,
    coverSrc: SIGIL_COVER_IMAGES['eff-water'],
    drawable: true,
    elementId: 'WATER',
    description: SIGIL_TABLE['eff-water'].description,
    drawingTip:
      'Draw three stacked horizontal wave lines staggered from short (top) to long (bottom), each curling upward into a small spiral on the right end.',
    tacticalNote:
      'Balanced kinetic impact (18 DMG) with Soaked / Slowed status ticks. Reliable with Dash or Condense for steady pressure.',
  },
  {
    index: '03',
    mlLabel: 'eff-earth',
    name: SIGIL_TABLE['eff-earth'].displayLabel,
    category: 'effector',
    categoryLabel: 'Effector',
    slotLabel: 'Center (C)',
    validSlots: ['C'],
    accentColor: ELEMENT_VISUALS.EARTH.primaryColor,
    coverSrc: SIGIL_COVER_IMAGES['eff-earth'],
    drawable: true,
    elementId: 'EARTH',
    description: SIGIL_TABLE['eff-earth'].description,
    drawingTip:
      'Draw a sturdy stone block with a flat base, straight left edge, slanted right edge, and two crisp V-shaped cracks notched into the top rim.',
    tacticalNote:
      'Highest base hit damage (25 DMG) plus Quake Stun, which deducts -4s from the opponent’s next-turn cast timer (scaled by Form duration: Dash -4s, Condense -4.5s, Compress -5s, Whirl -8s).',
  },
  {
    index: '04',
    mlLabel: 'eff-air',
    name: SIGIL_TABLE['eff-air'].displayLabel,
    category: 'effector',
    categoryLabel: 'Effector',
    slotLabel: 'Center (C)',
    validSlots: ['C'],
    accentColor: ELEMENT_VISUALS.AIR.primaryColor,
    coverSrc: SIGIL_COVER_IMAGES['eff-air'],
    drawable: true,
    elementId: 'AIR',
    description: SIGIL_TABLE['eff-air'].description,
    drawingTip:
      'Draw three curled spirals arranged in an inverted triangle: upper-left, upper-right, and lower-center.',
    tacticalNote:
      'Fastest tick cadence (0.4s interval) via Gale Shear plus horizontal Wind Pushback and a light -2s base Stun (scaled by Form duration; -6s+ when Clash-Boosted).',
  },
  {
    index: '05',
    mlLabel: 'eff-lighting',
    name: SIGIL_TABLE['eff-lighting'].displayLabel,
    category: 'effector',
    categoryLabel: 'Effector',
    slotLabel: 'Center (C)',
    validSlots: ['C'],
    accentColor: ELEMENT_VISUALS.LIGHTNING.primaryColor,
    coverSrc: SIGIL_COVER_IMAGES['eff-lighting'],
    drawable: true,
    elementId: 'LIGHTNING',
    description: SIGIL_TABLE['eff-lighting'].description,
    drawingTip:
      'Draw three parallel downward-slanted zigzag bolts side by side, each angling down-right, hooking back left, then finishing down-right.',
    tacticalNote:
      'Conductive light-blue electricity (20 DMG) with Static Shock (-3s base Stun at 30s bracket). Tears through Water (0.88×) and Air (0.92×), but is grounded by solid Earth (1.42×).',
  },

  // ── Diagonal Form Augmentors ──
  {
    index: '06',
    mlLabel: 'aug-form-dash',
    name: SIGIL_TABLE['aug-form-dash'].displayLabel,
    category: 'form',
    categoryLabel: 'Form',
    slotLabel: 'Corners (NW · NE · SW · SE)',
    validSlots: [...DIAGONAL_SLOTS],
    accentColor: '#1f4e45',
    coverSrc: SIGIL_COVER_IMAGES['aug-form-dash'],
    drawable: true,
    formKey: 'dash',
    description: SIGIL_TABLE['aug-form-dash'].description,
    drawingTip:
      'Draw three crisp parallel diagonal slashes (///) slanting from bottom-left to top-right inside a diagonal corner slot.',
    tacticalNote:
      'High-velocity blitz form (×1.32 hit, ×1.48 speed, 2× pierce, faster ×0.85 cadence). Cleaves right through Whirl waves (×1.20) before they form, but stalls against dense Compress spheres (×0.84). Leaving forms blank casts a neutral Bolt (×1.00).',
  },
  {
    index: '07',
    mlLabel: 'aug-form-whirl',
    name: SIGIL_TABLE['aug-form-whirl'].displayLabel,
    category: 'form',
    categoryLabel: 'Form',
    slotLabel: 'Corners (NW · NE · SW · SE)',
    validSlots: [...DIAGONAL_SLOTS],
    accentColor: '#1f4e45',
    coverSrc: SIGIL_COVER_IMAGES['aug-form-whirl'],
    drawable: true,
    formKey: 'whirl',
    description: SIGIL_TABLE['aug-form-whirl'].description,
    drawingTip:
      'Draw a clean closed circle with a single horizontal line slicing straight through the middle and extending slightly past both rims (⊖).',
    tacticalNote:
      'Launches a rolling wave current with smaller initial impact (×0.45) that lasts twice as long (×2.00 duration -> Earth Stun -8s), crashing with continuous Wave Current surges while keeping elemental effects at ×1.00.',
  },
  {
    index: '08',
    mlLabel: 'aug-form-condense',
    name: SIGIL_TABLE['aug-form-condense'].displayLabel,
    category: 'form',
    categoryLabel: 'Form',
    slotLabel: 'Corners (NW · NE · SW · SE)',
    validSlots: [...DIAGONAL_SLOTS],
    accentColor: '#1f4e45',
    coverSrc: SIGIL_COVER_IMAGES['aug-form-condense'],
    drawable: true,
    formKey: 'condense',
    description: SIGIL_TABLE['aug-form-condense'].description,
    drawingTip:
      'Draw a wall bar along the outer corner with the shaft and sharp arrowhead pointing inward toward the center element (rotates to match NW, NE, SW, or SE).',
    tacticalNote:
      'Forges a piercing arrow/spear with the highest initial hit damage (×1.65) and inflicts Bleeding (low continuous 2 DMG ticks for 3.0s) across up to 3 targets.',
  },
  {
    index: '09',
    mlLabel: 'aug-form-compress',
    name: SIGIL_TABLE['aug-form-compress'].displayLabel,
    category: 'form',
    categoryLabel: 'Form',
    slotLabel: 'Corners (NW · NE · SW · SE)',
    validSlots: [...DIAGONAL_SLOTS],
    accentColor: '#1f4e45',
    coverSrc: SIGIL_COVER_IMAGES['aug-form-compress'],
    drawable: true,
    formKey: 'compress',
    description: SIGIL_TABLE['aug-form-compress'].description,
    drawingTip:
      'Draw a flat outer wall bar with a straight shaft pressing inward toward the center (⊣ rotated to match NW, NE, SW, or SE), with no arrowhead.',
    tacticalNote:
      'Dense pressurized sphere dealing strong initial damage (×1.25, below Condense) while massively boosting status effect power (×1.85) and tick speed (0.55× interval). Strongest status amplifier.',
  },

  // ── 10: Positional Anchor ──
  {
    index: '10',
    mlLabel: 'aug-position',
    name: 'Position Anchor',
    category: 'position',
    categoryLabel: 'Position Anchor',
    slotLabel: 'Cardinals (N · E · S · W)',
    validSlots: [...CARDINAL_SLOTS],
    accentColor: '#2b1f14',
    coverSrc: SIGIL_COVER_IMAGES['aug-position'],
    drawable: true,
    description:
      'Cardinal stability anchor drawn along the card edges. Each occupied cardinal adds +7.5% cast stability (up to +30% across all four).',
    drawingTip:
      'Draw a clean arrow pointing outward in the direction of its cardinal slot (N ↑, E →, S ↓, W ←) without a back wall bar.',
    tacticalNote:
      'Essential for stabilizing complex two-stage spells. Fill all 4 cardinal anchors to guarantee maximum Stage 2 stability (+30%).',
  },

  // ── 11–12: Phenomenon Card Modes ──
  {
    index: '11',
    mlLabel: 'aug-pos-projection',
    name: 'Projectile Mode',
    category: 'mode',
    categoryLabel: 'Card Mode',
    slotLabel: 'Card Mode Strip (Shuffle)',
    validSlots: ['C'],
    accentColor: '#7c2d12',
    coverSrc: SIGIL_COVER_IMAGES['aug-pos-projection'],
    drawable: false,
    modeId: 'PROJECTILE',
    description:
      'Launches your resolved elemental phenomenon across the arena toward the opposing wizard, opening a Reaction Window where they can Take Hit or draft a Counter-Cast.',
    drawingTip:
      'Select Projectile Mode by clicking the Shuffle strip at the bottom of the Spell Card (red theme for Player 1, blue theme for Player 2). Combine with any Effector and Form pairs.',
    tacticalNote:
      'Delivers 100% direct hit damage plus Stage 2 payloads. Overpowering a rival Projectile in a clash triggers a +35% Power Surge; breaching a Stationary Wall deals normal 1.0× base damage (no surge).',
  },
  {
    index: '12',
    mlLabel: 'aug-pos-station',
    name: 'Stationary Mode',
    category: 'mode',
    categoryLabel: 'Card Mode',
    slotLabel: 'Card Mode Strip (Shuffle)',
    validSlots: ['C', ...CARDINAL_SLOTS],
    accentColor: '#201710',
    coverSrc: SIGIL_COVER_IMAGES['aug-pos-station'],
    drawable: false,
    modeId: 'STATIONARY',
    description:
      'Rotates the phenomenon straight upward into a standing vertical Elemental Wall at your side of the arena. Deals 0 damage to the opponent and gains ×1.35 clash fortification.',
    drawingTip:
      'Select Stationary Mode by clicking the Shuffle strip at the bottom of the Spell Card (monochrome ink theme).',
    tacticalNote:
      'Premier defensive counter: ×1.35 collision power to nullify incoming projectiles cleanly (never rebounds or gains a boost). Standing Stationary phenomena run the exact same Element/Form clash matrix on future turns and shatter immediately after blocking one spell.',
  },
];

const CLASH_ELEMENTS: ElementId[] = ['FIRE', 'WATER', 'EARTH', 'AIR', 'LIGHTNING'];
const CLASH_FORMS: SpellFormKey[] = ['dash', 'whirl', 'condense', 'compress', 'base'];
const CLASH_FORM_LABELS: Record<SpellFormKey, string> = {
  dash: 'Dash',
  whirl: 'Whirl',
  condense: 'Condense',
  compress: 'Compress',
  base: 'Bolt (Base)',
};

const GRID_SLOTS: SlotKey[] = ['NW', 'N', 'NE', 'W', 'C', 'E', 'SW', 'S', 'SE'];

export type ConcordanceTab = 'all' | ConcordanceCategory | 'clash' | 'tutorial';

interface BookPageMeta {
  pageNumber: number;
  id: 'toc' | 'effector' | 'form' | 'position' | 'mode' | 'clash' | 'tutorial';
  part: 'Index' | 'Part I · Sigils & Craft' | 'Part II · Modes & Gameplay';
  title: string;
  subtitle: string;
  tab: ConcordanceTab;
}

const BOOK_PAGES: BookPageMeta[] = [
  {
    pageNumber: 1,
    id: 'toc',
    part: 'Index',
    title: 'Table of Contents',
    subtitle: 'Sigil Craft, Card Modes, Matchups & Rules',
    tab: 'all',
  },
  {
    pageNumber: 2,
    id: 'effector',
    part: 'Part I · Sigils & Craft',
    title: 'Elemental Effectors (01–04)',
    subtitle: 'Drawn in Center (C) — defines element & base damage',
    tab: 'effector',
  },
  {
    pageNumber: 3,
    id: 'form',
    part: 'Part I · Sigils & Craft',
    title: 'Form Augmentors (05–08)',
    subtitle: 'Matched diagonal pairs (NW+NE Stage 1, SW+SE Stage 2)',
    tab: 'form',
  },
  {
    pageNumber: 4,
    id: 'position',
    part: 'Part I · Sigils & Craft',
    title: 'Positional Anchors (09)',
    subtitle: 'Cardinal N·E·S·W stability (+7.5% each, up to +30%)',
    tab: 'position',
  },
  {
    pageNumber: 5,
    id: 'mode',
    part: 'Part II · Modes & Gameplay',
    title: 'Card Modes (10–11)',
    subtitle: 'Projectile launch vs. Stationary guard wall',
    tab: 'mode',
  },
  {
    pageNumber: 6,
    id: 'clash',
    part: 'Part II · Modes & Gameplay',
    title: 'Counter Clash Matrix',
    subtitle: 'Element power thresholds & Form geometry multipliers',
    tab: 'clash',
  },
  {
    pageNumber: 7,
    id: 'tutorial',
    part: 'Part II · Modes & Gameplay',
    title: 'Gameplay & Rulebook',
    subtitle: 'Stability math, chains, guard walls & bracket-scaled stun',
    tab: 'tutorial',
  },
];

const StrokeOrderGuideSvg: React.FC<{
  mlLabel: string;
  accentColor: string;
  className?: string;
}> = ({ mlLabel, accentColor, className = 'w-full h-full' }) => {
  const strokes = CANONICAL_SIGIL_STROKES[mlLabel] ?? [];
  return (
    <svg
      viewBox="-1.28 -1.28 2.56 2.56"
      aria-label={`Stroke order guide for ${mlLabel}`}
      className={className}
      style={{ shapeRendering: 'geometricPrecision' }}
    >
      <line x1="-1.15" y1="0" x2="1.15" y2="0" stroke="#c4aa88" strokeWidth="0.04" strokeDasharray="0.12 0.1" />
      <line x1="0" y1="-1.15" x2="0" y2="1.15" stroke="#c4aa88" strokeWidth="0.04" strokeDasharray="0.12 0.1" />
      <rect
        x="-1.05"
        y="-1.05"
        width="2.1"
        height="2.1"
        fill="none"
        stroke="#c4aa88"
        strokeWidth="0.035"
        strokeDasharray="0.14 0.1"
      />
      {strokes.map((pts, idx) => {
        const d = pts
          .map(([x, y], pIdx) => `${pIdx === 0 ? 'M' : 'L'} ${x.toFixed(3)} ${y.toFixed(3)}`)
          .join(' ');
        const start = pts[0];
        return (
          <g key={idx}>
            <path
              d={d}
              fill="none"
              stroke="#1f150d"
              strokeWidth="0.16"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {start && (
              <g>
                <circle
                  cx={start[0]}
                  cy={start[1]}
                  r="0.18"
                  fill={accentColor}
                  stroke="#fbf4e4"
                  strokeWidth="0.05"
                />
                <text
                  x={start[0]}
                  y={start[1] + 0.065}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="0.2"
                  fontWeight="700"
                  fontFamily="ui-monospace, monospace"
                >
                  {idx + 1}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
};

const SlotPlacementDiagram: React.FC<{ validSlots: SlotKey[]; accentColor: string }> = ({
  validSlots,
  accentColor,
}) => {
  const validSet = new Set(validSlots);
  return (
    <div className="grid grid-cols-3 gap-1 w-[112px] shrink-0 border-[3px] border-[#4f3a26] p-1 bg-[#fbf4e4]">
      {GRID_SLOTS.map((slot) => {
        const active = validSet.has(slot);
        return (
          <div
            key={slot}
            className={`aspect-square flex items-center justify-center font-px text-[6.5px] border ${
              active ? 'border-[#1f150d] text-white' : 'border-[#c4aa88] bg-[#efe0c2] text-[#8b7257]'
            }`}
            style={active ? { backgroundColor: accentColor } : undefined}
          >
            {slot}
          </div>
        );
      })}
    </div>
  );
};

interface SigilConcordanceDrawerProps {
  open: boolean;
  canStampToCard: boolean;
  activePlayer?: 0 | 1 | null;
  castTimeSec?: number;
  initialTab?: ConcordanceTab;
  onClose: () => void;
  onTabChange?: (tab: ConcordanceTab) => void;
  onStampSigil?: (mlLabel: string) => void;
  onSetMovementMode?: (mode: MovementMode) => void;
  onLaunchTutorial?: () => void;
}

export const SigilConcordanceDrawer: React.FC<SigilConcordanceDrawerProps> = ({
  open,
  canStampToCard,
  activePlayer: _activePlayer = null,
  castTimeSec = 30,
  initialTab: _initialTab,
  onClose,
  onTabChange,
  onStampSigil,
  onSetMovementMode,
  onLaunchTutorial,
}) => {
  const [pageIndex, setPageIndex] = useState(0);
  const [focusedMlLabel, setFocusedMlLabel] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<'cover' | 'strokes'>('cover');
  const [pageTurnAnim, setPageTurnAnim] = useState<{
    dir: 'next' | 'prev' | 'rewind';
    seq: number;
  } | null>(null);
  const [closePromptArmed, setClosePromptArmed] = useState(false);
  const [closingStage, setClosingStage] = useState<'idle' | 'rewinding' | 'cover'>('idle');

  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const swipeRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    insideScrollTable: boolean;
  } | null>(null);
  const onTabChangeRef = useRef(onTabChange);
  onTabChangeRef.current = onTabChange;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const timersRef = useRef<number[]>([]);
  const promptTimerRef = useRef<number | null>(null);
  const leafTimerRef = useRef<number | null>(null);

  const clearClosingTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  const clearPrompt = useCallback(() => {
    setClosePromptArmed(false);
    if (promptTimerRef.current !== null) {
      window.clearTimeout(promptTimerRef.current);
      promptTimerRef.current = null;
    }
  }, []);

  const triggerLeafOverlay = useCallback((dir: 'next' | 'prev' | 'rewind') => {
    if (leafTimerRef.current !== null) {
      window.clearTimeout(leafTimerRef.current);
    }
    setPageTurnAnim((prev) => ({ dir, seq: (prev?.seq ?? 0) + 1 }));
    leafTimerRef.current = window.setTimeout(
      () => setPageTurnAnim(null),
      dir === 'rewind' ? 160 : 390,
    );
  }, []);

  // Always start on Page 1 (Table of Contents) when opened
  useEffect(() => {
    if (open) {
      clearClosingTimers();
      clearPrompt();
      setClosingStage('idle');
      setPageIndex(0);
      setFocusedMlLabel(null);
      setPreviewMode('cover');
      setPageTurnAnim(null);
      onTabChangeRef.current?.('all');
    } else {
      clearClosingTimers();
      clearPrompt();
      setClosingStage('idle');
      setPageTurnAnim(null);
    }
  }, [open, clearClosingTimers, clearPrompt]);

  useEffect(() => {
    return () => {
      clearClosingTimers();
      if (promptTimerRef.current !== null) window.clearTimeout(promptTimerRef.current);
      if (leafTimerRef.current !== null) window.clearTimeout(leafTimerRef.current);
    };
  }, [clearClosingTimers]);

  const currentPage = BOOK_PAGES[pageIndex] ?? BOOK_PAGES[0];

  // Notify listener whenever book page changes
  useEffect(() => {
    if (!open || closingStage !== 'idle') return;
    onTabChangeRef.current?.(currentPage.tab);
  }, [open, closingStage, currentPage.tab]);

  // Reset scroll to top on page or detail switch
  useEffect(() => {
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  }, [pageIndex, focusedMlLabel, open]);

  const runCoverAndClose = useCallback(() => {
    if (closingStage === 'cover') return;
    clearClosingTimers();
    clearPrompt();
    setFocusedMlLabel(null);
    setClosingStage('cover');
    retroAudio.playCardShuffle();
    const doneTimer = window.setTimeout(() => {
      setClosingStage('idle');
      onCloseRef.current();
    }, 360);
    timersRef.current.push(doneTimer);
  }, [closingStage, clearClosingTimers, clearPrompt]);

  // Simple X button at top -> rapidly flip back to Page 1 -> flip to cover -> close
  const handleCloseViaX = useCallback(() => {
    if (closingStage !== 'idle') return;
    clearClosingTimers();
    clearPrompt();
    setFocusedMlLabel(null);

    if (pageIndex === 0) {
      runCoverAndClose();
      return;
    }

    setClosingStage('rewinding');
    retroAudio.playCardShuffle();

    // Build crisp reverse-page steps back to Page 1 (e.g. 6 -> 4 -> 2 -> 0) so rewind is always fast (~240ms)
    const steps: number[] = [];
    let cursor = pageIndex;
    const stepSize = pageIndex > 3 ? 2 : 1;
    while (cursor > 0) {
      cursor = Math.max(0, cursor - stepSize);
      steps.push(cursor);
    }

    steps.forEach((targetIdx, i) => {
      const t = window.setTimeout(() => {
        setPageIndex(targetIdx);
        triggerLeafOverlay('rewind');
      }, i * 75);
      timersRef.current.push(t);
    });

    const coverDelay = steps.length * 75 + 90;
    const coverTimer = window.setTimeout(() => {
      runCoverAndClose();
    }, coverDelay);
    timersRef.current.push(coverTimer);
  }, [closingStage, clearClosingTimers, clearPrompt, pageIndex, runCoverAndClose, triggerLeafOverlay]);

  const goToPage = useCallback(
    (targetIdx: number, dirOverride?: 'next' | 'prev') => {
      if (closingStage !== 'idle') return;
      const clamped = Math.max(0, Math.min(BOOK_PAGES.length - 1, targetIdx));
      if (clamped === pageIndex) return;
      clearPrompt();
      const dir = dirOverride ?? (clamped > pageIndex ? 'next' : 'prev');
      setFocusedMlLabel(null);
      setPreviewMode('cover');
      setPageIndex(clamped);
      triggerLeafOverlay(dir);
      retroAudio.playCardShuffle();
    },
    [closingStage, pageIndex, clearPrompt, triggerLeafOverlay],
  );

  const armOrCloseFromFirstPage = useCallback(() => {
    if (closingStage !== 'idle') return;
    if (closePromptArmed) {
      runCoverAndClose();
      return;
    }
    setClosePromptArmed(true);
    retroAudio.playToggle();
    if (promptTimerRef.current !== null) window.clearTimeout(promptTimerRef.current);
    promptTimerRef.current = window.setTimeout(() => {
      setClosePromptArmed(false);
    }, 3600);
  }, [closingStage, closePromptArmed, runCoverAndClose]);

  const handleTurnPrev = useCallback(() => {
    if (closingStage !== 'idle') return;
    if (pageIndex === 0) {
      armOrCloseFromFirstPage();
      return;
    }
    goToPage(pageIndex - 1, 'prev');
  }, [closingStage, pageIndex, armOrCloseFromFirstPage, goToPage]);

  const handleTurnNext = useCallback(() => {
    if (closingStage !== 'idle') return;
    if (pageIndex >= BOOK_PAGES.length - 1) return;
    goToPage(pageIndex + 1, 'next');
  }, [closingStage, pageIndex, goToPage]);

  useEffect(() => {
    if (!open || closingStage !== 'idle') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (focusedMlLabel) {
          setFocusedMlLabel(null);
        } else {
          handleCloseViaX();
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleTurnNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleTurnPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, closingStage, focusedMlLabel, handleCloseViaX, handleTurnNext, handleTurnPrev]);

  const handleBookPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (closingStage !== 'idle') return;
    const targetEl = e.target as HTMLElement;
    const tableScrollParent = targetEl.closest('[data-book-table-scroll="true"]') as HTMLElement | null;
    const insideScrollTable = Boolean(
      tableScrollParent && tableScrollParent.scrollWidth > tableScrollParent.clientWidth + 4,
    );
    swipeRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      insideScrollTable,
    };
  };

  const handleBookPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = swipeRef.current;
    swipeRef.current = null;
    if (!s || s.pointerId !== e.pointerId || s.insideScrollTable || closingStage !== 'idle') return;
    const dx = e.clientX - s.startX;
    const dy = e.clientY - s.startY;
    if (Math.abs(dx) < 46 || Math.abs(dx) < Math.abs(dy) * 1.15) return;
    if (dx < 0) {
      // Swipe right-to-left -> next page
      handleTurnNext();
    } else {
      // Swipe left-to-right -> turn back / cover close check on page 1
      handleTurnPrev();
    }
  };

  const handleFocusEntry = (mlLabel: string) => {
    if (closingStage !== 'idle') return;
    clearPrompt();
    setFocusedMlLabel(mlLabel);
    setPreviewMode('cover');
    retroAudio.playToggle();
  };

  const pageEntries =
    currentPage.id === 'effector' ||
    currentPage.id === 'form' ||
    currentPage.id === 'position' ||
    currentPage.id === 'mode'
      ? CONCORDANCE_ENTRIES.filter((item) => item.category === currentPage.id)
      : [];

  const focusedEntry = focusedMlLabel
    ? pageEntries.find((item) => item.mlLabel === focusedMlLabel) ??
      CONCORDANCE_ENTRIES.find((item) => item.mlLabel === focusedMlLabel) ??
      null
    : null;

  const renderCardStats = (entry: ConcordanceEntry) => {
    if (entry.category === 'effector' && entry.elementId) {
      const def = SIGIL_TABLE[entry.mlLabel];
      const effect = ELEMENT_EFFECTS[entry.elementId]?.[0];
      const durSec = effect ? (effect.durationTicks / 10).toFixed(1) : '—';
      return (
        <div className="grid grid-cols-3 gap-2 pt-2.5 border-t-2 border-[#c4aa88] text-[15px] tabular-nums">
          <div className="flex items-center gap-1.5 min-w-0">
            <DamagePixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#1f150d]">{def.baseHitDamage} DMG</div>
              <div className="text-[13px] text-[#5e4730] truncate">
                {def.damageCategory === 'THERMAL' ? 'Thermal' : 'Kinetic'}
              </div>
            </div>
          </div>

          {effect && (
            <div className="flex items-center gap-1.5 min-w-0">
              <StatusEffectPixelIcon effectType={effect.effectType} className="w-4 h-4 shrink-0" />
              <div className="min-w-0 leading-tight">
                <div className="font-bold text-[#1f150d] truncate">{effect.label.split(' ')[0]}</div>
                {effect.effectType === 'STUNNED' ? (
                  <div className="text-[13px] font-bold text-[#7c2d12]">
                    -{formatSecondsShort(computeStunCastTimePenaltySec(effect.durationTicks, 1, castTimeSec))} turn
                  </div>
                ) : (
                  <div className="text-[13px] text-[#5e4730]">{effect.baseTickDamage}/tick</div>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5 min-w-0">
            <DurationPixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#1f150d]">{durSec}s</div>
              <div className="text-[13px] text-[#5e4730]">{effect?.durationTicks ?? 0} ticks</div>
            </div>
          </div>
        </div>
      );
    }

    if (entry.category === 'form' && entry.formKey) {
      const spec = FORM_SPECS[entry.formKey];
      const pierceText = spec.penetrationCount === Infinity ? '∞' : `${spec.penetrationCount}×`;
      const rateBoost = 1 / spec.intervalMultiplier;
      const effectIconType =
        entry.formKey === 'whirl'
          ? 'WAVE_SURGE'
          : entry.formKey === 'condense'
            ? 'BLEEDING'
            : 'BURNING';
      const fourthStatLabel =
        entry.formKey === 'whirl'
          ? 'Wave Surge'
          : entry.formKey === 'condense'
            ? 'Bleeding'
            : entry.formKey === 'compress'
              ? 'Tick Rate'
              : 'Pierce';
      const fourthStatValue =
        entry.formKey === 'whirl'
          ? 'Sustained'
          : entry.formKey === 'condense'
            ? '2/tick'
            : entry.formKey === 'compress'
              ? `×${rateBoost.toFixed(2)}`
              : pierceText;
      return (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-x-2 gap-y-2 pt-2.5 border-t-2 border-[#c4aa88] text-[15px] tabular-nums">
          <div className="flex items-center gap-1.5 min-w-0">
            <DamagePixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#1f150d]">×{spec.hitDamageMultiplier.toFixed(2)}</div>
              <div className="text-[13px] text-[#5e4730]">Hit Dmg</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <StatusEffectPixelIcon effectType="BURNING" className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#1f150d]">×{spec.tickDamageMultiplier.toFixed(2)}</div>
              <div className="text-[13px] text-[#5e4730]">Eff. Dmg</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <DurationPixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#1f150d]">×{spec.durationMultiplier.toFixed(2)}</div>
              <div className="text-[13px] text-[#5e4730]">Duration</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            {entry.formKey === 'dash' ? (
              <PiercePixelIcon className="w-4 h-4 shrink-0" />
            ) : entry.formKey === 'compress' ? (
              <SpeedPixelIcon className="w-4 h-4 shrink-0" />
            ) : (
              <StatusEffectPixelIcon effectType={effectIconType} className="w-4 h-4 shrink-0" />
            )}
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#1f150d] truncate">{fourthStatValue}</div>
              <div className="text-[13px] text-[#5e4730] truncate">{fourthStatLabel}</div>
            </div>
          </div>
        </div>
      );
    }

    if (entry.modeId === 'PROJECTILE') {
      return (
        <div className="grid grid-cols-3 gap-2 pt-2.5 border-t-2 border-[#c4aa88] text-[15px] tabular-nums">
          <div className="flex items-center gap-1.5 min-w-0">
            <DamagePixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#1f150d]">100%</div>
              <div className="text-[13px] text-[#5e4730]">Direct Hit</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <SpeedPixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#1f150d]">Ranged</div>
              <div className="text-[13px] text-[#5e4730]">Launch</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <DurationPixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#1f150d]">+35%</div>
              <div className="text-[13px] text-[#5e4730]">Clash Surge</div>
            </div>
          </div>
        </div>
      );
    }

    if (entry.modeId === 'STATIONARY') {
      return (
        <div className="grid grid-cols-3 gap-2 pt-2.5 border-t-2 border-[#c4aa88] text-[15px] tabular-nums">
          <div className="flex items-center gap-1.5 min-w-0">
            <ShieldAnchorPixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#1f150d]">
                ×{STATIONARY_FORTIFICATION_MULT.toFixed(2)}
              </div>
              <div className="text-[13px] text-[#5e4730]">Wall Clash</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <DamagePixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#1f150d]">0 DMG</div>
              <div className="text-[13px] text-[#5e4730]">Nullify Only</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <StationaryModeIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#1f150d]">Stays</div>
              <div className="text-[13px] text-[#5e4730]">In Arena</div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="grid grid-cols-3 gap-2 pt-2.5 border-t-2 border-[#c4aa88] text-[15px] tabular-nums">
        <div className="flex items-center gap-1.5 min-w-0">
          <ShieldAnchorPixelIcon className="w-4 h-4 shrink-0" />
          <div className="min-w-0 leading-tight">
            <div className="font-bold text-[#1f150d]">+7.5%</div>
            <div className="text-[13px] text-[#5e4730]">Per Slot</div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 min-w-0">
          <StationaryModeIcon className="w-4 h-4 shrink-0" />
          <div className="min-w-0 leading-tight">
            <div className="font-bold text-[#1f150d]">+30%</div>
            <div className="text-[13px] text-[#5e4730]">Max Cap</div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 min-w-0">
          <DurationPixelIcon className="w-4 h-4 shrink-0" />
          <div className="min-w-0 leading-tight">
            <div className="font-bold text-[#1f150d]">4 Slots</div>
            <div className="text-[13px] text-[#5e4730]">N·E·S·W</div>
          </div>
        </div>
      </div>
    );
  };

  // In-page sigil / mode detail inspection (morphs content in-place without flipping page)
  const renderInPageDetail = (entry: ConcordanceEntry) => {
    const def = SIGIL_TABLE[entry.mlLabel];
    const elementEffect = entry.elementId ? ELEMENT_EFFECTS[entry.elementId]?.[0] : null;
    const formSpec = entry.formKey ? FORM_SPECS[entry.formKey] : null;
    const totalDotTicks = elementEffect
      ? Math.floor(elementEffect.durationTicks / elementEffect.intervalTicks)
      : 0;
    const totalDotDamage = elementEffect ? totalDotTicks * elementEffect.baseTickDamage : 0;
    const strokeCount = CANONICAL_SIGIL_STROKES[entry.mlLabel]?.length ?? 0;

    return (
      <div key={entry.mlLabel} className="animate-book-detail-morph space-y-5 pb-4">
        {/* In-Page Navigation Bar + Sibling Quick Selector (Stays on the exact same Page!) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b-2 border-[#b99c74]">
          <button
            type="button"
            onClick={() => {
              setFocusedMlLabel(null);
              retroAudio.playToggle();
            }}
            className="font-px text-[8px] px-2.5 py-2 border-2 border-[#4f3a26] bg-[#fbf4e4] hover:bg-[#e5cfac] text-[#14100c] cursor-pointer whitespace-nowrap"
          >
            ← Back to Page {currentPage.pageNumber}
          </button>

          {pageEntries.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {pageEntries.map((item) => {
                const isSelected = item.mlLabel === entry.mlLabel;
                return (
                  <button
                    key={item.mlLabel}
                    type="button"
                    onClick={() => handleFocusEntry(item.mlLabel)}
                    className={`font-px text-[7.5px] px-2 py-1.5 border-2 border-[#4f3a26] inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#14100c] text-[#f4d18b]'
                        : 'bg-[#fbf4e4] hover:bg-[#e5cfac] text-[#1f150d]'
                    }`}
                  >
                    <span>#{item.index}</span>
                    <span>{item.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Left & Right Parchment Columns */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Page Column: Symbol Cover / Stroke Guide + Slot Diagram */}
          <div className="lg:col-span-5 flex flex-col items-center gap-4">
            <div className="w-full max-w-[300px] border-[3px] border-[#4f3a26] bg-[#fbf4e4] pixel-shadow-sm">
              <div
                className="px-3 py-2 flex items-center justify-between text-white border-b-[3px] border-[#4f3a26]"
                style={{ backgroundColor: entry.accentColor }}
              >
                <span className="font-px text-[10px] truncate">{entry.name}</span>
                <span className="font-px text-[8.5px] opacity-90 tabular-nums">#{entry.index}</span>
              </div>

              <div className="p-4 flex flex-col items-center justify-center bg-[#faf3e2] aspect-square">
                {previewMode === 'strokes' && entry.drawable ? (
                  <StrokeOrderGuideSvg
                    mlLabel={entry.mlLabel}
                    accentColor={entry.accentColor}
                    className="w-full h-full max-w-[216px]"
                  />
                ) : (
                  <img
                    src={entry.coverSrc}
                    alt={`Official symbol for ${entry.name}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full max-w-[210px] object-contain"
                  />
                )}
              </div>

              <div className="px-3 py-2 border-t-[3px] border-[#4f3a26] bg-[#efe0c2] flex items-center justify-between gap-2 text-[15px]">
                <span className="text-[#5e4730]">
                  {entry.drawable
                    ? `${strokeCount} stroke${strokeCount === 1 ? '' : 's'}`
                    : 'Card Mode Emblem'}
                </span>
                {entry.drawable && (
                  <button
                    type="button"
                    onClick={() => setPreviewMode((m) => (m === 'cover' ? 'strokes' : 'cover'))}
                    className="font-px text-[7.5px] px-2.5 py-1.5 border-2 border-[#4f3a26] bg-[#fbf4e4] hover:bg-[#e5cfac] text-[#1f150d] whitespace-nowrap cursor-pointer"
                  >
                    {previewMode === 'cover' ? 'Stroke Guide' : 'Official Cover'}
                  </button>
                )}
              </div>
            </div>

            <div className="w-full max-w-[300px] flex items-center justify-between gap-3 border-[3px] border-[#8b7257] bg-[#fbf4e4]/90 p-3">
              <div className="space-y-1 min-w-0">
                <div className="font-px text-[8px] text-[#1f150d]">Valid Slots</div>
                <div className="text-[16px] text-[#5e4730] leading-snug">{entry.slotLabel}</div>
                {entry.drawable && onStampSigil && (
                  <button
                    type="button"
                    disabled={!canStampToCard}
                    onClick={() => {
                      onStampSigil(entry.mlLabel);
                      onClose();
                    }}
                    className="pixel-btn mt-1.5 bg-[#14100c] text-[#f3e8d6] hover:bg-[#2a1f15] text-[7.5px] px-2.5 py-2 whitespace-nowrap cursor-pointer"
                  >
                    Stamp to Card
                  </button>
                )}
                {entry.modeId && onSetMovementMode && (
                  <button
                    type="button"
                    disabled={!canStampToCard}
                    onClick={() => {
                      onSetMovementMode(entry.modeId!);
                      onClose();
                    }}
                    className="pixel-btn mt-1.5 bg-[#14100c] text-[#f3e8d6] hover:bg-[#2a1f15] text-[7.5px] px-2.5 py-2 whitespace-nowrap cursor-pointer"
                  >
                    Use {entry.modeId === 'PROJECTILE' ? 'Projectile' : 'Stationary'}
                  </button>
                )}
              </div>
              <SlotPlacementDiagram validSlots={entry.validSlots} accentColor={entry.accentColor} />
            </div>
          </div>

          {/* Right Page Column: Parameters & Tactical Notes */}
          <div className="lg:col-span-7 space-y-5">
            <div>
              <div className="flex items-center gap-2 text-[16px] text-[#5e4730]">
                <span>Entry #{entry.index}</span>
                <span aria-hidden="true">·</span>
                <span>{entry.categoryLabel}</span>
                <span aria-hidden="true">·</span>
                <span>{entry.slotLabel}</span>
              </div>
              <div className="flex items-center gap-3 mt-1">
                {entry.elementId ? (
                  <ElementPixelIcon element={entry.elementId} className="w-7 h-7 shrink-0" />
                ) : entry.formKey ? (
                  <FormPixelIcon formKey={entry.formKey} className="w-7 h-7 shrink-0" />
                ) : (
                  <StationaryModeIcon className="w-7 h-7 shrink-0" />
                )}
                <h2 className="font-px text-[18px] md:text-[22px] text-[#1f150d] leading-snug">
                  {entry.name}
                </h2>
              </div>
              <p className="mt-2 text-[19px] text-[#3a2819] leading-snug">{entry.description}</p>
            </div>

            <div className="border-[3px] border-[#4f3a26] bg-[#fbf4e4]">
              <div className="px-3.5 py-2 bg-[#14100c] text-[#f4d18b] font-px text-[8.5px] border-b-2 border-[#4f3a26]">
                Combat &amp; Mechanical Parameters
              </div>

              {entry.category === 'effector' && entry.elementId && elementEffect && def && (
                <div className="divide-y-2 divide-[#dcc39a] text-[18px] tabular-nums">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 text-[#5e4730]">
                      <DamagePixelIcon className="w-4 h-4 shrink-0" />
                      <span>Base Direct Hit Damage</span>
                    </span>
                    <span className="font-px text-[11px] text-[#7c2d12]">
                      {def.baseHitDamage} DMG
                    </span>
                  </div>

                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 text-[#5e4730]">
                      <StatusEffectPixelIcon
                        effectType={elementEffect.effectType}
                        className="w-4 h-4 shrink-0"
                      />
                      <span>Inherited Status Effect</span>
                    </span>
                    <span className="font-bold text-[#1f150d]">{elementEffect.label}</span>
                  </div>

                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 text-[#5e4730]">
                      <SpeedPixelIcon className="w-4 h-4 shrink-0" />
                      <span>Tick Damage &amp; Cadence</span>
                    </span>
                    <span className="font-bold text-[#1f150d]">
                      {elementEffect.baseTickDamage} DMG every{' '}
                      {(elementEffect.intervalTicks / 10).toFixed(1)}s ({elementEffect.intervalTicks}t)
                    </span>
                  </div>

                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 text-[#5e4730]">
                      <DurationPixelIcon className="w-4 h-4 shrink-0" />
                      <span>Duration &amp; Full DoT</span>
                    </span>
                    <span className="font-bold text-[#1f150d]">
                      {(elementEffect.durationTicks / 10).toFixed(1)}s · {totalDotDamage} DoT
                    </span>
                  </div>

                  {(elementEffect.effectType === 'STUNNED' || entry.elementId === 'AIR') && (
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-4 bg-[#f8ece4]">
                      <span className="flex items-center gap-2 text-[#7c2d12]">
                        <DurationPixelIcon className="w-4 h-4 shrink-0" />
                        <span>
                          {entry.elementId === 'AIR'
                            ? 'Wind Pushback & Stun'
                            : 'Stun Cast-Time Penalty'}
                        </span>
                      </span>
                      <span className="font-px text-[10px] text-[#7c2d12] text-right">
                        -
                        {formatSecondsShort(
                          computeElementStunPenaltySec(
                            entry.elementId,
                            elementEffect.durationTicks,
                            { castTimeSec },
                          ),
                        )}{' '}
                        (×{getTimeBracketStunMultiplier(castTimeSec)})
                      </span>
                    </div>
                  )}

                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 text-[#5e4730]">
                      <ShieldAnchorPixelIcon className="w-4 h-4 shrink-0" />
                      <span>Stage 1 Stability</span>
                    </span>
                    <span className="font-bold text-[#1f4e45]">+30% (Core Required)</span>
                  </div>
                </div>
              )}

              {entry.category === 'form' && formSpec && (
                <div className="divide-y-2 divide-[#dcc39a] text-[18px] tabular-nums">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 text-[#5e4730]">
                      <DamagePixelIcon className="w-4 h-4 shrink-0" />
                      <span>Hit Damage Multiplier</span>
                    </span>
                    <span className="font-px text-[11px] text-[#7c2d12]">
                      ×{formSpec.hitDamageMultiplier.toFixed(2)}
                    </span>
                  </div>

                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 text-[#5e4730]">
                      <StatusEffectPixelIcon effectType="BURNING" className="w-4 h-4 shrink-0" />
                      <span>Effect Damage &amp; Rate</span>
                    </span>
                    <span className="font-bold text-[#1f150d]">
                      ×{formSpec.tickDamageMultiplier.toFixed(2)} dmg · ×
                      {(1 / formSpec.intervalMultiplier).toFixed(2)} rate
                    </span>
                  </div>

                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 text-[#5e4730]">
                      <DurationPixelIcon className="w-4 h-4 shrink-0" />
                      <span>Duration &amp; Earth Stun</span>
                    </span>
                    <span className="font-bold text-[#1f150d]">
                      ×{formSpec.durationMultiplier.toFixed(2)} · -
                      {formatSecondsShort(
                        computeStunCastTimePenaltySec(
                          Math.round(
                            ELEMENT_EFFECTS.EARTH[0].durationTicks * formSpec.durationMultiplier,
                          ),
                          1,
                          castTimeSec,
                        ),
                      )}
                    </span>
                  </div>

                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 text-[#5e4730]">
                      <PiercePixelIcon className="w-4 h-4 shrink-0" />
                      <span>Target Penetration</span>
                    </span>
                    <span className="font-bold text-[#1f4e45]">
                      {formSpec.penetrationCount === Infinity
                        ? '∞ Persistent Area'
                        : `${formSpec.penetrationCount} target${formSpec.penetrationCount === 1 ? '' : 's'}`}
                    </span>
                  </div>

                  <div className="px-3.5 py-2.5 grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#efe0c2]">
                    <div>
                      <div className="font-px text-[7.5px] text-[#5e4730]">Stage 1 (NW+NE)</div>
                      <div className="text-[16px] text-[#1f150d] mt-0.5 leading-snug">
                        {formSpec.stage1Summary}
                      </div>
                    </div>
                    <div>
                      <div className="font-px text-[7.5px] text-[#5e4730]">Stage 2 (SW+SE)</div>
                      <div className="text-[16px] text-[#1f150d] mt-0.5 leading-snug">
                        {formSpec.stage2Summary}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {entry.mlLabel === 'aug-position' && (
                <div className="divide-y-2 divide-[#dcc39a] text-[18px] tabular-nums">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 text-[#5e4730]">
                      <ShieldAnchorPixelIcon className="w-4 h-4 shrink-0" />
                      <span>Stability Per Occupied Anchor</span>
                    </span>
                    <span className="font-px text-[11px] text-[#1f4e45]">+7.5%</span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 text-[#5e4730]">
                      <StationaryModeIcon className="w-4 h-4 shrink-0" />
                      <span>Maximum Stability Bonus</span>
                    </span>
                    <span className="font-bold text-[#1f150d]">+30% (all 4 cardinals)</span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="text-[#5e4730]">Eligible Slots</span>
                    <span className="font-bold text-[#1f150d]">North · East · South · West</span>
                  </div>
                </div>
              )}

              {entry.modeId === 'PROJECTILE' && (
                <div className="divide-y-2 divide-[#dcc39a] text-[18px] tabular-nums">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 text-[#5e4730]">
                      <DamagePixelIcon className="w-4 h-4 shrink-0" />
                      <span>Direct Hit Scaling</span>
                    </span>
                    <span className="font-px text-[11px] text-[#7c2d12]">100% Base × Form</span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="text-[#5e4730]">Counter Response Timer</span>
                    <span className="font-bold text-[#1f150d]">Counter-Cast or Take Hit</span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="text-[#5e4730]">Clash Victory</span>
                    <span className="font-bold text-[#1f150d]">
                      +{Math.round((POWER_SURGE_DAMAGE_MULT - 1) * 100)}% Surge vs. Projectile
                    </span>
                  </div>
                </div>
              )}

              {entry.modeId === 'STATIONARY' && (
                <div className="divide-y-2 divide-[#dcc39a] text-[18px] tabular-nums">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 text-[#5e4730]">
                      <ShieldAnchorPixelIcon className="w-4 h-4 shrink-0" />
                      <span>Wall Clash Fortification</span>
                    </span>
                    <span className="font-px text-[11px] text-[#1f4e45]">
                      ×{STATIONARY_FORTIFICATION_MULT.toFixed(2)} Collision Power
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="text-[#5e4730]">Clash Outcome &amp; Damage</span>
                    <span className="font-bold text-[#1f150d]">0 DMG · Nullifies only</span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="text-[#5e4730]">Standing Arena Persistence</span>
                    <span className="font-bold text-[#1f150d]">Shatters after 1 block</span>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="border-2 border-[#4f3a26] bg-[#fbf4e4] p-3.5 space-y-1">
                <div className="font-px text-[8px] text-[#1f150d]">
                  {entry.drawable ? 'How to Draw Cleanly' : 'How to Activate'}
                </div>
                <p className="text-[17px] text-[#3a2819] leading-snug">{entry.drawingTip}</p>
              </div>
              <div className="border-2 border-[#4f3a26] bg-[#fbf4e4] p-3.5 space-y-1">
                <div className="font-px text-[8px] text-[#1f150d]">Combat Synergy</div>
                <p className="text-[17px] text-[#3a2819] leading-snug">{entry.tacticalNote}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // Page 1: Table of Contents clearly separating Sigils vs Modes & Gameplay
  const renderTableOfContents = () => {
    const sigilPages = BOOK_PAGES.filter((p) => p.part === 'Part I · Sigils & Craft');
    const gameplayPages = BOOK_PAGES.filter((p) => p.part === 'Part II · Modes & Gameplay');

    const renderTocRow = (page: BookPageMeta) => (
      <button
        key={page.id}
        type="button"
        data-tutorial-target={page.id === 'clash' ? 'concordance-clash-tab' : undefined}
        onClick={() => goToPage(page.pageNumber - 1, 'next')}
        className="w-full text-left border-[3px] border-[#4f3a26] bg-[#fbf4e4]/95 hover:bg-[#fffaf0] px-3.5 py-3 flex items-center justify-between gap-3 pixel-shadow-sm hover:translate-x-0.5 transition-transform cursor-pointer group"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-px text-[9px] px-1.5 py-0.5 bg-[#14100c] text-[#f4d18b] tabular-nums shrink-0">
              P.{page.pageNumber}
            </span>
            <span className="font-px text-[9.5px] sm:text-[10.5px] text-[#1f150d] truncate">
              {page.title}
            </span>
          </div>
          <p className="text-[16px] text-[#5e4730] mt-1 leading-snug">{page.subtitle}</p>
        </div>
        <span className="font-px text-[9px] text-[#4f3a26] group-hover:text-[#14100c] shrink-0">
          Turn ›
        </span>
      </button>
    );

    return (
      <div className="max-w-5xl mx-auto space-y-6 pb-4">
        <div className="text-center border-b-[3px] border-[#8b7257] pb-4 space-y-1.5">
          <div className="font-px text-[8px] uppercase tracking-[0.2em] text-[#5e4730]">
            Page 1 · Tome Index
          </div>
          <h2 className="font-px text-[15px] sm:text-[18px] text-[#1f150d]">
            SIGIL CONCORDANCE · TABLE OF CONTENTS
          </h2>
          <p className="text-[18px] text-[#5e4730]">
            Select any chapter below or swipe left/right to turn parchment pages.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-10">
          {/* Left Parchment Leaf: Part I — Sigils & Craft */}
          <section className="space-y-3">
            <div className="border-b-2 border-[#4f3a26] pb-1.5 flex items-baseline justify-between gap-2">
              <h3 className="font-px text-[10px] text-[#14100c] uppercase">
                Part I · Sigils &amp; Craft
              </h3>
              <span className="text-[15px] text-[#5e4730]">Pages 2–4</span>
            </div>
            <div className="space-y-2.5">{sigilPages.map(renderTocRow)}</div>
          </section>

          {/* Right Parchment Leaf: Part II — Modes & Gameplay */}
          <section className="space-y-3">
            <div className="border-b-2 border-[#4f3a26] pb-1.5 flex items-baseline justify-between gap-2">
              <h3 className="font-px text-[10px] text-[#14100c] uppercase">
                Part II · Modes &amp; Gameplay
              </h3>
              <span className="text-[15px] text-[#5e4730]">Pages 5–7</span>
            </div>
            <div className="space-y-2.5">{gameplayPages.map(renderTocRow)}</div>
          </section>
        </div>
      </div>
    );
  };

  // Pages 2–5: Entry Grid OR In-Page Detail Transition
  const renderEntryPage = () => {
    if (focusedEntry) {
      return renderInPageDetail(focusedEntry);
    }

    const gridCols =
      pageEntries.length === 1
        ? 'grid-cols-1 max-w-xl mx-auto'
        : pageEntries.length === 2
          ? 'grid-cols-1 md:grid-cols-2 max-w-4xl mx-auto'
          : 'grid-cols-1 sm:grid-cols-2';

    return (
      <div className="max-w-5xl mx-auto space-y-5 pb-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2.5 border-b-2 border-[#8b7257]">
          <div>
            <div className="font-px text-[7.5px] uppercase tracking-wider text-[#5e4730]">
              {currentPage.part}
            </div>
            <h2 className="font-px text-[12px] md:text-[13.5px] text-[#1f150d] mt-1">
              {currentPage.title}
            </h2>
          </div>
          <span className="text-[17px] text-[#5e4730]">{currentPage.subtitle}</span>
        </div>

        <p className="text-[18px] text-[#5e4730]">
          Select an entry to inspect its stroke guide, slot placement, and combat math in place.
        </p>

        <div className={`grid ${gridCols} gap-4`}>
          {pageEntries.map((entry) => (
            <button
              key={entry.mlLabel}
              type="button"
              onClick={() => handleFocusEntry(entry.mlLabel)}
              className="group text-left border-[3px] border-[#4f3a26] bg-[#fbf4e4] pixel-shadow-sm hover:-translate-y-0.5 transition-transform flex flex-col justify-between p-4 gap-3 cursor-pointer"
            >
              <div className="w-full flex items-center justify-between gap-2 text-[15px] text-[#5e4730]">
                <span className="tabular-nums">
                  <span className="font-px text-[8.5px] text-[#1f150d] mr-1.5">{entry.index}</span>
                  {entry.categoryLabel} · {entry.validSlots.join('/')}
                </span>
                {entry.elementId ? (
                  <ElementPixelIcon element={entry.elementId} className="w-4 h-4 shrink-0" />
                ) : itemHasFormIcon(entry) ? (
                  <FormPixelIcon formKey={entry.formKey!} className="w-4 h-4 shrink-0" />
                ) : entry.category === 'position' ? (
                  <ShieldAnchorPixelIcon className="w-4 h-4 shrink-0" />
                ) : (
                  <StationaryModeIcon className="w-4 h-4 shrink-0" />
                )}
              </div>

              <div className="w-full flex items-center gap-3.5">
                <div className="shrink-0 w-[80px] h-[80px] border-[3px] border-[#4f3a26] bg-[#faf3e2] p-1.5 flex items-center justify-center">
                  <img
                    src={entry.coverSrc}
                    alt={`Symbol cover for ${entry.name}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div
                    className="font-px text-[11px] leading-snug truncate"
                    style={{ color: entry.accentColor }}
                  >
                    {entry.name}
                  </div>
                  <p className="mt-1 text-[16.5px] text-[#3a2819] leading-snug line-clamp-3">
                    {entry.description}
                  </p>
                </div>
              </div>

              <div className="w-full space-y-2">
                {renderCardStats(entry)}
                <div className="flex items-center justify-between text-[15px] text-[#5e4730] pt-1">
                  <span className="truncate">{entry.slotLabel}</span>
                  <span className="font-px text-[7.5px] text-[#14100c] group-hover:underline whitespace-nowrap shrink-0">
                    Inspect Details →
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  };

  // Page 6: Counter Clash Matrix
  const renderClashMatrix = () => {
    const surgePct = Math.round((POWER_SURGE_DAMAGE_MULT - 1) * 100);
    return (
      <div className="max-w-5xl mx-auto space-y-6 pb-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2.5 border-b-2 border-[#8b7257]">
          <div>
            <div className="font-px text-[7.5px] uppercase tracking-wider text-[#5e4730]">
              {currentPage.part}
            </div>
            <h2 className="font-px text-[12px] md:text-[13.5px] text-[#1f150d] mt-1">
              {currentPage.title}
            </h2>
          </div>
          <span className="font-px text-[8px] text-[#1f150d] uppercase tracking-wider">
            Counter Clash Rules
          </span>
        </div>

        <section className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <div className="border-[3px] border-[#4f3a26] bg-[#fbf4e4] p-3.5 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-px text-[8.5px] text-[#1f4e45]">Stationary Wall</span>
              <span className="font-px text-[9.5px] text-[#1f150d] tabular-nums">
                ×{STATIONARY_FORTIFICATION_MULT.toFixed(2)}
              </span>
            </div>
            <p className="text-[16px] text-[#3a2819] leading-snug">
              Gains ×{STATIONARY_FORTIFICATION_MULT.toFixed(2)} collision power as a Counter or
              standing wall. <strong>Only nullifies</strong> (0 DMG) and shatters after 1 block.
            </p>
          </div>

          <div className="border-[3px] border-[#4f3a26] bg-[#fbf4e4] p-3.5 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-px text-[8.5px] text-[#14100c]">Projectile Clash</span>
              <span className="font-px text-[9.5px] text-[#7c2d12] tabular-nums">
                +{surgePct}% + STUN
              </span>
            </div>
            <p className="text-[16px] text-[#3a2819] leading-snug">
              Overpowering a rival Projectile deals <strong>+{surgePct}% power</strong> plus{' '}
              <strong>Surge Stun</strong> (-
              {formatSecondsShort(
                computeElementStunPenaltySec('FIRE', 24, { boosted: true, castTimeSec }),
              )}{' '}
              at {castTimeSec}s bracket).
            </p>
          </div>

          <div className="border-[3px] border-[#4f3a26] bg-[#fbf4e4] p-3.5 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-px text-[8.5px] text-[#1f150d]">Wall Breach</span>
              <span className="font-px text-[9.5px] text-[#5e4730] tabular-nums">1.00× BASE</span>
            </div>
            <p className="text-[16px] text-[#3a2819] leading-snug">
              Breaking through a Stationary wall shatters it and connects at normal{' '}
              <strong>1.00× base power</strong> with no Surge bonus.
            </p>
          </div>
        </section>

        <section className="space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1.5 border-b-2 border-[#4f3a26]">
            <h3 className="font-px text-[10px] text-[#1f150d]">
              Element Power Thresholds
            </h3>
            <span className="text-[15.5px] text-[#5e4730]">
              Row needs listed × power to defeat Column (lower = favored)
            </span>
          </div>

          <div
            data-book-table-scroll="true"
            className="overflow-x-auto border-[3px] border-[#4f3a26] bg-[#fbf4e4]"
          >
            <table className="w-full border-collapse text-left min-w-[560px]">
              <thead>
                <tr className="bg-[#14100c] text-[#f4d18b]">
                  <th className="p-2.5 font-px text-[8px] border-r-2 border-[#4f3a26] w-[128px]">
                    Caster \ Rival
                  </th>
                  {CLASH_ELEMENTS.map((colEl) => (
                    <th
                      key={colEl}
                      className="p-2.5 font-px text-[8.5px] border-r-2 last:border-r-0 border-[#4f3a26]"
                    >
                      <div className="flex items-center gap-1.5">
                        <ElementPixelIcon element={colEl} className="w-4 h-4 shrink-0" />
                        <span>{ELEMENT_VISUALS[colEl].name}</span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y-2 divide-[#dcc39a]">
                {CLASH_ELEMENTS.map((rowEl) => (
                  <tr key={rowEl}>
                    <th className="p-2.5 bg-[#efe0c2] border-r-2 border-[#4f3a26] font-px text-[8.5px] text-[#1f150d]">
                      <div className="flex items-center gap-1.5">
                        <ElementPixelIcon element={rowEl} className="w-4 h-4 shrink-0" />
                        <span style={{ color: ELEMENT_VISUALS[rowEl].primaryColor }}>
                          {ELEMENT_VISUALS[rowEl].name}
                        </span>
                      </div>
                    </th>
                    {CLASH_ELEMENTS.map((colEl) => {
                      const ix = ELEMENT_INTERACTIONS[rowEl][colEl];
                      const toneClass =
                        ix.overcomeRatio <= 1.0
                          ? 'bg-[#e7f0ed] text-[#1f4e45]'
                          : ix.overcomeRatio >= 1.3
                            ? 'bg-[#f8ece4] text-[#7c2d12]'
                            : 'bg-[#fbf4e4] text-[#1f150d]';
                      return (
                        <td
                          key={colEl}
                          className={`p-2.5 border-r-2 last:border-r-0 border-[#dcc39a] align-top ${toneClass}`}
                        >
                          <div className="flex items-baseline justify-between gap-2 tabular-nums">
                            <span className="font-px text-[10px]">{ix.overcomeRatio.toFixed(2)}×</span>
                            <span className="text-[12px] font-bold opacity-80">
                              {ix.overcomeRatio <= 1.0
                                ? 'Favored'
                                : ix.overcomeRatio >= 1.3
                                  ? 'Uphill'
                                  : 'Even'}
                            </span>
                          </div>
                          <div className="text-[14px] font-bold text-[#1f150d] mt-0.5 leading-tight">
                            {ix.reactionTitle}
                          </div>
                          <div className="text-[12.5px] text-[#5e4730] mt-0.5 leading-snug">
                            {ix.summary}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1.5 border-b-2 border-[#4f3a26]">
            <h3 className="font-px text-[10px] text-[#1f150d]">
              Form Geometry Multipliers
            </h3>
            <span className="text-[15.5px] text-[#5e4730]">
              Dash &gt; Whirl &gt; Condense &gt; Compress &gt; Dash · Bolt neutral
            </span>
          </div>

          <div
            data-book-table-scroll="true"
            className="overflow-x-auto border-[3px] border-[#4f3a26] bg-[#fbf4e4]"
          >
            <table className="w-full border-collapse text-left min-w-[540px]">
              <thead>
                <tr className="bg-[#14100c] text-[#f4d18b]">
                  <th className="p-2.5 font-px text-[8px] border-r-2 border-[#4f3a26] w-[128px]">
                    Caster \ Rival
                  </th>
                  {CLASH_FORMS.map((colForm) => (
                    <th
                      key={colForm}
                      className="p-2.5 font-px text-[8.5px] border-r-2 last:border-r-0 border-[#4f3a26]"
                    >
                      <div className="flex items-center gap-1.5">
                        <FormPixelIcon formKey={colForm} className="w-4 h-4 shrink-0" />
                        <span>{CLASH_FORM_LABELS[colForm]}</span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y-2 divide-[#dcc39a]">
                {CLASH_FORMS.map((rowForm) => (
                  <tr key={rowForm}>
                    <th className="p-2.5 bg-[#efe0c2] border-r-2 border-[#4f3a26] font-px text-[8.5px] text-[#1f150d]">
                      <div className="flex items-center gap-1.5">
                        <FormPixelIcon formKey={rowForm} className="w-4 h-4 shrink-0" />
                        <span>{CLASH_FORM_LABELS[rowForm]}</span>
                      </div>
                    </th>
                    {CLASH_FORMS.map((colForm) => {
                      const fx = FORM_INTERACTIONS[rowForm][colForm];
                      const toneClass =
                        fx.multiplier >= 1.15
                          ? 'bg-[#e7f0ed] text-[#1f4e45]'
                          : fx.multiplier <= 0.9
                            ? 'bg-[#f8ece4] text-[#7c2d12]'
                            : 'bg-[#fbf4e4] text-[#1f150d]';
                      return (
                        <td
                          key={colForm}
                          className={`p-2.5 border-r-2 last:border-r-0 border-[#dcc39a] align-top ${toneClass}`}
                        >
                          <div className="font-px text-[10px] tabular-nums">
                            ×{fx.multiplier.toFixed(2)}
                          </div>
                          <div className="text-[13.5px] text-[#5e4730] mt-0.5 leading-snug">
                            {fx.note}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    );
  };

  // Page 7: Rulebook & Gameplay Flow
  const renderRulebook = () => (
    <div className="max-w-5xl mx-auto space-y-5 pb-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b-2 border-[#8b7257]">
        <div>
          <div className="font-px text-[7.5px] uppercase tracking-wider text-[#5e4730]">
            {currentPage.part}
          </div>
          <h2 className="font-px text-[12px] md:text-[14px] text-[#1f150d] mt-1">
            How to Play Glyph Mania
          </h2>
        </div>
        {onLaunchTutorial && (
          <button
            type="button"
            onClick={onLaunchTutorial}
            className="pixel-btn bg-[#14100c] hover:bg-[#2a1f15] text-[#f3e8d6] text-[8.5px] min-h-[40px] px-3.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Play Interactive Tutorial →
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="border-[3px] border-[#4f3a26] bg-[#fbf4e4] p-4 space-y-2">
          <h3 className="font-px text-[9.5px] text-[#7c2d12]">01. Drawing &amp; Card Stability</h3>
          <p className="text-[17px] text-[#3a2819] leading-snug">
            Draw directly onto the 9-zone Spell Card before your turn timer expires. Higher
            Stability prevents misfires:
          </p>
          <ul className="space-y-1 text-[16px] text-[#1f150d] tabular-nums">
            <li>
              <strong>Center (C):</strong> Required Effector (Fire/Water/Earth/Air) adds{' '}
              <strong>+30%</strong> Stability.
            </li>
            <li>
              <strong>Cardinals (N, E, S, W):</strong> Position Anchors add <strong>+7.5%</strong>{' '}
              each (up to <strong>+30%</strong>).
            </li>
            <li>
              <strong>Form Pairs (NW+NE &amp; SW+SE):</strong> Matched pairs add{' '}
              <strong>+20%</strong> each (up to <strong>+40%</strong>, 100% Pristine).
            </li>
          </ul>
        </section>

        <section className="border-[3px] border-[#4f3a26] bg-[#fbf4e4] p-4 space-y-2">
          <h3 className="font-px text-[9.5px] text-[#1f4e45]">02. Forms &amp; Two-Stage Chains</h3>
          <p className="text-[17px] text-[#3a2819] leading-snug">
            Diagonal pairs match across Top (Stage 1) and Bottom (Stage 2). Blank corners cast a
            neutral <strong>Bolt (×1.00)</strong>:
          </p>
          <ul className="space-y-1 text-[16px] text-[#1f150d]">
            <li>
              <strong>Dash:</strong> Fast blitz (×1.32 hit, ×1.48 speed, 2× pierce).
            </li>
            <li>
              <strong>Whirl:</strong> 2× duration wave surges (×0.45 initial hit).
            </li>
            <li>
              <strong>Condense:</strong> Piercing spear (×1.65 hit + Bleeding DoT).
            </li>
            <li>
              <strong>Compress:</strong> Sphere (×1.25 hit, ×1.85 rapid effect power).
            </li>
          </ul>
        </section>

        <section className="border-[3px] border-[#4f3a26] bg-[#fbf4e4] p-4 space-y-2">
          <h3 className="font-px text-[9.5px] text-[#1f150d]">
            03. Projectile vs. Stationary Guard
          </h3>
          <ul className="space-y-1 text-[16px] text-[#1f150d]">
            <li>
              <strong>Projectile:</strong> Launches across the arena to damage &amp; afflict your
              opponent.
            </li>
            <li>
              <strong>Stationary Guard:</strong> Gains <strong>×1.35</strong> clash defense as a
              Counter or standing wall. Nullifies 1 incoming spell (0 DMG).
            </li>
            <li>
              <strong>Anti-Stall:</strong> Back-to-back walls suffer -25% fatigue; 3 in a row
              triggers Wall Overload backlash.
            </li>
          </ul>
        </section>

        <section className="border-[3px] border-[#4f3a26] bg-[#fbf4e4] p-4 space-y-2">
          <h3 className="font-px text-[9.5px] text-[#14100c]">
            04. Counter Clashes &amp; Scaled Stun
          </h3>
          <ul className="space-y-1 text-[16px] text-[#1f150d] tabular-nums">
            <li>
              <strong>Power Surge:</strong> Beating a rival Projectile grants{' '}
              <strong>+35% DMG</strong> + <strong>Surge Stun</strong>.
            </li>
            <li>
              <strong>Bracket Scaling:</strong> Currently{' '}
              <strong>
                {castTimeSec}s (×{getTimeBracketStunMultiplier(castTimeSec)})
              </strong>
              : Earth -
              {formatSecondsShort(computeElementStunPenaltySec('EARTH', 24, { castTimeSec }))},
              Wind -{formatSecondsShort(computeElementStunPenaltySec('AIR', 24, { castTimeSec }))}.
            </li>
          </ul>
        </section>
      </div>
    </div>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sigil Concordance"
      aria-hidden={!open}
      style={{ height: 'var(--app-h, 100%)' }}
      className={`fixed inset-0 z-[60] flex items-center justify-center bg-[#0d0906]/95 text-[#1f150d] p-1.5 sm:p-4 transition-[opacity,visibility] duration-200 ${
        open ? 'opacity-100 visible' : 'opacity-0 invisible pointer-events-none'
      }`}
    >
      {/* Bound Leather & Aged Parchment Tome Book Frame */}
      <div className="book-perspective-stage relative w-full max-w-6xl h-full max-h-[860px] flex flex-col border-[4px] border-[#8b7257] bg-[#201710] pixel-shadow-lg overflow-hidden">
        {/* Minimal Dark Leather Book Header with Simple Top X */}
        <header className="shrink-0 border-b-[3px] border-[#8b7257] bg-[#14100c] text-[#f3e8d6] px-3 sm:px-5 py-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-px text-[10px] text-[#f4d18b] shrink-0" aria-hidden="true">
              ◈
            </span>
            <h1 className="font-px text-[10px] sm:text-[12.5px] text-[#f4d18b] whitespace-nowrap truncate">
              SIGIL CONCORDANCE
            </h1>
            <span className="hidden sm:inline text-[15px] text-[#cbb89d] whitespace-nowrap tabular-nums">
              · Page {currentPage.pageNumber} of {BOOK_PAGES.length} ({currentPage.title})
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {pageIndex > 0 && closingStage === 'idle' && (
              <button
                type="button"
                onClick={() => goToPage(0, 'prev')}
                className="font-px text-[7.5px] px-2.5 py-1.5 border-2 border-[#8b7257] bg-[#2a1f15] hover:bg-[#3a2a1d] text-[#efe0c2] whitespace-nowrap cursor-pointer"
              >
                Contents
              </button>
            )}

            {/* Simple X button at top to rewind to Page 1 -> cover -> close */}
            <button
              type="button"
              onClick={handleCloseViaX}
              disabled={closingStage !== 'idle'}
              aria-label="Close Concordance"
              title="Close book"
              className="w-8 h-8 border-2 border-[#8b7257] bg-[#2a1f15] hover:bg-[#3a2a1d] text-[#f3e8d6] font-px text-[11px] flex items-center justify-center cursor-pointer disabled:opacity-50"
            >
              ✕
            </button>
          </div>
        </header>

        {/* Parchment Book Body Stage (Supports Left/Right Touch & Drag Swipes) */}
        <div
          onPointerDown={handleBookPointerDown}
          onPointerUp={handleBookPointerUp}
          onPointerCancel={() => {
            swipeRef.current = null;
          }}
          className="relative flex-1 min-h-0 flex flex-col overflow-hidden book-parchment-page touch-pan-y select-none"
        >
          {/* Decorative Inner Deckled Parchment Border & Center Spine Gutter */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-[8px] sm:inset-[12px] border border-[#8b7257]/45"
          />
          <div
            aria-hidden="true"
            className="hidden lg:block pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-[16px] opacity-25 z-[5]"
            style={{
              background:
                'linear-gradient(90deg, transparent 0%, rgba(31,21,13,0.4) 44%, rgba(20,14,9,0.72) 50%, rgba(31,21,13,0.4) 56%, transparent 100%)',
            }}
          />

          {/* Scrollable Active Book Page Content */}
          <div
            ref={scrollBodyRef}
            className="relative z-[2] flex-1 min-h-0 overflow-y-auto px-4 sm:px-7 md:px-10 py-4 sm:py-6"
          >
            <div
              key={`page-${pageIndex}-${pageTurnAnim?.dir ?? 'static'}`}
              className={
                pageTurnAnim?.dir === 'next'
                  ? 'animate-book-page-next'
                  : pageTurnAnim?.dir === 'prev' || pageTurnAnim?.dir === 'rewind'
                    ? 'animate-book-page-prev'
                    : ''
              }
            >
              {currentPage.id === 'toc'
                ? renderTableOfContents()
                : currentPage.id === 'clash'
                  ? renderClashMatrix()
                  : currentPage.id === 'tutorial'
                    ? renderRulebook()
                    : renderEntryPage()}
            </div>
          </div>

          {/* 3D Turning Page Leaf Animation Overlay on Every Page Turn */}
          {pageTurnAnim && (
            <div
              key={`leaf-${pageTurnAnim.seq}`}
              aria-hidden="true"
              className={`pointer-events-none absolute inset-y-2 z-20 w-[86%] lg:w-1/2 book-parchment-page border-[3px] border-[#8b7257] shadow-[0_12px_28px_rgba(14,10,6,0.45)] ${
                pageTurnAnim.dir === 'next'
                  ? 'right-2 lg:left-1/2 animate-book-leaf-forward'
                  : pageTurnAnim.dir === 'rewind'
                    ? 'left-2 lg:left-2 animate-book-leaf-rewind'
                    : 'left-2 lg:left-2 animate-book-leaf-backward'
              }`}
            >
              <div className="absolute inset-3 border border-[#8b7257]/40 opacity-60" />
            </div>
          )}

          {/* First-Page Swipe-Back Close Confirmation Popup */}
          {closePromptArmed && pageIndex === 0 && closingStage === 'idle' && (
            <div
              role="status"
              aria-live="polite"
              className="animate-book-popup-in absolute bottom-4 left-1/2 z-30 border-[3px] border-[#c6984b] bg-[#14100c] text-[#f3e8d6] px-4 py-2.5 shadow-[4px_4px_0_rgba(10,7,4,0.85)] flex items-center gap-3 whitespace-nowrap"
            >
              <span className="font-px text-[8px] sm:text-[9px] text-[#f4d18b]">
                Swipe back again to close book
              </span>
              <button
                type="button"
                onClick={runCoverAndClose}
                className="font-px text-[7.5px] px-2 py-1 border border-[#c6984b] bg-[#efe0c2] hover:bg-[#e5cfac] text-[#14100c] cursor-pointer"
              >
                Close
              </button>
            </div>
          )}

          {/* Bottom Book Footer: Page Chevrons + Page Indicator */}
          <footer className="relative z-10 shrink-0 border-t-2 border-[#b99c74] bg-[#e5d1ab]/92 px-3 sm:px-6 py-2 flex items-center justify-between gap-2 text-[#1f150d]">
            <button
              type="button"
              onClick={handleTurnPrev}
              disabled={closingStage !== 'idle'}
              className="font-px text-[8px] px-2.5 py-1.5 border-2 border-[#4f3a26] bg-[#fbf4e4] hover:bg-[#e5cfac] text-[#14100c] cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {pageIndex === 0 ? '‹ Cover' : `‹ Page ${pageIndex}`}
            </button>

            <div className="flex items-center gap-1.5">
              {BOOK_PAGES.map((p, idx) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => goToPage(idx)}
                  aria-label={`Go to Page ${p.pageNumber}: ${p.title}`}
                  title={`Page ${p.pageNumber}: ${p.title}`}
                  className={`h-2.5 transition-all border border-[#4f3a26] cursor-pointer ${
                    idx === pageIndex
                      ? 'w-5 bg-[#14100c]'
                      : 'w-2.5 bg-[#fbf4e4] hover:bg-[#cbb084]'
                  }`}
                />
              ))}
              <span className="ml-1.5 font-px text-[8px] text-[#4f3a26] tabular-nums hidden sm:inline">
                {currentPage.pageNumber}/{BOOK_PAGES.length}
              </span>
            </div>

            <button
              type="button"
              onClick={handleTurnNext}
              disabled={pageIndex >= BOOK_PAGES.length - 1 || closingStage !== 'idle'}
              className="font-px text-[8px] px-2.5 py-1.5 border-2 border-[#4f3a26] bg-[#fbf4e4] hover:bg-[#e5cfac] text-[#14100c] cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              {pageIndex < BOOK_PAGES.length - 1
                ? `Page ${pageIndex + 2} ›`
                : 'End'}
            </button>
          </footer>
        </div>

        {/* Leather Tome Front Cover Closing Sequence Overlay */}
        {closingStage === 'cover' && (
          <div
            aria-hidden="true"
            className="animate-book-cover-shut absolute inset-0 z-40 border-[6px] border-[#c6984b] bg-[#1b130c] flex flex-col items-center justify-center p-6 text-center shadow-[0_24px_48px_rgba(0,0,0,0.8)]"
          >
            <div className="w-full h-full border-[3px] border-[#806441] bg-[#2a1e14] flex flex-col items-center justify-center gap-4 p-6">
              <span className="font-px text-[22px] text-[#f4d18b]">◈</span>
              <div className="font-px text-[14px] sm:text-[18px] text-[#f4d18b] tracking-wider">
                SIGIL CONCORDANCE
              </div>
              <div className="h-[2px] w-32 bg-[#c6984b]" />
              <div className="text-[16px] text-[#cbb89d]">Tome Closed</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

function itemHasFormIcon(entry: ConcordanceEntry): boolean {
  return Boolean(entry.formKey);
}
