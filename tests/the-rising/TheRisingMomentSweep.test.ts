/**
 * 1916: The Rising — no-battle moment sweep contract
 * (RISE-0MX0J5QPK006FPCE, parent RISE-0MX0HMVWT002YPMC).
 *
 * Pins the sweep half of the slot-bound moment mechanic
 * (RISE-0MX0J5U5Y001ZI8G). The specs were red-pinned with `it.fails` per the
 * repo's test-first convention (RISE-0MV5QQZDD00112QN) and are green now that
 * the sweep transition, event and help copy have shipped. The two "not swept"
 * specs guard the slot-bound shape: a moment stays on its slot while an allied
 * character stands there or after the last ally leaves through a face-off.
 *
 * The contract pinned here (assumption A3/A4, producer decision P2):
 *
 * - when the enemy places a character onto a slot holding a moment and **no**
 *   allied characters, the moment leaves play to its **owner's** face-up
 *   discard pile (`playerDiscard` / `adversaryDiscard`);
 * - the placement resolves with **no face-off**: the sweeping character stays
 *   on the slot, `lastFaceOff` stays `null` and no VP changes;
 * - the sweep is emitted as a visible event (`moment-swept`) through the
 *   shared event log and transcript recorder (and catalogued);
 * - a moment whose allied characters are present is not swept, and a moment
 *   whose last allied character leaves through a face-off stays on the slot
 *   (inert) rather than being swept.
 *
 * Board fixtures are driven through the headless match harness
 * (`playHandCards`, `zoneCensus`, `zoneViolations`) rather than hand-built
 * boards.
 *
 * @module tests/the-rising/TheRisingMomentSweep.test
 */

import { describe, expect, it } from 'vitest';
import { GameEventEmitter } from '@core-engine/GameEventEmitter';

import { ADVERSARIES, type MomentCard } from '../../src/TheRisingContent';
import {
  createInitialState,
  transition,
  type BoardSlot,
  type RisingEvent,
  type RisingState,
} from '../../src/TheRisingState';
import {
  foldImmediateResolution,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
} from '../../src/TheRisingRules';
import { TheRisingEventLog, THERISING_EVENT_CATALOGUE } from '../../src/TheRisingEvents';
import { TheRisingTranscriptRecorder } from '../../src/TheRisingTranscript';
import { captureEvents } from './risingEventsHarness';
import { playHandCards, zoneCensus, zoneViolations } from './risingMatchHarness';
import {
  ADVERSARY_BOOST_MOMENT,
  ADVERSARY_CHAMPION_ID,
  ADVERSARY_HELPER_ID,
  BOOST_MOMENT,
  REDUCED_ADVERSARY_ID,
  CHAMPION_ID,
} from './momentFixtures';

/** The slot-bound moment fields the new state shape adds to a board slot. */
interface MomentSlotFields {
  readonly playerMomentId?: string;
  readonly adversaryMomentId?: string;
}

function momentSlot(state: RisingState, slotIndex: number): BoardSlot & MomentSlotFields {
  return state.board[slotIndex] as BoardSlot & MomentSlotFields;
}

const MOMENT_DECK: readonly MomentCard[] = [BOOST_MOMENT, ADVERSARY_BOOST_MOMENT];

function handState(hand: readonly string[], adversaryHand: readonly string[] = []): RisingState {
  return createInitialState({
    seed: 'moment-slot-sweep',
    startingHand: [...hand],
    drawDeck: [],
    adversaryDeck: [],
    adversaryHand: [...adversaryHand],
    spiritMoments: [],
    adversaryMoments: [],
  });
}

function playMoment(
  state: RisingState,
  side: 'player' | 'adversary',
  momentId: string,
  slotIndex: number,
): RisingState {
  const event = {
    type: side === 'player' ? 'play-moment' : 'adversary-play-moment',
    momentId,
    slotIndex,
  } as unknown as RisingEvent;
  const result = transition(state, event, MOMENT_DECK);
  expect(result.result.legal).toBe(true);
  return result.state;
}

function placeSpirits(state: RisingState, slotIndex: number, spiritIds: readonly string[]): RisingState {
  const result = playHandCards(state, slotIndex, spiritIds);
  expect(result.result.legal).toBe(true);
  return result.state;
}

function placeAdversaries(
  state: RisingState,
  slotIndex: number,
  adversaryIds: readonly string[],
): RisingState {
  const placements = adversaryIds.map((adversaryId) => {
    const figure = ADVERSARIES.find((candidate) => candidate.id === adversaryId);
    if (!figure) throw new Error(`Unknown adversary: ${adversaryId}`);
    return { slotIndex, placement: { adversaryId: figure.id, eraId: figure.eraId } };
  });
  const result = transition(
    state,
    { type: 'adversary-play', placements } as unknown as RisingEvent,
    MOMENT_DECK,
  );
  expect(result.result.legal).toBe(true);
  return result.state;
}

describe('moment sweep — enemy placement onto an undefended moment slot (AC4)', () => {
  it('sweeps the player’s moment to the owner’s discard pile with no face-off', () => {
    const base = handState([BOOST_MOMENT.id], [ADVERSARY_CHAMPION_ID]);
    const opened = playMoment(base, 'player', BOOST_MOMENT.id, 2);
    expect(zoneCensus(opened).get(`player:${BOOST_MOMENT.id}`)).toContain('board');

    const swept = placeAdversaries(opened, 2, [ADVERSARY_CHAMPION_ID]);

    // The moment left play to its owner's face-up discard pile …
    expect(swept.playerDiscard).toContain(BOOST_MOMENT.id);
    expect(momentSlot(swept, 2).playerMomentId).toBeUndefined();
    expect(zoneCensus(swept).get(`player:${BOOST_MOMENT.id}`)).toEqual(['discard']);
    expect(zoneViolations(swept)).toEqual([]);
    // … the sweeping character stays on the slot …
    expect(swept.board[2]!.adversary.map((member) => member.adversaryId)).toContain(
      ADVERSARY_CHAMPION_ID,
    );
    // … and no face-off resolved and no VP changed.
    expect(swept.lastFaceOff).toBeNull();
    expect(swept.playerVp).toBe(0);
    expect(swept.adversaryVp).toBe(0);
  });

  it('mirrors the sweep for an adversary-owned moment', () => {
    const base = handState([CHAMPION_ID], [ADVERSARY_BOOST_MOMENT.id]);
    const opened = playMoment(base, 'adversary', ADVERSARY_BOOST_MOMENT.id, 2);
    const swept = placeSpirits(opened, 2, [CHAMPION_ID]);

    expect(swept.adversaryDiscard).toContain(ADVERSARY_BOOST_MOMENT.id);
    expect(momentSlot(swept, 2).adversaryMomentId).toBeUndefined();
    expect(swept.board[2]!.player.map((member) => member.spiritId)).toContain(CHAMPION_ID);
    expect(swept.lastFaceOff).toBeNull();
  });

  it('does not sweep a moment while an allied character stands on the slot', () => {
    const base = handState([CHAMPION_ID, BOOST_MOMENT.id], [ADVERSARY_CHAMPION_ID]);
    const placed = placeSpirits(base, 2, [CHAMPION_ID]);
    const withMoment = playMoment(placed, 'player', BOOST_MOMENT.id, 2);
    const contested = placeAdversaries(withMoment, 2, [ADVERSARY_CHAMPION_ID]);

    expect(momentSlot(contested, 2).playerMomentId).toBe(BOOST_MOMENT.id);
    expect(contested.playerDiscard).not.toContain(BOOST_MOMENT.id);
  });

  it('does not sweep a moment on an allied placement onto a moment-only slot (AC3)', () => {
    const base = handState([CHAMPION_ID, BOOST_MOMENT.id]);
    const opened = playMoment(base, 'player', BOOST_MOMENT.id, 2);
    const allied = placeSpirits(opened, 2, [CHAMPION_ID]);

    expect(momentSlot(allied, 2).playerMomentId).toBe(BOOST_MOMENT.id);
    expect(allied.playerDiscard).not.toContain(BOOST_MOMENT.id);
    expect(allied.board[2]!.player.map((member) => member.spiritId)).toContain(CHAMPION_ID);
    expect(allied.lastFaceOff).toBeNull();
  });

  it('sweeps an inert moment on the next enemy placement after its last ally left (AC3)', () => {
    const base = handState(
      [CHAMPION_ID, BOOST_MOMENT.id],
      [ADVERSARY_CHAMPION_ID, ADVERSARY_HELPER_ID, REDUCED_ADVERSARY_ID],
    );
    const placed = placeSpirits(base, 2, [CHAMPION_ID]);
    const withMoment = playMoment(placed, 'player', BOOST_MOMENT.id, 2);
    const contested = placeAdversaries(withMoment, 2, [
      ADVERSARY_CHAMPION_ID,
      ADVERSARY_HELPER_ID,
    ]);
    const board = stateBoardToLoopBoard(contested, undefined, undefined, MOMENT_DECK);
    const resolution = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 2 },
      { mechanic: 'progressiveFaceOff', supportSweep: false },
    );
    const folded = foldImmediateResolution(contested, resolution, 'player-play');
    expect(folded.rejected).toBeNull();
    expect(momentSlot(folded.state, 2).playerMomentId).toBe(BOOST_MOMENT.id);

    // The inert moment stays until the next enemy placement, which sweeps it.
    const nextEnemy = placeAdversaries(folded.state, 2, [REDUCED_ADVERSARY_ID]);
    expect(momentSlot(nextEnemy, 2).playerMomentId).toBeUndefined();
    expect(nextEnemy.playerDiscard).toContain(BOOST_MOMENT.id);
  });

  it('keeps a moment on the slot when its last allied character leaves through a face-off', () => {
    const base = handState(
      [CHAMPION_ID, BOOST_MOMENT.id],
      [ADVERSARY_CHAMPION_ID, ADVERSARY_HELPER_ID, REDUCED_ADVERSARY_ID],
    );
    const placed = placeSpirits(base, 2, [CHAMPION_ID]);
    const withMoment = playMoment(placed, 'player', BOOST_MOMENT.id, 2);
    const contested = placeAdversaries(withMoment, 2, [
      ADVERSARY_CHAMPION_ID,
      ADVERSARY_HELPER_ID,
    ]);

    const board = stateBoardToLoopBoard(contested, undefined, undefined, MOMENT_DECK);
    const resolution = resolveImmediateFaceOffs(
      board,
      { side: 'player', slotIndex: 2 },
      { mechanic: 'progressiveFaceOff', supportSweep: false },
    );
    const folded = foldImmediateResolution(contested, resolution, 'player-play');
    expect(folded.rejected).toBeNull();
    expect(folded.applied).toBeGreaterThan(0);

    // The champion lost the face-off and left; the moment was NOT swept.
    expect(folded.state.board[2]!.player).toEqual([]);
    expect(momentSlot(folded.state, 2).playerMomentId).toBe(BOOST_MOMENT.id);
    expect(folded.state.playerDiscard).not.toContain(BOOST_MOMENT.id);
  });
});

describe('moment sweep — emitted as a visible event (AC4)', () => {
  it('records and emits a moment-swept event through the shared event log', () => {
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const recorder = new TheRisingTranscriptRecorder(
      createInitialState({ seed: 'moment-sweep-event' }),
    );
    const log = new TheRisingEventLog({ recorder, emitter });
    const momentSwept = (
      log as unknown as { readonly momentSwept?: (...args: unknown[]) => void }
    ).momentSwept;
    expect(typeof momentSwept).toBe('function');

    momentSwept!.call(log, 4, 'player', BOOST_MOMENT.id, BOOST_MOMENT.title, 2);

    expect(capture.names()).toContain('moment-swept');
    expect(recorder.getTranscript().events).toContainEqual(
      expect.objectContaining({
        type: 'moment-swept',
        turn: 4,
        side: 'player',
        momentId: BOOST_MOMENT.id,
        momentTitle: BOOST_MOMENT.title,
        slotIndex: 2,
      }),
    );
    expect(
      THERISING_EVENT_CATALOGUE.some((entry) => (entry.name as string) === 'moment-swept'),
    ).toBe(true);
    capture.stop();
  });
});
