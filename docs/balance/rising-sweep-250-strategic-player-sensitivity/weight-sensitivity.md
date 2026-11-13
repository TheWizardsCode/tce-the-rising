# Strategic-player weight sensitivity sweep

Generated 2026-11-12T22:21:51.836Z from base commit `unknown` by `scripts/rising-cadence-report.ts`.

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
| default (**default**) | default vector | x1 | - | 6.4% | 1.44 | 8 | 350 | 347 | 76.4% |
| vpSwingx0.5 | `vpSwing` | x0.5 | 0.5 | 6.4% | 1.44 | 8 | 349 | 345 | 76.4% |
| vpSwingx2 | `vpSwing` | x2 | 2 | 6.4% | 1.44 | 8 | 350 | 347 | 76.4% |
| denialx0.5 | `denial` | x0.5 | 0.25 | 6.5% | 1.54 | 9 | 355 | 351 | 80.0% |
| denialx2 | `denial` | x2 | 1 | 6.9% | 1.31 | 7 | 360 | 359 | 76.8% |
| ownLossx0.5 | `ownLoss` | x0.5 | 0.25 | 6.7% | 1.32 | 7 | 359 | 356 | 76.0% |
| ownLossx2 | `ownLoss` | x2 | 1 | 6.6% | 1.53 | 9 | 344 | 340 | 79.2% |
| claimx0.5 | `claim` | x0.5 | 0.5 | 6.5% | 1.44 | 8 | 348 | 345 | 76.4% |
| claimx2 | `claim` | x2 | 2 | 6.4% | 1.44 | 8 | 350 | 347 | 75.6% |
| holdx0.5 | `hold` | x0.5 | 0.125 | 6.4% | 1.44 | 8 | 350 | 347 | 76.4% |
| holdx2 | `hold` | x2 | 0.5 | 6.5% | 1.54 | 9 | 330 | 328 | 81.2% |
| supportDeltax0.5 | `supportDelta` | x0.5 | 0.25 | 6.4% | 1.49 | 8 | 333 | 331 | 80.4% |
| supportDeltax2 | `supportDelta` | x2 | 1 | 6.3% | 1.44 | 8 | 346 | 342 | 78.0% |
| tempox0.5 | `tempo` | x0.5 | 0.25 | 3.5% | 1.36 | 8 | 284 | 282 | 82.8% |
| tempox2 | `tempo` | x2 | 1 | 6.5% | 1.44 | 8 | 354 | 351 | 76.0% |
| handScarcityx0.5 | `handScarcity` | x0.5 | 0.125 | 6.5% | 1.44 | 8 | 352 | 349 | 76.0% |
| handScarcityx2 | `handScarcity` | x2 | 0.5 | 3.5% | 1.36 | 8 | 284 | 282 | 82.8% |

## Weight robustness of the stacking/trigger finding

- Verdict: **weight-robust**
- Stacking rate across the grid: 3.5%–6.9% (declared default 6.4%)
- Mean player stack depth across the grid: 1.31–1.54 (declared default 1.44)
- Contest stacks across the grid: 284–360 (declared default 350)
- Deep-contest placements across the grid: 282–359 (declared default 347)
- Existence in every cell (every cell stacks and fires): yes
- Declared parity band: a cell is at parity when its stacking rate and trigger-hit count are each at least 50.0% of the default cell's
- Cells below the parity band: — (none)
- Cells with no player stacking: — (none)
- Cells with no deep-contest placement: — (none)

The stacking/trigger finding is weight-robust under progressiveFaceOff: all 17 declared grid cells form player stacks (stacking rate 3.5%-6.9%, mean stack depth 1.31-1.54) and produce deep-contest hits (282-359), and every cell stays within the declared parity band of 50.0% of the default's figures. The declared default vector sits inside that range (stacking rate 6.4%, 347 deep-contest placements).

> **No weight is selected from this table.** Each term is varied one at a time
> around its declared default precisely so the finding can be attributed to the
> game's arithmetic rather than to a hand-picked vector; the cell with the most
> hits is not preferred, and no default weight, rule or threshold changes here
> (RISE-0MW3N3N95008SJ0O AC4).

## Traceability

- **RISE-0MW3N3N95008SJ0O** — weight sensitivity sweep of the strategic scorer (this table).
- **RISE-0MW3GUJUA000XKGB** — parent: the strategic reference player; the weights are declared, not tuned to produce hits, and are sensitivity-swept.

MEASUREMENT-ONLY: this sweep changes no rule and no weight; a retune is a separate work item.
