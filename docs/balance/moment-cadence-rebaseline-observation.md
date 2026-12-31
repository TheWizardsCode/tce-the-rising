# Moment-mechanic cadence re-baseline — observation (RISE-0MX0J5XKM009W3CA)

**Measurement only.** This note records the re-measurement of the committed
250-seed cadence-pin baseline after the moment mechanic changes of the parent
epic **RISE-0MX0HMVWT002YPMC** (*Make moments more valuable/playable*), and the
movement against the pre-change baseline. No rule, VP value or band is changed
here.

## What was measured

The committed cadence-pin batch re-driven with the recorded provenance and the
recorded reproduce command:

- Seeds **250** (`rising-sweep-0` … `rising-sweep-249`)
- Mechanic **`progressiveFaceOff`**, reference player **`legacy-single`**, frozen
  one-ply adversary — the provenance every committed cadence figure uses
- Pre-change base commit **`f0f1966b`**; this item's own re-measurement ran on
  base **`fc43b058`**; the committed payload records base **`2e0bb1e4`** (the
  widened contested-gate re-measurement, RISE-0MY7JYPLR007U5Y6, landed while
  this item was in flight and reproduced the same figures)
- Reproduce:

  ```bash
  VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy legacy-single --one-ply --write docs/balance/rising-sweep-250-progressiveFaceOff-cadence-pin
  ```

The payload
([`rising-sweep-250-progressiveFaceOff-cadence-pin/confirmed-clock-cadence.json`](./rising-sweep-250-progressiveFaceOff-cadence-pin/confirmed-clock-cadence.json))
is the report script's own output — the figures below are quoted from its JSON
twin, never hand-edited.

## Pre-change vs post-change

| Metric | Pre-change (`f0f1966b`) | Post-change (`2e0bb1e4`) |
| --- | --- | --- |
| Matches | 250 | 250 |
| Ends by immobility (`deck-exhausted`) | 142 (56.8%) | 142 (56.8%) |
| Ends by completed wall (`timeline-control`) | 108 (43.2%) | 108 (43.2%) |
| Average player turns per match | 183.42 | 183.42 |
| Discards per side per match | 24.19 / 26.28 | 24.19 / 26.28 |
| Discards (player / adversary) | 6047 / 6569 | 6047 / 6569 |
| Player win rate (ties count as wins) | 0.472 (118 wins, 34 ties) | 0.472 (118 wins, 34 ties) |
| Average VP (player / adversary) | 12.10 / 13.35 | 12.10 / 13.35 |
| Average VP spread | −1.25 | −1.25 |
| Resolved face-offs / tie rate | 8468 / 33.9% | 8468 / 33.9% |
| `masked-stall` / `stuck` / `turn-cap` / illegal transitions | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |

**Every measured figure is byte-identical** across the pre-change payload
(`f0f1966b`), this item's re-measurement (`fc43b058`) and the committed payload
(`2e0bb1e4`). Even the reproduction sub-batch (`rising-sweep-0` … `rising-sweep-2`)
reproduces unchanged, so the identity is not an artefact of the aggregate.

## Attribution — why nothing moved

The cadence-pin batch is a **figure-only** sweep: `scripts/rising-cadence-report.ts`
never composes the moments decks, so the harness leaves `composeMoments` off
(`spiritMoments: []`, `adversaryMoments: []`) and **no moment card is ever
dealt**. A slot-bound moment, its allied aura, the key-figure doubling, the
no-battle sweep and the slot-targeted adversary pricing all act only on a moment
played onto a slot, so the moment rules are inert in this batch. (The moment
slices are `RISE-0MX0J5RV4003ZQDF`, `RISE-0MX0J5T04005WR00`,
`RISE-0MX0J5U5Y001ZI8G`, `RISE-0MX0J5VB7006NJHW` and `RISE-0MX2DW63R0026YEP`.)

The moment-driven movement is recorded by the moment-aware sibling sweeps:

- [`rising-sweep-250-key-moments/`](./rising-sweep-250-key-moments/key-moments.md)
  (committed payload, base `2e0bb1e4`): the **moments arm** records a face-off
  tie rate of **22.4%** (1839 of 8208), player win rate **85.2%**, average VP
  **23.72 / 13.61** and **264 adversary / 564 player** moment plays; its
  figure-only **baseline arm** records 24.9% tie rate, 50.4% player win rate and
  VP 17.03 / 16.23. The post-moment slice's own re-measurement (base
  `62a63eb3`, before the widened contested gate) recorded the same direction:
  tie rate **23.5% → 22.5%**, player win rate **86.4% → 84.8%**, average VP
  **23.36 / 14.77 → 23.72 / 13.85**, moment plays **221 / 331 → 264 / 577**.
  (The payload was re-measured again for the widened contested gate —
  RISE-0MY7JYPLR007U5Y6 — which is why the committed numbers differ from the
  post-moment slice's.)
- [`rising-moment-adversary-250/`](./rising-moment-adversary-250/moment-adversary.md)
  (baseline `f0f1966b` → `60ecd47f`): moment-rung fires **96 (75 seeds) → 139
  (106 seeds)**, player win rate **88.8% → 88.4%**, average VP spread
  **10.15 → 9.47**.

## Verdict — no band moved, no band widened

The re-measured figures sit exactly where the pinned bands
(`ACCEPTED_CADENCE_TARGETS` in
[`tests/the-rising/TheRisingCadenceBands.test.ts`](../../tests/the-rising/TheRisingCadenceBands.test.ts))
already place them, so **no band moved and no band was widened or narrowed**, and
nothing was hand-edited to accommodate the moment change. AC3's trigger — a band
moving materially — did not fire, so **no follow-up balance item** is raised.

Recorded coverage gap: the pinned cadence bands are a figure-only guard and are
therefore blind to moment-rule changes; the moment-aware sweeps pin structure and
reproduction but carry no numeric band. This is a coverage observation, not a
band change.

## Traceability

- Parent: **RISE-0MX0HMVWT002YPMC** — *Make moments more valuable/playable*
- This item: **RISE-0MX0J5XKM009W3CA** — *Re-measure 250-seed cadence bands*
- Evidence:
  [`rising-sweep-250-progressiveFaceOff-cadence-pin/`](./rising-sweep-250-progressiveFaceOff-cadence-pin/confirmed-clock-cadence.md)
- Pinned bands:
  [`TheRisingCadenceBands.test.ts`](../../tests/the-rising/TheRisingCadenceBands.test.ts)
- Moment-aware re-measurements:
  [`rising-sweep-250-key-moments/`](./rising-sweep-250-key-moments/key-moments.md),
  [`rising-moment-adversary-250/`](./rising-moment-adversary-250/moment-adversary.md)
