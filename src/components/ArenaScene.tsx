import React, { useEffect, useRef } from 'react';
import { ELEMENT_VISUALS, FORM_SPECS, formatSecondsShort } from '../engine/sigilRegistry';
import type {
  ActiveStatusEffect,
  ClashContender,
  ClashResolution,
  ElementId,
  FormKey,
  MovementMode,
  WizardReactionState,
} from '../engine/types';
import { ExpandableText } from './ExpandableText';
import { PixiArenaFx } from './PixiArenaFx';
import {
  ElementPixelIcon,
  FullscreenPixelIcon,
  HomePixelIcon,
  WizardSprite,
} from './PixelIcons';

export interface ActiveWallState {
  element: ElementId;
  form: FormKey;
  stage2Form: FormKey | null;
  name: string;
  hp: number;
  maxHp: number;
  /** Number of caster turns remaining before this untouched standing Stationary wall naturally decays. */
  turnsRemaining: number;
  /** Full ClashContender snapshot so standing Stationary phenomena clash through the exact same matrix. */
  contender?: ClashContender;
}

export interface ArenaFighterState {
  id: 0 | 1;
  name: string;
  hp: number;
  maxHp: number;
  wardShield: number;
  activeWall: ActiveWallState | null;
  /** Consecutive Stationary casts without an intervening Projectile (drives Wall Fatigue & Overload). */
  wallStreak: number;
  pendingStunSec: number;
  statuses: ActiveStatusEffect[];
}

export interface ArenaActionVisual {
  id: string;
  caster: 0 | 1;
  target: 0 | 1;
  element: ElementId;
  mode: MovementMode;
  stage1Form: FormKey | 'base';
  stage2Form: FormKey | null;
  phase:
    | 'spawning'
    | 'launching'
    | 'hover'
    | 'resuming-impact'
    | 'impact'
    | 'wave-sustain'
    | 'stage2'
    | 'stationary-pulse'
    | 'fizzle'
    | 'idle';
  recoilOffset: number;
  surged?: boolean;
}

export interface ArenaClashVisual {
  id: string;
  incoming: ClashContender;
  counter: ClashContender;
  resolution: ClashResolution;
  phase:
    | 'counter-manifest'
    | 'incoming-approach'
    | 'clash-lock'
    | 'resolve-nullify'
    | 'resolve-breach'
    | 'resolve-surge'
    | 'resolve-standoff';
}

export interface FloatingTextEvent {
  id: string;
  target: 0 | 1;
  text: string;
  color: string;
  durationMs?: number;
}

export interface ArenaDefenceState {
  open: boolean;
  defenderName: string;
  secondsLeft: number;
  totalSeconds: number;
  counterDrawSec: number;
  incomingSpellName: string;
  incomingElement: ElementId;
  incomingMode: MovementMode;
  incomingForm: FormKey;
  incomingClashPower: number;
  untimed?: boolean;
  disableTakeHit?: boolean;
}

interface ArenaSceneProps {
  active: boolean;
  fighters: [ArenaFighterState, ArenaFighterState];
  activePlayer: 0 | 1;
  castingPlayer: 0 | 1 | null;
  hitPlayer: 0 | 1 | null;
  hitSeq: number;
  wizardReactions: [WizardReactionState, WizardReactionState];
  flashArena: boolean;
  cameraShake: { id: number; intensity: 'normal' | 'heavy' } | null;
  sceneCut: { id: number; label: string; accent: string } | null;
  transientCaption: string | null;
  actionVisual: ArenaActionVisual | null;
  clashVisual: ArenaClashVisual | null;
  hideCharacters: boolean;
  floatingTexts: FloatingTextEvent[];
  defenceState: ArenaDefenceState;
  nextTurnPrompt: {
    open: boolean;
    nextPlayerId: 0 | 1;
    nextPlayerName: string;
  };
  winner: ArenaFighterState | null;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onCounterCast: () => void;
  onTakeHit: () => void;
  onProceedNextTurn: () => void;
  onRestart: () => void;
  onGoHome?: () => void;
}

function getWizardMotionClasses(
  idx: 0 | 1,
  reaction: WizardReactionState,
  fighter: ArenaFighterState,
  isHit: boolean,
  isCasting: boolean,
): { poseClass: string; tintClass: string; animKey: string } {
  const dir = idx === 0 ? 'left' : 'right';

  if (reaction.kind === 'stun-knockdown') {
    return {
      poseClass: `animate-mage-knockdown-${dir}`,
      tintClass: 'animate-mage-red-tint',
      animKey: `p${idx}-kd-${reaction.seq}`,
    };
  }
  if (reaction.kind === 'stun-getup') {
    return {
      poseClass: `animate-mage-getup-${dir}`,
      tintClass: '',
      animKey: `p${idx}-gu-${reaction.seq}`,
    };
  }
  if (reaction.kind === 'wind-pushback') {
    const boostSuffix = reaction.intensity === 'boosted' ? '-boost' : '';
    return {
      poseClass: `animate-mage-wind-push-${dir}${boostSuffix}`,
      tintClass: isHit ? 'animate-mage-red-tint' : '',
      animKey: `p${idx}-wind-${reaction.seq}`,
    };
  }
  if (reaction.kind === 'burn-flail') {
    return {
      poseClass: 'animate-mage-burn-flail',
      tintClass: 'animate-mage-burn-tint',
      animKey: `p${idx}-burn-${reaction.seq}`,
    };
  }
  if (reaction.kind === 'soaked-shiver') {
    return {
      poseClass: 'animate-mage-soaked-shiver',
      tintClass: 'animate-mage-soaked-tint',
      animKey: `p${idx}-soak-${reaction.seq}`,
    };
  }
  if (reaction.kind === 'hit-stagger' || isHit) {
    return {
      poseClass: `animate-mage-stagger-${dir}`,
      tintClass: 'animate-mage-red-tint',
      animKey: `p${idx}-hit-${reaction.seq}`,
    };
  }
  if (isCasting) {
    return {
      poseClass: 'animate-mage-hop',
      tintClass: '',
      animKey: `p${idx}-cast`,
    };
  }

  // Lingering status idle posture while between impacts
  if (fighter.statuses.some((s) => s.effectType === 'BURNING')) {
    return {
      poseClass: 'animate-mage-burn-flail',
      tintClass: 'animate-mage-burn-tint',
      animKey: `p${idx}-status-burn`,
    };
  }
  if (fighter.statuses.some((s) => s.effectType === 'SLOWED')) {
    return {
      poseClass: 'animate-mage-soaked-shiver',
      tintClass: 'animate-mage-soaked-tint',
      animKey: `p${idx}-status-soak`,
    };
  }

  return {
    poseClass: 'animate-mage-idle-bob',
    tintClass: '',
    animKey: `p${idx}-idle`,
  };
}

export const ArenaScene: React.FC<ArenaSceneProps> = ({
  active,
  fighters,
  activePlayer,
  castingPlayer,
  hitPlayer,
  hitSeq,
  wizardReactions,
  flashArena,
  cameraShake,
  sceneCut,
  transientCaption,
  actionVisual,
  clashVisual,
  hideCharacters,
  floatingTexts,
  defenceState,
  nextTurnPrompt,
  winner,
  isFullscreen,
  onToggleFullscreen,
  onCounterCast,
  onTakeHit,
  onProceedNextTurn,
  onRestart,
  onGoHome,
}) => {
  const cameraLayerRef = useRef<HTMLDivElement | null>(null);
  const mageLRef = useRef<HTMLDivElement | null>(null);
  const mageRRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = cameraLayerRef.current;
    if (!el || !cameraShake) return;
    el.classList.remove('animate-arena-camera-shake', 'animate-arena-camera-shake-heavy');
    void el.offsetWidth;
    el.classList.add(
      cameraShake.intensity === 'heavy'
        ? 'animate-arena-camera-shake-heavy'
        : 'animate-arena-camera-shake',
    );
  }, [cameraShake]);

  const selfFighter = fighters[activePlayer];
  const oppIndex: 0 | 1 = activePlayer === 0 ? 1 : 0;
  const pips = Array.from({ length: defenceState.totalSeconds }, (_, idx) => idx);
  const selfHpPct = Math.max(0, Math.round((selfFighter.hp / selfFighter.maxHp) * 100));

  const p0Motion = getWizardMotionClasses(
    0,
    wizardReactions[0],
    fighters[0],
    hitPlayer === 0,
    castingPlayer === 0,
  );
  const p1Motion = getWizardMotionClasses(
    1,
    wizardReactions[1],
    fighters[1],
    hitPlayer === 1,
    castingPlayer === 1,
  );

  const renderOverheadOpponentBar = (fighter: ArenaFighterState) => {
    const pct = Math.max(0, Math.round((fighter.hp / fighter.maxHp) * 100));
    const fill = fighter.id === 0 ? 'bg-[#d62828]' : 'bg-[#1d4ed8]';
    const guardPower = fighter.activeWall?.contender?.baseClashPower ?? fighter.wardShield;
    return (
      <div className="flex flex-col items-center gap-0.5 mb-0.5">
        <div className="flex items-center gap-1.5">
          <div className="w-[58px] h-[8px] border-2 border-[#111] bg-white">
            <div className={`h-full transition-all duration-200 ${fill}`} style={{ width: `${pct}%` }} />
          </div>
          <span className="font-px text-[7px] tabular-nums text-[#111]">{fighter.hp}</span>
        </div>
        {(fighter.activeWall || fighter.pendingStunSec > 0 || fighter.statuses.length > 0) && (
          <div className="flex flex-col items-center gap-0.5 text-[12px] leading-none max-w-[96px] text-center">
            {fighter.activeWall && (
              <span className="text-[#1e3a8a] font-bold tabular-nums whitespace-nowrap">
                PWR {guardPower} · {fighter.activeWall.turnsRemaining}T
              </span>
            )}
            {(fighter.pendingStunSec > 0 || fighter.statuses.length > 0) && (
              <div className="flex flex-wrap items-center justify-center gap-1">
                {fighter.pendingStunSec > 0 && (
                  <span className="text-[#d62828] font-bold tabular-nums whitespace-nowrap">
                    -{formatSecondsShort(fighter.pendingStunSec)}
                  </span>
                )}
                {(() => {
                  const uniqueStatuses: Array<{ effectType: string; name: string; count: number }> = [];
                  for (const st of fighter.statuses) {
                    const name = st.label.split(' ')[0];
                    const existing = uniqueStatuses.find((u) => u.effectType === st.effectType);
                    if (existing) {
                      existing.count += 1;
                    } else {
                      uniqueStatuses.push({ effectType: st.effectType, name, count: 1 });
                    }
                  }
                  return uniqueStatuses.slice(0, 2).map((st) => (
                    <span key={st.effectType} className="text-[#b45309] whitespace-nowrap">
                      {st.name}
                      {st.count > 1 ? ` ×${st.count}` : ''}
                    </span>
                  ));
                })()}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const selfGuardPower =
    selfFighter.activeWall?.contender?.baseClashPower ?? selfFighter.wardShield;

  return (
    <section className="relative w-full h-full overflow-clip bg-white select-none">
      {/* Camera Shake Layer: wraps sky, castle, ground, wizards, PixiJS WebGL FX, and crimson impact flash */}
      <div ref={cameraLayerRef} className="absolute inset-0 will-change-transform">
        {flashArena && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-20 bg-[#dc2626]/20"
          />
        )}

        {/* Retro Pixel Sky + Castle */}
        <svg
          className="absolute inset-0 w-full h-full"
          viewBox="0 0 400 300"
          preserveAspectRatio="xMidYMax slice"
          aria-hidden="true"
        >
          <g fill="#ececec">
            <rect x="30" y="40" width="60" height="12" />
            <rect x="42" y="30" width="36" height="12" />
            <rect x="18" y="52" width="84" height="8" />
            <rect x="260" y="70" width="70" height="12" />
            <rect x="274" y="60" width="40" height="12" />
            <rect x="248" y="82" width="94" height="8" />
          </g>
          <g fill="#dedede" transform="translate(0,-24)">
            <rect x="150" y="150" width="14" height="54" />
            <rect x="146" y="142" width="22" height="10" />
            <rect x="170" y="170" width="40" height="34" />
            <rect x="176" y="164" width="8" height="6" />
            <rect x="196" y="164" width="8" height="6" />
            <rect x="214" y="156" width="14" height="48" />
            <rect x="210" y="148" width="22" height="10" />
            <rect x="180" y="184" width="12" height="20" fill="#cfcfcf" />
          </g>
        </svg>

        {/* Ground */}
        <div className="absolute left-0 right-0 top-[calc(62%+4px)] bottom-0 bg-[#e9e9e9]">
          <svg className="w-full h-full" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <pattern id="arena-dots" width="24" height="16" patternUnits="userSpaceOnUse">
                <rect x="4" y="4" width="4" height="4" fill="#bdbdbd" />
                <rect x="16" y="12" width="4" height="4" fill="#bdbdbd" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#arena-dots)" />
          </svg>
        </div>
        <div className="absolute left-0 right-0 top-[62%] h-[4px] bg-[#111]" />

        {/* Minimized Active Player Health Bar (Hidden in character-free Clash Cinema) */}
        {!hideCharacters && (
          <div className={`absolute top-3 sm:top-4 z-20 ${activePlayer === 0 ? 'left-3 sm:left-4' : 'right-3 sm:right-4'}`}>
            <div
              className={`w-[min(56vw,202px)] border-[3px] bg-white/95 px-2.5 py-1.5 ${
                activePlayer === 0
                  ? 'border-[#d62828] pixel-shadow-red'
                  : 'border-[#1d4ed8] pixel-shadow-blue'
              }`}
              style={{
                borderTopWidth: '6px',
                borderTopColor: activePlayer === 0 ? '#d62828' : '#1d4ed8',
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <ExpandableText
                    text={`P${activePlayer + 1} · ${selfFighter.name}`}
                    className={`font-px text-[8px] leading-snug ${
                      activePlayer === 0 ? 'text-[#b91c1c]' : 'text-[#1d4ed8]'
                    }`}
                  />
                </div>
                <span className="font-px text-[8px] tabular-nums text-[#111] shrink-0">
                  {selfFighter.hp}/{selfFighter.maxHp}
                </span>
              </div>
              <div className="mt-1 h-2.5 border-2 border-[#111] bg-[#f4f4f5]">
                <div
                  className={`h-full transition-all duration-200 ${
                    activePlayer === 0 ? 'bg-[#d62828]' : 'bg-[#1d4ed8]'
                  }`}
                  style={{ width: `${selfHpPct}%` }}
                />
              </div>
              {(selfFighter.activeWall ||
                selfFighter.pendingStunSec > 0 ||
                selfFighter.statuses.length > 0) && (
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[14px] leading-none">
                  {selfFighter.activeWall && (
                    <span className="text-[#1e3a8a] font-bold tabular-nums">
                      Guard PWR {selfGuardPower} · {selfFighter.activeWall.turnsRemaining}T
                    </span>
                  )}
                  {selfFighter.pendingStunSec > 0 && (
                    <span className="text-[#d62828] font-bold tabular-nums">
                      Stun -{formatSecondsShort(selfFighter.pendingStunSec)}
                    </span>
                  )}
                  {selfFighter.statuses[0] && (
                    <div className="min-w-0 max-w-full">
                      <ExpandableText
                        text={selfFighter.statuses[0].label}
                        className="text-[#b45309] leading-tight"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Arena Corner Controls: Home + Enter / Exit Fullscreen */}
        <div
          className={`absolute top-3 sm:top-4 z-30 flex items-center gap-2 ${
            activePlayer === 0 ? 'right-3 sm:right-4' : 'left-3 sm:left-4'
          }`}
        >
          {onGoHome && (
            <button
              type="button"
              onClick={onGoHome}
              aria-label="Return to Home Screen"
              title="Return to Home Screen"
              className="border-[3px] border-[#111] bg-white/95 hover:bg-[#f4f4f5] text-[#111] p-2 pixel-shadow-sm flex items-center gap-1.5 cursor-pointer"
            >
              <HomePixelIcon className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline font-px text-[8px] whitespace-nowrap">Home</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            className="border-[3px] border-[#111] bg-white/95 hover:bg-[#f4f4f5] text-[#111] p-2 pixel-shadow-sm flex items-center gap-1.5 cursor-pointer"
          >
            <FullscreenPixelIcon isFullscreen={isFullscreen} className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline font-px text-[8px] whitespace-nowrap">
              {isFullscreen ? 'Exit Full' : 'Fullscreen'}
            </span>
          </button>
        </div>

        {/* Clash Interaction Readout Plate */}
        {clashVisual &&
          (clashVisual.phase === 'clash-lock' ||
            clashVisual.phase === 'resolve-nullify' ||
            clashVisual.phase === 'resolve-breach' ||
            clashVisual.phase === 'resolve-surge' ||
            clashVisual.phase === 'resolve-standoff') && (
            <div className="pointer-events-none absolute inset-x-3 top-3 sm:top-4 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-30 sm:w-[min(94%,580px)]">
              <div
                className="border-[4px] border-[#111] bg-white/95 px-4 py-3 pixel-shadow text-[#111]"
                style={{
                  borderTopWidth: '6px',
                  borderTopColor:
                    clashVisual.phase === 'resolve-surge'
                      ? '#f59e0b'
                      : clashVisual.resolution.elementInteraction.tintColor,
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-px text-[10px] sm:text-[11px] text-[#111]">
                    {clashVisual.phase === 'clash-lock'
                      ? clashVisual.resolution.elementInteraction.reactionTitle
                      : clashVisual.resolution.headline}
                  </span>
                  <span className="text-[16px] text-[#555] tabular-nums">
                    {ELEMENT_VISUALS[clashVisual.incoming.element].name} vs{' '}
                    {ELEMENT_VISUALS[clashVisual.counter.element].name} · ×
                    {clashVisual.resolution.elementInteraction.overcomeRatio.toFixed(2)} req
                  </span>
                </div>

                <div className="mt-2 grid grid-cols-2 gap-2.5 border-t-2 border-[#e5e5e5] pt-2 text-[16px] tabular-nums">
                  <div className="min-w-0">
                    <div className="flex items-start gap-1.5 font-bold text-[#111] leading-snug">
                      <ElementPixelIcon element={clashVisual.incoming.element} className="w-4 h-4 shrink-0 mt-0.5" />
                      <span className="break-words">{clashVisual.incoming.spellName}</span>
                    </div>
                    <div className="text-[15px] text-[#555]">
                      PWR{' '}
                      <strong className="text-[#111]">
                        {clashVisual.resolution.incomingEffectivePower}
                      </strong>{' '}
                      · {FORM_SPECS[clashVisual.incoming.stage1Form].displayLabel}
                      {clashVisual.incoming.mode === 'STATIONARY' ? ' · Guard ×1.35' : ''}
                    </div>
                  </div>

                  <div className="min-w-0 text-right">
                    <div className="flex items-start justify-end gap-1.5 font-bold text-[#111] leading-snug">
                      <span className="break-words">{clashVisual.counter.spellName}</span>
                      <ElementPixelIcon element={clashVisual.counter.element} className="w-4 h-4 shrink-0 mt-0.5" />
                    </div>
                    <div className="text-[15px] text-[#555]">
                      PWR{' '}
                      <strong className="text-[#111]">
                        {clashVisual.resolution.counterEffectivePower}
                      </strong>{' '}
                      · {FORM_SPECS[clashVisual.counter.stage1Form].displayLabel}
                      {clashVisual.counter.mode === 'STATIONARY' ? ' · Guard ×1.35' : ''}
                    </div>
                  </div>
                </div>

                <div className="mt-1.5 text-[16px] text-[#333] leading-snug">
                  {clashVisual.phase === 'clash-lock'
                    ? `${clashVisual.resolution.counterFormInteraction.note} · ${clashVisual.resolution.elementInteraction.summary}`
                    : clashVisual.resolution.detailLine}
                </div>
              </div>
            </div>
          )}

        {/* Minimal Transient Caption (dropped below corner HUD on mobile to prevent overlap) */}
        {transientCaption && !clashVisual && (
          <div className="pointer-events-none absolute top-[72px] sm:top-4 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-24px)]">
            <div className="border-2 border-[#111] bg-[#111]/85 text-white font-px text-[8px] sm:text-[8.5px] leading-snug px-2.5 sm:px-3 py-1 sm:py-1.5 text-center break-words">
              {transientCaption}
            </div>
          </div>
        )}

        {/* Arena Playfield */}
        <div className="absolute inset-0">
          {/* Edge Floating Text Anchor for Active Off-Screen Caster */}
          <div
            className={`pointer-events-none absolute top-[28%] z-30 ${
              activePlayer === 0 ? 'left-3 sm:left-8' : 'right-3 sm:right-8'
            }`}
          >
            {floatingTexts
              .filter((ft) => ft.target === activePlayer)
              .map((ft) => (
                <div
                  key={ft.id}
                  className={`animate-dmg-float-pop-edge absolute ${
                    activePlayer === 0 ? 'left-0 origin-bottom-left' : 'right-0 origin-bottom-right'
                  } whitespace-nowrap font-px text-[16px] sm:text-[22px] md:text-[28px] leading-none bg-white border-[3px] sm:border-[4px] border-[#111] px-2.5 sm:px-3.5 py-1.5 sm:py-2 pixel-shadow max-w-[calc(100vw-24px)] truncate`}
                  style={{
                    color: ft.color,
                    animationDuration: ft.durationMs ? `${ft.durationMs}ms` : undefined,
                  }}
                >
                  {ft.text}
                </div>
              ))}
          </div>

          {/* Player 1 Wizard (anchored very close to left edge so incoming pheno hovers mid-screen) */}
          <div
            ref={mageLRef}
            className={`absolute bottom-[38%] flex flex-col items-center gap-1 transition-all duration-300 ${
              hideCharacters || activePlayer === 0
                ? '-left-[180px] opacity-0 pointer-events-none'
                : 'left-[3%] sm:left-[5%]'
            }`}
            style={{
              transform:
                !hideCharacters &&
                activePlayer !== 0 &&
                actionVisual &&
                actionVisual.caster === 0 &&
                actionVisual.recoilOffset !== 0
                  ? `translateX(${actionVisual.recoilOffset}px)`
                  : undefined,
            }}
          >
            {!hideCharacters && activePlayer !== 0 && (
              <div className="pointer-events-none absolute bottom-full left-0 z-30 mb-3 sm:mb-4">
                {floatingTexts
                  .filter((ft) => ft.target === 0)
                  .map((ft) => (
                    <div
                      key={ft.id}
                      className="animate-dmg-float-pop-edge absolute left-0 bottom-0 origin-bottom-left whitespace-nowrap font-px text-[16px] sm:text-[22px] md:text-[30px] leading-none bg-white border-[3px] sm:border-[4px] border-[#111] px-2.5 sm:px-3.5 py-1.5 sm:py-2 pixel-shadow max-w-[calc(100vw-24px)] truncate"
                      style={{
                        color: ft.color,
                        animationDuration: ft.durationMs ? `${ft.durationMs}ms` : undefined,
                      }}
                    >
                      {ft.text}
                    </div>
                  ))}
              </div>
            )}

            {oppIndex === 0 && renderOverheadOpponentBar(fighters[0])}

            <span className="font-px text-[8.5px] whitespace-nowrap px-1.5 py-0.5 bg-[#fef2f2] text-[#b91c1c] border border-[#d62828]">
              {fighters[0].name}
            </span>
            <div
              key={`${p0Motion.animKey}-${hitPlayer === 0 ? hitSeq : 0}`}
              className={`relative ${p0Motion.poseClass}`}
            >
              <div className={p0Motion.tintClass}>
                <WizardSprite
                  playerIndex={0}
                  isHit={
                    hitPlayer === 0 ||
                    wizardReactions[0].kind === 'stun-knockdown' ||
                    wizardReactions[0].kind === 'burn-flail'
                  }
                  className="w-[64px] h-[92px] md:w-[82px] md:h-[116px]"
                />
              </div>
            </div>
          </div>

          {/* Player 2 Wizard (anchored very close to right edge so incoming pheno hovers mid-screen) */}
          <div
            ref={mageRRef}
            className={`absolute bottom-[38%] flex flex-col items-center gap-1 transition-all duration-300 ${
              hideCharacters || activePlayer === 1
                ? '-right-[180px] opacity-0 pointer-events-none'
                : 'right-[3%] sm:right-[5%]'
            }`}
            style={{
              transform:
                !hideCharacters &&
                activePlayer !== 1 &&
                actionVisual &&
                actionVisual.caster === 1 &&
                actionVisual.recoilOffset !== 0
                  ? `translateX(${actionVisual.recoilOffset}px)`
                  : undefined,
            }}
          >
            {!hideCharacters && activePlayer !== 1 && (
              <div className="pointer-events-none absolute bottom-full right-0 z-30 mb-3 sm:mb-4">
                {floatingTexts
                  .filter((ft) => ft.target === 1)
                  .map((ft) => (
                    <div
                      key={ft.id}
                      className="animate-dmg-float-pop-edge absolute right-0 bottom-0 origin-bottom-right whitespace-nowrap font-px text-[16px] sm:text-[22px] md:text-[30px] leading-none bg-white border-[3px] sm:border-[4px] border-[#111] px-2.5 sm:px-3.5 py-1.5 sm:py-2 pixel-shadow max-w-[calc(100vw-24px)] truncate"
                      style={{
                        color: ft.color,
                        animationDuration: ft.durationMs ? `${ft.durationMs}ms` : undefined,
                      }}
                    >
                      {ft.text}
                    </div>
                  ))}
              </div>
            )}

            {oppIndex === 1 && renderOverheadOpponentBar(fighters[1])}

            <span className="font-px text-[8.5px] whitespace-nowrap px-1.5 py-0.5 bg-[#eff6ff] text-[#1d4ed8] border border-[#1d4ed8]">
              {fighters[1].name}
            </span>
            <div
              key={`${p1Motion.animKey}-${hitPlayer === 1 ? hitSeq : 0}`}
              className={`relative ${p1Motion.poseClass}`}
            >
              <div className={p1Motion.tintClass}>
                <WizardSprite
                  playerIndex={1}
                  isHit={
                    hitPlayer === 1 ||
                    wizardReactions[1].kind === 'stun-knockdown' ||
                    wizardReactions[1].kind === 'burn-flail'
                  }
                  className="w-[64px] h-[92px] md:w-[82px] md:h-[116px]"
                />
              </div>
            </div>
          </div>

          {/* PixiJS v8 WebGL Arena FX Layer */}
          <PixiArenaFx
            active={active}
            fighters={fighters}
            activePlayer={activePlayer}
            actionVisual={actionVisual}
            clashVisual={clashVisual}
            hideCharacters={hideCharacters}
            wizardReactions={wizardReactions}
            mageLRef={mageLRef}
            mageRRef={mageRRef}
          />
        </div>
      </div>

      {/* Crisp Cutscene Shutter Wipe Transition between Attack, Clash, and Result Scenes */}
      {sceneCut && (
        <div
          key={sceneCut.id}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-50 overflow-hidden flex items-center justify-center"
        >
          <div
            className="animate-scene-cut-wipe absolute inset-y-0 -inset-x-8 bg-[#111] flex flex-col justify-center"
            style={{
              borderTop: `8px solid ${sceneCut.accent}`,
              borderBottom: `8px solid ${sceneCut.accent}`,
            }}
          >
            <div
              className="w-full h-1.5 opacity-80 mb-3"
              style={{ backgroundColor: sceneCut.accent }}
            />
            <div
              className="w-full h-0.5 opacity-45"
              style={{ backgroundColor: '#ffffff' }}
            />
            <div
              className="w-full h-1.5 opacity-80 mt-3"
              style={{ backgroundColor: sceneCut.accent }}
            />
          </div>
          <div
            className="animate-scene-cut-label relative z-10 border-[4px] border-white bg-[#111] px-5 py-3 text-white font-px text-[12px] sm:text-[15px] tracking-wide whitespace-nowrap"
            style={{ boxShadow: `6px 6px 0 ${sceneCut.accent}` }}
          >
            {sceneCut.label}
          </div>
        </div>
      )}

      {/* Reaction Window: Counter-Cast against Projectile OR Stationary Guard */}
      {defenceState.open && (
        <div
          role="status"
          className="absolute inset-x-3 bottom-4 sm:bottom-6 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[min(94%,470px)] z-30 bg-white border-[4px] border-[#111] pixel-shadow p-3 sm:p-3.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <ExpandableText
                text={`${defenceState.defenderName}: Counter or Yield`}
                className="font-px text-[9px] sm:text-[10px] leading-relaxed text-[#111]"
              />
            </div>
            <span className="font-px text-[8px] text-[#555] tabular-nums whitespace-nowrap shrink-0 mt-0.5">
              PWR {defenceState.incomingClashPower}
              {defenceState.incomingMode === 'STATIONARY' ? ' ×1.35' : ''}
            </span>
          </div>

          <div className="mt-1 flex items-start gap-2 text-[15px] sm:text-[17px] leading-snug text-[#333]">
            <ElementPixelIcon element={defenceState.incomingElement} className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="min-w-0">
              <strong className="text-[#111]">{defenceState.incomingSpellName}</strong> ·{' '}
              {ELEMENT_VISUALS[defenceState.incomingElement].name}{' '}
              {FORM_SPECS[defenceState.incomingForm].displayLabel}{' '}
              {defenceState.incomingMode === 'STATIONARY' ? '(Stationary Guard)' : '(Projectile)'}
            </span>
          </div>

          {!defenceState.untimed && (
            <div className="flex gap-1 my-2 sm:my-2.5">
              {pips.map((i) => (
                <span
                  key={i}
                  className={`flex-1 h-3 sm:h-3.5 border-2 border-[#111] ${
                    i < defenceState.secondsLeft ? 'bg-[#111]' : 'bg-white'
                  }`}
                />
              ))}
            </div>
          )}

          <div
            className={`grid items-center gap-2 sm:gap-2.5 ${
              defenceState.untimed ? 'grid-cols-2 mt-2.5' : 'grid-cols-[auto_1fr_1fr]'
            }`}
          >
            {!defenceState.untimed && (
              <span className="font-px text-[13px] sm:text-[15px] min-w-[26px] sm:min-w-[34px] text-center tabular-nums text-[#111]">
                {defenceState.secondsLeft}
              </span>
            )}
            <button
              type="button"
              data-tutorial-target="arena-counter-btn"
              onClick={onCounterCast}
              className="pixel-btn w-full bg-[#d62828] hover:bg-[#b91c1c] text-white text-[7.5px] sm:text-[9px] leading-snug min-h-[44px] px-2 sm:px-2.5 py-1.5 text-center whitespace-normal sm:whitespace-nowrap cursor-pointer"
            >
              {defenceState.untimed
                ? 'Counter Cast (No Timer)'
                : `Counter Cast (${defenceState.counterDrawSec}s)`}
            </button>
            <button
              type="button"
              onClick={onTakeHit}
              disabled={Boolean(defenceState.disableTakeHit)}
              className="pixel-btn w-full bg-white hover:bg-[#f4f4f5] text-[#111] text-[7.5px] sm:text-[9px] leading-snug min-h-[44px] px-2 sm:px-2.5 py-1.5 text-center whitespace-normal sm:whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {defenceState.incomingMode === 'STATIONARY' ? 'Let Guard Stand' : 'Take Hit'}
            </button>
          </div>
        </div>
      )}

      {/* Manual Proceed Button — color-coded for upcoming player */}
      {nextTurnPrompt.open && !defenceState.open && !winner && (
        <div className="absolute inset-x-3 bottom-4 sm:bottom-6 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[min(92%,400px)] z-30">
          <button
            type="button"
            onClick={onProceedNextTurn}
            className={`pixel-btn w-full text-white text-[8.5px] sm:text-[10px] leading-snug min-h-[48px] sm:min-h-[52px] px-3 sm:px-4 py-2 text-center whitespace-normal cursor-pointer ${
              nextTurnPrompt.nextPlayerId === 0
                ? 'bg-[#d62828] hover:bg-[#b91c1c]'
                : 'bg-[#1d4ed8] hover:bg-[#1e40af]'
            }`}
          >
            Proceed to P{nextTurnPrompt.nextPlayerId + 1} · {nextTurnPrompt.nextPlayerName}&apos;s
            Turn →
          </button>
        </div>
      )}

      {/* Match Victory Modal */}
      {winner && (
        <div className="absolute inset-0 z-40 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white border-[4px] border-[#111] pixel-shadow p-6 text-center space-y-4">
            <div className="font-px text-[14px] text-[#111] leading-relaxed">
              {winner.name} Wins!
            </div>
            <p className="text-[20px] text-[#444]">
              Remaining HP: {winner.hp}/{winner.maxHp}. Both spellbooks are ready for a rematch.
            </p>
            <div className="flex items-center gap-2.5">
              {onGoHome && (
                <button
                  type="button"
                  onClick={onGoHome}
                  className="pixel-btn bg-white text-[#111] hover:bg-[#f4f4f5] text-[10px] min-h-[50px] px-4 whitespace-nowrap cursor-pointer"
                >
                  Home
                </button>
              )}
              <button
                type="button"
                onClick={onRestart}
                className="pixel-btn flex-1 bg-[#111] text-white text-[11px] min-h-[50px] px-4 whitespace-nowrap cursor-pointer"
              >
                Play Again
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
