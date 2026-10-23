# Confirmed-clock cadence report

Generated 2026-10-23T12:36:34.865Z from base commit `1904a6e-dirty` by `scripts/rising-cadence-report.ts`.

## Retune rule measured

- Per-board clock step cap: **300 years** (`CONFIRMED_CLOCK_MAX_STEP_YEARS`, `src/TheRisingClock.ts`)
- Stored clock clamp: **1916** (`RISING_FINAL_YEAR`) — the clock is never recorded after 1916
- Rule: `clock = min(min(max(clock, latest winning death year), clock + 300), 1916)`

**Overshoot** below is measured on the **stored end clock** after the clamp (the accepted
decision's definition, and the retune target). The **raw** latest winning death year is
reported separately as the cadence *input*: it is not clamped by the rule.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Deck: the shipped 66-spirit roster (`src/data/adversaries.json`)

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 250 |
| Average boards resolved | 3.68 |
| Median boards resolved | 3 |
| Single-board matches | 0 (0.0%) |
| Ends at 1916 clock cap | 250 (100.0%) |
| Ends by deck exhaustion | 0 (0.0%) |
| Matches overshooting 1916 (stored clock) | 0 (0.0%) |
| Matches overshooting 1916 (raw winning year) | 108 (43.2%) |
| Average per-board clock step | 202.77 years |
| Max per-board clock step | 300 years |

## Before / after the retune

Baseline: **pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)** (1,000 seeds, 66-card deck).

| Metric | Before | After (this sweep) |
| --- | --- | --- |
| Average boards resolved | 2.10 | 3.68 |
| Median boards resolved | 2 | 3 |
| Single-board matches | 43.4% | 0.0% |
| Ends at 1916 clock cap | 100.0% | 100.0% |
| Ends by deck exhaustion | 0.0% | 0.0% |
| Matches overshooting 1916 (stored clock) | 30.3% | 0.0% |
| Average player turns per match | 21.19 | 29.01 |
| Per-board clock step p50 / p95 / max | 139 / 757 / 784 | 300 / 300 / 300 |

## Boards resolved per match

- Distribution (count×matches): 3×156, 4×54, 5×21, 6×12, 10×3, 7×2, 8×2
- p50 3, p90 5, max 10
- Player turns per match: average 29.01, p50 27, p90 42, max 84

## Per-board clock step

- Boards measured: 921
- p50 300, p75 300, p90 300, p95 300, p99 300, max 300
- Steps above 100 years: 730; above 300: 0; above 600: 0
- No step may exceed the 300-year cap.

## Overshoot (stored end clock > 1916)

- Overshooting matches: 0 (0.0%), of which 0 ended at the clock cap
- Stored end clocks after 1916 (year×matches): —

### Raw input (latest winning death year > 1916)

- Matches whose winners date past 1916: 108 (43.2%), of which 108 ended at the clock cap
- Raw latest winning death years (year×matches): 1947×47, 1953×18, 1927×17, 1928×14, 1932×7, 1926×4, 1939×1

## End clock

- min 1916, p50 1916, max 1916
- Most common end clocks (year×matches): 1916×250

## Outcomes

- Player wins (ties count as player wins): 54; ties: 11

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
