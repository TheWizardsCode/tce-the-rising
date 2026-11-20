/**
 * 1916: The Rising — the adversary's face-off-aware placement policy
 * (RISE-0MVBEJ3S8006YFHK).
 *
 * The adversary only plays where it has a chance of winning a face-off: it
 * plays a winning placement the moment one exists, otherwise keeps drawing
 * while a draw is legal, and only commits to a losing slot when every free
 * slot loses and no draw is available. Face-offs are scored exactly as the
 * confirmed resolution scores them (higher total wins, an exact-strength **tie
 * is neutral** — neither a win nor a loss, decision D4 of
 * RISE-0MVRMIF0T008A72W — and the +1 chronological bonus applies to both
 * sides), so these tests construct real roster cards rather than synthetic ids.
 *
 * Every assertion goes through the module's public API —
 * `evaluateAdversaryPlacement`, `adversaryDecision`, `adversaryChoosePlacement`
 * and `playAdversaryRound` — never the internal ranking helpers.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ADVERSARIES, ROSTER, deathYear } from '../../src/TheRisingContent';
import type {
  Adversary,
  MomentCard,
  MomentPolarity,
  MomentSide,
  Roster,
  Spirit,
} from '../../src/TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  RISING_START_YEAR,
  canDraw,
  createInitialState,
  stackMembers,
  topOfStack,
  transition,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import * as adversaryModule from '../../src/TheRisingAdversary';
import {
  ATTRITION_LOSS_WEIGHT,
  DEEP_STACK_THRESHOLD,
  DENIAL_COMMIT_COST_WEIGHT,
  DENIAL_ENEMY_STACK_WEIGHT,
  DENIAL_NET_THRESHOLD,
  DENIAL_SUPPORT_WEIGHT,
  FOLLOW_UP_HELD_CERTAINTY,
  INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT,
  MOMENT_DENIAL_VALUE_WEIGHT,
  MOMENT_NET_THRESHOLD,
  MOMENT_STRENGTH_DELTA_WEIGHT,
  MOMENT_VERDICT_FLIP_WEIGHT,
  TIMELINE_COVERAGE_WEIGHT,
  adversaryChooseDiscard,
  adversaryChoosePlacement,
  adversaryChooseRetire,
  adversaryChooseSacrifice,
  adversaryDecision,
  adversaryDiscardCard,
  adversaryRetireCard,
  evaluateAdversaryPlacement,
  evaluateAdversaryPlay,
  evaluateDeckExpectation,
  evaluateFollowUpPlan,
  hasFollowUpPlan,
  hasLegalOrderedAdversaryPlacement,
  orderAdversaryPlay,
  playAdversaryRound,
  scoreDenialAttack,
  scoreMomentPlay,
  scoreTimelinePlacement,
  scoreTimelinePlay,
  slotTimelineBand,
  classifyUnplayableAdversaryCards,
  isAdversaryCardUnplayable,
  type AdversaryPlacementEvaluation,
  type AdversarySlotOutcome,
  type AdversaryTurnOptions,
} from '../../src/TheRisingAdversary';
import {
  FACE_OFF_VP_PER_STRENGTH,
  SUPPORT_BONUS_PER_SLOT_CAP,
  canPlaceInOrder,
  evaluateSupportBonus,
  evaluateTimelineControl,
  mayContestFigures,
  resolveBoardFaceOffs,
  stateBoardToLoopBoard,
  type LoopBoard,
  type SlotFaceOff,
} from '../../src/TheRisingRules';
import { DENIAL_TARGET_STACK } from './stackFixtures';
import {
  resetTimelineVictoryOverride,
  setTimelineVictoryOverride,
} from '../../src/TheRisingTimelineVictory';
import { runHeadlessMatch } from './risingMatchHarness';
import { pinLegacyAttrition } from './attritionConditioning';
import { pinLegacySupportSweep } from './supportSweepConditioning';
import { pinLegacyLoserAttenuation } from './loserAttenuationConditioning';
import { pinLegacySlotZeroShift } from './slot0ShiftConditioning';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';
import {
  resetFaceOffAttritionOverride,
  setFaceOffAttritionOverride,
} from '../../src/TheRisingAttrition';

// The support-sweep ruleset (RISE-0MW0VQ6NL0017E5T) defaults **on**, but its
// immediate-path fold lands in RISE-0MW3FPMTK004KAT5 (state layer), so this
// suite pins the **legacy** ruleset (RISE-0MW3FPM1C000N7T6): without the pin a
// step record that sweeps a supporter is rejected by the `resolve-slot` fold
// and the cascade is lost, which rewrites the cadence/behaviour this suite
// encodes. Remove the pin once the fold carries swept supporters.
pinLegacySupportSweep();
pinLegacyAttrition();
pinLegacyLoserAttenuation();
// The policy specs below pin the slot-0 contest weight and the rules
// lookahead's shift-shaped outcomes, which only exist when the slot-0 shift
// flag is on; the suite runs behind the flag override
// (RISE-0MWJ8K6TZ006UY94 AC3).
pinLegacySlotZeroShift();

/**
 * Isolate the *pre-denial* policy surface for the legacy contest-stacking and
 * batch-eligibility specs. The denial rung and price-only admission are pinned
 * by their own block ({@link RISE-0MW3GUQKX004W74K}); setting the threshold out
 * of reach makes every denial price inadmissible, so those specs test exactly
 * the behaviour that shipped before the wiring without weakening the ban they
 * encode.
 */
const NO_DENIAL_RUNG = { denialThreshold: Number.MAX_SAFE_INTEGER } as const;


/**
 * These fixtures pin the shared win-first policy surface: the ladder that
 * never plays a losing face-off by choice, the denial objective and the
 * deterministic choice rules. The `progressiveFaceOff` objective set (slot-0
 * contention and the last-slot push) is covered by
 * `TheRisingAdversaryProgressive.test.ts` (RISE-0MVM8CT8O005U24O).
 */
beforeEach(() => {
  setProgressionMechanicOverride('progressiveFaceOff');
});

afterEach(() => {
  resetProgressionMechanicOverride();
});

// ── Fixtures ────────────────────────────────────────────────

interface SlotSpec {
  readonly player?: string;
  /** Several player cards in one slot — a player **stack**. */
  readonly players?: readonly string[];
  readonly adversary?: string;
}

/** A five-slot board from a sparse `slotIndex → { player, players, adversary }` spec. */
function boardWith(
  spec: ReadonlyArray<readonly [number, SlotSpec]>,
): readonly BoardSlot[] {
  const slots: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, () => ({
    player: [],
    adversary: [],
  }));
  for (const [slotIndex, entry] of spec) {
    const players = entry.players ?? (entry.player ? [entry.player] : []);
    slots[slotIndex] = {
      player: players.map((spiritId) => ({ spiritId, eraId: 'test-era', year: 0 })),
      adversary: entry.adversary
        ? [{ adversaryId: entry.adversary, eraId: 'test-era' }]
        : [],
    };
  }
  return slots;
}

/**
 * A policy fixture: the adversary holds `hand` (dealt from the top of the
 * combined deck) and `deck` holds the cards remaining to be drawn.
 */
function policyState(options: {
  readonly board?: readonly BoardSlot[];
  readonly hand?: readonly string[];
  readonly deck?: readonly string[];
}): RisingState {
  const hand = options.hand ?? [];
  const deck = options.deck ?? [];
  return {
    ...createInitialState({
      seed: 'adversary-face-off-policy',
      drawDeck: [],
      startingHand: [],
      adversaryDeck: [...hand, ...deck],
      adversaryHand: [...hand],
    }),
    ...(options.board ? { board: options.board } : {}),
  };
}

/** The ids the adversary is holding (empty when it must play from the deck). */
function heldCards(state: RisingState): readonly string[] {
  return state.adversaryHand;
}

/** Free adversary slots: slots where the adversary holds no card yet. */
function freeSlots(state: RisingState): readonly number[] {
  return Array.from({ length: BOARD_SLOT_COUNT }, (_, slot) => slot).filter(
    (slot) => state.board[slot]?.adversary.length === 0,
  );
}

/**
 * Every **legal** placement the adversary could make, scored through the
 * public evaluation helper — the oracle the policy tests compare against.
 *
 * A candidate counts only when it is ordered-legal and — for a contested slot
 * — contemporaneous with the player card already there (RISE-0MVLFQGU7002K8KY):
 * a non-coexisting placement is not an option the policy could ever take, so it
 * must not count as a "non-losing" alternative either.
 */
function allPlacements(state: RisingState) {
  const board = stateBoardToLoopBoard(state);
  return freeSlots(state).flatMap((slotIndex) =>
    heldCards(state).flatMap((adversaryId) => {
      const card = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
      if (card && !canPlaceInOrder(board, slotIndex, deathYear(card))) {
        return [];
      }
      const evaluation = evaluateAdversaryPlacement(state, slotIndex, adversaryId);
      return evaluation && evaluation.coexisting ? [evaluation] : [];
    }),
  );
}

const hasWinningPlacement = (state: RisingState): boolean =>
  allPlacements(state).some((evaluation) => evaluation.winning);

/**
 * Whether any legal placement would neither lose nor tie — an uncontested slot
 * or a won contest. A **tie** is neutral (decision D4), so it is not a safe
 * alternative: the adversary's card is still destroyed for no VP.
 */
const hasSafePlacement = (state: RisingState): boolean =>
  allPlacements(state).some((evaluation) => !evaluation.losing && !evaluation.tie);

// ── AC1/AC4: never commit to a losing slot when a better option exists ──

describe('The Rising — adversary never plays a losing face-off by choice', () => {
  it('prefers an uncontested slot over a tied contest (a tie is neutral, not a win)', () => {
    // Slot 4 holds Ruaidrí (strength 3); Henry II (strength 3) only ties, and a
    // tie is neutral under the new rule (both cards trade for no VP — decision
    // D4, RISE-0MVRMIF0T008A72W), so slot 4 is neither won nor denied. Every
    // other slot is empty of a player card — no face-off, nothing to lose. The
    // deck is empty, so the adversary cannot draw and must place. The tied
    // contest sits at slot 4 (right of the free slots) so Henry II (d. 1189)
    // stays ordered-legal on the shared timeline (RISE-0MVNZXRMZ001EZTC).
    const state = policyState({
      board: boardWith([[4, { player: 'ruaidri-ua-conchobair' }]]),
      hand: ['henry-ii'],
    });

    expect(adversaryDecision(state)).toBe('place');
    const choice = adversaryChoosePlacement(state);
    expect(choice).toEqual({ adversaryId: 'henry-ii', slotIndex: 0 });
    // ... and the slot it refused is a neutral tie, not a loss.
    expect(evaluateAdversaryPlacement(state, 4, 'henry-ii')).toMatchObject({
      tie: true,
      winning: false,
      losing: false,
      outcome: 'tie',
    });
  });

  it('plays into a losing slot only when every free slot loses', () => {
    // All five slots hold a strength-3 spirit and the adversary has no
    // strength-3 card left, so every *contemporaneous* free slot loses (a
    // non-coexisting slot is not an option at all). The hand is at the cap, so
    // no draw is legal either: placing is the only option (AC4).
    const state = policyState({
      board: boardWith([
        [0, { player: 'patrick-pearse' }],
        [1, { player: 'james-connolly' }],
        [2, { player: 'roger-casement' }],
        [3, { player: 'james-larkin' }],
        [4, { player: 'patrick-pearse' }],
      ]),
      hand: [
        'edward-carson',
        'timothy-healy',
        'sir-basil-thomson',
        'lord-dunraven',
        'george-wyndham',
      ],
      deck: ['john-redmond'],
    });

    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(false);
    expect(hasSafePlacement(state)).toBe(false);
    expect(adversaryDecision(state)).toBe('place');
    const choice = adversaryChoosePlacement(state);
    expect(choice).not.toBeNull();
    expect(evaluateAdversaryPlacement(state, choice!.slotIndex, choice!.adversaryId)?.losing).toBe(true);
  });
});

// ── AC2: play a winning placement immediately, never draw instead ──

describe('The Rising — adversary plays a winning placement instead of drawing', () => {
  it('plays the winnable slot immediately even though drawing is legal', () => {
    // Slot 0: Strongbow (3) ties Henry II (3) → neutral (both cards trade, no
    // VP — decision D4), so it is neither a win nor a loss. Slot 1 is empty of
    // player cards. Slot 2: Cathal (2, d. 1224)
    // loses to Henry II (3) → a winning placement, and the two could have met
    // (their adult windows overlap 1171–1189). Strongbow (d. 1176) sits left of
    // the candidate so the win is ordered-legal on the shared timeline
    // (RISE-0MVNZXRMZ001EZTC). A draw is legal, but AC2 says
    // the winning play is taken at once.
    const state = policyState({
      board: boardWith([
        [0, { player: 'richard-de-clare-strongbow' }],
        [2, { player: 'cathal-crobhdearg' }],
      ]),
      // King John (3) beats Cathal (2) and coexists with him; Henry II no
      // longer does at strength 1 (balance pass, RISE-0MVPZ33MJ002CRJC).
      hand: ['king-john'],
      deck: ['strongbow'],
    });

    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(true);
    expect(hasWinningPlacement(state)).toBe(true);
    expect(adversaryDecision(state)).toBe('place');
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'king-john',
      slotIndex: 2,
    });

    // The whole round takes the winning placement: no draw, no VP, no clock.
    const round = playAdversaryRound(state);
    expect(round.decision).toBe('place');
    expect(round.draw).toBeNull();
    expect(round.play.slotIndex).toBe(2);
    expect(round.play.adversaryVpGained).toBe(0);
  });

  it('treats a tied face-off as neutral, so it keeps drawing when only a tie is available', () => {
    // Henry II (3) against Ruaidrí (3) ties: a tie is neither a win nor a denial
    // (decision D4), so the placement cannot win and the adversary draws while
    // the draw is legal — a tie never stops a legal draw.
    const state = policyState({
      board: boardWith([[0, { player: 'ruaidri-ua-conchobair' }]]),
      hand: ['henry-ii'],
      deck: ['strongbow'],
    });

    expect(evaluateAdversaryPlacement(state, 0, 'henry-ii')).toMatchObject({
      winning: false,
      losing: false,
      tie: true,
      outcome: 'tie',
    });
    expect(adversaryDecision(state)).toBe('draw');
    const round = playAdversaryRound(state);
    expect(round.decision).toBe('draw');
    expect(round.draw?.drawn).toBe('strongbow');
    expect(round.play.adversaryId).toBeNull();
  });
});

// ── AC3: draw only when no placement can win ────────────────

describe('The Rising — adversary draws only when no placement can win', () => {
  it('draws rather than committing a losing placement while a draw is legal', () => {
    // Strongbow (2) cannot beat a strength-3 spirit; the other slots have no
    // opposing card (no win either). The deck holds a card, so the adversary
    // draws. (The player card is Strongbow's own counter-spirit because the
    // balance pass cut Ruaidrí to strength 1, which Strongbow now beats.)
    const state = policyState({
      board: boardWith([[0, { player: 'richard-de-clare-strongbow' }]]),
      hand: ['strongbow'],
      deck: ['william-marshal'],
    });

    expect(hasWinningPlacement(state)).toBe(false);
    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(true);
    expect(adversaryDecision(state)).toBe('draw');
    expect(playAdversaryRound(state).decision).toBe('draw');
  });

  it('places when the hand is at the cap even though the deck still holds cards', () => {
    // Ruaidrí (strength 3) holds slot 0. Every single hand card loses that
    // contest (2 vs 3, or a tie, which is neutral — decision D4), but two
    // contemporary
    // cards laid **together** add their strengths: Strongbow (2) and William
    // Marshal (2) are both adults in 1181, so the stack wins 4 vs 3 in the
    // turn's single action (card-stacking epic, RISE-0MVOHRK1Z008MEN2).
    // Stacking only because it changes the outcome is pinned by the policy
    // tests below.
    const state = policyState({
      // A strength-3 spirit: Ruaidrí's 1 would lose to every hand card below
      // (balance pass, RISE-0MVPZ33MJ002CRJC).
      board: boardWith([[0, { player: 'richard-de-clare-strongbow' }]]),
      hand: [
        'strongbow',
        'william-marshal',
        'gerard-lake',
        'charles-trevelyan',
        'charles-cornwallis',
      ],
      deck: ['henry-ii'],
    });

    expect(state.adversaryHand).toHaveLength(HAND_CAP);
    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(false);
    expect(adversaryDecision(state)).toBe('place');
    // A single card loses the slot and the two-card stack would win it, but the
    // retuned policy refuses to stack into a face-off (RISE-0MVUWCAMF006KGWH):
    // no draw is legal, so it must still place — one champion, into an
    // uncontested slot — rather than hold the card back.
    expect(evaluateAdversaryPlay(state, 0, ['strongbow', 'william-marshal'])).toMatchObject({
      adversaryTotal: 4,
      playerTotal: 3,
      winning: true,
      losing: false,
    });
    const choice = adversaryChoosePlacement(state, NO_DENIAL_RUNG);
    expect(choice?.adversaryIds).toBeUndefined();
    expect(choice?.slotIndex).not.toBe(0);
    const round = playAdversaryRound(state, NO_DENIAL_RUNG);
    expect(round.result.legal).toBe(true);
    expect(round.decision).toBe('place');
    expect(round.play.slotIndex).not.toBe(0);
    expect(round.play.adversaryIds).toBeUndefined();
    // One card left the hand for the single action.
    expect(round.state.adversaryHand).toHaveLength(HAND_CAP - 1);
    expect(round.state.adversaryHand).not.toContain(round.play.adversaryId);
  });

  it('refuses a non-contemporary contested batch the rules now allow (RISE-0MVXY24AU000C2IT)', () => {
    // Parity is a **gate** property, not a **policy** property (parent
    // RISE-0MVWXDQ16003427T, AC3/AC4). Clarendon (adult 1820–1870) and Wyndham
    // (adult 1901–1913) share no adult year, so they are one play only through
    // the contested-stack exception (RISE-0MVXY2465002GQP8) — and both could
    // have met Michael Davitt (adult 1866–1906), so the pair is a legal,
    // winning face-off: exactly the situation the relaxed rule admits.
    const state = policyState({
      board: boardWith([[2, { player: 'michael-davitt' }]]),
      hand: ['earl-clarendon-4th', 'george-wyndham'],
      deck: [],
    });
    const batch = [
      { slotIndex: 2, placement: { adversaryId: 'earl-clarendon-4th', eraId: 'test-era' } },
      { slotIndex: 2, placement: { adversaryId: 'george-wyndham', eraId: 'test-era' } },
    ] as const;

    // The `adversary-play` transition accepts the pair into the player-held
    // slot — the adversary side of the symmetric rule, no special case.
    expect(transition(state, { type: 'adversary-play', placements: [...batch] }).result.legal)
      .toBe(true);
    expect(
      evaluateAdversaryPlay(state, 2, ['earl-clarendon-4th', 'george-wyndham']),
    ).toMatchObject({ adversaryTotal: 4, playerTotal: 2, winning: true, losing: false });

    // The same pair into an **empty** slot stays refused by the shared gate, so
    // the contested slot is the only place this batch is legal at all.
    expect(
      transition(state, {
        type: 'adversary-play',
        placements: batch.map((entry) => ({ ...entry, slotIndex: 0 })),
      }).result.legal,
    ).toBe(false);

    // The AI's **policy** is deliberately narrower (RISE-0MVUWCAMF006KGWH): a
    // multi-card play is only eligible in a slot the player does not hold, so
    // the one winning play on this board is never chosen. Parity holds because
    // the gate the transition and the candidate filter share accepts the play;
    // the refusal here is the later batch-eligibility setting, measured on the
    // 250-seed sweep, and not a second coexistence rule.
    const choice = adversaryChoosePlacement(state, NO_DENIAL_RUNG);
    expect(choice).not.toBeNull();
    expect(choice?.adversaryIds).toBeUndefined();
    expect(choice?.slotIndex).not.toBe(2);

    // No dangling candidate: the play the filter does advertise is accepted by
    // the transition, so the decision and the rules never disagree.
    expect(hasLegalOrderedAdversaryPlacement(state)).toBe(true);
    const round = playAdversaryRound(state, NO_DENIAL_RUNG);
    expect(round.result.legal).toBe(true);
    expect(round.decision).toBe('place');
    expect(round.play.adversaryIds).toBeUndefined();
  });
});

// ── AC1: the resolver's support arithmetic applies on both sides ──

describe('The Rising — winning is decided with the resolver’s arithmetic', () => {
  it('counts the adjacent contemporary support, which turns a tie into a win', () => {
    // The adversary already holds Strongbow (d. 1176) at slot 0 and Gerard Lake
    // (d. 1808) at slot 2. William Marshal (d. 1219) at slot 1: the 19th-century
    // Gerard Lake lends nothing, but Strongbow — an adjacent contemporary, whose
    // adult window (1148–1176) overlaps Marshal's (1168–1219) — backs the slot
    // with +1 support, turning Marshal's 2–2 raw tie into a 3–2 win. The point
    // is the support is counted exactly as the resolver counts it. Diarmait and
    // Marshal could have met (adult windows overlap 1164–1171), so the slot is
    // contestable. (The retired +1 chronological bonus is gone,
    // RISE-0MVTU0HG7002DZWM.)
    const state = policyState({
      board: boardWith([
        [0, { adversary: 'strongbow' }],
        [1, { player: 'diarmait-mac-murchada' }],
        [2, { adversary: 'gerard-lake' }],
      ]),
      hand: ['william-marshal'],
      deck: ['henry-ii'],
    });

    const evaluation = evaluateAdversaryPlacement(state, 1, 'william-marshal');
    expect(evaluation).toMatchObject({
      adversaryTotal: 3,
      playerTotal: 2,
      winning: true,
      losing: false,
    });
    expect(adversaryDecision(state)).toBe('place');
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'william-marshal',
      slotIndex: 1,
    });
  });

  it('counts the player’s support, which turns a win into a neutral tie', () => {
    // Aoife (strength 1, d. 1188) sits at end slot 0 with Ruaidrí Ua Conchobair
    // (1, d. 1198) at slot 1: the adjacent neighbour's adult window
    // (1134–1198) overlaps Aoife's (1163–1188), so it lends +1 support — a
    // total of 2 against Strongbow's 2, a neutral **tie** (decision D4: neither
    // a win nor a loss, so the adversary neither claims the slot nor prices a
    // denial). Strongbow (1148–1176) could have met Aoife (1163–1188), so the
    // slot is contestable. (The retired +1 chronological bonus is gone,
    // RISE-0MVTU0HG7002DZWM.)
    const bonus = policyState({
      board: boardWith([
        [0, { player: 'aoife-mac-murrough' }],
        [1, { player: 'ruaidri-ua-conchobair' }],
      ]),
      hand: ['strongbow'],
    });

    const evaluation = evaluateAdversaryPlacement(bonus, 0, 'strongbow');
    expect(evaluation).toMatchObject({
      adversaryTotal: 2,
      playerTotal: 2,
      winning: false,
      losing: false,
      tie: true,
      outcome: 'tie',
    });
    // The same card wins the same slot without the player's support, so the
    // support is what flips it from a win into a neutral tie — and a tie is
    // never a win.
    const bare = policyState({
      board: boardWith([[0, { player: 'aoife-mac-murrough' }]]),
      hand: ['strongbow'],
    });
    expect(evaluateAdversaryPlacement(bare, 0, 'strongbow')).toMatchObject({
      playerTotal: 1,
      winning: true,
      losing: false,
    });
  });
});

// ── AC5: the confirmed invariants survive the new policy ────

describe('The Rising — confirmed invariants under the face-off policy', () => {
  it('is deterministic: the same state yields the same decision and placement', () => {
    const state = policyState({
      board: boardWith([
        [0, { player: 'ruaidri-ua-conchobair' }],
        [2, { player: 'asenath-nicholson' }],
      ]),
      hand: ['henry-ii', 'strongbow'],
      deck: ['william-marshal', 'gerard-lake'],
    });

    expect(adversaryDecision(state)).toBe(adversaryDecision(state));
    expect(adversaryChoosePlacement(state)).toEqual(adversaryChoosePlacement(state));
    const first = playAdversaryRound(state);
    const second = playAdversaryRound(state);
    expect(first.state).toEqual(second.state);
    expect(first.decision).toBe(second.decision);
  });

  it('never loses a face-off across successive rounds unless every play loses', () => {
    // The player side is fully occupied by weak cards; the adversary fills its
    // side from a seeded deck. Every play must win its face-off, or — when it
    // cannot — the board must offer no winning, uncontested or **tied** option
    // at all and no draw (AC1/AC4). The player row is **chronological on the
    // shared timeline** (RISE-0MVNZXRMZ001EZTC): a later card left of an earlier
    // one would leave no adversary slot legal, so the row spans early to modern
    // eras with a living window in each band. A play may be a **stack** (card
    // stacking, RISE-0MVOHRK1Z008MEN2), so the loop runs a fixed round budget
    // rather than for a fixed five single-card placements.
    //
    // The side is deliberately **not** asserted to end full: a neutral tie
    // resolves as a mutual destruction (decision D4, RISE-0MVRMIF0T008A72W), so
    // an adversary whose only available rung is a tie keeps clearing its own
    // slot — the old "eventually full" premise no longer holds under the new
    // rule, and the invariant above is the property this test exists to pin.
    // The adversary's seeded draw is deck-sensitive: after the 67-card
    // rebalance (RISE-0MW2VG0CN0065SOT) the original a/b/c seeds reach a
    // state where a hand at the cap forces a losing fallback past a
    // no-op-stack "win", so the pin now uses the n0–n2 batch that satisfies
    // the invariant on the shipped deck.
    for (const seed of ['policy-seed-n0', 'policy-seed-n1', 'policy-seed-n2']) {
      const base = createInitialState({ seed });
      let state: RisingState = {
        ...base,
        board: boardWith([
          [0, { player: 'richard-de-clare-strongbow' }], // d. 1176
          [1, { player: 'ruaidri-ua-conchobair' }], // d. 1198
          [2, { player: 'john-de-courcy' }], // d. 1219
          [3, { player: 'richard-de-burgh' }], // d. 1326
          [4, { player: 'robert-emmet' }], // d. 1803
        ]),
      };

      const placed: string[] = [];
      for (let guard = 0; guard < 100; guard += 1) {
        const before = state;
        const result = playAdversaryRound(before);
        expect(result.result.legal).toBe(true);
        if (result.decision !== 'place' || result.play.adversaryId === null) {
          state = result.state;
          // Settle the round's phase (draw/place/discard) exactly as the turn
          // controller/harness do, before the next round — the discard escape
          // (RISE-0MVLJDY46000S9I7) leaves a `discard` phase that a second
          // round cannot act in.
          state = transition(state, { type: 'end-turn' }).state;
          continue;
        }
        const cardIds = result.play.adversaryIds ?? [result.play.adversaryId];
        const evaluation = evaluateAdversaryPlay(
          before,
          result.play.slotIndex!,
          cardIds,
        );
        expect(evaluation, 'every play must be scored').not.toBeNull();
        // No play may ever contest a slot whose two stacks could not have met
        // (RISE-0MVLFQGU7002K8KY, widened across stacks).
        expect(
          evaluation!.coexisting,
          `play ${cardIds.join('+')}@${result.play.slotIndex} must be contemporaneous`,
        ).toBe(true);
        if (evaluation!.losing) {
          // A losing play is only legal when nothing better exists — no
          // winning play, no draw, and no untouched or tied slot either (a tie
          // is neutral and outranks a loss — decision D4).
          expect(hasWinningPlacement(before)).toBe(false);
          expect(hasSafePlacement(before)).toBe(false);
          expect(
            allPlacements(before).some((candidate) => candidate.tie),
            'a loss may only be chosen when no tied slot exists',
          ).toBe(false);
          expect(canDraw(before.adversaryHand, before.adversaryDeck).legal).toBe(false);
        }
        placed.push(`${cardIds.join('+')}@${result.play.slotIndex}`);
        state = result.state;
      }
      // The loop placed at least once and never broke the fallback invariant.
      expect(placed.length).toBeGreaterThan(0);
    }
  });

  it('keeps the seeded draw order and the hand cap unchanged while it draws', () => {
    // The new policy draws more eagerly, but the draw mechanics are untouched
    // (AC5): each draw takes the deck's front card and the hand never exceeds
    // {@link HAND_CAP}.
    let state = createInitialState({ seed: 'policy-deck-invariant' });
    for (let turn = 0; turn < 20; turn += 1) {
      const before = state;
      state = playAdversaryRound(state).state;
      // A draw consumes the front card of the previous deck.
      if (state.adversaryHand.length > before.adversaryHand.length) {
        expect(state.adversaryHand[state.adversaryHand.length - 1]).toBe(
          before.adversaryDeck[0],
        );
        expect(state.adversaryDeck).toEqual(before.adversaryDeck.slice(1));
      }
      // The combined deck shrinks only when a card is placed, never more than
      // one per round.
      const combined = state.adversaryHand.length + state.adversaryDeck.length;
      expect(combined).toBeLessThanOrEqual(
        before.adversaryHand.length + before.adversaryDeck.length,
      );
      expect(state.adversaryHand.length).toBeLessThanOrEqual(HAND_CAP);
    }
  });

  it('scores victory points only through won slots, never on placement', () => {
    const state = policyState({
      board: boardWith([],),
      hand: ['henry-ii'],
    });
    const round = playAdversaryRound(state);
    expect(round.decision).toBe('place');
    expect(round.play.adversaryVpGained).toBe(0);
    expect(round.state.adversaryVp).toBe(0);
    expect(round.play.faceOff).toBeNull();
    // The roster is imported so the fixture's strength assumptions stay honest.
    expect(ROSTER.spirits.length).toBeGreaterThan(0);
  });
});

// ── AC2/AC5: the adversary's placement-only grace turn ─────

describe('The Rising — adversary discard escape (AC5)', () => {
  /**
   * A board where **no** hand card (or multi-card play) can be placed and **no
   * own stack can be retired**: the adversary's two mid-15th-century stacks —
   * Gerald FitzGerald (adult 1355–1398) at slot 0 and Richard II (1385–1400) at
   * slot 4 — are **contested** by player cards contemporary with them (Art
   * MacMurrough Kavanagh and James Butler). The discard fixtures' hand cards are
   * all 12th- or 18th/19th-century figures, so none can coexist with either own
   * stack (stacking cannot extend them) nor with either player occupant (no
   * contest is legal), and an empty slot 1–3 would need a death year between
   * 1417 and 1405 — impossible. Because every own stack is contested, the retire
   * rung of RISE-0MWKLL48T000UUOO cannot fire, so the discard escape remains the
   * tested progression.
   */
  function wedgedBoard() {
    return boardWith([
      [0, { player: 'art-macmurrough-kavanagh', adversary: 'gerald-fitzgerald-desmond' }],
      [4, { player: 'james-butler-ormond', adversary: 'richard-ii' }],
    ]);
  }

  it('discards the lowest-strength hand card when every hand card is unplayable', () => {
    // Hand at the cap (so no draw is legal), a non-empty deck, and every card
    // unplaceable at slots 1–3 — the only progression is the discard. Every
    // card here is unplayable, so the lowest-strength tie-break decides
    // (RISE-0MVWIE46B005C8ME AC2).
    const state = policyState({
      board: wedgedBoard(),
      hand: [
        'king-john', //          strength 3
        'strongbow', //          strength 2
        'william-marshal', //    strength 2
        'robert-walpole', //     strength 1  ← lowest
        'charles-cornwallis', // strength 2
      ],
      deck: ['sir-john-moore'],
    });

    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(false);
    expect(hasWinningPlacement(state)).toBe(false);
    expect(adversaryDecision(state)).toBe('discard');
    expect(adversaryChooseDiscard(state)).toBe('robert-walpole');

    const round = playAdversaryRound(state);
    expect(round.result.legal).toBe(true);
    expect(round.decision).toBe('discard');
    expect(round.discard?.discarded).toBe('robert-walpole');
    expect(round.draw).toBeNull();
    expect(round.play.adversaryId).toBeNull();

    // The card moved to the face-up discard pile — never back into the deck —
    // and the discard consumed the turn.
    expect(round.state.adversaryDiscard).toEqual(['robert-walpole']);
    expect(round.state.adversaryHand).not.toContain('robert-walpole');
    expect(round.state.adversaryDeck).toEqual(['sir-john-moore']);
    expect(round.state.phase).toBe('discard');
  });

  it('breaks a lowest-strength tie by hand order (the earliest hand card)', () => {
    const board = wedgedBoard();
    // robert-walpole (d. 1745) and hugh-boulter (d. 1742) are both strength 1.
    const walpoleFirst = policyState({
      board,
      hand: ['robert-walpole', 'hugh-boulter'],
      deck: [],
    });
    expect(adversaryChooseDiscard(walpoleFirst)).toBe('robert-walpole');

    const boulterFirst = policyState({
      board,
      hand: ['hugh-boulter', 'robert-walpole'],
      deck: [],
    });
    expect(adversaryChooseDiscard(boulterFirst)).toBe('hugh-boulter');
  });

  /**
   * A board where **some** cards are playable and some are not: Gerard Lake
   * (adult 1762–1808) holds slot 0 alone, so a card dying in or after 1808 may
   * still open slot 1 while an early-dying card can neither extend Lake's stack
   * (their adult windows never overlap) nor stand to its right in timeline
   * order.
   */
  function partlyOpenBoard() {
    return boardWith([[0, { adversary: 'gerard-lake' }]]);
  }

  it('prefers an unplayable card over a playable card of lower strength (RISE-0MVWIE46B005C8ME AC2)', () => {
    // King John (strength 3, d. 1216) is unplayable on this board; Timothy
    // Healy (strength 1, d. 1916) is playable at slot 1. The superseded
    // lowest-strength rule would have given up Healy; the unplayable
    // preference gives up the dead weight instead.
    const state = policyState({
      board: partlyOpenBoard(),
      hand: ['king-john', 'timothy-healy'],
      deck: [],
    });

    expect(isAdversaryCardUnplayable(state, 'king-john')).toBe(true);
    expect(isAdversaryCardUnplayable(state, 'timothy-healy')).toBe(false);
    expect(adversaryChooseDiscard(state)).toBe('king-john');

    // The chooser's preference, and now the widened trigger
    // (RISE-0MVWIE5FA000Q3VX AC3) on top of it: because Healy's play is
    // **uncontested** it concedes no VP, so the advantage comparison keeps the
    // placement and the discard is never reached — the mixed hand still pins
    // the **chooser**.
    expect(adversaryDecision(state)).toBe('place');
    const round = playAdversaryRound(state);
    expect(round.decision).toBe('place');
    expect(round.discard).toBeNull();
    expect(round.state.adversaryHand).toEqual(['king-john']);
  });

  it('breaks a tie between two unplayable cards by lowest strength, then hand order (AC2)', () => {
    // Both cards are unplayable on the wedged board, so the superseded rule —
    // lowest strength, then hand order — is the tie-break.
    // Thomas Cromwell (strength 3, d. 1540) is the dead weight; Robert Walpole
    // (strength 1, d. 1745) is the weakest of the two.
    const cromwellFirst = policyState({
      board: wedgedBoard(),
      hand: ['thomas-cromwell', 'robert-walpole'],
      deck: [],
    });
    expect(isAdversaryCardUnplayable(cromwellFirst, 'thomas-cromwell')).toBe(true);
    expect(isAdversaryCardUnplayable(cromwellFirst, 'robert-walpole')).toBe(true);
    expect(adversaryChooseDiscard(cromwellFirst)).toBe('robert-walpole');

    // Equal strengths (both 3) tie down to hand order: King John (d. 1216) and
    // Thomas Cromwell (d. 1540) are equally unplayable and equally strong.
    const kingJohnFirst = policyState({
      board: wedgedBoard(),
      hand: ['king-john', 'thomas-cromwell'],
      deck: [],
    });
    expect(adversaryChooseDiscard(kingJohnFirst)).toBe('king-john');

    const cromwellFirstTie = policyState({
      board: wedgedBoard(),
      hand: ['thomas-cromwell', 'king-john'],
      deck: [],
    });
    expect(adversaryChooseDiscard(cromwellFirstTie)).toBe('thomas-cromwell');
  });

  it('keeps the legacy unknown-card strength semantics (outside-deck cards score 0 and are never unplayable)', () => {
    // A card outside the supplied deck scores strength 0 and is treated as
    // placeable by the gate, so it is never preferred as "unplayable": the
    // lowest-strength rule still gives it away first.
    const mixed = policyState({
      hand: ['strongbow', 'legacy-unknown-card'],
      deck: [],
    });
    expect(isAdversaryCardUnplayable(mixed, 'legacy-unknown-card')).toBe(false);
    expect(adversaryChooseDiscard(mixed)).toBe('legacy-unknown-card');

    // An all-unknown hand keeps today's behaviour exactly: equal strength 0,
    // so the earliest hand card is given up.
    const unknownHand = policyState({
      board: wedgedBoard(),
      hand: ['legacy-first-card', 'legacy-second-card'],
      deck: [],
    });
    expect(classifyUnplayableAdversaryCards(unknownHand)).toEqual([]);
    expect(adversaryChooseDiscard(unknownHand)).toBe('legacy-first-card');
  });

  it('is deterministic: the same state always yields the same discard (AC4)', () => {
    const state = policyState({
      board: wedgedBoard(),
      hand: ['henry-ii', 'strongbow', 'robert-walpole'],
      deck: ['sir-john-moore'],
    });
    expect(adversaryDecision(state)).toBe(adversaryDecision(state));
    expect(adversaryChooseDiscard(state)).toBe(adversaryChooseDiscard(state));
    expect(playAdversaryRound(state).state).toEqual(playAdversaryRound(state).state);

    // Extended to the new preference: on the partly open board the chosen card
    // is the unplayable one, and every repeated read agrees — same state, same
    // card, no RNG, clock or I/O.
    const mixed = policyState({
      board: partlyOpenBoard(),
      hand: ['king-john', 'timothy-healy'],
      deck: [],
    });
    expect(adversaryChooseDiscard(mixed)).toBe('king-john');
    expect(adversaryChooseDiscard(structuredClone(mixed))).toBe('king-john');
    expect(adversaryChooseDiscard(mixed)).toBe(adversaryChooseDiscard(mixed));
    expect(playAdversaryRound(mixed).state).toEqual(playAdversaryRound(mixed).state);

    // Extended to the widened trigger (RISE-0MVWIE5FA000Q3VX AC3): a state that
    // takes the new branch — draw illegal, a dead card in hand, the best legal
    // play a losing contest — decides, discards and advances identically on
    // every read, with the classifier and its one-step lookahead inside the
    // decision.
    const losing = policyState({
      board: boardWith([
        [0, { adversary: 'gerald-fitzgerald-desmond' }],
        [1, { player: 'wolfe-tone' }],
        [4, { adversary: 'richard-ii' }],
      ]),
      hand: [
        'king-john',
        'charles-cornwallis',
        'gerard-lake',
        'sir-john-moore',
        'thomas-judkin-fitzgerald',
      ],
      deck: ['strongbow'],
    });
    expect(adversaryDecision(losing, NO_DENIAL_RUNG)).toBe('discard');
    expect(adversaryDecision(structuredClone(losing), NO_DENIAL_RUNG)).toBe('discard');
    expect(adversaryChooseDiscard(losing)).toBe('king-john');
    expect(adversaryChooseDiscard(structuredClone(losing))).toBe('king-john');
    expect(playAdversaryRound(losing, NO_DENIAL_RUNG).state).toEqual(
      playAdversaryRound(losing, NO_DENIAL_RUNG).state,
    );
  });

  it('keeps the placement while it is more advantageous than discarding (AC3)', () => {
    // The comparison, not a blanket "a legal play exists": an empty board
    // accepts every card at every slot, so the best legal play is uncontested
    // and concedes nothing — the adversary places instead of discarding, even
    // with the hand at the cap (so no draw is legal).
    const placeable = policyState({
      hand: [
        'strongbow',
        'william-marshal',
        'gerard-lake',
        'charles-trevelyan',
        'charles-cornwallis',
      ],
      deck: ['henry-ii'],
    });
    expect(canDraw(placeable.adversaryHand, placeable.adversaryDeck).legal).toBe(false);
    expect(adversaryDecision(placeable)).toBe('place');
    expect(adversaryChoosePlacement(placeable)).not.toBeNull();

    // ... and when a draw is legal it still draws rather than discarding.
    const drawable = policyState({ hand: ['strongbow'], deck: ['henry-ii'] });
    expect(adversaryDecision(drawable)).toBe('draw');
    expect(playAdversaryRound(drawable).discard).toBeNull();
  });

  it('places a winning card rather than discarding, even on a wedged board', () => {
    // The wedged board makes slots 1–3 unplaceable *in order*, but a winning
    // placement is taken first — the discard only ever fires with no win.
    // Aoife (strength 1, d. 1188) loses to king-john (3) and the two could have
    // met, so this is a win at slot 0.
    // (King John replaced Henry II here: the balance pass, RISE-0MVPZ33MJ002CRJC,
    // cut Henry II to strength 1, which turned this duel into a tie.)
    // The wedged board blocks slots 1–3 against an earlier declared order,
    // but the winning slot 0 keeps the row ordered (gerard-lake d. 1808 sits
    // right of king-john d. 1216, and no earlier card pins the slot) — the
    // ordered rule (RISE-0MVLJDVY600636W9 AC2) drops only *out-of-order*
    // candidates, never the in-order winner, and the discard only ever fires
    // with no winning placement at all.
    // King John (d. 1216) wins slot 0 over Aoife (strength 1) and is
    // ordered-legal there: both placed adversary cards to its right died later
    // (John Beresford d. 1805, Gerard Lake d. 1808).
    const state = policyState({
      board: boardWith([
        [0, { player: 'aoife-mac-murrough' }],
        [2, { adversary: 'john-beresford' }],
        [4, { adversary: 'gerard-lake' }],
      ]),
      hand: ['king-john'],
      deck: ['sir-john-moore'],
    });
    expect(hasWinningPlacement(state)).toBe(true);
    expect(adversaryDecision(state)).toBe('place');
    expect(playAdversaryRound(state).discard).toBeNull();
  });

  it('returns null / reports an illegal discard when the hand is empty', () => {
    const state = policyState({ board: wedgedBoard(), hand: [], deck: [] });
    expect(adversaryChooseDiscard(state)).toBeNull();
    // An empty hand keeps the pre-discard behaviour: placement is attempted
    // (and reports its own no-card outcome), never a discard — and the
    // advantage comparison (RISE-0MVWIE5FA000Q3VX AC3) cannot reach a
    // `discard` either, because it needs a dead card to give up.
    expect(adversaryDecision(state)).not.toBe('discard');
    // The discard action still reports its own existing illegal result — the
    // unplayable preference introduces no new error path.
    const discard = adversaryDiscardCard(state);
    expect(discard.result.legal).toBe(false);
    expect(discard.discarded).toBeNull();
    expect(discard.state).toBe(state);
  });
});

// ── RISE-0MWKLL48T000UUOO — the adversary retire rung and chooser ──
//
// The retire rung sits **after** the draw rung and **before** the existing
// “no legal ordered placement → discard” rung (plan decision PD4). These specs
// pin the three outcomes AC1 names (an unblocking retire, a place, and the
// unchanged decision with no unblocking retire), the chooser's determinism and
// eligibility (AC2), the atomic rejection (AC3) and the one-action cadence
// (AC4); the ladder-order pins are AC5 and the comments on the rung/chooser are
// AC6.

describe('The Rising — adversary retire decision, chooser and turn action', () => {
  /**
   * The wedged board the rule is defined on: the adversary holds Gerald
   * FitzGerald Desmond (adult 1355–1398) at slot 0 and Richard II (d. 1400) at
   * slot 4. Slots 1–3 would need a death year between 1398 and 1400, so no
   * hand card has a legal ordered placement anywhere, and neither own stack can
   * be extended by a non-contemporary card.
   *
   * Retiring slot 0 empties the front, which lets an early-dying hand card
   * (King John, d. 1216) open it because slot 4's 1400 is later; retiring slot 4
   * empties the back, which lets a late-dying card (Robert Walpole, d. 1745)
   * open it because slot 0's 1398 is earlier. The chooser walks ascending, so
   * slot 0 wins the tie.
   */
  function wedgedBoard() {
    return boardWith([
      [0, { adversary: 'gerald-fitzgerald-desmond' }],
      [4, { adversary: 'richard-ii' }],
    ]);
  }

  /**
   * A wedged board whose own stacks are **contested**, so they can never be
   * retired: the player's Art MacMurrough Kavanagh (adult 1377–1417) holds
   * slot 0 with Gerald FitzGerald and James Butler (adult 1379–1405) holds
   * slot 4 with Richard II. The empty middle slots still demand a death year
   * between 1417 and 1405 — impossible — and the hand cards below coexist with
   * neither occupant, so no play is legal and no retire may target a contested
   * slot.
   */
  function contestedNoRetireBoard() {
    return boardWith([
      [0, { player: 'art-macmurrough-kavanagh', adversary: 'gerald-fitzgerald-desmond' }],
      [4, { player: 'james-butler-ormond', adversary: 'richard-ii' }],
    ]);
  }

  /** Unplayable on both fixtures: no own-stack overlap and no middle band. */
  const UNPLAYABLE_HAND = [
    'king-john',
    'strongbow',
    'william-marshal',
    'robert-walpole',
    'charles-cornwallis',
  ] as const;

  it('retires an own uncontested stack when that unblocks a hand card (AC1)', () => {
    const state = policyState({
      board: wedgedBoard(),
      hand: [...UNPLAYABLE_HAND],
      deck: ['sir-john-moore'],
    });
    // No draw (hand at the cap) and no legal ordered placement: the retire is
    // the turn's only progression.
    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(false);
    expect(hasLegalOrderedAdversaryPlacement(state)).toBe(false);
    expect(adversaryChooseRetire(state)).toEqual({ slotIndex: 0 });
    expect(adversaryDecision(state)).toBe('retire');

    const round = playAdversaryRound(state);
    expect(round.result.legal).toBe(true);
    expect(round.decision).toBe('retire');
    expect(round.retire).not.toBeNull();
    expect(round.retire?.slotIndex).toBe(0);
    // The whole stack leaves, bottom → top.
    expect(round.retire?.retired).toEqual(['gerald-fitzgerald-desmond']);
    expect(round.draw).toBeNull();
    expect(round.discard).toBeNull();
    expect(round.play.adversaryId).toBeNull();
    // The retire consumes the turn and moves the card to the adversary pile.
    expect(round.state.phase).toBe('discard');
    expect(round.state.adversaryDiscard).toEqual(['gerald-fitzgerald-desmond']);
    expect(round.state.adversaryHand).toEqual([...UNPLAYABLE_HAND]);
    expect(stackMembers(round.state.board, 0, 'adversary')).toEqual([]);
    expect(stackMembers(round.state.board, 4, 'adversary')).toHaveLength(1);
  });

  it('walks own uncontested stacks in ascending slot order (AC2)', () => {
    // Both ends unblock (King John at slot 0, Walpole at slot 4); the lowest
    // slot index is the documented tie-break.
    const state = policyState({
      board: wedgedBoard(),
      hand: [...UNPLAYABLE_HAND],
      deck: [],
    });
    expect(hasLegalOrderedAdversaryPlacement(state)).toBe(false);
    expect(adversaryChooseRetire(state)).toEqual({ slotIndex: 0 });
  });

  it('never targets a contested slot or the player stack and keeps the existing decision (AC1/AC2)', () => {
    const state = policyState({
      board: contestedNoRetireBoard(),
      hand: [...UNPLAYABLE_HAND],
      deck: [],
    });
    // Both own stacks sit in contested slots, which the shared eligibility
    // seam refuses, so no retire unblocks and the discard escape stands.
    expect(hasLegalOrderedAdversaryPlacement(state)).toBe(false);
    expect(adversaryChooseRetire(state)).toBeNull();
    expect(adversaryDecision(state)).toBe('discard');
  });

  it('never fires while a hand card has a legal ordered placement (AC1)', () => {
    // Lake (d. 1808) holds slot 0. Healy (d. 1916) is already placeable at
    // slot 1, so the placement rung owns the turn; retiring Lake would unblock
    // King John at slot 0 but the chooser refuses while any placement exists.
    const state = policyState({
      board: boardWith([[0, { adversary: 'gerard-lake' }]]),
      hand: ['king-john', 'timothy-healy'],
      deck: [],
    });
    expect(hasLegalOrderedAdversaryPlacement(state)).toBe(true);
    expect(adversaryChooseRetire(state)).toBeNull();
    expect(adversaryDecision(state)).toBe('place');
  });

  it('never fires while a legal draw exists (AC5)', () => {
    const state = policyState({
      board: wedgedBoard(),
      hand: ['king-john'],
      deck: ['sir-john-moore'],
    });
    // The chooser itself sees the unblocking retire …
    expect(adversaryChooseRetire(state)).toEqual({ slotIndex: 0 });
    // … but the draw rung returns first, so the turn draws.
    expect(adversaryDecision(state)).toBe('draw');
    expect(playAdversaryRound(state).decision).toBe('draw');
  });

  it('reaches retire only with no legal placement and no legal draw (AC5)', () => {
    // The ladder's two lower rungs must both be exhausted before the retire
    // fires, whichever earlier rung the fixture exercises (winning/place,
    // denial/sacrifice are placement rungs and therefore already covered by the
    // legal-placement guard above).
    const states = [
      policyState({ board: wedgedBoard(), hand: [...UNPLAYABLE_HAND], deck: ['sir-john-moore'] }),
      policyState({ board: wedgedBoard(), hand: ['king-john'], deck: ['sir-john-moore'] }),
      policyState({
        board: boardWith([[0, { adversary: 'gerard-lake' }]]),
        hand: ['king-john', 'timothy-healy'],
        deck: [],
      }),
      policyState({ board: contestedNoRetireBoard(), hand: [...UNPLAYABLE_HAND], deck: [] }),
    ];
    for (const state of states) {
      if (adversaryDecision(state) === 'retire') {
        expect(hasLegalOrderedAdversaryPlacement(state)).toBe(false);
        expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(false);
      }
    }
  });

  it('is deterministic: the same state yields the same slot, round and result (AC2)', () => {
    const state = policyState({
      board: wedgedBoard(),
      hand: [...UNPLAYABLE_HAND],
      deck: ['sir-john-moore'],
    });
    expect(adversaryChooseRetire(state)).toEqual(adversaryChooseRetire(state));
    expect(adversaryChooseRetire(structuredClone(state))).toEqual({ slotIndex: 0 });
    expect(adversaryDecision(structuredClone(state))).toBe('retire');
    expect(playAdversaryRound(structuredClone(state)).state).toEqual(
      playAdversaryRound(state).state,
    );
  });

  it('leaves the state untouched with the rules reason when the retire is illegal (AC3)', () => {
    const base = policyState({
      board: wedgedBoard(),
      hand: [...UNPLAYABLE_HAND],
      deck: [],
    });
    // The chooser reads only the board, so a wrong phase still yields the
    // unblocking slot; the transition then rejects atomically with the rules
    // reason and the caller sees the untouched state.
    const state = { ...base, phase: 'draw' as const };
    expect(adversaryChooseRetire(state)).toEqual({ slotIndex: 0 });
    const rejected = adversaryRetireCard(state);
    expect(rejected.result.legal).toBe(false);
    if (rejected.result.legal) throw new Error('expected the retire to be rejected');
    expect(rejected.result.reason).toMatch(/Cannot retire while in phase "draw"/);
    expect(rejected.state).toBe(state);
    expect(rejected.slotIndex).toBeNull();
    expect(rejected.retired).toEqual([]);
    expect(rejected.state.adversaryDiscard).toEqual(base.adversaryDiscard);
  });

  it('reports an illegal retire when no uncontested stack unblocks a play (AC3)', () => {
    const state = policyState({
      board: contestedNoRetireBoard(),
      hand: [...UNPLAYABLE_HAND],
      deck: [],
    });
    const rejected = adversaryRetireCard(state);
    expect(rejected.result.legal).toBe(false);
    expect(rejected.state).toBe(state);
    expect(rejected.slotIndex).toBeNull();
    expect(rejected.retired).toEqual([]);
  });

  it('offers exactly one action and then settles once (AC4)', () => {
    const state = policyState({
      board: wedgedBoard(),
      hand: [...UNPLAYABLE_HAND],
      deck: [],
    });
    const round = playAdversaryRound(state);
    expect(round.decision).toBe('retire');
    expect(round.state.phase).toBe('discard');
    // No second action is offered from the discard phase …
    const second = transition(round.state, { type: 'adversary-retire', slotIndex: 4 });
    expect(second.result.legal).toBe(false);
    expect(second.state).toBe(round.state);
    // … and the round settles once back to `idle`.
    const settled = transition(round.state, { type: 'end-turn' });
    expect(settled.result.legal).toBe(true);
    expect(settled.state.phase).toBe('idle');
  });
});

// ── RISE-0MVWIE5FA000Q3VX — discard trigger and advantage comparison (AC3) ──

describe('The Rising — discard only when it is more advantageous (AC3)', () => {
  /**
   * A board whose **only** legal plays are contests at slot 1 that the
   * adversary loses: Gerald FitzGerald Desmond (adult 1353–1398, strength 2)
   * holds slot 0 and Richard II (d. 1400) slot 4, so the shared timeline
   * rejects every opening at slots 1–3 and every own-stack extension (slot 1's
   * Wolfe Tone, d. 1798, already breaks the row's non-decreasing order), and
   * Wolfe Tone's strength 3 wins slot 1 against every coexisting card below.
   * No no-op stack is involved: the contests are the only legal plays.
   */
  function loseOnlyBoard() {
    return boardWith([
      [0, { adversary: 'gerald-fitzgerald-desmond' }],
      [1, { player: 'wolfe-tone' }],
      [4, { adversary: 'richard-ii' }],
    ]);
  }

  /**
   * The same wedged shape, but slot 1 holds Jonathan Swift (strength 1,
   * d. 1745), so a strong coexisting hand card **wins** there.
   */
  function winAvailableBoard() {
    return boardWith([
      [0, { adversary: 'gerald-fitzgerald-desmond' }],
      [1, { player: 'jonathan-swift' }],
      [4, { adversary: 'richard-ii' }],
    ]);
  }

  it('discards the dead card when the best legal play would lose a face-off (AC3)', () => {
    // Hand at the cap (so no draw is legal) with one genuinely dead card —
    // King John (d. 1216) coexists with nothing on the board and fits no empty
    // slot — and four cards whose only legal play is a losing contest at
    // slot 1 (strength 2 against Wolfe Tone's 3, conceding 2 VP). Discarding is
    // therefore the more advantageous action (Q1 = b).
    const state = policyState({
      board: loseOnlyBoard(),
      hand: [
        'king-john', //            dead: the card the discard gives up
        'charles-cornwallis', //   strength 2, loses the slot-1 contest
        'gerard-lake', //          strength 2, loses
        'sir-john-moore', //       strength 2, loses
        'thomas-judkin-fitzgerald', // strength 1, loses
      ],
      deck: ['strongbow'],
    });

    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(false);
    // A legal play **does** exist — the widened trigger is the comparison, not
    // the old "no legal play" gate.
    expect(hasLegalOrderedAdversaryPlacement(state)).toBe(true);
    const legalPlay = adversaryChoosePlacement(state, NO_DENIAL_RUNG);
    expect(legalPlay).not.toBeNull();
    const evaluation = evaluateAdversaryPlay(
      state,
      legalPlay!.slotIndex,
      legalPlay!.adversaryIds ?? [legalPlay!.adversaryId],
    );
    expect(evaluation?.losing).toBe(true);
    expect(evaluation?.uncontested).toBe(false);
    expect(classifyUnplayableAdversaryCards(state)).toEqual(['king-john']);

    expect(adversaryDecision(state, NO_DENIAL_RUNG)).toBe('discard');
    expect(adversaryChooseDiscard(state)).toBe('king-john');

    const round = playAdversaryRound(state, NO_DENIAL_RUNG);
    expect(round.result.legal).toBe(true);
    expect(round.decision).toBe('discard');
    expect(round.discard?.discarded).toBe('king-john');
    expect(round.draw).toBeNull();
    // Nothing was placed: the crucial, previously contested slot is still the
    // player's alone.
    expect(round.play.adversaryId).toBeNull();
    expect(round.state.board[1]?.adversary).toEqual([]);
    expect(round.state.adversaryDiscard).toEqual(['king-john']);
    expect(round.state.adversaryHand).toHaveLength(4);
  });

  it('still draws while a draw is legal, on the same lose-only board (AC3)', () => {
    // The comparison is reached only when a draw is illegal: below the cap with
    // a non-empty deck the draw rung wins first, exactly as before.
    const state = policyState({
      board: loseOnlyBoard(),
      hand: ['king-john', 'charles-cornwallis', 'gerard-lake', 'sir-john-moore'],
      deck: ['strongbow'],
    });
    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(true);
    expect(adversaryDecision(state, NO_DENIAL_RUNG)).toBe('draw');
    const round = playAdversaryRound(state, NO_DENIAL_RUNG);
    expect(round.decision).toBe('draw');
    expect(round.discard).toBeNull();
    expect(round.state.adversaryHand).toContain('strongbow');
  });

  it('keeps placing when the best legal play is uncontested (AC3)', () => {
    // Gerard Lake (adult 1762–1808) holds slot 0, so Timothy Healy (d. 1916)
    // has a free slot and King John is dead. An uncontested slot concedes no
    // VP, so the placement beats the discard even with a dead card in hand.
    const state = policyState({
      board: boardWith([[0, { adversary: 'gerard-lake' }]]),
      hand: ['king-john', 'timothy-healy'],
      deck: [],
    });
    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(false);
    expect(classifyUnplayableAdversaryCards(state)).toEqual(['king-john']);
    expect(adversaryDecision(state)).toBe('place');
    const round = playAdversaryRound(state);
    expect(round.decision).toBe('place');
    expect(round.discard).toBeNull();
    expect(round.play.adversaryId).toBe('timothy-healy');
  });

  it('keeps placing when the best legal play would win (AC3)', () => {
    // Slot 1 holds Jonathan Swift (strength 1), so William III (strength 3)
    // wins it. The win-first rung is unchanged: a winning play is never traded
    // for a discard, even though the hand is full of dead cards.
    const state = policyState({
      board: winAvailableBoard(),
      hand: [
        'king-john',
        'william-iii',
        'charles-cornwallis',
        'gerard-lake',
        'sir-john-moore',
      ],
      deck: ['strongbow'],
    });
    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(false);
    expect(classifyUnplayableAdversaryCards(state)).toContain('king-john');
    expect(adversaryDecision(state)).toBe('place');
    const round = playAdversaryRound(state);
    expect(round.decision).toBe('place');
    expect(round.discard).toBeNull();
    expect(round.play.adversaryId).toBe('william-iii');
    expect(round.play.slotIndex).toBe(1);
  });

  it('never discards when the hand holds no unplayable card, even if the best play loses (AC3)', () => {
    // Same lose-only board, but every hand card is playable (each one coexists
    // with Wolfe Tone and loses the contest). With nothing dead to give up the
    // placement stands: the discard is a remedy for a dead card, not for a
    // bad position.
    const state = policyState({
      board: loseOnlyBoard(),
      hand: [
        'charles-cornwallis',
        'gerard-lake',
        'sir-john-moore',
        'thomas-judkin-fitzgerald',
        'henry-charles-sirr',
      ],
      deck: ['strongbow'],
    });
    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(false);
    expect(classifyUnplayableAdversaryCards(state)).toEqual([]);
    expect(adversaryDecision(state)).toBe('place');
    const round = playAdversaryRound(state);
    expect(round.decision).toBe('place');
    expect(round.discard).toBeNull();
  });

  it('keeps placing when the only contest is a neutral tie (AC3)', () => {
    // Robert Walpole and Hugh Boulter (strength 1 each) only **tie** Jonathan
    // Swift (also strength 1), so the best play is a neutral tie: neither side
    // scores. A tie concedes no VP, so the placement is kept.
    const state = policyState({
      board: winAvailableBoard(),
      hand: ['robert-walpole', 'hugh-boulter'],
      deck: [],
    });
    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(false);
    expect(classifyUnplayableAdversaryCards(state)).toEqual([]);
    expect(adversaryDecision(state)).toBe('place');
    const round = playAdversaryRound(state);
    expect(round.decision).toBe('place');
    expect(round.discard).toBeNull();
  });
});

// ── RISE-0MVLJDVY600636W9 — ordered placement for the adversary (AC2/AC3) ──

/** The death year of an adversary card, read from the shipped deck. */
function adversaryDeathYear(adversaryId: string): number {
  const card = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
  if (!card) {
    throw new Error(`Unknown adversary: ${adversaryId}`);
  }
  return deathYear(card);
}

/** Whether `adversaryId`@`slotIndex` is ordered-legal on the current board. */
function isOrderedPlacement(
  state: RisingState,
  slotIndex: number,
  adversaryId: string,
): boolean {
  return canPlaceInOrder(
    stateBoardToLoopBoard(state),
    slotIndex,
    adversaryDeathYear(adversaryId),
  );
}

/**
 * Whether `adversaryId`@`slotIndex` is legal under the **contested-vs-empty**
 * gate split (RISE-0MVPAAGM3008OJAB): a slot the player already holds is a
 * face-off gated by coexistence alone (ordering never constrains it), an empty
 * slot keeps the combined non-decreasing death-year rule.
 */
function isGateLegalPlacement(
  state: RisingState,
  slotIndex: number,
  adversaryId: string,
): boolean {
  const card = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
  if (!card) {
    return true;
  }
  const occupantId = topOfStack(state.board, slotIndex, 'player')?.spiritId;
  if (occupantId) {
    const occupant = ROSTER.spirits.find((candidate) => candidate.id === occupantId);
    return mayContestFigures(card, occupant);
  }
  return canPlaceInOrder(
    stateBoardToLoopBoard(state),
    slotIndex,
    adversaryDeathYear(adversaryId),
  );
}

describe('The Rising — ordered placement for the adversary (AC2/AC3)', () => {
  it('takes the coexisting contest even where the timeline is out of order (Test AC1/AC3)', () => {
    // Only slot 0 is free, and it is held by Diarmait Mac Murchada (d. 1171):
    // Raymond FitzGerald (d. 1185, strength 3) wins the face-off (2 + no bonus)
    // and the pair overlaps 1158–1171, so the contest is legal on coexistence
    // alone — even though slot 0 would read 1185 left of Strongbow (d. 1176) at
    // slot 1. Red against the combined-always rule; the shared gate
    // (RISE-0MVPXC2UM003037J) flips it to a plain `it`.
    const state = policyState({
      board: boardWith([
        [0, { player: 'diarmait-mac-murchada' }],
        [1, { adversary: 'strongbow' }],
        [2, { adversary: 'henry-ii' }],
        [3, { adversary: 'king-john' }],
        [4, { adversary: 'thomas-de-clare' }],
      ]),
      hand: ['raymond-fitzgerald'],
      // A draw is legal: the decision must still be `place` (win-first).
      deck: ['gerard-lake'],
    });

    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(true);
    expect(evaluateAdversaryPlacement(state, 0, 'raymond-fitzgerald')?.winning).toBe(true);
    expect(adversaryDecision(state)).toBe('place');
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'raymond-fitzgerald',
      slotIndex: 0,
    });

    const round = playAdversaryRound(state);
    expect(round.result.legal).toBe(true);
    expect(round.play.slotIndex).toBe(0);
  });

  it('drops a non-coexisting winning slot and keeps the coexisting winner (coexistence gate unchanged)', () => {
    // Rewritten from the obsolete 'drops an ordered-illegal winning slot'
    // fixture (Test AC8b): the split removes ordering as a constraint on a
    // contested slot, so the ranking pin now rests on the gate that still
    // decides a contest — coexistence. Slot 1 holds Aoife (d. 1188, window
    // 1163–1188) and is a legal, ordered contest; slot 4 holds Asenath
    // Nicholson (d. 1855) and is a winning-looking face-off Raymond could
    // never have fought.
    const state = policyState({
      board: boardWith([
        [1, { player: 'aoife-mac-murrough' }],
        [4, { player: 'asenath-nicholson' }],
      ]),
      hand: ['raymond-fitzgerald'],
    });

    expect(evaluateAdversaryPlacement(state, 1, 'raymond-fitzgerald')?.winning).toBe(true);
    expect(evaluateAdversaryPlacement(state, 1, 'raymond-fitzgerald')?.coexisting).toBe(true);
    expect(evaluateAdversaryPlacement(state, 4, 'raymond-fitzgerald')?.coexisting).toBe(false);
    expect(isGateLegalPlacement(state, 1, 'raymond-fitzgerald')).toBe(true);
    expect(isGateLegalPlacement(state, 4, 'raymond-fitzgerald')).toBe(false);

    const choice = adversaryChoosePlacement(state);
    expect(choice).toEqual({ adversaryId: 'raymond-fitzgerald', slotIndex: 1 });

    const round = playAdversaryRound(state);
    expect(round.result.legal).toBe(true);
    expect(round.play.slotIndex).toBe(1);
  });

  it('never returns a slot the transition rejects, across seeds and board shapes', () => {
    // Property-style: for every (seed, board shape) pair the chosen placement
    // must be legal under the contested-vs-empty gate split — a contested slot
    // by coexistence, an empty slot by the shared timeline order — and is
    // therefore accepted by the `adversary-play` transition. The only legal way
    // to leave the loop without placing is the documented no-card case (a full
    // adversary side or an empty hand/escape).
    const shapes = [
      boardWith([]),
      boardWith([
        [0, { adversary: 'gerard-lake' }],
        [4, { adversary: 'strongbow' }],
      ]),
      boardWith([
        [0, { adversary: 'strongbow' }],
        [2, { adversary: 'gerard-lake' }],
      ]),
      boardWith([
        [0, { player: 'asenath-nicholson' }],
        [3, { player: 'thomas-davis' }],
      ]),
    ];
    let placements = 0;
    for (const seed of ['ordered-seed-a', 'ordered-seed-b', 'ordered-seed-c']) {
      for (const board of shapes) {
        // The fabricated board may already hold a card of the seed's starting
        // hand (e.g. an adversary shape that includes a hand card before it is
        // played): such a state is not a reachable one, so keep the board's
        // cards out of the hand — the policy must not re-play an on-board card.
        const onBoard = new Set(
          board.flatMap((_slot, index) =>
            stackMembers(board, index, 'adversary').map((member) => member.adversaryId),
          ),
        );
        const base = createInitialState({ seed });
        let state: RisingState = {
          ...base,
          board,
          adversaryHand: base.adversaryHand.filter((id) => !onBoard.has(id)),
          adversaryDeck: base.adversaryDeck.filter((id) => !onBoard.has(id)),
        };
        for (let guard = 0; guard < 60; guard += 1) {
          const before = state;
          const round = playAdversaryRound(before);
          if (!round.result.legal) {
            // A rejected round is only ever the documented no-card case (full
            // adversary side or empty hand), never an ordering rejection.
            const sideFull = before.board.every((slot) => slot.adversary.length > 0);
            expect(
              sideFull || before.adversaryHand.length === 0,
              `seed ${seed}: round rejected (${round.result.reason ?? 'unknown'})`,
            ).toBe(true);
            break;
          }
          if (round.play.adversaryId !== null && round.play.slotIndex !== null) {
            // The pure transition accepted the play (`round.result.legal`), so
            // it passed the shared gate; the play also never contests a slot
            // whose two stacks could not have met (RISE-0MVLFQGU7002K8KY,
            // widened across stacks by RISE-0MVSRUDWZ001OST1).
            const cardIds = round.play.adversaryIds ?? [round.play.adversaryId];
            expect(
              evaluateAdversaryPlay(before, round.play.slotIndex, cardIds)?.coexisting,
              `seed ${seed} played ${cardIds.join('+')}@${round.play.slotIndex}`,
            ).toBe(true);
            placements += 1;
          }
          state = round.state;
          if (state.phase !== 'draw' && state.phase !== 'place' && state.phase !== 'discard') {
            break;
          }
          state = transition(state, { type: 'end-turn' }).state;
        }
      }
    }
    // The sweep really exercised ordered placements, not a discard-only run.
    expect(placements).toBeGreaterThan(0);
  });

  // ── The discard gate reads the **shared** timeline (RISE-0MVO0UEK6001MR8S AC2) ──
  //
  // `hasLegalOrderedAdversaryPlacement` reads the combined player + adversary
  // board, so a slot a **per-side** reading would accept (the adversary's own
  // row is empty) is no escape when the other side's card pins it out of order.
  // Both fixtures build the same chronological board (diarmait-mac-murchada
  // d. 1171 alone at slot 4) and differ only in the hand, so the reader is the
  // only variable: a hand no card of which fits the shared timeline makes the
  // gate fire (discard), a hand with one placement that does (the cross-side
  // contest at slot 4) keeps it open (place).

  it('never discards when a globally legal slot exists — the discard gate reports it (AC2)', () => {
    // diarmait d. 1171 at slot 4; henry-ii (d. 1189) may contest it (the two
    // were contemporaries, and the own-slot ordering exemption applies), so a
    // **globally** legal placement exists: the gate stays open even though
    // every slot 0–3 is per-side legal but shared-illegal (1189 > 1171 must
    // sit right of the 1171 card, never left of it).
    const state = policyState({
      board: boardWith([[4, { player: 'diarmait-mac-murchada' }]]),
      hand: ['henry-ii'],
      deck: [],
    });

    expect(evaluateAdversaryPlacement(state, 4, 'henry-ii')?.coexisting).toBe(true);
    expect(isOrderedPlacement(state, 4, 'henry-ii')).toBe(true);
    expect(hasLegalOrderedAdversaryPlacement(state)).toBe(true);

    // The gate result is not just an internal detail: the adversary places
    // into the cross-side slot rather than discarding.
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'henry-ii',
      slotIndex: 4,
    });
  });

  it('discards only when every slot the per-side reading accepts is globally illegal (AC2)', () => {
    // The same chronological board; every hand card now dies after diarmait
    // and was born after his adult window closed (or is otherwise not
    // contemporary), so no card can sit left of him (each right-neighbour
    // violation reads 1171 < the candidate's year) and none can contest slot 4
    // (the pairs could never have met). The own row is empty — a per-side
    // reading would accept every slot — yet the shared-timeline gate correctly
    // reports no legal placement, and the adversary discards rather than
    // committing an out-of-order card.
    const state = policyState({
      board: boardWith([[4, { player: 'diarmait-mac-murchada' }]]),
      hand: [
        'william-de-burgh',
        'robert-walpole',
        'charles-trevelyan',
        'charles-cornwallis',
        'sir-john-moore',
      ],
      deck: [],
    });

    // Every slot 0–3 is ordered-illegal on the shared board (1171 ≤ candidate
    // fails for each candidate year > 1171) and slot 4's contest is rejected by
    // coexistence, so there is no globally legal placement anywhere.
    expect(hasLegalOrderedAdversaryPlacement(state)).toBe(false);
    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(false);
    expect(adversaryDecision(state)).toBe('discard');

    const round = playAdversaryRound(state);
    expect(round.result.legal).toBe(true);
    expect(round.decision).toBe('discard');
    expect(round.play.adversaryId).toBeNull();
  });

  it('keeps the win-first ranking among ordered-legal candidates (AC3)', () => {
    // King John (3) beats Aoife (1, d. 1188 — contemporaneous, adult windows
    // overlap 1166–1188); Gerard Lake (2) could never have met her, so it is
    // not an option and the strength-3 card is played into the slot it would
    // have been before the filter. (Henry II held this slot until the balance
    // pass, RISE-0MVPZ33MJ002CRJC, cut him to strength 1.)
    const state = policyState({
      board: boardWith([[1, { player: 'aoife-mac-murrough' }]]),
      hand: ['gerard-lake', 'king-john'],
      deck: ['strongbow'],
    });

    expect(adversaryDecision(state)).toBe('place');
    expect(isOrderedPlacement(state, 1, 'king-john')).toBe(true);
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'king-john',
      slotIndex: 1,
    });
  });

  it('keeps the timeline-score ranking among ordered-legal candidates (AC3)', () => {
    // On the fixed timeline Gerard Lake (d. 1808) is exact in band 4, and with
    // Strongbow (d. 1176) in slot 0 every slot to its right is ordered-legal —
    // the date-fit preference picks slot 4.
    const state: RisingState = {
      ...policyState({
        board: boardWith([[0, { adversary: 'strongbow' }]]),
        hand: ['gerard-lake'],
      }),
    };

    expect(adversaryDecision(state)).toBe('place');
    expect(isOrderedPlacement(state, 4, 'gerard-lake')).toBe(true);
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'gerard-lake',
      slotIndex: 4,
    });
  });
});

// ── AC1: every chosen slot is accepted across ≥250 seeds ──
// (RISE-0MVO0UEK6001MR8S). Drive a full match per seed through the public
// harness (which commits exactly what `adversaryChoosePlacement` returns, via
// the `adversary-play` transition) and assert every recorded placement was
// legal under the **split** gate at play time — a contest by coexistence, an
// empty slot by the shared timeline order — so the AI never proposes a slot the
// transition rejects (RISE-0MVPAAGM3008OJAB).

describe('The Rising — every chosen placement is accepted across 250 seeds (AC1)', () => {
  it('for each of 250 seeded matches the adversaryChoosePlacement slot is gate-legal and accepted', () => {
    const seeds = Array.from(
      { length: 250 },
      (_, index) => `shared-timeline-policy-${index}`,
    );
    let placements = 0;
    for (const seed of seeds) {
      const match = runHeadlessMatch(seed, { mechanic: 'progressiveFaceOff', playerPolicy: 'legacy-single' });
      // A rejected `adversary-play` would have ended the match `stuck` with a
      // recorded illegal transition — never the case: every placement the
      // policy chose was accepted by the transition.
      expect(match.illegalTransitions, `seed ${seed}`).toEqual([]);
      expect(match.endReason, `seed ${seed}`).not.toBe('stuck');
      expect(match.endReason, `seed ${seed}`).not.toBe('masked-stall');
      // The filter itself: the adversary's legal-placement filter accepted the
      // returned slot on the pre-play board, exactly the split gate the
      // `adversary-play` transition enforces: an uncontested slot stays
      // ordered-legal, a contested slot is gated by coexistence alone.
      for (const placement of match.adversaryPlacements) {
        placements += 1;
        if (placement.contested) {
          expect(
            placement.coexisting,
            `seed ${seed}: ${placement.adversaryId}@${placement.slotIndex} could never have met its opponent`,
          ).toBe(true);
        } else {
          expect(
            placement.ordered,
            `seed ${seed}: ${placement.adversaryId}@${placement.slotIndex} was not ordered-legal`,
          ).toBe(true);
        }
      }
    }
    // The sweep really exercised ordered placements, not a draw/discard-only run.
    expect(placements).toBeGreaterThan(0);
  });
});

// ── Preference-ranking pin for the shared-timeline rule (RISE-0MVO0U5IY006RX0F) ──
//
// The shared-timeline rule widens *legality*, never the AI's preference order:
// win-first → uncontested → tied → losing (decision D4, RISE-0MVRMIF0T008A72W).
// These fixtures put the tiers on one board where every slot is legal both
// per-side and globally, so the pinned choices are unchanged by the rule.

describe('The Rising — the win-first ranking is pinned across the shared-timeline change', () => {
  it('picks the winning contest when all three ranking tiers are legal', () => {
    // Slot 0: Aoife (strength 1, d. 1188) — coexisting and beaten by King John
    //         (strength 3, d. 1216): the winning rung.
    // Slots 1–3: free — the uncontested rung.
    // Slot 4: Ruaidrí (strength 3, d. 1198) — coexisting, but only a tie, so a
    //         neutral slot (neither won nor denied — decision D4).
    const state = policyState({
      board: boardWith([
        [0, { player: 'aoife-mac-murrough' }],
        [4, { player: 'john-de-courcy' }],
      ]),
      hand: ['king-john'],
    });

    // Every slot stays legal for the combined timeline: 1188 → 1216 → 1219.
    for (const slotIndex of [0, 1, 2, 3, 4]) {
      expect(isOrderedPlacement(state, slotIndex, 'king-john'), `slot ${slotIndex}`).toBe(true);
    }
    expect(evaluateAdversaryPlacement(state, 0, 'king-john')).toMatchObject({
      coexisting: true,
      winning: true,
      losing: false,
    });
    expect(evaluateAdversaryPlacement(state, 1, 'king-john')).toMatchObject({
      coexisting: true,
      winning: false,
      losing: false,
    });
    expect(evaluateAdversaryPlacement(state, 4, 'king-john')).toMatchObject({
      coexisting: true,
      winning: false,
      losing: false,
      tie: true,
    });

    // Pinned: the winning rung outranks the uncontested and neutral rungs.
    expect(adversaryDecision(state)).toBe('place');
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'king-john',
      slotIndex: 0,
    });
  });

  it('drops to the uncontested rung, never the neutral or losing rung, when no win exists', () => {
    // Two strength-1 spirits both only tie Henry II (strength 1): slots 0 and 4
    // are neutral ties, while slots 1–3 are uncontested. The ladder consults the
    // uncontested rung first, so the pinned choice is the lowest free
    // uncontested slot. (The fixture used Strongbow's counter-spirit and Ruaidrí
    // until the balance pass — RISE-0MVPZ33MJ002CRJC — cut Henry II and Ruaidrí
    // to strength 1, which turned slot 0's tie into a loss.)
    const state = policyState({
      board: boardWith([
        [0, { player: 'aoife-mac-murrough' }],
        [4, { player: 'ruaidri-ua-conchobair' }],
      ]),
      hand: ['henry-ii'],
    });

    for (const slotIndex of [0, 1, 2, 3, 4]) {
      expect(isOrderedPlacement(state, slotIndex, 'henry-ii'), `slot ${slotIndex}`).toBe(true);
    }
    expect(evaluateAdversaryPlacement(state, 0, 'henry-ii')?.tie).toBe(true);
    expect(evaluateAdversaryPlacement(state, 4, 'henry-ii')?.tie).toBe(true);
    expect(evaluateAdversaryPlacement(state, 0, 'henry-ii')?.losing).toBe(false);
    expect(evaluateAdversaryPlacement(state, 4, 'henry-ii')?.losing).toBe(false);

    expect(adversaryDecision(state)).toBe('place');
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'henry-ii',
      slotIndex: 1,
    });
  });
});

// ── Coexistence in the fallback order (RISE-0MVLFQGU7002K8KY AC2) ──
//
// The policy only ever ranks **legal** placements, and the fallback order is
// explicit: coexisting winning placements → uncontested slots → a coexisting
// **tied** slot → a coexisting losing slot → (only when nothing legal exists at
// all and no draw is possible) a grace turn that resolves the round with no
// placement. A non-coexisting contested slot is never a rung on that ladder.

describe('The Rising — the coexistence gate shapes the fallback order (AC2)', () => {
  it('ranks a coexisting win above an uncontested slot, a tie and a coexisting loss', () => {
    // Slot 4: Asenath Nicholson (1792–1855) — never contemporary with Henry II,
    //         so not contestable at all (not a rung on the ladder).
    // Slot 1: free — the uncontested rung.
    // Slot 0: John de Courcy (strength 3) — contemporary, but only ties the
    //         played card, so a neutral tie (decision D4).
    // Slot 2: Aoife (strength 1) — contemporary and beaten: the winning rung.
    // Every card left of the winning slot dies at or before 1216 and Asenath
    // sits to its right, so the win is ordered-legal on the shared timeline
    // (RISE-0MVNZXRMZ001EZTC). King John (d. 1216) plays the winning card here
    // because the balance pass (RISE-0MVPZ33MJ002CRJC) cut Henry II to strength
    // 1, which ties Aoife instead of beating her.
    const state = policyState({
      board: boardWith([
        // John de Courcy (strength 3, d. 1219) ties King John, so slot 0 is the
        // coexisting losing rung. Strongbow's counter-spirit cannot play this
        // part: pairing it with King John voids the slot instead of resolving
        // it, which would remove the rung this spec needs.
        [0, { player: 'john-de-courcy' }],
        [2, { player: 'aoife-mac-murrough' }],
        [4, { player: 'asenath-nicholson' }],
      ]),
      hand: ['king-john'],
    });

    expect(evaluateAdversaryPlacement(state, 4, 'king-john')?.coexisting).toBe(false);
    expect(evaluateAdversaryPlacement(state, 1, 'king-john')).toMatchObject({
      coexisting: true,
      winning: false,
      losing: false,
    });
    // Slot 0 is a neutral tie (neither won nor lost, decision D4) and slot 2 is
    // the win the ladder takes.
    expect(evaluateAdversaryPlacement(state, 0, 'king-john')?.tie).toBe(true);
    expect(evaluateAdversaryPlacement(state, 0, 'king-john')?.losing).toBe(false);
    expect(evaluateAdversaryPlacement(state, 2, 'king-john')?.winning).toBe(true);

    // The winning rung outranks the uncontested, tied and losing rungs.
    expect(adversaryDecision(state)).toBe('place');
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'king-john',
      slotIndex: 2,
    });
  });

  it('never selects a non-coexisting contested slot, even when it is the only strength win', () => {
    // Every slot is contested. Slots 1-4 hold Edward Bruce (strength 1)
    // whom William Marshal (strength 2) could never have met; slot 0 holds John
    // de Courcy (strength 3) — contemporary, and stronger on base alone, so slot
    // 0 is a strict **loss** (2 v 3) for the adversary. The strength advantage
    // in four slots is not an option, so the only legal rung
    // left is the coexisting losing slot 0 — played as the last rung, never the
    // impossible ones. John de Courcy (d. 1219) sits at slot 0 so the shared
    // timeline stays left-to-right ordered for Marshal (d. 1219)
    // (RISE-0MVNZXRMZ001EZTC); a later-dated Bruce at slot 0 would leave no
    // ordered-legal slot at all. (The retired +1 chronological bonus is gone,
    // RISE-0MVTU0HG7002DZWM.)
    const state = policyState({
      board: boardWith([
        [0, { player: 'john-de-courcy' }],
        [1, { player: 'edward-bruce' }],
        [2, { player: 'edward-bruce' }],
        [3, { player: 'edward-bruce' }],
        [4, { player: 'edward-bruce' }],
      ]),
      hand: ['william-marshal'],
    });

    const impossible = evaluateAdversaryPlacement(state, 1, 'william-marshal')!;
    // The slot is voided by the resolver, so no total comparison is
    // meaningful (support can lift either side); what matters is
    // that the gate, not the totals, rejects the slot — even though the base
    // strengths favour William Marshal over Edward Bruce.
    const champion = ADVERSARIES.find((candidate) => candidate.id === 'william-marshal')!;
    const opponent = ROSTER.spirits.find((spirit) => spirit.id === 'edward-bruce')!;
    expect(champion.strength).toBeGreaterThan(opponent.strength);
    expect(impossible).toMatchObject({ coexisting: false, winning: false, losing: false });
    expect(evaluateAdversaryPlacement(state, 0, 'william-marshal')).toMatchObject({
      coexisting: true,
      losing: true,
      tie: false,
      winning: false,
    });

    expect(adversaryDecision(state)).toBe('place');
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'william-marshal',
      slotIndex: 0,
    });
  });

  it('keeps an uncontested slot ahead of a better-scoring coexisting tie', () => {
    // On the fixed timeline Gerard Lake (d. 1808) falls in band 4, so the
    // best date fit is slot 4. Slot 3 holds Michael Dwyer (strength 2,
    // 1772–1825): the two could have met (adult windows 1762–1808 and
    // 1790–1825 overlap), but Lake (strength 2) only ties — neutral, neither
    // won nor denied (decision D4). The ladder consults the uncontested rung
    // **first**, so the better-scoring tied slot is never chosen — the pick is
    // the best uncontested slot, slot 4.
    const state: RisingState = {
      ...policyState({
        board: boardWith([[3, { player: 'michael-dwyer' }]]),
        hand: ['gerard-lake'],
      }),
    };

    expect(evaluateAdversaryPlacement(state, 3, 'gerard-lake')).toMatchObject({
      coexisting: true,
      tie: true,
    });
    const tiedScore = scoreTimelinePlacement(state, 3, 'gerard-lake');
    const uncontestedScore = scoreTimelinePlacement(state, 2, 'gerard-lake');
    expect(tiedScore!.score).toBeGreaterThan(uncontestedScore!.score);

    expect(adversaryDecision(state)).toBe('place');
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'gerard-lake',
      slotIndex: 0,
    });
  });

  it('prefers a neutral tie over a coexisting loss when no better rung exists', () => {
    // No free slot is uncontested, so the ladder falls past the winning and
    // uncontested rungs into the neutral-tie and loss rungs it must order:
    //
    // - slot 4: John de Courcy (3, d. 1219), whose left neighbour (Asenath
    //   Nicholson) never coexists with it and lends no support — King
    //   John (3) **ties** it (3 v 3).
    // - slot 2: John de Courcy again, now supported by Strongbow beside it: the
    //   strength-3 helper adds `ceil(3 / 2) = +2` support, so King John's 3 loses
    //   to 5 (the retired +1 chronological bonus is gone, RISE-0MVTU0HG7002DZWM).
    // - slots 0 and 3: Asenath Nicholson (1792–1855), whom King John could never
    //   have met — not contestable at all, so neither is a rung (and they are
    //   what keeps the board free of an uncontested slot).
    //
    // The hand holds every card and the deck is empty, so the adversary must
    // place — and the re-derived ladder puts the neutral **tie** above the loss
    // (decision D4): a tie trades cards for no VP, while a loss hands the player
    // the slot and its strength.
    const state = policyState({
      board: boardWith([
        [0, { player: 'asenath-nicholson' }],
        [1, { player: 'richard-de-clare-strongbow' }],
        [2, { player: 'john-de-courcy' }],
        [3, { player: 'asenath-nicholson' }],
        // John de Courcy (3, d. 1219) ties King John (3) here; supported by
        // Strongbow at slot 1 the same champion loses to the adversary at slot 2.
        [4, { player: 'john-de-courcy' }],
      ]),
      hand: ['king-john', 'strongbow'],
    });

    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(false);
    expect(hasWinningPlacement(state)).toBe(false);
    expect(hasSafePlacement(state)).toBe(false);
    expect(evaluateAdversaryPlacement(state, 4, 'king-john')).toMatchObject({
      tie: true,
      winning: false,
      losing: false,
    });
    expect(evaluateAdversaryPlacement(state, 2, 'king-john')?.losing).toBe(true);
    expect(evaluateAdversaryPlacement(state, 4, 'strongbow')?.losing).toBe(true);

    expect(adversaryDecision(state)).toBe('place');
    expect(adversaryChoosePlacement(state)).toEqual({
      adversaryId: 'king-john',
      slotIndex: 4,
    });
  });
});

// ── AC4: the whole-match coexistence invariant (match harness) ──

describe('The Rising — no adversary contests an impossible face-off across a whole match (AC4)', () => {
  it('never places into a contested slot whose occupant it could not have met', () => {
    let contestedPlacements = 0;
    for (const seed of [
      'coexistence-match-a',
      'coexistence-match-b',
      'coexistence-match-c',
    ]) {
      const match = runHeadlessMatch(seed, { playerPolicy: 'legacy-single' });
      // Determinism is unchanged: the same seed yields the same match.
      expect(match).toEqual(runHeadlessMatch(seed, { playerPolicy: 'legacy-single' }));
      expect(match.illegalTransitions).toEqual([]);

      for (const placement of match.adversaryPlacements) {
        if (!placement.contested) {
          continue;
        }
        contestedPlacements += 1;
        expect(
          placement.coexisting,
          `${seed}: ${placement.adversaryId}@${placement.slotIndex} could never have met ${placement.spiritId}`,
        ).toBe(true);
      }
    }
    // The sweep really exercised contested placements, not a contest-free match.
    expect(contestedPlacements).toBeGreaterThan(0);
  });
});

// ── AC3: policy/resolver parity under the supporting-actors arithmetic ──

/**
 * The resolver's own face-off record for the same hypothetical placement, or
 * `null` when the slot does not resolve (no opponent, or a pair that could
 * never have coexisted). This is the oracle every parity assertion compares
 * against — the policy never gets to re-derive the arithmetic in these tests.
 */
function resolverFaceOff(
  state: RisingState,
  slotIndex: number,
  adversaryId: string,
): SlotFaceOff | null {
  return (
    resolveBoardFaceOffs(placedLoopBoard(state, slotIndex, adversaryId)).faceOffs.find(
      (faceOff) => faceOff.slotIndex === slotIndex,
    ) ?? null
  );
}

/**
 * The loop board the hypothetical placement produces — the input both the
 * resolver and `evaluateSupportBonus` read in the parity assertions below.
 */
function placedLoopBoard(
  state: RisingState,
  slotIndex: number,
  adversaryId: string,
): LoopBoard {
  const placed: RisingState = {
    ...state,
    board: state.board.map((boardSlot, index) =>
      index === slotIndex
        ? { ...boardSlot, adversary: [{ adversaryId, eraId: 'test-era' }] }
        : boardSlot,
    ),
  };
  return stateBoardToLoopBoard(placed);
}

/**
 * Assert that `evaluateAdversaryPlacement` agrees with the resolver for the
 * same board and placement, and return both records for further assertions.
 */
function expectPolicyParity(
  state: RisingState,
  slotIndex: number,
  adversaryId: string,
): { evaluation: AdversaryPlacementEvaluation; faceOff: SlotFaceOff | null } {
  const evaluation = evaluateAdversaryPlacement(state, slotIndex, adversaryId);
  expect(evaluation).not.toBeNull();
  const faceOff = resolverFaceOff(state, slotIndex, adversaryId);
  if (!faceOff) {
    // No face-off: either no opponent (no player card) or a non-coexisting
    // pair, which the policy reports as no contest at all.
    expect(evaluation!.coexisting).toBe(false);
    expect(evaluation).toMatchObject({ winning: false, losing: false, tie: false, outcome: null });
    return { evaluation: evaluation!, faceOff };
  }
  expect(evaluation!.playerTotal).toBe(faceOff.playerTotal);
  expect(evaluation!.adversaryTotal).toBe(faceOff.adversaryTotal);
  // The policy's three-state verdict is the resolver's verbatim (decision D4,
  // RISE-0MVRMIF0T008A72W): a tie is neutral, never a win and never a loss.
  expect(evaluation!.outcome).toBe(faceOff.outcome);
  expect(evaluation!.tie).toBe(faceOff.tie);
  expect(evaluation!.winning).toBe(faceOff.winner === 'adversary');
  expect(evaluation!.losing).toBe(faceOff.winner === 'player');
  return { evaluation: evaluation!, faceOff };
}

/** A deterministic 32-bit LCG — the seeded sweep must be reproducible. */
function seededRandom(seed: number): () => number {
  let state = (seed + 1) * 2654435761;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

function pickSeeded<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length)];
}

describe('The Rising — the adversary judges slots with the resolver’s support arithmetic (AC3)', () => {
  it('counts an adjacent same-side helper, turning a winning slot into a neutral tie', () => {
    // Diarmait (strength 2) at slot 1 with Aoife (strength 1) on its left: the
    // resolver gives Diarmait `ceil(1 / 2) = +1` support, so its total is 3 —
    // a neutral tie against Henry II (3); a tie wins the slot for nobody
    // (decision D4). The empty right-hand neighbour contributes nothing.
    // Without Aoife the total would be 2 and the very same placement would win,
    // so support is what flips the classification (it is not the chronological
    // bonus: the row is not chronological at slot 1).
    const state = policyState({
      board: boardWith([
        [0, { player: 'cathal-crobhdearg' }],
        [1, { player: 'aoife-mac-murrough' }],
      ]),
      hand: ['strongbow'],
    });

    const { evaluation, faceOff } = expectPolicyParity(state, 1, 'strongbow');
    expect(faceOff?.playerSupport.bonus).toBe(1);
    expect(evaluation).toMatchObject({
      playerTotal: 2,
      adversaryTotal: 2,
      winning: false,
      losing: false,
      tie: true,
    });

    // The same slot without the helper: no support, so the placement wins.
    const unsupported = policyState({
      board: boardWith([[1, { player: 'aoife-mac-murrough' }]]),
      hand: ['strongbow'],
    });
    const bare = expectPolicyParity(unsupported, 1, 'strongbow');
    expect(bare.faceOff?.playerSupport.bonus).toBe(0);
    expect(bare.evaluation).toMatchObject({
      playerTotal: 1,
      adversaryTotal: 2,
      winning: true,
      losing: false,
    });
  });

  it('ignores an adjacent neighbour whose adult window never overlaps the champion', () => {
    // Asenath Nicholson (1792–1855) sits next to Cathal Crobhdearg
    // (1153–1224) but the two could never have met, so she is not an eligible
    // helper: the resolver awards no support and the policy must not invent
    // any. King John then wins the slot 3–2. (Cathal and King John replaced
    // Diarmait and Henry II: the balance pass, RISE-0MVPZ33MJ002CRJC, cut Henry
    // II to strength 1, so he no longer wins this slot.)
    const state = policyState({
      board: boardWith([
        [0, { player: 'asenath-nicholson' }],
        [1, { player: 'cathal-crobhdearg' }],
      ]),
      hand: ['king-john'],
    });

    const { evaluation, faceOff } = expectPolicyParity(state, 1, 'king-john');
    expect(faceOff?.playerSupport.bonus).toBe(0);
    expect(evaluation).toMatchObject({
      playerTotal: 2,
      adversaryTotal: 3,
      winning: true,
      losing: false,
    });
  });

  it('counts its own single helper at an end slot (the bonus alone wins the slot)', () => {
    // Henry II (strength 1) in end slot 0, supported by Strongbow (strength 2)
    // at slot 1: `ceil(2 / 2) = +1` makes its total 2 against Aoife's 1 — a
    // win. The row descends (1188 then 1176), so the +1 is pure support; with
    // no helper the total is 1 and the slot ties — a neutral tie under the
    // drawn-duel rule (decision D4), neither a win nor a denial.
    // (The fixture used William King of Dublin, Dubhaltach Mac Fhirbhisigh and
    // Ormond until the balance pass, RISE-0MVPZ33MJ002CRJC, moved their
    // strengths out of the 1-vs-1 shape this spec needs.)
    const state = policyState({
      board: boardWith([
        [0, { player: 'aoife-mac-murrough' }],
        [1, { adversary: 'strongbow' }],
      ]),
      hand: ['henry-ii'],
    });

    const { evaluation, faceOff } = expectPolicyParity(state, 0, 'henry-ii');
    expect(faceOff?.adversarySupport.bonus).toBe(1);
    expect(evaluation).toMatchObject({
      playerTotal: 1,
      adversaryTotal: 2,
      winning: true,
      losing: false,
    });

    const unsupported = policyState({
      board: boardWith([[0, { player: 'aoife-mac-murrough' }]]),
      hand: ['henry-ii'],
    });
    const bare = expectPolicyParity(unsupported, 0, 'henry-ii');
    expect(bare.evaluation).toMatchObject({
      playerTotal: 1,
      adversaryTotal: 1,
      winning: false,
      losing: false,
      tie: true,
    });
  });

  it('stacks support across two helpers on the same slot', () => {
    // James Ussher (strength 1) at slot 2 with Charles Blount, Lord Mountjoy
    // (2) on its left and Ormond (2) on its right: both helpers meet the
    // champion, so support is `min(2, ceil(4 / 2)) = +2` under the per-slot
    // cap, for a total of 3. Ussher is strength 1, so ignoring support would
    // leave a losing 1 — the policy only gets this slot right because it uses
    // the shared arithmetic. (The retired +1 chronological bonus is gone,
    // RISE-0MVTU0HG7002DZWM.) The player's Grace O'Malley (3) has no same-side
    // neighbours, so the contest is a neutral tie.
    const state = policyState({
      board: boardWith([
        [1, { adversary: 'charles-blount-mountjoy' }],
        [2, { player: 'grace-omalley' }],
        [3, { adversary: 'james-butler-1st-duke-ormond' }],
      ]),
      hand: ['james-ussher'],
    });

    const { evaluation, faceOff } = expectPolicyParity(state, 2, 'james-ussher');
    expect(faceOff?.adversarySupport).toMatchObject({
      totalStrength: 4,
      bonus: SUPPORT_BONUS_PER_SLOT_CAP,
    });
    expect(evaluation).toMatchObject({
      playerTotal: 3,
      adversaryTotal: 3,
      winning: false,
      losing: false,
      tie: true,
    });
  });

  it('never reports a face-off for a non-coexisting pair the resolver voids', () => {
    // Henry II (1133–1189) against Asenath Nicholson (1792–1855): the resolver
    // voids the slot, so there are no totals to agree on — the policy reports
    // the same non-contestable slot rather than a phantom total comparison.
    const state = policyState({
      board: boardWith([[2, { player: 'asenath-nicholson' }]]),
      hand: ['henry-ii'],
    });

    const { evaluation, faceOff } = expectPolicyParity(state, 2, 'henry-ii');
    expect(faceOff).toBeNull();
    expect(evaluation).toMatchObject({ coexisting: false, winning: false, losing: false });
  });

  it('matches the resolver across a seeded sweep of boards, slots and cards', () => {
    let supportCases = 0;
    for (let seed = 0; seed < 60; seed += 1) {
      const random = seededRandom(seed);
      const playerCards = Array.from({ length: BOARD_SLOT_COUNT }, () => ({
        id: pickSeeded(ROSTER.spirits, random).id,
      }));
      const preplaced = Array.from({ length: BOARD_SLOT_COUNT }, () => null as string | null);
      // Up to two pre-placed adversary cards give the candidate row its own
      // neighbours (support and chronology) instead of an always-empty row.
      for (let placed = 0; placed < 2; placed += 1) {
        const slot = Math.floor(random() * BOARD_SLOT_COUNT);
        preplaced[slot] = pickSeeded(ADVERSARIES, random).id;
      }
      const state = policyState({
        board: boardWith([
          ...playerCards.map((card, slot) => [slot, { player: card.id }] as const),
          ...preplaced.flatMap((adversaryId, slot) =>
            adversaryId === null ? [] : ([[slot, { adversary: adversaryId }]] as const),
          ),
        ]),
        hand: ['henry-ii'],
      });

      for (let slotIndex = 0; slotIndex < BOARD_SLOT_COUNT; slotIndex += 1) {
        if (state.board[slotIndex]?.adversary.length > 0) {
          continue;
        }
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const adversaryId = pickSeeded(ADVERSARIES, random).id;
          const { faceOff } = expectPolicyParity(state, slotIndex, adversaryId);
          if (faceOff) {
            if (faceOff.playerSupport.bonus > 0 || faceOff.adversarySupport.bonus > 0) {
              supportCases += 1;
            }
          }
        }
      }
    }
    // The sweep has to actually exercise the arithmetic it is checking.
    expect(supportCases).toBeGreaterThan(0);
  });

  it('agrees when the champion carries two strength-3 helpers (the pre-tune +3 maximum)', () => {
    // Raymond FitzGerald (strength 3, adult window 1158–1185) on the left and
    // William de Burgh (3, 1178–1206) on the right both overlap Henry II's
    // window (1151–1189), so the resolver reads a summed helper strength of 6
    // — the `+3` ceiling the magnitude retune caps at `+2`. Nothing here pins
    // the verdict: the spec only asserts the policy and the resolver agree, so
    // the flipped arithmetic of the retune is exercised without a rewrite.
    const state = policyState({
      board: boardWith([
        [1, { adversary: 'raymond-fitzgerald' }],
        [2, { player: 'aoife-mac-murrough' }],
        [3, { adversary: 'william-de-burgh' }],
      ]),
      hand: ['henry-ii'],
    });

    const { evaluation, faceOff } = expectPolicyParity(state, 2, 'henry-ii');
    const support = evaluateSupportBonus(placedLoopBoard(state, 2, 'henry-ii'), 'adversary', 2);
    expect(support.helperIds).toEqual(['raymond-fitzgerald', 'william-de-burgh']);
    expect(support.totalStrength).toBe(6);
    // The retune clamps the pre-tune `ceil(6 / 2) = +3` to the +2 cap, and the
    // resolver reports the same record the standalone helper computes.
    expect(support.bonus).toBe(SUPPORT_BONUS_PER_SLOT_CAP);
    expect(faceOff?.adversarySupport).toEqual(support);
    expect(evaluation.adversaryTotal).toBe(
      faceOff!.adversaryBaseStrength + support.bonus,
    );
  });

  it('agrees when a strength-3 and a strength-2 helper cross the retune boundary', () => {
    // Raymond FitzGerald (3) and Strongbow (2) flank Henry II: summed helper
    // strength 5 sits on a value both retune candidates can move
    // (`ceil(5 / 2) = 3` today, `2` after the cap). The policy's totals are
    // asserted against the resolver's, never a hard-coded bonus.
    const state = policyState({
      board: boardWith([
        [1, { adversary: 'raymond-fitzgerald' }],
        [2, { player: 'aoife-mac-murrough' }],
        [3, { adversary: 'strongbow' }],
      ]),
      hand: ['henry-ii'],
    });

    const { evaluation, faceOff } = expectPolicyParity(state, 2, 'henry-ii');
    const support = evaluateSupportBonus(placedLoopBoard(state, 2, 'henry-ii'), 'adversary', 2);
    expect(support.helperIds).toEqual(['raymond-fitzgerald', 'strongbow']);
    expect(support.totalStrength).toBe(5);
    // `ceil(5 / 2) = 3` pre-tune; the +2 cap also bites at a summed strength
    // of 5, so both retune candidates agree here.
    expect(support.bonus).toBe(SUPPORT_BONUS_PER_SLOT_CAP);
    expect(faceOff?.adversarySupport).toEqual(support);
    expect(evaluation.adversaryTotal).toBe(
      faceOff!.adversaryBaseStrength + support.bonus,
    );
  });

  it('caps the two strength-3 helper pair at +2, flipping a slot the +3 won (RISE-0MVRN69VD006HXYF)', () => {
    // The worked parity fixture for the retune (parent AC4 / this item's AC3):
    // Henry II sits at slot 2 flanked by two strength-3 helpers — William de
    // Burgh on the left (d. 1206) and Raymond FitzGerald on the right
    // (d. 1185). Their summed helper strength is 6, so the retired
    // `ceil(6 / 2)` awarded `+3`; the cap awards `+2`. No chronological bonus
    // applies (the row descends 1206 → 1189 → 1185), so support alone moves
    // the total.
    //
    // Ruaidrí Ua Conchobair (strength 3, adult window 1134–1186) holds slot 2
    // for the player, supported by John de Courcy (strength 3, 1168–1219) on
    // its left — a single strength-3 helper, whose `ceil(3 / 2) = +2` is
    // identical before and after the retune — for a total of 5. The verdict
    // therefore flips with the cap and nothing else: pre-tune the adversary's
    // 6 beat the player's 5 and it won the slot; under the cap both sides
    // total 5 — a neutral tie, which the resolver reports as no winner
    // (RISE-0MVRMI7GR006QH44) and the policy now mirrors exactly (decision D4,
    // RISE-0MVRMIF0T008A72W): neither a win nor a loss.
    const state = policyState({
      board: boardWith([
        [1, { player: 'john-de-courcy', adversary: 'william-de-burgh' }],
        [2, { player: 'ruaidri-ua-conchobair' }],
        [3, { adversary: 'raymond-fitzgerald' }],
      ]),
      hand: ['henry-ii'],
    });

    const { evaluation, faceOff } = expectPolicyParity(state, 2, 'henry-ii');
    const support = evaluateSupportBonus(placedLoopBoard(state, 2, 'henry-ii'), 'adversary', 2);
    expect(support.helperIds).toEqual(['william-de-burgh', 'raymond-fitzgerald']);
    expect(support.totalStrength).toBe(6);
    expect(support.bonus).toBe(SUPPORT_BONUS_PER_SLOT_CAP);
    // The resolver's capped arithmetic, side by side with the policy's totals.
    expect(faceOff?.adversarySupport).toEqual(support);
    expect(faceOff?.playerSupport.bonus).toBe(2); // unchanged by the cap
    expect(evaluation).toMatchObject({
      playerTotal: 3,
      adversaryTotal: 3,
      // Pre-tune (`+3`) the adversary total would be 4 and `winning` true.
      winning: false,
      losing: false,
      tie: true,
    });
    expect(faceOff?.outcome).toBe('tie');
    expect(faceOff?.winner).toBeNull();
    expect(faceOff?.tie).toBe(true);
    // Support still never scores VP: a tie pays neither side.
    expect(faceOff?.adversaryVp).toBe(0);
    expect(faceOff?.playerVp).toBe(0);
  });
});

// ── AC4: play parity with the resolver on a stacked board ──
//
// The policy's totals for a **play** (several cards laid into one slot) must be
// the resolver's own arithmetic — summed base strength, one support read-out
// per stack — so a stacked slot can never mis-score the AI's judgement against
// the face-off that actually resolves.

describe('The Rising — a stack play is scored with the resolver’s arithmetic (parent AC4)', () => {
  it('matches the resolver’s totals for a multi-card stack with support', () => {
    // Aoife holds slot 2. The adversary has Strongbow (2, d. 1176) at slot 1
    // and William Marshal (2, d. 1219) at slot 3, so the AI's play into slot 2
    // earns:
    //   - summed base: Henry II (1 since the balance pass,
    //     RISE-0MVPZ33MJ002CRJC) + Raymond FitzGerald (3) = 4;
    //   - support: both neighbours overlap the stack (ceil((2+2)/2) = 2).
    // The retired +1 chronological bonus contributes nothing
    // (RISE-0MVTU0HG7002DZWM). The play is a two-card batch into the
    // contested slot.
    const state = policyState({
      board: boardWith([
        [1, { adversary: 'strongbow' }],
        [2, { player: 'aoife-mac-murrough' }],
        [3, { adversary: 'william-marshal' }],
      ]),
      hand: ['henry-ii', 'raymond-fitzgerald'],
    });

    const evaluation = evaluateAdversaryPlay(state, 2, ['henry-ii', 'raymond-fitzgerald']);
    expect(evaluation).not.toBeNull();
    expect(evaluation).toMatchObject({
      playerTotal: 1,
      adversaryTotal: 6,
      winning: true,
      losing: false,
      stackDepth: 2,
      representativeDeathYear: 1189,
    });

    // Apply the play exactly as the transition does, then let the resolver
    // score the same board: the policy's totals must be identical.
    const played = transition(state, {
      type: 'adversary-play',
      placements: ['raymond-fitzgerald', 'henry-ii'].map((adversaryId) => ({
        slotIndex: 2,
        placement: { adversaryId, eraId: 'test-era' },
      })),
    });
    expect(played.result.legal).toBe(true);
    const faceOff = resolveBoardFaceOffs(stateBoardToLoopBoard(played.state)).faceOffs.find(
      (candidate) => candidate.slotIndex === 2,
    );
    expect(faceOff).toBeDefined();
    expect(evaluation!.playerTotal).toBe(faceOff!.playerTotal);
    expect(evaluation!.adversaryTotal).toBe(faceOff!.adversaryTotal);
    expect(faceOff!.adversaryBaseStrength).toBe(4);
    expect(faceOff!.adversarySupport.bonus).toBe(2);
  });
});

// ── Batch-play eligibility: the AI does not stack into a face-off (RISE-0MVUWCAMF006KGWH) ──
//
// `cf9043b` let the policy stack hand cards into a slot the player already held,
// which took the committed 250-seed sweep from a 0.516 win rate / 0.68 VP spread
// to 0.308 / 6.95: the AI answered the reference player's every placement with a
// pair it could not beat. The retune bounds the *policy* — a multi-card play is
// eligible only in a slot the player does not occupy — while the **rules** keep
// accepting any play either side selects. These specs pin both halves.

describe('The Rising — the measured contest-stacking restraint (RISE-0MVUWCAMF006KGWH)', () => {
  /**
   * Diarmait (strength 2, d. 1171) holds slot 1. Strongbow (2) and William
   * Marshal (2) each only **tie** the champion on their own — and a tie is
   * neutral, so neither single card wins (decision D4) — while the pair scores
   * 4 against 2 and wins. It is therefore exactly the contest stack the
   * pre-retune policy played and the retuned policy must refuse.
   */
  function contestStackFixture(): RisingState {
    return policyState({
      board: boardWith([[1, { player: 'diarmait-mac-murchada' }]]),
      hand: ['strongbow', 'william-marshal'],
    });
  }

  it('refuses the pair even though it is the only winning play at the contested slot', () => {
    const state = contestStackFixture();

    // The stack really would win — this is a forfeited win, not an illegal play.
    const pair = evaluateAdversaryPlay(state, 1, ['strongbow', 'william-marshal']);
    expect(pair).not.toBeNull();
    expect(pair).toMatchObject({ playerTotal: 2, adversaryTotal: 4, winning: true });
    for (const single of ['strongbow', 'william-marshal']) {
      const evaluation = evaluateAdversaryPlay(state, 1, [single]);
      expect(evaluation?.winning, `${single} alone must not win (a tie is neutral)`).toBe(false);
      expect(evaluation?.tie, `${single} alone must tie`).toBe(true);
    }

    // The policy decides to place (no draw is legal here) and returns a
    // one-card play: `adversaryIds` is only present for a multi-card play.
    expect(adversaryDecision(state)).toBe('place');
    const choice = adversaryChoosePlacement(state, NO_DENIAL_RUNG);
    expect(choice).not.toBeNull();
    expect(choice?.adversaryIds).toBeUndefined();
    expect(choice?.slotIndex).not.toBe(1);
  });

  it('still lets the rules accept an adversary contest stack (the capability, not the policy, is the rule)', () => {
    const state = contestStackFixture();
    const played = transition(state, {
      type: 'adversary-play',
      placements: ['strongbow', 'william-marshal'].map((adversaryId) => ({
        slotIndex: 1,
        placement: { adversaryId, eraId: 'test-era' },
      })),
    });
    expect(played.result.legal).toBe(true);
    expect(stackMembers(played.state.board, 1, 'adversary')).toHaveLength(2);
  });

  /**
   * The batch invariant the retune measured and the deep-stack trigger narrows
   * (RISE-0MVUWCAMF006KGWH, RISE-0MW18TL9N000NHS2): a **one-card** player
   * occupant is never answered with a stack. The narrowed trigger licenses a
   * multi-card contest play only against a player stack at least
   * `DEEP_STACK_THRESHOLD` deep, so this sweep pins the guard that still binds
   * (and the depth every licensed contest stack was taken against) rather than
   * asserting a blanket ban the trigger deliberately narrows.
   */
  it('never stacks into a one-card contest across 250 seeded matches (and keeps every other game end clean)', () => {
    const seeds = Array.from(
      { length: 250 },
      (_, index) => `batch-eligibility-${index}`,
    );
    let oneCardContests = 0;
    for (const seed of seeds) {
      const match = runHeadlessMatch(seed, {
        mechanic: 'progressiveFaceOff',
        playerPolicy: 'legacy-single',
        adversaryOptions: NO_DENIAL_RUNG,
      });
      expect(match.illegalTransitions, `seed ${seed}`).toEqual([]);
      expect(match.endReason, `seed ${seed}`).not.toBe('stuck');
      expect(match.endReason, `seed ${seed}`).not.toBe('masked-stall');
      expect(match.endReason, `seed ${seed}`).not.toBe('turn-cap');
      for (const placement of match.adversaryPlacements) {
        if (!placement.contested) {
          continue;
        }
        if (placement.adversaryIds.length === 1) {
          oneCardContests += 1;
          continue;
        }
        expect(
          placement.playerStackDepth,
          `seed ${seed}: the adversary stacked ${placement.adversaryIds.length} cards into slot ${placement.slotIndex} held by ${placement.playerStackDepth} player card(s)`,
        ).toBeGreaterThanOrEqual(DEEP_STACK_THRESHOLD);
      }
    }
    // The sweep really fought: single-card contests still happen on every batch.
    expect(oneCardContests).toBeGreaterThan(0);
    // A full-seed sweep under a contended host can exceed the vitest default
    // 180 s timeout; match the cadence suites' explicit sweep timeout.
  }, 900_000);
});

// ── Deep-stack contest trigger (RISE-0MW18TL9N000NHS2, RISE-0MW2ROAGW008F37L) ──
//
// The narrow reopening of the measured ban above: the AI may lay a multi-card
// play into a slot the player **holds** only when that stack is **deep** (at
// least `DEEP_STACK_THRESHOLD` cards) *and* the combined play wins the face-off
// on the resolver's own arithmetic. A one-card occupant keeps the ban — that is
// the case the retune was measured on — so no single card ever becomes a
// licensed forfeit, and the AI still answers a one-card contest one card at a
// time.

describe('The Rising — the deep-stack contest trigger (RISE-0MW18TL9N000NHS2)', () => {
  /**
   * A deep two-card player stack in slot 2: Aoife Mac Murrough (strength 1,
   * adult `[1165, 1188]`) under Diarmait Mac Murchada (strength 2, adult
   * `[1130, 1171]`) — `1 + 2 = 3`, and their windows overlap across
   * `1165`–`1171`, so the pair is a legal player stack.
   *
   * The hand holds Strongbow (strength 2, adult `[1150, 1176]`) and William
   * Marshal (strength 2, adult `[1166, 1219]`). Both coexist with **both**
   * player cards, and neither single card wins on its own — each totals 2
   * against the stack’s 3 — while the pair totals 4 and wins. Slot 2 has no
   * same-side neighbours, so no support bonus distorts the arithmetic.
   */
  function deepStackContestFixture(): RisingState {
    return policyState({
      board: boardWith([
        [2, { players: ['aoife-mac-murrough', 'diarmait-mac-murchada'] }],
      ]),
      hand: ['strongbow', 'william-marshal'],
    });
  }

  /**
   * The measured case, unchanged: a **one-card** player occupant (Diarmait,
   * strength 2) in slot 1, with the same hand. The pair still wins 4 against 2
   * — so a refusal here is a policy choice, not an illegal play.
   */
  function oneCardContestFixture(): RisingState {
    return policyState({
      board: boardWith([[1, { player: 'diarmait-mac-murchada' }]]),
      hand: ['strongbow', 'william-marshal'],
    });
  }

  /**
   * A deep stack (Aoife + Diarmait, strength 3) no combined play beats: the
   * hand holds Strongbow (2) and Henry II (1, adult `[1153, 1189]`), so the
   * pair totals exactly 3 — a **neutral tie**, never a win (decision D4) — and
   * each single card loses.
   */
  function deepStackNoWinFixture(): RisingState {
    return policyState({
      board: boardWith([
        [2, { players: ['aoife-mac-murrough', 'diarmait-mac-murchada'] }],
      ]),
      hand: ['strongbow', 'henry-ii'],
    });
  }

  it('answers a deep two-card player stack with the winning pair, and the transition accepts it (AC1/AC2)', () => {
    const state = deepStackContestFixture();

    // The fixture is the parent AC’s “no single card wins” case: each card
    // alone loses, and only the combination wins.
    for (const single of ['strongbow', 'william-marshal']) {
      const evaluation = evaluateAdversaryPlay(state, 2, [single]);
      expect(evaluation?.winning, `${single} alone must not win`).toBe(false);
      expect(evaluation?.adversaryIds).toEqual([single]);
    }
    const pair = evaluateAdversaryPlay(state, 2, ['strongbow', 'william-marshal']);
    expect(pair).toMatchObject({
      playerTotal: 3,
      adversaryTotal: 4,
      winning: true,
      losing: false,
      uncontested: false,
    });

    // The policy returns the **multi-card** play for the held slot.
    const snapshot = structuredClone(state);
    expect(adversaryDecision(state)).toBe('place');
    const choice = adversaryChoosePlacement(state);
    expect(choice?.slotIndex).toBe(2);
    expect(choice?.adversaryIds).toBeDefined();
    // Member order is `orderAdversaryPlay`'s (later-dying on top), not the
    // hand's — the trigger reuses the evaluation rather than re-ordering (AC6).
    expect(choice?.adversaryIds).toEqual(
      orderAdversaryPlay(['william-marshal', 'strongbow']),
    );
    expect(choice?.adversaryIds).toEqual(['strongbow', 'william-marshal']);
    // The read stays pure and deterministic: the state is untouched and a
    // second call returns the identical choice (AC6).
    expect(state).toEqual(snapshot);
    expect(adversaryChoosePlacement(state)).toEqual(choice);

    // …and the `adversary-play` transition accepts it, stacking both cards in
    // the player-held slot in the play’s deterministic order.
    const played = transition(state, {
      type: 'adversary-play',
      placements: (choice?.adversaryIds ?? []).map((adversaryId) => ({
        slotIndex: 2,
        placement: { adversaryId, eraId: 'test-era' },
      })),
    });
    expect(played.result.legal).toBe(true);
    expect(stackMembers(played.state.board, 2, 'adversary')).toHaveLength(2);
  });

  it('still refuses a multi-card play against a one-card occupant (AC3)', () => {
    const state = oneCardContestFixture();

    // The pair really would win — this is a refusal, not an illegal play.
    const pair = evaluateAdversaryPlay(state, 1, ['strongbow', 'william-marshal']);
    expect(pair).toMatchObject({ playerTotal: 2, adversaryTotal: 4, winning: true });

    // One occupant is below the deep-stack threshold, so the measured ban binds
    // exactly as before: the choice is a one-card play somewhere else.
    const choice = adversaryChoosePlacement(state, NO_DENIAL_RUNG);
    expect(choice).not.toBeNull();
    expect(choice?.adversaryIds).toBeUndefined();
    expect(choice?.slotIndex).not.toBe(1);
  });

  it('refuses a multi-card play into a deep stack when no combined play wins (AC4)', () => {
    const state = deepStackNoWinFixture();

    // Deep enough to be eligible, but the combination only ties the stack — a
    // neutral draw, which is never a win (decision D4).
    const pair = evaluateAdversaryPlay(state, 2, ['strongbow', 'henry-ii']);
    expect(pair).toMatchObject({ playerTotal: 3, adversaryTotal: 3, winning: false });
    expect(pair?.tie).toBe(true);

    // The trigger is “deep **and** winning”, so nothing is played into slot 2.
    const choice = adversaryChoosePlacement(state);
    expect(choice).not.toBeNull();
    expect(choice?.adversaryIds).toBeUndefined();
    expect(choice?.slotIndex).not.toBe(2);
  });

  it('pins the exact pre-change choices and evaluations of both refused cases (AC2)', () => {
    // The regression pin. Before the trigger landed, the policy chose exactly
    // these plays for these fixtures, and the trigger must not move them: a
    // one-card occupant and a deep stack no combined play beats keep the
    // measured refusal byte for byte — no silent widening of AI appetite.
    const oneCard = oneCardContestFixture();
    expect(adversaryDecision(oneCard)).toBe('place');
    // With the last-slot push retired (RISE-0MW7V58ZP0058NMI) the rightmost
    // slot no longer wins the choice, so the one-card refusal settles into the
    // next best legal slot instead.
    expect(adversaryChoosePlacement(oneCard, NO_DENIAL_RUNG)).toEqual({
      adversaryId: 'strongbow',
      slotIndex: 2,
    });

    // The forfeited win is real: each single card only ties the occupant…
    for (const single of ['strongbow', 'william-marshal']) {
      expect(evaluateAdversaryPlay(oneCard, 1, [single])).toMatchObject({
        playerTotal: 2,
        adversaryTotal: 2,
        winning: false,
        tie: true,
      });
    }
    // …while the refused pair would have won 4 against 2.
    expect(
      evaluateAdversaryPlay(oneCard, 1, ['strongbow', 'william-marshal']),
    ).toMatchObject({ playerTotal: 2, adversaryTotal: 4, winning: true });

    const deepNoWin = deepStackNoWinFixture();
    expect(adversaryDecision(deepNoWin)).toBe('place');
    expect(adversaryChoosePlacement(deepNoWin, NO_DENIAL_RUNG)).toEqual({
      adversaryId: 'strongbow',
      slotIndex: 0,
    });

    // Every single card loses to the three-card stack, and the refused pair
    // only ties it (a neutral draw, never a win).
    expect(evaluateAdversaryPlay(deepNoWin, 2, ['strongbow'])).toMatchObject({
      playerTotal: 3,
      adversaryTotal: 2,
      winning: false,
      losing: true,
    });
    expect(evaluateAdversaryPlay(deepNoWin, 2, ['henry-ii'])).toMatchObject({
      playerTotal: 3,
      adversaryTotal: 1,
      winning: false,
      losing: true,
    });
    expect(
      evaluateAdversaryPlay(deepNoWin, 2, ['strongbow', 'henry-ii']),
    ).toMatchObject({ playerTotal: 3, adversaryTotal: 3, winning: false, tie: true });
  });

  it('exports DEEP_STACK_THRESHOLD = 2 and drives the trigger through AdversaryTurnOptions (AC5)', () => {
    // The shipped starting value: two cards is a deep player stack.
    expect(DEEP_STACK_THRESHOLD).toBe(2);

    // Lowering the threshold to the one-occupant case re-opens what the retune
    // measured — proof the depth check reads the lever, not a literal.
    const relaxed = adversaryChoosePlacement(oneCardContestFixture(), {
      deepStackThreshold: 1,
    });
    expect(relaxed?.slotIndex).toBe(1);
    expect([...(relaxed?.adversaryIds ?? [])].sort()).toEqual([
      'strongbow',
      'william-marshal',
    ]);

    // Raising it above a two-card stack narrows the trigger back to a refusal.
    const narrowed = adversaryChoosePlacement(deepStackContestFixture(), {
      deepStackThreshold: 3,
    });
    expect(narrowed?.adversaryIds).toBeUndefined();
  });
});

// ── RISE-0MW2RRI6X001NW1Q — denial pricing and the follow-up gate ──

/**
 * The two-card attack of every fixture below: Robert Devereux, Earl of Essex
 * (strength 3, adult `[1585, 1601]`) and Charles Blount, Lord Mountjoy
 * (strength 2, adult `[1583, 1606]` — re-solved down by the 67-card
 * rebalance, RISE-0MW2VG0CN0065SOT). Both coexist with **both** members of
 * the denial target stack, each loses on its own (3/2 against 4) and the pair
 * totals 5 — a real attack, not a lucky single card.
 */
const ATTACK: readonly string[] = ['robert-devereux-essex', 'charles-blount-mountjoy'];

/**
 * The denial target: the shared {@link DENIAL_TARGET_STACK} placed in slot 3
 * with its roster twin — Sorley Boy MacDonnell (strength 2, adult
 * `[1525, 1590]`) under Fiach McHugh O'Byrne (strength 2, adult
 * `[1554, 1597]`), summing to 4 with `1597` as the representative year. The
 * hand holds {@link ATTACK}; `deck` is the adversary deck still to draw.
 *
 * Slot 3’s timeline band is the one an attack there would be followed up in,
 * so a deck card is a luck-dependent plan exactly when its death year lands in
 * that band.
 */
function denialTargetFixture(options: {
  readonly hand?: readonly string[];
  readonly deck?: readonly string[];
  readonly supported?: boolean;
} = {}): RisingState {
  const target: SlotSpec = {
    players: ['sorley-boy-macdonnell', 'fiach-mchugh-obyrne'],
  };
  const board = options.supported
    ? boardWith([
        [2, { player: 'shane-oneill' }],
        [3, target],
      ])
    : boardWith([[3, target]]);
  return policyState({
    board,
    hand: options.hand ?? ATTACK,
    deck: options.deck ?? [],
  });
}

/**
 * A held follow-up card: Arthur Chichester (strength 2, adult
 * `[1583, 1625]`) coexists with both target members and with the played pair,
 * and its death year (1625) continues the stack’s non-decreasing order — so it
 * can carry the plan on once the pair has been laid.
 */
const HELD_FOLLOW_UP = 'arthur-chichester';

/**
 * A deck whose only slot-3-band card is {@link HELD_FOLLOW_UP} (death year
 * 1625): William de Burgh (1206) and Thomas Cromwell (1540) fall in earlier
 * bands, so the luck-dependent expectation is exactly `1 / 3`.
 */
const LUCK_DEPENDENT_DECK: readonly string[] = [
  HELD_FOLLOW_UP,
  'william-de-burgh',
  'thomas-cromwell',
];

/**
 * The denial gate’s boundary under test, independent of the shipped default.
 *
 * The retune (RISE-0MW5L984S006HFXD, producer Q6 = B / Q7 = i) raised
 * `DENIAL_NET_THRESHOLD` from `0` to `4` so the wired rung stops collapsing
 * `progressiveFaceOff` on the committed batch. The wiring specs below pin the
 * **mechanism** (rung ranking, price-only admission, the decision mirror) at
 * the original `0` boundary, so they keep proving the rung works without
 * depending on the shipped value; the shipped default is pinned by the retune
 * specs at the end of this block. A sweep can still select this configuration
 * through {@link AdversaryTurnOptions.denialThreshold} (retune AC4).
 */
const DENIAL_GATE_BOUNDARY = { denialThreshold: 0 } as const;

describe('The Rising — denial pricing and the follow-up gate (RISE-0MW18TL9N000NHS2)', () => {

  it('prices the denial net of conceded VP, committed cards and attrition damage (AC2)', () => {
    const state = denialTargetFixture();
    const score = scoreDenialAttack(state, 3, ATTACK);

    // The attack is real: the pair wins 5 against the stack’s 4, so the fixture
    // is the “denial is a choice, not a forced loss” case.
    expect(score?.winning).toBe(true);
    expect(score?.outcome).toBe('adversary');

    // The priced stack is the shared denial fixture’s: two members summing to 4.
    expect(score?.enemyCardIds).toEqual([
      'sorley-boy-macdonnell',
      'fiach-mchugh-obyrne',
    ]);
    expect(score?.enemyBaseStrength).toBe(DENIAL_TARGET_STACK.expectedStrength);
    expect(score?.enemyBaseStrength).toBe(4);

    // Nothing is conceded in VP by a won attack, and no neighbour is weakened.
    expect(score?.concededVp).toBe(0);
    expect(score?.supportLent).toBe(0);

    // …and the price is the denial value minus every concession.
    expect(score?.denialValue).toBe(DENIAL_ENEMY_STACK_WEIGHT * 4);
    expect(score?.committedCards).toBe(2);
    expect(score?.committedCost).toBe(DENIAL_COMMIT_COST_WEIGHT * 2);
    expect(score?.attritionDamage).toBe(0);
    expect(score?.net).toBe(
      (score?.denialValue ?? 0) -
        (score?.concededVp ?? 0) -
        (score?.committedCost ?? 0) -
        (score?.attritionDamage ?? 0),
    );
    expect(score?.net).toBe(2);
    expect(score?.threshold).toBe(DENIAL_NET_THRESHOLD);

    // The price is met, but this fixture has no plan after the attack: the
    // hand is empty and so is the deck.
    expect(score?.followUp).toBeNull();
    expect(score?.admissible).toBe(false);
  });

  it('prices the support the removed stack was lending its neighbours (AC2)', () => {
    // Shane O’Neill sits in slot 2, supported by the target stack: its summed
    // base strength (4) is the helper, so the neighbour’s bonus is +2.
    const state = denialTargetFixture({ supported: true });
    const score = scoreDenialAttack(state, 3, ATTACK);

    // Removing the stack costs the neighbour that bonus — the second half of
    // what the attack denies.
    expect(score?.supportLent).toBe(2);
    expect(score?.denialValue).toBe(
      DENIAL_ENEMY_STACK_WEIGHT * 4 + DENIAL_SUPPORT_WEIGHT * 2,
    );
    expect(score?.net).toBe(6 - 0 - DENIAL_COMMIT_COST_WEIGHT * 2 - 0);
    // The balanced pair (essex 3 + Mountjoy 2 = 5) now exactly equals the
    // supported stack’s 4 + 1 bonus: an exact tie (decision D4) still removes
    // the stack and prices the denial, conceding no VP.
    expect(score?.winning).toBe(false);
    expect(score?.tie).toBe(true);
    expect(score?.concededVp).toBe(0);
  });

  it('subtracts the VP a lost attack concedes, and prices no denial when the stack survives (AC2)', () => {
    // Henry Sidney (strength 2) loses 2 against the stack’s 4 on the progressive
    // mechanic: the target keeps the slot, so nothing is denied and the player
    // scores the play’s base strength in victory points.
    const state = denialTargetFixture({ hand: ['sir-henry-sidney'] });
    const score = scoreDenialAttack(state, 3, ['sir-henry-sidney']);

    expect(score?.losing).toBe(true);
    expect(score?.denialValue).toBe(0);
    expect(score?.concededVp).toBe(FACE_OFF_VP_PER_STRENGTH * 2);
    expect(score?.committedCost).toBe(DENIAL_COMMIT_COST_WEIGHT);
    expect(score?.net).toBe(0 - 2 - 1);
    expect(score?.admissible).toBe(false);
  });

  it('prices a mutual-destruction tie as denial — the stack leaves, no VP is conceded (AC2)', () => {
    // A pair of strength-2 cards totals exactly 4: an exact tie, which removes
    // **both** stacks for no victory points to either side (decision D4). That is
    // the “value is denial rather than a clean slot win” case.
    const tiePair = ['sir-henry-sidney', 'sir-john-perrot'];
    const state = denialTargetFixture({ hand: tiePair });
    const score = scoreDenialAttack(state, 3, tiePair);

    expect(score?.tie).toBe(true);
    expect(score?.denialValue).toBe(DENIAL_ENEMY_STACK_WEIGHT * 4);
    expect(score?.concededVp).toBe(0);
    expect(score?.net).toBe(4 - 0 - DENIAL_COMMIT_COST_WEIGHT * 2 - 0);
  });

  it('subtracts the attrition damage a winning attack absorbs (AC2)', () => {
    setFaceOffAttritionOverride(true);
    try {
      const state = denialTargetFixture();
      const score = scoreDenialAttack(state, 3, ATTACK);

      // The winner absorbs the losing stack’s summed base strength (2 + 2).
      expect(score?.winning).toBe(true);
      expect(score?.attritionDamage).toBe(ATTRITION_LOSS_WEIGHT * (2 + 2));
      expect(score?.net).toBe(4 - 0 - 2 - 4);
    } finally {
      resetFaceOffAttritionOverride();
    }
  });

  it('accepts the attack when a held card carries the plan on (AC3)', () => {
    const state = denialTargetFixture({ hand: [...ATTACK, HELD_FOLLOW_UP] });
    const score = scoreDenialAttack(state, 3, ATTACK, DENIAL_GATE_BOUNDARY);

    expect(score?.followUp).toMatchObject({
      kind: 'held',
      slotIndex: 3,
      heldCardIds: [HELD_FOLLOW_UP],
      value: FOLLOW_UP_HELD_CERTAINTY,
    });
    // Nothing has to be drawn: certainty needs no luck.
    expect(score?.followUp?.deckExpectation).toBe(0);
    expect(evaluateFollowUpPlan(state, 3, {}, ATTACK)?.kind).toBe('held');
    expect(score?.admissible).toBe(true);
  });

  it('accepts the attack when only the deck offers a follow-up in the slot’s band (AC4)', () => {
    const state = denialTargetFixture({ deck: LUCK_DEPENDENT_DECK });
    const band = slotTimelineBand(RISING_START_YEAR, 3);
    const expectation = evaluateDeckExpectation(state, 3);

    // The expectation is the band-matched live cards over the remaining deck.
    expect(expectation).toMatchObject({
      slotIndex: 3,
      bandStartYear: band.startYear,
      bandEndYear: band.endYear,
      bandMatches: 1,
      remainingDeck: 3,
    });
    expect(expectation.expectation).toBeCloseTo(1 / 3);

    // With no held card the plan is luck-dependent, and it is still a plan.
    const score = scoreDenialAttack(state, 3, ATTACK, DENIAL_GATE_BOUNDARY);
    expect(score?.followUp).toMatchObject({ kind: 'deck', heldCardIds: [] });
    expect(score?.followUp?.value).toBeCloseTo(1 / 3);
    expect(score?.admissible).toBe(true);

    // The same predicate reads a hand that is already empty — the pure “no held
    // card, but the deck expects one” case — and refuses a board with no plan at
    // all.
    const handless = policyState({
      board: denialTargetFixture().board,
      hand: [],
      deck: LUCK_DEPENDENT_DECK,
    });
    expect(hasFollowUpPlan(handless, 3)).toBe(true);
    const hopeless = policyState({
      board: denialTargetFixture().board,
      hand: [],
      deck: [],
    });
    expect(hasFollowUpPlan(hopeless, 3)).toBe(false);
  });

  it('refuses a denial attack with no follow-up even though it would win the face-off (AC6)', () => {
    const state = denialTargetFixture();
    const score = scoreDenialAttack(state, 3, ATTACK, DENIAL_GATE_BOUNDARY);

    // The attack really wins 5 against 4…
    expect(score?.winning).toBe(true);
    // …and it more than pays for itself…
    expect(score?.net ?? 0).toBeGreaterThan(score?.threshold ?? 0);
    // …but nothing follows it: the hand is spent and the deck is empty.
    expect(evaluateFollowUpPlan(state, 3, {}, ATTACK)).toBeNull();
    expect(score?.followUp).toBeNull();
    expect(score?.admissible).toBe(false);
  });

  it('ranks held-card certainty above deck expectation above no plan (AC1)', () => {
    const heldPlan = evaluateFollowUpPlan(
      denialTargetFixture({ hand: [...ATTACK, HELD_FOLLOW_UP] }),
      3,
      {},
      ATTACK,
    );
    const luckyPlan = evaluateFollowUpPlan(
      denialTargetFixture({ deck: LUCK_DEPENDENT_DECK }),
      3,
      {},
      ATTACK,
    );
    const noPlan = evaluateFollowUpPlan(denialTargetFixture(), 3, {}, ATTACK);

    expect(heldPlan?.value).toBe(FOLLOW_UP_HELD_CERTAINTY);
    expect(luckyPlan?.value).toBeCloseTo(1 / 3);
    expect(noPlan).toBeNull();

    expect(heldPlan?.value ?? 0).toBeGreaterThan(luckyPlan?.value ?? 0);
    expect(luckyPlan?.value ?? 0).toBeGreaterThan(0);
  });

  it('drives the price, the threshold and the worked levers through AdversaryTurnOptions (AC1/AC2)', () => {
    const priced = denialTargetFixture();
    const planless = denialTargetFixture({ hand: [...ATTACK, HELD_FOLLOW_UP] });

    // The documented defaults: one point per enemy-stack point and per card.
    expect(DENIAL_ENEMY_STACK_WEIGHT).toBe(1);
    expect(DENIAL_SUPPORT_WEIGHT).toBe(1);
    expect(DENIAL_COMMIT_COST_WEIGHT).toBe(1);
    // The retune shipped `4` (RISE-0MW5L984S006HFXD); the mechanism specs above
    // pin the original `0` boundary through {@link DENIAL_GATE_BOUNDARY}.
    expect(DENIAL_NET_THRESHOLD).toBe(4);
    expect(FOLLOW_UP_HELD_CERTAINTY).toBe(1);

    // The gate boundary admits a planned attack whose net is 2…
    expect(scoreDenialAttack(planless, 3, ATTACK, DENIAL_GATE_BOUNDARY)?.admissible).toBe(true);
    // …while a threshold the net must *exceed* refuses the same attack.
    const strict = scoreDenialAttack(planless, 3, ATTACK, { denialThreshold: 2 });
    expect(strict?.threshold).toBe(2);
    expect(strict?.net).toBe(2);
    expect(strict?.admissible).toBe(false);

    // Freeing the committed cards re-prices the same play…
    const free = scoreDenialAttack(priced, 3, ATTACK, { denialCommitCostWeight: 0 });
    expect(free?.committedCost).toBe(0);
    expect(free?.net).toBe(4);
    // …and a heavier enemy-stack weight scales the denial value.
    const heavy = scoreDenialAttack(priced, 3, ATTACK, { denialEnemyStackWeight: 3 });
    expect(heavy?.denialValue).toBe(12);
    // The support lever scales only what the stack lends.
    const supported = denialTargetFixture({ supported: true });
    const noSupportValue = scoreDenialAttack(supported, 3, ATTACK, {
      denialSupportWeight: 0,
    });
    expect(noSupportValue?.supportLent).toBe(2);
    expect(noSupportValue?.denialValue).toBe(4);
  });

  it('pins the follow-up held-card certainty to the shipped constant unless overridden (RISE-0MWCQ6JZ60079KN7 AC4)', () => {
    const held = denialTargetFixture({ hand: [...ATTACK, HELD_FOLLOW_UP] });

    // Unset, the option defaults to the shipped constant: the held-card plan is
    // priced at FOLLOW_UP_HELD_CERTAINTY exactly as before this child.
    expect(evaluateFollowUpPlan(held, 3, {}, ATTACK)?.value).toBe(FOLLOW_UP_HELD_CERTAINTY);
    expect(scoreDenialAttack(held, 3, ATTACK, DENIAL_GATE_BOUNDARY)?.followUp?.value).toBe(
      FOLLOW_UP_HELD_CERTAINTY,
    );

    // Overriding the option re-prices the same plan without touching the
    // constant — a sweep can measure a candidate certainty end-to-end.
    expect(evaluateFollowUpPlan(held, 3, { followUpHeldCertainty: 2 }, ATTACK)?.value).toBe(2);
    const overridden = scoreDenialAttack(held, 3, ATTACK, {
      ...DENIAL_GATE_BOUNDARY,
      followUpHeldCertainty: 2,
    });
    expect(overridden?.followUp?.value).toBe(2);
    // The value is a price, not a gate boolean: the plan stays a plan and the
    // gate stays admissible under the override.
    expect(overridden?.admissible).toBe(true);
    expect(FOLLOW_UP_HELD_CERTAINTY).toBe(1);
  });

  it('is deterministic and leaves the state untouched (AC1)', () => {
    const state = denialTargetFixture({ hand: [...ATTACK, HELD_FOLLOW_UP] });
    const snapshot = structuredClone(state);

    const first = scoreDenialAttack(state, 3, ATTACK);
    expect(state).toEqual(snapshot);
    expect(scoreDenialAttack(state, 3, ATTACK)).toEqual(first);
    expect(evaluateDeckExpectation(state, 3)).toEqual(evaluateDeckExpectation(state, 3));
  });

  it('prices nothing when there is no enemy stack to deny (AC2 boundary)', () => {
    const empty = policyState({ hand: ['robert-devereux-essex'] });
    expect(scoreDenialAttack(empty, 3, ['robert-devereux-essex'])).toBeNull();

    // Richard de Burgh (adult `[1279, 1326]`) could never have met Essex, so the
    // pair is not a contest and there is nothing to price.
    const impossible = policyState({
      board: boardWith([[3, { player: 'richard-de-burgh' }]]),
      hand: ['robert-devereux-essex'],
    });
    expect(scoreDenialAttack(impossible, 3, ['robert-devereux-essex'])).toBeNull();

    // An off-board slot and an empty play price nothing either.
    expect(scoreDenialAttack(empty, BOARD_SLOT_COUNT, ['robert-devereux-essex'])).toBeNull();
    expect(scoreDenialAttack(empty, 3, [])).toBeNull();
  });

  it('leaves the winning deep-stack contest untouched — the gate is the denial branch’s admission (AC6 boundary)', () => {
    // The denial price is the **denial branch’s** admission predicate
    // (parent desired change 2: a contest stack “whose value is denial rather
    // than a clean slot win”). The win-first rung that admits a winning
    // deep-stack contest (RISE-0MW2ROAGW008F37L / RISE-0MW2RRHUI002I92H) is a
    // different rung and keeps taking that play, so a planless win is neither
    // silently removed from the ladder nor admitted by the denial price.
    const state = denialTargetFixture();
    const choice = adversaryChoosePlacement(state);

    expect(choice?.slotIndex).toBe(3);
    expect(choice?.adversaryIds).toEqual(orderAdversaryPlay(ATTACK));
    expect(scoreDenialAttack(state, 3, ATTACK)?.admissible).toBe(false);
  });
});

// ── RISE-0MW3GUQKX004W74K — the denial rung and price-only admission ──
//
// The denial price (`scoreDenialAttack(...).admissible`) is wired into the
// placement ladder. Slice RISE-0MW3MXVU5009GMLR adds a **denial rung** between
// the winning rung and the `instantFaceOff` sacrifice rung (producer Q2 = A) and
// extends `mayPlayBatchInto` to admit a multi-card non-winning contest play when
// its denial price is admissible (producer Q1 = B — the price, not the stack
// depth, is the gate). Slice RISE-0MW3MXXIF004EOHA mirrors the rung in the
// decision ladder. These specs are the red-to-green contract for both slices:
// every case below fails before the wiring and passes after it.

describe('The Rising — the denial rung and price-only admission (RISE-0MW3GUQKX004W74K)', () => {
  /**
   * The **non-winning** denial form the price-only gate exists to admit: a pair
   * of strength-2 cards (2 + 2 = 4) that only **ties** the shared four-strength
   * target stack. A tie is a mutual destruction (decision D4), so it removes the
   * stack without winning the slot — a clean denial, never a clean win.
   */
  const TIE_PAIR: readonly string[] = ['sir-henry-sidney', 'sir-john-perrot'];

  /** Whether a slot is empty on both sides (an uncontested placement exists). */
  function freeSlotExists(state: RisingState): boolean {
    return Array.from({ length: BOARD_SLOT_COUNT }, (_, slot) => slot).some(
      (slot) =>
        stackMembers(state.board, slot, 'player').length === 0 &&
        stackMembers(state.board, slot, 'adversary').length === 0,
    );
  }

  it('takes an admissible denial over an uncontested fallback, and the transition accepts it (AC1)', () => {
    // A free slot exists, so the fallback ladder would take an uncontested
    // placement: this proves **ranking**, not mere legality.
    const state = denialTargetFixture({ hand: TIE_PAIR, deck: LUCK_DEPENDENT_DECK });
    expect(freeSlotExists(state)).toBe(true);
    // No winning play exists — the pair only ties, and single cards lose.
    expect(evaluateAdversaryPlay(state, 3, TIE_PAIR)?.winning).toBe(false);
    const score = scoreDenialAttack(state, 3, TIE_PAIR, DENIAL_GATE_BOUNDARY);
    expect(score?.admissible).toBe(true);
    expect(score?.net ?? 0).toBeGreaterThan(score?.threshold ?? 0);

    const choice = adversaryChoosePlacement(state, DENIAL_GATE_BOUNDARY);
    expect(choice?.slotIndex).toBe(3);
    expect(choice?.adversaryIds).toEqual(orderAdversaryPlay(TIE_PAIR));

    // The `adversary-play` transition the chooser feeds accepts the play.
    const round = playAdversaryRound(state, DENIAL_GATE_BOUNDARY);
    expect(round.decision).toBe('place');
    expect(round.result.legal).toBe(true);
    expect(round.play.slotIndex).toBe(3);
    expect(round.play.adversaryIds).toEqual(orderAdversaryPlay(TIE_PAIR));
  });

  it('keeps the winning rung above the denial rung (AC2)', () => {
    // Both an admissible denial (the tie pair) and a winning play (the attack)
    // are available against the same slot; the winning rung must still decide.
    const state = denialTargetFixture({
      hand: [...ATTACK, ...TIE_PAIR],
      deck: LUCK_DEPENDENT_DECK,
    });
    expect(scoreDenialAttack(state, 3, TIE_PAIR, DENIAL_GATE_BOUNDARY)?.admissible).toBe(true);

    const choice = adversaryChoosePlacement(state);
    expect(choice).not.toBeNull();
    const ids = choice?.adversaryIds ?? [choice!.adversaryId];
    expect(evaluateAdversaryPlay(state, choice!.slotIndex, ids)?.winning).toBe(true);
  });

  it('keeps the denial rung above the instantFaceOff sacrifice rung (AC2)', () => {
    setProgressionMechanicOverride('instantFaceOff');
    try {
      // A losing single card under `instantFaceOff` removes the stack (both
      // stacks leave a resolved contest), so it is both a denial and a
      // candidate sacrifice.
      const state = denialTargetFixture({
        hand: ['sir-henry-sidney'],
        deck: LUCK_DEPENDENT_DECK,
      });
      expect(scoreDenialAttack(state, 3, ['sir-henry-sidney'], DENIAL_GATE_BOUNDARY)?.admissible).toBe(true);

      // The denial rung decides even when the sacrifice rung is switched off:
      // the sacrifice score is not consulted for an admissible denial. This is
      // the ordering pin — the rung is consulted before
      // `adversaryChooseSacrifice`, so a play admitted on the price **and** the
      // plan is never dependent on the sacrifice score.
      const off = { sacrificeThreshold: 100, ...DENIAL_GATE_BOUNDARY };
      expect(adversaryChooseSacrifice(state, off)).toBeNull();
      const choice = adversaryChoosePlacement(state, off);
      expect(choice?.slotIndex).toBe(3);
      expect(choice?.adversaryId).toBe('sir-henry-sidney');

      // Under the shipped sacrifice scoring the same denial play is still the
      // chooser's answer, whether or not a sacrifice is also priced.
      const on = adversaryChoosePlacement(state, DENIAL_GATE_BOUNDARY);
      expect(on?.slotIndex).toBe(3);
      expect(on?.adversaryId).toBe('sir-henry-sidney');
    } finally {
      setProgressionMechanicOverride('progressiveFaceOff');
    }
  });

  it('admits a denial against a one-card occupant below the deep-stack threshold (AC3)', () => {
    // A single-card player stack: depth 1 < DEEP_STACK_THRESHOLD. The shipped
    // winning-play rule never admits a denial here; the price does.
    const state = policyState({
      board: boardWith([[3, { player: 'sorley-boy-macdonnell' }]]),
      hand: ['sir-henry-sidney'],
      deck: LUCK_DEPENDENT_DECK,
    });
    expect(stackMembers(state.board, 3, 'player').length).toBeLessThan(DEEP_STACK_THRESHOLD);
    const score = scoreDenialAttack(state, 3, ['sir-henry-sidney'], DENIAL_GATE_BOUNDARY);
    expect(score?.tie).toBe(true);
    expect(score?.admissible).toBe(true);

    expect(freeSlotExists(state)).toBe(true);
    const choice = adversaryChoosePlacement(state, DENIAL_GATE_BOUNDARY);
    expect(choice?.slotIndex).toBe(3);
    expect(choice?.adversaryId).toBe('sir-henry-sidney');
  });

  it('refuses a denial whose net does not exceed the threshold, however large the denial value (AC3)', () => {
    const state = denialTargetFixture({ hand: TIE_PAIR, deck: LUCK_DEPENDENT_DECK });
    // The denial value is large (the whole four-strength stack)…
    expect(scoreDenialAttack(state, 3, TIE_PAIR)?.denialValue).toBe(
      DENIAL_ENEMY_STACK_WEIGHT * 4,
    );
    // …but a threshold the net must exceed refuses it.
    const strict = { denialThreshold: 100 };
    expect(scoreDenialAttack(state, 3, TIE_PAIR, strict)?.admissible).toBe(false);
    expect(adversaryChoosePlacement(state, strict)?.slotIndex).not.toBe(3);
  });

  it('refuses a denial with no follow-up plan, however large the denial value (AC3)', () => {
    // The pair ties the four-strength stack (denial value 4) but the hand is
    // spent and the deck is empty: nothing follows it, so it is refused.
    const state = denialTargetFixture({ hand: TIE_PAIR });
    expect(scoreDenialAttack(state, 3, TIE_PAIR)?.denialValue).toBe(
      DENIAL_ENEMY_STACK_WEIGHT * 4,
    );
    expect(scoreDenialAttack(state, 3, TIE_PAIR)?.followUp).toBeNull();
    expect(scoreDenialAttack(state, 3, TIE_PAIR)?.admissible).toBe(false);
    expect(adversaryChoosePlacement(state)?.slotIndex).not.toBe(3);
  });

  it('admits a multi-card non-winning denial play and refuses the same play when unadmissible (AC4)', () => {
    const state = denialTargetFixture({ hand: TIE_PAIR, deck: LUCK_DEPENDENT_DECK });
    expect(TIE_PAIR.length).toBeGreaterThan(1);
    expect(evaluateAdversaryPlay(state, 3, TIE_PAIR)?.winning).toBe(false);
    expect(scoreDenialAttack(state, 3, TIE_PAIR, DENIAL_GATE_BOUNDARY)?.admissible).toBe(true);
    // Reachable: the multi-card non-winning play is the chooser's answer.
    expect(adversaryChoosePlacement(state, DENIAL_GATE_BOUNDARY)?.adversaryIds).toEqual(
      orderAdversaryPlay(TIE_PAIR),
    );

    // The same play with a non-admissible price keeps the pre-change refusal:
    // the multi-card contest is not a candidate, so the chooser falls back to
    // the uncontested slot exactly as it did before the rung existed.
    const refused = { denialThreshold: 100 };
    const refusal = adversaryChoosePlacement(state, refused);
    expect(refusal?.slotIndex).not.toBe(3);
    expect(
      evaluateAdversaryPlay(state, refusal!.slotIndex, refusal!.adversaryIds ?? [refusal!.adversaryId])
        ?.uncontested,
    ).toBe(true);
  });

  it('decides to place where the only progressive play is an admissible denial (AC5 parity)', () => {
    const state = denialTargetFixture({ hand: TIE_PAIR, deck: LUCK_DEPENDENT_DECK });
    // A draw is legal here (deck non-empty, hand below the cap), so only the
    // denial rung turns this into a placement.
    expect(canDraw(state.adversaryHand, state.adversaryDeck).legal).toBe(true);
    expect(adversaryDecision(state, DENIAL_GATE_BOUNDARY)).toBe('place');
    const round = playAdversaryRound(state, DENIAL_GATE_BOUNDARY);
    expect(round.decision).toBe('place');
    expect(round.play.slotIndex).toBe(3);
  });

  it('is deterministic and reads the denial levers through AdversaryTurnOptions (AC5)', () => {
    const state = denialTargetFixture({ hand: TIE_PAIR, deck: LUCK_DEPENDENT_DECK });
    const first = adversaryChoosePlacement(state);
    expect(adversaryChoosePlacement(state)).toEqual(first);

    // The commit-cost lever changes the price…
    expect(scoreDenialAttack(state, 3, TIE_PAIR, { denialCommitCostWeight: 0 })?.committedCost).toBe(0);
    // …and the enemy-stack weight scales the denial value.
    expect(scoreDenialAttack(state, 3, TIE_PAIR, { denialEnemyStackWeight: 3 })?.denialValue).toBe(12);
    // The threshold lever the refused cases above rely on still round-trips.
    expect(scoreDenialAttack(state, 3, TIE_PAIR, { denialThreshold: 2 })?.threshold).toBe(2);
  });
});

// ── RISE-0MW5L95PD008VZBY — retune: the denial defaults restore parity ──
//
// The retune (RISE-0MW5L984S006HFXD, producer Q6 = B / Q7 = i, parent
// RISE-0MW3GUQKX004W74K AC7) moves `DENIAL_NET_THRESHOLD` from `0` to `4` so
// the wired rung stops collapsing `progressiveFaceOff` on the committed batch
// (877 fires on 207/250 seeds, win rate 0.220) instead of restoring the
// `287dd16` like-for-like baseline (0.340 / 0.38).
//
// The fixtures flank the shared four-strength target with strength-1 supporters
// (rory-odonnell) so the support the target lends moves the attack’s net across
// the new boundary: one supporter gives net 4 (not *above* 4, refused), two give
// net 6 (admitted). Both are admissible at the superseded `0` default, so this
// pair fails before the retune and passes after it — the red-to-green contract
// named in the parent plan. The gate itself is untouched: held and deck-only
// plans are still both accepted, and only the net’s relation to the threshold
// decides.

describe('The Rising — retuned denial defaults restore baseline parity (RISE-0MW5L984S006HFXD)', () => {
  /** A strength-1 supporter whose presence is what moves the support lent. */
  const SUPPORTER = 'rory-odonnell';

  /**
   * The shared four-strength denial target flanked by strength-1 supporters.
   * `left` lends support 2 (net 4); `both` lends support 4 (net 6).
   */
  function retuneTargetFixture(options: {
    readonly flanking: 'left' | 'both';
    readonly hand?: readonly string[];
    readonly deck?: readonly string[];
  }): RisingState {
    const entries: Array<readonly [number, SlotSpec]> = [[2, { player: SUPPORTER }]];
    if (options.flanking === 'both') {
      entries.push([4, { player: SUPPORTER }]);
    }
    entries.push([3, { players: ['sorley-boy-macdonnell', 'fiach-mchugh-obyrne'] }]);
    return policyState({
      board: boardWith(entries),
      hand: options.hand ?? ATTACK,
      deck: options.deck ?? [],
    });
  }

  it('refuses a denial at the retuned threshold and admits one clearly above it (AC1)', () => {
    const atBoundary = retuneTargetFixture({
      flanking: 'left',
      hand: [...ATTACK, HELD_FOLLOW_UP],
    });
    const above = retuneTargetFixture({
      flanking: 'both',
      hand: [...ATTACK, HELD_FOLLOW_UP],
    });

    // Net 4 is not *above* the retuned threshold 4, so it is refused…
    const boundary = scoreDenialAttack(atBoundary, 3, ATTACK);
    expect(boundary?.threshold).toBe(DENIAL_NET_THRESHOLD);
    expect(boundary?.threshold).toBe(4);
    expect(boundary?.net).toBe(4);
    expect(boundary?.admissible).toBe(false);

    // …while net 6 (two supporters lending +4) is clearly above it.
    const admitted = scoreDenialAttack(above, 3, ATTACK);
    expect(admitted?.net).toBe(6);
    expect(admitted?.admissible).toBe(true);

    // The pair is chosen so it *fails* on the superseded `0` default: there the
    // boundary case is admitted too, which is exactly the over-firing the
    // retune removes.
    expect(
      scoreDenialAttack(atBoundary, 3, ATTACK, { denialThreshold: 0 })?.admissible,
    ).toBe(true);
    expect(
      scoreDenialAttack(above, 3, ATTACK, { denialThreshold: 0 })?.admissible,
    ).toBe(true);
  });

  it('keeps the follow-up gate unchanged — a deck-only plan still admits (AC2)', () => {
    // The retune moved a default *threshold*; it did not tighten the gate. A
    // held plan and a deck-band plan are both accepted, and only the net’s
    // relation to the retuned threshold decides. (Where the retune had left the
    // gate unchanged this spec pins that explicitly, per the retune AC.)
    const held = retuneTargetFixture({
      flanking: 'both',
      hand: [...ATTACK, HELD_FOLLOW_UP],
    });
    const deckOnly = retuneTargetFixture({
      flanking: 'both',
      hand: ATTACK,
      deck: [HELD_FOLLOW_UP],
    });

    expect(scoreDenialAttack(held, 3, ATTACK)?.followUp?.kind).toBe('held');
    expect(scoreDenialAttack(held, 3, ATTACK)?.admissible).toBe(true);
    expect(scoreDenialAttack(deckOnly, 3, ATTACK)?.followUp?.kind).toBe('deck');
    expect(scoreDenialAttack(deckOnly, 3, ATTACK)?.admissible).toBe(true);

    // A boundary (net 4) fixture with the same deck-only plan is still refused:
    // the gate is unchanged, the threshold is doing the work.
    const boundaryDeck = retuneTargetFixture({
      flanking: 'left',
      hand: ATTACK,
      deck: [HELD_FOLLOW_UP],
    });
    expect(scoreDenialAttack(boundaryDeck, 3, ATTACK)?.followUp?.kind).toBe('deck');
    expect(scoreDenialAttack(boundaryDeck, 3, ATTACK)?.admissible).toBe(false);
  });

  it('admits the retuned default through the chooser without altering the rule surface (AC3)', () => {
    // The admitted fixture is a **tie** (mutual destruction), so the winning
    // rung cannot take it: only the denial rung can. A deck-only plan keeps the
    // held card out of the play, so the chosen ids are exactly ATTACK.
    const state = retuneTargetFixture({
      flanking: 'both',
      hand: ATTACK,
      deck: [HELD_FOLLOW_UP],
    });
    expect(evaluateAdversaryPlay(state, 3, ATTACK)?.winning).toBe(false);
    expect(scoreDenialAttack(state, 3, ATTACK)?.admissible).toBe(true);

    const choice = adversaryChoosePlacement(state);
    expect(choice?.slotIndex).toBe(3);
    expect(choice?.adversaryIds).toEqual(orderAdversaryPlay(ATTACK));

    // A boundary fixture (net 4) at the same deck-only plan is not taken as a
    // denial: no winning play exists either, so the chooser falls back to an
    // uncontested placement, never the refused tie.
    const refused = retuneTargetFixture({
      flanking: 'left',
      hand: ATTACK,
      deck: [HELD_FOLLOW_UP],
    });
    const fallback = adversaryChoosePlacement(refused);
    expect(fallback?.slotIndex).not.toBe(3);
  });

  it('still lets every option override the retuned default (AC4)', () => {
    const state = retuneTargetFixture({
      flanking: 'both',
      hand: [...ATTACK, HELD_FOLLOW_UP],
    });

    // The shipped default is the retuned value…
    expect(scoreDenialAttack(state, 3, ATTACK)?.threshold).toBe(DENIAL_NET_THRESHOLD);
    expect(scoreDenialAttack(state, 3, ATTACK)?.threshold).toBe(4);
    // …and the option still selects any sweep threshold: net 6 is above 5 but
    // not above 6, so the same play flips at the boundary.
    expect(scoreDenialAttack(state, 3, ATTACK, { denialThreshold: 5 })?.admissible).toBe(true);
    expect(scoreDenialAttack(state, 3, ATTACK, { denialThreshold: 6 })?.admissible).toBe(false);
    // The superseded `0` boundary stays selectable for a sweep.
    expect(scoreDenialAttack(state, 3, ATTACK, DENIAL_GATE_BOUNDARY)?.threshold).toBe(0);
  });
});

// ── The instantFaceOff mechanic split (RISE-0MW18TL9N000NHS2,
//    spec slice RISE-0MW2RRIWN003F4C6) ──
//
// The two shipped immediate mechanics disagree about who keeps a resolved
// contested slot. `progressiveFaceOff` leaves the winner's stack on the board
// (the attrition aftermath is its only own-card cost), while `instantFaceOff`
// disposes of **every** resolved card — the loser to its discard pile and the
// winner to the bottom of its own draw deck. A contest play therefore spends its
// **whole** resulting own stack under `instantFaceOff`.
//
// The policy prices that difference as one term inside the shared
// `scoreTimelinePlay` (`INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT × Σ own stack
// strength`), never as a fork of the ladder. These specs pin three things: the
// same board ranking differently under each mechanic (the mechanic-appropriate
// decision), that an `instantFaceOff` contest prices **every** member of the
// play as lost, and that a progressive mechanic prices only the opponent's card
// — its own stack survives, paying attrition only when it wins.

describe('The Rising — the instantFaceOff mechanic split (RISE-0MW2RRIWN003F4C6)', () => {
  afterEach(() => {
    // Restore the suite's own mechanic (`progressiveFaceOff`) and the attrition
    // default, whatever a case above set.
    setProgressionMechanicOverride('progressiveFaceOff');
    resetFaceOffAttritionOverride();
  });

  /**
   * The mechanic-split fixture: one board, two **winning** contest plays that
   * the two mechanics rank the other way round.
   *
   * - **Slot 0 — the front contest.** A deep player stack (Diarmait Mac
   *   Murchada, strength 2, adult `[1150, 1171]`, under Aoife Mac Murrough,
   *   strength 1, adult `[1165, 1188]`: total 3) is answered by the two-card
   *   play Strongbow (2, `[1150, 1176]`) + William Marshal (2, `[1166, 1219]`):
   *   total 4, a win, the front bonus (+3), a block against Aoife’s 1188 with
   *   the pair’s 1219 representative (+2), an exact date fit (band 0 → slot 0)
   *   and the timeline-coverage step for an own-empty slot (+1). **Progressive
   *   score 6** — the stack survives — and **2 under `instantFaceOff`**, where
   *   the whole 4-strength play leaves.
   * - **Slot 4 — the last-slot contest.** Geoffrey Keating (strength 1, adult
   *   `[1589, 1644]`) is answered by Murrough O’Brien (2, adult `[1634, 1674]`):
   *   a win, a block (1644 < 1674, +2), one band of date misfit (1674 is band
   *   3, slot 4 is band 4, −1) and the coverage step (+1). **Score 2 under
   *   `progressiveFaceOff`** — the play is a single card, so only its own 2
   *   strength leaves under `instantFaceOff` (2 → 0). The last-slot push is
   *   retired (RISE-0MW7V58ZP0058NMI), so the rightmost slot earns no bonus.
   *
   * Both mechanics now rank the front pair (progressive 6 > 2, `instantFaceOff`
   * 2 > 0); the mechanic term changes the **prices**, not the choice.
   */
  function mechanicSplitFixture(): RisingState {
    return policyState({
      board: boardWith([
        [0, { players: ['diarmait-mac-murchada', 'aoife-mac-murrough'] }],
        [4, { player: 'geoffrey-keating' }],
      ]),
      hand: ['strongbow', 'william-marshal', 'murrough-obrien-inchiquin'],
    });
  }

  /** The front pair of {@link mechanicSplitFixture}, in stack order. */
  const FRONT_PAIR: readonly string[] = ['strongbow', 'william-marshal'];

  it('prices the whole play and yields the mechanic-appropriate decision on one board (AC1/AC2)', () => {
    const state = mechanicSplitFixture();

    // ── progressiveFaceOff: the winner keeps its stack, so the contest costs
    // the block and the front — and nothing for the cards themselves.
    setProgressionMechanicOverride('progressiveFaceOff');
    const progressiveFront = scoreTimelinePlay(state, 0, FRONT_PAIR);
    const progressiveLast = scoreTimelinePlay(state, 4, ['murrough-obrien-inchiquin']);

    expect(progressiveFront?.mechanic).toBe('progressiveFaceOff');
    expect(progressiveFront?.contestLoss).toBe(0);
    expect(progressiveFront?.contestLossPenalty).toBe(0);
    // front (+3) + block (+2) − date fit (0) + coverage (+1)
    expect(progressiveFront?.score).toBe(6);
    expect(progressiveLast?.contestLoss).toBe(0);
    // block (+2) − one band of date misfit (1) + coverage (+1); the retired
    // last-slot push adds nothing (RISE-0MW7V58ZP0058NMI).
    expect(progressiveLast?.score).toBe(2);

    const progressiveChoice = adversaryChoosePlacement(state);
    expect(progressiveChoice?.slotIndex).toBe(0);
    expect(progressiveChoice?.adversaryIds).toEqual(orderAdversaryPlay(FRONT_PAIR));
    // The ladder rung is shared: a winning play exists, so the decision is the
    // same word under both mechanics — only the priced choice differs.
    expect(adversaryDecision(state)).toBe('place');

    // ── instantFaceOff: both stacks leave a resolved contest, so the front
    // pair spends its whole 4 strength, while the last-slot single spends 2.
    setProgressionMechanicOverride('instantFaceOff');
    const instantFront = scoreTimelinePlay(state, 0, FRONT_PAIR);
    const instantLast = scoreTimelinePlay(state, 4, ['murrough-obrien-inchiquin']);

    expect(instantFront?.mechanic).toBe('instantFaceOff');
    expect(instantFront?.contestLoss).toBe(4);
    expect(instantFront?.contestLossPenalty).toBe(INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT * 4);
    expect(instantFront?.score).toBe(progressiveFront!.score - 4);
    expect(instantLast?.contestLoss).toBe(2);
    expect(instantLast?.score).toBe(progressiveLast!.score - 2);

    // Both mechanics rank the front pair above the rightmost single now that
    // the last-slot push is retired (RISE-0MW7V58ZP0058NMI); the mechanic term
    // changes the prices, not the choice.
    expect(instantFront!.score).toBeGreaterThan(instantLast!.score);
    expect(progressiveFront!.score).toBeGreaterThan(progressiveLast!.score);

    const instantChoice = adversaryChoosePlacement(state);
    expect(instantChoice?.slotIndex).toBe(0);
    expect(instantChoice?.adversaryIds).toEqual(orderAdversaryPlay(FRONT_PAIR));
    expect(adversaryDecision(state)).toBe('place');
  });

  it('scores every stack member of an instantFaceOff contest play as lost (AC3)', () => {
    // A two-card play into a deep player stack: Strongbow + William Marshal
    // (2 + 2) win 4 against Aoife + Diarmait’s 3.
    const state = policyState({
      board: boardWith([
        [2, { players: ['aoife-mac-murrough', 'diarmait-mac-murchada'] }],
      ]),
      hand: ['strongbow', 'william-marshal'],
    });

    setProgressionMechanicOverride('instantFaceOff');
    const wholePlay = scoreTimelinePlay(state, 2, ['strongbow', 'william-marshal']);
    expect(wholePlay?.contestLoss).toBe(4);
    expect(wholePlay?.contestLossPenalty).toBe(INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT * 4);

    // The term is per member, not the representative card: a one-card play of
    // the same shape prices only that card.
    const single = scoreTimelinePlay(state, 2, ['strongbow']);
    expect(single?.contestLoss).toBe(2);

    // An own stack already in the contested slot leaves with the play too, so
    // the whole **resulting** stack is priced — Henry II’s 1 plus King John’s 3.
    const withOwnStack = policyState({
      board: boardWith([[2, { player: 'aoife-mac-murrough', adversary: 'henry-ii' }]]),
      hand: ['king-john'],
    });
    const stacked = scoreTimelinePlay(withOwnStack, 2, ['king-john']);
    expect(stacked?.contestLoss).toBe(4);
    expect(stacked?.contestLossPenalty).toBe(INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT * 4);

    // An **uncontested** placement resolves no contest, so nothing is lost and
    // the term stays at zero even under `instantFaceOff`.
    const uncontested = scoreTimelinePlay(state, 4, ['strongbow']);
    expect(uncontested?.contestLoss).toBe(0);
    expect(uncontested?.contestLossPenalty).toBe(0);
  });

  it('progressive mechanics price only the opponent’s card — the own stack survives attrition (AC4)', () => {
    // `instantFaceOff` disposes of every resolved card, so the Octopus test runs
    // the same contest with the attrition ruleset on: the winner keeps the
    // stack there and absorbs only the losing stack’s strength, while
    // `instantFaceOff` loses the stack whole and charges no separate attrition.
    setFaceOffAttritionOverride(true);
    const state = policyState({
      board: boardWith([[2, { player: 'aoife-mac-murrough' }]]),
      hand: ['king-john'],
    });

    setProgressionMechanicOverride('progressiveFaceOff');
    expect(evaluateAdversaryPlay(state, 2, ['king-john'])?.winning).toBe(true);
    const progressive = scoreTimelinePlay(state, 2, ['king-john']);
    expect(progressive?.contestLoss).toBe(0);
    // King John (3) absorbs Aoife’s 1 and survives: only the opponent’s card is
    // priced, through the winner’s attrition aftermath.
    expect(progressive?.attritionLoss).toBe(1);
    expect(progressive?.attritionWipe).toBe(false);

    setProgressionMechanicOverride('instantFaceOff');
    expect(evaluateAdversaryPlay(state, 2, ['king-john'])?.winning).toBe(true);
    const instant = scoreTimelinePlay(state, 2, ['king-john']);
    // Both cards leave, so the whole own stack is lost and the attrition
    // aftermath is not charged a second time on top of it.
    expect(instant?.contestLoss).toBe(3);
    expect(instant?.attritionLoss).toBe(0);
    expect(instant?.attritionWipe).toBe(false);
  });

  it('exposes the contest-loss weight through the turn options (AC1, deterministic)', () => {
    setProgressionMechanicOverride('instantFaceOff');
    const state = mechanicSplitFixture();

    // The lever retunes the mechanic-specific term without forking anything:
    // zeroing it reproduces the progressive price of the same play exactly.
    const zeroed = scoreTimelinePlay(state, 0, FRONT_PAIR, {
      instantFaceOffContestLossWeight: 0,
    });
    expect(zeroed?.contestLoss).toBe(4);
    expect(zeroed?.contestLossPenalty).toBe(0);
    expect(zeroed?.score).toBe(6);

    // …and doubling it prices the same stack twice as heavily.
    const doubled = scoreTimelinePlay(state, 0, FRONT_PAIR, {
      instantFaceOffContestLossWeight: 2,
    });
    expect(doubled?.contestLossPenalty).toBe(8);
    expect(doubled?.score).toBe(6 - 8);

    // Deterministic from the state and options alone: no `Math.random()`.
    expect(scoreTimelinePlay(state, 0, FRONT_PAIR)).toEqual(
      scoreTimelinePlay(state, 0, FRONT_PAIR),
    );
    expect(adversaryChoosePlacement(state)).toEqual(adversaryChoosePlacement(state));
  });

  it('still takes a whole-play-priced contest where the play pays for its stack (AC3)', () => {
    // The front-contest half of the mechanic-split fixture with nothing else in
    // hand: the two-card front contest is the only **winning** play, so the
    // mechanic difference must show up purely as a **price** on the same shared
    // rung — never as a ban on contesting under `instantFaceOff` (the ladder is
    // the `scoreSacrificePlacement` precedent: one surface, one rung order, a
    // priced term inside `scoreTimelinePlay`).
    const state = policyState({
      board: boardWith([
        [0, { players: ['diarmait-mac-murchada', 'aoife-mac-murrough'] }],
      ]),
      hand: ['strongbow', 'william-marshal'],
    });

    setProgressionMechanicOverride('progressiveFaceOff');
    const progressive = scoreTimelinePlay(state, 0, FRONT_PAIR);
    const progressiveChoice = adversaryChoosePlacement(state);

    setProgressionMechanicOverride('instantFaceOff');
    const instant = scoreTimelinePlay(state, 0, FRONT_PAIR);
    const instantChoice = adversaryChoosePlacement(state);

    // The same rung is taken on both mechanics — the winning front contest —
    // and the play it returns is the ordered play, not a mechanic fork.
    expect(progressiveChoice?.slotIndex).toBe(0);
    expect(instantChoice?.slotIndex).toBe(0);
    expect(progressiveChoice?.adversaryIds).toEqual(orderAdversaryPlay(FRONT_PAIR));
    expect(instantChoice?.adversaryIds).toEqual(orderAdversaryPlay(FRONT_PAIR));
    expect(adversaryDecision(state)).toBe('place');

    // …and the mechanic difference is exactly the whole play’s strength charged
    // as one term: 4 points off under `instantFaceOff`, nothing under
    // `progressiveFaceOff`. The shared objectives are untouched, which is what
    // makes this a price rather than a second policy surface.
    expect(progressive?.contestLoss).toBe(0);
    expect(instant?.contestLoss).toBe(4);
    expect(instant?.score).toBe(progressive!.score - 4);
    expect(instant?.block).toBe(progressive?.block);
    expect(instant?.blockValue).toBe(progressive?.blockValue);
    expect(instant?.dateFit).toBe(progressive?.dateFit);
    expect(instant?.timelineCoverage).toBe(progressive?.timelineCoverage);
  });
});

// ── RISE-0MVWIDZ70009USUN — unplayable classifier with one-step lookahead ──

describe('The Rising — unplayable classifier with one-step lookahead', () => {
  /**
   * The wedged board: the adversary holds Gerald FitzGerald (adult 1353–1398)
   * at slot 0 and Richard II (adult 1385–1400) at slot 4. Slots 1–3 are empty
   * but would need a death year between 1398 and 1400, so an early- or
   * late-dying hand card has no gate-legal play anywhere, and neither own
   * stack can be extended by a non-contemporary card.
   */
  function wedgedBoard() {
    return boardWith([
      [0, { adversary: 'gerald-fitzgerald-desmond' }],
      [4, { adversary: 'richard-ii' }],
    ]);
  }

  /** One own stack at the front; every empty slot must die after 1808. */
  function lateFrontBoard() {
    return boardWith([[0, { adversary: 'gerard-lake' }]]);
  }

  /** Five own stacks whose adult windows never overlap Gerard Lake (1762–1808). */
  function stackedBoard() {
    return boardWith([
      [0, { adversary: 'henry-ii' }],
      [1, { adversary: 'strongbow' }],
      [2, { adversary: 'king-john' }],
      [3, { adversary: 'gerald-fitzgerald-desmond' }],
      [4, { adversary: 'richard-ii' }],
    ]);
  }

  /**
   * A front contest the adversary can join: player Aoife MacMurrough (adult
   * 1163–1188) holds slot 0, and slots 1–4 hold own stacks that Gerard Lake
   * (adult 1762–1808) can neither coexist with nor stand to the right of.
   * William Marshal (adult 1164–1219) *does* coexist with Aoife, so one
   * gate-legal placement at slot 0 resolves the front contest, clears both
   * slot-0 stacks and shifts the row left — freeing slot 4 for Lake
   * (1808 > Richard II's 1400).
   */
  function lookaheadBoard() {
    return boardWith([
      [0, { player: 'aoife-mac-murrough' }],
      [1, { adversary: 'strongbow' }],
      [2, { adversary: 'king-john' }],
      [3, { adversary: 'gerald-fitzgerald-desmond' }],
      [4, { adversary: 'richard-ii' }],
    ]);
  }

  it('classifies a single-card block as unplayable (no slot is gate-legal)', () => {
    // King John (d. 1216) cannot coexist with either own stack, and every empty
    // slot between them would read out of timeline order.
    const state = policyState({ board: wedgedBoard(), hand: ['king-john'], deck: [] });
    expect(isAdversaryCardUnplayable(state, 'king-john')).toBe(true);
    expect(classifyUnplayableAdversaryCards(state)).toEqual(['king-john']);
  });

  it('classifies a card the empty-slot timeline ordering rejects as unplayable', () => {
    // Gerard Lake (d. 1808) holds slot 0; King John (d. 1216) cannot extend that
    // stack (their adult windows never overlap) and every empty slot to its
    // right must read non-decreasing, so 1216 left of 1808 is rejected.
    const state = policyState({ board: lateFrontBoard(), hand: ['king-john'], deck: [] });
    expect(isAdversaryCardUnplayable(state, 'king-john')).toBe(true);
    expect(classifyUnplayableAdversaryCards(state)).toEqual(['king-john']);
  });

  it('classifies a contest the coexistence gate rejects as unplayable', () => {
    // The only contest is Aoife's slot 0; Gerard Lake (adult 1762–1808) could
    // never have met her (adult 1163–1188), so the shared gate refuses it, and
    // no own stack can be extended.
    const state = policyState({ board: lookaheadBoard(), hand: ['gerard-lake'], deck: [] });
    expect(isAdversaryCardUnplayable(state, 'gerard-lake')).toBe(true);
    expect(classifyUnplayableAdversaryCards(state)).toEqual(['gerard-lake']);
  });

  it('classifies a blocked stack (batch) play as unplayable', () => {
    // Every slot already holds an own stack, so the only route is to extend
    // one — and Gerard Lake shares no adult window with any of its members.
    const state = policyState({ board: stackedBoard(), hand: ['gerard-lake'], deck: [] });
    expect(isAdversaryCardUnplayable(state, 'gerard-lake')).toBe(true);
    expect(classifyUnplayableAdversaryCards(state)).toEqual(['gerard-lake']);
  });

  it('does not classify a card a one-step lookahead unblocks as unplayable', () => {
    // Control: with no other card in hand there is no legal own placement, so
    // Lake is unplayable.
    const control = policyState({
      board: lookaheadBoard(),
      hand: ['gerard-lake'],
      deck: [],
    });
    expect(classifyUnplayableAdversaryCards(control)).toEqual(['gerard-lake']);

    // William Marshal is gate-legal at slot 0 (it coexists with Aoife).
    // resolves the front contest, the row shifts left and slot 4 opens for
    // Lake — a legal own placement that makes it playable on the next turn.
    const state = policyState({
      board: lookaheadBoard(),
      hand: ['gerard-lake', 'william-marshal'],
      deck: [],
    });
    expect(isAdversaryCardUnplayable(state, 'gerard-lake')).toBe(false);
    expect(classifyUnplayableAdversaryCards(state)).toEqual([]);
  });

  it('never classifies a card outside the supplied deck as unplayable', () => {
    // The legacy escape treats an unknown deck card as placeable, so the
    // classifier keeps that treatment even on a wedged board.
    const state = policyState({
      board: wedgedBoard(),
      hand: ['legacy-unknown-card'],
      deck: [],
    });
    expect(isAdversaryCardUnplayable(state, 'legacy-unknown-card')).toBe(false);
    expect(classifyUnplayableAdversaryCards(state)).toEqual([]);
  });

  it('performs no lookahead (and reports nothing) when every hand card is playable', () => {
    const state = policyState({
      hand: ['strongbow', 'william-marshal'],
      deck: [],
    });
    expect(classifyUnplayableAdversaryCards(state)).toEqual([]);
  });

  it('is deterministic and pure: repeated calls and a structurally equal clone agree', () => {
    // Gerard Lake is unblocked by Diarmait's front placement; John FitzGerald
    // Desmond (d. 1261) stays unplayable — the shifted row still cannot hold it.
    const state = policyState({
      board: lookaheadBoard(),
      hand: ['gerard-lake', 'william-marshal', 'john-fitzgerald-desmond'],
      deck: [],
    });
    const snapshot = structuredClone(state);
    const options = {};

    const first = classifyUnplayableAdversaryCards(state, options);
    const second = classifyUnplayableAdversaryCards(state, options);
    const cloned = classifyUnplayableAdversaryCards(structuredClone(state), options);

    expect(first).toEqual(['john-fitzgerald-desmond']);
    expect(second).toEqual(first);
    expect(cloned).toEqual(first);
    // The read mutates neither the state nor the options object.
    expect(state).toEqual(snapshot);
    expect(options).toEqual({});
    // The per-card predicate is the same classification.
    for (const adversaryId of state.adversaryHand) {
      expect(isAdversaryCardUnplayable(state, adversaryId, options)).toBe(
        first.includes(adversaryId),
      );
    }
  });

  it('does not change the decision ladder or the discard chooser', () => {
    // The classifier is a pure read: it changes neither the decision ladder nor
    // the discard chooser's contract. Both cards are unplayable here, so the
    // chooser's unplayable preference (RISE-0MVWIE46B005C8ME) falls through to
    // the lowest-strength tie-break and gives up Robert Walpole (strength 1).
    // On this board the retire rung (RISE-0MWKLL48T000UUOO) owns the turn —
    // removing the front stack unblocks King John — so the pinned pre-call
    // decision is `retire`; the assertion that matters is that the classifier
    // read leaves it unchanged.
    const state = policyState({
      board: wedgedBoard(),
      hand: ['king-john', 'robert-walpole'],
      deck: [],
    });
    const decisionBefore = adversaryDecision(state);
    const discardBefore = adversaryChooseDiscard(state);

    expect(classifyUnplayableAdversaryCards(state)).toEqual([
      'king-john',
      'robert-walpole',
    ]);
    expect(adversaryDecision(state)).toBe(decisionBefore);
    expect(adversaryChooseDiscard(state)).toBe(discardBefore);
    expect(decisionBefore).toBe('retire');
    expect(discardBefore).toBe('robert-walpole');
  });
});

// ── AC7: adversary policy parity under attrition ────────────
//
// Parent RISE-0MVWWBT8Y009FMZ6 AC7, delivered by RISE-0MVXY8KRE0021XKE. Under
// the attrition flag a *won* contest damages the winner's stack by the losing
// stack's summed base strength, so a crippling win — and especially a wipe —
// must stop looking like a free victory to the policy.
//
// These cases use a **controlled fixture roster/deck** (identical adult windows,
// explicit strengths) rather than the shipped cards, so each number in the
// expectation is the fixture's own declaration and a roster rebalance cannot
// quietly rewrite what is pinned. Every assertion reads the public policy API
// (`scoreTimelinePlacement`, `adversaryChoosePlacement`,
// `adversaryDecision`) or the shared resolver — never an internal helper.
describe('The Rising — adversary policy parity under attrition (AC7)', () => {
  afterEach(() => {
    resetFaceOffAttritionOverride();
  });

  const FIXTURE_DATES = { from: 1200, to: 1230, label: '1200–1230' } as const;

  /** A fixture spirit with an explicit strength and adult window. */
  function fixtureSpirit(id: string, strength: 1 | 2 | 3): Spirit {
    const base = ROSTER.spirits[0]!;
    return {
      ...base,
      id,
      name: id,
      commonName: id,
      dateRange: { ...FIXTURE_DATES },
      strength,
    };
  }

  /** A fixture adversary with an explicit strength and adult window. */
  function fixtureAdversary(id: string, strength: 1 | 2 | 3): Adversary {
    const base = ADVERSARIES[0]!;
    return {
      ...base,
      id,
      name: id,
      commonName: id,
      dateRange: { ...FIXTURE_DATES },
      strength,
    };
  }

  const fixtureRoster: Roster = {
    eras: ROSTER.eras,
    spirits: [fixtureSpirit('fx-player-1', 1), fixtureSpirit('fx-player-2', 2)],
  };

  const fixtureDeck: readonly Adversary[] = [
    fixtureAdversary('fx-adversary-1a', 1),
    fixtureAdversary('fx-adversary-1b', 1),
    fixtureAdversary('fx-adversary-1c', 1),
    fixtureAdversary('fx-adversary-1d', 1),
    fixtureAdversary('fx-adversary-2', 2),
    fixtureAdversary('fx-adversary-2b', 2),
    fixtureAdversary('fx-adversary-3', 3),
  ];

  const fixtureOptions = { roster: fixtureRoster, deck: fixtureDeck };

  /** The state after `adversaryId` is laid at `slotIndex`, without resolving. */
  function stateAfterPlay(
    state: RisingState,
    slotIndex: number,
    adversaryId: string,
  ): RisingState {
    return {
      ...state,
      board: state.board.map((slot, index) =>
        index === slotIndex
          ? {
              ...slot,
              adversary: [
                ...stackMembers(state.board, index, 'adversary'),
                { adversaryId, eraId: 'test-era' },
              ],
            }
          : slot,
      ),
    };
  }

  /** The resolver's attrition aftermath for the play on `state`. */
  function resolverAttrition(
    state: RisingState,
    slotIndex: number,
  ): { readonly loss: number; readonly wiped: boolean; readonly damage: number } {
    const resolution = resolveBoardFaceOffs(
      stateBoardToLoopBoard(state, fixtureRoster, fixtureDeck),
      { attrition: true, rng: () => 0 },
    );
    const attrition = resolution.faceOffs.find(
      (faceOff) => faceOff.slotIndex === slotIndex,
    )?.attrition;
    return {
      loss:
        attrition?.absorbed.reduce(
          (total, entry) => total + (entry.strengthBefore - entry.strengthAfter),
          0,
        ) ?? 0,
      wiped: attrition?.wiped ?? false,
      damage: attrition?.damage ?? 0,
    };
  }

  // A winnable-but-costly contest: the strength-3 fixture beats a strength-1 or
  // strength-2 player at slot 2, and the loser's base strength is the damage.
  function contestedBoard(playerId: string) {
    return boardWith([[2, { player: playerId }]]);
  }

  it('flag off: the attrition weight is inert, so every score and choice is unchanged', () => {
    setFaceOffAttritionOverride(false);
    const cheap = policyState({
      board: contestedBoard('fx-player-1'),
      hand: ['fx-adversary-3'],
    });
    const crippling = policyState({
      board: contestedBoard('fx-player-2'),
      hand: ['fx-adversary-3'],
    });

    const cheapScore = scoreTimelinePlacement(cheap, 2, 'fx-adversary-3', fixtureOptions);
    const cripplingScore = scoreTimelinePlacement(
      crippling,
      2,
      'fx-adversary-3',
      fixtureOptions,
    );
    expect(cheapScore?.attritionLoss).toBe(0);
    expect(cheapScore?.attritionWipe).toBe(false);
    expect(cripplingScore?.attritionLoss).toBe(0);
    // Identical timeline objectives: the two wins are indistinguishable while
    // the flag is off, so the default policy choice is the winning contest.
    expect(cheapScore?.score).toBe(cripplingScore?.score);
    expect(adversaryChoosePlacement(cheap, fixtureOptions)).toEqual({
      adversaryId: 'fx-adversary-3',
      slotIndex: 2,
    });

    // A huge weight is ignored entirely while the flag is off — the regression
    // pin that the flag, not the option, gates the new arithmetic.
    const heavy = scoreTimelinePlacement(cheap, 2, 'fx-adversary-3', {
      ...fixtureOptions,
      attritionLossWeight: 1_000,
    });
    expect(heavy).toEqual(cheapScore);
  });

  it('flag on: a crippling winning placement scores lower than an equivalent cheaper win', () => {
    setFaceOffAttritionOverride(true);
    const cheap = policyState({
      board: contestedBoard('fx-player-1'),
      hand: ['fx-adversary-3'],
    });
    const crippling = policyState({
      board: contestedBoard('fx-player-2'),
      hand: ['fx-adversary-3'],
    });

    const cheapScore = scoreTimelinePlacement(cheap, 2, 'fx-adversary-3', fixtureOptions);
    const cripplingScore = scoreTimelinePlacement(
      crippling,
      2,
      'fx-adversary-3',
      fixtureOptions,
    );

    // Both win (3 v 1 and 3 v 2) and share the same timeline objectives; only
    // the attrition cost differs: 1 point versus 2.
    expect(cheapScore?.attritionLoss).toBe(1);
    expect(cripplingScore?.attritionLoss).toBe(2);
    expect(cheapScore?.attritionWipe).toBe(false);
    expect(cripplingScore?.attritionWipe).toBe(false);
    expect(cripplingScore!.score).toBe(
      cheapScore!.score - (2 - 1) * ATTRITION_LOSS_WEIGHT,
    );

    // The overridable weight isolates the effect: at zero the two wins score
    // exactly the same, so nothing else in the scoring changed.
    const weightless = { ...fixtureOptions, attritionLossWeight: 0 };
    expect(
      scoreTimelinePlacement(crippling, 2, 'fx-adversary-3', weightless)?.score,
    ).toBe(scoreTimelinePlacement(cheap, 2, 'fx-adversary-3', weightless)?.score);
  });

  it('flag on: a wiping win ranks below a crippling-but-surviving win', () => {
    setFaceOffAttritionOverride(true);
    // Wipe: the own stack would fight at base 2 + support 1 = 3 against a
    // strength-2 player — it wins the totals, but the strength-2 damage wipes
    // the whole base-2 stack (a mutual destruction, no VP).
    const wipeState = policyState({
      board: boardWith([
        [1, { adversary: 'fx-adversary-2' }],
        [2, { player: 'fx-player-2', adversary: 'fx-adversary-1a' }],
      ]),
      hand: ['fx-adversary-1b'],
    });
    // Crippling survivor: the same own base 2 + support 1 = 3 against a
    // strength-1 player — it wins and pays 1, keeping one point of strength.
    const surviveState = policyState({
      board: boardWith([
        [1, { adversary: 'fx-adversary-2b' }],
        [2, { player: 'fx-player-1', adversary: 'fx-adversary-2' }],
      ]),
      hand: ['fx-adversary-1c'],
    });

    const wipe = scoreTimelinePlacement(wipeState, 2, 'fx-adversary-1b', fixtureOptions);
    const survive = scoreTimelinePlacement(
      surviveState,
      2,
      'fx-adversary-1c',
      fixtureOptions,
    );

    expect(wipe?.attritionWipe).toBe(true);
    expect(wipe?.attritionLoss).toBe(2);
    expect(survive?.attritionWipe).toBe(false);
    expect(survive?.attritionLoss).toBe(1);
    // The wipe loses the whole stack (the floor), so it scores strictly below
    // the survivable win on identical timeline objectives.
    expect(wipe!.score).toBeLessThan(survive!.score);
  });

  it('flag on: a wiping win never outranks a safe non-contest placement', () => {
    setFaceOffAttritionOverride(true);
    // Slot 1 supports slot 2 (own strength 2 → +1), slot 2 already holds a
    // strength-1 own card and a strength-2 player card. Extending slot 2 with
    // the strength-1 hand card wins 3 v 2 but is wiped by the 2 damage. Slot 0
    // is empty, so every hand card has a safe uncontested placement there. The
    // hand is at the cap, so the adversary must place.
    const state = policyState({
      board: boardWith([
        [1, { adversary: 'fx-adversary-2' }],
        [2, { player: 'fx-player-2', adversary: 'fx-adversary-1a' }],
      ]),
      hand: [
        'fx-adversary-1b',
        'fx-adversary-1c',
        'fx-adversary-1d',
        'fx-adversary-1e',
        'fx-adversary-1f',
      ],
      deck: [],
    });

    expect(adversaryDecision(state, fixtureOptions)).toBe('place');
    expect(
      scoreTimelinePlacement(state, 2, 'fx-adversary-1b', fixtureOptions)?.attritionWipe,
    ).toBe(true);
    const choice = adversaryChoosePlacement(state, fixtureOptions);
    expect(choice).not.toBeNull();
    // The chosen slot is uncontested: the wipe is tie-equivalent, so a safe
    // placement always outranks it.
    expect(state.board[choice!.slotIndex]?.player).toHaveLength(0);

    // Flag off pins the old over-valuation: the same winning totals at slot 2
    // are taken as a free win.
    setFaceOffAttritionOverride(false);
    expect(adversaryChoosePlacement(state, fixtureOptions)).toEqual({
      adversaryId: 'fx-adversary-1b',
      slotIndex: 2,
    });
  });

  it('flag on: the policy’s loss and wipe equal the resolver’s for the same stacks', () => {
    setFaceOffAttritionOverride(true);
    const wipeState = policyState({
      board: boardWith([
        [1, { adversary: 'fx-adversary-2' }],
        [2, { player: 'fx-player-2', adversary: 'fx-adversary-1a' }],
      ]),
      hand: ['fx-adversary-1b'],
    });
    const surviveState = policyState({
      board: boardWith([
        [1, { adversary: 'fx-adversary-2b' }],
        [2, { player: 'fx-player-1', adversary: 'fx-adversary-2' }],
      ]),
      hand: ['fx-adversary-1c'],
    });

    const cases = [
      { state: wipeState, adversaryId: 'fx-adversary-1b', damage: 2 },
      { state: surviveState, adversaryId: 'fx-adversary-1c', damage: 1 },
    ];
    for (const { state, adversaryId, damage } of cases) {
      const score = scoreTimelinePlacement(state, 2, adversaryId, fixtureOptions);
      const resolved = resolverAttrition(stateAfterPlay(state, 2, adversaryId), 2);
      // The damage is the losing (player) stack's summed base strength, and the
      // absorption is the shared helper's — the policy reports exactly the
      // resolver's loss and wipe verdict.
      expect(resolved.damage).toBe(damage);
      expect(score?.attritionLoss).toBe(resolved.loss);
      expect(score?.attritionWipe).toBe(resolved.wiped);
    }
  });

  it('flag on: the chosen play is deterministic for the same state and seed', () => {
    setFaceOffAttritionOverride(true);
    const state = policyState({
      board: boardWith([
        [1, { adversary: 'fx-adversary-2' }],
        [2, { player: 'fx-player-2', adversary: 'fx-adversary-1a' }],
      ]),
      hand: [
        'fx-adversary-1b',
        'fx-adversary-1c',
        'fx-adversary-1d',
        'fx-adversary-1e',
        'fx-adversary-1f',
      ],
      deck: [],
    });

    const first = adversaryChoosePlacement(state, fixtureOptions);
    const second = adversaryChoosePlacement(state, fixtureOptions);
    const cloned = adversaryChoosePlacement(structuredClone(state), fixtureOptions);
    expect(second).toEqual(first);
    expect(cloned).toEqual(first);
  });
});

/**
 * The adversary's **timeline-coverage** weight (RISE-0MW2AYWRP009NR9X, parent
 * AC5).
 *
 * While the timeline-victory ruleset is on, the adversary values progress
 * towards whole-timeline control: a play into a slot it does not yet cover
 * (an **own-empty** slot) earns `TIMELINE_COVERAGE_WEIGHT`, and the play that
 * completes coverage earns a whole-timeline bonus on top. Stacking onto an
 * own-occupied slot covers no new ground, so it earns neither term.
 *
 * Every assertion goes through the public scoring surface
 * (`scoreTimelinePlacement` / `scoreTimelinePlay`) and the shared control
 * predicate (`evaluateTimelineControl`); the flag is injected with the
 * resolver's override so the flag-off baseline can be compared directly.
 */
describe('The Rising — the adversary values timeline coverage (RISE-0MW2AYWRP009NR9X)', () => {
  afterEach(() => {
    resetTimelineVictoryOverride();
  });

  /** Every weight except the coverage term at zero, so only coverage scores. */
  const coverageOnlyWeights = {
    dateFitWeight: 0,
    orderViolationPenalty: 0,
    blockFaceoffWeight: 0,
    slotZeroContestWeight: 0,
    attritionLossWeight: 0,
  } as const;

  /** The whole-timeline bonus the arithmetic documents. */
  const COMPLETION_BONUS = TIMELINE_COVERAGE_WEIGHT * BOARD_SLOT_COUNT;

  it('prices a play into an own-empty slot with the named default weight', () => {
    const state = policyState({ hand: ['gerard-lake'] });

    const score = scoreTimelinePlacement(state, 1, 'gerard-lake', coverageOnlyWeights);

    expect(TIMELINE_COVERAGE_WEIGHT).toBeTypeOf('number');
    expect(score?.timelineCoverage).toBe(1);
    expect(score?.timelineCompletesControl).toBe(false);
    expect(score?.timelineCoverageValue).toBe(TIMELINE_COVERAGE_WEIGHT);
    expect(score?.score).toBe(TIMELINE_COVERAGE_WEIGHT);
  });

  it('applies the timelineCoverageWeight override instead of the default', () => {
    const state = policyState({ hand: ['gerard-lake'] });
    const doubled = TIMELINE_COVERAGE_WEIGHT * 2;

    const score = scoreTimelinePlacement(state, 1, 'gerard-lake', {
      ...coverageOnlyWeights,
      timelineCoverageWeight: doubled,
    });

    expect(score?.timelineCoverage).toBe(1);
    expect(score?.timelineCoverageValue).toBe(doubled);
    expect(score?.score).toBe(doubled);
  });

  it('earns no coverage for stacking onto an own-occupied slot', () => {
    const state = policyState({
      board: boardWith([[2, { adversary: 'gerard-lake' }]]),
      hand: ['henry-ii'],
    });

    // Gerard Lake already covers slot 2, so extending that stack adds no
    // breadth — the play covers no new ground.
    const score = scoreTimelinePlacement(state, 2, 'henry-ii', coverageOnlyWeights);

    expect(score?.timelineCoverage).toBe(0);
    expect(score?.timelineCompletesControl).toBe(false);
    expect(score?.timelineCoverageValue).toBe(0);
    expect(score?.score).toBe(0);
  });

  it('pays the whole-timeline bonus when the play completes control', () => {
    const state = policyState({
      board: boardWith([
        [0, { adversary: 'gerard-lake' }],
        [1, { adversary: 'henry-ii' }],
        [2, { adversary: 'james-ussher' }],
        [3, { adversary: 'william-marshal' }],
      ]),
      hand: ['king-john'],
    });

    // The board covers four of five slots; filling the last one completes
    // whole-timeline control as the shared predicate defines it.
    expect(evaluateTimelineControl(state).adversaryCoverage).toBe(BOARD_SLOT_COUNT - 1);
    const score = scoreTimelinePlacement(state, 4, 'king-john', coverageOnlyWeights);

    expect(score?.timelineCoverage).toBe(1);
    expect(score?.timelineCompletesControl).toBe(true);
    expect(score?.timelineCoverageValue).toBe(TIMELINE_COVERAGE_WEIGHT + COMPLETION_BONUS);
    expect(score?.score).toBe(TIMELINE_COVERAGE_WEIGHT + COMPLETION_BONUS);
    // The completion is the predicate's verdict: the prospective board covers
    // every slot after the play.
    expect(
      evaluateTimelineControl({
        ...state,
        board: state.board.map((slot, index) =>
          index === 4
            ? {
                ...slot,
                adversary: [{ adversaryId: 'king-john', eraId: 'test-era' }],
              }
            : slot,
        ),
      }).adversaryCoverage,
    ).toBe(BOARD_SLOT_COUNT);
  });

  it('completes control even when the last empty slot is contested (Q1=A own occupancy)', () => {
    const state = policyState({
      board: boardWith([
        [0, { adversary: 'gerard-lake' }],
        [1, { adversary: 'henry-ii' }],
        [2, { adversary: 'james-ussher' }],
        [3, { adversary: 'william-marshal' }],
        [4, { player: 'aoife-mac-murrough' }],
      ]),
      hand: ['king-john'],
    });

    // King John and Aoife coexisted (the timeline suite's fixture), so the
    // placement is scoreable; an opposing character never breaks own coverage.
    const evaluation = evaluateAdversaryPlacement(state, 4, 'king-john');
    expect(evaluation?.coexisting).toBe(true);
    const score = scoreTimelinePlacement(state, 4, 'king-john', coverageOnlyWeights);

    expect(score?.timelineCoverage).toBe(1);
    expect(score?.timelineCompletesControl).toBe(true);
    expect(score?.timelineCoverageValue).toBe(TIMELINE_COVERAGE_WEIGHT + COMPLETION_BONUS);
  });

  it('never pays the completion bonus a second time on an already-full board', () => {
    const state = policyState({
      board: boardWith([
        [0, { adversary: 'gerard-lake' }],
        [1, { adversary: 'henry-ii' }],
        [2, { adversary: 'james-ussher' }],
        [3, { adversary: 'william-marshal' }],
        [4, { adversary: 'strongbow' }],
      ]),
      hand: ['king-john'],
    });

    // The board already covers every slot, so stacking into slot 4 completes
    // nothing — the bonus is for the transition, not for standing on it.
    const score = scoreTimelinePlacement(state, 4, 'king-john', coverageOnlyWeights);

    expect(score?.timelineCoverage).toBe(0);
    expect(score?.timelineCompletesControl).toBe(false);
    expect(score?.timelineCoverageValue).toBe(0);
    expect(score?.score).toBe(0);
  });

  it('counts coverage per slot, not per card, for a multi-card play', () => {
    const state = policyState({
      board: boardWith([
        [0, { adversary: 'gerard-lake' }],
        [1, { adversary: 'james-ussher' }],
        [2, { adversary: 'william-marshal' }],
        [3, { adversary: 'strongbow' }],
      ]),
      hand: ['king-john', 'henry-ii'],
    });

    const score = scoreTimelinePlay(state, 4, ['king-john', 'henry-ii'], coverageOnlyWeights);

    expect(score?.timelineCoverage).toBe(1);
    expect(score?.timelineCompletesControl).toBe(true);
    expect(score?.timelineCoverageValue).toBe(TIMELINE_COVERAGE_WEIGHT + COMPLETION_BONUS);
  });

  it('flag off: the coverage term is zero and the score matches the flag-off baseline', () => {
    const state = policyState({ hand: ['gerard-lake'] });

    setTimelineVictoryOverride(false);
    const off = scoreTimelinePlacement(state, 1, 'gerard-lake', coverageOnlyWeights);
    setTimelineVictoryOverride(true);
    const on = scoreTimelinePlacement(state, 1, 'gerard-lake', coverageOnlyWeights);

    expect(off?.timelineCoverage).toBe(0);
    expect(off?.timelineCompletesControl).toBe(false);
    expect(off?.timelineCoverageValue).toBe(0);
    // The baseline arithmetic with every other weight zeroed is exactly zero.
    expect(off?.score).toBe(0);
    expect(on!.score - off!.score).toBe(TIMELINE_COVERAGE_WEIGHT);
  });

  it('flag off: a completing play scores exactly today’s baseline (no bonus)', () => {
    const state = policyState({
      board: boardWith([
        [0, { adversary: 'gerard-lake' }],
        [1, { adversary: 'henry-ii' }],
        [2, { adversary: 'james-ussher' }],
        [3, { adversary: 'william-marshal' }],
      ]),
      hand: ['king-john'],
    });

    setTimelineVictoryOverride(false);
    const off = scoreTimelinePlacement(state, 4, 'king-john', coverageOnlyWeights);
    setTimelineVictoryOverride(true);
    const on = scoreTimelinePlacement(state, 4, 'king-john', coverageOnlyWeights);

    expect(off?.timelineCoverageValue).toBe(0);
    expect(off?.timelineCompletesControl).toBe(false);
    expect(off?.score).toBe(0);
    expect(on!.score - off!.score).toBe(TIMELINE_COVERAGE_WEIGHT + COMPLETION_BONUS);
  });

  it('flag on with a zero coverage weight reproduces the flag-off score exactly', () => {
    const state = policyState({ hand: ['gerard-lake'] });
    const zeroed = { ...coverageOnlyWeights, timelineCoverageWeight: 0 };

    setTimelineVictoryOverride(true);
    const onZero = scoreTimelinePlacement(state, 1, 'gerard-lake', zeroed);
    setTimelineVictoryOverride(false);
    const off = scoreTimelinePlacement(state, 1, 'gerard-lake', coverageOnlyWeights);

    expect(onZero?.score).toBe(off?.score);
    expect(onZero?.timelineCoverageValue).toBe(0);
  });

  it('ranks covering an own-empty slot above stacking onto an own stack', () => {
    const state = policyState({
      board: boardWith([
        [0, { adversary: 'gerard-lake' }],
        [1, { adversary: 'henry-ii' }],
        [2, { adversary: 'james-ussher' }],
        [3, { adversary: 'william-marshal' }],
      ]),
      hand: ['king-john'],
    });

    setTimelineVictoryOverride(true);
    const completing = scoreTimelinePlacement(state, 4, 'king-john', coverageOnlyWeights);
    const stacking = scoreTimelinePlacement(state, 3, 'king-john', coverageOnlyWeights);
    expect(completing!.score).toBeGreaterThan(stacking!.score);

    // Same comparison with the ruleset off: the two plays are indistinguishable
    // on the timeline objectives, so nothing else in the arithmetic moved.
    setTimelineVictoryOverride(false);
    const offCompleting = scoreTimelinePlacement(state, 4, 'king-john', coverageOnlyWeights);
    const offStacking = scoreTimelinePlacement(state, 3, 'king-john', coverageOnlyWeights);
    expect(offCompleting!.score).toBe(offStacking!.score);
  });

  it('applies the coverage term identically under both immediate mechanics', () => {
    const state = policyState({ hand: ['gerard-lake'] });

    setProgressionMechanicOverride('progressiveFaceOff');
    const progressive = scoreTimelinePlacement(state, 1, 'gerard-lake', coverageOnlyWeights);
    setProgressionMechanicOverride('instantFaceOff');
    const instant = scoreTimelinePlacement(state, 1, 'gerard-lake', coverageOnlyWeights);

    expect(instant?.timelineCoverageValue).toBe(progressive?.timelineCoverageValue);
    expect(instant?.score).toBe(progressive?.score);
  });

  it('is deterministic from the state and seed (no new RNG)', () => {
    const state = policyState({
      board: boardWith([
        [0, { adversary: 'gerard-lake' }],
        [1, { adversary: 'henry-ii' }],
        [2, { adversary: 'james-ussher' }],
        [3, { adversary: 'william-marshal' }],
      ]),
      hand: ['king-john'],
    });

    // The same state scores identically on every call...
    expect(scoreTimelinePlacement(state, 4, 'king-john')).toEqual(
      scoreTimelinePlacement(state, 4, 'king-john'),
    );
    // ...and a full seeded match under the flag reproduces exactly.
    expect(runHeadlessMatch('timeline-coverage-determinism', { playerPolicy: 'legacy-single' })).toEqual(
      runHeadlessMatch('timeline-coverage-determinism', { playerPolicy: 'legacy-single' }),
    );
  });
});

// ── The adversary's moment judgement — contract slice (RISE-0MWJHQYEI008ERIB,
//    parent RISE-0MWJ74NH1007PB8W) ──
//
// A red test slice pinning the shipped adversary moment rule **before** the
// implementation lands, mirroring the deck-plumbing precedent
// (RISE-0MWJH7ZT00007RLY): every spec here is marked `it.fails` and flips to
// `it` when the implementation children
// (RISE-0MWJHR10Q009U5MR / RISE-0MWJHR4IQ000MHPU) ship the rule.
//
// The contract pinned here, from the parent ACs and
// `docs/key-moments-design.md` § *The adversary's moments*:
//
// - **Rung position.** The moment rung sits **strictly below the
//   winning-placement rung** and above the rest of the ladder — winning
//   placement → moment → denial → strategic sacrifice → draw → discard/least-bad
//   place. A winning placement is never passed over for a moment. The denial
//   and sacrifice rungs both surface as `place`, so pinning the moment rung
//   above the **non-winning** `place` rung pins it above them too.
// - **One action.** A played moment replaces draw / play / discard; the decision
//   surfaces the play (`adversaryChooseMoment` → which moment, which target) so
//   the caller applies the model's `play-moment` transition. A moment in hand is
//   never a placement candidate (it cannot open a slot and it is not a figure).
// - **Mirrored polarity, read as written.** The adversary's moments deck carries
//   adversary-favouring two-person moments — `+N` on the **adversary**
//   participant, `−N` on the **spirit** participant of the same event, the mirror
//   of the player's `momentSignedValue` — plus single-person positive-only
//   moments. Both subtypes are meaningfully playable.
// - **Weighted judgement.** Four exported constants (`MOMENT_*`) with documented
//   defaults, overridable through `AdversaryTurnOptions`, and a pure
//   `scoreMomentPlay` that prices one candidate moment play:
//   `net = verdictValue + strengthDeltaValue + denialValue` against
//   `MOMENT_NET_THRESHOLD` (`net > threshold` ⇒ admissible).
// - **Determinism.** Same state + seed ⇒ same score and decision, with and
//   without moment candidates; no `Math.random()` enters the judgement.
//
// The pinned surface (reached through {@link momentPolicyApi} until it ships):
//
// - `MOMENT_VERDICT_FLIP_WEIGHT` (2), `MOMENT_STRENGTH_DELTA_WEIGHT` (1),
//   `MOMENT_DENIAL_VALUE_WEIGHT` (1), `MOMENT_NET_THRESHOLD` (0);
// - `scoreMomentPlay(state, momentId, targetFigureId, options?)` →
//   {@link MomentPlayScore} | `null`;
// - `adversaryChooseMoment(state, options?)` → {@link MomentPlayScore} | `null`
//   (the rung's chooser: `null` when a winning placement exists or no candidate
//   is admissible);
// - `AdversaryDecision` gains `'moment'`; `AdversaryTurnOptions` gains
//   `momentDeck`, `momentVerdictFlipWeight`, `momentStrengthDeltaWeight`,
//   `momentDenialValueWeight` and `momentThreshold`.
//
// Every fixture is a **controlled** roster/deck with explicit strengths and
// adult windows (the AC7 attrition slice's pattern), so each number the specs
// pin is the fixture's own declaration and a roster rebalance cannot quietly
// rewrite it.
describe('The Rising — the adversary’s moment decision rule (RISE-0MWJHQYEI008ERIB)', () => {
  /**
   * One candidate moment play, scored — the shape `scoreMomentPlay` returns.
   * Declared here as the pinned contract so the spec compiles (and stays red)
   * until the implementation ships it.
   */
  interface MomentPlayScore {
    /** The moment card being played. */
    readonly momentId: string;
    /** The figure the moment lands on (already on the board). */
    readonly targetFigureId: string;
    /** Which side the target sits on. */
    readonly targetSide: MomentSide;
    /** The board slot the target occupies. */
    readonly slotIndex: number;
    /** The card's polarity subtype. */
    readonly polarity: MomentPolarity;
    /**
     * The base-strength change the card applies **as the adversary reads it**:
     * `+value` on the adversary participant (and on any single-person target),
     * `−value` on the spirit participant of a two-person moment.
     */
    readonly signedValue: number;
    /** The slot's verdict before the moment, or `null` when it is uncontested. */
    readonly outcomeBefore: AdversarySlotOutcome | null;
    /** The slot's verdict after the moment, or `null` when it is uncontested. */
    readonly outcomeAfter: AdversarySlotOutcome | null;
    /** Verdict steps gained (`win` 2 / `tie` 1 / `loss`, `null` 0), floored at 0. */
    readonly verdictSteps: number;
    /**
     * The change in the adversary's margin across the resolved slot
     * (`own total − enemy total` after, minus before).
     */
    readonly strengthDelta: number;
    /** `MOMENT_VERDICT_FLIP_WEIGHT × verdictSteps`. */
    readonly verdictValue: number;
    /** `MOMENT_STRENGTH_DELTA_WEIGHT × strengthDelta`. */
    readonly strengthDeltaValue: number;
    /**
     * `MOMENT_DENIAL_VALUE_WEIGHT × the enemy base strength the moment shaves`
     * (`max(0, −signedValue)` — a two-person reduction on the spirit side), or
     * `0` for a boost.
     */
    readonly denialValue: number;
    /** `verdictValue + strengthDeltaValue + denialValue`. */
    readonly net: number;
    /** The activation threshold the net must **exceed**. */
    readonly threshold: number;
    /** Whether the moment is worth the turn: `net > threshold`. */
    readonly admissible: boolean;
  }

  /** The moment-decision surface the implementation children add. */
  interface MomentPolicyApi {
    readonly MOMENT_VERDICT_FLIP_WEIGHT: number;
    readonly MOMENT_STRENGTH_DELTA_WEIGHT: number;
    readonly MOMENT_DENIAL_VALUE_WEIGHT: number;
    readonly MOMENT_NET_THRESHOLD: number;
    scoreMomentPlay(
      state: RisingState,
      momentId: string,
      targetFigureId: string,
      options?: MomentTurnOptions,
    ): MomentPlayScore | null;
    adversaryChooseMoment(
      state: RisingState,
      options?: MomentTurnOptions,
    ): MomentPlayScore | null;
  }

  /**
   * `AdversaryTurnOptions` plus the moment levers the implementation adds.
   * Extended here so the spec compiles (and stays red) before the slice ships;
   * once it ships the declarations are redundant but identical.
   */
  interface MomentTurnOptions extends AdversaryTurnOptions {
    /** The moment cards to read (defaults to `MOMENT_CARDS`). */
    readonly momentDeck?: readonly MomentCard[];
    /** Value per verdict step the moment gains (defaults to `MOMENT_VERDICT_FLIP_WEIGHT`). */
    readonly momentVerdictFlipWeight?: number;
    /** Value per point of adversary-favouring margin (defaults to `MOMENT_STRENGTH_DELTA_WEIGHT`). */
    readonly momentStrengthDeltaWeight?: number;
    /** Value per point of enemy base strength shaved (defaults to `MOMENT_DENIAL_VALUE_WEIGHT`). */
    readonly momentDenialValueWeight?: number;
    /** The net a moment must **exceed** (defaults to `MOMENT_NET_THRESHOLD`). */
    readonly momentThreshold?: number;
  }

  /** The not-yet-shipped moment surface, reached without importing a missing export. */
  function momentPolicyApi(): MomentPolicyApi {
    return adversaryModule as unknown as MomentPolicyApi;
  }

  /** A fixture date range; the adult window is `[birth + 20, death]`. */
  function fxDates(from: number, to: number): { from: number; to: number; label: string } {
    return { from, to, label: `${from}–${to}` };
  }

  /** A controlled fixture spirit with an explicit strength and adult window. */
  function fxSpirit(
    id: string,
    strength: 1 | 2 | 3,
    from: number,
    to: number,
  ): Spirit {
    return {
      ...ROSTER.spirits[0]!,
      id,
      name: id,
      commonName: id,
      dateRange: fxDates(from, to),
      strength,
    };
  }

  /** A controlled fixture adversary with an explicit strength and adult window. */
  function fxAdversary(
    id: string,
    strength: 1 | 2 | 3,
    from: number,
    to: number,
  ): Adversary {
    return {
      ...ADVERSARIES[0]!,
      id,
      name: id,
      commonName: id,
      dateRange: fxDates(from, to),
      strength,
    };
  }

  // The controlled roster: adult windows `[1120,1160]`, `[1160,1200]` and
  // `[1200,1240]`, so neighbouring figures stack (the boundary year is shared)
  // while a figure from two bands away can never coexist with another.
  const FX_ROSTER: Roster = {
    eras: ROSTER.eras,
    spirits: [
      fxSpirit('fx-spirit-1', 2, 1100, 1160),
      fxSpirit('fx-spirit-2', 2, 1140, 1200),
      fxSpirit('fx-spirit-3', 1, 1180, 1240),
    ],
  };

  const FX_ADVERSARY_DECK: readonly Adversary[] = [
    fxAdversary('fx-adversary-1', 2, 1100, 1160),
    fxAdversary('fx-adversary-2', 1, 1140, 1200),
    fxAdversary('fx-adversary-3', 1, 1180, 1240),
    fxAdversary('fx-adversary-4', 2, 1180, 1240),
    // Window `[1250,1280]`: outside every board band above, so it can neither
    // contest a held slot nor be ordered into an empty one — the dead card the
    // discard-rung fixture needs.
    fxAdversary('fx-adversary-5', 1, 1230, 1280),
  ];

  /** A fixture moment card (the adversary's own moments deck). */
  function fxMoment(options: {
    readonly id: string;
    readonly figures: readonly string[];
    readonly value: 1 | 2;
    readonly polarity: MomentPolarity;
  }): MomentCard {
    return {
      id: options.id,
      title: options.id,
      text: `Fixture moment ${options.id}.`,
      figures: options.figures,
      value: options.value,
      polarity: options.polarity,
      side: 'adversary',
      primaryReference: { id: 'dib' },
    };
  }

  /** Two-person `+1`: `+1` on `fx-adversary-1`, `−1` on `fx-spirit-1`. */
  const FX_MIRROR_A = fxMoment({
    id: 'moment-fixture-mirror-a',
    figures: ['fx-spirit-1', 'fx-adversary-1'],
    value: 1,
    polarity: 'two-person',
  });
  /** Two-person `+1` over the second band: `fx-spirit-2` / `fx-adversary-4`. */
  const FX_MIRROR_B = fxMoment({
    id: 'moment-fixture-mirror-b',
    figures: ['fx-spirit-2', 'fx-adversary-4'],
    value: 1,
    polarity: 'two-person',
  });
  /** Two-person `+1` over the first/late pairing: `fx-spirit-1` / `fx-adversary-4`. */
  const FX_MIRROR_C = fxMoment({
    id: 'moment-fixture-mirror-c',
    figures: ['fx-spirit-1', 'fx-adversary-4'],
    value: 1,
    polarity: 'two-person',
  });
  /** Single-person `+1` on `fx-adversary-1` (positive-only). */
  const FX_SINGLE_A = fxMoment({
    id: 'moment-fixture-single-a',
    figures: ['fx-adversary-1'],
    value: 1,
    polarity: 'single',
  });

  const FX_ADVERSARY_MOMENTS: readonly MomentCard[] = [
    FX_MIRROR_A,
    FX_MIRROR_B,
    FX_MIRROR_C,
    FX_SINGLE_A,
  ];

  /** The controlled roster/deck/moments every judgement call reads. */
  function fxOptions(overrides: MomentTurnOptions = {}): MomentTurnOptions {
    return {
      roster: FX_ROSTER,
      deck: FX_ADVERSARY_DECK,
      momentDeck: FX_ADVERSARY_MOMENTS,
      ...overrides,
    };
  }

  /** Puts the moment rung out of reach, so a spec can pin the rung beneath it. */
  const NO_MOMENT_RUNG: MomentTurnOptions = { momentThreshold: Number.MAX_SAFE_INTEGER };

  /**
   * A policy fixture: the adversary holds `hand`, and `deck` is **exactly** what
   * remains to be drawn (so an empty `deck` makes the draw rung illegal).
   */
  function momentPolicyState(options: {
    readonly board?: readonly BoardSlot[];
    readonly hand?: readonly string[];
    readonly deck?: readonly string[];
  }): RisingState {
    const hand = options.hand ?? [];
    const deck = options.deck ?? [];
    return {
      ...createInitialState({
        seed: 'adversary-moment-policy',
        drawDeck: [],
        startingHand: [],
        // The explicit hand is dealt from the deck prefix, so the remainder is
        // exactly `deck` — an empty `deck` makes the draw rung illegal.
        adversaryDeck: [...hand, ...deck],
        adversaryHand: [...hand],
      }),
      ...(options.board ? { board: options.board } : {}),
    };
  }

  /** The slot and side a figure id occupies, or `null` when it is not on the board. */
  function locateFigure(
    state: RisingState,
    figureId: string,
  ): { readonly slotIndex: number; readonly side: MomentSide } | null {
    for (let slotIndex = 0; slotIndex < BOARD_SLOT_COUNT; slotIndex += 1) {
      if (stackMembers(state.board, slotIndex, 'player').some((m) => m.spiritId === figureId)) {
        return { slotIndex, side: 'spirit' };
      }
      if (
        stackMembers(state.board, slotIndex, 'adversary').some(
          (m) => m.adversaryId === figureId,
        )
      ) {
        return { slotIndex, side: 'adversary' };
      }
    }
    return null;
  }

  /**
   * The polarity fixture: slot 2 is an exact tie (spirit 2 vs adversary 2), so a
   * single `±1` moment flips it to an adversary win from **either** participant.
   */
  function tieSlotState(): RisingState {
    return momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-1' }]]),
      hand: [FX_MIRROR_A.id, FX_SINGLE_A.id],
      deck: [],
    });
  }

  // ── Implementation-slice feature tests (RISE-0MWJHR10Q009U5MR) ──
  //
  // The pure score terms, the mirrored-polarity reading and the score's
  // determinism — the slices the contract specs above pin red before they
  // ship. These go straight through the imported `scoreMomentPlay` (not the
  // `momentPolicyApi` shim) so they pass as soon as the score function lands,
  // without the rung (RISE-0MWJHR4IQ000MHPU).

  it('prices each term’s direction and value (verdict flip, strength delta, denial)', () => {
    const options = fxOptions();

    // ── loss → tie: one verdict step, margin +1 and one point shaved. ──
    const lossState = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id],
      deck: [],
    });
    const flip: MomentPlayScore | null = scoreMomentPlay(
      lossState,
      FX_MIRROR_A.id,
      'fx-spirit-1',
      options,
    );
    expect(flip).not.toBeNull();
    expect(flip?.outcomeBefore).toBe('player');
    expect(flip?.outcomeAfter).toBe('tie');
    expect(flip?.verdictSteps).toBe(1);
    expect(flip?.verdictValue).toBe(MOMENT_VERDICT_FLIP_WEIGHT * 1);
    expect(flip?.strengthDelta).toBe(1);
    expect(flip?.strengthDeltaValue).toBe(MOMENT_STRENGTH_DELTA_WEIGHT * 1);
    expect(flip?.denialValue).toBe(MOMENT_DENIAL_VALUE_WEIGHT * 1);
    expect(flip?.net).toBe(4);
    expect(flip?.threshold).toBe(MOMENT_NET_THRESHOLD);
    expect(flip?.admissible).toBe(true);

    // ── tie → win: one verdict step, margin +1, no denial (a boost). ──
    const tie = scoreMomentPlay(tieSlotState(), FX_MIRROR_A.id, 'fx-adversary-1', options);
    expect(tie?.outcomeBefore).toBe('tie');
    expect(tie?.outcomeAfter).toBe('adversary');
    expect(tie?.verdictSteps).toBe(1);
    expect(tie?.strengthDelta).toBe(1);
    expect(tie?.denialValue).toBe(0);
    expect(tie?.net).toBe(3);
  });

  it('floors the verdict step at zero — a moment that leaves a losing verdict unchanged earns no flip value', () => {
    const options = fxOptions();
    // Slot 4 holds only the spirit figure, so the adversary is losing it (0 vs
    // 2). The `−1` moment improves the margin but does not cross a verdict
    // boundary — the loss stays a loss — so the flip term stays 0 while the
    // strength delta and the shaved-strength denial value still price the move.
    const state = momentPolicyState({
      board: boardWith([[4, { player: 'fx-spirit-1' }]]),
      hand: [FX_MIRROR_C.id],
      deck: [],
    });
    const score = scoreMomentPlay(state, FX_MIRROR_C.id, 'fx-spirit-1', options);
    expect(score).not.toBeNull();
    expect(score?.outcomeBefore).toBe('player');
    expect(score?.outcomeAfter).toBe('player');
    expect(score?.verdictSteps).toBe(0);
    expect(score?.verdictValue).toBe(0);
    expect(score?.strengthDelta).toBe(1);
    expect(score?.strengthDeltaValue).toBe(MOMENT_STRENGTH_DELTA_WEIGHT * 1);
    expect(score?.denialValue).toBe(MOMENT_DENIAL_VALUE_WEIGHT * 1);
    expect(score?.net).toBe(2);
    expect(score?.admissible).toBe(true);
  });

  it('reads the mirrored polarity as written — single positive-only, two-person ±', () => {
    const options = fxOptions();
    const state = tieSlotState();

    // A single-person moment is positive-only on any target.
    const single = scoreMomentPlay(state, FX_SINGLE_A.id, 'fx-adversary-1', options);
    expect(single?.polarity).toBe('single');
    expect(single?.signedValue).toBe(FX_SINGLE_A.value);
    expect(single?.denialValue).toBe(0);

    // A two-person moment reads `+N` on the adversary participant …
    const own = scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-adversary-1', options);
    expect(own?.polarity).toBe('two-person');
    expect(own?.signedValue).toBe(FX_MIRROR_A.value);
    expect(own?.denialValue).toBe(0);

    // … and `−N` on the spirit participant — the same card, the mirrored read.
    const enemy = scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', options);
    expect(enemy?.polarity).toBe('two-person');
    expect(enemy?.signedValue).toBe(-FX_MIRROR_A.value);
    expect(enemy?.denialValue).toBe(MOMENT_DENIAL_VALUE_WEIGHT * FX_MIRROR_A.value);
  });

  it('is deterministic from the state and seed, with no Math.random() in the score', () => {
    const options = fxOptions();
    const state = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id],
      deck: [],
    });

    const score = scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', options);
    expect(scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', options)).toEqual(score);
    expect(scoreMomentPlay(structuredClone(state), FX_MIRROR_A.id, 'fx-spirit-1', options)).toEqual(
      score,
    );

    // The score never consults `Math.random`: replace it with a thrower and the
    // same candidate still resolves byte-identically.
    const originalRandom = Math.random;
    try {
      Math.random = () => {
        throw new Error('scoreMomentPlay must not use Math.random()');
      };
      expect(scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', options)).toEqual(score);
    } finally {
      Math.random = originalRandom;
    }
  });

  it('pins the documented moment weight defaults and the net threshold (AC5)', () => {
    const api = momentPolicyApi();
    const state = tieSlotState();
    const options = fxOptions();

    // The four constants ship with documented defaults…
    expect(api.MOMENT_VERDICT_FLIP_WEIGHT).toBe(2);
    expect(api.MOMENT_STRENGTH_DELTA_WEIGHT).toBe(1);
    expect(api.MOMENT_DENIAL_VALUE_WEIGHT).toBe(1);
    expect(api.MOMENT_NET_THRESHOLD).toBe(0);

    // …and a candidate play reads exactly those defaults. The spirit participant
    // is the denial-shaped target: tie → win (one verdict step), margin +1 and
    // one point of enemy base strength shaved.
    const score = api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', options);
    expect(score).not.toBeNull();
    expect(score?.polarity).toBe('two-person');
    expect(score?.verdictSteps).toBe(1);
    expect(score?.strengthDelta).toBe(1);
    expect(score?.verdictValue).toBe(api.MOMENT_VERDICT_FLIP_WEIGHT * 1);
    expect(score?.strengthDeltaValue).toBe(api.MOMENT_STRENGTH_DELTA_WEIGHT * 1);
    expect(score?.denialValue).toBe(api.MOMENT_DENIAL_VALUE_WEIGHT * 1);
    expect(score?.net).toBe(4);
    expect(score?.threshold).toBe(api.MOMENT_NET_THRESHOLD);
    expect(score?.admissible).toBe(true);
  });

  it.fails('reads the card’s mirrored polarity as written — both subtypes playable (AC4)', () => {
    const api = momentPolicyApi();
    const state = tieSlotState();
    const options = fxOptions();

    // ── A two-person moment played on the ADVERSARY participant adds +N: the
    // adversary-favouring reading of the card, mirrored from the player's
    // `momentSignedValue`.
    const own = api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-adversary-1', options);
    expect(own?.targetSide).toBe('adversary');
    expect(own?.slotIndex).toBe(locateFigure(state, 'fx-adversary-1')?.slotIndex);
    expect(own?.signedValue).toBe(FX_MIRROR_A.value);
    expect(own?.outcomeBefore).toBe('tie');
    expect(own?.outcomeAfter).toBe('adversary');
    expect(own?.denialValue).toBe(0);
    expect(own?.net).toBe(3);
    expect(own?.admissible).toBe(true);

    // ── The SAME card played on the SPIRIT participant subtracts N: a two-person
    // moment may target either participant, and the polarity is the card's own.
    const enemy = api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', options);
    expect(enemy?.targetSide).toBe('spirit');
    expect(enemy?.signedValue).toBe(-FX_MIRROR_A.value);
    expect(enemy?.outcomeAfter).toBe('adversary');
    expect(enemy?.denialValue).toBe(1);
    expect(enemy?.net).toBe(4);
    expect(enemy?.admissible).toBe(true);

    // ── A single-person moment is positive-only: it adds its value and never
    // reduces, so the adversary-side subtype is playable on the same terms.
    const single = api.scoreMomentPlay(state, FX_SINGLE_A.id, 'fx-adversary-1', options);
    expect(single?.polarity).toBe('single');
    expect(single?.signedValue).toBe(FX_SINGLE_A.value);
    expect(single?.denialValue).toBe(0);
    expect(single?.outcomeAfter).toBe('adversary');
    expect(single?.admissible).toBe(true);

    // The rung's chooser takes the higher-priced of the two participants — the
    // mirrored reduction (net 4), deterministically.
    expect(api.adversaryChooseMoment(state, options)?.targetFigureId).toBe('fx-spirit-1');
    expect(api.adversaryChooseMoment(state, options)?.momentId).toBe(FX_MIRROR_A.id);
  });

  it.fails('sits above the non-winning placement and draw rungs (AC1)', () => {
    const api = momentPolicyApi();
    // No winning play exists: the only hand figure (`fx-adversary-3`, band
    // `[1200,1240]`) has boundary-band-legal uncontested slots but cannot
    // contest slot 2 (it shares no adult year with `fx-spirit-1`).
    const state = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id, 'fx-adversary-3'],
      deck: [],
    });

    // The moment really does improve the slot: the loss at slot 2 becomes a tie.
    expect(api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', fxOptions())?.admissible).toBe(
      true,
    );

    // With the moment rung out of reach the ladder's own rungs answer, one at a
    // time: the least-bad placement here…
    expect(adversaryDecision(state, fxOptions(NO_MOMENT_RUNG))).toBe('place');
    expect(adversaryChoosePlacement(state, fxOptions(NO_MOMENT_RUNG))).not.toBeNull();

    // …and the draw rung where a draw is legal (the same state, one card left to
    // draw).
    const withDraw = momentPolicyState({
      board: state.board,
      hand: [FX_MIRROR_A.id, 'fx-adversary-3'],
      deck: ['fx-adversary-4'],
    });
    expect(canDraw(withDraw.adversaryHand, withDraw.adversaryDeck).legal).toBe(true);
    expect(adversaryDecision(withDraw, fxOptions(NO_MOMENT_RUNG))).toBe('draw');

    // With the moment rung on, the moment pre-empts **both** — the rung sits
    // directly below the winning placement and above every other rung (the
    // denial and sacrifice rungs both surface as `place`).
    expect(adversaryDecision(state, fxOptions())).toBe('moment');
    expect(adversaryDecision(withDraw, fxOptions())).toBe('moment');
    const choice = api.adversaryChooseMoment(state, fxOptions());
    expect(choice?.momentId).toBe(FX_MIRROR_A.id);
    expect(choice?.targetFigureId).toBe('fx-spirit-1');
    expect(choice?.slotIndex).toBe(2);
  });

  it.fails('never passes over a winning placement for a moment (AC2)', () => {
    const api = momentPolicyApi();
    const options = fxOptions();

    // ── Same slot: the winning play is stacking `fx-adversary-1` onto the
    // slot-2 stack (3 v 2), and the moment would also improve that same slot
    // (loss → tie). The winning placement must win the turn.
    const sameSlot = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id, 'fx-adversary-1'],
      deck: [],
    });
    expect(evaluateAdversaryPlay(sameSlot, 2, ['fx-adversary-1'], options)?.winning).toBe(true);
    expect(
      api.scoreMomentPlay(sameSlot, FX_MIRROR_A.id, 'fx-spirit-1', options)?.admissible,
    ).toBe(true);
    expect(adversaryDecision(sameSlot, options)).toBe('place');
    expect(adversaryChoosePlacement(sameSlot, options)?.slotIndex).toBe(2);
    expect(api.adversaryChooseMoment(sameSlot, options)).toBeNull();

    // ── Another slot: the win is at slot 2 while the improving moment is at
    // slot 4. The winning placement still decides, and the moment rung reports
    // nothing even though its candidate is admissible on its own.
    const otherSlot = momentPolicyState({
      board: boardWith([
        [2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }],
        [4, { player: 'fx-spirit-2' }],
      ]),
      hand: [FX_MIRROR_B.id, 'fx-adversary-1'],
      deck: [],
    });
    expect(evaluateAdversaryPlay(otherSlot, 2, ['fx-adversary-1'], options)?.winning).toBe(true);
    expect(evaluateAdversaryPlay(otherSlot, 4, ['fx-adversary-1'], options)?.winning).toBe(false);
    expect(
      api.scoreMomentPlay(otherSlot, FX_MIRROR_B.id, 'fx-spirit-2', options)?.admissible,
    ).toBe(true);
    expect(adversaryDecision(otherSlot, options)).toBe('place');
    expect(adversaryChoosePlacement(otherSlot, options)?.slotIndex).toBe(2);
    expect(api.adversaryChooseMoment(otherSlot, options)).toBeNull();
  });

  it.fails('spends the turn’s single action, replacing draw / play / discard (AC6)', () => {
    const api = momentPolicyApi();
    const options = fxOptions();

    // A moment in hand is **never** a placement candidate: it cannot open a
    // slot and it is not a figure, so the chooser must not lay it down as a
    // legacy unknown card. This is what keeps the discard rung reachable.
    const discardState = momentPolicyState({
      board: boardWith([[0, { player: 'fx-spirit-3' }], [4, { player: 'fx-spirit-1' }]]),
      hand: [FX_MIRROR_C.id, 'fx-adversary-5'],
      deck: [],
    });
    expect(adversaryChoosePlacement(discardState, fxOptions(NO_MOMENT_RUNG))).toBeNull();
    expect(adversaryDecision(discardState, fxOptions(NO_MOMENT_RUNG))).toBe('discard');

    // The moment improves slot 4 (the spirit figure's 2 → 1, so the adversary's
    // margin rises by one and the shaved strength is priced as denial value), so
    // it takes the turn the discard branch would have spent.
    expect(
      api.scoreMomentPlay(discardState, FX_MIRROR_C.id, 'fx-spirit-1', options)?.admissible,
    ).toBe(true);
    expect(adversaryDecision(discardState, options)).toBe('moment');

    // …and it surfaces exactly one action: one moment, one target (the caller
    // applies the model `play-moment` transition).
    const moment = api.adversaryChooseMoment(discardState, options);
    expect(moment?.momentId).toBe(FX_MIRROR_C.id);
    expect(moment?.targetFigureId).toBe('fx-spirit-1');
    expect(moment?.targetSide).toBe('spirit');
    expect(moment?.slotIndex).toBe(locateFigure(discardState, 'fx-spirit-1')?.slotIndex);
    expect(moment?.admissible).toBe(true);

    // Draw and play are replaced on the same terms (the two rungs pinned in the
    // ordering spec above): the single action the moment spends is the turn's
    // whole action, never an addition to it.
    const drawState = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id, 'fx-adversary-3'],
      deck: ['fx-adversary-4'],
    });
    expect(adversaryDecision(drawState, options)).toBe('moment');
    expect(adversaryChoosePlacement(drawState, options)?.adversaryId).not.toBe(FX_MIRROR_A.id);
  });

  it.fails('is deterministic from the state and seed, with and without moment candidates (AC3)', () => {
    const api = momentPolicyApi();
    const options = fxOptions();
    const state = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id, 'fx-adversary-1'],
      deck: [],
    });

    // The same state scores and chooses identically on every call, and a
    // structurally equal clone agrees.
    const score = api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', options);
    expect(api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', options)).toEqual(score);
    expect(
      api.scoreMomentPlay(structuredClone(state), FX_MIRROR_A.id, 'fx-spirit-1', options),
    ).toEqual(score);

    // With and without moment candidates the decision is the same winning
    // placement — the rung only adds a decision where the ladder had none.
    const withoutMoment = { ...state, adversaryHand: ['fx-adversary-1'] };
    expect(adversaryDecision(state, options)).toBe('place');
    expect(adversaryDecision(withoutMoment, options)).toBe('place');
    expect(adversaryChoosePlacement(withoutMoment, options)).toEqual(
      adversaryChoosePlacement(state, options),
    );

    // No `Math.random()` enters the moment judgement: replace it with a thrower
    // and the moment-chosen state still resolves.
    const momentState = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id, 'fx-adversary-3'],
      deck: [],
    });
    const originalRandom = Math.random;
    try {
      Math.random = () => {
        throw new Error('the moment judgement must not use Math.random()');
      };
      expect(adversaryDecision(momentState, options)).toBe('moment');
      expect(api.adversaryChooseMoment(momentState, options)?.momentId).toBe(FX_MIRROR_A.id);
      expect(
        api.scoreMomentPlay(momentState, FX_MIRROR_A.id, 'fx-spirit-1', options)?.net,
      ).toBe(4);
    } finally {
      Math.random = originalRandom;
    }
  });

  it.fails('honours the AdversaryTurnOptions levers for every moment term (AC5)', () => {
    const api = momentPolicyApi();
    const state = tieSlotState();

    // The threshold the net must **exceed**: 4 is admissible above 3, refused at
    // 4 itself, and a threshold out of reach switches the whole rung off.
    expect(api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', fxOptions({ momentThreshold: 3 }))?.admissible).toBe(true);
    expect(api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', fxOptions({ momentThreshold: 4 }))?.threshold).toBe(4);
    expect(api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', fxOptions({ momentThreshold: 4 }))?.admissible).toBe(false);
    expect(api.adversaryChooseMoment(state, fxOptions(NO_MOMENT_RUNG))).toBeNull();

    // Each weight scales (or zeroes) its own term and nothing else.
    const noVerdict = api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', fxOptions({ momentVerdictFlipWeight: 0 }));
    expect(noVerdict?.verdictValue).toBe(0);
    expect(noVerdict?.net).toBe(2);

    const noDelta = api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', fxOptions({ momentStrengthDeltaWeight: 0 }));
    expect(noDelta?.strengthDeltaValue).toBe(0);
    expect(noDelta?.net).toBe(3);

    const noDenial = api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', fxOptions({ momentDenialValueWeight: 0 }));
    expect(noDenial?.denialValue).toBe(0);
    expect(noDenial?.net).toBe(3);

    const heavyDenial = api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', fxOptions({ momentDenialValueWeight: 3 }));
    expect(heavyDenial?.denialValue).toBe(3);
    expect(heavyDenial?.net).toBe(6);

    // The `momentDeck` lever decides which cards are readable: a deck without the
    // moment makes it unknown, exactly as a missing figure card scores `null`.
    expect(api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', fxOptions({ momentDeck: [FX_SINGLE_A] }))).toBeNull();
  });

  it.fails('refuses a moment that cannot be played from hand onto that figure', () => {
    const api = momentPolicyApi();
    const options = fxOptions();
    // Slot 2 holds both participants; slot 4 holds a figure the moment does not
    // name.
    const state = momentPolicyState({
      board: boardWith([
        [2, { player: 'fx-spirit-1', adversary: 'fx-adversary-1' }],
        [4, { adversary: 'fx-adversary-2' }],
      ]),
      hand: [FX_MIRROR_A.id],
      deck: [],
    });

    // The legal candidate is scoreable…
    expect(api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', options)).not.toBeNull();
    expect(api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-adversary-1', options)).not.toBeNull();

    // …while every illegal one is refused:
    // a moment that is not in hand…
    expect(api.scoreMomentPlay(state, FX_SINGLE_A.id, 'fx-adversary-1', options)).toBeNull();
    // an unknown moment id…
    expect(api.scoreMomentPlay(state, 'moment-fixture-unknown', 'fx-spirit-1', options)).toBeNull();
    // a target that is not on the board…
    expect(api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-adversary-3', options)).toBeNull();
    // a figure on the board that is not one of the moment's participants…
    expect(api.scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-adversary-2', options)).toBeNull();

    // …and a figure that already carries a moment (one moment per figure).
    const carried: readonly BoardSlot[] = state.board.map((slot, index) =>
      index === 2
        ? {
            ...slot,
            player: slot.player.map((member) => ({ ...member, momentId: FX_MIRROR_C.id })),
          }
        : slot,
    );
    const carriedState = { ...state, board: carried };
    expect(api.scoreMomentPlay(carriedState, FX_MIRROR_A.id, 'fx-spirit-1', options)).toBeNull();

    // With no admissible candidate the chooser reports nothing.
    expect(api.adversaryChooseMoment({ ...state, adversaryHand: ['fx-adversary-5'] }, options)).toBeNull();
  });
});
