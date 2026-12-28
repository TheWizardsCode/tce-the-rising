/**
 * 1916: The Rising — context-menu model
 * (RISE-0MWO7Y5B5001LA98 hand cards, RISE-0MWO84D9L004QHBH timeline stacks;
 * parent RISE-0MWNEC7QC003KN5W).
 *
 * The right-click menu's **model** is renderer-free: it composes the card's
 * detail lines from the exact tooltip composition
 * ({@link cardTooltipLines} / {@link cardTooltipContent}, so the menu can never
 * show a fact the tooltip does not) and an ordered list of action descriptors
 * derived from the same legality seams the click/drag gestures use
 * (`canPlaceFromHand` for *Play to slot N*, the `discard-spirit` transition for
 * *Discard*, `canMoveStackOnTimeline` for *Move up* / *Move down* and the
 * `retire-spirit` transition behind `commitRetire` for a stack's *Discard*).
 *
 * These tests pin that model headlessly — no Phaser, no scene — covering:
 *
 *   - AC1/AC4: detail lines are the tooltip composition, unchanged;
 *   - AC2: stable ids, 1-based labels and the `enabled` flag;
 *   - AC3: illegal actions are **omitted**, never offered disabled;
 *   - AC5: the whole surface above, per card and per selection, and the
 *     whole-stack unit of the timeline-stack actions.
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
  stackSummaryLines,
  type CardStackSummary,
} from '../../src/TheRisingCardTooltip';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  effectiveStrength,
  stackMembers,
  stackRepresentativeDeathYear,
  stackStrength,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  resetDrawAndPlayOverride,
  setDrawAndPlayOverride,
} from '../../src/TheRisingDrawAndPlay';
import {
  resetTurnDrawOverride,
  setTurnDrawOverride,
} from '../../src/TheRisingTurnDraw';
import {
  buildBoardStackMenu,
  buildHandCardMenu,
  type ContextMenuRendererFacts,
} from '../../src/TheRisingContextMenu';
import {
  THE_RISING_LAYOUT,
  THE_RISING_VIEWPORT,
  boardSlotCentres,
  createTheRisingLayout,
} from '../../src/scenes/TheRisingLayoutAdapter';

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
  return playerStackSlot(slot, [spiritId]);
}

/** A board slot holding the given player spirits, bottom → top. */
function playerStackSlot(slot: BoardSlot, spiritIds: readonly string[]): BoardSlot {
  return {
    ...slot,
    player: spiritIds.map((spiritId) => {
      const figure = spirit(spiritId);
      return { spiritId: figure.id, eraId: figure.eraId, year: figure.dateRange.from };
    }),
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
  readonly cards?: Readonly<Record<number, { player?: string | readonly string[]; adversary?: string }>>;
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
    if (pinned?.player) {
      slot =
        typeof pinned.player === 'string'
          ? playerSlot(slot, pinned.player)
          : playerStackSlot(slot, pinned.player);
    }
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
    expect(menu.detailContent).toBe(cardTooltipContent(source, attribution, [], [], budget));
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
    // Pin the legacy one-action turn: with draw-and-play and turn-draw off the
    // `draw` phase forbids a discard, so both seams reject and the menu is empty.
    setDrawAndPlayOverride(false);
    setTurnDrawOverride(false);
    try {
      const state = stateWith({ hand: [DAVITT], phase: 'draw' });
      const menu = buildHandCardMenu(0, state, RENDERER)!;

      expect(menu.actions).toEqual([]);
      expect(menu.detailContent).toContain(spirit(DAVITT).name);
    } finally {
      resetDrawAndPlayOverride();
      resetTurnDrawOverride();
    }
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

  it('offers Play to Slot N and Discard for a moment in hand', () => {
    const state = stateWith({ hand: [MOMENT] });
    const menu = buildHandCardMenu(0, state, RENDERER);
    expect(menu).not.toBeNull();
    expect(menu!.actions.filter((action) => action.kind === 'play-to-slot')).toHaveLength(5);
    expect(menu!.actions.map((action) => action.id)).toContain('discard');
    expect(menu!.detailLines.join('\n')).toContain('timeline slot');
  });
});

// ── Timeline stacks (RISE-0MWO84D9L004QHBH) ─────────────────────────────────

/**
 * The stack summary the tooltip would compose for `slotIndex`, built through the
 * same state accessors the model uses — never re-derived by hand.
 */
function expectedStackSummary(state: RisingState, slotIndex: number): CardStackSummary {
  return {
    members: stackMembers(state.board, slotIndex, 'player').map((member) => {
      const figure = spirit(member.spiritId);
      const damage = member.strengthReduction;
      return {
        name: figure.name,
        strength: effectiveStrength(figure.strength, damage),
        ...(damage === undefined || damage <= 0 ? {} : { strengthReduction: damage }),
      };
    }),
    totalStrength: stackStrength(state.board, slotIndex, 'player'),
    representativeDeathYear: stackRepresentativeDeathYear(state.board, slotIndex, 'player'),
  };
}

describe('TheRisingContextMenu — board-stack details reuse the tooltip composition (AC1)', () => {
  it('composes the top member\'s tooltip facts and the stack summary block, unchanged', () => {
    const state = stateWith({ cards: { 2: { player: [DAVITT, ANNA] } } });
    const menu = buildBoardStackMenu({ side: 'player', slotIndex: 2 }, state, RENDERER);
    expect(menu).not.toBeNull();

    const top = spirit(ANNA);
    const summary = expectedStackSummary(state, 2);
    const attribution = portraitAttribution(top.id, 'spirit')?.lines ?? [];
    const source = spiritTooltipSource(top, RENDERER.eraTitleFor(top.eraId));

    // AC1: the stack summary detail lines state depth, total strength and the
    // representative year, then name every member.
    expect(menu!.detailLines).toContain(
      `Stack of 2 — total strength ${summary.totalStrength}, representative year ${summary.representativeDeathYear}`,
    );
    expect(menu!.detailLines).toContain(
      `${spirit(DAVITT).name} (strength ${spirit(DAVITT).strength})`,
    );

    // Single tooltip source: byte-identical to the tooltip for the top card.
    expect(menu!.detailLines).toEqual(
      cardTooltipLines(source, attribution, stackSummaryLines(summary)),
    );
    expect(menu!.detailContent).toBe(
      cardTooltipContent(source, attribution, stackSummaryLines(summary)),
    );
  });

  it('wraps the detail text to the caller\'s width budget as well as the default', () => {
    const state = stateWith({ cards: { 2: { player: [DAVITT, ANNA] } } });
    const top = spirit(ANNA);
    const summary = expectedStackSummary(state, 2);
    const attribution = portraitAttribution(top.id, 'spirit')?.lines ?? [];
    const source = spiritTooltipSource(top, RENDERER.eraTitleFor(top.eraId));
    const budget = { maxWidthPx: 120, charWidthPx: 6.6 };

    const menu = buildBoardStackMenu({ side: 'player', slotIndex: 2 }, state, RENDERER, { budget })!;
    expect(menu.detailContent).toBe(
      cardTooltipContent(source, attribution, stackSummaryLines(summary), [], budget),
    );
  });

  it('identifies the whole stack, bottom → top — never a single member (AC4)', () => {
    const state = stateWith({ cards: { 2: { player: [DAVITT, ANNA] } } });
    const menu = buildBoardStackMenu({ side: 'player', slotIndex: 2 }, state, RENDERER)!;

    expect(menu.target).toEqual({
      kind: 'board-stack',
      side: 'player',
      slotIndex: 2,
      cardIds: [DAVITT, ANNA],
    });
    // Every action is a stack-level operation; none names a member, whichever
    // member the player right-clicked.
    expect(menu.actions.map((action) => action.kind)).toEqual([
      'move-stack-up',
      'move-stack-down',
      'retire',
    ]);
  });
});

describe('TheRisingContextMenu — stack action descriptors (AC2)', () => {
  it('offers Move up (the later slot) then Move down (the earlier slot), then Discard', () => {
    const state = stateWith({ cards: { 2: { player: [DAVITT, ANNA] } } });
    const menu = buildBoardStackMenu({ side: 'player', slotIndex: 2 }, state, RENDERER)!;

    // The producer's rule on RISE-0MWJNMYZ4002CK5V: *Move up* steps a stack
    // to the **next higher-numbered** slot (index 2 → 3) and *Move down* to the
    // next lower one (index 2 → 1). The row is drawn left → right = earlier →
    // later (see the geometry regression below), so *up* is to the right. The
    // listing order stays up-above-down.
    expect(menu.actions.map((action) => [action.id, action.label, action.kind, action.slotIndex])).toEqual([
      ['move-up', 'Move up', 'move-stack-up', 3],
      ['move-down', 'Move down', 'move-stack-down', 1],
      ['retire', 'Discard', 'retire', undefined],
    ]);
    expect(menu.actions.every((action) => action.enabled)).toBe(true);
  });

  it('moves up to the right (later) and down to the left (earlier) on the drawn timeline', () => {
    // The producer's rejection on RISE-0MWJNMYZ4002CK5V is about the
    // **on-screen** direction, not the slot number: *Move up* must move the
    // stack to the **right**, to a later time period, and *Move down* to the
    // **left**, to an earlier one. Tie the menu model to the shipped board row
    // geometry (slot 0 at the left edge, slot 4 at the right) so a relabelling
    // or a mirrored row can never invert the move again.
    const layout = createTheRisingLayout(THE_RISING_LAYOUT, THE_RISING_VIEWPORT);
    const centres = boardSlotCentres(layout.board, BOARD_SLOT_COUNT);
    const state = stateWith({ cards: { 2: { player: [DAVITT, ANNA] } } });
    const menu = buildBoardStackMenu({ side: 'player', slotIndex: 2 }, state, RENDERER)!;

    const up = menu.actions.find((action) => action.id === 'move-up')!;
    const down = menu.actions.find((action) => action.id === 'move-down')!;

    // The row is drawn earlier → later, left → right.
    expect(centres[2]!.x).toBeLessThan(centres[3]!.x);
    expect(centres[2]!.x).toBeGreaterThan(centres[1]!.x);

    // *Move up* lands to the **right** of the source slot…
    expect(up.slotIndex).toBe(3);
    expect(centres[up.slotIndex!]!.x).toBeGreaterThan(centres[2]!.x);
    // …and *Move down* to the **left** of it.
    expect(down.slotIndex).toBe(1);
    expect(centres[down.slotIndex!]!.x).toBeLessThan(centres[2]!.x);
  });

  it('offers only Move up at slot 0 and only Move down at the last slot', () => {
    const first = buildBoardStackMenu(
      { side: 'player', slotIndex: 0 },
      stateWith({ cards: { 0: { player: [DAVITT] } } }),
      RENDERER,
    )!;
    expect(first.actions.map((action) => [action.id, action.slotIndex])).toEqual([
      ['move-up', 1],
      ['retire', undefined],
    ]);

    const lastSlot = BOARD_SLOT_COUNT - 1;
    const last = buildBoardStackMenu(
      { side: 'player', slotIndex: lastSlot },
      stateWith({ cards: { [lastSlot]: { player: [DAVITT] } } }),
      RENDERER,
    )!;
    expect(last.actions.map((action) => [action.id, action.slotIndex])).toEqual([
      ['move-down', lastSlot - 1],
      ['retire', undefined],
    ]);
  });

  it('offers neither move when both adjacent slots are occupied', () => {
    const state = stateWith({
      cards: {
        1: { adversary: CARSON },
        2: { player: [DAVITT, ANNA] },
        3: { adversary: CARSON },
      },
    });
    const menu = buildBoardStackMenu({ side: 'player', slotIndex: 2 }, state, RENDERER)!;
    expect(menu.actions.map((action) => action.id)).toEqual(['retire']);
  });

  it('does not offer a move into a slot already holding another player stack', () => {
    const state = stateWith({ cards: { 1: { player: [CATHAL] }, 2: { player: [DAVITT, ANNA] } } });
    const menu = buildBoardStackMenu({ side: 'player', slotIndex: 2 }, state, RENDERER)!;
    // Slot 1 is taken, so only the later slot (slot 3) is a *Move up* target.
    expect(menu.actions.map((action) => action.id)).toEqual(['move-up', 'retire']);
  });
});

describe('TheRisingContextMenu — stack retire legality (AC3)', () => {
  it('omits Discard for a contested slot but keeps a legal adjacent move', () => {
    const state = stateWith({
      cards: { 2: { player: [DAVITT, ANNA], adversary: CARSON } },
    });
    const menu = buildBoardStackMenu({ side: 'player', slotIndex: 2 }, state, RENDERER)!;

    expect(menu.actions.map((action) => action.id)).toEqual(['move-up', 'move-down']);
    expect(menu.actions.map((action) => action.id)).not.toContain('retire');
  });

  it('omits Discard when the retire seam refuses the phase', () => {
    const state = stateWith({ cards: { 2: { player: [DAVITT] } }, phase: 'discard' });
    const menu = buildBoardStackMenu({ side: 'player', slotIndex: 2 }, state, RENDERER)!;

    expect(menu.actions.map((action) => action.id)).toEqual(['move-up', 'move-down']);
  });

  it('offers Discard for an uncontested stack in an action phase', () => {
    const state = stateWith({ cards: { 2: { player: [DAVITT, ANNA] } }, phase: 'idle' });
    const menu = buildBoardStackMenu({ side: 'player', slotIndex: 2 }, state, RENDERER)!;
    expect(menu.actions.map((action) => action.id)).toContain('retire');
  });

  it('offers Discard for the player\'s uncontested one-card stack', () => {
    const state = stateWith({ cards: { 2: { player: [DAVITT] } } });
    const menu = buildBoardStackMenu({ side: 'player', slotIndex: 2 }, state, RENDERER)!;
    expect(menu.actions.map((action) => action.id)).toContain('retire');
  });
});

describe('TheRisingContextMenu — a one-card slot matches the tooltip', () => {
  it('shows the card\'s tooltip facts and no invented stack summary', () => {
    const state = stateWith({ cards: { 2: { player: [DAVITT] } } });
    const menu = buildBoardStackMenu({ side: 'player', slotIndex: 2 }, state, RENDERER)!;

    const card = spirit(DAVITT);
    const attribution = portraitAttribution(card.id, 'spirit')?.lines ?? [];
    const source = spiritTooltipSource(card, RENDERER.eraTitleFor(card.eraId));

    expect(menu.detailLines).toEqual(cardTooltipLines(source, attribution));
    expect(menu.detailLines.some((line) => line.startsWith('Stack of'))).toBe(false);
  });
});

describe('TheRisingContextMenu — no stack menu for empty, adversary or out-of-range slots', () => {
  it('returns null for an empty slot', () => {
    const state = stateWith({ hand: [DAVITT] });
    expect(buildBoardStackMenu({ side: 'player', slotIndex: 2 }, state, RENDERER)).toBeNull();
  });

  it('returns null for a slot holding only an adversary card', () => {
    const state = stateWith({ cards: { 2: { adversary: CARSON } } });
    expect(buildBoardStackMenu({ side: 'player', slotIndex: 2 }, state, RENDERER)).toBeNull();
  });

  it('returns null for the adversary side, which is not player-controllable', () => {
    const state = stateWith({ cards: { 2: { adversary: CARSON } } });
    expect(buildBoardStackMenu({ side: 'adversary', slotIndex: 2 }, state, RENDERER)).toBeNull();
  });

  it('returns null for an out-of-range slot', () => {
    const state = stateWith({ cards: { 2: { player: [DAVITT] } } });
    expect(buildBoardStackMenu({ side: 'player', slotIndex: BOARD_SLOT_COUNT }, state, RENDERER)).toBeNull();
  });
});
