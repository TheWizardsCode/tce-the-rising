/**
 * 1916: The Rising — the draw action under the confirmed core loop.
 *
 * The Memory economy and the Conversation mechanic are retired by the
 * confirmed design (AC2, RISE-0MV75X0CS0059QL1): drawing a card is **free** —
 * it spends no Memory, opens no conversation and awards no Insight. The draw
 * itself lives in the pure state module ({@link ./TheRisingState} `canDraw` /
 * `drawCard` / the `draw` transition); this module keeps the legacy economy
 * entry points as thin free-draw adapters so existing callers (turn
 * controller, tests) keep compiling.
 *
 * The conversation helpers are retained as **retired stubs** for backward
 * compatibility: they never open a conversation and always report "no
 * conversation" so callers fail closed instead of crashing.
 *
 * @module TheRisingEconomy
 */

import { illegalAction, legalAction, type LegalityResult } from '@rule-engine';
import {
  ROSTER,
  findMomentById,
  isMomentId,
  type MomentCard,
  type Roster,
  type Spirit,
  type Testimony,
} from './TheRisingContent';
import {
  canDraw,
  drawCard as freeDrawCard,
  type RisingState,
} from './TheRisingState';

/**
 * The Memory cost of the confirmed free draw.
 *
 * Retired: the draw is free, so the cost is always `0` (kept as a named
 * constant for callers that interpolate legacy copy).
 */
export const SPIRIT_MEET_MEMORY_COST = 0;

/** The fixed cost of a draw, mirroring {@link SPIRIT_MEET_MEMORY_COST}. */
export const SPIRIT_DRAW_MEMORY_COST = SPIRIT_MEET_MEMORY_COST;

/** Insight awarded for choosing a testimony. Retired (AC2): always `0`. */
export const CONVERSATION_INSIGHT = 0;

/** The number of question options a conversation offers. Retired (AC2). */
export const CONVERSATION_OPTION_COUNT = 3;

/** The minimum number of question options a conversation must offer. Retired (AC2). */
export const CONVERSATION_MIN_OPTIONS = 2;

/** Options accepted by the economy helpers. */
export interface EconomyOptions {
  /** The roster to resolve spirits against (defaults to {@link ROSTER}). */
  readonly roster?: Roster;
}

/** Options accepted by the (retired) conversation helpers. */
export interface ConversationOptions {
  /** The roster to resolve spirits against (defaults to {@link ROSTER}). */
  readonly roster?: Roster;
}

/** The resolved (always-zero) Memory cost for a draw. */
export function drawCostOf(_options: EconomyOptions = {}): number {
  return SPIRIT_DRAW_MEMORY_COST;
}

// ── Free draw (confirmed core loop, AC2) ───────────────────

/**
 * Whether the player may draw the front card of the deck for free.
 *
 * The confirmed loop's draw is free and gated only by the deck holding a card
 * and the hand being below the `HAND_CAP`-card cap: no Memory, conversation or
 * Insight is spent.
 */
export function canDrawCard(
  state: RisingState,
  options: EconomyOptions = {},
): LegalityResult {
  void options;
  return canDraw(state.hand, state.drawDeck);
}

/**
 * The outcome of attempting to draw the front card.
 *
 * The draw deck is a composed stream of **two card kinds** — figure ids and
 * moment ids (RISE-0MWR1A414003RSF3) — so a result reports the kind, the drawn
 * id and the card's display name. A rejection leaves every one of those
 * "what changed hands" fields empty: nothing moved, so there is nothing to
 * present or record.
 */
export interface DrawResult {
  /** The next state (unchanged when the draw is rejected). */
  readonly state: RisingState;
  /** Whether the draw was accepted. */
  readonly result: LegalityResult;
  /** The Memory cost that applied (always {@link SPIRIT_DRAW_MEMORY_COST} = 0). */
  readonly cost: number;
  /**
   * The spirit drawn, or `null` when the deck is empty, the draw was rejected,
   * or the drawn card is a **moment** (see {@link DrawResult.drawnId}).
   */
  readonly spirit: Spirit | null;
  /**
   * Which card kind was drawn: `figure` for a spirit or adversary id, `moment`
   * for a moment id. A rejected or empty draw reports `figure` (no card
   * changes hands), so callers can branch on a stable value.
   */
  readonly kind: 'figure' | 'moment';
  /**
   * The drawn card's id — a figure id or a moment id — or `null` when the
   * draw was rejected (nothing changed hands).
   *
   * This is the id the caller presents and records, so it deliberately does
   * not depend on the card resolving in a roster: a moment is not a spirit, and
   * {@link DrawResult.spirit} is `null` for it, while the drawn id is still the
   * moment's own id (RISE-0MWT53JRE0080EAK AC1/AC4).
   */
  readonly drawnId: string | null;
  /**
   * The drawn card's display name: a spirit's `name`, or a moment's `title`
   * (resolved through `findMomentById`). `null` when the draw was rejected, or
   * when the drawn id resolves in neither deck (an unknown id).
   */
  readonly drawnName: string | null;
}

/**
 * Draw the front card of the draw deck for free.
 *
 * A legal draw moves the front card — **a figure or a moment**, the deck is a
 * composed stream of both kinds — into hand via the state machine's `draw`
 * transition. The confirmed loop has no Memory cost and no conversation, and
 * the kind changes nothing about the draw's legality: both are drawn into the
 * hand under the same deck-non-empty / hand-below-the-cap gate. An illegal draw
 * (empty deck or a hand at the cap) leaves the state untouched.
 *
 * A moment has no spirit record, so {@link DrawResult.spirit} is `null` for it
 * while {@link DrawResult.drawnId} and {@link DrawResult.drawnName} carry the
 * moment's id and title — the fields the caller presents and records
 * (RISE-0MWT53JRE0080EAK).
 */
export function drawCard(
  state: RisingState,
  _options: EconomyOptions = {},
): DrawResult {
  const roster = _options.roster ?? ROSTER;
  const [frontId] = state.drawDeck;
  const spirit = frontId === undefined ? null : resolveSpirit(frontId, roster) ?? null;
  const moment: MomentCard | null =
    frontId !== undefined && isMomentId(frontId) ? findMomentById(frontId) ?? null : null;
  const kind: 'figure' | 'moment' =
    frontId !== undefined && isMomentId(frontId) ? 'moment' : 'figure';

  const result = canDrawCard(state, _options);
  if (!result.legal) {
    return {
      state,
      result,
      cost: SPIRIT_DRAW_MEMORY_COST,
      spirit,
      kind,
      drawnId: null,
      drawnName: null,
    };
  }

  const drawn = freeDrawCard(state.hand, state.drawDeck);
  if (!drawn.result.legal) {
    return {
      state,
      result: drawn.result,
      cost: SPIRIT_DRAW_MEMORY_COST,
      spirit,
      kind,
      drawnId: null,
      drawnName: null,
    };
  }
  return {
    state: { ...state, hand: drawn.hand, drawDeck: drawn.deck },
    result: legalAction(),
    cost: SPIRIT_DRAW_MEMORY_COST,
    spirit,
    kind,
    drawnId: drawn.drawn,
    drawnName: spirit?.name ?? moment?.title ?? null,
  };
}

function resolveSpirit(spiritOrId: Spirit | string, roster: Roster): Spirit | undefined {
  return typeof spiritOrId === 'string'
    ? roster.spirits.find((candidate) => candidate.id === spiritOrId)
    : spiritOrId;
}

// ── Conversation (retired with the Insight economy, AC2) ───

/** A question offered to the player during a conversation. Retired (AC2). */
export interface ConversationOption {
  /** The presented index (`0`-based) the player chooses. */
  readonly index: number;
  /** The underlying testimony index in the spirit's data. */
  readonly testimonyIndex: number;
  /** The question text shown on the button. */
  readonly question: string;
}

/** Retired: conversations no longer exist. Returns `0`, kept for callers. */
export function conversationSeed(_seed: number, _spiritId: string): number {
  return 0;
}

/** Retired: conversations no longer exist. Returns `[]`. */
export function testimonyOrder(_spirit: Spirit, _seed: number): number[] {
  return [];
}

/** Retired: conversations no longer exist. Returns `[]`. */
export function conversationOptions(
  _state: RisingState,
  _spiritOrId?: Spirit | string,
  _options: ConversationOptions = {},
): ConversationOption[] {
  return [];
}

/** The outcome of choosing a testimony. Retired (AC2). */
export interface TestimonyChoice {
  /** The next state (unchanged — conversations never open). */
  readonly state: RisingState;
  /** Always illegal: there is no conversation to choose from. */
  readonly result: LegalityResult;
  /** Always `null`. */
  readonly testimony: Testimony | null;
  /** The presented option index, or `null` when rejected. */
  readonly optionIndex: number;
  /** The underlying testimony index, or `null`. */
  readonly testimonyIndex: number | null;
  /** The Insight awarded (`0` — Insight is retired). */
  readonly insightAwarded: number;
}

/**
 * Retired: the confirmed loop has no conversations, so choosing a testimony is
 * always rejected with a clear message.
 */
export function chooseTestimony(
  state: RisingState,
  optionIndex: number,
  _options: ConversationOptions = {},
): TestimonyChoice {
  void optionIndex;
  void _options;
  return {
    state,
    result: illegalAction('The conversation mechanic was retired with the Insight economy.'),
    testimony: null,
    optionIndex,
    testimonyIndex: null,
    insightAwarded: 0,
  };
}
