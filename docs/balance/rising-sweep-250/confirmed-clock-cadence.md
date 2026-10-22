# Confirmed-clock cadence report

Generated 2026-10-22T20:35:22.794Z from base commit `e5b99a0` by `scripts/rising-cadence-report.ts`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Deck: the shipped 66-spirit roster (`src/data/adversaries.json`)

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 250 |
| Average boards resolved | 1.99 |
| Median boards resolved | 2 |
| Ends at 1916 clock cap | 250 (100.0%) |
| Ends by deck exhaustion | 0 (0.0%) |
| Matches overshooting 1916 | 78 (31.2%) |
| Average per-board clock step | 379.55 years |
| Max per-board clock step | 784 years |

## Boards resolved per match

- Distribution (count×matches): 1×106, 2×84, 3×37, 4×12, 5×6, 6×3, 7×1, 9×1
- p50 2, p90 3, max 9
- Player turns per match: average 20.28, p50 20, p90 34, max 100

## Per-board clock step

- Boards measured: 497
- p50 434, p75 734, p90 747, p95 757, p99 784, max 784
- Steps above 100 years: 284; above 300: 251; above 600: 238

## Overshoot (raw latest winning death year > 1916)

- Overshooting matches: 78 (31.2%), of which 78 ended at the clock cap
- Raw latest winning death years (year×matches): 1947×34, 1953×12, 1927×11, 1928×11, 1932×6, 1926×4

## End clock

- min 1916, p50 1916, max 1953
- Most common end clocks (year×matches): 1916×172, 1947×34, 1953×12, 1927×11, 1928×11, 1932×6, 1926×4

## Outcomes

- Player wins (ties count as player wins): 50; ties: 17
