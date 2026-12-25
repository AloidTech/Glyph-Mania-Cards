import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { retroAudio } from '../engine/audio';
import {
  getGraduationSlides,
  TUTORIAL_BEATS,
  type GuidedClashOutcome,
  type MentorMood,
  type TutorialShowMeAction,
  type TutorialSlide,
  type TutorialTargetId,
} from '../engine/tutorialScript';
import type { ResolvedGlyph } from '../engine/types';
import { ExpandableText } from './ExpandableText';
import { MentorWizardPortrait } from './PixelIcons';

export type TutorialSubStage = 'intro' | 'task' | 'complete';

export type GuidedClashStage =
  | 'idle'
  | 'rival-preview'
  | 'arena-prompt'
  | 'counter-draw'
  | 'resolving'
  | 'done';

interface CutoutRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface TutorialOverlayProps {
  active: boolean;
  beatIndex: number;
  subStage: TutorialSubStage;
  slideIndex: number;
  glyph: ResolvedGlyph;
  concordanceOpen: boolean;
  concordanceTab: string;
  phenoFlashOpen: boolean;
  guidedClashStage: GuidedClashStage;
  guidedClashOutcome: GuidedClashOutcome | null;
  onPrevSlide: () => void;
  onNextSlide: () => void;
  onSkipSection: () => void;
  onReopenTip: () => void;
  onShowMe: (action: TutorialShowMeAction) => void;
  stampsFocusOpen: boolean;
  onToggleStampsFocus: (open: boolean) => void;
  readyToPlayCard: boolean;
  practiceCasting: boolean;
  onFinishStartDuel: () => void;
  onExitHome: () => void;
}

const CUTOUT_PAD = 8;
const STUCK_DIRECT_TO_STAMPS_MS = 15_000;

function measureTargetUnion(targetIds: TutorialTargetId[]): CutoutRect | null {
  const validIds = targetIds.filter((id) => id !== 'none');
  if (validIds.length === 0) return null;

  let minLeft = Infinity;
  let minTop = Infinity;
  let maxRight = -Infinity;
  let maxBottom = -Infinity;
  let found = false;

  for (const id of validIds) {
    const el = document.querySelector(`[data-tutorial-target="${id}"]`) as HTMLElement | null;
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    found = true;
    minLeft = Math.min(minLeft, rect.left);
    minTop = Math.min(minTop, rect.top);
    maxRight = Math.max(maxRight, rect.right);
    maxBottom = Math.max(maxBottom, rect.bottom);
  }

  if (!found) return null;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const left = Math.max(4, minLeft - CUTOUT_PAD);
  const top = Math.max(4, minTop - CUTOUT_PAD);
  const right = Math.min(vw - 4, maxRight + CUTOUT_PAD);
  const bottom = Math.min(vh - 4, maxBottom + CUTOUT_PAD);

  if (right <= left || bottom <= top) return null;
  return {
    left,
    top,
    width: right - left,
    height: bottom - top,
  };
}

export const TutorialOverlay: React.FC<TutorialOverlayProps> = ({
  active,
  beatIndex,
  subStage,
  slideIndex,
  glyph,
  concordanceOpen,
  concordanceTab,
  phenoFlashOpen,
  guidedClashStage,
  guidedClashOutcome,
  onPrevSlide,
  onNextSlide,
  onSkipSection,
  onReopenTip,
  onShowMe,
  stampsFocusOpen,
  onToggleStampsFocus,
  readyToPlayCard,
  practiceCasting,
  onFinishStartDuel,
  onExitHome,
}) => {
  const beat = TUTORIAL_BEATS[beatIndex] ?? TUTORIAL_BEATS[0];
  const isGraduation = beat.id === 'graduation';

  // Resolve active slides array
  const activeSlides: TutorialSlide[] = useMemo(() => {
    if (isGraduation) return getGraduationSlides(guidedClashOutcome);
    if (subStage === 'intro') return beat.introSlides;
    if (subStage === 'complete') return beat.completeSlides ?? [];
    return [];
  }, [beat, isGraduation, guidedClashOutcome, subStage]);

  const currentSlide = activeSlides[Math.min(slideIndex, Math.max(0, activeSlides.length - 1))];
  const isDialogueMode =
    (subStage === 'intro' || subStage === 'complete' || isGraduation) && activeSlides.length > 0;
  const isTaskMode = subStage === 'task' && Boolean(beat.task) && !isGraduation;

  // Determine whether we're inside a special interactive sub-view (Concordance browsing / Preview Card / Arena clash cinema)
  const inConcordanceFreeBrowse =
    isTaskMode &&
    concordanceOpen &&
    (beat.id === 'open-concordance' ||
      (beat.id === 'open-clash-matrix' && concordanceTab === 'clash'));

  const inConcordanceNeedClashTab =
    isTaskMode &&
    concordanceOpen &&
    beat.id === 'open-clash-matrix' &&
    concordanceTab !== 'clash';

  const inClashPreview = isTaskMode && beat.id === 'guided-clash' && phenoFlashOpen;
  const inPracticePreview = isTaskMode && practiceCasting && phenoFlashOpen;
  const inClashArenaPrompt =
    isTaskMode && beat.id === 'guided-clash' && guidedClashStage === 'arena-prompt' && !phenoFlashOpen;
  const inClashResolving =
    isTaskMode && beat.id === 'guided-clash' && guidedClashStage === 'resolving';
  const inPracticeResolving = isTaskMode && practiceCasting && !phenoFlashOpen;
  const inClashCounterDraw =
    isTaskMode && beat.id === 'guided-clash' && guidedClashStage === 'counter-draw' && !phenoFlashOpen;

  const isPlayStepReady =
    isTaskMode &&
    Boolean(beat.task?.requirePlayCard) &&
    readyToPlayCard &&
    !practiceCasting &&
    !concordanceOpen &&
    !phenoFlashOpen;

  const isDrawingTask =
    isTaskMode &&
    !concordanceOpen &&
    !phenoFlashOpen &&
    !practiceCasting &&
    !isPlayStepReady &&
    (beat.id === 'draw-fire' ||
      beat.id === 'draw-anchors' ||
      beat.id === 'draw-compress' ||
      beat.id === 'draw-bottom-forms' ||
      (inClashCounterDraw && !glyph.solid));

  // Direct players to Quick Stamps if they spend too long stuck in a drawing task
  const [stuckInDrawingTask, setStuckInDrawingTask] = useState(false);

  useEffect(() => {
    setStuckInDrawingTask(false);
    if (!active || !isDrawingTask) return;
    const timer = window.setTimeout(() => {
      setStuckInDrawingTask(true);
    }, STUCK_DIRECT_TO_STAMPS_MS);
    return () => window.clearTimeout(timer);
  }, [active, isDrawingTask, beatIndex, subStage, guidedClashStage]);

  // Determine which DOM targets should be spotlighted right now
  const spotlightTargets: TutorialTargetId[] = useMemo(() => {
    if (!active) return [];
    if (
      inClashPreview ||
      inPracticePreview ||
      inClashResolving ||
      inPracticeResolving ||
      inConcordanceFreeBrowse
    ) {
      return [];
    }
    if (isPlayStepReady) return ['play-card-btn'];
    if (isDrawingTask && stampsFocusOpen) return ['quick-stamp-bar'];
    if (inConcordanceNeedClashTab) return ['concordance-clash-tab'];
    if (inClashArenaPrompt) return ['arena-counter-btn'];
    if (inClashCounterDraw) {
      return glyph.solid ? ['spell-card', 'play-card-btn'] : ['spell-card'];
    }
    if (isDialogueMode) {
      return currentSlide?.highlightTarget ? [currentSlide.highlightTarget] : [];
    }
    if (isTaskMode && beat.task) {
      return [beat.task.targetId];
    }
    return [];
  }, [
    active,
    inClashPreview,
    inPracticePreview,
    inClashResolving,
    inPracticeResolving,
    inConcordanceFreeBrowse,
    isPlayStepReady,
    isDrawingTask,
    stampsFocusOpen,
    inConcordanceNeedClashTab,
    inClashArenaPrompt,
    inClashCounterDraw,
    glyph.solid,
    isDialogueMode,
    currentSlide,
    isTaskMode,
    beat.task,
  ]);

  // Should the spotlight cutout allow native clicks through into the target?
  const allowClicksThroughCutout =
    isTaskMode &&
    !inClashPreview &&
    !inPracticePreview &&
    !inClashResolving &&
    !inPracticeResolving &&
    !inConcordanceFreeBrowse &&
    spotlightTargets.length > 0;

  // Measure cutout rectangle continuously on scroll / resize / DOM mutations
  const [cutout, setCutout] = useState<CutoutRect | null>(null);
  const [pulseSeq, setPulseSeq] = useState(0);
  const lastTargetSigRef = useRef('');

  const targetSig = spotlightTargets.join('+');

  useEffect(() => {
    if (!active || spotlightTargets.length === 0) {
      setCutout(null);
      lastTargetSigRef.current = '';
      return;
    }

    const updateRect = () => {
      setCutout(measureTargetUnion(spotlightTargets));
    };

    // Smoothly scroll the primary target into view whenever the focused target changes
    if (targetSig !== lastTargetSigRef.current) {
      lastTargetSigRef.current = targetSig;
      const firstId = spotlightTargets[0];
      if (firstId && firstId !== 'none') {
        const el = document.querySelector(`[data-tutorial-target="${firstId}"]`) as HTMLElement | null;
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        }
      }
    }

    updateRect();
    let rafId = 0;
    const scheduleUpdate = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(updateRect);
    };

    const observed: Element[] = [];
    const ro = new ResizeObserver(scheduleUpdate);
    for (const id of spotlightTargets) {
      const el = document.querySelector(`[data-tutorial-target="${id}"]`);
      if (el) {
        ro.observe(el);
        observed.push(el);
      }
    }

    window.addEventListener('resize', scheduleUpdate);
    window.addEventListener('scroll', scheduleUpdate, true);
    // Catch smooth-scroll settling & CSS transitions
    const t1 = window.setTimeout(updateRect, 140);
    const t2 = window.setTimeout(updateRect, 360);
    const t3 = window.setTimeout(updateRect, 700);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('resize', scheduleUpdate);
      window.removeEventListener('scroll', scheduleUpdate, true);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [active, targetSig, spotlightTargets]);

  // Snappy RPG typewriter reveal for dialogue slides (respects prefers-reduced-motion)
  const fullText = currentSlide?.text ?? '';
  const [revealedCount, setRevealedCount] = useState(fullText.length);
  const reducedMotionRef = useRef(false);

  useEffect(() => {
    reducedMotionRef.current =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }, []);

  useEffect(() => {
    if (!isDialogueMode || !fullText) {
      setRevealedCount(fullText.length);
      return;
    }
    if (reducedMotionRef.current) {
      setRevealedCount(fullText.length);
      return;
    }
    setRevealedCount(0);
    const timer = window.setInterval(() => {
      setRevealedCount((c) => {
        const next = c + 2;
        if (next >= fullText.length) {
          window.clearInterval(timer);
          return fullText.length;
        }
        return next;
      });
    }, 18);
    return () => window.clearInterval(timer);
  }, [isDialogueMode, fullText, beatIndex, subStage, slideIndex]);

  const isTyping = isDialogueMode && revealedCount < fullText.length;

  const handleDialogueAdvance = useCallback(() => {
    if (isTyping) {
      setRevealedCount(fullText.length);
      return;
    }
    retroAudio.playToggle();
    onNextSlide();
  }, [isTyping, fullText.length, onNextSlide]);

  // Keyboard support (Space / Enter advances dialogue)
  useEffect(() => {
    if (!active || !isDialogueMode) return;
    const isLastGradSlide = isGraduation && slideIndex >= activeSlides.length - 1;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') {
        if (isLastGradSlide) return;
        e.preventDefault();
        handleDialogueAdvance();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, isDialogueMode, isGraduation, slideIndex, activeSlides.length, handleDialogueAdvance]);

  const handleBlockedScrimClick = () => {
    setPulseSeq((n) => n + 1);
    retroAudio.playToggle();
  };

  if (!active) return null;

  // Hide completely during active clash or practice cast arena animations so the player gets a clean unobstructed view
  if (inClashResolving || inPracticeResolving) {
    return (
      <button
        type="button"
        onClick={onExitHome}
        className="fixed top-2.5 right-2.5 z-[75] font-px text-[7.5px] sm:text-[8px] px-2.5 py-2 border-2 border-[#111] bg-white text-[#111] hover:bg-[#fef2f2] hover:text-[#d62828] pixel-shadow-sm whitespace-nowrap cursor-pointer"
      >
        Exit Tutorial
      </button>
    );
  }

  // Live contextual status text for task strip
  let liveTaskProgress = beat.task?.hint ?? '';
  let taskBarPosition: 'top' | 'bottom' = beat.task?.barPosition ?? 'top';
  let taskTitle = beat.task?.label ?? '';
  let showMeAction = beat.task?.showMeAction;
  let showMeLabel = beat.task?.showMeLabel ?? 'Show Me';
  let taskMood: MentorMood = 'pointing';

  if (isPlayStepReady) {
    taskTitle = 'Valid sigil locked in — now Play your card!';
    taskBarPosition = 'top';
    liveTaskProgress =
      'Tap the Play Card bar at the bottom of your card to cast! Your drawing will be preserved for the next step.';
    showMeAction = undefined;
    taskMood = 'happy';
  } else if (isDrawingTask && stampsFocusOpen) {
    taskTitle = 'Tap the highlighted Quick Stamp(s)!';
    taskBarPosition = 'top';
    liveTaskProgress =
      'Tapping a stamp places a valid symbol onto your card and darkens its tile — or tap ← Card to draw freehand.';
    taskMood = 'happy';
  } else if (beat.id === 'draw-anchors' && isTaskMode) {
    if (glyph.validCardinals.length === 4 && !glyph.solid) {
      liveTaskProgress =
        glyph.blockingErrors[0]?.userMessage ??
        'All 4 anchors spotted, but one needs cleaner strokes (70%+) — redraw it or try Quick Stamps!';
    } else {
      liveTaskProgress = `Valid Anchors: ${glyph.validCardinals.length} / 4 · Stability ${glyph.stability.totalPercent}%`;
    }
  } else if (beat.id === 'draw-compress' && isTaskMode) {
    if (glyph.forms.first === 'compress' && !glyph.solid) {
      liveTaskProgress =
        glyph.blockingErrors[0]?.userMessage ??
        'Compress pair spotted, but needs cleaner strokes (70%+) — redraw or try Quick Stamps!';
    } else {
      liveTaskProgress = `Stability ${glyph.stability.totalPercent}% · Draw matching Compress sigils in Upper Corners (NW & NE)`;
    }
  } else if (beat.id === 'draw-bottom-forms' && isTaskMode) {
    if (glyph.forms.last && !glyph.solid) {
      liveTaskProgress =
        glyph.blockingErrors[0]?.userMessage ??
        'Lower pair spotted, but needs cleaner strokes (70%+) — redraw or try Quick Stamps!';
    } else {
      liveTaskProgress = `Stability ${glyph.stability.totalPercent}% · Draw any matching Form pair in Lower Corners (SW & SE)`;
    }
  } else if (beat.id === 'draw-fire' && isTaskMode) {
    if (glyph.element === 'FIRE' && !glyph.solid) {
      liveTaskProgress =
        glyph.blockingErrors[0]?.userMessage ??
        'Fire Effector spotted, but needs cleaner strokes (70%+ confidence) — finish drawing or try Quick Stamps!';
    } else if (glyph.element && glyph.element !== 'FIRE') {
      liveTaskProgress = `Detected ${glyph.element} Effector — erase or clear and draw the Fire Effector in Center (C).`;
    }
  } else if (inConcordanceNeedClashTab) {
    taskTitle = 'Switch to the Clash Matrix tab';
    taskBarPosition = 'bottom';
    liveTaskProgress = 'Tap the highlighted "Clash Matrix" tab at the top of the Concordance.';
    showMeAction = undefined;
  } else if (inClashArenaPrompt) {
    taskTitle = 'Press Counter Cast to respond!';
    taskBarPosition = 'top';
    liveTaskProgress = 'No timer here — tap the red Counter Cast button to craft your counter.';
    showMeAction = undefined;
  } else if (inClashCounterDraw) {
    taskTitle = glyph.solid
      ? 'Tap Unleash Counter to clash!'
      : 'Craft a counter spell (Tip: Water beats Fire!)';
    taskBarPosition = 'top';
    liveTaskProgress = glyph.solid
      ? `Spell ready (${glyph.stability.totalPercent}% stable) — tap the Unleash Counter bar at the bottom of your card!`
      : 'Draw Water Effector in Center (plus anchors/forms for stability), or use Quick Stamps / Show Me.';
  }

  // If the apprentice has been stuck in a drawing task for a while, nudge them directly to Quick Stamps
  const showStuckStampsNudge = isDrawingTask && stuckInDrawingTask && !stampsFocusOpen;
  if (showStuckStampsNudge) {
    taskTitle = 'Stuck drawing? Try Quick Stamps!';
    liveTaskProgress =
      'Tap "Stamps" to jump straight to the Quick Stamps panel, or keep drawing freehand.';
    taskMood = 'happy';
  }

  const isLastSlide = slideIndex >= activeSlides.length - 1;
  const isFinalGraduationSlide = isGraduation && isLastSlide;
  const hasPrevSlide = slideIndex > 0;
  const nextButtonLabel =
    subStage === 'intro' && isLastSlide && beat.task
      ? beat.id === 'guided-clash'
        ? 'Face Rival →'
        : 'Try It →'
      : 'Next →';

  // Z-index sits above Concordance (z-50) & PhenoFlash (z-50) cleanly
  const scrimZ = concordanceOpen ? 'z-[60]' : 'z-[55]';
  const uiZ = 'z-[70]';

  return (
    <>
      {/* Always-accessible Exit Tutorial button (hidden while Concordance is open to avoid confusing users) */}
      {!concordanceOpen && (
        <button
          type="button"
          onClick={onExitHome}
          className="fixed top-2.5 right-2.5 z-[80] font-px text-[7.5px] sm:text-[8px] px-2.5 py-2 border-2 border-[#111] bg-white text-[#111] hover:bg-[#fef2f2] hover:text-[#d62828] pixel-shadow-sm whitespace-nowrap cursor-pointer"
        >
          Exit Tutorial
        </button>
      )}

      {/* ── SPOTLIGHT & FOCUS-BLOCKING SCRIM ── */}
      {isDialogueMode && (
        <>
          {cutout ? (
            <>
              {/* Visual cutout scrim while dialogue is open (still blocks background clicks) */}
              <div
                onClick={handleDialogueAdvance}
                aria-hidden="true"
                className={`fixed inset-x-0 top-0 ${scrimZ} bg-[#111]/60 transition-opacity duration-200`}
                style={{ height: cutout.top }}
              />
              <div
                onClick={handleDialogueAdvance}
                aria-hidden="true"
                className={`fixed inset-x-0 bottom-0 ${scrimZ} bg-[#111]/60 transition-opacity duration-200`}
                style={{ top: cutout.top + cutout.height }}
              />
              <div
                onClick={handleDialogueAdvance}
                aria-hidden="true"
                className={`fixed left-0 ${scrimZ} bg-[#111]/60 transition-opacity duration-200`}
                style={{ top: cutout.top, height: cutout.height, width: cutout.left }}
              />
              <div
                onClick={handleDialogueAdvance}
                aria-hidden="true"
                className={`fixed right-0 ${scrimZ} bg-[#111]/60 transition-opacity duration-200`}
                style={{
                  top: cutout.top,
                  height: cutout.height,
                  left: cutout.left + cutout.width,
                }}
              />
              {/* Non-interactive click shield over the previewed element during dialogue reading */}
              <div
                onClick={handleDialogueAdvance}
                aria-hidden="true"
                className={`fixed ${scrimZ} border-[3px] border-[#f59e0b]`}
                style={{
                  top: cutout.top,
                  left: cutout.left,
                  width: cutout.width,
                  height: cutout.height,
                  boxShadow: '0 0 0 2px #111, 0 0 18px rgba(245, 158, 11, 0.45)',
                }}
              />
            </>
          ) : (
            <div
              onClick={handleDialogueAdvance}
              aria-hidden="true"
              className={`fixed inset-0 ${scrimZ} bg-[#111]/58 transition-opacity duration-200`}
            />
          )}
        </>
      )}

      {/* 4-Pane Interactive Spotlight Cutout during Active Tasks (native clicks pass inside hole!) */}
      {allowClicksThroughCutout && cutout && (
        <>
          <div
            onClick={handleBlockedScrimClick}
            aria-hidden="true"
            className={`fixed inset-x-0 top-0 ${scrimZ} bg-[#111]/62 cursor-not-allowed`}
            style={{ height: cutout.top }}
          />
          <div
            onClick={handleBlockedScrimClick}
            aria-hidden="true"
            className={`fixed inset-x-0 bottom-0 ${scrimZ} bg-[#111]/62 cursor-not-allowed`}
            style={{ top: cutout.top + cutout.height }}
          />
          <div
            onClick={handleBlockedScrimClick}
            aria-hidden="true"
            className={`fixed left-0 ${scrimZ} bg-[#111]/62 cursor-not-allowed`}
            style={{ top: cutout.top, height: cutout.height, width: cutout.left }}
          />
          <div
            onClick={handleBlockedScrimClick}
            aria-hidden="true"
            className={`fixed right-0 ${scrimZ} bg-[#111]/62 cursor-not-allowed`}
            style={{
              top: cutout.top,
              height: cutout.height,
              left: cutout.left + cutout.width,
            }}
          />
          {/* Crisp glowing spotlight frame around the interactive cutout (pointer-events-none!) */}
          <div
            key={`ring-${pulseSeq}`}
            aria-hidden="true"
            className={`pointer-events-none fixed ${scrimZ} border-[4px] border-[#f59e0b] ${
              pulseSeq > 0 ? 'animate-sigil-pulse' : ''
            }`}
            style={{
              top: cutout.top,
              left: cutout.left,
              width: cutout.width,
              height: cutout.height,
              boxShadow: '0 0 0 2px #111, 0 0 22px rgba(245, 158, 11, 0.5)',
            }}
          />
        </>
      )}

      {/* ── MODE A: EXPANDED RPG MENTOR DIALOGUE BOX ── */}
      {isDialogueMode && currentSlide && (
        <aside
          role="dialog"
          aria-label={`Tutorial Dialogue — ${beat.chapterLabel}`}
          className={`fixed bottom-4 left-1/2 -translate-x-1/2 ${uiZ} w-[min(95vw,620px)] pointer-events-auto`}
        >
          <div
            onClick={() => {
              if (!isFinalGraduationSlide) handleDialogueAdvance();
            }}
            className={`border-[4px] border-[#111] bg-[#fffdf5] text-[#111] pixel-shadow p-3.5 sm:p-4 select-none ${
              isFinalGraduationSlide ? '' : 'cursor-pointer'
            }`}
          >
            <div className="flex items-start gap-3.5">
              {/* Pixel Archmage Mentor Portrait Frame */}
              <div className="shrink-0 w-[56px] h-[56px] sm:w-[68px] sm:h-[68px] border-[3px] border-[#111] bg-[#1e1b4b] flex items-center justify-center p-1 relative overflow-hidden">
                <MentorWizardPortrait
                  mood={currentSlide.mood}
                  className="w-full h-full"
                />
              </div>

              {/* Speaker Meta + Dialogue Prose */}
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2 pb-1.5 border-b-2 border-[#e5e5e5]">
                  <div className="flex items-start gap-2 min-w-0 flex-1 text-[15px] text-[#555]">
                    <span className="font-px text-[9px] sm:text-[10px] text-[#111] whitespace-nowrap shrink-0 mt-0.5">
                      Master Arcanist
                    </span>
                    <span aria-hidden="true" className="shrink-0">
                      ·
                    </span>
                    <div className="min-w-0 flex-1">
                      <ExpandableText
                        text={beat.chapterLabel}
                        className="text-[15px] text-[#555] leading-snug"
                        resetKey={beat.id}
                      />
                    </div>
                  </div>
                  <span className="text-[15px] text-[#666] tabular-nums whitespace-nowrap shrink-0">
                    {slideIndex + 1} / {activeSlides.length}
                  </span>
                </div>

                <p className="mt-2 min-h-[58px] max-h-[40vh] overflow-y-auto break-words pr-0.5 text-[19px] sm:text-[21px] leading-snug text-[#1a1a1a]">
                  {fullText.slice(0, revealedCount)}
                  {isTyping && (
                    <span className="inline-block w-2 h-4 ml-0.5 bg-[#f59e0b] align-middle animate-pulse" />
                  )}
                </p>
              </div>
            </div>

            {/* Footer Controls: Slide Pips row + Single-Row Left/Right Action Bar */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="mt-3 pt-2.5 border-t-2 border-[#e5e5e5] space-y-2.5"
            >
              {/* Slide Pips + Subtle Desktop Keyboard Hint */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5" aria-hidden="true">
                  {activeSlides.map((_, idx) => (
                    <span
                      key={idx}
                      className={`h-2 transition-all duration-150 border border-[#111] ${
                        idx === slideIndex
                          ? 'w-5 bg-[#f59e0b]'
                          : idx < slideIndex
                            ? 'w-2 bg-[#111]'
                            : 'w-2 bg-white'
                      }`}
                    />
                  ))}
                </div>
                {!isFinalGraduationSlide && (
                  <span className="hidden sm:inline text-[14px] text-[#666]">
                    {isTyping ? 'Click to finish' : 'Click or Space to continue'}
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 w-full">
                {/* Left Corner: Skip Section */}
                <div className="flex items-center shrink-0">
                  {!isGraduation && (
                    <button
                      type="button"
                      onClick={() => {
                        retroAudio.playToggle();
                        onSkipSection();
                      }}
                      title="Skip this tutorial section"
                      className="font-px text-[7.5px] sm:text-[8px] px-2.5 py-2 min-h-[38px] sm:min-h-[40px] border-2 border-[#111] bg-[#f4f4f5] text-[#444] hover:bg-[#fee2e2] hover:text-[#991b1b] whitespace-nowrap cursor-pointer"
                    >
                      Skip ⏭
                    </button>
                  )}
                </div>

                {/* Right Corner: Back & Next / Graduation Actions */}
                <div className="flex items-center justify-end gap-1.5 sm:gap-2 shrink-0">
                  {hasPrevSlide && (
                    <button
                      type="button"
                      onClick={() => {
                        retroAudio.playToggle();
                        onPrevSlide();
                      }}
                      className="font-px text-[7.5px] sm:text-[8px] px-2.5 sm:px-3 py-2 min-h-[38px] sm:min-h-[40px] border-2 border-[#111] bg-white text-[#111] hover:bg-[#f4f4f5] whitespace-nowrap cursor-pointer"
                    >
                      ← Back
                    </button>
                  )}

                  {isFinalGraduationSlide ? (
                    <>
                      <button
                        type="button"
                        onClick={onExitHome}
                        className="font-px text-[7.5px] sm:text-[8px] px-2.5 sm:px-3 py-2 min-h-[38px] sm:min-h-[40px] border-2 border-[#111] bg-white text-[#111] hover:bg-[#f4f4f5] whitespace-nowrap cursor-pointer"
                      >
                        Home
                      </button>
                      <button
                        type="button"
                        onClick={onFinishStartDuel}
                        className="pixel-btn bg-[#d62828] hover:bg-[#b91c1c] text-white text-[7.5px] sm:text-[8.5px] min-h-[38px] sm:min-h-[40px] px-3 sm:px-4 whitespace-nowrap cursor-pointer"
                      >
                        Start Duel →
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={handleDialogueAdvance}
                      className="pixel-btn bg-[#111] hover:bg-[#27272a] text-white text-[8px] sm:text-[8.5px] min-h-[38px] sm:min-h-[40px] px-3 sm:px-4 whitespace-nowrap cursor-pointer"
                    >
                      {isTyping ? 'Finish' : nextButtonLabel}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </aside>
      )}

      {/* ── MODE B: COMPACT OBJECTIVE STRIP DURING ACTIVE TASKS ── */}
      {isTaskMode && !inClashPreview && !inPracticePreview && !inConcordanceFreeBrowse && (
        <aside
          role="status"
          aria-label={`Active Tutorial Task — ${taskTitle}`}
          className={`fixed left-1/2 -translate-x-1/2 ${uiZ} w-[min(94vw,560px)] pointer-events-auto ${
            taskBarPosition === 'top' ? 'top-12 sm:top-[52px]' : 'bottom-3.5 sm:bottom-4'
          }`}
        >
          <div
            className={`border-[3px] text-[#111] pixel-shadow-sm px-3 py-2 flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-2.5 transition-colors ${
              isPlayStepReady
                ? 'border-[#15803d] bg-[#f0fdf4]'
                : showStuckStampsNudge || (isDrawingTask && stampsFocusOpen)
                  ? 'border-[#f59e0b] bg-[#fffbeb]'
                  : 'border-[#111] bg-[#fffdf5]'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <div className="shrink-0 w-9 h-9 border-2 border-[#111] bg-[#1e1b4b] p-0.5 flex items-center justify-center mt-0.5">
                <MentorWizardPortrait mood={taskMood} className="w-full h-full" />
              </div>

              <div className="min-w-0 flex-1 leading-tight">
                <ExpandableText
                  text={taskTitle}
                  className="font-px text-[8.5px] sm:text-[9px] text-[#111] leading-snug"
                  resetKey={`${beat.id}-${guidedClashStage}-${inConcordanceNeedClashTab}-${stampsFocusOpen}-${showStuckStampsNudge}-${isPlayStepReady}`}
                />
                <ExpandableText
                  text={liveTaskProgress}
                  className="text-[15px] sm:text-[16px] text-[#444] mt-0.5 leading-snug tabular-nums"
                  resetKey={`${beat.id}-${guidedClashStage}-${inConcordanceNeedClashTab}-${stampsFocusOpen}-${showStuckStampsNudge}-${isPlayStepReady}`}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between sm:justify-end gap-1.5 shrink-0 w-full sm:w-auto pt-1.5 sm:pt-0 border-t border-[#e5e5e5] sm:border-t-0">
              <button
                type="button"
                onClick={() => {
                  retroAudio.playToggle();
                  onSkipSection();
                }}
                title="Skip this tutorial section"
                className="font-px text-[7.5px] px-2 py-1.5 min-h-[34px] border-2 border-[#111] bg-[#f4f4f5] hover:bg-[#fee2e2] text-[#444] hover:text-[#991b1b] whitespace-nowrap cursor-pointer sm:order-last"
              >
                Skip ⏭
              </button>
              <div className="flex items-center justify-end gap-1.5">
                {isDrawingTask && stampsFocusOpen && (
                  <button
                    type="button"
                    onClick={() => {
                      retroAudio.playToggle();
                      onToggleStampsFocus(false);
                    }}
                    className="font-px text-[7.5px] px-2.5 py-1.5 min-h-[34px] border-2 border-[#111] bg-white hover:bg-[#f4f4f5] text-[#111] whitespace-nowrap cursor-pointer"
                  >
                    ← Card
                  </button>
                )}
                {showStuckStampsNudge && (
                  <button
                    type="button"
                    onClick={() => {
                      retroAudio.playToggle();
                      onToggleStampsFocus(true);
                    }}
                    className="font-px text-[7.5px] px-2.5 py-1.5 min-h-[34px] border-2 border-[#111] bg-[#f59e0b] hover:bg-[#d97706] text-[#111] whitespace-nowrap cursor-pointer animate-sigil-pulse"
                  >
                    Stamps
                  </button>
                )}
                {showMeAction && !stampsFocusOpen && (
                  <button
                    type="button"
                    onClick={() => onShowMe(showMeAction)}
                    className="font-px text-[7.5px] px-2.5 py-1.5 min-h-[34px] border-2 border-[#111] bg-[#fef3c7] hover:bg-[#fde68a] text-[#111] whitespace-nowrap cursor-pointer"
                  >
                    {showMeLabel}
                  </button>
                )}
                {beat.introSlides.length > 0 &&
                  !inConcordanceNeedClashTab &&
                  !inClashArenaPrompt &&
                  !stampsFocusOpen &&
                  !isPlayStepReady && (
                    <button
                      type="button"
                      onClick={() => {
                        retroAudio.playToggle();
                        onReopenTip();
                      }}
                      title="Replay mentor instructions"
                      className="font-px text-[7.5px] px-2 py-1.5 min-h-[34px] border-2 border-[#111] bg-white hover:bg-[#f4f4f5] text-[#111] whitespace-nowrap cursor-pointer"
                    >
                      Tip
                    </button>
                  )}
              </div>
            </div>
          </div>
        </aside>
      )}

      {/* ── MODE C: NON-BLOCKING FLOATING MENTOR BANNER (Preview Card / Concordance Browse) ── */}
      {(inClashPreview || inPracticePreview) && (
        <aside
          role="status"
          className={`fixed top-12 sm:top-[52px] left-1/2 -translate-x-1/2 ${uiZ} w-[min(92vw,540px)] pointer-events-none`}
        >
          <div className="border-[3px] border-[#111] bg-[#fffdf5] text-[#111] pixel-shadow-sm px-3 py-2 flex items-center gap-2.5">
            <div className="shrink-0 w-9 h-9 border-2 border-[#111] bg-[#1e1b4b] p-0.5 flex items-center justify-center">
              <MentorWizardPortrait mood={inPracticePreview ? 'happy' : 'pointing'} className="w-full h-full" />
            </div>
            <div className="min-w-0 flex-1 leading-tight break-words">
              <div className="font-px text-[8.5px] text-[#111]">
                {inPracticePreview
                  ? 'Inspect your spell preview card!'
                  : "Study the rival's Fire spell!"}
              </div>
              <div className="text-[15px] text-[#444] mt-0.5">
                {inPracticePreview
                  ? 'Wait for the lock timer, then swipe the card in any direction to watch it cast!'
                  : 'Check its Effector, Form & Clash Power, then swipe the card in any direction to face it in the Arena.'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                retroAudio.playToggle();
                onSkipSection();
              }}
              title="Skip this tutorial section"
              className="pointer-events-auto shrink-0 font-px text-[7.5px] px-2 py-1.5 min-h-[34px] border-2 border-[#111] bg-[#f4f4f5] hover:bg-[#fee2e2] text-[#444] hover:text-[#991b1b] whitespace-nowrap cursor-pointer"
            >
              Skip ⏭
            </button>
          </div>
        </aside>
      )}

      {inConcordanceFreeBrowse && (
        <aside
          role="status"
          className={`fixed bottom-4 left-1/2 -translate-x-1/2 ${uiZ} w-[min(94vw,560px)] pointer-events-auto`}
        >
          <div className="border-[3px] border-[#15803d] bg-[#fffdf5] text-[#111] pixel-shadow-sm px-3.5 py-2.5 flex items-start gap-3 max-h-[32vh] overflow-y-auto">
            <div className="shrink-0 w-10 h-10 border-2 border-[#111] bg-[#1e1b4b] p-0.5 flex items-center justify-center mt-0.5">
              <MentorWizardPortrait mood="happy" className="w-full h-full" />
            </div>
            <div className="min-w-0 flex-1 leading-tight break-words">
              <div className="font-px text-[8.5px] text-[#15803d]">
                {beat.id === 'open-clash-matrix' ? 'Clash Matrix Unlocked' : 'Sigil Concordance Opened'}
              </div>
              <div className="text-[16px] text-[#333] mt-0.5 leading-snug">
                {beat.id === 'open-clash-matrix'
                  ? 'Study how elements & forms beat each other — tap Close at the top right when ready to clash!'
                  : 'Browse all Effector & Form sigils whenever you like — tap Close at the top right to continue!'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                retroAudio.playToggle();
                onSkipSection();
              }}
              title="Skip this tutorial section"
              className="shrink-0 font-px text-[7.5px] px-2.5 py-1.5 min-h-[36px] border-2 border-[#111] bg-[#f4f4f5] hover:bg-[#fee2e2] text-[#444] hover:text-[#991b1b] whitespace-nowrap cursor-pointer self-center"
            >
              Skip ⏭
            </button>
          </div>
        </aside>
      )}
    </>
  );
};
