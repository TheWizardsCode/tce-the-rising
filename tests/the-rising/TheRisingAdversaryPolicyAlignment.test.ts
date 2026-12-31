/**
 * 1916: The Rising — the adversary's scoring aligned with the symmetric
 * damage-exchange model (RISE-0MWKP0VFI00569W9, parent
 * RISE-0MWJO7YPR008DITC AC1/AC2/AC5).
 *
 * The policy used to price a contest with the retired attrition assumption:
 * only a **winner** paid, the damage was the loser's summed **base** strength,
 * and the support term read a capped `+2`. Under the shipped model a contested
 * slot costs **both** sides cards, so the policy must price its **own**
 * expected losses — its champion stack **and** its contributing supporters —
 * and value what the exchange **actually removes** on the enemy side.
 *
 * These specs assert the components the policy exposes rather than a brittle
 * total: `attritionLoss` / `attritionWipe` (AC1/AC2) and `scoreDenialAttack`'s
 * `denialValue` / `concededVp` / `attritionDamage` (AC3). Every figure is also
 * cross-checked against the shared resolver's own record on the same board, so
 * the policy cannot drift from the rules (AC4). The policy stays deterministic
 * under the same input (AC5) — no spec pins a non-seed-stable AI outcome.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  createInitialState,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  adversaryChooseMoment,
  scoreDenialAttack,
  scoreMomentPlay,
  scoreTimelinePlacement,
} from '../../src/TheRisingAdversary';
import {
  resolveBoardFaceOffs,
  stateBoardToLoopBoard,
} from '../../src/TheRisingRules';
import { resetSlot0ShiftOverride, setSlot0ShiftOverride } from '../../src/TheRisingSlot0Shift';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';

/** The slot every fixture contests (a non-zero slot: no slot-0 shift). */
const CONTESTED_SLOT = 2;

/**
 * The policy under test is the shipped progressive ruleset. The slot-0 shift is
 * pinned off (its default) so the slot-0 value never leaks into these scores.
 */
beforeEach(() => {
  setProgressionMechanicOverride('progressiveFaceOff');
  setSlot0ShiftOverride(false);
});

afterEach(() => {
  resetProgressionMechanicOverride();
  resetSlot0ShiftOverride();
});

// ── Fixtures ────────────────────────────────────────────────

interface SlotSpec {
  readonly player?: readonly string[];
  readonly adversary?: readonly string[];
}

/** A five-slot board from a sparse `slotIndex → { player[], adversary[] }` spec. */
function boardWith(
  spec: ReadonlyArray<readonly [number, SlotSpec]>,
): readonly BoardSlot[] {
  const slots: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, () => ({
    player: [],
    adversary: [],
  }));
  for (const [slotIndex, entry] of spec) {
    slots[slotIndex] = {
      player: (entry.player ?? []).map((spiritId) => ({
        spiritId,
        eraId: 'test-era',
        year: 0,
      })),
      adversary: (entry.adversary ?? []).map((adversaryId) => ({
        adversaryId,
        eraId: 'test-era',
      })),
    };
  }
  return slots;
}

/** A policy fixture with an explicit hand and board. */
function policyState(options: {
  readonly board?: readonly BoardSlot[];
  readonly hand?: readonly string[];
  readonly deck?: readonly string[];
}): RisingState {
  const hand = options.hand ?? [];
  const deck = options.deck ?? [];
  return {
    ...createInitialState({
      seed: 'adversary-policy-alignment',
      drawDeck: [],
      startingHand: [],
      adversaryDeck: [...hand, ...deck],
      adversaryHand: [...hand],
    }),
    ...(options.board ? { board: options.board } : {}),
  };
}

/** A shipped spirit's authored base strength / death year. */
function spirit(spiritId: string): { strength: number; deathYear: number } {
  const card = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
  if (!card) {
    throw new Error(`Unknown spirit: ${spiritId}`);
  }
  return { strength: card.strength, deathYear: card.dateRange.to };
}

/** A shipped adversary's authored base strength. */
function adversary(adversaryId: string): { strength: number } {
  const card = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
  if (!card) {
    throw new Error(`Unknown adversary: ${adversaryId}`);
  }
  return { strength: card.strength };
}

/**
 * The shared resolver's record for the slot `policyState` would contest after
 * the play — the same prospective board `scoreTimelinePlay` prices.
 */
function resolveProspective(
  state: RisingState,
  slotIndex: number,
  cardIds: readonly string[],
): {
  playerRemovedStrength: number;
  adversaryRemovedStrength: number;
  playerVp: number;
  adversaryVp: number;
  adversaryAbsorbedLoss: number;
} {
  const prospectiveBoard = {
    ...state,
    board: state.board.map((slot, index) =>
      index === slotIndex
        ? {
            ...slot,
            adversary: [
              ...slot.adversary,
              ...cardIds.map((adversaryId) => ({ adversaryId, eraId: 'test-era' })),
            ],
          }
        : slot,
    ),
  };
  const faceOff = resolveBoardFaceOffs(stateBoardToLoopBoard(prospectiveBoard)).faceOffs.find(
    (candidate) => candidate.slotIndex === slotIndex,
  );
  if (!faceOff) {
    throw new Error(`fixture must contest slot ${slotIndex}`);
  }
  const adversaryAbsorbedLoss = faceOff.exchange.adversary.absorbed.reduce(
    (total, entry) => total + (entry.strengthBefore - entry.strengthAfter),
    0,
  );
  return {
    playerRemovedStrength: faceOff.playerRemovedStrength,
    adversaryRemovedStrength: faceOff.adversaryRemovedStrength,
    playerVp: faceOff.playerVp,
    adversaryVp: faceOff.adversaryVp,
    adversaryAbsorbedLoss,
  };
}

// ── AC1 / AC2 — support pricing and symmetric own-loss ──────

describe('The Rising — the adversary prices its own symmetric losses (AC1/AC2)', () => {
  it('reads the player’s uncapped support as the damage its own stack absorbs', () => {
    // Player: champion Aoife (1) supportéd by Strongbow (3) — an uncapped
    // total of 4 (the retired arithmetic halved and capped it to +2). Adversary:
    // champion King John (3) supportéd by William Marshal (2) = 5, so it wins.
    const state = policyState({
      board: boardWith([
        [1, { adversary: ['william-marshal'] }],
        [CONTESTED_SLOT, { player: ['aoife-mac-murrough'] }],
        [3, { player: ['richard-de-clare-strongbow'] }],
      ]),
      hand: ['king-john'],
    });

    const timeline = scoreTimelinePlacement(state, CONTESTED_SLOT, 'king-john');
    expect(timeline).not.toBeNull();
    // Player participation = Aoife 1 + uncapped Strongbow 3 = 4: King John (3)
    // is removed and 1 spills into William Marshal (2), so the own loss is 4.
    // A capped support read would deal only 3 and leave a loss of 3.
    expect(timeline!.attritionLoss).toBe(
      spirit('aoife-mac-murrough').strength +
        spirit('richard-de-clare-strongbow').strength,
    );
    expect(timeline!.attritionLoss).toBe(4);
    // King John's contested stack is entirely removed, so the win is a wipe.
    expect(timeline!.attritionWipe).toBe(true);

    // AC4 parity: the shared resolver's own absorption reports the same loss.
    expect(resolveProspective(state, CONTESTED_SLOT, ['king-john']).adversaryAbsorbedLoss).toBe(4);
  });

  it('prices the champion stack alone when the damage does not spill to a supporter', () => {
    // Player: Aoife (1). Adversary: Strongbow (2) supportéd by William Marshal
    // (2) = 4, so Strongbow wins and the 1 damage leaves it standing at 1. No
    // spill reaches the supporter, so the own loss is exactly the 1 absorbed.
    const state = policyState({
      board: boardWith([
        [1, { adversary: ['william-marshal'] }],
        [CONTESTED_SLOT, { player: ['aoife-mac-murrough'] }],
      ]),
      hand: ['strongbow'],
    });

    const timeline = scoreTimelinePlacement(state, CONTESTED_SLOT, 'strongbow');
    expect(timeline).not.toBeNull();
    expect(timeline!.attritionLoss).toBe(spirit('aoife-mac-murrough').strength);
    expect(timeline!.attritionWipe).toBe(false);
    expect(resolveProspective(state, CONTESTED_SLOT, ['strongbow']).adversaryAbsorbedLoss).toBe(1);
  });
});

// ── AC3 — denial value and conceded VP price actual removals ─

describe('The Rising — the denial price reads the cards the exchange removes (AC3)', () => {
  it('prices the enemy strength the exchange actually destroys, not the whole stack when it survives', () => {
    // Player: John de Courcy (3). Adversary: Strongbow (2) supportéd by William
    // Marshal (2) = 4, so the adversary wins but its champion stack is wiped by
    // the player's 3 damage (Strongbow 2 removed, 1 spills into William
    // Marshal). The exchange removes the whole player stack (3), so the denial
    // value is 3 and the mutual wipe concedes no VP.
    const state = policyState({
      board: boardWith([
        [1, { adversary: ['william-marshal'] }],
        [CONTESTED_SLOT, { player: ['john-de-courcy'] }],
      ]),
      hand: ['strongbow'],
    });

    const scored = scoreDenialAttack(state, CONTESTED_SLOT, ['strongbow']);
    expect(scored).not.toBeNull();
    const shared = resolveProspective(state, CONTESTED_SLOT, ['strongbow']);
    expect(scored!.denialValue).toBe(shared.playerRemovedStrength);
    expect(scored!.denialValue).toBe(spirit('john-de-courcy').strength);
    // The adversary won the totals but was wiped in the act (Q8), so the player
    // scores nothing and `concededVp` reads that shared award verbatim.
    expect(scored!.concededVp).toBe(shared.playerVp);
    expect(scored!.concededVp).toBe(0);
    // Own loss: Strongbow 2 removed plus the 1 that spills into William Marshal.
    expect(scored!.attritionDamage).toBe(adversary('strongbow').strength + 1);
  });

  it('concedes the removed own stack’s strength on a losing play', () => {
    // Player: John de Courcy (3). Adversary: Henry II (1) — a loss. The player
    // removes Henry II and scores its 1 strength; the exchange removes nothing
    // on the player side, so the denial value is 0.
    const state = policyState({
      board: boardWith([[CONTESTED_SLOT, { player: ['john-de-courcy'] }]]),
      hand: ['henry-ii'],
    });

    const scored = scoreDenialAttack(state, CONTESTED_SLOT, ['henry-ii']);
    expect(scored).not.toBeNull();
    const shared = resolveProspective(state, CONTESTED_SLOT, ['henry-ii']);
    expect(scored!.denialValue).toBe(0);
    expect(scored!.denialValue).toBe(shared.playerRemovedStrength);
    expect(scored!.concededVp).toBe(adversary('henry-ii').strength);
    expect(scored!.concededVp).toBe(shared.playerVp);
  });
});

// ── AC5 — determinism ───────────────────────────────────────

describe('The Rising — aligned scoring stays deterministic (AC5)', () => {
  it('returns identical components on repeated evaluations of the same board', () => {
    const state = policyState({
      board: boardWith([
        [1, { adversary: ['william-marshal'] }],
        [CONTESTED_SLOT, { player: ['john-de-courcy'] }],
      ]),
      hand: ['strongbow'],
    });

    expect(scoreTimelinePlacement(state, CONTESTED_SLOT, 'strongbow')).toEqual(
      scoreTimelinePlacement(state, CONTESTED_SLOT, 'strongbow'),
    );
    expect(scoreDenialAttack(state, CONTESTED_SLOT, ['strongbow'])).toEqual(
      scoreDenialAttack(state, CONTESTED_SLOT, ['strongbow']),
    );
  });
});

// ── Slot-0 contest weight gated on getSlot0Shift flag (RISE-0MWIFXXKK003NUJ1 AC4) ──

describe('The Rising — slot-0 contest weight gated on the shift flag (AC4)', () => {
  it('scores slot 0 with zero contest weight when the flag is off (shipped default)', () => {
    // Flag off: slot 0 plays as an ordinary slot, so the SLOT_ZERO_CONTEST_WEIGHT
    // block is skipped and `slotZeroValue` stays `0`.
    setSlot0ShiftOverride(false);

    const state = policyState({
      board: boardWith([
        [0, { player: ['aoife-mac-murrough'] }],
      ]),
      hand: ['king-john'],
    });

    const score = scoreTimelinePlacement(state, 0, 'king-john');
    expect(score!.slotZeroValue).toBe(0);
  });

  it('scores slot 0 with +contest weight when the flag is on and the play wins', () => {
    // Flag on: a winning slot-0 contest earns +SLOT_ZERO_CONTEST_WEIGHT (3),
    // reflecting the both-card bonus plus the cascade.
    setSlot0ShiftOverride(true);

    // King John (3) beats Aoife (1), so the adversary wins at slot 0.
    const state = policyState({
      board: boardWith([
        [0, { player: ['aoife-mac-murrough'] }],
      ]),
      hand: ['king-john'],
    });

    const score = scoreTimelinePlacement(state, 0, 'king-john');
    expect(score!.slotZeroValue).toBe(3);
  });

  it('scores slot 0 with −contest weight when the flag is on and the play loses', () => {
    // Flag on: a losing slot-0 contest hands the player the both-card bonus,
    // so the adversary scores −SLOT_ZERO_CONTEST_WEIGHT.
    setSlot0ShiftOverride(true);

    // Strongbow (3) beats William Marshal (2), so the adversary loses at slot 0.
    const state = policyState({
      board: boardWith([
        [0, { player: ['richard-de-clare-strongbow'] }],
      ]),
      hand: ['william-marshal'],
    });

    const score = scoreTimelinePlacement(state, 0, 'william-marshal');
    expect(score!.slotZeroValue).toBe(-3);
  });

  it('scores slot 0 with zero contest weight on a tie when the flag is on', () => {
    // Flag on: a tie at slot 0 is neutral — both cards trade and nobody scores,
    // so `slotZeroValue` stays `0`.
    setSlot0ShiftOverride(true);

    // Henry II (1) ties Aoife (1) at slot 0 — a neutral tie.
    const state = policyState({
      board: boardWith([
        [0, { player: ['aoife-mac-murrough'] }],
      ]),
      hand: ['henry-ii'],
    });

    const score = scoreTimelinePlacement(state, 0, 'henry-ii');
    // A tie is symmetric — the shift would be symmetric too, so value is 0.
    expect(score!.slotZeroValue).toBe(0);
  });

  it('scores a non-zero slot with zero contest weight regardless of the flag', () => {
    // SLOT_ZERO_CONTEST_WEIGHT applies only to slot 0; slot 2 never earns it,
    // regardless of the flag state.
    setSlot0ShiftOverride(true);

    const state = policyState({
      board: boardWith([
        [CONTESTED_SLOT, { player: ['aoife-mac-murrough'] }],
      ]),
      hand: ['king-john'],
    });

    const score = scoreTimelinePlacement(state, CONTESTED_SLOT, 'king-john');
    expect(score!.slotZeroValue).toBe(0);
  });
});

// ── Slot-aura alignment (RISE-0MX0J5VB7006NJHW) ─────────────

describe('The Rising — the moment price reads the rules layer’s slot aura', () => {
  it('prices a key-figure doubling through the same shared slot-aura arithmetic the resolver reads', () => {
    // King John (authored strength 3) stands on slot 2 and the adversary holds
    // his single-person moment (year 1210, window `[1210, 1210]`, overlapping
    // his adult window). The key figure doubles `3 → 6`, so the adversary margin
    // moves by the authored 3.
    const state = policyState({
      board: boardWith([[CONTESTED_SLOT, { adversary: ['king-john'] }]]),
      hand: ['moment-king-john-1210'],
    });

    const before = stateBoardToLoopBoard(state);
    const beforeCard = before.cards.find(
      (card) => card.side === 'adversary' && card.cardId === 'king-john',
    );
    expect(beforeCard?.strength).toBe(adversary('king-john').strength);

    // The rules layer's own projection of the moment bound to the slot.
    const assumedState = {
      ...state,
      board: state.board.map((slot, index) =>
        index === CONTESTED_SLOT ? { ...slot, adversaryMomentId: 'moment-king-john-1210' } : slot,
      ),
    };
    const after = stateBoardToLoopBoard(assumedState);
    const afterCard = after.cards.find(
      (card) => card.side === 'adversary' && card.cardId === 'king-john',
    );
    expect(afterCard?.strength).toBe(adversary('king-john').strength * 2);
    expect(afterCard?.momentStrength).toBe(adversary('king-john').strength);

    const score = scoreMomentPlay(state, 'moment-king-john-1210', CONTESTED_SLOT);
    expect(score).not.toBeNull();
    expect(score?.keyFigureBonus).toBe(adversary('king-john').strength);
    expect(score?.alliedBuff).toBe(adversary('king-john').strength);
    expect(score?.strengthDelta).toBe(
      (afterCard?.strength ?? 0) - (beforeCard?.strength ?? 0),
    );
    expect(score?.sweepPenalty).toBe(0);
    expect(adversaryChooseMoment(state)?.slotIndex).toBe(CONTESTED_SLOT);
  });
});
