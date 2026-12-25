import type { SlotKey } from './types';

export type MentorMood = 'neutral' | 'pointing' | 'happy';

export type TutorialTargetId =
  | 'none'
  | 'spell-card'
  | 'card-shuffle'
  | 'concordance-btn'
  | 'concordance-clash-tab'
  | 'stability-panel'
  | 'card-and-stability'
  | 'play-card-btn'
  | 'arena-counter-btn'
  | 'quick-stamp-bar'
  | 'cast-timer';

export type TutorialShowMeAction =
  | 'fire-core'
  | 'shuffle-mode'
  | 'cardinal-anchors'
  | 'compress-pair'
  | 'bottom-form-pair'
  | 'water-counter';

export type TutorialBeatId =
  | 'welcome'
  | 'draw-fire'
  | 'open-concordance'
  | 'quick-stamps'
  | 'shuffle-mode'
  | 'stability-explain'
  | 'draw-anchors'
  | 'draw-compress'
  | 'draw-bottom-forms'
  | 'open-clash-matrix'
  | 'guided-clash'
  | 'graduation';

export type GuidedClashOutcome = 'win' | 'nullify' | 'loss';

export interface TutorialSlide {
  text: string;
  mood: MentorMood;
  /** Optional spotlight target highlighted even while reading this slide (non-blocking visual cue). */
  highlightTarget?: TutorialTargetId;
}

export interface TutorialTaskSpec {
  label: string;
  hint: string;
  targetId: TutorialTargetId;
  /** Where to dock the compact objective strip so it never covers the spotlighted target. */
  barPosition: 'top' | 'bottom';
  /** After drawing a valid glyph for this task, require the apprentice to Play Card (preserving the card afterward). */
  requirePlayCard?: boolean;
  highlightSlots?: SlotKey[];
  slotPreviews?: Partial<Record<SlotKey, string>>;
  showMeAction?: TutorialShowMeAction;
  showMeLabel?: string;
}

export interface TutorialBeatSpec {
  id: TutorialBeatId;
  chapterLabel: string;
  introSlides: TutorialSlide[];
  task?: TutorialTaskSpec;
  completeSlides?: TutorialSlide[];
}

export const TUTORIAL_BEATS: TutorialBeatSpec[] = [
  {
    id: 'welcome',
    chapterLabel: 'Welcome',
    introSlides: [
      {
        mood: 'happy',
        text: 'Hey there, apprentice! Today you will learn the basics of spell card crafting and dueling.',
      },
      {
        mood: 'pointing',
        text: 'Above your card is the compact Cast Timer bar (set to FREE during training), and right above the white drawing pad sits your toolbar for Undo, Redo, Draw, Eraser, Clear, and Slot Guides.',
        highlightTarget: 'cast-timer',
      },
      {
        mood: 'pointing',
        text: 'You imbue a card with a spell by drawing symbols in specific slots on the pad. You can skip any section anytime with Skip Section!',
        highlightTarget: 'spell-card',
      },
    ],
  },
  {
    id: 'draw-fire',
    chapterLabel: '1 · Effector Sigil',
    introSlides: [
      {
        mood: 'pointing',
        text: 'Try it yourself — draw the Fire Effector sigil in the center of the card. The center slot holds your Effector, which decides your spell’s element, damage, and status effect.',
        highlightTarget: 'spell-card',
      },
      {
        mood: 'neutral',
        text: 'Once drawn, tap the Play Card bar at the bottom of your card. When the preview card finishes its short lock countdown, swipe it in ANY direction to unleash it!',
        highlightTarget: 'spell-card',
      },
    ],
    task: {
      label: 'Draw the Fire Effector in Center (C)',
      hint: 'Trace the faded Fire guide inside the center square, then tap Play Card at the bottom of the card!',
      targetId: 'spell-card',
      barPosition: 'top',
      requirePlayCard: true,
      highlightSlots: ['C'],
      slotPreviews: { C: 'eff-fire' },
      showMeAction: 'fire-core',
      showMeLabel: 'Show Me',
    },
    completeSlides: [
      {
        mood: 'happy',
        text: "With that, you've crafted, swiped, and cast your first spell card! I've kept your Fire sigil on the card so we can build on it.",
      },
      {
        mood: 'pointing',
        text: 'Up at the top right (right beside the Pause menu in real duels) is the Sigil Concordance — open it to browse all Effector & Form sigils.',
        highlightTarget: 'concordance-btn',
      },
    ],
  },
  {
    id: 'open-concordance',
    chapterLabel: '2 · Concordance',
    introSlides: [],
    task: {
      label: 'Open the Sigil Concordance',
      hint: 'Tap the highlighted Concordance button at the top right to browse all Effector & Form sigils, then close it when ready.',
      targetId: 'concordance-btn',
      barPosition: 'bottom',
    },
  },
  {
    id: 'quick-stamps',
    chapterLabel: '3 · Quick Stamps',
    introSlides: [
      {
        mood: 'pointing',
        text: 'Meet the Quick Stamps panel, open right above the Diagnostics log! Tap any Center Effector, Cardinal Anchor (N, E, S, W), or Upper/Lower Corner form to place it — darkened tiles stay lit to show everything currently active on your card.',
        highlightTarget: 'quick-stamp-bar',
      },
      {
        mood: 'happy',
        text: 'Before any local or online duel, you can toggle Quick Stamps between Stamp Ink, box-free Draw Guide trace previews, or Off for pure freehand matches!',
        highlightTarget: 'quick-stamp-bar',
      },
    ],
  },
  {
    id: 'shuffle-mode',
    chapterLabel: '4 · Spell Modes',
    introSlides: [
      {
        mood: 'neutral',
        text: 'Every spell card has two modes: Projectile and Stationary. Projectile spells take your player color (Red for P1, Blue for P2), while Stationary cards stay crisp white.',
      },
      {
        mood: 'pointing',
        text: 'Swipe left or right across the PROJECTILE ◄ SWIPE ► plate (or the card frame) to shuffle your card into Stationary mode!',
        highlightTarget: 'card-shuffle',
      },
    ],
    task: {
      label: 'Swipe left or right on your card',
      hint: 'Swipe left or right across the PROJECTILE ◄ SWIPE ► banner plate to switch to Stationary mode.',
      targetId: 'card-shuffle',
      barPosition: 'top',
      showMeAction: 'shuffle-mode',
      showMeLabel: 'Show Me',
    },
    completeSlides: [
      {
        mood: 'happy',
        text: 'Stationary spells act as defensive barriers to block or counter incoming spells — gaining a ×1.35 clash bonus before shattering after one block.',
      },
      {
        mood: 'neutral',
        text: 'Nice work! You can swipe left or right anytime while drafting to toggle Projectile and Stationary.',
      },
    ],
  },
  {
    id: 'stability-explain',
    chapterLabel: '5 · Stability',
    introSlides: [
      {
        mood: 'neutral',
        text: "Now, why did I call your lone Effector card 'basic', you might ask?",
        highlightTarget: 'spell-card',
      },
      {
        mood: 'pointing',
        text: 'Look closely — now you can see the cracks on the card and the Stability panel. The higher your Stability, the lower the chance your card shatters when played!',
        highlightTarget: 'stability-panel',
      },
      {
        mood: 'neutral',
        text: 'A lone Effector only starts at 30% Stability and can easily shatter mid-cast. Adding the 4 Cardinal Anchors grants +30%, and matching Upper & Lower Corner form pairs add up to +40% — reaching 100% makes your card unbreakable!',
        highlightTarget: 'stability-panel',
      },
    ],
  },
  {
    id: 'draw-anchors',
    chapterLabel: '6 · Anchors',
    introSlides: [
      {
        mood: 'pointing',
        text: 'After the Center Effector (+30%), the next layer is adding all four Cardinal Anchors around the edges (N, E, S, W) — each anchor adds +7.5% Stability (+30% total).',
        highlightTarget: 'spell-card',
      },
      {
        mood: 'happy',
        text: 'Draw all four Cardinal Anchors around your Fire Effector (or tap N, E, S, W in Quick Stamps), watch the cracks heal, and play your card!',
        highlightTarget: 'spell-card',
      },
    ],
    task: {
      label: 'Draw all 4 Cardinal Anchors (N, E, S, W)',
      hint: 'Trace the outward-pointing arrows along all four edges, then tap Play Card!',
      targetId: 'spell-card',
      barPosition: 'top',
      requirePlayCard: true,
      highlightSlots: ['N', 'E', 'S', 'W'],
      slotPreviews: {
        N: 'aug-position',
        E: 'aug-position',
        S: 'aug-position',
        W: 'aug-position',
      },
      showMeAction: 'cardinal-anchors',
      showMeLabel: 'Show Me',
    },
    completeSlides: [
      {
        mood: 'happy',
        text: "Look at that Stability climb to 60%! Your card is holding together much better — and I've kept your drawing ready for the corner forms.",
      },
    ],
  },
  {
    id: 'draw-compress',
    chapterLabel: '7A · Upper Corners',
    introSlides: [
      {
        mood: 'pointing',
        text: 'Next, add Form Augmentors in matching corner pairs to reshape your spell from the default Dash shape. Each form transforms the animation, damage, and clash power of your spell.',
        highlightTarget: 'spell-card',
      },
      {
        mood: 'happy',
        text: 'The Upper Corners (NW + NE) set your 1st Stage Form. Draw a matching pair of Compress sigils in NW and NE, then play your card to launch a pressurized sphere!',
        highlightTarget: 'spell-card',
      },
    ],
    task: {
      label: 'Add a Compress pair in Upper Corners (NW + NE)',
      hint: 'Draw the Compress sigil in both Upper Corners facing inward, then tap Play Card!',
      targetId: 'spell-card',
      barPosition: 'top',
      requirePlayCard: true,
      highlightSlots: ['NW', 'NE'],
      slotPreviews: {
        NW: 'aug-form-compress',
        NE: 'aug-form-compress',
      },
      showMeAction: 'compress-pair',
      showMeLabel: 'Show Me',
    },
    completeSlides: [
      {
        mood: 'happy',
        text: 'Awesome! With a matched Upper Corners pair, your Stability hits 80% and your spell reshapes into a heavy Compress sphere.',
      },
    ],
  },
  {
    id: 'draw-bottom-forms',
    chapterLabel: '7B · Lower Corners',
    introSlides: [
      {
        mood: 'pointing',
        text: 'Now look at the two Lower Corners (SW + SE). That pair sets your spell’s 2nd Stage Form — a follow-up stage that fires right after your 1st Stage!',
        highlightTarget: 'spell-card',
      },
      {
        mood: 'neutral',
        text: 'The Lower Corners must match each other (SW and SE). Match the Upper Corners for Twin-Stage Resonance, or pick a different form to chain two distinct effects together!',
        highlightTarget: 'spell-card',
      },
      {
        mood: 'happy',
        text: 'Filling the Lower Corners brings your Stability all the way to 100% — zero chance of breaking! Draw any matching form pair in SW + SE, then play your complete spell!',
        highlightTarget: 'spell-card',
      },
    ],
    task: {
      label: 'Add any matching Form pair in Lower Corners (SW + SE)',
      hint: 'Draw matching Dash, Whirl, Condense, or Compress sigils in SW & SE (same or different from upper), then tap Play Card!',
      targetId: 'spell-card',
      barPosition: 'top',
      requirePlayCard: true,
      highlightSlots: ['SW', 'SE'],
      slotPreviews: {
        SW: 'aug-form-dash',
        SE: 'aug-form-dash',
      },
      showMeAction: 'bottom-form-pair',
      showMeLabel: 'Show Me',
    },
    completeSlides: [
      {
        mood: 'happy',
        text: "100% Full Resonance — unbreakable! Now you're a full-fledged Card Master!",
      },
    ],
  },
  {
    id: 'open-clash-matrix',
    chapterLabel: '8 · Clashes',
    introSlides: [
      {
        mood: 'neutral',
        text: 'In a real duel, keep an eye on both green Health Bars and the Cast Timer — running out of time without a valid glyph forfeits your turn! You can also open the top-right Pause menu anytime for SFX, Fullscreen, Reset, or Exit.',
      },
      {
        mood: 'pointing',
        text: 'Every time you cast, your opponent can counter-play you — and Clash Power decides the winner using damage, form matchups, and elemental compatibility. Open the Clash Matrix tab inside the Concordance to study every matchup!',
        highlightTarget: 'concordance-btn',
      },
    ],
    task: {
      label: 'Go to the Clash Matrix in the Concordance',
      hint: 'Open the Concordance at the top right, switch to the Clash Matrix tab, then close it when ready.',
      targetId: 'concordance-btn',
      barPosition: 'bottom',
    },
    completeSlides: [
      {
        mood: 'happy',
        text: 'Water quenches Fire cleanly, Earth grounds Air, and matching Forms give you an extra edge — keep that Clash Matrix in mind!',
      },
    ],
  },
  {
    id: 'guided-clash',
    chapterLabel: '9 · Live Clash',
    introSlides: [
      {
        mood: 'pointing',
        text: 'Now try winning a live clash! Your sparring rival is launching a Fire phenomenon straight at you.',
      },
      {
        mood: 'neutral',
        text: "Study your rival's Preview Card during its lock countdown, swipe it in any direction to enter the Arena, then hit Counter Cast! There's no timer here, so take your time.",
      },
    ],
    task: {
      label: 'Counter the incoming Fire projectile spell',
      hint: 'Craft a counter spell (Tip: Water Effector beats Fire!) and tap Unleash Counter at the bottom of your card, or tap Show Me.',
      targetId: 'spell-card',
      barPosition: 'top',
      showMeAction: 'water-counter',
      showMeLabel: 'Show Me Water Counter',
    },
  },
  {
    id: 'graduation',
    chapterLabel: 'Complete',
    introSlides: [
      {
        mood: 'happy',
        text: "You're ready for the arena, apprentice! Jump straight into a real duel or return Home anytime.",
      },
    ],
  },
];

export const STABILITY_EXPLAIN_BEAT_INDEX = TUTORIAL_BEATS.findIndex(
  (b) => b.id === 'stability-explain',
);

export function getGraduationSlides(outcome: GuidedClashOutcome | null): TutorialSlide[] {
  const reaction: TutorialSlide =
    outcome === 'win'
      ? {
          mood: 'happy',
          text: "What a counter! Your spell overpowered theirs and triggered a Power Surge — you've mastered the art of clashing!",
        }
      : outcome === 'nullify'
        ? {
            mood: 'happy',
            text: 'A clean standoff! You stopped their attack cold — understanding Clash Power and barriers will win you countless duels.',
          }
        : outcome === 'loss'
          ? {
              mood: 'neutral',
              text: 'Tough clash — their spell broke through! Remember to match stronger effectors and forms from the Clash Matrix next time.',
            }
          : {
              mood: 'happy',
              text: 'Great work completing your training duel!',
            };

  return [
    reaction,
    {
      mood: 'happy',
      text: "You're ready for the arena, apprentice! Jump straight into a real duel or return Home anytime.",
    },
  ];
}
