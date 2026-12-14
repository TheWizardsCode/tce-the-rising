/**
 * 1916: The Rising — slot year-span label contract
 * (RISE-0MX0I5F5N009L4KR child RISE-0MX0MVFHX000MOUK).
 *
 * The contract the renderer item is driven by: every span case stands on a
 * board fixture whose declared expectation the renderer may rely on, and the
 * label / object-name wording is pinned here rather than re-invented per test.
 *
 * The fixtures declare their own years (the `attritionFixtures.ts` precedent),
 * so a later change to the intersection rule breaks a test here instead of
 * silently moving a label.
 */
import { describe, expect, it } from 'vitest';
import {
  SLOT_YEAR_SPAN_EMPTY_OVERLAP_LABEL,
  formatSlotYearSpanLabel,
  slotAdultWindowSpan,
  slotYearSpanLabelSide,
} from '../../src/TheRisingSlotYearSpan';
import { BOARD_SLOT_COUNT } from '../../src/TheRisingState';
import {
  ANNA_PARNELL,
  DIARMAIT,
  HENRY_II,
  LORD_EDWARD_FITZGERALD,
  ROBERT_EMMET,
  RUAIDRI,
  SLOT_YEAR_SPAN_FIXTURES,
  SLOT_YEAR_SPAN_OBJECT_NAME_PREFIX,
  THOMAS_FRANCIS_MEAGHER,
  WILLIAM_MONSELL,
  adversaryOnlyBoard,
  assertSlotYearSpanName,
  assertSlotYearSpanObject,
  boundaryOverlapBoard,
  contestedBoard,
  emptySlotBoard,
  playerOnlyBoard,
  readSlotYearSpanObject,
  slotYearSpanObjectName,
  type SlotOccupant,
  type SlotYearSpanFixture,
} from './slotYearSpanFixtures';

/** The shipped-roster fixtures, named for the span case each stands up. */
const CASES: readonly (readonly [string, SlotYearSpanFixture])[] = [
  ['empty', SLOT_YEAR_SPAN_FIXTURES.empty],
  ['single player occupant', SLOT_YEAR_SPAN_FIXTURES.playerOnly],
  ['single adversary occupant', SLOT_YEAR_SPAN_FIXTURES.adversaryOnly],
  ['both sides', SLOT_YEAR_SPAN_FIXTURES.bothSides],
  ['boundary-year-only overlap', SLOT_YEAR_SPAN_FIXTURES.boundaryOverlap],
  ['empty intersection', SLOT_YEAR_SPAN_FIXTURES.emptyIntersection],
];

describe('slotYearSpanFixtures — the span cases exist', () => {
  it('AC1 — an empty board declares null/empty for every slot', () => {
    const fixture = emptySlotBoard();
    expect(fixture.expectations).toHaveLength(BOARD_SLOT_COUNT);
    for (const expectation of fixture.expectations) {
      expect(expectation.span).toBeNull();
      expect(expectation.label).toBe('');
    }
    for (const slot of fixture.board) {
      expect(slot.player).toHaveLength(0);
      expect(slot.adversary).toHaveLength(0);
    }
  });

  it('AC1 — a single player occupant sits on the player side only', () => {
    const fixture = playerOnlyBoard(DIARMAIT);
    expect(fixture.board[0]!.player.map((placed) => placed.spiritId)).toEqual([DIARMAIT.cardId]);
    expect(fixture.board[0]!.adversary).toHaveLength(0);
  });

  it('AC1 — a single adversary occupant sits on the adversary side only', () => {
    const fixture = adversaryOnlyBoard(HENRY_II);
    expect(fixture.board[1]!.adversary.map((placed) => placed.adversaryId)).toEqual([
      HENRY_II.cardId,
    ]);
    expect(fixture.board[1]!.player).toHaveLength(0);
  });

  it('AC1 — a both-sides fixture holds a stack on each side of one slot', () => {
    const fixture = contestedBoard([DIARMAIT], [HENRY_II]);
    expect(fixture.board[2]!.player.map((placed) => placed.spiritId)).toEqual([DIARMAIT.cardId]);
    expect(fixture.board[2]!.adversary.map((placed) => placed.adversaryId)).toEqual([
      HENRY_II.cardId,
    ]);
  });

  it('AC1 — a fixture resolves only the ids it declares (no roster reads)', () => {
    const fixture = SLOT_YEAR_SPAN_FIXTURES.playerOnly;
    expect(fixture.resolve(DIARMAIT.cardId)).toEqual({ from: 1130, to: 1171 });
    // A shipped id this fixture never declared stays unresolved: the window
    // comes from the declaration, not from the roster.
    expect(fixture.resolve(RUAIDRI.cardId)).toBeNull();
  });

  it('AC2 — the empty-intersection case is reachable through the contested-slot exception', () => {
    const fixture = SLOT_YEAR_SPAN_FIXTURES.emptyIntersection;
    // A contested slot: both sides hold a stack.
    expect(fixture.board[4]!.player.map((placed) => placed.spiritId)).toEqual([
      THOMAS_FRANCIS_MEAGHER.cardId,
      ANNA_PARNELL.cardId,
    ]);
    expect(fixture.board[4]!.adversary.map((placed) => placed.adversaryId)).toEqual([
      WILLIAM_MONSELL.cardId,
    ]);
    // Each player figure meets the opposing occupant on its own…
    const monsell = { from: 1832, to: 1894 };
    expect(fixture.resolve(THOMAS_FRANCIS_MEAGHER.cardId)).toEqual({ from: 1843, to: 1867 });
    expect(fixture.resolve(ANNA_PARNELL.cardId)).toEqual({ from: 1872, to: 1911 });
    expect(fixture.resolve(WILLIAM_MONSELL.cardId)).toEqual(monsell);
    // …but Meagher and Anna Parnell share no adult year with each other, which
    // the contested-slot exception permits.
    const meagher = fixture.resolve(THOMAS_FRANCIS_MEAGHER.cardId)!;
    const parnell = fixture.resolve(ANNA_PARNELL.cardId)!;
    expect(meagher.to).toBeLessThan(parnell.from);
    expect(Math.max(meagher.from, parnell.from, monsell.from)).toBe(1872);
    expect(Math.min(meagher.to, parnell.to, monsell.to)).toBe(1867);
  });
});

describe('slotAdultWindowSpan — pinned over every case', () => {
  it('AC2 — a single player occupant yields its own window', () => {
    const fixture = SLOT_YEAR_SPAN_FIXTURES.playerOnly;
    expect(slotAdultWindowSpan(fixture.board, 0, fixture.resolve)).toEqual({ from: 1130, to: 1171 });
  });

  it('AC2 — a single adversary occupant yields its own window', () => {
    const fixture = SLOT_YEAR_SPAN_FIXTURES.adversaryOnly;
    expect(slotAdultWindowSpan(fixture.board, 1, fixture.resolve)).toEqual({ from: 1153, to: 1189 });
  });

  it('AC2 — occupants on both sides are intersected across the whole slot', () => {
    const fixture = SLOT_YEAR_SPAN_FIXTURES.bothSides;
    // Diarmait [1130,1171] ∩ Henry II [1153,1189] = [1153,1171].
    expect(slotAdultWindowSpan(fixture.board, 2, fixture.resolve)).toEqual({ from: 1153, to: 1171 });
  });

  it('AC2 — an intersection that survives on one boundary year stays inclusive', () => {
    const fixture = SLOT_YEAR_SPAN_FIXTURES.boundaryOverlap;
    // FitzGerald [1783,1798] and Emmet [1798,1803] meet only at 1798.
    expect(slotAdultWindowSpan(fixture.board, 3, fixture.resolve)).toEqual({ from: 1798, to: 1798 });
  });

  it('AC2 — occupants with no common year yield an empty window, never null', () => {
    const fixture = SLOT_YEAR_SPAN_FIXTURES.emptyIntersection;
    const span = slotAdultWindowSpan(fixture.board, 4, fixture.resolve);
    expect(span).not.toBeNull();
    expect(span).toEqual({ from: 1872, to: 1867 });
    expect(span!.from).toBeGreaterThan(span!.to);
  });

  it('AC2 — every slot of every case matches its declared span', () => {
    for (const [name, fixture] of CASES) {
      for (let slotIndex = 0; slotIndex < BOARD_SLOT_COUNT; slotIndex += 1) {
        const declared = fixture.expectations[slotIndex]!;
        expect(
          slotAdultWindowSpan(fixture.board, slotIndex, fixture.resolve),
          `${name} slot ${slotIndex}`,
        ).toEqual(declared.span);
      }
    }
  });

  it('AC1/AC7 — every slot of every case declares the label side the helper resolves', () => {
    for (const [name, fixture] of CASES) {
      for (let slotIndex = 0; slotIndex < BOARD_SLOT_COUNT; slotIndex += 1) {
        const declared = fixture.expectations[slotIndex]!;
        expect(slotYearSpanLabelSide(fixture.board, slotIndex), `${name} slot ${slotIndex}`).toBe(
          declared.side,
        );
      }
    }
    // The three sides of the contract, spelled out so the fixture declaration
    // cannot drift: empty → no label, player-only → empty adversary half,
    // adversary-only → empty player half, contested → the adversary half.
    expect(emptySlotBoard().expectations[0]!.side).toBeNull();
    expect(playerOnlyBoard(DIARMAIT).expectations[0]!.side).toBe('adversary');
    expect(adversaryOnlyBoard(HENRY_II).expectations[1]!.side).toBe('player');
    expect(contestedBoard([DIARMAIT], [HENRY_II]).expectations[2]!.side).toBe('adversary');
  });

  it('AC2 — a fixture resolves each boundaryOverlap id to the window its years imply', () => {
    const fixture = boundaryOverlapBoard(LORD_EDWARD_FITZGERALD, ROBERT_EMMET);
    expect(fixture.resolve(LORD_EDWARD_FITZGERALD.cardId)).toEqual({ from: 1783, to: 1798 });
    expect(fixture.resolve(ROBERT_EMMET.cardId)).toEqual({ from: 1798, to: 1803 });
  });
});

describe('formatSlotYearSpanLabel — the label contract', () => {
  it('AC4 — null formats as the empty string', () => {
    expect(formatSlotYearSpanLabel(null)).toBe('');
  });

  it('AC4 — a non-empty span formats as YYYY–YYYY with a single U+2013 en dash', () => {
    const label = formatSlotYearSpanLabel({ from: 1130, to: 1171 });
    expect(label).toBe('1130\u20131171');
    expect(label.charCodeAt(4)).toBe(0x2013);
    // Exactly one dash: the separator is not doubled and no hyphen sneaks in.
    expect(label.split('\u2013')).toHaveLength(2);
    expect(label).not.toContain('-');
  });

  it('AC4 — an empty window formats as the shared constant (imported, not re-typed)', () => {
    expect(formatSlotYearSpanLabel({ from: 1872, to: 1867 })).toBe(
      SLOT_YEAR_SPAN_EMPTY_OVERLAP_LABEL,
    );
  });

  it('AC3 — every slot of every case formats as the fixture declares', () => {
    for (const [name, fixture] of CASES) {
      for (let slotIndex = 0; slotIndex < BOARD_SLOT_COUNT; slotIndex += 1) {
        const declared = fixture.expectations[slotIndex]!;
        const computed = slotAdultWindowSpan(fixture.board, slotIndex, fixture.resolve);
        expect(formatSlotYearSpanLabel(computed), `${name} slot ${slotIndex}`).toBe(
          declared.label,
        );
      }
    }
  });
});

describe('renderer contract — the year-span object name', () => {
  it('AC5 — the agreed name is board-slot-year-span-<slotIndex>', () => {
    expect(SLOT_YEAR_SPAN_OBJECT_NAME_PREFIX).toBe('board-slot-year-span');
    for (let slotIndex = 0; slotIndex < BOARD_SLOT_COUNT; slotIndex += 1) {
      expect(slotYearSpanObjectName(slotIndex)).toBe(`board-slot-year-span-${slotIndex}`);
    }
  });

  it('AC5 — the shared helper accepts and returns the agreed name', () => {
    expect(assertSlotYearSpanName('board-slot-year-span-3', 3)).toBe('board-slot-year-span-3');
  });

  it('AC5 — the shared helper rejects a restated or wrong name', () => {
    expect(() => assertSlotYearSpanName('slot-3-year-span', 3)).toThrow(/board-slot-year-span-3/);
    expect(() => assertSlotYearSpanName('board-slot-year-span-4', 3)).toThrow();
    expect(() => assertSlotYearSpanName(undefined, 0)).toThrow();
  });

  it('AC5 — the year-span object is read through getByName under the agreed name', () => {
    const requested: string[] = [];
    const view = { label: '1130\u20131171' };
    const lookup = {
      getByName(name: string): unknown {
        requested.push(name);
        return name === 'board-slot-year-span-2' ? view : null;
      },
    };
    expect(readSlotYearSpanObject(lookup, 2)).toBe(view);
    expect(assertSlotYearSpanObject(lookup, 2)).toBe(view);
    expect(requested).toEqual(['board-slot-year-span-2', 'board-slot-year-span-2']);
  });

  it('AC5 — a missing object is a loud failure naming the agreed pattern', () => {
    const lookup = { getByName: () => null };
    expect(() => assertSlotYearSpanObject(lookup, 0)).toThrow(/board-slot-year-span-0/);
    expect(readSlotYearSpanObject(lookup, 0)).toBeNull();
  });
});

describe('slotAdultWindowSpan — an occupant unknown to the roster', () => {
  const unknown: SlotOccupant = {
    cardId: 'not-a-shipped-figure',
    birthYear: 1900,
    deathYear: 2000,
  };

  it('AC6 — an unknown id is skipped and does not throw', () => {
    const fixture = contestedBoard([DIARMAIT, unknown], [HENRY_II]);
    // The default resolver is the shipped roster lookup, which cannot resolve
    // the synthetic id; it is skipped, leaving Diarmait ∩ Henry II.
    expect(() => slotAdultWindowSpan(fixture.board, 2)).not.toThrow();
    expect(slotAdultWindowSpan(fixture.board, 2)).toEqual({ from: 1153, to: 1171 });
  });

  it('AC6 — a slot holding only an unknown id yields null rather than throwing', () => {
    const fixture = adversaryOnlyBoard(unknown);
    expect(() => slotAdultWindowSpan(fixture.board, 1)).not.toThrow();
    expect(slotAdultWindowSpan(fixture.board, 1)).toBeNull();
  });
});

describe('slotYearSpanFixtures — loud refusal of an unusable fixture', () => {
  it('rejects a slot outside the board', () => {
    expect(() => playerOnlyBoard(DIARMAIT, BOARD_SLOT_COUNT)).toThrow(RangeError);
  });

  it('rejects an occupant who dies before reaching the adult age', () => {
    const child: SlotOccupant = { cardId: 'died-young', birthYear: 1800, deathYear: 1810 };
    expect(() => playerOnlyBoard(child)).toThrow(/adult age/);
  });
});
