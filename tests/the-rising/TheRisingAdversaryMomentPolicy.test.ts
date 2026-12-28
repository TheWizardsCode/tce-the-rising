/**
 * 1916: The Rising — the adversary's moment decision rule
 * (RISE-0MWJHQYEI008ERIB, parent RISE-0MWJ74NH1007PB8W).
 *
 * Pins the shipped adversary moment policy: the deterministic weighted-score
 * judgement with **mirrored polarity**, the moment rung **strictly below the
 * winning-placement rung**, the overridable weight/threshold levers, and the
 * one-action consumption of a played moment. These specs were originally
 * delivered by the epic's contract-test child and were lost when the face-off
 * refactor (RISE-0MWKP0SOS003607R) removed the shared policy-test file; this
 * slice restores them against the shipped exports.
 *
 * The policy surface exercised:
 *
 * - `MOMENT_VERDICT_FLIP_WEIGHT` (2), `MOMENT_STRENGTH_DELTA_WEIGHT` (1),
 *   `MOMENT_DENIAL_VALUE_WEIGHT` (1), `MOMENT_NET_THRESHOLD` (0);
 * - `scoreMomentPlay(state, momentId, targetFigureId, options?)` →
 *   `MomentPlayScore` | `null`;
 * - `adversaryChooseMoment(state, options?)` → `MomentPlayScore` | `null`
 *   (the rung's chooser: `null` when a winning placement exists or no
 *   candidate is admissible);
 * - `adversaryDecision` returns `'moment'` for a moment round;
 * - `AdversaryTurnOptions` carries the `momentDeck`, `momentVerdictFlipWeight`,
 *   `momentStrengthDeltaWeight`, `momentDenialValueWeight` and `momentThreshold`
 *   levers.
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
  MomentSide,
  Roster,
  Spirit,
} from '../../src/TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  canDraw,
  createInitialState,
  stackMembers,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  MOMENT_DENIAL_VALUE_WEIGHT,
  MOMENT_NET_THRESHOLD,
  MOMENT_STRENGTH_DELTA_WEIGHT,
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

describe('The Rising — the adversary’s moment decision rule (RISE-0MWJHQYEI008ERIB)', () => {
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

  /** A fixture moment card (the adversary's own moments deck). */
  function fxMoment(options: {
    readonly id: string;
    readonly figures: readonly string[];
    readonly value: 1 | 2;
    readonly polarity: MomentPolarity;
  }): MomentCard & { readonly year: number } {
    return {
      id: options.id,
      title: options.id,
      text: `Fixture moment ${options.id}.`,
      figures: options.figures,
      year: 1160,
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
    const state = tieSlotState();
    const options = fxOptions();

    // The four constants ship with documented defaults…
    expect(MOMENT_VERDICT_FLIP_WEIGHT).toBe(2);
    expect(MOMENT_STRENGTH_DELTA_WEIGHT).toBe(1);
    expect(MOMENT_DENIAL_VALUE_WEIGHT).toBe(1);
    expect(MOMENT_NET_THRESHOLD).toBe(0);

    // …and a candidate play reads exactly those defaults. The spirit participant
    // is the denial-shaped target: tie → win (one verdict step), margin +1 and
    // one point of enemy base strength shaved.
    const score = scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', options);
    expect(score).not.toBeNull();
    expect(score?.polarity).toBe('two-person');
    expect(score?.verdictSteps).toBe(1);
    expect(score?.strengthDelta).toBe(1);
    expect(score?.verdictValue).toBe(MOMENT_VERDICT_FLIP_WEIGHT * 1);
    expect(score?.strengthDeltaValue).toBe(MOMENT_STRENGTH_DELTA_WEIGHT * 1);
    expect(score?.denialValue).toBe(MOMENT_DENIAL_VALUE_WEIGHT * 1);
    expect(score?.net).toBe(4);
    expect(score?.threshold).toBe(MOMENT_NET_THRESHOLD);
    expect(score?.admissible).toBe(true);
  });

  it('reads the card’s mirrored polarity as written — both subtypes playable (AC4)', () => {
    const state = tieSlotState();
    const options = fxOptions();

    // ── A two-person moment played on the ADVERSARY participant adds +N: the
    // adversary-favouring reading of the card, mirrored from the player's
    // `momentSignedValue`.
    const own = scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-adversary-1', options);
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
    const enemy = scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', options);
    expect(enemy?.targetSide).toBe('spirit');
    expect(enemy?.signedValue).toBe(-FX_MIRROR_A.value);
    expect(enemy?.outcomeAfter).toBe('adversary');
    expect(enemy?.denialValue).toBe(1);
    expect(enemy?.net).toBe(4);
    expect(enemy?.admissible).toBe(true);

    // ── A single-person moment is positive-only: it adds its value and never
    // reduces, so the adversary-side subtype is playable on the same terms.
    const single = scoreMomentPlay(state, FX_SINGLE_A.id, 'fx-adversary-1', options);
    expect(single?.polarity).toBe('single');
    expect(single?.signedValue).toBe(FX_SINGLE_A.value);
    expect(single?.denialValue).toBe(0);
    expect(single?.outcomeAfter).toBe('adversary');
    expect(single?.admissible).toBe(true);

    // The rung's chooser takes the higher-priced of the two participants — the
    // mirrored reduction (net 4), deterministically.
    expect(adversaryChooseMoment(state, options)?.targetFigureId).toBe('fx-spirit-1');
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

    // The moment really does improve the slot: the loss at slot 2 becomes a tie.
    expect(scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', fxOptions())?.admissible).toBe(
      true,
    );

    // With the moment rung out of reach the ladder's own rungs answer, one at a
    // time: the least-bad placement here…
    expect(adversaryDecision(state, fxOptions(NO_MOMENT_RUNG))).toBe('place');
    expect(adversaryChoosePlacement(state, fxOptions(NO_MOMENT_RUNG))).not.toBeNull();

    // …and the draw rung where a legal draw exists (the same state, one card
    // left to draw) — the draw-while-legal precedence is restored
    // (RISE-0MWO54MO6002FTJP), so the ladder draws rather than places.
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
    const choice = adversaryChooseMoment(state, fxOptions());
    expect(choice?.momentId).toBe(FX_MIRROR_A.id);
    expect(choice?.targetFigureId).toBe('fx-spirit-1');
    expect(choice?.slotIndex).toBe(2);
  });

  it('never passes over a winning placement for a moment (AC2)', () => {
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
    expect(scoreMomentPlay(sameSlot, FX_MIRROR_A.id, 'fx-spirit-1', options)?.admissible).toBe(
      true,
    );
    expect(adversaryDecision(sameSlot, options)).toBe('place');
    expect(adversaryChoosePlacement(sameSlot, options)?.slotIndex).toBe(2);
    expect(adversaryChooseMoment(sameSlot, options)).toBeNull();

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
    expect(scoreMomentPlay(otherSlot, FX_MIRROR_B.id, 'fx-spirit-2', options)?.admissible).toBe(
      true,
    );
    expect(adversaryDecision(otherSlot, options)).toBe('place');
    expect(adversaryChoosePlacement(otherSlot, options)?.slotIndex).toBe(2);
    expect(adversaryChooseMoment(otherSlot, options)).toBeNull();
  });

  it('spends the turn’s single action, replacing draw / play / discard (AC6)', () => {
    const options = fxOptions();

    // A moment in hand is **never** a placement candidate: it cannot open a
    // slot and it is not a figure, so the chooser must not lay it down as a
    // legacy unknown card. This is what keeps the discard rung reachable.
    // Slot 4 also holds the adversary's `fx-adversary-2` (adult window
    // `[1160,1200]`, overlapping the fixture moment's year 1160), so the
    // slot-bound moment is a legal play on a contested slot the adversary
    // already holds; `fx-adversary-5` stays unplaceable.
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

    // The moment improves slot 4 (the spirit figure's 2 → 1, so the adversary's
    // margin rises by one and the shaved strength is priced as denial value), so
    // it takes the turn the discard branch would have spent.
    expect(scoreMomentPlay(discardState, FX_MIRROR_C.id, 'fx-spirit-1', options)?.admissible).toBe(
      true,
    );
    expect(adversaryDecision(discardState, options)).toBe('moment');

    // …and it surfaces exactly one action: one moment, one target (the caller
    // applies the model `play-moment` transition).
    const moment = adversaryChooseMoment(discardState, options);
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

  it('is deterministic from the state and seed, with and without moment candidates (AC3)', () => {
    const options = fxOptions();
    const state = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id, 'fx-adversary-1'],
      deck: [],
    });

    // The same state scores and chooses identically on every call, and a
    // structurally equal clone agrees.
    const score = scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', options);
    expect(scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', options)).toEqual(score);
    expect(scoreMomentPlay(structuredClone(state), FX_MIRROR_A.id, 'fx-spirit-1', options)).toEqual(
      score,
    );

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
      expect(adversaryChooseMoment(momentState, options)?.momentId).toBe(FX_MIRROR_A.id);
      expect(scoreMomentPlay(momentState, FX_MIRROR_A.id, 'fx-spirit-1', options)?.net).toBe(4);
    } finally {
      Math.random = originalRandom;
    }
  });

  it('honours the AdversaryTurnOptions levers for every moment term (AC5)', () => {
    const state = tieSlotState();

    // The threshold the net must **exceed**: 4 is admissible above 3, refused at
    // 4 itself, and a threshold out of reach switches the whole rung off.
    expect(
      scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', fxOptions({ momentThreshold: 3 }))
        ?.admissible,
    ).toBe(true);
    expect(
      scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', fxOptions({ momentThreshold: 4 }))
        ?.threshold,
    ).toBe(4);
    expect(
      scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', fxOptions({ momentThreshold: 4 }))
        ?.admissible,
    ).toBe(false);
    expect(adversaryChooseMoment(state, fxOptions(NO_MOMENT_RUNG))).toBeNull();

    // Each weight scales (or zeroes) its own term and nothing else.
    const noVerdict = scoreMomentPlay(
      state,
      FX_MIRROR_A.id,
      'fx-spirit-1',
      fxOptions({ momentVerdictFlipWeight: 0 }),
    );
    expect(noVerdict?.verdictValue).toBe(0);
    expect(noVerdict?.net).toBe(2);

    const noDelta = scoreMomentPlay(
      state,
      FX_MIRROR_A.id,
      'fx-spirit-1',
      fxOptions({ momentStrengthDeltaWeight: 0 }),
    );
    expect(noDelta?.strengthDeltaValue).toBe(0);
    expect(noDelta?.net).toBe(3);

    const noDenial = scoreMomentPlay(
      state,
      FX_MIRROR_A.id,
      'fx-spirit-1',
      fxOptions({ momentDenialValueWeight: 0 }),
    );
    expect(noDenial?.denialValue).toBe(0);
    expect(noDenial?.net).toBe(3);

    const heavyDenial = scoreMomentPlay(
      state,
      FX_MIRROR_A.id,
      'fx-spirit-1',
      fxOptions({ momentDenialValueWeight: 3 }),
    );
    expect(heavyDenial?.denialValue).toBe(3);
    expect(heavyDenial?.net).toBe(6);

    // The `momentDeck` lever decides which cards are readable: a deck without the
    // moment makes it unknown, exactly as a missing figure card scores `null`.
    expect(
      scoreMomentPlay(
        state,
        FX_MIRROR_A.id,
        'fx-spirit-1',
        fxOptions({ momentDeck: [FX_SINGLE_A] }),
      ),
    ).toBeNull();
  });

  it('refuses a moment that cannot be played from hand onto that figure', () => {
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
    expect(scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-spirit-1', options)).not.toBeNull();
    expect(scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-adversary-1', options)).not.toBeNull();

    // …while every illegal one is refused:
    // a moment that is not in hand…
    expect(scoreMomentPlay(state, FX_SINGLE_A.id, 'fx-adversary-1', options)).toBeNull();
    // an unknown moment id…
    expect(scoreMomentPlay(state, 'moment-fixture-unknown', 'fx-spirit-1', options)).toBeNull();
    // a target that is not on the board…
    expect(scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-adversary-3', options)).toBeNull();
    // a figure on the board that is not one of the moment's participants…
    expect(scoreMomentPlay(state, FX_MIRROR_A.id, 'fx-adversary-2', options)).toBeNull();

    // …and a figure that already carries a moment (one moment per figure).
    const carried: readonly BoardSlot[] = state.board.map((slot, index) =>
      index === 2
        ? { ...slot, playerMomentId: FX_MIRROR_C.id }
        : slot,
    );
    const carriedState = { ...state, board: carried };
    expect(scoreMomentPlay(carriedState, FX_MIRROR_A.id, 'fx-spirit-1', options)).toBeNull();

    // With no admissible candidate the chooser reports nothing.
    expect(adversaryChooseMoment({ ...state, adversaryHand: ['fx-adversary-5'] }, options)).toBeNull();
  });

  // ── Slot-bound moment pricing contract (RISE-0MX0J5QPK006FPCE) ──────────
  //
  // Red-pinned with `it.fails` until the slot-targeted pricing slice lands
  // (RISE-0MV5QQZDD00112QN). The adversary targets a **slot**, pricing the
  // summed allied aura plus the named-enemy debuff (with key-figure doubling),
  // and the winning-placement rung stays above the moment rung.

  type SlotMomentScoreFn = (
    state: RisingState,
    momentId: string,
    slotIndex: number,
    options?: AdversaryTurnOptions,
  ) => MomentPlayScore | null;
  const scoreSlotMoment = scoreMomentPlay as unknown as SlotMomentScoreFn;

  it.fails('prices a slot-bound moment by the summed allied aura plus the named-enemy debuff (AC6)', () => {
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

    const mirror = scoreSlotMoment(state, FX_MIRROR_A.id, 2, options);
    expect(mirror).not.toBeNull();
    expect(mirror?.slotIndex).toBe(2);
    // Key figure fx-adversary-1 doubles 2 → 4 (+2), ally fx-adversary-2 takes
    // +1, named enemy fx-spirit-1 loses 1 → the adversary margin moves by 4.
    expect(mirror?.strengthDelta).toBe(4);

    const single = scoreSlotMoment(state, FX_SINGLE_A.id, 2, options);
    expect(single).not.toBeNull();
    // A single-person moment has no named enemy: key +2 and ally +1 → margin 3.
    expect(single?.strengthDelta).toBe(3);

    const choice = adversaryChooseMoment(state, options);
    expect(choice?.slotIndex).toBe(2);
    expect(choice?.momentId).toBe(FX_MIRROR_A.id);
  });

  it.fails('keeps the winning placement rung above the slot-targeted moment rung (AC6)', () => {
    const options = fxOptions();
    const state = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id, 'fx-adversary-1'],
      deck: [],
    });

    expect(scoreSlotMoment(state, FX_MIRROR_A.id, 2, options)?.admissible).toBe(true);
    expect(adversaryDecision(state, options)).toBe('place');
    expect(adversaryChooseMoment(state, options)).toBeNull();
  });

  it.fails('refuses a slot-targeted moment whose year cannot join the slot or an enemy-held slot (AC6)', () => {
    const options = fxOptions();
    const legal = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-1', adversary: 'fx-adversary-2' }]]),
      hand: [FX_MIRROR_A.id],
      deck: [],
    });
    expect(scoreSlotMoment(legal, FX_MIRROR_A.id, 2, options)).not.toBeNull();

    // fx-adversary-3's window is [1200,1240]; the moment year 1160 cannot join.
    const offYear = momentPolicyState({
      board: boardWith([[4, { adversary: 'fx-adversary-3' }]]),
      hand: [FX_MIRROR_A.id],
      deck: [],
    });
    expect(scoreSlotMoment(offYear, FX_MIRROR_A.id, 4, options)).toBeNull();

    // Slot 2 holds only a spirit: an enemy-held slot a moment cannot contest.
    const enemyHeld = momentPolicyState({
      board: boardWith([[2, { player: 'fx-spirit-2' }]]),
      hand: [FX_MIRROR_A.id],
      deck: [],
    });
    expect(scoreSlotMoment(enemyHeld, FX_MIRROR_A.id, 2, options)).toBeNull();
  });
});
