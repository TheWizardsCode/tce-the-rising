/**
 * 1916: The Rising — the adversary's moment decision rule
 * (RISE-0MX0J5VB7006NJHW, slot-targeted pricing replacing RISE-0MWJHQYEI008ERIB).
 *
 * Pins the shipped adversary moment policy for the **slot-bound** moment model:
 * the chooser targets board slots (not figures) and prices a play by the summed
 * allied slot aura plus the named-enemy debuff (with the key figure's printed
 * strength doubled), the sweep penalty for a moment bound to a slot with no
 * allied characters, the overridable weight/threshold levers, and the rung that
 * sits strictly below a winning placement and above every other rung.
 *
 * The policy surface exercised:
 *
 * - `MOMENT_VERDICT_FLIP_WEIGHT`, `MOMENT_STRENGTH_DELTA_WEIGHT`,
 *   `MOMENT_DENIAL_VALUE_WEIGHT`, `MOMENT_NET_THRESHOLD`,
 *   `MOMENT_SWEEP_PENALTY`;
 * - `scoreMomentPlay(state, momentId, slotIndex, options?)` →
 *   `MomentPlayScore` | `null`;
 * - `adversaryChooseMoment(state, options?)` → `MomentPlayScore` | `null`;
 * - `adversaryDecision` returns `'moment'` for a moment round;
 * - `AdversaryTurnOptions` carries the moment levers.
 *
 * Every fixture is a **controlled** roster/deck with explicit strengths and
 * adult windows, so each number the specs pin is the fixture's own declaration
 * and a roster rebalance cannot quietly rewrite it.
 *
 * @module tests/the-rising/TheRisingAdversaryMomentPolicy.test
 */

import { describe, expect, it } from 'vitest';

import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
import type {
  Adversary,
  MomentCard,
  MomentPolarity,
  Roster,
  Spirit,
} from '../../src/TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  canDraw,
  createInitialState,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  MOMENT_DENIAL_VALUE_WEIGHT,
  MOMENT_NET_THRESHOLD,
  MOMENT_STRENGTH_DELTA_WEIGHT,
  MOMENT_SWEEP_PENALTY,
  MOMENT_VERDICT_FLIP_WEIGHT,
  adversaryChooseMoment,
  adversaryChoosePlacement,
  adversaryDecision,
  evaluateAdversaryPlay,
  scoreMomentPlay,
  type AdversaryTurnOptions,
  type MomentPlayScore,
} from '../../src/TheRisingAdversary';

interface SlotSpec {
  readonly player?: string;
  /** Several player cards in one slot — a player **stack**. */
  readonly players?: readonly string[];
  readonly adversary?: string;
  /** Several adversary cards in one slot — an adversary **stack**. */
  readonly adversaries?: readonly string[];
}

/** Build a board from sparse slot specs; every unmentioned slot stays empty. */
function boardWith(
  spec: ReadonlyArray<readonly [number, SlotSpec]>,
): readonly BoardSlot[] {
  const slots: BoardSlot[] = Array.from({ length: BOARD_SLOT_COUNT }, () => ({
    player: [],
    adversary: [],
  }));
  for (const [slotIndex, entry] of spec) {
    const players = entry.players ?? (entry.player ? [entry.player] : []);
    const adversaries = entry.adversaries ?? (entry.adversary ? [entry.adversary] : []);
    slots[slotIndex] = {
      player: players.map((spiritId) => ({ spiritId, eraId: 'test-era', year: 0 })),
      adversary: adversaries.map((adversaryId) => ({ adversaryId, eraId: 'test-era' })),
    };
  }
  return slots;
}

describe('The Rising — the adversary’s slot-targeted moment policy (RISE-0MX0J5VB7006NJHW)', () => {
  /** A fixture date range; the adult window is `[birth + 20, death]`. */
  function fxDates(from: number, to: number): { from: number; to: number; label: string } {
    return { from, to, label: `${from}–${to}` };
  }

  /** A controlled fixture spirit with an explicit strength and adult window. */
  function fxSpirit(id: string, strength: 1 | 2 | 3, from: number, to: number): Spirit {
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
  function fxAdversary(id: string, strength: 1 | 2 | 3, from: number, to: number): Adversary {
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

  /** A fixture moment card (the adversary's own moments deck, or a spirit card). */
  function fxMoment(options: {
    readonly id: string;
    readonly figures: readonly string[];
    readonly value: 1 | 2;
    readonly polarity: MomentPolarity;
    readonly side?: 'spirit' | 'adversary';
  }): MomentCard & { readonly year: number } {
    return {
      id: options.id,
      title: options.id,
      text: `Fixture moment ${options.id}.`,
      figures: options.figures,
      year: 1160,
      value: options.value,
      polarity: options.polarity,
      side: options.side ?? 'adversary',
      primaryReference: { id: 'dib' },
    };
  }

  /** Two-person `+1`: key `fx-adversary-1`, named enemy `fx-spirit-1`. */
  const FX_MIRROR_A = fxMoment({
    id: 'moment-fixture-mirror-a',
    figures: ['fx-spirit-1', 'fx-adversary-1'],
    value: 1,
    polarity: 'two-person',
  });
  /** Two-person `+1`: key `fx-adversary-4`, named enemy `fx-spirit-2`. */
  const FX_MIRROR_B = fxMoment({
    id: 'moment-fixture-mirror-b',
    figures: ['fx-spirit-2', 'fx-adversary-4'],
    value: 1,
    polarity: 'two-person',
  });
  /** Two-person `+1`: key `fx-adversary-4`, named enemy `fx-spirit-1`. */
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
  /** Spirit-side `concession` `+1` naming adversary actor `fx-adversary-1`. */
  const FX_PLAYER_CONCESSION = fxMoment({
    id: 'moment-fixture-player-concession',
    figures: ['fx-adversary-1'],
    value: 1,
    polarity: 'concession',
    side: 'spirit',
  });

  const FX_ADVERSARY_MOMENTS: readonly MomentCard[] = [
    FX_MIRROR_A,
    FX_MIRROR_B,
    FX_MIRROR_C,
    FX_SINGLE_A,
  ];

  /** The controlled roster/deck/moments every judgement call reads. */
  function fxOptions(overrides: AdversaryTurnOptions = {}): AdversaryTurnOptions {
    return {
      roster: FX_ROSTER,
      deck: FX_ADVERSARY_DECK,
      momentDeck: FX_ADVERSARY_MOMENTS,
      ...overrides,
    };
  }

  /** Puts the moment rung out of reach, so a spec can pin the rung beneath it. */
  const NO_MOMENT_RUNG: AdversaryTurnOptions = { momentThreshold: Number.MAX_SAFE_INTEGER };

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

  /**
   * The polarity fixture: slot 2 is an exact tie (spirit 2 vs adversary 2), so
   * the key figure `fx-adversary-1` doubles `2 → 4` and the named enemy
   * `fx-spirit-1` drops `2 → 1` under `FX_MIRROR_A`.
   */
  function tieSlotState(): RisingState {
    return momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-1' }]]),
      hand: [FX_MIRROR_A.id, FX_SINGLE_A.id],
      deck: [],
    });
  }

  it('prices a slot-bound moment by the summed allied aura plus the named-enemy debuff (AC1)', () => {
    const options = fxOptions();
    const state = momentPolicyState({
      board: boardWith([
        [
          2,
          {
            player: 'fx-spirit-1',
            adversaries: ['fx-adversary-1', 'fx-adversary-2'],
          },
        ],
      ]),
      hand: [FX_MIRROR_A.id, FX_SINGLE_A.id],
      deck: [],
    });

    const mirror = scoreMomentPlay(state, FX_MIRROR_A.id, 2, options);
    expect(mirror).not.toBeNull();
    expect(mirror?.slotIndex).toBe(2);
    // Key figure fx-adversary-1 doubles its printed 2 → 4 (+2), ally
    // fx-adversary-2 takes +1, named enemy fx-spirit-1 loses 1 → the summed
    // allied buff is 3, the debuff 1, and the adversary margin moves by 4.
    expect(mirror?.keyFigureBonus).toBe(2);
    expect(mirror?.alliedBuff).toBe(3);
    expect(mirror?.namedEnemyDebuff).toBe(1);
    expect(mirror?.strengthDelta).toBe(4);
    expect(mirror?.outcomeBefore).toBe('adversary');
    expect(mirror?.outcomeAfter).toBe('adversary');
    expect(mirror?.verdictSteps).toBe(0);
    expect(mirror?.verdictValue).toBe(0);
    expect(mirror?.strengthDeltaValue).toBe(MOMENT_STRENGTH_DELTA_WEIGHT * 4);
    expect(mirror?.denialValue).toBe(MOMENT_DENIAL_VALUE_WEIGHT * 1);
    expect(mirror?.net).toBe(MOMENT_STRENGTH_DELTA_WEIGHT * 4 + MOMENT_DENIAL_VALUE_WEIGHT * 1);
    expect(mirror?.threshold).toBe(MOMENT_NET_THRESHOLD);
    expect(mirror?.admissible).toBe(true);

    const single = scoreMomentPlay(state, FX_SINGLE_A.id, 2, options);
    expect(single).not.toBeNull();
    // A single-person moment has no named enemy: key +2 and ally +1 → margin 3.
    expect(single?.keyFigureBonus).toBe(2);
    expect(single?.alliedBuff).toBe(3);
    expect(single?.namedEnemyDebuff).toBe(0);
    expect(single?.strengthDelta).toBe(3);
    expect(single?.denialValue).toBe(0);
    expect(single?.net).toBe(MOMENT_STRENGTH_DELTA_WEIGHT * 3);

    // The chooser ranks the higher-priced slot play deterministically.
    const choice = adversaryChooseMoment(state, options);
    expect(choice?.slotIndex).toBe(2);
    expect(choice?.momentId).toBe(FX_MIRROR_A.id);
  });

  it('prices each term’s direction and value (verdict flip, strength delta, denial)', () => {
    const options = fxOptions();

    // ── loss → adversary win: two verdict steps, margin +2 and one point shaved. ──
    const lossState = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id],
      deck: [],
    });
    const flip: MomentPlayScore | null = scoreMomentPlay(lossState, FX_MIRROR_A.id, 2, options);
    expect(flip).not.toBeNull();
    expect(flip?.outcomeBefore).toBe('player');
    expect(flip?.outcomeAfter).toBe('adversary');
    expect(flip?.verdictSteps).toBe(2);
    expect(flip?.verdictValue).toBe(MOMENT_VERDICT_FLIP_WEIGHT * 2);
    // Ally fx-adversary-2 (+1) and named enemy fx-spirit-1 (−1) move the margin 2.
    expect(flip?.alliedBuff).toBe(1);
    expect(flip?.namedEnemyDebuff).toBe(1);
    expect(flip?.strengthDelta).toBe(2);
    expect(flip?.strengthDeltaValue).toBe(MOMENT_STRENGTH_DELTA_WEIGHT * 2);
    expect(flip?.denialValue).toBe(MOMENT_DENIAL_VALUE_WEIGHT * 1);
    expect(flip?.net).toBe(
      MOMENT_VERDICT_FLIP_WEIGHT * 2 + MOMENT_STRENGTH_DELTA_WEIGHT * 2 + MOMENT_DENIAL_VALUE_WEIGHT,
    );
    expect(flip?.threshold).toBe(MOMENT_NET_THRESHOLD);
    expect(flip?.admissible).toBe(true);

    // ── tie → win: the key figure doubles and the named enemy is debuffed. ──
    const tie = scoreMomentPlay(tieSlotState(), FX_MIRROR_A.id, 2, options);
    expect(tie?.outcomeBefore).toBe('tie');
    expect(tie?.outcomeAfter).toBe('adversary');
    expect(tie?.verdictSteps).toBe(1);
    expect(tie?.keyFigureBonus).toBe(2);
    expect(tie?.alliedBuff).toBe(2);
    expect(tie?.namedEnemyDebuff).toBe(1);
    expect(tie?.strengthDelta).toBe(3);
    expect(tie?.denialValue).toBe(MOMENT_DENIAL_VALUE_WEIGHT * 1);
    expect(tie?.net).toBe(
      MOMENT_VERDICT_FLIP_WEIGHT * 1 + MOMENT_STRENGTH_DELTA_WEIGHT * 3 + MOMENT_DENIAL_VALUE_WEIGHT * 1,
    );
  });

  it('floors the verdict step at zero — a moment that leaves a losing verdict unchanged earns no flip value', () => {
    const options = fxOptions();
    // Slot 4: the spirit stack totals 4 (2 + 2) against the adversary's 1, so
    // the adversary is losing heavily. The moment adds +1 to its ally and shaves
    // the named enemy by 1, but 2 vs 3 is still a loss, so the flip term stays
    // 0 while the strength delta and denial still price the move.
    const state = momentPolicyState({
      board: boardWith([
        [
          4,
          {
            players: ['fx-spirit-1', 'fx-spirit-2'],
            adversary: 'fx-adversary-2',
          },
        ],
      ]),
      hand: [FX_MIRROR_A.id],
      deck: [],
    });
    const score = scoreMomentPlay(state, FX_MIRROR_A.id, 4, options);
    expect(score).not.toBeNull();
    expect(score?.outcomeBefore).toBe('player');
    expect(score?.outcomeAfter).toBe('player');
    expect(score?.verdictSteps).toBe(0);
    expect(score?.verdictValue).toBe(0);
    expect(score?.strengthDelta).toBe(2);
    expect(score?.strengthDeltaValue).toBe(MOMENT_STRENGTH_DELTA_WEIGHT * 2);
    expect(score?.denialValue).toBe(MOMENT_DENIAL_VALUE_WEIGHT * 1);
    expect(score?.net).toBe(MOMENT_STRENGTH_DELTA_WEIGHT * 2 + MOMENT_DENIAL_VALUE_WEIGHT * 1);
    expect(score?.admissible).toBe(true);
  });

  it('reads the named-enemy debuff only for a two-person moment whose enemy is on the slot', () => {
    const options = fxOptions();

    // Key figure on the slot: doubled, no enemy present → no denial term.
    const ownKey = momentPolicyState({
      board: boardWith([[2, { adversary: 'fx-adversary-1' }]]),
      hand: [FX_MIRROR_A.id, FX_SINGLE_A.id],
      deck: [],
    });
    const own = scoreMomentPlay(ownKey, FX_MIRROR_A.id, 2, options);
    expect(own?.polarity).toBe('two-person');
    expect(own?.keyFigureBonus).toBe(2);
    expect(own?.namedEnemyDebuff).toBe(0);
    expect(own?.denialValue).toBe(0);

    // Named enemy on the slot: debuffed by the authored value and priced.
    const enemyOnly = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id],
      deck: [],
    });
    const enemy = scoreMomentPlay(enemyOnly, FX_MIRROR_A.id, 2, options);
    expect(enemy?.polarity).toBe('two-person');
    expect(enemy?.keyFigureBonus).toBe(0);
    expect(enemy?.alliedBuff).toBe(1);
    expect(enemy?.namedEnemyDebuff).toBe(1);
    expect(enemy?.denialValue).toBe(MOMENT_DENIAL_VALUE_WEIGHT * 1);

    // A single-person moment names no enemy, so it never debuffs.
    const single = scoreMomentPlay(ownKey, FX_SINGLE_A.id, 2, options);
    expect(single?.polarity).toBe('single');
    expect(single?.keyFigureBonus).toBe(2);
    expect(single?.namedEnemyDebuff).toBe(0);
    expect(single?.denialValue).toBe(0);
  });

  it('folds a player-played concession moment into the rival’s slot projection (RISE-0MY9CVSG3001I9Y5 AC5)', () => {
    const options = fxOptions({
      momentDeck: [...FX_ADVERSARY_MOMENTS, FX_PLAYER_CONCESSION],
    });
    const baseBoard = boardWith([
      [2, { player: 'fx-spirit-2', adversary: 'fx-adversary-1' }],
    ]);
    const withoutMoment = momentPolicyState({ board: baseBoard, hand: ['fx-adversary-2'], deck: [] });
    const withMoment = momentPolicyState({
      board: baseBoard.map((slot, index) =>
        index === 2 ? { ...slot, playerMomentId: FX_PLAYER_CONCESSION.id } : slot,
      ),
      hand: ['fx-adversary-2'],
      deck: [],
    });

    // Without the moment: fx-adversary-1 (2) + fx-adversary-2 (1) = 3 against
    // fx-spirit-2's 2 — the rival projects this placement as a win.
    const before = evaluateAdversaryPlay(withoutMoment, 2, ['fx-adversary-2'], options);
    expect(before?.playerTotal).toBe(2);
    expect(before?.adversaryTotal).toBe(3);
    expect(before?.winning).toBe(true);

    // A player-played concession moment on the slot lifts the spirit by +1
    // (2 → 3) and shaves every adversary there by 1 (fx-adversary-1 2 → 1,
    // fx-adversary-2 1 → 0), so the rival's projection of the same play falls
    // to 1 vs 3 — a loss it must not walk into.
    const after = evaluateAdversaryPlay(withMoment, 2, ['fx-adversary-2'], options);
    expect(after?.playerTotal).toBe(3);
    expect(after?.adversaryTotal).toBe(1);
    expect(after?.winning).toBe(false);
    expect(after?.losing).toBe(true);
    expect(after?.outcome).toBe('player');
  });

  it('penalises a moment bound to a slot with no allied characters (AC2)', () => {
    const options = fxOptions();
    // An empty slot is the only legal slot with no allied characters: an
    // enemy-held slot can never be contested by a moment.
    const state = momentPolicyState({
      board: boardWith([]),
      hand: [FX_MIRROR_A.id],
      deck: [],
    });

    const score = scoreMomentPlay(state, FX_MIRROR_A.id, 0, options);
    expect(score).not.toBeNull();
    expect(score?.alliedBuff).toBe(0);
    expect(score?.namedEnemyDebuff).toBe(0);
    expect(score?.strengthDelta).toBe(0);
    expect(score?.sweepPenalty).toBe(MOMENT_SWEEP_PENALTY);
    expect(score?.net).toBe(-MOMENT_SWEEP_PENALTY);
    // At the shipped threshold the sweep penalty makes the empty-slot moment
    // inadmissible — the turn would be spent on a card that buffs nobody.
    expect(score?.admissible).toBe(false);
    expect(adversaryChooseMoment(state, options)).toBeNull();

    // It is played only when it still beats the threshold, even after the
    // penalty (a threshold below the penalised net).
    expect(
      scoreMomentPlay(state, FX_MIRROR_A.id, 0, fxOptions({ momentThreshold: -2 }))?.admissible,
    ).toBe(true);
    expect(adversaryChooseMoment(state, fxOptions({ momentThreshold: -2 }))?.slotIndex).toBe(0);
    expect(adversaryChooseMoment(state, fxOptions({ momentThreshold: -1 }))).toBeNull();

    // The sweep penalty is an overridable lever, and a defended slot never
    // carries it.
    const heavy = scoreMomentPlay(
      state,
      FX_MIRROR_A.id,
      0,
      fxOptions({ momentSweepPenalty: 5, momentThreshold: -6 }),
    );
    expect(heavy?.sweepPenalty).toBe(5);
    expect(heavy?.net).toBe(-5);
    expect(heavy?.admissible).toBe(true);

    const defended = scoreMomentPlay(tieSlotState(), FX_MIRROR_A.id, 2, options);
    expect(defended?.sweepPenalty).toBe(0);
  });

  it('is deterministic from the state and seed, with no Math.random() in the score', () => {
    const options = fxOptions();
    const state = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id],
      deck: [],
    });

    const score = scoreMomentPlay(state, FX_MIRROR_A.id, 2, options);
    expect(scoreMomentPlay(state, FX_MIRROR_A.id, 2, options)).toEqual(score);
    expect(scoreMomentPlay(structuredClone(state), FX_MIRROR_A.id, 2, options)).toEqual(score);

    // The score never consults `Math.random`: replace it with a thrower and the
    // same candidate still resolves byte-identically.
    const originalRandom = Math.random;
    try {
      Math.random = () => {
        throw new Error('scoreMomentPlay must not use Math.random()');
      };
      expect(scoreMomentPlay(state, FX_MIRROR_A.id, 2, options)).toEqual(score);
    } finally {
      Math.random = originalRandom;
    }
  });

  it('pins the documented moment weight defaults and the net threshold (AC3)', () => {
    const state = tieSlotState();
    const options = fxOptions();

    // The five shipped levers with their documented defaults…
    expect(MOMENT_VERDICT_FLIP_WEIGHT).toBe(2);
    expect(MOMENT_STRENGTH_DELTA_WEIGHT).toBe(1);
    expect(MOMENT_DENIAL_VALUE_WEIGHT).toBe(1);
    expect(MOMENT_NET_THRESHOLD).toBe(1);
    expect(MOMENT_SWEEP_PENALTY).toBe(1);

    // …and a candidate play reads exactly those defaults.
    const score = scoreMomentPlay(state, FX_MIRROR_A.id, 2, options);
    expect(score).not.toBeNull();
    expect(score?.verdictSteps).toBe(1);
    expect(score?.strengthDelta).toBe(3);
    expect(score?.verdictValue).toBe(MOMENT_VERDICT_FLIP_WEIGHT * 1);
    expect(score?.strengthDeltaValue).toBe(MOMENT_STRENGTH_DELTA_WEIGHT * 3);
    expect(score?.denialValue).toBe(MOMENT_DENIAL_VALUE_WEIGHT * 1);
    expect(score?.net).toBe(
      MOMENT_VERDICT_FLIP_WEIGHT * 1 + MOMENT_STRENGTH_DELTA_WEIGHT * 3 + MOMENT_DENIAL_VALUE_WEIGHT * 1,
    );
    expect(score?.threshold).toBe(MOMENT_NET_THRESHOLD);
    expect(score?.admissible).toBe(true);
  });

  it('targets a slot rather than a figure — both subtypes are playable (AC4)', () => {
    const state = tieSlotState();
    const options = fxOptions();

    // The two-person moment doubles the key figure on the slot; it has no
    // figure target field at all, only the slot.
    const mirror = scoreMomentPlay(state, FX_MIRROR_A.id, 2, options);
    expect(mirror?.slotIndex).toBe(2);
    expect(mirror?.momentSide).toBe('adversary');
    expect(mirror?.alliedBuff).toBe(2);
    expect(mirror?.namedEnemyDebuff).toBe(1);
    expect(mirror?.admissible).toBe(true);
    expect('targetFigureId' in (mirror as object)).toBe(false);

    // A single-person moment plays on the same slot terms.
    const single = scoreMomentPlay(state, FX_SINGLE_A.id, 2, options);
    expect(single?.slotIndex).toBe(2);
    expect(single?.polarity).toBe('single');
    expect(single?.alliedBuff).toBe(2);
    expect(single?.admissible).toBe(true);

    // The chooser ranks the higher-priced moment (the mirror play with the
    // key-figure doubling plus verdict flip) deterministically.
    expect(adversaryChooseMoment(state, options)?.momentId).toBe(FX_MIRROR_A.id);
  });

  it('sits above the non-winning placement and draw rungs (AC1)', () => {
    // No winning play exists: the only hand figure (`fx-adversary-3`, band
    // `[1200,1240]`) has boundary-band-legal uncontested slots but cannot
    // contest slot 2 (it shares no adult year with `fx-spirit-1`).
    const state = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id, 'fx-adversary-3'],
      deck: [],
    });

    // The moment really does improve the slot: loss at slot 2 flips to a win.
    expect(scoreMomentPlay(state, FX_MIRROR_A.id, 2, fxOptions())?.admissible).toBe(true);

    // With the moment rung out of reach the ladder's own rungs answer, one at a
    // time: the least-bad placement here…
    expect(adversaryDecision(state, fxOptions(NO_MOMENT_RUNG))).toBe('place');
    expect(adversaryChoosePlacement(state, fxOptions(NO_MOMENT_RUNG))).not.toBeNull();

    // …and the draw rung where a legal draw exists (the same state, one card
    // left to draw) — the draw-while-legal precedence is restored.
    const withDraw = momentPolicyState({
      board: state.board,
      hand: [FX_MIRROR_A.id, 'fx-adversary-3'],
      deck: ['fx-adversary-4'],
    });
    expect(canDraw(withDraw.adversaryHand, withDraw.adversaryDeck).legal).toBe(true);
    expect(adversaryDecision(withDraw, fxOptions(NO_MOMENT_RUNG))).toBe('draw');

    // With the moment rung on, the moment pre-empts **both** — the rung sits
    // directly below the winning placement and above every other rung.
    expect(adversaryDecision(state, fxOptions())).toBe('moment');
    expect(adversaryDecision(withDraw, fxOptions())).toBe('moment');
    const choice = adversaryChooseMoment(state, fxOptions());
    expect(choice?.momentId).toBe(FX_MIRROR_A.id);
    expect(choice?.slotIndex).toBe(2);
  });

  it('never passes over a winning placement for a moment (AC4)', () => {
    const options = fxOptions();

    // ── Same slot: the winning play stacks `fx-adversary-1` onto the slot-2
    // stack (3 v 2), while the moment would flip the same slot too. The winning
    // placement must win the turn.
    const sameSlot = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id, 'fx-adversary-1'],
      deck: [],
    });
    expect(evaluateAdversaryPlay(sameSlot, 2, ['fx-adversary-1'], options)?.winning).toBe(true);
    expect(scoreMomentPlay(sameSlot, FX_MIRROR_A.id, 2, options)?.admissible).toBe(true);
    expect(adversaryDecision(sameSlot, options)).toBe('place');
    expect(adversaryChoosePlacement(sameSlot, options)?.slotIndex).toBe(2);
    expect(adversaryChooseMoment(sameSlot, options)).toBeNull();

    // ── Another slot: the win is at slot 2 while an improving moment is priced
    // at slot 4. The winning placement still decides, and the moment rung
    // reports nothing even though its candidate is admissible on its own.
    const otherSlot = momentPolicyState({
      board: boardWith([
        [2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }],
        [4, { adversaries: ['fx-adversary-2', 'fx-adversary-2'] }],
      ]),
      hand: [FX_MIRROR_A.id, 'fx-adversary-1'],
      deck: [],
    });
    expect(evaluateAdversaryPlay(otherSlot, 2, ['fx-adversary-1'], options)?.winning).toBe(true);
    expect(evaluateAdversaryPlay(otherSlot, 4, ['fx-adversary-1'], options)?.winning).toBe(false);
    expect(scoreMomentPlay(otherSlot, FX_MIRROR_A.id, 4, options)?.admissible).toBe(true);
    expect(adversaryDecision(otherSlot, options)).toBe('place');
    expect(adversaryChoosePlacement(otherSlot, options)?.slotIndex).toBe(2);
    expect(adversaryChooseMoment(otherSlot, options)).toBeNull();
  });

  it('spends the turn’s single action, replacing draw / play / discard', () => {
    const options = fxOptions();

    // A moment in hand is **never** a placement candidate: it cannot open a
    // slot as a figure, so the chooser must not lay it down as a legacy unknown
    // card. This is what keeps the discard rung reachable.
    const discardState = momentPolicyState({
      board: boardWith([
        [0, { player: 'fx-spirit-3' }],
        [4, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }],
      ]),
      hand: [FX_MIRROR_C.id, 'fx-adversary-5'],
      deck: [],
    });
    expect(adversaryChoosePlacement(discardState, fxOptions(NO_MOMENT_RUNG))).toBeNull();
    expect(adversaryDecision(discardState, fxOptions(NO_MOMENT_RUNG))).toBe('discard');

    // The moment flips slot 4: ally +1 and named enemy −1 turn 1 v 2 into 2 v 1.
    expect(scoreMomentPlay(discardState, FX_MIRROR_C.id, 4, options)?.admissible).toBe(true);
    expect(adversaryDecision(discardState, options)).toBe('moment');

    // …and it surfaces exactly one action: one moment, one slot (the caller
    // applies the model `adversary-play-moment` transition).
    const moment = adversaryChooseMoment(discardState, options);
    expect(moment?.momentId).toBe(FX_MIRROR_C.id);
    expect(moment?.slotIndex).toBe(4);
    expect(moment?.admissible).toBe(true);

    // Draw and play are replaced on the same terms.
    const drawState = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id, 'fx-adversary-3'],
      deck: ['fx-adversary-4'],
    });
    expect(adversaryDecision(drawState, options)).toBe('moment');
    expect(adversaryChoosePlacement(drawState, options)?.adversaryId).not.toBe(FX_MIRROR_A.id);
  });

  it('is deterministic from the state and seed, with and without moment candidates', () => {
    const options = fxOptions();
    const state = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id, 'fx-adversary-1'],
      deck: [],
    });

    const score = scoreMomentPlay(state, FX_MIRROR_A.id, 2, options);
    expect(scoreMomentPlay(state, FX_MIRROR_A.id, 2, options)).toEqual(score);
    expect(scoreMomentPlay(structuredClone(state), FX_MIRROR_A.id, 2, options)).toEqual(score);

    // With and without moment candidates the decision is the same winning
    // placement — the rung only adds a decision where the ladder had none.
    const withoutMoment = { ...state, adversaryHand: ['fx-adversary-1'] };
    expect(adversaryDecision(state, options)).toBe('place');
    expect(adversaryDecision(withoutMoment, options)).toBe('place');
    expect(adversaryChoosePlacement(withoutMoment, options)).toEqual(
      adversaryChoosePlacement(state, options),
    );

    // No `Math.random()` enters the moment judgement.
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
      expect(adversaryChooseMoment(momentState, options)?.momentId).toBe(FX_MIRROR_A.id);
      expect(scoreMomentPlay(momentState, FX_MIRROR_A.id, 2, options)?.net).toBe(
        MOMENT_VERDICT_FLIP_WEIGHT * 2 + MOMENT_STRENGTH_DELTA_WEIGHT * 2 + MOMENT_DENIAL_VALUE_WEIGHT,
      );
    } finally {
      Math.random = originalRandom;
    }
  });

  it('honours the AdversaryTurnOptions levers for every moment term (AC3)', () => {
    const state = tieSlotState();
    // tie → win (one step), key doubling +2, named enemy −1 → margin 3, denial 1.
    const baseNet =
      MOMENT_VERDICT_FLIP_WEIGHT + MOMENT_STRENGTH_DELTA_WEIGHT * 3 + MOMENT_DENIAL_VALUE_WEIGHT;

    // The threshold the net must **exceed**.
    expect(
      scoreMomentPlay(state, FX_MIRROR_A.id, 2, fxOptions({ momentThreshold: baseNet - 1 }))
        ?.admissible,
    ).toBe(true);
    expect(
      scoreMomentPlay(state, FX_MIRROR_A.id, 2, fxOptions({ momentThreshold: baseNet }))?.threshold,
    ).toBe(baseNet);
    expect(
      scoreMomentPlay(state, FX_MIRROR_A.id, 2, fxOptions({ momentThreshold: baseNet }))
        ?.admissible,
    ).toBe(false);
    expect(adversaryChooseMoment(state, fxOptions(NO_MOMENT_RUNG))).toBeNull();

    // Each weight scales (or zeroes) its own term and nothing else.
    const noVerdict = scoreMomentPlay(
      state,
      FX_MIRROR_A.id,
      2,
      fxOptions({ momentVerdictFlipWeight: 0 }),
    );
    expect(noVerdict?.verdictValue).toBe(0);
    expect(noVerdict?.net).toBe(
      MOMENT_STRENGTH_DELTA_WEIGHT * 3 + MOMENT_DENIAL_VALUE_WEIGHT * 1,
    );

    const noDelta = scoreMomentPlay(
      state,
      FX_MIRROR_A.id,
      2,
      fxOptions({ momentStrengthDeltaWeight: 0 }),
    );
    expect(noDelta?.strengthDeltaValue).toBe(0);
    expect(noDelta?.net).toBe(MOMENT_VERDICT_FLIP_WEIGHT + MOMENT_DENIAL_VALUE_WEIGHT * 1);

    const debuffState = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id],
      deck: [],
    });
    const noDenial = scoreMomentPlay(
      debuffState,
      FX_MIRROR_A.id,
      2,
      fxOptions({ momentDenialValueWeight: 0 }),
    );
    expect(noDenial?.denialValue).toBe(0);
    expect(noDenial?.net).toBe(
      MOMENT_VERDICT_FLIP_WEIGHT * 2 + MOMENT_STRENGTH_DELTA_WEIGHT * 2,
    );

    const heavyDenial = scoreMomentPlay(
      debuffState,
      FX_MIRROR_A.id,
      2,
      fxOptions({ momentDenialValueWeight: 3 }),
    );
    expect(heavyDenial?.denialValue).toBe(3);
    expect(heavyDenial?.net).toBe(
      MOMENT_VERDICT_FLIP_WEIGHT * 2 + MOMENT_STRENGTH_DELTA_WEIGHT * 2 + 3,
    );

    // The `momentDeck` lever decides which cards are readable.
    expect(
      scoreMomentPlay(
        state,
        FX_MIRROR_A.id,
        2,
        fxOptions({ momentDeck: [FX_SINGLE_A] }),
      ),
    ).toBeNull();
  });

  it('refuses a moment that cannot be played from hand onto that slot (AC1)', () => {
    const options = fxOptions();
    // Slot 2 holds both participants; slot 4 holds an adversary the moment does
    // not name (but whose adult window overlaps the moment year).
    const state = momentPolicyState({
      board: boardWith([
        [2, { player: 'fx-spirit-1', adversary: 'fx-adversary-1' }],
        [4, { adversary: 'fx-adversary-2' }],
      ]),
      hand: [FX_MIRROR_A.id],
      deck: [],
    });

    // The legal candidate is scoreable…
    expect(scoreMomentPlay(state, FX_MIRROR_A.id, 2, options)).not.toBeNull();
    // …and any slot with a legal window/occupancy is priced (slot 4 is an own
    // slot whose ally is not named; the aura still applies to it).
    expect(scoreMomentPlay(state, FX_MIRROR_A.id, 4, options)).not.toBeNull();

    // …while every illegal one is refused:
    // a moment that is not in hand…
    expect(scoreMomentPlay(state, FX_SINGLE_A.id, 2, options)).toBeNull();
    // an unknown moment id…
    expect(scoreMomentPlay(state, 'moment-fixture-unknown', 2, options)).toBeNull();
    // a slot index outside the board…
    expect(scoreMomentPlay(state, FX_MIRROR_A.id, -1, options)).toBeNull();
    expect(scoreMomentPlay(state, FX_MIRROR_A.id, BOARD_SLOT_COUNT, options)).toBeNull();

    // …a slot that already carries a moment (the one-per-slot cap)…
    const carried: readonly BoardSlot[] = state.board.map((slot, index) =>
      index === 2 ? { ...slot, playerMomentId: FX_MIRROR_C.id } : slot,
    );
    const carriedState = { ...state, board: carried };
    expect(scoreMomentPlay(carriedState, FX_MIRROR_A.id, 2, options)).toBeNull();

    // …and a moment whose year cannot join the slot or an enemy-held slot.
    const offYear = momentPolicyState({
      board: boardWith([[4, { adversary: 'fx-adversary-3' }]]),
      hand: [FX_MIRROR_A.id],
      deck: [],
    });
    expect(scoreMomentPlay(offYear, FX_MIRROR_A.id, 4, options)).toBeNull();

    const enemyHeld = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-2' }]]),
      hand: [FX_MIRROR_A.id],
      deck: [],
    });
    expect(scoreMomentPlay(enemyHeld, FX_MIRROR_A.id, 2, options)).toBeNull();

    // With no admissible candidate the chooser reports nothing.
    expect(adversaryChooseMoment({ ...state, adversaryHand: ['fx-adversary-5'] }, options)).toBeNull();
  });
});
