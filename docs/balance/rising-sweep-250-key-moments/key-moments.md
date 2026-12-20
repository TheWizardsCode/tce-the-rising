# Key-moments 1–2 strength-range balance sweep

Generated 2026-12-20T18:33:53.481Z from base commit `f417da5a` by `scripts/rising-moments-sweep.ts`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Mechanic measured: **progressiveFaceOff** (build-resolved)
- Player policy: **strategic** (the reference opponent)
- Baseline arm: figure-only decks; reference player without moments (re-run on the same seeds and tree as the baseline-drift mitigation)
- Moments arm: composed figure+moment decks both sides; shipped adversary moment rung + gated reference player moment rung (win-first)
- Strength range: **1-2**; per-figure cap: **1**
- Moments decks: **12** player cards + **12** adversary cards
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff npx vite-node --script scripts/rising-moments-sweep.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --retire-advantage-threshold 0 --one-ply --write docs/balance/rising-sweep-250-key-moments`
- Retire-advantage gate: **pinned** (`retireAdvantageThreshold: 0`) — the reproduction pin for the committed pre-gate payload

The baseline arm is re-run on the same seeds and tree as the moments arm, so the before/after comparison is like-for-like on this tree (the item's baseline-drift mitigation); it is not the historical committed clock-era baseline, whose mechanic has since changed.

## 1. Tie / mutual-destruction interaction

| Measure | Baseline | Moments |
|---|---|---|
| Face-offs resolved | 8013 | 9181 |
| Tie (mutual destruction) face-offs | 1973 | 2124 |
| Tie rate | 24.6% | 23.1% |
| Mean player total | 2.9411 | 2.6228 |
| Mean adversary total | 2.3773 | 2.1849 |
| Mean |total margin| | 1.6231 | 1.3757 |
| Tie-rate delta | — | -1.49 pp |

Margin histogram — how often a face-off lands on an exact tie (bucket 0) or one / two / three-plus points apart. A `+N` cluster on equal values shows up as a fatter zero bucket in the moments arm.

| |margin| bucket | Baseline | Moments |
|---|---|---|
| 0 (exact tie) | 1973 | 2124 |
| 1 | 3235 | 4025 |
| 2 | 1503 | 1830 |
| 3+ | 1302 | 1202 |

## 2. Attrition and attenuation interaction

A won face-off pays attrition damage equal to the losing stack's summed base strength, and the loser absorbs loser attenuation up to the winning stack's summed base strength — both read the moment-inclusive base strength.

| Measure | Baseline | Moments |
|---|---|---|
| Genuine wins | 6040 | 7057 |
| Mean attrition damage (losing base strength) | 1.7247 | 1.6032 |
| Mean attenuation budget (winning base strength) | 3.2714 | 2.995 |
| Cards removed (face-off aftermath) | 13608 | 14291 |
| Mean removals per face-off | 1.6982 | 1.5566 |
| Removals — player figures | 6944 | 7051 |
| Removals — adversary figures | 6195 | 6861 |
| Mean attrition-damage delta | — | -0.1215 |
| Mean attenuation-budget delta | — | -0.2764 |

## 3. VP inflation and removal rate for `−N` reductions

| Measure | Baseline | Moments |
|---|---|---|
| `−N` reduction plays (both sides) | 0 | 62 |
| `−N` reductions that removed a figure | 0 | 27 |
| `−N` removal rate | 0.0% | 43.5% |
| Adversary figures reduced by a player `−N` and later lost | 0 | 4 |
| Avg VP conceded — reduced adversary figure | 0 | 1.25 |
| Avg VP conceded — unreduced adversary figure | 1.4827 | 1.4576 |

A `−N` reduction lowers the VP an adversary figure concedes when it later loses (it fights, and scores its loss, at the reduced base strength), and a reduction that reaches zero removes the figure from the board without a face-off.

## 4. Adversary fairness under the moment-aware judgement

| Measure | Baseline | Moments |
|---|---|---|
| Player win rate | 54.0% | 82.8% |
| Adversary win rate | 46.0% | 17.2% |
| Match-level ties | 12 | 7 |
| Average player VP | 18.504 | 23.452 |
| Average adversary VP | 16.988 | 15.22 |
| VP spread (player − adversary) | 1.516 | 8.232 |
| Player win-rate delta | — | +28.80 pp |
| Adversary win-rate delta | — | -28.80 pp |

- Adversary moment plays: **235** across the batch
- Player moment plays: **337** across the batch
- Moments of each polarity: single-person 475, two-person 97
- Moment targets (both sides): spirit-side figures 333, adversary-side figures 239

### Adversary moment use — the policy's own play counts and targets

Each side's moments are recorded separately, so the counts below are what the **adversary's** own policy chose — not a both-sides aggregate.

| Measure | Adversary | Reference player |
|---|---|---|
| Moment plays | 235 | 337 |
| — targeting spirit-side figures | 29 | 304 |
| — targeting adversary-side figures | 206 | 33 |
| Single-person plays | 192 | 283 |
| Two-person plays | 43 | 54 |
| Distinct target figures | 14 | 14 |
| Distinct moment cards played | 12 | 12 |

- Adversary target figures (most-played first): `william-iii` ×34, `oliver-cromwell` ×32, `king-john` ×31, `father-john-murphy` ×28, `robert-devereux-essex` ×28, `lord-clanricarde` ×17, `arthur-balfour` ×13, `charles-trevelyan` ×11, `sir-robert-peel` ×11, `william-martin-murphy` ×10, `edward-carson` ×8, `charles-blount-mountjoy` ×7, … and 2 more
- Adversary moment cards played: `moment-william-boyne` ×34, `moment-cromwell-drogheda` ×32, `moment-lake-vinegar-hill` ×32, `moment-king-john-1210` ×31, `moment-essex-campaign` ×28, `moment-clanricarde-estates` ×17, `moment-balfour-congested-districts` ×13, `moment-murphy-lockout` ×11, `moment-peel-emancipation` ×11, `moment-trevelyan-relief` ×11, `moment-carson-covenant` ×8, `moment-mountjoy-kinsale` ×7
- Reference-player target figures (most-played first): `grace-omalley` ×57, `hugh-oneill` ×55, `richard-de-clare-strongbow` ×47, `owen-roe-oneill` ×35, `wolfe-tone` ×32, `henry-ii` ×22, `rory-odonnell` ×21, `ruaidri-ua-conchobair` ×12, `daniel-oconnell` ×11, `william-ewart-gladstone` ×11, `charles-stewart-parnell` ×9, `jonathan-swift` ×9, … and 2 more
- Reference-player moment cards played: `moment-grace-omalley-greenwich` ×57, `moment-oneill-yellow-ford` ×55, `moment-strongbow-waterford` ×47, `moment-owen-roe-benburb` ×35, `moment-ruaidri-submission` ×34, `moment-tone-united-irishmen` ×32, `moment-rory-odonnell-flight-of-earls` ×21, `moment-parnell-kilmainham` ×20, `moment-oconnell-emancipation` ×11, `moment-swift-drapiers-letters` ×9, `moment-devoy-catalpa` ×8, `moment-pearse-proclamation` ×8

The target split shows **where** each side spent its moments: a single-person card buffs the player's own side, while a two-person card played on the opponent's figure carries the `−N` reduction (the adversary's mirrored polarity works the same way in reverse). A win-rate shift that comes with this moment play is the policy distortion the design warns about.

## Dead-ends and legality

| Measure | Baseline | Moments |
|---|---|---|
| Stuck outcomes | 0 | 0 |
| Turn-cap outcomes | 0 | 0 |
| Matches with a masked stall | 0 | 0 |
| Seeds with illegal transitions | 0 | 0 |

## Decision

_To be recorded on the work item._

MEASUREMENT-ONLY: this report changes no rule. Any recommended follow-up (tie mitigation, value tweak, cap enforcement) is a separate work item.
