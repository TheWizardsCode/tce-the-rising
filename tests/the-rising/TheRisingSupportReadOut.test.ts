/**
 * Face-off **support read-out** — per-member detail for a stacked helper
 * (RISE-0MWNDXM4E004XS3G, parent RISE-0MWJNF5L10009M29).
 *
 * Test-first slice, following the repo's convention (RISE-0MV5QQZDD00112QN):
 * every spec that pins the **new** per-member behaviour is marked `it.fails`
 * while the shipped `+2 (7)` rendering is in place, and flips to `it` when
 * RISE-0MWJPCUQY001WV1G lands the read-out/events change. Specs that pin
 * behaviour which already holds — the single-figure fallback and the silent
 * no-support side — are ordinary `it` cases so they guard against over-reach.
 *
 * ## The report (parent RISE-0MWJNF5L10009M29)
 *
 * A base-2 player spirit supported by an adjacent same-era, same-side neighbour
 * **stack** of strengths `3/3/1` (sum 7) resolved as a real `4 > 3` win, but the
 * read-out said `+2 (7)` while a single representative card tucked in to fight.
 * The arithmetic and the `+2` cap are correct and pinned separately
 * (`TheRisingRules.face-off-support.test.ts`); this suite pins only how the
 * support record is **presented**:
 *
 * - `formatSupportReadOut` names each helper's **per-member** strengths in slot
 *   order (`+2 (3+3+1)`), keeping the one-figure fallback for a record that
 *   carries only `strength` so a one-member stack still reads its own figure.
 * - `evaluateSupportBonus` exposes `memberStrengths` alongside `totalStrength`
 *   and `bonus`, on the immediate and the end-of-board paths alike.
 * - The events/transcript support record carries the same per-member detail, so
 *   the panel and the log can never explain one duel differently.
 * - The bonus, `totalStrength`, the `+2` cap and the support-inclusive totals
 *   are unchanged.
 *
 * @module tests/the-rising/TheRisingSupportReadOut.test
 */

import { describe, expect, it, vi } from 'vitest';

// The renderer module imports Phaser and the shared `@ui` primitives at load
// time, which cannot run in the Node unit project. Mock them exactly as the
// face-off presentation suite does; `formatSupportReadOut` itself is pure.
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

import { GameEventEmitter } from '@core-engine/GameEventEmitter';
import { formatSupportReadOut } from '../../src/scenes/TheRisingRenderer';
import { TheRisingEventLog } from '../../src/TheRisingEvents';
import {
  SUPPORT_BONUS_PER_SLOT_CAP,
  evaluateSupportBonus,
  resolveBoardFaceOffs,
  resolveImmediateFaceOffs,
  type BoardCard,
  type BoardSide,
  type LoopBoard,
  type SupportBonus,
} from '../../src/TheRisingRules';
import { captureEvents } from './risingEventsHarness';

// ── Fixtures ────────────────────────────────────────────────

/** The contested slot of the repro board (a non-zero slot: no slot-0 shift). */
const CONTESTED_SLOT = 1;

/** A board card; the birth/death years are the adult-window bounds. */
function card(
  cardId: string,
  side: BoardSide,
  slotIndex: number,
  strength: number,
  birthYear: number,
  deathYear: number,
  stackIndex = 0,
): BoardCard {
  return { cardId, side, slotIndex, stackIndex, strength, deathYear, birthYear };
}

/**
 * The reporter's repro board: slot 0 holds the player's three-member neighbour
 * stack (strengths `3 + 3 + 1 = 7`, all windows overlapping the champion), slot
 * 1 contests a base-2 spirit against a base-3 adversary champion. The neighbour
 * representative (latest-dying member) is `support-b`.
 */
function reproBoard(): LoopBoard {
  return {
    cards: [
      card('support-a', 'player', 0, 3, 1110, 1180, 0),
      card('support-b', 'player', 0, 3, 1120, 1190, 1),
      card('support-c', 'player', 0, 1, 1080, 1150, 2),
      card('player-spirit', 'player', CONTESTED_SLOT, 2, 1100, 1200, 0),
      card('adversary-champion', 'adversary', CONTESTED_SLOT, 3, 1110, 1190, 0),
    ],
  };
}

/** The placement that forms the repro contest at the contested slot. */
const REPRO_PLACEMENT = { side: 'player' as const, slotIndex: CONTESTED_SLOT };

/** The aftermath rules switched off so the clean 4 > 3 arithmetic is observed. */
const CLEAN_RULESET = {
  attrition: false,
  loserAttenuation: false,
  supportSweep: false,
  mechanic: 'progressiveFaceOff' as const,
};

/** The three-member helper's per-member, moment-exclusive strengths. */
const STACK_MEMBER_STRENGTHS = [3, 3, 1];

/** `min(cap, ceil(sum / 2))` for the `3 + 3 + 1` stack — the unchanged bonus. */
const STACK_BONUS = Math.min(SUPPORT_BONUS_PER_SLOT_CAP, Math.ceil(7 / 2));

// ── AC1/AC2: the panel read-out names per-member strengths ──

describe('formatSupportReadOut names a stacked helper by its members (AC1)', () => {
  it('falls back to the summed figure for a record carrying only `strength`', () => {
    // Backwards compatibility: a helper without per-member detail still reads
    // its single strength figure — a one-member stack is unchanged.
    expect(
      formatSupportReadOut({
        helpers: [{ cardId: 'support-b', slotIndex: 0, strength: 7 }],
        helperIds: ['support-b'],
        totalStrength: 7,
        bonus: STACK_BONUS,
      }),
    ).toBe('+2 (7)');
  });

  it.fails('renders a multi-member stack as its per-member strengths in order', () => {
    // The new format: `+2 (3+3+1)`, not the old summed `+2 (7)`.
    expect(
      formatSupportReadOut({
        helpers: [
          {
            cardId: 'support-b',
            slotIndex: 0,
            strength: 7,
            memberStrengths: STACK_MEMBER_STRENGTHS,
          },
        ],
        helperIds: ['support-b'],
        totalStrength: 7,
        bonus: STACK_BONUS,
      }),
    ).toBe('+2 (3+3+1)');
  });

  it('renders a one-member stack as its own single strength unchanged', () => {
    expect(
      formatSupportReadOut({
        helpers: [
          { cardId: 'helper', slotIndex: 0, strength: 3, memberStrengths: [3] },
        ],
        helperIds: ['helper'],
        totalStrength: 3,
        bonus: Math.min(SUPPORT_BONUS_PER_SLOT_CAP, Math.ceil(3 / 2)),
      }),
    ).toBe('+2 (3)');
  });

  it('keeps two single-card helpers in slot order', () => {
    expect(
      formatSupportReadOut({
        helpers: [
          { cardId: 'left', slotIndex: 0, strength: 3, memberStrengths: [3] },
          { cardId: 'right', slotIndex: 2, strength: 2, memberStrengths: [2] },
        ],
        helperIds: ['left', 'right'],
        totalStrength: 5,
        bonus: Math.min(SUPPORT_BONUS_PER_SLOT_CAP, Math.ceil(5 / 2)),
      }),
    ).toBe('+2 (3+2)');
  });

  it('renders nothing for a side with no eligible helpers (AC2)', () => {
    expect(
      formatSupportReadOut({ helpers: [], helperIds: [], totalStrength: 0, bonus: 0 }),
    ).toBe('');
  });
});

// ── AC1/AC3: evaluateSupportBonus exposes the per-member detail ──

describe('evaluateSupportBonus exposes per-member helper strengths (AC1, AC3)', () => {
  it.fails('reports the 3/3/1 neighbour stack member-by-member while keeping totals and cap', () => {
    const support = evaluateSupportBonus(reproBoard(), 'player', CONTESTED_SLOT);

    // The per-member detail, in stack order (bottom → top).
    expect(support.helpers).toHaveLength(1);
    expect(support.helpers[0]?.memberStrengths).toEqual(STACK_MEMBER_STRENGTHS);
    // The summed strength, the total and the capped bonus are unchanged.
    expect(support.helpers[0]?.strength).toBe(7);
    expect(support.totalStrength).toBe(7);
    expect(support.bonus).toBe(STACK_BONUS);
  });

  it.fails('reports a one-member helper stack as a single member strength', () => {
    const board: LoopBoard = {
      cards: [
        card('lone-helper', 'player', 0, 3, 1110, 1180, 0),
        card('player-spirit', 'player', CONTESTED_SLOT, 2, 1100, 1200, 0),
        card('adversary-champion', 'adversary', CONTESTED_SLOT, 3, 1110, 1190, 0),
      ],
    };
    const support = evaluateSupportBonus(board, 'player', CONTESTED_SLOT);
    expect(support.helpers[0]?.memberStrengths).toEqual([3]);
    expect(support.helpers[0]?.strength).toBe(3);
  });

  it('still reports no helpers when no neighbour is eligible (AC2)', () => {
    const board: LoopBoard = {
      cards: [
        // Ancient neighbour: window [1000, 1060], disjoint from the champion.
        card('ancient-helper', 'player', 0, 3, 1000, 1060, 0),
        card('player-spirit', 'player', CONTESTED_SLOT, 2, 1100, 1200, 0),
        card('adversary-champion', 'adversary', CONTESTED_SLOT, 3, 1110, 1190, 0),
      ],
    };
    const support = evaluateSupportBonus(board, 'player', CONTESTED_SLOT);
    expect(support.helpers).toEqual([]);
    expect(support.totalStrength).toBe(0);
    expect(support.bonus).toBe(0);
  });
});

// ── AC3: both resolution paths carry the per-member record ──

describe('both resolution paths carry the per-member support record (AC3)', () => {
  it.fails('the immediate path step names the helper members alongside the totals', () => {
    const resolution = resolveImmediateFaceOffs(reproBoard(), REPRO_PLACEMENT, CLEAN_RULESET);
    const step = resolution.steps[0];

    expect(step.playerSupport.totalStrength).toBe(7);
    expect(step.playerSupport.bonus).toBe(STACK_BONUS);
    expect(step.playerSupport.helpers[0]?.memberStrengths).toEqual(STACK_MEMBER_STRENGTHS);
    // The support-inclusive totals are unchanged: 2 + 2 = 4 vs 3.
    expect(step.playerTotal).toBe(4);
    expect(step.adversaryTotal).toBe(3);
    expect(step.winner).toBe('player');
  });

  it.fails('the end-of-board path face-off names the same helper members', () => {
    const resolution = resolveBoardFaceOffs(reproBoard(), CLEAN_RULESET);
    const faceOff = resolution.faceOffs.find((entry) => entry.slotIndex === CONTESTED_SLOT);

    expect(faceOff).toBeDefined();
    expect(faceOff!.playerSupport.totalStrength).toBe(7);
    expect(faceOff!.playerSupport.bonus).toBe(STACK_BONUS);
    expect(faceOff!.playerSupport.helpers[0]?.memberStrengths).toEqual(STACK_MEMBER_STRENGTHS);
  });

  it.fails('the emitted immediate-face-off event carries the per-member detail', () => {
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const log = new TheRisingEventLog({ emitter });
    const resolution = resolveImmediateFaceOffs(reproBoard(), REPRO_PLACEMENT, CLEAN_RULESET);

    log.progressiveResolution(0, resolution, {
      direction: 'player-play',
      startingPlayerVp: 0,
      startingAdversaryVp: 0,
    });

    const payload = capture.ofName('immediate-face-off')[0];
    const support = payload.playerSupport as SupportBonus;
    expect(support.totalStrength).toBe(7);
    expect(support.bonus).toBe(STACK_BONUS);
    expect(support.helpers[0]?.memberStrengths).toEqual(STACK_MEMBER_STRENGTHS);
    capture.stop();
  });
});

// ── AC2: the per-member detail never changes the rule ──────

describe('per-member detail leaves the support rule untouched (AC2)', () => {
  it('keeps the bonus at min(cap, ceil(sum / 2)) and the totals support-inclusive', () => {
    const support = evaluateSupportBonus(reproBoard(), 'player', CONTESTED_SLOT);
    expect(support.totalStrength).toBe(7);
    expect(support.bonus).toBe(
      Math.min(SUPPORT_BONUS_PER_SLOT_CAP, Math.ceil(support.totalStrength / 2)),
    );
    expect(support.bonus).toBe(2);

    const step = resolveImmediateFaceOffs(reproBoard(), REPRO_PLACEMENT, CLEAN_RULESET).steps[0];
    expect(step.playerBaseStrength).toBe(2);
    expect(step.playerTotal).toBe(step.playerBaseStrength + support.bonus);
    expect(step.playerTotal).toBe(4);
  });
});
