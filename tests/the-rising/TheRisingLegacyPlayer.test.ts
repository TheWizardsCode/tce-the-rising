/**
 * 1916: The Rising — the **legacy constructive player** pinned before the
 * reference player swaps (RISE-0MW3N3ITE0074B1R, the test-first half of
 * RISE-0MW3GUJUA000XKGB AC4).
 *
 * The harness's seeded reference player is **constructive**: on every placement
 * turn it plays exactly one card — the earliest-dated hand card that the shared
 * placement gate accepts, into the lowest gate-legal player-free slot — and it
 * never reinforces a slot it already holds. That policy is why the deep-stack
 * contest trigger is structurally unreachable on the committed batch
 * (`contestStacks = 0`, `deepContestPlacements = 0`), and the parent item
 * replaces it with a strategic player that stacks.
 *
 * This file exists so the replacement cannot silently move the historical
 * baseline: it makes the constructive semantics, the measured zero and the
 * batches the constructive player reproduces **executable**, before the swap.
 * Everything here is green on today's tree because it pins behaviour that
 * already exists; nothing in `src/` is changed.
 *
 * The specs come in three blocks:
 *
 * 1. **Semantics (AC1).** A whole-match replay of named seeds re-drives the
 *    player side independently, using a local replica of the constructive
 *    policy built only from the public `src/` surface (the harness exposes no
 *    per-turn decision seam and this item adds none). The replica's player-side
 *    state must equal the harness's at every settled turn and at the match end,
 *    and every placement it makes must be a single card into a player-free slot
 *    — so a change to "one card per turn", "never reinforce", or
 *    "earliest-dated into the lowest legal slot" fails here.
 * 2. **Reproduction (AC2).** The committed `docs/balance/rising-sweep-*` JSON
 *    pairs are read (never re-derived by hand — mirroring
 *    `rising-cadence-evidence.test.ts`) and the harness is re-run on the same
 *    250 seeds under the **legacy conditioning** described below. The batches
 *    whose measuring tree shares today's constructive semantics are reproduced
 *    exactly; the current deterministic legacy baseline is pinned for both
 *    mechanics so the swap cannot move it silently.
 * 3. **The measured zero (AC3).** On the same batch, no adversary placement is
 *    a multi-card play and no player stack ever forms, which is exactly why the
 *    documented `contestStacks = 0` / `deepContestPlacements = 0` is measured
 *    zero rather than a false green.
 *
 * ## Legacy conditioning
 *
 * Two post-measurement changes mean a bare re-run no longer matches the older
 * committed payloads; both are pinned off, which is what "reproduce the batch
 * as the constructive player measured it" means:
 *
 * - **The face-off support-sweep ruleset** (`setFaceOffSupportSweepOverride`
 *   via {@link pinLegacySupportSweep}) landed after the older sweeps; the
 *   legacy corpus was measured with the pre-sweep ruleset.
 * - **The denial rung** (`DENIAL_NET_THRESHOLD`) landed with
 *   RISE-0MW3GUQKX004W74K. Running it inert (`denialThreshold: 5`, the first
 *   value at which it never fires — see the retune table in
 *   `docs/balance/ai-contest-stacking-decision.md`) reproduces the pre-wiring
 *   adversary pricing the historical batches recorded.
 *
 * ## What reproduces, and what is recorded drift
 *
 * The tree has moved since the `*-final-tree` (`fc36b55`, 2026-11-03) and
 * `*-ai-contest` (`cec19ff`, 2026-11-05) payloads were generated: the ordered
 * placement/discard slices, the rules/state work that followed and the
 * support-sweep fold all changed the figures those trees recorded. The
 * committed batch whose measuring tree **does** share today's constructive
 * semantics is `rising-sweep-250-progressiveFaceOff-first-occupied-shift`
 * (`fee408e`, 2026-11-06), and that one is reproduced **exactly**, group by
 * group. For the `*-final-tree` / `*-ai-contest` pairs the reproducible figures
 * are pinned (the `progressiveFaceOff` end split and the clean-escape zeroes),
 * and the current `instantFaceOff` baseline — for which no committed batch
 * matches any more, as
 * `ai-contest-stacking-decision.md` already records ("the recorded 0.29 is not
 * reproducible on the current tree") — is pinned as a deterministic figure so
 * the swap cannot move it silently either. History is annotated, never
 * rewritten: the committed payloads are only read here.
 *
 * When the strategic player lands (RISE-0MW3N3JJL007L46P) this file is
 * re-pointed to the explicit `'legacy-single'` profile and must keep passing
 * unchanged in every figure, which is what makes the definition executable.
 *
 * @module TheRisingLegacyPlayer
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { buildReport, type ReportOptions } from '../../scripts/rising-cadence-report';
import { DEEP_STACK_THRESHOLD } from '../../src/TheRisingAdversary';
import { drawCard } from '../../src/TheRisingEconomy';
import { ADVERSARIES, ROSTER, deathYear } from '../../src/TheRisingContent';
import type { Seed } from '../../src/TheRisingContent';
import {
  getProgressionMechanic,
  setProgressionMechanicOverride,
  type ProgressionMechanic,
} from '../../src/TheRisingProgression';
import {
  evaluatePlacementGate,
  evaluateProgressiveEndCondition,
  foldImmediateResolution,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
} from '../../src/TheRisingRules';
import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  createInitialState,
  topOfStack,
  transition,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';
import {
  runHeadlessMatch,
  runHeadlessSweep,
  sweepSeeds,
  type HeadlessSweepSummary,
} from './risingMatchHarness';
import { pinLegacyAttrition } from './attritionConditioning';
import { pinLegacySupportSweep } from './supportSweepConditioning';
import { pinLegacyLoserAttenuation } from './loserAttenuationConditioning';

// The legacy face-off ruleset (see the module header) applies to every spec in
// this file: the corpus being reproduced was measured before the support-sweep
// fold, so the pin is part of the definition, not a test convenience.
pinLegacySupportSweep();
pinLegacyAttrition();
pinLegacyLoserAttenuation();

/** The committed batch the sweeps replay (`rising-sweep-0` … `rising-sweep-249`). */
const COMMITTED_SEEDS = sweepSeeds(250);

/**
 * `DENIAL_NET_THRESHOLD` value at which the denial rung never fires.
 *
 * The shipped constant is `4`; `5` is the documented inert value from the
 * retune candidate search (`docs/balance/ai-contest-stacking-decision.md`),
 * which restores the pre-wiring adversary pricing the historical batches were
 * measured with. It is a harness option, not a shipped default — this file
 * never changes what the build plays.
 */
const DENIAL_INERT_THRESHOLD = 5;

/** The adversarial-policy options every legacy batch is measured with. */
const LEGACY_ADVERSARY_OPTIONS = { denialThreshold: DENIAL_INERT_THRESHOLD } as const;

const BALANCE_DIR = fileURLToPath(new URL('../../docs/balance/', import.meta.url));

/** Read a committed balance artefact as text (never re-rendered here). */
function readEvidence(relative: string): string {
  return readFileSync(`${BALANCE_DIR}${relative}`, 'utf8');
}

/** One end-reason tally as the reports carry it. */
interface EndReasons {
  readonly 'last-slot': number;
  readonly 'deck-exhausted': number;
  readonly 'masked-stall': number;
  readonly stuck: number;
  readonly 'turn-cap': number;
}

/** The mechanically-derived groups of a committed (or freshly built) report. */
interface CadenceFigureGroups {
  readonly mechanic: string;
  readonly cadence: {
    readonly matches: number;
    readonly endReasons: EndReasons;
    readonly lastSlotMatches: number;
    readonly deckExhaustedMatches: number;
    readonly faceOffs: number;
  };
  readonly boards: Record<string, unknown>;
  readonly turns: { readonly average: number };
  readonly outcomes: {
    readonly playerWins: number;
    readonly ties: number;
    readonly averagePlayerVp: number;
    readonly averageAdversaryVp: number;
  };
  readonly tieMetrics: Record<string, unknown>;
  readonly disposal: Record<string, unknown>;
  readonly deadEnds: {
    readonly maskedStallMatches: number;
    readonly maskedStallTurns: number;
    readonly illegalTransitionSeeds: readonly string[];
    readonly discards: { readonly player: number; readonly adversary: number };
  };
  readonly faceOffs: number;
  readonly slotZeroContestWeight: number;
}

/** Read the committed payload of a sweep directory. */
function readCommitted(dir: string): CadenceFigureGroups {
  return JSON.parse(
    readEvidence(`${dir}/confirmed-clock-cadence.json`),
  ) as CadenceFigureGroups;
}

/**
 * Assert that `actual` reproduces every figure `expected` commits.
 *
 * The comparison is a recursive **subset** check: every field the committed
 * payload carries must be present and equal in the fresh measurement, while
 * fields the report gained after the payload was generated (new instrumentation
 * such as the denial counters) are allowed to exist only in the fresh run. That
 * is the exact contract "the committed figures are reproduced".
 */
function expectReproduces(actual: unknown, expected: unknown, path: string): void {
  if (Array.isArray(expected)) {
    expect(actual, `${path} (committed order and content)`).toEqual(expected);
    return;
  }
  if (expected !== null && typeof expected === 'object') {
    expect(actual, `${path} (object)`).toBeTypeOf('object');
    for (const [key, value] of Object.entries(expected as Record<string, unknown>)) {
      expect(actual, `${path}.${key} (present)`).toHaveProperty(key);
      expectReproduces((actual as Record<string, unknown>)[key], value, `${path}.${key}`);
    }
    return;
  }
  expect(actual, path).toEqual(expected);
}

/** The report options the committed payloads were generated with. */
const REPORT_OPTIONS: ReportOptions = {
  seeds: COMMITTED_SEEDS.length,
  seedPrefix: 'rising-sweep',
  writeDir: null,
  json: true,
  compare: false,
  slotZeroWeight: 3,
  slotZeroWeightCandidates: [],
  // The historical payloads were measured with the constructive opponent at the
  // shipped deep-stack threshold; naming both keeps the legacy report honest.
  playerPolicy: 'legacy-single',
  deepStackThreshold: DEEP_STACK_THRESHOLD,
  // The historical payloads have no disarmed companion; the legacy reproduction
  // measures the armed profile only.
  triggerCompanion: false,
  // The historical payloads are cadence reports, not weight sensitivity sweeps.
  weightSensitivity: false,
};

/** Lazily cached legacy sweeps — one per mechanic, shared by the specs below. */
const legacySweeps = new Map<ProgressionMechanic, HeadlessSweepSummary>();
const legacyReports = new Map<ProgressionMechanic, CadenceFigureGroups>();

/** The legacy-conditioned sweep of the committed batch (measured once). */
function legacySweep(mechanic: ProgressionMechanic): HeadlessSweepSummary {
  const cached = legacySweeps.get(mechanic);
  if (cached !== undefined) {
    return cached;
  }
  const sweep = runHeadlessSweep(COMMITTED_SEEDS, {
    mechanic,
    // This file is the pre-seam player's executable definition, so it names
    // that profile explicitly (the default is now 'strategic').
    playerPolicy: 'legacy-single',
    adversaryOptions: LEGACY_ADVERSARY_OPTIONS,
  });
  legacySweeps.set(mechanic, sweep);
  legacyReports.set(
    mechanic,
    buildReport(sweep, REPORT_OPTIONS, []) as unknown as CadenceFigureGroups,
  );
  return sweep;
}

/** The legacy-conditioned report groups of the committed batch (measured once). */
function legacyFigureGroups(mechanic: ProgressionMechanic): CadenceFigureGroups {
  legacySweep(mechanic);
  return legacyReports.get(mechanic) as CadenceFigureGroups;
}

/**
 * The first test to touch the lazily-cached sweeps pays for **both** committed
 * 250-seed batches (≈ 0.5 s/seed for `progressiveFaceOff`, ≈ 0.25 s/seed for
 * `instantFaceOff` on the shared host), so it carries its own budget instead of
 * the suite-wide 180 s default. Later tests read the cache and stay cheap; the
 * harness's turn cap, not this value, is what bounds a genuine deadlock.
 */
const BATCH_SWEEP_TIMEOUT = 420_000;

// ── 1. Semantics: the constructive player, replayed (AC1) ───
//
// The harness exports no per-turn decision seam (`playerDecision`,
// `playerOrderedChoice` and `playerDiscardChoice` are module-private) and this
// item deliberately adds no harness exports. The executable definition is
// therefore a **local replica** of the constructive policy, assembled only from
// the public `src/` surface, driven against the same seed as the real match:
// every settled turn must agree on the player side, and every placement the
// replica makes is the semantics being pinned.

/** Build a committed placement record for a hand spirit (mirrors the harness). */
function placementFor(spiritId: string): SpiritPlacement {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
  return {
    spiritId,
    eraId: spirit?.eraId ?? '',
    year: spirit?.dateRange.from ?? 0,
  };
}

/**
 * Whether a player hand spirit may legally be placed at `slotIndex` — the same
 * shared placement gate the rules layer, the state machine and the adversary
 * use (`evaluatePlacementGate`). A slot the adversary holds is a contest gated
 * by coexistence alone; an empty slot keeps the ordered rule.
 */
function playerPlacementLegal(
  state: RisingState,
  board: ReturnType<typeof stateBoardToLoopBoard>,
  spiritId: string,
  slotIndex: number,
): boolean {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
  if (!spirit) {
    return true;
  }
  const adversaryId = topOfStack(state.board, slotIndex, 'adversary')?.adversaryId;
  const opposing = adversaryId
    ? ADVERSARIES.find((candidate) => candidate.id === adversaryId) ?? null
    : null;
  return evaluatePlacementGate({
    board,
    slotIndex,
    candidate: spirit,
    contested: adversaryId !== undefined,
    opposing,
  }).legal;
}

/** The player-free slots, lowest first. */
function freePlayerSlots(state: RisingState): readonly number[] {
  const slots: number[] = [];
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    if (state.board[slot]?.player.length === 0) {
      slots.push(slot);
    }
  }
  return slots;
}

/** Whether any hand card has a gate-legal slot on the player's own row. */
function hasOrderedLegalPlayerPlacement(state: RisingState): boolean {
  const board = stateBoardToLoopBoard(state);
  const freeSlots = freePlayerSlots(state);
  for (const spiritId of state.hand) {
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
    if (!spirit) {
      return true;
    }
    for (const slotIndex of freeSlots) {
      if (playerPlacementLegal(state, board, spiritId, slotIndex)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * The constructive player's turn decision — the executable definition of the
 * legacy policy's action choice.
 *
 * Mirrors the harness exactly: a full side draws (or discards at the hand cap),
 * an empty hand draws while a draw is legal, otherwise the player places when a
 * gate-legal slot exists (drawing first while the hand cannot yet fill every
 * unfilled slot) and takes the discard escape when it does not.
 */
function legacyPlayerDecision(
  state: RisingState,
): 'draw' | 'place' | 'discard' | 'stuck' {
  const unfilled = state.board.filter((slot) => slot.player.length === 0).length;
  const canDraw = state.drawDeck.length > 0 && state.hand.length < HAND_CAP;

  if (unfilled === 0) {
    if (canDraw) {
      return 'draw';
    }
    return state.hand.length > 0 ? 'discard' : 'stuck';
  }
  if (state.hand.length === 0) {
    return canDraw ? 'draw' : 'stuck';
  }
  if (hasOrderedLegalPlayerPlacement(state)) {
    if (canDraw && state.hand.length < unfilled) {
      return 'draw';
    }
    return 'place';
  }
  if (canDraw) {
    return 'draw';
  }
  return state.hand.length > 0 ? 'discard' : 'stuck';
}

/**
 * The constructive placement choice: the **earliest-dated** hand card into the
 * **lowest** gate-legal player-free slot (ties broken by strength, then hand
 * order) — the ordering half of the pinned semantics.
 */
function legacyOrderedChoice(
  state: RisingState,
): { spiritId: string; slotIndex: number } | null {
  const board = stateBoardToLoopBoard(state);
  const freeSlots = freePlayerSlots(state);
  const hand = state.hand
    .map((spiritId, handIndex) => {
      const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
      return {
        spiritId,
        handIndex,
        strength: spirit?.strength ?? 0,
        year: spirit ? deathYear(spirit) : null,
      };
    })
    .sort(
      (a, b) =>
        (a.year ?? Number.POSITIVE_INFINITY) - (b.year ?? Number.POSITIVE_INFINITY)
        || b.strength - a.strength
        || a.handIndex - b.handIndex,
    );
  for (const card of hand) {
    for (const slotIndex of freeSlots) {
      if (playerPlacementLegal(state, board, card.spiritId, slotIndex)) {
        return { spiritId: card.spiritId, slotIndex };
      }
    }
  }
  return null;
}

/** The constructive discard choice: the lowest-strength hand card, hand order first. */
function legacyDiscardChoice(state: RisingState): string {
  let bestId = state.hand[0]!;
  let bestStrength = Number.POSITIVE_INFINITY;
  for (const spiritId of state.hand) {
    const strength = ROSTER.spirits.find((spirit) => spirit.id === spiritId)?.strength ?? 0;
    if (strength < bestStrength) {
      bestId = spiritId;
      bestStrength = strength;
    }
  }
  return bestId;
}

/**
 * Resolve the immediate contest a committed placement formed (mirrors the
 * harness: one public resolver call, folded through the state machine).
 */
function applyPlayerCascade(
  state: RisingState,
  slotIndex: number,
): { readonly state: RisingState; readonly steps: number } {
  const resolution = resolveImmediateFaceOffs(
    stateBoardToLoopBoard(state),
    { side: 'player', slotIndex },
    { seed: state.seed },
  );
  const fold = foldImmediateResolution(state, resolution, 'player-play');
  if (fold.rejected !== null) {
    throw new Error(
      `legacy replay: the immediate fold was rejected at step ${fold.rejected.index}: ${fold.rejected.reason}`,
    );
  }
  return { state: fold.state, steps: resolution.steps.length };
}

/** The player-owned zones of a state — what the replay compares (both sides never mix). */
interface PlayerSide {
  readonly hand: readonly string[];
  readonly drawDeck: readonly string[];
  readonly discard: readonly string[];
  readonly vp: number;
  readonly board: readonly (readonly string[])[];
}

/** Read the player-owned zones of a settled state. */
function playerSideOf(state: RisingState): PlayerSide {
  return {
    hand: [...state.hand],
    drawDeck: [...state.drawDeck],
    discard: [...state.playerDiscard],
    vp: state.playerVp,
    board: state.board.map((slot) => slot.player.map((placement) => placement.spiritId)),
  };
}

/** One placement the replay observed, with the semantics it satisfies. */
interface PlacementRecord {
  /** The chosen hand card (the earliest-dated playable card). */
  readonly spiritId: string;
  /** The chosen slot (the lowest gate-legal player-free slot). */
  readonly slotIndex: number;
  /** How many player cards were on the board in that slot before the play. */
  readonly priorDepth: number;
  /** How many cards the hand lost to the play (must be exactly one). */
  readonly cardsCommitted: number;
  /** How many immediate face-off steps the play's cascade resolved. */
  readonly faceOffSteps: number;
}

/**
 * Borrow the adversary side of a settled snapshot into the replay's state.
 *
 * The replay re-derives the **player's** choices only: the adversary round is
 * not re-implemented here, so each turn starts from the adversary board the
 * real match settled with (its own hand, deck, discard and victory points
 * included). The player side is the replay's own, which is what the specs pin.
 */
function withAdversaryZones(state: RisingState, snapshot: RisingState): RisingState {
  return {
    ...state,
    board: state.board.map((slot, slotIndex) => ({
      player: slot.player,
      adversary: snapshot.board[slotIndex]?.adversary ?? [],
    })),
    adversaryHand: snapshot.adversaryHand,
    adversaryDeck: snapshot.adversaryDeck,
    adversaryDiscard: snapshot.adversaryDiscard,
    adversaryVp: snapshot.adversaryVp,
    activeAdversaryId: snapshot.activeAdversaryId,
  };
}

/**
 * Re-drive the player side of a whole match and assert it is the constructive
 * player's, turn by turn.
 *
 * The replay starts from the same seeded initial state and consumes the
 * harness's settled snapshots one at a time: the player side must agree at
 * every turn, and the action taken must be the constructive policy's (the
 * replica's own), played through the public single-card `place-spirit`
 * transition. The adversary rounds are not re-derived — each turn borrows the
 * adversary zones the real match settled with (see {@link withAdversaryZones}),
 * so the replay exercises the player's own choices and their local effects.
 *
 * @param seed       The batch seed both runs play.
 * @param mechanic   The progression mechanic both runs play.
 * @param snapshots  The settled states the real match reported, in turn order.
 * @param finalState The settled state the real match ended in.
 * @returns Every placement the replay made, in play order.
 */
function replayLegacyPlayer(
  seed: Seed,
  mechanic: ProgressionMechanic,
  snapshots: readonly RisingState[],
  finalState: RisingState,
): readonly PlacementRecord[] {
  // The immediate resolver reads the progression mechanic for `instantFaceOff`
  // disposal, exactly as the harness pins it for the match it replays.
  const previous = getProgressionMechanic();
  setProgressionMechanicOverride(mechanic);
  try {
    return replayLegacyPlayerTurns(seed, snapshots, finalState);
  } finally {
    setProgressionMechanicOverride(previous);
  }
}

/**
 * The turn loop of {@link replayLegacyPlayer} — the mechanic is pinned by the
 * caller so the resolver's disposal rule matches the real match.
 */
function replayLegacyPlayerTurns(
  seed: Seed,
  snapshots: readonly RisingState[],
  finalState: RisingState,
): readonly PlacementRecord[] {
  const placements: PlacementRecord[] = [];
  let state = createInitialState({ seed });

  for (const [turn, snapshot] of snapshots.entries()) {
    // The adversary round is the real match's; borrow its settled zones so the
    // player's gate checks and immediate contests see the real board.
    state = withAdversaryZones(state, snapshot);
    expect(playerSideOf(state), `player side before turn ${turn}`).toEqual(playerSideOf(snapshot));

    const decision = legacyPlayerDecision(state);
    if (decision === 'stuck') {
      // The hand and the deck are both spent: the match's terminal rule end.
      break;
    }
    if (decision === 'draw') {
      const drawn = drawCard(state);
      expect(drawn.result.legal, `turn ${turn} draw`).toBe(true);
      state = drawn.state;
    } else if (decision === 'discard') {
      const discarded = transition(state, {
        type: 'discard-spirit',
        spiritId: legacyDiscardChoice(state),
      });
      expect(discarded.result.legal, `turn ${turn} discard`).toBe(true);
      state = discarded.state;
    } else {
      const choice = legacyOrderedChoice(state);
      expect(choice, `turn ${turn}: the constructive player always finds a legal play`).not.toBeNull();
      const chosen = choice!;
      // Semantics: never a reinforcement — a play only ever targets a slot the
      // player does not already hold.
      const priorDepth = state.board[chosen.slotIndex]!.player.length;
      expect(priorDepth, `turn ${turn}: slot ${chosen.slotIndex} must be player-free`).toBe(0);
      const handBefore = state.hand.length;
      const boardBefore = state.board.reduce((total, slot) => total + slot.player.length, 0);
      const placed = transition(state, {
        type: 'place-spirit',
        slotIndex: chosen.slotIndex,
        placement: placementFor(chosen.spiritId),
      });
      expect(placed.result.legal, `turn ${turn} place`).toBe(true);
      // Semantics: exactly one card per placement turn, and it is the earliest-
      // dated playable card into the lowest gate-legal free slot (the replica's
      // choice by construction).
      expect(placed.state.hand.length).toBe(handBefore - 1);
      expect(
        placed.state.board.reduce((total, slot) => total + slot.player.length, 0),
      ).toBe(boardBefore + 1);
      const cascaded = applyPlayerCascade(placed.state, chosen.slotIndex);
      state = cascaded.state;
      placements.push({
        spiritId: chosen.spiritId,
        slotIndex: chosen.slotIndex,
        priorDepth,
        cardsCommitted: handBefore - placed.state.hand.length,
        faceOffSteps: cascaded.steps,
      });
    }

    if (evaluateProgressiveEndCondition(state).over) {
      break;
    }
    // Mirror the harness's settle: a draw/place/discard leaves the shell in its
    // action phase and an `end-turn` normalises it before the adversary round.
    if (state.phase === 'draw' || state.phase === 'place' || state.phase === 'discard') {
      const settled = transition(state, { type: 'end-turn' });
      expect(settled.result.legal, `turn ${turn} settle`).toBe(true);
      state = settled.state;
    }
  }

  expect(playerSideOf(state), 'player side after the final settled turn').toEqual(
    playerSideOf(finalState),
  );
  return placements;
}

/** The replayed seeds: constructed so the adversary never contests the player. */
const REPLAY_CASES: ReadonlyArray<{
  readonly seed: Seed;
  readonly mechanic: ProgressionMechanic;
}> = [
  { seed: 'rising-sweep-6', mechanic: 'progressiveFaceOff' },
  { seed: 'rising-sweep-22', mechanic: 'progressiveFaceOff' },
  { seed: 'rising-sweep-23', mechanic: 'progressiveFaceOff' },
  { seed: 'rising-sweep-2', mechanic: 'instantFaceOff' },
  { seed: 'rising-sweep-9', mechanic: 'instantFaceOff' },
  { seed: 'rising-sweep-22', mechanic: 'instantFaceOff' },
];

describe('the legacy constructive player — placement semantics (AC1)', () => {
  for (const { seed, mechanic } of REPLAY_CASES) {
    it(`replays ${seed} under ${mechanic} with one card per placement turn and no reinforcement`, () => {
      const snapshots: RisingState[] = [];
      const summary = runHeadlessMatch(seed, {
        mechanic,
        playerPolicy: 'legacy-single',
        adversaryOptions: LEGACY_ADVERSARY_OPTIONS,
        checkpoint: (state) => {
          snapshots.push(state);
          return state;
        },
      });
      const placements = replayLegacyPlayer(seed, mechanic, snapshots, summary.finalState);

      // The replay must actually have exercised the placement semantics.
      expect(snapshots.length).toBeGreaterThan(0);
      expect(placements.length).toBeGreaterThan(0);
      expect(summary.illegalTransitions).toEqual([]);

      for (const placement of placements) {
        // (a) one card per placement turn — never a multi-card play.
        expect(placement.cardsCommitted).toBe(1);
        // (b) never a reinforcement of a held slot.
        expect(placement.priorDepth).toBe(0);
        // (c) the slot is a real board slot.
        expect(placement.slotIndex).toBeGreaterThanOrEqual(0);
        expect(placement.slotIndex).toBeLessThan(BOARD_SLOT_COUNT);
      }

      // No player stack ever exists — at the end or, because every settled
      // turn was replayed above, at any point in the match.
      for (const slot of summary.finalState.board) {
        expect(slot.player.length).toBeLessThanOrEqual(1);
      }
    });
  }

  it('never builds a player stack on the whole committed batch (both mechanics)', () => {
    for (const mechanic of ['progressiveFaceOff', 'instantFaceOff'] as const) {
      const sweep = legacySweep(mechanic);
      for (const summary of sweep.summaries) {
        const deepest = Math.max(...summary.finalState.board.map((slot) => slot.player.length), 0);
        expect(
          deepest,
          `${mechanic} ${summary.seed}: the constructive player never stacks`,
        ).toBeLessThanOrEqual(1);
      }
    }
  }, BATCH_SWEEP_TIMEOUT);
});

// ── 2. Reproduction: the committed batches (AC2) ────────────

/** The groups a regenerated payload must reproduce byte for byte. */
const REPRODUCED_GROUPS = [
  'cadence',
  'boards',
  'turns',
  'outcomes',
  'tieMetrics',
  'disposal',
  'deadEnds',
  'faceOffs',
  'slotZeroContestWeight',
] as const;

describe("'legacy-single' reproduces the historical committed batches (AC2)", () => {
  it('reproduces rising-sweep-250-progressiveFaceOff-first-occupied-shift exactly', () => {
    // This committed batch (`fee408e`, 2026-11-06) was measured on the tree
    // whose constructive semantics today's tree still shares, so every figure
    // group must match — the executable proof that the legacy profile
    // reproduces the corpus exactly.
    const committed = readCommitted('rising-sweep-250-progressiveFaceOff-first-occupied-shift');
    expect(committed.mechanic).toBe('progressiveFaceOff');
    const fresh = legacyFigureGroups('progressiveFaceOff');
    for (const group of REPRODUCED_GROUPS) {
      expectReproduces(
        fresh[group],
        committed[group],
        `rising-sweep-250-progressiveFaceOff-first-occupied-shift.${group}`,
      );
    }
  });

  it('reproduces the committed end split and clean-escape zeroes of the pinned final-tree / ai-contest pairs', () => {
    const pinned = [
      { dir: 'rising-sweep-250-progressiveFaceOff-final-tree', mechanic: 'progressiveFaceOff' },
      { dir: 'rising-sweep-250-instantFaceOff-final-tree', mechanic: 'instantFaceOff' },
      { dir: 'rising-sweep-250-progressiveFaceOff-ai-contest', mechanic: 'progressiveFaceOff' },
      { dir: 'rising-sweep-250-instantFaceOff-ai-contest', mechanic: 'instantFaceOff' },
    ] as const;

    for (const { dir, mechanic } of pinned) {
      const committed = readCommitted(dir);
      expect(committed.mechanic).toBe(mechanic);
      const fresh = legacyFigureGroups(mechanic);

      // The clean escapes are the figures every committed batch keeps: zero
      // masked stalls, zero illegal transitions, and no `stuck` / `turn-cap`
      // ends. They are reproduced, not assumed.
      expect(committed.cadence.endReasons.stuck, `${dir} committed stuck`).toBe(0);
      expect(committed.cadence.endReasons['masked-stall'], `${dir} committed masked`).toBe(0);
      expect(committed.cadence.endReasons['turn-cap'], `${dir} committed turn-cap`).toBe(0);
      expect(fresh.cadence.endReasons.stuck, `${dir} reproduced stuck`).toBe(0);
      expect(fresh.cadence.endReasons['masked-stall'], `${dir} reproduced masked`).toBe(0);
      expect(fresh.cadence.endReasons['turn-cap'], `${dir} reproduced turn-cap`).toBe(0);
      expect(committed.deadEnds.maskedStallMatches, dir).toBe(0);
      expect(committed.deadEnds.maskedStallTurns, dir).toBe(0);
      expect(committed.deadEnds.illegalTransitionSeeds, dir).toEqual([]);
      expect(fresh.deadEnds.maskedStallMatches, dir).toBe(0);
      expect(fresh.deadEnds.maskedStallTurns, dir).toBe(0);
      expect(fresh.deadEnds.illegalTransitionSeeds, dir).toEqual([]);

      if (mechanic === 'progressiveFaceOff') {
        // The progressive player semantics are unchanged by the trigger work
        // (the ai-contest record's "byte-identical" verdict), so the end split
        // still reproduces exactly.
        expect(fresh.cadence.endReasons, `${dir} end split`).toEqual(
          committed.cadence.endReasons,
        );
      }
    }
  });

  it('pins the deterministic legacy baseline of the committed batch (both mechanics)', () => {
    // The current-tree baseline the swap must not move, measured under the
    // legacy conditioning described in the module header. `progressiveFaceOff`
    // equals the committed `first-occupied-shift` batch (asserted above); the
    // `instantFaceOff` figures have no matching committed batch any more (the
    // post-`cec19ff` rules/state work moved them, as
    // `ai-contest-stacking-decision.md` records), so they are pinned here.
    const baseline = {
      progressiveFaceOff: {
        endSplit: { lastSlot: 217, deckExhausted: 33 },
        playerWins: 84,
        ties: 18,
        averagePlayerVp: 10.74,
        averageAdversaryVp: 8.79,
        averageTurns: 68.2,
        faceOffs: 3080,
        discards: { player: 2253, adversary: 2060 },
      },
      instantFaceOff: {
        endSplit: { lastSlot: 249, deckExhausted: 1 },
        playerWins: 134,
        ties: 22,
        averagePlayerVp: 9.96,
        averageAdversaryVp: 9.97,
        averageTurns: 66.58,
        faceOffs: 3346,
        discards: { player: 2493, adversary: 2725 },
      },
    } as const;

    for (const mechanic of ['progressiveFaceOff', 'instantFaceOff'] as const) {
      const fresh = legacyFigureGroups(mechanic);
      const expected = baseline[mechanic];
      expect(fresh.cadence.lastSlotMatches, mechanic).toBe(expected.endSplit.lastSlot);
      expect(fresh.cadence.deckExhaustedMatches, mechanic).toBe(expected.endSplit.deckExhausted);
      expect(fresh.outcomes.playerWins, mechanic).toBe(expected.playerWins);
      expect(fresh.outcomes.ties, mechanic).toBe(expected.ties);
      expect(fresh.outcomes.averagePlayerVp, mechanic).toBe(expected.averagePlayerVp);
      expect(fresh.outcomes.averageAdversaryVp, mechanic).toBe(expected.averageAdversaryVp);
      expect(fresh.turns.average, mechanic).toBe(expected.averageTurns);
      expect(fresh.faceOffs, mechanic).toBe(expected.faceOffs);
      expect(fresh.deadEnds.discards, mechanic).toEqual({
        player: expected.discards.player,
        adversary: expected.discards.adversary,
      });
    }
  });
});

// ── 3. The measured zero (AC3) ──────────────────────────────

describe('the constructive player measures contestStacks = 0 / deepContestPlacements = 0 (AC3)', () => {
  /**
   * The batch's adversary play shapes, split into the two counts the ai-contest
   * record documents by hand:
   *
   * - `contestStacks` — adversary placements that commit **more than one** card
   *   into a player-held slot (the deep-stack trigger's own play shape);
   * - `deepContestPlacements` — those same multi-card contests against a player
   *   stack at least `DEEP_STACK_THRESHOLD` (2) deep.
   *
   * Both are structural zeros here because the constructive player never stacks
   * and the policy never plays a batch — which is exactly the "unreachable by
   * construction" finding the parent item exists to fix, not a balance green.
   */
  function contestPlayShapes(sweep: HeadlessSweepSummary) {
    let contestStacks = 0;
    let deepContestPlacements = 0;
    let multiCardPlacements = 0;
    for (const summary of sweep.summaries) {
      for (const placement of summary.adversaryPlacements) {
        if (placement.adversaryIds.length > 1) {
          multiCardPlacements += 1;
          if (placement.contested) {
            contestStacks += 1;
            if (placement.playerStackDepth >= 2) {
              deepContestPlacements += 1;
            }
          }
        }
      }
    }
    return { contestStacks, deepContestPlacements, multiCardPlacements };
  }

  for (const mechanic of ['progressiveFaceOff', 'instantFaceOff'] as const) {
    it(`measures zero multi-card contests under ${mechanic}`, () => {
      const sweep = legacySweep(mechanic);
      expect(sweep.matches).toBe(COMMITTED_SEEDS.length);
      expect(contestPlayShapes(sweep)).toEqual({
        contestStacks: 0,
        deepContestPlacements: 0,
        multiCardPlacements: 0,
      });
      // The sweep's own instrumentation agrees: no price-only multi-card
      // admission and no denial-rung fire on the pre-wiring semantics.
      expect(sweep.cadence.multiCardNonWinningContestAdmissions).toBe(0);
      expect(sweep.cadence.denialRungFires).toBe(0);
    });
  }
});
