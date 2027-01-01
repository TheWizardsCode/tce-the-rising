/**
 * 1916: The Rising — key-moments docs accuracy (RISE-0MWJHR7NA004R23E, parent
 * RISE-0MWJ74NH1007PB8W).
 *
 * The adversary's moment policy is a **shipped rule** (RISE-0MWJHR4IQ000MHPU):
 * mirrored polarity read from the card as written, a weighted-score judgement
 * against a documented threshold, and a rung that sits **strictly below** the
 * winning-placement rung. This spec pins that the two player-facing sources —
 * the design page and the README — describe that shipped rule, and that the
 * design page no longer advertises the moment mechanic as unshipped design
 * intent, so the docs and the code cannot drift apart.
 *
 * The shipped weights are imported and asserted against what the docs quote: a
 * rebalance of a moment constant without a matching docs update fails here.
 *
 * @module tests/the-rising/the-rising-docs.test
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  MOMENT_DENIAL_VALUE_WEIGHT,
  MOMENT_NET_THRESHOLD,
  MOMENT_STRENGTH_DELTA_WEIGHT,
  MOMENT_VERDICT_FLIP_WEIGHT,
  adversaryChooseMoment,
  scoreMomentPlay,
} from '../../src/TheRisingAdversary';
import { buildRisingHelpSections } from '../../src/TheRisingHelpContent';

function readRepoFile(relativePath: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../../${relativePath}`, import.meta.url)),
    'utf8',
  );
}

const DESIGN = readRepoFile('docs/key-moments-design.md');
const README = readRepoFile('README.md');

/** Extract the design page's § *The adversary's moments* section body. */
function adversarySection(): string {
  const heading = "## The adversary's moments";
  const start = DESIGN.indexOf(heading);
  if (start < 0) {
    throw new Error(`design page must carry the "${heading}" section`);
  }
  const next = DESIGN.indexOf('\n## ', start + heading.length);
  return next < 0 ? DESIGN.slice(start) : DESIGN.slice(start, next);
}

/** Extract the design page's § *The rule* section body. */
function ruleSection(): string {
  const heading = '## The rule';
  const start = DESIGN.indexOf(heading);
  if (start < 0) {
    throw new Error(`design page must carry the "${heading}" section`);
  }
  const next = DESIGN.indexOf('\n## ', start + heading.length);
  return next < 0 ? DESIGN.slice(start) : DESIGN.slice(start, next);
}

/** Extract the README's § *The game* → **Key moments** paragraph block. */
function readmeKeyMoments(): string {
  const heading = '### Key moments';
  const start = README.indexOf(heading);
  if (start < 0) {
    throw new Error(`README must carry the "${heading}" section`);
  }
  const next = README.indexOf('\n### ', start + heading.length);
  return next < 0 ? README.slice(start) : README.slice(start, next);
}

describe('key-moments docs — the shipped adversary rule is documented (AC1/AC2)', () => {
  it('the design page § The adversary’s moments states the shipped rule', () => {
    const section = adversarySection();
    // Rung position: strictly below the winning-placement rung.
    expect(section).toMatch(/strictly below the winning-placement rung/i);
    expect(section).toMatch(/never passed over for a moment/i);
    // Mirrored polarity read from the card as written.
    expect(section).toMatch(/mirrored polarity/i);
    expect(section).toMatch(/read from the card as written/i);
    // Weighted-score judgement against a documented, overridable threshold.
    expect(section).toMatch(/weighted-score judgement/i);
    expect(section).toMatch(/MOMENT_VERDICT_FLIP_WEIGHT/);
    expect(section).toMatch(/MOMENT_STRENGTH_DELTA_WEIGHT/);
    expect(section).toMatch(/MOMENT_DENIAL_VALUE_WEIGHT/);
    expect(section).toMatch(/MOMENT_NET_THRESHOLD/);
  });

  it('the design page banner advertises the adversary policy as shipped, not design intent', () => {
    // The status banner must claim the mechanic (and the adversary rule) ships…
    expect(DESIGN).toMatch(/Status: key moments shipped/i);
    expect(DESIGN).toMatch(/adversary's moment-aware judgement/i);
    // …and the follow-up table records the adversary policy as Shipped…
    expect(DESIGN).toMatch(/Adversary moment policy detail[\s\S]{0,200}Shipped/);
    // …and must not resurrect the retired "no adversary moment policy" claim.
    expect(DESIGN).not.toMatch(/no adversary moment policy/i);
    expect(DESIGN).not.toMatch(/nothing in `src\/` ships moments today/i);
  });

  it('the README § The game Key moments copy matches the shipped rule and links the design page', () => {
    const section = readmeKeyMoments();
    expect(section).toMatch(/never passes over a winning placement to play a\s+moment/i);
    expect(section).toMatch(/weighted-score judgement/i);
    expect(section).toMatch(/mirrored polarity/i);
    // The README keeps the link back to the design page.
    expect(section).toContain('docs/key-moments-design.md');
  });
});

describe('key-moments docs — the documented weights match the shipped constants (AC1)', () => {
  it('the shipped moment weights and threshold are the documented defaults', () => {
    // The numeric defaults recorded by the design page and the balance report.
    expect(MOMENT_VERDICT_FLIP_WEIGHT).toBe(2);
    expect(MOMENT_STRENGTH_DELTA_WEIGHT).toBe(1);
    expect(MOMENT_DENIAL_VALUE_WEIGHT).toBe(1);
    expect(MOMENT_NET_THRESHOLD).toBe(1);

    // The design page quotes the same three-term formula and the shipped `0`
    // threshold, so a rebalance without a docs update fails here.
    const section = adversarySection();
    expect(section).toMatch(/verdict flip/i);
    expect(section).toMatch(/strength delta/i);
    expect(section).toMatch(/denial-like value/i);
    expect(section).toMatch(/MOMENT_NET_THRESHOLD\s*`?,\s*shipped\s+`?1/i);
  });

  it('the docs describe the two live exports the rule is built from', () => {
    // A weak but real contract check: the exported chooser and score function
    // the design page names still exist as callable functions (the behaviour is
    // pinned by the moment policy spec).
    expect(typeof scoreMomentPlay).toBe('function');
    expect(typeof adversaryChooseMoment).toBe('function');
  });
});

/**
 * Key-moments copy guard (RISE-0MWEZ0CMM0077MKM AC4).
 *
 * Pins the *confirmed rule* this item added to the GDD — README § *The game*
 * and the companion design page — so an edit to either document cannot drop an
 * invariant the producer decided. AC4's "marks the mechanic design-only" clause
 * predates the follow-up items that shipped the mechanic
 * (RISE-0MWJ74D7Z001TDJ3 and siblings), so the status marker is pinned in its
 * current, truthful state ("shipped") — the same variance the audit accepted
 * for AC2. What the guard still forbids is an *unmarked* page: the banner must
 * name the shipped state explicitly, and no retired "design-only / not
 * implemented" wording may return while the mechanic ships.
 */
describe('key-moments docs — the confirmed rule invariants are pinned (AC4)', () => {
  it('the design page exists and points back at the GDD item it came from', () => {
    expect(DESIGN).toMatch(/^# Key moments \(design\)/m);
    expect(DESIGN).toContain('RISE-0MWEZ0CMM0077MKM');
  });

  it('the design page status banner names the shipped state explicitly', () => {
    expect(DESIGN).toMatch(/Status: key moments shipped/i);
    // The retired design-only banner must not come back while the mechanic
    // ships — a page that read as unshipped would contradict the rulebook.
    expect(DESIGN).not.toMatch(/design-only/i);
    expect(DESIGN).not.toMatch(/not implemented/i);
  });

  it('the README links the design page from its Key moments section', () => {
    expect(readmeKeyMoments()).toContain('(docs/key-moments-design.md)');
  });

  it('the README Key moments copy states every agreed invariant', () => {
    const section = readmeKeyMoments();
    // Own moments deck per side; a draw may yield either kind of card.
    expect(section).toMatch(/\*\*own moments deck\*\*/i);
    expect(section).toMatch(/either a\s+figure or a moment/i);
    // Playing a moment is the turn's single action, replacing the others.
    expect(section).toMatch(/single action/i);
    expect(section).toMatch(/replaces draw, play or\s+discard/i);
    // Placement: a timeline slot under the single-year window, never a contest,
    // one moment per slot.
    expect(section).toMatch(/timeline slot/i);
    expect(section).toMatch(/single-year window/i);
    expect(section).toMatch(/\[year, year\]/i);
    expect(section).toMatch(/moment cannot contest/i);
    expect(section).toMatch(/one moment per slot/i);
    // Effect: every allied character on the slot is lifted, the key figure's
    // printed strength doubles and the named enemy loses the authored value.
    expect(section).toMatch(/every allied character on that slot/i);
    expect(section).toMatch(/key figure[\s\S]{0,160}double/i);
    expect(section).toMatch(/named enemy[\s\S]{0,160}loses the authored value/i);
    // Not a character (no wall credit, no support), not a face-off modifier.
    expect(section).toMatch(/not a character/i);
    expect(section).toMatch(/never counts towards the whole-timeline\s+wall/i);
    expect(section).toMatch(/never lends support/i);
    expect(section).toMatch(/not a\s+face-off modifier/i);
    expect(section).toMatch(/never enters the support bonus/i);
    // Single-person moments are positive-only; polarity is read from the card.
    expect(section).toMatch(/single-person\*\* moment is \*\*positive-only/i);
    expect(section).toMatch(/polarity is read from the card's own side/i);
    // An undefended moment is swept with no battle.
    expect(section).toMatch(/swept from play[\s\S]{0,80}no battle/i);
    // Both sides play moments; the adversary follows its weighted judgement.
    expect(section).toMatch(/The\s+adversary plays moments too/i);
    expect(section).toMatch(/weighted-score judgement/i);
    expect(section).toMatch(/mirrored polarity/i);
  });

  it('the design page § The rule states the concession polarity (RISE-0MY9CVSG3001I9Y5)', () => {
    const section = ruleSection();
    expect(section).toMatch(/concession`?\*?\*?\s+moment/i);
    expect(section).toMatch(/spirit-side/i);
    expect(section).toMatch(/every adversary on the slot/i);
    expect(section).toMatch(/concession-sides-mismatch/);
  });

  it('the README Key moments copy states the concession polarity (RISE-0MY9CVSG3001I9Y5)', () => {
    const section = readmeKeyMoments();
    expect(section).toMatch(/concession`?\*?\*?\s+moment/i);
    expect(section).toMatch(/spirit-side/i);
    expect(section).toMatch(/every adversary on the slot/i);
  });

  it('the design page § The rule states the same invariants', () => {
    const section = ruleSection();
    expect(section).toMatch(/\*\*own moments deck\*\*/i);
    expect(section).toMatch(/either a figure or a moment/i);
    expect(section).toMatch(/single action/i);
    // Placement under the single-year window, never a contest, one per slot.
    expect(section).toMatch(/timeline slot/i);
    expect(section).toMatch(/single-year window/i);
    expect(section).toMatch(/\[year, year\]/i);
    expect(section).toMatch(/cannot contest/i);
    expect(section).toMatch(/one moment per slot/i);
    // The allied aura, the key-figure doubling and the named-enemy debuff.
    expect(section).toMatch(/allied/i);
    expect(section).toMatch(/key figure[\s\S]{0,160}double/i);
    expect(section).toMatch(/named enemy[\s\S]{0,160}loses/i);
    // Not a character (no wall credit, no support), not a face-off modifier.
    expect(section).toMatch(/not a character/i);
    expect(section).toMatch(/not a\s+face-off modifier/i);
    expect(section).toMatch(/never enters the support bonus/i);
    expect(section).toMatch(/positive-only/i);
    // The no-battle sweep.
    expect(section).toMatch(/no battle/i);
    expect(section).toMatch(/swept/i);
    // Both sides play moments.
    expect(section).toMatch(/The\s+adversary plays moments too/i);
  });
});

/**
 * The turn driver's own code comments are documentation too (AC6,
 * RISE-0MWJ74NH1007PB8W). The `decision === 'moment'` branch once claimed
 * "There is no adversary play-moment state transition yet", which stopped being
 * true when the `adversary-play-moment` transition shipped in
 * `src/TheRisingState.ts`. A stale comment invites the next reader to
 * reimplement the seam that already exists, so the retired claim is pinned out
 * and the seam that applies the transition is pinned in.
 */
describe('key-moments docs — the turn driver names the shipped moment seam (AC6)', () => {
  const ADVERSARY = readRepoFile('src/TheRisingAdversary.ts');
  const TURN_CONTROLLER = readRepoFile('src/scenes/TheRisingTurnController.ts');

  it('the state machine ships the adversary play-moment transition', () => {
    // The seam the driver's comment must point at is real, not a claim.
    expect(readRepoFile('src/TheRisingState.ts')).toContain("'adversary-play-moment'");
  });

  it('the decision branch no longer claims the transition is missing', () => {
    expect(ADVERSARY).not.toMatch(/no adversary play-moment state transition/i);
    // The comment still states the invariant it always did: this branch returns
    // the state unchanged and carries the play on the result.
    expect(ADVERSARY).toMatch(/the state is unchanged/i);
  });

  it('the decision branch names the controller seam that applies the transition', () => {
    expect(ADVERSARY).toMatch(/TheRisingTurnController/);
    expect(ADVERSARY).toMatch(/applies the `adversary-play-moment` transition/);
    // …and that seam really emits the transition, so the pointer cannot rot
    // silently into a second stale claim.
    expect(TURN_CONTROLLER).toContain("type: 'adversary-play-moment'");
  });
});

// ── Slot-bound moment rule copy (RISE-0MX0J5QPK006FPCE contract slice) ─────
//
// The documentation sweep (RISE-0MX0J5WGE003P3L6) rewrote the README, the
// design page and the in-game Help copy for the slot-bound moment rule
// (RISE-0MV5QQZDD00112QN), so these contract assertions are live.

describe('key-moments docs — the slot-bound moment rule is documented (contract)', () => {
  it('the README Key moments copy states the slot-bound rule, aura, sweep and cap', () => {
    const section = readmeKeyMoments();

    // Placement: a moment is a slot card placed under the character year rules.
    expect(section).toMatch(/timeline slot/i);
    expect(section).toMatch(/year/i);
    // Effect: every allied character on the slot is lifted.
    expect(section).toMatch(
      /all(?:ied| your)? characters on (?:that|the|its) slot|every allied character on (?:that|the|its) slot/i,
    );
    // Producer decision Q3(c): the key figure's printed strength is doubled.
    expect(section).toMatch(/key figure[\s\S]{0,160}double|double[\s\S]{0,80}key figure/i);
    // Producer decision Q1: the named enemy loses the authored value.
    expect(section).toMatch(/named enemy[\s\S]{0,160}(?:loses|reduced|shav|−|minus)/i);
    // No-battle sweep when the enemy takes an undefended moment slot.
    expect(section).toMatch(/no battle|without (?:a )?battle/i);
    expect(section).toMatch(/sweep|swept/i);
    // One moment per slot.
    expect(section).toMatch(
      /one moment (?:per|may occupy|in) (?:a |each )?slot|at most one moment (?:per|in|on) (?:a |each )?slot|a slot (?:holds|may hold) at most one moment/i,
    );
  });

  it('the design page rule section states the slot-bound rule and retires the figure-attached claims', () => {
    const section = ruleSection();

    expect(section).toMatch(
      /single[- ]year|year of the moment|\[year, year\]|both (?:its )?birth and death year/i,
    );
    expect(section).toMatch(/allied/i);
    expect(section).toMatch(/key figure[\s\S]{0,160}double|double[\s\S]{0,80}key figure/i);
    expect(section).toMatch(/named enemy/i);
    expect(section).toMatch(/no battle|without (?:a )?battle/i);
    expect(section).toMatch(/sweep|swept/i);
    expect(section).toMatch(
      /one moment (?:per|may occupy|in) (?:a |each )?slot|at most one moment (?:per|in|on) (?:a |each )?slot|a slot (?:holds|may hold) at most one moment/i,
    );

    // The retired figure-attached wording must not survive the sweep.
    expect(DESIGN).not.toMatch(/slots hold figures, not moments/i);
    expect(DESIGN).not.toMatch(/never opens an empty slot/i);
  });
});

/**
 * The in-game Help → Key Moments copy and `src/help-content.json` must move
 * together (RISE-0MX0J5WGE003P3L6 AC3): the JSON file is the authored copy and
 * {@link buildRisingHelpSections} adapts it for the help panel, so both must
 * state the slot-bound rule and the How to Play cross-reference must not keep
 * the retired figure-attached wording.
 */
describe('key-moments docs — the in-game Help copy and help-content.json move together (AC3)', () => {
  const HELP_JSON = readRepoFile('src/help-content.json');

  it('the raw help-content.json Key Moments body states the slot-bound rule', () => {
    const parsed = JSON.parse(HELP_JSON) as {
      sections: readonly { heading: string; body: string }[];
    };
    const section = parsed.sections.find((candidate) => candidate.heading === 'Key Moments');
    if (!section) {
      throw new Error('help-content.json must carry a "Key Moments" section');
    }

    expect(section.body).toMatch(/timeline slot/i);
    expect(section.body).toMatch(/single-year window/i);
    expect(section.body).toMatch(/every allied character on that slot/i);
    expect(section.body).toMatch(/key figure[\s\S]{0,160}doubl/i);
    expect(section.body).toMatch(/named enemy[\s\S]{0,160}loses/i);
    expect(section.body).toMatch(/at most one moment/i);
    expect(section.body).toMatch(/no battle/i);
    expect(section.body).toMatch(/not a character/i);
    expect(section.body).toMatch(/never counts toward the whole-timeline wall/i);
  });

  it('the adapted Help → Key Moments section carries the same slot-bound wording', () => {
    const sections = buildRisingHelpSections();
    const adapted = sections.find((section) => section.heading === 'Key Moments');
    if (!adapted?.body) {
      throw new Error('the adapted help content must carry a "Key Moments" section');
    }

    expect(adapted.body).toMatch(/timeline slot/i);
    expect(adapted.body).toMatch(/single-year window/i);
    expect(adapted.body).toMatch(/every allied character on that slot/i);
    expect(adapted.body).toMatch(/key figure[\s\S]{0,160}doubl/i);
    expect(adapted.body).toMatch(/named enemy[\s\S]{0,160}loses/i);
    expect(adapted.body).toMatch(/at most one moment/i);
    expect(adapted.body).toMatch(/no battle/i);
    expect(adapted.body).toMatch(/not a character/i);
    expect(adapted.body).toMatch(/never counts toward the whole-timeline wall/i);

    // The How to Play cross-reference names the slot-bound rule too.
    const howTo = sections.find((section) => section.heading === 'How to Play');
    expect(howTo?.body).toMatch(/placed onto a timeline slot and lifts every allied character/i);
    expect(HELP_JSON).not.toMatch(/changes a figure's base strength/);
  });
});
