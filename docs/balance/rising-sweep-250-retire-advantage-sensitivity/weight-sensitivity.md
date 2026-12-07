# Strategic-player weight sensitivity sweep

Generated 2026-12-07T00:16:07.218Z from base commit `bf64bc74` by `scripts/rising-cadence-report.ts`.

> This sweep was measured with the **strategic** reference player — the scoring opponent that stacks when stacking pays. Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --player-policy strategic --seeds <count> --weight-sensitivity --write docs/balance/<directory>`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Mechanic measured: **progressiveFaceOff** (build-resolved by `VITE_RISING_PROGRESSION_MECHANIC`)
- Player policy: **strategic** (the only policy the declared weights belong to)
- Deep-stack threshold: **2**
- Slot-0 contest weight: **3**
- Grid: **17 cells** — the declared default vector plus each of the 8 weights at x0.5 and x2 of its default, one weight at a time (declared in `scripts/rising-cadence-report.ts`)
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --weight-sensitivity --write docs/balance/rising-sweep-250-retire-advantage-sensitivity`
- Reproduction sub-batch: `rising-sweep-0`, `rising-sweep-1`, `rising-sweep-2` (the committed per-cell, per-seed figures are in the `reproduction` payload block)

## Declared default weight vector

The grid is swept around the vector the harness ships. It is identified here so
the table can be read against the weights the headline batch used; **no weight is
changed by this sweep**.

| Weight | Default | x0.5 | x2 |
| --- | --- | --- | --- |
| `vpSwing` | 1 | 0.5 | 2 |
| `denial` | 0.5 | 0.25 | 1 |
| `ownLoss` | 0.5 | 0.25 | 1 |
| `claim` | 1 | 0.5 | 2 |
| `hold` | 0.25 | 0.125 | 0.5 |
| `supportDelta` | 0.5 | 0.25 | 1 |
| `tempo` | 0.5 | 0.25 | 1 |
| `handScarcity` | 0.25 | 0.125 | 0.5 |

## Method

Every cell re-runs the **same** committed seed batch, with the same reference
player and ruleset, and differs from the default only in the one weight the cell
names: the other weights stay at their declared defaults. The grid is declared
in the measure script (never in `src/`), and it is reported **whole** — no cell is
selected, ranked or preferred because it produces more trigger hits.

## Sensitivity grid (progressiveFaceOff, 250 seeds)

| Cell | Changed weight | Factor | Value | Stacking rate | Mean stack depth | Max stack depth | Contest stacks | Deep-contest placements | Player win rate |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| default (**default**) | default vector | x1 | - | 11.0% | 1.25 | 7 | 328 | 309 | 52.0% |
| vpSwingx0.5 | `vpSwing` | x0.5 | 0.5 | 11.0% | 1.25 | 7 | 331 | 309 | 51.2% |
| vpSwingx2 | `vpSwing` | x2 | 2 | 11.0% | 1.26 | 7 | 330 | 311 | 52.4% |
| denialx0.5 | `denial` | x0.5 | 0.25 | 10.5% | 1.27 | 8 | 326 | 305 | 50.8% |
| denialx2 | `denial` | x2 | 1 | 10.5% | 1.23 | 7 | 353 | 340 | 49.6% |
| ownLossx0.5 | `ownLoss` | x0.5 | 0.25 | 10.6% | 1.23 | 7 | 336 | 320 | 49.6% |
| ownLossx2 | `ownLoss` | x2 | 1 | 10.5% | 1.27 | 8 | 323 | 304 | 51.2% |
| claimx0.5 | `claim` | x0.5 | 0.5 | 10.9% | 1.25 | 7 | 331 | 310 | 51.6% |
| claimx2 | `claim` | x2 | 2 | 11.1% | 1.25 | 7 | 331 | 309 | 52.8% |
| holdx0.5 | `hold` | x0.5 | 0.125 | 11.0% | 1.25 | 7 | 328 | 309 | 52.0% |
| holdx2 | `hold` | x2 | 0.5 | 11.0% | 1.26 | 7 | 329 | 309 | 51.2% |
| supportDeltax0.5 | `supportDelta` | x0.5 | 0.25 | 10.8% | 1.24 | 7 | 333 | 313 | 51.2% |
| supportDeltax2 | `supportDelta` | x2 | 1 | 10.8% | 1.26 | 7 | 334 | 306 | 51.2% |
| tempox0.5 | `tempo` | x0.5 | 0.25 | 5.2% | 1.16 | 7 | 200 | 186 | 56.8% |
| tempox2 | `tempo` | x2 | 1 | 11.1% | 1.25 | 7 | 331 | 313 | 51.2% |
| handScarcityx0.5 | `handScarcity` | x0.5 | 0.125 | 11.0% | 1.25 | 7 | 328 | 309 | 52.0% |
| handScarcityx2 | `handScarcity` | x2 | 0.5 | 5.2% | 1.16 | 7 | 200 | 186 | 56.8% |

## Weight robustness of the stacking/trigger finding

- Verdict: **materially weight-dependent**
- Stacking rate across the grid: 5.2%–11.1% (declared default 11.0%)
- Mean player stack depth across the grid: 1.16–1.27 (declared default 1.25)
- Contest stacks across the grid: 200–353 (declared default 328)
- Deep-contest placements across the grid: 186–340 (declared default 309)
- Existence in every cell (every cell stacks and fires): yes
- Declared parity band: a cell is at parity when its stacking rate and trigger-hit count are each at least 50.0% of the default cell's
- Cells below the parity band: tempox0.5, handScarcityx2
- Cells with no player stacking: — (none)
- Cells with no deep-contest placement: — (none)

The stacking/trigger finding exists in every one of the 17 declared grid cells under progressiveFaceOff (every cell forms player stacks and produces deep-contest hits), but its magnitude is materially weight-dependent: stacking rate spans 5.2%-11.1% and deep-contest placements span 186-340, and 2 cell(s) (tempox0.5, handScarcityx2) fall below the declared parity band of 50.0% of the default cell (stacking rate 11.0%, 309 deep-contest placements). No cell is preferred; the default is one cell among the grid.

> **No weight is selected from this table.** Each term is varied one at a time
> around its declared default precisely so the finding can be attributed to the
> game's arithmetic rather than to a hand-picked vector; the cell with the most
> hits is not preferred, and no default weight, rule or threshold changes here
> (RISE-0MW3N3N95008SJ0O AC4).

## Traceability

- **RISE-0MW3N3N95008SJ0O** — weight sensitivity sweep of the strategic scorer (this table).
- **RISE-0MW3GUJUA000XKGB** — parent: the strategic reference player; the weights are declared, not tuned to produce hits, and are sensitivity-swept.

MEASUREMENT-ONLY: this sweep changes no rule and no weight; a retune is a separate work item.
