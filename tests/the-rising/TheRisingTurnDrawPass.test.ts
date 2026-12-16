/**
 * 1916: The Rising — the turn-draw **pass** rules contract
 * (RISE-0MXN5P2Q100756OO, parent RISE-0MXN027SG002QVJ9 AC4/AC5, Q1=A).
 *
 * Under `VITE_RISING_TURN_DRAW` the pure `end-turn` transition is a **general
 * pass**: it settles a turn from every live phase — `idle`, `draw`, `place`
 * and `discard` — so a player is never stuck in the `draw` phase that
 * draw-and-play parks them in. With the flag off the existing matrix
 * (draw-and-play's rules) is untouched byte-for-byte.
 *
 * The file locks:
 *   - AC1 — flag-on pass is legal from `idle`/`draw`/`place`/`discard`;
 *   - AC2 — flag-on refusals elsewhere (`game-over`) keep the exact wording;
 *   - AC3 — flag-off parity with the pre-existing matrix;
 *   - AC4 — the pass never draws: a state diff shows only `phase`/`turn` move;
 *   - AC5 — the four-way `TURN_DRAW` x `DRAW_AND_PLAY` matrix;
 *   - AC6 — hand-cap and empty-deck boundaries draw nothing and never lock.
 *
 * @module tests/the-rising/TheRisingTurnDrawPass
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ROSTER } from '../../src/TheRisingContent';
import {
  HAND_CAP,
  RISING_PHASES,
  createInitialState,
  transition,
  type RisingPhase,
  type RisingState,
} from '../../src/TheRisingState';
import {
  resetDrawAndPlayOverride,
  setDrawAndPlayOverride,
} from '../../src/TheRisingDrawAndPlay';
import {
  getTurnDraw,
  resetTurnDrawOverride,
  setTurnDrawOverride,
} from '../../src/TheRisingTurnDraw';

const SPIRIT = ROSTER.spirits[0]!;
const SPIRIT_ID = SPIRIT.id;

/** A state whose player phase is forced to `phase`, everything else intact. */
function stateIn(phase: RisingPhase, overrides: Partial<RisingState> = {}): RisingState {
  return {
    ...createInitialState({
      drawDeck: ['deck-a', 'deck-b'],
      startingHand: ['hand-a'],
    }),
    phase,
    ...overrides,
  };
}

/** Rejection reasons the state machine uses for the `end-turn` event. */
const IDLE_REFUSAL = 'Cannot end a turn while in phase "idle".';
const DRAW_AND_PLAY_REFUSAL =
  'A draw must be followed by a play or a discard while draw-and-play is enabled.';
const GAME_OVER_REFUSAL = 'Cannot end a turn while in phase "game-over".';

describe('The Rising — turn-draw pass rules contract (RISE-0MXN5P2Q100756OO)', () => {
  beforeEach(() => {
    setTurnDrawOverride(true);
    setDrawAndPlayOverride(true);
  });

  afterEach(() => {
    resetTurnDrawOverride();
    resetDrawAndPlayOverride();
  });

  // ── AC1 — flag-on pass gate ───────────────────────────────────────────────
  describe('AC1 — with turn-draw on, end-turn settles every live phase', () => {
    const LIVE_PHASES: readonly RisingPhase[] = ['idle', 'draw', 'place', 'discard'];

    for (const phase of LIVE_PHASES) {
      it(`accepts end-turn from "${phase}", returns idle and advances turn by exactly one`, () => {
        setTurnDrawOverride(true);
        // Draw-and-play on (the shipped default) must not veto the pass.
        setDrawAndPlayOverride(true);
        const state = stateIn(phase);
        const ended = transition(state, { type: 'end-turn' });

        expect(ended.result.legal).toBe(true);
        expect(ended.state.phase).toBe('idle');
        expect(ended.state.turn).toBe(state.turn + 1);
      });
    }

    it('accepts the pass from "draw" even with draw-and-play off', () => {
      setTurnDrawOverride(true);
      setDrawAndPlayOverride(false);
      const state = stateIn('draw');
      const ended = transition(state, { type: 'end-turn' });

      expect(ended.result.legal).toBe(true);
      expect(ended.state.phase).toBe('idle');
      expect(ended.state.turn).toBe(state.turn + 1);
    });

    it('a drawn turn is passed in one event, leaving the drawn card in hand', () => {
      setTurnDrawOverride(true);
      setDrawAndPlayOverride(true);
      const base = createInitialState({
        drawDeck: [SPIRIT_ID],
        startingHand: [],
      });
      const drawn = transition(base, { type: 'draw' });
      expect(drawn.result.legal).toBe(true);
      expect(drawn.state.phase).toBe('draw');

      const passed = transition(drawn.state, { type: 'end-turn' });
      expect(passed.result.legal).toBe(true);
      expect(passed.state.phase).toBe('idle');
      expect(passed.state.turn).toBe(drawn.state.turn + 1);
    });
  });

  // ── AC2 — flag-on refusals elsewhere unchanged ────────────────────────────
  describe('AC2 — with turn-draw on, non-live phases keep their existing refusal', () => {
    it('refuses end-turn at game-over with the existing wording and state identity', () => {
      setTurnDrawOverride(true);
      const state = stateIn('game-over');
      const rejected = transition(state, { type: 'end-turn' });

      expect(rejected.result.legal).toBe(false);
      if (!rejected.result.legal) {
        expect(rejected.result.reason).toBe(GAME_OVER_REFUSAL);
      }
      // Pure refusal: the state is returned untouched.
      expect(rejected.state).toBe(state);
    });

    it('covers every non-live phase (the four live phases plus game-over only)', () => {
      // The ruleset's phase set is closed; anything outside the four live
      // phases must still be refused by the same phase gate.
      setTurnDrawOverride(true);
      const live = new Set<RisingPhase>(['idle', 'draw', 'place', 'discard']);
      const nonLive = RISING_PHASES.filter((phase) => !live.has(phase));
      expect(nonLive).toEqual(['game-over']);
      for (const phase of nonLive) {
        const rejected = transition(stateIn(phase), { type: 'end-turn' });
        expect(rejected.result.legal).toBe(false);
      }
    });
  });

  // ── AC3 — flag-off parity ────────────────────────────────────────────────
  describe('AC3 — with turn-draw off the existing matrix is untouched', () => {
    beforeEach(() => setTurnDrawOverride(false));

    it('refuses end-turn from "draw" while draw-and-play is on, with the exact reason', () => {
      setDrawAndPlayOverride(true);
      const state = stateIn('draw');
      const rejected = transition(state, { type: 'end-turn' });

      expect(rejected.result.legal).toBe(false);
      if (!rejected.result.legal) {
        expect(rejected.result.reason).toBe(DRAW_AND_PLAY_REFUSAL);
      }
      expect(rejected.state).toBe(state);
    });

    it('settles a drawn turn when draw-and-play is off', () => {
      setDrawAndPlayOverride(false);
      const state = stateIn('draw');
      const ended = transition(state, { type: 'end-turn' });

      expect(ended.result.legal).toBe(true);
      expect(ended.state.phase).toBe('idle');
      expect(ended.state.turn).toBe(state.turn + 1);
    });

    it('refuses end-turn from "idle" with the existing wording', () => {
      setDrawAndPlayOverride(true);
      const state = stateIn('idle');
      const rejected = transition(state, { type: 'end-turn' });

      expect(rejected.result.legal).toBe(false);
      if (!rejected.result.legal) {
        expect(rejected.result.reason).toBe(IDLE_REFUSAL);
      }
      expect(rejected.state).toBe(state);
    });

    it('still settles "place" and "discard" and refuses "game-over"', () => {
      setDrawAndPlayOverride(true);
      expect(transition(stateIn('place'), { type: 'end-turn' }).result.legal).toBe(true);
      expect(transition(stateIn('discard'), { type: 'end-turn' }).result.legal).toBe(true);
      const over = transition(stateIn('game-over'), { type: 'end-turn' });
      expect(over.result.legal).toBe(false);
      if (!over.result.legal) {
        expect(over.result.reason).toBe(GAME_OVER_REFUSAL);
      }
    });
  });

  // ── AC4 — pass never draws (state diff) ─────────────────────────────────
  describe('AC4 — the pass never draws: only phase and turn change', () => {
    function richState(): RisingState {
      // Build a realistic state through real transitions: draw one card, then
      // discard it, so hand / deck / discard pile all carry data; add board and
      // VP values so the diff covers every field named in the criterion.
      const base = createInitialState({
        drawDeck: ['deck-1', 'deck-2', SPIRIT_ID],
        startingHand: ['hand-1'],
      });
      const drawn = transition(base, { type: 'draw' });
      expect(drawn.result.legal).toBe(true);
      const discarded = transition(drawn.state, {
        type: 'discard-spirit',
        spiritIds: ['hand-1'],
      });
      expect(discarded.result.legal).toBe(true);
      return {
        ...discarded.state,
        playerVp: 3,
        adversaryVp: 2,
        board: discarded.state.board.map((slot, index) =>
          index === 0
            ? {
                ...slot,
                player: [{ spiritId: SPIRIT_ID, eraId: SPIRIT.eraId, year: 1169 }],
              }
            : slot,
        ),
      };
    }

    const DIFF_PHASES: readonly RisingPhase[] = ['idle', 'draw', 'place', 'discard'];

    for (const phase of DIFF_PHASES) {
      it(`deep-equals every non-phase/turn field when passing from "${phase}"`, () => {
        setTurnDrawOverride(true);
        setDrawAndPlayOverride(true);
        const before: RisingState = { ...richState(), phase };
        const after = transition(before, { type: 'end-turn' });

        expect(after.result.legal).toBe(true);
        expect(after.state.phase).toBe('idle');
        expect(after.state.turn).toBe(before.turn + 1);

        const { phase: _phaseBefore, turn: _turnBefore, ...restBefore } = before;
        const { phase: _phaseAfter, turn: _turnAfter, ...restAfter } = after.state;
        expect(restAfter).toEqual(restBefore);

        // Explicitly call out the fields named by AC4.
        expect(after.state.hand).toEqual(before.hand);
        expect(after.state.drawDeck).toEqual(before.drawDeck);
        expect(after.state.playerDiscard).toEqual(before.playerDiscard);
        expect(after.state.adversaryDiscard).toEqual(before.adversaryDiscard);
        expect(after.state.board).toEqual(before.board);
        expect(after.state.playerVp).toBe(before.playerVp);
        expect(after.state.adversaryVp).toBe(before.adversaryVp);
        expect(after.state.hand).toEqual(before.hand);
        expect(after.state.adversaryHand).toEqual(before.adversaryHand);
      });
    }
  });

  // ── AC5 — four-way flag matrix ───────────────────────────────────────────
  describe('AC5 — the four-way TURN_DRAW x DRAW_AND_PLAY matrix', () => {
    interface Cell {
      readonly turnDraw: boolean;
      readonly drawAndPlay: boolean;
      readonly expected: 'legal' | 'refuse';
      readonly reason: string | null;
    }

    // Turn-draw **on** always parks a drawn turn in `draw` and lets the side
    // act **or pass** (a general pass), regardless of draw-and-play.
    // Turn-draw **off** defers entirely to draw-and-play's own rule.
    const MATRIX: Record<RisingPhase, readonly Cell[]> = {
      idle: [
        { turnDraw: true, drawAndPlay: true, expected: 'legal', reason: null },
        { turnDraw: true, drawAndPlay: false, expected: 'legal', reason: null },
        { turnDraw: false, drawAndPlay: true, expected: 'refuse', reason: IDLE_REFUSAL },
        { turnDraw: false, drawAndPlay: false, expected: 'refuse', reason: IDLE_REFUSAL },
      ],
      draw: [
        // Turn-draw on: the pass is the whole point — draw-then-act-or-pass.
        { turnDraw: true, drawAndPlay: true, expected: 'legal', reason: null },
        { turnDraw: true, drawAndPlay: false, expected: 'legal', reason: null },
        // Turn-draw off: draw-and-play decides.
        { turnDraw: false, drawAndPlay: true, expected: 'refuse', reason: DRAW_AND_PLAY_REFUSAL },
        { turnDraw: false, drawAndPlay: false, expected: 'legal', reason: null },
      ],
      place: [
        { turnDraw: true, drawAndPlay: true, expected: 'legal', reason: null },
        { turnDraw: true, drawAndPlay: false, expected: 'legal', reason: null },
        { turnDraw: false, drawAndPlay: true, expected: 'legal', reason: null },
        { turnDraw: false, drawAndPlay: false, expected: 'legal', reason: null },
      ],
      discard: [
        { turnDraw: true, drawAndPlay: true, expected: 'legal', reason: null },
        { turnDraw: true, drawAndPlay: false, expected: 'legal', reason: null },
        { turnDraw: false, drawAndPlay: true, expected: 'legal', reason: null },
        { turnDraw: false, drawAndPlay: false, expected: 'legal', reason: null },
      ],
      'game-over': [
        { turnDraw: true, drawAndPlay: true, expected: 'refuse', reason: GAME_OVER_REFUSAL },
        { turnDraw: true, drawAndPlay: false, expected: 'refuse', reason: GAME_OVER_REFUSAL },
        { turnDraw: false, drawAndPlay: true, expected: 'refuse', reason: GAME_OVER_REFUSAL },
        { turnDraw: false, drawAndPlay: false, expected: 'refuse', reason: GAME_OVER_REFUSAL },
      ],
    };

    for (const [phase, cells] of Object.entries(MATRIX) as [RisingPhase, readonly Cell[]][]) {
      for (const cell of cells) {
        const label =
          `turnDraw=${cell.turnDraw} drawAndPlay=${cell.drawAndPlay} from "${phase}"`;
        it(`${label} → ${cell.expected}`, () => {
          setTurnDrawOverride(cell.turnDraw);
          setDrawAndPlayOverride(cell.drawAndPlay);
          const state = stateIn(phase);
          const result = transition(state, { type: 'end-turn' });

          if (cell.expected === 'legal') {
            expect(result.result.legal).toBe(true);
            expect(result.state.phase).toBe('idle');
            expect(result.state.turn).toBe(state.turn + 1);
          } else {
            expect(result.result.legal).toBe(false);
            if (!result.result.legal) {
              expect(result.result.reason).toBe(cell.reason);
            }
            expect(result.state).toBe(state);
          }
        });
      }
    }

    it('turn-draw on parks a drawn turn in the draw phase even with draw-and-play off (act-or-pass)', () => {
      setTurnDrawOverride(true);
      setDrawAndPlayOverride(false);
      // The draw transition itself always parks in `draw`; what changes with
      // draw-and-play is only which follow-ups are legal.
      const base = createInitialState({ drawDeck: [SPIRIT_ID], startingHand: [] });
      const drawn = transition(base, { type: 'draw' });
      expect(drawn.result.legal).toBe(true);
      expect(drawn.state.phase).toBe('draw');

      // Act-or-pass: the pass always settles the parked turn.
      const passed = transition(drawn.state, { type: 'end-turn' });
      expect(passed.result.legal).toBe(true);
      expect(passed.state.phase).toBe('idle');
      expect(passed.state.turn).toBe(drawn.state.turn + 1);
    });

    it('turn-draw on keeps the drawn turn parked in `draw` after the draw (not auto-settled)', () => {
      setTurnDrawOverride(true);
      setDrawAndPlayOverride(true);
      const base = createInitialState({ drawDeck: [SPIRIT_ID], startingHand: [] });
      const drawn = transition(base, { type: 'draw' });
      expect(drawn.result.legal).toBe(true);
      expect(drawn.state.phase).toBe('draw');
      expect(drawn.state.turn).toBe(base.turn);
    });

    it('turn-draw off defers entirely to draw-and-play: the draw-and-play flag alone decides', () => {
      setTurnDrawOverride(false);
      const base = createInitialState({ drawDeck: [SPIRIT_ID], startingHand: [] });
      const drawn = transition(base, { type: 'draw' }).state;

      setDrawAndPlayOverride(true);
      expect(transition(drawn, { type: 'end-turn' }).result.legal).toBe(false);

      setDrawAndPlayOverride(false);
      expect(transition(drawn, { type: 'end-turn' }).result.legal).toBe(true);
    });

    it('the flag reader itself reports the override each cell sets', () => {
      setTurnDrawOverride(true);
      expect(getTurnDraw()).toBe(true);
      setTurnDrawOverride(false);
      expect(getTurnDraw()).toBe(false);
    });
  });

  // ── AC6 — boundary tests ─────────────────────────────────────────────────
  describe('AC6 — hand-cap and empty-deck boundaries', () => {
    it('at the hand cap the pass draws nothing and leaves the hand untouched', () => {
      setTurnDrawOverride(true);
      setDrawAndPlayOverride(true);
      const fullHand = Array.from({ length: HAND_CAP }, (_, index) => `cap-${index}`);
      const state = stateIn('draw', {
        hand: fullHand,
        drawDeck: ['next-card'],
      });
      const passed = transition(state, { type: 'end-turn' });

      expect(passed.result.legal).toBe(true);
      expect(passed.state.phase).toBe('idle');
      expect(passed.state.turn).toBe(state.turn + 1);
      expect(passed.state.hand).toEqual(fullHand);
      expect(passed.state.hand).toHaveLength(HAND_CAP);
      // The deck card is still in the deck — the pass never draws.
      expect(passed.state.drawDeck).toEqual(['next-card']);
    });

    it('with an empty deck the pass draws nothing, does not throw and leaves the deck empty', () => {
      setTurnDrawOverride(true);
      setDrawAndPlayOverride(true);
      const state = stateIn('draw', {
        hand: ['lonely-card'],
        drawDeck: [],
      });
      const passed = transition(state, { type: 'end-turn' });

      expect(passed.result.legal).toBe(true);
      expect(passed.state.phase).toBe('idle');
      expect(passed.state.turn).toBe(state.turn + 1);
      expect(passed.state.drawDeck).toEqual([]);
      expect(passed.state.hand).toEqual(['lonely-card']);
    });

    it('the end condition is unchanged: at game-over the pass is still refused', () => {
      setTurnDrawOverride(true);
      const state = stateIn('game-over', { hand: [], drawDeck: [] });
      const rejected = transition(state, { type: 'end-turn' });

      expect(rejected.result.legal).toBe(false);
      if (!rejected.result.legal) {
        expect(rejected.result.reason).toBe(GAME_OVER_REFUSAL);
      }
      expect(rejected.state).toBe(state);
    });

    it('no soft-lock: after passing with an empty deck the state stays consistent and playable', () => {
      setTurnDrawOverride(true);
      setDrawAndPlayOverride(true);
      const state = stateIn('idle', {
        hand: [],
        drawDeck: [],
      });
      const passed = transition(state, { type: 'end-turn' });
      expect(passed.result.legal).toBe(true);
      expect(passed.state.phase).toBe('idle');

      // The existing draw gate is untouched: an empty deck still refuses a
      // draw with its existing reason, and the state is untouched.
      const drawAttempt = transition(passed.state, { type: 'draw' });
      expect(drawAttempt.result.legal).toBe(false);
      if (!drawAttempt.result.legal) {
        expect(drawAttempt.result.reason).toBe('The draw deck is empty.');
      }
      expect(drawAttempt.state).toBe(passed.state);

      // A second pass still settles cleanly — the turn machine is not wedged.
      const secondPass = transition(passed.state, { type: 'end-turn' });
      expect(secondPass.result.legal).toBe(true);
      expect(secondPass.result.legal && secondPass.state.phase).toBe('idle');
    });
  });
});
