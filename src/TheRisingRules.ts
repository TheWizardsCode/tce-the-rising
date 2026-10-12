/**
 * 1916: The Rising — timeline legality, placement scoring and win/loss.
 *
 * The rules layer is pure and renderer-free. It composes the timeline helpers
 * from {@link ./TheRisingState} with the content roster to answer three
 * questions:
 *
 * 1. **Legality** — may a spirit be placed on the timeline at a given slot
 *    without breaking the relative chronological order of the placed spirits?
 * 2. **Scoring** — how much Insight does a correct placement award, and does
 *    it complete an era sub-sequence (an era bonus)?
 * 3. **Outcome** — is the session won, lost, or still in progress?
 * 4. **Countering** — does a spirit counter an adversary, and what victory
 *    points does the play award each side?
 *
 * The adversary (F2) mode replaces the solitaire placement/Insight outcome with
 * a victory-point race decided when the Rising clock reaches 1916: a spirit
 * counters an adversary exactly when their date ranges overlap, the canonical
 * 1:1 pair earns a bonus, and a wrong play discards the spirit to the Clouded
 * pile and strengthens the adversary. {@link evaluateVpOutcome} is the canonical
 * outcome evaluator for that race; the earlier timeline-completion /
 * Insight-target outcome ({@link isWin}, {@link isLoss},
 * {@link evaluateOutcome}) is retained only as the legacy solitaire evaluation
 * and is superseded once the F3 adversary turn wires the VP totals into
 * {@link ./TheRisingState}.
 *
 * Every function is deterministic: the same state and the same placement
 * always produce the same result and the same score change.
 *
 * @module TheRisingRules
 */

import { illegalAction, legalAction, type LegalityResult } from '@rule-engine';
import {
  ADVERSARIES,
  ROSTER,
  type Adversary,
  type AdversaryDeck,
  type DateRange,
  type Roster,
  type Spirit,
} from './TheRisingContent';
import {
  RISING_FINAL_YEAR,
  isSlotLegal,
  isTimelineOrdered,
  resolvePlacementSlot,
  transition,
  type RisingState,
  type SpiritPlacement,
} from './TheRisingState';

// Re-export the pure timeline helpers so rules consumers have one entry point.
export { isTimelineOrdered, isSlotLegal, resolvePlacementSlot } from './TheRisingState';

/** Insight awarded for any correct placement. */
export const BASE_PLACEMENT_INSIGHT = 2;

/** Bonus Insight awarded when a placement completes an era sub-sequence. */
export const ERA_COMPLETION_BONUS = 5;

// ── Legality ────────────────────────────────────────────────

/**
 * Every slot at which `spirit` could legally be inserted, in ascending order.
 *
 * Returns `[]` when the timeline is already unordered (a defensive guard: a
 * valid timeline can always accept at least one slot for any spirit).
 */
export function findLegalSlots(
  timeline: readonly SpiritPlacement[],
  spirit: Spirit,
): number[] {
  if (!isTimelineOrdered(timeline)) {
    return [];
  }
  const slots: number[] = [];
  for (let slot = 0; slot <= timeline.length; slot += 1) {
    if (isSlotLegal(timeline, spirit.dateRange.from, slot)) {
      slots.push(slot);
    }
  }
  return slots;
}

/**
 * Whether `spirit` may be placed on the timeline.
 *
 * Checks that the spirit is not already placed, that the timeline is already
 * ordered, and — when a `slotIndex` is supplied — that the chosen slot
 * preserves chronological order. With no slot, the placement is legal when at
 * least one slot exists.
 */
export function canPlaceSpirit(
  state: RisingState,
  spirit: Spirit,
  slotIndex?: number,
): LegalityResult {
  if (state.timeline.some((entry) => entry.spiritId === spirit.id)) {
    return illegalAction(`${spirit.name} is already on the timeline.`);
  }
  if (state.placedSpiritIds.includes(spirit.id)) {
    return illegalAction(`${spirit.name} is already on the timeline.`);
  }
  if (!isTimelineOrdered(state.timeline)) {
    return illegalAction('The timeline is not in chronological order.');
  }
  const year = spirit.dateRange.from;
  if (slotIndex === undefined) {
    return findLegalSlots(state.timeline, spirit).length > 0
      ? legalAction()
      : illegalAction(`${spirit.name} cannot be placed in chronological order.`);
  }
  if (isSlotLegal(state.timeline, year, slotIndex)) {
    return legalAction();
  }
  return illegalAction(
    `Placing ${spirit.name} at slot ${slotIndex} breaks the timeline's chronological order.`,
  );
}

/**
 * Whether a spirit held in hand (or currently being met) may be placed.
 *
 * Resolves an id against the roster; the spirit must be in `state.hand` or be
 * the `activeSpiritId`.
 */
export function canPlaceFromHand(
  state: RisingState,
  spiritOrId: Spirit | string,
  slotIndex?: number,
  roster: Roster = ROSTER,
): LegalityResult {
  const spirit =
    typeof spiritOrId === 'string'
      ? roster.spirits.find((candidate) => candidate.id === spiritOrId)
      : spiritOrId;
  if (!spirit) {
    return illegalAction(`Unknown spirit "${String(spiritOrId)}".`);
  }
  const inHand = state.hand.includes(spirit.id);
  const isActive = state.activeSpiritId === spirit.id;
  if (!inHand && !isActive) {
    return illegalAction(`${spirit.name} is not in hand.`);
  }
  return canPlaceSpirit(state, spirit, slotIndex);
}

// ── Scoring ─────────────────────────────────────────────────

/** The Insight breakdown for a single placement. */
export interface PlacementScore {
  /** Insight for the correct placement itself. */
  readonly base: number;
  /** Bonus Insight for completing an era sub-sequence (`0` when none). */
  readonly eraBonus: number;
  /** Total Insight awarded (`base + eraBonus`). */
  readonly total: number;
  /** The era completed by this placement, or `null`. */
  readonly completedEraId: string | null;
}

/**
 * Score a correct placement.
 *
 * Era bonus: when every spirit in the placement's era has now been placed
 * (counting the spirit being placed), the placement completes the era's
 * sub-sequence and awards {@link ERA_COMPLETION_BONUS}.
 *
 * Pure and deterministic — this function does not mutate any state and is safe
 * to call speculatively before committing a placement.
 */
export function scorePlacement(
  state: RisingState,
  spirit: Spirit,
  roster: Roster = ROSTER,
): PlacementScore {
  const placed = new Set(state.placedSpiritIds);
  placed.add(spirit.id);
  const era = roster.eras.find((candidate) => candidate.id === spirit.eraId);
  const completesEra =
    era !== undefined && era.spiritIds.every((spiritId) => placed.has(spiritId));
  const eraBonus = completesEra ? ERA_COMPLETION_BONUS : 0;
  return {
    base: BASE_PLACEMENT_INSIGHT,
    eraBonus,
    total: BASE_PLACEMENT_INSIGHT + eraBonus,
    completedEraId: completesEra && era ? era.id : null,
  };
}

// ── Placement application ───────────────────────────────────

/** The result of attempting to place a spirit. */
export interface PlacementResult {
  /** The next state (unchanged when the placement is illegal). */
  readonly state: RisingState;
  /** Whether the placement was legal. */
  readonly result: LegalityResult;
  /** The score applied, or `null` when the placement was rejected. */
  readonly score: PlacementScore | null;
  /** The committed placement, or `null` when rejected. */
  readonly placement: SpiritPlacement | null;
}

/**
 * Validate and commit a placement.
 *
 * The supplied `slotIndex` (optional) must preserve chronological order; when
 * omitted, the card is inserted at its canonical chronological slot.
 * A legal placement moves the spirit from hand to the timeline, advances the
 * phase to `resolved`, and awards the {@link scorePlacement} Insight.
 */
export function applyPlacement(
  state: RisingState,
  spirit: Spirit,
  slotIndex?: number,
  roster: Roster = ROSTER,
): PlacementResult {
  const legality = canPlaceSpirit(state, spirit, slotIndex);
  if (!legality.legal) {
    return { state, result: legality, score: null, placement: null };
  }

  const slot = slotIndex ?? resolvePlacementSlot(state.timeline, spirit.dateRange.from);
  const score = scorePlacement(state, spirit, roster);
  const placement: SpiritPlacement = {
    spiritId: spirit.id,
    eraId: spirit.eraId,
    year: spirit.dateRange.from,
    slotIndex: slot,
  };

  const placed = transition(state, { type: 'place-spirit', placement });
  if (!placed.result.legal) {
    return { state, result: placed.result, score: null, placement: null };
  }

  return {
    state: { ...placed.state, insight: placed.state.insight + score.total },
    result: legalAction(),
    score,
    placement,
  };
}

// ── Counter matching & victory points ───────────────────────

/** Player victory points awarded per point of adversary strength for a correct overlap counter. */
export const PLAYER_VP_PER_STRENGTH = 1;

/** Extra player victory points awarded when the counter is the adversary's canonical pair. */
export const PAIR_COUNTER_BONUS = 2;

/** Adversary victory points awarded per point of strength when the player makes a wrong play. */
export const ADVERSARY_VP_PER_STRENGTH = 1;

/** How a spirit's date range matches an adversary's. */
export type CounterMatchKind = 'exact-pair' | 'overlap' | 'no-match';

/** Every {@link CounterMatchKind}, most specific first. */
export const COUNTER_MATCH_KINDS: readonly CounterMatchKind[] = [
  'exact-pair',
  'overlap',
  'no-match',
];

/** Whether two inclusive date ranges overlap. */
export function dateRangesOverlap(left: DateRange, right: DateRange): boolean {
  return left.from <= right.to && right.from <= left.to;
}

/** Options for the counter-matching helpers (roster/deck overrides for tests). */
export interface CounterResolutionOptions {
  /** The roster used to resolve spirit ids (defaults to {@link ROSTER}). */
  readonly roster?: Roster;
  /** The deck used to resolve adversary ids (defaults to {@link ADVERSARIES}). */
  readonly deck?: AdversaryDeck;
}

/** A fully resolved counter attempt: the match kind and the VP each side earns. */
export interface CounterResolution {
  /** The kind of match between the spirit and the adversary. */
  readonly kind: CounterMatchKind;
  /** Whether the play is a correct counter (an overlap or the exact pair). */
  readonly correct: boolean;
  /** The spirit id played (as supplied, even when unknown). */
  readonly spiritId: string;
  /** The adversary id played against (as supplied, even when unknown). */
  readonly adversaryId: string;
  /** The adversary's strength, or `0` when either id is unknown. */
  readonly strength: number;
  /** Player victory points awarded by this play. */
  readonly playerVp: number;
  /** Adversary victory points awarded by this play. */
  readonly adversaryVp: number;
  /** The pair bonus included in {@link playerVp}, or `0`. */
  readonly pairBonus: number;
  /** Whether the wrong play strengthens the adversary timeline. */
  readonly strengthensAdversary: boolean;
}

function resolveSpirit(spiritOrId: Spirit | string, roster: Roster): Spirit | undefined {
  return typeof spiritOrId === 'string'
    ? roster.spirits.find((candidate) => candidate.id === spiritOrId)
    : spiritOrId;
}

function resolveAdversary(adversaryOrId: Adversary | string, deck: AdversaryDeck): Adversary | undefined {
  return typeof adversaryOrId === 'string'
    ? deck.find((candidate) => candidate.id === adversaryOrId)
    : adversaryOrId;
}

/**
 * Resolve a spirit/adversary pair to its match kind.
 *
 * A counter is correct exactly when the two date ranges overlap. The
 * adversary's canonical 1:1 paired spirit is `exact-pair`; any other
 * overlapping spirit is `overlap`; anything else — including an unknown spirit
 * or adversary id — is `no-match`.
 */
export function canCounter(
  spiritOrId: Spirit | string,
  adversaryOrId: Adversary | string,
  options: CounterResolutionOptions = {},
): CounterMatchKind {
  return resolveCounter(spiritOrId, adversaryOrId, options).kind;
}

/**
 * Resolve a counter attempt into its match kind and victory-point deltas.
 *
 * Pure and deterministic. A correct counter awards the player
 * `strength × {@link PLAYER_VP_PER_STRENGTH}` VP, plus
 * {@link PAIR_COUNTER_BONUS} for the canonical pair. A wrong play (a known
 * spirit and adversary with no overlap) awards the adversary
 * `strength × {@link ADVERSARY_VP_PER_STRENGTH}` VP and flags the adversary
 * timeline as strengthened. Unknown ids resolve to `no-match` with no VP
 * change on either side.
 */
export function resolveCounter(
  spiritOrId: Spirit | string,
  adversaryOrId: Adversary | string,
  options: CounterResolutionOptions = {},
): CounterResolution {
  const roster = options.roster ?? ROSTER;
  const deck = options.deck ?? ADVERSARIES;
  const spirit = resolveSpirit(spiritOrId, roster);
  const adversary = resolveAdversary(adversaryOrId, deck);
  const spiritId = typeof spiritOrId === 'string' ? spiritOrId : spiritOrId.id;
  const adversaryId = typeof adversaryOrId === 'string' ? adversaryOrId : adversaryOrId.id;

  const base = {
    spiritId,
    adversaryId,
    strength: 0,
    playerVp: 0,
    adversaryVp: 0,
    pairBonus: 0,
    strengthensAdversary: false,
  } as const;

  if (!spirit || !adversary) {
    return { ...base, kind: 'no-match', correct: false };
  }

  if (adversary.counterSpiritId === spirit.id) {
    const pairBonus = PAIR_COUNTER_BONUS;
    return {
      ...base,
      kind: 'exact-pair',
      correct: true,
      strength: adversary.strength,
      playerVp: adversary.strength * PLAYER_VP_PER_STRENGTH + pairBonus,
      pairBonus,
    };
  }

  if (dateRangesOverlap(spirit.dateRange, adversary.dateRange)) {
    return {
      ...base,
      kind: 'overlap',
      correct: true,
      strength: adversary.strength,
      playerVp: adversary.strength * PLAYER_VP_PER_STRENGTH,
    };
  }

  return {
    ...base,
    kind: 'no-match',
    correct: false,
    strength: adversary.strength,
    adversaryVp: adversary.strength * ADVERSARY_VP_PER_STRENGTH,
    strengthensAdversary: true,
  };
}

/** The result of applying a counter to a state. */
export interface CounterApplication {
  /** The next state (unchanged when the counter is rejected). */
  readonly state: RisingState;
  /** Whether the counter was applied. */
  readonly result: LegalityResult;
  /** The resolved match and VP deltas (also carried when rejected). */
  readonly resolution: CounterResolution;
}

/**
 * Apply a counter play to the state.
 *
 * The supplied spirit must be in hand (or the active spirit) — a spirit that
 * has already been spent cannot be replayed. A correct counter consumes the
 * spirit (it leaves hand); a wrong play additionally discards it to the Clouded
 * pile. The VP deltas are returned in the {@link CounterResolution} for the
 * caller (the adversary turn) to accrue; the state itself is not yet
 * VP-bearing (see F3, RISE-0MV54DVAO0043OCH). Unknown ids are rejected.
 */
export function applyCounter(
  state: RisingState,
  spiritOrId: Spirit | string,
  adversaryOrId: Adversary | string,
  options: CounterResolutionOptions = {},
): CounterApplication {
  const roster = options.roster ?? ROSTER;
  const deck = options.deck ?? ADVERSARIES;
  const spirit = resolveSpirit(spiritOrId, roster);
  const adversary = resolveAdversary(adversaryOrId, deck);
  const resolution = resolveCounter(spiritOrId, adversaryOrId, options);

  if (!spirit) {
    return {
      state,
      result: illegalAction(`Unknown spirit "${String(spiritOrId)}".`),
      resolution,
    };
  }
  if (!adversary) {
    return {
      state,
      result: illegalAction(`Unknown adversary "${String(adversaryOrId)}".`),
      resolution,
    };
  }

  const inHand = state.hand.includes(spirit.id);
  const isActive = state.activeSpiritId === spirit.id;
  if (!inHand && !isActive) {
    return {
      state,
      result: illegalAction(`${spirit.name} is not available to counter; it has already been used.`),
      resolution,
    };
  }

  const hand = state.hand.filter((id) => id !== spirit.id);
  const activeSpiritId = isActive ? null : state.activeSpiritId;

  if (resolution.correct) {
    return {
      state: { ...state, hand, activeSpiritId },
      result: legalAction(),
      resolution,
    };
  }

  return {
    state: {
      ...state,
      hand,
      activeSpiritId,
      cloudedSpiritIds: state.cloudedSpiritIds.includes(spirit.id)
        ? state.cloudedSpiritIds
        : [...state.cloudedSpiritIds, spirit.id],
    },
    result: legalAction(),
    resolution,
  };
}

/** The player and adversary victory-point totals at a point in time. */
export interface RisingVpTotals {
  /** The player's accumulated victory points. */
  readonly playerVp: number;
  /** The adversary's accumulated victory points. */
  readonly adversaryVp: number;
}

/** The outcome of the victory-point race. */
export type RisingRaceOutcome = 'in-progress' | 'won' | 'lost' | 'tie';

/** A full, inspectable victory-point race evaluation. */
export interface VpOutcomeEvaluation {
  /** The race outcome. */
  readonly outcome: RisingRaceOutcome;
  /** The winner, or `null` while the race is in progress. A tie is a player win. */
  readonly winner: 'player' | 'adversary' | null;
  /** The player's victory points. */
  readonly playerVp: number;
  /** The adversary's victory points. */
  readonly adversaryVp: number;
  /** The Rising clock (a year). */
  readonly clock: number;
  /** Whether the clock has reached {@link RISING_FINAL_YEAR}. */
  readonly expired: boolean;
}

/**
 * Evaluate the victory-point race.
 *
 * The race stays `in-progress` until the Rising clock reaches 1916. Once it
 * does, the side with the most victory points wins; a tie is a player win
 * (`winner: 'player'`), reported as the `tie` outcome so callers can surface
 * the draw explicitly.
 */
export function evaluateVpOutcome(
  totals: RisingVpTotals,
  clock: number,
  finalYear: number = RISING_FINAL_YEAR,
): VpOutcomeEvaluation {
  const expired = clock >= finalYear;
  const base = {
    playerVp: totals.playerVp,
    adversaryVp: totals.adversaryVp,
    clock,
    expired,
  } as const;

  if (!expired) {
    return { ...base, outcome: 'in-progress', winner: null };
  }
  if (totals.playerVp > totals.adversaryVp) {
    return { ...base, outcome: 'won', winner: 'player' };
  }
  if (totals.playerVp < totals.adversaryVp) {
    return { ...base, outcome: 'lost', winner: 'adversary' };
  }
  return { ...base, outcome: 'tie', winner: 'player' };
}

// ── Win / loss (legacy solitaire outcome) ───────────────────

/**
 * The evaluated outcome of a session.
 *
 * @deprecated Legacy solitaire outcome. The adversary mode uses the
 * victory-point race ({@link RisingRaceOutcome} / {@link evaluateVpOutcome}),
 * which the F3 adversary turn wires into {@link ./TheRisingState}.
 */
export type RisingOutcome = 'in-progress' | 'won' | 'lost';

/** Why a session ended. */
export type RisingOutcomeReason = 'timeline-complete' | 'memory-depleted' | 'clock-expired';

/** A full, inspectable outcome evaluation. */
export interface OutcomeEvaluation {
  readonly outcome: RisingOutcome;
  readonly reason: RisingOutcomeReason | null;
  readonly timelineComplete: boolean;
  readonly insight: number;
  readonly insightTarget: number;
  readonly memory: number;
  readonly clock: number;
}

/**
 * Whether every target spirit has been placed and the timeline is ordered.
 *
 * The target defaults to the full roster (set at session creation) so the win
 * condition is "the full seven-era timeline is correctly ordered".
 */
export function isTimelineComplete(state: RisingState): boolean {
  if (!isTimelineOrdered(state.timeline)) {
    return false;
  }
  const placed = new Set(state.timeline.map((entry) => entry.spiritId));
  return state.targetSpiritIds.every((spiritId) => placed.has(spiritId));
}

/**
 * Whether the session is won: timeline complete and Insight at or above target.
 *
 * @deprecated Legacy solitaire outcome superseded by the victory-point race
 * ({@link evaluateVpOutcome}).
 */
export function isWin(state: RisingState): boolean {
  return isTimelineComplete(state) && state.insight >= state.insightTarget;
}

/**
 * Whether the session is lost.
 *
 * Loss when the timeline is incomplete and either Memory is depleted or the
 * Rising clock has reached {@link RISING_FINAL_YEAR}. A complete-but-under-target
 * timeline that runs out of time also loses (the clock has expired).
 *
 * @deprecated Legacy solitaire outcome superseded by the victory-point race
 * ({@link evaluateVpOutcome}).
 */
export function isLoss(state: RisingState): boolean {
  if (isWin(state)) {
    return false;
  }
  const complete = isTimelineComplete(state);
  if (state.clock >= RISING_FINAL_YEAR) {
    return true;
  }
  return !complete && state.memory <= 0;
}

/**
 * Evaluate the session outcome with an inspectable reason.
 *
 * @deprecated Legacy solitaire outcome superseded by the victory-point race
 * ({@link evaluateVpOutcome}).
 */
export function evaluateOutcome(state: RisingState): OutcomeEvaluation {
  const timelineComplete = isTimelineComplete(state);
  const base = {
    timelineComplete,
    insight: state.insight,
    insightTarget: state.insightTarget,
    memory: state.memory,
    clock: state.clock,
  } as const;

  if (timelineComplete && state.insight >= state.insightTarget) {
    return { ...base, outcome: 'won', reason: 'timeline-complete' };
  }
  if (state.clock >= RISING_FINAL_YEAR) {
    return { ...base, outcome: 'lost', reason: 'clock-expired' };
  }
  if (!timelineComplete && state.memory <= 0) {
    return { ...base, outcome: 'lost', reason: 'memory-depleted' };
  }
  return { ...base, outcome: 'in-progress', reason: null };
}
