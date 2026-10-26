# Confirmed-clock cadence report

Generated 2026-10-23T12:36:26.343Z from base commit `1904a6e-dirty` by `scripts/rising-cadence-report.ts`.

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
| Average boards resolved | 3.83 |
| Median boards resolved | 3 |
| Single-board matches | 0 (0.0%) |
| Ends at 1916 clock cap | 1000 (100.0%) |
| Ends by deck exhaustion | 0 (0.0%) |
| Matches overshooting 1916 (stored clock) | 0 (0.0%) |
| Matches overshooting 1916 (raw winning year) | 433 (43.3%) |
| Average per-board clock step | 194.89 years |
| Max per-board clock step | 300 years |

## Before / after the retune

Baseline: **pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)** (1,000 seeds, 66-card deck).

| Metric | Before | After (this sweep) |
| --- | --- | --- |
| Average boards resolved | 2.10 | 3.83 |
| Median boards resolved | 2 | 3 |
| Single-board matches | 43.4% | 0.0% |
| Ends at 1916 clock cap | 100.0% | 100.0% |
| Ends by deck exhaustion | 0.0% | 0.0% |
| Matches overshooting 1916 (stored clock) | 30.3% | 0.0% |
| Average player turns per match | 21.19 | 30.6 |
| Per-board clock step p50 / p95 / max | 139 / 757 / 784 | 269 / 300 / 300 |

## Boards resolved per match

- Distribution (count×matches): 3×564, 4×245, 5×94, 6×50, 8×18, 7×14, 9×7, 10×4, 11×2, 12×2
- p50 3, p90 5, max 12
- Player turns per match: average 30.6, p50 28, p90 47, max 109

## Per-board clock step

- Boards measured: 3833
- p50 269, p75 300, p90 300, p95 300, p99 300, max 300
- Steps above 100 years: 2903; above 300: 0; above 600: 0
- No step may exceed the 300-year cap.

## Overshoot (stored end clock > 1916)

- Overshooting matches: 0 (0.0%), of which 0 ended at the clock cap
- Stored end clocks after 1916 (year×matches): —

### Raw input (latest winning death year > 1916)

- Matches whose winners date past 1916: 433 (43.3%), of which 433 ended at the clock cap
- Raw latest winning death years (year×matches): 1947×158, 1953×87, 1927×68, 1928×53, 1932×32, 1926×19, 1939×16

## End clock

- min 1916, p50 1916, max 1916
- Most common end clocks (year×matches): 1916×1000

## Outcomes

- Player wins (ties count as player wins): 226; ties: 50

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
