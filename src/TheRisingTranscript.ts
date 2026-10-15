/**
 * 1916: The Rising — transcript recording.
 *
 * Extends the shared {@link TranscriptRecorderBase} with The Rising's event
 * vocabulary so a session can be replayed, debugged or validated headlessly.
 * Every significant action is recorded as a structured, JSON-serialisable
 * event (RISE-0MV75X0CS0059QL1 draw-or-play vocabulary):
 *
 *   - `draw` — a card was drawn from the spirit draw deck (Memory spent);
 *   - `question-chosen` — a conversation question / testimony was chosen;
 *   - `placement-attempted` — a timeline play was attempted (legal or
 *     illegal, with the rejection reason when illegal);
 *   - `insight-awarded` — Insight was awarded for a placement;
 *   - `face-off` — a timeline face-off resolved (winner/loser, VP deltas);
 *   - `clock-advanced` — the Rising clock advanced one decade-band;
 *   - `adversary-played` — the adversary played its next card to its canonical
 *     slot (its own-play victory points included);
 *   - `vp-awarded` — victory points were awarded to the player or adversary;
 *   - `game-end` — the session ended on the victory-point race.
 *
 * The retired counter/decline vocabulary (`counter`, `wrong-play`) and the
 * adversary response row are gone with the redesign.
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
import type { Difficulty, RisingState } from './TheRisingState';
import { evaluateVpOutcome, type RisingRaceOutcome } from './TheRisingRules';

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
 * the vocabulary gained `draw` and `face-off`; the retired `counter`/
 * `wrong-play` events and the adversary response row are gone; the snapshot
 * carries the spirit draw deck and hand; VP sources are `adversary-play` and
 * `face-off`.
 */
export const THERISING_TRANSCRIPT_VERSION = 4;

/** The board snapshot captured before any action (the transcript's initial state). */
export interface RisingTranscriptSnapshot {
  /** The session seed. */
  readonly seed: number;
  /** The chosen difficulty preset. */
  readonly difficulty: Difficulty;
  /** Starting Memory. */
  readonly memory: number;
  /** Starting (and maximum) Memory. */
  readonly maxMemory: number;
  /** Insight required to win. */
  readonly insightTarget: number;
  /** The starting clock year. */
  readonly clock: number;
  /** Spirit ids required to complete the timeline. */
  readonly targetSpiritIds: readonly string[];
  /** Spirit ids still in the draw deck, in draw order (front drawn next). */
  readonly drawDeck: readonly string[];
  /** Spirit ids in the starting hand at session creation. */
  readonly startingHand: readonly string[];
  /** Adversary ids still to be drawn, in deterministic gameplay order. */
  readonly adversaryDeck: readonly string[];
  /** Adversary ids already played to the adversary's own timeline. */
  readonly adversaryTimeline: readonly string[];
  /** The adversary awaiting the player's next round, if any. */
  readonly activeAdversaryId: string | null;
  /** Player victory points at the start of the session. */
  readonly playerVp: number;
  /** Adversary victory points at the start of the session. */
  readonly adversaryVp: number;
}

/** A card was drawn from the spirit draw deck (Memory spent). */
export interface RisingDrawEvent {
  readonly type: 'draw';
  readonly turn: number;
  readonly spiritId: string;
  readonly spiritName: string;
  readonly memoryCost: number;
  readonly memoryRemaining: number;
}

/** A conversation question (testimony) was chosen. */
export interface RisingQuestionChosenEvent {
  readonly type: 'question-chosen';
  readonly turn: number;
  readonly spiritId: string;
  readonly optionIndex: number;
  readonly testimonyIndex: number;
  readonly question: string;
  readonly insightAwarded: number;
}

/** A timeline placement was attempted. */
export interface RisingPlacementAttemptedEvent {
  readonly type: 'placement-attempted';
  readonly turn: number;
  readonly spiritId: string;
  readonly slotIndex: number;
  readonly legal: boolean;
  /** The rejection reason when the placement was illegal. */
  readonly reason?: string;
}

/** Insight was awarded for a placement. */
export interface RisingInsightAwardedEvent {
  readonly type: 'insight-awarded';
  readonly turn: number;
  readonly spiritId: string;
  readonly base: number;
  readonly eraBonus: number;
  readonly total: number;
  /** The running Insight total after the award. */
  readonly insightTotal: number;
  readonly completedEraId: string | null;
}

/** A timeline face-off resolved between a player card and an adversary card. */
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

/** The Rising clock advanced one decade-band. */
export interface RisingClockAdvancedEvent {
  readonly type: 'clock-advanced';
  readonly turn: number;
  readonly previousYear: number;
  readonly newYear: number;
  readonly step: number;
}

/** The adversary played its next card to its own timeline. */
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
  /** How many adversaries are on the adversary timeline after the play. */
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

/** The session ended on the victory-point race. */
export interface RisingGameEndEvent {
  readonly type: 'game-end';
  readonly turn: number;
  /** The race outcome: `won`/`lost`/`tie` (a tie is a player win). */
  readonly outcome: RisingRaceOutcome;
  readonly insight: number;
  readonly insightTarget: number;
  readonly memory: number;
  readonly clock: number;
  /** The player's final victory-point total. */
  readonly playerVp: number;
  /** The adversary's final victory-point total. */
  readonly adversaryVp: number;
}

/** Every event The Rising records. */
export type TheRisingTranscriptEvent =
  | RisingDrawEvent
  | RisingQuestionChosenEvent
  | RisingPlacementAttemptedEvent
  | RisingInsightAwardedEvent
  | RisingFaceOffEvent
  | RisingClockAdvancedEvent
  | RisingAdversaryPlayedEvent
  | RisingVpAwardedEvent
  | RisingGameEndEvent;

/** The final result recorded when the transcript is finalized. */
export interface RisingTranscriptResult {
  /** The victory-point race outcome (`won`/`lost`/`tie`, or `in-progress`). */
  readonly outcome: RisingRaceOutcome;
  readonly insight: number;
  readonly insightTarget: number;
  readonly memory: number;
  readonly clock: number;
  readonly turn: number;
  readonly spiritsPlaced: number;
  readonly spiritsTargeted: number;
  /** The player's final victory-point total. */
  readonly playerVp: number;
  /** The adversary's final victory-point total. */
  readonly adversaryVp: number;
  /** How many adversaries reached the adversary timeline. */
  readonly adversariesPlayed: number;
}

/** The Rising's concrete transcript shape. */
export interface TheRisingTranscript
  extends BaseTranscript<RisingTranscriptSnapshot, TheRisingTranscriptEvent, RisingTranscriptResult> {}

/** Snapshot the serialisable fields of a state for the transcript's initial board. */
export function snapshotRisingState(state: RisingState): RisingTranscriptSnapshot {
  return {
    seed: state.seed,
    difficulty: state.difficulty,
    // Retired with the Memory/Insight economy (AC2): neutralised to keep the
    // transcript vocabulary stable until F10 reworks it.
    memory: 0,
    maxMemory: 0,
    insightTarget: 0,
    clock: state.clock,
    targetSpiritIds: [],
    drawDeck: [...state.drawDeck],
    startingHand: [...state.hand],
    adversaryDeck: [...state.adversaryDeck],
    adversaryTimeline: state.board
      .map((slot) => slot.adversary?.adversaryId)
      .filter((id): id is string => id !== undefined),
    activeAdversaryId: state.activeAdversaryId,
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
 * completed turn (`clock-advanced`) and the finalized game end.
 *
 * The game end is resolved through the canonical victory-point race evaluator
 * ({@link evaluateVpOutcome}): {@link recordGameEnd} and {@link buildResult}
 * derive the race `outcome` from the finalized state's victory-point totals and
 * clock, so the transcript can never disagree with the live state.
 */
export class TheRisingTranscriptRecorder extends TranscriptRecorderBase<TheRisingTranscript> {
  /** Event types that trigger an auto-save (the significant milestones). */
  private static readonly AUTO_SAVE_EVENT_TYPES: ReadonlySet<TheRisingTranscriptEvent['type']> =
    new Set<TheRisingTranscriptEvent['type']>(['clock-advanced']);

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

  /** Record that a card was drawn from the draw deck (Memory spent). */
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

  /** Record that a conversation question / testimony was chosen. */
  recordQuestionChosen(
    turn: number,
    spiritId: string,
    optionIndex: number,
    testimonyIndex: number,
    question: string,
    insightAwarded: number,
  ): RisingQuestionChosenEvent {
    return this.recordEvent({
      type: 'question-chosen',
      turn,
      spiritId,
      optionIndex,
      testimonyIndex,
      question,
      insightAwarded,
    }) as RisingQuestionChosenEvent;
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

  /** Record an Insight award for a placement. */
  recordInsightAwarded(
    turn: number,
    spiritId: string,
    base: number,
    eraBonus: number,
    total: number,
    insightTotal: number,
    completedEraId: string | null,
  ): RisingInsightAwardedEvent {
    return this.recordEvent({
      type: 'insight-awarded',
      turn,
      spiritId,
      base,
      eraBonus,
      total,
      insightTotal,
      completedEraId,
    }) as RisingInsightAwardedEvent;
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

  /** Record that the adversary played its next card to its timeline. */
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

  /** Record the session's end on the victory-point race. */
  recordGameEnd(state: RisingState): RisingGameEndEvent {
    return this.recordEvent({
      type: 'game-end',
      turn: state.turn,
      outcome: this.raceOutcome(state),
      // Retired with the Memory/Insight economy (AC2).
      insight: 0,
      insightTarget: 0,
      memory: 0,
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

  /** Build the finalized result record for a state via the victory-point race. */
  buildResult(state: RisingState): RisingTranscriptResult {
    const playerCards = state.board.filter((slot) => slot.player !== null).length;
    const adversaryCards = state.board.filter((slot) => slot.adversary !== null).length;
    return {
      outcome: this.raceOutcome(state),
      // Retired with the Memory/Insight economy (AC2).
      insight: 0,
      insightTarget: 0,
      memory: 0,
      clock: state.clock,
      turn: state.turn,
      spiritsPlaced: playerCards,
      spiritsTargeted: 0,
      playerVp: state.playerVp,
      adversaryVp: state.adversaryVp,
      adversariesPlayed: adversaryCards,
    };
  }

  /**
   * Resolve the state's victory-point race outcome through the canonical
   * {@link evaluateVpOutcome} evaluator (a tie is a player win).
   */
  private raceOutcome(state: RisingState): RisingRaceOutcome {
    return evaluateVpOutcome(
      { playerVp: state.playerVp, adversaryVp: state.adversaryVp },
      state.clock,
    ).outcome;
  }

  private persistIfEnabled(): void {
    if (!this.autoSaveEnabled || !this.store) return;
    autoSaveTranscript(this.store, this.storeGameType, this.getTranscript());
  }
}
