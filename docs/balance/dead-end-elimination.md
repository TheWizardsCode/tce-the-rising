# Dead-end elimination sweep and balance (1,000 seeds)

Work item: **RISE-0MVLJDZ3H008G5VY** — *Dead-end elimination sweep and balance*
(the final verification slice of **RISE-0MVLFNI8I004PK1B**).

This is the closing evidence for the epic. The ordered-placement rule
(RISE-0MVLJDVY600636W9) and the discard action (RISE-0MVLJDY46000S9I7) were
measured by the first slice's instrumentation (RISE-0MVLJDRFV009EQO7, see
[`dead-end-baseline.md`](./dead-end-baseline.md)). This sweep proves they
**removed** the dead-ends rather than hid them, and records the balance figures
before/after so the medium-risk balance drift is measured, not assumed.

Nothing here retunes a number: it is measurement and verification only.

## Headline result

- **Zero dead-ends.** The committed 1,000-seed sweep (and the retained 250-seed
  sweep) reports **0 masked stalls**, **0 `stuck`** outcomes, **0 `turn-cap`**
  ends and **0** illegal transitions. Every match ends on a rule-driven end
  (clock `1916` or deck exhaustion).
- **The `pass` fudge is gone.** The harness no longer passes for a side with no
  legal action: a full side at the hand cap **discards**, a full side with a
  legal draw **draws**, and the discard resolves a grace turn that has no
  ordered placement. The old pass path was the only thing keeping the former
  stall seeds moving.
- **No material balance drift.** Win rate, end-reason split, average clock,
  average victory points and match length all sit within noise of the
  pre-change baseline (table below). No retune follow-up is required.

## Before / after (1,000 seeds, `rising-sweep-0` … `rising-sweep-999`)

| Metric | Before (`ff55ab4`, pass fudge) | After (this sweep) |
| --- | --- | --- |
| Matches with ≥ 1 masked stall | **160 (16.0%)** | **0 (0.0%)** |
| Masked-stall turns | **2,896** (player 2,882 / adversary 14) | **0 / 0** |
| `stuck` transitions | 0 | 0 |
| `turn-cap` ends | 0 | 0 |
| Illegal-transition seeds | 0 | 0 |
| Ends at the `1916` clock cap | 954 (95.4%) | 957 (95.7%) |
| Ends by deck exhaustion | 46 (4.6%) | 43 (4.3%) |
| Player win rate (ties count as wins) | 69.3% | 70.0% |
| Ties | 50 | 47 |
| Average victory points (player / adversary) | 8.48 / 5.86 | 8.60 / 5.85 |
| Average boards resolved | 4.377 | 4.403 |
| Median boards resolved | 4 | 4 |
| Single-board matches | 11 (1.1%) | 11 (1.1%) |
| Average end clock | 1908.03 | 1908.16 |
| Average match length (player turns) | 57.48 | 58.76 |
| Per-board clock step p50 / p95 / max | 147 / 300 / 300 | 147 / 300 / 300 |
| Stored-clock overshoot > `1916` | 0 | 0 |
| Raw winning-year overshoot > `1916` | 44.1% | 44.0% |

### The retained 250-seed committed sweep

| Metric | Before (`ff55ab4`) | After (this sweep) |
| --- | --- | --- |
| Matches with ≥ 1 masked stall | **35** | **0** |
| Masked-stall turns | **644** (player 637 / adversary 7) | **0 / 0** |
| Ends at the `1916` clock cap | 240 | 241 |
| Ends by deck exhaustion | 10 | 9 |
| Player win rate (ties count as wins) | 67.6% | 67.2% |
| Average victory points (player / adversary) | 8.29 / 5.91 | 8.31 / 5.96 |
| Average boards resolved | 4.332 | 4.36 |
| Median boards resolved | 4 | 4 |
| Single-board matches | 2 | 2 |
| Average end clock | 1907.54 | 1908.12 |
| Average match length (player turns) | 56.03 | 57.18 |
| Discard escapes taken (player / adversary) | n/a (not measured) | 2,046 / 1,859 (229 seeds) |

## Drift verdict (AC4)

The change is a **dead-end removal**, not a balance change:

- The win rate moves +0.7 pp (1,000 seeds) / −0.4 pp (250 seeds) — in opposite
  directions across the two batches, i.e. sampling-scale noise rather than a
  systematic shift.
- The deck-exhaustion split moves by 3 matches in 1,000 (4.6% → 4.3%) — the
  discard keeps the former stall seeds consuming a deck card per turn, so a
  handful flip from a clock end to deck exhaustion, both legal rule ends.
- Average clock (+0.13 years), average victory points (≤ 0.12) and per-board
  clock-step distribution are unchanged to reporting precision.
- Match length rises by ~2.2% because a stalled side now takes a discard turn
  instead of idling — the intended, visible consequence of the escape.

**No material drift** was found, so no retune follow-up is filed. The cadence
targets (single-board matches, median ≥ 3 boards, mean 3–8 boards, 100%
rule-driven ends, zero overshoot) continue to hold at both batch sizes.

## How it is measured and proved

- Driver: `tests/the-rising/risingMatchHarness.ts`.
  - `playerDecision` no longer has a `pass` branch: a full side at the hand cap
    returns `discard`; a full side with a legal draw returns `draw`.
  - A full adversary side takes a draw while one is legal and the discard at the
    cap (after the player's action phase is settled, mirroring the turn
    controller), instead of handing the turn back.
  - `HeadlessMatchSummary.discards` records the final face-up discard piles (the
    escape count); `maskedStalls` remains as the instrumentation that proves the
    count is zero.
- Committed sweep: the 250-seed batch spec ran the same
  250-seed batch and asserted zero masked stalls, zero `stuck`/`turn-cap` ends,
  and that the former stall seeds (`rising-sweep-45`, `-211`) now discard. That
  spec was retired with the RISE-0MWKP0SOS003607R test purge (re-pinning is
  tracked by RISE-0MWX1XQJH001NUUY).
- Unit proofs:
  - `tests/the-rising/TheRisingState.test.ts` — a grace turn with no
    ordered-legal placement resolves the round through the discard (AC2), and an
    exhaustive small-board enumeration finds at least one legal action for each
    side, including the full-side-at-hand-cap/empty-deck corner where the
    discard is the only action (AC3).
- Report: `scripts/rising-cadence-report.ts` prints end-reason counts, win
  rate, average clock/VP/match length, the dead-end section and the discard
  counts.
- Reproduce:

  ```bash
  npx vite-node scripts/rising-cadence-report.ts --seeds 1000 --write docs/balance/rising-sweep-1000
  npx vite-node scripts/rising-cadence-report.ts --seeds 250 --write docs/balance/rising-sweep-250
  ```

- Generated reports:
  [`rising-sweep-1000`](./rising-sweep-1000/confirmed-clock-cadence.md) and
  [`rising-sweep-250`](./rising-sweep-250/confirmed-clock-cadence.md).

## Traceability

- **RISE-0MVLJDZ3H008G5VY** — this sweep and balance verification.
- **RISE-0MVLFNI8I004PK1B** — parent: enforce chronological placement + add discard.
- **RISE-0MVLJDVY600636W9** — ordered placement for the adversary (state and AI slice).
- **RISE-0MVLJDY46000S9I7** — discard interaction, layout and AI discard policy (UI slice).
- **RISE-0MVLJDRFV009EQO7** — dead-end sweep instrumentation and pre-change baseline.
- **RISE-0MVKYHNSM000NHQ9** — the full-side-at-hand-cap soft-lock this removal closes.
- **RISE-0MVJZB2HT00239HH** — confirmed-clock cadence decision and figures.
