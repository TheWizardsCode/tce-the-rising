import { describe, expect, it } from 'vitest';
import { ROSTER } from '../../src/TheRisingContent';
import {
  applyPlay,
  evaluateVpOutcome,
  isTimelineComplete,
} from '../../src/TheRisingRules';
import {
  RISING_FINAL_YEAR,
  STARTING_HAND_SIZE,
  createInitialState,
  transition,
  type RisingState,
} from '../../src/TheRisingState';
import { chooseTestimony, drawCard } from '../../src/TheRisingEconomy';
import { playAdversaryRound } from '../../src/TheRisingAdversary';

// Three real, same-era spirits, all in the Norman-Lordship chapter, listed
// here in their canonical order (1110, 1116, 1145 → slots 0, 1, 2).
const EARLIEST = 'diarmait-mac-murchada';
const MIDDLE = 'ruaidri-ua-conchobair';
const LATEST = 'aoife-mac-murrough';
const TARGETS = [EARLIEST, MIDDLE, LATEST] as const;

function spiritById(id: string) {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === id);
  if (!spirit) {
    throw new Error(`Unknown spirit ${id}`);
  }
  return spirit;
}
void spiritById;

/**
 * A small, controllable session: 5 Memory, the three targets as the draw deck
 * order (so draws are deterministic), a low Insight bar and a fixed adversary
 * deck.
 */
function sessionState(overrides: Partial<RisingState> = {}): RisingState {
  return {
    ...createInitialState({
      seed: 'integration-seed',
      difficulty: 'normal',
      memory: 5,
      insightTarget: 5,
      drawDeck: [...TARGETS],
      startingHand: [],
      targetSpiritIds: [...TARGETS],
      adversaryDeck: ['henry-ii', 'strongbow'],
    }),
    ...overrides,
  };
}

/** Draw the front card and choose a question: the card lands in hand. */function drawAndConverse(
  state: RisingState,
  { optionIndex = 0 }: { optionIndex?: number } = {},
): { state: RisingState; drawn: string; testimonyAnswer: string } {
  const drawn = drawCard(state);
  expect(drawn.result.legal).toBe(true);
  expect(drawn.spirit).not.toBeNull();
  const spiritId = drawn.spirit!.id;

  const talking = transition(drawn.state, { type: 'begin-conversation' });
  expect(talking.result.legal).toBe(true);

  const choice = chooseTestimony(talking.state, optionIndex);
  expect(choice.result.legal).toBe(true);
  expect(choice.testimony).not.toBeNull();
  // The draw settles: the card is in hand and the turn has ended.
  expect(choice.state.phase).toBe('idle');
  expect(choice.state.hand).toContain(spiritId);

  return { state: choice.state, drawn: spiritId, testimonyAnswer: choice.testimony!.answer };
}

/** Run a full round: a player action (draw or play) then the adversary turn. */
function fullRound(state: RisingState, spiritId: string, slotIndex: number) {
  return playAdversaryRound(applyPlay(state, spiritId, slotIndex).state);
}
void fullRound;

describe('The Rising — draw-or-play full-round integration (AC1/AC4)', () => {
  it('runs a draw round: draw → converse → card to hand, then the adversary round closes the clock once', () => {
    const initial = sessionState();
    const drawn = drawAndConverse(initial);

    // Economy: one Memory spent on the draw; conversation Insight awarded.
    expect(drawn.state.memory).toBe(initial.memory - 1);
    expect(drawn.state.insight).toBe(1);
    expect(drawn.drawn).toBe(EARLIEST);
    expect(drawn.state.turn).toBe(1);

    // The adversary round closes and advances the clock exactly once.
    const round = playAdversaryRound(drawn.state);
    expect(round.result.legal).toBe(true);
    expect(round.play.adversaryId).toBe('henry-ii');
    expect(round.play.slotIndex).not.toBeNull();
    expect(round.close?.clock).not.toBeNull();
    expect(round.state.turn).toBe(2);
    expect(round.state.clock).toBe(initial.clock + round.close!.clock!.step);
  });

  it('runs a play round: play a hand card to a free slot, then the round closes', () => {
    let state = sessionState();
    // Deal the starting hand explicitly (draw two into hand).
    state = drawAndConverse(state).state;
    state = drawAndConverse(state).state;
    expect(state.hand).toHaveLength(2);

    const played = applyPlay(state, EARLIEST, 0);
    expect(played.result.legal).toBe(true);
    expect(played.placement?.slotIndex).toBe(0);
    expect(played.score).not.toBeNull();
    const ended = transition(played.state, { type: 'end-turn' });
    expect(ended.result.legal).toBe(true);

    // The adversary round closes and advances the clock.
    const round = playAdversaryRound(ended.state);
    expect(round.result.legal).toBe(true);
    expect(round.close?.clock?.advanced).toBe(true);
  });

  it('runs a multi-turn session and completes the timeline by free placement', () => {
    let state = sessionState();
    // Draw all three targets into hand over three turns.
    const drawn: string[] = [];
    for (let index = 0; index < TARGETS.length; index += 1) {
      const result = drawAndConverse(state);
      drawn.push(result.drawn);
      state = result.state;
    }
    expect(drawn).toEqual([...TARGETS]);
    expect(state.hand).toHaveLength(TARGETS.length);

    // Place every card at its exact canonical slot (slots 0..2).
    for (let index = 0; index < TARGETS.length; index += 1) {
      const placed = applyPlay(state, TARGETS[index], index);
      expect(placed.result.legal).toBe(true);
      state = transition(placed.state, { type: 'end-turn' }).state;
      expect(state.phase).toBe('idle');
    }

    expect(isTimelineComplete(state)).toBe(true);
    // Completing the timeline no longer ends the session: the victory-point
    // race is still in progress until the clock reaches 1916.
    const race = evaluateVpOutcome(
      { playerVp: state.playerVp, adversaryVp: state.adversaryVp },
      state.clock,
    );
    expect(race.outcome).toBe('in-progress');
  });

  it('deals the starting hand of three at session creation', () => {
    const state = createInitialState({ seed: 'hand-deal' });
    expect(state.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(state.drawDeck.length + state.hand.length).toBe(ROSTER.spirits.length);
  });

  it('ends on the victory-point race when the Rising clock expires', () => {
    // Near-final clock: a single adversary round pushes the clock to 1916.
    let state = sessionState({ clock: RISING_FINAL_YEAR - 5, hand: [EARLIEST] });
    const placed = applyPlay(state, EARLIEST, 0);
    expect(placed.result.legal).toBe(true);
    state = transition(placed.state, { type: 'end-turn' }).state;

    const round = playAdversaryRound(state);
    expect(round.result.legal).toBe(true);
    expect(round.state.clock).toBe(RISING_FINAL_YEAR);
    // Clock expiry hands the session to the race; the adversary's own-play VP
    // makes the outcome whatever the totals say.
    const race = evaluateVpOutcome(
      { playerVp: round.state.playerVp, adversaryVp: round.state.adversaryVp },
      round.state.clock,
    );
    expect(race.expired).toBe(true);
    expect(['won', 'lost', 'tie']).toContain(race.outcome);
  });
});

describe('The Rising — deterministic conversation sequence (AC4)', () => {
  it('produces the same testimony sequence for the same seed', () => {
    const run = (): { answers: string[]; final: RisingState } => {
      let state = sessionState();
      const answers: string[] = [];
      for (const _spiritId of TARGETS) {
        const turn = drawAndConverse(state, { optionIndex: 1 });
        answers.push(turn.testimonyAnswer);
        state = turn.state;
      }
      return { answers, final: state };
    };

    const first = run();
    const second = run();

    expect(first.answers).toHaveLength(TARGETS.length);
    expect(second.answers).toEqual(first.answers);
    // The full final state is reproducible (same seed, same choices).
    expect(second.final).toEqual(first.final);
  });

  it('records the chosen testimony index on the state for transcript replay', () => {
    const state = sessionState();
    const drawn = drawCard(state);
    const talking = transition(drawn.state, { type: 'begin-conversation' });
    const choice = chooseTestimony(talking.state, 0);
    expect(choice.state.activeTestimonyIndex).toBe(choice.testimonyIndex);
  });
});
