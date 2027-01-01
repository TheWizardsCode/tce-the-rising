/**
 * 1916: The Rising — typed event vocabulary and the record-and-emit helper.
 *
 * The Rising declares its own event names by augmenting the engine's
 * {@link GameEventMap} (see `@core-engine/GameEventEmitter`'s module doc for
 * the extension contract). This is a **type-level** contract only: the engine
 * emitter stays name-agnostic at runtime, which is what lets
 * `PhaserEventBridge` and the dev `GlobalEventBuffer` forward every event —
 * engine or game-specific — to the scene and the "Game Events" overlay without
 * a per-game name list.
 *
 * The vocabulary mirrors the existing transcript vocabulary **1:1** (producer
 * decision Q3, parent AC1/AC9): every name below has exactly one
 * `TheRisingTranscriptRecorder` peer. The engine's existing `undo` / `redo`
 * names are **reused** for those actions rather than duplicated, and
 * `turn-started` / `turn-completed` keep their engine names and payloads (no
 * core payload change).
 *
 * ## Catalogue
 *
 * Every declared name, its payload, when it is emitted and who consumes it:
 *
 * | Name                  | Payload                                            | When emitted                                                        | Consumer |
 * | --------------------- | -------------------------------------------------- | ------------------------------------------------------------------- | -------- |
 * | `draw`                | {@link TheRisingDrawPayload}                       | The moment the rules commit a player draw (never on animation end)   | Dev "Game Events" overlay, replay |
 * | `placement-attempted` | {@link TheRisingPlacementAttemptedPayload}         | A shared-board play is attempted (legal, or illegal with the reason) | Dev overlay, replay |
 * | `discard`             | {@link TheRisingDiscardPayload}                    | A hand card is discarded to its side's face-up discard pile          | Dev overlay, replay |
 * | `retire`              | {@link TheRisingRetirePayload}                     | A whole own stack is retired from an uncontested timeline slot       | Dev overlay, replay |
 * | `adversary-played`    | {@link TheRisingAdversaryPlayedPayload}            | The adversary plays its next card under the shared-board policy      | Dev overlay, replay |
 * | `face-off`            | {@link TheRisingFaceOffPayload}                    | One slot of a face-off resolution resolves                           | Dev overlay, replay |
 * | `vp-awarded`          | {@link TheRisingVpAwardedPayload}                  | Victory points are awarded to one side                               | Dev overlay, replay |
 * | `immediate-face-off`  | {@link TheRisingImmediateFaceOffPayload}           | One `progressiveFaceOff` cascade step resolves on placement          | Dev overlay, replay |
 * | `attrition`           | {@link TheRisingAttritionPayload}                  | A won face-off's victor survives the damage it paid                  | Dev overlay, replay |
 * | `attrition-wipe`      | {@link TheRisingAttritionWipePayload}              | A won face-off's victor is wiped out by the damage it paid           | Dev overlay, replay |
 * | `both-card-vp`        | {@link TheRisingBothCardVpPayload}                 | Retired (own-stack VP removed, Q9/AC4) — never emitted                  | Dev overlay, replay |
 * | `timeline-shift`      | {@link TheRisingTimelineShiftPayload}              | A slot-0 resolution clears both cards and slides the timeline left   | Dev overlay, replay |
 * | `game-end`            | {@link TheRisingGameEndPayload}                    | The session ends (no legal action, or a completed whole-timeline wall) | Dev overlay, replay |
 * | `undo` / `redo`       | engine {@link UndoPayload} / {@link RedoPayload}   | The player undoes or redoes an action (engine names reused)          | Dev overlay, replay |
 *
 * Round boundaries reuse the **engine's** `turn-started` / `turn-completed`
 * events (parent AC4) — no game-side duplicate names and no core payload
 * change. The round's actor is the player (`playerIndex: 0`), because a round
 * begins with the player's action and ends when the rules settle it back to
 * the next round (`state.turn`, "completed rounds so far", increments). These
 * two names are not in the table above because the catalogue documents The
 * Rising's **own** vocabulary; they are emitted by {@link TheRisingEventLog.turnStarted}
 * and {@link TheRisingEventLog.turnCompleted}. `undo` / `redo` likewise reuse
 * the engine's names (with the undone action's description) and have no
 * transcript peer, so they are game-only too. The `progressiveFaceOff` rows
 * (`immediate-face-off`, `both-card-vp`, `timeline-shift`) are **flag-driven**:
 * they only fire when the immediate-face-off mechanic is selected.
 *
 * The table is also exposed as {@link THERISING_EVENT_CATALOGUE} so a test can
 * assert it covers exactly the declared map (a new name without a catalogue
 * entry fails loudly).
 *
 * ## The shared record-and-emit contract
 *
 * Every significant action is recorded in the transcript **and** emitted
 * through {@link TheRisingEventLog}, one method per action, at one call site.
 * The helper:
 *
 * - takes **optional** recorder and emitter handles, so a headless scripted
 *   match can emit without a transcript and vice versa;
 * - **never** mutates rules state — it only forwards the values it is given;
 * - is **not** gated on transcript presence: with no recorder attached the
 *   event is still emitted, so a debugging session can watch the feed without
 *   opting into transcript recording.
 *
 * Because the record and the emit live in the same helper call, event order
 * matches transcript order and a future event cannot be added to one channel
 * only (parent AC4).
 *
 * ## Production stays silent
 *
 * The emitter itself is engine-owned and already created by `CardGameScene`;
 * its only consumer here is the dev `GlobalEventBuffer`, whose subscription is
 * gated behind `import.meta.env.DEV`. Emitting into an emitter with no
 * listeners is a no-op, so production emits and displays nothing and adds no
 * `console.*` output (parent AC6).
 *
 * @module src/TheRisingEvents
 */

import type { GameEventEmitter } from '@core-engine/GameEventEmitter';
import type { GamePhase } from '@core-engine/GameState';
import type { TheRisingTranscriptRecorder } from './TheRisingTranscript';
import type { FaceOffDirection } from './TheRisingState';
import {
  evaluateMatchOutcome,
  type ImmediateFaceOffResolution,
  type ImmediateFaceOffStep,
} from './TheRisingRules';
import { BOARD_SLOT_COUNT, type RisingState } from './TheRisingState';
import type {
  RisingAdversaryPlayedEvent,
  RisingAttritionEvent,
  RisingAttritionWipeEvent,
  RisingBothCardVpEvent,
  RisingDiscardEvent,
  RisingFaceOffEvent,
  RisingGameEndEvent,
  RisingImmediateFaceOffEvent,
  RisingMomentPlayedEvent,
  RisingMomentSweptEvent,
  RisingPlacementAttemptedEvent,
  RisingRetireEvent,
  RisingTimelineShiftEvent,
  RisingVpAwardedEvent,
} from './TheRisingTranscript';

// ── Payloads ────────────────────────────────────────────────
//
// Each payload mirrors its transcript peer (the shared fields are inherited
// via `Omit<…, 'type'>` so the two schemas cannot drift) and adds only the
// fields the live feed needs to state the action in one sentence. The event
// name carries the `type` discriminator, so the transcript's `type` field is
// dropped from the emitted payload.

/**
 * A player drew the front card of the spirit draw deck (free, no Memory).
 *
 * The deck is a **composed stream** of figure ids and moment ids
 * (RISE-0MWR1A414003RSF3), so the drawn card may be either kind: `spiritId`
 * carries a moment id unchanged and `spiritName` carries that moment's title
 * (resolved by the economy's `findMomentById`, RISE-0MWT53JRE0080EAK AC4). The
 * field names stay figure-flavoured for schema stability — the transcript's
 * `draw` event has always used them — while both kinds are recorded through
 * them, so the dev feed and the balance analysis see a moment draw too.
 *
 * Emitted at the draw commit point — after the state transition and **before**
 * the deal animation — never from the animation's completion callback.
 */
export interface TheRisingDrawPayload {
  /** The turn the draw was committed on. */
  readonly turn: number;
  /** The acting side (the free draw is always the player's). */
  readonly side: 'player';
  /** The drawn card's id — a spirit (figure) id or a moment id. */
  readonly spiritId: string;
  /** The drawn card's display name — a spirit's name or a moment's title. */
  readonly spiritName: string;
  /** The Memory cost paid (`0` — the confirmed free draw). */
  readonly memoryCost: number;
  /** The player's hand size **after** the draw. */
  readonly handSize: number;
  /**
   * The 0-based position the drawn card occupied in the draw deck, when it can
   * be determined (always `0` for the front-of-deck free draw).
   */
  readonly deckIndex?: number;
}

/**
 * The adversary drew the front card of its own deck.
 *
 * **Game-only**: the transcript has no adversary-draw event (its schema is out
 * of scope), so this name has no transcript peer. It is listed in the parity
 * allowlist by the verification child rather than silently dropped.
 */
export interface TheRisingAdversaryDrawPayload {
  /** The turn the adversary drew on. */
  readonly turn: number;
  /** The acting side (always the adversary). */
  readonly side: 'adversary';
  /** The drawn adversary's id. */
  readonly adversaryId: string;
  /** The drawn adversary's display name. */
  readonly adversaryName: string;
  /** The adversary's hand size **after** the draw. */
  readonly handSize: number;
}

/** A shared-board play was attempted (legal, or illegal with its rejection reason). */
export interface TheRisingPlacementAttemptedPayload
  extends Omit<RisingPlacementAttemptedEvent, 'type'> {
  /** The side that attempted the play. */
  readonly side: 'player' | 'adversary';
  /** The phase the play moved the state into (legal plays only). */
  readonly phase?: string;
}

/** A hand card was discarded to its side's face-up discard pile. */
export interface TheRisingDiscardPayload
  extends Omit<RisingDiscardEvent, 'type'> {
  /** The discarded card's display name. */
  readonly cardName: string;
  /** The discarding side's hand size **after** the discard. */
  readonly handSize: number;
}

/**
 * A whole own stack was retired from an uncontested timeline slot to its
 * side's face-up discard pile (RISE-0MWKLL1DN003563D).
 */
export interface TheRisingRetirePayload
  extends Omit<RisingRetireEvent, 'type'> {
  /** The retired card's display name. */
  readonly cardName: string;
}

/**
 * A moment card was played onto a board slot (RISE-0MWR1A414003RSF3; slot-bound
 * by RISE-0MX0J5RV4003ZQDF).
 *
 * Carries the moment, the slot it was bound to and the side that played it,
 * plus the signed value, so the live feed can narrate the play.
 */
export interface TheRisingMomentPlayedPayload
  extends Omit<RisingMomentPlayedEvent, 'type'> {}

/**
 * A slot-bound moment was swept from play to its owner's face-up discard pile
 * with no battle when the enemy placed onto an undefended slot
 * (RISE-0MX0J5U5Y001ZI8G).
 */
export interface TheRisingMomentSweptPayload
  extends Omit<RisingMomentSweptEvent, 'type'> {}

/** The adversary played its next card to a shared-board slot. */
export interface TheRisingAdversaryPlayedPayload
  extends Omit<RisingAdversaryPlayedEvent, 'type'> {
  /** The acting side (always the adversary). */
  readonly side: 'adversary';
  /** The shared-board slot the card was played into, when known. */
  readonly slotIndex?: number;
}

/** One contested slot's face-off resolved (winner/loser, VP deltas). */
export interface TheRisingFaceOffPayload
  extends Omit<RisingFaceOffEvent, 'type'> {}

/** Victory points were awarded to one side of the race. */
export interface TheRisingVpAwardedPayload
  extends Omit<RisingVpAwardedEvent, 'type'> {}

/** One immediate (`progressiveFaceOff`) cascade step resolved on placement. */
export interface TheRisingImmediateFaceOffPayload
  extends Omit<RisingImmediateFaceOffEvent, 'type'> {}

/** A won face-off's attrition damage, paid by a surviving victor. */
export interface TheRisingAttritionPayload
  extends Omit<RisingAttritionEvent, 'type'> {}

/** A won face-off whose victor the damage wiped out (a mutual destruction). */
export interface TheRisingAttritionWipePayload
  extends Omit<RisingAttritionWipeEvent, 'type'> {}

/** A slot-0 resolution scored the winner for both cards. Retired (Q9/AC4). */
export interface TheRisingBothCardVpPayload
  extends Omit<RisingBothCardVpEvent, 'type'> {}

/** A slot-0 resolution cleared both cards and compacted the timeline to the front. */
export interface TheRisingTimelineShiftPayload
  extends Omit<RisingTimelineShiftEvent, 'type'> {}

/**
 * The session ended: a side could make no legal action (immobility), or a side
 * completed the whole-timeline wall (timeline control, RISE-0MW7V58ZP0058NMI).
 */
export interface TheRisingGameEndPayload
  extends Omit<RisingGameEndEvent, 'type'> {}

// ── The game-specific map ───────────────────────────────────

/**
 * The Rising's own event names and payloads.
 *
 * Merged into the engine's {@link GameEventMap} below, so
 * `emitter.emit('draw', …)` / `emitter.on('draw', …)` are fully typed.
 */
export interface TheRisingEventMap {
  draw: TheRisingDrawPayload;
  /** Game-only (no transcript peer — documented asymmetry). */
  'adversary-draw': TheRisingAdversaryDrawPayload;
  'placement-attempted': TheRisingPlacementAttemptedPayload;
  discard: TheRisingDiscardPayload;
  retire: TheRisingRetirePayload;
  'moment-played': TheRisingMomentPlayedPayload;
  'moment-swept': TheRisingMomentSweptPayload;
  'adversary-played': TheRisingAdversaryPlayedPayload;
  'face-off': TheRisingFaceOffPayload;
  'vp-awarded': TheRisingVpAwardedPayload;
  'immediate-face-off': TheRisingImmediateFaceOffPayload;
  attrition: TheRisingAttritionPayload;
  'attrition-wipe': TheRisingAttritionWipePayload;
  'both-card-vp': TheRisingBothCardVpPayload;
  'timeline-shift': TheRisingTimelineShiftPayload;
  'game-end': TheRisingGameEndPayload;
}

/**
 * Register The Rising's vocabulary with the engine.
 *
 * The augmentation is additive and non-breaking: existing engine events keep
 * working unchanged and no game vocabulary ever enters the engine. Because
 * this module is imported by the turn controller, the merge applies to every
 * module in the program that imports the engine emitter.
 */
declare module '@core-engine/GameEventEmitter' {
  interface GameEventMap extends TheRisingEventMap {}
}

/** Union of The Rising's own event names. */
export type TheRisingEventName = keyof TheRisingEventMap;

// ── Catalogue ───────────────────────────────────────────────

/** One row of the module-level event catalogue. */
export interface TheRisingEventCatalogueEntry {
  /** The event name declared in {@link TheRisingEventMap}. */
  readonly name: TheRisingEventName;
  /** The payload, as a human-readable summary. */
  readonly payload: string;
  /** When the event is emitted (commit points only). */
  readonly whenEmitted: string;
  /** Who consumes the event. */
  readonly consumer: string;
}

/**
 * The module-level catalogue for every declared name.
 *
 * Kept in lockstep with {@link TheRisingEventMap} by the events test, so a new
 * event added to the map without documenting it here fails the suite.
 */
export const THERISING_EVENT_CATALOGUE: readonly TheRisingEventCatalogueEntry[] = [
  {
    name: 'draw',
    payload: 'turn, side, spiritId, spiritName, memoryCost, handSize, deckIndex?',
    whenEmitted: 'The moment the rules commit a player draw (never on animation end).',
    consumer: 'Dev "Game Events" overlay (GlobalEventBuffer), replay',
  },
  {
    name: 'adversary-draw',
    payload: 'turn, side, adversaryId, adversaryName, handSize',
    whenEmitted: 'The adversary draws the front card of its own deck (game-only: no transcript peer).',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'placement-attempted',
    payload: 'turn, side, spiritId, slotIndex, legal, cards, stackDepth?, stackTotal?, reason?, phase?',
    whenEmitted: 'A shared-board play is attempted (legal, or illegal with the reason) — one event per play.',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'discard',
    payload: 'turn, side, cardId, cardName, handSize',
    whenEmitted: 'A hand card is discarded to its side face-up discard pile.',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'retire',
    payload: 'turn, side, cardId, cardName, slotIndex',
    whenEmitted: 'A whole own stack is retired from an uncontested timeline slot to its side face-up discard pile.',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'moment-played',
    payload: 'turn, side, momentId, momentTitle, slotIndex, signedValue',
    whenEmitted: 'A moment card is played onto a board slot (either side).',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'moment-swept',
    payload: 'turn, side, momentId, momentTitle, slotIndex',
    whenEmitted:
      'An enemy character placement sweeps a slot-bound moment to its owner\'s discard pile with no battle.',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'adversary-played',
    payload: 'turn, side, adversaryId, adversaryName, strength, slotIndex?, VP fields',
    whenEmitted: 'The adversary plays its next card under the shared-board policy.',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'face-off',
    payload:
      'slotIndex, both card ids, both totals, both supports (totalStrength, bonus, per-member memberStrengths), playerWon, loserRemoved, both VP totals, the symmetric exchange (per-side dealt/absorbed/discarded), direction',
    whenEmitted: 'One contested slot resolves (immediately, on the placement that forms it).',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'vp-awarded',
    payload: 'turn, side, amount, both running totals, source',
    whenEmitted: 'Victory points are awarded to one side.',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'immediate-face-off',
    payload:
      'slot, both card ids, both strengths/supports/totals, per-member support detail (memberStrengths beside totalStrength and bonus), winner, loser, both VP totals, the symmetric exchange (per-side dealt/absorbed/discarded), cascadeStep',
    whenEmitted: 'One progressiveFaceOff cascade step resolves on placement.',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'attrition',
    payload: 'turn, slotIndex, cascadeStep, side, damage, absorbed[], removedCardIds[]',
    whenEmitted:
      'Retired from new feeds: the symmetric exchange is carried on the face-off payload. Retained so an older feed/replay still parses.',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'attrition-wipe',
    payload: 'turn, slotIndex, cascadeStep, side, damage, absorbed[], removedCardIds[], wiped',
    whenEmitted:
      'Retired from new feeds (see `attrition`); a mutual wipe is described by the exchange record.',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'both-card-vp',
    payload: 'slot, side, winner/loser card ids, ownStrengthVp, both running totals, cascadeStep',
    whenEmitted: 'A slot-0 resolution scores the winner for both cards.',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'timeline-shift',
    payload: 'turn, cascadeStep, clearedCardIds, vacatedSlot, cascaded',
    whenEmitted: 'A slot-0 resolution clears both cards and slides the timeline left.',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'game-end',
    payload: 'turn, outcome, both VP totals',
    whenEmitted:
      'The session ends (a side can make no legal action, or a side completed the whole-timeline wall).',
    consumer: 'Dev "Game Events" overlay, replay',
  },
];

// ── The record-and-emit helper ──────────────────────────────

/** Options accepted by {@link TheRisingEventLog}. */
export interface TheRisingEventLogOptions {
  /** The transcript recorder to record into (optional — emission still works). */
  readonly recorder?: TheRisingTranscriptRecorder | null;
  /** The engine emitter to emit through (optional — recording still works). */
  readonly emitter?: GameEventEmitter | null;
}

/**
 * The single record-and-emit path for The Rising's significant actions.
 *
 * Each method records the action in the transcript and emits the matching
 * typed game event **in one call**, so the two channels cannot drift (parent
 * AC4). Both sinks are optional:
 *
 * - with only a recorder, the transcript is written (today's behaviour);
 * - with only an emitter, the live feed works with **no** transcript attached;
 * - with neither, every method is a no-op.
 *
 * The helper never mutates rules state — callers pass the values the rules
 * already produced. It is deliberately not gated on transcript presence, so a
 * debugging session can watch the feed without recording a transcript.
 *
 * The methods are added slice by slice (the draw in the tracer-bullet child,
 * the player actions and round boundaries here, the adversary/resolution and
 * progressive/undo-redo events in their sibling children). The payloads and
 * catalogue above are complete from the start, so no further map change is
 * needed to add them.
 */
export class TheRisingEventLog {
  private readonly recorder: TheRisingTranscriptRecorder | null;
  private readonly emitter: GameEventEmitter | null;

  constructor(options: TheRisingEventLogOptions = {}) {
    this.recorder = options.recorder ?? null;
    this.emitter = options.emitter ?? null;
  }

  /** Whether a transcript recorder is attached. */
  get hasRecorder(): boolean {
    return this.recorder !== null;
  }

  /** Whether an emitter is attached. */
  get hasEmitter(): boolean {
    return this.emitter !== null;
  }

  /** Whether at least one sink is attached. */
  get hasSinks(): boolean {
    return this.hasRecorder || this.hasEmitter;
  }

  /**
   * Record and emit a player draw.
   *
   * Call this at the **commit point** — immediately after the rules transition
   * that moves the card into the hand, and before the deal animation — so the
   * event fires exactly once and never from the animation's completion callback
   * (parent AC3).
   *
   * The deck is a composed stream of both card kinds, so the id and name may
   * describe **a figure or a moment** (a moment arrives as its own id and its
   * title); the recorder and the payload treat both identically
   * (RISE-0MWT53JRE0080EAK AC4).
   *
   * @param turn         - The turn the draw was committed on.
   * @param spiritId     - The drawn card's id — a spirit (figure) or moment id.
   * @param spiritName   - The drawn card's display name (a spirit's name or a
   *                       moment's title).
   * @param memoryCost   - The Memory cost paid (always `0` in the confirmed loop).
   * @param handSize     - The player's hand size **after** the draw.
   * @param deckIndex    - The drawn card's 0-based deck position, when known.
   */
  draw(
    turn: number,
    spiritId: string,
    spiritName: string,
    memoryCost: number,
    handSize: number,
    deckIndex?: number,
  ): void {
    // The transcript keeps its historical `memoryRemaining` field; the Memory
    // economy is retired, so it is always 0.
    this.recorder?.recordDraw(turn, spiritId, spiritName, memoryCost, 0);
    const payload: TheRisingDrawPayload = {
      turn,
      side: 'player',
      spiritId,
      spiritName,
      memoryCost,
      handSize,
      ...(deckIndex === undefined ? {} : { deckIndex }),
    };
    this.emitter?.emit('draw', payload);
  }

  /**
   * Record and emit a discarded hand card (either side).
   *
   * Call at the **commit point** — after the discard transition, before its
   * settle/animation — so the action appears exactly once (parent AC3).
   *
   * @param turn      - The turn the discard was committed on.
   * @param side      - The discarding side (`player` or `adversary`).
   * @param cardId    - The discarded spirit/adversary card id.
   * @param cardName  - The discarded card's display name.
   * @param handSize  - The discarding side's hand size **after** the discard.
   */
  discard(
    turn: number,
    side: 'player' | 'adversary',
    cardId: string,
    cardName: string,
    handSize: number,
  ): void {
    this.recorder?.recordDiscard(turn, side, cardId);
    const payload: TheRisingDiscardPayload = {
      turn,
      side,
      cardId,
      cardName,
      handSize,
    };
    this.emitter?.emit('discard', payload);
  }

  /**
   * Record and emit a retired timeline card (either side).
   *
   * Call at the **commit point** — after the retire transition, before its
   * settle/animation — one call per retired card, in stack order, so the
   * retired stack appears in the feed exactly once each. Mirrors
   * {@link discard}; the payload names the slot the card left, which a hand
   * discard never has (RISE-0MWKLL1DN003563D, parent AC5).
   *
   * @param turn      - The turn the retire was committed on.
   * @param side      - The retiring side (`player` or `adversary`).
   * @param cardId    - The retired spirit/adversary card id.
   * @param cardName  - The retired card's display name.
   * @param slotIndex - The shared-board slot the card left.
   */
  retire(
    turn: number,
    side: 'player' | 'adversary',
    cardId: string,
    cardName: string,
    slotIndex: number,
  ): void {
    this.recorder?.recordRetire(turn, side, cardId, slotIndex);
    const payload: TheRisingRetirePayload = {
      turn,
      side,
      cardId,
      cardName,
      slotIndex,
    };
    this.emitter?.emit('retire', payload);
  }

  /**
   * Record and emit a moment played onto a board slot (either side).
   *
   * Call at the **commit point** — after the moment-play transition, before its
   * settle/presentation — so the play appears exactly once in both sinks
   * (RISE-0MWR1A414003RSF3 AC4/AC5).
   *
   * @param turn             - The turn the moment was played on.
   * @param side             - The playing side (`player` or `adversary`).
   * @param momentId         - The played moment card's id.
   * @param momentTitle      - The moment's title, for a readable feed.
   * @param slotIndex        - The board slot the moment was bound to.
   * @param signedValue      - The base-strength change the play applied.
   */
  momentPlayed(
    turn: number,
    side: 'player' | 'adversary',
    momentId: string,
    momentTitle: string,
    slotIndex: number,
    signedValue: number,
  ): void {
    this.recorder?.recordMomentPlayed(
      turn,
      side,
      momentId,
      momentTitle,
      slotIndex,
      signedValue,
    );
    const payload: TheRisingMomentPlayedPayload = {
      turn,
      side,
      momentId,
      momentTitle,
      slotIndex,
      signedValue,
    };
    this.emitter?.emit('moment-played', payload);
  }

  /**
   * Record and emit a slot-bound moment swept from play to its owner's
   * face-up discard pile with no battle (RISE-0MX0J5U5Y001ZI8G).
   *
   * Call at the **commit point** — alongside the enemy placement that swept
   * it — so the removal is presented rather than appearing as an invisible
   * loss.
   *
   * @param turn        - The turn the sweep happened on.
   * @param side        - The side that **owned** the swept moment.
   * @param momentId    - The swept moment card's id.
   * @param momentTitle - The moment's title, for a readable feed.
   * @param slotIndex   - The board slot the moment was bound to.
   */
  momentSwept(
    turn: number,
    side: 'player' | 'adversary',
    momentId: string,
    momentTitle: string,
    slotIndex: number,
  ): void {
    this.recorder?.recordMomentSwept(turn, side, momentId, momentTitle, slotIndex);
    const payload: TheRisingMomentSweptPayload = {
      turn,
      side,
      momentId,
      momentTitle,
      slotIndex,
    };
    this.emitter?.emit('moment-swept', payload);
  }

  /**
   * Record and emit a placement attempt — legal **or** illegal.
   *
   * Call at the **commit point**: after a legal play committed (or at the
   * rejection branch for an illegal one), before any placement/rejection
   * animation, so each attempt appears exactly once (parent AC3). The
   * rejection reason is the verbatim rules-layer {@link LegalityResult.reason}
   * the transcript already records, so the feed explains *why* a move was
   * refused.
   *
   * @param turn      - The turn the attempt was made on.
   * @param side      - The attempting side (`player` or `adversary`).
   * @param spiritId  - The attempted spirit's id (the play's representative card).
   * @param slotIndex - The shared-board slot the card was aimed at.
   * @param legal     - Whether the rules accepted the placement.
   * @param reason    - The rejection reason (illegal attempts only).
   * @param phase     - The phase the play moved the state into (legal only).
   * @param play      - The whole play (every card, in laid order) and, for a
   *                    legal play, the resulting stack's depth and summed base
   *                    strength. One event per play, never one per card
   *                    (parent AC4, RISE-0MVSRUG2000570ON).
   */
  placementAttempted(
    turn: number,
    side: 'player' | 'adversary',
    spiritId: string,
    slotIndex: number,
    legal: boolean,
    reason?: string,
    phase?: string,
    play?: {
      readonly cards: readonly string[];
      readonly stackDepth?: number;
      readonly stackTotal?: number;
    },
  ): void {
    const cards = play?.cards ?? [spiritId];
    this.recorder?.recordPlacementAttempted(turn, spiritId, slotIndex, legal, reason, {
      side,
      cards,
      ...(play?.stackDepth === undefined ? {} : { stackDepth: play.stackDepth }),
      ...(play?.stackTotal === undefined ? {} : { stackTotal: play.stackTotal }),
    });
    const payload: TheRisingPlacementAttemptedPayload = {
      turn,
      spiritId,
      slotIndex,
      legal,
      side,
      cards: [...cards],
      ...(reason === undefined ? {} : { reason }),
      ...(phase === undefined ? {} : { phase }),
      ...(play?.stackDepth === undefined ? {} : { stackDepth: play.stackDepth }),
      ...(play?.stackTotal === undefined ? {} : { stackTotal: play.stackTotal }),
    };
    this.emitter?.emit('placement-attempted', payload);
  }

  /**
   * Emit the start of a round.
   *
   * Reuses the engine's `turn-started` event (parent AC4): the round's actor is
   * the player (`playerIndex: 0`), because a round begins with the player's
   * action. `turn` is `state.turn` *after* the turn transition ("rounds
   * completed so far"), i.e. the round that is now beginning.
   */
  turnStarted(turn: number): void {
    this.emitter?.emit('turn-started', {
      turnNumber: turn,
      playerIndex: 0,
      playerName: 'Player',
      isAI: false,
    });
  }

  /**
   * Emit the completion of a round.
   *
   * Reuses the engine's `turn-completed` event (parent AC4) with the engine
   * payload unchanged. The engine's `phase` is its own `GamePhase`
   * (`playing` / `ended`); the game's finer round phase stays in its payloads.
   */
  turnCompleted(turn: number, phase: GamePhase): void {
    this.emitter?.emit('turn-completed', {
      turnNumber: turn,
      playerIndex: 0,
      playerName: 'Player',
      phase,
    });
  }

  // ── Adversary activity (parent AC5) ─────────────────────

  /**
   * Emit the adversary's draw.
   *
   * Emission only: the transcript has no adversary-draw event (schema out of
   * scope, child AC7), so this stays game-only and is listed in the parity
   * allowlist. All other adversary actions reuse the shared action events with
   * `side: 'adversary'`.
   */
  adversaryDrawn(
    turn: number,
    adversaryId: string,
    adversaryName: string,
    handSize: number,
  ): void {
    const payload: TheRisingAdversaryDrawPayload = {
      turn,
      side: 'adversary',
      adversaryId,
      adversaryName,
      handSize,
    };
    this.emitter?.emit('adversary-draw', payload);
  }

  /**
   * Record and emit the adversary's placement (with its slot), so the log
   * distinguishes the adversary's play from the player's.
   */
  adversaryPlayed(
    turn: number,
    adversaryId: string,
    adversaryName: string,
    strength: number,
    adversaryVpGained: number,
    adversaryVpTotal: number,
    adversaryTimelineSize: number,
    slotIndex?: number,
  ): void {
    this.recorder?.recordAdversaryPlayed(
      turn,
      adversaryId,
      adversaryName,
      strength,
      adversaryVpGained,
      adversaryVpTotal,
      adversaryTimelineSize,
    );
    const payload: TheRisingAdversaryPlayedPayload = {
      turn,
      adversaryId,
      adversaryName,
      strength,
      adversaryVpGained,
      adversaryVpTotal,
      adversaryTimelineSize,
      side: 'adversary',
      ...(slotIndex === undefined ? {} : { slotIndex }),
    };
    this.emitter?.emit('adversary-played', payload);
  }

  /**
   * Record and emit one progressive (`progressiveFaceOff` / `instantFaceOff`)
   * cascade: the transcript closure plus one `immediate-face-off`, the derived
   * `vp-awarded` and `both-card-vp` per step, and a `timeline-shift` when the
   * step shifted — in the same order the transcript records them, from the one
   * commit-time call site (never from the per-step presentation beats).
   *
   * Each step forwards its `playerSupport` / `adversarySupport` record
   * unchanged, so the emitted payload carries the **per-member** support detail
   * (`helpers[].memberStrengths`) alongside the summed `totalStrength` and the
   * capped `bonus` — the written record of the duel's support (the per-slot
   * summary card's read-out is retired, RISE-0MY645K3P000CRV1), so the log is
   * the reference the transcript and replay share
   * (RISE-0MWJPCUQY001WV1G, documented RISE-0MWJP9I3F002SR5B).
   *
   * The recording is the transcript recorder's own single implementation; the
   * emission walks the same steps with the same running-total rules, so the two
   * channels cannot reorder.
   */
  progressiveResolution(
    turn: number,
    resolution: ImmediateFaceOffResolution,
    options: {
      readonly direction: FaceOffDirection;
      readonly startingPlayerVp: number;
      readonly startingAdversaryVp: number;
    },
  ): void {
    this.recorder?.recordImmediateResolution(turn, resolution, options);
    if (!this.emitter) return;

    let playerVpTotal = options.startingPlayerVp;
    let adversaryVpTotal = options.startingAdversaryVp;
    resolution.steps.forEach((step, cascadeStep) => {
      playerVpTotal += step.playerVp;
      adversaryVpTotal += step.adversaryVp;

      const isTie = step.outcome === 'tie';
      this.emitter?.emit('immediate-face-off', {
        turn,
        slotIndex: step.slotIndex,
        spiritId: step.playerId,
        adversaryId: step.adversaryId,
        spiritStrength: step.playerStrength,
        adversaryStrength: step.adversaryStrength,
        playerSupport: step.playerSupport,
        adversarySupport: step.adversarySupport,
        playerTotal: step.playerTotal,
        adversaryTotal: step.adversaryTotal,
        spiritMembers: step.playerMembers,
        adversaryMembers: step.adversaryMembers,
        spiritBaseStrength: step.playerBaseStrength,
        adversaryBaseStrength: step.adversaryBaseStrength,
        tie: step.tie,
        // `outcome` is the branch key for the live feed too
        // (RISE-0MVRMID1B0098HAY): a drawn duel names no winner or loser.
        outcome: step.outcome,
        winner: isTie ? null : step.outcome,
        playerWon: step.outcome === 'player',
        loser: isTie ? null : step.outcome === 'player' ? 'adversary' : 'player',
        loserRemoved: isTie ? null : step.outcome === 'player' ? 'adversary' : 'player',
        loserCardId: step.loserCardId,
        removedCardIds: [...step.removedCardIds],
        playerVp: step.playerVp,
        adversaryVp: step.adversaryVp,
        vpBasisCardIds: [...(step.vpBasisCardIds ?? [])],
        // The slot's symmetric exchange rides on the battle payload (parent
        // AC4): each side's dealt damage and every absorption, in absorption
        // order, so the feed and the transcript cannot explain one duel
        // differently.
        exchange: step.exchange,
        bothCardVp: step.bothCardVp,
        shifted: step.shifted,
        cascadeStep,
        direction: options.direction,
      });

      // The symmetric damage exchange is carried on the `immediate-face-off`
      // payload above (its `exchange` field), so no winner-only attrition event
      // is emitted any more. The retired `attritionSettled` emitter is retained
      // only so an older feed consumer keeps working.

      const amount = step.outcome === 'player' ? step.playerVp : step.adversaryVp;
      if (amount > 0 && !isTie) {
        this.emitter?.emit('vp-awarded', {
          turn,
          side: step.outcome,
          amount,
          playerVpTotal,
          adversaryVpTotal,
          // The own-stack (both-card) award is retired (Q9/AC4), so every
          // immediate award is the damage-based face-off award.
          source: 'immediate-face-off',
        });
      }

      if (step.bothCardVp && !isTie && step.loserCardId !== null) {
        this.emitter?.emit('both-card-vp', {
          turn,
          slotIndex: step.slotIndex,
          side: step.outcome,
          winnerCardId: step.outcome === 'player' ? step.playerId : step.adversaryId,
          loserCardId: step.loserCardId,
          ownStrengthVp: step.ownStrengthVp,
          playerVpTotal,
          adversaryVpTotal,
          cascadeStep,
        });
      }

      if (step.shifted) {
        this.emitter?.emit('timeline-shift', {
          turn,
          cascadeStep,
          clearedCardIds: [...step.removedCardIds],
          vacatedSlot: BOARD_SLOT_COUNT - 1,
          cascaded: resolution.steps.length > cascadeStep + 1,
        });
      }
    });
  }

  /**
   * Emit one cascade step's attrition aftermath (RISE-0MVXY8JUX004RBAK).
   *
   * **Retired from the live feed.** The symmetric damage exchange is emitted on
   * the `immediate-face-off` payload's `exchange` field, which describes
   * **both** sides' dealt damage, absorptions and removals; no winner-only
   * attrition event is emitted any more. This emitter is retained so an
   * external consumer (or an older feed) that still listens for the channel
   * works unchanged.
   *
   * The damage a **won** face-off cost its victor, with every member it touched:
   * who paid, how much, the strength each absorbed member fought at and kept, and
   * which members left play. A victor the damage destroyed is emitted as the
   * distinguishable `attrition-wipe` name, so a wipe can never be read as an
   * ordinary damaged win.
   *
   * **Emission only.** The transcript peer is written by
   * {@link TheRisingTranscriptRecorder.recordImmediateResolution} inside
   * {@link progressiveResolution} — exactly as the per-step `vp-awarded` and
   * `both-card-vp` emissions rely on that one recording pass — so the two
   * channels cannot double-record or reorder.
   *
   * A step whose slot tied, or whose winner absorbed no damage, emits nothing.
   *
   * @param turn        - The turn the contest resolved on.
   * @param step        - The resolved step whose `exchange` record to report.
   * @param cascadeStep - The 0-based index of the step inside the cascade.
   */
  attritionSettled(turn: number, step: ImmediateFaceOffStep, cascadeStep: number): void {
    const side = step.winner;
    if (side === null) return;
    const half = step.exchange[side];
    if (half.absorbed.length === 0) return;
    const members = side === 'player' ? step.playerMembers : step.adversaryMembers;
    const wiped = members.length > 0 && members.every((member) =>
      half.absorbed.some(
        (entry) =>
          entry.removed
          && entry.slotIndex === step.slotIndex
          && entry.cardId === member.cardId
          && entry.stackIndex === member.stackIndex,
      ),
    );
    const record = {
      turn,
      slotIndex: step.slotIndex,
      cascadeStep,
      side,
      damage: half.absorbed.reduce(
        (total, entry) => total + (entry.strengthBefore - entry.strengthAfter),
        half.discarded,
      ),
      absorbed: half.absorbed.map((entry) => ({
        cardId: entry.cardId,
        side: entry.side,
        stackIndex: entry.stackIndex,
        strengthBefore: entry.strengthBefore,
        strengthAfter: entry.strengthAfter,
        removed: entry.removed,
      })),
      removedCardIds: half.absorbed
        .filter((entry) => entry.removed)
        .map((entry) => entry.cardId),
    };
    if (wiped) {
      this.emitter?.emit('attrition-wipe', { ...record, wiped: true });
      return;
    }
    this.emitter?.emit('attrition', record);
  }

  /**
   * Emit an `undo` (engine name reused; no transcript peer by design — the log
   * is the only channel for history navigation).
   */
  undone(moveDescription?: string): void {
    this.emitter?.emit(
      'undo',
      moveDescription === undefined ? {} : { moveDescription },
    );
  }

  /** Emit a `redo` (engine name reused, with the redone action's description). */
  redone(moveDescription?: string): void {
    this.emitter?.emit(
      'redo',
      moveDescription === undefined ? {} : { moveDescription },
    );
  }

  /**
   * Record and emit the end of the session (outcome + both VP totals).
   *
   * The grade reads the **composed match outcome**
   * ({@link evaluateMatchOutcome}), so a timeline-control win is reported as
   * `won`/`lost` even when the VP totals are level — it is not a VP tie. The
   * event only carries `decidedBy` when the timeline-control rule decided;
   * a victory-point decision keeps the pre-feature payload shape (the
   * attrition precedent: a flag-off match gains no new field).
   */
  gameEnd(state: RisingState): void {
    this.recorder?.recordGameEnd(state);
    const outcome = evaluateMatchOutcome(state);
    const grade =
      outcome.decidedBy === 'victory-points' && outcome.tie
        ? 'tie'
        : outcome.winner === 'player'
          ? 'won'
          : 'lost';
    this.emitter?.emit('game-end', {
      turn: state.turn,
      outcome: grade,
      playerVp: state.playerVp,
      adversaryVp: state.adversaryVp,
      ...(outcome.decidedBy === 'timeline-control'
        ? { decidedBy: outcome.decidedBy }
        : {}),
    });
  }
}
