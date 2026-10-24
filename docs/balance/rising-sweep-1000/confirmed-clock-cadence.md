# Confirmed-clock cadence report

Generated 2026-10-24T14:43:27.310Z from base commit `ff55ab4-dirty` by `scripts/rising-cadence-report.ts`.

## Retune rule measured

- Per-board clock step cap: **300 years** (`CONFIRMED_CLOCK_MAX_STEP_YEARS`, `src/TheRisingClock.ts`)
- Stored clock clamp: **1916** (`RISING_FINAL_YEAR`) — the clock is never recorded after 1916
- Rule: `clock = min(min(max(clock, latest winning death year), clock + 300), 1916)`

**Overshoot** below is measured on the **stored end clock** after the clamp (the accepted
decision's definition, and the retune target). The **raw** latest winning death year is
reported separately as the cadence *input*: it is not clamped by the rule.

## Sample

- Seeds: **1000** (`rising-sweep-0` … `rising-sweep-999`)
- Deck: the shipped 66-spirit roster (`src/data/adversaries.json`)

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 1000 |
| Average boards resolved | 4.40 |
| Median boards resolved | 4 |
| Single-board matches | 11 (1.1%) |
| Ends at 1916 clock cap | 957 (95.7%) |
| Ends by deck exhaustion | 43 (4.3%) |
| Matches overshooting 1916 (stored clock) | 0 (0.0%) |
| Matches overshooting 1916 (raw winning year) | 440 (44.0%) |
| Average per-board clock step | 167.88 years |
| Max per-board clock step | 300 years |

## Before / after the retune

Baseline: **pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)** (1,000 seeds, 66-card deck).

| Metric | Before | After (this sweep) |
| --- | --- | --- |
| Average boards resolved | 2.10 | 4.40 |
| Median boards resolved | 2 | 4 |
| Single-board matches | 43.4% | 1.1% |
| Ends at 1916 clock cap | 100.0% | 95.7% |
| Ends by deck exhaustion | 0.0% | 4.3% |
| Matches overshooting 1916 (stored clock) | 30.3% | 0.0% |
| Average player turns per match | 21.19 | 58.76 |
| Per-board clock step p50 / p95 / max | 139 / 757 / 784 | 147 / 300 / 300 |

## Boards resolved per match

- Distribution (count×matches): 3×432, 4×229, 5×115, 6×82, 7×43, 8×29, 9×16, 10×13, 1×11, 11×9, 2×7, 12×5, 14×5, 13×2, 15×1, 22×1
- p50 4, p90 7, max 22
- Player turns per match: average 58.76, p50 43, p90 114, max 196

## Per-board clock step

- Boards measured: 4403
- p50 147, p75 300, p90 300, p95 300, p99 300, max 300
- Steps above 100 years: 2825; above 300: 0; above 600: 0
- No step may exceed the 300-year cap.

## Overshoot (stored end clock > 1916)

- Overshooting matches: 0 (0.0%), of which 0 ended at the clock cap
- Stored end clocks after 1916 (year×matches): —

### Raw input (latest winning death year > 1916)

- Matches whose winners date past 1916: 440 (44.0%), of which 433 ended at the clock cap
- Raw latest winning death years (year×matches): 1947×138, 1953×93, 1927×74, 1928×53, 1926×30, 1932×27, 1939×25

## End clock

- min 1243, p50 1916, max 1916, average 1908.16
- Most common end clocks (year×matches): 1916×957, 1915×10, 1469×9, 1798×4, 1769×3, 1243×2, 1686×2, 1864×2, 1911×2, 1561×1

## Outcomes

- Player win rate (ties count as player wins): 70.0% — 700 wins, 47 ties
- Average victory points: player 8.6, adversary 5.85
- Average match length: 58.76 player turns (p50 43, p90 114, max 196)

## Dead-ends masked by the old `pass` path

A **masked stall** was a turn on which a side had **no legal action** — no legal
placement, no legal draw and no legal discard — so the harness's bare `pass` was
the only progress available. The discard action replaced that pass
(RISE-0MVLJDZ3H008G5VY AC1): a full side at the hand cap discards, a full side
with a legal draw draws, and the sweep must therefore record **zero** masked
stalls and zero `stuck` outcomes (RISE-0MVLJDRFV009EQO7 was the measurement that
proved the pre-change dead-ends; this sweep proves their removal).

- Matches with at least one masked stall: 0 (0.0%)
- Masked-stall turns (all sides): 0
- By side: player 0, adversary 0
- End-reason split: clock-1916 957, deck-exhausted 43, masked-stall 0, stuck 0, turn-cap 0
- Masked-stall seeds: — (none)
- Discard escapes taken: player 8589, adversary 7740 (908 of 1000 seeds)
- Seeds with illegal transitions: —

> A sweep that records **0** masked stalls, **0** `stuck` and **0** `turn-cap`
> outcomes while leaving the cadence targets unchanged is the ordered-placement/
> discard dead-end-elimination proof (RISE-0MVLJDZ3H008G5VY AC1/AC7).

## Traceability

- **RISE-0MVJZB2HT00239HH** — Re-evaluate confirmed-clock cadence — decision and pre-retune baseline
- **RISE-0MVB9KHH5008WFVX** — Original deferred cadence flag
- **RISE-0MV9MDU8N006HC93** — F12 end-to-end sweep (stale 22-card baseline)
- **RISE-0MVCG55LR0095AJJ** — Grace turn / side-full end-of-round trigger
- **RISE-0MVEX1Y9I0008QSK** — Deck growth 22 → 66 spirits
- **RISE-0MV75X0CS0059QL1** — Core-loop epic (confirmed-loop rules)
- **RISE-0MVK049JA002FAIX** — Retune parent: cap the per-board advance and clamp the clock
- **RISE-0MVKU0ULC004MH6X** — Implementation: 300-year step cap + 1916 clamp
- **RISE-0MVKU0XAY0082QO6** — Re-measure cadence, retune sweep thresholds, publish this report
- **RISE-0MVLFNI8I004PK1B** — Parent: enforce chronological placement + add discard (dead-end elimination)
- **RISE-0MVLJDRFV009EQO7** — Dead-end sweep instrumentation and pre-change baseline (masked stalls)
- **RISE-0MVLJDVY600636W9** — Ordered placement for the adversary (state and AI slice)
- **RISE-0MVLJDY46000S9I7** — Discard interaction, layout and AI discard policy (UI slice)
- **RISE-0MVLJDZ3H008G5VY** — Dead-end elimination sweep and balance (this report: pass replaced by discard, zero masked stalls)
