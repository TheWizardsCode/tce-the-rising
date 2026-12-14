/**
 * 1916: The Rising — slot year-span helper
 * (RISE-0MX0I5F5N009L4KR child RISE-0MX0MVB65007BPLU).
 *
 * One board slot holds a stack per side. To judge, at a glance, which cards in
 * hand are contemporaneous with the slot's occupants — opposing an adversary
 * stack or joining the player's own — the player needs the years in which
 * **every** occupant of the slot was an adult. That single span is the running
 * intersection of the occupants' adult windows (parent AC2):
 *
 * ```
 * from = max(all window.from)   to = min(all window.to)
 * ```
 *
 * The slot's occupants are read only through the state's stack accessors
 * (`stackMembers`), and each occupant's window only through the shared
 * `adultWindow` helper (`src/TheRisingContent.ts`), so this module adds no new
 * overlap logic and cannot disagree with the placement gate about "adult".
 *
 * ## Distinguishing "empty" from "no common year"
 *
 * - a slot with no resolvable occupant → `null` (nothing to show);
 * - a slot whose occupants share no adult year → an **empty window**
 *   (`{ from > to }`), mirroring the `adultWindowFromYears` convention, which
 *   the formatter renders as {@link SLOT_YEAR_SPAN_EMPTY_OVERLAP_LABEL}.
 *
 * This module is pure and renderer-free; the renderer only paints the label
 * from {@link formatSlotYearSpanLabel}.
 *
 * @module TheRisingSlotYearSpan
 */

import { adultWindow, type AdultWindow } from './TheRisingContent';
import { stackDepth, stackMembers, type BoardSlot } from './TheRisingState';

/**
 * The label a slot shows when its occupants share no adult year — the
 * reachable "no common year" case (e.g. a contested slot whose opposing cards
 * could never have been alive together).
 *
 * Parent AC6 permits either a bare em dash or a brief message; a short message
 * is used because an isolated dash reads as a rendering glitch.
 */
export const SLOT_YEAR_SPAN_EMPTY_OVERLAP_LABEL = 'No contemporaries';

/** The separator between the two years of a span: an en dash (U+2013). */
const YEAR_SPAN_SEPARATOR = '\u2013';

/**
 * The half of a board slot a year-span label is painted on.
 *
 * `player` is the half **below** the slot's centre line (where the player's
 * stack sits); `adversary` is the half **above** it (where the adversary's
 * stack sits).
 */
export type SlotYearSpanSide = 'player' | 'adversary';

/**
 * Resolve a figure id to its inclusive adult window, or `null` when the id is
 * unknown.
 *
 * The default is the shared {@link adultWindow} lookup. It is injectable so a
 * test or fixture can declare a window the shipped roster cannot express
 * (such as a figure who died before the adult age) without editing content —
 * the same seam `adultWindow` itself offers through its roster/deck
 * parameters.
 */
export type SlotAdultWindowResolver = (figureId: string) => AdultWindow | null;

/** The shipped resolver: the shared figure-id → adult-window lookup. */
const defaultSlotWindowResolver: SlotAdultWindowResolver = (figureId) => adultWindow(figureId);

/**
 * Every occupant id in a slot, player stack then adversary stack, bottom to
 * top.
 *
 * Occupants are gathered **only** through the state's `stackMembers`
 * accessors — the per-side arrays are never indexed directly (the stacking
 * epic's single-read-path rule).
 */
function slotOccupantIds(board: readonly BoardSlot[], slotIndex: number): string[] {
  const occupantIds: string[] = [];
  for (const member of stackMembers(board, slotIndex, 'player')) {
    occupantIds.push(member.spiritId);
  }
  for (const member of stackMembers(board, slotIndex, 'adversary')) {
    occupantIds.push(member.adversaryId);
  }
  return occupantIds;
}

/**
 * The years in which **every** occupant of a slot was an adult — the running
 * intersection of their adult windows (parent AC2).
 *
 * An occupant whose id does not resolve to a shipped figure is **skipped**
 * (never throws and never narrows the span to nothing), matching
 * {@link adultWindow}'s `null`-for-unknown contract. If no occupant resolves,
 * the slot has no computable span and `null` is returned.
 *
 * When the occupants share no adult year the result is an **empty window**
 * (`from > to`) rather than `null`, so the renderer can distinguish "no
 * occupants" from "occupants with no common year" and show the latter's
 * indicator. A lone occupant whose own window is empty (`from > to`, a figure
 * who died before the adult age) yields that same empty window.
 *
 * @param board         The board to read (state shape, ids only).
 * @param slotIndex     The slot whose occupant span to compute.
 * @param resolveWindow The figure-id → adult-window resolver (defaults to the
 *   shared {@link adultWindow} lookup).
 * @returns The inclusive running intersection, or `null` for an empty slot or
 *   an out-of-range slot index.
 */
export function slotAdultWindowSpan(
  board: readonly BoardSlot[],
  slotIndex: number,
  resolveWindow: SlotAdultWindowResolver = defaultSlotWindowResolver,
): AdultWindow | null {
  let from = Number.NEGATIVE_INFINITY;
  let to = Number.POSITIVE_INFINITY;
  let found = false;

  for (const figureId of slotOccupantIds(board, slotIndex)) {
    const window = resolveWindow(figureId);
    if (window === null) {
      continue;
    }
    found = true;
    from = Math.max(from, window.from);
    to = Math.min(to, window.to);
  }

  return found ? { from, to } : null;
}

/**
 * Which half of a slot its year-span label belongs on, or `null` when the slot
 * is empty (parent AC1/AC3; producer review 2026-12-14).
 *
 * The label is painted on the **empty** half of the slot: the adversary half
 * when the player's stack occupies the player half, and the player half when
 * only the adversary's stack is there. That keeps a large, legible label out of
 * the artwork of whichever side holds cards while still annotating the slot the
 * player is judging.
 *
 * A **contested** slot fills both halves, so there is no empty space to use; it
 * keeps the **adversary** half (above the centre line) so the player's own stack
 * — the cards the player is comparing their hand against — is never covered.
 *
 * Occupancy is read only through the state's {@link stackDepth} accessor, so
 * this answer can never disagree with the stacks the renderer paints.
 *
 * @param board     The board to read (state shape, ids only).
 * @param slotIndex The slot whose label side to resolve.
 * @returns `'adversary'` (above the centre line), `'player'` (below it), or
 *   `null` for an empty slot or an out-of-range slot index.
 */
export function slotYearSpanLabelSide(
  board: readonly BoardSlot[],
  slotIndex: number,
): SlotYearSpanSide | null {
  const playerOccupied = stackDepth(board, slotIndex, 'player') > 0;
  const adversaryOccupied = stackDepth(board, slotIndex, 'adversary') > 0;
  if (!playerOccupied && !adversaryOccupied) {
    return null;
  }
  return playerOccupied ? 'adversary' : 'player';
}

/**
 * Render a slot's span as the label the board paints (parent AC5).
 *
 * - a non-empty span → `YYYY–YYYY` with an en dash (U+2013), inclusive years;
 * - a `null` span (no occupants) → `''`, so an empty slot is untouched;
 * - an empty window (`from > to`) → {@link SLOT_YEAR_SPAN_EMPTY_OVERLAP_LABEL}.
 *
 * @param span The span from {@link slotAdultWindowSpan}.
 * @returns The label text, or `''` when there is nothing to show.
 */
export function formatSlotYearSpanLabel(span: AdultWindow | null): string {
  if (span === null) {
    return '';
  }
  if (span.from > span.to) {
    return SLOT_YEAR_SPAN_EMPTY_OVERLAP_LABEL;
  }
  return `${span.from}${YEAR_SPAN_SEPARATOR}${span.to}`;
}
