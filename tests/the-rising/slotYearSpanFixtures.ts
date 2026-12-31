/**
 * 1916: The Rising — board fixtures for the slot year-span contract
 * (RISE-0MX0I5F5N009L4KR child RISE-0MX0MVFHX000MOUK).
 *
 * The renderer item that follows this one paints, under every occupied board
 * slot, the years in which **every** occupant of that slot was an adult. It
 * must not invent its own expectations: this module stands the board up for
 * every span case and declares, beside it, exactly what
 * {@link slotAdultWindowSpan} and {@link formatSlotYearSpanLabel} are expected
 * to answer.
 *
 * ## Why the years are declared here, not looked up
 *
 * The `attritionFixtures.ts` precedent: a board slot persists **ids only**
 * (`BoardSlot` holds `spiritId`/`adversaryId` strings), so an adult window is
 * a property of the resolver, not of the board. Each fixture therefore carries
 * each occupant's birth and death years explicitly and derives the window with
 * {@link adultWindowFromYears} — the same helper the shipped `adultWindow`
 * lookup wraps. An unrelated roster or content edit can never silently move an
 * expectation, and a fixture may name a window the shipped roster cannot
 * express (notably a figure who died before the adult age).
 *
 * ## The "no common year" case is reachable, not contrived
 *
 * A slot whose occupants share no adult year is reachable in real play through
 * the **contested-slot exception** in `docs/card-stacking-design.md`: into a
 * slot already held by the opposing side, the play's cards must each share an
 * adult year with the opposing figure and with the placing side's own stack,
 * but the play's cards **need not share an adult year with each other**. Thomas
 * Meagher (adult 1843–1867) and Anna Parnell (adult 1872–1911) may therefore be
 * laid together into a slot held by William Monsell (adult 1832–1894) even
 * though their own lifetimes never meet — which is exactly how a slot's running
 * intersection ends up empty (`from > to`) rather than `null`.
 *
 * @module slotYearSpanFixtures
 */

import { adultWindowFromYears, type AdultWindow } from '../../src/TheRisingContent';
import {
  SLOT_YEAR_SPAN_EMPTY_OVERLAP_LABEL,
  type SlotAdultWindowResolver,
  type SlotYearSpanSide,
} from '../../src/TheRisingSlotYearSpan';
import {
  BOARD_SLOT_COUNT,
  type AdversaryPlacement,
  type BoardSlot,
  type SpiritPlacement,
} from '../../src/TheRisingState';

/** The era id the fixtures stamp on every placement (informational only). */
const FIXTURE_ERA_ID = 'fixture-era';

/**
 * The object name the renderer must give the year-span label of a board slot:
 * `board-slot-year-span-<slotIndex>` (parent contract, asserted by
 * {@link assertSlotYearSpanName}).
 *
 * The name is pinned here, where the fixtures live, so the renderer's own
 * suite imports the pattern instead of re-typing it — the naming is agreed in
 * one place.
 */
export const SLOT_YEAR_SPAN_OBJECT_NAME_PREFIX = 'board-slot-year-span';

/** Which side of a slot an occupant sits on. */
export type SlotSide = 'player' | 'adversary';

/**
 * One fixture occupant: its id plus the declared birth and death years its
 * adult window is derived from (`birth + 20` … `death`, inclusive).
 *
 * The years are the fixture's own declaration — never a roster lookup — so an
 * expectation cannot move when content changes.
 */
export interface SlotOccupant {
  /** Stable card id (synthetic, or a shipped roster id). */
  readonly cardId: string;
  /** Birth year — the adult window opens at `birthYear + 20`. */
  readonly birthYear: number;
  /** Death year — the adult window's inclusive upper bound. */
  readonly deathYear: number;
}

/**
 * The occupants of one board slot, per side.
 *
 * `occupantId` names the slot in a failure message. A side is left empty (not
 * declared) when it holds nothing; a slot with neither side declared is an
 * empty slot.
 */
export interface SlotOccupation {
  /** A stable name for the slot, used in failure messages. */
  readonly occupantId: string;
  /** The player-side occupants (in the slot's stack order), if any. */
  readonly player?: readonly SlotOccupant[];
  /** The adversary-side occupants (in the slot's stack order), if any. */
  readonly adversary?: readonly SlotOccupant[];
}

/**
 * Declared expectations for one occupied slot.
 *
 * `span` is the inclusive running intersection of the occupants' adult
 * windows, or `null` when no occupant resolves (an empty slot). `label` is
 * what {@link formatSlotYearSpanLabel} must paint for that `span`.
 */
export interface SlotYearSpanExpectation {
  /** The fixture slot the expectation belongs to (`0`…4). */
  readonly slotIndex: number;
  /** The declared running intersection, or `null` for an empty slot. */
  readonly span: AdultWindow | null;
  /** The expected label text for `span`. */
  readonly label: string;
  /**
   * The half of the slot the label is painted on: `null` for an empty slot,
   * otherwise the half holding **no** card (`adversary` when the player's stack
   * is occupied, `player` when only the adversary's is). A contested slot fills
   * both halves and keeps the `adversary` half, so the player's own stack is
   * never covered.
   */
  readonly side: SlotYearSpanSide | null;
}

/** The name the renderer must give a slot's year-span object. */
export function slotYearSpanObjectName(slotIndex: number): string {
  return `${SLOT_YEAR_SPAN_OBJECT_NAME_PREFIX}-${slotIndex}`;
}

/**
 * The object-lookup surface a renderer exposes to its tests — Phaser's
 * `getByName`, the same accessor the card faces and board slots are read
 * through (`board-slot-<n>`).
 */
export interface SlotYearSpanLookup {
  /** Return the child object with the given name, or `null`/`undefined`. */
  getByName(name: string): unknown;
}

/**
 * Read a slot's year-span object through the renderer's `getByName` surface,
 * or `null` when the renderer has not exposed it.
 *
 * This is the accessor the renderer side of the contract is read through; it is
 * declared here, beside the name pattern, so a renderer suite never restates
 * either.
 */
export function readSlotYearSpanObject<T = unknown>(
  lookup: SlotYearSpanLookup,
  slotIndex: number,
): T | null {
  const found = lookup.getByName(slotYearSpanObjectName(slotIndex)) as T | null | undefined;
  return found ?? null;
}

/**
 * Assert a renderer exposes slot `slotIndex`'s year-span object under the
 * agreed name and return it, read through `getByName`.
 *
 * The single place the renderer contract (name pattern **and** accessor) is
 * stated: the next item's renderer suite calls this instead of hard-coding
 * `board-slot-year-span-<slotIndex>` or reaching into the scene's internals.
 *
 * @throws Error when the renderer exposes no such object.
 */
export function assertSlotYearSpanObject<T = unknown>(
  lookup: SlotYearSpanLookup,
  slotIndex: number,
): T {
  const found = readSlotYearSpanObject<T>(lookup, slotIndex);
  if (found === null) {
    throw new Error(
      `Board slot ${slotIndex}'s year span was not found: the renderer must expose a "${slotYearSpanObjectName(slotIndex)}" object, read through getByName.`,
    );
  }
  return found;
}

/**
 * Assert a renderer object name is the agreed slot year-span name.
 *
 * Returns the name it validated (so a caller can chain a lookup), or throws
 * with the agreed pattern when the renderer names the object something else.
 * This is the one place the naming contract is stated; the renderer's own
 * suite calls it rather than restating `board-slot-year-span-<slotIndex>`.
 *
 * @param name      The object name the renderer used (e.g. its `name` field,
 *   or a display-object name).
 * @param slotIndex The slot the span is drawn for.
 * @returns The validated `name`.
 * @throws Error when `name` is not `board-slot-year-span-<slotIndex>`.
 */
export function assertSlotYearSpanName(name: unknown, slotIndex: number): string {
  const expected = slotYearSpanObjectName(slotIndex);
  if (name !== expected) {
    throw new Error(
      `Board slot ${slotIndex}'s year span must be named "${expected}", not "${String(name)}" — the renderer contract is "${SLOT_YEAR_SPAN_OBJECT_NAME_PREFIX}-<slotIndex>".`,
    );
  }
  return expected;
}

/**
 * The declared adult window of a fixture occupant, computed with
 * {@link adultWindowFromYears} so the fixtures and the shipped lookup agree on
 * "adult".
 */
export function occupantAdultWindow(occupant: SlotOccupant): AdultWindow {
  return adultWindowFromYears(occupant.birthYear, occupant.deathYear);
}

/** Whether a declared window is whole-year and opens before it closes. */
function assertDeclaredYears(occupant: SlotOccupant, where: string): void {
  if (!Number.isInteger(occupant.birthYear) || !Number.isInteger(occupant.deathYear)) {
    throw new RangeError(
      `Cannot build a slot year-span fixture: "${occupant.cardId}" in ${where} must declare whole-year birth and death years.`,
    );
  }
  if (occupant.deathYear <= occupant.birthYear) {
    throw new RangeError(
      `Cannot build a slot year-span fixture: "${occupant.cardId}" in ${where} dies (${occupant.deathYear}) on or before its birth (${occupant.birthYear}), so it has no adult window.`,
    );
  }
  const window = occupantAdultWindow(occupant);
  if (window.from > window.to) {
    throw new RangeError(
      `Cannot build a slot year-span fixture: "${occupant.cardId}" in ${where} dies at ${occupant.deathYear}, before reaching the adult age in ${window.from}; a normal fixture occupant must have an adult window.`,
    );
  }
}

/** Validate one occupation: ids non-empty and years whole and correctly ordered. */
function assertOccupation(occupation: SlotOccupation, slotIndex: number): void {
  const where = `the "${occupation.occupantId}" slot (index ${slotIndex})`;
  if (occupation.occupantId.trim() === '') {
    throw new Error(`Cannot build a slot year-span fixture: a slot at index ${slotIndex} has no occupant id.`);
  }
  for (const occupant of [...(occupation.player ?? []), ...(occupation.adversary ?? [])]) {
    if (occupant.cardId.trim() === '') {
      throw new Error(`Cannot build a slot year-span fixture: an occupant in ${where} has a blank id.`);
    }
    assertDeclaredYears(occupant, where);
  }
}

/** The ids the fixture's resolver must know, keyed by card id, across both sides. */
function resolverWindows(occupations: readonly SlotOccupation[]): Map<string, AdultWindow> {
  const windows = new Map<string, AdultWindow>();
  for (const occupation of occupations) {
    for (const occupant of [...(occupation.player ?? []), ...(occupation.adversary ?? [])]) {
      windows.set(occupant.cardId, occupantAdultWindow(occupant));
    }
  }
  return windows;
}

/**
 * Distribute the slot occupations over a full {@link BOARD_SLOT_COUNT}-slot
 * board. Unoccupied slots are `{ player: [], adversary: [] }`; placements
 * carry the fixture's declared birth year (informational) and the shared era
 * id.
 */
function boardFrom(slots: readonly { slotIndex: number; occupation: SlotOccupation }[]): BoardSlot[] {
  const board: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, () => ({
    player: [],
    adversary: [],
  }));
  for (const { slotIndex, occupation } of slots) {
    board[slotIndex] = {
      player: (occupation.player ?? []).map(
        (occupant): SpiritPlacement => ({
          spiritId: occupant.cardId,
          eraId: FIXTURE_ERA_ID,
          year: occupant.birthYear,
        }),
      ),
      adversary: (occupation.adversary ?? []).map(
        (occupant): AdversaryPlacement => ({
          adversaryId: occupant.cardId,
          eraId: FIXTURE_ERA_ID,
        }),
      ),
    };
  }
  return board;
}

/**
 * Build one fixture: the board, the resolver carrying its declared windows,
 * and the declared expectation for every slot (`null`/`''` for empty slots).
 */
function buildFixture(slots: readonly { slotIndex: number; occupation: SlotOccupation }[]) {
  const occupationByIndex = new Map<number, SlotOccupation>();
  for (const { slotIndex, occupation } of slots) {
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= BOARD_SLOT_COUNT) {
      throw new RangeError(
        `Cannot build a slot year-span fixture: "${occupation.occupantId}" targets slot ${slotIndex}, outside the ${BOARD_SLOT_COUNT}-slot board.`,
      );
    }
    if (occupationByIndex.has(slotIndex)) {
      throw new Error(
        `Cannot build a slot year-span fixture: slot ${slotIndex} is claimed by both "${occupationByIndex.get(slotIndex)!.occupantId}" and "${occupation.occupantId}".`,
      );
    }
    assertOccupation(occupation, slotIndex);
    occupationByIndex.set(slotIndex, occupation);
  }

  const windows = resolverWindows(slots.map((slot) => slot.occupation));
  const resolve: SlotAdultWindowResolver = (figureId) => windows.get(figureId) ?? null;

  const expectations: SlotYearSpanExpectation[] = Array.from(
    { length: BOARD_SLOT_COUNT },
    (_, slotIndex) => {
      const occupation = occupationByIndex.get(slotIndex);
      const playerOccupants = occupation?.player ?? [];
      const adversaryOccupants = occupation?.adversary ?? [];
      const occupants = [...playerOccupants, ...adversaryOccupants];
      let from = Number.NEGATIVE_INFINITY;
      let to = Number.POSITIVE_INFINITY;
      for (const occupant of occupants) {
        const window = occupantAdultWindow(occupant);
        from = Math.max(from, window.from);
        to = Math.min(to, window.to);
      }
      const span: AdultWindow | null = occupants.length === 0 ? null : { from, to };
      const label =
        span === null
          ? ''
          : span.from > span.to
            ? SLOT_YEAR_SPAN_EMPTY_OVERLAP_LABEL
            : `${span.from}\u2013${span.to}`;
      const side: SlotYearSpanSide | null =
        occupants.length === 0 ? null : playerOccupants.length > 0 ? 'adversary' : 'player';
      return { slotIndex, span, label, side };
    },
  );

  return { board: boardFrom(slots), resolve, expectations };
}

/** A fixture's board plus the declared expectations for every slot. */
export type SlotYearSpanFixture = ReturnType<typeof buildFixture>;

/**
 * A whole board of empty slots — the "nothing to show" case.
 *
 * Every slot's declared span is `null` and its label `''`.
 */
export function emptySlotBoard(): SlotYearSpanFixture {
  return buildFixture([]);
}

/**
 * A board whose only occupant is one player-side figure — the "single player
 * occupant" case.
 *
 * @param occupant  The player-side figure (declared years).
 * @param slotIndex The slot it occupies (defaults to `0`).
 */
export function playerOnlyBoard(occupant: SlotOccupant, slotIndex = 0): SlotYearSpanFixture {
  return buildFixture([{ slotIndex, occupation: { occupantId: 'player-only', player: [occupant] } }]);
}

/**
 * A board whose only occupant is one adversary-side figure — the "single
 * adversary occupant" case.
 *
 * @param occupant  The adversary-side figure (declared years).
 * @param slotIndex The slot it occupies (defaults to `1`).
 */
export function adversaryOnlyBoard(occupant: SlotOccupant, slotIndex = 1): SlotYearSpanFixture {
  return buildFixture([
    { slotIndex, occupation: { occupantId: 'adversary-only', adversary: [occupant] } },
  ]);
}

/**
 * A board with one slot held on **both** sides — the "both sides" case, whose
 * span is the intersection across the whole slot, not just one side.
 *
 * @param player     The player-side figure(s).
 * @param adversary  The adversary-side figure(s).
 * @param slotIndex  The contested slot (defaults to `2`).
 */
export function contestedBoard(
  player: readonly SlotOccupant[],
  adversary: readonly SlotOccupant[],
  slotIndex = 2,
): SlotYearSpanFixture {
  return buildFixture([
    { slotIndex, occupation: { occupantId: 'contested', player, adversary } },
  ]);
}

/**
 * A board with one slot whose occupants' windows meet on **exactly one**
 * boundary year — the "intersection survives on one year" case, which must
 * stay inclusive (`{ from, to }` with `from === to`).
 *
 * @param earlier   The occupant whose window closes the boundary year.
 * @param later     The occupant whose window opens the boundary year.
 * @param slotIndex The slot they share (defaults to `3`).
 */
export function boundaryOverlapBoard(
  earlier: SlotOccupant,
  later: SlotOccupant,
  slotIndex = 3,
): SlotYearSpanFixture {
  return buildFixture([
    {
      slotIndex,
      occupation: { occupantId: 'boundary-overlap', player: [earlier, later] },
    },
  ]);
}

/**
 * A board with one **contested** slot whose occupants per-play legality held
 * but whose adult windows share no year — the reachable "no common year" case.
 *
 * Reached the way real play reaches it: the contested-slot exception
 * (`docs/card-stacking-design.md`) lets two player-side figures whose
 * lifetimes never meet be laid together into a slot the opposing side already
 * holds, provided each meets the opposing figure on its own
 * (RISE-0MVXY28NQ007JTYV). The declared span is therefore an **empty window**
 * (`from > to`), not `null`.
 *
 * @param player     The player-side figures that never share a year.
 * @param adversary  The adversary-side figure each of them meets.
 * @param slotIndex  The contested slot (defaults to `4`).
 */
export function emptyIntersectionBoard(
  player: readonly SlotOccupant[],
  adversary: readonly SlotOccupant[],
  slotIndex = 4,
): SlotYearSpanFixture {
  return buildFixture([
    { slotIndex, occupation: { occupantId: 'empty-intersection', player, adversary } },
  ]);
}

// ---------------------------------------------------------------------------
// The shipped-roster fixtures the contract suite asserts against.
//
// Every adult window below is verified once here (birth + 20 → death,
// inclusive) against `src/TheRisingContent.ts` / `src/data/adversaries.json`;
// the suites read the declared window, never the roster.
// ---------------------------------------------------------------------------

/** Diarmait Mac Murchada — 1110–1171, adult 1130–1171. */
export const DIARMAIT = { cardId: 'diarmait-mac-murchada', birthYear: 1110, deathYear: 1171 } as const;
/** Ruaidrí Ua Conchobair — 1116–1198, adult 1136–1198. */
export const RUAIDRI = { cardId: 'ruaidri-ua-conchobair', birthYear: 1116, deathYear: 1198 } as const;
/** Henry II (adversary) — 1133–1189, adult 1153–1189. */
export const HENRY_II = { cardId: 'henry-ii', birthYear: 1133, deathYear: 1189 } as const;
/** Lord Edward FitzGerald — 1763–1798, adult 1783–1798. */
export const LORD_EDWARD_FITZGERALD = {
  cardId: 'lord-edward-fitzgerald',
  birthYear: 1763,
  deathYear: 1798,
} as const;
/** Robert Emmet — 1778–1803, adult 1798–1803 (meets FitzGerald at 1798 only). */
export const ROBERT_EMMET = { cardId: 'robert-emmet', birthYear: 1778, deathYear: 1803 } as const;
/** Thomas Francis Meagher — 1823–1867, adult 1843–1867. */
export const THOMAS_FRANCIS_MEAGHER = {
  cardId: 'thomas-francis-meagher',
  birthYear: 1823,
  deathYear: 1867,
} as const;
/** Anna Parnell — 1852–1911, adult 1872–1911 (no common year with Meagher). */
export const ANNA_PARNELL = { cardId: 'anna-parnell', birthYear: 1852, deathYear: 1911 } as const;
/** William Monsell (adversary) — 1812–1894, adult 1832–1894 (meets both). */
export const WILLIAM_MONSELL = {
  cardId: 'william-monsell-emly',
  birthYear: 1812,
  deathYear: 1894,
} as const;

/**
 * The shipped-roster boards the contract suite asserts over, one per span
 * case. Each is built by the builder above that gives the case its name, so
 * the two never drift.
 */
export const SLOT_YEAR_SPAN_FIXTURES = {
  empty: emptySlotBoard(),
  playerOnly: playerOnlyBoard(DIARMAIT),
  adversaryOnly: adversaryOnlyBoard(HENRY_II),
  bothSides: contestedBoard([DIARMAIT], [HENRY_II]),
  boundaryOverlap: boundaryOverlapBoard(LORD_EDWARD_FITZGERALD, ROBERT_EMMET),
  emptyIntersection: emptyIntersectionBoard(
    [THOMAS_FRANCIS_MEAGHER, ANNA_PARNELL],
    [WILLIAM_MONSELL],
  ),
} as const;
