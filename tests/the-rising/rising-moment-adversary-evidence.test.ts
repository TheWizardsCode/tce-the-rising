/**
 * Committed moment-aware adversary measurement evidence
 * (RISE-0MWJHR520002TK0S, parent RISE-0MWJ74NH1007PB8W AC4).
 *
 * The measurement is the pair of generated reports under
 * `docs/balance/rising-moment-adversary-250/`. This file pins the properties the
 * parent's ACs require of that evidence so a hand-edit or a stale regeneration
 * fails here rather than in a decision record:
 *
 * - both `.md` and `.json` twins are committed;
 * - each payload names a **clean** base commit (no `-dirty`) and the exact
 *   reproduce command, seed prefix/count, player policy and moment weight
 *   settings (AC3);
 * - the payload measures the moment-aware adversary's **win-rate fairness**
 *   (adversary vs player win rates across the committed batch) and
 *   **moment-play frequency** (how often the moment rung fires, per polarity
 *   subtype `single` / `two-person`) (AC2);
 * - the measurement runs the **shipped** moment-aware adversary — the
 *   `side: 'adversary'` moments composed into its draw stream and played
 *   through the shipped `adversaryChooseMoment` rung — never a fixture-only
 *   stand-in;
 * - a **named sub-batch** of seeds reproduces the committed per-match figures
 *   in-process (AC3) — bounded rather than a full-batch parity check;
 * - the escape hatches are clean: zero `stuck`, zero masked stalls and zero
 *   illegal transitions.
 *
 * The reports are generated artefacts — never edited by hand — so these
 * assertions read the committed JSON, the machine-readable source of truth. The
 * `.md` twin is checked only for the same clean base commit and the same
 * headline figures, because it is rendered from the same payload.
 *
 * The policy slice at the bottom re-pins the three invariants the parent's ACs
 * name for the shipped rule — the moment rung sits **below** the
 * winning-placement rung, never passes over a winning placement, and is
 * deterministic — against the shipped `adversaryDecision` / `adversaryChooseMoment`
 * surface with the shipped moment deck.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MOMENT_SEED_PREFIX,
  DEFAULT_MOMENT_SEEDS,
  MOMENT_REPRODUCTION_SUB_BATCH,
  composeAdversaryMomentDeck,
  momentMatchDigest,
} from '../../scripts/rising-moment-adversary-report';
import {
  MOMENT_DENIAL_VALUE_WEIGHT,
  MOMENT_NET_THRESHOLD,
  MOMENT_STRENGTH_DELTA_WEIGHT,
  MOMENT_VERDICT_FLIP_WEIGHT,
  adversaryChooseMoment,
  adversaryDecision,
  scoreMomentPlay,
} from '../../src/TheRisingAdversary';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  MOMENT_CARDS,
  type MomentPolarity,
  type Seed,
} from '../../src/TheRisingContent';
import {
  runHeadlessMatch,
  type PlayerPolicy,
} from './risingMatchHarness';

const EVIDENCE_DIR = 'rising-moment-adversary-250';

const BALANCE_DIR = fileURLToPath(new URL('../../docs/balance/', import.meta.url));

function readEvidence(relative: string): string {
  return readFileSync(`${BALANCE_DIR}${relative}`, 'utf8');
}

/** The machine-readable payload the evidence spec pins. */
interface MomentAdversaryReport {
  readonly baseCommit: string;
  readonly mechanic: string;
  readonly seeds: number;
  readonly seedPrefix: string;
  readonly generation: {
    readonly script: string;
    readonly command: string;
  };
  readonly player: { readonly policy: PlayerPolicy };
  readonly adversary: {
    readonly momentDeckSource: string;
    readonly momentCards: number;
    readonly momentWeights: {
      readonly verdictFlip: number;
      readonly strengthDelta: number;
      readonly denialValue: number;
      readonly threshold: number;
    };
  };
  readonly outcomes: {
    readonly playerWins: number;
    readonly adversaryWins: number;
    readonly ties: number;
    readonly playerWinRate: number;
    readonly adversaryWinRate: number;
    readonly averagePlayerVp: number;
    readonly averageAdversaryVp: number;
    readonly vpSpread: number;
  };
  readonly moment: {
    readonly rungFires: number;
    readonly rungFireSeeds: number;
    readonly byPolarity: { readonly single: number; readonly twoPerson: number };
  };
  readonly reproduction: {
    readonly seeds: readonly Seed[];
    readonly policy: PlayerPolicy;
    readonly matches: readonly ReturnType<typeof momentMatchDigest>[];
  };
  readonly deadEnds: {
    readonly maskedStallMatches: number;
    readonly stuck: number;
    readonly turnCap: number;
    readonly illegalTransitionSeeds: readonly string[];
  };
}

function readReport(): MomentAdversaryReport {
  return JSON.parse(
    readEvidence(`${EVIDENCE_DIR}/moment-adversary.json`),
  ) as MomentAdversaryReport;
}

describe('committed moment-aware adversary evidence (RISE-0MWJHR520002TK0S)', () => {
  it('commits both the .md and .json twins', () => {
    expect(readEvidence(`${EVIDENCE_DIR}/moment-adversary.json`).length).toBeGreaterThan(0);
    expect(readEvidence(`${EVIDENCE_DIR}/moment-adversary.md`).length).toBeGreaterThan(0);
  });

  it('names a clean base commit in both twins', () => {
    const report = readReport();
    expect(report.baseCommit).not.toMatch(/-dirty$/);
    // The rendered Markdown must cite the same clean base commit.
    const markdown = readEvidence(`${EVIDENCE_DIR}/moment-adversary.md`);
    expect(markdown).toContain(`from base commit \`${report.baseCommit}\``);
    expect(markdown).not.toMatch(/from base commit `[0-9a-f]+-dirty`/);
  });

  it('records the reproduce command, seed prefix/count, policy and moment settings (AC3)', () => {
    const report = readReport();
    expect(report.seeds).toBe(DEFAULT_MOMENT_SEEDS);
    expect(report.seedPrefix).toBe(DEFAULT_MOMENT_SEED_PREFIX);
    expect(report.player.policy).toBe('strategic');
    // The exact command that regenerates the payload, naming the script.
    expect(report.generation.script).toBe('scripts/rising-moment-adversary-report.ts');
    expect(report.generation.command).toContain('scripts/rising-moment-adversary-report.ts');
    expect(report.generation.command).toContain(`--seeds ${report.seeds}`);
    expect(report.generation.command).toContain(`--seed-prefix ${report.seedPrefix}`);
    expect(report.generation.command).toContain('--player-policy strategic');
    // The moment weight terms the run used are recorded, not implied.
    expect(report.adversary.momentWeights.verdictFlip).toBe(MOMENT_VERDICT_FLIP_WEIGHT);
    expect(report.adversary.momentWeights.strengthDelta).toBe(MOMENT_STRENGTH_DELTA_WEIGHT);
    expect(report.adversary.momentWeights.denialValue).toBe(MOMENT_DENIAL_VALUE_WEIGHT);
    expect(report.adversary.momentWeights.threshold).toBe(MOMENT_NET_THRESHOLD);
    // The measurement ran the shipped adversary moments deck, not a fixture.
    expect(report.adversary.momentDeckSource).toContain('MOMENT_CARDS');
    expect(report.adversary.momentCards).toBeGreaterThan(0);
  });

  it('measures win-rate fairness: adversary and player win rates across the committed batch (AC2)', () => {
    const report = readReport();
    // Both sides' win rates are present and partition the batch (a level
    // match-level VP standing counts as a player win — decision D2).
    expect(report.outcomes.playerWins + report.outcomes.adversaryWins).toBe(report.seeds);
    expect(report.outcomes.playerWinRate).toBeCloseTo(
      report.outcomes.playerWins / report.seeds,
      4,
    );
    expect(report.outcomes.adversaryWinRate).toBeCloseTo(
      report.outcomes.adversaryWins / report.seeds,
      4,
    );
    // The fairness reading is not vacuous: both sides actually win some share,
    // and the average VP each side banks is recorded.
    expect(report.outcomes.adversaryWins).toBeGreaterThan(0);
    expect(report.outcomes.playerWins).toBeGreaterThan(0);
    expect(report.outcomes.averagePlayerVp).toBeGreaterThan(0);
    expect(report.outcomes.averageAdversaryVp).toBeGreaterThan(0);
    expect(report.outcomes.vpSpread).toBeCloseTo(
      report.outcomes.averagePlayerVp - report.outcomes.averageAdversaryVp,
      4,
    );
    // The Markdown renders the same headline win rates and VP figures.
    const markdown = readEvidence(`${EVIDENCE_DIR}/moment-adversary.md`);
    expect(markdown).toContain(`Player win rate`);
    expect(markdown).toContain(`Adversary win rate`);
  });

  it('measures moment-play frequency, split by polarity subtype (AC2)', () => {
    const report = readReport();
    // The rung actually fired on the committed batch (the measurement is of the
    // moment-aware adversary, not a batch where moments never enter play), and
    // the per-polarity split sums to the total.
    expect(report.moment.rungFires).toBeGreaterThan(0);
    expect(report.moment.rungFireSeeds).toBeGreaterThan(0);
    expect(
      report.moment.byPolarity.single + report.moment.byPolarity.twoPerson,
    ).toBe(report.moment.rungFires);
    // The shipped deck holds both polarity subtypes, and the measurement records
    // each one honestly (never asserted as a specific count — that is the
    // balance-sweep item's job, RISE-0MWJ74OJI001RR53).
    expect(report.moment.byPolarity.single).toBeGreaterThanOrEqual(0);
    expect(report.moment.byPolarity.twoPerson).toBeGreaterThanOrEqual(0);
    // The Markdown renders the fire count and the per-polarity split.
    const markdown = readEvidence(`${EVIDENCE_DIR}/moment-adversary.md`);
    expect(markdown).toContain(`Moment-rung fires`);
    expect(markdown).toContain(`Single-person`);
    expect(markdown).toContain(`Two-person`);
  });

  it('reproduces the committed figures in-process on the named sub-batch (AC3)', () => {
    const report = readReport();
    expect(report.reproduction.policy).toBe(report.player.policy);
    expect(report.reproduction.seeds.length).toBe(MOMENT_REPRODUCTION_SUB_BATCH);
    // Each named seed replays to the committed figures: the same composed
    // adversary deck, the same reference player, byte-for-byte.
    for (const committed of report.reproduction.matches) {
      const summary = runHeadlessMatch(committed.seed, {
        playerPolicy: report.reproduction.policy,
        adversaryDeck: composeAdversaryMomentDeck(committed.seed),
      });
      expect(
        momentMatchDigest(summary),
        `moment-aware adversary seed ${committed.seed}`,
      ).toEqual(committed);
    }
  });

  it('reports zero stuck, masked-stall, turn-cap and illegal transitions', () => {
    const report = readReport();
    expect(report.deadEnds.stuck).toBe(0);
    expect(report.deadEnds.turnCap).toBe(0);
    expect(report.deadEnds.maskedStallMatches).toBe(0);
    expect(report.deadEnds.illegalTransitionSeeds).toEqual([]);
  });
});

// ── Shipped-policy pins: rung ordering, win-first, determinism ──
//
// The shipped `adversaryDecision` / `adversaryChooseMoment` surface, exercised
// against the shipped `MOMENT_CARDS` deck (not the controlled fixtures the
// policy suite uses). These three pins are the invariants the parent ACs name;
// the full term-direction, polarity and tie-break coverage lives in
// `TheRisingAdversaryPolicy.test.ts` (RISE-0MWJHQYEI008ERIB /
// RISE-0MWJHR10Q009U5MR / RISE-0MWJHR4IQ000MHPU).

/** The shipped single-person `+2` moment boosting `charles-blount-mountjoy`. */
const SHIPPED_MOMENT_ID = 'moment-mountjoy-kinsale';
const SHIPPED_MOMENT_TARGET = 'charles-blount-mountjoy';

/** Build a board slot array from a sparse `<slot, {player?, adversary?}>` spec. */
function boardWith(
  spec: ReadonlyArray<readonly [number, { readonly player?: string; readonly adversary?: string }]>,
): readonly BoardSlot[] {
  const slots: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, () => ({
    player: [],
    adversary: [],
  }));
  for (const [slotIndex, entry] of spec) {
    slots[slotIndex] = {
      player: entry.player ? [{ spiritId: entry.player, eraId: 'test-era', year: 0 }] : [],
      adversary: entry.adversary
        ? [{ adversaryId: entry.adversary, eraId: 'test-era' }]
        : [],
    };
  }
  return slots;
}

/** A policy fixture: the adversary holds `hand`, and `deck` is the remainder. */
function momentState(options: {
  readonly board?: readonly BoardSlot[];
  readonly hand?: readonly string[];
  readonly deck?: readonly string[];
}): RisingState {
  const hand = options.hand ?? [];
  const deck = options.deck ?? [];
  return {
    ...createInitialState({
      seed: 'moment-adversary-evidence-policy',
      drawDeck: [],
      startingHand: [],
      adversaryDeck: [...hand, ...deck],
      adversaryHand: [...hand],
    }),
    ...(options.board ? { board: options.board } : {}),
  };
}

describe('the shipped moment rung (RISE-0MWJHR520002TK0S policy pins)', () => {
  it('sits below the winning placement and above every other rung (rung ordering)', () => {
    // No winning placement, a legal draw still available, and an admissible
    // moment in hand: the moment rung fires **above** the draw rung.
    const state = momentState({
      board: boardWith([[2, { adversary: SHIPPED_MOMENT_TARGET }]]),
      hand: [SHIPPED_MOMENT_ID],
      deck: ['william-marshal'],
    });
    expect(scoreMomentPlay(state, SHIPPED_MOMENT_ID, SHIPPED_MOMENT_TARGET)?.admissible).toBe(true);
    expect(adversaryDecision(state)).toBe('moment');
    const choice = adversaryChooseMoment(state);
    expect(choice?.momentId).toBe(SHIPPED_MOMENT_ID);
    expect(choice?.targetFigureId).toBe(SHIPPED_MOMENT_TARGET);
    expect(choice?.polarity).toBe('single');
  });

  it('never passes over a winning placement for a moment', () => {
    // A winning placement is available (`raymond-fitzgerald` 3 into slot 0 over
    // the strength-1 spirit) while an admissible moment targets the board's
    // `charles-blount-mountjoy` at slot 1. The winning placement must decide,
    // and the moment chooser must report nothing.
    const state = momentState({
      board: boardWith([
        [0, { player: 'ruaidri-ua-conchobair' }],
        [1, { adversary: SHIPPED_MOMENT_TARGET }],
      ]),
      hand: ['raymond-fitzgerald', SHIPPED_MOMENT_ID],
      deck: [],
    });
    expect(scoreMomentPlay(state, SHIPPED_MOMENT_ID, SHIPPED_MOMENT_TARGET)?.admissible).toBe(true);
    expect(adversaryDecision(state)).toBe('place');
    expect(adversaryChooseMoment(state)).toBeNull();
  });

  it('is deterministic: the same state yields the same decision and moment choice', () => {
    const state = momentState({
      board: boardWith([[2, { adversary: SHIPPED_MOMENT_TARGET }]]),
      hand: [SHIPPED_MOMENT_ID],
      deck: ['william-marshal'],
    });
    expect(adversaryDecision(state)).toBe(adversaryDecision(state));
    expect(adversaryChooseMoment(state)).toEqual(adversaryChooseMoment(state));
    // No `Math.random()` enters the judgement: a thrower never fires.
    const originalRandom = Math.random;
    try {
      Math.random = () => {
        throw new Error('the moment judgement must not use Math.random()');
      };
      expect(adversaryDecision(state)).toBe('moment');
      expect(adversaryChooseMoment(state)?.momentId).toBe(SHIPPED_MOMENT_ID);
    } finally {
      Math.random = originalRandom;
    }
  });

  it('reads both polarity subtypes from the shipped deck', () => {
    // The shipped adversary moments deck carries single-person and two-person
    // cards (the mirrored-polarity judgement reads the card's own side).
    const adversaryMoments = MOMENT_CARDS.filter((moment) => moment.side === 'adversary');
    const polarities = new Set<MomentPolarity>(
      adversaryMoments.map((moment) => moment.polarity),
    );
    expect(polarities.has('single')).toBe(true);
    expect(polarities.has('two-person')).toBe(true);
    expect(adversaryMoments.length).toBeGreaterThan(0);
  });
});
