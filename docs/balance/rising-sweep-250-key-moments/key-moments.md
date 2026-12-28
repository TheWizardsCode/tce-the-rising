# Key-moments 1–2 strength-range balance sweep

Generated 2026-12-28T21:39:20.036Z from base commit `62a63eb3` by `scripts/rising-moments-sweep.ts`.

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
| Face-offs resolved | 7748 | 8335 |
| Tie (mutual destruction) face-offs | 1868 | 1876 |
| Tie rate | 24.1% | 22.5% |
| Mean player total | 2.9486 | 2.8517 |
| Mean adversary total | 2.3467 | 2.2335 |
| Mean |total margin| | 1.6427 | 1.5411 |
| Tie-rate delta | — | -1.60 pp |

Margin histogram — how often a face-off lands on an exact tie (bucket 0) or one / two / three-plus points apart. A `+N` cluster on equal values shows up as a fatter zero bucket in the moments arm.

| |margin| bucket | Baseline | Moments |
|---|---|---|
| 0 (exact tie) | 1868 | 1876 |
| 1 | 3183 | 3416 |
| 2 | 1420 | 1654 |
| 3+ | 1277 | 1389 |

## 2. Attrition and attenuation interaction

A won face-off pays attrition damage equal to the losing stack's summed base strength, and the loser absorbs loser attenuation up to the winning stack's summed base strength — both read the moment-inclusive base strength.

| Measure | Baseline | Moments |
|---|---|---|
| Genuine wins | 5880 | 6459 |
| Mean attrition damage (losing base strength) | 1.7037 | 1.6617 |
| Mean attenuation budget (winning base strength) | 3.2451 | 3.2544 |
| Cards removed (face-off aftermath) | 12976 | 12971 |
| Mean removals per face-off | 1.6748 | 1.5562 |
| Removals — player figures | 6624 | 6297 |
| Removals — adversary figures | 5947 | 6335 |
| Mean attrition-damage delta | — | -0.042 |
| Mean attenuation-budget delta | — | +0.0093 |

## 3. VP inflation and removal rate for `−N` reductions

| Measure | Baseline | Moments |
|---|---|---|
| `−N` reduction plays (both sides) | 0 | 0 |
| `−N` reductions that removed a figure | 0 | 0 |
| `−N` removal rate | 0.0% | 0.0% |
| Adversary figures reduced by a player `−N` and later lost | 0 | 0 |
| Avg VP conceded — reduced adversary figure | 0 | 0 |
| Avg VP conceded — unreduced adversary figure | 1.4569 | 1.5405 |

A `−N` reduction lowers the VP an adversary figure concedes when it later loses (it fights, and scores its loss, at the reduced base strength), and a reduction that reaches zero removes the figure from the board without a face-off.

## 4. Adversary fairness under the moment-aware judgement

| Measure | Baseline | Moments |
|---|---|---|
| Player win rate | 55.2% | 84.8% |
| Adversary win rate | 44.8% | 15.2% |
| Match-level ties | 15 | 8 |
| Average player VP | 17.844 | 23.724 |
| Average adversary VP | 16.392 | 13.852 |
| VP spread (player − adversary) | 1.452 | 9.872 |
| Player win-rate delta | — | +29.60 pp |
| Adversary win-rate delta | — | -29.60 pp |

- Adversary moment plays: **264** across the batch
- Player moment plays: **577** across the batch
- Moments of each polarity: single-person 767, two-person 74
- Moment targets (both sides): spirit-side figures 577, adversary-side figures 264

### Adversary moment use — the policy's own play counts and targets

Each side's moments are recorded separately, so the counts below are what the **adversary's** own policy chose — not a both-sides aggregate.

| Measure | Adversary | Reference player |
|---|---|---|
| Moment plays | 264 | 577 |
| — targeting spirit-side figures | 0 | 577 |
| — targeting adversary-side figures | 264 | 0 |
| Single-person plays | 249 | 518 |
| Two-person plays | 15 | 59 |
| Distinct target figures | 15 | 45 |
| Distinct moment cards played | 12 | 12 |

- Adversary target figures (most-played first): `moment-cromwell-drogheda` ×49, `moment-mountjoy-kinsale` ×45, `king-john` ×30, `william-iii` ×27, `moment-carson-covenant` ×24, `robert-devereux-essex` ×24, `oliver-cromwell` ×19, `moment-murphy-lockout` ×10, `arthur-balfour` ×9, `lord-clanricarde` ×7, `charles-trevelyan` ×6, `gerard-lake` ×5, … and 3 more
- Adversary moment cards played: `moment-cromwell-drogheda` ×68, `moment-mountjoy-kinsale` ×48, `moment-king-john-1210` ×30, `moment-william-boyne` ×27, `moment-carson-covenant` ×26, `moment-essex-campaign` ×24, `moment-murphy-lockout` ×10, `moment-balfour-congested-districts` ×9, `moment-clanricarde-estates` ×7, `moment-trevelyan-relief` ×6, `moment-lake-vinegar-hill` ×5, `moment-peel-emancipation` ×4
- Reference-player target figures (most-played first): `diarmait-mac-murchada` ×48, `richard-de-clare-strongbow` ×48, `grace-omalley` ×42, `hugh-oneill` ×40, `hugh-roe-odonnell` ×40, `john-de-courcy` ×34, `owen-roe-oneill` ×28, `felim-oneill-kinard` ×24, `turlough-ocarolan` ×24, `asenath-nicholson` ×20, `rory-odonnell` ×17, `aoife-mac-murrough` ×16, … and 33 more
- Reference-player moment cards played: `moment-strongbow-waterford` ×111, `moment-oneill-yellow-ford` ×103, `moment-tone-united-irishmen` ×63, `moment-grace-omalley-greenwich` ×57, `moment-owen-roe-benburb` ×47, `moment-swift-drapiers-letters` ×43, `moment-ruaidri-submission` ×42, `moment-oconnell-emancipation` ×36, `moment-devoy-catalpa` ×31, `moment-rory-odonnell-flight-of-earls` ×22, `moment-parnell-kilmainham` ×17, `moment-pearse-proclamation` ×5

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
