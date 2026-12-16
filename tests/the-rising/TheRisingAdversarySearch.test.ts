/**
 * 1916: The Rising — the adversary search invariants suite
 * (RISE-0MWO54KPX002YIKV, parent RISE-0MWNER7RZ0052BCO AC2/AC3/AC5/AC6/AC8).
 *
 * This file pins the behavioural contract of the bounded reply-aware planner
 * before the search exists. The search module
 * (`src/TheRisingAdversarySearch.ts`) is the not-yet-implemented import: the
 * red-pinned specs below import it dynamically, so each red assertion is an
 * assertion failure that **names the behaviour it locks**, never a `skip`.
 * They are marked with Vitest's `it.fails` — the repo's test-first convention
 * (RISE-0MV5QQZDD00112QN) — and flip to plain `it` as each slice lands:
 *
 * - `RISE-0MWO54LI7007FWUZ` (bounded search skeleton) turns the budget,
 *   determinism-of-search, information-parity **and** permissive-reply pins
 *   green. The information-parity pins are satisfied by the skeleton's
 *   permutation-invariant signature, and the permissive-reply pin is satisfied
 *   vacuously: the static leaf (`scoreTimelinePlay`) declines the blockless
 *   winning slot that only the ladder's win-first rung would take. The
 *   reply-model slice re-pins the permissive case against the real opponent
 *   model.
 * - `RISE-0MWO54MAC008SIJ7` (planner integration) turns the reply-aware
 *   choice pin green.
 *
 * The five contract groups are the fairness contract's clauses in
 * `docs/ai-adversary-design.md` § *Fairness and determinism contract*:
 *
 * 1. **Determinism** (AC1) — the same state yields the same decision, and the
 *    policy contains no `Math.random()` (house rule, D1/D2/D5).
 * 2. **Information parity** (AC2) — permuting hidden information (player hand
 *    order, player remaining deck order, adversary future deck order) leaves
 *    the decision unchanged; the policy never reads the player hand or either
 *    deck order, and unseen cards are valued only through
 *    `evaluateDeckExpectation` (P1–P4).
 * 3. **Budget enforcement** (AC3) — the search never exceeds its explicit,
 *    exported per-decision node/visit budget, and an exhausted budget degrades
 *    deterministically (the same state still yields the same decision).
 * 4. **Reply-aware choice** (AC4) — on a constructed position where the greedy
 *    one-ply play loses the slot once the player's best reply is modelled, the
 *    search takes a different play that survives that reply.
 * 5. **Policy-only boundary** (AC5) — the recycle boundary is recorded, and
 *    the policy reuses the shared gate/resolver/scorer helpers rather than a
 *    second arithmetic path.
 *
 * Positions are built from `createInitialState` (the same seam the match
 * harness uses) and shipped roster/adversary cards, so a reader can verify the
 * face-off arithmetic by hand from the literal fixtures below.
 *
 * @module tests/the-rising/TheRisingAdversarySearch.test
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  BOARD_SLOT_COUNT,
  createInitialState,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import {
  adversaryChoosePlacement,
  adversaryDecision,
  evaluateAdversaryPlay,
  evaluateDeckExpectation,
} from '../../src/TheRisingAdversary';
import {
  boardSignature,
  searchAdversaryAction,
} from '../../src/TheRisingAdversarySearch';

// ── Source-scan readers (the house-rule pattern, ai-adversary-design-docs) ──

/** Read a repository file relative to the repo root. */
function readRepoFile(relativePath: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../../${relativePath}`, import.meta.url)),
    'utf8',
  );
}

/** The policy module the invariants guard, read once. */
const ADVERSARY_SOURCE = readRepoFile('src/TheRisingAdversary.ts');

/**
 * Strip block and line comments from a source file so a source scan reads
 * code, not the documentation that *describes* the house rule.
 */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
}

/** The policy source with comments removed, for code-only scans. */
const ADVERSARY_CODE = stripComments(ADVERSARY_SOURCE);

/**
 * The policy modules a behavioural change may touch (parent AC5, the recycle
 * boundary). The search module joins this list when RISE-0MWO54LI7007FWUZ
 * lands; until then it is the not-yet-implemented import below.
 */
const POLICY_MODULES = [
  'src/TheRisingAdversary.ts',
  'src/TheRisingAdversarySearch.ts',
] as const;

/** The shared helpers the policy must reuse, never re-implement (AC5). */
const RECYCLE_BOUNDARY_HELPERS = [
  'enumerateHandPlays',
  'evaluatePlacementGate',
  'resolveBoardFaceOffs',
  'resolveImmediateFaceOffs',
  'evaluateSupportBonus',
  'evaluateTimelineControl',
] as const;

/**
 * The red signal: dynamically import the not-yet-implemented search module.
 *
 * Until `src/TheRisingAdversarySearch.ts` lands this import rejects, so every
 * red-pinned spec below fails on the import and `it.fails` reports the
 * expected failure. `@ts-ignore` keeps the not-yet-existing module out of the
 * `tsc --noEmit` build; it is silently ignored once the module exists.
 */
async function searchModule(): Promise<Record<string, any>> {
  // @ts-ignore — red signal: the search module lands with RISE-0MWO54LI7007FWUZ
  return import('../../src/TheRisingAdversarySearch');
}

// ── State and board builders (reuse `createInitialState`, no hand-rolled
//    state constructor) ────────────────────────────────────────────────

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

/** A controlled policy fixture with an explicit board, hands and deck orders. */
function policyState(options: {
  readonly board?: readonly BoardSlot[];
  readonly adversaryHand?: readonly string[];
  readonly adversaryDeck?: readonly string[];
  readonly playerHand?: readonly string[];
  readonly playerDeck?: readonly string[];
}): RisingState {
  const adversaryHand = options.adversaryHand ?? [];
  const adversaryDeck = options.adversaryDeck ?? [];
  const playerHand = options.playerHand ?? [];
  const playerDeck = options.playerDeck ?? [];
  return {
    ...createInitialState({
      seed: 'adversary-search-invariants',
      drawDeck: [...playerHand, ...playerDeck],
      startingHand: [...playerHand],
      adversaryDeck: [...adversaryHand, ...adversaryDeck],
      adversaryHand: [...adversaryHand],
    }),
    ...(options.board ? { board: options.board } : {}),
  };
}

// ── Constructed positions (literal, commented fixtures) ────────────────────
//
// Strengths are the authored shipped values (src/data/*.json); adult windows
// are `birth + 20` → `death`. Every contested pair below coexists, so the
// shared placement gate admits the play and the face-off resolves.
//
//   spirit  aoife-mac-murrough          strength 1, adult 1165–1188
//   spirit  john-de-courcy              strength 3, adult 1170–1219
//   adversary william-de-burgh          strength 3, adult 1180–1206
//   adversary henry-ii                  strength 1, adult 1153–1189
//   adversary strongbow                 strength 2, adult 1156–1176

/** The slot the greedy play targets in the greedy-loses position. */
const GREEDY_SLOT = 2;

/** The slot the naive play targets in the permissive-reply position. */
const PERMISSIVE_SLOT = 1;

/**
 * **greedy-loses.** The one-ply policy's win-first rung plays
 * `william-de-burgh` (3) into slot 2 to beat the player's `aoife-mac-murrough`
 * (1) — a certain win that scores the adversary one victory point (the removed
 * `aoife`'s base strength). The symmetric exchange then damages
 * `william-de-burgh` to strength 2 (3 − 1 absorbed), and the player's best
 * reply — `john-de-courcy` (3) into the same slot — wins 3 v 2 and removes the
 * adversary's strongest card. The greedy win is reversed by the very reply it
 * invited. A reply-aware search prices that reply and takes a different play
 * (for example, holding the strong card and playing `henry-ii` into an empty
 * slot) that survives it.
 */
function greedyLosesState(): RisingState {
  return policyState({
    adversaryHand: ['william-de-burgh', 'henry-ii'],
    board: boardWith([[GREEDY_SLOT, { player: ['aoife-mac-murrough'] }]]),
  });
}

/**
 * **permissive-reply.** The reply model's candidate pool is the public unseen
 * spirit roster — deliberately **pessimistic** (the player may play its best
 * unseen card). Here the one-ply policy plays `strongbow` (2) into slot 1 to
 * beat the visible `aoife-mac-murrough` (1). But the permissive reply —
 * `john-de-courcy` (3), a card the adversary has **not** seen — contests the
 * same slot at 3 v 2 and wins, so a search that models the permissive reply
 * survives it instead of trusting the visible board.
 */
function permissiveReplyState(): RisingState {
  return policyState({
    adversaryHand: ['strongbow'],
    board: boardWith([[PERMISSIVE_SLOT, { player: ['aoife-mac-murrough'] }]]),
  });
}

/** A parity fixture whose hidden information can be permuted without changing the decision. */
function parityState(): RisingState {
  return policyState({
    adversaryHand: ['william-de-burgh', 'henry-ii'],
    adversaryDeck: ['king-john', 'strongbow', 'william-marshal'],
    playerHand: ['diarmait-mac-murchada', 'ruaidri-ua-conchobair'],
    playerDeck: ['john-de-courcy', 'aoife-mac-murrough'],
    board: boardWith([[2, { player: ['aoife-mac-murrough'] }]]),
  });
}

// ── Determinism (AC1) ──────────────────────────────────────────────────────

describe('adversary search invariants — determinism (AC1)', () => {
  it('the one-ply decision is deterministic: the same state yields the same decision', () => {
    const state = parityState();
    const first = adversaryDecision(state, {}, false);
    const second = adversaryDecision(state, {}, false);
    expect(second).toBe(first);
  });

  it('the one-ply placement chooser is deterministic on the greedy-loses position', () => {
    const state = greedyLosesState();
    const first = adversaryChoosePlacement(state);
    const second = adversaryChoosePlacement(state);
    expect(second).toEqual(first);
  });

  it('the policy source contains no Math.random() (house rule)', () => {
    // The header of `src/TheRisingAdversary.ts` documents the house rule; the
    // scan reads code only (comments removed) so the documentation of the rule
    // is not mistaken for a fresh source of randomness.
    expect(ADVERSARY_CODE).not.toMatch(/Math\.random\s*\(/);
  });

  it('searchAdversaryAction is pure: the same state always yields the same decision, value and visits', async () => {
    const { searchAdversaryAction } = await searchModule();
    const state = greedyLosesState();
    const first = searchAdversaryAction(state);
    const second = searchAdversaryAction(state);
    expect(second.action).toEqual(first.action);
    expect(second.value).toBe(first.value);
    expect(second.visitsSpent).toBe(first.visitsSpent);
  });
});

// ── Information parity (AC2) ───────────────────────────────────────────────

describe('adversary search invariants — information parity (AC2)', () => {
  it('permuting hidden information leaves the one-ply decision unchanged', () => {
    const base = parityState();
    const permuted: RisingState = {
      ...base,
      hand: [...base.hand].reverse(),
      drawDeck: [...base.drawDeck].reverse(),
      adversaryDeck: [...base.adversaryDeck].reverse(),
    };
    expect(adversaryDecision(permuted, {}, false)).toBe(
      adversaryDecision(base, {}, false),
    );
  });

  it('the policy never reads the player hand or either deck order (source scan)', () => {
    // P1/P2: the adversary may read its own hand and its own deck *composition*,
    // never the player hand or the player's remaining deck order.
    expect(ADVERSARY_CODE).not.toContain('state.hand');
    expect(ADVERSARY_CODE).not.toContain('state.drawDeck');
    expect(ADVERSARY_CODE).not.toContain('.playerHand');
    expect(ADVERSARY_CODE).not.toContain('.playerDeck');
  });

  it('unseen adversary cards are valued only through the permutation-invariant deck expectation', () => {
    // P3: `evaluateDeckExpectation` reads the adversary deck as a multiset —
    // permuting its order leaves the expectation, and therefore the decision,
    // unchanged.
    const base = parityState();
    const permuted: RisingState = {
      ...base,
      adversaryDeck: [...base.adversaryDeck].reverse(),
    };
    expect(evaluateDeckExpectation(permuted, 2, {})).toEqual(
      evaluateDeckExpectation(base, 2, {}),
    );
  });

  it('searchAdversaryAction is permutation-invariant over hidden information', async () => {
    const { searchAdversaryAction } = await searchModule();
    const base = parityState();
    const permuted: RisingState = {
      ...base,
      hand: [...base.hand].reverse(),
      drawDeck: [...base.drawDeck].reverse(),
      adversaryDeck: [...base.adversaryDeck].reverse(),
    };
    expect(searchAdversaryAction(permuted).action).toEqual(
      searchAdversaryAction(base).action,
    );
  });

  it('the board signature encodes deck size, not hidden deck order', async () => {
    // P3: the transposition-table key must not leak deck order, so the
    // signature is unchanged when hidden deck order is permuted.
    const { searchAdversaryAction } = await searchModule();
    const base = parityState();
    const permuted: RisingState = {
      ...base,
      drawDeck: [...base.drawDeck].reverse(),
      adversaryDeck: [...base.adversaryDeck].reverse(),
    };
    expect(searchAdversaryAction(permuted).boardSignature).toBe(
      searchAdversaryAction(base).boardSignature,
    );
  });
});

// ── Budget enforcement (AC3) ───────────────────────────────────────────────

describe('adversary search invariants — budget enforcement (AC3)', () => {
  it('SEARCH_VISIT_BUDGET is an exported positive integer and a decision never exceeds it', async () => {
    const { SEARCH_VISIT_BUDGET, searchAdversaryAction } = await searchModule();
    expect(Number.isInteger(SEARCH_VISIT_BUDGET)).toBe(true);
    expect(SEARCH_VISIT_BUDGET).toBeGreaterThan(0);
    const result = searchAdversaryAction(greedyLosesState());
    expect(result.visitsSpent).toBeGreaterThan(0);
    expect(result.visitsSpent).toBeLessThanOrEqual(SEARCH_VISIT_BUDGET);
  });

  it('an exhausted budget degrades deterministically: the same state still yields the same decision', async () => {
    const { searchAdversaryAction } = await searchModule();
    const state = permissiveReplyState();
    const first = searchAdversaryAction(state);
    const second = searchAdversaryAction(state);
    expect(second.action).toEqual(first.action);
    expect(second.value).toBe(first.value);
  });
});

// ── Reply-aware choice (AC4) ───────────────────────────────────────────────

describe('adversary search invariants — reply-aware choice (AC4)', () => {
  it('the one-ply policy takes the greedy winning play in the greedy-loses position', () => {
    // Today's ladder is greedy: it wins the immediate face-off and never models
    // the player's reply. This grounding proves the fixture is genuinely greedy.
    expect(adversaryChoosePlacement(greedyLosesState())).toEqual({
      adversaryId: 'william-de-burgh',
      slotIndex: GREEDY_SLOT,
    });
  });

  it('the greedy play wins the immediate face-off (fixture arithmetic)', () => {
    const evaluation = evaluateAdversaryPlay(
      greedyLosesState(),
      GREEDY_SLOT,
      ['william-de-burgh'],
    );
    expect(evaluation?.winning).toBe(true);
    expect(evaluation?.losing).toBe(false);
  });

  it('the one-ply policy takes the naive winning play in the permissive-reply position', () => {
    expect(adversaryChoosePlacement(permissiveReplyState())).toEqual({
      adversaryId: 'strongbow',
      slotIndex: PERMISSIVE_SLOT,
    });
  });

  it.fails('the search takes a play that survives the player\'s best reply, not the greedy losing play', async () => {
    const { searchAdversaryAction } = await searchModule();
    const result = searchAdversaryAction(greedyLosesState());
    // The greedy play is the slot-2 win; the reply-aware choice is different.
    expect(result.action.slotIndex).not.toBe(GREEDY_SLOT);
  });

  it('the search declines the naive permissive-reply play (static leaf)', async () => {
    const { searchAdversaryAction } = await searchModule();
    const result = searchAdversaryAction(permissiveReplyState());
    // `john-de-courcy` (3) contests the naive `strongbow` (2) at 3 v 2. The
    // skeleton's static leaf already declines that slot — the win earns no
    // block (aoife dies later) and misfits the timeline band — so this pin is
    // green before the reply model exists. The reply-model slice re-pins it as
    // a reply-survival assertion against the real opponent model.
    expect(result.action.slotIndex).not.toBe(PERMISSIVE_SLOT);
  });
});

// ── Policy-only boundary (AC5) ─────────────────────────────────────────────

describe('adversary search invariants — policy-only boundary (AC5)', () => {
  it('records the recycle boundary: only the policy modules may change behaviour', () => {
    // The protected surface a policy change must never touch (parent AC5).
    const protectedFiles = [
      'src/TheRisingRules.ts',
      'src/TheRisingState.ts',
      'src/TheRisingSaveLoad.ts',
      'src/TheRisingProgression.ts',
      'src/data/adversaries.json',
      'src/data/spirit-strengths.json',
    ] as const;
    // The boundary is explicit: no policy module is also a protected file.
    for (const policyModule of POLICY_MODULES) {
      expect(protectedFiles).not.toContain(policyModule);
    }
    // Every protected file exists, so the recorded boundary is live, not a
    // stale reference to a renamed file.
    for (const protectedFile of protectedFiles) {
      expect(() => readRepoFile(protectedFile)).not.toThrow();
    }
  });

  it('the policy reuses the shared gate, resolver and scorer helpers (no second arithmetic path)', () => {
    // The recycle boundary: the policy's judgement must read the same helpers
    // the resolver uses, so it can never drift from the rules (AC5).
    for (const helper of RECYCLE_BOUNDARY_HELPERS) {
      expect(ADVERSARY_SOURCE, `the policy must reuse ${helper}`).toContain(
        helper,
      );
    }
  });
});

// ── Skeleton specifics (RISE-0MWO54LI7007FWUZ) ────────────────────────────
//
// Beyond the red-pinned contract above, the bounded search skeleton is pinned
// directly on the declared deterministic order (the tie-break) and on the hard
// budget's truncation behaviour.

describe('adversary search skeleton — declared tie-break and budget truncation', () => {
  it('breaks a full tie by the declared order (fewer cards, then the lowest slot)', () => {
    // A single card into an empty board ties every slot at the same score once
    // date fit is neutralised, so the declared tie-break — the lowest slot —
    // must win, deterministically.
    const state = policyState({ adversaryHand: ['henry-ii'] });
    const result = searchAdversaryAction(state, { dateFitWeight: 0 });
    expect(result).not.toBeNull();
    expect(result!.action.slotIndex).toBe(0);
    expect(result!.action.cardIds).toEqual(['henry-ii']);
  });

  it('caps the walk at a supplied budget and degrades deterministically', () => {
    const state = policyState({
      adversaryHand: ['henry-ii', 'william-de-burgh', 'king-john'],
    });
    const result = searchAdversaryAction(state, { nodeBudget: 2 });
    expect(result).not.toBeNull();
    expect(result!.visitsSpent).toBeLessThanOrEqual(2);
    // Deterministic under budget pressure: the same truncated walk, twice.
    expect(searchAdversaryAction(state, { nodeBudget: 2 })).toEqual(result);
  });

  it('returns null when the budget forbids the very first visit', () => {
    const state = policyState({ adversaryHand: ['henry-ii'] });
    expect(searchAdversaryAction(state, { nodeBudget: 0 })).toBeNull();
  });

  it('ignores the order within the adversary hand in the board signature', () => {
    const left = policyState({ adversaryHand: ['henry-ii', 'william-de-burgh'] });
    const right = policyState({ adversaryHand: ['william-de-burgh', 'henry-ii'] });
    expect(boardSignature(left)).toBe(boardSignature(right));
  });
});
