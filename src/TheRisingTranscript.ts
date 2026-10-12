/**
 * 1916: The Rising — transcript recording.
 *
 * Extends the shared {@link TranscriptRecorderBase} with The Rising's event
 * vocabulary so a session can be replayed, debugged or validated headlessly.
 * Every significant action is recorded as a structured, JSON-serialisable
 * event:
 *
 *   - `spirit-met` — a Spirit Row card was met (Memory spent);
 *   - `question-chosen` — a conversation question / testimony was chosen;
 *   - `placement-attempted` — a timeline placement was attempted (legal or
 *     illegal, with the rejection reason when illegal);
 *   - `insight-awarded` — Insight was awarded for a placement;
 *   - `clock-advanced` — the Rising clock advanced one decade-band;
 *   - `adversary-played` — the adversary played its next card to its timeline;
 *   - `counter` — the player correctly countered an adversary with a spirit;
 *   - `wrong-play` — the player played a non-overlapping spirit (discarded);
 *   - `vp-awarded` — victory points were awarded to the player or adversary;
 *   - `game-end` — the session ended on the victory-point race.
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
import {
  evaluateVpOutcome,
  type CounterMatchKind,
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
 */
export const THERISING_TRANSCRIPT_VERSION = 3;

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
  /** Adversary ids still to be drawn, in deterministic gameplay order. */
  readonly adversaryDeck: readonly string[];
  /** Adversary ids currently on the table awaiting the player's response. */
  readonly adversaryRow: readonly string[];
  /** Adversary ids already played to the adversary's own timeline. */
  readonly adversaryTimeline: readonly string[];
  /** The adversary awaiting the player's response, if any. */
  readonly activeAdversaryId: string | null;
  /** Player victory points at the start of the session. */
  readonly playerVp: number;
  /** Adversary victory points at the start of the session. */
  readonly adversaryVp: number;
}

/** A spirit was met from the Spirit Row. */
export interface RisingSpiritMetEvent {
  readonly type: 'spirit-met';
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

/** The player correctly countered an adversary with a spirit. */
export interface RisingCounterEvent {
  readonly type: 'counter';
  readonly turn: number;
  readonly spiritId: string;
  readonly spiritName: string;
  readonly adversaryId: string;
  /** `exact-pair` for the canonical pairing, `overlap` for a non-pair overlap. */
  readonly matchKind: Extract<CounterMatchKind, 'exact-pair' | 'overlap'>;
  readonly strength: number;
  /** The pair bonus included in {@link playerVpAwarded}, or `0`. */
  readonly pairBonus: number;
  readonly playerVpAwarded: number;
  readonly playerVpTotal: number;
  readonly clock: number;
}

/** The player played a spirit with no date overlap: a wrong play. */
export interface RisingWrongPlayEvent {
  readonly type: 'wrong-play';
  readonly turn: number;
  readonly spiritId: string;
  readonly spiritName: string;
  readonly adversaryId: string;
  readonly strength: number;
  readonly adversaryVpAwarded: number;
  readonly adversaryVpTotal: number;
  /** The wrong play always discards the spirit to the Clouded pile. */
  readonly discardedToClouded: true;
  readonly clock: number;
}

/** The source of a victory-point award, for auditability. */
export type RisingVpSource =
  | 'adversary-play'
  | 'counter'
  | 'wrong-play';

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
  | RisingSpiritMetEvent
  | RisingQuestionChosenEvent
  | RisingPlacementAttemptedEvent
  | RisingInsightAwardedEvent
  | RisingClockAdvancedEvent
  | RisingAdversaryPlayedEvent
  | RisingCounterEvent
  | RisingWrongPlayEvent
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
    memory: state.memory,
    maxMemory: state.maxMemory,
    insightTarget: state.insightTarget,
    clock: state.clock,
    targetSpiritIds: [...state.targetSpiritIds],
    adversaryDeck: [...state.adversaryDeck],
    adversaryRow: [...state.adversaryRow],
    adversaryTimeline: [...state.adversaryTimeline],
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

  /** Record that a spirit was met (Memory spent). */
  recordSpiritMet(
    turn: number,
    spiritId: string,
    spiritName: string,
    memoryCost: number,
    memoryRemaining: number,
  ): RisingSpiritMetEvent {
    return this.recordEvent({
      type: 'spirit-met',
      turn,
      spiritId,
      spiritName,
      memoryCost,
      memoryRemaining,
    }) as RisingSpiritMetEvent;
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

  /** Record that the player correctly countered an adversary with a spirit. */
  recordCounter(
    turn: number,
    spiritId: string,
    spiritName: string,
    adversaryId: string,
    matchKind: Extract<CounterMatchKind, 'exact-pair' | 'overlap'>,
    strength: number,
    pairBonus: number,
    playerVpAwarded: number,
    playerVpTotal: number,
    clock: number,
  ): RisingCounterEvent {
    return this.recordEvent({
      type: 'counter',
      turn,
      spiritId,
      spiritName,
      adversaryId,
      matchKind,
      strength,
      pairBonus,
      playerVpAwarded,
      playerVpTotal,
      clock,
    }) as RisingCounterEvent;
  }

  /** Record that the player played a spirit with no date overlap (discarded). */
  recordWrongPlay(
    turn: number,
    spiritId: string,
    spiritName: string,
    adversaryId: string,
    strength: number,
    adversaryVpAwarded: number,
    adversaryVpTotal: number,
    clock: number,
  ): RisingWrongPlayEvent {
    return this.recordEvent({
      type: 'wrong-play',
      turn,
      spiritId,
      spiritName,
      adversaryId,
      strength,
      adversaryVpAwarded,
      adversaryVpTotal,
      discardedToClouded: true,
      clock,
    }) as RisingWrongPlayEvent;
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
      insight: state.insight,
      insightTarget: state.insightTarget,
      memory: state.memory,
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
    return {
      outcome: this.raceOutcome(state),
      insight: state.insight,
      insightTarget: state.insightTarget,
      memory: state.memory,
      clock: state.clock,
      turn: state.turn,
      spiritsPlaced: state.timeline.length,
      spiritsTargeted: state.targetSpiritIds.length,
      playerVp: state.playerVp,
      adversaryVp: state.adversaryVp,
      adversariesPlayed: state.adversaryTimeline.length,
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
