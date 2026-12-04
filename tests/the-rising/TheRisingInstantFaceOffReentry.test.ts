/**
 * 1916: The Rising — instantFaceOff winner-re-entry proof (RISE-0MWXFYXX90099RYM).
 *
 * Restores the end-to-end proof that an `instantFaceOff` winner disposed to the
 * **bottom** of its owner's draw deck can be drawn again and replayed within the
 * same match, after the test purge (RISE-0MWKP0SOS003607R) removed the original
 * 250-seed match-sweep spec that carried the fixture.
 *
 * ## Measurement-only coverage (retirement, RISE-0MWZC2FNR009753Q)
 *
 * `instantFaceOff` is **retired, not retuned** (RISE-0MWZC2BGA003NWKR):
 * `PROGRESSION_MECHANICS` no longer lists it and a build that sets
 * `VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff` resolves to
 * `progressiveFaceOff`, so the disposal path this spec exercises is **not
 * reachable from a shipped build**. The harness's `mechanic` option is the
 * documented measurement-only entry point (it bypasses the build-time selector
 * gate, exactly like the override hook). This spec therefore provides
 * **measurement-only coverage** of the retained internal disposal code: it
 * asserts the internal disposal mechanism, never that `instantFaceOff` is a
 * selectable or shipped mechanic, until the optional deeper purge
 * (RISE-0MWZ7OWW8005UJ7Z) removes the code.
 *
 * The harness (`winnerReentries`, `faceOffs[].disposals`, the `card-disposal`
 * transcript event) records the production path; this spec reads those records
 * rather than re-deriving the disposal rule.
 *
 * Three assertions:
 *
 * - **AC1 — Positive proof.** A shallow-deck seeded match drives a player-side
 *   face-off win, disposes the winner to the deck bottom, draws it again, and
 *   replays it — verified through the harness's production records.
 * - **AC2 — Zone census.** The match's final state has zero zone violations and
 *   zero lost cards (every dealt card sits in exactly one zone).
 * - **AC3 — Negative/measurement proof.** The committed 250-seed batch played
 *   with `mechanic: 'instantFaceOff'` and `playerPolicy: 'legacy-single'` is
 *   measured and pinned. See the important note below on the committed report.
 *
 * ## Note on the committed legacy-single report (AC3)
 *
 * The committed report `docs/balance/rising-sweep-250-instantFaceOff/` **was
 * regenerated under the shipped ruleset by RISE-0MWY6L29O008OJ8P** and now records
 * the measured non-zero re-entry count. It previously recorded
 * `replayedWinners: 0`, written by commit `cc04325e` (RISE-0MVPXOHUW0084KDL),
 * which also added the `winnerReentries` tracking — *before* the rule changes
 * that landed in the same commit that purged the original fixture
 * (RISE-0MWKP0SOS003607R, `7648475e`): full-strength support
 * (RISE-0MWKP0W3I009TD02), symmetric damage exchange (RISE-0MWKP0U1U008KN6T) and
 * the tie rule (RISE-0MWKP0VFI00569W9).
 *
 * Under the pre-change ruleset the legacy-single batch genuinely replayed zero
 * winners; that `0` no longer described the shipped code, which is why the
 * report was regenerated. The assertion below re-runs the same batch live with
 * the same pinned `legacy-single` policy under the **shipped** ruleset and pins
 * the **measured current value**; if a future rule change moves it, the suite
 * fails and the figure must be re-measured. (The report generator's finding is
 * data-driven, so the regenerated report no longer asserts "no committed seed
 * replays" — see RISE-0MWXH4Q4E007L59K.)
 *
 * Deterministic: fixed seed list, fixed deck slices, no `Math.random` or
 * wall-clock reads.
 */
import { describe, expect, it } from 'vitest';

import {
  createAdversaryDeck,
  createInitialState,
  createSpiritDrawDeck,
  type RisingState,
} from '../../src/TheRisingState';
import { TheRisingTranscriptRecorder } from '../../src/TheRisingTranscript';
import type {
  CardZoneKey,
  HeadlessMatchSummary,
  WinnerReentryRecord,
} from './risingMatchHarness';
import {
  lostCards,
  runHeadlessMatch,
  runHeadlessSweep,
  sweepSeeds,
  zoneViolations,
} from './risingMatchHarness';

// ── Positive proof: a shallow-deck match replays a face-off winner ──────────

/** The board/hand/deck/discard zones a card can occupy, side-scoped. */
function computeDealtUniverse(initial: RisingState): CardZoneKey[] {
  return [
    ...initial.hand.map((cardId) => `player:${cardId}` as CardZoneKey),
    ...initial.drawDeck.map((cardId) => `player:${cardId}` as CardZoneKey),
    ...initial.adversaryHand.map(
      (cardId) => `adversary:${cardId}` as CardZoneKey,
    ),
    ...initial.adversaryDeck.map(
      (cardId) => `adversary:${cardId}` as CardZoneKey,
    ),
  ];
}

/**
 * Scan a fixed candidate list of shallow seeds for the first `instantFaceOff`
 * match in which a **player** winner is disposed to the bottom of its deck and
 * later drawn and replayed.
 *
 * Deterministic: the candidate list, the deck slices and the match are all
 * fixed, so the same probe always finds the same match. The full 66-card
 * roster buries a winner under tens of un-drawn cards, so the probe uses
 * shallow decks. The first hit is `reentry-probe-1` (10 of the 40 candidate
 * seeds exhibit a re-entry under the shipped ruleset).
 */
function shallowReentryProbe():
  | {
      summary: HeadlessMatchSummary;
      recorder: TheRisingTranscriptRecorder;
      reentry: WinnerReentryRecord;
      /** The shallow card set this match dealt from, for the zone census. */
      dealtUniverse: readonly CardZoneKey[];
    }
  | undefined {
  for (let index = 0; index < 40; index += 1) {
    const seed = `reentry-probe-${index}`;
    const spiritDeck = createSpiritDrawDeck(seed);
    const adversaryDeck = createAdversaryDeck(seed);
    // The shallow slices this match deals from (2 in hand + 6 in deck per
    // side), so the zone census audits exactly the cards in play — not the
    // full 66-card roster the seed would otherwise deal.
    const playerHand = spiritDeck.slice(0, 2);
    const playerDeck = spiritDeck.slice(2, 8);
    const adversaryHand = adversaryDeck.slice(0, 2);
    const adversaryDeckCards = adversaryDeck.slice(2, 8);
    const recorder = new TheRisingTranscriptRecorder(
      createInitialState({ seed }),
    );
    const summary = runHeadlessMatch(seed, {
      mechanic: 'instantFaceOff',
      drawDeck: playerDeck,
      startingHand: playerHand,
      adversaryDeck: adversaryDeckCards,
      adversaryHand,
      transcript: recorder,
    });
    // The zone census audits the cards the match **actually dealt**. This is
    // read from the production initial state the harness builds (same options,
    // same figures-only deck composition), not from the raw slices: the deck
    // constructor can legitimately drop a seed slice entry, and those cards
    // never enter play.
    const initial = createInitialState({
      seed,
      spiritMoments: [],
      adversaryMoments: [],
      drawDeck: playerDeck,
      startingHand: playerHand,
      adversaryDeck: adversaryDeckCards,
      adversaryHand,
    });
    const dealtUniverse = computeDealtUniverse(initial);
    const reentry = summary.winnerReentries.find(
      (candidate) => candidate.side === 'player',
    );
    if (reentry) {
      return { summary, recorder, reentry, dealtUniverse };
    }
  }
  return undefined;
}

/** A `card-disposal` transcript event, narrowed to the fields the proof reads. */
type CardDisposalEvent = {
  type: 'card-disposal';
  cardId: string;
  side: 'player' | 'adversary';
  disposition: 'winner' | 'loser';
  destination: 'deck' | 'discard';
};

describe('The Rising — instantFaceOff winner re-entry (RISE-0MWXFYXX90099RYM)', () => {
  it(
    'a shallow seeded deck lets an instantFaceOff winner return from the deck bottom and be replayed',
    () => {
      // A shallow deck makes the re-entry reachable inside one match: the
      // winner is appended below a handful of un-drawn cards instead of under
      // ~60 of them. The probe scans a fixed candidate list for the first
      // shallow match that exhibits the path. The scan is deterministic: same
      // list, same decks, same outcome.
      const probe = shallowReentryProbe();
      expect(
        probe,
        'no seeded shallow match produced a player winner drawn again and replayed',
      ).toBeDefined();
      if (!probe) return;

      const { summary, recorder, reentry, dealtUniverse } = probe;

      // A clean, rule-driven end (the shallow decks run out — deck exhaustion).
      expect(summary.mechanic).toBe('instantFaceOff');
      expect(summary.illegalTransitions).toEqual([]);
      expect(summary.maskedStalls).toEqual([]);
      expect(summary.gameOver).toBe(true);
      expect(summary.endReason).toBe('deck-exhausted');
      // AC1 — the winner's battle precedes its replay.
      expect(reentry.wonAt).toBeLessThan(reentry.replayedAt);

      // ── AC1: Verify the winner → deck-bottom → replay path ──────────────

      // The card won the battle at `wonAt` (its disposal recorded the winner →
      // deck destination there)…
      const wonBattle = summary.faceOffs[reentry.wonAt];
      expect(wonBattle, `no face-off at index ${reentry.wonAt}`).toBeDefined();
      if (wonBattle) {
        expect(wonBattle.winner).toBe('player');
        expect(wonBattle.playerId).toBe(reentry.cardId);
        expect(
          wonBattle.disposals.some(
            (disposal) =>
              disposal.side === 'player' &&
              disposal.cardId === reentry.cardId &&
              disposal.destination === 'deck',
          ),
          `winner ${reentry.cardId} was not disposed to the deck bottom`,
        ).toBe(true);
      }

      // …and the transcript independently records that disposal (the zone
      // destination the state layer applied), so the replay had to come from a
      // later draw of the deck the card was appended to.
      const allEvents = recorder
        .getTranscript()
        .events as unknown as ReadonlyArray<Record<string, unknown>>;
      const disposalEvents = allEvents.filter(
        (raw): raw is CardDisposalEvent =>
          'type' in raw &&
          raw.type === 'card-disposal' &&
          'cardId' in raw &&
          'side' in raw &&
          'disposition' in raw &&
          'destination' in raw &&
          typeof raw.cardId === 'string' &&
          typeof raw.side === 'string' &&
          typeof raw.disposition === 'string' &&
          typeof raw.destination === 'string',
      );
      expect(
        disposalEvents.some(
          (event) =>
            event.cardId === reentry.cardId &&
            event.side === 'player' &&
            event.disposition === 'winner' &&
            event.destination === 'deck',
        ),
        `no winner → deck-bottom disposal event for ${reentry.cardId}`,
      ).toBe(true);

      // …and the replayed battle has the same card on the same side.
      const replayedBattle = summary.faceOffs[reentry.replayedAt];
      expect(
        replayedBattle,
        `no face-off at index ${reentry.replayedAt}`,
      ).toBeDefined();
      if (replayedBattle) {
        expect(replayedBattle.playerId).toBe(reentry.cardId);
      }

      // ── AC2: Assert the zone census ─────────────────────────────────────

      // Every dealt card sits in exactly one zone…
      expect(zoneViolations(summary.finalState)).toEqual([]);
      // …and none vanished without a recorded destination. The universe is the
      // shallow slice this match dealt from, not the full seeded roster.
      expect(lostCards(summary.finalState, dealtUniverse)).toEqual([]);
    },
    60_000,
  );
});

// ── AC3: the committed legacy-single batch, measured ───────────────────────

describe('The Rising — instantFaceOff legacy-single batch measurement (RISE-0MWXFYXX90099RYM AC3)', () => {
  it(
    'the committed 250-seed legacy-single batch (rising-sweep-0…249) records a measured winnerReentry count',
    () => {
      // The committed report is regenerated under the shipped ruleset
      // (RISE-0MWY6L29O008OJ8P) and now records this measured count; the earlier
      // `replayedWinners: 0` predated the RISE-0MWKP0SOS003607R rule changes.
      // The sweep below re-measures the same batch live with the same pinned
      // policy, so a rule change that moves the figure surfaces here. Pinning
      // the policy is what makes the figure batch-scoped: the default
      // `strategic` policy replays a *different* count, so an unpinned sweep
      // would measure a different opponent.
      const sweep = runHeadlessSweep(sweepSeeds(250), {
        mechanic: 'instantFaceOff',
        playerPolicy: 'legacy-single',
      });

      // Every summary is well-formed and the batch is the committed 250 seeds.
      expect(sweep.matches).toBe(250);

      let totalReentries = 0;
      let seedsWithReentries = 0;
      for (const summary of sweep.summaries) {
        totalReentries += summary.winnerReentries.length;
        if (summary.winnerReentries.length > 0) {
          seedsWithReentries += 1;
        }
        // A re-entry is only ever well-formed when the win precedes the replay.
        for (const record of summary.winnerReentries) {
          expect(
            record.wonAt,
            `seed ${summary.seed} (${record.cardId}): replay precedes win`,
          ).toBeLessThan(record.replayedAt);
        }
      }

      // The shipped-ruleset measurement (RISE-0MWXFYXX90099RYM). This is a
      // *measured* figure, not the item's original "zero" premise — the
      // committed report predates the ruleset that made re-entry invisible.
      // Re-measure and re-pin if a rule change moves it; the assertion exists
      // so a silent change to the deck-bottom recycling surfaces here.
      expect(totalReentries).toBe(2053);
      expect(seedsWithReentries).toBe(157);
    },
    600_000,
  );
});
