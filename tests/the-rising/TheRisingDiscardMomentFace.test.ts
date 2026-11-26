/**
 * Moment faces on a discard pile's top card (RISE-0MWSD32PZ002W1TY).
 *
 * A moment's face is a **Container**, while the shared `PileView` paints a
 * pile's top card from a single **texture**: a figure therefore reads on a
 * discard pile and a moment does not (it fell back to the deck back, which made
 * the last discarded card unreadable — the audit's one unmet presentation
 * criterion, run_id `7b3fd8e63c2b471baf0a12d2cae75474`).
 *
 * This suite pins the pure decisions the renderer makes about that routing,
 * without Phaser: which pile tops route to a moment face, and the stable name
 * the painted face carries. The painted overlay itself (position, depth,
 * hold/release, no leaked container) is pinned in the browser spec, where a
 * real Phaser scene exists — see
 * `tests/the-rising/the-rising-interaction.browser.test.ts`, suite
 * `TheRisingScene discard interaction (AC2/AC3/AC6)`.
 *
 * Each assertion is written so that dropping the moment branch fails it:
 * `discardTopMomentId` returning the id unconditionally would break the figure
 * and empty cases, and returning `undefined` unconditionally would break the
 * moment case.
 *
 * @module tests/the-rising/TheRisingDiscardMomentFace.test
 */

import { describe, expect, it, vi } from 'vitest';

// The renderer module imports Phaser and the shared `@ui` primitives at load
// time, which cannot run in the Node unit project. Mock them exactly as the
// other renderer-importing specs do; the helpers under test are pure.
vi.mock('phaser', () => ({ default: {} }));
vi.mock('@ui', () => ({
  FONT_FAMILY: 'mock-font',
  HandView: class {},
  PileView: class {},
  createDragDropManager: vi.fn(() => ({
    registerDraggable: vi.fn(),
    registerDropZone: vi.fn(),
    unregisterDraggable: vi.fn(),
    unregisterDropZone: vi.fn(),
    destroy: vi.fn(),
  })),
}));

import { discardMomentFaceName, discardTopMomentId } from '../../src/scenes/TheRisingRenderer';
import { MOMENT_CARDS, isMomentId } from '../../src/TheRisingContent';

/** A shipped spirit-side moment id (the player's pile carries this side). */
const SPIRIT_MOMENT = MOMENT_CARDS.find((moment) => moment.side === 'spirit')!.id;

/** A shipped adversary-side moment id. */
const ADVERSARY_MOMENT = MOMENT_CARDS.find((moment) => moment.side === 'adversary')!.id;

describe('discard top face routing (RISE-0MWSD32PZ002W1TY AC1)', () => {
  it('routes a moment top to its moment face', () => {
    expect(isMomentId(SPIRIT_MOMENT)).toBe(true);
    expect(discardTopMomentId(SPIRIT_MOMENT)).toBe(SPIRIT_MOMENT);
    expect(discardTopMomentId(ADVERSARY_MOMENT)).toBe(ADVERSARY_MOMENT);
  });

  it('leaves a figure top on its portrait texture', () => {
    expect(discardTopMomentId('cathal-crobhdearg')).toBeUndefined();
  });

  it('paints nothing for an empty pile', () => {
    expect(discardTopMomentId(undefined)).toBeUndefined();
  });

  it('paints nothing for a moment-shaped id with no moment card behind it', () => {
    // Guard rail: an id in the moment namespace that the content does not
    // define must not make the renderer paint a half-built face.
    expect(isMomentId('moment-not-a-real-moment')).toBe(true);
    expect(discardTopMomentId('moment-not-a-real-moment')).toBeUndefined();
  });
});

describe('discard moment face name (RISE-0MWSD32PZ002W1TY AC1/AC4)', () => {
  it('names the face per side and per moment', () => {
    expect(discardMomentFaceName('player', SPIRIT_MOMENT)).toBe(
      `discard-moment-player-${SPIRIT_MOMENT}`,
    );
    expect(discardMomentFaceName('adversary', ADVERSARY_MOMENT)).toBe(
      `discard-moment-adversary-${ADVERSARY_MOMENT}`,
    );
  });

  it('never collides with the hand/board moment face names', () => {
    // The hand and board faces are named `hand-moment-<id>` /
    // `board-moment-<id>` by `renderMomentFace`; the discard overlay renames
    // its copy, so a spec (or a debug session) can tell the surfaces apart.
    expect(discardMomentFaceName('player', SPIRIT_MOMENT)).not.toBe(`board-moment-${SPIRIT_MOMENT}`);
    expect(discardMomentFaceName('player', SPIRIT_MOMENT)).not.toBe(`hand-moment-${SPIRIT_MOMENT}`);
  });
});
