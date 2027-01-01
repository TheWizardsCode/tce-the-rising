/**
 * 1916: The Rising — immediate-path and presentation parity
 * (RISE-0MWKP0UUM009S39Z, parent RISE-0MWJO7YPR008DITC).
 *
 * The symmetric damage exchange landed in the shared resolver
 * (RISE-0MWKP0SOS003607R) and the damage-based victory points in
 * RISE-0MWKP0U1U008KN6T. This suite pins the **parity** the presentation layer
 * depends on:
 *
 * - **AC1 — Both resolution paths updated.** For the same board the immediate
 *   step (`resolveImmediateSlot`, reached through `resolveImmediateFaceOffs`)
 *   reports the same totals, exchange, removals, victory points and survivors'
 *   strengths as the board resolver's record for that slot.
 * - **AC2 — Slot-0 semantics.** The documented assumption: a shift happens only
 *   when **neither** contested side survives, so a surviving contested stack
 *   holds slot 0 and no shift occurs.
 * - **AC3 — Read-out.** The battle-panel text builders state each side's
 *   uncapped support contribution, the damage each side took and the survivor's
 *   reduced strength, with no `+2` cap language.
 * - **AC4 — Transcript/events.** The `immediate-face-off` entry carries the
 *   symmetric exchange (per-side dealt damage, absorptions, removals) while an
 *   older entry **without** the field still parses.
 * - **AC5 — Disposal.** A removed supporter carries its champion's destination.
 *
 * Boards come from the shared {@link buildAttritionBoard} fixture builder, so
 * every number in the assertions is declared by the fixture rather than read
 * from roster data.
 *
 * @module tests/the-rising/TheRisingPresentationParity.test
 */

import { afterEach, describe, expect, it } from 'vitest';
import { GameEventEmitter } from '@core-engine/GameEventEmitter';
import {
  resolveBoardFaceOffs,
  resolveImmediateFaceOffs,
  type SlotDamageExchange,
  type SlotSideDamage,
  type SupportBonus,
} from '../../src/TheRisingRules';
import {
  formatDamageReadout,
  formatExchangeStrength,
  formatSupportReadOut,
} from '../../src/TheRisingDamageReadout';
import * as damageReadoutModule from '../../src/TheRisingDamageReadout';
import { ADVERSARY_REDUCE_MOMENT, BOOST_MOMENT } from './momentFixtures';
import {
  resetSlot0ShiftOverride,
  setSlot0ShiftOverride,
} from '../../src/TheRisingSlot0Shift';
import { createInitialState } from '../../src/TheRisingState';
import { TheRisingEventLog } from '../../src/TheRisingEvents';
import {
  TheRisingTranscriptRecorder,
  type RisingImmediateFaceOffEvent,
} from '../../src/TheRisingTranscript';
import { captureEvents } from './risingEventsHarness';
import {
  buildAttritionBoard,
  type AttritionMember,
  type AttritionStack,
} from './attritionFixtures';

/** The contested slot of every fixture (a non-zero slot unless stated). */
const CONTESTED_SLOT = 1;

/** One adult window shared by every fixture card, so every neighbour is eligible. */
const ADULT_YEARS = { birthYear: 1100, deathYear: 1200 } as const;

/** A fixture member at the shared adult window. */
function member(cardId: string, strength: number): AttritionMember {
  return { cardId, strength, ...ADULT_YEARS };
}

/** A fixture stack at the shared adult window. */
function stack(
  side: AttritionStack['side'],
  slotIndex: number,
  members: readonly AttritionMember[],
): AttritionStack {
  return { side, slotIndex, members };
}

/** A board read-out that ignores card order: `id:strength`, sorted. */
function boardShape(cards: readonly { cardId: string; strength: number }[]): string[] {
  return cards.map((entry) => `${entry.cardId}:${entry.strength}`).sort();
}

/** A fresh minimal state for the recorder/event log (their only input is the turn). */
function minimalState() {
  return {
    ...createInitialState({
      seed: 'presentation-parity',
      startingHand: [],
      drawDeck: [],
      adversaryHand: [],
      adversaryDeck: [],
    }),
    turn: 1,
  };
}

/**
 * **Both** sides deal and take damage.
 *
 * Player (winner): champion stack `[strong 4, weak 1]` (base 5) + a strength-1
 * supporter = 6. Adversary (loser): champion 3 + a strength-1 supporter = 4.
 *
 * The loser deals its 4: the player's champion stack absorbs it weakest-first
 * (the strength-1 member leaves, the strength-4 member is left at 1) while the
 * player's supporter is untouched. The player deals its 6: the adversary's
 * champion (3) leaves and the remainder removes its supporter (1), with one
 * point discarded.
 */
function damageOnBothSidesBoard(): AttritionStack[] {
  return [
    stack('player', 0, [member('p-sup', 1)]),
    stack('player', CONTESTED_SLOT, [member('p-champ-strong', 4), member('p-champ-weak', 1)]),
    stack('adversary', CONTESTED_SLOT, [member('a-champ', 3)]),
    stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
  ];
}

/** Resolve one board through the shared and the immediate path for one slot. */
function resolveBoth(
  stacks: readonly AttritionStack[],
  slotIndex = CONTESTED_SLOT,
  mechanic: 'progressiveFaceOff' | 'instantFaceOff' = 'progressiveFaceOff',
) {
  const board = buildAttritionBoard(stacks);
  const shared = resolveBoardFaceOffs(board);
  const faceOff = shared.faceOffs.find((entry) => entry.slotIndex === slotIndex);
  if (!faceOff) {
    throw new Error(`fixture must contest slot ${slotIndex}`);
  }
  const immediate = resolveImmediateFaceOffs(
    board,
    { side: 'player', slotIndex },
    { mechanic },
  );
  const step = immediate.steps.find((entry) => entry.slotIndex === slotIndex);
  if (!step) {
    throw new Error(`fixture must produce an immediate step for slot ${slotIndex}`);
  }
  return { board, shared, faceOff, immediate, step };
}

/** The points one side's half of the exchange actually took off it. */
function damageTaken(half: SlotSideDamage): number {
  return half.absorbed.reduce(
    (total, entry) => total + (entry.strengthBefore - entry.strengthAfter),
    0,
  );
}

// ── AC1: both resolution paths report the identical exchange ──

describe('immediate/board parity (AC1)', () => {
  it('reports the same totals, exchange, removals and VP for one slot', () => {
    const { faceOff, step } = resolveBoth(damageOnBothSidesBoard());

    expect(step.playerTotal).toBe(faceOff.playerTotal);
    expect(step.adversaryTotal).toBe(faceOff.adversaryTotal);
    expect(step.playerVp).toBe(faceOff.playerVp);
    expect(step.adversaryVp).toBe(faceOff.adversaryVp);
    // The exchange is read verbatim from the shared record — never re-derived.
    expect(step.exchange).toEqual(faceOff.exchange);
    expect([...step.removedCardIds].sort()).toEqual([...faceOff.removedCardIds].sort());
  });

  it('leaves the same survivors at the same reduced strengths', () => {
    const { shared, immediate } = resolveBoth(damageOnBothSidesBoard());

    // The immediate board after the step matches the shared resolver's swept
    // board: the same cards survive at the same reduced strengths.
    expect(boardShape(immediate.board.cards)).toEqual(boardShape(shared.swept.cards));
    // The player's untouched supporter and reduced champion survive; the
    // adversary's champion and supporter are both removed.
    expect(boardShape(immediate.board.cards)).toEqual(['p-champ-strong:1', 'p-sup:1']);
  });

  it('reports both sides dealing and taking damage in the exchange', () => {
    const { step } = resolveBoth(damageOnBothSidesBoard());
    const exchange = step.exchange;

    // Each side deals its full participating strength, on a win and on a loss.
    expect(exchange.player.dealt).toBe(step.playerTotal);
    expect(exchange.adversary.dealt).toBe(step.adversaryTotal);
    // Each side absorbs the opposing side's dealt damage.
    expect(damageTaken(exchange.player)).toBeGreaterThan(0);
    expect(damageTaken(exchange.adversary)).toBeGreaterThan(0);
    // The winning side lost a member to the damage it took, proving the exchange
    // is not winner-pays-only.
    expect(exchange.player.absorbed.some((entry) => entry.removed)).toBe(true);
  });
});

// ── AC2: slot-0 shift follows the surviving contested stack ──

describe('slot-0 semantics (AC2)', () => {
  afterEach(() => {
    resetSlot0ShiftOverride();
  });

  it('does not shift while the surviving contested stack still holds slot 0', () => {
    // Flag on: the legacy conveyor behaviour is available, but the documented
    // assumption is that no shift happens while either contested side survives.
    setSlot0ShiftOverride(true);
    const board = buildAttritionBoard([
      stack('player', 0, [member('p-champ', 2)]),
      stack('adversary', 0, [member('a-champ', 1)]),
    ]);

    const step = resolveImmediateFaceOffs(board, { side: 'player', slotIndex: 0 }).steps[0]!;

    // The player wins 2 > 1 and survives at 1, so slot 0 stays contested.
    expect(step.outcome).toBe('player');
    expect(step.shifted).toBe(false);
  });

  it('shifts only when neither contested side survives', () => {
    setSlot0ShiftOverride(true);
    const board = buildAttritionBoard([
      stack('player', 0, [member('p-a', 1), member('p-b', 1), member('p-c', 1)]),
      stack('player', 1, [member('p-sup', 2)]),
      stack('adversary', 0, [member('a-champ', 3)]),
    ]);

    const step = resolveImmediateFaceOffs(board, { side: 'player', slotIndex: 0 }).steps[0]!;

    // Player 3 + support 2 = 5 wins the totals, but the adversary's 3 damage
    // destroys the player's whole contested stack: neither side survives.
    expect(step.shifted).toBe(true);
  });
});

// ── AC3: the battle-panel read-out (uncapped, both sides) ──

describe('battle-panel read-out (AC3)', () => {
  it('states each side’s support contribution in full, with no cap language', () => {
    const support: SupportBonus = {
      helpers: [
        { cardId: 'h1', slotIndex: 0, strength: 1, memberStrengths: [1] },
        { cardId: 'h2', slotIndex: 2, strength: 4, memberStrengths: [3, 1] },
      ],
      helperIds: ['h1', 'h2'],
      totalStrength: 5,
      bonus: 5,
    };

    const readout = formatSupportReadOut(support);

    // Full strength: 1 + 3 + 1 = 5, named per member. The retired +2 cap and
    // the ceil(sum / 2) halving are gone.
    expect(readout).toBe('+5 (1+3+1)');
    expect(readout).not.toContain('cap');
  });

  it('reads an empty string for a side with no support', () => {
    expect(
      formatSupportReadOut({ helpers: [], helperIds: [], totalStrength: 0, bonus: 0 }),
    ).toBe('');
  });

  it('states the damage a side took as `-N STR`', () => {
    const took: SlotSideDamage = {
      dealt: 6,
      absorbed: [
        {
          cardId: 'p-champ-weak',
          side: 'player',
          slotIndex: CONTESTED_SLOT,
          stackIndex: 1,
          strengthBefore: 1,
          strengthAfter: 0,
          removed: true,
        },
        {
          cardId: 'p-champ-strong',
          side: 'player',
          slotIndex: CONTESTED_SLOT,
          stackIndex: 0,
          strengthBefore: 4,
          strengthAfter: 1,
          removed: false,
        },
      ],
      discarded: 0,
    };

    expect(formatDamageReadout(took)).toBe('-4 STR');
    expect(formatDamageReadout(undefined)).toBe('');
    expect(formatDamageReadout({ dealt: 3, absorbed: [], discarded: 0 })).toBe('');
  });

  it('states a survivor’s reduced strength from the damage the side actually took', () => {
    // A weakest member is removed while a stronger stack-mate survives
    // untouched: the panel must report the true remainder (5 − 1 = 4), not the
    // sum of only the touched members.
    const partial: SlotSideDamage = {
      dealt: 3,
      absorbed: [
        {
          cardId: 'p-weak',
          side: 'player',
          slotIndex: CONTESTED_SLOT,
          stackIndex: 1,
          strengthBefore: 1,
          strengthAfter: 0,
          removed: true,
        },
      ],
      discarded: 0,
    };
    expect(formatExchangeStrength(5, partial)).toBe('5 → 4');

    // A wiped side reads `→ 0`; an untouched side stays bare.
    expect(
      formatExchangeStrength(3, {
        dealt: 3,
        absorbed: [
          {
            cardId: 'a-champ',
            side: 'adversary',
            slotIndex: CONTESTED_SLOT,
            stackIndex: 0,
            strengthBefore: 3,
            strengthAfter: 0,
            removed: true,
          },
        ],
        discarded: 0,
      }),
    ).toBe('3 → 0');
    expect(formatExchangeStrength(5, { dealt: 0, absorbed: [], discarded: 0 })).toBe('5');
  });
});

// ── AC3: the face-off panel's moment read-out ──
//
// Red-pinned with `it.fails` until the face-off-record read-out slice lands
// (RISE-0MV5QQZDD00112QN). `formatMomentReadOut` takes one side's moment
// read-out from the face-off record — the moment id, its title and its signed
// contribution to that side's base strength — and renders one panel line
// `"<title> <+N|-N>"`, or `''` when that side has no moment in the contest.
// Reached through a loose module shape so the spec fails on the missing
// function (rather than a missing import) until the slice ships it.

/** A face-off record's per-side moment read-out (the planned additive shape). */
interface MomentReadOut {
  readonly momentId: string;
  readonly title: string;
  readonly contribution: number;
}

interface MomentReadoutApi {
  formatMomentReadOut(moment: MomentReadOut | undefined): string;
}

/** The damage-readout module as the `formatMomentReadOut`-bearing type it will become. */
function momentReadoutModule(): MomentReadoutApi {
  return damageReadoutModule as unknown as MomentReadoutApi;
}

describe('battle-panel moment read-out (AC3)', () => {
  it.fails('names the moment’s title and its signed positive contribution', () => {
    const format = momentReadoutModule().formatMomentReadOut;
    const line = format({
      momentId: BOOST_MOMENT.id,
      title: BOOST_MOMENT.title,
      contribution: 1,
    });
    expect(line).toBe('Fixture Boost +1');
  });

  it.fails('states a negative contribution with its sign for the side a named-enemy moment reduces', () => {
    const format = momentReadoutModule().formatMomentReadOut;
    const line = format({
      momentId: ADVERSARY_REDUCE_MOMENT.id,
      title: ADVERSARY_REDUCE_MOMENT.title,
      contribution: -1,
    });
    expect(line).toBe('Fixture Adversary Reduction -1');
  });

  it.fails('reads an empty string for a side with no moment in the contest', () => {
    const format = momentReadoutModule().formatMomentReadOut;
    expect(format(undefined)).toBe('');
  });
});

// ── AC4: the transcript and event feed carry the symmetric exchange ──

describe('transcript and event feed (AC4)', () => {
  it('records the symmetric exchange on the immediate-face-off entry', () => {
    const { step } = resolveBoth(damageOnBothSidesBoard());
    const recorder = new TheRisingTranscriptRecorder(minimalState());

    recorder.recordImmediateResolution(
      1,
      {
        board: buildAttritionBoard(damageOnBothSidesBoard()),
        playerVpGained: step.playerVp,
        adversaryVpGained: step.adversaryVp,
        steps: [step],
        cascadeSteps: 1,
        cascadeTerminated: true,
      },
      { direction: 'player-play', startingPlayerVp: 0, startingAdversaryVp: 0 },
    );

    const entry = recorder
      .getTranscript()
      .events.find(
        (event): event is RisingImmediateFaceOffEvent =>
          event.type === 'immediate-face-off',
      );
    expect(entry).toBeTruthy();
    const expectedExchange: SlotDamageExchange = step.exchange;
    expect(entry!.exchange).toEqual(expectedExchange);
    // Both halves are present, each with its dealt damage and absorptions.
    expect(entry!.exchange!.player.dealt).toBe(step.playerTotal);
    expect(entry!.exchange!.adversary.dealt).toBe(step.adversaryTotal);
    // The symmetric record replaces the winner-only attrition entry.
    expect(
      recorder
        .getTranscript()
        .events.some((event) => event.type === 'attrition' || event.type === 'attrition-wipe'),
    ).toBe(false);
  });

  it('emits the symmetric exchange on the immediate-face-off event', () => {
    const { step } = resolveBoth(damageOnBothSidesBoard());
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const recorder = new TheRisingTranscriptRecorder(minimalState());
    const log = new TheRisingEventLog({ recorder, emitter });

    log.progressiveResolution(
      1,
      {
        board: buildAttritionBoard(damageOnBothSidesBoard()),
        playerVpGained: step.playerVp,
        adversaryVpGained: step.adversaryVp,
        steps: [step],
        cascadeSteps: 1,
        cascadeTerminated: true,
      },
      { direction: 'player-play', startingPlayerVp: 0, startingAdversaryVp: 0 },
    );

    const [payload] = capture.ofName('immediate-face-off');
    expect(payload).toBeTruthy();
    expect(payload!.exchange).toEqual(step.exchange);
    // No winner-only attrition event rides beside it any more.
    expect(capture.names()).not.toContain('attrition');
    expect(capture.names()).not.toContain('attrition-wipe');
    capture.stop();
  });

  it('keeps an older entry without the exchange field readable (optional field)', () => {
    // A transcript written before the symmetric model carries no `exchange`; the
    // type accepts it (the field is optional) and the read-out degrades to the
    // empty string rather than throwing.
    const legacy: RisingImmediateFaceOffEvent = {
      type: 'immediate-face-off',
      turn: 1,
      slotIndex: 1,
      spiritId: 'p-champ',
      adversaryId: 'a-champ',
      spiritStrength: 3,
      adversaryStrength: 2,
      playerSupport: { helpers: [], helperIds: [], totalStrength: 0, bonus: 0 },
      adversarySupport: { helpers: [], helperIds: [], totalStrength: 0, bonus: 0 },
      playerTotal: 3,
      adversaryTotal: 2,
      spiritMembers: [],
      adversaryMembers: [],
      spiritBaseStrength: 3,
      adversaryBaseStrength: 2,
      tie: false,
      outcome: 'player',
      winner: 'player',
      playerWon: true,
      loser: 'adversary',
      loserRemoved: 'adversary',
      loserCardId: 'a-champ',
      removedCardIds: ['a-champ'],
      playerVp: 2,
      adversaryVp: 0,
      vpBasisCardIds: ['a-champ'],
      bothCardVp: false,
      shifted: false,
      cascadeStep: 0,
      direction: 'player-play',
    };

    expect(legacy.exchange).toBeUndefined();
    expect(formatDamageReadout(legacy.exchange?.player)).toBe('');
  });
});

// ── AC5: a removed supporter is disposed of like its champion ──

describe('supporter disposal mirrors the champion (AC5)', () => {
  it('sends a removed losing supporter to the discard pile, as its champion would', () => {
    const { step } = resolveBoth(
      [
        stack('player', CONTESTED_SLOT, [member('p-champ', 6)]),
        stack('adversary', CONTESTED_SLOT, [member('a-champ', 1)]),
        stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
      ],
      CONTESTED_SLOT,
      'instantFaceOff',
    );

    const champion = step.disposals.find((entry) => entry.cardId === 'a-champ');
    const supporter = step.disposals.find((entry) => entry.cardId === 'a-sup');
    expect(champion?.destination).toBe('discard');
    expect(supporter?.destination).toBe(champion?.destination);
  });
});
