# Headless-match cadence report

Generated 2026-12-19T12:35:39.952Z from base commit `490e636b` by `scripts/rising-cadence-report.ts`.

> This sweep was measured with the **strategic** reference player — the scoring opponent that stacks when stacking pays. Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --player-policy strategic --seeds <count> --write docs/balance/<directory>`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Deck: the shipped 67-spirit roster (`src/data/adversaries.json`)
- Mechanic measured: **progressiveFaceOff** (build-resolved by `VITE_RISING_PROGRESSION_MECHANIC`; contested slots resolve immediately)
- Player policy: **strategic** (`--player-policy`; `strategic` is the harness default, `legacy-single` reproduces the historical constructive opponent, `stack-max` is the declared largest-stack bracket)
- Deep-stack threshold: **2** (`--deep-stack-threshold`; the shipped constant)
- Slot-0 contest weight: **3** (the shipped constant)
- Deep-stack trigger: **armed** only (pass `--trigger-companion` for the disarmed reading on the same batch)
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --write docs/balance/rising-sweep-250-ai-epoch`
- Reproduction sub-batch: `rising-sweep-0`, `rising-sweep-1`, `rising-sweep-2` (re-run in-process; the committed per-seed figures are in the `reproduction` payload block)

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 250 |
| Average boards resolved | 0.00 |
| Median boards resolved | 0 |
| Single-board matches | 0 (0.0%) |
| Ends by deck exhaustion | 92 (36.8%) |
| Ends by completed wall | 158 (63.2%) |
| Average immediate face-offs per match | 30.844 |
| Average timeline shifts per match | 0 |
| Resolved face-offs | 7711 |
| Denial-rung fires | 87 (68 seeds) |
| Multi-card non-winning contest admissions | 47 (41 seeds) |
| Winners replayed from the deck bottom | 0 (0 seeds) |

## Before / after the retune

Baseline: **pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)** (1,000 seeds, 66-card deck).

| Metric | Before | After (this sweep) |
| --- | --- | --- |
| Average boards resolved | 2.10 | 0.00 |
| Median boards resolved | 2 | 0 |
| Single-board matches | 43.4% | 0.0% |
| Ends by deck exhaustion | 0.0% | 36.8% |
| Average player turns per match | 21.19 | 174.96 |

## Boards resolved per match

- Distribution (count×matches): 0×250
- p50 0, p90 0, max 0
- Player turns per match: average 174.96, p50 188, p90 247, max 258

## Outcomes

- Player win rate (a level **match-level** VP standing counts as a win — decision D2): 52.0% — 130 wins, 11 match-level ties
- Duel-level ties (a drawn face-off destroys both cards and scores nothing — decision D4): 1708 of 7711 resolved face-offs (22.1%), 369 of them at slot 0
- Average victory points: player 18.46, adversary 17.25
- Average match length: 174.96 player turns (p50 188, p90 247, max 258)

## Final chances

A completed whole-timeline wall is no longer an instant match end
(RISE-0MX1TBYQ4005NWI3): the opponent gets one final turn, which either
**breaks** the wall (a win or a tie) or leaves it **survived**. The counters
below are the harness's own per-match records, folded — never re-derived from
the end-reason split.

- Final chances granted / broken / survived: **259** / **101** / **158**
- Break rate (broken / granted): 39.0%; survival rate (survived / granted): 61.0%
- Chances granted per match (count×matches): 1×124, 0×74, 2×33, 3×13, 4×4, 5×1, 9×1
- Most chances granted in one match: **9**; matches with more than one grant: **52** (rising-sweep-0, rising-sweep-5, rising-sweep-9, rising-sweep-19, rising-sweep-20, rising-sweep-24, rising-sweep-28, rising-sweep-30, rising-sweep-31, rising-sweep-42, rising-sweep-43, rising-sweep-46, rising-sweep-48, rising-sweep-51, rising-sweep-54, rising-sweep-55, rising-sweep-72, rising-sweep-73, rising-sweep-74, rising-sweep-78, rising-sweep-82, rising-sweep-94, rising-sweep-97, rising-sweep-110, rising-sweep-117, rising-sweep-119, rising-sweep-129, rising-sweep-130, rising-sweep-137, rising-sweep-138, rising-sweep-143, rising-sweep-154, rising-sweep-156, rising-sweep-157, rising-sweep-158, rising-sweep-164, rising-sweep-165, rising-sweep-175, rising-sweep-178, rising-sweep-183, rising-sweep-197, rising-sweep-199, rising-sweep-202, rising-sweep-203, rising-sweep-217, rising-sweep-221, rising-sweep-224, rising-sweep-232, rising-sweep-235, rising-sweep-244, rising-sweep-246, rising-sweep-247)
- Ends on a surviving wall (`timeline-control`): **158** (63.2%) — reported separately from the counters, because a `timeline-control` end need not be a survived final chance (an immobile opponent also ends there)
- Rule-driven ends: deck exhaustion **92**, surviving wall **158**; masked stalls **0**, `stuck` **0**, `turn-cap` **0** — every match is bounded by a rule-driven end

## Player stacking and the deep-stack trigger

The reference opponent's stacking behaviour and the deep-stack contest
trigger's hits on this batch, folded from the harness's own per-match records
(RISE-0MW3N3K65002K7EB): a **contest stack** is an adversary play committing
more than one card into a player-held slot, and a **deep-contest placement** is
such a contest against a player stack at least the deep-stack threshold deep.

- Player plays: 10084; multi-card plays: 957
- Stacking rate (multi-card plays): 9.5%
- Mean player stack depth left behind: 1.31 (max 9)
- Trigger hits: 335 contest stacks, of which 315 are deep-contest placements against a player stack at least 2 deep

## Adversary placement quality

Folded from the harness's per-placement records: how often each adversary
play lands in the card's own epoch band, how far off-epoch it is, and how
often the play extends an own stack instead of opening a fresh slot.

- Placements: **7607**
- In the card's epoch band: **3592** (47.2%); earlier than it: **3788** (49.8%); later than it: **227** (3.0%)
- Mean absolute date-fit distance (bands): **0.9**
- Own-stack extensions: **973** (12.8%)
- Own cards left on final boards: 722; deepest own stack: **9**; stack-depth histogram (depth×slots): 0×819, 1×256, 2×127, 3×19, 4×11, 5×8, 6×4, 7×3, 9×2, 8×1

## Search cost and sweep wall-clock

The search cost is folded from the harness's own per-match records
(RISE-0MWO54L3Z008CRAN): one **node** is one fully scored candidate action at
any ply — the unit the design record's `SEARCH_VISIT_BUDGET` caps — so a sweep
measures the search's strength and its cost on one instrument. A policy that
takes no searched decision records zeros here rather than a missing figure, so a
before payload and an after payload stay directly comparable.

| Metric | Value |
| --- | --- |
| Search configured | **yes** |
| Visit budget per decision | 512 |
| Searched decisions | 5561 (250 of 250 matches) |
| Nodes visited per decision (mean / p50 / p90 / max) | 19.65 / 12 / 44 / 255 |
| Decisions that spent the whole cap | 0 |
| Sweep wall-clock | 828276.8 ms (3313.1 ms/match over 250 seeds) |
| Measured on | linux/x64, AMD Ryzen 7 4800H with Radeon Graphics, 16 CPUs, node v22.22.1 |

> The wall-clock is **measured overhead, not a benchmark claim**: it is the
> elapsed time of this sweep on the machine above, over the seed count named.

## Per-mechanic comparison (same 250 seeds)

Only the report's own mechanic was swept on this run (pass `--compare` to measure all shipped mechanics).

| Metric | progressiveFaceOff |
| --- | --- |
| Average player turns per match | 174.96 |
| Average immediate face-offs per match | 30.84 |
| Average timeline shifts per match | 0.00 |
| Ends by deck exhaustion | 92 |
| Player win rate (ties count as wins) | 52.0% |
| Average victory points: player / adversary | 18.46 / 17.25 |
| Winners replayed from the deck bottom | 0 |
| Deliberate adversary sacrifices | 0 |
| Denial-rung fires | 87 |
| Multi-card non-winning contest admissions | 47 |
| Stacking rate (multi-card plays) | 9.5% |
| Mean player stack depth left behind | 1.31 |
| Contest stacks (adversary multi-card contests) | 335 |
| Deep-contest placements (trigger hits) | 315 |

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
- End-reason split: deck-exhausted 92, timeline-control 158, masked-stall 0, stuck 0, turn-cap 0
- Masked-stall seeds: — (none)
- Discard escapes taken: player 3438, adversary 4657 (250 of 250 seeds)
- Retires taken (whole own stack off the timeline): player 1683, adversary 784 (248 of 250 seeds)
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
