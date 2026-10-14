import { describe, expect, it } from 'vitest';
import { ROSTER } from '../../src/TheRisingContent';
import { createInitialState, transition, type RisingState } from '../../src/TheRisingState';
import {
  CONVERSATION_INSIGHT,
  CONVERSATION_OPTION_COUNT,
  SPIRIT_DRAW_MEMORY_COST,
  SPIRIT_MEET_MEMORY_COST,
  canDrawCard,
  chooseTestimony,
  conversationOptions,
  conversationSeed,
  drawCard,
  testimonyOrder,
} from '../../src/TheRisingEconomy';
import { playAdversaryRound } from '../../src/TheRisingAdversary';

const SPIRIT_ID = 'diarmait-mac-murchada';
const OTHER_SPIRIT_ID = 'ruaidri-ua-conchobair';

/** Drive a fresh state to the `conversing` phase by drawing the front card. */
function conversingState(
  spiritId = SPIRIT_ID,
  { seed = 'alpha', memory = 10 }: { seed?: string; memory?: number } = {},
): RisingState {
  const drawn = drawCard(createInitialState({ seed, memory, drawDeck: [spiritId] }), { drawCost: 1 });
  expect(drawn.result.legal).toBe(true);
  const talking = transition(drawn.state, { type: 'begin-conversation' });
  expect(talking.result.legal).toBe(true);
  return talking.state;
}

describe('TheRisingEconomy — Memory economy: the draw (AC1)', () => {
  it('deducts the fixed Memory cost when a card is drawn', () => {
    const initial = createInitialState({ memory: 5, drawDeck: [SPIRIT_ID] });
    const drawn = drawCard(initial);

    expect(drawn.result.legal).toBe(true);
    expect(drawn.cost).toBe(SPIRIT_MEET_MEMORY_COST);
    expect(drawn.cost).toBe(SPIRIT_DRAW_MEMORY_COST);
    expect(drawn.state.memory).toBe(initial.memory - SPIRIT_MEET_MEMORY_COST);
    expect(drawn.state.maxMemory).toBe(initial.maxMemory);
    // The draw drives the state machine and activates the front card.
    expect(drawn.state.phase).toBe('meeting');
    expect(drawn.state.activeSpiritId).toBe(SPIRIT_ID);
    expect(drawn.state.drawDeck).toEqual([]);
    // The card is not yet in hand — it lands there when the testimony is chosen.
    expect(drawn.state.hand).not.toContain(SPIRIT_ID);
    // The source state is never mutated.
    expect(initial.memory).toBe(5);
  });

  it('rejects a draw when Memory is insufficient and leaves the state untouched', () => {
    const broke = createInitialState({ memory: 0, drawDeck: [SPIRIT_ID] });
    const drawn = drawCard(broke);

    expect(drawn.result.legal).toBe(false);
    if (!drawn.result.legal) {
      expect(drawn.result.reason.toLowerCase()).toContain('memory');
    }
    expect(drawn.state).toBe(broke);
    expect(drawn.state.phase).toBe('idle');
    expect(drawn.state.hand).toEqual([]);
  });

  it('mirrors drawCard in canDrawCard across affordable and unaffordable states', () => {
    const rich = createInitialState({ memory: 2, drawDeck: [SPIRIT_ID] });
    expect(canDrawCard(rich).legal).toBe(true);
    expect(drawCard(rich).result.legal).toBe(true);

    const poor = createInitialState({ memory: 0, drawDeck: [SPIRIT_ID] });
    expect(canDrawCard(poor).legal).toBe(false);
    expect(drawCard(poor).result.legal).toBe(false);
  });

  it('honours a configurable draw cost', () => {
    const state = createInitialState({ memory: 2, drawDeck: [SPIRIT_ID] });
    expect(drawCard(state, { drawCost: 3 }).result.legal).toBe(false);

    const affordable = drawCard(state, { drawCost: 2 });
    expect(affordable.result.legal).toBe(true);
    expect(affordable.state.memory).toBe(0);
  });

  it('rejects drawing an empty deck and wrong-phase draws', () => {
    const empty = createInitialState({ drawDeck: [] });
    expect(canDrawCard(empty).legal).toBe(false);
    expect(drawCard(empty).spirit).toBeNull();

    const drawn = drawCard(createInitialState({ memory: 5, drawDeck: [SPIRIT_ID] }));
    // Cannot draw again while already in a turn.
    expect(canDrawCard(drawn.state).legal).toBe(false);
    expect(drawCard(drawn.state).state).toBe(drawn.state);
  });

  it('does not let Memory go below the zero floor even with a fractional cost', () => {
    const state = createInitialState({ memory: 1, drawDeck: [SPIRIT_ID] });
    expect(drawCard(state, { drawCost: 2 }).result.legal).toBe(false);
    expect(state.memory).toBe(1);
  });
});

describe('TheRisingEconomy — Conversation mechanic (AC2)', () => {
  it('offers between two and three questions with non-empty text', () => {
    const state = conversingState();
    const options = conversationOptions(state);

    expect(options.length).toBeGreaterThanOrEqual(2);
    expect(options.length).toBeLessThanOrEqual(CONVERSATION_OPTION_COUNT);
    for (const option of options) {
      expect(option.question.trim().length).toBeGreaterThan(0);
      expect(option.index).toBe(options.indexOf(option));
    }
  });

  it('presents the questions in a deterministic order for a seed and spirit', () => {
    const first = conversationOptions(conversingState(SPIRIT_ID, { seed: 'alpha' }));
    const second = conversationOptions(conversingState(SPIRIT_ID, { seed: 'alpha' }));
    expect(second.map((option) => option.question)).toEqual(
      first.map((option) => option.question),
    );

    // The underlying order is a permutation of every testimony index.
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === SPIRIT_ID)!;
    const order = testimonyOrder(spirit, 123);
    expect([...order].sort((a, b) => a - b)).toEqual(
      spirit.testimonies.map((_t, index) => index),
    );
  });

  it('derives the option seed from the session seed and spirit id', () => {
    expect(conversationSeed(7, SPIRIT_ID)).toBe(conversationSeed(7, SPIRIT_ID));
    expect(conversationSeed(7, SPIRIT_ID)).not.toBe(conversationSeed(8, SPIRIT_ID));
    expect(conversationSeed(7, SPIRIT_ID)).not.toBe(conversationSeed(7, OTHER_SPIRIT_ID));
  });

  it('awards Insight, yields the testimony and settles the card into hand', () => {
    const state = conversingState();
    const options = conversationOptions(state);
    const chosen = chooseTestimony(state, 0);

    expect(chosen.result.legal).toBe(true);
    expect(chosen.insightAwarded).toBe(CONVERSATION_INSIGHT);
    expect(chosen.state.insight).toBe(state.insight + CONVERSATION_INSIGHT);
    // The draw completes: phase returns to idle and the card lands in hand.
    expect(chosen.state.phase).toBe('idle');
    expect(chosen.state.hand).toContain(SPIRIT_ID);
    expect(chosen.state.activeSpiritId).toBeNull();
    expect(chosen.testimony).not.toBeNull();
    expect(chosen.testimony!.question).toBe(options[0].question);
    expect(chosen.testimonyIndex).toBe(options[0].testimonyIndex);
    // Every testimony carries a resolvable source citation.
    expect(chosen.testimony!.source.id.length).toBeGreaterThan(0);
  });

  it('is deterministic: same seed + same chosen index → same testimony', () => {
    const first = chooseTestimony(conversingState(SPIRIT_ID, { seed: 'beta' }), 1);
    const second = chooseTestimony(conversingState(SPIRIT_ID, { seed: 'beta' }), 1);

    expect(first.testimony!.answer).toBe(second.testimony!.answer);
    expect(first.testimonyIndex).toBe(second.testimonyIndex);
    expect(first.state.insight).toBe(second.state.insight);
  });

  it('rejects an out-of-range or non-integer question index without mutating state', () => {
    const state = conversingState();
    const offered = conversationOptions(state).length;
    for (const index of [-1, offered, offered + 5, 1.5, Number.NaN]) {
      const choice = chooseTestimony(state, index);
      expect(choice.result.legal).toBe(false);
      expect(choice.state).toBe(state);
      expect(choice.testimony).toBeNull();
    }
  });

  it('rejects a testimony choice outside the conversing phase', () => {
    const idle = createInitialState();
    const choice = chooseTestimony(idle, 0);
    expect(choice.result.legal).toBe(false);
    expect(choice.state).toBe(idle);
    if (!choice.result.legal) {
      expect(choice.result.reason).toContain('Cannot choose a testimony');
    }
  });

  it('returns no options when no spirit is active', () => {
    expect(conversationOptions(createInitialState())).toEqual([]);
  });
});

describe('TheRisingEconomy — economy + conversation flow (AC1, AC2)', () => {
  it('runs draw → converse within the Memory budget', () => {
    const initial = createInitialState({ memory: 3, drawDeck: [SPIRIT_ID] });
    const drawn = drawCard(initial);
    expect(drawn.state.memory).toBe(2);

    const talking = transition(drawn.state, { type: 'begin-conversation' });
    expect(talking.result.legal).toBe(true);

    const choice = chooseTestimony(talking.state, 0);
    expect(choice.result.legal).toBe(true);
    expect(choice.state.phase).toBe('idle');
    expect(choice.state.hand).toContain(SPIRIT_ID);
  });

  it('completes an adversary round headlessly with a deterministic slot', () => {
    const initial = createInitialState({ adversaryDeck: ['henry-ii'], drawDeck: [] });
    const round = playAdversaryRound(initial);
    expect(round.result.legal).toBe(true);
    expect(round.play.adversaryId).toBe('henry-ii');
    expect(round.play.slotIndex).not.toBeNull();
    expect(round.close?.clock).not.toBeNull();
    // The adversary gained its own-play VP for the round.
    expect(round.play.adversaryVpGained).toBeGreaterThan(0);
    expect(round.state.adversaryVp).toBe(round.play.adversaryVpGained);
  });
});

// ── RISE-0MV7AA54F004ZX3T: adversary round model ───────────────────────────

describe('TheRisingAdversary — one deterministic play per round (F7 AC4)', () => {
  it('plays exactly one adversary per completed round', () => {
    const initial = createInitialState({
      adversaryDeck: ['henry-ii', 'strongbow'],
      drawDeck: [],
    });
    const round = playAdversaryRound(initial);
    expect(round.result.legal).toBe(true);
    expect(round.play.adversaryId).toBe('henry-ii');
    expect(round.state.adversaryDeck).toEqual(['strongbow']);
    expect(round.state.adversaryTimeline).toHaveLength(1);
  });

  it('is skipped (rejected) when the adversary deck is exhausted', () => {
    const state = createInitialState({ adversaryDeck: [], drawDeck: [] });
    const round = playAdversaryRound(state);
    expect(round.result.legal).toBe(false);
    expect(round.state).toBe(state);
    expect(round.play.adversaryId).toBeNull();
  });

  it('keeps the counter/decline vocabulary retired (no response step)', () => {
    // The adversary round result has a `close` (round end + clock), not a
    // counter/decline response — the retired interaction surface is gone.
    const state = createInitialState({ adversaryDeck: ['henry-ii'], drawDeck: [] });
    const round = playAdversaryRound(state);
    expect(round.close).not.toBeNull();
    expect((round as { response?: unknown }).response).toBeUndefined();
  });
});
