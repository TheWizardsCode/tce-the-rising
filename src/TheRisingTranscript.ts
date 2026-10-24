/**
 * 1916: The Rising — transcript recording.
 *
 * Extends the shared {@link TranscriptRecorderBase} with The Rising's event
 * vocabulary so a session can be replayed, debugged or validated headlessly.
 * Every significant action is recorded as a structured, JSON-serialisable
 * event (RISE-0MV75X0CS0059QL1 draw-or-play vocabulary):
 *
 *   - `draw` — a card was drawn from the spirit draw deck (free, no Memory
 *     spent in the confirmed loop);
 *   - `placement-attempted` — a shared-board play was attempted (legal or
 *     illegal, with the rejection reason when illegal);
 *   - `face-off` — one slot of an end-of-board resolution resolved
 *     (winner/loser, totals and VP deltas);
 *   - `board-swept` — the death sweep removed every board card dead before
 *     the clock;
 *   - `clock-advanced` — the Rising clock advanced to the latest winning
 *     death date;
 *   - `discard` — a hand card was discarded to its side's face-up discard
 *     pile (the escape hatch when no legal placement exists);
 *   - `adversary-played` — the adversary played its next card under the
 *     deterministic shared-board policy;
 *   - `vp-awarded` — victory points were awarded to the player or adversary;
 *   - `game-end` — the session ended (the clock reached 1916 or a draw deck
 *     ran out; most victory points wins).
 *
 * The retired resource vocabulary — `counter`, `wrong-play`,
 * `question-chosen` and `insight-awarded`, plus the conversation/Memory/
 * Insight snapshot fields — is gone with the redesign.
 *
 * The recorder is renderer-free and deterministic, so it can be exercised in
 * Node. When a {@link TranscriptStore} is attached the transcript is
 * auto-saved (via {@link autoSaveTranscript}) on every recorded key event.
 *
 * @module src/TheRisingTranscript
 */

import {
  TranscriptRecorderBase,
  autoSaveTranscript,
  type BaseTranscript,
  type TranscriptStore,
} from '@core-engine/transcript';
import type { BoardSlot, RisingState } from './TheRisingState';
import {
  evaluateConfirmedMatchOutcome,
  evaluateVpOutcome,
  type BoardFaceOffResolution,
  type RisingRaceOutcome,
} from './TheRisingRules';

/** The game-type identifier used for transcripts and save games. */
export const THERISING_GAME_TYPE = 'the-rising';

/**
 * The transcript format version.
 *
 * Bumped from `1` to `2` when the adversary vocabulary was added
 * (F5, RISE-0MV54DVX7006PDC1): the snapshot/result gained the adversary deck,
 * row, timeline and both victory-point totals, and the event union gained
 * `adversary-played`, `counter`, `wrong-play` and `vp-awarded`.
 *
 * Bumped from `2` to `3` when the session end migrated from the retired
 * timeline-completion / Insight-target outcome to the victory-point race
 * (F4, RISE-0MV5DTSJY0084R2F): `game-end` and the result now carry the race
 * `outcome` (`won`/`lost`/`tie`) and the legacy `reason` is gone.
 *
 * Bumped from `3` to `4` by the core-loop redesign (RISE-0MV75X0CS0059QL1):
 * the vocabulary gained `draw`, `face-off` and `board-swept`; the retired
 * `counter`/`wrong-play`/`question-chosen`/`insight-awarded` events and the
 * adversary response row are gone; the snapshot carries the shared board,
 * both hands and both decks; VP sources are `adversary-play` and `face-off`.
 *
 * The discard action (RISE-0MVLJDX0J0070QXV) adds the `discard` event to the
 * union **additively** — no bump (`4` stays), mirroring the state's additive
 * discard fields: the snapshot and result are unchanged, a transcript written
 * before the discard action simply contains no `discard` events, and the
 * event is appended only when a discard actually happens.
 */
export const THERISING_TRANSCRIPT_VERSION = 4;

/** The board snapshot captured before any action (the transcript's initial state). */
export interface RisingTranscriptSnapshot {
  /** The session seed. */
  readonly seed: number;
  /** The starting clock year. */
  readonly clock: number;
  /** Per-slot occupancy of the shared 5-slot board, both sides. */
  readonly board: readonly BoardSlot[];
  /** Player spirit ids in hand at session creation. */
  readonly playerHand: readonly string[];
  /** Player spirit ids still in the draw deck, in draw order (front drawn next). */
  readonly drawDeck: readonly string[];
  /** Adversary ids in hand at session creation. */
  readonly adversaryHand: readonly string[];
  /** Adversary ids still to be drawn, in deterministic gameplay order. */
  readonly adversaryDeck: readonly string[];
  /** Player victory points at the start of the session. */
  readonly playerVp: number;
  /** Adversary victory points at the start of the session. */
  readonly adversaryVp: number;
}

/** A card was drawn from the spirit draw deck (free in the confirmed loop). */
export interface RisingDrawEvent {
  readonly type: 'draw';
  readonly turn: number;
  readonly spiritId: string;
  readonly spiritName: string;
  readonly memoryCost: number;
  readonly memoryRemaining: number;
}

/** A shared-board play was attempted (legal or illegal). */
export interface RisingPlacementAttemptedEvent {
  readonly type: 'placement-attempted';
  readonly turn: number;
  readonly spiritId: string;
  readonly slotIndex: number;
  readonly legal: boolean;
  /** The rejection reason when the placement was illegal. */
  readonly reason?: string;
}

/** One slot of an end-of-board resolution resolved (winner/loser, VP deltas). */
export interface RisingFaceOffEvent {
  readonly type: 'face-off';
  readonly turn: number;
  readonly slotIndex: number;
  readonly spiritId: string;
  readonly adversaryId: string;
  readonly spiritStrength: number;
  readonly placementBonus: number;
  readonly playerTotal: number;
  readonly adversaryTotal: number;
  readonly playerWon: boolean;
  readonly loserRemoved: 'player' | 'adversary' | null;
  readonly playerVp: number;
  readonly adversaryVp: number;
  readonly direction: 'player-play' | 'adversary-play';
}

/** The death sweep removed every board card dead before the clock (AC3). */
export interface RisingBoardSweptEvent {
  readonly type: 'board-swept';
  readonly turn: number;
  /** The clock year the sweep was evaluated against. */
  readonly clock: number;
  /** The ids of every card removed by the sweep (both sides). */
  readonly sweptCardIds: readonly string[];
}

/** The Rising clock advanced to the latest winning death date. */
export interface RisingClockAdvancedEvent {
  readonly type: 'clock-advanced';
  readonly turn: number;
  readonly previousYear: number;
  readonly newYear: number;
  readonly step: number;
}

/** A hand card was discarded to its side's face-up discard pile (RISE-0MVLJDX0J0070QXV). */
export interface RisingDiscardEvent {
  readonly type: 'discard';
  readonly turn: number;
  /** Which side discarded: `player` or `adversary`. */
  readonly side: 'player' | 'adversary';
  /** The discarded spirit or adversary card id. */
  readonly cardId: string;
}

/** The adversary played its next card to a shared-board slot. */
export interface RisingAdversaryPlayedEvent {
  readonly type: 'adversary-played';
  readonly turn: number;
  readonly adversaryId: string;
  readonly adversaryName: string;
  readonly strength: number;
  /** Adversary victory points gained by the play itself. */
  readonly adversaryVpGained: number;
  /** The running adversary victory-point total after the play. */
  readonly adversaryVpTotal: number;
  /** How many adversary cards sit on the shared board after the play. */
  readonly adversaryTimelineSize: number;
  readonly clock: number;
}

/** The source of a victory-point award, for auditability. */
export type RisingVpSource = 'adversary-play' | 'face-off';

/** Victory points were awarded to one side. */
export interface RisingVpAwardedEvent {
  readonly type: 'vp-awarded';
  readonly turn: number;
  readonly side: 'player' | 'adversary';
  readonly amount: number;
  readonly playerVpTotal: number;
  readonly adversaryVpTotal: number;
  readonly source: RisingVpSource;
  readonly clock: number;
}

/** The session ended (the clock reached 1916 or a draw deck ran out). */
export interface RisingGameEndEvent {
  readonly type: 'game-end';
  readonly turn: number;
  /** The match outcome: `won`/`lost`/`tie` (a tie is a player win). */
  readonly outcome: RisingRaceOutcome;
  readonly clock: number;
  /** The player's final victory-point total. */
  readonly playerVp: number;
  /** The adversary's final victory-point total. */
  readonly adversaryVp: number;
}

/** Every event The Rising records. */
export type TheRisingTranscriptEvent =
  | RisingDrawEvent
  | RisingPlacementAttemptedEvent
  | RisingFaceOffEvent
  | RisingBoardSweptEvent
  | RisingClockAdvancedEvent
  | RisingDiscardEvent
  | RisingAdversaryPlayedEvent
  | RisingVpAwardedEvent
  | RisingGameEndEvent;

/** The final result recorded when the transcript is finalized. */
export interface RisingTranscriptResult {
  /** The match outcome (`won`/`lost`/`tie`, or `in-progress`). */
  readonly outcome: RisingRaceOutcome;
  readonly clock: number;
  readonly turn: number;
  /** Player cards on the shared board at the end. */
  readonly spiritsPlaced: number;
  /** The player's final victory-point total. */
  readonly playerVp: number;
  /** The adversary's final victory-point total. */
  readonly adversaryVp: number;
  /** Adversary cards on the shared board at the end. */
  readonly adversariesPlayed: number;
}

/** The Rising's concrete transcript shape. */
export interface TheRisingTranscript
  extends BaseTranscript<RisingTranscriptSnapshot, TheRisingTranscriptEvent, RisingTranscriptResult> {}

/** Snapshot the serialisable fields of a state for the transcript's initial board. */
export function snapshotRisingState(state: RisingState): RisingTranscriptSnapshot {
  return {
    seed: state.seed,
    clock: state.clock,
    board: state.board.map((slot) => ({
      player: slot.player,
      adversary: slot.adversary,
    })),
    playerHand: [...state.hand],
    drawDeck: [...state.drawDeck],
    adversaryHand: [...state.adversaryHand],
    adversaryDeck: [...state.adversaryDeck],
    playerVp: state.playerVp,
    adversaryVp: state.adversaryVp,
  };
}

/**
 * Records a The Rising session's events.
 *
 * The recorder owns a mutable transcript object (the base class's protected
 * field) and exposes typed `record*` helpers. Attach a {@link TranscriptStore}
 * with {@link attachAutoSave} to persist the transcript on every key event — a
 * discard, a completed turn (`clock-advanced`) and the finalized game end.
 *
 * The game end is resolved through the canonical match rules
 * ({@link evaluateConfirmedMatchOutcome}, gated by {@link evaluateVpOutcome}):
 * {@link recordGameEnd} and {@link buildResult} derive the match `outcome`
 * from the finalized state's victory-point totals and clock, so the transcript
 * can never disagree with the live state.
 */
export class TheRisingTranscriptRecorder extends TranscriptRecorderBase<TheRisingTranscript> {
  /** Event types that trigger an auto-save (the significant milestones). */
  private static readonly AUTO_SAVE_EVENT_TYPES: ReadonlySet<TheRisingTranscriptEvent['type']> =
    new Set<TheRisingTranscriptEvent['type']>(['clock-advanced', 'discard']);

  private store: TranscriptStore | null = null;
  private storeGameType: string = THERISING_GAME_TYPE;
  private autoSaveEnabled = true;

  constructor(initialState: RisingState) {
    super({
      version: THERISING_TRANSCRIPT_VERSION,
      gameType: THERISING_GAME_TYPE,
      startedAt: new Date().toISOString(),
      endedAt: '',
      initialState: snapshotRisingState(initialState),
      events: [],
      results: null,
    });
  }

  /**
   * Attach a {@link TranscriptStore} so the transcript is auto-saved on every
   * recorded key event (via {@link autoSaveTranscript}).
   *
   * Passing `null` detaches auto-save.
   */
  attachAutoSave(store: TranscriptStore | null, gameType: string = THERISING_GAME_TYPE): void {
    this.store = store;
    this.storeGameType = gameType;
  }

  /** Enable or disable auto-save without detaching the store. */
  setAutoSaveEnabled(enabled: boolean): void {
    this.autoSaveEnabled = enabled;
  }

  /** Append a raw event, auto-saving when it is a key milestone. */
  recordEvent(event: TheRisingTranscriptEvent): TheRisingTranscriptEvent {
    this.transcript.events.push(event);
    if (TheRisingTranscriptRecorder.AUTO_SAVE_EVENT_TYPES.has(event.type)) {
      this.persistIfEnabled();
    }
    return event;
  }

  /** Record that a card was drawn from the draw deck (free in the confirmed loop). */
  recordDraw(
    turn: number,
    spiritId: string,
    spiritName: string,
    memoryCost: number,
    memoryRemaining: number,
  ): RisingDrawEvent {
    return this.recordEvent({
      type: 'draw',
      turn,
      spiritId,
      spiritName,
      memoryCost,
      memoryRemaining,
    }) as RisingDrawEvent;
  }

  /**
   * Record one whole end-of-board resolution: one `face-off` event per slot and
   * the `board-swept` death-sweep event (AC3).
   *
   * @param turn        - The round the resolution belongs to.
   * @param resolution  - The pure per-slot face-off resolution.
   * @param clock       - The clock year after the resolution (the sweep bound).
   * @param sweptCardIds - The ids the death sweep removed (both sides).
   * @param direction   - Which play triggered the resolution.
   */
  recordBoardResolution(
    turn: number,
    resolution: BoardFaceOffResolution,
    clock: number,
    sweptCardIds: readonly string[],
    direction: 'player-play' | 'adversary-play' = 'player-play',
  ): void {
    for (const battle of resolution.faceOffs) {
      this.recordFaceOff(turn, {
        slotIndex: battle.slotIndex,
        spiritId: battle.playerId,
        adversaryId: battle.adversaryId,
        spiritStrength: battle.playerStrength,
        placementBonus: battle.playerBonus,
        playerTotal: battle.playerTotal,
        adversaryTotal: battle.adversaryTotal,
        playerWon: battle.winner === 'player',
        loserRemoved: battle.loser,
        playerVp: battle.playerVp,
        adversaryVp: battle.adversaryVp,
        direction,
      });
    }
    this.recordBoardSwept(turn, clock, sweptCardIds);
  }

  /** Record the death sweep of every board card dead before the clock. */
  recordBoardSwept(
    turn: number,
    clock: number,
    sweptCardIds: readonly string[],
  ): RisingBoardSweptEvent {
    return this.recordEvent({
      type: 'board-swept',
      turn,
      clock,
      sweptCardIds: [...sweptCardIds],
    }) as RisingBoardSweptEvent;
  }

  /** Record a timeline face-off and its outcome. */
  recordFaceOff(
    turn: number,
    faceOff: {
      readonly slotIndex: number;
      readonly spiritId: string;
      readonly adversaryId: string;
      readonly spiritStrength: number;
      readonly placementBonus: number;
      readonly playerTotal: number;
      readonly adversaryTotal: number;
      readonly playerWon: boolean;
      readonly loserRemoved: 'player' | 'adversary' | null;
      readonly playerVp: number;
      readonly adversaryVp: number;
      readonly direction: 'player-play' | 'adversary-play';
    },
  ): RisingFaceOffEvent {
    return this.recordEvent({
      type: 'face-off',
      turn,
      ...faceOff,
    }) as RisingFaceOffEvent;
  }

  /** Record a placement attempt (legal or illegal). */
  recordPlacementAttempted(
    turn: number,
    spiritId: string,
    slotIndex: number,
    legal: boolean,
    reason?: string,
  ): RisingPlacementAttemptedEvent {
    const event: RisingPlacementAttemptedEvent = {
      type: 'placement-attempted',
      turn,
      spiritId,
      slotIndex,
      legal,
      ...(reason ? { reason } : {}),
    };
    return this.recordEvent(event) as RisingPlacementAttemptedEvent;
  }

  /** Record a clock advance. */
  recordClockAdvanced(
    turn: number,
    previousYear: number,
    newYear: number,
    step: number,
  ): RisingClockAdvancedEvent {
    return this.recordEvent({
      type: 'clock-advanced',
      turn,
      previousYear,
      newYear,
      step,
    }) as RisingClockAdvancedEvent;
  }

  /** Record a discard of one hand card to its side's face-up discard pile. */
  recordDiscard(
    turn: number,
    side: 'player' | 'adversary',
    cardId: string,
  ): RisingDiscardEvent {
    return this.recordEvent({
      type: 'discard',
      turn,
      side,
      cardId,
    }) as RisingDiscardEvent;
  }

  /** Record that the adversary played its next card to a shared-board slot. */
  recordAdversaryPlayed(
    turn: number,
    adversaryId: string,
    adversaryName: string,
    strength: number,
    adversaryVpGained: number,
    adversaryVpTotal: number,
    adversaryTimelineSize: number,
    clock: number,
  ): RisingAdversaryPlayedEvent {
    return this.recordEvent({
      type: 'adversary-played',
      turn,
      adversaryId,
      adversaryName,
      strength,
      adversaryVpGained,
      adversaryVpTotal,
      adversaryTimelineSize,
      clock,
    }) as RisingAdversaryPlayedEvent;
  }

  /** Record a victory-point award to one side of the race. */
  recordVpAwarded(
    turn: number,
    side: 'player' | 'adversary',
    amount: number,
    playerVpTotal: number,
    adversaryVpTotal: number,
    source: RisingVpSource,
    clock: number,
  ): RisingVpAwardedEvent {
    return this.recordEvent({
      type: 'vp-awarded',
      turn,
      side,
      amount,
      playerVpTotal,
      adversaryVpTotal,
      source,
      clock,
    }) as RisingVpAwardedEvent;
  }

  /** Record the session's end (the clock reached 1916 or a draw deck ran out). */
  recordGameEnd(state: RisingState): RisingGameEndEvent {
    return this.recordEvent({
      type: 'game-end',
      turn: state.turn,
      outcome: this.matchOutcome(state),
      clock: state.clock,
      playerVp: state.playerVp,
      adversaryVp: state.adversaryVp,
    }) as RisingGameEndEvent;
  }

  /**
   * Finalize the transcript: stamp the end time and record the result.
   *
   * Auto-saves one last time so the finalized transcript is persisted.
   */
  finalize(result: RisingTranscriptResult): TheRisingTranscript {
    this.transcript.endedAt = new Date().toISOString();
    this.transcript.results = result;
    this.persistIfEnabled();
    return this.getTranscript();
  }

  /** Build the finalized result record for a state via the match outcome. */
  buildResult(state: RisingState): RisingTranscriptResult {
    const playerCards = state.board.filter((slot) => slot.player !== null).length;
    const adversaryCards = state.board.filter((slot) => slot.adversary !== null).length;
    return {
      outcome: this.matchOutcome(state),
      clock: state.clock,
      turn: state.turn,
      spiritsPlaced: playerCards,
      playerVp: state.playerVp,
      adversaryVp: state.adversaryVp,
      adversariesPlayed: adversaryCards,
    };
  }

  /**
   * Resolve the state's match outcome.
   *
   * A match ends when the clock reaches 1916 **or** a draw deck runs out
   * (confirmed loop, no re-shuffle). While it is still running the outcome is
   * `in-progress`; once over, the side with the most victory points wins and a
   * tie is a player win — derived from the canonical
   * {@link evaluateConfirmedMatchOutcome} / {@link evaluateVpOutcome} rules so
   * the transcript can never disagree with the live state.
   */
  private matchOutcome(state: RisingState): RisingRaceOutcome {
    if (!state.gameOver && !evaluateVpOutcome(
      { playerVp: state.playerVp, adversaryVp: state.adversaryVp },
      state.clock,
    ).expired) {
      return 'in-progress';
    }
    const confirmed = evaluateConfirmedMatchOutcome(state.playerVp, state.adversaryVp);
    if (confirmed.tie) {
      return 'tie';
    }
    return confirmed.winner === 'player' ? 'won' : 'lost';
  }

  private persistIfEnabled(): void {
    if (!this.autoSaveEnabled || !this.store) return;
    autoSaveTranscript(this.store, this.storeGameType, this.getTranscript());
  }
}
