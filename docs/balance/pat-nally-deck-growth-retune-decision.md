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
through its face value. Within-chapter swaps keep every invariant intact (the
chapter's shape, points, totals, parity and the gender tilt are unchanged), so
the search was a set of swap probes on the committed batch. Candidates were
measured on the pinned one-ply 250-seed batch, then the survivors on the
1,000-seed batch and the other two instruments:

| Candidate | Cards changed | 250-seed win / spread | 1,000-seed win / spread | Shipped AI win / spread |
| --- | --- | --- | --- | --- |
| The pair alone (no retune) | 0 | 0.600 / 3.15 | — | 0.564 / 1.61 |
| Pair at strength 1 each | 2 | 0.576 / 2.46 | — | — |
| Both decks flattened to 2s with four 3s each | 58 | 0.676 / 3.83 | — | — |
| Pair's date windows moved (diagnostic only) | 2 | 0.580 / 2.66 | — | — |
| Fenians swaps only (Nally/Parnell, Forster/Balfour) | 4 | 0.572 / 2.06 | — | — |
| Plantation swap only (O'Neill/Tyrconnell) | 2 | 0.548 / 1.67 | 0.590 / 2.44 (breach) | 0.556 / 0.89 |
| Fenians swaps + Plantation swap | 6 | 0.552 / 1.56 | 0.576 / 1.98 | 0.532 / 0.85 |
| Fenians swaps + Plantation swap + Norman swap | 8 | 0.564 / 1.47 | 0.573 / 1.89 | 0.560 / 2.03 (breach) |
| **Nally/Parnell and O'Neill/Tyrconnell swaps** | **4** | **0.564 / 1.37** | **0.570 / 1.97** | **0.548 / 1.03** |

The chosen retune is the smallest that keeps every instrument inside the
envelope, including the 1,000-seed batch:

| Card | Side | Before | After |
| --- | --- | --- | --- |
| Pat Nally (`pat-nally`) | spirit | 2 | 3 |
| Charles Stewart Parnell (`charles-stewart-parnell`) | spirit | 3 | 2 |
| Felim O'Neill of Kinard (`felim-oneill-kinard`) | spirit | 2 | 3 |
| Richard Talbot, 1st Earl of Tyrconnell (`richard-talbot-tyrconnell`) | spirit | 3 | 2 |

Both changes are within-chapter swaps. `fenians-land-war-home-rule` stays
2 / 6 / 3 and 23 points on the spirit side; `plantation-cromwell` stays 2 / 4 / 3
and 20 points; both decks still total 140; every era-parity delta and the
gender tilt are unchanged. W. E. Forster keeps the authored strength 2.

## Re-measured readings (committed batch, `progressiveFaceOff`)

| Instrument | Seeds | Win rate | Player VP | Adversary VP | VP spread | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| Pinned one-ply strategic (`rising-sweep-250-strategic-player`) | 250 | 0.528 | 17.70 | 16.82 | 0.88 | inside (≥ 0.38, ≤ 2.0) |
| Pinned one-ply strategic, final-chance arm | 1,000 | 0.544 | 17.85 | 16.57 | 1.28 | inside (≥ 0.38, ≤ 2.0) |
| Shipped reply-aware AI (`rising-sweep-250-ai-epoch-deck-68`) | 250 | 0.548 | 18.14 | 17.11 | 1.03 | inside (≥ 0.38, ≤ 2.0) |
| `legacy-single` cadence pin (`rising-sweep-250-progressiveFaceOff-cadence-pin`) | 250 | 0.472 | 12.10 | 13.35 | 1.25 | inside the pinned cadence bands |

For comparison, the shipped reply-aware AI measured 0.564 / 1.61 on the
68-card deck before the retune (67-card baseline 0.520 / 1.21), and the
`legacy-single` pin measured 0.468 / 1.22.

The pinned one-ply strategic rows above were re-measured for the widened
contested gate (RISE-0MY7JYPLR007U5Y6, clean base commit `2e0bb1e4`); at retune
time the same payloads read 0.564 / 1.37 (250 seeds) and 0.570 / 1.97 (1,000
seeds). The candidate table above stays the retune-time record; the gate's
before/after is in
[`contested-slot-gate-widened-cadence-decision.md`](./contested-slot-gate-widened-cadence-decision.md).

No envelope constant was changed: the win-rate floor stays 0.38 and the
VP-spread ceiling stays 2.0.

## Evidence regenerated

Growing the deck changes every seeded deal, so the committed payloads that
reproduce in-process were re-measured on the retuned tree (base commit
`f0f1966b`) with the frozen one-ply switch (`--one-ply`, added to the sweep
scripts so the before-baseline can be regenerated at all):

- `rising-sweep-250-strategic-player/`, `rising-sweep-250-retire-advantage/`,
  `rising-sweep-250-final-chance/`, `rising-sweep-250-final-chance-wall-off/`,
  `rising-sweep-1000-final-chance/`, `rising-sweep-1000-final-chance-wall-off/`
- `rising-sweep-250-progressiveFaceOff-cadence-pin/`
- `rising-sweep-250-key-moments/`, `rising-moment-adversary-250/`,
  `rising-sweep-250-retire-advantage-sensitivity/`

The shipped reply-aware AI reading for the retuned 68-card deck is committed as
[`rising-sweep-250-ai-epoch-deck-68/`](./rising-sweep-250-ai-epoch-deck-68/confirmed-clock-cadence.md)
(base commit `f0f1966b`, no `--one-ply`; the current AI configuration).

The cadence bands in `tests/the-rising/TheRisingCadenceBands.test.ts` were
re-derived from the re-measured `rising-sweep-250-progressiveFaceOff-cadence-pin`
payload (see the payload for the exact figures quoted in the band comments).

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
