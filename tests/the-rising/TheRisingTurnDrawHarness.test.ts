/**
 * 1916: The Rising — headless harness under the turn-draw ruleset
 * (RISE-0MXN5PCUM002CM9Y, parent RISE-0MXN027SG002QVJ9 AC7).
 *
 * The turn-draw ruleset (`VITE_RISING_TURN_DRAW`, `src/TheRisingTurnDraw.ts`)
 * opens every player turn with the automatic draw and gives the player an
 * **End turn** pass. This suite proves end-to-end, renderer-free, that a
 * seeded batch plays to a terminal end under the flag with the pass action in
 * the loop, and that the flag-off harness reproduces the committed figures.
 *
 * The file locks:
 *   - AC1 — the harness's explicit player **pass** settles a turn through the
 *     pure `end-turn` transition (`passPlayerTurn`), the sweep exercises it
 *     (non-zero passes across the batch), and the pass is flag-gated (refused
 *     from `idle` with the flag off);
 *   - AC2 — a bounded seeded sweep (50 seeds by default, opt-in 1000 via
 *     `RISING_TURN_DRAW_HARNESS_SEEDS`, mirroring `scripts/rising-cadence-report.ts`)
 *     under `setTurnDrawOverride(true)` reaches a terminal game over for every
 *     seed with zero `stuck` ends, zero masked stalls and zero illegal
 *     transitions;
 *   - AC3 — per-turn draw accounting (`HeadlessMatchSummary.turnDraws`): every
 *     player turn draws exactly once when `canDraw` allowed it and zero times
 *     at the hand cap or with an empty deck, and every adversary round keeps
 *     its single draw (parent AC6 parity);
 *   - AC4 — the harness is a stateless rules driver and records no undo steps,
 *     so the one-step guarantee is locked where the rules meet the undo stack:
 *     a pass is one `end-turn` step and the production `EndTurnCommand`
 *     wrapping it restores the previous turn and phase on one undo and
 *     reapplies it on one redo;
 *   - AC5 — the sweep runs green in both flag states, and the flag-off arm
 *     reproduces the committed per-seed figures from the cadence evidence
 *     payload (`reproduction.armed.matches`).
 *
 * Runtime: one 50-seed flag-on batch (the shipped pairing: turn-draw on and
 * draw-and-play on, so the adversary keeps its draw-first round) measured ~34 s
 * on the reference host; the 50-seed flag-off batch replays the committed
 * legacy cadence provenance and costs ~2 min. Both are memoised once per file
 * (mirroring `TheRisingCadenceBands`), and both stay inside the unit project
 * (`npm test`), never the browser/smoke project.
 *
 * @module tests/the-rising/TheRisingTurnDrawHarness
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import {
  resetTurnDrawOverride,
  setTurnDrawOverride,
} from '../../src/TheRisingTurnDraw';
import {
  HAND_CAP,
  createInitialState,
  type RisingState,
} from '../../src/TheRisingState';
import { ROSTER } from '../../src/TheRisingContent';
import {
  EndTurnCommand,
  type RisingCommandHost,
} from '../../src/scenes/TheRisingCommands';
import { matchDigest } from '../../scripts/rising-cadence-report';
import {
  passPlayerTurn,
  runHeadlessSweep,
  sweepSeeds,
  type HeadlessMatchSummary,
  type HeadlessSweepSummary,
  type TurnDrawAccount,
} from './risingMatchHarness';

/** Default bounded sweep size (AC2); set the env var to run the full batch. */
const DEFAULT_SEED_COUNT = 50;
/** The env opt-in for a larger batch (e.g. `1000` for the committed full batch). */
const SEED_COUNT_ENV_VAR = 'RISING_TURN_DRAW_HARNESS_SEEDS';

function resolveSeedCount(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') {
    return DEFAULT_SEED_COUNT;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${SEED_COUNT_ENV_VAR} must be a positive integer, got "${raw}"`);
  }
  return parsed;
}

const SEED_COUNT = resolveSeedCount(process.env[SEED_COUNT_ENV_VAR]);
const SEEDS = sweepSeeds(SEED_COUNT);

/**
 * The committed cadence provenance (`scripts/rising-cadence-report.ts`): the
 * shipped `progressiveFaceOff` mechanic with the `legacy-single` constructive
 * player and the frozen one-ply adversary fallback. The flag-off arm replays
 * exactly these options to reproduce the committed figures.
 */
const BASE_OPTIONS = {
  mechanic: 'progressiveFaceOff',
  playerPolicy: 'legacy-single',
  adversaryOptions: { searched: false, drawWhileLegal: true },
} as const;

/**
 * The shipped flag pairing under test: the turn-draw ruleset on, with
 * draw-and-play on as the default build has it. That pairing is what keeps the
 * adversary's single draw-first round (parent AC6 parity): the harness pins
 * draw-and-play per match from `options.drawAndPlay`, so the sweep states the
 * shipped `true` explicitly instead of inheriting the historical pin.
 */
const FLAG_ON_OPTIONS = {
  ...BASE_OPTIONS,
  turnDraw: true,
  drawAndPlay: true,
} as const;

/** Every clean, rule-driven terminal end a match may report. */
const TERMINAL_END_REASONS = ['deck-exhausted', 'timeline-control'] as const;

/** The committed evidence payload the flag-off arm reproduces. */
const EVIDENCE_DIRECTORY = 'docs/balance/rising-sweep-250-progressiveFaceOff-cadence-pin';
const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

interface ReproductionMatchDigest {
  readonly seed: string;
  readonly turns: number;
  readonly endReason: string;
  readonly boardsResolved: number;
  readonly immediateFaceOffs: number;
  readonly timelineShifts: number;
  readonly faceOffs: number;
  readonly playerVp: number;
  readonly adversaryVp: number;
  readonly winner: string;
  readonly tie: boolean;
  readonly playerPlays: number;
  readonly multiCardPlays: number;
  readonly maxStackDepth: number;
  readonly denialRungFires: number;
  readonly maskedStalls: number;
  readonly illegalTransitions: number;
}

interface CommittedCadenceEvidence {
  readonly reproduction: {
    readonly policy: string;
    readonly armed: { readonly matches: readonly ReproductionMatchDigest[] };
  };
}

let committedEvidenceCache: CommittedCadenceEvidence | null = null;

function committedEvidence(): CommittedCadenceEvidence {
  committedEvidenceCache ??= JSON.parse(
    readFileSync(join(REPO_ROOT, EVIDENCE_DIRECTORY, 'confirmed-clock-cadence.json'), 'utf8'),
  ) as CommittedCadenceEvidence;
  return committedEvidenceCache;
}

/**
 * The two sweeps are paid for once per file: both are deterministic, so every
 * spec reads the same batch (mirroring `TheRisingCadenceBands`).
 */
let flagOnCache: HeadlessSweepSummary | null = null;
let flagOffCache: HeadlessSweepSummary | null = null;

function flagOnSweep(): HeadlessSweepSummary {
  if (flagOnCache === null) {
    // The ambient override is pinned on for the whole batch as well as through
    // the match's own `turnDraw` option, and always restored.
    setTurnDrawOverride(true);
    try {
      flagOnCache = runHeadlessSweep(SEEDS, FLAG_ON_OPTIONS);
    } finally {
      resetTurnDrawOverride();
    }
  }
  return flagOnCache;
}

function flagOffSweep(): HeadlessSweepSummary {
  if (flagOffCache === null) {
    setTurnDrawOverride(false);
    try {
      flagOffCache = runHeadlessSweep(SEEDS, BASE_OPTIONS);
    } finally {
      resetTurnDrawOverride();
    }
  }
  return flagOffCache;
}

/** Assert one sweep reached a clean terminal end for every seed (AC2). */
function expectCleanTerminalSweep(sweep: HeadlessSweepSummary): void {
  expect(sweep.matches).toBe(SEED_COUNT);
  expect(sweep.seeds).toEqual(SEEDS);
  expect(sweep.maskedStallSeeds).toEqual([]);
  expect(sweep.maskedStallTurns).toBe(0);
  expect(sweep.illegalTransitionSeeds).toEqual([]);
  expect(sweep.cadence.endReasons.stuck).toBe(0);
  expect(sweep.cadence.endReasons['masked-stall']).toBe(0);
  expect(sweep.cadence.endReasons['turn-cap']).toBe(0);
  const cleanEnds = sweep.cadence.endReasons['deck-exhausted']
    + sweep.cadence.endReasons['timeline-control'];
  expect(cleanEnds).toBe(SEED_COUNT);
  for (const summary of sweep.summaries) {
    expect(summary.gameOver, `seed ${summary.seed} not terminal`).toBe(true);
    expect(TERMINAL_END_REASONS, `seed ${summary.seed} end`).toContain(summary.endReason);
    expect(summary.maskedStalls, `seed ${summary.seed} masked stalls`).toEqual([]);
    expect(summary.illegalTransitions, `seed ${summary.seed} illegal transitions`).toEqual([]);
  }
}

/** Assert one side's draw accounting obeys the once-when-allowed invariant (AC3). */
function expectDrawAccounting(accounts: readonly TurnDrawAccount[], label: string): void {
  for (const account of accounts) {
    expect([0, 1], `${label} turn ${account.turn} draws`).toContain(account.draws);
    expect(
      account.draws,
      `${label} turn ${account.turn} canDraw=${account.canDraw}`,
    ).toBe(account.canDraw ? 1 : 0);
  }
}

/** The fixture state for the pass / undo specs: an open player turn. */
function openTurnState(): RisingState {
  const spirit = ROSTER.spirits[0]!;
  const next = ROSTER.spirits[1]!;
  return createInitialState({
    seed: 'turn-draw-pass',
    // `createInitialState` slices the starting hand off the front of an explicit
    // deck, so the two-card deck leaves `next` in `drawDeck` behind the hand.
    drawDeck: [spirit.id, next.id],
    startingHand: [spirit.id],
  });
}

/** Minimal {@link RisingCommandHost} recording the state the command applies. */
class RecordingHost implements RisingCommandHost {
  constructor(public state: RisingState) {}

  applyState(state: RisingState): void {
    this.state = state;
  }

  animatePlacement(): boolean {
    return false;
  }

  animateMomentPlacement(): boolean {
    return false;
  }
}

describe('The Rising — headless harness under the turn-draw flag (RISE-0MXN5PCUM002CM9Y)', () => {
  afterEach(() => {
    resetTurnDrawOverride();
  });

  // ── AC1 — the explicit player pass ─────────────────────────────────────────
  describe('AC1 — the harness gains an explicit player pass through end-turn', () => {
    it('settles an idle player turn through end-turn: phase idle, turn +1, nothing else moves', () => {
      setTurnDrawOverride(true);
      const before = openTurnState();
      expect(before.phase).toBe('idle');
      const passed = passPlayerTurn(before);

      expect(passed.result.legal).toBe(true);
      expect(passed.state.phase).toBe('idle');
      expect(passed.state.turn).toBe(before.turn + 1);
      // The pass never draws and never moves a card: the whole state is the
      // before state with only the turn counter advanced.
      expect(passed.state).toEqual({ ...before, turn: before.turn + 1 });
      expect(passed.state.hand).toHaveLength(1);
      expect(passed.state.drawDeck).toHaveLength(1);
    });

    it('settles a drawn (parked draw-phase) turn through end-turn, leaving the drawn card in hand', () => {
      setTurnDrawOverride(true);
      const before = { ...openTurnState(), phase: 'draw' as const };
      const passed = passPlayerTurn(before);

      expect(passed.result.legal).toBe(true);
      expect(passed.state.phase).toBe('idle');
      expect(passed.state.turn).toBe(before.turn + 1);
      expect(passed.state.hand).toEqual(before.hand);
    });

    it('is flag-gated: with the flag off the pass is refused from idle', () => {
      setTurnDrawOverride(false);
      const before = openTurnState();
      const passed = passPlayerTurn(before);

      expect(passed.result.legal).toBe(false);
      if (!passed.result.legal) {
        expect(passed.result.reason).toBe('Cannot end a turn while in phase "idle".');
      }
      expect(passed.state).toEqual(before);
    });

    it('is exercised by the seeded sweep (the policy actually passes)', () => {
      const sweep = flagOnSweep();
      const passes = sweep.summaries.reduce((total, summary) => total + summary.playerPasses, 0);
      expect(passes).toBeGreaterThan(0);
    });
  });

  // ── AC2 — terminal end, no deadlock ────────────────────────────────────────
  describe('AC2 — a bounded seeded sweep under the flag reaches a terminal end for every seed', () => {
    it('reaches a game over for every seed with zero stuck ends, masked stalls and illegal transitions', () => {
      const sweep = flagOnSweep();
      expectCleanTerminalSweep(sweep);
    });

    it('defaults to a bounded 50-seed batch and accepts a positive env batch size', () => {
      expect(DEFAULT_SEED_COUNT).toBe(50);
      expect(resolveSeedCount(undefined)).toBe(50);
      expect(resolveSeedCount('')).toBe(50);
      expect(resolveSeedCount('1000')).toBe(1000);
      expect(() => resolveSeedCount('0')).toThrow(/positive integer/);
      expect(() => resolveSeedCount('many')).toThrow(/positive integer/);
    });
  });

  // ── AC3 — draw accounting ──────────────────────────────────────────────────
  describe('AC3 — one draw per player turn when allowed, zero at the boundaries; adversary keeps its draw', () => {
    it('draws exactly once per player turn when canDraw allowed it and zero times otherwise', () => {
      const sweep = flagOnSweep();
      let turns = 0;
      let blockedTurns = 0;
      for (const summary of sweep.summaries) {
        expectDrawAccounting(summary.turnDraws.player, `player ${summary.seed}`);
        turns += summary.turnDraws.player.length;
        blockedTurns += summary.turnDraws.player.filter((account) => !account.canDraw).length;
      }
      expect(turns).toBeGreaterThan(0);
      // The sweep actually reaches the boundaries (hand at the cap or an empty
      // deck), so the zero-draw branch is non-vacuous.
      expect(blockedTurns).toBeGreaterThan(0);
    });

    it('keeps the adversary’s single draw per round (AC6 parity)', () => {
      const sweep = flagOnSweep();
      let rounds = 0;
      for (const summary of sweep.summaries) {
        expectDrawAccounting(summary.turnDraws.adversary, `adversary ${summary.seed}`);
        rounds += summary.turnDraws.adversary.length;
      }
      expect(rounds).toBeGreaterThan(0);
    });

    it('records no draw accounting and no passes when the flag is off', () => {
      const sweep = flagOffSweep();
      for (const summary of sweep.summaries) {
        expect(summary.turnDraws.player).toEqual([]);
        expect(summary.turnDraws.adversary).toEqual([]);
        expect(summary.playerPasses).toBe(0);
      }
    });
  });

  // ── AC4 — undo integrity ───────────────────────────────────────────────────
  describe('AC4 — a pass is one undo step and undoing it restores the previous turn', () => {
    it('wraps the pass in one EndTurnCommand step whose undo restores the previous turn and redo reapplies it', () => {
      // The match harness records no undo steps (it is a stateless rules
      // driver), so the single-step contract is locked at the production
      // command boundary that wraps the same `end-turn` transition.
      setTurnDrawOverride(true);
      const before = openTurnState();
      const passed = passPlayerTurn(before);
      expect(passed.result.legal).toBe(true);

      const host = new RecordingHost(passed.state);
      const command = new EndTurnCommand(host, before, passed.state);

      command.undo();
      expect(host.state).toEqual(before);
      expect(host.state.turn).toBe(before.turn);
      expect(host.state.phase).toBe(before.phase);

      command.execute();
      expect(host.state).toEqual(passed.state);
      expect(host.state.turn).toBe(before.turn + 1);
    });

    it('never touches the hand, deck, discard piles or board across a pass', () => {
      setTurnDrawOverride(true);
      const before = openTurnState();
      const passed = passPlayerTurn(before);
      expect(passed.state.hand).toEqual(before.hand);
      expect(passed.state.drawDeck).toEqual(before.drawDeck);
      expect(passed.state.playerDiscard).toEqual(before.playerDiscard);
      expect(passed.state.adversaryDiscard).toEqual(before.adversaryDiscard);
      expect(passed.state.board).toEqual(before.board);
      // The draw boundary state (hand at cap) passes without drawing too.
      const capped: RisingState = {
        ...before,
        hand: ROSTER.spirits.slice(0, HAND_CAP).map((spirit) => spirit.id),
      };
      const cappedPass = passPlayerTurn(capped);
      expect(cappedPass.result.legal).toBe(true);
      expect(cappedPass.state.hand).toEqual(capped.hand);
      expect(cappedPass.state.drawDeck).toEqual(capped.drawDeck);
    });
  });

  // ── AC5 — both flag states ─────────────────────────────────────────────────
  describe('AC5 — the sweep runs green in both flag states, flag-off reproducing the current figures', () => {
    it('runs green with the flag off under setTurnDrawOverride(false)', () => {
      const sweep = flagOffSweep();
      expectCleanTerminalSweep(sweep);
    });

    it('reproduces the committed per-seed figures on the flag-off arm', () => {
      const committed = committedEvidence().reproduction;
      expect(committed.policy).toBe(BASE_OPTIONS.playerPolicy);
      expect(committed.armed.matches.length).toBeGreaterThan(0);

      const sweep = flagOffSweep();
      for (const recorded of committed.armed.matches) {
        const summary = sweep.summaries.find((candidate) => candidate.seed === recorded.seed);
        expect(summary, `seed ${recorded.seed} must be in the sweep`).toBeDefined();
        expect(
          matchDigest(summary as HeadlessMatchSummary),
          `flag-off ${recorded.seed}`,
        ).toEqual(recorded);
      }
    });
  });
});
