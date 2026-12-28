# Key-moments 1–2 strength-range balance sweep

Generated 2026-12-28T14:44:48.218Z from base commit `63ad959e` by `scripts/rising-moments-sweep.ts`.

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
| Face-offs resolved | 7748 | 8624 |
| Tie (mutual destruction) face-offs | 1868 | 1851 |
| Tie rate | 24.1% | 21.5% |
| Mean player total | 2.9486 | 2.9365 |
| Mean adversary total | 2.3467 | 2.2668 |
| Mean |total margin| | 1.6427 | 1.5994 |
| Tie-rate delta | — | -2.65 pp |

Margin histogram — how often a face-off lands on an exact tie (bucket 0) or one / two / three-plus points apart. A `+N` cluster on equal values shows up as a fatter zero bucket in the moments arm.

| |margin| bucket | Baseline | Moments |
|---|---|---|
| 0 (exact tie) | 1868 | 1851 |
| 1 | 3183 | 3498 |
| 2 | 1420 | 1720 |
| 3+ | 1277 | 1555 |

## 2. Attrition and attenuation interaction

A won face-off pays attrition damage equal to the losing stack's summed base strength, and the loser absorbs loser attenuation up to the winning stack's summed base strength — both read the moment-inclusive base strength.

| Measure | Baseline | Moments |
|---|---|---|
| Genuine wins | 5880 | 6773 |
| Mean attrition damage (losing base strength) | 1.7037 | 1.6925 |
| Mean attenuation budget (winning base strength) | 3.2451 | 3.3477 |
| Cards removed (face-off aftermath) | 12976 | 13282 |
| Mean removals per face-off | 1.6748 | 1.5401 |
| Removals — player figures | 6624 | 6351 |
| Removals — adversary figures | 5947 | 6553 |
| Mean attrition-damage delta | — | -0.0112 |
| Mean attenuation-budget delta | — | +0.1026 |

## 3. VP inflation and removal rate for `−N` reductions

| Measure | Baseline | Moments |
|---|---|---|
| `−N` reduction plays (both sides) | 0 | 0 |
| `−N` reductions that removed a figure | 0 | 0 |
| `−N` removal rate | 0.0% | 0.0% |
| Adversary figures reduced by a player `−N` and later lost | 0 | 0 |
| Avg VP conceded — reduced adversary figure | 0 | 0 |
| Avg VP conceded — unreduced adversary figure | 1.4569 | 1.5976 |

A `−N` reduction lowers the VP an adversary figure concedes when it later loses (it fights, and scores its loss, at the reduced base strength), and a reduction that reaches zero removes the figure from the board without a face-off.

## 4. Adversary fairness under the moment-aware judgement

| Measure | Baseline | Moments |
|---|---|---|
| Player win rate | 55.2% | 85.2% |
| Adversary win rate | 44.8% | 14.8% |
| Match-level ties | 15 | 8 |
| Average player VP | 17.844 | 26.22 |
| Average adversary VP | 16.392 | 14.276 |
| VP spread (player − adversary) | 1.452 | 11.944 |
| Player win-rate delta | — | +30.00 pp |
| Adversary win-rate delta | — | -30.00 pp |

- Adversary moment plays: **147** across the batch
- Player moment plays: **443** across the batch
- Moments of each polarity: single-person 551, two-person 39
- Moment targets (both sides): spirit-side figures 443, adversary-side figures 147

### Adversary moment use — the policy's own play counts and targets

Each side's moments are recorded separately, so the counts below are what the **adversary's** own policy chose — not a both-sides aggregate.

| Measure | Adversary | Reference player |
|---|---|---|
| Moment plays | 147 | 443 |
| — targeting spirit-side figures | 0 | 443 |
| — targeting adversary-side figures | 147 | 0 |
| Single-person plays | 138 | 413 |
| Two-person plays | 9 | 30 |
| Distinct target figures | 11 | 41 |
| Distinct moment cards played | 11 | 12 |

- Adversary target figures (most-played first): `king-john` ×27, `robert-devereux-essex` ×25, `william-iii` ×25, `oliver-cromwell` ×21, `gerard-lake` ×9, `sir-robert-peel` ×9, `charles-trevelyan` ×8, `lord-clanricarde` ×8, `arthur-balfour` ×6, `edward-carson` ×6, `charles-blount-mountjoy` ×3
- Adversary moment cards played: `moment-king-john-1210` ×27, `moment-essex-campaign` ×25, `moment-william-boyne` ×25, `moment-cromwell-drogheda` ×21, `moment-lake-vinegar-hill` ×9, `moment-peel-emancipation` ×9, `moment-clanricarde-estates` ×8, `moment-trevelyan-relief` ×8, `moment-balfour-congested-districts` ×6, `moment-carson-covenant` ×6, `moment-mountjoy-kinsale` ×3
- Reference-player target figures (most-played first): `grace-omalley` ×40, `hugh-roe-odonnell` ×40, `diarmait-mac-murchada` ×38, `richard-de-clare-strongbow` ×37, `john-de-courcy` ×34, `hugh-oneill` ×32, `owen-roe-oneill` ×19, `aoife-mac-murrough` ×17, `felim-oneill-kinard` ×15, `rory-odonnell` ×15, `fiach-mchugh-obyrne` ×14, `turlough-ocarolan` ×13, … and 29 more
- Reference-player moment cards played: `moment-strongbow-waterford` ×104, `moment-oneill-yellow-ford` ×99, `moment-grace-omalley-greenwich` ×48, `moment-tone-united-irishmen` ×42, `moment-owen-roe-benburb` ×35, `moment-swift-drapiers-letters` ×28, `moment-devoy-catalpa` ×27, `moment-ruaidri-submission` ×27, `moment-rory-odonnell-flight-of-earls` ×14, `moment-oconnell-emancipation` ×12, `moment-pearse-proclamation` ×4, `moment-parnell-kilmainham` ×3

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
