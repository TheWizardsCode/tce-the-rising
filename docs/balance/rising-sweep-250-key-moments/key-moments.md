# Key-moments 1–2 strength-range balance sweep

Generated 2026-12-07T04:40:20.112Z from base commit `88b110c8` by `scripts/rising-moments-sweep.ts`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Mechanic measured: **progressiveFaceOff** (build-resolved)
- Player policy: **strategic** (the reference opponent)
- Baseline arm: figure-only decks; reference player without moments (re-run on the same seeds and tree as the baseline-drift mitigation)
- Moments arm: composed figure+moment decks both sides; shipped adversary moment rung + gated reference player moment rung (win-first)
- Strength range: **1-2**; per-figure cap: **1**
- Moments decks: **12** player cards + **12** adversary cards
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff npx vite-node --script scripts/rising-moments-sweep.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --retire-advantage-threshold 0 --write docs/balance/rising-sweep-250-key-moments`
- Retire-advantage gate: **pinned** (`retireAdvantageThreshold: 0`) — the reproduction pin for the committed pre-gate payload

The baseline arm is re-run on the same seeds and tree as the moments arm, so the before/after comparison is like-for-like on this tree (the item's baseline-drift mitigation); it is not the historical committed clock-era baseline, whose mechanic has since changed.

## 1. Tie / mutual-destruction interaction

| Measure | Baseline | Moments |
|---|---|---|
| Face-offs resolved | 6836 | 8127 |
| Tie (mutual destruction) face-offs | 1775 | 2004 |
| Tie rate | 26.0% | 24.7% |
| Mean player total | 2.8392 | 2.5921 |
| Mean adversary total | 2.3531 | 2.1817 |
| Mean |total margin| | 1.5236 | 1.3221 |
| Tie-rate delta | — | -1.31 pp |

Margin histogram — how often a face-off lands on an exact tie (bucket 0) or one / two / three-plus points apart. A `+N` cluster on equal values shows up as a fatter zero bucket in the moments arm.

| |margin| bucket | Baseline | Moments |
|---|---|---|
| 0 (exact tie) | 1775 | 2004 |
| 1 | 2830 | 3488 |
| 2 | 1220 | 1625 |
| 3+ | 1011 | 1010 |

## 2. Attrition and attenuation interaction

A won face-off pays attrition damage equal to the losing stack's summed base strength, and the loser absorbs loser attenuation up to the winning stack's summed base strength — both read the moment-inclusive base strength.

| Measure | Baseline | Moments |
|---|---|---|
| Genuine wins | 5061 | 6123 |
| Mean attrition damage (losing base strength) | 1.6949 | 1.6031 |
| Mean attenuation budget (winning base strength) | 3.1938 | 2.991 |
| Cards removed (face-off aftermath) | 11511 | 12736 |
| Mean removals per face-off | 1.6839 | 1.5671 |
| Removals — player figures | 5914 | 6271 |
| Removals — adversary figures | 5241 | 6143 |
| Mean attrition-damage delta | — | -0.0918 |
| Mean attenuation-budget delta | — | -0.2028 |

## 3. VP inflation and removal rate for `−N` reductions

| Measure | Baseline | Moments |
|---|---|---|
| `−N` reduction plays (both sides) | 0 | 34 |
| `−N` reductions that removed a figure | 0 | 17 |
| `−N` removal rate | 0.0% | 50.0% |
| Adversary figures reduced by a player `−N` and later lost | 0 | 2 |
| Avg VP conceded — reduced adversary figure | 0 | 1.5 |
| Avg VP conceded — unreduced adversary figure | 1.5017 | 1.4833 |

A `−N` reduction lowers the VP an adversary figure concedes when it later loses (it fights, and scores its loss, at the reduced base strength), and a reduction that reaches zero removes the figure from the board without a face-off.

## 4. Adversary fairness under the moment-aware judgement

| Measure | Baseline | Moments |
|---|---|---|
| Player win rate | 53.6% | 85.6% |
| Adversary win rate | 46.4% | 14.4% |
| Match-level ties | 19 | 9 |
| Average player VP | 15.636 | 20.98 |
| Average adversary VP | 14.008 | 12.996 |
| VP spread (player − adversary) | 1.628 | 7.984 |
| Player win-rate delta | — | +32.00 pp |
| Adversary win-rate delta | — | -32.00 pp |

- Adversary moment plays: **190** across the batch
- Player moment plays: **322** across the batch
- Moments of each polarity: single-person 438, two-person 74
- Moment targets (both sides): spirit-side figures 320, adversary-side figures 192

### Adversary moment use — the policy's own play counts and targets

Each side's moments are recorded separately, so the counts below are what the **adversary's** own policy chose — not a both-sides aggregate.

| Measure | Adversary | Reference player |
|---|---|---|
| Moment plays | 190 | 322 |
| — targeting spirit-side figures | 16 | 304 |
| — targeting adversary-side figures | 174 | 18 |
| Single-person plays | 167 | 271 |
| Two-person plays | 23 | 51 |
| Distinct target figures | 14 | 14 |
| Distinct moment cards played | 12 | 12 |

- Adversary target figures (most-played first): `king-john` ×38, `robert-devereux-essex` ×36, `william-iii` ×26, `oliver-cromwell` ×17, `father-john-murphy` ×15, `lord-clanricarde` ×15, `charles-blount-mountjoy` ×11, `sir-robert-peel` ×9, `arthur-balfour` ×7, `charles-trevelyan` ×5, `gerard-lake` ×4, `edward-carson` ×3, … and 2 more
- Adversary moment cards played: `moment-king-john-1210` ×38, `moment-essex-campaign` ×36, `moment-william-boyne` ×26, `moment-lake-vinegar-hill` ×19, `moment-cromwell-drogheda` ×17, `moment-clanricarde-estates` ×15, `moment-mountjoy-kinsale` ×11, `moment-peel-emancipation` ×9, `moment-balfour-congested-districts` ×7, `moment-trevelyan-relief` ×5, `moment-murphy-lockout` ×4, `moment-carson-covenant` ×3
- Reference-player target figures (most-played first): `grace-omalley` ×61, `hugh-oneill` ×48, `wolfe-tone` ×42, `owen-roe-oneill` ×37, `richard-de-clare-strongbow` ×35, `ruaidri-ua-conchobair` ×23, `daniel-oconnell` ×14, `henry-ii` ×13, `jonathan-swift` ×12, `rory-odonnell` ×11, `charles-stewart-parnell` ×10, `patrick-pearse` ×7, … and 2 more
- Reference-player moment cards played: `moment-grace-omalley-greenwich` ×61, `moment-oneill-yellow-ford` ×48, `moment-tone-united-irishmen` ×42, `moment-owen-roe-benburb` ×37, `moment-ruaidri-submission` ×36, `moment-strongbow-waterford` ×35, `moment-parnell-kilmainham` ×15, `moment-oconnell-emancipation` ×14, `moment-swift-drapiers-letters` ×12, `moment-rory-odonnell-flight-of-earls` ×11, `moment-pearse-proclamation` ×7, `moment-devoy-catalpa` ×4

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
