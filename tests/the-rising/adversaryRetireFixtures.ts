/**
 * 1916: The Rising — the “stuck wall” retire fixtures (RISE-0MX0NW0610026A4Q).
 *
 * The producer reported the adversary dismantling its own timeline wall: it
 * retired its card from slot 3 and then, on a later turn with slot 3 still
 * empty, retired slot 4 as well, never retaking slot 3. The parent item
 * (RISE-0MX0IGODG009WP74) turns “retire because it unblocks a hand card” into
 * “retire because it pays”, and the test-first slice pins the observed sequence
 * before the policy changes.
 *
 * These fixtures build the sequence **by hand** — a fixed board, a fixed hand
 * and a fixed remaining deck; no RNG, no clock, no I/O — so the estimate and
 * gate slices (RISE-0MX0NW1EV003E0L7, RISE-0MX0NW2GL000PRW1) validate against
 * the same states instead of re-declaring figures. Everything is derived from
 * shipped roster ids, so the death years the ordering window reads can never
 * drift from the rules.
 *
 * The board (timeline `[1169, 1916]`, five equal bands):
 *
 * ```
 * slot:            0        1        2                3                4
 * player:          —        —        robert-emmet     —                —
 *                                   d. 1803
 * adversary:       —        —        —                earl-clarendon   lord-john-russell
 *                                                     d. 1870          d. 1878
 * ```
 *
 * - **Left neighbour.** `robert-emmet` (d. 1803) sits in slot 2 and is the
 *   only card left of the wall, so it sets the freed slots’ admissible window.
 * - **The wall.** Two own uncontested stacks in slots 3 and 4. With no
 *   gate-legal placement anywhere else, retiring one of them is the only action
 *   that re-opens the board — exactly the retire rung’s reachable state.
 * - **The deck.** A non-empty remaining deck whose every card died **before**
 *   the left neighbour (1803), so the freed slots’ windows contain none of it.
 *   Retiring slot 3 or slot 4 would therefore free a slot the deck can never
 *   refill — the “no clear advantage” case the new gate must refuse.
 * - **The refill card** (`archbishop-cullen`, d. 1878) is in the first-turn
 *   hand and coexists with the slot-3 stack (`earl-clarendon-4th`, adult window
 *   1820–1870). It therefore fits slot 3 **as it stands** — an own-stack
 *   extension is a no-op, so the retire rung still fires, but the slot already
 *   has a card the hand can put there. That is why the **first** retire is
 *   legitimate: the estimate can report `1` from the hand without any luck from
 *   the deck. This is the “where the fixture reaches it” caveat in the parent
 *   AC1 — the fixture deliberately does *not* demand the first retire be
 *   refused.
 * - **The later card** (`matthew-nathan`, d. 1916) is the hand on the later
 *   turn, after slot 3 is empty and slot 4 still holds its stack. It does **not**
 *   coexist with the slot-4 figure (`lord-john-russell`, adult window
 *   1812–1878), so it is not a fitting card for slot 4 **as it stands**; it only
 *   becomes placeable once the slot is emptied (ordering alone then admits it).
 *   It cannot be placed anywhere else either (ordering blocks every empty slot,
 *   and its adult window does not overlap the player’s figure), so only
 *   retiring slot 4 unblocks it — the self-defeating second retire the shipped
 *   chooser takes and the corrected policy must refuse.
 *
 * That asymmetry is the point of the fixture: the estimate must distinguish a
 * hand that can refill the slot **now** (the first turn) from a hand that only
 * becomes placeable **because** the wall card is retired (the later turn). The
 * unrestricted deck is non-empty but contributes nothing inside either window.
 */

import {
  createInitialState,
  type BoardSlot,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';

/** The shipped card ids the stuck-wall fixture is built from. */
export const STUCK_WALL_CARDS = {
  /** The player’s lone card, in slot 2: the wall’s left neighbour (d. 1803). */
  leftNeighbour: 'robert-emmet',
  /** The first own wall stack, in slot 3 (d. 1870). */
  slot3Wall: 'earl-clarendon-4th',
  /** The second own wall stack, in slot 4 (d. 1878). */
  slot4Wall: 'lord-john-russell',
  /** A hand card that fits the freed slot-3 window and legitimises the first retire (d. 1878). */
  refillCard: 'archbishop-cullen',
  /** The later-turn hand card that only retiring slot 4 unblocks (d. 1916). */
  laterCard: 'matthew-nathan',
} as const;

/**
 * The remaining adversary deck: non-empty, and every card died before the left
 * neighbour (1803), so none can ever legally refill a freed slot-3 or slot-4
 * window. Composition only — the order below is never read by the policy.
 */
export const STUCK_WALL_DECK = [
  'henry-ii',
  'strongbow',
  'king-john',
  'william-marshal',
] as const;

/** Which wall slot is still held, and which hand represents that turn. */
export interface StuckWallOptions {
  /**
   * The own wall slots to leave **empty**, modelling the state after they were
   * retired. Defaults to `[]` (the intact wall).
   */
  readonly emptyWallSlots?: readonly number[];
  /** The adversary hand for the turn. Defaults to the first-turn refill card. */
  readonly adversaryHand?: readonly string[];
}

/** The era id a fixture board member carries (informational; the gate reads ids). */
const FIXTURE_ERA = 'fixture-era';

/** An own-side board member for a hand-built slot. */
function wallMember(adversaryId: string) {
  return { adversaryId, eraId: FIXTURE_ERA } as const;
}

/** A hand-built player member for a hand-built slot. */
function playerMember(spiritId: string, year: number): SpiritPlacement {
  return { spiritId, eraId: FIXTURE_ERA, year };
}

/**
 * Build the stuck-wall state for one turn.
 *
 * `emptyWallSlots` models the observed sequence: `[]` is the first turn (slot 3
 * and slot 4 both held), `[3]` is the later turn (slot 3 retired, slot 4 still
 * held). The left neighbour and the remaining deck are unchanged between turns,
 * so the only moving part is the wall shape and the hand.
 */
export function buildStuckWallState(
  options: StuckWallOptions = {},
): RisingState {
  const empty = new Set(options.emptyWallSlots ?? []);
  const adversaryHand = options.adversaryHand ?? [STUCK_WALL_CARDS.refillCard];
  const board: readonly BoardSlot[] = Array.from(
    { length: 5 },
    (_unused, slotIndex): BoardSlot => {
      if (slotIndex === 2) {
        return {
          player: [playerMember(STUCK_WALL_CARDS.leftNeighbour, 1778)],
          adversary: [],
        };
      }
      if (slotIndex === 3 && !empty.has(3)) {
        return { player: [], adversary: [wallMember(STUCK_WALL_CARDS.slot3Wall)] };
      }
      if (slotIndex === 4 && !empty.has(4)) {
        return { player: [], adversary: [wallMember(STUCK_WALL_CARDS.slot4Wall)] };
      }
      return { player: [], adversary: [] };
    },
  );

  const base = createInitialState({
    seed: 'stuck-wall-retire',
    drawDeck: [],
    startingHand: [],
    adversaryDeck: STUCK_WALL_DECK,
    adversaryHand,
  });
  // `createInitialState` treats the supplied deck as a draw order and slices the
  // hand off its front, so pin the remaining deck explicitly: the fixture’s
  // composition is the estimate’s input, never the state builder’s guess.
  return { ...base, adversaryDeck: [...STUCK_WALL_DECK], board };
}

/**
 * The first turn of the producer’s sequence: the intact wall (own stacks in
 * slots 3 and 4) with the refill card in hand. The shipped chooser retires
 * slot 3 here, and the corrected policy still may — the hand holds a card that
 * fits the freed window, so the retake estimate is `1`.
 */
export function buildIntactWallState(): RisingState {
  return buildStuckWallState();
}

/**
 * The later turn of the producer’s sequence: slot 3 is still empty after the
 * first retire and slot 4 holds its stack, with `matthew-nathan` (d. 1916) in
 * hand. Nothing can be placed into the board and the freed slot-4 window
 * (`[1803, ∞)`) holds none of the deck, so the corrected policy must refuse the
 * second retire and fall through to the discard rung.
 */
export function buildLaterTurnWallState(): RisingState {
  return buildStuckWallState({
    emptyWallSlots: [3],
    adversaryHand: [STUCK_WALL_CARDS.laterCard],
  });
}
