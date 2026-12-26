import React, { useEffect, useMemo, useRef, useState } from 'react';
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

  // ── 05–08: Diagonal Form Augmentors ──
  {
    index: '05',
    mlLabel: 'aug-form-dash',
    name: SIGIL_TABLE['aug-form-dash'].displayLabel,
    category: 'form',
    categoryLabel: 'Form',
    slotLabel: 'Corners (NW · NE · SW · SE)',
    validSlots: [...DIAGONAL_SLOTS],
    accentColor: '#1d4ed8',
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
    index: '06',
    mlLabel: 'aug-form-whirl',
    name: SIGIL_TABLE['aug-form-whirl'].displayLabel,
    category: 'form',
    categoryLabel: 'Form',
    slotLabel: 'Corners (NW · NE · SW · SE)',
    validSlots: [...DIAGONAL_SLOTS],
    accentColor: '#1d4ed8',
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
    index: '07',
    mlLabel: 'aug-form-condense',
    name: SIGIL_TABLE['aug-form-condense'].displayLabel,
    category: 'form',
    categoryLabel: 'Form',
    slotLabel: 'Corners (NW · NE · SW · SE)',
    validSlots: [...DIAGONAL_SLOTS],
    accentColor: '#1d4ed8',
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
    index: '08',
    mlLabel: 'aug-form-compress',
    name: SIGIL_TABLE['aug-form-compress'].displayLabel,
    category: 'form',
    categoryLabel: 'Form',
    slotLabel: 'Corners (NW · NE · SW · SE)',
    validSlots: [...DIAGONAL_SLOTS],
    accentColor: '#1d4ed8',
    coverSrc: SIGIL_COVER_IMAGES['aug-form-compress'],
    drawable: true,
    formKey: 'compress',
    description: SIGIL_TABLE['aug-form-compress'].description,
    drawingTip:
      'Draw a flat outer wall bar with a straight shaft pressing inward toward the center (⊣ rotated to match NW, NE, SW, or SE), with no arrowhead.',
    tacticalNote:
      'Dense pressurized sphere dealing strong initial damage (×1.25, below Condense) while massively boosting status effect power (×1.85) and tick speed (0.55× interval). Strongest status amplifier.',
  },

  // ── 09: Positional Anchor ──
  {
    index: '09',
    mlLabel: 'aug-position',
    name: 'Position Anchor',
    category: 'position',
    categoryLabel: 'Position Anchor',
    slotLabel: 'Cardinals (N · E · S · W)',
    validSlots: [...CARDINAL_SLOTS],
    accentColor: '#111111',
    coverSrc: SIGIL_COVER_IMAGES['aug-position'],
    drawable: true,
    description:
      'Cardinal stability anchor drawn along the card edges. Each occupied cardinal adds +7.5% cast stability (up to +30% across all four).',
    drawingTip:
      'Draw a clean arrow pointing outward in the direction of its cardinal slot (N ↑, E →, S ↓, W ←) without a back wall bar.',
    tacticalNote:
      'Essential for stabilizing complex two-stage spells. Fill all 4 cardinal anchors to guarantee maximum Stage 2 stability (+30%).',
  },

  // ── 10–11: Phenomenon Card Modes ──
  {
    index: '10',
    mlLabel: 'aug-pos-projection',
    name: 'Projectile Mode',
    category: 'mode',
    categoryLabel: 'Card Mode',
    slotLabel: 'Card Mode Strip (Shuffle)',
    validSlots: ['C'],
    accentColor: '#1e3a8a',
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
    index: '11',
    mlLabel: 'aug-pos-station',
    name: 'Stationary Mode',
    category: 'mode',
    categoryLabel: 'Card Mode',
    slotLabel: 'Card Mode Strip (Shuffle)',
    validSlots: ['C', ...CARDINAL_SLOTS],
    accentColor: '#111111',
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

const CLASH_ELEMENTS: ElementId[] = ['FIRE', 'WATER', 'EARTH', 'AIR'];
const CLASH_FORMS: SpellFormKey[] = ['dash', 'whirl', 'condense', 'compress', 'base'];
const CLASH_FORM_LABELS: Record<SpellFormKey, string> = {
  dash: 'Dash',
  whirl: 'Whirl',
  condense: 'Condense',
  compress: 'Compress',
  base: 'Bolt (Base)',
};

const GRID_SLOTS: SlotKey[] = ['NW', 'N', 'NE', 'W', 'C', 'E', 'SW', 'S', 'SE'];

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
      <line x1="-1.15" y1="0" x2="1.15" y2="0" stroke="#e5e5e5" strokeWidth="0.04" strokeDasharray="0.12 0.1" />
      <line x1="0" y1="-1.15" x2="0" y2="1.15" stroke="#e5e5e5" strokeWidth="0.04" strokeDasharray="0.12 0.1" />
      <rect
        x="-1.05"
        y="-1.05"
        width="2.1"
        height="2.1"
        fill="none"
        stroke="#e5e5e5"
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
              stroke="#111111"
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
                  stroke="#ffffff"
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
    <div className="grid grid-cols-3 gap-1 w-[124px] shrink-0 border-[3px] border-[#111] p-1 bg-white">
      {GRID_SLOTS.map((slot) => {
        const active = validSet.has(slot);
        return (
          <div
            key={slot}
            className={`aspect-square flex items-center justify-center font-px text-[7px] border ${
              active ? 'border-[#111] text-white' : 'border-[#d4d4d8] bg-[#fafafa] text-[#9a9a9a]'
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

export type ConcordanceTab = 'all' | ConcordanceCategory | 'clash' | 'tutorial';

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
  activePlayer = null,
  castTimeSec = 30,
  initialTab,
  onClose,
  onTabChange,
  onStampSigil,
  onSetMovementMode,
  onLaunchTutorial,
}) => {
  const [filter, setFilter] = useState<ConcordanceTab>('all');
  const [focusedMlLabel, setFocusedMlLabel] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<'cover' | 'strokes'>('cover');
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const onTabChangeRef = useRef(onTabChange);
  onTabChangeRef.current = onTabChange;

  useEffect(() => {
    if (open && initialTab) {
      setFilter(initialTab);
      setFocusedMlLabel(null);
      onTabChangeRef.current?.(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (focusedMlLabel) {
          setFocusedMlLabel(null);
        } else {
          onClose();
        }
      } else if (focusedMlLabel && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        e.preventDefault();
        const idx = CONCORDANCE_ENTRIES.findIndex((item) => item.mlLabel === focusedMlLabel);
        if (idx >= 0) {
          const delta = e.key === 'ArrowRight' ? 1 : -1;
          const next = (idx + delta + CONCORDANCE_ENTRIES.length) % CONCORDANCE_ENTRIES.length;
          setFocusedMlLabel(CONCORDANCE_ENTRIES[next].mlLabel);
          setPreviewMode('cover');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, focusedMlLabel, onClose]);

  useEffect(() => {
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  }, [focusedMlLabel, filter, open]);

  const focusedIdx = focusedMlLabel
    ? CONCORDANCE_ENTRIES.findIndex((e) => e.mlLabel === focusedMlLabel)
    : -1;
  const focusedEntry = focusedIdx >= 0 ? CONCORDANCE_ENTRIES[focusedIdx] : null;

  const groupedSections = useMemo(() => {
    const sections: Array<{
      id: ConcordanceCategory;
      title: string;
      subtitle: string;
      entries: ConcordanceEntry[];
    }> = [
      {
        id: 'effector',
        title: '01–04. Core Effector Sigils',
        subtitle: 'Drawn in Center (C) · Defines the phenomenon’s effects (element is a property of each effector)',
        entries: CONCORDANCE_ENTRIES.filter((e) => e.category === 'effector'),
      },
      {
        id: 'form',
        title: '05–08. Form Augmentors',
        subtitle: 'Drawn in matched diagonal pairs (NW+NE Stage 1, SW+SE Stage 2)',
        entries: CONCORDANCE_ENTRIES.filter((e) => e.category === 'form'),
      },
      {
        id: 'position',
        title: '09. Positional Anchors',
        subtitle: 'Cardinal stability anchors drawn along N, E, S, W (+7.5% stability each, up to +30%)',
        entries: CONCORDANCE_ENTRIES.filter((e) => e.category === 'position'),
      },
      {
        id: 'mode',
        title: '10–11. Phenomenon Card Modes',
        subtitle: 'Projectile and Stationary delivery modes toggled on the Spell Card',
        entries: CONCORDANCE_ENTRIES.filter((e) => e.category === 'mode'),
      },
    ];
    if (filter === 'all') return sections;
    if (filter === 'clash' || filter === 'tutorial') return [];
    return sections.filter((sec) => sec.id === filter);
  }, [filter]);

  const handleSelectFilter = (next: ConcordanceTab) => {
    setFilter(next);
    setFocusedMlLabel(null);
    onTabChange?.(next);
  };

  const handleFocusEntry = (mlLabel: string) => {
    setFocusedMlLabel(mlLabel);
    setPreviewMode('cover');
  };

  const handleStepFocus = (delta: -1 | 1) => {
    if (focusedIdx < 0) return;
    const nextIdx = (focusedIdx + delta + CONCORDANCE_ENTRIES.length) % CONCORDANCE_ENTRIES.length;
    setFocusedMlLabel(CONCORDANCE_ENTRIES[nextIdx].mlLabel);
    setPreviewMode('cover');
  };

  const renderCardStats = (entry: ConcordanceEntry) => {
    if (entry.category === 'effector' && entry.elementId) {
      const def = SIGIL_TABLE[entry.mlLabel];
      const effect = ELEMENT_EFFECTS[entry.elementId]?.[0];
      const durSec = effect ? (effect.durationTicks / 10).toFixed(1) : '—';
      return (
        <div className="grid grid-cols-3 gap-2 pt-2.5 border-t-2 border-[#e5e5e5] text-[15px] tabular-nums">
          <div className="flex items-center gap-1.5 min-w-0">
            <DamagePixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#111]">{def.baseHitDamage} DMG</div>
              <div className="text-[13px] text-[#555] truncate">
                {def.damageCategory === 'THERMAL' ? 'Thermal' : 'Kinetic'}
              </div>
            </div>
          </div>

          {effect && (
            <div className="flex items-center gap-1.5 min-w-0">
              <StatusEffectPixelIcon effectType={effect.effectType} className="w-4 h-4 shrink-0" />
              <div className="min-w-0 leading-tight">
                <div className="font-bold text-[#111] truncate">{effect.label.split(' ')[0]}</div>
                {effect.effectType === 'STUNNED' ? (
                  <div className="text-[13px] font-bold text-[#d62828]">
                    -{formatSecondsShort(computeStunCastTimePenaltySec(effect.durationTicks, 1, castTimeSec))} turn
                  </div>
                ) : (
                  <div className="text-[13px] text-[#555]">{effect.baseTickDamage}/tick</div>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5 min-w-0">
            <DurationPixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#111]">{durSec}s</div>
              <div className="text-[13px] text-[#555]">{effect?.durationTicks ?? 0} ticks</div>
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
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-x-2 gap-y-2 pt-2.5 border-t-2 border-[#e5e5e5] text-[15px] tabular-nums">
          <div className="flex items-center gap-1.5 min-w-0">
            <DamagePixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#111]">×{spec.hitDamageMultiplier.toFixed(2)}</div>
              <div className="text-[13px] text-[#555]">Hit Dmg</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <StatusEffectPixelIcon effectType="BURNING" className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#111]">×{spec.tickDamageMultiplier.toFixed(2)}</div>
              <div className="text-[13px] text-[#555]">Eff. Dmg</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <DurationPixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#111]">×{spec.durationMultiplier.toFixed(2)}</div>
              <div className="text-[13px] text-[#555]">Duration</div>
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
              <div className="font-bold text-[#111] truncate">{fourthStatValue}</div>
              <div className="text-[13px] text-[#555] truncate">{fourthStatLabel}</div>
            </div>
          </div>
        </div>
      );
    }

    if (entry.modeId === 'PROJECTILE') {
      return (
        <div className="grid grid-cols-3 gap-2 pt-2.5 border-t-2 border-[#e5e5e5] text-[15px] tabular-nums">
          <div className="flex items-center gap-1.5 min-w-0">
            <DamagePixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#111]">100%</div>
              <div className="text-[13px] text-[#555]">Direct Hit</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <SpeedPixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#111]">Ranged</div>
              <div className="text-[13px] text-[#555]">Launch</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <DurationPixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#111]">+35%</div>
              <div className="text-[13px] text-[#555]">Clash Surge</div>
            </div>
          </div>
        </div>
      );
    }

    if (entry.modeId === 'STATIONARY') {
      return (
        <div className="grid grid-cols-3 gap-2 pt-2.5 border-t-2 border-[#e5e5e5] text-[15px] tabular-nums">
          <div className="flex items-center gap-1.5 min-w-0">
            <ShieldAnchorPixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#111]">
                ×{STATIONARY_FORTIFICATION_MULT.toFixed(2)}
              </div>
              <div className="text-[13px] text-[#555]">Wall Clash</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <DamagePixelIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#111]">0 DMG</div>
              <div className="text-[13px] text-[#555]">Nullify Only</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <StationaryModeIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[#111]">Stays</div>
              <div className="text-[13px] text-[#555]">In Arena</div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="grid grid-cols-3 gap-2 pt-2.5 border-t-2 border-[#e5e5e5] text-[15px] tabular-nums">
        <div className="flex items-center gap-1.5 min-w-0">
          <ShieldAnchorPixelIcon className="w-4 h-4 shrink-0" />
          <div className="min-w-0 leading-tight">
            <div className="font-bold text-[#111]">+7.5%</div>
            <div className="text-[13px] text-[#555]">Per Slot</div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 min-w-0">
          <StationaryModeIcon className="w-4 h-4 shrink-0" />
          <div className="min-w-0 leading-tight">
            <div className="font-bold text-[#111]">+30%</div>
            <div className="text-[13px] text-[#555]">Max Cap</div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 min-w-0">
          <DurationPixelIcon className="w-4 h-4 shrink-0" />
          <div className="min-w-0 leading-tight">
            <div className="font-bold text-[#111]">4 Slots</div>
            <div className="text-[13px] text-[#555]">N·E·S·W</div>
          </div>
        </div>
      </div>
    );
  };

  const renderFocusedDetail = (entry: ConcordanceEntry) => {
    const def = SIGIL_TABLE[entry.mlLabel];
    const elementEffect = entry.elementId ? ELEMENT_EFFECTS[entry.elementId]?.[0] : null;
    const formSpec = entry.formKey ? FORM_SPECS[entry.formKey] : null;
    const totalDotTicks = elementEffect
      ? Math.floor(elementEffect.durationTicks / elementEffect.intervalTicks)
      : 0;
    const totalDotDamage = elementEffect ? totalDotTicks * elementEffect.baseTickDamage : 0;
    const strokeCount = CANONICAL_SIGIL_STROKES[entry.mlLabel]?.length ?? 0;

    return (
      <div className="max-w-5xl mx-auto space-y-6 pb-8">
        {/* Sub-navigation bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b-2 border-[#e5e5e5]">
          <button
            type="button"
            onClick={() => setFocusedMlLabel(null)}
            className="pixel-btn bg-white text-[#111] hover:bg-[#f4f4f5] text-[9px] px-3 py-2 min-h-[40px] whitespace-nowrap"
          >
            ← Back to Index
          </button>

          <div className="flex items-center gap-2">
            <span className="text-[18px] text-[#555] tabular-nums mr-1">
              Entry {entry.index} / {String(CONCORDANCE_ENTRIES.length).padStart(2, '0')}
            </span>
            <button
              type="button"
              onClick={() => handleStepFocus(-1)}
              className="pixel-btn bg-white text-[#111] hover:bg-[#f4f4f5] text-[9px] px-3 py-2 min-h-[40px] whitespace-nowrap"
            >
              Prev
            </button>
            <button
              type="button"
              onClick={() => handleStepFocus(1)}
              className="pixel-btn bg-white text-[#111] hover:bg-[#f4f4f5] text-[9px] px-3 py-2 min-h-[40px] whitespace-nowrap"
            >
              Next
            </button>
          </div>
        </div>

        {/* Two-column detailed breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Official Symbol Cover Showcase + Stroke Guide Toggle + Slot Map */}
          <div className="lg:col-span-5 flex flex-col items-center gap-5">
            <div className="w-full max-w-[320px] border-[4px] border-[#111] bg-white pixel-shadow">
              <div
                className="px-3.5 py-2.5 flex items-center justify-between text-white border-b-[3px] border-[#111]"
                style={{ backgroundColor: entry.accentColor }}
              >
                <span className="font-px text-[11px] truncate">{entry.name}</span>
                <span className="font-px text-[9px] opacity-90 tabular-nums">#{entry.index}</span>
              </div>

              <div className="p-5 flex flex-col items-center justify-center bg-white aspect-square">
                {previewMode === 'strokes' && entry.drawable ? (
                  <StrokeOrderGuideSvg
                    mlLabel={entry.mlLabel}
                    accentColor={entry.accentColor}
                    className="w-full h-full max-w-[236px]"
                  />
                ) : (
                  <img
                    src={entry.coverSrc}
                    alt={`Official symbol for ${entry.name}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full max-w-[228px] object-contain"
                  />
                )}
              </div>

              <div className="px-3.5 py-2.5 border-t-[3px] border-[#111] bg-[#fafafa] flex items-center justify-between gap-2 text-[16px]">
                <span className="text-[#444]">
                  {entry.drawable
                    ? `${strokeCount} stroke${strokeCount === 1 ? '' : 's'}`
                    : 'Card Mode Emblem'}
                </span>
                {entry.drawable && (
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewMode((m) => (m === 'cover' ? 'strokes' : 'cover'))
                    }
                    className="font-px text-[8px] px-2.5 py-1.5 border-2 border-[#111] bg-white hover:bg-[#f4f4f5] whitespace-nowrap"
                  >
                    {previewMode === 'cover' ? 'Stroke Guide' : 'Official Cover'}
                  </button>
                )}
              </div>
            </div>

            {/* Placement + Action */}
            <div className="w-full max-w-[320px] flex items-center justify-between gap-4 border-[3px] border-[#111] bg-[#fafafa] p-3.5">
              <div className="space-y-1 min-w-0">
                <div className="font-px text-[8.5px] text-[#111]">Valid Card Slots</div>
                <div className="text-[17px] text-[#444] leading-snug">{entry.slotLabel}</div>
                {entry.drawable && onStampSigil && (
                  <button
                    type="button"
                    disabled={!canStampToCard}
                    onClick={() => {
                      onStampSigil(entry.mlLabel);
                      onClose();
                    }}
                    className="pixel-btn mt-2 bg-[#111] text-white hover:bg-[#27272a] text-[8px] px-2.5 py-2 min-h-[38px] whitespace-nowrap"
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
                    className="pixel-btn mt-2 bg-[#111] text-white hover:bg-[#27272a] text-[8px] px-2.5 py-2 min-h-[38px] whitespace-nowrap"
                  >
                    Use {entry.modeId === 'PROJECTILE' ? 'Projectile' : 'Stationary'}
                  </button>
                )}
              </div>
              <SlotPlacementDiagram
                validSlots={entry.validSlots}
                accentColor={entry.accentColor}
              />
            </div>
          </div>

          {/* Right Column: Full Mechanical Breakdown */}
          <div className="lg:col-span-7 space-y-6">
            <div>
              <div className="flex items-center gap-2 text-[17px] text-[#555]">
                <span>Index {entry.index}</span>
                <span aria-hidden="true">·</span>
                <span>{entry.categoryLabel}</span>
                <span aria-hidden="true">·</span>
                <span>{entry.slotLabel}</span>
              </div>
              <div className="flex items-center gap-3 mt-1.5">
                {entry.elementId ? (
                  <ElementPixelIcon element={entry.elementId} className="w-7 h-7 shrink-0" />
                ) : entry.formKey ? (
                  <FormPixelIcon formKey={entry.formKey} className="w-7 h-7 shrink-0" />
                ) : (
                  <StationaryModeIcon className="w-7 h-7 shrink-0" />
                )}
                <h2 className="font-px text-[20px] md:text-[24px] text-[#111] leading-snug">
                  {entry.name}
                </h2>
              </div>
              <p className="mt-2.5 text-[21px] text-[#333] leading-snug">{entry.description}</p>
            </div>

            {/* Combat & Mechanical Parameters Table */}
            <div className="border-[3px] border-[#111] bg-white">
              <div className="px-4 py-2.5 bg-[#111] text-white font-px text-[9.5px]">
                Combat &amp; Mechanical Parameters
              </div>

              {entry.category === 'effector' && entry.elementId && elementEffect && def && (
                <div className="divide-y-2 divide-[#e5e5e5] text-[19px] tabular-nums">
                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <DamagePixelIcon className="w-5 h-5 shrink-0" />
                      <span>Base Direct Hit Damage</span>
                    </span>
                    <span className="font-px text-[12px] text-[#d62828]">
                      {def.baseHitDamage} DMG
                    </span>
                  </div>

                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <StatusEffectPixelIcon
                        effectType={elementEffect.effectType}
                        className="w-5 h-5 shrink-0"
                      />
                      <span>Inherited Status Effect</span>
                    </span>
                    <span className="font-bold text-[#111]">{elementEffect.label}</span>
                  </div>

                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <SpeedPixelIcon className="w-5 h-5 shrink-0" />
                      <span>Status Tick Damage &amp; Cadence</span>
                    </span>
                    <span className="font-bold text-[#111]">
                      {elementEffect.baseTickDamage} DMG every{' '}
                      {(elementEffect.intervalTicks / 10).toFixed(1)}s ({elementEffect.intervalTicks}t)
                    </span>
                  </div>

                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <DurationPixelIcon className="w-5 h-5 shrink-0" />
                      <span>Effect Duration &amp; Full DoT</span>
                    </span>
                    <span className="font-bold text-[#111]">
                      {(elementEffect.durationTicks / 10).toFixed(1)}s ({elementEffect.durationTicks}t) ·{' '}
                      {totalDotDamage} total DoT
                    </span>
                  </div>

                  {(elementEffect.effectType === 'STUNNED' || entry.elementId === 'AIR') && (
                    <div className="px-4 py-3 flex items-center justify-between gap-4 bg-[#fef2f2]">
                      <span className="flex items-center gap-2.5 text-[#7f1d1d]">
                        <DurationPixelIcon className="w-5 h-5 shrink-0" />
                        <span>
                          {entry.elementId === 'AIR'
                            ? 'Wind Pushback & Stun Penalty'
                            : 'Stun Cast-Time Reduction'}
                        </span>
                      </span>
                      <span className="font-px text-[11px] text-[#d62828] text-right">
                        -
                        {formatSecondsShort(
                          computeElementStunPenaltySec(
                            entry.elementId,
                            elementEffect.durationTicks,
                            { castTimeSec },
                          ),
                        )}{' '}
                        next turn (×{getTimeBracketStunMultiplier(castTimeSec)})
                      </span>
                    </div>
                  )}

                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <ShieldAnchorPixelIcon className="w-5 h-5 shrink-0" />
                      <span>Stage 1 Stability Contribution</span>
                    </span>
                    <span className="font-bold text-[#15803d]">+30% (Core Required)</span>
                  </div>

                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="text-[#444]">Damage Category</span>
                    <span className="font-bold text-[#111]">
                      {def.damageCategory === 'THERMAL' ? 'Thermal' : 'Kinetic'}
                    </span>
                  </div>
                </div>
              )}

              {entry.category === 'form' && formSpec && (
                <div className="divide-y-2 divide-[#e5e5e5] text-[19px] tabular-nums">
                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <DamagePixelIcon className="w-5 h-5 shrink-0" />
                      <span>Hit Damage Multiplier</span>
                    </span>
                    <span className="font-px text-[12px] text-[#d62828]">
                      ×{formSpec.hitDamageMultiplier.toFixed(2)}
                    </span>
                  </div>

                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <StatusEffectPixelIcon effectType="BURNING" className="w-5 h-5 shrink-0" />
                      <span>Effect Damage &amp; Tick Rate</span>
                    </span>
                    <span className="font-bold text-[#111] text-right">
                      ×{formSpec.tickDamageMultiplier.toFixed(2)} dmg · ×
                      {(1 / formSpec.intervalMultiplier).toFixed(2)} rate
                    </span>
                  </div>

                  {entry.formKey === 'whirl' && (
                    <div className="px-4 py-3 flex items-center justify-between gap-4 bg-[#eff6ff]">
                      <span className="flex items-center gap-2.5 text-[#1e3a8a]">
                        <StatusEffectPixelIcon effectType="WAVE_SURGE" className="w-5 h-5 shrink-0" />
                        <span>Signature Wave Effect</span>
                      </span>
                      <span className="font-bold text-[#1d4ed8] text-right">
                        Wave Current (sustained multi-pulse &amp; DoT)
                      </span>
                    </div>
                  )}

                  {entry.formKey === 'condense' && (
                    <div className="px-4 py-3 flex items-center justify-between gap-4 bg-[#fef2f2]">
                      <span className="flex items-center gap-2.5 text-[#7f1d1d]">
                        <StatusEffectPixelIcon effectType="BLEEDING" className="w-5 h-5 shrink-0" />
                        <span>Signature Spear Effect</span>
                      </span>
                      <span className="font-bold text-[#d62828] text-right">
                        Bleeding (2 DMG / 0.5s for 3.0s)
                      </span>
                    </div>
                  )}

                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <DurationPixelIcon className="w-5 h-5 shrink-0" />
                      <span>Duration &amp; Earth Stun Scaling</span>
                    </span>
                    <span className="font-bold text-[#111] text-right">
                      ×{formSpec.durationMultiplier.toFixed(2)} dur ·{' '}
                      <span className="text-[#d62828]">
                        -{formatSecondsShort(
                          computeStunCastTimePenaltySec(
                            Math.round(
                              ELEMENT_EFFECTS.EARTH[0].durationTicks * formSpec.durationMultiplier,
                            ),
                            1,
                            castTimeSec,
                          ),
                        )}{' '}
                        Stun
                      </span>
                    </span>
                  </div>

                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <PiercePixelIcon className="w-5 h-5 shrink-0" />
                      <span>Target Penetration (Pierce)</span>
                    </span>
                    <span className="font-bold text-[#1d4ed8]">
                      {formSpec.penetrationCount === Infinity
                        ? '∞ Persistent Area'
                        : `${formSpec.penetrationCount} target${formSpec.penetrationCount === 1 ? '' : 's'}`}
                    </span>
                  </div>

                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <SpeedPixelIcon className="w-5 h-5 shrink-0" />
                      <span>Projectile Speed &amp; Caster Recoil</span>
                    </span>
                    <span className="font-bold text-[#111]">
                      ×{formSpec.speedMultiplier.toFixed(2)} speed · {formSpec.recoilImpulse} recoil
                    </span>
                  </div>

                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <ShieldAnchorPixelIcon className="w-5 h-5 shrink-0" />
                      <span>Stage 3 Stability Contribution</span>
                    </span>
                    <span className="font-bold text-[#15803d]">
                      +20% per matched pair (+40% for all 4)
                    </span>
                  </div>

                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <StationaryModeIcon className="w-5 h-5 shrink-0" />
                      <span>Slot Orientation</span>
                    </span>
                    <span className="font-bold text-[#111]">
                      {formSpec.rotateToSlotDirection
                        ? 'Rotates to slot direction'
                        : 'Fixed orientation'}
                    </span>
                  </div>

                  <div className="px-4 py-3 grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#fafafa]">
                    <div>
                      <div className="font-px text-[8px] text-[#555]">Stage 1 (Top Pair NW+NE)</div>
                      <div className="text-[17px] text-[#111] mt-1 leading-snug">
                        {formSpec.stage1Summary}
                      </div>
                    </div>
                    <div>
                      <div className="font-px text-[8px] text-[#555]">Stage 2 (Bot Pair SW+SE)</div>
                      <div className="text-[17px] text-[#111] mt-1 leading-snug">
                        {formSpec.stage2Summary}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {entry.mlLabel === 'aug-position' && (
                <div className="divide-y-2 divide-[#e5e5e5] text-[19px] tabular-nums">
                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <ShieldAnchorPixelIcon className="w-5 h-5 shrink-0" />
                      <span>Stability Per Occupied Anchor</span>
                    </span>
                    <span className="font-px text-[12px] text-[#15803d]">+7.5%</span>
                  </div>
                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <StationaryModeIcon className="w-5 h-5 shrink-0" />
                      <span>Maximum Stage 2 Stability</span>
                    </span>
                    <span className="font-bold text-[#111]">+30% (all 4 cardinals)</span>
                  </div>
                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <DurationPixelIcon className="w-5 h-5 shrink-0" />
                      <span>Eligible Slots</span>
                    </span>
                    <span className="font-bold text-[#111]">North · East · South · West</span>
                  </div>
                </div>
              )}

              {entry.modeId === 'PROJECTILE' && (
                <div className="divide-y-2 divide-[#e5e5e5] text-[19px] tabular-nums">
                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <DamagePixelIcon className="w-5 h-5 shrink-0" />
                      <span>Direct Hit Scaling</span>
                    </span>
                    <span className="font-px text-[12px] text-[#d62828]">100% Base × Form</span>
                  </div>
                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <DurationPixelIcon className="w-5 h-5 shrink-0" />
                      <span>Opponent Reaction Window</span>
                    </span>
                    <span className="font-bold text-[#111] text-right">
                      Counter-Cast clash or Take Hit
                    </span>
                  </div>
                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <SpeedPixelIcon className="w-5 h-5 shrink-0" />
                      <span>Clash Victory Rules</span>
                    </span>
                    <span className="font-bold text-[#111] text-right">
                      +{Math.round((POWER_SURGE_DAMAGE_MULT - 1) * 100)}% Surge vs. Projectile · 1.0×
                      vs. Wall
                    </span>
                  </div>
                </div>
              )}

              {entry.modeId === 'STATIONARY' && (
                <div className="divide-y-2 divide-[#e5e5e5] text-[19px] tabular-nums">
                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <ShieldAnchorPixelIcon className="w-5 h-5 shrink-0" />
                      <span>Wall Clash Fortification</span>
                    </span>
                    <span className="font-px text-[12px] text-[#1e3a8a]">
                      ×{STATIONARY_FORTIFICATION_MULT.toFixed(2)} Collision Power
                    </span>
                  </div>
                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <DamagePixelIcon className="w-5 h-5 shrink-0" />
                      <span>Clash Outcome &amp; Damage</span>
                    </span>
                    <span className="font-bold text-[#111] text-right">
                      0 DMG · Nullifies only (no boost)
                    </span>
                  </div>
                  <div className="px-4 py-3 flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2.5 text-[#444]">
                      <StationaryModeIcon className="w-5 h-5 shrink-0" />
                      <span>Standing Arena Persistence</span>
                    </span>
                    <span className="font-bold text-[#111] text-right">
                      Same clash matrix · breaks after blocking 1 spell
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Drawing Guidance & Combat Synergy */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="border-2 border-[#111] bg-[#fafafa] p-4 space-y-1.5">
                <div className="font-px text-[8.5px] text-[#111]">
                  {entry.drawable ? 'How to Draw Cleanly' : 'How to Activate'}
                </div>
                <p className="text-[18px] text-[#333] leading-snug">{entry.drawingTip}</p>
              </div>

              <div className="border-2 border-[#111] bg-[#fafafa] p-4 space-y-1.5">
                <div className="font-px text-[8.5px] text-[#111]">Combat Synergy</div>
                <p className="text-[18px] text-[#333] leading-snug">{entry.tacticalNote}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Quick Index Strip for instant sigil switching */}
        <div className="pt-4 border-t-2 border-[#e5e5e5]">
          <div className="font-px text-[8px] text-[#555] mb-2">Jump to Sigil</div>
          <div className="flex flex-wrap gap-1.5">
            {CONCORDANCE_ENTRIES.map((item) => {
              const active = item.mlLabel === entry.mlLabel;
              return (
                <button
                  key={item.mlLabel}
                  type="button"
                  onClick={() => handleFocusEntry(item.mlLabel)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 border-2 border-[#111] text-[15px] transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#111] text-white'
                      : 'bg-white text-[#111] hover:bg-[#f4f4f5]'
                  }`}
                >
                  <span className="font-px text-[7.5px] tabular-nums opacity-80">
                    {item.index}
                  </span>
                  <span>{item.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const renderClashMatrix = () => {
    const surgePct = Math.round((POWER_SURGE_DAMAGE_MULT - 1) * 100);
    return (
      <div className="max-w-6xl mx-auto space-y-8 pb-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-[20px] text-[#444]">
            When a defender triggers Counter-Cast, both phenomena collide in a character-free arena
            clash decided by Element power thresholds, Form geometry, and Stationary Wall fortification.
          </p>
          <span className="font-px text-[8px] text-[#111] uppercase tracking-wider whitespace-nowrap">
            Counter Clash Rules
          </span>
        </div>

        {/* Core Collision & Victory Rules */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="border-[3px] border-[#111] bg-white p-4 space-y-1.5 pixel-shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-px text-[9px] text-[#1e3a8a]">Stationary Phenomena</span>
              <span className="font-px text-[10px] text-[#111] tabular-nums">
                ×{STATIONARY_FORTIFICATION_MULT.toFixed(2)} PWR
              </span>
            </div>
            <p className="text-[17px] text-[#333] leading-snug">
              Any Stationary phenomenon gains ×{STATIONARY_FORTIFICATION_MULT.toFixed(2)} collision
              power both as a live Counter and while standing in the arena. They{' '}
              <strong>only nullify</strong> (0 DMG, no boost) and shatter after blocking one spell.
            </p>
          </div>

          <div className="border-[3px] border-[#111] bg-white p-4 space-y-1.5 pixel-shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-px text-[9px] text-[#b45309]">Projectile vs. Projectile</span>
              <span className="font-px text-[10px] text-[#d62828] tabular-nums">
                +{surgePct}% + STUN
              </span>
            </div>
            <p className="text-[17px] text-[#333] leading-snug">
              Overpowering a rival Projectile triggers <strong>+{surgePct}% hit &amp; status power</strong>{' '}
              plus punishing <strong>Surge Stun</strong> (-
              {formatSecondsShort(
                computeElementStunPenaltySec('FIRE', 24, { boosted: true, castTimeSec }),
              )}{' '}
              on Fire/Water at {castTimeSec}s bracket ×{getTimeBracketStunMultiplier(castTimeSec)},
              and boosted Earth/Wind knockdowns hit even harder).
            </p>
          </div>

          <div className="border-[3px] border-[#111] bg-white p-4 space-y-1.5 pixel-shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-px text-[9px] text-[#111]">Stationary Breach</span>
              <span className="font-px text-[10px] text-[#555] tabular-nums">1.00× BASE</span>
            </div>
            <p className="text-[17px] text-[#333] leading-snug">
              A strong Projectile can smash through a live or standing Stationary phenomenon,
              shattering it and hitting at standard <strong>1.00× base power</strong> with no Power
              Surge boost.
            </p>
          </div>
        </section>

        {/* 4x4 Element Power-Threshold Matrix */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b-2 border-[#111]">
            <h2 className="font-px text-[10.5px] md:text-[11.5px] text-[#111]">
              Element-vs-Element Power Thresholds
            </h2>
            <span className="text-[17px] text-[#555]">
              Row element needs listed × effective power to overcome Column element (lower = easier)
            </span>
          </div>

          <div className="overflow-x-auto border-[3px] border-[#111] bg-white pixel-shadow-sm">
            <table className="w-full border-collapse text-left min-w-[600px]">
              <thead>
                <tr className="bg-[#111] text-white">
                  <th className="p-3 font-px text-[8.5px] border-r-2 border-[#27272a] w-[140px]">
                    Caster \ Rival
                  </th>
                  {CLASH_ELEMENTS.map((colEl) => (
                    <th
                      key={colEl}
                      className="p-3 font-px text-[9px] border-r-2 last:border-r-0 border-[#27272a]"
                    >
                      <div className="flex items-center gap-2">
                        <ElementPixelIcon element={colEl} className="w-4 h-4 shrink-0" />
                        <span>{ELEMENT_VISUALS[colEl].name}</span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y-2 divide-[#e5e5e5]">
                {CLASH_ELEMENTS.map((rowEl) => (
                  <tr key={rowEl}>
                    <th className="p-3 bg-[#fafafa] border-r-2 border-[#111] font-px text-[9px] text-[#111]">
                      <div className="flex items-center gap-2">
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
                          ? 'bg-[#f0fdf4] text-[#15803d]'
                          : ix.overcomeRatio >= 1.3
                            ? 'bg-[#fef2f2] text-[#b91c1c]'
                            : 'bg-white text-[#111]';
                      return (
                        <td
                          key={colEl}
                          className={`p-3 border-r-2 last:border-r-0 border-[#e5e5e5] align-top ${toneClass}`}
                        >
                          <div className="flex items-baseline justify-between gap-2 tabular-nums">
                            <span className="font-px text-[11px]">
                              {ix.overcomeRatio.toFixed(2)}×
                            </span>
                            <span className="text-[13px] font-bold opacity-80 truncate">
                              {ix.overcomeRatio <= 1.0
                                ? 'Favored'
                                : ix.overcomeRatio >= 1.3
                                  ? 'Uphill'
                                  : 'Even'}
                            </span>
                          </div>
                          <div className="text-[15px] font-bold text-[#111] mt-1 leading-tight">
                            {ix.reactionTitle}
                          </div>
                          <div className="text-[13px] text-[#555] mt-0.5 leading-snug">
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

        {/* 4x4 Form Geometry Matrix */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b-2 border-[#111]">
            <h2 className="font-px text-[10.5px] md:text-[11.5px] text-[#111]">
              Form-vs-Form Geometry Multipliers
            </h2>
            <span className="text-[17px] text-[#555]">
              Dash &gt; Whirl &gt; Condense &gt; Compress &gt; Dash · Bolt (Base) neutral baseline
            </span>
          </div>

          <div className="overflow-x-auto border-[3px] border-[#111] bg-white pixel-shadow-sm">
            <table className="w-full border-collapse text-left min-w-[560px]">
              <thead>
                <tr className="bg-[#111] text-white">
                  <th className="p-3 font-px text-[8.5px] border-r-2 border-[#27272a] w-[140px]">
                    Caster \ Rival
                  </th>
                  {CLASH_FORMS.map((colForm) => (
                    <th
                      key={colForm}
                      className="p-3 font-px text-[9px] border-r-2 last:border-r-0 border-[#27272a]"
                    >
                      <div className="flex items-center gap-2">
                        <FormPixelIcon formKey={colForm} className="w-4 h-4 shrink-0" />
                        <span>{CLASH_FORM_LABELS[colForm]}</span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y-2 divide-[#e5e5e5]">
                {CLASH_FORMS.map((rowForm) => (
                  <tr key={rowForm}>
                    <th className="p-3 bg-[#fafafa] border-r-2 border-[#111] font-px text-[9px] text-[#111]">
                      <div className="flex items-center gap-2">
                        <FormPixelIcon formKey={rowForm} className="w-4 h-4 shrink-0" />
                        <span>{CLASH_FORM_LABELS[rowForm]}</span>
                      </div>
                    </th>
                    {CLASH_FORMS.map((colForm) => {
                      const fx = FORM_INTERACTIONS[rowForm][colForm];
                      const toneClass =
                        fx.multiplier >= 1.15
                          ? 'bg-[#f0fdf4] text-[#15803d]'
                          : fx.multiplier <= 0.9
                            ? 'bg-[#fef2f2] text-[#b91c1c]'
                            : 'bg-white text-[#111]';
                      return (
                        <td
                          key={colForm}
                          className={`p-3 border-r-2 last:border-r-0 border-[#e5e5e5] align-top ${toneClass}`}
                        >
                          <div className="font-px text-[11px] tabular-nums">
                            ×{fx.multiplier.toFixed(2)}
                          </div>
                          <div className="text-[14px] text-[#444] mt-1 leading-snug">{fx.note}</div>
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

  const drawerBgCls =
    activePlayer === 0
      ? 'bg-[#fff5f5]'
      : activePlayer === 1
        ? 'bg-[#eef5ff]'
        : 'bg-white';
  const drawerHeaderCls =
    activePlayer === 0
      ? 'border-[#b91c1c] bg-[#fee2e2]'
      : activePlayer === 1
        ? 'border-[#1d4ed8] bg-[#dbeafe]'
        : 'border-[#111] bg-[#fafafa]';
  const drawerTitleCls =
    activePlayer === 0
      ? 'text-[#7f1d1d]'
      : activePlayer === 1
        ? 'text-[#1e3a8a]'
        : 'text-[#111]';
  const drawerCloseCls =
    activePlayer === 0
      ? 'bg-[#b91c1c] text-white hover:bg-[#991b1b]'
      : activePlayer === 1
        ? 'bg-[#1d4ed8] text-white hover:bg-[#1e40af]'
        : 'bg-[#111] text-white hover:bg-[#27272a]';
  const tabActiveCls =
    activePlayer === 0
      ? 'bg-[#b91c1c] text-white'
      : activePlayer === 1
        ? 'bg-[#1d4ed8] text-white'
        : 'bg-[#111] text-white';
  const tabBorderCls =
    activePlayer === 0
      ? 'border-[#991b1b]'
      : activePlayer === 1
        ? 'border-[#1e3a8a]'
        : 'border-[#111]';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sigil Concordance"
      aria-hidden={!open}
      style={{ height: 'var(--app-h, 100%)' }}
      className={`fixed top-0 left-0 right-0 z-50 flex flex-col text-[#111] transition-[transform,visibility] duration-300 ease-out ${drawerBgCls} ${
        open ? 'translate-x-0 visible' : 'translate-x-full invisible pointer-events-none'
      }`}
    >
      {/* Top Bar */}
      <header className={`shrink-0 border-b-[4px] ${drawerHeaderCls}`}>
        <div className="max-w-6xl mx-auto px-3 sm:px-4 md:px-8 py-3 flex flex-col gap-2.5">
          {/* Row 1: Title + Close always pinned top-right */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-baseline gap-3 min-w-0">
              <h1
                className={`font-px text-[12px] sm:text-[14px] md:text-[15px] whitespace-nowrap shrink-0 ${drawerTitleCls}`}
              >
                Sigil Concordance
              </h1>
              <span className="hidden sm:inline text-[18px] text-[#555] whitespace-nowrap tabular-nums">
                {CONCORDANCE_ENTRIES.length} Indexed Sigils
              </span>
            </div>

            <button
              type="button"
              onClick={onClose}
              className={`pixel-btn text-[9px] px-3.5 py-2 min-h-[40px] whitespace-nowrap shrink-0 cursor-pointer ${drawerCloseCls}`}
            >
              Close
            </button>
          </div>

          {/* Row 2: Interactive Category Filter Tabs (wrap cleanly, zero clipped scrollbar) */}
          <div className={`flex flex-wrap items-center gap-1 p-1 border-2 bg-white w-full sm:w-fit ${tabBorderCls}`}>
            {(
              [
                { id: 'all', label: 'All (11)' },
                { id: 'effector', label: 'Effectors (4)' },
                { id: 'form', label: 'Forms (4)' },
                { id: 'position', label: 'Anchors (1)' },
                { id: 'mode', label: 'Modes (2)' },
                { id: 'clash', label: 'Clash Matrix' },
                { id: 'tutorial', label: 'How to Play' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                data-tutorial-target={item.id === 'clash' ? 'concordance-clash-tab' : undefined}
                onClick={() => handleSelectFilter(item.id)}
                className={`font-px text-[7.5px] md:text-[8px] px-2.5 py-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  filter === item.id && !focusedEntry
                    ? tabActiveCls
                    : activePlayer === 0
                      ? 'bg-white text-[#7f1d1d] hover:bg-[#fee2e2]'
                      : activePlayer === 1
                        ? 'bg-white text-[#1e3a8a] hover:bg-[#dbeafe]'
                        : 'bg-white text-[#444] hover:bg-[#f4f4f5] hover:text-[#111]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Scrollable Body */}
      <div ref={scrollBodyRef} className="flex-1 overflow-y-auto px-4 md:px-8 py-6 md:py-8">
        {focusedEntry ? (
          renderFocusedDetail(focusedEntry)
        ) : filter === 'clash' ? (
          renderClashMatrix()
        ) : filter === 'tutorial' ? (
          <div className="max-w-5xl mx-auto space-y-6 pb-10">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b-[3px] border-[#111]">
              <div>
                <h2 className="font-px text-[13px] md:text-[15px] text-[#111]">
                  How to Play Glyph Mania
                </h2>
                <p className="text-[19px] text-[#444] mt-1">
                  Quick-reference rulebook for drawing spells, stabilizing cards, counter-casting,
                  and winning elemental clashes.
                </p>
              </div>
              {onLaunchTutorial && (
                <button
                  type="button"
                  onClick={onLaunchTutorial}
                  className="pixel-btn bg-[#d62828] hover:bg-[#b91c1c] text-white text-[9px] min-h-[44px] px-4 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Play Interactive Tutorial →
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <section className="border-[3px] border-[#111] bg-white p-5 space-y-2.5 pixel-shadow-sm">
                <h3 className="font-px text-[10px] text-[#d62828]">
                  01. Drawing &amp; Card Stability
                </h3>
                <p className="text-[18px] text-[#333] leading-snug">
                  Every spell is drawn directly onto the 9-zone Spell Card before your turn timer
                  expires. Higher Stability heals the cracks on your card and reduces misfire risk:
                </p>
                <ul className="space-y-1.5 text-[17px] text-[#222] tabular-nums">
                  <li>
                    <strong>Center Slot (C):</strong> Required Effector Sigil (such as Fire, Water,
                    Earth, or Air) defining your phenomenon&apos;s effects (its element is a
                    property of the effector) — adds <strong>+30%</strong> Stability.
                  </li>
                  <li>
                    <strong>4 Cardinal Anchors (N, E, S, W):</strong> Draw Stationary glyphs for{' '}
                    <strong>+7.5%</strong> each (up to <strong>+30%</strong>).
                  </li>
                  <li>
                    <strong>Diagonal Form Pairs (NW+NE &amp; SW+SE):</strong> Matching pairs add{' '}
                    <strong>+20%</strong> each (up to <strong>+40%</strong>, reaching 100% Pristine).
                  </li>
                </ul>
              </section>

              <section className="border-[3px] border-[#111] bg-white p-5 space-y-2.5 pixel-shadow-sm">
                <h3 className="font-px text-[10px] text-[#1d4ed8]">
                  02. Forms &amp; Two-Stage Chains
                </h3>
                <p className="text-[18px] text-[#333] leading-snug">
                  Diagonal pairs must match horizontally across the top (Stage 1) and bottom (Stage
                  2). Leaving forms blank defaults cleanly to neutral <strong>Bolt (×1.00)</strong>:
                </p>
                <ul className="space-y-1.5 text-[17px] text-[#222]">
                  <li>
                    <strong>Dash:</strong> High-velocity jet surge (×1.32 hit, ×1.48 speed, 2×
                    pierce) that slices through Whirl waves.
                  </li>
                  <li>
                    <strong>Whirl:</strong> Smaller initial hit (×0.45) followed by sustained multi-hit
                    wave pulses and 2× duration.
                  </li>
                  <li>
                    <strong>Condense:</strong> Piercing spear with highest initial hit (×1.65) plus
                    Bleeding DoT.
                  </li>
                  <li>
                    <strong>Compress:</strong> Pressurized sphere with ×1.25 hit and ×1.85 rapid
                    elemental effect ticks.
                  </li>
                </ul>
              </section>

              <section className="border-[3px] border-[#111] bg-white p-5 space-y-2.5 pixel-shadow-sm">
                <h3 className="font-px text-[10px] text-[#111]">
                  03. Projectile vs. Stationary Guard
                </h3>
                <p className="text-[18px] text-[#333] leading-snug">
                  Flip the card mode in the top-right corner of the Spell Card (resets to Projectile
                  every turn):
                </p>
                <ul className="space-y-1.5 text-[17px] text-[#222]">
                  <li>
                    <strong>Projectile:</strong> Launches across the arena to damage and afflict the
                    opponent.
                  </li>
                  <li>
                    <strong>Stationary Guard:</strong> Gains <strong>×1.35</strong> clash defense
                    both as a live Counter and while standing on future turns. Guards only nullify
                    (0 DMG, zero effects applied) and shatter after blocking one spell.
                  </li>
                  <li>
                    <strong>Anti-Stall:</strong> Casting walls back-to-back suffers -25% Wall
                    Fatigue; spamming 3 in a row triggers Wall Overload backlash.
                  </li>
                </ul>
              </section>

              <section className="border-[3px] border-[#111] bg-white p-5 space-y-2.5 pixel-shadow-sm">
                <h3 className="font-px text-[10px] text-[#b45309]">
                  04. Counter Clashes &amp; Scaled Stun
                </h3>
                <p className="text-[18px] text-[#333] leading-snug">
                  When a spell manifests, the Preview Card unleashes automatically after a short
                  pause, then you can either{' '}
                  <strong>Take Hit</strong> or draw a live <strong>Counter-Cast</strong>:
                </p>
                <ul className="space-y-1.5 text-[17px] text-[#222] tabular-nums">
                  <li>
                    <strong>Power Surge:</strong> Overpowering a rival Projectile grants{' '}
                    <strong>+35% DMG</strong> and <strong>Surge Stun</strong> (breaching a Guard
                    deals base 1.0× with no surge).
                  </li>
                  <li>
                    <strong>Bracket-Scaled Stun:</strong> Stun scales with your Cast Time bracket
                    (15s ×0.5 · 20s ×0.75 · 30s ×1.0 · 45s ×1.5 · 60s ×2.0). Currently{' '}
                    <strong>
                      {castTimeSec}s (×{getTimeBracketStunMultiplier(castTimeSec)})
                    </strong>
                    : Earth -
                    {formatSecondsShort(computeElementStunPenaltySec('EARTH', 24, { castTimeSec }))}
                    , Wind -
                    {formatSecondsShort(computeElementStunPenaltySec('AIR', 24, { castTimeSec }))},
                    Surge -
                    {formatSecondsShort(
                      computeElementStunPenaltySec('FIRE', 24, { boosted: true, castTimeSec }),
                    )}
                    +.
                  </li>
                  <li>
                    <strong>Clean Effects:</strong> Elemental animations end right after damage is
                    dealt and never play when blocked.
                  </li>
                </ul>
              </section>
            </div>
          </div>
        ) : (
          <div className="max-w-6xl mx-auto space-y-8 pb-8">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-[20px] text-[#444]">
                Select any sigil card to inspect its official cover, stroke guide, combat math, and
                valid card slots.
              </p>
              <span className="text-[17px] text-[#555] tabular-nums">
                {groupedSections.reduce((sum, s) => sum + s.entries.length, 0)} of{' '}
                {CONCORDANCE_ENTRIES.length} shown
              </span>
            </div>

            {groupedSections.map((section) => (
              <section key={section.id} className="space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b-2 border-[#111]">
                  <h2 className="font-px text-[10.5px] md:text-[11.5px] text-[#111]">
                    {section.title}
                  </h2>
                  <span className="text-[17px] text-[#555]">{section.subtitle}</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {section.entries.map((entry) => (
                    <button
                      key={entry.mlLabel}
                      type="button"
                      onClick={() => handleFocusEntry(entry.mlLabel)}
                      className="group text-left border-[3px] border-[#111] bg-white pixel-shadow-sm hover:-translate-y-0.5 transition-transform flex flex-col justify-between p-4 gap-3.5"
                    >
                      {/* Top Clean Metadata Row */}
                      <div className="w-full flex items-center justify-between gap-2 text-[16px] text-[#555]">
                        <span className="tabular-nums">
                          <span className="font-px text-[9px] text-[#111] mr-1.5">
                            {entry.index}
                          </span>
                          {entry.categoryLabel} · {entry.validSlots.join('/')}
                        </span>
                        {entry.elementId ? (
                          <ElementPixelIcon element={entry.elementId} className="w-4 h-4 shrink-0" />
                        ) : entry.formKey ? (
                          <FormPixelIcon formKey={entry.formKey} className="w-4 h-4 shrink-0" />
                        ) : entry.category === 'position' ? (
                          <ShieldAnchorPixelIcon className="w-4 h-4 shrink-0" />
                        ) : (
                          <StationaryModeIcon className="w-4 h-4 shrink-0" />
                        )}
                      </div>

                      {/* Official Symbol Cover Example + Name + Summary */}
                      <div className="w-full flex items-center gap-4">
                        <div className="shrink-0 w-[88px] h-[88px] border-[3px] border-[#111] bg-white p-2 flex items-center justify-center">
                          <img
                            src={entry.coverSrc}
                            alt={`Symbol cover for ${entry.name}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div
                            className="font-px text-[12px] leading-snug truncate"
                            style={{ color: entry.accentColor }}
                          >
                            {entry.name}
                          </div>
                          <p className="mt-1 text-[17px] text-[#444] leading-snug line-clamp-3">
                            {entry.description}
                          </p>
                        </div>
                      </div>

                      {/* Icon-Driven Stats Summary */}
                      <div className="w-full space-y-2.5">
                        {renderCardStats(entry)}
                        <div className="flex items-center justify-between text-[15px] text-[#555] pt-1">
                          <span className="truncate">{entry.slotLabel}</span>
                          <span className="font-px text-[8px] text-[#111] group-hover:underline whitespace-nowrap shrink-0">
                            Inspect →
                          </span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
