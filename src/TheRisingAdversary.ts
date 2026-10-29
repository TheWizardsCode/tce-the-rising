/**
 * 1916: The Rising — the active adversary turn.
 *
 * Composes the pure pieces of the adversary loop into one deterministic turn
 * under the confirmed core loop (RISE-0MV75X0CS0059QL1). The adversary holds a
 * hand (start three, cap five), draws for free from its own seeded deck, and
 * each turn takes **one** action chosen by a fully deterministic policy
 * ({@link adversaryDecision}): **place a winning placement immediately when
 * one exists** (its face-off, with the +1 chronological bonus applied on both
 * sides, would be won), otherwise **draw** while a draw is legal, otherwise
 * **place** into the least-bad free slot — a losing slot only when every free
 * slot loses ({@link adversaryChoosePlacement}, RISE-0MVBEJ3S8006YFHK).
 * When no hand card has a **legal ordered placement** and no draw is legal,
 * the policy **discards** the deterministic lowest-strength hand card instead
 * ({@link adversaryChooseDiscard} / {@link adversaryDiscardCard},
 * RISE-0MVLJDY46000S9I7 AC5) so the game never stalls.
 * When the shared board enters the placement-only `grace` phase
 * (RISE-0MVCG55LR0095AJJ), the policy never draws: the single final grace
 * turn is forced to place ({@link adversaryDecision} gates `draw` away) and
 * the round resolves after that placement.
 * The confirmed model has no per-side adversary timeline and no canonical
 * slot.
 *
 * **Contemporary-only contests (RISE-0MVLFQGU7002K8KY,
 * RISE-0MVLKAMKJ0014Y8R).** A slot may only be contested by two figures who
 * could have been alive at the same time — their adult lifetimes
 * `[birth + 18, min(birth + 70, death)]` overlapping, boundary years
 * inclusive. The policy never ranks a non-coexisting contest: it never plays
 * into a slot whose occupant it could never have met, even when its strength
 * would win the face-off, and the fallback ladder prefers a slot it would win
 * against a contemporary, then an empty slot, and only when nothing better is
 * legal a slot it would lose against a contemporary. The placement gate in
 * {@link ./TheRisingState}'s `adversary-play` transition enforces the same
 * rule, so the policy cannot return a slot the transition would reject. The
 * player faces no win-first restraint, only the same coexistence gate.
 *
 * Placement is scored by the **end-of-board** resolution in
 * {@link ./TheRisingRules.resolveBoardFaceOffs}, which resolves every slot for
 * both sides and can award the adversary the match. The adversary never earns
 * own-play VP — the retired `ADVERSARY_TURN_VP_PER_STRENGTH` rule is gone; it
 * scores only via won slots (F8 AC4). **Neither a draw nor a place turn
 * advances the clock**: the confirmed death-date clock moves only when the
 * shared board resolves ({@link ./TheRisingClock.advanceClockToLatestWinning}),
 * and {@link playAdversaryRound} therefore always reports `close: null`. The
 * legacy {@link endAdversaryRound} band-cadence helper remains for direct unit
 * tests only.
 *
 * **Support-arithmetic parity (RISE-0MVPWP18U007YOSU).** Face-off totals are
 * computed with the **same** shared helpers the resolver uses
 * ({@link ./TheRisingRules.evaluateChronologicalBonus} and
 * {@link ./TheRisingRules.evaluateSupportBonus}), so the policy's judgement of
 * a winning/losing slot can never drift from the resolution's. Supporting
 * actors therefore influence the adversary's placement choice exactly as they
 * influence the face-off itself.
 *
 * **Timeline-aware placement (RISE-0MVEWCLVV006WN8L).** Slot index is a
 * timeline axis: the +1 chronological bonus already rewards an adversary row
 * whose death years do not decrease from slot 0 to slot 4. The policy therefore
 * maps the **remaining** timeline (`state.clock` → {@link RISING_FINAL_YEAR})
 * onto the five slots as five equal, half-open bands
 * ({@link timelineBandIndex} / {@link slotTimelineBand}) and combines three
 * objectives into one exported score ({@link scoreTimelinePlacement}):
 *
 * 1. **Date fit** — the signed distance between a card's death-year band and
 *    the candidate slot's band ({@link dateFitDistance}), 0 for an exact band
 *    match. Each band of misfit costs {@link DATE_FIT_WEIGHT}.
 * 2. **Order fit** — each adjacent pair of the adversary's own cards that would
 *    decrease in death year after the insertion costs
 *    {@link ORDER_VIOLATION_PENALTY}, so a date-consistent alternative is
 *    preferred and a reachable +1 chronological bonus is not thrown away.
 * 3. **Block value** — a winning placement whose death year would advance the
 *    clock past a player card in another slot (so the death sweep removes it)
 *    earns {@link BLOCK_SWEEP_WEIGHT}; a winning placement that beats an
 *    earlier-dated player card in the contested slot earns
 *    {@link BLOCK_FACEOFF_WEIGHT}. The sweep outranks the per-slot denial.
 *
 * The score only **ranks inside** the win-first decision: the adversary still
 * plays a winning placement immediately, still draws only when no placement can
 * win and a draw is legal, and still never draws during the placement-only
 * `grace` turn ({@link adversaryDecision}). Ties resolve deterministically by
 * score, then face-off margin (winning set) or strength (fallback), then the
 * lowest slot, then the earliest death year, then hand order. All four weights
 * are exported and overridable through {@link AdversaryTurnOptions} so balance
 * tooling and tests can retune the trade-off without touching policy code.
 *
 * **Progression-mechanic parity (RISE-0MVM8CT8O005U24O).** The build-time flag
 * ({@link getProgressionMechanic}) selects the **objective set**, not a separate
 * policy: the policy surface above stays shared and deterministic. Under
 * `latestDeath` the clock objectives apply (the sweep block and the per-slot
 * denial). Under `progressiveFaceOff` the clock is inert, so the sweep block is
 * never earned; instead the score adds **slot-0 contention**
 * ({@link SLOT_ZERO_CONTEST_WEIGHT} — winning or claiming the front earns it,
 * losing the front that hands the player the both-card bonus costs it) and the
 * **last-slot push** ({@link LAST_SLOT_PUSH_WEIGHT} — occupying the last slot is
 * one half of the `progressiveFaceOff` end condition). Both new weights are
 * exported, documented and overridable through {@link AdversaryTurnOptions}.
 *
 * **Strategic sacrifice (RISE-0MVPXOELJ0039KAL, parent AC7).** Under
 * `instantFaceOff` every resolved contested slot sends **both** cards off the
 * board, so a deliberately losing placement is the adversary's only way to
 * remove a well-placed player card. A new rung between the winning set and the
 * draw/fallback ladder values that removal:
 * `net = SACRIFICE_ENEMY_STRENGTH_WEIGHT × enemy strength` plus the positional
 * value of the freed slot ({@link SACRIFICE_FRONT_SLOT_WEIGHT} at slot 0,
 * {@link SACRIFICE_LAST_SLOT_WEIGHT} at the last slot — denying the opponent's
 * end condition) minus {@link SACRIFICE_COST_WEIGHT} × the sacrificed card's
 * strength, and takes the sacrifice only when the net **exceeds**
 * {@link SACRIFICE_THRESHOLD}. The rung is gated to `instantFaceOff`: the two
 * shipped mechanics keep their documented ladder byte-identical
 * ({@link scoreSacrificePlacement} / {@link adversaryChooseSacrifice}).
 *
 * The module is deliberately renderer-free and pure. It sits on top of:
 * - {@link ./TheRisingState} — the shared-board `adversary-play`/draw helpers;
 * - {@link ./TheRisingRules.resolveBoardFaceOffs} — the end-of-board face-off
 *   resolution (the only place conflicts are scored);
 * - {@link ./TheRisingClock} — the death-date clock, advanced only when a
 *   board resolves.
 *
 * Every function is deterministic: the same state and seed yield the same
 * turns.
 *
 * @module TheRisingAdversary
 */

import { illegalAction, legalAction, type LegalityResult } from '@rule-engine';
import {
  ADVERSARIES,
  ROSTER,
  deathYear,
  type AdversaryDeck,
  type Roster,
} from './TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  RISING_FINAL_YEAR,
  RISING_START_YEAR,
  canDraw,
  drawCard,
  isValidSlotIndex,
  stackDepth,
  stackMembers,
  topOfStack,
  transition,
  type AdversaryPlacement,
  type RisingState,
} from './TheRisingState';
import {
  advanceClock,
  type ClockAdvanceResult,
  type ClockOptions,
} from './TheRisingClock';
import {
  boardCardAt,
  boardCardsCoexist,
  evaluateChronologicalBonus,
  evaluatePlacementGate,
  evaluateSupportBonus,
  figureToBoardCard,
  stateBoardToLoopBoard,
  type FaceOffResolution,
  type BoardCard,
  type LoopBoard,
} from './TheRisingRules';
import {
  getProgressionMechanic,
  type ProgressionMechanic,
} from './TheRisingProgression';
/** Options accepted by the adversary-turn helpers. */
export interface AdversaryTurnOptions extends ClockOptions {
  /** Deck to resolve adversary strengths from (defaults to {@link ADVERSARIES}). */
  readonly deck?: AdversaryDeck;
  /** Roster to resolve the paired-spirit strength from (defaults to {@link ROSTER}). */
  readonly roster?: Roster;
  /** Cost of one band of date misfit (defaults to {@link DATE_FIT_WEIGHT}). */
  readonly dateFitWeight?: number;
  /** Cost of one adjacent own-order violation (defaults to {@link ORDER_VIOLATION_PENALTY}). */
  readonly orderViolationPenalty?: number;
  /** Value of a clock-sweep block (defaults to {@link BLOCK_SWEEP_WEIGHT}). */
  readonly blockSweepWeight?: number;
  /** Value of a per-slot face-off denial (defaults to {@link BLOCK_FACEOFF_WEIGHT}). */
  readonly blockFaceoffWeight?: number;
  /**
   * Value of a **slot-0** contest or claim under `progressiveFaceOff`
   * (defaults to {@link SLOT_ZERO_CONTEST_WEIGHT}). Ignored under
   * `latestDeath`.
   */
  readonly slotZeroContestWeight?: number;
  /**
   * Value of a placement into the **last** slot under `progressiveFaceOff`
   * (defaults to {@link LAST_SLOT_PUSH_WEIGHT}). Ignored under `latestDeath`.
   */
  readonly lastSlotPushWeight?: number;
  /** Value per point of enemy strength a strategic sacrifice removes under
   * `instantFaceOff` (defaults to {@link SACRIFICE_ENEMY_STRENGTH_WEIGHT}).
   * Ignored under the shipped mechanics. */
  readonly sacrificeEnemyStrengthWeight?: number;
  /** Positional value of freeing the **front** slot (slot 0) via a strategic
   * sacrifice under `instantFaceOff` (defaults to
   * {@link SACRIFICE_FRONT_SLOT_WEIGHT}). Ignored under the shipped mechanics. */
  readonly sacrificeFrontSlotWeight?: number;
  /** Positional value of freeing the **last** slot (denying the opponent's
   * end condition) via a strategic sacrifice under `instantFaceOff` (defaults
   * to {@link SACRIFICE_LAST_SLOT_WEIGHT}). Ignored under the shipped
   * mechanics. */
  readonly sacrificeLastSlotWeight?: number;
  /** Cost per point of the sacrificed card's strength under `instantFaceOff`
   * (defaults to {@link SACRIFICE_COST_WEIGHT}). Ignored under the shipped
   * mechanics. */
  readonly sacrificeCostWeight?: number;
  /** The net a losing placement must **exceed** before a strategic sacrifice is
   * taken under `instantFaceOff` (defaults to {@link SACRIFICE_THRESHOLD}).
   * Ignored under the shipped mechanics. */
  readonly sacrificeThreshold?: number;
}

/** The number of timeline bands (one per board slot). */
export const TIMELINE_BAND_COUNT = BOARD_SLOT_COUNT;

/**
 * Default cost of **one band of date misfit** in the timeline score.
 *
 * Documented defaults for {@link scoreTimelinePlacement}:
 * - {@link DATE_FIT_WEIGHT} = 1
 * - {@link ORDER_VIOLATION_PENALTY} = 2 (an own-order violation costs more than
 *   one band)
 * - {@link BLOCK_FACEOFF_WEIGHT} = 2 (a denial outweighs one band)
 * - {@link BLOCK_SWEEP_WEIGHT} = 4 (a sweep outranks a denial)
 */
export const DATE_FIT_WEIGHT = 1;

/** Default cost of one adjacent own-order violation (see {@link DATE_FIT_WEIGHT}). */
export const ORDER_VIOLATION_PENALTY = 2;

/**
 * Default value of contesting or claiming **slot 0** under `progressiveFaceOff`
 * (RISE-0MVM8CT8O005U24O).
 *
 * Slot 0 is the front of the conveyor: a won contest there scores the winner
 * **both** cards (the `progressiveFaceOff` both-card rule), clears both cards
 * and shifts the timeline one step, and a shift can cascade further contests.
 * The adversary therefore weighs the front in both directions:
 *
 * - **Attacking** — a placement into a player-held slot 0 that the adversary
 *   would win scores +{@link SLOT_ZERO_CONTEST_WEIGHT} (it takes the both-card
 *   bonus and unblocks the timeline for a possible cascade).
 * - **Denying** — a placement into slot 0 the adversary would lose (or tie,
 *   since a tie is a player win) scores −{@link SLOT_ZERO_CONTEST_WEIGHT}: it
 *   hands the player the both-card bonus and a cascade.
 * - **Claiming** — a placement into an uncontested slot 0 scores
 *   +{@link SLOT_ZERO_CONTEST_WEIGHT}: holding the front denies the player the
 *   same bonus and keeps the pressure on the end condition.
 *
 * The clock is inert under `progressiveFaceOff`, so the sweep objective does
 * not exist on that path: a winning placement's only block component is the
 * per-slot face-off denial, and {@link BLOCK_SWEEP_WEIGHT} is not consulted.
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const SLOT_ZERO_CONTEST_WEIGHT = 3;

/**
 * Default value of a placement into the **last (rightmost) slot** under
 * `progressiveFaceOff` (RISE-0MVM8CT8O005U24O).
 *
 * Occupying the last slot is one half of the `progressiveFaceOff` end
 * condition (the opponent's hand at {@link HAND_CAP} with no legal placement
 * is the other), so the adversary pushes towards it: a placement there scores
 * +{@link LAST_SLOT_PUSH_WEIGHT}. Reaching the last slot also denies the player
 * the condition, so the value is symmetric and deterministic.
 *
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const LAST_SLOT_PUSH_WEIGHT = 3;

/**
 * Default value per point of **enemy** strength a strategic sacrifice removes
 * under `instantFaceOff` (RISE-0MVPXOELJ0039KAL, parent AC7).
 *
 * Under `instantFaceOff` **both** cards leave the board when a contested slot
 * resolves, so a deliberately **losing** placement is the adversary's only way
 * to get a well-placed player card removed. The sacrifice objective scores
 * that removal: the enemy card's base strength (weighted by this constant)
 * plus the positional value of the slot it frees ({@link SACRIFICE_FRONT_SLOT_WEIGHT}
 * at slot 0, {@link SACRIFICE_LAST_SLOT_WEIGHT} at the last slot — denying the
 * opponent's end condition) minus the sacrificed card's strength weighted by
 * {@link SACRIFICE_COST_WEIGHT}. The policy takes the sacrifice only when the
 * net **exceeds** {@link SACRIFICE_THRESHOLD}, so with the default weights it
 * never throws a card away for no net gain.
 *
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const SACRIFICE_ENEMY_STRENGTH_WEIGHT = 1;

/**
 * Default positional value of freeing the **front** slot (slot 0) via a
 * strategic sacrifice under `instantFaceOff` (RISE-0MVPXOELJ0039KAL, parent
 * AC7).
 *
 * Removing the player's front card keeps the player from pressing a slot-0
 * contest — under `instantFaceOff` winning slot 0 awards the both-card bonus
 * and shifts the conveyor forward — and frees the front for the adversary.
 *
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const SACRIFICE_FRONT_SLOT_WEIGHT = 2;

/**
 * Default positional value of freeing the **last** slot via a strategic
 * sacrifice under `instantFaceOff` (RISE-0MVPXOELJ0039KAL, parent AC7).
 *
 * Occupying the last slot is one half of the shared end condition, so a
 * sacrifice that removes the player's last-slot card **denies the opponent's
 * end condition** — the same lever as {@link LAST_SLOT_PUSH_WEIGHT} on the
 * `progressiveFaceOff` path.
 *
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const SACRIFICE_LAST_SLOT_WEIGHT = 3;

/**
 * Default cost per point of the **sacrificed** card's strength under
 * `instantFaceOff` (RISE-0MVPXOELJ0039KAL, parent AC7). The sacrificed card
 * leaves to the adversary's discard pile and never returns, so its base
 * strength is the price of the removal.
 *
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const SACRIFICE_COST_WEIGHT = 1;

/**
 * Default net a losing placement must **exceed** before the adversary makes a
 * strategic sacrifice under `instantFaceOff` (RISE-0MVPXOELJ0039KAL, parent
 * AC7). Zero means "only sacrifice for a strictly positive net gain": with the
 * default weights the adversary never throws a card away for no net gain, and
 * the exported constant is the documented balance lever every overridable
 * weight and this threshold tune together.
 */
export const SACRIFICE_THRESHOLD = 0;

/** Default value of a winning placement whose death year sweeps a player card (see {@link DATE_FIT_WEIGHT}). */
export const BLOCK_SWEEP_WEIGHT = 4;

/** Default value of a winning placement that denies an earlier-dated player card (see {@link DATE_FIT_WEIGHT}). */
export const BLOCK_FACEOFF_WEIGHT = 2;

/** One of the five half-open timeline bands a slot stands for. */
export interface TimelineBand {
  /** The band (and slot) index, 0 = earliest. */
  readonly index: number;
  /** The band's inclusive start year. */
  readonly startYear: number;
  /** The band's exclusive end year (the last band ends at {@link RISING_FINAL_YEAR}). */
  readonly endYear: number;
}

/** Clamp a year to the Rising clock's span. */
function clampClockYear(year: number): number {
  if (!Number.isFinite(year)) {
    return RISING_START_YEAR;
  }
  return Math.max(RISING_START_YEAR, Math.min(RISING_FINAL_YEAR, Math.trunc(year)));
}

/**
 * The boundary year that starts band `bandIndex` (`0`…{@link TIMELINE_BAND_COUNT}).
 *
 * Integer-safe: the remaining span is divided with integer flooring, so
 * consecutive bands meet exactly (`endYear` of one band equals the `startYear`
 * of the next) with no floating-point drift when the span does not divide
 * evenly by five. Clamped when the clock has reached {@link RISING_FINAL_YEAR}.
 */
export function timelineBandBoundary(clock: number, bandIndex: number): number {
  const start = clampClockYear(clock);
  const span = RISING_FINAL_YEAR - start;
  const index = Math.max(0, Math.min(TIMELINE_BAND_COUNT, Math.trunc(bandIndex)));
  return start + Math.floor((span * index) / TIMELINE_BAND_COUNT);
}

/**
 * The band a board slot stands for: five equal, half-open bands over the
 * **remaining** timeline `[clock, RISING_FINAL_YEAR]`, monotonic in slot index
 * (slot 0 earliest).
 */
export function slotTimelineBand(clock: number, slotIndex: number): TimelineBand {
  const index = Math.max(0, Math.min(TIMELINE_BAND_COUNT - 1, Math.trunc(slotIndex)));
  return {
    index,
    startYear: timelineBandBoundary(clock, index),
    endYear: timelineBandBoundary(clock, index + 1),
  };
}

/**
 * The band a death year falls into: `0` (earliest slot) to
 * `{@link TIMELINE_BAND_COUNT}`−1 (latest slot).
 *
 * Death years older than the clock clamp to the first band and years past 1916
 * clamp to the last; once the clock has reached 1916 every year reports band 0
 * (the remaining timeline is empty, so no placement can improve its date fit).
 */
export function timelineBandIndex(clock: number, deathYear: number): number {
  const start = clampClockYear(clock);
  if (RISING_FINAL_YEAR - start <= 0) {
    // The remaining timeline is empty once the clock has reached 1916: there is
    // no band left to improve, so every year reports the first band.
    return 0;
  }
  const year = clampClockYear(deathYear);
  for (let band = TIMELINE_BAND_COUNT - 1; band >= 1; band -= 1) {
    if (year >= timelineBandBoundary(clock, band)) {
      return band;
    }
  }
  return 0;
}

/**
 * The **signed** distance between a card's death-year band and a slot's band:
 * 0 for an exact band match, positive when the slot is later than the card's
 * band (an early card in a late slot) and negative when the slot is earlier
 * (a late card parked early — the denial lever).
 */
export function dateFitDistance(clock: number, deathYear: number, slotIndex: number): number {
  return slotTimelineBand(clock, slotIndex).index - timelineBandIndex(clock, deathYear);
}

/** The components of the timeline score for one hypothetical placement. */
export interface TimelinePlacementScore {
  /** Signed band distance (0 for an exact band match). */
  readonly dateFit: number;
  /** How many adjacent own pairs would decrease in death year after insertion. */
  readonly orderViolations: number;
  /** The strongest block the placement earns. */
  readonly block: 'sweep' | 'faceoff' | 'none';
  /** The weighted block value added to the score. */
  readonly blockValue: number;
  /** The mechanic the score was computed under (from the build-time flag). */
  readonly mechanic: ProgressionMechanic;
  /** The weighted slot-0 contest/claim value — zero under `latestDeath`. */
  readonly slotZeroValue: number;
  /** The weighted last-slot push value — zero under `latestDeath`. */
  readonly lastSlotValue: number;
  /** The combined weighted score; higher is better. */
  readonly score: number;
}

/** An option value when it is a finite number, else the documented default. */
function weightOption(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Count the adversary's adjacent slot pairs whose death years decrease. */
function ownOrderViolations(board: LoopBoard): number {
  let violations = 0;
  for (let slot = 0; slot + 1 < BOARD_SLOT_COUNT; slot += 1) {
    const left = boardCardAt(board, 'adversary', slot);
    const right = boardCardAt(board, 'adversary', slot + 1);
    if (left && right && left.deathYear > right.deathYear) {
      violations += 1;
    }
  }
  return violations;
}

/**
 * Score one hypothetical placement on the adversary's timeline objectives.
 *
 * `score = block value + slot-0 value + last-slot value −
 * DATE_FIT_WEIGHT × |date fit| − ORDER_VIOLATION_PENALTY × order violations`,
 * with every weight overridable through {@link AdversaryTurnOptions}. The
 * objective set is selected by the build-time progression mechanic
 * ({@link getProgressionMechanic}):
 *
 * - **`latestDeath`** — the clock block objectives: a **winning** placement
 *   that advances the sweep past a player card earns {@link BLOCK_SWEEP_WEIGHT}
 *   and a winning denial of an earlier-dated player card earns
 *   {@link BLOCK_FACEOFF_WEIGHT}. Block value is only earned by a **winning**
 *   placement: a lost slot removes nothing and cannot move the clock.
 * - **`progressiveFaceOff`** — the conveyor objectives: the clock is inert, so
 *   the sweep block is never earned (only the per-slot face-off denial still
 *   counts); a slot-0 placement scores {@link SLOT_ZERO_CONTEST_WEIGHT} by the
 *   winning/claiming/losing rule, and a placement into the last slot scores
 *   {@link LAST_SLOT_PUSH_WEIGHT} (RISE-0MVM8CT8O005U24O).
 *
 * Returns `null` for an illegal placement (occupied slot, unknown card, or a
 * contested slot whose two figures could never have been alive at the same
 * time): a non-coexisting contest is not a candidate the policy may rank, so
 * the date-band score can never resurrect one (RISE-0MVLFQGU7002K8KY).
 */
export function scoreTimelinePlacement(
  state: RisingState,
  slotIndex: number,
  adversaryId: string,
  options: AdversaryTurnOptions = {},
): TimelinePlacementScore | null {
  const evaluation = evaluateAdversaryPlacement(state, slotIndex, adversaryId, options);
  if (!evaluation || !evaluation.coexisting) {
    return null;
  }
  const deck = options.deck ?? ADVERSARIES;
  const roster = options.roster ?? ROSTER;
  const board = loopBoardWithPlacement(state, slotIndex, adversaryId, deck, roster);
  const candidate = boardCardAt(board, 'adversary', slotIndex);
  if (!candidate) {
    return null;
  }

  const mechanic: ProgressionMechanic = getProgressionMechanic();
  const progressive = mechanic === 'progressiveFaceOff';
  const dateFit = dateFitDistance(state.clock, candidate.deathYear, slotIndex);
  const orderViolations = ownOrderViolations(board);
  const playerCards = board.cards.filter((card) => card.side === 'player');
  const contested = boardCardAt(board, 'player', slotIndex);
  // Under `progressiveFaceOff` the clock is inert: a winning placement can
  // never sweep opponent cards, so the sweep block does not exist on that
  // path. The per-slot face-off denial still counts on both mechanics.
  const sweep =
    !progressive &&
    evaluation.winning &&
    playerCards.some(
      (card) => card.slotIndex !== slotIndex && card.deathYear < candidate.deathYear,
    );
  const denial =
    evaluation.winning && contested !== undefined && contested.deathYear < candidate.deathYear;
  const block: TimelinePlacementScore['block'] = sweep ? 'sweep' : denial ? 'faceoff' : 'none';
  const blockValue = progressive
    ? (denial ? weightOption(options.blockFaceoffWeight, BLOCK_FACEOFF_WEIGHT) : 0)
    : (sweep ? weightOption(options.blockSweepWeight, BLOCK_SWEEP_WEIGHT) : 0) +
      (denial ? weightOption(options.blockFaceoffWeight, BLOCK_FACEOFF_WEIGHT) : 0);

  // Slot-0 contention and the last-slot end-condition push (`progressiveFaceOff`
  // only). A slot-0 placement wins the front (both-card bonus + cascade), loses
  // it (the player takes the both-card bonus) or claims it uncontested; the
  // last slot is the end-condition trigger the adversary pushes towards.
  let slotZeroValue = 0;
  let lastSlotValue = 0;
  if (progressive) {
    if (slotIndex === 0) {
      slotZeroValue = contested
        ? evaluation.winning
          ? weightOption(options.slotZeroContestWeight, SLOT_ZERO_CONTEST_WEIGHT)
          : -weightOption(options.slotZeroContestWeight, SLOT_ZERO_CONTEST_WEIGHT)
        : weightOption(options.slotZeroContestWeight, SLOT_ZERO_CONTEST_WEIGHT);
    }
    if (slotIndex === BOARD_SLOT_COUNT - 1) {
      lastSlotValue = weightOption(options.lastSlotPushWeight, LAST_SLOT_PUSH_WEIGHT);
    }
  }

  const score =
    blockValue +
    slotZeroValue +
    lastSlotValue -
    weightOption(options.dateFitWeight, DATE_FIT_WEIGHT) * Math.abs(dateFit) -
    weightOption(options.orderViolationPenalty, ORDER_VIOLATION_PENALTY) * orderViolations;

  return {
    dateFit,
    orderViolations,
    block,
    blockValue,
    mechanic,
    slotZeroValue,
    lastSlotValue,
    score,
  };
}

/** The components of the strategic-sacrifice score for one losing placement. */
export interface SacrificePlacementScore {
  /** The board slot evaluated. */
  readonly slotIndex: number;
  /** The adversary card hypothetically sacrificed. */
  readonly adversaryId: string;
  /** The player card the placement would remove, or `null` when the slot is
   * not contested (nothing is removed, so no sacrifice exists). */
  readonly enemyCardId: string | null;
  /** The base strength of the enemy card removed. */
  readonly enemyStrength: number;
  /** The base strength of the sacrificed adversary card. */
  readonly sacrificedStrength: number;
  /** The weighted value of the removed enemy card
   * ({@link SACRIFICE_ENEMY_STRENGTH_WEIGHT} × enemy strength). */
  readonly enemyStrengthValue: number;
  /** The positional value of freeing the **front** slot (slot 0), or `0` for
   * any other slot ({@link SACRIFICE_FRONT_SLOT_WEIGHT}). */
  readonly frontSlotValue: number;
  /** The positional value of freeing the **last** slot — denying the
   * opponent's end condition (slot {@link BOARD_SLOT_COUNT}−1), or `0` for any
   * other slot ({@link SACRIFICE_LAST_SLOT_WEIGHT}). */
  readonly lastSlotValue: number;
  /** The weighted cost of the sacrificed card
   * ({@link SACRIFICE_COST_WEIGHT} × sacrificed strength). */
  readonly costValue: number;
  /** `enemyStrengthValue + frontSlotValue + lastSlotValue − costValue`. */
  readonly net: number;
  /** The activation threshold the net must **exceed** (defaults to
   * {@link SACRIFICE_THRESHOLD}). */
  readonly threshold: number;
  /** Whether the sacrifice is worth taking: `net > threshold`. */
  readonly worthIt: boolean;
  /** The mechanic the score was computed under (always `instantFaceOff` when
   * non-null — the shipped mechanics have no sacrifice objective). */
  readonly mechanic: ProgressionMechanic;
}

/**
 * Score one hypothetical **losing** placement on the strategic-sacrifice
 * objective (`instantFaceOff`, RISE-0MVPXOELJ0039KAL, parent AC7).
 *
 * Under `instantFaceOff` every resolved contested slot sees **both** cards
 * leave the board, so a losing placement removes the enemy card it contests.
 * The score values that removal:
 *
 * `net = SACRIFICE_ENEMY_STRENGTH_WEIGHT × enemy strength
 *        + SACRIFICE_FRONT_SLOT_WEIGHT (slot 0)
 *        + SACRIFICE_LAST_SLOT_WEIGHT (last slot — denying the opponent's end
 *          condition)
 *        − SACRIFICE_COST_WEIGHT × sacrificed strength`,
 *
 * with every weight and the threshold overridable through
 * {@link AdversaryTurnOptions}. The enemy card's base strength is read from the
 * same pure rules projection ({@link ./TheRisingRules.stateBoardToLoopBoard})
 * the face-off resolution uses, so the policy never duplicates the rules
 * arithmetic (there is no neighbour-support magnitude here — only the base
 * card the resolution would remove).
 *
 * Returns `null` when the mechanic is not `instantFaceOff`, the slot is not a
 * free adversary slot, the card is unknown, the placement is not gate-legal
 * (a contest by coexistence, an empty slot by the shared timeline order —
 * RISE-0MVPAAGM3008OJAB), or the placement is not a **coexisting losing**
 * contest — a winning placement or an uncontested slot has nothing to gain by
 * being read as a sacrifice.
 */
export function scoreSacrificePlacement(
  state: RisingState,
  slotIndex: number,
  adversaryId: string,
  options: AdversaryTurnOptions = {},
): SacrificePlacementScore | null {
  const mechanic = getProgressionMechanic();
  if (mechanic !== 'instantFaceOff') {
    return null;
  }
  const evaluation = evaluateAdversaryPlacement(state, slotIndex, adversaryId, options);
  if (!evaluation || !evaluation.coexisting || !evaluation.losing) {
    return null;
  }
  const board = stateBoardToLoopBoard(state, options.roster ?? ROSTER, options.deck ?? ADVERSARIES);
  if (!isGateLegalPlacement(state, board, slotIndex, adversaryId, options)) {
    return null;
  }
  const enemy = boardCardAt(board, 'player', slotIndex);
  const deck = options.deck ?? ADVERSARIES;
  const sacrificed = deck.find((candidate) => candidate.id === adversaryId);
  if (!sacrificed) {
    return null;
  }
  const enemyStrength = enemy?.strength ?? 0;
  const sacrificedStrength = sacrificed.strength;
  const enemyStrengthWeight = weightOption(
    options.sacrificeEnemyStrengthWeight,
    SACRIFICE_ENEMY_STRENGTH_WEIGHT,
  );
  const frontSlotWeight = weightOption(
    options.sacrificeFrontSlotWeight,
    SACRIFICE_FRONT_SLOT_WEIGHT,
  );
  const lastSlotWeight = weightOption(
    options.sacrificeLastSlotWeight,
    SACRIFICE_LAST_SLOT_WEIGHT,
  );
  const costWeight = weightOption(options.sacrificeCostWeight, SACRIFICE_COST_WEIGHT);
  const threshold = weightOption(options.sacrificeThreshold, SACRIFICE_THRESHOLD);
  const enemyStrengthValue = enemyStrengthWeight * enemyStrength;
  const frontSlotValue = slotIndex === 0 ? frontSlotWeight : 0;
  const lastSlotValue = slotIndex === BOARD_SLOT_COUNT - 1 ? lastSlotWeight : 0;
  const costValue = costWeight * sacrificedStrength;
  const net = enemyStrengthValue + frontSlotValue + lastSlotValue - costValue;
  return {
    slotIndex,
    adversaryId,
    enemyCardId: enemy?.cardId ?? null,
    enemyStrength,
    sacrificedStrength,
    enemyStrengthValue,
    frontSlotValue,
    lastSlotValue,
    costValue,
    net,
    threshold,
    worthIt: net > threshold,
    mechanic,
  };
}

/**
 * The deterministic strategic-sacrifice choice (`instantFaceOff` only,
 * RISE-0MVPXOELJ0039KAL, parent AC7): the best **losing** placement whose net
 * exceeds the documented threshold, or `null` when no sacrifice is worth
 * taking (or the mechanic is one of the two shipped ones).
 *
 * Candidates are restricted to ordered-legal, coexisting losing placements
 * ({@link scoreSacrificePlacement}), and ranked deterministically by net
 * (highest first), then the enemy strength removed (highest first), then the
 * lowest slot index, then the earliest death year of the sacrificed card, then
 * hand order — the same deterministic tie-break chain the rest of the policy
 * uses.
 */
export function adversaryChooseSacrifice(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): SacrificePlacementScore | null {
  if (getProgressionMechanic() !== 'instantFaceOff') {
    return null;
  }
  const deck = options.deck ?? ADVERSARIES;
  const hand = state.adversaryHand.length > 0 ? state.adversaryHand : state.adversaryDeck;
  const handOrder = new Map(hand.map((adversaryId, index) => [adversaryId, index]));
  let best: SacrificePlacementScore | null = null;
  for (const slotIndex of freeAdversarySlots(state)) {
    for (const adversaryId of hand) {
      const score = scoreSacrificePlacement(state, slotIndex, adversaryId, options);
      if (!score || !score.worthIt) {
        continue;
      }
      if (best === null || isBetterSacrifice(score, best, deck, handOrder)) {
        best = score;
      }
    }
  }
  return best;
}

/** Whether `candidate` outranks `current` within the sacrifice candidate set. */
function isBetterSacrifice(
  candidate: SacrificePlacementScore,
  current: SacrificePlacementScore,
  deck: AdversaryDeck,
  handOrder: ReadonlyMap<string, number>,
): boolean {
  if (candidate.net !== current.net) {
    return candidate.net > current.net;
  }
  if (candidate.enemyStrength !== current.enemyStrength) {
    return candidate.enemyStrength > current.enemyStrength;
  }
  if (candidate.slotIndex !== current.slotIndex) {
    return candidate.slotIndex < current.slotIndex;
  }
  const candidateDeath = deck.find((card) => card.id === candidate.adversaryId)?.dateRange.to ?? 0;
  const currentDeath = deck.find((card) => card.id === current.adversaryId)?.dateRange.to ?? 0;
  if (candidateDeath !== currentDeath) {
    return candidateDeath < currentDeath;
  }
  return (handOrder.get(candidate.adversaryId) ?? 0) < (handOrder.get(current.adversaryId) ?? 0);
}

/**
 * The deterministic slot the adversary plays to this round.
 *
 * The confirmed loop has no canonical layout; the adversary plays to the
 * lowest-index free slot for fallback placements (face-off-aware choices by
 * {@link adversaryChoosePlacement} may target higher slots that win).
 */
export function adversarySlot(
  state: RisingState,
): number | null {
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    if (stackDepth(state.board, slot, 'adversary') === 0) {
      return slot;
    }
  }
  return null;
}

/**
 * The deterministic action the adversary takes on its turn (F8, RISE-0MVBEJ3S8006YFHK).
 *
 * The policy is win-aware: whenever a placement in a free slot would win its
 * face-off (the adversary's resolved total, with the confirmed +1
 * chronological bonus applied on both sides, is strictly greater than the
 * player's), the adversary **places** — it never draws past a winning play.
 * Under `instantFaceOff` only, a **deliberate sacrifice** rung follows the
 * winning set: when a losing placement's sacrifice net (the enemy card's
 * strength plus the freed slot's positional value minus the sacrificed card's
 * cost, {@link scoreSacrificePlacement}) exceeds the documented threshold, the
 * adversary places the sacrifice even though a draw is legal — a decided loss
 * rather than an accident (RISE-0MVPXOELJ0039KAL, parent AC7). Otherwise it
 * draws while a draw is legal (deck non-empty, hand below {@link HAND_CAP}),
 * and only when it cannot draw does it place (into the least-bad free slot).
 * Losing placements happen as that last resort when every free slot loses
 * (and, under `instantFaceOff`, as a valued sacrifice before it). This forces
 * the capped draw-or-play cadence without any randomness: the same state
 * always yields the same decision, and the seeded deck (F4) drives the hand
 * the draw produces.
 */
export type AdversaryDecision = 'draw' | 'place' | 'discard';

/** What would happen if the adversary placed `adversaryId` at `slotIndex` now. */
export interface AdversaryPlacementEvaluation {
  /** The board slot evaluated. */
  readonly slotIndex: number;
  /** The adversary card hypothetically placed. */
  readonly adversaryId: string;
  /** The player's resolved total (`strength + chronological bonus + support
   * bonus`, exactly as {@link ./TheRisingRules.resolveBoardFaceOffs} computes
   * it; `null` when no player card sits there yet — no face-off exists to win
   * or lose). */
  readonly playerTotal: number | null;
  /** The adversary's resolved total (`strength + chronological bonus + support
   * bonus`, the same arithmetic as {@link ./TheRisingRules.resolveBoardFaceOffs}). */
  readonly adversaryTotal: number;
  /**
   * Whether the candidate and the player card already at the slot could have
   * been alive at the same time (their adult windows intersect). Always `true`
   * for an uncontested slot — there is no opponent to meet.
   *
   * A non-coexisting slot is not contestable: it is neither `winning` nor
   * `losing` (RISE-0MVLFQGU7002K8KY).
   */
  readonly coexisting: boolean;
  /** Whether the adversary would win the slot's face-off (strictly greater;
   * a tie is a player win). False when no player card sits at the slot or the
   * pair could never have coexisted. */
  readonly winning: boolean;
  /** Whether the adversary would lose the slot's face-off (tie included, since
   * a tie is a player win). False when no player card sits at the slot or the
   * pair could never have coexisted. */
  readonly losing: boolean;
}

/**
 * Evaluate a hypothetical adversary placement at a free slot, exactly as the
 * confirmed end-of-board resolution would: the +1 chronological bonus and the
 * supporting-actors bonus are applied on both sides through the **same**
 * shared helpers the resolver uses, and a tie is a player win. Evaluated
 * against the board **as it stands** with the candidate card inserted — the
 * player's card is the one currently sitting at the slot, so a slot with no
 * player card has no face-off (`playerTotal: null`, neither `winning` nor
 * `losing`).
 *
 * Policy/resolver parity (parent AC3): because both totals are built from
 * {@link ./TheRisingRules.evaluateChronologicalBonus} and
 * {@link ./TheRisingRules.evaluateSupportBonus} on the same full board, this
 * evaluation can never disagree with the totals the face-off will actually
 * use, whatever the support eligibility or rounding rules become.
 *
 * A contested slot whose two figures could never have been alive at the same
 * time is not contestable: `coexisting` is `false` and the slot is neither
 * winning nor losing (RISE-0MVLFQGU7002K8KY).
 *
 * Pure and deterministic: the same state and placement always yield the same
 * evaluation. Returns `null` when the slot is not a free adversary slot or the
 * card is unknown to the deck.
 */
export function evaluateAdversaryPlacement(
  state: RisingState,
  slotIndex: number,
  adversaryId: string,
  options: AdversaryTurnOptions = {},
): AdversaryPlacementEvaluation | null {
  if (!isValidSlotIndex(slotIndex)) {
    return null;
  }
  if (stackDepth(state.board, slotIndex, 'adversary') > 0) {
    return null;
  }
  const deck = options.deck ?? ADVERSARIES;
  const roster = options.roster ?? ROSTER;
  const adversary = deck.find((candidate) => candidate.id === adversaryId);
  if (!adversary) {
    return null;
  }

  const board = loopBoardWithPlacement(state, slotIndex, adversaryId, deck, roster);
  const playerCard = boardCardAt(board, 'player', slotIndex);
  const candidateCard = boardCardAt(board, 'adversary', slotIndex);
  const playerTotal = playerCard
    ? playerCard.strength +
      evaluateChronologicalBonus(board, 'player', slotIndex) +
      evaluateSupportBonus(board, 'player', slotIndex).bonus
    : null;
  const adversaryTotal =
    adversary.strength +
    evaluateChronologicalBonus(board, 'adversary', slotIndex) +
    evaluateSupportBonus(board, 'adversary', slotIndex).bonus;
  const coexisting =
    playerCard && candidateCard ? boardCardsCoexist(candidateCard, playerCard) : true;
  const winning =
    coexisting && playerTotal !== null && adversaryTotal > playerTotal;
  const losing =
    coexisting && playerTotal !== null && adversaryTotal <= playerTotal;
  return { slotIndex, adversaryId, playerTotal, adversaryTotal, coexisting, winning, losing };
}

/**
 * The board as it would be with `adversaryId` placed at `slotIndex` — the
 * current cards plus the hypothetical placement (the candidate replaces any
 * card that would sit in the slot).
 */
function loopBoardWithPlacement(
  state: RisingState,
  slotIndex: number,
  adversaryId: string,
  deck: AdversaryDeck,
  roster: Roster,
): LoopBoard {
  const cards: BoardCard[] = [];
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    if (!state.board[slot]) {
      continue;
    }
    stackMembers(state.board, slot, 'player').forEach((member, stackIndex) => {
      const spirit = roster.spirits.find(
        (candidate) => candidate.id === member.spiritId,
      );
      if (spirit) {
        cards.push(figureToBoardCard(spirit, 'player', slot, stackIndex));
      }
    });
    // The target slot's own adversary stack is replaced by the single
    // hypothetical placement (the candidate plays into the slot as it stands).
    if (slot !== slotIndex) {
      stackMembers(state.board, slot, 'adversary').forEach((member, stackIndex) => {
        const adversary = deck.find(
          (candidate) => candidate.id === member.adversaryId,
        );
        if (adversary) {
          cards.push(figureToBoardCard(adversary, 'adversary', slot, stackIndex));
        }
      });
    }
  }
  const candidate = deck.find((candidate) => candidate.id === adversaryId);
  if (candidate) {
    cards.push(figureToBoardCard(candidate, 'adversary', slotIndex));
  }
  return { cards };
}

/**
 * The deterministic draw-or-play decision for the adversary's next turn.
 *
 * Pure: decides from the state alone (the seeded deck order is what makes
 * the resulting hand deterministic).
 *
 * - **Place** when a placement in a free slot would win its face-off
 *   (AC2) — a winning play is never passed over for a draw.
 * - **Place** a deliberate sacrifice (RISE-0MVPXOELJ0039KAL, parent AC7) when
 *   the mechanic is `instantFaceOff` and a losing placement's net exceeds the
 *   documented sacrifice threshold — decided, not accidental. The rung is
 *   gated to `instantFaceOff`, so the shipped mechanics' ladder is unchanged.
 * - **Draw** when no placement can win and a draw is legal (AC3) — a draw
 *   only ever happens while there is no winning play and no likely winning
 *   play, hunting for a card that can.
 * - **Place** when it cannot draw (deck empty or hand at the cap): the
 *   fallback below still avoids Losing slots whenever a non-losing one
 *   exists (AC4).
 * - **Discard** when no hand card has a **legal ordered placement** at any
 *   free slot (RISE-0MVLJDY46000S9I7 AC5): the adversary's escape hatch — it
 *   discards the lowest-strength hand card so a draw is possible again. The
 *   discard only ever fires when a draw is impossible and placement is
 *   hopeless, so the win-first/draw cadence is otherwise unchanged.
 * - **Place** during the `grace` phase (RISE-0MVCG55LR0095AJJ AC2): the
 *   single final grace turn is placement-only, so `draw` is never chosen
 *   there even when a draw would otherwise be legal.
 */
export function adversaryDecision(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryDecision {
  // The grace turn is placement-only (RISE-0MVCG55LR0095AJJ AC2): the single
  // final grace placement is forced, so `draw` is never chosen during the
  // `grace` phase — even when the hand is below the cap and the deck holds a
  // card. An empty hand never reaches grace (the state machine resolves the
  // round immediately instead), so a grace state always has a placement.
  if (state.phase === 'grace') {
    // The grace turn is a single final action and drawing is illegal there
    // (placement-only). Coexistence plus ordered placement can leave the grace
    // hand with no legal slot at all; the single final action then resolves the
    // round **with no placement**, through the existing grace discard
    // transition (RISE-0MVLFNI8I004PK1B AC3/AC4) — the same end the empty-hand
    // grace path reaches, with no new phase and no draw
    // (RISE-0MVLKAMKJ0014Y8R AC3).
    return hasLegalOrderedAdversaryPlacement(state, options) ? 'place' : 'discard';
  }
  if (freeAdversarySlots(state).length === 0) {
    return 'place';
  }
  if (winningPlacements(state, options).length > 0) {
    return 'place';
  }
  // The strategic-sacrifice rung (RISE-0MVPXOELJ0039KAL, parent AC7) — the
  // minimum ladder change that permits a deliberate loss. It is gated to
  // `instantFaceOff` (both cards leave a resolved slot there, so a losing
  // placement removes the enemy card); under the shipped mechanics
  // `adversaryChooseSacrifice` is always `null` and the ladder is unchanged.
  if (adversaryChooseSacrifice(state, options) !== null) {
    return 'place';
  }
  if (state.adversaryDeck.length > 0 && state.adversaryHand.length < HAND_CAP) {
    return 'draw';
  }
  // No win, no draw: when no hand card has a legal ordered placement at any
  // free slot, the side's only progression is to discard (RISE-0MVLJDY46000S9I7
  // AC5) — the escape hatch that makes a draw legal again. Otherwise the
  // least-bad placement stands.
  if (!hasLegalOrderedAdversaryPlacement(state, options)) {
    return 'discard';
  }
  return 'place';
}

/** The slots the adversary could still play into (no adversary card yet). */
function freeAdversarySlots(state: RisingState): readonly number[] {
  return Array.from({ length: BOARD_SLOT_COUNT }, (_, slot) => slot).filter(
    (slot) => stackDepth(state.board, slot, 'adversary') === 0,
  );
}

/**
 * Whether `adversaryId` may be placed at `slotIndex` under the **single
 * placement gate** (RISE-0MVPAAGM3008OJAB; ordered placement
 * RISE-0MVLJDVY600636W9 AC2/AC3).
 *
 * Delegates to the shared gate ({@link evaluatePlacementGate}) on the pre-play
 * board, so the policy's candidate filter, the `adversary-play` transition and
 * the player's `canPlaceFromHand` agree by construction:
 *
 * - a slot the player already holds is a **face-off**, gated by coexistence
 *   alone — a coexisting contest is legal even when it leaves the combined
 *   shared timeline non-monotonic (the accepted trade-off);
 * - an **empty** slot keeps the combined projection
 *   ({@link stateBoardToLoopBoard}) in non-decreasing death-year order, exactly
 *   as the player's opening placements do (RISE-0MVNZXRMZ001EZTC).
 *
 * A card outside the supplied deck has no known death year and is therefore
 * unconstrained (matching the legacy strongest-into-lowest-free-slot escape —
 * the state machine rejects it later only if the shipped deck knows it).
 */
function isGateLegalPlacement(
  state: RisingState,
  board: LoopBoard,
  slotIndex: number,
  adversaryId: string,
  options: AdversaryTurnOptions,
): boolean {
  const deck = options.deck ?? ADVERSARIES;
  const adversary = deck.find((candidate) => candidate.id === adversaryId);
  if (!adversary) {
    return true;
  }
  const playerPlacement = topOfStack(state.board, slotIndex, 'player');
  const playerId = playerPlacement?.spiritId;
  const opposing = playerId
    ? (options.roster ?? ROSTER).spirits.find((candidate) => candidate.id === playerId) ?? null
    : null;
  return evaluatePlacementGate({
    board,
    slotIndex,
    candidate: adversary,
    contested: playerId !== undefined,
    opposing,
  }).legal;
}

/**
 * Every (free slot, hand card) placement that would win its face-off, in
 * deterministic order (slot ascending, then hand order).
 *
 * Only cards actually held in the hand are considered — a placement must be
 * played from the hand, and an empty hand can never produce a winning play
 * (drawing is preferred then, matching the pre-policy cadence). Gate-illegal
 * candidates — a non-coexisting contest, or an opening placement that would
 * break the timeline — are dropped here (RISE-0MVLJDVY600636W9 AC2): the policy
 * never reports a winning slot the transition would reject.
 */
function winningPlacements(
  state: RisingState,
  options: AdversaryTurnOptions,
): AdversaryPlacementEvaluation[] {
  const winners: AdversaryPlacementEvaluation[] = [];
  const board = stateBoardToLoopBoard(state);
  for (const slotIndex of freeAdversarySlots(state)) {
    for (const adversaryId of state.adversaryHand) {
      if (!isGateLegalPlacement(state, board, slotIndex, adversaryId, options)) {
        continue;
      }
      const evaluation = evaluateAdversaryPlacement(state, slotIndex, adversaryId, options);
      if (evaluation?.winning) {
        winners.push(evaluation);
      }
    }
  }
  return winners;
}

/**
 * Whether any hand card has a **gate-legal placement** at any free slot
 * (RISE-0MVLJDY46000S9I7 AC5; contested-vs-empty split
 * RISE-0MVPAAGM3008OJAB).
 *
 * A placement is gate-legal when the slot is free on the adversary side **and**
 * the single placement gate accepts it ({@link evaluatePlacementGate}): a
 * contest is decided by coexistence alone — so a winnable contemporary
 * face-off is never withheld because of an unrelated neighbour's date — and an
 * empty slot keeps the **shared timeline** — player and adversary cards
 * together — in non-decreasing death-year order left → right. Sharing the
 * helper is what makes the discard gate, the candidate ranking and the
 * player's highlights agree.
 *
 * A hand card outside the supplied deck has no known death year, so it is
 * treated as placeable (the legacy strongest-into-lowest-free-slot escape
 * places such cards today) — the discard branch only fires when every hand card
 * is genuinely unplaceable.
 */
export function hasLegalOrderedAdversaryPlacement(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): boolean {
  // An empty hand has nothing to discard: keep the pre-existing behavior
  // (the caller falls through to the placement attempt, which reports its
  // own no-card outcome). The discard branch only fires when there is a hand
  // card to discard.
  if (state.adversaryHand.length === 0) {
    return true;
  }
  const board = stateBoardToLoopBoard(state);
  for (const slotIndex of freeAdversarySlots(state)) {
    for (const adversaryId of state.adversaryHand) {
      if (isGateLegalPlacement(state, board, slotIndex, adversaryId, options)) {
        return true;
      }
    }
  }
  return false;
}

/** The outcome of the adversary drawing a card (F8 AC1). */
export interface AdversaryDrawResult {
  /** The next state (the original state when the draw was rejected). */
  readonly state: RisingState;
  /** Whether the draw was accepted. */
  readonly result: LegalityResult;
  /** The adversary id drawn into hand, or `null` when rejected. */
  readonly drawn: string | null;
}

/**
 * Draw the front card of the adversary's own seeded deck into its hand.
 *
 * Pure and free (no Memory/Insight economy — the confirmed loop draws for
 * nothing): a draw is legal while the deck holds a card and the hand is
 * below {@link HAND_CAP}. A rejected draw returns the original state with a
 * structured {@link LegalityResult}.
 */
export function adversaryDraw(state: RisingState): AdversaryDrawResult {
  const legality = canDraw(state.adversaryHand, state.adversaryDeck);
  if (!legality.legal) {
    return { state, result: legality, drawn: null };
  }
  const { hand, deck, drawn } = drawCard(state.adversaryHand, state.adversaryDeck);
  if (drawn === null) {
    return { state, result: legality, drawn: null };
  }
  return {
    state: {
      ...state,
      phase: 'draw',
      adversaryHand: hand,
      adversaryDeck: deck,
    },
    result: legality,
    drawn,
  };
}

/** A deterministic adversary placement choice: which card, which slot. */
export interface AdversaryChoice {
  /** The adversary id to play from hand. */
  readonly adversaryId: string;
  /** The board slot to play (a winning slot when one exists, otherwise the
   * least-bad free slot). */
  readonly slotIndex: number;
}

/**
 * The deterministic adversary discard choice (RISE-0MVLJDY46000S9I7 AC5).
 *
 * Picks the **lowest-strength** hand card, breaking ties by **hand order**
 * (the earliest hand card wins) — deterministic for a given state. A card
 * outside the supplied deck scores strength `0` (matching the legacy
 * placement escape's unknown-card treatment). Returns `null` when the hand is
 * empty.
 */
export function adversaryChooseDiscard(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): string | null {
  const deck = options.deck ?? ADVERSARIES;
  let best: string | null = null;
  let bestStrength = Number.POSITIVE_INFINITY;
  for (const adversaryId of state.adversaryHand) {
    const strength = deck.find((adversary) => adversary.id === adversaryId)?.strength ?? 0;
    if (strength < bestStrength) {
      best = adversaryId;
      bestStrength = strength;
    }
  }
  return best;
}

/**
 * The deterministic placement policy (RISE-0MVBEJ3S8006YFHK AC1/AC2/AC4,
 * refined by RISE-0MVEWCLVV006WN8L AC2/AC3/AC4/AC5).
 *
 * The win-first rule is unchanged: whenever an **ordered-legal** placement in a
 * free slot would win its face-off, the adversary plays the **winning set** —
 * and only when no placement can win does it fall back to the no-win ladder,
 * restricted to ordered-legal candidates (RISE-0MVLJDVY600636W9 AC2/AC3). On
 * the `instantFaceOff` path a **strategic sacrifice**
 * ({@link adversaryChooseSacrifice}, RISE-0MVPXOELJ0039KAL, parent AC7) is
 * consulted between the winning set and the fallback ladder: a losing
 * placement whose net exceeds the documented threshold is played
 * deliberately, so it outranks an uncontested slot. Under the shipped
 * mechanics the sacrifice choice is always `null` and the ladder is exactly
 * the shipped one. The ladder's rungs are explicit and consulted in order, a
 * rung being exhausted before the next is considered
 * (RISE-0MVLKAMKJ0014Y8R AC2):
 *
 * 1. an ordered-legal **coexisting winning** placement (a fight it can win);
 * 2. *(`instantFaceOff` only)* a **deliberate sacrifice** worth more than it
 *    costs;
 * 3. an ordered-legal placement into an **uncontested** slot (nothing to lose
 *    there);
 * 4. an ordered-legal **coexisting losing** placement (a possible fight it
 *    would lose — the last legal rung).
 *
 * A non-coexisting contested slot is never a rung: such a contest is
 * historically impossible, so the policy does not rank it at all. Inside each
 * rung the candidates are ranked by the weighted timeline score
 * {@link scoreTimelinePlacement} first, then the existing face-off margin
 * (winning rung) or strength (fallback rungs), then the lowest slot index, then
 * the earliest death year, then hand order — fully deterministic for a given
 * state (and therefore for a given seed).
 *
 * Returns `null` when the adversary side is already full or no hand card has
 * an ordered-legal placement (the caller's discard escape handles that case —
 * the policy never returns a slot the ordered `adversary-play` transition
 * would reject).
 */
export function adversaryChoosePlacement(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryChoice | null {
  const freeSlots = freeAdversarySlots(state);
  if (freeSlots.length === 0) {
    return null;
  }
  const deck = options.deck ?? ADVERSARIES;
  const hand = state.adversaryHand.length > 0 ? state.adversaryHand : state.adversaryDeck;
  const handOrder = new Map(hand.map((adversaryId, index) => [adversaryId, index]));
  const board = stateBoardToLoopBoard(state);

  // AC2: a placement wins somewhere — rank the winning set by the timeline
  // score first, then the resolved margin.
  const winners = winningPlacements(state, options);
  let bestWin: RankedPlacement | null = null;
  for (const evaluation of winners) {
    const ranked = rankPlacement(state, evaluation, handOrder, options);
    if (ranked === null) {
      continue;
    }
    if (bestWin === null || isMoreValuable(ranked, bestWin, 'winning')) {
      bestWin = ranked;
    }
  }
  if (bestWin !== null) {
    return { adversaryId: bestWin.evaluation.adversaryId, slotIndex: bestWin.evaluation.slotIndex };
  }

  // The deliberate-sacrifice rung (`instantFaceOff` only,
  // RISE-0MVPXOELJ0039KAL, parent AC7): a losing placement worth more than it
  // costs is played before the no-win fallback, so a valued removal is never
  // passed over for an uncontested slot. `null` under the shipped mechanics,
  // leaving their fallback ladder byte-identical.
  const sacrifice = adversaryChooseSacrifice(state, options);
  if (sacrifice !== null) {
    return { adversaryId: sacrifice.adversaryId, slotIndex: sacrifice.slotIndex };
  }

  // AC2 fallback ladder, in rung order: no winning placement, so an
  // **uncontested** free slot (nothing to lose there) outranks a
  // **coexisting contested** free slot (a losing face-off is the last legal
  // rung). A rung is exhausted before the next one is consulted, so a
  // higher-scoring losing slot can never outrank an uncontested slot; inside a
  // rung the existing timeline score, strength, slot and hand tie-breaks still
  // decide. Candidates are restricted to gate-legal placements
  // (`isGateLegalPlacement`: a contest by coexistence, an empty slot by the
  // shared timeline order, RISE-0MVPAAGM3008OJAB), and a non-coexisting
  // contested slot is not a rung at all — `rankLegalIn` drops it because the
  // gate rejects it and `evaluateAdversaryPlacement` reports
  // `coexisting: false` (RISE-0MVLJDVY600636W9 AC2/AC3,
  // RISE-0MVLKAMKJ0014Y8R AC2).
  const uncontestedSlots = freeSlots.filter(
    (slot) => stackDepth(state.board, slot, 'player') === 0,
  );
  const contestedSlots = freeSlots.filter(
    (slot) => stackDepth(state.board, slot, 'player') > 0,
  );
  const rankLegalIn = (slots: readonly number[]): RankedPlacement | null => {
    let best: RankedPlacement | null = null;
    for (const slotIndex of slots) {
      for (const adversaryId of hand) {
        if (!isGateLegalPlacement(state, board, slotIndex, adversaryId, options)) {
          continue;
        }
        const evaluation = evaluateAdversaryPlacement(state, slotIndex, adversaryId, options);
        if (!evaluation || !evaluation.coexisting) {
          continue;
        }
        const ranked = rankPlacement(state, evaluation, handOrder, options);
        if (ranked === null) {
          continue;
        }
        if (best === null || isMoreValuable(ranked, best, 'fallback')) {
          best = ranked;
        }
      }
    }
    return best;
  };
  // Rung 1 (uncontested) is fully resolved first, then rung 2 (coexisting
  // contested); only when neither holds an ordered-legal, coexisting placement
  // does the unknown-card escape below apply.
  const bestFallback = rankLegalIn(uncontestedSlots) ?? rankLegalIn(contestedSlots);
  if (bestFallback !== null) {
    return {
      adversaryId: bestFallback.evaluation.adversaryId,
      slotIndex: bestFallback.evaluation.slotIndex,
    };
  }

  // Legacy escape: hand cards outside the deck cannot be scored (their date
  // fit is unknown, so the gate treats them as unconstrained). Keep the
  // strongest-into-lowest-free-slot selection, but only over gate-legal
  // candidates — never an illegal slot (RISE-0MVLJDVY600636W9 AC2) and never a
  // non-coexisting contested slot (RISE-0MVLFQGU7002K8KY), both of which the
  // shared gate already excludes.
  for (const slotIndex of freeSlots) {
    let bestId: string | null = null;
    let bestStrength = -1;
    for (const adversaryId of hand) {
      if (!isGateLegalPlacement(state, board, slotIndex, adversaryId, options)) {
        continue;
      }
      const card = deck.find((candidate) => candidate.id === adversaryId);
      const strength = card?.strength ?? 0;
      if (strength > bestStrength) {
        bestStrength = strength;
        bestId = adversaryId;
      }
    }
    if (bestId !== null) {
      return { adversaryId: bestId, slotIndex };
    }
  }
  return null;
}

/** A placement ranked by the timeline score plus its documented tie-breaks. */
interface RankedPlacement {
  readonly evaluation: AdversaryPlacementEvaluation;
  readonly timeline: TimelinePlacementScore;
  readonly strength: number;
  readonly deathYear: number;
  readonly handIndex: number;
}

/** Rank one candidate placement (or `null` when its card is unknown to the deck). */
function rankPlacement(
  state: RisingState,
  evaluation: AdversaryPlacementEvaluation,
  handOrder: ReadonlyMap<string, number>,
  options: AdversaryTurnOptions,
): RankedPlacement | null {
  const timeline = scoreTimelinePlacement(state, evaluation.slotIndex, evaluation.adversaryId, options);
  if (timeline === null) {
    return null;
  }
  const deck = options.deck ?? ADVERSARIES;
  const card = deck.find((adversary) => adversary.id === evaluation.adversaryId);
  if (!card) {
    return null;
  }
  return {
    evaluation,
    timeline,
    strength: card.strength,
    deathYear: deathYear(card),
    handIndex: handOrder.get(evaluation.adversaryId) ?? 0,
  };
}

/**
 * Whether `candidate` outranks `current` within one candidate set.
 *
 * Winning set: score, then face-off margin, then lowest slot, then earliest
 * death year, then hand order. Fallback set: score, then strength, then lowest
 * slot, then earliest death year, then hand order.
 */
function isMoreValuable(
  candidate: RankedPlacement,
  current: RankedPlacement,
  set: 'winning' | 'fallback',
): boolean {
  if (candidate.timeline.score !== current.timeline.score) {
    return candidate.timeline.score > current.timeline.score;
  }
  if (set === 'winning') {
    const candidateMargin =
      candidate.evaluation.adversaryTotal - (candidate.evaluation.playerTotal ?? 0);
    const currentMargin =
      current.evaluation.adversaryTotal - (current.evaluation.playerTotal ?? 0);
    if (candidateMargin !== currentMargin) {
      return candidateMargin > currentMargin;
    }
  } else if (candidate.strength !== current.strength) {
    return candidate.strength > current.strength;
  }
  if (candidate.evaluation.slotIndex !== current.evaluation.slotIndex) {
    return candidate.evaluation.slotIndex < current.evaluation.slotIndex;
  }
  if (candidate.deathYear !== current.deathYear) {
    return candidate.deathYear < current.deathYear;
  }
  return candidate.handIndex < current.handIndex;
}

/** The outcome of the adversary playing its next card. */
export interface AdversaryPlayResult {
  /** The next state (the original state when the play was rejected). */
  readonly state: RisingState;
  /** Whether the play was accepted. */
  readonly result: LegalityResult;
  /** The adversary that was played, or `null` when rejected. */
  readonly adversaryId: string | null;
  /** The slot the adversary played to, or `null` when rejected. */
  readonly slotIndex: number | null;
  /** Adversary victory points gained by the play itself (always `0` — the own-play rule is retired). */
  readonly adversaryVpGained: number;
  /** The face-off the play triggered, or `null` when no player card sat at the slot. */
  readonly faceOff: FaceOffResolution | null;
  /** Adversary victory points gained from a won face-off. */
  readonly faceOffVpGained: number;
}

/**
 * Begin an adversary turn: play the next adversary card to a free board slot.
 *
 * Commits the strongest hand card ({@link adversaryChoosePlacement}) to the
 * lowest free board slot via the shared-board `adversary-play` transition.
 * **No face-off resolves here** — the confirmed loop awards conflicts only
 * at the end of the board ({@link ./TheRisingRules.resolveBoardFaceOffs}), so
 * `faceOff` is always `null` and a placement never scores on its own. The
 * turn leaves the state in the shared-board phase, closed by the caller once
 * the board resolves.
 *
 * Pure: a rejected play (wrong phase, no cards) returns the original state
 * untouched with a structured {@link LegalityResult}.
 */
export function beginAdversaryTurn(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryPlayResult {
  const choice = adversaryChoosePlacement(state, options);
  if (choice === null) {
    return {
      state,
      result: illegalAction('The board already holds an adversary card in every slot.'),
      adversaryId: null,
      slotIndex: null,
      adversaryVpGained: 0,
      faceOff: null,
      faceOffVpGained: 0,
    };
  }

  const { adversaryId, slotIndex } = choice;
  const deck = options.deck ?? ADVERSARIES;

  const placement: AdversaryPlacement = {
    adversaryId,
    eraId: adversaryEraId(adversaryId, deck),
  };
  const played = transition(state, { type: 'adversary-play', slotIndex, placement });
  if (!played.result.legal) {
    return {
      state,
      result: played.result,
      adversaryId: null,
      slotIndex,
      adversaryVpGained: 0,
      faceOff: null,
      faceOffVpGained: 0,
    };
  }

  // The adversary's own-play VP rule is retired (F8 AC4), and face-offs are
  // reserved for the end-of-board resolution — a placement never scores here.
  return {
    state: played.state,
    result: legalAction(),
    adversaryId,
    slotIndex,
    adversaryVpGained: 0,
    faceOff: null,
    faceOffVpGained: 0,
  };
}

function adversaryEraId(adversaryId: string, deck: AdversaryDeck): string {
  return deck.find((adversary) => adversary.id === adversaryId)?.eraId ?? '';
}

/**
 * The outcome of the adversary discarding a hand card (RISE-0MVLJDY46000S9I7
 * AC5).
 */
export interface AdversaryDiscardResult {
  /** The next state (the original state when the discard was rejected). */
  readonly state: RisingState;
  /** Whether the discard was accepted. */
  readonly result: LegalityResult;
  /** The adversary card discarded, or `null` when rejected. */
  readonly discarded: string | null;
}

/**
 * Discard the adversary's deterministic lowest-strength hand card to its
 * face-up discard pile.
 *
 * The discard consumes the turn (the state enters the `discard` phase until
 * `end-turn` settles it). Pure: a rejected discard (empty hand, wrong phase)
 * returns the original state untouched with a structured
 * {@link LegalityResult}.
 */
export function adversaryDiscardCard(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryDiscardResult {
  const adversaryId = adversaryChooseDiscard(state, options);
  if (adversaryId === null) {
    return {
      state,
      result: illegalAction('The adversary has no hand card to discard.'),
      discarded: null,
    };
  }
  const discarded = transition(state, { type: 'adversary-discard', adversaryId });
  if (!discarded.result.legal) {
    return { state, result: discarded.result, discarded: null };
  }
  return { state: discarded.state, result: legalAction(), discarded: adversaryId };
}

/** The outcome of closing the adversary turn. */
export interface AdversaryRoundClose {
  /** The next state (the original state when the round could not close). */
  readonly state: RisingState;
  /** Whether the round closed. */
  readonly result: LegalityResult;
  /** The clock advance for the completed round, or `null` when rejected. */
  readonly clock: ClockAdvanceResult | null;
}

/**
 * Close the adversary turn with the legacy band cadence.
 *
 * The confirmed loop advances the death-date clock only when the board
 * resolves; {@link playAdversaryRound} never moves the clock. This helper
 * remains a pure, reusable band-cadence step (one fixed band per completed
 * round) for legacy callers and direct unit tests, not the live loop.
 */
export function endAdversaryRound(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryRoundClose {
  const clock = advanceClock(state, options);
  return { state: clock.state, result: legalAction(), clock };
}

/**
 * The outcome of a whole headless adversary turn under the F8 policy
 * (plus the discard escape, RISE-0MVLJDY46000S9I7 AC5).
 *
 * The turn takes exactly one deterministic action: it either **draws** a card
 * from the adversary's own seeded deck into its hand (free, capped),
 * **places** the strongest hand card at the lowest free board slot (face-offs
 * stay reserved for the end-of-board resolution), or — when no hand card has
 * a legal ordered placement and no draw is legal — **discards** the
 * lowest-strength hand card. The clock never moves here.
 */
export interface AdversaryRoundResult {
  /** The state after the turn (the original state when it could not start). */
  readonly state: RisingState;
  /** Whether the whole turn succeeded. */
  readonly result: LegalityResult;
  /** Which deterministic action the policy chose. */
  readonly decision: AdversaryDecision;
  /** The draw, or `null` when the turn placed or discarded instead. */
  readonly draw: AdversaryDrawResult | null;
  /** The adversary play that opened the turn (`adversaryId: null` on a draw). */
  readonly play: AdversaryPlayResult;
  /** The turn's close, or `null` when the turn drew instead of placing. */
  readonly close: AdversaryRoundClose | null;
  /** The discard, or `null` when the turn drew or placed (RISE-0MVLJDY46000S9I7 AC5). */
  readonly discard: AdversaryDiscardResult | null;
}

/** A play-shaped result for a draw turn (no card was placed). */
function noAdversaryPlay(state: RisingState): AdversaryPlayResult {
  return {
    state,
    result: legalAction(),
    adversaryId: null,
    slotIndex: null,
    adversaryVpGained: 0,
    faceOff: null,
    faceOffVpGained: 0,
  };
}

/**
 * Run one whole headless adversary turn with the win-aware draw-or-play
 * policy (RISE-0MVBEJ3S8006YFHK).
 *
 * When {@link adversaryDecision} says **draw**, the turn draws the front card
 * of the adversary's seeded deck into its hand. When it says **place**, the
 * adversary commits its winning (or least-bad) placement via
 * {@link beginAdversaryTurn} (face-offs stay reserved for the end-of-board
 * resolution, so a placement never scores on its own). When it says
 * **discard** (RISE-0MVLJDY46000S9I7 AC5 — no hand card has a legal ordered
 * placement and no draw is legal), the turn discards the deterministic
 * lowest-strength hand card to the adversary's face-up pile. During the
 * `grace` phase the policy never draws (RISE-0MVCG55LR0095AJJ AC2): a legal
 * placement resolves the round, and when coexisting/ordered placement leaves no
 * legal slot the grace turn resolves the round **with no placement** via that
 * same discard transition (RISE-0MVLKAMKJ0014Y8R AC3) — no new state phase is
 * introduced, and the result mirrors the empty-hand resolution end state. **The
 * clock never moves here** — the confirmed death-date clock advances only when a
 * board resolves
 * ({@link ./TheRisingClock.advanceClockToLatestWinning}), so
 * `close` is always `null`.
 */
export function playAdversaryRound(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryRoundResult {
  const decision = adversaryDecision(state, options);
  if (decision === 'draw') {
    const draw = adversaryDraw(state);
    return {
      state: draw.state,
      result: draw.result,
      decision: 'draw',
      draw,
      play: noAdversaryPlay(draw.state),
      close: null,
      discard: null,
    };
  }
  if (decision === 'discard') {
    const discard = adversaryDiscardCard(state, options);
    return {
      state: discard.state,
      result: discard.result,
      decision: 'discard',
      draw: null,
      play: noAdversaryPlay(discard.state),
      close: null,
      discard,
    };
  }
  const play = beginAdversaryTurn(state, options);
  if (!play.result.legal) {
    return { state, result: play.result, decision: 'place', draw: null, play, close: null, discard: null };
  }
  return { state: play.state, result: play.result, decision: 'place', draw: null, play, close: null, discard: null };
}
