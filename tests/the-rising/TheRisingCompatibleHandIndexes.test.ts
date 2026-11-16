/**
 * 1916: The Rising — compatible-hand-index rule tests
 * (RISE-0MWBXAM3N004S0ZJ AC1/AC2).
 *
 * The hand compatibility highlight is decided by the single coexistence
 * overlap helper (`adultWindow` / `adultWindowsOverlap` in
 * `src/TheRisingContent.ts`), applied as an **all-selected** rule: a hand
 * card is compatible with a selection only when its adult window overlaps
 * **every** selected card's window (parent Q1). These unit tests pin that
 * pure rule — {@link compatibleHandIndexes} from
 * `src/scenes/TheRisingTurnController.ts` — independently of any scene or
 * presentation.
 *
 * Figure windows used below (birth + 20 → death, inclusive):
 *   - diarmait-mac-murchada  1110–1171 → [1130, 1171]
 *   - ruaidri-ua-conchobair  1116–1198 → [1136, 1198]
 *   - edward-bruce           1280–1318 → [1300, 1318]  (overlaps neither of the above)
 *   - grace-omalley          1530–1603 → [1550, 1603]
 *   - sorley-boy-macdonnell  1505–1590 → [1525, 1590]
 *   - shane-oneill           1530–1567 → [1550, 1567]
 *   - silken-thomas          1513–1537 → [1533, 1537]  (overlaps sorley only)
 */
import { describe, expect, it, vi } from 'vitest';
// The controller module imports Phaser and the UI layer at the top level; the
// node unit environment mocks both (exactly as the other controller-testing
// unit suites do) so the pure rule below can be exercised headlessly.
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
import { compatibleHandIndexes } from '../../src/scenes/TheRisingTurnController';

describe('TheRisingCompatibleHandIndexes — all-selected compatibility rule', () => {
  it('AC1 — selecting one card highlights every other card whose adult window overlaps it', () => {
    const hand = ['diarmait-mac-murchada', 'ruaidri-ua-conchobair', 'edward-bruce'];
    expect(compatibleHandIndexes(hand, [0])).toEqual([1]);
  });

  it('AC1 — the rule is symmetric: selecting the overlapping partner flips the set', () => {
    const hand = ['diarmait-mac-murchada', 'ruaidri-ua-conchobair', 'edward-bruce'];
    expect(compatibleHandIndexes(hand, [1])).toEqual([0]);
  });

  it('AC1 — a card no figure overlaps yields an empty highlight set', () => {
    const hand = ['diarmait-mac-murchada', 'edward-bruce'];
    expect(compatibleHandIndexes(hand, [1])).toEqual([]);
    expect(compatibleHandIndexes(hand, [0])).toEqual([]);
  });

  it('AC2 — a card is highlighted only when it overlaps every selected card', () => {
    // grace + sorley are selected; shane overlaps both, silken overlaps only
    // sorley — so silken must NOT be highlighted (parent Q1: all-selected).
    const hand = [
      'grace-omalley',
      'sorley-boy-macdonnell',
      'shane-oneill',
      'silken-thomas',
    ];
    expect(compatibleHandIndexes(hand, [0, 1])).toEqual([2]);
  });

  it('AC2 — the all-selected intersection changes when the selection changes', () => {
    const hand = [
      'grace-omalley',
      'sorley-boy-macdonnell',
      'shane-oneill',
      'silken-thomas',
    ];
    // grace + shane: sorley overlaps both (and silken still overlaps only
    // sorley's side, which is not the whole selection).
    expect(compatibleHandIndexes(hand, [0, 2])).toEqual([1]);
    // sorley + shane: grace overlaps both, silken still only sorley.
    expect(compatibleHandIndexes(hand, [1, 2])).toEqual([0]);
  });

  it('AC2 — a selected card is never reported even when it overlaps the selection', () => {
    // diarmait and ruaidri overlap, but both are selected — nothing left to
    // highlight (the selected cards carry their own grouped highlight).
    expect(compatibleHandIndexes(['diarmait-mac-murchada', 'ruaidri-ua-conchobair'], [0, 1])).toEqual([]);
  });

  it('AC4 — an empty selection never highlights anything', () => {
    const hand = ['diarmait-mac-murchada', 'ruaidri-ua-conchobair'];
    expect(compatibleHandIndexes(hand, [])).toEqual([]);
  });

  it('guards — an unresolvable card (unknown id) never matches', () => {
    expect(compatibleHandIndexes(['diarmait-mac-murchada', 'no-such-spirit'], [0])).toEqual([]);
    // The same guard applies when the *selected* card cannot resolve.
    expect(compatibleHandIndexes(['diarmait-mac-murchada', 'ruaidri-ua-conchobair'], [0, 2])).toEqual([]);
    // Out-of-range indexes are treated like unresolvable selections.
    expect(compatibleHandIndexes(['diarmait-mac-murchada'], [3])).toEqual([]);
  });
});
