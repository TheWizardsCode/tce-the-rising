# Confirmed-clock cadence report

Generated 2026-10-22T20:35:19.663Z from base commit `e5b99a0` by `scripts/rising-cadence-report.ts`.

## Sample

- Seeds: **1000** (`rising-sweep-0` … `rising-sweep-999`)
- Deck: the shipped 66-spirit roster (`src/data/adversaries.json`)

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 1000 |
| Average boards resolved | 2.10 |
| Median boards resolved | 2 |
| Ends at 1916 clock cap | 1000 (100.0%) |
| Ends by deck exhaustion | 0 (0.0%) |
| Matches overshooting 1916 | 303 (30.3%) |
| Average per-board clock step | 358.5 years |
| Max per-board clock step | 784 years |

## Boards resolved per match

- Distribution (count×matches): 1×434, 2×306, 3×136, 4×58, 5×26, 6×18, 7×11, 8×4, 9×4, 10×1, 11×1, 13×1
- p50 2, p90 4, max 13
- Player turns per match: average 21.19, p50 20, p90 42, max 147

## Per-board clock step

- Boards measured: 2103
- p50 139, p75 734, p90 747, p95 757, p99 778, max 784
- Steps above 100 years: 1143; above 300: 1009; above 600: 960

## Overshoot (raw latest winning death year > 1916)

- Overshooting matches: 303 (30.3%), of which 303 ended at the clock cap
- Raw latest winning death years (year×matches): 1947×98, 1953×50, 1927×46, 1928×34, 1932×33, 1926×28, 1939×14

## End clock

- min 1916, p50 1916, max 1953
- Most common end clocks (year×matches): 1916×697, 1947×98, 1953×50, 1927×46, 1928×34, 1932×33, 1926×28, 1939×14

## Outcomes

- Player wins (ties count as player wins): 199; ties: 74
