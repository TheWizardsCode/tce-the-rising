# Strategic-player weight sensitivity sweep

Generated 2026-11-12T20:45:28.028Z from base commit `2b3320c` by `scripts/rising-cadence-report.ts`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Mechanic measured: **progressiveFaceOff** (build-resolved by `VITE_RISING_PROGRESSION_MECHANIC`)
- Player policy: **strategic** (the only policy the declared weights belong to)
- Deep-stack threshold: **2**
- Slot-0 contest weight: **3**
- Grid: **17 cells** — the declared default vector plus each of the 8 weights at x0.5 and x2 of its default, one weight at a time (declared in `scripts/rising-cadence-report.ts`)
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_ATTRITION=true VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true VITE_RISING_FACE_OFF_LOSER_ATTENUATION=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --weight-sensitivity --write docs/balance/rising-sweep-250-strategic-player-sensitivity`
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
| default (**default**) | default vector | x1 | - | 8.2% | 1.44 | 7 | 287 | 286 | 81.2% |
| vpSwingx0.5 | `vpSwing` | x0.5 | 0.5 | 8.2% | 1.43 | 7 | 287 | 286 | 80.4% |
| vpSwingx2 | `vpSwing` | x2 | 2 | 8.2% | 1.44 | 7 | 287 | 286 | 81.2% |
| denialx0.5 | `denial` | x0.5 | 0.25 | 8.0% | 1.49 | 7 | 298 | 296 | 82.4% |
| denialx2 | `denial` | x2 | 1 | 8.2% | 1.30 | 7 | 289 | 288 | 76.4% |
| ownLossx0.5 | `ownLoss` | x0.5 | 0.25 | 7.9% | 1.33 | 7 | 282 | 281 | 77.6% |
| ownLossx2 | `ownLoss` | x2 | 1 | 8.0% | 1.49 | 7 | 296 | 294 | 82.0% |
| claimx0.5 | `claim` | x0.5 | 0.5 | 8.3% | 1.44 | 7 | 292 | 291 | 80.4% |
| claimx2 | `claim` | x2 | 2 | 8.1% | 1.44 | 7 | 284 | 283 | 81.2% |
| holdx0.5 | `hold` | x0.5 | 0.125 | 8.2% | 1.44 | 7 | 287 | 286 | 81.2% |
| holdx2 | `hold` | x2 | 0.5 | 8.1% | 1.51 | 9 | 296 | 295 | 82.8% |
| supportDeltax0.5 | `supportDelta` | x0.5 | 0.25 | 8.0% | 1.47 | 7 | 289 | 288 | 80.8% |
| supportDeltax2 | `supportDelta` | x2 | 1 | 8.3% | 1.45 | 7 | 292 | 291 | 80.0% |
| tempox0.5 | `tempo` | x0.5 | 0.25 | 4.3% | 1.34 | 8 | 220 | 217 | 82.4% |
| tempox2 | `tempo` | x2 | 1 | 8.2% | 1.44 | 7 | 289 | 288 | 80.4% |
| handScarcityx0.5 | `handScarcity` | x0.5 | 0.125 | 8.2% | 1.44 | 7 | 292 | 291 | 80.8% |
| handScarcityx2 | `handScarcity` | x2 | 0.5 | 4.3% | 1.34 | 8 | 220 | 217 | 82.4% |

## Weight robustness of the stacking/trigger finding

- Verdict: **weight-robust**
- Stacking rate across the grid: 4.3%–8.3% (declared default 8.2%)
- Mean player stack depth across the grid: 1.30–1.51 (declared default 1.44)
- Contest stacks across the grid: 220–298 (declared default 287)
- Deep-contest placements across the grid: 217–296 (declared default 286)
- Existence in every cell (every cell stacks and fires): yes
- Declared parity band: a cell is at parity when its stacking rate and trigger-hit count are each at least 50.0% of the default cell's
- Cells below the parity band: — (none)
- Cells with no player stacking: — (none)
- Cells with no deep-contest placement: — (none)

The stacking/trigger finding is weight-robust under progressiveFaceOff: all 17 declared grid cells form player stacks (stacking rate 4.3%-8.3%, mean stack depth 1.30-1.51) and produce deep-contest hits (217-296), and every cell stays within the declared parity band of 50.0% of the default's figures. The declared default vector sits inside that range (stacking rate 8.2%, 286 deep-contest placements).

> **No weight is selected from this table.** Each term is varied one at a time
> around its declared default precisely so the finding can be attributed to the
> game's arithmetic rather than to a hand-picked vector; the cell with the most
> hits is not preferred, and no default weight, rule or threshold changes here
> (RISE-0MW3N3N95008SJ0O AC4).

## Traceability

- **RISE-0MW3N3N95008SJ0O** — weight sensitivity sweep of the strategic scorer (this table).
- **RISE-0MW3GUJUA000XKGB** — parent: the strategic reference player; the weights are declared, not tuned to produce hits, and are sensitivity-swept.

MEASUREMENT-ONLY: this sweep changes no rule and no weight; a retune is a separate work item.
