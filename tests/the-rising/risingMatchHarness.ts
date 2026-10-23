/**
 * 1916: The Rising — headless seeded match harness.
 *
 * A renderer-free driver that plays a whole confirmed-loop match from
 * {@link createInitialState} to a terminal game over, composing the same
 * public primitives the interactive turn controller uses
 * (`src/scenes/TheRisingTurnController.ts`):
 *
 *   player draw/place → adversary round ({@link playAdversaryRound}) →
 *   end-of-board resolution ({@link resolveBoardFaceOffs} +
 *   {@link advanceClockToLatestWinning} + {@link sweepBoardByClock} +
 *   {@link isConfirmedGameOver}).
 *
 * It exists so the end-to-end verification sweep (RISE-0MV9MDU8N006HC93, AC2)
 * can exercise full matches across many seeds at unit speed — asserting that a
 * seeded match always reaches a terminal end with no deadlock and no illegal
 * state transition — and so the balance question in AC3 (deck-exhaustion
 * cadence vs 1916 reachability) can be measured, not guessed.
 *
 * This module deliberately contains **no game rules**: every decision and every
 * outcome is delegated to the production modules. It only sequences their
 * public entry points exactly as the interactive loop does.
 *
 * @module risingMatchHarness
 */

import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  RISING_FINAL_YEAR,
  createInitialState,
  transition,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';
import { drawCard } from '../../src/TheRisingEconomy';
import { playAdversaryRound } from '../../src/TheRisingAdversary';
import {
  loopBoardToStateBoard,
  resolveBoardFaceOffs,
  stateBoardToLoopBoard,
} from '../../src/TheRisingRules';
import {
  advanceClockToLatestWinning,
  evaluateConfirmedMatchOutcome,
  isConfirmedGameOver,
  sweepBoardByClock,
  type ConfirmedMatchOutcome,
} from '../../src/TheRisingClock';
import { ROSTER } from '../../src/TheRisingContent';
import type { Seed } from '../../src/TheRisingContent';

/** Why a headless match stopped. */
export type HeadlessEndReason =
  | 'clock-1916'    /** The clock reached {@link RISING_FINAL_YEAR} after a board resolved. */
  | 'deck-exhausted' /** A draw deck ran out: the match ends by the confirmed
                    "deck runs out" rule (a side has cards left to place but no
                    deck left to draw from). */
  | 'stuck'         /** A transition was rejected — an internal hard-fail (never
                    expected on a clean match). */
  | 'turn-cap';     /** The safety iteration cap was reached (never a legal end). */

/** A complete, inspectable summary of one headless match. */
export interface HeadlessMatchSummary {
  /** The seed the match was created with. */
  readonly seed: Seed;
  /** Whether the match reached a terminal end (the `game-over` phase, or a
   * rule end such as deck exhaustion where the player has no legal action). */
  readonly gameOver: boolean;
  /** Why the match stopped. */
  readonly endReason: HeadlessEndReason;
  /** How many full boards resolved (each is one face-off + clock + sweep). */
  readonly boardsResolved: number;
  /** Player turns taken (the state machine's `turn` counter). */
  readonly turns: number;
  /** The Rising clock at the end. */
  readonly clock: number;
  /** The player's accumulated victory points. */
  readonly playerVp: number;
  /** The adversary's accumulated victory points. */
  readonly adversaryVp: number;
  /** Total board cards removed by face-off losers + the death sweep. */
  readonly cardsRemoved: number;
  /** The confirmed match outcome (most VP wins; a tie is a player win). */
  readonly outcome: ConfirmedMatchOutcome;
  /** Every illegal transition encountered (empty on a clean match). */
  readonly illegalTransitions: readonly string[];
  /**
   * The **highest winning-card death year** seen at any board resolution, taken
   * *before* the `CONFIRMED_CLOCK_MAX_STEP_YEARS` cap and the 1916 clamp
   * (the clock's start year when no board ever resolved). This is the **raw
   * cadence input** the confirmed clock is derived from
   * (RISE-0MVJZB2HT00239HH, AC1). It is reported for traceability only: the
   * balance target is measured on the **stored end clock** ({@link clock}),
   * which is what the cap and the clamp govern (AC3).
   */
  readonly latestWinningDeathYear: number;
  /** The clock advance of every board resolution, in resolution order. */
  readonly clockSteps: readonly number[];
}

/**
 * Whether every adversary slot holds a card — the case where the adversary has
 * no legal action and simply passes (mirrors the scene: the illegal round is
 * returned untouched and the player keeps playing until the board fills).
 */
function adversarySideFull(state: RisingState): boolean {
  return state.board.every((slot) => slot.adversary !== null);
}

/** Options accepted by {@link runHeadlessMatch}. */
export interface HeadlessMatchOptions {
  /** Safety cap on loop iterations (guards a genuine deadlock). Default 2000. */
  readonly maxTurns?: number;
  /** Explicit spirit draw deck order (defaults to the seeded roster shuffle). */
  readonly drawDeck?: readonly string[];
  /** Explicit starting hand (defaults to the first hand of the deck). */
  readonly startingHand?: readonly string[];
  /** Explicit adversary gameplay order (defaults to the seeded shuffle). */
  readonly adversaryDeck?: readonly string[];
  /** Explicit adversary starting hand (defaults to the first hand of the deck). */
  readonly adversaryHand?: readonly string[];
}

/**
 * The deterministic player decision for the next turn, mirroring the
 * adversary's `adversaryDecision`/`adversaryChoosePlacement`:
 *
 * - when the player's side of the board is **full**, the only progression is to
 *   **draw** — a **pass** that hands the round to the adversary (the real scene
 *   triggers the adversary round on every settled player action); at the hand
 *   cap even that is impossible, so the action is a plain **pass** (the
 *   adversary's side cannot also be full after a resolution — a contested slot
 *   keeps only its winner — so the round can always progress);
 * - otherwise **draw** while the hand cannot yet fill the player's unfilled
 *   slots and a draw is legal (deck non-empty, hand below {@link HAND_CAP});
 * - otherwise **place** the strongest hand card at the lowest free player slot.
 *
 * Returns `'stuck'` only when the deck and the hand are both exhausted while
 * the player still has an unfilled slot — a genuine "draw deck runs out" end
 * (the confirmed rule), not a stall.
 *
 * **Tableau carry-over (RISE-0MVKU0XAY0082QO6).** Since the 300-year step cap
 * (RISE-0MVKU0ULC004MH6X) matches last three or more boards, the death sweep
 * leaves surviving cards on the board, so a side can still be full when the
 * next round starts. The player then has no placement; drawing is the pass and
 * at the hand cap the action is a bare pass. Without it the harness reported a
 * false "deck exhaustion" (8/1,000 matches, hand at cap with 56 cards left in
 * the deck).
 */
function playerDecision(state: RisingState): 'draw' | 'place' | 'pass' | 'stuck' {
  const unfilled = state.board.filter((slot) => slot.player === null).length;
  const canDraw = state.drawDeck.length > 0 && state.hand.length < HAND_CAP;

  if (unfilled === 0) {
    return canDraw ? 'draw' : 'pass';
  }
  if (state.hand.length === 0) {
    return canDraw ? 'draw' : 'stuck';
  }
  if (canDraw && state.hand.length < unfilled) {
    return 'draw';
  }
  return 'place';
}

/** The player's strongest hand card, or `null` when the hand is empty. */
function playerChooseCard(state: RisingState): string | null {
  let bestId: string | null = null;
  let bestStrength = -1;
  for (const spiritId of state.hand) {
    const strength = ROSTER.spirits.find((spirit) => spirit.id === spiritId)?.strength ?? 0;
    if (strength > bestStrength) {
      bestStrength = strength;
      bestId = spiritId;
    }
  }
  return bestId;
}

/** The lowest board slot with no player card, or `-1` when the player side is full. */
function lowestFreePlayerSlot(state: RisingState): number {
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    if (state.board[slot]?.player === null) {
      return slot;
    }
  }
  return -1;
}

/** Build a committed placement record for a hand spirit. */
function placementFor(spiritId: string): SpiritPlacement {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
  return {
    spiritId,
    eraId: spirit?.eraId ?? '',
    year: spirit?.dateRange.from ?? 0,
  };
}

/** The result of resolving a full board through the confirmed-loop primitives. */
interface BoardResolutionStep {
  readonly state: RisingState;
  readonly gameOver: boolean;
  /** Cards removed from the board by this resolution (losers + death sweep). */
  readonly cardsRemoved: number;
  /** The raw latest winning-card death year (before the 1916 clamp). */
  readonly latestWinningDeathYear: number;
  /** The clock advance this resolution applied (never negative). */
  readonly clockStep: number;
}

/**
 * Resolve a full board exactly as `TheRisingTurnController.computeBoardResolution`
 * does: per-slot face-offs, VP accrual, the monotonic death-date clock advance,
 * the death sweep and the game-over check. Pure.
 */
function resolveBoard(state: RisingState): BoardResolutionStep {
  const loopBoard = stateBoardToLoopBoard(state);
  const resolution = resolveBoardFaceOffs(loopBoard);
  const latestWinningDeathYear =
    resolution.winningDeathYears.length > 0
      ? Math.max(...resolution.winningDeathYears)
      : state.clock;
  const clock = advanceClockToLatestWinning(state.clock, resolution.winningDeathYears);
  const swept = sweepBoardByClock(resolution.swept, clock);
  const gameOver = isConfirmedGameOver(clock, state.drawDeck.length, state.adversaryDeck.length);
  const cardsRemoved = loopBoard.cards.length - swept.cards.length;
  return {
    state: {
      ...state,
      phase: gameOver ? 'game-over' : 'idle',
      board: loopBoardToStateBoard(swept, state.board),
      playerVp: state.playerVp + resolution.playerVpGained,
      adversaryVp: state.adversaryVp + resolution.adversaryVpGained,
      clock,
      gameOver,
    },
    gameOver,
    cardsRemoved,
    latestWinningDeathYear,
    clockStep: clock - state.clock,
  };
}

/** Derive the terminal end reason from a finished state. */
function endReasonOf(state: RisingState): HeadlessEndReason {
  return state.clock >= RISING_FINAL_YEAR ? 'clock-1916' : 'deck-exhausted';
}

/**
 * Play one complete headless match for `seed`.
 *
 * The loop mirrors the interactive round: one player action followed by one
 * adversary round; whichever fills the shared board triggers the end-of-board
 * resolution immediately, ending the match when the clock reaches 1916 or a
 * draw deck is exhausted. Every transition is checked for legality and the
 * loop is bounded by `maxTurns`, so a genuine deadlock is reported as
 * `'stuck'`/`'turn-cap'` rather than hanging.
 */
export function runHeadlessMatch(
  seed: Seed,
  options: HeadlessMatchOptions = {},
): HeadlessMatchSummary {
  const maxTurns = options.maxTurns ?? 2000;
  let state = createInitialState({
    seed,
    ...(options.drawDeck !== undefined ? { drawDeck: options.drawDeck } : {}),
    ...(options.startingHand !== undefined ? { startingHand: options.startingHand } : {}),
    ...(options.adversaryDeck !== undefined ? { adversaryDeck: options.adversaryDeck } : {}),
    ...(options.adversaryHand !== undefined ? { adversaryHand: options.adversaryHand } : {}),
  });
  const illegalTransitions: string[] = [];
  const clockSteps: number[] = [];
  let latestWinningDeathYear = state.clock;
  let boardsResolved = 0;
  let cardsRemoved = 0;
  let endReason: HeadlessEndReason = 'turn-cap';
  let guard = 0;

  while (guard < maxTurns) {
    guard += 1;

    // ── Player action: draw or place (one action) ──
    if ((process.env.TRACE_FULL)) {
      const unfilled = state.board.filter((slot) => slot.player === null).length;
      const advUnfilled = state.board.filter((slot) => slot.adversary === null).length;
      console.error(`TOP guard=${guard} turn=${state.turn} phase=${state.phase} plUnfilled=${unfilled} advUnfilled=${advUnfilled} hand=${state.hand.length} deck=${state.drawDeck.length} advHand=${state.adversaryHand.length} advDeck=${state.adversaryDeck.length} clock=${state.clock}`);
    }
    const decision = playerDecision(state);
    if (decision === 'pass') {
      // The player's side is full and the hand is at its cap: no placement is
      // possible and no draw is legal, so the action is a pass that hands the
      // round to the adversary (symmetrical with the adversary's own full-side
      // pass below). A rejected transition or the turn cap here would be a
      // deadlock, so the loop never reaches the `stuck` path on a clean match.
      if ((process.env.TRACE_PASS)) {
        console.error(`PASS seed=${seed} turn=${state.turn} clock=${state.clock} hand=${state.hand.length} deck=${state.drawDeck.length}`);
      }
    } else if (decision === 'stuck') {
      if ((process.env.TRACE_STUCK)) {
        const unfilled = state.board.filter((slot) => slot.player === null).length;
        console.error(`STUCK seed=${seed} phase=${state.phase} turn=${state.turn} unfilled=${unfilled} hand=${state.hand.length} deck=${state.drawDeck.length} adversaryHand=${state.adversaryHand.length} adversaryDeck=${state.adversaryDeck.length} clock=${state.clock} pvp=${state.playerVp} avp=${state.adversaryVp}`);
      }
      // The hand and the draw deck are both exhausted while the player still
      // has an unfilled slot: the confirmed loop ends the match "when a draw
      // deck runs out", so this is a legitimate deck-exhaustion end decided by
      // the current victory-point totals — NOT an internal hard-fail (kept
      // distinct from a rejected-transition deadlock).
      endReason = 'deck-exhausted';
      break;
    }
    if (decision === 'draw') {
      const drawn = drawCard(state);
      if (!drawn.result.legal) {
        illegalTransitions.push(`player draw rejected: ${drawn.result.reason ?? 'unknown'}`);
        endReason = 'stuck';
        break;
      }
      state = drawn.state;
    } else if (decision === 'place') {
      const spiritId = playerChooseCard(state);
      const slotIndex = lowestFreePlayerSlot(state);
      if (spiritId === null || slotIndex < 0) {
        illegalTransitions.push(
          'player cannot act: no hand card to place while the player side of the board is not full.',
        );
        endReason = 'stuck';
        break;
      }
      const placed = transition(state, {
        type: 'place-spirit',
        slotIndex,
        placement: placementFor(spiritId),
      });
      if (!placed.result.legal) {
        illegalTransitions.push(`player place rejected: ${placed.result.reason ?? 'unknown'}`);
        endReason = 'stuck';
        break;
      }
      state = placed.state;
    }

    // A player play may fill the board and resolve immediately.
    if (state.phase === 'board-resolution') {
      const step = resolveBoard(state);
      state = step.state;
      boardsResolved += 1;
      cardsRemoved += step.cardsRemoved;
      clockSteps.push(step.clockStep);
      latestWinningDeathYear = Math.max(latestWinningDeathYear, step.latestWinningDeathYear);
    }
    if (state.gameOver) {
      endReason = endReasonOf(state);
      break;
    }

    // ── Adversary round: one deterministic draw or place ──
    const round = playAdversaryRound(state);
    if (!round.result.legal) {
      if (adversarySideFull(round.state)) {
        // The adversary has filled its side: there is no legal action, so it
        // passes and the player keeps filling the board (the real scene
        // returns the illegal round untouched and the player acts again).
        // Continue with the same state — not a deadlock.
        if (state.phase === 'draw' || state.phase === 'place') {
          const ended = transition(state, { type: 'end-turn' });
          if (!ended.result.legal) {
            illegalTransitions.push(`end-turn rejected: ${ended.result.reason ?? 'unknown'}`);
            endReason = 'stuck';
            break;
          }
          state = ended.state;
        }
        continue;
      }
      illegalTransitions.push(`adversary round rejected: ${round.result.reason ?? 'unknown'}`);
      endReason = 'stuck';
      break;
    }
    state = round.state;

    if (state.phase === 'board-resolution') {
      const step = resolveBoard(state);
      state = step.state;
      boardsResolved += 1;
      cardsRemoved += step.cardsRemoved;
      clockSteps.push(step.clockStep);
      latestWinningDeathYear = Math.max(latestWinningDeathYear, step.latestWinningDeathYear);
    }
    if (state.gameOver) {
      endReason = endReasonOf(state);
      break;
    }

    // ── Settle the round back to idle so the player may act again ──
    if (state.phase === 'draw' || state.phase === 'place') {
      const ended = transition(state, { type: 'end-turn' });
      if (!ended.result.legal) {
        illegalTransitions.push(`end-turn rejected: ${ended.result.reason ?? 'unknown'}`);
        endReason = 'stuck';
        break;
      }
      state = ended.state;
    }
  }

  return {
    seed,
    gameOver: state.gameOver || endReason === 'clock-1916' || endReason === 'deck-exhausted',
    endReason,
    boardsResolved,
    turns: state.turn,
    clock: state.clock,
    playerVp: state.playerVp,
    adversaryVp: state.adversaryVp,
    cardsRemoved,
    outcome: evaluateConfirmedMatchOutcome(state.playerVp, state.adversaryVp),
    illegalTransitions,
    latestWinningDeathYear,
    clockSteps,
  };
}

/**
 * Cadence statistics for a batch of headless matches
 * (RISE-0MVJZB2HT00239HH, AC1).
 *
 * Pure aggregation over {@link HeadlessMatchSummary} values — it measures the
 * confirmed loop's cadence, it does not change it.
 *
 * **Overshoot semantics (RISE-0MVKU0XAY0082QO6, AC3).** `overshootMatches` /
 * `overshootRate` count matches whose **stored end clock** is after
 * {@link RISING_FINAL_YEAR} — the accepted decision's definition
 * (`docs/balance/confirmed-clock-cadence-decision.md`, finding 4) and the
 * retune target (0% after the 1916 clamp). `rawOvershootMatches` /
 * `rawOvershootRate` count the **raw cadence input** — matches whose latest
 * winning-card death year is after 1916 — which neither the 300-year step cap
 * nor the clamp can change; they are reported for traceability, not as a
 * balance target.
 */
export interface CadenceSummary {
  /** How many matches were aggregated. */
  readonly matches: number;
  /** Mean boards resolved per match. */
  readonly averageBoards: number;
  /** Median boards resolved per match. */
  readonly medianBoards: number;
  /** How many matches ended per reason. */
  readonly endReasons: Readonly<Record<HeadlessEndReason, number>>;
  /** Matches that ended at the 1916 clock cap. */
  readonly clockCapMatches: number;
  /** Matches that ended by deck exhaustion. */
  readonly deckExhaustedMatches: number;
  /** Matches whose **stored end clock** is after 1916 (the balance target). */
  readonly overshootMatches: number;
  /** Share of matches whose stored end clock is after 1916, in `[0, 1]`. */
  readonly overshootRate: number;
  /** Matches whose **raw** latest winning death year is after 1916 (the input). */
  readonly rawOvershootMatches: number;
  /** Share of matches whose raw latest winning death year is after 1916. */
  readonly rawOvershootRate: number;
  /** Mean per-board clock advance across every board resolved. */
  readonly averageClockStep: number;
  /** Largest single-board clock advance. */
  readonly maxClockStep: number;
  /** 95th-percentile single-board clock advance. */
  readonly p95ClockStep: number;
}

/** Round to `places` decimals (avoids float noise in reported figures). */
function round(value: number, places = 4): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/** A percentile (`p` in `[0, 1]`) of an ascending-sorted numeric sample. */
function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index] ?? 0;
}

/** Aggregate cadence statistics across a batch of headless matches. */
export function summariseCadence(
  summaries: readonly HeadlessMatchSummary[],
): CadenceSummary {
  const matches = summaries.length;
  const boards = summaries.map((summary) => summary.boardsResolved).sort((a, b) => a - b);
  const steps = summaries.flatMap((summary) => [...summary.clockSteps]).sort((a, b) => a - b);
  const endReasons: Record<HeadlessEndReason, number> = {
    'clock-1916': 0,
    'deck-exhausted': 0,
    stuck: 0,
    'turn-cap': 0,
  };
  for (const summary of summaries) {
    endReasons[summary.endReason] += 1;
  }
  const overshootMatches = summaries.filter(
    (summary) => summary.clock > RISING_FINAL_YEAR,
  ).length;
  const rawOvershootMatches = summaries.filter(
    (summary) => summary.latestWinningDeathYear > RISING_FINAL_YEAR,
  ).length;
  const totalSteps = steps.reduce((total, step) => total + step, 0);
  const medianBoards =
    matches === 0
      ? 0
      : matches % 2 === 1
        ? (boards[(matches - 1) / 2] ?? 0)
        : ((boards[matches / 2 - 1] ?? 0) + (boards[matches / 2] ?? 0)) / 2;

  return {
    matches,
    averageBoards: matches === 0 ? 0 : round(boards.reduce((total, count) => total + count, 0) / matches),
    medianBoards: round(medianBoards),
    endReasons,
    clockCapMatches: endReasons['clock-1916'],
    deckExhaustedMatches: endReasons['deck-exhausted'],
    overshootMatches,
    overshootRate: matches === 0 ? 0 : round(overshootMatches / matches),
    rawOvershootMatches,
    rawOvershootRate: matches === 0 ? 0 : round(rawOvershootMatches / matches),
    averageClockStep: steps.length === 0 ? 0 : round(totalSteps / steps.length, 2),
    maxClockStep: steps.length === 0 ? 0 : (steps[steps.length - 1] ?? 0),
    p95ClockStep: percentile(steps, 0.95),
  };
}
