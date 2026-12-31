/**
 * 1916: The Rising — slot year-span helper unit tests
 * (RISE-0MX0I5F5N009L4KR child RISE-0MX0MVB65007BPLU; parent AC1/AC2/AC5/AC6).
 *
 * {@link slotAdultWindowSpan} answers, for one board slot, the years in which
 * **every** occupant of that slot (the player stack and the adversary stack)
 * was an adult, and {@link formatSlotYearSpanLabel} paints that answer as the
 * `YYYY–YYYY` label the renderer draws. These tests pin the pure computation
 * and the label contract independently of any scene or presentation.
 *
 * Figure windows used below (birth + 20 → death, inclusive), verified against
 * `src/TheRisingContent.ts` and `src/data/adversaries.json`:
 *   - diarmait-mac-murchada  1110–1171 → [1130, 1171]
 *   - ruaidri-ua-conchobair  1116–1198 → [1136, 1198]
 *   - henry-ii (adversary)   1133–1189 → [1153, 1189]
 *   - lord-edward-fitzgerald 1763–1798 → [1783, 1798]
 *   - robert-emmet           1778–1803 → [1798, 1803]  (touches at 1798 only)
 *   - thomas-francis-meagher 1823–1867 → [1843, 1867]
 *   - anna-parnell           1852–1911 → [1872, 1911]  (no common year with Meagher)
 *
 * The explicit-years cases use an injected resolver built with
 * {@link adultWindowFromYears}, the same helper the shipped lookup
 * (`adultWindow`) wraps, so a test can name a window the roster cannot express
 * (a figure who died before the adult age) without editing content.
 */
import { describe, expect, it } from 'vitest';
import { adultWindowFromYears } from '../../src/TheRisingContent';
import {
  SLOT_YEAR_SPAN_EMPTY_OVERLAP_LABEL,
  formatSlotYearSpanLabel,
  slotAdultWindowSpan,
  slotYearSpanLabelSide,
  type SlotAdultWindowResolver,
} from '../../src/TheRisingSlotYearSpan';
import {
  BOARD_SLOT_COUNT,
  type AdversaryPlacement,
  type BoardSlot,
  type SpiritPlacement,
} from '../../src/TheRisingState';

const ERA = 'test-era';

function spirit(spiritId: string, year = 0): SpiritPlacement {
  return { spiritId, eraId: ERA, year };
}

function adversary(adversaryId: string): AdversaryPlacement {
  return { adversaryId, eraId: ERA };
}

/** A board of `BOARD_SLOT_COUNT` empty slots, with the supplied slots filled. */
function boardWith(
  slots: Readonly<Record<number, { player?: readonly SpiritPlacement[]; adversary?: readonly AdversaryPlacement[] }>>,
): BoardSlot[] {
  return Array.from({ length: BOARD_SLOT_COUNT }, (_, index) => ({
    player: slots[index]?.player ?? [],
    adversary: slots[index]?.adversary ?? [],
  }));
}

/**
 * An injected resolver that declares each figure's birth and death years and
 * builds its window through {@link adultWindowFromYears}.
 */
function resolverFrom(
  windows: Readonly<Record<string, readonly [birthYear: number, deathYear: number]>>,
): SlotAdultWindowResolver {
  return (figureId) => {
    const declared = windows[figureId];
    return declared ? adultWindowFromYears(declared[0], declared[1]) : null;
  };
}

describe('TheRisingSlotYearSpan — slotAdultWindowSpan', () => {
  it('AC1 — an empty slot yields null (so "empty" stays distinct from "no common year")', () => {
    const board = boardWith({});
    expect(slotAdultWindowSpan(board, 0)).toBeNull();
    expect(slotAdultWindowSpan(board, BOARD_SLOT_COUNT - 1)).toBeNull();
  });

  it('AC1 — an out-of-range slot index yields null rather than throwing', () => {
    const board = boardWith({ 0: { player: [spirit('diarmait-mac-murchada')] } });
    expect(slotAdultWindowSpan(board, -1)).toBeNull();
    expect(slotAdultWindowSpan(board, BOARD_SLOT_COUNT)).toBeNull();
  });

  it('AC2 — a single occupant yields its own adult window', () => {
    const board = boardWith({ 2: { player: [spirit('diarmait-mac-murchada')] } });
    expect(slotAdultWindowSpan(board, 2)).toEqual({ from: 1130, to: 1171 });
  });

  it('AC2 — two overlapping same-side occupants yield the running intersection', () => {
    const board = boardWith({
      1: { player: [spirit('diarmait-mac-murchada'), spirit('ruaidri-ua-conchobair')] },
    });
    expect(slotAdultWindowSpan(board, 1)).toEqual({ from: 1136, to: 1171 });
  });

  it('AC2 — occupants on both sides are intersected across the whole slot', () => {
    const board = boardWith({
      3: {
        player: [spirit('diarmait-mac-murchada')],
        adversary: [adversary('henry-ii')],
      },
    });
    // diarmait [1130, 1171] ∩ henry-ii [1153, 1189] = [1153, 1171]
    expect(slotAdultWindowSpan(board, 3)).toEqual({ from: 1153, to: 1171 });
  });

  it('AC2 — an intersection that survives on one boundary year stays inclusive', () => {
    const board = boardWith({
      4: { player: [spirit('lord-edward-fitzgerald'), spirit('robert-emmet')] },
    });
    // lord-edward-fitzgerald [1783, 1798] and robert-emmet [1798, 1803]
    // share exactly the year 1798; an inclusive intersection is [1798, 1798].
    expect(slotAdultWindowSpan(board, 4)).toEqual({ from: 1798, to: 1798 });
  });

  it('AC6 — occupants with no common adult year yield an empty window, not null', () => {
    const board = boardWith({
      0: { player: [spirit('thomas-francis-meagher'), spirit('anna-parnell')] },
    });
    // meagher [1843, 1867] and anna-parnell [1872, 1911] never share a year:
    // the running intersection is from = 1872 > to = 1867, kept explicit.
    const span = slotAdultWindowSpan(board, 0);
    expect(span).not.toBeNull();
    expect(span).toEqual({ from: 1872, to: 1867 });
    expect(span!.from).toBeGreaterThan(span!.to);
  });

  it('AC6 — a lone occupant whose own window is empty yields that empty window', () => {
    const board = boardWith({ 2: { player: [spirit('born-1800-died-1810')] } });
    const resolve = resolverFrom({ 'born-1800-died-1810': [1800, 1810] });
    // adultWindowFromYears(1800, 1810) = { from: 1820, to: 1810 }
    expect(slotAdultWindowSpan(board, 2, resolve)).toEqual({ from: 1820, to: 1810 });
  });

  it('AC5 — an unresolvable id is skipped rather than narrowing the span to nothing', () => {
    const board = boardWith({
      1: { player: [spirit('not-a-shipped-figure'), spirit('ruaidri-ua-conchobair')] },
    });
    expect(slotAdultWindowSpan(board, 1)).toEqual({ from: 1136, to: 1198 });
  });

  it('AC5 — a slot holding only unresolvable ids yields null', () => {
    const board = boardWith({ 1: { player: [spirit('not-a-shipped-figure')] } });
    expect(slotAdultWindowSpan(board, 1)).toBeNull();
  });
});

describe('TheRisingSlotYearSpan — formatSlotYearSpanLabel', () => {
  it('AC5 — a non-empty span formats as YYYY–YYYY with an en dash (U+2013)', () => {
    const label = formatSlotYearSpanLabel({ from: 1850, to: 1900 });
    expect(label).toBe('1850\u20131900');
    expect(label.charAt(4)).toBe('\u2013');
    expect(label.charCodeAt(4)).toBe(0x2013);
  });

  it('AC5 — a null span formats as the empty string', () => {
    expect(formatSlotYearSpanLabel(null)).toBe('');
  });

  it('AC6 — an empty window formats as the shared "No contemporaries" label', () => {
    expect(formatSlotYearSpanLabel({ from: 1872, to: 1867 })).toBe(
      SLOT_YEAR_SPAN_EMPTY_OVERLAP_LABEL,
    );
    expect(SLOT_YEAR_SPAN_EMPTY_OVERLAP_LABEL).toBe('No contemporaries');
  });
});

describe('TheRisingSlotYearSpan — slotYearSpanLabelSide', () => {
  it('AC1/AC3 — an empty slot has no label side (so nothing is painted)', () => {
    expect(slotYearSpanLabelSide(boardWith({}), 0)).toBeNull();
  });

  it('AC1/AC3 — an out-of-range slot index has no label side rather than throwing', () => {
    const board = boardWith({ 0: { player: [spirit('diarmait-mac-murchada')] } });
    expect(slotYearSpanLabelSide(board, BOARD_SLOT_COUNT)).toBeNull();
    expect(slotYearSpanLabelSide(board, -1)).toBeNull();
  });

  it('AC7 — a player-only slot puts the label on the empty adversary half', () => {
    const board = boardWith({ 2: { player: [spirit('diarmait-mac-murchada')] } });
    expect(slotYearSpanLabelSide(board, 2)).toBe('adversary');
  });

  it('AC7 — an adversary-only slot puts the label on the empty player half', () => {
    const board = boardWith({ 3: { adversary: [adversary('henry-ii')] } });
    expect(slotYearSpanLabelSide(board, 3)).toBe('player');
  });

  it('AC7 — a contested slot keeps the adversary half, so the player stack stays clear', () => {
    const board = boardWith({
      1: {
        player: [spirit('diarmait-mac-murchada')],
        adversary: [adversary('henry-ii')],
      },
    });
    expect(slotYearSpanLabelSide(board, 1)).toBe('adversary');
  });

  it('AC7 — a stack of several occupants on one side still only fills that half', () => {
    const board = boardWith({
      4: {
        player: [spirit('diarmait-mac-murchada'), spirit('ruaidri-ua-conchobair')],
      },
    });
    expect(slotYearSpanLabelSide(board, 4)).toBe('adversary');
  });
});
