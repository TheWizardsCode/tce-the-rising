# Headless-match cadence report

Generated 2026-11-10T17:40:50.051Z from base commit `52eb249` by `scripts/rising-cadence-report.ts`.

> This sweep was measured with the **strategic** reference player — the scoring opponent that stacks when stacking pays. Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --player-policy strategic --seeds <count> --write docs/balance/<directory>`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Deck: the shipped 67-spirit roster (`src/data/adversaries.json`)
- Mechanic measured: **progressiveFaceOff** (build-resolved by `VITE_RISING_PROGRESSION_MECHANIC`; contested slots resolve immediately)
- Player policy: **strategic** (`--player-policy`; `strategic` is the harness default, `legacy-single` reproduces the historical constructive opponent, `stack-max` is the declared largest-stack bracket)
- Deep-stack threshold: **2** (`--deep-stack-threshold`; the shipped constant)
- Slot-0 contest weight: **3** (the shipped constant)
- Deep-stack trigger: **armed** only (pass `--trigger-companion` for the disarmed reading on the same batch)
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_ATTRITION=false VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true VITE_RISING_FACE_OFF_LOSER_ATTENUATION=false npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --write docs/balance/rising-sweep-250-strategic-player-calibrated`
- Reproduction sub-batch: `rising-sweep-0`, `rising-sweep-1`, `rising-sweep-2` (re-run in-process; the committed per-seed figures are in the `reproduction` payload block)

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 250 |
| Average boards resolved | 0.00 |
| Median boards resolved | 0 |
| Single-board matches | 0 (0.0%) |
| Ends by deck exhaustion | 33 (13.2%) |
| Ends on the `last-slot` rule | 217 (86.8%) |
| Average immediate face-offs per match | 8.06 |
| Average timeline shifts per match | 1.276 |
| Resolved face-offs | 2015 |
| Denial-rung fires | 16 (15 seeds) |
| Multi-card non-winning contest admissions | 8 (8 seeds) |
| Winners replayed from the deck bottom | 0 (0 seeds) |

## Before / after the retune

Baseline: **pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)** (1,000 seeds, 66-card deck).

| Metric | Before | After (this sweep) |
| --- | --- | --- |
| Average boards resolved | 2.10 | 0.00 |
| Median boards resolved | 2 | 0 |
| Single-board matches | 43.4% | 0.0% |
| Ends by deck exhaustion | 0.0% | 13.2% |
| Average player turns per match | 21.19 | 60.01 |

## Boards resolved per match

- Distribution (count×matches): 0×250
- p50 0, p90 0, max 0
- Player turns per match: average 60.01, p50 31, p90 215, max 231

## Outcomes

- Player win rate (a level **match-level** VP standing counts as a win — decision D2): 55.2% — 138 wins, 48 match-level ties
- Duel-level ties (a drawn face-off destroys both cards and scores nothing — decision D4): 353 of 2015 resolved face-offs (17.5%), 77 of them at slot 0
- Average victory points: player 12.88, adversary 7.07
- Average match length: 60.01 player turns (p50 31, p90 215, max 231)

## Player stacking and the deep-stack trigger

The reference opponent's stacking behaviour and the deep-stack contest
trigger's hits on this batch, folded from the harness's own per-match records
(RISE-0MW3N3K65002K7EB): a **contest stack** is an adversary play committing
more than one card into a player-held slot, and a **deep-contest placement** is
such a contest against a player stack at least the deep-stack threshold deep.

- Player plays: 2235; multi-card plays: 390
- Stacking rate (multi-card plays): 17.4%
- Mean player stack depth left behind: 2.04 (max 14)
- Trigger hits: 135 contest stacks, of which 134 are deep-contest placements against a player stack at least 2 deep

## Per-mechanic comparison (same 250 seeds)

Only the report's own mechanic was swept on this run (pass `--compare` to measure all shipped mechanics).

| Metric | progressiveFaceOff |
| --- | --- |
| Average player turns per match | 60.01 |
| Average immediate face-offs per match | 8.06 |
| Average timeline shifts per match | 1.28 |
| Ends on the `last-slot` rule | 217 |
| Ends by deck exhaustion | 33 |
| Player win rate (ties count as wins) | 55.2% |
| Average victory points: player / adversary | 12.88 / 7.07 |
| Winners replayed from the deck bottom | 0 |
| Deliberate adversary sacrifices | 0 |
| Denial-rung fires | 16 |
| Multi-card non-winning contest admissions | 8 |
| Stacking rate (multi-card plays) | 17.4% |
| Mean player stack depth left behind | 2.04 |
| Contest stacks (adversary multi-card contests) | 135 |
| Deep-contest placements (trigger hits) | 134 |

Each column is one progression mechanic played over the **same** committed
250-seed batch (`rising-sweep-0` … `rising-sweep-249`). The two shipped
mechanics keep their winners on the board, so neither recycles a winner from
the deck bottom and neither values a deliberate loss.

## Dead-ends masked by the old `pass` path

A **masked stall** was a turn on which a side had **no legal action** — no legal
placement, no legal draw and no legal discard — so the harness's bare `pass` was
the only progress available. The discard action replaced that pass
(RISE-0MVLJDZ3H008G5VY AC1): a full side at the hand cap discards, a full side
with a legal draw draws, and the sweep must therefore record **zero** masked
stalls and zero `stuck` outcomes (RISE-0MVLJDRFV009EQO7 was the measurement that
proved the pre-change dead-ends; this sweep proves their removal).

- Matches with at least one masked stall: 0 (0.0%)
- Masked-stall turns (all sides): 0
- By side: player 0, adversary 0
- End-reason split: last-slot 217, deck-exhausted 33, masked-stall 0, stuck 0, turn-cap 0
- Masked-stall seeds: — (none)
- Discard escapes taken: player 1880, adversary 2049 (190 of 250 seeds)
- Seeds with illegal transitions: —

> A sweep that records **0** masked stalls, **0** `stuck` and **0** `turn-cap`
> outcomes while leaving the cadence targets unchanged is the ordered-placement/
> discard dead-end-elimination proof (RISE-0MVLJDZ3H008G5VY AC1/AC7).

## Traceability

- **RISE-0MVJZB2HT00239HH** — Re-evaluate confirmed-clock cadence — decision and pre-retune baseline
- **RISE-0MVB9KHH5008WFVX** — Original deferred cadence flag
- **RISE-0MV9MDU8N006HC93** — F12 end-to-end sweep (stale 22-card baseline)
- **RISE-0MVCG55LR0095AJJ** — Grace turn / side-full end-of-round trigger
- **RISE-0MVEX1Y9I0008QSK** — Deck growth 22 → 66 spirits
- **RISE-0MV75X0CS0059QL1** — Core-loop epic (confirmed-loop rules)
- **RISE-0MVK049JA002FAIX** — Retune parent: cap the per-board advance and clamp the clock
- **RISE-0MVKU0ULC004MH6X** — Implementation: 300-year step cap + 1916 clamp
- **RISE-0MVKU0XAY0082QO6** — Re-measure cadence, retune sweep thresholds, publish this report
- **RISE-0MVLFNI8I004PK1B** — Parent: enforce chronological placement + add discard (dead-end elimination)
- **RISE-0MVLJDRFV009EQO7** — Dead-end sweep instrumentation and pre-change baseline (masked stalls)
- **RISE-0MVLJDVY600636W9** — Ordered placement for the adversary (state and AI slice)
- **RISE-0MVLJDY46000S9I7** — Discard interaction, layout and AI discard policy (UI slice)
- **RISE-0MVLJDZ3H008G5VY** — Dead-end elimination sweep and balance (this report: pass replaced by discard, zero masked stalls)
- **RISE-0MVPXOACP002W94Z** — Acceptance tests: instant face-off disposal and zones
- **RISE-0MVPXOD4E009V20N** — Turn-controller wiring for instantFaceOff (disposal presentation)
- **RISE-0MVPXOELJ0039KAL** — Adversary strategic-sacrifice objective
- **RISE-0MVPXOHUW0084KDL** — Validation sweep: re-entry, sacrifice and 250-seed instantFaceOff cadence (this report)
- **RISE-0MVRMIF0T008A72W** — Adversary tilt: neutral tie and the re-derived slot-0 contest weight (this report's weight sweep)

MEASUREMENT-ONLY: this report changes no rule; a balance retune is a separate work item.
