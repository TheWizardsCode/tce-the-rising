# Headless-match cadence report

Generated 2026-12-20T18:30:42.057Z from base commit `f417da5a` by `scripts/rising-cadence-report.ts`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Deck: the shipped 67-spirit roster (`src/data/adversaries.json`)
- Mechanic measured: **progressiveFaceOff** (build-resolved by `VITE_RISING_PROGRESSION_MECHANIC`; contested slots resolve immediately)
- Player policy: **strategic** (`--player-policy`; `strategic` is the harness default, `legacy-single` reproduces the historical constructive opponent, `stack-max` is the declared largest-stack bracket)
- Deep-stack threshold: **2** (`--deep-stack-threshold`; the shipped constant)
- Slot-0 contest weight: **3** (the shipped constant)
- Deep-stack trigger: **armed** only (pass `--trigger-companion` for the disarmed reading on the same batch)
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --write docs/balance/rising-sweep-250-ai-epoch-deck-68`
- Reproduction sub-batch: `rising-sweep-0`, `rising-sweep-1`, `rising-sweep-2` (re-run in-process; the committed per-seed figures are in the `reproduction` payload block)

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 250 |
| Average boards resolved | 0.00 |
| Median boards resolved | 0 |
| Single-board matches | 0 (0.0%) |
| Ends by deck exhaustion | 82 (32.8%) |
| Ends by completed wall | 168 (67.2%) |
| Average immediate face-offs per match | 29.656 |
| Average timeline shifts per match | 0 |
| Resolved face-offs | 7414 |
| Denial-rung fires | 87 (79 seeds) |
| Multi-card non-winning contest admissions | 54 (50 seeds) |
| Winners replayed from the deck bottom | 0 (0 seeds) |

## Before / after the retune

Baseline: **pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)** (1,000 seeds, 66-card deck).

| Metric | Before | After (this sweep) |
| --- | --- | --- |
| Average boards resolved | 2.10 | 0.00 |
| Median boards resolved | 2 | 0 |
| Single-board matches | 43.4% | 0.0% |
| Ends by deck exhaustion | 0.0% | 32.8% |
| Average player turns per match | 21.19 | 169.19 |

## Boards resolved per match

- Distribution (count×matches): 0×250
- p50 0, p90 0, max 0
- Player turns per match: average 169.19, p50 179, p90 249, max 265

## Outcomes

- Player win rate (a level **match-level** VP standing counts as a win — decision D2): 55.6% — 139 wins, 16 match-level ties
- Duel-level ties (a drawn face-off destroys both cards and scores nothing — decision D4): 1557 of 7414 resolved face-offs (21.0%), 296 of them at slot 0
- Average victory points: player 18.12, adversary 17.23
- Average match length: 169.19 player turns (p50 179, p90 249, max 265)

## Final chances

A completed whole-timeline wall is no longer an instant match end
(RISE-0MX1TBYQ4005NWI3): the opponent gets one final turn, which either
**breaks** the wall (a win or a tie) or leaves it **survived**. The counters
below are the harness's own per-match records, folded — never re-derived from
the end-reason split.

- Final chances granted / broken / survived: **303** / **135** / **168**
- Break rate (broken / granted): 44.5%; survival rate (survived / granted): 55.5%
- Chances granted per match (count×matches): 1×114, 0×68, 2×39, 3×17, 5×6, 4×4, 6×1, 8×1
- Most chances granted in one match: **8**; matches with more than one grant: **68** (rising-sweep-0, rising-sweep-1, rising-sweep-2, rising-sweep-3, rising-sweep-10, rising-sweep-17, rising-sweep-22, rising-sweep-25, rising-sweep-30, rising-sweep-32, rising-sweep-33, rising-sweep-36, rising-sweep-37, rising-sweep-41, rising-sweep-45, rising-sweep-48, rising-sweep-52, rising-sweep-53, rising-sweep-54, rising-sweep-60, rising-sweep-61, rising-sweep-62, rising-sweep-64, rising-sweep-65, rising-sweep-66, rising-sweep-67, rising-sweep-77, rising-sweep-83, rising-sweep-85, rising-sweep-90, rising-sweep-91, rising-sweep-95, rising-sweep-96, rising-sweep-97, rising-sweep-102, rising-sweep-106, rising-sweep-111, rising-sweep-118, rising-sweep-119, rising-sweep-121, rising-sweep-123, rising-sweep-124, rising-sweep-125, rising-sweep-126, rising-sweep-127, rising-sweep-135, rising-sweep-137, rising-sweep-155, rising-sweep-156, rising-sweep-157, rising-sweep-178, rising-sweep-180, rising-sweep-184, rising-sweep-187, rising-sweep-190, rising-sweep-191, rising-sweep-193, rising-sweep-194, rising-sweep-200, rising-sweep-210, rising-sweep-222, rising-sweep-223, rising-sweep-233, rising-sweep-236, rising-sweep-239, rising-sweep-241, rising-sweep-247, rising-sweep-248)
- Ends on a surviving wall (`timeline-control`): **168** (67.2%) — reported separately from the counters, because a `timeline-control` end need not be a survived final chance (an immobile opponent also ends there)
- Rule-driven ends: deck exhaustion **82**, surviving wall **168**; masked stalls **0**, `stuck` **0**, `turn-cap` **0** — every match is bounded by a rule-driven end

## Player stacking and the deep-stack trigger

The reference opponent's stacking behaviour and the deep-stack contest
trigger's hits on this batch, folded from the harness's own per-match records
(RISE-0MW3N3K65002K7EB): a **contest stack** is an adversary play committing
more than one card into a player-held slot, and a **deep-contest placement** is
such a contest against a player stack at least the deep-stack threshold deep.

- Player plays: 9880; multi-card plays: 955
- Stacking rate (multi-card plays): 9.7%
- Mean player stack depth left behind: 1.35 (max 10)
- Trigger hits: 361 contest stacks, of which 333 are deep-contest placements against a player stack at least 2 deep

## Adversary placement quality

Folded from the harness's per-placement records: how often each adversary
play lands in the card's own epoch band, how far off-epoch it is, and how
often the play extends an own stack instead of opening a fresh slot.

- Placements: **7184**
- In the card's epoch band: **3422** (47.6%); earlier than it: **3531** (49.1%); later than it: **231** (3.2%)
- Mean absolute date-fit distance (bands): **0.88**
- Own-stack extensions: **838** (11.7%)
- Own cards left on final boards: 599; deepest own stack: **7**; stack-depth histogram (depth×slots): 0×878, 1×210, 2×121, 3×27, 4×9, 5×2, 7×2, 6×1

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
| Searched decisions | 5205 (250 of 250 matches) |
| Nodes visited per decision (mean / p50 / p90 / max) | 20.28 / 13 / 45 / 245 |
| Decisions that spent the whole cap | 0 |
| Sweep wall-clock | 1253441.7 ms (5013.8 ms/match over 250 seeds) |
| Measured on | linux/x64, AMD Ryzen 7 4800H with Radeon Graphics, 16 CPUs, node v22.22.1 |

> The wall-clock is **measured overhead, not a benchmark claim**: it is the
> elapsed time of this sweep on the machine above, over the seed count named.

## Per-mechanic comparison (same 250 seeds)

Only the report's own mechanic was swept on this run (pass `--compare` to measure all shipped mechanics).

| Metric | progressiveFaceOff |
| --- | --- |
| Average player turns per match | 169.19 |
| Average immediate face-offs per match | 29.66 |
| Average timeline shifts per match | 0.00 |
| Ends by deck exhaustion | 82 |
| Player win rate (ties count as wins) | 55.6% |
| Average victory points: player / adversary | 18.12 / 17.23 |
| Winners replayed from the deck bottom | 0 |
| Deliberate adversary sacrifices | 0 |
| Denial-rung fires | 87 |
| Multi-card non-winning contest admissions | 54 |
| Stacking rate (multi-card plays) | 9.7% |
| Mean player stack depth left behind | 1.35 |
| Contest stacks (adversary multi-card contests) | 361 |
| Deep-contest placements (trigger hits) | 333 |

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
- End-reason split: deck-exhausted 82, timeline-control 168, masked-stall 0, stuck 0, turn-cap 0
- Masked-stall seeds: — (none)
- Discard escapes taken: player 3259, adversary 4758 (250 of 250 seeds)
- Retires taken (whole own stack off the timeline): player 1644, adversary 820 (246 of 250 seeds)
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
