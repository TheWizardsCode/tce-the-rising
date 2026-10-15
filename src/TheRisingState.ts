/**
 * 1916: The Rising — pure game state and phase state machine.
 *
 * This module is deliberately renderer-free. It defines the serialisable
 * {@link RisingState} record, the deterministic {@link RisingPhase} state
 * machine, and the pure timeline helpers the rules layer composes.
 *
 * Core loop (draw-or-play, RISE-0MV75X0CS0059QL1):
 *
 *   The Spirit Row market is retired. Each session deals a **starting hand of
 *   three** from a shuffled spirit **draw deck**, and each turn is a single
 *   decision:
 *     `idle` → `draw` → `meeting` → `conversing` → `idle`   (card → hand)
 *     `idle` → `place-spirit` → `resolved` → `idle`         (hand card → timeline)
 *
 *   Conflict with the adversary is positional: when a card is placed at the
 *   same timeline position as an opposing card, the two face off by strength
 *   (see {@link ./TheRisingRules}). The adversary still plays one card per
 *   round to a deterministic (canonical) slot:
 *     `idle` → `adversary-turn` → `idle`
 *
 * Transitions are driven by {@link RisingEvent}s through the pure
 * {@link transition} reducer. Invalid transitions are rejected with a
 * structured {@link LegalityResult} and leave the state untouched.
 *
 * @module TheRisingState
 */

import { shuffleArray } from '@card-system';
import { createSeededRng } from '@core-engine/SeededRng';
import {
  ADVERSARIES,
  ROSTER,
  seedToNumber,
  type AdversaryDeck,
  type Roster,
  type Seed,
} from './TheRisingContent';
import type { LegalityResult } from '@rule-engine';
import { illegalAction, legalAction } from '@rule-engine';

/**
 * Version tag persisted alongside a serialised state.
 *
 * Bumped from `2` to `3` by the core-loop redesign (RISE-0MV75X0CS0059QL1):
 * the Spirit Row market (`spiritRow`) and the adversary response row
 * (`adversaryRow`) are retired, replaced by a spirit **draw deck** plus a
 * dealt **starting hand of three**, and face-off state (`lastFaceOff`).
 * Legacy `2` payloads are a clean break — there is no migration hook — and
 * fail the structural guard rather than loading silently.
 */
export const RISING_STATE_VERSION = 3;

/** The phase of a single turn. */
export type RisingPhase =
  | 'idle'
  | 'meeting'
  | 'conversing'
  | 'placing'
  | 'resolved'
  | 'adversary-turn';

/** All phases. The draw runs `meeting` → `conversing`; a play runs directly
 * to `resolved`; the adversary turn is the standalone `adversary-turn` phase. */
export const RISING_PHASES: readonly RisingPhase[] = [
  'idle',
  'meeting',
  'conversing',
  'placing',
  'resolved',
  'adversary-turn',
];

/** Type guard for {@link RisingPhase}. */
export function isRisingPhase(value: unknown): value is RisingPhase {
  return typeof value === 'string' && (RISING_PHASES as readonly string[]).includes(value);
}

/** Difficulty presets. */
export type Difficulty = 'easy' | 'normal' | 'hard';

/** The initial state values a difficulty preset controls. */
export interface DifficultySettings {
  /** Starting (and maximum) Memory. */
  readonly maxMemory: number;
  /** Insight required to win once the timeline is complete. */
  readonly insightTarget: number;
}

/**
 * Difficulty presets.
 *
 * The clock step (how many years the Rising clock advances per round) is owned
 * by the clock module; these presets cover the state-level values only.
 */
export const DIFFICULTY_SETTINGS: Readonly<Record<Difficulty, DifficultySettings>> = {
  easy: { maxMemory: 12, insightTarget: 30 },
  normal: { maxMemory: 10, insightTarget: 45 },
  hard: { maxMemory: 8, insightTarget: 60 },
};

/** Type guard for {@link Difficulty}. */
export function isDifficulty(value: unknown): value is Difficulty {
  return value === 'easy' || value === 'normal' || value === 'hard';
}

/** Every difficulty preset, easiest first. */
export const THERISING_DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'];

/** The default difficulty when none is selected. */
export const THERISING_DEFAULT_DIFFICULTY: Difficulty = 'normal';

/**
 * Coerce an arbitrary value to a difficulty preset, falling back when it is
 * not one of the known presets.
 */
export function resolveDifficulty(
  value: unknown,
  fallback: Difficulty = THERISING_DEFAULT_DIFFICULTY,
): Difficulty {
  return isDifficulty(value) ? value : fallback;
}

/** The year the Rising clock starts at. */
export const RISING_START_YEAR = 1169;

/** The year the Rising clock reaches its final chapter (the Easter Rising). */
export const RISING_FINAL_YEAR = 1916;

/** The number of cards dealt into the starting hand at session creation. */
export const STARTING_HAND_SIZE = 3;

/**
 * The number of slots on the **confirmed** shared board
 * (RISE-0MV75X0CS0059QL1): each slot holds at most one card per side, so a full
 * board carries ten cards.
 */
export const BOARD_SLOT_COUNT = 5;

/**
 * The maximum number of cards a side may hold in the confirmed core loop; a
 * side at the cap must **place** a card before it may draw again.
 */
export const HAND_CAP = 5;

/** A spirit card placed on the timeline. */
export interface SpiritPlacement {
  /** The spirit's stable id. */
  readonly spiritId: string;
  /** The spirit's era chapter id. */
  readonly eraId: string;
  /** The spirit's `dateRange.from` (informational). */
  readonly year: number;
  /** The timeline slot the card occupies (free placement position, `0`-based). */
  readonly slotIndex: number;
}

/** An adversary card placed on the adversary's own timeline. */
export interface AdversaryPlacement {
  /** The adversary's stable id. */
  readonly adversaryId: string;
  /** The adversary's era chapter id. */
  readonly eraId: string;
  /** The deterministic (canonical) slot the adversary plays to. */
  readonly slotIndex: number;
}

/**
 * A resolved timeline face-off: the two battling cards and their outcome.
 *
 * Written to {@link RisingState.lastFaceOff} whenever a face-off resolves so
 * the scene can animate the winner/loser and the VP pop, and so checkpoints
 * restore the most recent battle exactly.
 */
export interface FaceOffRecord {
  /** The timeline slot the battle took place at. */
  readonly slotIndex: number;
  /** The player's spirit id. */
  readonly spiritId: string;
  /** The adversary id. */
  readonly adversaryId: string;
  /** The player's base strength (before the placement bonus). */
  readonly spiritStrength: number;
  /** The placement bonus applied to the player's strength (+2/+1/+0). */
  readonly placementBonus: number;
  /** The player's total strength (strength + bonus). */
  readonly playerTotal: number;
  /** The adversary's total strength. */
  readonly adversaryTotal: number;
  /** Whether the player won the battle (a tie is a player win). */
  readonly playerWon: boolean;
  /** Which side's card was removed from the timeline (`null` on a draw with no removal). */
  readonly loserRemoved: 'player' | 'adversary' | null;
  /** The victory points the player gained from the winner's scoring rule. */
  readonly playerVp: number;
  /** The victory points the adversary gained from the winner's scoring rule. */
  readonly adversaryVp: number;
  /** Which play triggered the face-off. */
  readonly direction: 'player-play' | 'adversary-play';
}

/** The complete, serialisable game state. */
export interface RisingState {
  /** Serialisation version. */
  readonly version: number;
  /** The current turn phase. */
  readonly phase: RisingPhase;
  /** Deterministic seed the session was created with (as an integer). */
  readonly seed: number;
  /** The chosen difficulty preset. */
  readonly difficulty: Difficulty;
  /** Remaining Memory. */
  readonly memory: number;
  /** Starting Memory (the cap). */
  readonly maxMemory: number;
  /** Accumulated Insight. */
  readonly insight: number;
  /** Insight required to win once the timeline is complete. */
  readonly insightTarget: number;
  /** The Rising clock, as a year. */
  readonly clock: number;
  /** Completed rounds so far. */
  readonly turn: number;
  /** Spirit ids still in the draw deck (front is drawn next). */
  readonly drawDeck: readonly string[];
  /** Spirit ids currently held in hand (the starting hand plus drawn cards). */
  readonly hand: readonly string[];
  /** Placed spirits, ordered by slot. */
  readonly timeline: readonly SpiritPlacement[];
  /** Ids of every placed spirit (kept alongside {@link timeline}). */
  readonly placedSpiritIds: readonly string[];
  /** Spirit ids that must be placed to complete the timeline. */
  readonly targetSpiritIds: readonly string[];
  /** Spirit ids sent to the Clouded recovery area. */
  readonly cloudedSpiritIds: readonly string[];
  /** The spirit currently being met / conversed with, if any. */
  readonly activeSpiritId: string | null;
  /** The testimony chosen this turn, if any. */
  readonly activeTestimonyIndex: number | null;
  /** The spirit placed most recently (for resolved-phase feedback), if any. */
  readonly lastPlacedSpiritId: string | null;
  /** The most recently resolved timeline face-off, if any. */
  readonly lastFaceOff: FaceOffRecord | null;
  /** Adversary ids still to be drawn, in deterministic gameplay order (front is next). */
  readonly adversaryDeck: readonly string[];
  /** Adversary placements on the adversary's own timeline, oldest first. */
  readonly adversaryTimeline: readonly AdversaryPlacement[];
  /** The adversary that played this round, if any. */
  readonly activeAdversaryId: string | null;
  /** Player victory points accrued from winning face-offs. */
  readonly playerVp: number;
  /** Adversary victory points accrued from its own plays and won face-offs. */
  readonly adversaryVp: number;
}

/** Options for {@link createInitialState}. */
export interface CreateInitialStateOptions {
  /** Session seed (integer or string). Defaults to `0`. */
  readonly seed?: Seed;
  /** Difficulty preset. Defaults to `normal`. */
  readonly difficulty?: Difficulty;
  /** Override the starting Memory (defaults to the preset's `maxMemory`). */
  readonly memory?: number;
  /** Override the Insight target (defaults to the preset's `insightTarget`). */
  readonly insightTarget?: number;
  /** Override the starting clock year (defaults to {@link RISING_START_YEAR}). */
  readonly clock?: number;
  /** Explicit spirit draw deck order (defaults to the seeded roster shuffle). */
  readonly drawDeck?: readonly string[];
  /** Explicit starting hand (defaults to the first {@link STARTING_HAND_SIZE} of the deck). */
  readonly startingHand?: readonly string[];
  /** Spirit ids required to complete the timeline (defaults to every roster spirit). */
  readonly targetSpiritIds?: readonly string[];
  /** The roster to derive defaults from (defaults to {@link ROSTER}). */
  readonly roster?: Roster;
  /** Adversary deck to shuffle into gameplay order (defaults to {@link ADVERSARIES}). */
  readonly adversaries?: AdversaryDeck;
  /** Explicit adversary gameplay order, overriding the seeded shuffle (for tests). */
  readonly adversaryDeck?: readonly string[];
}

/**
 * Create a fresh, serialisable game state.
 *
 * The returned state is always in the `idle` phase with a **starting hand of
 * three** dealt from a freshly shuffled spirit draw deck. The win target
 * defaults to the full roster. An explicit `drawDeck`/`startingHand` override
 * the seeded shuffle for deterministic tests.
 */
export function createInitialState(options: CreateInitialStateOptions = {}): RisingState {
  const difficulty = options.difficulty ?? 'normal';
  const settings = DIFFICULTY_SETTINGS[difficulty];
  const roster = options.roster ?? ROSTER;
  const allSpiritIds = roster.spirits.map((spirit) => spirit.id);
  const deck =
    options.drawDeck !== undefined ? [...options.drawDeck] : createSpiritDrawDeck(options.seed ?? 0, roster);
  // An explicit draw deck is authoritative: the starting hand is dealt from it
  // only when no explicit hand is supplied and the deck itself was derived
  // from the roster shuffle (so tests can supply a bare deck for drawing).
  const startingHand =
    options.startingHand !== undefined
      ? [...options.startingHand]
      : options.drawDeck !== undefined
        ? []
        : deck.slice(0, STARTING_HAND_SIZE);
  const remainingDeck = deck.slice(startingHand.length);

  return {
    version: RISING_STATE_VERSION,
    phase: 'idle',
    seed: seedToNumber(options.seed ?? 0),
    difficulty,
    memory: options.memory ?? settings.maxMemory,
    maxMemory: settings.maxMemory,
    insight: 0,
    insightTarget: options.insightTarget ?? settings.insightTarget,
    clock: options.clock ?? RISING_START_YEAR,
    turn: 0,
    drawDeck: remainingDeck,
    hand: [...startingHand],
    timeline: [],
    placedSpiritIds: [],
    targetSpiritIds:
      options.targetSpiritIds !== undefined ? [...options.targetSpiritIds] : [...allSpiritIds],
    cloudedSpiritIds: [],
    activeSpiritId: null,
    activeTestimonyIndex: null,
    lastPlacedSpiritId: null,
    lastFaceOff: null,
    adversaryDeck:
      options.adversaryDeck !== undefined
        ? [...options.adversaryDeck]
        : createAdversaryDeck(options.seed ?? 0, options.adversaries ?? ADVERSARIES),
    adversaryTimeline: [],
    activeAdversaryId: null,
    playerVp: 0,
    adversaryVp: 0,
  };
}

/**
 * Build the deterministic spirit draw deck for a session.
 *
 * The roster's spirit ids are shuffled with the session's seeded RNG, so the
 * same seed always yields the same draw order (and therefore the same starting
 * hand). The roster is never mutated.
 */
export function createSpiritDrawDeck(seed: Seed = 0, roster: Roster = ROSTER): string[] {
  const ids = roster.spirits.map((spirit) => spirit.id);
  shuffleArray(ids, createSeededRng(seedToNumber(seed)));
  return ids;
}

/**
 * Build the deterministic adversary gameplay order for a session.
 *
 * The source deck's ids are copied and shuffled with the session's seeded RNG,
 * so the same seed always yields the same adversary order. The source deck is
 * never mutated.
 */
export function createAdversaryDeck(
  seed: Seed = 0,
  deck: AdversaryDeck = ADVERSARIES,
): string[] {
  const ids = deck.map((adversary) => adversary.id);
  shuffleArray(ids, createSeededRng(seedToNumber(seed)));
  return ids;
}

// ── Pure timeline helpers ───────────────────────────────────

/**
 * Whether a player card already occupies `slotIndex` on the timeline.
 *
 * Free placement permits any slot in the canonical layout; a slot is only
 * unavailable when a player card already sits there (two player cards can
 * never share a position).
 */
export function isSlotFree(timeline: readonly SpiritPlacement[], slotIndex: number): boolean {
  return !timeline.some((entry) => entry.slotIndex === slotIndex);
}

/**
 * Whether a timeline slot is within the roster's bounds.
 *
 * The canonical slot count is retired (RISE-0MV75X0CS0059QL1): slots are
 * bounded by the roster's spirit count for the legacy timeline, and the
 * fixed 5-slot shared board's bounds arrive with the confirmed state schema
 * (F4, RISE-0MV9MDRH00005PUB).
 *
 * @param roster Roster providing the slot count (defaults to {@link ROSTER}).
 */
export function isValidSlotIndex(
  slotIndex: number,
  roster: Roster = ROSTER,
): boolean {
  return Number.isInteger(slotIndex) && slotIndex >= 0 && slotIndex < roster.spirits.length;
}

/**
 * The placement at a timeline slot, or `undefined` when the slot is empty.
 */
export function placementAtSlot(
  timeline: readonly SpiritPlacement[],
  slotIndex: number,
): SpiritPlacement | undefined {
  return timeline.find((entry) => entry.slotIndex === slotIndex);
}

/**
 * The adversary placement at a timeline slot, or `undefined` when free.
 */
export function adversaryAtSlot(
  adversaryTimeline: readonly AdversaryPlacement[],
  slotIndex: number,
): AdversaryPlacement | undefined {
  return adversaryTimeline.find((entry) => entry.slotIndex === slotIndex);
}

/**
 * Insert a placement into a slot-sorted timeline.
 *
 * Replaces any prior entry at the same slot (callers guard this via
 * {@link isSlotFree}) and keeps the list ordered by `slotIndex` for stable
 * rendering.
 */
export function insertPlacement(
  timeline: readonly SpiritPlacement[],
  placement: SpiritPlacement,
): readonly SpiritPlacement[] {
  const next = timeline.filter((entry) => entry.slotIndex !== placement.slotIndex);
  next.push(placement);
  next.sort((left, right) => left.slotIndex - right.slotIndex);
  return next;
}

// ── Confirmed core loop: free draw (RISE-0MV75X0CS0059QL1) ──

/**
 * The result of drawing a card from a side's deck in the confirmed loop.
 *
 * Both arrays are fresh: the inputs are never mutated. `drawn` is the id of
 * the card moved into hand, or `null` when the draw was rejected.
 */
export interface FreeDrawResult {
  /** The next hand (the input hand plus the drawn card, or unchanged). */
  readonly hand: readonly string[];
  /** The next deck (the input deck without its front card, or unchanged). */
  readonly deck: readonly string[];
  /** The id of the drawn card, or `null` when the draw was rejected. */
  readonly drawn: string | null;
  /** Whether the draw was legal. */
  readonly result: LegalityResult;
}

/**
 * Whether a side may draw in the confirmed core loop.
 *
 * Drawing is **free** — it spends no Memory, conversation or Insight — and is
 * legal only while the deck holds a card and the hand is below the
 * {@link HAND_CAP}-card cap (a side at the cap must place before drawing).
 */
export function canDraw(hand: readonly string[], deck: readonly string[]): LegalityResult {
  if (deck.length === 0) {
    return illegalAction('The draw deck is empty.');
  }
  if (hand.length >= HAND_CAP) {
    return illegalAction(`Hand is at its cap of ${HAND_CAP}; place a card before drawing.`);
  }
  return legalAction();
}

/**
 * Draw the front card of `deck` into `hand` for free.
 *
 * Pure: returns the next hand and deck (both fresh arrays) plus the drawn card
 * id. An illegal draw (empty deck or a hand at {@link HAND_CAP}) returns the
 * inputs untouched with a structured {@link LegalityResult}.
 */
export function drawCard(hand: readonly string[], deck: readonly string[]): FreeDrawResult {
  const result = canDraw(hand, deck);
  if (!result.legal) {
    return { hand, deck, drawn: null, result };
  }
  const [drawn, ...rest] = deck;
  return { hand: [...hand, drawn], deck: rest, drawn, result };
}

// ── State machine ───────────────────────────────────────────

/** Events that drive the phase state machine. */
export type RisingEvent =
  | { readonly type: 'draw' }
  | { readonly type: 'begin-conversation' }
  | { readonly type: 'choose-testimony'; readonly testimonyIndex: number }
  | { readonly type: 'place-spirit'; readonly placement: SpiritPlacement }
  | { readonly type: 'end-turn' }
  | { readonly type: 'adversary-play'; readonly placement: AdversaryPlacement }
  | { readonly type: 'end-adversary-turn' };

/** The outcome of applying a {@link RisingEvent}. */
export interface TransitionResult {
  /** The next state (unchanged when the event is rejected). */
  readonly state: RisingState;
  /** Whether the event was accepted. */
  readonly result: LegalityResult;
}

function reject(state: RisingState, reason: string): TransitionResult {
  return { state, result: illegalAction(reason) };
}

function accept(state: RisingState): TransitionResult {
  return { state, result: legalAction() };
}

/**
 * Apply a game event to the state machine.
 *
 * Pure: never mutates `state`; returns the next state and a structured
 * {@link LegalityResult}. A rejected event returns the original state with an
 * illegal result and a human-readable reason.
 */
export function transition(state: RisingState, event: RisingEvent): TransitionResult {
  switch (event.type) {
    case 'draw': {
      if (state.phase !== 'idle') {
        return reject(state, `Cannot draw while in phase "${state.phase}".`);
      }
      const [nextSpiritId, ...remaining] = state.drawDeck;
      if (nextSpiritId === undefined) {
        return reject(state, 'The draw deck is empty.');
      }
      if (state.hand.includes(nextSpiritId)) {
        return reject(state, `Spirit "${nextSpiritId}" has already been drawn.`);
      }
      return accept({
        ...state,
        phase: 'meeting',
        activeSpiritId: nextSpiritId,
        drawDeck: remaining,
      });
    }

    case 'begin-conversation': {
      if (state.phase !== 'meeting') {
        return reject(state, `Cannot converse while in phase "${state.phase}".`);
      }
      if (state.activeSpiritId === null) {
        return reject(state, 'No spirit is being met.');
      }
      return accept({ ...state, phase: 'conversing' });
    }

    case 'choose-testimony': {
      if (state.phase !== 'conversing') {
        return reject(state, `Cannot choose a testimony while in phase "${state.phase}".`);
      }
      if (state.activeSpiritId === null) {
        return reject(state, 'No spirit is being conversed with.');
      }
      if (!Number.isInteger(event.testimonyIndex) || event.testimonyIndex < 0) {
        return reject(state, `Invalid testimony index ${event.testimonyIndex}.`);
      }
      // A draw completes by moving the met spirit into hand and settling the
      // turn, so the player can play it on a later turn.
      return accept({
        ...state,
        phase: 'idle',
        turn: state.turn + 1,
        activeSpiritId: null,
        activeTestimonyIndex: event.testimonyIndex,
        hand: [...state.hand, state.activeSpiritId],
      });
    }

    case 'place-spirit': {
      if (state.phase !== 'idle' && state.phase !== 'placing') {
        return reject(state, `Cannot place a spirit while in phase "${state.phase}".`);
      }
      const { placement } = event;
      if (!state.hand.includes(placement.spiritId)) {
        return reject(state, `Spirit "${placement.spiritId}" is not in hand.`);
      }
      if (state.timeline.some((entry) => entry.spiritId === placement.spiritId)) {
        return reject(state, `Spirit "${placement.spiritId}" is already on the timeline.`);
      }
      if (!isSlotFree(state.timeline, placement.slotIndex)) {
        return reject(
          state,
          `Timeline slot ${placement.slotIndex} is already occupied by a placed card.`,
        );
      }
      const timeline = insertPlacement(state.timeline, placement);
      return accept({
        ...state,
        phase: 'resolved',
        timeline,
        placedSpiritIds: [...state.placedSpiritIds, placement.spiritId],
        hand: state.hand.filter((id) => id !== placement.spiritId),
        lastPlacedSpiritId: placement.spiritId,
      });
    }

    case 'end-turn': {
      if (state.phase !== 'resolved') {
        return reject(state, `Cannot end a turn while in phase "${state.phase}".`);
      }
      return accept({
        ...state,
        phase: 'idle',
        turn: state.turn + 1,
        activeSpiritId: null,
        activeTestimonyIndex: null,
        lastPlacedSpiritId: null,
      });
    }

    case 'adversary-play': {
      if (state.phase !== 'idle') {
        return reject(state, `Cannot play an adversary while in phase "${state.phase}".`);
      }
      const [nextAdversaryId, ...remaining] = state.adversaryDeck;
      if (nextAdversaryId === undefined) {
        return reject(state, 'No adversaries remain in the deck.');
      }
      if (
        state.adversaryTimeline.some(
          (entry) => entry.adversaryId === nextAdversaryId || entry.slotIndex === event.placement.slotIndex,
        )
      ) {
        return reject(state, `Adversary "${nextAdversaryId}" cannot play to slot ${event.placement.slotIndex}.`);
      }
      return accept({
        ...state,
        phase: 'adversary-turn',
        adversaryDeck: remaining,
        activeAdversaryId: nextAdversaryId,
        adversaryTimeline: [...state.adversaryTimeline, event.placement],
      });
    }

    case 'end-adversary-turn': {
      if (state.phase !== 'adversary-turn') {
        return reject(state, `Cannot end an adversary turn while in phase "${state.phase}".`);
      }
      return accept({
        ...state,
        phase: 'idle',
        turn: state.turn + 1,
        activeAdversaryId: null,
      });
    }

    default:
      return reject(state, 'Unknown event.');
  }
}

// ── Serialisation ───────────────────────────────────────────

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function isSpiritPlacement(value: unknown): value is SpiritPlacement {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const placement = value as Record<string, unknown>;
  return (
    typeof placement.spiritId === 'string' &&
    typeof placement.eraId === 'string' &&
    typeof placement.year === 'number' &&
    typeof placement.slotIndex === 'number'
  );
}

function isAdversaryPlacement(value: unknown): value is AdversaryPlacement {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const placement = value as Record<string, unknown>;
  return (
    typeof placement.adversaryId === 'string' &&
    typeof placement.eraId === 'string' &&
    typeof placement.slotIndex === 'number'
  );
}

function isFaceOffRecord(value: unknown): value is FaceOffRecord {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.slotIndex === 'number' &&
    typeof record.spiritId === 'string' &&
    typeof record.adversaryId === 'string' &&
    typeof record.spiritStrength === 'number' &&
    typeof record.placementBonus === 'number' &&
    typeof record.playerTotal === 'number' &&
    typeof record.adversaryTotal === 'number' &&
    typeof record.playerWon === 'boolean' &&
    (record.loserRemoved === null ||
      record.loserRemoved === 'player' ||
      record.loserRemoved === 'adversary') &&
    typeof record.playerVp === 'number' &&
    typeof record.adversaryVp === 'number' &&
    (record.direction === 'player-play' || record.direction === 'adversary-play')
  );
}

/** Structural type guard for a deserialised {@link RisingState}. */
export function isRisingState(value: unknown): value is RisingState {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const state = value as Record<string, unknown>;
  // The retired Spirit Row market field is a structural break: any payload
  // still carrying it is a legacy v2 save and must not load silently.
  if ('spiritRow' in state || 'adversaryRow' in state) {
    return false;
  }
  return (
    typeof state.version === 'number' &&
    isRisingPhase(state.phase) &&
    typeof state.seed === 'number' &&
    isDifficulty(state.difficulty) &&
    typeof state.memory === 'number' &&
    typeof state.maxMemory === 'number' &&
    typeof state.insight === 'number' &&
    typeof state.insightTarget === 'number' &&
    typeof state.clock === 'number' &&
    typeof state.turn === 'number' &&
    isStringArray(state.drawDeck) &&
    isStringArray(state.hand) &&
    Array.isArray(state.timeline) &&
    state.timeline.every(isSpiritPlacement) &&
    isStringArray(state.placedSpiritIds) &&
    isStringArray(state.targetSpiritIds) &&
    isStringArray(state.cloudedSpiritIds) &&
    (state.activeSpiritId === null || typeof state.activeSpiritId === 'string') &&
    (state.activeTestimonyIndex === null || typeof state.activeTestimonyIndex === 'number') &&
    (state.lastPlacedSpiritId === null || typeof state.lastPlacedSpiritId === 'string') &&
    (state.lastFaceOff === null || isFaceOffRecord(state.lastFaceOff)) &&
    isStringArray(state.adversaryDeck) &&
    Array.isArray(state.adversaryTimeline) &&
    state.adversaryTimeline.every(isAdversaryPlacement) &&
    (state.activeAdversaryId === null || typeof state.activeAdversaryId === 'string') &&
    typeof state.playerVp === 'number' &&
    typeof state.adversaryVp === 'number'
  );
}

/** Serialise a state to a JSON string. */
export function serializeRisingState(state: RisingState): string {
  return JSON.stringify(state);
}

/**
 * Parse a serialised state.
 *
 * @throws {Error} When the payload is not valid JSON or fails the structural
 *   {@link isRisingState} guard.
 */
export function deserializeRisingState(serialized: string): RisingState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new Error('Invalid Rising state: not valid JSON.');
  }
  if (!isRisingState(parsed)) {
    throw new Error('Invalid Rising state: structure does not match RisingState.');
  }
  return parsed;
}
