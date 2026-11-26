# Dead-end baseline: masked stalls before ordered placement

Work item: **RISE-0MVLJDRFV009EQO7** — *Dead-end sweep instrumentation and baseline*
(slice 1 of **RISE-0MVLFNI8I004PK1B**).

This is a **verification-first** baseline. It records how often the headless harness
currently reaches a state in which a side has **no legal action at all** — no legal
placement and no legal draw — so that the only progress available is the harness's bare
`pass`. Every later slice (ordered placement, discard) can then prove it removes those
dead-ends rather than hiding them behind a pass.

## The taxonomy

`HeadlessEndReason` (`tests/the-rising/risingMatchHarness.ts`) separates five ways a
headless match can stop:

| Reason | Meaning | Legal end? |
| --- | --- | --- |
| `clock-1916` | The clock reached `RISING_FINAL_YEAR` after a board resolved (a `game-over` outcome). | Yes — a rule-driven end |
| `deck-exhausted` | A draw deck ran out (the confirmed "deck runs out" rule; a `game-over` outcome). | Yes — a rule-driven end |
| `masked-stall` | The loop stopped with a side in a **genuine dead-end** — no legal placement, no legal draw — so the `pass` fudge was the only progress. The match was neither won, lost nor ended by a rule. | **No** — a dead-end |
| `stuck` | A transition was rejected: an internal hard-fail. | No |
| `turn-cap` | The safety iteration cap was reached while the match was still making legal progress. | No |

The `pass` path masks exactly the `masked-stall` case. In the harness it is a harmless
fudge; in the interactive scene the same state is a soft-lock — the case recorded on
RISE-0MVKYHNSM000NHQ9 (player side full, hand at `HAND_CAP`, deck still large).

Two dead-end shapes are counted, one per side:

- **Player** — the player's side is full (no placement) and the hand is at `HAND_CAP`
  with cards left in the deck (no draw).
- **Adversary** — the adversary's side is full, so `playAdversaryRound` has no legal
  action and the harness passes for it.

Drawing while a side is full is **not** counted: drawing is a legal action.

## How it is measured

- Driver: `tests/the-rising/risingMatchHarness.ts`.
  - `runHeadlessMatch` records every masked stall in `HeadlessMatchSummary.maskedStalls`
    (`{ side, turn, clock }`).
  - `runHeadlessSweep` aggregates a batch into `HeadlessSweepSummary`:
    `maskedStallSeeds` (named seeds), `maskedStallTurns`, `maskedStallBySide`, the
    unchanged `cadence`, plus end-clock and victory-point cadence.
- Report: `scripts/rising-cadence-report.ts` (the committed sweep entry point). It
  prints end-reason counts, the dead-end section (counts, sides, named seeds) and the
  clock/VP cadence.
- Reproduce (1,000 seeds, ~20 s):

  ```bash
  npx vite-node scripts/rising-cadence-report.ts --seeds 1000
  npx vite-node scripts/rising-cadence-report.ts --seeds 1000 --write docs/balance/rising-sweep-1000
  npx vite-node scripts/rising-cadence-report.ts --seeds 250 --json
  ```

- Committed sweep test: the 250-seed batch spec runs the same
  250-seed batch (`rising-sweep-0` … `rising-sweep-249`) and asserts the masked-stall
  count and seed names below. That spec was retired with the
  RISE-0MWKP0SOS003607R test purge (re-pinning is tracked by
  RISE-0MWX1XQJH001NUUY); the figures below are the measurement of record.
- Samples: **1,000 seeds** (`rising-sweep-0` … `rising-sweep-999`) and the committed
  **250 seeds** (a subset). Deck: the shipped 66-spirit roster.

## Baseline (before any ordered-placement or discard rules)

### End reasons — unchanged by this instrumentation

| End reason | 1,000 seeds | 250 seeds |
| --- | --- | --- |
| `clock-1916` | 1000 (100%) | 250 (100%) |
| `deck-exhausted` | 0 | 0 |
| `masked-stall` | 0 | 0 |
| `stuck` | 0 | 0 |
| `turn-cap` | 0 | 0 |
| Illegal transitions | 0 | 0 |

The instrumentation is **additive** (AC5): these matches still report the rule-driven
`clock-1916` end they reported before, so every existing sweep and cadence assertion
keeps its original strength. The dead-end is reported *alongside* the end reason, not
instead of it.

### Masked stalls (the dead-ends)

| Metric | 1,000 seeds | 250 seeds |
| --- | --- | --- |
| Matches with ≥ 1 masked stall | **59 (5.9%)** | **12 (4.8%)** |
| Masked-stall turns | **185** | **35** |
| — player side | 85 | 15 |
| — adversary side | 100 | 20 |

Masked-stall seeds (250-seed committed batch): `rising-sweep-14`, `-45`, `-54`, `-58`,
`-173`, `-180`, `-186`, `-188`, `-194`, `-218`, `-220`, `-228`.

Each of these is a seed on which at least one side had no legal action for at least one
turn. Roughly one match in twenty is only completing because the harness passes for the
deadlocked side.

### Clock and victory-point cadence

| Metric | 1,000 seeds | 250 seeds |
| --- | --- | --- |
| Average boards resolved | 3.83 | 3.68 |
| Median boards resolved | 3 | 3 |
| Single-board matches | 0 | 0 |
| End clock (min / median / max) | 1916 / 1916 / 1916 | 1916 / 1916 / 1916 |
| Stored-clock overshoot > 1916 | 0 | 0 |
| Raw winning-year overshoot > 1916 | 433 (43.3%) | 108 (43.2%) |
| Average per-board clock step | 194.89 years | 202.77 years |
| Per-board step p50 / p95 / max | 269 / 300 / 300 | 300 / 300 / 300 |
| Average player turns per match | 30.6 (p50 28, max 109) | 29.01 (p50 27, max 84) |
| Player wins (ties count as wins) / ties | 226 / 50 | 54 / 11 |
| Average VP: player / adversary | 5.59 / 11.04 | 5.31 / 10.55 |

## What the later slices showed

The dead-end elimination slice (**RISE-0MVLJDZ3H008G5VY**, see
[`dead-end-elimination.md`](./dead-end-elimination.md)) re-ran this exact sweep
after the discard replaced the harness's `pass`:

| Metric | Baseline (pre-ordered placement) | After discard (1,000 seeds) |
| --- | --- | --- |
| Matches with ≥ 1 masked stall | 59 (5.9%) | **0 (0.0%)** |
| Masked-stall turns | 185 | **0** |
| `stuck` / `turn-cap` ends | 0 / 0 | 0 / 0 |
| Single-board matches | 0 | 11 (1.1%) |
| Median boards resolved | 3 | 4 |
| `clock-1916` / `deck-exhausted` ends | 1000 / 0 | 957 / 43 |

Every named masked-stall seed from this baseline now resolves through a draw or
a discard: a full side at the hand cap takes the discard escape, and a grace
turn with no ordered placement resolves the round through the discard instead
of stalling (the committed 250-seed sweep reports zero stalls; see
`docs/balance/rising-sweep-250/`). The cadence does not return to this
baseline's pre-ordered-placement figures — ordered placement legitimately
changed the board flow (the re-measured pre-discard figures are the `Before`
column in `dead-end-elimination.md`) — and the post-discard figures sit within
noise of that pre-discard baseline, so no retune was required.

## Traceability

- **RISE-0MVLJDZ3H008G5VY** — dead-end elimination sweep and balance (the post-change proof).
- **RISE-0MVLJDRFV009EQO7** — this baseline (sweep instrumentation).
- **RISE-0MVLFNI8I004PK1B** — parent: enforce chronological placement + add discard.
- **RISE-0MVKYHNSM000NHQ9** — the full-side-at-hand-cap soft-lock this measurement
  originates from (8/1,000 seeds in the pre-pass harness).
- **RISE-0MVKU0XAY0082QO6** — cadence re-measurement that added the full-tableau pass.
- **RISE-0MVJZB2HT00239HH** — confirmed-clock cadence decision and figures.
