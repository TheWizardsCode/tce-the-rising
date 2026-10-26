/**
 * 1916: The Rising — player-facing rules copy in the README
 * (RISE-0MVLJE04R001BR4G).
 *
 * The README is the maintained rules reference outside the game, so it must
 * state the delivered rules: **ordered placement** on the **shared timeline**
 * (non-decreasing death years across the whole board — player *and* adversary
 * cards — with gaps and equal death years allowed, no re-sorting, and the
 * constraining card named from either side) and the **discard** action (consumes
 * the turn, face-up discard pile, draw again next turn, legal during the grace
 * turn). The copy is the deliverable, so these assertions read the committed
 * README by section rather than grepping an arbitrary phrase.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ADVERSARIES } from '../../src/TheRisingContent';
import {
  describeOrderingViolations,
  figureToBoardCard,
  findOrderingViolations,
} from '../../src/TheRisingOrdering';

const README = readFileSync(
  fileURLToPath(new URL('../../README.md', import.meta.url)),
  'utf-8',
);

/**
 * The body of a `###` section, up to the next `##`/`###` heading.
 *
 * Throws when the heading is missing so a renamed section fails loudly rather
 * than silently asserting against an empty string.
 */
function section(heading: string): string {
  const marker = `### ${heading}`;
  const start = README.indexOf(marker);
  if (start === -1) {
    throw new Error(`README section "${heading}" not found`);
  }
  const rest = README.slice(start + marker.length);
  const nextHeading = rest.search(/\n#{2,3} /);
  const body = nextHeading === -1 ? rest : rest.slice(0, nextHeading);
  // Collapse the prose wrapping so assertions match phrases, not line breaks.
  return body.replace(/\s+/g, ' ').toLowerCase();
}

describe('README rules copy (RISE-0MVLJE04R001BR4G)', () => {
  it('states ordered placement in the core loop', () => {
    const coreLoop = section('Core loop');

    expect(coreLoop).toMatch(/placement is \*\*ordered\*\*/);
    expect(coreLoop).toMatch(/non-decreasing order left/);
    expect(coreLoop).toMatch(/empty slots \(gaps\) and equal death/);
    expect(coreLoop).toMatch(/never re-sorted/);
    // The rule is board-scoped: either side's cards constrain a placement.
    expect(coreLoop).toMatch(/shared timeline/);
    expect(coreLoop).toMatch(/whole board/);
    expect(coreLoop).toMatch(/whichever side placed them/);
    // The retired per-side claim must be gone.
    expect(coreLoop).not.toMatch(/adversary's row never constrains/);
    expect(coreLoop).not.toMatch(/your occupied slots/);
    // The highlight/rejection behaviour the rule produces in the UI.
    expect(coreLoop).toMatch(/not highlighted/);
    expect(coreLoop).toMatch(/rejected with a reason/);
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
  });

  it('states the adversary obeys ordered placement and discards only when stuck', () => {
    const adversary = section('The adversary');

    expect(adversary).toMatch(/ordered-placement/);
    expect(adversary).toMatch(/discards/);
    expect(adversary).toMatch(/no hand card has a legal ordered placement/);
  });

  it('contains no free-placement claim anywhere', () => {
    expect(README).not.toMatch(/placement is free/i);
    expect(README).not.toMatch(/free placement/i);
    expect(README).not.toMatch(/any free slot/i);
  });
});

/**
 * The contemporary-only contest rule (RISE-0MVLKANYR001KJF8 AC3).
 *
 * The README is the maintained rules reference outside the game, so it must
 * state the rule the code enforces: birth-year semantics (the `dateRange.from`
 * birth year, circa-marked when estimated), the **symmetric** coexistence gate
 * with the inclusive `birth + 18` → `min(birth + 70, death)` adult windows, and
 * the **void-slot legacy guard** that resolves an impossible pair without a
 * battle, VP or removal.
 */
describe('README contemporary-contest copy (RISE-0MVLKANYR001KJF8)', () => {
  it('defines the adult window and its inclusive boundaries', () => {
    const contest = section('Who may contest a slot');

    expect(contest).toMatch(/adult lifetime/);
    expect(contest).toMatch(/birth \+ 18/);
    expect(contest).toMatch(/min\(birth \+ 70, death\)/);
    expect(contest).toMatch(/inclusive/);
    expect(contest).toMatch(/boundary year/);
    expect(contest).toMatch(/died before turning eighteen/);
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
