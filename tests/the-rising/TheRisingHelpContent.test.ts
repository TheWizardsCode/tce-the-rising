/**
 * Help copy for all three play progression mechanics (RISE-0MVM8CU5F00909WK,
 * RISE-0MVPXOG5S007Y1SS).
 *
 * The epic ships three build-time mechanics (`latestDeath`,
 * `progressiveFaceOff` and `instantFaceOff`), so the in-game help must describe
 * all three and name the one the build actually plays. These tests pin that
 * contract:
 *
 * - all three mechanics are documented, with the rules that belong to each,
 * - the active mechanic is interpolated from the live flag (never hard-coded),
 * - the figures quoted in the copy come from the live rules constants, so the
 *   help cannot drift from the implementation,
 * - the legacy `latestDeath` copy is still accurate (it is not deleted, and it
 *   is explicitly qualified rather than presented as the only rule set),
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
import { FACE_OFF_VP_PER_STRENGTH } from '../../src/TheRisingRules';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';
import helpContentJson from '../../src/help-content.json';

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

  it('documents a Progression Mechanics section between Supporting Actors and Saving', () => {
    expect(THERISING_HELP_HEADINGS).toContain('Progression Mechanics');
    const index = THERISING_HELP_HEADINGS.indexOf('Progression Mechanics');
    expect(THERISING_HELP_HEADINGS[index - 1]).toBe('Supporting Actors');
    expect(THERISING_HELP_HEADINGS[index + 1]).toBe('Saving and Resuming');
  });

  it('describes all three mechanics by name', () => {
    const text = allHelpText();
    expect(text).toContain('latestDeath');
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
    expect(text).toMatch(/cascades until slot 0 is uncontested or empty/);
    // The end condition and the strategic-sacrifice objective are named.
    expect(text).toMatch(/same end condition/);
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
    setProgressionMechanicOverride('latestDeath');
    const legacy = allHelpText();
    expect(legacy).toContain('This build plays latestDeath.');
    expect(legacy).not.toContain('This build plays progressiveFaceOff.');

    setProgressionMechanicOverride('progressiveFaceOff');
    expect(allHelpText()).toContain('This build plays progressiveFaceOff.');
  });

  it('documents the progressiveFaceOff rules it claims: immediate face-off, both-card slot-0 VP, shift and cascade, last-slot end', () => {
    const text = allHelpText();
    // Immediate per-slot resolution with no grace turn or end-of-board beat.
    expect(text).toMatch(/resolves the moment it is formed/);
    expect(text).toMatch(/no grace turn, no end-of-board resolution and no clock/);
    // The loser is removed and the winner scores the loser's strength.
    expect(text).toMatch(/loser's card is removed/);
    expect(text).toMatch(/scores the loser's strength/);
    // Slot-0 both-card VP, both cards cleared and the timeline shifting left.
    expect(text).toMatch(/slot 0 resolves, the winner additionally scores\s+its own card's strength/);
    expect(text).toMatch(/timeline shifts one slot|shifts one slot towards the present/);
    expect(text).toMatch(/cascading until\s+slot 0 is uncontested or empty/);
    // The new end condition, including "the deck need not be empty".
    expect(text).toMatch(/occupies the\s+last \(rightmost\) slot/);
    expect(text).toMatch(/deck need not be empty/);
  });

  it('quotes the live rules constants rather than hard-coded figures', () => {
    const values = defaultRisingHelpValues();
    expect(values.boardSlotCount).toBe(BOARD_SLOT_COUNT);
    expect(values.handCap).toBe(HAND_CAP);
    expect(values.finalYear).toBe(RISING_FINAL_YEAR);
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
    expect(text).toContain('fills all 7 of its board slots');
    expect(text).toContain('9-card cap');
    expect(text).toContain('3 victory point per point of strength');
  });

  it('keeps the latestDeath copy accurate and explicitly qualified', () => {
    const text = allHelpText();
    // The legacy round-end rule is still documented, but attributed to its mechanic.
    expect(text).toMatch(/Under the `latestDeath` progression mechanic, when a side has filled all five/);
    expect(text).toMatch(/one placement-only grace turn/);
    expect(text).toMatch(/Rising Clock/);
    expect(text).toMatch(/most victory points wins/);
    // The win condition is no longer stated as clock-only.
    expect(text).toMatch(/under `progressiveFaceOff` it ends when one side occupies the last slot/);
  });

  it('authors the mechanic names and figures behind placeholders in the JSON copy', () => {
    const raw = JSON.stringify(helpContentJson);
    // The active mechanic is a placeholder, never a literal in the JSON.
    expect(raw).not.toContain('This build plays latestDeath.');
    expect(raw).not.toContain('This build plays progressiveFaceOff.');
    expect(raw).toContain('{{progressionMechanic}}');
    expect(raw).toContain('{{handCap}}');
    expect(raw).toContain('{{boardSlotCount}}');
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
