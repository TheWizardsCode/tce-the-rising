/**
 * 1916: The Rising — the adversary design record's accuracy
 * (RISE-0MWO54KBZ0042Y50, child AC1 of RISE-0MWNER7RZ0052BCO).
 *
 * `docs/ai-adversary-design.md` is the epic's contract: it fixes the analysis,
 * the bounded search, its cost and its fairness contract before any policy
 * change lands. This spec keeps that record honest in three ways:
 *
 * 1. **The evidence is quoted, not remembered.** The baseline figures the
 *    record cites are read from the committed sweep payloads and asserted
 *    against the text, so a re-baseline that forgets the design record fails
 *    here rather than quietly making the document stale.
 * 2. **Every diagnosed weakness is checkable.** Each claim names the symbol it
 *    lives in, and those symbols must exist in `src/TheRisingAdversary.ts`.
 * 3. **Every evidence link resolves.** The record's citations are relative
 *    paths into the repository; a moved or renamed report breaks the test
 *    instead of shipping a dead link.
 *
 * The companion invariant suite (`TheRisingAdversarySearch.test.ts`) pins the
 * behaviour; this file pins the written contract that behaviour must match.
 *
 * @module tests/the-rising/ai-adversary-design-docs.test
 */

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const DESIGN_PATH = 'docs/ai-adversary-design.md';
const ADVERSARY_PATH = 'src/TheRisingAdversary.ts';
const BALANCE_INDEX_PATH = 'docs/balance/README.md';

function readRepoFile(relativePath: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../../${relativePath}`, import.meta.url)),
    'utf8',
  );
}

const DESIGN = readRepoFile(DESIGN_PATH);
const ADVERSARY = readRepoFile(ADVERSARY_PATH);

/** The § body of a level-2 heading, up to the next level-2 heading. */
function section(heading: string): string {
  const start = DESIGN.indexOf(`## ${heading}`);
  if (start < 0) {
    throw new Error(`the design record must carry the "## ${heading}" section`);
  }
  const next = DESIGN.indexOf('\n## ', start + heading.length + 3);
  return next < 0 ? DESIGN.slice(start) : DESIGN.slice(start, next);
}

/** One committed sweep payload, read as the report writes it. */
function committedSweep(
  relativePath: string,
): {
  outcomes: { winRate: number };
  player: {
    trigger?: {
      armed: { outcomes: { winRate: number } };
      disarmed: { outcomes: { winRate: number } };
    };
  };
} {
  return JSON.parse(
    readRepoFile(`docs/balance/${relativePath}/confirmed-clock-cadence.json`),
  );
}

const PROGRESSIVE = committedSweep('rising-sweep-250-retire-parity');
const INSTANT = committedSweep('rising-sweep-250-retire-parity-instantFaceOff');

/** A committed rate rendered the way the record quotes it (one decimal). */
function rate(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

describe('adversary design record — the evidence is quoted from the committed payloads', () => {
  it('quotes the shipped mechanic’s baseline win rate and names its directory', () => {
    // The record's AC2 figure: player 52.8% on the retire-parity sweep.
    expect(rate(PROGRESSIVE.outcomes.winRate)).toBe('52.8%');
    expect(DESIGN).toContain(rate(PROGRESSIVE.outcomes.winRate));
    expect(DESIGN).toContain('rising-sweep-250-retire-parity');
  });

  it('quotes the retired mechanic’s baseline as history, not as a shipped figure', () => {
    expect(rate(INSTANT.outcomes.winRate)).toBe('94.8%');
    expect(DESIGN).toContain(rate(INSTANT.outcomes.winRate));
    expect(DESIGN).toContain('rising-sweep-250-retire-parity-instantFaceOff');
  });

  it('quotes the measured deep-stack lever (armed → disarmed) from the same batch', () => {
    const trigger = PROGRESSIVE.player.trigger;
    expect(trigger).toBeDefined();
    const armed = rate(trigger!.armed.outcomes.winRate);
    const disarmed = rate(trigger!.disarmed.outcomes.winRate);
    expect(armed).toBe('52.8%');
    expect(disarmed).toBe('82.0%');
    // The record must show both ends of the lever, not just the baseline.
    expect(DESIGN).toContain(`${armed} → ${disarmed}`);
  });

  it('states the retired mechanic is not selectable', () => {
    expect(DESIGN).toMatch(/`instantFaceOff` is retired/i);
    expect(DESIGN).toMatch(/retained as a measurement-only union member/i);
  });

  it('records the dominant end condition and the tie rate', () => {
    expect(DESIGN).toContain('71.2%');
    expect(DESIGN).toContain('34.6%');
  });
});

describe('adversary design record — diagnosed weaknesses name their symbols', () => {
  it('names every symbol the parent AC3 requires', () => {
    for (const symbol of [
      'adversaryDecision',
      'evaluateAdversaryPlay',
      'scoreTimelinePlay',
      'evaluateDeckExpectation',
      'lookaheadMakesCardPlayable',
    ]) {
      expect(DESIGN).toContain(symbol);
      // …and the symbol must still exist in the policy it claims to describe.
      expect(ADVERSARY).toContain(symbol);
    }
  });

  it('names each of the four required weaknesses', () => {
    const weaknesses = section('Diagnosed weaknesses');
    expect(weaknesses).toMatch(/no opponent model/i);
    expect(weaknesses).toMatch(/horizon is one ply/i);
    expect(weaknesses).toMatch(/draw-while-legal precedence/i);
    expect(weaknesses).toMatch(/static weights/i);
  });
});

describe('adversary design record — the algorithm is fully specified', () => {
  it('states the depth, the branching factor and the node budget', () => {
    const algorithm = section('The chosen algorithm');
    // Depth: three plies = two adversary plies (the parent's AC2 floor).
    expect(algorithm).toMatch(/3 plies/);
    expect(algorithm).toMatch(/2 adversary plies/);
    // Branching: the three beam ceilings and the documented action-space cap.
    for (const constant of [
      'SEARCH_ROOT_BEAM',
      'SEARCH_REPLY_BEAM',
      'SEARCH_NEXT_BEAM',
      'SEARCH_VISIT_BUDGET',
    ]) {
      expect(algorithm).toContain(constant);
    }
    expect(algorithm).toContain('155');
    expect(algorithm).toContain('512');
  });

  it('makes the budget a node count, never a clock', () => {
    const algorithm = section('The chosen algorithm');
    expect(algorithm).toMatch(/node count, never a wall-clock/i);
  });

  it('carries the leaf and reply-model anchors the implementation slices cite', () => {
    // The slices cite these headings by anchor; renaming them breaks the handoff.
    expect(DESIGN).toContain('## Leaf evaluation');
    expect(DESIGN).toContain('## Player reply model (public information only)');
    expect(DESIGN).toContain('## Fairness and determinism contract');
  });
});

describe('adversary design record — the fairness contract', () => {
  it('requires determinism with no Math.random()', () => {
    const contract = section('Fairness and determinism contract');
    expect(contract).toMatch(/no `Math\.random\(\)`/);
    expect(contract).toMatch(/same state, same decision/i);
  });

  it('requires information parity for the player hand and both deck orders', () => {
    const contract = section('Fairness and determinism contract');
    expect(contract).toMatch(/No player hand read/i);
    expect(contract).toMatch(/No player deck-order read/i);
    expect(contract).toMatch(/No future own-deck-order read/i);
    expect(contract).toContain('evaluateDeckExpectation');
  });
});

describe('adversary design record — policy-only boundary', () => {
  it('restates the recycle boundary by symbol', () => {
    const boundary = section('The recycle boundary');
    for (const symbol of [
      'enumerateHandPlays',
      'evaluatePlacementGate',
      'resolveBoardFaceOffs',
      'scoreTimelinePlay',
    ]) {
      expect(boundary).toContain(symbol);
    }
  });

  it('forbids every rule, state and data change', () => {
    const boundary = section('The recycle boundary');
    expect(boundary).toMatch(/No rule, resolver, placement gate, rising state or save format/i);
    expect(boundary).toMatch(/card-data change is permitted/i);
  });

  it('marks the redundant levers as measured, not assumed', () => {
    const redundancy = section('What the search is expected to make redundant');
    expect(redundancy).toMatch(/Measured, not assumed/i);
    // The retune child re-measured the draw-while-legal precedence and restored
    // it; the table records that disposition, not the integration child's
    // superseded "retire first".
    expect(redundancy).toMatch(/restored/i);
    expect(redundancy).toContain('RISE-0MWO54MO6002FTJP');
  });
});

describe('adversary design record — citations resolve', () => {
  it('every relative link points at a file that exists', () => {
    const links = [...DESIGN.matchAll(/\]\((\.\/[^)#\s]+)\)/g)].map(
      (match) => match[1],
    );
    expect(links.length).toBeGreaterThan(0);
    const designDir = new URL('../../docs/', import.meta.url);
    for (const link of links) {
      const target = new URL(link, designDir);
      expect(
        existsSync(fileURLToPath(target)),
        `dead link in ${DESIGN_PATH}: ${link}`,
      ).toBe(true);
    }
  });

  it('the balance evidence index links the design record', () => {
    const index = readRepoFile(BALANCE_INDEX_PATH);
    expect(index).toContain('../ai-adversary-design.md');
    // The index links a path that resolves from `docs/balance/`.
    expect(
      existsSync(
        fileURLToPath(new URL('../../docs/ai-adversary-design.md', import.meta.url)),
      ),
    ).toBe(true);
  });
});
