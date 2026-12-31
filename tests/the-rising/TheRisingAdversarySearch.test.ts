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
  CONCENTRATION_WEIGHT,
  REPLY_CANDIDATE_BOUND,
  REPLY_PLACEMENT_WEIGHT,
  REPLY_PLAYER_WEIGHTS,
  SEARCH_VISIT_BUDGET,
  boardSignature,
  choosePlayerReply,
  enumeratePlayerReplies,
  positionValue,
  scorePlayerReply,
  searchAdversaryAction,
} from '../../src/TheRisingAdversarySearch';
import { scorePlayerPlay, strategicPlayerChoice } from './risingMatchHarness';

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

/** The search module (bounded search + reply model), read once. */
const SEARCH_SOURCE = readRepoFile('src/TheRisingAdversarySearch.ts');

/** The search module with comments removed, for code-only parity scans. */
const SEARCH_CODE = stripComments(SEARCH_SOURCE);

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

  it('the search takes a play that survives the player\'s best reply, not the greedy losing play', async () => {
    const { searchAdversaryAction } = await searchModule();
    const result = searchAdversaryAction(greedyLosesState());
    // The greedy play is the slot-2 win; the reply-aware choice is different.
    expect(result.action.slotIndex).not.toBe(GREEDY_SLOT);
  });

  it('models the permissive reply: the walk reaches the reply ply and stays deterministic', async () => {
    const { searchAdversaryAction, ADVERSARY_SEARCH_DEPTH } = await searchModule();
    const result = searchAdversaryAction(permissiveReplyState());
    // The reply model is deliberately pessimistic: the public unseen pool still
    // holds `john-de-courcy` (3), which contests the naive `strongbow` (2) and
    // wins, so the search walks the reply ply rather than trusting the visible
    // board. With a single-card hand the reply removes `strongbow` wherever it
    // goes, so the search prices that reply (depth 2) and stays deterministic
    // and finite — the static-leaf date-fit decline of slot 1 is superseded by
    // the reply-aware value, which still wins the VP from `aoife-mac-murrough`
    // before the reply lands.
    expect(result).not.toBeNull();
    expect(result.depthReached).toBe(ADVERSARY_SEARCH_DEPTH);
    expect(Number.isFinite(result.value)).toBe(true);
    expect(searchAdversaryAction(permissiveReplyState())).toEqual(result);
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

// ── Deterministic player reply model (RISE-0MWO54LW8001JC53) ──────────────
//
// The reply model is the search's candidate generator for the player's
// response: a pure, policy-local scorer over single-card replies drawn from the
// public unseen roster (roster spirits minus board-visible player cards),
// ranked by the declared `REPLY_PLAYER_WEIGHTS` and returned by a total order.
// These tests pin determinism (AC1), information parity (AC2), fidelity against
// the harness's `strategicPlayerChoice` (AC3), helper reuse (AC4), the exported
// overridable weights (AC5) and the cost bound (AC6).

/** The slot the fidelity fixtures contest. */
const FIDELITY_SLOT = 0;

/**
 * **fidelity-win.** The player holds the single strongest coexisting spirit
 * `john-de-courcy` (3) and slot 0 holds the adversary `strongbow` (2). The best
 * single-card reply — harness and model alike — is `john-de-courcy` into slot 0,
 * which wins 3 v 2 (adversary strength removed = 2 VP). The model's pessimistic
 * pool adds one other coexisting strength-3 candidate
 * (`richard-de-clare-strongbow`), which ties the score and loses the card-id
 * tie-break, so the model still names `john-de-courcy`.
 */
function fidelityWinState(): RisingState {
  return policyState({
    playerHand: ['john-de-courcy'],
    board: boardWith([[FIDELITY_SLOT, { adversary: ['strongbow'] }]]),
  });
}

/**
 * **fidelity-stack.** The player already holds the weak `aoife-mac-murrough`
 * (1) and stacks `john-de-courcy` (3) onto it to win the contest. The claim
 * term is `0` here (the slot is already player-held), so the fidelity does not
 * rest on the pool-vs-hand "row still playable" approximation.
 */
function fidelityStackState(): RisingState {
  return policyState({
    playerHand: ['john-de-courcy'],
    board: boardWith([[
      FIDELITY_SLOT,
      { player: ['aoife-mac-murrough'], adversary: ['strongbow'] },
    ]]),
  });
}

// ── Determinism and total order (AC1) ──────────────────────────────────────

describe('adversary search reply model — determinism (AC1)', () => {
  it('choosePlayerReply is pure: the same state yields the same reply', () => {
    const state = fidelityWinState();
    const first = choosePlayerReply(state);
    const second = choosePlayerReply(state);
    expect(second).toEqual(first);
  });

  it('breaks a score tie by the declared total order (card id)', () => {
    // john-de-courcy and richard-de-clare-strongbow both win the contest 3 v 2
    // with identical terms, so the card-id tie-break settles the choice.
    const state = fidelityWinState();
    const john = scorePlayerReply(state, FIDELITY_SLOT, 'john-de-courcy');
    const strongbow = scorePlayerReply(state, FIDELITY_SLOT, 'richard-de-clare-strongbow');
    expect(john).not.toBeNull();
    expect(strongbow).not.toBeNull();
    expect(strongbow!.score).toBe(john!.score);
    expect(choosePlayerReply(state)!.cardId).toBe('john-de-courcy');
  });

  it('the reply model contains no Math.random() (house rule)', () => {
    expect(SEARCH_CODE).not.toMatch(/Math\.random\s*\(/);
  });
});

// ── Information parity (AC2) ───────────────────────────────────────────────

describe('adversary search reply model — information parity (AC2)', () => {
  it('the reply model never reads the player hand (source scan)', () => {
    // P1: the candidate pool is the public unseen roster, never `state.hand`.
    expect(SEARCH_CODE).not.toContain('state.hand');
    expect(SEARCH_CODE).not.toContain('.playerHand');
  });

  it('the reply model is permutation-invariant over hidden information', () => {
    const base = parityState();
    const permuted: RisingState = {
      ...base,
      hand: [...base.hand].reverse(),
      drawDeck: [...base.drawDeck].reverse(),
      adversaryDeck: [...base.adversaryDeck].reverse(),
    };
    const baseReply = choosePlayerReply(base);
    const permutedReply = choosePlayerReply(permuted);
    expect(baseReply).not.toBeNull();
    expect(permutedReply?.slotIndex).toBe(baseReply!.slotIndex);
    expect(permutedReply?.cardId).toBe(baseReply!.cardId);
    expect(permutedReply?.score).toBe(baseReply!.score);
  });
});

// ── Fidelity against the harness (AC3) ─────────────────────────────────────

describe('adversary search reply model — fidelity (AC3)', () => {
  it('selects the same play as strategicPlayerChoice on the winning contest', () => {
    const state = fidelityWinState();
    const harness = strategicPlayerChoice(state);
    const model = choosePlayerReply(state);
    expect(harness).not.toBeNull();
    expect(model).not.toBeNull();
    expect(model!.slotIndex).toBe(harness!.slotIndex);
    expect(model!.cardId).toBe(harness!.cardIds[0]);
  });

  it('documents the pool-superset divergence on a stacking contest', () => {
    // The player's hand holds only john-de-courcy, so the harness stacks it onto
    // aoife to win the contest. The model's pool also offers cheaper strength-2
    // cards (e.g. cathal-crobhdearg) that win the **same** contest at an
    // identical score, so the card-id tie-break names a card the player may not
    // hold. That is the documented "over-prices the player's options" divergence
    // — a tie-break artefact, not a scoring error: the model's reply ties the
    // held card's score at the same slot.
    const state = fidelityStackState();
    const harness = strategicPlayerChoice(state);
    const model = choosePlayerReply(state);
    expect(harness).not.toBeNull();
    expect(model).not.toBeNull();
    expect(model!.slotIndex).toBe(harness!.slotIndex);
    expect(model!.score).toBe(
      scorePlayerReply(state, harness!.slotIndex, 'john-de-courcy')!.score,
    );
  });

  it('reproduces the harness terms for the winning single-card reply', () => {
    const state = fidelityWinState();
    const harness = scorePlayerPlay(state, {
      slotIndex: FIDELITY_SLOT,
      cardIds: ['john-de-courcy'],
      handIndexes: [0],
    });
    const model = scorePlayerReply(state, FIDELITY_SLOT, 'john-de-courcy');
    expect(harness).not.toBeNull();
    expect(model).not.toBeNull();
    expect(model!.terms.vpSwing).toBe(harness!.terms.vpSwing);
    expect(model!.terms.denial).toBe(harness!.terms.denial);
    expect(model!.terms.ownLoss).toBe(harness!.terms.ownLoss);
    expect(model!.terms.claim).toBe(harness!.terms.claim);
    expect(model!.terms.hold).toBe(harness!.terms.hold);
    expect(model!.terms.supportDelta).toBe(harness!.terms.supportDelta);
    expect(model!.terms.tempo).toBe(harness!.terms.tempo);
  });

  it('documents the pessimistic-pool divergence: an unseen card is a candidate', () => {
    // The player's hand holds only john-de-courcy, yet richard-de-clare-strongbow
    // (a card the adversary has not seen) is still a scored reply — the model
    // deliberately over-prices the player's options rather than reading the hand.
    const state = fidelityWinState();
    const reply = scorePlayerReply(state, FIDELITY_SLOT, 'richard-de-clare-strongbow');
    expect(reply).not.toBeNull();
    expect(reply!.score).toBe(
      scorePlayerReply(state, FIDELITY_SLOT, 'john-de-courcy')!.score,
    );
  });

  it('documents the single-card divergence: the model emits no multi-card replies', () => {
    // Every candidate the reply model offers is a single card (one cardId); a
    // player who stacks is deliberately under-priced, as recorded in the header.
    const state = fidelityWinState();
    const replies = enumeratePlayerReplies(state);
    expect(replies.length).toBeGreaterThan(0);
    for (const reply of replies) {
      expect(reply.cardId).toBeTruthy();
    }
  });
});

// ── Helper reuse (AC4) ─────────────────────────────────────────────────────

describe('adversary search reply model — helper reuse (AC4)', () => {
  it('reuses the shared gate, resolver and support helpers (no second arithmetic path)', () => {
    for (const helper of ['evaluatePlacementGate', 'resolveImmediateFaceOffs', 'evaluateSupportBonus']) {
      expect(SEARCH_SOURCE, `the reply model must reuse ${helper}`).toContain(helper);
    }
  });
});

// ── Exported, overridable weights (AC5) ────────────────────────────────────

describe('adversary search reply model — exported weights (AC5)', () => {
  it('exports REPLY_PLAYER_WEIGHTS defaulting to the strategic reference calibration', () => {
    expect(REPLY_PLAYER_WEIGHTS).toEqual({
      vpSwing: 1,
      denial: 0.5,
      ownLoss: 0.5,
      claim: 1,
      hold: 0.25,
      supportDelta: 0.5,
      tempo: 0.5,
    });
  });

  it('a weight override changes the scored value (overridable)', () => {
    const state = fidelityWinState();
    const base = scorePlayerReply(state, FIDELITY_SLOT, 'john-de-courcy');
    const doubled = scorePlayerReply(state, FIDELITY_SLOT, 'john-de-courcy', {
      weights: { vpSwing: 2 },
    });
    expect(base).not.toBeNull();
    expect(doubled).not.toBeNull();
    // Weight 1 → 2 on a vpSwing of 2 adds one further vpSwing term.
    expect(doubled!.score).toBe(base!.score + base!.terms.vpSwing);
  });
});

// ── Cost bound (AC6) ───────────────────────────────────────────────────────

describe('adversary search reply model — cost bound (AC6)', () => {
  it('a single reply evaluation scores at most REPLY_CANDIDATE_BOUND candidates', () => {
    const state = parityState();
    const replies = enumeratePlayerReplies(state);
    expect(replies.length).toBeGreaterThan(0);
    expect(replies.length).toBeLessThanOrEqual(REPLY_CANDIDATE_BOUND);
    expect(REPLY_CANDIDATE_BOUND).toBeLessThanOrEqual(SEARCH_VISIT_BUDGET);
  });
});


// ── Epoch alignment and force concentration (2026-12-19 audit ruling) ──────
//
// The producer's manual review (`docs/balance/ai-strength-2026-12-19.md`)
// rejected the policy for spreading cards thinly across the timeline and for
// parking relatively recent cards in earlier slots, blocking the placement of
// the early cards. The corrected policy adds the acting play's placement score
// to the non-leaf search value (weighted so the modelled reply still dominates),
// an asymmetric early-band epoch penalty in `scoreTimelinePlay`, and a convex
// force-concentration term in the leaf's standing position.

/** A single-card hand fixture for the epoch-alignment pins. */
function epochState(hand: readonly string[]): RisingState {
  return policyState({ adversaryHand: hand });
}

describe('adversary search — epoch alignment and force concentration (2026-12-19)', () => {
  it('exports the non-leaf placement weight and the force-concentration weight', () => {
    expect(REPLY_PLACEMENT_WEIGHT).toBeGreaterThan(0);
    // Under 0.5 so a static heuristic can never outbid a 1-VP reply swing (the
    // greedy-loses fixture above pins that reply-awareness).
    expect(REPLY_PLACEMENT_WEIGHT).toBeLessThan(0.5);
    expect(CONCENTRATION_WEIGHT).toBeGreaterThan(0);
  });

  it('places a free card in its own epoch band rather than the lowest slot', () => {
    // Gerard Lake (d. 1808) falls in band 4. The reply removes the card wherever
    // it lands, so before the ruling every slot tied and the lowest-slot
    // tie-break picked slot 0; the acting play's placement score now keeps the
    // exact-band slot at the head.
    const result = searchAdversaryAction(epochState(['gerard-lake']));
    expect(result).not.toBeNull();
    expect(result!.action.slotIndex).toBe(4);
  });

  it('rewards stacking strength on one slot over spreading it across two', () => {
    // Two strength-2 cards stacked in slot 0 (concentration 4² = 16) against the
    // same cards spread across slots 0 and 1 (concentration 2² + 2² = 8). The
    // concentration term's contribution is isolated by zeroing its weight.
    const stacked = policyState({
      board: boardWith([[0, { adversary: ['strongbow', 'william-marshal'] }]]),
    });
    const spread = policyState({
      board: boardWith([
        [0, { adversary: ['strongbow'] }],
        [1, { adversary: ['william-marshal'] }],
      ]),
    });
    const withoutTerm =
      positionValue(stacked, { concentrationWeight: 0 }) -
      positionValue(spread, { concentrationWeight: 0 });
    const withTerm = positionValue(stacked) - positionValue(spread);
    // The stacked board loses coverage/slot force against the spread board
    // (the wall race), but the concentration term moves it by 8 × weight.
    expect(withTerm - withoutTerm).toBeCloseTo(CONCENTRATION_WEIGHT * (16 - 8), 6);
  });
});

// ── The search's legality probe reads the whole opposing stack (RISE-0MY67343I006PUSX) ──
//
// The reply model's gate (`replyGateLegal`) delegates to the shared placement
// gate, so the search never prices a player reply that meets the adversary's
// top card but not a buried member of that stack — a play the resolver would
// void (parent RISE-0MVWXDQ16003427T's follow-up, RISE-0MY64VLOY006PHWN AC1/AC4).

describe('adversary search — the reply gate reads the whole opposing stack (RISE-0MY67343I006PUSX)', () => {
  /** A state whose slot 2 carries the given adversary stack (bottom → top). */
  function stackedContest(adversaryIds: readonly string[]): RisingState {
    const base = createInitialState({
      seed: 'search-stacked-contest',
      drawDeck: [],
      startingHand: [],
      adversaryDeck: [],
      adversaryHand: [],
    });
    const board: BoardSlot[] = base.board.map((slot, index) =>
      index === 2
        ? {
            ...slot,
            adversary: adversaryIds.map((adversaryId) => ({
              adversaryId,
              eraId: 'norman-lordship',
            })),
          }
        : slot,
    );
    return { ...base, board, phase: 'place' };
  }

  /** Whether `cardId` has a gate-legal single-card reply into `slotIndex`. */
  function replyIntoSlot(
    replies: ReturnType<typeof enumeratePlayerReplies>,
    cardId: string,
    slotIndex: number,
  ): boolean {
    return replies.some((reply) => reply.cardId === cardId && reply.slotIndex === slotIndex);
  }

  it('excludes a reply that meets the top card but not a buried adversary member', () => {
    // Henry II (adult 1153–1189) buried under King John (adult 1186–1216);
    // Hugh de Lacy (adult 1196–1243) meets only the top card.
    const stacked = stackedContest(['henry-ii', 'king-john']);
    const topOnly = stackedContest(['king-john']);
    expect(
      replyIntoSlot(enumeratePlayerReplies(stacked), 'hugh-de-lacy', 2),
      'the buried Henry II rules the reply out',
    ).toBe(false);
    expect(
      replyIntoSlot(enumeratePlayerReplies(topOnly), 'hugh-de-lacy', 2),
      'the top card alone admits the reply — the buried member is the blocker',
    ).toBe(true);
  });
});
