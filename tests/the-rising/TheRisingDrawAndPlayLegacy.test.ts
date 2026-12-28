/**
 * 1916: The Rising — flag-off legacy one-action turn regression
 * (RISE-0MX1ULHRU006VXUJ).
 *
 * The draw-and-play flag is **on by default**, so the rest of the suite mostly
 * exercises the two-step turn. This file explicitly locks the **flag-off**
 * branch so a future change to the default or to the rules cannot silently
 * break the legacy build:
 *
 *   - a draw ends the turn — `end-turn` returns to `idle` and advances it;
 *   - a play or a discard is refused in the `draw` phase;
 *   - the adversary takes exactly one action per round (it draws, not draws
 *     and then acts).
 *
 * It complements, and does not replace, the flag-on specs in the state,
 * adversary, controller and harness suites.
 *
 * @module tests/the-rising/TheRisingDrawAndPlayLegacy
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ROSTER } from '../../src/TheRisingContent';
import {
  createInitialState,
  transition,
  type RisingState,
} from '../../src/TheRisingState';
import { canPlaceFromHand } from '../../src/TheRisingRules';
import { playAdversaryRound } from '../../src/TheRisingAdversary';
import {
  getDrawAndPlay,
  resetDrawAndPlayOverride,
  setDrawAndPlayOverride,
} from '../../src/TheRisingDrawAndPlay';
import {
  resetTurnDrawOverride,
  setTurnDrawOverride,
} from '../../src/TheRisingTurnDraw';

const SPIRIT = ROSTER.spirits[0]!;

describe('The Rising — flag-off legacy one-action turn (RISE-0MX1ULHRU006VXUJ)', () => {
  // Both flags off is the legacy one-action build: with turn-draw on, the
  // parked `draw` phase is the full action window and admits a play or discard
  // (TheRisingTurnDrawPhaseWindow).
  beforeEach(() => {
    setDrawAndPlayOverride(false);
    setTurnDrawOverride(false);
  });
  afterEach(() => {
    resetDrawAndPlayOverride();
    resetTurnDrawOverride();
  });

  it('resolves the flag off', () => {
    expect(getDrawAndPlay()).toBe(false);
  });

  it('a draw ends the turn: end-turn returns to idle and increments the turn', () => {
    const state = createInitialState({
      drawDeck: ['a-card', 'b-card'],
      startingHand: [],
    });
    const drawn = transition(state, { type: 'draw' });

    expect(drawn.result.legal).toBe(true);
    expect(drawn.state.phase).toBe('draw');

    const ended = transition(drawn.state, { type: 'end-turn' });

    expect(ended.result.legal).toBe(true);
    expect(ended.state.phase).toBe('idle');
    expect(ended.state.turn).toBe(state.turn + 1);
  });

  it('rejects a play and a discard in the draw phase', () => {
    const state: RisingState = {
      ...createInitialState({ drawDeck: [], startingHand: [SPIRIT.id] }),
      phase: 'draw',
    };

    expect(canPlaceFromHand(state, SPIRIT.id, 0).legal).toBe(false);
    expect(
      transition(state, { type: 'discard-spirit', spiritIds: [SPIRIT.id] })
        .result.legal,
    ).toBe(false);
  });

  it('the adversary takes exactly one action: it draws while a legal draw exists (draw-while-legal restored)', () => {
    const state = createInitialState({
      seed: 'flag-off-adversary',
      drawDeck: [],
      startingHand: [],
      adversaryDeck: ['a-card', 'c-card', 'd-card'],
      adversaryHand: ['a-card'],
    });

    const round = playAdversaryRound(state);

    // The draw-while-legal precedence is restored (RISE-0MWO54MO6002FTJP):
    // a legal draw outranks a fallback placement, so the flag-off turn draws to
    // grow the hand instead of placing the lone card.
    expect(round.decision).toBe('draw');
    expect(round.draw).not.toBeNull();
    expect(round.play.adversaryId).toBeNull();
  });
});
