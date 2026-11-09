# Confirmed-clock cadence: post-66-card re-measurement and decision

Work item: **RISE-0MVJZB2HT00239HH** — *Re-evaluate confirmed-clock cadence (deck now 66, >=44 trigger met)*.

This document records the fresh cadence measurement, the staleness separation from the
pre-grace-turn/pre-66-card baseline, and the retune decision it supports.

## How it was measured

- Driver: `tests/the-rising/risingMatchHarness.ts` (`runHeadlessMatch`) — the seeded,
  renderer-free full-match harness that sequences the same public primitives as the
  interactive turn controller (draw/place → adversary round → face-offs → death-date
  clock → death sweep → game-over).
- Report: `scripts/rising-cadence-report.ts`, which runs the sweep and emits the
  cadence statistics (boards, end-reason split, overshoot, per-board clock steps).
- Reproduce:

  ```bash
  npx tsx scripts/rising-cadence-report.ts --seeds 1000 --write docs/balance
  npx tsx scripts/rising-cadence-report.ts --seeds 250 --write docs/balance/rising-sweep-250
  ```

- Samples: **1,000 seeds** (`rising-sweep-0` … `rising-sweep-999`, the F12 sample
  size) and the committed sweep test's **250 seeds** (`rising-sweep-0` …
  `rising-sweep-249`, a subset of the 1,000). Deck: the shipped 66-spirit roster
  (`src/data/adversaries.json`). Measurement base commit: `e5b99a0` (current `dev`).
  All pre-change sweep figures were measured with the **`legacy-single`** reference
  player — the constructive pre-seam opponent that never stacked contest cards
  (RISE-0MW3N3KUR003RUD6).
- Raw data: `docs/balance/confirmed-clock-cadence.{md,json}` (1,000 seeds) and
  `docs/balance/rising-sweep-250/confirmed-clock-cadence.{md,json}` (250 seeds).

## AC2 — staleness separation

The fresh numbers below are the **only** inputs to the decision. The earlier figures
are recorded for comparison only:

| Data set | When / what | Usable for this decision? |
| --- | --- | --- |
| **F12 baseline** (RISE-0MV9MDU8N006HC93) | 2026-10-16, 1,000 seeds, **22-card deck**, **before** the grace-turn/auto-win change (RISE-0MVCG55LR0095AJJ) | **No** — two cadence-shifting changes landed after it (grace turn; deck 22 → 66 in `ec9a77d`, RISE-0MVEX1Y9I0008QSK) |
| **Fresh sweep** (this item) | 2026-10-22, 1,000 seeds, 66-card deck, post-grace-turn, at `e5b99a0` | **Yes** — current rules and current deck |

## Baseline vs fresh cadence

| Metric | Stale F12 baseline (22 cards, pre-grace) | **Fresh (1,000 seeds, 66 cards)** |
| --- | --- | --- |
| Average boards resolved | 1.51 | **2.10** |
| Median boards resolved | — (61% one, 28% two) | **2** |
| Single-board matches | 61% | **43.4%** (434/1,000) |
| Two-board matches | 28% | **30.6%** (306/1,000) |
| Ends at the 1916 clock cap | 98.7% | **100%** (1,000/1,000) |
| Ends by deck exhaustion | 1.3% | **0%** (0/1,000) |
| Matches overshooting 1916 | 43.5% | **30.3%** (303/1,000) |
| Average player turns per match | not recorded | **21.19** (p50 20, p90 42, max 147) |

Fresh board distribution (boards × matches): 1×434, 2×306, 3×136, 4×58, 5×26, 6×18,
7×11, 8×4, 9×4, 10×1, 11×1, 13×1.

The committed 250-seed sweep reproduces the same picture (average 1.99 boards, median 2,
100% clock cap, 31.2% overshoot), so the finding is not an artefact of the larger sample.

## Findings

1. **Deck growth did not remove the binding constraint.** The clock leap, not deck size,
   still ends every match: 1,000/1,000 end at the clock cap and 0/1,000 by deck exhaustion
   (stale baseline: 98.7% / 1.3%). With 66 cards a full-roster deck cannot run out before
   1916; deck exhaustion is only reachable with an explicit short deck.
2. **Cadence improved but remains short.** Average boards rose 1.51 → 2.10 and single-board
   matches fell 61% → 43.4%, but 43.4% of matches still resolve after a **single** board
   (roughly half of the 21.19-turn average).
3. **The leap is still large.** Across 2,103 board resolutions the median advance is
   139 years, but 46% advance **more than 600 years** (max 784); 1,009 of 2,103 exceed
   300 years.
4. **Overshoot persists and is also a correctness defect.** 30.3% of matches end with a
   stored clock **after** 1916 (1926, 1927, 1928, 1932, 1939, 1947, 1953). The confirmed
   clock is documented as "clamped at 1916", but `advanceClockToLatestWinning`
   (`src/TheRisingClock.ts`) only takes `max(current, latest)` — the 1916 clamp exists in
   the legacy band helper `advanceClock`, not in the confirmed clock. So the state (and
   any UI reading it) records years beyond the game's timeline.
5. **Deck exhaustion is now test-only.** The rule is still enforced, but only an explicit
   short deck can prove it; the 66-card roster never exhausts before 1916.

## AC3 — decision

**Retune accepted: both levers, implemented in one follow-up item**
(**RISE-0MVK049JA002FAIX** — *Retune confirmed clock: cap per-board advance (300y) and
clamp the stored clock at 1916*). No production rule changes here (AC4).

- **Lever (a) — cap the per-board clock advance at 300 years.** Chosen with the data:
  the cap is the only lever that changes cadence, and 300 years ≈ 40% of the 747-year
  span, so reaching 1916 takes a structural minimum of **3 boards** — it eliminates
  single-board matches by construction rather than by luck. It binds on the 1,009/2,103
  (48%) board advances above 300 years, while leaving the median advance (139) untouched.
  A larger cap (e.g. 600) was rejected because it leaves two-board matches possible
  (747/600) and binds on almost the same number of resolutions (960/2,103) without
  guaranteeing the cadence target.
  **Targets** (measured on 1,000 seeds after implementation): single-board matches
  **0%** (from 43.4%), median boards **≥ 3**, mean boards **between 3 and 8**, 100% of
  matches terminal at the clock cap, zero `stuck`/`turn-cap` transitions.
- **Lever (b) — clamp the stored clock at `RISING_FINAL_YEAR` (1916).** Accepted as a
  semantics/fiction fix: it is cadence-neutral (all matches already end at ≥ 1916), and
  it removes the 30.3% overshoot (end clocks up to 1953) that contradicts the documented
  1916 clamp. **Target:** overshoot **0%**, with the end-reason split unchanged.
- **Why not "no retune":** deck growth alone moved the average only 1.51 → 2.10 boards and
  cannot restore deck exhaustion (0%); 43.4% single-board matches and a 100% clock-cap
  end split mean the flagged cadence problem is still present, so recording "no retune"
  would leave the flag's finding unaddressed by its own trigger.
- **Guardrails:** the follow-up item's targets include a mean **≤ 8 boards** upper bound to
  catch over-correction (the cap keeps late-era cards on the board longer, which can
  lengthen matches); if a target is missed the 300-year constant is tuned, not the rule
  shape.

## AC4 — no blind retune

Nothing in this item changes a game rule. The only code changes are **test-harness
instrumentation** (`latestWinningDeathYear`, per-board `clockSteps`, `summariseCadence`),
a **measurement script** (`scripts/rising-cadence-report.ts`) and documentation. The
accepted retune is scoped to the separate item RISE-0MVK049JA002FAIX.

## AC5 — traceability

- **RISE-0MVJZB2HT00239HH** — this re-evaluation (decision record).
- **RISE-0MVB9KHH5008WFVX** — the deferred cadence flag whose ≥44-card trigger fired.
- **RISE-0MV9MDU8N006HC93** — F12 sweep: the stale pre-grace-turn/pre-66-card baseline.
- **RISE-0MVCG55LR0095AJJ** — grace-turn/auto-win sibling that shifted cadence.
- **RISE-0MVEX1Y9I0008QSK** — deck expansion 22 → 66 (`ec9a77d`), the trigger.
- **RISE-0MV75X0CS0059QL1** — core-loop epic defining the clock cadence.
- **RISE-0MVK049JA002FAIX** — accepted retune implementation (levers a + b).
- Files that would host a retune: `src/TheRisingClock.ts`
  (`advanceClockToLatestWinning`) and `src/TheRisingRules.ts` (winning-card collection).
