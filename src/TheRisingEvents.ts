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
import { evaluateConfirmedMatchOutcome } from './TheRisingClock';
import type { TheRisingTranscriptRecorder } from './TheRisingTranscript';
import type { BoardFaceOffResolution } from './TheRisingRules';
import type { FaceOffDirection } from './TheRisingState';
import type { ImmediateFaceOffResolution } from './TheRisingRules';
import { BOARD_SLOT_COUNT, type RisingState } from './TheRisingState';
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
  /** Game-only (no transcript peer — documented asymmetry). */
  'adversary-draw': TheRisingAdversaryDrawPayload;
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
    name: 'adversary-draw',
    payload: 'turn, side, adversaryId, adversaryName, handSize',
    whenEmitted: 'The adversary draws the front card of its own deck (game-only: no transcript peer).',
    consumer: 'Dev "Game Events" overlay, replay',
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
   * @param spiritId  - The attempted spirit's id.
   * @param slotIndex - The shared-board slot the card was aimed at.
   * @param legal     - Whether the rules accepted the placement.
   * @param reason    - The rejection reason (illegal attempts only).
   * @param phase     - The phase the play moved the state into (legal only).
   */
  placementAttempted(
    turn: number,
    side: 'player' | 'adversary',
    spiritId: string,
    slotIndex: number,
    legal: boolean,
    reason?: string,
    phase?: string,
  ): void {
    this.recorder?.recordPlacementAttempted(turn, spiritId, slotIndex, legal, reason);
    const payload: TheRisingPlacementAttemptedPayload = {
      turn,
      spiritId,
      slotIndex,
      legal,
      side,
      ...(reason === undefined ? {} : { reason }),
      ...(phase === undefined ? {} : { phase }),
    };
    this.emitter?.emit('placement-attempted', payload);
  }

  /**
   * Emit the start of a round.
   *
   * Reuses the engine's `turn-started` event (parent AC4): the round's actor is
   * the player (`playerIndex: 0`), because a round begins with the player's
   * action. `turn` is `state.turn` *after* the end-of-round transition ("rounds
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
    clock: number,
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
      clock,
    );
    const payload: TheRisingAdversaryPlayedPayload = {
      turn,
      adversaryId,
      adversaryName,
      strength,
      adversaryVpGained,
      adversaryVpTotal,
      adversaryTimelineSize,
      clock,
      side: 'adversary',
      ...(slotIndex === undefined ? {} : { slotIndex }),
    };
    this.emitter?.emit('adversary-played', payload);
  }

  // ── Resolution events (parent AC3) ──────────────────────

  /**
   * Record and emit a whole board resolution: one `face-off` per contested
   * slot (both card ids, both totals, winner, VP deltas), the `vp-awarded`
   * derived from each battle's VP delta (the transcript's single-source award
   * for this path lives inside the face-off, so the feed states it as an award
   * too), and one `board-swept`.
   *
   * One recording call, one emission per battle, all at the resolution's
   * commit point — never from the gated reveal timeline (child AC6).
   *
   * @param playerVpAfter    - Player VP total **after** the whole resolution.
   * @param adversaryVpAfter - Adversary VP total **after** the whole resolution.
   */
  boardResolution(
    turn: number,
    resolution: BoardFaceOffResolution,
    clock: number,
    sweptCardIds: readonly string[],
    direction: 'player-play' | 'adversary-play',
    playerVpAfter: number,
    adversaryVpAfter: number,
  ): void {
    this.recorder?.recordBoardResolution(turn, resolution, clock, sweptCardIds, direction);

    // Per-battle running VP totals, derived from the post-resolution totals so
    // the award payloads state the running score at each award.
    let playerRunning = playerVpAfter;
    let adversaryRunning = adversaryVpAfter;
    const awards = [...resolution.faceOffs].reverse().map((battle) => {
      const running = {
        battle,
        playerVpTotal: playerRunning,
        adversaryVpTotal: adversaryRunning,
      };
      playerRunning -= battle.playerVp;
      adversaryRunning -= battle.adversaryVp;
      return running;
    }).reverse();

    for (const { battle, playerVpTotal, adversaryVpTotal } of awards) {
      const payload: TheRisingFaceOffPayload = {
        turn,
        slotIndex: battle.slotIndex,
        spiritId: battle.playerId,
        adversaryId: battle.adversaryId,
        spiritStrength: battle.playerStrength,
        placementBonus: battle.playerBonus,
        playerTotal: battle.playerTotal,
        adversaryTotal: battle.adversaryTotal,
        playerWon: battle.winner === 'player',
        loserRemoved: battle.tie ? null : battle.loser,
        playerVp: battle.playerVp,
        adversaryVp: battle.adversaryVp,
        direction,
      };
      this.emitter?.emit('face-off', payload);

      if (battle.playerVp > 0 || battle.adversaryVp > 0) {
        const side = battle.playerVp > 0 ? 'player' : 'adversary';
        const amount = side === 'player' ? battle.playerVp : battle.adversaryVp;
        const award: TheRisingVpAwardedPayload = {
          turn,
          side,
          amount,
          playerVpTotal,
          adversaryVpTotal,
          source: 'face-off',
          clock,
        };
        this.emitter?.emit('vp-awarded', award);
      }
    }

    this.emitter?.emit('board-swept', {
      turn,
      clock,
      sweptCardIds: [...sweptCardIds],
    });
  }

  /** Record and emit a victory-point award (progressive path and derived awards). */
  vpAwarded(
    turn: number,
    side: 'player' | 'adversary',
    amount: number,
    playerVpTotal: number,
    adversaryVpTotal: number,
    source: TheRisingVpAwardedPayload['source'],
    clock: number,
  ): void {
    this.recorder?.recordVpAwarded(
      turn, side, amount, playerVpTotal, adversaryVpTotal, source, clock,
    );
    this.emitter?.emit('vp-awarded', {
      turn, side, amount, playerVpTotal, adversaryVpTotal, source, clock,
    });
  }

  /** Record and emit a clock advance (from → to, plus the step). */
  clockAdvanced(
    turn: number,
    previousYear: number,
    newYear: number,
    step: number,
  ): void {
    this.recorder?.recordClockAdvanced(turn, previousYear, newYear, step);
    this.emitter?.emit('clock-advanced', { turn, previousYear, newYear, step });
  }

  /**
   * Record and emit one progressive (`progressiveFaceOff` / `instantFaceOff`)
   * cascade: the transcript closure plus one `immediate-face-off`, the derived
   * `vp-awarded` and `both-card-vp` per step, and a `timeline-shift` when the
   * step shifted — in the same order the transcript records them, from the one
   * commit-time call site (never from the per-step presentation beats).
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
      readonly clock: number;
    },
  ): void {
    this.recorder?.recordImmediateResolution(turn, resolution, options);
    if (!this.emitter) return;

    let playerVpTotal = options.startingPlayerVp;
    let adversaryVpTotal = options.startingAdversaryVp;
    resolution.steps.forEach((step, cascadeStep) => {
      playerVpTotal += step.playerVp;
      adversaryVpTotal += step.adversaryVp;

      this.emitter?.emit('immediate-face-off', {
        turn,
        slotIndex: step.slotIndex,
        spiritId: step.playerId,
        adversaryId: step.adversaryId,
        spiritStrength: step.playerStrength,
        adversaryStrength: step.adversaryStrength,
        placementBonus: step.playerBonus,
        playerSupport: step.playerSupport,
        adversarySupport: step.adversarySupport,
        playerTotal: step.playerTotal,
        adversaryTotal: step.adversaryTotal,
        tie: step.tie,
        playerWon: step.winner === 'player',
        loser: step.loser,
        loserCardId: step.loserCardId,
        bothCardVp: step.bothCardVp,
        shifted: step.shifted,
        cascadeStep,
        direction: options.direction,
      });

      const amount = step.winner === 'player' ? step.playerVp : step.adversaryVp;
      if (amount > 0) {
        this.emitter?.emit('vp-awarded', {
          turn,
          side: step.winner,
          amount,
          playerVpTotal,
          adversaryVpTotal,
          source: step.bothCardVp ? 'slot-0-both-card' : 'immediate-face-off',
          clock: options.clock,
        });
      }

      if (step.bothCardVp) {
        this.emitter?.emit('both-card-vp', {
          turn,
          slotIndex: step.slotIndex,
          side: step.winner,
          winnerCardId: step.winner === 'player' ? step.playerId : step.adversaryId,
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

  /** Record and emit the end of the session (outcome + both VP totals + clock). */
  gameEnd(state: RisingState): void {
    this.recorder?.recordGameEnd(state);
    const { winner, tie } = evaluateConfirmedMatchOutcome(
      state.playerVp,
      state.adversaryVp,
    );
    const outcome = tie ? 'tie' : winner === 'player' ? 'won' : 'lost';
    this.emitter?.emit('game-end', {
      turn: state.turn,
      outcome,
      clock: state.clock,
      playerVp: state.playerVp,
      adversaryVp: state.adversaryVp,
    });
  }
}
