# Headless-match cadence report

Generated 2026-12-10T11:54:41.431Z from base commit `f31b8fa5` by `scripts/rising-cadence-report.ts`.

> This sweep was measured with the **strategic** reference player — the scoring opponent that stacks when stacking pays. Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --player-policy strategic --seeds <count> --write docs/balance/<directory>`.

## Sample

- Seeds: **1000** (`rising-sweep-0` … `rising-sweep-999`)
- Deck: the shipped 67-spirit roster (`src/data/adversaries.json`)
- Mechanic measured: **progressiveFaceOff** (build-resolved by `VITE_RISING_PROGRESSION_MECHANIC`; contested slots resolve immediately)
- Player policy: **strategic** (`--player-policy`; `strategic` is the harness default, `legacy-single` reproduces the historical constructive opponent, `stack-max` is the declared largest-stack bracket)
- Deep-stack threshold: **2** (`--deep-stack-threshold`; the shipped constant)
- Slot-0 contest weight: **3** (the shipped constant)
- Deep-stack trigger: **armed** only (pass `--trigger-companion` for the disarmed reading on the same batch)
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 1000 --seed-prefix rising-sweep --player-policy strategic --write docs/balance/rising-sweep-1000-final-chance`
- Reproduction sub-batch: `rising-sweep-0`, `rising-sweep-1`, `rising-sweep-2` (re-run in-process; the committed per-seed figures are in the `reproduction` payload block)

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 1000 |
| Average boards resolved | 0.00 |
| Median boards resolved | 0 |
| Single-board matches | 0 (0.0%) |
| Ends by deck exhaustion | 374 (37.4%) |
| Ends by completed wall | 626 (62.6%) |
| Average immediate face-offs per match | 32.505 |
| Average timeline shifts per match | 0 |
| Resolved face-offs | 32505 |
| Denial-rung fires | 237 (201 seeds) |
| Multi-card non-winning contest admissions | 206 (180 seeds) |
| Winners replayed from the deck bottom | 0 (0 seeds) |

## Before / after the retune

Baseline: **pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)** (1,000 seeds, 66-card deck).

| Metric | Before | After (this sweep) |
| --- | --- | --- |
| Average boards resolved | 2.10 | 0.00 |
| Median boards resolved | 2 | 0 |
| Single-board matches | 43.4% | 0.0% |
| Ends by deck exhaustion | 0.0% | 37.4% |
| Average player turns per match | 21.19 | 172.21 |

## Boards resolved per match

- Distribution (count×matches): 0×1000
- p50 0, p90 0, max 0
- Player turns per match: average 172.21, p50 192, p90 247, max 262

## Outcomes

- Player win rate (a level **match-level** VP standing counts as a win — decision D2): 54.3% — 543 wins, 59 match-level ties
- Duel-level ties (a drawn face-off destroys both cards and scores nothing — decision D4): 8231 of 32505 resolved face-offs (25.3%), 1384 of them at slot 0
- Average victory points: player 18.54, adversary 16.94
- Average match length: 172.21 player turns (p50 192, p90 247, max 262)

## Final chances

A completed whole-timeline wall is no longer an instant match end
(RISE-0MX1TBYQ4005NWI3): the opponent gets one final turn, which either
**breaks** the wall (a win or a tie) or leaves it **survived**. The counters
below are the harness's own per-match records, folded — never re-derived from
the end-reason split.

- Final chances granted / broken / survived: **1187** / **561** / **626**
- Break rate (broken / granted): 47.3%; survival rate (survived / granted): 52.7%
- Chances granted per match (count×matches): 1×473, 0×275, 2×146, 3×52, 4×25, 5×13, 6×12, 7×3, 8×1
- Most chances granted in one match: **8**; matches with more than one grant: **252** (rising-sweep-4, rising-sweep-9, rising-sweep-13, rising-sweep-27, rising-sweep-32, rising-sweep-36, rising-sweep-40, rising-sweep-46, rising-sweep-48, rising-sweep-54, rising-sweep-62, rising-sweep-71, rising-sweep-89, rising-sweep-92, rising-sweep-93, rising-sweep-96, rising-sweep-97, rising-sweep-100, rising-sweep-105, rising-sweep-108, rising-sweep-111, rising-sweep-116, rising-sweep-126, rising-sweep-127, rising-sweep-131, rising-sweep-134, rising-sweep-138, rising-sweep-139, rising-sweep-141, rising-sweep-142, rising-sweep-143, rising-sweep-147, rising-sweep-149, rising-sweep-153, rising-sweep-163, rising-sweep-167, rising-sweep-169, rising-sweep-170, rising-sweep-171, rising-sweep-177, rising-sweep-188, rising-sweep-190, rising-sweep-193, rising-sweep-194, rising-sweep-196, rising-sweep-198, rising-sweep-199, rising-sweep-209, rising-sweep-210, rising-sweep-211, rising-sweep-216, rising-sweep-217, rising-sweep-220, rising-sweep-222, rising-sweep-223, rising-sweep-227, rising-sweep-231, rising-sweep-235, rising-sweep-239, rising-sweep-244, rising-sweep-249, rising-sweep-254, rising-sweep-270, rising-sweep-272, rising-sweep-282, rising-sweep-283, rising-sweep-284, rising-sweep-285, rising-sweep-286, rising-sweep-287, rising-sweep-292, rising-sweep-295, rising-sweep-296, rising-sweep-303, rising-sweep-307, rising-sweep-308, rising-sweep-309, rising-sweep-317, rising-sweep-318, rising-sweep-325, rising-sweep-326, rising-sweep-327, rising-sweep-328, rising-sweep-330, rising-sweep-333, rising-sweep-335, rising-sweep-340, rising-sweep-342, rising-sweep-345, rising-sweep-347, rising-sweep-353, rising-sweep-354, rising-sweep-355, rising-sweep-357, rising-sweep-358, rising-sweep-361, rising-sweep-367, rising-sweep-372, rising-sweep-379, rising-sweep-384, rising-sweep-393, rising-sweep-394, rising-sweep-395, rising-sweep-396, rising-sweep-397, rising-sweep-400, rising-sweep-401, rising-sweep-407, rising-sweep-410, rising-sweep-415, rising-sweep-417, rising-sweep-420, rising-sweep-422, rising-sweep-429, rising-sweep-439, rising-sweep-440, rising-sweep-442, rising-sweep-445, rising-sweep-451, rising-sweep-452, rising-sweep-462, rising-sweep-464, rising-sweep-469, rising-sweep-471, rising-sweep-473, rising-sweep-485, rising-sweep-486, rising-sweep-487, rising-sweep-489, rising-sweep-493, rising-sweep-506, rising-sweep-508, rising-sweep-518, rising-sweep-522, rising-sweep-524, rising-sweep-525, rising-sweep-526, rising-sweep-538, rising-sweep-539, rising-sweep-542, rising-sweep-545, rising-sweep-548, rising-sweep-550, rising-sweep-551, rising-sweep-560, rising-sweep-572, rising-sweep-577, rising-sweep-578, rising-sweep-581, rising-sweep-582, rising-sweep-585, rising-sweep-587, rising-sweep-588, rising-sweep-589, rising-sweep-592, rising-sweep-595, rising-sweep-596, rising-sweep-598, rising-sweep-600, rising-sweep-601, rising-sweep-604, rising-sweep-613, rising-sweep-621, rising-sweep-625, rising-sweep-631, rising-sweep-632, rising-sweep-633, rising-sweep-637, rising-sweep-641, rising-sweep-643, rising-sweep-645, rising-sweep-651, rising-sweep-658, rising-sweep-660, rising-sweep-664, rising-sweep-677, rising-sweep-680, rising-sweep-681, rising-sweep-684, rising-sweep-685, rising-sweep-691, rising-sweep-693, rising-sweep-694, rising-sweep-696, rising-sweep-704, rising-sweep-705, rising-sweep-706, rising-sweep-707, rising-sweep-716, rising-sweep-717, rising-sweep-728, rising-sweep-732, rising-sweep-737, rising-sweep-738, rising-sweep-741, rising-sweep-748, rising-sweep-751, rising-sweep-753, rising-sweep-760, rising-sweep-761, rising-sweep-764, rising-sweep-774, rising-sweep-776, rising-sweep-778, rising-sweep-779, rising-sweep-789, rising-sweep-799, rising-sweep-802, rising-sweep-817, rising-sweep-819, rising-sweep-825, rising-sweep-826, rising-sweep-830, rising-sweep-831, rising-sweep-840, rising-sweep-845, rising-sweep-853, rising-sweep-855, rising-sweep-857, rising-sweep-865, rising-sweep-868, rising-sweep-878, rising-sweep-880, rising-sweep-885, rising-sweep-893, rising-sweep-903, rising-sweep-910, rising-sweep-911, rising-sweep-912, rising-sweep-914, rising-sweep-917, rising-sweep-920, rising-sweep-928, rising-sweep-929, rising-sweep-931, rising-sweep-936, rising-sweep-943, rising-sweep-946, rising-sweep-950, rising-sweep-951, rising-sweep-953, rising-sweep-956, rising-sweep-966, rising-sweep-973, rising-sweep-982, rising-sweep-983, rising-sweep-986, rising-sweep-992, rising-sweep-993, rising-sweep-994, rising-sweep-996, rising-sweep-997)
- Ends on a surviving wall (`timeline-control`): **626** (62.6%) — reported separately from the counters, because a `timeline-control` end need not be a survived final chance (an immobile opponent also ends there)
- Rule-driven ends: deck exhaustion **374**, surviving wall **626**; masked stalls **0**, `stuck` **0**, `turn-cap` **0** — every match is bounded by a rule-driven end

## Player stacking and the deep-stack trigger

The reference opponent's stacking behaviour and the deep-stack contest
trigger's hits on this batch, folded from the harness's own per-match records
(RISE-0MW3N3K65002K7EB): a **contest stack** is an adversary play committing
more than one card into a player-held slot, and a **deep-contest placement** is
such a contest against a player stack at least the deep-stack threshold deep.

- Player plays: 40133; multi-card plays: 4164
- Stacking rate (multi-card plays): 10.4%
- Mean player stack depth left behind: 1.26 (max 8)
- Trigger hits: 1525 contest stacks, of which 1427 are deep-contest placements against a player stack at least 2 deep

## Per-mechanic comparison (same 1000 seeds)

Only the report's own mechanic was swept on this run (pass `--compare` to measure all shipped mechanics).

| Metric | progressiveFaceOff |
| --- | --- |
| Average player turns per match | 172.21 |
| Average immediate face-offs per match | 32.51 |
| Average timeline shifts per match | 0.00 |
| Ends by deck exhaustion | 374 |
| Player win rate (ties count as wins) | 54.3% |
| Average victory points: player / adversary | 18.54 / 16.94 |
| Winners replayed from the deck bottom | 0 |
| Deliberate adversary sacrifices | 0 |
| Denial-rung fires | 237 |
| Multi-card non-winning contest admissions | 206 |
| Stacking rate (multi-card plays) | 10.4% |
| Mean player stack depth left behind | 1.26 |
| Contest stacks (adversary multi-card contests) | 1525 |
| Deep-contest placements (trigger hits) | 1427 |

Each column is one progression mechanic played over the **same** committed
1000-seed batch (`rising-sweep-0` … `rising-sweep-999`). The two shipped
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
- End-reason split: deck-exhausted 374, timeline-control 626, masked-stall 0, stuck 0, turn-cap 0
- Masked-stall seeds: — (none)
- Discard escapes taken: player 13785, adversary 18540 (1000 of 1000 seeds)
- Retires taken (whole own stack off the timeline): player 6833, adversary 4095 (988 of 1000 seeds)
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
