# Headless-match cadence report

Generated 2026-12-10T04:54:51.497Z from base commit `b7771361` by `scripts/rising-cadence-report.ts`.

> This sweep was measured with the **strategic** reference player — the scoring opponent that stacks when stacking pays. Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --player-policy strategic --seeds <count> --write docs/balance/<directory>`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Deck: the shipped 67-spirit roster (`src/data/adversaries.json`)
- Mechanic measured: **progressiveFaceOff** (build-resolved by `VITE_RISING_PROGRESSION_MECHANIC`; contested slots resolve immediately)
- Player policy: **strategic** (`--player-policy`; `strategic` is the harness default, `legacy-single` reproduces the historical constructive opponent, `stack-max` is the declared largest-stack bracket)
- Deep-stack threshold: **2** (`--deep-stack-threshold`; the shipped constant)
- Slot-0 contest weight: **3** (the shipped constant)
- Deep-stack trigger: **armed** only (pass `--trigger-companion` for the disarmed reading on the same batch)
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --write docs/balance/rising-sweep-250-final-chance`
- Reproduction sub-batch: `rising-sweep-0`, `rising-sweep-1`, `rising-sweep-2` (re-run in-process; the committed per-seed figures are in the `reproduction` payload block)

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 250 |
| Average boards resolved | 0.00 |
| Median boards resolved | 0 |
| Single-board matches | 0 (0.0%) |
| Ends by deck exhaustion | 95 (38.0%) |
| Ends by completed wall | 155 (62.0%) |
| Average immediate face-offs per match | 32.216 |
| Average timeline shifts per match | 0 |
| Resolved face-offs | 8054 |
| Denial-rung fires | 54 (48 seeds) |
| Multi-card non-winning contest admissions | 42 (40 seeds) |
| Winners replayed from the deck bottom | 0 (0 seeds) |

## Before / after the retune

Baseline: **pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)** (1,000 seeds, 66-card deck).

| Metric | Before | After (this sweep) |
| --- | --- | --- |
| Average boards resolved | 2.10 | 0.00 |
| Median boards resolved | 2 | 0 |
| Single-board matches | 43.4% | 0.0% |
| Ends by deck exhaustion | 0.0% | 38.0% |
| Average player turns per match | 21.19 | 172.94 |

## Boards resolved per match

- Distribution (count×matches): 0×250
- p50 0, p90 0, max 0
- Player turns per match: average 172.94, p50 196, p90 247, max 262

## Outcomes

- Player win rate (a level **match-level** VP standing counts as a win — decision D2): 54.4% — 136 wins, 17 match-level ties
- Duel-level ties (a drawn face-off destroys both cards and scores nothing — decision D4): 2060 of 8054 resolved face-offs (25.6%), 356 of them at slot 0
- Average victory points: player 18.39, adversary 16.48
- Average match length: 172.94 player turns (p50 196, p90 247, max 262)

## Final chances

A completed whole-timeline wall is no longer an instant match end
(RISE-0MX1TBYQ4005NWI3): the opponent gets one final turn, which either
**breaks** the wall (a win or a tie) or leaves it **survived**. The counters
below are the harness's own per-match records, folded — never re-derived from
the end-reason split.

- Final chances granted / broken / survived: **298** / **143** / **155**
- Break rate (broken / granted): 48.0%; survival rate (survived / granted): 52.0%
- Chances granted per match (count×matches): 1×121, 0×68, 2×37, 3×9, 4×7, 5×4, 7×2, 6×1, 8×1
- Most chances granted in one match: **8**; matches with more than one grant: **61** (rising-sweep-4, rising-sweep-9, rising-sweep-13, rising-sweep-27, rising-sweep-32, rising-sweep-36, rising-sweep-40, rising-sweep-46, rising-sweep-48, rising-sweep-54, rising-sweep-62, rising-sweep-71, rising-sweep-89, rising-sweep-92, rising-sweep-93, rising-sweep-96, rising-sweep-97, rising-sweep-100, rising-sweep-105, rising-sweep-108, rising-sweep-111, rising-sweep-116, rising-sweep-126, rising-sweep-127, rising-sweep-131, rising-sweep-134, rising-sweep-138, rising-sweep-139, rising-sweep-141, rising-sweep-142, rising-sweep-143, rising-sweep-147, rising-sweep-149, rising-sweep-153, rising-sweep-163, rising-sweep-167, rising-sweep-169, rising-sweep-170, rising-sweep-171, rising-sweep-177, rising-sweep-188, rising-sweep-190, rising-sweep-193, rising-sweep-194, rising-sweep-196, rising-sweep-198, rising-sweep-199, rising-sweep-209, rising-sweep-210, rising-sweep-211, rising-sweep-216, rising-sweep-217, rising-sweep-220, rising-sweep-222, rising-sweep-223, rising-sweep-227, rising-sweep-231, rising-sweep-235, rising-sweep-239, rising-sweep-244, rising-sweep-249)
- Ends on a surviving wall (`timeline-control`): **155** (62.0%) — reported separately from the counters, because a `timeline-control` end need not be a survived final chance (an immobile opponent also ends there)
- Rule-driven ends: deck exhaustion **95**, surviving wall **155**; masked stalls **0**, `stuck` **0**, `turn-cap` **0** — every match is bounded by a rule-driven end

## Player stacking and the deep-stack trigger

The reference opponent's stacking behaviour and the deep-stack contest
trigger's hits on this batch, folded from the harness's own per-match records
(RISE-0MW3N3K65002K7EB): a **contest stack** is an adversary play committing
more than one card into a player-held slot, and a **deep-contest placement** is
such a contest against a player stack at least the deep-stack threshold deep.

- Player plays: 10072; multi-card plays: 1056
- Stacking rate (multi-card plays): 10.5%
- Mean player stack depth left behind: 1.26 (max 7)
- Trigger hits: 356 contest stacks, of which 337 are deep-contest placements against a player stack at least 2 deep

## Per-mechanic comparison (same 250 seeds)

Only the report's own mechanic was swept on this run (pass `--compare` to measure all shipped mechanics).

| Metric | progressiveFaceOff |
| --- | --- |
| Average player turns per match | 172.94 |
| Average immediate face-offs per match | 32.22 |
| Average timeline shifts per match | 0.00 |
| Ends by deck exhaustion | 95 |
| Player win rate (ties count as wins) | 54.4% |
| Average victory points: player / adversary | 18.39 / 16.48 |
| Winners replayed from the deck bottom | 0 |
| Deliberate adversary sacrifices | 0 |
| Denial-rung fires | 54 |
| Multi-card non-winning contest admissions | 42 |
| Stacking rate (multi-card plays) | 10.5% |
| Mean player stack depth left behind | 1.26 |
| Contest stacks (adversary multi-card contests) | 356 |
| Deep-contest placements (trigger hits) | 337 |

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

The **retire** is reported beside them (RISE-0MWKLL5IN007W3M1): the whole own
stack off the timeline to that side's discard pile, taken only where no legal
ordered placement and no legal draw remain and the retirement unblocks a hand
card. It is counted per side from the harness's own records, so the figure is
the action count — never a discard pile that also holds discards and face-off
losers.

- Matches with at least one masked stall: 0 (0.0%)
- Masked-stall turns (all sides): 0
- By side: player 0, adversary 0
- End-reason split: deck-exhausted 95, timeline-control 155, masked-stall 0, stuck 0, turn-cap 0
- Masked-stall seeds: — (none)
- Discard escapes taken: player 3544, adversary 4709 (250 of 250 seeds)
- Retires taken (whole own stack off the timeline): player 1769, adversary 1092 (245 of 250 seeds)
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
- **RISE-0MX1TBYQ4005NWI3** — A final chance — the whole-timeline wall now grants the opponent one final turn
- **RISE-0MXDQLJRM005PFF3** — Balance: wall survival/break measurement and the committed final-chance sweeps (this report)

MEASUREMENT-ONLY: this report changes no rule; a balance retune is a separate work item.
