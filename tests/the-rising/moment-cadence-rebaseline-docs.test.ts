/**
 * 1916: The Rising — the moment-mechanic cadence re-baseline record
 * (RISE-0MX0J5XKM009W3CA, parent RISE-0MX0HMVWT002YPMC).
 *
 * The moment mechanic (slot-bound placements, the slot aura, the key-figure
 * doubling, the no-battle sweep and slot-targeted adversary pricing) shipped as
 * a chain of rule slices. This item re-measured the committed 250-seed
 * cadence-pin batch on the post-moment tree and recorded the movement against
 * the pre-change baseline in
 * `docs/balance/moment-cadence-rebaseline-observation.md`.
 *
 * The measurement found **zero movement**: every figure is byte-identical to
 * the pre-change payload because the cadence-pin batch is a **figure-only**
 * sweep (`scripts/rising-cadence-report.ts` never composes the moments decks,
 * so the harness's `composeMoments` seam stays off). The moment-driven movement
 * is recorded by the moment-aware sibling sweeps instead.
 *
 * These specs keep the note honest: the figures it quotes must be the ones the
 * committed payload actually holds (never hand-edited), the attribution must
 * name the figure-only provenance and the moment-aware sweeps it points at, and
 * the note must stay indexed from the balance README.
 *
 * @module tests/the-rising/moment-cadence-rebaseline-docs.test
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

const NOTE_PATH = 'docs/balance/moment-cadence-rebaseline-observation.md';
const README_PATH = 'docs/balance/README.md';
const PAYLOAD_PATH =
  'docs/balance/rising-sweep-250-progressiveFaceOff-cadence-pin/confirmed-clock-cadence.json';

const NOTE = readFileSync(join(REPO_ROOT, NOTE_PATH), 'utf8');
const README = readFileSync(join(REPO_ROOT, README_PATH), 'utf8');

interface CadencePayload {
  readonly baseCommit: string;
  readonly generation: { readonly command: string };
  readonly cadence: {
    readonly matches: number;
    readonly deckExhaustedMatches: number;
    readonly endReasons: Readonly<Record<string, number>>;
  };
  readonly turns: { readonly average: number };
  readonly outcomes: {
    readonly playerWins: number;
    readonly ties: number;
    readonly winRate: number;
    readonly averagePlayerVp: number;
    readonly averageAdversaryVp: number;
  };
  readonly deadEnds: { readonly discards: { readonly player: number; readonly adversary: number } };
}

const PAYLOAD = JSON.parse(
  readFileSync(join(REPO_ROOT, PAYLOAD_PATH), 'utf8'),
) as CadencePayload;

describe('moment cadence re-baseline — the note records the tool’s own figures (AC1/AC2)', () => {
  it('exists, names the work item and records the re-measured provenance', () => {
    expect(NOTE).toContain('RISE-0MX0J5XKM009W3CA');
    // The pre-change baseline payload names base `f0f1966b`; the re-measured
    // payload names the post-moment tree (`PAYLOAD.baseCommit`).
    expect(NOTE).toContain('f0f1966b');
    expect(NOTE).toContain(PAYLOAD.baseCommit);
    // The documented command is the recorded one (reproducible from the seed
    // range, not a hand-typed variant).
    expect(NOTE).toContain(PAYLOAD.generation.command);
  });

  it('quotes the payload’s post-change figures, not hand-edited values', () => {
    const matches = PAYLOAD.cadence.matches;
    const deckExhausted = PAYLOAD.cadence.deckExhaustedMatches;
    const timelineControl = PAYLOAD.cadence.endReasons['timeline-control'] ?? 0;
    const share = (deckExhausted / matches) * 100;
    const timelineShare = (timelineControl / matches) * 100;
    const playerDiscardsPerMatch = PAYLOAD.deadEnds.discards.player / matches;
    const adversaryDiscardsPerMatch = PAYLOAD.deadEnds.discards.adversary / matches;

    expect(matches).toBe(250);
    expect(NOTE).toContain(`${deckExhausted}`);
    expect(NOTE).toContain(`${share.toFixed(1)}%`);
    expect(NOTE).toContain(`${timelineControl}`);
    expect(NOTE).toContain(`${timelineShare.toFixed(1)}%`);
    expect(NOTE).toContain(PAYLOAD.turns.average.toFixed(2));
    expect(NOTE).toContain(PAYLOAD.outcomes.winRate.toFixed(3));
    expect(NOTE).toContain(PAYLOAD.outcomes.averagePlayerVp.toFixed(2));
    expect(NOTE).toContain(PAYLOAD.outcomes.averageAdversaryVp.toFixed(2));
    expect(NOTE).toContain(`${PAYLOAD.deadEnds.discards.player}`);
    expect(NOTE).toContain(`${PAYLOAD.deadEnds.discards.adversary}`);
    expect(NOTE).toContain(playerDiscardsPerMatch.toFixed(2));
    expect(NOTE).toContain(adversaryDiscardsPerMatch.toFixed(2));
    // The win count and tie count are quoted beside the rate.
    expect(NOTE).toContain(`${PAYLOAD.outcomes.playerWins}`);
    expect(NOTE).toContain(`${PAYLOAD.outcomes.ties}`);
  });

  it('attributes the zero movement to the figure-only provenance, not the moment rules', () => {
    // Why the moment mechanic cannot move this batch: no moment card is dealt.
    expect(NOTE).toMatch(/figure-only/i);
    expect(NOTE).toMatch(/composeMoments/);
    expect(NOTE).toMatch(/no moment/i);
    // The moment-aware sweeps where the movement *is* recorded are named, so a
    // reader cannot mistake this note for saying the moment change was inert.
    expect(NOTE).toContain('rising-sweep-250-key-moments');
    expect(NOTE).toContain('rising-moment-adversary-250');
  });

  it('records that no band was widened and no follow-up balance item was needed', () => {
    expect(NOTE).toMatch(/no band (moved|was widened|widened)/i);
    // AC3's trigger is conditional on a material band move; the note must state
    // the trigger did not fire rather than leave the reader to infer it.
    expect(NOTE).toMatch(/no follow-up/i);
  });

  it('is indexed from the balance README', () => {
    expect(README).toContain('moment-cadence-rebaseline-observation.md');
  });
});
