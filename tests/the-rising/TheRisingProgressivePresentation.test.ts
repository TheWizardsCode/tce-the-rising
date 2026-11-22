/**
 * `progressiveFaceOff` presentation surface (RISE-0MVM8CS9S004ADDS, AC1–AC5).
 *
 * Covers the three pieces the conveyor mechanic added to the presentation
 * layer, and their wiring through the turn controller:
 *
 *   - **Transcript vocabulary (AC3)** — the `immediate-face-off`,
 *     `both-card-vp` and `timeline-shift` events, the `vp-awarded` source
 *     extension and the compatibility of the existing single-source event
 *     shape.
 *   - **Renderer copy (AC1)** — the end-state copy for the new end condition
 *     and the labels that distinguish the both-card award and the shift.
 *   - **Controller cascade (AC1/AC2/AC5)** — a slot-0 placement resolves, the
 *     timeline shifts and the cascade plays beat by beat; under reduced motion
 *     the whole sequence collapses to one tick while the transcript stays
 *     complete (no lost events).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

// The controller/renderer/animator modules import Phaser and the shared `@ui`
// primitives, which cannot load in the Node unit project. Mock them exactly as
// the existing controller integration suite does: the pure rules and the
// transcript stay real, and only inert display primitives are stubbed.
vi.mock('phaser', () => ({ default: {} }));
vi.mock('@ui', () => ({
  createDragDropManager: vi.fn(() => ({
    registerDraggable: vi.fn(),
    registerDropZone: vi.fn(),
    unregisterDraggable: vi.fn(),
    unregisterDropZone: vi.fn(),
    destroy: vi.fn(),
  })),
}));

import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  createInitialState,
  topOfStack,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  resolveImmediateFaceOffs,
  type LoopBoard,
} from '../../src/TheRisingRules';
import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
import {
  TheRisingTranscriptRecorder,
  type TheRisingTranscriptEvent,
} from '../../src/TheRisingTranscript';
import {
  RISING_BOARD_CARD_OFFSET,
  RISING_BOTH_CARD_VP_LABEL,
  RISING_TIMELINE_SHIFT_LABEL,
  repaintStrengthBadgeOn,
  risingEndStateCopy,
  risingEndStateTitle,
  type StrengthBadgeContainerLike,
} from '../../src/scenes/TheRisingRenderer';
import {
  BADGE_COLOURS,
  BADGE_DAMAGED_STROKE_COLOUR,
  BADGE_NUMERAL_COLOURS,
} from '../../src/scenes/TheRisingCardFace';
import { TheRisingTurnController } from '../../src/scenes/TheRisingTurnController';
import {
  RISING_CASCADE_HOLD,
  RISING_CASCADE_STEP_INTERVAL,
  RISING_DISCARD_REVEAL_MS,
  RISING_TIMELINE_SHIFT_DURATION,
  cascadeReleaseOffset,
  cascadeStepOffset,
  type DiscardToPileOptions,
} from '../../src/scenes/TheRisingAnimator';
import {
  RISING_ARENA_ADVERSARY_ROW_Y,
  RISING_ARENA_BACKDROP_DEPTH,
  RISING_ARENA_CLEAR_FADE_DURATION,
  RISING_ARENA_PLAYER_ROW_Y,
  RISING_ARENA_REVEAL_FADE_DURATION,
  RISING_ARENA_ROW_DEPTH,
  RISING_CARD_RAISE_DEPTH,
  RISING_DISCARD_FLIGHT_DEPTH,
  RISING_FACE_OFF_DEPTH,
  RISING_HAND_DEPTH,
  RISING_HAND_DEPTH_STEP,
  RISING_HAND_TURN_DEPTH,
  RISING_HELPER_TUCK_BADGE_DEPTH,
  RISING_HELPER_TUCK_DEPTH,
  RISING_SLOT_DEPTH,
  RISING_SLOT_TARGET_CHEVRON_DEPTH,
  RISING_SLOT_TARGET_GLOW_DEPTH,
  arenaFadeFitsBudget,
} from '../../src/scenes/TheRisingConstants';
import {
  THE_RISING_LAYOUT,
  THE_RISING_VIEWPORT,
  arenaRowCentres,
  createTheRisingLayout,
  resolveZoneBounds,
} from '../../src/scenes/TheRisingLayoutAdapter';
import {
  PROGRESSION_MECHANICS,
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';
import {
  resetTimelineVictoryOverride,
  setTimelineVictoryOverride,
} from '../../src/TheRisingTimelineVictory';
import { pinLegacyAttrition } from './attritionConditioning';
import { pinLegacySupportSweep } from './supportSweepConditioning';
import {
  resetFaceOffSupportSweepOverride,
  setFaceOffSupportSweepOverride,
} from '../../src/TheRisingSupportSweep';
import { pinLegacyLoserAttenuation } from './loserAttenuationConditioning';
import {
  setSlot0ShiftOverride,
} from '../../src/TheRisingSlot0Shift';
import { pinLegacySlotZeroShift } from './slot0ShiftConditioning';
import {
  ARENA_FIXTURE_SLOT,
  arenaDecidedWithSupportState,
  arenaLostState,
  arenaRoleTieSlotZeroState,
  arenaTieState,
  arenaTieWithSupportState,
  arenaWonState,
  expectArenaStep,
} from './arenaStandOffFixtures';

// The support-sweep ruleset (RISE-0MW0VQ6NL0017E5T) defaults **on**, but its
// immediate-path fold lands in RISE-0MW3FPMTK004KAT5 (state layer), so this
// suite pins the **legacy** ruleset (RISE-0MW3FPM1C000N7T6): without the pin a
// step record that sweeps a supporter is rejected by the `resolve-slot` fold
// and the cascade is lost, which rewrites the cadence/behaviour this suite
// encodes. Remove the pin once the fold carries swept supporters.
pinLegacySupportSweep();
pinLegacyAttrition();
pinLegacyLoserAttenuation();


/** A board card literal for the pure immediate-resolution resolver. */
function card(
  cardId: string,
  side: 'player' | 'adversary',
  slotIndex: number,
  strength: number,
  deathYear: number,
): LoopBoard['cards'][number] {
  // A shared birth year keeps every fixture pair inside one adult window, so
  // the coexistence rule never voids the contest (that rule has its own suite).
  return { cardId, side, slotIndex, stackIndex: 0, strength, deathYear, birthYear: 1000 };
}

function board(cards: LoopBoard['cards']): LoopBoard {
  return { cards };
}

/** A round-trip-safe transcript event list for assertions. */
function eventTypes(events: readonly TheRisingTranscriptEvent[]): string[] {
  return events.map((event) => event.type);
}

// ── AC3: transcript vocabulary ─────────────────────────────

describe('arena controller orchestration (RISE-0MWGQMF08001EN5V, parent AC1/AC4)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  /**
   * A slot-2 contest whose winner keeps its slot: placing john-de-courcy (3)
   * into slot 2 beats king-john (3) on support, so there is a live foe pair for
   * the arena to stage, plus a supporting card on each side for the rows.
   */
  function arenaState(): RisingState {
    const base = createInitialState({
      seed: 'arena-orchestration',
      drawDeck: ['diarmait-mac-murchada'],
      startingHand: [],
      adversaryDeck: [],
      adversaryHand: [],
    });
    const board: BoardSlot[] = base.board.map((_slot, index) => {
      if (index === 1) {
        return { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] };
      }
      if (index === 2) {
        return { player: [], adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }] };
      }
      if (index === 3) {
        return {
          player: [{ spiritId: 'richard-de-clare-strongbow', eraId: 'norman-lordship', year: 1150 }],
          adversary: [],
        };
      }
      return { player: [], adversary: [] };
    });
    return { ...base, board, hand: ['john-de-courcy'], playerVp: 0, adversaryVp: 0 };
  }

  it('presents a decided step through the arena — reveal, weakest-first duels, then the clear (AC1/AC2)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(arenaState(), false, true);
    harness.view.boardSprite = { x: 200, y: 300, setVisible: vi.fn() } as never;

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);
    const stepBeat = harness.beats.find((beat) => beat.offset === 0);
    expect(stepBeat).toBeTruthy();
    stepBeat!.fn();

    // The stage reveals with the composed row lifts — never the in-place duel.
    expect(harness.animator.stageReveal).toHaveBeenCalledTimes(1);
    const reveal = (harness.animator.stageReveal as unknown as ReturnType<typeof vi.fn>)
      .mock.calls[0]![0] as { lifts: Array<{ to: { x: number; y: number } }> };
    expect(reveal.lifts.length).toBeGreaterThan(0);
    expect(harness.animator.duelExchange).not.toHaveBeenCalled();

    // The weakest-first sequence is derived from the same record the rules
    // settled, and it repeats until the recorded resolution is complete.
    expect(harness.animator.duelPairs).toHaveBeenCalledTimes(1);
    const duels = (harness.animator.duelPairs as unknown as ReturnType<typeof vi.fn>)
      .mock.calls[0]![0] as { sequence: { pairs: Array<{ attackerCardId: string; defenderCardId: string }>; tie: boolean } };
    expect(duels.sequence.tie).toBe(false);
    expect(duels.sequence.pairs.length).toBeGreaterThan(0);

    // The stage then clears and the survivors return to their slots.
    expect(harness.animator.stageClear).toHaveBeenCalledTimes(1);
    const clear = (harness.animator.stageClear as unknown as ReturnType<typeof vi.fn>)
      .mock.calls[0]![0] as { returns: unknown[] };
    expect(Array.isArray(clear.returns)).toBe(true);
  });

  it('still presents the face-off indication and audio around the arena (AC5)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(arenaState(), false, true);
    harness.view.boardSprite = { x: 200, y: 300, setVisible: vi.fn() } as never;
    harness.controller.handleHandCardClick(0);
    harness.controller.handleBoardSlotClick(2);
    harness.beats.find((beat) => beat.offset === 0)!.fn();

    // The face-off indication panel the player already knows still fires around
    // the arena (the harness paints no panel container, so the reveal hook has
    // nothing to animate — the panel request itself is the wiring under test).
    expect(harness.renderer.showFaceOffIndication).toHaveBeenCalled();
  });

  it('presents the arena statically under reduced motion — no travel, still complete (AC1/AC2)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(arenaState(), true, true);
    harness.view.boardSprite = { x: 200, y: 300, setVisible: vi.fn() } as never;
    harness.controller.handleHandCardClick(0);
    harness.controller.handleBoardSlotClick(2);
    // Under reduced motion the whole sequence lands on the commit tick, so no
    // beat has to be fired by hand — the arena still presents.
    for (const beat of harness.beats) beat.fn();

    // The stage still presents (reveal + clear) and the sequence settles on the
    // same tick; the audio snap the previous contract provided still plays.
    // TODO(RISE-0MWR0QDFW002I4LZ, parent RISE-0MWQZDKGO003V7VD): the routing
    // child re-hosts the reduced-motion audio on `popVp` + `attackCard` once
    // `playCascadeStep` stops being reachable; rewrite this pin with it.
    expect(harness.animator.stageReveal).toHaveBeenCalledTimes(1);
    expect(harness.animator.duelPairs).toHaveBeenCalledTimes(1);
    expect(harness.animator.stageClear).toHaveBeenCalledTimes(1);
    expect(harness.animator.playCascadeStep).toHaveBeenCalledTimes(1);
    expect(harness.animator.duelExchange).not.toHaveBeenCalled();
  });

  it('falls back to the in-place beat when the renderer paints no arena', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(arenaState());
    harness.view.boardSprite = { x: 200, y: 300 } as never;
    harness.controller.handleHandCardClick(0);
    harness.controller.handleBoardSlotClick(2);
    harness.beats.find((beat) => beat.offset === 0)!.fn();

    // TODO(RISE-0MWR0QDFW002I4LZ, parent RISE-0MWQZDKGO003V7VD): rewrite this
    // pin so a renderer that cannot stage the arena settles statically with no
    // in-place beat; the routing child deletes the legacy fallback this spec
    // currently asserts and reuses `expectNoInPlaceBeat` here.
    // No arena painted: the legacy in-place beat still presents the step (the
    // harness renders no duel sprites, so the legacy lunge beat carries it).
    expect(harness.animator.stageReveal).not.toHaveBeenCalled();
    expect(
      (harness.animator.duelExchange as unknown as ReturnType<typeof vi.fn>).mock.calls.length
      + (harness.animator.playCascadeStep as unknown as ReturnType<typeof vi.fn>).mock.calls.length,
    ).toBeGreaterThan(0);
  });
});

// ── Arena stand-off outcome matrix (parent RISE-0MWQZDKGO003V7VD AC6) ────
//
// The parent item makes every stand-off present through the arena. This block
// stages one fixture per outcome class (`./arenaStandOffFixtures`) and pins the
// sequence the arena already routes today — reveal → weakest-first duels →
// clear, with no in-place beat — for the decided classes (won, lost,
// decided-with-support). The tie classes are staged and validated for their
// draw semantics here; their arena routing lands with the routing child
// `RISE-0MWR0QDFW002I4LZ`, which reuses `expectArenaStep` rather than copying
// it.

describe('arena stand-off outcome matrix (parent RISE-0MWQZDKGO003V7VD AC6, RISE-0MWR0QCA6007ZCKL)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  /** The decided classes the arena routes today, with their expected winner. */
  const DECIDED_CLASSES = [
    { outcomeClass: 'won', fixture: arenaWonState, slotIndex: ARENA_FIXTURE_SLOT, outcome: 'player' },
    { outcomeClass: 'lost', fixture: arenaLostState, slotIndex: ARENA_FIXTURE_SLOT, outcome: 'adversary' },
    { outcomeClass: 'decided-with-support', fixture: arenaDecidedWithSupportState, slotIndex: ARENA_FIXTURE_SLOT, outcome: 'player' },
  ] as const;

  it.each(DECIDED_CLASSES)(
    '$outcomeClass presents exactly one arena sequence and no in-place beat',
    ({ outcomeClass, fixture, slotIndex, outcome }) => {
      setProgressionMechanicOverride('progressiveFaceOff');
      const harness = makeProgressiveHarness(fixture(), false, true);
      harness.view.boardSprite = { x: 200, y: 300, setVisible: vi.fn() } as never;

      expect(harness.controller.handleHandCardClick(0).legal, `${outcomeClass}: hand click`).toBe(true);
      expect(harness.controller.handleBoardSlotClick(slotIndex).legal, `${outcomeClass}: slot click`).toBe(true);
      const step = harness.controller.lastImmediateResolution?.steps[0];
      expect(step?.outcome, `${outcomeClass}: resolved outcome`).toBe(outcome);

      // Fire the step's beat: the arena sequence runs fire-and-forget inside it.
      const stepBeat = harness.beats.find((beat) => beat.offset === cascadeStepOffset(0));
      expect(stepBeat, `${outcomeClass}: step beat`).toBeTruthy();
      stepBeat!.fn();

      expectArenaStep(harness, outcomeClass);
    },
  );

  it('stages both sides\' supporters in the rows for a decided-with-support step', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(arenaDecidedWithSupportState(), false, true);
    harness.view.boardSprite = { x: 200, y: 300, setVisible: vi.fn() } as never;
    harness.controller.handleHandCardClick(0);
    harness.controller.handleBoardSlotClick(ARENA_FIXTURE_SLOT);
    harness.beats.find((beat) => beat.offset === cascadeStepOffset(0))!.fn();

    const reveal = (harness.animator.stageReveal as unknown as ReturnType<typeof vi.fn>)
      .mock.calls[0]![0] as { lifts: Array<{ to: { x: number; y: number } }> };
    // The contesting pair **and** both supporters lift into the rows, so the
    // supported contest is never presented as a bare duel.
    expect(reveal.lifts.length).toBeGreaterThanOrEqual(4);
  });
});

describe('arena stand-off tie fixtures resolve their draw semantics (RISE-0MWR0QCA6007ZCKL)', () => {
  pinLegacySlotZeroShift();
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  function resolveFixture(
    fixture: () => RisingState,
    slotIndex: number,
  ): ReturnType<typeof makeProgressiveHarness> {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(fixture());
    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(slotIndex).legal).toBe(true);
    return harness;
  }

  it('resolves an exact tie that awards nobody', () => {
    const harness = resolveFixture(arenaTieState, ARENA_FIXTURE_SLOT);
    const step = harness.controller.lastImmediateResolution?.steps[0];
    expect(step).toMatchObject({
      outcome: 'tie',
      winner: null,
      loser: null,
      shifted: false,
      playerVp: 0,
      adversaryVp: 0,
    });
    expect(harness.current.playerVp).toBe(0);
    expect(harness.current.adversaryVp).toBe(0);
  });

  it('resolves a tie-with-support where both sides\' helpers contribute to a tied total', () => {
    const harness = resolveFixture(arenaTieWithSupportState, ARENA_FIXTURE_SLOT);
    const step = harness.controller.lastImmediateResolution?.steps[0];
    expect(step?.outcome).toBe('tie');
    expect(step?.playerSupport.helpers.map((helper) => helper.cardId))
      .toEqual(['diarmait-mac-murchada']);
    expect(step?.adversarySupport.helpers.map((helper) => helper.cardId))
      .toEqual(['henry-ii']);
    expect(step?.playerTotal).toBe(4);
    expect(step?.playerTotal).toBe(step?.adversaryTotal);
    expect(harness.current.playerVp).toBe(0);
    expect(harness.current.adversaryVp).toBe(0);
  });

  it('resolves a role tie in slot 0 that also shifts', () => {
    const harness = resolveFixture(arenaRoleTieSlotZeroState, 0);
    const step = harness.controller.lastImmediateResolution?.steps[0];
    expect(step).toMatchObject({ outcome: 'tie', slotIndex: 0, shifted: true });
    expect(harness.current.playerVp).toBe(0);
    expect(harness.current.adversaryVp).toBe(0);
  });
});

describe('arena stand-off presentation fixtures — reduced motion and non-arena (RISE-0MWR0QCA6007ZCKL)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('presents the arena statically for a decided-with-support step under reduced motion', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(arenaDecidedWithSupportState(), true, true);
    harness.view.boardSprite = { x: 200, y: 300, setVisible: vi.fn() } as never;
    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);

    // Under reduced motion the whole sequence lands on the commit tick: no beat
    // is scheduled, yet the arena still presents statically.
    expect(harness.beats).toHaveLength(0);
    expect(harness.animator.stageReveal).toHaveBeenCalledTimes(1);
    expect(harness.animator.duelPairs).toHaveBeenCalledTimes(1);
    expect(harness.animator.stageClear).toHaveBeenCalledTimes(1);
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
  });

  it('stages a non-arena harness with no arena bands or backdrop hooks', () => {
    const harness = makeProgressiveHarness(arenaDecidedWithSupportState());
    const layout = harness.renderer.getLayout() as { arena?: unknown };
    expect(layout.arena).toBeUndefined();
    const renderer = harness.renderer as unknown as Record<string, unknown>;
    expect(renderer.revealArenaBackdrop).toBeUndefined();
    expect(renderer.hideArenaBackdrop).toBeUndefined();

    // The non-arena harness still resolves; its no-in-place settlement lands
    // with the routing child RISE-0MWR0QDFW002I4LZ once the legacy beat is gone.
    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(ARENA_FIXTURE_SLOT).legal).toBe(true);
    expect(harness.controller.lastImmediateResolution?.steps[0]?.outcome).toBe('player');
  });
});

describe('in-place removed-card exit beat (parent AC1/AC2/AC3/AC4, test slice RISE-0MWOW4QR5005JGXL)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
    resetFaceOffSupportSweepOverride();
  });

  /**
   * A slot-2 contest the player wins with a live winner and a removed loser:
   * placing john-de-courcy (3) into slot 2 beats king-john (3) on support, so
   * king-john leaves the board and john-de-courcy survives — a decided step
   * the in-place path presents. henry-ii sits adjacent at slot 1, so turning
   * the support-sweep ruleset on sweeps it with its losing champion.
   */
  function inPlaceLossState(): RisingState {
    const base = createInitialState({
      seed: 'in-place-exit-beat',
      drawDeck: ['diarmait-mac-murchada'],
      startingHand: [],
      adversaryDeck: ['henry-ii'],
      adversaryHand: [],
    });
    const board: BoardSlot[] = base.board.map((_slot, index) => {
      if (index === 1) {
        return { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] };
      }
      if (index === 2) {
        return { player: [], adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }] };
      }
      if (index === 3) {
        return {
          player: [{ spiritId: 'richard-de-clare-strongbow', eraId: 'norman-lordship', year: 1150 }],
          adversary: [],
        };
      }
      return { player: [], adversary: [] };
    });
    return { ...base, board, hand: ['john-de-courcy'], playerVp: 0, adversaryVp: 0 };
  }

  /**
   * A slot-2 `instantFaceOff` contest the player wins: the loser (strongbow)
   * has a `discard` disposal and so gets a disposal flight, while the winner
   * (richard-de-clare-strongbow) leaves for the deck bottom with no flight.
   */
  function disposalLossState(): RisingState {
    const base = createInitialState({
      seed: 'in-place-exit-beat-disposal',
      drawDeck: ['diarmait-mac-murchada'],
      startingHand: [],
      adversaryDeck: ['henry-ii'],
      adversaryHand: [],
    });
    const board: BoardSlot[] = base.board.map((_slot, index) => {
      if (index === 2) {
        return { player: [], adversary: [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }] };
      }
      if (index === 4) {
        return { player: [], adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }] };
      }
      return { player: [], adversary: [] };
    });
    return {
      ...base,
      board,
      hand: ['richard-de-clare-strongbow'],
      playerVp: 0,
      adversaryVp: 0,
    };
  }

  /**
   * A card the exit beat can fade: a plain transform with the pose writes the
   * shipped crumble (and its reduced-motion hide) perform.
   */
  function exitCard(x: number, y: number): {
    x: number;
    y: number;
    alpha: number;
    setScale: ReturnType<typeof vi.fn>;
    setVisible: ReturnType<typeof vi.fn>;
  } {
    return { x, y, alpha: 1, setScale: vi.fn(), setVisible: vi.fn() };
  }

  /** The `crumbleCards` targets the controller asked the animator to fade. */
  function crumpledTargets(
    harness: ReturnType<typeof makeProgressiveHarness>,
  ): Array<{ x: number; y: number }> {
    const mock = harness.animator.crumbleCards as unknown as ReturnType<typeof vi.fn>;
    return mock.mock.calls.flatMap(
      ([cards]) => cards as Array<{ x: number; y: number }>,
    );
  }

  it('fades the removed loser where it stood, and never the survivor (AC1/AC2/AC5)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(inPlaceLossState());
    // No live winner sprite: the decided step degrades to the legacy beat and
    // the shared `finishStepPresentation` tail — the in-place path the exit
    // beat must cover.
    harness.view.boardSprite = undefined;
    const loser = exitCard(200, 340);
    const survivor = exitCard(200, 260);
    harness.view.cardSprites.set('adversary:king-john', loser);
    harness.view.cardSprites.set('player:john-de-courcy', survivor);

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);
    const step = harness.controller.lastImmediateResolution?.steps[0];
    // Fixture guard: the record removes the defender, not the winner.
    expect(step?.outcome).toBe('player');
    expect(step?.removedCardIds).toContain('king-john');
    expect(step?.removedCardIds).not.toContain('john-de-courcy');
    harness.fireBeats();

    // The removed loser leaves with the paired defender's crumble …
    expect(crumpledTargets(harness)).toEqual([loser]);
    // … and a card the record keeps is never faded.
    expect(crumpledTargets(harness)).not.toContain(survivor);
  });

  it('only fades removed cards without a disposal flight; a flown loser is not also faded (AC3)', () => {
    setProgressionMechanicOverride('instantFaceOff');
    const harness = makeProgressiveHarness(disposalLossState());
    // Both removed cards are resolvable — so a blanket fade would show — but
    // only the loser receives a `discard` disposal flight. The winner's deck
    // disposal has no flight, so it is the one the exit beat must cover.
    const flown = exitCard(220, 340);
    const deckWinner = exitCard(220, 260);
    harness.view.disposable.set('adversary:strongbow', flown);
    harness.view.cardSprites.set('adversary:strongbow', flown);
    harness.view.cardSprites.set('player:richard-de-clare-strongbow', deckWinner);

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);
    const step = harness.controller.lastImmediateResolution?.steps[0];
    // Fixture guard: the loser is the discarding side; the winner goes to deck.
    expect(step?.disposals).toEqual([
      { cardId: 'richard-de-clare-strongbow', side: 'player', destination: 'deck' },
      { cardId: 'strongbow', side: 'adversary', destination: 'discard' },
    ]);
    harness.fireBeats();

    // The loser leaves by flight, exactly as it does today …
    expect(harness.animator.discardToPile).toHaveBeenCalledTimes(1);
    // … and the exit beat covers only the flightless winner, never the flown
    // card (one card, one exit — never both beats).
    expect(crumpledTargets(harness)).toEqual([deckWinner]);
    expect(crumpledTargets(harness)).not.toContain(flown);
  });

  it('keeps the tie\'s mutual-destruction beat and adds no fade to it (AC3)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(tiedContestState(2));
    // Both tied cards are resolvable, so a blanket fade would be visible.
    harness.view.cardSprites.set('player:john-de-courcy', exitCard(200, 260));
    harness.view.cardSprites.set('adversary:william-de-burgh', exitCard(200, 340));

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);
    expect(harness.controller.lastImmediateResolution?.steps[0]?.outcome).toBe('tie');
    harness.fireBeats();

    // A drawn duel keeps today's beat: the mutual destruction, untouched by
    // the new exit beat (the new beat only fills the decided-step gaps).
    expect(harness.animator.playTieRemoval).toHaveBeenCalledTimes(1);
    expect(harness.animator.crumbleCards).not.toHaveBeenCalled();
  });

  it('fades a swept supporter on the decided duel path, but not the duel defender (AC1/AC2)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    // The producer's support-sweep ruleset removes the losing champion's
    // contributing neighbour with it. The suite pins the legacy ruleset at
    // module scope, so this nested block turns the sweep on for its specs.
    setFaceOffSupportSweepOverride(true);
    const harness = makeProgressiveHarness(inPlaceLossState());
    // A live winner stages the duel; the loser's ghost is the duel defender.
    harness.view.boardSprite = { x: 200, y: 260 };
    const swept = exitCard(100, 300);
    const defender = exitCard(200, 340);
    harness.view.cardSprites.set('adversary:henry-ii', swept);
    harness.view.cardSprites.set('adversary:king-john', defender);
    // Deferred tucks report themselves so the duel starts, as the duel
    // sequencing suite does.
    const tuck = harness.animator.tuckHelpers as unknown as ReturnType<typeof vi.fn>;
    tuck.mockImplementation((options: {
      deferReturn?: boolean;
      onTucked?: () => void;
      onComplete?: () => void;
    }) => {
      if (options.deferReturn) {
        options.onTucked?.();
        return () => options.onComplete?.();
      }
      options.onComplete?.();
      return undefined;
    });

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);
    const step = harness.controller.lastImmediateResolution?.steps[0];
    // Fixture guard: the sweep removes the losing champion **and** its
    // contributing neighbour; the winner and its own supporter stay.
    expect(step?.outcome).toBe('player');
    expect(step?.removedCardIds).toEqual(
      expect.arrayContaining(['king-john', 'henry-ii']),
    );
    expect(step?.removedCardIds).not.toContain('john-de-courcy');

    harness.fireBeats();

    // The duel itself crumbles its defender; the new beat adds only the swept
    // supporter, so the defender is never double-faded.
    expect(harness.animator.duelExchange).toHaveBeenCalledTimes(1);
    expect(crumpledTargets(harness)).toEqual([swept]);
    expect(crumpledTargets(harness)).not.toContain(defender);
  });

  it('adds no travel under reduced motion: the settled repaint carries the removal (AC4)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(inPlaceLossState(), true);
    harness.view.cardSprites.set('adversary:king-john', exitCard(200, 340));

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);

    // No beat is scheduled under reduced motion; the removal is painted by the
    // settled repaint on the commit tick, so the new exit beat adds nothing
    // that travels or tweens.
    expect(harness.beats).toHaveLength(0);
    expect(harness.animator.crumbleCards).not.toHaveBeenCalled();
    expect(harness.animator.duelExchange).not.toHaveBeenCalled();
    expect(topOfStack(harness.current.board, 2, 'adversary')).toBeFalsy();
  });
});

describe('arena parity and truthful repaint (RISE-0MWGQIYRE002VC0W, parent AC3/AC6)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  /** A slot-2 contest with a live winner and a supported losing stack. */
  function contestState(): RisingState {
    const base = createInitialState({
      seed: 'arena-parity',
      drawDeck: ['diarmait-mac-murchada'],
      startingHand: [],
      adversaryDeck: [],
      adversaryHand: [],
    });
    const board: BoardSlot[] = base.board.map((_slot, index) => {
      if (index === 1) {
        return { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] };
      }
      if (index === 2) {
        return { player: [], adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }] };
      }
      if (index === 3) {
        return {
          player: [{ spiritId: 'richard-de-clare-strongbow', eraId: 'norman-lordship', year: 1150 }],
          adversary: [],
        };
      }
      return { player: [], adversary: [] };
    });
    return { ...base, board, hand: ['john-de-courcy'], playerVp: 0, adversaryVp: 0 };
  }

  /**
   * Parent AC6 parity — the staged arena is **presentation only**: the settled
   * board, both VP totals and the whole transcript are byte-identical to the
   * un-staged resolution of the same placement.
   */
  it('lands exactly on the un-staged outcome — board, VP and transcript unchanged (AC3)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');

    const play = (arena: boolean) => {
      const harness = makeProgressiveHarness(contestState(), false, arena);
      harness.view.boardSprite = { x: 200, y: 300, setVisible: vi.fn() } as never;
      harness.controller.handleHandCardClick(0);
      harness.controller.handleBoardSlotClick(2);
      for (const beat of harness.beats) beat.fn();
      return harness;
    };

    const staged = play(true);
    // The arena really ran for the staged run.
    expect(staged.animator.stageReveal).toHaveBeenCalledTimes(1);
    expect(staged.animator.duelPairs).toHaveBeenCalledTimes(1);
    expect(staged.animator.stageClear).toHaveBeenCalledTimes(1);

    const worldOf = (harness: ReturnType<typeof play>) => {
      const state = harness.current;
      return {
        board: JSON.parse(JSON.stringify(state.board)),
        playerVp: state.playerVp,
        adversaryVp: state.adversaryVp,
        hand: [...state.hand],
        drawDeck: [...state.drawDeck],
        adversaryHand: [...state.adversaryHand],
        adversaryDeck: [...state.adversaryDeck],
        phase: state.phase,
        transcript: harness.transcript.getTranscript().events.map((event) => JSON.stringify(event)),
      };
    };

    // The non-arena run is the reference: the same placement, the in-place beat.
    const reference = play(false);
    expect(reference.animator.stageReveal).not.toHaveBeenCalled();

    expect(worldOf(staged)).toEqual(worldOf(reference));
  });

  /**
   * Parent AC3 truthfulness — every pair's attacker is painted at its **true**
   * recorded strength (never an invented reduction) and every defender at zero,
   * which is exactly what the duel beat's repaint hook receives.
   */
  it('paints each victor at its true recorded strength and each loser at zero (AC1)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(contestState(), false, true);
    harness.view.boardSprite = { x: 200, y: 300, setVisible: vi.fn() } as never;
    harness.controller.handleHandCardClick(0);
    harness.controller.handleBoardSlotClick(2);
    harness.beats.find((beat) => beat.offset === 0)!.fn();

    const duels = (harness.animator.duelPairs as unknown as ReturnType<typeof vi.fn>)
      .mock.calls[0]![0] as {
        sequence: {
          pairs: Array<{
            attackerCardId: string;
            defenderCardId: string;
            attackerFinalStrength: number;
            defenderFinalStrength: number;
          }>;
        };
      };
    const step = harness.controller.lastImmediateResolution!.steps[0]!;
    // The player won the contest, so every pair attacks with the player's cards
    // and the record's own members carry the displayed strengths the fight
    // paints, with the recorded losers falling to zero.
    // Every winning-row card — the contesting stack members **and** the
    // supporting cards — carries its own truthful strength in the record.
    const playerStrengths = new Map<string, number>([
      ...step.playerMembers.map((member) => [member.cardId, member.strength] as const),
      ...step.playerSupport.helpers.map((helper) => [helper.cardId, helper.strength] as const),
    ]);
    for (const pair of duels.sequence.pairs) {
      expect(pair.attackerFinalStrength).toBe(playerStrengths.get(pair.attackerCardId));
      expect(pair.defenderFinalStrength).toBe(0);
    }
    // Legacy attrition is off in this fixture, so the winner pays nothing and
    // every repainted value is the composed strength — no invented reduction.
    expect(duels.sequence.pairs.length).toBeGreaterThan(0);
  });
});

describe('progressiveFaceOff transcript vocabulary (AC3)', () => {
  // The two legacy vocabulary pieces — the `both-card-vp` award and the
  // `timeline-shift` event — only exist when the slot-0 shift flag is on, and
  // the cascade tests below pin that shift behaviour, so the whole block runs
  // behind the flag override (RISE-0MWJ8K6TZ006UY94 AC3); the flag-off shape
  // is pinned right after this block.
  pinLegacySlotZeroShift();

  it('records the slot-0 both-card resolution, its award and the timeline shift', () => {
    // The player's card (strength 3) contests an adversary (strength 1) in
    // slot 0: the winner scores both cards, both leave and the timeline
    // compacts to the front.
    const resolution = resolveImmediateFaceOffs(
      board([card('p0', 'player', 0, 3, 1100), card('a0', 'adversary', 0, 1, 1200)]),
      { side: 'player', slotIndex: 0 },
    );
    const state = createInitialState({ seed: 'progressive-transcript' });
    const recorder = new TheRisingTranscriptRecorder(state);

    recorder.recordImmediateResolution(state.turn, resolution, {
      direction: 'player-play',
      startingPlayerVp: 2,
      startingAdversaryVp: 5,
    });

    expect(eventTypes(recorder.getTranscript().events)).toEqual([
      'immediate-face-off',
      'vp-awarded',
      'both-card-vp',
      'timeline-shift',
    ]);
    const [faceOff, award, bothCard, shift] = recorder.getTranscript().events as [
      TheRisingTranscriptEvent & { [key: string]: unknown },
      TheRisingTranscriptEvent & { [key: string]: unknown },
      TheRisingTranscriptEvent & { [key: string]: unknown },
      TheRisingTranscriptEvent & { [key: string]: unknown },
    ];

    // The immediate face-off carries the battle and its slot-0 nature.
    expect(faceOff).toMatchObject({
      type: 'immediate-face-off',
      slotIndex: 0,
      spiritId: 'p0',
      adversaryId: 'a0',
      playerWon: true,
      loser: 'adversary',
      loserCardId: 'a0',
      bothCardVp: true,
      shifted: true,
      cascadeStep: 0,
      direction: 'player-play',
    });

    // The award keeps the existing single-source shape — only the source grew.
    expect(Object.keys(award).sort()).toEqual(
      ['adversaryVpTotal', 'amount', 'playerVpTotal', 'side', 'source', 'turn', 'type'],
    );
    expect(award).toMatchObject({
      type: 'vp-awarded',
      side: 'player',
      amount: 4, // loser strength 1 + own strength 3
      source: 'slot-0-both-card',
      playerVpTotal: 6, // 2 starting + 4
      adversaryVpTotal: 5,
    });

    // The both-card detail names both scored cards and the own-card award.
    expect(bothCard).toMatchObject({
      type: 'both-card-vp',
      slotIndex: 0,
      side: 'player',
      winnerCardId: 'p0',
      loserCardId: 'a0',
      ownStrengthVp: 3,
      playerVpTotal: 6,
      adversaryVpTotal: 5,
      cascadeStep: 0,
    });

    // The shift records the cleared slot-0 cards and the vacated last slot.
    expect(shift).toMatchObject({
      type: 'timeline-shift',
      cascadeStep: 0,
      clearedCardIds: ['p0', 'a0'],
      vacatedSlot: BOARD_SLOT_COUNT - 1,
      cascaded: false,
    });
  });

  it('records a step with a same-side neighbour, the face-off event carries the support read-out (parent AC5)', () => {
    // The player's slot-0 champion (3) is backed by a strength-1 neighbour at
    // slot 1: support ceil(1/2) = 1; the adversary has no helpers. The
    // transcript event must carry the same per-side support data as the step
    // so the renderer and tests read one authoritative source.
    const resolution = resolveImmediateFaceOffs(
      board([
        card('p0', 'player', 0, 3, 1100),
        card('p1', 'player', 1, 1, 1200),
        card('a0', 'adversary', 0, 1, 1200),
      ]),
      { side: 'player', slotIndex: 0 },
    );
    const step = resolution.steps[0];
    expect(step.playerSupport).toEqual({
      helpers: [{ cardId: 'p1', slotIndex: 1, strength: 1, memberStrengths: [1] }],
      helperIds: ['p1'],
      totalStrength: 1,
      bonus: 1,
    });
    expect(step.adversarySupport).toEqual({
      helpers: [],
      helperIds: [],
      totalStrength: 0,
      bonus: 0,
    });

    const state = createInitialState({ seed: 'progressive-transcript-support' });
    const recorder = new TheRisingTranscriptRecorder(state);
    recorder.recordImmediateResolution(state.turn, resolution, {
      direction: 'player-play',
      startingPlayerVp: 0,
      startingAdversaryVp: 0,
    });

    const faceOff = recorder.getTranscript().events[0] as unknown as Record<string, unknown>;
    expect(faceOff.type).toBe('immediate-face-off');
    expect(faceOff.playerSupport).toEqual(step.playerSupport);
    expect(faceOff.adversarySupport).toEqual(step.adversarySupport);
  });

  it('records a non-slot-0 step with the immediate-face-off source and no shift', () => {
    const resolution = resolveImmediateFaceOffs(
      board([card('p2', 'player', 2, 3, 1100), card('a2', 'adversary', 2, 1, 1200)]),
      { side: 'player', slotIndex: 2 },
    );
    const state = createInitialState({ seed: 'progressive-transcript-nonzero' });
    const recorder = new TheRisingTranscriptRecorder(state);

    recorder.recordImmediateResolution(state.turn, resolution, {
      direction: 'adversary-play',
      startingPlayerVp: 0,
      startingAdversaryVp: 0,
    });

    expect(eventTypes(recorder.getTranscript().events)).toEqual([
      'immediate-face-off',
      'vp-awarded',
    ]);
    expect(recorder.getTranscript().events[0]).toMatchObject({
      type: 'immediate-face-off',
      slotIndex: 2,
      bothCardVp: false,
      shifted: false,
      direction: 'adversary-play',
    });
    expect(recorder.getTranscript().events[1]).toMatchObject({
      type: 'vp-awarded',
      source: 'immediate-face-off',
      amount: 1, // loser strength only — no both-card rule off slot 0
    });
  });

  it('records every step of a two-step slot-0 cascade in order', () => {
    // Two contested slot-0/1 pairs: the first resolution clears slot 0, the
    // shift re-contests slot 0 and the cascade resolves again.
    const resolution = resolveImmediateFaceOffs(
      board([
        card('p0', 'player', 0, 3, 1100),
        card('a0', 'adversary', 0, 1, 1200),
        card('p1', 'player', 1, 3, 1100),
        card('a1', 'adversary', 1, 1, 1200),
      ]),
      { side: 'player', slotIndex: 0 },
    );
    expect(resolution.steps).toHaveLength(2);
    const state = createInitialState({ seed: 'progressive-transcript-cascade' });
    const recorder = new TheRisingTranscriptRecorder(state);

    recorder.recordImmediateResolution(state.turn, resolution, {
      direction: 'player-play',
      startingPlayerVp: 0,
      startingAdversaryVp: 0,
    });

    expect(eventTypes(recorder.getTranscript().events)).toEqual([
      'immediate-face-off',
      'vp-awarded',
      'both-card-vp',
      'timeline-shift',
      'immediate-face-off',
      'vp-awarded',
      'both-card-vp',
      'timeline-shift',
    ]);
    const events = recorder.getTranscript().events;
    expect(events[0]).toMatchObject({ type: 'immediate-face-off', cascadeStep: 0, bothCardVp: true });
    // The first shift reports that another step follows; the last does not.
    expect(events[3]).toMatchObject({ type: 'timeline-shift', cascaded: true });
    expect(events[7]).toMatchObject({ type: 'timeline-shift', cascaded: false });
    // The running totals accumulate across the cascade.
    expect(events[4]).toMatchObject({ cascadeStep: 1 });
    expect(events[6]).toMatchObject({ cascadeStep: 1 });
  });

  it('keeps recording the pre-existing single-source VP awards unchanged', () => {
    const state = createInitialState({ seed: 'progressive-vp-compat' });
    const recorder = new TheRisingTranscriptRecorder(state);

    recorder.recordVpAwarded(state.turn, 'adversary', 2, 1, 3, 'face-off');
    recorder.recordVpAwarded(state.turn, 'player', 1, 2, 3, 'adversary-play');

    const events = recorder.getTranscript().events;
    expect(events[0]).toMatchObject({ type: 'vp-awarded', source: 'face-off' });
    expect(events[1]).toMatchObject({ type: 'vp-awarded', source: 'adversary-play' });
  });

  it('records a flag-off slot-0 resolution with no both-card award and no shift', () => {
    // Slot-0 shift flag off (the shipped default, RISE-0MWJ8K6TZ006UY94 AC1):
    // a slot-0 win emits only the battle and the single-source award — no
    // `both-card-vp` event and no `timeline-shift` event.
    setSlot0ShiftOverride(false);
    const resolution = resolveImmediateFaceOffs(
      board([card('p0', 'player', 0, 3, 1100), card('a0', 'adversary', 0, 1, 1200)]),
      { side: 'player', slotIndex: 0 },
    );
    const state = createInitialState({ seed: 'progressive-transcript-flagoff' });
    const recorder = new TheRisingTranscriptRecorder(state);

    recorder.recordImmediateResolution(state.turn, resolution, {
      direction: 'player-play',
      startingPlayerVp: 0,
      startingAdversaryVp: 0,
    });

    const [faceOff, award] = recorder.getTranscript().events as [
      TheRisingTranscriptEvent & { [key: string]: unknown },
      TheRisingTranscriptEvent & { [key: string]: unknown },
    ];
    expect(eventTypes(recorder.getTranscript().events)).toEqual([
      'immediate-face-off',
      'vp-awarded',
    ]);
    expect(faceOff).toMatchObject({
      type: 'immediate-face-off',
      slotIndex: 0,
      bothCardVp: false,
      shifted: false,
    });
    // The award is the ordinary immediate-face-off source now: loser strength
    // only, no `slot-0-both-card` source.
    expect(award).toMatchObject({
      type: 'vp-awarded',
      side: 'player',
      amount: 1,
      source: 'immediate-face-off',
    });
  });
});

// ── AC1: end-state copy and indication labels ──────────────

// The copy is a pure function of the settled state: every shipped mechanic
// words the same immobility end when the victory-point rule decided, and names
// the controlling side when the timeline-control rule decided
// (RISE-0MW2AYWD3002KEV6). The retired last-slot wording is gone
// (RISE-0MW7V58ZP0058NMI). The table below is driven by the single-sourced
// mechanic list (`PROGRESSION_MECHANICS`), so a mechanic added to the union
// without widening the copy fails the suite (RISE-0MVS912270025UM5 AC2).
describe.each([...PROGRESSION_MECHANICS])('$mechanic end-state copy (AC1)', (mechanic) => {
  afterEach(() => {
    resetProgressionMechanicOverride();
    resetTimelineVictoryOverride();
  });

  it('words the immobility end when the VP rule decided (RISE-0MW7V58ZP0058NMI)', () => {
    setProgressionMechanicOverride(mechanic);
    // An empty board with one side unable to act: neither side controls the
    // whole timeline, so the composed outcome is a victory-points decision and
    // the copy names the immobile side.
    expect(risingEndStateCopy(immobileOnly('player'))).toBe(
      'You have no cards left to draw, place or discard — victory points decide the match.',
    );
    expect(risingEndStateCopy(immobileOnly('adversary'))).toBe(
      'The adversary has no cards left to draw, place or discard — victory points decide the match.',
    );
    expect(risingEndStateCopy(bothImmobile())).toBe(
      'Both sides have no cards left to draw, place or discard — victory points decide the match.',
    );
  });

  it('names the side that holds every slot when timeline control decided', () => {
    setProgressionMechanicOverride(mechanic);
    expect(risingEndStateCopy(fullTimeline('player'))).toBe(
      'You hold every slot of the timeline — the match is yours.',
    );
    expect(risingEndStateCopy(fullTimeline('adversary'))).toBe(
      'The adversary holds every slot of the timeline — the match is theirs.',
    );
  });

  it('falls back to the immobility copy for a controlled timeline when the flag is off', () => {
    setProgressionMechanicOverride(mechanic);
    setTimelineVictoryOverride(false);
    // Flag off: the board is ignored, so the victory-point rule decides and the
    // copy names the immobility end. These fixtures have spent hands and decks,
    // so both sides are immobile and the copy says so.
    expect(risingEndStateCopy(fullTimeline('player'))).toBe(
      'Both sides have no cards left to draw, place or discard — victory points decide the match.',
    );
    expect(risingEndStateCopy(fullTimeline('adversary'))).toBe(
      'Both sides have no cards left to draw, place or discard — victory points decide the match.',
    );
  });

  it('falls back to neutral copy when neither side is immobile', () => {
    setProgressionMechanicOverride(mechanic);
    const state = createInitialState({ seed: `copy-neutral-${mechanic}` });
    expect(risingEndStateCopy(state)).toBe(
      'The timeline reaches the present.',
    );
  });
});

// The dialog title reads the same composed outcome as the copy, so a
// timeline-control result is titled from the board rather than the VP race
// (RISE-0MW2AYWD3002KEV6 AC1).
describe('end-state dialog title (RISE-0MW2AYWD3002KEV6)', () => {
  afterEach(() => {
    resetTimelineVictoryOverride();
  });

  it('titles a timeline-control win a victory even when the VP totals are behind', () => {
    const state: RisingState = { ...fullTimeline('player'), playerVp: 1, adversaryVp: 5 };
    expect(risingEndStateTitle(state)).toBe('Victory');
  });

  it('titles a timeline-control loss a defeat even when the level VP standing would be a player win', () => {
    // At 0–0 the victory-point rule makes the player the winner; the adversary
    // controlling every slot overrides that and the dialog reads `Defeat`.
    const state: RisingState = { ...fullTimeline('adversary'), playerVp: 0, adversaryVp: 0 };
    expect(risingEndStateTitle(state)).toBe('Defeat');
  });

  it('keeps the victory-point title when the flag is off (flag-off regression)', () => {
    setTimelineVictoryOverride(false);
    expect(
      risingEndStateTitle({ ...fullTimeline('player'), playerVp: 1, adversaryVp: 5 }),
    ).toBe('Defeat');
    expect(
      risingEndStateTitle({ ...fullTimeline('adversary'), playerVp: 0, adversaryVp: 0 }),
    ).toBe('Victory');
  });
});

describe('end-state copy labels (AC1)', () => {
  it('names the both-card award and the shift distinctly from a normal face-off', () => {
    expect(RISING_BOTH_CARD_VP_LABEL).toBe('BOTH CARDS');
    expect(RISING_TIMELINE_SHIFT_LABEL).toBe('Timeline shifts left');
  });
});

/**
 * A settled state where `side` cannot act (an empty hand and an empty deck)
 * and the other side can. The board is empty, so neither side controls the
 * whole timeline and the copy names the immobility end and the VP rule.
 */
function immobileOnly(side: 'player' | 'adversary'): RisingState {
  const base = createInitialState({
    seed: `copy-immobile-${side}`,
    startingHand: side === 'player' ? [] : ['spare-player'],
    drawDeck: side === 'player' ? [] : ['spare-player-deck'],
    adversaryHand: side === 'adversary' ? [] : ['spare-adversary'],
    adversaryDeck: side === 'adversary' ? [] : ['spare-adversary-deck'],
  });
  return {
    ...base,
    board: base.board.map(() => ({ player: [], adversary: [] })),
    gameOver: true,
    phase: 'game-over',
  };
}

/** A settled state where neither side can act (both hands and decks empty). */
function bothImmobile(): RisingState {
  const base = createInitialState({
    seed: 'copy-both-immobile',
    startingHand: [],
    drawDeck: [],
    adversaryHand: [],
    adversaryDeck: [],
  });
  return {
    ...base,
    board: base.board.map(() => ({ player: [], adversary: [] })),
    gameOver: true,
    phase: 'game-over',
  };
}

/**
 * A state whose board is fully controlled by `side` (one own card in every
 * slot, nothing for the opponent), so the timeline-control rule decides.
 */
function fullTimeline(side: 'player' | 'adversary'): RisingState {
  const base = createInitialState({
    seed: `copy-full-timeline-${side}`,
    startingHand: [],
    drawDeck: [],
    adversaryHand: [],
    adversaryDeck: [],
  });
  return {
    ...base,
    board: base.board.map((_slot, index) => ({
      player:
        side === 'player'
          ? [{ spiritId: ROSTER.spirits[index]?.id ?? 'player-card', eraId: 'era', year: 1100 }]
          : [],
      adversary:
        side === 'adversary'
          ? [{ adversaryId: ADVERSARIES[index]?.id ?? 'adversary-card', eraId: 'era' }]
          : [],
    })),
    gameOver: true,
    phase: 'game-over',
  };
}

// ── AC1/AC2/AC5: controller cascade ────────────────────────

interface FakeBeat {
  readonly offset: number;
  readonly fn: () => void;
}

/**
 * A controller harness with a fake scene/renderer/animator: beats are captured
 * so a test can fire them in order (full motion) or observe that reduced motion
 * already fired them (all on the commit tick).
 *
 * `boardSprite` is the (optional) freshly painted board card the presentation
 * helpers look up; `facesHidden` mirrors the renderer's adversary-hand mode so
 * a test can drive the revealed-hand branch.
 */
function makeProgressiveHarness(initial: RisingState, reducedMotion = false, arena = false) {
  let current = initial;
  const beats: FakeBeat[] = [];
  const view: {
    boardSprite: { x: number; y: number } | undefined;
    facesHidden: boolean;
    handSprite: { x: number; y: number } | undefined;
    /**
     * Board sprites the `instantFaceOff` disposal capture can detach by id,
     * keyed `<side>:<cardId>`. Empty by default, so every other spec captures
     * nothing and no disposal flight is presented.
     */
    disposable: Map<string, { x: number; y: number }>;
    /**
     * Per-card sprites keyed `<side>:<cardId>`, for specs that pin a specific
     * removed card's exit beat. `findBoardCardAtSlot` and
     * `createDisposalFlightGhost` both resolve through this map first, so the
     * in-place exit beat finds the same card whether it is still tracked (a
     * survivor) or has already left the settled board (a removed card). Empty
     * by default, so every other spec keeps its existing `boardSprite`
     * behaviour.
     */
    cardSprites: Map<string, { x: number; y: number }>;
  } = {
    boardSprite: undefined,
    facesHidden: true,
    handSprite: undefined,
    disposable: new Map(),
    cardSprites: new Map(),
  };
  // The disposable copy a discard flight animates, created by the renderer.
  const discardGhost = {
    x: 0, y: 0, alpha: 1, scaleX: 1, destroy: vi.fn(),
  };
  const renderer = {
    setState: vi.fn(),
    refreshAll: vi.fn(),
    refreshHud: vi.fn(),
    getLayout: () => ({
      drawDeck: { center: { x: 0, y: 0 } },
      discard: { center: { x: 0, y: 0 } },
      adversaryDeck: { center: { x: 0, y: 0 } },
      adversaryDiscard: { center: { x: 0, y: 0 } },
      hand: { center: { x: 0, y: 0 } },
      adversaryHand: { center: { x: 0, y: 0 } },
      // The arena zones are opt-in: without them the controller degrades to the
      // in-place beat (which is what every pre-arena spec exercises).
      ...(arena
        ? {
            arena: {
              backdrop: { center: { x: 640, y: 360 }, bounds: { x: 0, y: 0, width: 1280, height: 720 } },
              adversaryRow: arenaBands().adversaryRow,
              playerRow: arenaBands().playerRow,
            },
          }
        : {}),
    }),
    // The live arena backdrop hooks the orchestrator drives (opt-in).
    ...(arena
      ? {
          revealArenaBackdrop: vi.fn((settled?: () => void) => settled?.()),
          hideArenaBackdrop: vi.fn((settled?: () => void) => settled?.()),
        }
      : {}),
    boardSlots: () =>
      Array.from({ length: BOARD_SLOT_COUNT }, (_slotCentre, index) => ({ x: index * 100, y: 300 })),
    handView: {
      setSelectionLift: vi.fn(),
      setSelected: vi.fn(),
      getBasePosition: () => ({ x: 0, y: 0 }),
      getSprites: () => [],
    },
    adversaryHandView: {
      getBasePosition: (index: number) => ({ x: 40 + index * 10, y: 120 }),
      getSprites: () => [],
    },
    get adversaryFacesHidden(): boolean {
      return view.facesHidden;
    },
    findSpiritSprite: () => undefined,
    findAdversarySprite: () => view.handSprite,
    showSpiritCardBack: vi.fn(),
    showAdversaryCardBack: vi.fn(),
    showSpiritFace: vi.fn(),
    holdDiscardPile: vi.fn(),
    releaseDiscardPile: vi.fn(),
    createDiscardFlightGhost: vi.fn(() => ({
      x: 0, y: 0, alpha: 1, scaleX: 1, destroy: vi.fn(),
    })),
    createAdversaryDiscardFlightGhost: vi.fn((
      _adversary: unknown,
      _source: { x: number; y: number },
      _faceDown?: boolean,
    ) => discardGhost),
    findBoardCard: () => view.boardSprite,
    findBoardCardAtSlot: (side?: 'player' | 'adversary', cardId?: string) => {
      const specific = side && cardId
        ? view.cardSprites.get(`${side}:${cardId}`)
        : undefined;
      if (specific) return { slotIndex: 0, sprite: specific };
      return view.boardSprite ? { slotIndex: 0, sprite: view.boardSprite } : undefined;
    },
    detachBoardCard: () => undefined,
    // A `discard`-destination disposal with no captureable sprite falls back to
    // a disposable copy at its slot cell. Specs that stage a per-card sprite
    // get that exact object; every other spec renders nothing, so the settled
    // repaint carries the card.
    createDisposalFlightGhost: (
      side: 'player' | 'adversary',
      cardId: string,
    ) => view.cardSprites.get(`${side}:${cardId}`),
    repaintCardStrength: vi.fn(),
    getDuelCardStrength: vi.fn(() => undefined),
    detachBoardCardById: (side: 'player' | 'adversary', cardId: string) => {
      const key = `${side}:${cardId}`;
      const stored = view.disposable.get(key);
      if (!stored) return undefined;
      view.disposable.delete(key);
      return {
        x: stored.x,
        y: stored.y,
        alpha: 1,
        scaleX: 1,
        destroy: vi.fn(),
        setPosition: vi.fn(),
      };
    },
    setBoardFaceOffMarker: vi.fn(),
    showFaceOffIndication: vi.fn((_battle: unknown) => undefined),
    showBothCardVpIndication: vi.fn((_slot: number, _side: unknown, _vp: number) => undefined),
    showTimelineShiftIndication: vi.fn(() => ({ container: {}, label: {} })),
    clearFaceOffIndications: vi.fn(),
    playerVpText: { x: 0, y: 0, text: '' },
    adversaryVpText: { x: 0, y: 0, text: '' },
    setBoardSlotHighlights: vi.fn(),
    clearBoardSlotHighlights: vi.fn(),
    setHandSelection: vi.fn(),
    clearHandSelection: vi.fn(),
    setCompatibleHandHighlight: vi.fn(),
    clearCompatibleHandHighlight: vi.fn(),
  };
  const layoutForArena = createTheRisingLayout(THE_RISING_LAYOUT, THE_RISING_VIEWPORT);
  const arenaBands = () => ({
    adversaryRow: layoutForArena.arena.adversaryRow,
    playerRow: layoutForArena.arena.playerRow,
  });
  const animator = {
    reducedMotion,
    // The full-screen arena sequence (opt-in with the renderer's arena zones):
    // each beat completes immediately unless a spec drives it by hand.
    stageReveal: vi.fn((options: { lifts?: unknown[]; revealBackdrop?: (settled: () => void) => void; onComplete?: () => void }) => {
      options.revealBackdrop?.(() => undefined);
      options.onComplete?.();
    }),
    duelPairs: vi.fn((options: { onComplete?: () => void }) => {
      options.onComplete?.();
    }),
    stageClear: vi.fn((options: { returns?: unknown[]; hideBackdrop?: (settled: () => void) => void; onComplete?: () => void }) => {
      options.hideBackdrop?.(() => undefined);
      options.onComplete?.();
    }),
    dealFromMarket: vi.fn(),
    dealAdversaryCard: vi.fn(),
    placeOnBoard: vi.fn(),
    placeAdversaryOnBoard: vi.fn(),
    rejectPlacement: vi.fn(),
    revealFaceOffIndication: vi.fn(),
    popVp: vi.fn(),
    playGameResult: vi.fn(),
    playCascadeStep: vi.fn(),
    playTieRemoval: vi.fn(),
    shiftTimelineCards: vi.fn(),
    tuckHelpers: vi.fn(),
    // The in-place exit beat (test slice RISE-0MWOW4QR5005JGXL): the
    // controller asks for every removed card that has no disposal flight. The
    // stub settles synchronously so a spec can observe the call; the real
    // animator plays the shipped crumble.
    crumbleCards: vi.fn((_cards: readonly unknown[], onComplete?: () => void) => {
      onComplete?.();
    }),
    duelExchange: vi.fn((options: {
      attacker?: unknown;
      defender?: unknown;
      attackerFinalStrength?: number;
      defenderFinalStrength?: number;
      onStrengthChange?: (cardId: string, side: string, slotIndex: number, strength: number) => void;
      onComplete?: () => void;
    }) => {
      options.onComplete?.();
    }),
    discardToPile: vi.fn((_options: DiscardToPileOptions) => ({
      tween: { stop: vi.fn() },
      landing: undefined as Promise<void> | undefined,
    })),
  };
  const scene = {
    time: {
      delayedCall: vi.fn((offset: number, fn: () => void) => {
        beats.push({ offset, fn });
      }),
    },
    tweens: { add: vi.fn() },
    add: {
      zone: () => ({
        setInteractive: vi.fn().mockReturnThis(),
        setRectangleDropZone: vi.fn().mockReturnThis(),
        setName: vi.fn().mockReturnThis(),
        on: vi.fn().mockReturnThis(),
        destroy: vi.fn(),
      }),
    },
  } as never;
  const onSpiritTurnSettled = vi.fn();
  const onRoundCompleted = vi.fn();
  const onGameEnd = vi.fn();
  const onResolutionSequenceReleased = vi.fn();
  const transcript = new TheRisingTranscriptRecorder(initial);
  const controller = new TheRisingTurnController({
    scene,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next) => {
      current = next;
    },
    onSpiritTurnSettled,
    onRoundCompleted,
    onGameEnd,
    onResolutionSequenceReleased,
    transcript,
  });

  return {
    controller,
    renderer,
    animator,
    discardGhost,
    transcript,
    beats,
    view,
    onSpiritTurnSettled,
    onRoundCompleted,
    onGameEnd,
    onResolutionSequenceReleased,
    get current(): RisingState {
      return current;
    },
    fireBeats: (): void => {
      for (const beat of beats.splice(0)) beat.fn();
    },
  };
}

/**
 * A state where playing `diarmait-mac-murchada` into slot 0 contests the
 * adversary's `henry-ii`, clears both cards and shifts the contested pair in
 * slot 1 into slot 0 — a two-step cascade.
 */
function cascadeState(): RisingState {
  const base = createInitialState({
    seed: 'progressive-cascade',
    drawDeck: ['diarmait-mac-murchada'],
    startingHand: [],
    // A spare keeps the adversary mobile under the immobility end
    // (RISE-0MW7V58ZP0058NMI); it is never drawn by these presentation specs.
    adversaryDeck: ['henry-ii'],
    adversaryHand: [],
  });
  const board: BoardSlot[] = base.board.map((_slot, index) => {
    if (index === 0) {
      return { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman' }] };
    }
    if (index === 1) {
      // John de Courcy (strength 3, d. 1219) ties William de Burgh (3) when the
      // shift re-contests slot 0 — the cascade's tied second step. Ruaidrí held
      // this slot until the balance pass (RISE-0MVPZ33MJ002CRJC) cut him to
      // strength 1, which turned the tie into an adversary win.
      return {
        player: [{ spiritId: 'john-de-courcy', eraId: 'gaelic', year: 1116 }],
        adversary: [{ adversaryId: 'william-de-burgh', eraId: 'norman' }],
      };
    }
    return { player: [], adversary: [] };
  });
  return { ...base, board, hand: ['diarmait-mac-murchada'], playerVp: 0, adversaryVp: 0 };
}

function placeAtSlotZero(harness: ReturnType<typeof makeProgressiveHarness>): void {
  expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
  expect(harness.controller.handleBoardSlotClick(0).legal).toBe(true);
}

describe('progressiveFaceOff controller cascade (AC1/AC2/AC5)', () => {
  // These controller tests drive the slot-0 cascade end to end, so they pin
  // the legacy shift behaviour behind the flag override
  // (RISE-0MWJ8K6TZ006UY94 AC3).
  pinLegacySlotZeroShift();
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('resolves the slot-0 cascade, gates input and records the full transcript', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(cascadeState());
    placeAtSlotZero(harness);

    // The rules settled immediately: both slot-0 battles resolved, both cards
    // left the board twice and the timeline shifted twice.
    const resolution = harness.controller.lastImmediateResolution;
    expect(resolution?.steps).toHaveLength(2);
    expect(harness.current.board.every((slot) => slot.player.length === 0 && slot.adversary.length === 0))
      .toBe(true);
    // The settled totals are exactly the rules resolution's deltas — the
    // controller only folds the pure result in.
    expect(harness.current.playerVp).toBe(resolution?.playerVpGained);
    expect(harness.current.adversaryVp).toBe(resolution?.adversaryVpGained);

    // The transcript is complete before any presentation beat lands (AC5).
    // The second step is an exact-strength tie (Ruaidrí 3 vs William de Burgh
    // 3): it records the battle and the shift but no VP award and no both-card
    // detail (RISE-0MVRMI9F0007HXBW).
    expect(eventTypes(harness.transcript.getTranscript().events)).toEqual([
      'placement-attempted',
      'immediate-face-off',
      'vp-awarded',
      'both-card-vp',
      'timeline-shift',
      'immediate-face-off',
      'timeline-shift',
    ]);

    // The gate holds player input until the release beat.
    expect(harness.controller.isResolutionSequencePlaying).toBe(true);
    expect(harness.controller.handleHandCardClick(0).legal).toBe(false);
    // The shift was presented at commit and each step got its own beat.
    expect(harness.renderer.showTimelineShiftIndication).toHaveBeenCalledTimes(1);
    expect(harness.animator.shiftTimelineCards).toHaveBeenCalledTimes(1);
    // Beats are scheduled from the pacing constants, never from literals, so
    // re-pacing the face-off moves them all with one constant
    // (RISE-0MVOHUSQB000BVD6 AC6).
    expect(harness.beats.map((beat) => beat.offset)).toEqual([
      0, // step 0
      RISING_CASCADE_STEP_INTERVAL, // step 1
      cascadeReleaseOffset(2), // release: both steps, the shift slide and the hold
    ]);
    expect(cascadeReleaseOffset(2)).toBe(
      2 * RISING_CASCADE_STEP_INTERVAL + RISING_TIMELINE_SHIFT_DURATION + RISING_CASCADE_HOLD,
    );

    harness.fireBeats();
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    // One fight beat per **won** step: the tied second step has no winner to
    // lunge, so it plays the mutual-destruction beat instead
    // (RISE-0MVRMID1B0098HAY) and only step 0 plays a cascade fight beat.
    // TODO(RISE-0MWR0QDFW002I4LZ, parent RISE-0MWQZDKGO003V7VD): once the tie
    // routes through the arena, the tied step issues its own arena sequence
    // (with `duelPairs`' tie removal) and neither in-place beat runs; rewrite
    // this pin with `expectArenaStep` for both steps.
    expect(harness.animator.playCascadeStep).toHaveBeenCalledTimes(1);
    expect(harness.animator.playTieRemoval).toHaveBeenCalledTimes(1);
    expect(harness.animator.duelExchange).not.toHaveBeenCalled();
    expect(harness.renderer.clearFaceOffIndications).toHaveBeenCalledTimes(1);
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
    expect(harness.onResolutionSequenceReleased).toHaveBeenCalledTimes(1);
  });

  it('produces the same complete transcript under reduced motion with no beats (AC5)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(cascadeState(), true);
    placeAtSlotZero(harness);

    // Every beat landed on the commit tick: no scheduled calls, the gate is
    // already open and the turn has been handed on.
    expect(harness.beats).toHaveLength(0);
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);

    // Reduce motion loses no events: the same complete transcript (the tied
    // second step still records its battle and shift, with no VP award).
    expect(eventTypes(harness.transcript.getTranscript().events)).toEqual([
      'placement-attempted',
      'immediate-face-off',
      'vp-awarded',
      'both-card-vp',
      'timeline-shift',
      'immediate-face-off',
      'timeline-shift',
    ]);
  });

  it('resolves every face-off on one tick under reduced motion with the full-information panel and collapsed audio (parent AC8)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(cascadeState(), true);
    placeAtSlotZero(harness);

    // AC1: the whole cascade resolved on the commit tick — no scheduled
    // beats, the gate already open, the turn handed on exactly once.
    expect(harness.beats).toHaveLength(0);
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);

    // AC2: the face-off indication panel carries every strength value and the
    // three-state outcome for each step — base strength, support bonus, total
    // and outcome ride on the battle record unchanged by reduced motion.
    const battles = harness.renderer.showFaceOffIndication.mock.calls.map(
      (call) => call[0] as Record<string, unknown>,
    );
    expect(battles).toHaveLength(2);
    const resolution = harness.controller.lastImmediateResolution;
    const wonStep = resolution!.steps[0]!;
    expect(battles[0]).toMatchObject({
      slotIndex: wonStep.slotIndex,
      playerBaseStrength: wonStep.playerBaseStrength,
      adversaryBaseStrength: wonStep.adversaryBaseStrength,
      playerSupport: wonStep.playerSupport,
      adversarySupport: wonStep.adversarySupport,
      playerTotal: wonStep.playerTotal,
      adversaryTotal: wonStep.adversaryTotal,
      outcome: wonStep.outcome,
    });
    expect(battles[1]).toMatchObject({ outcome: 'tie' });

    // AC3/AC6: the decided step's fight beat still runs collapsed — the slash
    // SFX and the VP pop are preserved inside the animator's reduced-motion
    // contract — while the tie beat is skipped outright (its strokes are pure
    // travel and carry nothing the drawn panel does not).
    expect(harness.animator.playCascadeStep).toHaveBeenCalledTimes(1);
    expect(harness.animator.playCascadeStep).toHaveBeenCalledWith(
      expect.objectContaining({
        winnerSide: wonStep.outcome,
        bothCardVp: wonStep.ownStrengthVp,
      }),
    );
    expect(harness.animator.playTieRemoval).not.toHaveBeenCalled();
    // AC6: the duel never runs on the reduced-motion path — presentation goes
    // straight from the commit tick to the settled repaint.
    expect(harness.animator.duelExchange).not.toHaveBeenCalled();

    // AC4: supporters never travel and no tuck badge is painted — the panel's
    // support read-out carries the strengths.
    expect(harness.animator.tuckHelpers).not.toHaveBeenCalled();

    // AC5: disposal cards never leave for their piles (nothing is captured and
    // nothing flies); the settled repaint carries the removal.
    expect(harness.renderer.holdDiscardPile).not.toHaveBeenCalled();
    expect(harness.animator.discardToPile).not.toHaveBeenCalled();

    // AC7: the snap is presentation only — the settled VP, the board and the
    // transcript are exactly the rules result, byte-identical to the full-motion
    // path (the transcript shape is asserted above and by the full-motion spec).
    expect(harness.current.playerVp).toBe(resolution?.playerVpGained);
    expect(harness.current.adversaryVp).toBe(resolution?.adversaryVpGained);
    expect(harness.current.board.every(
      (slot) => slot.player.length === 0 && slot.adversary.length === 0,
    )).toBe(true);
  });

  it('restores the whole cascade as one undo step', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const before = cascadeState();
    const harness = makeProgressiveHarness(before);
    placeAtSlotZero(harness);
    harness.fireBeats();

    expect(harness.controller.undo()).toBe(true);
    // Undo restores the board, hand and VP exactly — the placement and every
    // cascade fold were committed as a single undo step.
    expect(harness.current.board).toEqual(before.board);
    expect(harness.current.hand).toEqual(before.hand);
    expect(harness.current.playerVp).toBe(before.playerVp);
    expect(harness.current.adversaryVp).toBe(before.adversaryVp);
  });

  it('slides a survivor across a multi-slot leading gap, from its pre-shift to its compacted slot (RISE-0MW0VSK2Z0082YMF)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    // Slot 0 holds an adversary champion; the only survivor is far down the row
    // at slot 3. Resolving slot 0 removes both slot-0 cards and compacts the
    // survivor 3 → 0, so its slide travels three slots in one movement.
    const base = createInitialState({
      seed: 'progressive-leading-gap',
      drawDeck: ['diarmait-mac-murchada'],
      startingHand: [],
      adversaryDeck: ['henry-ii'],
      adversaryHand: [],
    });
    const leadingGap: RisingState = {
      ...base,
      board: base.board.map((_slot, index) => {
        if (index === 0) {
          return { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman' }] };
        }
        if (index === 3) {
          return {
            player: [{ spiritId: 'john-de-courcy', eraId: 'gaelic', year: 1116 }],
            adversary: [],
          };
        }
        return { player: [], adversary: [] };
      }),
      hand: ['diarmait-mac-murchada'],
      playerVp: 0,
      adversaryVp: 0,
    };
    const harness = makeProgressiveHarness(leadingGap);
    // The surviving card's sprite already rests at its post-shift slot (0).
    harness.view.boardSprite = { x: 0, y: 300 };

    placeAtSlotZero(harness);

    // The survivor compacted from slot 3 to slot 0.
    expect(topOfStack(harness.current.board, 0, 'player')?.spiritId).toBe('john-de-courcy');
    expect(harness.renderer.showTimelineShiftIndication).toHaveBeenCalledTimes(1);
    const moves = harness.animator.shiftTimelineCards.mock.calls[0]![0] as Array<{
      from: { x: number; y: number };
      to: { x: number; y: number };
    }>;
    expect(moves).toHaveLength(1);
    // Slot centres are `index * 100`: slot 3 → 300, slot 0 → 0. A one-slot
    // implementation would have moved slot 3 → slot 2 (300 → 200).
    expect(moves[0]!.from).toEqual({ x: 300, y: 300 });
    expect(moves[0]!.to).toEqual({ x: 0, y: 300 });
  });

  it('ends the match on the progressive end condition and surfaces the game end (AC1)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const base = cascadeState();
    // The player holds the last slot (and shares it, so the player has
    // precedence). The adversary's hand is at the cap and every free adversary
    // slot is blocked by the shared-timeline ordered-placement rule: Thomas de
    // Clare (d. 1287) sits at slot 0, so any card to its right must die at or
    // after 1287 — and every card in the adversary's cap-sized hand dies
    // earlier. It can neither draw nor play. The player's placement of Edward
    // Bruce (d. 1318, right of Thomas and left of Richard de Burgh d. 1326)
    // into the free slot 1 contests nothing and stays ordered-legal, so the
    // action settles straight into the new end condition — no clock, no sweep
    // (RISE-0MVNZXRMZ001EZTC).
    const stuck: RisingState = {
      ...base,
      board: base.board.map((_slot, index) => {
        if (index === 0) {
          return { player: [], adversary: [{ adversaryId: 'thomas-de-clare', eraId: 'norman' }] };
        }
        if (index === BOARD_SLOT_COUNT - 1) {
          return {
            player: [{ spiritId: 'richard-de-burgh', eraId: 'gaelic', year: 1259 }],
            adversary: [{ adversaryId: 'thomas-butler-7th-ormond', eraId: 'norman' }],
          };
        }
        return { player: [], adversary: [] };
      }),
      hand: ['edward-bruce'],
      // Immobility is the sole end trigger now (RISE-0MW7V58ZP0058NMI): an
      // empty hand and an empty adversary deck.
      adversaryHand: [],
      adversaryDeck: [],
      playerVp: 1,
      adversaryVp: 4,
    };
    const harness = makeProgressiveHarness(stuck);

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(1).legal).toBe(true);

    // The end condition held after the action, so the match settled to the
    // existing game-over surface: terminal state, game-end transcript event and
    // the modal callback (whose copy the renderer supplies).
    expect(harness.current.gameOver).toBe(true);
    expect(harness.current.phase).toBe('game-over');
    expect(harness.onGameEnd).toHaveBeenCalledTimes(1);
    expect(harness.animator.playGameResult).toHaveBeenCalledWith('lost');
    expect(eventTypes(harness.transcript.getTranscript().events)).toContain('game-end');
    expect(harness.transcript.getTranscript().results).toMatchObject({ outcome: 'lost' });
  });
});

// ── Controller duel sequencing (RISE-0MWC4C49S0019AZK, parent AC6/AC7) ──
//
// A decided cascade step presents as the duel: the support helpers tuck in and
// **stay**, the two primary cards trade exchanges until the defender falls to
// zero and crumbles, then the survivors animate back and the disposals leave.
// The duel is derived from the step record and never changes the settled
// state; the resolution gate keeps its fixed schedule (the duel must not block
// it — parent cadence Q3: B).

describe('progressive cascade duel sequencing (RISE-0MWC4C49S0019AZK)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  /**
   * A slot-2 contest with both sides' surviving support (the legacy
   * support-sweep ruleset, pinned at the top of this file): placing
   * john-de-courcy (base 3) into slot 2 contests king-john, with
   * richard-de-clare-strongbow (base 3) supporting the player and henry-ii
   * (base 1 after the balance pass) supporting the adversary. The player wins
   * on totals (5:4) and the winner keeps its board slot — a live foe pair the
   * duel can stage, with a three-point defender swing to run three exchanges.
   */
  function duelSequencingState(): RisingState {
    const base = createInitialState({
      seed: 'progressive-duel-sequencing',
      drawDeck: ['diarmait-mac-murchada'],
      startingHand: [],
      adversaryDeck: ['henry-ii'],
      adversaryHand: [],
    });
    const board: BoardSlot[] = base.board.map((_slot, index) => {
      if (index === 1) {
        return { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] };
      }
      if (index === 2) {
        return { player: [], adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }] };
      }
      if (index === 3) {
        return {
          player: [{ spiritId: 'richard-de-clare-strongbow', eraId: 'norman-lordship', year: 1150 }],
          adversary: [],
        };
      }
      return { player: [], adversary: [] };
    });
    return { ...base, board, hand: ['john-de-courcy'], playerVp: 0, adversaryVp: 0 };
  }

  it('sequences tuck → duel → supporter return inside the beat and keeps the gate offset unchanged (AC1/AC2/AC5)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(duelSequencingState());
    // The winner's live board sprite (the settled repaint presents it); the
    // loser left the board with the resolution, so its fight stand-in is a
    // staged ghost at the position it fought on (`progressiveFaceOff` records
    // no disposal for the loser, so there is no captured sprite to reuse — the
    // `instantFaceOff` capture path is the disposal sibling's domain).
    harness.view.boardSprite = { x: 200, y: 300 };
    (harness.renderer as unknown as { createDisposalFlightGhost: ReturnType<typeof vi.fn> })
      .createDisposalFlightGhost = vi.fn((_side: unknown, _cardId: unknown, source: { x: number; y: number }) => ({
      x: source.x,
      y: source.y,
      alpha: 1,
      scaleX: 1,
      destroy: vi.fn(),
    }));

    // Trace the beat's ordering: deferred tucks in, the duel, then the returns.
    const order: string[] = [];
    const tuck = harness.animator.tuckHelpers as unknown as ReturnType<typeof vi.fn>;
    tuck.mockImplementation((options: {
      deferReturn?: boolean;
      onTucked?: () => void;
      onComplete?: () => void;
    }) => {
      if (options.deferReturn) {
        order.push('tuck');
        options.onTucked?.();
        return () => {
          order.push('return');
          options.onComplete?.();
        };
      }
      options.onComplete?.();
      return undefined;
    });
    let duelOptions: {
      attacker?: { cardId?: string };
      defender?: { cardId?: string };
      attackerFinalStrength?: number;
      defenderFinalStrength?: number;
      onComplete?: () => void;
      onStrengthChange?: (cardId: string, side: string, slotIndex: number, strength: number) => void;
    } | undefined;
    const duel = harness.animator.duelExchange as unknown as ReturnType<typeof vi.fn>;
    duel.mockImplementation((options: typeof duelOptions) => {
      order.push('duel');
      duelOptions = options;
      // The duel is async: completion only fires when the test drives it.
    });

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);
    const step = harness.controller.lastImmediateResolution?.steps[0];
    expect(step?.outcome).toBe('player');

    // The step beat: both sides' helpers tuck in first (deferred), then the
    // duel starts — never the legacy lunge beat.
    const stepBeat = harness.beats.find((beat) => beat.offset === 0);
    expect(stepBeat).toBeTruthy();
    stepBeat!.fn();

    expect(order).toEqual(['tuck', 'tuck', 'duel']);
    expect(harness.animator.playCascadeStep).not.toHaveBeenCalled();
    // AC3: the duel's combatants are the step record's own winner/loser ids.
    expect(duelOptions?.attacker?.cardId).toBe(step?.playerId);
    expect(duelOptions?.defender?.cardId).toBe(step?.loserCardId);
    // Truthful display: legacy attrition is off, so the winner pays nothing and
    // the defender falls to zero and crumbles.
    expect(duelOptions?.attackerFinalStrength).toBe(3);
    expect(duelOptions?.defenderFinalStrength).toBe(0);

    // AC5: the gate release is scheduled at the unchanged derived offset and
    // still releases the turn — the duel must not block the resolution gate
    // (parent cadence Q3: B), and the release runs while the duel is still
    // animating.
    const release = harness.beats.find((beat) => beat.offset === cascadeReleaseOffset(1));
    expect(release).toBeTruthy();
    expect(cascadeReleaseOffset(1)).toBe(
      RISING_CASCADE_STEP_INTERVAL + RISING_TIMELINE_SHIFT_DURATION + RISING_CASCADE_HOLD,
    );
    release!.fn();
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.onResolutionSequenceReleased).toHaveBeenCalledTimes(1);

    // The duel resolves: the surviving supporters animate back — return only
    // after the duel (AC2/AC7). Under `progressiveFaceOff` nothing is disposed
    // on a non-slot-0 step, so there is no flight to fly.
    expect(harness.animator.discardToPile).not.toHaveBeenCalled();
    duelOptions?.onComplete?.();
    expect(order).toEqual(['tuck', 'tuck', 'duel', 'return', 'return']);
    expect(harness.animator.discardToPile).not.toHaveBeenCalled();
    // The defender was staged at the position it fought on (the loser's cell).
    expect((duelOptions?.defender as { sprite?: { x: number } }).sprite?.x).toBe(200);

    // The duel's per-exchange repaint routes to the renderer's mid-animation
    // badge repaint (AC6 truthfulness, RISE-0MWC4BYQI008IPIO).
    duelOptions?.onStrengthChange?.('king-john', 'adversary', 2, 0);
    expect(harness.renderer.repaintCardStrength).toHaveBeenCalledWith('king-john', 'adversary', 2, 0);
  });

  it('stages the defender ghost with the loser\'s **effective** strength, never its authored value (RISE-0MWJNHO9O000C8C1 AC1/AC3)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    // king-john is authored at 3 but has absorbed 2 attrition points, so it
    // fights at an effective 1 — the exact damaged-loser repro.
    const base = duelSequencingState();
    const damaged = {
      ...base,
      board: base.board.map((slot, index) =>
        index === 2
          ? {
              player: [],
              adversary: [
                { adversaryId: 'king-john', eraId: 'norman-lordship', strengthReduction: 2 },
              ],
            }
          : slot,
      ),
    };
    const harness = makeProgressiveHarness(damaged);
    harness.view.boardSprite = { x: 200, y: 300 };
    const ghostCalls: unknown[][] = [];
    (harness.renderer as unknown as { createDisposalFlightGhost: ReturnType<typeof vi.fn> })
      .createDisposalFlightGhost = vi.fn((...args: unknown[]) => {
        ghostCalls.push(args);
        return { x: 200, y: 300, alpha: 1, scaleX: 1, destroy: vi.fn() };
      });
    // Deferred tucks must report themselves so the duel starts.
    const tuck = harness.animator.tuckHelpers as unknown as ReturnType<typeof vi.fn>;
    tuck.mockImplementation((options: {
      deferReturn?: boolean;
      onTucked?: () => void;
      onComplete?: () => void;
    }) => {
      if (options.deferReturn) {
        options.onTucked?.();
        return () => options.onComplete?.();
      }
      options.onComplete?.();
      return undefined;
    });

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);
    const step = harness.controller.lastImmediateResolution?.steps[0];
    expect(step?.loserCardId).toBe('king-john');

    const stepBeat = harness.beats.find((beat) => beat.offset === 0);
    expect(stepBeat).toBeTruthy();
    stepBeat!.fn();

    // The ghost is created with (side, cardId, source, effectiveStrength): the
    // effective 1 rides along so its badge paints 1, not the authored 3.
    expect(ghostCalls).toHaveLength(1);
    expect(ghostCalls[0]![0]).toBe('adversary');
    expect(ghostCalls[0]![1]).toBe('king-john');
    expect(ghostCalls[0]![3]).toBe(1);
  });

  it('skips the duel entirely when the winner left the board, keeping the legacy decided beat (AC1 fallback)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(duelSequencingState());
    // No live winner sprite: a slot-0 winner leaves with the shift, so the
    // beat degrades to the legacy lunge beat (the award pop, no travel).
    harness.view.boardSprite = undefined;

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);

    harness.fireBeats();

    expect(harness.animator.duelExchange).not.toHaveBeenCalled();
    expect(harness.animator.playCascadeStep).toHaveBeenCalledTimes(1);
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
  });

  it('sequences the cascade steps at the fixed cadence while a duel runs on an earlier step (AC5)', () => {
    // A duel on a step does not move the next step's beat or the release: the
    // cascade keeps playing step by step (the sibling parity contract), and
    // the gate still fires at its derived offset.
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(duelSequencingState());
    harness.view.boardSprite = { x: 200, y: 300 };

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    // The duel never completes synchronously: gate and continuation are still
    // driven by the fixed schedule, not by the duel's callback.
    const duel = harness.animator.duelExchange as unknown as ReturnType<typeof vi.fn>;
    duel.mockImplementation(() => undefined);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);

    expect(harness.beats.map((beat) => beat.offset)).toEqual([
      0, // the step's duel beat
      cascadeReleaseOffset(1), // the release: fixed, never blocked by the duel
    ]);
    harness.fireBeats();
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.onResolutionSequenceReleased).toHaveBeenCalledTimes(1);
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
  });

  it('leaves the settled state, VP and transcript byte-identical while the choreographed duel plays (AC3 state parity)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(duelSequencingState());
    harness.view.boardSprite = { x: 200, y: 300 };
    (harness.renderer as unknown as { createDisposalFlightGhost: ReturnType<typeof vi.fn> })
      .createDisposalFlightGhost = vi.fn(
      (_side: unknown, _cardId: unknown, source: { x: number; y: number }) => ({
        x: source.x,
        y: source.y,
        alpha: 1,
        scaleX: 1,
        destroy: vi.fn(),
      }),
    );
    // Deferred tucks must report themselves in place (the harness's default
    // tuck mock never fires `onTucked`), so the duel starts exactly once.
    const tuck = harness.animator.tuckHelpers as unknown as ReturnType<typeof vi.fn>;
    tuck.mockImplementation((options: {
      deferReturn?: boolean;
      onTucked?: () => void;
      onComplete?: () => void;
    }) => {
      if (options.deferReturn) {
        options.onTucked?.();
        return () => {
          options.onComplete?.();
        };
      }
      options.onComplete?.();
      return undefined;
    });

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);

    // The rules settled the contest before any presentation ran: capture the
    // record the choreography must reproduce exactly.
    const resolution = harness.controller.lastImmediateResolution;
    const settled = {
      board: JSON.parse(JSON.stringify(harness.current.board)) as unknown,
      playerVp: harness.current.playerVp,
      adversaryVp: harness.current.adversaryVp,
      hand: [...harness.current.hand],
    };
    const transcriptBefore = harness.transcript.getTranscript().events.map((event) => ({ ...event }));

    // Drive the presentation: the step beat (tuck → duel start), the duel's
    // per-exchange repaints and its completion (supporters return).
    const duel = harness.animator.duelExchange as unknown as ReturnType<typeof vi.fn>;
    let duelOptions: {
      onStrengthChange?: (cardId: string, side: string, slotIndex: number, strength: number) => void;
      onComplete?: () => void;
    } | undefined;
    duel.mockImplementation((options: typeof duelOptions) => {
      duelOptions = options;
    });
    const stepBeat = harness.beats.find((beat) => beat.offset === 0);
    expect(stepBeat).toBeTruthy();
    stepBeat!.fn();
    expect(duelOptions).toBeTruthy();

    // Mid-duel: every exchange repaint routes to the renderer's mid-animation
    // badge repaint, and none of it touches rules state — the board and VP are
    // still exactly the rules result while the duel is animating.
    duelOptions?.onStrengthChange?.('king-john', 'adversary', 2, 2);
    duelOptions?.onStrengthChange?.('king-john', 'adversary', 2, 1);
    duelOptions?.onStrengthChange?.('king-john', 'adversary', 2, 0);
    expect(harness.renderer.repaintCardStrength).toHaveBeenCalledTimes(3);
    expect(harness.current.board).toEqual(settled.board);
    expect(harness.current.playerVp).toBe(settled.playerVp);
    expect(harness.current.adversaryVp).toBe(settled.adversaryVp);

    // The duel settles (supporters return) — and the settled state, VP and
    // transcript are exactly the rules result, unchanged by the choreography.
    duelOptions?.onComplete?.();
    expect(harness.current.board).toEqual(settled.board);
    expect(harness.current.playerVp).toBe(settled.playerVp);
    expect(harness.current.adversaryVp).toBe(settled.adversaryVp);
    expect(harness.current.hand).toEqual(settled.hand);
    expect(harness.transcript.getTranscript().events).toEqual(transcriptBefore);
    // The presentation added no VP: the award is the resolution's own.
    expect(harness.current.playerVp).toBe(resolution?.playerVpGained);
    expect(harness.current.adversaryVp).toBe(resolution?.adversaryVpGained);
  });
});

// ── Face-off beat parity matrix (RISE-0MWMRBRFR0094KR0, parent AC2) ────
//
// Both initiators must drive the **same** presentation beat sequence for the
// same outcome class. Parity is asserted over the beats the shared sequencer
// owns — the comparison window declared once below — and not over the
// adversary's pre-cascade placement flight or its `RISING_CASCADE_HOLD`
// prelude, which sit deliberately outside it: the player's equivalent
// hand→slot flight is owned by RISE-0MWMCVM1E005MS54 and the parent's
// constraints exclude it from this item.
//
// This block is the red-first deliverable for the shared-sequencer item
// (RISE-0MWMRBSHP003UMNO). **First run: green inside the declared window.**
// `presentProgressiveCascade` is already shared by `commitPlay` and
// `startProgressiveAdversaryTurn`, so the in-window beats (face-off
// indication → the decided fight beat → the gate release) match beat for beat
// today. The divergence the producer saw lives in the **pre-window wiring**
// (the adversary's interim pairing repaint, its placement flight and the hold)
// rather than in the cascade; that observation is recorded on the work item.
// The block pins the in-window parity so the sequencer refactor cannot
// regress it.
//
// The fixtures force both the outcome class and the contested slot: every
// other slot is either occupied by a card the attacker cannot coexist with
// (so a contest there is illegal) or empty but timeline-order-illegal, so the
// only legal target is the contested slot. That keeps the adversary's
// deterministic policy — not a hand-picked decision — driving the same
// contest the player is driven into.

/**
 * The comparison window, declared once: it opens at the settled pairing
 * repaint (the state the cascade is measured from) and closes at the gate
 * release. Widening it later is a one-line change here.
 */
const FACE_OFF_BEAT_WINDOW = {
  opensAt: 'repaint',
  closesAt: 'gate-release',
} as const;

type ParityInitiator = 'player' | 'adversary';
type ParityOutcome = 'win' | 'loss' | 'tie';
type ParityMechanic = 'progressiveFaceOff' | 'instantFaceOff';

/** The placing card: equal strength steps per outcome, one per side. */
const PARITY_ATTACKERS: Record<ParityInitiator, Record<ParityOutcome, string>> = {
  // 3 vs 1, 1 vs 3 and 2 vs 2 — the same strength steps on both sides.
  player: { win: 'john-de-courcy', loss: 'aoife-mac-murrough', tie: 'diarmait-mac-murchada' },
  adversary: { win: 'william-de-burgh', loss: 'henry-ii', tie: 'strongbow' },
};

/** The defender: the mirror of {@link PARITY_ATTACKERS} on the other side. */
const PARITY_DEFENDERS: Record<ParityInitiator, Record<ParityOutcome, string>> = {
  player: { win: 'henry-ii', loss: 'william-de-burgh', tie: 'strongbow' },
  adversary: { win: 'aoife-mac-murrough', loss: 'john-de-courcy', tie: 'diarmait-mac-murchada' },
};

/**
 * The second card in the adversary's hand. It keeps the side mobile after its
 * placement (so the immobility end never fires), while the tie filler is
 * deliberately **unplayable** — under `instantFaceOff` the sacrifice rung
 * would otherwise substitute a losing card for the tie and the two initiators
 * would no longer share an outcome class.
 */
const PARITY_FILLERS: Record<ParityOutcome, string> = {
  win: 'henry-ii',
  loss: 'strongbow',
  tie: 'gerald-fitzgerald-desmond',
};

/** The player-side board cards' informative `dateRange.from` (12th century). */
const PARITY_PLAYER_YEARS: Record<string, number> = {
  'john-de-courcy': 1150,
  'aoife-mac-murrough': 1145,
  'diarmait-mac-murchada': 1110,
};

/**
 * Late-era blockers: their adult windows are disjoint from every 12th-century
 * attacker/defender, so the attacker cannot contest an occupied blocker slot.
 */
const PARITY_PLAYER_BLOCKERS = ['grace-omalley', 'hugh-oneill', 'owen-roe-oneill'] as const;
const PARITY_ADVERSARY_BLOCKERS = ['oliver-cromwell', 'william-iii', 'frederick-schomberg'] as const;

const PARITY_BLOCKER_YEARS: Record<string, number> = {
  'grace-omalley': 1530,
  'hugh-oneill': 1550,
  'owen-roe-oneill': 1585,
};

function parityState(
  initiator: ParityInitiator,
  outcome: ParityOutcome,
  slotIndex: number,
): RisingState {
  const attacker = PARITY_ATTACKERS[initiator][outcome];
  const defender = PARITY_DEFENDERS[initiator][outcome];
  // The empty slot sits two to the right of the contested one, with a late-era
  // blocker between them: that blocker's death year is later than every
  // attacker's, so an ordering-legal opening there is impossible. The board is
  // left one slot short of a wall so the end condition never ends the match
  // mid-presentation.
  const emptySlot = slotIndex === 0 ? 2 : 4;
  const base = createInitialState({
    seed: `face-off-beat-parity-${initiator}-${outcome}-${slotIndex}`,
    drawDeck: ['cathal-crobhdearg', 'hugh-de-lacy'],
    startingHand: initiator === 'player' ? [attacker] : [],
    // The adversary draws before it places, so its deck is empty and its hand
    // holds the placing card plus a mobile filler.
    adversaryDeck: initiator === 'player' ? ['king-john'] : [],
    adversaryHand: initiator === 'adversary' ? [attacker, PARITY_FILLERS[outcome]] : [],
  });
  let blocker = 0;
  const board: BoardSlot[] = base.board.map((_slot, index) => {
    if (index === emptySlot) return { player: [], adversary: [] };
    if (index === slotIndex) {
      return initiator === 'player'
        ? { player: [], adversary: [{ adversaryId: defender, eraId: 'norman-lordship' }] }
        : {
            player: [{ spiritId: defender, eraId: 'gaelic', year: PARITY_PLAYER_YEARS[defender]! }],
            adversary: [],
          };
    }
    const ordinal = blocker;
    blocker += 1;
    if (initiator === 'player') {
      return {
        player: [],
        adversary: [{ adversaryId: PARITY_ADVERSARY_BLOCKERS[ordinal]!, eraId: 'plantation-cromwell' }],
      };
    }
    const blockerId = PARITY_PLAYER_BLOCKERS[ordinal]!;
    return {
      player: [{ spiritId: blockerId, eraId: 'gaelic', year: PARITY_BLOCKER_YEARS[blockerId]! }],
      adversary: [],
    };
  });
  return { ...base, board, hand: initiator === 'player' ? [attacker] : [] };
}

interface ParityTrace {
  /** Every recorded entry between the window's two boundaries, in order. */
  readonly window: readonly string[];
  /** The window's presentation beats (timers separated out). */
  readonly beats: readonly string[];
  /** The offsets scheduled through the scene's deterministic clock, in order. */
  readonly timers: readonly number[];
  /** The resolved step outcomes, in step order. */
  readonly outcomes: readonly string[];
}

interface ParityDriveOptions {
  /** Runs between harness construction and the play (e.g. to stage sprites). */
  readonly prepare?: (harness: ReturnType<typeof makeProgressiveHarness>) => void;
}

/**
 * Drive one matrix cell and record its in-window beats through the same spies
 * the surrounding blocks use: the renderer's indications, the animator's
 * fight/duel beats, the controller's repaint/round-boundary/cascade entry and
 * the round hand-off and gate release. Beats are driven by the harness's
 * deterministic clock (`fireBeats`), never a wall-clock sleep.
 */
function driveParityCell(
  initiator: ParityInitiator,
  outcome: ParityOutcome,
  mechanic: ParityMechanic,
  slotIndex: number,
  reducedMotion: boolean,
  options: ParityDriveOptions = {},
): ParityTrace {
  setProgressionMechanicOverride(mechanic);
  const harness = makeProgressiveHarness(
    parityState(initiator, outcome, slotIndex),
    reducedMotion,
  );
  options.prepare?.(harness);

  const log: string[] = [];
  const wrap = (target: object, method: string, label: string): void => {
    const record = target as Record<string, (...args: unknown[]) => unknown>;
    const original = record[method];
    if (typeof original !== 'function') return;
    record[method] = (...args: unknown[]) => {
      log.push(label);
      return original.apply(record, args);
    };
  };
  for (const method of [
    'showFaceOffIndication',
    'showBothCardVpIndication',
    'showTimelineShiftIndication',
    'clearFaceOffIndications',
    'holdDiscardPile',
    'releaseDiscardPile',
  ]) wrap(harness.renderer as unknown as object, method, method);
  for (const method of [
    'revealFaceOffIndication',
    'shiftTimelineCards',
    'playCascadeStep',
    'playTieRemoval',
    'popVp',
    'tuckHelpers',
    'duelExchange',
    'discardToPile',
    'stageReveal',
    'duelPairs',
    'stageClear',
    'playGameResult',
  ]) wrap(harness.animator as unknown as object, method, method);
  const controllerLabels: Record<string, string> = {
    refresh: 'repaint',
    emitRoundBoundary: 'round-boundary',
    presentProgressiveCascade: 'presentProgressiveCascade',
  };
  for (const method of Object.keys(controllerLabels)) {
    wrap(harness.controller as unknown as object, method, controllerLabels[method]!);
  }
  // The controller captured its callbacks at construction, so wrap its own
  // fields (the harness vi.fns still record every call for its own specs).
  const controllerFields = harness.controller as unknown as Record<string, unknown>;
  const wrapCallback = (name: string, label: string): void => {
    const original = controllerFields[name];
    if (typeof original !== 'function') return;
    controllerFields[name] = (...args: unknown[]) => {
      log.push(label);
      (original as (...inner: unknown[]) => unknown).apply(undefined, args);
    };
  };
  wrapCallback('onRoundCompleted', 'hand-off');
  wrapCallback('onSpiritTurnSettled', 'hand-off');
  wrapCallback('onResolutionSequenceReleased', 'gate-release');
  wrapCallback('onGameEnd', 'game-end');
  // The real scheduling surface: what the controller actually puts on the
  // scene clock (in reduced motion it deliberately puts nothing there).
  const scene = (harness.controller as unknown as {
    scene: { time: { delayedCall: (offset: number, fn: () => void) => void } };
  }).scene;
  const delayedCall = scene.time.delayedCall;
  scene.time.delayedCall = (offset: number, fn: () => void) => {
    log.push(`timer:${offset}`);
    delayedCall(offset, fn);
  };

  if (initiator === 'player') {
    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(slotIndex).legal).toBe(true);
  } else {
    const result = harness.controller.startAdversaryTurn();
    expect(result.decision).toBe('place');
    expect(result.play.slotIndex).toBe(slotIndex);
    if (!reducedMotion) {
      // The landing hook opens the hold; it is the pre-window prelude.
      const flight = harness.animator.placeAdversaryOnBoard.mock.calls[0]?.[0];
      flight?.onComplete?.();
    }
  }
  for (let guard = 0; guard < 20 && harness.beats.length > 0; guard += 1) {
    harness.fireBeats();
  }

  const cascadeStart = log.indexOf('presentProgressiveCascade');
  const start = cascadeStart > 0
    ? log.lastIndexOf(FACE_OFF_BEAT_WINDOW.opensAt, cascadeStart)
    : -1;
  const end = start >= 0
    ? log.indexOf(FACE_OFF_BEAT_WINDOW.closesAt, start)
    : -1;
  const window = start >= 0
    ? log.slice(start, end >= 0 ? end + 1 : undefined)
    : log.slice();
  return {
    window,
    beats: window.filter((entry) => !entry.startsWith('timer:')),
    timers: window
      .filter((entry) => entry.startsWith('timer:'))
      .map((entry) => Number(entry.slice('timer:'.length))),
    outcomes: (harness.controller.lastImmediateResolution?.steps ?? []).map(
      (step) => step.outcome,
    ),
  };
}

describe('face-off beat parity matrix (RISE-0MWMRBRFR0094KR0, parent AC2)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  const outcomes = ['win', 'loss', 'tie'] as const;
  const mechanics = ['progressiveFaceOff', 'instantFaceOff'] as const;
  const slots = [0, 2] as const;

  function otherSide(side: ParityInitiator): ParityInitiator {
    return side === 'player' ? 'adversary' : 'player';
  }

  /** The side expected to win the contested step for this initiator. */
  function expectedWinner(initiator: ParityInitiator, outcome: ParityOutcome): string {
    if (outcome === 'tie') return 'tie';
    return outcome === 'win' ? initiator : otherSide(initiator);
  }

  it('drives the same in-window beat sequence from both initiators across the matrix (AC2)', () => {
    for (const outcome of outcomes) {
      for (const mechanic of mechanics) {
        for (const slotIndex of slots) {
          for (const reducedMotion of [false, true] as const) {
            const cell = `${outcome} / ${mechanic} / slot ${slotIndex} / `
              + `${reducedMotion ? 'reduced' : 'full'} motion`;
            const player = driveParityCell('player', outcome, mechanic, slotIndex, reducedMotion);
            const adversary = driveParityCell(
              'adversary', outcome, mechanic, slotIndex, reducedMotion,
            );
            resetProgressionMechanicOverride();
            // The cell really resolved the shared outcome class on **both**
            // paths — a quiet draw/discard can never masquerade as parity.
            expect(player.outcomes, `${cell} (player)`).toEqual([
              expectedWinner('player', outcome),
            ]);
            expect(adversary.outcomes, `${cell} (adversary)`).toEqual([
              expectedWinner('adversary', outcome),
            ]);
            // No beat reachable from one initiator's path is missing from the
            // other's, and the pacing (the offsets scheduled on the scene
            // clock) matches too.
            expect(adversary.window, cell).toEqual(player.window);
          }
        }
      }
    }
  });

  it('pins the exact in-window beat order both initiators drive (AC2)', () => {
    for (const initiator of ['player', 'adversary'] as const) {
      const trace = driveParityCell(initiator, 'win', 'progressiveFaceOff', 0, false);
      resetProgressionMechanicOverride();
      // The settled pairing repaint → the round boundary → the shared cascade
      // entry → the face-off indication → the decided fight beat → the gate
      // release, with the one-step cadence derived from the pacing constants.
      expect(trace.beats, initiator).toEqual([
        'repaint',
        'round-boundary',
        'presentProgressiveCascade',
        'showFaceOffIndication',
        'playCascadeStep',
        'clearFaceOffIndications',
        'hand-off',
        'gate-release',
      ]);
      expect(trace.timers, initiator).toEqual([
        cascadeStepOffset(0),
        cascadeReleaseOffset(1),
      ]);
    }
  });

  it('keeps reduced-motion parity: same beats, no travel, no added hold delay, audio retained (AC2/AC5)', () => {
    const travelBeats = [
      'duelExchange',
      'playTieRemoval',
      'tuckHelpers',
      'shiftTimelineCards',
      'stageReveal',
      'duelPairs',
      'stageClear',
      'discardToPile',
    ] as const;
    for (const outcome of outcomes) {
      for (const mechanic of mechanics) {
        for (const slotIndex of slots) {
          const cell = `${outcome} / ${mechanic} / slot ${slotIndex} / reduced motion`;
          const player = driveParityCell('player', outcome, mechanic, slotIndex, true);
          const adversary = driveParityCell(
            'adversary', outcome, mechanic, slotIndex, true,
          );
          resetProgressionMechanicOverride();
          expect(adversary.beats, cell).toEqual(player.beats);
          // No added hold delay: the whole cascade lands on the commit tick on
          // both paths — nothing is put on the scene clock.
          expect(player.timers, `${cell} (player)`).toEqual([]);
          expect(adversary.timers, `${cell} (adversary)`).toEqual([]);
          // No travel: the duel strokes, tie strokes, tucks, shifts, arena
          // sequence and disposal flights are pure movement and are skipped.
          for (const beat of travelBeats) {
            expect(player.beats, `${cell} (${beat})`).not.toContain(beat);
          }
          // Audio is retained: a decided step keeps its fight beat (the slash
          // and VP pop) rather than dropping the presentation entirely.
          if (outcome !== 'tie') {
            expect(player.beats, cell).toContain('playCascadeStep');
          }
        }
      }
    }
  });

  it('presents the in-place duel beat from both initiators, not just one (AC2)', () => {
    const traces = (['player', 'adversary'] as const).map((initiator) => (
      driveParityCell(initiator, 'win', 'progressiveFaceOff', 2, false, {
        prepare: (harness) => {
          // A live winner sprite and a staged loser give the duel its two
          // combatants. Under `progressiveFaceOff` the winner survives at the
          // contested slot (the duel's attacker) and the loser leaves with the
          // repaint, so its fought-position copy comes from the renderer's
          // disposable ghost — the same staging the duel specs use.
          harness.view.boardSprite = { x: 260, y: 300 };
          (harness.renderer as unknown as { createDisposalFlightGhost: unknown })
            .createDisposalFlightGhost = () => ({
              x: 12, y: 280, alpha: 1, scaleX: 1, destroy: vi.fn(), setPosition: vi.fn(),
            });
        },
      })
    ));
    resetProgressionMechanicOverride();
    const [player, adversary] = traces;
    expect(player.beats).toContain('duelExchange');
    expect(adversary.beats).toContain('duelExchange');
    expect(adversary.window).toEqual(player.window);
  });
});

// ── One shared contested-placement sequencer (RISE-0MWMRBSHP003UMNO) ──
//
// Parent AC4 (producer Q3=B): every contested placement is sequenced by **one**
// private routine in the controller, so the beats cannot drift by initiator
// again. The parity matrix above proves the in-window beats already match; this
// block pins the **pre-window** wiring the shared routine now owns — chiefly
// the pre-resolution pairing repaint, which was adversary-only (divergence 1
// recorded by RISE-0MWMRBRFR0094KR0) — and the two boundaries the refactor
// must not cross:
//
//   - the player's contested hand → slot **flight** stays with
//     RISE-0MWMCVM1E005MS54, so the path without a flight adds no hold and no
//     delay (the shared routine's placement-motion hook is optional);
//   - the round hand-off keeps its kind (player → `onSpiritTurnSettled`,
//     adversary → `onRoundCompleted`) and the round boundary is emitted once.

describe('shared contested-placement sequencer (RISE-0MWMRBSHP003UMNO, parent AC4)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  /**
   * Both initiators' contested **win** on a non-slot-0 slot: the attacker
   * survives, so the pairing (two cards) and the settled outcome (one card)
   * are distinguishable on the board — unlike a slot-0 win, which clears the
   * pair. Reuses the parity matrix's forced-target fixtures unchanged.
   */
  function contestedWinHarness(
    initiator: ParityInitiator,
    reducedMotion = false,
  ): ReturnType<typeof makeProgressiveHarness> {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(parityState(initiator, 'win', 2), reducedMotion);
    // A live hand position and a freshly painted contested-slot card, so the
    // adversary's placement flight (when it runs) starts in the hand and lands
    // on the slot.
    harness.view.handSprite = { x: 512, y: 134 };
    harness.view.boardSprite = { x: 220, y: 300 };
    return harness;
  }

  /** The player's play into the contested slot the fixtures force. */
  function placePlayer(harness: ReturnType<typeof makeProgressiveHarness>): void {
    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);
  }

  /**
   * Land the placement flight (when the path has one) and run every beat the
   * presentation scheduled, so a spec can assert the end state.
   */
  function runPresentation(harness: ReturnType<typeof makeProgressiveHarness>): void {
    harness.animator.placeAdversaryOnBoard.mock.calls[0]?.[0]?.onComplete?.();
    for (let guard = 0; guard < 20 && harness.beats.length > 0; guard += 1) {
      harness.fireBeats();
    }
  }

  /** The board snapshots the controller painted, in paint order. */
  function paintedBoards(harness: ReturnType<typeof makeProgressiveHarness>): RisingState[] {
    const setState = harness.renderer.setState as unknown as ReturnType<typeof vi.fn>;
    return setState.mock.calls.map(([painted]) => painted as RisingState);
  }

  it('paints the pre-resolution pairing before the settled repaint from both initiators (AC4)', () => {
    for (const initiator of ['player', 'adversary'] as const) {
      const harness = contestedWinHarness(initiator);
      if (initiator === 'player') placePlayer(harness);
      else harness.controller.startAdversaryTurn();
      runPresentation(harness);

      const paints = paintedBoards(harness);
      // The pairing: attacker beside defender on the contested slot.
      const pairing = paints.findIndex((painted) =>
        painted.board[2]!.player.length > 0 && painted.board[2]!.adversary.length > 0);
      // The settled outcome: the winner alone on the slot.
      const settled = paints.findIndex((painted, index) =>
        index > pairing
        && painted.board[2]!.player.length + painted.board[2]!.adversary.length === 1);

      expect(pairing, `${initiator}: the shared routine paints the pre-resolution pairing`)
        .toBeGreaterThanOrEqual(0);
      expect(settled, `${initiator}: the settled outcome repaints after the pairing`)
        .toBeGreaterThan(pairing);
    }
  });

  it('keeps the shared cadence and adds no hold where the path has no flight (flight scope AC)', () => {
    const player = contestedWinHarness('player');
    placePlayer(player);
    // The contested card flight is **not** added here (RISE-0MWMCVM1E005MS54):
    // with no flight to wait for there is no hold, so the cascade keeps its own
    // derived cadence from the commit tick — never an added delay.
    expect(player.beats.map((beat) => beat.offset)).toEqual([
      cascadeStepOffset(0),
      cascadeReleaseOffset(1),
    ]);

    const adversary = contestedWinHarness('adversary');
    expect(adversary.controller.startAdversaryTurn().decision).toBe('place');
    // The adversary's placement motion is supplied to the shared routine as its
    // placement hook: its landing opens the existing hold (never a new window)
    // and only then does the same cadence run.
    const flight = adversary.animator.placeAdversaryOnBoard.mock.calls[0]![0];
    flight.onComplete?.();
    expect(adversary.beats.map((beat) => beat.offset)).toEqual([RISING_CASCADE_HOLD]);
    adversary.fireBeats();
    expect(adversary.beats.map((beat) => beat.offset)).toEqual([
      cascadeStepOffset(0),
      cascadeReleaseOffset(1),
    ]);
  });

  it('lands the pairing, the settled state and the beats on the commit tick under reduced motion (AC5)', () => {
    for (const initiator of ['player', 'adversary'] as const) {
      const harness = contestedWinHarness(initiator, true);
      if (initiator === 'player') placePlayer(harness);
      else harness.controller.startAdversaryTurn();

      // No travel and no added hold delay: nothing is put on the scene clock.
      expect(harness.beats, initiator).toEqual([]);
      // The settled outcome is already the board on screen, and the round is
      // handed on exactly once — with each initiator's own hand-off kind.
      expect(
        harness.current.board[2]!.player.length + harness.current.board[2]!.adversary.length,
        initiator,
      ).toBe(1);
      const handOff = initiator === 'player'
        ? harness.onSpiritTurnSettled
        : harness.onRoundCompleted;
      expect(handOff, initiator).toHaveBeenCalledTimes(1);
    }
  });

  it('still emits the round boundary exactly once per contested turn from both initiators', () => {
    for (const initiator of ['player', 'adversary'] as const) {
      const harness = contestedWinHarness(initiator);
      const controller = harness.controller as unknown as Record<string, unknown>;
      const original = controller.emitRoundBoundary as (...args: unknown[]) => unknown;
      const boundaries: unknown[][] = [];
      controller.emitRoundBoundary = (...args: unknown[]) => {
        boundaries.push(args);
        return original.apply(controller, args);
      };

      if (initiator === 'player') placePlayer(harness);
      else harness.controller.startAdversaryTurn();
      runPresentation(harness);

      // The interim pairing repaint is presentation only: it never raises a
      // round boundary, so the turn completes exactly once, at the settled
      // state, on both paths.
      expect(boundaries, initiator).toHaveLength(1);
      expect(boundaries[0]!.length, initiator).toBe(2);
    }
  });
});

// ── Placement flight → duel integration (RISE-0MWC4XM3V00439UN) ──
//
// The contested placement's attacker flight and the cascade's duel are two
// pieces this item proves still compose in the right order: the attacker flies
// into the contested slot first (`placeOnBoard`'s adversary form, including the
// turn-over-then-slide order of RISE-0MWBX68GF0066W77), the flight's **landing
// hook** — never the flight's start — opens `RISING_CASCADE_HOLD`, the settled
// repaint follows the hold, and only then do the support tucks
// (`tuckHelpers`, RISE-0MVLHZW7B003XEHV / RISE-0MVPWP2LZ0094T7W) run and the
// duel begin. This item consumes those pieces and introduces no production
// code (its dependency edge on RISE-0MWBX68GF0066W77 is recorded): the
// regression below asserts the order the duel must wait for — flight lands →
// tuck → duel, never duel-before-flight and never tuck-after-duel.

describe('placement flight → duel integration (RISE-0MWC4XM3V00439UN)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  /**
   * An adversary contested placement into a **non-slot-0** slot with support
   * on both sides: the adversary holds slot 1, the player holds slots 2–3.
   * King John (base 3, d. 1216) attacks aoife (base 1, d. 1188) at slot 2, with
   * henry-ii (base 1) at slot 1 backing the adversary (+1) and
   * richard-de-clare-strongbow (base 3) at slot 3 backing the player (+2), so
   * the totals are 4:3 — a **winning** adversary play, which is the rung the
   * policy takes first (a winning placement is made even while a draw is
   * legal). A non-slot-0 step shifts nothing, so the winner keeps its slot and
   * a live foe pair remains for the duel to stage (exactly like the
   * player-side duel preset). The spare henry-ii (listed before the explicit
   * hand, so it stays in the deck) keeps the adversary mobile after the play,
   * so the round hands on rather than ending the match.
   */
  function adversaryDuelFlightState(): RisingState {
    const base = createInitialState({
      seed: 'adversary-duel-flight',
      drawDeck: ['diarmait-mac-murchada'],
      startingHand: [],
      adversaryDeck: ['king-john', 'henry-ii'],
      adversaryHand: ['king-john'],
    });
    const board: BoardSlot[] = base.board.map((_slot, index) => {
      if (index === 1) {
        return { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] };
      }
      if (index === 2) {
        return {
          player: [{ spiritId: 'aoife-mac-murrough', eraId: 'norman-lordship', year: 1145 }],
          adversary: [],
        };
      }
      if (index === 3) {
        return {
          player: [{ spiritId: 'richard-de-clare-strongbow', eraId: 'norman-lordship', year: 1150 }],
          adversary: [],
        };
      }
      return { player: [], adversary: [] };
    });
    return { ...base, board, playerVp: 0, adversaryVp: 0 };
  }

  it('starts the duel only after the placement flight lands, the hold beats and the tucks run (AC1/AC5)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(adversaryDuelFlightState());
    // The hand position the player sees and the freshly painted contested-slot
    // board card: the flight must start at the former and land on the latter.
    harness.view.handSprite = { x: 512, y: 134 };
    harness.view.boardSprite = { x: 200, y: 300 };
    // The loser (aoife) left the board with the resolution, so its duel
    // stand-in is a staged ghost at the position it fought on — the same
    // override the player-side duel preset uses.
    (harness.renderer as unknown as { createDisposalFlightGhost: ReturnType<typeof vi.fn> })
      .createDisposalFlightGhost = vi.fn(
      (_side: unknown, _cardId: unknown, source: { x: number; y: number }) => ({
        x: source.x,
        y: source.y,
        alpha: 1,
        scaleX: 1,
        destroy: vi.fn(),
      }),
    );

    // Trace the presentation's ordering: the flight's landing, the tucks and
    // the duel each record when they run.
    const order: string[] = [];
    const tuck = harness.animator.tuckHelpers as unknown as ReturnType<typeof vi.fn>;
    tuck.mockImplementation((options: {
      deferReturn?: boolean;
      onTucked?: () => void;
      onComplete?: () => void;
    }) => {
      if (options.deferReturn) {
        order.push('tuck');
        options.onTucked?.();
        return () => {
          order.push('return');
          options.onComplete?.();
        };
      }
      options.onComplete?.();
      return undefined;
    });
    let duelOptions: {
      attacker?: { cardId?: string };
      defender?: { cardId?: string };
      attackerFinalStrength?: number;
      defenderFinalStrength?: number;
      onComplete?: () => void;
    } | undefined;
    const duel = harness.animator.duelExchange as unknown as ReturnType<typeof vi.fn>;
    duel.mockImplementation((options: typeof duelOptions) => {
      // The duel is async: completion only fires when the test drives it.
      order.push('duel');
      duelOptions = options;
    });

    const result = harness.controller.startAdversaryTurn();

    // The policy sized the fixture: a decided adversary win at a non-slot-0
    // slot, so the attacker stays on the board and the duel can stage.
    expect(result.decision).toBe('place');
    expect(result.play.adversaryId).toBe('king-john');
    expect(result.play.slotIndex).toBe(2);
    const step = harness.controller.lastImmediateResolution?.steps[0];
    expect(step?.outcome).toBe('adversary');
    expect(step?.shifted).toBe(false);

    // AC1 — the card is **in flight**: the attacker was rewound to the
    // captured hand position and flies to the contested slot. Nothing else has
    // been scheduled, so the duel cannot be running — not even the hold.
    expect(harness.animator.placeAdversaryOnBoard).toHaveBeenCalledTimes(1);
    const flight = harness.animator.placeAdversaryOnBoard.mock.calls[0]![0];
    expect({ x: flight.target.x, y: flight.target.y }).toEqual({ x: 512, y: 134 });
    expect(flight.destination).toEqual({ x: 200, y: 300 });
    expect(harness.beats).toHaveLength(0);
    expect(order).toEqual([]);

    // The duel waits for the flight's **landing hook** — the same
    // `placeOnBoard` `onComplete` the pre-duel placement used, consumed
    // unchanged (RISE-0MWBX68GF0066W77 AC4): the landing opens only the hold,
    // never the cascade beats and never the duel.
    flight.onComplete();
    expect(harness.beats.map((beat) => beat.offset)).toEqual([RISING_CASCADE_HOLD]);
    expect(order).toEqual([]);

    // The hold beat settles the outcome (`placeOnBoard` → `RISING_CASCADE_HOLD`
    // → settled repaint) and only then presents the cascade: the step beat is
    // now scheduled but still not run.
    harness.fireBeats();
    expect(topOfStack(harness.current.board, 2, 'adversary')?.adversaryId).toBe('king-john');
    expect(harness.current.board[2]!.player).toHaveLength(0);
    expect(harness.beats.map((beat) => beat.offset)).toEqual([
      0, // the step's duel beat
      cascadeReleaseOffset(1), // the release: fixed by the unchanged cadence
    ]);
    expect(order).toEqual([]);

    // The step beat: both sides' support tucks in first (deferred), and only
    // once every side is tucked does the duel begin — never the legacy lunge
    // beat, and never a duel before the flight or after the tuck (AC5).
    const stepBeat = harness.beats.find((beat) => beat.offset === 0);
    expect(stepBeat).toBeTruthy();
    stepBeat!.fn();
    expect(order).toEqual(['tuck', 'tuck', 'duel']);
    expect(harness.animator.playCascadeStep).not.toHaveBeenCalled();
    // AC1/AC3 — the duel's combatants are the step record's own winner/loser
    // ids: the flown attacker and the loser it left on the board, and the
    // truthful display strengths (legacy attrition off: the attacker pays
    // nothing, the defender falls to zero and crumbles).
    expect(duelOptions?.attacker?.cardId).toBe(step?.adversaryId);
    expect(duelOptions?.defender?.cardId).toBe(step?.loserCardId);
    expect(duelOptions?.attackerFinalStrength).toBe(3);
    expect(duelOptions?.defenderFinalStrength).toBe(0);

    // The duel resolves: the surviving supporters animate back — return only
    // after the duel (AC2).
    duelOptions?.onComplete?.();
    expect(order).toEqual(['tuck', 'tuck', 'duel', 'return', 'return']);

    // The gate release is the unchanged derived offset: the duel never blocks
    // the resolution gate (cadence Q3: B), and the round hands on exactly once.
    const release = harness.beats.find((beat) => beat.offset === cascadeReleaseOffset(1));
    expect(release).toBeTruthy();
    release!.fn();
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.onResolutionSequenceReleased).toHaveBeenCalledTimes(1);
    expect(harness.onRoundCompleted).toHaveBeenCalledTimes(1);
  });
});

// ── Tied slot: no winner anywhere (RISE-0MVRMID1B0098HAY) ─────

/**
 * A state one player play away from contesting an adversary-held slot with an
 * **exact-strength tie**: John de Courcy (strength 3, d. 1219) against William
 * de Burgh (strength 3, d. 1206) — contemporaries, one card each side, so
 * neither side carries a support or chronological bonus and the totals are
 * 3 vs 3. (Ruaidrí Ua Conchobair held this role until the balance pass,
 * RISE-0MVPZ33MJ002CRJC, cut him to strength 1.)
 */
function tiedContestState(slotIndex: number): RisingState {
  const base = createInitialState({
    seed: `progressive-tie-${slotIndex}`,
    drawDeck: ['diarmait-mac-murchada'],
    startingHand: [],
    adversaryDeck: ['henry-ii'],
    adversaryHand: [],
  });
  return {
    ...base,
    board: base.board.map((_slot, index) =>
      index === slotIndex
        ? { player: [], adversary: [{ adversaryId: 'william-de-burgh', eraId: 'norman-lordship' }] }
        : { player: [], adversary: [] },
    ),
    hand: ['john-de-courcy'],
    playerVp: 3,
    adversaryVp: 4,
  };
}

describe('tied slot presentation (RISE-0MVRMID1B0098HAY)', () => {
  pinLegacySlotZeroShift();
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('records a drawn duel as two removals with no VP award and no both-card detail (AC1)', () => {
    const resolution = resolveImmediateFaceOffs(
      board([card('p0', 'player', 1, 3, 1198), card('a0', 'adversary', 1, 3, 1206)]),
      { side: 'player', slotIndex: 1 },
    );
    const state = createInitialState({ seed: 'tie-transcript' });
    const recorder = new TheRisingTranscriptRecorder(state);

    recorder.recordImmediateResolution(state.turn, resolution, {
      direction: 'player-play',
      startingPlayerVp: 3,
      startingAdversaryVp: 4,
    });

    const events = recorder.getTranscript().events;
    // The battle is recorded; nothing scored, so no award and no both-card
    // detail follow it.
    expect(eventTypes(events)).toEqual(['immediate-face-off']);
    expect(events[0]).toMatchObject({
      type: 'immediate-face-off',
      slotIndex: 1,
      tie: true,
      outcome: 'tie',
      winner: null,
      loser: null,
      loserRemoved: null,
      loserCardId: null,
      playerWon: false,
      bothCardVp: false,
      // Both tied cards left the board — the record states the mutual removal.
      removedCardIds: ['p0', 'a0'],
    });
  });

  it('drives a tied slot end to end and presents the tie without a winner flourish (AC4)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const before = tiedContestState(2);
    const harness = makeProgressiveHarness(before);

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);

    // The rules resolved a tie: both cards left, nobody scored.
    expect(harness.controller.lastImmediateResolution?.steps).toHaveLength(1);
    expect(harness.controller.lastImmediateResolution?.steps[0]).toMatchObject({
      slotIndex: 2,
      outcome: 'tie',
      winner: null,
      loser: null,
      shifted: false,
      playerVp: 0,
      adversaryVp: 0,
    });
    expect(harness.current.board[2]).toEqual({ player: [], adversary: [] });
    expect(harness.current.playerVp).toBe(before.playerVp);
    expect(harness.current.adversaryVp).toBe(before.adversaryVp);

    // The panel is painted on the step's beat, so the scene calls land once the
    // scheduled beats fire.
    harness.fireBeats();

    // The scene is told it was a tie: no winning side, no VP badge.
    expect(harness.renderer.showFaceOffIndication).toHaveBeenCalledTimes(1);
    expect(harness.renderer.showFaceOffIndication.mock.calls[0]![0]).toMatchObject({
      slotIndex: 2,
      outcome: 'tie',
      winner: null,
      loser: null,
      playerVp: 0,
      adversaryVp: 0,
    });
    expect(harness.renderer.showBothCardVpIndication).not.toHaveBeenCalled();

    // The animator gets the mutual-destruction beat — one strike per tied card
    // — and never the winner's fight beat or a duel (AC4: a tied step never
    // duels; it keeps the existing tie removal).
    // TODO(RISE-0MWR0QDFW002I4LZ, parent RISE-0MWQZDKGO003V7VD): this is the
    // stale "a tied step never duels" pin. Rewrite it to assert the arena
    // sequence for the same step (`expectArenaStep`) and that the tie leaves
    // through `duelPairs`' `tieRemoval`, not `playTieRemoval`.
    expect(harness.animator.playCascadeStep).not.toHaveBeenCalled();
    expect(harness.animator.duelExchange).not.toHaveBeenCalled();
    expect(harness.animator.playTieRemoval).toHaveBeenCalledTimes(1);
    const tieBeat = harness.animator.playTieRemoval.mock.calls[0]![0] as {
      stepIndex: number;
      strikes: readonly { x: number; y: number }[];
    };
    expect(tieBeat.strikes).toHaveLength(2);
    // The two strike points straddle the slot centre (one per tied card).
    expect(tieBeat.strikes[0]!.x).toBe(tieBeat.strikes[1]!.x);
    expect(tieBeat.strikes[0]!.y).not.toBe(tieBeat.strikes[1]!.y);

    // The transcript records the drawn duel only: no VP award, no both-card
    // event.
    expect(eventTypes(harness.transcript.getTranscript().events)).toEqual([
      'placement-attempted',
      'immediate-face-off',
    ]);
  });

  it('still shifts the timeline when slot 0 ties, and awards nobody (AC3)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const before = tiedContestState(0);
    const harness = makeProgressiveHarness(before);

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(0).legal).toBe(true);

    expect(harness.controller.lastImmediateResolution?.steps[0]).toMatchObject({
      slotIndex: 0,
      outcome: 'tie',
      shifted: true,
      bothCardVp: false,
      ownStrengthVp: 0,
      playerVp: 0,
      adversaryVp: 0,
    });
    // Nobody scored and the board holds neither tied card.
    expect(harness.current.playerVp).toBe(before.playerVp);
    expect(harness.current.adversaryVp).toBe(before.adversaryVp);
    expect(
      harness.current.board.some(
        (slot) => slot.player.length > 0 || slot.adversary.length > 0,
      ),
    ).toBe(false);

    // A slot-0 tie still animates the shift, and shows no both-card award.
    expect(harness.renderer.showTimelineShiftIndication).toHaveBeenCalledTimes(1);
    expect(harness.animator.shiftTimelineCards).toHaveBeenCalledTimes(1);
    expect(harness.renderer.showBothCardVpIndication).not.toHaveBeenCalled();
    expect(eventTypes(harness.transcript.getTranscript().events)).toEqual([
      'placement-attempted',
      'immediate-face-off',
      'timeline-shift',
    ]);

    harness.fireBeats();
    expect(harness.animator.playTieRemoval).toHaveBeenCalledTimes(1);
    expect(harness.animator.playCascadeStep).not.toHaveBeenCalled();
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
  });
});

// ── Adversary placement flight (RISE-0MVN2IDVL002NA9C) ─────
//
// The adversary's placement presentation is wired into the one adversary
// round path (the public `startAdversaryTurn`, which delegates to the
// progressive round). These tests pin the controller-side contract: the hand
// source is captured **before** the repaint, the animator entry point is
// reached exactly once for a placement that stays on the board, the renderer
// overlay is installed only for a face-down hand, and nothing about the round
// completion changes.

describe('adversary placement flight (RISE-0MVN2IDVL002NA9C)', () => {
  // The won-attack expectations here assume the slot-0 winner leaves with the
  // shift, so the block pins the legacy shift behaviour behind the flag
  // override (RISE-0MWJ8K6TZ006UY94 AC3).
  pinLegacySlotZeroShift();
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  /** An adversary round that must place: no deck left, two cards in hand. */
  function adversaryPlaceState(): RisingState {
    return createInitialState({
      seed: 'adversary-placement-flight',
      drawDeck: ['diarmait-mac-murchada'],
      startingHand: [],
      adversaryDeck: [],
      adversaryHand: ['strongbow', 'henry-ii'],
    });
  }

  it('flies the placed card from its hand slot after the state is applied (AC1)', () => {
    const harness = makeProgressiveHarness(adversaryPlaceState());
    // The hand renders the played card here, and the repaint puts the board
    // card there — captured as separate objects so the flight source and the
    // resting spot can be told apart.
    const handSprite = { x: 512, y: 134 };
    const boardSprite = { x: 260, y: 300 };
    let spriteAtApply: { x: number; y: number } | undefined;
    const applyState = harness.controller.applyState.bind(harness.controller);
    vi.spyOn(harness.controller, 'applyState').mockImplementation((state) => {
      applyState(state);
      // The painted board card exists only once the new state is applied.
      harness.view.boardSprite = boardSprite;
      spriteAtApply = { ...boardSprite };
    });
    harness.view.handSprite = handSprite;

    const result = harness.controller.startAdversaryTurn();

    expect(result.decision).toBe('place');
    // strongbow (2) is the strongest hand card since the balance pass
    // (RISE-0MVPZ33MJ002CRJC) cut henry-ii to strength 1.
    expect(result.play.adversaryId).toBe('strongbow');
    // The painted board card was read *after* applyState (never a stale
    // sprite), and it started the flight at the hand position the player just
    // saw, not at its resting spot.
    expect(spriteAtApply).toEqual({ x: 260, y: 300 });
    expect(harness.animator.placeAdversaryOnBoard).toHaveBeenCalledTimes(1);
    const options = harness.animator.placeAdversaryOnBoard.mock.calls[0][0];
    expect(options.target).toBe(boardSprite);
    expect(options.destination).toEqual({ x: 260, y: 300 });
    expect({ x: boardSprite.x, y: boardSprite.y }).toEqual(handSprite);
    // The hand is face-down by default, so the flight shows the card back and
    // asks for the landing reveal.
    expect(options.reveal).toBe(true);
    expect(harness.renderer.showAdversaryCardBack).toHaveBeenCalledTimes(1);
    expect(harness.renderer.showAdversaryCardBack.mock.calls[0][1]).toBe('strongbow');
    // Fire-and-forget: the round still completed on the same tick.
    expect(harness.onRoundCompleted).toHaveBeenCalledTimes(1);
  });

  it('reveals the face only at the in-hand turn-over midpoint, and the landing hook follows it (AC1/AC2)', () => {
    const harness = makeProgressiveHarness(adversaryPlaceState());
    harness.view.handSprite = { x: 512, y: 134 };
    harness.view.boardSprite = { x: 260, y: 300 };

    harness.controller.startAdversaryTurn();

    const options = harness.animator.placeAdversaryOnBoard.mock.calls[0][0];
    // Until the animator reaches the turn-over midpoint the overlay is still in
    // place, so the face is never pre-released.
    expect(harness.renderer.showSpiritFace).not.toHaveBeenCalled();
    options.onReveal?.();
    expect(harness.renderer.showSpiritFace).toHaveBeenCalledTimes(1);
    expect(harness.renderer.showSpiritFace.mock.calls[0][1]).toBe('strongbow');
    // The reveal is a midpoint beat: the landing hook (the contested hold) only
    // runs once the animator reports the slide has landed.
    const order: string[] = [];
    options.onReveal = () => order.push('reveal');
    options.onComplete = () => order.push('land');
    options.onReveal?.();
    options.onComplete?.();
    expect(order).toEqual(['reveal', 'land']);
  });

  it('flies a revealed hand face-up with no overlay and no flip (AC2)', () => {
    const harness = makeProgressiveHarness(adversaryPlaceState());
    harness.view.handSprite = { x: 512, y: 134 };
    harness.view.boardSprite = { x: 260, y: 300 };
    // The dev-only "Reveal AI Cards" toggle has already opened the hand.
    harness.view.facesHidden = false;

    harness.controller.startAdversaryTurn();

    // The mode is read at play time: nothing forces a card back onto a
    // revealed hand, and no reveal beat is requested.
    expect(harness.renderer.showAdversaryCardBack).not.toHaveBeenCalled();
    const options = harness.animator.placeAdversaryOnBoard.mock.calls[0][0];
    expect(options.reveal).toBe(false);
  });

  it('falls back to the hand-row anchors when the hand sprite is gone (AC1)', () => {
    const harness = makeProgressiveHarness(adversaryPlaceState());
    harness.view.boardSprite = { x: 260, y: 300 };

    harness.controller.startAdversaryTurn();

    // No hand sprite (a repaint raced the decision): the flight still starts
    // from the hand row, never from the destination (which would teleport it).
    // The anchor is the played card's own hand slot — strongbow now plays from
    // index 0 (henry-ii held index 1 before the balance pass, RISE-0MVPZ33MJ002CRJC).
    const options = harness.animator.placeAdversaryOnBoard.mock.calls[0][0];
    expect({ x: harness.view.boardSprite.x, y: harness.view.boardSprite.y })
      .toEqual({ x: 40, y: 120 });
    expect(options.destination).toEqual({ x: 260, y: 300 });
  });

  // ── Contested placements: the attack contract (RISE-0MVXBSQS9006OLMS) ────
  //
  // The test-first slice of the "Show attacking AI cards" epic
  // (RISE-0MVWW0T34008WTTQ). These pins replace the retired no-flight
  // assertion above: a contested adversary placement must present as an
  // **attack** — the played card flies from the captured hand position to the
  // contested slot, both combatants stay on the slot until the flight lands,
  // and the settled outcome lands only after the flight. They were authored
  // **red** with Vitest's `it.fails` (the repo's test-first convention,
  // RISE-0MV5QQZDD00112QN); RISE-0MVXBSR4I008N0PF flipped them to plain
  // `it` when `animateAdversaryPlacement` stopped returning early for
  // `resolutionSteps > 0`. The green fixture-sanity test below proves each
  // fixture genuinely resolves one or more cascade steps, so a red pin can
  // never be a fixture or compile error.

  /** strongbow (2) attacks the player-held slot 0 and wins: aoife (1). */
  function contestedWonState(): RisingState {
    const base = adversaryPlaceState();
    return {
      ...base,
      board: base.board.map((slot, index) =>
        index === 0
          ? { player: [{ spiritId: 'aoife-mac-murrough', eraId: 'gaelic', year: 1145 }], adversary: [] }
          : slot,
      ),
    };
  }

  /** strongbow (2) attacks the player-held slot 0 and loses: john-de-courcy (3). */
  function contestedLostState(): RisingState {
    const base = adversaryPlaceState();
    return {
      ...base,
      board: base.board.map((slot, index) =>
        index === 0
          ? { player: [{ spiritId: 'john-de-courcy', eraId: 'gaelic', year: 1116 }], adversary: [] }
          : slot,
      ),
    };
  }

  /** william-de-burgh (3) attacks the player-held slot 0 and ties it: john-de-courcy (3). */
  function contestedTiedState(): RisingState {
    const base = createInitialState({
      seed: 'adversary-contested-tie',
      drawDeck: ['diarmait-mac-murchada'],
      startingHand: [],
      adversaryDeck: ['henry-ii'],
      adversaryHand: ['william-de-burgh'],
    });
    return {
      ...base,
      board: base.board.map((slot, index) =>
        index === 0
          ? { player: [{ spiritId: 'john-de-courcy', eraId: 'gaelic', year: 1116 }], adversary: [] }
          : slot,
      ),
    };
  }

  it('builds won/lost/tied contested fixtures that each resolve at least one cascade step', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    // The green fixture contract: whatever the presentation becomes, these
    // states must genuinely resolve — the attacker actually contests the slot
    // and the cascade runs, so the red pins below fail on the presentation,
    // never on a quiet policy decision (a draw/discard) or an empty cascade.
    for (const [label, state] of [
      ['won', contestedWonState()],
      ['lost', contestedLostState()],
      ['tied', contestedTiedState()],
    ] as const) {
      const harness = makeProgressiveHarness(state);
      harness.view.handSprite = { x: 512, y: 134 };
      const result = harness.controller.startAdversaryTurn();
      expect(result.decision, label).toBe('place');
      const steps = harness.controller.lastImmediateResolution?.steps.length ?? 0;
      expect(steps, label).toBeGreaterThan(0);
    }
  });

  it(
    'flies a contested placement once, from the captured hand position, to the contested slot (AC2)',
    () => {
      setProgressionMechanicOverride('progressiveFaceOff');
      const harness = makeProgressiveHarness(contestedWonState());
      // The hand position the player sees and the freshly painted board card:
      // the flight must start at the former and land on the latter.
      harness.view.handSprite = { x: 512, y: 134 };
      harness.view.boardSprite = { x: 260, y: 300 };

      harness.controller.startAdversaryTurn();

      // The contested placement is flown — the attack is presented as a
      // flight, not left to the settled repaint.
      expect(harness.animator.placeAdversaryOnBoard).toHaveBeenCalledTimes(1);
      const options = harness.animator.placeAdversaryOnBoard.mock.calls[0][0];
      // The flight lands on the contested slot (the painted board card).
      expect(options.destination).toEqual({ x: 260, y: 300 });
      // The flying card starts where the player saw it in the hand row,
      // never teleported to the destination.
      expect({ x: harness.view.boardSprite.x, y: harness.view.boardSprite.y })
        .toEqual({ x: 512, y: 134 });
      // A face-down hand flies face-down and reveals on landing.
      expect(options.reveal).toBe(true);
    },
  );

  it(
    'keeps both combatants on the contested slot through the flight and the hold, for a won, a lost and a tied attack (AC2/AC3/AC4)',
    () => {
      setProgressionMechanicOverride('progressiveFaceOff');
      for (const [label, state] of [
        ['won', contestedWonState()],
        ['lost', contestedLostState()],
        ['tied', contestedTiedState()],
      ] as const) {
        const harness = makeProgressiveHarness(state);
        harness.view.handSprite = { x: 512, y: 134 };
        harness.view.boardSprite = { x: 260, y: 300 };

        harness.controller.startAdversaryTurn();

        // The start tick paints the **placed** board (`result.state`), so the
        // pre-resolution pairing — attacker beside defender — is the board the
        // presentation starts from.
        expect(harness.current.board[0].player.length, label).toBe(1);
        expect(harness.current.board[0].adversary.length, label).toBe(1);

        // The flight lands and the **hold** begins: the outcome has not been
        // applied yet — both combatants stay on the slot through the face-off
        // presentation, scheduled at the existing cascade hold constant, never
        // a new hardcoded millisecond window (AC1/AC2).
        const flight = harness.animator.placeAdversaryOnBoard.mock.calls[0]![0];
        flight?.onComplete?.();
        expect(harness.beats, label).toHaveLength(1);
        expect(harness.beats[0]!.offset, label).toBe(RISING_CASCADE_HOLD);
        expect(harness.current.board[0].player.length, label).toBe(1);
        expect(harness.current.board[0].adversary.length, label).toBe(1);

        // The hold beat lands: the settled repaint applies the outcome, and
        // the held sprite is cleaned up — for the lost case the losing
        // attacker leaves with the repaint, never an orphaned sprite (AC6).
        harness.fireBeats();
        expect(harness.current.board[0].player.length, label).toBe(0);
        expect(harness.current.board[0].adversary.length, label).toBe(0);
      }
    },
  );

  it(
    'still presents the contested attack under reduced motion — the snap keeps the flight beat (AC5)',
    () => {
      setProgressionMechanicOverride('progressiveFaceOff');
      const harness = makeProgressiveHarness(contestedWonState(), true);
      harness.view.handSprite = { x: 512, y: 134 };
      harness.view.boardSprite = { x: 260, y: 300 };

      harness.controller.startAdversaryTurn();

      // Reduced motion removes the travel, never the placement beat: the
      // attack snaps to the contested slot and the settled state + beats land
      // on the same tick, so the round still completes exactly once.
      expect(harness.animator.placeAdversaryOnBoard).toHaveBeenCalledTimes(1);
      expect(harness.beats).toHaveLength(0);
      expect(harness.onRoundCompleted).toHaveBeenCalledTimes(1);
    },
  );

  it('completes the round exactly once and lands the correct won/lost outcome after the presentation (AC4/AC5)', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    // A slot-0 contest is a cascade shift: **both** combatants leave the slot
    // when the step is applied and the winner also scores its own stack, so
    // the settled board is empty either way and the outcome is read from the
    // VP totals — the presentation must never change them (AC5).
    for (const [label, state, playerVp, adversaryVp] of [
      // strongbow (2) beats aoife (1): 1 for the loser + 2 for its own stack.
      ['won', contestedWonState(), 0, 3],
      // john-de-courcy (3) beats strongbow (2): 2 for the loser + 3 for its own.
      // (The tie presentation is covered by the dedicated tie specs: an
      // adversary-initiated tie is no longer forceable now that a spare deck
      // card makes `draw` legal, and the immobility end makes an empty-deck
      // adversary end the match instead.)
      ['lost', contestedLostState(), 5, 0],
    ] as const) {
      const harness = makeProgressiveHarness(state);
      harness.view.handSprite = { x: 512, y: 134 };
      harness.view.boardSprite = { x: 260, y: 300 };
      const result = harness.controller.startAdversaryTurn();

      expect(result.decision, label).toBe('place');
      const beforeVp = state.playerVp;
      // The outcome lands only after the flight landing **and** the hold: fire
      // the mock's landing hook, then the hold beat (which settles the state
      // and schedules the face-off beats), then the cascade beats themselves.
      // Exactly one round hand-off, and the rules state is the pure cascade
      // result, never mutated by the presentation.
      const flight = harness.animator.placeAdversaryOnBoard.mock.calls[0]?.[0];
      flight?.onComplete?.();
      // The landing opened the hold: the pairing is still on stage and the
      // round has not been handed on (AC1).
      expect(harness.onRoundCompleted, label).not.toHaveBeenCalled();
      expect(harness.current.board[0].player.length, label).toBe(1);
      expect(harness.current.board[0].adversary.length, label).toBe(1);
      harness.fireBeats(); // the hold beat: settled repaint, beats scheduled
      expect(harness.onRoundCompleted, label).not.toHaveBeenCalled();
      harness.fireBeats(); // the cascade beats: fight/VP/shift, then release
      expect(harness.onRoundCompleted, label).toHaveBeenCalledTimes(1);
      expect(harness.current.board[0].player.length, label).toBe(0);
      expect(harness.current.board[0].adversary.length, label).toBe(0);
      expect(harness.current.playerVp, label).toBe(beforeVp + playerVp);
      expect(harness.current.adversaryVp, label).toBe(state.adversaryVp + adversaryVp);
      expect(harness.current, label).toBe(result.state);
    }
  });

  it('presents no placement flight on a draw turn (AC3)', () => {
    const state = createInitialState({
      seed: 'adversary-draw-flight',
      drawDeck: ['diarmait-mac-murchada'],
      startingHand: [],
      adversaryDeck: ['strongbow'],
      adversaryHand: [],
    });
    const harness = makeProgressiveHarness(state);

    const result = harness.controller.startAdversaryTurn();

    expect(result.decision).toBe('draw');
    // Only the draw is presented; the placement entry point stays untouched.
    expect(harness.animator.placeAdversaryOnBoard).not.toHaveBeenCalled();
  });

  it('presents no flight when the played card is no longer on the board (AC5)', () => {
    const harness = makeProgressiveHarness(adversaryPlaceState());
    harness.view.handSprite = { x: 512, y: 134 };
    // A missing sprite is a no-op: no throw, no animation call.
    harness.view.boardSprite = undefined;

    expect(() => harness.controller.startAdversaryTurn()).not.toThrow();
    expect(harness.animator.placeAdversaryOnBoard).not.toHaveBeenCalled();
    expect(harness.onRoundCompleted).toHaveBeenCalledTimes(1);
  });

  it('never mutates the rules state to present the flight (AC5)', () => {
    const harness = makeProgressiveHarness(adversaryPlaceState());
    harness.view.handSprite = { x: 512, y: 134 };
    harness.view.boardSprite = { x: 260, y: 300 };

    const result = harness.controller.startAdversaryTurn();

    // The settled state is exactly what the rules produced: the presentation
    // moved a display object, not the board.
    expect(harness.current).toBe(result.state);
    expect(harness.current.adversaryHand).toEqual(['henry-ii']);
    expect(topOfStack(harness.current.board, 0, 'adversary')?.adversaryId).toBe('strongbow');
  });
});

// ── Adversary discard flight (RISE-0MW3MIO0F003BLPL) ───────
//
// The adversary's discard presents the same beat as the player's, on the hand
// the player cannot see: the card leaves its hand position face-down, flies to
// the adversary discard pile centre and is revealed on landing. These tests
// pin the controller contract — the source is captured **before** the repaint,
// the pile is held until the landing, and the round hand-off waits for it.

describe('adversary discard flight (RISE-0MW3MIO0F003BLPL)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  /**
   * A wedged board that forces the policy's only progression to be a discard:
   * slots 0 and 4 are **contested** adversary-held stacks (a player card
   * contemporary with each occupant), so the retire rung of
   * RISE-0MWKLL48T000UUOO cannot target either — only uncontested own stacks
   * may be retired. The hand is at the cap and the deck holds one card, so
   * neither a draw nor a legal placement remains and the weakest hand card
   * (`robert-walpole`, strength 1) is discarded.
   */
  function adversaryDiscardState(): RisingState {
    const base = createInitialState({
      seed: 'adversary-discard-flight',
      drawDeck: ['aoife-mac-murrough'],
      startingHand: ['diarmait-mac-murchada'],
      adversaryDeck: ['sir-john-moore'],
      adversaryHand: [
        'king-john',
        'strongbow',
        'william-marshal',
        'robert-walpole',
        'charles-cornwallis',
      ],
    });
    const board: BoardSlot[] = base.board.map((_slot, index) => {
      if (index === 0) {
        return {
          player: [{ spiritId: 'art-macmurrough-kavanagh', eraId: 'gaelic-resurgence', year: 0 }],
          adversary: [{ adversaryId: 'gerald-fitzgerald-desmond', eraId: 'norman-lordship' }],
        };
      }
      if (index === 4) {
        return {
          player: [{ spiritId: 'james-butler-ormond', eraId: 'gaelic-resurgence', year: 0 }],
          adversary: [{ adversaryId: 'richard-ii', eraId: 'norman-lordship' }],
        };
      }
      return { player: [], adversary: [] };
    });
    return { ...base, board };
  }

  /** Give the harness's layout a distinctive adversary discard pile centre. */
  function pinDiscardCentre(
    harness: ReturnType<typeof makeProgressiveHarness>,
  ): { x: number; y: number } {
    const centre = { x: 900, y: 620 };
    vi.spyOn(harness.renderer, 'getLayout').mockReturnValue({
      ...harness.renderer.getLayout(),
      adversaryDiscard: { center: centre },
    });
    return centre;
  }

  it('captures the hand position before the repaint and flies it face-down to the adversary pile (AC1/AC2)', () => {
    const harness = makeProgressiveHarness(adversaryDiscardState());
    const centre = pinDiscardCentre(harness);
    // The hand renders the discarded card here; the discard's repaint destroys
    // that sprite, so the source has to be captured before it is applied.
    harness.view.handSprite = { x: 512, y: 134 };
    const applyState = harness.controller.applyState.bind(harness.controller);
    vi.spyOn(harness.controller, 'applyState').mockImplementation((state) => {
      harness.view.handSprite = undefined;
      applyState(state);
    });

    const result = harness.controller.startAdversaryTurn();

    expect(result.decision).toBe('discard');
    expect(result.discard?.discarded).toBe('robert-walpole');
    expect(harness.animator.discardToPile).toHaveBeenCalledTimes(1);
    const options = harness.animator.discardToPile.mock.calls[0]![0];
    // The flight starts where the player just saw the card and lands on the
    // layout's adversary discard centre — never the other way round.
    expect(options.source).toEqual({ x: 512, y: 134 });
    expect(options.destination).toEqual(centre);
    expect(options.depth).toBe(RISING_DISCARD_FLIGHT_DEPTH);
    // A face-down hand flies showing the adversary back and asks for the
    // landing reveal.
    expect(options.reveal).toBe(true);
    expect(options.destroyAfter).toBe(false);
    // The flight animates a disposable copy placed at the captured source.
    expect(harness.renderer.createAdversaryDiscardFlightGhost).toHaveBeenCalledTimes(1);
    expect(harness.renderer.createAdversaryDiscardFlightGhost.mock.calls[0]![1])
      .toEqual({ x: 512, y: 134 });
    expect(harness.renderer.createAdversaryDiscardFlightGhost.mock.calls[0]![2]).toBe(true);
    // The pile's pre-discard top is held before the state change that advances
    // its count, so the card reads as off the pile until it lands.
    const applyStateSpy = harness.controller.applyState as unknown as {
      mock: { invocationCallOrder: number[] };
    };
    expect(harness.renderer.holdDiscardPile).toHaveBeenCalledWith('adversary');
    expect(harness.renderer.holdDiscardPile.mock.invocationCallOrder[0]!)
      .toBeLessThan(applyStateSpy.mock.invocationCallOrder[0]!);
  });

  it('holds the pile, then releases it and hands the round on at the landing (AC4)', () => {
    const harness = makeProgressiveHarness(adversaryDiscardState());

    harness.controller.startAdversaryTurn();

    // Mid-flight: the card has left the hand, the pile keeps its old top and
    // the round has not been handed on — the end-check has not run either, so
    // the state is still the discard's own phase.
    expect(harness.current.adversaryHand).not.toContain('robert-walpole');
    expect(harness.renderer.releaseDiscardPile).not.toHaveBeenCalled();
    expect(harness.onRoundCompleted).not.toHaveBeenCalled();
    expect(harness.current.phase).toBe('discard');
    // The fallback window (a stubbed animator returns no landing handle) is the
    // exported flight+reveal beat, never a hardcoded millisecond window.
    expect(harness.beats.map((beat) => beat.offset)).toEqual([RISING_DISCARD_REVEAL_MS]);

    harness.fireBeats();

    // Landing: the pile repaints with its new top, the ghost is gone and the
    // round settles exactly once.
    expect(harness.renderer.releaseDiscardPile).toHaveBeenCalledWith('adversary');
    expect(harness.discardGhost.destroy).toHaveBeenCalledTimes(1);
    expect(harness.onRoundCompleted).toHaveBeenCalledTimes(1);
    expect(harness.current.phase).not.toBe('discard');
    expect(harness.current.adversaryDiscard).toContain('robert-walpole');
  });

  it('settles on the animator landing promise when one is returned (AC4)', async () => {
    const harness = makeProgressiveHarness(adversaryDiscardState());
    let resolveLanding: () => void = () => undefined;
    harness.animator.discardToPile.mockReturnValue({
      tween: { stop: vi.fn() },
      landing: new Promise<void>((resolve) => {
        resolveLanding = resolve;
      }),
    });

    harness.controller.startAdversaryTurn();

    // The landing promise is the beat: no fallback timer is scheduled and the
    // round waits for the animator.
    expect(harness.beats).toHaveLength(0);
    expect(harness.onRoundCompleted).not.toHaveBeenCalled();

    resolveLanding();
    await Promise.resolve();
    await Promise.resolve();

    expect(harness.renderer.releaseDiscardPile).toHaveBeenCalledWith('adversary');
    expect(harness.onRoundCompleted).toHaveBeenCalledTimes(1);
  });

  it('reveals the face at the landing midpoint, and never forces a back onto a revealed hand (AC3)', () => {
    const hidden = makeProgressiveHarness(adversaryDiscardState());
    hidden.view.handSprite = { x: 512, y: 134 };
    hidden.controller.startAdversaryTurn();

    const options = hidden.animator.discardToPile.mock.calls[0]![0];
    // The face is only swapped at the flip's midpoint: nothing pre-releases it.
    expect(hidden.renderer.showSpiritFace).not.toHaveBeenCalled();
    options.onReveal?.();
    expect(hidden.renderer.showSpiritFace).toHaveBeenCalledTimes(1);
    expect(hidden.renderer.showSpiritFace.mock.calls[0]![0]).toBe(hidden.discardGhost);
    expect(hidden.renderer.showSpiritFace.mock.calls[0]![1]).toBe('robert-walpole');

    // A dev-revealed hand flies face-up: no forced back and no reveal flip.
    const revealed = makeProgressiveHarness(adversaryDiscardState());
    revealed.view.facesHidden = false;
    revealed.controller.startAdversaryTurn();
    const revealedOptions = revealed.animator.discardToPile.mock.calls[0]![0];
    expect(revealedOptions.reveal).toBe(false);
    expect(revealed.renderer.createAdversaryDiscardFlightGhost.mock.calls[0]![2]).toBe(false);
  });

  it('leaves the draw branch untouched (AC5)', () => {
    const state = createInitialState({
      seed: 'adversary-draw-no-discard',
      drawDeck: ['diarmait-mac-murchada'],
      startingHand: [],
      adversaryDeck: ['strongbow'],
      adversaryHand: [],
    });
    const harness = makeProgressiveHarness(state);

    const result = harness.controller.startAdversaryTurn();

    expect(result.decision).toBe('draw');
    expect(harness.animator.discardToPile).not.toHaveBeenCalled();
    expect(harness.renderer.holdDiscardPile).not.toHaveBeenCalled();
    expect(harness.renderer.releaseDiscardPile).not.toHaveBeenCalled();
    // The draw still settles the round on the commit tick, exactly as before.
    expect(harness.onRoundCompleted).toHaveBeenCalledTimes(1);
  });
});

// ── instantFaceOff wiring and disposal (RISE-0MVPXOD4E009V20N) ─────────
//
// The third mechanic routes through the **same** cascade, settle and end-check
// paths; the only difference is the pure rules disposal policy, folded and
// transcribed by the controller. These tests pin the wiring: the same slot-0
// cascade and end condition as `progressiveFaceOff`, winners appended to the
// bottom of their owner's deck, losers pushed to their owner's discard pile,
// and one `card-disposal` transcript event per disposed card.

describe('instantFaceOff controller wiring (RISE-0MVPXOD4E009V20N)', () => {
  // The slot-0 cascade spec in this block needs the slot-0 shift flag on
  // (RISE-0MWJ8K6TZ006UY94 AC3).
  pinLegacySlotZeroShift();
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  /** A board whose slot 2 is contested by the played hand card and whose slot
   * 4 survives untouched — a single non-slot-0 resolution (no shift). */
  function nonSlotZeroState(): RisingState {
    const base = createInitialState({
      seed: 'instant-non-slot-0',
      drawDeck: ['diarmait-mac-murchada'],
      startingHand: [],
      // A spare keeps the adversary mobile under the immobility end
      // (RISE-0MW7V58ZP0058NMI).
      adversaryDeck: ['henry-ii'],
      adversaryHand: [],
    });
    const board: BoardSlot[] = base.board.map((_slot, index) => {
      if (index === 2) {
        return { player: [], adversary: [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }] };
      }
      if (index === 4) {
        return { player: [], adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }] };
      }
      return { player: [], adversary: [] };
    });
    // A strength-3 spirit: Ruaidrí fell to strength 1 in the balance pass
    // (RISE-0MVPZ33MJ002CRJC), which would turn this contest into a loss.
    return {
      ...base,
      board,
      hand: ['richard-de-clare-strongbow'],
      playerVp: 0,
      adversaryVp: 0,
    };
  }

  it('resolves a non-slot-0 contest through the same cascade and folds both disposals into the owner zones', () => {
    setProgressionMechanicOverride('instantFaceOff');
    const harness = makeProgressiveHarness(nonSlotZeroState());

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);

    // The one-step cascade resolved exactly like `progressiveFaceOff` — same
    // branch, same settle, same end check — but now the step records a
    // disposal for **each** card: the winner to its owner's deck bottom, the
    // loser to its owner's discard pile.
    const resolution = harness.controller.lastImmediateResolution;
    expect(resolution?.steps).toHaveLength(1);
    const [step] = resolution!.steps;
    expect(step).toMatchObject({ slotIndex: 2, shifted: false, bothCardVp: false, winner: 'player' });
    expect(step.disposals).toEqual([
      { cardId: 'richard-de-clare-strongbow', side: 'player', destination: 'deck' },
      { cardId: 'strongbow', side: 'adversary', destination: 'discard' },
    ]);

    // The winner left the board: the resolved slot is empty, the winner sits
    // **last** in its owner's draw deck (the bottom, drawn last — nothing was
    // shuffled) and the loser sits in its owner's discard pile.
    expect(harness.current.board[2]).toEqual({ player: [], adversary: [] });
    expect(topOfStack(harness.current.board, 4, 'adversary')?.adversaryId).toBe('king-john');
    expect(harness.current.drawDeck[harness.current.drawDeck.length - 1]).toBe('richard-de-clare-strongbow');
    expect(harness.current.drawDeck.slice(0, -1)).toEqual(['diarmait-mac-murchada']);
    expect(harness.current.adversaryDiscard).toEqual(['strongbow']);
    expect(harness.current.playerDiscard).toEqual([]);

    // The disposal is presented through the existing settle repaint and
    // transcribed: one `card-disposal` event per moved card, naming the owner
    // and the destination zone (assertable by the interaction/browser specs).
    const events = harness.transcript.getTranscript().events;
    expect(events.filter((event) => event.type === 'card-disposal')).toEqual([
      {
        type: 'card-disposal',
        turn: 0,
        cascadeStep: 0,
        slotIndex: 2,
        cardId: 'richard-de-clare-strongbow',
        side: 'player',
        disposition: 'winner',
        destination: 'deck',
      },
      {
        type: 'card-disposal',
        turn: 0,
        cascadeStep: 0,
        slotIndex: 2,
        cardId: 'strongbow',
        side: 'adversary',
        disposition: 'loser',
        destination: 'discard',
      },
    ]);
    expect(eventTypes(events)).toEqual([
      'placement-attempted',
      'immediate-face-off',
      'card-disposal',
      'card-disposal',
      'vp-awarded',
    ]);
  });

  it('routes the slot-0 cascade through the same shift path, transcribing every disposal', () => {
    setProgressionMechanicOverride('instantFaceOff');
    const harness = makeProgressiveHarness(cascadeState());
    placeAtSlotZero(harness);
    harness.fireBeats();

    // The same two-step slot-0 cascade resolved; every resolved card left the
    // board and each step's disposals were folded into the owner zones.
    const resolution = harness.controller.lastImmediateResolution;
    expect(resolution?.steps).toHaveLength(2);
    expect(harness.current.board.every((slot) => slot.player.length === 0 && slot.adversary.length === 0))
      .toBe(true);
    const disposed = resolution!.steps.flatMap((step) => step.disposals);
    expect(disposed).toHaveLength(4);
    // Each deck/discard zone received this action's cards **in order** on its
    // existing tail: a deck disposal appends to the bottom (drawn last) and a
    // discard pushes onto the face-up pile, so nothing was reshuffled and no
    // pre-existing entry moved.
    for (const side of ['player', 'adversary'] as const) {
      const toDeck = disposed
        .filter((disposal) => disposal.side === side && disposal.destination === 'deck')
        .map((disposal) => disposal.cardId);
      const toDiscard = disposed
        .filter((disposal) => disposal.side === side && disposal.destination === 'discard')
        .map((disposal) => disposal.cardId);
      const deck = side === 'player' ? harness.current.drawDeck : harness.current.adversaryDeck;
      const discard =
        side === 'player' ? harness.current.playerDiscard : harness.current.adversaryDiscard;
      expect(deck.slice(deck.length - toDeck.length)).toEqual(toDeck);
      expect(discard.slice(discard.length - toDiscard.length)).toEqual(toDiscard);
    }

    // One `card-disposal` event per disposed card, in the rules' own per-step
    // order (winner → deck first, loser → discard second).
    const transcriptDisposals = harness.transcript
      .getTranscript()
      .events.filter((event) => event.type === 'card-disposal');
    const expectedDisposals = resolution!.steps.flatMap((step, cascadeStep) =>
      step.disposals.map((disposal) => ({
        type: 'card-disposal',
        turn: 0,
        cascadeStep,
        slotIndex: step.slotIndex,
        cardId: disposal.cardId,
        side: disposal.side,
        disposition:
          step.outcome === 'tie'
            ? 'tie'
            : disposal.cardId === (step.outcome === 'player' ? step.playerId : step.adversaryId)
              ? 'winner'
              : 'loser',
        destination: disposal.destination,
      })),
    );
    expect(transcriptDisposals).toEqual(expectedDisposals);

    // The gate, beats and release behave identically to the shipped mechanic;
    // the tied second step presents its indication and shift without a fight
    // beat (no winner to animate).
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.animator.playCascadeStep).toHaveBeenCalledTimes(1);
    expect(harness.animator.shiftTimelineCards).toHaveBeenCalledTimes(1);
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
  });

  it('records no disposal events for the shipped mechanics — the winner stays on the board', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeProgressiveHarness(nonSlotZeroState());

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);

    // Under `progressiveFaceOff` the same branch wins the contest but the
    // winner keeps its board slot: no disposal, no zone bookkeeping, and no
    // `card-disposal` event.
    expect(topOfStack(harness.current.board, 2, 'player')?.spiritId).toBe('richard-de-clare-strongbow');
    expect(harness.current.board[2]?.adversary).toEqual([]);
    expect(harness.current.drawDeck[harness.current.drawDeck.length - 1]).not.toBe('richard-de-clare-strongbow');
    expect(harness.current.adversaryDiscard).toEqual([]);
    expect(eventTypes(harness.transcript.getTranscript().events)).not.toContain('card-disposal');
  });

  it('reuses the unchanged end condition and outcome rule for instantFaceOff', () => {
    setProgressionMechanicOverride('instantFaceOff');
    const base = cascadeState();
    // The same fixture as the progressive end-condition test: the player holds
    // the last slot (precedence) and the adversary hand is at the cap with no
    // legal placement, so the unchanged end condition fires.
    const stuck: RisingState = {
      ...base,
      board: base.board.map((_slot, index) => {
        if (index === 0) {
          return { player: [], adversary: [{ adversaryId: 'thomas-de-clare', eraId: 'norman' }] };
        }
        if (index === BOARD_SLOT_COUNT - 1) {
          return {
            player: [{ spiritId: 'richard-de-burgh', eraId: 'gaelic', year: 1259 }],
            adversary: [{ adversaryId: 'thomas-butler-7th-ormond', eraId: 'norman' }],
          };
        }
        return { player: [], adversary: [] };
      }),
      hand: ['edward-bruce'],
      // Immobility is the sole end trigger now (RISE-0MW7V58ZP0058NMI): an
      // empty hand and an empty adversary deck.
      adversaryHand: [],
      adversaryDeck: [],
      playerVp: 1,
      adversaryVp: 4,
    };
    const harness = makeProgressiveHarness(stuck);

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(1).legal).toBe(true);

    // Same end condition (`evaluateProgressiveEndCondition`), same outcome
    // rule (most VP wins), same game-over/transcript surface.
    expect(harness.current.gameOver).toBe(true);
    expect(harness.current.phase).toBe('game-over');
    expect(harness.onGameEnd).toHaveBeenCalledTimes(1);
    expect(harness.animator.playGameResult).toHaveBeenCalledWith('lost');
    expect(eventTypes(harness.transcript.getTranscript().events)).toContain('game-end');
    expect(harness.transcript.getTranscript().results).toMatchObject({ outcome: 'lost' });
  });

  it('flies each `discard`-destination loser to its owner pile on its step beat (AC1/AC2/AC6)', async () => {
    setProgressionMechanicOverride('instantFaceOff');
    const harness = makeProgressiveHarness(cascadeState());
    // The two-step board-card cascade: step 0 is decided (the played diarmait
    // beats henry-ii at slot 0) and step 1 is the exact-strength tie the shift
    // re-contests. Only the decided step's loser gets a captureable board
    // sprite — a tie's disposal keeps its own removal beat (AC5), so the tied
    // cards must never be captured.
    harness.view.disposable.set('adversary:henry-ii', { x: 120, y: 280 });
    harness.view.disposable.set('adversary:william-de-burgh', { x: 220, y: 340 });
    harness.view.disposable.set('player:john-de-courcy', { x: 220, y: 300 });
    let landed: (() => void) | undefined;
    harness.animator.discardToPile.mockReturnValue({
      tween: { stop: vi.fn() },
      landing: new Promise<void>((resolve) => {
        landed = resolve;
      }),
    });

    placeAtSlotZero(harness);

    // Captured **before** the settled repaint (the hold is the assertable
    // proof: the pile's new top is held back from the repaint that follows),
    // and only for the side that actually receives a `discard` disposal — the
    // decided step's winner went to the bottom of the player's draw deck.
    expect(harness.renderer.holdDiscardPile.mock.calls).toEqual([['adversary']]);
    expect(
      harness.renderer.holdDiscardPile.mock.invocationCallOrder[0]!,
      'the pile is held before the settled repaint paints its new top card',
    ).toBeLessThan(harness.renderer.refreshAll.mock.invocationCallOrder[0]!);
    // The tied step's cards were never detached: their mutual-destruction beat
    // presents them leaving, with no disposal flight (AC5).
    expect(harness.view.disposable.has('adversary:william-de-burgh')).toBe(true);
    expect(harness.view.disposable.has('player:john-de-courcy')).toBe(true);
    // Nothing flies at the commit: the flight belongs to the step's own beat.
    expect(harness.animator.discardToPile).not.toHaveBeenCalled();

    // Run step 0's beat only (offset 0) — the release beat stays queued so the
    // landing, not the safety net, is what releases the pile.
    const stepBeat = harness.beats.find((beat) => beat.offset === 0);
    expect(stepBeat).toBeTruthy();
    stepBeat!.fn();

    expect(harness.animator.discardToPile).toHaveBeenCalledTimes(1);
    const options = harness.animator.discardToPile.mock.calls[0]![0];
    expect(options.source).toEqual({ x: 120, y: 280 });
    // The **owner's** pile centre from the layout document — never the
    // opponent's, and never a hardcoded pixel position.
    expect(options.destination).toEqual({ x: 0, y: 0 });
    expect(options.depth).toBe(RISING_DISCARD_FLIGHT_DEPTH);
    expect(options.destroyAfter).toBe(true);
    // The pile stays held while the card is in the air.
    expect(harness.renderer.releaseDiscardPile).not.toHaveBeenCalled();

    landed!();
    await Promise.resolve();
    expect(harness.renderer.releaseDiscardPile).toHaveBeenCalledTimes(1);
    expect(harness.renderer.releaseDiscardPile).toHaveBeenCalledWith('adversary');
  });

  it('degrades to the settled repaint when a disposal sprite is already gone (AC7)', () => {
    setProgressionMechanicOverride('instantFaceOff');
    const harness = makeProgressiveHarness(nonSlotZeroState());
    // No captureable sprite for the losing strongbow: the settled repaint carries
    // the disposal, so no pile is held, no flight is presented and the cascade
    // still releases its gate and settles the turn.
    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);

    expect(harness.renderer.holdDiscardPile).not.toHaveBeenCalled();
    harness.fireBeats();
    expect(harness.animator.discardToPile).not.toHaveBeenCalled();
    expect(harness.renderer.releaseDiscardPile).not.toHaveBeenCalled();
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
    // The rules fold is untouched by the degraded presentation.
    expect(harness.current.adversaryDiscard).toEqual(['strongbow']);
  });

  it('honours reduced motion: no capture, no flight, and the settled repaint carries the disposal (AC5)', () => {
    setProgressionMechanicOverride('instantFaceOff');
    const harness = makeProgressiveHarness(nonSlotZeroState(), true);
    harness.view.disposable.set('adversary:strongbow', { x: 240, y: 320 });

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);

    expect(harness.beats).toHaveLength(0);
    expect(harness.renderer.holdDiscardPile).not.toHaveBeenCalled();
    expect(harness.animator.discardToPile).not.toHaveBeenCalled();
    expect(harness.renderer.releaseDiscardPile).not.toHaveBeenCalled();
    // The sprite was never detached, so the repaint owns it exactly as before.
    expect(harness.view.disposable.has('adversary:strongbow')).toBe(true);
    expect(harness.current.adversaryDiscard).toEqual(['strongbow']);
  });

  it('releases a pile held for a disposal flight at the gate release (AC7)', () => {
    setProgressionMechanicOverride('instantFaceOff');
    const harness = makeProgressiveHarness(nonSlotZeroState());
    harness.view.disposable.set('adversary:strongbow', { x: 240, y: 320 });

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);

    // The animator stub reports no landing handle (a transport without a
    // promise), so the flight falls back to the exported flight window — and
    // the gate-release beat releases anything still held, so a stopped
    // transport can never strand a pending pile top.
    harness.fireBeats();
    expect(harness.animator.discardToPile).toHaveBeenCalledTimes(1);
    expect(harness.renderer.releaseDiscardPile).toHaveBeenCalledWith('adversary');
  });
});

// ── Disposal and cascade parity (RISE-0MWC4CAAE004KRTI, parent AC9) ────────
//
// The duel choreography (RISE-0MWC4C49S0019AZK) rewrote `paintCascadeStep`
// around `presentStepDuel`; this slice verifies the disposal/cascade behaviour
// it must not disturb. Under `instantFaceOff` a winner always leaves the board
// (its deck bottom), so these steps present through the legacy decided beat —
// the parity contract is that the **capture** still starts each disposal flight
// at the slot the card fought on, the held piles still release on their own
// step's landing (never stranded until the gate), the slot-0 cascade still
// plays step by step at the fixed interval, the gate still releases after the
// last step's settled repaint, and reduced motion still skips the flights
// outright.

describe('instantFaceOff cascade-disposal parity (RISE-0MWC4CAAE004KRTI)', () => {
  // This suite drives a slot-0 **cascade** (which only the slot-0 shift flag
  // produces), so the legacy shift behaviour is pinned behind the override
  // (RISE-0MWJ8K6TZ006UY94 AC3).
  pinLegacySlotZeroShift();
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  /**
   * A slot-0 placement that resolves a **two-step decided** cascade: step 0
   * clears diarmait (2) vs henry-ii (1) at slot 0 (player wins, both leave),
   * the shift re-contests slot 0 with hugh-de-lacy (2) vs william-de-burgh
   * (3), which the adversary wins — every resolved card leaves under
   * `instantFaceOff`, so each step carries exactly one `discard`-destination
   * loser (henry-ii on step 0, hugh-de-lacy on step 1) and one deck-bound
   * winner.
   */
  function decidedCascadeState(): RisingState {
    const base = createInitialState({
      seed: 'instant-cascade-parity',
      drawDeck: ['diarmait-mac-murchada'],
      startingHand: [],
      // A spare keeps the adversary mobile under the immobility end.
      adversaryDeck: ['henry-ii'],
      adversaryHand: [],
    });
    const board: BoardSlot[] = base.board.map((_slot, index) => {
      if (index === 0) {
        return { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman' }] };
      }
      if (index === 2) {
        // Hugh de Lacy (2, d. 1243) is adult-contemporary with William de
        // Burgh (3, c. 1160–1206): the shifted pair re-contests slot 0 as a
        // decided adversary win, so step 1 has a single discard-bound loser.
        return {
          player: [{ spiritId: 'hugh-de-lacy', eraId: 'gaelic', year: 1176 }],
          adversary: [{ adversaryId: 'william-de-burgh', eraId: 'norman' }],
        };
      }
      return { player: [], adversary: [] };
    });
    return { ...base, board, hand: ['diarmait-mac-murchada'], playerVp: 0, adversaryVp: 0 };
  }

  it('AC1/AC2 — a post-shift loser flies from the slot it fought on, and each pile releases on its own landing', async () => {
    setProgressionMechanicOverride('instantFaceOff');
    const harness = makeProgressiveHarness(decidedCascadeState());
    // Step 0's loser (henry-ii) is a slot-0 occupant: its current sprite
    // position **is** where it fought. Step 1's loser (hugh-de-lacy) is a
    // slot-2 occupant whose sprite still sits at its pre-shift slot when the
    // capture runs — the flight must start from slot 0 (the slot the shift
    // re-contested), never from its original slot 2.
    harness.view.disposable.set('adversary:henry-ii', { x: 12, y: 280 });
    harness.view.disposable.set('player:hugh-de-lacy', { x: 205, y: 300 });
    const landings: Array<() => void> = [];
    (harness.animator.discardToPile as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (_options: DiscardToPileOptions) => ({
        tween: { stop: vi.fn() },
        landing: new Promise<void>((resolve) => {
          landings.push(resolve);
        }),
      }),
    );

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(0).legal).toBe(true);

    const resolution = harness.controller.lastImmediateResolution;
    expect(resolution?.steps).toHaveLength(2);
    expect(resolution?.steps[0]).toMatchObject({ slotIndex: 0, outcome: 'player', shifted: true });
    expect(resolution?.steps[1]).toMatchObject({ slotIndex: 0, outcome: 'adversary', shifted: true });

    // Both receiving piles are held **before** the settled repaint paints their
    // new top cards — one pile per side of the two-step cascade (AC2).
    expect(harness.renderer.holdDiscardPile.mock.calls).toEqual([['adversary'], ['player']]);
    expect(
      harness.renderer.holdDiscardPile.mock.invocationCallOrder[0]!,
      'the piles are held before the settled repaint',
    ).toBeLessThan(harness.renderer.refreshAll.mock.invocationCallOrder[0]!);
    // Nothing flies at the commit: each flight belongs to its own step's beat.
    expect(harness.animator.discardToPile).not.toHaveBeenCalled();

    // AC3 — the fixed cascade cadence is unchanged by the disposals: step 0,
    // then step 1 one interval later, then the gate at the derived release.
    expect(harness.beats.map((beat) => beat.offset)).toEqual([
      0,
      RISING_CASCADE_STEP_INTERVAL,
      cascadeReleaseOffset(2),
    ]);

    // Step 0's beat: henry-ii flies from where it fought (its own sprite).
    const step0Beat = harness.beats.find((beat) => beat.offset === 0);
    expect(step0Beat).toBeTruthy();
    step0Beat!.fn();
    expect(harness.animator.discardToPile).toHaveBeenCalledTimes(1);
    expect(harness.animator.discardToPile.mock.calls[0]![0].source).toEqual({ x: 12, y: 280 });
    expect(harness.animator.discardToPile.mock.calls[0]![0].destination).toEqual({ x: 0, y: 0 });
    expect(harness.animator.discardToPile.mock.calls[0]![0].destroyAfter).toBe(true);
    // The adversary pile stays held while its card is in the air.
    expect(harness.renderer.releaseDiscardPile).not.toHaveBeenCalled();

    // AC2 — the adversary pile releases on its own landing, while the player
    // pile (whose flight belongs to step 1) stays held across the cascade.
    landings[0]!();
    await Promise.resolve();
    expect(harness.renderer.releaseDiscardPile).toHaveBeenCalledTimes(1);
    expect(harness.renderer.releaseDiscardPile).toHaveBeenCalledWith('adversary');
    expect(harness.renderer.releaseDiscardPile).not.toHaveBeenCalledWith('player');

    // Step 1's beat: the post-shift loser flies from the slot it fought on
    // (slot 0's player cell) — never from its original slot 2 (AC1).
    const step1Beat = harness.beats.find((beat) => beat.offset === RISING_CASCADE_STEP_INTERVAL);
    expect(step1Beat).toBeTruthy();
    step1Beat!.fn();
    expect(harness.animator.discardToPile).toHaveBeenCalledTimes(2);
    const slot0 = harness.renderer.boardSlots()[0]!;
    const foughtSource = { x: slot0.x, y: slot0.y + RISING_BOARD_CARD_OFFSET };
    const flight1 = harness.animator.discardToPile.mock.calls[1]![0];
    expect(flight1.source).toEqual(foughtSource);
    expect(flight1.source).not.toEqual({ x: 205, y: 300 });
    // The captured sprite was repositioned to the fought cell, so the visible
    // flight starts there rather than teleporting from its original slot.
    expect(flight1.target.setPosition).toHaveBeenCalledWith(foughtSource.x, foughtSource.y);

    landings[1]!();
    await Promise.resolve();
    expect(harness.renderer.releaseDiscardPile).toHaveBeenCalledWith('player');

    // AC4 — the gate fires last, after both steps' settled repaints; the turn
    // continuation is exactly the gate's job, never an early flight landing.
    expect(harness.controller.isResolutionSequencePlaying).toBe(true);
    const release = harness.beats.find((beat) => beat.offset === cascadeReleaseOffset(2));
    expect(release).toBeTruthy();
    release!.fn();
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
  });

  it('AC2/AC4 — the gate release is the safety net: it releases every held pile and settles the turn exactly once', () => {
    setProgressionMechanicOverride('instantFaceOff');
    const harness = makeProgressiveHarness(decidedCascadeState());
    harness.view.disposable.set('adversary:henry-ii', { x: 12, y: 280 });
    harness.view.disposable.set('player:hugh-de-lacy', { x: 205, y: 300 });
    // A transport that never reports a landing: the flights leave, but their
    // piles stay held until the gate-release safety net.
    (harness.animator.discardToPile as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      tween: { stop: vi.fn() },
      landing: new Promise<never>(() => undefined),
    });

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(0).legal).toBe(true);
    expect(harness.renderer.holdDiscardPile.mock.calls).toEqual([['adversary'], ['player']]);

    harness.fireBeats();
    // Both flights left on their steps' beats.
    expect(harness.animator.discardToPile).toHaveBeenCalledTimes(2);
    // The gate released the turn and the safety net released both held piles —
    // an interrupted transport can never strand a held pile (parent AC9).
    expect(harness.renderer.releaseDiscardPile).toHaveBeenCalledTimes(2);
    expect(harness.renderer.releaseDiscardPile).toHaveBeenCalledWith('adversary');
    expect(harness.renderer.releaseDiscardPile).toHaveBeenCalledWith('player');
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.onResolutionSequenceReleased).toHaveBeenCalledTimes(1);
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
  });

  it('AC5 — reduced motion: no captures, no holds, no flights; the settled repaint carries every disposal', () => {
    setProgressionMechanicOverride('instantFaceOff');
    const harness = makeProgressiveHarness(decidedCascadeState(), true);
    harness.view.disposable.set('adversary:henry-ii', { x: 12, y: 280 });
    harness.view.disposable.set('player:hugh-de-lacy', { x: 205, y: 300 });

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(0).legal).toBe(true);

    // The whole two-step cascade collapses to one tick: no beats, no captures,
    // no holds and no flights (AC5) — the settled repaint and the panel's
    // read-outs carry the disposal state unchanged.
    expect(harness.beats).toHaveLength(0);
    expect(harness.view.disposable.has('adversary:henry-ii')).toBe(true);
    expect(harness.view.disposable.has('player:hugh-de-lacy')).toBe(true);
    expect(harness.renderer.holdDiscardPile).not.toHaveBeenCalled();
    expect(harness.animator.discardToPile).not.toHaveBeenCalled();
    expect(harness.renderer.releaseDiscardPile).not.toHaveBeenCalled();
    expect(harness.current.adversaryDiscard).toContain('henry-ii');
    expect(harness.current.playerDiscard).toContain('hugh-de-lacy');
    expect(harness.controller.isResolutionSequencePlaying).toBe(false);
    expect(harness.onSpiritTurnSettled).toHaveBeenCalledTimes(1);
  });
});

// ── Composed match outcome on the controller surface (RISE-0MW2AYWD3002KEV6) ──
//
// `finishProgressiveGame` is the controller's game-end commit point: it emits
// the `game-end` event, finalizes the transcript and plays the win/loss sting.
// All three read the same composed outcome, so a timeline-control win is graded
// decisively even when the VP totals are level, and a flag-off build keeps the
// unchanged victory-point grade.

describe('composed outcome routes the win/loss sting (RISE-0MW2AYWD3002KEV6)', () => {
  afterEach(() => {
    resetTimelineVictoryOverride();
  });

  /** A settled state whose board is fully controlled by `side`. */
  function controlledTimelineState(
    side: 'player' | 'adversary',
    playerVp: number,
    adversaryVp: number,
  ): RisingState {
    const base = createInitialState({
      seed: `controller-timeline-${side}`,
      startingHand: [],
      drawDeck: [],
      adversaryHand: [],
      adversaryDeck: [],
    });
    return {
      ...base,
      board: base.board.map((_slot, index) => ({
        player:
          side === 'player'
            ? [{ spiritId: ROSTER.spirits[index]?.id ?? 'player-card', eraId: 'era', year: 1100 }]
            : [],
        adversary:
          side === 'adversary'
            ? [{ adversaryId: ADVERSARIES[index]?.id ?? 'adversary-card', eraId: 'era' }]
            : [],
      })),
      playerVp,
      adversaryVp,
      gameOver: true,
      phase: 'game-over',
    };
  }

  /** Drive the controller's game-end commit point for a settled state. */
  function finishGame(state: RisingState) {
    const harness = makeProgressiveHarness(state);
    (harness.controller as unknown as {
      finishProgressiveGame(next: RisingState): void;
    }).finishProgressiveGame(state);
    return harness;
  }

  it('plays the win sting and records a decisive win for a level-VP timeline-control win', () => {
    const harness = finishGame(controlledTimelineState('player', 4, 4));

    expect(harness.animator.playGameResult).toHaveBeenCalledWith('won');
    expect(harness.transcript.getTranscript().results).toMatchObject({
      outcome: 'won',
      decidedBy: 'timeline-control',
      playerVp: 4,
      adversaryVp: 4,
    });
    expect(harness.onGameEnd).toHaveBeenCalledTimes(1);
  });

  it('plays the loss sting when the adversary controls the whole timeline', () => {
    const harness = finishGame(controlledTimelineState('adversary', 6, 1));

    expect(harness.animator.playGameResult).toHaveBeenCalledWith('lost');
    expect(harness.transcript.getTranscript().results).toMatchObject({
      outcome: 'lost',
      decidedBy: 'timeline-control',
    });
  });

  it('keeps the victory-point grade and no decision reason when neither side controls the timeline', () => {
    const base = createInitialState({
      seed: 'controller-vp-decision',
      startingHand: [],
      drawDeck: [],
      adversaryHand: [],
      adversaryDeck: [],
    });
    const state: RisingState = {
      ...base,
      playerVp: 2,
      adversaryVp: 2,
      gameOver: true,
      phase: 'game-over',
    };
    const harness = finishGame(state);

    // A level VP standing decided by the VP rule is a player win — a `tie`
    // outcome, played as the win sting — and no decision reason is recorded.
    expect(harness.animator.playGameResult).toHaveBeenCalledWith('won');
    expect(harness.transcript.getTranscript().results).toMatchObject({ outcome: 'tie' });
    expect(harness.transcript.getTranscript().results).not.toHaveProperty('decidedBy');
  });

  it('ignores timeline control when the build-time flag is off (flag-off regression)', () => {
    setTimelineVictoryOverride(false);
    const harness = finishGame(controlledTimelineState('player', 1, 5));

    // The board is ignored: the unchanged VP rule decides the sting and the
    // transcript, with the pre-feature record shape.
    expect(harness.animator.playGameResult).toHaveBeenCalledWith('lost');
    expect(harness.transcript.getTranscript().results).toMatchObject({ outcome: 'lost' });
    expect(harness.transcript.getTranscript().results).not.toHaveProperty('decidedBy');
  });
});

// ── Mid-animation badge repaint (RISE-0MWBX02H2005S77V, AC1/AC3/AC4) ───
//
// `repaintStrengthBadgeOn` updates one board card's strength badge in place —
// the circle's fill/stroke and the numeral text — without rebuilding the face.
// A fake container exercises the update deterministically without a Phaser
// scene, asserting the truthful value, the damaged stroke, and idempotency.

/** Build a fake card container whose badge group holds a circle and numeral. */
function fakeBadgeContainer(cardId: string): {
  container: StrengthBadgeContainerLike;
  circle: { setFillStyle: ReturnType<typeof vi.fn>; setStrokeStyle: ReturnType<typeof vi.fn> };
  numeral: { setText: ReturnType<typeof vi.fn>; setColor: ReturnType<typeof vi.fn> };
} {
  const circle = { setFillStyle: vi.fn(), setStrokeStyle: vi.fn() };
  const numeral = { setText: vi.fn(), setColor: vi.fn() };
  const group: StrengthBadgeContainerLike = {
    getByName: (name: string) => {
      if (name === `strength-badge-${cardId}`) return circle;
      if (name === `strength-badge-numeral-${cardId}`) return numeral;
      return undefined;
    },
  };
  const container: StrengthBadgeContainerLike = {
    getByName: (name: string) =>
      name === `strength-badge-group-${cardId}` ? group : undefined,
  };
  return { container, circle, numeral };
}

describe('repaintStrengthBadgeOn (RISE-0MWBX02H2005S77V AC1/AC3/AC4)', () => {
  it('updates the badge circle and numeral in place to the reduced value', () => {
    const { container, circle, numeral } = fakeBadgeContainer('card-1');

    const applied = repaintStrengthBadgeOn(container, 'card-1', 1, true);

    expect(applied).toBe(true);
    expect(numeral.setText).toHaveBeenCalledWith('1');
    expect(numeral.setColor).toHaveBeenCalledWith(BADGE_NUMERAL_COLOURS[1]);
    expect(circle.setFillStyle).toHaveBeenCalledWith(BADGE_COLOURS[1]);
    // A damaged card gains the distinct stroke.
    expect(circle.setStrokeStyle).toHaveBeenCalledWith(
      2,
      BADGE_DAMAGED_STROKE_COLOUR,
      1,
    );
  });

  it('uses the undamaged cream stroke when no reduction was applied', () => {
    const { container, circle } = fakeBadgeContainer('card-2');
    repaintStrengthBadgeOn(container, 'card-2', 3, false);
    expect(circle.setStrokeStyle).toHaveBeenCalledWith(1.5, 0xf2ecd9, 0.85);
  });

  it('is idempotent — repeated repaints never create duplicate badge layers', () => {
    const { container, circle, numeral } = fakeBadgeContainer('card-3');
    // The same container/group is reused, so two calls update the same objects.
    repaintStrengthBadgeOn(container, 'card-3', 2, true);
    repaintStrengthBadgeOn(container, 'card-3', 2, true);
    // One circle, one numeral: no extra objects were fabricated.
    expect(circle.setFillStyle).toHaveBeenCalledTimes(2);
    expect(numeral.setText).toHaveBeenCalledTimes(2);
    // The final value is the requested one.
    expect(numeral.setText).toHaveBeenLastCalledWith('2');
    expect(circle.setFillStyle).toHaveBeenLastCalledWith(BADGE_COLOURS[2]);
  });

  it('reports false when the card has no badge group (a card back)', () => {
    const container: StrengthBadgeContainerLike = { getByName: () => undefined };
    expect(repaintStrengthBadgeOn(container, 'card-4', 1, true)).toBe(false);
  });

  it('tolerates a group missing its circle or numeral', () => {
    const numeral = { setText: vi.fn(), setColor: vi.fn() };
    const group: StrengthBadgeContainerLike = {
      getByName: (name: string) =>
        name === 'strength-badge-numeral-card-5' ? numeral : undefined,
    };
    const container: StrengthBadgeContainerLike = {
      getByName: (name: string) =>
        name === 'strength-badge-group-card-5' ? group : undefined,
    };
    expect(repaintStrengthBadgeOn(container, 'card-5', 1, true)).toBe(true);
    expect(numeral.setText).toHaveBeenCalledWith('1');
  });
});

// ── Arena backdrop, layout anchors and obscured tableau (parent AC1,
//    RISE-0MWGQIB4L009YKLQ) ──
//
// Every face-off is presented on the full-screen arena: a black backdrop with a
// two-tone border (top half Irish-tricolour orange — the adversary side; bottom
// half Irish-tricolour green — the player side) that fades in beneath the
// contesting cards while the rest of the tableau stays behind the obscured
// screen. These assertions pin the **layout** half of that contract, restating
// parent AC1: the two opposing row anchors the reveal consumes, the full-screen
// backdrop zone, and the depth band the backdrop owns so it obscures the
// tableau without ever covering the contesting rows.

describe('arena backdrop, layout anchors and obscured tableau (parent AC1)', () => {
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, THE_RISING_VIEWPORT);

  it('AC2 — the row anchors mirror the arena cadence constants, adversary row above player row', () => {
    // The shipped document's anchors are the constants' viewport fractions, so
    // the layout and the constants cannot drift (the adapter's fallback anchors
    // read the same two values).
    expect(layout.arena.adversaryRow.center.y).toBeCloseTo(
      RISING_ARENA_ADVERSARY_ROW_Y * THE_RISING_VIEWPORT.height,
      5,
    );
    expect(layout.arena.playerRow.center.y).toBeCloseTo(
      RISING_ARENA_PLAYER_ROW_Y * THE_RISING_VIEWPORT.height,
      5,
    );

    // The two rows oppose one another: adversary above, player below, split by
    // the border's own midpoint.
    expect(layout.arena.adversaryRow.center.y).toBeLessThan(layout.arena.playerRow.center.y);
    expect(layout.arena.adversaryRow.center.y).toBeLessThan(THE_RISING_VIEWPORT.height / 2);
    expect(layout.arena.playerRow.center.y).toBeGreaterThan(THE_RISING_VIEWPORT.height / 2);
  });

  it('AC2 — each row seats its contesting cards on one centre line, left to right', () => {
    const adversary = arenaRowCentres(layout.arena.adversaryRow, 3);
    const player = arenaRowCentres(layout.arena.playerRow, 3);

    expect(adversary).toHaveLength(3);
    expect(player).toHaveLength(3);

    for (const row of [adversary, player]) {
      // One shared centre line per row (the row's anchor y), with the cards
      // spread evenly along it left → right.
      expect(new Set(row.map((seat) => seat.y)).size).toBe(1);
      expect(row[0]!.x).toBeLessThan(row[1]!.x);
      expect(row[1]!.x).toBeLessThan(row[2]!.x);
    }

    // The rows are opposite one another: every adversary seat stands above
    // every player seat (the two-tone border's orange-above-green reading).
    expect(Math.max(...adversary.map((seat) => seat.y))).toBeLessThan(
      Math.min(...player.map((seat) => seat.y)),
    );
  });

  it('AC2 — the row anchors scale with the viewport instead of hard-coding pixels', () => {
    const wide = createTheRisingLayout(THE_RISING_LAYOUT, { width: 1920, height: 1080 });
    expect(wide.arena.adversaryRow.center.y).toBeCloseTo(0.3 * 1080, 5);
    expect(wide.arena.playerRow.center.y).toBeCloseTo(0.7 * 1080, 5);
    const [seat] = arenaRowCentres(wide.arena.adversaryRow, 1);
    expect(seat!.y).toBeCloseTo(wide.arena.adversaryRow.center.y, 5);
  });

  it('AC1 — the backdrop zone covers the whole viewport (a full-screen stage)', () => {
    const backdrop = resolveZoneBounds('arena', THE_RISING_VIEWPORT, THE_RISING_LAYOUT);
    expect(backdrop).toEqual({
      x: 0,
      y: 0,
      width: THE_RISING_VIEWPORT.width,
      height: THE_RISING_VIEWPORT.height,
    });
    expect(layout.arena.backdrop.center).toEqual({
      x: THE_RISING_VIEWPORT.width / 2,
      y: THE_RISING_VIEWPORT.height / 2,
    });
  });

  it('AC3 — the backdrop sits above every tableau layer and below the contesting rows', () => {
    // The whole tableau the backdrop must obscure: the resting board cards
    // (depth 0), the slot placeholders, the tucked helper and its badge, the
    // legal-target glow and chevron, the hover raise, the hand band (its top
    // card) and the in-hand turn-over, the face-off panel and the discard
    // flight. Every one of them renders **behind** the obscured screen.
    const handTop = RISING_HAND_DEPTH + (HAND_CAP - 1) * RISING_HAND_DEPTH_STEP;
    const tableauDepths = [
      0, // resting board cards (Phaser's default depth)
      RISING_SLOT_DEPTH,
      RISING_HELPER_TUCK_DEPTH,
      RISING_SLOT_TARGET_GLOW_DEPTH,
      RISING_SLOT_TARGET_CHEVRON_DEPTH,
      RISING_CARD_RAISE_DEPTH,
      RISING_HAND_DEPTH,
      handTop,
      RISING_HAND_TURN_DEPTH,
      RISING_HELPER_TUCK_BADGE_DEPTH,
      RISING_FACE_OFF_DEPTH,
      RISING_DISCARD_FLIGHT_DEPTH,
    ];
    for (const depth of tableauDepths) {
      expect(RISING_ARENA_BACKDROP_DEPTH).toBeGreaterThan(depth);
    }

    // The contesting cards stand **on** the stage: above the backdrop, and
    // below the game-over modal root the arena never replaces
    // (`TheRisingScene.handleGameOver` paints it at depth 2000).
    expect(RISING_ARENA_ROW_DEPTH).toBeGreaterThan(RISING_ARENA_BACKDROP_DEPTH);
    expect(RISING_ARENA_BACKDROP_DEPTH).toBeLessThan(2000);
    expect(RISING_ARENA_ROW_DEPTH).toBeLessThan(2000);
  });

  it('AC5 — the fade-in and fade-out durations are the arena cadence constants', () => {
    // Both fades are the named arena cadence constants and both fit the stage
    // budget. The reveal beat reads `RISING_ARENA_REVEAL_FADE_DURATION` (the
    // live tween's duration is asserted in the browser spec) and the clear beat
    // reads `RISING_ARENA_CLEAR_FADE_DURATION`; the clear beat itself lands with
    // the survivor-return slice (RISE-0MWGQM4OP00977W7), so this pins the
    // constant it must read rather than an unbuilt tween.
    expect(RISING_ARENA_REVEAL_FADE_DURATION).toBeGreaterThan(0);
    expect(RISING_ARENA_CLEAR_FADE_DURATION).toBeGreaterThan(0);
    expect(arenaFadeFitsBudget(RISING_ARENA_REVEAL_FADE_DURATION)).toBe(true);
    expect(arenaFadeFitsBudget(RISING_ARENA_CLEAR_FADE_DURATION)).toBe(true);
  });
});
