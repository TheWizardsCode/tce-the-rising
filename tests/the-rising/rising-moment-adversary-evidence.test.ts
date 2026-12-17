/**
 * 1916: The Rising — moment-aware adversary measurement evidence
 * (RISE-0MWJHR520002TK0S, parent RISE-0MWJ74NH1007PB8W).
 *
 * The moment policy **ships with its measurement** (producer Q3 = B): the
 * committed `.md`/`.json` twins under
 * `docs/balance/rising-moment-adversary-250/` measure the moment-aware
 * adversary's win-rate fairness and moment-play frequency in the repo's
 * established cadence-evidence style.
 *
 * This spec is the guard on that measurement:
 *
 * - the twins exist and carry the reproduce command, seed prefix/count, the
 *   shipped moment weights and a base commit, so a hand-edit is visible;
 * - the aggregate figures are internally consistent (outcomes partition the
 *   batch, the polarity counts sum to the rung fires, no dead-ends);
 * - the **reproduction sub-batch** re-runs a handful of committed seeds
 *   in-process and must reproduce the committed per-seed figures exactly, so a
 *   stale regeneration (rules changed without re-measuring) fails here.
 *
 * The 1–2 strength-range sweeps are RISE-0MWJ74OJI001RR53 and are deliberately
 * out of scope here.
 *
 * @module tests/the-rising/rising-moment-adversary-evidence.test
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { MOMENT_CARDS, momentIdsForSide } from '../../src/TheRisingContent';
import {
  MOMENT_DENIAL_VALUE_WEIGHT,
  MOMENT_NET_THRESHOLD,
  MOMENT_STRENGTH_DELTA_WEIGHT,
  MOMENT_VERDICT_FLIP_WEIGHT,
} from '../../src/TheRisingAdversary';
import {
  MOMENT_REPRODUCTION_SUB_BATCH,
  composeAdversaryMomentDeck,
  momentMatchDigest,
  type MomentMatchDigest,
} from '../../scripts/rising-moment-adversary-report';
import { runHeadlessMatch } from './risingMatchHarness';

const EVIDENCE_DIR = 'docs/balance/rising-moment-adversary-250';
const JSON_PATH = `${EVIDENCE_DIR}/moment-adversary.json`;
const MD_PATH = `${EVIDENCE_DIR}/moment-adversary.md`;

function readRepoFile(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(`../../${relativePath}`, import.meta.url)), 'utf8');
}

interface MomentReport {
  readonly generatedAt: string;
  readonly baseCommit: string;
  readonly mechanic: string;
  readonly seeds: number;
  readonly seedPrefix: string;
  readonly generation: { readonly script: string; readonly command: string };
  readonly player: { readonly policy: string };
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
    readonly seeds: readonly string[];
    readonly policy: string;
    readonly matches: readonly MomentMatchDigest[];
  };
  readonly deadEnds: {
    readonly maskedStallMatches: number;
    readonly stuck: number;
    readonly turnCap: number;
    readonly illegalTransitionSeeds: readonly string[];
  };
}

const REPORT = JSON.parse(readRepoFile(JSON_PATH)) as MomentReport;
const MARKDOWN = readRepoFile(MD_PATH);

describe('moment-adversary evidence — the twins ship and name their provenance (AC1/AC3)', () => {
  it('records the reproduce command, seed prefix/count and a base commit', () => {
    expect(REPORT.generation.script).toBe('scripts/rising-moment-adversary-report.ts');
    expect(REPORT.generation.command).toContain(
      'scripts/rising-moment-adversary-report.ts',
    );
    expect(REPORT.generation.command).toContain(`--seeds ${REPORT.seeds}`);
    expect(REPORT.generation.command).toContain(`--seed-prefix ${REPORT.seedPrefix}`);
    expect(REPORT.generation.command).toContain(`--player-policy ${REPORT.player.policy}`);
    expect(REPORT.generation.command).toContain(`--write ${EVIDENCE_DIR}`);
    // A short base commit, optionally marked dirty when measured from a
    // non-clean tree (the repo records both forms).
    expect(REPORT.baseCommit).toMatch(/^[0-9a-f]{7,}(-dirty)?$/);
    expect(REPORT.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('names the shipped adversary moments deck and the shipped weight defaults', () => {
    expect(REPORT.adversary.momentDeckSource).toContain('side: "adversary"');
    // The measured deck is exactly the shipped adversary-side moments.
    expect(REPORT.adversary.momentCards).toBe(momentIdsForSide('adversary', MOMENT_CARDS).length);
    // The weights recorded are the shipped constants — a rebalance without a
    // re-measure fails here.
    expect(REPORT.adversary.momentWeights).toEqual({
      verdictFlip: MOMENT_VERDICT_FLIP_WEIGHT,
      strengthDelta: MOMENT_STRENGTH_DELTA_WEIGHT,
      denialValue: MOMENT_DENIAL_VALUE_WEIGHT,
      threshold: MOMENT_NET_THRESHOLD,
    });
  });

  it('the Markdown twin carries the same provenance as the JSON twin', () => {
    expect(MARKDOWN).toContain(REPORT.generation.command);
    expect(MARKDOWN).toContain(`**${REPORT.seeds}**`);
    expect(MARKDOWN).toContain(`${REPORT.seedPrefix}-0`);
    expect(MARKDOWN).toContain(`${REPORT.adversary.momentCards}** shipped`);
  });
});

describe('moment-adversary evidence — the measured figures are internally consistent (AC2)', () => {
  it('the outcomes partition the batch and the win rates agree with the counts', () => {
    const { playerWins, adversaryWins, ties, playerWinRate, adversaryWinRate } = REPORT.outcomes;
    // `ties` counts level VP standings (decision D2), which stay player wins,
    // so the three counts are not disjoint: playerWins + adversaryWins = seeds
    // and ties ≤ playerWins.
    expect(playerWins + adversaryWins).toBe(REPORT.seeds);
    expect(ties).toBeLessThanOrEqual(playerWins);
    expect(playerWinRate).toBeCloseTo(playerWins / REPORT.seeds, 4);
    expect(adversaryWinRate).toBeCloseTo(adversaryWins / REPORT.seeds, 4);
    expect(playerWinRate + adversaryWinRate).toBeCloseTo(1, 4);
  });

  it('the moment-play frequency splits cleanly by polarity subtype', () => {
    const { rungFires, rungFireSeeds, byPolarity } = REPORT.moment;
    expect(byPolarity.single + byPolarity.twoPerson).toBe(rungFires);
    // Both subtypes are meaningfully playable (mirrored polarity, Q1 = A).
    expect(rungFires).toBeGreaterThan(0);
    expect(byPolarity.single).toBeGreaterThan(0);
    expect(byPolarity.twoPerson).toBeGreaterThan(0);
    expect(rungFireSeeds).toBeGreaterThan(0);
    expect(rungFireSeeds).toBeLessThanOrEqual(REPORT.seeds);
  });

  it('records no dead-ends or illegal transitions', () => {
    expect(REPORT.deadEnds.maskedStallMatches).toBe(0);
    expect(REPORT.deadEnds.stuck).toBe(0);
    expect(REPORT.deadEnds.turnCap).toBe(0);
    expect(REPORT.deadEnds.illegalTransitionSeeds).toEqual([]);
  });
});

describe('moment-adversary evidence — the reproduction sub-batch re-runs exactly (AC3)', () => {
  it('records the first N seeds of the batch as the reproduction sub-batch', () => {
    expect(REPORT.reproduction.matches).toHaveLength(MOMENT_REPRODUCTION_SUB_BATCH);
    expect(REPORT.reproduction.seeds).toEqual(
      Array.from(
        { length: MOMENT_REPRODUCTION_SUB_BATCH },
        (_, index) => `${REPORT.seedPrefix}-${index}`,
      ),
    );
    expect(REPORT.reproduction.policy).toBe(REPORT.player.policy);
  });

  it('re-runs each committed reproduction seed and reproduces its digest exactly', () => {
    for (const committed of REPORT.reproduction.matches) {
      const summary = runHeadlessMatch(committed.seed, {
        playerPolicy: REPORT.player.policy as 'strategic',
        adversaryDeck: composeAdversaryMomentDeck(committed.seed),
        // Frozen before-baseline reproduction (RISE-0MWO54MAC008SIJ7).
        adversaryOptions: { searched: false, drawWhileLegal: true },
      });
      expect(momentMatchDigest(summary)).toEqual(committed);
    }
  });
});

