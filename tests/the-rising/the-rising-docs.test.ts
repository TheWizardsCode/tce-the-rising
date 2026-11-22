/**
 * 1916: The Rising — player-facing rules copy in the README
 * (RISE-0MVLJE04R001BR4G) and the supporting-actors copy across the help,
 * README and balance docs (RISE-0MVPWP3VZ008FZ2E).
 *
 * The README is the maintained rules reference outside the game, so it must
 * state the delivered rules: **ordered placement** on the **shared timeline**
 * (non-decreasing death years across the whole board — player *and* adversary
 * cards — with gaps and equal death years allowed, no re-sorting, and the
 * constraining card named from either side) and the **discard** action (consumes
 * the turn, face-up discard pile, draw again next turn, legal during the grace
 * turn). The copy is the deliverable, so these assertions read the committed
 * README by section rather than grepping an arbitrary phrase.
 *
 * The supporting-actors slice (RISE-0MVPWP3VZ008FZ2E) extends the same
 * discipline to the in-game help (`src/help-content.json`), the README's
 * Supporting actors section and the balance docs
 * (`docs/spirit-strength-design.md`, `docs/balance/README.md`): the copy must
 * state the eligibility, the `ceil(sum / 2)` rounding, the stacking over summed
 * base strength (the retired +1 chronological bonus is gone) and the worked
 * example — and the worked-example
 * figures must agree with the delivered support arithmetic
 * ({@link evaluateSupportBonus}, the `SlotFaceOff` support fields), so the
 * copy cannot silently drift from the implementation.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ADVERSARIES,
  ERAS,
  SPIRITS,
  SPIRIT_STRENGTHS,
} from '../../src/TheRisingContent';
import { THERISING_HELP_SECTIONS } from '../../src/TheRisingHelpContent';
import {
  DEFAULT_PROGRESSION_MECHANIC,
  PROGRESSION_MECHANIC_ENV_VAR,
  PROGRESSION_MECHANICS,
} from '../../src/TheRisingProgression';
import {
  DEFAULT_FACE_OFF_ATTRITION,
  FACE_OFF_ATTRITION_ENV_VAR,
} from '../../src/TheRisingAttrition';
import {
  DEFAULT_TIMELINE_VICTORY,
  TIMELINE_VICTORY_ENV_VAR,
} from '../../src/TheRisingTimelineVictory';
import {
  describeOrderingViolations,
  figureToBoardCard,
  findOrderingViolations,
} from '../../src/TheRisingOrdering';
import { THERISING_EVENT_CATALOGUE } from '../../src/TheRisingEvents';
import {
  SUPPORT_BONUS_PER_SLOT_CAP,
  evaluateSupportBonus,
  resolveBoardFaceOffs,
  type BoardCard,
  type BoardSide,
  type LoopBoard,
} from '../../src/TheRisingRules';
import { buildStackedBoard } from './risingMatchHarness';
import { pinLegacyAttrition } from './attritionConditioning';
import { pinLegacySupportSweep } from './supportSweepConditioning';
import { pinLegacyLoserAttenuation } from './loserAttenuationConditioning';

// The legacy (pre-attrition-default) ruleset is pinned per spec; the attrition
// docs spec passes an explicit `attrition: true`, which wins over this default.
pinLegacyAttrition();
pinLegacyLoserAttenuation();
import { buildAttritionBoard, type AttritionStack } from './attritionFixtures';
import { TWO_CARD_STACK } from './stackFixtures';

const README = readFileSync(
  fileURLToPath(new URL('../../README.md', import.meta.url)),
  'utf-8',
);

/** Collapse the prose wrapping (and case) so assertions match phrases. */
function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').toLowerCase();
}

/**
 * The body of a `#`-level section, up to the next heading of the same or a
 * higher level.
 *
 * Throws when the heading is missing so a renamed section fails loudly rather
 * than silently asserting against an empty string.
 */
function sectionOf(source: string, heading: string, level = 3): string {
  const marker = `${'#'.repeat(level)} ${heading}`;
  const start = source.indexOf(marker);
  if (start === -1) {
    throw new Error(`Section "${heading}" (level ${level}) not found`);
  }
  const rest = source.slice(start + marker.length);
  const nextHeading = rest.search(/\n#{2,4} /);
  const body = nextHeading === -1 ? rest : rest.slice(0, nextHeading);
  return collapse(body);
}

/**
 * The body of a `###` README section, up to the next `##`/`###` heading.
 *
 * Throws when the heading is missing so a renamed section fails loudly rather
 * than silently asserting against an empty string.
 */
function section(heading: string): string {
  return sectionOf(README, heading, 3);
}

const HELP_JSON = readFileSync(
  fileURLToPath(new URL('../../src/help-content.json', import.meta.url)),
  'utf-8',
);

const DESIGN_DOC = readFileSync(
  fileURLToPath(new URL('../../docs/spirit-strength-design.md', import.meta.url)),
  'utf-8',
);

const STACKING_DESIGN_DOC = readFileSync(
  fileURLToPath(new URL('../../docs/card-stacking-design.md', import.meta.url)),
  'utf-8',
);

const KEY_MOMENTS_DESIGN_DOC = readFileSync(
  fileURLToPath(new URL('../../docs/key-moments-design.md', import.meta.url)),
  'utf-8',
);

const BALANCE_README = readFileSync(
  fileURLToPath(new URL('../../docs/balance/README.md', import.meta.url)),
  'utf-8',
);

/**
 * The committed JSON twin of the accepted post-tune sweep
 * (RISE-0MVRN6GR3007HYK4). Measured figures are asserted against this twin
 * rather than hard-coded, so the copy cannot quote a figure the evidence does
 * not contain.
 */
const TUNED_SWEEP = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL(
        '../../docs/balance/rising-sweep-250-progressiveFaceOff-support-tuned/confirmed-clock-cadence.json',
        import.meta.url,
      ),
    ),
    'utf-8',
  ),
) as {
  baseCommit: string;
  mechanic: string;
  seeds: number;
  outcomes: {
    playerWins: number;
    ties: number;
    winRate: number;
    averagePlayerVp: number;
    averageAdversaryVp: number;
  };
  turns: { average: number };
  cadence: {
    averageImmediateFaceOffs: number;
    averageTimelineShifts: number;
    endReasons: Record<string, number>;
  };
  deadEnds: {
    maskedStallMatches: number;
    illegalTransitionSeeds: readonly string[];
  };
};

/** The delivered per-slot support cap, as every copy surface must state it. */
const SUPPORT_CAP_PHRASE = `+${SUPPORT_BONUS_PER_SLOT_CAP} per side per slot`;

/** The retired uncapped ceiling no copy surface may still claim. */
const RETIRED_SUPPORT_CAP_PHRASE = `+${SUPPORT_BONUS_PER_SLOT_CAP + 1} per side per slot`;

/** The post-tune figures the docs must quote, formatted from the JSON twin. */
const TUNED_FIGURES = {
  winsAndTies: `${TUNED_SWEEP.outcomes.playerWins} / ${TUNED_SWEEP.outcomes.ties}`,
  winRate: TUNED_SWEEP.outcomes.winRate.toFixed(3),
  vpSplit: `${TUNED_SWEEP.outcomes.averagePlayerVp.toFixed(2)} / ${TUNED_SWEEP.outcomes.averageAdversaryVp.toFixed(2)}`,
  vpSpread: Math.abs(
    TUNED_SWEEP.outcomes.averagePlayerVp - TUNED_SWEEP.outcomes.averageAdversaryVp,
  ).toFixed(2),
  turns: TUNED_SWEEP.turns.average.toFixed(2),
  immediateFaceOffs: TUNED_SWEEP.cadence.averageImmediateFaceOffs.toFixed(3),
  timelineShifts: TUNED_SWEEP.cadence.averageTimelineShifts.toFixed(3),
  endsSplit: `${TUNED_SWEEP.cadence.endReasons['last-slot']} / ${TUNED_SWEEP.cadence.endReasons['deck-exhausted']}`,
} as const;

/** The accepted balance envelope recorded in the retune decision. */
const ENVELOPE = { minWinRate: 0.4, maxWinRate: 0.6, maxVpSpread: 1 } as const;

/** The body of a `src/help-content.json` section by heading (collapsed). */
function helpSection(heading: string): string {
  const parsed = JSON.parse(HELP_JSON) as {
    sections: readonly { heading: string; body: string }[];
  };
  const found = parsed.sections.find((candidate) => candidate.heading === heading);
  if (!found) {
    throw new Error(`help section "${heading}" not found`);
  }
  return collapse(found.body);
}

/** An in-game help section body with the live values interpolated. */
function renderedHelpSection(heading: string): string {
  const parsed = JSON.parse(HELP_JSON) as {
    sections: readonly { heading: string; body: string }[];
  };
  const found = parsed.sections.find((candidate) => candidate.heading === heading);
  if (!found) {
    throw new Error(`help section "${heading}" not found`);
  }
  return found.body;
}

describe('README rules copy (RISE-0MVLJE04R001BR4G)', () => {
  it('states the contested-vs-empty placement split in the core loop', () => {
    const coreLoop = section('Core loop');

    // An empty slot is opened in shared-timeline order.
    expect(coreLoop).toMatch(/empty slot \(free on both sides\)/);
    expect(coreLoop).toMatch(/non-decreasing order left/);
    expect(coreLoop).toMatch(/gaps and equal death/);
    expect(coreLoop).toMatch(/never re-sorted/);
    // The rule is board-scoped: either side's cards constrain an opening.
    expect(coreLoop).toMatch(/shared timeline/);
    expect(coreLoop).toMatch(/whole board/);
    expect(coreLoop).toMatch(/whichever side placed them/);
    // A contested slot is a face-off gated by the contemporary rule alone and
    // may leave the combined timeline non-monotonic (RISE-0MVPAAGM3008OJAB).
    expect(coreLoop).toMatch(/contested slot \(the other side already holds it\)/);
    expect(coreLoop).toMatch(/face-off/);
    expect(coreLoop).toMatch(/contemporary rule/);
    expect(coreLoop).toMatch(/out of date order/);
    // The retired per-side claim must be gone.
    expect(coreLoop).not.toMatch(/adversary's row never constrains/);
    expect(coreLoop).not.toMatch(/your occupied slots/);
    // The highlight/rejection behaviour the rule produces in the UI.
    expect(coreLoop).toMatch(/not highlighted/);
    expect(coreLoop).toMatch(/rejected with a reason/);
  });

  it('describes the two legal-target treatments (empty cell vs above-card marks)', () => {
    const coreLoop = section('Core loop');

    // An empty legal slot keeps the full-cell highlight…
    expect(coreLoop).toMatch(/full-cell highlight/);
    // …while an occupied legal slot is marked above the cards.
    expect(coreLoop).toMatch(/above the cards/);
    expect(coreLoop).toMatch(/outline glow around the top\s+card/);
    expect(coreLoop).toMatch(/chevron over the cell/);
    // The mark names both occupied shapes: your own spirit and the adversary's.
    expect(coreLoop).toMatch(/your own spirit/);
    expect(coreLoop).toMatch(/stack target/);
    expect(coreLoop).toMatch(/adversary\s+figure/);
    expect(coreLoop).toMatch(/face-off target/);
  });

  it('records the accepted non-monotonic contested timeline', () => {
    const contest = section('Who may contest a slot');

    // A face-off is decided by coexistence alone; ordering binds empty slots.
    expect(contest).toMatch(/answer to this rule alone/);
    expect(contest).toMatch(/out of date order/);
    expect(contest).toMatch(/ordering rule binds \*\*empty\*\* slots only/);
  });

  it('makes no per-side ordering claim anywhere', () => {
    expect(README).not.toMatch(/adversary's row never constrains/i);
    expect(README).not.toMatch(/keeps (that|your) side's occupied slots/i);
    expect(README).not.toMatch(/non-decreasing[^.]*per side/i);
  });

  it('states the discard action in the core loop', () => {
    const coreLoop = section('Core loop');

    expect(coreLoop).toMatch(/discard pile/);
    expect(coreLoop).toMatch(/consumes your\s+turn/);
    expect(coreLoop).toMatch(/face-up/);
    expect(coreLoop).toMatch(/never reshuffled/);
    expect(coreLoop).toMatch(/next turn can draw/);
    // The discard is a batch action (RISE-0MW3UHNPI003HUAZ): the step states
    // the multi-card discard and the drag carrying the selection, while the
    // single-card case stays described as the one-card case of the same action.
    expect(coreLoop).toMatch(/select one or more hand cards/);
    expect(coreLoop).toMatch(
      /selecting several cards and discarding discards them all as the turn's single action/,
    );
    expect(coreLoop).toMatch(/drag \*\*any selected card\*\* onto it/);
    expect(coreLoop).toMatch(/carries the selection exactly as it does for a play/);
    expect(coreLoop).toMatch(/single-card discard is the one-card case/);
  });

  it('states both timeline stack gestures and that the destination names the action', () => {
    // RISE-0MWMBS11V007QUB4: one selection, two destinations — a move to an
    // adjacent empty slot and a retire to the discard pile — and the copy must
    // state that the same legality seam decides each.
    const gestures = section('Moving or retiring a stack on the timeline');

    expect(gestures).toMatch(/adjacent\s+completely-empty slot/);
    expect(gestures).toMatch(/discard pile/);
    expect(gestures).toMatch(/destination\*\* then decides the action/);
    expect(gestures).toMatch(/move-timeline-card/);
    expect(gestures).toMatch(/retire-spirit/);
    // The disagreements the integration removes are called out explicitly.
    expect(gestures).toMatch(/drop acceptance, the ring affordance and the\s+click rejection cannot disagree/);
    expect(gestures).toMatch(/highlight, the drop acceptance and the click rejection always agree/);
    // One selection, one action, one undo step: no double-turn claim survives.
    expect(gestures).toMatch(/replaces\*\* your play or discard/);
    expect(gestures).toMatch(/one undo\s+step/);
    // The retire's gate and disposal, so neither is left ambiguous.
    expect(gestures).toMatch(/uncontested/);
    expect(gestures).toMatch(/never reshuffled/);
  });

  it('states the adversary obeys the same placement gate and discards on the finished policy', () => {
    const adversary = section('The adversary');

    expect(adversary).toMatch(/contested-vs-empty/);
    expect(adversary).toMatch(/discards/);
    expect(adversary).toMatch(/no hand card has a legal placement/);
    // The widened trigger the finished policy ships (RISE-0MVWIE5FA000Q3VX): a
    // dead card is also discarded while a draw is illegal and the best legal
    // placement would lose its face-off — the superseded "stuck-only" copy
    // must not come back.
    expect(adversary).toMatch(/cannot draw/);
    expect(adversary).toMatch(/would lose its face-off/);
    expect(adversary).toMatch(/lowest-strength card as the tie-break/);
    expect(adversary).not.toMatch(/stuck-only/);
  });

  it('contains no free-placement claim anywhere', () => {
    expect(README).not.toMatch(/placement is free/i);
    expect(README).not.toMatch(/free placement/i);
    expect(README).not.toMatch(/any free slot/i);
  });
});

/**
 * The multi-card discard copy (RISE-0MW3UHNPI003HUAZ).
 *
 * The interaction discards the **whole selection** as the turn's single action
 * (RISE-0MW3UHO4M004BMET, RISE-0MW3UHNTF00958JQ), so the README and the
 * in-game help must say the same thing: selecting several cards and discarding
 * discards them all in one action, via a pile click or by dragging any selected
 * card onto the pile, and the drag carries the selection exactly as a play
 * does. The help's `[ Discard pile ]` control states the drag gesture, and the
 * TypeScript mirror renders the same copy. These assertions pin the new wording
 * so a later regression cannot silently reintroduce a single-card-only
 * description.
 */
describe('multi-card discard copy (RISE-0MW3UHNPI003HUAZ)', () => {
  it('states the batch and the drag-carries-the-selection sentence in the README intro', () => {
    const intro = sectionOf(README, '1916: The Rising', 1);

    expect(intro).toMatch(
      /selecting several cards and discarding discards them all as the turn's single action/,
    );
    expect(intro).toMatch(/drag carries the selection exactly as it does for a play/);
  });

  it('states the batch in the How to Play, Features and Controls help bodies', () => {
    const howToPlay = helpSection('How to Play');
    expect(howToPlay).toMatch(
      /selecting several cards and discarding discards them all as the turn's single action/,
    );
    expect(howToPlay).toMatch(/drag carries the selection exactly as it does for a play/);

    expect(helpSection('Features')).toMatch(
      /one card or a whole selection as the turn's single action/,
    );

    const controls = helpSection('Controls');
    expect(controls).toMatch(/\[ discard pile \]/);
    expect(controls).toMatch(/drag any selected card onto it/);
    expect(controls).toMatch(/drag carries the selection exactly as it does for a play/);
    expect(controls).toMatch(/discard them all as the turn's single action/);
    // The hand-card control entry states the same batch, not the old
    // single-card discard it used to describe.
    expect(controls).toMatch(/\[ hand card \]/);
    expect(controls).toMatch(
      /discard the whole selection as the turn's single action/,
    );
  });

  it('states the batch in the Usage Example and Test Plan help bodies', () => {
    expect(helpSection('Usage Example')).toMatch(
      /selecting several cards and discarding discards them all as the turn's single action/,
    );
    expect(helpSection('Test Plan')).toMatch(
      /every selected card moves face-up to the discard pile as the turn's single action/,
    );
  });

  it('mirrors the JSON copy in the rendered TypeScript help sections', () => {
    const rendered = THERISING_HELP_SECTIONS.map((section) =>
      collapse(section.body ?? ''),
    ).join(' ');

    expect(rendered).toMatch(
      /selecting several cards and discarding discards them all as the turn's single action/,
    );
    expect(rendered).toMatch(/drag carries the selection exactly as it does for a play/);
    expect(rendered).toMatch(/discard them all as the turn's single action/);
  });
});

/**
 * The retiring copy (RISE-0MWKLL6L80019J1C, parent RISE-0MWJNKOGN006RSS0 —
 * AC7 naming and AC9 documentation).
 *
 * Retiring a timeline stack is a shipped action: an uncontested stack returns
 * whole to its owner's discard pile as the turn's single action. Every
 * player-facing surface — the in-game help (How to Play, Controls, the Discard
 * pile entry, Features, Usage Example and Test Plan), the rendered TypeScript
 * mirror and the README (intro, core loop, the timeline-gesture section and the
 * adversary policy) — must call the action **retiring**, explain the card-face
 * select then click/drag gesture and state that it spends the turn, that the
 * cards land face-up on the discard pile and never return to the deck, and that
 * a contested slot's card cannot be retired. These assertions pin the term, the
 * gesture and the cost on each surface, so none of them can silently drift back
 * to describing a timeline card as immovable except by losing a face-off.
 */
describe('retiring documentation and help copy (RISE-0MWKLL6L80019J1C)', () => {
  it('names retiring and its turn cost in the How to Play turn sentence', () => {
    const howToPlay = helpSection('How to Play');

    // The turn's action list gains retiring beside draw, play and discard.
    expect(howToPlay).toMatch(/each turn is a single decision/);
    expect(howToPlay).toMatch(
      /or \*\*retire\*\* a whole uncontested stack of your own from the timeline/,
    );
    expect(howToPlay).toMatch(/retiring spends your turn/);
    // The action is called retiring, never a synonym.
    expect(howToPlay).not.toMatch(/removing|destroying|trashing/);
  });

  it('documents the timeline-card selection and the retire gesture in the Controls entry', () => {
    const controls = helpSection('Controls');

    // A timeline-card entry exists, and the gesture starts on the card face.
    expect(controls).toMatch(/\[ timeline card \]/);
    expect(controls).toMatch(/click or tap the \*\*card face\*\* of your own timeline card/);
    expect(controls).toMatch(/select the whole stack/);
    // The destination decides the action: the discard pile retires.
    expect(controls).toMatch(
      /click your \*\*discard pile\*\* \(or drag the card onto it\) to retire the whole stack/,
    );
    // The new gesture never hijacks a pending hand selection, and a hand card
    // dropped on the player's own slot still stacks.
    expect(controls).toMatch(/empty slot area still plays your pending hand selection/);
    expect(controls).toMatch(/dragging a hand card onto your own slot still stacks/);
  });

  it('states the turn cost, the discard destination and the contested refusal in Controls', () => {
    const controls = helpSection('Controls');

    expect(controls).toMatch(/either gesture spends your turn/);
    expect(controls).toMatch(/retire the whole stack face-up/);
    expect(controls).toMatch(/a contested slot's card cannot be retired/);
    expect(controls).toMatch(/refused with the reason/);
  });

  it('notes retired timeline cards in the Discard pile entry', () => {
    const controls = helpSection('Controls');
    const discardEntry = controls.slice(
      controls.indexOf('[ discard pile ]'),
      controls.indexOf('[ timeline card ]'),
    );

    expect(discardEntry).toMatch(/retired timeline cards land there face-up/);
    expect(discardEntry).toMatch(/no retired card ever returns to the deck/);
    expect(discardEntry).toMatch(/spends the turn/);
  });

  it('states retiring in the Features, Usage Example and Test Plan bodies', () => {
    expect(helpSection('Features')).toMatch(/the retire gesture/);
    expect(helpSection('Features')).toMatch(/never returns to the deck/);

    const usage = helpSection('Usage Example');
    expect(usage).toMatch(/retires the whole stack face-up/);
    expect(usage).toMatch(/that turn's single action/);

    const testPlan = helpSection('Test Plan');
    expect(testPlan).toMatch(/retire an uncontested timeline stack/);
    expect(testPlan).toMatch(/never returns to the deck/);
    expect(testPlan).toMatch(/a contested slot's card is refused/);
  });

  it('names retiring in the README intro turn sentence and core loop', () => {
    const intro = sectionOf(README, '1916: The Rising', 1);
    expect(intro).toMatch(/draw, play, discard or retire/);

    const coreLoop = section('Core loop');
    // The action list gains a retire step beside draw, play and discard.
    expect(coreLoop).toMatch(/\*\*draw\*\*, \*\*play\*\*, \*\*discard\*\* or \*\*retire\*\*/);
    expect(coreLoop).toMatch(/retire\*\* — with no hand card selected, click the \*\*card face\*\*/);
    // The gesture and its destination.
    expect(coreLoop).toMatch(/or drag the card onto it — to retire the whole stack\s+face-up/);
    // The cost, the destination and the contested refusal.
    expect(coreLoop).toMatch(/retiring \*\*spends your turn\*\*/);
    expect(coreLoop).toMatch(/a \*\*contested\*\* slot's card cannot be\s+retired/);
    expect(coreLoop).toMatch(/never return to the deck/);
    // The existing slot click keeps its hand-play meaning.
    expect(coreLoop).toMatch(/an \*\*empty\*\* slot area still plays your pending hand\s+selection/);
    expect(coreLoop).toMatch(/dragging a hand card onto your own slot still stacks/);
  });

  it('states the timeline-card selection in the README gesture section', () => {
    const gestures = section('Moving or retiring a stack on the timeline');

    expect(gestures).toMatch(/click or tap your own stack's \*\*card face\*\*/);
    expect(gestures).toMatch(/empty\*\* slot area still plays your pending hand\s+selection/);
    expect(gestures).toMatch(/dragging a hand card onto your own slot still stacks/);
    expect(gestures).toMatch(/the two selections are mutually exclusive/);
  });

  it('states the adversary retire rung in the README adversary policy copy', () => {
    const adversary = section('The adversary');

    expect(adversary).toMatch(/retire/);
    expect(adversary).toMatch(/one of its own \*\*uncontested\*\* timeline stacks/);
    expect(adversary).toMatch(/unblocks a hand card with no legal ordered placement/);
  });

  it('mirrors the retiring copy in the rendered TypeScript help sections', () => {
    const rendered = THERISING_HELP_SECTIONS.map((section) =>
      collapse(section.body ?? ''),
    ).join(' ');

    // The JSON is the mirror's single source, so the same copy renders.
    expect(rendered).toMatch(/retiring spends your turn/);
    expect(rendered).toMatch(/\[ timeline card \]/);
    expect(rendered).toMatch(/retired timeline cards land there face-up/);
    expect(rendered).toMatch(/a contested slot's card cannot be retired/);
  });

  it('leaves no claim that a placed card can only leave by losing a face-off', () => {
    const surfaces = [
      ['README', collapse(README)],
      [
        'help',
        THERISING_HELP_SECTIONS.map((section) => collapse(section.body ?? '')).join(' '),
      ],
    ] as const;

    for (const [name, text] of surfaces) {
      expect(text, name).not.toMatch(/can never leave the timeline/);
      expect(text, name).not.toMatch(/cannot leave the timeline/);
      expect(text, name).not.toMatch(/never leaves the (timeline|board) except/);
      expect(text, name).not.toMatch(/only way .{0,40}(off|leave) the timeline/);
    }
  });
});

/**
 * The contested adversary-placement presentation copy in the README
 * (RISE-0MVXBSRT7009XKKI).
 *
 * The "Card animations" section must tell the truth about a contested
 * adversary placement: the attacking card **flies** from the hand to the
 * contested slot, stays beside its defender for the face-off hold, and the
 * settled outcome repaints only after that beat — the attack is an event,
 * not a repaint (RISE-0MVXBSR4I008N0PF, RISE-0MVXBSRH4005HTCD). The stale
 * wording ("a cascade-resolving placement is not flown at all — the cascade
 * owns the motion, exactly as for the player's own placement") is pinned
 * absent, and the reduced-motion snap and the player-side cascade ownership
 * are stated, so the copy cannot silently drift back to the pre-slice claim
 * (AC2/AC3).
 */
describe('README card-animations copy for contested placements (RISE-0MVXBSRT7009XKKI)', () => {
  // Strip emphasis/backticks (like `plainSection` in the tie-rule block) so
  // an assertion can match words that are bolded in the source copy.
  const animations = sectionOf(README, 'Card animations', 2).replace(/[*`]/g, '');

  it('describes a contested adversary placement as fly → hold → duel', () => {
    // Fly: the colliding attack is flown from the hand to the contested slot.
    expect(animations).toMatch(/adversary placement that resolves a cascade is flown/);
    expect(animations).toMatch(/from the hand to the contested slot/);
    expect(animations).toMatch(/the attack is an event, not a repaint/);
    // Hold: the pair stays on the slot through the face-off hold.
    expect(animations).toMatch(/pair stays on the slot for the face-off hold/);
    expect(animations).toMatch(/rising_cascade_hold/);
    // Duel: the settled outcome repaints and the face-off beats play only
    // after the hold — the attack is presented, never gated away.
    expect(animations).toMatch(/settled outcome repaints and the face-off beats play/);
  });

  it('keeps the presentation-only framing for the empty-slot case', () => {
    expect(animations).toMatch(/presentation only, never a gate/);
    expect(animations).toMatch(/fire-and-forget/);
  });

  it('states the reduced-motion snap with no travel and no added hold delay', () => {
    expect(animations).toMatch(/reduced motion/);
    expect(animations).toMatch(/snaps? to the slot with no travel/);
    expect(animations).toMatch(/no added delay/);
  });

  it('states that the face-off beat sequence is shared by both initiators', () => {
    // The shared-sequencer refactor removed the per-initiator beat divergence:
    // the player's contested placement runs the same sequencer as the
    // adversary's, so its face-off beats are identical
    // (RISE-0MWMRBVIJ005EGIA). The only per-initiator difference is the
    // recorded direction; the placement flight is a separate, out-of-scope
    // presentation item, never a hole in the face-off beat sequence.
    expect(animations).toMatch(/player's contested placement joins the same sequencer/);
    expect(animations).toMatch(/its face-off beats match the adversary's/);
  });

  it('pins the stale "not flown" claim absent from the README', () => {
    expect(README).not.toMatch(/not flown at all/i);
    expect(README).not.toMatch(/cascade owns the motion/i);
    expect(animations).not.toMatch(/not flown/);
  });
});

/**
 * The face-off initiator-parity contract in the README
 * (RISE-0MWMRBVIJ005EGIA, parent RISE-0MWMPAW9P002DGZF AC1/AC2/AC3/AC6).
 *
 * An adversary-initiated face-off is presented and resolved exactly like the
 * player's: the one shared sequencer drives the same beats and the same SFX,
 * and the only difference is the recorded `direction`. The README's face-off
 * presentation and SFX sections must state that contract, so the
 * documentation cannot drift back to a "second, quieter class" of face-off.
 */
describe('README face-off initiator parity copy (RISE-0MWMRBVIJ005EGIA)', () => {
  const animations = sectionOf(README, 'Card animations', 2).replace(/[*`]/g, '');
  const sfx = sectionOf(README, 'Assets and attribution', 2);

  it('states that both initiators share one presentation sequence', () => {
    // One shared sequencer drives the same pairing repaint, hold and cascade
    // beats for either initiator.
    expect(animations).toMatch(/presented and resolved identically/);
    expect(animations).toMatch(/one shared sequencer/);
    expect(animations).toMatch(/pairing repaint/);
    expect(animations).toMatch(/cascade beats/);
  });

  it('names the recorded direction as the only per-initiator difference', () => {
    expect(animations).toMatch(/the only per-initiator\s+difference is the recorded direction/);
    expect(animations).toMatch(/player-play/);
    expect(animations).toMatch(/adversary-play/);
    // The rules stay side-agnostic, so the difference is a transcript label
    // and never an arithmetic one.
    expect(animations).toMatch(/side-agnostic/);
    expect(animations).toMatch(/immediateplacement\.side/);
  });

  it('names the face-off SFX keys in the README SFX list', () => {
    for (const key of ['sfx-card-swap', 'sfx-slash-impact', 'sfx-card-discard']) {
      expect(sfx).toContain(key);
    }
    // The sequence is stated per side, not per initiator.
    expect(sfx).toMatch(/whichever side starts it/);
    expect(sfx).toMatch(/never a\s+second, quieter class/);
  });
});

/**
 * The contemporary-only contest rule (RISE-0MVLKANYR001KJF8 AC3).
 *
 * The README is the maintained rules reference outside the game, so it must
 * state the rule the code enforces: birth-year semantics (the `dateRange.from`
 * birth year, circa-marked when estimated), the **symmetric** coexistence gate
 * with the inclusive `birth + 20` → `death` adult windows (no upper age cap,
 * RISE-0MVXW2HRT000GO5E), and
 * the **void-slot legacy guard** that resolves an impossible pair without a
 * battle, VP or removal.
 */
describe('README contemporary-contest copy (RISE-0MVLKANYR001KJF8)', () => {
  it('defines the adult window and its inclusive boundaries', () => {
    const contest = section('Who may contest a slot');

    expect(contest).toMatch(/adult lifetime/);
    expect(contest).toMatch(/birth \+ 20/);
    expect(contest).toMatch(/to `death`/);
    // No upper age cap: the retired 70-year clamp must not reappear.
    expect(contest).not.toMatch(/min\(birth \+ 70, death\)/);
    expect(contest).not.toMatch(/eighteen|seventy/);
    expect(contest).toMatch(/inclusive/);
    expect(contest).toMatch(/boundary year/);
    expect(contest).toMatch(/died before turning twenty/);
  });

  it('states the symmetric legality gate for both sides', () => {
    const contest = section('Who may contest a slot');

    expect(contest).toMatch(/symmetric/);
    expect(contest).toMatch(/canplacefromhand/);
    expect(contest).toMatch(/adversary-play/);
    // The player is free to contest any contemporary slot; the win-first rule
    // belongs to the adversary alone.
    expect(contest).toMatch(/player may contest any slot/);
    expect(contest).toMatch(/win or lose/);
  });

  it('states that the adversary never contests a non-contemporary slot', () => {
    const adversary = section('The adversary');
    expect(adversary).toMatch(/contemporary-only\s+contest/);
    expect(adversary).toMatch(/never plays into a slot whose occupant it could\s+never have met/);
    expect(adversary).toMatch(/prefers a slot it would win against a contemporary/);
    expect(adversary).toMatch(/empty\s+\(uncontested\) slot/);
    expect(adversary).toMatch(/would lose\s+against a contemporary/);
  });

  it('documents birth-year semantics and the circa-marked label', () => {
    const contest = section('Who may contest a slot');

    expect(contest).toMatch(/birth-year semantics/);
    expect(contest).toMatch(/daterange\.from/);
    expect(contest).toMatch(/birthestimated/);
    expect(contest).toMatch(/c\. 1211–1261/);
    expect(contest).toMatch(/daterange\.label/);
  });

  it('documents the void-slot legacy guard', () => {
    const contest = section('Who may contest a slot');

    expect(contest).toMatch(/void/);
    expect(contest).toMatch(/legacy save/);
    expect(contest).toMatch(/no battle/);
    expect(contest).toMatch(/no victory points/);
    expect(contest).toMatch(/neither card removed/);
  });
});

/**
 * The player-facing ordering rejection copy (RISE-0MVNZXRMZ001EZTC).
 *
 * Under the shared-timeline rule the blocking card may belong to **either**
 * side, so the message the gates return must name the constraining card's slot
 * and death year whichever side it sits on. One predicate and one formatter
 * back the player gate, the `adversary-play` transition and the UI, so these
 * assertions pin the copy a cross-side rejection actually shows.
 */
function shippedAdversary(adversaryId: string): (typeof ADVERSARIES)[number] {
  const found = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
  if (!found) {
    throw new Error(`unknown shipped adversary "${adversaryId}"`);
  }
  return found;
}

/** A board card fixture for the support and stacking worked examples. */
function boardCard(
  cardId: string,
  side: BoardSide,
  slotIndex: number,
  strength: number,
  deathYear: number,
  birthYear?: number,
  stackIndex = 0,
): BoardCard {
  return {
    cardId,
    side,
    slotIndex,
    stackIndex,
    strength,
    deathYear,
    ...(birthYear === undefined ? {} : { birthYear }),
  };
}

/**
 * The supporting-actors copy for players and maintainers
 * (RISE-0MVPWP3VZ008FZ2E AC8/AC9).
 *
 * The in-game help (`src/help-content.json`) and the README must state the
 * same rule the code enforces: immediately adjacent same-side helpers whose
 * adult windows overlap the champion's, the `ceil(sum / 2)` rounding, the
 * stacking over summed base strength (the retired +1 chronological bonus is
 * gone), and the worked example — and the
 * committed figures must agree with the delivered arithmetic
 * ({@link evaluateSupportBonus}, the `SlotFaceOff` support fields), so the
 * copy cannot silently drift.
 */
describe('in-game help support copy (RISE-0MVPWP3VZ008FZ2E)', () => {
  it('adds a Supporting Actors section between How to Play and Progression Mechanics', () => {
    expect(JSON.parse(HELP_JSON).sections.map((s: { heading: string }) => s.heading))
      .toContain('Supporting Actors');
    const headings = JSON.parse(HELP_JSON).sections.map(
      (s: { heading: string }) => s.heading,
    );
    const index = headings.indexOf('Supporting Actors');
    expect(headings[index - 1]).toBe('How to Play');
    expect(headings[index + 1]).toBe('Stacking');
  });

  it('states eligibility: adjacent same-side ally whose adult window overlaps', () => {
    const sectionBody = helpSection('Supporting Actors');
    expect(sectionBody).toMatch(/immediately adjacent/);
    expect(sectionBody).toMatch(/same side/);
    expect(sectionBody).toMatch(/at most two helpers/);
    // The helper must have been alive at the same time as the champion: the
    // same adult-window overlap the contemporary rule uses.
    expect(sectionBody).toMatch(/adult lifetime/);
    expect(sectionBody).toMatch(/birth \+ \{\{adultagemin\}\}/);
  });

  it('states the rounding, the stacking and the per-slot cap', () => {
    const sectionBody = helpSection('Supporting Actors');
    expect(sectionBody).toMatch(/ceil\(sum of the helpers' base strengths \/ 2\)/);
    // The support bonus is the only face-off modifier (the +1 chronological
    // bonus is retired, RISE-0MVTU0HG7002DZWM).
    expect(sectionBody).toMatch(/only modifier/);
    expect(sectionBody).toMatch(/retired \+1 chronological bonus is gone/);
    // The delivered ceiling is the per-slot cap (RISE-0MVRN69VD006HXYF), not
    // the retired uncapped maximum.
    expect(sectionBody).toContain(SUPPORT_CAP_PHRASE);
    expect(sectionBody).not.toContain(RETIRED_SUPPORT_CAP_PHRASE);
  });

  it('authors the worked example with the shipped figures', () => {
    const sectionBody = helpSection('Supporting Actors');
    // Adversary strength 3 with two strength-1 helpers → 4 (3 + 1);
    // player strength 2 with one strength-3 helper → 4 (2 + 2).
    expect(sectionBody).toMatch(/adversary of strength 3 with two strength-1 helpers totals 4 \(3 \+ 1\)/);
    expect(sectionBody).toMatch(/player of strength 2 with one strength-3 helper totals 4 \(2 \+ 2\)/);
  });

  it('states support never scores VP and names the sweep with both flag states', () => {
    const sectionBody = helpSection('Supporting Actors');
    expect(sectionBody).toMatch(/never scores/);
    // The removal scope is the flag-gated support sweep, not a constant: the
    // help names the build-time flag and both of its states (sweep on by
    // default; legacy keeps the helpers), exactly as attrition and
    // timeline-victory name their rulesets (RISE-0MW0VQ6NL0017E5T).
    expect(sectionBody).toMatch(/support sweep/);
    expect(sectionBody).toMatch(/vite_rising_face_off_support_sweep/);
    expect(sectionBody).toMatch(/with the sweep on, a defeat sweeps supporters|swept with the champion/i);
    expect(sectionBody).toMatch(/never removed/);
    expect(sectionBody).toMatch(/only the losing champion leaves the board/);
    // The value is interpolated from the live flag, never hard-coded.
    expect(renderedHelpSection('Supporting Actors')).toContain('{{faceOffSupportSweep}}');
  });

  it('has no unknown placeholders in the rendered copy', () => {
    expect(renderedHelpSection('Supporting Actors')).toMatch(/\{\{adultAgeMin\}\}/);
  });
});

describe('README support copy (RISE-0MVPWP3VZ008FZ2E)', () => {
  it('adds a Supporting actors section stating eligibility and arithmetic', () => {
    const actors = section('Supporting actors');
    expect(actors).toMatch(/immediately adjacent/);
    expect(actors).toMatch(/same side/);
    expect(actors).toMatch(/at most two helpers/);
    expect(actors).toMatch(/adult lifetime/);
    expect(actors).toMatch(/ceil\(sum of the helpers' base strengths \/ 2\)/);
    // The support bonus is the only face-off modifier (the +1 chronological
    // bonus is retired, RISE-0MVTU0HG7002DZWM).
    expect(actors).toMatch(/only face-off modifier/);
    expect(actors).toMatch(/\+1 chronological bonus is retired/);
    expect(actors).toContain(SUPPORT_CAP_PHRASE);
    expect(actors).not.toContain(RETIRED_SUPPORT_CAP_PHRASE);
  });

  it('states the worked example exactly as the help copy does', () => {
    const actors = section('Supporting actors');
    expect(actors).toMatch(/3 \+ ceil\(2 \/ 2\) = 4/);
    expect(actors).toMatch(/2 \+ ceil\(3 \/ 2\) = 4/);
  });

  it('states support never scores VP and names the sweep with both flag states', () => {
    const actors = section('Supporting actors');
    expect(actors).toMatch(/support never scores/);
    // The removal scope is the flag-gated support sweep: the README names the
    // build-time flag and both of its states (sweep on by default; legacy
    // keeps the helpers) rather than the unconditional legacy invariant.
    expect(actors).toMatch(/support sweep/);
    expect(actors).toMatch(/vite_rising_face_off_support_sweep/);
    expect(actors).toMatch(/contributing adjacent-slot supporters are swept/);
    expect(actors).toMatch(/never removed/);
    expect(actors).toMatch(/only the losing champion leaves the board/);
  });

  it('names the support bonus in the core-loop resolution step', () => {
    expect(section('Core loop')).toMatch(/support bonus/);
    // The face-off rules paragraph also names the sweep ruleset (the default)
    // so the removal scope stated in the supporting-actors section is not
    // contradicted by the resolution step (RISE-0MW3FPNK60006WMY AC3).
    expect(section('Core loop')).toMatch(/support-sweep ruleset/);
    expect(section('Core loop')).toMatch(/losing side's contributing adjacent-slot supporters leave with it/);
  });

  it('records the swing in the victory section', () => {
    expect(section('Victory and defeat')).toMatch(/support bonus never scores/);
  });
});

/**
 * The delivered support arithmetic backing the worked examples.
 *
 * These are not re-implementations: each figure is computed by the shipped
 * {@link evaluateSupportBonus} / {@link resolveBoardFaceOffs}, so the copy
 * assertions above are pinned against the actual implementation (AC9).
 */
describe('support worked examples match the delivered arithmetic (RISE-0MVPWP3VZ008FZ2E)', () => {
  // The legacy ruleset (RISE-0MW3FPLAN003MJ3P): this block pins the removal
  // record of the worked examples, and the tie example carries a contributing
  // helper on each side. With the support-sweep flag on those helpers leave with
  // their champions, so the legacy record is installed explicitly rather than
  // left to the ambient build default. The flag-on removal record is pinned by
  // `TheRisingRules.support-invariants.test.ts`.
  pinLegacySupportSweep();

  it('computes the adversary example: strength 3 with two strength-1 helpers → 4', () => {
    const board: LoopBoard = {
      cards: [
        boardCard('a-helper-left', 'adversary', 0, 1, 1300),
        boardCard('a-champion', 'adversary', 1, 3, 1200),
        boardCard('a-helper-right', 'adversary', 2, 1, 1300),
      ],
    };
    const support = evaluateSupportBonus(board, 'adversary', 1);
    expect(support.helperIds).toEqual(['a-helper-left', 'a-helper-right']);
    expect(support.totalStrength).toBe(2);
    expect(support.bonus).toBe(1); // ceil(2 / 2)
    const total = 3 + support.bonus;
    expect(total).toBe(4);
    expect(helpSection('Supporting Actors')).toMatch(/totals 4 \(3 \+ 1\)/);
    expect(section('Supporting actors')).toMatch(/3 \+ ceil\(2 \/ 2\) = 4/);
  });

  it('computes the player example: strength 2 with one strength-3 helper → 4', () => {
    const board: LoopBoard = {
      cards: [
        boardCard('p-champion', 'player', 1, 2, 1200),
        boardCard('p-helper', 'player', 2, 3, 1300),
      ],
    };
    const support = evaluateSupportBonus(board, 'player', 1);
    expect(support.helperIds).toEqual(['p-helper']);
    expect(support.totalStrength).toBe(3);
    expect(support.bonus).toBe(2); // ceil(3 / 2)
    const total = 2 + support.bonus;
    expect(total).toBe(4);
    expect(helpSection('Supporting Actors')).toMatch(/totals 4 \(2 \+ 2\)/);
    expect(section('Supporting actors')).toMatch(/2 \+ ceil\(3 \/ 2\) = 4/);
  });

  it('caps the bonus at +2 per side per slot (two strength-3 helpers)', () => {
    const board: LoopBoard = {
      cards: [
        boardCard('p-helper-left', 'player', 0, 3, 1100),
        boardCard('p-champion', 'player', 1, 1, 1200),
        boardCard('p-helper-right', 'player', 2, 3, 1300),
      ],
    };
    // Summed helper strength 6: `ceil(6 / 2) = 3` pre-tune, clamped to +2.
    expect(evaluateSupportBonus(board, 'player', 1).totalStrength).toBe(6);
    expect(evaluateSupportBonus(board, 'player', 1).bonus).toBe(
      SUPPORT_BONUS_PER_SLOT_CAP,
    );
    expect(SUPPORT_BONUS_PER_SLOT_CAP).toBe(2);
    expect(helpSection('Supporting Actors')).toContain(SUPPORT_CAP_PHRASE);
    expect(helpSection('Supporting Actors')).not.toContain(
      RETIRED_SUPPORT_CAP_PHRASE,
    );
    expect(section('Supporting actors')).toContain(SUPPORT_CAP_PHRASE);
    expect(section('Supporting actors')).not.toContain(RETIRED_SUPPORT_CAP_PHRASE);
  });

  it('exposes both sides’ support on the resolved SlotFaceOff record', () => {
    // A single contested slot realising both worked examples: player 2 + one
    // strength-3 helper → 4; adversary 3 + one strength-1 helper → 4; the exact
    // tie destroys both champions and scores nothing (RISE-0MVRMI7GR006QH44).
    // No chronological bonus (death years decrease across the player's run), so
    // the totals come from support alone.
    const board: LoopBoard = {
      cards: [
        // Death years decrease across each side's run, so no chronological
        // bonus applies to either champion: the totals below come from
        // base strength + support alone.
        boardCard('a-helper', 'adversary', 1, 1, 1300),
        boardCard('a-champion', 'adversary', 2, 3, 1250),
        boardCard('p-champion', 'player', 2, 2, 1200),
        boardCard('p-helper', 'player', 3, 3, 1100),
      ],
    };
    const resolution = resolveBoardFaceOffs(board);
    const faceOff = resolution.faceOffs[0];
    expect(faceOff.playerSupport.helperIds).toEqual(['p-helper']);
    expect(faceOff.playerSupport.bonus).toBe(2);
    expect(faceOff.playerTotal).toBe(4);
    expect(faceOff.adversarySupport.helperIds).toEqual(['a-helper']);
    expect(faceOff.adversarySupport.bonus).toBe(1);
    expect(faceOff.adversaryTotal).toBe(4);
    expect(faceOff.tie).toBe(true);
    expect(faceOff.outcome).toBe('tie');
    expect(faceOff.winner).toBeNull();
    expect(faceOff.playerVp).toBe(0);
    expect(faceOff.adversaryVp).toBe(0);
    expect(faceOff.removedCardIds).toEqual(['p-champion', 'a-champion']);
  });
});

describe('balance docs record the support swing and the baseline note (RISE-0MVPWP3VZ008FZ2E)', () => {
  it('documents the rule and the capped-per-slot swing in the design doc', () => {
    const actors = sectionOf(DESIGN_DOC, 'Supporting actors at face-offs (RISE-0MVLHZW7B003XEHV)', 2);
    expect(actors).toMatch(/immediately adjacent/);
    expect(actors).toMatch(/ceil\(sum of the helpers' base strengths \/ 2\)/);
    // The capped magnitude (RISE-0MVRN69VD006HXYF) replaces the retired ceiling.
    expect(actors).toContain(SUPPORT_CAP_PHRASE);
    expect(actors).not.toContain(RETIRED_SUPPORT_CAP_PHRASE);
    expect(actors).toMatch(/only face-off modifier/);
    expect(actors).toMatch(/never scores/);
    // The removal scope is the flag-gated support sweep (on by default), not
    // an unconditional invariant (RISE-0MW0VQ6NL0017E5T docs slice).
    expect(actors).toMatch(/support sweep/);
    expect(actors).toMatch(/swept with the champion/);
    expect(actors).toMatch(/never removed/);
    // The effect on the committed baselines is recorded as a note, split into
    // pre-support reports and the post-support re-measurement.
    expect(actors).toMatch(/rising-sweep/);
    expect(actors).toMatch(/pre-support/);
    expect(actors).toMatch(/post-support/);
    // The section is lowercased by the reader, so match the id case-insensitively.
    expect(actors).toMatch(/RISE-0MVPWP59I0039SCW/i);
    // The measured swing is recorded, with its follow-up tuning item.
    expect(actors).toMatch(/material/);
    expect(actors).toMatch(/RISE-0MVR5OPTK006V05H/i);
  });

  it('records the pre-support baseline and the post-support re-measurement in the balance evidence README', () => {
    const note = sectionOf(
      BALANCE_README,
      'Supporting-actors bonus — pre-support, post-support and post-tune evidence',
      2,
    );
    expect(note).toMatch(/ceil\(sum/);
    expect(note).toContain(SUPPORT_CAP_PHRASE);
    expect(note).not.toMatch(/up to \*\*\+3/);
    expect(note).toMatch(/never scores/);
    expect(note).toMatch(/rising-sweep/);
    expect(note).toMatch(/post-support/);
    expect(note).toMatch(/RISE-0MVPWP59I0039SCW/i);
    // The re-measurement reports are committed in the directory and linked.
    expect(BALANCE_README).toMatch(/rising-sweep-250-clock-support/);
    expect(BALANCE_README).toMatch(/rising-sweep-250-progressiveFaceOff-support/);
    // The swing verdict and its follow-up tuning item are recorded.
    expect(BALANCE_README).toMatch(/material/);
    expect(BALANCE_README).toMatch(/RISE-0MVR5OPTK006V05H/i);
  });

  it('records the committed instantFaceOff validation sweep and its three-way comparison', () => {
    // The third mechanic's cadence evidence lands with the validation sweep
    // (RISE-0MVPXOHUW0084KDL): the README must link the committed report and
    // quote the like-for-like figures a pacing decision needs — turns,
    // immediate face-offs, timeline shifts, the end-condition mix and the
    // victory-point split.
    expect(BALANCE_README).toMatch(/rising-sweep-250-instantFaceOff/);
    expect(BALANCE_README).toMatch(/RISE-0MVPXOHUW0084KDL/);
    const instantSweep = sectionOf(
      BALANCE_README,
      '`instantFaceOff` — 250-seed validation sweep (RISE-0MVPXOHUW0084KDL)',
      3,
    );
    // Average player turns / immediate face-offs / timeline shifts.
    expect(instantSweep).toMatch(/60\.43/);
    expect(instantSweep).toMatch(/11\.84/);
    expect(instantSweep).toMatch(/2\.28/);
    // The exercised sacrifice is recorded rather than guessed, and the retired
    // +1 chronological bonus is stated as retired — never quoted as a live
    // metric (RISE-0MVTU0HG7002DZWM).
    expect(instantSweep).toMatch(/1127/);
    expect(instantSweep).toMatch(/retirement of the `\+1` chronological placement bonus/);
    expect(instantSweep).not.toMatch(/41\.1%/);
    // The end-condition mix and the victory-point split are stated, so the
    // three-way comparison is quoted in the docs, not only generated.
    expect(instantSweep).toMatch(/last-slot/);
    expect(instantSweep).toMatch(/deck exhaustion/);
    expect(instantSweep).toMatch(/12\.31 \/ 8\.48/);
  });
});

/**
 * The contested-slot gate cadence decision is indexed and its final-tree
 * figures are quoted where the docs quote cadence (RISE-0MVRN4V5H0015D7M AC7).
 *
 * The decision's own content is pinned by
 * `contested-slot-gate-decision-docs.test.ts`; this block pins the **evidence
 * index** and the player-facing quoted figures, so the balance README, the
 * root README and the strength design doc cannot drift from the committed
 * decision and the committed final-tree sweeps.
 */
describe('contested-slot gate cadence decision is indexed and quoted (RISE-0MVRN4V5H0015D7M)', () => {
  it('links the decision record and both final-tree sweeps from the balance evidence index', () => {
    expect(BALANCE_README).toMatch(/contested-slot-gate-cadence-decision/);
    expect(BALANCE_README).toMatch(/rising-sweep-250-progressiveFaceOff-final-tree/);
    expect(BALANCE_README).toMatch(/rising-sweep-250-instantFaceOff-final-tree/);
    expect(BALANCE_README).toMatch(/RISE-0MVRN4V5H0015D7M/);
  });

  it('records the final-tree verdicts and the current accepted envelope in the index', () => {
    // The shipped default is below the ruling-A floor; the disposal mechanic is
    // inside. The index must state both, not just the convenient one.
    expect(BALANCE_README).toMatch(/0\.348/);
    expect(BALANCE_README).toMatch(/0\.580/);
    expect(BALANCE_README).toMatch(/0\.38/);
    expect(BALANCE_README).toMatch(/RISE-0MVZEOVQG0075XSU/);
  });

  it('quotes the final-tree figures and the current envelope where the README and design doc quote cadence', () => {
    for (const doc of [README, DESIGN_DOC]) {
      expect(collapse(doc)).toMatch(/contested-slot-gate-cadence-decision/);
      expect(doc).toMatch(/0\.348/);
      expect(doc).toMatch(/0\.580/);
      expect(doc).toMatch(/0\.38/);
      expect(doc).toMatch(/RISE-0MVZEOVQG0075XSU/);
    }
  });
});

/**
 * The retired `+1` chronological bonus leaves the committed balance evidence
 * (RISE-0MVTU0HG7002DZWM AC5, RISE-0MVZ9KEGI0088QEN).
 *
 * The bonus left the arithmetic, so no committed sweep report may still quote
 * it as a measured metric — neither the generated Markdown report nor its JSON
 * twin, which are the evidence the balance decisions are read from. The
 * reports are not re-measured here: the assertions check that the retired rows
 * and blocks are gone while the figures around them are intact, so a table was
 * pruned rather than gutted.
 */
describe('the retired +1 chronological bonus is gone from the committed sweep evidence', () => {
  /** Committed sweep reports that carried the bonus rows and blocks. */
  const SWEEP_REPORTS = [
    'rising-sweep-250-strength-pass/confirmed-clock-cadence',
    'rising-sweep-250-instantFaceOff/confirmed-clock-cadence',
    'rising-sweep-250-progressiveFaceOff-batch-fix/confirmed-clock-cadence',
    'rising-sweep-250-progressiveFaceOff-support-tuned/confirmed-clock-cadence',
    'rising-sweep-1000-post-coexistence/confirmed-clock-cadence',
    'rising-sweep-1000-progressiveFaceOff-tie-neutral',
  ];

  function readEvidence(relative: string): string {
    return readFileSync(
      fileURLToPath(new URL(`../../docs/balance/${relative}`, import.meta.url)),
      'utf-8',
    );
  }

  it.each(SWEEP_REPORTS)('%s quotes no chronological-bonus metric', (report) => {
    const markdown = collapse(readEvidence(`${report}.md`));
    expect(markdown).not.toContain('face-offs firing the +1 chronological bonus');
    expect(markdown).not.toContain('average chronological bonuses per face-off');
    expect(markdown).not.toContain('chronological-bonus face-off share');
    // The surrounding cadence rows survive, so the tables are pruned, not blanked.
    expect(markdown).toContain('average immediate face-offs per match');
    expect(markdown).toContain('average timeline shifts per match');
  });

  it.each(SWEEP_REPORTS)('%s twin carries no chronologicalBonus block', (report) => {
    const twin = JSON.parse(readEvidence(`${report}.json`)) as {
      chronologicalBonus?: unknown;
      cadence: { chronologicalBonus?: unknown; averageImmediateFaceOffs: number };
    };
    // Neither the top-level block nor the per-sweep cadence block may survive.
    expect(twin.chronologicalBonus).toBeUndefined();
    expect(twin.cadence.chronologicalBonus).toBeUndefined();
    // ...and the twin still carries the cadence the decisions read.
    expect(twin.cadence.averageImmediateFaceOffs).toBeGreaterThan(0);
  });

  it('drops the block from the pre-balance baseline twin beside the strength pass', () => {
    const baseline = JSON.parse(
      readEvidence('rising-sweep-250-strength-pass/pre-balance-baseline-45dd97d.json'),
    ) as { chronologicalBonus?: unknown; cadence: { chronologicalBonus?: unknown } };
    expect(baseline.chronologicalBonus).toBeUndefined();
    expect(baseline.cadence.chronologicalBonus).toBeUndefined();
  });

  it('removes the rows and the pre-removal framing from the decision records', () => {
    // The three decision records no longer mention the bonus at all: the rows
    // that quoted it and the notes that framed the figures as pre-removal are
    // both gone (the producer chose deletion over annotation).
    for (const record of [
      'coexistence-discard-cadence-decision',
      'support-bonus-retune-decision',
      'tie-neutral-disposal-decision',
    ]) {
      expect(collapse(readEvidence(`${record}.md`))).not.toContain('chronological');
    }
    // The evidence index keeps only a retirement note — never a measured figure.
    expect(BALANCE_README).not.toMatch(/41\.1%/);
    expect(BALANCE_README).not.toMatch(/chronological-bonus face-off share/i);
    expect(BALANCE_README).not.toMatch(/chronological bonuses per face-off/i);
    expect(BALANCE_README).toMatch(/retirement of the `\+1` chronological placement bonus/);
  });
});

describe('ordering rejection copy names the constraining card from either side', () => {
  it('names the other side’s card to the left of the candidate', () => {
    // Thomas de Clare (adversary, d. 1287) in slot 0; a dead-1140 candidate in
    // slot 1 would leave the shared timeline reading 1287 → 1140.
    const adversary = shippedAdversary('thomas-de-clare');
    const board = { cards: [figureToBoardCard(adversary, 'adversary', 0)] };
    const violations = findOrderingViolations(board, 1, 1140);

    expect(violations).toEqual([
      { slotIndex: 0, deathYear: adversary.dateRange.to, side: 'left' },
    ]);
    const message = describeOrderingViolations(violations, 'A SAMPLE SPIRIT', 1140, 1);
    expect(message).toContain(`slot 0 died ${adversary.dateRange.to}`);
    expect(message).toContain("later than A SAMPLE SPIRIT's 1140");
    expect(message).toMatch(/timeline must stay in order left to right/);
  });

  it('names the other side’s card to the right of the candidate', () => {
    // Strongbow (adversary, d. 1176) in slot 4; a dead-1440 candidate in slot 3
    // would leave the shared timeline reading 1440 → 1176.
    const adversary = shippedAdversary('strongbow');
    const board = { cards: [figureToBoardCard(adversary, 'adversary', 4)] };
    const violations = findOrderingViolations(board, 3, 1440);

    expect(violations).toEqual([
      { slotIndex: 4, deathYear: adversary.dateRange.to, side: 'right' },
    ]);
    const message = describeOrderingViolations(violations, 'A SAMPLE SPIRIT', 1440, 3);
    expect(message).toContain(`slot 4 died ${adversary.dateRange.to}`);
    expect(message).toContain("earlier than A SAMPLE SPIRIT's 1440");
  });
});

/**
 * The README progression-mechanic copy (RISE-0MVLFZZDM006YXPI AC8,
 * RISE-0MVRZKK34008WTXJ AC3).
 *
 * Two progression mechanics ship behind one build-time switch, and the
 * switch's default is the immediate conveyor loop. The README is the maintained
 * rules reference outside the game, so its core-loop and victory/defeat
 * sections must describe the mechanic a build actually plays, must name every
 * mechanic the flag accepts, the default, and the end condition each mechanic
 * uses, and must not describe the retired clock/grace/end-of-board loop that no
 * build can play.
 *
 * Drift is pinned against the shipped constants ({@link PROGRESSION_MECHANICS},
 * {@link DEFAULT_PROGRESSION_MECHANIC}, {@link PROGRESSION_MECHANIC_ENV_VAR}), so
 * adding, renaming or re-defaulting a mechanic fails here until the README copy
 * and the in-game help are updated with it.
 */
describe('README progression-mechanic copy (RISE-0MVLFZZDM006YXPI)', () => {
  it('names every shipped mechanic and the build-time switch in the core loop', () => {
    const coreLoop = section('Core loop');

    for (const mechanic of PROGRESSION_MECHANICS) {
      expect(coreLoop).toContain(mechanic.toLowerCase());
    }
    expect(coreLoop).toContain(PROGRESSION_MECHANIC_ENV_VAR.toLowerCase());
    // The default the resolver falls back to must be named as the default.
    expect(coreLoop).toMatch(
      new RegExp(`${DEFAULT_PROGRESSION_MECHANIC.toLowerCase()}[^.]*default|default[^.]*${DEFAULT_PROGRESSION_MECHANIC.toLowerCase()}`),
    );
    // The loop the steps describe is the shipped immediate loop; a retained
    // legacy cadence would contradict the copy the game actually plays.
    expect(coreLoop).toMatch(/both\s+are \*\*immediate\*\*/);
    expect(coreLoop).not.toMatch(/placement-only grace turn/);
  });

  it('describes the immediate cadence of the conveyor mechanics', () => {
    const mechanics = section('Progression mechanics');

    // No end-of-round beat: a contested slot resolves as it is formed.
    expect(mechanics).toMatch(/no grace turn/);
    expect(mechanics).toMatch(/immediate/);
    // Slot 0 scores both cards, clears both, compacts the timeline to the first
    // occupied slot and cascades.
    expect(mechanics).toMatch(/slot 0[^.]*both/);
    expect(mechanics).toMatch(/shifts to the first occupied slot/);
    expect(mechanics).toMatch(/cascad/);
    // The disposal mechanic's differentiating rule is stated too.
    expect(mechanics).toMatch(/discard pile/);
    expect(mechanics).toMatch(/bottom of its owner's draw deck/);
    // The clock is explicitly bypassed rather than left ambiguous.
    expect(mechanics).toMatch(/clock/);
    expect(mechanics).toMatch(/bypass|no clock/);
  });

  it('names the end condition in victory and defeat', () => {
    const victory = section('Victory and defeat');

    for (const mechanic of PROGRESSION_MECHANICS) {
      expect(victory).toContain(mechanic.toLowerCase());
    }
    // The mechanical ends: a side can make no legal action (an empty hand
    // and an empty deck), or a single side completes the whole-timeline wall
    // (RISE-0MW7V58ZP0058NMI Q2=A).
    expect(victory).toMatch(/make no legal action|no legal action/);
    expect(victory).toMatch(/empty hand and an empty deck/);
    // The match-level outcome rule still holds on every path, and it is stated
    // as the distinct D2 rule (RISE-0MVRMIGXS0073HDX): a level victory-point
    // standing is a player win, which is not the drawn-duel rule.
    expect(victory.replace(/[*`]/g, '')).toMatch(
      /level victory-point standing[^.]*player win/,
    );
  });

  it('agrees with the in-game help on the mechanics and the end condition', () => {
    const helpMechanics = helpSection('Progression Mechanics');
    const helpWinning = helpSection('Win / Loss Conditions');
    const coreLoop = section('Core loop');
    const victory = section('Victory and defeat');

    for (const mechanic of PROGRESSION_MECHANICS) {
      expect(helpMechanics).toContain(mechanic.toLowerCase());
      expect(coreLoop).toContain(mechanic.toLowerCase());
      expect(helpWinning).toContain(mechanic.toLowerCase());
      expect(victory).toContain(mechanic.toLowerCase());
    }
    // Both ends, one wording: the surfaces name the immobility end (a side
    // with no legal action) and the completed whole-timeline wall
    // (RISE-0MW7V58ZP0058NMI retired the last-slot trigger, Q2=A).
    expect(helpWinning).toMatch(/make no legal action/);
    // The README emphasises the phrase in bold; strip the markdown markers
    // before comparing the two surfaces.
    expect(victory.replace(/[*`]/g, '')).toMatch(/make no legal action/);
  });
});

/**
 * The README stacking copy (RISE-0MVSRUGLB001KNO4, the documentation slice of
 * the card-stacking epic RISE-0MVOHRK1Z008MEN2).
 *
 * The README is the maintained rules reference outside the game, so the
 * core-loop, "Who may contest a slot" and "Victory and defeat" sections must
 * state the delivered stacking rule: same-side stacks gated by the shared
 * adult window, the one-action multi-card play into a single slot, the summed
 * base strength and summed VP, and the whole-stack sweep.
 */
describe('README stacking copy (RISE-0MVSRUGLB001KNO4)', () => {
  it('states stacking and the one-action multi-card play in the core loop', () => {
    const coreLoop = section('Core loop');
    expect(coreLoop).toMatch(/stacking and combined plays/);
    expect(coreLoop).toMatch(/several hand cards/);
    expect(coreLoop).toMatch(/single action/);
    expect(coreLoop).toMatch(/must land in \*\*one\*\* slot/);
    expect(coreLoop).toMatch(/summed base/);
    expect(coreLoop).toMatch(/whole losing stack/);
  });

  it('adds a Stacking and combined plays section with the rule and arithmetic', () => {
    const stacking = section('Stacking and combined plays');
    expect(stacking).toMatch(/no depth cap/);
    expect(stacking).toMatch(/adult year/);
    expect(stacking).toMatch(/single action/);
    expect(stacking).toMatch(/atomic/);
    expect(stacking).toMatch(/base strength is the sum of its members' strengths/);
    // The neighbouring stack lends support once with its summed base strength
    // (the +1 chronological bonus is retired, RISE-0MVTU0HG7002DZWM).
    expect(stacking).toMatch(/once with its summed base strength/);
    expect(stacking).toMatch(/strength descending/);
    expect(stacking).toMatch(/later-dying card on top/);
    expect(stacking).toMatch(/entire losing stack leaves the board/);
    expect(stacking).toMatch(
      /early-dying card riding a later-dying stack-mate stays in play past its own death year/,
    );
  });

  it('notes stack coexistence in who may contest a slot', () => {
    const contest = section('Who may contest a slot');
    expect(contest).toMatch(/stacks and coexistence/);
    expect(contest).toMatch(/member against member/);
    expect(contest).toMatch(/every\*\* card already in the stack/);
    expect(contest).toMatch(/void-slot/);
    expect(contest).toMatch(/neither stack removed/);
  });

  it('records the summed VP in victory and defeat', () => {
    const victory = section('Victory and defeat');
    expect(victory).toMatch(/losing stack's summed base strength/);
    expect(victory).toMatch(/own stack's summed base strength/);
  });
});

/**
 * The stacking design note (RISE-0MVSRUGLB001KNO4).
 *
 * `docs/card-stacking-design.md` records the rule, the worked arithmetic, the
 * whole-stack sweep consequence and the balance considerations a designer
 * needs. The committed figures are pinned to the delivered resolver below.
 */
describe('card-stacking design doc (RISE-0MVSRUGLB001KNO4)', () => {
  const doc = collapse(STACKING_DESIGN_DOC);

  it('records the rule, eligibility, one-action play and member ordering', () => {
    expect(doc).toMatch(/adult lifetime/);
    expect(doc).toMatch(/birth \+ 20/);
    expect(doc).toMatch(/death year, with no upper\s+age cap/);
    expect(doc).toMatch(/single action/);
    expect(doc).toMatch(/atomic/);
    expect(doc).toMatch(/strength descending/);
    expect(doc).toMatch(/later-dying card ends \*\*on top\*\*/);
  });

  it('records the four worked arithmetic examples', () => {
    expect(doc).toMatch(/\[2,3\]/);
    expect(doc).toMatch(/2 \+ 3 = 5/);
    expect(doc).toMatch(/\[2,2\]/);
    // The `+1` chronological bonus is retired: the second example is now
    // `[2,2]` vs `[3]` over summed base alone (RISE-0MVTU0HG7002DZWM).
    expect(doc).toMatch(/2 \+ 2 = 4/);
    expect(doc).toMatch(/unopposed/);
    expect(doc).toMatch(/no battle and \*\*no vp\*\*/);
    expect(doc).toMatch(/\[1,1,1\]/);
    expect(doc).toMatch(/1 \+ 1 \+ 1 = 3/);
  });

  it('records the whole-stack sweep consequence and representative year', () => {
    expect(doc).toMatch(/whole losing stack leaves the board/);
    expect(doc).toMatch(/never swept or removed member by/);
    expect(doc).toMatch(
      /early-dying card riding a later-dying stack-mate therefore stays in play past its own death year/,
    );
  });

  it('records the balance considerations', () => {
    expect(doc).toMatch(/summed vp inflation/);
    expect(doc).toMatch(/ai stacking appetite/);
    expect(doc).toMatch(/15/);
    expect(doc).toMatch(/no-op suppression/);
  });
});

/**
 * Presentation copy for the spread timeline row, the relocated strength badge
 * and the tilted stack fan (RISE-0MVWVW3J8003QBCX AC3, AC4, AC5).
 *
 * The badge moved from the top-right corner — the edge a fanning neighbour
 * covers — to the top-left, and every card in a stack paints its own badge. Both
 * facts are player-facing promises, so the README, the in-game help and the two
 * design notes must state them, and the stale "covered member paints no badge"
 * wording must not creep back (a producer decision on 2026-11-03 resolved the
 * conflict with RISE-0MVSRUEZ0009O4QG in favour of showing each member's own
 * badge).
 */
describe('badge and stack-fan presentation copy (RISE-0MVWVW3J8003QBCX)', () => {
  it('describes the strength badge in the top-left corner, never the top-right', () => {
    const design = collapse(DESIGN_DOC);
    expect(design).toMatch(/circular badge in the top-left corner/);
    expect(design).not.toMatch(/top-right/);
  });

  it('states that every card in a stack keeps its own badge', () => {
    const stacking = collapse(STACKING_DESIGN_DOC);
    expect(stacking).toMatch(/every member of a board stack — the \*\*top card included\*\*/);
    expect(stacking).toMatch(/paints \*\*its own\*\* strength badge/);
    expect(stacking).not.toMatch(/covered member paints no badge/);

    expect(collapse(README)).toMatch(
      /every card in a stack — the top card included — shows its own strength/,
    );
    expect(collapse(helpSection('Stacking'))).toMatch(
      /every card in the stack — the top card included — shows its own strength/,
    );
  });
});

/**
 * The own-strength badge reversal (RISE-0MW122SOF006HFB7 AC2, AC4, AC8).
 *
 * The producer decided each card face states **that card's own** strength: no
 * face paints a summed stack total and the card-face `×N` count pill is gone.
 * The summed total stays a rules value, surfaced by the card tooltip and the
 * face-off panel — so every player-facing surface must stop promising a summed
 * badge and a count pill on a face, and must name where the total now lives.
 * These assertions pin the copy on all four surfaces so the old reading cannot
 * creep back.
 */
describe('own-strength card-face copy (RISE-0MW122SOF006HFB7)', () => {
  it('stops promising a summed badge and a count pill on the card face', () => {
    const surfaces = [
      ['README', collapse(README)],
      ['help', collapse(helpSection('Stacking'))],
      ['card-stacking design', collapse(STACKING_DESIGN_DOC)],
      ['spirit-strength design', collapse(DESIGN_DOC)],
    ] as const;
    for (const [surface, text] of surfaces) {
      // The exact promises the reversed presentation made about a card face.
      expect(text, `${surface} still promises a summed top-card badge`).not.toMatch(
        /top card (carries|shows) the stack's/,
      );
      expect(text, `${surface} still promises a pill below the badge`).not.toMatch(
        /pill sits directly below/,
      );
      expect(text, `${surface} still lets the pill carry the depth`).not.toMatch(
        /pill carries the depth/,
      );
      expect(text, `${surface} still names a stack-count pill`).not.toMatch(
        /stack-count pill/,
      );
      // …and each surface states the new reading: every card, top included.
      expect(text, `${surface} does not state that every card badges its own strength`).toMatch(
        /its own/i,
      );
    }
  });

  it('names the tooltip and the face-off panel as where the stack total lives', () => {
    // A removed surface is only safe when the player is told where the
    // information went (AC4).
    expect(collapse(README)).toMatch(/tooltip/);
    expect(collapse(README)).toMatch(/face-off panel/);
    expect(collapse(helpSection('Stacking'))).toMatch(/tooltip/);
    expect(collapse(helpSection('Stacking'))).toMatch(/face-off panel/);
    expect(collapse(STACKING_DESIGN_DOC)).toMatch(/stack total stays discoverable off the face/);
    expect(collapse(DESIGN_DOC)).toMatch(/card tooltip's stack summary and the face-off panel/);
  });
});

/**
 * The contested-stack exception (RISE-0MVXY28NQ007JTYV, documentation slice of
 * the contested-stack epic RISE-0MVWXDQ16003427T).
 *
 * A play into a **contested** slot need not form one contemporary stack with
 * itself: each card of the play must coexist with the opposing figure and the
 * placing side's own stack members, while the play's cards need not coexist
 * with each other. The exception is scoped to contested slots, symmetric across
 * the two sides, and it deliberately relaxes the "figures who could all have
 * been alive at the same time" invariant for a same-side stack. Every surface
 * that states the stacking rule must therefore state the exception and its
 * rationale, or the deliberate break reads as a bug — these assertions pin the
 * help, README and design-note copy so it cannot drift back (parent AC8).
 */
describe('the contested-stack exception is documented (RISE-0MVXY28NQ007JTYV)', () => {
  it('states the exception and its scope in the in-game help', () => {
    const stacking = helpSection('Stacking');
    // The exception is named and scoped to a contested (face-off) slot.
    expect(stacking).toMatch(/contested slot is the one exception/);
    expect(stacking).toMatch(/face-off/);
    // Each card still has to meet the occupant and the placing side's own stack.
    expect(stacking).toMatch(/opposing card/);
    expect(stacking).toMatch(/own stack/);
    // ... while the cards laid together need not meet each other.
    expect(stacking).toMatch(/need \*\*not\*\* overlap each other/);
    // The uncontested invariant survives and the rule is symmetric.
    expect(stacking).toMatch(/could all have been alive at the same time/);
    expect(stacking).toMatch(/applies to the adversary/);
    // Only the one eligible-age placeholder remains for the renderer.
    const placeholders = [
      ...renderedHelpSection('Stacking').matchAll(/\{\{(\w+)\}\}/g),
    ].map((match) => match[1]);
    expect(new Set(placeholders)).toEqual(new Set(['adultAgeMin']));
  });

  it('states the exception in the README core-loop stacking bullet', () => {
    const coreLoop = section('Core loop');
    expect(coreLoop).toMatch(/contested/);
    expect(coreLoop).toMatch(/opposing figure/);
    expect(coreLoop).toMatch(/need not overlap each other/);
  });

  it('states the exception, its scope and its symmetry in the README stacking section', () => {
    const stacking = section('Stacking and combined plays');
    expect(stacking).toMatch(/contested/);
    expect(stacking).toMatch(/face-off/);
    expect(stacking).toMatch(/play-internal pair/);
    expect(stacking).toMatch(/opposing figure/);
    expect(stacking).toMatch(/need not share one with each other/);
    expect(stacking).toMatch(/uncontested/);
    expect(stacking).toMatch(/symmetric/);
  });

  it('scopes the member-against-member gate in who may contest a slot', () => {
    const contest = section('Who may contest a slot');
    // The play-internal requirement is scoped to uncontested slots ...
    expect(contest).toMatch(/uncontested slot, every other card of the same play/);
    // ... and the contested case is stated rather than left implied.
    expect(contest).toMatch(/need not overlap each other/);
  });

  it('records the exception, its rationale and the surviving invariant in the design note', () => {
    const doc = collapse(STACKING_DESIGN_DOC);
    // The exception is named as a scope of the eligibility rule.
    expect(doc).toMatch(/contested-slot exception/);
    expect(doc).toMatch(/play-internal pair rule is relaxed/);
    expect(doc).toMatch(/need not share an adult year with each other/);
    expect(doc).toMatch(/every existing member of the placing side's own stack/);
    // The rationale explains why the invariant is deliberately broken here.
    expect(doc).toMatch(/why this exception exists/);
    expect(doc).toMatch(/face-off is already a contest between individuals/);
    // Uncontested stacks keep the invariant, and the rule is symmetric.
    expect(doc).toMatch(/uncontested/);
    expect(doc).toMatch(/could all have been alive at the same time/);
    expect(doc).toMatch(/symmetric/);
    // The worked case from the parent item is cited, so the copy stays concrete.
    expect(doc).toMatch(/thomas meagher/);
    expect(doc).toMatch(/anna parnell/);
  });
});

/**
 * The design note's worked examples against the delivered arithmetic.
 *
 * Each figure below is computed by the shipped `resolveBoardFaceOffs`, so the
 * committed copy is pinned to the resolver rather than to a hand-written
 * arithmetic (mirroring the support worked-example discipline).
 */
describe('card-stacking design-doc examples match the delivered arithmetic (RISE-0MVSRUGLB001KNO4)', () => {
  const doc = collapse(STACKING_DESIGN_DOC);

  it('[2,3] vs 3 → 5 vs 3, player wins 3 VP', () => {
    const board: LoopBoard = {
      cards: [
        boardCard('p-two', 'player', 4, 2, 1450, 1400, 0),
        boardCard('p-three', 'player', 4, 3, 1470, 1420, 1),
        boardCard('a-three', 'adversary', 4, 3, 1460, 1410, 0),
      ],
    };
    const battle = resolveBoardFaceOffs(board).faceOffs[0];
    expect(battle.playerTotal).toBe(5);
    expect(battle.adversaryTotal).toBe(3);
    expect(battle.playerVp).toBe(3);
    expect(doc).toMatch(/\[2,3\].*2 \+ 3 = 5/);
    expect(doc).toMatch(/player wins \*\*3 vp\*\*/);
  });

  it('[2,2] vs [3] → 4 vs 3, player wins 3 VP (no support, no +1)', () => {
    const board: LoopBoard = {
      cards: [
        boardCard('p-left', 'player', 0, 1, 1433, 1380, 0),
        boardCard('p-two-a', 'player', 1, 2, 1452, 1400, 0),
        boardCard('p-two-b', 'player', 1, 2, 1470, 1416, 1),
        boardCard('p-right', 'player', 2, 1, 1500, 1460, 0),
        boardCard('a-left', 'adversary', 0, 1, 1430, 1380, 0),
        boardCard('a-centre', 'adversary', 1, 3, 1450, 1420, 0),
        boardCard('a-right', 'adversary', 2, 1, 1480, 1440, 0),
      ],
    };
    const battle = resolveBoardFaceOffs(board).faceOffs.find(
      (candidate) => candidate.slotIndex === 1,
    )!;
    expect(battle.playerBaseStrength).toBe(4);
    expect(battle.adversaryBaseStrength).toBe(3);
    expect(battle.playerSupport.bonus).toBe(0);
    expect(battle.adversarySupport.bonus).toBe(0);
    expect(battle.playerTotal).toBe(4);
    expect(battle.adversaryTotal).toBe(3);
    expect(battle.playerVp).toBe(3);
    expect(doc).toMatch(/2 \+ 2 = 4/);
  });

  it('[2,2] unopposed → no battle and no VP, the stack stays whole', () => {
    const resolution = resolveBoardFaceOffs(buildStackedBoard([TWO_CARD_STACK]));
    expect(resolution.faceOffs).toEqual([]);
    expect(resolution.playerVpGained).toBe(0);
    expect(resolution.removedCardIds).toEqual([]);
    expect(doc).toMatch(/\[2,2\]`? unopposed/);
    expect(doc).toMatch(/no battle and \*\*no vp\*\*/);
  });

  it('[1,1,1] vs [4] → 3 vs 4, adversary scores 3 VP and removes all three', () => {
    const board: LoopBoard = {
      cards: [
        boardCard('deep-a', 'player', 2, 1, 1452, 1400, 0),
        boardCard('deep-b', 'player', 2, 1, 1470, 1410, 1),
        boardCard('deep-c', 'player', 2, 1, 1480, 1420, 2),
        boardCard('a-centre', 'adversary', 2, 4, 1470, 1420, 0),
        boardCard('a-left', 'adversary', 1, 1, 1430, 1380, 0),
        boardCard('a-right', 'adversary', 3, 1, 1500, 1460, 0),
      ],
    };
    const resolution = resolveBoardFaceOffs(board);
    const battle = resolution.faceOffs.find(
      (candidate) => candidate.slotIndex === 2,
    )!;
    expect(battle.playerBaseStrength).toBe(3);
    expect(battle.adversaryBaseStrength).toBe(4);
    expect(battle.playerTotal).toBe(3);
    expect(battle.adversaryTotal).toBe(4);
    expect(battle.winner).toBe('adversary');
    expect(battle.adversaryVp).toBe(3);
    expect(resolution.removedCardIds).toEqual(['deep-a', 'deep-b', 'deep-c']);
    expect(doc).toMatch(/1 \+ 1 \+ 1 = 3/);
    expect(doc).toMatch(/adversary wins \*\*3 vp\*\*/);
  });
});

/**
 * The accepted support retune — copy, evidence and envelope
 * (RISE-0MVRN6GR3007HYK4, the copy/evidence slice of RISE-0MVR5OPTK006V05H AC5).
 *
 * Every copy surface (in-game help, README, design doc, balance evidence
 * README) must state the delivered capped rule and the **tuned** evidence, and
 * every measured figure is read from the committed JSON twin rather than
 * hard-coded — so regenerating the sweep, or changing the cap, fails here until
 * the copy is refreshed with it.
 */
describe('the accepted support retune is documented and measured (RISE-0MVRN6GR3007HYK4)', () => {
  const TUNED_HEADING =
    'Accepted tune — pre-support → post-support → post-tune (same 250 seeds)';

  it('commits a clean 250-seed post-tune twin that meets the accepted envelope', () => {
    expect(TUNED_SWEEP.mechanic).toBe('progressiveFaceOff');
    expect(TUNED_SWEEP.seeds).toBe(250);
    expect(TUNED_SWEEP.baseCommit).toBe('59b83bb');
    // The envelope the decision record accepts: 50% ± 10% win rate, |spread| ≤ 1.
    expect(TUNED_SWEEP.outcomes.winRate).toBeGreaterThanOrEqual(
      ENVELOPE.minWinRate,
    );
    expect(TUNED_SWEEP.outcomes.winRate).toBeLessThanOrEqual(
      ENVELOPE.maxWinRate,
    );
    expect(
      Math.abs(
        TUNED_SWEEP.outcomes.averagePlayerVp -
          TUNED_SWEEP.outcomes.averageAdversaryVp,
      ),
    ).toBeLessThanOrEqual(ENVELOPE.maxVpSpread);
    // A clean sweep: no dead-end or illegal-transition evidence.
    expect(TUNED_SWEEP.deadEnds.maskedStallMatches).toBe(0);
    expect(TUNED_SWEEP.deadEnds.illegalTransitionSeeds).toEqual([]);
    expect(TUNED_SWEEP.cadence.endReasons['stuck']).toBe(0);
    expect(TUNED_SWEEP.cadence.endReasons['turn-cap']).toBe(0);
    expect(
      TUNED_SWEEP.cadence.endReasons['last-slot'] +
        TUNED_SWEEP.cadence.endReasons['deck-exhausted'],
    ).toBe(TUNED_SWEEP.seeds);
  });

  it('states the per-slot cap in the in-game help core loop and win/loss mentions', () => {
    // AC1: the supporting-actors section and the two loop mentions agree.
    for (const heading of ['How to Play', 'Win / Loss Conditions']) {
      expect(helpSection(heading)).toContain(SUPPORT_CAP_PHRASE);
      expect(helpSection(heading)).not.toContain(RETIRED_SUPPORT_CAP_PHRASE);
    }
  });

  it('links the tuned evidence and the decision record from the balance evidence README', () => {
    expect(BALANCE_README).toMatch(
      /rising-sweep-250-progressiveFaceOff-support-tuned/,
    );
    expect(BALANCE_README).toMatch(/support-bonus-retune-decision\.md/);
    // A regenerated comparison table carries all three generations and the
    // verdict, rather than only the pre/post pair.
    const tuned = sectionOf(BALANCE_README, TUNED_HEADING, 3);
    expect(tuned).toMatch(/pre-support/);
    expect(tuned).toMatch(/post-support/);
    expect(tuned).toMatch(/post-tune/);
    expect(tuned).toMatch(/0\.40–0\.60/);
    expect(tuned).toMatch(/≤ 1/);
  });

  it('quotes the post-tune comparison column from the committed JSON twin', () => {
    const tuned = sectionOf(BALANCE_README, TUNED_HEADING, 3);
    expect(tuned).toContain(TUNED_FIGURES.winsAndTies);
    expect(tuned).toContain(TUNED_FIGURES.winRate);
    expect(tuned).toContain(TUNED_FIGURES.vpSplit);
    expect(tuned).toContain(TUNED_FIGURES.vpSpread);
    expect(tuned).toContain(TUNED_FIGURES.immediateFaceOffs);
    expect(tuned).toContain(TUNED_FIGURES.timelineShifts);
    expect(tuned).toContain(TUNED_FIGURES.turns);
    expect(tuned).toContain(TUNED_FIGURES.endsSplit);
  });

  it('links the tuned evidence and the twin figures from the design doc', () => {
    const actors = sectionOf(
      DESIGN_DOC,
      'Supporting actors at face-offs (RISE-0MVLHZW7B003XEHV)',
      2,
    );
    expect(actors).toMatch(/rising-sweep-250-progressivefaceoff-support-tuned/i);
    expect(actors).toMatch(/support-bonus-retune-decision\.md/);
    expect(actors).toContain(TUNED_FIGURES.winRate);
    expect(actors).toContain(TUNED_FIGURES.vpSpread);
    expect(actors).toMatch(/0\.40–0\.60/);
    expect(actors).toMatch(/≤ 1/);
  });

  it('links the tuned evidence and the twin figures from the README support copy', () => {
    const actors = section('Supporting actors');
    expect(actors).toMatch(/rising-sweep-250-progressivefaceoff-support-tuned/);
    expect(actors).toMatch(/support-bonus-retune-decision\.md/);
    expect(actors).toContain(TUNED_FIGURES.winRate);
    expect(actors).toContain(TUNED_FIGURES.vpSpread);
    expect(actors).toMatch(/0\.40–0\.60/);
    expect(actors).toMatch(/≤ 1/);
  });

  it('records the capped constant and the accepted envelope in the decision record', () => {
    const decision = collapse(
      readFileSync(
        fileURLToPath(
          new URL(
            '../../docs/balance/support-bonus-retune-decision.md',
            import.meta.url,
          ),
        ),
        'utf-8',
      ),
    );
    // The rule the copy describes is the constant the code exports.
    expect(decision).toContain(
      `support_bonus_per_slot_cap = ${SUPPORT_BONUS_PER_SLOT_CAP}`,
    );
    expect(decision).toMatch(/rising-sweep-250-progressivefaceoff-support-tuned/);
    expect(decision).toMatch(/0\.40–0\.60/);
    expect(decision).toMatch(/≤ 1/);
    // The accepted verdict is recorded, not just the figures.
    expect(decision).toMatch(/envelope met/);
  });

  it('records the support-sweep ruleset decision and links it from the copy surfaces', () => {
    // The removal scope is a build-time ruleset, so the decision note records
    // the flag, its default and the parent-AC amendment (RISE-0MW0VQ6NL0017E5T).
    const note = collapse(
      readFileSync(
        fileURLToPath(
          new URL(
            '../../docs/balance/support-sweep-ruleset-decision.md',
            import.meta.url,
          ),
        ),
        'utf-8',
      ),
    );
    expect(note).toMatch(/support-sweep ruleset/);
    expect(note).toContain('vite_rising_face_off_support_sweep');
    expect(note).toMatch(/default\*\*: on|default: on/);
    expect(note).toMatch(/rise-0mvlhzw7b003xehv/i);
    expect(note).toMatch(/ac4/);
    // Every copy surface that states the rules claims links the note, so the
    // documentation and the recorded decision cannot drift apart.
    expect(BALANCE_README).toMatch(/support-sweep-ruleset-decision\.md/);
    expect(collapse(README)).toMatch(/support sweep/);
  });
});

/**
 * The coexistence discard grind: the re-baseline decision and its evidence
 * (RISE-0MVMX5GFK000AFFQ).
 *
 * The item was filed on a measured grind — under the symmetric coexistence gate
 * the committed 250-seed batch ended 211/250 by deck exhaustion with ~52
 * discards per side per match. The mitigation landed across four other items, so
 * the item closes through its second acceptance branch: **accept the new cadence
 * and re-baseline the targets**, recorded in
 * `docs/balance/coexistence-discard-cadence-decision.md`. This suite pins that
 * record to the committed 1,000-seed twin: the figures the docs quote are read
 * from the twin (never hard-coded), the retired `1916` clock end is asserted
 * absent, and the accepted bands the unit suite pins are stated in the record.
 */
describe('the coexistence discard re-baseline is documented and measured (RISE-0MVMX5GFK000AFFQ)', () => {
  const POST_COEXISTENCE_SWEEP = JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL(
          '../../docs/balance/rising-sweep-1000-post-coexistence/confirmed-clock-cadence.json',
          import.meta.url,
        ),
      ),
      'utf-8',
    ),
  ) as {
    baseCommit: string;
    mechanic: string;
    seeds: number;
    turns: { average: number };
    outcomes: { playerWins: number; ties: number; winRate: number };
    cadence: {
      lastSlotMatches: number;
      deckExhaustedMatches: number;
      endReasons: Record<string, number>;
    };
    deadEnds: {
      maskedStallMatches: number;
      maskedStallTurns: number;
      illegalTransitionSeeds: readonly string[];
      discards: { player: number; adversary: number };
      discardSeeds: readonly string[];
    };
  };

  const DECISION_DOC = readFileSync(
    fileURLToPath(
      new URL('../../docs/balance/coexistence-discard-cadence-decision.md', import.meta.url),
    ),
    'utf-8',
  );

  const SHARED_TIMELINE_DECISION = readFileSync(
    fileURLToPath(
      new URL('../../docs/balance/shared-timeline-cadence-decision.md', import.meta.url),
    ),
    'utf-8',
  );

  it('commits a clean 1,000-seed post-coexistence twin on the shipping tree', () => {
    expect(POST_COEXISTENCE_SWEEP.mechanic).toBe('progressiveFaceOff');
    expect(POST_COEXISTENCE_SWEEP.seeds).toBe(1000);
    // The sweep is clean: every match ends on a rule-driven end, no stall.
    for (const reason of ['masked-stall', 'stuck', 'turn-cap'] as const) {
      expect(POST_COEXISTENCE_SWEEP.cadence.endReasons[reason], reason).toBe(0);
    }
    expect(POST_COEXISTENCE_SWEEP.deadEnds.maskedStallMatches).toBe(0);
    expect(POST_COEXISTENCE_SWEEP.deadEnds.maskedStallTurns).toBe(0);
    expect(POST_COEXISTENCE_SWEEP.deadEnds.illegalTransitionSeeds).toEqual([]);
    expect(
      POST_COEXISTENCE_SWEEP.cadence.lastSlotMatches +
        POST_COEXISTENCE_SWEEP.cadence.deckExhaustedMatches,
    ).toBe(POST_COEXISTENCE_SWEEP.seeds);
    // ...and the discard is still exercised, so the figures are not vacuous.
    expect(POST_COEXISTENCE_SWEEP.deadEnds.discardSeeds.length).toBeGreaterThan(0);
    expect(POST_COEXISTENCE_SWEEP.deadEnds.discards.player).toBeGreaterThan(0);
    expect(POST_COEXISTENCE_SWEEP.deadEnds.discards.adversary).toBeGreaterThan(0);
  });

  it('records the accepted re-baseline: last-slot ends with a small exhaustion tail', () => {
    // The re-baselined cadence is last-slot-first with a small tail — the
    // inverse of the observation this item recorded (211/250 deck-exhausted).
    expect(
      POST_COEXISTENCE_SWEEP.cadence.lastSlotMatches / POST_COEXISTENCE_SWEEP.seeds,
    ).toBeGreaterThanOrEqual(0.9);
    expect(
      POST_COEXISTENCE_SWEEP.cadence.deckExhaustedMatches / POST_COEXISTENCE_SWEEP.seeds,
    ).toBeLessThanOrEqual(0.1);
  });

  it('quotes the committed twin figures from the decision record', () => {
    const record = collapse(DECISION_DOC);
    const seeds = POST_COEXISTENCE_SWEEP.seeds;
    const lastSlot = POST_COEXISTENCE_SWEEP.cadence.lastSlotMatches;
    const exhausted = POST_COEXISTENCE_SWEEP.cadence.deckExhaustedMatches;
    const share = ((exhausted / seeds) * 100).toFixed(1);
    // End mix, as the docs state it.
    expect(record).toContain(`${lastSlot} (${((lastSlot / seeds) * 100).toFixed(1)}%)`);
    expect(record).toContain(`${exhausted} (${share}%)`);
    // Discards per match, to two decimals.
    expect(record).toContain(
      (POST_COEXISTENCE_SWEEP.deadEnds.discards.player / seeds).toFixed(2),
    );
    expect(record).toContain(
      (POST_COEXISTENCE_SWEEP.deadEnds.discards.adversary / seeds).toFixed(2),
    );
    // Pacing and outcomes.
    expect(record).toContain(POST_COEXISTENCE_SWEEP.turns.average.toFixed(2));
    expect(record).toContain(
      `${POST_COEXISTENCE_SWEEP.outcomes.playerWins} / ${POST_COEXISTENCE_SWEEP.outcomes.ties}`,
    );
    // The observation that opened the item is recorded for comparison.
    expect(record).toMatch(/211\/250/);
    expect(record).toMatch(/13,000 discards/);
  });

  it('names the mitigation chain, the accepted bands and the evidence', () => {
    const record = collapse(DECISION_DOC);
    // Every item in the mitigation chain is traceable from the record.
    for (const id of [
      'rise-0mvljdz3h008g5vy', // the discard escape that replaced the pass
      'rise-0mvrzkakn002sfwm', // the clock-mechanic removal (retires the 1916 end)
      'rise-0mvrn69vd006hxyf', // the +2 support cap
      'rise-0mvuwcamf006kgwh', // the adversary stacking fix
      'rise-0mvp7w0zz000pm3i', // the shared-timeline re-baseline decision
    ]) {
      expect(record).toMatch(new RegExp(id));
    }
    // The accepted bands the unit suite pins are stated here.
    expect(record).toMatch(/≥ 90%/);
    expect(record).toMatch(/≤ 10%/);
    expect(record).toMatch(/≤ 8/);
    expect(record).toMatch(/≤ 60/);
    // ...and the committed evidence is linked.
    expect(DECISION_DOC).toMatch(/rising-sweep-1000-post-coexistence/);
    expect(DECISION_DOC).toMatch(
      /rising-sweep-250-progressiveFaceOff-support-tuned/,
    );
  });

  it('links the decision and the sweep from the balance evidence README, and closes the shared-timeline note', () => {
    expect(BALANCE_README).toMatch(/coexistence-discard-cadence-decision\.md/);
    expect(BALANCE_README).toMatch(/rising-sweep-1000-post-coexistence/);
    const section = sectionOf(
      BALANCE_README,
      'Coexistence discard grind — resolved and re-baselined (RISE-0MVMX5GFK000AFFQ)',
      2,
    );
    expect(section).toMatch(/975\/1,000/);
    expect(section).toMatch(/25\/1,000/);
    expect(section).toMatch(/3\.07 \/ 3\.12/);
    // The shared-timeline decision's "open coexistence drift" pointer is closed
    // with a resolution note pointing at this record.
    const shared = collapse(SHARED_TIMELINE_DECISION);
    expect(shared).toMatch(/resolved 2026-10-30/);
    expect(shared).toMatch(/coexistence-discard-cadence-decision\.md/);
  });
});

/**
 * The drawn-duel tie rule across the maintained documentation set
 * (RISE-0MVRMIGXS0073HDX, the docs slice of RISE-0MVPAGZP0003EKZU).
 *
 * An exact-strength face-off is a **mutual destruction** — both cards leave the
 * board and neither side scores — while a level **match-level** victory-point
 * standing is still a player win
 * (decision D2). The README, the in-game help, the balance note and the
 * changelog must all say the same thing, so a reader can never mistake the
 * drawn duel for the match-level tie, and the balance note must quote the
 * committed sweep rather than an invented figure.
 */
describe('the face-off tie rule is documented consistently (RISE-0MVRMIGXS0073HDX)', () => {
  const TIE_NOTE = readFileSync(
    fileURLToPath(
      new URL('../../docs/balance/tie-neutral-disposal-decision.md', import.meta.url),
    ),
    'utf-8',
  );

  const CHANGELOG = readFileSync(
    fileURLToPath(new URL('../../CHANGELOG.md', import.meta.url)),
    'utf-8',
  );

  /** The committed JSON twin of the tie-neutral 1,000-seed sweep (F6). */
  const TIE_SWEEP = JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL(
          '../../docs/balance/rising-sweep-1000-progressiveFaceOff-tie-neutral.json',
          import.meta.url,
        ),
      ),
      'utf-8',
    ),
  ) as {
    baseCommit: string;
    seeds: number;
    mechanic: string;
    slotZeroContest: { weight: number };
    outcomes: { playerWins: number; ties: number; winRate: number };
    tieMetrics: {
      resolvedFaceOffs: number;
      faceOffTies: number;
      faceOffTieRate: number;
      slotZeroTies: number;
      matchTies: number;
    };
  };

  /** A README section body with the markdown emphasis markers removed. */
  function plainSection(heading: string): string {
    return section(heading).replace(/[*`]/g, '');
  }

  it('states the mutual destruction in the README core loop', () => {
    const coreLoop = plainSection('Core loop');
    expect(coreLoop).toMatch(/exact tie is a mutual destruction/);
    // The core loop speaks of stacks (the whole stack leaves), the mechanic
    // sections of cards; both must state the two-sided removal.
    expect(coreLoop).toMatch(/both (cards|stacks) leave the board/);
    expect(coreLoop).toMatch(/neither side scores/);
    // The rule is not only a face-off note: it is contrast-free of any claim
    // that a drawn duel is won by the player.
    expect(coreLoop).not.toContain('tie is a player win');
  });

  it('states the mutual destruction in the README progression mechanics', () => {
    const mechanics = plainSection('Progression mechanics');
    expect(mechanics).toMatch(/exact tie is a mutual destruction/);
    expect(mechanics).toMatch(/both cards leave the board/);
    expect(mechanics).toMatch(/neither side scores/);
    // The slot-0 tie is stated explicitly: no both-card VP, both cards clear.
    expect(mechanics).toMatch(/slot 0 tie[^.]*no victory points|tie at slot 0[^.]*no/);
  });

  it('keeps the match-level VP tie as a separate, labelled rule (D2)', () => {
    const victory = plainSection('Victory and defeat');
    // A level VP standing still wins for the player...
    expect(victory).toMatch(/level victory-point standing[^.]*player win/);
    // ...and it is named as the match-level rule, distinct from a drawn duel.
    expect(victory).toMatch(/match-level/);
    expect(victory).toMatch(/distinct from|different rule|not a drawn duel/);
    // The retired "a tie is a player win" claim is gone from every README
    // section, so no face-off context can inherit it.
    expect(README).not.toContain('tie is a player win');
  });

  it('records the rule change and the expected balance effect in the CHANGELOG', () => {
    // The entry sits ahead of the last released section and is unmissable.
    const index = CHANGELOG.indexOf('## Unreleased');
    expect(index).toBeGreaterThan(-1);
    expect(index).toBeLessThan(CHANGELOG.indexOf('## v0.1.22'));
    const unreleased = collapse(
      CHANGELOG.slice(index, CHANGELOG.indexOf('\n## ', index + 1)),
    );
    // The rule change: a drawn duel destroys both cards and scores nothing.
    expect(unreleased).toMatch(/drawn face-off|drawn duel|exact tie/);
    expect(unreleased).toMatch(/both cards/);
    expect(unreleased).toMatch(/scores nothing|neither side scores/);
    // The balance note and the fresh sweep are both linked.
    expect(CHANGELOG.slice(index)).toMatch(/tie-neutral-disposal-decision\.md/);
    expect(CHANGELOG.slice(index)).toMatch(/rising-sweep-1000-progressiveFaceOff-tie-neutral/);
  });

  it('carries the balance note with the measured effect and the sweep link', () => {
    const note = collapse(TIE_NOTE).replace(/[*`]/g, '');
    // Board thinning and fewer player-favoured stalemates: the expected effect.
    expect(note).toMatch(/board thinning|thins the board|thinner board/);
    expect(note).toMatch(/player-favoured stalemates|stalemate/);
    // The decision it records, with the D2 boundary restated.
    expect(note).toMatch(/mutual destruction/);
    expect(note).toMatch(/level victory-point standing[^.]*player win/);
    expect(note).toMatch(/d2/);
    // The fresh sweep is linked, and its figures are the committed twin's.
    expect(TIE_NOTE).toMatch(/rising-sweep-1000-progressiveFaceOff-tie-neutral\.md/);
    const seeds = TIE_SWEEP.seeds;
    expect(TIE_NOTE).toContain(seeds.toLocaleString('en-GB'));
    expect(note).toContain(
      `${TIE_SWEEP.tieMetrics.faceOffTies} of ${TIE_SWEEP.tieMetrics.resolvedFaceOffs}`,
    );
    expect(note).toContain(
      `${(TIE_SWEEP.tieMetrics.faceOffTieRate * 100).toFixed(1)}%`,
    );
    expect(note).toContain(`${TIE_SWEEP.tieMetrics.slotZeroTies}`);
    // The slot-0 weight it re-derives is quoted, not assumed.
    expect(note).toContain(`w = ${TIE_SWEEP.slotZeroContest.weight}`);
    expect(TIE_SWEEP.mechanic).toBe('progressiveFaceOff');
  });
});

/**
 * The attrition documentation pass (parent RISE-0MVWWBT8Y009FMZ6, docs slice
 * RISE-0MVXY8LN2001657F — parent AC9).
 *
 * The attrition ruleset ships **on** by default, so the docs must split the
 * flag-off aftermath (the legacy game: the whole losing stack leaves and the
 * winner is untouched) from the flag-on one (the default: the winner absorbs
 * the loser's summed base strength, weakest first, and a slot-0 winner that
 * survives holds the slot at its reduced strength) and must never state the
 * unconditional claim that the victor is always untouched. The copy is the
 * deliverable, so these assertions read the committed documents by section and
 * pin the figures to the delivered resolver rather than to an invented example.
 */
describe('attrition documentation (RISE-0MVXY8LN2001657F)', () => {
  /**
   * Collapse the prose wrapping, drop JSDoc/emphasis markers and lowercase.
   *
   * Markers are stripped before the final whitespace collapse because a JSDoc
   * line prefix (` * `) would otherwise leave a double space behind.
   */
  const plain = (text: string): string =>
    collapse(text.replace(/[*`]/g, ''));

  /** The README's build-time configuration section, as plain prose. */
  const buildConfig = (): string => plain(section('Build-time gameplay configuration'));

  /** The card-stacking design note, as plain prose. */
  const stackingDoc = (): string => plain(STACKING_DESIGN_DOC);

  /** The spirit-strength design note, as plain prose. */
  const strengthDoc = (): string => plain(DESIGN_DOC);

  /** The balance README, as plain prose. */
  const balanceReadme = (): string => plain(BALANCE_README);

  /** The two worked-example boards, declared exactly as the docs state them. */
  const EXAMPLE_ONE: readonly AttritionStack[] = [
    {
      side: 'player',
      slotIndex: 2,
      members: [
        { cardId: 'strength-3-spirit', strength: 3, birthYear: 1400, deathYear: 1450 },
      ],
    },
    {
      side: 'adversary',
      slotIndex: 2,
      members: [
        { cardId: 'strength-2-adversary', strength: 2, birthYear: 1420, deathYear: 1470 },
      ],
    },
  ];

  const EXAMPLE_TWO: readonly AttritionStack[] = [
    {
      side: 'player',
      slotIndex: 2,
      members: [
        { cardId: 'strength-3-spirit', strength: 3, birthYear: 1400, deathYear: 1450 },
      ],
    },
    {
      side: 'adversary',
      slotIndex: 2,
      members: [
        { cardId: 'adversary-three', strength: 3, birthYear: 1400, deathYear: 1450 },
        { cardId: 'adversary-two', strength: 2, birthYear: 1420, deathYear: 1470 },
      ],
    },
  ];

  /** The single won face-off of a one-slot board, resolved under the flag. */
  function wonFaceOff(stacks: readonly AttritionStack[]) {
    const resolution = resolveBoardFaceOffs(buildAttritionBoard(stacks), {
      attrition: true,
    });
    expect(resolution.faceOffs).toHaveLength(1);
    return { resolution, faceOff: resolution.faceOffs[0]! };
  }

  it('names the flag, its default, its values and its fallback in the README', () => {
    const config = buildConfig();

    expect(config).toContain(FACE_OFF_ATTRITION_ENV_VAR.toLowerCase());
    // The resolver's default is on, and the copy must state it.
    expect(DEFAULT_FACE_OFF_ATTRITION).toBe(true);
    expect(config).toMatch(/on\s+by default/);
    // Accepted values and the fallback diagnostic, exactly as the parser
    // behaves (trimmed, case-insensitive; anything else is on with one
    // diagnostic and never throws).
    expect(config).toMatch(/accepted values are true and false/);
    expect(config).toMatch(/trimmed, case-insensitive/);
    expect(config).toMatch(/unset, blank\s+and anything else resolve to on/);
    expect(config).toMatch(/one diagnostic/);
    expect(config).toMatch(/never throw/);
    expect(config).toContain('src/therisingattrition.ts');
  });

  it('states that the flag is orthogonal to the mechanic and composes with both', () => {
    const config = buildConfig();

    expect(config).toContain(PROGRESSION_MECHANIC_ENV_VAR.toLowerCase());
    expect(config).toMatch(/orthogonal/);
    expect(config).toMatch(/composes with both/);
    for (const mechanic of PROGRESSION_MECHANICS) {
      expect(config).toContain(mechanic.toLowerCase());
    }
    // The unchanged parts are named, so the copy scopes the flag to the
    // aftermath rather than implying a different comparison or scoring rule.
    expect(config).toMatch(/only\s+the winner's aftermath and the slot-0\s+surviving-winner rule differ/);
    // A Settings/UI toggle is out of scope for the ruleset; the copy says so.
    expect(config).toMatch(/no settings panel\s+entry/);
    expect(config).not.toMatch(/settings toggle|toggle in settings/);
  });

  it('states the three aftermath rules and the seeded tie-break', () => {
    const config = buildConfig();

    expect(config).toMatch(/weakest first, removed at zero/);
    expect(config).toMatch(/weakest member upward/);
    expect(config).toMatch(/equal strengths are a seeded tie-break/);
    expect(config).toMatch(/same seeds\s+replay the same tie-break/);
    expect(config).toMatch(/nothing reads\s+math\.random/);
    // A wipe's cost is composed with the loser ruleset (RISE-0MW7VGD1X0024R2X):
    // under loser attenuation the losing side is reduced; only the legacy path
    // is an unconditional mutual destruction.
    expect(config).toMatch(/wiped winner/);
    expect(config).toMatch(/losing side is attenuated/);
    expect(config).toMatch(
      /with loser attenuation off \(the legacy ruleset\) a wipe is a mutual destruction/i,
    );
    expect(config).toMatch(/both stacks leave the board and neither side scores/i);
    expect(config).toMatch(/wipedslots/);
  });

  it('quotes worked examples that match the delivered resolver', () => {
    const first = wonFaceOff(EXAMPLE_ONE);
    expect(first.faceOff.outcome).toBe('player');
    expect(first.faceOff.attrition).toMatchObject({
      damage: 2,
      winner: 'player',
      wiped: false,
      absorbed: [{ cardId: 'strength-3-spirit', strengthBefore: 3, strengthAfter: 1 }],
    });

    const second = wonFaceOff(EXAMPLE_TWO);
    expect(second.faceOff.outcome).toBe('adversary');
    expect(second.faceOff.attrition?.damage).toBe(3);
    expect(second.faceOff.attrition?.wiped).toBe(false);
    expect(second.faceOff.attrition?.absorbed).toMatchObject([
      { cardId: 'adversary-two', strengthBefore: 2, strengthAfter: 0, removed: true },
      { cardId: 'adversary-three', strengthBefore: 3, strengthAfter: 2, removed: false },
    ]);

    // The README's table states those two outcomes verbatim.
    const config = buildConfig();
    expect(config).toMatch(/spirit 3 vs adversary 2/);
    expect(config).toMatch(/reduced from 3 to 1/);
    expect(config).toMatch(/adversary 3 \+ 2 vs spirit 3/);
    expect(config).toMatch(/strength-2 member is removed/);
    expect(config).toMatch(/strength-3 member becomes 2/);
  });

  it('splits the card-stacking arithmetic into flag-off and flag-on aftermaths', () => {
    const doc = stackingDoc();

    expect(doc).toMatch(/attrition aftermath \(build-time flag\)/);
    expect(doc).toMatch(/flag off \(vite_rising_face_off_attrition=false\)/);
    expect(doc).toMatch(/winning stack stays in play at full strength/);
    expect(doc).toMatch(/flag on \(the shipped default\)/);
    expect(doc).toMatch(/absorbs damage equal to the losing stack's summed base strength/);
    // The unchanged comparison and sweep rules survive the flag-on sentence.
    expect(doc).toMatch(/whole losing stack leaves the board/);
    expect(doc).toMatch(/exact-strength tie/);
    // The doc's own worked examples match the resolver's absorption order.
    expect(doc).toMatch(/the spirit wins and is reduced from 3 to 1/);
    expect(doc).toMatch(/the strength-2 member is removed and the strength-3 member becomes 2/);
  });

  it('states the surviving-winner slot-0 rule in the help text and both docs', () => {
    // RISE-0MW6MIT3K006ODLN: a slot-0 winner that survives attrition keeps
    // slot 0 at its reduced strength; only the losing stack leaves and the
    // timeline does not shift.
    const helpAttrition = collapse(
      (THERISING_HELP_SECTIONS.find((section) => section.heading === 'Face-off Attrition')?.body ?? '')
        .replace(/[*`]/g, ''),
    ).toLowerCase();
    expect(helpAttrition).toMatch(/slot-0 winner that survives holds the slot/);
    expect(helpAttrition).toMatch(/only the losing stack leaves/);
    expect(helpAttrition).toMatch(/does not shift/);

    const config = buildConfig();
    expect(config).toMatch(/slot-0 winner that survives holds the slot/);
    expect(config).toMatch(/only the losing stack leaves/);
    expect(config).toMatch(/does not\s+shift/);

    const doc = stackingDoc();
    expect(doc).toMatch(/slot-0 winner that attrition leaves alive/);
    expect(doc).toMatch(/only the losing stack leaves/);
  });

  it('no longer claims the victor is always untouched', () => {
    // The stale conditional claim the item targets: the winner is never
    // damaged. It must be gone from every documentation surface.
    for (const [name, text] of [
      ['README', plain(README)],
      ['card-stacking design', stackingDoc()],
      ['spirit-strength design', strengthDoc()],
      ['balance README', balanceReadme()],
    ] as const) {
      expect(text, name).not.toMatch(/winner is (always )?untouched/);
      expect(text, name).not.toMatch(/victor is (always )?unaffected/);
      expect(text, name).not.toMatch(/winning stack (is|stays) untouched/);
    }
  });

  it('notes the attrition ruleset effect on the 1–3 scale without re-tuning it', () => {
    const doc = strengthDoc();

    expect(doc).toMatch(/attrition and the 1–3 scale \(build-time ruleset\)/);
    expect(doc).toContain(FACE_OFF_ATTRITION_ENV_VAR.toLowerCase());
    expect(doc).toMatch(/ability to absorb a win/);
    expect(doc).toMatch(/strength-1 or strength-2 member is usually consumed outright/);
    expect(doc).toMatch(/authored strengths.{0,80}unchanged/);
    expect(doc).toMatch(/out of scope/);
    expect(doc).toMatch(/flag-off build plays exactly the\n?\s*scale/);
    expect(doc).toMatch(/separate, measured/);
  });

  it('explains the sweep ruleset selection and pins the flag-off baseline', () => {
    const doc = balanceReadme();

    expect(doc).toMatch(/ruleset selection \(attrition build flag\)/);
    expect(doc).toContain(FACE_OFF_ATTRITION_ENV_VAR.toLowerCase());
    // Selection is the build variable, never a per-run flag.
    expect(doc).toMatch(/there is no --ruleset\n?\s*flag/);
    expect(doc).toMatch(/flag-off output is the existing baseline/);
    expect(doc).toMatch(/every committed sweep in this\n?\s*directory was measured with the flag off/);
    expect(doc).toMatch(/none of their figures change/);
    // The flag-on procedure and its composability are stated.
    expect(doc).toMatch(/vite_rising_face_off_attrition=true/);
    expect(doc).toMatch(/--write docs\/balance\/rising-sweep-250-attrition/);
    expect(doc).toMatch(/compose/);
    expect(doc).toContain(PROGRESSION_MECHANIC_ENV_VAR.toLowerCase());
    // The metadata gap is stated honestly rather than claimed away.
    expect(doc).toMatch(/does not yet echo the attrition flag/);
  });

  it('records the committed flag-on sweep and the retired flag-off parity pin', () => {
    // RISE-0MVXY8MJB002LFJ8: the verification child commits the comparable
    // flag-on sweep and names the baseline its parity test re-measured, so a
    // reader can check both figures against the tree.
    // RISE-0MW4XICXH006AEVS retired that field-for-field pin: a seeded sweep's
    // measured payload only reproduces while the adversary policy is frozen, so
    // the README must state the removal and name the report script as the
    // evidence surface rather than describe a parity assertion that is gone.
    const readme = collapse(BALANCE_README);
    expect(readme).toMatch(/rising-sweep-250-attrition/);
    expect(readme).toMatch(/rising-sweep-250-progressivefaceoff-unplayable-discard/);
    expect(readme).toMatch(/rising-sweep-250-progressivefaceoff-first-occupied-shift/);
    expect(readme).toMatch(/field for field/);
    // The retirement is named, and the recorded evidence still has a producer.
    expect(readme).toMatch(/removed \(rise-0mw4xicxh006aevs\)/);
    expect(readme).toMatch(/scripts\/rising-cadence-report\.ts/);
    // The older twin is explicitly labelled history rather than a description
    // of today's build, and it is never named as the parity target.
    expect(readme).toMatch(/rising-sweep-1000-progressivefaceoff-tie-neutral/);
    expect(readme).toMatch(/not the parity target/);
  });
});

/**
 * The timeline-victory documentation pass (parent RISE-0MW12YSRB007979Y, docs
 * slice RISE-0MW2AYXJZ005NT97 — AC1 and AC2).
 *
 * The second win condition ships **on** by default behind
 * `VITE_RISING_TIMELINE_VICTORY`, so every documentation surface must describe
 * it consistently: the README's build-time configuration table and prose, the
 * `env.d.ts` declaration, the module docblocks and the end-of-match dialog
 * record. The copy is the deliverable, so these assertions read the committed
 * documents by section and pin the flag's default to the resolver rather than
 * to an invented example.
 */
describe('timeline-victory documentation (RISE-0MW2AYXJZ005NT97)', () => {
  /**
   * Collapse the prose wrapping, drop JSDoc/emphasis markers and lowercase.
   *
   * Markers are stripped before the final whitespace collapse because a JSDoc
   * line prefix (` * `) would otherwise leave a double space behind.
   */
  const plain = (text: string): string =>
    collapse(text.replace(/[*`]/g, ''));

  /** The README's build-time configuration section, as plain prose. */
  const buildConfig = (): string => plain(section('Build-time gameplay configuration'));

  /** The README's victory section, as plain prose. */
  const victoryAndDefeat = (): string => plain(section('Victory and defeat'));

  /** The README's end-of-match dialog section, as plain prose. */
  const endOfMatchDialogSection = (): string => plain(section('End-of-match dialog'));

  /** The end-of-match dialog design record, as plain prose. */
  const dialogDoc = (): string =>
    plain(
      readFileSync(
        fileURLToPath(new URL('../../docs/end-of-match-dialog.md', import.meta.url)),
        'utf-8',
      ),
    );

  /** The committed env declaration, as plain prose. */
  const envDeclaration = (): string =>
    plain(readFileSync(fileURLToPath(new URL('../../env.d.ts', import.meta.url)), 'utf-8'));

  it('names the flag, its on default, its values and its fallback in the README', () => {
    const config = buildConfig();

    expect(config).toContain(TIMELINE_VICTORY_ENV_VAR.toLowerCase());
    // The resolver's default is on, and the copy must not word it as opt-in.
    expect(DEFAULT_TIMELINE_VICTORY).toBe(true);
    expect(config).toMatch(/on by default/);
    // Accepted values and the fallback diagnostic, exactly as the parser
    // behaves (trimmed, case-insensitive; anything else resolves to on with one
    // diagnostic and never throws).
    expect(config).toMatch(/accepted values are true and false/);
    expect(config).toMatch(/trimmed, case-insensitive/);
    expect(config).toMatch(/unset, blank\s+and anything else resolve to on/);
    expect(config).toMatch(/one diagnostic/);
    expect(config).toMatch(/never throw/);
    expect(config).toContain('src/therisingtimelinevictory.ts');
    // A Settings/UI toggle is out of scope for the ruleset; the copy says so.
    expect(config).toMatch(/no settings panel\s+entry/);
    expect(config).not.toMatch(/settings toggle|toggle in settings/);
  });

  it('describes the second win condition and that the wall ends the match', () => {
    const config = buildConfig();

    expect(config).toMatch(/at least one of its own characters in every slot/);
    expect(config).toMatch(/regardless of the victory-point balance/);
    // The wall is an end trigger (Q2=A): a single side completing it ends the
    // match immediately; immobility is the other end.
    expect(config).toMatch(/ends the match immediately/);
    expect(config).toMatch(/immobility end/);
    // An opposing character in a slot does not break control.
    expect(config).toMatch(/opposing character in a slot does not break control/);
  });

  it('never claims the wall waits for the immobility end (Q2=B superseded)', () => {
    const config = buildConfig();
    const victory = victoryAndDefeat();
    const resolvedTable = plain(sectionOf(README, 'Project layout', 2));
    const helpWinning = helpSection('Win / Loss Conditions');
    const helpTestPlan = helpSection('Test Plan');

    // The wall is an end trigger now: no surface may claim the second win
    // condition is "decided once the match has ended on immobility" or that
    // full timeline control "never ends a match early" (the Q2=B answer,
    // superseded 2026-11-12 by RISE-0MW7V58ZP0058NMI's Q2=A reversal).
    expect(config).not.toMatch(/decided once the match has ended on immobility/);
    expect(victory).not.toMatch(/decided once the match has ended on immobility/);
    expect(victory).not.toMatch(/never ends a match early/);
    expect(resolvedTable).not.toMatch(/decided once the match has ended on immobility/);
    // The in-game copy must not claim the match ends only on immobility, that
    // the wall waits for the immobility end, or that it never ends a match
    // (the Win/Loss opening and Test Plan step 10 carry the stale claims).
    expect(helpWinning).not.toMatch(/ends only when a side can make no legal/);
    expect(helpTestPlan).not.toMatch(/never ended early/);
    expect(helpTestPlan).not.toMatch(/let the match end on immobility/);
  });

  it('states the both/neither fallback, the level-VP rule and the decision reason', () => {
    const config = buildConfig();

    expect(config).toMatch(/both sides control the timeline, or neither does/);
    expect(config).toMatch(/canonical victory-point rule decides/);
    expect(config).toMatch(/level standing is a player win/);
    // The reason every consumer surface reads is named.
    expect(config).toContain('timeline-control');
    expect(config).toContain('decidedby');
    // A flag-off build is unchanged, pinned by regression tests.
    expect(config).toMatch(/byte-identical to today's game/);
  });

  it('states the second win condition in the README victory section', () => {
    const victory = victoryAndDefeat();

    expect(victory).toContain(TIMELINE_VICTORY_ENV_VAR.toLowerCase());
    expect(victory).toMatch(/at least one of its own characters in every slot/);
    expect(victory).toMatch(/ends the match/);
    expect(victory).toMatch(/level victory-point standing[^.]*player win/);
  });

  it('records the timeline-control copy in the end-of-match dialog docs', () => {
    const dialog = dialogDoc();
    const readmeDialog = endOfMatchDialogSection();

    // Both records must agree that the copy names the deciding rule.
    expect(readmeDialog).toContain('timeline-control');
    expect(readmeDialog).toMatch(/names the side holding every slot/);
    expect(dialog).toContain('timeline-control');
    expect(dialog).toMatch(/names the side holding every slot/);
    // The victory-point branch names the immobility end.
    expect(dialog).toMatch(/immobility/);
    // The wall is an end trigger, never a passive decider.
    expect(dialog).toMatch(/end trigger|ends the match/);
    expect(dialog).toMatch(/risingendstatecopy/);
  });

  it('declares the flag, its on default and its single read point in env.d.ts', () => {
    const env = envDeclaration();

    expect(env).toContain(TIMELINE_VICTORY_ENV_VAR.toLowerCase());
    // The declaration states the default the resolver applies.
    expect(env).toMatch(/unset, blank or\s+unrecognised value — enables/);
    expect(env).toContain('src/therisingtimelinevictory.ts');
    expect(env).toMatch(/never\s+parse this variable anywhere else/);
  });

  it('documents the second win condition in the help copy too', () => {
    const body = helpSection('Timeline Victory');

    // The rendered status is authored behind the camelCase placeholder.
    expect(renderedHelpSection('Timeline Victory')).toContain('{{timelineVictory}}');
    expect(body).toContain(TIMELINE_VICTORY_ENV_VAR.toLowerCase());
    expect(body).toMatch(/at least one of its own characters in every slot/);
    expect(body).toMatch(/wall ends the match/);
  });

  it('never words the retired last-slot end in the module docblocks', () => {
    const stateModule = plain(
      readFileSync(
        fileURLToPath(new URL('../../src/TheRisingState.ts', import.meta.url)),
        'utf-8',
      ),
    );
    const transcriptModule = plain(
      readFileSync(
        fileURLToPath(new URL('../../src/TheRisingTranscript.ts', import.meta.url)),
        'utf-8',
      ),
    );
    const turnController = plain(
      readFileSync(
        fileURLToPath(new URL('../../src/scenes/TheRisingTurnController.ts', import.meta.url)),
        'utf-8',
      ),
    );
    const sceneModule = plain(
      readFileSync(
        fileURLToPath(new URL('../../src/scenes/TheRisingScene.ts', import.meta.url)),
        'utf-8',
      ),
    );
    const rulesModule = plain(
      readFileSync(
        fileURLToPath(new URL('../../src/TheRisingRules.ts', import.meta.url)),
        'utf-8',
      ),
    );

    // No docblock may describe the endpoint as the retired last-slot end, and
    // the module doc may not resurrect the superseded Q2=B claim that full
    // timeline control "never ends a match early".
    expect(stateModule).not.toMatch(/one side holds the last slot/);
    expect(transcriptModule).not.toMatch(/held the last slot/);
    expect(turnController).not.toMatch(/holds the last slot/);
    expect(sceneModule).not.toMatch(/carry the last slot/);
    expect(rulesModule).not.toMatch(/full timeline control never ends a match early/);
  });

  it('states the condition in the module docblocks it claims', () => {
    const timelineModule = plain(
      readFileSync(
        fileURLToPath(new URL('../../src/TheRisingTimelineVictory.ts', import.meta.url)),
        'utf-8',
      ),
    );
    const rulesModule = plain(
      readFileSync(
        fileURLToPath(new URL('../../src/TheRisingRules.ts', import.meta.url)),
        'utf-8',
      ),
    );
    const adversaryModule = plain(
      readFileSync(
        fileURLToPath(new URL('../../src/TheRisingAdversary.ts', import.meta.url)),
        'utf-8',
      ),
    );

    expect(timelineModule).toMatch(/at least one of its\s+own\s+characters in every slot/);
    expect(timelineModule).toMatch(/end[s]? the match|end trigger/);
    expect(rulesModule).toMatch(/at least one of its own\s+characters in every slot/);
    expect(rulesModule).toMatch(/end trigger/);
    expect(adversaryModule).toMatch(/timeline-victory ruleset/);
    expect(adversaryModule).toContain('timeline_coverage_weight');
  });
});

/**
 * The spirit-strength design note keeps its own copy of two roster-derived
 * tables: the committed-strength assignment and the per-era chapter counts.
 * Nothing compared those copies with the live decks, so a card that changed
 * chapter left the copy contradicting `ERAS` — the RISE-0MW0V8SD1003IT8Q gap
 * moved `hugh-oneill` to `plantation-cromwell` while the table still listed him
 * under `gaelic-resurgence`. These assertions derive every expectation from the
 * live decks, so moving a card without refreshing the note fails the suite
 * instead of shipping a self-contradicting document.
 */
describe('spirit-strength design tables match the live roster (RISE-0MW0V8SD1003IT8Q)', () => {
  /** A heading's raw body — table cells keep their backticks and pipes. */
  const rawSection = (heading: string, level = 3): string => {
    const marker = `${'#'.repeat(level)} ${heading}`;
    const start = DESIGN_DOC.indexOf(marker);
    if (start === -1) {
      throw new Error(`Section "${heading}" (level ${level}) not found`);
    }
    const rest = DESIGN_DOC.slice(start + marker.length);
    const nextHeading = rest.search(/\n#{2,4} /);
    return nextHeading === -1 ? rest : rest.slice(0, nextHeading);
  };

  /** Every pipe table in a body, each as its data rows of trimmed cells. */
  const tables = (body: string): string[][][] =>
    body
      .split(/\n{2,}/)
      .map((block) => block.trim())
      .filter((block) => block.startsWith('|'))
      .map((block) =>
        block
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => !/^\|\s*-/.test(line))
          .slice(1)
          .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim())),
      );

  /** The `index`-th pipe table of a section, or a loud failure when absent. */
  const tableIn = (heading: string, index: number): string[][] => {
    const found = tables(rawSection(heading))[index];
    if (!found) {
      throw new Error(`Table ${index + 1} not found in section "${heading}"`);
    }
    return found;
  };

  /** A spirit by the display name the table prints (either of its names). */
  const spiritNamed = (label: string) =>
    SPIRITS.find(
      (spirit) => spirit.name === label || spirit.commonName === label,
    );

  /** Per-era rows for one deck: chapter, count, 1/2/3 split and points. */
  const eraRows = (
    members: readonly { eraId: string; strength: number }[],
  ): string[][] =>
    ERAS.map((era) => {
      const cards = members.filter((card) => card.eraId === era.id);
      const countAt = (strength: number): number =>
        cards.filter((card) => card.strength === strength).length;
      const points = cards.reduce((total, card) => total + card.strength, 0);
      return [
        `\`${era.id}\``,
        String(cards.length),
        `${countAt(1)} / ${countAt(2)} / ${countAt(3)}`,
        String(points),
      ];
    });

  /** The strength total a deck's committed values add up to. */
  const deckPoints = (members: readonly { strength: number }[]): number =>
    members.reduce((total, card) => total + card.strength, 0);

  it('labels every committed strength with the chapter the roster gives it', () => {
    const rows = tableIn('Committed strengths — all 67 spirits', 0);

    const resolved = rows.map(([eraCell, label, strength]) => {
      const spirit = spiritNamed(label);
      if (!spirit) {
        throw new Error(
          `Committed-strength table names an unknown spirit "${label}"`,
        );
      }
      return [spirit.id, eraCell.replace(/`/g, ''), Number(strength)];
    });

    // Row order follows `ERAS` / `ROSTER`: one row per spirit, chapter by chapter.
    expect(resolved).toEqual(
      ERAS.flatMap((era) =>
        era.spiritIds.map((id) => [id, era.id, SPIRIT_STRENGTHS[id]]),
      ),
    );
  });

  it('reports the per-chapter counts and points the decks actually hold', () => {
    expect(tableIn('Per-era chapters (both decks)', 0)).toEqual(eraRows(SPIRITS));
    expect(tableIn('Per-era chapters (both decks)', 1)).toEqual(
      eraRows(ADVERSARIES),
    );
  });

  it('quotes the deck totals the committed strengths add up to', () => {
    const body = collapse(rawSection('Per-era chapters (both decks)'));

    expect(body).toContain(
      `totals: **spirits ${deckPoints(SPIRITS)}** (${SPIRITS.length} cards) ` +
        `and **adversaries ${deckPoints(ADVERSARIES)}** ` +
        `(${ADVERSARIES.length} cards)`,
    );
  });
});

/**
 * The strategic-opponent baseline is indexed and quoted from its committed JSON
 * (RISE-0MW3N3LMI0081XZ7 AC4/AC6).
 *
 * The re-measured baseline replaces the constructive-opponent figures as the
 * source the prose quotes. Each figure this block checks is read from the
 * committed payload and then expected in the balance README, so a regeneration
 * that forgets the prose fails here while a hand-typed number that the evidence
 * does not contain cannot pass. The historical `*-final-tree` figures stay
 * quoted as history; they are not re-derived here.
 */
describe('the strategic-opponent baseline is indexed and quoted (RISE-0MW3N3LMI0081XZ7)', () => {
  const BASELINES = [
    { dir: 'rising-sweep-250-strategic-player', mechanic: 'progressiveFaceOff' },
    { dir: 'rising-sweep-250-strategic-player-instantFaceOff', mechanic: 'instantFaceOff' },
  ] as const;

  interface CommittedStrategicBaseline {
    readonly mechanic: string;
    readonly player: {
      readonly trigger: Record<
        'armed' | 'disarmed',
        {
          readonly deepStackThreshold: number;
          readonly stacking: {
            readonly stackingRate: number;
            readonly meanStackDepth: number;
            readonly maxStackDepth: number;
            readonly deepContestPlacements: number;
          };
          readonly outcomes: {
            readonly winRate: number;
            readonly averagePlayerVp: number;
            readonly averageAdversaryVp: number;
          };
        }
      >;
    };
  }

  function readBaseline(dir: string): CommittedStrategicBaseline {
    return JSON.parse(
      readFileSync(
        fileURLToPath(
          new URL(`../../docs/balance/${dir}/confirmed-clock-cadence.json`, import.meta.url),
        ),
        'utf8',
      ),
    ) as CommittedStrategicBaseline;
  }

  it('links both baselines, the armed/disarmed comparison and the reproduce commands', () => {
    for (const { dir } of BASELINES) {
      expect(BALANCE_README).toContain(dir);
    }
    expect(BALANCE_README).toMatch(/--player-policy strategic/);
    expect(BALANCE_README).toMatch(/--trigger-companion/);
    expect(BALANCE_README).toMatch(/RISE-0MW3N3LMI0081XZ7/);
    // The disarm threshold must be explained, not just quoted.
    expect(BALANCE_README).toMatch(/reachable player stack/);
  });

  it.each(BASELINES)(
    'quotes only figures the $dir payload contains',
    ({ dir, mechanic }) => {
      const report = readBaseline(dir);
      expect(report.mechanic).toBe(mechanic);
      const pct = (value: number) => `${(value * 100).toFixed(1)}%`;

      for (const side of ['armed', 'disarmed'] as const) {
        const reading = report.player.trigger[side];
        // Stacking rate and the mean/max stack depth the prose quotes.
        expect(BALANCE_README, `${side} stacking rate`).toContain(
          pct(reading.stacking.stackingRate),
        );
        expect(BALANCE_README, `${side} mean/max depth`).toContain(
          `${reading.stacking.meanStackDepth.toFixed(2)} / ${reading.stacking.maxStackDepth}`,
        );
        // The trigger's hit count and the outcome figures.
        expect(BALANCE_README, `${side} deep-contest placements`).toContain(
          `**${reading.stacking.deepContestPlacements}**`,
        );
        expect(BALANCE_README, `${side} win rate`).toContain(pct(reading.outcomes.winRate));
        expect(BALANCE_README, `${side} victory points`).toContain(
          `${reading.outcomes.averagePlayerVp.toFixed(2)} / ${reading.outcomes.averageAdversaryVp.toFixed(2)}`,
        );
        // Both thresholds are named beside the readings.
        expect(BALANCE_README, `${side} threshold`).toContain(
          String(reading.deepStackThreshold),
        );
      }
    },
  );
});

/**
 * Key-moments GDD copy (RISE-0MWEZ0CMM0077MKM).
 *
 * The key-moments card type is a GDD expansion: README § *The game* gains a
 * `### Key moments` section stating the confirmed rule, and
 * `docs/key-moments-design.md` records the mechanic, the card anatomy and the
 * worked arithmetic. This slice pins the agreed invariants — own moments deck
 * per side, a draw may yield either a figure or a moment, playing a moment is
 * the turn's single action, a moment is played onto a figure already on the
 * board (either side's), base-strength addition, not a support modifier,
 * positive-only single-person moments and the two-person `+N` / `−N` polarity,
 * both sides play moments — and now pins the shipped adversary moment rule
 * (mirrored polarity read from the card as written, the weighted-score
 * judgement and the rung position strictly below the winning-placement rung)
 * so the design page and the README cannot contradict the shipped copy. Same
 * copy-guard discipline as the supporting-actors and ordered-placement slices
 * above.
 */
describe('README key-moments copy (RISE-0MWEZ0CMM0077MKM)', () => {
  it('places the Key moments section among the face-off-affecting rules', () => {
    const support = README.indexOf('### Supporting actors');
    const moments = README.indexOf('### Key moments');
    const victory = README.indexOf('### Victory and defeat');
    expect(support).toBeGreaterThan(-1);
    expect(moments).toBeGreaterThan(support);
    expect(victory).toBeGreaterThan(moments);
  });

  it('states the moment card type, its own deck and the draw stream', () => {
    const moments = section('Key moments');
    expect(moments).toMatch(/moment/);
    expect(moments).toMatch(/own moments deck/);
    expect(moments).toMatch(/either a\s+figure or a moment/);
  });

  it('states the turn action, the targeting, the one-moment cap and the base-strength addition', () => {
    const moments = section('Key moments');
    expect(moments).toMatch(/single action/);
    expect(moments).toMatch(/replaces draw, play or\s+discard/);
    expect(moments).toMatch(/already on the board/);
    expect(moments).toMatch(/either side/);
    expect(moments).toMatch(/at most\s+\*\*one\*\* moment/);
    expect(moments).toMatch(/second moment/);
    expect(moments).toMatch(/added to that figure's base strength/);
    expect(moments).toMatch(/victory points a losing card concedes/);
    expect(moments).toMatch(/loser attenuation and attrition/);
  });

  it('keeps the moment out of the support bonus and its cap', () => {
    const moments = section('Key moments');
    expect(moments).toMatch(/not a face-off modifier/);
    expect(moments).toMatch(/never enters the\s+support bonus/);
    expect(moments).toMatch(/\+2/);
    expect(moments).toMatch(/per side per slot cap/);
  });

  it('states the polarity of single-person and two-person moments', () => {
    const moments = section('Key moments');
    expect(moments).toMatch(/single-person/);
    expect(moments).toMatch(/positive-only/);
    expect(moments).toMatch(/two-person/);
    expect(moments).toMatch(/either participant/);
    expect(moments).toMatch(/\+n/);
    expect(moments).toMatch(/−n/);
    expect(moments).toMatch(/spirit participant/);
    expect(moments).toMatch(/adversary participant/);
  });

  it('states the shipped adversary moment rule', () => {
    const moments = section('Key moments');
    expect(moments).toMatch(/adversary plays moments too/);
    expect(moments).toMatch(/win-first/);
    expect(moments).toMatch(/never passes over a winning placement/);
    expect(moments).toMatch(/weighted-score\s+judgement/);
    expect(moments).toMatch(/mirrored polarity/);
    expect(moments).toMatch(/read from the card as written/);
  });

  it('links the design page from the section', () => {
    expect(README).toContain('docs/key-moments-design.md');
    expect(section('Key moments')).toMatch(/docs\/key-moments-design\.md/);
  });
});

/**
 * The key-moments design page (RISE-0MWEZ0CMM0077MKM).
 *
 * `docs/key-moments-design.md` documents the mechanic in the established
 * companion-doc style, records the confirmed rule and its relationship to the
 * shipped rules, and states which parts ship and which are still follow-ups
 * (the in-game help copy). It must state the same agreed invariants as the
 * README section so the two documents cannot read as contradicting each other.
 */
describe('key-moments design doc (RISE-0MWEZ0CMM0077MKM)', () => {
  const doc = collapse(KEY_MOMENTS_DESIGN_DOC);

  it('marks the plumbing, data, face, tooltip, adversary judgement and the in-game help section shipped', () => {
    expect(KEY_MOMENTS_DESIGN_DOC.length).toBeGreaterThan(0);
    // The deck and play plumbing (RISE-0MWJ74HWP002J54C), the moment card data
    // (RISE-0MWJ74D7Z001TDJ3), the moment face and tooltip
    // (RISE-0MWJ74HD700475S1), the adversary's moment-aware judgement
    // (RISE-0MWJHR4IQ000MHPU) and the in-game help copy
    // (RISE-0MWJ74O1E009NYXW) all ship, so the page says so explicitly rather
    // than claiming any of them is still design intent.
    expect(KEY_MOMENTS_DESIGN_DOC).toMatch(/key moments shipped/);
    expect(doc).toMatch(/moment card \*\*data and content\*\* ship/);
    expect(doc).toMatch(/moment \*\*card face and tooltip\*\* ship/);
    expect(doc).toMatch(/adversary's moment-aware judgement/);
    expect(doc).toMatch(/weighted-score moment chooser/);
    expect(KEY_MOMENTS_DESIGN_DOC).not.toMatch(/mechanic not implemented/i);
    expect(KEY_MOMENTS_DESIGN_DOC).not.toMatch(/adversary's moment-aware judgement\s+remains design intent/i);
    // The face/tooltip design forks are recorded as implemented, not deferred.
    expect(doc).toMatch(/card face and tooltip \(implemented\)/);
  });

  it('reconciles the status banner with the shipped in-game help section', () => {
    // The banner used to claim "the in-game help entry remains a follow-up";
    // once the Key Moments help section ships (RISE-0MWJ74O1E009NYXW) the page
    // must not contradict the shipped help.
    expect(doc).toMatch(/in-game help entry\*\* ships/);
    // The banner names the section header the help panel actually renders.
    expect(doc).toMatch(/moments\*\* section in/);
    expect(KEY_MOMENTS_DESIGN_DOC).not.toMatch(/in-game help entry remains a follow-up/i);
    expect(KEY_MOMENTS_DESIGN_DOC).not.toMatch(/no in-game help entry describes/i);
    // The help panel carries the section the page points at.
    expect(helpSection('Key Moments')).toMatch(/own moments deck/);
    expect(helpSection('Key Moments')).toMatch(/either a figure or a moment/);
  });

  it('states the agreed invariants', () => {
    expect(doc).toMatch(/own moments deck/);
    expect(doc).toMatch(/either a\s+figure or a moment/);
    expect(doc).toMatch(/single action/);
    expect(doc).toMatch(/already on the board/);
    expect(doc).toMatch(/base strength/);
    expect(doc).toMatch(/not a face-off modifier/);
    expect(doc).toMatch(/positive-only/);
    expect(doc).toMatch(/either participant/);
    expect(doc).toMatch(/spirit participant/);
    expect(doc).toMatch(/adversary participant/);
    expect(doc).toMatch(/adversary plays moments too/);
  });

  it('records the shipped values, deck size, cap and the adversary policy', () => {
    expect(doc).toMatch(/10–15/);
    expect(doc).toMatch(/1–2/);
    expect(doc).toMatch(/one moment per figure/);
    expect(doc).toMatch(/adversary moment policy detail/);
    expect(doc).toMatch(/mirrored polarity/);
    expect(doc).toMatch(/weighted-score judgement/);
    expect(doc).toMatch(/rung below the winning rung/);
  });

  it('pins the shipped adversary moment rule (mirrored polarity, weighted score, rung position)', () => {
    // The design page must state the shipped decision rule so it cannot
    // contradict the README's shipped copy: mirrored polarity read from the
    // card as written, the weighted-score judgement with its documented
    // threshold, and the rung position strictly below the winning-placement
    // rung.
    expect(doc).toMatch(/mirrored polarity read from the card as written/);
    expect(doc).toMatch(/weighted-score judgement/);
    expect(doc).toMatch(/moment_net_threshold/);
    expect(doc).toMatch(/strictly below the winning-placement rung/);
    expect(doc).toMatch(/directly below the winning-placement rung/);
    expect(doc).toMatch(/denial \/ sacrifice \/ draw \/ retire \/ discard/);
  });

  it('records at least three worked face-off arithmetic examples', () => {
    expect(doc).toMatch(/1\. a moment boosting a champion/);
    expect(doc).toMatch(/2\. a two-person moment reducing an opposing figure/);
    expect(doc).toMatch(/3\. interaction with the support cap/);
    expect(doc).toMatch(/mutual destruction/);
    expect(doc).toMatch(/vp/);
    // Example 3's figures must match the pinned play-moment tests
    // (`tests/the-rising/TheRisingPlayMoment.test.ts`): the boosted champion
    // totals 3 + 2 = 5 against a strength-3 adversary (scoring 3 VP), and a
    // supported adversary totals 3 + ceil(3 / 2) = 5 when the boosted champion
    // loses (conceding its 3-VP boosted base strength).
    expect(doc).toMatch(/3 \+ 2 = 5/);
    expect(doc).toMatch(/strength-3 adversary champion/);
    expect(doc).toMatch(/3 \+ ceil\(3 \/ 2\) = 5/);
  });

  it('records the balance considerations and the shipped per-figure cap', () => {
    expect(doc).toMatch(/balance considerations/);
    expect(doc).toMatch(/tie \/ mutual-destruction/);
    expect(doc).toMatch(/attrition and attenuation/);
    expect(doc).toMatch(/per-figure cap/);
    expect(doc).toMatch(/shipped cap of/);
  });

  it('names its relationship to the shipped rules', () => {
    expect(doc).toMatch(/relationship to the shipped rules/);
    expect(doc).toMatch(/shipped and delivered/);
    expect(doc).toMatch(/previously design intent/);
  });
});

// ── Per-member support read-out documentation (RISE-0MWJP9I3F002SR5B) ──
//
// RISE-0MWJPCUQY001WV1G changed the face-off presentation: the read-out and
// the events-log support record now name each member of a contributing
// neighbour stack (`+2 (3+3+1)` for a 3/3/1 stack) while the helper-tuck beat
// still animates the stack's one representative card. This slice documents
// that on every maintained surface — code comments, README, design docs, the
// in-game help and the event catalogue — and states plainly that the
// arithmetic was already correct, the observed end state being the shipped
// attrition wipe.

/**
 * The reporter's repro board, expressed on the pure layer.
 *
 * Slot 0 holds a player **three-member neighbour stack** (`3 + 3 + 1 = 7`)
 * beside a base-2 player champion in slot 1; both stacks' adult windows
 * overlap, so the whole neighbour is one eligible helper. This is the board
 * whose read-out the documentation must quote.
 */
function supportReadOutBoard(): LoopBoard {
  return {
    cards: [
      boardCard('support-a', 'player', 0, 3, 1180, 1110, 0),
      boardCard('support-b', 'player', 0, 3, 1190, 1120, 1),
      boardCard('support-c', 'player', 0, 1, 1150, 1080, 2),
      // A base-2 player champion against a strength-3 adversary champion.
      boardCard('player-spirit', 'player', 1, 2, 1200, 1100, 0),
      boardCard('adversary-champion', 'adversary', 1, 3, 1190, 1110, 0),
    ],
  };
}

/** The support read-out the documentation must quote, from the shipped record. */
function supportReadOutPhrase(): string {
  const support = evaluateSupportBonus(supportReadOutBoard(), 'player', 1);
  const helper = support.helpers[0];
  if (!helper?.memberStrengths) {
    throw new Error('the repro helper must carry per-member strengths');
  }
  return `+${support.bonus} (${helper.memberStrengths.join('+')})`;
}

describe('face-off support read-out documentation (RISE-0MWJP9I3F002SR5B)', () => {
  it('derives the documented read-out from the shipped support record', () => {
    const support = evaluateSupportBonus(supportReadOutBoard(), 'player', 1);
    // The stack contributes once with its summed base strength...
    expect(support.totalStrength).toBe(7);
    expect(support.helpers).toHaveLength(1);
    expect(support.helpers[0]?.strength).toBe(7);
    // ...while the record also carries the per-member detail.
    expect(support.helpers[0]?.memberStrengths).toEqual([3, 3, 1]);
    expect(support.bonus).toBe(2);
    expect(supportReadOutPhrase()).toBe('+2 (3+3+1)');
  });

  it('states the read-out, the representative-card tuck and the once-per-stack rule in the README', () => {
    const actors = section('Supporting actors');
    expect(actors).toContain(supportReadOutPhrase().toLowerCase());
    // A stacked neighbour still contributes **once** with its summed strength.
    expect(actors).toMatch(/once/);
    expect(actors).toMatch(/summed base strength/);
    // The helper tuck animates the stack's one representative card, which is
    // why naming every member matters.
    expect(actors).toMatch(/representative card/);
  });

  it('carries the per-member read-out in the README face-off panel copy', () => {
    // The "How the surfaces read" paragraph sits in the stacking section and
    // describes the face-off panel beside the `×N` member count.
    expect(section('Stacking and combined plays')).toContain(
      supportReadOutPhrase().toLowerCase(),
    );
  });

  it('documents the per-member support detail in the README event-log contract', () => {
    const eventLog = sectionOf(README, 'Event log (debug feed)', 2);
    expect(eventLog).toMatch(/per-member/);
    // The detail rides alongside the summed basis the resolver already had.
    expect(eventLog).toMatch(/totalstrength/);
    expect(eventLog).toMatch(/bonus/);
  });

  it('states the format and the attrition wipe in the Supporting Actors help copy', () => {
    const help = helpSection('Supporting Actors');
    expect(help).toContain(supportReadOutPhrase().toLowerCase());
    expect(help).toMatch(/representative card/);
    // The arithmetic was already correct: a supported 4 beating an unsupported
    // 3 can still end in a wipe under the default attrition ruleset.
    expect(help).toMatch(/supported 4 beating an unsupported 3/);
    expect(help).toMatch(/wipe/);
  });

  it('records the format in the card-stacking design doc, presentation included', () => {
    const doc = collapse(STACKING_DESIGN_DOC);
    expect(doc).toContain(supportReadOutPhrase().toLowerCase());
    expect(doc).toMatch(/representative card/);
    // The bonus still reads the summed strength once per stack...
    expect(doc).toMatch(/once per adjacent stack|once per stack/);
    // ...and the events log carries the same per-member detail as the panel.
    expect(doc).toMatch(/events log/);
  });

  it('records the format in the spirit-strength design doc', () => {
    const actors = sectionOf(
      DESIGN_DOC,
      'Supporting actors at face-offs (RISE-0MVLHZW7B003XEHV)',
      2,
    );
    expect(actors).toContain(supportReadOutPhrase().toLowerCase());
    expect(actors).toMatch(/representative card/);
  });

  it('documents the per-member support detail in the event catalogue', () => {
    const byName = new Map(
      THERISING_EVENT_CATALOGUE.map((entry) => [entry.name, entry] as const),
    );
    for (const name of ['face-off', 'immediate-face-off'] as const) {
      const row = byName.get(name);
      expect(row).toBeDefined();
      expect(collapse(row!.payload)).toMatch(/per-member/);
      // The summed basis the record already carried must stay named.
      expect(collapse(row!.payload)).toMatch(/totalstrength/);
      expect(collapse(row!.payload)).toMatch(/bonus/);
    }
  });

  it('supports the documented wipe claim with the shipped default ruleset', () => {
    // The copy says a supported 4 > 3 win can still end in a wipe; resolve the
    // documented board under the shipped defaults so the claim is not prose.
    const resolution = resolveBoardFaceOffs(supportReadOutBoard(), {
      attrition: true,
      loserAttenuation: true,
      supportSweep: true,
    });
    const faceOff = resolution.faceOffs.find((entry) => entry.slotIndex === 1);
    expect(faceOff).toBeDefined();
    expect(faceOff!.playerSupport.bonus).toBe(2);
    expect(faceOff!.playerTotal).toBe(4);
    expect(faceOff!.adversaryTotal).toBe(3);
    expect(faceOff!.attrition?.wiped).toBe(true);
  });
});
