/**
 * 1916: The Rising — hand-card context-menu model
 * (RISE-0MWO7Y5B5001LA98, parent RISE-0MWNEC7QC003KN5W AC1).
 *
 * The right-click menu's **model** is renderer-free: it composes the card's
 * detail lines from the exact tooltip composition
 * ({@link cardTooltipLines} / {@link cardTooltipContent}, so the menu can never
 * show a fact the tooltip does not) and an ordered list of action descriptors
 * derived from the same legality seams the click/drag gestures use
 * (`canPlaceFromHand` for *Play to slot N*, the `discard-spirit` transition for
 * *Discard*).
 *
 * These tests pin that model headlessly — no Phaser, no scene — covering:
 *
 *   - AC1/AC4: detail lines are the tooltip composition, unchanged;
 *   - AC2: stable ids, 1-based labels and the `enabled` flag;
 *   - AC3: illegal actions are **omitted**, never offered disabled;
 *   - AC5: the whole surface above, per card and per selection.
 *
 * The DOM behaviour (paint at cursor, dismissal, clamping) is out of scope here
 * and is covered by the sibling children's browser spec.
 */
import { describe, expect, it } from 'vitest';
import { ADVERSARIES, ROSTER, type Adversary, type Spirit } from '../../src/TheRisingContent';
import { portraitAttribution } from '../../src/TheRisingAttribution';
import {
  cardTooltipContent,
  cardTooltipLines,
  spiritTooltipSource,
} from '../../src/TheRisingCardTooltip';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import { buildHandCardMenu, type ContextMenuRendererFacts } from '../../src/TheRisingContextMenu';

/** Anna Parnell (1852–1911, adult window 1872–1911), dies 1911. */
const ANNA = 'anna-parnell';
/** Edward Carson (1854–1916, adult window 1874–1916), dies 1916. */
const CARSON = 'edward-carson';
/** Michael Davitt (1846–1906, adult window 1864–1906), dies 1906. */
const DAVITT = 'michael-davitt';
/** Diarmait Mac Murchada (adult window 1130–1171). */
const DIARMAIT = 'diarmait-mac-murchada';
/** Cathal Crobhdearg (adult window 1173–1224) — disjoint from Diarmait. */
const CATHAL = 'cathal-crobhdearg';
/** A moment card; a hand can hold moments alongside figures. */
const MOMENT = 'moment-strongbow-waterford';

/** The renderer facts the model needs — era titles resolved exactly as the tooltip does. */
const RENDERER: ContextMenuRendererFacts = {
  eraTitleFor: (eraId) => ROSTER.eras.find((era) => era.id === eraId)?.title ?? eraId,
};

function spirit(id: string): Spirit {
  const found = ROSTER.spirits.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`Unknown spirit: ${id}`);
  return found;
}

function adversary(id: string): Adversary {
  const found = ADVERSARIES.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`Unknown adversary: ${id}`);
  return found;
}

/** A board slot holding the given player spirit. */
function playerSlot(slot: BoardSlot, spiritId: string): BoardSlot {
  const figure = spirit(spiritId);
  return {
    ...slot,
    player: [{ spiritId: figure.id, eraId: figure.eraId, year: figure.dateRange.from }],
  };
}

/** A board slot holding the given adversary card. */
function adversarySlot(slot: BoardSlot, adversaryId: string): BoardSlot {
  const figure = adversary(adversaryId);
  return {
    ...slot,
    adversary: [{ adversaryId: figure.id, eraId: figure.eraId }],
  };
}

/**
 * A state pinned to an exact board shape plus the given hand.
 *
 * The board is assembled directly so a deliberately non-monotonic shape does
 * not have to be reachable through the gates under test (the placement-gate
 * suite's fixture pattern).
 */
function stateWith(options: {
  readonly cards?: Readonly<Record<number, { player?: string; adversary?: string }>>;
  readonly hand?: readonly string[];
  readonly phase?: RisingState['phase'];
}): RisingState {
  const base = createInitialState({
    drawDeck: [],
    adversaryDeck: [],
    startingHand: [...(options.hand ?? [])],
    adversaryHand: [],
  });
  const board = Array.from({ length: BOARD_SLOT_COUNT }, (_, index) => {
    const pinned = options.cards?.[index];
    let slot = base.board[index]!;
    if (pinned?.player) slot = playerSlot(slot, pinned.player);
    if (pinned?.adversary) slot = adversarySlot(slot, pinned.adversary);
    return slot;
  });
  return { ...base, board, phase: options.phase ?? 'place' };
}

describe('TheRisingContextMenu — hand-card details reuse the tooltip composition (AC1/AC4)', () => {
  it('composes exactly the tooltip\'s facts — nothing more, nothing less', () => {
    const card = spirit(DAVITT);
    const state = stateWith({ hand: [DAVITT] });

    const menu = buildHandCardMenu(0, state, RENDERER);
    expect(menu).not.toBeNull();

    const eraTitle = RENDERER.eraTitleFor(card.eraId);
    const attribution = portraitAttribution(card.id, 'spirit')?.lines ?? [];
    const source = spiritTooltipSource(card, eraTitle);

    // The five key facts the tooltip carries (AC1).
    expect(menu!.detailLines[0]).toBe(card.name);
    expect(menu!.detailLines).toContain(`Dates: ${card.dateRange.label}`);
    expect(menu!.detailLines).toContain(`Era: ${eraTitle}`);
    expect(menu!.detailLines).toContain(`Strength: ${card.strength}`);
    expect(menu!.detailLines).toContain(card.summary);

    // AC4: byte-identical to the tooltip's own composition, at its width budget.
    expect(menu!.detailLines).toEqual(cardTooltipLines(source, attribution));
    expect(menu!.detailContent).toBe(cardTooltipContent(source, attribution));
  });

  it('identifies its target by hand index and card id, for event-time re-resolution', () => {
    const state = stateWith({ hand: [DAVITT] });
    expect(buildHandCardMenu(0, state, RENDERER)!.target).toEqual({
      kind: 'hand-card',
      handIndex: 0,
      cardId: DAVITT,
    });
  });

  it('wraps the detail text to the caller\'s width budget as well as the default', () => {
    const card = spirit(DAVITT);
    const state = stateWith({ hand: [DAVITT] });
    const attribution = portraitAttribution(card.id, 'spirit')?.lines ?? [];
    const source = spiritTooltipSource(card, RENDERER.eraTitleFor(card.eraId));
    const budget = { maxWidthPx: 120, charWidthPx: 6.6 };

    const menu = buildHandCardMenu(0, state, RENDERER, { budget })!;
    expect(menu.detailContent).toBe(cardTooltipContent(source, attribution, [], budget));
  });
});

describe('TheRisingContextMenu — action descriptors (AC2)', () => {
  it('offers one Play to slot N per legal slot, ascending, with 1-based labels and stable ids', () => {
    const state = stateWith({ hand: [DAVITT] });
    const menu = buildHandCardMenu(0, state, RENDERER)!;

    expect(menu.actions.map((action) => action.id)).toEqual([
      'play-slot-0',
      'play-slot-1',
      'play-slot-2',
      'play-slot-3',
      'play-slot-4',
      'discard',
    ]);
    expect(menu.actions.map((action) => action.label)).toEqual([
      'Play to Slot 1',
      'Play to Slot 2',
      'Play to Slot 3',
      'Play to Slot 4',
      'Play to Slot 5',
      'Discard',
    ]);
    expect(menu.actions.every((action) => action.enabled)).toBe(true);
  });

  it('labels timeline index 0 as slot 1, and index 2 as slot 3', () => {
    const state = stateWith({ cards: { 0: { player: ANNA }, 2: { adversary: CARSON } }, hand: [DAVITT] });
    const menu = buildHandCardMenu(0, state, RENDERER)!;

    const play = menu.actions.find((action) => action.id === 'play-slot-2')!;
    expect(play.label).toBe('Play to Slot 3');
    expect(play.slotIndex).toBe(2);

    const first = menu.actions.find((action) => action.id === 'play-slot-0')!;
    expect(first.label).toBe('Play to Slot 1');
    expect(first.slotIndex).toBe(0);
  });

  it('orders the play entries before the discard entry', () => {
    const state = stateWith({ hand: [DAVITT] });
    const menu = buildHandCardMenu(0, state, RENDERER)!;
    expect(menu.actions[menu.actions.length - 1]!.id).toBe('discard');
    expect(menu.actions.slice(0, -1).every((action) => action.kind === 'play-to-slot')).toBe(true);
  });
});

describe('TheRisingContextMenu — legality filtering (AC3)', () => {
  it('offers only the slots the play may legally occupy, and omits the rest', () => {
    // Anna (dies 1911) at slot 0, Carson (dies 1916) at slot 2. Davitt (dies
    // 1906) may extend the player's own Anna stack in slot 0 (their adult windows
    // overlap) and may contest Carson in slot 2, but breaks the left→right order
    // in every empty slot in between and after.
    const state = stateWith({
      cards: { 0: { player: ANNA }, 2: { adversary: CARSON } },
      hand: [DAVITT],
    });
    const menu = buildHandCardMenu(0, state, RENDERER)!;

    expect(menu.actions.map((action) => action.id)).toEqual([
      'play-slot-0',
      'play-slot-2',
      'discard',
    ]);
    expect(menu.actions.map((action) => action.id)).not.toContain('play-slot-1');
    expect(menu.actions.map((action) => action.id)).not.toContain('play-slot-3');
    expect(menu.actions.map((action) => action.id)).not.toContain('play-slot-4');
  });

  it('omits every action when the rules reject both the play and the discard', () => {
    const state = stateWith({ hand: [DAVITT], phase: 'draw' });
    const menu = buildHandCardMenu(0, state, RENDERER)!;

    expect(menu.actions).toEqual([]);
    expect(menu.detailContent).toContain(spirit(DAVITT).name);
  });

  it('omits a play the placement gate rejects for a contested slot the play cannot coexist with', () => {
    // Carson's adult window (1874–1916) does not overlap Diarmait's (1130–1171).
    const state = stateWith({
      cards: { 0: { adversary: CARSON } },
      hand: [DIARMAIT],
    });
    const menu = buildHandCardMenu(0, state, RENDERER)!;
    expect(menu.actions.map((action) => action.id)).toEqual(['discard']);
  });

  it('offers Discard whenever the discard seam accepts the card', () => {
    const state = stateWith({ cards: { 0: { adversary: CARSON } }, hand: [DIARMAIT] });
    const menu = buildHandCardMenu(0, state, RENDERER)!;
    expect(menu.actions.map((action) => action.id)).toContain('discard');
  });
});

describe('TheRisingContextMenu — the pending selection is the unit (parent constraint)', () => {
  it('acts on the whole selection when the pressed card belongs to it', () => {
    const state = stateWith({ hand: [DAVITT, ANNA] });
    const menu = buildHandCardMenu(0, state, RENDERER, { selectedHandIndexes: [0, 1] })!;

    expect(menu.handIndexes).toEqual([0, 1]);
    // Both cards in hand, so the discard batch is both — the gesture rule.
    expect(menu.actions.map((action) => action.id)).toContain('discard');
  });

  it('acts on the pressed card alone when it is not part of the selection', () => {
    const state = stateWith({ hand: [DAVITT, ANNA] });
    const menu = buildHandCardMenu(0, state, RENDERER, { selectedHandIndexes: [1] })!;
    expect(menu.handIndexes).toEqual([0]);
  });

  it('refuses the whole discard batch when a carried selection index no longer resolves', () => {
    // `handleDiscardDrop` refuses a batch any of whose cards has gone; the model
    // must not offer a discard that would act on a smaller set.
    const state = stateWith({ hand: [DAVITT] });
    const menu = buildHandCardMenu(0, state, RENDERER, { selectedHandIndexes: [0, 1] })!;

    expect(menu.handIndexes).toEqual([0, 1]);
    expect(menu.actions.map((action) => action.id)).not.toContain('discard');
    // The play still lists the cells a resolvable play may occupy.
    expect(menu.actions.map((action) => action.kind)).toContain('play-to-slot');
  });

  it('offers no play slot for a selection whose cards cannot coexist', () => {
    // Diarmait (adult 1130–1171) and Cathal (adult 1173–1224) never coexisted.
    const state = stateWith({ hand: [DIARMAIT, CATHAL] });
    const menu = buildHandCardMenu(0, state, RENDERER, { selectedHandIndexes: [0, 1] })!;

    expect(menu.handIndexes).toEqual([0, 1]);
    expect(menu.actions.filter((action) => action.kind === 'play-to-slot')).toEqual([]);
    expect(menu.actions.map((action) => action.id)).toEqual(['discard']);
  });
});

describe('TheRisingContextMenu — no hand-card menu for non-figure or absent cards', () => {
  it('returns null for a hand index with no card', () => {
    const state = stateWith({ hand: [DAVITT] });
    expect(buildHandCardMenu(3, state, RENDERER)).toBeNull();
  });

  it('returns null for a moment card, whose facts and actions are not a figure menu', () => {
    const state = stateWith({ hand: [MOMENT] });
    expect(buildHandCardMenu(0, state, RENDERER)).toBeNull();
  });
});
