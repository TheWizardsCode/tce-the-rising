/**
 * 1916: The Rising — the moment face routing contract (RISE-0MWSD365I008AC70).
 *
 * The parent epic's audit (run_id `7b3fd8e63c2b471baf0a12d2cae75474`) found that
 * `renderMomentFace` was referenced by **no test at all**: the whole moment
 * presentation layer could regress to figure faces and the suite stayed green.
 *
 * ## Why the coverage is split
 *
 * The unit project mocks `phaser` to `{}` (see the renderer-importing specs), so
 * a real card face cannot be constructed here. The **painted** surfaces — the
 * moment in hand, the hidden adversary hand, the board attachment chip and the
 * discard-pile top — are therefore pinned in
 * `tests/the-rising/the-rising-interaction.browser.test.ts`, where a live Phaser
 * scene exists.
 *
 * This suite pins the other half: the **renderer-free** decisions the painting
 * rests on —
 *
 * - each surface's display name ({@link momentFaceName},
 *   {@link momentCardBackName}, {@link momentAttachmentChipName},
 *   {@link discardMomentFaceName}), so the browser specs and the renderer can
 *   never drift on the name a regression would be caught by, and a moment can
 *   never be painted under a figure's name;
 * - the routing that decides whether a card is a moment at all
 *   ({@link isMomentId} / {@link findMomentById}) and which side's moments deck
 *   a card belongs to ({@link momentIdsForSide}), asserted over **every shipped
 *   moment card** rather than a hand-picked sample;
 * - the discard-top routing ({@link discardTopMomentId}), including the
 *   figure/empty cases that must keep the pile's portrait/back treatment.
 *
 * Each assertion is written so that removing the behaviour it pins fails it.
 *
 * @module tests/the-rising/TheRisingMomentFaceRouting.test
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

import {
  discardMomentFaceName,
  discardTopMomentId,
  momentAttachmentChipName,
  momentCardBackName,
  momentFaceName,
} from '../../src/scenes/TheRisingRenderer';
import {
  MOMENT_CARDS,
  findMomentById,
  isMomentId,
  momentIdsForSide,
} from '../../src/TheRisingContent';

const SPIRIT_MOMENT = MOMENT_CARDS.find((moment) => moment.side === 'spirit')!.id;
const ADVERSARY_MOMENT = MOMENT_CARDS.find((moment) => moment.side === 'adversary')!.id;

describe('moment surface names (RISE-0MWSD365I008AC70 AC5)', () => {
  it('names the hand and board faces by the surface they are painted on', () => {
    expect(momentFaceName('hand', SPIRIT_MOMENT)).toBe(`hand-moment-${SPIRIT_MOMENT}`);
    expect(momentFaceName('board', SPIRIT_MOMENT)).toBe(`board-moment-${SPIRIT_MOMENT}`);
    expect(momentFaceName('hand', SPIRIT_MOMENT)).not.toBe(momentFaceName('board', SPIRIT_MOMENT));
  });

  it('names a hidden moment after the moment, never after a figure', () => {
    // The face-down treatment is the adversary back a hidden figure shows, but
    // the sprite keeps the moment's name so the row lookup and the specs agree.
    expect(momentCardBackName(ADVERSARY_MOMENT)).toBe(`adversary-${ADVERSARY_MOMENT}`);
    expect(momentCardBackName(ADVERSARY_MOMENT)).not.toBe(momentFaceName('hand', ADVERSARY_MOMENT));
  });

  it('names the board attachment chip after the moment it carries', () => {
    expect(momentAttachmentChipName(SPIRIT_MOMENT)).toBe(`moment-attachment-${SPIRIT_MOMENT}`);
  });

  it('names the discard-pile top per side and never collides with a hand/board face', () => {
    expect(discardMomentFaceName('player', SPIRIT_MOMENT)).toBe(
      `discard-moment-player-${SPIRIT_MOMENT}`,
    );
    expect(discardMomentFaceName('player', SPIRIT_MOMENT)).not.toBe(
      momentFaceName('hand', SPIRIT_MOMENT),
    );
    expect(discardMomentFaceName('adversary', ADVERSARY_MOMENT)).not.toBe(
      momentFaceName('board', ADVERSARY_MOMENT),
    );
  });
});

describe('every shipped moment routes as a moment (RISE-0MWSD365I008AC70 AC5)', () => {
  it('ships a non-empty deck on both sides', () => {
    expect(MOMENT_CARDS.length).toBeGreaterThan(0);
    expect(momentIdsForSide('spirit').length).toBeGreaterThan(0);
    expect(momentIdsForSide('adversary').length).toBeGreaterThan(0);
  });

  it('resolves every shipped moment id to a card and to its own side', () => {
    const spiritIds = new Set(momentIdsForSide('spirit'));
    const adversaryIds = new Set(momentIdsForSide('adversary'));
    for (const moment of MOMENT_CARDS) {
      expect(isMomentId(moment.id)).toBe(true);
      expect(findMomentById(moment.id)?.id).toBe(moment.id);
      // Exactly one side owns it — a moment that fell through both selectors
      // would never reach a deck, which is the defect the parent epic fixed.
      const ownedBy = (spiritIds.has(moment.id) ? 1 : 0) + (adversaryIds.has(moment.id) ? 1 : 0);
      expect(ownedBy).toBe(1);
      // A moment on a discard pile always routes to its face, on either side.
      expect(discardTopMomentId(moment.id)).toBe(moment.id);
    }
  });

  it('still paints figures and empty piles with the pile texture', () => {
    expect(discardTopMomentId('cathal-crobhdearg')).toBeUndefined();
    expect(discardTopMomentId(undefined)).toBeUndefined();
  });
});
