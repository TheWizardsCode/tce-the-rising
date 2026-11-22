/**
 * Help copy for the shipped play progression mechanics (RISE-0MVM8CU5F00909WK,
 * RISE-0MVPXOG5S007Y1SS).
 *
 * The game ships two build-time mechanics (`progressiveFaceOff` and
 * `instantFaceOff`), so the in-game help must describe both and name the one
 * the build actually plays. These tests pin that contract:
 *
 * - both surviving mechanics are documented, with the rules that belong to
 *   each, and no retired mechanic's copy survives,
 * - the active mechanic is interpolated from the live flag (never hard-coded),
 * - the figures quoted in the copy come from the live rules constants, so the
 *   help cannot drift from the implementation,
 * - `instantFaceOff` documents its disposal (loser to discard, winner to the
 *   bottom of its owner's deck), its presentation on the existing surfaces and
 *   the reuse of the `progressiveFaceOff` end condition.
 */
import { afterEach, describe, expect, it } from 'vitest';

import {
  THERISING_HELP_HEADINGS,
  buildRisingHelpSections,
  defaultRisingHelpValues,
  interpolateHelpText,
} from '../../src/TheRisingHelpContent';
import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  RISING_FINAL_YEAR,
} from '../../src/TheRisingState';
import {
  FACE_OFF_VP_PER_STRENGTH,
  SUPPORT_BONUS_PER_SLOT_CAP,
  evaluateSupportBonus,
  type BoardCard,
  type LoopBoard,
} from '../../src/TheRisingRules';
import { ADULT_AGE_MIN } from '../../src/TheRisingContent';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';
import {
  resetFaceOffAttritionOverride,
  setFaceOffAttritionOverride,
} from '../../src/TheRisingAttrition';
import {
  resetTimelineVictoryOverride,
  setTimelineVictoryOverride,
} from '../../src/TheRisingTimelineVictory';
import {
  resetFaceOffSupportSweepOverride,
  setFaceOffSupportSweepOverride,
} from '../../src/TheRisingSupportSweep';
import helpContentJson from '../../src/help-content.json';

/**
 * Collapse the JSON copy's prose wrapping and drop markdown emphasis markers so
 * assertions match the phrasing rather than the formatting.
 */
function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/[*`]/g, '');
}

/** The authored (un-interpolated) body of one help section, as plain prose. */
function helpSectionBody(heading: string): string {
  const found = (
    helpContentJson as { sections: readonly { heading: string; body: string }[] }
  ).sections.find((candidate) => candidate.heading === heading);
  if (!found) {
    throw new Error(`help section "${heading}" not found`);
  }
  return collapseWhitespace(found.body);
}

/** The joined body of every rendered help section. */
function allHelpText(values = defaultRisingHelpValues()): string {
  return buildRisingHelpSections(values)
    .map((section) => section.body ?? '')
    .join('\n');
}

describe('The Rising — progression help copy (RISE-0MVM8CU5F00909WK)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('documents a Progression Mechanics section between Moving or Retiring a Stack and Attrition', () => {
    expect(THERISING_HELP_HEADINGS).toContain('Progression Mechanics');
    const index = THERISING_HELP_HEADINGS.indexOf('Progression Mechanics');
    // The timeline stack-gesture section sits between Stacking and Progression.
    expect(THERISING_HELP_HEADINGS[index - 1]).toBe('Moving or Retiring a Stack');
    expect(THERISING_HELP_HEADINGS[index + 1]).toBe('Face-off Attrition');
  });

  it('describes both surviving mechanics by name', () => {
    const text = allHelpText();
    expect(text).toMatch(/Two progression mechanics exist/);
    expect(text).toContain('progressiveFaceOff');
    expect(text).toContain('instantFaceOff');
  });

  it('documents the instantFaceOff disposal, presentation, end condition and sacrifice it claims', () => {
    const text = allHelpText();
    // Both resolved cards leave the board: loser to the discard pile, winner to
    // the bottom of its owner's draw deck (so it can be redrawn and replayed).
    expect(text).toMatch(/losing card goes face-up to its owner's discard pile/);
    expect(text).toMatch(/winning card is appended to the bottom of its owner's draw deck/);
    expect(text).toMatch(/winner can be drawn and replayed later/);
    expect(text).toMatch(/resolved slot outside slot 0 is left empty/);
    // The disposal is presented on the existing surfaces, with no new beat.
    expect(text).toMatch(/presented on the existing board surfaces/);
    expect(text).toMatch(/no separate animation/);
    // Same arithmetic as progressiveFaceOff, including the slot-0 both-card VP
    // and the cascade.
    expect(text).toMatch(/exactly the same arithmetic as `progressiveFaceOff`/);
    expect(text).toMatch(/cascading until slot 0 is uncontested or empty/);
    // The end condition and the strategic-sacrifice objective are named.
    expect(text).toMatch(/end condition is the same as/);
    expect(text).toMatch(/strategic-sacrifice objective/);
  });

  it('names the mechanic the current build resolves, and follows the flag', () => {
    const defaults = defaultRisingHelpValues();
    expect(defaults.progressionMechanic).toBe(
      defaultRisingHelpValues().progressionMechanic,
    );
    // The default resolved mechanic is reported in the copy verbatim.
    expect(allHelpText()).toContain(
      `This build plays ${defaults.progressionMechanic}.`,
    );

    // An injected override changes the named mechanic without touching the rest.
    setProgressionMechanicOverride('instantFaceOff');
    const instant = allHelpText();
    expect(instant).toContain('This build plays instantFaceOff.');
    expect(instant).not.toContain('This build plays progressiveFaceOff.');

    setProgressionMechanicOverride('progressiveFaceOff');
    expect(allHelpText()).toContain('This build plays progressiveFaceOff.');
  });

  it('documents the progressiveFaceOff rules it claims: immediate face-off, both-card slot-0 VP, shift and cascade, immobility end', () => {
    const text = allHelpText();
    // Immediate per-slot resolution with no grace turn or end-of-board beat.
    expect(text).toMatch(/resolves the moment it is formed/);
    expect(text).toMatch(/no grace turn, no end-of-board resolution and no clock/);
    // The loser is removed and the winner scores the loser's strength.
    expect(text).toMatch(/loser's card is removed/);
    expect(text).toMatch(/scores the loser's strength/);
    // Slot-0 both-card VP, both cards cleared and the timeline compacting to
    // the first occupied slot.
    expect(text).toMatch(/slot 0 resolves, the winner additionally scores\s+its own card's strength/);
    expect(text).toMatch(/shifts to the first occupied slot/);
    expect(text).toMatch(/cascading until\s+slot 0 is uncontested or empty/);
    // The mechanical ends: a side with no legal action at all — an empty
    // hand and an empty deck — or a single side completing the whole-timeline
    // wall (RISE-0MW7V58ZP0058NMI retired the last-slot trigger, Q2=A).
    expect(text).toMatch(/make no legal action at all/);
    expect(text).toMatch(/empty hand and an empty deck/);
  });

  it('quotes the live rules constants rather than hard-coded figures', () => {
    const values = defaultRisingHelpValues();
    expect(values.boardSlotCount).toBe(BOARD_SLOT_COUNT);
    expect(values.handCap).toBe(HAND_CAP);
    expect(values.faceOffVpPerStrength).toBe(FACE_OFF_VP_PER_STRENGTH);

    const text = allHelpText(values);
    expect(text).toContain(String(BOARD_SLOT_COUNT));
    expect(text).toContain(`${HAND_CAP}-card cap`);
    expect(text).toContain(
      `${FACE_OFF_VP_PER_STRENGTH} victory point per point of strength`,
    );
    expect(text).toContain(String(RISING_FINAL_YEAR));
    // No placeholder survives rendering.
    expect(text).not.toMatch(/\{\{\w+\}\}/);
  });

  it('renders the board slot count and hand cap dynamically from the supplied values', () => {
    const text = allHelpText({
      ...defaultRisingHelpValues(),
      boardSlotCount: 7,
      handCap: 9,
      faceOffVpPerStrength: 3,
    });
    expect(text).toContain('9-card cap');
    expect(text).toContain('3 victory point per point of strength');
  });

  it('authors the mechanic names and figures behind placeholders in the JSON copy', () => {
    const raw = JSON.stringify(helpContentJson);
    // The active mechanic is a placeholder, never a literal in the JSON.
    expect(raw).not.toMatch(/This build plays [A-Za-z]+\./);
    expect(raw).toContain('{{progressionMechanic}}');
    expect(raw).toContain('{{handCap}}');
    expect(raw).toContain('{{faceOffVpPerStrength}}');
    // No hard-coded face-off VP figure in the copy.
    expect(raw).not.toMatch(/at 1 victory point per point/);
  });

  it('leaves unknown placeholders untouched so the copy degrades safely', () => {
    expect(interpolateHelpText('{{unknown}} and {{handCap}}', { handCap: 4 })).toBe(
      '{{unknown}} and 4',
    );
    expect(interpolateHelpText('{{progressionMechanic}}', {
      progressionMechanic: 'progressiveFaceOff',
    })).toBe('progressiveFaceOff');
  });
});

/**
 * The stacking help copy (RISE-0MVSRUGLB001KNO4, documentation slice of the
 * card-stacking epic RISE-0MVOHRK1Z008MEN2).
 *
 * The in-game help must describe the rule the code enforces: same-side stacks
 * gated by the shared adult window, a **one-action multi-card play** into a
 * single slot, the summed base strength and summed VP, the whole-stack sweep
 * and the representative-year consequence — and the eligibility ages must be
 * interpolated from the live constants, never hard-coded.
 */
describe('The Rising — stacking help copy (RISE-0MVSRUGLB001KNO4)', () => {
  it('places a Stacking section between Supporting Actors and Key Moments', () => {
    expect(THERISING_HELP_HEADINGS).toContain('Stacking');
    const index = THERISING_HELP_HEADINGS.indexOf('Stacking');
    expect(THERISING_HELP_HEADINGS[index - 1]).toBe('Supporting Actors');
    // The Key Moments section follows Stacking (RISE-0MWJ74O1E009NYXW, producer
    // decision Q2=c: grouped with the strength-affecting rules); the
    // stack-gesture section (RISE-0MWJNMYZ4002CK5V, RISE-0MWKLL30H008RCHX)
    // follows it.
    expect(THERISING_HELP_HEADINGS[index + 1]).toBe('Key Moments');
  });

  it('states the stacking rule, the eligibility window and no depth cap', () => {
    const text = allHelpText();
    expect(text).toMatch(/share a slot/);
    expect(text).toMatch(/adult lifetime/);
    expect(text).toMatch(/boundary years inclusive/);
    expect(text).toMatch(/every card already in the stack/);
    expect(text).toMatch(/no depth cap/);
  });

  it('states the one-action multi-card play into a single slot, atomically', () => {
    const text = allHelpText();
    expect(text).toMatch(/One action lays several cards/);
    expect(text).toMatch(/single action/);
    expect(text).toMatch(/same\*\* slot/);
    expect(text).toMatch(/one action per card/);
    expect(text).toMatch(/atomic/);
  });

  it('describes both timeline stack gestures without ambiguity', () => {
    // RISE-0MWMBS11V007QUB4: the move and the retire share one selection, and
    // the in-game copy must say so plainly — which destination means which
    // action, and that the same legality decides the highlight, the drop and
    // the click.
    const body = helpSectionBody('Moving or Retiring a Stack');

    expect(body).toMatch(/move it to an adjacent empty slot/);
    expect(body).toMatch(/retire the whole stack to your discard pile/);
    expect(body).toMatch(/destination then decides the action/);
    expect(body).toMatch(/adjacent completely-empty slot/);
    expect(body).toMatch(/click your discard pile/);
    expect(body).toMatch(/highlight, the drop acceptance and the click rejection all read the same legality/);
    // The retire's gate and its disposal, and the shared single-action rule.
    expect(body).toMatch(/uncontested/);
    expect(body).toMatch(/face-up onto your discard pile/);
    expect(body).toMatch(/never reshuffled/);
    expect(body).toMatch(/one action/);
  });

  it('states the summed strength and summed VP of a stack', () => {
    const text = allHelpText();
    expect(text).toMatch(/base strength is the sum of its members' strengths/);
    // A neighbouring stack lends support once, with its summed base strength
    // (the retired +1 chronological bonus is no longer described).
    expect(text).toMatch(/neighbouring stack lends support once/);
    expect(text).toMatch(/losing stack's summed base strength/);
  });

  it('states the whole-stack sweep and the representative-year consequence', () => {
    const text = allHelpText();
    expect(text).toMatch(/whole losing stack leaves the board/);
    expect(text).toMatch(/never removed member by member/);
    expect(text).toMatch(/early-dying card riding a later-dying stack-mate stays in play past its own death year/);
    expect(text).toMatch(/one occupant/);
  });

  it('records the member-ordering rule', () => {
    const text = allHelpText();
    expect(text).toMatch(/strength descending/);
    expect(text).toMatch(/later-dying card on top/);
    expect(text).toMatch(/then card id/);
  });

  it('states the contested-slot exception and its scope', () => {
    // A contested slot is a face-off: the play's cards need only coexist with
    // the opposing card and the placing side's own stack members
    // (RISE-0MVXY28NQ007JTYV, parent RISE-0MVWXDQ16003427T).
    const text = allHelpText();
    expect(text).toMatch(/contested slot is the one exception/);
    expect(text).toMatch(/opposing card/);
    expect(text).toMatch(/own stack/);
    expect(text).toMatch(/need \*\*not\*\* overlap each other/);
    // The uncontested invariant survives, and the rule is symmetric.
    expect(text).toMatch(/could all have been alive at the same time/);
    expect(text).toMatch(/applies to the adversary/);
  });

  it('interpolates the live eligibility age and leaves no unknown placeholder', () => {
    const text = allHelpText();
    expect(text).toContain(`birth + ${ADULT_AGE_MIN}`);
    // The window now runs until death: no upper age cap in the copy.
    expect(text).toContain('to death');
    expect(text).not.toMatch(/min\(birth \+ \d+, death\)/);
    expect(text).not.toMatch(/\{\{\w+\}\}/);
    // The raw copy stays placeholder-driven, never a hard-coded age, and the
    // retired upper-bound placeholder is gone (RISE-0MVXW2HRT000GO5E).
    const rawCopy = JSON.stringify(helpContentJson);
    expect(rawCopy).toContain('{{adultAgeMin}}');
    expect(rawCopy).not.toContain('{{adultAgeMax}}');
  });
});

/**
 * The capped supporting-actors rule in the in-game help
 * (RISE-0MVRN69VD006HXYF, copy slice RISE-0MVRN6GR3007HYK4).
 *
 * The help must state the ceiling the shipped {@link evaluateSupportBonus}
 * enforces, and every figure it quotes for the worked example is derived from
 * that function — so the copy can never claim a bonus the resolver would not
 * award (and never resurrects the retired uncapped maximum).
 */
describe('The Rising — capped support-bonus help copy (RISE-0MVRN6GR3007HYK4)', () => {
  const supportCard = (
    cardId: string,
    slotIndex: number,
    strength: number,
    deathYear: number,
  ): BoardCard => ({
    cardId,
    side: 'player',
    slotIndex,
    stackIndex: 0,
    strength,
    deathYear,
  });

  it('quotes the cap the resolver enforces for the heaviest helper pair', () => {
    const board: LoopBoard = {
      cards: [
        supportCard('p-helper-left', 0, 3, 1100),
        supportCard('p-champion', 1, 1, 1200),
        supportCard('p-helper-right', 2, 3, 1300),
      ],
    };
    const support = evaluateSupportBonus(board, 'player', 1);
    // The raw `ceil(sum / 2)` would award more than the shipped cap.
    const uncapped = Math.ceil(support.totalStrength / 2);
    expect(uncapped).toBeGreaterThan(SUPPORT_BONUS_PER_SLOT_CAP);
    expect(support.bonus).toBe(SUPPORT_BONUS_PER_SLOT_CAP);

    const text = allHelpText();
    expect(text).toContain(`+${SUPPORT_BONUS_PER_SLOT_CAP} per side per slot`);
    expect(text).not.toContain(
      `+${SUPPORT_BONUS_PER_SLOT_CAP + 1} per side per slot`,
    );
    // The copy names both the delivered cap and the retired uncapped value.
    expect(text).toContain(
      `two strength-3 helpers still give +${support.bonus} rather than the uncapped +${uncapped}`,
    );
  });

  it('derives the worked-example bonuses from the shipped arithmetic', () => {
    // Two strength-1 helpers: `ceil(2 / 2) = 1`.
    const weakPair: LoopBoard = {
      cards: [
        supportCard('p-helper-left', 0, 1, 1300),
        supportCard('p-champion', 1, 1, 1200),
        supportCard('p-helper-right', 2, 1, 1300),
      ],
    };
    // One strength-3 helper: `ceil(3 / 2) = 2`.
    const strongHelper: LoopBoard = {
      cards: [
        supportCard('p-champion', 1, 1, 1200),
        supportCard('p-helper', 2, 3, 1300),
      ],
    };
    const pair = evaluateSupportBonus(weakPair, 'player', 1);
    const single = evaluateSupportBonus(strongHelper, 'player', 1);
    expect(pair.bonus).toBe(1);
    expect(single.bonus).toBe(2);

    const text = allHelpText();
    expect(text).toContain(
      `two strength-1 helpers round up to a +${pair.bonus} bonus`,
    );
    expect(text).toContain(`a strength-3 helper to +${single.bonus}`);
  });
});

/**
 * The attrition help copy (parent RISE-0MVWWBT8Y009FMZ6, docs slice
 * RISE-0MVXY8LN2001657F).
 *
 * A build can opt into the attrition aftermath at build time, so the in-game
 * help must describe the rule (winner absorbs the loser's summed base strength,
 * weakest first, removed at zero, seeded tie-break, mutual wipe), name the
 * ruleset this build plays, and never imply a Settings toggle. The copy is the
 * deliverable here, so these assertions read the authored section and the
 * rendered text rather than grepping an arbitrary phrase.
 */
describe('The Rising — attrition help copy (RISE-0MVXY8LN2001657F)', () => {
  afterEach(() => {
    resetFaceOffAttritionOverride();
  });

  it('places a Face-off Attrition section between Progression Mechanics and the loser-attenuation section', () => {
    expect(THERISING_HELP_HEADINGS).toContain('Face-off Attrition');
    const index = THERISING_HELP_HEADINGS.indexOf('Face-off Attrition');
    expect(THERISING_HELP_HEADINGS[index - 1]).toBe('Progression Mechanics');
    // The loser-attenuation ruleset (RISE-0MW7VGD1X0024R2X) follows the
    // attrition section and precedes the remaining sections.
    expect(THERISING_HELP_HEADINGS[index + 1]).toBe('Face-off Loser Attenuation');
    const loser = THERISING_HELP_HEADINGS.indexOf('Face-off Loser Attenuation');
    expect(THERISING_HELP_HEADINGS[loser + 1]).toBe('Saving and Resuming');
  });

  it('states the build-time flag and that there is no in-game switch', () => {
    const body = helpSectionBody('Face-off Attrition');
    expect(body).toContain('VITE_RISING_FACE_OFF_ATTRITION');
    expect(body).toMatch(/no in-game switch/);
    expect(body).toMatch(/no saved preference/);
    // A Settings entry is out of scope for the ruleset, so the copy never
    // invents one.
    expect(body).not.toMatch(/settings/i);
  });

  it('states the damage basis and that the losing stack still leaves', () => {
    const body = helpSectionBody('Face-off Attrition');
    expect(body).toMatch(/damage equal to the losing stack's summed base strength/);
    expect(body).toMatch(/never the support bonus/);
    expect(body).toMatch(/losing stack leaves the board/);
  });

  it('states weakest-first absorption, removal at zero and the persisted reduction', () => {
    const body = helpSectionBody('Face-off Attrition');
    expect(body).toMatch(/weakest member upward/);
    expect(body).toMatch(/fully absorbed is removed from play/);
    expect(body).toMatch(/reduced strength is what later face-offs/);
    expect(body).toMatch(/card tooltip/);
  });

  it('states the seeded equal-strength tie-break determinism', () => {
    const body = helpSectionBody('Face-off Attrition');
    expect(body).toMatch(/share a strength/);
    expect(body).toMatch(/random but deterministic from the session seed/);
    expect(body).toMatch(/same seed reproduces the same tie-break/);
    // The copy never claims unseeded randomness.
    expect(body).not.toMatch(/math\.random/i);
  });

  it('states the wipe, the tie-equivalent legacy path and the loser composition', () => {
    // `helpSectionBody` strips Markdown emphasis, so the copy is matched as
    // plain prose (no `**` markers).
    const body = helpSectionBody('Face-off Attrition');
    // The wipe is described by what it costs each ruleset, not as an
    // unconditional mutual destruction (RISE-0MW7VGD1X0024R2X).
    expect(body).toMatch(/wiped winner leaves/);
    expect(body).toMatch(/neither side scores/);
    expect(body).toMatch(/losing side is attenuated/);
    // The legacy path (loser attenuation off) is still a mutual destruction.
    expect(body).toMatch(/with loser attenuation off the wipe is a mutual destruction/i);
    expect(body).toMatch(/both stacks leave the board/);
    expect(body).toMatch(/slot-0 shift/);
    expect(body).toMatch(/instantFaceOff/);
    expect(body).toMatch(/wipe rather than a tie/);
  });

  it('states the two worked examples', () => {
    const body = helpSectionBody('Face-off Attrition');
    expect(body).toMatch(/spirit of strength 3 beats an adversary of strength 2/);
    expect(body).toMatch(/reduced from 3 to 1/);
    expect(body).toMatch(/adversary stack of strengths 3 and 2/);
    expect(body).toMatch(/strength-2 member is removed/);
    expect(body).toMatch(/strength-3 member becomes 2/);
  });

  it('names the ruleset this build plays, and follows the flag', () => {
    // The shipped default is on, so the copy names the enabled ruleset.
    expect(defaultRisingHelpValues().faceOffAttrition).toBe('enabled');
    expect(allHelpText()).toContain(
      'For this build the attrition ruleset is enabled.',
    );

    setFaceOffAttritionOverride(true);
    const enabled = allHelpText();
    expect(enabled).toContain(
      'For this build the attrition ruleset is enabled.',
    );
    expect(enabled).not.toContain(
      'For this build the attrition ruleset is disabled.',
    );

    setFaceOffAttritionOverride(false);
    expect(allHelpText()).toContain(
      'For this build the attrition ruleset is disabled.',
    );
  });

  it('authors the resolved status behind a placeholder in the JSON copy', () => {
    const raw = JSON.stringify(helpContentJson);
    expect(raw).toContain('{{faceOffAttrition}}');
    expect(raw).not.toContain('attrition ruleset is enabled');
    expect(raw).not.toContain('attrition ruleset is disabled');
    // No placeholder survives rendering at either flag value.
    expect(allHelpText()).not.toMatch(/\{\{\w+\}\}/);
    setFaceOffAttritionOverride(true);
    expect(allHelpText()).not.toMatch(/\{\{\w+\}\}/);
  });
});

/**
 * The drawn-duel tie rule in the in-game help (RISE-0MVRMIGXS0073HDX).
 *
 * The resolver's tie rule changed (RISE-0MVRMI7GR006QH44): an exact-strength
 * face-off is a **mutual destruction** — both cards leave the board and neither
 * side scores — while a level **match-level** VP standing is still a player win
 * (decision D2). Every help topic that describes a face-off must state the
 * former, and only the match-outcome sentences may state the latter, so the two
 * rules can never be confused.
 */
describe('The Rising — drawn-duel tie rule help copy (RISE-0MVRMIGXS0073HDX)', () => {
  const TIE_RULE = /mutual destruction/;

  it('states the mutual destruction in every topic that describes a face-off', () => {
    for (const heading of [
      'How to Play',
      'Progression Mechanics',
      'Win / Loss Conditions',
      'Test Plan',
    ]) {
      const body = helpSectionBody(heading).toLowerCase();
      expect(body, heading).toMatch(TIE_RULE);
      // Both cards leave and neither side scores.
      expect(body, heading).toMatch(/both cards? (leave|fall|removed)/);
      expect(body, heading).toMatch(/neither side scores|scores nothing/);
    }
  });

  it('keeps the match-level VP tie as a separate, labelled rule (D2)', () => {
    const winning = helpSectionBody('Win / Loss Conditions').toLowerCase();
    // A level VP standing at the end of the match is still a player win...
    expect(winning).toMatch(/level victory-point standing[^.]*player win/);
    // ...and it is named as a different rule from a drawn duel.
    expect(winning).toMatch(/different rule|distinct from|not a drawn duel/);
  });

  it('no longer tells the player a drawn face-off is a win', () => {
    const text = collapseWhitespace(allHelpText()).toLowerCase();
    expect(text).not.toContain('tie is a player win');
    // The stale in-place claim is gone from the face-off steps too.
    expect(text).not.toMatch(/higher total wins \(a tie is/);
  });
});

describe('The Rising — legal-target guidance help copy (RISE-0MVTPB2XZ0081Y0Q)', () => {
  it('names the two treatments: a full-cell highlight on empty, above-card marks on occupied', () => {
    const controls = helpSectionBody('Controls');

    // An empty legal slot keeps the shipped full-cell highlight…
    expect(controls).toMatch(/full-cell highlight/);
    // …while an occupied legal slot is marked above the cards, so a card never
    // hides the guidance.
    expect(controls).toMatch(/above the cards/);
    expect(controls).toMatch(/outline around the top card/);
    expect(controls).toMatch(/chevron over the cell/);
    // Both occupied shapes are named: your own spirit (a stack) and the
    // adversary's (a face-off).
    expect(controls).toMatch(/your own spirit/);
    expect(controls).toMatch(/stack target/);
    expect(controls).toMatch(/adversary figure/);
    expect(controls).toMatch(/face-off target/);
  });
});

/**
 * The inside-hand reorder help copy (RISE-0MWCQA5VB003H029 AC6).
 *
 * Drag-to-reorder is a new hand gesture that sits beside drag-to-play and the
 * drag-back-to-hand cancel, so the Controls copy must name the gesture, the
 * no-op own-slot release and its relationship to the two drag behaviours
 * players already know.
 */
describe('The Rising — hand reorder help copy (RISE-0MWCQA5VB003H029)', () => {
  it('documents drag-to-reorder and its relationship to play and cancel', () => {
    const controls = helpSectionBody('Controls');
    // The gesture and the direction it works in.
    expect(controls).toMatch(/left or right inside the hand row/);
    expect(controls).toMatch(/reorder your hand/);
    // The move persists and an own-slot release is a no-op.
    expect(controls).toMatch(/order is kept for the rest of the session/);
    expect(controls).toMatch(/own slot changes nothing/);
    // It is distinct from the existing drag behaviours.
    expect(controls).toMatch(/drag-to-play/);
    expect(controls).toMatch(/drag back to your hand/);
    // And it is free, undoable and never a turn action.
    expect(controls).toMatch(/never spends your turn/);
    expect(controls).toMatch(/one undo restores the previous order/);
  });
});

/**
 * The timeline-victory help copy (parent RISE-0MW12YSRB007979Y, docs slice
 * RISE-0MW2AYXJZ005NT97 — AC1).
 *
 * The second win condition ships **on** by default behind a build-time flag, so
 * the in-game help must describe it: the condition (a side holds at least one of
 * its own characters in every slot), the interaction with the end triggers (the
 * wall itself ends the match — Q2=A; immobility remains the other end), the
 * both/neither fallback to the victory-point rule, and the rule that decided the
 * match. The copy names the ruleset this build plays through `{{timelineVictory}}`,
 * so the help never claims a ruleset the build does not play and never invents a
 * Settings toggle.
 */
describe('The Rising — timeline-victory help copy (RISE-0MW2AYXJZ005NT97)', () => {
  afterEach(() => {
    resetTimelineVictoryOverride();
  });

  it('places a Timeline Victory section right after Win / Loss Conditions', () => {
    expect(THERISING_HELP_HEADINGS).toContain('Timeline Victory');
    const index = THERISING_HELP_HEADINGS.indexOf('Timeline Victory');
    expect(THERISING_HELP_HEADINGS[index - 1]).toBe('Win / Loss Conditions');
    expect(THERISING_HELP_HEADINGS[index + 1]).toBe('Usage Example');
  });

  it('states the build-time flag, the on default and that there is no in-game switch', () => {
    const body = helpSectionBody('Timeline Victory');
    expect(body).toContain('VITE_RISING_TIMELINE_VICTORY');
    expect(body).toMatch(/no in-game switch/);
    expect(body).toMatch(/no saved preference/);
    // The ruleset is enabled by default, so the copy never words the flag as
    // opt-in or invents a Settings Panel entry.
    expect(body).toMatch(/regardless of the victory-point balance/);
    expect(body).not.toMatch(/settings/i);
  });

  it('states the second win condition and the coverage it needs', () => {
    const body = helpSectionBody('Timeline Victory');
    expect(body).toMatch(/at least one of its own characters in every slot/);
    expect(body).toMatch(/wins the match/i);
    // An opposing character in a slot does not break control.
    expect(body).toMatch(/opposing character in a slot does not break control/);
    // The slot count comes from the live constant, never a hard-coded figure.
    expect(body).toContain('{{boardSlotCount}}-slot timeline');
    expect(allHelpText()).toContain(`${BOARD_SLOT_COUNT}-slot timeline`);
  });

  it('states that completing the wall ends the match and immobility is the other end', () => {
    const body = helpSectionBody('Timeline Victory');
    expect(body).toMatch(/wall ends the match/);
    expect(body).toMatch(/ends the match in that side's victory/);
    expect(body).toMatch(/immobility end \(a side with no legal action\) remains the other end trigger/);
  });

  it('states the both/neither fallback and the decisive timeline-control win', () => {
    const body = helpSectionBody('Timeline Victory');
    expect(body).toMatch(/both sides hold at least one character in every slot/);
    expect(body).toMatch(/neither side does/);
    expect(body).toMatch(/most victory points wins/);
    // A timeline-control win is decisive, never a VP tie (decision D2's level
    // standing rule stays a distinct rule).
    expect(body).toMatch(/level standing is a player win/);
    expect(body).toMatch(/decisive win/);
    expect(body).toMatch(/never reported as a tie/);
    // The end-of-match dialog names the deciding rule.
    expect(body).toMatch(/end-of-match dialog names the side holding every slot/);
  });

  it('names the ruleset this build plays, and follows the flag', () => {
    // The shipped default is on, so the copy names the enabled ruleset.
    expect(defaultRisingHelpValues().timelineVictory).toBe('enabled');
    expect(allHelpText()).toContain(
      'For this build the timeline-victory ruleset is enabled.',
    );

    setTimelineVictoryOverride(false);
    const disabled = allHelpText();
    expect(disabled).toContain(
      'For this build the timeline-victory ruleset is disabled.',
    );
    expect(disabled).not.toContain(
      'For this build the timeline-victory ruleset is enabled.',
    );

    setTimelineVictoryOverride(true);
    expect(allHelpText()).toContain(
      'For this build the timeline-victory ruleset is enabled.',
    );
  });

  it('authors the resolved status behind a placeholder in the JSON copy', () => {
    const raw = JSON.stringify(helpContentJson);
    expect(raw).toContain('{{timelineVictory}}');
    expect(raw).not.toContain('timeline-victory ruleset is enabled');
    expect(raw).not.toContain('timeline-victory ruleset is disabled');
    // No placeholder survives rendering at either flag value.
    expect(allHelpText()).not.toMatch(/\{\{\w+\}\}/);
    setTimelineVictoryOverride(false);
    expect(allHelpText()).not.toMatch(/\{\{\w+\}\}/);
  });
});

/**
 * The support-sweep help copy (parent RISE-0MW0VQ6NL0017E5T, docs slice
 * RISE-0MW3FPNK60006WMY).
 *
 * A build may sweep a defeated side's supporting characters instead of keeping
 * them, chosen at build time with `VITE_RISING_FACE_OFF_SUPPORT_SWEEP` (on by
 * default) — so the in-game help must name the ruleset this build plays and
 * state both of its behaviours (flag on = the losing/tieing side's contributing
 * supporters leave with the champion; flag off = the legacy ruleset keeps
 * them). The copy interpolates `{{faceOffSupportSweep}}` from
 * {@link getFaceOffSupportSweep}, exactly as the attrition and timeline-victory
 * copy name their rulesets, so the help never claims the unconditional legacy
 * invariant a sweeping build does not play.
 */
describe('The Rising — support-sweep help copy (RISE-0MW3FPNK60006WMY)', () => {
  afterEach(() => {
    resetFaceOffSupportSweepOverride();
  });

  it('states the build-time flag, its on default and that there is no in-game switch', () => {
    const body = helpSectionBody('Supporting Actors');
    expect(body).toContain('VITE_RISING_FACE_OFF_SUPPORT_SWEEP');
    expect(body).toMatch(/no in-game switch/);
    expect(body).toMatch(/no saved preference/);
    // The default is on, but loser attenuation now defaults on too and takes
    // precedence for a lost face-off, so the copy states the sweep applies only
    // when that ruleset is off rather than calling the sweep the unconditional
    // default. It never invents a Settings toggle.
    expect(body).toMatch(/with the sweep on/i);
    expect(body).toMatch(/loser-attenuation/i);
    expect(body).not.toMatch(/settings/i);
  });

  it('states both behaviours: swept supporters under the flag, legacy keeps them under the fallback', () => {
    const body = helpSectionBody('Supporting Actors');
    // Flag on (the default): a losing or tieing side's contributing supporters
    // leave with the champion, and the winning side's supporters always stay.
    expect(body).toMatch(/sweeps supporters/i);
    expect(body).toMatch(/contributing adjacent-slot supporters that lent it their strength leave with it/);
    expect(body).toMatch(/winning side's supporters always stay/);
    // Flag off: the legacy ruleset applies — the old unconditional claim
    // survives only as the flag-off fallback.
    expect(body).toMatch(/with it off, the legacy ruleset applies/i);
    expect(body).toMatch(/only the losing champion leaves the board/);
  });

  it('states the sweep in the core-loop resolution step and the Test Plan step that asserts helper survival', () => {
    const howToPlay = helpSectionBody('How to Play');
    const testPlan = helpSectionBody('Test Plan');
    // The core-loop resolution step names the sweep alongside the losing card's
    // removal (RISE-0MW3FPNK60006WMY AC2).
    expect(howToPlay).toMatch(/sweeps supporters/i);
    expect(howToPlay).toMatch(/contributing adjacent-slot supporters when this build sweeps supporters/);
    // The Test Plan step asserts helper survival conditionally, never
    // unconditionally.
    expect(testPlan).toMatch(/support sweep: \{\{faceOffSupportSweep\}\}/);
    expect(testPlan).toMatch(/swept with it|stay under the legacy ruleset/);
    expect(testPlan).not.toMatch(/the helpers are never removed[^,]/);
  });

  it('names the ruleset this build plays, and follows the flag', () => {
    // The shipped default is on, so the copy names the enabled ruleset.
    expect(defaultRisingHelpValues().faceOffSupportSweep).toBe('enabled');
    expect(allHelpText()).toContain(
      'For this build the support sweep is enabled.',
    );

    setFaceOffSupportSweepOverride(false);
    const disabled = allHelpText();
    expect(disabled).toContain(
      'For this build the support sweep is disabled.',
    );
    expect(disabled).not.toContain(
      'For this build the support sweep is enabled.',
    );

    setFaceOffSupportSweepOverride(true);
    expect(allHelpText()).toContain(
      'For this build the support sweep is enabled.',
    );
  });

  it('authors the resolved status behind a placeholder in the JSON copy', () => {
    const raw = JSON.stringify(helpContentJson);
    expect(raw).toContain('{{faceOffSupportSweep}}');
    expect(raw).not.toContain('support sweep is enabled');
    expect(raw).not.toContain('support sweep is disabled');
    // No placeholder survives rendering at either flag value.
    expect(allHelpText()).not.toMatch(/\{\{\w+\}\}/);
    setFaceOffSupportSweepOverride(false);
    expect(allHelpText()).not.toMatch(/\{\{\w+\}\}/);
  });
});

/**
 * Face-off initiator parity in the in-game Help
 * (RISE-0MWMRBVIJ005EGIA, parent RISE-0MWMPAW9P002DGZF AC6).
 *
 * The rules are symmetric, and the Help must say so in the face-off
 * resolution copy: whoever starts the contest, it resolves the same way and
 * the two initiators differ only in who is recorded as having struck first.
 */
describe('The Rising — face-off initiator parity help copy (RISE-0MWMRBVIJ005EGIA)', () => {
  it('states that a face-off resolves the same way whichever side starts it', () => {
    const howToPlay = helpSectionBody('How to Play');
    expect(howToPlay).toMatch(/whoever starts it, the face-off resolves the same way/i);
    expect(howToPlay).toMatch(/follows the same arithmetic, scoring and aftermath/i);
    expect(howToPlay).toMatch(/differ only in who is recorded as having struck first/i);
  });
});

/**
 * The key-moments card type in the in-game Help (RISE-0MWJ74O1E009NYXW, parent
 * RISE-0MWEZ0CMM0077MKM).
 *
 * The shipped rulebook (README § *The game* → **Key moments**) describes a
 * second card type: each side has its own moments deck, a draw may yield either
 * a figure or a moment, playing a moment is the turn's single action, a moment
 * is played onto a figure already on the board (either side's) and adds to that
 * figure's base strength, it is never a face-off modifier, a single-person
 * moment is positive-only, a two-person moment is played on either participant
 * at the player's choice, and the adversary plays moments too.
 *
 * The Help must state that shipped rule and nothing more: the moment strength
 * values, the deck card counts and the per-figure cap stay open design
 * decisions in `docs/key-moments-design.md` (producer decision Q3=a), so the
 * copy quotes no value of its own beyond the shipped `+2` support cap its
 * not-a-modifier invariant names. Moments are a confirmed core rule rather than
 * a build-time flag, so the section needs no interpolation value.
 */
describe('The Rising — key-moments help copy (RISE-0MWJ74O1E009NYXW)', () => {
  it('places a Key Moments section immediately after Stacking and before Progression Mechanics', () => {
    expect(THERISING_HELP_HEADINGS).toContain('Key Moments');
    const index = THERISING_HELP_HEADINGS.indexOf('Key Moments');
    // Producer decision Q2=c: grouped with the strength-affecting rules, right
    // after Stacking.
    expect(THERISING_HELP_HEADINGS[index - 1]).toBe('Stacking');
    expect(index).toBeLessThan(
      THERISING_HELP_HEADINGS.indexOf('Progression Mechanics'),
    );
  });

  it('bumps the help JSON version', () => {
    // The previous copy was version 10; the new section ships as version 11 so
    // an older help payload is distinguishable.
    expect((helpContentJson as { version: number }).version).toBeGreaterThanOrEqual(11);
  });

  it('cross-references the new section from How to Play', () => {
    const howToPlay = helpSectionBody('How to Play');
    // Producer decision Q3=a: a short pointer, not a second copy of the rules.
    expect(howToPlay).toMatch(/either a figure or a moment/i);
    expect(howToPlay).toMatch(/Key Moments section/i);
  });

  it('states the card type, the per-side moments deck and the draw that may yield either', () => {
    const body = helpSectionBody('Key Moments');
    expect(body).toMatch(/second card type/i);
    expect(body).toMatch(/own moments deck/i);
    expect(body).toMatch(/either a figure or a moment/i);
  });

  it("states that playing a moment is the turn's single action", () => {
    const body = helpSectionBody('Key Moments');
    expect(body).toMatch(/turn's single action/i);
    expect(body).toMatch(/replaces drawing, playing or discarding/);
    expect(body).toMatch(/never plays a moment and does something else/);
  });

  it('states the target: a figure already on the board, on either side', () => {
    const body = helpSectionBody('Key Moments');
    expect(body).toMatch(/already on the board/i);
    expect(body).toMatch(/either side/i);
    expect(body).toMatch(/cannot open an empty slot/i);
  });

  it('states the base-strength addition and that attenuation and attrition consume it', () => {
    const body = helpSectionBody('Key Moments');
    expect(body).toMatch(/added to that figure's base strength/i);
    expect(body).toMatch(/raises the victory points a losing card concedes/i);
    expect(body).toMatch(/loser attenuation and attrition consume it/i);
    expect(body).toMatch(/reduced to zero by a moment leaves the board/i);
  });

  it('states that a moment is not a face-off modifier and never enters the support bonus or its cap', () => {
    const body = helpSectionBody('Key Moments');
    expect(body).toMatch(/not a face-off modifier/i);
    expect(body).toMatch(/never enters the support bonus/i);
    expect(body).toMatch(/\+2 per side per slot cap/i);
    // The support bonus stays the only face-off modifier.
    expect(body).toMatch(/only face-off modifier/i);
  });

  it('states the polarity rules: single-person positive-only, two-person on either participant', () => {
    const body = helpSectionBody('Key Moments');
    expect(body).toMatch(/single-person moment is positive-only/i);
    expect(body).toMatch(/two-person moment is played on either participant/i);
    expect(body).toMatch(/\+N strength on the spirit participant/);
    expect(body).toMatch(/−N on the adversary participant/);
  });

  it('states that the adversary plays moments too under its win-first deterministic policy', () => {
    const body = helpSectionBody('Key Moments');
    expect(body).toMatch(/adversary plays moments too/i);
    expect(body).toMatch(/win-first, deterministic policy/i);
  });

  it('states no open design value: no strength range, deck count or per-figure cap', () => {
    const body = helpSectionBody('Key Moments');
    // The 1–2 strength range, the 10–15 card deck counts and the per-figure cap
    // stay design intent in `docs/key-moments-design.md` (Q3=a), so the help
    // must never present them as shipped rules.
    expect(body).not.toMatch(/1–2|1-2/);
    expect(body).not.toMatch(/10–15|10-15/);
    expect(body).not.toMatch(/one moment per figure|at most one moment|per-figure cap/i);
    // No authored placeholder either: moments are not a build-time flag.
    expect(body).not.toMatch(/\{\{\w+\}\}/);
  });

  it('renders with no placeholder left behind', () => {
    expect(allHelpText()).not.toMatch(/\{\{\w+\}\}/);
    expect(JSON.stringify(helpContentJson)).toContain('Key Moments');
  });
});
