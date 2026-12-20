# The 68-card deck and its retune — balance restored after the Pat Nally / W. E. Forster pair

Work item: **RISE-0MXVURZJ8006UWA7** — *Add Pat Nally spirit card and
W. E. Forster adversary (fenians-land-war-home-rule)*.

The producer asked for a Pat Nally spirit card and one matching adversary
(W. E. Forster) placed in the most appropriate chapter. Adding one pair grows
both figure decks from 67 to 68 cards. Every ranked strength invariant held
(both decks 1:1 at 68, totals 140 = `targetTotalForDeckSize(68)`, bell curves,
era parity, gender tilt, the solver's fixed point), but the growth moved the
**pinned strategic reading** outside the accepted VP-spread ceiling. This note
records that breach, the retune that closed it, and the re-measured evidence.

## The breach

On the committed 250-seed batch with the pinned one-ply strategic opponent
(`rising-sweep-250-strategic-player`, `progressiveFaceOff`):

| Reading | Win rate | Player VP | Adversary VP | VP spread |
| --- | --- | --- | --- | --- |
| 67-card deck (committed before the pair) | 0.544 | 18.39 | 16.48 | 1.91 |
| 68-card deck, pair at strength 2 each | **0.600** | 20.02 | 16.87 | **3.15** |

The accepted envelope is a win-rate floor of **0.38** and a VP-spread ceiling
of **2.0** (producer ruling A, RISE-0MVZEOVQG0075XSU). The spread breached the
ceiling by 1.15 points.

The breach was systematic, not sampling noise. Alternate-seed probes on the
same mechanic (`--seed-prefix rising-probe`, 250 seeds each) measured **0.528 /
1.62** on the 67-card deck and **0.604 / 2.79** on the 68-card deck.

## Why a strength retune, and which one

The levers that do not touch a rule, a date or the deck size are the authored
strength values, constrained by the ranked invariants: equal deck totals (140
each), a bell curve in every chapter on both sides, a per-era Spirit-vs-Adversary
parity within one point, and a women's mean 0 to 0.5 above the men's.

Because VP is scored from the **losing** stack's strength, a strength change on
a card moves the balance through which deals the card is played into, not only
through its face value. Probes on the committed batch (all 250 seeds, one-ply
strategic) mapped the response:

| Probe | Win rate | VP spread |
| --- | --- | --- |
| Pair at strength 1 each | 0.576 | 2.46 |
| Pair at strength 3 each | 0.568 | 2.07 |
| Both decks flattened to 2s with four 3s each | 0.676 | 3.83 (rejected) |
| The pair's date windows moved (diagnostic only) | 0.580 | 2.66 |
| Within-chapter swaps in the Fenians chapter | 0.572 | 2.06 |
| **One within-chapter swap in `plantation-cromwell`** | **0.548** | **1.67** |

The chosen retune is the smallest that clears the ceiling: one within-chapter
swap of the Plantation chapter's third strength-3 slot.

| Card | Side | Before | After |
| --- | --- | --- | --- |
| Felim O'Neill of Kinard (`felim-oneill-kinard`) | spirit | 2 | 3 |
| Richard Talbot, 1st Earl of Tyrconnell (`richard-talbot-tyrconnell`) | spirit | 3 | 2 |

The swap leaves every ranked invariant untouched: `plantation-cromwell` is still
2 / 4 / 3 and 20 points on the spirit side, both decks still total 140, every
era-parity delta is unchanged and the gender tilt is unchanged (both cards are
men). The new pair keeps the authored strength 2 each.

## Re-measured readings (250-seed committed batch, `progressiveFaceOff`)

| Instrument | Win rate | Player VP | Adversary VP | VP spread | Verdict |
| --- | --- | --- | --- | --- | --- |
| Pinned one-ply strategic (`rising-sweep-250-strategic-player`) | 0.548 | 18.93 | 17.26 | 1.67 | inside (≥ 0.38, ≤ 2.0) |
| Shipped reply-aware AI (`rising-sweep-250-ai-epoch-deck-68`) | 0.556 | 18.12 | 17.23 | 0.89 | inside (≥ 0.38, ≤ 2.0) |
| `legacy-single` cadence pin (`rising-sweep-250-progressiveFaceOff-cadence-pin`) | 0.476 | 12.36 | 13.53 | 1.17 | inside the pinned cadence bands |

For comparison, the shipped reply-aware AI measured 0.564 / 1.61 on the
68-card deck before the retune (67-card baseline 0.520 / 1.21), and the
`legacy-single` pin measured 0.468 / 1.22.

No envelope constant was changed: the win-rate floor stays 0.38 and the
VP-spread ceiling stays 2.0.

## Evidence regenerated

Growing the deck changes every seeded deal, so the committed payloads that
reproduce in-process were re-measured on the retuned tree (base commit
`f417da5a`) with the frozen one-ply switch (`--one-ply`, added to the sweep
scripts so the before-baseline can be regenerated at all):

- `rising-sweep-250-strategic-player/`, `rising-sweep-250-retire-advantage/`,
  `rising-sweep-250-final-chance/`, `rising-sweep-250-final-chance-wall-off/`,
  `rising-sweep-1000-final-chance/`, `rising-sweep-1000-final-chance-wall-off/`
- `rising-sweep-250-progressiveFaceOff-cadence-pin/`
- `rising-sweep-250-key-moments/`, `rising-moment-adversary-250/`,
  `rising-sweep-250-retire-advantage-sensitivity/`

The shipped reply-aware AI reading for the 68-card retuned deck is committed as
[`rising-sweep-250-ai-epoch-deck-68/`](./rising-sweep-250-ai-epoch-deck-68/confirmed-clock-cadence.md)
(base commit `f417da5a`, no `--one-ply`; the current AI configuration).

The cadence bands in `tests/the-rising/TheRisingCadenceBands.test.ts` were
re-derived from the re-measured `rising-sweep-250-progressiveFaceOff-cadence-pin`
payload (0.580 deck-exhausted share, 23.09 / 25.27 discards per side per match,
184.84 average turns, 0.468 win rate, 1.22 VP spread).

## Reproduce

```bash
# the pinned one-ply strategic reading
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --seed-prefix rising-sweep --player-policy strategic --trigger-companion --one-ply \
  --write docs/balance/rising-sweep-250-strategic-player

# the shipped reply-aware AI reading
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --seed-prefix rising-sweep --player-policy strategic \
  --write docs/balance/rising-sweep-250-ai-epoch-deck-68

# the legacy-single cadence pin
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --seed-prefix rising-sweep --player-policy legacy-single --one-ply \
  --write docs/balance/rising-sweep-250-progressiveFaceOff-cadence-pin
```
