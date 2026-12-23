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
  | 'quick-stamp-bar';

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
        text: 'Hey there, apprentice! Today you will be learning the basics of card crafting.',
      },
      {
        mood: 'pointing',
        text: 'You can imbue a card with a spell by drawing different symbols on it in a particular arrangement.',
      },
    ],
  },
  {
    id: 'draw-fire',
    chapterLabel: '1 · Effector Sigil',
    introSlides: [
      {
        mood: 'pointing',
        text: 'Try it for yourself — draw the Fire Effector sigil in the center of the card. The center slot holds an Effector sigil, which determines the effects of the phenomenon you create.',
        highlightTarget: 'spell-card',
      },
      {
        mood: 'neutral',
        text: 'Each Effector carries its own properties — such as its element, damage, and status effect. Draw Fire in the center, then play your card to see it cast!',
        highlightTarget: 'spell-card',
      },
    ],
    task: {
      label: 'Draw the Fire Effector in Center (C)',
      hint: 'Trace the faded Fire guide inside the center square, then play your card!',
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
        text: "With that, you've created and cast the most basic form of a spell card! I've kept your drawing on the card so we can build on it.",
      },
      {
        mood: 'pointing',
        text: 'In the Concordance, you can inspect all the other Effector sigils, forms, and their properties.',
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
      hint: 'Tap the highlighted book icon to browse all Effector & Form sigils, then close it when ready.',
      targetId: 'concordance-btn',
      barPosition: 'bottom',
    },
  },
  {
    id: 'shuffle-mode',
    chapterLabel: '3 · Spell Modes',
    introSlides: [
      {
        mood: 'neutral',
        text: 'Now, there are two types of spells: Projectile spells and Stationary spells.',
      },
      {
        mood: 'pointing',
        text: 'Projectile spells launch across the arena to strike your opponent. Try clicking Shuffle at the bottom of your card to switch between modes.',
        highlightTarget: 'card-shuffle',
      },
    ],
    task: {
      label: 'Hit the Shuffle button on your card',
      hint: 'Tap the bottom strip on your card to switch from Projectile to Stationary mode.',
      targetId: 'card-shuffle',
      barPosition: 'top',
      showMeAction: 'shuffle-mode',
      showMeLabel: 'Show Me',
    },
    completeSlides: [
      {
        mood: 'happy',
        text: 'Stationary spells act as defensive walls to block or counter incoming spells — and gain a ×1.35 clash bonus before shattering after one block.',
      },
      {
        mood: 'neutral',
        text: 'Nice work! You can shuffle between Projectile and Stationary anytime while crafting.',
      },
    ],
  },
  {
    id: 'stability-explain',
    chapterLabel: '4 · Stability',
    introSlides: [
      {
        mood: 'neutral',
        text: "Now, why did I call your lone Effector card 'basic', you might ask?",
        highlightTarget: 'spell-card',
      },
      {
        mood: 'pointing',
        text: 'Look closely — now you can see the cracks on the card and the Stability meter. The more stable your card is, the lower the chance it will break when played!',
        highlightTarget: 'stability-panel',
      },
      {
        mood: 'neutral',
        text: 'A low-level spell with only an Effector sigil can easily shatter mid-cast in a real duel. Each layer of completion strengthens your card — +30% for the center Effector, +30% across the four edge anchors, and up to +40% for form augmentors — and at 100%, your card is guaranteed never to break!',
        highlightTarget: 'stability-panel',
      },
    ],
  },
  {
    id: 'draw-anchors',
    chapterLabel: '5 · Anchors',
    introSlides: [
      {
        mood: 'pointing',
        text: 'The first level of completion is having a valid Effector sigil at the center. The next level is adding all four Cardinal Anchors around the edges — each one adds +7.5% Stability (+30% total).',
        highlightTarget: 'spell-card',
      },
      {
        mood: 'happy',
        text: 'Add all four Cardinal Anchors around your Fire Effector, watch the cracks heal, and play your card to test it!',
        highlightTarget: 'spell-card',
      },
    ],
    task: {
      label: 'Draw all 4 Cardinal Anchors (N, E, S, W)',
      hint: 'Trace the outward-pointing arrows along all four edges, then play your card!',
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
        text: "Look at that Stability climb to 60%! Your card is already holding together much better — and I've kept your drawing ready for the final layer.",
      },
    ],
  },
  {
    id: 'draw-compress',
    chapterLabel: '6A · Top Forms',
    introSlides: [
      {
        mood: 'pointing',
        text: 'Next, you can add Form Augmentors in matching corner pairs to reshape your phenomenon from the default Dash shape. Each form changes the damage, behavior, and clash power of your spell.',
        highlightTarget: 'spell-card',
      },
      {
        mood: 'happy',
        text: 'The top corners (NW + NE) set your 1st Stage Form. Try drawing a matching pair of Compress sigils in NW and NE, then play your card to see your pressurized sphere!',
        highlightTarget: 'spell-card',
      },
    ],
    task: {
      label: 'Add a Compress pair in Top Corners (NW + NE)',
      hint: 'Draw the Compress sigil in both top corners facing inward, then play your card!',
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
        text: 'Awesome! With a matched top form pair, your Stability hits 80% and your spell reshapes into a heavy Compress sphere.',
      },
    ],
  },
  {
    id: 'draw-bottom-forms',
    chapterLabel: '6B · Bottom Forms',
    introSlides: [
      {
        mood: 'pointing',
        text: 'Now look at the two bottom corners (SW + SE). That pair controls your spell’s 2nd Stage Form — a follow-up stage that triggers right after your 1st Stage!',
        highlightTarget: 'spell-card',
      },
      {
        mood: 'neutral',
        text: 'The bottom pair must match each other (SW and SE), and it can either be the SAME form as the top pair for Twin-Stage Resonance, OR a DIFFERENT form to chain two distinct behaviors together!',
        highlightTarget: 'spell-card',
      },
      {
        mood: 'happy',
        text: 'Filling both bottom corners also brings your Stability all the way to 100% — zero chance of breaking! Draw any matching form pair in SW + SE (same as top or different), then play your complete spell!',
        highlightTarget: 'spell-card',
      },
    ],
    task: {
      label: 'Add any matching Form pair in Bottom Corners (SW + SE)',
      hint: 'Draw matching Dash, Whirl, Condense, or Compress sigils in SW & SE (same or different from top), then play!',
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
    chapterLabel: '7 · Clashes',
    introSlides: [
      {
        mood: 'neutral',
        text: 'Still, there are a couple of important things to note. Every time you play a card in a real duel, your opponent gets a chance to counter-play you — and who wins the clash is determined by the Clash Power of both spells.',
      },
      {
        mood: 'pointing',
        text: 'Clash Power is determined by total damage and power, form compatibility, and — very importantly — elemental compatibility from each Effector. Check out what works against what in the Clash Matrix tab of the Concordance.',
        highlightTarget: 'concordance-btn',
      },
    ],
    task: {
      label: 'Go to the Clash Matrix in the Concordance',
      hint: 'Open the Concordance, switch to the Clash Matrix tab, then close it when ready.',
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
    chapterLabel: '8 · Live Clash',
    introSlides: [
      {
        mood: 'pointing',
        text: 'Now try winning this clash! Your sparring rival is launching a Fire phenomenon straight at you.',
      },
      {
        mood: 'neutral',
        text: "Study your opponent's Preview Card to see what counter you need — then craft a spell to meet it! There's no timer here, so take your time.",
      },
    ],
    task: {
      label: 'Counter the incoming Fire projectile spell',
      hint: 'Craft a counter spell (Tip: Water Effector beats Fire!) and press Unleash Counter, or tap Show Me.',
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
            text: 'A clean standoff! You stopped their attack cold — understanding Clash Power and guards will win you countless duels.',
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
