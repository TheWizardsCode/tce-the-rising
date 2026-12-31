import { describe, expect, it } from 'vitest';
import { ROSTER } from '../../src/TheRisingContent';
import {
  createInitialState,
  stackMembers,
  type RisingState,
} from '../../src/TheRisingState';
import {
  CONVERSATION_OPTION_COUNT,
  SPIRIT_DRAW_MEMORY_COST,
  SPIRIT_MEET_MEMORY_COST,
  canDrawCard,
  chooseTestimony,
  conversationOptions,
  drawCard,
} from '../../src/TheRisingEconomy';
import { playAdversaryRound } from '../../src/TheRisingAdversary';

const SPIRIT_ID = 'diarmait-mac-murchada';
const OTHER_SPIRIT_ID = 'ruaidri-ua-conchobair';

describe('TheRisingEconomy — free draw (AC1/AC2)', () => {
  it('draws the front card into hand for free (cost is always zero)', () => {
    const initial = createInitialState({ drawDeck: [SPIRIT_ID] });
    const drawn = drawCard(initial);

    expect(drawn.result.legal).toBe(true);
    expect(drawn.cost).toBe(SPIRIT_MEET_MEMORY_COST);
    expect(drawn.cost).toBe(SPIRIT_DRAW_MEMORY_COST);
    expect(drawn.cost).toBe(0);
    expect(drawn.spirit?.id).toBe(SPIRIT_ID);
    // Free draw: the card moves straight into hand, no conversation phase.
    expect(drawn.state.hand).toContain(SPIRIT_ID);
    expect(drawn.state.drawDeck).toEqual([]);
    // The source state is never mutated.
    expect(initial.drawDeck).toEqual([SPIRIT_ID]);
  });

  it('rejects a draw when the deck is empty or the hand is at the cap', () => {
    const empty = createInitialState({ drawDeck: [] });
    const rejected = drawCard(empty);
    expect(rejected.result.legal).toBe(false);
    expect(rejected.state).toBe(empty);
    expect(rejected.spirit).toBeNull();

    const atCap = createInitialState({
      startingHand: ['a', 'b', 'c', 'd', 'e'],
      drawDeck: [SPIRIT_ID],
    });
    expect(drawCard(atCap).result.legal).toBe(false);
  });

  it('mirrors drawCard in canDrawCard', () => {
    expect(canDrawCard(createInitialState({ drawDeck: [SPIRIT_ID] })).legal).toBe(true);
    expect(canDrawCard(createInitialState({ drawDeck: [] })).legal).toBe(false);
  });

  it('never touches Memory or Insight (the economy is retired)', () => {
    const drawn = drawCard(createInitialState({ drawDeck: [SPIRIT_ID] }));
    expect(drawn.cost).toBe(0);
    expect(('memory' in drawn.state ? Number(drawn.state.memory) : 0)).toBe(0);
    expect(('insight' in drawn.state ? Number(drawn.state.insight) : 0)).toBe(0);
  });
});

describe('TheRisingEconomy — conversation retired (AC2)', () => {
  it('offers no questions — the conversation mechanic is retired', () => {
    const state = createInitialState({ drawDeck: [SPIRIT_ID] });
    expect(conversationOptions(state)).toEqual([]);
    expect(conversationOptions(state, SPIRIT_ID)).toEqual([]);
    expect(CONVERSATION_OPTION_COUNT).toBeGreaterThan(0); // legacy constant retained
  });

  it('rejects every testimony choice with a clear retired message', () => {
    const state: RisingState = createInitialState({ drawDeck: [SPIRIT_ID] });
    const choice = chooseTestimony(state, 0);
    expect(choice.result.legal).toBe(false);
    expect(choice.testimony).toBeNull();
    expect(choice.insightAwarded).toBe(0);
    expect(choice.state).toBe(state);
    if (!choice.result.legal) {
      expect(choice.result.reason.toLowerCase()).toContain('retired');
    }
  });

  it('returns no options when no spirit is active', () => {
    expect(conversationOptions(createInitialState())).toEqual([]);
  });
});

describe('TheRisingAdversary — one deterministic play per round (AC1/AC2)', () => {
  it('plays exactly one adversary per completed round', () => {
    const initial = createInitialState({
      adversaryDeck: ['henry-ii', 'strongbow'],
      drawDeck: [],
    });
    const round = playAdversaryRound(initial);
    expect(round.result.legal).toBe(true);
    // The reply-aware search (RISE-0MWO54MAC008SIJ7 AC1) holds the strongest
    // card back from the player's reply and plays henry-ii first, instead of
    // the retired draw-then-strongest fallback.
    expect(round.play.adversaryId).toBe('henry-ii');
    expect(round.play.slotIndex).not.toBeNull();
    // The adversary played onto the shared board.
    expect(
      round.state.board.some((_slot, index) =>
        stackMembers(round.state.board, index, 'adversary').some(
          (member) => member.adversaryId === 'henry-ii',
        ),
      ),
    ).toBe(true);
  });

  it('is skipped (rejected) when the adversary deck is exhausted', () => {
    const state = createInitialState({ adversaryDeck: [], drawDeck: [] });
    const round = playAdversaryRound(state);
    expect(round.result.legal).toBe(false);
    expect(round.state).toBe(state);
    expect(round.play.adversaryId).toBeNull();
  });
});

// Retain the OTHER_SPIRIT_ID binding for symmetry with the legacy fixtures.
void OTHER_SPIRIT_ID;

// Keep ROSTER referenced so the fixture import stays meaning.
void ROSTER;
