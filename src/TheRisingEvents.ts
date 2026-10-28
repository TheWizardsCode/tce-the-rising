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
 * | `adversary-played`    | {@link TheRisingAdversaryPlayedPayload}            | The adversary plays its next card under the shared-board policy      | Dev overlay, replay |
 * | `face-off`            | {@link TheRisingFaceOffPayload}                    | One slot of an end-of-board resolution resolves                      | Dev overlay, replay |
 * | `vp-awarded`          | {@link TheRisingVpAwardedPayload}                  | Victory points are awarded to one side                               | Dev overlay, replay |
 * | `board-swept`         | {@link TheRisingBoardSweptPayload}                 | The death sweep removes every board card dead before the clock       | Dev overlay, replay |
 * | `clock-advanced`      | {@link TheRisingClockAdvancedPayload}              | The Rising clock advances to the latest winning death date           | Dev overlay, replay |
 * | `immediate-face-off`  | {@link TheRisingImmediateFaceOffPayload}           | One `progressiveFaceOff` cascade step resolves on placement          | Dev overlay, replay |
 * | `both-card-vp`        | {@link TheRisingBothCardVpPayload}                 | A slot-0 resolution scores the winner for **both** cards             | Dev overlay, replay |
 * | `timeline-shift`      | {@link TheRisingTimelineShiftPayload}              | A slot-0 resolution clears both cards and slides the timeline left   | Dev overlay, replay |
 * | `game-end`            | {@link TheRisingGameEndPayload}                    | The session ends (clock reaches 1916, a deck runs out, or the last-slot end condition holds) | Dev overlay, replay |
 * | `undo` / `redo`       | engine {@link UndoPayload} / {@link RedoPayload}   | The player undoes or redoes an action (engine names reused)          | Dev overlay, replay |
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
import type { TheRisingTranscriptRecorder } from './TheRisingTranscript';
import type {
  RisingAdversaryPlayedEvent,
  RisingBoardSweptEvent,
  RisingBothCardVpEvent,
  RisingClockAdvancedEvent,
  RisingDiscardEvent,
  RisingFaceOffEvent,
  RisingGameEndEvent,
  RisingImmediateFaceOffEvent,
  RisingPlacementAttemptedEvent,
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
 * Emitted at the draw commit point — after the state transition and **before**
 * the deal animation — never from the animation's completion callback.
 */
export interface TheRisingDrawPayload {
  /** The turn the draw was committed on. */
  readonly turn: number;
  /** The acting side (the free draw is always the player's). */
  readonly side: 'player';
  /** The drawn spirit's id. */
  readonly spiritId: string;
  /** The drawn spirit's display name. */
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

/** The adversary played its next card to a shared-board slot. */
export interface TheRisingAdversaryPlayedPayload
  extends Omit<RisingAdversaryPlayedEvent, 'type'> {
  /** The acting side (always the adversary). */
  readonly side: 'adversary';
  /** The shared-board slot the card was played into, when known. */
  readonly slotIndex?: number;
}

/** One slot of an end-of-board resolution resolved. */
export interface TheRisingFaceOffPayload
  extends Omit<RisingFaceOffEvent, 'type'> {}

/** Victory points were awarded to one side of the race. */
export interface TheRisingVpAwardedPayload
  extends Omit<RisingVpAwardedEvent, 'type'> {}

/** The death sweep removed every board card dead before the clock. */
export interface TheRisingBoardSweptPayload
  extends Omit<RisingBoardSweptEvent, 'type'> {}

/** The Rising clock advanced to the latest winning death date. */
export interface TheRisingClockAdvancedPayload
  extends Omit<RisingClockAdvancedEvent, 'type'> {}

/** One immediate (`progressiveFaceOff`) cascade step resolved on placement. */
export interface TheRisingImmediateFaceOffPayload
  extends Omit<RisingImmediateFaceOffEvent, 'type'> {}

/** A slot-0 resolution scored the winner for both cards. */
export interface TheRisingBothCardVpPayload
  extends Omit<RisingBothCardVpEvent, 'type'> {}

/** A slot-0 resolution cleared both cards and slid the timeline one slot left. */
export interface TheRisingTimelineShiftPayload
  extends Omit<RisingTimelineShiftEvent, 'type'> {}

/** The session ended (the clock reached 1916, a deck ran out, or the last-slot end held). */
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
  'placement-attempted': TheRisingPlacementAttemptedPayload;
  discard: TheRisingDiscardPayload;
  'adversary-played': TheRisingAdversaryPlayedPayload;
  'face-off': TheRisingFaceOffPayload;
  'vp-awarded': TheRisingVpAwardedPayload;
  'board-swept': TheRisingBoardSweptPayload;
  'clock-advanced': TheRisingClockAdvancedPayload;
  'immediate-face-off': TheRisingImmediateFaceOffPayload;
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
    name: 'placement-attempted',
    payload: 'turn, side, spiritId, slotIndex, legal, reason?, phase?',
    whenEmitted: 'A shared-board play is attempted (legal, or illegal with the reason).',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'discard',
    payload: 'turn, side, cardId, cardName, handSize',
    whenEmitted: 'A hand card is discarded to its side face-up discard pile.',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'adversary-played',
    payload: 'turn, side, adversaryId, adversaryName, strength, slotIndex?, VP fields, clock',
    whenEmitted: 'The adversary plays its next card under the shared-board policy.',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'face-off',
    payload: 'slotIndex, both card ids, both totals, playerWon, loserRemoved, both VP totals, direction',
    whenEmitted: 'One slot of an end-of-board resolution resolves.',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'vp-awarded',
    payload: 'turn, side, amount, both running totals, source, clock',
    whenEmitted: 'Victory points are awarded to one side.',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'board-swept',
    payload: 'turn, clock, sweptCardIds',
    whenEmitted: 'The death sweep removes every board card dead before the clock.',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'clock-advanced',
    payload: 'turn, previousYear, newYear, step',
    whenEmitted: 'The Rising clock advances to the latest winning death date.',
    consumer: 'Dev "Game Events" overlay, replay',
  },
  {
    name: 'immediate-face-off',
    payload: 'slot, both card ids, both strengths/supports/totals, winner, loser, both VP totals, cascadeStep',
    whenEmitted: 'One progressiveFaceOff cascade step resolves on placement.',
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
    payload: 'turn, outcome, clock, both VP totals',
    whenEmitted: 'The session ends (clock 1916, deck exhaustion, or the last-slot end condition).',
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
 * Only the `draw` method is implemented in this tracer-bullet slice; the
 * remaining methods arrive in the sibling emission children so each slice
 * stays reviewable. The payloads and catalogue above are already complete, so
 * no further map change is needed to add them.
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
   * event fires exactly once and never from the animation's completion
   * callback (parent AC3).
   *
   * @param turn         - The turn the draw was committed on.
   * @param spiritId     - The drawn spirit's id.
   * @param spiritName   - The drawn spirit's display name.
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
}
